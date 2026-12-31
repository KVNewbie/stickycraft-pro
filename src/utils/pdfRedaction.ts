import {
  FreeHandStroke,
  FreeTextBox,
  Note,
  PageOverlayItem,
  PdfPageData,
  PdfRedactionRect,
  PdfTextSpan,
} from '../types/note';

export const DEFAULT_PDF_UI_WIDTH = 720;
export const DEFAULT_PDF_UI_HEIGHT = 1018;

/**
 * pdfcraft-main/crates/audit/src/lib.rs 기준:
 * - 단일 단어 면적의 50% 이상이 가려지면 해당 단어는 먹칠된 것으로 판정 (WORD_FRACTION = 0.5)
 * - 줄 전체 단어 잉크 면적의 40% 이상이 가려지면 해당 줄 영역이 먹칠된 것으로 판정 (COVER_FRACTION = 0.4)
 */
export const REDACTION_WORD_FRACTION = 0.5;
export const REDACTION_LINE_COVER_FRACTION = 0.4;
export const REDACTION_WCAG_CONTRAST_LIMIT = 3.0;

export interface PixelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function rectsOverlap(a: PixelRect, b: PixelRect): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

function rectArea(r: PixelRect): number {
  return Math.max(0, r.width) * Math.max(0, r.height);
}

function rectIntersectionArea(a: PixelRect, b: PixelRect): number {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.width, b.x + b.width);
  const y1 = Math.min(a.y + a.height, b.y + b.height);
  if (x1 <= x0 || y1 <= y0) return 0;
  return (x1 - x0) * (y1 - y0);
}

/**
 * 단어가 먹칠 사각형에 의해 실질적으로 가려졌는지 판별합니다.
 * - 단어 박스와 먹칠 박스의 수직 교집합이 존재하고,
 *   단어 폭의 35% 이상 또는 단어 면적의 50%(WORD_FRACTION) 이상이 겹치거나 중심점이 포함되면 가려진 것으로 판정합니다.
 */
function isWordBoxRedacted(wordBox: PixelRect, redactionRects: PixelRect[]): boolean {
  const wArea = Math.max(1, rectArea(wordBox));
  const cx = wordBox.x + wordBox.width / 2;
  const cy = wordBox.y + wordBox.height / 2;

  for (const r of redactionRects) {
    if (!rectsOverlap(wordBox, r)) continue;
    if (cx >= r.x && cx <= r.x + r.width && cy >= r.y && cy <= r.y + r.height) {
      return true;
    }
    const interArea = rectIntersectionArea(wordBox, r);
    if (interArea / wArea >= REDACTION_WORD_FRACTION) {
      return true;
    }
    const hOverlap = Math.min(wordBox.x + wordBox.width, r.x + r.width) - Math.max(wordBox.x, r.x);
    const vOverlap = Math.min(wordBox.y + wordBox.height, r.y + r.height) - Math.max(wordBox.y, r.y);
    if (
      hOverlap >= Math.min(wordBox.width * 0.45, 18) &&
      vOverlap >= Math.min(wordBox.height * 0.35, 8)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * 특정 페이지(1-based)에 적용된 모든 먹칠(Redaction) 사각형을 UI 페이지 좌표(기본 720x1018)로 반환합니다.
 */
export function getPageRedactionRects(
  pageNumber: number,
  redactions?: PdfRedactionRect[],
  pageOverlays?: PageOverlayItem[],
  pageWidth = DEFAULT_PDF_UI_WIDTH,
  pageHeight = DEFAULT_PDF_UI_HEIGHT
): PixelRect[] {
  const result: PixelRect[] = [];

  if (Array.isArray(redactions)) {
    for (const r of redactions) {
      if (!r || (r.pageIndex || 1) !== pageNumber) continue;
      if (
        typeof r.nx === 'number' &&
        typeof r.ny === 'number' &&
        typeof r.nw === 'number' &&
        typeof r.nh === 'number'
      ) {
        result.push({
          x: r.nx * pageWidth,
          y: r.ny * pageHeight,
          width: r.nw * pageWidth,
          height: r.nh * pageHeight,
        });
      } else if (
        typeof r.x === 'number' &&
        typeof r.y === 'number' &&
        typeof r.width === 'number' &&
        typeof r.height === 'number'
      ) {
        result.push({
          x: r.x,
          y: r.y,
          width: r.width,
          height: r.height,
        });
      }
    }
  }

  if (Array.isArray(pageOverlays)) {
    for (const ov of pageOverlays) {
      if (!ov || ov.type !== 'redaction') continue;
      const pIdx = ov.pageIndex || ov.page || 1;
      if (pIdx !== pageNumber) continue;
      if (
        typeof ov.x === 'number' &&
        typeof ov.y === 'number' &&
        typeof ov.width === 'number' &&
        typeof ov.height === 'number'
      ) {
        result.push({
          x: ov.x,
          y: ov.y,
          width: ov.width,
          height: ov.height,
        });
      }
    }
  }

  return result.filter((r) => r.width > 0 && r.height > 0);
}

function estimateVisualUnits(str: string): number {
  let units = 0;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    // 한글/CJK 광폭 문자 가중치
    units += code > 0x7f ? 1.85 : 1;
  }
  return Math.max(1, units);
}

function wrapEstimatedLines(text: string, maxUnitsPerLine: number): string[] {
  const lines: string[] = [];
  for (const para of (text || '').split('\n')) {
    if (!para.trim()) {
      lines.push('');
      continue;
    }
    let cur = '';
    let curUnits = 0;
    for (let i = 0; i < para.length; i++) {
      const ch = para[i];
      const u = ch.charCodeAt(0) > 0x7f ? 1.85 : 1;
      if (curUnits + u > maxUnitsPerLine && cur.length > 0) {
        lines.push(cur);
        cur = ch === ' ' ? '' : ch;
        curUnits = cur ? u : 0;
      } else {
        cur += ch;
        curUnits += u;
      }
    }
    if (cur) lines.push(cur);
  }
  return lines;
}

function redactLineByRects(
  line: string,
  lineLeft: number,
  lineMaxWidth: number,
  lineTop: number,
  lineHeight: number,
  rects: PixelRect[],
  useExactBoxWidth = false
): string {
  if (!line || !line.trim()) return '';
  const lineBox: PixelRect = {
    x: lineLeft,
    y: lineTop,
    width: lineMaxWidth,
    height: lineHeight,
  };
  if (!rects.some((r) => rectsOverlap(lineBox, r))) {
    return line;
  }

  // 공백 단위 토큰별로 가로 위치를 추정해 먹칠 사각형과 겹치는 단어/문장을 제거
  const tokens = line.match(/\S+|\s+/g) || [line];
  const totalUnits = Math.max(1, estimateVisualUnits(line));
  // 2D 스팬처럼 실제 측정 폭이 주어진 경우에는 lineMaxWidth를 그대로 사용하고, 일반 줄은 글자 수 기반 추정 폭과 최대 폭 중 작은 값 사용
  const approxLineWidth = useExactBoxWidth
    ? lineMaxWidth
    : Math.min(lineMaxWidth, Math.max(60, totalUnits * 8.4));
  let cursorUnits = 0;
  const kept: string[] = [];

  for (const tok of tokens) {
    const tokUnits = estimateVisualUnits(tok);
    if (/^\s+$/.test(tok)) {
      cursorUnits += tokUnits;
      if (kept.length > 0 && kept[kept.length - 1] !== ' ') {
        kept.push(' ');
      }
      continue;
    }
    const wLeft = lineLeft + (cursorUnits / totalUnits) * approxLineWidth;
    const wWidth = Math.max(6, (tokUnits / totalUnits) * approxLineWidth);
    cursorUnits += tokUnits;
    const wordBox: PixelRect = {
      x: wLeft,
      y: lineTop,
      width: wWidth,
      height: lineHeight,
    };
    if (!isWordBoxRedacted(wordBox, rects)) {
      kept.push(tok);
    }
  }

  return kept.join('').replace(/\s{2,}/g, ' ').trim();
}

function rebuildTextFromSpans(spans: PdfTextSpan[]): string {
  if (spans.length === 0) return '';
  const sorted = [...spans].sort((a, b) =>
    Math.abs(a.ny - b.ny) <= 0.009 ? a.nx - b.nx : a.ny - b.ny
  );

  const lines: string[] = [];
  let currentLine: PdfTextSpan[] = [];
  let lastNy: number | null = null;

  const flushLine = () => {
    if (currentLine.length === 0) return;
    currentLine.sort((a, b) => a.nx - b.nx);
    let str = '';
    let prevRight = 0;
    for (let i = 0; i < currentLine.length; i++) {
      const sp = currentLine[i];
      const clean = (sp.text || '').trim();
      if (!clean) continue;
      if (str.length > 0) {
        str += sp.nx - prevRight > 0.06 ? '    ' : ' ';
      }
      str += clean;
      prevRight = sp.nx + sp.nw;
    }
    if (str.trim()) lines.push(str.trim());
    currentLine = [];
  };

  for (const sp of sorted) {
    if (lastNy !== null && Math.abs(sp.ny - lastNy) > 0.009) {
      flushLine();
    }
    currentLine.push(sp);
    lastNy = sp.ny;
  }
  flushLine();
  return lines.join('\n').trim();
}

/**
 * PDF 단일 페이지에서 먹칠(Redaction) 영역과 겹치는 문장·단어·제목을 모두 제거한 안전한 텍스트를 반환합니다.
 * 검색(통합 검색·문서 내 검색)과 전체 텍스트 복사·미리보기에서 공통으로 사용합니다.
 */
export function getUnredactedPdfPageText(
  page: Partial<PdfPageData> | null | undefined,
  pageNumber: number,
  redactions?: PdfRedactionRect[],
  pageOverlays?: PageOverlayItem[],
  pageWidth = DEFAULT_PDF_UI_WIDTH,
  pageHeight = DEFAULT_PDF_UI_HEIGHT
): { title: string; subtitle: string; content: string } {
  const rawTitle = typeof page?.title === 'string' ? page.title : '';
  const rawSubtitle = typeof page?.subtitle === 'string' ? page.subtitle : '';
  const rawContent = typeof page?.content === 'string' ? page.content : '';

  const rects = getPageRedactionRects(
    pageNumber,
    redactions,
    pageOverlays,
    pageWidth,
    pageHeight
  );
  if (rects.length === 0) {
    return { title: rawTitle, subtitle: rawSubtitle, content: rawContent };
  }

  // 1) 실제 PDF 2D 글자 스팬(textItems)이 있는 경우: contain 배치 및 정규화 좌표 기준으로 스팬 필터링
  if (Array.isArray(page?.textItems) && page.textItems.length > 0) {
    const boxRatio = pageWidth / Math.max(1, pageHeight);
    const imgRatio =
      typeof page.aspectRatio === 'number' && page.aspectRatio > 0
        ? page.aspectRatio
        : boxRatio;

    let drawX = 0;
    let drawY = 0;
    let drawW = pageWidth;
    let drawH = pageHeight;
    if (imgRatio > boxRatio) {
      drawH = pageWidth / imgRatio;
      drawY = (pageHeight - drawH) / 2;
    } else {
      drawW = pageHeight * imgRatio;
      drawX = (pageWidth - drawW) / 2;
    }

    const keptSpans: PdfTextSpan[] = [];
    const redactedSpanTexts: string[] = [];

    for (const sp of page.textItems) {
      if (!sp || typeof sp.text !== 'string' || !sp.text.trim()) continue;
      const containBox: PixelRect = {
        x: drawX + sp.nx * drawW,
        y: drawY + sp.ny * drawH,
        width: Math.max(4, sp.nw * drawW),
        height: Math.max(8, sp.nh * drawH),
      };
      const directBox: PixelRect = {
        x: sp.nx * pageWidth,
        y: sp.ny * pageHeight,
        width: Math.max(4, sp.nw * pageWidth),
        height: Math.max(8, sp.nh * pageHeight),
      };
      const hitsContain = rects.some((r) => rectsOverlap(containBox, r));
      const hitsDirect = rects.some((r) => rectsOverlap(directBox, r));
      if (!hitsContain && !hitsDirect) {
        keptSpans.push(sp);
        continue;
      }

      // pdfcraft-main/crates/audit/src/lib.rs (#2662) 방식:
      // 하나의 긴 스팬(여러 단어가 묶인 줄)에서 일부 단어만 먹칠된 경우,
      // 먹칠된 단어만 제거하고 나머지 비먹칠 단어는 보존합니다.
      const trimmedSpan = sp.text.trim();
      const words = trimmedSpan.split(/\s+/).filter(Boolean);
      const activeBox = hitsDirect ? directBox : containBox;
      if (words.length > 1) {
        const cleanedLine = redactLineByRects(
          trimmedSpan,
          activeBox.x,
          activeBox.width,
          activeBox.y,
          activeBox.height,
          rects,
          true
        );
        if (cleanedLine && cleanedLine !== trimmedSpan) {
          for (const w of words) {
            if (!cleanedLine.includes(w)) {
              redactedSpanTexts.push(w);
            }
          }
          keptSpans.push({
            ...sp,
            text: cleanedLine,
          });
          continue;
        }
        if (cleanedLine === trimmedSpan) {
          keptSpans.push(sp);
          continue;
        }
      }

      redactedSpanTexts.push(trimmedSpan);
    }

    const safeContent = rebuildTextFromSpans(keptSpans);

    // 업로드 PDF는 첫 줄 문장이 page.title로 자동 지정되므로, 첫 줄이 먹칠된 경우 제목에서도 제거
    let safeTitle = rawTitle;
    if (redactedSpanTexts.length > 0 && safeTitle) {
      const genericLabel = `${(page.sourcePdfName || 'PDF 문서').replace(/\.pdf$/i, '')} — Page ${pageNumber}`;
      const titleLower = safeTitle.toLowerCase();
      const leakedInTitle = redactedSpanTexts.some(
        (rt) => rt.length >= 2 && titleLower.includes(rt.toLowerCase())
      );
      const stillInSafeContent =
        safeContent && safeContent.toLowerCase().includes(titleLower);
      if (leakedInTitle && !stillInSafeContent) {
        const nextFirstLine = safeContent
          .split('\n')
          .find((l) => l.trim().length > 2);
        safeTitle = nextFirstLine ? nextFirstLine.slice(0, 48) : genericLabel;
      }
    }

    return {
      title: safeTitle,
      subtitle: rawSubtitle,
      content: safeContent,
    };
  }

  // 2) 구조화 텍스트/샘플 PDF 또는 textItems가 없는 렌더링 이미지 페이지
  if (page?.renderedImageUri) {
    const rawLines = rawContent.split('\n');
    const nonEmpty = rawLines.filter((l) => l.trim().length > 0);
    if (nonEmpty.length === 0) {
      return { title: rawTitle, subtitle: rawSubtitle, content: '' };
    }
    const padX = Math.round(pageWidth * 0.055);
    const usableW = Math.max(120, pageWidth - padX * 2);
    const marginTop = pageHeight * 0.06;
    const usableH = Math.max(1, pageHeight - marginTop * 2);
    const lineH = usableH / nonEmpty.length;
    const keptLines: string[] = [];
    nonEmpty.forEach((line, idx) => {
      const top = marginTop + idx * lineH;
      const cleaned = redactLineByRects(line, padX, usableW, top, lineH, rects);
      if (cleaned) keptLines.push(cleaned);
    });
    const safeContent = keptLines.join('\n').trim();
    let safeTitle = rawTitle;
    if (
      safeTitle &&
      rawContent.includes(safeTitle) &&
      !safeContent.includes(safeTitle)
    ) {
      safeTitle = `${(page.sourcePdfName || 'PDF 문서').replace(/\.pdf$/i, '')} — Page ${pageNumber}`;
    }
    return { title: safeTitle, subtitle: rawSubtitle, content: safeContent };
  }

  // 3) 텍스트 레이아웃 PDF 시트 (padding: 48, title -> subtitle -> divider -> body)
  const padX = 48;
  const contentMaxW = Math.max(200, pageWidth - padX * 2);
  let cursorY = 82; // 상단 문서 태그 행(48 + 14 + marginBottom 20) 이후 제목 시작 Y

  const titleLines = wrapEstimatedLines(rawTitle, 44);
  const keptTitleLines: string[] = [];
  for (const tl of titleLines) {
    const cleaned = redactLineByRects(tl, padX, contentMaxW, cursorY, 32, rects);
    if (cleaned) keptTitleLines.push(cleaned);
    cursorY += 32;
  }
  cursorY += 8; // title marginBottom

  const keptSubLines: string[] = [];
  if (rawSubtitle) {
    const subLines = wrapEstimatedLines(rawSubtitle, 70);
    for (const sl of subLines) {
      const cleaned = redactLineByRects(sl, padX, contentMaxW, cursorY, 22, rects);
      if (cleaned) keptSubLines.push(cleaned);
      cursorY += 22;
    }
    cursorY += 16; // subtitle marginBottom
  } else {
    cursorY += 16;
  }

  cursorY += 26; // divider(2) + marginBottom(24)

  const bodyLines = wrapEstimatedLines(rawContent, 72);
  const keptBodyLines: string[] = [];
  for (const bl of bodyLines) {
    if (!bl) {
      keptBodyLines.push('');
      cursorY += 26;
      continue;
    }
    // React Native 시트 레이아웃(cursorY)과 캔버스 캡처 레이아웃(cursorY - 24) 모두 고려
    const cleanedPrimary = redactLineByRects(bl, padX, contentMaxW, cursorY, 26, rects);
    if (cleanedPrimary) {
      keptBodyLines.push(cleanedPrimary);
    }
    cursorY += 26;
  }

  return {
    title: keptTitleLines.join(' ').trim(),
    subtitle: keptSubLines.join(' ').trim(),
    content: keptBodyLines.join('\n').replace(/\n{3,}/g, '\n\n').trim(),
  };
}

/**
 * 먹칠 사각형에 가려지지 않은 자유 텍스트 상자만 반환합니다.
 */
export function getUnredactedTextBoxes(
  textBoxes: FreeTextBox[] | undefined,
  redactions?: PdfRedactionRect[],
  pageOverlays?: PageOverlayItem[],
  pageWidth = DEFAULT_PDF_UI_WIDTH,
  pageHeight = DEFAULT_PDF_UI_HEIGHT
): FreeTextBox[] {
  if (!Array.isArray(textBoxes) || textBoxes.length === 0) return [];
  if (
    (!Array.isArray(redactions) || redactions.length === 0) &&
    (!Array.isArray(pageOverlays) ||
      !pageOverlays.some((ov) => ov?.type === 'redaction'))
  ) {
    return textBoxes;
  }

  return textBoxes.filter((tb) => {
    if (!tb || typeof tb.text !== 'string' || !tb.text.trim()) return false;
    const pNum = tb.pageIndex || tb.page || 1;
    const rects = getPageRedactionRects(
      pNum,
      redactions,
      pageOverlays,
      pageWidth,
      pageHeight
    );
    if (rects.length === 0) return true;
    const fs = tb.fontSize || 16;
    const lines = tb.text.split('\n');
    const maxUnits = Math.max(
      ...lines.map((l) => estimateVisualUnits(l)),
      4
    );
    const box: PixelRect = {
      x: tb.x ?? 0,
      y: tb.y ?? 0,
      width: Math.max(48, maxUnits * fs * 0.55),
      height: Math.max(fs * 1.4, lines.length * fs * 1.35),
    };
    return !rects.some((r) => rectsOverlap(box, r));
  });
}

/**
 * 노트 전체의 PDF 페이지들에 먹칠 필터링을 일괄 적용한 페이지 목록을 반환합니다.
 */
export function getUnredactedNotePdfPages(
  note: Pick<Note, 'pdfPages' | 'pdfRedactions' | 'pageOverlays'>,
  fallbackPages?: Array<{ id?: string; pageNumber?: number; title: string; subtitle?: string; content: string }>
): Array<{ pageNumber: number; title: string; subtitle: string; content: string }> {
  const rawPages =
    Array.isArray(note.pdfPages) && note.pdfPages.length > 0
      ? note.pdfPages
      : fallbackPages || [];

  return rawPages.map((p, idx) => {
    const pNum = (typeof p?.pageNumber === 'number' && p.pageNumber >= 1) ? p.pageNumber : idx + 1;
    const safe = getUnredactedPdfPageText(
      p as Partial<PdfPageData>,
      pNum,
      note.pdfRedactions,
      note.pageOverlays
    );
    return {
      pageNumber: pNum,
      title: safe.title,
      subtitle: safe.subtitle,
      content: safe.content,
    };
  });
}

// ============================================================================
// pdfcraft-main/crates/redact/src/patterns.rs 기반:
// 민감정보 패턴 탐지 (전화번호 · 이메일 · 신용카드 Luhn 검증 · 주민등록번호/SSN · 날짜)
// & 한국어/CJK 무공백 경계(spaceless) 처리 및 자동 먹칠 박스 생성
// ============================================================================

export type RedactionPatternKind = 'phone' | 'email' | 'credit-card' | 'ssn' | 'date';

export const ALL_REDACTION_PATTERNS: RedactionPatternKind[] = [
  'phone',
  'email',
  'credit-card',
  'ssn',
  'date',
];

export const REDACTION_PATTERN_LABELS: Record<RedactionPatternKind, string> = {
  phone: '전화번호',
  email: '이메일 주소',
  'credit-card': '신용카드 번호',
  ssn: '주민등록번호 / SSN',
  date: '날짜',
};

export interface SensitivePatternMatch {
  kind: RedactionPatternKind;
  label: string;
  text: string;
  start: number;
  end: number;
}

/**
 * pdfcraft-main/crates/redact/src/patterns.rs `spaceless(c)`:
 * 띄어쓰기 없이 주소/번호에 바로 붙어 쓰이는 스크립트(한글, 한자, 일본어, 태국어 등)는
 * 이메일이나 번호의 일부로 취급하지 않도록 경계 문자로 분리합니다.
 */
export function isSpacelessScriptChar(ch: string): boolean {
  if (!ch) return false;
  const code = ch.codePointAt(0) || 0;
  return (
    (code >= 0x0e00 && code <= 0x0eff) ||
    (code >= 0x1000 && code <= 0x109f) ||
    (code >= 0x1100 && code <= 0x11ff) ||
    (code >= 0x1780 && code <= 0x17ff) ||
    (code >= 0x2e80 && code <= 0x9fff) ||
    (code >= 0xa960 && code <= 0xa97f) ||
    (code >= 0xac00 && code <= 0xd7ff) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xff00 && code <= 0xffef) ||
    (code >= 0x20000 && code <= 0x3ffff)
  );
}

/**
 * pdfcraft-main/crates/redact/src/patterns.rs `luhn(digits)`:
 * 신용카드 번호 mod-10 Luhn 체크섬 검증 (13~19자리)
 */
export function isValidLuhn(rawDigits: string): boolean {
  const digits = rawDigits.replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  const len = digits.length;
  for (let i = 0; i < len; i++) {
    let d = Number(digits[len - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum > 0 && sum % 10 === 0;
}

function isAddressChar(ch: string): boolean {
  if (!ch) return false;
  if (/^[a-zA-Z0-9]$/.test(ch)) return true;
  if (isSpacelessScriptChar(ch)) return false;
  return /^\p{L}|\p{N}$/u.test(ch);
}

function isValidKoreanRrnOrUsSsn(text: string): boolean {
  const clean = text.trim();
  // 1) 한국 주민등록번호: YYMMDD-[1-8]XXXXXX
  const rrnMatch = /^(\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])[- ]?[1-8]\d{6}$/.exec(clean);
  if (rrnMatch) {
    const mm = Number(rrnMatch[2]);
    const dd = Number(rrnMatch[3]);
    const maxDays = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    return dd <= maxDays[mm - 1];
  }
  // 2) US SSN: AAA-GG-SSSS (pdfcraft patterns.rs rules: area != 000/666/9xx, group != 00, serial != 0000)
  const ssnMatch = /^(\d{3})[- ](\d{2})[- ](\d{4})$/.exec(clean);
  if (ssnMatch) {
    const area = Number(ssnMatch[1]);
    const group = Number(ssnMatch[2]);
    const serial = Number(ssnMatch[3]);
    if (area === 0 || area === 666 || area >= 900) return false;
    if (group === 0 || serial === 0) return false;
    return true;
  }
  return false;
}

/**
 * 텍스트 내에서 지정한 민감정보 패턴(전화번호, 이메일, 신용카드, 주민등록번호/SSN, 날짜)을 정밀 탐지합니다.
 * 한글 조사나 단어가 공백 없이 붙어 있어도(예: "문의:admin@company.co.kr입니다") 민감정보 구간만 정확히 추출합니다.
 */
export function findSensitivePatternsInText(
  text: string,
  kinds: RedactionPatternKind[] = ['phone', 'email', 'credit-card', 'ssn']
): SensitivePatternMatch[] {
  if (!text) return [];
  const kindSet = new Set<RedactionPatternKind>(kinds);
  const matches: SensitivePatternMatch[] = [];

  const addCandidate = (kind: RedactionPatternKind, start: number, end: number) => {
    if (end <= start) return;
    matches.push({
      kind,
      label: REDACTION_PATTERN_LABELS[kind],
      text: text.slice(start, end),
      start,
      end,
    });
  };

  // 1. 이메일 주소 (한글/CJK 무공백 경계 분리 지원)
  if (kindSet.has('email')) {
    const chars = Array.from(text);
    const isLocal = (c: string) => isAddressChar(c) || '._%+-'.includes(c);
    let idx = 0;
    let charOffset = 0;
    const offsets: number[] = [];
    for (const c of chars) {
      offsets.push(charOffset);
      charOffset += c.length;
    }
    offsets.push(charOffset);

    while (idx < chars.length) {
      if (!isLocal(chars[idx]) || (idx > 0 && isLocal(chars[idx - 1]))) {
        idx++;
        continue;
      }
      let j = idx;
      let hasAddrChar = false;
      while (j < chars.length && isLocal(chars[j])) {
        if (isAddressChar(chars[j])) hasAddrChar = true;
        j++;
      }
      if (chars[j] === '@' && hasAddrChar) {
        const d0 = j + 1;
        let k = d0;
        while (
          k < chars.length &&
          (isAddressChar(chars[k]) ||
            chars[k] === '-' ||
            (chars[k] === '.' && k + 1 < chars.length && isAddressChar(chars[k + 1])))
        ) {
          k++;
        }
        const domain = chars.slice(d0, k).join('');
        const dotParts = domain.split('.');
        const tld = dotParts[dotParts.length - 1] || '';
        if (dotParts.length >= 2 && tld.length >= 2 && /^[^\d_]+$/.test(tld)) {
          addCandidate('email', offsets[idx], offsets[k]);
          idx = k;
          continue;
        }
      }
      idx++;
    }
  }

  // 2. 신용카드 번호 (13~19자리 + Luhn 체크섬 통과)
  if (kindSet.has('credit-card')) {
    const ccRegex = /(?<!\d)(?:\d[ -]?){13,19}(?!\d)/g;
    let m: RegExpExecArray | null;
    while ((m = ccRegex.exec(text)) !== null) {
      const raw = m[0].trim();
      const start = m.index + m[0].indexOf(raw);
      const end = start + raw.length;
      if (isValidLuhn(raw)) {
        addCandidate('credit-card', start, end);
      }
    }
  }

  // 3. 주민등록번호 / SSN
  if (kindSet.has('ssn')) {
    const rrnSsnRegex =
      /(?<!\d)(?:\d{6}[- ][1-8]\d{6}|\d{3}[- ]\d{2}[- ]\d{4})(?!\d)/g;
    let m: RegExpExecArray | null;
    while ((m = rrnSsnRegex.exec(text)) !== null) {
      const raw = m[0];
      if (isValidKoreanRrnOrUsSsn(raw)) {
        addCandidate('ssn', m.index, m.index + raw.length);
      }
    }
  }

  // 4. 전화번호 (한국 휴대폰/지역번호 · 국제 E.164 · 북미 NANP)
  if (kindSet.has('phone')) {
    const phoneRegex =
      /(?<!\d)(?:\+\d{1,3}[ -]?\(?\d{1,4}\)?[ -]?\d{3,4}[ -]?\d{4}|0\d{1,2}[ -.)]+\d{3,4}[ -.]+\d{4}|\(\d{2,3}\)[ -]?\d{3,4}[ -.]\d{4})(?!\d)/g;
    let m: RegExpExecArray | null;
    while ((m = phoneRegex.exec(text)) !== null) {
      const raw = m[0];
      if (!isValidKoreanRrnOrUsSsn(raw) && !isValidLuhn(raw)) {
        addCandidate('phone', m.index, m.index + raw.length);
      }
    }
  }

  // 5. 날짜
  if (kindSet.has('date')) {
    const dateRegex =
      /(?<!\d)(?:(?:19|20)\d{2}[-./년 ]\s*(?:0?[1-9]|1[0-2])[-./월 ]\s*(?:0?[1-9]|[12]\d|3[01])일?|(?:0?[1-9]|1[0-2])[/-](?:0?[1-9]|[12]\d|3[01])[/-](?:19|20)\d{2})(?!\d)/g;
    let m: RegExpExecArray | null;
    while ((m = dateRegex.exec(text)) !== null) {
      addCandidate('date', m.index, m.index + m[0].length);
    }
  }

  // 시작 위치 순 정렬 및 겹치는 구간 중복 제거 (더 구체적이거나 긴 매칭 우선)
  matches.sort((a, b) =>
    a.start !== b.start ? a.start - b.start : b.end - b.start - (a.end - a.start)
  );
  const deduped: SensitivePatternMatch[] = [];
  for (const cur of matches) {
    const prev = deduped[deduped.length - 1];
    if (prev && cur.start < prev.end) {
      continue;
    }
    deduped.push(cur);
  }
  return deduped;
}

/**
 * 페이지 내 민감정보 패턴을 찾아 해당 단어 위치에 영구 먹칠(PdfRedactionRect) 사각형 목록을 자동 생성합니다.
 */
export function buildPatternRedactionRectsForPage(
  page: Partial<PdfPageData> | null | undefined,
  pageNumber: number,
  kinds: RedactionPatternKind[] = ['phone', 'email', 'credit-card', 'ssn'],
  pageWidth = DEFAULT_PDF_UI_WIDTH,
  pageHeight = DEFAULT_PDF_UI_HEIGHT
): {
  redactions: PdfRedactionRect[];
  matches: SensitivePatternMatch[];
} {
  if (!page) return { redactions: [], matches: [] };
  const redactions: PdfRedactionRect[] = [];
  const allMatches: SensitivePatternMatch[] = [];

  const pushRect = (x: number, y: number, w: number, h: number, match: SensitivePatternMatch) => {
    const clampedX = Math.max(0, Math.min(pageWidth - 8, Math.round(x)));
    const clampedY = Math.max(0, Math.min(pageHeight - 8, Math.round(y)));
    const clampedW = Math.max(12, Math.min(pageWidth - clampedX, Math.round(w)));
    const clampedH = Math.max(10, Math.min(pageHeight - clampedY, Math.round(h)));
    redactions.push({
      id: `rdct_pat_${Date.now()}_${redactions.length}_${Math.random().toString(36).substring(2, 6)}`,
      pageIndex: pageNumber,
      x: clampedX,
      y: clampedY,
      width: clampedW,
      height: clampedH,
      nx: clampedX / Math.max(1, pageWidth),
      ny: clampedY / Math.max(1, pageHeight),
      nw: clampedW / Math.max(1, pageWidth),
      nh: clampedH / Math.max(1, pageHeight),
      reason: `PATTERN:${match.kind}`,
    });
    allMatches.push(match);
  };

  // 1) 2D 스팬(textItems)이 있는 경우 스팬 내 부분 위치 비율로 정밀 박스 산출
  if (Array.isArray(page.textItems) && page.textItems.length > 0) {
    for (const sp of page.textItems) {
      if (!sp || !sp.text) continue;
      const found = findSensitivePatternsInText(sp.text, kinds);
      if (found.length === 0) continue;
      const totalUnits = Math.max(1, estimateVisualUnits(sp.text));
      const baseX = sp.nx * pageWidth;
      const baseY = sp.ny * pageHeight;
      const baseW = Math.max(8, sp.nw * pageWidth);
      const baseH = Math.max(12, sp.nh * pageHeight);

      for (const m of found) {
        const prefixUnits = estimateVisualUnits(sp.text.slice(0, m.start)) - (m.start === 0 ? 1 : 0);
        const matchUnits = estimateVisualUnits(m.text);
        const rx = baseX + (Math.max(0, prefixUnits) / totalUnits) * baseW;
        const rw = Math.max(16, (matchUnits / totalUnits) * baseW);
        pushRect(rx, baseY, rw, baseH, m);
      }
    }
    return { redactions, matches: allMatches };
  }

  // 2) 텍스트 레이아웃 시트(title, subtitle, content) 기준 좌표 산출
  const padX = 48;
  const contentMaxW = Math.max(200, pageWidth - padX * 2);
  let cursorY = 82;

  const scanWrappedBlock = (blockText: string, maxUnits: number, lineHeight: number) => {
    const lines = wrapEstimatedLines(blockText, maxUnits);
    for (const ln of lines) {
      if (ln && ln.trim()) {
        const found = findSensitivePatternsInText(ln, kinds);
        if (found.length > 0) {
          const totalUnits = Math.max(1, estimateVisualUnits(ln));
          const approxW = Math.min(contentMaxW, Math.max(60, totalUnits * 8.4));
          for (const m of found) {
            const prefixUnits = m.start === 0 ? 0 : estimateVisualUnits(ln.slice(0, m.start));
            const matchUnits = estimateVisualUnits(m.text);
            const rx = padX + (prefixUnits / totalUnits) * approxW;
            const rw = Math.max(16, (matchUnits / totalUnits) * approxW);
            pushRect(rx, cursorY, rw, lineHeight, m);
          }
        }
      }
      cursorY += lineHeight;
    }
  };

  scanWrappedBlock(typeof page.title === 'string' ? page.title : '', 44, 32);
  cursorY += 8;
  if (page.subtitle) {
    scanWrappedBlock(page.subtitle, 70, 22);
    cursorY += 16;
  } else {
    cursorY += 16;
  }
  cursorY += 26;
  scanWrappedBlock(typeof page.content === 'string' ? page.content : '', 72, 26);

  return { redactions, matches: allMatches };
}

// ============================================================================
// pdfcraft-main/crates/audit/src/lib.rs 기반:
// 위장 먹칠(Faux Redaction — 어두운 도형/펜으로 텍스트만 덮어 실제 텍스트가 추출 가능한 상태) 보안 감사
// ============================================================================

export interface FauxRedactionAuditFinding {
  pageNumber: number;
  kind: 'covered-text' | 'unapplied-mark';
  sourceStrokeId?: string;
  rect: PixelRect;
  coveredText: string;
  suggestedRedactionRect: PdfRedactionRect;
}

function parseHexToRelativeLuminance(colorHex?: string): number {
  const clean = (colorHex || '#000000').replace(/^#/, '').trim();
  let r = 0;
  let g = 0;
  let b = 0;
  if (clean.length === 3) {
    r = parseInt(clean[0] + clean[0], 16) / 255;
    g = parseInt(clean[1] + clean[1], 16) / 255;
    b = parseInt(clean[2] + clean[2], 16) / 255;
  } else if (clean.length >= 6) {
    r = parseInt(clean.slice(0, 2), 16) / 255;
    g = parseInt(clean.slice(2, 4), 16) / 255;
    b = parseInt(clean.slice(4, 6), 16) / 255;
  }
  const toLinear = (c: number) =>
    Number.isNaN(c) ? 0 : c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

/**
 * WCAG 명도 대비 계산 (어두운 텍스트 #0F172A 대비 덮개 색상의 대비율이 3.0 미만이면 위장 먹칠 후보)
 */
export function computeWcagContrastWithDarkText(coverColorHex?: string): number {
  const lumCover = parseHexToRelativeLuminance(coverColorHex);
  const lumText = parseHexToRelativeLuminance('#0F172A');
  const lighter = Math.max(lumCover, lumText);
  const darker = Math.min(lumCover, lumText);
  return (lighter + 0.05) / (darker + 0.05);
}

function strokeToCoverRect(stroke: FreeHandStroke): PixelRect | null {
  if (!stroke) return null;
  if (computeWcagContrastWithDarkText(stroke.color) >= REDACTION_WCAG_CONTRAST_LIMIT) {
    return null; // 밝은 형광펜(노랑·연두 등)은 텍스트를 가리지 않으므로 제외
  }
  const strokeW = stroke.width || 4;
  if (stroke.shapeStart && stroke.shapeEnd && (stroke.shapeType === 'rect' || stroke.tool === 'shape')) {
    const x = Math.min(stroke.shapeStart.x, stroke.shapeEnd.x);
    const y = Math.min(stroke.shapeStart.y, stroke.shapeEnd.y);
    const width = Math.abs(stroke.shapeEnd.x - stroke.shapeStart.x);
    const height = Math.abs(stroke.shapeEnd.y - stroke.shapeStart.y);
    if (width >= 12 && height >= 8) {
      return { x, y, width, height };
    }
  }
  if (!Array.isArray(stroke.points) || stroke.points.length < 2) return null;
  if (strokeW < 10) return null; // 일반 얇은 필기는 제외, 굵은 마스킹 스트로크만 검사
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const pt of stroke.points) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }
  const half = strokeW / 2;
  const width = maxX - minX + strokeW;
  const height = maxY - minY + strokeW;
  if (width < 14 || height < 8) return null;
  return { x: Math.max(0, minX - half), y: Math.max(0, minY - half), width, height };
}

/**
 * 문서 내에 정식 먹칠(PdfRedactionRect)이 아닌 어두운 사각형 도형이나 굵은 검은 펜으로
 * 텍스트 위를 덮어놔서 화면상으로는 가려진 것처럼 보이지만 실제로는 검색·복사에서 텍스트가 노출되는
 * '위장 먹칠(Faux Redaction)'을 감사(Audit)합니다.
 */
export function auditPdfFauxRedactions(
  note: Pick<Note, 'pdfPages' | 'strokes' | 'pdfRedactions' | 'pageOverlays'>,
  pageWidth = DEFAULT_PDF_UI_WIDTH,
  pageHeight = DEFAULT_PDF_UI_HEIGHT
): FauxRedactionAuditFinding[] {
  const pages = Array.isArray(note.pdfPages) ? note.pdfPages : [];
  const strokes = Array.isArray(note.strokes) ? note.strokes : [];
  if (pages.length === 0 || strokes.length === 0) return [];

  const findings: FauxRedactionAuditFinding[] = [];

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const pageNumber = page?.pageNumber || i + 1;
    const pageStrokes = strokes.filter((s) => (s.pageIndex || 1) === pageNumber);
    if (pageStrokes.length === 0) continue;

    // 정식 먹칠이 적용된 이후에도 여전히 남아 있는 추출 가능 텍스트를 기준으로 검사
    const unredacted = getUnredactedPdfPageText(
      page,
      pageNumber,
      note.pdfRedactions,
      note.pageOverlays,
      pageWidth,
      pageHeight
    );

    for (const st of pageStrokes) {
      const coverRect = strokeToCoverRect(st);
      if (!coverRect) continue;

      const beforeText = [unredacted.title, unredacted.subtitle, unredacted.content]
        .filter(Boolean)
        .join('\n');
      if (!beforeText.trim()) continue;

      // 만약 이 coverRect가 정식 먹칠이었다면 제거되었을 단어들을 비교 추출
      const simulatedRedaction: PdfRedactionRect = {
        id: `sim_${st.id}`,
        pageIndex: pageNumber,
        x: Math.round(coverRect.x),
        y: Math.round(coverRect.y),
        width: Math.round(coverRect.width),
        height: Math.round(coverRect.height),
        nx: coverRect.x / Math.max(1, pageWidth),
        ny: coverRect.y / Math.max(1, pageHeight),
        nw: coverRect.width / Math.max(1, pageWidth),
        nh: coverRect.height / Math.max(1, pageHeight),
        reason: 'FAUX_REDACTION_AUDIT',
      };

      const afterSimulated = getUnredactedPdfPageText(
        page,
        pageNumber,
        [...(note.pdfRedactions || []), simulatedRedaction],
        note.pageOverlays,
        pageWidth,
        pageHeight
      );
      const afterText = [afterSimulated.title, afterSimulated.subtitle, afterSimulated.content]
        .filter(Boolean)
        .join('\n');

      if (afterText !== beforeText) {
        const beforeWords = beforeText.split(/\s+/).filter(Boolean);
        const afterWordSet = new Set(afterText.split(/\s+/).filter(Boolean));
        const coveredWords = beforeWords.filter((w) => !afterWordSet.has(w));
        const coveredText = (coveredWords.join(' ') || '가려진 텍스트').trim();

        findings.push({
          pageNumber,
          kind: 'covered-text',
          sourceStrokeId: st.id,
          rect: coverRect,
          coveredText,
          suggestedRedactionRect: {
            ...simulatedRedaction,
            id: `rdct_audit_${Date.now()}_${findings.length}`,
          },
        });
      }
    }
  }

  return findings;
}
