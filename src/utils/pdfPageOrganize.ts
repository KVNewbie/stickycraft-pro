import {
  AudioNote,
  FreeHandStroke,
  FreeTextBox,
  Note,
  NoteImage,
  PageOverlayItem,
  PaperTemplate,
  PdfCommentThread,
  PdfOutlineItem,
  PdfPageData,
  PdfPageMarginConfig,
  PdfRedactionRect,
  PdfStampItem,
  PdfTextHighlightRect,
} from '../types/note';

export interface PdfOrganizeDocumentState<S extends FreeHandStroke = FreeHandStroke> {
  pdfPages: PdfPageData[];
  pageImages: NoteImage[];
  pageOverlays?: PageOverlayItem[];
  strokes: S[];
  textBoxes: FreeTextBox[];
  audioNotes: AudioNote[];
  pdfStamps: PdfStampItem[];
  pdfRedactions: PdfRedactionRect[];
  pdfComments: PdfCommentThread[];
  pageRotations: Record<number, number>;
  pageTemplates: Record<number, PaperTemplate>;
  pdfPageMargins?: Record<number, PdfPageMarginConfig>;
  pdfHighlights?: PdfTextHighlightRect[];
  bookmarkedPages: number[];
  pdfOutline?: PdfOutlineItem[];
  totalPages: number;
}

function makeUid(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
}

function getOverlayPage(ov: PageOverlayItem): number {
  return ov.pageIndex || ov.page || 1;
}

function remapNumericRecord<T>(
  record: Record<number, T> | undefined,
  mapper: (oldPage: number) => number | undefined
): Record<number, T> {
  const next: Record<number, T> = {};
  if (!record) return next;
  for (const [key, value] of Object.entries(record)) {
    if (value === undefined) continue;
    const mapped = mapper(Number(key));
    if (mapped !== undefined && mapped >= 1) {
      next[mapped] = value;
    }
  }
  return next;
}

function remapPdfPageMargins(
  margins: Record<number, PdfPageMarginConfig> | undefined,
  mapper: (oldPage: number) => number | undefined
): Record<number, PdfPageMarginConfig> | undefined {
  if (!margins) return undefined;
  const next: Record<number, PdfPageMarginConfig> = {};
  for (const [key, value] of Object.entries(margins)) {
    if (!value) continue;
    const numericKey = Number(key);
    // 0번 키는 문서 전체 기본 여백 설정이므로 페이지 재정렬 시에도 유지합니다.
    if (numericKey === 0) {
      next[0] = { ...value };
      continue;
    }
    const mapped = mapper(numericKey);
    if (mapped !== undefined && mapped >= 1) {
      next[mapped] = { ...value };
    }
  }
  return next;
}

function remapPageIndexedItems<T extends { pageIndex?: number }>(
  items: T[],
  mapper: (oldPage: number) => number | undefined,
  cloneWithNewId?: (item: T, nextPage: number) => T
): T[] {
  const result: T[] = [];
  for (const item of items) {
    const mapped = mapper(item.pageIndex || 1);
    if (mapped === undefined || mapped < 1) continue;
    result.push(
      cloneWithNewId ? cloneWithNewId(item, mapped) : { ...item, pageIndex: mapped }
    );
  }
  return result;
}

function remapPageOverlaysList(
  overlays: PageOverlayItem[] | undefined,
  mapper: (oldPage: number) => number | undefined,
  cloneIdPrefix?: string
): PageOverlayItem[] | undefined {
  if (!overlays) return undefined;
  const result: PageOverlayItem[] = [];
  for (const ov of overlays) {
    const mapped = mapper(getOverlayPage(ov));
    if (mapped === undefined || mapped < 1) continue;
    result.push({
      ...ov,
      ...(cloneIdPrefix ? { id: makeUid(cloneIdPrefix) } : {}),
      pageIndex: mapped,
      ...(ov.page !== undefined ? { page: mapped } : {}),
    });
  }
  return result;
}

function remapPdfHighlights(
  highlights: PdfTextHighlightRect[] | undefined,
  mapper: (oldPage: number) => number | undefined,
  cloneIdPrefix?: string
): PdfTextHighlightRect[] | undefined {
  if (!highlights) return undefined;
  return remapPageIndexedItems(
    highlights,
    mapper,
    cloneIdPrefix
      ? (hl, pageIndex) => ({ ...hl, id: makeUid(cloneIdPrefix), pageIndex })
      : undefined
  );
}

/**
 * 1. PDF 쪽 이동: 선택한 쪽(fromPage)을 목표 위치(toPage)로 옮기며
 * 사진(pageImages), 회전(pageRotations), 여백(pdfPageMargins), 하이라이트(pdfHighlights),
 * 오버레이, 필기, 텍스트 상자, 녹음, 스탬프, 먹칠, 댓글, 속지, 북마크를 모두 함께 이동합니다.
 */
export function movePdfPageState<S extends FreeHandStroke>(
  state: PdfOrganizeDocumentState<S>,
  fromPage: number,
  toPage: number
): PdfOrganizeDocumentState<S> {
  const total = Math.max(state.totalPages, state.pdfPages.length);
  if (fromPage === toPage || fromPage < 1 || fromPage > total || toPage < 1 || toPage > total) {
    return state;
  }

  const oldOrder = Array.from({ length: total }, (_, i) => i + 1);
  const [movedOldNum] = oldOrder.splice(fromPage - 1, 1);
  oldOrder.splice(toPage - 1, 0, movedOldNum);

  const oldToNewMap = new Map<number, number>();
  oldOrder.forEach((oldNum, idx) => {
    oldToNewMap.set(oldNum, idx + 1);
  });

  const remapPage = (p?: number) => oldToNewMap.get(p || 1) ?? (p || 1);
  const mapExisting = (oldP: number) => oldToNewMap.get(oldP);

  const nextPdfPages =
    state.pdfPages.length >= total
      ? oldOrder.map((oldNum, idx) => ({
          ...state.pdfPages[oldNum - 1],
          pageNumber: idx + 1,
        }))
      : state.pdfPages;

  return {
    pdfPages: nextPdfPages,
    pageImages: remapPageIndexedItems(state.pageImages, remapPage),
    pageOverlays: remapPageOverlaysList(state.pageOverlays, remapPage),
    strokes: remapPageIndexedItems(state.strokes, remapPage),
    textBoxes: remapPageIndexedItems(state.textBoxes, remapPage),
    audioNotes: remapPageIndexedItems(state.audioNotes, remapPage),
    pdfStamps: remapPageIndexedItems(state.pdfStamps, remapPage),
    pdfRedactions: remapPageIndexedItems(state.pdfRedactions, remapPage),
    pdfComments: remapPageIndexedItems(state.pdfComments, remapPage),
    pageRotations: remapNumericRecord(state.pageRotations, mapExisting),
    pageTemplates: remapNumericRecord(state.pageTemplates, mapExisting),
    pdfPageMargins: remapPdfPageMargins(state.pdfPageMargins, mapExisting),
    pdfHighlights: remapPdfHighlights(state.pdfHighlights, remapPage),
    bookmarkedPages: Array.from(
      new Set(state.bookmarkedPages.map((p) => oldToNewMap.get(p) ?? p))
    ).sort((a, b) => a - b),
    pdfOutline: state.pdfOutline
      ? state.pdfOutline.map((o) => ({ ...o, pageNumber: remapPage(o.pageNumber) }))
      : undefined,
    totalPages: total,
  };
}

/**
 * 2. PDF 빈 쪽 삽입: afterPage 뒤에 새 빈 쪽을 넣고,
 * 뒤에 있던 기존 쪽들의 사진·회전·여백·하이라이트·필기·주석·속지·북마크 인덱스를 모두 +1씩 뒤로 밀어 새 빈 쪽에 기존 데이터가 섞이지 않도록 합니다.
 */
export function insertBlankPdfPageState<S extends FreeHandStroke>(
  state: PdfOrganizeDocumentState<S>,
  afterPage: number,
  docTitle: string,
  template?: PaperTemplate
): { nextState: PdfOrganizeDocumentState<S>; insertedPageNumber: number } {
  const total = Math.max(state.totalPages, state.pdfPages.length);
  const insertIdx = Math.max(0, Math.min(total, afterPage));
  const newPageNum = insertIdx + 1;

  const shiftPage = (p?: number) => {
    const cur = p || 1;
    return cur > insertIdx ? cur + 1 : cur;
  };

  const cleanDocTitle = (docTitle || 'PDF 문서').replace(/\.pdf$/i, '');
  const blankPage: PdfPageData = {
    id: makeUid(`pdfp_${newPageNum}`),
    pageNumber: newPageNum,
    title: `${cleanDocTitle} — 추가 페이지`,
    subtitle: `빈 페이지 (P.${afterPage} 뒤에 삽입됨)`,
    content: '',
    sourcePdfName: docTitle,
  };

  const nextPdfPages =
    state.pdfPages.length > 0
      ? [...state.pdfPages.slice(0, insertIdx), blankPage, ...state.pdfPages.slice(insertIdx)].map(
          (p, idx) => ({ ...p, pageNumber: idx + 1 })
        )
      : [];

  const nextTemplates = remapNumericRecord(state.pageTemplates, shiftPage);
  if (template) {
    nextTemplates[newPageNum] = template;
  }

  const nextState: PdfOrganizeDocumentState<S> = {
    pdfPages: nextPdfPages,
    pageImages: remapPageIndexedItems(state.pageImages, shiftPage),
    pageOverlays: remapPageOverlaysList(state.pageOverlays, shiftPage),
    strokes: remapPageIndexedItems(state.strokes, shiftPage),
    textBoxes: remapPageIndexedItems(state.textBoxes, shiftPage),
    audioNotes: remapPageIndexedItems(state.audioNotes, shiftPage),
    pdfStamps: remapPageIndexedItems(state.pdfStamps, shiftPage),
    pdfRedactions: remapPageIndexedItems(state.pdfRedactions, shiftPage),
    pdfComments: remapPageIndexedItems(state.pdfComments, shiftPage),
    pageRotations: remapNumericRecord(state.pageRotations, shiftPage),
    pageTemplates: nextTemplates,
    pdfPageMargins: remapPdfPageMargins(state.pdfPageMargins, shiftPage),
    pdfHighlights: remapPdfHighlights(state.pdfHighlights, shiftPage),
    bookmarkedPages: state.bookmarkedPages.map((p) => shiftPage(p)).sort((a, b) => a - b),
    pdfOutline: state.pdfOutline
      ? state.pdfOutline.map((o) => ({ ...o, pageNumber: shiftPage(o.pageNumber) }))
      : undefined,
    totalPages: total + 1,
  };

  return { nextState, insertedPageNumber: newPageNum };
}

/**
 * 3. PDF 쪽 복제 (pdfcraft-main #2997 `page_duplicate` with `at` 지원):
 * 원본 쪽(pNum)의 페이지 데이터뿐만 아니라 첨부 사진(pageImages), 회전(pageRotations),
 * 여백(pdfPageMargins), 하이라이트(pdfHighlights), 오버레이, 필기, 텍스트 상자, 녹음, 스탬프, 먹칠, 댓글, 속지를 모두 복제본에 포함합니다.
 */
export function duplicatePdfPageState<S extends FreeHandStroke>(
  state: PdfOrganizeDocumentState<S>,
  pNum: number,
  docTitle: string,
  isPdfMode = true,
  insertAtPage?: number
): { nextState: PdfOrganizeDocumentState<S>; duplicatedPageNumber: number } {
  const total = Math.max(state.totalPages, state.pdfPages.length);
  const targetPageNum =
    typeof insertAtPage === 'number'
      ? Math.max(1, Math.min(total + 1, Math.round(insertAtPage)))
      : total + 1;
  const insertIdx = targetPageNum - 1;

  const shiftExisting = (p?: number) => {
    const cur = p || 1;
    return cur >= targetPageNum ? cur + 1 : cur;
  };

  let nextPdfPages = state.pdfPages;
  if (isPdfMode) {
    const src = state.pdfPages[pNum - 1] || {
      id: makeUid('pdfp_src'),
      pageNumber: pNum,
      title: `${docTitle} — Page ${pNum}`,
      subtitle: '',
      content: '',
    };
    const copyPage: PdfPageData = {
      ...src,
      id: makeUid(`pdfp_${targetPageNum}`),
      pageNumber: targetPageNum,
      title: src.title.endsWith('(사본)') ? src.title : `${src.title} (사본)`,
      textItems: src.textItems ? src.textItems.map((sp) => ({ ...sp })) : undefined,
    };
    nextPdfPages = [
      ...state.pdfPages.slice(0, insertIdx),
      copyPage,
      ...state.pdfPages.slice(insertIdx),
    ].map((p, idx) => ({ ...p, pageNumber: idx + 1 }));
  }

  const shiftedImages = remapPageIndexedItems(state.pageImages, shiftExisting);
  const copiedImages: NoteImage[] = state.pageImages
    .filter((img) => (img.pageIndex || 1) === pNum)
    .map((img) => ({ ...img, id: makeUid('img_dup'), pageIndex: targetPageNum }));

  const shiftedOverlays = remapPageOverlaysList(state.pageOverlays, shiftExisting);
  const copiedOverlays: PageOverlayItem[] = (state.pageOverlays || [])
    .filter((ov) => getOverlayPage(ov) === pNum)
    .map((ov) => ({
      ...ov,
      id: makeUid('ov_dup'),
      pageIndex: targetPageNum,
      ...(ov.page !== undefined ? { page: targetPageNum } : {}),
    }));

  const shiftedStrokes: S[] = remapPageIndexedItems(state.strokes, shiftExisting);
  const copiedStrokes: S[] = state.strokes
    .filter((s) => (s.pageIndex || 1) === pNum)
    .map((s) => ({
      ...s,
      id: makeUid('strk_dup'),
      pageIndex: targetPageNum,
      points: (s.points || []).map((pt) => ({ ...pt })),
    }));

  const shiftedBoxes = remapPageIndexedItems(state.textBoxes, shiftExisting);
  const copiedBoxes: FreeTextBox[] = state.textBoxes
    .filter((tb) => (tb.pageIndex || 1) === pNum)
    .map((tb) => ({ ...tb, id: makeUid('tb_dup'), pageIndex: targetPageNum }));

  const shiftedAudios = remapPageIndexedItems(state.audioNotes, shiftExisting);
  const copiedAudios: AudioNote[] = state.audioNotes
    .filter((a) => (a.pageIndex || 1) === pNum)
    .map((a) => ({ ...a, id: makeUid('aud_dup'), pageIndex: targetPageNum }));

  const shiftedStamps = remapPageIndexedItems(state.pdfStamps, shiftExisting);
  const copiedStamps: PdfStampItem[] = state.pdfStamps
    .filter((st) => st.pageIndex === pNum)
    .map((st) => ({ ...st, id: makeUid('stmp_dup'), pageIndex: targetPageNum }));

  const shiftedRedactions = remapPageIndexedItems(state.pdfRedactions, shiftExisting);
  const copiedRedactions: PdfRedactionRect[] = state.pdfRedactions
    .filter((rd) => rd.pageIndex === pNum)
    .map((rd) => ({ ...rd, id: makeUid('rdct_dup'), pageIndex: targetPageNum }));

  const shiftedComments = remapPageIndexedItems(state.pdfComments, shiftExisting);
  const copiedComments: PdfCommentThread[] = state.pdfComments
    .filter((cm) => cm.pageIndex === pNum)
    .map((cm) => ({
      ...cm,
      id: makeUid('cmnt_dup'),
      pageIndex: targetPageNum,
      messages: (cm.messages || []).map((m) => ({ ...m, id: makeUid('cmsg_dup') })),
    }));

  const shiftedHighlights = remapPdfHighlights(state.pdfHighlights, shiftExisting);
  const copiedHighlights: PdfTextHighlightRect[] = (state.pdfHighlights || [])
    .filter((hl) => hl.pageIndex === pNum)
    .map((hl) => ({ ...hl, id: makeUid('hl_dup'), pageIndex: targetPageNum }));

  const nextRotations = remapNumericRecord(state.pageRotations, shiftExisting);
  if (state.pageRotations[pNum] !== undefined) {
    nextRotations[targetPageNum] = state.pageRotations[pNum];
  }

  const nextTemplates = remapNumericRecord(state.pageTemplates, shiftExisting);
  if (state.pageTemplates[pNum] !== undefined) {
    nextTemplates[targetPageNum] = state.pageTemplates[pNum];
  }

  const nextMargins = remapPdfPageMargins(state.pdfPageMargins, shiftExisting);
  if (nextMargins && state.pdfPageMargins?.[pNum]) {
    nextMargins[targetPageNum] = { ...state.pdfPageMargins[pNum] };
  }

  const nextBookmarks = state.bookmarkedPages
    .map((p) => shiftExisting(p))
    .sort((a, b) => a - b);

  const nextOutline = state.pdfOutline
    ? state.pdfOutline.map((o) => ({
        ...o,
        pageNumber: shiftExisting(o.pageNumber),
      }))
    : undefined;

  return {
    nextState: {
      pdfPages: nextPdfPages,
      pageImages: [...shiftedImages, ...copiedImages],
      pageOverlays: shiftedOverlays ? [...shiftedOverlays, ...copiedOverlays] : undefined,
      strokes: [...shiftedStrokes, ...copiedStrokes],
      textBoxes: [...shiftedBoxes, ...copiedBoxes],
      audioNotes: [...shiftedAudios, ...copiedAudios],
      pdfStamps: [...shiftedStamps, ...copiedStamps],
      pdfRedactions: [...shiftedRedactions, ...copiedRedactions],
      pdfComments: [...shiftedComments, ...copiedComments],
      pageRotations: nextRotations,
      pageTemplates: nextTemplates,
      pdfPageMargins: nextMargins,
      pdfHighlights:
        shiftedHighlights || copiedHighlights.length > 0
          ? [...(shiftedHighlights || []), ...copiedHighlights]
          : undefined,
      bookmarkedPages: nextBookmarks,
      pdfOutline: nextOutline,
      totalPages: total + 1,
    },
    duplicatedPageNumber: targetPageNum,
  };
}

/**
 * pdfcraft-main #1919 기반:
 * 다중 페이지 회전 시 동일한 페이지 번호가 여러 번 주어져도 이전 회전을 덮어쓰지 않고 누적하며,
 * 음수 각도나 큰 각도(-90, 450 등)도 0/90/180/270으로 안전하게 정규화합니다.
 */
export function rotatePdfPagesState<S extends FreeHandStroke>(
  state: PdfOrganizeDocumentState<S>,
  pageNumbers: number[],
  degreesDelta = 90
): PdfOrganizeDocumentState<S> {
  if (!Array.isArray(pageNumbers) || pageNumbers.length === 0) return state;
  if (degreesDelta % 90 !== 0) return state;
  const total = Math.max(state.totalPages, state.pdfPages.length);
  const delta = ((degreesDelta % 360) + 360) % 360;
  const nextRotations: Record<number, number> = { ...state.pageRotations };

  for (const pNum of pageNumbers) {
    if (typeof pNum !== 'number' || pNum < 1 || pNum > total) continue;
    const current = nextRotations[pNum] || 0;
    const updated = (((current % 360) + 360) + delta) % 360;
    nextRotations[pNum] = updated;
  }

  return {
    ...state,
    pageRotations: nextRotations,
  };
}

/**
 * 4. PDF 새 문서로 추출 / 분할: 선택한 쪽들의 사진(pageImages), 회전(pageRotations),
 * 여백(pdfPageMargins), 하이라이트(pdfHighlights), 필기, 텍스트 상자, 녹음, 스탬프, 먹칠, 댓글, 속지, 북마크를 모두 새 문서로 추출하고,
 * 원본에서 제거(removeOriginalPages=true)하는 경우 남은 쪽들의 모든 첨부물 인덱스를 재정렬합니다.
 */
export function splitPdfPagesState<S extends FreeHandStroke>(
  state: PdfOrganizeDocumentState<S>,
  selectedPageNums: number[],
  removeOriginalPages: boolean
): {
  extractedState: PdfOrganizeDocumentState<S>;
  remainingState: PdfOrganizeDocumentState<S> | null;
} {
  const sorted = Array.from(new Set(selectedPageNums))
    .filter((n) => n >= 1 && n <= Math.max(state.totalPages, state.pdfPages.length))
    .sort((a, b) => a - b);

  const pageMap = new Map<number, number>();
  sorted.forEach((oldPageNum, idx) => {
    pageMap.set(oldPageNum, idx + 1);
  });

  const isActualMove = removeOriginalPages && sorted.length < state.pdfPages.length;
  const mapExtracted = (oldP: number) => pageMap.get(oldP);

  const extractedPages: PdfPageData[] = sorted
    .map((pNum, idx) => {
      const src = state.pdfPages[pNum - 1];
      if (!src) return null;
      return {
        ...src,
        // 원본에서 쪽을 잘라내어 옮기는 경우 페이지 ID를 유지하고, 사본 추출인 경우 새 ID를 부여해 원본 링크와 충돌 방지
        id: isActualMove ? src.id : makeUid(`pdfp_split_${idx + 1}`),
        pageNumber: idx + 1,
        textItems: src.textItems ? src.textItems.map((sp) => ({ ...sp })) : undefined,
      };
    })
    .filter(Boolean) as PdfPageData[];

  const extractedBookmarks = sorted
    .filter((oldP) => state.bookmarkedPages.includes(oldP))
    .map((oldP) => pageMap.get(oldP)!)
    .filter(Boolean);

  const extractedState: PdfOrganizeDocumentState<S> = {
    pdfPages: extractedPages,
    pageImages: remapPageIndexedItems(state.pageImages, mapExtracted, (img, pageIndex) => ({
      ...img,
      id: makeUid('img_sp'),
      pageIndex,
    })),
    pageOverlays: remapPageOverlaysList(state.pageOverlays, mapExtracted, 'ov_sp'),
    strokes: remapPageIndexedItems(state.strokes, mapExtracted, (s, pageIndex) => ({
      ...s,
      id: makeUid('strk_sp'),
      pageIndex,
      points: (s.points || []).map((pt) => ({ ...pt })),
    })),
    textBoxes: remapPageIndexedItems(state.textBoxes, mapExtracted, (tb, pageIndex) => ({
      ...tb,
      id: makeUid('tb_sp'),
      pageIndex,
    })),
    audioNotes: remapPageIndexedItems(state.audioNotes, mapExtracted, (a, pageIndex) => ({
      ...a,
      id: makeUid('aud_sp'),
      pageIndex,
    })),
    pdfStamps: remapPageIndexedItems(state.pdfStamps, mapExtracted, (st, pageIndex) => ({
      ...st,
      id: makeUid('stmp_sp'),
      pageIndex,
    })),
    pdfRedactions: remapPageIndexedItems(state.pdfRedactions, mapExtracted, (rd, pageIndex) => ({
      ...rd,
      id: makeUid('rdct_sp'),
      pageIndex,
    })),
    pdfComments: remapPageIndexedItems(state.pdfComments, mapExtracted, (cm, pageIndex) => ({
      ...cm,
      id: makeUid('cmnt_sp'),
      pageIndex,
      messages: (cm.messages || []).map((m) => ({ ...m, id: makeUid('cmsg_sp') })),
    })),
    pageRotations: remapNumericRecord(state.pageRotations, mapExtracted),
    pageTemplates: remapNumericRecord(state.pageTemplates, mapExtracted),
    pdfPageMargins: remapPdfPageMargins(state.pdfPageMargins, mapExtracted),
    pdfHighlights: remapPdfHighlights(state.pdfHighlights, mapExtracted, 'hl_sp'),
    bookmarkedPages: extractedBookmarks.length > 0 ? extractedBookmarks : [1],
    pdfOutline: state.pdfOutline
      ? state.pdfOutline
          .filter((o) => pageMap.has(o.pageNumber))
          .map((o) => ({ ...o, id: makeUid('toc_sp'), pageNumber: pageMap.get(o.pageNumber) || 1 }))
      : undefined,
    totalPages: extractedPages.length,
  };

  if (!isActualMove) {
    return { extractedState, remainingState: null };
  }

  const removedSet = new Set(sorted);
  const remainingMap = new Map<number, number>();
  const remainingPages: PdfPageData[] = [];
  let nextIdx = 1;
  state.pdfPages.forEach((p, idx) => {
    const oldNum = idx + 1;
    if (!removedSet.has(oldNum)) {
      remainingMap.set(oldNum, nextIdx);
      remainingPages.push({ ...p, pageNumber: nextIdx });
      nextIdx++;
    }
  });
  const mapRemaining = (oldP: number) => remainingMap.get(oldP);

  const remainingState: PdfOrganizeDocumentState<S> = {
    pdfPages: remainingPages,
    pageImages: remapPageIndexedItems(state.pageImages, mapRemaining),
    pageOverlays: remapPageOverlaysList(state.pageOverlays, mapRemaining),
    strokes: remapPageIndexedItems(state.strokes, mapRemaining),
    textBoxes: remapPageIndexedItems(state.textBoxes, mapRemaining),
    audioNotes: remapPageIndexedItems(state.audioNotes, mapRemaining),
    pdfStamps: remapPageIndexedItems(state.pdfStamps, mapRemaining),
    pdfRedactions: remapPageIndexedItems(state.pdfRedactions, mapRemaining),
    pdfComments: remapPageIndexedItems(state.pdfComments, mapRemaining),
    pageRotations: remapNumericRecord(state.pageRotations, mapRemaining),
    pageTemplates: remapNumericRecord(state.pageTemplates, mapRemaining),
    pdfPageMargins: remapPdfPageMargins(state.pdfPageMargins, mapRemaining),
    pdfHighlights: remapPdfHighlights(state.pdfHighlights, mapRemaining),
    bookmarkedPages: state.bookmarkedPages
      .filter((p) => remainingMap.has(p))
      .map((p) => remainingMap.get(p)!)
      .sort((a, b) => a - b),
    pdfOutline: state.pdfOutline
      ? state.pdfOutline
          .filter((o) => remainingMap.has(o.pageNumber))
          .map((o) => ({ ...o, pageNumber: remainingMap.get(o.pageNumber) || 1 }))
      : undefined,
    totalPages: remainingPages.length,
  };

  return { extractedState, remainingState };
}

/**
 * 5. PDF 병합 / 페이지 복사 붙여넣기: 기존 쪽들의 사진·회전·여백·하이라이트·주석을 삽입 개수만큼 밀고,
 * 원본 노트(sourceNote)의 사진·회전·여백·하이라이트·필기·주석도 함께 복사합니다.
 */
export function mergePdfPagesState<S extends FreeHandStroke>(
  state: PdfOrganizeDocumentState<S>,
  incomingPages: PdfPageData[],
  sourceNote: Note | null,
  position: 'append' | 'prepend' | 'after_current',
  currentPage: number,
  customInsertIndex?: number,
  selectedSourcePageNums?: number[],
  incomingOutline?: PdfOutlineItem[]
): { nextState: PdfOrganizeDocumentState<S>; insertIndex: number } {
  if (!incomingPages || incomingPages.length === 0) {
    return { nextState: state, insertIndex: state.pdfPages.length };
  }
  const count = incomingPages.length;
  const insertIndex =
    typeof customInsertIndex === 'number'
      ? Math.max(0, Math.min(state.pdfPages.length, customInsertIndex))
      : position === 'prepend'
      ? 0
      : position === 'after_current'
      ? Math.min(state.pdfPages.length, currentPage)
      : state.pdfPages.length;

  const clonedIncoming = incomingPages.map((p, idx) => ({
    ...p,
    id: makeUid(`pdfp_ins_${idx + 1}`),
    sourcePdfName: p.sourcePdfName || sourceNote?.title || sourceNote?.pdfName || '외부 PDF',
  }));

  const nextPages = [
    ...state.pdfPages.slice(0, insertIndex),
    ...clonedIncoming,
    ...state.pdfPages.slice(insertIndex),
  ].map((p, idx) => ({ ...p, pageNumber: idx + 1 }));

  const shiftExisting = (pIdx?: number) => {
    const p = pIdx || 1;
    return p > insertIndex ? p + count : p;
  };

  let mergedImages = remapPageIndexedItems(state.pageImages, shiftExisting);
  const mergedOverlays = remapPageOverlaysList(state.pageOverlays, shiftExisting);
  let mergedStrokes: S[] = remapPageIndexedItems(state.strokes, shiftExisting);
  let mergedTextBoxes = remapPageIndexedItems(state.textBoxes, shiftExisting);
  let mergedAudios = remapPageIndexedItems(state.audioNotes, shiftExisting);
  let mergedStamps = remapPageIndexedItems(state.pdfStamps, shiftExisting);
  let mergedRedactions = remapPageIndexedItems(state.pdfRedactions, shiftExisting);
  let mergedComments = remapPageIndexedItems(state.pdfComments, shiftExisting);
  let mergedHighlights = remapPdfHighlights(state.pdfHighlights, shiftExisting);
  const mergedRotations = remapNumericRecord(state.pageRotations, shiftExisting);
  const mergedTemplates = remapNumericRecord(state.pageTemplates, shiftExisting);
  let mergedMargins = remapPdfPageMargins(state.pdfPageMargins, shiftExisting);
  const mergedBookmarks = state.bookmarkedPages.map((p) => shiftExisting(p)).sort((a, b) => a - b);

  if (sourceNote) {
    const srcPageToNewPage = new Map<number, number>();
    if (selectedSourcePageNums && selectedSourcePageNums.length === count) {
      selectedSourcePageNums.forEach((origPageNum, idx) => {
        srcPageToNewPage.set(origPageNum, insertIndex + idx + 1);
      });
    } else {
      for (let i = 1; i <= count; i++) {
        srcPageToNewPage.set(i, insertIndex + i);
      }
    }
    const mapSrcPage = (oldP?: number) => srcPageToNewPage.get(oldP || 1);

    if (sourceNote.images && sourceNote.images.length > 0) {
      mergedImages = [
        ...mergedImages,
        ...remapPageIndexedItems(sourceNote.images, mapSrcPage, (img, pageIndex) => ({
          ...img,
          id: makeUid('img_m'),
          pageIndex,
        })),
      ];
    }
    if (sourceNote.strokes && sourceNote.strokes.length > 0) {
      mergedStrokes = [
        ...mergedStrokes,
        ...remapPageIndexedItems(
          sourceNote.strokes as S[],
          mapSrcPage,
          (s, pageIndex) =>
            ({
              ...s,
              id: makeUid('strk_m'),
              pageIndex,
              points: (s.points || []).map((pt) => ({ ...pt })),
            }) as S
        ),
      ];
    }
    if (sourceNote.textBoxes && sourceNote.textBoxes.length > 0) {
      mergedTextBoxes = [
        ...mergedTextBoxes,
        ...remapPageIndexedItems(sourceNote.textBoxes, mapSrcPage, (tb, pageIndex) => ({
          ...tb,
          id: makeUid('tb_m'),
          pageIndex,
        })),
      ];
    }
    if (sourceNote.audioNotes && sourceNote.audioNotes.length > 0) {
      mergedAudios = [
        ...mergedAudios,
        ...remapPageIndexedItems(sourceNote.audioNotes, mapSrcPage, (a, pageIndex) => ({
          ...a,
          id: makeUid('aud_m'),
          pageIndex,
        })),
      ];
    }
    if (sourceNote.pdfStamps && sourceNote.pdfStamps.length > 0) {
      mergedStamps = [
        ...mergedStamps,
        ...remapPageIndexedItems(sourceNote.pdfStamps, mapSrcPage, (st, pageIndex) => ({
          ...st,
          id: makeUid('stmp_m'),
          pageIndex,
        })),
      ];
    }
    if (sourceNote.pdfRedactions && sourceNote.pdfRedactions.length > 0) {
      mergedRedactions = [
        ...mergedRedactions,
        ...remapPageIndexedItems(sourceNote.pdfRedactions, mapSrcPage, (rd, pageIndex) => ({
          ...rd,
          id: makeUid('rdct_m'),
          pageIndex,
        })),
      ];
    }
    if (sourceNote.pdfComments && sourceNote.pdfComments.length > 0) {
      mergedComments = [
        ...mergedComments,
        ...remapPageIndexedItems(sourceNote.pdfComments, mapSrcPage, (cm, pageIndex) => ({
          ...cm,
          id: makeUid('cmnt_m'),
          pageIndex,
          messages: (cm.messages || []).map((m) => ({ ...m, id: makeUid('cmsg_m') })),
        })),
      ];
    }
    if (sourceNote.pdfHighlights && sourceNote.pdfHighlights.length > 0) {
      const incomingHighlights = remapPdfHighlights(
        sourceNote.pdfHighlights,
        (oldP) => srcPageToNewPage.get(oldP),
        'hl_m'
      );
      if (incomingHighlights && incomingHighlights.length > 0) {
        mergedHighlights = [...(mergedHighlights || []), ...incomingHighlights];
      }
    }
    if (sourceNote.pageRotations) {
      for (const [origPage, newPage] of srcPageToNewPage.entries()) {
        if (sourceNote.pageRotations[origPage] !== undefined) {
          mergedRotations[newPage] = sourceNote.pageRotations[origPage];
        }
      }
    }
    if (sourceNote.pageTemplates) {
      for (const [origPage, newPage] of srcPageToNewPage.entries()) {
        if (sourceNote.pageTemplates[origPage] !== undefined) {
          mergedTemplates[newPage] = sourceNote.pageTemplates[origPage];
        }
      }
    }
    if (sourceNote.pdfPageMargins) {
      const srcDefault = sourceNote.pdfPageMargins[0];
      const nextMargins = mergedMargins ? { ...mergedMargins } : {};
      for (const [origPage, newPage] of srcPageToNewPage.entries()) {
        const marginCfg = sourceNote.pdfPageMargins[origPage] || srcDefault;
        if (marginCfg && (marginCfg.rightExtraPx > 0 || marginCfg.bottomExtraPx > 0)) {
          nextMargins[newPage] = { ...marginCfg };
        }
      }
      if (Object.keys(nextMargins).length > 0) {
        mergedMargins = nextMargins;
      }
    }
    if (Array.isArray(sourceNote.bookmarkedPages) && sourceNote.bookmarkedPages.length > 0) {
      for (const origBmPage of sourceNote.bookmarkedPages) {
        const mappedPage = srcPageToNewPage.get(origBmPage);
        if (mappedPage && !mergedBookmarks.includes(mappedPage)) {
          mergedBookmarks.push(mappedPage);
        }
      }
      mergedBookmarks.sort((a, b) => a - b);
    }
  }

  // pdfcraft-main/crates/organize/src/import.rs 방식:
  // PDF 병합 시 기존 목차(pdfOutline)의 뒤쪽 페이지 번호를 시프트하고,
  // 병합된 파일의 상위 북마크 및 하위 목차 항목을 계층(level + 1)으로 자동 보존·삽입합니다.
  const shiftedOutline: PdfOutlineItem[] = (state.pdfOutline || []).map((o) => ({
    ...o,
    pageNumber: shiftExisting(o.pageNumber),
  }));
  const incomingDocTitle = (
    sourceNote?.title ||
    sourceNote?.pdfName ||
    incomingPages[0]?.sourcePdfName ||
    incomingPages[0]?.title ||
    '병합된 PDF'
  ).replace(/\.pdf$/i, '');

  const sourceOutline =
    Array.isArray(incomingOutline) && incomingOutline.length > 0
      ? incomingOutline
      : sourceNote && Array.isArray(sourceNote.pdfOutline)
      ? sourceNote.pdfOutline
      : [];
  const hasBatchRoots =
    Array.isArray(incomingOutline) &&
    incomingOutline.some((o) => typeof o.id === 'string' && o.id.startsWith('batch_file_root_'));

  const insertedOutlineEntries: PdfOutlineItem[] = hasBatchRoots
    ? []
    : [
        {
          id: makeUid('outl_doc'),
          title: `📑 ${incomingDocTitle}`,
          pageNumber: insertIndex + 1,
          level: 0,
        },
      ];

  if (sourceOutline.length > 0) {
    const srcPageToNewPage = new Map<number, number>();
    if (selectedSourcePageNums && selectedSourcePageNums.length === count) {
      selectedSourcePageNums.forEach((origPageNum, idx) => {
        srcPageToNewPage.set(origPageNum, insertIndex + idx + 1);
      });
    } else {
      for (let i = 1; i <= count; i++) {
        srcPageToNewPage.set(i, insertIndex + i);
      }
    }
    for (const srcItem of sourceOutline) {
      const mappedP = srcPageToNewPage.get(srcItem.pageNumber);
      if (mappedP) {
        insertedOutlineEntries.push({
          ...srcItem,
          id: makeUid('outl_sub'),
          pageNumber: mappedP,
          level: hasBatchRoots
            ? Math.min(4, Math.max(0, srcItem.level || 0))
            : Math.min(4, (srcItem.level || 0) + 1),
        });
      }
    }
  }

  const mergedOutline = [...shiftedOutline, ...insertedOutlineEntries].sort(
    (a, b) => a.pageNumber - b.pageNumber
  );

  return {
    nextState: {
      pdfPages: nextPages,
      pageImages: mergedImages,
      pageOverlays: mergedOverlays,
      strokes: mergedStrokes,
      textBoxes: mergedTextBoxes,
      audioNotes: mergedAudios,
      pdfStamps: mergedStamps,
      pdfRedactions: mergedRedactions,
      pdfComments: mergedComments,
      pageRotations: mergedRotations,
      pageTemplates: mergedTemplates,
      pdfPageMargins: mergedMargins,
      pdfHighlights: mergedHighlights,
      bookmarkedPages: mergedBookmarks,
      pdfOutline: mergedOutline,
      totalPages: nextPages.length,
    },
    insertIndex,
  };
}

/**
 * 6. PDF 페이지 삭제: 선택된 페이지들을 제거하고 남은 페이지들의 사진·회전·여백·하이라이트·필기·주석·목차를 재정렬합니다.
 */
export function deletePdfPagesState<S extends FreeHandStroke>(
  state: PdfOrganizeDocumentState<S>,
  pagesToDelete: number[]
): { nextState: PdfOrganizeDocumentState<S>; pageMap: Map<number, number> } | null {
  const total = Math.max(state.totalPages, state.pdfPages.length);
  const removed = new Set(pagesToDelete.filter((p) => p >= 1 && p <= total));
  if (removed.size === 0 || removed.size >= total) {
    return null;
  }

  const pageMap = new Map<number, number>();
  for (let page = 1; page <= total; page++) {
    if (!removed.has(page)) {
      pageMap.set(page, pageMap.size + 1);
    }
  }
  const mapPage = (oldPage: number) => pageMap.get(oldPage);

  return {
    pageMap,
    nextState: {
      pdfPages: state.pdfPages.flatMap((page, index) => {
        const pageNumber = pageMap.get(index + 1);
        return pageNumber ? [{ ...page, pageNumber }] : [];
      }),
      pageImages: remapPageIndexedItems(state.pageImages, mapPage),
      pageOverlays: remapPageOverlaysList(state.pageOverlays, mapPage),
      strokes: remapPageIndexedItems(state.strokes, mapPage),
      textBoxes: remapPageIndexedItems(state.textBoxes, mapPage),
      audioNotes: remapPageIndexedItems(state.audioNotes, mapPage),
      pdfStamps: remapPageIndexedItems(state.pdfStamps, mapPage),
      pdfRedactions: remapPageIndexedItems(state.pdfRedactions, mapPage),
      pdfComments: remapPageIndexedItems(state.pdfComments, mapPage),
      pageRotations: remapNumericRecord(state.pageRotations, mapPage),
      pageTemplates: remapNumericRecord(state.pageTemplates, mapPage),
      pdfPageMargins: remapPdfPageMargins(state.pdfPageMargins, mapPage),
      pdfHighlights: remapPdfHighlights(state.pdfHighlights, mapPage),
      bookmarkedPages: state.bookmarkedPages.flatMap((page) => pageMap.get(page) ?? []),
      pdfOutline: state.pdfOutline
        ? state.pdfOutline
            .filter((o) => pageMap.has(o.pageNumber))
            .map((o) => ({ ...o, pageNumber: pageMap.get(o.pageNumber) || 1 }))
        : undefined,
      totalPages: pageMap.size,
    },
  };
}

// ============================================================================
// pdfcraft-main/crates/organize/src/labels.rs 기반 (ISO 32000-2 §12.4.2):
// 페이지 라벨 범위 (i, ii, iii, 1, 2, A-1…) 포맷팅 및 구간 리넘버링 엔진
// ============================================================================

export type PdfPageLabelStyle =
  | 'decimal'
  | 'upper-roman'
  | 'lower-roman'
  | 'upper-alpha'
  | 'lower-alpha'
  | 'none';

export interface PdfPageLabelRange {
  /** 1-based 시작 페이지 번호 */
  startPage: number;
  style: PdfPageLabelStyle;
  prefix?: string;
  /** 시작 번호 (기본 1) */
  firstNumber?: number;
}

function toRomanNumeral(num: number): string {
  if (num <= 0 || num > 3999) return String(num);
  const table: Array<[number, string]> = [
    [1000, 'm'],
    [900, 'cm'],
    [500, 'd'],
    [400, 'cd'],
    [100, 'c'],
    [90, 'xc'],
    [50, 'l'],
    [40, 'xl'],
    [10, 'x'],
    [9, 'ix'],
    [5, 'v'],
    [4, 'iv'],
    [1, 'i'],
  ];
  let rem = Math.floor(num);
  let out = '';
  for (const [val, sym] of table) {
    while (rem >= val) {
      out += sym;
      rem -= val;
    }
  }
  return out;
}

function toAlphaLabel(num: number): string {
  if (num <= 0) return '';
  const n = Math.floor(num) - 1;
  const letterIdx = n % 26;
  const repeatCount = Math.floor(n / 26) + 1;
  if (repeatCount > 64) return String(num);
  return String.fromCharCode(97 + letterIdx).repeat(repeatCount);
}

export function formatPageNumberByStyle(n: number, style: PdfPageLabelStyle): string {
  const safeN = Math.max(1, Math.floor(n));
  switch (style) {
    case 'decimal':
      return String(safeN);
    case 'lower-roman':
      return toRomanNumeral(safeN);
    case 'upper-roman':
      return toRomanNumeral(safeN).toUpperCase();
    case 'lower-alpha':
      return toAlphaLabel(safeN);
    case 'upper-alpha':
      return toAlphaLabel(safeN).toUpperCase();
    case 'none':
      return '';
  }
}

/**
 * 특정 물리 페이지(1-based pageNumber)의 논리 페이지 라벨(예: 'i', 'ii', '1', 'A-1')을 반환합니다.
 */
export function formatPdfPageLabel(
  pageNumber: number,
  ranges?: PdfPageLabelRange[]
): string {
  const safePage = Math.max(1, Math.floor(pageNumber));
  if (!Array.isArray(ranges) || ranges.length === 0) {
    return String(safePage);
  }
  const sorted = [...ranges]
    .filter((r) => r && typeof r.startPage === 'number' && r.startPage >= 1)
    .sort((a, b) => a.startPage - b.startPage);
  if (sorted.length === 0) return String(safePage);

  let activeRange: PdfPageLabelRange = {
    startPage: 1,
    style: 'decimal',
    prefix: '',
    firstNumber: 1,
  };
  for (const r of sorted) {
    if (r.startPage <= safePage) {
      activeRange = r;
    } else {
      break;
    }
  }

  const first = Math.max(1, activeRange.firstNumber || 1);
  const offset = safePage - activeRange.startPage;
  const numPart = formatPageNumberByStyle(first + offset, activeRange.style);
  return `${activeRange.prefix || ''}${numPart}` || String(safePage);
}

/**
 * pdfcraft-main/crates/organize/src/labels.rs `number_pages`:
 * [fromPage..toPage] 구간의 페이지 라벨 형식을 변경하되,
 * toPage 이후 페이지들이 기존에 표시하던 라벨은 바뀌지 않도록 보존하고 연속되는 동일 범위는 자동 병합합니다.
 */
export function renumberPdfPageLabels(
  existingRanges: PdfPageLabelRange[] | undefined,
  totalPages: number,
  fromPage: number,
  toPage: number,
  style: PdfPageLabelStyle,
  prefix = '',
  firstNumber = 1
): PdfPageLabelRange[] {
  const safeTotal = Math.max(1, totalPages);
  const start = Math.max(1, Math.min(safeTotal, Math.floor(fromPage)));
  const end = Math.max(start, Math.min(safeTotal, Math.floor(toPage)));
  const safeFirst = Math.max(1, Math.floor(firstNumber));

  // 변경 전 각 페이지가 사용하던 유효 범위 스냅샷
  const getEffectiveAt = (p: number): PdfPageLabelRange => {
    const sorted = [...(existingRanges || [])]
      .filter((r) => r && r.startPage >= 1)
      .sort((a, b) => a.startPage - b.startPage);
    let active: PdfPageLabelRange = {
      startPage: 1,
      style: 'decimal',
      prefix: '',
      firstNumber: 1,
    };
    for (const r of sorted) {
      if (r.startPage <= p) active = r;
      else break;
    }
    const offset = p - active.startPage;
    return {
      startPage: p,
      style: active.style,
      prefix: active.prefix || '',
      firstNumber:
        active.style === 'none' ? 1 : Math.max(1, (active.firstNumber || 1) + offset),
    };
  };

  const preservedAfterEnd = end < safeTotal ? getEffectiveAt(end + 1) : null;

  const kept = (existingRanges || []).filter(
    (r) => r && (r.startPage < start || r.startPage > end)
  );
  if (start > 1 && !kept.some((r) => r.startPage === 1)) {
    kept.push({ startPage: 1, style: 'decimal', prefix: '', firstNumber: 1 });
  }
  kept.push({
    startPage: start,
    style,
    prefix,
    firstNumber: style === 'none' ? 1 : safeFirst,
  });

  if (preservedAfterEnd && !kept.some((r) => r.startPage === end + 1)) {
    kept.push(preservedAfterEnd);
  }

  kept.sort((a, b) => a.startPage - b.startPage);

  // 연속 범위 병합 (이전 범위를 그대로 이어받는 경우 중복 항목 제거)
  const merged: PdfPageLabelRange[] = [];
  for (const r of kept) {
    const prev = merged[merged.length - 1];
    if (prev && prev.startPage === r.startPage) {
      merged[merged.length - 1] = r;
      continue;
    }
    if (
      prev &&
      prev.style === r.style &&
      (prev.prefix || '') === (r.prefix || '') &&
      (prev.style === 'none' ||
        (prev.firstNumber || 1) + (r.startPage - prev.startPage) === (r.firstNumber || 1))
    ) {
      continue;
    }
    merged.push(r);
  }

  return merged;
}
