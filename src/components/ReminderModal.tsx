import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  TextInput,
  Platform,
  ScrollView,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { parseReminderScheduledDate, useNoteStore } from '../store/useNoteStore';
import { getEffectiveLockState } from '../utils/pdfSourceLink';
import { Note, ReminderInfo } from '../types/note';
import { useWebEscapeKey } from '../utils/useWebEscapeKey';
import {
  formatNextReminderTrigger,
  getCachedReminderScheduleStatus,
  getReminderCapabilityInfo,
  getReminderRepeatCoverageMessage,
  inspectReminderScheduleStatus,
  requestReminderPermission,
  syncNoteReminderScheduleWithStatus,
  ReminderScheduleResult,
} from '../utils/reminderNotifications';

interface Props {
  visible: boolean;
  note: Note | null;
  onClose: () => void;
}

export const ReminderModal: React.FC<Props> = ({ visible, note, onClose }) => {
  const setNoteReminder = useNoteStore((s) => s.setNoteReminder);
  const { height: windowHeight } = useWindowDimensions();

  const [date, setDate] = useState('');
  const [time, setTime] = useState('09:00');
  const [repeat, setRepeat] = useState<'none' | 'daily' | 'weekly' | 'monthly'>('none');
  const [pinToStatusBar, setPinToStatusBar] = useState(false);

  const [saveError, setSaveError] = useState('');
  const [shortcutFeedback, setShortcutFeedback] = useState('');
  const [isCustomInputHighlighted, setIsCustomInputHighlighted] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [savedNoticeVisible, setSavedNoticeVisible] = useState(false);
  const [scheduleStatus, setScheduleStatus] = useState<ReminderScheduleResult | null>(null);
  const [notifPermStatus, setNotifPermStatus] = useState<string>(() =>
    getReminderCapabilityInfo().webPermission
  );
  const [notifPermFeedback, setNotifPermFeedback] = useState('');
  const dateInputRef = useRef<TextInput | null>(null);
  const reminderCapability = getReminderCapabilityInfo();
  useWebEscapeKey(Boolean(visible && note), onClose);

  useEffect(() => {
    setSaveError('');
    setShortcutFeedback('');
    setIsCustomInputHighlighted(false);
    setSavedNoticeVisible(false);
    if (note && note.reminder) {
      setDate(note.reminder.date || '');
      setTime(note.reminder.time || '09:00');
      setRepeat(note.reminder.repeat || 'none');
      setPinToStatusBar(!!note.reminder.pinToStatusBar);
      const cached = getCachedReminderScheduleStatus(note.id);
      if (cached) {
        setScheduleStatus(cached);
      } else {
        void inspectReminderScheduleStatus(note, parseReminderScheduledDate).then((res) => {
          setScheduleStatus(res);
        });
      }
    } else {
      const today = new Date();
      const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(
        today.getDate()
      ).padStart(2, '0')}`;
      setDate(todayStr);
      setTime('09:00');
      setRepeat('none');
      setPinToStatusBar(false);
      setScheduleStatus(null);
    }
  }, [note, visible]);

  if (!visible || !note) return null;

  const formatLocalYmd = (target: Date) =>
    `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-${String(
      target.getDate()
    ).padStart(2, '0')}`;

  const handleSetQuickDate = (offsetDays: number) => {
    const target = new Date();
    target.setDate(target.getDate() + offsetDays);
    setDate(formatLocalYmd(target));
    setSavedNoticeVisible(false);
  };

  const handleSetQuickTimeOffset = (offsetMinutes: number, feedbackLabel?: string) => {
    const target = new Date(Date.now() + offsetMinutes * 60_000);
    const targetDate = formatLocalYmd(target);
    const targetTime = `${String(target.getHours()).padStart(2, '0')}:${String(
      target.getMinutes()
    ).padStart(2, '0')}`;
    setDate(targetDate);
    setTime(targetTime);
    setSavedNoticeVisible(false);
    setShortcutFeedback(
      feedbackLabel || `${targetDate} ${targetTime}로 설정되었습니다. 아래 '알람 저장'을 눌러 적용하세요.`
    );
  };

  const handleSetTonightShortcut = () => {
    const now = new Date();
    const hour = now.getHours();
    const target = new Date(now);
    let targetTime = '19:00';
    let noteText = '오늘 저녁(19:00)으로 설정되었습니다.';
    if (hour >= 19 && hour < 21) {
      targetTime = '21:00';
      noteText = '19시가 지나 오늘 밤(21:00)으로 설정되었습니다.';
    } else if (hour >= 21) {
      target.setDate(target.getDate() + 1);
      targetTime = '19:00';
      noteText = '오늘 저녁 시간이 지나 내일 저녁(19:00)으로 설정되었습니다.';
    }
    setDate(formatLocalYmd(target));
    setTime(targetTime);
    setSaveError('');
    setSavedNoticeVisible(false);
    setShortcutFeedback(`${noteText} '알람 저장'을 눌러 적용하세요.`);
  };

  const handleFocusCustomPicker = () => {
    setIsCustomInputHighlighted(true);
    setSaveError('');
    setSavedNoticeVisible(false);
    setShortcutFeedback('아래 날짜(YYYY-MM-DD)와 시간(HH:mm)을 직접 입력하세요.');
    dateInputRef.current?.focus?.();
  };

  const scheduled = parseReminderScheduledDate({ date, time });
  const liveTriggerPreview = formatNextReminderTrigger(
    { date, time, repeat },
    parseReminderScheduledDate
  );

  const handleSaveReminder = async () => {
    if (!scheduled || scheduled.getTime() <= Date.now()) {
      setSaveError('미래의 날짜와 시간을 입력하세요. 예: 2027-01-15 09:00');
      return;
    }

    const reminder: ReminderInfo = {
      date,
      time,
      isCompleted: false,
      pinToStatusBar,
      repeat,
      repeatDay:
        repeat === 'monthly'
          ? (note.reminder?.date === date ? note.reminder.repeatDay : undefined) ??
            scheduled.getDate()
          : undefined,
    };

    setIsSaving(true);
    setSaveError('');
    try {
      setNoteReminder(note.id, reminder, { skipSchedule: true });
      const updatedNote: Note = {
        ...note,
        reminder,
        updatedAt: Date.now(),
      };
      const allNotes = useNoteStore.getState().notes;
      const isProtected = getEffectiveLockState(allNotes, updatedNote).isProtected;
      const result = await syncNoteReminderScheduleWithStatus(
        updatedNote,
        parseReminderScheduledDate,
        { requestPermissionIfNeeded: true, isProtected }
      );
      setScheduleStatus(result);
      setSavedNoticeVisible(true);
      if (result.status === 'os_scheduled') {
        setNotifPermStatus('granted');
      } else if (result.status === 'permission_required') {
        setNotifPermStatus('denied');
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleRemoveReminder = () => {
    setNoteReminder(note.id, undefined);
    setScheduleStatus(null);
    setSavedNoticeVisible(false);
    onClose();
  };

  const maxModalHeight = Math.min(720, Math.max(380, Math.round(windowHeight * 0.9)));
  const maxScrollHeight = Math.max(180, maxModalHeight - 156);

  const displayedStatus = scheduleStatus;
  const statusPalette =
    displayedStatus?.status === 'os_scheduled'
      ? { bg: '#ECFDF5', border: '#6EE7B7', badgeBg: '#059669', text: '#065F46' }
      : displayedStatus?.status === 'permission_required'
      ? { bg: '#FEF2F2', border: '#FCA5A5', badgeBg: '#DC2626', text: '#991B1B' }
      : { bg: '#FFFBEB', border: '#FDE68A', badgeBg: '#D97706', text: '#92400E' };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <View
          style={[styles.container, { maxHeight: maxModalHeight }]}
          accessibilityViewIsModal
          role="dialog"
          aria-modal={true}
        >
          {/* Fixed Header */}
          <View style={styles.headerSection}>
            <View style={styles.header}>
              <View style={styles.headerLeft}>
                <View style={styles.iconCircle}>
                  <Ionicons name="alarm" size={20} color="#DC2626" />
                </View>
                <Text style={styles.title}>알람 & 리마인더</Text>
              </View>
              <TouchableOpacity
                onPress={onClose}
                style={styles.closeBtn}
                accessibilityRole="button"
                accessibilityLabel="알람 설정 닫기"
              >
                <Ionicons name="close" size={22} color="#64748B" />
              </TouchableOpacity>
            </View>

            <Text style={styles.noteTargetTitle} numberOfLines={1}>
              대상 메모: {note.title || '제목 없는 메모'}
            </Text>
          </View>

          {/* Scrollable Input Region */}
          <ScrollView
            style={[styles.scrollBody, { maxHeight: maxScrollHeight }]}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
          >
            {/* Saved / Current OS Status & Next Trigger Time Card */}
            {displayedStatus && (
              <View
                style={{
                  backgroundColor: statusPalette.bg,
                  borderWidth: 1.5,
                  borderColor: statusPalette.border,
                  borderRadius: 12,
                  padding: 11,
                  marginBottom: 12,
                  gap: 5,
                }}
                accessibilityLiveRegion="polite"
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <View
                      style={{
                        backgroundColor: statusPalette.badgeBg,
                        paddingHorizontal: 8,
                        paddingVertical: 3,
                        borderRadius: 999,
                      }}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '800', color: '#FFFFFF' }}>
                        {displayedStatus.statusLabel}
                      </Text>
                    </View>
                    {savedNoticeVisible && (
                      <Text style={{ fontSize: 11.5, fontWeight: '800', color: statusPalette.text }}>
                        저장됨
                      </Text>
                    )}
                  </View>
                  {savedNoticeVisible && (
                    <TouchableOpacity
                      onPress={onClose}
                      accessibilityRole="button"
                      accessibilityLabel="저장 확인 후 닫기"
                      style={{
                        paddingHorizontal: 8,
                        paddingVertical: 3,
                        borderRadius: 6,
                        backgroundColor: '#FFFFFF',
                        borderWidth: 1,
                        borderColor: statusPalette.border,
                      }}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: statusPalette.text }}>
                        완료 · 닫기
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>

                {displayedStatus.nextTriggerLabel && (
                  <Text style={{ fontSize: 12, fontWeight: '800', color: '#0F172A' }}>
                    ⏰ 다음 알림 시각: {displayedStatus.nextTriggerLabel}
                    {liveTriggerPreview.relativeLabel ? ` (${liveTriggerPreview.relativeLabel})` : ''}
                  </Text>
                )}
                <Text style={{ fontSize: 11, lineHeight: 16, color: statusPalette.text }}>
                  {displayedStatus.detailMessage}
                </Text>
                {Boolean(displayedStatus.repeatCoverageMessage) && (
                  <Text style={{ fontSize: 10.5, lineHeight: 15, color: statusPalette.text }}>
                    🔁 {displayedStatus.repeatCoverageMessage}
                  </Text>
                )}
              </View>
            )}

            {/* Snooze & Quick Shortcuts */}
            <Text style={styles.label}>스누즈 · 빠른 예약</Text>
            <View style={styles.quickDateRow}>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="5분 후 다시 알림"
                style={[styles.quickDateBtn, styles.snoozeShortcutBtn]}
                onPress={() => {
                  setSaveError('');
                  handleSetQuickTimeOffset(5, '5분 후로 설정되었습니다.');
                }}
              >
                <Text style={styles.snoozeShortcutText}>5분 후</Text>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="오늘 저녁 다시 알림"
                style={[styles.quickDateBtn, styles.snoozeShortcutBtn]}
                onPress={handleSetTonightShortcut}
              >
                <Text style={styles.snoozeShortcutText}>오늘 저녁</Text>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="날짜와 시간 직접 선택"
                style={[
                  styles.quickDateBtn,
                  isCustomInputHighlighted && { backgroundColor: '#EFF6FF', borderColor: '#3B82F6', borderWidth: 1 },
                ]}
                onPress={handleFocusCustomPicker}
              >
                <Text style={styles.quickDateText}>직접 선택</Text>
              </TouchableOpacity>
            </View>
            {Boolean(shortcutFeedback) && (
              <Text style={{ fontSize: 11, color: '#1D4ED8', fontWeight: '600', marginTop: -6, marginBottom: 10 }}>
                {shortcutFeedback}
              </Text>
            )}

            <Text style={styles.label}>지금부터 알림</Text>
            <View style={styles.quickDateRow}>
              {[30, 60].map((minutes) => (
                <TouchableOpacity
                  key={minutes}
                  accessibilityRole="button"
                  style={styles.quickDateBtn}
                  onPress={() => {
                    setSaveError('');
                    handleSetQuickTimeOffset(minutes);
                  }}
                >
                  <Text style={styles.quickDateText}>
                    지금부터 {minutes === 30 ? '30분' : '1시간'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* Quick Date Buttons */}
            <Text style={styles.label}>날짜·시간 빠른 지정</Text>
            <View style={styles.quickDateRow}>
              {[
                { label: '오늘', offset: 0 },
                { label: '내일', offset: 1 },
                { label: '3일 후', offset: 3 },
                { label: '일주일 후', offset: 7 },
              ].map((q) => (
                <TouchableOpacity
                  key={q.label}
                  style={styles.quickDateBtn}
                  accessibilityRole="button"
                  onPress={() => {
                    setSaveError('');
                    handleSetQuickDate(q.offset);
                  }}
                >
                  <Text style={styles.quickDateText}>{q.label}</Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* Quick Time Presets */}
            <Text style={styles.label}>빠른 시간 지정</Text>
            <View style={[styles.quickDateRow, { flexWrap: 'wrap' }]}>
              {[
                { label: '오전 9시', type: 'fixed' as const, val: '09:00' },
                { label: '오후 2시', type: 'fixed' as const, val: '14:00' },
                { label: '오후 7시', type: 'fixed' as const, val: '19:00' },
              ].map((qt) => (
                <TouchableOpacity
                  key={qt.label}
                  style={[
                    styles.quickDateBtn,
                    qt.type === 'fixed' &&
                      time === qt.val && { backgroundColor: '#EFF6FF', borderColor: '#93C5FD' },
                  ]}
                  onPress={() => {
                    setSaveError('');
                    setSavedNoticeVisible(false);
                    setTime(qt.val);
                  }}
                >
                  <Text
                    style={[
                      styles.quickDateText,
                      qt.type === 'fixed' &&
                        time === qt.val && { color: '#1D4ED8', fontWeight: '700' },
                    ]}
                  >
                    {qt.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* Date Input */}
            <Text style={styles.label}>알림 날짜 (YYYY-MM-DD)</Text>
            <TextInput
              ref={dateInputRef}
              style={[
                styles.input,
                isCustomInputHighlighted && { borderColor: '#2563EB', backgroundColor: '#EFF6FF' },
                Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : null,
              ]}
              value={date}
              onChangeText={(value) => {
                setSaveError('');
                setSavedNoticeVisible(false);
                setDate(value);
              }}
              placeholder="YYYY-MM-DD"
              placeholderTextColor="#94A3B8"
            />

            {/* Time Input */}
            <Text style={styles.label}>알림 시간 (HH:mm)</Text>
            <TextInput
              style={[
                styles.input,
                isCustomInputHighlighted && { borderColor: '#2563EB', backgroundColor: '#EFF6FF' },
                Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : null,
              ]}
              value={time}
              onChangeText={(value) => {
                setSaveError('');
                setSavedNoticeVisible(false);
                setTime(value);
              }}
              placeholder="09:00"
              placeholderTextColor="#94A3B8"
            />

            {/* Repeat Selection */}
            <Text style={styles.label}>반복 주기</Text>
            <View style={styles.repeatRow}>
              {[
                { id: 'none', label: '반복 없음' },
                { id: 'daily', label: '매일' },
                { id: 'weekly', label: '매주' },
                { id: 'monthly', label: '매월' },
              ].map((rep) => (
                <TouchableOpacity
                  key={rep.id}
                  style={[styles.repeatBtn, repeat === rep.id && styles.repeatBtnActive]}
                  onPress={() => {
                    setSavedNoticeVisible(false);
                    setRepeat(rep.id as any);
                  }}
                >
                  <Text
                    style={[
                      styles.repeatBtnText,
                      repeat === rep.id && styles.repeatBtnTextActive,
                    ]}
                  >
                    {rep.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {repeat !== 'none' && (() => {
              const targetDate = parseReminderScheduledDate({ date, time });
              const msUntil = targetDate ? targetDate.getTime() - Date.now() : null;
              const repeatScope = getReminderRepeatCoverageMessage(
                repeat,
                msUntil,
                reminderCapability.supportsBackgroundOsNotifications
              );
              if (!repeatScope) return null;
              return (
                <Text
                  style={{
                    fontSize: 10.5,
                    lineHeight: 15,
                    color: '#475569',
                    marginTop: -4,
                    marginBottom: 8,
                  }}
                >
                  🔁 {repeatScope}
                </Text>
              );
            })()}

            <Text style={styles.label} accessibilityLiveRegion="polite">
              {scheduled
                ? `예약 시각  ${date} ${time}${
                    liveTriggerPreview.relativeLabel ? ` (${liveTriggerPreview.relativeLabel})` : ''
                  }`
                : '예약하려면 날짜와 시간을 확인하세요.'}
            </Text>

            {/* Side-by-side: OS Reminder Scheduling vs Pin to App Top */}
            <View style={styles.sideBySideRow}>
              <View
                style={[
                  styles.sideCard,
                  {
                    backgroundColor: reminderCapability.supportsBackgroundOsNotifications
                      ? '#ECFDF5'
                      : '#FFFBEB',
                    borderColor: reminderCapability.supportsBackgroundOsNotifications
                      ? '#A7F3D0'
                      : '#FDE68A',
                  },
                ]}
              >
                <Text
                  style={{
                    fontSize: 11.5,
                    fontWeight: '800',
                    color: reminderCapability.supportsBackgroundOsNotifications
                      ? '#065F46'
                      : '#92400E',
                  }}
                >
                  {reminderCapability.supportsBackgroundOsNotifications ? '📱 OS 예약 알림' : '🌐 OS/웹 알림'}
                </Text>
                <Text
                  style={{
                    fontSize: 10.5,
                    fontWeight: '700',
                    color: reminderCapability.supportsBackgroundOsNotifications
                      ? '#047857'
                      : '#B45309',
                  }}
                >
                  {reminderCapability.summaryLabel}
                </Text>
                <Text
                  style={{
                    fontSize: 10.5,
                    lineHeight: 15,
                    color: reminderCapability.supportsBackgroundOsNotifications
                      ? '#047857'
                      : '#B45309',
                  }}
                >
                  {reminderCapability.detailDescription}
                </Text>
                {(reminderCapability.supportsWebNotifications ||
                  reminderCapability.supportsBackgroundOsNotifications) && (
                  <View style={{ gap: 4, marginTop: 2 }}>
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel="알림 권한 허용 또는 상태 확인"
                      onPress={async () => {
                        const res = await requestReminderPermission();
                        setNotifPermStatus(res.status);
                        setNotifPermFeedback(
                          res.granted
                            ? '✓ 알림 권한이 허용되어 있습니다.'
                            : '⚠️ 알림 권한이 차단되었거나 거부되었습니다. 기기/브라우저 설정에서 허용해 주세요.'
                        );
                        if (note.reminder) {
                          const refreshed = await syncNoteReminderScheduleWithStatus(
                            note,
                            parseReminderScheduledDate,
                            { requestPermissionIfNeeded: false }
                          );
                          setScheduleStatus(refreshed);
                        }
                      }}
                      style={{
                        alignSelf: 'flex-start',
                        backgroundColor:
                          notifPermStatus === 'granted' ? '#10B981' : '#D97706',
                        paddingHorizontal: 8,
                        paddingVertical: 5,
                        borderRadius: 6,
                      }}
                    >
                      <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#FFFFFF' }}>
                        {notifPermStatus === 'granted'
                          ? '✓ 알림 권한 허용됨'
                          : '알림 권한 허용하기'}
                      </Text>
                    </TouchableOpacity>
                    {Boolean(notifPermFeedback) && (
                      <Text style={{ fontSize: 10.5, color: '#475569' }}>
                        {notifPermFeedback}
                      </Text>
                    )}
                  </View>
                )}
              </View>

              <TouchableOpacity
                style={[
                  styles.sideCard,
                  {
                    backgroundColor: pinToStatusBar ? '#FEF2F2' : '#F8FAFC',
                    borderColor: pinToStatusBar ? '#FCA5A5' : '#E2E8F0',
                  },
                ]}
                onPress={() => {
                  setSavedNoticeVisible(false);
                  setPinToStatusBar(!pinToStatusBar);
                }}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: pinToStatusBar }}
                accessibilityLabel="앱 상단에 고정"
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Ionicons
                    name={pinToStatusBar ? 'checkbox' : 'square-outline'}
                    size={18}
                    color={pinToStatusBar ? '#DC2626' : '#94A3B8'}
                  />
                  <Text style={styles.pinToggleText}>앱 상단에 고정</Text>
                </View>
                <Text style={{ fontSize: 10.5, lineHeight: 15, color: '#64748B' }}>
                  OS 예약 알림과 별도로 앱이 열려 있는 동안 화면 상단 배너에 계속 고정 표시합니다.
                </Text>
              </TouchableOpacity>
            </View>

            {Boolean(saveError) && (
              <Text accessibilityRole="alert" style={styles.errorText}>
                {saveError}
              </Text>
            )}
          </ScrollView>

          {/* Sticky Bottom Footer (항상 잘리지 않고 하단에 고정 노출) */}
          <View style={styles.footer}>
            {note.reminder && (
              <TouchableOpacity style={styles.removeBtn} onPress={handleRemoveReminder}>
                <Text style={styles.removeBtnText}>알람 해제</Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[styles.saveBtn, isSaving && { opacity: 0.7 }]}
              accessibilityRole="button"
              disabled={isSaving}
              onPress={() => {
                void handleSaveReminder();
              }}
            >
              <Text style={styles.saveBtnText}>{isSaving ? '예약 중…' : '알람 저장'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  container: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.25,
    shadowRadius: 20,
    elevation: 15,
  },
  headerSection: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    flexShrink: 0,
  },
  scrollBody: {
    flexGrow: 0,
    flexShrink: 1,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
  },
  closeBtn: {
    padding: 4,
    borderRadius: 16,
    backgroundColor: '#F1F5F9',
  },
  noteTargetTitle: {
    fontSize: 12,
    color: '#64748B',
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
    marginBottom: 6,
  },
  quickDateRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 12,
  },
  quickDateBtn: {
    flex: 1,
    backgroundColor: '#F1F5F9',
    paddingVertical: 6,
    borderRadius: 6,
    alignItems: 'center',
  },
  quickDateText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#334155',
  },
  input: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 14,
    color: '#1E293B',
    marginBottom: 12,
  },
  repeatRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 14,
  },
  repeatBtn: {
    flex: 1,
    backgroundColor: '#F1F5F9',
    paddingVertical: 8,
    borderRadius: 6,
    alignItems: 'center',
  },
  repeatBtnActive: {
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: '#F87171',
  },
  repeatBtnText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
  },
  repeatBtnTextActive: {
    color: '#DC2626',
    fontWeight: '700',
  },
  pinToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
    marginBottom: 16,
  },
  pinToggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0F172A',
  },
  snoozeShortcutBtn: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  snoozeShortcutText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  sideBySideRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 6,
    marginBottom: 8,
    alignItems: 'stretch',
  },
  sideCard: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    gap: 5,
  },
  guideText: {
    fontSize: 12,
    color: '#64748B',
  },
  errorText: {
    color: '#B91C1C',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 6,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
    flexShrink: 0,
  },
  removeBtn: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
  },
  removeBtnText: {
    fontSize: 13,
    color: '#64748B',
    fontWeight: '600',
  },
  saveBtn: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: '#DC2626',
  },
  saveBtnText: {
    fontSize: 13,
    color: '#FFFFFF',
    fontWeight: '700',
  },
});
