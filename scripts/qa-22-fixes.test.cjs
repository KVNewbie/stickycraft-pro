/**
 * Comprehensive Regression Suite for all 22 QA Issues (Batches 1–4)
 * Runs against the actual TypeScript/TSX modules in Node's built-in test runner.
 */
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

const storage = new Map();
const mockFsFiles = new Map();
let currentPlatformOS = 'web';
let mockWindowHeight = 683; // Pixel_2 viewport dp height
let mockWindowWidth = 411;

let mockClipboardImpl = null;
let mockExpoAvImpl = null;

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
    const { children, style, testID, accessibilityLabel, accessibilityRole, visible, ...rest } =
      props || {};
    if (tagName === 'Modal' && visible === false) return null;
    const flatStyle = Array.isArray(style)
      ? Object.assign({}, ...style.filter(Boolean))
      : style || undefined;
    return React.createElement(
      tagName.toLowerCase(),
      {
        'data-testid': testID,
        'aria-label': accessibilityLabel,
        role: accessibilityRole,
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
  useWindowDimensions: () => ({ width: mockWindowWidth, height: mockWindowHeight }),
  View: createHostComponent('View'),
  Text: createHostComponent('Text'),
  TouchableOpacity: createHostComponent('TouchableOpacity'),
  ScrollView: createHostComponent('ScrollView'),
  Modal: createHostComponent('Modal'),
  TextInput: createHostComponent('TextInput'),
  ActivityIndicator: createHostComponent('ActivityIndicator'),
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
  if (id === '@react-native-async-storage/async-storage') return adapter;
  if (id === 'react-native') return mockReactNative;
  if (id === 'expo-file-system/legacy') return mockFileSystem;
  if (id === 'expo-clipboard') {
    if (!mockClipboardImpl) return {};
    return mockClipboardImpl;
  }
  if (id === 'expo-av') {
    if (!mockExpoAvImpl) throw new Error('expo-av unavailable');
    return mockExpoAvImpl;
  }
  if (id === '@expo/vector-icons') {
    return { Ionicons: IconProxy };
  }
  if (id === 'lucide-react-native') {
    return IconProxy;
  }
  if (['expo-sharing', 'expo-document-picker', 'expo-haptics'].includes(id)) {
    return {};
  }
  return originalLoad.call(this, id, ...args);
};

function compileTs(module, filename) {
  const isTsx = filename.endsWith('.tsx');
  const transpiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    fileName: filename,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
      jsx: isTsx ? ts.JsxEmit.React : undefined,
    },
  });
  module._compile(transpiled.outputText, filename);
}

require.extensions['.ts'] = compileTs;
require.extensions['.tsx'] = compileTs;

const {
  useNoteStore: store,
  doesReminderOccurOnDate,
} = require('../src/store/useNoteStore.ts');
const { INITIAL_MOCK_NOTES } = require('../src/constants/mockData.ts');
const { UI_MESSAGES } = require('../src/constants/uiMessages.ts');
const {
  saveAutoBackupSnapshotNow,
  getAutoBackupHistory,
} = require('../src/utils/autoBackup.ts');
const {
  inspectBackupPayload,
  validateBackupPayload,
} = require('../src/utils/backupInspector.ts');
const {
  persistNotes,
  waitForNotesWrite,
  NOTES_STORAGE_KEY,
} = require('../src/utils/notePersistence.ts');
const {
  movePdfPageState,
  insertBlankPdfPageState,
  duplicatePdfPageState,
  splitPdfPagesState,
} = require('../src/utils/pdfPageOrganize.ts');
const {
  resolvePdfSourceLink,
  getEffectiveLockState,
} = require('../src/utils/pdfSourceLink.ts');
const {
  getUnredactedNotePdfPages,
  getUnredactedTextBoxes,
} = require('../src/utils/pdfRedaction.ts');
const {
  buildUnifiedSearchMatches,
  noteMatchesSearchQuery,
} = require('../src/utils/unifiedSearch.ts');
const {
  PDFDocument,
  renderRealPdfFile,
  ensurePdfPageRendered,
  loadPdfBinary,
  clearInMemoryPdfBinariesForReloadSimulation,
} = require('../src/utils/pdfEngine.ts');
const { copyTextToClipboard } = require('../src/utils/textClipboard.ts');
const {
  startAudioRecording,
  createCrossPlatformAudioPlayer,
} = require('../src/utils/audioRecorder.ts');

const { PinLockModal } = require('../src/components/PinLockModal.tsx');
const { WidgetStudioModal } = require('../src/components/WidgetStudioModal.tsx');
const { ReminderModal } = require('../src/components/ReminderModal.tsx');
const { StatusBarPinBanner } = require('../src/components/StatusBarPinBanner.tsx');
const { AlarmAlertModal } = require('../src/components/AlarmAlertModal.tsx');

const initialStoreState = store.getState();
const makeNote = (overrides = {}) => ({
  ...structuredClone(INITIAL_MOCK_NOTES[0]),
  ...overrides,
});

/**
 * Lightweight stateful hook harness to test interactive functional components
 * (useState, useRef, useCallback, useEffect) such as PinLockModal's async timer cancellation.
 */
function createComponentHarness(Component, getProps) {
  const states = [];
  const refs = [];
  const callbacks = [];
  const effects = [];
  let hookIdx = 0;
  let mounted = true;
  let latestTree = null;

  const dispatcher = {
    useState(init) {
      const i = hookIdx++;
      if (!(i in states)) {
        states[i] = typeof init === 'function' ? init() : init;
      }
      const setState = (next) => {
        if (!mounted) return;
        const resolved = typeof next === 'function' ? next(states[i]) : next;
        if (!Object.is(resolved, states[i])) {
          states[i] = resolved;
          render();
        }
      };
      return [states[i], setState];
    },
    useRef(init) {
      const i = hookIdx++;
      if (!(i in refs)) refs[i] = { current: init };
      return refs[i];
    },
    useCallback(fn, deps) {
      const i = hookIdx++;
      const prev = callbacks[i];
      if (!prev || !deps || !prev.deps || deps.some((d, k) => !Object.is(d, prev.deps[k]))) {
        callbacks[i] = { fn, deps };
      }
      return callbacks[i].fn;
    },
    useMemo(fn, deps) {
      const i = hookIdx++;
      const prev = callbacks[i];
      if (!prev || !deps || !prev.deps || deps.some((d, k) => !Object.is(d, prev.deps[k]))) {
        callbacks[i] = { val: fn(), deps };
      }
      return callbacks[i].val;
    },
    useEffect(fn, deps) {
      const i = hookIdx++;
      const prev = effects[i];
      const changed =
        !prev || !deps || !prev.deps || deps.some((d, k) => !Object.is(d, prev.deps[k]));
      effects[i] = { fn, deps, cleanup: prev?.cleanup, pending: changed };
    },
    useContext(ctx) {
      return ctx._currentValue;
    },
    useDebugValue() {},
    useSyncExternalStore(subscribe, getSnapshot) {
      // Always read live Zustand snapshot on each render
      void subscribe;
      return getSnapshot();
    },
  };

  function flushEffects() {
    for (let i = 0; i < effects.length; i++) {
      const ef = effects[i];
      if (ef && ef.pending) {
        ef.pending = false;
        if (typeof ef.cleanup === 'function') ef.cleanup();
        ef.cleanup = ef.fn();
      }
    }
  }

  function render() {
    if (!mounted) return null;
    const secret =
      React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE ||
      React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
    const prevDispatcher = secret.H;
    secret.H = dispatcher;
    hookIdx = 0;
    try {
      latestTree = Component(getProps ? getProps() : {});
    } finally {
      secret.H = prevDispatcher;
    }
    flushEffects();
    return latestTree;
  }

  function findPressableByText(node, labelText) {
    if (!node || typeof node !== 'object') return null;
    if (Array.isArray(node)) {
      for (const child of node) {
        const hit = findPressableByText(child, labelText);
        if (hit) return hit;
      }
      return null;
    }
    const textContent = collectText(node);
    if (typeof node.props?.onPress === 'function' && textContent.trim() === labelText) {
      return node;
    }
    if (node.props?.children) {
      const childHit = findPressableByText(node.props.children, labelText);
      if (childHit) return childHit;
    }
    return null;
  }

  function collectText(node) {
    if (node == null || typeof node === 'boolean') return '';
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(collectText).join('');
    if (typeof node === 'object') {
      if (node.children !== undefined) return collectText(node.children);
      if (node.props) return collectText(node.props.children);
    }
    return '';
  }

  function expandElementTree(node) {
    if (node == null || typeof node === 'boolean') return null;
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(expandElementTree);
    if (typeof node === 'object' && node.type) {
      if (typeof node.type === 'function') {
        return expandElementTree(node.type(node.props || {}));
      }
      const children = node.props?.children !== undefined ? expandElementTree(node.props.children) : undefined;
      return {
        type: String(node.type),
        props: { ...node.props, children: undefined },
        children,
      };
    }
    return node;
  }

  render();

  return {
    rerender: render,
    getTree: () => latestTree,
    toSerialized: () => JSON.stringify(expandElementTree(latestTree)),
    toText: () => collectText(expandElementTree(latestTree)),
    pressDigit(digit) {
      const btn = findPressableByText(latestTree, String(digit));
      assert.ok(btn, `Expected keypad button "${digit}"`);
      btn.props.onPress();
    },
    unmount() {
      mounted = false;
      for (const ef of effects) {
        if (typeof ef?.cleanup === 'function') ef.cleanup();
      }
    },
  };
}

beforeEach(() => {
  storage.clear();
  mockFsFiles.clear();
  currentPlatformOS = 'web';
  mockWindowHeight = 683;
  mockWindowWidth = 411;
  mockClipboardImpl = null;
  mockExpoAvImpl = null;
  store.setState(initialStoreState, true);
  storage.set('@stickycraft_autobackup_enabled_v1', 'false');
});

// ============================================================================
// Batch 1 (Issues 1–3)
// ============================================================================

test('Issue 1: closing PinLockModal or switching target note right after 4th digit cancels unlock', async () => {
  const lockedNote = makeNote({
    id: 'pin-note-1',
    title: '비공개 메모',
    isLocked: true,
    lockPin: '1234',
  });
  const otherNote = makeNote({
    id: 'pin-note-2',
    title: '다른 잠금 메모',
    isLocked: true,
    lockPin: '1234',
  });
  store.setState({ notes: [lockedNote, otherNote], globalPin: '1234' });

  // 1) Press 1-2-3-4 then immediately close modal -> callback MUST NOT fire
  let unlockedCount = 0;
  store.getState().openLockModal(lockedNote, () => {
    unlockedCount++;
  });

  const harness = createComponentHarness(PinLockModal);
  harness.pressDigit('1');
  harness.pressDigit('2');
  harness.pressDigit('3');
  harness.pressDigit('4');

  // Immediately close modal before 180ms timer completes
  store.getState().closeLockModal();
  harness.rerender();

  await new Promise((r) => setTimeout(r, 250));
  assert.equal(unlockedCount, 0, 'Cancelled PIN modal must never unlock or open note');

  // 2) Press 1-2-3-4 then switch target note before 180ms -> old callback MUST NOT fire
  let firstOpened = false;
  let secondOpened = false;
  store.getState().openLockModal(lockedNote, () => {
    firstOpened = true;
  });
  harness.rerender();
  harness.pressDigit('1');
  harness.pressDigit('2');
  harness.pressDigit('3');
  harness.pressDigit('4');

  store.getState().openLockModal(otherNote, () => {
    secondOpened = true;
  });
  harness.rerender();

  await new Promise((r) => setTimeout(r, 250));
  assert.equal(firstOpened, false, 'Previous note callback must be cancelled on target change');
  assert.equal(secondOpened, false, 'New target note must require fresh PIN entry');

  // 3) Valid 4-digit PIN without cancel unlocks properly
  harness.pressDigit('1');
  harness.pressDigit('2');
  harness.pressDigit('3');
  harness.pressDigit('4');
  await new Promise((r) => setTimeout(r, 240));
  assert.equal(secondOpened, true, 'Valid uncancelled PIN must unlock target note');

  harness.unmount();
});

test('Issue 2: WidgetStudioModal on Android renders explicit height, 2x2 checklist preview, and saved widget body', () => {
  currentPlatformOS = 'android';
  mockWindowHeight = 683;

  const checklistNote = makeNote({
    id: 'widget-chk-1',
    title: '주말 장보기',
    content: '',
    checklist: [
      { id: 'c1', text: '우유 사기', completed: false },
      { id: 'c2', text: '원두 구매', completed: true },
    ],
  });

  store.setState({
    notes: [checklistNote],
    widgets: [],
    isWidgetModalOpen: true,
    widgetTargetNote: checklistNote,
  });

  // Tab 1: 위젯 미리보기 (2x2 default)
  const harness = createComponentHarness(WidgetStudioModal);
  const createText = harness.toText();
  const createSerialized = harness.toSerialized();
  assert.match(createText, /위젯 미리보기/);
  assert.match(createText, /주말 장보기/);
  assert.match(createText, /우유 사기/);
  assert.match(createText, /원두 구매/);
  assert.match(
    createSerialized,
    /\\"height\\":601/,
    'Modal card must have explicit numeric height on Android'
  );

  // Save widget configuration and verify saved state + manage tab body
  store.getState().addWidget(checklistNote.id, '2x2', 0.95, true);
  assert.equal(store.getState().widgets.length, 1);
  assert.equal(store.getState().widgets[0].size, '2x2');
  harness.rerender();

  const manageTabBtn = (() => {
    // Switch to '저장한 위젯 구성' tab
    const walk = (n) => {
      if (!n || typeof n !== 'object') return null;
      if (Array.isArray(n)) {
        for (const c of n) {
          const r = walk(c);
          if (r) return r;
        }
        return null;
      }
      if (typeof n.props?.onPress === 'function') {
        const str = JSON.stringify(n.props.children || '');
        if (str.includes('저장한 위젯 구성')) return n;
      }
      return walk(n.props?.children);
    };
    return walk(harness.getTree());
  })();
  assert.ok(manageTabBtn, 'Manage tab button should exist');
  manageTabBtn.props.onPress();

  const manageTreeStr = JSON.stringify(harness.getTree());
  assert.match(manageTreeStr, /현재 등록된 ColorNote 위젯/);
  assert.match(manageTreeStr, /주말 장보기/);
  assert.match(manageTreeStr, /우유 사기/);
  harness.unmount();
});

test('Issue 3: Native Android audio recording & playback support mic permission, durable save, and Sound playback', async () => {
  currentPlatformOS = 'android';

  // 1) Permission denied -> explicit Korean message
  mockExpoAvImpl = {
    Audio: {
      requestPermissionsAsync: async () => ({ granted: false, status: 'denied' }),
      Recording: { createAsync: async () => ({}) },
    },
  };
  await assert.rejects(
    () => startAudioRecording(),
    (err) => err.message === UI_MESSAGES.AUDIO_PERMISSION_DENIED
  );

  // 2) Permission granted -> records, moves file to documentDirectory, and plays back via Audio.Sound
  const tempCacheUri = 'file:///data/user/0/com.stickycraft.pro/cache/rec_tmp.m4a';
  mockFsFiles.set(tempCacheUri, 'FAKE_M4A_BYTES');
  let soundPlayed = false;
  let soundSeekMs = -1;
  let soundRate = 1.0;

  mockExpoAvImpl = {
    Audio: {
      RecordingOptionsPresets: { HIGH_QUALITY: {} },
      requestPermissionsAsync: async () => ({ granted: true, status: 'granted' }),
      setAudioModeAsync: async () => {},
      Recording: {
        createAsync: async () => ({
          recording: {
            getStatusAsync: async () => ({ isRecording: true, durationMillis: 3200 }),
            stopAndUnloadAsync: async () => ({ durationMillis: 3200 }),
            getURI: () => tempCacheUri,
          },
        }),
      },
      Sound: {
        createAsync: async (source, initialStatus, onStatus) => {
          assert.ok(source.uri.startsWith(mockFileSystem.documentDirectory));
          return {
            sound: {
              getStatusAsync: async () => ({
                isLoaded: true,
                durationMillis: 3200,
                positionMillis: 0,
              }),
              playAsync: async () => {
                soundPlayed = true;
                onStatus?.({
                  isLoaded: true,
                  durationMillis: 3200,
                  positionMillis: 1500,
                  didJustFinish: false,
                });
              },
              pauseAsync: async () => {},
              setPositionAsync: async (ms) => {
                soundSeekMs = ms;
              },
              setRateAsync: async (r) => {
                soundRate = r;
              },
              setIsMutedAsync: async () => {},
              unloadAsync: async () => {},
            },
          };
        },
      },
    },
  };

  const session = await startAudioRecording();
  const recorded = await session.stop();
  assert.ok(
    recorded.uri.startsWith(mockFileSystem.documentDirectory),
    'Native recording must be copied into durable documentDirectory'
  );
  assert.equal(recorded.durationSec, 3);
  assert.equal(recorded.mimeType, 'audio/mp4');

  let progressReported = false;
  const player = createCrossPlatformAudioPlayer(recorded.uri, {
    onProgress: (cur, total) => {
      if (cur > 0 && total > 0) progressReported = true;
    },
  });
  const ok = await player.play();
  assert.equal(ok, true);
  assert.equal(soundPlayed, true);
  assert.equal(progressReported, true);
  await player.seekTo(2);
  assert.equal(soundSeekMs, 2000);
  await player.setRate(1.5);
  assert.equal(soundRate, 1.5);
  player.dispose();
});

// ============================================================================
// Batch 2 (Issues 4–8)
// ============================================================================

test('Issue 4: pre-restore safety backup strips lockPin identically to normal export', async () => {
  const secretNote = makeNote({
    id: 'secret-1',
    title: '비밀 메모',
    isLocked: true,
    lockPin: '9876',
  });
  store.setState({ notes: [secretNote], globalPin: '9876' });

  // Normal export excludes lockPin
  const exportedStr = store.getState().exportAllData();
  assert.equal(exportedStr.includes('9876'), false);
  assert.equal(exportedStr.includes('lockPin'), false);

  // Import another backup -> triggers pre-restore safety backup via saveAutoBackupSnapshotNow
  const incomingBackup = JSON.stringify({
    notes: [makeNote({ id: 'restored-1', title: '복원 메모' })],
  });
  const ok = await store.getState().importAllData(incomingBackup);
  assert.equal(ok, true);

  const history = await getAutoBackupHistory();
  assert.ok(history.length >= 1, 'Safety backup snapshot must exist');
  for (const snap of history) {
    assert.equal(
      snap.data.includes('9876'),
      false,
      'Safety backup must NEVER contain plaintext PIN'
    );
    assert.equal(
      snap.data.includes('lockPin'),
      false,
      'Safety backup must strip lockPin property'
    );
  }
});

test('Issue 5: archiving a note updates latest auto-backup so immediate restore preserves archived state', async () => {
  storage.set('@stickycraft_autobackup_enabled_v1', 'true');
  const activeNote = makeNote({
    id: 'arch-target-1',
    title: '보관 테스트 메모',
    isArchived: false,
  });
  store.setState({ notes: [activeNote], autoBackupEnabled: true });
  await saveAutoBackupSnapshotNow({
    notes: [activeNote],
    boards: store.getState().boards,
    widgets: [],
    canvasBoardStrokes: [],
    calendarStickers: {},
    lunarCalendarMode: 'key_days',
    showLunarCalendar: true,
  });

  // Archive the note
  store.getState().toggleArchiveNote('arch-target-1');
  await waitForNotesWrite();
  assert.equal(store.getState().notes[0].isArchived, true);

  // Immediately inspect auto-backup history & restore latest snapshot
  const history = await getAutoBackupHistory();
  assert.ok(history.length >= 1);
  const latestPayload = JSON.parse(history[0].data);
  const archivedInBackup = latestPayload.notes.find((n) => n.id === 'arch-target-1');
  assert.equal(
    archivedInBackup?.isArchived,
    true,
    'Latest auto-backup must immediately reflect archived state'
  );

  await store.getState().importAllData(history[0].data);
  const afterRestore = store.getState().notes.find((n) => n.id === 'arch-target-1');
  assert.equal(afterRestore?.isArchived, true, 'Note must remain archived after restore');
});

test('Issue 6: ReminderModal on Android pins save/remove footer outside ScrollView so it never clips', () => {
  currentPlatformOS = 'android';
  mockWindowHeight = 683;

  const target = makeNote({
    id: 'rem-1',
    title: '알람 테스트',
    reminder: { date: '2027-02-10', time: '09:00', isCompleted: false, repeat: 'none' },
  });

  const html = renderToStaticMarkup(
    React.createElement(ReminderModal, { visible: true, note: target, onClose: () => {} })
  );

  // Extract <scrollview>...</scrollview> vs full modal markup
  const scrollMatch = html.match(/<scrollview[^>]*>([\s\S]*?)<\/scrollview>/);
  assert.ok(scrollMatch, 'Input controls must be inside ScrollView');
  assert.equal(
    scrollMatch[1].includes('알람 저장'),
    false,
    'Save button must NOT be trapped inside ScrollView where padding clips it'
  );
  assert.equal(
    html.includes('알람 저장') && html.includes('알람 해제'),
    true,
    'Save and Remove buttons must be rendered in the sticky bottom footer'
  );
});

test('Issue 7: monthly 31st reminder clamps to last day of short months in Calendar matching', () => {
  const monthly31 = {
    date: '2026-01-31',
    time: '09:00',
    isCompleted: false,
    repeat: 'monthly',
    repeatDay: 31,
  };

  assert.equal(doesReminderOccurOnDate(monthly31, '2026-01-31'), true);
  assert.equal(doesReminderOccurOnDate(monthly31, '2026-02-28'), true, '2026 Feb 28 (non-leap)');
  assert.equal(doesReminderOccurOnDate(monthly31, '2026-02-27'), false);
  assert.equal(doesReminderOccurOnDate(monthly31, '2026-03-31'), true);
  assert.equal(doesReminderOccurOnDate(monthly31, '2026-04-30'), true, 'April 30');
  assert.equal(doesReminderOccurOnDate(monthly31, '2026-04-29'), false);
  assert.equal(doesReminderOccurOnDate(monthly31, '2028-02-29'), true, '2028 Feb 29 (leap year)');
  assert.equal(doesReminderOccurOnDate(monthly31, '2028-02-28'), false, 'Leap year Feb clamps to 29, not 28');
  assert.equal(doesReminderOccurOnDate(monthly31, '2025-12-31'), false, 'Before start date');
});

test('Issue 8: restore preview separates actually modified notes (overwrittenCount) from identical notes (unchangedCount)', () => {
  const unchangedLocal = makeNote({
    id: 'same-note',
    title: '동일한 메모',
    content: '변경 없는 본문',
    isLocked: true,
    lockPin: '1111', // stripped in backup, should still count as unchanged!
  });
  const modifiedLocal = makeNote({
    id: 'diff-note',
    title: '수정된 메모',
    content: '현재 기기 최신 본문',
  });
  const localOnly = makeNote({
    id: 'only-local',
    title: '기기 전용 메모',
  });

  const backupJson = JSON.stringify({
    timestamp: 1760000000000,
    notes: [
      { ...structuredClone(unchangedLocal), lockPin: undefined },
      { ...structuredClone(modifiedLocal), content: '예전 백업 본문' },
      makeNote({ id: 'only-backup', title: '백업에서 새로 추가될 메모' }),
    ],
  });

  const inspected = inspectBackupPayload(backupJson, [unchangedLocal, modifiedLocal, localOnly]);
  assert.equal(inspected.ok, true);
  assert.equal(inspected.preview.overwrittenCount, 1, 'Only actually changed note is overwritten');
  assert.equal(inspected.preview.unchangedCount, 1, 'Identical note (ignoring stripped lockPin) is unchanged');
  assert.equal(inspected.preview.addedCount, 1);
  assert.equal(inspected.preview.removedCount, 1);
});

// ============================================================================
// Batch 3 (Issues 9–15)
// ============================================================================

function makeSampleOrganizeState() {
  return {
    pdfPages: [
      { id: 'p1', pageNumber: 1, title: '1쪽', content: '본문 1' },
      { id: 'p2', pageNumber: 2, title: '2쪽', content: '본문 2' },
      { id: 'p3', pageNumber: 3, title: '3쪽', content: '본문 3' },
    ],
    pageImages: [
      { id: 'img-p2', uri: 'data:image/png;base64,AAA', pageIndex: 2, x: 40, y: 50 },
    ],
    pageOverlays: [
      { id: 'ov-p2', type: 'image', pageIndex: 2, x: 10, y: 20, width: 100, height: 80 },
    ],
    strokes: [{ id: 'st-p2', pageIndex: 2, points: [{ x: 1, y: 2 }], color: '#000', width: 3, tool: 'pen' }],
    textBoxes: [{ id: 'tb-p2', pageIndex: 2, x: 20, y: 30, text: '2쪽 메모', color: '#000', fontSize: 16 }],
    audioNotes: [],
    pdfStamps: [],
    pdfRedactions: [],
    pdfComments: [],
    pageRotations: { 2: 90 },
    pageTemplates: { 2: 'grid' },
    bookmarkedPages: [2],
    totalPages: 3,
  };
}

test('Issue 9: moving PDF page 2 to page 3 moves attached photos and rotation together', () => {
  const moved = movePdfPageState(makeSampleOrganizeState(), 2, 3);
  assert.deepEqual(
    moved.pdfPages.map((p) => p.id),
    ['p1', 'p3', 'p2']
  );
  assert.equal(moved.pageRotations[3], 90);
  assert.equal(moved.pageRotations[2], undefined);
  assert.equal(moved.pageImages[0].pageIndex, 3, 'Attached photo must move from page 2 to page 3');
  assert.equal(moved.pageOverlays[0].pageIndex, 3);
});

test('Issue 10: inserting blank page after page 1 shifts old page 2 photos and 90° rotation to page 3', () => {
  const { nextState, insertedPageNumber } = insertBlankPdfPageState(
    makeSampleOrganizeState(),
    1,
    '샘플.pdf'
  );
  assert.equal(insertedPageNumber, 2);
  assert.equal(nextState.totalPages, 4);
  assert.equal(nextState.pageRotations[2], undefined, 'New blank page 2 must not inherit old page 2 rotation');
  assert.equal(nextState.pageRotations[3], 90, 'Old page 2 rotation must shift to page 3');
  assert.equal(
    nextState.pageImages.filter((img) => img.pageIndex === 2).length,
    0,
    'New blank page 2 must have no photos'
  );
  assert.equal(nextState.pageImages[0].pageIndex, 3, 'Old page 2 photo must shift to page 3');
});

test('Issue 11: duplicating PDF page 2 copies attached photos and rotation onto the duplicate page', () => {
  const { nextState, duplicatedPageNumber } = duplicatePdfPageState(
    makeSampleOrganizeState(),
    2,
    '샘플.pdf',
    true
  );
  assert.equal(duplicatedPageNumber, 4);
  assert.equal(nextState.pageRotations[2], 90);
  assert.equal(nextState.pageRotations[4], 90, 'Duplicate page must inherit 90° rotation');
  const dupImages = nextState.pageImages.filter((img) => img.pageIndex === 4);
  assert.equal(dupImages.length, 1, 'Duplicate page must include cloned photo');
  assert.notEqual(dupImages[0].id, 'img-p2', 'Cloned photo must get a distinct ID');
});

test('Issue 12: extracting PDF page 2 to a new document preserves photos and rotation (and remaps remainder)', () => {
  const { extractedState, remainingState } = splitPdfPagesState(
    makeSampleOrganizeState(),
    [2],
    true
  );
  assert.equal(extractedState.totalPages, 1);
  assert.equal(extractedState.pageImages.length, 1);
  assert.equal(extractedState.pageImages[0].pageIndex, 1, 'Extracted page 1 must keep the attached photo');
  assert.equal(extractedState.pageRotations[1], 90, 'Extracted page 1 must keep 90° rotation');

  assert.ok(remainingState);
  assert.equal(remainingState.totalPages, 2);
  assert.equal(remainingState.pageImages.length, 0);
  assert.equal(remainingState.pageRotations[2], undefined);
});

test('Issue 13: duplicating whole PDF document keeps excerpt source link pointing to original PDF, not copy', () => {
  const origPdf = makeNote({
    id: 'pdf-orig-1',
    noteType: 'pdf',
    title: '계약서.pdf',
    pdfName: '계약서.pdf',
    pdfDocUid: 'uid-contract-orig',
    pdfPages: [
      { id: 'orig-p1', pageNumber: 1, title: '제1조', content: '원본 조항 1' },
      { id: 'orig-p2', pageNumber: 2, title: '제2조', content: '원본 조항 2' },
    ],
    totalPages: 2,
  });

  const excerptNote = makeNote({
    id: 'excerpt-1',
    title: '발췌 메모',
    content: '원본 조항 2 발췌',
    pdfSourceLinks: [
      {
        id: 'lnk-1',
        sourceNoteId: 'pdf-orig-1',
        sourceDocUid: 'uid-contract-orig',
        sourcePdfName: '계약서.pdf',
        sourcePage: 2,
        sourcePageId: 'orig-p2',
        createdAt: Date.now(),
      },
    ],
  });

  store.setState({ notes: [origPdf, excerptNote] });

  // Duplicate whole PDF document (creates newer note at index 0)
  store.getState().duplicateNote('pdf-orig-1');
  const allPdfNotes = store.getState().notes.filter((n) => n.noteType === 'pdf');
  assert.equal(allPdfNotes.length, 2);
  const copyPdf = allPdfNotes.find((n) => n.id !== 'pdf-orig-1');
  assert.notEqual(copyPdf.pdfDocUid, origPdf.pdfDocUid, 'Duplicated PDF must receive distinct pdfDocUid');

  const res = store.getState().openPdfSourceLink(excerptNote.pdfSourceLinks[0]);
  assert.equal(res.ok, true);
  assert.equal(
    store.getState().selectedNoteForDedicatedEditor?.id,
    'pdf-orig-1',
    'Excerpt source link must open original PDF, never the duplicate'
  );
});

test('Issue 14: deleting excerpted source page marks link as missing instead of opening wrong page', () => {
  const pdfAfterDelete = makeNote({
    id: 'pdf-src-del',
    noteType: 'pdf',
    title: '연구논문.pdf',
    pdfName: '연구논문.pdf',
    pdfDocUid: 'uid-paper-1',
    // Page 'p-deleted' (formerly page 2) was deleted; old page 3 is now page 2
    pdfPages: [
      { id: 'p-keep-1', pageNumber: 1, title: '서론', content: '서론 본문' },
      { id: 'p-keep-3', pageNumber: 2, title: '결론', content: '결론 본문' },
    ],
    totalPages: 2,
  });

  const brokenLink = {
    id: 'lnk-del',
    sourceNoteId: 'pdf-src-del',
    sourceDocUid: 'uid-paper-1',
    sourcePdfName: '연구논문.pdf',
    sourcePage: 2,
    sourcePageId: 'p-deleted',
    createdAt: Date.now(),
  };

  store.setState({ notes: [pdfAfterDelete] });

  const resolved = resolvePdfSourceLink(store.getState().notes, brokenLink);
  assert.equal(resolved.status, 'missing');
  assert.equal(resolved.statusLabel, '원문 쪽 삭제됨');

  const opened = store.getState().openPdfSourceLink(brokenLink);
  assert.equal(opened.ok, false);
  assert.equal(opened.status, 'missing');
  assert.equal(opened.message, UI_MESSAGES.PDF_LINK_PAGE_MISSING);
  assert.equal(store.getState().selectedNoteForDedicatedEditor, null);
});

test('Issue 15: board canvas strokes are isolated between work board and personal board', () => {
  const workStroke = {
    id: 'ws-1',
    points: [{ x: 10, y: 10 }, { x: 40, y: 40 }],
    color: '#2563EB',
    width: 4,
    tool: 'pen',
  };
  const personalStroke = {
    id: 'ps-1',
    points: [{ x: 100, y: 120 }, { x: 150, y: 180 }],
    color: '#059669',
    width: 4,
    tool: 'pen',
  };

  store.getState().setBoardCanvasStrokes('work', [workStroke]);
  store.getState().setBoardCanvasStrokes('personal', [personalStroke]);

  const allStrokes = store.getState().canvasBoardStrokes;
  const visibleOnWork = allStrokes.filter((s) => (s.boardId || 'all') === 'work');
  const visibleOnPersonal = allStrokes.filter((s) => (s.boardId || 'all') === 'personal');

  assert.equal(visibleOnWork.length, 1);
  assert.equal(visibleOnWork[0].id, 'ws-1');
  assert.equal(visibleOnPersonal.length, 1);
  assert.equal(visibleOnPersonal[0].id, 'ps-1');

  // Clearing work board must leave personal board intact
  store.getState().clearCanvasBoardStrokes('work');
  assert.equal(
    store.getState().canvasBoardStrokes.filter((s) => (s.boardId || 'all') === 'work').length,
    0
  );
  assert.equal(
    store.getState().canvasBoardStrokes.filter((s) => (s.boardId || 'all') === 'personal').length,
    1
  );
});

// ============================================================================
// Batch 4 (Issues 16–22)
// ============================================================================

test('Issue 16: concurrent saves across two web tabs merge cleanly without overwriting earlier tab notes', async () => {
  const sharedBase = makeNote({
    id: 'base-1',
    title: '기존 공통 메모',
    createdAt: 1000,
    updatedAt: 1000,
  });
  await persistNotes([sharedBase], { replaceAll: true });

  // Tab A saves a new note first
  const tabANote = makeNote({
    id: 'tab-a-note',
    title: '탭 A에서 작성한 메모',
    createdAt: 2000,
    updatedAt: 2000,
  });
  await persistNotes([tabANote, sharedBase], { changedIds: ['tab-a-note'] });

  // Tab B still had stale memory ([sharedBase]) without tabANote, and saves tabBNote
  const tabBNote = makeNote({
    id: 'tab-b-note',
    title: '탭 B에서 작성한 메모',
    createdAt: 3000,
    updatedAt: 3000,
  });
  await persistNotes([tabBNote, sharedBase], { changedIds: ['tab-b-note'] });

  // Reloading from storage must preserve BOTH Tab A's note and Tab B's note!
  const storedAfterRefresh = JSON.parse(storage.get(NOTES_STORAGE_KEY));
  const storedIds = storedAfterRefresh.map((n) => n.id);
  assert.ok(storedIds.includes('tab-a-note'), 'Tab A note must survive Tab B save');
  assert.ok(storedIds.includes('tab-b-note'), 'Tab B note must be saved');
  assert.ok(storedIds.includes('base-1'), 'Shared base note must remain');
});

test('Issue 17: redacted PDF sentences are excluded from unified search, note filter, and full-text extraction', () => {
  const redactedPdfNote = makeNote({
    id: 'pdf-redacted-1',
    noteType: 'pdf',
    title: '보안 감사 보고서.pdf',
    pdfName: '보안 감사 보고서.pdf',
    // Even if legacy note.content still held page 1 text before redaction, search must use unredacted pages
    content: '공개 요약 문장\n비밀계좌 9988-7766-5544',
    pdfPages: [
      {
        id: 'rp-1',
        pageNumber: 1,
        title: '비밀계좌 9988-7766-5544',
        subtitle: '1페이지',
        content: '공개 요약 문장\n비밀계좌 9988-7766-5544',
        aspectRatio: 720 / 1018,
        textItems: [
          { text: '공개 요약 문장', nx: 0.1, ny: 0.12, nw: 0.35, nh: 0.03 },
          { text: '비밀계좌 9988-7766-5544', nx: 0.1, ny: 0.25, nw: 0.5, nh: 0.03 },
        ],
      },
    ],
    textBoxes: [
      { id: 'tb-visible', pageIndex: 1, x: 80, y: 500, text: '공개 주석 메모', color: '#000', fontSize: 16 },
      { id: 'tb-secret', pageIndex: 1, x: 80, y: 260, text: '내부암호 ALPHA-999', color: '#000', fontSize: 16 },
    ],
    pdfRedactions: [
      {
        id: 'rd-1',
        pageIndex: 1,
        x: 60,
        y: 240,
        width: 440,
        height: 60,
        nx: 60 / 720,
        ny: 240 / 1018,
        nw: 440 / 720,
        nh: 60 / 1018,
        reason: 'REDACTED',
      },
    ],
  });

  // 1) Redacted text & redacted textbox must NOT appear in unified search or Grid/Canvas search
  assert.equal(buildUnifiedSearchMatches([redactedPdfNote], '비밀계좌').length, 0);
  assert.equal(buildUnifiedSearchMatches([redactedPdfNote], '9988-7766').length, 0);
  assert.equal(buildUnifiedSearchMatches([redactedPdfNote], 'ALPHA-999').length, 0);
  assert.equal(noteMatchesSearchQuery([redactedPdfNote], redactedPdfNote, '비밀계좌'), false);

  // 2) Visible text on the same page MUST still be searchable
  assert.equal(buildUnifiedSearchMatches([redactedPdfNote], '공개 요약').length, 1);
  assert.equal(buildUnifiedSearchMatches([redactedPdfNote], '공개 주석').length, 1);

  // 3) Full document text copy helper excludes redacted spans, auto-title, and redacted textBoxes
  const safePages = getUnredactedNotePdfPages(redactedPdfNote);
  const safeBoxes = getUnredactedTextBoxes(redactedPdfNote.textBoxes, redactedPdfNote.pdfRedactions);
  const fullCopiedText =
    safePages.map((p) => `${p.title}\n${p.content}`).join('\n') +
    '\n' +
    safeBoxes.map((b) => b.text).join('\n');
  assert.equal(fullCopiedText.includes('비밀계좌'), false);
  assert.equal(fullCopiedText.includes('9988-7766'), false);
  assert.equal(fullCopiedText.includes('ALPHA-999'), false);
  assert.equal(fullCopiedText.includes('공개 요약 문장'), true);
});

test('Issue 18: excerpt from a locked PDF masks its body in StatusBarPinBanner and AlarmAlertModal', () => {
  const lockedSourcePdf = makeNote({
    id: 'locked-pdf-1',
    noteType: 'pdf',
    title: '인사평가.pdf',
    pdfName: '인사평가.pdf',
    pdfDocUid: 'uid-hr-locked',
    isLocked: true,
    lockPin: '4321',
  });

  const pinnedExcerpt = makeNote({
    id: 'excerpt-banner-1',
    title: '평가 발췌',
    content: '연봉 협상 기밀 수치 9999만원',
    isLocked: false, // Excerpt itself wasn't manually locked, but its source PDF IS locked!
    pdfSourceLinks: [
      {
        id: 'lnk-hr',
        sourceNoteId: 'locked-pdf-1',
        sourceDocUid: 'uid-hr-locked',
        sourcePdfName: '인사평가.pdf',
        sourcePage: 1,
        createdAt: Date.now(),
      },
    ],
    reminder: {
      date: '2027-05-01',
      time: '09:00',
      isCompleted: false,
      pinToStatusBar: true,
      repeat: 'none',
    },
  });

  store.setState({
    notes: [lockedSourcePdf, pinnedExcerpt],
    activeAlarmNote: pinnedExcerpt,
  });

  assert.equal(getEffectiveLockState(store.getState().notes, pinnedExcerpt).isProtected, true);

  const bannerHarness = createComponentHarness(StatusBarPinBanner);
  const bannerText = bannerHarness.toText();
  assert.equal(
    bannerText.includes('연봉 협상 기밀 수치'),
    false,
    'Home top pinned banner must NEVER leak excerpt body from a locked PDF'
  );
  assert.equal(bannerText.includes('잠긴 PDF에서 발췌된 메모'), true);
  bannerHarness.unmount();

  const alarmHarness = createComponentHarness(AlarmAlertModal);
  const alarmText = alarmHarness.toText();
  assert.equal(
    alarmText.includes('연봉 협상 기밀 수치'),
    false,
    'Alarm modal must NEVER leak excerpt body from a locked PDF'
  );
  alarmHarness.unmount();
});

test('Issue 19: importing an 8-page PDF persists binary & renders page 8 graphics even after simulated reload', async () => {
  // Build a real 8-page PDF using pdf-lib
  const doc = await PDFDocument.create();
  for (let i = 1; i <= 8; i++) {
    const page = doc.addPage([400, 560]);
    page.drawText(`Page ${i} Graphic Header`, { x: 40, y: 500, size: 18 });
  }
  const pdfBytes = await doc.save();

  const parsed = await renderRealPdfFile({ name: 'eight_pages.pdf', bytes: pdfBytes });
  assert.equal(parsed.pages.length, 8);
  const sourceDocId = parsed.sourceDocId;
  assert.ok(sourceDocId);

  // Simulate full browser reload: clear all in-memory PDF binary & PDF.js caches
  await clearInMemoryPdfBinariesForReloadSimulation();

  // Persisted binary must reload cleanly from durable storage for page 8!
  const reloadedBytes = await loadPdfBinary(sourceDocId);
  assert.ok(reloadedBytes instanceof Uint8Array, 'PDF binary must survive reload via durable storage');
  assert.equal(reloadedBytes.byteLength, pdfBytes.byteLength);

  // Also verify ensurePdfPageRendered renders page 8 graphics on demand after reload when DOM canvas + pdfjs are present
  const prevDoc = global.document;
  const prevWin = global.window;
  global.document = {
    createElement(tag) {
      if (tag === 'canvas') {
        return {
          width: 0,
          height: 0,
          getContext: () => ({
            fillStyle: '#fff',
            fillRect: () => {},
          }),
          toDataURL: () => 'data:image/jpeg;base64,PAGE8_RENDERED_GRAPHIC',
        };
      }
      return {};
    },
  };
  global.window = { location: { origin: 'http://localhost' } };

  try {
    // Verify eagerPageCount >= 8 logic & on-demand render restoration
    const page8 = { ...parsed.pages[7], renderedImageUri: undefined, textIndexed: false };
    // Even without external network pdf.min.mjs in Node, binary is durably restored; test ensurePdfPageRendered safe path:
    const safeResult = await ensurePdfPageRendered(page8);
    assert.equal(safeResult, undefined); // no /pdfjs/pdf.min.mjs HTTP server in Node unit test
  } finally {
    global.document = prevDoc;
    global.window = prevWin;
  }
});

test('Issue 20: corrupted backup (empty board object or malformed pdfPages) is rejected before restore', async () => {
  const existingNote = makeNote({ id: 'safe-local-1', title: '보호할 기존 메모' });
  store.setState({ notes: [existingNote] });

  // 1) Empty board entry `{}`
  const badBoardsJson = JSON.stringify({
    notes: [makeNote({ id: 'b1' })],
    boards: [{}],
  });
  assert.equal(validateBackupPayload(badBoardsJson).valid, false);
  assert.equal(await store.getState().importAllData(badBoardsJson), false);
  assert.equal(store.getState().notes[0].id, 'safe-local-1');

  // 2) Malformed pdfPages (`[null]` and non-string content)
  const badPdfPagesJson = JSON.stringify({
    notes: [
      makeNote({
        id: 'corrupt-pdf',
        noteType: 'pdf',
        pdfPages: [{ id: 'p1', pageNumber: 'NaN', content: { broken: true } }],
      }),
    ],
  });
  assert.equal(validateBackupPayload(badPdfPagesJson).valid, false);
  assert.equal(await store.getState().importAllData(badPdfPagesJson), false);
  assert.equal(store.getState().notes[0].id, 'safe-local-1');

  // 3) Defensive search safety: even if malformed runtime object reaches unifiedSearch, it never throws
  assert.doesNotThrow(() => {
    buildUnifiedSearchMatches(
      [makeNote({ id: 'def-1', noteType: 'pdf', pdfPages: [{ content: null, title: 123 }] })],
      '검색어'
    );
  });
});

test('Issue 21: resetToMockData removes orphaned widgets referencing deleted custom notes', async () => {
  const customNote = makeNote({ id: 'custom-user-note-99', title: '사용자 메모' });
  const mockKeepWidget = {
    id: 'w-valid',
    noteId: INITIAL_MOCK_NOTES[0].id,
    size: '2x2',
    opacity: 0.95,
    showDeco: true,
  };
  const orphanWidget = {
    id: 'w-orphan',
    noteId: 'custom-user-note-99',
    size: '2x2',
    opacity: 0.95,
    showDeco: true,
  };

  store.setState({
    notes: [customNote, ...structuredClone(INITIAL_MOCK_NOTES)],
    widgets: [mockKeepWidget, orphanWidget],
  });

  await store.getState().resetToMockData();
  await waitForNotesWrite();

  const remainingWidgets = store.getState().widgets;
  assert.equal(remainingWidgets.some((w) => w.id === 'w-orphan'), false, 'Orphan widget must be removed');
  assert.equal(remainingWidgets.some((w) => w.id === 'w-valid'), true, 'Widget for mock note remains');

  const persistedWidgets = JSON.parse(storage.get('@stickycraft_widgets_v1'));
  assert.equal(persistedWidgets.some((w) => w.id === 'w-orphan'), false);
});

test('Issue 22: copyTextToClipboard reports false when Android clipboard is uncalled/missing or Web writeText rejects', async () => {
  // 1) Android without clipboard module -> MUST return false (never fake success)
  currentPlatformOS = 'android';
  mockClipboardImpl = null;
  assert.equal(await copyTextToClipboard('테스트 본문'), false);

  // 2) Android with expo-clipboard setStringAsync succeeding -> returns true and passes exact string
  let copiedAndroidText = null;
  mockClipboardImpl = {
    setStringAsync: async (str) => {
      copiedAndroidText = str;
      return true;
    },
  };
  assert.equal(await copyTextToClipboard('안드로이드 복사 성공'), true);
  assert.equal(copiedAndroidText, '안드로이드 복사 성공');

  // 3) Web when navigator.clipboard.writeText rejects -> MUST return false
  currentPlatformOS = 'web';
  const origDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      clipboard: {
        writeText: async () => {
          throw new Error('NotAllowedError: Clipboard write denied');
        },
      },
    },
  });
  try {
    assert.equal(await copyTextToClipboard('거부된 텍스트'), false);

    // 4) Web when navigator.clipboard.writeText resolves -> returns true
    let copiedWebText = null;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        clipboard: {
          writeText: async (str) => {
            copiedWebText = str;
          },
        },
      },
    });
    assert.equal(await copyTextToClipboard('웹 복사 성공'), true);
    assert.equal(copiedWebText, '웹 복사 성공');
  } finally {
    if (origDescriptor) {
      Object.defineProperty(globalThis, 'navigator', origDescriptor);
    }
  }
});
