import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { Note, ReminderInfo } from '../types/note';
import { getNoteDisplayTitle } from './unifiedSearch';
import { formatLocalDateTime } from './localDate';
import { getEffectiveLockState } from './pdfSourceLink';

export const REMINDER_NOTIFICATION_CHANNEL_ID = 'stickycraft-reminders';
export const STORAGE_KEY_REMINDER_NOTIF_IDS = '@stickycraft_reminder_notif_ids_v1';

export type WebNotificationPermissionState = 'default' | 'denied' | 'granted' | 'unsupported';

export type ReminderScheduleStatusCode = 'os_scheduled' | 'permission_required' | 'in_app_only';

export interface ReminderScheduleResult {
  status: ReminderScheduleStatusCode;
  statusLabel: 'OS 예약 완료' | '권한 필요' | '앱 내 표시';
  detailMessage: string;
  notificationId: string | null;
  scheduledNotificationIds?: string[];
  scheduledCount?: number;
  repeatCoverageMessage?: string | null;
  nextTriggerAt: number | null;
  nextTriggerLabel: string | null;
}

export interface ReminderCapabilityInfo {
  platform: string;
  supportsBackgroundOsNotifications: boolean;
  supportsWebNotifications: boolean;
  webPermission: WebNotificationPermissionState;
  summaryLabel: string;
  detailDescription: string;
}

export const MONTHLY_PRE_SCHEDULE_COUNT = 6;
export const FUTURE_DAILY_PRE_SCHEDULE_COUNT = 7;
export const FUTURE_WEEKLY_PRE_SCHEDULE_COUNT = 6;

let handlerInitialized = false;
const scheduledIdMemoryCache = new Map<string, string[]>();
const lastScheduleStatusByNoteId = new Map<string, ReminderScheduleResult>();
const noteScheduleQueueMap = new Map<string, Promise<unknown>>();
const noteScheduleGenerationMap = new Map<string, number>();
let idMapLoadedFromStorage = false;

function runSerializedForNote<T>(noteId: string, fn: (myGen: number) => Promise<T>): Promise<T> {
  const myGen = (noteScheduleGenerationMap.get(noteId) || 0) + 1;
  noteScheduleGenerationMap.set(noteId, myGen);
  const prev = noteScheduleQueueMap.get(noteId) || Promise.resolve();
  const next = prev
    .catch(() => {})
    .then(() => fn(myGen));
  noteScheduleQueueMap.set(noteId, next);
  return next;
}

function resolveAnchorDayOfMonth(reminder: ReminderInfo, fallbackDate: Date): number {
  if (typeof reminder.repeatDay === 'number' && reminder.repeatDay >= 1 && reminder.repeatDay <= 31) {
    return reminder.repeatDay;
  }
  const srcDateStr = reminder.baseDate || reminder.date;
  if (typeof srcDateStr === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(srcDateStr)) {
    const parsedDay = Number(srcDateStr.split('-')[2]);
    if (parsedDay >= 1 && parsedDay <= 31) return parsedDay;
  }
  return fallbackDate.getDate();
}

export function computeRepeatingDatesForPreSchedule(
  reminder: ReminderInfo,
  firstScheduledDate: Date,
  maxCount = 6
): Date[] {
  const repeat = reminder.repeat || 'none';
  if (repeat === 'none' || maxCount <= 1) {
    return [new Date(firstScheduledDate.getTime())];
  }

  const dates: Date[] = [new Date(firstScheduledDate.getTime())];
  const anchorDay = resolveAnchorDayOfMonth(reminder, firstScheduledDate);
  let current = new Date(firstScheduledDate.getTime());

  for (let i = 1; i < maxCount; i++) {
    const next = new Date(current.getTime());
    if (repeat === 'daily') {
      next.setDate(next.getDate() + 1);
    } else if (repeat === 'weekly') {
      next.setDate(next.getDate() + 7);
    } else if (repeat === 'monthly') {
      const targetYear = next.getFullYear();
      const targetMonth = next.getMonth() + 1;
      const lastDay = new Date(targetYear, targetMonth + 1, 0).getDate();
      next.setFullYear(targetYear, targetMonth, Math.min(anchorDay, lastDay));
    }
    dates.push(next);
    current = next;
  }

  return dates;
}

export function getReminderRepeatCoverageMessage(
  repeat: ReminderInfo['repeat'] | undefined,
  msUntil: number | null,
  isNativeOs: boolean
): string | null {
  if (!repeat || repeat === 'none') return null;
  if (!isNativeOs) {
    return '반복 설정은 저장되며 앱이 열려 있을 때 다음 회차가 자동 갱신됩니다. 기기를 닫은 상태의 연속 반복은 Android/iOS OS 예약에서 지원됩니다.';
  }
  if (repeat === 'monthly') {
    return `월 반복(말일 자동 보정)은 앱을 다시 열지 않아도 2회차 이후가 울리도록 다음 ${MONTHLY_PRE_SCHEDULE_COUNT}개월분까지 OS에 미리 예약되며, 앱을 열면 계속 연장됩니다.`;
  }
  if (repeat === 'daily' && msUntil !== null && msUntil > 24 * 60 * 60 * 1000) {
    return `24시간 이후 시작되는 매일 반복은 시작일부터 다음 ${FUTURE_DAILY_PRE_SCHEDULE_COUNT}일분까지 OS에 미리 예약되며, 앱을 열면 계속 연장됩니다.`;
  }
  if (repeat === 'weekly' && msUntil !== null && msUntil > 7 * 24 * 60 * 60 * 1000) {
    return `7일 이후 시작되는 매주 반복은 시작일부터 다음 ${FUTURE_WEEKLY_PRE_SCHEDULE_COUNT}주분까지 OS에 미리 예약되며, 앱을 열면 계속 연장됩니다.`;
  }
  return '기기 OS 반복 트리거로 앱 재실행 없이도 다음 회차가 계속 예약됩니다.';
}

function getExpoNotificationsModule(): any | null {
  if (Platform.OS === 'web') return null;
  try {
    // Lazy require avoids crashing Node/.test.cjs environments that only mock a subset of expo modules.
    return require('expo-notifications');
  } catch {
    return null;
  }
}

function normalizeStoredIdList(value: unknown): string[] {
  if (typeof value === 'string' && value.trim()) {
    return [value.trim()];
  }
  if (Array.isArray(value)) {
    return value
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .map((v) => v.trim());
  }
  return [];
}

async function loadScheduledIdMap(): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  if (!idMapLoadedFromStorage) {
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEY_REMINDER_NOTIF_IDS);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          for (const [k, v] of Object.entries(parsed)) {
            const ids = normalizeStoredIdList(v);
            if (ids.length > 0) {
              scheduledIdMemoryCache.set(k, ids);
            }
          }
        }
      }
    } catch {
      // ignore read errors on notification tracking map
    }
    idMapLoadedFromStorage = true;
  }
  scheduledIdMemoryCache.forEach((v, k) => {
    out[k] = v;
  });
  return out;
}

async function saveScheduledIdMap(): Promise<void> {
  const obj: Record<string, string[]> = {};
  scheduledIdMemoryCache.forEach((v, k) => {
    if (v.length > 0) obj[k] = v;
  });
  try {
    await AsyncStorage.setItem(STORAGE_KEY_REMINDER_NOTIF_IDS, JSON.stringify(obj));
  } catch {
    // ignore tracking persistence errors
  }
}

export function getWebNotificationPermission(): WebNotificationPermissionState {
  if (Platform.OS !== 'web') return 'unsupported';
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  const perm = (window as any).Notification?.permission;
  if (perm === 'granted' || perm === 'denied' || perm === 'default') {
    return perm;
  }
  return 'unsupported';
}

export function getReminderCapabilityInfo(): ReminderCapabilityInfo {
  const platform = Platform.OS;
  if (platform === 'android' || platform === 'ios') {
    return {
      platform,
      supportsBackgroundOsNotifications: true,
      supportsWebNotifications: false,
      webPermission: 'unsupported',
      summaryLabel: '모바일 OS 백그라운드 예약 알림 지원',
      detailDescription:
        '기기 전원이 켜진 상태에서 앱을 닫거나 화면이 잠겨 있어도 설정한 시각에 OS 알림 센터로 예약 알림이 울립니다.',
    };
  }

  const webPermission = getWebNotificationPermission();
  const supportsWebNotifications = webPermission !== 'unsupported';
  return {
    platform,
    supportsBackgroundOsNotifications: false,
    supportsWebNotifications,
    webPermission,
    summaryLabel: '웹 브라우저 제한 (앱 탭이 열려 있을 때만 동작)',
    detailDescription:
      '웹 브라우저에서는 페이지나 브라우저가 닫히면 예약 알림이 백그라운드에서 실행되지 않습니다. 탭이 열려 있을 때는 인앱 알람 및 브라우저 알림으로 안내하며, 기기 전원이 켜진 상태에서의 앱 백그라운드 예약 알림은 Android/iOS 앱에서 지원됩니다.',
  };
}

export async function initializeReminderNotificationHandler(): Promise<boolean> {
  const Notif = getExpoNotificationsModule();
  if (!Notif) return false;

  try {
    if (!handlerInitialized && typeof Notif.setNotificationHandler === 'function') {
      Notif.setNotificationHandler({
        handleNotification: async () => ({
          shouldShowAlert: true,
          shouldShowBanner: true,
          shouldShowList: true,
          shouldPlaySound: true,
          shouldSetBadge: false,
        }),
      });
      handlerInitialized = true;
    }

    if (Platform.OS === 'android' && typeof Notif.setNotificationChannelAsync === 'function') {
      await Notif.setNotificationChannelAsync(REMINDER_NOTIFICATION_CHANNEL_ID, {
        name: 'StickyCraft 메모 리마인더',
        importance: Notif.AndroidImportance?.HIGH ?? 4,
        vibrationPattern: [0, 250, 250, 250],
        sound: 'default',
        enableVibrate: true,
      });
    }
    return true;
  } catch (e) {
    console.warn('initializeReminderNotificationHandler failed:', e);
    return false;
  }
}

export async function requestReminderPermission(): Promise<{ granted: boolean; status: string }> {
  if (Platform.OS === 'web') {
    const current = getWebNotificationPermission();
    if (current === 'unsupported') {
      return { granted: false, status: 'unsupported' };
    }
    if (current === 'granted') {
      return { granted: true, status: 'granted' };
    }
    try {
      const next = await (window as any).Notification.requestPermission();
      return { granted: next === 'granted', status: String(next) };
    } catch {
      return { granted: false, status: 'error' };
    }
  }

  const Notif = getExpoNotificationsModule();
  if (!Notif) {
    return { granted: false, status: 'unavailable' };
  }

  try {
    await initializeReminderNotificationHandler();
    if (typeof Notif.getPermissionsAsync === 'function') {
      const existing = await Notif.getPermissionsAsync();
      if (existing?.granted || existing?.status === 'granted') {
        return { granted: true, status: 'granted' };
      }
    }
    if (typeof Notif.requestPermissionsAsync === 'function') {
      const res = await Notif.requestPermissionsAsync();
      const granted = Boolean(res?.granted || res?.status === 'granted');
      return { granted, status: String(res?.status || (granted ? 'granted' : 'denied')) };
    }
    return { granted: false, status: 'unsupported' };
  } catch {
    return { granted: false, status: 'error' };
  }
}

function buildReminderNotificationCopy(
  note: Note,
  isProtectedOverride?: boolean
): { title: string; body: string } {
  if (note.isLocked || isProtectedOverride) {
    return {
      title: '🔒 StickyCraft 잠긴 메모 리마인더',
      body: '예약한 리마인더 시각입니다. 앱에서 잠금을 해제해 내용을 확인하세요.',
    };
  }

  const displayTitle = getNoteDisplayTitle(note, '메모 리마인더');
  const rawBody = (note.content || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 2)
    .join(' ');
  const body =
    rawBody.length > 0
      ? rawBody.length > 100
        ? `${rawBody.slice(0, 99)}…`
        : rawBody
      : Array.isArray(note.checklist) && note.checklist.length > 0
      ? `할 일 ${note.checklist.filter((c) => !c.completed).length}개 남음`
      : '설정한 리마인더 시각입니다.';

  return {
    title: `⏰ ${displayTitle}`,
    body,
  };
}

function advanceRepeatDateToFuture(
  rem: ReminderInfo,
  parseScheduledDate: (reminder?: ReminderInfo) => Date | null,
  nowMs: number
): Date | null {
  const repeat = rem.repeat || 'none';
  if (repeat === 'none') return null;
  const anchorRem: ReminderInfo = {
    ...rem,
    date: rem.baseDate || rem.date,
    time: rem.baseTime ?? rem.time,
  };
  const base = parseScheduledDate(anchorRem);
  if (!base) return null;
  if (base.getTime() > nowMs) return base;

  const hh = base.getHours();
  const mm = base.getMinutes();
  const ss = base.getSeconds();
  const ms = base.getMilliseconds();

  // O(1) 산술 계산으로 450일 이상 지난 반복 알림도 루프 상한 없이 다음 미래 회차를 반환 (#133)
  if (repeat === 'daily') {
    const dayMs = 24 * 60 * 60 * 1000;
    const steps = Math.floor((nowMs - base.getTime()) / dayMs) + 1;
    const next = new Date(base.getTime());
    next.setDate(next.getDate() + steps);
    next.setHours(hh, mm, ss, ms);
    if (next.getTime() <= nowMs) next.setDate(next.getDate() + 1);
    return next;
  }
  if (repeat === 'weekly') {
    const weekMs = 7 * 24 * 60 * 60 * 1000;
    const steps = Math.floor((nowMs - base.getTime()) / weekMs) + 1;
    const next = new Date(base.getTime());
    next.setDate(next.getDate() + steps * 7);
    next.setHours(hh, mm, ss, ms);
    if (next.getTime() <= nowMs) next.setDate(next.getDate() + 7);
    return next;
  }
  if (repeat === 'monthly') {
    const anchorDay = resolveAnchorDayOfMonth(rem, base);
    const nowDate = new Date(nowMs);
    let y = nowDate.getFullYear();
    let m = nowDate.getMonth();
    const buildMonthDate = (yy: number, mmIdx: number) => {
      const lastDay = new Date(yy, mmIdx + 1, 0).getDate();
      return new Date(yy, mmIdx, Math.min(anchorDay, lastDay), hh, mm, ss, ms);
    };
    let candidate = buildMonthDate(y, m);
    if (candidate.getTime() <= nowMs) {
      m += 1;
      if (m > 11) {
        m = 0;
        y += 1;
      }
      candidate = buildMonthDate(y, m);
    }
    return candidate.getTime() > nowMs ? candidate : null;
  }
  return null;
}

export function formatNextReminderTrigger(
  reminder: ReminderInfo | undefined | null,
  parseScheduledDate: (reminder?: ReminderInfo) => Date | null
): { timestamp: number | null; label: string | null; relativeLabel: string | null } {
  if (!reminder?.date) {
    return { timestamp: null, label: null, relativeLabel: null };
  }
  const effectiveReminder: ReminderInfo = reminder.time
    ? reminder
    : { ...reminder, time: '09:00' };
  let scheduled = parseScheduledDate(effectiveReminder);
  if (!scheduled) {
    return { timestamp: null, label: null, relativeLabel: null };
  }
  // 지난 반복 회차라면 실제 OS 예약과 동일한 다음 미래 회차를 표시 (#131)
  if (
    effectiveReminder.repeat &&
    effectiveReminder.repeat !== 'none' &&
    scheduled.getTime() <= Date.now()
  ) {
    const nextFuture = advanceRepeatDateToFuture(
      effectiveReminder,
      parseScheduledDate,
      Date.now()
    );
    if (nextFuture) {
      scheduled = nextFuture;
    }
  }
  const ts = scheduled.getTime();
  const baseLabel = reminder.time
    ? formatLocalDateTime(scheduled)
    : `${reminder.date} (알림 시각 미지정)`;
  const diffMin = Math.round((ts - Date.now()) / 60_000);
  let relativeLabel: string | null = null;
  if (diffMin <= 0) {
    relativeLabel = '도래함';
  } else if (diffMin < 60) {
    relativeLabel = `${diffMin}분 후`;
  } else if (diffMin < 24 * 60) {
    const hrs = Math.floor(diffMin / 60);
    const mins = diffMin % 60;
    relativeLabel = mins > 0 ? `${hrs}시간 ${mins}분 후` : `${hrs}시간 후`;
  } else {
    const days = Math.floor(diffMin / (24 * 60));
    relativeLabel = `${days}일 후`;
  }
  return { timestamp: ts, label: baseLabel, relativeLabel };
}

export function getCachedReminderScheduleStatus(
  noteId: string
): ReminderScheduleResult | null {
  return lastScheduleStatusByNoteId.get(noteId) || null;
}

export async function inspectReminderScheduleStatus(
  note: Note | null | undefined,
  parseScheduledDate: (reminder?: ReminderInfo) => Date | null
): Promise<ReminderScheduleResult> {
  const triggerInfo = formatNextReminderTrigger(note?.reminder, parseScheduledDate);
  if (!note?.id || !note.reminder || note.reminder.isCompleted || note.isDeleted || note.isArchived) {
    return {
      status: 'in_app_only',
      statusLabel: '앱 내 표시',
      detailMessage: '활성화된 예약 알림이 없습니다.',
      notificationId: null,
      scheduledNotificationIds: [],
      scheduledCount: 0,
      repeatCoverageMessage: null,
      nextTriggerAt: triggerInfo.timestamp,
      nextTriggerLabel: triggerInfo.label,
    };
  }

  await loadScheduledIdMap();
  const cachedIds = scheduledIdMemoryCache.get(note.id) || [];
  const cachedId = cachedIds[0] || null;
  const Notif = getExpoNotificationsModule();
  const isNativeOs = Platform.OS !== 'web' && Boolean(Notif && typeof Notif.scheduleNotificationAsync === 'function');
  const msUntil = triggerInfo.timestamp !== null ? triggerInfo.timestamp - Date.now() : null;
  const repeatCoverage = getReminderRepeatCoverageMessage(note.reminder.repeat, msUntil, isNativeOs);

  if (!isNativeOs) {
    const webPerm = getWebNotificationPermission();
    const detailMessage =
      Platform.OS === 'web'
        ? webPerm === 'granted'
          ? '웹 브라우저가 열려 있는 동안 인앱 알람 및 브라우저 알림으로 표시됩니다.'
          : '웹 환경에서는 OS 백그라운드 예약 대신 앱이 열려 있을 때 인앱 알람으로 표시됩니다.'
        : '현재 실행 환경에서는 인앱 알람으로 표시됩니다.';
    return {
      status: 'in_app_only',
      statusLabel: '앱 내 표시',
      detailMessage,
      notificationId: null,
      scheduledNotificationIds: [],
      scheduledCount: 0,
      repeatCoverageMessage: repeatCoverage,
      nextTriggerAt: triggerInfo.timestamp,
      nextTriggerLabel: triggerInfo.label,
    };
  }

  try {
    if (typeof Notif.getPermissionsAsync === 'function') {
      const perm = await Notif.getPermissionsAsync();
      if (!perm?.granted && perm?.status !== 'granted') {
        return {
          status: 'permission_required',
          statusLabel: '권한 필요',
          detailMessage: 'OS 알림 권한이 없어 백그라운드 예약이 보류되었습니다. 권한을 허용해 주세요.',
          notificationId: null,
          scheduledNotificationIds: [],
          scheduledCount: 0,
          repeatCoverageMessage: repeatCoverage,
          nextTriggerAt: triggerInfo.timestamp,
          nextTriggerLabel: triggerInfo.label,
        };
      }
    }
  } catch {
    return {
      status: 'permission_required',
      statusLabel: '권한 필요',
      detailMessage: 'OS 알림 권한 상태를 확인할 수 없습니다. 권한 설정을 확인해 주세요.',
      notificationId: null,
      scheduledNotificationIds: [],
      scheduledCount: 0,
      repeatCoverageMessage: repeatCoverage,
      nextTriggerAt: triggerInfo.timestamp,
      nextTriggerLabel: triggerInfo.label,
    };
  }

  if (cachedId) {
    return {
      status: 'os_scheduled',
      statusLabel: 'OS 예약 완료',
      detailMessage:
        cachedIds.length > 1
          ? `기기 OS 알림 센터에 ${cachedIds.length}회차까지 예약되어 앱을 닫아도 정시에 울립니다.`
          : '기기 OS 알림 센터에 예약이 등록되어 앱을 닫아도 정시에 울립니다.',
      notificationId: cachedId,
      scheduledNotificationIds: cachedIds,
      scheduledCount: cachedIds.length,
      repeatCoverageMessage: repeatCoverage,
      nextTriggerAt: triggerInfo.timestamp,
      nextTriggerLabel: triggerInfo.label,
    };
  }

  return {
    status: 'in_app_only',
    statusLabel: '앱 내 표시',
    detailMessage: 'OS 예약이 등록되지 않아 앱 내 알람으로 표시됩니다. 저장 후 다시 확인하세요.',
    notificationId: null,
    scheduledNotificationIds: [],
    scheduledCount: 0,
    repeatCoverageMessage: repeatCoverage,
    nextTriggerAt: triggerInfo.timestamp,
    nextTriggerLabel: triggerInfo.label,
  };
}

export async function cancelNoteReminderNotification(noteId: string): Promise<void> {
  await loadScheduledIdMap();
  lastScheduleStatusByNoteId.delete(noteId);
  const existingIds = scheduledIdMemoryCache.get(noteId) || [];
  if (existingIds.length === 0) return;

  scheduledIdMemoryCache.delete(noteId);
  await saveScheduledIdMap();

  const Notif = getExpoNotificationsModule();
  if (Notif && typeof Notif.cancelScheduledNotificationAsync === 'function') {
    for (const existingId of existingIds) {
      try {
        await Notif.cancelScheduledNotificationAsync(existingId);
      } catch {
        // ignore cancellation failure if notification already fired/expired
      }
    }
  }
}

export async function syncNoteReminderScheduleWithStatus(
  note: Note | null | undefined,
  parseScheduledDate: (reminder?: ReminderInfo) => Date | null,
  options?: { requestPermissionIfNeeded?: boolean; isProtected?: boolean }
): Promise<ReminderScheduleResult> {
  if (!note?.id) {
    return {
      status: 'in_app_only',
      statusLabel: '앱 내 표시',
      detailMessage: '대상 메모 정보가 없습니다.',
      notificationId: null,
      scheduledNotificationIds: [],
      scheduledCount: 0,
      repeatCoverageMessage: null,
      nextTriggerAt: null,
      nextTriggerLabel: null,
    };
  }
  return runSerializedForNote(note.id, (myGen) =>
    syncNoteReminderScheduleInner(note, parseScheduledDate, options, myGen)
  );
}

async function syncNoteReminderScheduleInner(
  note: Note,
  parseScheduledDate: (reminder?: ReminderInfo) => Date | null,
  options: { requestPermissionIfNeeded?: boolean; isProtected?: boolean } | undefined,
  myGen: number
): Promise<ReminderScheduleResult> {
  const triggerInfo = formatNextReminderTrigger(note?.reminder, parseScheduledDate);
  const recordResult = (res: ReminderScheduleResult): ReminderScheduleResult => {
    if (note?.id) {
      lastScheduleStatusByNoteId.set(note.id, res);
    }
    return res;
  };
  await loadScheduledIdMap();

  const prevIds = scheduledIdMemoryCache.get(note.id) || [];
  const Notif = getExpoNotificationsModule();
  const cancelPrevIds = async () => {
    if (prevIds.length === 0) return;
    scheduledIdMemoryCache.delete(note.id);
    if (Notif && typeof Notif.cancelScheduledNotificationAsync === 'function') {
      for (const prevId of prevIds) {
        try {
          await Notif.cancelScheduledNotificationAsync(prevId);
        } catch {
          // ignore stale notification id
        }
      }
    }
  };

  const repeat = note.reminder?.repeat || 'none';
  const isNativeOs = Boolean(Notif && typeof Notif.scheduleNotificationAsync === 'function');

  if (
    note.isDeleted ||
    note.isArchived ||
    !note.reminder ||
    note.reminder.isCompleted
  ) {
    await cancelPrevIds();
    await saveScheduledIdMap();
    return recordResult({
      status: 'in_app_only',
      statusLabel: '앱 내 표시',
      detailMessage: '완료·보관·삭제된 메모는 OS 예약에서 제외되었습니다.',
      notificationId: null,
      scheduledNotificationIds: [],
      scheduledCount: 0,
      repeatCoverageMessage: null,
      nextTriggerAt: triggerInfo.timestamp,
      nextTriggerLabel: triggerInfo.label,
    });
  }

  const resolveNextFutureAnchor = (
    rem: ReminderInfo,
    nowMs: number
  ): Date | null => advanceRepeatDateToFuture(rem, parseScheduledDate, nowMs);

  const rawScheduledDate = parseScheduledDate(note.reminder);
  const rawMsUntil = rawScheduledDate ? rawScheduledDate.getTime() - Date.now() : null;
  const isSnoozedRepeating =
    repeat !== 'none' &&
    Boolean(note.reminder.baseDate || note.reminder.baseTime) &&
    (note.reminder.baseDate !== note.reminder.date ||
      (note.reminder.baseTime ?? note.reminder.time) !== note.reminder.time);

  // 반복 알림의 회차가 이미 지난 경우 다음 유효 미래 회차를 계산해 기존 예약을 성급히 지우지 않고 재등록
  const futureRepeatDate =
    repeat !== 'none' && (rawMsUntil === null || rawMsUntil <= 0 || isSnoozedRepeating)
      ? resolveNextFutureAnchor(note.reminder, Date.now())
      : rawScheduledDate;
  const scheduledDate =
    rawScheduledDate && rawMsUntil !== null && rawMsUntil > 0
      ? rawScheduledDate
      : futureRepeatDate;
  const msUntil = scheduledDate ? scheduledDate.getTime() - Date.now() : null;
  const repeatCoverage = getReminderRepeatCoverageMessage(repeat, msUntil, isNativeOs);

  if (!scheduledDate || (msUntil !== null && msUntil <= 0)) {
    await cancelPrevIds();
    await saveScheduledIdMap();
    return recordResult({
      status: 'in_app_only',
      statusLabel: '앱 내 표시',
      detailMessage: '예약 시각이 현재 시각 이후가 아니어서 인앱 알람으로만 확인됩니다.',
      notificationId: null,
      scheduledNotificationIds: [],
      scheduledCount: 0,
      repeatCoverageMessage: repeatCoverage,
      nextTriggerAt: triggerInfo.timestamp,
      nextTriggerLabel: triggerInfo.label,
    });
  }

  if (!isNativeOs) {
    await saveScheduledIdMap();
    const webPerm = Platform.OS === 'web' ? getWebNotificationPermission() : 'unsupported';
    return recordResult({
      status: 'in_app_only',
      statusLabel: '앱 내 표시',
      detailMessage:
        Platform.OS === 'web'
          ? webPerm === 'granted'
            ? '웹 브라우저가 열려 있을 때 인앱 알람 및 브라우저 알림으로 표시됩니다.'
            : '웹 환경에서는 OS 백그라운드 알림 대신 앱이 열려 있을 때 인앱 알람으로 표시됩니다.'
          : '현재 환경에서는 OS 백그라운드 예약 대신 앱 내 알람으로 표시됩니다.',
      notificationId: null,
      scheduledNotificationIds: [],
      scheduledCount: 0,
      repeatCoverageMessage: repeatCoverage,
      nextTriggerAt: triggerInfo.timestamp,
      nextTriggerLabel: triggerInfo.label,
    });
  }

  try {
    await initializeReminderNotificationHandler();
    if (options?.requestPermissionIfNeeded) {
      const perm = await requestReminderPermission();
      if (!perm.granted) {
        await saveScheduledIdMap();
        return recordResult({
          status: 'permission_required',
          statusLabel: '권한 필요',
          detailMessage:
            'OS 알림 권한이 거부되었거나 허용되지 않아 앱 내 알람으로만 동작합니다. 기기 설정에서 알림 권한을 허용해 주세요.',
          notificationId: null,
          scheduledNotificationIds: [],
          scheduledCount: 0,
          repeatCoverageMessage: repeatCoverage,
          nextTriggerAt: triggerInfo.timestamp,
          nextTriggerLabel: triggerInfo.label,
        });
      }
    } else if (typeof Notif.getPermissionsAsync === 'function') {
      const perm = await Notif.getPermissionsAsync();
      if (!perm?.granted && perm?.status !== 'granted') {
        await saveScheduledIdMap();
        return recordResult({
          status: 'permission_required',
          statusLabel: '권한 필요',
          detailMessage:
            'OS 알림 권한이 필요합니다. 권한을 허용하면 앱이 닫혀 있어도 알림을 받을 수 있습니다.',
          notificationId: null,
          scheduledNotificationIds: [],
          scheduledCount: 0,
          repeatCoverageMessage: repeatCoverage,
          nextTriggerAt: triggerInfo.timestamp,
          nextTriggerLabel: triggerInfo.label,
        });
      }
    }

    const triggerTypes = Notif.SchedulableTriggerInputTypes || {};
    const copy = buildReminderNotificationCopy(note, options?.isProtected);
    const repeatBaseDate = (repeat !== 'none' && futureRepeatDate) ? futureRepeatDate : scheduledDate;
    const effectiveMsUntil = repeatBaseDate.getTime() - Date.now();
    const hour = repeatBaseDate.getHours();
    const minute = repeatBaseDate.getMinutes();

    const scheduledIds: string[] = [];

    // 미룬 반복 알림이면 미룬 시각에는 1회성 DATE 알림을 추가 예약하고, 반복 트리거는 원래 기준 시각(baseDate/baseTime) 유지
    if (isSnoozedRepeating && rawScheduledDate && rawMsUntil !== null && rawMsUntil > 0) {
      try {
        const snoozeId: string = await Notif.scheduleNotificationAsync({
          content: {
            title: copy.title,
            body: copy.body,
            sound: 'default',
            data: {
              noteId: note.id,
              reminderDate: note.reminder.date,
              reminderTime: note.reminder.time || '09:00',
              isSnoozeOneShot: true,
            },
          },
          trigger: {
            type: triggerTypes.DATE || 'date',
            date: rawScheduledDate,
            channelId: REMINDER_NOTIFICATION_CHANNEL_ID,
          },
        });
        if (snoozeId) scheduledIds.push(snoozeId);
      } catch {
        // continue scheduling the repeating anchor below
      }
    }

    if (repeat === 'daily' && effectiveMsUntil <= 24 * 60 * 60 * 1000) {
      const notifId: string = await Notif.scheduleNotificationAsync({
        content: {
          title: copy.title,
          body: copy.body,
          sound: 'default',
          data: {
            noteId: note.id,
            reminderDate: note.reminder.baseDate || note.reminder.date,
            reminderTime: note.reminder.baseTime || note.reminder.time || '09:00',
          },
        },
        trigger: {
          type: triggerTypes.DAILY || 'daily',
          channelId: REMINDER_NOTIFICATION_CHANNEL_ID,
          hour,
          minute,
        },
      });
      if (notifId) scheduledIds.push(notifId);
    } else if (repeat === 'weekly' && effectiveMsUntil <= 7 * 24 * 60 * 60 * 1000) {
      const notifId: string = await Notif.scheduleNotificationAsync({
        content: {
          title: copy.title,
          body: copy.body,
          sound: 'default',
          data: {
            noteId: note.id,
            reminderDate: note.reminder.baseDate || note.reminder.date,
            reminderTime: note.reminder.baseTime || note.reminder.time || '09:00',
          },
        },
        trigger: {
          type: triggerTypes.WEEKLY || 'weekly',
          channelId: REMINDER_NOTIFICATION_CHANNEL_ID,
          weekday: repeatBaseDate.getDay() + 1,
          hour,
          minute,
        },
      });
      if (notifId) scheduledIds.push(notifId);
    } else {
      const preScheduleCount =
        repeat === 'monthly'
          ? MONTHLY_PRE_SCHEDULE_COUNT
          : repeat === 'daily'
          ? FUTURE_DAILY_PRE_SCHEDULE_COUNT
          : repeat === 'weekly'
          ? FUTURE_WEEKLY_PRE_SCHEDULE_COUNT
          : 1;
      const occurrences = computeRepeatingDatesForPreSchedule(
        {
          ...note.reminder,
          date: note.reminder.baseDate || note.reminder.date,
          time: note.reminder.baseTime ?? note.reminder.time,
        },
        repeatBaseDate,
        preScheduleCount
      );
      for (let idx = 0; idx < occurrences.length; idx++) {
        const occDate = occurrences[idx];
        const ymd = `${occDate.getFullYear()}-${String(occDate.getMonth() + 1).padStart(
          2,
          '0'
        )}-${String(occDate.getDate()).padStart(2, '0')}`;
        try {
          const notifId: string = await Notif.scheduleNotificationAsync({
            content: {
              title: copy.title,
              body: copy.body,
              sound: 'default',
              data: {
                noteId: note.id,
                reminderDate: ymd,
                reminderTime: note.reminder.time || '09:00',
                occurrenceIndex: idx,
              },
            },
            trigger: {
              type: triggerTypes.DATE || 'date',
              date: occDate,
              channelId: REMINDER_NOTIFICATION_CHANNEL_ID,
            },
          });
          if (notifId) scheduledIds.push(notifId);
        } catch (occErr) {
          if (idx === 0) throw occErr;
          break;
        }
      }
    }

    if (scheduledIds.length > 0) {
      if ((noteScheduleGenerationMap.get(note.id) || 0) !== myGen) {
        if (Notif && typeof Notif.cancelScheduledNotificationAsync === 'function') {
          for (const staleId of scheduledIds) {
            try {
              await Notif.cancelScheduledNotificationAsync(staleId);
            } catch {
              // ignore
            }
          }
        }
        return {
          status: 'in_app_only',
          statusLabel: '앱 내 표시',
          detailMessage: '최신 알림 설정으로 대체되었습니다.',
          notificationId: null,
          scheduledNotificationIds: [],
          scheduledCount: 0,
          repeatCoverageMessage: repeatCoverage,
          nextTriggerAt: triggerInfo.timestamp,
          nextTriggerLabel: triggerInfo.label,
        };
      }
      await cancelPrevIds();
      scheduledIdMemoryCache.set(note.id, scheduledIds);
      await saveScheduledIdMap();
      return recordResult({
        status: 'os_scheduled',
        statusLabel: 'OS 예약 완료',
        detailMessage:
          scheduledIds.length > 1
            ? `기기 OS 알림 센터에 ${scheduledIds.length}회차까지 예약이 완료되었습니다. 앱이 닫혀 있어도 정시에 알림이 울립니다.`
            : '기기 OS 알림 센터에 예약이 완료되었습니다. 앱이 닫혀 있어도 정시에 알림이 울립니다.',
        notificationId: scheduledIds[0],
        scheduledNotificationIds: scheduledIds,
        scheduledCount: scheduledIds.length,
        repeatCoverageMessage: repeatCoverage,
        nextTriggerAt: triggerInfo.timestamp,
        nextTriggerLabel: triggerInfo.label,
      });
    }
  } catch (e) {
    console.warn('syncNoteReminderSchedule failed:', e);
  }

  await saveScheduledIdMap();
  return recordResult({
    status: 'in_app_only',
    statusLabel: '앱 내 표시',
    detailMessage: 'OS 알림 예약에 실패하여 앱 내 알람으로 표시됩니다.',
    notificationId: null,
    scheduledNotificationIds: [],
    scheduledCount: 0,
    repeatCoverageMessage: repeatCoverage,
    nextTriggerAt: triggerInfo.timestamp,
    nextTriggerLabel: triggerInfo.label,
  });
}

export async function syncNoteReminderSchedule(
  note: Note | null | undefined,
  parseScheduledDate: (reminder?: ReminderInfo) => Date | null,
  options?: { requestPermissionIfNeeded?: boolean; isProtected?: boolean }
): Promise<string | null> {
  const res = await syncNoteReminderScheduleWithStatus(note, parseScheduledDate, options);
  return res.notificationId;
}

export async function resyncAllNoteReminders(
  notes: Note[],
  parseScheduledDate: (reminder?: ReminderInfo) => Date | null
): Promise<number> {
  await loadScheduledIdMap();
  const activeNoteIds = new Set(
    notes
      .filter((n) => !n.isDeleted && !n.isArchived && n.reminder && !n.reminder.isCompleted)
      .map((n) => n.id)
  );

  // Clean up orphaned scheduled notifications for removed/archived/completed notes
  const orphanNoteIds = Array.from(scheduledIdMemoryCache.keys()).filter(
    (id) => !activeNoteIds.has(id)
  );
  for (const orphanId of orphanNoteIds) {
    await cancelNoteReminderNotification(orphanId);
  }

  let scheduledCount = 0;
  for (const note of notes) {
    if (activeNoteIds.has(note.id)) {
      const isProtected = getEffectiveLockState(notes, note).isProtected;
      const id = await syncNoteReminderSchedule(note, parseScheduledDate, { isProtected });
      if (id) scheduledCount += 1;
    }
  }
  return scheduledCount;
}

export function showWebReminderNotification(
  note: Note,
  options?: { isProtected?: boolean }
): boolean {
  if (Platform.OS !== 'web') return false;
  if (getWebNotificationPermission() !== 'granted') return false;

  try {
    const copy = buildReminderNotificationCopy(note, options?.isProtected);
    const WebNotif = (window as any).Notification;
    new WebNotif(copy.title, {
      body: copy.body,
      tag: `stickycraft-reminder-${note.id}`,
      requireInteraction: Boolean(note.reminder?.pinToStatusBar),
    });
    return true;
  } catch {
    return false;
  }
}
