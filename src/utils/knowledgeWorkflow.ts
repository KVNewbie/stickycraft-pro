import {
  ChecklistItem,
  ExcerptBlock,
  FlashcardReviewRating,
  FlashcardType,
  Note,
  NoteImage,
  NoteVersionSnapshot,
  PdfSourceLink,
  ReviewFlashcard,
  WebClipMetadata,
} from '../types/note';
import { formatLocalDateTime, localDateString } from './localDate';
import {
  createExcerptBlock,
  getEffectiveLockState,
  getNormalizedExcerptBlocks,
  ResolvedPdfSourceLink,
  resolvePdfSourceLink,
} from './pdfSourceLink';

// ============================================================================
// 1. 출처 포함 요약집 내보내기 (Citation-Included Summary Digest Export)
// ============================================================================

export interface CitationSummaryOptions {
  title?: string;
  groupBy?: 'by_source' | 'by_note';
  onlyImportant?: boolean;
  includeQuestions?: boolean;
  includeInterpretations?: boolean;
  /** true일 때만 잠긴 항목을 마스킹된 플레이스홀더로 포함하며, 기본값(false)에서는 잠긴 메모 및 잠긴 PDF 발췌를 요약집에서 제외합니다. */
  includeLockedPlaceholders?: boolean;
}

export interface CitationSummaryEntry {
  noteId: string;
  noteTitle: string;
  block: ExcerptBlock;
  sourceDocTitle: string;
  pageNumber: number;
  linkStatus: ResolvedPdfSourceLink['status'];
  isLocked?: boolean;
}

export function collectCitationSummaryEntries(
  allNotes: Note[],
  targetNotes?: Note[],
  options?: CitationSummaryOptions
): CitationSummaryEntry[] {
  const pool = (targetNotes || allNotes).filter((n) => n && !n.isDeleted);
  const entries: CitationSummaryEntry[] = [];

  for (const note of pool) {
    const noteLockState = getEffectiveLockState(allNotes, note);
    const blocks = getNormalizedExcerptBlocks(note);
    for (const blk of blocks) {
      if (options?.onlyImportant && !blk.isImportant) continue;
      const resolved = resolvePdfSourceLink(allNotes, blk.sourceLink);
      const isProtected =
        Boolean(note.isLocked) ||
        noteLockState.isProtected ||
        resolved.status === 'locked' ||
        Boolean(resolved.targetNote?.isLocked);

      if (isProtected) {
        if (!options?.includeLockedPlaceholders) {
          continue;
        }
        entries.push({
          noteId: note.id,
          noteTitle: (note.title || '제목 없는 메모').trim(),
          block: {
            ...blk,
            excerptText: '🔒 잠긴 원문 발췌 (PIN 잠금 해제 후 확인)',
            interpretation: undefined,
            question: undefined,
            imageUri: undefined,
          },
          sourceDocTitle: resolved.docTitle || blk.sourceLink.sourceDocName || 'PDF 원문',
          pageNumber: resolved.pageNumber || blk.sourceLink.fallbackPageNumber || 1,
          linkStatus: 'locked',
          isLocked: true,
        });
        continue;
      }

      entries.push({
        noteId: note.id,
        noteTitle: (note.title || '제목 없는 메모').trim(),
        block: blk,
        sourceDocTitle: resolved.docTitle || blk.sourceLink.sourceDocName || 'PDF 원문',
        pageNumber: resolved.pageNumber || blk.sourceLink.fallbackPageNumber || 1,
        linkStatus: resolved.status,
        isLocked: false,
      });
    }
  }

  return entries;
}

/**
 * 선택한 메모·발췌들을 원문 문서별 또는 주제 메모별로 묶어
 * 내 해석·질문·페이지·출처가 모두 포함된 Markdown 요약집으로 생성합니다.
 */
export function buildCitationSummaryMarkdown(
  allNotes: Note[],
  targetNotes?: Note[],
  options: CitationSummaryOptions = {}
): string {
  const title = (options.title || 'StickyCraft 출처 포함 발췌 요약집').trim();
  const groupBy = options.groupBy || 'by_source';
  const includeInterpretations = options.includeInterpretations !== false;
  const includeQuestions = options.includeQuestions !== false;

  const entries = collectCitationSummaryEntries(allNotes, targetNotes, options);
  const lines: string[] = [
    `# ${title}`,
    ``,
    `- 생성 시각: ${formatLocalDateTime(Date.now())}`,
    `- 총 발췌 블록: ${entries.length}개`,
    ``,
  ];

  if (entries.length === 0) {
    lines.push(`> 포함된 발췌 블록이 없습니다.`);
    return lines.join('\n');
  }

  const groups = new Map<string, CitationSummaryEntry[]>();
  for (const entry of entries) {
    const key =
      groupBy === 'by_source'
        ? `📄 ${entry.sourceDocTitle}`
        : `📝 ${entry.noteTitle}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(entry);
  }

  for (const [groupHeading, groupItems] of groups.entries()) {
    lines.push(`## ${groupHeading} (${groupItems.length}건)`);
    lines.push(``);

    if (groupBy === 'by_source') {
      groupItems.sort((a, b) => a.pageNumber - b.pageNumber);
    }

    groupItems.forEach((item, idx) => {
      const impBadge = item.block.isImportant ? ' ⭐ [중요]' : '';
      const citationTag = `[출처: ${item.sourceDocTitle} · P.${item.pageNumber}쪽]`;
      lines.push(
        `### ${idx + 1}. P.${item.pageNumber} 발췌${impBadge} — *${item.noteTitle}*`
      );
      lines.push(`- **출처**: ${citationTag}`);
      if (item.block.excerptText) {
        const quoted = item.block.excerptText
          .split('\n')
          .map((l) => `> ${l}`)
          .join('\n');
        lines.push(quoted);
      }
      if (item.block.imageUri) {
        lines.push(`- 🖼️ *[캡처 이미지 포함: ${item.sourceDocTitle} P.${item.pageNumber}]*`);
      }
      if (includeInterpretations && item.block.interpretation) {
        lines.push(`- 💡 **내 해석**: ${item.block.interpretation}`);
      }
      if (includeQuestions && item.block.question) {
        lines.push(`- ❓ **질문/복습 포인트**: ${item.block.question}`);
      }
      lines.push(``);
    });
  }

  return lines.join('\n').trim();
}

// ============================================================================
// 2. 발췌 기반 복습 질문 카드 (Review Flashcards — Q&A / Cloze / Image Occlusion)
// ============================================================================

const DAY_MS = 24 * 60 * 60 * 1000;

export type NoteDuplicateLinkMode = 'independent' | 'preserve_links';

export function buildClozePrompt(sentence: string, targetPhrase?: string): {
  prompt: string;
  answer: string;
} {
  const clean = (sentence || '').trim();
  if (!clean) {
    return { prompt: '빈칸에 들어갈 핵심 개념은 ___이다.', answer: '' };
  }
  if (targetPhrase && clean.includes(targetPhrase)) {
    return {
      prompt: clean.replace(targetPhrase, '___'),
      answer: targetPhrase,
    };
  }
  const words = clean.split(/\s+/).filter(Boolean);
  const longestWord =
    [...words].sort((a, b) => b.length - a.length)[0] || words[0] || clean;
  return {
    prompt: clean.replace(longestWord, '___'),
    answer: longestWord,
  };
}

export function createFlashcardFromExcerpt(params: {
  allNotes: Note[];
  note: Note;
  excerptBlock?: ExcerptBlock;
  type: FlashcardType;
  frontPrompt?: string;
  backAnswer?: string;
  clozeTarget?: string;
  occlusionRect?: { x: number; y: number; width: number; height: number };
  audioId?: string;
  audioTimestamp?: number;
  nowMs?: number;
  linkMode?: NoteDuplicateLinkMode;
}): ReviewFlashcard {
  const now = params.nowMs ?? Date.now();
  const isIndependent = params.linkMode === 'independent';
  const blk =
    params.excerptBlock || getNormalizedExcerptBlocks(params.note)[0] || undefined;
  const link = blk?.sourceLink || params.note.pdfSourceLink;
  const resolved = link ? resolvePdfSourceLink(params.allNotes, link) : null;

  const docTitle =
    resolved?.docTitle ||
    link?.sourceDocName?.replace(/\.pdf$/i, '') ||
    params.note.title ||
    '원문 자료';
  const pageNumber = resolved?.pageNumber || link?.fallbackPageNumber || 1;
  const rawExcerpt = (blk?.excerptText || params.note.content || '').trim();

  let frontPrompt = (params.frontPrompt || '').trim();
  let backAnswer = (params.backAnswer || '').trim();

  if (params.type === 'cloze') {
    const cloze = buildClozePrompt(rawExcerpt, params.clozeTarget);
    if (!frontPrompt) frontPrompt = cloze.prompt;
    if (!backAnswer) backAnswer = cloze.answer || rawExcerpt;
  } else if (params.type === 'image_occlusion') {
    if (!frontPrompt) {
      frontPrompt = blk?.question || `${docTitle} P.${pageNumber} 가려진 영역의 내용은?`;
    }
    if (!backAnswer) {
      backAnswer = blk?.interpretation || rawExcerpt || `${docTitle} P.${pageNumber} 이미지 확인`;
    }
  } else {
    if (!frontPrompt) {
      frontPrompt =
        blk?.question || `${docTitle} (P.${pageNumber}) 핵심 개념 질문`;
    }
    if (!backAnswer) {
      backAnswer =
        [blk?.interpretation, rawExcerpt].filter(Boolean).join('\n\n') ||
        '정답 내용을 입력해 주세요.';
    }
  }

  return {
    id: `fcard_${now}_${Math.random().toString(36).substring(2, 7)}`,
    noteId: params.note.id,
    excerptBlockId: isIndependent ? undefined : blk?.id,
    type: params.type,
    frontPrompt,
    backAnswer,
    clozeTarget: params.clozeTarget,
    imageUri: blk?.imageUri || params.note.images?.[0]?.uri,
    occlusionRect:
      params.type === 'image_occlusion'
        ? params.occlusionRect || { x: 0.2, y: 0.2, width: 0.5, height: 0.3 }
        : undefined,
    audioId: isIndependent ? undefined : params.audioId || params.note.audioNotes?.[0]?.id,
    audioTimestamp: isIndependent ? undefined : params.audioTimestamp,
    sourceLink: !isIndependent && link ? { ...link } : undefined,
    sourceSnapshot: {
      docTitle,
      pageNumber,
      excerptText: rawExcerpt || undefined,
      interpretation: blk?.interpretation,
    },
    nextReviewAt: now,
    intervalDays: 1,
    reviewCount: 0,
    createdAt: now,
    updatedAt: now,
  };
}

export function cloneFlashcardForNoteCopy(
  card: ReviewFlashcard,
  options: {
    targetNoteId: string;
    targetExcerptBlockId?: string;
    linkMode?: NoteDuplicateLinkMode;
    nowMs?: number;
  }
): ReviewFlashcard {
  const now = options.nowMs ?? Date.now();
  const isIndependent = options.linkMode === 'independent';
  return {
    ...card,
    id: `fcard_copy_${now}_${Math.random().toString(36).substring(2, 7)}`,
    noteId: options.targetNoteId,
    excerptBlockId: isIndependent
      ? undefined
      : options.targetExcerptBlockId ?? card.excerptBlockId,
    audioId: isIndependent ? undefined : card.audioId,
    audioTimestamp: isIndependent ? undefined : card.audioTimestamp,
    sourceLink: isIndependent
      ? undefined
      : card.sourceLink
      ? { ...card.sourceLink }
      : undefined,
    sourceSnapshot: { ...card.sourceSnapshot },
    nextReviewAt: now,
    intervalDays: 1,
    reviewCount: 0,
    lastReviewedAt: undefined,
    lastRating: undefined,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * 기억함 / 헷갈림 / 잊음 평가에 따른 다음 복습 간격 계산
 */
export function evaluateFlashcardReview(
  card: ReviewFlashcard,
  rating: FlashcardReviewRating,
  nowMs = Date.now()
): ReviewFlashcard {
  let nextIntervalDays = 1;
  if (rating === 'forgot') {
    nextIntervalDays = 1;
  } else if (rating === 'confused') {
    nextIntervalDays = Math.max(1, Math.round((card.intervalDays || 1) * 1.25));
  } else {
    nextIntervalDays =
      card.reviewCount === 0
        ? 3
        : Math.min(90, Math.max(2, Math.round((card.intervalDays || 1) * 2.2)));
  }

  return {
    ...card,
    intervalDays: nextIntervalDays,
    nextReviewAt: nowMs + nextIntervalDays * DAY_MS,
    reviewCount: (card.reviewCount || 0) + 1,
    lastReviewedAt: nowMs,
    lastRating: rating,
    updatedAt: nowMs,
  };
}

/**
 * 복습 카드의 다음 예정일을 한글 월·일(예: 12월 1일)과 남은 일수(예: 3일 뒤 / 오늘 복습 예정)로 포맷합니다.
 */
export function formatFlashcardNextReviewSchedule(
  card: ReviewFlashcard,
  nowMs = Date.now()
): {
  dateKor: string;
  isoDate: string;
  relativeLabel: string;
  isDueToday: boolean;
  summaryText: string;
} {
  const targetMs = card.nextReviewAt || nowMs;
  const dt = new Date(targetMs);
  const month = dt.getMonth() + 1;
  const day = dt.getDate();
  const dateKor = `${month}월 ${day}일`;
  const isoDate = `${dt.getFullYear()}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const isDueToday = targetMs <= nowMs;
  if (isDueToday) {
    return {
      dateKor,
      isoDate,
      relativeLabel: '오늘 복습 예정',
      isDueToday: true,
      summaryText: `다음 복습일: 오늘 복습 예정 (${dateKor})`,
    };
  }
  const diffDays = Math.max(1, Math.round((targetMs - nowMs) / DAY_MS));
  const days =
    card.lastReviewedAt &&
    Math.abs((targetMs - card.lastReviewedAt) / DAY_MS - (card.intervalDays || diffDays)) < 0.5
      ? card.intervalDays || diffDays
      : diffDays;
  const relativeLabel = `${days}일 뒤`;
  return {
    dateKor,
    isoDate,
    relativeLabel,
    isDueToday: false,
    summaryText: `다음 복습 ${dateKor} · 다음 복습일: ${dateKor} (${isoDate} · ${relativeLabel})`,
  };
}

/**
 * 특정 발췌 블록(ExcerptBlock)에 연결된 복습 카드 목록을 조회합니다.
 */
export function getFlashcardsForExcerptBlock(
  allFlashcards: ReviewFlashcard[],
  noteId: string,
  block: ExcerptBlock,
  totalBlocksInNote = 1
): ReviewFlashcard[] {
  if (!Array.isArray(allFlashcards) || !noteId || !block) return [];
  const linkedSet = new Set(Array.isArray(block.linkedFlashcardIds) ? block.linkedFlashcardIds : []);
  return allFlashcards.filter((card) => {
    if (!card || card.noteId !== noteId) return false;
    if (card.excerptBlockId === block.id) return true;
    if (linkedSet.has(card.id)) return true;
    if (!card.excerptBlockId && totalBlocksInNote === 1) return true;
    return false;
  });
}

/**
 * 복습 카드가 잠긴 메모 또는 잠긴 원문 PDF에서 파생되었는지 확인합니다.
 */
export function isFlashcardLocked(allNotes: Note[], card: ReviewFlashcard): boolean {
  if (!card || !Array.isArray(allNotes)) return false;
  if (card.sourceLink) {
    const resolved = resolvePdfSourceLink(allNotes, card.sourceLink);
    if (resolved.status === 'locked' || resolved.targetNote?.isLocked) {
      return true;
    }
  }
  const ownerNote = allNotes.find((n) => n && n.id === card.noteId && !n.isDeleted);
  if (ownerNote) {
    if (ownerNote.isLocked || getEffectiveLockState(allNotes, ownerNote).isProtected) {
      return true;
    }
  }
  return false;
}

/**
 * 오늘 복습할 카드 목록을 반환하며, 밀린 카드가 하루에 몰리지 않도록 일일 분량 상한(dailyLimit, 기본 12개)을 적용합니다.
 * allNotes가 전달된 경우 잠긴 메모나 잠긴 원문 PDF에서 나온 카드는 본문이 노출되지 않도록 예정 목록에서 제외하고 lockedCount로 집계합니다.
 */
export function getDueFlashcardsForToday(
  cards: ReviewFlashcard[],
  nowMs = Date.now(),
  dailyLimit = 12,
  allNotes?: Note[]
): {
  dueCards: ReviewFlashcard[];
  totalDueCount: number;
  deferredCount: number;
  lockedCount: number;
} {
  let lockedCount = 0;
  const allDue = (cards || [])
    .filter((c) => {
      if (!c || (c.nextReviewAt || 0) > nowMs) return false;
      if (allNotes && isFlashcardLocked(allNotes, c)) {
        lockedCount++;
        return false;
      }
      return true;
    })
    .sort((a, b) => (a.nextReviewAt || 0) - (b.nextReviewAt || 0));
  const limit = Math.max(1, dailyLimit);
  const dueCards = allDue.slice(0, limit);
  return {
    dueCards,
    totalDueCount: allDue.length,
    deferredCount: Math.max(0, allDue.length - dueCards.length),
    lockedCount,
  };
}

/**
 * 복습 카드 뒷면에서 원문 연결 상태를 조회합니다.
 * 원문이 이동·이름 변경되어도 추적하며, 원문이 영구 삭제된 경우에도 카드의 sourceSnapshot 출처 정보를 유지합니다.
 * 단, 원문 PDF나 소속 메모가 잠긴 상태이면 질문·답변·발췌 스냅샷 본문을 모두 가립니다.
 */
export function resolveFlashcardSourceInfo(
  allNotes: Note[],
  card: ReviewFlashcard
): {
  canOpenLiveSource: boolean;
  isLocked: boolean;
  resolved: ResolvedPdfSourceLink | null;
  displayDocTitle: string;
  displayPageNumber: number;
  snapshotExcerptText?: string;
  frontPrompt: string;
  backAnswer: string;
} {
  const locked = isFlashcardLocked(allNotes, card);
  if (card.sourceLink) {
    const resolved = resolvePdfSourceLink(allNotes, card.sourceLink);
    if (locked || resolved.status === 'locked') {
      return {
        canOpenLiveSource: false,
        isLocked: true,
        resolved,
        displayDocTitle: resolved.docTitle,
        displayPageNumber: resolved.pageNumber,
        snapshotExcerptText: '🔒 잠긴 원문 발췌 (PIN 잠금 해제 후 확인)',
        frontPrompt: '🔒 잠긴 원문에서 생성된 복습 카드입니다.',
        backAnswer: '🔒 원문 PDF 또는 메모의 PIN 잠금을 해제한 뒤 확인할 수 있습니다.',
      };
    }
    if (resolved.status === 'linked') {
      return {
        canOpenLiveSource: true,
        isLocked: false,
        resolved,
        displayDocTitle: resolved.docTitle,
        displayPageNumber: resolved.pageNumber,
        snapshotExcerptText: card.sourceSnapshot?.excerptText,
        frontPrompt: card.frontPrompt,
        backAnswer: card.backAnswer,
      };
    }
    return {
      canOpenLiveSource: false,
      isLocked: false,
      resolved,
      displayDocTitle: card.sourceSnapshot?.docTitle || resolved.docTitle,
      displayPageNumber: card.sourceSnapshot?.pageNumber || resolved.pageNumber,
      snapshotExcerptText: card.sourceSnapshot?.excerptText,
      frontPrompt: card.frontPrompt,
      backAnswer: card.backAnswer,
    };
  }
  if (locked) {
    return {
      canOpenLiveSource: false,
      isLocked: true,
      resolved: null,
      displayDocTitle: card.sourceSnapshot?.docTitle || '잠긴 출처',
      displayPageNumber: card.sourceSnapshot?.pageNumber || 1,
      snapshotExcerptText: '🔒 잠긴 원문 발췌 (PIN 잠금 해제 후 확인)',
      frontPrompt: '🔒 잠긴 메모에서 생성된 복습 카드입니다.',
      backAnswer: '🔒 메모의 PIN 잠금을 해제한 뒤 확인할 수 있습니다.',
    };
  }
  return {
    canOpenLiveSource: false,
    isLocked: false,
    resolved: null,
    displayDocTitle: card.sourceSnapshot?.docTitle || '저장된 출처',
    displayPageNumber: card.sourceSnapshot?.pageNumber || 1,
    snapshotExcerptText: card.sourceSnapshot?.excerptText,
    frontPrompt: card.frontPrompt,
    backAnswer: card.backAnswer,
  };
}

// ============================================================================
// 3. 체크리스트 ‘오늘 실행할 일’ 집계 (Actionable Checklist Tasks)
// ============================================================================

export type ActionableTaskBucket =
  | 'overdue'
  | 'today'
  | 'upcoming'
  | 'unscheduled'
  | 'onboarding'
  | 'completed';

export interface AggregatedChecklistTask {
  noteId: string;
  noteTitle: string;
  boardId: string;
  item: ChecklistItem;
  bucket: ActionableTaskBucket;
  effectiveDate?: string;
}

export function isOnboardingSampleChecklistNote(note?: Partial<Note> | null): boolean {
  if (!note) return false;
  if (note.isOnboardingSample === true) return true;
  if (note.isOnboardingSample === false) return false;
  if (note.id === 'note-checklist-demo') return true;
  if (Array.isArray(note.tags) && note.tags.includes('앱둘러보기')) return true;
  const title = (note.title || '').trim();
  if (title.includes('앱 둘러보기') || title.includes('체크리스트 예시')) return true;
  return false;
}

export function collectActionableChecklistTasks(
  notes: Note[],
  referenceDate: Date | string = new Date()
): {
  overdue: AggregatedChecklistTask[];
  today: AggregatedChecklistTask[];
  upcoming: AggregatedChecklistTask[];
  unscheduled: AggregatedChecklistTask[];
  onboarding: AggregatedChecklistTask[];
  completed: AggregatedChecklistTask[];
  allOpenCount: number;
} {
  const todayStr =
    typeof referenceDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(referenceDate)
      ? referenceDate
      : localDateString(
          typeof referenceDate === 'string' ? new Date(referenceDate) : referenceDate
        );
  const overdue: AggregatedChecklistTask[] = [];
  const today: AggregatedChecklistTask[] = [];
  const upcoming: AggregatedChecklistTask[] = [];
  const unscheduled: AggregatedChecklistTask[] = [];
  const onboarding: AggregatedChecklistTask[] = [];
  const completed: AggregatedChecklistTask[] = [];

  for (const note of notes) {
    if (!note || note.isDeleted || note.isArchived || !Array.isArray(note.checklist)) {
      continue;
    }
    if (note.isLocked || getEffectiveLockState(notes, note).isProtected) {
      continue;
    }
    const noteTitle = (note.title || '할 일 메모').trim();
    const noteReminderDate =
      note.reminder && !note.reminder.isCompleted ? note.reminder.date : undefined;
    const isOnboardingNote = isOnboardingSampleChecklistNote(note);

    for (const item of note.checklist) {
      if (!item || typeof item.text !== 'string') continue;
      const effectiveDate = item.scheduledDate || item.dueDate || noteReminderDate;

      if (item.completed) {
        completed.push({
          noteId: note.id,
          noteTitle,
          boardId: note.boardId,
          item,
          bucket: 'completed',
          effectiveDate,
        });
        continue;
      }

      if (isOnboardingNote && !effectiveDate && item.priority !== 'high') {
        onboarding.push({
          noteId: note.id,
          noteTitle,
          boardId: note.boardId,
          item,
          bucket: 'onboarding',
        });
        continue;
      }

      if (
        (item.dueDate && item.dueDate < todayStr) ||
        (!item.dueDate && item.scheduledDate && item.scheduledDate < todayStr)
      ) {
        overdue.push({
          noteId: note.id,
          noteTitle,
          boardId: note.boardId,
          item,
          bucket: 'overdue',
          effectiveDate,
        });
      } else if (
        effectiveDate === todayStr ||
        (!effectiveDate && item.priority === 'high')
      ) {
        today.push({
          noteId: note.id,
          noteTitle,
          boardId: note.boardId,
          item,
          bucket: 'today',
          effectiveDate: effectiveDate || todayStr,
        });
      } else if (effectiveDate && effectiveDate > todayStr) {
        upcoming.push({
          noteId: note.id,
          noteTitle,
          boardId: note.boardId,
          item,
          bucket: 'upcoming',
          effectiveDate,
        });
      } else {
        unscheduled.push({
          noteId: note.id,
          noteTitle,
          boardId: note.boardId,
          item,
          bucket: 'unscheduled',
        });
      }
    }
  }

  return {
    overdue,
    today,
    upcoming,
    unscheduled,
    onboarding,
    completed,
    allOpenCount: overdue.length + today.length + upcoming.length + unscheduled.length,
  };
}

// ============================================================================
// 4. 빠른 수집함 & 웹 클리핑 (Quick Inbox & Duplicate URL Detection)
// ============================================================================

export function normalizeClipUrl(rawUrl?: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    parsed.hash = '';
    const keysToDelete: string[] = [];
    parsed.searchParams.forEach((_, key) => {
      const lower = key.toLowerCase();
      if (lower.startsWith('utm_') || lower === 'fbclid' || lower === 'gclid') {
        keysToDelete.push(key);
      }
    });
    for (const k of keysToDelete) {
      parsed.searchParams.delete(k);
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return trimmed.replace(/#.*$/, '').replace(/\/+$/, '');
  }
}

export function findExistingNotesByClipUrl(notes: Note[], rawUrl: string): Note[] {
  const target = normalizeClipUrl(rawUrl).toLowerCase();
  if (!target) return [];
  return notes.filter((n) => {
    if (!n || n.isDeleted) return false;
    const noteUrl = normalizeClipUrl(n.webClip?.url).toLowerCase();
    return noteUrl === target;
  });
}

// ============================================================================
// 5. 메모별 변경 기록 (Per-Note Version History & Safe Copy/In-Place Restore)
// ============================================================================

const MAX_VERSIONS_PER_NOTE = 15;

export function createNoteVersionSnapshot(
  note: Note,
  reason: NoteVersionSnapshot['reason'] = 'manual',
  nowMs = Date.now()
): NoteVersionSnapshot {
  return {
    id: `ver_${nowMs}_${Math.random().toString(36).substring(2, 7)}`,
    noteId: note.id,
    title: note.title || '',
    content: note.content || '',
    tags: Array.isArray(note.tags) ? [...note.tags] : [],
    checklist: Array.isArray(note.checklist)
      ? note.checklist.map((c) => ({ ...c }))
      : undefined,
    excerptBlocks: Array.isArray(note.excerptBlocks)
      ? note.excerptBlocks.map((b) => ({
          ...b,
          sourceLink: { ...b.sourceLink },
        }))
      : undefined,
    imagesCount: Array.isArray(note.images) ? note.images.length : 0,
    reason,
    createdAt: nowMs,
  };
}

export function appendVersionSnapshotToNote(
  note: Note,
  reason: NoteVersionSnapshot['reason'] = 'manual',
  nowMs = Date.now()
): NoteVersionSnapshot[] {
  const prev = Array.isArray(note.versionHistory) ? note.versionHistory : [];
  const snap = createNoteVersionSnapshot(note, reason, nowMs);
  return [snap, ...prev].slice(0, MAX_VERSIONS_PER_NOTE);
}

// ============================================================================
// 6. 스키마 v2 Phase 3: 회의 미결 안건 이월(163), 담당자/기한 필터(164-165),
//    결정 변경 이력(161), 위키 링크/역참조(166-167), 장문 편집(104-110)
// ============================================================================

export interface CarryOverAgendaCandidate {
  sourceNoteId: string;
  sourceNoteTitle: string;
  boardId: string;
  sourceDateMs: number;
  sourceDateLabel: string;
  sourceUpdatedAt: number;
  isSampleTutorial: boolean;
  previewItemTexts: string[];
  openItems: ChecklistItem[];
  completedSkippedCount: number;
}

/**
 * 163 · 이전 회의/체크리스트 노트에서 미완료(!completed) 항목만 추출하고
 * 완료된 항목은 건너뛰어 보드·회의 날짜·미리보기·원본 회의 링크가 붙은 이월 후보를 반환합니다.
 */
export function listPreviousMeetingAgendaCandidates(
  notes: Note[],
  currentNoteId?: string | null,
  options?: { currentBoardId?: string | null }
): CarryOverAgendaCandidate[] {
  const candidates: CarryOverAgendaCandidate[] = [];
  const preferredBoardId = options?.currentBoardId || null;

  for (const n of notes || []) {
    if (!n || n.isDeleted || n.isArchived || n.id === currentNoteId) continue;
    if (!Array.isArray(n.checklist) || n.checklist.length === 0) continue;
    if (n.isLocked || getEffectiveLockState(notes, n).isProtected) continue;
    const open = n.checklist.filter((it) => it && !it.completed && it.text.trim().length > 0);
    if (open.length === 0) continue;
    const completedSkippedCount = n.checklist.length - open.length;
    const isSampleTutorial =
      n.isOnboardingSample === true ||
      (n.isOnboardingSample !== false &&
        (n.id.startsWith('sample-') ||
          n.id === 'note-checklist-demo' ||
          (Array.isArray(n.tags) && n.tags.includes('앱둘러보기'))));
    const reminderDateMs = n.reminder?.date
      ? new Date(`${n.reminder.date}T00:00:00`).getTime()
      : NaN;
    const sourceDateMs =
      Number.isFinite(reminderDateMs) && reminderDateMs > 0
        ? reminderDateMs
        : n.updatedAt || n.createdAt || 0;
    const sourceDateLabel = n.reminder?.date
      ? n.reminder.date
      : sourceDateMs > 0
      ? localDateString(new Date(sourceDateMs))
      : '';
    candidates.push({
      sourceNoteId: n.id,
      sourceNoteTitle: (n.title || '이전 회의록').trim(),
      boardId: n.boardId || 'all',
      sourceDateMs,
      sourceDateLabel,
      sourceUpdatedAt: n.updatedAt || n.createdAt || 0,
      isSampleTutorial,
      previewItemTexts: open.slice(0, 3).map((it) =>
        it.assignee ? `${it.text.trim()} (@${it.assignee})` : it.text.trim()
      ),
      openItems: open,
      completedSkippedCount,
    });
  }
  candidates.sort((a, b) => {
    if (a.isSampleTutorial !== b.isSampleTutorial) {
      return a.isSampleTutorial ? 1 : -1;
    }
    if (preferredBoardId && preferredBoardId !== 'all') {
      const aSame = a.boardId === preferredBoardId;
      const bSame = b.boardId === preferredBoardId;
      if (aSame !== bSame) return aSame ? -1 : 1;
    }
    return b.sourceUpdatedAt - a.sourceUpdatedAt;
  });
  return candidates;
}

export function carryOverOpenAgendaItems(
  sourceNote: Note,
  existingItems: ChecklistItem[] = [],
  options?: { linkCompletion?: boolean }
): ChecklistItem[] {
  const linkCompletion = options?.linkCompletion !== false;
  const sourceChecklist = Array.isArray(sourceNote?.checklist) ? sourceNote.checklist : [];
  const existingSourceIds = new Set(
    existingItems.map((it) => it.carriedFromItemId).filter(Boolean)
  );
  const existingTexts = new Set(
    existingItems.map((it) => `${sourceNote.id}::${it.text.trim()}`)
  );
  const now = Date.now();
  const carried: ChecklistItem[] = [];

  sourceChecklist.forEach((item, idx) => {
    if (!item || item.completed || !item.text?.trim()) return;
    if (linkCompletion && existingSourceIds.has(item.id)) return;
    if (!linkCompletion && existingTexts.has(`${sourceNote.id}::${item.text.trim()}`)) return;
    carried.push({
      id: `chk_carry_${now}_${idx}_${Math.random().toString(36).substring(2, 6)}`,
      text: item.text,
      completed: false,
      scheduledDate: item.scheduledDate,
      dueDate: item.dueDate,
      scheduledTime: item.scheduledTime,
      priority: item.priority,
      repeat: item.repeat,
      assignee: item.assignee,
      ...(linkCompletion
        ? {
            carriedFromNoteId: sourceNote.id,
            carriedFromTitle: (sourceNote.title || '이전 회의록').trim(),
            carriedFromItemId: item.id,
            linkCompletionToSource: true,
          }
        : {
            carriedFromTitle: `${(sourceNote.title || '이전 회의록').trim()} (사본)`,
            linkCompletionToSource: false,
          }),
    });
  });

  return carried;
}

export function cloneChecklistItemsForDuplicate(
  items: ChecklistItem[] | undefined,
  options?: { linkMode?: NoteDuplicateLinkMode; nowMs?: number }
): ChecklistItem[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const now = options?.nowMs ?? Date.now();
  const isIndependent = options?.linkMode === 'independent';
  const rand = () => Math.random().toString(36).substring(2, 7);

  return items.map((item, idx) => {
    if (isIndependent) {
      const {
        carriedFromNoteId: _n,
        carriedFromTitle: _t,
        carriedFromItemId: _i,
        sourceExcerptBlockId: _e,
        linkCompletionToSource: _l,
        ...rest
      } = item;
      return {
        ...rest,
        id: `chk_copy_${now}_${idx}_${rand()}`,
        linkCompletionToSource: false,
      };
    }
    return {
      ...item,
      id: `chk_copy_${now}_${idx}_${rand()}`,
    };
  });
}

export function cloneExcerptBlocksForDuplicate(
  blocks: ExcerptBlock[] | undefined,
  options?: { linkMode?: NoteDuplicateLinkMode; nowMs?: number }
): ExcerptBlock[] | undefined {
  if (!Array.isArray(blocks)) return undefined;
  const now = options?.nowMs ?? Date.now();
  const isIndependent = options?.linkMode === 'independent';
  const rand = () => Math.random().toString(36).substring(2, 7);

  return blocks.map((b, bIdx) => {
    const nextSourceLink: PdfSourceLink = { ...(b.sourceLink || ({} as PdfSourceLink)) };
    if (isIndependent) {
      delete nextSourceLink.id;
      delete nextSourceLink.sourceNoteId;
      delete nextSourceLink.sourceDocUid;
      nextSourceLink.sourcePageId = '';
    }
    return {
      ...b,
      id: `eb_copy_${now}_${bIdx}_${rand()}`,
      sourceLink: nextSourceLink,
      linkedFlashcardIds: undefined,
      ...(isIndependent
        ? {
            linkedChecklistItemIds: undefined,
            relatedNoteIds: undefined,
          }
        : {}),
    };
  });
}

/**
 * 체크리스트 항목의 완료 상태 변경을 연결된 원본 회의 또는 파생 이월 항목에 동기화합니다.
 */
export function syncLinkedChecklistCompletionInNotes(
  notes: Note[],
  changedNoteId: string,
  prevChecklist: ChecklistItem[] | undefined,
  nextChecklist: ChecklistItem[] | undefined,
  nowMs: number = Date.now()
): { updatedNotes: Note[]; syncedNoteIds: string[] } {
  if (!Array.isArray(nextChecklist) || nextChecklist.length === 0) {
    return { updatedNotes: notes, syncedNoteIds: [] };
  }
  const prevById = new Map<string, ChecklistItem>();
  for (const prevIt of prevChecklist || []) {
    if (prevIt?.id) prevById.set(prevIt.id, prevIt);
  }

  // 양방향 연결 그래프 구축 (A -> B -> C 다단계 이월에서도 모든 연결 항목 동기화, 독립 사본 제외)
  const adjacency = new Map<string, Set<string>>();
  const addEdge = (a: string, b: string) => {
    if (!adjacency.has(a)) adjacency.set(a, new Set());
    if (!adjacency.has(b)) adjacency.set(b, new Set());
    adjacency.get(a)!.add(b);
    adjacency.get(b)!.add(a);
  };
  const registerChecklistEdges = (noteId: string, list: ChecklistItem[] | undefined) => {
    for (const it of list || []) {
      if (
        it?.id &&
        it.carriedFromNoteId &&
        it.carriedFromItemId &&
        it.linkCompletionToSource !== false
      ) {
        addEdge(`${noteId}::${it.id}`, `${it.carriedFromNoteId}::${it.carriedFromItemId}`);
      }
    }
  };
  for (const n of notes) {
    if (!n || n.isDeleted) continue;
    registerChecklistEdges(n.id, n.id === changedNoteId ? nextChecklist : n.checklist);
  }

  const targetCompletionByKey = new Map<string, boolean>();
  for (const nextIt of nextChecklist) {
    if (!nextIt?.id) continue;
    const prevIt = prevById.get(nextIt.id);
    const completionChanged = prevIt ? prevIt.completed !== nextIt.completed : nextIt.completed === true;
    if (!completionChanged) continue;

    const startKey = `${changedNoteId}::${nextIt.id}`;
    const desiredCompleted = Boolean(nextIt.completed);
    const visited = new Set<string>([startKey]);
    const queue = [startKey];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      const neighbors = adjacency.get(cur);
      if (!neighbors) continue;
      for (const nxt of neighbors) {
        if (visited.has(nxt)) continue;
        visited.add(nxt);
        targetCompletionByKey.set(nxt, desiredCompleted);
        queue.push(nxt);
      }
    }
  }

  if (targetCompletionByKey.size === 0) {
    return { updatedNotes: notes, syncedNoteIds: [] };
  }

  const syncedNoteIds: string[] = [];
  const updatedNotes = notes.map((note) => {
    if (!note || note.id === changedNoteId || note.isDeleted || !Array.isArray(note.checklist)) {
      return note;
    }
    let noteMutated = false;
    const nextNoteChecklist = note.checklist.map((item) => {
      if (!item?.id) return item;
      const desired = targetCompletionByKey.get(`${note.id}::${item.id}`);
      if (desired === undefined || item.completed === desired) return item;
      noteMutated = true;
      return {
        ...item,
        completed: desired,
        completedAt: desired ? nowMs : undefined,
      };
    });

    if (!noteMutated) return note;
    syncedNoteIds.push(note.id);
    if (note.autoSortChecked) {
      nextNoteChecklist.sort((a, b) => (a.completed === b.completed ? 0 : a.completed ? 1 : -1));
    }
    return {
      ...note,
      checklist: nextNoteChecklist,
      updatedAt: nowMs,
    };
  });

  return { updatedNotes, syncedNoteIds };
}

/**
 * 164 · 담당자별 미완료 할 일 그룹화
 */
export function collectOpenTasksByAssignee(notes: Note[]): Array<{
  assignee: string;
  items: Array<{ noteId: string; noteTitle: string; item: ChecklistItem }>;
}> {
  const groups = new Map<string, Array<{ noteId: string; noteTitle: string; item: ChecklistItem }>>();
  for (const note of notes || []) {
    if (!note || note.isDeleted || note.isArchived || !Array.isArray(note.checklist)) continue;
    if (note.isLocked || getEffectiveLockState(notes, note).isProtected) continue;
    for (const item of note.checklist) {
      if (!item || item.completed) continue;
      const who = (item.assignee || '미지정').trim() || '미지정';
      if (!groups.has(who)) groups.set(who, []);
      groups.get(who)!.push({
        noteId: note.id,
        noteTitle: (note.title || '할 일').trim(),
        item,
      });
    }
  }
  return Array.from(groups.entries()).map(([assignee, items]) => ({ assignee, items }));
}

/**
 * 165 · 날짜/기한이 없는 열린 할 일만 별도 추출
 */
export function collectUndatedOpenTasks(notes: Note[]): Array<{
  noteId: string;
  noteTitle: string;
  item: ChecklistItem;
}> {
  const out: Array<{ noteId: string; noteTitle: string; item: ChecklistItem }> = [];
  for (const note of notes || []) {
    if (!note || note.isDeleted || note.isArchived || !Array.isArray(note.checklist)) continue;
    if (note.isLocked || getEffectiveLockState(notes, note).isProtected) continue;
    for (const item of note.checklist) {
      if (!item || item.completed) continue;
      if (!item.scheduledDate && !item.dueDate) {
        out.push({
          noteId: note.id,
          noteTitle: (note.title || '할 일').trim(),
          item,
        });
      }
    }
  }
  return out;
}

/**
 * 166 · [[노트 제목]] 위키 링크 추출 및 167 · 역방향 참조 탐색
 */
export function extractWikiLinkTitles(content?: string): string[] {
  if (!content || typeof content !== 'string') return [];
  const matches = content.match(/\[\[([^\]\n]+)\]\]/g) || [];
  const titles = new Set<string>();
  for (const raw of matches) {
    const inner = raw.slice(2, -2).trim();
    if (inner) titles.add(inner);
  }
  return Array.from(titles);
}

export function findWikiBacklinksForNote(
  targetNote: Pick<Note, 'id' | 'title'>,
  allNotes: Note[]
): Note[] {
  const targetTitle = (targetNote?.title || '').trim().toLowerCase();
  if (!targetTitle) return [];
  return (allNotes || []).filter((n) => {
    if (!n || n.isDeleted || n.id === targetNote.id) return false;
    if (n.isLocked || getEffectiveLockState(allNotes, n).isProtected) return false;
    const linkedTitles = extractWikiLinkTitles(n.content).map((t) => t.toLowerCase());
    return linkedTitles.includes(targetTitle);
  });
}

/**
 * 161 · 결정 변경 이력 추가
 */
export function createDecisionHistoryEntry(params: {
  decision: string;
  rationale: string;
  previousDecision?: string;
  author?: string;
  sourceNoteId?: string;
}): import('../types/note').DecisionHistoryEntry {
  return {
    id: `dec_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    decision: params.decision.trim(),
    rationale: params.rationale.trim(),
    previousDecision: params.previousDecision?.trim() || undefined,
    author: params.author?.trim() || '나',
    changedAt: Date.now(),
    sourceNoteId: params.sourceNoteId,
  };
}

/**
 * 106 · 빠른 문구 확장 (;결정, ;회의, ;인용 등)
 */
export function expandQuickSnippetTrigger(text: string): { expanded: string; didExpand: boolean } {
  if (!text) return { expanded: text, didExpand: false };
  const rules: Array<[RegExp, string]> = [
    [
      /(^|\s);결정$/m,
      '$1■ 결정사항: \n• 근거: \n• 다음 조치: ',
    ],
    [
      /(^|\s);회의$/m,
      '$1# 회의록\n- 일시: \n- 참석자: \n- 안건: \n- 미결 과제: ',
    ],
    [
      /(^|\s);인용$/m,
      '$1> [원문 인용] \n  — 출처: \n[내 해석] ',
    ],
  ];
  let cur = text;
  let didExpand = false;
  for (const [regex, repl] of rules) {
    if (regex.test(cur)) {
      cur = cur.replace(regex, repl);
      didExpand = true;
      break;
    }
  }
  return { expanded: cur, didExpand };
}

/**
 * 104 · 마크다운 제목 기반 접을 수 있는 문서 개요 추출
 */
export interface DocumentOutlineHeading {
  lineIndex: number;
  level: 1 | 2 | 3;
  title: string;
}

export function extractDocumentOutlineHeadings(content: string): DocumentOutlineHeading[] {
  if (!content) return [];
  const lines = content.split('\n');
  const out: DocumentOutlineHeading[] = [];
  lines.forEach((line, idx) => {
    const m = line.match(/^(#{1,3})\s+(.+)$/);
    if (m) {
      out.push({
        lineIndex: idx,
        level: m[1].length as 1 | 2 | 3,
        title: m[2].trim(),
      });
    }
  });
  return out;
}

/**
 * 108 · TSV/CSV 표 붙여넣기 자동 마크다운 표 변환
 */
export function convertTsvOrCsvToMarkdownTable(raw: string): string {
  const lines = raw
    .trim()
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return raw;
  const sep = lines[0].includes('\t') ? '\t' : lines[0].includes(',') ? ',' : null;
  if (!sep) return raw;
  const rows = lines.map((l) => l.split(sep).map((c) => c.trim()));
  const cols = Math.max(...rows.map((r) => r.length));
  const normalizeRow = (r: string[]) =>
    `| ${Array.from({ length: cols }, (_, i) => r[i] || '').join(' | ')} |`;
  const header = normalizeRow(rows[0]);
  const divider = `| ${Array.from({ length: cols }, () => '---').join(' | ')} |`;
  const body = rows.slice(1).map(normalizeRow);
  return [header, divider, ...body].join('\n');
}

/**
 * 대소문자 무시 검색 시 터키어 'İ' 등 길이 변화가 생기는 문자에서도
 * 원본 문자열의 정확한 UTF-16 [start, end] 인덱스를 반환합니다.
 */
export function findMatchesWithOriginalIndices(
  content: string,
  findText: string,
  caseSensitive = false
): Array<{ start: number; end: number }> {
  if (!content || !findText) return [];
  const matches: Array<{ start: number; end: number }> = [];
  if (caseSensitive) {
    let pos = 0;
    while ((pos = content.indexOf(findText, pos)) !== -1) {
      matches.push({ start: pos, end: pos + findText.length });
      pos += Math.max(1, findText.length);
    }
    return matches;
  }

  const targetLower = findText.toLowerCase();
  if (!targetLower) return [];
  // 코드 포인트별로 원문 시작/끝 오프셋을 기록하여 길이 변화(İ -> i̇)가 있어도 오프셋 밀림 방지
  let lowered = '';
  const origStarts: number[] = [];
  const origEnds: number[] = [];
  let i = 0;
  while (i < content.length) {
    const cp = content.codePointAt(i)!;
    const chLen = cp > 0xffff ? 2 : 1;
    const ch = content.slice(i, i + chLen);
    const chLower = ch.toLowerCase();
    for (let k = 0; k < chLower.length; k++) {
      origStarts.push(i);
      origEnds.push(i + chLen);
    }
    lowered += chLower;
    i += chLen;
  }

  let pos = 0;
  while ((pos = lowered.indexOf(targetLower, pos)) !== -1) {
    const endPos = pos + targetLower.length;
    matches.push({
      start: origStarts[pos],
      end: origEnds[endPos - 1],
    });
    pos += Math.max(1, targetLower.length);
  }
  return matches;
}

/**
 * 110 · 지정 범위 내 찾아 바꾸기 (전체 / 선택 구간 / 현재 문단)
 */
export function applyScopedFindReplace(params: {
  content: string;
  findText: string;
  replaceText: string;
  scope: 'all' | 'selection' | 'paragraph';
  selection?: { start: number; end: number };
  cursorOffset?: number;
  caseSensitive?: boolean;
}): { nextContent: string; replacedCount: number } {
  const {
    content,
    findText,
    replaceText,
    scope,
    selection,
    cursorOffset = 0,
    caseSensitive = false,
  } = params;
  if (!findText) return { nextContent: content, replacedCount: 0 };

  let start = 0;
  let end = content.length;
  if (scope === 'selection') {
    if (!selection || selection.end <= selection.start) {
      // 선택영역 모드에서 선택이 비어 있으면 전체 치환하지 않고 안전하게 중단 (#016)
      return { nextContent: content, replacedCount: 0 };
    }
    start = Math.max(0, selection.start);
    end = Math.min(content.length, selection.end);
  } else if (scope === 'paragraph') {
    const safePos = Math.max(0, Math.min(content.length, selection?.start ?? cursorOffset));
    const prevBreak = content.lastIndexOf('\n', Math.max(0, safePos - 1));
    const nextBreak = content.indexOf('\n', safePos);
    start = prevBreak === -1 ? 0 : prevBreak + 1;
    end = nextBreak === -1 ? content.length : nextBreak;
  }

  const targetSlice = content.slice(start, end);
  const matches = findMatchesWithOriginalIndices(targetSlice, findText, caseSensitive);
  if (matches.length === 0) return { nextContent: content, replacedCount: 0 };

  let replacedSlice = '';
  let cursor = 0;
  for (const m of matches) {
    replacedSlice += targetSlice.slice(cursor, m.start) + replaceText;
    cursor = m.end;
  }
  replacedSlice += targetSlice.slice(cursor);

  return {
    nextContent: content.slice(0, start) + replacedSlice + content.slice(end),
    replacedCount: matches.length,
  };
}

/**
 * 105 · 문단 재배치: 커서가 위치한 문단(줄)을 위/아래 문단과 통째로 맞바꾸고 새 커서 위치를 반환합니다.
 */
export function moveParagraphAtCursor(
  content: string,
  cursorOffset: number,
  direction: 'up' | 'down'
): { nextContent: string; nextCursorOffset: number; moved: boolean } {
  if (!content) return { nextContent: content, nextCursorOffset: cursorOffset, moved: false };
  const lines = content.split('\n');
  if (lines.length < 2) {
    return { nextContent: content, nextCursorOffset: cursorOffset, moved: false };
  }
  const safeOffset = Math.max(0, Math.min(content.length, cursorOffset));
  let lineIdx = 0;
  let pos = 0;
  for (let i = 0; i < lines.length; i++) {
    const end = pos + lines[i].length;
    if (safeOffset <= end || i === lines.length - 1) {
      lineIdx = i;
      break;
    }
    pos = end + 1;
  }
  const targetIdx = direction === 'up' ? lineIdx - 1 : lineIdx + 1;
  if (targetIdx < 0 || targetIdx >= lines.length) {
    return { nextContent: content, nextCursorOffset: safeOffset, moved: false };
  }
  const nextLines = [...lines];
  const curLine = nextLines[lineIdx];
  nextLines[lineIdx] = nextLines[targetIdx];
  nextLines[targetIdx] = curLine;

  let nextCursor = 0;
  for (let i = 0; i < targetIdx; i++) {
    nextCursor += nextLines[i].length + 1;
  }
  return {
    nextContent: nextLines.join('\n'),
    nextCursorOffset: nextCursor,
    moved: true,
  };
}

const SUP_MAP: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴',
  '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  '+': '⁺', '-': '⁻', 'n': 'ⁿ', 'i': 'ⁱ',
};
const SUB_MAP: Record<string, string> = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄',
  '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
  '+': '₊', '-': '₋',
};

/**
 * 109 · 수식 입력 프리뷰: $...$ 또는 ^/{}/frac 표현을 읽기 쉬운 유니코드 수식으로 변환합니다.
 */
export function extractInlineMathPreviews(content: string): string[] {
  if (!content) return [];
  const matches = content.match(/\$([^$\n]{1,64})\$/g) || [];
  return matches.slice(0, 4).map((raw) => {
    const inner = raw.slice(1, -1).trim();
    return inner
      .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, '($1)/($2)')
      .replace(/\^\{?([0-9+\-ni]+)\}?/g, (_m, exp: string) =>
        exp
          .split('')
          .map((c) => SUP_MAP[c] || c)
          .join('')
      )
      .replace(/_\{?([0-9+\-]+)\}?/g, (_m, sub: string) =>
        sub
          .split('')
          .map((c) => SUB_MAP[c] || c)
          .join('')
      )
      .replace(/\\times/g, '×')
      .replace(/\\div/g, '÷')
      .replace(/\\sqrt\{([^}]+)\}/g, '√($1)');
  });
}
