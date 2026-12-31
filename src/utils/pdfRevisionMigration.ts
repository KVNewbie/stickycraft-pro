import {
  FreeHandStroke,
  FreeTextBox,
  Note,
  NoteImage,
  PageOverlayItem,
  PaperTemplate,
  PdfCommentThread,
  PdfPageData,
  PdfPageMarginConfig,
  PdfRevisionMappingEntry,
  PdfRevisionMigrationRecord,
  PdfStampItem,
  PdfTextHighlightRect,
} from '../types/note';

function normalizeTextForComparison(page?: Partial<PdfPageData> | null): string {
  if (!page) return '';
  const combined = `${page.title || ''} ${page.content || ''}`
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return combined;
}

function tokenizeWords(text: string): Set<string> {
  const tokens = new Set<string>();
  if (!text) return tokens;
  for (const part of text.split(/\s+/)) {
    const clean = part.trim();
    if (clean.length >= 2) {
      tokens.add(clean);
    }
  }
  return tokens;
}

function extractTrigrams(text: string): Set<string> {
  const grams = new Set<string>();
  const compact = text.replace(/\s+/g, '');
  if (compact.length < 3) {
    if (compact.length > 0) grams.add(compact);
    return grams;
  }
  for (let i = 0; i <= compact.length - 3; i++) {
    grams.add(compact.slice(i, i + 3));
  }
  return grams;
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 0;
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  for (const item of small) {
    if (large.has(item)) inter++;
  }
  const union = a.size + b.size - inter;
  return union > 0 ? inter / union : 0;
}

export function computePdfPageContentSimilarity(
  oldPage?: Partial<PdfPageData> | null,
  newPage?: Partial<PdfPageData> | null
): number {
  const textA = normalizeTextForComparison(oldPage);
  const textB = normalizeTextForComparison(newPage);
  if (!textA && !textB) return 0;
  if (!textA || !textB) return 0;
  if (textA === textB) return 1.0;

  const wordsA = tokenizeWords(textA);
  const wordsB = tokenizeWords(textB);
  const wordSim = jaccardSimilarity(wordsA, wordsB);

  const triA = extractTrigrams(textA);
  const triB = extractTrigrams(textB);
  const triSim = jaccardSimilarity(triA, triB);

  const titleA = (oldPage?.title || '').trim().toLowerCase();
  const titleB = (newPage?.title || '').trim().toLowerCase();
  const titleBoost =
    titleA && titleB && titleA.length >= 2 && (titleA === titleB || titleA.includes(titleB) || titleB.includes(titleA))
      ? 0.22
      : 0;

  return Math.min(1, Number((wordSim * 0.55 + triSim * 0.45 + titleBoost * (1 - wordSim * 0.55)).toFixed(4)));
}

export interface RevisionMatchPlan {
  mappings: PdfRevisionMappingEntry[];
  needsReviewPages: number[];
  addedTargetPages: number[];
  removedSourcePages: number[];
}

/**
 * 121 · 122 · 개정판 PDF와 기존 PDF 페이지 간 내용 기반 최적 1:1 매핑 계산
 * (페이지 추가, 삭제, 순서 재배치, 일부 수정에도 본문 유사도로 정확한 짝을 찾고 신뢰도 낮은 쪽은 확인 대상으로 분류)
 */
export function computeRevisionPageMapping(
  oldPages: PdfPageData[],
  newPages: PdfPageData[],
  options?: { autoThreshold?: number; minMatchThreshold?: number }
): RevisionMatchPlan {
  const autoThreshold = options?.autoThreshold ?? 0.62;
  const minMatchThreshold = options?.minMatchThreshold ?? 0.25;

  const safeOld = Array.isArray(oldPages) ? oldPages : [];
  const safeNew = Array.isArray(newPages) ? newPages : [];

  const pairs: Array<{ oldIdx: number; newIdx: number; sim: number; bonusSim: number }> = [];
  for (let i = 0; i < safeOld.length; i++) {
    for (let j = 0; j < safeNew.length; j++) {
      const sim = computePdfPageContentSimilarity(safeOld[i], safeNew[j]);
      // 동률일 때만 위치 근접성에 아주 미세한 가중치를 두어 순서 변경 페이지도 정확히 추적
      const proxBonus = Math.max(0, 1 - Math.abs(i - j) / Math.max(1, safeNew.length)) * 0.01;
      if (sim >= minMatchThreshold) {
        pairs.push({ oldIdx: i, newIdx: j, sim, bonusSim: sim + proxBonus });
      }
    }
  }

  pairs.sort((a, b) => b.bonusSim - a.bonusSim);

  const usedOld = new Set<number>();
  const usedNew = new Set<number>();
  const oldToNew = new Map<number, { newIdx: number; sim: number }>();

  for (const p of pairs) {
    if (usedOld.has(p.oldIdx) || usedNew.has(p.newIdx)) continue;
    usedOld.add(p.oldIdx);
    usedNew.add(p.newIdx);
    oldToNew.set(p.oldIdx, { newIdx: p.newIdx, sim: p.sim });
  }

  const mappings: PdfRevisionMappingEntry[] = [];
  const needsReviewPages: number[] = [];
  const removedSourcePages: number[] = [];

  for (let i = 0; i < safeOld.length; i++) {
    const oldPageNumber = safeOld[i]?.pageNumber || i + 1;
    const matched = oldToNew.get(i);
    if (!matched) {
      removedSourcePages.push(oldPageNumber);
      needsReviewPages.push(oldPageNumber);
      mappings.push({
        sourcePageNumber: oldPageNumber,
        targetPageNumber: null,
        similarity: 0,
        confidence: 'unmatched',
        status: 'removed',
      });
      continue;
    }

    const targetPageNumber = safeNew[matched.newIdx]?.pageNumber || matched.newIdx + 1;
    const confidence: PdfRevisionMappingEntry['confidence'] =
      matched.sim >= autoThreshold ? 'auto' : 'needs_confirm';
    const moved = targetPageNumber !== oldPageNumber;
    const status: PdfRevisionMappingEntry['status'] =
      matched.sim >= 0.92
        ? moved
          ? 'moved'
          : 'unchanged'
        : moved
        ? 'moved'
        : 'modified';

    if (confidence === 'needs_confirm') {
      needsReviewPages.push(oldPageNumber);
    }

    mappings.push({
      sourcePageNumber: oldPageNumber,
      targetPageNumber,
      similarity: matched.sim,
      confidence,
      status,
    });
  }

  const addedTargetPages: number[] = [];
  for (let j = 0; j < safeNew.length; j++) {
    if (!usedNew.has(j)) {
      addedTargetPages.push(safeNew[j]?.pageNumber || j + 1);
    }
  }

  return {
    mappings,
    needsReviewPages,
    addedTargetPages,
    removedSourcePages,
  };
}

export interface MigrateAnnotationsResult {
  strokes: Array<FreeHandStroke & { pageIndex?: number }>;
  textBoxes: FreeTextBox[];
  pdfComments: PdfCommentThread[];
  pdfStamps: PdfStampItem[];
  images: NoteImage[];
  pageOverlays: PageOverlayItem[];
  pdfHighlights: PdfTextHighlightRect[];
  pdfPageMargins: Record<number, PdfPageMarginConfig>;
  pageTemplates: Record<number, PaperTemplate>;
  pageRotations: Record<number, number>;
  record: PdfRevisionMigrationRecord;
}

/**
 * 121 · 기존 노트의 모든 필기/텍스트상자/댓글/형광펜/여백을 매핑 계획(+사용자 수동 지정)에 따라 개정판 페이지 번호로 안전하게 이관
 */
export function migrateAnnotationsToRevisedPdf(params: {
  sourceNote: Partial<Note>;
  oldPages: PdfPageData[];
  newPages: PdfPageData[];
  manualOverrides?: Record<number, number | null>;
  existingTargetStrokes?: Array<FreeHandStroke & { pageIndex?: number }>;
  existingTargetTextBoxes?: FreeTextBox[];
  existingTargetComments?: PdfCommentThread[];
  existingTargetStamps?: PdfStampItem[];
  existingTargetImages?: NoteImage[];
  existingTargetOverlays?: PageOverlayItem[];
  existingTargetHighlights?: PdfTextHighlightRect[];
}): MigrateAnnotationsResult {
  const { sourceNote, oldPages, newPages, manualOverrides = {} } = params;
  const plan = computeRevisionPageMapping(oldPages, newPages);

  const pageMap = new Map<number, number | null>();
  const perSourceMigratedCount = new Map<number, number>();
  const finalMappings: PdfRevisionMappingEntry[] = plan.mappings.map((m) => {
    const hasOverride = Object.prototype.hasOwnProperty.call(manualOverrides, m.sourcePageNumber);
    if (hasOverride) {
      const overrideTarget = manualOverrides[m.sourcePageNumber];
      pageMap.set(m.sourcePageNumber, overrideTarget);
      return {
        ...m,
        targetPageNumber: overrideTarget,
        confidence: overrideTarget ? 'manual' : 'unmatched',
        manuallyLinked: true,
      };
    }
    pageMap.set(m.sourcePageNumber, m.targetPageNumber);
    return m;
  });

  let totalMigrated = 0;
  const bump = (srcPage: number) => {
    totalMigrated++;
    perSourceMigratedCount.set(srcPage, (perSourceMigratedCount.get(srcPage) || 0) + 1);
  };

  const remappedStrokes: Array<FreeHandStroke & { pageIndex?: number }> = [
    ...(params.existingTargetStrokes || []),
  ];
  for (const s of sourceNote.strokes || []) {
    const srcPage = (s as any).pageIndex || 1;
    const dstPage = pageMap.get(srcPage);
    if (dstPage && dstPage >= 1) {
      remappedStrokes.push({
        ...s,
        id: `mig_${dstPage}_${s.id}`,
        pageIndex: dstPage,
      });
      bump(srcPage);
    }
  }

  const remappedTextBoxes: FreeTextBox[] = [...(params.existingTargetTextBoxes || [])];
  for (const tb of sourceNote.textBoxes || []) {
    const srcPage = tb.pageIndex || 1;
    const dstPage = pageMap.get(srcPage);
    if (dstPage && dstPage >= 1) {
      remappedTextBoxes.push({
        ...tb,
        id: `mig_tb_${dstPage}_${tb.id}`,
        pageIndex: dstPage,
      });
      bump(srcPage);
    }
  }

  const remappedComments: PdfCommentThread[] = [...(params.existingTargetComments || [])];
  for (const cm of sourceNote.pdfComments || []) {
    const srcPage = cm.pageIndex || 1;
    const dstPage = pageMap.get(srcPage);
    if (dstPage && dstPage >= 1) {
      remappedComments.push({
        ...cm,
        id: `mig_cm_${dstPage}_${cm.id}`,
        pageIndex: dstPage,
      });
      bump(srcPage);
    }
  }

  const remappedStamps: PdfStampItem[] = [...(params.existingTargetStamps || [])];
  for (const st of sourceNote.pdfStamps || []) {
    const srcPage = st.pageIndex || 1;
    const dstPage = pageMap.get(srcPage);
    if (dstPage && dstPage >= 1) {
      remappedStamps.push({
        ...st,
        id: `mig_st_${dstPage}_${st.id}`,
        pageIndex: dstPage,
      });
      bump(srcPage);
    }
  }

  const remappedImages: NoteImage[] = [...(params.existingTargetImages || [])];
  for (const img of sourceNote.images || []) {
    const srcPage = img.pageIndex || 1;
    const dstPage = pageMap.get(srcPage);
    if (dstPage && dstPage >= 1) {
      remappedImages.push({
        ...img,
        id: `mig_img_${dstPage}_${img.id}`,
        pageIndex: dstPage,
      });
      bump(srcPage);
    }
  }

  const remappedOverlays: PageOverlayItem[] = [...(params.existingTargetOverlays || [])];
  for (const ov of sourceNote.pageOverlays || []) {
    const srcPage = ov.pageIndex || 1;
    const dstPage = pageMap.get(srcPage);
    if (dstPage && dstPage >= 1) {
      remappedOverlays.push({
        ...ov,
        id: `mig_ov_${dstPage}_${ov.id}`,
        pageIndex: dstPage,
      });
      bump(srcPage);
    }
  }

  const remappedHighlights: PdfTextHighlightRect[] = [
    ...(params.existingTargetHighlights || []),
  ];
  for (const hl of sourceNote.pdfHighlights || []) {
    const srcPage = hl.pageIndex || 1;
    const dstPage = pageMap.get(srcPage);
    if (dstPage && dstPage >= 1) {
      remappedHighlights.push({
        ...hl,
        id: `mig_hl_${dstPage}_${hl.id}`,
        pageIndex: dstPage,
      });
      bump(srcPage);
    }
  }

  const remappedMargins: Record<number, PdfPageMarginConfig> = {};
  if (sourceNote.pdfPageMargins?.[0]) {
    remappedMargins[0] = { ...sourceNote.pdfPageMargins[0] };
  }
  const remappedTemplates: Record<number, PaperTemplate> = {};
  const remappedRotations: Record<number, number> = {};

  for (const [srcPage, dstPage] of pageMap.entries()) {
    if (!dstPage || dstPage < 1) continue;
    if (sourceNote.pdfPageMargins?.[srcPage]) {
      remappedMargins[dstPage] = { ...sourceNote.pdfPageMargins[srcPage] };
    }
    if (sourceNote.pageTemplates?.[srcPage]) {
      remappedTemplates[dstPage] = sourceNote.pageTemplates[srcPage];
    }
    if (sourceNote.pageRotations?.[srcPage]) {
      remappedRotations[dstPage] = sourceNote.pageRotations[srcPage];
    }
  }

  const needsReviewPages = finalMappings
    .filter((m) => m.confidence === 'needs_confirm' || m.confidence === 'unmatched')
    .map((m) => m.sourcePageNumber);

  const enrichedMappings = finalMappings.map((m) => ({
    ...m,
    migratedItemsCount: perSourceMigratedCount.get(m.sourcePageNumber) || 0,
  }));

  const record: PdfRevisionMigrationRecord = {
    id: `revmig_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    fromNoteId: sourceNote.id,
    fromDocName: sourceNote.title || sourceNote.pdfName,
    createdAt: Date.now(),
    totalSourcePages: oldPages.length,
    totalTargetPages: newPages.length,
    migratedCount: totalMigrated,
    needsReviewPages,
    mappings: enrichedMappings,
  };

  return {
    strokes: remappedStrokes,
    textBoxes: remappedTextBoxes,
    pdfComments: remappedComments,
    pdfStamps: remappedStamps,
    images: remappedImages,
    pageOverlays: remappedOverlays,
    pdfHighlights: remappedHighlights,
    pdfPageMargins: remappedMargins,
    pageTemplates: remappedTemplates,
    pageRotations: remappedRotations,
    record,
  };
}
