import { ExcerptBlock, Note, PdfSourceLink } from '../types/note';
import { UI_MESSAGES } from '../constants/uiMessages';

export type PdfSourceLinkStatus =
  | 'linked'
  | 'locked'
  | 'ambiguous'
  | 'in_trash'
  | 'missing';

export interface ResolvedPdfSourceLink {
  status: PdfSourceLinkStatus;
  targetNote: Note | null;
  candidates: Note[];
  pageNumber: number;
  docTitle: string;
  statusLabel: string;
  statusMessage: string;
}

export interface PdfUsageBacklinkItem {
  note: Note;
  noteId: string;
  noteTitle: string;
  excerptBlock?: ExcerptBlock;
  excerptBlockId?: string;
  sourceLink: PdfSourceLink;
  resolvedPageNumber: number;
  excerptText: string;
  interpretation?: string;
  question?: string;
  imageUri?: string;
  isImportant?: boolean;
  isLocked?: boolean;
  createdAt: number;
}

export function normalizeSourceLinkFields(link: PdfSourceLink): PdfSourceLink {
  const fallbackPage =
    typeof link.fallbackPageNumber === 'number' && link.fallbackPageNumber >= 1
      ? link.fallbackPageNumber
      : typeof link.sourcePage === 'number' && link.sourcePage >= 1
      ? link.sourcePage
      : 1;
  return {
    ...link,
    sourceDocName: link.sourceDocName || link.sourcePdfName,
    sourcePageId: typeof link.sourcePageId === 'string' ? link.sourcePageId : '',
    fallbackPageNumber: fallbackPage,
    normRect: link.normRect || { x: 0.05, y: 0.05, width: 0.9, height: 0.25 },
    cropRect: link.cropRect || { x: 36, y: 50, width: 648, height: 250 },
  };
}

export function createExcerptBlock(params: {
  id?: string;
  excerptText?: string;
  imageUri?: string;
  interpretation?: string;
  question?: string;
  isImportant?: boolean;
  reviewedAt?: number;
  sourceLink: PdfSourceLink;
  createdAt?: number;
}): ExcerptBlock {
  const now = params.createdAt ?? Date.now();
  const normalizedLink = normalizeSourceLinkFields(params.sourceLink);
  return {
    id:
      params.id ||
      `excblk_${now}_${Math.random().toString(36).substring(2, 7)}`,
    excerptText: (params.excerptText ?? normalizedLink.excerptText ?? '').trim(),
    imageUri: params.imageUri,
    interpretation: params.interpretation?.trim() || undefined,
    question: params.question?.trim() || undefined,
    isImportant: Boolean(params.isImportant),
    reviewedAt: params.reviewedAt,
    sourceLink: {
      ...normalizedLink,
      id:
        normalizedLink.id ||
        `srclnk_${now}_${Math.random().toString(36).substring(2, 7)}`,
      excerptText: (params.excerptText ?? normalizedLink.excerptText ?? '').trim() || undefined,
    },
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * 메모 내 모든 발췌 블록을 표준 ExcerptBlock 배열로 반환합니다.
 * 기존 pdfSourceLinks만 있는 구형 발췌 메모도 자동으로 독립 블록 목록으로 정규화합니다.
 */
export function getNormalizedExcerptBlocks(note?: Note | null): ExcerptBlock[] {
  if (!note) return [];
  if (Array.isArray(note.excerptBlocks) && note.excerptBlocks.length > 0) {
    return note.excerptBlocks.map((b) => ({
      ...b,
      sourceLink: normalizeSourceLinkFields(b.sourceLink),
    }));
  }

  const legacyLinks: PdfSourceLink[] = [];
  if (Array.isArray(note.pdfSourceLinks) && note.pdfSourceLinks.length > 0) {
    for (const l of note.pdfSourceLinks) {
      if (l) legacyLinks.push(normalizeSourceLinkFields(l));
    }
  } else if (note.pdfSourceLink) {
    legacyLinks.push(normalizeSourceLinkFields(note.pdfSourceLink));
  }

  if (legacyLinks.length === 0) return [];

  return legacyLinks.map((lnk, idx) => {
    const matchedImg = Array.isArray(note.images) ? note.images[idx] : undefined;
    return {
      id: lnk.id || `${note.id}_legacy_exc_${idx + 1}`,
      excerptText:
        lnk.excerptText ||
        (legacyLinks.length === 1 ? (note.content || '').trim() : ''),
      imageUri: matchedImg?.uri,
      sourceLink: lnk,
      createdAt: note.createdAt || Date.now(),
      updatedAt: note.updatedAt,
    };
  });
}

export function getPrimaryPdfSourceLink(note?: Note | null): PdfSourceLink | undefined {
  if (!note) return undefined;
  if (Array.isArray(note.excerptBlocks) && note.excerptBlocks.length > 0) {
    const lastBlock = note.excerptBlocks[note.excerptBlocks.length - 1];
    if (lastBlock?.sourceLink) {
      return normalizeSourceLinkFields(lastBlock.sourceLink);
    }
  }
  if (note.pdfSourceLink) return normalizeSourceLinkFields(note.pdfSourceLink);
  if (note.pdfSourceLinks && note.pdfSourceLinks.length > 0) {
    return normalizeSourceLinkFields(note.pdfSourceLinks[note.pdfSourceLinks.length - 1]);
  }
  return undefined;
}

export function getAllPdfSourceLinks(note?: Note | null): PdfSourceLink[] {
  if (!note) return [];
  const list: PdfSourceLink[] = [];
  const seenKeys = new Set<string>();
  const pushUnique = (raw?: PdfSourceLink) => {
    if (!raw) return;
    const norm = normalizeSourceLinkFields(raw);
    const key =
      norm.id ||
      `${norm.sourceNoteId || ''}|${norm.sourceDocUid || ''}|${norm.sourcePageId || ''}|${norm.fallbackPageNumber}|${norm.excerptText || ''}`;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      list.push(norm);
    }
  };

  if (Array.isArray(note.excerptBlocks)) {
    for (const blk of note.excerptBlocks) {
      pushUnique(blk?.sourceLink);
    }
  }
  if (note.pdfSourceLink) pushUnique(note.pdfSourceLink);
  if (Array.isArray(note.pdfSourceLinks)) {
    for (const item of note.pdfSourceLinks) {
      pushUnique(item);
    }
  }
  return list;
}

function normalizePdfName(name?: string): string {
  return (name || '').trim().replace(/\.pdf$/i, '').toLowerCase();
}

function isPdfCandidate(note: Note): boolean {
  return (
    note.noteType === 'pdf' ||
    Boolean(note.pdfPages && note.pdfPages.length > 0) ||
    Boolean(note.pdfName) ||
    Boolean(note.pdfUri) ||
    Boolean(note.title?.toLowerCase().endsWith('.pdf'))
  );
}

function hasSourcePageInNote(targetNote: Note, link: PdfSourceLink): boolean {
  const pages = targetNote.pdfPages || [];
  if (pages.length === 0) {
    if (typeof targetNote.totalPages === 'number' && targetNote.totalPages > 0) {
      return (link.fallbackPageNumber || 1) <= targetNote.totalPages;
    }
    return true;
  }
  if (!link.sourcePageId) {
    return (link.fallbackPageNumber || 1) >= 1 && (link.fallbackPageNumber || 1) <= pages.length;
  }
  return pages.some((p) => p.id === link.sourcePageId);
}

function resolvePageNumberInNote(targetNote: Note, link: PdfSourceLink): number {
  const pages = targetNote.pdfPages || [];
  if (link.sourcePageId && pages.length > 0) {
    const pageIdx = pages.findIndex((p) => p.id === link.sourcePageId);
    if (pageIdx >= 0) {
      return pageIdx + 1;
    }
  }
  let resolvedPageNumber = Math.max(1, link.fallbackPageNumber || 1);
  if (pages.length > 0) {
    resolvedPageNumber = Math.min(pages.length, resolvedPageNumber);
  }
  return resolvedPageNumber;
}

function findExactMatch(pool: Note[], link: PdfSourceLink): Note | null {
  // 1. 원본 노트 ID 우선 탐색 (문서를 복제해도 원본 sourceNoteId를 최우선으로 선택)
  if (link.sourceNoteId) {
    const byNoteId = pool.find((n) => n.id === link.sourceNoteId);
    if (byNoteId) {
      if (hasSourcePageInNote(byNoteId, link)) {
        return byNoteId;
      }
      // 만약 원본에서 해당 쪽이 잘려 나가(분할 이동) 다른 문서로 이동한 경우 그 문서를 추적
      if (link.sourcePageId) {
        const movedTarget = pool.find(
          (n) =>
            n.id !== byNoteId.id &&
            Array.isArray(n.pdfPages) &&
            n.pdfPages.some((p) => p.id === link.sourcePageId)
        );
        if (movedTarget) return movedTarget;
      }
      return byNoteId;
    }
  }

  // 2. 문서 고유 UID 탐색 (동일 UID가 여러 개면 해당 페이지 보유 문서 또는 원본(가장 먼저 생성된 문서) 우선)
  if (link.sourceDocUid) {
    const uidMatches = pool.filter((n) => n.pdfDocUid === link.sourceDocUid);
    if (uidMatches.length > 0) {
      const withPage = uidMatches.filter((n) => hasSourcePageInNote(n, link));
      const candidates = withPage.length > 0 ? withPage : uidMatches;
      candidates.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      return candidates[0];
    }
  }

  // 3. 페이지 고유 ID로 소속 문서 탐색 (동일 페이지 ID가 복수일 경우 원본(가장 먼저 생성된 문서) 우선)
  if (link.sourcePageId) {
    const pageMatches = pool.filter(
      (n) =>
        Array.isArray(n.pdfPages) &&
        n.pdfPages.some((p) => p.id === link.sourcePageId)
    );
    if (pageMatches.length > 0) {
      pageMatches.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      return pageMatches[0];
    }
  }

  return null;
}

function findNameMatches(pool: Note[], link: PdfSourceLink): Note[] {
  const cleanName = normalizePdfName(link.sourceDocName);
  if (!cleanName) return [];

  const pdfPool = pool.filter(isPdfCandidate);
  const exactNameMatches = pdfPool.filter(
    (n) =>
      normalizePdfName(n.title) === cleanName ||
      normalizePdfName(n.pdfName) === cleanName
  );
  if (exactNameMatches.length > 0) return exactNameMatches;

  return pdfPool.filter(
    (n) =>
      normalizePdfName(n.title).includes(cleanName) ||
      normalizePdfName(n.pdfName).includes(cleanName)
  );
}

/**
 * 발췌 스티커의 원문 링크 상태를 단일 규칙으로 판별합니다.
 * - linked: 원문 PDF 및 발췌한 원문 쪽이 모두 존재하고 정상 연결됨
 * - locked: 원문 PDF가 존재하지만 잠금 상태 (PIN 확인 필요)
 * - ambiguous: 고유 ID 매칭이 없고 같은 이름의 PDF가 2개 이상 존재
 * - in_trash: 원문 PDF가 휴지통에 있음
 * - missing: 원문 PDF가 삭제되었거나 발췌한 원문 쪽이 삭제되어 연결이 끊어짐
 */
export function resolvePdfSourceLink(
  notes: Note[],
  rawLink: PdfSourceLink
): ResolvedPdfSourceLink {
  const link = normalizeSourceLinkFields(rawLink);
  const activeNotes = notes.filter((n) => !n.isDeleted);
  const trashedNotes = notes.filter((n) => Boolean(n.isDeleted));
  const fallbackDocTitle =
    (link.sourceDocName || 'PDF 원문').replace(/\.pdf$/i, '') || 'PDF 원문';
  const fallbackPage = Math.max(1, link.fallbackPageNumber || 1);

  const buildActiveResolution = (matched: Note): ResolvedPdfSourceLink => {
    const docTitle = (
      matched.title ||
      matched.pdfName ||
      fallbackDocTitle
    ).replace(/\.pdf$/i, '');

    if (matched.isLocked) {
      const pageNumber = hasSourcePageInNote(matched, link)
        ? resolvePageNumberInNote(matched, link)
        : fallbackPage;
      return {
        status: 'locked',
        targetNote: matched,
        candidates: [matched],
        pageNumber,
        docTitle,
        statusLabel: '잠긴 원문',
        statusMessage: UI_MESSAGES.LOCKED_PDF_SOURCE_DESC,
      };
    }

    // 발췌했던 원문 쪽이 문서에서 삭제된 경우 다른 쪽을 열지 않고 끊어짐으로 안내
    if (!hasSourcePageInNote(matched, link)) {
      return {
        status: 'missing',
        targetNote: null,
        candidates: [],
        pageNumber: fallbackPage,
        docTitle,
        statusLabel: '원문 쪽 삭제됨',
        statusMessage: UI_MESSAGES.PDF_LINK_PAGE_MISSING,
      };
    }

    const pageNumber = resolvePageNumberInNote(matched, link);
    return {
      status: 'linked',
      targetNote: matched,
      candidates: [matched],
      pageNumber,
      docTitle,
      statusLabel: '원문 연결됨',
      statusMessage: `${docTitle} P.${pageNumber}쪽과 연결되어 있습니다.`,
    };
  };

  // 1) 고유 ID 기반 정확 매칭 (활성 문서)
  const exactActive = findExactMatch(activeNotes, link);
  if (exactActive) {
    return buildActiveResolution(exactActive);
  }

  // 2) 문서명 기반 매칭 (같은 이름의 PDF 다중 존재 여부 점검)
  const nameMatches = findNameMatches(activeNotes, link);
  if (nameMatches.length === 1) {
    return buildActiveResolution(nameMatches[0]);
  }

  if (nameMatches.length > 1) {
    return {
      status: 'ambiguous',
      targetNote: null,
      candidates: nameMatches,
      pageNumber: fallbackPage,
      docTitle: fallbackDocTitle,
      statusLabel: `동일 이름 PDF ${nameMatches.length}개`,
      statusMessage: `${UI_MESSAGES.PDF_LINK_AMBIGUOUS} (${nameMatches.length}개 문서 발견)`,
    };
  }

  // 3) 휴지통에 있는지 확인
  const exactTrashed = findExactMatch(trashedNotes, link);
  const trashedMatch = exactTrashed || findNameMatches(trashedNotes, link)[0] || null;
  if (trashedMatch) {
    const docTitle = (
      trashedMatch.title ||
      trashedMatch.pdfName ||
      fallbackDocTitle
    ).replace(/\.pdf$/i, '');
    return {
      status: 'in_trash',
      targetNote: trashedMatch,
      candidates: [],
      pageNumber: fallbackPage,
      docTitle,
      statusLabel: '휴지통에 있음',
      statusMessage: UI_MESSAGES.PDF_LINK_IN_TRASH,
    };
  }

  // 4) 영구 삭제 또는 미발견
  return {
    status: 'missing',
    targetNote: null,
    candidates: [],
    pageNumber: fallbackPage,
    docTitle: fallbackDocTitle,
    statusLabel: '원문 삭제됨',
    statusMessage: UI_MESSAGES.PDF_LINK_MISSING,
  };
}

/**
 * 메모 자체가 잠겨 있거나, 발췌 원본 PDF가 잠겨 있는지 함께 확인합니다.
 * 잠긴 PDF의 발췌문/미리보기가 카드나 검색·고정 배너에서 그대로 노출되지 않도록 보호합니다.
 */
export function getEffectiveLockState(
  notes: Note[],
  note: Note
): {
  isProtected: boolean;
  lockTarget: Note | null;
  reason: 'self' | 'source_pdf' | null;
} {
  if (note.isLocked) {
    return { isProtected: true, lockTarget: note, reason: 'self' };
  }

  const links = getAllPdfSourceLinks(note);
  for (const link of links) {
    const resolved = resolvePdfSourceLink(notes, link);
    if (resolved.status === 'locked' && resolved.targetNote) {
      return {
        isProtected: true,
        lockTarget: resolved.targetNote,
        reason: 'source_pdf',
      };
    }
  }

  return { isProtected: false, lockTarget: null, reason: null };
}

function normRectsOverlap(
  a?: { x: number; y: number; width: number; height: number },
  b?: { x: number; y: number; width: number; height: number }
): boolean {
  if (!a || !b) return true;
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

/**
 * 역방향 사용처 탐색 (LiquidText / Zotero 양방향 링크 스타일):
 * 특정 PDF 문서(및 선택적으로 특정 쪽이나 선택 영역)를 발췌·인용한 모든 메모와 발췌 블록을 찾습니다.
 * 문서명이 변경되었거나 페이지가 이동되었더라도 고유 ID(sourceNoteId / sourceDocUid / sourcePageId)로 정확히 추적합니다.
 */
export function findPdfUsageBacklinks(
  notes: Note[],
  targetPdfNote: Note | null | undefined,
  filter?: {
    pageNumber?: number;
    pageId?: string;
    normRect?: { x: number; y: number; width: number; height: number };
  }
): PdfUsageBacklinkItem[] {
  if (!targetPdfNote || !Array.isArray(notes)) return [];
  const results: PdfUsageBacklinkItem[] = [];

  for (const candidateNote of notes) {
    if (!candidateNote || candidateNote.isDeleted || candidateNote.id === targetPdfNote.id) {
      continue;
    }
    const blocks = getNormalizedExcerptBlocks(candidateNote);
    for (const block of blocks) {
      const resolved = resolvePdfSourceLink(notes, block.sourceLink);
      if (!resolved.targetNote || resolved.targetNote.id !== targetPdfNote.id) {
        continue;
      }
      if (resolved.status === 'missing') {
        continue;
      }

      const resolvedPageNumber = resolved.pageNumber;
      if (filter?.pageId && block.sourceLink.sourcePageId) {
        if (
          block.sourceLink.sourcePageId !== filter.pageId &&
          (filter.pageNumber === undefined || resolvedPageNumber !== filter.pageNumber)
        ) {
          continue;
        }
      } else if (
        typeof filter?.pageNumber === 'number' &&
        resolvedPageNumber !== filter.pageNumber
      ) {
        continue;
      }

      if (filter?.normRect && !normRectsOverlap(block.sourceLink.normRect, filter.normRect)) {
        continue;
      }

      const isProtected =
        Boolean(targetPdfNote.isLocked) ||
        Boolean(candidateNote.isLocked) ||
        resolved.status === 'locked' ||
        getEffectiveLockState(notes, candidateNote).isProtected;

      results.push({
        note: candidateNote,
        noteId: candidateNote.id,
        noteTitle: (candidateNote.title || '제목 없는 메모').trim(),
        excerptBlock: isProtected
          ? {
              ...block,
              excerptText: '🔒 잠긴 원문 발췌 (PIN 잠금 해제 후 확인)',
              interpretation: undefined,
              question: undefined,
              imageUri: undefined,
            }
          : block,
        excerptBlockId: block.id,
        sourceLink: block.sourceLink,
        resolvedPageNumber,
        excerptText: isProtected
          ? '🔒 잠긴 원문 발췌 (PIN 잠금 해제 후 확인)'
          : block.excerptText || block.sourceLink.excerptText || '',
        interpretation: isProtected ? undefined : block.interpretation,
        question: isProtected ? undefined : block.question,
        imageUri: isProtected ? undefined : block.imageUri,
        isImportant: block.isImportant,
        isLocked: isProtected,
        createdAt: block.createdAt || candidateNote.updatedAt || candidateNote.createdAt || 0,
      });
    }
  }

  results.sort((a, b) =>
    a.resolvedPageNumber !== b.resolvedPageNumber
      ? a.resolvedPageNumber - b.resolvedPageNumber
      : b.createdAt - a.createdAt
  );
  return results;
}

/**
 * PDF 문서의 각 쪽(1-based pageNumber)마다 인용된 사용처 목록을 맵으로 집계합니다.
 */
export function summarizePdfUsageByPage(
  notes: Note[],
  targetPdfNote: Note | null | undefined
): Record<number, PdfUsageBacklinkItem[]> {
  const all = findPdfUsageBacklinks(notes, targetPdfNote);
  const byPage: Record<number, PdfUsageBacklinkItem[]> = {};
  for (const item of all) {
    if (!byPage[item.resolvedPageNumber]) {
      byPage[item.resolvedPageNumber] = [];
    }
    byPage[item.resolvedPageNumber].push(item);
  }
  return byPage;
}

export interface SerializedCardLockAndSourceSnapshot {
  isProtected: boolean;
  reason: 'self' | 'source_pdf' | null;
  lockTargetId: string | null;
  source: {
    status: PdfSourceLinkStatus;
    pageNumber: number;
    docTitle: string;
    statusLabel: string;
  } | null;
}

const EMPTY_CARD_SNAPSHOT: SerializedCardLockAndSourceSnapshot = {
  isProtected: false,
  reason: null,
  lockTargetId: null,
  source: null,
};

/**
 * 카드/리스트 아이템 렌더링용 최소 직렬화 스냅샷.
 * 일반 메모(발췌 링크 없음)는 전체 notes 배열을 순회하지 않고 O(1)으로 불변 문자열을 반환하여
 * 타 메모 수정 시 모든 카드가 재렌더링되는 O(N²) 병목을 제거합니다.
 */
export function serializeCardLockAndSource(
  notes: Note[],
  note: Note
): string {
  const primaryLink = getPrimaryPdfSourceLink(note);
  const hasAnyLink =
    Boolean(primaryLink) ||
    (Array.isArray(note.excerptBlocks) && note.excerptBlocks.length > 0) ||
    (Array.isArray(note.pdfSourceLinks) && note.pdfSourceLinks.length > 0) ||
    Boolean(note.pdfSourceLink);

  if (!hasAnyLink) {
    if (note.isLocked) {
      return `L|${note.id}`;
    }
    return '';
  }

  const lockState = getEffectiveLockState(notes, note);
  const resolved = primaryLink ? resolvePdfSourceLink(notes, primaryLink) : null;

  return JSON.stringify({
    isProtected: lockState.isProtected,
    reason: lockState.reason,
    lockTargetId: lockState.lockTarget?.id ?? null,
    source: resolved
      ? {
          status: resolved.status,
          pageNumber: resolved.pageNumber,
          docTitle: resolved.docTitle,
          statusLabel: resolved.statusLabel,
        }
      : null,
  } satisfies SerializedCardLockAndSourceSnapshot);
}

export function parseCardLockAndSourceSnapshot(
  raw: string,
  selfNoteId: string
): SerializedCardLockAndSourceSnapshot {
  if (!raw) {
    return EMPTY_CARD_SNAPSHOT;
  }
  if (raw.startsWith('L|')) {
    return {
      isProtected: true,
      reason: 'self',
      lockTargetId: raw.slice(2) || selfNoteId,
      source: null,
    };
  }
  try {
    return JSON.parse(raw) as SerializedCardLockAndSourceSnapshot;
  } catch {
    return {
      ...EMPTY_CARD_SNAPSHOT,
      lockTargetId: selfNoteId,
    };
  }
}
