import {
  ErrorCauseCategory,
  Note,
  PdfOutlineItem,
  StudyPack,
  StudyPackItem,
} from '../types/note';
import { findMatchingSampleDocument } from '../constants/sampleDocuments';
import { isOnboardingSampleNote } from './unifiedSearch';

/**
 * 뷰어와 시험 범위 묶음이 동일한 PDF 전체 쪽 수를 사용하도록 계산합니다.
 * 저장된 pdfPages가 아직 펼쳐지지 않은 기본 샘플 PDF도 샘플 정의 쪽 수를 반환합니다.
 */
export function resolveStudyPackNoteTotalPages(note?: Note | null): number {
  if (!note) return 1;
  if (Array.isArray(note.pdfPages) && note.pdfPages.length > 0) {
    return note.pdfPages.length;
  }
  if (typeof note.totalPages === 'number' && note.totalPages > 0) {
    return Math.round(note.totalPages);
  }
  if (
    (note.noteType === 'pdf' || Boolean(note.pdfName)) &&
    (isOnboardingSampleNote(note) || Boolean(findMatchingSampleDocument(note.title, note.pdfName)))
  ) {
    const sampleDoc = findMatchingSampleDocument(note.title, note.pdfName);
    if (sampleDoc?.pages?.length) {
      return sampleDoc.pages.length;
    }
  }
  return 1;
}

export function resolveStudyPackPagePreviewText(
  note?: Note | null,
  pageNumber = 1
): string {
  if (!note) return '(원본 PDF 문서를 찾을 수 없습니다 — 복구 필요)';
  const idx = Math.max(0, Math.round(pageNumber || 1) - 1);
  const direct = note.pdfPages?.[idx]?.content;
  if (direct && direct.trim()) return direct;
  if (
    (!Array.isArray(note.pdfPages) || note.pdfPages.length === 0) &&
    (note.noteType === 'pdf' || Boolean(note.pdfName))
  ) {
    const sampleDoc = findMatchingSampleDocument(note.title, note.pdfName);
    const sampleText = sampleDoc?.pages?.[idx]?.content;
    if (sampleText && sampleText.trim()) return sampleText;
  }
  return '(텍스트 없음 — 스캔 문서이거나 원본 PDF 복구/OCR이 필요합니다)';
}

export function validateAndParsePdfPageRange(
  startInput: string,
  endInput: string,
  maxPages: number
):
  | { valid: true; startPage: number; endPage: number }
  | { valid: false; error: string } {
  const safeMax = Math.max(1, Math.round(maxPages || 1));
  const cleanStart = String(startInput ?? '').trim();
  const cleanEnd = String(endInput ?? '').trim();
  if (!/^\d+$/.test(cleanStart) || !/^\d+$/.test(cleanEnd)) {
    return {
      valid: false,
      error: `쪽 번호는 1~${safeMax} 사이의 정수로 입력해주세요.`,
    };
  }
  const startPage = Number(cleanStart);
  const endPage = Number(cleanEnd);
  if (startPage < 1 || endPage < 1) {
    return {
      valid: false,
      error: '쪽 번호는 1쪽 이상이어야 합니다.',
    };
  }
  if (startPage > safeMax || endPage > safeMax) {
    return {
      valid: false,
      error: `입력한 범위(${startPage}~${endPage}쪽)가 문서 전체 쪽 수(${safeMax}쪽)를 초과했습니다.`,
    };
  }
  if (startPage > endPage) {
    return {
      valid: false,
      error: `시작 쪽(${startPage})은 끝 쪽(${endPage})보다 클 수 없습니다.`,
    };
  }
  return { valid: true, startPage, endPage };
}

export interface ExpandedStudyStep {
  stepIndex: number;
  packItem: StudyPackItem;
  packItemIndex: number;
  note: Note | null;
  isDeletedOrMissing: boolean;
  pageNumber?: number;
  label: string;
}

export function buildStudyPackSequence(
  pack: StudyPack,
  notes: Note[]
): ExpandedStudyStep[] {
  const noteMap = new Map<string, Note>();
  for (const n of notes || []) {
    if (n?.id) noteMap.set(n.id, n);
  }
  const ordered = [...(pack.items || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const steps: ExpandedStudyStep[] = [];

  ordered.forEach((item, itemIdx) => {
    const targetNote = noteMap.get(item.noteId) || null;
    const missing = !targetNote || Boolean(targetNote.isDeleted);
    if (item.kind === 'pdf_range' && Array.isArray(item.pageIds) && item.pageIds.length > 0) {
      const pageIndexById = new Map<string, number>();
      (targetNote?.pdfPages || []).forEach((pg, pgIdx) => {
        if (pg?.id) pageIndexById.set(pg.id, pgIdx + 1);
      });
      item.pageIds.forEach((pid) => {
        const hasPage = pageIndexById.has(pid);
        const resolvedPageNum = hasPage ? pageIndexById.get(pid) : undefined;
        const pageMissing = missing || !hasPage;
        steps.push({
          stepIndex: steps.length,
          packItem: item,
          packItemIndex: itemIdx,
          note: targetNote,
          isDeletedOrMissing: pageMissing,
          pageNumber: resolvedPageNum,
          label: `${item.title || targetNote?.title || 'PDF'} · ${
            hasPage ? `P.${resolvedPageNum}` : '(이동/삭제된 쪽)'
          }`,
        });
      });
    } else if (
      item.kind === 'pdf_range' &&
      typeof item.startPage === 'number' &&
      typeof item.endPage === 'number'
    ) {
      const start = Math.max(1, item.startPage);
      const end = Math.max(start, item.endPage);
      for (let p = start; p <= end; p++) {
        steps.push({
          stepIndex: steps.length,
          packItem: item,
          packItemIndex: itemIdx,
          note: targetNote,
          isDeletedOrMissing: missing,
          pageNumber: p,
          label: `${item.title || targetNote?.title || 'PDF'} · P.${p}`,
        });
      }
    } else {
      steps.push({
        stepIndex: steps.length,
        packItem: item,
        packItemIndex: itemIdx,
        note: targetNote,
        isDeletedOrMissing: missing,
        pageNumber: item.startPage,
        label: item.title || targetNote?.title || '학습 노트',
      });
    }
  });

  return steps;
}

export function computeStudyPackProgress(pack: StudyPack, notes: Note[]) {
  const items = pack.items || [];
  const totalItems = items.length;
  const completedItems = items.filter((it) => Boolean(it.completed)).length;
  const steps = buildStudyPackSequence(pack, notes);
  const clampedIdx =
    steps.length > 0 ? Math.max(0, Math.min(steps.length - 1, pack.currentIndex || 0)) : 0;
  return {
    totalItems,
    completedItems,
    totalSteps: steps.length,
    currentStepIndex: clampedIdx,
    currentStep: steps[clampedIdx] || null,
    percent: totalItems > 0 ? Math.round((completedItems / totalItems) * 100) : 0,
  };
}

export function advanceStudyPackStep(
  pack: StudyPack,
  notes: Note[],
  direction: 'next' | 'prev'
): { nextCurrentIndex: number; updatedItems: StudyPackItem[]; currentStep: ExpandedStudyStep | null } {
  const steps = buildStudyPackSequence(pack, notes);
  if (steps.length === 0) {
    return { nextCurrentIndex: 0, updatedItems: pack.items || [], currentStep: null };
  }
  const curIdx = Math.max(0, Math.min(steps.length - 1, pack.currentIndex || 0));
  const curStep = steps[curIdx];
  const nextIdx =
    direction === 'next'
      ? Math.min(steps.length - 1, curIdx + 1)
      : Math.max(0, curIdx - 1);

  const isAdvancingPastLastStep = direction === 'next' && curIdx === steps.length - 1;
  const shouldMarkItemDone =
    direction === 'next' &&
    Boolean(curStep) &&
    (isAdvancingPastLastStep ||
      (nextIdx > curIdx && steps[nextIdx]?.packItem.id !== curStep.packItem.id));

  const updatedItems = (pack.items || []).map((it) =>
    shouldMarkItemDone && it.id === curStep.packItem.id
      ? { ...it, completed: true, lastStudiedAt: Date.now() }
      : it
  );

  return {
    nextCurrentIndex: nextIdx,
    updatedItems,
    currentStep: steps[nextIdx] || null,
  };
}

/**
 * 141 · 목차별 학습 진행률 집계
 */
export function computeChapterProgressStats(note?: Partial<Note> | null): {
  total: number;
  done: number;
  inProgress: number;
  unread: number;
  percent: number;
} {
  const outline: PdfOutlineItem[] = Array.isArray(note?.pdfOutline) ? note!.pdfOutline! : [];
  const map = note?.chapterProgress || {};
  let done = 0;
  let inProgress = 0;
  let unread = 0;
  for (const item of outline) {
    const st = map[item.id] || 'unread';
    if (st === 'done') done++;
    else if (st === 'in_progress') inProgress++;
    else unread++;
  }
  const total = outline.length;
  return {
    total,
    done,
    inProgress,
    unread,
    percent: total > 0 ? Math.round((done / total) * 100) : 0,
  };
}

/**
 * 142 · 문서 개정판 버전 시리즈 묶기
 */
export function groupNotesByRevisionSeries(notes: Note[]): Record<string, Note[]> {
  const groups: Record<string, Note[]> = {};
  for (const n of notes || []) {
    if (!n || n.isDeleted || !n.revisionGroupId) continue;
    if (!groups[n.revisionGroupId]) groups[n.revisionGroupId] = [];
    groups[n.revisionGroupId].push(n);
  }
  for (const key of Object.keys(groups)) {
    groups[key].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  }
  return groups;
}

/**
 * 144 · 오답 원인 분류 통계
 */
export function summarizeErrorCauseDistribution(notes: Note[]): Array<{
  category: ErrorCauseCategory;
  label: string;
  count: number;
  noteIds: string[];
}> {
  const labels: Record<ErrorCauseCategory, string> = {
    concept: '개념 이해 부족',
    calculation: '계산 실수',
    misread: '문제/조건 오독',
    time: '시간 배분 부족',
    memorization: '공식/암기 누락',
    other: '기타',
  };
  const buckets = new Map<ErrorCauseCategory, string[]>();
  for (const n of notes || []) {
    if (!n || n.isDeleted || !n.errorCategory) continue;
    const arr = buckets.get(n.errorCategory) || [];
    arr.push(n.id);
    buckets.set(n.errorCategory, arr);
  }
  return (Object.keys(labels) as ErrorCauseCategory[])
    .map((cat) => ({
      category: cat,
      label: labels[cat],
      count: (buckets.get(cat) || []).length,
      noteIds: buckets.get(cat) || [],
    }))
    .filter((entry) => entry.count > 0);
}
