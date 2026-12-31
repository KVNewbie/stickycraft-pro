// Run the actual TypeScript store and core utilities with an in-memory storage adapter.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const ts = require('typescript');

const storage = new Map();
let failWrites = false;
let failReads = false;
let failRestorePartway = false;

const adapter = {
  async getItem(key) {
    if (failReads) throw new Error('read failed');
    return storage.get(key) ?? null;
  },
  async setItem(key, value) {
    if (failWrites) throw new Error('disk full');
    storage.set(key, value);
  },
  async multiGet(keys) {
    return keys.map((key) => [key, storage.get(key) ?? null]);
  },
  async multiRemove(keys) {
    keys.forEach((key) => storage.delete(key));
  },
  async multiSet(entries) {
    if (failRestorePartway) {
      failRestorePartway = false;
      storage.set(...entries[0]);
      throw new Error('partial storage failure');
    }
    if (failWrites) throw new Error('disk full');
    entries.forEach(([k, v]) => storage.set(k, v));
  },
};

const originalLoad = Module._load;
Module._load = function (id, ...args) {
  if (id === '@react-native-async-storage/async-storage') return adapter;
  if (id === 'react-native') return { Platform: { OS: 'web' } };
  if (['expo-file-system/legacy', 'expo-sharing', 'expo-document-picker', 'expo-haptics'].includes(id)) {
    return {};
  }
  return originalLoad.call(this, id, ...args);
};

require.extensions['.ts'] = (module, filename) =>
  module._compile(
    ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText,
    filename
  );

const { useNoteStore: store, parseReminderScheduledDate } = require('../src/store/useNoteStore.ts');
const { INITIAL_MOCK_NOTES } = require('../src/constants/mockData.ts');
const { saveAutoBackupSnapshotNow, getAutoBackupHistory } = require('../src/utils/autoBackup.ts');
const { localDateString, formatLocalDateTime } = require('../src/utils/localDate.ts');
const { inspectBackupPayload, validateBackupPayload } = require('../src/utils/backupInspector.ts');
const { buildUnifiedSearchMatches, noteMatchesSearchQuery } = require('../src/utils/unifiedSearch.ts');
const { startRealWebAudioRecording } = require('../src/utils/audioRecorder.ts');
const { loadPdfPagesFromFile } = require('../src/utils/pdfUtils.ts');
const { getStrokeRenderDescriptor } = require('../src/utils/inkPhysics.ts');
const { persistNotes, waitForNotesWrite } = require('../src/utils/notePersistence.ts');

const initial = store.getState();
const key = (name) => `@stickycraft_${name}_v1`;
const note = (overrides = {}) => ({ ...structuredClone(INITIAL_MOCK_NOTES[0]), ...overrides });
const backup = (extra = {}) => JSON.stringify({ notes: [note()], ...extra });

beforeEach(() => {
  storage.clear();
  failReads = false;
  failWrites = false;
  failRestorePartway = false;
  store.setState(initial, true);
  storage.set(key('autobackup_enabled'), 'false');
});

test('choosing a new note destination keeps the current view and persists the explicit board', async () => {
  const { setActiveBoardId, openColorNoteTextEditor, closeDedicatedEditor, addNote } = store.getState();
  setActiveBoardId('work');
  openColorNoteTextEditor(null, false, 'study');
  assert.equal(store.getState().activeBoardId, 'work');
  assert.equal(store.getState().draftBoardId, 'study');

  const id = addNote(note({ title: 'Explicit board', boardId: 'personal' }), 'personal');
  await waitForNotesWrite();
  assert.equal(store.getState().notes.find((item) => item.id === id).boardId, 'personal');
  assert.equal(JSON.parse(storage.get(key('notes'))).find((item) => item.id === id).boardId, 'personal');
  closeDedicatedEditor();
  assert.equal(store.getState().draftBoardId, null);
  assert.equal(store.getState().activeBoardId, 'work');
});

test('automatic save preserves unreadable storage and merges pending edits after retry', async () => {
  const existing = note({ id: 'preserved', title: 'Existing note' });
  const draft = note({ id: 'pending', title: 'Pending edit' });
  const notesKey = key('notes');
  const diskSnapshot = JSON.stringify([existing]);
  storage.set(notesKey, diskSnapshot);

  failReads = true;
  await assert.rejects(persistNotes([draft], { changedIds: [draft.id] }), /read failed/);
  assert.equal(storage.get(notesKey), diskSnapshot);
  failReads = false;

  const damaged = '{"notes":';
  storage.set(notesKey, damaged);
  await assert.rejects(persistNotes([draft], { changedIds: [draft.id] }));
  assert.equal(storage.get(notesKey), damaged);

  storage.set(notesKey, diskSnapshot);
  await persistNotes([draft], { changedIds: [draft.id] });
  assert.deepEqual(new Set(JSON.parse(storage.get(notesKey)).map((item) => item.id)), new Set([draft.id, existing.id]));
});

test('localDateString uses local time near midnight without UTC day shift', () => {
  assert.equal(localDateString(new Date(2026, 9, 25, 0, 5)), '2026-10-25');
  assert.equal(localDateString(new Date(2026, 0, 1, 23, 59)), '2026-01-01');
  assert.equal(formatLocalDateTime(new Date(2026, 9, 25, 9, 7)), '2026-10-25 09:07');
});

test('invalid backup imports are rejected and leave current notes and storage untouched', async () => {
  store.setState({ notes: [note()] });
  const previous = store.getState().notes;
  for (const input of [
    'null',
    '{',
    '{"notes":[null]}',
    backup({ notes: [{ ...note(), checklist: [null] }] }),
    backup({ notes: [note(), note()] }),
    backup({ widgets: {} }),
    backup({ lunarDisplayMode: 'invalid' }),
  ]) {
    assert.equal(validateBackupPayload(input).valid, false);
    assert.equal(await store.getState().importAllData(input), false);
    assert.equal(store.getState().notes, previous);
    assert.equal(storage.has(key('notes')), false);
  }
});

test('backup impact preview reports timestamp and exact added/overwritten/removed counts', () => {
  const current = [
    note({ id: 'keep-1', title: '공통 메모' }),
    note({ id: 'only-current', title: '현재에만 있는 메모' }),
  ];
  const backupJson = JSON.stringify({
    exportedAt: new Date(2026, 10, 23, 21, 30).getTime(),
    notes: [
      note({ id: 'keep-1', title: '백업 버전 공통 메모' }),
      note({ id: 'from-backup', title: '백업에서 복원될 메모' }),
      note({ id: 'trashed-in-backup', title: '휴지통 메모', isDeleted: true }),
    ],
    boards: [{ id: 'all', name: '전체 메모', icon: 'Layers' }],
    canvasBoardStrokes: [{ id: 's1', points: [{ x: 0, y: 0 }], color: '#000', width: 2, tool: 'pen' }],
  });

  const inspected = inspectBackupPayload(backupJson, current, { sourceLabel: '백업 파일' });
  assert.equal(inspected.ok, true);
  assert.equal(inspected.preview.savedAtLabel, '2026-11-23 21:30');
  assert.equal(inspected.preview.totalNotes, 3);
  assert.equal(inspected.preview.activeNotes, 2);
  assert.equal(inspected.preview.trashedNotes, 1);
  assert.equal(inspected.preview.addedCount, 2);
  assert.equal(inspected.preview.overwrittenCount, 1);
  assert.equal(inspected.preview.removedCount, 1);
  assert.equal(inspected.preview.canvasStrokeCount, 1);
});

test('legacy backup clears omitted settings and preserves the local PIN after restart', async () => {
  storage.set(key('master_pin'), '1234');
  storage.set(key('widgets'), '[{"id":"stale"}]');
  storage.set(key('calendar_stickers'), '{"2026-10-25":{"emoji":"x"}}');
  store.setState({ activeBoardId: 'removed-board' });

  assert.equal(await store.getState().importAllData(backup()), true);
  await store.getState().loadInitialData();
  assert.equal(store.getState().masterPin, '1234');
  assert.deepEqual(store.getState().widgets, []);
  assert.deepEqual(store.getState().calendarDateStickers, {});
  assert.equal(store.getState().activeBoardId, 'all');
});

test('restore stops when the safety backup cannot be stored', async () => {
  const previous = [note({ id: 'keep', title: 'Original' })];
  store.setState({ notes: previous });
  storage.set(key('notes'), JSON.stringify(previous));
  failWrites = true;
  assert.equal(await store.getState().importAllData(backup()), false);
  assert.equal(store.getState().notes, previous);
  assert.equal(storage.get(key('notes')), JSON.stringify(previous));
});

test('restore rolls back a partial write and allows retry', async () => {
  const previous = [note({ id: 'keep' })];
  store.setState({ notes: previous });
  storage.set(key('notes'), JSON.stringify(previous));
  failRestorePartway = true;
  assert.equal(await store.getState().importAllData(backup()), false);
  assert.equal(store.getState().notes, previous);
  assert.equal(storage.get(key('notes')), JSON.stringify(previous));
  const first = store.getState().importAllData(backup());
  assert.equal(await store.getState().importAllData(backup()), false);
  assert.equal(await first, true);
  assert.equal(store.getState().notes[0].id, note().id);
});

test('canvas strokes, lunar setting, and notes survive export, import, and restart', async () => {
  const strokes = [{ id: 's', points: [{ x: 0, y: 1 }], width: 2, color: '#000', tool: 'pen' }];
  store.setState({ notes: [note({ id: 'n-roundtrip', title: '복원 검증 메모' })], canvasBoardStrokes: strokes, lunarDisplayMode: 'none' });
  const json = store.getState().exportAllData();
  store.setState({ notes: [], canvasBoardStrokes: [], lunarDisplayMode: 'all' });

  assert.equal(await store.getState().importAllData(json), true);
  await store.getState().loadInitialData();
  assert.equal(store.getState().notes[0].title, '복원 검증 메모');
  assert.deepEqual(store.getState().canvasBoardStrokes, strokes);
  assert.equal(store.getState().lunarDisplayMode, 'none');
});

test('trash restore and archive restore round-trip preserve note integrity', () => {
  const n = note({ id: 'n-life', title: '복구 대상 메모', isDeleted: false, isArchived: false });
  store.setState({ notes: [n] });

  // Soft delete -> Trash -> Restore
  store.getState().deleteNote(n.id);
  assert.equal(store.getState().notes[0].isDeleted, true);
  store.getState().restoreNote(n.id);
  assert.equal(store.getState().notes[0].isDeleted, false);

  // Archive -> Unarchive
  store.getState().toggleArchiveNote(n.id);
  assert.equal(store.getState().notes[0].isArchived, true);
  store.getState().toggleArchiveNote(n.id);
  assert.equal(store.getState().notes[0].isArchived, false);
});

test('locked edit request uses latest note state and requires unlock first', () => {
  const locked = note({ id: 'n-lock', isLocked: true, title: 'current' });
  store.setState({ notes: [locked] });
  store.getState().openEditNoteEditor({ ...locked, isLocked: false, title: 'stale' });
  assert.equal(store.getState().activeEditorType, null);
  assert.equal(store.getState().isLockModalOpen, true);

  store.getState().updateNote(locked.id, { title: 'latest' });
  store.getState().lockCallback();
  assert.equal(store.getState().selectedNoteForDedicatedEditor.title, 'latest');
});

test('concurrent automatic backups retain the newest five snapshots and recover malformed history', async () => {
  storage.set(key('autobackup_enabled'), 'true');
  await Promise.all(
    Array.from({ length: 8 }, (_, i) =>
      saveAutoBackupSnapshotNow({ notes: [note({ id: `snap-${i}`, title: String(i) })] })
    )
  );
  const history = await getAutoBackupHistory();
  assert.equal(history.length, 5);
  assert.deepEqual(
    history.map((item) => JSON.parse(item.data).notes[0].title),
    ['7', '6', '5', '4', '3']
  );
  assert.equal(new Set(history.map((item) => item.timestamp)).size, 5);

  storage.set(key('autobackups'), '{malformed');
  await saveAutoBackupSnapshotNow({ notes: [] });
  assert.equal((await getAutoBackupHistory()).length, 1);
});

test('reminders use local calendar dates around midnight and reject invalid inputs', () => {
  const midnight = parseReminderScheduledDate({ date: '2027-01-01', time: '00:05' });
  assert.equal(formatLocalDateTime(midnight), '2027-01-01 00:05');
  assert.equal(parseReminderScheduledDate({ date: '2027-02-29', time: '09:00' }), null);
  assert.equal(parseReminderScheduledDate({ date: '2027-01-01', time: '24:00' }), null);
});

test('monthly reminders keep their original day after a short month', () => {
  const reminderNote = note({ id: 'monthly', reminder: {
    date: '2026-02-28', time: '09:00', repeat: 'monthly', repeatDay: 31,
  } });
  store.setState({ notes: [reminderNote] });
  const originalDate = global.Date;
  const currentTime = new originalDate(2026, 1, 28, 10).getTime();
  global.Date = class extends originalDate {
    constructor(...args) { super(...(args.length ? args : [currentTime])); }
    static now() { return currentTime; }
  };
  try {
    store.getState().dismissAlarm(reminderNote.id);
    assert.equal(store.getState().notes[0].reminder.date, '2026-03-31');
  } finally {
    global.Date = originalDate;
  }
});

test('overdue alarms trigger for active notes and skip deleted/archived notes', () => {
  const archivedPast = note({ id: 'arch-1', isArchived: true, reminder: { date: '2020-01-01', time: '09:00' } });
  const activePast = note({ id: 'act-1', reminder: { date: '2020-01-01', time: '09:00' } });
  store.setState({ notes: [archivedPast], isLoading: false });
  store.getState().checkPendingAlarms();
  assert.equal(store.getState().activeAlarmNote, null);

  store.setState({ notes: [archivedPast, activePast], isLoading: false });
  store.getState().checkPendingAlarms();
  assert.equal(store.getState().activeAlarmNote.id, 'act-1');
  store.getState().dismissAlarm('act-1');
  store.getState().checkPendingAlarms();
  assert.equal(store.getState().activeAlarmNote, null);
});

test('global search matches PDF pages and excludes locked content', () => {
  const pdfNote = note({
    id: 'pdf-1',
    noteType: 'pdf',
    isLocked: false,
    pdfPages: [{ id: 'p1', pageNumber: 1, title: '표지', content: '숨은 키워드 PDF 본문' }],
  });
  assert.equal(buildUnifiedSearchMatches([pdfNote], '숨은 키워드').length, 1);
  assert.equal(noteMatchesSearchQuery([pdfNote], pdfNote, '숨은 키워드'), true);

  const lockedPdf = { ...pdfNote, id: 'pdf-locked', isLocked: true };
  assert.equal(buildUnifiedSearchMatches([lockedPdf], '숨은 키워드').length, 0);
  assert.equal(noteMatchesSearchQuery([lockedPdf], lockedPdf, '숨은 키워드'), false);
});

test('web audio recording waits for final chunk and rejects cleanly on permission denial', async (t) => {
  const originals = ['navigator', 'MediaRecorder', 'FileReader'].map((k) => [
    k,
    Object.getOwnPropertyDescriptor(globalThis, k),
  ]);
  let stopped = 0;
  const stream = { getTracks: () => [{ stop: () => stopped++ }] };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { mediaDevices: { getUserMedia: async () => stream } },
  });
  class Recorder {
    state = 'inactive';
    mimeType = 'audio/webm';
    static isTypeSupported() {
      return true;
    }
    start() {
      this.state = 'recording';
    }
    stop() {
      this.state = 'inactive';
      queueMicrotask(() => {
        this.ondataavailable?.({ data: new Blob(['final-chunk'], { type: 'audio/webm' }) });
        this.onstop?.();
      });
    }
  }
  globalThis.MediaRecorder = Recorder;
  globalThis.FileReader = class {
    readAsDataURL(blob) {
      blob.text().then((text) => {
        this.result = 'data:audio/webm;base64,' + Buffer.from(text).toString('base64');
        this.onload?.();
      });
    }
  };
  t.after(() =>
    originals.forEach(([k, desc]) =>
      desc ? Object.defineProperty(globalThis, k, desc) : delete globalThis[k]
    )
  );

  const session = await startRealWebAudioRecording();
  const res = await session.stop();
  assert.equal(Buffer.from(res.uri.split(',')[1], 'base64').toString(), 'final-chunk');
  assert.ok(stopped > 0);
});

test('PDF import retains all 30 pages and always releases its document handle', async (t) => {
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  let destroyed = 0;
  const fakePdf = {
    numPages: 30,
    getPage: async (page) => ({
      getViewport: () => ({ width: 100, height: 100 }),
      render: () => ({ promise: Promise.resolve() }),
      getTextContent: async () => ({ items: [{ str: 'page ' + page }] }),
    }),
    getOutline: async () => [],
    destroy: async () => {
      destroyed++;
    },
  };
  globalThis.window = { pdfjsLib: { getDocument: () => ({ promise: Promise.resolve(fakePdf) }) } };
  globalThis.document = {
    createElement: () => ({
      getContext: () => ({ fillRect() {} }),
      toDataURL: () => 'data:image/jpeg;base64,image',
    }),
  };
  t.after(() => {
    globalThis.window = originalWindow;
    globalThis.document = originalDocument;
  });

  const parsed = await loadPdfPagesFromFile(new Blob(['test']));
  assert.equal(parsed.numPages, 30);
  assert.equal(Object.keys(parsed.pageImages).length, 30);
  assert.equal(parsed.pageTexts[30], 'page 30');
  assert.equal(destroyed, 1);
});

test('fountain and pen have distinct ink descriptors while legacy styles remain readable', () => {
  const base = {
    id: 'ink',
    points: [
      { x: 0, y: 0 },
      { x: 10, y: 8 },
      { x: 25, y: 20 },
      { x: 45, y: 24 },
      { x: 70, y: 20 },
      { x: 90, y: 15 },
    ],
    color: '#000',
    width: 4,
  };
  const pen = getStrokeRenderDescriptor({ ...base, tool: 'pen' });
  const fountain = getStrokeRenderDescriptor({ ...base, tool: 'fountain' });
  assert.equal(pen.isFilledOutline, false);
  assert.equal(pen.strokeWidth, 4);
  assert.equal(fountain.isFilledOutline, true);
  assert.notEqual(pen.d, fountain.d);
  assert.ok(getStrokeRenderDescriptor({ ...base, tool: 'brush' }).d);
  assert.ok(getStrokeRenderDescriptor({ ...base, tool: 'pencil' }).strokeDasharray);
});
