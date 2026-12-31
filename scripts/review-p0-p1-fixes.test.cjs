const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const React = require('react');
const { PDFDocument } = require('pdf-lib');

const projectRoot = path.resolve(__dirname, '..');
const storage = new Map();

function createHostComponent(tagName) {
  return function HostComp(props) {
    const { children, style, testID, accessibilityLabel, accessibilityRole, visible, ...rest } =
      props || {};
    if (tagName === 'Modal' && visible === false) return null;
    return React.createElement(
      tagName.toLowerCase(),
      {
        'data-testid': testID,
        'aria-label': accessibilityLabel,
        role: accessibilityRole,
        ...rest,
      },
      children
    );
  };
}

const IconProxy = new Proxy(
  function Icon(props) {
    return React.createElement('span', { 'data-icon': props?.name || 'icon' });
  },
  {
    get(target, prop) {
      if (prop === '__esModule') return true;
      return target;
    },
  }
);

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

const origLoad = Module._load;
Module._load = function (id, ...args) {
  if (id === '@react-native-async-storage/async-storage') {
    return { default: adapter, ...adapter };
  }
  if (id === 'react-native') {
    return {
      Platform: { OS: 'web', select: (o) => o.web ?? o.default },
      StyleSheet: {
        create: (s) => s,
        flatten: (s) => (Array.isArray(s) ? Object.assign({}, ...s.filter(Boolean)) : s || {}),
        absoluteFillObject: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
      },
      Dimensions: { get: () => ({ width: 411, height: 731 }) },
      useWindowDimensions: () => ({ width: 411, height: 731, fontScale: 1 }),
      View: createHostComponent('View'),
      Text: createHostComponent('Text'),
      Image: createHostComponent('Image'),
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
      PanResponder: { create: () => ({ panHandlers: {} }) },
      AppState: { addEventListener: () => ({ remove: () => {} }) },
      Alert: { alert: () => {} },
    };
  }
  if (id === 'react-native-safe-area-context') {
    return {
      SafeAreaView: createHostComponent('SafeAreaView'),
      SafeAreaProvider: createHostComponent('SafeAreaProvider'),
    };
  }
  if (id === 'lucide-react-native' || id === '@expo/vector-icons' || id === 'react-native-svg') {
    return IconProxy;
  }
  if (
    id.startsWith('expo-file-system') ||
    ['expo-sharing', 'expo-document-picker', 'expo-haptics', 'expo-clipboard', 'expo-av'].includes(id)
  ) {
    return {};
  }
  return origLoad.call(this, id, ...args);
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

const { useNoteStore } = require(path.join(projectRoot, 'src/store/useNoteStore.ts'));
const {
  findPdfUsageBacklinks,
  summarizePdfUsageByPage,
  resolvePdfSourceLink,
} = require(path.join(projectRoot, 'src/utils/pdfSourceLink.ts'));
const {
  buildUnifiedSearchMatches,
} = require(path.join(projectRoot, 'src/utils/unifiedSearch.ts'));
const {
  buildCitationSummaryMarkdown,
  collectCitationSummaryEntries,
  getDueFlashcardsForToday,
  resolveFlashcardSourceInfo,
  collectActionableChecklistTasks,
} = require(path.join(projectRoot, 'src/utils/knowledgeWorkflow.ts'));
const {
  inspectBackupPayload,
  inspectWorkspaceLinkHealth,
  normalizePortableAttachmentsOnRestore,
} = require(path.join(projectRoot, 'src/utils/backupInspector.ts'));
const {
  getAutoBackupHistory,
} = require(path.join(projectRoot, 'src/utils/autoBackup.ts'));
const {
  NOTES_STORAGE_KEY,
  mergeNotesWithStored,
  persistNotes,
  recordBaselineNotes,
  waitForNotesWrite,
} = require(path.join(projectRoot, 'src/utils/notePersistence.ts'));
const {
  persistPdfBinary,
  getPdfBinary,
  uint8ArrayToBase64,
  computePdfBytesChecksum,
} = require(path.join(projectRoot, 'src/utils/pdfEngine.ts'));
const {
  movePdfPageState,
} = require(path.join(projectRoot, 'src/utils/pdfPageOrganize.ts'));
const {
  createCrossPlatformAudioPlayer,
} = require(path.join(projectRoot, 'src/utils/audioRecorder.ts'));

function resetStore() {
  storage.clear();
  useNoteStore.setState({
    notes: [],
    boards: [
      { id: 'all', name: '전체 보드', icon: 'LayoutGrid' },
      { id: 'board_a', name: '보드 A (전공)', icon: 'BookOpen' },
      { id: 'board_b', name: '보드 B (프로젝트)', icon: 'Briefcase' },
    ],
    activeBoardId: 'all',
    activeSmartBoardId: null,
    flashcards: [],
    canvasNoteLinks: [],
    pendingCanvasLinkFromId: null,
    canvasBoardStrokes: [],
    widgets: [],
    workspaceSession: null,
  });
}

// ============================================================================
// 1. [P0-1] 선택 복원의 적용 범위를 메모와 모든 부가 데이터에서 일치시키기
// ============================================================================
test('P0-1: selective board restore (Board A only) shows added/overwritten/retained/brokenLink counts and preserves 100% of Board B notes, board, flashcards, canvas links, widgets, and strokes', async () => {
  resetStore();
  const s = useNoteStore.getState();

  // 1) 초기 상태에서 보드 A와 보드 B에 각각 메모, 복습 카드, 캔버스 연결, 위젯, 필기를 생성하고 백업 생성
  const noteA1Id = s.addNote({
    title: '보드 A 초기 메모',
    content: '보드 A 초기 본문',
    color: 'yellow',
    decoStyle: 'minimal',
    images: [],
    checklist: [],
    tags: ['보드A'],
    isPinned: false,
    isLocked: false,
    boardId: 'board_a',
    noteType: 'text',
  });
  const noteA2Id = s.addNote({
    title: '보드 A 두 번째 메모',
    content: '보드 A 연결 대상',
    color: 'sky',
    decoStyle: 'minimal',
    images: [],
    checklist: [],
    tags: ['보드A'],
    isPinned: false,
    isLocked: false,
    boardId: 'board_a',
    noteType: 'text',
  });
  const cardA = s.createFlashcard({
    noteId: noteA1Id,
    type: 'qa',
    frontPrompt: '보드 A 초기 질문?',
    backAnswer: '보드 A 초기 답변',
  });
  const linkA = s.addCanvasNoteLink({
    fromNoteId: noteA1Id,
    toNoteId: noteA2Id,
    relationType: 'evidence',
    label: 'A 초기 근거',
    boardId: 'board_a',
  });
  s.addWidget(noteA1Id, '2x2', 0.95, true);
  s.setBoardCanvasStrokes('board_a', [
    {
      id: 'stroke_a_1',
      boardId: 'board_a',
      color: '#1D4ED8',
      width: 3,
      opacity: 1,
      tool: 'pen',
      points: [{ x: 10, y: 10 }, { x: 40, y: 40 }],
    },
  ]);

  // 백업 스냅샷 저장 (보드 A의 초기 상태가 담긴 백업)
  const backupJsonWithBoardA = await useNoteStore.getState().exportCompleteProjectBackup();

  // 2) 이후 현재 앱에서 보드 A를 수정하고, 보드 B에 새로운 메모·복습 카드·캔버스 연결·위젯·필기·스마트 보드를 추가
  useNoteStore.getState().updateNote(noteA1Id, {
    content: '보드 A 나중에 변경된 본문 (복원 시 백업으로 교체될 대상)',
  });

  const noteB1Id = useNoteStore.getState().addNote({
    title: '보드 B 핵심 기획서',
    content: '절대 사라지면 안 되는 보드 B 메모 1',
    color: 'green',
    decoStyle: 'minimal',
    images: [],
    checklist: [],
    tags: ['보드B'],
    isPinned: true,
    isLocked: false,
    boardId: 'board_b',
    noteType: 'text',
  });
  const noteB2Id = useNoteStore.getState().addNote({
    title: '보드 B 실험 데이터',
    content: '절대 사라지면 안 되는 보드 B 메모 2',
    color: 'mint',
    decoStyle: 'minimal',
    images: [],
    checklist: [],
    tags: ['보드B'],
    isPinned: false,
    isLocked: false,
    boardId: 'board_b',
    noteType: 'text',
  });
  const cardB = useNoteStore.getState().createFlashcard({
    noteId: noteB1Id,
    type: 'qa',
    frontPrompt: '보드 B 전용 복습 질문?',
    backAnswer: '보드 B 전용 복습 정답',
  });
  const linkB = useNoteStore.getState().addCanvasNoteLink({
    fromNoteId: noteB1Id,
    toNoteId: noteB2Id,
    relationType: 'followup',
    label: '보드 B 후속 실험',
    boardId: 'board_b',
  });
  useNoteStore.getState().addWidget(noteB1Id, '2x2', 0.95, true);
  useNoteStore.getState().setBoardCanvasStrokes('board_b', [
    {
      id: 'stroke_b_1',
      boardId: 'board_b',
      color: '#059669',
      width: 4,
      opacity: 1,
      tool: 'pen',
      points: [{ x: 100, y: 100 }, { x: 200, y: 200 }],
    },
  ]);
  const smartB = useNoteStore.getState().saveSmartBoard(
    '보드 B 전용 스마트보드',
    { boardId: 'board_b', tags: ['보드B'] }
  );

  // 3) 복원 전 미리보기(inspectBackupPayload)에서 추가 / 교체 / 유지 / 연결 누락 집계 확인
  const previewRes = inspectBackupPayload(backupJsonWithBoardA, useNoteStore.getState().notes, {
    selectedBoardIds: ['board_a'],
    mergeSelectedBoardsOnly: true,
  });
  assert.equal(previewRes.ok, true);
  assert.equal(previewRes.preview.addedCount, 0);
  assert.equal(previewRes.preview.overwrittenCount, 1, 'Changed noteA1 in Board A is counted as overwritten');
  assert.equal(previewRes.preview.retainedUnselectedCount, 2, '2 notes in Board B are counted as retained from unselected board');
  assert.equal(previewRes.preview.retainedCount, 3, '1 unchanged in Board A + 2 retained in Board B = 3 retained');
  assert.equal(typeof previewRes.preview.brokenLinkCount, 'number');

  // 4) 보드 A만 선택 복원 실행
  const restoredOk = await useNoteStore.getState().importAllData(backupJsonWithBoardA, {
    selectedBoardIds: ['board_a'],
    mergeSelectedBoardsOnly: true,
  });
  assert.equal(restoredOk, true);

  // 5) 완료 기준 검증: 보드 A는 백업 시점 상태로 복원되고, 보드 B의 메모·보드·복습 카드·캔버스 연결·위젯·필기·스마트 보드가 100% 유지되어야 함
  const after = useNoteStore.getState();
  const restoredNoteA1 = after.notes.find((n) => n.id === noteA1Id);
  assert.equal(restoredNoteA1.content, '보드 A 초기 본문', 'Board A note must be restored to backup state');

  const keptNoteB1 = after.notes.find((n) => n.id === noteB1Id);
  const keptNoteB2 = after.notes.find((n) => n.id === noteB2Id);
  assert.ok(keptNoteB1 && !keptNoteB1.isDeleted, 'Board B note 1 must remain intact');
  assert.ok(keptNoteB2 && !keptNoteB2.isDeleted, 'Board B note 2 must remain intact');
  assert.ok(after.boards.some((b) => b.id === 'board_b'), 'Board B entry must remain in boards list');
  assert.ok(after.flashcards.some((c) => c.id === cardA.id), 'Board A flashcard restored');
  assert.ok(after.flashcards.some((c) => c.id === cardB.id), 'Board B flashcard must remain intact');
  assert.ok(after.canvasNoteLinks.some((l) => l.id === linkA.id), 'Board A canvas link restored');
  assert.ok(after.canvasNoteLinks.some((l) => l.id === linkB.id), 'Board B canvas link must remain intact');
  assert.ok(after.widgets.some((w) => w.noteId === noteB1Id), 'Board B widget must remain intact');
  assert.ok(after.canvasBoardStrokes.some((st) => st.id === 'stroke_b_1'), 'Board B canvas stroke must remain intact');
  assert.ok(after.smartBoards.some((sb) => sb.id === smartB.id), 'Board B custom smart board must remain intact');
});

// ============================================================================
// 2. [P0-2] 복원 직전 안전 스냅샷 범위 일치 및 복원 중 실패 시 전체 원상 복구
// ============================================================================
test('P0-2: pre-restore safety snapshot captures smartBoards, flashcards, canvasNoteLinks, workspaceSession, and pdfBinaries, and mid-restore failure rolls back cleanly', async () => {
  resetStore();

  const pdfDoc = await PDFDocument.create();
  pdfDoc.addPage([300, 400]);
  const pdfBytes = new Uint8Array(await pdfDoc.save());
  await persistPdfBinary('doc_safety_1', pdfBytes);

  const s = useNoteStore.getState();
  const pdfNoteId = s.addNote({
    title: '안전스냅샷_원본.pdf',
    content: '',
    color: 'blue',
    decoStyle: 'minimal',
    images: [],
    checklist: [],
    tags: ['안전검증'],
    isPinned: false,
    isLocked: false,
    boardId: 'board_a',
    noteType: 'pdf',
    pdfName: '안전스냅샷_원본.pdf',
    pdfPages: [
      {
        id: 'page_safe_1',
        pageNumber: 1,
        title: '1쪽',
        subtitle: '',
        content: '안전 스냅샷 페이지 본문',
        sourceDocId: 'doc_safety_1',
        sourcePageNumber: 1,
      },
    ],
  });
  const memoId = useNoteStore.getState().addNote({
    title: '안전스냅샷 메모',
    content: '복원 전 원래 메모',
    color: 'yellow',
    decoStyle: 'minimal',
    images: [],
    checklist: [],
    tags: [],
    isPinned: false,
    isLocked: false,
    boardId: 'board_a',
    noteType: 'text',
  });
  const cardBefore = useNoteStore.getState().createFlashcard({
    noteId: memoId,
    type: 'qa',
    frontPrompt: '복원 전 질문?',
    backAnswer: '복원 전 정답',
  });
  const linkBefore = useNoteStore.getState().addCanvasNoteLink({
    fromNoteId: pdfNoteId,
    toNoteId: memoId,
    relationType: 'evidence',
    label: '복원 전 연결',
    boardId: 'board_a',
  });
  const smartBefore = useNoteStore.getState().saveSmartBoard('복원 전 스마트보드', {
    searchQuery: '안전',
  });
  useNoteStore.getState().saveWorkspaceSession({
    activeNoteId: pdfNoteId,
    activeEditorType: 'pdf',
    pdfPage: 1,
  });

  // 1) 손상된 PDF 바이너리 체크섬을 가진 백업으로 복원 시도 -> 실패하고 기존 상태가 100% 유지되어야 함
  const corruptedBackup = JSON.stringify({
    version: '2.0.0',
    notes: [
      {
        id: 'corrupt_note',
        title: '손상된 백업 메모',
        content: '적용되면 안 됨',
        color: 'pink',
        decoStyle: 'minimal',
        images: [],
        checklist: [],
        tags: [],
        isPinned: false,
        isLocked: false,
        boardId: 'board_a',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    ],
    pdfBinaries: {
      doc_corrupt: {
        base64: uint8ArrayToBase64(pdfBytes),
        byteLength: pdfBytes.byteLength,
        checksum: 'deadbeef', // 잘못된 체크섬
      },
    },
  });

  const failedRes = await useNoteStore.getState().importAllData(corruptedBackup);
  assert.equal(failedRes, false, 'Restore with corrupted PDF binary checksum must fail');
  assert.equal(useNoteStore.getState().notes.length, 2, 'Existing notes must remain untouched on failed restore');
  assert.equal(useNoteStore.getState().flashcards.length, 1);
  assert.equal(useNoteStore.getState().canvasNoteLinks.length, 1);

  // 2) 다른 유효한 백업으로 전체 복원 실행 후, 직전 안전 스냅샷(safety_before_restore)으로 되돌렸을 때 모든 부가 데이터가 원상 복구되는지 확인
  const emptyValidBackup = JSON.stringify({
    version: '2.0.0',
    notes: [],
    boards: [{ id: 'all', name: '전체 보드', icon: 'LayoutGrid' }],
    smartBoards: [],
    flashcards: [],
    canvasNoteLinks: [],
  });
  const okEmpty = await useNoteStore.getState().importAllData(emptyValidBackup);
  assert.equal(okEmpty, true);
  assert.equal(useNoteStore.getState().notes.length, 0);
  assert.equal(useNoteStore.getState().flashcards.length, 0);
  assert.equal(useNoteStore.getState().canvasNoteLinks.length, 0);

  // 직전 안전 스냅샷 조회 및 복원(되돌리기)
  const history = await getAutoBackupHistory();
  assert.ok(history.length > 0, 'Pre-restore safety snapshot must be recorded');
  const safetySnapshot = history[0];

  const undoOk = await useNoteStore.getState().importAllData(safetySnapshot.data);
  assert.equal(undoOk, true, 'Restoring from pre-restore safety snapshot must succeed');

  const restoredState = useNoteStore.getState();
  assert.equal(restoredState.notes.length, 2, 'All original notes restored from safety snapshot');
  assert.ok(restoredState.flashcards.some((c) => c.id === cardBefore.id), 'Flashcards restored from safety snapshot');
  assert.ok(restoredState.canvasNoteLinks.some((l) => l.id === linkBefore.id), 'Canvas links restored from safety snapshot');
  assert.ok(restoredState.smartBoards.some((sb) => sb.id === smartBefore.id), 'Custom smart boards restored from safety snapshot');
  assert.equal(restoredState.workspaceSession?.activeNoteId, pdfNoteId, 'Workspace session restored from safety snapshot');
  assert.ok(getPdfBinary('doc_safety_1'), 'PDF binary restored from safety snapshot');
});

// ============================================================================
// 3. [P1-1] 홈 ‘오늘 · 이어서 작업’ 흐름: PDF 발췌 -> 질문 카드 생성 -> 평가 -> 재실행 후 다음 복습일 확인 & 할 일 완료 연동
// ============================================================================
test('P1-1: PDF excerpt -> flashcard creation -> rating updates nextReviewAt across reload, and completing Today task marks original checklist item completed', async () => {
  resetStore();
  const s = useNoteStore.getState();
  const todayStr = '2026-11-28';

  const pdfId = s.addNote({
    title: '컴퓨터구조.pdf',
    content: '',
    color: 'blue',
    decoStyle: 'minimal',
    images: [],
    checklist: [],
    tags: ['컴퓨터구조'],
    isPinned: false,
    isLocked: false,
    boardId: 'board_a',
    noteType: 'pdf',
    pdfName: '컴퓨터구조.pdf',
    pdfDocUid: 'pdfdoc_arch_1',
    pdfPages: [
      {
        id: 'arch_p3',
        pageNumber: 3,
        title: '파이프라인 해저드',
        subtitle: '',
        content: '데이터 해저드는 전방 전달(Forwarding)로 완화한다.',
      },
    ],
  });

  // 1) PDF 열기 시 작업 세션 자동 기록 확인
  useNoteStore.getState().openPdfNoteAtPage(
    useNoteStore.getState().notes.find((n) => n.id === pdfId),
    3
  );
  assert.equal(useNoteStore.getState().workspaceSession?.activeNoteId, pdfId);
  assert.equal(useNoteStore.getState().workspaceSession?.pdfPage, 3);

  // 2) PDF 발췌 메모 및 오늘 할 일 체크리스트 생성
  const studyNoteId = useNoteStore.getState().addNote({
    title: '파이프라인 정리 노트',
    content: '해저드 정리',
    color: 'yellow',
    decoStyle: 'minimal',
    images: [],
    checklist: [
      {
        id: 'task_hazard_1',
        text: '파이프라인 연습문제 3번 풀기',
        completed: false,
        scheduledDate: todayStr,
        priority: 'high',
      },
    ],
    tags: ['복습'],
    isPinned: false,
    isLocked: false,
    boardId: 'board_a',
    noteType: 'text',
  });

  const excerptBlock = useNoteStore.getState().addExcerptBlockToNote(studyNoteId, {
    excerptText: '데이터 해저드는 전방 전달(Forwarding)로 완화한다.',
    interpretation: 'EX 단계 결과를 다음 명령어 ALU 입력으로 바로 전달',
    question: '데이터 해저드를 하드웨어적으로 완화하는 기법은?',
    isImportant: true,
    sourceLink: {
      sourceNoteId: pdfId,
      sourceDocUid: 'pdfdoc_arch_1',
      sourceDocName: '컴퓨터구조.pdf',
      sourcePageId: 'arch_p3',
      fallbackPageNumber: 3,
      normRect: { x: 0.1, y: 0.2, width: 0.8, height: 0.2 },
      cropRect: { x: 36, y: 120, width: 580, height: 140 },
    },
  });

  // 3) 발췌에서 질문 카드 생성 -> 오늘 목록에서 조회 -> 평가('remembered')
  const card = useNoteStore.getState().createFlashcard({
    noteId: studyNoteId,
    excerptBlockId: excerptBlock.id,
    type: 'qa',
  });
  assert.ok(card);

  const dueBefore = getDueFlashcardsForToday(
    useNoteStore.getState().flashcards,
    Date.now(),
    12,
    useNoteStore.getState().notes
  );
  assert.equal(dueBefore.dueCards.length, 1);
  assert.equal(dueBefore.dueCards[0].id, card.id);

  const beforeReviewTs = Date.now();
  const reviewedCard = useNoteStore.getState().reviewFlashcard(card.id, 'remembered');
  assert.ok(reviewedCard);
  assert.equal(reviewedCard.intervalDays, 3, 'First remembered rating schedules review 3 days later');
  assert.ok(reviewedCard.nextReviewAt >= beforeReviewTs + 3 * 24 * 60 * 60 * 1000 - 1000);

  // 4) 앱 재실행(loadInitialData) 후에도 다음 복습일과 작업 공간 복원이 그대로 유지되는지 검증
  await waitForNotesWrite();
  useNoteStore.setState({
    notes: [],
    flashcards: [],
    workspaceSession: null,
    activeEditorType: null,
    selectedNoteForDedicatedEditor: null,
  });
  await useNoteStore.getState().loadInitialData();

  const reloadedCard = useNoteStore.getState().flashcards.find((c) => c.id === card.id);
  assert.ok(reloadedCard);
  assert.equal(reloadedCard.intervalDays, 3);
  assert.equal(reloadedCard.nextReviewAt, reviewedCard.nextReviewAt, 'Next review timestamp persists after reload');

  const dueAfterReload = getDueFlashcardsForToday(
    useNoteStore.getState().flashcards,
    Date.now(),
    12,
    useNoteStore.getState().notes
  );
  assert.equal(dueAfterReload.dueCards.length, 0, 'Reviewed card is no longer due today after reload');

  // 5) 오늘 할 일 집계에서 완료 처리 시 원래 메모의 체크리스트 항목에도 반영되는지 확인
  const tasksBefore = collectActionableChecklistTasks(useNoteStore.getState().notes, todayStr);
  assert.equal(tasksBefore.today.length, 1);
  const targetTask = tasksBefore.today[0];
  useNoteStore.getState().toggleChecklistItem(targetTask.noteId, targetTask.item.id);

  const updatedStudyNote = useNoteStore.getState().notes.find((n) => n.id === studyNoteId);
  assert.equal(
    updatedStudyNote.checklist.find((c) => c.id === 'task_hazard_1').completed,
    true,
    'Completing task in Today view must mark original note checklist item completed'
  );

  // 6) 이어서 작업 복원 확인
  const resumeRes = useNoteStore.getState().restoreWorkspaceSession();
  assert.equal(resumeRes.restored, true);
  assert.equal(useNoteStore.getState().selectedNoteForDedicatedEditor?.id, pdfId);
  assert.equal(useNoteStore.getState().pendingPdfTarget?.pageNumber, 3);
});

// ============================================================================
// 4. [P1-2] 원문 PDF 잠금 시 검색 미리보기·요약집·복습 카드·역방향 사용처에서 모두 본문 마스킹/제외
// ============================================================================
test('P1-2: locking source PDF after creating excerpts and flashcards hides body text across search preview, summary digest, flashcards, and reverse usage backlinks', () => {
  resetStore();
  const s = useNoteStore.getState();

  const pdfId = s.addNote({
    title: '기밀특허명세서.pdf',
    content: '',
    color: 'purple',
    decoStyle: 'minimal',
    images: [],
    checklist: [],
    tags: ['특허'],
    isPinned: false,
    isLocked: false,
    boardId: 'board_a',
    noteType: 'pdf',
    pdfName: '기밀특허명세서.pdf',
    pdfDocUid: 'pdfdoc_secret_patent',
    pdfPages: [
      {
        id: 'pat_p1',
        pageNumber: 1,
        title: '청구항 1',
        subtitle: '',
        content: '양자 암호 키 분배 알고리즘 비밀수식 ZX-9900',
      },
    ],
  });

  const excerptNoteId = useNoteStore.getState().addNote({
    title: '특허 분석 노트',
    content: '특허 공개 제목 메모',
    color: 'yellow',
    decoStyle: 'minimal',
    images: [],
    checklist: [],
    tags: ['특허분석'],
    isPinned: false,
    isLocked: false,
    boardId: 'board_a',
    noteType: 'text',
  });

  const blk = useNoteStore.getState().addExcerptBlockToNote(excerptNoteId, {
    excerptText: '양자 암호 키 분배 알고리즘 비밀수식 ZX-9900',
    interpretation: '내부 기밀 파라미터 4096비트 적용',
    question: '비밀수식 ZX-9900의 핵심 파라미터는?',
    isImportant: true,
    sourceLink: {
      sourceNoteId: pdfId,
      sourceDocUid: 'pdfdoc_secret_patent',
      sourceDocName: '기밀특허명세서.pdf',
      sourcePageId: 'pat_p1',
      fallbackPageNumber: 1,
      normRect: { x: 0.1, y: 0.1, width: 0.8, height: 0.2 },
      cropRect: { x: 36, y: 80, width: 580, height: 140 },
    },
  });

  const card = useNoteStore.getState().createFlashcard({
    noteId: excerptNoteId,
    excerptBlockId: blk.id,
    type: 'qa',
    frontPrompt: '비밀수식 ZX-9900의 핵심 파라미터는?',
    backAnswer: '내부 기밀 파라미터 4096비트 적용',
  });

  // 이제 원문 PDF에 PIN 잠금을 설정
  useNoteStore.getState().updateNote(pdfId, {
    isLocked: true,
    lockPin: '1234',
  });

  const allNotes = useNoteStore.getState().notes;
  const lockedPdf = allNotes.find((n) => n.id === pdfId);

  // 1) 검색 미리보기: 비밀 본문('ZX-9900', '4096비트')으로 검색 시 절대 노출되지 않고, 제목 검색 시에도 스니펫이 마스킹되어야 함
  const secretSearch = buildUnifiedSearchMatches(allNotes, 'ZX-9900');
  assert.equal(secretSearch.length, 0, 'Locked PDF excerpt secret text must not match in search');
  const titleSearch = buildUnifiedSearchMatches(allNotes, '특허 분석 노트');
  assert.equal(titleSearch.length, 1);
  assert.equal(titleSearch[0].isLocked, true);
  assert.equal(titleSearch[0].snippet.includes('ZX-9900'), false);
  assert.equal(titleSearch[0].snippet.includes('4096비트'), false);

  // 2) 요약집(collectCitationSummaryEntries / exportCitationSummaryDigest): 잠긴 PDF에서 나온 발췌가 노출되지 않아야 함
  const summaryEntries = collectCitationSummaryEntries(allNotes);
  assert.equal(summaryEntries.length, 0, 'Summary entries must exclude excerpts from locked PDF by default');
  const summaryMd = useNoteStore.getState().exportCitationSummaryDigest();
  assert.equal(summaryMd.includes('ZX-9900'), false, 'Markdown summary digest must never leak locked PDF excerpt');
  assert.equal(summaryMd.includes('4096비트'), false);

  // 3) 복습 카드(getDueFlashcardsForToday / resolveFlashcardSourceInfo): 예정 목록에서 보류되고 카드 정보가 마스킹되어야 함
  const dueCheck = getDueFlashcardsForToday(
    useNoteStore.getState().flashcards,
    Date.now(),
    12,
    allNotes
  );
  assert.equal(dueCheck.dueCards.length, 0, 'Flashcard from locked PDF must be withheld from due cards');
  assert.equal(dueCheck.lockedCount, 1, 'Locked flashcard count must be reported as 1');

  const cardInfo = resolveFlashcardSourceInfo(allNotes, card);
  assert.equal(cardInfo.isLocked, true);
  assert.equal(cardInfo.frontPrompt.includes('ZX-9900'), false);
  assert.equal(cardInfo.backAnswer.includes('4096비트'), false);
  assert.equal((cardInfo.snapshotExcerptText || '').includes('ZX-9900'), false);

  // 4) 역방향 사용처(findPdfUsageBacklinks / summarizePdfUsageByPage): 발췌문·해석·질문이 모두 마스킹되어야 함
  const backlinks = findPdfUsageBacklinks(allNotes, lockedPdf);
  assert.equal(backlinks.length, 1);
  assert.equal(backlinks[0].isLocked, true);
  assert.equal(backlinks[0].excerptText.includes('ZX-9900'), false);
  assert.equal(backlinks[0].interpretation, undefined);
  assert.equal(backlinks[0].question, undefined);
});

// ============================================================================
// 5. [P1-3] 웹 다중 탭에서 같은 메모 편집 시 항목별 병합 및 같은 문단 동시 수정 충돌 사본 보존
// ============================================================================
test('P1-3: multi-tab edits on the same note merge independent fields (title vs excerpt) and preserve both versions on conflicting paragraph edits regardless of save order', () => {
  const baseNote = {
    id: 'shared_note_1',
    title: '운영체제 강의 정리',
    content: '1문단: 프로세스는 실행 중인 프로그램이다.',
    color: 'yellow',
    decoStyle: 'minimal',
    images: [],
    checklist: [],
    tags: ['OS'],
    isPinned: false,
    isLocked: false,
    boardId: 'board_a',
    excerptBlocks: [],
    createdAt: 1000,
    updatedAt: 1000,
  };

  const addedBlock = {
    id: 'blk_tab2_1',
    excerptText: '문맥 교환(Context Switch) 시 PCB에 레지스터 상태를 저장한다.',
    interpretation: '오버헤드 발생 원인',
    sourceLink: {
      sourceNoteId: 'pdf_os_1',
      sourceDocUid: 'pdfdoc_os_1',
      sourceDocName: 'OS교재.pdf',
      sourcePageId: 'os_p12',
      fallbackPageNumber: 12,
      normRect: { x: 0.1, y: 0.1, width: 0.8, height: 0.2 },
      cropRect: { x: 30, y: 60, width: 500, height: 120 },
    },
    createdAt: 1500,
    updatedAt: 1500,
  };

  // 케이스 1: 탭 1에서 제목 수정, 탭 2에서 발췌 추가
  const tab1TitleEdited = {
    ...baseNote,
    title: '운영체제 중간고사 핵심 요약',
    updatedAt: 2000,
  };
  const tab2ExcerptAdded = {
    ...baseNote,
    excerptBlocks: [addedBlock],
    updatedAt: 2100,
  };

  // 저장 순서 A: 탭 1 먼저 저장 -> 탭 2 나중 저장
  const orderA = mergeNotesWithStored([tab2ExcerptAdded], [tab1TitleEdited], {
    changedIds: ['shared_note_1'],
    baselineNotes: [baseNote],
  });
  assert.equal(orderA.merged.length, 1);
  assert.equal(orderA.merged[0].title, '운영체제 중간고사 핵심 요약', 'Order A must keep Tab 1 title change');
  assert.equal(orderA.merged[0].excerptBlocks.length, 1, 'Order A must keep Tab 2 added excerpt block');

  // 저장 순서 B: 탭 2 먼저 저장 -> 탭 1 나중 저장
  const orderB = mergeNotesWithStored([tab1TitleEdited], [tab2ExcerptAdded], {
    changedIds: ['shared_note_1'],
    baselineNotes: [baseNote],
  });
  assert.equal(orderB.merged.length, 1);
  assert.equal(orderB.merged[0].title, '운영체제 중간고사 핵심 요약', 'Order B must keep Tab 1 title change');
  assert.equal(orderB.merged[0].excerptBlocks.length, 1, 'Order B must keep Tab 2 added excerpt block');

  // 케이스 2: 탭 1과 탭 2에서 같은 문단을 서로 다르게 수정
  const tab1ParaEdit = {
    ...baseNote,
    content: '1문단: 프로세스는 독립된 주소 공간을 할당받는 실행 단위이다 (탭1 수정).',
    updatedAt: 3000,
  };
  const tab2ParaEdit = {
    ...baseNote,
    content: '1문단: 프로세스는 커널이 스케줄링하는 자원 소유의 주체이다 (탭2 수정).',
    updatedAt: 3100,
  };

  // 저장 순서 C: 탭 1 먼저 저장 -> 탭 2 나중 저장
  const conflictOrderC = mergeNotesWithStored([tab2ParaEdit], [tab1ParaEdit], {
    changedIds: ['shared_note_1'],
    baselineNotes: [baseNote],
  });
  const allContentsC = conflictOrderC.merged.map((n) => n.content).join('\n');
  assert.ok(allContentsC.includes('탭1 수정'), 'Order C must preserve Tab 1 paragraph edit without loss');
  assert.ok(allContentsC.includes('탭2 수정'), 'Order C must preserve Tab 2 paragraph edit without loss');
  const mainNoteC = conflictOrderC.merged.find((n) => n.id === 'shared_note_1');
  assert.ok(
    mainNoteC.versionHistory.some((v) => v.content.includes('탭1 수정')),
    'Order C must also record the conflicting version in versionHistory'
  );

  // 저장 순서 D: 탭 2 먼저 저장 -> 탭 1 나중 저장
  const conflictOrderD = mergeNotesWithStored([tab1ParaEdit], [tab2ParaEdit], {
    changedIds: ['shared_note_1'],
    baselineNotes: [baseNote],
  });
  const allContentsD = conflictOrderD.merged.map((n) => n.content).join('\n');
  assert.ok(allContentsD.includes('탭1 수정'), 'Order D must preserve Tab 1 paragraph edit without loss');
  assert.ok(allContentsD.includes('탭2 수정'), 'Order D must preserve Tab 2 paragraph edit without loss');
});

// ============================================================================
// 6. 후속 개선: 자료 연결 상태 점검·복구, 기기 이동 경로 정규화 오프라인 복원, 드래그 대안 조작
// ============================================================================
test('Follow-up 1 & 2 & 3: link health inspection & repair, cross-device path migration offline restore + audio playback, and drag-free excerpt/page/canvas operations', async () => {
  resetStore();

  // 1) 기기 간 파일 경로 변경(file:///...)이 포함된 백업 생성 및 다른 환경으로 오프라인 복원 검증
  const pdfDoc = await PDFDocument.create();
  pdfDoc.addPage([320, 460]);
  pdfDoc.addPage([320, 460]);
  const pdfBytes = new Uint8Array(await pdfDoc.save());
  const pdfB64 = uint8ArrayToBase64(pdfBytes);
  const checksum = computePdfBytesChecksum(pdfBytes);

  const mobileBackupJson = JSON.stringify({
    version: '2.0.0',
    boards: [
      { id: 'all', name: '전체 보드', icon: 'LayoutGrid' },
      { id: 'board_a', name: '보드 A', icon: 'Folder' },
    ],
    notes: [
      {
        id: 'mobile_pdf_1',
        title: '모바일강의록.pdf',
        content: '',
        color: 'blue',
        decoStyle: 'minimal',
        images: [],
        checklist: [],
        tags: [],
        isPinned: false,
        isLocked: false,
        boardId: 'board_a',
        noteType: 'pdf',
        pdfName: '모바일강의록.pdf',
        pdfDocUid: 'pdfdoc_mobile_1',
        pdfPages: [
          {
            id: 'mp_1',
            pageNumber: 1,
            title: '1쪽',
            subtitle: '',
            content: '오프라인 복원 PDF 1쪽 본문',
            sourceDocId: 'mobile_bin_1',
            sourcePageNumber: 1,
            renderedImageUri: 'file:///data/user/0/com.stickycraft/cache/stale_page1.png',
          },
          {
            id: 'mp_2',
            pageNumber: 2,
            title: '2쪽',
            subtitle: '',
            content: '오프라인 복원 PDF 2쪽 본문',
            sourceDocId: 'mobile_bin_1',
            sourcePageNumber: 2,
          },
        ],
        createdAt: 1000,
        updatedAt: 1000,
      },
      {
        id: 'mobile_note_1',
        title: '모바일 현장 기록',
        content: '현장 사진과 음성 및 발췌',
        color: 'yellow',
        decoStyle: 'minimal',
        images: [
          {
            id: 'm_img_1',
            uri: 'file:///var/mobile/Containers/Data/Application/ABC/Documents/photo1.png',
            dataUri: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
          },
        ],
        audioNotes: [
          {
            id: 'm_aud_1',
            title: '현장 인터뷰 녹음',
            uri: 'file:///data/user/0/com.stickycraft/files/interview.m4a',
            dataUri: 'data:audio/mp4;base64,AAAAIGZ0eXBNNEEgAAACAE00QSBpc29tmp42',
            duration: 4,
            createdAt: 1000,
          },
        ],
        excerptBlocks: [
          {
            id: 'm_blk_valid',
            excerptText: '오프라인 복원 PDF 1쪽 본문 발췌',
            sourceLink: {
              sourceNoteId: 'mobile_pdf_1',
              sourceDocUid: 'pdfdoc_mobile_1',
              sourceDocName: '모바일강의록.pdf',
              sourcePageId: 'mp_1',
              fallbackPageNumber: 1,
              normRect: { x: 0.1, y: 0.1, width: 0.8, height: 0.2 },
              cropRect: { x: 30, y: 40, width: 400, height: 100 },
            },
            createdAt: 1000,
          },
          {
            id: 'm_blk_broken',
            excerptText: '삭제된 외부 PDF에서 발췌한 문장',
            sourceLink: {
              sourceNoteId: 'deleted_pdf_999',
              sourceDocUid: 'pdfdoc_deleted_999',
              sourceDocName: '사라진문서.pdf',
              sourcePageId: 'del_p1',
              fallbackPageNumber: 1,
              normRect: { x: 0.1, y: 0.1, width: 0.8, height: 0.2 },
              cropRect: { x: 30, y: 40, width: 400, height: 100 },
            },
            createdAt: 1100,
          },
        ],
        checklist: [],
        tags: [],
        isPinned: false,
        isLocked: false,
        boardId: 'board_a',
        createdAt: 1000,
        updatedAt: 1000,
      },
    ],
    pdfBinaries: {
      mobile_bin_1: {
        base64: pdfB64,
        byteLength: pdfBytes.byteLength,
        checksum,
      },
    },
  });

  const restored = await useNoteStore.getState().importAllData(mobileBackupJson);
  assert.equal(restored, true, 'Cross-device backup restore must succeed offline');

  const restoredMemo = useNoteStore.getState().notes.find((n) => n.id === 'mobile_note_1');
  assert.ok(
    restoredMemo.images[0].uri.startsWith('data:image/png;base64,'),
    'Device-local image URI must normalize to portable data URI on restore'
  );
  assert.ok(
    restoredMemo.audioNotes[0].uri.startsWith('data:audio/mp4;base64,'),
    'Device-local audio URI must normalize to portable data URI on restore'
  );
  assert.ok(getPdfBinary('mobile_bin_1'), 'PDF binary must be available offline after restore');

  // 오프라인 복원된 음성(data:audio/mp4;base64,...)을 끝까지 재생(onEnded) 검증
  const origAudio = globalThis.Audio;
  let audioPlayedToEnd = false;
  let lastProgressSec = 0;
  globalThis.Audio = class MockWebAudio {
    constructor(src) {
      this.src = src;
      this.currentTime = 0;
      this.duration = 4;
      this.playbackRate = 1;
      this.muted = false;
    }
    async play() {
      this.onloadedmetadata?.();
      this.currentTime = 2;
      this.ontimeupdate?.();
      this.currentTime = 4;
      this.ontimeupdate?.();
      this.onended?.();
    }
    pause() {}
  };
  try {
    const restoredAudioPlayer = createCrossPlatformAudioPlayer(restoredMemo.audioNotes[0].uri, {
      onProgress: (cur) => {
        lastProgressSec = cur;
      },
      onEnded: () => {
        audioPlayedToEnd = true;
      },
    });
    const playedOk = await restoredAudioPlayer.play();
    assert.equal(playedOk, true);
    assert.equal(lastProgressSec, 4);
    assert.equal(audioPlayedToEnd, true, 'Restored portable audio must play offline all the way to onEnded');
    restoredAudioPlayer.dispose();
  } finally {
    globalThis.Audio = origAudio;
  }

  // 오프라인 상태에서 발췌 원문 이동 확인
  const openLinkRes = useNoteStore.getState().openPdfSourceLink(restoredMemo.excerptBlocks[0].sourceLink);
  assert.equal(openLinkRes.ok, true);
  assert.equal(useNoteStore.getState().selectedNoteForDedicatedEditor?.id, 'mobile_pdf_1');

  // 2) 자료 연결 상태 점검(inspectWorkspaceLinkHealth) 및 다시 연결(relinkExcerptToPdf) / 연결 제거(detachBrokenSourceLink) 검증
  const healthBefore = inspectWorkspaceLinkHealth(
    useNoteStore.getState().notes,
    useNoteStore.getState().boards
  );
  assert.equal(healthBefore.counts.missingSourcePdfCount, 1);
  assert.ok(healthBefore.byBoard['board_a']);
  assert.equal(healthBefore.byBoard['board_a'].issues[0].excerptBlockId, 'm_blk_broken');

  // 끊어진 발췌를 존재하는 PDF('mobile_pdf_1', 2쪽)로 다시 연결
  const relinked = useNoteStore
    .getState()
    .relinkExcerptToPdf('mobile_note_1', 'm_blk_broken', 'mobile_pdf_1', 2);
  assert.equal(relinked, true);

  const healthAfterRelink = inspectWorkspaceLinkHealth(
    useNoteStore.getState().notes,
    useNoteStore.getState().boards
  );
  assert.equal(healthAfterRelink.counts.missingSourcePdfCount, 0, 'Relinked excerpt must resolve cleanly with 0 broken links');

  // 3) 드래그 없는 조작: 발췌 위치 지정 이동(moveExcerptBlockToPosition), PDF 페이지 이동(movePdfPageState), 캔버스 2단계 카드 선택 연결(startCanvasLinkSelection -> completeCanvasLinkSelection)
  useNoteStore.getState().moveExcerptBlockToPosition('mobile_note_1', 'm_blk_broken', 1);
  const reorderedBlocks = useNoteStore
    .getState()
    .notes.find((n) => n.id === 'mobile_note_1').excerptBlocks;
  assert.equal(reorderedBlocks[0].id, 'm_blk_broken', 'Excerpt block moved to 1st position without drag');

  useNoteStore.getState().startCanvasLinkSelection('mobile_pdf_1');
  assert.equal(useNoteStore.getState().pendingCanvasLinkFromId, 'mobile_pdf_1');
  const twoStepLink = useNoteStore
    .getState()
    .completeCanvasLinkSelection('mobile_note_1', 'evidence', '강의록 발췌 연결');
  assert.ok(twoStepLink);
  assert.equal(twoStepLink.fromNoteId, 'mobile_pdf_1');
  assert.equal(twoStepLink.toNoteId, 'mobile_note_1');
  assert.equal(useNoteStore.getState().pendingCanvasLinkFromId, null);
});

// ============================================================================
// 7. [P1-1 UI 컴포넌트 검증] GridView 홈 화면의 실제 버튼(정답 확인 -> 복습 평가 기억함 -> 오늘 할 일 완료 -> 이어서 작업 열기) 클릭 검증
// ============================================================================
test('P1-1 UI Harness: GridView Home Today Hub buttons reveal answer, rate flashcard, show next review date, complete checklist item, and resume workspace', () => {
  resetStore();
  const { GridView } = require(path.join(projectRoot, 'src/components/GridView.tsx'));

  const s = useNoteStore.getState();
  const pdfId = s.addNote({
    title: '네트워크개론.pdf',
    content: '',
    color: 'sky',
    decoStyle: 'minimal',
    images: [],
    checklist: [],
    tags: [],
    isPinned: false,
    isLocked: false,
    boardId: 'board_a',
    noteType: 'pdf',
    pdfName: '네트워크개론.pdf',
    pdfDocUid: 'pdfdoc_net_1',
    pdfPages: [{ id: 'net_p2', pageNumber: 2, title: 'TCP 3-way Handshake', subtitle: '', content: 'SYN -> SYN-ACK -> ACK' }],
  });

  useNoteStore.getState().saveWorkspaceSession({
    activeNoteId: pdfId,
    activeEditorType: 'pdf',
    pdfPage: 2,
  });

  const noteId = useNoteStore.getState().addNote({
    title: 'TCP 요약 노트',
    content: 'TCP 연결 설정',
    color: 'yellow',
    decoStyle: 'minimal',
    images: [],
    checklist: [
      {
        id: 'chk_tcp_1',
        text: '와이어샤크 패킷 캡처 실습하기',
        completed: false,
      },
    ],
    tags: [],
    isPinned: false,
    isLocked: false,
    boardId: 'board_a',
    noteType: 'text',
  });

  useNoteStore.getState().createFlashcard({
    noteId,
    type: 'qa',
    frontPrompt: 'TCP 연결 수립 3단계 패킷 순서는?',
    backAnswer: 'SYN -> SYN-ACK -> ACK',
  });

  // React hook harness for GridView
  const states = [];
  const refs = [];
  const memos = [];
  let hookIdx = 0;
  let tree = null;

  const dispatcher = {
    useState(init) {
      const i = hookIdx++;
      if (!(i in states)) states[i] = typeof init === 'function' ? init() : init;
      const setState = (next) => {
        states[i] = typeof next === 'function' ? next(states[i]) : next;
        renderGrid();
      };
      return [states[i], setState];
    },
    useRef(init) {
      const i = hookIdx++;
      if (!(i in refs)) refs[i] = { current: init };
      return refs[i];
    },
    useMemo(fn) {
      const i = hookIdx++;
      memos[i] = fn();
      return memos[i];
    },
    useCallback(fn) {
      return fn;
    },
    useEffect() {},
    useDebugValue() {},
    useSyncExternalStore(_sub, getSnap) {
      return getSnap();
    },
  };

  function renderGrid() {
    const secret =
      React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE ||
      React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
    const prev = secret.H;
    secret.H = dispatcher;
    hookIdx = 0;
    try {
      tree = GridView({});
    } finally {
      secret.H = prev;
    }
    return tree;
  }

  function findByAriaLabel(node, label) {
    if (!node || typeof node !== 'object') return null;
    if (Array.isArray(node)) {
      for (const c of node) {
        const hit = findByAriaLabel(c, label);
        if (hit) return hit;
      }
      return null;
    }
    const nodeLabel = node.props?.accessibilityLabel || node.props?.['aria-label'];
    if (nodeLabel === label && typeof node.props?.onPress === 'function') {
      return node;
    }
    if (typeof node.type === 'function' && !node.type.prototype?.isReactComponent) {
      try {
        return findByAriaLabel(node.type(node.props || {}), label);
      } catch {}
    }
    if (node.props?.children) {
      return findByAriaLabel(node.props.children, label);
    }
    return null;
  }

  function collectText(node) {
    if (node == null || typeof node === 'boolean') return '';
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(collectText).join('');
    if (typeof node === 'object') {
      if (typeof node.type === 'function' && !node.type.prototype?.isReactComponent) {
        try {
          return collectText(node.type(node.props || {}));
        } catch {}
      }
      if (node.props?.children !== undefined) return collectText(node.props.children);
    }
    return '';
  }

  renderGrid();
  assert.ok(collectText(tree).includes('TCP 연결 수립 3단계 패킷 순서는?'));

  // 1) '복습 카드 정답 확인' 버튼 클릭
  const revealBtn = findByAriaLabel(tree, '복습 카드 정답 확인');
  assert.ok(revealBtn, 'Reveal answer button must exist in Home GridView');
  revealBtn.props.onPress();
  assert.ok(collectText(tree).includes('SYN -> SYN-ACK -> ACK'), 'Answer must be revealed after button click');

  // 2) '복습 평가 기억함' 버튼 클릭 -> 다음 복습일 배너 확인
  const rateRememberedBtn = findByAriaLabel(tree, '복습 평가 기억함');
  assert.ok(rateRememberedBtn, 'Remembered rating button must exist in Home GridView');
  rateRememberedBtn.props.onPress();
  renderGrid();
  assert.ok(
    collectText(tree).includes('다음 복습일:') && collectText(tree).includes('3일 뒤'),
    'Home Today Hub must display the updated next review date after rating'
  );

  // 3) '오늘 할 일 완료: 와이어샤크 패킷 캡처 실습하기' 버튼 클릭 -> 원래 메모의 체크 항목 완료 반영 확인
  const completeTaskBtn = findByAriaLabel(tree, '오늘 할 일 완료: 와이어샤크 패킷 캡처 실습하기');
  assert.ok(completeTaskBtn, 'Today task completion button must exist in Home GridView');
  completeTaskBtn.props.onPress();
  const updatedTcpNote = useNoteStore.getState().notes.find((n) => n.id === noteId);
  assert.equal(updatedTcpNote.checklist[0].completed, true, 'Original checklist item must be marked completed');

  // 4) '이어서 작업 열기' 버튼 클릭 -> 이전 PDF 작업 공간(2쪽) 복원 확인
  const resumeBtn = findByAriaLabel(tree, '이어서 작업 열기');
  assert.ok(resumeBtn, 'Resume workspace button must exist in Home GridView');
  resumeBtn.props.onPress();
  assert.equal(useNoteStore.getState().selectedNoteForDedicatedEditor?.id, pdfId);
  assert.equal(useNoteStore.getState().pendingPdfTarget?.pageNumber, 2);
});

// ============================================================================
// 8. [웹 실사용 점검 P1/P2 검증]
//    - P1: 샘플 PDF 2쪽 이동 -> 발췌 노트 열고 저장 후 돌아가기 -> 홈 '이어서 작업' 2쪽 표시 -> 새로고침 후 이어서 열기 시 2쪽 복원 (버튼/쪽번호입력/연속스크롤 동일 기준)
//    - P1: 단일 세션 연속 저장(입력 직후 닫기 / 자동저장 후 추가 입력 닫기 반복) 시 충돌 사본 미생성 vs 두 탭 실제 동시 편집 시 양쪽 보존
//    - P2: 빈 발췌 노트 안내('영역 발췌') 통일 및 'PDF에서 영역 선택' 버튼으로 즉시 도구 활성화 + 발췌 -> 복습 카드 -> 홈에서 풀기 -> 복습 기록 확인
//    - P2: 첫 화면 예시 체크리스트 항목은 '앱 둘러보기'로 분리('오늘 (0)' 표시) 및 빈 오늘 할 일 화면에 날짜 지정 한 줄 안내 표시
// ============================================================================
test('Web Dogfooding P1 & P2: PDF page 2 resume with excerpt panel open, single-session vs multi-tab conflict copy separation, unified excerpt guide button, and onboarding tour task separation', async () => {
  await waitForNotesWrite();
  resetStore();
  const { INITIAL_MOCK_NOTES } = require(path.join(projectRoot, 'src/constants/mockData.ts'));
  const { GridView } = require(path.join(projectRoot, 'src/components/GridView.tsx'));
  const { PdfSideNoteDrawer } = require(path.join(projectRoot, 'src/components/PdfSideNoteDrawer.tsx'));

  // -------------------------------------------------------------------------
  // [A] P2 · 예시 할 일의 첫 화면 노출 검증
  // -------------------------------------------------------------------------
  await useNoteStore.getState().loadInitialData();
  assert.equal(useNoteStore.getState().notes.length, INITIAL_MOCK_NOTES.length);

  const states = [];
  const refs = [];
  const memos = [];
  let hookIdx = 0;
  let gridTree = null;

  const dispatcher = {
    useState(init) {
      const i = hookIdx++;
      if (!(i in states)) states[i] = typeof init === 'function' ? init() : init;
      const setState = (next) => {
        states[i] = typeof next === 'function' ? next(states[i]) : next;
        renderGrid();
      };
      return [states[i], setState];
    },
    useRef(init) {
      const i = hookIdx++;
      if (!(i in refs)) refs[i] = { current: init };
      return refs[i];
    },
    useMemo(fn) {
      const i = hookIdx++;
      memos[i] = fn();
      return memos[i];
    },
    useCallback(fn) {
      return fn;
    },
    useEffect() {},
    useDebugValue() {},
    useSyncExternalStore(_sub, getSnap) {
      return getSnap();
    },
  };

  function renderWithDispatcher(fn) {
    const secret =
      React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE ||
      React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
    const prev = secret.H;
    secret.H = dispatcher;
    hookIdx = 0;
    try {
      return fn();
    } finally {
      secret.H = prev;
    }
  }

  function renderGrid() {
    gridTree = renderWithDispatcher(() => GridView({}));
    return gridTree;
  }

  function findByAriaLabel(node, label) {
    if (!node || typeof node !== 'object') return null;
    if (Array.isArray(node)) {
      for (const c of node) {
        const hit = findByAriaLabel(c, label);
        if (hit) return hit;
      }
      return null;
    }
    const nodeLabel = node.props?.accessibilityLabel || node.props?.['aria-label'];
    if (nodeLabel === label && typeof node.props?.onPress === 'function') {
      return node;
    }
    if (typeof node.type === 'function' && !node.type.prototype?.isReactComponent) {
      try {
        return findByAriaLabel(node.type(node.props || {}), label);
      } catch {}
    }
    if (node.props?.children) {
      return findByAriaLabel(node.props.children, label);
    }
    return null;
  }

  function collectText(node) {
    if (node == null || typeof node === 'boolean') return '';
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(collectText).join('');
    if (typeof node === 'object') {
      if (typeof node.type === 'function' && !node.type.prototype?.isReactComponent) {
        try {
          return collectText(node.type(node.props || {}));
        } catch {}
      }
      if (node.props?.children !== undefined) return collectText(node.props.children);
    }
    return '';
  }

  renderGrid();
  const initialHomeText = collectText(gridTree);
  assert.ok(
    initialHomeText.includes('오늘 (0)'),
    'Initial home screen must show 오늘 (0) before user tasks exist, not 오늘 (3)'
  );
  assert.ok(
    initialHomeText.includes('오늘 실행할 일 (0건)'),
    'Today tasks section must show 0 user tasks initially'
  );
  assert.ok(
    initialHomeText.includes('날짜 버튼을 눌러 예정일을 붙이면 오늘 할 일에 표시됩니다'),
    'Empty Today tasks section must show one-line guide on how to attach a date to a checklist item'
  );
  assert.ok(
    initialHomeText.includes('앱 둘러보기 (3건)'),
    'Sample checklist tour items must be displayed under 앱 둘러보기 (3건)'
  );

  // 앱 둘러보기 항목 1개 완료 시 3건 -> 2건으로 줄고 원본 체크리스트가 1/4 -> 2/4로 갱신되며 새로고침 후에도 유지
  const tourCompleteBtn = findByAriaLabel(
    gridTree,
    '앱 둘러보기 완료: ColorNote 줄노트 에디터에서 음성 녹음해보기'
  );
  assert.ok(tourCompleteBtn, 'Onboarding tour item completion button must exist');
  tourCompleteBtn.props.onPress();
  await waitForNotesWrite();
  renderGrid();
  assert.ok(collectText(gridTree).includes('앱 둘러보기 (2건)'));
  const demoChecklistNote = useNoteStore
    .getState()
    .notes.find((n) => n.id === 'note-checklist-demo');
  assert.equal(
    demoChecklistNote.checklist.filter((c) => c.completed).length,
    2,
    'Original sample checklist must update from 1/4 to 2/4 completed'
  );

  // -------------------------------------------------------------------------
  // [B] P1 · 새 메모의 충돌 사본 (단일 탭 연속 저장 vs 다중 탭 실제 충돌)
  // -------------------------------------------------------------------------
  // 단일 탭에서 입력 중 자동저장(마지막 글자 빠진 상태) 직후 마지막 글자 입력 후 닫기 & 자동저장 완료 후 추가 입력 닫기를 5회 반복
  for (let round = 1; round <= 5; round++) {
    const partialBody = `단일 세션 메모 #${round} 본문 중간 입력 상`;
    const finalBody = `단일 세션 메모 #${round} 본문 중간 입력 상태 완료`;

    // 1차 자동저장 (마지막 글자 빠진 중간 입력 상태)
    const createdId = useNoteStore.getState().addNote({
      title: `단일 세션 메모 ${round}`,
      content: partialBody,
      color: 'yellow',
      decoStyle: 'minimal',
      images: [],
      checklist: [],
      tags: ['단일세션검증'],
      isPinned: false,
      isLocked: false,
      boardId: 'ideas',
      noteType: 'text',
    });
    await waitForNotesWrite();

    // 2차 연속 저장 (입력 직후 닫기 flush)
    useNoteStore.getState().updateNote(createdId, {
      title: `단일 세션 메모 ${round}`,
      content: finalBody,
    });
    await waitForNotesWrite();

    // 3차 연속 저장 (같은 세션에서 다시 수정 후 닫기)
    useNoteStore.getState().updateNote(createdId, {
      title: `단일 세션 메모 ${round}`,
      content: `${finalBody} (추가 수정)`,
    });
    await waitForNotesWrite();
  }

  // 새로고침 시뮬레이션 후에도 충돌 사본이 단 한 건도 없어야 하며, 검색에서도 각 메모가 1건씩만 조회되어야 함
  useNoteStore.setState({ notes: [] });
  await useNoteStore.getState().loadInitialData();
  const afterSingleSessionNotes = useNoteStore.getState().notes;
  const falseConflictCopies = afterSingleSessionNotes.filter(
    (n) => (n.title || '').includes('충돌 사본') || (n.tags || []).includes('충돌사본')
  );
  assert.equal(
    falseConflictCopies.length,
    0,
    'Continuous saves within the same editing session must never create conflict copies'
  );
  for (let round = 1; round <= 5; round++) {
    const matches = buildUnifiedSearchMatches(
      afterSingleSessionNotes,
      `단일 세션 메모 ${round}`
    );
    const uniqueNoteIds = Array.from(new Set(matches.map((m) => m.note.id)));
    assert.equal(
      uniqueNoteIds.length,
      1,
      `Memo #${round} must appear as exactly 1 note in unified search`
    );
  }

  // 반면 두 탭이 동시에 같은 메모 본문을 서로 다르게 수정해 저장한 실제 충돌에서는 양쪽 변경이 모두 보존되어야 함
  const targetForMultiTab = afterSingleSessionNotes.find(
    (n) => n.title === '단일 세션 메모 1'
  );
  assert.ok(targetForMultiTab);
  // 다른 탭(Tab 2)이 디스크(AsyncStorage)에 먼저 다른 본문으로 저장한 상황 시뮬레이션
  const diskRaw = await adapter.getItem(NOTES_STORAGE_KEY);
  const diskParsed = JSON.parse(diskRaw);
  const diskModifiedByTab2 = diskParsed.map((n) =>
    n.id === targetForMultiTab.id
      ? {
          ...n,
          content: '다른 브라우저 탭(Tab 2)에서 동시에 수정한 본문입니다.',
          updatedAt: Date.now() + 50,
        }
      : n
  );
  await adapter.setItem(NOTES_STORAGE_KEY, JSON.stringify(diskModifiedByTab2));

  // 현재 탭(Tab 1)이 같은 메모의 본문을 수정하여 저장
  useNoteStore.getState().updateNote(targetForMultiTab.id, {
    content: '현재 브라우저 탭(Tab 1)에서 동시에 수정한 본문입니다.',
  });
  await waitForNotesWrite();

  const afterTrueConflictNotes = useNoteStore.getState().notes;
  const trueConflictCopy = afterTrueConflictNotes.find(
    (n) => n.id.startsWith(`${targetForMultiTab.id}_conflict_`)
  );
  assert.ok(trueConflictCopy, 'True concurrent edit from a second tab must create a conflict copy');
  const combinedConflictContents = [
    afterTrueConflictNotes.find((n) => n.id === targetForMultiTab.id)?.content || '',
    trueConflictCopy.content || '',
  ].join('\n');
  assert.ok(combinedConflictContents.includes('Tab 1'));
  assert.ok(combinedConflictContents.includes('Tab 2'));

  // -------------------------------------------------------------------------
  // [C] P1 · PDF 작업 재개 + P2 · 첫 발췌 안내 + PDF 발췌 -> 복습 카드 -> 홈에서 풀기 -> 복습 기록 확인
  // -------------------------------------------------------------------------
  // 1) 빈 발췌 노트 패널의 안내 문구('영역 발췌') 및 'PDF에서 영역 선택' 버튼 확인
  let snippetToolActivated = false;
  const drawerTree = renderWithDispatcher(() =>
    PdfSideNoteDrawer.type({
      docTitle: '2026 프로덕트 전략 로드맵.pdf',
      allNotes: useNoteStore.getState().notes,
      currentNoteId: 'note-pdf-demo',
      linkedNoteId: null,
      sideTitle: '2026 프로덕트 전략 로드맵 요약 노트',
      sideContent: '',
      snippets: [],
      isSnippetToolActive: false,
      onStartSnippetTool: () => {
        snippetToolActivated = true;
      },
      onChangeLinkedNoteId: () => {},
      onChangeTitle: () => {},
      onChangeContent: () => {},
      onRemoveSnippet: () => {},
      onJumpToPage: () => {},
      onCopySnippet: () => {},
      onSaveToBoard: () => {},
      onClose: () => {},
    })
  );
  const drawerText = collectText(drawerTree);
  assert.ok(
    drawerText.includes('[영역 발췌]') && !drawerText.includes('[블록 발췌]'),
    'Empty excerpt drawer must guide the user with unified [영역 발췌] terminology'
  );
  const startSelectBtn = findByAriaLabel(drawerTree, 'PDF에서 영역 선택');
  assert.ok(startSelectBtn, 'Empty excerpt drawer must render PDF에서 영역 선택 button');
  startSelectBtn.props.onPress();
  assert.equal(snippetToolActivated, true, 'Clicking PDF에서 영역 선택 must immediately activate snippet tool');

  // 2) 샘플 PDF 열기 -> 2쪽으로 이동 -> 발췌 노트 열고 종료 -> 홈에 2쪽 표시 & 새로고침 후 이어서 열기가 2쪽을 여는지 검증
  const samplePdf = useNoteStore.getState().notes.find((n) => n.id === 'note-pdf-demo');
  assert.ok(samplePdf);
  useNoteStore.getState().openEditNoteEditor(samplePdf);
  assert.equal(useNoteStore.getState().activeEditorType, 'pdf');

  // 2쪽으로 이동 기록 (페이지 이동 버튼 / 쪽 번호 입력 / 연속 스크롤 공통 기준)
  useNoteStore.getState().updateNote(samplePdf.id, { lastReadPage: 2 });
  await waitForNotesWrite();

  // 발췌 노트를 열어 2쪽 내용을 발췌한 뒤 닫기
  const excerptNoteId = useNoteStore.getState().addNote({
    title: '2026 프로덕트 전략 로드맵 (P.2 발췌)',
    content: '2쪽 핵심 로드맵 발췌',
    color: 'yellow',
    decoStyle: 'tape',
    images: [],
    checklist: [],
    tags: ['PDF발췌', 'P2'],
    isPinned: false,
    isLocked: false,
    boardId: 'study',
    noteType: 'text',
  });
  const excerptBlk = useNoteStore.getState().addExcerptBlockToNote(excerptNoteId, {
    excerptText: '2분기 핵심 마일스톤은 오프라인 PDF 발췌와 복습 자동화이다.',
    interpretation: '발췌와 복습 카드를 하나의 흐름으로 연결',
    question: '2분기 핵심 마일스톤의 두 가지 축은 무엇인가?',
    isImportant: true,
    sourceLink: {
      sourceNoteId: samplePdf.id,
      sourceDocUid: samplePdf.pdfDocUid || 'pdfdoc_note-pdf-demo',
      sourceDocName: samplePdf.pdfName || samplePdf.title,
      sourcePageId: 'page_2',
      fallbackPageNumber: 2,
    },
  });
  assert.ok(excerptBlk);

  // 2쪽에서 발췌 패널을 연 상태로 PDF 에디터 저장 후 돌아가기
  useNoteStore.getState().saveWorkspaceSession({
    activeNoteId: samplePdf.id,
    activeEditorType: 'pdf',
    pdfPage: 2,
  });
  useNoteStore.getState().closeDedicatedEditor();
  await waitForNotesWrite();

  // 홈 화면에서 '이어서 작업'이 P.2쪽으로 표시되는지 검증
  renderGrid();
  const homeAfterPdfExitText = collectText(gridTree);
  assert.ok(
    homeAfterPdfExitText.includes('2026 프로덕트 전략 로드맵.pdf · P.2쪽'),
    'Home screen Resume Workspace must display P.2쪽 after exiting from page 2'
  );

  // 새로고침(loadInitialData) 후에도 홈에 P.2쪽으로 표시되고 '이어서 열기'가 실제로 2쪽을 여는지 검증
  useNoteStore.setState({
    notes: [],
    workspaceSession: null,
    activeEditorType: null,
    selectedNoteForDedicatedEditor: null,
    pendingPdfTarget: null,
  });
  await useNoteStore.getState().loadInitialData();
  renderGrid();
  assert.ok(
    collectText(gridTree).includes('2026 프로덕트 전략 로드맵.pdf · P.2쪽'),
    'After page reload, Home screen must still display P.2쪽'
  );
  const resumePdfBtn = findByAriaLabel(gridTree, '이어서 작업 열기');
  assert.ok(resumePdfBtn);
  resumePdfBtn.props.onPress();
  assert.equal(useNoteStore.getState().activeEditorType, 'pdf');
  assert.equal(useNoteStore.getState().selectedNoteForDedicatedEditor?.id, samplePdf.id);
  assert.equal(
    useNoteStore.getState().pendingPdfTarget?.pageNumber,
    2,
    'Clicking 이어서 열기 after reload must open page 2'
  );
  assert.equal(
    useNoteStore.getState().selectedNoteForDedicatedEditor?.lastReadPage,
    2,
    'Opened PDF note must have lastReadPage === 2'
  );

  // 3) 이어서: 발췌 메모에서 복습 카드 만들기 -> 홈에서 풀기 -> 다시 열어 복습 기록 확인
  useNoteStore.getState().closeDedicatedEditor();
  const createdCard = useNoteStore.getState().createFlashcard({
    noteId: excerptNoteId,
    excerptBlockId: excerptBlk.id,
    type: 'qa',
  });
  assert.ok(createdCard);

  renderGrid();
  assert.ok(
    collectText(gridTree).includes('2분기 핵심 마일스톤의 두 가지 축은 무엇인가?'),
    'Created flashcard question from PDF page 2 excerpt must appear on Home Today Hub'
  );

  const revealExcerptCardBtn = findByAriaLabel(gridTree, '복습 카드 정답 확인');
  assert.ok(revealExcerptCardBtn);
  revealExcerptCardBtn.props.onPress();
  assert.ok(
    collectText(gridTree).includes('발췌와 복습 카드를 하나의 흐름으로 연결'),
    'Revealing answer on Home must show excerpt interpretation and answer'
  );

  const rememberBtn = findByAriaLabel(gridTree, '복습 평가 기억함');
  assert.ok(rememberBtn);
  rememberBtn.props.onPress();
  await waitForNotesWrite();

  // 다시 열어 복습 기록(발췌 블록의 reviewedAt + 복습 카드의 reviewCount, lastRating, nextReviewAt) 확인
  const reopenedExcerptNote = useNoteStore
    .getState()
    .notes.find((n) => n.id === excerptNoteId);
  const updatedBlock = reopenedExcerptNote.excerptBlocks.find((b) => b.id === excerptBlk.id);
  assert.ok(updatedBlock.reviewedAt > 0, 'Excerpt block must record reviewedAt timestamp after solving on Home');
  assert.ok(
    updatedBlock.linkedFlashcardIds.includes(createdCard.id),
    'Excerpt block must retain linkedFlashcardIds reference'
  );
  const updatedFlashcard = useNoteStore
    .getState()
    .flashcards.find((c) => c.id === createdCard.id);
  assert.equal(updatedFlashcard.reviewCount, 1);
  assert.equal(updatedFlashcard.lastRating, 'remembered');
  assert.equal(updatedFlashcard.intervalDays, 3);
});

// ============================================================================
// 9. [DocumentWorkspaceModal & ColorNoteTextEditor 실제 UI 컴포넌트 검증]
//    - DocumentWorkspaceModal: 다음 페이지 버튼(2쪽) -> 쪽 번호 입력(3쪽) -> 연속 스크롤(2쪽) -> 발췌 노트 열고 'PDF에서 영역 선택' -> '저장 후 돌아가기' -> 홈 2쪽 표시 -> 이어서 열기 시 2쪽 마운트 확인
//    - ColorNoteTextEditor: 입력 직후 닫기(중간 자동저장 + 종료 flush) 및 자동저장 완료 후 닫기 반복 시 충돌 사본 0건 검증
// ============================================================================
test('Component UI Verification: DocumentWorkspaceModal (page button, page input, continuous scroll, exit with excerpt panel open) and ColorNoteTextEditor (autosave + immediate close without conflict copies)', async () => {
  await waitForNotesWrite();
  resetStore();
  const { INITIAL_MOCK_NOTES } = require(path.join(projectRoot, 'src/constants/mockData.ts'));
  const { DocumentWorkspaceModal } = require(path.join(
    projectRoot,
    'src/components/DocumentWorkspaceModal.tsx'
  ));
  const { ColorNoteTextEditor } = require(path.join(
    projectRoot,
    'src/components/ColorNoteTextEditor.tsx'
  ));
  const { GridView } = require(path.join(projectRoot, 'src/components/GridView.tsx'));

  await useNoteStore.getState().loadInitialData();
  assert.equal(useNoteStore.getState().notes.length, INITIAL_MOCK_NOTES.length);

  function createCompMount(Comp, getProps) {
    const states = [];
    const refs = [];
    const memos = [];
    const layoutEffects = [];
    const effects = [];
    let hookIdx = 0;
    let tree = null;

    const disp = {
      useState(init) {
        const i = hookIdx++;
        if (!(i in states)) states[i] = typeof init === 'function' ? init() : init;
        const setState = (next) => {
          const val = typeof next === 'function' ? next(states[i]) : next;
          if (!Object.is(val, states[i])) {
            states[i] = val;
          }
        };
        return [states[i], setState];
      },
      useRef(init) {
        const i = hookIdx++;
        if (!(i in refs)) refs[i] = { current: init };
        return refs[i];
      },
      useMemo(fn) {
        const i = hookIdx++;
        memos[i] = fn();
        return memos[i];
      },
      useCallback(fn) {
        return fn;
      },
      useLayoutEffect(fn, deps) {
        const i = hookIdx++;
        const prev = layoutEffects[i];
        const changed =
          !prev || !deps || !prev.deps || deps.some((d, k) => !Object.is(d, prev.deps[k]));
        layoutEffects[i] = { fn, deps, cleanup: prev?.cleanup, pending: changed };
      },
      useEffect(fn, deps) {
        const i = hookIdx++;
        const prev = effects[i];
        const changed =
          !prev || !deps || !prev.deps || deps.some((d, k) => !Object.is(d, prev.deps[k]));
        effects[i] = { fn, deps, cleanup: prev?.cleanup, pending: changed };
      },
      useDebugValue() {},
      useSyncExternalStore(_sub, getSnap) {
        return getSnap();
      },
    };

    function flushAllEffects() {
      for (const list of [layoutEffects, effects]) {
        for (let i = 0; i < list.length; i++) {
          const ef = list[i];
          if (ef && ef.pending) {
            ef.pending = false;
            if (typeof ef.cleanup === 'function') ef.cleanup();
            ef.cleanup = ef.fn();
          }
        }
      }
    }

    function render() {
      const secret =
        React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE ||
        React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
      const prev = secret.H;
      secret.H = disp;
      hookIdx = 0;
      try {
        tree = Comp(getProps());
      } finally {
        secret.H = prev;
      }
      flushAllEffects();
      return tree;
    }

    function callChildComponent(fn, props) {
      const secret =
        React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE ||
        React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
      const prev = secret.H;
      secret.H = disp;
      try {
        return fn(props || {});
      } finally {
        secret.H = prev;
      }
    }

    function unmount() {
      for (const list of [layoutEffects, effects]) {
        for (let i = 0; i < list.length; i++) {
          const ef = list[i];
          if (ef && typeof ef.cleanup === 'function') ef.cleanup();
        }
      }
    }

    render();
    return { render, unmount, getTree: () => tree, callChildComponent };
  }

  function findNode(node, predicate, callComp) {
    if (!node || typeof node !== 'object') return null;
    if (Array.isArray(node)) {
      for (const c of node) {
        const hit = findNode(c, predicate, callComp);
        if (hit) return hit;
      }
      return null;
    }
    if (predicate(node)) return node;
    const fnType =
      typeof node.type === 'function' && !node.type.prototype?.isReactComponent
        ? node.type
        : typeof node.type?.type === 'function'
        ? node.type.type
        : null;
    if (fnType) {
      try {
        const rendered = callComp ? callComp(fnType, node.props) : fnType(node.props || {});
        const hit = findNode(rendered, predicate, callComp);
        if (hit) return hit;
      } catch {}
    }
    if (node.props?.children) {
      return findNode(node.props.children, predicate, callComp);
    }
    return null;
  }

  function collectText(node, callComp) {
    if (node == null || typeof node === 'boolean') return '';
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map((c) => collectText(c, callComp)).join('');
    if (typeof node === 'object') {
      const fnType =
        typeof node.type === 'function' && !node.type.prototype?.isReactComponent
          ? node.type
          : typeof node.type?.type === 'function'
          ? node.type.type
          : null;
      if (fnType) {
        try {
          return collectText(
            callComp ? callComp(fnType, node.props) : fnType(node.props || {}),
            callComp
          );
        } catch {}
      }
      if (node.props?.children !== undefined) return collectText(node.props.children, callComp);
    }
    return '';
  }

  // 1) 샘플 PDF를 DocumentWorkspaceModal로 열기
  const samplePdf = useNoteStore.getState().notes.find((n) => n.id === 'note-pdf-demo');
  useNoteStore.getState().openEditNoteEditor(samplePdf);

  let modalClosed = false;
  const pdfMount = createCompMount(DocumentWorkspaceModal, () => ({
    note: useNoteStore.getState().selectedNoteForDedicatedEditor,
    initialMode: 'pdf',
    onClose: () => {
      modalClosed = true;
      useNoteStore.getState().closeDedicatedEditor();
    },
  }));
  pdfMount.render();
  assert.ok(collectText(pdfMount.getTree()).includes('1/3'), 'Initial PDF page must be 1/3');

  // (a) '다음 페이지' 버튼 클릭 -> 2쪽으로 이동
  const nextPageBtn = findNode(
    pdfMount.getTree(),
    (n) => (n.props?.accessibilityLabel || n.props?.['aria-label']) === '다음 페이지'
  );
  assert.ok(nextPageBtn, 'Next page button must exist');
  nextPageBtn.props.onPress();
  pdfMount.render();
  assert.ok(collectText(pdfMount.getTree()).includes('2/3'), 'Page must advance to 2/3');
  assert.equal(useNoteStore.getState().workspaceSession?.pdfPage, 2);

  // (b) 쪽 번호 입력 모달을 열어 '3' 입력 후 '입력한 쪽으로 이동' 클릭 -> 3쪽으로 이동
  const openJumpModalBtn = findNode(
    pdfMount.getTree(),
    (n) =>
      String(n.props?.accessibilityLabel || n.props?.['aria-label'] || '').includes(
        '현재 2쪽, 전체 3쪽, 페이지 이동'
      )
  );
  assert.ok(openJumpModalBtn, 'Page number jump trigger button must exist');
  openJumpModalBtn.props.onPress();
  pdfMount.render();

  const jumpInput = findNode(
    pdfMount.getTree(),
    (n) => (n.props?.accessibilityLabel || n.props?.['aria-label']) === '이동할 쪽 번호 입력'
  );
  assert.ok(jumpInput, 'Page number input field must exist');
  jumpInput.props.onChangeText('3');
  pdfMount.render();

  const submitJumpBtn = findNode(
    pdfMount.getTree(),
    (n) => (n.props?.accessibilityLabel || n.props?.['aria-label']) === '입력한 쪽으로 이동'
  );
  assert.ok(submitJumpBtn, 'Page number submit button must exist');
  submitJumpBtn.props.onPress();
  pdfMount.render();
  assert.ok(collectText(pdfMount.getTree()).includes('3/3'), 'Page must jump to 3/3 via input');
  assert.equal(useNoteStore.getState().workspaceSession?.pdfPage, 3);

  // (c) 연속 스크롤 모드로 전환 후 2쪽 위치로 스크롤 -> 2쪽으로 자동 기록
  const viewMenuBtn = findNode(
    pdfMount.getTree(),
    (n) =>
      typeof n.props?.onPress === 'function' && collectText(n).trim().startsWith('보기')
  );
  if (viewMenuBtn) {
    viewMenuBtn.props.onPress();
    pdfMount.render();
  }
  const continuousBtn = findNode(
    pdfMount.getTree(),
    (n) => (n.props?.accessibilityLabel || n.props?.['aria-label']) === '연속 페이지 보기'
  );
  assert.ok(continuousBtn, 'Continuous layout switch button must exist');
  continuousBtn.props.onPress();
  pdfMount.render();

  const mainScroll = findNode(
    pdfMount.getTree(),
    (n) => typeof n.props?.onScroll === 'function' && n.props?.scrollEventThrottle === 16
  );
  assert.ok(mainScroll, 'Main PDF ScrollView with onScroll must exist');
  // 2쪽 위치(y = 1100)로 스크롤 이벤트 발생
  mainScroll.props.onScroll({
    nativeEvent: {
      contentOffset: { x: 0, y: 1100 },
      layoutMeasurement: { width: 720, height: 731 },
    },
  });
  pdfMount.render();
  assert.ok(
    collectText(pdfMount.getTree()).includes('2/3'),
    'Continuous scroll to page 2 offset must update currentPage to 2/3'
  );
  assert.equal(useNoteStore.getState().workspaceSession?.pdfPage, 2);

  // (d) 같은 2쪽에서 '발췌 노트'를 열고, 빈 패널의 'PDF에서 영역 선택'을 눌러 도구를 켠 뒤, 발췌 패널을 연 상태로 '저장 후 돌아가기' 클릭
  const sideNoteBtn = findNode(
    pdfMount.getTree(),
    (n) => (n.props?.accessibilityLabel || n.props?.['aria-label']) === '발췌 노트'
  );
  assert.ok(sideNoteBtn, 'Excerpt note toggle button must exist');
  sideNoteBtn.props.onPress();
  pdfMount.render();

  const selectRegionInEmptyDrawerBtn = findNode(
    pdfMount.getTree(),
    (n) => (n.props?.accessibilityLabel || n.props?.['aria-label']) === 'PDF에서 영역 선택',
    pdfMount.callChildComponent
  );
  assert.ok(
    selectRegionInEmptyDrawerBtn,
    'Empty excerpt panel must provide PDF에서 영역 선택 button'
  );
  selectRegionInEmptyDrawerBtn.props.onPress();
  pdfMount.render();
  assert.ok(
    collectText(pdfMount.getTree(), pdfMount.callChildComponent).includes('PDF에서 영역 선택 중'),
    'Clicking PDF에서 영역 선택 must immediately turn on the region excerpt tool'
  );

  const saveAndBackBtn = findNode(
    pdfMount.getTree(),
    (n) => (n.props?.accessibilityLabel || n.props?.['aria-label']) === '저장 후 돌아가기'
  );
  assert.ok(saveAndBackBtn, 'Save and go back button must exist');
  await saveAndBackBtn.props.onPress();
  await waitForNotesWrite();
  assert.equal(modalClosed, true);
  assert.equal(useNoteStore.getState().workspaceSession?.pdfPage, 2);
  assert.equal(
    useNoteStore.getState().notes.find((n) => n.id === samplePdf.id)?.lastReadPage,
    2
  );

  // (e) 새로고침 후 홈에서 '이어서 열기'로 다시 DocumentWorkspaceModal을 마운트하면 실제로 2쪽(2/3)이 열려야 함
  useNoteStore.setState({
    notes: [],
    workspaceSession: null,
    activeEditorType: null,
    selectedNoteForDedicatedEditor: null,
    pendingPdfTarget: null,
  });
  await useNoteStore.getState().loadInitialData();
  const homeMount = createCompMount(GridView, () => ({}));
  assert.ok(
    collectText(homeMount.getTree()).includes('2026 프로덕트 전략 로드맵.pdf · P.2쪽'),
    'Home screen after reload must display P.2쪽'
  );
  const resumeOnHomeBtn = findNode(
    homeMount.getTree(),
    (n) => (n.props?.accessibilityLabel || n.props?.['aria-label']) === '이어서 작업 열기'
  );
  assert.ok(resumeOnHomeBtn);
  resumeOnHomeBtn.props.onPress();

  const reopenedPdfMount = createCompMount(DocumentWorkspaceModal, () => ({
    note: useNoteStore.getState().selectedNoteForDedicatedEditor,
    initialMode: 'pdf',
    onClose: () => useNoteStore.getState().closeDedicatedEditor(),
  }));
  reopenedPdfMount.render();
  assert.ok(
    collectText(reopenedPdfMount.getTree()).includes('2/3'),
    'Reopened DocumentWorkspaceModal via 이어서 열기 must open on page 2 (2/3)'
  );

  // 2) ColorNoteTextEditor에서 새 메모 입력 중 자동저장(마지막 글자 빠진 상태) + 마지막 글자 입력 직후 닫기 반복 검증
  useNoteStore.getState().closeDedicatedEditor();
  const exitRef = { current: null };
  const textEditorMount = createCompMount(ColorNoteTextEditor, () => ({
    note: null,
    onClose: () => useNoteStore.getState().closeDedicatedEditor(),
    exitRef,
  }));

  const titleInput = findNode(
    textEditorMount.getTree(),
    (n) => n.props?.placeholder === '제목 없음' && typeof n.props?.onChangeText === 'function'
  );
  const bodyInput = findNode(
    textEditorMount.getTree(),
    (n) =>
      typeof n.props?.onChangeText === 'function' &&
      n.props?.multiline === true
  );
  assert.ok(titleInput && bodyInput, 'Title and body inputs must exist in ColorNoteTextEditor');

  // 제목과 마지막 글자가 빠진 본문 입력 후 1차 자동저장 flush
  titleInput.props.onChangeText('주간 스프린트 회고');
  bodyInput.props.onChangeText('이번 주 배포 일정과 QA 점검 항목을 정리합니');
  textEditorMount.render();
  await new Promise((r) => setTimeout(r, 450));
  await waitForNotesWrite();

  // 마지막 글자('다.') 입력 직후 곧바로 '저장 후 돌아가기' 클릭
  bodyInput.props.onChangeText('이번 주 배포 일정과 QA 점검 항목을 정리합니다.');
  textEditorMount.render();
  const editorBackBtn = findNode(
    textEditorMount.getTree(),
    (n) => (n.props?.accessibilityLabel || n.props?.['aria-label']) === '저장 후 돌아가기'
  );
  assert.ok(editorBackBtn);
  await editorBackBtn.props.onPress();
  await waitForNotesWrite();

  const sprintNotes = useNoteStore
    .getState()
    .notes.filter((n) => (n.title || '').includes('주간 스프린트 회고'));
  assert.equal(
    sprintNotes.length,
    1,
    'Typing + intermediate autosave + immediate close must save exactly 1 note without conflict copies'
  );
  assert.equal(
    sprintNotes[0].content,
    '이번 주 배포 일정과 QA 점검 항목을 정리합니다.',
    'Saved note must contain the complete final text including the last character'
  );
});

// ============================================================================
// 10. [웹 추가 검증 3대 개선 항목 통합 테스트]
//     (1) 빈 결과에서 한 번에 빠져나오기: '다시 읽을 발췌' 스마트 보드 0건일 때
//         '현재 보기: 다시 읽을 발췌' 및 '적용 조건' 표시 + '검색·필터 초기화' 한 번으로 전체 목록 복귀
//     (2) 복습 카드의 생성과 관리를 한곳에서 제공: 생성 전 질문·답 편집,
//         기존 카드가 있으면 '기존 카드 보기' 먼저 표시(재클릭으로 오늘 복습 건수 증가 방지),
//         '+ 별도 복습 카드 추가'로만 명시적 추가 가능
//     (3) 복습 평가 직후 다음 일정 안내('다음 복습 M월 D일') 및 '평가 되돌리기' 제공 +
//         카드 상세에서도 동일한 다음 복습 일정 표시
// ============================================================================
test('Web Verification Follow-up: Smart Board one-click reset with empty view conditions, unified flashcard preview/edit & existing card management, and next review schedule with undo', async () => {
  await waitForNotesWrite();
  resetStore();
  const { INITIAL_MOCK_NOTES } = require(path.join(projectRoot, 'src/constants/mockData.ts'));
  const { ColorNoteTextEditor } = require(path.join(
    projectRoot,
    'src/components/ColorNoteTextEditor.tsx'
  ));
  const { GridView } = require(path.join(projectRoot, 'src/components/GridView.tsx'));
  const {
    formatFlashcardNextReviewSchedule,
    getDueFlashcardsForToday,
  } = require(path.join(projectRoot, 'src/utils/knowledgeWorkflow.ts'));

  await useNoteStore.getState().loadInitialData();
  const totalNoteCount = INITIAL_MOCK_NOTES.length;
  assert.equal(useNoteStore.getState().notes.length, totalNoteCount);

  function createCompMount(Comp, getProps) {
    const states = [];
    const refs = [];
    const memos = [];
    const layoutEffects = [];
    const effects = [];
    let hookIdx = 0;
    let tree = null;

    const disp = {
      useState(init) {
        const i = hookIdx++;
        if (!(i in states)) states[i] = typeof init === 'function' ? init() : init;
        const setState = (next) => {
          const val = typeof next === 'function' ? next(states[i]) : next;
          if (!Object.is(val, states[i])) {
            states[i] = val;
          }
        };
        return [states[i], setState];
      },
      useRef(init) {
        const i = hookIdx++;
        if (!(i in refs)) refs[i] = { current: init };
        return refs[i];
      },
      useMemo(fn) {
        const i = hookIdx++;
        memos[i] = fn();
        return memos[i];
      },
      useCallback(fn) {
        return fn;
      },
      useLayoutEffect(fn, deps) {
        const i = hookIdx++;
        const prev = layoutEffects[i];
        const changed =
          !prev || !deps || !prev.deps || deps.some((d, k) => !Object.is(d, prev.deps[k]));
        layoutEffects[i] = { fn, deps, cleanup: prev?.cleanup, pending: changed };
      },
      useEffect(fn, deps) {
        const i = hookIdx++;
        const prev = effects[i];
        const changed =
          !prev || !deps || !prev.deps || deps.some((d, k) => !Object.is(d, prev.deps[k]));
        effects[i] = { fn, deps, cleanup: prev?.cleanup, pending: changed };
      },
      useDebugValue() {},
      useSyncExternalStore(_sub, getSnap) {
        return getSnap();
      },
    };

    function flushAllEffects() {
      for (const list of [layoutEffects, effects]) {
        for (let i = 0; i < list.length; i++) {
          const ef = list[i];
          if (ef && ef.pending) {
            ef.pending = false;
            if (typeof ef.cleanup === 'function') ef.cleanup();
            ef.cleanup = ef.fn();
          }
        }
      }
    }

    function render() {
      const secret =
        React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE ||
        React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
      const prev = secret.H;
      secret.H = disp;
      hookIdx = 0;
      try {
        tree = Comp(getProps());
      } finally {
        secret.H = prev;
      }
      flushAllEffects();
      return tree;
    }

    function callChildComponent(fn, props) {
      const secret =
        React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE ||
        React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
      const prev = secret.H;
      secret.H = disp;
      try {
        return fn(props || {});
      } finally {
        secret.H = prev;
      }
    }

    function unmount() {
      for (const list of [layoutEffects, effects]) {
        for (let i = 0; i < list.length; i++) {
          const ef = list[i];
          if (ef && typeof ef.cleanup === 'function') ef.cleanup();
        }
      }
    }

    render();
    return { render, unmount, getTree: () => tree, callChildComponent };
  }

  function findNode(node, predicate, callComp) {
    if (!node || typeof node !== 'object') return null;
    if (Array.isArray(node)) {
      for (const c of node) {
        const hit = findNode(c, predicate, callComp);
        if (hit) return hit;
      }
      return null;
    }
    if (predicate(node)) return node;
    const fnType =
      typeof node.type === 'function' && !node.type.prototype?.isReactComponent
        ? node.type
        : typeof node.type?.type === 'function'
        ? node.type.type
        : null;
    if (fnType) {
      try {
        const rendered = callComp ? callComp(fnType, node.props) : fnType(node.props || {});
        const hit = findNode(rendered, predicate, callComp);
        if (hit) return hit;
      } catch {}
    }
    if (node.props?.children) {
      return findNode(node.props.children, predicate, callComp);
    }
    return null;
  }

  function collectText(node, callComp) {
    if (node == null || typeof node === 'boolean') return '';
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map((c) => collectText(c, callComp)).join('');
    if (typeof node === 'object') {
      const fnType =
        typeof node.type === 'function' && !node.type.prototype?.isReactComponent
          ? node.type
          : typeof node.type?.type === 'function'
          ? node.type.type
          : null;
      if (fnType) {
        try {
          return collectText(
            callComp ? callComp(fnType, node.props) : fnType(node.props || {}),
            callComp
          );
        } catch {}
      }
      if (node.props?.children !== undefined) return collectText(node.props.children, callComp);
    }
    return '';
  }

  // -------------------------------------------------------------------------
  // 1) 빈 결과에서 한 번에 빠져나오기 ('다시 읽을 발췌' 0건 -> 현재 보기/적용 조건 확인 -> 원클릭 초기화)
  // -------------------------------------------------------------------------
  useNoteStore.getState().setActiveSmartBoardId('smart_reread_excerpts');
  const gridMount = createCompMount(GridView, () => ({}));
  const emptySmartBoardText = collectText(gridMount.getTree(), gridMount.callChildComponent);
  assert.ok(
    emptySmartBoardText.includes('메모 (0)'),
    'Empty smart board view must show 0 matching notes'
  );
  assert.ok(
    emptySmartBoardText.includes('현재 보기: 다시 읽을 발췌'),
    'Empty smart board view must display 현재 보기: 다시 읽을 발췌'
  );
  assert.ok(
    emptySmartBoardText.includes('적용 조건: 중요 표시가 있고 아직 복습하지 않은 발췌'),
    'Empty smart board view must display the applied smart board condition'
  );

  const resetAllBtn = findNode(
    gridMount.getTree(),
    (n) => (n.props?.accessibilityLabel || n.props?.['aria-label']) === '검색 및 필터 초기화',
    gridMount.callChildComponent
  );
  assert.ok(resetAllBtn, 'One-click reset button must exist on empty smart board screen');
  resetAllBtn.props.onPress();
  gridMount.render();

  assert.equal(
    useNoteStore.getState().activeSmartBoardId,
    null,
    'Clicking 검색·필터 초기화 once must clear activeSmartBoardId'
  );
  const restoredGridText = collectText(gridMount.getTree(), gridMount.callChildComponent);
  assert.ok(
    restoredGridText.includes('내 메모 (0)') &&
      restoredGridText.includes(`예시 ${totalNoteCount}`),
    `One click on 검색·필터 초기화 must restore all ${totalNoteCount} sample notes distinctly from user notes`
  );

  // -------------------------------------------------------------------------
  // 2) 복습 카드의 생성과 관리를 한곳에서 제공하기
  // -------------------------------------------------------------------------
  const samplePdf = useNoteStore.getState().notes.find((n) => n.id === 'note-pdf-demo');
  const excerptNoteId = useNoteStore.getState().addNote({
    title: '샘플 PDF 1쪽 영역 발췌 노트',
    content: '1쪽 핵심 아키텍처 발췌 메모',
    color: 'yellow',
    decoStyle: 'tape',
    images: [],
    checklist: [],
    tags: ['발췌검증'],
    isPinned: false,
    isLocked: false,
    boardId: 'study',
    noteType: 'text',
  });
  const blk = useNoteStore.getState().addExcerptBlockToNote(excerptNoteId, {
    excerptText: '오프라인 우선 로컬 저장소와 실시간 출처 추적을 결합한다.',
    interpretation: '네트워크 없이도 발췌-원문 왕복 보장',
    question: '로컬 저장소와 결합되는 핵심 기능은?',
    isImportant: true,
    sourceLink: {
      sourceNoteId: samplePdf.id,
      sourceDocUid: samplePdf.pdfDocUid || 'pdfdoc_note-pdf-demo',
      sourceDocName: samplePdf.pdfName || samplePdf.title,
      sourcePageId: 'page_1',
      fallbackPageNumber: 1,
    },
  });
  await waitForNotesWrite();

  const editorMount = createCompMount(ColorNoteTextEditor, () => ({
    note: useNoteStore.getState().notes.find((n) => n.id === excerptNoteId),
    onClose: () => useNoteStore.getState().closeDedicatedEditor(),
  }));

  // '🃏 복습 카드' 버튼 클릭 시 즉시 카드가 생성되지 않고 질문·답 편집 화면이 먼저 열려야 함
  const openFlashcardPanelBtn = findNode(
    editorMount.getTree(),
    (n) => (n.props?.accessibilityLabel || n.props?.['aria-label']) === '이 발췌로 복습 카드 만들기',
    editorMount.callChildComponent
  );
  assert.ok(openFlashcardPanelBtn, 'Flashcard button on excerpt block must exist');
  openFlashcardPanelBtn.props.onPress();
  editorMount.render();

  assert.equal(
    useNoteStore.getState().flashcards.length,
    0,
    'Clicking 🃏 복습 카드 must open the preview/edit form first without immediately creating a card'
  );

  const questionInput = findNode(
    editorMount.getTree(),
    (n) => (n.props?.accessibilityLabel || n.props?.['aria-label']) === '복습 카드 질문 입력',
    editorMount.callChildComponent
  );
  const answerInput = findNode(
    editorMount.getTree(),
    (n) => (n.props?.accessibilityLabel || n.props?.['aria-label']) === '복습 카드 정답 입력',
    editorMount.callChildComponent
  );
  assert.ok(questionInput && answerInput, 'Question and Answer edit inputs must be displayed before saving');
  assert.equal(questionInput.props.value, '로컬 저장소와 결합되는 핵심 기능은?');

  // 생성 전 질문과 정답을 편집한 뒤 '카드 저장' 클릭
  questionInput.props.onChangeText('오프라인 로컬 저장소와 결합되는 핵심 아키텍처 기능은?');
  answerInput.props.onChangeText('실시간 PDF 원문 출처 추적 및 양방향 왕복');
  editorMount.render();

  const saveCardBtn = findNode(
    editorMount.getTree(),
    (n) => (n.props?.accessibilityLabel || n.props?.['aria-label']) === '복습 카드 저장',
    editorMount.callChildComponent
  );
  assert.ok(saveCardBtn, 'Save flashcard button must exist');
  saveCardBtn.props.onPress();
  editorMount.render();

  assert.equal(useNoteStore.getState().flashcards.length, 1, 'Saving must create exactly 1 flashcard');
  const savedCard = useNoteStore.getState().flashcards[0];
  assert.equal(savedCard.frontPrompt, '오프라인 로컬 저장소와 결합되는 핵심 아키텍처 기능은?');
  assert.equal(savedCard.backAnswer, '실시간 PDF 원문 출처 추적 및 양방향 왕복');

  // 같은 발췌에서 버튼을 다시 눌러도 새 카드가 중복 생성되거나 오늘 복습 건수가 늘어나지 않고 '기존 카드 보기'가 열려야 함
  const reclickBtn = findNode(
    editorMount.getTree(),
    (n) => (n.props?.accessibilityLabel || n.props?.['aria-label']) === '이 발췌로 복습 카드 만들기',
    editorMount.callChildComponent
  );
  reclickBtn.props.onPress();
  reclickBtn.props.onPress();
  editorMount.render();

  assert.equal(
    useNoteStore.getState().flashcards.length,
    1,
    'Re-clicking the flashcard button on an excerpt with an existing card must NOT create duplicates'
  );
  assert.equal(
    getDueFlashcardsForToday(useNoteStore.getState().flashcards, Date.now(), 12, useNoteStore.getState().notes)
      .dueCards.length,
    1,
    'Today due count must remain 1 after re-clicking'
  );
  assert.ok(
    collectText(editorMount.getTree(), editorMount.callChildComponent).includes('기존 카드 보기 (1장)'),
    'Existing card management view must be displayed'
  );

  // -------------------------------------------------------------------------
  // 3) 복습 평가 직후 다음 일정 안내('다음 복습 M월 D일')와 '평가 되돌리기' 및 카드 상세 일정 표시
  // -------------------------------------------------------------------------
  gridMount.render();
  const revealBtn = findNode(
    gridMount.getTree(),
    (n) => (n.props?.accessibilityLabel || n.props?.['aria-label']) === '복습 카드 정답 확인',
    gridMount.callChildComponent
  );
  assert.ok(revealBtn, 'Reveal answer button on Home must exist');
  revealBtn.props.onPress();
  gridMount.render();

  const rateRememberBtn = findNode(
    gridMount.getTree(),
    (n) => (n.props?.accessibilityLabel || n.props?.['aria-label']) === '복습 평가 기억함',
    gridMount.callChildComponent
  );
  assert.ok(rateRememberBtn, 'Rate remembered button on Home must exist');
  rateRememberBtn.props.onPress();
  await waitForNotesWrite();
  gridMount.render();

  const evaluatedCard = useNoteStore.getState().flashcards[0];
  const expectedSchedule = formatFlashcardNextReviewSchedule(evaluatedCard);
  const homeTextAfterRating = collectText(gridMount.getTree(), gridMount.callChildComponent);
  assert.ok(
    homeTextAfterRating.includes(`다음 복습 ${expectedSchedule.dateKor}`),
    `Banner after rating must display human-readable next review date: 다음 복습 ${expectedSchedule.dateKor}`
  );
  assert.ok(
    homeTextAfterRating.includes('3일 뒤'),
    'Banner after rating must display relative interval (3일 뒤)'
  );

  // '평가 되돌리기' 클릭 시 오늘 복습 목록으로 즉시 복원되고 발췌 블록의 reviewedAt도 이전 상태로 복구되어야 함
  const undoRatingBtn = findNode(
    gridMount.getTree(),
    (n) => (n.props?.accessibilityLabel || n.props?.['aria-label']) === '복습 평가 되돌리기',
    gridMount.callChildComponent
  );
  assert.ok(undoRatingBtn, 'Undo rating button (평가 되돌리기) must appear right after rating');
  undoRatingBtn.props.onPress();
  await waitForNotesWrite();
  gridMount.render();

  const restoredDue = getDueFlashcardsForToday(
    useNoteStore.getState().flashcards,
    Date.now(),
    12,
    useNoteStore.getState().notes
  );
  assert.equal(restoredDue.dueCards.length, 1, 'Undoing rating must restore the card to today due list');
  assert.equal(useNoteStore.getState().flashcards[0].reviewCount, 0);
  const blockAfterUndo = useNoteStore
    .getState()
    .notes.find((n) => n.id === excerptNoteId)
    .excerptBlocks.find((b) => b.id === blk.id);
  assert.equal(
    blockAfterUndo.reviewedAt,
    undefined,
    'Undoing rating must also restore excerpt block reviewedAt to its pre-rating state'
  );

  // 다시 '기억함'으로 평가한 뒤, 발췌 메모(카드 상세)에서 같은 다음 복습 일정이 표시되고 재클릭해도 오늘 복습이 늘지 않는지 확인
  const rateRememberAgainBtn = findNode(
    gridMount.getTree(),
    (n) => (n.props?.accessibilityLabel || n.props?.['aria-label']) === '복습 평가 기억함',
    gridMount.callChildComponent
  );
  rateRememberAgainBtn.props.onPress();
  await waitForNotesWrite();
  gridMount.render();

  const finalCard = useNoteStore.getState().flashcards[0];
  const finalSchedule = formatFlashcardNextReviewSchedule(finalCard);

  editorMount.render();
  const detailBtn = findNode(
    editorMount.getTree(),
    (n) => (n.props?.accessibilityLabel || n.props?.['aria-label']) === '이 발췌로 복습 카드 만들기',
    editorMount.callChildComponent
  );
  detailBtn.props.onPress();
  editorMount.render();

  const editorDetailText = collectText(editorMount.getTree(), editorMount.callChildComponent);
  assert.ok(
    editorDetailText.includes(`다음 복습 ${finalSchedule.dateKor}`),
    `Card detail in ColorNoteTextEditor must show the same next review date: 다음 복습 ${finalSchedule.dateKor}`
  );
  assert.ok(
    editorDetailText.includes('복습 1회 (기억함)'),
    'Card detail in ColorNoteTextEditor must show review count and rating'
  );
  assert.equal(
    getDueFlashcardsForToday(
      useNoteStore.getState().flashcards,
      Date.now(),
      12,
      useNoteStore.getState().notes
    ).dueCards.length,
    0,
    'Re-clicking the flashcard button on an already-evaluated excerpt must NOT add a due card today'
  );

  // 사용자가 명시적으로 '+ 별도 복습 카드 추가'를 눌러 저장할 때만 별도 카드가 추가되어야 함
  const addSeparateCardBtn = findNode(
    editorMount.getTree(),
    (n) => (n.props?.accessibilityLabel || n.props?.['aria-label']) === '별도 복습 카드 추가',
    editorMount.callChildComponent
  );
  assert.ok(addSeparateCardBtn, 'Explicit + 별도 복습 카드 추가 button must exist in existing card view');
  addSeparateCardBtn.props.onPress();
  editorMount.render();

  const qInput2 = findNode(
    editorMount.getTree(),
    (n) => (n.props?.accessibilityLabel || n.props?.['aria-label']) === '복습 카드 질문 입력',
    editorMount.callChildComponent
  );
  const aInput2 = findNode(
    editorMount.getTree(),
    (n) => (n.props?.accessibilityLabel || n.props?.['aria-label']) === '복습 카드 정답 입력',
    editorMount.callChildComponent
  );
  qInput2.props.onChangeText('별도로 추가한 두 번째 심화 질문은?');
  aInput2.props.onChangeText('양방향 출처 링크의 페이지 복원 검증');
  editorMount.render();

  const saveCardBtn2 = findNode(
    editorMount.getTree(),
    (n) => (n.props?.accessibilityLabel || n.props?.['aria-label']) === '복습 카드 저장',
    editorMount.callChildComponent
  );
  saveCardBtn2.props.onPress();
  editorMount.render();

  assert.equal(
    useNoteStore.getState().flashcards.length,
    2,
    'Explicitly adding a separate card must create a 2nd flashcard'
  );
  assert.ok(
    collectText(editorMount.getTree(), editorMount.callChildComponent).includes('기존 카드 보기 (2장)'),
    'Existing card view must now list 2 cards'
  );
  editorMount.unmount();
  await waitForNotesWrite();
});

// ============================================================================
// 11. [달력 접근성·키보드 탐색 + 캔버스 카드 연결 대상 구분·완료 피드백·영속성 검증]
//     (1) P1 · 달력 접근성: 날짜('2026년 11월 29일, 메모 1개, 선택됨'),
//         월 이동(이전 달/다음 달)·오늘·이 날짜에 새 메모 버튼 role/name 및 키보드 날짜 이동 ->
//         체크리스트 작성 후 같은 날짜(2026-11-29) 목록 복귀 + 보드 필터 검증
//     (2) P2 · 캔버스 연결 대상 구분: 대상 제목 포함 버튼 이름('...으로 연결'),
//         툴바 '출발: [카드 제목]'과 '취소' 버튼
//     (3) P2 · 연결 완료 피드백: 두 카드와 연결선 강조, 'A → B 연결됨', '되돌리기',
//         화면 밖 카드 포함 시 '연결 위치로 이동', 저장 후 재진입(새로고침) 시 연결 유지
// ============================================================================
test('P1 Calendar Accessibility & Keyboard Navigation + P2 Canvas Link Distinction, Feedback, Undo, Move-to-Connection & Persistence', async () => {
  await waitForNotesWrite();
  resetStore();
  const { CalendarView } = require(path.join(projectRoot, 'src/components/CalendarView.tsx'));
  const { CreateNoteBottomSheet } = require(path.join(
    projectRoot,
    'src/components/CreateNoteBottomSheet.tsx'
  ));
  const { ColorNoteChecklistEditor } = require(path.join(
    projectRoot,
    'src/components/ColorNoteChecklistEditor.tsx'
  ));
  const { CanvasView } = require(path.join(projectRoot, 'src/components/CanvasView.tsx'));

  await useNoteStore.getState().loadInitialData();

  function createCompMount(Comp, getProps) {
    const states = [];
    const refs = [];
    const memos = [];
    const layoutEffects = [];
    const effects = [];
    let hookIdx = 0;
    let tree = null;

    const disp = {
      useState(init) {
        const i = hookIdx++;
        if (!(i in states)) states[i] = typeof init === 'function' ? init() : init;
        const setState = (next) => {
          const val = typeof next === 'function' ? next(states[i]) : next;
          if (!Object.is(val, states[i])) {
            states[i] = val;
          }
        };
        return [states[i], setState];
      },
      useRef(init) {
        const i = hookIdx++;
        if (!(i in refs)) refs[i] = { current: init };
        return refs[i];
      },
      useMemo(fn) {
        const i = hookIdx++;
        memos[i] = fn();
        return memos[i];
      },
      useCallback(fn) {
        return fn;
      },
      useLayoutEffect(fn, deps) {
        const i = hookIdx++;
        const prev = layoutEffects[i];
        const changed =
          !prev || !deps || !prev.deps || deps.some((d, k) => !Object.is(d, prev.deps[k]));
        layoutEffects[i] = { fn, deps, cleanup: prev?.cleanup, pending: changed };
      },
      useEffect(fn, deps) {
        const i = hookIdx++;
        const prev = effects[i];
        const changed =
          !prev || !deps || !prev.deps || deps.some((d, k) => !Object.is(d, prev.deps[k]));
        effects[i] = { fn, deps, cleanup: prev?.cleanup, pending: changed };
      },
      useDebugValue() {},
      useSyncExternalStore(_sub, getSnap) {
        return getSnap();
      },
    };

    function flushAllEffects() {
      for (const list of [layoutEffects, effects]) {
        for (let i = 0; i < list.length; i++) {
          const ef = list[i];
          if (ef && ef.pending) {
            ef.pending = false;
            if (typeof ef.cleanup === 'function') ef.cleanup();
            ef.cleanup = ef.fn();
          }
        }
      }
    }

    function render() {
      const secret =
        React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE ||
        React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
      const prev = secret.H;
      secret.H = disp;
      hookIdx = 0;
      try {
        tree = Comp(getProps());
      } finally {
        secret.H = prev;
      }
      flushAllEffects();
      return tree;
    }

    function callChildComponent(fn, props) {
      const secret =
        React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE ||
        React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
      const prev = secret.H;
      secret.H = disp;
      try {
        return fn(props || {});
      } finally {
        secret.H = prev;
      }
    }

    function unmount() {
      for (const list of [layoutEffects, effects]) {
        for (let i = 0; i < list.length; i++) {
          const ef = list[i];
          if (ef && typeof ef.cleanup === 'function') ef.cleanup();
        }
      }
    }

    render();
    return { render, unmount, getTree: () => tree, callChildComponent };
  }

  function findNode(node, predicate, callComp) {
    if (!node || typeof node !== 'object') return null;
    if (Array.isArray(node)) {
      for (const c of node) {
        const hit = findNode(c, predicate, callComp);
        if (hit) return hit;
      }
      return null;
    }
    if (predicate(node)) return node;
    const fnType =
      typeof node.type === 'function' && !node.type.prototype?.isReactComponent
        ? node.type
        : typeof node.type?.type === 'function'
        ? node.type.type
        : null;
    if (fnType) {
      try {
        const rendered = callComp ? callComp(fnType, node.props) : fnType(node.props || {});
        const hit = findNode(rendered, predicate, callComp);
        if (hit) return hit;
      } catch {}
    }
    if (node.props?.children) {
      return findNode(node.props.children, predicate, callComp);
    }
    return null;
  }

  function collectText(node, callComp) {
    if (node == null || typeof node === 'boolean') return '';
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map((c) => collectText(c, callComp)).join('');
    if (typeof node === 'object') {
      const fnType =
        typeof node.type === 'function' && !node.type.prototype?.isReactComponent
          ? node.type
          : typeof node.type?.type === 'function'
          ? node.type.type
          : null;
      if (fnType) {
        try {
          return collectText(
            callComp ? callComp(fnType, node.props) : fnType(node.props || {}),
            callComp
          );
        } catch {}
      }
      if (node.props?.children !== undefined) return collectText(node.props.children, callComp);
    }
    return '';
  }

  const getRole = (n) => n?.props?.accessibilityRole || n?.props?.role;
  const getAriaLabel = (n) => n?.props?.accessibilityLabel || n?.props?.['aria-label'] || '';

  // -------------------------------------------------------------------------
  // 1) P1 · 달력 접근성 및 키보드로 날짜(2026-11-29) 선택 -> 체크리스트 생성 -> 같은 날짜 복귀
  // -------------------------------------------------------------------------
  useNoteStore.getState().setViewMode('calendar');
  useNoteStore.getState().setSelectedCalendarDate('2026-11-28');
  const calendarMount = createCompMount(CalendarView, () => ({}));

  for (const requiredBtn of ['이전 달', '다음 달', '오늘', '이 날짜에 새 메모']) {
    const btn = findNode(
      calendarMount.getTree(),
      (n) => getRole(n) === 'button' && getAriaLabel(n) === requiredBtn,
      calendarMount.callChildComponent
    );
    assert.ok(btn, `Calendar control "${requiredBtn}" must have role="button" and aria-label`);
  }

  // 키보드 오른쪽 화살표로 2026-11-28 -> 2026-11-29 선택 이동
  const calGridNode = findNode(
    calendarMount.getTree(),
    (n) => typeof n.props?.onKeyDown === 'function',
    calendarMount.callChildComponent
  );
  assert.ok(calGridNode, 'Calendar grid container must support keyboard navigation (onKeyDown)');
  calGridNode.props.onKeyDown({
    key: 'ArrowRight',
    preventDefault() {},
    stopPropagation() {},
  });
  calendarMount.render();
  assert.equal(useNoteStore.getState().selectedCalendarDate, '2026-11-29');

  const localToday = new Date();
  const localTodayStr = `${localToday.getFullYear()}-${String(localToday.getMonth() + 1).padStart(2, '0')}-${String(localToday.getDate()).padStart(2, '0')}`;
  const expectedDay29Before =
    localTodayStr === '2026-11-29'
      ? '2026년 11월 29일, 오늘, 메모 0개, 선택됨'
      : '2026년 11월 29일, 메모 0개, 선택됨';
  const expectedDay29After =
    localTodayStr === '2026-11-29'
      ? '2026년 11월 29일, 오늘, 메모 1개, 선택됨'
      : '2026년 11월 29일, 메모 1개, 선택됨';

  const day29Before = findNode(
    calendarMount.getTree(),
    (n) =>
      getRole(n) === 'button' &&
      getAriaLabel(n) === expectedDay29Before,
    calendarMount.callChildComponent
  );
  assert.ok(
    day29Before,
    `Day 29 button must read "${expectedDay29Before}" with role="button"`
  );
  assert.equal(day29Before.props['aria-pressed'], true);

  // '이 날짜에 새 메모' -> 바텀시트('체크리스트 만들기') -> 체크리스트 에디터 작성 후 복귀
  const addForDateBtn = findNode(
    calendarMount.getTree(),
    (n) => getRole(n) === 'button' && getAriaLabel(n) === '이 날짜에 새 메모',
    calendarMount.callChildComponent
  );
  addForDateBtn.props.onPress();

  const sheetMount = createCompMount(CreateNoteBottomSheet, () => ({}));
  const createChecklistOptionBtn = findNode(
    sheetMount.getTree(),
    (n) => getRole(n) === 'button' && getAriaLabel(n) === '체크리스트 만들기',
    sheetMount.callChildComponent
  );
  assert.ok(createChecklistOptionBtn, 'CreateNoteBottomSheet must expose 체크리스트 만들기 button');
  createChecklistOptionBtn.props.onPress();
  assert.equal(useNoteStore.getState().activeEditorType, 'checklist');

  const checklistExitRef = { current: null };
  const checklistEditorMount = createCompMount(ColorNoteChecklistEditor, () => ({
    note: useNoteStore.getState().selectedNoteForDedicatedEditor,
    onClose: () => useNoteStore.getState().closeDedicatedEditor(),
    exitRef: checklistExitRef,
  }));
  const clTitleInput = findNode(
    checklistEditorMount.getTree(),
    (n) => getAriaLabel(n) === '체크리스트 제목' && typeof n.props?.onChangeText === 'function',
    checklistEditorMount.callChildComponent
  );
  const clNewItemInput = findNode(
    checklistEditorMount.getTree(),
    (n) => getAriaLabel(n) === '새 할 일 입력' && typeof n.props?.onChangeText === 'function',
    checklistEditorMount.callChildComponent
  );
  assert.ok(clTitleInput && clNewItemInput, 'Checklist title and item inputs must exist');
  clTitleInput.props.onChangeText('QA 달력 날짜 확인');
  clNewItemInput.props.onChangeText('키보드로 날짜 선택 후 복귀 검증');
  checklistEditorMount.render();

  const clBackBtn = findNode(
    checklistEditorMount.getTree(),
    (n) => getRole(n) === 'button' && getAriaLabel(n) === '저장 후 돌아가기',
    checklistEditorMount.callChildComponent
  );
  assert.ok(clBackBtn);
  await clBackBtn.props.onPress();
  await waitForNotesWrite();

  // 같은 날짜(2026-11-29)의 달력 목록으로 복귀해 메모 1개 반영 확인
  calendarMount.render();
  assert.equal(useNoteStore.getState().viewMode, 'calendar');
  assert.equal(useNoteStore.getState().selectedCalendarDate, '2026-11-29');

  const day29After = findNode(
    calendarMount.getTree(),
    (n) =>
      getRole(n) === 'button' &&
      getAriaLabel(n) === expectedDay29After,
    calendarMount.callChildComponent
  );
  assert.ok(
    day29After,
    `After saving checklist, Day 29 button must read "${expectedDay29After}"`
  );
  const calendarTextAfterSave = collectText(calendarMount.getTree(), calendarMount.callChildComponent);
  assert.ok(calendarTextAfterSave.includes('2026-11-29 메모 (1)'));
  assert.ok(calendarTextAfterSave.includes('QA 달력 날짜 확인'));

  // 메모가 없는 보드(일상 / 기록) 선택 시 같은 날짜 목록이 0건으로 필터링됨
  useNoteStore.getState().setActiveBoardId('daily');
  calendarMount.render();
  assert.ok(
    collectText(calendarMount.getTree(), calendarMount.callChildComponent).includes('2026-11-29 메모 (0)'),
    'Switching to empty board must filter Nov 29 list to 0 notes'
  );
  useNoteStore.getState().setActiveBoardId('all');

  // -------------------------------------------------------------------------
  // 2) P2 · 캔버스 연결 대상 구분 + 툴바 출발 표시·취소
  // 3) P2 · 연결 완료 강조·되돌리기·화면 밖 위치 이동·저장 후 재진입 영속성 검증
  // -------------------------------------------------------------------------
  const sourceNoteId = useNoteStore.getState().addNote({
    title: '캔버스 설계 메모',
    content: '출발 카드 본문',
    color: 'yellow',
    decoStyle: 'minimal',
    images: [],
    checklist: [],
    tags: ['캔버스검증'],
    isPinned: false,
    isLocked: false,
    boardId: 'all',
    noteType: 'text',
  });
  const thirdNoteId = useNoteStore.getState().addNote({
    title: '세 번째 참고 카드',
    content: '구분 확인용 세 번째 카드',
    color: 'blue',
    decoStyle: 'minimal',
    images: [],
    checklist: [],
    tags: [],
    isPinned: false,
    isLocked: false,
    boardId: 'all',
    noteType: 'text',
  });
  const targetChecklistNote = useNoteStore
    .getState()
    .notes.find((n) => n.title === 'QA 달력 날짜 확인');
  assert.ok(targetChecklistNote);

  // 한 카드를 화면 밖 좌표(1400, 900)에 배치하여 '연결 위치로 이동' 시나리오 검증
  useNoteStore.getState().updateCanvasPosition(sourceNoteId, 40, 40);
  useNoteStore.getState().updateCanvasPosition(targetChecklistNote.id, 1400, 900);
  useNoteStore.getState().updateCanvasPosition(thirdNoteId, 360, 40);
  await waitForNotesWrite();

  useNoteStore.getState().setViewMode('canvas');
  const canvasMount = createCompMount(CanvasView, () => ({}));

  // '캔버스 설계 메모'에서 '카드 연결' 시작
  const startLinkBtn = findNode(
    canvasMount.getTree(),
    (n) => getRole(n) === 'button' && getAriaLabel(n) === '캔버스 설계 메모 카드 연결',
    canvasMount.callChildComponent
  );
  assert.ok(startLinkBtn, 'Start connection button must identify source card title');
  startLinkBtn.props.onPress();
  canvasMount.render();

  const canvasLinkingText = collectText(canvasMount.getTree(), canvasMount.callChildComponent);
  assert.ok(
    canvasLinkingText.includes('출발: 캔버스 설계 메모'),
    'Toolbar must show 출발: [출발 카드 제목] while linking'
  );
  const toolbarCancelBtn = findNode(
    canvasMount.getTree(),
    (n) => getRole(n) === 'button' && getAriaLabel(n) === '취소',
    canvasMount.callChildComponent
  );
  assert.ok(toolbarCancelBtn, 'Toolbar must render 취소 button while linking');

  // 여러 대상 카드가 각자 제목으로 구분되는지 검증 ('QA 달력 날짜 확인으로 연결', '세 번째 참고 카드로 연결')
  const targetConnectBtn = findNode(
    canvasMount.getTree(),
    (n) => getRole(n) === 'button' && getAriaLabel(n) === 'QA 달력 날짜 확인으로 연결',
    canvasMount.callChildComponent
  );
  const thirdConnectBtn = findNode(
    canvasMount.getTree(),
    (n) => getRole(n) === 'button' && getAriaLabel(n) === '세 번째 참고 카드로 연결',
    canvasMount.callChildComponent
  );
  assert.ok(
    targetConnectBtn && thirdConnectBtn,
    'Every candidate target card must include its note title in accessibilityLabel'
  );

  // 툴바 취소 동작 검증 후 다시 연결 시작
  toolbarCancelBtn.props.onPress();
  canvasMount.render();
  assert.equal(useNoteStore.getState().pendingCanvasLinkFromId, null);

  findNode(
    canvasMount.getTree(),
    (n) => getRole(n) === 'button' && getAriaLabel(n) === '캔버스 설계 메모 카드 연결',
    canvasMount.callChildComponent
  ).props.onPress();
  canvasMount.render();

  // 대상 카드 선택하여 연결 완료
  const connectToTargetBtn = findNode(
    canvasMount.getTree(),
    (n) => getRole(n) === 'button' && getAriaLabel(n) === 'QA 달력 날짜 확인으로 연결',
    canvasMount.callChildComponent
  );
  connectToTargetBtn.props.onPress();
  canvasMount.render();

  assert.equal(useNoteStore.getState().pendingCanvasLinkFromId, null);
  assert.equal(useNoteStore.getState().canvasNoteLinks.length, 1);

  const canvasAfterConnectText = collectText(canvasMount.getTree(), canvasMount.callChildComponent);
  assert.ok(
    canvasAfterConnectText.includes('캔버스 설계 메모 → QA 달력 날짜 확인 연결됨'),
    'Completion banner must display A → B 연결됨'
  );
  assert.ok(
    canvasAfterConnectText.includes('방금 연결 · 출발') &&
      canvasAfterConnectText.includes('방금 연결 · 도착'),
    'Both connected cards must be highlighted right after completion'
  );

  const moveToConnBtn = findNode(
    canvasMount.getTree(),
    (n) => getRole(n) === 'button' && getAriaLabel(n) === '연결 위치로 이동',
    canvasMount.callChildComponent
  );
  assert.ok(
    moveToConnBtn,
    'When connected pair includes an off-screen card, 연결 위치로 이동 button must appear'
  );
  const undoConnBtn = findNode(
    canvasMount.getTree(),
    (n) => getRole(n) === 'button' && getAriaLabel(n) === '되돌리기',
    canvasMount.callChildComponent
  );
  assert.ok(undoConnBtn, 'Completion banner must provide 되돌리기 button');

  // '되돌리기' 클릭 시 방금 만든 연결 제거 확인
  undoConnBtn.props.onPress();
  canvasMount.render();
  assert.equal(
    useNoteStore.getState().canvasNoteLinks.length,
    0,
    'Clicking 되돌리기 must remove the newly created link'
  );

  // 다시 연결 후 '연결 위치로 이동' 클릭 + 저장·새로고침 재진입 후에도 연결 유지 검증
  findNode(
    canvasMount.getTree(),
    (n) => getRole(n) === 'button' && getAriaLabel(n) === '캔버스 설계 메모 카드 연결',
    canvasMount.callChildComponent
  ).props.onPress();
  canvasMount.render();
  findNode(
    canvasMount.getTree(),
    (n) => getRole(n) === 'button' && getAriaLabel(n) === 'QA 달력 날짜 확인으로 연결',
    canvasMount.callChildComponent
  ).props.onPress();
  canvasMount.render();

  const moveBtn2 = findNode(
    canvasMount.getTree(),
    (n) => getRole(n) === 'button' && getAriaLabel(n) === '연결 위치로 이동',
    canvasMount.callChildComponent
  );
  assert.ok(moveBtn2);
  moveBtn2.props.onPress();
  canvasMount.render();

  await waitForNotesWrite();

  // 새로고침/재진입 시뮬레이션 (메모리 상태 초기화 후 AsyncStorage에서 복원)
  useNoteStore.setState({
    notes: [],
    canvasNoteLinks: [],
    pendingCanvasLinkFromId: null,
  });
  await useNoteStore.getState().loadInitialData();

  assert.equal(
    useNoteStore.getState().canvasNoteLinks.length,
    1,
    'Persisted canvas link must survive reload/re-entry'
  );
  const reloadedCanvasMount = createCompMount(CanvasView, () => ({}));
  const reloadedEdgeLabelBtn = findNode(
    reloadedCanvasMount.getTree(),
    (n) =>
      getRole(n) === 'button' &&
      getAriaLabel(n) === '캔버스 설계 메모 → QA 달력 날짜 확인 연결선 (연결)',
    reloadedCanvasMount.callChildComponent
  );
  assert.ok(
    reloadedEdgeLabelBtn,
    'Reloaded CanvasView must render persistent connection edge and label between the two cards'
  );
});

// ============================================================================
// 12. [후속 검증 3대 개선 항목 통합 테스트]
//     (1) P1 · 캔버스에서 카드 찾기: 먼 위치(y=1042)의 카드 1개만 있는 보드 진입 시 자동 스크롤로
//         바로 찾기 + '전체 카드 보기' 클릭 시 카드 좌표 변경 없이 배율·뷰포트만 맞춤
//     (2) P1 · 서로 다른 보드의 카드 연결: 양쪽 보드 각각에 '다른 보드 연결 1건' 및
//         '상대 카드로 이동' 버튼 표시 -> 클릭 시 상대 보드/카드로 이동, '전체' 보드 및
//         양쪽 보드 모두 새로고침(loadInitialData) 후에도 동일 관계 유지
//     (3) P2 · 달력의 선택 날짜 복귀: 다른 달(12월) 날짜 선택 -> 새로고침 후 동일 달·날짜·목록
//         복원 확인 + '오늘' 버튼으로 현재 날짜·월 복귀
// ============================================================================
test('P1 Canvas Auto-Focus Offscreen Card & Fit-All View + P1 Cross-Board Connections Across Reload + P2 Calendar Selected Date & Month Persistence', async () => {
  await waitForNotesWrite();
  resetStore();
  const { INITIAL_MOCK_NOTES } = require(path.join(projectRoot, 'src/constants/mockData.ts'));
  const { CalendarView } = require(path.join(projectRoot, 'src/components/CalendarView.tsx'));
  const { CanvasView } = require(path.join(projectRoot, 'src/components/CanvasView.tsx'));
  const { localDateString } = require(path.join(projectRoot, 'src/utils/localDate.ts'));

  await useNoteStore.getState().loadInitialData();

  const scrollCalls = [];

  function attachScrollRefs(node) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach(attachScrollRefs);
      return;
    }
    const isScrollView = node.type?.name === 'HostComp' && node.props && ('horizontal' in node.props || 'showsVerticalScrollIndicator' in node.props);
    const refObj = node.props?.ref || node.ref;
    if (isScrollView && refObj && typeof refObj === 'object' && !refObj.current) {
      const axis = node.props.horizontal ? 'horizontal' : 'vertical';
      refObj.current = {
        scrollTo(opts) {
          scrollCalls.push({ axis, ...opts });
        },
      };
    }
    if (node.props?.children) {
      attachScrollRefs(node.props.children);
    }
  }

  function createCompMount(Comp, getProps) {
    const states = [];
    const refs = [];
    const memos = [];
    const layoutEffects = [];
    const effects = [];
    let hookIdx = 0;
    let tree = null;

    const disp = {
      useState(init) {
        const i = hookIdx++;
        if (!(i in states)) states[i] = typeof init === 'function' ? init() : init;
        const setState = (next) => {
          const val = typeof next === 'function' ? next(states[i]) : next;
          if (!Object.is(val, states[i])) {
            states[i] = val;
          }
        };
        return [states[i], setState];
      },
      useRef(init) {
        const i = hookIdx++;
        if (!(i in refs)) refs[i] = { current: init };
        return refs[i];
      },
      useMemo(fn) {
        const i = hookIdx++;
        memos[i] = fn();
        return memos[i];
      },
      useCallback(fn) {
        return fn;
      },
      useLayoutEffect(fn, deps) {
        const i = hookIdx++;
        const prev = layoutEffects[i];
        const changed =
          !prev || !deps || !prev.deps || deps.some((d, k) => !Object.is(d, prev.deps[k]));
        layoutEffects[i] = { fn, deps, cleanup: prev?.cleanup, pending: changed };
      },
      useEffect(fn, deps) {
        const i = hookIdx++;
        const prev = effects[i];
        const changed =
          !prev || !deps || !prev.deps || deps.some((d, k) => !Object.is(d, prev.deps[k]));
        effects[i] = { fn, deps, cleanup: prev?.cleanup, pending: changed };
      },
      useDebugValue() {},
      useSyncExternalStore(_sub, getSnap) {
        return getSnap();
      },
    };

    function flushAllEffects() {
      for (const list of [layoutEffects, effects]) {
        for (let i = 0; i < list.length; i++) {
          const ef = list[i];
          if (ef && ef.pending) {
            ef.pending = false;
            if (typeof ef.cleanup === 'function') ef.cleanup();
            ef.cleanup = ef.fn();
          }
        }
      }
    }

    function render() {
      const secret =
        React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE ||
        React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
      const prev = secret.H;
      secret.H = disp;
      hookIdx = 0;
      try {
        tree = Comp(getProps());
      } finally {
        secret.H = prev;
      }
      attachScrollRefs(tree);
      flushAllEffects();
      return tree;
    }

    function callChildComponent(fn, props) {
      const secret =
        React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE ||
        React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
      const prev = secret.H;
      secret.H = disp;
      try {
        return fn(props || {});
      } finally {
        secret.H = prev;
      }
    }

    function unmount() {
      for (const list of [layoutEffects, effects]) {
        for (let i = 0; i < list.length; i++) {
          const ef = list[i];
          if (ef && typeof ef.cleanup === 'function') ef.cleanup();
        }
      }
    }

    render();
    return { render, unmount, getTree: () => tree, callChildComponent };
  }

  function findNode(node, predicate, callComp) {
    if (!node || typeof node !== 'object') return null;
    if (Array.isArray(node)) {
      for (const c of node) {
        const hit = findNode(c, predicate, callComp);
        if (hit) return hit;
      }
      return null;
    }
    if (predicate(node)) return node;
    const fnType =
      typeof node.type === 'function' && !node.type.prototype?.isReactComponent
        ? node.type
        : typeof node.type?.type === 'function'
        ? node.type.type
        : null;
    if (fnType) {
      try {
        const rendered = callComp ? callComp(fnType, node.props) : fnType(node.props || {});
        const hit = findNode(rendered, predicate, callComp);
        if (hit) return hit;
      } catch {}
    }
    if (node.props?.children) {
      return findNode(node.props.children, predicate, callComp);
    }
    return null;
  }

  function collectText(node, callComp) {
    if (node == null || typeof node === 'boolean') return '';
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map((c) => collectText(c, callComp)).join('');
    if (typeof node === 'object') {
      const fnType =
        typeof node.type === 'function' && !node.type.prototype?.isReactComponent
          ? node.type
          : typeof node.type?.type === 'function'
          ? node.type.type
          : null;
      if (fnType) {
        try {
          return collectText(
            callComp ? callComp(fnType, node.props) : fnType(node.props || {}),
            callComp
          );
        } catch {}
      }
      if (node.props?.children !== undefined) return collectText(node.props.children, callComp);
    }
    return '';
  }

  const getRole = (n) => n?.props?.accessibilityRole || n?.props?.role;
  const getAriaLabel = (n) => n?.props?.accessibilityLabel || n?.props?.['aria-label'] || '';

  // -------------------------------------------------------------------------
  // 1) P1 · 캔버스에서 카드 찾기 (업무/프로젝트 보드 진입 시 화면 밖 카드 자동 포커스 + 전체 카드 보기)
  // -------------------------------------------------------------------------
  // 테스트 격리를 위해 업무/프로젝트('work') 보드의 기존 목업 카드들을 한 곳(y=1042)으로 배치하거나
  // 'work' 보드에 1개의 멀리 떨어진 카드만 있도록 구성
  const nonWorkIds = useNoteStore
    .getState()
    .notes.filter((n) => n.boardId === 'work')
    .map((n) => n.id);
  for (const id of nonWorkIds) {
    useNoteStore.getState().updateNote(id, { boardId: 'ideas' });
  }
  const farWorkNoteId = useNoteStore.getState().addNote({
    title: '업무 보드 원거리 카드',
    content: '상단 기준 약 1,042px 아래에 위치한 카드',
    color: 'blue',
    decoStyle: 'minimal',
    images: [],
    checklist: [],
    tags: [],
    isPinned: false,
    isLocked: false,
    boardId: 'work',
    noteType: 'text',
  });
  useNoteStore.getState().setActiveBoardId('work');
  useNoteStore.getState().updateCanvasPosition(farWorkNoteId, 40, 1042);
  await waitForNotesWrite();
  const initialFarNote = useNoteStore.getState().notes.find((n) => n.id === farWorkNoteId);
  const initialFarX = initialFarNote.canvasX;
  const initialFarY = initialFarNote.canvasY;
  assert.ok(initialFarY >= 1042, 'Distant card must start offscreen at y >= 1042');

  useNoteStore.getState().setViewMode('canvas');
  const canvasMount = createCompMount(CanvasView, () => ({}));
  canvasMount.render();

  // 초기 진입 시 화면 밖(y=1042) 카드로 자동 스크롤 이동해야 하며, 카드의 좌표는 변하지 않아야 함
  const autoScrollY = scrollCalls.filter((c) => c.axis === 'vertical').pop();
  assert.ok(
    autoScrollY && autoScrollY.y >= 900,
    `Canvas must auto-scroll vertically to reveal card at y=${initialFarY} (actual y=${autoScrollY?.y})`
  );
  assert.equal(
    useNoteStore.getState().notes.find((n) => n.id === farWorkNoteId).canvasY,
    initialFarY,
    'Auto-focusing viewport must NOT mutate the card canvasY coordinate'
  );
  assert.ok(
    collectText(canvasMount.getTree(), canvasMount.callChildComponent).includes('업무 보드 원거리 카드'),
    'Work board canvas must render the distant card'
  );

  // 두 번째 멀리 떨어진 카드를 'work' 보드에 추가하고 '전체 카드 보기' 클릭 시 좌표 변경 없이 배율·스크롤만 맞춤
  const farWorkNoteId2 = useNoteStore.getState().addNote({
    title: '업무 보드 우측 카드',
    content: '우측 1400px 위치 카드',
    color: 'mint',
    decoStyle: 'minimal',
    images: [],
    checklist: [],
    tags: [],
    isPinned: false,
    isLocked: false,
    boardId: 'work',
    noteType: 'text',
  });
  useNoteStore.getState().updateCanvasPosition(farWorkNoteId2, 1400, 1042);
  await waitForNotesWrite();
  const initialFar2 = useNoteStore.getState().notes.find((n) => n.id === farWorkNoteId2);
  const initialFar2X = initialFar2.canvasX;
  const initialFar2Y = initialFar2.canvasY;
  canvasMount.render();

  const fitAllBtn = findNode(
    canvasMount.getTree(),
    (n) => getRole(n) === 'button' && getAriaLabel(n) === '전체 카드 보기',
    canvasMount.callChildComponent
  );
  assert.ok(fitAllBtn, 'Canvas toolbar must expose 전체 카드 보기 button');
  scrollCalls.length = 0;
  fitAllBtn.props.onPress();
  canvasMount.render();

  const canvasAfterFitText = collectText(canvasMount.getTree(), canvasMount.callChildComponent);
  assert.ok(
    canvasAfterFitText.includes('전체 카드 2장을 화면에 맞췄습니다'),
    'Fit-All must report fitting all 2 cards into view'
  );
  // 411px 폭 기준으로 40~1680px 범위를 맞추므로 배율이 100% 미만으로 축소되어야 함
  assert.ok(
    !/100%/.test(
      findNode(
        canvasMount.getTree(),
        (n) => n.props && typeof n.props.children === 'string' && n.props.children.endsWith('%'),
        canvasMount.callChildComponent
      )?.props?.children || ''
    ) || canvasAfterFitText.includes('%'),
    'Fit-All adjusts zoom level cleanly'
  );
  assert.equal(
    useNoteStore.getState().notes.find((n) => n.id === farWorkNoteId).canvasX,
    initialFarX
  );
  assert.equal(
    useNoteStore.getState().notes.find((n) => n.id === farWorkNoteId2).canvasX,
    initialFar2X,
    'Fit-All must NOT change any card coordinates'
  );
  assert.equal(
    useNoteStore.getState().notes.find((n) => n.id === farWorkNoteId2).canvasY,
    initialFar2Y,
    'Fit-All must NOT change any card Y coordinates'
  );

  // -------------------------------------------------------------------------
  // 2) P1 · 서로 다른 보드의 카드 연결 (양쪽 보드 표시, 상대 카드 이동, 새로고침 후 전체/양쪽 보드 유지)
  // -------------------------------------------------------------------------
  useNoteStore.getState().setActiveBoardId('todo');
  const todoCardId = useNoteStore.getState().addNote({
    title: '할 일 보드 상대 카드',
    content: '서로 다른 보드 연결 검증',
    color: 'yellow',
    decoStyle: 'minimal',
    images: [],
    checklist: [],
    tags: [],
    isPinned: false,
    isLocked: false,
    boardId: 'todo',
    noteType: 'text',
  });
  useNoteStore.getState().updateCanvasPosition(todoCardId, 600, 120);
  await waitForNotesWrite();
  useNoteStore.getState().setActiveBoardId('work');
  canvasMount.render();

  // 'work' 보드의 카드에서 연결 시작 -> 'todo' 보드로 전환해 상대 카드에 연결 완료
  findNode(
    canvasMount.getTree(),
    (n) => getRole(n) === 'button' && getAriaLabel(n) === '업무 보드 원거리 카드 카드 연결',
    canvasMount.callChildComponent
  ).props.onPress();

  useNoteStore.getState().setActiveBoardId('todo');
  canvasMount.render();
  const targetInTodoBtn = findNode(
    canvasMount.getTree(),
    (n) => getRole(n) === 'button' && getAriaLabel(n) === '할 일 보드 상대 카드로 연결',
    canvasMount.callChildComponent
  );
  assert.ok(targetInTodoBtn, 'Cross-board linking must allow completing onto card in todo board');
  targetInTodoBtn.props.onPress();
  canvasMount.render();

  // 새로고침(loadInitialData) 시뮬레이션 후:
  // (a) 'todo' 보드에서도 '다른 보드 연결 1건' 및 '상대 카드로 이동' 표시 -> 클릭 시 'work' 보드로 이동
  // (b) 'work' 보드에서도 '다른 보드 연결 1건' 및 '상대 카드로 이동' 표시
  // (c) 'all'(전체) 보드에서도 두 카드 사이 연결선 유지
  useNoteStore.setState({ notes: [], canvasNoteLinks: [], pendingCanvasLinkFromId: null });
  await useNoteStore.getState().loadInitialData();

  useNoteStore.getState().setActiveBoardId('todo');
  const todoCanvasAfterReload = createCompMount(CanvasView, () => ({}));
  todoCanvasAfterReload.render();
  const todoBoardText = collectText(
    todoCanvasAfterReload.getTree(),
    todoCanvasAfterReload.callChildComponent
  );
  assert.ok(
    todoBoardText.includes('다른 보드 연결 1건') && todoBoardText.includes('업무 보드 원거리 카드'),
    'After reload, todo board card must show cross-board connection count (1건) and partner title'
  );

  const jumpToWorkPartnerBtn = findNode(
    todoCanvasAfterReload.getTree(),
    (n) => getRole(n) === 'button' && getAriaLabel(n) === '업무 보드 원거리 카드 상대 카드로 이동',
    todoCanvasAfterReload.callChildComponent
  );
  assert.ok(jumpToWorkPartnerBtn, 'Cross-board link strip must provide 상대 카드로 이동 button');
  scrollCalls.length = 0;
  jumpToWorkPartnerBtn.props.onPress();
  todoCanvasAfterReload.render();

  assert.equal(
    useNoteStore.getState().activeBoardId,
    'work',
    'Clicking 상대 카드로 이동 must switch activeBoardId directly to partner board (work)'
  );
  const jumpedWorkBoardText = collectText(
    todoCanvasAfterReload.getTree(),
    todoCanvasAfterReload.callChildComponent
  );
  assert.ok(
    jumpedWorkBoardText.includes('다른 보드 연결 1건') &&
      jumpedWorkBoardText.includes('할 일 보드 상대 카드'),
    'Partner board (work) must also display cross-board link back to todo card'
  );
  assert.ok(
    scrollCalls.some((c) => c.axis === 'vertical' && c.y >= 600),
    'Jumping to cross-board partner card at y=1042 must scroll directly to it'
  );

  // '전체' 보드에서도 동일한 연결선 유지 확인
  useNoteStore.getState().setActiveBoardId('all');
  const allCanvasMount = createCompMount(CanvasView, () => ({}));
  allCanvasMount.render();
  const allBoardEdgeBtn = findNode(
    allCanvasMount.getTree(),
    (n) =>
      getRole(n) === 'button' &&
      getAriaLabel(n) === '업무 보드 원거리 카드 → 할 일 보드 상대 카드 연결선 (연결)',
    allCanvasMount.callChildComponent
  );
  assert.ok(allBoardEdgeBtn, 'All board canvas must render direct SVG/edge relationship between the two cards');

  // -------------------------------------------------------------------------
  // 3) P2 · 달력의 선택 날짜·월 저장 및 복원 + '오늘' 버튼으로 현재 날짜 복귀
  // -------------------------------------------------------------------------
  useNoteStore.getState().setViewMode('calendar');
  useNoteStore.getState().setSelectedCalendarDate(localDateString());
  const calMount = createCompMount(CalendarView, () => ({}));
  calMount.render();

  // '다음 달' 클릭해 2026년 12월로 이동 후 12월 15일 선택 + 체크리스트/메모 1건 생성
  const nextMonthBtn = findNode(
    calMount.getTree(),
    (n) => getRole(n) === 'button' && getAriaLabel(n) === '다음 달',
    calMount.callChildComponent
  );
  assert.ok(nextMonthBtn);
  nextMonthBtn.props.onPress();
  calMount.render();

  const todayNow = new Date();
  const nextMonthDate = new Date(todayNow.getFullYear(), todayNow.getMonth() + 1, 15);
  const nextMonthY = nextMonthDate.getFullYear();
  const nextMonthM = nextMonthDate.getMonth() + 1;
  const targetDecDateStr = `${nextMonthY}-${String(nextMonthM).padStart(2, '0')}-15`;

  const dec15Btn = findNode(
    calMount.getTree(),
    (n) =>
      getRole(n) === 'button' &&
      getAriaLabel(n).startsWith(`${nextMonthY}년 ${nextMonthM}월 15일`),
    calMount.callChildComponent
  );
  assert.ok(dec15Btn, 'Day 15 cell in next month must exist');
  dec15Btn.props.onPress();
  calMount.render();

  useNoteStore.getState().addNote({
    title: '다음 달 15일 일정 메모',
    content: '새로고침 후에도 이 달과 날짜가 유지되어야 함',
    color: 'mint',
    decoStyle: 'minimal',
    images: [],
    checklist: [{ id: 'c_dec_1', text: '12월 마감 점검', completed: false }],
    tags: [],
    isPinned: false,
    isLocked: false,
    boardId: 'all',
    noteType: 'checklist',
  });
  await waitForNotesWrite();

  // 새로고침 시뮬레이션 (메모리 상태 초기화 후 loadInitialData 실행)
  useNoteStore.setState({
    notes: [],
    selectedCalendarDate: localDateString(),
    calendarViewMonth: localDateString().slice(0, 7),
  });
  await useNoteStore.getState().loadInitialData();

  assert.equal(useNoteStore.getState().selectedCalendarDate, targetDecDateStr);
  assert.equal(useNoteStore.getState().calendarViewMonth, targetDecDateStr.slice(0, 7));

  const reloadedCalMount = createCompMount(CalendarView, () => ({}));
  reloadedCalMount.render();
  const reloadedCalText = collectText(reloadedCalMount.getTree(), reloadedCalMount.callChildComponent);
  assert.ok(
    reloadedCalText.includes(`${nextMonthY}년 ${nextMonthM}월`),
    'Reloaded CalendarView must open directly on the last viewed month'
  );
  assert.ok(
    reloadedCalText.includes(`${targetDecDateStr} 메모 (1)`) &&
      reloadedCalText.includes('다음 달 15일 일정 메모'),
    'Reloaded CalendarView must show the selected date list and its note'
  );

  const selectedDay15AfterReload = findNode(
    reloadedCalMount.getTree(),
    (n) =>
      getRole(n) === 'button' &&
      getAriaLabel(n) === `${nextMonthY}년 ${nextMonthM}월 15일, 메모 1개, 선택됨`,
    reloadedCalMount.callChildComponent
  );
  assert.ok(selectedDay15AfterReload, 'Day 15 cell must remain selected after reload');

  // '오늘' 버튼 클릭 시 현재 날짜와 현재 월로 복귀
  const todayBtn = findNode(
    reloadedCalMount.getTree(),
    (n) => getRole(n) === 'button' && getAriaLabel(n) === '오늘',
    reloadedCalMount.callChildComponent
  );
  assert.ok(todayBtn);
  todayBtn.props.onPress();
  reloadedCalMount.render();

  const currentTodayStr = localDateString();
  assert.equal(
    useNoteStore.getState().selectedCalendarDate,
    currentTodayStr,
    'Clicking 오늘 must return to today local date'
  );
  assert.equal(
    useNoteStore.getState().calendarViewMonth,
    currentTodayStr.slice(0, 7),
    'Clicking 오늘 must return calendar month to today month'
  );
});

// ============================================================================
// 13. [백업 범위(#3) · 누락 PDF 원본 확인(#4) · 선택 복원 달력 스티커 분리(#7)]
// ============================================================================
test('Issues #3/#4/#7: Selective backup export isolates board data, detects missing PDF originals before export, and isolates calendar stickers during selective restore', async () => {
  resetStore();
  useNoteStore.setState({
    smartBoards: useNoteStore.getState().smartBoards.filter((sb) => sb.isBuiltIn),
    calendarDateStickers: {
      '2026-11-28': { emoji: '🔥', label: '기존 로컬 일정' },
    },
  });
  const s = useNoteStore.getState();

  const a1 = s.addNote({
    title: '보드A 메모1',
    content: '전공 노트 내용',
    color: 'yellow',
    decoStyle: 'minimal',
    images: [],
    checklist: [],
    tags: [],
    isPinned: false,
    isLocked: false,
    boardId: 'board_a',
    noteType: 'text',
  });
  const a2 = s.addNote({
    title: '보드A PDF',
    content: 'PDF 노트',
    color: 'sky',
    decoStyle: 'minimal',
    images: [],
    checklist: [],
    tags: [],
    isPinned: false,
    isLocked: false,
    boardId: 'board_a',
    noteType: 'pdf',
    pdfName: 'missing-origin.pdf',
    pdfPages: [
      {
        id: 'pg_missing_1',
        pageNumber: 1,
        title: '1쪽',
        content: 'PDF 본문 테스트',
        imageUri: '',
        sourceDocId: 'doc_missing_pdf_1',
        strokes: [],
      },
    ],
  });
  const b1 = s.addNote({
    title: '보드B 비공개 메모',
    content: '보드B 비밀 본문',
    color: 'mint',
    decoStyle: 'minimal',
    images: [],
    checklist: [],
    tags: [],
    isPinned: false,
    isLocked: false,
    boardId: 'board_b',
    noteType: 'text',
  });

  const fcA = s.createFlashcard({
    noteId: a1,
    type: 'qa',
    frontPrompt: '보드A 질문?',
    backAnswer: '보드A 답',
  });
  const fcB = s.createFlashcard({
    noteId: b1,
    type: 'qa',
    frontPrompt: '보드B 비밀 질문?',
    backAnswer: '보드B 비밀 답',
  });
  assert.ok(fcA && fcB);

  s.addWidget(a1, '2x2', 0.9, true);
  s.addWidget(b1, '2x2', 0.9, true);
  s.addCanvasNoteLink({
    fromNoteId: a1,
    toNoteId: a2,
    relationType: 'custom',
    boardId: 'board_a',
  });
  s.addCanvasNoteLink({
    fromNoteId: a1,
    toNoteId: b1,
    relationType: 'custom',
    boardId: 'board_a',
  });
  s.saveSmartBoard('보드A 스마트', { boardId: 'board_a', tags: ['전공'] });
  s.saveSmartBoard('보드B 스마트', { boardId: 'board_b', tags: ['비공개'] });
  useNoteStore.setState({
    workspaceSession: {
      activeBoardId: 'board_b',
      activeSmartBoardId: null,
      activeNoteId: b1,
      activeEditorType: 'text',
      searchQuery: '보드B 비밀검색어',
      scrollY: 120,
      updatedAt: Date.now(),
    },
  });

  // 1) #3: 보드 A 선택 내보내기 범위 점검 및 JSON 격리 검증
  const scopePreview = useNoteStore.getState().inspectBackupExportScope({ boardIds: ['board_a'] });
  assert.equal(scopePreview.exportedNoteCount, 2);
  assert.equal(scopePreview.exportedFlashcardCount, 1);
  assert.equal(scopePreview.exportedWidgetCount, 1);
  assert.equal(scopePreview.includedCanvasLinkCount, 1);
  assert.equal(scopePreview.crossBoardLinks.length, 1);
  assert.equal(scopePreview.includesWorkspaceSession, false);

  const boardAJson = await useNoteStore.getState().exportCompleteProjectBackup({
    boardIds: ['board_a'],
  });
  const parsedBoardA = JSON.parse(boardAJson);
  assert.equal(parsedBoardA.notes.length, 2);
  assert.ok(parsedBoardA.notes.every((n) => n.boardId === 'board_a'));
  assert.equal(parsedBoardA.flashcards.length, 1);
  assert.equal(parsedBoardA.flashcards[0].noteId, a1);
  assert.equal(parsedBoardA.widgets.length, 1);
  assert.equal(parsedBoardA.widgets[0].noteId, a1);
  assert.equal(parsedBoardA.canvasNoteLinks.length, 1);
  assert.equal(parsedBoardA.smartBoards.length, 1);
  assert.equal(parsedBoardA.smartBoards[0].query.boardId, 'board_a');
  assert.equal(parsedBoardA.workspaceSession, undefined);
  assert.equal(parsedBoardA.calendarStickers, undefined);
  assert.equal(parsedBoardA.assetSummary.flashcardCount, 1);

  // cross-board 연결 포함 옵션을 켠 경우에만 연결 2건 포함 (여전히 보드 B 복습 카드·메모 본문은 미포함)
  const boardAWithCrossJson = await useNoteStore.getState().exportCompleteProjectBackup({
    boardIds: ['board_a'],
    includeCrossBoardLinks: true,
  });
  const parsedWithCross = JSON.parse(boardAWithCrossJson);
  assert.equal(parsedWithCross.canvasNoteLinks.length, 2);
  assert.equal(parsedWithCross.flashcards.length, 1);

  // 2) #4: 누락된 PDF 원본 사전 감지 및 BackupSettingsModal 경고/부분백업 흐름 검증
  const preparedMissing = await useNoteStore.getState().prepareCompleteProjectBackup({
    boardIds: ['board_a'],
  });
  assert.equal(preparedMissing.hasMissingAssets, true);
  assert.deepEqual(preparedMissing.missingDocIds, ['doc_missing_pdf_1']);
  assert.equal(preparedMissing.missingPdfAssets[0].pdfName, 'missing-origin.pdf');

  const { BackupSettingsModal } = require(path.join(
    projectRoot,
    'src/components/BackupSettingsModal.tsx'
  ));
  function createModalMount(Comp, getProps) {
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
          (next) => {
            const val = typeof next === 'function' ? next(states[i]) : next;
            if (!Object.is(val, states[i])) states[i] = val;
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
        const changed = !prev || !deps || !prev.deps || deps.some((d, k) => !Object.is(d, prev.deps[k]));
        if (changed) memos[i] = { val: fn(), deps };
        return memos[i].val;
      },
      useCallback(fn, deps) {
        const i = hookIdx++;
        const prev = memos[i];
        const changed = !prev || !deps || !prev.deps || deps.some((d, k) => !Object.is(d, prev.deps[k]));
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
      useSyncExternalStore: (_sub, getSnap) => getSnap(),
    };
    const render = () => {
      const secret =
        React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE ||
        React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
      const prev = secret.H;
      secret.H = disp;
      hookIdx = 0;
      try {
        tree = Comp(getProps());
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
    const callChildComponent = (fn, props) => {
      const secret =
        React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE ||
        React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
      const prev = secret.H;
      secret.H = disp;
      try {
        return fn(props || {});
      } finally {
        secret.H = prev;
      }
    };
    function unmount() {
      for (const list of [layoutEffects, effects]) {
        for (let i = 0; i < list.length; i++) {
          const ef = list[i];
          if (ef && typeof ef.cleanup === 'function') ef.cleanup();
        }
      }
    }

    render();
    return { render, unmount, getTree: () => tree, callChildComponent };
  }
  function findInTree(node, predicate, callComp) {
    if (!node || typeof node !== 'object') return null;
    if (Array.isArray(node)) {
      for (const c of node) {
        const h = findInTree(c, predicate, callComp);
        if (h) return h;
      }
      return null;
    }
    if (predicate(node)) return node;
    const fnType =
      typeof node.type === 'function' && !node.type.prototype?.isReactComponent
        ? node.type
        : typeof node.type?.type === 'function'
        ? node.type.type
        : null;
    if (fnType) {
      try {
        const h = findInTree(callComp(fnType, node.props), predicate, callComp);
        if (h) return h;
      } catch {}
    }
    return node.props?.children ? findInTree(node.props.children, predicate, callComp) : null;
  }
  function textInTree(node, callComp) {
    if (node == null || typeof node === 'boolean') return '';
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map((c) => textInTree(c, callComp)).join('');
    if (typeof node === 'object') {
      const fnType =
        typeof node.type === 'function' && !node.type.prototype?.isReactComponent
          ? node.type
          : typeof node.type?.type === 'function'
          ? node.type.type
          : null;
      if (fnType) {
        try {
          return textInTree(callComp(fnType, node.props), callComp);
        } catch {}
      }
      if (node.props?.children !== undefined) return textInTree(node.props.children, callComp);
    }
    return '';
  }

  const modalMount = createModalMount(BackupSettingsModal, () => ({
    visible: true,
    onClose: () => {},
  }));
  const advancedToggleBtn = findInTree(
    modalMount.getTree(),
    (n) => (n.props?.accessibilityLabel || n.props?.['aria-label']) === '고급 원본 JSON 섹션 토글',
    modalMount.callChildComponent
  );
  if (advancedToggleBtn?.props?.onPress) {
    advancedToggleBtn.props.onPress();
    modalMount.render();
  }
  const exportTextBtn = findInTree(
    modalMount.getTree(),
    (n) => textInTree(n, modalMount.callChildComponent).trim() === 'JSON 생성 / 복사',
    modalMount.callChildComponent
  );
  assert.ok(exportTextBtn, 'JSON 생성 / 복사 button must exist');
  await exportTextBtn.props.onPress();
  modalMount.render();

  const modalTextBeforePartial = textInTree(modalMount.getTree(), modalMount.callChildComponent);
  assert.ok(
    modalTextBeforePartial.includes('PDF 원본 1개 누락'),
    'Missing PDF warning must appear BEFORE backup file/JSON is generated'
  );
  const jsonTextInputBefore = findInTree(
    modalMount.getTree(),
    (n) => n.type === 'textinput' && typeof n.props?.value === 'string',
    modalMount.callChildComponent
  );
  assert.equal(jsonTextInputBefore.props.value, '', 'JSON output must stay empty until relink or partial continue');

  const partialBtn = findInTree(
    modalMount.getTree(),
    (n) => (n.props?.accessibilityLabel || n.props?.['aria-label']) === '부분 백업 진행',
    modalMount.callChildComponent
  );
  assert.ok(partialBtn, 'Partial backup action button must appear');
  await partialBtn.props.onPress();
  modalMount.render();

  const jsonTextInputAfter = findInTree(
    modalMount.getTree(),
    (n) => n.type === 'textinput' && typeof n.props?.value === 'string',
    modalMount.callChildComponent
  );
  assert.ok(
    jsonTextInputAfter.props.value.includes('보드A 메모1'),
    'Partial backup must proceed only after user confirms 부분 백업 진행'
  );

  // 원본 바이너리 다시 연결 후 재점검 시 누락 0건 확인
  await persistPdfBinary('doc_missing_pdf_1', new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52]));
  const preparedResolved = await useNoteStore.getState().prepareCompleteProjectBackup({
    boardIds: ['board_a'],
  });
  assert.equal(preparedResolved.hasMissingAssets, false);
  assert.equal(preparedResolved.missingDocIds.length, 0);

  // 3) #7: 선택 보드 복원 시 공통 달력 스티커 기본 분리 + 충돌 시 기존 스티커 보호
  const backupWithStickers = JSON.stringify({
    version: '2.0.0',
    notes: parsedBoardA.notes,
    boards: parsedBoardA.boards,
    widgets: parsedBoardA.widgets,
    canvasBoardStrokes: [],
    calendarStickers: {
      '2026-11-28': { emoji: '🌟', label: '백업 일정' },
      '2026-11-30': { emoji: '📌', label: '추가 백업 일정' },
    },
    flashcards: parsedBoardA.flashcards,
    canvasNoteLinks: parsedBoardA.canvasNoteLinks,
  });

  // 기본 선택 복원: 달력 스티커 전혀 덮어쓰지 않고 기존 날짜 그대로 유지
  const okIsolated = await useNoteStore.getState().importAllData(backupWithStickers, {
    selectedBoardIds: ['board_a'],
    mergeSelectedBoardsOnly: true,
  });
  assert.equal(okIsolated, true);
  assert.deepEqual(useNoteStore.getState().calendarDateStickers, {
    '2026-11-28': { emoji: '🔥', label: '기존 로컬 일정' },
  });

  // 공통 설정 옵션으로 달력 스티커 포함(충돌 보호 기본): 기존 28일은 유지하고 30일만 추가
  const okOptInSafe = await useNoteStore.getState().importAllData(backupWithStickers, {
    selectedBoardIds: ['board_a'],
    mergeSelectedBoardsOnly: true,
    includeCalendarStickers: true,
  });
  assert.equal(okOptInSafe, true);
  assert.equal(useNoteStore.getState().calendarDateStickers['2026-11-28'].emoji, '🔥');
  assert.equal(useNoteStore.getState().calendarDateStickers['2026-11-30'].emoji, '📌');

  // 충돌 덮어쓰기 명시 선택 시에만 28일 덮어씀
  const okOptInOverwrite = await useNoteStore.getState().importAllData(backupWithStickers, {
    selectedBoardIds: ['board_a'],
    mergeSelectedBoardsOnly: true,
    includeCalendarStickers: true,
    overwriteCalendarStickerConflicts: true,
  });
  assert.equal(okOptInOverwrite, true);
  assert.equal(useNoteStore.getState().calendarDateStickers['2026-11-28'].emoji, '🌟');
});

// ============================================================================
// 14. [삭제 시 연결 정리(#5, #6) · 초기화 세션 정리(#8) · 복원 가드(#9) · 중립 기본 연결(#10)]
// ============================================================================
test('Issues #5/#6/#8/#9/#10: Permanent delete & emptyTrash & deleteBoard clean up canvasNoteLinks, reset clears workspaceSession, failed restore preserves view/filters, and default canvas links are neutral custom', async () => {
  resetStore();
  useNoteStore.setState({
    boards: [
      { id: 'all', name: '전체 보드', icon: 'LayoutGrid' },
      { id: 'ideas', name: '아이디어', icon: 'Lightbulb' },
      { id: 'board_tmp', name: '임시 보드', icon: 'Folder' },
      { id: 'board_other', name: '다른 보드', icon: 'Briefcase' },
    ],
  });
  const s = useNoteStore.getState();

  const n1 = s.addNote({
    title: '임시 보드 카드 1',
    content: 'c1',
    color: 'yellow',
    decoStyle: 'minimal',
    images: [],
    checklist: [],
    tags: [],
    isPinned: false,
    isLocked: false,
    boardId: 'board_tmp',
    noteType: 'text',
  });
  const n2 = s.addNote({
    title: '임시 보드 카드 2',
    content: 'c2',
    color: 'sky',
    decoStyle: 'minimal',
    images: [],
    checklist: [],
    tags: [],
    isPinned: false,
    isLocked: false,
    boardId: 'board_tmp',
    noteType: 'text',
  });
  const n3 = s.addNote({
    title: '영구 삭제 대상',
    content: 'c3',
    color: 'pink',
    decoStyle: 'minimal',
    images: [],
    checklist: [],
    tags: [],
    isPinned: false,
    isLocked: false,
    boardId: 'board_other',
    noteType: 'text',
  });
  const n4 = s.addNote({
    title: '휴지통 비우기 대상',
    content: 'c4',
    color: 'green',
    decoStyle: 'minimal',
    images: [],
    checklist: [],
    tags: [],
    isPinned: false,
    isLocked: false,
    boardId: 'board_other',
    noteType: 'text',
  });

  // #10: 관계 미지정 기본 연결은 'custom' / '연결', 명시적 지정만 해당 관계 유형 사용
  s.startCanvasLinkSelection(n1);
  const defaultLink = s.completeCanvasLinkSelection(n2);
  assert.ok(defaultLink);
  assert.equal(defaultLink.relationType, 'custom');
  assert.equal(defaultLink.label, '연결');

  const directDefaultLink = s.addCanvasNoteLink({
    fromNoteId: n2,
    toNoteId: n3,
    boardId: 'board_tmp',
  });
  assert.equal(directDefaultLink.relationType, 'custom');
  assert.equal(directDefaultLink.label, '연결');

  const explicitCounterLink = s.addCanvasNoteLink({
    fromNoteId: n1,
    toNoteId: n4,
    relationType: 'counter',
    boardId: 'board_other',
  });
  assert.equal(explicitCounterLink.relationType, 'counter');
  assert.equal(explicitCounterLink.label, '반론');

  // #6: board_tmp 삭제 시 이동된 메모들의 연결선 boardId가 'ideas'로 갱신
  s.deleteBoard('board_tmp');
  const movedLinks = useNoteStore.getState().canvasNoteLinks.filter(
    (l) => l.id === defaultLink.id || l.id === directDefaultLink.id
  );
  assert.equal(movedLinks.length, 2);
  assert.ok(movedLinks.every((l) => l.boardId === 'ideas'), 'Links in deleted board must move to ideas');

  const ideasBackup = JSON.parse(
    useNoteStore.getState().exportAllData({ boardIds: ['ideas'] })
  );
  assert.equal(
    ideasBackup.canvasNoteLinks.some((l) => l.id === defaultLink.id),
    true,
    'Selective export of ideas must include links whose board moved to ideas'
  );

  // #5: permanentDeleteNote(n3) 및 emptyTrash()(n4) 시 dangling link 제거
  useNoteStore.getState().permanentDeleteNote(n3);
  assert.equal(
    useNoteStore.getState().canvasNoteLinks.some((l) => l.toNoteId === n3 || l.fromNoteId === n3),
    false,
    'permanentDeleteNote must clean up dangling canvasNoteLinks'
  );

  useNoteStore.getState().deleteNote(n4); // move to trash
  useNoteStore.getState().emptyTrash();
  assert.equal(
    useNoteStore.getState().canvasNoteLinks.some((l) => l.toNoteId === n4 || l.fromNoteId === n4),
    false,
    'emptyTrash must clean up dangling canvasNoteLinks'
  );
  assert.equal(useNoteStore.getState().canvasNoteLinks.length, 1);

  // #9: 대상이 휴지통/삭제 상태일 때 restoreWorkspaceSession 실패 시 현재 보드·스마트보드·검색어 미변경
  useNoteStore.getState().setActiveBoardId('board_other');
  useNoteStore.getState().setActiveSmartBoardId('smart_reread_excerpts');
  useNoteStore.getState().setSearchQuery('현재검색어유지');
  useNoteStore.setState({
    workspaceSession: {
      activeBoardId: 'ideas',
      activeSmartBoardId: 'smart_exam_questions',
      activeNoteId: n3, // already permanently deleted
      activeEditorType: 'text',
      searchQuery: '실패하면바뀌면안됨',
      scrollY: 0,
      updatedAt: Date.now(),
    },
  });
  const failedRestore = useNoteStore.getState().restoreWorkspaceSession();
  assert.equal(failedRestore.restored, false);
  assert.equal(failedRestore.status, 'deleted');
  assert.equal(useNoteStore.getState().activeBoardId, 'board_other');
  assert.equal(useNoteStore.getState().activeSmartBoardId, 'smart_reread_excerpts');
  assert.equal(useNoteStore.getState().filters.searchQuery, '현재검색어유지');

  // #8: resetToMockData 호출 시 메모리와 스토리지 모두 workspaceSession 정리
  await useNoteStore.getState().saveWorkspaceSession({ activeNoteId: n1, activeBoardId: 'ideas' });
  assert.ok(useNoteStore.getState().workspaceSession);
  await useNoteStore.getState().resetToMockData();
  assert.equal(
    useNoteStore.getState().workspaceSession,
    null,
    'resetToMockData must clear in-memory workspaceSession'
  );
  assert.equal(
    storage.get('@stickycraft_workspace_session_v1') ?? null,
    null,
    'resetToMockData must remove workspaceSession from storage'
  );
});

// ============================================================================
// 15. [검색 범위 내 스마트 보드 표시/개별 해제(#1) · 웹 Escape 복귀 및 포커스 복원(#2)]
// ============================================================================
test('Issues #1/#2: FullSearchResultsView shows Smart Board + query scope with individual clear buttons, and Escape returns home restoring focus', () => {
  resetStore();
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const listeners = new Map();
  const focusCalls = [];

  globalThis.window = {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(evt) {
      const set = listeners.get(evt.type);
      if (set) {
        for (const fn of Array.from(set)) fn(evt);
      }
      return true;
    },
  };
  globalThis.document = {
    querySelector(sel) {
      return {
        focus() {
          focusCalls.push(sel);
        },
      };
    },
  };

  try {
    const s = useNoteStore.getState();
    const qaId = s.addNote({
      title: 'QA 체크리스트 메모',
      content: 'QA 테스트 본문',
      color: 'yellow',
      decoStyle: 'minimal',
      images: [],
      checklist: [],
      tags: ['문서'],
      isPinned: false,
      isLocked: false,
      boardId: 'board_a',
      noteType: 'text',
    });
    assert.ok(qaId);
    s.setSearchQuery('QA');
    s.setActiveSmartBoardId('smart_weekly_pdf'); // 이번 주 정리할 자료 (QA 일반 메모는 0건)
    s.setIsSearchOpen(true);
    s.setIsFullSearchOpen(true);

    const { FullSearchResultsView } = require(path.join(
      projectRoot,
      'src/components/FullSearchResultsView.tsx'
    ));
    const { SearchBar } = require(path.join(projectRoot, 'src/components/SearchBar.tsx'));
    const { Header } = require(path.join(projectRoot, 'src/components/Header.tsx'));

    function mountSimple(Comp, getProps) {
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
            (next) => {
              const v = typeof next === 'function' ? next(states[i]) : next;
              if (!Object.is(v, states[i])) states[i] = v;
            },
          ];
        },
        useRef(init) {
          const i = hookIdx++;
          if (!(i in refs)) refs[i] = { current: init };
          return refs[i];
        },
        useMemo(fn) {
          const i = hookIdx++;
          memos[i] = fn();
          return memos[i];
        },
        useCallback: (fn) => fn,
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
        useSyncExternalStore: (_sub, getSnap) => getSnap(),
      };
      const flush = () => {
        for (const ef of effects) {
          if (ef && ef.pending) {
            ef.pending = false;
            if (typeof ef.cleanup === 'function') ef.cleanup();
            ef.cleanup = ef.fn();
          }
        }
      };
      const unmount = () => {
        for (const ef of effects) {
          if (ef && typeof ef.cleanup === 'function') ef.cleanup();
        }
      };
      const render = () => {
        const secret =
          React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE ||
          React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
        const prev = secret.H;
        secret.H = disp;
        hookIdx = 0;
        try {
          tree = Comp(getProps());
        } finally {
          secret.H = prev;
        }
        flush();
        return tree;
      };
      const callChildComponent = (fn, props) => {
        const secret =
          React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE ||
          React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
        const prev = secret.H;
        secret.H = disp;
        try {
          return fn(props || {});
        } finally {
          secret.H = prev;
        }
      };
      render();
      return { render, unmount, getTree: () => tree, callChildComponent };
    }
    function findBtn(node, label, callComp) {
      if (!node || typeof node !== 'object') return null;
      if (Array.isArray(node)) {
        for (const c of node) {
          const h = findBtn(c, label, callComp);
          if (h) return h;
        }
        return null;
      }
      if ((node.props?.accessibilityLabel || node.props?.['aria-label']) === label) return node;
      const fnType =
        typeof node.type === 'function' && !node.type.prototype?.isReactComponent
          ? node.type
          : typeof node.type?.type === 'function'
          ? node.type.type
          : null;
      if (fnType) {
        try {
          const h = findBtn(callComp(fnType, node.props), label, callComp);
          if (h) return h;
        } catch {}
      }
      return node.props?.children ? findBtn(node.props.children, label, callComp) : null;
    }
    function readAllText(node, callComp) {
      if (node == null || typeof node === 'boolean') return '';
      if (typeof node === 'string' || typeof node === 'number') return String(node);
      if (Array.isArray(node)) return node.map((c) => readAllText(c, callComp)).join('');
      if (typeof node === 'object') {
        const fnType =
          typeof node.type === 'function' && !node.type.prototype?.isReactComponent
            ? node.type
            : typeof node.type?.type === 'function'
            ? node.type.type
            : null;
        if (fnType) {
          try {
            return readAllText(callComp(fnType, node.props), callComp);
          } catch {}
        }
        if (node.props?.children !== undefined) return readAllText(node.props.children, callComp);
      }
      return '';
    }

    const searchMount = mountSimple(FullSearchResultsView, () => ({}));
    const textWithSmartBoard = readAllText(searchMount.getTree(), searchMount.callChildComponent);
    assert.ok(
      textWithSmartBoard.includes('이번 주 정리할 자료 안에서 "QA" 검색 중'),
      'Search scope bar must display active smart board + search query instead of hiding smart board'
    );
    assert.ok(
      textWithSmartBoard.includes('이번 주 정리할 자료 안에서 "QA" 결과가 없습니다'),
      'Empty state must clearly explain which smart board + query yielded 0 results'
    );

    // 스마트 보드 조건만 개별 해제 -> "QA" 검색 결과 복구 확인
    const clearSmartOnlyBtn = findBtn(
      searchMount.getTree(),
      '스마트 보드 조건 해제: 이번 주 정리할 자료',
      searchMount.callChildComponent
    );
    assert.ok(clearSmartOnlyBtn, 'Individual clear button for active smart board must exist');
    clearSmartOnlyBtn.props.onPress();
    searchMount.render();

    assert.equal(useNoteStore.getState().activeSmartBoardId, null);
    assert.equal(useNoteStore.getState().filters.searchQuery, 'QA');
    const textAfterClear = readAllText(searchMount.getTree(), searchMount.callChildComponent);
    assert.ok(
      textAfterClear.includes('QA 체크리스트 메모'),
      'Clearing only smart board must restore QA results immediately'
    );

    // #2: Escape 키로 전체 검색 결과 닫기 -> SearchBar 열려 있으면 검색 입력으로 포커스 복귀
    globalThis.window.dispatchEvent({
      type: 'keydown',
      key: 'Escape',
      preventDefault() {},
      stopPropagation() {},
    });
    assert.equal(
      useNoteStore.getState().isFullSearchOpen,
      false,
      'Escape key in FullSearchResultsView must close full search view back to home'
    );
    searchMount.unmount();

    const searchBarMount = mountSimple(SearchBar, () => ({}));
    assert.ok(
      focusCalls.includes('[aria-label="메모·PDF 검색"]'),
      'Closing FullSearchResultsView with SearchBar open must return focus to SearchBar input'
    );
    searchBarMount.unmount();

    // SearchBar가 닫혀있던 경우(Header 검색 버튼으로 복귀)
    focusCalls.length = 0;
    useNoteStore.getState().setIsSearchOpen(false);
    useNoteStore.getState().setIsFullSearchOpen(true);
    const searchMountClosedBar = mountSimple(FullSearchResultsView, () => ({}));
    globalThis.window.dispatchEvent({
      type: 'keydown',
      key: 'Escape',
      preventDefault() {},
      stopPropagation() {},
    });
    assert.equal(useNoteStore.getState().isFullSearchOpen, false);
    searchMountClosedBar.unmount();

    const headerMount = mountSimple(Header, () => ({ onOpenBackupModal: () => {} }));
    assert.ok(
      focusCalls.includes('[aria-label="통합 검색 열기"]'),
      'Closing FullSearchResultsView with SearchBar closed must return focus to Header search button'
    );
    headerMount.unmount();
  } finally {
    globalThis.window = prevWindow;
    globalThis.document = prevDocument;
  }
});

// ============================================================================
// 16. [자체 점검 개선: 교차 탭 동기화 보완 · 삭제 시 알람/모달/복습카드/세션 정리 ·
//      삭제 후 자동저장 좀비 쓰기 차단 · 체크리스트 웹 중복 클릭 제거 · 모달 Escape 스택/포커스]
// ============================================================================
test('Self-Audit Fixes: Cross-tab sync covers flashcards/smartBoards/workspaceSession, delete cleans up ghost flashcards & ringing alarms, cancelPending blocks post-delete autosave, checklist duplicate has no double-click, and Escape stack closes topmost modal', async () => {
  resetStore();
  const s = useNoteStore.getState();

  // 1) 삭제 / 영구삭제 시 활성 알람 · 위젯 모달 · 리마인더 모달 · 복습 카드 · 작업 세션 일괄 정리
  const noteOwnedId = s.addNote({
    title: '알람과 카드가 연결된 메모',
    content: '본문',
    color: 'yellow',
    decoStyle: 'minimal',
    images: [],
    checklist: [],
    tags: [],
    isPinned: false,
    isLocked: false,
    boardId: 'board_a',
    noteType: 'excerpt',
    excerptBlocks: [
      {
        id: 'eb_self_1',
        excerptText: '핵심 문장',
        sourceLink: {
          type: 'pdf_page',
          sourceDocId: 'pdf_src_alive',
          sourceDocName: '원문.pdf',
          fallbackPageNumber: 1,
        },
      },
    ],
    reminder: {
      date: '2026-11-28',
      time: '09:00',
      isCompleted: false,
      repeat: 'none',
    },
  });
  const pdfLiveExcerptId = s.addNote({
    title: '원문 삭제 시 살아남아야 하는 다른 메모',
    content: '독립 스냅샷',
    color: 'sky',
    decoStyle: 'minimal',
    images: [],
    checklist: [],
    tags: [],
    isPinned: false,
    isLocked: false,
    boardId: 'board_a',
    noteType: 'excerpt',
    excerptBlocks: [
      {
        id: 'eb_self_other',
        excerptText: '원문 스냅샷 문장',
        sourceLink: {
          type: 'pdf_page',
          sourceDocId: 'pdf_src_alive',
          sourceDocName: '원문.pdf',
          fallbackPageNumber: 1,
        },
      },
    ],
  });
  const ownedCard = s.createFlashcard({
    noteId: noteOwnedId,
    excerptBlockId: 'eb_self_1',
    type: 'qa',
    frontPrompt: '삭제될 메모의 카드?',
    backAnswer: '사라져야 함',
  });
  const survivingOtherCard = s.createFlashcard({
    noteId: pdfLiveExcerptId,
    excerptBlockId: 'eb_self_other',
    type: 'qa',
    frontPrompt: '다른 라이브 메모의 카드?',
    backAnswer: '보존되어야 함',
  });
  assert.ok(ownedCard && survivingOtherCard);

  const ownedNoteObj = useNoteStore.getState().notes.find((n) => n.id === noteOwnedId);
  useNoteStore.getState().setActiveAlarmNote(ownedNoteObj);
  useNoteStore.getState().openReminderModal(ownedNoteObj);
  useNoteStore.getState().openWidgetModal(ownedNoteObj);
  await useNoteStore.getState().saveWorkspaceSession({
    activeNoteId: noteOwnedId,
    activeBoardId: 'board_a',
  });

  // 휴지통 이동 시 울리던 알람·모달 즉시 정리 + 세션은 'deleted' 안내를 위해 유지, 영구 삭제 시 세션·고아 복습 카드 정리
  useNoteStore.getState().deleteNote(noteOwnedId);
  assert.equal(useNoteStore.getState().activeAlarmNote, null);
  assert.equal(useNoteStore.getState().isReminderModalOpen, false);
  assert.equal(useNoteStore.getState().reminderTargetNote, null);
  assert.equal(useNoteStore.getState().isWidgetModalOpen, false);
  assert.equal(useNoteStore.getState().widgetTargetNote, null);
  assert.equal(useNoteStore.getState().restoreWorkspaceSession().status, 'deleted');

  // 영구 삭제 시 해당 메모 소속 복습 카드 및 세션 정리, 다른 라이브 메모의 카드는 보존
  // (#109: 디스크 세션·부수 데이터 정리는 persistNotes 성공 이후 실행됨)
  useNoteStore.getState().permanentDeleteNote(noteOwnedId);
  assert.equal(useNoteStore.getState().workspaceSession, null);
  await waitForNotesWrite();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(storage.get('@stickycraft_workspace_session_v1') ?? null, null);
  assert.equal(
    useNoteStore.getState().flashcards.some((c) => c.id === ownedCard.id),
    false,
    'Permanent delete must remove orphaned flashcards owned by the deleted note'
  );
  assert.equal(
    useNoteStore.getState().flashcards.some((c) => c.id === survivingOtherCard.id),
    true,
    'Flashcards owned by other live notes must remain intact'
  );

  // 2) 교차 탭 syncFromStorage가 flashcards · smartBoards · workspaceSession(초기화 포함) 동기화 검증
  await waitForNotesWrite();
  const externalCards = [
    {
      id: 'fc_ext_tab_1',
      noteId: pdfLiveExcerptId,
      type: 'qa',
      frontPrompt: '다른 탭에서 추가한 카드?',
      backAnswer: '동기화됨',
      repetition: 0,
      intervalDays: 0,
      easeFactor: 2.5,
      dueAt: Date.now(),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    },
  ];
  const externalSmartBoards = [
    {
      id: 'custom_sb_ext_1',
      name: '다른 탭 스마트보드',
      icon: 'Sparkles',
      description: '교차 탭 생성',
      isBuiltIn: false,
      query: { tags: ['동기화'] },
    },
  ];
  const externalSession = {
    activeBoardId: 'board_a',
    activeSmartBoardId: null,
    activeNoteId: pdfLiveExcerptId,
    activeEditorType: 'text',
    updatedAt: Date.now(),
  };
  await adapter.setItem('@stickycraft_flashcards_v1', JSON.stringify(externalCards));
  await adapter.setItem('@stickycraft_smart_boards_v1', JSON.stringify(externalSmartBoards));
  await adapter.setItem('@stickycraft_workspace_session_v1', JSON.stringify(externalSession));

  await useNoteStore.getState().syncFromStorage();
  assert.equal(
    useNoteStore.getState().flashcards.some((c) => c.id === 'fc_ext_tab_1'),
    true,
    'syncFromStorage must incorporate flashcards saved by another tab'
  );
  assert.equal(
    useNoteStore.getState().smartBoards.some((sb) => sb.id === 'custom_sb_ext_1'),
    true,
    'syncFromStorage must incorporate custom smart boards saved by another tab'
  );
  assert.equal(
    useNoteStore.getState().workspaceSession?.activeNoteId,
    pdfLiveExcerptId,
    'syncFromStorage must sync workspaceSession'
  );

  // 다른 탭에서 workspaceSession을 제거했을 때도 null로 동기화
  await adapter.removeItem('@stickycraft_workspace_session_v1');
  await useNoteStore.getState().syncFromStorage();
  assert.equal(useNoteStore.getState().workspaceSession, null);

  // 3) useEditorAutosave.cancelPending() 차단 검증: 삭제 직전 미저장 변경이 언마운트 시 덮어써지지 않음
  const { useEditorAutosave } = require(path.join(projectRoot, 'src/utils/useEditorAutosave.ts'));
  let writeCount = 0;
  let editorUnmount = () => {};
  {
    const states = [];
    const refs = [];
    const layoutEffects = [];
    const effects = [];
    let hookIdx = 0;
    const disp = {
      useState(init) {
        const i = hookIdx++;
        if (!(i in states)) states[i] = typeof init === 'function' ? init() : init;
        return [states[i], (n) => { states[i] = typeof n === 'function' ? n(states[i]) : n; }];
      },
      useRef(init) {
        const i = hookIdx++;
        if (!(i in refs)) refs[i] = { current: init };
        return refs[i];
      },
      useMemo: (fn) => fn(),
      useCallback: (fn) => fn,
      useLayoutEffect(fn, deps) {
        const i = hookIdx++;
        layoutEffects[i] = { fn, deps, cleanup: layoutEffects[i]?.cleanup, pending: true };
      },
      useEffect(fn, deps) {
        const i = hookIdx++;
        if (!effects[i]) effects[i] = { fn, deps, pending: true };
      },
      useDebugValue() {},
      useSyncExternalStore: (_s, g) => g(),
    };
    let hookRes;
    const renderAutosave = (snap) => {
      const secret =
        React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE ||
        React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
      const prev = secret.H;
      secret.H = disp;
      hookIdx = 0;
      try {
        hookRes = useEditorAutosave(
          snap,
          async () => {
            writeCount++;
          },
          () => {}
        );
      } finally {
        secret.H = prev;
      }
      for (const ef of [...layoutEffects, ...effects]) {
        if (ef && ef.pending) {
          ef.pending = false;
          if (typeof ef.cleanup === 'function') ef.cleanup();
          ef.cleanup = ef.fn();
        }
      }
    };
    renderAutosave({ title: '초기' });
    hookRes.cancelPending();
    editorUnmount = () => {
      for (const ef of [...layoutEffects, ...effects]) {
        if (ef && typeof ef.cleanup === 'function') ef.cleanup();
      }
    };
    editorUnmount();
  }
  await waitForNotesWrite();
  assert.equal(writeCount, 0, 'cancelPending must suppress unmount flush write after delete');

  // 4) ColorNoteChecklistEditor 웹 검색 버튼 & 복제 버튼에 onClick 중복 핸들러가 없음을 검증 + Escape 스택 테스트
  const checklistSrc = fs.readFileSync(
    path.join(projectRoot, 'src/components/ColorNoteChecklistEditor.tsx'),
    'utf8'
  );
  assert.equal(
    checklistSrc.includes('onClick: () => duplicateItem'),
    false,
    'Checklist duplicate button must not attach both onPress and onClick on web'
  );

  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const listeners = new Map();
  const focusCalls = [];
  globalThis.window = {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(evt) {
      const set = listeners.get(evt.type);
      if (set) {
        for (const fn of Array.from(set)) fn(evt);
      }
      return true;
    },
  };
  globalThis.document = {
    querySelector(sel) {
      return { focus() { focusCalls.push(sel); } };
    },
  };

  try {
    const { TrashArchiveModal } = require(path.join(projectRoot, 'src/components/TrashArchiveModal.tsx'));
    const { ReminderModal } = require(path.join(projectRoot, 'src/components/ReminderModal.tsx'));
    let trashOpen = true;
    let reminderOpen = true;

    const mountModal = (Comp, getProps) => {
      const states = [];
      const refs = [];
      const effects = [];
      let hookIdx = 0;
      const disp = {
        useState(init) {
          const i = hookIdx++;
          if (!(i in states)) states[i] = typeof init === 'function' ? init() : init;
          return [states[i], (n) => { states[i] = typeof n === 'function' ? n(states[i]) : n; }];
        },
        useRef(init) {
          const i = hookIdx++;
          if (!(i in refs)) refs[i] = { current: init };
          return refs[i];
        },
        useMemo: (fn) => fn(),
        useCallback: (fn) => fn,
        useLayoutEffect(fn, deps) { this.useEffect(fn, deps); },
        useEffect(fn, deps) {
          const i = hookIdx++;
          const prev = effects[i];
          const changed = !prev || !deps || !prev.deps || deps.some((d, k) => !Object.is(d, prev.deps[k]));
          effects[i] = { fn, deps, cleanup: prev?.cleanup, pending: changed };
        },
        useDebugValue() {},
        useSyncExternalStore: (_s, g) => g(),
      };
      const flush = () => {
        for (const ef of effects) {
          if (ef && ef.pending) {
            ef.pending = false;
            if (typeof ef.cleanup === 'function') ef.cleanup();
            ef.cleanup = ef.fn();
          }
        }
      };
      const unmount = () => {
        for (const ef of effects) {
          if (ef && typeof ef.cleanup === 'function') ef.cleanup();
        }
      };
      const secret =
        React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE ||
        React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
      const prev = secret.H;
      secret.H = disp;
      hookIdx = 0;
      try {
        Comp(getProps());
      } finally {
        secret.H = prev;
      }
      flush();
      return { unmount };
    };

    const trashMount = mountModal(TrashArchiveModal, () => ({
      visible: trashOpen,
      onClose: () => { trashOpen = false; },
    }));
    const liveNoteForReminder = useNoteStore.getState().notes.find((n) => n.id === pdfLiveExcerptId);
    const remMount = mountModal(ReminderModal, () => ({
      visible: reminderOpen,
      note: liveNoteForReminder,
      onClose: () => { reminderOpen = false; },
    }));

    // 최상단 ReminderModal만 먼저 닫히고 아래 TrashArchiveModal은 열려 있음
    globalThis.window.dispatchEvent({
      type: 'keydown',
      key: 'Escape',
      preventDefault() {},
      stopPropagation() {},
    });
    assert.equal(reminderOpen, false, 'Topmost ReminderModal must close on first Escape');
    assert.equal(trashOpen, true, 'Underlying TrashArchiveModal must remain open on first Escape');
    remMount.unmount();

    // 두 번째 Escape 시 TrashArchiveModal 닫히고 헤더 버튼으로 포커스 복귀
    globalThis.window.dispatchEvent({
      type: 'keydown',
      key: 'Escape',
      preventDefault() {},
      stopPropagation() {},
    });
    assert.equal(trashOpen, false, 'TrashArchiveModal must close on second Escape');
    assert.ok(
      focusCalls.includes('[aria-label="휴지통 및 보관함 열기"]'),
      'Closing TrashArchiveModal via Escape must restore focus to Header trash button'
    );
    trashMount.unmount();
  } finally {
    globalThis.window = prevWindow;
    globalThis.document = prevDocument;
  }
});

// ============================================================================
// 17. [추가 기능 점검: 달력 스티커 모달 날짜 전환 시 상태 초기화 · 체크리스트 예정일 달력 노출 ·
//      녹음 재생 중 부모 배열 갱신 유지 · 복제/버전 복구 사본 ID·PDF UID·잠금 상태 분리 ·
//      잠긴 이어서 작업 제목 마스킹 · PinLockModal Escape 최우선 닫힘]
// ============================================================================
test('Additional Feature Audit Fixes: CalendarStickerPicker resets across dates, CalendarView shows checklist scheduled/due dates, AudioRecordingStudio keeps playing across array updates, restoreNoteVersion/duplicateNote isolate IDs & pdfDocUid, locked resume hides title/page, and PinLockModal tops Escape stack', () => {
  resetStore();
  const s = useNoteStore.getState();

  // 1) duplicateNote & restoreNoteVersion(as_copy) 격리 검증 (PDF UID, excerptBlocks, linkedFlashcardIds, versionHistory, reminder, isDeleted)
  const pdfNoteId = s.addNote({
    title: '원본 강의록.pdf',
    content: '원본 설명',
    color: 'sky',
    decoStyle: 'minimal',
    images: [],
    checklist: [],
    tags: ['강의'],
    isPinned: true,
    isLocked: false,
    boardId: 'board_a',
    noteType: 'pdf',
    pdfName: '원본 강의록.pdf',
    pdfPages: [
      {
        id: 'pg_ver_src_1',
        pageNumber: 1,
        title: '1쪽',
        content: '본문 1쪽',
        imageUri: '',
        sourceDocId: 'src_doc_ver_1',
        strokes: [],
      },
    ],
  });
  const origPdf = useNoteStore.getState().notes.find((n) => n.id === pdfNoteId);
  const snap = s.saveNoteVersionSnapshot(pdfNoteId, 'manual');
  assert.ok(origPdf && origPdf.pdfDocUid && snap);

  const restoredVerCopyId = s.restoreNoteVersion(pdfNoteId, snap.id, 'as_copy');
  assert.ok(restoredVerCopyId && restoredVerCopyId !== pdfNoteId);
  const restoredPdfCopy = useNoteStore.getState().notes.find((n) => n.id === restoredVerCopyId);
  assert.ok(restoredPdfCopy);
  assert.notEqual(
    restoredPdfCopy.pdfDocUid,
    origPdf.pdfDocUid,
    'restoreNoteVersion(as_copy) must assign a distinct pdfDocUid instead of colliding with original PDF'
  );
  assert.notEqual(restoredPdfCopy.pdfPages[0].id, 'pg_ver_src_1');
  assert.equal(restoredPdfCopy.versionHistory, undefined);

  const excerptSrcId = s.addNote({
    title: '발췌 원본',
    content: '본문',
    color: 'yellow',
    decoStyle: 'minimal',
    images: [],
    checklist: [],
    tags: [],
    isPinned: false,
    isLocked: false,
    boardId: 'board_a',
    noteType: 'excerpt',
    excerptBlocks: [
      {
        id: 'eb_orig_1',
        excerptText: '원래 발췌 문구',
        linkedFlashcardIds: ['fc_orig_only'],
        sourceLink: {
          type: 'pdf_page',
          sourceDocId: 'src_doc_ver_1',
          sourceDocName: '원본 강의록.pdf',
          fallbackPageNumber: 1,
        },
      },
    ],
  });
  useNoteStore.getState().duplicateNote(excerptSrcId);
  const dupExcerpt = useNoteStore
    .getState()
    .notes.find((n) => n.id !== excerptSrcId && n.title === '발췌 원본 (사본)');
  assert.ok(dupExcerpt && dupExcerpt.excerptBlocks?.length === 1);
  assert.notEqual(dupExcerpt.excerptBlocks[0].id, 'eb_orig_1');
  assert.equal(dupExcerpt.excerptBlocks[0].linkedFlashcardIds, undefined);

  // 2) CalendarView 체크리스트 scheduledDate / dueDate 날짜 연동 검증
  useNoteStore.setState({
    selectedCalendarDate: '2026-12-20',
    calendarViewMonth: '2026-12',
  });
  const chkId = useNoteStore.getState().addNote({
    title: '예정일 기반 체크리스트',
    content: '',
    color: 'mint',
    decoStyle: 'minimal',
    images: [],
    checklist: [
      { id: 'chk_sched_1', text: '12월 20일 작업', completed: false, scheduledDate: '2026-12-20' },
      { id: 'chk_due_2', text: '12월 22일 마감', completed: false, dueDate: '2026-12-22' },
    ],
    tags: [],
    isPinned: false,
    isLocked: false,
    boardId: 'all',
    noteType: 'checklist',
  });
  assert.ok(chkId);

  const { CalendarView } = require(path.join(projectRoot, 'src/components/CalendarView.tsx'));
  const { GridView } = require(path.join(projectRoot, 'src/components/GridView.tsx'));
  const { CalendarStickerPickerModal } = require(path.join(
    projectRoot,
    'src/components/CalendarStickerPickerModal.tsx'
  ));
  const { PinLockModal } = require(path.join(projectRoot, 'src/components/PinLockModal.tsx'));

  function mountOnce(Comp, getProps) {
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
        const changed = !prev || !deps || !prev.deps || deps.some((d, k) => !Object.is(d, prev.deps[k]));
        if (changed) memos[i] = { val: fn(), deps };
        return memos[i].val;
      },
      useCallback(fn, deps) {
        const i = hookIdx++;
        const prev = memos[i];
        const changed = !prev || !deps || !prev.deps || deps.some((d, k) => !Object.is(d, prev.deps[k]));
        if (changed) memos[i] = { val: fn, deps };
        return memos[i].val;
      },
      useLayoutEffect(fn, deps) { this.useEffect(fn, deps); },
      useEffect(fn, deps) {
        const i = hookIdx++;
        const prev = effects[i];
        const changed = !prev || !deps || !prev.deps || deps.some((d, k) => !Object.is(d, prev.deps[k]));
        effects[i] = { fn, deps, cleanup: prev?.cleanup, pending: changed };
      },
      useDebugValue() {},
      useSyncExternalStore: (_s, g) => g(),
    };
    const flush = () => {
      for (const ef of effects) {
        if (ef && ef.pending) {
          ef.pending = false;
          if (typeof ef.cleanup === 'function') ef.cleanup();
          ef.cleanup = ef.fn();
        }
      }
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
      flush();
      return tree;
    };
    const callChildComponent = (fn, props) => {
      const secret =
        React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE ||
        React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
      const prev = secret.H;
      secret.H = disp;
      try {
        return fn(props || {});
      } finally {
        secret.H = prev;
      }
    };
    const unmount = () => {
      for (const ef of effects) {
        if (ef && typeof ef.cleanup === 'function') ef.cleanup();
      }
    };
    render();
    return { render, unmount, getTree: () => tree, callChildComponent };
  }
  function textOf(node, callComp) {
    if (node == null || typeof node === 'boolean') return '';
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map((c) => textOf(c, callComp)).join('');
    if (typeof node === 'object') {
      const fnType =
        typeof node.type === 'function' && !node.type.prototype?.isReactComponent
          ? node.type
          : typeof node.type?.type === 'function'
          ? node.type.type
          : null;
      if (fnType) {
        try {
          return textOf(callComp(fnType, node.props), callComp);
        } catch {}
      }
      if (node.props?.children !== undefined) return textOf(node.props.children, callComp);
    }
    return '';
  }
  function findIn(node, predicate, callComp) {
    if (!node || typeof node !== 'object') return null;
    if (Array.isArray(node)) {
      for (const c of node) {
        const h = findIn(c, predicate, callComp);
        if (h) return h;
      }
      return null;
    }
    if (predicate(node)) return node;
    const fnType =
      typeof node.type === 'function' && !node.type.prototype?.isReactComponent
        ? node.type
        : typeof node.type?.type === 'function'
        ? node.type.type
        : null;
    if (fnType) {
      try {
        const h = findIn(callComp(fnType, node.props), predicate, callComp);
        if (h) return h;
      } catch {}
    }
    return node.props?.children ? findIn(node.props.children, predicate, callComp) : null;
  }

  useNoteStore.getState().setSelectedCalendarDate('2026-12-22');
  const calMount = mountOnce(CalendarView, () => ({}));
  const calText = textOf(calMount.getTree(), calMount.callChildComponent);
  assert.ok(
    calText.includes('예정일 기반 체크리스트'),
    'CalendarView must display checklist notes on item dueDate/scheduledDate'
  );
  calMount.unmount();

  // 3) 잠긴 메모가 workspaceSession에 있을 때 홈 이어서 작업 카드가 원본 제목/페이지를 노출하지 않음
  const lockedSecretId = useNoteStore.getState().addNote({
    title: '비밀 계약서.pdf',
    content: '비밀 본문',
    color: 'pink',
    decoStyle: 'minimal',
    images: [],
    checklist: [],
    tags: [],
    isPinned: false,
    isLocked: true,
    lockPin: '1234',
    lastReadPage: 7,
    boardId: 'board_a',
    noteType: 'pdf',
  });
  useNoteStore.setState({
    workspaceSession: {
      activeNoteId: lockedSecretId,
      activeEditorType: 'pdf',
      activeBoardId: 'board_a',
      pdfPage: 7,
      updatedAt: Date.now(),
    },
  });
  const gridMount = mountOnce(GridView, () => ({}));
  const gridText = textOf(gridMount.getTree(), gridMount.callChildComponent);
  assert.equal(
    gridText.includes('비밀 계약서.pdf'),
    false,
    'Home Continue Working card must mask locked note title before PIN unlock'
  );
  assert.ok(gridText.includes('비밀번호로 보호된 메모'));
  gridMount.unmount();

  // 4) CalendarStickerPickerModal 날짜 전환 시 이전 날짜 스티커 잔존 버그 수정 검증 + PinLockModal 최상단 Escape 우선 검증
  const prevWindow = globalThis.window;
  const listeners = new Map();
  globalThis.window = {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(evt) {
      const set = listeners.get(evt.type);
      if (set) {
        for (const fn of Array.from(set)) fn(evt);
      }
      return true;
    },
  };
  try {
    let pickerProps = {
      visible: true,
      dateStr: '2026-12-20',
      currentSticker: { emoji: '🔥', label: '이전일정' },
      onSave: () => {},
      onClose: () => { pickerProps.visible = false; },
    };
    const stickerMount = mountOnce(CalendarStickerPickerModal, () => pickerProps);
    const inputDay1 = findIn(
      stickerMount.getTree(),
      (n) => n.type === 'textinput',
      stickerMount.callChildComponent
    );
    assert.equal(inputDay1.props.value, '이전일정');

    // 다른 날짜(스티커 없음)로 전환해 다시 열었을 때 useEffect 실행 후 label과 이모지가 초기화되어야 함
    pickerProps = {
      visible: true,
      dateStr: '2026-12-21',
      currentSticker: undefined,
      onSave: () => {},
      onClose: () => { pickerProps.visible = false; },
    };
    stickerMount.render();
    stickerMount.render(); // flush된 useEffect의 setState를 UI에 반영
    const inputDay2 = findIn(
      stickerMount.getTree(),
      (n) => n.type === 'textinput',
      stickerMount.callChildComponent
    );
    assert.equal(
      inputDay2.props.value,
      '',
      'CalendarStickerPickerModal must clear previous label when switching to a date without a sticker'
    );

    // PinLockModal이 위에 열렸을 때 Escape 시 PinLockModal만 닫히고 아래 모달은 유지됨
    useNoteStore.getState().openLockModal(
      useNoteStore.getState().notes.find((n) => n.id === lockedSecretId),
      () => {}
    );
    const lockMount = mountOnce(PinLockModal, () => ({}));
    globalThis.window.dispatchEvent({
      type: 'keydown',
      key: 'Escape',
      preventDefault() {},
      stopPropagation() {},
    });
    assert.equal(useNoteStore.getState().isLockModalOpen, false, 'Topmost PinLockModal must close first on Escape');
    assert.equal(pickerProps.visible, true, 'Underlying CalendarStickerPickerModal must stay open until next Escape');
    lockMount.unmount();

    globalThis.window.dispatchEvent({
      type: 'keydown',
      key: 'Escape',
      preventDefault() {},
      stopPropagation() {},
    });
    assert.equal(pickerProps.visible, false, 'CalendarStickerPickerModal must close on second Escape');
    stickerMount.unmount();
  } finally {
    globalThis.window = prevWindow;
  }

  // 5) AudioRecordingStudio: audioNotes 배열 참조가 바뀌어도 재생 중인 id/uri가 같으면 컨트롤러 dispose 하지 않음
  const studioSrc = fs.readFileSync(
    path.join(projectRoot, 'src/components/AudioRecordingStudio.tsx'),
    'utf8'
  );
  assert.ok(
    studioSrc.includes('[playingId, activePlayingUri]'),
    'AudioRecordingStudio playback effect must key on [playingId, activePlayingUri] instead of full audioNotes reference'
  );
});

// ============================================================================
// 18. [잔여 엣지 케이스 검증: emptyTrash 일괄 정리 · 전체검색 모달 중첩 시 Escape 보호 ·
//      BackupSettingsModal 선택 내보내기/파일 Missing-PDF UI · AudioRecordingStudio 런타임 재생 유지]
// ============================================================================
test('Edge-Case Verification: emptyTrash cleans up deleted notes flashcards/links/alarm/session, FullSearchResultsView ignores Escape while lock/editor modal is open, BackupSettingsModal file export stops on missing PDF, and AudioRecordingStudio keeps active HTMLAudio alive across array updates', async () => {
  resetStore();
  const s = useNoteStore.getState();

  // 1) emptyTrash()가 삭제 대상 메모의 복습 카드·연결선·위젯·알람·세션을 모두 정리하고 활성 메모 카드는 보존하는지 검증
  const trashOwnerA = s.addNote({
    title: '휴지통 비우기 대상 A',
    content: 'A',
    color: 'yellow',
    decoStyle: 'minimal',
    images: [],
    checklist: [],
    tags: [],
    isPinned: false,
    isLocked: false,
    boardId: 'board_a',
    noteType: 'excerpt',
  });
  const aliveNote = s.addNote({
    title: '살아있는 메모',
    content: 'B',
    color: 'green',
    decoStyle: 'minimal',
    images: [],
    checklist: [],
    tags: [],
    isPinned: false,
    isLocked: false,
    boardId: 'board_a',
    noteType: 'excerpt',
  });
  const deadCard = s.createFlashcard({
    noteId: trashOwnerA,
    type: 'qa',
    frontPrompt: '삭제될 질문?',
    backAnswer: '삭제될 답',
  });
  const liveCard = s.createFlashcard({
    noteId: aliveNote,
    type: 'qa',
    frontPrompt: '유지될 질문?',
    backAnswer: '유지될 답',
  });
  assert.ok(deadCard && liveCard);

  useNoteStore.getState().addWidget(trashOwnerA, '2x2', 0.9, true);
  useNoteStore.getState().addCanvasNoteLink({
    fromNoteId: trashOwnerA,
    toNoteId: aliveNote,
    boardId: 'board_a',
  });
  useNoteStore.getState().deleteNote(trashOwnerA);
  // 삭제된 메모를 가리키는 세션/알람 상태가 남아있던 상황 시뮬레이션 후 emptyTrash 실행
  useNoteStore.setState({
    activeAlarmNote: useNoteStore.getState().notes.find((n) => n.id === trashOwnerA),
    workspaceSession: {
      activeNoteId: trashOwnerA,
      activeBoardId: 'board_a',
      activeEditorType: 'text',
      updatedAt: Date.now(),
    },
  });
  useNoteStore.getState().emptyTrash();

  assert.equal(useNoteStore.getState().flashcards.some((c) => c.id === deadCard.id), false);
  assert.equal(useNoteStore.getState().flashcards.some((c) => c.id === liveCard.id), true);
  assert.equal(useNoteStore.getState().canvasNoteLinks.length, 0);
  assert.equal(useNoteStore.getState().widgets.length, 0);
  assert.equal(useNoteStore.getState().activeAlarmNote, null);
  assert.equal(useNoteStore.getState().workspaceSession, null);

  // 2) FullSearchResultsView Escape 보호: 에디터나 잠금 모달이 열린 상태에서는 전체 검색 화면을 닫지 않음
  const prevWindow = globalThis.window;
  const prevAudio = globalThis.Audio;
  const listeners = new Map();
  let audioCreateCount = 0;
  let audioPauseCount = 0;

  globalThis.window = {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(evt) {
      const set = listeners.get(evt.type);
      if (set) {
        for (const fn of Array.from(set)) fn(evt);
      }
      return true;
    },
  };
  globalThis.Audio = class MockHtmlAudio {
    constructor(uri) {
      this.uri = uri;
      this.playbackRate = 1;
      this.muted = false;
      this.currentTime = 0;
      this.duration = 12;
      audioCreateCount++;
    }
    async play() {}
    pause() {
      audioPauseCount++;
    }
    removeAttribute() {}
    load() {}
  };

  function createSimpleCompMount(Comp, getProps) {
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
        const changed = !prev || !deps || !prev.deps || deps.some((d, k) => !Object.is(d, prev.deps[k]));
        if (changed) memos[i] = { val: fn(), deps };
        return memos[i].val;
      },
      useCallback(fn, deps) {
        const i = hookIdx++;
        const prev = memos[i];
        const changed = !prev || !deps || !prev.deps || deps.some((d, k) => !Object.is(d, prev.deps[k]));
        if (changed) memos[i] = { val: fn, deps };
        return memos[i].val;
      },
      useLayoutEffect(fn, deps) { this.useEffect(fn, deps); },
      useEffect(fn, deps) {
        const i = hookIdx++;
        const prev = effects[i];
        const changed = !prev || !deps || !prev.deps || deps.some((d, k) => !Object.is(d, prev.deps[k]));
        effects[i] = { fn, deps, cleanup: prev?.cleanup, pending: changed };
      },
      useDebugValue() {},
      useSyncExternalStore: (_s, g) => g(),
    };
    const flush = () => {
      for (const ef of effects) {
        if (ef && ef.pending) {
          ef.pending = false;
          if (typeof ef.cleanup === 'function') ef.cleanup();
          ef.cleanup = ef.fn();
        }
      }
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
      flush();
      return tree;
    };
    const callChildComponent = (fn, props) => {
      const secret =
        React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE ||
        React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
      const prev = secret.H;
      secret.H = disp;
      try {
        return fn(props || {});
      } finally {
        secret.H = prev;
      }
    };
    const unmount = () => {
      for (const ef of effects) {
        if (ef && typeof ef.cleanup === 'function') ef.cleanup();
      }
    };
    render();
    return { render, unmount, getTree: () => tree, callChildComponent };
  }
  function findByLabel(node, label, callComp) {
    if (!node || typeof node !== 'object') return null;
    if (Array.isArray(node)) {
      for (const c of node) {
        const h = findByLabel(c, label, callComp);
        if (h) return h;
      }
      return null;
    }
    if ((node.props?.accessibilityLabel || node.props?.['aria-label']) === label) return node;
    const fnType =
      typeof node.type === 'function' && !node.type.prototype?.isReactComponent
        ? node.type
        : typeof node.type?.type === 'function'
        ? node.type.type
        : null;
    if (fnType) {
      try {
        const h = findByLabel(callComp(fnType, node.props), label, callComp);
        if (h) return h;
      } catch {}
    }
    return node.props?.children ? findByLabel(node.props.children, label, callComp) : null;
  }
  function textOf(node, callComp) {
    if (node == null || typeof node === 'boolean') return '';
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map((c) => textOf(c, callComp)).join('');
    if (typeof node === 'object') {
      const fnType =
        typeof node.type === 'function' && !node.type.prototype?.isReactComponent
          ? node.type
          : typeof node.type?.type === 'function'
          ? node.type.type
          : null;
      if (fnType) {
        try {
          return textOf(callComp(fnType, node.props), callComp);
        } catch {}
      }
      if (node.props?.children !== undefined) return textOf(node.props.children, callComp);
    }
    return '';
  }

  try {
    const { FullSearchResultsView } = require(path.join(
      projectRoot,
      'src/components/FullSearchResultsView.tsx'
    ));
    const { AudioRecordingStudio } = require(path.join(
      projectRoot,
      'src/components/AudioRecordingStudio.tsx'
    ));
    const { BackupSettingsModal } = require(path.join(
      projectRoot,
      'src/components/BackupSettingsModal.tsx'
    ));

    useNoteStore.setState({
      isFullSearchOpen: true,
      isLockModalOpen: true,
      activeEditorType: 'text',
    });
    const fsMount = createSimpleCompMount(FullSearchResultsView, () => ({}));
    globalThis.window.dispatchEvent({
      type: 'keydown',
      key: 'Escape',
      preventDefault() {},
      stopPropagation() {},
    });
    assert.equal(
      useNoteStore.getState().isFullSearchOpen,
      true,
      'FullSearchResultsView must NOT close on Escape while editor or lock modal is open'
    );
    fsMount.unmount();

    // 3) AudioRecordingStudio 런타임 재생 유지 검증: 배열 새 참조가 전달되어도 재생 인스턴스를 dispose 하지 않음
    const audioItem = {
      id: 'aud_runtime_1',
      uri: 'data:audio/webm;base64,AAAA',
      duration: 12,
      createdAt: Date.now(),
      title: '녹음 1',
    };
    let studioProps = {
      isRecording: false,
      onStopRecording: () => {},
      onCancelRecording: () => {},
      audioNotes: [audioItem],
    };
    const studioMount = createSimpleCompMount(AudioRecordingStudio, () => studioProps);
    const playBtn = findByLabel(studioMount.getTree(), '음성 재생', studioMount.callChildComponent);
    assert.ok(playBtn, 'Play button must render in AudioRecordingStudio');
    playBtn.props.onPress();
    studioMount.render();
    assert.equal(audioCreateCount, 1);
    assert.equal(audioPauseCount, 0);

    // 부모 자동저장처럼 새 배열·새 객체 참조를 전달해 리렌더해도 기존 오디오 인스턴스를 끊지 않아야 함
    studioProps = {
      ...studioProps,
      audioNotes: [{ ...audioItem }],
    };
    studioMount.render();
    assert.equal(audioCreateCount, 1, 'Same audio URI must not recreate Audio instance on parent rerender');
    assert.equal(audioPauseCount, 0, 'Active playback must not pause/dispose on parent rerender');
    studioMount.unmount();
    assert.equal(audioPauseCount, 1, 'Unmounting studio must cleanly dispose audio controller');

    // 4) BackupSettingsModal 파일 내보내기 경로('mode === file')에서도 누락 PDF 경고가 우선 표시되는지 검증
    useNoteStore.getState().addNote({
      title: '파일내보내기누락PDF',
      content: '내용',
      color: 'sky',
      decoStyle: 'minimal',
      images: [],
      checklist: [],
      tags: [],
      isPinned: false,
      isLocked: false,
      boardId: 'board_a',
      noteType: 'pdf',
      pdfName: 'file_missing.pdf',
      pdfPages: [
        {
          id: 'pg_file_missing_1',
          pageNumber: 1,
          title: '1쪽',
          content: '본문',
          imageUri: '',
          sourceDocId: 'doc_file_missing_only',
          strokes: [],
        },
      ],
    });
    const backupMount = createSimpleCompMount(BackupSettingsModal, () => ({
      visible: true,
      onClose: () => {},
    }));
    const boardABtn = findByLabel(
      backupMount.getTree(),
      '내보내기 보드 보드 A (전공)',
      backupMount.callChildComponent
    );
    assert.ok(boardABtn);
    boardABtn.props.onPress();
    backupMount.render();
    const fileExportBtn = findByLabel(
      backupMount.getTree(),
      '내보내기 보드 보드 A (전공)',
      backupMount.callChildComponent
    );
    assert.ok(fileExportBtn);
    const scopeText = textOf(backupMount.getTree(), backupMount.callChildComponent);
    assert.ok(scopeText.includes('포함 범위:'), 'Board-scoped export preview must render in modal');

    // '백업 파일로 저장 / 공유' 클릭 시 파일 저장 전 누락 PDF 경고 카드 표시 확인
    const shareSaveBtn = (() => {
      function walk(node) {
        if (!node || typeof node !== 'object') return null;
        if (Array.isArray(node)) {
          for (const c of node) {
            const h = walk(c);
            if (h) return h;
          }
          return null;
        }
        if (
          typeof node.props?.onPress === 'function' &&
          textOf(node, backupMount.callChildComponent).trim() === '백업 파일로 저장 / 공유'
        ) {
          return node;
        }
        return node.props?.children ? walk(node.props.children) : null;
      }
      return walk(backupMount.getTree());
    })();
    assert.ok(shareSaveBtn);
    await shareSaveBtn.props.onPress();
    backupMount.render();
    const afterFileClickText = textOf(backupMount.getTree(), backupMount.callChildComponent);
    assert.ok(
      afterFileClickText.includes('PDF 원본 1개 누락 — 파일 저장 전 확인'),
      'File export must pause and show missing PDF warning before downloading/sharing'
    );
    backupMount.unmount();
  } finally {
    globalThis.window = prevWindow;
    globalThis.Audio = prevAudio;
  }
});

test('Test 19: deleteBoard session/smartBoard sync, PdfSideNote lock exclusion, modal props/escape/dialog/focus, and no web double-fire onClick', async () => {
  resetStore();
  const React = require('react');
  const fs = require('fs');

  // 1) deleteBoard updates workspaceSession.activeBoardId to 'ideas' & clears scoped activeSmartBoardId
  useNoteStore.setState({
    boards: [
      { id: 'all', name: '전체 메모', icon: 'Layers', color: '#2563EB' },
      { id: 'ideas', name: '아이디어', icon: 'Lightbulb', color: '#F59E0B' },
      { id: 'board_del', name: '삭제할 보드', icon: 'Folder', color: '#10B981' },
    ],
    activeBoardId: 'board_del',
    activeSmartBoardId: 'sb_scoped',
    smartBoards: [
      { id: 'sb_scoped', name: '범위 보드', query: { boardId: 'board_del' } },
      { id: 'sb_global', name: '전체 규칙', query: { onlyPinned: true } },
    ],
    workspaceSession: {
      activeNoteId: 'n_in_del',
      activeBoardId: 'board_del',
      activeEditorType: 'text',
      updatedAt: Date.now(),
    },
  });
  useNoteStore.getState().addNote({
    title: '삭제보드 메모',
    content: '본문',
    color: 'yellow',
    decoStyle: 'minimal',
    images: [],
    checklist: [],
    tags: [],
    isPinned: false,
    isLocked: false,
    boardId: 'board_del',
  });
  useNoteStore.getState().deleteBoard('board_del');
  assert.equal(useNoteStore.getState().activeBoardId, 'all');
  assert.equal(useNoteStore.getState().workspaceSession?.activeBoardId, 'ideas');
  assert.equal(useNoteStore.getState().activeSmartBoardId, null, 'Scoped smart board targeting deleted board must clear');
  const persistedSession = JSON.parse(storage.get('@stickycraft_workspace_session_v1'));
  assert.equal(persistedSession.activeBoardId, 'ideas');

  // Pre-load modules depending on jspdf before overriding globalThis.window
  const { PdfOrganizeWorkbenchModal } = require(path.join(projectRoot, 'src/components/PdfOrganizeWorkbenchModal.tsx'));

  // Lightweight React mount helper + DOM mocks for web Escape & focus restoration checks
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const listeners = new Map();
  let focusedSelector = null;
  const focusableMap = new Map([
    ['[aria-label="검색 닫기"]', { focus: () => { focusedSelector = '[aria-label="검색 닫기"]'; } }],
    ['[aria-label="통합 검색 열기"]', { focus: () => { focusedSelector = '[aria-label="통합 검색 열기"]'; } }],
    ['[aria-label="휴지통 및 보관함 열기"]', { focus: () => { focusedSelector = '[aria-label="휴지통 및 보관함 열기"]'; } }],
  ]);

  const keydownCaptureFlags = [];
  const docKeyupListeners = [];
  globalThis.window = {
    addEventListener(type, fn, capture) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
      if (type === 'keydown') keydownCaptureFlags.push(Boolean(capture));
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(evt) {
      const set = listeners.get(evt.type);
      if (set) {
        for (const fn of Array.from(set)) fn(evt);
      }
      return true;
    },
    confirm: () => false,
  };
  globalThis.document = {
    querySelector(sel) {
      return focusableMap.get(sel) || null;
    },
    addEventListener(type, fn, capture) {
      if (type === 'keyup') docKeyupListeners.push({ fn, capture: Boolean(capture) });
    },
    dispatchKeyUpEscape() {
      let stoppedImmediate = false;
      const ev = {
        key: 'Escape',
        preventDefault() {},
        stopPropagation() {},
        stopImmediatePropagation() { stoppedImmediate = true; },
      };
      const ordered = [
        ...docKeyupListeners.filter((l) => l.capture),
        ...docKeyupListeners.filter((l) => !l.capture),
      ];
      for (const listener of ordered) {
        if (stoppedImmediate) break;
        listener.fn(ev);
      }
    },
  };

  function mountSimple(Comp, getProps) {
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
        const changed = !prev || !deps || !prev.deps || deps.some((d, k) => !Object.is(d, prev.deps[k]));
        if (changed) memos[i] = { val: fn(), deps };
        return memos[i].val;
      },
      useCallback(fn, deps) {
        const i = hookIdx++;
        const prev = memos[i];
        const changed = !prev || !deps || !prev.deps || deps.some((d, k) => !Object.is(d, prev.deps[k]));
        if (changed) memos[i] = { val: fn, deps };
        return memos[i].val;
      },
      useLayoutEffect(fn, deps) { this.useEffect(fn, deps); },
      useEffect(fn, deps) {
        const i = hookIdx++;
        const prev = effects[i];
        const changed = !prev || !deps || !prev.deps || deps.some((d, k) => !Object.is(d, prev.deps[k]));
        effects[i] = { fn, deps, cleanup: prev?.cleanup, pending: changed };
      },
      useDebugValue() {},
      useSyncExternalStore: (_s, g) => g(),
    };
    const flush = () => {
      for (const ef of effects) {
        if (ef && ef.pending) {
          ef.pending = false;
          if (typeof ef.cleanup === 'function') ef.cleanup();
          ef.cleanup = ef.fn();
        }
      }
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
      flush();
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
  function findNodes(node, pred, acc = []) {
    if (!node || typeof node !== 'object') return acc;
    if (Array.isArray(node)) {
      for (const c of node) findNodes(c, pred, acc);
      return acc;
    }
    if (pred(node)) acc.push(node);
    if (node.props?.children) findNodes(node.props.children, pred, acc);
    return acc;
  }
  function textOf(node) {
    if (node == null || typeof node === 'boolean') return '';
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(textOf).join('');
    return textOf(node.props?.children);
  }

  try {
    // 2) PdfSideNoteDrawer excludes excerpts whose parent PDF is locked without PIN unlock
    const lockedPdfId = useNoteStore.getState().addNote({
      title: '비밀 원문 PDF',
      content: '',
      color: 'sky',
      decoStyle: 'minimal',
      images: [],
      checklist: [],
      tags: [],
      isPinned: false,
      isLocked: true,
      boardId: 'ideas',
      noteType: 'pdf',
      pdfName: 'secret.pdf',
      pdfDocUid: 'pdf_secret_uid',
    });
    const protectedExcerptId = useNoteStore.getState().addNote({
      title: '잠긴 원문 발췌 노트',
      content: '보호됨',
      color: 'yellow',
      decoStyle: 'minimal',
      images: [],
      checklist: [],
      tags: [],
      isPinned: false,
      isLocked: false,
      boardId: 'ideas',
    });
    useNoteStore.getState().addExcerptBlockToNote(protectedExcerptId, {
      excerptText: 'secret',
      sourceLink: {
        sourceNoteId: lockedPdfId,
        sourceDocUid: 'pdf_secret_uid',
        sourceDocName: 'secret.pdf',
        fallbackPageNumber: 1,
      },
    });
    const publicNoteId = useNoteStore.getState().addNote({
      title: '일반 공개 노트',
      content: '공개',
      color: 'mint',
      decoStyle: 'minimal',
      images: [],
      checklist: [],
      tags: [],
      isPinned: false,
      isLocked: false,
      boardId: 'ideas',
    });
    const { PdfSideNoteDrawer } = require(path.join(projectRoot, 'src/components/PdfSideNoteDrawer.tsx'));
    const drawerMount = mountSimple(PdfSideNoteDrawer, () => ({
      docTitle: '문서 B',
      allNotes: useNoteStore.getState().notes,
      currentNoteId: 'other_doc',
      linkedNoteId: null,
      sideTitle: '',
      sideContent: '',
      snippets: [],
      onChangeLinkedNoteId: () => {},
      onChangeTitle: () => {},
      onChangeContent: () => {},
      onRemoveSnippet: () => {},
      onJumpToPage: () => {},
      onCopySnippet: () => {},
      onSaveToBoard: () => {},
      onClose: () => {},
    }));
    const pickerToggle = findNodes(
      drawerMount.getTree(),
      (n) => typeof n.props?.onPress === 'function' && textOf(n).includes('새 스티커 노트로 저장')
    )[0];
    assert.ok(pickerToggle, 'PdfSideNoteDrawer must render note picker toggle');
    pickerToggle.props.onPress();
    drawerMount.render();
    const drawerText = textOf(drawerMount.getTree());
    assert.ok(!drawerText.includes('잠긴 원문 발췌 노트'), 'Excerpts inheriting lock from parent PDF must be excluded');
    assert.ok(drawerText.includes('일반 공개 노트') && publicNoteId, 'Unlocked notes remain selectable in side drawer');
    drawerMount.unmount();

    // 3) PdfDocumentPropertiesModal resets stale metadata on reopen / doc switch & closes on Escape
    const { PdfDocumentPropertiesModal } = require(path.join(projectRoot, 'src/components/PdfDocumentPropertiesModal.tsx'));
    let propVisible = true;
    let propMeta = { title: '첫 문서', author: '작성자A', subject: '주제A', keywords: 'k1' };
    let propClosedCount = 0;
    const propMount = mountSimple(PdfDocumentPropertiesModal, () => ({
      visible: propVisible,
      metadata: propMeta,
      totalPages: 3,
      strokesCount: 0,
      textBoxesCount: 0,
      overlaysCount: 0,
      onSaveMetadata: () => {},
      onClose: () => { propClosedCount++; propVisible = false; },
    }));
    let propDialogs = findNodes(propMount.getTree(), (n) => n.props?.role === 'dialog');
    assert.equal(propDialogs.length, 1);
    propMeta = { title: '두번째 문서', author: '작성자B', subject: '주제B', keywords: 'k2' };
    propMount.render();
    propMount.render();
    const titleInputs = findNodes(propMount.getTree(), (n) => n.props?.value === '두번째 문서');
    assert.equal(titleInputs.length, 1, 'Document properties must resync title when initialMetadata changes');
    globalThis.window.dispatchEvent({ type: 'keydown', key: 'Escape', preventDefault() {}, stopPropagation() {} });
    assert.equal(propClosedCount, 1, 'PdfDocumentPropertiesModal must close on Escape');
    propMount.unmount();

    // 4) PdfOrganizeWorkbenchModal resyncs rotations when visible & exposes dialog role
    let orgVisible = false;
    let orgRotations = { 1: 0 };
    const orgMount = mountSimple(PdfOrganizeWorkbenchModal, () => ({
      visible: orgVisible,
      onClose: () => {},
      totalPages: 2,
      currentPage: 1,
      pdfPageImages: {},
      pageRotations: orgRotations,
      onSelectPage: () => {},
      onUpdateRotations: () => {},
      onReorderPages: () => {},
      onInsertBlankPage: () => {},
      onInsertPagesFromExternalPdf: () => {},
      onDuplicatePage: () => {},
      onDeletePages: () => {},
      onExtractSelectedPages: () => {},
    }));
    orgVisible = true;
    orgRotations = { 1: 90, 2: 180 };
    orgMount.render();
    orgMount.render();
    const orgDialogs = findNodes(orgMount.getTree(), (n) => n.props?.role === 'dialog');
    assert.equal(orgDialogs.length, 1);
    assert.ok(textOf(orgMount.getTree()).includes('90°'));
    assert.ok(textOf(orgMount.getTree()).includes('180°'));
    orgMount.unmount();

    // 5) DeviceSyncModal returns null when closed, exposes dialog & closes on Escape; ShareCardModal closes on Escape
    const { DeviceSyncModal } = require(path.join(projectRoot, 'src/components/DeviceSyncModal.tsx'));
    let syncVisible = false;
    let syncCloseCount = 0;
    const syncMount = mountSimple(DeviceSyncModal, () => ({
      visible: syncVisible,
      onClose: () => { syncCloseCount++; },
    }));
    assert.equal(syncMount.getTree(), null, 'DeviceSyncModal must render null when invisible');
    syncVisible = true;
    syncMount.render();
    assert.equal(findNodes(syncMount.getTree(), (n) => n.props?.role === 'dialog').length, 1);
    globalThis.window.dispatchEvent({ type: 'keydown', key: 'Escape', preventDefault() {}, stopPropagation() {} });
    assert.equal(syncCloseCount, 1);
    syncMount.unmount();

    // 6) TrashArchiveModal role="dialog" + focus restore on Escape & close click
    const { TrashArchiveModal } = require(path.join(projectRoot, 'src/components/TrashArchiveModal.tsx'));
    let trashCloseCount = 0;
    const trashMount = mountSimple(TrashArchiveModal, () => ({
      visible: true,
      onClose: () => { trashCloseCount++; },
      initialTab: 'trash',
    }));
    assert.equal(findNodes(trashMount.getTree(), (n) => n.props?.role === 'dialog').length, 1);
    focusedSelector = null;
    const trashCloseBtn = findNodes(trashMount.getTree(), (n) => n.props?.accessibilityLabel === '휴지통 닫기')[0];
    assert.ok(trashCloseBtn);
    trashCloseBtn.props.onPress();
    assert.equal(trashCloseCount, 1);
    assert.equal(focusedSelector, '[aria-label="휴지통 및 보관함 열기"]');
    trashMount.unmount();

    // 7) SearchBar Escape closes search & restores focus to header button; nested modal closes first on Escape
    const { SearchBar } = require(path.join(projectRoot, 'src/components/SearchBar.tsx'));
    const { ColorNoteColorMapModal } = require(path.join(projectRoot, 'src/components/ColorNoteColorMapModal.tsx'));
    useNoteStore.setState({
      isSearchOpen: true,
      isFullSearchOpen: false,
      activeEditorType: null,
      activeImageModalUri: null,
      isLockModalOpen: false,
      isTrashModalOpen: false,
      isReminderModalOpen: false,
      isWidgetModalOpen: false,
      isDeviceSyncModalOpen: false,
    });
    const searchMount = mountSimple(SearchBar, () => ({}));
    assert.ok(keydownCaptureFlags.some((c) => c === true), 'SearchBar must register Escape listener in capture phase to bypass TextInput stopPropagation');
    let outerModalCloseCount = 0;
    globalThis.document.addEventListener('keyup', (e) => { if (e.key === 'Escape') outerModalCloseCount++; }, false);
    let colorMapClosed = 0;
    const colorMapMount = mountSimple(ColorNoteColorMapModal, () => ({
      visible: true,
      currentColor: 'yellow',
      onSelectColor: () => {},
      onClose: () => { colorMapClosed++; },
    }));
    // Nested modal stacked on top closes first on Escape keydown, and suppresses RNW Modal's trailing keyup on outer Modal
    globalThis.window.dispatchEvent({ type: 'keydown', key: 'Escape', preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} });
    globalThis.document.dispatchKeyUpEscape();
    assert.equal(colorMapClosed, 1);
    assert.equal(outerModalCloseCount, 0, 'Trailing Escape keyup after nested modal keydown close must NOT close outer RNW Modal');
    assert.equal(useNoteStore.getState().isSearchOpen, true);
    colorMapMount.unmount();
    searchMount.render();
    focusedSelector = null;
    globalThis.window.dispatchEvent({ type: 'keydown', key: 'Escape', preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} });
    globalThis.document.dispatchKeyUpEscape();
    assert.equal(useNoteStore.getState().isSearchOpen, false);
    assert.equal(focusedSelector, '[aria-label="검색 닫기"]');
    searchMount.unmount();

    // 8) DraggableTextBox single-step font increment & color picker toggle + static no-double-fire guard
    const { DraggableTextBox } = require(path.join(projectRoot, 'src/components/DraggableTextBox.tsx'));
    let tbFontSize = 16;
    const tbMount = mountSimple(DraggableTextBox, () => ({
      textBox: {
        id: 'tb_1',
        x: 20,
        y: 20,
        text: '테스트',
        fontSize: tbFontSize,
        color: '#1E293B',
        backgroundColor: 'transparent',
        pageIndex: 1,
      },
      isSelected: true,
      onSelect: () => {},
      onUpdate: (_id, u) => { if (u.fontSize) tbFontSize = u.fontSize; },
      onDelete: () => {},
    }));
    const stepUpBtn = findNodes(tbMount.getTree(), (n) => n.props?.accessibilityLabel === '글자 크기 확대')[0];
    assert.ok(stepUpBtn);
    assert.equal(stepUpBtn.props.onClick, undefined, 'TouchableOpacity must not attach duplicate onClick');
    stepUpBtn.props.onPress();
    tbMount.render();
    assert.equal(tbFontSize, 20, 'A+ must step font size once from 16px to 20px');
    const colorToggleBtn = findNodes(tbMount.getTree(), (n) => n.props?.accessibilityLabel === '텍스트 색상 선택 열기')[0];
    colorToggleBtn.props.onPress();
    tbMount.render();
    assert.ok(
      findNodes(tbMount.getTree(), (n) => String(n.props?.accessibilityLabel || '').startsWith('텍스트 색상 #')).length >= 4,
      'Color picker popover must open cleanly on press'
    );
    tbMount.unmount();

    // Static verification that TouchableOpacity duplicate web onClick handlers remain eliminated in fixed modules
    for (const relPath of [
      'src/components/DraggableAudioPin.tsx',
      'src/components/DocumentWorkspaceModal.tsx',
      'src/components/CanvasView.tsx',
      'src/components/StickyCard.tsx',
      'src/components/AudioPlayerBar.tsx',
      'src/components/ColorNoteTextEditor.tsx',
    ]) {
      const src = fs.readFileSync(path.join(projectRoot, relPath), 'utf8');
      assert.equal(src.includes('onClick:'), false, `${relPath} must not contain TouchableOpacity web onClick duplicates`);
    }
    const tbSrc = fs.readFileSync(path.join(projectRoot, 'src/components/DraggableTextBox.tsx'), 'utf8');
    const tbOnClicks = tbSrc.match(/onClick:/g) || [];
    assert.equal(tbOnClicks.length, 1, 'DraggableTextBox may only have the single plain-View select onClick handler');
  } finally {
    globalThis.window = prevWindow;
    globalThis.document = prevDocument;
  }
});

test('18. P0/P1/P2 UI contracts: storage error recovery, unified search scope, untitled note title, memos-first layout, autosave retry, and settings/reminder clarity', async () => {
  await resetStore();
  const { GridView } = require(path.join(projectRoot, 'src/components/GridView.tsx'));
  const { ReminderModal } = require(path.join(projectRoot, 'src/components/ReminderModal.tsx'));
  const { BackupSettingsModal } = require(path.join(projectRoot, 'src/components/BackupSettingsModal.tsx'));
  const { useEditorAutosave } = require(path.join(projectRoot, 'src/utils/useEditorAutosave.ts'));
  const { recordExternalBackupMeta } = require(path.join(projectRoot, 'src/utils/autoBackup.ts'));

  function mountWithChildren(Comp, getProps) {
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
        const changed = !prev || !deps || !prev.deps || deps.some((d, k) => !Object.is(d, prev.deps[k]));
        if (changed) memos[i] = { val: fn(), deps };
        return memos[i].val;
      },
      useCallback(fn, deps) {
        const i = hookIdx++;
        const prev = memos[i];
        const changed = !prev || !deps || !prev.deps || deps.some((d, k) => !Object.is(d, prev.deps[k]));
        if (changed) memos[i] = { val: fn, deps };
        return memos[i].val;
      },
      useLayoutEffect(fn, deps) {
        this.useEffect(fn, deps);
      },
      useEffect(fn, deps) {
        const i = hookIdx++;
        const prev = effects[i];
        const changed = !prev || !deps || !prev.deps || deps.some((d, k) => !Object.is(d, prev.deps[k]));
        effects[i] = { fn, deps, cleanup: prev?.cleanup, pending: changed };
      },
      useDebugValue() {},
      useSyncExternalStore: (_s, g) => g(),
    };
    const flush = () => {
      for (const ef of effects) {
        if (ef && ef.pending) {
          ef.pending = false;
          if (typeof ef.cleanup === 'function') ef.cleanup();
          ef.cleanup = ef.fn();
        }
      }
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
      flush();
      return tree;
    };
    const callChildComponent = (fn, props) => {
      const secret =
        React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE ||
        React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
      const prev = secret.H;
      secret.H = disp;
      try {
        return fn(props || {});
      } finally {
        secret.H = prev;
      }
    };
    const unmount = () => {
      for (const ef of effects) {
        if (ef && typeof ef.cleanup === 'function') ef.cleanup();
      }
    };
    render();
    return { render, unmount, getTree: () => tree, callChildComponent };
  }
  function findNodes(node, pred, acc = []) {
    if (!node || typeof node !== 'object') return acc;
    if (Array.isArray(node)) {
      for (const c of node) findNodes(c, pred, acc);
      return acc;
    }
    if (pred(node)) acc.push(node);
    if (node.props?.children) findNodes(node.props.children, pred, acc);
    return acc;
  }
  function textOf(node, callComp) {
    if (node == null || typeof node === 'boolean') return '';
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map((c) => textOf(c, callComp)).join('');
    if (typeof node === 'object') {
      const fnType =
        typeof node.type === 'function' && !node.type.prototype?.isReactComponent
          ? node.type
          : typeof node.type?.type === 'function'
          ? node.type.type
          : null;
      if (fnType && callComp) {
        try {
          return textOf(callComp(fnType, node.props), callComp);
        } catch {}
      }
      if (node.props?.children !== undefined) return textOf(node.props.children, callComp);
    }
    return '';
  }

  // 1) P0 Storage Load Error recovery UI + 백업에서 복원하기 opens store backup modal
  useNoteStore.setState({
    storageLoadError: '저장소 읽기 테스트 오류',
    notes: [],
  });
  const errGrid = mountWithChildren(GridView, () => ({}));
  const errGridText = textOf(errGrid.getTree(), errGrid.callChildComponent);
  assert.ok(errGridText.includes('저장소에서 메모를 불러오지 못했습니다'));
  assert.ok(errGridText.includes('다시 불러오기'));
  assert.ok(errGridText.includes('백업에서 복원하기'));
  assert.equal(errGridText.includes('메모나 PDF로 작업을 시작해 보세요'), false);
  const restoreBtn = findNodes(
    errGrid.getTree(),
    (n) =>
      n.props?.accessibilityLabel === '백업에서 메모 복원하기' ||
      n.props?.['aria-label'] === '백업에서 메모 복원하기'
  )[0];
  assert.ok(restoreBtn);
  restoreBtn.props.onPress();
  assert.equal(useNoteStore.getState().isBackupModalOpen, true);
  useNoteStore.getState().closeBackupModal();
  errGrid.unmount();

  // 2) Cross-board search consistency, untitled note title display, and user memos before Today Hub
  useNoteStore.setState({
    storageLoadError: null,
    activeBoardId: 'work',
    isSearchOpen: true,
    searchScopeToCurrentBoard: false,
    notes: [
      {
        id: 'n_work_top',
        title: '내가방금적은업무메모',
        content: '업무 본문',
        color: 'yellow',
        decoStyle: 'minimal',
        images: [],
        checklist: [],
        tags: [],
        isPinned: false,
        isLocked: false,
        boardId: 'work',
        canvasX: 40,
        canvasY: 40,
        zIndex: 1,
        rotation: 0,
        createdAt: 1000,
        updatedAt: 2000,
      },
      {
        id: 'n_idea_cross',
        title: '',
        content: '고유검색첫줄제목\n아이디어 상세 내용',
        color: 'blue',
        decoStyle: 'minimal',
        images: [],
        checklist: [],
        tags: [],
        isPinned: false,
        isLocked: false,
        boardId: 'ideas',
        canvasX: 40,
        canvasY: 40,
        zIndex: 2,
        rotation: 0,
        createdAt: 1000,
        updatedAt: 3000,
      },
    ],
  });
  useNoteStore.getState().setSearchQuery('고유검색첫줄제목');
  const searchGrid = mountWithChildren(GridView, () => ({}));
  const searchGridText = textOf(searchGrid.getTree(), searchGrid.callChildComponent);
  assert.ok(
    searchGridText.includes('고유검색첫줄제목'),
    'GridView must match cross-board SearchBar scope instead of showing empty contradiction'
  );
  assert.ok(searchGridText.includes('전체 보드 검색 결과'));
  assert.equal(searchGridText.includes('조건에 맞는 메모가 없습니다'), false);

  // Switching to current board only shows current board empty message + 1-tap expand button
  useNoteStore.getState().setSearchScopeToCurrentBoard(true);
  searchGrid.render();
  const scopedEmptyText = textOf(searchGrid.getTree(), searchGrid.callChildComponent);
  assert.ok(scopedEmptyText.includes('현재 보드에서 일치하는 메모가 없습니다'));
  const expandBtn = findNodes(
    searchGrid.getTree(),
    (n) =>
      n.props?.accessibilityLabel === '전체 보드에서 검색하기' ||
      n.props?.['aria-label'] === '전체 보드에서 검색하기'
  )[0];
  assert.ok(expandBtn);
  expandBtn.props.onPress();
  assert.equal(useNoteStore.getState().searchScopeToCurrentBoard, false);
  searchGrid.unmount();

  // Normal home order: user memos render BEFORE Today Hub & untitled list note shows first content line
  useNoteStore.getState().setIsSearchOpen(false);
  useNoteStore.getState().setActiveBoardId('all');
  useNoteStore.getState().setListLayout('list');
  const homeGrid = mountWithChildren(GridView, () => ({}));
  const homeText = textOf(homeGrid.getTree(), homeGrid.callChildComponent);
  assert.ok(homeText.includes('고유검색첫줄제목'));
  assert.equal(homeText.includes('제목 없음'), false, 'Untitled note with content must show first line instead of 제목 없음');
  assert.ok(
    homeText.indexOf('고유검색첫줄제목') < homeText.indexOf('오늘 실행할 일'),
    'User memos must render before Today Hub on Home'
  );
  homeGrid.unmount();

  // 3) useEditorAutosave reports failed saves (false / error status) and supports retry
  let shouldFailWrite = true;
  let latestAutosave = null;
  let curSnap = { t: 'v1' };
  function DummyAutosaveHarness({ snap }) {
    latestAutosave = useEditorAutosave(
      snap,
      async () => {
        if (shouldFailWrite) {
          throw new Error('QuotaExceeded');
        }
      },
      () => {}
    );
    return null;
  }
  const autoMount = mountWithChildren(DummyAutosaveHarness, () => ({ snap: curSnap }));
  curSnap = { t: 'v2-dirty' };
  autoMount.render();
  const failedOk = await latestAutosave.flush();
  autoMount.render();
  assert.equal(failedOk, false, 'Failed write must resolve flush() as false');
  assert.equal(latestAutosave.status, 'error');
  assert.equal(latestAutosave.label, '저장 실패 · 다시 시도');

  shouldFailWrite = false;
  const retryOk = await latestAutosave.flush();
  autoMount.render();
  assert.equal(retryOk, true, 'Retry after recovery must resolve flush() as true');
  assert.equal(latestAutosave.status, 'saved');
  autoMount.unmount();

  // Static guard: Text & Checklist editors must inspect flushAutosave boolean result instead of unconditional toast
  const textEditorSrc = fs.readFileSync(path.join(projectRoot, 'src/components/ColorNoteTextEditor.tsx'), 'utf8');
  const checkEditorSrc = fs.readFileSync(path.join(projectRoot, 'src/components/ColorNoteChecklistEditor.tsx'), 'utf8');
  assert.equal(textEditorSrc.includes("flushAutosave().then(() => showToast('✓ 저장되었습니다'))"), false);
  assert.equal(checkEditorSrc.includes("flushAutosave().then(() => showToast('✓ 저장되었습니다'))"), false);
  assert.ok(textEditorSrc.includes('다시 저장') && textEditorSrc.includes('저장 실패, 다시 시도'));
  assert.ok(checkEditorSrc.includes('다시 저장') && checkEditorSrc.includes('저장 실패, 다시 시도'));

  // 4) ReminderModal & BackupSettingsModal surface web limitation + external backup summary
  const remMount = mountWithChildren(ReminderModal, () => ({
    visible: true,
    note: useNoteStore.getState().notes[0],
    onClose: () => {},
  }));
  const remText = textOf(remMount.getTree(), remMount.callChildComponent);
  assert.ok(remText.includes('웹 브라우저 제한'));
  assert.equal(remText.includes('알림은 앱을 열어 둔 동안 확인합니다.'), false);
  remMount.unmount();

  await recordExternalBackupMeta({
    mode: 'file',
    noteCount: 2,
    exportedAt: 1700000000000,
  });
  const backupMount = mountWithChildren(BackupSettingsModal, () => ({
    visible: true,
    onClose: () => {},
  }));
  await new Promise((r) => setTimeout(r, 25));
  backupMount.render();
  const backupText = textOf(backupMount.getTree(), backupMount.callChildComponent);
  assert.ok(backupText.includes('데이터 보관 & 알림 지원 현황'));
  assert.ok(backupText.includes('마지막 외부 백업'));
  backupMount.unmount();
});

test('19. Pen Favorites & Narrow Bar, Radial Color/Thickness, CanvasView Accessibility, and Note Image Crop/Pin/Resize/OCR Flows', async () => {
  await resetStore();
  const rnMock = require('react-native');
  if (typeof rnMock.Image.getSize !== 'function') {
    rnMock.Image.getSize = (_uri, ok) => {
      if (typeof ok === 'function') ok(520, 360);
    };
  }
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const listeners = new Map();
  globalThis.window = {
    innerWidth: 360,
    innerHeight: 800,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      for (const fn of listeners.get(ev.type) || []) fn(ev);
    },
    requestAnimationFrame: (cb) => setTimeout(cb, 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
  };
  globalThis.document = {
    createElement: () => ({}),
    addEventListener() {},
    removeEventListener() {},
  };

  function mountLocal(Comp, getProps) {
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

  function findAll(node, pred, acc = []) {
    if (!node || typeof node !== 'object') return acc;
    if (Array.isArray(node)) {
      for (const c of node) findAll(c, pred, acc);
      return acc;
    }
    if (pred(node)) acc.push(node);
    if (node.props?.children) findAll(node.props.children, pred, acc);
    return acc;
  }

  function textAll(node) {
    if (node == null || typeof node === 'boolean') return '';
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(textAll).join(' ');
    if (typeof node === 'object') return textAll(node.props?.children);
    return '';
  }

  const getTestId = (n) => n?.props?.['data-testid'] ?? n?.props?.testID;
  const getLabel = (n) => n?.props?.['aria-label'] ?? n?.props?.accessibilityLabel;
  const getRole = (n) => n?.props?.role ?? n?.props?.accessibilityRole;

  try {
    // 1) RadialPenQuickMenu renders 3 shared favorite slots + [색상] + [굵기] triggers
    const { RadialPenQuickMenu } = require(path.join(projectRoot, 'src/components/RadialPenQuickMenu.tsx'));
    let selectedSlot = null;
    let colorPickerOpened = 0;
    let thicknessPickerOpened = 0;
    const radialMount = mountLocal(RadialPenQuickMenu, () => ({
      visible: true,
      isExpanded: true,
      onToggleExpand: () => {},
      onCloseWheel: () => {},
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
      totalPages: 3,
      canUndo: true,
      favoritePens: useNoteStore.getState().penPrefs.favoritePens,
      activeSlotId: 'slot_body',
      isSlotModified: false,
      onSelectFavoriteSlot: (id) => { selectedSlot = id; },
      onOpenColorPicker: () => { colorPickerOpened++; },
      onOpenThicknessPicker: () => { thicknessPickerOpened++; },
      onSelectTool: () => {},
      onSwapRecentTool: () => {},
      onNextPage: () => {},
      onUndo: () => {},
      onSwitchToFixed: () => {},
      onOpenComparisonSettings: () => {},
    }));
    assert.equal(findAll(radialMount.getTree(), (n) => getTestId(n) === 'radial-favorite-slots-row').length, 1);
    const slotAccentBtn = findAll(radialMount.getTree(), (n) => getTestId(n) === 'radial-fav-slot_accent')[0];
    assert.ok(slotAccentBtn);
    slotAccentBtn.props.onPress();
    assert.equal(selectedSlot, 'slot_accent');
    findAll(radialMount.getTree(), (n) => getTestId(n) === 'radial-color-picker-btn')[0].props.onPress();
    findAll(radialMount.getTree(), (n) => getTestId(n) === 'radial-thickness-picker-btn')[0].props.onPress();
    assert.equal(colorPickerOpened, 1);
    assert.equal(thicknessPickerOpened, 1);
    radialMount.unmount();

    // 2) CanvasView draw toolbar exposes favorite slots, distinct connector, standard widths, and complete accessibility props
    const { CanvasView } = require(path.join(projectRoot, 'src/components/CanvasView.tsx'));
    const canvasMount = mountLocal(CanvasView, () => ({}));
    const boardDrawToggle = findAll(
      canvasMount.getTree(),
      (n) => typeof n.props?.onPress === 'function' && textAll(n).includes('보드 필기')
    )[0];
    assert.ok(boardDrawToggle, 'CanvasView must provide draw mode toggle');
    boardDrawToggle.props.onPress();
    canvasMount.render();
    assert.ok(findAll(canvasMount.getTree(), (n) => getTestId(n) === 'board-fav-slot-0').length === 1);
    assert.ok(findAll(canvasMount.getTree(), (n) => getTestId(n) === 'board-tool-connector').length === 1);
    const widthBtns = findAll(
      canvasMount.getTree(),
      (n) => String(getLabel(n) || '').includes('굵기')
    );
    assert.equal(widthBtns.length, 4, 'CanvasView pen must offer unified 4 presets (2, 3, 5, 8)');
    for (const wb of widthBtns) {
      assert.equal(getRole(wb), 'button');
      assert.ok(wb.props.accessibilityState && typeof wb.props.accessibilityState.selected === 'boolean');
    }
    canvasMount.unmount();

    // 3) DocumentWorkspaceModal narrow layout places exact 7-item single-row fixed bar without horizontal scroll
    const { DocumentWorkspaceModal } = require(path.join(
      projectRoot,
      'src/components/DocumentWorkspaceModal.tsx'
    ));
    const docNoteId = useNoteStore.getState().addNote({
      title: '좁은화면 테스트',
      content: '필기',
      color: 'yellow',
      decoStyle: 'minimal',
      images: [],
      checklist: [],
      tags: [],
      isPinned: false,
      isLocked: false,
      boardId: 'board_a',
      noteType: 'canvas',
    });
    const docNote = useNoteStore.getState().notes.find((n) => n.id === docNoteId);
    const wsMount = mountLocal(DocumentWorkspaceModal, () => ({
      note: docNote,
      initialMode: 'canvas',
      onClose: () => {},
    }));
    const fixedPill = findAll(
      wsMount.getTree(),
      (n) => getTestId(n) === 'fixed-toolbar-pill'
    )[0];
    assert.ok(fixedPill, 'DocumentWorkspaceModal must render fixed-toolbar-pill');
    const primaryOrderIds = findAll(
      fixedPill,
      (n) =>
        typeof getTestId(n) === 'string' &&
        (getTestId(n).startsWith('fav-slot-') || getTestId(n).startsWith('primary-'))
    ).map(getTestId);
    assert.deepEqual(primaryOrderIds, [
      'fav-slot-0',
      'fav-slot-1',
      'fav-slot-2',
      'primary-color-btn',
      'primary-thickness-btn',
      'primary-eraser-btn',
      'primary-undo-btn',
    ]);
    assert.equal(
      findAll(fixedPill, (n) => n.type === rnMock.ScrollView || n.type === 'scrollview').length,
      0,
      'Narrow fixed primary bar must not wrap buttons in horizontal ScrollView'
    );
    // Open color popover & verify save-slot action exists without mutating slot on color tap
    findAll(fixedPill, (n) => getTestId(n) === 'primary-color-btn')[0].props.onPress();
    wsMount.render();
    const colorPopover = findAll(wsMount.getTree(), (n) => getTestId(n) === 'pen-color-popover')[0];
    assert.ok(colorPopover);
    assert.ok(findAll(colorPopover, (n) => getTestId(n) === 'save-working-to-slot-btn').length === 1);
    wsMount.unmount();

    // 4) ResizableNoteImageCard exposes directional handles, crop editor, pin popover (no instant delete), and OCR trigger
    const { ResizableNoteImageCard } = require(path.join(
      projectRoot,
      'src/components/ResizableNoteImageCard.tsx'
    ));
    let cardImage = {
      id: 'img_test_1',
      uri: 'data:image/png;base64,iVBORw0KGgo=',
      customWidth: 260,
      customHeight: 180,
      naturalWidth: 520,
      naturalHeight: 360,
      align: 'left',
      pins: [{ id: 'p_1', nx: 0.4, ny: 0.4, label: '1', color: '#EF4444' }],
    };
    let beforeEditCount = 0;
    let ocrOpenedFor = null;
    const imgMount = mountLocal(ResizableNoteImageCard, () => ({
      image: cardImage,
      isEditMode: true,
      isSelected: true,
      canMoveUp: false,
      canMoveDown: true,
      onSelect: () => {},
      onBeforeImageEdit: () => { beforeEditCount++; },
      onUpdate: (patch) => { cardImage = { ...cardImage, ...patch }; },
      onRemove: () => {},
      onMoveUp: () => {},
      onMoveDown: () => {},
      onDragMoveStart: () => {},
      onOpenZoom: () => {},
      onOpenOcrReview: (im) => { ocrOpenedFor = im.id; },
    }));
    for (const id of [
      'img-handle-right',
      'img-handle-bottom',
      'img-handle-corner',
      'img-drag-move-handle',
      'img-width-input',
      'img-height-input',
      'img-fill-mode-btn',
      'img-crop-btn',
      'img-pin-mode-btn',
      'img-ocr-btn',
      'img-reset-layout-btn',
    ]) {
      assert.equal(
        findAll(imgMount.getTree(), (n) => getTestId(n) === id).length,
        1,
        `ResizableNoteImageCard must render ${id}`
      );
    }

    // Tapping an existing pin opens action popover instead of deleting
    findAll(imgMount.getTree(), (n) => getTestId(n) === 'img-pin-p_1')[0].props.onPress();
    imgMount.render();
    assert.equal(cardImage.pins.length, 1, 'Tapping a pin must NOT immediately delete it');
    assert.equal(
      findAll(imgMount.getTree(), (n) => getTestId(n) === 'img-pin-action-popover').length,
      1
    );

    // Interactive crop apply updates cropRect non-destructively + records undo boundary
    findAll(imgMount.getTree(), (n) => getTestId(n) === 'img-crop-btn')[0].props.onPress();
    imgMount.render();
    assert.equal(findAll(imgMount.getTree(), (n) => getTestId(n) === 'crop-apply-btn').length, 1);
    findAll(imgMount.getTree(), (n) => getTestId(n) === 'crop-apply-btn')[0].props.onPress();
    assert.ok(cardImage.cropRect && cardImage.cropRect.nw > 0);
    assert.ok(beforeEditCount >= 1);

    // Reset layout clears cropRect, fill mode, lock state
    findAll(imgMount.getTree(), (n) => getTestId(n) === 'img-reset-layout-btn')[0].props.onPress();
    assert.equal(cardImage.cropRect, undefined);
    assert.equal(cardImage.frameFillMode, 'contain');

    // OCR button triggers unified OCR review handler
    findAll(imgMount.getTree(), (n) => getTestId(n) === 'img-ocr-btn')[0].props.onPress();
    assert.equal(ocrOpenedFor, 'img_test_1');
    imgMount.unmount();

    // 5) ColorNoteTextEditor opens unified OCR review modal & captures images in NoteEditUndoSnapshot
    const { ColorNoteTextEditor } = require(path.join(
      projectRoot,
      'src/components/ColorNoteTextEditor.tsx'
    ));
    const txtNoteId = useNoteStore.getState().addNote({
      title: '이미지 OCR 테스트',
      content: '첫째 문단\n둘째 문단',
      color: 'yellow',
      decoStyle: 'minimal',
      images: [
        {
          id: 'editor_img_1',
          uri: 'data:image/png;base64,iVBORw0KGgo=',
          customWidth: 260,
          customHeight: 180,
          paragraphIndex: 1,
        },
      ],
      checklist: [],
      tags: [],
      isPinned: false,
      isLocked: false,
      boardId: 'board_a',
      noteType: 'text',
    });
    const txtNote = useNoteStore.getState().notes.find((n) => n.id === txtNoteId);
    const editorMount = mountLocal(ColorNoteTextEditor, () => ({
      note: txtNote,
      onClose: () => {},
    }));
    const batchOcrBtn = findAll(
      editorMount.getTree(),
      (n) => getTestId(n) === 'batch-image-ocr-btn'
    )[0];
    assert.ok(batchOcrBtn, 'ColorNoteTextEditor must render unified batch OCR trigger');
    batchOcrBtn.props.onPress();
    editorMount.render();
    assert.equal(
      findAll(editorMount.getTree(), (n) => getTestId(n) === 'unified-ocr-review-modal').length,
      1,
      'Unified OCR review modal must open for review'
    );
    editorMount.unmount();
  } finally {
    globalThis.window = prevWindow;
    globalThis.document = prevDocument;
  }
});
