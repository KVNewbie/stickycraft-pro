import { Platform } from 'react-native';
import { PdfPageData, PdfTextSpan } from '../types/note';
import { assembleReadingOrderTextFromSpans, ensurePdfPageRendered } from './pdfEngine';

// ============================================================================
// 1. 한국어 · 영어 전용 OCR 언어 및 설정 모델 (pdfcraft-main/crates/ocr & engine/ocr 기반)
// ============================================================================

export type OcrLanguage = 'ko+en' | 'ko' | 'en';

export interface OcrLanguageOption {
  code: OcrLanguage;
  label: string;
  tesseractLang: string;
  description: string;
}

export const SUPPORTED_OCR_LANGUAGES: readonly OcrLanguageOption[] = [
  {
    code: 'ko+en',
    label: '한국어 + 영어 (혼용 권장)',
    tesseractLang: 'kor+eng',
    description: '한글과 영문·숫자가 함께 있는 논문·보고서·강의자료 인식',
  },
  {
    code: 'ko',
    label: '한국어 전용',
    tesseractLang: 'kor',
    description: '한글 위주 문서 인식 (영문 알파벳 오인식 억제)',
  },
  {
    code: 'en',
    label: '영어 전용',
    tesseractLang: 'eng',
    description: '영문 전용 문서 및 코드·수식 레이블 인식',
  },
] as const;

export function normalizeOcrLanguage(lang?: string): OcrLanguage {
  const clean = (lang || '').trim().toLowerCase();
  if (clean === 'ko' || clean === 'kor' || clean === 'korean') return 'ko';
  if (clean === 'en' || clean === 'eng' || clean === 'english') return 'en';
  if (
    clean === 'ko+en' ||
    clean === 'en+ko' ||
    clean === 'kor+eng' ||
    clean === 'eng+kor' ||
    clean === ''
  ) {
    return 'ko+en';
  }
  throw new Error(
    `지원하지 않는 OCR 언어입니다 (${lang}). 한국어(ko), 영어(en), 한국어+영어(ko+en)만 지원합니다.`
  );
}

export type OcrPageScope = 'all' | 'current' | 'range';
export type CameraScanLook = 'original' | 'colour' | 'greyscale' | 'bw';

export interface OcrSettings {
  /** 인식 언어 (한국어+영어, 한국어 전용, 영어 전용에 국한) */
  language: OcrLanguage;
  /** 렌더링 해상도 (72 | 150 | 300 | 600 dpi, 기본 300) */
  dpi: number;
  /**
   * 이미 텍스트가 있는 페이지 건너뛰기 여부 (기본 true).
   * false일 경우(#1028) 텍스트가 있는 페이지 내 그림 속 글자도 인식하되 기존 텍스트와 중복되는 단어는 제외합니다.
   */
  skipTextPages: boolean;
  /** 카메라/스캔 이미지 조명 균일화 및 대비 강화 전처리 적용 여부 */
  enhanceScan?: boolean;
  /** 스캔 보정 모드 (기본 'bw' 또는 'greyscale') */
  enhanceLook?: CameraScanLook;
  /** 스캔 보정 강도 (0 ~ 100, 기본 65) */
  enhanceLevel?: number;
}

export const DEFAULT_OCR_SETTINGS: OcrSettings = {
  language: 'ko+en',
  dpi: 300,
  skipTextPages: true,
  enhanceScan: true,
  enhanceLook: 'greyscale',
  enhanceLevel: 65,
};

/**
 * pdfcraft-main/crates/engine/src/ocr.rs:
 * 기존 페이지 텍스트 박스에 의해 50% 이상 가려진 단어는 이미 존재하는 텍스트로 판정해 중복 추가하지 않습니다.
 */
export const OCR_ALREADY_ON_PAGE_FRACTION = 0.5;

/**
 * pdfcraft-main/crates/engine/src/ocr.rs:
 * A4 긴 변(842pt) 기준 시트 크기 상한 (#1848)
 */
export const OCR_A4_SHEET_POINTS = 842.0;

/**
 * pdfcraft-main/crates/ocr/src/lib.rs:
 * 인식된 영문/기호 알파벳 테이블 (€ 유로화 기호 보존 포함)
 */
export const OCR_LATIN_ALPHABET =
  ' 0123456789!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~€ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

export interface OcrWordBox {
  text: string;
  /** 이미지 픽셀 또는 페이지 좌표 [left, top, right, bottom] */
  rect: [number, number, number, number];
  confidence?: number;
}

export interface OcrLineResult {
  words: OcrWordBox[];
  text: string;
}

export interface PlacedOcrWord {
  text: string;
  origin: [number, number];
  across: [number, number];
  up: [number, number];
  normSpan: PdfTextSpan;
}

export interface OcrPageResult {
  /** 1-based 페이지 번호 */
  pageNumber: number;
  words: PlacedOcrWord[];
  /** 기존 텍스트와 겹쳐 제외된 단어 수 */
  alreadyOnPageCount: number;
  /** 건너뛴 사유 (예: 이미 텍스트가 있음, 이미지 없음 등) */
  skippedReason?: string;
  /** OCR 인식기 오류 사유 (인식기 로드 실패 등) */
  errorReason?: string;
  /** OCR 인식기를 사용할 수 없는 상태인지 여부 */
  engineUnavailable?: boolean;
  /** 읽기 순서로 조합된 최종 페이지 텍스트 */
  extractedText: string;
  /** 2D 발췌·검색용 정규화 스팬 목록 */
  textItems: PdfTextSpan[];
}

// ============================================================================
// 2. 카메라·스캔 문서 조명 균일화 및 노이즈 제거 (pdfcraft-main/crates/engine/src/camera_clean.rs)
// ============================================================================

export const MAX_CLEAN_LEVEL = 100;

interface BackgroundGrid {
  cols: number;
  rows: number;
  block: number;
  cells: Array<[number, number, number]>;
}

function getGridCell(
  cells: Array<[number, number, number]>,
  cols: number,
  rows: number,
  cx: number,
  cy: number
): [number, number, number] {
  const x = Math.max(0, Math.min(cols - 1, cx));
  const y = Math.max(0, Math.min(rows - 1, cy));
  return cells[y * cols + x] || [1, 1, 1];
}

function sampleBackgroundAt(bg: BackgroundGrid, x: number, y: number): [number, number, number] {
  const fx = (x + 0.5) / bg.block - 0.5;
  const fy = (y + 0.5) / bg.block - 0.5;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const ax = fx - x0;
  const ay = fy - y0;
  const a = getGridCell(bg.cells, bg.cols, bg.rows, x0, y0);
  const b = getGridCell(bg.cells, bg.cols, bg.rows, x0 + 1, y0);
  const c = getGridCell(bg.cells, bg.cols, bg.rows, x0, y0 + 1);
  const d = getGridCell(bg.cells, bg.cols, bg.rows, x0 + 1, y0 + 1);

  const out: [number, number, number] = [1, 1, 1];
  for (let i = 0; i < 3; i++) {
    const top = a[i] * (1 - ax) + b[i] * ax;
    const bottom = c[i] * (1 - ax) + d[i] * ax;
    out[i] = top * (1 - ay) + bottom * ay;
  }
  return out;
}

/**
 * 블록별 90번째 백분위수(종이 밝기)를 구하고, 잉크/도장으로 어두운 블록은 주변 5x5 블록의 75번째 백분위수로 보정한 뒤
 * 3x3 평균 필터 2회로 부드러운 조명 맵을 생성합니다 (pdfcraft camera_clean.rs `background`).
 */
function estimatePaperBackground(rgb: Uint8Array, w: number, h: number): BackgroundGrid {
  const block = Math.max(8, Math.min(128, Math.floor(Math.min(w, h) / 16) || 8));
  const cols = Math.ceil(w / block);
  const rows = Math.ceil(h / block);
  let cells: Array<[number, number, number]> = [];
  const hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];

  for (let by = 0; by < rows; by++) {
    for (let bx = 0; bx < cols; bx++) {
      hist[0].fill(0);
      hist[1].fill(0);
      hist[2].fill(0);
      let n = 0;
      const yEnd = Math.min(h, (by + 1) * block);
      const xEnd = Math.min(w, (bx + 1) * block);
      for (let y = by * block; y < yEnd; y++) {
        for (let x = bx * block; x < xEnd; x++) {
          const idx = (y * w + x) * 3;
          hist[0][rgb[idx]]++;
          hist[1][rgb[idx + 1]]++;
          hist[2][rgb[idx + 2]]++;
          n++;
        }
      }
      const want = Math.floor(n * 0.9);
      const cell: [number, number, number] = [1, 1, 1];
      for (let c = 0; c < 3; c++) {
        let seen = 0;
        let foundVal = 255;
        for (let v = 0; v < 256; v++) {
          seen += hist[c][v];
          if (seen > want) {
            foundVal = v;
            break;
          }
        }
        cell[c] = foundVal / 255.0;
      }
      cells.push(cell);
    }
  }

  // 5x5 주변 블록의 75번째 백분위수(인덱스 18)로 어두운 잉크 블록 보정
  const lifted: Array<[number, number, number]> = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const own = getGridCell(cells, cols, rows, x, y);
      const nextCell: [number, number, number] = [1, 1, 1];
      for (let c = 0; c < 3; c++) {
        const around: number[] = [];
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            around.push(getGridCell(cells, cols, rows, x + dx, y + dy)[c]);
          }
        }
        around.sort((a, b) => a - b);
        const paper = around[18] ?? 1.0;
        nextCell[c] = Math.max(own[c], paper);
      }
      lifted.push(nextCell);
    }
  }
  cells = lifted;

  // 3x3 스무딩 2회
  for (let pass = 0; pass < 2; pass++) {
    const next: Array<[number, number, number]> = [];
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const sum: [number, number, number] = [0, 0, 0];
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const v = getGridCell(cells, cols, rows, x + dx, y + dy);
            sum[0] += v[0] / 9.0;
            sum[1] += v[1] / 9.0;
            sum[2] += v[2] / 9.0;
          }
        }
        next.push(sum);
      }
    }
    cells = next;
  }

  return { cols, rows, block, cells };
}

/**
 * 주변 8방향 중 어두운 이웃이 1개 이하인 고립된 점 노이즈(speck)를 흰색(255)으로 제거합니다.
 */
export function despeckleRgbPixels(rgb: Uint8Array, w: number, h: number): void {
  const dark = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const idx = i * 3;
    const lum = Math.floor((rgb[idx] * 299 + rgb[idx + 1] * 587 + rgb[idx + 2] * 114) / 1000);
    dark[i] = lum < 128 ? 1 : 0;
  }
  const isDark = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < w && y < h && dark[y * w + x] === 1;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!isDark(x, y)) continue;
      let neighbours = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if ((dx !== 0 || dy !== 0) && isDark(x + dx, y + dy)) {
            neighbours++;
          }
        }
      }
      if (neighbours <= 1) {
        const idx = (y * w + x) * 3;
        rgb[idx] = 255;
        rgb[idx + 1] = 255;
        rgb[idx + 2] = 255;
      }
    }
  }
}

/**
 * 스캔·카메라 이미지(RGB8 또는 RGBA8)의 배경 조명을 균일화하고 글자 대비를 높입니다.
 */
export function cleanScannedImagePixels(
  pixels: Uint8Array,
  width: number,
  height: number,
  level = 65,
  look: CameraScanLook = 'colour'
): Uint8Array | null {
  const w = Math.floor(width);
  const h = Math.floor(height);
  if (w <= 0 || h <= 0) return null;
  const isRgba = pixels.length === w * h * 4;
  const isRgb = pixels.length === w * h * 3;
  if (!isRgba && !isRgb) return null;

  const rgb = new Uint8Array(w * h * 3);
  if (isRgba) {
    for (let i = 0; i < w * h; i++) {
      rgb[i * 3] = pixels[i * 4];
      rgb[i * 3 + 1] = pixels[i * 4 + 1];
      rgb[i * 3 + 2] = pixels[i * 4 + 2];
    }
  } else {
    rgb.set(pixels);
  }

  if (look === 'original' || level <= 0) {
    return rgb;
  }

  const clampedLevel = Math.min(MAX_CLEAN_LEVEL, Math.max(0, level));
  const effLevel = look === 'bw' ? 50 : clampedLevel;
  const k = effLevel / MAX_CLEAN_LEVEL;
  const bg = estimatePaperBackground(rgb, w, h);
  let brightBgCells = 0;
  for (let i = 0; i < bg.cells.length; i++) {
    const c = bg.cells[i];
    if (Math.min(c[0], c[1], c[2]) >= 0.88) brightBgCells++;
  }
  // 그림자가 없는 디지털 생성/백색 용지는 과도한 블랙 클리핑과 점 제거를 완화해 영문·숫자 얇은 획(OCTOPUS731 등)을 보존
  const isCleanUniformWhitePaper =
    bg.cells.length > 0 && brightBgCells / bg.cells.length >= 0.9;
  const flatten = Math.min(1.0, 2.0 * k);
  const white = isCleanUniformWhitePaper ? 1.0 - 0.05 * k : 1.0 - 0.12 * k;
  const black = isCleanUniformWhitePaper ? 0.08 * k : 0.3 * k;

  const cleaned = new Uint8Array(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    const x = i % w;
    const y = Math.floor(i / w);
    const bgAt = sampleBackgroundAt(bg, x, y);
    for (let c = 0; c < 3; c++) {
      const v = rgb[i * 3 + c] / 255.0;
      const b = Math.max(0.05, bgAt[c]);
      const even = Math.min(1.0, v / b);
      const flat = v + (even - v) * flatten;
      const stretched = Math.max(0.0, Math.min(1.0, (flat - black) / Math.max(0.05, white - black)));
      cleaned[i * 3 + c] = Math.round(stretched * 255.0);
    }
  }

  if (!isCleanUniformWhitePaper && effLevel >= 60 && look === 'colour') {
    despeckleRgbPixels(cleaned, w, h);
  }

  if (look === 'greyscale') {
    if (!isCleanUniformWhitePaper && effLevel >= 60) {
      despeckleRgbPixels(cleaned, w, h);
    }
    for (let i = 0; i < w * h; i++) {
      const idx = i * 3;
      const lum = Math.floor(
        (cleaned[idx] * 299 + cleaned[idx + 1] * 587 + cleaned[idx + 2] * 114) / 1000
      );
      cleaned[idx] = lum;
      cleaned[idx + 1] = lum;
      cleaned[idx + 2] = lum;
    }
    return cleaned;
  }

  if (look === 'bw') {
    const threshold = 0.45 + (0.4 * clampedLevel) / MAX_CLEAN_LEVEL;
    for (let i = 0; i < w * h; i++) {
      const idx = i * 3;
      const lum = (cleaned[idx] * 299 + cleaned[idx + 1] * 587 + cleaned[idx + 2] * 114) / 1000;
      const bwVal = lum / 255.0 < threshold ? 0 : 255;
      cleaned[idx] = bwVal;
      cleaned[idx + 1] = bwVal;
      cleaned[idx + 2] = bwVal;
    }
    despeckleRgbPixels(cleaned, w, h);
    return cleaned;
  }

  return cleaned;
}

// ============================================================================
// 3. 한국어 · 영어 전용 텍스트 정제 및 문맥 후처리
// ============================================================================

const HANGUL_CHAR_REGEX = /[\uAC00-\uD7A3\u3131-\u318E\u1100-\u11FF]/;
const LATIN_CHAR_REGEX = /[A-Za-z]/;

/**
 * 선택된 OCR 언어('ko+en' | 'ko' | 'en')에 맞춰 허용된 한국어·영어·숫자·문장부호만 남기고
 * 타 언어 노이즈 및 깨진 제어문자를 정제하며, 흔한 한/영 혼동 자모를 문맥 기반으로 보정합니다.
 */
export function sanitizeKoreanEnglishOcrText(
  rawText: string,
  language: OcrLanguage = 'ko+en'
): string {
  const validLang = normalizeOcrLanguage(language);
  if (!rawText) return '';

  let text = rawText.normalize('NFC').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

  // 1) 문맥 기반 한/영 및 숫자 오인식 보정
  if (validLang === 'ko' || validLang === 'ko+en') {
    // 초성 자음(ㄱ~ㅎ) 뒤에 붙은 '|', 'l', 'I'는 모음 'ㅣ'와 결합된 완성형 음절(기, 니, 디, 리, 미, 비, 시, 이...)로 복원
    const JMO_TO_SYLLABLE_I: Record<string, string> = {
      ㄱ: '기',
      ㄲ: '끼',
      ㄴ: '니',
      ㄷ: '디',
      ㄸ: '띠',
      ㄹ: '리',
      ㅁ: '미',
      ㅂ: '비',
      ㅃ: '삐',
      ㅅ: '시',
      ㅆ: '씨',
      ㅇ: '이',
      ㅈ: '지',
      ㅉ: '찌',
      ㅊ: '치',
      ㅋ: '키',
      ㅌ: '티',
      ㅍ: '피',
      ㅎ: '히',
    };
    text = text.replace(/([\u3131-\u314E])[|lI]/g, (_, jamo: string) => JMO_TO_SYLLABLE_I[jamo] || `${jamo}ㅣ`);
    // 완성형 한글 음절 사이에 낀 세로 구분선 노이즈('|') 제거 (예: '관|리' -> '관리')
    text = text.replace(/([\uAC00-\uD7A3])\|([\uAC00-\uD7A3])/g, '$1$2');
    // 완성형 한글 음절 사이에 오인식된 영문 'l' 또는 'I'는 한글 음절 '이'로 복원 (예: '데l터베이스' -> '데이터베이스')
    text = text.replace(/([\uAC00-\uD7A3])[lI]([\uAC00-\uD7A3])/g, '$1이$2');
  }

  // 숫자 사이에 낀 영문 대문자 O -> 숫자 0 (예: 2O26 -> 2026, 010-1234-567O -> 010-1234-5670)
  text = text.replace(/(\d)O(\d)/g, '$10$2').replace(/(\d)O\b/g, '$10');

  // 2) 언어별 허용 문자셋 필터링 (한국어·영어·숫자·표준 기호에 엄격히 국한)
  let filtered = '';
  for (const ch of text) {
    if (ch === '\n' || ch === '\t' || ch === ' ') {
      filtered += ch;
      continue;
    }
    const isHangul = HANGUL_CHAR_REGEX.test(ch);
    const isLatin = LATIN_CHAR_REGEX.test(ch);
    const isDigitOrPunct =
      /[0-9!"#$%&'()*+,-./:;<=>?@[\\\]^_`{|}~€₩%°·…“”‘’•]/.test(ch);

    if (validLang === 'ko') {
      if (isHangul || isDigitOrPunct) filtered += ch;
    } else if (validLang === 'en') {
      if (isLatin || isDigitOrPunct) filtered += ch;
    } else {
      // 'ko+en'
      if (isHangul || isLatin || isDigitOrPunct) filtered += ch;
    }
  }

  // 연속 공백 정리
  return filtered
    .split('\n')
    .map((line) => line.replace(/[ \t]{2,}/g, ' ').trim())
    .join('\n')
    .trim();
}

// ============================================================================
// 4. 기존 텍스트와의 중복 판별 (ALREADY_ON_PAGE = 0.5) 및 해상도 스케일링 (pdfcraft engine/ocr.rs)
// ============================================================================

/**
 * 인식된 단어 박스 wordRect([x0, y0, x1, y1])가 페이지의 기존 텍스트 박스들에 의해
 * 얼마나 덮여 있는지(0.0 ~ 1.0)를 계산합니다 (pdfcraft-main/crates/engine/src/ocr.rs `covered`).
 */
export function computeWordCoverageByExistingText(
  wordRect: [number, number, number, number],
  existingRects: Array<[number, number, number, number]>
): number {
  const area = (r: [number, number, number, number]) =>
    Math.max(0, r[2] - r[0]) * Math.max(0, r[3] - r[1]);
  const total = area(wordRect);
  if (!Number.isFinite(total) || total <= 0) return 0;

  let inside = 0;
  for (const g of existingRects) {
    const interArea = area([
      Math.max(wordRect[0], g[0]),
      Math.max(wordRect[1], g[1]),
      Math.min(wordRect[2], g[2]),
      Math.min(wordRect[3], g[3]),
    ]);
    if (Number.isFinite(interArea)) {
      inside += interArea;
    }
  }
  return Math.min(1.0, inside / total);
}

/**
 * pdfcraft-main/crates/engine/src/ocr.rs `scale` (#1848):
 * 스캔 페이지의 렌더링 배율(px/pt)을 계산합니다.
 */
export function computeOcrRenderScale(
  dpi: number,
  pageWidthPt: number,
  pageHeightPt: number,
  nativeImageScale?: number | null
): number {
  const wanted = Math.max(72, Math.min(600, dpi || 300)) / 72.0;
  if (typeof nativeImageScale !== 'number' || !Number.isFinite(nativeImageScale) || nativeImageScale <= 0) {
    return wanted;
  }
  const maxSide = Math.max(pageWidthPt, pageHeightPt, 1e-3);
  const fit = Math.min(1.0, OCR_A4_SHEET_POINTS / maxSide);
  return Math.max(fit, Math.min(wanted * fit, nativeImageScale));
}

// ============================================================================
// 5. PDF 투명 텍스트 레이어 (3 Tr) 생성 (pdfcraft-main/crates/ocr/src/lib.rs #3029)
// ============================================================================

const BOX_EM = 0.93;
const DESCENT = 0.21;
const CAP_HEIGHT = 0.718;
const X_HEIGHT = 0.523;

export function computeOcrInkExtent(text: string): [number, number] {
  if (!/[A-Za-z0-9\uAC00-\uD7A3\u3131-\u318E]/.test(text)) {
    return [BOX_EM - DESCENT, -DESCENT];
  }
  const tall =
    /[A-Z0-9bdfhijklt!?/\\()[\]{}|'"#$%&@\uAC00-\uD7A3\u3131-\u318E]/.test(text);
  const low = /[gjpqy()[\]{}|_]/.test(text);
  return [tall ? CAP_HEIGHT : X_HEIGHT, low ? -DESCENT : 0.0];
}

function formatPdfNum(v: number): string {
  const clean = Math.abs(v) < 1e-9 ? 0 : v;
  const s = clean.toFixed(4).replace(/\.?0+$/, '');
  return s === '-0' ? '0' : s;
}

/**
 * pdfcraft-main/crates/ocr/src/lib.rs `text_layer` (#3029):
 * 인식된 단어들을 `/OCR BMC q BT 3 Tr ... ET Q EMC` 투명 텍스트 스트림으로 변환합니다.
 * `q ... Q`로 그래픽 상태를 감싸 이후 추가되는 머리글·바닥글·주석이 투명해지지 않도록 보호합니다.
 */
export function buildPdfOcrInvisibleTextStream(words: PlacedOcrWord[]): string {
  const lines: string[] = ['/OCR BMC', 'q', 'BT', '3 Tr', '/PCHelv 1 Tf'];
  for (const w of words) {
    const cleanText = w.text.trim();
    if (!cleanText) continue;
    const estGlyphWidth = Math.max(0.5, cleanText.length * 0.55);
    const height = Math.hypot(w.up[0], w.up[1]);
    if (estGlyphWidth <= 0 || height <= 0) continue;

    const [top, bottom] = computeOcrInkExtent(cleanText);
    const spanH = Math.max(0.1, top - bottom);
    const em = [w.up[0] / spanH, w.up[1] / spanH];
    const ax = [w.across[0] / estGlyphWidth, w.across[1] / estGlyphWidth];
    const o = [w.origin[0] - em[0] * bottom, w.origin[1] - em[1] * bottom];
    const m = [ax[0], ax[1], em[0], em[1], o[0], o[1]].map(formatPdfNum).join(' ');
    const escaped = cleanText.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
    lines.push(`${m} Tm (${escaped}) Tj`);
  }
  lines.push('ET', 'Q', 'EMC');
  return lines.join('\n') + '\n';
}

// ============================================================================
// 6. 플러그형 한국어·영어 OCR 인식기 (Tesseract.js kor+eng / 커스텀 프로바이더 / 캔버스 폴백)
// ============================================================================

export type OcrRecognizerFn = (params: {
  imageUri?: string;
  pixels?: Uint8Array;
  width: number;
  height: number;
  language: OcrLanguage;
  pageData?: Partial<PdfPageData>;
}) => Promise<OcrLineResult[]>;

let customOcrRecognizer: OcrRecognizerFn | null = null;

/**
 * 테스트 또는 외부 네이티브/웹 OCR 엔진을 연결할 수 있는 레지스트리 훅
 */
export function registerCustomOcrRecognizer(fn: OcrRecognizerFn | null): void {
  customOcrRecognizer = fn;
}

export interface OcrPlatformSupportStatus {
  supported: boolean;
  mode: 'custom' | 'web-tesseract' | 'unavailable';
  platformLabel: string;
  summary: string;
  detail: string;
}

/**
 * 현재 실행 플랫폼(Web Tesseract.js / 커스텀 OCR / 네이티브 미지원)의 OCR 지원 여부를 반환합니다.
 */
export function getOcrPlatformSupportStatus(): OcrPlatformSupportStatus {
  const disabledByFlag =
    typeof window !== 'undefined' && Boolean((window as any).__STICKYCRAFT_DISABLE_OCR_ENGINE__);
  if (disabledByFlag) {
    return {
      supported: false,
      mode: 'unavailable',
      platformLabel: Platform.OS === 'web' ? 'Web (비활성)' : String(Platform.OS),
      summary: 'OCR 엔진이 비활성화되어 있습니다.',
      detail: '현재 환경 설정에서 이미지 OCR 인식기가 비활성화되어 있어 실행할 수 없습니다.',
    };
  }
  if (customOcrRecognizer) {
    return {
      supported: true,
      mode: 'custom',
      platformLabel: Platform.OS === 'web' ? 'Web 커스텀 OCR' : `${Platform.OS} 커스텀 OCR`,
      summary: 'OCR 인식 가능 (커스텀 엔진 연결됨)',
      detail: '한국어(ko)·영어(en) 커스텀 OCR 엔진으로 스캔/이미지 페이지를 인식할 수 있습니다.',
    };
  }
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const hasOrigin = Boolean((window as any).Tesseract) || Boolean(window.location?.origin && window.location.origin !== 'null');
    if (hasOrigin) {
      return {
        supported: true,
        mode: 'web-tesseract',
        platformLabel: 'Web (Tesseract.js kor+eng)',
        summary: '웹 내장 OCR 지원 (한국어·영어)',
        detail: '브라우저 내 Tesseract.js(kor+eng)로 스캔 페이지와 이미지의 텍스트를 인식해 검색·선택 가능하게 만듭니다.',
      };
    }
    return {
      supported: false,
      mode: 'unavailable',
      platformLabel: 'Web (오프라인 경로 없음)',
      summary: '웹 OCR 엔진 경로를 확인할 수 없습니다.',
      detail: '오프라인 Tesseract.js 번들 경로를 찾을 수 없어 이미지 OCR을 실행할 수 없습니다.',
    };
  }
  const osName = Platform.OS === 'ios' ? 'iOS 네이티브' : Platform.OS === 'android' ? 'Android 네이티브' : String(Platform.OS);
  return {
    supported: false,
    mode: 'unavailable',
    platformLabel: osName,
    summary: `${osName}에서는 내장 이미지 OCR을 지원하지 않습니다.`,
    detail: '네이티브 앱 기본 빌드에는 내장 이미지 OCR 엔진이 포함되어 있지 않습니다. 웹 환경에서 OCR을 적용해 저장하거나 이미 텍스트가 있는 PDF를 열어 주세요.',
  };
}

interface WebOcrSession {
  recognizeImage: (params: {
    imageUri: string;
    pageWidth: number;
    pageHeight: number;
    settings: OcrSettings;
  }) => Promise<OcrWordBox[]>;
  terminate: () => Promise<void>;
}

function getFriendlyOcrEngineError(err: unknown): string {
  const detail = err instanceof Error ? err.message : String(err || '');
  if (detail && /비활성화|사용할 수 없|Tesseract|worker|traineddata|load/i.test(detail)) {
    return detail;
  }
  return '한국어·영어 OCR 인식기를 초기화하지 못했습니다. 오프라인 OCR 파일 또는 네트워크 연결을 확인한 뒤 다시 시도해 주세요.';
}

async function loadWebTesseractModule(): Promise<any> {
  if (typeof window === 'undefined') {
    throw new Error('브라우저 환경이 아니어서 웹 OCR 인식기를 사용할 수 없습니다.');
  }
  if ((window as any).__STICKYCRAFT_DISABLE_OCR_ENGINE__) {
    throw new Error('OCR 인식기를 사용할 수 없는 상태입니다. (테스트/오프라인 엔진 비활성화)');
  }
  if ((window as any).Tesseract) {
    return (window as any).Tesseract;
  }
  const origin = window.location?.origin;
  if (!origin || origin === 'null') {
    throw new Error('오프라인 OCR 엔진 경로를 확인할 수 없습니다.');
  }
  const dynamicImport = new Function('u', 'return import(u)') as (u: string) => Promise<any>;
  const mod = await dynamicImport(`${origin}/tesseract/tesseract.esm.min.js`);
  const tess = mod?.default || mod;
  if (!tess || (typeof tess.createWorker !== 'function' && typeof tess.recognize !== 'function')) {
    throw new Error('OCR 인식기 모듈(Tesseract.js)이 올바르게 로드되지 않았습니다.');
  }
  return tess;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('스캔 이미지를 불러오지 못했습니다.'));
    img.src = src;
  });
}

async function prepareOcrCanvasInput(
  imageUri: string,
  settings: OcrSettings
): Promise<{
  input: HTMLCanvasElement | string;
  ocrWidth: number;
  ocrHeight: number;
  padX: number;
  padY: number;
}> {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return { input: imageUri, ocrWidth: 720, ocrHeight: 1018, padX: 0, padY: 0 };
  }
  const img = await loadImageElement(imageUri);
  const natW = Math.max(1, img.naturalWidth || img.width || 720);
  const natH = Math.max(1, img.naturalHeight || img.height || 1018);

  const dpiTargetMinW = settings.dpi >= 600 ? 1800 : settings.dpi >= 300 ? 1400 : 1000;
  let scale = 1;
  if (natW < dpiTargetMinW) {
    scale = Math.min(3, dpiTargetMinW / natW);
  }
  const targetW = Math.min(2000, Math.max(1, Math.round(natW * scale)));
  const targetH = Math.min(2800, Math.max(1, Math.round(natH * (targetW / natW))));
  const padX = 24;
  const padY = 24;

  const canvas = document.createElement('canvas');
  canvas.width = targetW + padX * 2;
  canvas.height = targetH + padY * 2;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { input: imageUri, ocrWidth: natW, ocrHeight: natH, padX: 0, padY: 0 };
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, padX, padY, targetW, targetH);

  if (
    settings.enhanceScan !== false &&
    settings.enhanceLook &&
    settings.enhanceLook !== 'original' &&
    targetW * targetH <= 2000 * 2800
  ) {
    try {
      const imgData = ctx.getImageData(padX, padY, targetW, targetH);
      const cleanedRgb = cleanScannedImagePixels(
        new Uint8Array(imgData.data.buffer, imgData.data.byteOffset, imgData.data.byteLength),
        targetW,
        targetH,
        settings.enhanceLevel ?? 65,
        settings.enhanceLook
      );
      if (cleanedRgb && cleanedRgb.length === targetW * targetH * 3) {
        const rgba = imgData.data;
        for (let i = 0; i < targetW * targetH; i++) {
          rgba[i * 4] = cleanedRgb[i * 3];
          rgba[i * 4 + 1] = cleanedRgb[i * 3 + 1];
          rgba[i * 4 + 2] = cleanedRgb[i * 3 + 2];
          rgba[i * 4 + 3] = 255;
        }
        ctx.putImageData(imgData, padX, padY);
      }
    } catch {
      // keep un-cleaned canvas if tainted or ImageData fails
    }
  }

  return { input: canvas, ocrWidth: targetW, ocrHeight: targetH, padX, padY };
}

function extractTesseractWordsFromResult(
  res: any,
  ocrWidth: number,
  ocrHeight: number,
  pageWidth: number,
  pageHeight: number,
  padX = 0,
  padY = 0
): OcrWordBox[] {
  const scaleX = pageWidth / Math.max(1, ocrWidth);
  const scaleY = pageHeight / Math.max(1, ocrHeight);
  const extracted: OcrWordBox[] = [];

  const toPageRect = (bbox: any): [number, number, number, number] => {
    const rawX0 = Math.max(0, (Number(bbox?.x0) || 0) - padX);
    const rawY0 = Math.max(0, (Number(bbox?.y0) || 0) - padY);
    const rawX1 = Math.min(ocrWidth, Math.max(rawX0 + 4, (Number(bbox?.x1) || padX + 40) - padX));
    const rawY1 = Math.min(ocrHeight, Math.max(rawY0 + 6, (Number(bbox?.y1) || padY + 20) - padY));
    const x0 = Math.max(0, Math.min(pageWidth - 4, rawX0 * scaleX));
    const y0 = Math.max(0, Math.min(pageHeight - 6, rawY0 * scaleY));
    const x1 = Math.max(x0 + 6, Math.min(pageWidth, rawX1 * scaleX));
    const y1 = Math.max(y0 + 8, Math.min(pageHeight, rawY1 * scaleY));
    return [x0, y0, x1, y1];
  };

  const blocks = res?.data?.blocks;
  if (Array.isArray(blocks) && blocks.length > 0) {
    for (const block of blocks) {
      for (const para of block?.paragraphs || []) {
        for (const line of para?.lines || []) {
          for (const w of line?.words || []) {
            const text = String(w?.text || '').trim();
            if (!text) continue;
            extracted.push({
              text,
              rect: toPageRect(w?.bbox),
              confidence: Number(w?.confidence) || 85,
            });
          }
        }
      }
    }
  }

  if (extracted.length === 0 && Array.isArray(res?.data?.words)) {
    for (const w of res.data.words) {
      const text = String(w?.text || '').trim();
      if (!text) continue;
      extracted.push({
        text,
        rect: toPageRect(w?.bbox),
        confidence: Number(w?.confidence) || 85,
      });
    }
  }

  // Tesseract가 실제 text를 반환했으나 word bbox가 비어 있는 경우에만 실제 인식 텍스트로 라인 좌표 생성
  if (extracted.length === 0 && typeof res?.data?.text === 'string' && res.data.text.trim()) {
    const rawLines = res.data.text
      .split('\n')
      .map((l: string) => l.trim())
      .filter(Boolean);
    rawLines.forEach((line: string, lineIdx: number) => {
      const top = 48 + lineIdx * 28;
      const bottom = top + 20;
      const tokens = line.split(/\s+/).filter(Boolean);
      let cursorX = 40;
      for (const tok of tokens) {
        const w = Math.max(16, tok.length * 12);
        extracted.push({
          text: tok,
          rect: [cursorX, top, Math.min(pageWidth - 16, cursorX + w), bottom],
          confidence: Number(res?.data?.confidence) || 80,
        });
        cursorX += w + 8;
      }
    });
  }

  return extracted;
}

async function createWebOcrSession(language: OcrLanguage): Promise<WebOcrSession> {
  const tess = await loadWebTesseractModule();
  const langOpt =
    SUPPORTED_OCR_LANGUAGES.find((l) => l.code === language)?.tesseractLang || 'kor+eng';

  if (typeof tess.createWorker !== 'function') {
    if (typeof tess.recognize !== 'function') {
      throw new Error('OCR 인식기 초기화 인터페이스를 찾을 수 없습니다.');
    }
    return {
      recognizeImage: async ({ imageUri, pageWidth, pageHeight, settings }) => {
        const prepared = await prepareOcrCanvasInput(imageUri, settings);
        const res = await tess.recognize(prepared.input, langOpt);
        return extractTesseractWordsFromResult(
          res,
          prepared.ocrWidth,
          prepared.ocrHeight,
          pageWidth,
          pageHeight,
          prepared.padX,
          prepared.padY
        );
      },
      terminate: async () => {},
    };
  }

  const origin = typeof window !== 'undefined' ? window.location?.origin || '' : '';
  const createWithBlob = async (useBlob: boolean) => {
    let workerInstance: any = null;
    let settled = false;
    return await new Promise<any>((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        if (!settled) {
          settled = true;
          try {
            workerInstance?.terminate?.();
          } catch {
            // ignore
          }
          reject(new Error('OCR 인식기 초기화 시간이 초과되었습니다. 다시 시도해 주세요.'));
        }
      }, 30000);

      const workerOptions: Record<string, any> = {
        gzip: true,
        workerBlobURL: useBlob,
        errorHandler: (err: any) => {
          if (!settled) {
            settled = true;
            clearTimeout(timeoutId);
            reject(new Error(typeof err === 'string' ? err : err?.message || 'OCR 워커 오류'));
          }
        },
      };
      if (origin && origin !== 'null') {
        workerOptions.workerPath = `${origin}/tesseract/worker.min.js`;
        workerOptions.corePath = `${origin}/tesseract`;
        workerOptions.langPath = `${origin}/tesseract/lang-data`;
      }

      Promise.resolve(tess.createWorker(langOpt, 1, workerOptions))
        .then((w) => {
          workerInstance = w;
          if (!settled) {
            settled = true;
            clearTimeout(timeoutId);
            resolve(w);
          } else {
            w?.terminate?.().catch(() => {});
          }
        })
        .catch((err) => {
          if (!settled) {
            settled = true;
            clearTimeout(timeoutId);
            reject(err);
          }
        });
    });
  };

  let worker: any;
  try {
    worker = await createWithBlob(true);
  } catch (firstErr) {
    try {
      worker = await createWithBlob(false);
    } catch {
      throw firstErr;
    }
  }

  try {
    if (typeof worker?.setParameters === 'function') {
      await worker.setParameters({ preserve_interword_spaces: '1' });
    }
  } catch {
    // optional worker parameter hint
  }

  return {
    recognizeImage: async ({ imageUri, pageWidth, pageHeight, settings }) => {
      const prepared = await prepareOcrCanvasInput(imageUri, settings);
      const res = await worker.recognize(
        prepared.input,
        {},
        { text: true, blocks: true }
      );
      return extractTesseractWordsFromResult(
        res,
        prepared.ocrWidth,
        prepared.ocrHeight,
        pageWidth,
        pageHeight,
        prepared.padX,
        prepared.padY
      );
    },
    terminate: async () => {
      try {
        await worker?.terminate?.();
      } catch {
        // ignore termination cleanup error
      }
    },
  };
}

/**
 * 단일 페이지에 대해 한국어·영어 OCR을 수행하고, 기존 텍스트와 중복되지 않는 단어들만
 * `PlacedOcrWord` 및 `PdfTextSpan`으로 배치해 반환합니다.
 */
export async function recognizePdfPageKoreanEnglish(params: {
  page: PdfPageData;
  pageNumber: number;
  pageWidth?: number;
  pageHeight?: number;
  settings?: Partial<OcrSettings>;
  rawWordsOverride?: OcrWordBox[];
  webOcrSession?: WebOcrSession | null;
}): Promise<OcrPageResult> {
  const pageWidth = Math.max(1, params.pageWidth || 720);
  const pageHeight = Math.max(1, params.pageHeight || 1018);
  const settings: OcrSettings = {
    ...DEFAULT_OCR_SETTINGS,
    ...(params.settings || {}),
    language: normalizeOcrLanguage(params.settings?.language || DEFAULT_OCR_SETTINGS.language),
  };

  const existingSpans = Array.isArray(params.page.textItems)
    ? params.page.textItems.filter((s) => s && typeof s.text === 'string' && s.text.trim().length > 0)
    : [];
  const hasExistingText =
    existingSpans.length > 0 || Boolean(params.page.content && params.page.content.trim().length >= 20);

  if (settings.skipTextPages && hasExistingText) {
    return {
      pageNumber: params.pageNumber,
      words: [],
      alreadyOnPageCount: 0,
      skippedReason: 'the page already contains text',
      extractedText: params.page.content || '',
      textItems: existingSpans,
    };
  }

  let candidateWords: OcrWordBox[] = [];
  let standaloneSession: WebOcrSession | null = null;

  try {
    if (Array.isArray(params.rawWordsOverride)) {
      candidateWords = params.rawWordsOverride;
    } else if (customOcrRecognizer) {
      if ((typeof window !== 'undefined' && (window as any).__STICKYCRAFT_DISABLE_OCR_ENGINE__)) {
        throw new Error('OCR 인식기를 사용할 수 없는 상태입니다.');
      }
      const lines = await customOcrRecognizer({
        imageUri: params.page.renderedImageUri,
        width: pageWidth,
        height: pageHeight,
        language: settings.language,
        pageData: params.page,
      });
      candidateWords = lines.flatMap((l) => l.words || []);
    } else if (Platform.OS === 'web' && typeof window !== 'undefined') {
      let imageUri = params.page.renderedImageUri;
      if (!imageUri && params.page.sourceDocId && params.page.sourcePageNumber) {
        imageUri = await ensurePdfPageRendered(params.page);
      }
      if (!imageUri) {
        return {
          pageNumber: params.pageNumber,
          words: [],
          alreadyOnPageCount: 0,
          skippedReason: 'the page has no image or recognizable content',
          extractedText: params.page.content || '',
          textItems: existingSpans,
        };
      }
      const session = params.webOcrSession || (standaloneSession = await createWebOcrSession(settings.language));
      candidateWords = await session.recognizeImage({
        imageUri,
        pageWidth,
        pageHeight,
        settings,
      });
    } else {
      return {
        pageNumber: params.pageNumber,
        words: [],
        alreadyOnPageCount: 0,
        errorReason: '이 환경에서는 내장 이미지 OCR 인식기를 사용할 수 없습니다.',
        engineUnavailable: true,
        extractedText: params.page.content || '',
        textItems: existingSpans,
      };
    }
  } catch (err) {
    return {
      pageNumber: params.pageNumber,
      words: [],
      alreadyOnPageCount: 0,
      errorReason: getFriendlyOcrEngineError(err),
      engineUnavailable: true,
      extractedText: params.page.content || '',
      textItems: existingSpans,
    };
  } finally {
    if (standaloneSession) {
      await standaloneSession.terminate();
    }
  }

  if (candidateWords.length === 0) {
    return {
      pageNumber: params.pageNumber,
      words: [],
      alreadyOnPageCount: 0,
      skippedReason: '이미지에서 인식 가능한 한국어·영어 글자를 찾지 못했습니다.',
      extractedText: params.page.content || '',
      textItems: existingSpans,
    };
  }

  // 기존 스팬들을 픽셀 좌표 사각형 [x0, y0, x1, y1]으로 변환
  const existingRects: Array<[number, number, number, number]> = existingSpans.map((s) => {
    const x0 = s.nx * pageWidth;
    const y0 = s.ny * pageHeight;
    const x1 = x0 + Math.max(4, s.nw * pageWidth);
    const y1 = y0 + Math.max(8, s.nh * pageHeight);
    return [x0, y0, x1, y1];
  });

  const freshPlacedWords: PlacedOcrWord[] = [];
  let alreadyOnPageCount = 0;

  for (const rawWord of candidateWords) {
    const cleanedText = sanitizeKoreanEnglishOcrText(rawWord.text, settings.language);
    if (!cleanedText) continue;

    const [l, t, r, b] = rawWord.rect;
    const cov = computeWordCoverageByExistingText([l, t, r, b], existingRects);
    if (cov >= OCR_ALREADY_ON_PAGE_FRACTION) {
      alreadyOnPageCount++;
      continue;
    }

    const nx = Math.max(0, Math.min(0.98, l / pageWidth));
    const ny = Math.max(0, Math.min(0.98, t / pageHeight));
    const nw = Math.max(0.008, Math.min(1 - nx, (r - l) / pageWidth));
    const nh = Math.max(0.01, Math.min(1 - ny, (b - t) / pageHeight));

    const normSpan: PdfTextSpan = {
      text: cleanedText,
      nx,
      ny,
      nw,
      nh,
    };

    // PDF user-space 배치 좌표 (원점 좌하단 기준)
    const origin: [number, number] = [l, pageHeight - b];
    const across: [number, number] = [Math.max(4, r - l), 0];
    const up: [number, number] = [0, Math.max(8, b - t)];

    freshPlacedWords.push({
      text: cleanedText,
      origin,
      across,
      up,
      normSpan,
    });
  }

  const mergedSpans: PdfTextSpan[] = [
    ...existingSpans,
    ...freshPlacedWords.map((w) => w.normSpan),
  ];
  const extractedText = assembleReadingOrderTextFromSpans(mergedSpans);

  return {
    pageNumber: params.pageNumber,
    words: freshPlacedWords,
    alreadyOnPageCount,
    extractedText,
    textItems: mergedSpans,
  };
}

/**
 * 문서의 선택한 페이지 범위(All / Current / Range)에 대해 한국어·영어 OCR 작업을 일괄 실행합니다.
 * - 진행률 콜백 `onProgress(done, total, pageNumber)`에서 `false`를 반환하면 즉시 중단합니다.
 */
export async function runPdfDocumentOcrJob(params: {
  pages: PdfPageData[];
  pageScope?: OcrPageScope;
  currentPage?: number;
  fromPage?: number;
  toPage?: number;
  targetPageNumbers?: number[];
  settings?: Partial<OcrSettings>;
  pageWidth?: number;
  pageHeight?: number;
  perPageRawWords?: Record<number, OcrWordBox[]>;
  onProgress?: (done: number, total: number, currentPageNumber: number) => boolean | void;
}): Promise<{
  pageResults: OcrPageResult[];
  updatedPages: PdfPageData[];
  totalRecognizedWords: number;
  totalAlreadyOnPageWords: number;
  skippedPageCount: number;
  failedPageCount: number;
  failedPageNumbers: number[];
  engineUnavailableCount: number;
  engineError?: string;
  cancelled: boolean;
}> {
  const allPages = Array.isArray(params.pages) ? params.pages : [];
  const totalDocPages = allPages.length;
  const scope = params.pageScope || 'all';
  const normalizedLang = normalizeOcrLanguage(params.settings?.language || DEFAULT_OCR_SETTINGS.language);

  let targetPageNums: number[] = [];
  if (Array.isArray(params.targetPageNumbers) && params.targetPageNumbers.length > 0) {
    targetPageNums = Array.from(
      new Set(
        params.targetPageNumbers
          .map((n) => Math.floor(Number(n)))
          .filter((n) => Number.isFinite(n) && n >= 1 && n <= totalDocPages)
      )
    ).sort((a, b) => a - b);
  } else if (scope === 'current') {
    const cur = Math.max(1, Math.min(totalDocPages || 1, params.currentPage || 1));
    targetPageNums = totalDocPages > 0 ? [cur] : [];
  } else if (scope === 'range') {
    const from = Math.max(1, Math.min(totalDocPages || 1, params.fromPage || 1));
    const to = Math.max(from, Math.min(totalDocPages || 1, params.toPage || totalDocPages || 1));
    for (let p = from; p <= to; p++) targetPageNums.push(p);
  } else {
    targetPageNums = allPages.map((_, idx) => idx + 1);
  }

  const pageResults: OcrPageResult[] = [];
  const updatedPages = allPages.map((p) => ({ ...p }));
  let totalRecognizedWords = 0;
  let totalAlreadyOnPageWords = 0;
  let skippedPageCount = 0;
  let failedPageCount = 0;
  const failedPageNumbers: number[] = [];
  let engineUnavailableCount = 0;
  let engineError: string | undefined;
  let cancelled = false;

  const needsSharedWebSession =
    !params.perPageRawWords &&
    !customOcrRecognizer &&
    Platform.OS === 'web' &&
    typeof window !== 'undefined' &&
    targetPageNums.length > 0;

  let sharedSession: WebOcrSession | null = null;
  if (needsSharedWebSession) {
    try {
      sharedSession = await createWebOcrSession(normalizedLang);
    } catch (err) {
      const msg = getFriendlyOcrEngineError(err);
      return {
        pageResults: [],
        updatedPages,
        totalRecognizedWords: 0,
        totalAlreadyOnPageWords: 0,
        skippedPageCount: 0,
        failedPageCount: targetPageNums.length,
        failedPageNumbers: [...targetPageNums],
        engineUnavailableCount: targetPageNums.length,
        engineError: msg,
        cancelled: false,
      };
    }
  }

  try {
    for (let i = 0; i < targetPageNums.length; i++) {
      const pNum = targetPageNums[i];
      if (params.onProgress) {
        const cont = params.onProgress(i, targetPageNums.length, pNum);
        if (cont === false) {
          cancelled = true;
          break;
        }
      }

      const pageObj = updatedPages[pNum - 1];
      if (!pageObj) continue;

      const res = await recognizePdfPageKoreanEnglish({
        page: pageObj,
        pageNumber: pNum,
        pageWidth: params.pageWidth,
        pageHeight: params.pageHeight,
        settings: params.settings,
        rawWordsOverride: params.perPageRawWords?.[pNum],
        webOcrSession: sharedSession,
      });

      pageResults.push(res);
      totalRecognizedWords += res.words.length;
      totalAlreadyOnPageWords += res.alreadyOnPageCount;
      if (res.errorReason) {
        failedPageCount++;
        failedPageNumbers.push(pNum);
        if (res.engineUnavailable) engineUnavailableCount++;
        if (!engineError) engineError = res.errorReason;
      } else if (res.skippedReason) {
        skippedPageCount++;
      } else if (res.words.length > 0 || res.extractedText) {
        const firstLine = res.extractedText.split('\n').find((l) => l.trim().length > 1);
        updatedPages[pNum - 1] = {
          ...pageObj,
          content: res.extractedText,
          textItems: res.textItems,
          textIndexed: true,
          ocrApplied: true,
          ...(firstLine && (!pageObj.title || pageObj.title.includes('Page '))
            ? { title: firstLine.slice(0, 48) }
            : {}),
        };
      }
    }

    if (!cancelled && params.onProgress) {
      params.onProgress(targetPageNums.length, targetPageNums.length, targetPageNums[targetPageNums.length - 1] || 1);
    }
  } finally {
    if (sharedSession) {
      await sharedSession.terminate();
    }
  }

  return {
    pageResults,
    updatedPages,
    totalRecognizedWords,
    totalAlreadyOnPageWords,
    skippedPageCount,
    failedPageCount,
    failedPageNumbers,
    engineUnavailableCount,
    engineError,
    cancelled,
  };
}

/**
 * 블록 캡처(snippet) 영역이나 메모 첨부 이미지에서 한국어·영어 텍스트를 즉시 인식해 추출합니다.
 * - 먹칠(Redaction) 영역과 겹치는 단어는 결과에서 완전히 제외합니다.
 */
export async function recognizeImageRegionKoreanEnglish(params: {
  imageUri?: string | null;
  captionOrHintText?: string;
  page?: Partial<PdfPageData> | null;
  pageNumber?: number;
  cropRect?: { x: number; y: number; width: number; height: number };
  pageWidth?: number;
  pageHeight?: number;
  language?: OcrLanguage;
  singleColumn?: boolean;
  rawWordsOverride?: OcrWordBox[];
}): Promise<{
  extractedText: string;
  wordCount: number;
  language: OcrLanguage;
  spans: PdfTextSpan[];
  errorReason?: string;
  engineUnavailable?: boolean;
}> {
  const language = normalizeOcrLanguage(params.language || 'ko+en');
  const pageWidth = Math.max(1, params.pageWidth || 720);
  const pageHeight = Math.max(1, params.pageHeight || 1018);

  const existingItems = Array.isArray(params.page?.textItems)
    ? params.page!.textItems.filter((s) => s && typeof s.text === 'string' && s.text.trim().length > 0)
    : [];

  let targetSpans: PdfTextSpan[] = existingItems;
  let errorReason: string | undefined;
  let engineUnavailable = false;

  if (existingItems.length === 0 || Array.isArray(params.rawWordsOverride) || customOcrRecognizer) {
    const syntheticPage: PdfPageData = {
      id: params.page?.id || `ocr_region_${Date.now()}`,
      pageNumber: params.pageNumber || params.page?.pageNumber || 1,
      title: params.page?.title || '',
      subtitle: params.page?.subtitle || '',
      content: params.page?.content || '',
      renderedImageUri: params.imageUri || params.page?.renderedImageUri,
      textItems: params.page?.textItems,
    };

    const pageOcr = await recognizePdfPageKoreanEnglish({
      page: syntheticPage,
      pageNumber: syntheticPage.pageNumber,
      pageWidth,
      pageHeight,
      settings: {
        language,
        skipTextPages: false,
        enhanceScan: true,
      },
      rawWordsOverride: params.rawWordsOverride,
    });
    targetSpans = pageOcr.textItems;
    errorReason = pageOcr.errorReason;
    engineUnavailable = Boolean(pageOcr.engineUnavailable);
  }

  if (params.cropRect) {
    const { x, y, width, height } = params.cropRect;
    const cropRight = x + width;
    const cropBottom = y + height;
    targetSpans = targetSpans.filter((sp) => {
      const px = sp.nx * pageWidth;
      const py = sp.ny * pageHeight;
      const pw = Math.max(4, sp.nw * pageWidth);
      const ph = Math.max(8, sp.nh * pageHeight);
      const cx = px + pw / 2;
      const cy = py + ph / 2;
      const hOverlap = Math.min(px + pw, cropRight) - Math.max(px, x);
      const vOverlap = Math.min(py + ph, cropBottom) - Math.max(py, y);
      return (
        ((cx >= x && cx <= cropRight) || hOverlap >= pw * 0.35) &&
        ((cy >= y && cy <= cropBottom) || vOverlap >= ph * 0.35)
      );
    });
  }

  const rawJoined =
    targetSpans.length > 0
      ? assembleReadingOrderTextFromSpans(targetSpans, {
          singleColumn: params.singleColumn ?? Boolean(params.imageUri && !params.page),
        })
      : '';
  const extractedText = sanitizeKoreanEnglishOcrText(rawJoined, language);
  const wordCount = extractedText ? extractedText.split(/\s+/).filter(Boolean).length : 0;

  return {
    extractedText,
    wordCount,
    language,
    spans: targetSpans,
    ...(errorReason ? { errorReason } : {}),
    ...(engineUnavailable ? { engineUnavailable } : {}),
  };
}

// ============================================================================
// 스키마 v2 Phase 4: OCR 표 CSV 변환(131), 다단 순서 조정(132), 용어집(135), 머리글 제외(136)
// ============================================================================

export function extractOcrTableFromSpans(spans: PdfTextSpan[]): {
  rows: string[][];
  csv: string;
  markdownTable: string;
} {
  const valid = (spans || [])
    .filter((s) => s && typeof s.text === 'string' && s.text.trim().length > 0)
    .sort((a, b) => (Math.abs(a.ny - b.ny) <= 0.015 ? a.nx - b.nx : a.ny - b.ny));

  if (valid.length === 0) {
    return { rows: [], csv: '', markdownTable: '' };
  }

  const rowGroups: PdfTextSpan[][] = [];
  for (const sp of valid) {
    const lastRow = rowGroups[rowGroups.length - 1];
    if (!lastRow || Math.abs(lastRow[0].ny - sp.ny) > 0.018) {
      rowGroups.push([sp]);
    } else {
      lastRow.push(sp);
    }
  }

  const rows: string[][] = rowGroups.map((row) =>
    [...row].sort((a, b) => a.nx - b.nx).map((cell) => cell.text.trim())
  );

  const escapeCsv = (val: string) =>
    /[,"\n]/.test(val) ? `"${val.replace(/"/g, '""')}"` : val;

  const csv = rows.map((r) => r.map(escapeCsv).join(',')).join('\n');
  const maxCols = Math.max(...rows.map((r) => r.length));
  const fmtRow = (r: string[]) =>
    `| ${Array.from({ length: maxCols }, (_, i) => r[i] || '').join(' | ')} |`;
  const markdownTable =
    rows.length > 0
      ? [
          fmtRow(rows[0]),
          `| ${Array.from({ length: maxCols }, () => '---').join(' | ')} |`,
          ...rows.slice(1).map(fmtRow),
        ].join('\n')
      : '';

  return { rows, csv, markdownTable };
}

export function reorderMultiColumnOcrSpans(
  spans: PdfTextSpan[],
  columnOrder: number[] = [0, 1]
): PdfTextSpan[] {
  if (!Array.isArray(spans) || spans.length === 0) return [];
  const leftCol = spans
    .filter((s) => s.nx < 0.48)
    .sort((a, b) => a.ny - b.ny || a.nx - b.nx);
  const rightCol = spans
    .filter((s) => s.nx >= 0.48)
    .sort((a, b) => a.ny - b.ny || a.nx - b.nx);
  const cols = [leftCol, rightCol];
  const out: PdfTextSpan[] = [];
  for (const idx of columnOrder) {
    if (cols[idx]) out.push(...cols[idx]);
  }
  return out.length > 0 ? out : [...spans];
}

export function applyOcrGlossaryCorrections(
  text: string,
  glossary: Array<{ wrongPattern: string; correctTerm: string; caseSensitive?: boolean }>
): { correctedText: string; replacementsApplied: number } {
  if (!text || !Array.isArray(glossary) || glossary.length === 0) {
    return { correctedText: text, replacementsApplied: 0 };
  }
  let out = text;
  let count = 0;
  for (const entry of glossary) {
    const wrong = (entry?.wrongPattern || '').trim();
    const right = (entry?.correctTerm || '').trim();
    if (!wrong || !right) continue;
    const escaped = wrong.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, entry.caseSensitive ? 'g' : 'gi');
    const matches = out.match(regex);
    if (matches && matches.length > 0) {
      count += matches.length;
      out = out.replace(regex, right);
    }
  }
  return { correctedText: out, replacementsApplied: count };
}

export function filterHeaderFooterLines(
  text: string,
  ignorePattern?: string
): string {
  if (!text) return '';
  const lines = text.split('\n');
  const trimmedIgnore = (ignorePattern || '').trim().toLowerCase();
  return lines
    .filter((line) => {
      const clean = line.trim();
      if (!clean) return true;
      if (/^(page\s*\d+|-\s*\d+\s*-|\d+\s*\/\s*\d+)$/i.test(clean)) return false;
      if (trimmedIgnore && clean.toLowerCase().includes(trimmedIgnore)) return false;
      return true;
    })
    .join('\n')
    .trim();
}

/**
 * 사용자가 OCR 결과 보기 창에서 정정한 문장을 페이지 본문(content)과 검색 스팬(textItems)에 즉시 반영합니다.
 * 기존 textItems의 줄 좌표가 있으면 가급적 유지하고, 없으면 균등 라인 좌표로 재구성하여
 * 문서 내 검색·강조와 통합 검색이 정정된 단어를 즉시 찾도록 보장합니다.
 */
export function applyManualOcrCorrectionToPage(
  page: PdfPageData,
  correctedText: string
): PdfPageData {
  const normalizedContent = (correctedText || '')
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .trim();

  if (!normalizedContent) {
    return {
      ...page,
      content: '',
      textItems: [],
    };
  }

  const lines = normalizedContent.split('\n');
  const existing = Array.isArray(page.textItems)
    ? [...page.textItems].filter((s) => s && typeof s.text === 'string' && s.text.trim())
    : [];

  // 기존 스팬들을 y좌표(ny) 기준으로 줄 그룹화하여 대략적 라인 Y 밴드를 재사용
  const existingLines: Array<{ ny: number; nh: number; minX: number; maxX: number }> = [];
  if (existing.length > 0) {
    const sorted = [...existing].sort((a, b) =>
      Math.abs(a.ny - b.ny) <= 0.012 ? a.nx - b.nx : a.ny - b.ny
    );
    let grp: PdfTextSpan[] = [];
    for (const sp of sorted) {
      if (grp.length === 0 || Math.abs(sp.ny - grp[0].ny) <= 0.014) {
        grp.push(sp);
      } else {
        const minX = Math.min(...grp.map((g) => g.nx));
        const maxX = Math.max(...grp.map((g) => g.nx + g.nw));
        existingLines.push({
          ny: grp[0].ny,
          nh: Math.max(...grp.map((g) => g.nh || 0.025)),
          minX,
          maxX: Math.max(minX + 0.1, maxX),
        });
        grp = [sp];
      }
    }
    if (grp.length > 0) {
      const minX = Math.min(...grp.map((g) => g.nx));
      const maxX = Math.max(...grp.map((g) => g.nx + g.nw));
      existingLines.push({
        ny: grp[0].ny,
        nh: Math.max(...grp.map((g) => g.nh || 0.025)),
        minX,
        maxX: Math.max(minX + 0.1, maxX),
      });
    }
  }

  const rebuiltSpans: PdfTextSpan[] = [];
  lines.forEach((rawLine, lineIdx) => {
    const tokens = rawLine.trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return;

    const band = existingLines[lineIdx];
    const ny = band ? band.ny : Math.min(0.94, 0.08 + lineIdx * 0.045);
    const nh = band ? band.nh : 0.028;
    const startX = band ? band.minX : 0.08;
    const totalLineWidth = band ? Math.max(0.25, band.maxX - band.minX) : 0.82;
    const totalChars = Math.max(1, tokens.reduce((acc, t) => acc + t.length, 0));

    let cursorX = startX;
    tokens.forEach((tok, tokIdx) => {
      const approxNw = Math.max(
        0.025,
        Math.min(0.95 - cursorX, (tok.length / totalChars) * totalLineWidth * 0.9)
      );
      rebuiltSpans.push({
        text: tok,
        nx: Math.max(0, Math.min(0.96, cursorX)),
        ny,
        nw: Math.max(0.012, approxNw),
        nh,
      });
      const gap = tokIdx < tokens.length - 1 ? 0.015 : 0;
      cursorX = Math.min(0.92, cursorX + approxNw + gap);
    });
  });

  return {
    ...page,
    content: normalizedContent,
    textItems: rebuiltSpans,
  };
}
