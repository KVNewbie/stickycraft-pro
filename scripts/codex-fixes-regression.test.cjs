const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const vm = require('node:vm');
const ts = require('typescript');
const { PDFDocument, StandardFonts, degrees } = require('pdf-lib');

const projectRoot = path.resolve(__dirname, '..');

function compileTs(filePath) {
  const src = fs.readFileSync(filePath, 'utf8');
  return ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
      jsx: ts.JsxEmit.React,
    },
    fileName: filePath,
  }).outputText;
}

function loadIsolatedNotePersistence({ adapter, platformOS = 'web', navigatorObj, localStorageMap }) {
  const filePath = path.join(projectRoot, 'src/utils/notePersistence.ts');
  const code = compileTs(filePath);
  const mod = { exports: {} };
  const localRequire = (id) => {
    if (id === '@react-native-async-storage/async-storage') return adapter;
    if (id === 'react-native') return { Platform: { OS: platformOS } };
    throw new Error(`Unexpected import in notePersistence test: ${id}`);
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

test('P0-1: Web Locks serialize concurrent tab saves and prevent permanent-delete resurrection', async () => {
  const storage = new Map();
  let getCalls = 0;
  let releaseFirstRead;
  const firstReadPending = new Promise((r) => {
    releaseFirstRead = r;
  });

  const adapter = {
    async getItem(key) {
      if (key === '@stickycraft_notes_v1') {
        getCalls++;
        if (getCalls === 1) {
          // Even if async storage read takes a turn, lock must prevent Tab B from reading stale state concurrently
          await firstReadPending;
        }
      }
      return storage.get(key) ?? null;
    },
    async setItem(key, val) {
      storage.set(key, val);
    },
  };

  // Shared in-memory Web Locks implementation simulating browser navigator.locks
  const lockQueues = new Map();
  const sharedNavigator = {
    locks: {
      request(name, fn) {
        const prev = lockQueues.get(name) || Promise.resolve();
        const next = prev.catch(() => {}).then(() => fn());
        lockQueues.set(name, next);
        return next;
      },
    },
  };

  const baseNote = {
    id: 'base-1',
    title: '공통',
    content: '초기',
    color: 'yellow',
    decoStyle: 'minimal',
    images: [],
    checklist: [],
    tags: [],
    isPinned: false,
    isLocked: false,
    boardId: 'all',
    createdAt: 100,
    updatedAt: 100,
  };
  const deletedTarget = { ...baseNote, id: 'del-2', title: '삭제대상', createdAt: 150, updatedAt: 150 };
  storage.set('@stickycraft_notes_v1', JSON.stringify([baseNote, deletedTarget]));

  const tabA = loadIsolatedNotePersistence({ adapter, navigatorObj: sharedNavigator });
  const tabB = loadIsolatedNotePersistence({ adapter, navigatorObj: sharedNavigator });

  // Concurrent writes from Tab A (adds note-a) and Tab B (adds note-b)
  const noteA = { ...baseNote, id: 'note-a', title: '탭A', createdAt: 200, updatedAt: 200 };
  const noteB = { ...baseNote, id: 'note-b', title: '탭B', createdAt: 300, updatedAt: 300 };

  const pA = tabA.persistNotes([noteA, baseNote, deletedTarget], { changedIds: ['note-a'] });
  const pB = tabB.persistNotes([noteB, baseNote, deletedTarget], { changedIds: ['note-b'] });
  releaseFirstRead();
  await Promise.all([pA, pB]);

  const afterConcurrentIds = JSON.parse(storage.get('@stickycraft_notes_v1')).map((n) => n.id);
  assert.ok(afterConcurrentIds.includes('note-a'), 'Tab A note must survive concurrent Tab B write');
  assert.ok(afterConcurrentIds.includes('note-b'), 'Tab B note must survive concurrent Tab A write');

  // Now Tab A permanently deletes del-2
  await tabA.persistNotes([noteA, noteB, baseNote], { removedIds: ['del-2'] });

  // Tab B still has del-2 in its stale state and edits baseNote
  await tabB.persistNotes(
    [{ ...baseNote, content: '탭B 수정', updatedAt: 500 }, deletedTarget, noteB],
    { changedIds: ['base-1'] }
  );

  const afterDeleteIds = JSON.parse(storage.get('@stickycraft_notes_v1')).map((n) => n.id);
  assert.equal(afterDeleteIds.includes('del-2'), false, 'Permanently deleted note must not resurrect');
  assert.ok(afterDeleteIds.includes('base-1'));
  assert.ok(afterDeleteIds.includes('note-a'));
  assert.ok(afterDeleteIds.includes('note-b'));

  // Deleting the very last note leaving [] on disk must also not resurrect on stale edit
  await tabA.persistNotes([], { removedIds: ['base-1', 'note-a', 'note-b'] });
  assert.deepEqual(JSON.parse(storage.get('@stickycraft_notes_v1')), []);
  await tabB.persistNotes([deletedTarget, { ...noteB, content: 'stale' }], { changedIds: [] });
  assert.deepEqual(JSON.parse(storage.get('@stickycraft_notes_v1')), []);

  // Fallback localStorage cooperative lock when navigator.locks is unavailable
  const sharedLs = new Map();
  const storage2 = new Map();
  storage2.set('@stickycraft_notes_v1', JSON.stringify([baseNote]));
  let lsReads = 0;
  let releaseLsRead;
  const lsReadGate = new Promise((r) => {
    releaseLsRead = r;
  });
  const adapterLs = {
    async getItem(key) {
      if (key === '@stickycraft_notes_v1') {
        lsReads++;
        if (lsReads === 1) await lsReadGate;
      }
      return storage2.get(key) ?? null;
    },
    async setItem(key, val) {
      storage2.set(key, val);
    },
  };
  const lsTabA = loadIsolatedNotePersistence({
    adapter: adapterLs,
    localStorageMap: sharedLs,
  });
  const lsTabB = loadIsolatedNotePersistence({
    adapter: adapterLs,
    localStorageMap: sharedLs,
  });
  const fA = lsTabA.persistNotes([noteA, baseNote], { changedIds: ['note-a'] });
  const fB = lsTabB.persistNotes([noteB, baseNote], { changedIds: ['note-b'] });
  releaseLsRead();
  await Promise.all([fA, fB]);
  const lsIds = JSON.parse(storage2.get('@stickycraft_notes_v1')).map((n) => n.id);
  assert.ok(lsIds.includes('note-a') && lsIds.includes('note-b'), 'localStorage fallback lock must serialize tabs');
});

test('P2-2: Native persistNotes skips redundant disk re-read on consecutive autosaves', async () => {
  const storage = new Map();
  let noteReadCount = 0;
  const adapter = {
    async getItem(key) {
      if (key === '@stickycraft_notes_v1') noteReadCount++;
      return storage.get(key) ?? null;
    },
    async setItem(key, val) {
      storage.set(key, val);
    },
  };

  const nativeMod = loadIsolatedNotePersistence({ adapter, platformOS: 'android' });
  const n1 = { id: 'n1', title: '1', content: 'a', createdAt: 1, updatedAt: 1 };
  const n2 = { id: 'n2', title: '2', content: 'b', createdAt: 2, updatedAt: 2 };
  storage.set('@stickycraft_notes_v1', JSON.stringify([n1, n2]));

  await nativeMod.persistNotes([{ ...n1, content: 'a1', updatedAt: 10 }, n2], { changedIds: ['n1'] });
  assert.equal(noteReadCount, 1);

  await nativeMod.persistNotes([{ ...n1, content: 'a2', updatedAt: 20 }, n2], { changedIds: ['n1'] });
  await nativeMod.persistNotes([{ ...n1, content: 'a3', updatedAt: 30 }, n2], { changedIds: ['n1'] });
  assert.equal(noteReadCount, 1, 'Subsequent native autosaves must skip redundant full storage reads');
  assert.equal(JSON.parse(storage.get('@stickycraft_notes_v1'))[0].content, 'a3');
});

test('P2-1: Native audio playback disposes cleanly and deletes temp file across init races', async () => {
  const audioFilePath = path.join(projectRoot, 'src/utils/audioRecorder.ts');
  const code = compileTs(audioFilePath);

  let startWrite;
  let finishWrite;
  const writeStarted = new Promise((r) => {
    startWrite = r;
  });
  const writeBlocked = new Promise((r) => {
    finishWrite = r;
  });
  let deletedFiles = [];
  let unloadCount = 0;
  let createCalls = 0;

  const fsMock = {
    cacheDirectory: 'file:///cache/',
    EncodingType: { Base64: 'base64' },
    async writeAsStringAsync(target) {
      startWrite(target);
      await writeBlocked;
    },
    async deleteAsync(target) {
      deletedFiles.push(target);
    },
  };
  const avMock = {
    Audio: {
      setAudioModeAsync: async () => {},
      Sound: {
        async createAsync() {
          createCalls++;
          return { sound: { unloadAsync: async () => { unloadCount++; } } };
        },
      },
    },
  };

  const mod = { exports: {} };
  const localRequire = (id) => {
    if (id === 'react-native') return { Platform: { OS: 'android' } };
    if (id === '../constants/messages') return { UI_MESSAGES: { AUDIO_PLAYBACK_FAILED: 'err' } };
    if (id === 'expo-av') return avMock;
    if (id === 'expo-file-system/legacy') return fsMock;
    if (id === 'expo-file-system') return fsMock;
    return {};
  };
  vm.runInNewContext(`(function(exports, require, module) {\n${code}\n})`, {
    module: mod,
    exports: mod.exports,
    require: localRequire,
    console,
    Date,
    Math,
    Promise,
    Error,
    setTimeout,
    clearTimeout,
  })(mod.exports, localRequire, mod);

  // Case A: dispose called while temp file write is in progress
  const p1 = mod.exports.createCrossPlatformAudioPlayer('data:audio/webm;base64,AA==');
  const play1 = p1.play();
  const writtenPath = await writeStarted;
  p1.dispose();
  finishWrite();
  assert.equal(await play1, false);
  assert.equal(createCalls, 0, 'Should not call Sound.createAsync after dispose');
  assert.deepEqual(deletedFiles, [writtenPath], 'Temp file written before dispose must be deleted');

  // Case B: dispose called while Sound.createAsync is in flight
  deletedFiles = [];
  let startCreate;
  let finishCreate;
  const createStarted = new Promise((r) => {
    startCreate = r;
  });
  const createBlocked = new Promise((r) => {
    finishCreate = r;
  });
  fsMock.writeAsStringAsync = async () => {};
  avMock.Audio.Sound.createAsync = async () => {
    startCreate();
    await createBlocked;
    return { sound: { unloadAsync: async () => { unloadCount++; } } };
  };

  const p2 = mod.exports.createCrossPlatformAudioPlayer('data:audio/m4a;base64,AA==');
  const play2 = p2.play();
  await createStarted;
  p2.dispose();
  finishCreate();
  assert.equal(await play2, false);
  assert.equal(unloadCount, 1, 'Late-created sound must be unloaded');
  assert.equal(deletedFiles.length >= 1, true, 'Temp cache file must be cleaned up after unload');
});

test('P1-2: extractPageTextAndSpans respects PDF rotation (90/270) and non-zero CropBox origins', async () => {
  const pdfEnginePath = path.join(projectRoot, 'src/utils/pdfEngine.ts');
  const source = fs.readFileSync(pdfEnginePath, 'utf8');
  const compiled = ts.transpileModule(
    `${source}\nexport { extractPageTextAndSpans as __testExtractPageTextAndSpans };`,
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
      fileName: pdfEnginePath,
    }
  ).outputText;

  const mod = { exports: {} };
  const localRequire = (id) => {
    if (id === 'react-native') return { Platform: { OS: 'web' } };
    if (id === '@react-native-async-storage/async-storage') return { getItem: async () => null, setItem: async () => {} };
    if (id === 'pdf-lib') return require('pdf-lib');
    if (id === '../constants/messages') return { UI_MESSAGES: {} };
    if (id === './pdfBinaryStore') return {};
    if (id === './pdfMarginExport') return {};
    return {};
  };
  vm.runInNewContext(`(function(exports, require, module) {\n${compiled}\n})`, {
    module: mod,
    exports: mod.exports,
    require: localRequire,
    console,
    Math,
    Array,
    Number,
    String,
    Set,
    Map,
    Promise,
  })(mod.exports, localRequire, mod);

  const extract = mod.exports.__testExtractPageTextAndSpans;
  const pdfjs = await import('../node_modules/pdfjs-dist/legacy/build/pdf.mjs');

  // 1) Non-zero CropBox [50, 100, 450, 700] -> width 400, height 600; text at (100, 650) should sit near x=50/400=0.125, y~0.055
  const docCrop = await PDFDocument.create();
  const pageCrop = docCrop.addPage([500, 800]);
  const font1 = await docCrop.embedFont(StandardFonts.Helvetica);
  pageCrop.drawText('CROP_CHECK', { x: 100, y: 650, size: 20, font: font1 });
  pageCrop.setCropBox(50, 100, 400, 600);
  const pCropDoc = await pdfjs.getDocument({ data: new Uint8Array(await docCrop.save()), verbosity: 0 }).promise;
  const pCrop = await pCropDoc.getPage(1);
  const vpCrop = pCrop.getViewport({ scale: 1.0 });
  const resCrop = await extract(pCrop, vpCrop.width, vpCrop.height, vpCrop.transform);
  assert.equal(resCrop.textItems.length, 1);
  assert.ok(Math.abs(resCrop.textItems[0].nx - 50 / 400) < 0.02, `Expected nx~0.125, got ${resCrop.textItems[0].nx}`);
  assert.ok(Math.abs(resCrop.textItems[0].ny - (700 - 650 - 17) / 600) < 0.02, `Expected ny~0.055, got ${resCrop.textItems[0].ny}`);

  // 2) 90-degree rotated page [500, 800] -> viewport [800, 500], text at (100, 650) maps near nx ~ 650/800 = 0.8125, ny ~ 100/500 = 0.2
  const docRot = await PDFDocument.create();
  const pageRot = docRot.addPage([500, 800]);
  const font2 = await docRot.embedFont(StandardFonts.Helvetica);
  pageRot.drawText('ROT_90', { x: 100, y: 650, size: 20, font: font2 });
  pageRot.setRotation(degrees(90));
  const pRotDoc = await pdfjs.getDocument({ data: new Uint8Array(await docRot.save()), verbosity: 0 }).promise;
  const pRot = await pRotDoc.getPage(1);
  const vpRot = pRot.getViewport({ scale: 1.0 });
  const resRot = await extract(pRot, vpRot.width, vpRot.height, vpRot.transform);
  assert.equal(resRot.textItems.length, 1);
  assert.ok(resRot.textItems[0].nx > 0.78 && resRot.textItems[0].nx < 0.86, `Expected rotated nx~0.81, got ${resRot.textItems[0].nx}`);
  assert.ok(resRot.textItems[0].ny >= 0.18 && resRot.textItems[0].ny < 0.25, `Expected rotated ny~0.20, got ${resRot.textItems[0].ny}`);
});

test('P2-4: PatchedTextDecoder preserves native web TextDecoder and fixes DataView bounds & windows-1252 in Hermes fallback', () => {
  const indexSrc = fs.readFileSync(path.join(projectRoot, 'index.ts'), 'utf8');
  const polyfillOnly = indexSrc.split("import { registerRootComponent }")[0];
  const js = ts.transpileModule(polyfillOnly, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;

  // Case A: Native TextDecoder already supports latin1 & windows-1252 -> must NOT overwrite global TextDecoder
  const NativeDecoder = globalThis.TextDecoder;
  const webCtx = { TextDecoder: NativeDecoder, globalThis: null, ArrayBuffer, Uint8Array, String, Set, Array, Math };
  webCtx.globalThis = webCtx;
  vm.runInNewContext(js, webCtx);
  assert.equal(webCtx.TextDecoder, NativeDecoder, 'Must not overwrite capable native TextDecoder');

  // Case B: Hermes-like TextDecoder throwing on latin1/windows-1252 -> must handle DataView byteOffset/byteLength & 0x80 -> €
  class HermesMockDecoder {
    constructor(label) {
      if (label === 'latin1' || label === 'windows-1252') throw new RangeError('Unsupported');
    }
    decode() {
      return '';
    }
  }
  const hermesCtx = { TextDecoder: HermesMockDecoder, globalThis: null, ArrayBuffer, Uint8Array, String, Set, Array, Math };
  hermesCtx.globalThis = hermesCtx;
  vm.runInNewContext(js, hermesCtx);

  const buf = new Uint8Array([0x41, 0x80, 0x42, 0x43, 0x44]).buffer;
  const sliceView = new DataView(buf, 1, 2); // [0x80, 0x42] -> "€B"
  const decWin = new hermesCtx.TextDecoder('windows-1252');
  assert.equal(decWin.decode(sliceView), '€B');
});

test('P2-3: GridView uses FlatList virtualization for list and grid layouts', () => {
  const gridSrc = fs.readFileSync(path.join(projectRoot, 'src/components/GridView.tsx'), 'utf8');
  assert.ok(gridSrc.includes('<FlatList'), 'GridView should render primary notes inside a virtualized FlatList');
  assert.ok(gridSrc.includes('virtualNoteRows'), 'GridView should build virtualized row items');
});

test('P1-1: hydratePdfPagesInBackground preserves pageId/source metadata across mixed PDFs', async () => {
  const pdfEnginePath = path.join(projectRoot, 'src/utils/pdfEngine.ts');
  const source = fs.readFileSync(pdfEnginePath, 'utf8');

  const docA = await PDFDocument.create();
  docA.addPage([400, 600]);
  const docB = await PDFDocument.create();
  docB.addPage([500, 700]);
  const bytesA = new Uint8Array(await docA.save());
  const bytesB = new Uint8Array(await docB.save());
  const pdfjs = await import('../node_modules/pdfjs-dist/legacy/build/pdf.mjs');

  const localRequire = (id) => {
    if (id === 'react-native') return { Platform: { OS: 'web' } };
    if (id === '@react-native-async-storage/async-storage') return { getItem: async () => null, setItem: async () => {} };
    if (id === 'expo-file-system/legacy' || id === 'expo-sharing') return {};
    if (id === 'pdf-lib/dist/pdf-lib.min.js' || id === 'pdf-lib') return require('pdf-lib');
    if (id === '../constants/uiMessages') return { UI_MESSAGES: {} };
    if (id === './pdfRedaction' || id === './richTextFormatting' || id === './pdfMarginExport') return {};
    return {};
  };

  const pDocA = await pdfjs.getDocument({ data: bytesA, verbosity: 0 }).promise;
  const pDocB = await pdfjs.getDocument({ data: bytesB, verbosity: 0 }).promise;
  const compiledSeeded = ts.transpileModule(
    `${source}\nexport function __seedDocs(a, b, ba, bb) { pdfBinaryRegistry.set('docA', ba); pdfBinaryRegistry.set('docB', bb); pdfJsDocCache.set('docA', Promise.resolve(a)); pdfJsDocCache.set('docB', Promise.resolve(b)); }`,
    {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
      fileName: pdfEnginePath,
    }
  ).outputText;
  const mod2 = { exports: {} };
  vm.runInNewContext(`(function(exports, require, module) {\n${compiledSeeded}\n})`, {
    module: mod2,
    exports: mod2.exports,
    require: localRequire,
    console,
    Math,
    Array,
    Number,
    String,
    Set,
    Map,
    Promise,
    Date,
    Uint8Array,
    setTimeout,
    clearTimeout,
    document: {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => null,
      }),
    },
    window: { location: { origin: 'http://localhost' } },
  })(mod2.exports, localRequire, mod2);
  mod2.exports.__seedDocs(pDocA, pDocB, bytesA, bytesB);

  const batches = [];
  await mod2.exports.hydratePdfPagesInBackground(
    'docA',
    [
      { id: 'page-a-1', pageNumber: 1, title: 'A1', subtitle: '', content: '', sourceDocId: 'docA', sourcePageNumber: 1, textIndexed: false },
      { id: 'page-b-1', pageNumber: 2, title: 'B1', subtitle: '', content: '', sourceDocId: 'docB', sourcePageNumber: 1, textIndexed: false },
    ],
    (updates) => batches.push(...updates)
  );

  assert.equal(batches.length, 2);
  assert.deepEqual(
    batches.map((b) => ({ pageId: b.pageId, sourceDocId: b.sourceDocId, sourcePageNumber: b.sourcePageNumber })),
    [
      { pageId: 'page-a-1', sourceDocId: 'docA', sourcePageNumber: 1 },
      { pageId: 'page-b-1', sourceDocId: 'docB', sourcePageNumber: 1 },
    ]
  );
});
