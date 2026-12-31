const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const ts = require('typescript');

const storage = new Map();
const adapter = {
  async getItem(key) {
    return storage.get(key) ?? null;
  },
  async setItem(key, value) {
    storage.set(key, value);
  },
  async multiGet(keys) {
    return keys.map((key) => [key, storage.get(key) ?? null]);
  },
  async multiRemove(keys) {
    keys.forEach((key) => storage.delete(key));
  },
  async multiSet(entries) {
    entries.forEach(([k, v]) => storage.set(k, v));
  },
};

const originalLoad = Module._load;
Module._load = function (id, ...args) {
  if (id === '@react-native-async-storage/async-storage') return adapter;
  if (id === 'react-native') {
    return {
      Platform: {
        OS: 'web',
        select: (obj) => obj?.web ?? obj?.default,
      },
    };
  }
  if (
    id.startsWith('expo-file-system') ||
    ['expo-sharing', 'expo-document-picker', 'expo-haptics', 'expo-clipboard', 'expo-av'].includes(id)
  ) {
    return {};
  }
  return originalLoad.call(this, id, ...args);
};

require.extensions['.ts'] = (module, filename) => {
  module._compile(
    ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
      fileName: filename,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText,
    filename
  );
};

const {
  TEXT_FONT_OPTIONS,
  FONT_SIZE_PREVIEW_OPTIONS,
  stepFontSize,
  cycleFontSize,
  normalizeRichSpans,
  applySpanFormatToRange,
  getSelectionFormatState,
  spliceTextWithSpans,
  buildStyledParagraphLines,
  clampLetterSpacing,
  clampLineHeightMultiplier,
  clampParagraphSpacing,
} = require('../src/utils/richTextFormatting.ts');

const { runPdfDocumentOcrJob, recognizePdfPageKoreanEnglish } = require('../src/utils/pdfOcrEngine.ts');
const { waitForNotesWrite } = require('../src/utils/notePersistence.ts');
const { useNoteStore } = require('../src/store/useNoteStore.ts');
const {
  PDFDocument,
  StandardFonts,
  buildExportedPdfBytes,
  extractPdfLibOutlineItems,
  renderRealPdfFile,
  writePdfOutlinesToDoc,
} = require('../src/utils/pdfEngine.ts');
const {
  insertBlankPdfPageState,
  mergePdfPagesState,
  movePdfPageState,
  splitPdfPagesState,
} = require('../src/utils/pdfPageOrganize.ts');
const {
  calculateToolbarOcclusionPercent,
  createEmptyToolbarComparisonState,
  getNextRecentToolsPair,
  getViewportCategory,
  recordToolbarWorkflowAction,
  updateToolbarOcclusion,
} = require('../src/utils/toolbarMetrics.ts');

beforeEach(() => {
  storage.clear();
});

test('Step 1: PDF 텍스트 상자 18px에서 A+는 20px, A-는 16px로 일관되게 이동한다', () => {
  assert.equal(stepFontSize(18, 1), 20);
  assert.equal(stepFontSize(18, -1), 16);
  assert.equal(stepFontSize(20, 1), 26);
  assert.equal(stepFontSize(20, -1), 16);
  assert.equal(stepFontSize(12, -1), 12);
  assert.equal(stepFontSize(34, 1), 34);
  assert.equal(cycleFontSize(18), 20);
  assert.equal(cycleFontSize(20), 26);
  assert.equal(cycleFontSize(34), 12);
});

test('Step 1: OCR 엔진 사용 불가 시 제목/본문으로 가짜 단어를 생성하지 않고 명시적 오류를 반환한다', async () => {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  try {
    globalThis.window = {
      location: { origin: 'http://127.0.0.1:4173' },
      __STICKYCRAFT_DISABLE_OCR_ENGINE__: true,
    };
    globalThis.document = {};

    const scannedPage = {
      id: 'scan_page_1',
      pageNumber: 1,
      title: '운영체제 강의 제목',
      subtitle: '가짜 단어로 쓰이면 안 되는 부제목',
      content: '',
      renderedImageUri: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      width: 595,
      height: 842,
    };

    const pageRes = await recognizePdfPageKoreanEnglish({
      page: scannedPage,
      pageNumber: 1,
      settings: {
        language: 'ko+en',
        skipPreprocess: true,
      },
    });
    assert.equal(pageRes.words.length, 0);
    assert.equal(pageRes.extractedText, '');
    assert.equal(pageRes.engineUnavailable, true);
    assert.ok(pageRes.errorReason && pageRes.errorReason.length > 0);

    const jobRes = await runPdfDocumentOcrJob({
      pages: [scannedPage],
      pageScope: 'all',
      settings: {
        language: 'ko+en',
        skipPreprocess: true,
      },
    });
    assert.equal(jobRes.totalRecognizedWords, 0);
    assert.equal(jobRes.failedPageCount, 1);
    assert.equal(jobRes.engineUnavailableCount, 1);
    assert.ok(jobRes.engineError && jobRes.engineError.length > 0);
  } finally {
    globalThis.window = prevWindow;
    globalThis.document = prevDocument;
  }
});

test('Step 2: 글꼴/크기 미리보기 목록 및 선택 범위 전용 굵게·밑줄·색상 서식(멀티라인) 검증', () => {
  assert.ok(TEXT_FONT_OPTIONS.length >= 4);
  for (const fontOpt of TEXT_FONT_OPTIONS) {
    assert.equal(fontOpt.previewText, '한글 가독성 Aa 123');
  }
  assert.ok(FONT_SIZE_PREVIEW_OPTIONS.some((opt) => opt.size === 16 || opt.size === 20));

  const sample = '기본 개념\n핵심 공식';
  const selectStart = sample.indexOf('핵심 공식');
  const selectEnd = sample.length;
  assert.equal(sample.slice(selectStart, selectEnd), '핵심 공식');

  let spans = applySpanFormatToRange(sample, [], { start: selectStart, end: selectEnd }, { toggleBold: true });
  spans = applySpanFormatToRange(
    sample,
    spans,
    { start: selectStart, end: selectEnd },
    { toggleUnderline: true }
  );
  spans = applySpanFormatToRange(sample, spans, { start: selectStart, end: selectEnd }, { color: '#DC2626' });

  const unselectedState = getSelectionFormatState(sample, spans, { start: 0, end: 4 });
  assert.equal(unselectedState.isBold, false);
  assert.equal(unselectedState.isUnderline, false);
  assert.equal(unselectedState.activeColor, undefined);

  const selectedState = getSelectionFormatState(sample, spans, { start: selectStart, end: selectEnd });
  assert.equal(selectedState.isBold, true);
  assert.equal(selectedState.isUnderline, true);
  assert.equal(selectedState.activeColor, '#DC2626');

  const lines = buildStyledParagraphLines(sample, spans);
  assert.equal(lines.length, 2);
  assert.equal(lines[0].segments.length, 1);
  assert.equal(lines[0].segments[0].text, '기본 개념');
  assert.equal(lines[0].segments[0].bold, undefined);
  assert.equal(lines[1].segments.length, 1);
  assert.equal(lines[1].segments[0].text, '핵심 공식');
  assert.equal(lines[1].segments[0].bold, true);
  assert.equal(lines[1].segments[0].underline, true);
  assert.equal(lines[1].segments[0].color, '#DC2626');
});

test('Step 2: 텍스트 삽입/편집 시 span 위치 추적(spliceTextWithSpans) 및 정규화 유지', () => {
  const prevText = '기본 개념\n핵심 공식';
  let spans = applySpanFormatToRange(
    prevText,
    [],
    { start: 6, end: 11 },
    { toggleBold: true, color: '#2563EB' }
  );

  // 앞 줄 끝에 " 정리" 추가 (CJK 입력 확정 후 편집 시뮬레이션)
  const nextText = '기본 개념 정리\n핵심 공식';
  const adjustedSpans = spliceTextWithSpans(prevText, nextText, spans);
  const lines = buildStyledParagraphLines(nextText, adjustedSpans);
  assert.equal(lines[0].segments[0].text, '기본 개념 정리');
  assert.equal(lines[0].segments[0].bold, undefined);
  assert.equal(lines[1].segments[0].text, '핵심 공식');
  assert.equal(lines[1].segments[0].bold, true);
  assert.equal(lines[1].segments[0].color, '#2563EB');

  // 인접한 동일 스타일 병합 정규화
  const merged = normalizeRichSpans(nextText.length, [
    { start: 9, end: 11, bold: true, color: '#2563EB' },
    { start: 11, end: 14, bold: true, color: '#2563EB' },
    { start: 20, end: 50, bold: true }, // out of range -> dropped
  ]);
  assert.equal(merged.length, 1);
  assert.deepEqual(merged[0], { start: 9, end: 14, bold: true, color: '#2563EB' });

  // 간격 클램프 경계 검증
  assert.equal(clampLetterSpacing(15), 10);
  assert.equal(clampLineHeightMultiplier(3), 2.6);
  assert.equal(clampParagraphSpacing(40), 36);
});

test('Step 2: 일반 메모와 PDF 텍스트 상자 서식이 스토어 저장/재로드 후 그대로 보존된다', async () => {
  await useNoteStore.getState().loadInitialData();
  const state = useNoteStore.getState();
  const sampleContent = '기본 개념\n핵심 공식';
  const richSpans = applySpanFormatToRange(
    sampleContent,
    [],
    { start: 6, end: 11 },
    { toggleBold: true, underline: true, color: '#DC2626' }
  );

  const noteId = state.addNote({
    title: '서식 검증 메모',
    content: sampleContent,
    fontFamily: 'serif',
    letterSpacing: 1.5,
    lineHeightMultiplier: 1.8,
    paragraphSpacing: 12,
    textAlign: 'center',
    indentLevel: 1,
    contentSpans: richSpans,
  });

  const pdfId = state.addNote({
    title: 'PDF 상자 서식 문서.pdf',
    content: '',
    isPdf: true,
    pdfName: 'PDF 상자 서식 문서.pdf',
    totalPages: 1,
    textBoxes: [
      {
        id: 'tb_rich_1',
        x: 60,
        y: 80,
        width: 240,
        height: 96,
        text: sampleContent,
        color: '#1E293B',
        fontSize: 20,
        fontFamily: 'mono',
        letterSpacing: 1,
        lineHeightMultiplier: 1.6,
        paragraphSpacing: 8,
        textAlign: 'left',
        indentLevel: 1,
        spans: richSpans,
        pageIndex: 1,
      },
    ],
  });

  await waitForNotesWrite();
  useNoteStore.setState({ notes: [], isLoading: true });
  await useNoteStore.getState().loadInitialData();

  const reloaded = useNoteStore.getState().notes;
  const savedMemo = reloaded.find((n) => n.id === noteId);
  assert.ok(savedMemo);
  assert.equal(savedMemo.fontFamily, 'serif');
  assert.equal(savedMemo.letterSpacing, 1.5);
  assert.equal(savedMemo.lineHeightMultiplier, 1.8);
  assert.equal(savedMemo.paragraphSpacing, 12);
  assert.equal(savedMemo.textAlign, 'center');
  assert.equal(savedMemo.indentLevel, 1);
  assert.deepEqual(savedMemo.contentSpans, richSpans);

  const savedPdf = reloaded.find((n) => n.id === pdfId);
  assert.ok(savedPdf);
  assert.equal(savedPdf.textBoxes?.length, 1);
  assert.equal(savedPdf.textBoxes[0].fontSize, 20);
  assert.equal(savedPdf.textBoxes[0].fontFamily, 'mono');
  assert.deepEqual(savedPdf.textBoxes[0].spans, richSpans);
});

test('Step 3: 텍스트 PDF + 스캔 PDF 병합·삽입·이동·회전·분할·내보내기·재오픈 시 페이지·주석·계층 목차·출처 링크 보존', async () => {
  await useNoteStore.getState().loadInitialData();

  // 1) 텍스트 PDF(2쪽 + 계층 /Outlines) 생성
  const docA = await PDFDocument.create();
  const fontA = await docA.embedFont(StandardFonts.Helvetica);
  const pA1 = docA.addPage([595, 842]);
  pA1.drawText('Lecture One Basics', { x: 50, y: 760, size: 20, font: fontA });
  const pA2 = docA.addPage([595, 842]);
  pA2.drawText('Lecture Two Memory', { x: 50, y: 760, size: 20, font: fontA });
  writePdfOutlinesToDoc(docA, [
    { id: 'o1', title: '1장 기초 개념', pageNumber: 1, level: 0 },
    { id: 'o2', title: '1.1 메모리 구조', pageNumber: 2, level: 1 },
  ]);
  const bytesA = await docA.save();

  // 2) 스캔(이미지 전용) PDF(1쪽 + 목차 1건) 생성
  const docB = await PDFDocument.create();
  docB.addPage([595, 842]);
  writePdfOutlinesToDoc(docB, [
    { id: 'b1', title: '부록 스캔 예제', pageNumber: 1, level: 0 },
  ]);
  const bytesB = await docB.save();

  const parsedA = await renderRealPdfFile({ name: '강의자료_A.pdf', bytes: bytesA });
  const parsedB = await renderRealPdfFile({ name: '스캔예제_B.pdf', bytes: bytesB });

  assert.equal(parsedA.pages.length, 2);
  assert.equal(parsedA.outline?.length, 2);
  assert.equal(parsedA.outline[0].title, '1장 기초 개념');
  assert.equal(parsedA.outline[0].level, 0);
  assert.equal(parsedA.outline[1].title, '1.1 메모리 구조');
  assert.equal(parsedA.outline[1].level, 1);
  assert.equal(parsedB.pages.length, 1);
  assert.equal(parsedB.outline?.[0]?.title, '부록 스캔 예제');

  // 스캔 PDF OCR 결과 주입 (내보내기 시 WinAnsi 검색 토큰 임베딩 확인용)
  parsedB.pages[0] = {
    ...parsedB.pages[0],
    content: '스캔 토큰 OCTOPUS731',
    ocrApplied: true,
    textIndexed: true,
    textItems: [{ text: 'OCTOPUS731', nx: 0.1, ny: 0.2, nw: 0.25, nh: 0.04 }],
  };

  let orgState = {
    pdfPages: parsedA.pages,
    pageImages: [],
    pageOverlays: [],
    strokes: [
      {
        id: 'st_p2',
        pageIndex: 2,
        tool: 'pen',
        color: '#2563EB',
        width: 3,
        points: [
          { x: 40, y: 40 },
          { x: 160, y: 120 },
        ],
      },
    ],
    textBoxes: [
      {
        id: 'tb_p1',
        pageIndex: 1,
        x: 60,
        y: 120,
        width: 180,
        height: 48,
        text: '핵심 노트',
        color: '#1E293B',
        fontSize: 20,
      },
    ],
    audioNotes: [],
    pdfStamps: [],
    pdfRedactions: [],
    pdfComments: [],
    pageRotations: {},
    pageTemplates: {},
    bookmarkedPages: [1],
    pdfOutline: parsedA.outline,
    totalPages: 2,
  };

  // 병합: 스캔 PDF를 현재 2페이지 끝(append)에 병합 -> 총 3쪽, 계층 목차 보존
  const merged = mergePdfPagesState(
    orgState,
    parsedB.pages,
    null,
    'append',
    1,
    undefined,
    undefined,
    parsedB.outline
  );
  orgState = merged.nextState;
  assert.equal(orgState.totalPages, 3);
  assert.ok(orgState.pdfOutline.some((o) => o.title.includes('스캔예제_B') && o.pageNumber === 3 && o.level === 0));
  assert.ok(orgState.pdfOutline.some((o) => o.title === '부록 스캔 예제' && o.pageNumber === 3 && o.level === 1));

  // 삽입: 1쪽 뒤에 빈 페이지 삽입 -> 총 4쪽, 기존 2쪽(필기)이 3쪽, 스캔(3쪽)이 4쪽으로 시프트
  const inserted = insertBlankPdfPageState(orgState, 1, '병합문서');
  orgState = inserted.nextState;
  assert.equal(orgState.totalPages, 4);
  assert.equal(orgState.strokes[0].pageIndex, 3);

  // 이동: 4쪽(스캔) -> 2쪽으로 이동 (결과 순서: 1:A1, 2:B1, 3:빈쪽, 4:A2+필기)
  orgState = movePdfPageState(orgState, 4, 2);
  assert.equal(orgState.strokes[0].pageIndex, 4);
  const bOutlineMoved = orgState.pdfOutline.find((o) => o.title === '부록 스캔 예제');
  assert.equal(bOutlineMoved?.pageNumber, 2);

  // 회전: 2쪽을 90도 회전
  orgState.pageRotations = { ...orgState.pageRotations, 2: 90 };

  // 실제 .pdf 바이너리 내보내기 -> 재로드 및 /Outlines·페이지 수·회전 각도 검증
  const exportedBytes = await buildExportedPdfBytes({
    title: '통합_테스트_결과.pdf',
    totalPages: orgState.totalPages,
    pageWidth: 720,
    pageHeight: 1018,
    isPdfMode: true,
    isNightMode: false,
    defaultTemplate: 'blank',
    pageTemplates: orgState.pageTemplates,
    pageRotations: orgState.pageRotations,
    pdfPages: orgState.pdfPages,
    strokes: orgState.strokes,
    textBoxes: orgState.textBoxes,
    stamps: orgState.pdfStamps,
    redactions: orgState.pdfRedactions,
    pdfOutline: orgState.pdfOutline,
  });

  const reloadedDoc = await PDFDocument.load(exportedBytes);
  assert.equal(reloadedDoc.getPageCount(), 4);
  assert.equal(reloadedDoc.getPage(1).getRotation().angle, 90);
  const reloadedOutlines = extractPdfLibOutlineItems(reloadedDoc);
  assert.ok(reloadedOutlines.some((o) => o.title === '1장 기초 개념' && o.pageNumber === 1 && o.level === 0));
  assert.ok(reloadedOutlines.some((o) => o.title === '부록 스캔 예제' && o.pageNumber === 2 && o.level === 1));

  // 앱으로 재오픈(renderRealPdfFile) 시 목차와 페이지 수 그대로 복원
  const reopened = await renderRealPdfFile({ name: '통합_테스트_결과.pdf', bytes: exportedBytes });
  assert.equal(reopened.pages.length, 4);
  assert.ok(reopened.outline.some((o) => o.title === '1.1 메모리 구조' && o.pageNumber === 4));

  // 분할(2쪽, 4쪽만 추출) 후 분할 파일 내보내기·재오픈 및 출처 링크 이동 검증
  const splitRes = splitPdfPagesState(orgState, [2, 4], true);
  assert.equal(splitRes.extractedState.totalPages, 2);
  assert.equal(splitRes.remainingState?.totalPages, 2);
  assert.equal(splitRes.extractedState.pageRotations[1], 90);
  assert.equal(splitRes.extractedState.strokes[0].pageIndex, 2);

  const splitBytes = await buildExportedPdfBytes({
    title: '분할_2_4.pdf',
    totalPages: splitRes.extractedState.totalPages,
    pageWidth: 720,
    pageHeight: 1018,
    isPdfMode: true,
    isNightMode: false,
    defaultTemplate: 'blank',
    pageTemplates: splitRes.extractedState.pageTemplates,
    pageRotations: splitRes.extractedState.pageRotations,
    pdfPages: splitRes.extractedState.pdfPages,
    strokes: splitRes.extractedState.strokes,
    textBoxes: splitRes.extractedState.textBoxes,
    stamps: splitRes.extractedState.pdfStamps,
    redactions: splitRes.extractedState.pdfRedactions,
    pdfOutline: splitRes.extractedState.pdfOutline,
  });
  const reopenedSplit = await renderRealPdfFile({ name: '분할_2_4.pdf', bytes: splitBytes });
  assert.equal(reopenedSplit.pages.length, 2);
  assert.ok(reopenedSplit.outline.some((o) => o.title === '부록 스캔 예제' && o.pageNumber === 1));

  // PdfSourceLink 출처 링크: 이동 후 원래 페이지(sourcePageId 기준)로 정확히 복귀
  const store = useNoteStore.getState();
  const targetPageId = orgState.pdfPages[3].id;
  const pdfNoteId = store.addNote({
    title: '통합_테스트_결과.pdf',
    pdfName: '통합_테스트_결과.pdf',
    pdfDocUid: 'uid_merged_test',
    noteType: 'pdf',
    pdfPages: orgState.pdfPages,
    totalPages: orgState.totalPages,
    content: '통합 문서',
  });
  const openRes = store.openPdfSourceLink({
    sourceNoteId: pdfNoteId,
    sourceDocUid: 'uid_merged_test',
    sourcePageId: targetPageId,
    fallbackPageNumber: 2,
    normRect: { x: 0.1, y: 0.1, width: 0.3, height: 0.1 },
  });
  assert.equal(openRes.ok, true);
  assert.equal(openRes.status, 'linked');
  assert.equal(useNoteStore.getState().pendingPdfTarget?.noteId, pdfNoteId);
  assert.equal(useNoteStore.getState().pendingPdfTarget?.pageNumber, 4);
});

test('Step 4: 고정 막대 vs 원형 메뉴 최근 2개 도구 전환·화면 가림률·오조작·작업 완료 계측 검증', () => {
  let pair = ['fountain', 'highlighter'];
  pair = getNextRecentToolsPair(pair, 'highlighter');
  assert.deepEqual(pair, ['highlighter', 'fountain']);
  pair = getNextRecentToolsPair(pair, 'eraser');
  assert.deepEqual(pair, ['eraser', 'highlighter']);

  assert.equal(getViewportCategory(1024), 'tablet');
  assert.equal(getViewportCategory(390), 'compact');

  // 화면 가림률(%): 좁은 화면(390x844)과 태블릿(1024x768) 비교
  const fixedCompactOcc = calculateToolbarOcclusionPercent(370, 56, 390, 844);
  const radialCompactOcc = calculateToolbarOcclusionPercent(196, 52, 390, 844);
  assert.equal(fixedCompactOcc, 6.3);
  assert.equal(radialCompactOcc, 3.1);
  assert.ok(radialCompactOcc < fixedCompactOcc);

  let metrics = createEmptyToolbarComparisonState();
  metrics = updateToolbarOcclusion(metrics, {
    mode: 'fixed',
    toolbarWidth: 680,
    toolbarHeight: 58,
    viewportWidth: 1024,
    viewportHeight: 768,
  });
  metrics = updateToolbarOcclusion(metrics, {
    mode: 'radial',
    toolbarWidth: 196,
    toolbarHeight: 52,
    viewportWidth: 1024,
    viewportHeight: 768,
  });

  // 고정 막대 작업: 필기(pen) -> 형광펜 -> 지우개 -> 다음 쪽 (총 2,400ms 소요)
  metrics = recordToolbarWorkflowAction(metrics, {
    mode: 'fixed',
    actionType: 'tool_switch',
    toTool: 'pen',
    viewportWidth: 1024,
    now: 1000,
  });
  metrics = recordToolbarWorkflowAction(metrics, {
    mode: 'fixed',
    actionType: 'tool_switch',
    toTool: 'highlighter',
    viewportWidth: 1024,
    now: 1800,
  });
  metrics = recordToolbarWorkflowAction(metrics, {
    mode: 'fixed',
    actionType: 'tool_switch',
    toTool: 'eraser',
    viewportWidth: 1024,
    now: 2600,
  });
  metrics = recordToolbarWorkflowAction(metrics, {
    mode: 'fixed',
    actionType: 'next_page',
    viewportWidth: 1024,
    now: 3400,
  });

  assert.equal(metrics.fixed.workflowCompletions, 1);
  assert.equal(metrics.fixed.lastWorkflowDurationMs, 2400);
  assert.equal(metrics.fixed.misclickCount, 0);

  // 오조작(650ms 이내 직전 도구로 급히 되돌림) 감지 검증
  metrics = recordToolbarWorkflowAction(metrics, {
    mode: 'radial',
    actionType: 'tool_switch',
    toTool: 'pen',
    viewportWidth: 390,
    now: 5000,
  });
  metrics = recordToolbarWorkflowAction(metrics, {
    mode: 'radial',
    actionType: 'tool_switch',
    toTool: 'lasso',
    viewportWidth: 390,
    now: 5800,
  });
  metrics = recordToolbarWorkflowAction(metrics, {
    mode: 'radial',
    actionType: 'tool_switch',
    toTool: 'pen',
    viewportWidth: 390,
    now: 6100, // 300ms bounce back -> misclick
  });
  assert.equal(metrics.radial.misclickCount, 1);
  assert.equal(metrics.radial.samplesByViewport.compact.misclickCount, 1);
});
