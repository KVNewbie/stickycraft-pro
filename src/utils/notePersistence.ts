import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import type { ExcerptBlock, Note, NoteVersionSnapshot } from '../types/note';

export const NOTES_STORAGE_KEY = '@stickycraft_notes_v1';
const TOMBSTONES_STORAGE_KEY = '@stickycraft_note_tombstones_v1';
const WRITE_LOCK_NAME = 'stickycraft_notes_storage_v1';
const LOCAL_LOCK_KEY = '@stickycraft_notes_write_lock_v1';
const SYNC_CHANNEL_NAME = 'stickycraft_sync_v1';
const MAX_TOMBSTONES = 300;
const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface PersistNotesOptions {
  /** 이번 저장에서 현재 탭이 직접 생성·수정한 노트 ID 목록 */
  changedIds?: Iterable<string>;
  /** 이번 저장에서 현재 탭이 영구 삭제한 노트 ID 목록 */
  removedIds?: Iterable<string>;
  /** 초기화·전체 복원처럼 디스크의 기존 노트를 병합하지 않고 통째로 교체할 때 true */
  replaceAll?: boolean;
  /** 다중 탭 항목별 3-way 병합 시 기준점으로 사용할 초기/직전 메모 스냅샷 목록 */
  baselineNotes?: Note[];
}

let lastWrite: Promise<void> = Promise.resolve();
let onExternalMergeListener: ((mergedNotes: Note[]) => void) | null = null;
const tabInstanceId = `tab_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
let syncChannel: BroadcastChannel | null = null;
const baselineNotesMap = new Map<string, Note>();
const baselineJsonMap = new Map<string, string>();
const baselineSourceRefMap = new Map<string, Note>();
const pendingUnsyncedIds = new Set<string>();
let nativeStorageSynced = false;

export function recordBaselineNotes(
  notes: Note[],
  options?: { preserveIds?: Iterable<string>; refreshIds?: Iterable<string> }
): void {
  const preserveSet = new Set(options?.preserveIds || []);
  const refreshSet = options?.refreshIds ? new Set(options.refreshIds) : null;
  if (!refreshSet) {
    nativeStorageSynced = false;
  }

  const nextIdSet = new Set<string>();
  for (const n of notes || []) {
    if (n && typeof n.id === 'string') nextIdSet.add(n.id);
  }
  for (const existingId of Array.from(baselineNotesMap.keys())) {
    if (!nextIdSet.has(existingId)) {
      baselineNotesMap.delete(existingId);
      baselineJsonMap.delete(existingId);
      baselineSourceRefMap.delete(existingId);
    }
  }

  for (const n of notes || []) {
    if (!n || typeof n.id !== 'string') continue;
    if (preserveSet.has(n.id) && baselineNotesMap.has(n.id)) continue;
    if (refreshSet && !refreshSet.has(n.id) && baselineNotesMap.has(n.id)) continue;
    if (baselineSourceRefMap.get(n.id) === n && baselineNotesMap.has(n.id)) continue;
    const serialized = JSON.stringify(n);
    baselineJsonMap.set(n.id, serialized);
    baselineNotesMap.set(n.id, JSON.parse(serialized));
    baselineSourceRefMap.set(n.id, n);
  }
}

let localFallbackLockSeq = 0;
let sameTabFallbackLockQueue: Promise<unknown> = Promise.resolve();

function serializeSameTabFallback<T>(task: () => Promise<T>): Promise<T> {
  const run = sameTabFallbackLockQueue.then(task, task);
  sameTabFallbackLockQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

export async function withCrossTabStorageLock<T>(fn: () => Promise<T>): Promise<T> {
  if (Platform.OS !== 'web') {
    return fn();
  }
  const nav = typeof navigator !== 'undefined' ? (navigator as any) : undefined;
  if (nav?.locks && typeof nav.locks.request === 'function') {
    return nav.locks.request(WRITE_LOCK_NAME, fn);
  }

  let ls: Storage | undefined;
  try {
    ls = typeof window !== 'undefined' ? window.localStorage : undefined;
  } catch {
    ls = undefined;
  }
  if (!ls) {
    return fn();
  }

  // If browser storage access itself is disabled (e.g. sandboxed iframe), fail-safe probe
  try {
    ls.getItem(LOCAL_LOCK_KEY);
  } catch {
    return fn();
  }

  return serializeSameTabFallback(async () => {
    const attemptToken = `${tabInstanceId}_${++localFallbackLockSeq}_${Math.random().toString(36).slice(2, 8)}`;
    const lockWaitMs = Number((globalThis as any).__STICKYCRAFT_FALLBACK_LOCK_TIMEOUT_MS__) || 4000;
    const deadline = Date.now() + Math.max(50, lockWaitMs);
    let acquired = false;

    while (Date.now() < deadline) {
      try {
        const now = Date.now();
        const raw = ls.getItem(LOCAL_LOCK_KEY);
        let current: { owner?: string; token?: string; expiresAt?: number } | null = null;
        if (raw) {
          try {
            current = JSON.parse(raw);
          } catch {
            current = null;
          }
        }
        if (!current || !current.expiresAt || current.expiresAt <= now) {
          ls.setItem(
            LOCAL_LOCK_KEY,
            JSON.stringify({ owner: tabInstanceId, token: attemptToken, expiresAt: now + 10000 })
          );
          const verifyRaw = ls.getItem(LOCAL_LOCK_KEY);
          const verify = verifyRaw ? JSON.parse(verifyRaw) : null;
          if (verify?.owner === tabInstanceId && verify?.token === attemptToken) {
            acquired = true;
            break;
          }
        }
      } catch {
        // Retry transiently until deadline rather than executing unlocked writes.
      }
      await new Promise((resolve) => setTimeout(resolve, 12 + Math.floor(Math.random() * 18)));
    }

    if (!acquired) {
      throw new Error('CROSS_TAB_LOCK_TIMEOUT: Could not acquire cross-tab storage lock');
    }

    try {
      return await fn();
    } finally {
      try {
        const raw = ls.getItem(LOCAL_LOCK_KEY);
        const current = raw ? JSON.parse(raw) : null;
        if (current?.owner === tabInstanceId && current?.token === attemptToken) {
          ls.removeItem(LOCAL_LOCK_KEY);
        }
      } catch {
        // ignore lock cleanup errors
      }
    }
  });
}

function pruneTombstones(rawMap: Record<string, number>, now: number): Record<string, number> {
  const cutoff = now - TOMBSTONE_TTL_MS;
  const entries = Object.entries(rawMap).filter(
    ([id, ts]) => typeof id === 'string' && typeof ts === 'number' && Number.isFinite(ts) && ts >= cutoff
  );
  if (entries.length > MAX_TOMBSTONES) {
    entries.sort((a, b) => b[1] - a[1]);
    entries.length = MAX_TOMBSTONES;
  }
  return Object.fromEntries(entries);
}

async function readStoredTombstones(): Promise<Record<string, number>> {
  const merged: Record<string, number> = {};
  const absorb = (raw: string | null) => {
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      if (parsed && !Array.isArray(parsed) && typeof parsed.tombstones === 'object' && parsed.tombstones) {
        for (const [id, ts] of Object.entries(parsed.tombstones)) {
          if (typeof ts === 'number' && Number.isFinite(ts)) {
            merged[id] = Math.max(merged[id] || 0, ts);
          }
        }
      }
    } catch {
      // ignore malformed tombstone entries
    }
  };
  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
    try {
      absorb(window.localStorage.getItem(TOMBSTONES_STORAGE_KEY));
    } catch {
      // ignore
    }
  }
  try {
    absorb(await AsyncStorage.getItem(TOMBSTONES_STORAGE_KEY));
  } catch {
    // ignore
  }
  return pruneTombstones(merged, Date.now());
}

async function writeStoredTombstones(tombstones: Record<string, number>): Promise<void> {
  const payload = JSON.stringify({ tombstones: pruneTombstones(tombstones, Date.now()) });
  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(TOMBSTONES_STORAGE_KEY, payload);
    } catch {
      // ignore
    }
  }
  try {
    await AsyncStorage.setItem(TOMBSTONES_STORAGE_KEY, payload);
  } catch {
    // ignore
  }
}

function getSyncChannel(): BroadcastChannel | null {
  if (
    Platform.OS !== 'web' ||
    typeof window === 'undefined' ||
    typeof BroadcastChannel === 'undefined'
  ) {
    return null;
  }
  if (!syncChannel) {
    try {
      syncChannel = new BroadcastChannel(SYNC_CHANNEL_NAME);
      (syncChannel as any)?.unref?.();
    } catch {
      syncChannel = null;
    }
  }
  return syncChannel;
}

export function setOnNotesMergedListener(listener: ((mergedNotes: Note[]) => void) | null): void {
  onExternalMergeListener = listener;
}

function mergeByIdArray<T extends { id: string; updatedAt?: number; createdAt?: number }>(
  localItems: T[] | undefined,
  diskItems: T[] | undefined,
  baseItems?: T[] | undefined
): { items: T[]; usedDisk: boolean } {
  const localArr = Array.isArray(localItems) ? localItems : [];
  const diskArr = Array.isArray(diskItems) ? diskItems : [];
  if (localArr.length === 0 && diskArr.length === 0) {
    return { items: [], usedDisk: false };
  }

  const baseIdSet = Array.isArray(baseItems)
    ? new Set(baseItems.filter((x) => x && x.id).map((x) => x.id))
    : null;
  const localMap = new Map<string, T>();
  for (const item of localArr) {
    if (item && item.id) localMap.set(item.id, item);
  }
  const diskMap = new Map<string, T>();
  for (const item of diskArr) {
    if (item && item.id) diskMap.set(item.id, item);
  }

  const orderedIds: string[] = [];
  const seen = new Set<string>();
  for (const item of diskArr) {
    if (item?.id && !seen.has(item.id)) {
      seen.add(item.id);
      orderedIds.push(item.id);
    }
  }
  for (const item of localArr) {
    if (item?.id && !seen.has(item.id)) {
      seen.add(item.id);
      orderedIds.push(item.id);
    }
  }

  const merged: T[] = [];
  let usedDisk = false;
  for (const id of orderedIds) {
    const loc = localMap.get(id);
    const dsk = diskMap.get(id);
    if (loc && dsk) {
      const locTs = loc.updatedAt ?? loc.createdAt ?? 0;
      const dskTs = dsk.updatedAt ?? dsk.createdAt ?? 0;
      if (dskTs > locTs && JSON.stringify(dsk) !== JSON.stringify(loc)) {
        merged.push(dsk);
        usedDisk = true;
      } else {
        merged.push(loc);
      }
    } else if (loc && !dsk) {
      // base에 있던 항목이 disk에서 삭제된 경우가 아니면(또는 local에서 새로 추가된 경우) 보존
      if (!baseIdSet || !baseIdSet.has(id)) {
        merged.push(loc);
      }
    } else if (!loc && dsk) {
      // disk에서 새로 추가된 항목이면 보존
      if (!baseIdSet || !baseIdSet.has(id)) {
        merged.push(dsk);
        usedDisk = true;
      }
    }
  }
  return { items: merged, usedDisk };
}

function countAddedCollectionItems(candidate: Note, reference: Note): number {
  let added = 0;
  const refBlockIds = new Set((reference.excerptBlocks || []).map((b) => b.id));
  for (const b of candidate.excerptBlocks || []) {
    if (b?.id && !refBlockIds.has(b.id)) added++;
  }
  const refCheckIds = new Set((reference.checklist || []).map((c) => c.id));
  for (const c of candidate.checklist || []) {
    if (c?.id && !refCheckIds.has(c.id)) added++;
  }
  const refImgIds = new Set((reference.images || []).map((img) => img.id));
  for (const img of candidate.images || []) {
    if (img?.id && !refImgIds.has(img.id)) added++;
  }
  const refAudIds = new Set((reference.audioNotes || []).map((a) => a.id));
  for (const a of candidate.audioNotes || []) {
    if (a?.id && !refAudIds.has(a.id)) added++;
  }
  const refTags = new Set(reference.tags || []);
  for (const t of candidate.tags || []) {
    if (t && !refTags.has(t)) added++;
  }
  return added;
}

/**
 * 두 웹 탭이 같은 메모를 동시에 편집했을 때 항목별(제목, 발췌 블록, 체크리스트, 태그, 첨부, 본문)로 병합하고,
 * 같은 본문 문단을 서로 다른 내용으로 수정한 경우 두 버전을 모두 보존(versionHistory 기록 + 충돌 사본 생성)합니다.
 */
export function mergeConcurrentNoteFields(
  localNote: Note,
  diskNote: Note,
  baseNote?: Note
): {
  mergedNote: Note;
  conflictCopyNote: Note | null;
  incorporatedExternal: boolean;
} {
  let incorporatedExternal = false;

  // 1. 컬렉션 필드 병합 (발췌 블록, 체크리스트, 이미지, 오디오, 태그)
  const mergedExcerpts = mergeByIdArray<ExcerptBlock>(
    localNote.excerptBlocks,
    diskNote.excerptBlocks,
    baseNote?.excerptBlocks
  );
  if (mergedExcerpts.usedDisk) incorporatedExternal = true;

  const mergedChecklist = mergeByIdArray(
    localNote.checklist,
    diskNote.checklist,
    baseNote?.checklist
  );
  if (mergedChecklist.usedDisk) incorporatedExternal = true;

  const mergedImages = mergeByIdArray(
    localNote.images,
    diskNote.images,
    baseNote?.images
  );
  if (mergedImages.usedDisk) incorporatedExternal = true;

  const mergedAudios = mergeByIdArray(
    localNote.audioNotes,
    diskNote.audioNotes,
    baseNote?.audioNotes
  );
  if (mergedAudios.usedDisk) incorporatedExternal = true;

  const localTags = Array.isArray(localNote.tags) ? localNote.tags : [];
  const diskTags = Array.isArray(diskNote.tags) ? diskNote.tags : [];
  const mergedTags = Array.from(new Set([...diskTags, ...localTags]));
  if (mergedTags.length > localTags.length) incorporatedExternal = true;

  const localAddedCols = countAddedCollectionItems(localNote, diskNote);
  const diskAddedCols = countAddedCollectionItems(diskNote, localNote);

  // 2. 제목(title) 병합: 한 탭은 제목을 수정하고 다른 탭은 발췌/체크리스트/첨부를 추가한 경우 저장 순서와 무관하게 수정된 제목을 채택
  let resolvedTitle = localNote.title;
  const localTitle = localNote.title || '';
  const diskTitle = diskNote.title || '';
  if (localTitle !== diskTitle) {
    if (baseNote) {
      const baseTitle = baseNote.title || '';
      const localTitleChanged = localTitle !== baseTitle;
      const diskTitleChanged = diskTitle !== baseTitle;
      if (diskTitleChanged && !localTitleChanged) {
        resolvedTitle = diskNote.title;
        incorporatedExternal = true;
      } else if (localTitleChanged && !diskTitleChanged) {
        resolvedTitle = localNote.title;
      } else {
        resolvedTitle =
          (diskNote.updatedAt || 0) > (localNote.updatedAt || 0)
            ? diskNote.title
            : localNote.title;
        if (resolvedTitle === diskNote.title) incorporatedExternal = true;
      }
    } else if (localAddedCols > 0 && diskAddedCols === 0) {
      // local 탭이 발췌/첨부만 추가했고 disk 탭이 제목을 변경한 경우
      resolvedTitle = diskNote.title;
      incorporatedExternal = true;
    } else if (diskAddedCols > 0 && localAddedCols === 0) {
      // disk 탭이 발췌/첨부만 추가했고 local 탭이 제목을 변경한 경우
      resolvedTitle = localNote.title;
    } else if ((diskNote.updatedAt || 0) > (localNote.updatedAt || 0)) {
      resolvedTitle = diskNote.title;
      incorporatedExternal = true;
    }
  }

  // 3. 본문(content) 병합 및 동일 문단 동시 편집 충돌 보존
  const localContent = localNote.content || '';
  const diskContent = diskNote.content || '';
  let resolvedContent = localContent;
  let conflictLosingContent: string | null = null;
  let conflictLosingTabNote: Note | null = null;

  if (localContent !== diskContent) {
    const baseContent = baseNote ? baseNote.content || '' : null;
    if (baseContent !== null) {
      const localContentChanged = localContent !== baseContent;
      const diskContentChanged = diskContent !== baseContent;
      if (diskContentChanged && !localContentChanged) {
        resolvedContent = diskContent;
        incorporatedExternal = true;
      } else if (localContentChanged && !diskContentChanged) {
        resolvedContent = localContent;
      } else if (localContentChanged && diskContentChanged) {
        // 양쪽 탭 모두 같은 메모의 본문을 서로 다르게 수정함 -> 두 버전을 모두 보존
        const diskIsNewer = (diskNote.updatedAt || 0) > (localNote.updatedAt || 0);
        resolvedContent = diskIsNewer ? diskContent : localContent;
        conflictLosingContent = diskIsNewer ? localContent : diskContent;
        conflictLosingTabNote = diskIsNewer ? localNote : diskNote;
        incorporatedExternal = true;
      }
    } else {
      // baseNote가 없을 때: 한쪽 탭이 컬렉션(발췌 등)만 추가하고 본문은 수정하지 않은 경우가 아니라 양쪽 본문이 모두 다르면 충돌 사본 보존
      if (localContent.trim() && diskContent.trim()) {
        const diskIsNewer = (diskNote.updatedAt || 0) > (localNote.updatedAt || 0);
        resolvedContent = diskIsNewer ? diskContent : localContent;
        conflictLosingContent = diskIsNewer ? localContent : diskContent;
        conflictLosingTabNote = diskIsNewer ? localNote : diskNote;
        incorporatedExternal = true;
      } else if (!localContent.trim() && diskContent.trim()) {
        resolvedContent = diskContent;
        incorporatedExternal = true;
      }
    }
  }

  // 4. 버전 기록(versionHistory) 합치기 및 충돌 버전 스냅샷 추가
  const mergedHistoryMap = new Map<string, NoteVersionSnapshot>();
  for (const v of diskNote.versionHistory || []) {
    if (v?.id) mergedHistoryMap.set(v.id, v);
  }
  for (const v of localNote.versionHistory || []) {
    if (v?.id) mergedHistoryMap.set(v.id, v);
  }

  let conflictCopyNote: Note | null = null;
  if (conflictLosingContent !== null && conflictLosingTabNote) {
    const conflictTs = Math.max(localNote.updatedAt || 0, diskNote.updatedAt || 0, Date.now());
    const contentFingerPrint = Array.from(conflictLosingContent)
      .reduce((acc, ch) => ((acc * 31 + ch.charCodeAt(0)) >>> 0), 7)
      .toString(36);
    const conflictVersionId = `ver_conflict_${localNote.id}_${contentFingerPrint}`;
    if (!mergedHistoryMap.has(conflictVersionId)) {
      mergedHistoryMap.set(conflictVersionId, {
        id: conflictVersionId,
        noteId: localNote.id,
        title: resolvedTitle,
        content: conflictLosingContent,
        tags: mergedTags,
        checklist: mergedChecklist.items,
        excerptBlocks: mergedExcerpts.items,
        imagesCount: mergedImages.items.length,
        createdAt: conflictTs,
        reason: 'major_edit',
      });
    }

    conflictCopyNote = {
      ...conflictLosingTabNote,
      id: `${localNote.id}_conflict_${contentFingerPrint}`,
      title: `${resolvedTitle || '제목 없는 메모'} (충돌 사본)`,
      content: conflictLosingContent,
      tags: Array.from(new Set([...mergedTags, '충돌사본'])),
      checklist: mergedChecklist.items,
      images: mergedImages.items,
      excerptBlocks: mergedExcerpts.items,
      updatedAt: conflictTs,
    };
  }

  const mergedVersionHistory = Array.from(mergedHistoryMap.values()).sort(
    (a, b) => (b.createdAt || 0) - (a.createdAt || 0)
  );

  const mergedPdfLinks =
    mergedExcerpts.items.length > 0
      ? mergedExcerpts.items.map((b) => b.sourceLink)
      : localNote.pdfSourceLinks || diskNote.pdfSourceLinks;

  const mergedNote: Note = {
    ...diskNote,
    ...localNote,
    title: resolvedTitle,
    content: resolvedContent,
    tags: mergedTags,
    checklist: mergedChecklist.items,
    images: mergedImages.items,
    ...(mergedAudios.items.length > 0 ? { audioNotes: mergedAudios.items } : {}),
    ...(mergedExcerpts.items.length > 0
      ? {
          excerptBlocks: mergedExcerpts.items,
          pdfSourceLinks: mergedPdfLinks,
          pdfSourceLink: mergedPdfLinks?.[mergedPdfLinks.length - 1] || localNote.pdfSourceLink,
        }
      : {}),
    ...(mergedVersionHistory.length > 0 ? { versionHistory: mergedVersionHistory } : {}),
    updatedAt: Math.max(localNote.updatedAt || 0, diskNote.updatedAt || 0),
  };

  return {
    mergedNote,
    conflictCopyNote,
    incorporatedExternal,
  };
}

/**
 * 다른 웹 탭에서 먼저 저장한 메모가 덮어써져 사라지지 않도록 디스크의 최신 메모 목록과 항목 단위로 병합합니다.
 */
export function mergeNotesWithStored(
  localNotes: Note[],
  storedNotes: Note[],
  options?: PersistNotesOptions,
  internalOptions?: { tombstones?: Record<string, number> }
): { merged: Note[]; incorporatedExternal: boolean; externalUpdatedIds?: string[] } {
  if (options?.replaceAll || !Array.isArray(storedNotes)) {
    return { merged: localNotes, incorporatedExternal: false };
  }

  const tombstones = internalOptions?.tombstones;
  const removedSet = new Set(options?.removedIds || []);
  const changedSet = new Set(options?.changedIds || []);
  const hasExplicitChangedIds = options?.changedIds !== undefined;
  const explicitBaseMap = new Map<string, Note>();
  if (Array.isArray(options?.baselineNotes)) {
    for (const b of options!.baselineNotes!) {
      if (b && typeof b.id === 'string') explicitBaseMap.set(b.id, b);
    }
  }

  const jsonCache = new Map<Note, string>();
  const getJson = (note: Note): string => {
    const cached = jsonCache.get(note);
    if (cached !== undefined) return cached;
    const str = JSON.stringify(note);
    jsonCache.set(note, str);
    return str;
  };
  const getBaseJson = (id: string, baseNote: Note): string => {
    if (baseNote === baselineNotesMap.get(id)) {
      const precomputed = baselineJsonMap.get(id);
      if (precomputed !== undefined) return precomputed;
    }
    return getJson(baseNote);
  };

  const localMap = new Map<string, Note>();
  for (const n of localNotes) {
    if (n && typeof n.id === 'string') {
      localMap.set(n.id, n);
    }
  }

  const storedMap = new Map<string, Note>();
  const externalOnlyNotes: Note[] = [];
  const externalUpdatedIds: string[] = [];
  let incorporatedExternal = false;

  for (const diskNote of storedNotes) {
    if (!diskNote || typeof diskNote.id !== 'string') continue;
    if (removedSet.has(diskNote.id)) continue;
    const tombstoneTs = tombstones?.[diskNote.id];
    if (tombstoneTs !== undefined && tombstoneTs >= (diskNote.updatedAt || 0)) {
      continue;
    }
    storedMap.set(diskNote.id, diskNote);
    if (!localMap.has(diskNote.id)) {
      externalOnlyNotes.push(diskNote);
      externalUpdatedIds.push(diskNote.id);
      incorporatedExternal = true;
    }
  }

  const resolvedLocal: Note[] = [];
  const conflictCopyNotes: Note[] = [];

  for (const localNote of localNotes) {
    if (!localNote || typeof localNote.id !== 'string') continue;
    if (removedSet.has(localNote.id)) continue;

    const baseNote =
      explicitBaseMap.get(localNote.id) || baselineNotesMap.get(localNote.id);
    const tombstoneTs = tombstones?.[localNote.id];
    if (
      tombstoneTs !== undefined &&
      (!changedSet.has(localNote.id) || tombstoneTs >= (localNote.updatedAt || 0))
    ) {
      incorporatedExternal = true;
      continue;
    }

    const diskNote = storedMap.get(localNote.id);
    if (!diskNote) {
      // 디스크에 존재하지 않는 로컬 메모: 다른 탭이 영구 삭제한 경우 되살리지 않음
      if (baseNote && !changedSet.has(localNote.id)) {
        incorporatedExternal = true;
        continue;
      }
      if (
        hasExplicitChangedIds &&
        !changedSet.has(localNote.id) &&
        !pendingUnsyncedIds.has(localNote.id)
      ) {
        incorporatedExternal = true;
        continue;
      }
      resolvedLocal.push(localNote);
      continue;
    }

    if (!changedSet.has(localNote.id)) {
      if (
        (diskNote.updatedAt || 0) > (localNote.updatedAt || 0) ||
        (baseNote &&
          getJson(diskNote) !== getBaseJson(localNote.id, baseNote) &&
          getJson(localNote) === getBaseJson(localNote.id, baseNote))
      ) {
        resolvedLocal.push(diskNote);
        externalUpdatedIds.push(diskNote.id);
        incorporatedExternal = true;
      } else {
        resolvedLocal.push(localNote);
      }
      continue;
    }

    // 현재 탭(changedSet)에서 수정한 노트인데, 디스크의 노트도 baseNote와 다르거나(또는 baseNote가 없을 때 디스크 노트와 로컬 노트가 다른 항목을 수정한 경우) 항목별 병합 수행
    const diskUnchangedFromBase =
      Boolean(baseNote) && getJson(diskNote) === getBaseJson(localNote.id, baseNote!);
    if (diskUnchangedFromBase || getJson(diskNote) === getJson(localNote)) {
      resolvedLocal.push(localNote);
      continue;
    }

    const fieldMerge = mergeConcurrentNoteFields(localNote, diskNote, baseNote);
    resolvedLocal.push(fieldMerge.mergedNote);
    if (fieldMerge.incorporatedExternal) {
      incorporatedExternal = true;
      externalUpdatedIds.push(fieldMerge.mergedNote.id);
    }
    if (
      fieldMerge.conflictCopyNote &&
      !localMap.has(fieldMerge.conflictCopyNote.id) &&
      !storedMap.has(fieldMerge.conflictCopyNote.id)
    ) {
      conflictCopyNotes.push(fieldMerge.conflictCopyNote);
      externalUpdatedIds.push(fieldMerge.conflictCopyNote.id);
      incorporatedExternal = true;
    }
  }

  const allCombined = [...conflictCopyNotes, ...externalOnlyNotes, ...resolvedLocal];
  if (externalOnlyNotes.length === 0 && conflictCopyNotes.length === 0) {
    return { merged: resolvedLocal, incorporatedExternal, externalUpdatedIds };
  }

  // 다른 탭에서 새로 추가된 메모 및 충돌 사본과 현재 탭의 메모를 합친 뒤 배치
  allCombined.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  return { merged: allCombined, incorporatedExternal: true, externalUpdatedIds };
}

function stripHeavyDistantPdfPreviewsForQuota(notes: Note[]): Note[] {
  return notes.map((n) => {
    if (!Array.isArray(n.pdfPages) || n.pdfPages.length <= 4) return n;
    const hasBinaryBacking = n.pdfPages.some((p) => Boolean(p?.sourceDocId));
    if (!hasBinaryBacking) return n;
    return {
      ...n,
      pdfPages: n.pdfPages.map((p, idx) =>
        idx >= 3 && p.sourceDocId && p.renderedImageUri
          ? { ...p, renderedImageUri: undefined }
          : p
      ),
    };
  });
}

// A delayed older write or another open browser tab must never lose saved notes.
export function persistNotes(notes: Note[], options?: PersistNotesOptions): Promise<void> {
  lastWrite = lastWrite.catch(() => {}).then(() =>
    withCrossTabStorageLock(async () => {
      const changedArr = Array.from(options?.changedIds || []);
      const removedArr = Array.from(options?.removedIds || []);
      let toWrite = notes;
      let incorporatedExternal = false;
      const refreshIds = new Set<string>(changedArr);

      const canSkipNativeRemerge =
        Platform.OS !== 'web' &&
        nativeStorageSynced &&
        !options?.replaceAll &&
        removedArr.length === 0 &&
        changedArr.length > 0 &&
        !options?.baselineNotes;

      if (!options?.replaceAll && !canSkipNativeRemerge) {
        let storedNotes: Note[] | undefined;
        try {
          const existingRaw = await AsyncStorage.getItem(NOTES_STORAGE_KEY);
          if (existingRaw != null) {
            const parsed: unknown = JSON.parse(existingRaw);
            if (!Array.isArray(parsed)) throw new Error('Stored notes must be an array');
            storedNotes = parsed;
          }
        } catch (error) {
          nativeStorageSynced = false;
          for (const id of changedArr) pendingUnsyncedIds.add(id);
          throw error;
        }

        let tombstones: Record<string, number> = {};
        try {
          tombstones = await readStoredTombstones();
        } catch {
          tombstones = {};
        }

        if (removedArr.length > 0) {
          const now = Date.now();
          for (const remId of removedArr) {
            if (remId) tombstones[remId] = now;
          }
          await writeStoredTombstones(tombstones);
        }

        if (storedNotes) {
          const mergedResult = mergeNotesWithStored(notes, storedNotes, options, { tombstones });
          toWrite = mergedResult.merged;
          incorporatedExternal = mergedResult.incorporatedExternal;
          for (const extId of mergedResult.externalUpdatedIds || []) {
            refreshIds.add(extId);
          }
        }
      } else if (options?.replaceAll) {
        await writeStoredTombstones({});
      }

      try {
        await AsyncStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(toWrite));
      } catch (err: any) {
        if (Platform.OS === 'web' && err?.name === 'QuotaExceededError') {
          try {
            const compacted = stripHeavyDistantPdfPreviewsForQuota(toWrite);
            await AsyncStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(compacted));
            toWrite = compacted;
          } catch (quotaErr) {
            nativeStorageSynced = false;
            for (const id of changedArr) pendingUnsyncedIds.add(id);
            throw quotaErr;
          }
        } else {
          nativeStorageSynced = false;
          for (const id of changedArr) pendingUnsyncedIds.add(id);
          throw err;
        }
      }

      for (const n of toWrite) {
        if (n?.id) pendingUnsyncedIds.delete(n.id);
      }
      for (const remId of removedArr) {
        pendingUnsyncedIds.delete(remId);
      }
      if (Platform.OS !== 'web') {
        nativeStorageSynced = true;
      }

      // 현재 탭이 방금 기록한 최종 상태를 기준점(baseline)으로 갱신하여
      // 같은 편집 세션의 연속 자동저장/종료 저장이 외부 탭 충돌로 오인되지 않도록 보장
      recordBaselineNotes(
        toWrite,
        refreshIds.size > 0 && !options?.replaceAll ? { refreshIds } : undefined
      );

      if (incorporatedExternal && onExternalMergeListener) {
        onExternalMergeListener(toWrite);
      }

      const ch = getSyncChannel();
      if (ch) {
        try {
          ch.postMessage({ type: 'notes_updated', sender: tabInstanceId, timestamp: Date.now() });
        } catch {
          // ignore channel post errors
        }
      }
    })
  );
  return lastWrite;
}

export function persistRestoredData(notes: Note[], settings: [string, string][]): Promise<void> {
  const entries: [string, string][] = [[NOTES_STORAGE_KEY, JSON.stringify(notes)], ...settings];
  lastWrite = lastWrite.catch(() => {}).then(() =>
    withCrossTabStorageLock(async () => {
      const previous = await AsyncStorage.multiGet(entries.map(([key]) => key));
      try {
        await AsyncStorage.multiSet(entries);
        await writeStoredTombstones({});
        pendingUnsyncedIds.clear();
        if (Platform.OS !== 'web') {
          nativeStorageSynced = true;
        }
        recordBaselineNotes(notes);
        const ch = getSyncChannel();
        if (ch) {
          try {
            ch.postMessage({ type: 'full_restore', sender: tabInstanceId, timestamp: Date.now() });
          } catch {
            // ignore
          }
        }
      } catch (error) {
        nativeStorageSynced = false;
        const existing = previous.filter((entry): entry is [string, string] => entry[1] !== null);
        const missing = previous.filter(([, value]) => value === null).map(([key]) => key);
        if (existing.length) await AsyncStorage.multiSet(existing);
        if (missing.length) await AsyncStorage.multiRemove(missing);
        throw error;
      }
    })
  );
  return lastWrite;
}

export function subscribeToCrossTabStorageChanges(onExternalChange: () => void): () => void {
  if (Platform.OS !== 'web' || typeof window === 'undefined') {
    return () => {};
  }

  const handleStorage = (e: StorageEvent) => {
    if (!e.key || e.key.startsWith('@stickycraft_')) {
      onExternalChange();
    }
  };

  const ch = getSyncChannel();
  const handleBroadcast = (e: MessageEvent) => {
    if (e?.data?.sender && e.data.sender !== tabInstanceId) {
      onExternalChange();
    }
  };

  window.addEventListener('storage', handleStorage);
  ch?.addEventListener?.('message', handleBroadcast);

  return () => {
    window.removeEventListener('storage', handleStorage);
    ch?.removeEventListener?.('message', handleBroadcast);
  };
}

export function waitForNotesWrite(): Promise<void> {
  return lastWrite;
}
