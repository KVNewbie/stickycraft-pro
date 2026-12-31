/**
 * Round 4 Verification Suite
 * Covers confirmed issues from NOTE_APP_UX_ROUND4_200.md:
 *  - #016: empty selection in 'selection' replace scope leaves content untouched
 *  - #017: Turkish 'İ 계약' replace preserves exact original UTF-16 indices -> 'İ 확정'
 *  - #018: consistent case-insensitive / case-sensitive search & replace
 *  - #050: arrangeCanvasNotes(visibleIds) never moves hidden filtered cards
 *  - #106: concurrent auto-backup snapshot writes preserve both snapshots
 *  - #107: failed delete followed by retryPersistNotes prunes orphan PDF binary safely
 *  - #131: formatNextReminderTrigger shows next future occurrence matching OS schedule
 *  - #133: 450-day-old daily reminder schedules tomorrow's OS notification (no 400-step cap)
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
let failNotesWrite = false;
let notifSeq = 0;
let mockNotifications = null;

const adapter = {
  async getItem(key) {
    return storage.get(key) ?? null;
  },
  async setItem(key, value) {
    if (
      failNotesWrite &&
      String(key).includes('stickycraft') &&
      !String(key).includes('autobackup') &&
      !String(key).startsWith('@stickycraft_pdfbin_')
    ) {
      throw new Error('Disk full (notes)');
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
    for (const [k, v] of entries) await adapter.setItem(k, v);
  },
};

const mockFileSystem = {
  documentDirectory: 'file:///mock/files/',
  cacheDirectory: 'file:///mock/cache/',
  EncodingType: { Base64: 'base64', UTF8: 'utf8' },
  async writeAsStringAsync(uri, content) {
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
const {
  applyScopedFindReplace,
  findMatchesWithOriginalIndices,
} = require(path.join(projectRoot, 'src/utils/knowledgeWorkflow.ts'));
const {
  saveAutoBackupSnapshotNow,
  getAutoBackupHistory,
  STORAGE_KEY_AUTOBACKUPS,
  STORAGE_KEY_AUTOBACKUPS_CORRUPTED,
} = require(path.join(projectRoot, 'src/utils/autoBackup.ts'));
const {
  persistPdfBinary,
  loadPdfBinary,
  clearInMemoryPdfBinariesForReloadSimulation,
  sanitizeExportFileName,
  countNonWinAnsiOcrSpans,
  buildExportedPdfBytes,
} = require(path.join(projectRoot, 'src/utils/pdfEngine.ts'));
const {
  setKoreanPdfFontBytesLoader,
} = require(path.join(projectRoot, 'src/utils/koreanPdfFont.ts'));
const { splitHighlightSegments } = require(path.join(projectRoot, 'src/utils/unifiedSearch.ts'));
const {
  formatNextReminderTrigger,
  syncNoteReminderScheduleWithStatus,
} = require(path.join(projectRoot, 'src/utils/reminderNotifications.ts'));

function makeSamplePdfBytes() {
  return new Uint8Array(Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n', 'utf8'));
}

beforeEach(async () => {
  storage.clear();
  mockFsFiles.clear();
  failNotesWrite = false;
  notifSeq = 0;
  mockNotifications = {
    SchedulableTriggerInputTypes: { DATE: 'date', DAILY: 'daily', WEEKLY: 'weekly' },
    async getPermissionsAsync() {
      return { status: 'granted' };
    },
    async requestPermissionsAsync() {
      return { status: 'granted' };
    },
    async scheduleNotificationAsync() {
      return `r4_notif_${++notifSeq}`;
    },
    async cancelScheduledNotificationAsync() {},
  };
  await clearInMemoryPdfBinariesForReloadSimulation();
  useNoteStore.setState({
    notes: [],
    activeBoardId: 'all',
    storageLoadError: null,
    storageSaveError: null,
    autoBackupEnabled: true,
  });
});

test('Round 4 #016-#018: empty selection replace is blocked, Turkish İ offset is exact, and case sensitivity matches', () => {
  // #016: empty selection with scope 'selection' must NOT modify content
  const noSelRes = applyScopedFindReplace({
    content: '계약 먼저, 계약 나중',
    findText: '계약',
    replaceText: '확정',
    scope: 'selection',
    selection: { start: 2, end: 2 },
  });
  assert.equal(noSelRes.replacedCount, 0);
  assert.equal(noSelRes.nextContent, '계약 먼저, 계약 나중');

  // Non-empty selection replaces ONLY inside selection
  const partialRes = applyScopedFindReplace({
    content: '계약 먼저, 계약 나중',
    findText: '계약',
    replaceText: '확정',
    scope: 'selection',
    selection: { start: 7, end: 9 },
  });
  assert.equal(partialRes.replacedCount, 1);
  assert.equal(partialRes.nextContent, '계약 먼저, 확정 나중');

  // #017: Turkish 'İ 계약' must become 'İ 확정' (never 'İ 계확정')
  const turkish = 'İ 계약';
  const turkishMatches = findMatchesWithOriginalIndices(turkish, '계약', false);
  assert.equal(turkishMatches.length, 1);
  assert.equal(turkish.slice(turkishMatches[0].start, turkishMatches[0].end), '계약');
  const turkishReplaced = applyScopedFindReplace({
    content: turkish,
    findText: '계약',
    replaceText: '확정',
    scope: 'all',
  });
  assert.equal(turkishReplaced.nextContent, 'İ 확정');

  // #018: case-insensitive default matches all 3; case-sensitive matches 1
  const mixed = 'TODO todo ToDo';
  assert.equal(findMatchesWithOriginalIndices(mixed, 'todo', false).length, 3);
  assert.equal(applyScopedFindReplace({ content: mixed, findText: 'todo', replaceText: 'DONE', scope: 'all' }).replacedCount, 3);
  assert.equal(applyScopedFindReplace({ content: mixed, findText: 'todo', replaceText: 'DONE', scope: 'all', caseSensitive: true }).replacedCount, 1);
});

test('Round 4 #050: arrangeCanvasNotes(visibleIds) keeps hidden filtered cards untouched', () => {
  const store = useNoteStore.getState();
  const yellowId = store.addNote({
    title: '노랑 카드',
    content: '',
    color: 'yellow',
    decoStyle: 'minimal',
    images: [],
    boardId: 'work',
    tags: [],
    canvasX: 200,
    canvasY: 300,
    rotation: 5,
  });
  const mintId = store.addNote({
    title: '민트 숨김 카드',
    content: '',
    color: 'mint',
    decoStyle: 'minimal',
    images: [],
    boardId: 'work',
    tags: [],
    canvasX: 620,
    canvasY: 140,
    rotation: -4,
  });

  useNoteStore.setState((s) => ({
    notes: s.notes.map((n) =>
      n.id === yellowId
        ? { ...n, canvasX: 200, canvasY: 300, rotation: 5 }
        : n.id === mintId
        ? { ...n, canvasX: 620, canvasY: 140, rotation: -4 }
        : n
    ),
  }));

  useNoteStore.getState().arrangeCanvasNotes([yellowId]);
  const afterYellow = useNoteStore.getState().notes.find((n) => n.id === yellowId);
  const afterMint = useNoteStore.getState().notes.find((n) => n.id === mintId);
  assert.equal(afterYellow.canvasX, 40);
  assert.equal(afterYellow.canvasY, 40);
  assert.equal(afterMint.canvasX, 620);
  assert.equal(afterMint.canvasY, 140);
  assert.equal(afterMint.rotation, -4);
});

test('Round 4 #106: concurrent auto-backup snapshot writes preserve both snapshots', async () => {
  const basePayload = {
    schemaVersion: 2,
    boards: [],
    widgets: [],
    canvasBoardStrokes: [],
    calendarStickers: {},
    lunarDisplayMode: 'key_days',
  };
  await Promise.all([
    saveAutoBackupSnapshotNow({ ...basePayload, notes: [{ id: 's1', title: '스냅샷 1', content: 'A', color: 'yellow', decoStyle: 'minimal', images: [], boardId: 'work', tags: [], isPinned: false, zIndex: 1, canvasX: 0, canvasY: 0, rotation: 0, createdAt: 1, updatedAt: 1 }] }, true),
    saveAutoBackupSnapshotNow({ ...basePayload, notes: [{ id: 's2', title: '스냅샷 2', content: 'B', color: 'mint', decoStyle: 'minimal', images: [], boardId: 'work', tags: [], isPinned: false, zIndex: 1, canvasX: 0, canvasY: 0, rotation: 0, createdAt: 2, updatedAt: 2 }] }, true),
  ]);
  const history = await getAutoBackupHistory();
  assert.equal(history.length, 2, 'Both concurrent auto-backup snapshots must be preserved');
});

test('Round 4 #107: retryPersistNotes after failed permanent delete prunes orphan PDF binary while keeping shared PDF', async () => {
  const bytes = makeSamplePdfBytes();
  await persistPdfBinary('doc_orphan_retry', bytes);
  await persistPdfBinary('doc_shared_retry', bytes);

  const store = useNoteStore.getState();
  const deleteId = store.addNote({
    title: '삭제 대상 PDF',
    content: '',
    color: 'paper',
    decoStyle: 'minimal',
    images: [],
    noteType: 'pdf',
    pdfName: 'del.pdf',
    pdfPages: [
      { id: 'd1', pageNumber: 1, title: 'D1', content: '', sourceDocId: 'doc_orphan_retry' },
      { id: 'd2', pageNumber: 2, title: 'D2', content: '', sourceDocId: 'doc_shared_retry' },
    ],
    boardId: 'work',
    tags: [],
    isDeleted: true,
  });
  store.addNote({
    title: '유지 PDF',
    content: '',
    color: 'paper',
    decoStyle: 'minimal',
    images: [],
    noteType: 'pdf',
    pdfName: 'keep.pdf',
    pdfPages: [{ id: 'k1', pageNumber: 1, title: 'K1', content: '', sourceDocId: 'doc_shared_retry' }],
    boardId: 'work',
    tags: [],
  });
  await new Promise((r) => setTimeout(r, 40));

  failNotesWrite = true;
  useNoteStore.getState().permanentDeleteNote(deleteId);
  await new Promise((r) => setTimeout(r, 60));

  // Before retry succeeds: orphan PDF MUST still exist
  await clearInMemoryPdfBinariesForReloadSimulation();
  assert.ok(await loadPdfBinary('doc_orphan_retry'));

  // Once retry succeeds: orphan PDF MUST be pruned, shared PDF MUST remain
  failNotesWrite = false;
  const retryOk = await useNoteStore.getState().retryPersistNotes();
  assert.equal(retryOk, true);
  await new Promise((r) => setTimeout(r, 40));
  await clearInMemoryPdfBinariesForReloadSimulation();
  assert.equal(await loadPdfBinary('doc_orphan_retry'), null);
  assert.ok(await loadPdfBinary('doc_shared_retry'));
});

test('Round 4 #131 & #133: next reminder label matches future occurrence and 450-day-old daily reminder schedules tomorrow', async () => {
  const parseDate = (rem) => {
    if (!rem?.date) return null;
    const [y, m, d] = rem.date.split('-').map(Number);
    const [hh, mm] = (rem.time || '09:00').split(':').map(Number);
    return new Date(y, m - 1, d, hh, mm, 0, 0);
  };

  // #131: past weekly reminder label must be in the future (NOT stale 2026-12-01)
  const trigger = formatNextReminderTrigger(
    { date: '2026-12-01', time: '10:00', repeat: 'weekly', isCompleted: false },
    parseDate
  );
  assert.ok(trigger.timestamp && trigger.timestamp > Date.now(), 'Next trigger must be in the future for repeating reminder');

  // #133: 450-day-old daily reminder must still schedule OS notification (no loop cap fallback)
  const old = new Date(Date.now() - 450 * 24 * 60 * 60 * 1000);
  const oldYmd = `${old.getFullYear()}-${String(old.getMonth() + 1).padStart(2, '0')}-${String(old.getDate()).padStart(2, '0')}`;
  const res = await syncNoteReminderScheduleWithStatus(
    {
      id: 'rem_old_450d',
      title: '오래된 매일 알림',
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
      reminder: { date: oldYmd, time: '09:00', repeat: 'daily', isCompleted: false },
    },
    parseDate
  );
  assert.equal(res.status, 'os_scheduled');
  assert.ok(res.nextTriggerAt && res.nextTriggerAt > Date.now());
});

test('Round 4 #039 & #102: splitHighlightSegments handles NFD Hangul/soft-hyphen and sanitizeExportFileName strips illegal chars', () => {
  // #039: decomposed Hangul + soft hyphen must still highlight the target word without shifting trailing text
  const nfdPrefix = '\u1100\u1161\u00AD'; // 가 + soft hyphen
  const segs = splitHighlightSegments(`${nfdPrefix}계약 완료`, '계약');
  const highlighted = segs.filter((s) => s.highlight).map((s) => s.text);
  assert.deepEqual(highlighted, ['계약']);
  assert.equal(segs.map((s) => s.text).join(''), `${nfdPrefix}계약 완료`);

  // #102: illegal characters, newlines, trailing dots, and .pdf duplication
  const safe = sanitizeExportFileName('2027/01:최종*보고서?\n..pdf');
  assert.equal(/[<>:"/\\|?*\x00-\x1F]/.test(safe), false);
  assert.ok(safe.endsWith('.pdf'));
  assert.equal(safe.endsWith('.pdf.pdf'), false);
});

test('Round 4 #110 & #061: corrupt auto-backup JSON is quarantined and non-WinAnsi OCR spans are counted', async () => {
  // #110: corrupt JSON in auto-backup history is preserved under quarantine key
  const brokenRaw = '{corrupt-json[';
  storage.set(STORAGE_KEY_AUTOBACKUPS, brokenRaw);
  await saveAutoBackupSnapshotNow(
    {
      schemaVersion: 2,
      notes: [
        {
          id: 'q1',
          title: '복구 테스트',
          content: 'ok',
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
        },
      ],
      boards: [],
      widgets: [],
      canvasBoardStrokes: [],
      calendarStickers: {},
      lunarDisplayMode: 'key_days',
    },
    true
  );
  const quarantined = storage.get(STORAGE_KEY_AUTOBACKUPS_CORRUPTED);
  assert.ok(quarantined && quarantined.includes(brokenRaw));
  const history = await getAutoBackupHistory();
  assert.equal(history.length, 1);

  // #061: countNonWinAnsiOcrSpans accurately distinguishes Korean/non-ASCII spans from ASCII spans
  assert.equal(
    countNonWinAnsiOcrSpans([
      {
        id: 'p1',
        pageNumber: 1,
        title: 'ASCII',
        content: 'Hello',
        textItems: [
          { text: 'Hello 123', x: 0, y: 0, width: 10, height: 10 },
          { text: 'Café', x: 0, y: 0, width: 10, height: 10 },
        ],
      },
    ]),
    0
  );
  assert.equal(
    countNonWinAnsiOcrSpans([
      {
        id: 'p2',
        pageNumber: 1,
        title: 'Mixed',
        content: '한글 English',
        textItems: [
          { text: '계약서', x: 0, y: 0, width: 10, height: 10 },
          { text: 'Contract 2027', x: 0, y: 0, width: 10, height: 10 },
          { text: 'Mixed 한글', x: 0, y: 0, width: 10, height: 10 },
        ],
      },
    ]),
    2
  );
});

test('Round 4 #061 full: Korean OCR searchable PDF embeds NanumGothic subset, skips redacted text, filters emoji, and extracts cleanly', async () => {
  const fontPath = path.join(projectRoot, 'assets/fonts/NanumGothic-Regular.ttf');
  const fontBytes = new Uint8Array(fs.readFileSync(fontPath));
  setKoreanPdfFontBytesLoader(async () => fontBytes);
  try {
    let reportedStatus = null;
    const pdfBytes = await buildExportedPdfBytes({
      title: '한영 OCR 테스트.pdf',
      totalPages: 1,
      pageWidth: 720,
      pageHeight: 1018,
      isPdfMode: true,
      isNightMode: false,
      defaultTemplate: 'blank',
      pageTemplates: {},
      pageRotations: {},
      pdfPages: [
        {
          id: 'ocr_p1',
          pageNumber: 1,
          title: '1쪽',
          content: '계약서 확정 2027 Mixed 한글 English 비밀번호 1234',
          ocrApplied: true,
          textItems: [
            { text: '계약서 확정 2027 · Mixed 한글 English', nx: 0.08, ny: 0.1, nw: 0.6, nh: 0.03 },
            { text: 'Contract ASCII Only', nx: 0.08, ny: 0.18, nw: 0.4, nh: 0.03 },
            { text: '이모지 😀 필터 테스트', nx: 0.08, ny: 0.26, nw: 0.4, nh: 0.03 },
            { text: '비밀번호 1234', nx: 0.08, ny: 0.5, nw: 0.3, nh: 0.04 },
          ],
        },
      ],
      strokes: [],
      textBoxes: [],
      stamps: [],
      redactions: [
        {
          id: 'red_1',
          pageIndex: 1,
          x: 0.05 * 720,
          y: 0.48 * 1018,
          width: 0.4 * 720,
          height: 0.08 * 1018,
          color: '#000000',
        },
      ],
      onOcrFontStatus: (s) => {
        reportedStatus = s;
      },
    });

    assert.ok(pdfBytes instanceof Uint8Array && pdfBytes.byteLength > 1000);
    assert.ok(pdfBytes.byteLength < 250 * 1024, `Subset PDF must stay compact, got ${pdfBytes.byteLength} bytes`);
    assert.ok(reportedStatus);
    assert.equal(reportedStatus.usedKoreanFont, true);
    assert.equal(reportedStatus.embeddedNonAsciiSpans, 2);
    assert.equal(reportedStatus.skippedNonAsciiSpans, 0);
    assert.ok(reportedStatus.droppedUnsupportedGlyphs >= 1, 'Emoji glyph must be counted as dropped');

    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const loadingTask = pdfjs.getDocument({ data: pdfBytes, verbosity: 0 });
    const parsed = await loadingTask.promise;
    const page1 = await parsed.getPage(1);
    const tc = await page1.getTextContent();
    const extracted = tc.items.map((it) => it.str).join(' ');
    await loadingTask.destroy();

    assert.ok(extracted.includes('계약서 확정 2027 · Mixed 한글 English'), `Extracted: ${extracted}`);
    assert.ok(extracted.includes('Contract ASCII Only'), `Extracted: ${extracted}`);
    assert.ok(extracted.includes('이모지') && extracted.includes('필터 테스트'), `Extracted: ${extracted}`);
    assert.equal(extracted.includes('비밀번호'), false, 'Redacted Korean text must NOT appear in exported PDF');
  } finally {
    setKoreanPdfFontBytesLoader(null);
  }
});
