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
  SUPPORTED_OCR_LANGUAGES,
  normalizeOcrLanguage,
  sanitizeKoreanEnglishOcrText,
  cleanScannedImagePixels,
  computeWordCoverageByExistingText,
  computeOcrRenderScale,
  buildPdfOcrInvisibleTextStream,
  recognizePdfPageKoreanEnglish,
  runPdfDocumentOcrJob,
  recognizeImageRegionKoreanEnglish,
} = require('../src/utils/pdfOcrEngine.ts');
const { buildUnifiedSearchMatches } = require('../src/utils/unifiedSearch.ts');

test('1. 한국어·영어(ko, en, ko+en) 언어 제한 검증 및 한/영 문맥 오인식(관|리 -> 관리, 2O26 -> 2026) 후처리', () => {
  assert.deepEqual(
    SUPPORTED_OCR_LANGUAGES.map((l) => l.code),
    ['ko+en', 'ko', 'en'],
    '지원 언어는 한국어+영어(ko+en), 한국어(ko), 영어(en) 3가지로 국한되어야 합니다'
  );
  assert.equal(normalizeOcrLanguage('kor+eng'), 'ko+en');
  assert.equal(normalizeOcrLanguage('ko'), 'ko');
  assert.equal(normalizeOcrLanguage('en'), 'en');
  assert.throws(
    () => normalizeOcrLanguage('ja'),
    /한국어\(ko\), 영어\(en\), 한국어\+영어\(ko\+en\)만 지원/,
    '한국어·영어 외의 언어 코드는 거부해야 합니다'
  );

  // 한/영 혼용('ko+en'): 한글 사이 세로선/l -> 'ㅣ', 숫자 사이 O -> '0' 보정, 타 언어(한자/일본어 가나 등) 제거
  const noisyMixed = '운영체제 관|리 및 데l터베이스 (Operating System) 2O26년 €250 テスト 漢字';
  const cleanedMixed = sanitizeKoreanEnglishOcrText(noisyMixed, 'ko+en');
  assert.equal(cleanedMixed, '운영체제 관리 및 데이터베이스 (Operating System) 2026년 €250');

  // 한국어 전용('ko'): 영문 알파벳을 제외하고 한글·숫자·문장부호만 유지
  const cleanedKoOnly = sanitizeKoreanEnglishOcrText('운영체제 Kernel 2026 핵심정리', 'ko');
  assert.equal(cleanedKoOnly, '운영체제 2026 핵심정리');

  // 영어 전용('en'): 한글을 제외하고 영문·숫자·문장부호만 유지
  const cleanedEnOnly = sanitizeKoreanEnglishOcrText('운영체제 Kernel Architecture 2O26', 'en');
  assert.equal(cleanedEnOnly, 'Kernel Architecture 2026');
});

test('2. [pdfcraft camera_clean.rs] 카메라·스캔 문서 그림자 조명 균일화 · 흑백 이진화 · 고립 점 노이즈(speck) 제거', () => {
  const w = 32;
  const h = 32;
  const rgba = new Uint8Array(w * h * 4);

  // 배경에 그림자 기울기(좌상단 밝음 230 -> 우하단 어두운 그림자 145) 부여
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const shade = Math.round(230 - ((x + y) / (w + h)) * 85);
      const idx = (y * w + x) * 4;
      rgba[idx] = shade;
      rgba[idx + 1] = shade;
      rgba[idx + 2] = shade;
      rgba[idx + 3] = 255;
    }
  }

  // (10..14, 12) 위치에 실제 글자 획(어두운 연속 픽셀 5개) 배치
  for (let x = 10; x <= 14; x++) {
    const idx = (12 * w + x) * 4;
    rgba[idx] = 20;
    rgba[idx + 1] = 20;
    rgba[idx + 2] = 20;
  }

  // (25, 25) 위치에 고립된 1픽셀 점 노이즈(speck) 배치
  const speckIdx = (25 * w + 25) * 4;
  rgba[speckIdx] = 30;
  rgba[speckIdx + 1] = 30;
  rgba[speckIdx + 2] = 30;

  const bwCleaned = cleanScannedImagePixels(rgba, w, h, 75, 'bw');
  assert.ok(bwCleaned);
  assert.equal(bwCleaned.length, w * h * 3);

  // 우하단 그림자 영역(30, 30)의 종이 배경이 흰색(255)으로 평탄화되었는지 확인
  const paperCornerIdx = (30 * w + 30) * 3;
  assert.equal(bwCleaned[paperCornerIdx], 255, '그림자 진 종이 배경이 흰색(255)으로 균일화되어야 합니다');

  // 글자 획(12, 12)은 검은색(0)으로 선명하게 유지되어야 함
  const strokeCenterIdx = (12 * w + 12) * 3;
  assert.equal(bwCleaned[strokeCenterIdx], 0, '연속된 글자 잉크 획은 검은색(0)으로 보존되어야 합니다');

  // 고립된 1픽셀 노이즈(25, 25)는 despeckle에 의해 흰색(255)으로 제거되어야 함
  const cleanedSpeckIdx = (25 * w + 25) * 3;
  assert.equal(bwCleaned[cleanedSpeckIdx], 255, '고립된 1픽셀 점 노이즈는 제거되어야 합니다');
});

test('3. [pdfcraft engine/ocr.rs #1028] 기존 텍스트 페이지 건너뛰기 vs 혼합 페이지 그림 속 한/영 단어만 중복 없이 병합', async () => {
  const mixedPage = {
    id: 'p_mixed',
    pageNumber: 1,
    title: '프로세스 동기화',
    subtitle: '',
    content: '운영체제 커널 동기화',
    textItems: [
      { text: '운영체제', nx: 0.1, ny: 0.1, nw: 0.15, nh: 0.03 },
      { text: '커널', nx: 0.27, ny: 0.1, nw: 0.1, nh: 0.03 },
    ],
  };

  // 1) skipTextPages: true (기본값)일 때는 이미 텍스트가 있는 페이지를 건너뜀
  const skippedRes = await recognizePdfPageKoreanEnglish({
    page: mixedPage,
    pageNumber: 1,
    settings: { language: 'ko+en', skipTextPages: true },
  });
  assert.equal(skippedRes.skippedReason, 'the page already contains text');
  assert.equal(skippedRes.words.length, 0);

  // 2) skipTextPages: false (#1028)일 때는 기존 텍스트('운영체제' 72,102..180,132)와 50% 이상 겹치는 단어는 제외하고,
  // 하단 그림(다이어그램) 영역에서 새로 인식된 한국어·영어 단어만 추가
  const mixedRes = await recognizePdfPageKoreanEnglish({
    page: mixedPage,
    pageNumber: 1,
    pageWidth: 720,
    pageHeight: 1018,
    settings: { language: 'ko+en', skipTextPages: false },
    rawWordsOverride: [
      // 기존 '운영체제' 스팬(x: 72..180, y: 101.8..132.3)과 완전히 겹치는 단어 -> 중복 제외 대상
      { text: '운영체제', rect: [72, 102, 180, 132] },
      // 하단 그림 속에 새로 들어있는 한/영 단어들 -> 추가 대상
      { text: '뮤텍스', rect: [80, 420, 160, 448] },
      { text: 'Mutex', rect: [175, 420, 250, 448] },
      { text: '교착상태', rect: [265, 420, 360, 448] },
      { text: 'Deadlock', rect: [375, 420, 480, 448] },
    ],
  });

  assert.equal(mixedRes.alreadyOnPageCount, 1, '기존 본문과 50% 이상 겹치는 단어 1개는 중복 제외되어야 합니다');
  assert.equal(mixedRes.words.length, 4, '그림 속 새로운 한/영 단어 4개만 추가되어야 합니다');
  assert.ok(mixedRes.extractedText.includes('뮤텍스 Mutex 교착상태 Deadlock'));
  assert.equal(
    mixedRes.textItems.filter((s) => s.text === '운영체제').length,
    1,
    '기존 텍스트(운영체제)가 두 번 중복 등록되지 않아야 합니다'
  );
});

test('4. 스캔 PDF 다중 페이지 일괄 한/영 OCR · 통합 검색 연동 · 투명 텍스트 스트림(#3029) · 영역 캡처 OCR 검증', async () => {
  const scannedPages = [
    {
      id: 'scan_p1',
      pageNumber: 1,
      title: '스캔문서 — Page 1',
      subtitle: '',
      content: '',
      renderedImageUri: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==',
      textItems: [],
      textIndexed: true,
    },
    {
      id: 'scan_p2',
      pageNumber: 2,
      title: '스캔문서 — Page 2',
      subtitle: '',
      content: '',
      renderedImageUri: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==',
      textItems: [],
      textIndexed: true,
    },
  ];

  const progressSteps = [];
  const jobRes = await runPdfDocumentOcrJob({
    pages: scannedPages,
    pageScope: 'all',
    settings: {
      language: 'ko+en',
      dpi: 300,
      skipTextPages: false,
    },
    perPageRawWords: {
      1: [
        { text: '가상메모리', rect: [60, 140, 170, 168] },
        { text: 'Virtual', rect: [185, 140, 265, 168] },
        { text: 'Memory', rect: [275, 140, 360, 168] },
      ],
      2: [
        { text: '페이지폴트', rect: [60, 180, 175, 208] },
        { text: 'Page', rect: [190, 180, 245, 208] },
        { text: 'Fault', rect: [255, 180, 320, 208] },
      ],
    },
    onProgress: (done, total, pNum) => {
      progressSteps.push({ done, total, pNum });
      return true;
    },
  });

  assert.equal(jobRes.cancelled, false);
  assert.equal(jobRes.totalRecognizedWords, 6);
  assert.equal(jobRes.updatedPages[0].content, '가상메모리 Virtual Memory');
  assert.equal(jobRes.updatedPages[1].content, '페이지폴트 Page Fault');
  assert.ok(progressSteps.length >= 2);

  // OCR 결과가 적용된 스캔 PDF 노트가 통합 검색(한국어 + 영어)에서 정확히 페이지 번호와 함께 검색되는지 확인
  const ocrPdfNote = {
    id: 'note_scanned_ocr',
    title: '운영체제_스캔강의록.pdf',
    pdfName: '운영체제_스캔강의록.pdf',
    noteType: 'pdf',
    boardId: 'work',
    color: 'paper',
    content: jobRes.updatedPages[0].content,
    pdfPages: jobRes.updatedPages,
    images: [],
    checklist: [],
    tags: ['스캔OCR'],
    isPinned: false,
    isLocked: false,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  const koHits = buildUnifiedSearchMatches([ocrPdfNote], '페이지폴트', { boardId: 'all' });
  assert.equal(koHits.length, 1);
  assert.equal(koHits[0].pageNumber, 2, '스캔 2쪽에서 인식된 한국어 단어로 2쪽이 검색되어야 합니다');

  const enHits = buildUnifiedSearchMatches([ocrPdfNote], 'Virtual Memory', { boardId: 'all' });
  assert.equal(enHits.length, 1);
  assert.equal(enHits[0].pageNumber, 1, '스캔 1쪽에서 인식된 영어 구문으로 1쪽이 검색되어야 합니다');

  // pdfcraft #3029: 투명 텍스트 스트림이 q ... Q 그래픽 상태 격리 블록으로 감싸져 있는지 확인
  const stream = buildPdfOcrInvisibleTextStream(jobRes.pageResults[0].words);
  assert.ok(stream.startsWith('/OCR BMC\nq\nBT\n3 Tr\n'));
  assert.ok(stream.endsWith('ET\nQ\nEMC\n'));

  // 영역 지정(cropRect) 블록 캡처 한/영 OCR 검증 (좌측 영역 x: 50..200만 지정 시 '가상메모리'만 추출)
  const regionOcr = await recognizeImageRegionKoreanEnglish({
    page: jobRes.updatedPages[0],
    pageNumber: 1,
    cropRect: { x: 50, y: 120, width: 130, height: 60 },
    pageWidth: 720,
    pageHeight: 1018,
    language: 'ko+en',
  });
  assert.equal(regionOcr.extractedText, '가상메모리');

  // 해상도 스케일링(#1848) 검증
  assert.ok(computeOcrRenderScale(300, 595, 842, null) > 4.0);
  assert.ok(computeOcrRenderScale(300, 2400, 3400, 1.0) <= 1.0);
  assert.ok(
    computeWordCoverageByExistingText([10, 10, 50, 30], [[10, 10, 50, 30]]) === 1.0
  );
});
