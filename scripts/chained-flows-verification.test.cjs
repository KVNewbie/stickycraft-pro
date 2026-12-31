/**
 * Chained Multi-Step Workflow Verification Suite
 * Covers:
 *  1) 검색 저장 -> 초기화 -> 재열기 -> ID 보존 편집 -> 빠른 수집함 정리 완료/실행 취소
 *  2) 일괄 색상/태그 변경 -> 개별 후속 편집 -> 일괄 실행 취소(이후 편집 보존)
 *  3) PDF 쪽 삽입/삭제 -> 시험 묶음 pageIds 추적 -> 마지막 단계 완료 -> 빈 텍스트 PDF 예시 누출 차단
 *  4) PDF 복원 영구 저장 실패 집계 / 안전 백업 실패 시 예시 초기화 중단 / 영구 삭제 시 저장소 PDF 정리
 *  5) 반복 알림 미루기 기준 시각 보존 / 지난 반복 회차 선재등록 후 기존 ID 취소 / 잠금 변경 시 발췌 알림 재동기화
 */
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const projectRoot = path.resolve(__dirname, '..');

const storage = new Map();
const mockFsFiles = new Map();
let failPdfWrite = false;
let failAutoBackupWrite = false;
let failNotesWrite = false;
let scheduledNotifSeq = 0;
let notifEvents = [];
let mockNotifications = null;

const adapter = {
  async getItem(key) {
    return storage.get(key) ?? null;
  },
  async setItem(key, value) {
    if (failNotesWrite && String(key).includes('stickycraft') && !String(key).includes('autobackup') && !String(key).startsWith('@stickycraft_pdfbin_')) {
      throw new Error('Disk full (notes)');
    }
    if (failAutoBackupWrite && String(key).includes('autobackup')) {
      throw new Error('Disk full (autobackup)');
    }
    if (failPdfWrite && String(key).startsWith('@stickycraft_pdfbin_')) {
      throw new Error('Disk full (pdfbin)');
    }
    storage.set(key, String(value));
  },
  async removeItem(key) {
    storage.delete(key);
  },
  async multiGet(keys) {
    return keys.map((k) => [k, storage.get(k) ?? null]);
  },
  async multiRemove(keys) {
    keys.forEach((k) => storage.delete(k));
  },
  async multiSet(entries) {
    for (const [k, v] of entries) {
      await adapter.setItem(k, v);
    }
  },
};

const mockFileSystem = {
  documentDirectory: 'file:///mock/files/',
  cacheDirectory: 'file:///mock/cache/',
  EncodingType: { Base64: 'base64', UTF8: 'utf8' },
  async writeAsStringAsync(uri, content) {
    if (failPdfWrite && String(uri).includes('pdfcache_')) {
      throw new Error('FS write failed');
    }
    mockFsFiles.set(uri, content);
  },
  async readAsStringAsync(uri) {
    if (!mockFsFiles.has(uri)) throw new Error('ENOENT');
    return mockFsFiles.get(uri);
  },
  async getInfoAsync(uri) {
    return { exists: mockFsFiles.has(uri), size: 100 };
  },
  async deleteAsync(uri) {
    mockFsFiles.delete(uri);
  },
};

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === '@react-native-async-storage/async-storage') {
    return { __esModule: true, default: adapter, ...adapter };
  }
  if (request === 'react-native') {
    return {
      Platform: { OS: 'ios', select: (o) => o.ios ?? o.default },
      Alert: { alert: () => {} },
      Dimensions: { get: () => ({ width: 390, height: 844 }) },
      PixelRatio: { get: () => 2 },
      StyleSheet: { create: (s) => s, absoluteFill: {} },
    };
  }
  if (request === 'expo-file-system/legacy' || request === 'expo-file-system') {
    return mockFileSystem;
  }
  if (request === 'expo-sharing') {
    return { isAvailableAsync: async () => false, shareAsync: async () => {} };
  }
  if (request === 'expo-document-picker') {
    return { getDocumentAsync: async () => ({ canceled: true, assets: [] }) };
  }
  if (request === 'expo-notifications') {
    return mockNotifications;
  }
  return originalLoad.call(this, request, parent, isMain);
};

require.extensions['.ts'] = (mod, filename) => {
  const source = fs.readFileSync(filename, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    fileName: filename,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
      jsx: ts.JsxEmit.React,
    },
  });
  mod._compile(outputText, filename);
};
require.extensions['.tsx'] = require.extensions['.ts'];

const { useNoteStore } = require(path.join(projectRoot, 'src/store/useNoteStore.ts'));
const { noteMatchesSmartBoardQuery } = require(path.join(projectRoot, 'src/utils/unifiedSearch.ts'));
const {
  buildStudyPackSequence,
  advanceStudyPackStep,
  resolveStudyPackPagePreviewText,
} = require(path.join(projectRoot, 'src/utils/studyPackEngine.ts'));
const {
  persistPdfBinary,
  loadPdfBinary,
  restorePdfBinariesFromBackup,
  pruneUnreferencedPdfBinaries,
  clearInMemoryPdfBinariesForReloadSimulation,
  isPdfBinarySessionOnly,
} = require(path.join(projectRoot, 'src/utils/pdfEngine.ts'));
const {
  syncNoteReminderScheduleWithStatus,
  resyncAllNoteReminders,
  computeRepeatingDatesForPreSchedule,
} = require(path.join(projectRoot, 'src/utils/reminderNotifications.ts'));
const {
  syncLinkedChecklistCompletionInNotes,
} = require(path.join(projectRoot, 'src/utils/knowledgeWorkflow.ts'));

function makeSamplePdfBytes() {
  return new Uint8Array(Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n', 'utf8'));
}

beforeEach(async () => {
  storage.clear();
  mockFsFiles.clear();
  failPdfWrite = false;
  failAutoBackupWrite = false;
  failNotesWrite = false;
  scheduledNotifSeq = 0;
  notifEvents = [];
  mockNotifications = {
    SchedulableTriggerInputTypes: { DATE: 'date', DAILY: 'daily', WEEKLY: 'weekly' },
    async getPermissionsAsync() {
      return { status: 'granted' };
    },
    async requestPermissionsAsync() {
      return { status: 'granted' };
    },
    async scheduleNotificationAsync(req) {
      const id = `notif_${++scheduledNotifSeq}`;
      notifEvents.push({ type: 'schedule', id, trigger: req.trigger, content: req.content });
      return id;
    },
    async cancelScheduledNotificationAsync(id) {
      notifEvents.push({ type: 'cancel', id });
    },
  };
  await clearInMemoryPdfBinariesForReloadSimulation();
  useNoteStore.setState({
    notes: [],
    smartBoards: [],
    activeSmartBoardId: null,
    studyPacks: [],
    storageLoadError: null,
    storageSaveError: null,
    autoBackupEnabled: true,
    masterPin: '1234',
  });
});

test('Chained 1: saved search preserves color filter, edit keeps ID, and inbox organize+undo round-trips', () => {
  const store = useNoteStore.getState();
  const yellowId = store.addNote({
    title: '전략 메모 노랑',
    content: '핵심 전략 내용',
    color: 'yellow',
    decoStyle: 'minimal',
    images: [],
    boardId: 'work',
    tags: [],
  });
  store.addNote({
    title: '전략 메모 민트',
    content: '핵심 전략 내용',
    color: 'mint',
    decoStyle: 'minimal',
    images: [],
    boardId: 'study',
    tags: [],
  });

  const saved = store.saveSmartBoard('노랑 전략', {
    searchQuery: '전략',
    color: 'yellow',
  });
  const allNotes = useNoteStore.getState().notes;
  const matched = allNotes.filter((n) => noteMatchesSmartBoardQuery(allNotes, n, saved.query));
  assert.equal(matched.length, 1);
  assert.equal(matched[0].id, yellowId);

  // Edit keeps exact ID & activeSmartBoardId
  const updated = useNoteStore.getState().updateSmartBoard(saved.id, '노랑 전략 수정', {
    searchQuery: '전략',
    color: 'yellow',
  });
  assert.equal(updated.id, saved.id);
  assert.equal(useNoteStore.getState().activeSmartBoardId, saved.id);

  // Inbox organize without tags excludes from inboxOnly, undo restores it
  const beforeInbox = useNoteStore.getState().notes.find((n) => n.id === yellowId);
  assert.equal(noteMatchesSmartBoardQuery(allNotes, beforeInbox, { inboxOnly: true }), true);

  const snap = useNoteStore.getState().batchUpdateNotes([yellowId], { isInbox: false });
  const afterOrganize = useNoteStore.getState().notes.find((n) => n.id === yellowId);
  assert.equal(noteMatchesSmartBoardQuery(useNoteStore.getState().notes, afterOrganize, { inboxOnly: true }), false);

  useNoteStore.getState().undoBatchNoteUpdate(snap);
  const afterUndo = useNoteStore.getState().notes.find((n) => n.id === yellowId);
  assert.equal(noteMatchesSmartBoardQuery(useNoteStore.getState().notes, afterUndo, { inboxOnly: true }), true);
});

test('Chained 2: batch color & tag undo preserves subsequent individual edits', () => {
  const store = useNoteStore.getState();
  const id = store.addNote({
    title: '편집 테스트',
    content: '본문',
    color: 'yellow',
    decoStyle: 'minimal',
    images: [],
    boardId: 'work',
    tags: ['기존'],
  });

  // Batch color -> individual tag edit -> undo batch color
  const colorSnap = store.batchUpdateNotes([id], { color: 'coral' });
  store.updateNote(id, { tags: ['기존', '개별추가'] });
  store.undoBatchNoteUpdate(colorSnap);
  let note = useNoteStore.getState().notes.find((n) => n.id === id);
  assert.equal(note.color, 'yellow', 'Batch color must revert');
  assert.deepEqual(note.tags, ['기존', '개별추가'], 'Subsequent individual tag edit must survive undo');

  // Batch addTags -> individual add tag -> undo batch addTags
  const tagSnap = store.batchUpdateNotes([id], { addTags: ['일괄'] });
  const afterBatchAdd = useNoteStore.getState().notes.find((n) => n.id === id);
  store.updateNote(id, { tags: [...afterBatchAdd.tags, '후속'] });
  store.undoBatchNoteUpdate(tagSnap);
  note = useNoteStore.getState().notes.find((n) => n.id === id);
  assert.equal(note.tags.includes('일괄'), false, 'Batch-added tag must be removed on undo');
  assert.equal(note.tags.includes('후속'), true, 'Individual tag added after batch must survive undo');
  assert.equal(note.tags.includes('기존'), true);
});

test('Chained 3: StudyPack tracks stable pageIds across insert/delete, finishes last step, and blocks sample text leak', () => {
  const pdfNote = {
    id: 'user_pdf_1',
    noteType: 'pdf',
    title: '사용자 문서.pdf',
    pdfName: '사용자 문서.pdf',
    content: '',
    boardId: 'study',
    color: 'paper',
    tags: [],
    isPinned: false,
    decoStyle: 'minimal',
    zIndex: 1,
    canvasX: 0,
    canvasY: 0,
    rotation: 0,
    createdAt: 1,
    updatedAt: 1,
    pdfPages: [
      { id: 'pg_a', pageNumber: 1, title: 'A', content: 'AAA' },
      { id: 'pg_b', pageNumber: 2, title: 'B', content: 'BBB' },
      { id: 'pg_c', pageNumber: 3, title: 'C', content: 'CCC' },
    ],
  };

  // Empty-text non-sample PDF must NOT show built-in sample text
  const emptyPdf = {
    ...pdfNote,
    id: 'user_empty_pdf',
    title: '스캔본.pdf',
    pdfName: '스캔본.pdf',
    pdfPages: [{ id: 'pg_empty', pageNumber: 1, title: '', content: '' }],
  };
  const emptyPreview = resolveStudyPackPagePreviewText(emptyPdf, 1);
  assert.equal(emptyPreview.includes('ColorNote'), false);
  assert.ok(emptyPreview.includes('텍스트 없음'));

  // Insert blank page at front -> B shifts from P.2 to P.3, C from P.3 to P.4
  const insertedPdf = {
    ...pdfNote,
    pdfPages: [
      { id: 'pg_blank', pageNumber: 1, title: 'Blank', content: '' },
      { id: 'pg_a', pageNumber: 2, title: 'A', content: 'AAA' },
      { id: 'pg_b', pageNumber: 3, title: 'B', content: 'BBB' },
      { id: 'pg_c', pageNumber: 4, title: 'C', content: 'CCC' },
    ],
  };
  const pack = {
    id: 'pack_1',
    title: '시험 묶음',
    currentIndex: 0,
    createdAt: 1,
    updatedAt: 1,
    items: [
      {
        id: 'it_1',
        kind: 'pdf_range',
        noteId: pdfNote.id,
        title: '사용자 문서 (P.2~3)',
        startPage: 2,
        endPage: 3,
        pageIds: ['pg_b', 'pg_c'],
        order: 0,
      },
    ],
  };

  const shiftedSteps = buildStudyPackSequence(pack, [insertedPdf]);
  assert.equal(shiftedSteps.length, 2);
  assert.equal(shiftedSteps[0].pageNumber, 3);
  assert.equal(resolveStudyPackPagePreviewText(insertedPdf, shiftedSteps[0].pageNumber), 'BBB');
  assert.equal(shiftedSteps[1].pageNumber, 4);

  // Advance to last step and complete it
  const atLastPack = { ...pack, currentIndex: 1 };
  const finished = advanceStudyPackStep(atLastPack, [insertedPdf], 'next');
  assert.equal(finished.updatedItems[0].completed, true);

  // Delete pg_b -> step 0 marked missing without pointing to wrong page
  const deletedBPdf = {
    ...pdfNote,
    pdfPages: [
      { id: 'pg_a', pageNumber: 1, title: 'A', content: 'AAA' },
      { id: 'pg_c', pageNumber: 2, title: 'C', content: 'CCC' },
    ],
  };
  const afterDeleteSteps = buildStudyPackSequence(pack, [deletedBPdf]);
  assert.equal(afterDeleteSteps[0].isDeletedOrMissing, true);
  assert.equal(afterDeleteSteps[0].pageNumber, undefined);
  assert.equal(afterDeleteSteps[1].isDeletedOrMissing, false);
  assert.equal(afterDeleteSteps[1].pageNumber, 2);
});

test('Chained 4: PDF restore reports persistence failure, resetToMockData aborts on backup failure, prune cleans persisted storage', async () => {
  const bytes = makeSamplePdfBytes();
  const base64 = Buffer.from(bytes).toString('base64');

  // Restore with write failure must NOT report success
  failPdfWrite = true;
  const failRes = await restorePdfBinariesFromBackup({
    doc_fail: { base64, byteLength: bytes.byteLength },
  });
  assert.equal(failRes.restoredCount, 0);
  assert.deepEqual(failRes.failedDocIds, ['doc_fail']);
  assert.equal(isPdfBinarySessionOnly('doc_fail'), true);

  // Normal persist then prune deletes from persistent storage too
  failPdfWrite = false;
  const ok = await persistPdfBinary('doc_orphan', bytes);
  assert.equal(ok, true);
  const removed = pruneUnreferencedPdfBinaries([], ['doc_orphan']);
  assert.deepEqual(removed, ['doc_orphan']);
  await new Promise((r) => setTimeout(r, 20));
  await clearInMemoryPdfBinariesForReloadSimulation();
  const loadedAfterPrune = await loadPdfBinary('doc_orphan');
  assert.equal(loadedAfterPrune, null);

  // resetToMockData must abort and keep existing user notes when safety backup fails
  const store = useNoteStore.getState();
  store.addNote({
    title: '중요 사용자 메모',
    content: '절대 지워지면 안 됨',
    color: 'yellow',
    decoStyle: 'minimal',
    images: [],
    boardId: 'work',
    tags: [],
  });
  failAutoBackupWrite = true;
  const resetOk = await useNoteStore.getState().resetToMockData();
  assert.equal(resetOk, false);
  assert.ok(useNoteStore.getState().notes.some((n) => n.title === '중요 사용자 메모'));
});

test('Chained 5: snoozed weekly reminder preserves anchor, past weekly reminder schedules future before cancel, lock toggle masks excerpt reminder', async () => {
  const parseDate = (rem) => {
    if (!rem?.date) return null;
    const [y, m, d] = rem.date.split('-').map(Number);
    const [hh, mm] = (rem.time || '09:00').split(':').map(Number);
    return new Date(y, m - 1, d, hh, mm, 0, 0);
  };

  // 1) Past weekly reminder -> schedules future occurrence BEFORE cancelling old ID
  const pastNote = {
    id: 'rem_past_weekly',
    title: '주간 회의',
    content: '정기 회의',
    color: 'yellow',
    decoStyle: 'minimal',
    images: [],
    boardId: 'work',
    tags: [],
    isPinned: false,
    zIndex: 1,
    canvasX: 0,
    canvasY: 0,
    rotation: 0,
    createdAt: 1,
    updatedAt: 1,
    reminder: {
      date: '2026-12-01',
      time: '10:00',
      repeat: 'weekly',
      isCompleted: false,
    },
  };
  const scheduledCount = await resyncAllNoteReminders([pastNote], parseDate);
  assert.equal(scheduledCount, 1);
  assert.ok(notifEvents.some((e) => e.type === 'schedule'));

  // 2) Re-syncing schedules new BEFORE cancelling previous ID
  notifEvents = [];
  const res = await syncNoteReminderScheduleWithStatus(pastNote, parseDate);
  assert.equal(res.status, 'os_scheduled');
  const firstSchedIdx = notifEvents.findIndex((e) => e.type === 'schedule');
  const firstCancelIdx = notifEvents.findIndex((e) => e.type === 'cancel');
  assert.ok(firstSchedIdx !== -1 && firstCancelIdx !== -1 && firstSchedIdx < firstCancelIdx);

  // 3) Snoozing weekly reminder keeps original baseDate/baseTime for weekly trigger
  const tomorrow = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
  const ymdTomorrow = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`;
  const snoozed = new Date(Date.now() + 5 * 60 * 1000);
  const ymdSnooze = `${snoozed.getFullYear()}-${String(snoozed.getMonth() + 1).padStart(2, '0')}-${String(snoozed.getDate()).padStart(2, '0')}`;
  const hmSnooze = `${String(snoozed.getHours()).padStart(2, '0')}:${String(snoozed.getMinutes()).padStart(2, '0')}`;

  notifEvents = [];
  const snoozedNote = {
    ...pastNote,
    id: 'rem_snoozed_weekly',
    reminder: {
      date: ymdSnooze,
      time: hmSnooze,
      baseDate: ymdTomorrow,
      baseTime: '14:30',
      repeat: 'weekly',
      isCompleted: false,
    },
  };
  await syncNoteReminderScheduleWithStatus(snoozedNote, parseDate);
  const oneShot = notifEvents.find((e) => e.type === 'schedule' && e.content?.data?.isSnoozeOneShot);
  const weekly = notifEvents.find((e) => e.type === 'schedule' && e.trigger?.type === 'weekly');
  assert.ok(oneShot, 'Snoozed occurrence must be scheduled as a one-shot DATE notification');
  assert.ok(weekly, 'Repeating weekly notification must remain scheduled');
  assert.equal(weekly.trigger.hour, 14);
  assert.equal(weekly.trigger.minute, 30);

  // 4) Locking parent PDF re-syncs linked excerpt note notification with masked copy
  notifEvents = [];
  const pdfId = useNoteStore.getState().addNote({
    title: '비밀 PDF',
    content: '',
    color: 'paper',
    decoStyle: 'minimal',
    images: [],
    noteType: 'pdf',
    pdfName: '비밀.pdf',
    boardId: 'work',
    tags: [],
  });
  useNoteStore.getState().addNote({
    title: '민감 발췌 제목',
    content: '민감 본문',
    color: 'yellow',
    decoStyle: 'minimal',
    images: [],
    boardId: 'work',
    tags: [],
    pdfSourceLink: {
      sourceNoteId: pdfId,
      fallbackFileName: '비밀.pdf',
      fallbackPageNumber: 1,
    },
    reminder: {
      date: ymdTomorrow,
      time: '09:00',
      repeat: 'none',
      isCompleted: false,
    },
  });
  useNoteStore.getState().toggleNoteLock(pdfId, '1234');
  await new Promise((r) => setTimeout(r, 30));
  const maskedSched = notifEvents.find(
    (e) => e.type === 'schedule' && !String(e.content?.title || '').includes('민감 발췌 제목')
  );
  assert.ok(maskedSched, 'Locking parent PDF must re-sync excerpt reminder with masked title');
});

test('Chained 6: persistNotes failure exposes storageSaveError and retryPersistNotes recovers cleanly', async () => {
  const store = useNoteStore.getState();
  failNotesWrite = true;
  store.addNote({
    title: '저장 실패 테스트 메모',
    content: '재시도 시 반드시 저장되어야 함',
    color: 'mint',
    decoStyle: 'minimal',
    images: [],
    boardId: 'work',
    tags: [],
  });
  await new Promise((r) => setTimeout(r, 80));
  const errAfterFail = useNoteStore.getState().storageSaveError;
  assert.ok(errAfterFail && errAfterFail.length > 0, 'storageSaveError must be set when persistNotes fails');
  assert.ok(
    useNoteStore.getState().notes.some((n) => n.title === '저장 실패 테스트 메모'),
    'In-memory note must be preserved on write failure'
  );

  failNotesWrite = false;
  const retryOk = await useNoteStore.getState().retryPersistNotes();
  assert.equal(retryOk, true, 'retryPersistNotes must succeed once storage is writable again');
  assert.equal(useNoteStore.getState().storageSaveError, null, 'storageSaveError must clear after successful retry');
});

test('Chained 7 (Round 3 #08): no-op batch tag add followed by individual edit preserves new tag on undo', () => {
  const store = useNoteStore.getState();
  const id = store.addNote({
    title: '태그 무변경 테스트',
    content: '',
    color: 'yellow',
    decoStyle: 'minimal',
    images: [],
    boardId: 'work',
    tags: ['기존'],
  });

  // Re-adding an already-existing tag is a no-op -> must NOT create a destructive undo snapshot
  const snap = store.batchUpdateNotes([id], { addTags: ['기존'] });
  assert.equal(snap.length, 0);
  store.updateNote(id, { tags: ['기존', '새태그'] });
  store.undoBatchNoteUpdate(snap);
  const note = useNoteStore.getState().notes.find((n) => n.id === id);
  assert.deepEqual(note.tags, ['기존', '새태그']);
});

test('Chained 8 (Round 3 #09): 3-step meeting carryover A->B->C syncs completion transitively in both directions', () => {
  const noteA = {
    id: 'm_a',
    title: '회의 A',
    content: '',
    color: 'yellow',
    decoStyle: 'minimal',
    images: [],
    boardId: 'work',
    tags: [],
    isPinned: false,
    zIndex: 1,
    canvasX: 0,
    canvasY: 0,
    rotation: 0,
    createdAt: 1,
    updatedAt: 1,
    checklist: [{ id: 'it_a', text: '안건 1', completed: false }],
  };
  const noteB = {
    ...noteA,
    id: 'm_b',
    title: '회의 B',
    checklist: [
      {
        id: 'it_b',
        text: '안건 1',
        completed: false,
        carriedFromNoteId: 'm_a',
        carriedFromItemId: 'it_a',
        linkCompletionToSource: true,
      },
    ],
  };
  const noteC = {
    ...noteA,
    id: 'm_c',
    title: '회의 C',
    checklist: [
      {
        id: 'it_c',
        text: '안건 1',
        completed: false,
        carriedFromNoteId: 'm_b',
        carriedFromItemId: 'it_b',
        linkCompletionToSource: true,
      },
    ],
  };
  const noteIndep = {
    ...noteA,
    id: 'm_indep',
    title: '독립 사본',
    checklist: [
      {
        id: 'it_i',
        text: '안건 1',
        completed: false,
        carriedFromNoteId: 'm_a',
        carriedFromItemId: 'it_a',
        linkCompletionToSource: false,
      },
    ],
  };

  // Complete C -> B and A must both become completed; independent copy must remain incomplete
  const resC = syncLinkedChecklistCompletionInNotes(
    [noteA, noteB, noteC, noteIndep],
    'm_c',
    noteC.checklist,
    [{ ...noteC.checklist[0], completed: true }]
  );
  assert.equal(resC.updatedNotes.find((n) => n.id === 'm_b').checklist[0].completed, true);
  assert.equal(resC.updatedNotes.find((n) => n.id === 'm_a').checklist[0].completed, true);
  assert.equal(resC.updatedNotes.find((n) => n.id === 'm_indep').checklist[0].completed, false);

  // Uncomplete A -> B and C must both become incomplete
  const allCompleted = resC.updatedNotes.map((n) =>
    n.id === 'm_c' ? { ...n, checklist: [{ ...n.checklist[0], completed: true }] } : n
  );
  const resA = syncLinkedChecklistCompletionInNotes(
    allCompleted,
    'm_a',
    [{ ...noteA.checklist[0], completed: true }],
    [{ ...noteA.checklist[0], completed: false }]
  );
  assert.equal(resA.updatedNotes.find((n) => n.id === 'm_b').checklist[0].completed, false);
  assert.equal(resA.updatedNotes.find((n) => n.id === 'm_c').checklist[0].completed, false);
});

test('Chained 9 (Round 3 #10 & #11): concurrent reminder saves serialize cleanly and monthly 31st survives Feb 28', async () => {
  const parseDate = (rem) => {
    if (!rem?.date) return null;
    const [y, m, d] = rem.date.split('-').map(Number);
    const [hh, mm] = (rem.time || '09:00').split(':').map(Number);
    return new Date(y, m - 1, d, hh, mm, 0, 0);
  };

  // Monthly 31st starting from Feb 28 with baseDate ending in 31 must hit Mar 31, Apr 30, May 31
  const dates = computeRepeatingDatesForPreSchedule(
    { date: '2027-02-28', time: '09:00', baseDate: '2027-01-31', repeat: 'monthly', isCompleted: false },
    new Date(2027, 1, 28, 9, 0, 0),
    4
  );
  assert.deepEqual(
    dates.map((d) => `${d.getMonth() + 1}-${d.getDate()}`),
    ['2-28', '3-31', '4-30', '5-31']
  );

  // Concurrent 10:00 then 11:00 save must end with only 1 active notification (11:00)
  const tomorrow = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
  const ymd = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`;
  const baseNote = {
    id: 'rem_race',
    title: '동시 저장 알림',
    content: '',
    color: 'yellow',
    decoStyle: 'minimal',
    images: [],
    boardId: 'work',
    tags: [],
    isPinned: false,
    zIndex: 1,
    canvasX: 0,
    canvasY: 0,
    rotation: 0,
    createdAt: 1,
    updatedAt: 1,
  };
  const activeIds = new Set();
  mockNotifications.scheduleNotificationAsync = async (req) => {
    const id = `race_${++scheduledNotifSeq}`;
    activeIds.add(id);
    notifEvents.push({ type: 'schedule', id, time: req.content?.data?.reminderTime });
    return id;
  };
  mockNotifications.cancelScheduledNotificationAsync = async (id) => {
    activeIds.delete(id);
    notifEvents.push({ type: 'cancel', id });
  };
  await Promise.all([
    syncNoteReminderScheduleWithStatus(
      { ...baseNote, reminder: { date: ymd, time: '10:00', repeat: 'none', isCompleted: false } },
      parseDate
    ),
    syncNoteReminderScheduleWithStatus(
      { ...baseNote, reminder: { date: ymd, time: '11:00', repeat: 'none', isCompleted: false } },
      parseDate
    ),
  ]);
  assert.equal(activeIds.size, 1, 'Only the latest reminder notification must remain active');
});

test('Chained 10 (Round 3 #06 & #07): retryPersistNotes preserves other-tab note & failed delete keeps PDF binary', async () => {
  // #07: permanentDeleteNote must NOT delete PDF binary when persistNotes fails
  const bytes = makeSamplePdfBytes();
  await persistPdfBinary('doc_keep_on_fail', bytes);
  const pdfId = useNoteStore.getState().addNote({
    title: '삭제 실패 PDF',
    content: '',
    color: 'paper',
    decoStyle: 'minimal',
    images: [],
    noteType: 'pdf',
    pdfName: 'keep.pdf',
    pdfPages: [{ id: 'p1', pageNumber: 1, title: 'P1', content: 'Keep', sourceDocId: 'doc_keep_on_fail' }],
    boardId: 'work',
    tags: [],
    isDeleted: true,
  });
  await new Promise((r) => setTimeout(r, 40));

  failNotesWrite = true;
  useNoteStore.getState().permanentDeleteNote(pdfId);
  await new Promise((r) => setTimeout(r, 60));
  await clearInMemoryPdfBinariesForReloadSimulation();
  const stillThere = await loadPdfBinary('doc_keep_on_fail');
  assert.ok(stillThere && stillThere.byteLength > 0, 'PDF binary must NOT be pruned when delete save fails');

  // #06: retryPersistNotes must merge only failed deltas and preserve note B saved directly to storage (other tab)
  failNotesWrite = false;
  const noteB = {
    id: 'other_tab_note_b',
    title: '다른 탭 메모 B',
    content: '사라지면 안 됨',
    color: 'mint',
    decoStyle: 'minimal',
    images: [],
    boardId: 'work',
    tags: [],
    isPinned: false,
    zIndex: 1,
    canvasX: 0,
    canvasY: 0,
    rotation: 0,
    createdAt: 1,
    updatedAt: 1,
  };
  const existingKeys = Array.from(storage.keys()).filter((k) => k.includes('notes'));
  for (const k of existingKeys) {
    try {
      const parsed = JSON.parse(storage.get(k));
      if (Array.isArray(parsed)) {
        storage.set(k, JSON.stringify([...parsed, noteB]));
      }
    } catch {
      // ignore non-array note keys
    }
  }
  const retryOk = await useNoteStore.getState().retryPersistNotes();
  assert.equal(retryOk, true);
  let foundB = false;
  for (const k of Array.from(storage.keys()).filter((key) => key.includes('notes'))) {
    try {
      const parsed = JSON.parse(storage.get(k));
      if (Array.isArray(parsed) && parsed.some((n) => n && n.id === 'other_tab_note_b')) {
        foundB = true;
      }
    } catch {
      // ignore
    }
  }
  assert.equal(foundB, true, 'retryPersistNotes must preserve notes saved by another tab');
});
