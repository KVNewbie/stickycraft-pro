export type NoteColorId =
  | 'yellow'
  | 'coral'
  | 'peach'
  | 'mint'
  | 'sky'
  | 'lavender'
  | 'rose'
  | 'sage'
  | 'banana'
  | 'lilac'
  | 'charcoal'
  | 'paper';

export type DecoStyle = 'tape' | 'pin' | 'minimal' | 'corner-fold';

// Noteshelf & DrawNote 스타일 페이퍼 속지 템플릿 (다크 칠판, 오선지, 플래너 포함)
export type PaperTemplate =
  | 'blank'
  | 'lined'
  | 'grid'
  | 'dot'
  | 'cornell'
  | 'dark'
  | 'music'
  | 'planner';

// 오디오 북마크 (특정 시간대 메모/점프)
export interface AudioBookmark {
  id: string;
  time: number; // 초
  timestamp?: number; // 초 또는 밀리초 (호환성)
  label: string;
}

// Noteshelf & Jnotes 스타일 음성 녹음 메모
export interface AudioNote {
  id: string;
  uri: string;
  duration: number; // 초
  createdAt: number;
  title?: string;
  x?: number;
  y?: number;
  pageIndex?: number;
  bookmarks?: AudioBookmark[];
  transcript?: string;
}

// PDF 목차/TOC 챕터 항목
export interface PdfOutlineItem {
  id: string;
  title: string;
  pageNumber: number;
  level?: number;
}

// 페이지 위 첨부 이미지, 스탬프, 보안 마스킹(Redaction), 수정 테이프(Whiteout) 객체
export interface PageOverlayItem {
  id: string;
  pageIndex: number;
  page?: number;
  type: 'image' | 'stamp' | 'redaction' | 'whiteout';
  x: number;
  y: number;
  width: number;
  height: number;
  uri?: string;
  stampEmoji?: string;
  stampLabel?: string;
  stampColor?: string;
  rotation?: number;
  // Redaction (보안 마스킹) 전용 속성
  redactionLabel?: string;
  redactionFillColor?: string;
  // Whiteout (수정 테이프) 전용 속성
  whiteoutColor?: string;
  replacementText?: string;
  replacementTextColor?: string;
  replacementFontSize?: number;
  // v2 레이어 및 이미지 검색/대체텍스트
  layerId?: string;
  altText?: string;
  ocrText?: string;
}

// Jnotes 스타일 다이어리 플래너 스티커
export interface PlannerSticker {
  id: string;
  emoji: string;
  label: string;
  color?: string;
}

// 텍스트 모드 vs 자유 모드
export type EditorMode = 'text' | 'free';

// 세분화된 전문가용 펜 도구 타입
export type PenToolType =
  | 'pen'
  | 'fountain'
  | 'brush'
  | 'pencil'
  | 'dashed'
  | 'highlighter'
  | 'eraser'
  | 'connector'
  | 'shape';

// 자유 모드 필기 스트로크
export interface FreeHandStroke {
  id: string;
  points: { x: number; y: number; pressure?: number; timestamp?: number }[];
  color: string;
  width: number;
  tool: PenToolType;
  opacity?: number;
  shapeType?: 'rect' | 'circle' | 'arrow' | 'line' | 'triangle' | 'star';
  shapeStart?: { x: number; y: number };
  shapeEnd?: { x: number; y: number };
  isRuler?: boolean;
  isPolygon?: boolean;
  pageIndex?: number;
  page?: number;
  boardId?: string;
  // Notability / Goodnotes 스타일 음성-필기 타임스탬프 동기화
  audioId?: string;
  audioTimestamp?: number; // 녹음 시작 후 몇 초 시점에 필기했는지 기록
}

export type TextFontFamilyId = 'system' | 'sans' | 'serif' | 'mono' | 'rounded';
export type TextAlignOption = 'left' | 'center' | 'right';

export interface RichTextStyleSpan {
  start: number;
  end: number;
  bold?: boolean;
  underline?: boolean;
  color?: string;
}

// 자유 모드 텍스트 상자
export interface FreeTextBox {
  id: string;
  x: number;
  y: number;
  width?: number;
  text: string;
  fontSize: number;
  fontFamily?: TextFontFamilyId;
  color: string;
  backgroundColor?: string;
  letterSpacing?: number;
  lineHeightMultiplier?: number;
  paragraphSpacing?: number;
  textAlign?: TextAlignOption;
  indentLevel?: number;
  spans?: RichTextStyleSpan[];
  pageIndex?: number;
  page?: number;
}

export type CanvasTextBox = FreeTextBox;

// 다중 탭 시스템
export interface EditorTab {
  id: string;
  title: string;
  type: 'note' | 'pdf' | 'canvas';
  noteId?: string;
  pdfUri?: string;
  pdfName?: string;
  pdfTotalPages?: number;
  pdfCurrentPage?: number;
  freeDrawingData?: string; // 캔버스 필기 스냅샷 Data URL
  textBoxes?: FreeTextBox[];
}

export type ImageSize = 'small' | 'medium' | 'large' | 'full';
export type ImagePlacement = 'top' | 'inline' | 'bottom';

export type NoteFontSize = 'sm' | 'base' | 'lg' | 'xl';
export type NoteLineHeight = 'tight' | 'normal' | 'relaxed';
export type NoteCardWidth = 'compact' | 'standard' | 'wide';

export interface ChecklistItem {
  id: string;
  text: string;
  completed: boolean;
  /** 예정일 (언제 실행할지: YYYY-MM-DD) */
  scheduledDate?: string;
  /** 마감일 (언제까지 해야 하는지: YYYY-MM-DD) */
  dueDate?: string;
  /** 예정 시각 (HH:mm) */
  scheduledTime?: string;
  /** 중요도 */
  priority?: 'high' | 'medium' | 'low';
  /** 완료 처리 시각 */
  completedAt?: number;
  /** 반복 주기 */
  repeat?: 'none' | 'daily' | 'weekly' | 'monthly';
  /** 연결된 발췌 블록 ID */
  sourceExcerptBlockId?: string;
  /** v2 담당자 (163, 164) */
  assignee?: string;
  /** v2 이전 회의 미결 안건에서 이어받은 출처 (163) */
  carriedFromNoteId?: string;
  carriedFromTitle?: string;
  carriedFromItemId?: string;
  /** true(기본)이면 새 회의에서 완료/해제 시 원본 회의의 동일 항목 완료 상태도 함께 동기화 */
  linkCompletionToSource?: boolean;
}

export type TextWrapMode =
  | 'wrap-left'    // 사진 좌측, 글 우측 어울림
  | 'wrap-right'   // 글 좌측, 사진 우측 어울림
  | 'behind-text'  // 사진 위에 글쓰기 (글 뒤로 / 워터마크 배경)
  | 'break'        // 자리차지 (위아래 분리)
  | 'in-front';    // 자유 오버레이

export interface NoteImage {
  id: string;
  uri: string;
  width?: number;
  height?: number;
  naturalWidth?: number; // 원본 이미지 가로 해상도 (비율 고정 리사이즈 기준)
  naturalHeight?: number; // 원본 이미지 세로 해상도
  caption?: string;
  size?: ImageSize; // 크기 조절 프리셋: small, medium, large, full
  placement?: ImagePlacement; // 배치 위치: 상단, 본문 중간, 하단
  align?: 'left' | 'center' | 'right'; // 수평 정렬
  x?: number; // X 좌표 위치 (캔버스/PDF 페이지 좌표)
  y?: number; // Y 좌표 위치
  pageIndex?: number; // 캔버스/PDF 문서에서 삽입된 페이지 번호 (1-based)
  customWidth?: number; // 직접 지정 너비 (px)
  customHeight?: number; // 직접 지정 높이 (px)
  scale?: number; // 배율 (0.5 ~ 2.0)
  wrapMode?: TextWrapMode; // 한글/워드 스타일 본문 어울림 모드
  opacity?: number; // 투명도 (0.2 ~ 1.0)
}

export type WidgetSize = '1x1' | '2x2' | '4x2' | '4x4';

export interface WidgetConfig {
  id: string;
  noteId: string;
  size: WidgetSize;
  opacity: number; // 투명도 (0.2 ~ 1.0)
  showDeco: boolean;
  createdAt: number;
}

export interface ReminderInfo {
  date: string; // YYYY-MM-DD
  time?: string; // HH:mm
  isCompleted?: boolean;
  pinToStatusBar?: boolean; // ColorNote 스타일 상단바 고정 알림
  repeat?: 'none' | 'daily' | 'weekly' | 'monthly';
  repeatDay?: number;
  baseDate?: string; // 반복 알림을 일시 미루기(snooze)했을 때 원래 기준 날짜 보존
  baseTime?: string; // 반복 알림을 일시 미루기(snooze)했을 때 원래 기준 시각 보존
}

export type SortOption = 'updated' | 'created' | 'title' | 'color' | 'reminder';

export type LunarDisplayMode = 'none' | 'all' | 'key_days';

export type PdfViewLayout = 'single' | 'continuous' | 'two-up';

/**
 * PDF 페이지 내 개별 텍스트 조각의 정규화 좌표 (0~1 범위)
 * 2단 논문·다단 문서에서 선택한 블록 영역(X·Y)에 속한 문단만 정밀하게 발췌하기 위해 사용
 */
export interface PdfTextSpan {
  text: string;
  /** 페이지 좌측 상단 기준 정규화 X 좌표 (0 ~ 1) */
  nx: number;
  /** 페이지 좌측 상단 기준 정규화 Y 좌표 (0 ~ 1) */
  ny: number;
  /** 정규화 너비 (0 ~ 1) */
  nw: number;
  /** 정규화 높이 (0 ~ 1) */
  nh: number;
}

/**
 * 발췌된 스티커 메모와 원본 PDF 문서·페이지·문단 영역을 양방향으로 연결하는 참조 링크
 * PDF 파일명이나 페이지 순서를 바꿔도 고유 ID(sourceNoteId/sourceDocUid + sourcePageId)로 원래 문단으로 복귀
 */
export interface PdfSourceLink {
  id?: string;
  sourceNoteId?: string;
  sourceDocUid?: string;
  sourceDocName?: string;
  sourcePdfName?: string;
  sourcePage?: number;
  sourcePageId: string;
  fallbackPageNumber: number;
  /** 페이지 크기 대비 정규화 영역 (0 ~ 1) */
  normRect: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  /** 캡처 당시 페이지 픽셀 좌표 */
  cropRect: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  excerptText?: string;
}

/**
 * 출처가 1:1로 묶인 독립 발췌 블록 (LiquidText / Zotero 스타일)
 * 한 메모 안에 서로 다른 여러 PDF의 발췌를 섞거나 순서를 바꾸고 문서명을 변경해도
 * 각 발췌 블록이 자신의 원문(sourceLink), 캡처 이미지, 사용자 해석·질문, 복습·할 일 연결을 독립적으로 유지합니다.
 */
export interface ExcerptBlock {
  id: string;
  /** 원문에서 발췌한 텍스트 */
  excerptText: string;
  /** 캡처된 원문 영역 이미지 Data URL */
  imageUri?: string;
  /** 사용자가 작성한 해석·요약·메모 */
  interpretation?: string;
  /** 사용자가 작성한 질문·생각할 거리 */
  question?: string;
  /** 중요 발췌 표시 ('다시 읽을 발췌' 스마트 보드 연동) */
  isImportant?: boolean;
  /** 마지막 복습 완료 시각 (미복습이면 undefined) */
  reviewedAt?: number;
  /** 이 발췌 블록의 독립 원문 출처 링크 */
  sourceLink: PdfSourceLink;
  /** 이 발췌에서 파생된 복습 질문 카드 ID 목록 */
  linkedFlashcardIds?: string[];
  /** 이 발췌에서 파생된 할 일(체크 항목) ID 목록 */
  linkedChecklistItemIds?: string[];
  /** 연결된 관련 메모 ID 목록 */
  relatedNoteIds?: string[];
  createdAt: number;
  updatedAt?: number;
}

export type FlashcardType = 'qa' | 'cloze' | 'image_occlusion';
export type FlashcardReviewRating = 'remembered' | 'confused' | 'forgot';

/**
 * 발췌 블록 또는 메모에서 생성된 복습 질문 카드 (RemNote 스타일)
 * 원문 PDF가 이동해도 sourceLink로 추적하고, 원문이 삭제되어도 sourceSnapshot과 질문·답을 보존합니다.
 */
export interface ReviewFlashcard {
  id: string;
  noteId: string;
  excerptBlockId?: string;
  type: FlashcardType;
  /** 앞면 질문 또는 빈칸 문장 */
  frontPrompt: string;
  /** 뒷면 정답 및 해설 */
  backAnswer: string;
  /** 문장 빈칸(cloze)일 때 가려진 정답 어구 */
  clozeTarget?: string;
  /** 이미지 가리기(image_occlusion) 또는 발췌 이미지 */
  imageUri?: string;
  /** 이미지 가리기 영역 (0~1 정규화 좌표) */
  occlusionRect?: { x: number; y: number; width: number; height: number };
  /** 연결된 음성 설명 ID 및 시점(초) */
  audioId?: string;
  audioTimestamp?: number;
  /** 원문 복귀 링크 */
  sourceLink?: PdfSourceLink;
  /** 원문이 삭제된 뒤에도 출처 정보를 남기기 위한 저장 당시 스냅샷 */
  sourceSnapshot: {
    docTitle: string;
    pageNumber: number;
    excerptText?: string;
    interpretation?: string;
  };
  /** 다음 복습 예정 시각 (ms timestamp) */
  nextReviewAt: number;
  /** 현재 복습 간격 (일 단위) */
  intervalDays: number;
  reviewCount: number;
  lastReviewedAt?: number;
  lastRating?: FlashcardReviewRating;
  createdAt: number;
  updatedAt: number;
}

/**
 * 웹/외부 자료 빠른 수집함 메타데이터 (Obsidian Web Clipper 스타일)
 */
export interface WebClipMetadata {
  url: string;
  pageTitle?: string;
  clippedAt: number;
  selectedQuote?: string;
  sourceApp?: string;
}

/**
 * 메모별 의미 있는 시점의 버전 변경 기록 (Joplin Note History 스타일)
 */
export interface NoteVersionSnapshot {
  id: string;
  noteId: string;
  title: string;
  content: string;
  tags: string[];
  checklist?: ChecklistItem[];
  excerptBlocks?: ExcerptBlock[];
  imagesCount: number;
  reason: 'session_end' | 'major_edit' | 'page_organize' | 'manual';
  createdAt: number;
}

export type CanvasRelationType =
  | 'evidence'
  | 'counter'
  | 'example'
  | 'cause'
  | 'question'
  | 'followup'
  | 'custom';

/**
 * 캔버스 메모 간 의미 있는 관계 연결선 (Obsidian Canvas 스타일)
 */
export interface CanvasNoteLink {
  id: string;
  fromNoteId: string;
  toNoteId: string;
  fromExcerptBlockId?: string;
  toExcerptBlockId?: string;
  relationType: CanvasRelationType;
  label: string;
  boardId?: string;
  createdAt: number;
}

/**
 * 조건을 저장하는 스마트 보드 (Apple Notes 스마트 폴더 / Joplin 저장된 검색 조건)
 */
export interface SmartBoardQuery {
  searchQuery?: string;
  boardId?: string;
  tags?: string[];
  color?: NoteColorId;
  onlyPinned?: boolean;
  onlyHasImages?: boolean;
  onlyChecklist?: boolean;
  untaggedOnly?: boolean;
  inboxOnly?: boolean;
  hasUncompletedChecklist?: boolean;
  recentPdfDays?: number;
  unreviewedPdfOnly?: boolean;
  unreviewedImportantExcerptsOnly?: boolean;
  hasUnresolvedQuestionsOnly?: boolean;
  onlyWithExcerpts?: boolean;
  includeArchived?: boolean;
}

export interface SmartBoardDefinition {
  id: string;
  name: string;
  icon: string;
  description: string;
  isBuiltIn?: boolean;
  query: SmartBoardQuery;
  createdAt?: number;
}

/**
 * 앱 재실행 시 이전 작업을 즉시 이어가는 작업 공간 복원 상태
 */
export interface WorkspaceSessionState {
  activeNoteId?: string | null;
  activeEditorType?: 'text' | 'checklist' | 'canvas' | 'pdf' | null;
  pdfPage?: number;
  pdfZoom?: number;
  zoom?: number;
  scrollY?: number;
  viewLayout?: PdfViewLayout;
  sideNoteLinkedId?: string | null;
  sideNoteOpen?: boolean;
  canvasScrollX?: number;
  canvasScrollY?: number;
  canvasZoom?: number;
  activeBoardId?: string;
  activeSmartBoardId?: string | null;
  searchQuery?: string;
  lastActiveTool?: string;
  activeStudyPackId?: string | null;
  uiPrefs?: WorkspaceUiPrefs;
  updatedAt: number;
}

export interface PdfPageData {
  id: string;
  pageNumber: number;
  title: string;
  subtitle?: string;
  content: string;
  sourcePdfName?: string;
  renderedImageUri?: string; // 실제 .pdf 원본 렌더링 이미지 또는 이미지→PDF 변환 페이지 Data URL
  aspectRatio?: number; // 페이지 원본 width / height 비율
  textItems?: PdfTextSpan[]; // 실제 글자 위치(X, Y, W, H) 기반 2단/다단 발췌용 텍스트 스팬 배열
  sourceDocId?: string; // 원본 PDF 바이너리 캐시 키 (벡터 텍스트 보존 내보내기 및 지연 렌더링용)
  sourcePageNumber?: number; // 원본 PDF에서의 1-based 페이지 번호
  textIndexed?: boolean; // 백그라운드 본문 텍스트 인덱싱 완료 여부
  ocrApplied?: boolean; // 이미지 스캔 페이지에 OCR 텍스트 레이어 적용 완료 여부
  orientationLock?: 'auto' | 'portrait' | 'landscape'; // 쪽별 방향 맞춤 설정 (130)
  marginConfig?: PdfPageMarginConfig; // 쪽별 확장 여백 설정 (127)
  excludedHeaderFooter?: boolean; // 반복 머리글/바닥글 제외 여부 (136)
  multiColumnOrder?: number[]; // 다단 문서 블록 읽기 순서 (132)
}

export interface PdfWatermarkConfig {
  enabled: boolean;
  text: string;
  opacity: number; // 0.05 ~ 0.45
  color: string;
}

export interface PdfHeaderFooterConfig {
  enabled: boolean;
  headerText: string;
  footerText: string;
  showPageNumbers: boolean;
}

export interface PdfStampItem {
  id: string;
  pageIndex: number;
  x: number;
  y: number;
  label: string;
  sublabel?: string;
  color: string;
  rotation?: number;
}

export interface PdfRedactionRect {
  id: string;
  pageIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
  nx?: number;
  ny?: number;
  nw?: number;
  nh?: number;
  reason?: string;
}

export interface PdfCommentMessage {
  id: string;
  author: string;
  text: string;
  createdAt: number;
}

export interface PdfCommentThread {
  id: string;
  pageIndex: number;
  x: number;
  y: number;
  resolved: boolean;
  createdAt: number;
  messages: PdfCommentMessage[];
}

export interface PdfDocumentMeta {
  author?: string;
  subject?: string;
  keywords?: string;
}

export interface Note {
  id: string;
  title: string;
  content: string; // 글자수 제한 없음 (장문 지원)
  color: NoteColorId;
  decoStyle: DecoStyle;
  images: NoteImage[]; // 사진 다중 첨부 및 크기/배치 조절
  checklist: ChecklistItem[]; // 할 일 목록 체크리스트
  tags: string[]; // #태그 목록
  isPinned: boolean;
  isLocked: boolean; // 잠금 메모 (ColorNote 스타일 비밀번호 보호)
  lockPin?: string; // 개별 잠금 비밀번호/PIN
  reminder?: ReminderInfo; // ColorNote 스타일 리마인더/알람
  isArchived?: boolean; // 보관함
  isDeleted?: boolean; // 휴지통 (삭제 복구 기능)
  deletedAt?: number; // 삭제 일시
  boardId: string; // 소속 보드
  canvasX: number; // 캔버스 모드 X좌표
  canvasY: number; // 캔버스 모드 Y좌표
  zIndex: number;
  rotation: number; // 포스트잇 특유의 자연스러운 살짝 기울임 각도 (-15도 ~ 15도)
  
  // 전문가 타이포그래피 & 크기 커스터마이징
  fontSize?: NoteFontSize;
  customFontSize?: number;
  fontFamily?: TextFontFamilyId;
  letterSpacing?: number;
  lineHeightMultiplier?: number;
  paragraphSpacing?: number;
  textAlign?: TextAlignOption;
  indentLevel?: number;
  contentSpans?: RichTextStyleSpan[];
  lineHeight?: NoteLineHeight;
  cardWidth?: NoteCardWidth;

  // Noteshelf & Jnotes & DrawNote 고도화 기능
  paperTemplate?: PaperTemplate; // 속지 스타일: blank, lined, grid, dot, cornell, dark
  audioNotes?: AudioNote[]; // 음성 녹음 메모 목록
  stickers?: PlannerSticker[]; // 다이어리 & 플래너 감성 스티커 목록
  freeDrawingData?: string; // 캔버스 자유 필기 스냅샷 Data URL
  strokes?: FreeHandStroke[]; // 손글씨 벡터 스트로크 포인트 배열 (영구 보존 및 선명한 렌더링)
  autoSortChecked?: boolean; // ColorNote 스타일 완료 항목 자동 하단 정렬
  editorMode?: EditorMode; // 텍스트 모드 vs 자유 필기 모드
  noteType?: 'text' | 'checklist' | 'canvas' | 'pdf'; // 메모 고유 유형
  pdfUri?: string; // 첨부된 PDF/문서 URI
  pdfName?: string; // 문서 파일명
  pdfDocUid?: string; // 문서 이름이 바뀌어도 유지되는 PDF 고유 식별자
  pdfPages?: PdfPageData[]; // PDF 개별 페이지 데이터 (원본 렌더링/편집/병합/분할 지원)
  pdfWatermark?: PdfWatermarkConfig; // 대각선 워터마크 설정
  pdfHeaderFooter?: PdfHeaderFooterConfig; // 머리글·바닥글·페이지 번호 설정
  pdfStamps?: PdfStampItem[]; // 스탬프(승인/초안/기밀/중요 등)
  pdfRedactions?: PdfRedactionRect[]; // 민감정보 먹칠/가림 영역
  pdfComments?: PdfCommentThread[]; // 위치 기반 스레드 댓글
  pdfMeta?: PdfDocumentMeta; // 문서 속성(저자/주제/키워드)
  pdfSourceLink?: PdfSourceLink; // 이 스티커 메모가 발췌된 원본 PDF·페이지·문단 참조 링크
  pdfSourceLinks?: PdfSourceLink[]; // 기존 메모에 여러 발췌 블록을 추가했을 때의 참조 링크 목록
  excerptBlocks?: ExcerptBlock[]; // 출처·이미지·내 해석·질문이 각각 묶인 독립 발췌 블록 목록
  isInbox?: boolean; // 빠른 수집함에서 아직 분류(보드/태그)를 마치지 않은 자료 여부
  webClip?: WebClipMetadata; // 웹 URL·페이지 제목·저장 시각·선택 문장 메타데이터
  versionHistory?: NoteVersionSnapshot[]; // 메모별 이전 버전 스냅샷 기록
  isSummaryReviewed?: boolean; // PDF/자료 정리 완료 여부 ('이번 주 정리할 자료' 스마트 보드 연동)
  pdfPageImages?: Record<number, string>; // 실제 로드된 PDF 페이지별 고해상도 렌더링 Data URL
  pdfPageTexts?: Record<number, string>;
  pageRotations?: Record<number, number>;
  pageOverlays?: PageOverlayItem[]; // 페이지별 첨부 이미지 및 스탬프 목록
  totalPages?: number; // 문서 전체 페이지 수
  lastReadPage?: number; // PDF 재실행 시 복귀할 마지막으로 읽은 페이지 번호
  pdfFallbackReason?: string; // 원본 렌더러 미사용 시 화면에 안내할 사유
  isScannedPdf?: boolean; // 텍스트 레이어가 없는 이미지 스캔 PDF 여부
  textBoxes?: FreeTextBox[]; // PDF 및 캔버스 자유 텍스트 상자
  bookmarkedPages?: number[]; // Jnotes, Notewise, Goodnotes 스타일 즐겨찾기/책갈피 페이지 번호 목록
  pdfOutline?: PdfOutlineItem[]; // PDF 목차/TOC 챕터 목록
  pageTemplates?: Record<number, PaperTemplate>; // 페이지별 개별 속지 템플릿 (줄노트, 모눈, 코넬 등)
  // 스키마 v2 확장 필드 (101–200)
  schemaVersion?: number;
  layers?: StrokeLayer[];
  activeLayerId?: string;
  snapStrength?: CanvasSnapStrength;
  /** 0 = 문서 전체 기본 확장 여백, 1..N = 쪽별 확장 여백 (127) */
  pdfPageMargins?: Record<number, PdfPageMarginConfig>;
  /** 본문 텍스트 스팬에 붙는 형광펜 영역 (126) */
  pdfHighlights?: PdfTextHighlightRect[];
  /** 개정판 PDF 필기 옮기기 매핑 기록 (121) */
  revisionMigrations?: PdfRevisionMigrationRecord[];
  /** 회의 결정 변경 이력 및 근거 (161) */
  decisionHistory?: DecisionHistoryEntry[];
  /** 목차/챕터별 학습 진행 상태 (141) */
  chapterProgress?: Record<string, 'unread' | 'in_progress' | 'done'>;
  /** 오답 원인 분류 (144) */
  errorCategory?: ErrorCauseCategory;
  /** 문제 메모 <-> 해설/오답 노트 상호 연결 (145) */
  linkedQuestionNoteId?: string;
  linkedSolutionNoteId?: string;
  /** 같은 문서의 개정판 묶음 ID 및 버전 이름 (142) */
  revisionGroupId?: string;
  revisionLabel?: string;
  /** OCR 반복 머리글/바닥글 제외 패턴 (136) */
  ignoreHeaderFooterPattern?: string;
  ocrRevisions?: OcrRevisionRecord[];
  /** 동일 PDF 바이너리 중복 공유 체크섬 (188) */
  sharedPdfChecksum?: string;
  /** 이전 회의록 연결 ID (163) */
  previousMeetingNoteId?: string;
  /** 온보딩/튜토리얼 예시 메모 여부 */
  isOnboardingSample?: boolean;
  createdAt: number;
  updatedAt: number;
}

export const NOTE_SCHEMA_VERSION = 2;

export type PdfReviewStatus = 'none' | 'needs_check' | 'fix_requested' | 'resolved';

export type TextBoxAutoFitMode = 'none' | 'grow_box' | 'shrink_font' | 'overflow_chain';

export type CanvasSnapStrength = 'off' | 'light' | 'strong';

export type ErrorCauseCategory =
  | 'concept'
  | 'calculation'
  | 'misread'
  | 'time'
  | 'memorization'
  | 'other';

export interface StrokeLayer {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  isTemporary?: boolean;
  color?: string;
  order: number;
}

export interface PdfPageMarginConfig {
  rightExtraPx: number;
  bottomExtraPx: number;
  backgroundPattern?: PaperTemplate;
}

export interface PdfTextHighlightRect {
  id: string;
  pageIndex: number;
  nx: number;
  ny: number;
  nw: number;
  nh: number;
  color: string;
  opacity?: number;
  text?: string;
  layerId?: string;
  reviewStatus?: PdfReviewStatus;
  createdAt: number;
}

export interface PdfRevisionMappingEntry {
  sourcePageNumber: number;
  targetPageNumber: number | null;
  similarity: number;
  confidence: 'auto' | 'needs_confirm' | 'manual' | 'unmatched';
  status: 'unchanged' | 'moved' | 'modified' | 'added' | 'removed';
  manuallyLinked?: boolean;
  migratedItemsCount?: number;
}

export interface PdfRevisionMigrationRecord {
  id: string;
  fromNoteId?: string;
  fromDocName?: string;
  createdAt: number;
  totalSourcePages: number;
  totalTargetPages: number;
  migratedCount: number;
  needsReviewPages: number[];
  mappings: PdfRevisionMappingEntry[];
}

export interface CanvasZone {
  id: string;
  boardId?: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color?: string;
  createdAt: number;
}

export interface StudyPackItem {
  id: string;
  kind: 'pdf_range' | 'note' | 'excerpt';
  noteId: string;
  title: string;
  startPage?: number;
  endPage?: number;
  pageIds?: string[];
  excerptBlockId?: string;
  order: number;
  completed?: boolean;
  lastStudiedAt?: number;
}

export interface StudyPack {
  id: string;
  title: string;
  description?: string;
  boardId?: string;
  items: StudyPackItem[];
  currentIndex: number;
  createdAt: number;
  updatedAt: number;
}

export interface DecisionHistoryEntry {
  id: string;
  decision: string;
  rationale: string;
  previousDecision?: string;
  author?: string;
  changedAt: number;
  sourceNoteId?: string;
}

export interface ImageOcclusionMask {
  id: string;
  nx: number;
  ny: number;
  nw: number;
  nh: number;
  label?: string;
  revealed?: boolean;
}

export interface ImageAnnotationPin {
  id: string;
  nx: number;
  ny: number;
  label: string;
  color?: string;
}

export interface AudioMarker {
  id: string;
  timeSec: number;
  label: string;
  color?: string;
}

export interface OcrGlossaryEntry {
  id: string;
  scope?: string;
  wrongPattern: string;
  correctTerm: string;
  caseSensitive?: boolean;
}

export interface OcrRevisionRecord {
  id: string;
  pageIndex: number;
  originalText: string;
  correctedText: string;
  editedAt: number;
}

export interface WorkspaceUiPrefs {
  sidePanelWidthPx?: number;
  focusToolbarPeekMode?: boolean;
  reducedMotion?: boolean;
  snapStrength?: CanvasSnapStrength;
  defaultPdfViewMode?: 'single' | 'continuous';
  recentSearchQueries?: string[];
  customShortcuts?: Record<string, string>;
  colorLabels?: Partial<Record<NoteColorId, string>>;
  recentColors?: NoteColorId[];
  sortByByBoard?: Record<string, SortOption>;
  recentNoteType?: 'text' | 'checklist' | 'canvas' | 'pdf';
  gridDensity?: 'compact' | 'comfortable';
  hideOnboardingSamples?: boolean;
  lastLocalBackupAt?: number;
  lastExternalBackupAt?: number;
  lastExternalBackupHasAssets?: boolean;
  documentViewMemory?: Record<
    string,
    { page: number; zoom?: number; scrollY?: number; layout?: PdfViewLayout }
  >;
}

// 기존 인터페이스에 스키마 v2 선택 속성 병합 (하위 호환 유지)
export interface FreeHandStroke {
  layerId?: string;
  isTemporary?: boolean;
  reviewStatus?: PdfReviewStatus;
  angleDeg?: number;
  isConnectedPin?: boolean;
}

export interface FreeTextBox {
  layerId?: string;
  autoFitMode?: TextBoxAutoFitMode;
  linkedNextBoxId?: string;
  linkedPrevBoxId?: string;
  alignmentGroupId?: string;
}

export interface PdfCommentThread {
  status?: Exclude<PdfReviewStatus, 'none'>;
  tag?: string;
}

export interface NoteImage {
  cropRect?: { nx: number; ny: number; nw: number; nh: number };
  pins?: ImageAnnotationPin[];
  occlusionMasks?: ImageOcclusionMask[];
  altText?: string;
  caption?: string;
  ocrText?: string;
  ocrUpdatedAt?: number;
  ocrCropRect?: { nx: number; ny: number; nw: number; nh: number } | null;
  ocrOutdated?: boolean;
  originalWidth?: number;
  originalHeight?: number;
  paragraphIndex?: number;
  frameFillMode?: 'contain' | 'cover';
  isPositionLocked?: boolean;
}

export interface AudioNote {
  markers?: AudioMarker[];
  loopStartSec?: number;
  loopEndSec?: number;
  loopEnabled?: boolean;
  playbackRate?: number;
  transcript?: string;
}

export interface Board {
  id: string;
  name: string;
  icon: string;
  color?: string;
  isDefault?: boolean;
}

export type ViewMode = 'grid' | 'canvas' | 'calendar'; // ColorNote 스타일 캘린더 연동!

export interface FilterOptions {
  searchQuery: string;
  selectedTag: string | null;
  selectedColor: NoteColorId | null;
  onlyPinned: boolean;
  onlyHasImages: boolean;
  onlyChecklist: boolean;
  sortBy?: SortOption;
  showArchived?: boolean;
  showTrash?: boolean;
  listLayout?: 'grid' | 'list'; // ColorNote 스타일 그리드 / 리스트 뷰 레이아웃
}
