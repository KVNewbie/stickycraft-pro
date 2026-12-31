/**
 * Regression & End-to-End Flow Verification Suite for Follow-up Code Audit & User Flows
 * Covers Sections 1, 2, and 3 in plain Node (`node --test`).
 */
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const vm = require('node:vm');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { PDFDocument, StandardFonts } = require('pdf-lib');

const projectRoot = path.resolve(__dirname, '..');

const storage = new Map();
const mockFsFiles = new Map();
let currentPlatformOS = 'web';
let mockWindowHeight = 683;
let mockWindowWidth = 360;
let mockExpoNotifications = null;
let mockClipboardImpl = null;

const adapter = {
  async getItem(key) {
    return storage.get(key) ?? null;
  },
  async setItem(key, value) {
    storage.set(key, String(value));
  },
  async removeItem(key) {
    storage.delete(key);
  },
  async multiGet(keys) {
    return keys.map((key) => [key, storage.get(key) ?? null]);
  },
  async multiRemove(keys) {
    keys.forEach((key) => storage.delete(key));
  },
  async multiSet(entries) {
    entries.forEach(([k, v]) => storage.set(k, String(v)));
  },
};

const mockFileSystem = {
  documentDirectory: 'file:///data/user/0/com.stickycraft.pro/files/',
  cacheDirectory: 'file:///data/user/0/com.stickycraft.pro/cache/',
  EncodingType: { Base64: 'base64', UTF8: 'utf8' },
  async writeAsStringAsync(uri, content) {
    mockFsFiles.set(uri, content);
  },
  async readAsStringAsync(uri) {
    if (!mockFsFiles.has(uri)) throw new Error('ENOENT');
    return mockFsFiles.get(uri);
  },
  async getInfoAsync(uri) {
    const exists = mockFsFiles.has(uri);
    return { exists, size: exists ? String(mockFsFiles.get(uri)).length : 0 };
  },
  async copyAsync({ from, to }) {
    const data = mockFsFiles.get(from) ?? 'recorded-binary';
    mockFsFiles.set(to, data);
  },
  async deleteAsync(uri) {
    mockFsFiles.delete(uri);
  },
};

function createHostComponent(tagName) {
  return function HostComp(props) {
    const {
      children,
      style,
      testID,
      accessibilityLabel,
      accessibilityRole,
      accessibilityHint,
      visible,
      value,
      ...rest
    } = props || {};
    if (tagName === 'Modal' && visible === false) return null;
    const flatStyle = Array.isArray(style)
      ? Object.assign({}, ...style.filter(Boolean))
      : style || undefined;
    return React.createElement(
      tagName.toLowerCase(),
      {
        'data-testid': testID,
        'aria-label': accessibilityLabel,
        'data-hint': accessibilityHint,
        role: accessibilityRole,
        value,
        'data-style': flatStyle ? JSON.stringify(flatStyle) : undefined,
        ...(rest.disabled ? { disabled: true } : {}),
      },
      children
    );
  };
}

const mockReactNative = {
  Platform: {
    get OS() {
      return currentPlatformOS;
    },
    select(obj) {
      return obj[currentPlatformOS] ?? obj.default;
    },
  },
  StyleSheet: {
    create: (styles) => styles,
    flatten: (s) => (Array.isArray(s) ? Object.assign({}, ...s.filter(Boolean)) : s || {}),
    absoluteFillObject: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
  },
  Dimensions: {
    get: () => ({ width: mockWindowWidth, height: mockWindowHeight }),
  },
  useWindowDimensions: () => ({ width: mockWindowWidth, height: mockWindowHeight, fontScale: 1 }),
  AppState: { addEventListener: () => ({ remove: () => {} }) },
  PanResponder: { create: (cfg) => ({ panHandlers: cfg || {} }) },
  View: createHostComponent('View'),
  Text: createHostComponent('Text'),
  Image: Object.assign(createHostComponent('Image'), {
    getSize: (_uri, ok) => {
      if (typeof ok === 'function') ok(520, 360);
    },
  }),
  KeyboardAvoidingView: createHostComponent('KeyboardAvoidingView'),
  TouchableOpacity: createHostComponent('TouchableOpacity'),
  ScrollView: createHostComponent('ScrollView'),
  FlatList: function HostFlatList(props) {
    const {
      data,
      renderItem,
      ListEmptyComponent,
      ListHeaderComponent,
      ListFooterComponent,
      ...rest
    } = props || {};
    const items =
      Array.isArray(data) && data.length > 0 && typeof renderItem === 'function'
        ? data.map((item, idx) => renderItem({ item, index: idx }))
        : [ListEmptyComponent || null];
    return React.createElement(
      'flatlist',
      rest,
      ListHeaderComponent || null,
      ...items,
      ListFooterComponent || null
    );
  },
  Modal: createHostComponent('Modal'),
  TextInput: createHostComponent('TextInput'),
  ActivityIndicator: createHostComponent('ActivityIndicator'),
  Animated: {
    View: createHostComponent('AnimatedView'),
    Text: createHostComponent('AnimatedText'),
    Value: class MockAnimatedValue {
      constructor(v) {
        this.v = v;
      }
      setValue(v) {
        this.v = v;
      }
    },
    loop: () => ({ start() {}, stop() {} }),
    sequence: () => ({}),
    timing: () => ({}),
  },
  Alert: { alert: () => {} },
};

const IconProxy = new Proxy(
  function Icon(props) {
    return React.createElement('span', { 'data-icon': props?.name || 'icon' });
  },
  {
    get(target, prop) {
      if (prop === '__esModule') return true;
      if (prop === 'glyphMap') return {};
      if (typeof prop === 'symbol' || prop in Function.prototype || prop in target) {
        return target[prop];
      }
      if (
        [
          'contextTypes',
          'childContextTypes',
          'propTypes',
          'defaultProps',
          'getDerivedStateFromProps',
          'displayName',
          '$$typeof',
        ].includes(String(prop))
      ) {
        return undefined;
      }
      return target;
    },
  }
);

const originalLoad = Module._load;
Module._load = function (id, ...args) {
  if (id === '@react-native-async-storage/async-storage') return { default: adapter, ...adapter };
  if (id === 'react-native') return mockReactNative;
  if (id === 'react-native-safe-area-context') {
    return {
      SafeAreaView: createHostComponent('SafeAreaView'),
      SafeAreaProvider: createHostComponent('SafeAreaProvider'),
    };
  }
  if (id === 'react-native-svg') return IconProxy;
  if (id === 'expo-file-system/legacy') return mockFileSystem;
  if (id === 'expo-notifications') {
    if (!mockExpoNotifications) throw new Error('expo-notifications unavailable');
    return mockExpoNotifications;
  }
  if (id === 'expo-clipboard') return mockClipboardImpl || {};
  if (id === '@expo/vector-icons') return { Ionicons: IconProxy };
  if (id === 'lucide-react-native') return IconProxy;
  if (['expo-sharing', 'expo-document-picker', 'expo-haptics', 'expo-av'].includes(id)) {
    return {};
  }
  return originalLoad.call(this, id, ...args);
};

function compileTs(mod, filename) {
  const isTsx = filename.endsWith('.tsx');
  const transpiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    fileName: filename,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
      jsx: isTsx ? ts.JsxEmit.React : ts.JsxEmit.None,
    },
  });
  return mod._compile(transpiled.outputText, filename);
}
require.extensions['.ts'] = compileTs;
require.extensions['.tsx'] = compileTs;

const { useNoteStore } = require('../src/store/useNoteStore.ts');
const {
  computeRepeatingDatesForPreSchedule,
  syncNoteReminderScheduleWithStatus,
  cancelNoteReminderNotification,
  resyncAllNoteReminders,
  STORAGE_KEY_REMINDER_NOTIF_IDS,
  MONTHLY_PRE_SCHEDULE_COUNT,
  FUTURE_DAILY_PRE_SCHEDULE_COUNT,
  FUTURE_WEEKLY_PRE_SCHEDULE_COUNT,
} = require('../src/utils/reminderNotifications.ts');
const {
  listBackupNoteRestoreCandidates,
  compareBackupPayloads,
} = require('../src/utils/backupDiff.ts');
const { sanitizeNotesForBackup } = require('../src/utils/autoBackup.ts');
const {
  getPdfPlatformCapabilities,
  renderRealPdfFile,
  buildExportedPdfBytes,
  registerPdfBinary,
  clearInMemoryPdfBinariesForReloadSimulation,
  loadPdfBinary,
  __testExtractPageTextAndSpans,
} = require('../src/utils/pdfEngine.ts');
const { getOcrPlatformSupportStatus } = require('../src/utils/pdfOcrEngine.ts');
const {
  checkImageClipboardPermission,
  isImageClipboardPlatformSupported,
} = require('../src/utils/imageClipboard.ts');
const { resolvePdfSourceLink } = require('../src/utils/pdfSourceLink.ts');
const { buildUnifiedSearchMatches } = require('../src/utils/unifiedSearch.ts');
const {
  classifyMicrophoneError,
  createCrossPlatformAudioPlayer,
  isValidPlayableAudioUri,
} = require('../src/utils/audioRecorder.ts');
const { AlarmAlertModal } = require('../src/components/AlarmAlertModal.tsx');
const { StatusBarPinBanner } = require('../src/components/StatusBarPinBanner.tsx');
const { PinLockModal } = require('../src/components/PinLockModal.tsx');
const { WidgetStudioModal } = require('../src/components/WidgetStudioModal.tsx');
const { PdfOpenLauncherView } = require('../src/components/PdfAcrobatStudioPanel.tsx');
const { ResizableNoteImageCard } = require('../src/components/ResizableNoteImageCard.tsx');
const { createDefaultPenPreferences } = require('../src/utils/penToolPrefs.ts');
const { RadialPenQuickMenu } = require('../src/components/RadialPenQuickMenu.tsx');
const { CanvasView } = require('../src/components/CanvasView.tsx');
const { DocumentWorkspaceModal } = require('../src/components/DocumentWorkspaceModal.tsx');

const NOTES_STORAGE_KEY = '@stickycraft_notes_v1';

function loadIsolatedNotePersistence({
  adapter: customAdapter = adapter,
  platformOS = 'web',
  navigatorObj,
  localStorageMap,
  timeoutMs,
}) {
  const filePath = path.join(projectRoot, 'src/utils/notePersistence.ts');
  const code = ts.transpileModule(fs.readFileSync(filePath, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
    fileName: filePath,
  }).outputText;

  const mod = { exports: {} };
  const localRequire = (id) => {
    if (id === '@react-native-async-storage/async-storage') return customAdapter;
    if (id === 'react-native') return { Platform: { OS: platformOS } };
    throw new Error(`Unexpected import: ${id}`);
  };
  const lsObj = localStorageMap
    ? {
        getItem: (k) => (localStorageMap.has(k) ? localStorageMap.get(k) : null),
        setItem: (k, v) => localStorageMap.set(k, String(v)),
        removeItem: (k) => localStorageMap.delete(k),
      }
    : undefined;

  const sandbox = {
    module: mod,
    exports: mod.exports,
    require: localRequire,
    Platform: { OS: platformOS },
    navigator: navigatorObj,
    window: lsObj ? { localStorage: lsObj } : undefined,
    globalThis: { __STICKYCRAFT_FALLBACK_LOCK_TIMEOUT_MS__: timeoutMs },
    console,
    Date,
    Math,
    JSON,
    Set,
    Map,
    Array,
    Object,
    Promise,
    Error,
    setTimeout,
    clearTimeout,
  };
  vm.runInNewContext(`(function(exports, require, module) {\n${code}\n})`, sandbox)(
    mod.exports,
    localRequire,
    mod
  );
  return mod.exports;
}

function makeNote(overrides = {}) {
  const now = Date.now();
  return {
    id: `note_${Math.random().toString(36).slice(2, 9)}`,
    noteType: 'text',
    title: '일반 메모',
    content: '일반 본문',
    color: 'yellow',
    decoStyle: 'minimal',
    boardId: 'all',
    isPinned: false,
    isDeleted: false,
    isArchived: false,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function renderHtml(Component, props = {}) {
  const states = [];
  const refs = [];
  const callbacks = [];
  const memos = [];
  const effects = [];
  let hookIdx = 0;

  const collectText = (node) => {
    if (node == null || typeof node === 'boolean') return '';
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(collectText).join('');
    if (typeof node === 'object') {
      if (node.children !== undefined) return collectText(node.children);
      if (node.props) return collectText(node.props.children);
    }
    return '';
  };

  const expandTree = (node) => {
    if (node == null || typeof node === 'boolean') return null;
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(expandTree);
    if (typeof node === 'object' && node.type) {
      if (typeof node.type === 'function') {
        return expandTree(node.type(node.props || {}));
      }
      const children =
        node.props?.children !== undefined ? expandTree(node.props.children) : undefined;
      return {
        type: String(node.type),
        props: { ...node.props, children: undefined },
        children,
      };
    }
    return node;
  };

  const dispatcher = {
    useState(init) {
      const i = hookIdx++;
      if (!(i in states)) states[i] = typeof init === 'function' ? init() : init;
      return [states[i], (next) => { states[i] = typeof next === 'function' ? next(states[i]) : next; }];
    },
    useRef(init) {
      const i = hookIdx++;
      if (!(i in refs)) refs[i] = { current: init };
      return refs[i];
    },
    useCallback(fn, deps) {
      const i = hookIdx++;
      callbacks[i] = { fn, deps };
      return fn;
    },
    useMemo(fn, deps) {
      const i = hookIdx++;
      memos[i] = { val: fn(), deps };
      return memos[i].val;
    },
    useEffect(fn, deps) {
      effects.push({ fn, deps });
    },
    useLayoutEffect(fn, deps) {
      effects.push({ fn, deps });
    },
    useContext(ctx) {
      return ctx._currentValue;
    },
    useDebugValue() {},
    useSyncExternalStore(_sub, getSnapshot) {
      return getSnapshot();
    },
  };

  const secret =
    React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE ||
    React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
  const prevDispatcher = secret.H;
  secret.H = dispatcher;
  hookIdx = 0;
  let expanded = null;
  try {
    const rawTree = Component(props || {});
    expanded = expandTree(rawTree);
  } finally {
    secret.H = prevDispatcher;
  }
  return `${collectText(expanded)}\n${JSON.stringify(expanded)}`;
}

beforeEach(() => {
  storage.clear();
  mockFsFiles.clear();
  currentPlatformOS = 'web';
  mockWindowHeight = 683;
  mockWindowWidth = 360;
  mockExpoNotifications = null;
  mockClipboardImpl = null;
  delete globalThis.__STICKYCRAFT_NATIVE_WIDGET_ENABLED__;
  useNoteStore.setState({
    notes: [],
    boards: [{ id: 'all', name: '전체 보드', createdAt: 1, icon: '📌' }],
    activeBoardId: 'all',
    widgets: [],
    flashcards: [],
    studyPacks: [],
    canvasNoteLinks: [],
    activeAlarmNote: null,
    isLockModalOpen: false,
    lockTargetNote: null,
    masterPin: null,
    isWidgetModalOpen: false,
    widgetTargetNote: null,
    filters: {
      searchQuery: '',
      selectedTag: null,
      selectedColor: null,
      onlyPinned: false,
      onlyWithImage: false,
      onlyWithChecklist: false,
    },
  });
});

test('P0: web fallback localStorage lock rejects on timeout without overwriting disk, serializes same-tab writes, and blocks delete resurrection', async () => {
  const sharedMem = new Map();
  const sharedAdapter = {
    async getItem(k) {
      return sharedMem.get(k) ?? null;
    },
    async setItem(k, v) {
      sharedMem.set(k, String(v));
    },
    async removeItem(k) {
      sharedMem.delete(k);
    },
    async multiGet(ks) {
      return ks.map((k) => [k, sharedMem.get(k) ?? null]);
    },
    async multiSet(entries) {
      entries.forEach(([k, v]) => sharedMem.set(k, String(v)));
    },
    async multiRemove(ks) {
      ks.forEach((k) => sharedMem.delete(k));
    },
  };
  const lsMap = new Map();

  const tabA = loadIsolatedNotePersistence({
    adapter: sharedAdapter,
    platformOS: 'web',
    navigatorObj: undefined,
    localStorageMap: lsMap,
    timeoutMs: 80,
  });
  const tabB = loadIsolatedNotePersistence({
    adapter: sharedAdapter,
    platformOS: 'web',
    navigatorObj: undefined,
    localStorageMap: lsMap,
    timeoutMs: 80,
  });

  const keepNote = makeNote({
    id: 'keep_1',
    title: '원본 유지',
    content: '디스크 데이터',
    updatedAt: 1000,
  });
  const targetNote = makeNote({
    id: 'del_1',
    title: '삭제될 메모',
    content: '탭 A/B 경합',
    updatedAt: 1000,
  });
  await tabA.persistNotes([keepNote, targetNote], { replaceAll: true });

  // 1) Foreign tab holds active lock -> Tab A MUST reject with CROSS_TAB_LOCK_TIMEOUT & preserve disk
  lsMap.set(
    '@stickycraft_notes_write_lock_v1',
    JSON.stringify({
      owner: 'foreign_tab',
      token: 'tok_locked',
      expiresAt: Date.now() + 15000,
    })
  );
  await assert.rejects(
    tabA.persistNotes([makeNote({ id: 'keep_1', content: '잠금 무시 덮어쓰기' })], {
      changedIds: ['keep_1'],
    }),
    /CROSS_TAB_LOCK_TIMEOUT/
  );
  const loadedAfterBlocked = JSON.parse(await sharedAdapter.getItem(NOTES_STORAGE_KEY));
  assert.equal(loadedAfterBlocked.find((n) => n.id === 'keep_1')?.content, '디스크 데이터');

  // Clear foreign lock & verify overlapping same-tab writes serialize via queue
  lsMap.delete('@stickycraft_notes_write_lock_v1');
  await Promise.all([
    tabA.persistNotes(
      [{ ...keepNote, content: '동일탭 1차', updatedAt: 2000 }, targetNote],
      { changedIds: ['keep_1'] }
    ),
    tabA.persistNotes(
      [{ ...keepNote, content: '동일탭 2차 최신', updatedAt: 3000 }, targetNote],
      { changedIds: ['keep_1'] }
    ),
  ]);
  const afterSameTab = JSON.parse(await sharedAdapter.getItem(NOTES_STORAGE_KEY));
  assert.equal(afterSameTab.find((n) => n.id === 'keep_1')?.content, '동일탭 2차 최신');
  assert.equal(lsMap.has('@stickycraft_notes_write_lock_v1'), false);

  // 2) Cross-tab concurrency: Tab B deletes del_1 & adds b_new, while Tab A saves stale list with del_1
  const noteB = makeNote({
    id: 'b_new',
    title: '탭 B 새 메모',
    content: '유지돼야 함',
    updatedAt: 4000,
  });
  await tabB.persistNotes(
    [{ ...keepNote, content: '동일탭 2차 최신', updatedAt: 3000 }, noteB],
    { changedIds: ['b_new'], removedIds: ['del_1'] }
  );

  const staleFromTabA = [
    { ...keepNote, content: '탭 A 수정본', updatedAt: 5000 },
    targetNote,
  ];
  await tabA.persistNotes(staleFromTabA, { changedIds: ['keep_1'] });

  const finalNotes = JSON.parse(await sharedAdapter.getItem(NOTES_STORAGE_KEY));
  assert.equal(finalNotes.some((n) => n.id === 'del_1'), false, 'Deleted note must never resurrect');
  assert.equal(finalNotes.find((n) => n.id === 'keep_1')?.content, '탭 A 수정본');
  assert.equal(finalNotes.find((n) => n.id === 'b_new')?.content, '유지돼야 함');
});

test('P1: repeating reminders pre-schedule 2nd+ monthly (clamped months) and future-start daily/weekly OS notifications & cancel all IDs', async () => {
  currentPlatformOS = 'android';
  const scheduledCalls = [];
  const cancelledIds = [];
  let seq = 0;

  mockExpoNotifications = {
    AndroidImportance: { HIGH: 4 },
    SchedulableTriggerInputTypes: { DATE: 'date', DAILY: 'daily', WEEKLY: 'weekly' },
    setNotificationHandler: () => {},
    setNotificationChannelAsync: async () => {},
    getPermissionsAsync: async () => ({ granted: true, status: 'granted' }),
    scheduleNotificationAsync: async (req) => {
      const id = `notif_${++seq}`;
      scheduledCalls.push({ id, req });
      return id;
    },
    cancelScheduledNotificationAsync: async (id) => {
      cancelledIds.push(id);
    },
  };

  // Pure helper check: Jan 31 monthly repeat clamps short months (Feb 28, Apr 30, Jun 30)
  const jan31 = new Date(2027, 0, 31, 9, 0, 0);
  const monthlyDates = computeRepeatingDatesForPreSchedule(
    { date: '2027-01-31', time: '09:00', repeat: 'monthly', repeatDay: 31, isCompleted: false },
    jan31,
    MONTHLY_PRE_SCHEDULE_COUNT
  );
  assert.equal(monthlyDates.length, 6);
  assert.deepEqual(
    monthlyDates.map(
      (d) =>
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
          d.getDate()
        ).padStart(2, '0')}`
    ),
    ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31', '2027-06-30']
  );

  // Schedule monthly reminder in future
  const monthlyNote = makeNote({
    id: 'rem_month_1',
    title: '월간 리포트',
    reminder: { date: '2028-01-31', time: '09:30', repeat: 'monthly', repeatDay: 31, isCompleted: false },
  });
  const monthRes = await syncNoteReminderScheduleWithStatus(
    monthlyNote,
    () => new Date(2028, 0, 31, 9, 30, 0)
  );
  assert.equal(monthRes.status, 'os_scheduled');
  assert.equal(monthRes.scheduledCount, MONTHLY_PRE_SCHEDULE_COUNT);
  assert.ok(monthRes.repeatCoverageMessage?.includes('2회차'));

  const storedMap = JSON.parse(storage.get(STORAGE_KEY_REMINDER_NOTIF_IDS));
  assert.equal(storedMap['rem_month_1'].length, MONTHLY_PRE_SCHEDULE_COUNT);

  // Cancel must cancel all 6 scheduled IDs
  await cancelNoteReminderNotification('rem_month_1');
  assert.equal(cancelledIds.length, MONTHLY_PRE_SCHEDULE_COUNT);

  // Future-started daily (>24h) pre-schedules 7 dates
  scheduledCalls.length = 0;
  const dailyFutureNote = makeNote({
    id: 'rem_daily_future',
    title: '미래 매일',
    reminder: { date: '2028-02-10', time: '08:00', repeat: 'daily', isCompleted: false },
  });
  const dailyRes = await syncNoteReminderScheduleWithStatus(
    dailyFutureNote,
    () => new Date(Date.now() + 72 * 3600_000)
  );
  assert.equal(dailyRes.scheduledCount, FUTURE_DAILY_PRE_SCHEDULE_COUNT);

  // Future-started weekly (>7d) pre-schedules 6 dates
  scheduledCalls.length = 0;
  const weeklyFutureNote = makeNote({
    id: 'rem_weekly_future',
    title: '미래 매주',
    reminder: { date: '2028-02-20', time: '08:00', repeat: 'weekly', isCompleted: false },
  });
  const weeklyRes = await syncNoteReminderScheduleWithStatus(
    weeklyFutureNote,
    () => new Date(Date.now() + 14 * 86400_000)
  );
  assert.equal(weeklyRes.scheduledCount, FUTURE_WEEKLY_PRE_SCHEDULE_COUNT);

  // resyncAllNoteReminders masks copy for source-PDF-locked excerpt
  scheduledCalls.length = 0;
  const lockedPdf = makeNote({
    id: 'pdf_secret_1',
    noteType: 'pdf',
    title: '기밀pdf',
    pdfDocUid: 'uid_secret_1',
    isLocked: true,
    lockPin: '1234',
  });
  const linkedExcerpt = makeNote({
    id: 'excerpt_secret_rem',
    title: '절대노출금지제목',
    content: '절대노출금지본문',
    pdfSourceLinks: [
      {
        id: 'lnk_rem_1',
        sourceNoteId: 'pdf_secret_1',
        sourceDocUid: 'uid_secret_1',
        sourcePdfName: '기밀pdf',
        sourcePage: 1,
        createdAt: 1,
      },
    ],
    isLocked: false,
    reminder: { date: '2028-03-01', time: '10:00', repeat: 'none', isCompleted: false },
  });
  await resyncAllNoteReminders([lockedPdf, linkedExcerpt], () => new Date(Date.now() + 3600_000));
  assert.equal(scheduledCalls.length, 1);
  assert.equal(scheduledCalls[0].req.content.title.includes('절대노출금지제목'), false);
  assert.equal(scheduledCalls[0].req.content.body.includes('절대노출금지본문'), false);
});

test('P1: locked notes and locked-PDF excerpts mask titles & bodies consistently across Alarm, Banner, PinLock, BackupDiff, CrossBoardLinks, and sanitizeNotesForBackup', () => {
  const lockedPdf = makeNote({
    id: 'lock_pdf_src',
    noteType: 'pdf',
    title: '기밀계약.pdf',
    pdfName: '기밀계약.pdf',
    pdfDocUid: 'uid_lock_src',
    isLocked: true,
    lockPin: '9999',
  });
  const secretExcerpt = makeNote({
    id: 'excerpt_pin_leak',
    title: '비밀계약조항',
    content: '계약금 50억 비공개',
    boardId: 'board_work',
    linkedPdfId: 'lock_pdf_src',
    pdfSourceLinks: [
      {
        id: 'lnk_lock_pdf',
        sourceNoteId: 'lock_pdf_src',
        sourceDocUid: 'uid_lock_src',
        sourcePdfName: '기밀계약.pdf',
        sourcePage: 1,
        createdAt: 1,
      },
    ],
    isLocked: false,
    reminder: {
      date: '2027-06-01',
      time: '09:00',
      repeat: 'none',
      pinToStatusBar: true,
      isCompleted: false,
    },
  });

  useNoteStore.setState({
    notes: [lockedPdf, secretExcerpt],
    boards: [
      { id: 'all', name: '전체 보드', createdAt: 1, icon: '📌' },
      { id: 'board_work', name: '업무', createdAt: 2, icon: '💼' },
    ],
    canvasNoteLinks: [
      { id: 'lnk1', fromNoteId: 'excerpt_pin_leak', toNoteId: 'lock_pdf_src', createdAt: 1 },
    ],
    activeAlarmNote: secretExcerpt,
    isLockModalOpen: true,
    lockTargetNote: secretExcerpt,
    masterPin: '9999',
  });

  const alarmHtml = renderHtml(AlarmAlertModal, {
    note: secretExcerpt,
    onDismiss: () => {},
    onSnooze: () => {},
    onOpenNote: () => {},
  });
  assert.equal(alarmHtml.includes('비밀계약조항'), false);
  assert.equal(alarmHtml.includes('계약금 50억'), false);
  assert.equal(alarmHtml.includes('잠긴 PDF에서 발췌된 메모'), true);

  const bannerHtml = renderHtml(StatusBarPinBanner);
  assert.equal(bannerHtml.includes('비밀계약조항'), false);
  assert.equal(bannerHtml.includes('잠긴 PDF에서 발췌된 메모'), true);

  const pinHtml = renderHtml(PinLockModal);
  assert.equal(pinHtml.includes('비밀계약조항'), false);
  assert.equal(pinHtml.includes('일반 앱 저장소'), true);
  assert.equal(pinHtml.includes('별도 암호화하지는 않습니다'), true);

  // Backup diff & restore candidate masking
  const payload = JSON.stringify({
    version: 2,
    exportedAt: Date.now(),
    notes: sanitizeNotesForBackup([lockedPdf, secretExcerpt]),
    boards: [],
  });
  const sanitized = sanitizeNotesForBackup([lockedPdf, secretExcerpt]);
  assert.equal(sanitized[0].lockPin, undefined, 'Exported backup strips plaintext lockPin');
  assert.equal(sanitized[0].isLocked, true);

  const restoreList = listBackupNoteRestoreCandidates(payload, [], []);
  assert.equal(restoreList.ok, true);
  const restoreTitles = restoreList.candidates.map((c) => c.title).join(' | ');
  assert.equal(restoreTitles.includes('비밀계약조항'), false);
  assert.equal(restoreTitles.includes('기밀계약'), false);

  const diffReport = compareBackupPayloads(payload, []);
  assert.equal(diffReport.ok, true);
  const diffTitles = diffReport.removed.map((r) => r.title).join(' | ');
  assert.equal(diffTitles.includes('비밀계약조항'), false);
  assert.equal(diffTitles.includes('기밀계약'), false);

  // Cross-board link preview masking
  useNoteStore.setState({
    notes: [
      { ...lockedPdf, boardId: 'all' },
      { ...secretExcerpt, boardId: 'board_work' },
    ],
  });
  const scopePreview = useNoteStore
    .getState()
    .inspectBackupExportScope({ boardIds: ['board_work'] });
  assert.equal(scopePreview.crossBoardLinks.length, 1);
  assert.equal(scopePreview.crossBoardLinks[0].fromTitle.includes('비밀계약조항'), false);
  assert.equal(scopePreview.crossBoardLinks[0].toTitle.includes('기밀계약'), false);
});

test('P1 & P2: mobile PDF/OCR/clipboard capabilities surface before action, narrow mobile image card controls exist, and WidgetStudioModal gates unsupported OS guides', async () => {
  currentPlatformOS = 'android';
  mockWindowWidth = 360;
  mockWindowHeight = 683;

  const pdfCap = getPdfPlatformCapabilities();
  assert.equal(pdfCap.supportsOriginalPageRaster, false);
  assert.equal(pdfCap.supportsImagesToPdf, false);
  assert.equal(pdfCap.supportsEmbeddedTextAndAspectFallback, true);
  assert.equal(getOcrPlatformSupportStatus().supported, false);
  assert.equal(isImageClipboardPlatformSupported(), false);
  const clipAsync = await checkImageClipboardPermission();
  assert.equal(clipAsync.supported, false);
  assert.equal(clipAsync.state, 'unsupported');

  const launcherHtml = renderHtml(PdfOpenLauncherView, {
    existingPdfNotes: [],
    onOpenUploadedPdf: () => {},
    onCreateBlankPdf: () => {},
    onSelectExistingNote: () => {},
    onCancel: () => {},
  });
  assert.equal(launcherHtml.includes('현재 기기(android) PDF · OCR 지원 범위'), true);
  assert.equal(launcherHtml.includes('웹 브라우저 전용'), true);

  const imageCardHtml = renderHtml(ResizableNoteImageCard, {
    image: {
      id: 'img1',
      uri: 'data:image/png;base64,iVBORw0KGgo=',
      width: 240,
      height: 160,
      align: 'left',
    },
    isEditMode: true,
    isSelected: true,
    canMoveUp: true,
    canMoveDown: true,
    onSelect: () => {},
    onUpdate: () => {},
    onRemove: () => {},
    onMoveUp: () => {},
    onMoveDown: () => {},
    onCopyImage: () => {},
  });
  assert.equal(imageCardHtml.includes('img-move-up-btn'), true);
  assert.equal(imageCardHtml.includes('img-move-down-btn'), true);
  assert.equal(imageCardHtml.includes('img-handle-right'), true);
  assert.equal(imageCardHtml.includes('img-handle-bottom'), true);
  assert.equal(imageCardHtml.includes('img-crop-btn'), true);
  assert.equal(imageCardHtml.includes('img-pin-mode-btn'), true);
  assert.equal(imageCardHtml.includes('복사(웹전용)'), true);
  assert.equal(imageCardHtml.includes('OCR(웹전용)'), true);
  assert.equal(imageCardHtml.includes('위치 이동'), true);

  // WidgetStudioModal without native AppWidget/WidgetKit flag must show fallback, NOT fake OS add guide
  const widgetTarget = makeNote({ id: 'w_note', title: '위젯대상' });
  useNoteStore.setState({
    notes: [widgetTarget],
    isWidgetModalOpen: true,
    widgetTargetNote: widgetTarget,
  });
  const androidWidgetHtml = renderHtml(WidgetStudioModal);
  assert.equal(androidWidgetHtml.includes('위젯 미리보기 전용'), true);
  assert.equal(androidWidgetHtml.includes('Android AppWidget / iOS WidgetKit'), true);
  assert.equal(androidWidgetHtml.includes('홈 화면 빈 공간 길게 누르기'), false);
});

test('Flow E2E: device migration restores PDF binary + audio + image + excerpt links offline and aborting restore preserves existing workspace', async () => {
  const doc = await PDFDocument.create();
  for (let i = 1; i <= 8; i++) {
    const p = doc.addPage([400, 560]);
    p.drawText(`Migration Page ${i}`, { x: 40, y: 480, size: 16 });
  }
  const pdfBytes = await doc.save();
  const rendered = await renderRealPdfFile({ name: 'guide_8p.pdf', bytes: pdfBytes });
  registerPdfBinary(rendered.sourceDocId, pdfBytes);

  const srcPdfNote = makeNote({
    id: 'mig_pdf',
    noteType: 'pdf',
    title: 'guide_8p.pdf',
    pdfName: 'guide_8p.pdf',
    pdfDocUid: rendered.sourceDocId,
    pdfPages: rendered.pages,
    boardId: 'board_study',
  });
  const excerptNote = makeNote({
    id: 'mig_excerpt',
    title: '7쪽 발췌 노트',
    content: 'Page 7 핵심 요약',
    boardId: 'board_study',
    images: [{ id: 'mig_img', uri: 'data:image/png;base64,AAAA', width: 200, height: 120 }],
    audioNotes: [{ id: 'mig_aud', uri: 'file:///audio/rec1.m4a', durationSec: 12, createdAt: 100 }],
    pdfSourceLinks: [
      {
        id: 'lnk_p7',
        sourceNoteId: 'mig_pdf',
        sourceDocUid: rendered.sourceDocId,
        sourcePdfName: 'guide_8p.pdf',
        sourcePage: 7,
        createdAt: 100,
      },
    ],
  });

  useNoteStore.setState({
    notes: [srcPdfNote, excerptNote],
    boards: [
      { id: 'all', name: '전체 보드', createdAt: 1, icon: '📌' },
      { id: 'board_study', name: '학습', createdAt: 2, icon: '📚' },
    ],
  });
  const exportedJson = await useNoteStore.getState().exportCompleteProjectBackup({
    includeAllPdfBinaries: true,
  });

  // Switch to clean new device storage with an existing local note; aborting restore keeps it intact
  await clearInMemoryPdfBinariesForReloadSimulation();
  storage.clear();
  const localExisting = makeNote({
    id: 'existing_dev2',
    title: '새 기기 기존 메모',
    content: '보존 필수',
  });
  useNoteStore.setState({ notes: [localExisting] });
  const impact = listBackupNoteRestoreCandidates(
    exportedJson,
    useNoteStore.getState().notes,
    useNoteStore.getState().boards
  );
  assert.equal(impact.ok, true);
  assert.equal(useNoteStore.getState().notes.some((n) => n.id === 'existing_dev2'), true);

  // Restore cleanly into empty device store
  useNoteStore.setState({ notes: [] });
  const restoredOk = await useNoteStore.getState().importAllData(exportedJson, {
    overwriteConflicts: true,
  });
  assert.equal(restoredOk, true);

  const restoredBinary = await loadPdfBinary(rendered.sourceDocId);
  assert.ok(
    restoredBinary && restoredBinary.byteLength > 100,
    'Embedded PDF binary must survive restore into empty storage'
  );

  const restoredExcerpt = useNoteStore.getState().notes.find((n) => n.id === 'mig_excerpt');
  assert.equal(restoredExcerpt.images[0].uri, 'data:image/png;base64,AAAA');
  assert.equal(restoredExcerpt.audioNotes[0].uri, 'file:///audio/rec1.m4a');
  const resolved = resolvePdfSourceLink(
    useNoteStore.getState().notes,
    restoredExcerpt.pdfSourceLinks[0]
  );
  assert.equal(resolved.status, 'linked');
  assert.equal(resolved.pageNumber, 7);

  // Deleted source guard check: permanently remove PDF note -> excerpt link transitions cleanly
  useNoteStore.setState({
    notes: useNoteStore.getState().notes.filter((n) => n.id !== 'mig_pdf'),
  });
  const missingLink = resolvePdfSourceLink(
    useNoteStore.getState().notes,
    restoredExcerpt.pdfSourceLinks[0]
  );
  assert.equal(missingLink.status, 'missing');
});

test('Flow E2E: PDF permanent redaction removes redacted text from re-opened PDF while keeping unredacted text, unlike vector whiteout', async () => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([720, 1018]);
  page.drawText('PUBLIC_LINE_KEEP_991', { x: 80, y: 860, size: 18, font });
  page.drawText('SECRET_REDACT_ZERO_777', { x: 80, y: 400, size: 18, font });
  const srcBytes = await doc.save();

  const pdfjs = await import('../node_modules/pdfjs-dist/legacy/build/pdf.mjs');
  const srcPdfDoc = await pdfjs.getDocument({ data: new Uint8Array(srcBytes), verbosity: 0 }).promise;
  const p1 = await srcPdfDoc.getPage(1);
  const vp1 = p1.getViewport({ scale: 1.0 });
  const extracted1 = await __testExtractPageTextAndSpans(p1, vp1.width, vp1.height, vp1.transform);

  const sourceDocId = 'doc_redaction_e2e_1';
  registerPdfBinary(sourceDocId, srcBytes);
  const pageData = {
    id: 'pdfp_e2e_1',
    pageNumber: 1,
    title: 'redact_e2e.pdf — Page 1',
    content: extracted1.text,
    textItems: extracted1.textItems,
    sourceDocId,
    sourcePageNumber: 1,
    aspectRatio: 720 / 1018,
    textIndexed: true,
  };

  const fullTextBefore = extracted1.textItems.map((t) => t.text).join(' ');
  assert.ok(fullTextBefore.includes('PUBLIC_LINE_KEEP_991'));
  assert.ok(fullTextBefore.includes('SECRET_REDACT_ZERO_777'));

  // 1) Whiteout-only export preserves original vector text stream underneath
  const whiteoutBytes = await buildExportedPdfBytes({
    title: 'whiteout_only.pdf',
    isPdfMode: true,
    isNightMode: false,
    defaultTemplate: 'blank',
    pageTemplates: {},
    pdfPages: [pageData],
    totalPages: 1,
    pageWidth: 720,
    pageHeight: 1018,
    strokes: [],
    textBoxes: [],
    stamps: [],
    redactions: [],
    pageOverlays: [
      {
        id: 'wo1',
        pageIndex: 1,
        type: 'whiteout',
        x: 60,
        y: 580,
        width: 340,
        height: 60,
        whiteoutColor: '#FFFFFF',
        createdAt: 1,
      },
    ],
    pageRotations: {},
  });
  const whiteoutDoc = await pdfjs.getDocument({ data: new Uint8Array(whiteoutBytes), verbosity: 0 })
    .promise;
  const woPage = await whiteoutDoc.getPage(1);
  const woTextContent = await woPage.getTextContent();
  const woText = woTextContent.items.map((i) => i.str || '').join(' ');
  assert.ok(
    woText.includes('SECRET_REDACT_ZERO_777'),
    'Whiteout covers visually only while leaving original PDF text extractable'
  );

  // 2) Permanent redaction over SECRET_REDACT_ZERO_777 removes it completely on reopen while keeping PUBLIC_LINE_KEEP_991
  const secretSpan = pageData.textItems.find((t) =>
    String(t.text).includes('SECRET_REDACT_ZERO_777')
  );
  assert.ok(secretSpan, 'Expected real pdfjs text span for secret phrase');
  const sx = (secretSpan.nx || 0) * 720;
  const sy = (secretSpan.ny || 0) * 1018;
  const redactedBytes = await buildExportedPdfBytes({
    title: 'redacted_perm.pdf',
    isPdfMode: true,
    isNightMode: false,
    defaultTemplate: 'blank',
    pageTemplates: {},
    pdfPages: [pageData],
    totalPages: 1,
    pageWidth: 720,
    pageHeight: 1018,
    strokes: [],
    textBoxes: [],
    stamps: [],
    redactions: [
      {
        id: 'rd1',
        pageIndex: 1,
        x: Math.max(0, sx - 10),
        y: Math.max(0, sy - 10),
        width: 360,
        height: 50,
        createdAt: 1,
      },
    ],
    pageOverlays: [],
    pageRotations: {},
  });

  const redactedDoc = await pdfjs.getDocument({ data: new Uint8Array(redactedBytes), verbosity: 0 })
    .promise;
  const rdPage = await redactedDoc.getPage(1);
  const rdTextContent = await rdPage.getTextContent();
  const rdText = rdTextContent.items.map((i) => i.str || '').join(' ');
  assert.equal(
    rdText.includes('SECRET_REDACT_ZERO_777'),
    false,
    'Permanent redaction must purge secret text from reopened PDF'
  );
  assert.equal(
    rdText.includes('PUBLIC_LINE_KEEP_991'),
    true,
    'Unredacted public text must remain extractable & readable'
  );

  // Also test mixed text+scanned page export reordering & rotation round-trip via pdf-lib/pdfjs
  const rotatedMixedBytes = await buildExportedPdfBytes({
    title: 'mixed_reordered.pdf',
    isPdfMode: true,
    isNightMode: false,
    defaultTemplate: 'blank',
    pageTemplates: {},
    pdfPages: [
      { id: 'scan_p1', pageNumber: 1, title: '스캔 페이지', content: '', isScanned: true },
      { ...pageData, pageNumber: 2 },
    ],
    totalPages: 2,
    pageWidth: 720,
    pageHeight: 1018,
    strokes: [],
    textBoxes: [],
    stamps: [],
    redactions: [],
    pageOverlays: [],
    pageRotations: { 1: 90, 2: 180 },
  });
  const loadedMixed = await PDFDocument.load(rotatedMixedBytes);
  assert.equal(loadedMixed.getPageCount(), 2);
  assert.equal(loadedMixed.getPage(0).getRotation().angle % 360, 90);
  assert.equal(loadedMixed.getPage(1).getRotation().angle % 360, 180);
});

test('Flow E2E: audio helper error classification, rate/seek/playback guard, and 1000-note scale persistence/search latency', async () => {
  assert.match(classifyMicrophoneError({ name: 'NotAllowedError' }), /권한/);
  assert.equal(isValidPlayableAudioUri('file:///data/rec_1.m4a'), true);
  assert.equal(isValidPlayableAudioUri('invalid-empty'), false);

  const player = createCrossPlatformAudioPlayer('file:///nonexistent.m4a');
  await assert.doesNotReject(() => player.setRate(1.5));
  await assert.doesNotReject(() => player.seekTo(4200));

  // Scale benchmark: 1000 notes persist + read back + unifiedSearch
  const scaleMem = new Map();
  const scaleAdapter = {
    async getItem(k) {
      return scaleMem.get(k) ?? null;
    },
    async setItem(k, v) {
      scaleMem.set(k, String(v));
    },
    async removeItem(k) {
      scaleMem.delete(k);
    },
    async multiGet(ks) {
      return ks.map((k) => [k, scaleMem.get(k) ?? null]);
    },
    async multiSet(es) {
      es.forEach(([k, v]) => scaleMem.set(k, String(v)));
    },
    async multiRemove(ks) {
      ks.forEach((k) => scaleMem.delete(k));
    },
  };
  const scalePersistence = loadIsolatedNotePersistence({
    adapter: scaleAdapter,
    platformOS: 'native',
  });

  const notes1000 = Array.from({ length: 1000 }, (_, i) =>
    makeNote({
      id: `scale_${i}`,
      title: `스케일 메모 ${i}`,
      content: i === 777 ? '고유검색키워드_OMEGA_999' : `대량 테스트 본문 번호 ${i}`,
      tags: i % 10 === 0 ? ['중요'] : ['일상'],
      updatedAt: 1_700_000_000_000 + i,
    })
  );

  const t0 = Date.now();
  await scalePersistence.persistNotes(notes1000, { replaceAll: true });
  const hydrated = JSON.parse(await scaleAdapter.getItem(NOTES_STORAGE_KEY));
  const matches = buildUnifiedSearchMatches(hydrated, 'OMEGA_999');
  const elapsedMs = Date.now() - t0;

  assert.equal(hydrated.length, 1000);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].note.id, 'scale_777');
  assert.ok(elapsedMs < 5000, `1000-note persist+read+search took too long: ${elapsedMs}ms`);
});

function mountInteractive(Comp, getProps) {
  const states = [];
  const refs = [];
  const memos = [];
  const effects = [];
  let hookIdx = 0;
  let tree = null;
  const disp = {
    useState(init) {
      const i = hookIdx++;
      if (!(i in states)) states[i] = typeof init === 'function' ? init() : init;
      return [
        states[i],
        (n) => {
          const v = typeof n === 'function' ? n(states[i]) : n;
          if (!Object.is(v, states[i])) states[i] = v;
        },
      ];
    },
    useRef(init) {
      const i = hookIdx++;
      if (!(i in refs)) refs[i] = { current: init };
      return refs[i];
    },
    useMemo(fn, deps) {
      const i = hookIdx++;
      const prev = memos[i];
      const changed =
        !prev || !deps || !prev.deps || deps.some((d, k) => !Object.is(d, prev.deps[k]));
      if (changed) memos[i] = { val: fn(), deps };
      return memos[i].val;
    },
    useCallback(fn, deps) {
      const i = hookIdx++;
      const prev = memos[i];
      const changed =
        !prev || !deps || !prev.deps || deps.some((d, k) => !Object.is(d, prev.deps[k]));
      if (changed) memos[i] = { val: fn, deps };
      return memos[i].val;
    },
    useLayoutEffect(fn, deps) {
      this.useEffect(fn, deps);
    },
    useEffect(fn, deps) {
      const i = hookIdx++;
      const prev = effects[i];
      const changed =
        !prev || !deps || !prev.deps || deps.some((d, k) => !Object.is(d, prev.deps[k]));
      effects[i] = { fn, deps, cleanup: prev?.cleanup, pending: changed };
    },
    useDebugValue() {},
    useSyncExternalStore: (_s, g) => g(),
  };
  const render = () => {
    const secret =
      React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE ||
      React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
    const prev = secret.H;
    secret.H = disp;
    hookIdx = 0;
    try {
      const compFn = typeof Comp === 'function' ? Comp : Comp?.type;
      tree = compFn(getProps());
    } finally {
      secret.H = prev;
    }
    for (const ef of effects) {
      if (ef && ef.pending) {
        ef.pending = false;
        if (typeof ef.cleanup === 'function') ef.cleanup();
        ef.cleanup = ef.fn();
      }
    }
    return tree;
  };
  const unmount = () => {
    for (const ef of effects) {
      if (ef && typeof ef.cleanup === 'function') ef.cleanup();
    }
  };
  render();
  return { render, unmount, getTree: () => tree };
}

function findAllNodes(node, pred, acc = []) {
  if (!node || typeof node !== 'object') return acc;
  if (Array.isArray(node)) {
    for (const c of node) findAllNodes(c, pred, acc);
    return acc;
  }
  if (pred(node)) acc.push(node);
  if (node.props?.children) findAllNodes(node.props.children, pred, acc);
  return acc;
}

function textAllNodes(node) {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textAllNodes).join('');
  if (typeof node === 'object') {
    const inner = textAllNodes(node.props?.children);
    return typeof node.type === 'function' ? `${inner} ` : inner;
  }
  return '';
}

const nodeTestId = (n) => n?.props?.['data-testid'] ?? n?.props?.testID;
const nodeLabel = (n) => n?.props?.['aria-label'] ?? n?.props?.accessibilityLabel;
const flatNodeStyle = (n) => {
  const s = n?.props?.style;
  if (!s) return {};
  return Array.isArray(s) ? Object.assign({}, ...s.filter(Boolean)) : s;
};

function withDomStubs(width, height, fn) {
  const prevPlatform = currentPlatformOS;
  const prevWidth = mockWindowWidth;
  const prevHeight = mockWindowHeight;
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const listeners = new Map();
  currentPlatformOS = 'web';
  mockWindowWidth = width;
  mockWindowHeight = height;
  globalThis.window = {
    innerWidth: width,
    innerHeight: height,
    addEventListener(type, listener) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(listener);
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener);
    },
    dispatchEvent(ev) {
      for (const listener of listeners.get(ev.type) || []) listener(ev);
    },
    requestAnimationFrame: (cb) => setTimeout(cb, 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
  };
  globalThis.document = {
    createElement: () => ({}),
    addEventListener() {},
    removeEventListener() {},
  };
  try {
    return fn();
  } finally {
    currentPlatformOS = prevPlatform;
    mockWindowWidth = prevWidth;
    mockWindowHeight = prevHeight;
    globalThis.window = prevWindow;
    globalThis.document = prevDocument;
  }
}

function makeWebPointerEvt(x, y, width = 720, height = 1018) {
  return {
    clientX: x,
    clientY: y,
    pointerType: 'mouse',
    button: 0,
    buttons: 1,
    pointerId: 1,
    currentTarget: {
      getBoundingClientRect: () => ({ left: 0, top: 0, width, height }),
    },
    preventDefault() {},
    stopPropagation() {},
  };
}

test('P1 & UX: 390px pen & eraser keeps eraser active across scope/size/color actions, surfaces 형광만 across docs with 1-tap clear, and runs full pen-to-undo flow', () => {
  withDomStubs(390, 844, () => {
    const defaults = createDefaultPenPreferences();
    useNoteStore.setState({
      notes: [],
      boards: [],
      canvasNoteLinks: [],
      penPrefs: defaults,
    });

    const blankNoteId = useNoteStore.getState().addNote({
      title: '빈 손글씨 테스트',
      content: '',
      color: 'yellow',
      decoStyle: 'minimal',
      images: [],
      checklist: [],
      tags: [],
      isPinned: false,
      isLocked: false,
      boardId: 'all',
      noteType: 'canvas',
    });
    const blankNote = useNoteStore.getState().notes.find((n) => n.id === blankNoteId);

    const wsMount = mountInteractive(DocumentWorkspaceModal, () => ({
      note: blankNote,
      initialMode: 'canvas',
      onClose: () => {},
    }));

    const byId = (id) => findAllNodes(wsMount.getTree(), (n) => nodeTestId(n) === id)[0];
    const findStrokeLayer = () =>
      findAllNodes(
        wsMount.getTree(),
        (n) => Array.isArray(n.props?.strokes) && n.props?.selectedStrokeIds !== undefined
      )[0];
    const hasScrollAncestor = findAllNodes(
      wsMount.getTree(),
      (n) =>
        n.type === mockReactNative.ScrollView &&
        findAllNodes(n, (c) => nodeTestId(c) === 'fixed-to-radial-btn').length > 0
    );
    assert.equal(
      hasScrollAncestor.length,
      0,
      'fixed-to-radial-btn must be pinned outside horizontal ScrollView on 390px screens'
    );
    assert.ok(byId('toolbar-next-stroke-bar'));
    assert.ok(textAllNodes(byId('next-stroke-indicator')).includes('만년필'));

    // Full 390px flow: 본문 펜 -> 강조 펜 -> 형광펜 -> 형광펜만 지우기 -> 본문 펜 복귀 -> 취소
    byId('fav-slot-0').props.onPress();
    wsMount.render();
    assert.ok(textAllNodes(byId('next-stroke-indicator')).includes('만년필'));

    // Find main web canvas surface and draw a normal red accent stroke + yellow highlighter stroke
    const getCanvasSurface = () =>
      findAllNodes(
        wsMount.getTree(),
        (n) =>
          typeof n.props?.onPointerDown === 'function' &&
          typeof n.props?.onPointerMove === 'function' &&
          typeof n.props?.onPointerUp === 'function'
      )[0];
    assert.ok(getCanvasSurface(), 'Drawing canvas pointer handlers must mount');

    byId('fav-slot-1').props.onPress(); // 강조 펜 (빨강 일반 펜 5px)
    wsMount.render();
    assert.ok(textAllNodes(byId('next-stroke-indicator')).includes('펜 · 빨강 5px'));

    getCanvasSurface().props.onPointerDown(makeWebPointerEvt(100, 100));
    getCanvasSurface().props.onPointerMove(makeWebPointerEvt(160, 100));
    getCanvasSurface().props.onPointerUp(makeWebPointerEvt(160, 100));
    wsMount.render();

    byId('fav-slot-2').props.onPress(); // 형광펜 (노랑 형광 22px)
    wsMount.render();
    assert.ok(textAllNodes(byId('next-stroke-indicator')).includes('형광펜'));
    assert.ok(textAllNodes(byId('next-stroke-indicator')).includes('22px'));

    getCanvasSurface().props.onPointerDown(makeWebPointerEvt(100, 100));
    getCanvasSurface().props.onPointerMove(makeWebPointerEvt(160, 100));
    getCanvasSurface().props.onPointerUp(makeWebPointerEvt(160, 100));
    wsMount.render();
    assert.equal(byId('primary-undo-btn').props.disabled, false, 'Undo must enable after drawing strokes');
    assert.equal(findStrokeLayer().props.strokes.length, 2, 'Two strokes (pen + highlighter) must render');

    // Switch to Eraser -> color & thickness slots must be replaced with eraser scope & size (never exit eraser!)
    byId('primary-eraser-btn').props.onPress();
    wsMount.render();
    assert.equal(useNoteStore.getState().penPrefs.isEraserActive, true);
    assert.equal(byId('primary-color-btn'), undefined, 'Color slot must not render while erasing');
    assert.equal(byId('primary-thickness-btn'), undefined, 'Thickness slot must not render while erasing');
    assert.ok(byId('primary-eraser-scope-btn'));
    assert.ok(byId('primary-eraser-size-btn'));
    assert.ok(byId('eraser-return-prev-pen-btn'));

    // Enable 형광펜만 지우기 + adjust eraser size to 42px -> stays in eraser
    byId('primary-eraser-scope-btn').props.onPress();
    wsMount.render();
    assert.ok(byId('pen-eraser-popover'));
    byId('eraser-highlighter-only-btn').props.onPress();
    byId('eraser-size-42').props.onPress();
    wsMount.render();
    assert.equal(useNoteStore.getState().penPrefs.eraseHighlighterOnly, true);
    assert.equal(useNoteStore.getState().penPrefs.eraserRadius, 42);
    assert.equal(useNoteStore.getState().penPrefs.isEraserActive, true);
    assert.ok(textAllNodes(byId('primary-eraser-btn')).includes('형광만'));

    // Also calling working-color setter while erasing never exits eraser
    useNoteStore.getState().setPenWorkingColorAction('#2563EB');
    wsMount.render();
    assert.equal(useNoteStore.getState().penPrefs.isEraserActive, true, 'Color change must keep eraser active');

    // Drag eraser across overlapping red pen + yellow highlighter -> ONLY highlighter stroke disappears
    getCanvasSurface().props.onPointerDown(makeWebPointerEvt(130, 100));
    getCanvasSurface().props.onPointerMove(makeWebPointerEvt(135, 100));
    getCanvasSurface().props.onPointerUp(makeWebPointerEvt(135, 100));
    wsMount.render();
    assert.deepEqual(
      findStrokeLayer().props.strokes.map((s) => s.tool),
      ['pen'],
      'Highlighter-only eraser must remove highlighter while preserving normal pen stroke'
    );

    // Return explicitly to 본문 펜 via favorite slot -> 형광만 warning stays visible on main bar
    byId('fav-slot-0').props.onPress();
    wsMount.render();
    assert.equal(useNoteStore.getState().penPrefs.isEraserActive, false);
    assert.ok(textAllNodes(byId('next-stroke-indicator')).includes('만년필'));
    assert.ok(byId('clear-highlighter-only-pill-btn'), '형광만 ON badge must show on bar even after leaving eraser');
    assert.ok(textAllNodes(byId('primary-eraser-btn')).includes('형광만'));

    // Undo restores erased highlighter
    byId('primary-undo-btn').props.onPress();
    wsMount.render();
    assert.equal(findStrokeLayer().props.strokes.length, 2, 'Undo must restore erased highlighter');
    wsMount.unmount();

    // Cross-document persistence check: open a new PDF note while eraseHighlighterOnly is still ON
    const pdfNoteId = useNoteStore.getState().addNote({
      title: '새 PDF 문서.pdf',
      content: '본문',
      color: 'blue',
      decoStyle: 'minimal',
      images: [],
      checklist: [],
      tags: [],
      isPinned: false,
      isLocked: false,
      boardId: 'all',
      noteType: 'pdf',
      pdfPages: [
        {
          id: 'p1',
          pageNumber: 1,
          title: 'Page 1',
          content: 'Sample PDF Text',
          textItems: [{ str: 'Sample PDF Text', x: 80, y: 120, width: 160, height: 18 }],
        },
      ],
    });
    const pdfNote = useNoteStore.getState().notes.find((n) => n.id === pdfNoteId);
    const pdfMount = mountInteractive(DocumentWorkspaceModal, () => ({
      note: pdfNote,
      initialMode: 'pdf',
      onClose: () => {},
    }));
    const byPdfId = (id) => findAllNodes(pdfMount.getTree(), (n) => nodeTestId(n) === id)[0];
    assert.ok(byPdfId('clear-highlighter-only-pill-btn'), 'Sticky 형광만 setting must surface in next PDF document');
    assert.ok(textAllNodes(byPdfId('primary-eraser-btn')).includes('형광만'));
    // 1-tap clear right on main bar
    byPdfId('clear-highlighter-only-pill-btn').props.onPress();
    pdfMount.render();
    assert.equal(useNoteStore.getState().penPrefs.eraseHighlighterOnly, false);
    assert.equal(byPdfId('clear-highlighter-only-pill-btn'), undefined);
    pdfMount.unmount();
  });
});

test('P1 & P2: 390px CanvasView unifies non-scrolling 7-button primary bar (>=44px), pins radial trigger, filters highlighter-only eraser, and auto-collapses radial menu on simple picks only', () => {
  withDomStubs(390, 844, () => {
    useNoteStore.setState({
      notes: [],
      boards: [],
      canvasNoteLinks: [],
      canvasBoardStrokes: [
        {
          id: 'c_pen',
          boardId: 'all',
          tool: 'pen',
          color: '#DC2626',
          width: 5,
          points: [
            { x: 100, y: 100 },
            { x: 160, y: 100 },
          ],
        },
        {
          id: 'c_hl',
          boardId: 'all',
          tool: 'highlighter',
          color: '#FACC15',
          width: 22,
          points: [
            { x: 100, y: 100 },
            { x: 160, y: 100 },
          ],
        },
      ],
      penPrefs: createDefaultPenPreferences(),
    });

    const canvasMount = mountInteractive(CanvasView, () => ({}));
    const byId = (id) => findAllNodes(canvasMount.getTree(), (n) => nodeTestId(n) === id)[0];

    const toggleDraw = findAllNodes(
      canvasMount.getTree(),
      (n) => typeof n.props?.onPress === 'function' && textAllNodes(n).includes('보드 필기')
    )[0];
    assert.ok(toggleDraw);
    toggleDraw.props.onPress();
    canvasMount.render();

    const fixedPill = byId('board-fixed-toolbar-pill');
    assert.ok(fixedPill, 'CanvasView must render board-fixed-toolbar-pill at 390px');
    assert.equal(
      findAllNodes(fixedPill, (n) => n.type === mockReactNative.ScrollView).length,
      0,
      'CanvasView primary 7-button bar must not use horizontal ScrollView'
    );

    const primaryIds = [
      'board-fav-slot-0',
      'board-fav-slot-1',
      'board-fav-slot-2',
      'board-color-btn',
      'board-thickness-btn',
      'board-tool-eraser',
      'board-undo-btn',
    ];
    for (const id of primaryIds) {
      const btn = byId(id);
      assert.ok(btn, `Expected primary button ${id} on 390px CanvasView`);
      const st = flatNodeStyle(btn);
      assert.ok((st.minHeight || 0) >= 44, `${id} must have >=44px touch target height`);
    }

    const secondaryRow = byId('board-secondary-row');
    assert.ok(secondaryRow);
    const widthBtns = findAllNodes(secondaryRow, (n) => String(nodeLabel(n) || '').includes('굵기'));
    assert.equal(widthBtns.length, 4);
    for (const wb of widthBtns) {
      const st = flatNodeStyle(wb);
      assert.ok((st.minWidth || 0) >= 42 && (st.minHeight || 0) >= 34);
    }

    // Pinned radial entry outside horizontal ScrollView
    assert.ok(byId('board-to-radial-btn'));
    assert.equal(
      findAllNodes(
        canvasMount.getTree(),
        (n) =>
          n.type === mockReactNative.ScrollView &&
          findAllNodes(n, (c) => nodeTestId(c) === 'board-to-radial-btn').length > 0
      ).length,
      0
    );

    // Enable eraser & 형광펜만 -> color/width swap + color press does not exit + erases only highlighter stroke
    byId('board-tool-eraser').props.onPress();
    canvasMount.render();
    assert.ok(byId('board-eraser-scope-btn'));
    assert.ok(byId('board-eraser-size-btn'));
    assert.equal(byId('board-color-btn'), undefined);
    byId('board-status-highlighter-only-btn').props.onPress();
    canvasMount.render();
    assert.equal(useNoteStore.getState().penPrefs.eraseHighlighterOnly, true);

    const canvasPan = findAllNodes(
      canvasMount.getTree(),
      (n) =>
        typeof n.props?.onPointerDown === 'function' &&
        typeof n.props?.onPointerMove === 'function' &&
        typeof n.props?.onPointerUp === 'function'
    )[0];
    assert.ok(canvasPan);
    canvasPan.props.onPointerDown(makeWebPointerEvt(130, 100, 1200, 1200));
    canvasPan.props.onPointerMove(makeWebPointerEvt(135, 100, 1200, 1200));
    canvasPan.props.onPointerUp(makeWebPointerEvt(135, 100, 1200, 1200));
    canvasMount.render();
    assert.deepEqual(
      useNoteStore.getState().canvasBoardStrokes.map((s) => s.id),
      ['c_pen'],
      'CanvasView eraser with eraseHighlighterOnly must delete highlighter and preserve pen stroke'
    );

    // Return to pen -> clear badge shows on main bar and clears on tap
    byId('board-eraser-return-prev-btn').props.onPress();
    canvasMount.render();
    assert.ok(byId('board-clear-highlighter-only-btn'));
    byId('board-clear-highlighter-only-btn').props.onPress();
    canvasMount.render();
    assert.equal(useNoteStore.getState().penPrefs.eraseHighlighterOnly, false);

    // Switch to radial menu and test auto-collapse rules on RadialPenQuickMenu
    byId('board-to-radial-btn').props.onPress();
    canvasMount.render();
    const radialChild = findAllNodes(canvasMount.getTree(), (n) => n.type === RadialPenQuickMenu)[0];
    assert.ok(radialChild);
    assert.equal(radialChild.props.visible, true);
    assert.equal(radialChild.props.isExpanded, true);
    canvasMount.unmount();

    let closeCalls = 0;
    const radialMount = mountInteractive(RadialPenQuickMenu, () => ({
      visible: true,
      isExpanded: true,
      onToggleExpand: () => {},
      onCloseWheel: () => {
        closeCalls++;
      },
      activeTool: 'eraser',
      preferredPenTool: 'fountain',
      strokeColor: '#0F172A',
      strokeWidth: 3,
      recentTools: ['fountain', 'highlighter'],
      isToolLocked: false,
      onToggleToolLock: () => {},
      handedness: 'right',
      radialTriggerMode: 'screen_button',
      longPressRadialEnabled: false,
      currentPage: 1,
      totalPages: 2,
      canUndo: true,
      favoritePens: createDefaultPenPreferences().favoritePens,
      activeSlotId: 'slot_body',
      isSlotModified: false,
      onSelectFavoriteSlot: () => {},
      onOpenColorPicker: () => {},
      onOpenThicknessPicker: () => {},
      onToggleEraser: () => {},
      eraserMode: 'stroke',
      eraserRadius: 28,
      eraseHighlighterOnly: true,
      onToggleEraseHighlighterOnly: () => {},
      onCycleEraserMode: () => {},
      onSelectEraserRadius: () => {},
      onExitEraserToLastPen: () => {},
      lastPenLabel: '만년필 3px',
      onSelectTool: () => {},
      onSwapRecentTool: () => {},
      onNextPage: () => {},
      onUndo: () => {},
      onSwitchToFixed: () => {},
      onOpenComparisonSettings: () => {},
    }));
    const rById = (id) => findAllNodes(radialMount.getTree(), (n) => nodeTestId(n) === id)[0];

    // Continuous adjustments while erasing keep radial wheel open (onCloseWheel NOT called)
    rById('radial-eraser-mode-btn').props.onPress();
    rById('radial-eraser-highlighter-only-btn').props.onPress();
    rById('radial-eraser-size-42').props.onPress();
    assert.equal(closeCalls, 0, 'Eraser scope/size tuning must keep radial menu expanded');

    // Simple picks / explicit exit close radial wheel
    rById('radial-fav-slot_accent').props.onPress();
    rById('radial-btn-right-highlighter').props.onPress();
    rById('radial-return-prev-pen-btn').props.onPress();
    assert.equal(closeCalls, 3, 'Selecting favorite/tool/return must auto-collapse radial menu');
    radialMount.unmount();

    // And in pen mode: continuous color/thickness pickers keep radial menu open!
    let penCloseCalls = 0;
    let penToolSelected = null;
    const radialPenMount = mountInteractive(RadialPenQuickMenu, () => ({
      visible: true,
      isExpanded: true,
      onToggleExpand: () => {},
      onCloseWheel: () => {
        penCloseCalls++;
      },
      activeTool: 'fountain',
      preferredPenTool: 'fountain',
      strokeColor: '#0F172A',
      strokeWidth: 3,
      recentTools: ['fountain', 'highlighter'],
      isToolLocked: false,
      onToggleToolLock: () => {},
      handedness: 'right',
      radialTriggerMode: 'screen_button',
      longPressRadialEnabled: false,
      currentPage: 1,
      totalPages: 2,
      canUndo: true,
      favoritePens: createDefaultPenPreferences().favoritePens,
      activeSlotId: 'slot_body',
      isSlotModified: false,
      onSelectFavoriteSlot: () => {},
      onOpenColorPicker: () => {},
      onOpenThicknessPicker: () => {},
      onSelectTool: (t) => {
        penToolSelected = t;
      },
      onSwapRecentTool: () => {},
      onNextPage: () => {},
      onUndo: () => {},
      onSwitchToFixed: () => {},
      onOpenComparisonSettings: () => {},
    }));
    const rpById = (id) => findAllNodes(radialPenMount.getTree(), (n) => nodeTestId(n) === id)[0];
    rpById('radial-color-picker-btn').props.onPress();
    rpById('radial-thickness-picker-btn').props.onPress();
    assert.equal(penCloseCalls, 0, 'Color and thickness adjustments must keep radial menu expanded');
    rpById('radial-btn-left-pen').props.onPress();
    assert.equal(penToolSelected, 'fountain');
    assert.equal(penCloseCalls, 1);
    radialPenMount.unmount();
  });
});

test('P2: PDF Highlighter offers direct freehand vs text-line snapping without snippet banner detour and disables line-snap with OCR cue on scanned page', () => {
  withDomStubs(390, 844, () => {
    useNoteStore.setState({
      notes: [],
      boards: [],
      canvasNoteLinks: [],
      penPrefs: createDefaultPenPreferences(),
    });

    const selectablePdfId = useNoteStore.getState().addNote({
      title: '텍스트있는PDF.pdf',
      content: '중요 문장 테스트',
      color: 'yellow',
      decoStyle: 'minimal',
      images: [],
      checklist: [],
      tags: [],
      isPinned: false,
      isLocked: false,
      boardId: 'all',
      noteType: 'pdf',
      pdfPages: [
        {
          id: 'p1',
          pageNumber: 1,
          title: '1쪽',
          content: '중요 계약 조항 첫째 줄',
          textItems: [{ str: '중요 계약 조항 첫째 줄', x: 80, y: 120, width: 220, height: 18 }],
        },
      ],
    });
    const selectablePdf = useNoteStore.getState().notes.find((n) => n.id === selectablePdfId);

    const wsPdf = mountInteractive(DocumentWorkspaceModal, () => ({
      note: selectablePdf,
      initialMode: 'pdf',
      onClose: () => {},
    }));
    const byId = (id) => findAllNodes(wsPdf.getTree(), (n) => nodeTestId(n) === id)[0];

    // Switch to Highlighter -> direct mode bar renders both choices immediately
    byId('fav-slot-2').props.onPress();
    wsPdf.render();
    assert.ok(byId('pdf-highlighter-mode-bar'));
    assert.ok(byId('pdf-hl-mode-freehand'));
    assert.ok(byId('pdf-hl-mode-text-line'));
    assert.equal(byId('pdf-hl-mode-text-line').props.disabled, false);

    // Choose text-line mode and drag across text -> snaps directly to pdfHighlights without snippet banner
    byId('pdf-hl-mode-text-line').props.onPress();
    wsPdf.render();
    assert.ok(textAllNodes(byId('next-stroke-indicator')).includes('줄맞춤'));

    const panNode = findAllNodes(
      wsPdf.getTree(),
      (n) =>
        typeof n.props?.onPointerDown === 'function' &&
        typeof n.props?.onPointerMove === 'function' &&
        typeof n.props?.onPointerUp === 'function'
    )[0];
    assert.ok(panNode);
    panNode.props.onPointerDown(makeWebPointerEvt(70, 112));
    panNode.props.onPointerMove(makeWebPointerEvt(310, 145));
    panNode.props.onPointerUp(makeWebPointerEvt(310, 145));
    wsPdf.render();

    assert.equal(
      byId('snippet-captured-banner'),
      undefined,
      'Direct text-line highlight must not detour through snippet capture banner'
    );
    assert.equal(
      byId('primary-undo-btn').props.disabled,
      false,
      'Applying direct text highlight must push an undoable highlight state'
    );
    const hlRects = findAllNodes(
      wsPdf.getTree(),
      (n) => typeof n.props?.opacity === 'number' && n.props?.rx === 2 && typeof n.props?.width === 'number'
    );
    assert.ok(hlRects.length >= 1, 'Direct text-line highlight drag must render highlight Rect(s) on PDF page');
    wsPdf.unmount();

    // Scanned / non-selectable page -> line-snap disabled with clear guide + OCR CTA
    const scannedPdfId = useNoteStore.getState().addNote({
      title: '스캔문서.pdf',
      content: '',
      color: 'yellow',
      decoStyle: 'minimal',
      images: [],
      checklist: [],
      tags: [],
      isPinned: false,
      isLocked: false,
      boardId: 'all',
      noteType: 'pdf',
      isScannedPdf: true,
      pdfPages: [{ id: 'sp1', pageNumber: 1, title: '스캔 1쪽', content: '', isScanned: true }],
    });
    const scannedPdf = useNoteStore.getState().notes.find((n) => n.id === scannedPdfId);
    const wsScan = mountInteractive(DocumentWorkspaceModal, () => ({
      note: scannedPdf,
      initialMode: 'pdf',
      onClose: () => {},
    }));
    const scanById = (id) => findAllNodes(wsScan.getTree(), (n) => nodeTestId(n) === id)[0];
    scanById('fav-slot-2').props.onPress();
    wsScan.render();
    assert.equal(scanById('pdf-hl-mode-text-line').props.disabled, true);
    assert.ok(textAllNodes(scanById('pdf-highlighter-mode-bar')).includes('텍스트 선택 불가'));
    assert.ok(textAllNodes(scanById('pdf-highlighter-mode-bar')).includes('OCR 인식'));
    wsScan.unmount();
  });
});
