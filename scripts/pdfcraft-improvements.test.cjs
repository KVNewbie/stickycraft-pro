const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const projectRoot = path.resolve(__dirname, '..');
const storage = new Map();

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
    };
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

const {
  getUnredactedPdfPageText,
  findSensitivePatternsInText,
  buildPatternRedactionRectsForPage,
  isValidLuhn,
  isSpacelessScriptChar,
  auditPdfFauxRedactions,
} = require('../src/utils/pdfRedaction.ts');
const { captureDocumentBlockSnapshot } = require('../src/utils/pdfBlockCapture.ts');
const {
  duplicatePdfPageState,
  rotatePdfPagesState,
  mergePdfPagesState,
  formatPdfPageLabel,
  renumberPdfPageLabels,
} = require('../src/utils/pdfPageOrganize.ts');
const {
  assembleReadingOrderTextFromSpans,
  computeDocumentWordStats,
  diffPdfDocuments,
  parsePdfReadingColors,
} = require('../src/utils/pdfEngine.ts');
const {
  normalizeKoreanText,
  tokenMatchesText,
} = require('../src/utils/unifiedSearch.ts');

test('1. [pdfcraft #2662] 한 줄의 일부 단어만 먹칠된 경우 스팬/블록 발췌에서 비먹칠 단어를 보존하고 먹칠 단어만 제거', () => {
  const page = {
    id: 'p1',
    pageNumber: 1,
    title: '계약서 요약',
    subtitle: '',
    content: '계약자 홍길동 연락처 010-1234-5678 부서 연구개발본부',
    textItems: [
      {
        text: '계약자 홍길동 연락처 010-1234-5678 부서 연구개발본부',
        nx: 0.05,
        ny: 0.2,
        nw: 0.8,
        nh: 0.03,
      },
    ],
  };

  // '010-1234-5678' 부분만 덮는 먹칠 사각형 생성
  const { redactions, matches } = buildPatternRedactionRectsForPage(page, 1, ['phone'], 720, 1018);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].text, '010-1234-5678');

  const unredacted = getUnredactedPdfPageText(page, 1, redactions, undefined, 720, 1018);
  assert.equal(
    unredacted.content.includes('010-1234-5678'),
    false,
    '먹칠된 전화번호는 추출 텍스트에서 제거되어야 합니다'
  );
  assert.equal(
    unredacted.content.includes('계약자') && unredacted.content.includes('연구개발본부'),
    true,
    '같은 줄/스팬의 비먹칠 단어들은 통째로 사라지지 않고 보존되어야 합니다'
  );

  // 블록 캡처로 줄 전체를 드래그했을 때도 먹칠된 전화번호만 빠지고 나머지 단어는 발췌되어야 함
  const captured = captureDocumentBlockSnapshot({
    cropRect: { x: 20, y: 180, width: 660, height: 80 },
    pageWidth: 720,
    pageHeight: 1018,
    isPdfMode: true,
    isNightMode: false,
    paperTemplate: 'blank',
    pdfPage: {
      pageNumber: 1,
      totalPages: 1,
      title: page.title,
      content: page.content,
      docName: '계약서.pdf',
      textItems: page.textItems,
    },
    strokes: [],
    textBoxes: [],
    stamps: [],
    redactions,
    watermark: { enabled: false, text: '', opacity: 0.14, color: '#000' },
    headerFooter: { enabled: false, headerText: '', footerText: '', showPageNumbers: false },
  });
  assert.equal(captured.extractedText.includes('010-1234-5678'), false);
  assert.equal(captured.extractedText.includes('연구개발본부'), true);
});

test('2. [pdfcraft patterns.rs] 한글 무공백 경계(spaceless) 이메일 · Luhn 신용카드 · 주민등록번호/SSN · 전화번호 패턴 탐지', () => {
  assert.equal(isSpacelessScriptChar('가'), true);
  assert.equal(isSpacelessScriptChar('A'), false);

  // Luhn 체크섬 검증
  assert.equal(isValidLuhn('4532-0151-1283-0366'), true);
  assert.equal(isValidLuhn('4532-0151-1283-0367'), false);

  const sample =
    '담당자문의:admin@stickycraft.co.kr입니다. 카드 4532-0151-1283-0366(가짜번호 4532-0151-1283-0367), 주민번호 940512-1234567, 전화 010-9876-5432, 날짜 2026-11-28';
  const found = findSensitivePatternsInText(sample, [
    'email',
    'credit-card',
    'ssn',
    'phone',
    'date',
  ]);

  const byKind = Object.fromEntries(found.map((m) => [m.kind, m.text]));
  assert.equal(
    byKind.email,
    'admin@stickycraft.co.kr',
    '한글이 공백 없이 앞뒤에 붙어 있어도 이메일 주소만 정확히 분리해야 합니다'
  );
  assert.equal(
    byKind['credit-card'],
    '4532-0151-1283-0366',
    'Luhn 체크섬을 통과한 유효 카드번호만 매칭해야 합니다'
  );
  assert.equal(byKind.ssn, '940512-1234567');
  assert.equal(byKind.phone, '010-9876-5432');
  assert.equal(byKind.date, '2026-11-28');
});

test('3. [pdfcraft audit/lib.rs] 위장 먹칠(Faux Redaction) 보안 감사: 어두운 도형/펜 vs 밝은 형광펜 구분 및 정식 먹칠 전환', () => {
  const note = {
    pdfPages: [
      {
        id: 'p_audit_1',
        pageNumber: 1,
        title: '보안 감사 테스트 문서',
        subtitle: '',
        content: '일반공개문장 비밀암호키9981 확인완료',
        textItems: [
          { text: '일반공개문장', nx: 0.1, ny: 0.2, nw: 0.2, nh: 0.03 },
          { text: '비밀암호키9981', nx: 0.35, ny: 0.2, nw: 0.22, nh: 0.03 },
          { text: '확인완료', nx: 0.62, ny: 0.2, nw: 0.15, nh: 0.03 },
        ],
      },
    ],
    strokes: [
      // 1) 밝은 노란 형광펜 (WCAG 대비 >= 3.0 이므로 위장 먹칠로 오탐하면 안 됨)
      {
        id: 'strk_highlight_yellow',
        pageIndex: 1,
        tool: 'highlighter',
        color: '#FDE047',
        width: 24,
        points: [
          { x: 70, y: 210 },
          { x: 210, y: 210 },
        ],
      },
      // 2) 어두운 검정 도형으로 '비밀암호키9981' 위를 덮은 위장 먹칠 (텍스트가 여전히 추출됨)
      {
        id: 'strk_faux_black',
        pageIndex: 1,
        tool: 'shape',
        shapeType: 'rect',
        color: '#000000',
        width: 4,
        points: [],
        shapeStart: { x: 245, y: 195 },
        shapeEnd: { x: 420, y: 245 },
      },
    ],
    pdfRedactions: [],
  };

  const findings = auditPdfFauxRedactions(note, 720, 1018);
  assert.equal(findings.length, 1, '밝은 형광펜은 제외하고 어두운 위장 먹칠 1건만 정확히 탐지해야 합니다');
  assert.equal(findings[0].sourceStrokeId, 'strk_faux_black');
  assert.ok(findings[0].coveredText.includes('비밀암호키9981'));

  // 제안된 정식 먹칠(suggestedRedactionRect)을 적용하면 더 이상 텍스트가 노출되지 않고 감사도 통과해야 함
  const fixedNote = {
    ...note,
    pdfRedactions: [findings[0].suggestedRedactionRect],
  };
  const safeText = getUnredactedPdfPageText(
    fixedNote.pdfPages[0],
    1,
    fixedNote.pdfRedactions,
    undefined,
    720,
    1018
  );
  assert.equal(safeText.content.includes('비밀암호키9981'), false);
  assert.equal(safeText.content.includes('일반공개문장'), true);
  assert.equal(auditPdfFauxRedactions(fixedNote, 720, 1018).length, 0);
});

test('4. [pdfcraft organize] 지정 위치(at) 쪽 복제 · 다중 회전 누적(#1919) · 병합 계층 북마크 · 페이지 라벨(i, ii, 1, A-1)', () => {
  const baseState = {
    pdfPages: [
      { id: 'p1', pageNumber: 1, title: '1쪽', content: '본문 1' },
      { id: 'p2', pageNumber: 2, title: '2쪽', content: '본문 2' },
      { id: 'p3', pageNumber: 3, title: '3쪽', content: '본문 3' },
    ],
    pageImages: [{ id: 'img_p2', uri: 'data:image/png;base64,AAA', pageIndex: 2 }],
    strokes: [],
    textBoxes: [],
    audioNotes: [],
    pdfStamps: [],
    pdfRedactions: [],
    pdfComments: [],
    pageRotations: { 1: 90, 2: 180 },
    pageTemplates: {},
    bookmarkedPages: [2],
    pdfOutline: [{ id: 'o1', title: '2쪽 섹션', pageNumber: 2, level: 0 }],
    totalPages: 3,
  };

  // A. 1쪽을 2쪽 위치(insertAtPage=2)에 바로 복제 삽입 (#2997)
  const { nextState: dupState, duplicatedPageNumber } = duplicatePdfPageState(
    baseState,
    1,
    '문서.pdf',
    true,
    2
  );
  assert.equal(duplicatedPageNumber, 2);
  assert.equal(dupState.totalPages, 4);
  assert.equal(dupState.pageRotations[2], 90, '복제된 2쪽은 원본 1쪽의 90도 회전을 가져야 합니다');
  assert.equal(dupState.pageRotations[3], 180, '기존 2쪽은 3쪽으로 밀리며 180도 회전을 유지해야 합니다');
  assert.equal(dupState.pageImages[0].pageIndex, 3, '기존 2쪽의 사진도 3쪽으로 함께 밀려야 합니다');
  assert.deepEqual(dupState.bookmarkedPages, [3]);
  assert.equal(dupState.pdfOutline[0].pageNumber, 3);

  // B. 동일 페이지 중복 인덱스에 대한 회전 누적 (#1919)
  const rotatedState = rotatePdfPagesState(baseState, [1, 1, 2], 90);
  assert.equal(rotatedState.pageRotations[1], 270, '기존 90도 + 90도*2 = 270도로 누적되어야 합니다');
  assert.equal(rotatedState.pageRotations[2], 270, '기존 180도 + 90도 = 270도가 되어야 합니다');

  // C. PDF 병합 시 파일별 상위 북마크 자동 생성 및 하위 목차 계층(level+1) 보존
  const incomingNote = {
    id: 'inc_note',
    title: '부록보고서.pdf',
    pdfOutline: [{ id: 'sub_1', title: '부록 세부 목차', pageNumber: 1, level: 0 }],
    bookmarkedPages: [1],
  };
  const { nextState: mergedState } = mergePdfPagesState(
    baseState,
    [{ id: 'inc_p1', pageNumber: 1, title: '부록 1쪽', content: '부록 내용' }],
    incomingNote,
    'after_current',
    1
  );
  assert.equal(mergedState.totalPages, 4);
  assert.ok(
    mergedState.pdfOutline.some((o) => o.title.includes('부록보고서') && o.pageNumber === 2 && o.level === 0),
    '병합된 파일의 상위 목차 북마크가 삽입 위치(P.2)에 생성되어야 합니다'
  );
  assert.ok(
    mergedState.pdfOutline.some((o) => o.title === '부록 세부 목차' && o.pageNumber === 2 && o.level === 1),
    '병합된 파일의 기존 목차가 하위 레벨(level=1)로 계층 보존되어야 합니다'
  );

  // D. ISO 32000-2 페이지 라벨링 (서문 i, ii, iii / 본문 1, 2, 3 / 부록 A-1, A-2)
  let labelRanges = renumberPdfPageLabels([], 8, 1, 3, 'lower-roman', '', 1);
  // 1~3쪽만 로마자로 바꾸면 4쪽부터는 기존 물리 번호('4', '5'...)가 보존됨 (pdfcraft labels.rs 규칙)
  assert.equal(formatPdfPageLabel(4, labelRanges), '4');
  // 4~8쪽을 본문 1부터 시작하도록 설정한 뒤, 7~8쪽을 부록 A-1, A-2로 설정
  labelRanges = renumberPdfPageLabels(labelRanges, 8, 4, 8, 'decimal', '', 1);
  labelRanges = renumberPdfPageLabels(labelRanges, 8, 7, 8, 'decimal', 'A-', 1);

  const formatted = Array.from({ length: 8 }, (_, idx) =>
    formatPdfPageLabel(idx + 1, labelRanges)
  );
  assert.deepEqual(formatted, ['i', 'ii', 'iii', '1', '2', '3', 'A-1', 'A-2']);
});

test('5. [pdfcraft compare/word_count/reading/text] Patience+Myers 비교 · 먹칠 제외 단어 통계 · 2단 읽기 순서 · 읽기 색상 · 줄바꿈 검색', () => {
  // A. Patience + Myers 순서 보존 비교 (중복 줄 및 교체 구간 감지)
  const pagesA = [
    {
      id: 'a1',
      pageNumber: 1,
      title: '1장 개요',
      content: '공통 머리말\n기존 문장 A\n공통 맺음말',
    },
  ];
  const pagesB = [
    {
      id: 'b1',
      pageNumber: 1,
      title: '1장 개요',
      content: '공통 머리말\n수정된 문장 B\n공통 맺음말\n공통 머리말',
    },
  ];
  const diff = diffPdfDocuments(pagesA, pagesB);
  assert.equal(diff.length, 1);
  assert.equal(diff[0].status, 'modified');
  assert.equal(diff[0].replacedCount, 1, '기존 문장 A -> 수정된 문장 B가 교체(replaced) 구간으로 그룹화되어야 합니다');
  assert.equal(diff[0].addedCount, 2, '수정된 문장 B와 마지막 중복 줄(공통 머리말)이 모두 감지되어야 합니다');

  // B. 먹칠 제외 단어/글자 수 및 빈 페이지 통계
  const stats = computeDocumentWordStats({
    pdfPages: [
      {
        id: 's1',
        pageNumber: 1,
        title: '보고서',
        content: '공개데이터 비밀토큰999',
        textItems: [
          { text: '공개데이터', nx: 0.1, ny: 0.2, nw: 0.15, nh: 0.03 },
          { text: '비밀토큰999', nx: 0.4, ny: 0.2, nw: 0.15, nh: 0.03 },
        ],
      },
      {
        id: 's2',
        pageNumber: 2,
        title: '',
        content: '',
      },
    ],
    currentPage: 1,
    totalPages: 2,
    strokes: [],
    textBoxes: [],
    stamps: [],
    redactions: [
      {
        id: 'r_stat_1',
        pageIndex: 1,
        x: 280,
        y: 190,
        width: 140,
        height: 45,
        nx: 0.38,
        ny: 0.18,
        nw: 0.2,
        nh: 0.05,
      },
    ],
    comments: [],
  });
  assert.equal(stats.pagesWithoutText, 1, '텍스트 없는 페이지(2쪽)가 집계되어야 합니다');
  assert.equal(stats.totalWords, 2, '먹칠된 단어(비밀토큰999)는 단어 수 통계에서 제외되어야 합니다 (보고서 + 공개데이터 = 2단어)');

  // C. 2단 논문 읽기 순서 정렬 및 음절 스팬 결합
  const twoColSpans = [
    // PDF 스트림에 우측 단과 좌측 단이 섞여 있고 한글 음절이 나뉘어 있는 경우
    { text: '우측단 첫줄', nx: 0.55, ny: 0.2, nw: 0.3, nh: 0.03 },
    { text: '운', nx: 0.08, ny: 0.2, nw: 0.02, nh: 0.03 },
    { text: '영', nx: 0.105, ny: 0.2, nw: 0.02, nh: 0.03 },
    { text: '체', nx: 0.13, ny: 0.2, nw: 0.02, nh: 0.03 },
    { text: '제', nx: 0.155, ny: 0.2, nw: 0.02, nh: 0.03 },
    { text: '우측단 둘째줄', nx: 0.55, ny: 0.3, nw: 0.3, nh: 0.03 },
    { text: '좌측단 둘째줄', nx: 0.08, ny: 0.3, nw: 0.3, nh: 0.03 },
  ];
  const readingOrderText = assembleReadingOrderTextFromSpans(twoColSpans);
  assert.equal(
    readingOrderText,
    '운영체제\n좌측단 둘째줄\n우측단 첫줄\n우측단 둘째줄',
    '좌측 단 전체를 위에서 아래로 읽은 뒤 우측 단을 읽고, 인접한 한글 음절 스팬은 공백 없이 결합해야 합니다'
  );

  // D. ReadingColors 파싱 및 검증 (pdfcraft reading.rs)
  const yellowOnBlack = parsePdfReadingColors({ mode: 'yellow-on-black' });
  assert.equal(yellowOnBlack.textHex, '#ffff00');
  assert.equal(yellowOnBlack.backgroundHex, '#000000');
  assert.throws(() => parsePdfReadingColors({ mode: 'custom', textHex: 'bad', backgroundHex: '#000000' }));

  // E. 줄바꿈 하이픈(-\n) 단어 검색 및 fold_case (İ/ı -> i)
  assert.equal(normalizeKoreanText('İSTANBUL'), 'istanbul');
  assert.equal(
    tokenMatchesText('분산 시스템에서 교착-\n상태가 발생할 조건', '교착상태').matched,
    true,
    '줄바꿈 하이픈으로 나뉜 단어도 검색어와 일치해야 합니다'
  );
});
