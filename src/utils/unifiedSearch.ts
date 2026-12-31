import {
  ExcerptBlock,
  Note,
  PdfSourceLink,
  SmartBoardDefinition,
  SmartBoardQuery,
} from '../types/note';
import { getSampleDocumentForNote } from '../constants/sampleDocuments';
import {
  getEffectiveLockState,
  getNormalizedExcerptBlocks,
  getPrimaryPdfSourceLink,
  PdfSourceLinkStatus,
  resolvePdfSourceLink,
} from './pdfSourceLink';
import { getUnredactedNotePdfPages, getUnredactedTextBoxes, getPageRedactionRects } from './pdfRedaction';
import { SearchResultCategory } from '../store/useNoteStore';

export type NoteSearchMatchLocation =
  | '제목'
  | '본문'
  | '사진 OCR'
  | 'PDF'
  | '발췌'
  | '체크리스트'
  | '태그';

export interface NoteSearchMatchDetail {
  matched: boolean;
  displayTitle: string;
  matchLocation: NoteSearchMatchLocation | null;
  snippet: string;
  pageNumber?: number;
  isLocked: boolean;
  isOnboardingSample: boolean;
  score: number;
}

export interface IndexedSearchMatch {
  key: string;
  note: Note;
  category: Exclude<SearchResultCategory, 'all'>;
  field:
    | 'title'
    | 'content'
    | 'checklist'
    | 'tag'
    | 'audio'
    | 'pdf_page'
    | 'textbox'
    | 'comment'
    | 'excerpt_block';
  matchLocationLabel?: NoteSearchMatchLocation;
  isOnboardingSample?: boolean;
  documentName: string;
  snippet: string;
  pageNumber?: number;
  isLocked: boolean;
  sourceLinkStatus?: PdfSourceLinkStatus;
  sourceDocTitle?: string;
  sourceLink?: PdfSourceLink;
  excerptBlockId?: string;
  audioId?: string;
  audioTimestamp?: number;
  checklistItemId?: string;
  /** 검색 순위 가중치 점수 (제목 정확 일치 > 태그·발췌 > 주석 > 본문) */
  score: number;
}

export interface SearchScopeOptions {
  /** 특정 보드로 범위 제한 ('all' 또는 미지정이면 전체 보드) */
  boardId?: string;
  /** 보관된 메모(isArchived) 포함 여부 (기본값: true — 기존 호환 유지, false로 지정 시 보관 메모 제외) */
  includeArchived?: boolean;
  /** 온보딩 예시 메모(isOnboardingSample) 포함 여부 (기본값: true — 기존 호환 유지, false로 지정 시 제외) */
  includeOnboardingSamples?: boolean;
  /** 스마트 보드 조건 함께 적용 */
  smartBoardQuery?: SmartBoardQuery | null;
}

const BUILT_IN_SAMPLE_NOTE_IDS = new Set([
  'note-welcome-1',
  'note-checklist-demo',
  'note-pdf-demo',
  'note-canvas-demo',
  'note-long-text-2',
]);

export function isOnboardingSampleNote(note?: Partial<Note> | null): boolean {
  if (!note) return false;
  if (note.isOnboardingSample === true) return true;
  if (note.isOnboardingSample === false) return false;
  if (note.id && BUILT_IN_SAMPLE_NOTE_IDS.has(note.id)) return true;
  if (Array.isArray(note.tags) && note.tags.includes('앱둘러보기')) return true;
  return false;
}

const CHOSEONG_LIST = [
  'ㄱ',
  'ㄲ',
  'ㄴ',
  'ㄷ',
  'ㄸ',
  'ㄹ',
  'ㅁ',
  'ㅂ',
  'ㅃ',
  'ㅅ',
  'ㅆ',
  'ㅇ',
  'ㅈ',
  'ㅉ',
  'ㅊ',
  'ㅋ',
  'ㅌ',
  'ㅍ',
  'ㅎ',
];

function asString(val: unknown): string {
  return typeof val === 'string' ? val : '';
}

/**
 * pdfcraft-main/crates/render/src/text.rs `fold_case` + 한국어 유니코드 정규화(NFC):
 * - 터키어/아제르바이잔어 점 있는/없는 I (`İ` U+0130, `ı` U+0131) -> `i`
 * - 그리스어 어말/일반 시그마 (`Σ`, `σ`, `ς`) -> `σ`
 * - 소프트 하이픈(\u00ad) 제거 및 NFC 소문자 정규화
 */
export function normalizeKoreanText(str: string): string {
  const nfc = asString(str).normalize('NFC').replace(/\u00ad/g, '');
  let out = '';
  for (let i = 0; i < nfc.length; i++) {
    const ch = nfc[i];
    if (ch === 'I' || ch === 'i' || ch === '\u0130' || ch === '\u0131') {
      out += 'i';
    } else if (ch === 'Σ' || ch === 'σ' || ch === 'ς') {
      out += 'σ';
    } else {
      out += ch.toLowerCase();
    }
  }
  return out;
}

/**
 * 한글 음절 문자열에서 초성 문자열을 추출합니다 (예: '운영체제' -> 'ㅇㅇㅊㅈ').
 */
export function extractHangulChoseong(str: string): string {
  const norm = asString(str).normalize('NFC');
  let out = '';
  for (let i = 0; i < norm.length; i++) {
    const code = norm.charCodeAt(i);
    if (code >= 0xac00 && code <= 0xd7a3) {
      const choIdx = Math.floor((code - 0xac00) / 588);
      out += CHOSEONG_LIST[choIdx] || norm[i];
    } else {
      out += norm[i].toLowerCase();
    }
  }
  return out;
}

/**
 * 제목이 비어 있는 메모도 본문 첫 줄/체크리스트 첫 항목/PDF 이름으로 일관되게 식별되도록 표시 제목을 반환합니다.
 * 잠긴 메모는 본문이나 체크리스트 내용을 노출하지 않고 잠금 마스킹 제목을 유지합니다.
 */
export function getNoteDisplayTitle(
  note: Pick<Note, 'title' | 'pdfName' | 'content' | 'checklist' | 'isLocked'> | null | undefined,
  fallback = '제목 없음',
): string {
  if (!note) return fallback;
  const trimmedTitle = asString(note.title).trim();
  const trimmedPdf = asString(note.pdfName).trim();
  if (note.isLocked) {
    return trimmedTitle || trimmedPdf || '🔒 비밀번호로 보호된 메모';
  }
  if (trimmedTitle) return trimmedTitle;
  if (trimmedPdf) return trimmedPdf;

  const firstContentLine = asString(note.content)
    .split(/\r?\n/)
    .map((line) => line.replace(/^[#*\->\s]+/, '').trim())
    .find(Boolean);
  if (firstContentLine) {
    return firstContentLine.length > 48
      ? `${firstContentLine.slice(0, 47).trimEnd()}…`
      : firstContentLine;
  }

  if (Array.isArray(note.checklist)) {
    const firstItem = note.checklist.find(
      (item) => item && typeof item.text === 'string' && item.text.trim().length > 0,
    );
    if (firstItem) {
      const text = firstItem.text.trim();
      return text.length > 48 ? `${text.slice(0, 47).trimEnd()}…` : text;
    }
  }

  return fallback;
}

export function isChoseongOnlyToken(token: string): boolean {
  return /^[ㄱ-ㅎ]{2,}$/.test(token);
}

export function tokenizeSearchQuery(rawQuery: string): string[] {
  const norm = normalizeKoreanText(rawQuery).trim();
  if (!norm) return [];
  return norm.split(/\s+/).filter(Boolean);
}

/**
 * 단일 검색 토큰이 대상 문자열에 일치하는지 판별합니다.
 * - 기본 부분 문자열 일치
 * - 띄어쓰기 무시 일치 (예: '교착상태' <-> '교착 상태')
 * - allowChoseong=true(제목·태그)일 때 한글 초성 검색 지원 (예: 'ㅇㅇㅊㅈ' -> '운영체제')
 */
export function tokenMatchesText(
  rawText: string,
  token: string,
  allowChoseong = false
): { matched: boolean; exact: boolean; prefix: boolean; compactOrChoseong: boolean } {
  const text = normalizeKoreanText(rawText);
  if (!text || !token) {
    return { matched: false, exact: false, prefix: false, compactOrChoseong: false };
  }

  if (text === token) {
    return { matched: true, exact: true, prefix: true, compactOrChoseong: false };
  }
  if (text.includes(token)) {
    return {
      matched: true,
      exact: false,
      prefix: text.startsWith(token),
      compactOrChoseong: false,
    };
  }

  const compactText = text.replace(/-\s*\n\s*/g, '').replace(/\s+/g, '');
  const compactToken = token.replace(/-\s*\n\s*/g, '').replace(/\s+/g, '');
  if (compactToken.length >= 2 && compactText.includes(compactToken)) {
    return {
      matched: true,
      exact: compactText === compactToken,
      prefix: compactText.startsWith(compactToken),
      compactOrChoseong: true,
    };
  }

  if (allowChoseong && isChoseongOnlyToken(compactToken)) {
    const choseongText = extractHangulChoseong(rawText).replace(/\s+/g, '');
    if (choseongText.includes(compactToken)) {
      return {
        matched: true,
        exact: choseongText === compactToken,
        prefix: choseongText.startsWith(compactToken),
        compactOrChoseong: true,
      };
    }
  }

  return { matched: false, exact: false, prefix: false, compactOrChoseong: false };
}

/**
 * 여러 단어 검색(AND 조건)을 평가하고 일치 품질 점수를 계산합니다.
 */
export function evaluateTextSearchMatch(
  rawText: string,
  rawQuery: string,
  baseWeight: number,
  allowChoseong = false
): { matched: boolean; score: number } {
  const tokens = tokenizeSearchQuery(rawQuery);
  if (tokens.length === 0) return { matched: false, score: 0 };

  const fullQuery = normalizeKoreanText(rawQuery).trim();
  const fullCheck = tokenMatchesText(rawText, fullQuery, allowChoseong);

  let allTokensMatched = true;
  let exactCount = 0;
  let prefixCount = 0;
  let directCount = 0;

  for (const tok of tokens) {
    const res = tokenMatchesText(rawText, tok, allowChoseong);
    if (!res.matched) {
      allTokensMatched = false;
      break;
    }
    if (res.exact) exactCount++;
    if (res.prefix) prefixCount++;
    if (!res.compactOrChoseong) directCount++;
  }

  if (!fullCheck.matched && !allTokensMatched) {
    return { matched: false, score: 0 };
  }

  let score = baseWeight;
  if (fullCheck.exact) score += 160;
  else if (fullCheck.prefix) score += 90;
  else if (fullCheck.matched && !fullCheck.compactOrChoseong) score += 50;
  score += exactCount * 25 + prefixCount * 15 + directCount * 10;

  return { matched: true, score };
}

export function buildSentenceSnippet(text: string, q: string): string {
  const clean = asString(text).replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const normClean = normalizeKoreanText(clean);
  const tokens = tokenizeSearchQuery(q);
  const fullQ = normalizeKoreanText(q).trim();
  let idx = fullQ ? normClean.indexOf(fullQ) : -1;
  let matchLen = fullQ.length;
  if (idx < 0 && tokens.length > 0) {
    for (const tok of tokens) {
      const tIdx = normClean.indexOf(tok);
      if (tIdx >= 0) {
        idx = tIdx;
        matchLen = tok.length;
        break;
      }
    }
  }
  if (idx < 0) return clean.slice(0, 84);
  const start = Math.max(0, idx - 24);
  const end = Math.min(clean.length, idx + matchLen + 52);
  return (start > 0 ? '…' : '') + clean.slice(start, end) + (end < clean.length ? '…' : '');
}

export function splitHighlightSegments(
  text: string,
  query: string
): Array<{ text: string; highlight: boolean }> {
  const safeText = asString(text);
  const tokens = tokenizeSearchQuery(query).filter((t) => !isChoseongOnlyToken(t));
  if (tokens.length === 0) return [{ text: safeText, highlight: false }];

  // NFC 정규화 및 소프트 하이픈·제로폭 문자 제거 후에도 원본 UTF-16 인덱스가 밀리지 않도록 오프셋 맵 생성 (#039)
  let lowerText = '';
  const origStarts: number[] = [];
  const origEnds: number[] = [];
  let i = 0;
  while (i < safeText.length) {
    // 연속 분해형 한글(NFD) 등을 포함하는 그래핌/NFC 단위 처리를 위해 다음 기본 문자 전까지 묶음
    const cp = safeText.codePointAt(i)!;
    let end = i + (cp > 0xffff ? 2 : 1);
    while (end < safeText.length) {
      const nextCp = safeText.codePointAt(end)!;
      // 한글 자모(U+1161..U+11FF) 또는 결합 문자(U+0300..U+036F)는 앞 문자와 함께 정규화
      if (
        (nextCp >= 0x1161 && nextCp <= 0x11ff) ||
        (nextCp >= 0x0300 && nextCp <= 0x036f)
      ) {
        end += nextCp > 0xffff ? 2 : 1;
      } else {
        break;
      }
    }
    const cluster = safeText.slice(i, end);
    const normCluster = normalizeKoreanText(cluster);
    for (let k = 0; k < normCluster.length; k++) {
      origStarts.push(i);
      origEnds.push(end);
    }
    lowerText += normCluster;
    i = end;
  }

  const ranges: Array<[number, number]> = [];
  for (const tok of tokens) {
    let cursor = 0;
    while (cursor < lowerText.length) {
      const idx = lowerText.indexOf(tok, cursor);
      if (idx < 0) break;
      const endIdx = idx + tok.length;
      if (origStarts[idx] !== undefined && origEnds[endIdx - 1] !== undefined) {
        ranges.push([origStarts[idx], origEnds[endIdx - 1]]);
      }
      cursor = endIdx;
    }
  }
  if (ranges.length === 0) return [{ text: safeText, highlight: false }];

  ranges.sort((a, b) => (a[0] !== b[0] ? a[0] - b[0] : b[1] - a[1]));
  const merged: Array<[number, number]> = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (!last || r[0] > last[1]) {
      merged.push([r[0], r[1]]);
    } else {
      last[1] = Math.max(last[1], r[1]);
    }
  }

  const parts: Array<{ text: string; highlight: boolean }> = [];
  let pos = 0;
  for (const [start, end] of merged) {
    if (start > pos) {
      parts.push({ text: safeText.slice(pos, start), highlight: false });
    }
    parts.push({ text: safeText.slice(start, end), highlight: true });
    pos = end;
  }
  if (pos < safeText.length) {
    parts.push({ text: safeText.slice(pos), highlight: false });
  }
  return parts.length > 0 ? parts : [{ text: safeText, highlight: false }];
}

/**
 * 같은 PDF 페이지나 긴 본문 안에서 일치하는 개별 문단/구간들을 분리해 추출합니다.
 */
function extractMatchingSegmentsFromPage(
  pageTitle: string,
  pageSubtitle: string,
  pageContent: string,
  rawQuery: string
): string[] {
  const blocks = [
    pageTitle,
    pageSubtitle,
    ...asString(pageContent)
      .split(/\n+/)
      .map((l) => l.trim())
      .filter(Boolean),
  ].filter(Boolean);

  const tokens = tokenizeSearchQuery(rawQuery);
  if (tokens.length === 0) return [];

  const segmentMatches: string[] = [];
  for (const blk of blocks) {
    if (tokens.some((tok) => tokenMatchesText(blk, tok, false).matched)) {
      const snip = buildSentenceSnippet(blk, rawQuery);
      if (snip && !segmentMatches.includes(snip)) {
        segmentMatches.push(snip);
      }
    }
  }
  return segmentMatches;
}

/**
 * 전체 메모 · PDF 페이지 본문 · 발췌 스티커 · 주석(텍스트 상자/댓글)을 통합 검색합니다.
 * - 잠긴 메모 및 잠긴 PDF에서 발췌된 메모의 본문은 검색 결과에 노출하지 않습니다.
 * - PDF 먹칠(Redaction) 영역과 겹치는 문장 및 텍스트 상자는 검색 결과에서 제외합니다.
 * - 결과 개수를 임의로 8건으로 자르지 않고 전체 일치 항목을 반환합니다.
 */
export function buildUnifiedSearchMatches(
  notes: Note[],
  rawQuery: string,
  scopeOptions?: SearchScopeOptions
): IndexedSearchMatch[] {
  const q = normalizeKoreanText(rawQuery).trim();
  const tokens = tokenizeSearchQuery(rawQuery);
  if (!q || tokens.length === 0 || !Array.isArray(notes)) return [];

  const candidateNotes = scopeOptions?.smartBoardQuery
    ? filterNotesBySmartBoard(notes, scopeOptions.smartBoardQuery)
    : notes;

  const results: IndexedSearchMatch[] = [];

  for (const note of candidateNotes) {
    if (!note || note.isDeleted) continue;
    if (scopeOptions?.includeArchived === false && note.isArchived) continue;
    const isSample = isOnboardingSampleNote(note);
    if (scopeOptions?.includeOnboardingSamples === false && isSample) continue;
    if (
      scopeOptions?.boardId &&
      scopeOptions.boardId !== 'all' &&
      note.boardId !== scopeOptions.boardId
    ) {
      continue;
    }

    const noteTitle = asString(note.title);
    const notePdfName = asString(note.pdfName);
    const noteContent = asString(note.content);
    const safeTags = Array.isArray(note.tags)
      ? note.tags.filter((t): t is string => typeof t === 'string')
      : [];

    const excerptBlocks = getNormalizedExcerptBlocks(note);
    const primaryLink = getPrimaryPdfSourceLink(note);
    const isExcerpt = excerptBlocks.length > 0 || Boolean(primaryLink);
    const resolvedLink = primaryLink ? resolvePdfSourceLink(notes, primaryLink) : null;
    const lockState = getEffectiveLockState(notes, note);
    const docName = getNoteDisplayTitle(note);

    if (lockState.isProtected) {
      const lockedCategory: Exclude<SearchResultCategory, 'all'> = isExcerpt
        ? 'excerpt'
        : note.noteType === 'pdf' || Boolean(note.pdfPages?.length) || Boolean(notePdfName)
        ? 'pdf_text'
        : 'memo';

      const titleMatch = evaluateTextSearchMatch(noteTitle, rawQuery, 900, true);
      const tagMatch = evaluateTextSearchMatch(safeTags.join(' '), rawQuery, 700, true);

      if (noteTitle && titleMatch.matched) {
        results.push({
          key: `${note.id}_locked_title`,
          note,
          category: lockedCategory,
          field: 'title',
          matchLocationLabel: '제목',
          isOnboardingSample: isSample,
          documentName: docName,
          snippet:
            lockState.reason === 'source_pdf'
              ? '🔒 잠긴 PDF에서 발췌된 메모 (잠금 해제 후 확인)'
              : '🔒 비밀번호로 보호된 메모',
          isLocked: true,
          sourceLinkStatus: resolvedLink?.status,
          sourceDocTitle: resolvedLink?.docTitle,
          score: titleMatch.score,
        });
      } else if (safeTags.length > 0 && tagMatch.matched) {
        results.push({
          key: `${note.id}_locked_tag`,
          note,
          category: lockedCategory,
          field: 'tag',
          matchLocationLabel: '태그',
          isOnboardingSample: isSample,
          documentName: docName,
          snippet: `🔒 잠긴 메모 · 태그: #${safeTags.join(' #')}`,
          isLocked: true,
          sourceLinkStatus: resolvedLink?.status,
          sourceDocTitle: resolvedLink?.docTitle,
          score: tagMatch.score,
        });
      }
      continue;
    }

    const isPdf =
      note.noteType === 'pdf' ||
      Boolean(Array.isArray(note.pdfPages) && note.pdfPages.length > 0) ||
      Boolean(notePdfName);
    const fallbackSamplePages =
      isPdf && (!Array.isArray(note.pdfPages) || note.pdfPages.length === 0)
        ? getSampleDocumentForNote(noteTitle, notePdfName)?.pages || []
        : [];
    const safePdfPages = isPdf ? getUnredactedNotePdfPages(note, fallbackSamplePages) : [];

    // 1. PDF 문서 페이지별·구간별 본문 검색 (먹칠 문장 제외 · 같은 페이지 내 여러 일치 구간 개별 탐색)
    let matchedInPdfPages = false;
    for (let i = 0; i < safePdfPages.length; i++) {
      const p = safePdfPages[i];
      const pNum = p.pageNumber || i + 1;
      const pageFullText = [p.title, p.subtitle, p.content].filter(Boolean).join(' ');
      const pageEval = evaluateTextSearchMatch(pageFullText, rawQuery, 420, false);
      if (pageEval.matched) {
        matchedInPdfPages = true;
        const segments = extractMatchingSegmentsFromPage(
          p.title,
          p.subtitle,
          p.content,
          rawQuery
        );
        const emitList =
          segments.length > 0 ? segments.slice(0, 4) : [buildSentenceSnippet(pageFullText, rawQuery)];
        emitList.forEach((segSnippet, segIdx) => {
          results.push({
            key:
              segIdx === 0
                ? `${note.id}_pdfp_${pNum}`
                : `${note.id}_pdfp_${pNum}_seg_${segIdx + 1}`,
            note,
            category: 'pdf_text',
            field: 'pdf_page',
            matchLocationLabel: 'PDF',
            isOnboardingSample: isSample,
            documentName: (notePdfName || noteTitle || 'PDF 문서').replace(/\.pdf$/i, ''),
            pageNumber: pNum,
            snippet: segSnippet,
            isLocked: false,
            score: pageEval.score - segIdx * 5,
          });
        });
      }
    }

    // 2. PDF / 캔버스 자유 텍스트 상자 주석 검색 (먹칠 영역 텍스트 상자 제외)
    const unredactedTextBoxes = getUnredactedTextBoxes(
      note.textBoxes,
      note.pdfRedactions,
      note.pageOverlays
    );
    for (const tb of unredactedTextBoxes) {
      const tbEval = evaluateTextSearchMatch(tb.text, rawQuery, 520, false);
      if (tbEval.matched) {
        const pNum = tb.pageIndex || 1;
        results.push({
          key: `${note.id}_tb_${tb.id}`,
          note,
          category: 'annotation',
          field: 'textbox',
          matchLocationLabel: isPdf ? 'PDF' : '본문',
          isOnboardingSample: isSample,
          documentName: docName,
          pageNumber: pNum,
          snippet: `필기 텍스트 주석 · ${buildSentenceSnippet(tb.text, rawQuery)}`,
          isLocked: false,
          score: tbEval.score,
        });
      }
    }

    // 3. PDF 스레드 댓글 주석 검색
    if (Array.isArray(note.pdfComments) && note.pdfComments.length > 0) {
      for (const c of note.pdfComments) {
        if (!c || !Array.isArray(c.messages)) continue;
        const hitMsg = c.messages.find(
          (m) => evaluateTextSearchMatch(asString(m?.text), rawQuery, 500, false).matched
        );
        if (hitMsg) {
          const cmEval = evaluateTextSearchMatch(asString(hitMsg.text), rawQuery, 500, false);
          results.push({
            key: `${note.id}_cmnt_${c.id}`,
            note,
            category: 'annotation',
            field: 'comment',
            matchLocationLabel: 'PDF',
            isOnboardingSample: isSample,
            documentName: docName,
            pageNumber: c.pageIndex || 1,
            snippet: `스레드 댓글 · ${buildSentenceSnippet(asString(hitMsg.text), rawQuery)}`,
            isLocked: false,
            score: cmEval.score,
          });
        }
      }
    }

    // 4. 독립 발췌 블록(ExcerptBlock) 개별 구간 검색 (원문 텍스트 + 내 해석 + 질문 + 출처 문서명)
    let matchedInExcerptBlock = false;
    if (Array.isArray(note.excerptBlocks) && note.excerptBlocks.length > 0) {
      for (const blk of note.excerptBlocks) {
        if (!blk) continue;
        const blockLock = resolvePdfSourceLink(notes, blk.sourceLink);
        if (blockLock.status === 'locked') continue;
        const blockCombined = [
          blk.excerptText,
          blk.interpretation,
          blk.question,
          blk.sourceLink?.sourceDocName,
        ]
          .filter(Boolean)
          .join(' ');
        const blkEval = evaluateTextSearchMatch(
          blockCombined,
          rawQuery,
          blk.isImportant ? 690 : 660,
          false
        );
        if (blkEval.matched) {
          matchedInExcerptBlock = true;
          const summaryParts = [
            blk.excerptText ? `발췌: ${buildSentenceSnippet(blk.excerptText, rawQuery)}` : '',
            blk.interpretation ? `해석: ${buildSentenceSnippet(blk.interpretation, rawQuery)}` : '',
            blk.question ? `질문: ${buildSentenceSnippet(blk.question, rawQuery)}` : '',
          ].filter(Boolean);
          results.push({
            key: `${note.id}_excblk_${blk.id}`,
            note,
            category: 'excerpt',
            field: 'excerpt_block',
            matchLocationLabel: '발췌',
            isOnboardingSample: isSample,
            documentName: docName,
            pageNumber: blockLock.pageNumber || blk.sourceLink.fallbackPageNumber,
            snippet: summaryParts.join(' · ') || docName,
            isLocked: false,
            sourceLinkStatus: blockLock.status,
            sourceDocTitle: blockLock.docTitle,
            sourceLink: blk.sourceLink,
            excerptBlockId: blk.id,
            score: blkEval.score,
          });
        }
      }
    }

    if (matchedInPdfPages) continue;

    // 5. 일반 메모 / 발췌 스티커 / 체크리스트 / 태그 / 음성 / 목차
    const baseCategory: Exclude<SearchResultCategory, 'all'> = isExcerpt
      ? 'excerpt'
      : isPdf
      ? 'pdf_text'
      : 'memo';

    const canSearchNoteContent = !isPdf || safePdfPages.length === 0;
    const safeChecklist = Array.isArray(note.checklist) ? note.checklist : [];

    const titleEval = evaluateTextSearchMatch(noteTitle, rawQuery, 900, true);
    const tagEval = evaluateTextSearchMatch(safeTags.join(' '), rawQuery, 700, true);
    const contentEval = canSearchNoteContent
      ? evaluateTextSearchMatch(noteContent, rawQuery, isExcerpt ? 650 : 400, false)
      : { matched: false, score: 0 };
    const combinedNoteText = [
      noteTitle,
      safeTags.join(' '),
      canSearchNoteContent ? noteContent : '',
      safeChecklist.map((c) => asString(c?.text)).join(' '),
    ]
      .filter(Boolean)
      .join(' ');
    const multiWordNoteEval =
      tokens.length > 1
        ? evaluateTextSearchMatch(combinedNoteText, rawQuery, isExcerpt ? 630 : 390, true)
        : { matched: false, score: 0 };

    if (noteTitle && titleEval.matched) {
      results.push({
        key: `${note.id}_title`,
        note,
        category: baseCategory,
        field: 'title',
        matchLocationLabel: '제목',
        isOnboardingSample: isSample,
        documentName: docName,
        pageNumber: isPdf ? 1 : resolvedLink?.pageNumber || primaryLink?.fallbackPageNumber,
        snippet:
          canSearchNoteContent && contentEval.matched
            ? buildSentenceSnippet(noteContent, rawQuery)
            : noteTitle,
        isLocked: false,
        sourceLinkStatus: resolvedLink?.status,
        sourceDocTitle: resolvedLink?.docTitle,
        score: titleEval.score + (contentEval.matched ? 40 : 0),
      });
    } else if (safeTags.length > 0 && tagEval.matched) {
      results.push({
        key: `${note.id}_tag`,
        note,
        category: baseCategory,
        field: 'tag',
        matchLocationLabel: '태그',
        isOnboardingSample: isSample,
        documentName: docName,
        snippet: `태그: #${safeTags.join(' #')}`,
        isLocked: false,
        sourceLinkStatus: resolvedLink?.status,
        sourceDocTitle: resolvedLink?.docTitle,
        score: tagEval.score,
      });
    } else if (!matchedInExcerptBlock && canSearchNoteContent && noteContent && contentEval.matched) {
      results.push({
        key: `${note.id}_content`,
        note,
        category: baseCategory,
        field: 'content',
        matchLocationLabel: isExcerpt ? '발췌' : '본문',
        isOnboardingSample: isSample,
        documentName: docName,
        pageNumber: resolvedLink?.pageNumber || primaryLink?.fallbackPageNumber,
        snippet: buildSentenceSnippet(noteContent, rawQuery),
        isLocked: false,
        sourceLinkStatus: resolvedLink?.status,
        sourceDocTitle: resolvedLink?.docTitle,
        score: contentEval.score,
      });
    } else if (
      safeChecklist.some((c) => evaluateTextSearchMatch(asString(c?.text), rawQuery, 520, false).matched)
    ) {
      for (const item of safeChecklist) {
        const chkEval = evaluateTextSearchMatch(asString(item?.text), rawQuery, 520, false);
        if (chkEval.matched) {
          results.push({
            key: `${note.id}_check_${item.id}`,
            note,
            category: 'memo',
            field: 'checklist',
            matchLocationLabel: '체크리스트',
            isOnboardingSample: isSample,
            documentName: docName,
            snippet: `할 일: ${asString(item?.text)}`,
            isLocked: false,
            checklistItemId: item.id,
            score: chkEval.score,
          });
        }
      }
    } else if (Array.isArray(note.audioNotes) && note.audioNotes.length > 0) {
      let audioMatched = false;
      for (const a of note.audioNotes) {
        if (!a) continue;
        // 북마크/발화 구간 개별 탐색
        if (Array.isArray(a.bookmarks)) {
          for (const bm of a.bookmarks) {
            const bmEval = evaluateTextSearchMatch(asString(bm?.label), rawQuery, 540, false);
            if (bmEval.matched) {
              audioMatched = true;
              results.push({
                key: `${note.id}_audio_${a.id}_bm_${bm.id}`,
                note,
                category: 'memo',
                field: 'audio',
                matchLocationLabel: '본문',
                isOnboardingSample: isSample,
                documentName: docName,
                pageNumber: a.pageIndex,
                snippet: `음성 북마크 (${Math.floor((bm.time || 0) / 60)}:${String(
                  Math.floor((bm.time || 0) % 60)
                ).padStart(2, '0')}): ${asString(bm.label)}`,
                isLocked: false,
                audioId: a.id,
                audioTimestamp: bm.time,
                score: bmEval.score,
              });
            }
          }
        }
        const aText = `${asString(a.title)} ${asString(a.transcript)}`.trim();
        const aEval = evaluateTextSearchMatch(aText, rawQuery, 510, false);
        if (aEval.matched) {
          audioMatched = true;
          results.push({
            key: `${note.id}_audio_${a.id}`,
            note,
            category: 'memo',
            field: 'audio',
            matchLocationLabel: '본문',
            isOnboardingSample: isSample,
            documentName: docName,
            pageNumber: a.pageIndex,
            snippet: `음성 메모: ${
              asString(a.title) || buildSentenceSnippet(asString(a.transcript), rawQuery)
            }`,
            isLocked: false,
            audioId: a.id,
            score: aEval.score,
          });
        }
      }
      if (!audioMatched && !matchedInExcerptBlock && multiWordNoteEval.matched) {
        results.push({
          key: `${note.id}_multiword`,
          note,
          category: baseCategory,
          field: 'content',
          matchLocationLabel: '본문',
          isOnboardingSample: isSample,
          documentName: docName,
          snippet: buildSentenceSnippet(combinedNoteText, rawQuery),
          isLocked: false,
          score: multiWordNoteEval.score,
        });
      }
    } else if (notePdfName && evaluateTextSearchMatch(notePdfName, rawQuery, 820, true).matched) {
      const pdfNameEval = evaluateTextSearchMatch(notePdfName, rawQuery, 820, true);
      results.push({
        key: `${note.id}_pdf_name`,
        note,
        category: 'pdf_text',
        field: 'title',
        matchLocationLabel: 'PDF',
        isOnboardingSample: isSample,
        documentName: notePdfName.replace(/\.pdf$/i, ''),
        pageNumber: 1,
        snippet: `PDF 문서: ${notePdfName}`,
        isLocked: false,
        score: pdfNameEval.score,
      });
    } else if (
      Array.isArray(note.pdfOutline) &&
      note.pdfOutline.some((o) => evaluateTextSearchMatch(asString(o?.title), rawQuery, 600, true).matched)
    ) {
      const matchO = note.pdfOutline.find(
        (o) => evaluateTextSearchMatch(asString(o?.title), rawQuery, 600, true).matched
      );
      results.push({
        key: `${note.id}_outline`,
        note,
        category: 'pdf_text',
        field: 'title',
        matchLocationLabel: 'PDF',
        isOnboardingSample: isSample,
        documentName: docName,
        pageNumber: matchO?.pageNumber || 1,
        snippet: `PDF 목차: ${asString(matchO?.title)}`,
        isLocked: false,
        score: 600,
      });
    } else if (!matchedInExcerptBlock && multiWordNoteEval.matched) {
      results.push({
        key: `${note.id}_multiword`,
        note,
        category: baseCategory,
        field: 'content',
        matchLocationLabel: '본문',
        isOnboardingSample: isSample,
        documentName: docName,
        snippet: buildSentenceSnippet(combinedNoteText, rawQuery),
        isLocked: false,
        sourceLinkStatus: resolvedLink?.status,
        sourceDocTitle: resolvedLink?.docTitle,
        score: multiWordNoteEval.score,
      });
    }

    // 138 · 177: 첨부 이미지 내 OCR 추출 텍스트, 캡션, 대체 텍스트(altText) 통합 검색
    if (!lockState.isProtected && Array.isArray(note.images) && note.images.length > 0) {
      for (const img of note.images) {
        if (!img) continue;
        const imgSearchable = [
          asString(img.ocrText),
          asString(img.altText),
          asString(img.caption),
        ]
          .filter(Boolean)
          .join(' ');
        if (!imgSearchable) continue;
        const imgEval = evaluateTextSearchMatch(imgSearchable, rawQuery, 580, true);
        if (imgEval.matched) {
          results.push({
            key: `${note.id}_img_ocr_${img.id}`,
            note,
            category: baseCategory,
            field: 'content',
            matchLocationLabel: '사진 OCR',
            isOnboardingSample: isSample,
            documentName: docName,
            pageNumber: img.pageIndex || 1,
            snippet: `[이미지 OCR/설명] ${buildSentenceSnippet(imgSearchable, rawQuery)}`,
            isLocked: false,
            score: imgEval.score,
          });
        }
      }
    }
  }

  results.sort((a, b) =>
    b.score !== a.score
      ? b.score - a.score
      : (b.note.updatedAt || 0) - (a.note.updatedAt || 0)
  );
  return results;
}

export function countMatchesByCategory(
  matches: IndexedSearchMatch[]
): Record<SearchResultCategory, number> {
  const counts: Record<SearchResultCategory, number> = {
    all: matches.length,
    memo: 0,
    pdf_text: 0,
    excerpt: 0,
    annotation: 0,
  };
  for (const m of matches) {
    counts[m.category]++;
  }
  return counts;
}

export const BUILT_IN_SMART_BOARDS: SmartBoardDefinition[] = [
  {
    id: 'smart_weekly_pdf',
    name: '이번 주 정리할 자료',
    icon: 'FileText',
    description: '최근 7일 추가한 PDF 중 정리 미완료',
    isBuiltIn: true,
    query: {
      recentPdfDays: 7,
      unreviewedPdfOnly: true,
    },
  },
  {
    id: 'smart_exam_questions',
    name: '시험 전 질문',
    icon: 'HelpCircle',
    description: '미해결 질문이나 질문 발췌가 있는 메모',
    isBuiltIn: true,
    query: {
      hasUnresolvedQuestionsOnly: true,
    },
  },
  {
    id: 'smart_reread_excerpts',
    name: '다시 읽을 발췌',
    icon: 'BookOpen',
    description: '중요 표시가 있고 아직 복습하지 않은 발췌',
    isBuiltIn: true,
    query: {
      unreviewedImportantExcerptsOnly: true,
    },
  },
  {
    id: 'smart_pending_meetings',
    name: '처리할 회의록',
    icon: 'CheckSquare',
    description: '미완료 체크 항목이 있는 회의·할 일 메모',
    isBuiltIn: true,
    query: {
      hasUncompletedChecklist: true,
    },
  },
  {
    id: 'smart_unsorted_inbox',
    name: '정리 안 된 수집함',
    icon: 'Inbox',
    description: '보드·태그를 아직 지정하지 않은 수집 자료',
    isBuiltIn: true,
    query: {
      inboxOnly: true,
    },
  },
];

/**
 * 메모가 저장된 스마트 보드 조건에 부합하는지 실시간 판별합니다.
 * 메모는 원래 보드에 그대로 유지되며, 태그·상태가 바뀌면 스마트 보드 결과가 즉시 갱신됩니다.
 */
export function noteMatchesSmartBoardQuery(
  allNotes: Note[],
  note: Note,
  query: SmartBoardQuery,
  nowMs = Date.now()
): boolean {
  if (!note || note.isDeleted) return false;
  if (!query.includeArchived && note.isArchived) return false;

  if (query.boardId && query.boardId !== 'all' && note.boardId !== query.boardId) {
    return false;
  }

  if (query.color && note.color !== query.color) {
    return false;
  }

  if (query.onlyPinned && !note.isPinned) {
    return false;
  }

  if (query.onlyHasImages && (!Array.isArray(note.images) || note.images.length === 0)) {
    return false;
  }

  if (query.onlyChecklist && (!Array.isArray(note.checklist) || note.checklist.length === 0)) {
    return false;
  }

  const safeTags = Array.isArray(note.tags)
    ? note.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
    : [];

  if (Array.isArray(query.tags) && query.tags.length > 0) {
    const lowerNoteTags = new Set(safeTags.map((t) => normalizeKoreanText(t)));
    const hasAllTags = query.tags.every((reqTag) =>
      lowerNoteTags.has(normalizeKoreanText(reqTag.replace(/^#/, '')))
    );
    if (!hasAllTags) return false;
  }

  if (query.untaggedOnly && safeTags.length > 0) {
    return false;
  }

  if (query.inboxOnly) {
    if (note.isInbox === false) return false;
    const isUnsorted =
      Boolean(note.isInbox) ||
      note.boardId === 'inbox' ||
      !note.boardId ||
      safeTags.length === 0;
    if (!isUnsorted) return false;
  }

  if (query.hasUncompletedChecklist) {
    const hasOpenItem =
      Array.isArray(note.checklist) && note.checklist.some((item) => item && !item.completed);
    if (!hasOpenItem) return false;
  }

  if (typeof query.recentPdfDays === 'number' && query.recentPdfDays > 0) {
    const isPdf =
      note.noteType === 'pdf' ||
      Boolean(Array.isArray(note.pdfPages) && note.pdfPages.length > 0) ||
      Boolean(note.pdfName);
    if (!isPdf) return false;
    const cutoff = nowMs - query.recentPdfDays * 24 * 60 * 60 * 1000;
    const createdOrUpdated = Math.max(note.createdAt || 0, note.updatedAt || 0);
    if (createdOrUpdated < cutoff) return false;
    if (query.unreviewedPdfOnly && note.isSummaryReviewed) return false;
  } else if (query.unreviewedPdfOnly) {
    const isPdf =
      note.noteType === 'pdf' ||
      Boolean(Array.isArray(note.pdfPages) && note.pdfPages.length > 0) ||
      Boolean(note.pdfName);
    if (!isPdf || note.isSummaryReviewed) return false;
  }

  const blocks = getNormalizedExcerptBlocks(note);
  if (query.onlyWithExcerpts && blocks.length === 0) {
    return false;
  }

  if (query.unreviewedImportantExcerptsOnly) {
    const hasUnreviewedImportant = blocks.some(
      (blk) => Boolean(blk.isImportant) && !blk.reviewedAt
    );
    if (!hasUnreviewedImportant) return false;
  }

  if (query.hasUnresolvedQuestionsOnly) {
    const hasBlockQuestion = blocks.some(
      (blk) => Boolean(blk.question && blk.question.trim()) && !blk.reviewedAt
    );
    const hasOpenPdfComment =
      Array.isArray(note.pdfComments) && note.pdfComments.some((c) => c && !c.resolved);
    const hasQuestionTag = safeTags.some((t) =>
      ['질문', '시험', '의문', 'question', 'qna'].includes(normalizeKoreanText(t))
    );
    if (!hasBlockQuestion && !hasOpenPdfComment && !hasQuestionTag) {
      return false;
    }
  }

  if (query.searchQuery && query.searchQuery.trim()) {
    if (!noteMatchesSearchQuery(allNotes, note, query.searchQuery)) {
      return false;
    }
  }

  return true;
}

export function filterNotesBySmartBoard(
  allNotes: Note[],
  smartBoardOrQuery: SmartBoardDefinition | SmartBoardQuery,
  nowMs = Date.now()
): Note[] {
  const query =
    'query' in smartBoardOrQuery && smartBoardOrQuery.query
      ? smartBoardOrQuery.query
      : (smartBoardOrQuery as SmartBoardQuery);
  return allNotes.filter((n) => noteMatchesSmartBoardQuery(allNotes, n, query, nowMs));
}

/**
 * 단일 메모에 대해 검색어가 어디에서 일치했는지('제목' | '본문' | '사진 OCR' | 'PDF' | '발췌' | '체크리스트' | '태그')와
 * 스니펫·표시 제목(제목이 비었을 때 본문 첫 줄)을 정확히 반환하며, 잠긴 메모/먹칠 영역은 엄격히 제외합니다.
 */
export function findNoteSearchMatchDetails(
  allNotes: Note[],
  note: Note,
  rawQuery: string
): NoteSearchMatchDetail {
  const isSample = isOnboardingSampleNote(note);
  if (!note || note.isDeleted) {
    return {
      matched: false,
      displayTitle: getNoteDisplayTitle(note),
      matchLocation: null,
      snippet: '',
      isLocked: Boolean(note?.isLocked),
      isOnboardingSample: isSample,
      score: 0,
    };
  }

  const lockState = getEffectiveLockState(allNotes, note);
  const noteTitle = asString(note.title);
  const notePdfName = asString(note.pdfName);
  const noteContent = asString(note.content);
  const safeTags = Array.isArray(note.tags)
    ? note.tags.filter((t): t is string => typeof t === 'string')
    : [];

  const displayTitle = lockState.isProtected
    ? asString(note.title).trim() || asString(note.pdfName).trim() || '🔒 비밀번호로 보호된 메모'
    : getNoteDisplayTitle(note);

  const q = normalizeKoreanText(rawQuery).trim();
  const tokens = tokenizeSearchQuery(rawQuery);
  if (!q || tokens.length === 0) {
    return {
      matched: false,
      displayTitle,
      matchLocation: null,
      snippet: '',
      isLocked: lockState.isProtected,
      isOnboardingSample: isSample,
      score: 0,
    };
  }

  const titleEval = evaluateTextSearchMatch(noteTitle, rawQuery, 900, true);
  const tagEval = evaluateTextSearchMatch(safeTags.join(' '), rawQuery, 700, true);

  if (lockState.isProtected) {
    if (noteTitle && titleEval.matched) {
      return {
        matched: true,
        displayTitle,
        matchLocation: '제목',
        snippet:
          lockState.reason === 'source_pdf'
            ? '🔒 잠긴 PDF에서 발췌된 메모 (잠금 해제 후 확인)'
            : '🔒 비밀번호로 보호된 메모',
        isLocked: true,
        isOnboardingSample: isSample,
        score: titleEval.score,
      };
    }
    if (safeTags.length > 0 && tagEval.matched) {
      return {
        matched: true,
        displayTitle,
        matchLocation: '태그',
        snippet: `🔒 잠긴 메모 · 태그: #${safeTags.join(' #')}`,
        isLocked: true,
        isOnboardingSample: isSample,
        score: tagEval.score,
      };
    }
    return {
      matched: false,
      displayTitle,
      matchLocation: null,
      snippet: '',
      isLocked: true,
      isOnboardingSample: isSample,
      score: 0,
    };
  }

  const isPdf =
    note.noteType === 'pdf' ||
    Boolean(Array.isArray(note.pdfPages) && note.pdfPages.length > 0) ||
    Boolean(notePdfName);
  const fallbackSamplePages =
    isPdf && (!Array.isArray(note.pdfPages) || note.pdfPages.length === 0)
      ? getSampleDocumentForNote(noteTitle, notePdfName)?.pages || []
      : [];
  const safePdfPages = isPdf ? getUnredactedNotePdfPages(note, fallbackSamplePages) : [];
  const canSearchNoteContent = !isPdf || safePdfPages.length === 0;
  const contentEval = canSearchNoteContent
    ? evaluateTextSearchMatch(noteContent, rawQuery, 400, false)
    : { matched: false, score: 0 };

  if (noteTitle && titleEval.matched) {
    return {
      matched: true,
      displayTitle,
      matchLocation: '제목',
      snippet:
        canSearchNoteContent && contentEval.matched
          ? buildSentenceSnippet(noteContent, rawQuery)
          : noteTitle,
      pageNumber: isPdf ? 1 : undefined,
      isLocked: false,
      isOnboardingSample: isSample,
      score: titleEval.score + (contentEval.matched ? 40 : 0),
    };
  }

  if (safeTags.length > 0 && tagEval.matched) {
    return {
      matched: true,
      displayTitle,
      matchLocation: '태그',
      snippet: `태그: #${safeTags.join(' #')}`,
      isLocked: false,
      isOnboardingSample: isSample,
      score: tagEval.score,
    };
  }

  if (Array.isArray(note.excerptBlocks) && note.excerptBlocks.length > 0) {
    for (const blk of note.excerptBlocks) {
      if (!blk) continue;
      const blockLock = resolvePdfSourceLink(allNotes, blk.sourceLink);
      if (blockLock.status === 'locked') continue;
      const blockCombined = [
        blk.excerptText,
        blk.interpretation,
        blk.question,
        blk.sourceLink?.sourceDocName,
      ]
        .filter(Boolean)
        .join(' ');
      const blkEval = evaluateTextSearchMatch(blockCombined, rawQuery, blk.isImportant ? 690 : 660, false);
      if (blkEval.matched) {
        const matchedPart =
          [blk.excerptText, blk.interpretation, blk.question, blk.sourceLink?.sourceDocName].find(
            (part) => part && evaluateTextSearchMatch(part, rawQuery, 1, false).matched
          ) || blockCombined;
        return {
          matched: true,
          displayTitle,
          matchLocation: '발췌',
          snippet: buildSentenceSnippet(matchedPart, rawQuery),
          pageNumber: blockLock.pageNumber || blk.sourceLink?.fallbackPageNumber,
          isLocked: false,
          isOnboardingSample: isSample,
          score: blkEval.score,
        };
      }
    }
  }

  for (let i = 0; i < safePdfPages.length; i++) {
    const p = safePdfPages[i];
    const pNum = p.pageNumber || i + 1;
    const pageFullText = [p.title, p.subtitle, p.content].filter(Boolean).join(' ');
    const pageEval = evaluateTextSearchMatch(pageFullText, rawQuery, 420, false);
    if (pageEval.matched) {
      const segments = extractMatchingSegmentsFromPage(p.title, p.subtitle, p.content, rawQuery);
      return {
        matched: true,
        displayTitle,
        matchLocation: 'PDF',
        snippet: segments[0] || buildSentenceSnippet(pageFullText, rawQuery),
        pageNumber: pNum,
        isLocked: false,
        isOnboardingSample: isSample,
        score: pageEval.score,
      };
    }
  }

  if (notePdfName) {
    const pdfNameEval = evaluateTextSearchMatch(notePdfName, rawQuery, 820, true);
    if (pdfNameEval.matched) {
      return {
        matched: true,
        displayTitle,
        matchLocation: 'PDF',
        snippet: `PDF 문서: ${notePdfName}`,
        pageNumber: 1,
        isLocked: false,
        isOnboardingSample: isSample,
        score: pdfNameEval.score,
      };
    }
  }

  if (Array.isArray(note.pdfOutline)) {
    for (const o of note.pdfOutline) {
      const oEval = evaluateTextSearchMatch(asString(o?.title), rawQuery, 600, true);
      if (oEval.matched) {
        return {
          matched: true,
          displayTitle,
          matchLocation: 'PDF',
          snippet: `PDF 목차: ${asString(o?.title)}`,
          pageNumber: o?.pageNumber || 1,
          isLocked: false,
          isOnboardingSample: isSample,
          score: oEval.score,
        };
      }
    }
  }

  if (Array.isArray(note.images) && note.images.length > 0) {
    for (const img of note.images) {
      if (!img) continue;
      const fields = [asString(img.ocrText), asString(img.altText), asString(img.caption)].filter(Boolean);
      const joined = fields.join(' ');
      if (!joined) continue;
      const imgEval = evaluateTextSearchMatch(joined, rawQuery, 580, true);
      if (imgEval.matched) {
        const matchedText =
          fields.find((f) => evaluateTextSearchMatch(f, rawQuery, 1, true).matched) || joined;
        return {
          matched: true,
          displayTitle,
          matchLocation: '사진 OCR',
          snippet: buildSentenceSnippet(matchedText, rawQuery),
          pageNumber: img.pageIndex || 1,
          isLocked: false,
          isOnboardingSample: isSample,
          score: imgEval.score,
        };
      }
    }
  }

  if (Array.isArray(note.pageOverlays) && note.pageOverlays.length > 0) {
    for (const ov of note.pageOverlays) {
      if (!ov || ov.type !== 'image') continue;
      const pNum = ov.pageIndex || ov.page || 1;
      const redactions = getPageRedactionRects(pNum, note.pdfRedactions, note.pageOverlays);
      const isRedacted = redactions.some(
        (r) =>
          ov.x < r.x + r.width &&
          ov.x + ov.width > r.x &&
          ov.y < r.y + r.height &&
          ov.y + ov.height > r.y
      );
      if (isRedacted) continue;
      const ovText = [asString(ov.ocrText), asString(ov.altText)].filter(Boolean).join(' ');
      if (!ovText) continue;
      const ovEval = evaluateTextSearchMatch(ovText, rawQuery, 560, true);
      if (ovEval.matched) {
        return {
          matched: true,
          displayTitle,
          matchLocation: '사진 OCR',
          snippet: buildSentenceSnippet(ovText, rawQuery),
          pageNumber: pNum,
          isLocked: false,
          isOnboardingSample: isSample,
          score: ovEval.score,
        };
      }
    }
  }

  if (canSearchNoteContent && noteContent && contentEval.matched) {
    return {
      matched: true,
      displayTitle,
      matchLocation: '본문',
      snippet: buildSentenceSnippet(noteContent, rawQuery),
      isLocked: false,
      isOnboardingSample: isSample,
      score: contentEval.score,
    };
  }

  const unredactedTextBoxes = getUnredactedTextBoxes(
    note.textBoxes,
    note.pdfRedactions,
    note.pageOverlays
  );
  for (const tb of unredactedTextBoxes) {
    const tbEval = evaluateTextSearchMatch(tb.text, rawQuery, 520, false);
    if (tbEval.matched) {
      return {
        matched: true,
        displayTitle,
        matchLocation: isPdf ? 'PDF' : '본문',
        snippet: buildSentenceSnippet(tb.text, rawQuery),
        pageNumber: tb.pageIndex || 1,
        isLocked: false,
        isOnboardingSample: isSample,
        score: tbEval.score,
      };
    }
  }

  if (Array.isArray(note.pdfComments)) {
    for (const c of note.pdfComments) {
      if (!c || !Array.isArray(c.messages)) continue;
      for (const m of c.messages) {
        const msgText = asString(m?.text);
        const cmEval = evaluateTextSearchMatch(msgText, rawQuery, 500, false);
        if (cmEval.matched) {
          return {
            matched: true,
            displayTitle,
            matchLocation: 'PDF',
            snippet: buildSentenceSnippet(msgText, rawQuery),
            pageNumber: c.pageIndex || 1,
            isLocked: false,
            isOnboardingSample: isSample,
            score: cmEval.score,
          };
        }
      }
    }
  }

  if (Array.isArray(note.checklist)) {
    for (const item of note.checklist) {
      const chkText = asString(item?.text);
      const chkEval = evaluateTextSearchMatch(chkText, rawQuery, 520, false);
      if (chkEval.matched) {
        return {
          matched: true,
          displayTitle,
          matchLocation: '체크리스트',
          snippet: buildSentenceSnippet(chkText, rawQuery),
          isLocked: false,
          isOnboardingSample: isSample,
          score: chkEval.score,
        };
      }
    }
  }

  if (Array.isArray(note.audioNotes)) {
    for (const a of note.audioNotes) {
      if (!a) continue;
      if (Array.isArray(a.bookmarks)) {
        for (const bm of a.bookmarks) {
          const bmLabel = asString(bm?.label);
          const bmEval = evaluateTextSearchMatch(bmLabel, rawQuery, 540, false);
          if (bmEval.matched) {
            return {
              matched: true,
              displayTitle,
              matchLocation: '본문',
              snippet: buildSentenceSnippet(bmLabel, rawQuery),
              pageNumber: a.pageIndex,
              isLocked: false,
              isOnboardingSample: isSample,
              score: bmEval.score,
            };
          }
        }
      }
      const aText = `${asString(a.title)} ${asString(a.transcript)}`.trim();
      const aEval = evaluateTextSearchMatch(aText, rawQuery, 510, false);
      if (aEval.matched) {
        return {
          matched: true,
          displayTitle,
          matchLocation: '본문',
          snippet: buildSentenceSnippet(aText, rawQuery),
          pageNumber: a.pageIndex,
          isLocked: false,
          isOnboardingSample: isSample,
          score: aEval.score,
        };
      }
    }
  }

  if (tokens.length > 1) {
    const safeChecklist = Array.isArray(note.checklist) ? note.checklist : [];
    const safeExcerpts = (note.excerptBlocks || []).filter(
      (b) => b && resolvePdfSourceLink(allNotes, b.sourceLink).status !== 'locked'
    );
    const safeImgText = (note.images || [])
      .map((img) => [asString(img?.ocrText), asString(img?.altText), asString(img?.caption)].filter(Boolean).join(' '))
      .filter(Boolean)
      .join(' ');
    const allSearchableText = [
      noteTitle,
      notePdfName,
      safeTags.join(' '),
      canSearchNoteContent ? noteContent : '',
      ...safePdfPages.map((p) => [p.title, p.subtitle, p.content].filter(Boolean).join(' ')),
      ...safeChecklist.map((c) => asString(c?.text)),
      ...safeExcerpts.map((b) => [b.excerptText, b.interpretation, b.question].filter(Boolean).join(' ')),
      safeImgText,
    ]
      .filter(Boolean)
      .join(' ');
    const multiEval = evaluateTextSearchMatch(allSearchableText, rawQuery, 350, true);
    if (multiEval.matched) {
      return {
        matched: true,
        displayTitle,
        matchLocation: isPdf ? 'PDF' : safeExcerpts.length > 0 ? '발췌' : '본문',
        snippet: buildSentenceSnippet(allSearchableText, rawQuery),
        isLocked: false,
        isOnboardingSample: isSample,
        score: multiEval.score,
      };
    }
  }

  return {
    matched: false,
    displayTitle,
    matchLocation: null,
    snippet: '',
    isLocked: false,
    isOnboardingSample: isSample,
    score: 0,
  };
}

/**
 * GridView/CanvasView 필터링과 SearchBar/전체 검색 결과가 100% 동일한 기준(잠금 보호·PDF 먹칠 제외·한국어/초성/다중 단어)으로 일치하도록 보장하는 단일 판별 함수
 */
export function noteMatchesSearchQuery(
  allNotes: Note[],
  note: Note,
  rawQuery: string,
  options?: { includeOnboardingSamples?: boolean }
): boolean {
  if (options?.includeOnboardingSamples === false && isOnboardingSampleNote(note)) {
    return false;
  }
  const q = normalizeKoreanText(rawQuery).trim();
  const tokens = tokenizeSearchQuery(rawQuery);
  if (!q || tokens.length === 0) return true;
  if (!note || note.isDeleted) return false;

  const noteTitle = asString(note.title);
  const notePdfName = asString(note.pdfName);
  const noteContent = asString(note.content);
  const safeTags = Array.isArray(note.tags)
    ? note.tags.filter((t): t is string => typeof t === 'string')
    : [];

  const lockState = getEffectiveLockState(allNotes, note);
  const inTitle = evaluateTextSearchMatch(noteTitle, rawQuery, 900, true).matched;
  const inTags = evaluateTextSearchMatch(safeTags.join(' '), rawQuery, 700, true).matched;
  if (lockState.isProtected) {
    return inTitle || inTags;
  }

  if (inTitle || inTags) return true;

  const isPdf =
    note.noteType === 'pdf' ||
    Boolean(Array.isArray(note.pdfPages) && note.pdfPages.length > 0) ||
    Boolean(notePdfName);
  const fallbackSamplePages =
    isPdf && (!Array.isArray(note.pdfPages) || note.pdfPages.length === 0)
      ? getSampleDocumentForNote(noteTitle, notePdfName)?.pages || []
      : [];
  const safePdfPages = isPdf ? getUnredactedNotePdfPages(note, fallbackSamplePages) : [];

  if (
    (!isPdf || safePdfPages.length === 0) &&
    evaluateTextSearchMatch(noteContent, rawQuery, 400, false).matched
  ) {
    return true;
  }
  if (
    Array.isArray(note.checklist) &&
    note.checklist.some((c) => evaluateTextSearchMatch(asString(c?.text), rawQuery, 500, false).matched)
  ) {
    return true;
  }
  if (evaluateTextSearchMatch(notePdfName, rawQuery, 800, true).matched) return true;
  if (
    Array.isArray(note.pdfOutline) &&
    note.pdfOutline.some((o) => evaluateTextSearchMatch(asString(o?.title), rawQuery, 600, true).matched)
  ) {
    return true;
  }
  if (
    Array.isArray(note.audioNotes) &&
    note.audioNotes.some(
      (a) =>
        evaluateTextSearchMatch(
          `${asString(a?.title)} ${asString(a?.transcript)} ${(a?.bookmarks || [])
            .map((b) => asString(b?.label))
            .join(' ')}`,
          rawQuery,
          500,
          false
        ).matched
    )
  ) {
    return true;
  }

  if (
    Array.isArray(note.excerptBlocks) &&
    note.excerptBlocks.some((blk) => {
      if (!blk) return false;
      const resLink = resolvePdfSourceLink(allNotes, blk.sourceLink);
      if (resLink.status === 'locked') return false;
      return evaluateTextSearchMatch(
        [blk.excerptText, blk.interpretation, blk.question, blk.sourceLink?.sourceDocName]
          .filter(Boolean)
          .join(' '),
        rawQuery,
        650,
        false
      ).matched;
    })
  ) {
    return true;
  }

  const unredactedTextBoxes = getUnredactedTextBoxes(
    note.textBoxes,
    note.pdfRedactions,
    note.pageOverlays
  );
  if (
    unredactedTextBoxes.some((tb) => evaluateTextSearchMatch(tb.text, rawQuery, 520, false).matched)
  ) {
    return true;
  }

  if (
    Array.isArray(note.pdfComments) &&
    note.pdfComments.some(
      (c) =>
        Array.isArray(c?.messages) &&
        c.messages.some((m) => evaluateTextSearchMatch(asString(m?.text), rawQuery, 500, false).matched)
    )
  ) {
    return true;
  }

  if (
    safePdfPages.some((p) =>
      evaluateTextSearchMatch(
        [p.title, p.subtitle, p.content].filter(Boolean).join(' '),
        rawQuery,
        400,
        false
      ).matched
    )
  ) {
    return true;
  }

  if (
    Array.isArray(note.images) &&
    note.images.some((img) => {
      if (!img) return false;
      const imgSearchable = [asString(img.ocrText), asString(img.altText), asString(img.caption)]
        .filter(Boolean)
        .join(' ');
      return Boolean(imgSearchable) && evaluateTextSearchMatch(imgSearchable, rawQuery, 580, true).matched;
    })
  ) {
    return true;
  }

  if (tokens.length > 1) {
    const allSearchableText = [
      noteTitle,
      notePdfName,
      safeTags.join(' '),
      !isPdf || safePdfPages.length === 0 ? noteContent : '',
      ...safePdfPages.map((p) => [p.title, p.subtitle, p.content].filter(Boolean).join(' ')),
      ...(note.checklist || []).map((c) => asString(c?.text)),
      ...(note.excerptBlocks || []).map((b) =>
        [b?.excerptText, b?.interpretation, b?.question].filter(Boolean).join(' ')
      ),
      ...(note.images || []).map((img) =>
        [asString(img?.ocrText), asString(img?.altText), asString(img?.caption)].filter(Boolean).join(' ')
      ),
    ]
      .filter(Boolean)
      .join(' ');
    return evaluateTextSearchMatch(allSearchableText, rawQuery, 350, true).matched;
  }

  return false;
}
