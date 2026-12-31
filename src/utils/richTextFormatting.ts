import { Platform } from 'react-native';
import {
  RichTextStyleSpan,
  TextAlignOption,
  TextFontFamilyId,
} from '../types/note';

export const TEXT_BOX_FONT_SIZE_STEPS = [12, 16, 20, 26, 34] as const;
export const MIN_CUSTOM_FONT_SIZE = 10;
export const MAX_CUSTOM_FONT_SIZE = 72;

export interface FontSizePreviewOption {
  size: number;
  label: string;
  sample: string;
}

export const FONT_SIZE_PREVIEW_OPTIONS: FontSizePreviewOption[] = [
  { size: 12, label: '작은 글씨', sample: '각주 · 보충 메모' },
  { size: 16, label: '본문', sample: '기본 본문 가독성' },
  { size: 20, label: '소제목', sample: '핵심 개념 정리' },
  { size: 26, label: '제목', sample: '단원 큰 제목' },
  { size: 34, label: '강조 제목', sample: '표지 · 핵심 공식' },
];

export interface TextFontOption {
  id: TextFontFamilyId;
  label: string;
  description: string;
  previewText: string;
  webFontFamily: string;
  nativeFontFamily?: string;
  canvasFontFamily: string;
}

const selectNativeFont = (ios?: string, android?: string): string | undefined =>
  Platform?.OS === 'ios' ? ios : Platform?.OS === 'android' ? android : undefined;

export const TEXT_FONT_OPTIONS: TextFontOption[] = [
  {
    id: 'system',
    label: '기본 고딕',
    description: '또렷한 본문·UI 표준체',
    previewText: '한글 가독성 Aa 123',
    webFontFamily:
      '"Pretendard", "Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", -apple-system, BlinkMacSystemFont, sans-serif',
    canvasFontFamily:
      '"Pretendard", "Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif',
  },
  {
    id: 'sans',
    label: '맑은 산세리프',
    description: '강의 필기·수식 정리에 깔끔한 고딕',
    previewText: '한글 가독성 Aa 123',
    webFontFamily:
      '"Malgun Gothic", "Noto Sans KR", "Segoe UI", "Apple SD Gothic Neo", sans-serif',
    nativeFontFamily: selectNativeFont('AppleSDGothicNeo-Regular', 'sans-serif'),
    canvasFontFamily: '"Malgun Gothic", "Noto Sans KR", "Segoe UI", sans-serif',
  },
  {
    id: 'serif',
    label: '바탕 명조',
    description: '논문·인용·서적 발췌에 어울리는 세리프',
    previewText: '한글 가독성 Aa 123',
    webFontFamily:
      '"Nanum Myeongjo", "Batang", "Noto Serif KR", Georgia, "Times New Roman", serif',
    nativeFontFamily: selectNativeFont('Georgia', 'serif'),
    canvasFontFamily: '"Nanum Myeongjo", "Batang", "Noto Serif KR", Georgia, serif',
  },
  {
    id: 'mono',
    label: '고정폭 코딩',
    description: '코드·공식·숫자 정렬에 적합한 등폭체',
    previewText: '한글 가독성 Aa 123',
    webFontFamily:
      '"D2Coding", "JetBrains Mono", "Consolas", "Courier New", monospace',
    nativeFontFamily: selectNativeFont('Menlo', 'monospace'),
    canvasFontFamily: '"D2Coding", "Consolas", "Courier New", monospace',
  },
  {
    id: 'rounded',
    label: '부드러운 둥근체',
    description: '노트·다이어리 필기에 부드러운 인상',
    previewText: '한글 가독성 Aa 123',
    webFontFamily:
      '"Nanum Gothic", "Quicksand", "Trebuchet MS", "Malgun Gothic", sans-serif',
    nativeFontFamily: selectNativeFont('Avenir Next', 'sans-serif-medium'),
    canvasFontFamily: '"Nanum Gothic", "Trebuchet MS", "Malgun Gothic", sans-serif',
  },
];

export const LETTER_SPACING_PRESETS = [
  { label: '좁게', value: -0.5 },
  { label: '기본', value: 0 },
  { label: '넓게', value: 1.5 },
  { label: '매우 넓게', value: 3 },
] as const;

export const LINE_HEIGHT_PRESETS = [
  { label: '좁게', value: 1.2 },
  { label: '기본', value: 1.45 },
  { label: '여유', value: 1.75 },
  { label: '넓게', value: 2.0 },
] as const;

export const PARAGRAPH_SPACING_PRESETS = [
  { label: '없음', value: 0 },
  { label: '보통', value: 6 },
  { label: '여유', value: 12 },
  { label: '넓게', value: 20 },
] as const;

export const FORMAT_TEXT_COLORS = [
  '#1E293B',
  '#2563EB',
  '#DC2626',
  '#059669',
  '#7C3AED',
  '#EA580C',
] as const;

export function getTextFontOption(id?: TextFontFamilyId): TextFontOption {
  return TEXT_FONT_OPTIONS.find((f) => f.id === id) || TEXT_FONT_OPTIONS[0];
}

export function getEffectiveFontFamilyCss(id?: TextFontFamilyId): string | undefined {
  const opt = getTextFontOption(id);
  if (Platform.OS === 'web') {
    return opt.webFontFamily;
  }
  return opt.nativeFontFamily;
}

export function clampCustomFontSize(size: number): number {
  if (!Number.isFinite(size)) return 16;
  return Math.max(MIN_CUSTOM_FONT_SIZE, Math.min(MAX_CUSTOM_FONT_SIZE, Math.round(size)));
}

/**
 * 현재 글자 크기(예: 기본값 18px 또는 임의 수치 포함)에서
 * A+ (dir = 1)은 반드시 더 큰 단계로, A- (dir = -1)은 반드시 더 작은 단계로 이동합니다.
 */
export function stepFontSize(
  currentSize: number,
  dir: -1 | 1,
  steps: readonly number[] = TEXT_BOX_FONT_SIZE_STEPS
): number {
  const cur = Number.isFinite(currentSize) ? currentSize : 16;
  const sorted = [...steps].sort((a, b) => a - b);
  if (dir > 0) {
    const nextBigger = sorted.find((s) => s > cur);
    if (nextBigger !== undefined) return nextBigger;
    if (cur >= sorted[sorted.length - 1]) {
      return sorted[sorted.length - 1];
    }
    return sorted[sorted.length - 1];
  }
  const nextSmaller = [...sorted].reverse().find((s) => s < cur);
  if (nextSmaller !== undefined) return nextSmaller;
  return sorted[0];
}

export function cycleFontSize(
  currentSize: number,
  steps: readonly number[] = TEXT_BOX_FONT_SIZE_STEPS
): number {
  const cur = Number.isFinite(currentSize) ? currentSize : 16;
  const sorted = [...steps].sort((a, b) => a - b);
  const nextBigger = sorted.find((s) => s > cur);
  return nextBigger !== undefined ? nextBigger : sorted[0];
}

export function clampLetterSpacing(val?: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 0;
  return Math.max(-2, Math.min(10, Math.round(val * 10) / 10));
}

export function clampLineHeightMultiplier(val?: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 1.45;
  return Math.max(1.1, Math.min(2.6, Math.round(val * 100) / 100));
}

export function clampParagraphSpacing(val?: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 6;
  return Math.max(0, Math.min(36, Math.round(val)));
}

function hasAnySpanStyle(s: Partial<RichTextStyleSpan>): boolean {
  return Boolean(s.bold || s.underline || s.color);
}

function sameSpanStyle(a: RichTextStyleSpan, b: RichTextStyleSpan): boolean {
  return (
    Boolean(a.bold) === Boolean(b.bold) &&
    Boolean(a.underline) === Boolean(b.underline) &&
    (a.color || undefined) === (b.color || undefined)
  );
}

/**
 * 중첩·비정렬된 서식 스팬들을 텍스트 길이 범위 [0, textLength] 내의
 * 정렬된 비중첩(disjoint) 정규화 스팬 배열로 변환합니다.
 */
export function normalizeRichSpans(
  textLength: number,
  spans?: RichTextStyleSpan[]
): RichTextStyleSpan[] {
  if (textLength <= 0 || !Array.isArray(spans) || spans.length === 0) return [];

  const clamped = spans
    .map((s) => ({
      start: Math.max(0, Math.min(textLength, Math.floor(s.start))),
      end: Math.max(0, Math.min(textLength, Math.floor(s.end))),
      ...(s.bold ? { bold: true } : {}),
      ...(s.underline ? { underline: true } : {}),
      ...(s.color ? { color: s.color } : {}),
    }))
    .filter((s) => s.end > s.start && hasAnySpanStyle(s));

  if (clamped.length === 0) return [];

  const pointsSet = new Set<number>();
  for (const s of clamped) {
    pointsSet.add(s.start);
    pointsSet.add(s.end);
  }
  const points = Array.from(pointsSet).sort((a, b) => a - b);
  const atomic: RichTextStyleSpan[] = [];

  for (let i = 0; i < points.length - 1; i++) {
    const segStart = points[i];
    const segEnd = points[i + 1];
    if (segEnd <= segStart) continue;

    let bold = false;
    let underline = false;
    let color: string | undefined;

    for (const s of clamped) {
      if (s.start <= segStart && s.end >= segEnd) {
        if (s.bold) bold = true;
        if (s.underline) underline = true;
        if (s.color) color = s.color;
      }
    }

    const piece: RichTextStyleSpan = {
      start: segStart,
      end: segEnd,
      ...(bold ? { bold: true } : {}),
      ...(underline ? { underline: true } : {}),
      ...(color ? { color } : {}),
    };
    if (!hasAnySpanStyle(piece)) continue;

    const prev = atomic[atomic.length - 1];
    if (prev && prev.end === piece.start && sameSpanStyle(prev, piece)) {
      prev.end = piece.end;
    } else {
      atomic.push(piece);
    }
  }

  return atomic;
}

export interface SelectionFormatPatch {
  toggleBold?: boolean;
  toggleUnderline?: boolean;
  bold?: boolean;
  underline?: boolean;
  color?: string | null;
}

/**
 * 주어진 문자열 범위 [start, end)에 굵게 / 밑줄 / 글자 색상 서식을 적용합니다.
 * 선택되지 않은 글자의 기존 서식은 그대로 유지됩니다.
 */
export function applySpanFormatToRange(
  text: string,
  spans: RichTextStyleSpan[] | undefined,
  range: { start: number; end: number },
  patch: SelectionFormatPatch
): RichTextStyleSpan[] {
  const len = text.length;
  const start = Math.max(0, Math.min(len, Math.floor(range.start)));
  const end = Math.max(0, Math.min(len, Math.floor(range.end)));
  if (end <= start) return normalizeRichSpans(len, spans);

  const normalized = normalizeRichSpans(len, spans);

  const isRangeFullyStyled = (key: 'bold' | 'underline'): boolean => {
    let cursor = start;
    for (const s of normalized) {
      if (s.end <= cursor) continue;
      if (s.start > cursor) return false;
      if (!s[key]) return false;
      cursor = Math.min(end, s.end);
      if (cursor >= end) return true;
    }
    return cursor >= end;
  };

  const targetBold =
    patch.bold !== undefined
      ? patch.bold
      : patch.toggleBold
      ? !isRangeFullyStyled('bold')
      : undefined;
  const targetUnderline =
    patch.underline !== undefined
      ? patch.underline
      : patch.toggleUnderline
      ? !isRangeFullyStyled('underline')
      : undefined;

  const pointsSet = new Set<number>([0, len, start, end]);
  for (const s of normalized) {
    pointsSet.add(s.start);
    pointsSet.add(s.end);
  }
  const points = Array.from(pointsSet).sort((a, b) => a - b);
  const nextSpans: RichTextStyleSpan[] = [];

  for (let i = 0; i < points.length - 1; i++) {
    const segStart = points[i];
    const segEnd = points[i + 1];
    if (segEnd <= segStart) continue;

    const covering = normalized.find((s) => s.start <= segStart && s.end >= segEnd);
    let bold = covering?.bold;
    let underline = covering?.underline;
    let color = covering?.color;

    const inTarget = segStart >= start && segEnd <= end;
    if (inTarget) {
      if (targetBold !== undefined) bold = targetBold || undefined;
      if (targetUnderline !== undefined) underline = targetUnderline || undefined;
      if (patch.color !== undefined) {
        color = patch.color || undefined;
      }
    }

    const piece: RichTextStyleSpan = {
      start: segStart,
      end: segEnd,
      ...(bold ? { bold: true } : {}),
      ...(underline ? { underline: true } : {}),
      ...(color ? { color } : {}),
    };
    if (!hasAnySpanStyle(piece)) continue;

    const prev = nextSpans[nextSpans.length - 1];
    if (prev && prev.end === piece.start && sameSpanStyle(prev, piece)) {
      prev.end = piece.end;
    } else {
      nextSpans.push(piece);
    }
  }

  return nextSpans;
}

/**
 * 선택된 범위에 현재 어떤 서식이 켜져 있는지 조회 (미니 서식 막대 활성 상태 표시용)
 */
export function getSelectionFormatState(
  text: string,
  spans: RichTextStyleSpan[] | undefined,
  range: { start: number; end: number }
): { isBold: boolean; isUnderline: boolean; activeColor?: string } {
  const len = text.length;
  const start = Math.max(0, Math.min(len, Math.floor(range.start)));
  const end = Math.max(0, Math.min(len, Math.floor(range.end)));
  if (end <= start) return { isBold: false, isUnderline: false };

  const normalized = normalizeRichSpans(len, spans);
  let coveredChars = 0;
  let boldChars = 0;
  let underlineChars = 0;
  const colors = new Set<string>();

  for (const s of normalized) {
    const os = Math.max(start, s.start);
    const oe = Math.min(end, s.end);
    if (oe > os) {
      const spanLen = oe - os;
      coveredChars += spanLen;
      if (s.bold) boldChars += spanLen;
      if (s.underline) underlineChars += spanLen;
      if (s.color) colors.add(s.color);
    }
  }

  const total = end - start;
  return {
    isBold: boldChars === total,
    isUnderline: underlineChars === total,
    activeColor:
      coveredChars === total && colors.size === 1 ? Array.from(colors)[0] : undefined,
  };
}

/**
 * 일반 텍스트 편집(삽입/삭제) 시 기존 서식 스팬의 오프셋을 안전하게 보정합니다.
 */
export function spliceTextWithSpans(
  prevText: string,
  nextText: string,
  prevSpans?: RichTextStyleSpan[]
): RichTextStyleSpan[] {
  if (!Array.isArray(prevSpans) || prevSpans.length === 0) return [];
  if (prevText === nextText) return normalizeRichSpans(nextText.length, prevSpans);

  let prefix = 0;
  const minLen = Math.min(prevText.length, nextText.length);
  while (prefix < minLen && prevText[prefix] === nextText[prefix]) {
    prefix++;
  }

  let prevSuffix = prevText.length;
  let nextSuffix = nextText.length;
  while (
    prevSuffix > prefix &&
    nextSuffix > prefix &&
    prevText[prevSuffix - 1] === nextText[nextSuffix - 1]
  ) {
    prevSuffix--;
    nextSuffix--;
  }

  const deletedLen = prevSuffix - prefix;
  const insertedLen = nextSuffix - prefix;
  const delta = insertedLen - deletedLen;

  const adjusted: RichTextStyleSpan[] = [];
  for (const s of prevSpans) {
    let start = s.start;
    let end = s.end;

    if (end <= prefix) {
      // completely before edit
    } else if (start >= prevSuffix) {
      start += delta;
      end += delta;
    } else {
      // overlaps edited region
      if (start > prefix && start < prevSuffix) {
        start = prefix + insertedLen;
      }
      if (end > prefix && end < prevSuffix) {
        end = prefix;
      } else if (end >= prevSuffix) {
        end += delta;
      }
    }

    if (end > start) {
      adjusted.push({ ...s, start, end });
    }
  }

  return normalizeRichSpans(nextText.length, adjusted);
}

export interface StyledLineSegment {
  text: string;
  bold?: boolean;
  underline?: boolean;
  color?: string;
}

export interface StyledParagraphLine {
  lineIndex: number;
  startOffset: number;
  segments: StyledLineSegment[];
}

/**
 * 텍스트와 스팬 배열을 문단(\n) 단위 + 세그먼트 배열로 분해합니다.
 * (화면 미리보기, contentEditable DOM 직렬화, Canvas/PDF 내보내기 공용)
 */
export function buildStyledParagraphLines(
  text: string,
  spans?: RichTextStyleSpan[]
): StyledParagraphLine[] {
  const safeText = text || '';
  const normalized = normalizeRichSpans(safeText.length, spans);
  const rawLines = safeText.split('\n');
  const lines: StyledParagraphLine[] = [];
  let cursor = 0;

  rawLines.forEach((lineText, idx) => {
    const lineStart = cursor;
    const lineEnd = lineStart + lineText.length;
    const segments: StyledLineSegment[] = [];

    if (lineText.length === 0) {
      segments.push({ text: '' });
    } else {
      let pos = lineStart;
      for (const sp of normalized) {
        if (sp.end <= lineStart) continue;
        if (sp.start >= lineEnd) break;
        const segStart = Math.max(pos, sp.start);
        const segEnd = Math.min(lineEnd, sp.end);
        if (segStart > pos) {
          segments.push({ text: safeText.slice(pos, segStart) });
        }
        if (segEnd > segStart) {
          segments.push({
            text: safeText.slice(segStart, segEnd),
            ...(sp.bold ? { bold: true } : {}),
            ...(sp.underline ? { underline: true } : {}),
            ...(sp.color ? { color: sp.color } : {}),
          });
        }
        pos = segEnd;
      }
      if (pos < lineEnd) {
        segments.push({ text: safeText.slice(pos, lineEnd) });
      }
    }

    lines.push({
      lineIndex: idx,
      startOffset: lineStart,
      segments,
    });
    cursor = lineEnd + 1;
  });

  return lines;
}

/**
 * 문단 정렬 / 들여쓰기 헬퍼
 */
export function normalizeTextAlign(align?: TextAlignOption): TextAlignOption {
  if (align === 'center' || align === 'right') return align;
  return 'left';
}

export interface CanvasRichTextDrawParams {
  text: string;
  spans?: RichTextStyleSpan[];
  x: number;
  y: number;
  maxWidth?: number;
  fontSize?: number;
  fontFamily?: TextFontFamilyId;
  color?: string;
  backgroundColor?: string;
  letterSpacing?: number;
  lineHeightMultiplier?: number;
  paragraphSpacing?: number;
  textAlign?: TextAlignOption;
  indentLevel?: number;
  defaultFontWeight?: '400' | '500' | '600' | '700';
}

/**
 * HTML5 Canvas 2D 컨텍스트에 다중 줄, 문단 간격, 줄 간격, 자간, 글꼴,
 * 선택 범위별 굵게·색상·밑줄 서식을 그대로 합성합니다. (PDF/PNG 내보내기 공용)
 */
export function drawRichTextBoxOnCanvas2D(
  ctx: CanvasRenderingContext2D,
  params: CanvasRichTextDrawParams
): { width: number; height: number } {
  const rawText = params.text || '';
  if (!rawText.trim()) return { width: 0, height: 0 };

  const fs = clampCustomFontSize(params.fontSize ?? 16);
  const fontCss = getTextFontOption(params.fontFamily).canvasFontFamily;
  const ls = clampLetterSpacing(params.letterSpacing ?? 0);
  const lhMult = clampLineHeightMultiplier(params.lineHeightMultiplier ?? 1.4);
  const lineH = Math.round(fs * lhMult);
  const paraGap = clampParagraphSpacing(params.paragraphSpacing ?? 6);
  const align = normalizeTextAlign(params.textAlign);
  const indentPx = Math.max(0, Math.min(6, Math.round(params.indentLevel || 0))) * 18;
  const baseWeight = params.defaultFontWeight || '500';
  const baseColor = params.color || '#1E293B';
  const availW = params.maxWidth ? Math.max(80, params.maxWidth - indentPx) : 380;

  const setSegmentFont = (bold?: boolean) => {
    ctx.font = `${bold ? '700' : baseWeight} ${fs}px ${fontCss}`;
  };

  const measureChunk = (str: string, bold?: boolean): number => {
    if (!str) return 0;
    setSegmentFont(bold);
    const baseW = ctx.measureText(str).width;
    if (ls === 0) return baseW;
    return Math.max(0, baseW + Math.max(0, str.length - 1) * ls);
  };

  const logicalLines = buildStyledParagraphLines(rawText, params.spans);
  const wrappedLines: Array<{
    segments: StyledLineSegment[];
    width: number;
    isParagraphEnd: boolean;
  }> = [];

  for (const para of logicalLines) {
    let currentLineSegs: StyledLineSegment[] = [];
    let currentLineW = 0;

    const flushLine = (isParaEnd: boolean) => {
      wrappedLines.push({
        segments: currentLineSegs,
        width: currentLineW,
        isParagraphEnd: isParaEnd,
      });
      currentLineSegs = [];
      currentLineW = 0;
    };

    for (const seg of para.segments) {
      if (!seg.text) continue;
      for (let i = 0; i < seg.text.length; i++) {
        const ch = seg.text[i];
        setSegmentFont(seg.bold);
        const chW = ctx.measureText(ch).width + (currentLineW > 0 ? ls : 0);
        if (currentLineW + chW > availW && currentLineW > 0) {
          flushLine(false);
        }
        const last = currentLineSegs[currentLineSegs.length - 1];
        if (
          last &&
          Boolean(last.bold) === Boolean(seg.bold) &&
          Boolean(last.underline) === Boolean(seg.underline) &&
          last.color === seg.color
        ) {
          last.text += ch;
        } else {
          currentLineSegs.push({ ...seg, text: ch });
        }
        currentLineW += chW;
      }
    }
    flushLine(true);
  }

  let maxLineW = 0;
  let totalH = 0;
  wrappedLines.forEach((wl, idx) => {
    if (wl.width > maxLineW) maxLineW = wl.width;
    totalH += lineH;
    if (wl.isParagraphEnd && idx < wrappedLines.length - 1) {
      totalH += paraGap;
    }
  });

  const boxWidth = Math.max(40, Math.min(availW + indentPx, Math.max(maxLineW + indentPx + 12, 60)));

  ctx.save();
  if (params.backgroundColor && params.backgroundColor !== 'transparent') {
    ctx.fillStyle = params.backgroundColor;
    ctx.fillRect(params.x - 4, params.y - 2, boxWidth + 8, totalH + 8);
  }

  let curY = params.y + fs;
  wrappedLines.forEach((wl, idx) => {
    let startX = params.x + indentPx;
    if (align === 'center') {
      startX = params.x + indentPx + Math.max(0, (availW - wl.width) / 2);
    } else if (align === 'right') {
      startX = params.x + indentPx + Math.max(0, availW - wl.width);
    }

    let curX = startX;
    for (const seg of wl.segments) {
      if (!seg.text) continue;
      setSegmentFont(seg.bold);
      ctx.fillStyle = seg.color || baseColor;
      const segStartX = curX;
      if (ls === 0) {
        ctx.fillText(seg.text, curX, curY);
        curX += measureChunk(seg.text, seg.bold);
      } else {
        for (let ci = 0; ci < seg.text.length; ci++) {
          const ch = seg.text[ci];
          ctx.fillText(ch, curX, curY);
          curX += ctx.measureText(ch).width + ls;
        }
      }
      if (seg.underline) {
        const ulWidth = Math.max(1, curX - segStartX);
        ctx.fillRect(segStartX, curY + Math.max(2, fs * 0.12), ulWidth, Math.max(1, fs * 0.08));
      }
    }

    curY += lineH;
    if (wl.isParagraphEnd && idx < wrappedLines.length - 1) {
      curY += paraGap;
    }
  });

  ctx.restore();
  return { width: boxWidth, height: totalH };
}

export interface CaretPendingStyle {
  bold?: boolean;
  underline?: boolean;
  color?: string;
}

export const DEFAULT_RECENT_FONTS: TextFontFamilyId[] = ['system', 'sans', 'serif'];

/**
 * 선택 범위가 몇 줄(문단)에 걸쳐 있는지 계산합니다.
 */
export function getSelectionLineCount(
  text: string,
  range: { start: number; end: number }
): number {
  const safeText = text || '';
  const start = Math.max(0, Math.min(safeText.length, Math.floor(range.start)));
  const end = Math.max(start, Math.min(safeText.length, Math.floor(range.end)));
  if (end <= start) return 0;
  const slice = safeText.slice(start, end);
  return slice.split('\n').length;
}

/**
 * 커서(선택 없음) 상태에서 지정한 '다음 입력 텍스트 서식'을
 * 새로 입력된 구간(한글 IME 조합 확정 포함)에 안전하게 적용합니다.
 */
export function applyCaretPendingStyleToInsertedText(
  prevText: string,
  nextText: string,
  prevSpans: RichTextStyleSpan[] | undefined,
  pendingStyle: CaretPendingStyle | null | undefined
): RichTextStyleSpan[] {
  const spliced = spliceTextWithSpans(prevText, nextText, prevSpans);
  if (
    !pendingStyle ||
    (!pendingStyle.bold && !pendingStyle.underline && !pendingStyle.color) ||
    nextText.length <= prevText.length
  ) {
    return spliced;
  }

  let prefix = 0;
  const minLen = Math.min(prevText.length, nextText.length);
  while (prefix < minLen && prevText[prefix] === nextText[prefix]) {
    prefix++;
  }
  let prevSuffix = prevText.length;
  let nextSuffix = nextText.length;
  while (
    prevSuffix > prefix &&
    nextSuffix > prefix &&
    prevText[prevSuffix - 1] === nextText[nextSuffix - 1]
  ) {
    prevSuffix--;
    nextSuffix--;
  }
  if (nextSuffix <= prefix) return spliced;

  return applySpanFormatToRange(
    nextText,
    spliced,
    { start: prefix, end: nextSuffix },
    {
      ...(pendingStyle.bold !== undefined ? { bold: pendingStyle.bold } : {}),
      ...(pendingStyle.underline !== undefined ? { underline: pendingStyle.underline } : {}),
      ...(pendingStyle.color !== undefined ? { color: pendingStyle.color } : {}),
    }
  );
}

/**
 * 최근 사용한 글꼴 목록을 중복 없이 최신 순으로 갱신합니다.
 */
export function pushRecentFontFamily(
  recent: TextFontFamilyId[],
  fontId: TextFontFamilyId,
  maxCount = 4
): TextFontFamilyId[] {
  const validIds = new Set(TEXT_FONT_OPTIONS.map((o) => o.id));
  const cleaned = [fontId, ...(recent || [])].filter(
    (id, idx, arr) => validIds.has(id) && arr.indexOf(id) === idx
  );
  return cleaned.slice(0, Math.max(1, maxCount));
}

