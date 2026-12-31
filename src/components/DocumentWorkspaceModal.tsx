import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Image,
  Platform,
  Dimensions,
  useWindowDimensions,
  PanResponder,
  GestureResponderEvent,
  Modal,
  Alert,
  Share,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path as SvgPath, Rect, Circle, Line as SvgLine } from 'react-native-svg';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Plus,
  Undo2,
  Redo2,
  Mic,
  Share2,
  Layers,
  FileText,
  PenTool,
  Highlighter,
  Eraser,
  Square,
  Circle as CircleIcon,
  ArrowRight,
  Minus,
  Type,
  Palette,
  Maximize2,
  Trash2,
  Check,
  X,
  Upload,
  BookOpen,
  Hand,
  Search,
  Copy,
  Printer,
  Download,
  CheckCheck,
  LassoSelect,
  BoxSelect,
  Presentation,
  Bookmark,
  ZoomIn,
  ZoomOut,
  Minimize2,
  Zap,
  Moon,
  Sun,
  Sparkles,
  Shapes,
  List,
  RotateCw,
  Volume2,
  VolumeX,
  Combine,
  Scissors,
  LayoutGrid,
  Edit3,
  Crop,
  PanelRight,
  FilePlus2,
  ClipboardCopy,
  Stamp,
  EyeOff,
  MessageSquare,
  Droplets,
  ChartBar,
  GitCompare,
  Command,
  Columns2,
  Rows3,
  FileDown,
  ImageDown,
  MoreHorizontal,
  FolderCog,
  AlertCircle,
  RefreshCw,
  Sliders,
  Compass,
  Lock,
  Unlock,
  Eye,
  Ruler,
  Image as ImageIcon,
} from 'lucide-react-native';
import {
  Note,
  NoteImage,
  PageOverlayItem,
  FreeHandStroke,
  AudioNote,
  PaperTemplate,
  FreeTextBox,
  PdfPageData,
  PdfViewLayout,
  PdfWatermarkConfig,
  PdfHeaderFooterConfig,
  PdfStampItem,
  PdfRedactionRect,
  PdfCommentThread,
  PdfDocumentMeta,
  PdfOutlineItem,
  PdfSourceLink,
  PdfPageMarginConfig,
  PdfTextHighlightRect,
  StrokeLayer,
  CanvasSnapStrength,
  TextFontFamilyId,
  ReminderInfo,
} from '../types/note';
import { getEffectiveNoteLayers } from '../utils/schemaMigration';
import { PdfLayersMarginPanel } from './PdfLayersMarginBar';
import {
  computeEffectivePageGeometry,
  resolvePageMarginConfig,
  computeAngleDegBetweenPoints,
  snapPointToGridOrGuide,
  screenClientToLogicalPagePoint,
  rotateScreenDeltaToLogical,
  buildTextSnappedHighlightRects,
} from '../utils/pdfMarginExport';
import { clampRememberedSidePaneWidth } from '../utils/workspaceErgonomics';
import { TEXT_FONT_OPTIONS } from '../utils/richTextFormatting';
import {
  CommittedDocumentStrokesLayer,
  StrokeWithPage,
  pointsToSvgPath,
} from './CommittedDocumentStrokesLayer';
import { PdfCompanionPageCard } from './PdfCompanionPageCard';
import { MigrateAnnotationsResult } from '../utils/pdfRevisionMigration';
import { useNoteStore } from '../store/useNoteStore';
import { AudioRecordingStudio } from './AudioRecordingStudio';
import { PaperTemplatePattern } from './PaperTemplatePattern';
import { DraggableAudioPin } from './DraggableAudioPin';
import { DraggableTextBox } from './DraggableTextBox';
import {
  RadialPenQuickMenu,
  ToolbarLayoutComparisonPanel,
} from './RadialPenQuickMenu';
import {
  createEmptyToolbarComparisonState,
  getNextRecentToolsPair,
  getToolDisplayLabel,
  RadialTriggerMode,
  recordToolbarWorkflowAction,
  ToolbarComparisonState,
  ToolbarHandedness,
  ToolbarLayoutMode,
  updateToolbarOcclusion,
  WorkspaceToolId,
} from '../utils/toolbarMetrics';
import {
  ERASER_WIDTH_PRESETS,
  FIXED_PEN_COLORS,
  getActivePenWorkingSetting,
  getPenColorDisplayName,
  getThicknessPresetsForTool,
  getThicknessTierLabel,
  isWorkingDifferentFromActiveSlot,
  persistPenPreferences,
  SharedPenPreferences,
  SharedPenToolKind,
  splitPointsByEraser,
} from '../utils/penToolPrefs';
import { DraggableCanvasImage } from './DraggableCanvasImage';
import { AudioPlayerBar } from './AudioPlayerBar';
import {
  normalizeWebImage,
  buildNoteImageFromNormalized,
  extractImageBlobsFromPasteEvent,
  extractImageFilesFromDropEvent,
  readImagesFromClipboardApi,
  pickImagesFromDevice,
} from '../utils/imageClipboard';
import { recognizeShape } from '../utils/shapeRecognizer';
import {
  triggerWritingScratch,
  stopWritingScratch,
  playWritingSoundPreview,
} from '../utils/writingSound';
import {
  PdfOpenLauncherView,
  PdfAcrobatStudioPanel,
  PdfWorkspaceTab,
  MergedSourceSummaryItem,
  parseUploadedPdfFile,
  extractPdfPagesFromNote,
  pickNativePdfFiles,
  pickNativePdfFilesWithStatus,
} from './PdfAcrobatStudioPanel';
import {
  captureDocumentBlockSnapshot,
  captureDocumentBlockSnapshotAsync,
  copyBlockToClipboard,
  BlockRect,
  CapturedBlockResult,
} from '../utils/pdfBlockCapture';
import { PdfSideNoteDrawer, SideNoteSnippetItem } from './PdfSideNoteDrawer';
import {
  exportDocumentToRealPdf,
  exportPageToPngFile,
  printPdfDocumentPages,
  computeDocumentWordStats,
  ensurePdfPageRendered,
  hydratePdfPagesInBackground,
  isPdfBinarySessionOnly,
  getPdfBinary,
  persistPdfBinary,
  PdfOcrFontExportStatus,
  PdfPasswordError,
  PdfInputSource,
} from '../utils/pdfEngine';
import { UI_MESSAGES } from '../constants/uiMessages';
import {
  PdfCommandPaletteModal,
  PdfWatermarkHeaderModal,
  PdfPropertiesStatsModal,
  PdfCompareModal,
  PdfCommentsDrawer,
  PdfOcrModal,
  PdfOcrResultModal,
  PdfCommandItem,
} from './PdfToolsOverlays';
import { PdfPasswordModal } from './PdfPasswordModal';
import { PdfSignatureModal } from './PdfSignatureModal';
import {
  applyManualOcrCorrectionToPage,
  recognizeImageRegionKoreanEnglish,
} from '../utils/pdfOcrEngine';
import { EditorExitRef, useEditorAutosave } from '../utils/useEditorAutosave';
import { waitForNotesWrite } from '../utils/notePersistence';
import { useWebEscapeKey } from '../utils/useWebEscapeKey';
import { triggerHaptic } from '../utils/haptics';
import {
  movePdfPageState,
  insertBlankPdfPageState,
  duplicatePdfPageState,
  splitPdfPagesState,
  mergePdfPagesState,
  deletePdfPagesState,
  PdfOrganizeDocumentState,
} from '../utils/pdfPageOrganize';
import {
  getUnredactedPdfPageText,
  getUnredactedTextBoxes,
  getUnredactedNotePdfPages,
  buildPatternRedactionRectsForPage,
  auditPdfFauxRedactions,
} from '../utils/pdfRedaction';
import {
  createExcerptBlock,
  findPdfUsageBacklinks,
  getNormalizedExcerptBlocks,
} from '../utils/pdfSourceLink';
import { copyTextToClipboard } from '../utils/textClipboard';
import {
  ActivePointerPoint,
  classifyPointerInput,
  isStylusEraserInput,
  resolveCanvasPointerAction,
  shouldCancelAccidentalStrokeOnSecondFinger,
  computeTwoFingerTransform,
  evaluateMultiFingerTap,
} from '../utils/touchGestureEngine';

interface DocumentWorkspaceModalProps {
  note?: Note | null;
  initialMode?: 'pdf' | 'canvas';
  onClose: () => void;
  exitRef?: EditorExitRef;
}

// 선분과 점 사이의 최단 거리 계산 (지우개 터치 감지 정확도 극대화)
const distanceToSegment = (
  p: { x: number; y: number },
  v: { x: number; y: number },
  w: { x: number; y: number }
) => {
  const l2 = (w.x - v.x) ** 2 + (w.y - v.y) ** 2;
  if (l2 === 0) return Math.hypot(p.x - v.x, p.y - v.y);
  let t = ((p.x - v.x) * (w.x - v.x) + (p.y - v.y) * (w.y - v.y)) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (v.x + t * (w.x - v.x)), p.y - (v.y + t * (w.y - v.y)));
};

// 지우개 반경 내에 스트로크의 점 또는 선분, 도형이 닿았는지 판별
const strokeHitsEraser = (
  stroke: FreeHandStroke,
  ex: number,
  ey: number,
  radius = 28
) => {
  const strokeHitRadius = radius + (stroke.width ? stroke.width / 2 : 2);

  // 기하 도형(사각형, 원, 화살표, 직선) 지우개 충돌 검사
  if (stroke.tool === 'shape' && stroke.shapeStart && stroke.shapeEnd) {
    const s = stroke.shapeStart;
    const e = stroke.shapeEnd;
    if (stroke.shapeType === 'line' || stroke.shapeType === 'arrow') {
      return distanceToSegment({ x: ex, y: ey }, s, e) < strokeHitRadius;
    }
    const minX = Math.min(s.x, e.x) - strokeHitRadius;
    const maxX = Math.max(s.x, e.x) + strokeHitRadius;
    const minY = Math.min(s.y, e.y) - strokeHitRadius;
    const maxY = Math.max(s.y, e.y) + strokeHitRadius;
    return ex >= minX && ex <= maxX && ey >= minY && ey <= maxY;
  }

  if (!stroke.points || stroke.points.length === 0) return false;
  if (stroke.points.length === 1) {
    return Math.hypot(stroke.points[0].x - ex, stroke.points[0].y - ey) < strokeHitRadius;
  }
  for (let i = 0; i < stroke.points.length - 1; i++) {
    const d = distanceToSegment({ x: ex, y: ey }, stroke.points[i], stroke.points[i + 1]);
    if (d < strokeHitRadius) {
      return true;
    }
  }
  return false;
};

import { SAMPLE_DOCUMENTS, getSampleDocumentForNote } from '../constants/sampleDocuments';

const mapShapeType = (t: string | null): 'rect' | 'circle' | 'line' | 'triangle' | undefined => {
  if (t === 'rectangle') return 'rect';
  if (t === 'circle') return 'circle';
  if (t === 'line') return 'line';
  if (t === 'triangle') return 'triangle';
  return undefined;
};

export const DocumentWorkspaceModal: React.FC<DocumentWorkspaceModalProps> = ({
  note: initialNote,
  initialMode = 'pdf',
  onClose,
  exitRef,
}) => {
  const notes = useNoteStore((s) => s.notes);
  const writingSoundEnabled = useNoteStore((s) => s.writingSoundEnabled);
  const stylusOnlyMode = useNoteStore((s) => s.stylusOnlyMode);
  const setStylusOnlyMode = useNoteStore((s) => s.setStylusOnlyMode);
  const addNote = useNoteStore((s) => s.addNote);
  const updateNote = useNoteStore((s) => s.updateNote);
  const deleteNote = useNoteStore((s) => s.deleteNote);
  const setWritingSoundEnabled = useNoteStore((s) => s.setWritingSoundEnabled);
  const pendingPdfTarget = useNoteStore((s) => s.pendingPdfTarget);
  const clearPendingPdfTarget = useNoteStore((s) => s.clearPendingPdfTarget);
  const workspaceSession = useNoteStore((s) => s.workspaceSession);
  const saveWorkspaceSession = useNoteStore((s) => s.saveWorkspaceSession);
  const saveDocumentViewState = useNoteStore((s) => s.saveDocumentViewState);
  const openLockModal = useNoteStore((s) => s.openLockModal);
  const openPdfNoteAtPage = useNoteStore((s) => s.openPdfNoteAtPage);
  const openEditNoteEditor = useNoteStore((s) => s.openEditNoteEditor);
  const uiPrefs = useNoteStore((s) => s.uiPrefs);
  const updateUiPrefs = useNoteStore((s) => s.updateUiPrefs);
  const ocrGlossary = useNoteStore((s) => s.ocrGlossary);
  const addOcrGlossaryEntry = useNoteStore((s) => s.addOcrGlossaryEntry);
  const removeOcrGlossaryEntry = useNoteStore((s) => s.removeOcrGlossaryEntry);
  const penPrefs = useNoteStore((s) => s.penPrefs);
  const applyPenFavoriteSlotAction = useNoteStore((s) => s.applyPenFavoriteSlotAction);
  const selectPenWorkingToolAction = useNoteStore((s) => s.selectPenWorkingToolAction);
  const setPenWorkingColorAction = useNoteStore((s) => s.setPenWorkingColorAction);
  const setPenWorkingWidthAction = useNoteStore((s) => s.setPenWorkingWidthAction);
  const savePenWorkingToSlotAction = useNoteStore((s) => s.savePenWorkingToSlotAction);
  const togglePenEraserAction = useNoteStore((s) => s.togglePenEraserAction);
  const updatePenEraserPrefsAction = useNoteStore((s) => s.updatePenEraserPrefsAction);
  const setPenRadialHandednessAction = useNoteStore((s) => s.setPenRadialHandednessAction);
  const [isUsageBacklinksOpen, setIsUsageBacklinksOpen] = useState(false);
  const [isOcrModalOpen, setIsOcrModalOpen] = useState(false);
  const [isOcrResultModalOpen, setIsOcrResultModalOpen] = useState(false);
  const [ocrResultInitialPage, setOcrResultInitialPage] = useState<number>(1);
  const [ocrToastAction, setOcrToastAction] = useState<{ pageNumber: number; label: string } | null>(null);
  const ocrToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [isSideNoteMinimizedForSnip, setIsSideNoteMinimizedForSnip] = useState(false);
  const isSideNoteMinimizedForSnipRef = useRef(false);
  isSideNoteMinimizedForSnipRef.current = isSideNoteMinimizedForSnip;
  // pdfcraft-main #2080: 검색 점프·목차 이동 시 이전/다음 페이지 복귀 탐색 기록
  const [pageJumpHistory, setPageJumpHistory] = useState<{ back: number[]; forward: number[] }>({
    back: [],
    forward: [],
  });

  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const isWideScreen = windowWidth >= 768;
  const defaultSidePaneWidth = Math.min(360, Math.max(290, Math.round(windowWidth * 0.36)));
  const sideNotePaneWidth = clampRememberedSidePaneWidth(
    uiPrefs?.sidePanelWidthPx ?? defaultSidePaneWidth,
    windowWidth
  );
  const handleAdjustSidePaneWidth = (deltaPx: number) => {
    const nextW = clampRememberedSidePaneWidth(sideNotePaneWidth + deltaPx, windowWidth);
    updateUiPrefs({ sidePanelWidthPx: nextW });
  };
  const sideNoteBottomHeight = Math.min(340, Math.max(230, Math.round(windowHeight * 0.42)));

  const isPdfMode = initialMode === 'pdf' || (initialNote?.noteType === 'pdf') || !!initialNote?.pdfUri;

  // 새 메모에서 PDF를 열었을 때는 기존 샘플 문서가 멋대로 열리지 않고 Adobe 스타일 PDF 시작/열기 허브를 표시
  const [activeNoteId, setActiveNoteId] = useState<string>(initialNote?.id || '');
  const activeNoteIdRef = useRef<string>(initialNote?.id || '');
  activeNoteIdRef.current = activeNoteId;
  const pdfDocUidRef = useRef<string>(
    initialNote?.pdfDocUid ||
      `pdfdoc_${initialNote?.id || Date.now()}_${Math.random().toString(36).substring(2, 6)}`
  );

  const [isPdfLauncherOpen, setIsPdfLauncherOpen] = useState<boolean>(isPdfMode && !initialNote);
  const [pdfWorkspaceTab, setPdfWorkspaceTab] = useState<PdfWorkspaceTab>('annotate');
  const [recentMergedSources, setRecentMergedSources] = useState<MergedSourceSummaryItem[] | null>(null);
  const [docReminderDraft] = useState<ReminderInfo | undefined>(() => {
    if (initialNote) return initialNote.reminder;
    const pending = useNoteStore.getState().pendingCalendarDate;
    return pending ? { date: pending, isCompleted: false, repeat: 'none' } : undefined;
  });
  const [isDocManageMenuOpen, setIsDocManageMenuOpen] = useState<boolean>(false);
  const [isViewExtrasOpen, setIsViewExtrasOpen] = useState<boolean>(false);
  const [isMoreToolsOpen, setIsMoreToolsOpen] = useState<boolean>(false);
  const [pdfFallbackReason, setPdfFallbackReason] = useState<string | null>(
    initialNote?.pdfFallbackReason || null
  );
  const [isScannedPdf, setIsScannedPdf] = useState<boolean>(Boolean(initialNote?.isScannedPdf));
  const [bgIndexProgress, setBgIndexProgress] = useState<{ indexed: number; total: number } | null>(
    null
  );

  // 3차: 발췌 스티커에서 '원문 보기'로 돌아왔을 때 해당 문단 영역 하이라이트 상태
  const [sourceHighlightTarget, setSourceHighlightTarget] = useState<{
    pageNumber: number;
    pageId?: string;
    normRect?: { x: number; y: number; width: number; height: number };
    cropRect?: { x: number; y: number; width: number; height: number };
    excerptText?: string;
  } | null>(null);

  // 4차/5차: Apple Pencil / S Pen 전용 펜 우선 모드 (펜=필기 · 손가락=화면 이동 · 2손가락=이동/확대 · 햅틱)
  const isPalmRejectionEnabled = stylusOnlyMode;
  const setIsPalmRejectionEnabled = (next: boolean | ((prev: boolean) => boolean)) => {
    const resolved = typeof next === 'function' ? next(stylusOnlyMode) : next;
    setStylusOnlyMode(resolved);
  };
  const isPalmRejectionRef = useRef<boolean>(stylusOnlyMode);
  isPalmRejectionRef.current = stylusOnlyMode;
  const stylusAutoDetectedRef = useRef<boolean>(false);
  const activePointersRef = useRef<Map<number, ActivePointerPoint>>(new Map());
  const strokeStartTimeRef = useRef<number>(0);
  const multiTouchRef = useRef<{
    active: boolean;
    startAt: number;
    maxFingers: number;
    maxTravel: number;
    prevMid: { x: number; y: number } | null;
    startDist: number;
    startZoom: number;
    scrollNode: HTMLElement | null;
  }>({
    active: false,
    startAt: 0,
    maxFingers: 0,
    maxTravel: 0,
    prevMid: null,
    startDist: 0,
    startZoom: 1,
    scrollNode: null,
  });

  const initialPdfPages: PdfPageData[] = React.useMemo(() => {
    if (!isPdfMode) return [];
    if (initialNote) {
      return extractPdfPagesFromNote(initialNote);
    }
    return [];
  }, [initialNote, isPdfMode]);

  const [pdfPages, setPdfPages] = useState<PdfPageData[]>(initialPdfPages);

  const [title, setTitle] = useState<string>(
    initialNote?.title || (isPdfMode ? '새 PDF 문서.pdf' : '아이디어 캔버스 드로잉')
  );
  const initialTotalPages = isPdfMode ? Math.max(1, initialPdfPages.length || 3) : 2;
  const savedDocView = initialNote?.id ? uiPrefs?.documentViewMemory?.[initialNote.id] : undefined;
  const initialSessionPage =
    initialNote?.id && workspaceSession?.activeNoteId === initialNote.id
      ? workspaceSession.pdfPage
      : undefined;
  const initialPendingPage =
    pendingPdfTarget && (!pendingPdfTarget.noteId || pendingPdfTarget.noteId === initialNote?.id)
      ? pendingPdfTarget.pageNumber
      : undefined;
  const initialRestoredPage = Math.max(
    1,
    Math.min(
      initialTotalPages,
      initialPendingPage ||
        (initialNote?.lastReadPage && initialNote.lastReadPage > 1
          ? initialNote.lastReadPage
          : savedDocView?.page || initialSessionPage || initialNote?.lastReadPage || 1)
    )
  );
  const initialRestoredViewLayout: PdfViewLayout =
    savedDocView?.layout ||
    (initialNote?.id &&
    workspaceSession?.activeNoteId === initialNote.id &&
    workspaceSession.viewLayout
      ? workspaceSession.viewLayout
      : 'single');
  const initialRestoredZoom =
    typeof savedDocView?.zoom === 'number' && Number.isFinite(savedDocView.zoom)
      ? Math.max(0.6, Math.min(2.4, savedDocView.zoom))
      : initialNote?.id &&
        workspaceSession?.activeNoteId === initialNote.id &&
        typeof workspaceSession.zoom === 'number'
      ? Math.max(0.6, Math.min(2.4, workspaceSession.zoom))
      : 1.0;
  const initialRestoredScrollYRef = useRef<number>(
    typeof savedDocView?.scrollY === 'number' && Number.isFinite(savedDocView.scrollY)
      ? Math.max(0, savedDocView.scrollY)
      : initialNote?.id &&
        workspaceSession?.activeNoteId === initialNote.id &&
        typeof workspaceSession.scrollY === 'number'
      ? Math.max(0, workspaceSession.scrollY)
      : 0
  );
  const [currentPage, setCurrentPage] = useState<number>(initialRestoredPage);
  const [totalPages, setTotalPages] = useState<number>(initialTotalPages);
  const continuousPageLayoutsRef = useRef<Record<number, { y: number; height: number }>>({});
  const isProgrammaticScrollRef = useRef<boolean>(false);
  const [paperTemplate, setPaperTemplate] = useState<PaperTemplate>(
    initialNote?.paperTemplate || 'blank'
  );

  // 필기 스트로크 관리
  const [strokes, setStrokes] = useState<StrokeWithPage[]>(
    ((initialNote?.strokes as StrokeWithPage[]) || []).map((s) => ({
      ...s,
      pageIndex: s.pageIndex || 1,
    }))
  );
  const [currentStroke, setCurrentStroke] = useState<StrokeWithPage | null>(null);
  type WorkspaceUndoEntry = {
    strokes: StrokeWithPage[];
    textBoxes: FreeTextBox[];
    pdfHighlights?: PdfTextHighlightRect[];
    pageImages?: NoteImage[];
    label?: string;
  };
  const [undoStack, setUndoStack] = useState<WorkspaceUndoEntry[]>([]);
  const [redoStack, setRedoStack] = useState<WorkspaceUndoEntry[]>([]);

  // 툴박스 도구 설정 (Goodnotes / Notewise / Flexcil 블록 발췌 + 스탬프·먹칠·댓글 통합)
  const [activeTool, setActiveTool] = useState<WorkspaceToolId>(() =>
    penPrefs.isEraserActive
      ? 'eraser'
      : penPrefs.activeTool === 'highlighter'
      ? 'highlighter'
      : penPrefs.activeTool === 'fountain'
      ? 'fountain'
      : 'pen'
  );
  const [shapeType, setShapeType] = useState<'rect' | 'circle' | 'arrow' | 'line'>('rect');

  // 필기 도구 배치 모드 (고정 막대 기본값 <-> 원형 메뉴 전환 · 손잡이 좌/우 · 최근 두 도구 · 비교 계측)
  const [toolbarLayoutMode, setToolbarLayoutMode] = useState<ToolbarLayoutMode>('fixed');
  const toolbarLayoutModeRef = useRef<ToolbarLayoutMode>('fixed');
  toolbarLayoutModeRef.current = toolbarLayoutMode;
  const windowWidthRef = useRef<number>(windowWidth);
  windowWidthRef.current = windowWidth;
  const toolbarHandedness: ToolbarHandedness = penPrefs.radialHandedness;
  const setToolbarHandedness = (nextHand: ToolbarHandedness) =>
    setPenRadialHandednessAction(nextHand);
  const [radialMenuExpanded, setRadialMenuExpanded] = useState<boolean>(false);
  const [radialTriggerMode, setRadialTriggerMode] = useState<RadialTriggerMode>('screen_button');
  const [longPressRadialEnabled, setLongPressRadialEnabled] = useState<boolean>(false);
  const longPressRadialEnabledRef = useRef<boolean>(false);
  longPressRadialEnabledRef.current = longPressRadialEnabled;
  const radialLongPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [isToolbarComparisonOpen, setIsToolbarComparisonOpen] = useState<boolean>(false);
  const [isWritingToolLocked, setIsWritingToolLocked] = useState<boolean>(false);
  const [preferredPenTool, setPreferredPenTool] = useState<'fountain' | 'pen'>('fountain');
  const [recentTwoTools, setRecentTwoTools] = useState<[WorkspaceToolId, WorkspaceToolId]>([
    'fountain',
    'highlighter',
  ]);
  const [toolbarMetricsState, setToolbarMetricsState] = useState<ToolbarComparisonState>(() =>
    createEmptyToolbarComparisonState()
  );

  // PDF 보기 레이아웃 (단일 페이지 / 연속 세로 스크롤 / 양면 2페이지 나란히 보기)
  const [viewLayout, setViewLayout] = useState<PdfViewLayout>(initialRestoredViewLayout);
  const [overviewJumpInput, setOverviewJumpInput] = useState<string>('');
  const [lastExportArtifact, setLastExportArtifact] = useState<{
    kind: 'pdf' | 'png' | 'json';
    fileName: string;
    verifiedClean: boolean;
    redactionCount: number;
    pageCount: number;
  } | null>(null);

  // 워터마크 & 머리글·바닥글·페이지 번호 & 스탬프 & 먹칠 & 스레드 댓글 & 메타데이터 상태
  const [pdfWatermark, setPdfWatermark] = useState<PdfWatermarkConfig>(
    initialNote?.pdfWatermark || {
      enabled: false,
      text: '기밀 CONFIDENTIAL',
      opacity: 0.14,
      color: '#DC2626',
    }
  );
  const [pdfHeaderFooter, setPdfHeaderFooter] = useState<PdfHeaderFooterConfig>(
    initialNote?.pdfHeaderFooter || {
      enabled: false,
      headerText: '',
      footerText: '',
      showPageNumbers: true,
    }
  );
  const [pdfStamps, setPdfStamps] = useState<PdfStampItem[]>(initialNote?.pdfStamps || []);
  const [pdfRedactions, setPdfRedactions] = useState<PdfRedactionRect[]>(
    initialNote?.pdfRedactions || []
  );
  const [pdfComments, setPdfComments] = useState<PdfCommentThread[]>(
    initialNote?.pdfComments || []
  );
  const [pdfMeta, setPdfMeta] = useState<PdfDocumentMeta>(initialNote?.pdfMeta || {});
  const [pdfOutline, setPdfOutline] = useState<PdfOutlineItem[]>(initialNote?.pdfOutline || []);

  // 페이지 위 자유 이동·크기 조절 이미지 레이어 (Ctrl+V 클립보드 붙여넣기 / 드래그앤드롭 / 사진 추가)
  const [pageImages, setPageImages] = useState<NoteImage[]>(
    (initialNote?.images || []).map((img) => ({
      ...img,
      pageIndex: img.pageIndex || 1,
    }))
  );
  const pageImagesRef = useRef<NoteImage[]>(pageImages);
  pageImagesRef.current = pageImages;
  const [pageOverlays, setPageOverlays] = useState<PageOverlayItem[]>(
    initialNote?.pageOverlays || []
  );
  const [selectedPageImageId, setSelectedPageImageId] = useState<string | null>(null);
  const selectedPageImageIdRef = useRef<string | null>(null);
  selectedPageImageIdRef.current = selectedPageImageId;

  const STAMP_PRESETS = [
    { label: '승인 APPROVED', sublabel: 'STICKYCRAFT REVIEW', color: '#059669' },
    { label: '초안 DRAFT', sublabel: 'WORKING DOCUMENT', color: '#2563EB' },
    { label: '검토 완료 REVIEWED', sublabel: 'VERIFIED', color: '#7C3AED' },
    { label: '중요 IMPORTANT', sublabel: 'PRIORITY', color: '#D97706' },
    { label: '기밀 CONFIDENTIAL', sublabel: 'DO NOT DISTRIBUTE', color: '#DC2626' },
  ] as const;
  const [activeStampPresetIdx, setActiveStampPresetIdx] = useState<number>(0);
  const activeStampPresetRef = useRef(STAMP_PRESETS[0]);
  activeStampPresetRef.current = STAMP_PRESETS[activeStampPresetIdx] as any;

  // 민감정보 먹칠(Redaction) & 수정테이프(Whiteout) 드래그 상태
  const [redactDraftRect, setRedactDraftRect] = useState<{
    startX: number;
    startY: number;
    currentX: number;
    currentY: number;
  } | null>(null);
  const redactDraftRectRef = useRef(redactDraftRect);
  redactDraftRectRef.current = redactDraftRect;

  const [whiteoutDraftRect, setWhiteoutDraftRect] = useState<{
    startX: number;
    startY: number;
    currentX: number;
    currentY: number;
  } | null>(null);
  const whiteoutDraftRectRef = useRef(whiteoutDraftRect);
  whiteoutDraftRectRef.current = whiteoutDraftRect;
  const [selectedOverlayId, setSelectedOverlayId] = useState<string | null>(null);

  // Stage 2 전문가 모달 & 드로어 상태 (명령 팔레트 Ctrl+K, 워터마크, 서명/인감, 암호 해제, 속성/통계, PDF 비교, 댓글 드로어)
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [isWatermarkModalOpen, setIsWatermarkModalOpen] = useState(false);
  const [isSignatureModalOpen, setIsSignatureModalOpen] = useState(false);
  const [pendingPdfPasswordPrompt, setPendingPdfPasswordPrompt] = useState<{
    file: PdfInputSource;
    incorrect: boolean;
    errorMessage?: string;
    isLoading?: boolean;
  } | null>(null);
  const [isPropertiesModalOpen, setIsPropertiesModalOpen] = useState(false);
  const [isCompareModalOpen, setIsCompareModalOpen] = useState(false);
  const [isCommentsDrawerOpen, setIsCommentsDrawerOpen] = useState(false);
  const [activeCommentThreadId, setActiveCommentThreadId] = useState<string | null>(null);

  // 스키마 v2 Phase 2: 필기 레이어(111-113), 확장 여백(127), 본문 강조(126), 스냅·자각도기(115-116)
  const [layers, setLayers] = useState<StrokeLayer[]>(() => getEffectiveNoteLayers(initialNote));
  const layersRef = useRef<StrokeLayer[]>(layers);
  layersRef.current = layers;
  const [activeLayerId, setActiveLayerId] = useState<string>(
    initialNote?.activeLayerId || 'layer_main'
  );
  const activeLayerIdRef = useRef<string>(activeLayerId);
  activeLayerIdRef.current = activeLayerId;
  const [eraseActiveLayerOnly, setEraseActiveLayerOnly] = useState<boolean>(false);
  const eraseActiveLayerOnlyRef = useRef<boolean>(false);
  eraseActiveLayerOnlyRef.current = eraseActiveLayerOnly;
  const [pdfPageMargins, setPdfPageMargins] = useState<Record<number, PdfPageMarginConfig>>(
    initialNote?.pdfPageMargins || {}
  );
  const [pdfHighlights, setPdfHighlights] = useState<PdfTextHighlightRect[]>(
    initialNote?.pdfHighlights || []
  );
  const pdfHighlightsRef = useRef<PdfTextHighlightRect[]>(pdfHighlights);
  pdfHighlightsRef.current = pdfHighlights;
  const pageRotationsRef = useRef<Record<number, number>>(initialNote?.pageRotations || {});
  const hiddenLayerIdsRef = useRef<Set<string>>(new Set());
  const effectivePageGeoRef = useRef({
    totalWidth: 720,
    totalHeight: 1018,
  });
  const [snapStrength, setSnapStrength] = useState<CanvasSnapStrength>(
    initialNote?.snapStrength || 'light'
  );
  const snapStrengthRef = useRef<CanvasSnapStrength>(snapStrength);
  snapStrengthRef.current = snapStrength;
  const [isLayersPanelOpen, setIsLayersPanelOpen] = useState<boolean>(false);
  const [isMarginPanelOpen, setIsMarginPanelOpen] = useState<boolean>(false);
  const [isRulerGuideOpen, setIsRulerGuideOpen] = useState<boolean>(false);
  const [rulerAngleDeg, setRulerAngleDeg] = useState<number>(0);

  // Flexcil / LiquidText 스타일 PDF 블록 지정 캡처 & 복사 / 노트로 보내기 상태
  const [snippetDraftRect, setSnippetDraftRect] = useState<{
    startX: number;
    startY: number;
    currentX: number;
    currentY: number;
  } | null>(null);
  const snippetDraftRectRef = useRef(snippetDraftRect);
  snippetDraftRectRef.current = snippetDraftRect;
  const [capturedBlockRect, setCapturedBlockRect] = useState<BlockRect | null>(null);
  const [capturedBlockResult, setCapturedBlockResult] = useState<CapturedBlockResult | null>(null);
  const capturedBlockRectRef = useRef<BlockRect | null>(null);
  capturedBlockRectRef.current = capturedBlockRect;
  const capturedBlockResultRef = useRef<CapturedBlockResult | null>(null);
  capturedBlockResultRef.current = capturedBlockResult;
  const captureSeqRef = useRef<number>(0);
  const pendingCaptureRef = useRef<{
    seq: number;
    promise: Promise<CapturedBlockResult | null>;
  } | null>(null);
  const isResolvingCaptureActionRef = useRef<boolean>(false);
  const [isAppendNotePickerOpen, setIsAppendNotePickerOpen] = useState(false);

  // Flexcil / Samsung Notes 스타일 분할 화면 사이드 노트 상태
  const [isSideNoteOpen, setIsSideNoteOpen] = useState(false);
  const [sideLinkedNoteId, setSideLinkedNoteId] = useState<string | null>(null);
  const [sideNoteTitle, setSideNoteTitle] = useState<string>(
    `${(initialNote?.title || 'PDF 문서').replace(/\.pdf$/i, '')} 요약 노트`
  );
  const [sideNoteContent, setSideNoteContent] = useState<string>('');
  const [sideNoteSnippets, setSideNoteSnippets] = useState<SideNoteSnippetItem[]>([]);

  // 데스크톱 Spacebar 꾹 누르기 임시 손바닥 스크롤 상태
  const [isSpacePanning, setIsSpacePanning] = useState(false);
  const isSpacePanRef = useRef(false);

  // Goodnotes 6 시그니처: 프레젠테이션 레이저 포인터 상태
  const [laserPoint, setLaserPoint] = useState<{ x: number; y: number } | null>(null);
  const [laserTrail, setLaserTrail] = useState<{ x: number; y: number }[]>([]);
  const laserFadeTimerRef = useRef<any>(null);

  // Goodnotes / Flexcil 시그니처: 페이지별 90도 회전 각도 (0, 90, 180, 270)
  const [pageRotations, setPageRotations] = useState<Record<number, number>>(initialNote?.pageRotations || {});

  const handleRotateCurrentPage = () => {
    setPageRotations((prev) => {
      const cur = prev[currentPage] || 0;
      const next = (cur + 90) % 360;
      setExportToastMessage(`🔄 페이지 ${currentPage} 회전: ${next}°`);
      setTimeout(() => setExportToastMessage(null), 1500);
      return { ...prev, [currentPage]: next };
    });
  };

  // 직사각형 영역 선택 도구 상태 (직관적인 Rectangular Marquee Selection)
  const [selectedStrokeIds, setSelectedStrokeIds] = useState<string[]>([]);
  const [selectedLassoTextIds, setSelectedLassoTextIds] = useState<string[]>([]);
  const [selectedLassoImageIds, setSelectedLassoImageIds] = useState<string[]>([]);
  const selectedLassoTextIdsRef = useRef<string[]>([]);
  selectedLassoTextIdsRef.current = selectedLassoTextIds;
  const selectedLassoImageIdsRef = useRef<string[]>([]);
  selectedLassoImageIdsRef.current = selectedLassoImageIds;
  const [selectionRect, setSelectionRect] = useState<{
    startX: number;
    startY: number;
    currentX: number;
    currentY: number;
  } | null>(null);
  const [isDraggingSelection, setIsDraggingSelection] = useState(false);
  const lassoDragStartRef = useRef<{ x: number; y: number } | null>(null);
  const [selectionBBox, setSelectionBBox] = useState<{
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
  } | null>(null);
  const [lastShapeCorrection, setLastShapeCorrection] = useState<{
    strokeId: string;
    rawStroke: StrokeWithPage;
    label: string;
    angleDeg?: number;
  } | null>(null);

  // 책갈피 / 즐겨찾기 페이지 (Notewise / Flexcil 북마크)
  const [bookmarkedPages, setBookmarkedPages] = useState<number[]>(
    initialNote?.bookmarkedPages && initialNote.bookmarkedPages.length > 0
      ? initialNote.bookmarkedPages
      : [1]
  );
  const [thumbnailFilter, setThumbnailFilter] = useState<'all' | 'bookmarks' | 'outline'>('all');

  // 화면 배율 및 전체화면 (Zoom Level & Fullscreen Mode)
  const [zoomLevel, setZoomLevel] = useState<number>(initialRestoredZoom);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // 지우개 자동 복귀 & 공용 영구 펜 설정 파생 상태 (즐겨찾기 슬롯 <-> 현재 작업 펜 완전 격리)
  const autoDeselectEraser = penPrefs.eraserAutoDeselect;
  const eraserRadius = penPrefs.eraserRadius;
  const eraserMode = penPrefs.eraserMode;
  const eraseHighlighterOnly = penPrefs.eraseHighlighterOnly;

  const toWorkspaceInkTool = (t: SharedPenToolKind): 'fountain' | 'pen' | 'highlighter' =>
    t === 'highlighter' ? 'highlighter' : t === 'fountain' ? 'fountain' : 'pen';
  const activeInkTool: 'fountain' | 'pen' | 'highlighter' =
    activeTool === 'fountain' || activeTool === 'pen' || activeTool === 'highlighter'
      ? activeTool
      : toWorkspaceInkTool(penPrefs.activeTool);
  const activeWorkingPen = getActivePenWorkingSetting(penPrefs);
  const strokeColor = activeWorkingPen.color;
  const strokeWidth = activeWorkingPen.width;
  const isSlotModified = isWorkingDifferentFromActiveSlot(penPrefs);

  const [activePenPopover, setActivePenPopover] = useState<'color' | 'thickness' | 'eraser' | null>(null);
  const isColorPickerOpen = activePenPopover === 'color';
  const setIsColorPickerOpen = (next: boolean | ((prev: boolean) => boolean)) =>
    setActivePenPopover((prev) =>
      typeof next === 'function' ? (next(prev === 'color') ? 'color' : null) : next ? 'color' : null
    );
  const [editingPresetIndex, setEditingPresetIndex] = useState<number | null>(null);

  // 스마트 도형 자동 보정 (Snap to Shape - Goodnotes / Notewise 시그니처)
  const [autoSnapShape, setAutoSnapShape] = useState<boolean>(true);
  const autoSnapShapeRef = useRef(autoSnapShape);
  autoSnapShapeRef.current = autoSnapShape;

  // 야간 모드 / 다크 모드 (PDF & 캔버스 눈부심 방지 읽기 모드)
  const [isNightMode, setIsNightMode] = useState<boolean>(false);

  // 페이지별 개별 속지 템플릿 및 새 페이지 양식 추가 모달
  const [pageTemplates, setPageTemplates] = useState<Record<number, PaperTemplate>>(
    initialNote?.pageTemplates || {}
  );
  const [isAddPageTemplateModalOpen, setIsAddPageTemplateModalOpen] = useState(false);

  // 자유 텍스트 상자 (Goodnotes / Notewise 탭하여 입력)
  const [textBoxes, setTextBoxes] = useState<FreeTextBox[]>(initialNote?.textBoxes || []);
  const [selectedTextBoxId, setSelectedTextBoxId] = useState<string | null>(null);
  const justCreatedTextBoxAtRef = useRef<number>(0);
  const [defaultTextFontSize, setDefaultTextFontSize] = useState<number>(18);
  const [defaultTextFontFamily, setDefaultTextFontFamily] = useState<TextFontFamilyId>('system');
  const defaultTextFontFamilyRef = useRef<TextFontFamilyId>('system');
  defaultTextFontFamilyRef.current = defaultTextFontFamily;

  // 문서 내 단어 검색 (In-Document Search & Navigator)
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeSearchIndex, setActiveSearchIndex] = useState<number>(0);

  // 속지 템플릿 변경 팝오버 & 적용 범위 ('현재 쪽' | '이후 새 쪽' | '전체 쪽')
  const [isTemplateMenuOpen, setIsTemplateMenuOpen] = useState(false);
  const [templateScope, setTemplateScope] = useState<'current' | 'future' | 'all'>('current');
  const [marginUndoStack, setMarginUndoStack] = useState<Array<Record<number, PdfPageMarginConfig>>>([]);

  // 음성 녹음 및 오디오 플레이어 독
  const [isRecording, setIsRecording] = useState(false);
  const [recordStopRequestCount, setRecordStopRequestCount] = useState(0);
  const [sessionOnlyRetryTick, setSessionOnlyRetryTick] = useState(0);
  const [audioNotes, setAudioNotes] = useState<AudioNote[]>(initialNote?.audioNotes || []);
  const [isAudioDockOpen, setIsAudioDockOpen] = useState(false);

  // 썸네일 오버뷰 서랍
  const [isOverviewOpen, setIsOverviewOpen] = useState(false);

  // 벤치마크 편의성: 공유 및 내보내기 모달
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [exportToastMessage, setExportToastMessage] = useState<string | null>(null);

  // 벤치마크 편의성: 페이지 직접 점프 모달
  const [isPageJumpModalOpen, setIsPageJumpModalOpen] = useState(false);
  const [jumpPageInput, setJumpPageInput] = useState('');

  // 지우개 Refs (PanResponder/Web 클로저 동기화)
  const eraserRadiusRef = useRef(eraserRadius);
  eraserRadiusRef.current = eraserRadius;
  const eraserModeRef = useRef<'stroke' | 'standard'>(eraserMode);
  eraserModeRef.current = eraserMode;
  const eraseHighlighterOnlyRef = useRef(eraseHighlighterOnly);
  eraseHighlighterOnlyRef.current = eraseHighlighterOnly;

  // 즐겨찾기 / 일반 도구 / 색상 / 굵기 / 지우개 공용 핸들러
  const [highlighterPdfMode, setHighlighterPdfMode] = useState<'freehand' | 'text_line'>('freehand');
  const highlighterPdfModeRef = useRef<'freehand' | 'text_line'>('freehand');
  highlighterPdfModeRef.current = highlighterPdfMode;

  const handleSelectFavoriteSlot = (slotId: string) => {
    const slot = penPrefs.favoritePens.find((s) => s.id === slotId);
    if (!slot) return;
    applyPenFavoriteSlotAction(slotId);
    setActiveTool(toWorkspaceInkTool(slot.tool));
    setActivePenPopover(null);
    setIsMoreToolsOpen(false);
    if (toolbarLayoutModeRef.current === 'radial') {
      setRadialMenuExpanded(false);
    }
  };

  const handleSelectGeneralTool = (tool: WorkspaceToolId) => {
    if (tool === 'eraser') {
      togglePenEraserAction(true);
      setActiveTool('eraser');
      setActivePenPopover(null);
      if (toolbarLayoutModeRef.current === 'radial') {
        setRadialMenuExpanded(false);
      }
      return;
    }
    if (tool === 'fountain' || tool === 'pen' || tool === 'highlighter') {
      selectPenWorkingToolAction(tool);
      setActiveTool(tool);
      setActivePenPopover(null);
      if (toolbarLayoutModeRef.current === 'radial') {
        setRadialMenuExpanded(false);
      }
      return;
    }
    if (activeTool === 'eraser') {
      togglePenEraserAction(false);
    }
    setActiveTool(tool);
    setActivePenPopover(null);
    if (toolbarLayoutModeRef.current === 'radial') {
      setRadialMenuExpanded(false);
    }
  };

  const lastPenSnap = penPrefs.lastPenSnapshot;
  const lastPenToolLabel = getToolDisplayLabel(toWorkspaceInkTool(lastPenSnap?.tool || penPrefs.activeTool));
  const lastPenSummary = `${lastPenToolLabel} ${lastPenSnap?.width ?? strokeWidth}px`;

  const handleExitEraserToLastPen = () => {
    togglePenEraserAction(false);
    const restoredTool = toWorkspaceInkTool(useNoteStore.getState().penPrefs.activeTool);
    setActiveTool(restoredTool);
    setActivePenPopover(null);
    if (toolbarLayoutModeRef.current === 'radial') {
      setRadialMenuExpanded(false);
    }
  };

  const handleToggleEraseHighlighterOnly = () => {
    const next = !eraseHighlighterOnly;
    updatePenEraserPrefsAction({ eraseHighlighterOnly: next });
    setExportToastMessage(
      next
        ? '🖍️ 형광펜만 지우기 모드 (일반 펜 글씨 보호)'
        : '🧹 전체 필기 지우기 모드'
    );
    setTimeout(() => setExportToastMessage(null), 1800);
  };

  const handleToggleEraserTool = () => {
    if (activeTool === 'eraser') {
      handleExitEraserToLastPen();
      return;
    }
    togglePenEraserAction(true);
    setActiveTool('eraser');
    setActivePenPopover(null);
    if (toolbarLayoutModeRef.current === 'radial') {
      setRadialMenuExpanded(false);
    }
  };

  const handleSelectPenColor = (color: string) => {
    if (isWritingToolLocked) {
      setExportToastMessage('🔒 도구 잠금 상태입니다 — 잠금 해제 후 색상을 변경하세요.');
      setTimeout(() => setExportToastMessage(null), 1600);
      return;
    }
    // 지우개 중 색상 선택으로 실수 필기 전환 금지: 펜 슬롯 또는 직전 펜 복귀로만 필기 복귀
    if (activeTool === 'eraser') {
      setActivePenPopover('eraser');
      setExportToastMessage('🧹 지우개 사용 중입니다. 다시 쓰려면 펜 슬롯 또는 [직전 펜 복귀]를 누르세요.');
      setTimeout(() => setExportToastMessage(null), 1800);
      return;
    }
    setPenWorkingColorAction(color);
    // 고정 막대에서는 선택 후 팝오버를 닫고, 원형 메뉴에서는 색상·굵기 연속 조정을 위해 메뉴를 열어둠
    if (toolbarLayoutModeRef.current === 'fixed') {
      setActivePenPopover(null);
    }
  };

  const handleSelectPenWidth = (w: number) => {
    if (isWritingToolLocked) {
      setExportToastMessage('🔒 도구 잠금 상태입니다 — 잠금 해제 후 굵기를 변경하세요.');
      setTimeout(() => setExportToastMessage(null), 1600);
      return;
    }
    if (activeTool === 'eraser') {
      setActivePenPopover('eraser');
      setExportToastMessage('🧹 지우개 사용 중입니다. 다시 쓰려면 펜 슬롯 또는 [직전 펜 복귀]를 누르세요.');
      setTimeout(() => setExportToastMessage(null), 1800);
      return;
    }
    setPenWorkingWidthAction(w);
  };

  const handleSaveCurrentPenToSlot = (slotId?: string) => {
    const targetId = slotId || penPrefs.activeSlotId || penPrefs.favoritePens[0]?.id;
    if (!targetId) return;
    savePenWorkingToSlotAction(targetId);
    const slot = useNoteStore.getState().penPrefs.favoritePens.find((s) => s.id === targetId);
    setActivePenPopover(null);
    setExportToastMessage(
      `📌 현재 설정(${getToolDisplayLabel(activeInkTool)} ${strokeWidth}px)을 '${slot?.label || '즐겨찾기'}' 슬롯에 저장했습니다.`
    );
    setTimeout(() => setExportToastMessage(null), 2000);
  };

  const penActionsRef = useRef({
    selectSlot: handleSelectFavoriteSlot,
    toggleEraser: handleToggleEraserTool,
    exitEraserToPen: handleExitEraserToLastPen,
    favoritePens: penPrefs.favoritePens,
  });
  penActionsRef.current = {
    selectSlot: handleSelectFavoriteSlot,
    toggleEraser: handleToggleEraserTool,
    exitEraserToPen: handleExitEraserToLastPen,
    favoritePens: penPrefs.favoritePens,
  };

  // 벤치마크 편의성: 펜 팁 스타일 (만년필 vs 펜)
  const [penType, setPenType] = useState<'fountain' | 'pen'>('fountain');

  // 실시간 PDF 페이지 데이터 기반 activeDocument 생성 (업로드/새 문서/병합/분할 100% 반영)
  const activeDocument = React.useMemo(() => {
    if (!isPdfMode) return null;
    if (pdfPages.length > 0) {
      return {
        id: activeNoteId || 'custom-pdf',
        name: title || 'PDF 문서.pdf',
        pages: pdfPages.map((p, idx) => ({
          pageNumber: idx + 1,
          title: p.title,
          subtitle: p.subtitle || (p.sourcePdfName ? `원본: ${p.sourcePdfName}` : ''),
          content: p.content,
        })),
      };
    }
    if (initialNote) {
      return getSampleDocumentForNote(initialNote.title, initialNote.pdfName);
    }
    return null;
  }, [isPdfMode, pdfPages, activeNoteId, title, initialNote]);

  // 캔버스 크기 및 스크롤 뷰 참조 (손바닥 도구 Grab-to-Scroll 지원)
  const pageContainerRef = useRef<View>(null);
  const canvasScrollRef = useRef<ScrollView>(null);
  const scrollOffsetRef = useRef({ x: 0, y: 0 });
  const handInertiaRafRef = useRef<number | null>(null);
  const [isHandPanning, setIsHandPanning] = useState(false);
  const [pageLayout, setPageLayout] = useState({ width: 720, height: 1018 });

  useEffect(() => {
    return () => {
      stopWritingScratch();
      if (handInertiaRafRef.current !== null && typeof cancelAnimationFrame !== 'undefined') {
        cancelAnimationFrame(handInertiaRafRef.current);
      }
      if (rafStrokeIdRef.current !== null && typeof cancelAnimationFrame !== 'undefined') {
        cancelAnimationFrame(rafStrokeIdRef.current);
      }
    };
  }, []);

  // PanResponder 및 Web 이벤트 클로저 버그 해결을 위한 최신 상태 Mutable Refs
  const activeToolRef = useRef(activeTool);
  activeToolRef.current = activeTool;

  const writingSoundEnabledRef = useRef(writingSoundEnabled);
  writingSoundEnabledRef.current = writingSoundEnabled;

  const shapeTypeRef = useRef(shapeType);
  shapeTypeRef.current = shapeType;

  const strokeColorRef = useRef(strokeColor);
  strokeColorRef.current = strokeColor;

  const strokeWidthRef = useRef(strokeWidth);
  strokeWidthRef.current = strokeWidth;

  const currentPageRef = useRef(currentPage);
  currentPageRef.current = currentPage;

  // 페이지 이동 버튼, 쪽 번호 입력, 연속 스크롤, 발췌 패널 열림 등 모든 경로에서 동일한 기준으로 현재 읽는 쪽을 기록
  const commitReadingPage = React.useCallback(
    (
      nextPageOrUpdater: number | ((prev: number) => number),
      options?: { fromScroll?: boolean }
    ): number => {
      const prevPage = currentPageRef.current || 1;
      const rawNext =
        typeof nextPageOrUpdater === 'function'
          ? nextPageOrUpdater(prevPage)
          : nextPageOrUpdater;
      const maxPage = Math.max(1, totalPages, pdfPages.length || 1);
      const clamped = Math.max(1, Math.min(maxPage, Math.round(rawNext || 1)));
      currentPageRef.current = clamped;
      setCurrentPage(clamped);

      if (!options?.fromScroll && clamped > prevPage) {
        setToolbarMetricsState((prev) =>
          recordToolbarWorkflowAction(prev, {
            mode: toolbarLayoutModeRef.current,
            actionType: 'next_page',
            viewportWidth: windowWidthRef.current,
          })
        );
      }

      if (isPdfMode && !isPdfLauncherOpen) {
        const noteId = activeNoteIdRef.current || initialNote?.id || '';
        if (noteId) {
          const curY = Math.round(scrollOffsetRef.current.y || 0);
          saveWorkspaceSession({
            activeNoteId: noteId,
            activeEditorType: 'pdf',
            pdfPage: clamped,
            zoom: zoomLevel,
            scrollY: curY,
            viewLayout,
          });
          saveDocumentViewState(noteId, {
            page: clamped,
            zoom: zoomLevel,
            scrollY: curY,
            layout: viewLayout,
          });
        }
      }

      if (!options?.fromScroll && viewLayout === 'continuous') {
        const box = continuousPageLayoutsRef.current[clamped];
        const fallbackY = Math.max(
          0,
          (clamped - 1) * ((pageLayout.height || 1018) * zoomLevel + 28)
        );
        const targetY = box ? box.y : fallbackY;
        isProgrammaticScrollRef.current = true;
        scrollOffsetRef.current = { x: scrollOffsetRef.current.x, y: targetY };
        canvasScrollRef.current?.scrollTo({
          x: scrollOffsetRef.current.x,
          y: targetY,
          animated: false,
        });
        setTimeout(() => {
          isProgrammaticScrollRef.current = false;
        }, 120);
      }

      return clamped;
    },
    [
      totalPages,
      pdfPages.length,
      isPdfMode,
      isPdfLauncherOpen,
      initialNote?.id,
      saveWorkspaceSession,
      saveDocumentViewState,
      viewLayout,
      pageLayout.height,
      zoomLevel,
    ]
  );

  const handleSwitchViewLayout = React.useCallback(
    (nextLayout: PdfViewLayout) => {
      const anchorPage = currentPageRef.current || 1;
      const prevZoom = zoomLevelRef.current || 1;
      const prevY = Math.max(0, scrollOffsetRef.current.y || 0);
      setPdfWorkspaceTab('annotate');
      setViewLayout(nextLayout);
      const noteId = activeNoteIdRef.current || initialNote?.id || '';
      if (noteId && isPdfMode && !isPdfLauncherOpen) {
        saveDocumentViewState(noteId, {
          page: anchorPage,
          zoom: prevZoom,
          scrollY: Math.round(prevY),
          layout: nextLayout,
        });
      }
      setTimeout(() => {
        isProgrammaticScrollRef.current = true;
        if (nextLayout === 'continuous') {
          const box = continuousPageLayoutsRef.current[anchorPage];
          const fallbackY = Math.max(
            0,
            (anchorPage - 1) * ((pageLayout.height || 1018) * prevZoom + 28)
          );
          const targetY = box ? box.y : fallbackY;
          scrollOffsetRef.current = { x: 0, y: targetY };
          canvasScrollRef.current?.scrollTo({ x: 0, y: targetY, animated: false });
        } else {
          // Preserve relative vertical position inside page when leaving continuous or switching single/two-up
          const pageStartY =
            continuousPageLayoutsRef.current[anchorPage]?.y ??
            Math.max(0, (anchorPage - 1) * ((pageLayout.height || 1018) * prevZoom + 28));
          const inPageY = viewLayout === 'continuous' ? Math.max(0, prevY - pageStartY) : prevY;
          scrollOffsetRef.current = { x: 0, y: inPageY };
          canvasScrollRef.current?.scrollTo({ x: 0, y: inPageY, animated: false });
        }
        setTimeout(() => {
          isProgrammaticScrollRef.current = false;
        }, 120);
      }, 40);
    },
    [initialNote?.id, isPdfMode, isPdfLauncherOpen, pageLayout.height, saveDocumentViewState, viewLayout]
  );

  useEffect(() => {
    if (!isPdfMode || isPdfLauncherOpen) return;
    if (initialRestoredScrollYRef.current > 0) {
      const y = initialRestoredScrollYRef.current;
      initialRestoredScrollYRef.current = 0;
      const timer = setTimeout(() => {
        isProgrammaticScrollRef.current = true;
        scrollOffsetRef.current = { x: scrollOffsetRef.current.x, y };
        canvasScrollRef.current?.scrollTo({ x: scrollOffsetRef.current.x, y, animated: false });
        setTimeout(() => {
          isProgrammaticScrollRef.current = false;
        }, 120);
      }, 90);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [isPdfMode, isPdfLauncherOpen]);

  useEffect(() => {
    if (!isPdfMode || isPdfLauncherOpen) return;
    const noteId = activeNoteIdRef.current || activeNoteId || initialNote?.id || '';
    if (!noteId) return;
    const maxPage = Math.max(1, totalPages, pdfPages.length || 1);
    const clamped = Math.max(1, Math.min(maxPage, currentPage));
    const curY = Math.round(scrollOffsetRef.current.y || 0);
    saveWorkspaceSession({
      activeNoteId: noteId,
      activeEditorType: 'pdf',
      pdfPage: clamped,
      zoom: zoomLevel,
      scrollY: curY,
      viewLayout,
    });
    saveDocumentViewState(noteId, {
      page: clamped,
      zoom: zoomLevel,
      scrollY: curY,
      layout: viewLayout,
    });
  }, [
    isPdfMode,
    isPdfLauncherOpen,
    activeNoteId,
    initialNote?.id,
    currentPage,
    totalPages,
    pdfPages.length,
    zoomLevel,
    viewLayout,
    saveWorkspaceSession,
    saveDocumentViewState,
  ]);

  const strokesRef = useRef<StrokeWithPage[]>(strokes);
  strokesRef.current = strokes;

  const textBoxesRef = useRef<FreeTextBox[]>(textBoxes);
  textBoxesRef.current = textBoxes;
  const lastTextUndoAtRef = useRef<number>(0);

  const undoStackRef = useRef<WorkspaceUndoEntry[]>(undoStack);
  undoStackRef.current = undoStack;

  const redoStackRef = useRef<WorkspaceUndoEntry[]>(redoStack);
  redoStackRef.current = redoStack;

  const selectionBBoxRef = useRef(selectionBBox);
  selectionBBoxRef.current = selectionBBox;

  const selectedStrokeIdsRef = useRef(selectedStrokeIds);
  selectedStrokeIdsRef.current = selectedStrokeIds;

  const autoDeselectEraserRef = useRef(autoDeselectEraser);
  autoDeselectEraserRef.current = autoDeselectEraser;

  const zoomLevelRef = useRef(zoomLevel);
  zoomLevelRef.current = zoomLevel;

  const selectionRectRef = useRef(selectionRect);
  selectionRectRef.current = selectionRect;

  const dragStartStrokesRef = useRef<StrokeWithPage[]>([]);
  const hasErasedInThisDragRef = useRef(false);
  const isErasingRef = useRef(false);
  const currentStrokeRef = useRef<StrokeWithPage | null>(null);
  const rafStrokeIdRef = useRef<number | null>(null);
  const lastDrawPointRef = useRef<{ x: number; y: number } | null>(null);

  // 스타일러스 지우개 전환 & 두 손가락 확대/축소 제스처 Refs
  const lastDrawingToolRef = useRef<'fountain' | 'pen' | 'highlighter'>('fountain');
  const tempStylusEraserRef = useRef<boolean>(false);
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef<number>(1.0);

  const prevTrackedToolRef = useRef<WorkspaceToolId>(activeTool);
  useEffect(() => {
    if (activeTool === 'fountain' || activeTool === 'pen' || activeTool === 'highlighter') {
      lastDrawingToolRef.current = activeTool;
    }
    if (activeTool === 'fountain' || activeTool === 'pen') {
      setPreferredPenTool(activeTool);
    }
    if (activeTool !== 'eraser' && penPrefs.isEraserActive) {
      togglePenEraserAction(false);
    }
    if (prevTrackedToolRef.current !== activeTool) {
      prevTrackedToolRef.current = activeTool;
      setRecentTwoTools((prev) => getNextRecentToolsPair(prev, activeTool));
      setToolbarMetricsState((prev) =>
        recordToolbarWorkflowAction(prev, {
          mode: toolbarLayoutModeRef.current,
          actionType: 'tool_switch',
          toTool: activeTool,
          viewportWidth: windowWidthRef.current,
        })
      );
    }
  }, [activeTool, penPrefs.isEraserActive, togglePenEraserAction]);

  const handleSwapRecentTwoTools = () => {
    const targetTool =
      recentTwoTools[1] !== activeTool ? recentTwoTools[1] : recentTwoTools[0];
    handleSelectGeneralTool(targetTool);
    setExportToastMessage(`🔁 '${getToolDisplayLabel(targetTool)}' 도구로 즉시 전환했습니다.`);
    setTimeout(() => setExportToastMessage(null), 1500);
  };

  const handleSwitchToolbarMode = (nextMode: ToolbarLayoutMode) => {
    setToolbarLayoutMode(nextMode);
    if (nextMode === 'radial') {
      setRadialMenuExpanded(true);
      setIsMoreToolsOpen(false);
    } else {
      setRadialMenuExpanded(false);
    }
    setExportToastMessage(
      nextMode === 'radial'
        ? '🎡 원형 빠른 도구 모드로 전환되었습니다 (한 손 사용)'
        : '📏 고정 도구 막대(기본)로 복귀했습니다.'
    );
    setTimeout(() => setExportToastMessage(null), 1800);
  };

  const handleToggleWritingToolLock = () => {
    setIsWritingToolLocked((prev) => {
      const next = !prev;
      setExportToastMessage(
        next ? '🔒 도구 잠금 ON — 실수로 굵기/색상이 바뀌지 않습니다.' : '🔓 도구 잠금 해제됨'
      );
      setTimeout(() => setExportToastMessage(null), 1800);
      return next;
    });
  };

  // 실행 취소/다시 실행 최대 저장 깊이 (메모리 누수 원천 차단)
  const MAX_UNDO_DEPTH = 35;
  const pushUndoSnapshot = (
    snapshot: StrokeWithPage[] = strokesRef.current,
    tbSnapshot: FreeTextBox[] = textBoxesRef.current,
    label?: string
  ) => {
    const entry: WorkspaceUndoEntry = {
      strokes: snapshot,
      textBoxes: tbSnapshot.map((tb) => ({
        ...tb,
        spans: tb.spans ? tb.spans.map((s) => ({ ...s })) : undefined,
      })),
      pdfHighlights: pdfHighlightsRef.current.map((h) => ({ ...h })),
      pageImages: pageImagesRef.current.map((img) => ({ ...img })),
      label,
    };
    const nextUndo = [...undoStackRef.current, entry].slice(-MAX_UNDO_DEPTH);
    undoStackRef.current = nextUndo;
    redoStackRef.current = [];
    setUndoStack(nextUndo);
    setRedoStack([]);
  };

  // 현재 문서를 즉시 스토어에 반영하고 노트 고유 ID를 보장하는 헬퍼 (자동 저장 및 발췌 스티커 원문 링크 생성 공용)
  const persistCurrentDocumentState = React.useCallback(
    (snap?: {
      title: string;
      strokes: StrokeWithPage[];
      paperTemplate: PaperTemplate;
      audioNotes: AudioNote[];
      textBoxes: FreeTextBox[];
      pageImages: NoteImage[];
      pageOverlays?: PageOverlayItem[];
      pdfPages: PdfPageData[];
      pdfWatermark: PdfWatermarkConfig;
      pdfHeaderFooter: PdfHeaderFooterConfig;
      pdfStamps: PdfStampItem[];
      pdfRedactions: PdfRedactionRect[];
      pdfComments: PdfCommentThread[];
      pdfMeta: PdfDocumentMeta;
      pdfOutline?: PdfOutlineItem[];
      bookmarkedPages: number[];
      pageTemplates: Record<number, PaperTemplate>;
      pageRotations: Record<number, number>;
      totalPages: number;
      lastReadPage: number;
      pdfFallbackReason?: string | null;
      isScannedPdf?: boolean;
    }): string => {
      const s = snap || {
        title,
        strokes: strokesRef.current,
        paperTemplate,
        audioNotes,
        textBoxes,
        pageImages,
        pageOverlays,
        pdfPages,
        pdfWatermark,
        pdfHeaderFooter,
        pdfStamps,
        pdfRedactions,
        pdfComments,
        pdfMeta,
        pdfOutline,
        bookmarkedPages,
        pageTemplates,
        pageRotations,
        totalPages,
        lastReadPage: currentPageRef.current,
        pdfFallbackReason,
        isScannedPdf,
      };
      const resolvedOutline = s.pdfOutline !== undefined ? s.pdfOutline : pdfOutline;
      const finalTitle = s.title.trim() || (isPdfMode ? 'PDF 문서.pdf' : '손글씨 캔버스');
      const normalizedPdfPages = isPdfMode
        ? s.pdfPages.map((p, idx) => ({ ...p, pageNumber: idx + 1 }))
        : undefined;
      const safeFirstPageSummary =
        isPdfMode && normalizedPdfPages && normalizedPdfPages[0]
          ? getUnredactedPdfPageText(
              normalizedPdfPages[0],
              1,
              s.pdfRedactions,
              s.pageOverlays,
              pageLayout.width || 720,
              pageLayout.height || 1018
            ).content.slice(0, 180)
          : '';
      const pdfContentSummary =
        safeFirstPageSummary || `[PDF 문서 첨부] ${finalTitle} (총 ${s.totalPages}페이지)`;

      if (activeNoteIdRef.current) {
        updateNote(activeNoteIdRef.current, {
          title: finalTitle,
          pdfDocUid: pdfDocUidRef.current,
          ...(isPdfMode ? { content: pdfContentSummary } : {}),
          strokes: s.strokes,
          paperTemplate: s.paperTemplate,
          audioNotes: s.audioNotes,
          textBoxes: s.textBoxes,
          images: s.pageImages,
          ...(s.pageOverlays && s.pageOverlays.length > 0 ? { pageOverlays: s.pageOverlays } : {}),
          noteType: isPdfMode ? 'pdf' : 'canvas',
          pdfName: isPdfMode ? finalTitle : undefined,
          pdfPages: normalizedPdfPages,
          pdfWatermark: s.pdfWatermark,
          pdfHeaderFooter: s.pdfHeaderFooter,
          pdfStamps: s.pdfStamps,
          pdfRedactions: s.pdfRedactions,
          pdfComments: s.pdfComments,
          pdfMeta: s.pdfMeta,
          pdfOutline: resolvedOutline,
          bookmarkedPages: s.bookmarkedPages,
          pageTemplates: s.pageTemplates,
          pageRotations: s.pageRotations,
          totalPages: s.totalPages,
          lastReadPage: s.lastReadPage,
          pdfFallbackReason: s.pdfFallbackReason || undefined,
          isScannedPdf: Boolean(s.isScannedPdf),
          layers,
          activeLayerId,
          pdfPageMargins,
          pdfHighlights,
          snapStrength,
        });
        if (isPdfMode) {
          saveWorkspaceSession({
            activeNoteId: activeNoteIdRef.current,
            activeEditorType: 'pdf',
            pdfPage: Math.max(1, s.lastReadPage || currentPageRef.current || 1),
          });
        }
        return activeNoteIdRef.current;
      }

      const createdId = addNote({
        title: finalTitle,
        pdfDocUid: pdfDocUidRef.current,
        content: isPdfMode ? pdfContentSummary : '손글씨 캔버스 필기 메모',
        color: isPdfMode ? 'paper' : 'yellow',
        decoStyle: 'minimal',
        images: s.pageImages,
        ...(s.pageOverlays && s.pageOverlays.length > 0 ? { pageOverlays: s.pageOverlays } : {}),
        checklist: [],
        tags: [isPdfMode ? 'PDF' : '캔버스', '필기'],
        isPinned: false,
        isLocked: false,
        strokes: s.strokes,
        paperTemplate: s.paperTemplate,
        audioNotes: s.audioNotes,
        textBoxes: s.textBoxes,
        boardId: 'ideas',
        noteType: isPdfMode ? 'pdf' : 'canvas',
        pdfName: isPdfMode ? finalTitle : undefined,
        pdfPages: normalizedPdfPages,
        pdfWatermark: s.pdfWatermark,
        pdfHeaderFooter: s.pdfHeaderFooter,
        pdfStamps: s.pdfStamps,
        pdfRedactions: s.pdfRedactions,
        pdfComments: s.pdfComments,
        pdfMeta: s.pdfMeta,
        pdfOutline: resolvedOutline,
        bookmarkedPages: s.bookmarkedPages,
        pageTemplates: s.pageTemplates,
        pageRotations: s.pageRotations,
        totalPages: s.totalPages,
        lastReadPage: s.lastReadPage,
        pdfFallbackReason: s.pdfFallbackReason || undefined,
        isScannedPdf: Boolean(s.isScannedPdf),
        layers,
        activeLayerId,
        pdfPageMargins,
        pdfHighlights,
        snapStrength,
        reminder: docReminderDraft,
      }, useNoteStore.getState().draftBoardId ?? undefined);
      activeNoteIdRef.current = createdId;
      setActiveNoteId(createdId);
      if (isPdfMode) {
        saveWorkspaceSession({
          activeNoteId: createdId,
          activeEditorType: 'pdf',
          pdfPage: Math.max(1, s.lastReadPage || currentPageRef.current || 1),
        });
      }
      return createdId;
    },
    [
      title,
      paperTemplate,
      audioNotes,
      textBoxes,
      pageImages,
      pageOverlays,
      pdfPages,
      pdfWatermark,
      pdfHeaderFooter,
      pdfStamps,
      pdfRedactions,
      pdfComments,
      pdfMeta,
      pdfOutline,
      bookmarkedPages,
      pageTemplates,
      pageRotations,
      totalPages,
      pdfFallbackReason,
      isScannedPdf,
      isPdfMode,
      layers,
      activeLayerId,
      pdfPageMargins,
      pdfHighlights,
      snapStrength,
      pageLayout.width,
      pageLayout.height,
      addNote,
      updateNote,
    ]
  );

  // 실시간 자동 저장 스냅샷 (400ms 디바운스 + 백그라운드/언마운트/Android 뒤로 가기 시 즉시 flush)
  const autosaveSnapshot = React.useMemo(() => {
    if (isPdfMode && isPdfLauncherOpen) return null;
    if (
      !activeNoteIdRef.current &&
      !isPdfMode &&
      strokes.length === 0 &&
      textBoxes.length === 0 &&
      audioNotes.length === 0 &&
      pageImages.length === 0
    ) {
      return null;
    }
    if (!activeNoteIdRef.current && isPdfMode && pdfPages.length === 0 && strokes.length === 0 && pageImages.length === 0) {
      return null;
    }
    return {
      title,
      strokes,
      paperTemplate,
      audioNotes,
      textBoxes,
      pageImages,
      pageOverlays,
      pdfPages,
      pdfWatermark,
      pdfHeaderFooter,
      pdfStamps,
      pdfRedactions,
      pdfComments,
      pdfMeta,
      pdfOutline,
      bookmarkedPages,
      pageTemplates,
      pageRotations,
      totalPages,
      lastReadPage: currentPage,
      pdfFallbackReason,
      isScannedPdf,
      layers,
      activeLayerId,
      pdfPageMargins,
      pdfHighlights,
      snapStrength,
    };
  }, [
    isPdfMode,
    isPdfLauncherOpen,
    title,
    strokes,
    paperTemplate,
    audioNotes,
    textBoxes,
    pageImages,
    pageOverlays,
    pdfPages,
    pdfWatermark,
    pdfHeaderFooter,
    pdfStamps,
    pdfRedactions,
    pdfComments,
    pdfMeta,
    pdfOutline,
    bookmarkedPages,
    pageTemplates,
    pageRotations,
    totalPages,
    currentPage,
    pdfFallbackReason,
    isScannedPdf,
    layers,
    activeLayerId,
    pdfPageMargins,
    pdfHighlights,
    snapStrength,
  ]);

  const writeAutosave = React.useCallback(
    async (snap: NonNullable<typeof autosaveSnapshot>) => {
      persistCurrentDocumentState(snap);
      await waitForNotesWrite();
    },
    [persistCurrentDocumentState]
  );

  const {
    status: autosaveStatus,
    flush: flushAutosave,
    close: autosaveClose,
    label: autosaveLabel,
  } = useEditorAutosave(autosaveSnapshot, writeAutosave, onClose, exitRef);

  // 저장 및 종료 (발췌 패널이 열려 있는 상태에서 나가더라도 현재 읽는 쪽을 정확히 기록)
  const handleSaveAndExit = async () => {
    if (isRecording) {
      setRecordStopRequestCount((c) => c + 1);
      setExportToastMessage('🎙️ 녹음을 안전하게 중지하고 있습니다. 저장 확인 후 닫아 주세요.');
      setTimeout(() => setExportToastMessage(null), 2600);
      return;
    }
    stopWritingScratch();
    if (isPdfMode && isPdfLauncherOpen && !activeNoteIdRef.current && pdfPages.length === 0) {
      onClose();
      return;
    }
    const exitPage = Math.max(1, Math.min(Math.max(1, totalPages), currentPageRef.current || currentPage || 1));
    if (autosaveSnapshot) {
      const ensuredId = persistCurrentDocumentState({
        ...autosaveSnapshot,
        lastReadPage: exitPage,
      });
      if (isPdfMode && ensuredId) {
        saveWorkspaceSession({
          activeNoteId: ensuredId,
          activeEditorType: 'pdf',
          pdfPage: exitPage,
        });
      }
      await waitForNotesWrite();
    } else if (isPdfMode && (activeNoteIdRef.current || initialNote?.id)) {
      const targetId = activeNoteIdRef.current || initialNote!.id;
      updateNote(targetId, { lastReadPage: exitPage });
      saveWorkspaceSession({
        activeNoteId: targetId,
        activeEditorType: 'pdf',
        pdfPage: exitPage,
      });
      await waitForNotesWrite();
    }
    await autosaveClose();
  };

  // 2차: 보이는 쪽부터 지연 렌더링 (80쪽 이상 대용량 PDF에서 아직 렌더링되지 않은 현재/인접 페이지를 자동 렌더링)
  useEffect(() => {
    if (!isPdfMode || pdfPages.length === 0) return;
    let cancelled = false;
    const candidateNums = [currentPage];
    if (currentPage + 1 <= pdfPages.length) candidateNums.push(currentPage + 1);
    if (currentPage - 1 >= 1) candidateNums.push(currentPage - 1);

    (async () => {
      for (const pNum of candidateNums) {
        const target = pdfPages[pNum - 1];
        if (!target || target.renderedImageUri || !target.sourceDocId) continue;
        const targetId = target.id;
        const targetDocId = target.sourceDocId;
        const targetSourcePage = target.sourcePageNumber;
        const snapshot = { ...target };
        const uri = await ensurePdfPageRendered(snapshot);
        if (uri && !cancelled) {
          setPdfPages((prev) =>
            prev.map((item) => {
              if (
                item.id !== targetId ||
                item.sourceDocId !== targetDocId ||
                item.sourcePageNumber !== targetSourcePage
              ) {
                return item;
              }
              return {
                ...item,
                renderedImageUri: uri,
                aspectRatio: snapshot.aspectRatio ?? item.aspectRatio,
                ...(snapshot.textIndexed && item.textIndexed === false
                  ? {
                      content: snapshot.content,
                      textItems: snapshot.textItems,
                      title: snapshot.title || item.title,
                      textIndexed: true,
                    }
                  : {}),
              };
            })
          );
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isPdfMode, currentPage, pdfPages]);

  // 긴 PDF 문서의 나머지 페이지 본문 검색 데이터 및 미렌더링 원본 그림을 UI 차단 없이 백그라운드에서 준비
  const primarySourceDocId = pdfPages.find((p) => Boolean(p.sourceDocId))?.sourceDocId;
  const pendingHydrationKey = isPdfMode
    ? pdfPages
        .filter(
          (p) =>
            Boolean(p.sourceDocId) &&
            (p.textIndexed === false || (pdfPages.length <= 24 && !p.renderedImageUri))
        )
        .map((p) => `${p.id}:${p.sourceDocId}:${p.sourcePageNumber || 0}`)
        .sort()
        .join('|')
    : '';
  useEffect(() => {
    if (!isPdfMode || !pendingHydrationKey) {
      setBgIndexProgress(null);
      return;
    }
    const controller = new AbortController();
    setBgIndexProgress({
      indexed: pdfPages.filter((p) => p.textIndexed !== false).length,
      total: pdfPages.length,
    });

    void hydratePdfPagesInBackground(
      primarySourceDocId || '',
      pdfPages,
      (updates, progress) => {
        if (controller.signal.aborted) return;
        if (updates.length > 0) {
          const updateById = new Map(
            updates
              .filter((u) => Boolean(u.pageId))
              .map((u) => [u.pageId as string, u])
          );
          setPdfPages((prev) =>
            prev.map((page) => {
              const u = updateById.get(page.id);
              if (
                !u ||
                u.sourceDocId !== page.sourceDocId ||
                u.sourcePageNumber !== page.sourcePageNumber
              ) {
                return page;
              }
              return {
                ...page,
                content: u.content,
                textItems: u.textItems,
                aspectRatio: u.aspectRatio,
                title: u.title || page.title,
                renderedImageUri: u.renderedImageUri || page.renderedImageUri,
                textIndexed: true,
              };
            })
          );
        }
        if (progress.isComplete) {
          setBgIndexProgress(null);
          if (progress.isScannedPdf) setIsScannedPdf(true);
        } else {
          setBgIndexProgress({ indexed: progress.indexed, total: progress.total });
        }
      },
      controller.signal
    );

    return () => {
      controller.abort();
    };
  }, [isPdfMode, primarySourceDocId, pendingHydrationKey]);

  // 3차/4차: 발췌 스티커에서 '원문 보기' 클릭 또는 홈 통합 검색에서 특정 쪽 클릭 시 해당 페이지로 즉시 이동 & 영역 강조
  useEffect(() => {
    if (!pendingPdfTarget) return;
    let resolvedPage = pendingPdfTarget.pageNumber || 1;
    if (pendingPdfTarget.pageId && pdfPages.length > 0) {
      const idx = pdfPages.findIndex((p) => p.id === pendingPdfTarget.pageId);
      if (idx >= 0) resolvedPage = idx + 1;
    }
    resolvedPage = Math.max(1, Math.min(Math.max(totalPages, pdfPages.length || 1), resolvedPage));

    setIsPdfLauncherOpen(false);
    setPdfWorkspaceTab('annotate');
    setCurrentPage(resolvedPage);

    if (pendingPdfTarget.normRect || pendingPdfTarget.cropRect) {
      setSourceHighlightTarget({
        pageNumber: resolvedPage,
        pageId: pendingPdfTarget.pageId,
        normRect: pendingPdfTarget.normRect,
        cropRect: pendingPdfTarget.cropRect,
        excerptText: pendingPdfTarget.excerptText,
      });
      setExportToastMessage(`🔍 발췌 원문 위치(P.${resolvedPage}쪽)로 이동하여 문단을 강조했습니다.`);
      setTimeout(() => setExportToastMessage(null), 2800);
    } else if (pendingPdfTarget.searchQuery) {
      setIsSearchOpen(true);
      setSearchQuery(pendingPdfTarget.searchQuery);
      setExportToastMessage(`🔍 '${pendingPdfTarget.searchQuery}' 일치 페이지(P.${resolvedPage}쪽)로 이동했습니다.`);
      setTimeout(() => setExportToastMessage(null), 2400);
    }

    clearPendingPdfTarget();
  }, [pendingPdfTarget, pdfPages, totalPages, clearPendingPdfTarget]);

  // 템플릿 지정 새 페이지 추가 (Notewise & Goodnotes 페이지 템플릿 생성기)
  const handleAddNewPageWithTemplate = (chosenTemplate: PaperTemplate) => {
    const newPageNum = totalPages + 1;
    const templateNames: Record<PaperTemplate, string> = {
      blank: '무지',
      lined: '줄노트',
      grid: '모눈종이',
      cornell: '코넬 노트',
      dot: '점 모눈',
      dark: '다크 칠판',
      music: '오선지',
      planner: '플래너',
    };
    if (isPdfMode) {
      setPdfPages((prev) => [
        ...prev,
        {
          id: `pdfp_${Date.now()}_${newPageNum}_${Math.random().toString(36).substring(2, 6)}`,
          pageNumber: newPageNum,
          title: `${title.replace(/\.pdf$/i, '')} — Page ${newPageNum}`,
          subtitle: `추가된 페이지 (${templateNames[chosenTemplate] || chosenTemplate})`,
          content: '',
          sourcePdfName: title,
        },
      ]);
    }
    setTotalPages(newPageNum);
    setPageTemplates((prev) => ({ ...prev, [newPageNum]: chosenTemplate }));
    setCurrentPage(newPageNum);
    setIsAddPageTemplateModalOpen(false);
    setIsOverviewOpen(false);
    setExportToastMessage(`📄 페이지 ${newPageNum}번(${templateNames[chosenTemplate] || chosenTemplate})이 추가되었습니다.`);
    setTimeout(() => setExportToastMessage(null), 2500);
  };

  // 객체 바운딩 박스 계산 함수 (올가미 선택 도구용)
  const computeStrokeBBox = (s: StrokeWithPage) => {
    if (s.tool === 'shape' && s.shapeStart && s.shapeEnd) {
      return {
        minX: Math.min(s.shapeStart.x, s.shapeEnd.x),
        minY: Math.min(s.shapeStart.y, s.shapeEnd.y),
        maxX: Math.max(s.shapeStart.x, s.shapeEnd.x),
        maxY: Math.max(s.shapeStart.y, s.shapeEnd.y),
      };
    }
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of s.points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    return { minX, minY, maxX, maxY };
  };

  const clearLassoSelection = () => {
    setSelectedStrokeIds([]);
    setSelectedLassoTextIds([]);
    setSelectedLassoImageIds([]);
    setSelectionBBox(null);
  };

  const selectObjectsInMarquee = (minX: number, minY: number, maxX: number, maxY: number) => {
    const curPage = currentPageRef.current;
    const hidden = hiddenLayerIdsRef.current;
    const matchedStrokes = strokesRef.current.filter((s) => {
      if ((s.pageIndex || 1) !== curPage) return false;
      if (s.layerId && hidden.has(s.layerId)) return false;
      const b = computeStrokeBBox(s);
      return !(b.maxX < minX || b.minX > maxX || b.maxY < minY || b.minY > maxY);
    });
    const matchedTexts = textBoxesRef.current.filter((tb) => {
      if ((tb.pageIndex || 1) !== curPage) return false;
      if (tb.layerId && hidden.has(tb.layerId)) return false;
      const w = tb.width || 160;
      const h = (tb.fontSize || 16) * 2.2;
      return !(tb.x + w < minX || tb.x > maxX || tb.y + h < minY || tb.y > maxY);
    });
    const matchedImgs = pageImagesRef.current.filter((img) => {
      if ((img.pageIndex || 1) !== curPage) return false;
      const ix = img.x ?? 80;
      const iy = img.y ?? 140;
      const iw = img.customWidth || img.width || 220;
      const ih = img.customHeight || img.height || 160;
      return !(ix + iw < minX || ix > maxX || iy + ih < minY || iy > maxY);
    });

    if (matchedStrokes.length + matchedTexts.length + matchedImgs.length === 0) {
      clearLassoSelection();
      return;
    }

    const sIds = matchedStrokes.map((s) => s.id);
    const tIds = matchedTexts.map((t) => t.id);
    const iIds = matchedImgs.map((i) => i.id);
    setSelectedStrokeIds(sIds);
    setSelectedLassoTextIds(tIds);
    setSelectedLassoImageIds(iIds);

    let sMinX = Infinity, sMinY = Infinity, sMaxX = -Infinity, sMaxY = -Infinity;
    for (const s of matchedStrokes) {
      const b = computeStrokeBBox(s);
      sMinX = Math.min(sMinX, b.minX);
      sMinY = Math.min(sMinY, b.minY);
      sMaxX = Math.max(sMaxX, b.maxX);
      sMaxY = Math.max(sMaxY, b.maxY);
    }
    for (const tb of matchedTexts) {
      const w = tb.width || 160;
      const h = (tb.fontSize || 16) * 2.2;
      sMinX = Math.min(sMinX, tb.x);
      sMinY = Math.min(sMinY, tb.y);
      sMaxX = Math.max(sMaxX, tb.x + w);
      sMaxY = Math.max(sMaxY, tb.y + h);
    }
    for (const img of matchedImgs) {
      const ix = img.x ?? 80;
      const iy = img.y ?? 140;
      const iw = img.customWidth || img.width || 220;
      const ih = img.customHeight || img.height || 160;
      sMinX = Math.min(sMinX, ix);
      sMinY = Math.min(sMinY, iy);
      sMaxX = Math.max(sMaxX, ix + iw);
      sMaxY = Math.max(sMaxY, iy + ih);
    }
    setSelectionBBox({
      minX: Math.max(0, sMinX - 8),
      minY: Math.max(0, sMinY - 8),
      maxX: sMaxX + 8,
      maxY: sMaxY + 8,
    });
    setExportToastMessage(
      `선택 범위(P.${curPage}): 획 ${sIds.length}개 · 텍스트 ${tIds.length}개 · 이미지 ${iIds.length}개`
    );
    setTimeout(() => setExportToastMessage(null), 2200);
  };

  const moveSelectedLassoObjects = (dx: number, dy: number) => {
    const sIds = selectedStrokeIdsRef.current;
    const tIds = selectedLassoTextIdsRef.current;
    const iIds = selectedLassoImageIdsRef.current;
    if (sIds.length > 0) {
      setStrokes((prev) =>
        prev.map((s) =>
          sIds.includes(s.id)
            ? {
                ...s,
                points: s.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
                shapeStart: s.shapeStart ? { x: s.shapeStart.x + dx, y: s.shapeStart.y + dy } : undefined,
                shapeEnd: s.shapeEnd ? { x: s.shapeEnd.x + dx, y: s.shapeEnd.y + dy } : undefined,
              }
            : s
        )
      );
    }
    if (tIds.length > 0) {
      setTextBoxes((prev) =>
        prev.map((tb) => (tIds.includes(tb.id) ? { ...tb, x: tb.x + dx, y: tb.y + dy } : tb))
      );
    }
    if (iIds.length > 0) {
      setPageImages((prev) =>
        prev.map((img) =>
          iIds.includes(img.id)
            ? { ...img, x: (img.x ?? 80) + dx, y: (img.y ?? 140) + dy }
            : img
        )
      );
    }
    setSelectionBBox((b) =>
      b ? { minX: b.minX + dx, minY: b.minY + dy, maxX: b.maxX + dx, maxY: b.maxY + dy } : null
    );
  };

  const commitDrawnStrokeWithShapeSnap = (finished: StrokeWithPage) => {
    let processedStroke = finished;
    let correctedMeta: { label: string; angleDeg?: number } | null = null;
    if (
      autoSnapShapeRef.current &&
      (finished.tool === 'fountain' || finished.tool === 'pen' || finished.tool === 'highlighter')
    ) {
      const recognized = recognizeShape(finished.points);
      if (recognized) {
        const pts = recognized.points;
        let angleDeg: number | undefined;
        if (recognized.type === 'line' && pts.length >= 2) {
          angleDeg = computeAngleDegBetweenPoints(pts[0], pts[pts.length - 1]);
        }
        processedStroke = {
          ...finished,
          points: pts,
          shapeType: mapShapeType(recognized.type),
          isPolygon:
            recognized.isPolygon ??
            (recognized.type === 'rectangle' || recognized.type === 'triangle'),
        };
        correctedMeta = { label: recognized.label, angleDeg };
        triggerHaptic('shapeSnap');
      }
    }
    pushUndoSnapshot();
    const nextStrokes = [...strokesRef.current, processedStroke];
    strokesRef.current = nextStrokes;
    setStrokes(nextStrokes);
    if (correctedMeta) {
      setLastShapeCorrection({
        strokeId: processedStroke.id,
        rawStroke: finished,
        label: correctedMeta.label,
        angleDeg: correctedMeta.angleDeg,
      });
      setExportToastMessage(
        `📐 '${correctedMeta.label}'으로 자동 보정되었습니다${
          correctedMeta.angleDeg !== undefined ? ` (${correctedMeta.angleDeg}°)` : ''
        }`
      );
      setTimeout(() => setExportToastMessage(null), 2200);
    } else {
      setLastShapeCorrection(null);
    }
  };

  const handleRevertLastShapeCorrection = () => {
    if (!lastShapeCorrection) return;
    const { strokeId, rawStroke } = lastShapeCorrection;
    const exists = strokesRef.current.some((s) => s.id === strokeId);
    if (!exists) {
      setLastShapeCorrection(null);
      return;
    }
    pushUndoSnapshot(strokesRef.current, textBoxesRef.current, '원래 획으로 복원');
    const restored = strokesRef.current.map((s) => (s.id === strokeId ? rawStroke : s));
    strokesRef.current = restored;
    setStrokes(restored);
    setLastShapeCorrection(null);
    setExportToastMessage('↩️ 자동 보정 전 원래 손글씨 획으로 되돌렸습니다.');
    setTimeout(() => setExportToastMessage(null), 1800);
  };

  // 올가미 선택 영역 복제 (Goodnotes / Notewise 스타일 ⎘ 복제)
  const handleDuplicateSelection = () => {
    const totalSel =
      selectedStrokeIds.length + selectedLassoTextIds.length + selectedLassoImageIds.length;
    if (totalSel === 0) return;
    pushUndoSnapshot();
    const selectedStrokes = strokesRef.current.filter((s) => selectedStrokeIds.includes(s.id));
    const newStrokes: StrokeWithPage[] = selectedStrokes.map((s) => ({
      ...s,
      id: `strk_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      points: s.points.map((p) => ({ x: p.x + 25, y: p.y + 25 })),
      shapeStart: s.shapeStart ? { x: s.shapeStart.x + 25, y: s.shapeStart.y + 25 } : undefined,
      shapeEnd: s.shapeEnd ? { x: s.shapeEnd.x + 25, y: s.shapeEnd.y + 25 } : undefined,
    }));
    const newStrokeIds = newStrokes.map((s) => s.id);
    if (newStrokes.length > 0) {
      const updated = [...strokesRef.current, ...newStrokes];
      strokesRef.current = updated;
      setStrokes(updated);
    }
    const newTextIds: string[] = [];
    if (selectedLassoTextIds.length > 0) {
      const copies = textBoxesRef.current
        .filter((t) => selectedLassoTextIds.includes(t.id))
        .map((t) => {
          const id = `tb_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
          newTextIds.push(id);
          return { ...t, id, x: t.x + 25, y: t.y + 25 };
        });
      const nextTb = [...textBoxesRef.current, ...copies];
      textBoxesRef.current = nextTb;
      setTextBoxes(nextTb);
    }
    const newImgIds: string[] = [];
    if (selectedLassoImageIds.length > 0) {
      const copies = pageImagesRef.current
        .filter((img) => selectedLassoImageIds.includes(img.id))
        .map((img) => {
          const id = `pimg_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
          newImgIds.push(id);
          return { ...img, id, x: (img.x ?? 80) + 25, y: (img.y ?? 140) + 25 };
        });
      setPageImages((prev) => [...prev, ...copies]);
    }
    setSelectedStrokeIds(newStrokeIds);
    setSelectedLassoTextIds(newTextIds);
    setSelectedLassoImageIds(newImgIds);
    if (selectionBBox) {
      setSelectionBBox({
        minX: selectionBBox.minX + 25,
        minY: selectionBBox.minY + 25,
        maxX: selectionBBox.maxX + 25,
        maxY: selectionBBox.maxY + 25,
      });
    }
    setExportToastMessage(
      `획 ${newStrokeIds.length}개 · 텍스트 ${newTextIds.length}개 · 이미지 ${newImgIds.length}개가 복제되었습니다.`
    );
    setTimeout(() => setExportToastMessage(null), 2000);
  };

  // 올가미 선택 영역 색상 변경 (Goodnotes 스타일 🎨 색상 변경)
  const handleRecolorSelection = () => {
    if (selectedStrokeIds.length === 0 && selectedLassoTextIds.length === 0) return;
    pushUndoSnapshot();
    if (selectedStrokeIds.length > 0) {
      const updated = strokesRef.current.map((s) =>
        selectedStrokeIds.includes(s.id) ? { ...s, color: strokeColorRef.current } : s
      );
      strokesRef.current = updated;
      setStrokes(updated);
    }
    if (selectedLassoTextIds.length > 0) {
      const nextTb = textBoxesRef.current.map((t) =>
        selectedLassoTextIds.includes(t.id) ? { ...t, color: strokeColorRef.current } : t
      );
      textBoxesRef.current = nextTb;
      setTextBoxes(nextTb);
    }
    setExportToastMessage('선택한 객체의 색상이 변경되었습니다.');
    setTimeout(() => setExportToastMessage(null), 2000);
  };

  // 올가미 선택 영역 삭제 (🗑️ 삭제)
  const handleDeleteSelection = () => {
    const count =
      selectedStrokeIds.length + selectedLassoTextIds.length + selectedLassoImageIds.length;
    if (count === 0) return;
    pushUndoSnapshot();
    if (selectedStrokeIds.length > 0) {
      const updated = strokesRef.current.filter((s) => !selectedStrokeIds.includes(s.id));
      strokesRef.current = updated;
      setStrokes(updated);
    }
    if (selectedLassoTextIds.length > 0) {
      const nextTb = textBoxesRef.current.filter((t) => !selectedLassoTextIds.includes(t.id));
      textBoxesRef.current = nextTb;
      setTextBoxes(nextTb);
    }
    if (selectedLassoImageIds.length > 0) {
      const nextImgs = pageImagesRef.current.filter((img) => !selectedLassoImageIds.includes(img.id));
      pageImagesRef.current = nextImgs;
      setPageImages(nextImgs);
    }
    clearLassoSelection();
    setExportToastMessage(`${count}개 객체가 삭제되었습니다.`);
    setTimeout(() => setExportToastMessage(null), 2000);
  };

  // 현재 페이지 즐겨찾기 북마크 토글 (Notewise / Goodnotes ⭐/🔖)
  const toggleBookmarkCurrentPage = () => {
    setBookmarkedPages((prev) => {
      const isBookmarked = prev.includes(currentPage);
      const updated = isBookmarked
        ? prev.filter((p) => p !== currentPage)
        : [...prev, currentPage].sort((a, b) => a - b);
      setExportToastMessage(
        isBookmarked
          ? `P.${currentPage} 북마크가 해제되었습니다.`
          : `P.${currentPage} 북마크 즐겨찾기 추가 ⭐`
      );
      setTimeout(() => setExportToastMessage(null), 2000);
      return updated;
    });
  };

  // Undo / Redo (Goodnotes / Notewise 스냅샷 기반 무결점 실행 취소 시스템: 필기 + 텍스트 상자 서식 통합)
  const handleUndo = () => {
    if (undoStackRef.current.length === 0) return;
    const prevSnapshot = undoStackRef.current[undoStackRef.current.length - 1];
    const newUndo = undoStackRef.current.slice(0, undoStackRef.current.length - 1);
    const currentEntry: WorkspaceUndoEntry = {
      strokes: strokesRef.current,
      textBoxes: textBoxesRef.current.map((tb) => ({
        ...tb,
        spans: tb.spans ? tb.spans.map((s) => ({ ...s })) : undefined,
      })),
      pdfHighlights: pdfHighlightsRef.current.map((h) => ({ ...h })),
      pageImages: pageImagesRef.current.map((img) => ({ ...img })),
    };
    const newRedo = [...redoStackRef.current, currentEntry].slice(-MAX_UNDO_DEPTH);
    undoStackRef.current = newUndo;
    redoStackRef.current = newRedo;
    setUndoStack(newUndo);
    setRedoStack(newRedo);
    strokesRef.current = prevSnapshot.strokes;
    setStrokes(prevSnapshot.strokes);
    textBoxesRef.current = prevSnapshot.textBoxes;
    setTextBoxes(prevSnapshot.textBoxes);
    if (prevSnapshot.pdfHighlights !== undefined) {
      pdfHighlightsRef.current = prevSnapshot.pdfHighlights;
      setPdfHighlights(prevSnapshot.pdfHighlights);
    }
    if (prevSnapshot.pageImages !== undefined) {
      pageImagesRef.current = prevSnapshot.pageImages;
      setPageImages(prevSnapshot.pageImages);
    }
  };

  const handleRedo = () => {
    if (redoStackRef.current.length === 0) return;
    const nextSnapshot = redoStackRef.current[redoStackRef.current.length - 1];
    const newRedo = redoStackRef.current.slice(0, redoStackRef.current.length - 1);
    const currentEntry: WorkspaceUndoEntry = {
      strokes: strokesRef.current,
      textBoxes: textBoxesRef.current.map((tb) => ({
        ...tb,
        spans: tb.spans ? tb.spans.map((s) => ({ ...s })) : undefined,
      })),
      pdfHighlights: pdfHighlightsRef.current.map((h) => ({ ...h })),
      pageImages: pageImagesRef.current.map((img) => ({ ...img })),
    };
    const newUndo = [...undoStackRef.current, currentEntry].slice(-MAX_UNDO_DEPTH);
    redoStackRef.current = newRedo;
    undoStackRef.current = newUndo;
    setRedoStack(newRedo);
    setUndoStack(newUndo);
    strokesRef.current = nextSnapshot.strokes;
    setStrokes(nextSnapshot.strokes);
    textBoxesRef.current = nextSnapshot.textBoxes;
    setTextBoxes(nextSnapshot.textBoxes);
    if (nextSnapshot.pdfHighlights !== undefined) {
      pdfHighlightsRef.current = nextSnapshot.pdfHighlights;
      setPdfHighlights(nextSnapshot.pdfHighlights);
    }
    if (nextSnapshot.pageImages !== undefined) {
      pageImagesRef.current = nextSnapshot.pageImages;
      setPageImages(nextSnapshot.pageImages);
    }
  };

  const clearCapturedBlock = () => {
    captureSeqRef.current += 1;
    pendingCaptureRef.current = null;
    capturedBlockRectRef.current = null;
    capturedBlockResultRef.current = null;
    setCapturedBlockRect(null);
    setCapturedBlockResult(null);
    setIsAppendNotePickerOpen(false);
  };

  // 페이지 전환 시 열려 있던 블록 발췌 프레임 초기화
  useEffect(() => {
    clearCapturedBlock();
    setSnippetDraftRect(null);
  }, [currentPage]);

  // 진행 중인 고해상도 비동기 캡처가 있으면 완료까지 대기해 배경/스탬프/먹칠/워터마크 누락 방지
  const resolveActiveCapturedBlockResult = async (): Promise<CapturedBlockResult | null> => {
    const activeSeq = captureSeqRef.current;
    const pending = pendingCaptureRef.current;
    if (pending && pending.seq === activeSeq) {
      const awaited = await pending.promise;
      if (captureSeqRef.current !== activeSeq) return null;
      if (awaited) return awaited;
    }
    if (captureSeqRef.current !== activeSeq) return null;
    return capturedBlockResultRef.current;
  };

  // Flexcil / LiquidText 스타일 PDF 영역 블록 캡처 확정 엔진
  const finalizeSnippetCapture = (startX: number, startY: number, endX: number, endY: number) => {
    const x = Math.min(startX, endX);
    const y = Math.min(startY, endY);
    const width = Math.abs(endX - startX);
    const height = Math.abs(endY - startY);

    if (width < 16 || height < 16) {
      clearCapturedBlock();
      return;
    }

    captureSeqRef.current += 1;
    const reqSeq = captureSeqRef.current;
    const reqPage = currentPageRef.current;
    const reqDocUid = pdfDocUidRef.current;
    const rotDeg = pageRotationsRef.current[reqPage] || 0;

    const cropRect: BlockRect = { x, y, width, height };
    const rawPdfPageData = isPdfMode ? pdfPages[reqPage - 1] || null : null;
    const pageObj = isPdfMode && activeDocument?.pages[reqPage - 1]
      ? {
          id: rawPdfPageData?.id,
          pageNumber: reqPage,
          totalPages,
          title: activeDocument.pages[reqPage - 1].title,
          subtitle: activeDocument.pages[reqPage - 1].subtitle,
          content: activeDocument.pages[reqPage - 1].content,
          docName: title || 'PDF 문서.pdf',
          textItems: rawPdfPageData?.textItems,
        }
      : null;

    const hiddenIds = hiddenLayerIdsRef.current;
    const pageStrokes = strokesRef.current.filter(
      (s) => (s.pageIndex || 1) === reqPage && (!s.layerId || !hiddenIds.has(s.layerId))
    );
    const pageTextBoxes = textBoxes.filter(
      (t) => (t.pageIndex || 1) === reqPage && (!t.layerId || !hiddenIds.has(t.layerId))
    );
    const pageStamps = pdfStamps.filter((st) => st.pageIndex === reqPage);
    const pageRedactions = pdfRedactions.filter((r) => r.pageIndex === reqPage);
    const pageImgsForPage = pageImages.filter((img) => (img.pageIndex || 1) === reqPage);
    const pageOverlaysForPage = pageOverlays.filter((ov) => (ov.pageIndex || 1) === reqPage);
    const pageHighlightsForPage = pdfHighlightsRef.current.filter((hl) => hl.pageIndex === reqPage);

    const marginConfig = resolvePageMarginConfig(reqPage, pdfPageMargins, rawPdfPageData);
    const effGeo = computeEffectivePageGeometry(
      pageLayout.width || 720,
      pageLayout.height || 1018,
      reqPage,
      pdfPageMargins,
      rawPdfPageData
    );

    const syncCaptured = captureDocumentBlockSnapshot({
      cropRect,
      pageWidth: effGeo.totalWidth,
      pageHeight: effGeo.totalHeight,
      isPdfMode,
      isNightMode,
      paperTemplate: pageTemplates[reqPage] || paperTemplate,
      pdfPage: pageObj,
      pdfPageData: rawPdfPageData,
      strokes: pageStrokes,
      textBoxes: pageTextBoxes,
      redactions: pageRedactions,
      hasRenderedImage: Boolean(rawPdfPageData?.renderedImageUri),
      rotationDeg: rotDeg,
    });

    capturedBlockRectRef.current = cropRect;
    capturedBlockResultRef.current = syncCaptured;
    setCapturedBlockRect(cropRect);
    setCapturedBlockResult(syncCaptured);

    // 실제 PDF 이미지·스탬프·워터마크·먹칠까지 완벽 합성한 고화질 이미지로 비동기 업그레이드
    const asyncPromise = captureDocumentBlockSnapshotAsync({
      cropRect,
      pageWidth: effGeo.totalWidth,
      pageHeight: effGeo.totalHeight,
      basePageWidth: effGeo.baseWidth,
      basePageHeight: effGeo.baseHeight,
      marginConfig,
      isPdfMode,
      isNightMode,
      paperTemplate: pageTemplates[reqPage] || paperTemplate,
      pdfPage: pageObj,
      pdfPageData: rawPdfPageData,
      strokes: pageStrokes,
      textBoxes: pageTextBoxes,
      stamps: pageStamps,
      redactions: pageRedactions,
      pageImages: pageImgsForPage,
      pageOverlays: pageOverlaysForPage,
      pageHighlights: pageHighlightsForPage,
      watermark: pdfWatermark,
      headerFooter: pdfHeaderFooter,
      rotationDeg: rotDeg,
    })
      .then((asyncRes) => {
        if (
          captureSeqRef.current !== reqSeq ||
          currentPageRef.current !== reqPage ||
          pdfDocUidRef.current !== reqDocUid ||
          !capturedBlockRectRef.current
        ) {
          return null;
        }
        capturedBlockResultRef.current = asyncRes;
        setCapturedBlockResult(asyncRes);
        return asyncRes;
      })
      .catch(() => null)
      .finally(() => {
        if (pendingCaptureRef.current?.seq === reqSeq) {
          pendingCaptureRef.current = null;
        }
      });

    pendingCaptureRef.current = { seq: reqSeq, promise: asyncPromise };

    setExportToastMessage(
      syncCaptured.extractedText
        ? `✂️ 블록 영역 및 텍스트(${syncCaptured.extractedText.length}자) 지정 완료! 복사 또는 노트로 보내기 가능`
        : '✂️ 블록 영역 캡처 완료! 복사하거나 노트로 가져올 수 있습니다'
    );
    if (isSideNoteMinimizedForSnipRef.current) {
      setIsSideNoteMinimizedForSnip(false);
    }
    setTimeout(() => setExportToastMessage(null), 2600);
  };

  // 1. 지정된 PDF 블록 클립보드 복사 (이미지 + 발췌 텍스트 동시 복사)
  const handleCopyCapturedBlock = async () => {
    if (isResolvingCaptureActionRef.current) return;
    isResolvingCaptureActionRef.current = true;
    try {
      const resolved = await resolveActiveCapturedBlockResult();
      if (!resolved) return;
      const mode = await copyBlockToClipboard(
        resolved.imageDataUrl,
        resolved.extractedText
      );
      const msg =
        mode === 'image+text'
          ? '📋 PDF 블록(고화질 이미지 + 텍스트)이 클립보드에 복사되었습니다!'
          : mode === 'image'
          ? '📋 PDF 블록 이미지가 클립보드에 복사되었습니다!'
          : mode === 'text'
          ? '📋 PDF 발췌 텍스트가 클립보드에 복사되었습니다!'
          : '⚠️ 클립보드 복사에 실패했습니다.';
      setExportToastMessage(msg);
      setTimeout(() => setExportToastMessage(null), 2400);
    } finally {
      isResolvingCaptureActionRef.current = false;
    }
  };

  // 2. 지정된 PDF 블록을 새 스티커 노트로 즉시 가져오기 (원문 왕복 참조 링크 포함)
  const handleSendBlockToNewNote = async () => {
    if (isResolvingCaptureActionRef.current) return;
    isResolvingCaptureActionRef.current = true;
    try {
      const resolved = await resolveActiveCapturedBlockResult();
      if (!resolved) return;
      const ensuredSourceNoteId = persistCurrentDocumentState();
      const cleanDoc = (title || 'PDF 문서').replace(/\.pdf$/i, '');
      const pNum = resolved.pageNumber;
      const rawPdfPageData = isPdfMode ? pdfPages[pNum - 1] || null : null;
      const citation = `[출처: ${title || 'PDF 문서'} · P.${pNum}]`;
      const bodyText = resolved.extractedText
        ? `${resolved.extractedText}\n\n${citation}`
        : `${citation} 블록 발췌 이미지입니다.`;

      const sourceLink: PdfSourceLink = {
        sourceNoteId: ensuredSourceNoteId,
        sourceDocUid: pdfDocUidRef.current,
        sourceDocName: title || 'PDF 문서.pdf',
        sourcePageId: rawPdfPageData?.id || resolved.sourcePageId || `page_${pNum}`,
        fallbackPageNumber: pNum,
        normRect: resolved.normRect,
        cropRect: resolved.cropRect,
        excerptText: resolved.extractedText,
      };

      const newImages: NoteImage[] = resolved.imageDataUrl
        ? [
            {
              id: `pdfsnip_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
              uri: resolved.imageDataUrl,
              width: resolved.width,
              height: resolved.height,
              naturalWidth: resolved.width,
              naturalHeight: resolved.height,
              caption: `${cleanDoc} (P.${pNum} 블록 발췌)`,
              placement: 'inline',
              size: 'large',
            },
          ]
        : [];

      const firstExcerptBlock = createExcerptBlock({
        excerptText: resolved.extractedText,
        imageUri: resolved.imageDataUrl || undefined,
        sourceLink,
      });

      addNote({
        title: `📄 ${cleanDoc} (P.${pNum} 발췌)`,
        content: bodyText,
        color: 'yellow',
        decoStyle: 'tape',
        images: newImages,
        checklist: [],
        tags: ['PDF발췌', `P${pNum}`],
        isPinned: false,
        isLocked: false,
        boardId: 'ideas',
        noteType: 'text',
        paperTemplate: 'lined',
        pdfSourceLink: sourceLink,
        pdfSourceLinks: [sourceLink],
        excerptBlocks: [firstExcerptBlock],
      });

      clearCapturedBlock();
      setExportToastMessage(`✨ '📄 ${cleanDoc} (P.${pNum} 발췌)' 새 스티커 노트로 저장되었습니다! (원문 보기 연결됨)`);
      setTimeout(() => setExportToastMessage(null), 2800);
    } finally {
      isResolvingCaptureActionRef.current = false;
    }
  };

  // 3. 지정된 PDF 블록을 기존 스티커 노트에 이어 붙이기 (원문 왕복 참조 링크 추가)
  const handleAppendBlockToExistingNote = async (targetNote: Note) => {
    if (isResolvingCaptureActionRef.current) return;
    isResolvingCaptureActionRef.current = true;
    try {
      const resolved = await resolveActiveCapturedBlockResult();
      if (!resolved) return;
      const ensuredSourceNoteId = persistCurrentDocumentState();
      const cleanDoc = (title || 'PDF 문서').replace(/\.pdf$/i, '');
      const pNum = resolved.pageNumber;
      const rawPdfPageData = isPdfMode ? pdfPages[pNum - 1] || null : null;
      const citationBlock = resolved.extractedText
        ? `\n\n📌 [${cleanDoc} · P.${pNum} 발췌]\n${resolved.extractedText}`
        : `\n\n📌 [${cleanDoc} · P.${pNum} 이미지 발췌]`;

      const sourceLink: PdfSourceLink = {
        sourceNoteId: ensuredSourceNoteId,
        sourceDocUid: pdfDocUidRef.current,
        sourceDocName: title || 'PDF 문서.pdf',
        sourcePageId: rawPdfPageData?.id || resolved.sourcePageId || `page_${pNum}`,
        fallbackPageNumber: pNum,
        normRect: resolved.normRect,
        cropRect: resolved.cropRect,
        excerptText: resolved.extractedText,
      };

      const updatedImages: NoteImage[] = [...(targetNote.images || [])];
      if (resolved.imageDataUrl) {
        updatedImages.push({
          id: `pdfsnip_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          uri: resolved.imageDataUrl,
          width: resolved.width,
          height: resolved.height,
          naturalWidth: resolved.width,
          naturalHeight: resolved.height,
          caption: `${cleanDoc} (P.${pNum} 발췌)`,
          placement: 'inline',
          size: 'large',
        });
      }

      const nextTags = Array.from(new Set([...(targetNote.tags || []), 'PDF발췌']));
      const existingLinks = targetNote.pdfSourceLinks || (targetNote.pdfSourceLink ? [targetNote.pdfSourceLink] : []);
      const existingBlocks = getNormalizedExcerptBlocks(targetNote);
      const appendedBlock = createExcerptBlock({
        excerptText: resolved.extractedText,
        imageUri: resolved.imageDataUrl || undefined,
        sourceLink,
      });
      updateNote(targetNote.id, {
        content: `${targetNote.content || ''}${citationBlock}`.trim(),
        images: updatedImages,
        tags: nextTags,
        pdfSourceLink: sourceLink,
        pdfSourceLinks: [...existingLinks, sourceLink],
        excerptBlocks: [...existingBlocks, appendedBlock],
      });

      clearCapturedBlock();
      setExportToastMessage(`📎 '${targetNote.title || '제목 없음'}' 노트에 PDF 블록과 원문 링크가 추가되었습니다!`);
      setTimeout(() => setExportToastMessage(null), 2800);
    } finally {
      isResolvingCaptureActionRef.current = false;
    }
  };

  // 4. 지정된 PDF 블록을 우측 분할 사이드 노트로 즉시 보내기 (각 발췌마다 독립된 sourceLink 보존)
  const handleSendBlockToSideNote = async () => {
    if (isResolvingCaptureActionRef.current) return;
    isResolvingCaptureActionRef.current = true;
    try {
      const resolved = await resolveActiveCapturedBlockResult();
      if (!resolved) return;
      const ensuredSourceNoteId = persistCurrentDocumentState();
      const pNum = resolved.pageNumber;
      const rawPdfPageData = isPdfMode ? pdfPages[pNum - 1] || null : null;
      const snippetSourceLink: PdfSourceLink = {
        id: `link_snip_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        sourceNoteId: ensuredSourceNoteId,
        sourceDocUid: pdfDocUidRef.current,
        sourceDocName: title || resolved.docName || 'PDF 문서.pdf',
        sourcePageId: rawPdfPageData?.id || resolved.sourcePageId || `page_${pNum}`,
        fallbackPageNumber: pNum,
        normRect: resolved.normRect,
        cropRect: resolved.cropRect,
        excerptText: resolved.extractedText,
      };
      const newItem: SideNoteSnippetItem = {
        id: `sidesnip_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        imageDataUrl: resolved.imageDataUrl,
        width: resolved.width,
        height: resolved.height,
        extractedText: resolved.extractedText,
        pageNumber: resolved.pageNumber,
        docName: resolved.docName,
        sourceLink: snippetSourceLink,
        createdAt: Date.now(),
      };
      setSideNoteSnippets((prev) => [newItem, ...prev]);
      if (resolved.extractedText) {
        setSideNoteContent((prev) => {
          const prefix = prev.trim() ? `${prev.trim()}\n\n` : '';
          return `${prefix}[P.${resolved.pageNumber}] ${resolved.extractedText}`;
        });
      }
      if (!sideNoteTitle.trim()) {
        setSideNoteTitle(`${(title || 'PDF 문서').replace(/\.pdf$/i, '')} 요약 노트`);
      }
      setIsSideNoteOpen(true);
      clearCapturedBlock();
      setExportToastMessage(`📝 P.${resolved.pageNumber} 발췌 블록이 분할 사이드 노트에 추가되었습니다!`);
      setTimeout(() => setExportToastMessage(null), 2400);
    } finally {
      isResolvingCaptureActionRef.current = false;
    }
  };

  // 5. 지정된 PDF 블록을 본문 줄바꿈 스냅 정규화 형광펜 강조(126)로 변환 (PDF 내보내기·재열기·레이어·실행취소 100% 연동)
  const handleHighlightCapturedBlock = () => {
    if (!capturedBlockRect) return;
    const activeLayerObj = layersRef.current.find((l) => l.id === activeLayerIdRef.current);
    if (activeLayerObj?.locked) {
      setExportToastMessage(`🔒 '${activeLayerObj.name}' 레이어가 잠겨 있어 강조를 추가할 수 없습니다.`);
      setTimeout(() => setExportToastMessage(null), 1800);
      return;
    }
    const pNum = currentPageRef.current;
    const pageData = pdfPages[pNum - 1];
    const hlColor =
      strokeColorRef.current === '#FDE047' ||
      strokeColorRef.current === '#FACC15' ||
      strokeColorRef.current === '#86EFAC' ||
      strokeColorRef.current === '#7DD3FC' ||
      strokeColorRef.current === '#F9A8D4'
        ? strokeColorRef.current
        : '#FACC15';
    const nextRects = buildTextSnappedHighlightRects({
      pageIndex: pNum,
      selectionRect: capturedBlockRect,
      pageWidth: pageLayout.width || 720,
      pageHeight: pageLayout.height || 1018,
      textItems: pageData?.textItems,
      pageAspectRatio: pageData?.aspectRatio,
      color: hlColor,
      opacity: 0.36,
      layerId: activeLayerIdRef.current,
      capturedText: capturedBlockResult?.extractedText,
    });
    pushUndoSnapshot();
    const nextHighlights = [...pdfHighlightsRef.current, ...nextRects];
    pdfHighlightsRef.current = nextHighlights;
    setPdfHighlights(nextHighlights);
    clearCapturedBlock();
    setExportToastMessage(
      nextRects.length > 1
        ? `🖍️ 본문 ${nextRects.length}줄에 맞춰 형광펜 강조가 적용되었습니다!`
        : '🖍️ 선택한 본문 영역에 형광펜 강조가 적용되었습니다!'
    );
    setTimeout(() => setExportToastMessage(null), 1800);
  };

  // PDF 형광펜 '텍스트 줄 맞춤 강조' 모드 직접 드래그 적용 (영역 발췌 우회 없이 즉시 본문 스냅 강조)
  const finalizeDirectTextHighlight = (
    startX: number,
    startY: number,
    endX: number,
    endY: number
  ) => {
    const x = Math.min(startX, endX);
    const y = Math.min(startY, endY);
    const width = Math.max(8, Math.abs(endX - startX));
    const height = Math.max(8, Math.abs(endY - startY));
    const activeLayerObj = layersRef.current.find((l) => l.id === activeLayerIdRef.current);
    if (activeLayerObj?.locked) {
      setExportToastMessage(`🔒 '${activeLayerObj.name}' 레이어가 잠겨 있어 강조를 추가할 수 없습니다.`);
      setTimeout(() => setExportToastMessage(null), 1800);
      return;
    }
    const pNum = currentPageRef.current;
    const pageData = pdfPages[pNum - 1];
    const hlColor = strokeColorRef.current || '#FACC15';
    const nextRects = buildTextSnappedHighlightRects({
      pageIndex: pNum,
      selectionRect: { x, y, width, height },
      pageWidth: pageLayout.width || 720,
      pageHeight: pageLayout.height || 1018,
      textItems: pageData?.textItems,
      pageAspectRatio: pageData?.aspectRatio,
      color: hlColor,
      opacity: 0.36,
      layerId: activeLayerIdRef.current,
    });
    pushUndoSnapshot();
    const nextHighlights = [...pdfHighlightsRef.current, ...nextRects];
    pdfHighlightsRef.current = nextHighlights;
    setPdfHighlights(nextHighlights);
    const hasText = Boolean(Array.isArray(pageData?.textItems) && pageData.textItems.length > 0);
    setExportToastMessage(
      !hasText
        ? '🖍️ 텍스트 정보 없는 쪽이어서 선택한 영역에 형광 강조를 적용했습니다.'
        : nextRects.length > 1
        ? `📏 본문 ${nextRects.length}줄에 맞춰 형광펜 강조가 적용되었습니다!`
        : '📏 본문 줄 맞춤 형광펜 강조가 적용되었습니다!'
    );
    setTimeout(() => setExportToastMessage(null), 1800);
  };

  // 분할 사이드 노트 연결 대상 전환
  const handleChangeSideLinkedNote = (noteId: string | null) => {
    setSideLinkedNoteId(noteId);
    if (noteId) {
      const target = notes.find((n) => n.id === noteId);
      if (target) {
        setSideNoteTitle(target.title || '');
        setSideNoteContent(target.content || '');
      }
    } else {
      setSideNoteTitle(`${(title || 'PDF 문서').replace(/\.pdf$/i, '')} 요약 노트`);
      setSideNoteContent('');
    }
  };

  // 분할 사이드 노트 보드 저장/업데이트 (모든 발췌 스니펫의 개별 출처 링크와 독립 ExcerptBlock 100% 보존)
  const handleSaveSideNoteToBoard = () => {
    const ensuredSourceNoteId = isPdfMode ? persistCurrentDocumentState() : activeNoteIdRef.current;
    const cleanTitle = sideNoteTitle.trim() || `${(title || 'PDF 문서').replace(/\.pdf$/i, '')} 요약 노트`;
    const fallbackPage = sideNoteSnippets[0]?.pageNumber || currentPageRef.current || 1;
    const fallbackPageObj = pdfPages[fallbackPage - 1];

    // 스니펫이 여러 개(서로 다른 쪽·서로 다른 PDF 포함)일 때 각 스니펫마다 고유 sourceLink와 ExcerptBlock을 독립 생성
    const snippetBlocks = sideNoteSnippets.map((s, idx) => {
      const pNum = s.pageNumber || fallbackPage;
      const pageObj = pdfPages[pNum - 1];
      const link: PdfSourceLink = s.sourceLink || {
        id: `link_side_${Date.now()}_${idx + 1}`,
        sourceNoteId: ensuredSourceNoteId || undefined,
        sourceDocUid: pdfDocUidRef.current,
        sourceDocName: s.docName || title || 'PDF 문서.pdf',
        sourcePageId: pageObj?.id || `page_${pNum}`,
        fallbackPageNumber: pNum,
        normRect: { x: 0.05, y: 0.05, width: 0.9, height: 0.25 },
        cropRect: { x: 36, y: 50, width: 648, height: 250 },
        excerptText: s.extractedText || undefined,
      };
      return createExcerptBlock({
        id: `exc_${s.id}`,
        excerptText: s.extractedText || '',
        imageUri: s.imageDataUrl || undefined,
        interpretation: s.interpretation,
        question: s.question,
        isImportant: s.isImportant,
        sourceLink: link,
        createdAt: s.createdAt,
      });
    });

    const defaultDocSourceLink: PdfSourceLink | undefined = isPdfMode
      ? snippetBlocks[snippetBlocks.length - 1]?.sourceLink || {
          id: `link_side_${Date.now()}`,
          sourceNoteId: ensuredSourceNoteId || undefined,
          sourceDocUid: pdfDocUidRef.current,
          sourceDocName: title || 'PDF 문서.pdf',
          sourcePageId: fallbackPageObj?.id || `page_${fallbackPage}`,
          fallbackPageNumber: fallbackPage,
          normRect: { x: 0.05, y: 0.05, width: 0.9, height: 0.25 },
          cropRect: { x: 36, y: 50, width: 648, height: 250 },
        }
      : undefined;

    const snippetLinks = snippetBlocks.map((b) => b.sourceLink);
    const snippetImages: NoteImage[] = sideNoteSnippets
      .filter((s) => !!s.imageDataUrl)
      .map((s) => {
        const w = s.width && s.width > 0 ? s.width : 260;
        const h = s.height && s.height > 0 ? s.height : 170;
        const customW = Math.min(320, Math.max(140, Math.round(w)));
        const customH = Math.max(80, Math.round((customW * h) / Math.max(1, w)));
        return {
          id: `img_${s.id}`,
          uri: s.imageDataUrl as string,
          width: w,
          height: h,
          naturalWidth: w,
          naturalHeight: h,
          caption: `${s.docName.replace(/\.pdf$/i, '')} (P.${s.pageNumber} 발췌)`,
          placement: 'inline',
          size: 'medium',
          customWidth: customW,
          customHeight: customH,
        };
      });

    if (sideLinkedNoteId) {
      const existing = notes.find((n) => n.id === sideLinkedNoteId);
      if (existing) {
        const prevBlocks = getNormalizedExcerptBlocks(existing);
        const nextBlocks = [...prevBlocks, ...snippetBlocks];
        const prevLinks =
          existing.pdfSourceLinks || (existing.pdfSourceLink ? [existing.pdfSourceLink] : []);
        const nextLinks =
          snippetLinks.length > 0
            ? [...prevLinks, ...snippetLinks]
            : prevLinks.length > 0
            ? prevLinks
            : defaultDocSourceLink
            ? [defaultDocSourceLink]
            : [];
        updateNote(existing.id, {
          title: cleanTitle,
          content: sideNoteContent,
          images: [...(existing.images || []), ...snippetImages],
          pdfSourceLink: nextLinks[nextLinks.length - 1] || existing.pdfSourceLink || defaultDocSourceLink,
          pdfSourceLinks: nextLinks,
          excerptBlocks: nextBlocks,
          tags: Array.from(new Set([...(existing.tags || []), 'PDF요약'])),
        });
        setSideNoteSnippets([]);
        setExportToastMessage(`💾 '${cleanTitle}' 노트에 사이드 메모와 발췌 블록(${snippetBlocks.length}개)이 저장되었습니다!`);
        setTimeout(() => setExportToastMessage(null), 2600);
        return;
      }
    }

    const initialLinks =
      snippetLinks.length > 0
        ? snippetLinks
        : defaultDocSourceLink
        ? [defaultDocSourceLink]
        : [];
    const createdId = addNote({
      title: cleanTitle,
      content: sideNoteContent || `[${title || 'PDF 문서'} 연동 사이드 요약 노트]`,
      color: 'yellow',
      decoStyle: 'tape',
      images: snippetImages,
      pdfSourceLink: initialLinks[initialLinks.length - 1] || defaultDocSourceLink,
      pdfSourceLinks: initialLinks,
      excerptBlocks: snippetBlocks,
      checklist: [],
      tags: ['PDF요약', '발췌노트'],
      isPinned: false,
      isLocked: false,
      boardId: 'ideas',
      noteType: 'text',
      paperTemplate: 'lined',
      reminder: undefined,
    });
    // 방금 생성한 노트를 자동 연결해 다시 저장할 때 중복 노트가 생기지 않고 업데이트되도록 함
    setSideLinkedNoteId(createdId);
    setSideNoteSnippets([]);
    setExportToastMessage(`✨ '${cleanTitle}' 새 스티커 노트가 저장되어 자동 연결되었습니다!`);
    setTimeout(() => setExportToastMessage(null), 2600);
  };

  // 데스크톱 Web 단축키 & 파워 제스처 핸들러 (Ctrl+K 명령 팔레트, Ctrl+Z/Y, Ctrl+F 검색, Space 임시 손바닥 스크롤, PageUp/PageDown, Ctrl+Wheel 줌)
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e as any).isComposing || (e as any).keyCode === 229) return;

      const targetHtml = e.target as HTMLElement | null;
      const closestDialog = targetHtml?.closest?.('[role="dialog"], [aria-modal="true"]');
      const inDialog = Boolean(
        closestDialog && !closestDialog.querySelector?.('[data-pdf-workspace-root="true"]')
      );

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        if (inDialog) return;
        e.preventDefault();
        setIsCommandPaletteOpen((prev) => !prev);
        return;
      }

      const tag = targetHtml?.tagName?.toLowerCase();
      const role = targetHtml?.getAttribute?.('role');
      const isRichEditor = Boolean(targetHtml?.closest?.('[data-rich-editor="true"]'));
      if (isRichEditor) {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
          e.preventDefault();
          if (e.shiftKey) {
            handleRedoRef.current();
          } else {
            handleUndoRef.current();
          }
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
          e.preventDefault();
          handleRedoRef.current();
        }
        return;
      }
      if (
        inDialog ||
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        tag === 'button' ||
        tag === 'a' ||
        role === 'button' ||
        targetHtml?.isContentEditable
      ) {
        return;
      }

      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        isSpacePanRef.current = true;
        setIsSpacePanning(true);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setIsSearchOpen((prev) => !prev);
      } else if (e.key === 'PageDown' || e.key === 'ArrowRight') {
        if (!selectedTextBoxId && !selectedPageImageIdRef.current) {
          e.preventDefault();
          setCurrentPage((p) => Math.min(totalPages, p + 1));
        }
      } else if (e.key === 'PageUp' || e.key === 'ArrowLeft') {
        if (!selectedTextBoxId && !selectedPageImageIdRef.current) {
          e.preventDefault();
          setCurrentPage((p) => Math.max(1, p - 1));
        }
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedPageImageIdRef.current) {
          e.preventDefault();
          const targetId = selectedPageImageIdRef.current;
          pushUndoSnapshot(strokesRef.current, textBoxesRef.current, '이미지 삭제');
          const nextImgs = pageImagesRef.current.filter((img) => img.id !== targetId);
          pageImagesRef.current = nextImgs;
          setPageImages(nextImgs);
          setSelectedPageImageId(null);
          return;
        }
        if (selectedStrokeIdsRef.current.length > 0) {
          handleDeleteSelection();
        }
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === '1' || e.key === '2' || e.key === '3')) {
        e.preventDefault();
        const slotIdx = Number(e.key) - 1;
        const slot = penActionsRef.current.favoritePens[slotIdx];
        if (slot) {
          penActionsRef.current.selectSlot(slot.id);
        }
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        penActionsRef.current.toggleEraser();
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        penActionsRef.current.exitEraserToPen();
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        isSpacePanRef.current = false;
        setIsSpacePanning(false);
      }
    };

    const handleWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        const targetHtml = e.target as HTMLElement | null;
        const closestDialog = targetHtml?.closest?.('[role="dialog"], [aria-modal="true"]');
        if (closestDialog && !closestDialog.querySelector?.('[data-pdf-workspace-root="true"]')) return;
        const inCanvasViewport = Boolean(
          targetHtml?.closest?.('[data-pdf-canvas-viewport="true"]')
        );
        if (!inCanvasViewport) return;
        e.preventDefault();
        const delta = e.deltaY < 0 ? 0.1 : -0.1;
        setZoomLevel((z) => Math.max(0.5, Math.min(2.2, Number((z + delta).toFixed(2)))));
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('wheel', handleWheel);
    };
  }, [undoStack, redoStack, selectedStrokeIds, totalPages, selectedTextBoxId]);

  // 페이지 이미지 삽입 / 클립보드 붙여넣기 / 드래그앤드롭 / 이동·크기 조절 핸들러
  const insertBlobsToWorkspace = React.useCallback(
    async (blobs: Blob[], target: 'page' | 'sidenote', sourceLabel: string) => {
      if (!blobs.length) return;
      if (target === 'sidenote') {
        const addedSnips: SideNoteSnippetItem[] = [];
        for (const blob of blobs) {
          try {
            const norm = await normalizeWebImage(blob, { maxWidth: 260, maxHeight: 220 });
            addedSnips.push({
              id: `sidesnip_img_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              imageDataUrl: norm.uri,
              extractedText: '',
              pageNumber: currentPageRef.current,
              docName: title,
              createdAt: Date.now(),
            });
          } catch {
            // skip unreadable blob
          }
        }
        if (addedSnips.length > 0) {
          setSideNoteSnippets((prev) => [...addedSnips, ...prev]);
          setExportToastMessage(`🖼️ ${sourceLabel} ${addedSnips.length}장이 사이드 노트에 추가되었습니다!`);
          setTimeout(() => setExportToastMessage(null), 2200);
        }
        return;
      }

      const curPage = currentPageRef.current;
      const addedImgs: NoteImage[] = [];
      for (let i = 0; i < blobs.length; i++) {
        try {
          const norm = await normalizeWebImage(blobs[i], { maxWidth: 280, maxHeight: 240 });
          addedImgs.push(
            buildNoteImageFromNormalized(norm, {
              pageIndex: curPage,
              x: Math.min(380, 72 + i * 24),
              y: Math.min(620, 120 + i * 24),
            })
          );
        } catch {
          // skip unreadable blob
        }
      }
      if (addedImgs.length === 0) {
        setExportToastMessage('이미지를 불러오지 못했습니다. PNG/JPG 파일인지 확인해 주세요.');
        setTimeout(() => setExportToastMessage(null), 2200);
        return;
      }
      setPageImages((prev) => [...prev, ...addedImgs]);
      setSelectedPageImageId(addedImgs[addedImgs.length - 1].id);
      setExportToastMessage(
        `🖼️ ${sourceLabel} 적정 크기(${addedImgs[0].customWidth}px)로 P.${curPage}에 삽입됨 · 드래그로 이동/크기 조절`
      );
      setTimeout(() => setExportToastMessage(null), 2600);
    },
    [title]
  );

  const handlePickPageImages = React.useCallback(async () => {
    const picked = await pickImagesFromDevice({ maxWidth: 280, maxHeight: 240 });
    if (!picked.length) return;
    const curPage = currentPageRef.current;
    const added = picked.map((norm, i) =>
      buildNoteImageFromNormalized(norm, {
        pageIndex: curPage,
        x: Math.min(380, 72 + i * 24),
        y: Math.min(620, 120 + i * 24),
      })
    );
    setPageImages((prev) => [...prev, ...added]);
    setSelectedPageImageId(added[added.length - 1].id);
    setExportToastMessage(`🖼️ 사진 ${added.length}장이 P.${curPage}에 적정 크기로 삽입되었습니다!`);
    setTimeout(() => setExportToastMessage(null), 2400);
  }, []);

  const handlePickSideNoteImages = React.useCallback(async () => {
    const picked = await pickImagesFromDevice({ maxWidth: 260, maxHeight: 220 });
    if (!picked.length) return;
    const addedSnips: SideNoteSnippetItem[] = picked.map((norm) => ({
      id: `sidesnip_img_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      imageDataUrl: norm.uri,
      extractedText: '',
      pageNumber: currentPageRef.current,
      docName: title,
      createdAt: Date.now(),
    }));
    setSideNoteSnippets((prev) => [...addedSnips, ...prev]);
    setExportToastMessage(`🖼️ 사진 ${addedSnips.length}장이 사이드 노트에 추가되었습니다!`);
    setTimeout(() => setExportToastMessage(null), 2200);
  }, [title]);

  const handlePasteSideNoteClipboard = React.useCallback(async () => {
    const { blobs, errorMessage } = await readImagesFromClipboardApi();
    if (errorMessage) {
      setExportToastMessage(errorMessage);
      setTimeout(() => setExportToastMessage(null), 2400);
      return;
    }
    await insertBlobsToWorkspace(blobs, 'sidenote', '클립보드 이미지');
  }, [insertBlobsToWorkspace]);

  const handleUpdatePageImage = React.useCallback((imgId: string, partial: Partial<NoteImage>) => {
    setPageImages((prev) => prev.map((img) => (img.id === imgId ? { ...img, ...partial } : img)));
  }, []);

  const handleDeletePageImage = React.useCallback((imgId: string) => {
    pushUndoSnapshot(strokesRef.current, textBoxesRef.current, '이미지 삭제');
    const nextImgs = pageImagesRef.current.filter((img) => img.id !== imgId);
    pageImagesRef.current = nextImgs;
    setPageImages(nextImgs);
    setSelectedPageImageId((cur) => (cur === imgId ? null : cur));
  }, []);

  const handleDuplicatePageImage = React.useCallback((img: NoteImage) => {
    const copy: NoteImage = {
      ...img,
      id: `img_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      x: Math.min(460, (img.x ?? 72) + 28),
      y: Math.min(720, (img.y ?? 120) + 28),
    };
    setPageImages((prev) => [...prev, copy]);
    setSelectedPageImageId(copy.id);
  }, []);

  // 웹 Ctrl+V 클립보드 이미지 붙여넣기 & 파일 드래그앤드롭 지원 (페이지 / 사이드 노트 자동 분기)
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (isPdfMode && isPdfLauncherOpen) return;

    const onPaste = (e: ClipboardEvent) => {
      const blobs = extractImageBlobsFromPasteEvent(e);
      if (!blobs.length) return;
      e.preventDefault();
      const activeTag = (document.activeElement as HTMLElement | null)?.tagName?.toLowerCase();
      const target: 'page' | 'sidenote' =
        isSideNoteOpen && (activeTag === 'input' || activeTag === 'textarea') ? 'sidenote' : 'page';
      void insertBlobsToWorkspace(blobs, target, '클립보드 이미지');
    };

    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes('Files')) {
        e.preventDefault();
      }
    };

    const onDrop = (e: DragEvent) => {
      const files = extractImageFilesFromDropEvent(e);
      if (!files.length) return;
      e.preventDefault();
      void insertBlobsToWorkspace(files, 'page', '드롭 이미지');
    };

    window.addEventListener('paste', onPaste);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, [isPdfMode, isPdfLauncherOpen, isSideNoteOpen, insertBlobsToWorkspace]);

  // 지우개 터치/드래그 시 해당 스트로크 정밀 검출 및 동기 삭제 (획 전체 vs 닿은 부분 + 형광펜 전용 + 레이어 보호)
  const handleEraseAt = (x: number, y: number) => {
    const curPage = currentPageRef.current;
    const currentList = strokesRef.current;
    const lockedLayerIds = new Set(layersRef.current.filter((l) => l.locked).map((l) => l.id));
    const curLayerId = activeLayerIdRef.current || 'layer_main';
    const radius = eraserRadiusRef.current;

    if (eraserModeRef.current === 'standard') {
      const nextList: StrokeWithPage[] = [];
      let changed = false;
      for (const s of currentList) {
        if (
          s.pageIndex === curPage &&
          !lockedLayerIds.has(s.layerId || 'layer_main') &&
          (!eraseActiveLayerOnlyRef.current || (s.layerId || 'layer_main') === curLayerId) &&
          (!eraseHighlighterOnlyRef.current || s.tool === 'highlighter') &&
          strokeHitsEraser(s, x, y, radius)
        ) {
          changed = true;
          if (s.tool === 'shape' || !s.points || s.points.length <= 1) {
            continue;
          }
          const segments = splitPointsByEraser(s.points, x, y, radius + (s.width ? s.width / 2 : 2));
          segments.forEach((segPts, idx) => {
            nextList.push({
              ...s,
              id: idx === 0 ? s.id : `${s.id}_seg_${Date.now()}_${idx}`,
              points: segPts,
            });
          });
        } else {
          nextList.push(s);
        }
      }
      if (!changed) return;
      hasErasedInThisDragRef.current = true;
      strokesRef.current = nextList;
      setStrokes(nextList);
      return;
    }

    const toErase = currentList.filter(
      (s) =>
        s.pageIndex === curPage &&
        !lockedLayerIds.has(s.layerId || 'layer_main') &&
        (!eraseActiveLayerOnlyRef.current || (s.layerId || 'layer_main') === curLayerId) &&
        (!eraseHighlighterOnlyRef.current || s.tool === 'highlighter') &&
        strokeHitsEraser(s, x, y, radius)
    );
    if (toErase.length === 0) return;

    hasErasedInThisDragRef.current = true;
    const erasedIds = new Set(toErase.map((s) => s.id));
    const remaining = currentList.filter((s) => !erasedIds.has(s.id));
    strokesRef.current = remaining;
    setStrokes(remaining);
  };

  // 113 · 임시 필기 레이어(낙서/퀴즈 풀이) 일괄 정리
  const handleClearTemporaryLayers = () => {
    const tempLayerIds = new Set(layersRef.current.filter((l) => l.isTemporary).map((l) => l.id));
    const hasTemp = strokesRef.current.some(
      (s) => s.isTemporary || (s.layerId && tempLayerIds.has(s.layerId))
    );
    if (!hasTemp) {
      setExportToastMessage('정리할 임시 레이어 필기가 없습니다.');
      setTimeout(() => setExportToastMessage(null), 1800);
      return;
    }
    pushUndoSnapshot(strokesRef.current, textBoxesRef.current, '임시 레이어 비우기');
    const remaining = strokesRef.current.filter(
      (s) => !(s.isTemporary || (s.layerId && tempLayerIds.has(s.layerId)))
    );
    strokesRef.current = remaining;
    setStrokes(remaining);
    setExportToastMessage('🧹 임시 필기 레이어 내용을 일괄 삭제했습니다.');
    setTimeout(() => setExportToastMessage(null), 2000);
  };

  // 118 · 현재 페이지 텍스트 상자 왼쪽 정렬 / 세로 간격 균등 배치
  const handleAlignTextBoxes = (mode: 'left' | 'center' | 'distribute_v') => {
    const curPage = currentPageRef.current;
    const pageBoxes = textBoxesRef.current.filter((t) => (t.pageIndex || 1) === curPage);
    if (pageBoxes.length < 2) return;
    pushUndoSnapshot(strokesRef.current, textBoxesRef.current, '상자 정렬/배치');
    const sorted = [...pageBoxes].sort((a, b) => a.y - b.y);
    const updatedMap = new Map<string, FreeTextBox>();
    if (mode === 'left') {
      const targetX = Math.min(...sorted.map((b) => b.x));
      for (const b of sorted) updatedMap.set(b.id, { ...b, x: targetX });
    } else if (mode === 'center') {
      const avgX = sorted.reduce((acc, b) => acc + b.x, 0) / sorted.length;
      for (const b of sorted) updatedMap.set(b.id, { ...b, x: Math.round(avgX) });
    } else if (mode === 'distribute_v' && sorted.length >= 2) {
      const minY = sorted[0].y;
      const maxY = sorted[sorted.length - 1].y;
      const step = (maxY - minY) / Math.max(1, sorted.length - 1);
      sorted.forEach((b, idx) => {
        updatedMap.set(b.id, { ...b, y: Math.round(minY + idx * step) });
      });
    }
    const nextBoxes = textBoxesRef.current.map((b) => updatedMap.get(b.id) || b);
    textBoxesRef.current = nextBoxes;
    setTextBoxes(nextBoxes);
    setExportToastMessage('📐 텍스트 상자 정렬 및 간격을 균등 배치했습니다.');
    setTimeout(() => setExportToastMessage(null), 1800);
  };

  // 119 · 반복 기호/좌표축 스탬프 묶음 삽입
  const handleInsertSymbolStamp = (kind: 'axes' | 'check' | 'star' | 'arrow_math') => {
    const curPage = currentPageRef.current;
    const cx = 180;
    const cy = 220;
    if (kind === 'axes') {
      pushUndoSnapshot(strokesRef.current, textBoxesRef.current, '좌표축 삽입');
      const axisStrokes: StrokeWithPage[] = [
        {
          id: `sym_ax_${Date.now()}_x`,
          points: [{ x: cx - 70, y: cy }, { x: cx + 70, y: cy }],
          color: '#1E293B',
          width: 2.5,
          tool: 'shape',
          shapeType: 'arrow',
          shapeStart: { x: cx - 70, y: cy },
          shapeEnd: { x: cx + 70, y: cy },
          pageIndex: curPage,
          layerId: activeLayerIdRef.current,
        },
        {
          id: `sym_ax_${Date.now()}_y`,
          points: [{ x: cx, y: cy + 70 }, { x: cx, y: cy - 70 }],
          color: '#1E293B',
          width: 2.5,
          tool: 'shape',
          shapeType: 'arrow',
          shapeStart: { x: cx, y: cy + 70 },
          shapeEnd: { x: cx, y: cy - 70 },
          pageIndex: curPage,
          layerId: activeLayerIdRef.current,
        },
      ];
      const next = [...strokesRef.current, ...axisStrokes];
      strokesRef.current = next;
      setStrokes(next);
    } else {
      const label = kind === 'check' ? '✓ 확인/정답' : kind === 'star' ? '★ 핵심 포인트' : '⇒ 도출';
      setPdfStamps((prev) => [
        ...prev,
        {
          id: `symst_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
          pageIndex: curPage,
          x: cx,
          y: cy,
          label,
          color: kind === 'check' ? '#059669' : '#D97706',
          rotation: 0,
        },
      ]);
    }
    setExportToastMessage(`✨ P.${curPage}에 빠른 필기 기호를 삽입했습니다.`);
    setTimeout(() => setExportToastMessage(null), 1600);
  };

  // 127 · PDF 페이지 여백 확장 (쪽별 또는 문서 전체 일괄 + 1단계 되돌리기)
  const handleSetPageMargin = (cfg: PdfPageMarginConfig, applyAllPages: boolean) => {
    setPdfPageMargins((prev) => {
      setMarginUndoStack((stack) => [...stack.slice(-9), prev]);
      if (applyAllPages) {
        return { 0: cfg };
      }
      return { ...prev, [currentPageRef.current]: cfg };
    });
    setExportToastMessage(
      `📏 ${applyAllPages ? `문서 전체 ${totalPages}쪽` : `P.${currentPageRef.current}`} 필기 여백 (오른쪽 +${cfg.rightExtraPx}px / 아래 +${cfg.bottomExtraPx}px) 적용됨`
    );
    setTimeout(() => setExportToastMessage(null), 2000);
  };

  const handleUndoPageMargin = () => {
    if (marginUndoStack.length === 0) return;
    const prevMargins = marginUndoStack[marginUndoStack.length - 1];
    setMarginUndoStack((stack) => stack.slice(0, -1));
    setPdfPageMargins(prevMargins);
    setExportToastMessage('↩️ 직전 페이지 여백 설정으로 되돌렸습니다.');
    setTimeout(() => setExportToastMessage(null), 1800);
  };

  // 130 · 쪽별 가로/세로 방향 맞춤 기억
  const handleSetOrientationLock = (lock: 'auto' | 'portrait' | 'landscape') => {
    const pNum = currentPageRef.current;
    setPdfPages((prev) =>
      prev.map((pg, idx) => (idx + 1 === pNum ? { ...pg, orientationLock: lock } : pg))
    );
    if (lock === 'portrait') {
      setPageRotations((prev) => ({ ...prev, [pNum]: 0 }));
    } else if (lock === 'landscape') {
      setPageRotations((prev) => ({ ...prev, [pNum]: 90 }));
    }
    setExportToastMessage(`🔄 P.${pNum} 보기 방향 고정: ${lock === 'auto' ? '자동' : lock === 'portrait' ? '세로' : '가로'}`);
    setTimeout(() => setExportToastMessage(null), 1600);
  };

  // 현재 페이지 모든 필기 전체 삭제 (Goodnotes / Notewise 원클릭 지우개)
  const handleClearCurrentPageStrokes = () => {
    const curPage = currentPageRef.current;
    const hasPageStrokes = strokesRef.current.some((s) => s.pageIndex === curPage);
    if (hasPageStrokes) {
      pushUndoSnapshot();
      const remaining = strokesRef.current.filter((s) => s.pageIndex !== curPage);
      strokesRef.current = remaining;
      setStrokes(remaining);
      setExportToastMessage(`P.${curPage} 페이지의 모든 필기가 삭제되었습니다.`);
      setTimeout(() => setExportToastMessage(null), 1800);
    }
  };

  // 텍스트 상자 업데이트 및 삭제 (서식·크기·간격·이동·텍스트 변경에 실행 취소 지원)
  const handleUpdateTextBox = (
    id: string,
    updates: Partial<FreeTextBox>,
    options?: { recordUndo?: boolean }
  ) => {
    const isFormattingChange =
      updates.fontSize !== undefined ||
      updates.fontFamily !== undefined ||
      updates.color !== undefined ||
      updates.backgroundColor !== undefined ||
      updates.letterSpacing !== undefined ||
      updates.lineHeightMultiplier !== undefined ||
      updates.paragraphSpacing !== undefined ||
      updates.textAlign !== undefined ||
      updates.indentLevel !== undefined ||
      (updates.spans !== undefined && updates.text === undefined);

    if (options?.recordUndo) {
      const now = Date.now();
      if (isFormattingChange) {
        pushUndoSnapshot(strokesRef.current, textBoxesRef.current, '텍스트 서식 변경');
        lastTextUndoAtRef.current = 0;
      } else if (updates.text !== undefined) {
        if (now - lastTextUndoAtRef.current > 900) {
          pushUndoSnapshot(strokesRef.current, textBoxesRef.current, '텍스트 입력');
        }
        lastTextUndoAtRef.current = now;
      }
    }

    const next = textBoxesRef.current.map((t) => (t.id === id ? { ...t, ...updates } : t));
    textBoxesRef.current = next;
    setTextBoxes(next);
  };

  const handleDeleteTextBox = (id: string) => {
    pushUndoSnapshot(strokesRef.current, textBoxesRef.current, '텍스트 상자 삭제');
    const next = textBoxesRef.current.filter((t) => t.id !== id);
    textBoxesRef.current = next;
    setTextBoxes(next);
    if (selectedTextBoxId === id) setSelectedTextBoxId(null);
  };

  // 페이지별 필기 획 수 집계 (Organize Pages 뷰용)
  const strokeCountsByPage = React.useMemo(() => {
    const map: Record<number, number> = {};
    for (const s of strokes) {
      const p = s.pageIndex || 1;
      map[p] = (map[p] || 0) + 1;
    }
    return map;
  }, [strokes]);

  const buildOrganizeState = (): PdfOrganizeDocumentState<StrokeWithPage> => ({
    pdfPages,
    pageImages,
    pageOverlays,
    strokes: strokesRef.current,
    textBoxes,
    audioNotes,
    pdfStamps,
    pdfRedactions,
    pdfComments,
    pageRotations,
    pageTemplates,
    pdfPageMargins,
    pdfHighlights,
    bookmarkedPages,
    pdfOutline,
    totalPages,
  });

  const applyOrganizeState = (
    nextState: PdfOrganizeDocumentState<StrokeWithPage>,
    targetPage: number
  ) => {
    setPdfPages(nextState.pdfPages);
    setPageImages(nextState.pageImages);
    if (nextState.pageOverlays !== undefined) {
      setPageOverlays(nextState.pageOverlays);
    }
    strokesRef.current = nextState.strokes;
    setStrokes(nextState.strokes);
    setTextBoxes(nextState.textBoxes);
    setAudioNotes(nextState.audioNotes);
    setPdfStamps(nextState.pdfStamps);
    setPdfRedactions(nextState.pdfRedactions);
    setPdfComments(nextState.pdfComments);
    setPageRotations(nextState.pageRotations);
    setPageTemplates(nextState.pageTemplates);
    if (nextState.pdfPageMargins !== undefined) {
      setPdfPageMargins(nextState.pdfPageMargins);
    }
    if (nextState.pdfHighlights !== undefined) {
      setPdfHighlights(nextState.pdfHighlights);
    }
    setBookmarkedPages(nextState.bookmarkedPages);
    if (nextState.pdfOutline !== undefined) {
      setPdfOutline(nextState.pdfOutline);
    }
    setTotalPages(nextState.totalPages);
    setCurrentPage(targetPage);
  };

  // 썸네일 오버뷰 & 페이지 구성: 페이지 복제 (첨부 사진·회전·필기·주석·스탬프·먹칠·속지 동기 복제)
  const handleDuplicatePage = (pNum: number) => {
    const { nextState, duplicatedPageNumber } = duplicatePdfPageState(
      buildOrganizeState(),
      pNum,
      title,
      isPdfMode
    );
    applyOrganizeState(nextState, duplicatedPageNumber);
    setExportToastMessage(
      `📄 페이지 ${pNum}이(가) 페이지 ${duplicatedPageNumber}으로 복제되었습니다`
    );
    setTimeout(() => setExportToastMessage(null), 1800);
  };

  const [pendingPageDeletion, setPendingPageDeletion] = useState<number[]>([]);

  useWebEscapeKey(isExportModalOpen, () => setIsExportModalOpen(false));
  useWebEscapeKey(isPageJumpModalOpen, () => setIsPageJumpModalOpen(false));
  useWebEscapeKey(isAddPageTemplateModalOpen, () => setIsAddPageTemplateModalOpen(false));
  useWebEscapeKey(editingPresetIndex !== null, () => setEditingPresetIndex(null));
  useWebEscapeKey(activePenPopover !== null, () => setActivePenPopover(null));
  useWebEscapeKey(isFullscreen, () => setIsFullscreen(false));
  useWebEscapeKey(pendingPageDeletion.length > 0, () => setPendingPageDeletion([]));
  useWebEscapeKey(
    Boolean(
      selectedStrokeIds.length > 0 ||
        capturedBlockResult ||
        capturedBlockRect ||
        snippetDraftRect ||
        redactDraftRect ||
        isAppendNotePickerOpen ||
        selectedTextBoxId ||
        selectedPageImageId ||
        isColorPickerOpen ||
        isTemplateMenuOpen ||
        isSearchOpen
    ),
    () => {
      if (selectedStrokeIdsRef.current.length > 0) {
        setSelectedStrokeIds([]);
        setSelectionBBox(null);
      }
      clearCapturedBlock();
      setSnippetDraftRect(null);
      setRedactDraftRect(null);
      setSelectedTextBoxId(null);
      setSelectedPageImageId(null);
      setIsColorPickerOpen(false);
      setIsTemplateMenuOpen(false);
      setIsSearchOpen(false);
    },
    { priority: 2 }
  );
  const capturePageState = () => ({
    pdfPages, strokes, textBoxes, audioNotes, pageImages, pageOverlays, pdfStamps, pdfRedactions,
    pdfComments, pageRotations, pageTemplates, pdfPageMargins, pdfHighlights, bookmarkedPages, pdfOutline, totalPages,
  });
  type PageState = ReturnType<typeof capturePageState>;
  useEffect(() => {
    if (pdfWorkspaceTab !== 'annotate') {
      setIsSideNoteOpen(false);
      setIsOverviewOpen(false);
      setIsSearchOpen(false);
      setIsViewExtrasOpen(false);
    }
  }, [pdfWorkspaceTab]);

  const [pageDeletionUndo, setPageDeletionUndo] = useState<{
    before: PageState; after: PageState; previousPage: number;
  } | null>(null);

  const applyPageState = (state: PageState, page: number) => {
    setPdfPages(state.pdfPages);
    strokesRef.current = state.strokes;
    setStrokes(state.strokes);
    setTextBoxes(state.textBoxes);
    setAudioNotes(state.audioNotes);
    setPageImages(state.pageImages);
    setPageOverlays(state.pageOverlays);
    setPdfStamps(state.pdfStamps);
    setPdfRedactions(state.pdfRedactions);
    setPdfComments(state.pdfComments);
    setPageRotations(state.pageRotations);
    setPageTemplates(state.pageTemplates);
    setPdfPageMargins(state.pdfPageMargins);
    setPdfHighlights(state.pdfHighlights);
    setBookmarkedPages(state.bookmarkedPages);
    setPdfOutline(state.pdfOutline);
    setTotalPages(state.totalPages);
    setCurrentPage(page);
    setUndoStack([]);
    setRedoStack([]);
  };

  const requestPageDeletion = (pages: number[]) => {
    const selection = [...new Set(pages.filter((page) => page >= 1 && page <= totalPages))].sort((a, b) => a - b);
    if (!selection.length) return;
    if (selection.length >= totalPages) {
      setExportToastMessage('최소 한 쪽은 남겨야 합니다.');
      return;
    }
    setPendingPageDeletion(selection);
  };
  const handleDeletePage = (page: number) => requestPageDeletion([page]);
  const handleBatchDeletePages = requestPageDeletion;

  const confirmPageDeletion = () => {
    const before = capturePageState();
    const deletionResult = deletePdfPagesState(buildOrganizeState(), pendingPageDeletion);
    if (!deletionResult) {
      setPendingPageDeletion([]);
      return;
    }
    const { nextState, pageMap } = deletionResult;
    const after: PageState = {
      pdfPages: nextState.pdfPages,
      strokes: nextState.strokes,
      textBoxes: nextState.textBoxes,
      audioNotes: nextState.audioNotes,
      pageImages: nextState.pageImages,
      pageOverlays: nextState.pageOverlays || [],
      pdfStamps: nextState.pdfStamps,
      pdfRedactions: nextState.pdfRedactions,
      pdfComments: nextState.pdfComments,
      pageRotations: nextState.pageRotations,
      pageTemplates: nextState.pageTemplates,
      pdfPageMargins: nextState.pdfPageMargins || {},
      pdfHighlights: nextState.pdfHighlights || [],
      bookmarkedPages: nextState.bookmarkedPages,
      pdfOutline: nextState.pdfOutline || [],
      totalPages: nextState.totalPages,
    };
    const nextPage = pageMap.get(currentPage) ?? Math.min(
      after.totalPages, currentPage - pendingPageDeletion.filter((page) => page < currentPage).length);
    setPendingPageDeletion([]);
    setExportToastMessage(null);
    setPageDeletionUndo({ before, after, previousPage: currentPage });
    applyPageState(after, nextPage);
  };

  const currentPageState = capturePageState();
  const canUndoPageDeletion = pageDeletionUndo && (Object.keys(currentPageState) as (keyof PageState)[])
    .every((key) => key === 'pdfPages'
      ? pdfPages.length === pageDeletionUndo.after.pdfPages.length &&
        pdfPages.every((page, index) => page.id === pageDeletionUndo.after.pdfPages[index].id)
      : currentPageState[key] === pageDeletionUndo.after[key]);
  const deletionItemCount = (items: { pageIndex?: number }[]) =>
    items.filter((item) => pendingPageDeletion.includes(item.pageIndex || 1)).length;

  // Adobe Acrobat 페이지 구성: 드래그 앤 드롭 및 화살표를 통한 임의 위치 페이지 이동 (첨부 사진·회전·필기·주석 동기 이동)
  const handleMovePage = (fromPage: number, toPage: number) => {
    if (fromPage === toPage || fromPage < 1 || fromPage > totalPages || toPage < 1 || toPage > totalPages) return;
    const nextState = movePdfPageState(buildOrganizeState(), fromPage, toPage);
    applyOrganizeState(nextState, toPage);
    setExportToastMessage(`🗂️ P.${fromPage} → P.${toPage} 위치로 페이지가 이동되었습니다.`);
    setTimeout(() => setExportToastMessage(null), 1800);
  };

  // 특정 페이지 90도 회전
  const handleRotatePageAt = (pNum: number) => {
    setPageRotations((prev) => {
      const cur = prev[pNum] || 0;
      const next = (cur + 90) % 360;
      setExportToastMessage(`🔄 P.${pNum} 페이지 회전: ${next}°`);
      setTimeout(() => setExportToastMessage(null), 1500);
      return { ...prev, [pNum]: next };
    });
  };

  // 특정 페이지 뒤에 새 빈 페이지 삽입 (뒤쪽 페이지들의 사진·회전·필기·주석을 모두 +1 시프트)
  const handleInsertBlankPageAfter = (afterPage: number) => {
    const { nextState, insertedPageNumber } = insertBlankPdfPageState(
      buildOrganizeState(),
      afterPage,
      title
    );
    applyOrganizeState(nextState, insertedPageNumber);
    setExportToastMessage(`➕ P.${insertedPageNumber} 위치에 새 빈 페이지가 삽입되었습니다.`);
    setTimeout(() => setExportToastMessage(null), 1800);
  };

  // Adobe Acrobat 스타일 PDF 병합 및 다른 PDF 페이지 복사·드래그 삽입 (사진·회전·주석·계층 목차 포함 동기 병합)
  const handleMergePages = (
    incomingPages: PdfPageData[],
    sourceNote: Note | null,
    position: 'append' | 'prepend' | 'after_current',
    customInsertIndex?: number,
    selectedSourcePageNums?: number[],
    incomingOutline?: PdfOutlineItem[]
  ) => {
    if (!incomingPages || incomingPages.length === 0) return;
    const { nextState, insertIndex } = mergePdfPagesState(
      buildOrganizeState(),
      incomingPages,
      sourceNote,
      position,
      currentPage,
      customInsertIndex,
      selectedSourcePageNums,
      incomingOutline
    );
    applyOrganizeState(nextState, insertIndex + 1);
    setPdfWorkspaceTab('organize');
    setExportToastMessage(
      `📑 P.${insertIndex + 1} 위치에 ${incomingPages.length}페이지가 삽입되었습니다! (총 ${nextState.totalPages}페이지 · 드래그하여 위치 이동 가능)`
    );
    setTimeout(() => setExportToastMessage(null), 3000);
  };

  // Adobe Acrobat 스타일 PDF 분할 및 추출 (첨부 사진·회전·필기·주석·목차를 새 문서에 모두 보존)
  const handleSplitPages = async (
    selectedPageNums: number[],
    removeOriginalPages: boolean,
    newDocTitle: string
  ) => {
    if (!selectedPageNums || selectedPageNums.length === 0) return;
    const { extractedState, remainingState } = splitPdfPagesState(
      buildOrganizeState(),
      selectedPageNums,
      removeOriginalPages
    );
    if (extractedState.pdfPages.length === 0) return;

    const finalNewTitle = newDocTitle.endsWith('.pdf') ? newDocTitle : `${newDocTitle}.pdf`;
    const safeExtractedSummary = extractedState.pdfPages[0]
      ? getUnredactedPdfPageText(
          extractedState.pdfPages[0],
          1,
          extractedState.pdfRedactions,
          extractedState.pageOverlays,
          pageLayout.width || 720,
          pageLayout.height || 1018
        ).content.slice(0, 180)
      : '';

    addNote({
      title: finalNewTitle,
      pdfName: finalNewTitle,
      pdfDocUid: `pdfdoc_split_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      pdfPages: extractedState.pdfPages,
      content:
        safeExtractedSummary ||
        `[분할 추출된 PDF] 원본: ${title} (${extractedState.pdfPages.length}페이지)`,
      color: 'paper',
      decoStyle: 'minimal',
      images: extractedState.pageImages,
      ...(extractedState.pageOverlays && extractedState.pageOverlays.length > 0
        ? { pageOverlays: extractedState.pageOverlays }
        : {}),
      checklist: [],
      tags: ['PDF', '분할문서'],
      isPinned: false,
      isLocked: Boolean(initialNote?.isLocked),
      ...(initialNote?.isLocked && initialNote?.lockPin ? { lockPin: initialNote.lockPin } : {}),
      strokes: extractedState.strokes,
      textBoxes: extractedState.textBoxes,
      audioNotes: extractedState.audioNotes,
      pdfStamps: extractedState.pdfStamps,
      pdfRedactions: extractedState.pdfRedactions,
      pdfComments: extractedState.pdfComments,
      pdfWatermark,
      pdfHeaderFooter,
      pdfMeta,
      pdfOutline: extractedState.pdfOutline,
      paperTemplate,
      boardId: 'ideas',
      noteType: 'pdf',
      bookmarkedPages: extractedState.bookmarkedPages,
      pageTemplates: extractedState.pageTemplates,
      pageRotations: extractedState.pageRotations,
      ...(extractedState.pdfPageMargins && Object.keys(extractedState.pdfPageMargins).length > 0
        ? { pdfPageMargins: extractedState.pdfPageMargins }
        : {}),
      ...(extractedState.pdfHighlights && extractedState.pdfHighlights.length > 0
        ? { pdfHighlights: extractedState.pdfHighlights }
        : {}),
      ...(layers.length > 0 ? { layers } : {}),
      totalPages: extractedState.totalPages,
    });

    if (remainingState) {
      await waitForNotesWrite();
      if (useNoteStore.getState().storageSaveError) {
        setExportToastMessage('⚠️ 추출 문서 저장에 실패해 원본 문서를 그대로 유지했습니다.');
        setTimeout(() => setExportToastMessage(null), 3200);
        return;
      }
      applyOrganizeState(remainingState, 1);
      setPdfWorkspaceTab('organize');
      setExportToastMessage(
        `✂️ '${finalNewTitle}'(${extractedState.pdfPages.length}장)으로 분리 완료! 현재 문서에는 ${remainingState.pdfPages.length}장이 남았습니다.`
      );
    } else {
      setExportToastMessage(
        `✂️ '${finalNewTitle}'(${extractedState.pdfPages.length}장) 새 PDF 메모가 워크스페이스에 생성되었습니다!`
      );
    }
    setTimeout(() => setExportToastMessage(null), 3200);
  };

  // 분할/추출한 페이지를 실제 .pdf 바이너리 파일로 즉시 다운로드 (외부 뷰어 및 재오픈 검증용)
  const handleDownloadSplitPdf = async (selectedPageNums: number[], newDocTitle: string) => {
    if (!selectedPageNums || selectedPageNums.length === 0) return;
    const { extractedState } = splitPdfPagesState(buildOrganizeState(), selectedPageNums, false);
    if (extractedState.pdfPages.length === 0) return;
    const finalNewTitle = newDocTitle.endsWith('.pdf') ? newDocTitle : `${newDocTitle}.pdf`;
    setExportToastMessage(`⏳ '${finalNewTitle}' 분할 PDF 파일 생성 중...`);
    try {
      const ok = await exportDocumentToRealPdf({
        title: finalNewTitle,
        totalPages: extractedState.totalPages,
        pageWidth: pageLayout.width || 720,
        pageHeight: pageLayout.height || 1018,
        isPdfMode: true,
        isNightMode,
        defaultTemplate: paperTemplate,
        pageTemplates: extractedState.pageTemplates,
        pageRotations: extractedState.pageRotations,
        pdfPages: extractedState.pdfPages,
        strokes: extractedState.strokes.filter(
          (s) => !s.layerId || !hiddenLayerIds.has(s.layerId)
        ),
        textBoxes: extractedState.textBoxes.filter(
          (tb) => !tb.layerId || !hiddenLayerIds.has(tb.layerId)
        ),
        stamps: extractedState.pdfStamps,
        redactions: extractedState.pdfRedactions,
        pageImages: extractedState.pageImages,
        pageOverlays: extractedState.pageOverlays || [],
        pageMargins: extractedState.pdfPageMargins,
        pageHighlights: (extractedState.pdfHighlights || []).filter(
          (hl) => !hl.layerId || !hiddenLayerIds.has(hl.layerId)
        ),
        watermark: pdfWatermark,
        headerFooter: pdfHeaderFooter,
        meta: pdfMeta,
        pdfOutline: extractedState.pdfOutline,
      });
      setExportToastMessage(
        ok
          ? `📄 '${finalNewTitle}' (${extractedState.totalPages}페이지) 분할 PDF가 다운로드되었습니다!`
          : '⚠️ PDF 내보내기는 웹 브라우저 환경에서 지원됩니다.'
      );
      setTimeout(() => setExportToastMessage(null), 3200);
    } catch (err) {
      console.warn('Split PDF download failed:', err);
      setExportToastMessage('⚠️ 분할 PDF 생성 중 오류가 발생했습니다.');
      setTimeout(() => setExportToastMessage(null), 2600);
    }
  };

  // 먹칠(Redaction) 영역이 제외된 안전한 PDF 페이지 및 텍스트 상자 (문서 내 검색 & 전체 텍스트 복사 공용)
  const unredactedDocumentPages = React.useMemo(() => {
    if (!isPdfMode) return [];
    const fallbackPages = activeDocument ? activeDocument.pages : [];
    return getUnredactedNotePdfPages(
      {
        pdfPages,
        pdfRedactions,
        pageOverlays,
      },
      fallbackPages
    );
  }, [isPdfMode, pdfPages, pdfRedactions, pageOverlays, activeDocument]);

  const unredactedTextBoxes = React.useMemo(
    () =>
      getUnredactedTextBoxes(
        textBoxes,
        pdfRedactions,
        pageOverlays,
        pageLayout.width || 720,
        pageLayout.height || 1018
      ),
    [textBoxes, pdfRedactions, pageOverlays, pageLayout.width, pageLayout.height]
  );

  // 문서 내 단어 검색 일치 목록 및 위치 탐색 (먹칠된 문장·단어 완전 제외)
  const searchMatches = React.useMemo(() => {
    if (!searchQuery.trim() || !isPdfMode || unredactedDocumentPages.length === 0) return [];
    const q = searchQuery.toLowerCase();
    const safeRegex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
    return unredactedDocumentPages
      .map((p) => {
        const contentCount = (p.content.toLowerCase().match(safeRegex) || []).length;
        const titleCount = p.title.toLowerCase().includes(q) ? 1 : 0;
        const subCount = p.subtitle.toLowerCase().includes(q) ? 1 : 0;
        const tbCount = unredactedTextBoxes
          .filter((tb) => (tb.pageIndex || 1) === p.pageNumber)
          .reduce(
            (sum, tb) => sum + ((tb.text || '').toLowerCase().match(safeRegex) || []).length,
            0
          );
        return {
          pageNumber: p.pageNumber,
          title: p.title,
          count: contentCount + titleCount + subCount + tbCount,
        };
      })
      .filter((m) => m.count > 0);
  }, [searchQuery, isPdfMode, unredactedDocumentPages, unredactedTextBoxes]);

  const totalSearchCount = React.useMemo(() => {
    return searchMatches.reduce((acc, m) => acc + m.count, 0);
  }, [searchMatches]);

  const jumpToPageWithHistory = React.useCallback(
    (targetPage: number) => {
      const clamped = Math.max(1, Math.min(totalPages, targetPage));
      const cur = currentPageRef.current;
      if (clamped !== cur) {
        setPageJumpHistory((prev) => ({
          back: [...prev.back.slice(-24), cur],
          forward: [],
        }));
      }
      setCurrentPage(clamped);
    },
    [totalPages]
  );

  const handleNavigateJumpBack = React.useCallback(() => {
    setPageJumpHistory((prev) => {
      if (prev.back.length === 0) return prev;
      const target = prev.back[prev.back.length - 1];
      const cur = currentPageRef.current;
      setCurrentPage(target);
      setExportToastMessage(`⬅️ 이전 열람 위치(P.${target})로 돌아왔습니다.`);
      setTimeout(() => setExportToastMessage(null), 1600);
      return {
        back: prev.back.slice(0, -1),
        forward: [cur, ...prev.forward.slice(0, 24)],
      };
    });
  }, []);

  const handleNavigateJumpForward = React.useCallback(() => {
    setPageJumpHistory((prev) => {
      if (prev.forward.length === 0) return prev;
      const target = prev.forward[0];
      const cur = currentPageRef.current;
      setCurrentPage(target);
      setExportToastMessage(`➡️ 다음 열람 위치(P.${target})로 이동했습니다.`);
      setTimeout(() => setExportToastMessage(null), 1600);
      return {
        back: [...prev.back.slice(-24), cur],
        forward: prev.forward.slice(1),
      };
    });
  }, []);

  const handleNextSearchMatch = () => {
    if (searchMatches.length === 0) return;
    const nextIdx = (activeSearchIndex + 1) % searchMatches.length;
    setActiveSearchIndex(nextIdx);
    const targetPage = searchMatches[nextIdx].pageNumber;
    jumpToPageWithHistory(targetPage);
    setExportToastMessage(`🔍 '${searchQuery}' 검색 결과: P.${targetPage} (${nextIdx + 1}/${searchMatches.length})`);
    setTimeout(() => setExportToastMessage(null), 1800);
  };

  const handlePrevSearchMatch = () => {
    if (searchMatches.length === 0) return;
    const prevIdx = (activeSearchIndex - 1 + searchMatches.length) % searchMatches.length;
    setActiveSearchIndex(prevIdx);
    const targetPage = searchMatches[prevIdx].pageNumber;
    jumpToPageWithHistory(targetPage);
    setExportToastMessage(`🔍 '${searchQuery}' 검색 결과: P.${targetPage} (${prevIdx + 1}/${searchMatches.length})`);
    setTimeout(() => setExportToastMessage(null), 1800);
  };

  // pdfcraft-main/crates/redact/src/patterns.rs 기반: 현재 페이지 민감정보 패턴 자동 탐지 및 일괄 먹칠
  const handleAutoRedactSensitivePatterns = () => {
    const curPage = currentPageRef.current;
    const pageObj = pdfPages[curPage - 1];
    if (!pageObj) return;
    const { redactions: newRects, matches } = buildPatternRedactionRectsForPage(
      pageObj,
      curPage,
      ['phone', 'email', 'credit-card', 'ssn'],
      pageLayout.width || 720,
      pageLayout.height || 1018
    );
    if (newRects.length === 0) {
      setExportToastMessage(`🛡️ P.${curPage}에서 전화번호·이메일·카드·주민번호 패턴이 발견되지 않았습니다.`);
      setTimeout(() => setExportToastMessage(null), 2200);
      return;
    }
    setPdfRedactions((prev) => [...prev, ...newRects]);
    const labels = Array.from(new Set(matches.map((m) => m.label))).join('·');
    setExportToastMessage(
      `🛡️ P.${curPage} 민감정보 ${newRects.length}건(${labels}) 자동 영구 먹칠 완료!`
    );
    setTimeout(() => setExportToastMessage(null), 2600);
  };

  // pdfcraft-main/crates/audit/src/lib.rs 기반: 위장 먹칠(Faux Redaction) 감사 및 정식 먹칠 일괄 전환
  const handleAuditAndFixFauxRedactions = () => {
    const findings = auditPdfFauxRedactions(
      {
        pdfPages,
        strokes,
        pdfRedactions,
        pageOverlays,
      },
      pageLayout.width || 720,
      pageLayout.height || 1018
    );
    if (findings.length === 0) {
      setExportToastMessage(`✅ 위장 먹칠 감사 통과: 어두운 펜/도형 아래에 노출된 텍스트가 없습니다.`);
      setTimeout(() => setExportToastMessage(null), 2400);
      return;
    }
    const newRedactions = findings.map((f) => f.suggestedRedactionRect);
    setPdfRedactions((prev) => [...prev, ...newRedactions]);
    setExportToastMessage(
      `🛡️ 위장 먹칠 ${findings.length}건을 발견하여 정식 영구 먹칠(검색·복사 차단)로 전환했습니다!`
    );
    setTimeout(() => setExportToastMessage(null), 2800);
  };

  // 공간 오디오 핀 위치 및 재생 속성(배속·A-B 구간반복·마커·제목) 변경 및 관리
  const handleUpdateAudioPos = (id: string, x: number, y: number) => {
    setAudioNotes((prev) =>
      prev.map((a) => (a.id === id ? { ...a, x, y } : a))
    );
  };

  const handleUpdateAudio = (id: string, partial: Partial<AudioNote>) => {
    setAudioNotes((prev) =>
      prev.map((a) => (a.id === id ? { ...a, ...partial } : a))
    );
  };

  const handleDeleteAudio = (id: string) => {
    setAudioNotes((prev) => prev.filter((a) => a.id !== id));
  };

  const handleStopRecording = (newAudio: AudioNote) => {
    const curPage = currentPageRef.current;
    const pageAudios = audioNotes.filter((a) => (a.pageIndex || 1) === curPage);
    const seq = pageAudios.length + 1;
    const placedAudio: AudioNote = {
      ...newAudio,
      pageIndex: curPage,
      title: `P.${curPage} 녹음 ${seq > 1 ? seq : ''}`.trim(),
      x: 60,
      y: 80 + (pageAudios.length * 48) % 600,
    };
    setAudioNotes((prev) => [...prev, placedAudio]);
    setIsRecording(false);
  };

  // 인쇄 및 PDF 내보내기 (사이드바·도구모음을 제외한 순수 문서·주석 시트 인쇄)
  const handleExportPdfOrPrint = async () => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      setIsExportModalOpen(false);
      setExportToastMessage('🖨️ 인쇄용 고해상도 문서 시트를 준비하고 있습니다...');
      try {
        await printPdfDocumentPages({
          title: title || 'StickyCraft_Document.pdf',
          totalPages,
          pageWidth: pageLayout.width || 720,
          pageHeight: pageLayout.height || 1018,
          isPdfMode,
          isNightMode,
          defaultTemplate: paperTemplate,
          pageTemplates,
          pageRotations,
          pdfPages,
          strokes: strokesRef.current.filter((s) => !s.layerId || !hiddenLayerIds.has(s.layerId)),
          textBoxes: textBoxes.filter((tb) => !tb.layerId || !hiddenLayerIds.has(tb.layerId)),
          stamps: pdfStamps,
          redactions: pdfRedactions,
          pageImages,
          pageOverlays,
          watermark: pdfWatermark,
          headerFooter: pdfHeaderFooter,
          meta: pdfMeta,
          pdfOutline,
          pageMargins: pdfPageMargins,
          pageHighlights: pdfHighlights.filter((hl) => !hl.layerId || !hiddenLayerIds.has(hl.layerId)),
        });
        setExportToastMessage(null);
      } catch (err) {
        console.warn('Print preparation failed:', err);
        setExportToastMessage('⚠️ 인쇄 미리보기 준비 중 오류가 발생했습니다.');
        setTimeout(() => setExportToastMessage(null), 2500);
      }
      return;
    }
    Alert.alert('인쇄', '인쇄는 웹 브라우저에서 사용할 수 있습니다.');
    setIsExportModalOpen(false);
  };

  // 문서 전체 텍스트 및 주석 클립보드 복사 (먹칠된 문장·주석 완전 제외 & 실제 클립보드 성공 여부 검증)
  const handleCopyDocumentContent = async () => {
    let fullText = `[StickyCraft 문서: ${title}]\n\n`;
    if (isPdfMode && unredactedDocumentPages.length > 0) {
      unredactedDocumentPages.forEach((p) => {
        fullText += `--- 페이지 ${p.pageNumber}: ${p.title} ---\n`;
        if (p.subtitle) fullText += `${p.subtitle}\n`;
        fullText += `${p.content}\n\n`;
      });
    }
    if (unredactedTextBoxes.length > 0) {
      fullText += `[추가 텍스트 메모 및 주석 (${unredactedTextBoxes.length}건)]\n`;
      unredactedTextBoxes.forEach((tb, i) => {
        fullText += `${i + 1}. (P.${tb.pageIndex || 1}) ${tb.text || '(빈 메모)'}\n`;
      });
      fullText += '\n';
    }
    if (audioNotes.length > 0) {
      fullText += `[녹음된 음성 메모 (${audioNotes.length}건)]\n`;
      audioNotes.forEach((a, i) => {
        const mins = Math.floor(a.duration / 60);
        const secs = a.duration % 60;
        fullText += `${i + 1}. (P.${a.pageIndex || 1}) ${mins}분 ${secs}초 녹음 파일\n`;
      });
    }

    const copied = await copyTextToClipboard(fullText);
    setExportToastMessage(
      copied
        ? '문서 텍스트를 복사했습니다.'
        : '문서 텍스트를 복사하지 못했습니다. 클립보드 접근을 확인하세요.'
    );
    setTimeout(() => setExportToastMessage(null), 3000);
    setIsExportModalOpen(false);
  };

  // 내보내기 전 민감정보(PII) & 위장 먹칠 사전 검토 요약
  const preExportAuditSummary = React.useMemo(() => {
    if (!isPdfMode || !isExportModalOpen) {
      return { unredactedPiiCount: 0, fauxRedactionCount: 0, flaggedPages: [] as number[] };
    }
    const pw = pageLayout.width || 720;
    const ph = pageLayout.height || 1018;
    let unredactedPiiCount = 0;
    const flaggedSet = new Set<number>();
    pdfPages.forEach((pg, idx) => {
      const pNum = idx + 1;
      const res = buildPatternRedactionRectsForPage(
        pg,
        pNum,
        ['phone', 'email', 'credit-card', 'ssn'],
        pw,
        ph
      );
      const pageRedactions = pdfRedactions.filter((r) => r.pageIndex === pNum);
      const uncovered = res.redactions.filter(
        (cand) =>
          !pageRedactions.some(
            (ex) =>
              cand.x < ex.x + ex.width &&
              cand.x + cand.width > ex.x &&
              cand.y < ex.y + ex.height &&
              cand.y + cand.height > ex.y
          )
      );
      if (uncovered.length > 0) {
        unredactedPiiCount += uncovered.length;
        flaggedSet.add(pNum);
      }
    });
    const faux = auditPdfFauxRedactions(
      { pdfPages, strokes, pdfRedactions, pageOverlays },
      pw,
      ph
    );
    faux.forEach((f) => flaggedSet.add(f.pageNumber));
    return {
      unredactedPiiCount,
      fauxRedactionCount: faux.length,
      flaggedPages: Array.from(flaggedSet).sort((a, b) => a - b),
    };
  }, [
    isPdfMode,
    isExportModalOpen,
    pdfPages,
    pdfRedactions,
    strokes,
    pageOverlays,
    pageLayout.width,
    pageLayout.height,
  ]);

  // JSON 데이터 백업 파일 다운로드
  const handleExportBackupJson = () => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') {
      setIsExportModalOpen(false);
      setExportToastMessage('문서 편집용 JSON은 웹에서 내보낼 수 있습니다.');
      setTimeout(() => setExportToastMessage(null), 3000);
      return;
    }
    const backupData = {
      ...autosaveSnapshot,
      title,
      isPdfMode,
      pageRotations,
      exportedAt: new Date().toISOString(),
    };
    const jsonStr = JSON.stringify(backupData, null, 2);
    const exportFileName = `${title.replace(/\.pdf$/i, '')}_backup.json`;
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = exportFileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    setLastExportArtifact({
      kind: 'json',
      fileName: exportFileName,
      verifiedClean: true,
      redactionCount: pdfRedactions.length,
      pageCount: totalPages,
    });
    setExportToastMessage('편집용 JSON 다운로드를 요청했습니다.');
    setTimeout(() => setExportToastMessage(null), 3000);
  };

  // 실제 .pdf 바이너리 파일 다운로드 (pdf-lib 엔진: 원본 이미지·필기·스탬프·워터마크·머리글·먹칠·회전 모두 반영)
  const handleExportRealPdfBinary = async () => {
    const outName = `${(title || 'StickyCraft_Document').replace(/\.pdf$/i, '')}.pdf`;
    setExportToastMessage('⏳ 실제 PDF(.pdf) 문서를 합성하여 생성하는 중...');
    try {
      let ocrFontStatus: PdfOcrFontExportStatus | null = null;
      const ok = await exportDocumentToRealPdf({
        title: title || 'StickyCraft_Document.pdf',
        totalPages,
        pageWidth: pageLayout.width || 720,
        pageHeight: pageLayout.height || 1018,
        isPdfMode,
        isNightMode,
        defaultTemplate: paperTemplate,
        pageTemplates,
        pageRotations,
        pdfPages,
        strokes: strokesRef.current.filter((s) => !s.layerId || !hiddenLayerIds.has(s.layerId)),
        textBoxes: textBoxes.filter((tb) => !tb.layerId || !hiddenLayerIds.has(tb.layerId)),
        stamps: pdfStamps,
        redactions: pdfRedactions,
        pageImages,
        pageOverlays,
        watermark: pdfWatermark,
        headerFooter: pdfHeaderFooter,
        meta: pdfMeta,
        pdfOutline,
        pageMargins: pdfPageMargins,
        pageHighlights: pdfHighlights.filter((hl) => !hl.layerId || !hiddenLayerIds.has(hl.layerId)),
        onOcrFontStatus: (status) => {
          ocrFontStatus = status;
        },
      });
      if (ok) {
        const cleanedPages = getUnredactedNotePdfPages(
          { pdfPages, pdfRedactions, pageOverlays },
          activeDocument ? activeDocument.pages : []
        );
        const verifiedClean = cleanedPages.length === pdfPages.length || !isPdfMode;
        setLastExportArtifact({
          kind: 'pdf',
          fileName: outName,
          verifiedClean,
          redactionCount: pdfRedactions.length,
          pageCount: totalPages,
        });
      }
      const status = ocrFontStatus as PdfOcrFontExportStatus | null;
      let ocrSuffix = '';
      if (ok && status) {
        if (status.embeddedNonAsciiSpans > 0) {
          ocrSuffix = ` · 한글 검색 레이어 ${status.embeddedNonAsciiSpans}건 포함(NanumGothic)`;
        }
        if (status.skippedNonAsciiSpans > 0) {
          ocrSuffix += ` · 미지원 문자/폰트 로드 실패 ${status.skippedNonAsciiSpans}건 제외`;
        } else if (status.droppedUnsupportedGlyphs > 0) {
          ocrSuffix += ` · 미지원 기호 ${status.droppedUnsupportedGlyphs}자 제외`;
        }
      }
      setExportToastMessage(
        ok
          ? `📄 '${outName}' 실제 PDF 저장 완료! (먹칠 ${pdfRedactions.length}건 사후 검증 완료)${ocrSuffix}`
          : '⚠️ PDF 내보내기는 웹 브라우저 환경에서 지원됩니다.'
      );
      setTimeout(() => setExportToastMessage(null), ocrSuffix ? 4800 : 3200);
    } catch (err) {
      console.warn('Real PDF export failed:', err);
      setExportToastMessage('⚠️ PDF 생성 중 오류가 발생했습니다.');
      setTimeout(() => setExportToastMessage(null), 2500);
    }
  };

  // 현재 페이지를 2x HiDPI PNG 이미지 파일로 다운로드
  const handleExportCurrentPagePng = async () => {
    setExportToastMessage(`⏳ P.${currentPage} 페이지를 고해상도 PNG 이미지로 저장 중...`);
    const curPageObj = pdfPages[currentPage - 1] || null;
    const pageGeo = computeEffectivePageGeometry(
      pageLayout.width || 720,
      pageLayout.height || 1018,
      currentPage,
      pdfPageMargins,
      curPageObj
    );
    const ok = await exportPageToPngFile({
      fileNameBase: title || 'StickyCraft_Page',
      pageNumber: currentPage,
      totalPages,
      pageWidth: pageGeo.totalWidth,
      pageHeight: pageGeo.totalHeight,
      basePageWidth: pageGeo.baseWidth,
      basePageHeight: pageGeo.baseHeight,
      marginConfig: resolvePageMarginConfig(currentPage, pdfPageMargins, curPageObj),
      isPdfMode,
      isNightMode,
      paperTemplate: pageTemplates[currentPage] || paperTemplate,
      pdfPage: curPageObj,
      strokes: strokesRef.current.filter((s) => (s.pageIndex || 1) === currentPage),
      textBoxes: textBoxes.filter((t) => (t.pageIndex || 1) === currentPage),
      stamps: pdfStamps.filter((s) => s.pageIndex === currentPage),
      redactions: pdfRedactions.filter((r) => r.pageIndex === currentPage),
      pageImages: pageImages.filter((img) => (img.pageIndex || 1) === currentPage),
      pageOverlays: pageOverlays.filter((ov) => (ov.pageIndex || 1) === currentPage),
      pageHighlights: pdfHighlights.filter((hl) => hl.pageIndex === currentPage),
      watermark: pdfWatermark,
      headerFooter: pdfHeaderFooter,
      rotationDeg: pageRotations[currentPage] || 0,
    });
    if (ok) {
      setLastExportArtifact({
        kind: 'png',
        fileName: `${(title || 'StickyCraft_Page').replace(/\.pdf$/i, '')}_P${currentPage}.png`,
        verifiedClean: true,
        redactionCount: pdfRedactions.filter((r) => r.pageIndex === currentPage).length,
        pageCount: 1,
      });
    }
    setExportToastMessage(
      ok
        ? `🖼️ P.${currentPage} 고해상도 PNG 이미지가 다운로드되었습니다!`
        : '⚠️ PNG 이미지 저장에 실패했습니다.'
    );
    setTimeout(() => setExportToastMessage(null), 2800);
  };

  const handleShareLastExported = async () => {
    const fileLabel = lastExportArtifact?.fileName || `${title || 'StickyCraft_Document'}.pdf`;
    const shareMessage = `[StickyCraft Pro] ${fileLabel} (${totalPages}쪽 · 내보내기 완료)`;
    try {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && typeof (navigator as any).share === 'function') {
        await (navigator as any).share({
          title: fileLabel,
          text: shareMessage,
        });
        return;
      }
      if (Platform.OS !== 'web') {
        await Share.share({
          title: fileLabel,
          message: shareMessage,
        });
        return;
      }
    } catch {
      // User dismissed share sheet or share unavailable; fallback to clipboard notice below
    }
    const copied = await copyTextToClipboard(shareMessage);
    setExportToastMessage(
      copied
        ? `📤 공유용 문서 정보("${fileLabel}")를 클립보드에 복사했습니다.`
        : '공유 기능이 현재 기기에서 지원되지 않습니다.'
    );
    setTimeout(() => setExportToastMessage(null), 2400);
  };

  // 다중 페이지 일괄 90° 회전
  const handleBatchRotatePages = (pageNums: number[]) => {
    if (!pageNums || pageNums.length === 0) return;
    setPageRotations((prev) => {
      const next = { ...prev };
      for (const p of pageNums) {
        next[p] = ((prev[p] || 0) + 90) % 360;
      }
      return next;
    });
    setExportToastMessage(`🔄 선택한 ${pageNums.length}개 페이지가 일괄 90° 회전되었습니다!`);
    setTimeout(() => setExportToastMessage(null), 2200);
  };

  // 매 N페이지마다 자동 일괄 분할 (Split every N pages)
  const handleSplitEveryNPages = (
    chunkSize: number,
    baseTitle: string,
    customTitles?: string[]
  ) => {
    const size = Math.max(1, chunkSize);
    const total = pdfPages.length;
    if (total < 2) return;
    let createdCount = 0;
    for (let start = 1; start <= total; start += size) {
      const end = Math.min(total, start + size - 1);
      const nums: number[] = [];
      for (let p = start; p <= end; p++) nums.push(p);
      const label = start === end ? `P${start}` : `P${start}-${end}`;
      const customName = customTitles?.[createdCount]?.trim();
      handleSplitPages(nums, false, customName || `${baseTitle}_${label}.pdf`);
      createdCount++;
    }
    setExportToastMessage(
      `📚 ${size}장씩 총 ${createdCount}개의 분할 PDF 문서가 보관함에 일괄 생성되었습니다!`
    );
    setTimeout(() => setExportToastMessage(null), 3200);
  };

  // 병합 결과를 현재 문서 수정 대신 새 PDF 노트로 생성
  const handleCreateMergedPdfNote = (
    mergedPages: PdfPageData[],
    newDocTitle: string,
    mergedOutline?: PdfOutlineItem[]
  ) => {
    const finalTitle = newDocTitle.toLowerCase().endsWith('.pdf')
      ? newDocTitle
      : `${newDocTitle}.pdf`;
    addNote({
      title: finalTitle,
      content: `${finalTitle} (총 ${mergedPages.length}쪽 병합 문서)`,
      noteType: 'pdf',
      pdfName: finalTitle,
      pdfDocUid: `pdfdoc_merged_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      pdfPages: mergedPages,
      pdfOutline: mergedOutline || [],
      totalPages: mergedPages.length,
      color: 'paper',
      decoStyle: 'minimal',
      images: [],
      checklist: [],
      tags: ['PDF', '병합문서'],
      isPinned: false,
      isLocked: false,
      audioNotes: [],
      boardId: initialNote?.boardId || 'ideas',
      paperTemplate,
    });
    setExportToastMessage(
      `✓ 새 병합 PDF '${finalTitle}' (${mergedPages.length}쪽)가 보관함에 생성되었습니다!`
    );
    setTimeout(() => setExportToastMessage(null), 3000);
  };

  // 스탬프 배치 / 먹칠 / 수정 테이프 / 전자 서명 배치 핸들러
  const placeStampAt = (x: number, y: number, pageNum = currentPageRef.current) => {
    const preset = activeStampPresetRef.current;
    const effW = effectivePageGeoRef.current.totalWidth || 720;
    const effH = effectivePageGeoRef.current.totalHeight || 1018;
    const newStamp: PdfStampItem = {
      id: `stmp_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      pageIndex: pageNum,
      x: Math.max(12, Math.min(effW - 150, x - 68)),
      y: Math.max(12, Math.min(effH - 56, y - 22)),
      label: preset.label,
      sublabel: preset.sublabel,
      color: preset.color,
      rotation: -8,
    };
    setPdfStamps((prev) => [...prev, newStamp]);
    setExportToastMessage(`💮 P.${pageNum}에 [${preset.label}] 스탬프가 찍혔습니다.`);
    setTimeout(() => setExportToastMessage(null), 1800);
  };

  const finalizeRedactionRect = (
    startX: number,
    startY: number,
    endX: number,
    endY: number,
    pageNum = currentPageRef.current
  ) => {
    const x = Math.max(0, Math.min(startX, endX));
    const y = Math.max(0, Math.min(startY, endY));
    const width = Math.abs(endX - startX);
    const height = Math.abs(endY - startY);
    if (width < 12 || height < 10) return;
    const pw = Math.max(1, effectivePageGeoRef.current.totalWidth || 720);
    const ph = Math.max(1, effectivePageGeoRef.current.totalHeight || 1018);
    const newRedaction: PdfRedactionRect = {
      id: `rdct_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      pageIndex: pageNum,
      x: Math.round(x),
      y: Math.round(y),
      width: Math.round(width),
      height: Math.round(height),
      nx: Math.max(0, Math.min(1, x / pw)),
      ny: Math.max(0, Math.min(1, y / ph)),
      nw: Math.max(0, Math.min(1, width / pw)),
      nh: Math.max(0, Math.min(1, height / ph)),
      reason: 'REDACTED',
    };
    setPdfRedactions((prev) => [...prev, newRedaction]);
    setExportToastMessage(
      `⬛ 민감정보 먹칠 적용 완료 (검색·전체 복사·블록 발췌·PDF 저장 시 영구 마스킹)`
    );
    setTimeout(() => setExportToastMessage(null), 2200);
  };

  const finalizeWhiteoutRect = (
    startX: number,
    startY: number,
    endX: number,
    endY: number,
    pageNum = currentPageRef.current
  ) => {
    const x = Math.max(0, Math.min(startX, endX));
    const y = Math.max(0, Math.min(startY, endY));
    const width = Math.abs(endX - startX);
    const height = Math.abs(endY - startY);
    if (width < 12 || height < 10) return;
    pushUndoSnapshot();
    const newWhiteout: PageOverlayItem = {
      id: `wht_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      pageIndex: pageNum,
      type: 'whiteout',
      x: Math.round(x),
      y: Math.round(y),
      width: Math.round(width),
      height: Math.round(height),
      whiteoutColor: isNightMode ? '#0F172A' : '#FFFFFF',
      layerId: activeLayerIdRef.current,
    };
    setPageOverlays((prev) => [...prev, newWhiteout]);
    setSelectedOverlayId(newWhiteout.id);
    setExportToastMessage('🩹 수정 테이프를 적용했습니다. 선택 후 삭제하거나 위에 글자를 적으세요.');
    setTimeout(() => setExportToastMessage(null), 2400);
  };

  const handleApplySignatureOverlay = (dataUrl: string, sigWidth: number, sigHeight: number) => {
    const pNum = currentPageRef.current;
    const effW = effectivePageGeoRef.current.totalWidth || 720;
    const effH = effectivePageGeoRef.current.totalHeight || 1018;
    const w = Math.max(64, Math.min(effW - 40, Math.round(sigWidth || 160)));
    const h = Math.max(40, Math.min(effH - 40, Math.round(sigHeight || 80)));
    pushUndoSnapshot();
    const overlay: PageOverlayItem = {
      id: `sig_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      pageIndex: pNum,
      type: 'image',
      x: Math.max(24, Math.round((effW - w) * 0.72)),
      y: Math.max(24, Math.round((effH - h) * 0.74)),
      width: w,
      height: h,
      uri: dataUrl,
      layerId: activeLayerIdRef.current,
    };
    setPageOverlays((prev) => [...prev, overlay]);
    setSelectedOverlayId(overlay.id);
    setIsSignatureModalOpen(false);
    setActiveTool('hand');
    setExportToastMessage(`✒️ P.${pNum}에 서명·인감이 배치되었습니다. 드래그하여 위치를 조절할 수 있습니다.`);
    setTimeout(() => setExportToastMessage(null), 2600);
  };

  const placeCommentPinAt = (x: number, y: number, pageNum = currentPageRef.current) => {
    const newThread: PdfCommentThread = {
      id: `cmnt_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      pageIndex: pageNum,
      x: Math.max(16, Math.min((pageLayout.width || 720) - 44, Math.round(x))),
      y: Math.max(16, Math.min((pageLayout.height || 1018) - 44, Math.round(y))),
      resolved: false,
      createdAt: Date.now(),
      messages: [
        {
          id: `cmsg_${Date.now()}`,
          author: pdfMeta.author || '검토자',
          text: `P.${pageNum} (${Math.round(x)}, ${Math.round(y)}) 위치 검토 메모`,
          createdAt: Date.now(),
        },
      ],
    };
    setPdfComments((prev) => [...prev, newThread]);
    setActiveCommentThreadId(newThread.id);
    setIsCommentsDrawerOpen(true);
    setExportToastMessage(`💬 P.${pageNum}에 스레드 댓글 핀이 추가되었습니다.`);
    setTimeout(() => setExportToastMessage(null), 2000);
  };

  // 문서 단어 수 & 주석 통계 실시간 집계
  const documentWordStats = React.useMemo(
    () =>
      computeDocumentWordStats({
        pdfPages,
        currentPage,
        totalPages,
        strokes,
        textBoxes,
        stamps: pdfStamps,
        redactions: pdfRedactions,
        comments: pdfComments,
      }),
    [pdfPages, currentPage, totalPages, strokes, textBoxes, pdfStamps, pdfRedactions, pdfComments]
  );

  // 역방향 사용처 집계 ("이 PDF / 이 쪽을 발췌해 사용한 메모 목록")
  const pdfUsageBacklinks = React.useMemo(() => {
    if (!isPdfMode) return [];
    const currentPdfDescriptor = {
      id: activeNoteId || initialNote?.id || '',
      pdfDocUid: pdfDocUidRef.current,
      pdfName: title,
      title,
      pdfPages,
      noteType: 'pdf',
    } as Note;
    return findPdfUsageBacklinks(notes, currentPdfDescriptor);
  }, [isPdfMode, notes, activeNoteId, initialNote?.id, title, pdfPages]);

  const currentPageUsageBacklinks = React.useMemo(
    () => pdfUsageBacklinks.filter((b) => b.resolvedPageNumber === currentPage),
    [pdfUsageBacklinks, currentPage]
  );

  // Ctrl+K 명령 팔레트 전체 명령 목록 ('읽기' / '필기' / '페이지' / '내보내기' 통일 그룹)
  const commandPaletteItems: PdfCommandItem[] = React.useMemo(
    () => [
      {
        id: 'view-single',
        label: '보기: 단일 페이지 (단일)',
        description: '한 페이지씩 집중해서 필기 및 주석 작업',
        category: '읽기',
        keywords: 'single 단일 한쪽',
        onExecute: () => handleSwitchViewLayout('single'),
      },
      {
        id: 'view-continuous',
        label: '보기: 연속 세로 스크롤 (연속)',
        description: '모든 페이지를 위아래로 끊김 없이 연속 스크롤하며 열람 및 필기',
        category: '읽기',
        keywords: 'continuous 연속 스크롤 전체',
        onExecute: () => handleSwitchViewLayout('continuous'),
      },
      {
        id: 'view-twoup',
        label: '보기: 양면 2페이지 나란히 보기 (양면)',
        description: '책처럼 좌우 두 페이지를 한 화면에 나란히 펼쳐서 열람 및 비교',
        category: '읽기',
        keywords: 'two-up 양면 2쪽 펼침',
        onExecute: () => handleSwitchViewLayout('two-up'),
      },
      {
        id: 'search-doc',
        label: '문서 내 키워드 검색',
        description: 'PDF 전체 페이지에서 단어를 검색하고 즉시 점프',
        category: '읽기',
        shortcut: 'Ctrl+F',
        keywords: 'search find 검색 찾기',
        onExecute: () => setIsSearchOpen(true),
      },
      {
        id: 'nav-jump-back',
        label: '이전 위치로 돌아가기 (목차·검색 복귀)',
        description: '검색이나 목차 이동 직전의 페이지 위치로 즉시 복귀',
        category: '읽기',
        keywords: 'back history 이전 뒤로 복귀 점프',
        onExecute: handleNavigateJumpBack,
      },
      {
        id: 'toggle-night',
        label: isNightMode ? '주간 모드로 전환' : '야간 다크 모드로 전환',
        description: '눈부심 방지 다크 리더 모드 토글',
        category: '읽기',
        keywords: 'night dark 야간 다크',
        onExecute: () => setIsNightMode((p) => !p),
      },
      {
        id: 'modal-compare',
        label: '문서 비교 (Compare PDFs)',
        description: '현재 PDF와 다른 PDF 문서의 페이지별 추가/삭제된 줄 차이점 비교',
        category: '읽기',
        keywords: 'compare diff 비교 차이',
        onExecute: () => setIsCompareModalOpen(true),
      },
      {
        id: 'modal-props',
        label: '문서 속성 및 단어 수 / 주석 통계',
        description: '작성자·주제·키워드 메타데이터 편집 및 페이지/전체 단어·글자 수 확인',
        category: '읽기',
        keywords: 'properties word count 속성 통계 단어 글자수 메타데이터',
        onExecute: () => setIsPropertiesModalOpen(true),
      },
      {
        id: 'tool-stamp',
        label: '스탬프 (승인 / 초안 / 기밀 / 검토 완료)',
        description: '페이지 원하는 위치에 시각적 스탬프 이미지 배치',
        category: '필기',
        keywords: 'stamp 스탬프 도장 승인 기밀 초안',
        onExecute: () => {
          setPdfWorkspaceTab('annotate');
          setActiveTool('stamp');
        },
      },
      {
        id: 'tool-redact',
        label: '영구 먹칠 (민감정보 영구 삭제)',
        description: '개인정보나 기밀 문구를 드래그해 내보내기/복사 시 원본 텍스트 영구 제거',
        category: '필기',
        keywords: 'redact 먹칠 가림 개인정보 마스킹',
        onExecute: () => {
          setPdfWorkspaceTab('annotate');
          setActiveTool('redact');
        },
      },
      {
        id: 'tool-redact-patterns',
        label: '민감정보 패턴 자동 먹칠 (전화 · 이메일 · 카드 · 주민번호)',
        description: '현재 페이지의 전화번호·이메일·Luhn 카드번호·주민번호를 자동 탐지해 영구 먹칠',
        category: '필기',
        keywords: 'pattern redact 전화번호 이메일 신용카드 주민등록번호 개인정보 자동 먹칠',
        onExecute: handleAutoRedactSensitivePatterns,
      },
      {
        id: 'tool-audit-faux-redactions',
        label: '위장 먹칠 보안 감사 및 영구 먹칠 전환',
        description: '검은 펜이나 도형으로만 가려진 위장 먹칠을 정식 영구 먹칠로 전환',
        category: '필기',
        keywords: 'audit faux redaction 위장 먹칠 보안 감사 검증',
        onExecute: handleAuditAndFixFauxRedactions,
      },
      {
        id: 'tool-comment',
        label: '댓글핀 & 스레드 검토 목록',
        description: '페이지 좌표에 댓글 핀을 찍고 답글/미해결/완료 상태 관리',
        category: '필기',
        keywords: 'comment 댓글 코멘트 리뷰 검토',
        onExecute: () => {
          setPdfWorkspaceTab('annotate');
          setActiveTool('comment');
          setIsCommentsDrawerOpen(true);
        },
      },
      {
        id: 'tool-snippet',
        label: '영역 발췌 (블록 캡처 · 문장 스냅 형광펜)',
        description: '원하는 영역을 드래그해 복사, 사이드 노트 발췌 또는 문장 스냅 형광펜 적용',
        category: '필기',
        keywords: 'snippet block 블록 캡처 발췌 복사 형광펜',
        onExecute: () => {
          setPdfWorkspaceTab('annotate');
          setActiveTool('snippet');
        },
      },
      {
        id: 'modal-ocr',
        label: '한/영 OCR 텍스트 인식',
        description: '스캔/이미지 PDF 및 도표 속 한글·영문 텍스트를 인식해 검색 가능하도록 변환',
        category: '필기',
        keywords: 'ocr scan recognize 한국어 영어 한글 스캔 텍스트 인식',
        onExecute: () => setIsOcrModalOpen(true),
      },
      {
        id: 'modal-watermark',
        label: '워터마크 · 머리글 · 바닥글 · 페이지 번호',
        description: '대각선 워터마크(기밀/초안) 및 머리글·바닥글·자동 페이지 번호 구성',
        category: '페이지',
        keywords: 'watermark header footer 워터마크 머리글 바닥글 페이지번호',
        onExecute: () => setIsWatermarkModalOpen(true),
      },
      {
        id: 'tab-organize',
        label: '페이지 구성 스튜디오 (다중 선택 / 회전 / 순서 변경)',
        description: '썸네일 그리드에서 페이지를 다중 선택하여 일괄 회전·삭제·추출',
        category: '페이지',
        keywords: 'organize 페이지 구성 회전 정렬',
        onExecute: () => setPdfWorkspaceTab('organize'),
      },
      {
        id: 'tab-merge',
        label: 'PDF 병합 스튜디오 (현재 문서 삽입 / 새 PDF)',
        description: '외부 PDF 파일이나 앱 내 노트를 원하는 위치에 병합하거나 새 PDF로 결합',
        category: '페이지',
        keywords: 'merge combine 병합 합치기',
        onExecute: () => setPdfWorkspaceTab('merge'),
      },
      {
        id: 'tab-split',
        label: 'PDF 분할 및 추출 스튜디오',
        description: '특정 페이지 범위 추출 또는 매 N장마다 여러 PDF로 자동 분할',
        category: '페이지',
        keywords: 'split extract 분할 추출 나누기',
        onExecute: () => setPdfWorkspaceTab('split'),
      },
      {
        id: 'export-real-pdf',
        label: 'PDF 저장 (.pdf 내보내기)',
        description: '필기·스탬프·워터마크·먹칠이 모두 합쳐진 정식 .pdf 바이너리 파일 저장',
        category: '내보내기',
        keywords: 'export download pdf 저장 내보내기 다운로드',
        onExecute: handleExportRealPdfBinary,
      },
      {
        id: 'export-png',
        label: `현재 쪽 이미지 저장 (P.${currentPage} PNG)`,
        description: '현재 페이지를 2x HiDPI PNG 이미지 파일로 즉시 다운로드',
        category: '내보내기',
        keywords: 'png image 이미지 사진 저장',
        onExecute: handleExportCurrentPagePng,
      },
    ],
    [currentPage, isNightMode, title, totalPages, pdfPages, pdfStamps, pdfRedactions, pdfWatermark, pdfHeaderFooter, pdfMeta, handleSwitchViewLayout]
  );

  // 특정 페이지로 직접 이동 (Jump to Page)
  const handleJumpToPage = (targetNum: number) => {
    commitReadingPage(targetNum);
    triggerHaptic('pageTurn');
    setIsPageJumpModalOpen(false);
    setJumpPageInput('');
  };

  // 멀티터치 / Undo·Redo 최신 핸들러 참조
  const handleUndoRef = useRef(handleUndo);
  handleUndoRef.current = handleUndo;
  const handleRedoRef = useRef(handleRedo);
  handleRedoRef.current = handleRedo;

  // 2손가락 드래그로 스크롤 컨테이너를 실시간 부드럽게 이동 (웹/모바일 공용)
  const panScrollByDelta = (dx: number, dy: number, scrollNode?: HTMLElement | null) => {
    if (Platform.OS === 'web' && scrollNode) {
      const maxY = Math.max(0, scrollNode.scrollHeight - scrollNode.clientHeight);
      const maxX = Math.max(0, scrollNode.scrollWidth - scrollNode.clientWidth);
      const nextY = Math.max(0, Math.min(maxY, scrollNode.scrollTop - dy));
      const nextX = Math.max(0, Math.min(maxX, scrollNode.scrollLeft - dx));
      scrollNode.scrollTop = nextY;
      scrollNode.scrollLeft = nextX;
      scrollOffsetRef.current = { x: nextX, y: nextY };
      return;
    }
    const nextY = Math.max(0, scrollOffsetRef.current.y - dy);
    const nextX = Math.max(0, scrollOffsetRef.current.x - dx);
    scrollOffsetRef.current = { x: nextX, y: nextY };
    canvasScrollRef.current?.scrollTo({ x: nextX, y: nextY, animated: false });
  };

  // 터치 제스처 핸들러 (PanResponder for Mobile: 1손가락=쓰기, 펜전용ON 시 손가락=이동, 2손가락=이동+핀치줌, 2/3손가락 탭=Undo/Redo + 햅틱)
  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: (evt) => {
        if (activeToolRef.current === 'hand') return false;
        const nativeEvt: any = evt.nativeEvent;
        const touches = nativeEvt.touches || [];
        if (touches.length >= 2) return true;
        const kind = classifyPointerInput(nativeEvt);
        if (kind === 'pen' && !isPalmRejectionRef.current && !stylusAutoDetectedRef.current) {
          stylusAutoDetectedRef.current = true;
          setStylusOnlyMode(true);
          triggerHaptic('stylusDetected');
          setExportToastMessage('✏️ 전용 펜 감지 · 펜으로 필기하고 손가락으로 화면을 이동하세요');
          setTimeout(() => setExportToastMessage(null), 2600);
        }
        // 전용 펜 모드 ON + 1손가락 터치 -> ScrollView가 부드럽게 화면 이동하도록 양보
        if (isPalmRejectionRef.current && kind === 'touch') {
          triggerHaptic('gesturePanStart');
          return false;
        }
        return true;
      },
      onMoveShouldSetPanResponder: (evt) => {
        const nativeEvt: any = evt.nativeEvent;
        const touches = nativeEvt.touches || [];
        if (touches.length >= 2) return true;
        if (
          activeToolRef.current === 'hand' ||
          activeToolRef.current === 'text' ||
          activeToolRef.current === 'stamp' ||
          activeToolRef.current === 'comment'
        ) {
          return false;
        }
        const kind = classifyPointerInput(nativeEvt);
        if (isPalmRejectionRef.current && kind === 'touch') return false;
        return true;
      },
      onPanResponderGrant: (evt: GestureResponderEvent) => {
        const nativeEvt: any = evt.nativeEvent;
        const touches = nativeEvt.touches || [];
        if (touches.length >= 2) {
          if (currentStrokeRef.current) {
            currentStrokeRef.current = null;
            setCurrentStroke(null);
          }
          const p1 = { x: touches[0].pageX, y: touches[0].pageY };
          const p2 = { x: touches[1].pageX, y: touches[1].pageY };
          const dist = Math.max(10, Math.hypot(p1.x - p2.x, p1.y - p2.y));
          pinchStartDistRef.current = dist;
          pinchStartZoomRef.current = zoomLevelRef.current || 1.0;
          multiTouchRef.current = {
            active: true,
            startAt: Date.now(),
            maxFingers: touches.length,
            maxTravel: 0,
            prevMid: { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 },
            startDist: dist,
            startZoom: zoomLevelRef.current || 1.0,
            scrollNode: null,
          };
          triggerHaptic('gesturePanStart');
          return;
        }
        pinchStartDistRef.current = null;
        multiTouchRef.current.active = false;
        const kind = classifyPointerInput(nativeEvt);
        const action = resolveCanvasPointerAction({
          kind,
          activeTouchCount: touches.length || 1,
          stylusOnlyMode: isPalmRejectionRef.current,
          isHandToolActive: activeToolRef.current === 'hand',
          isStylusEraser: isStylusEraserInput(nativeEvt),
        });
        if (action === 'ignore' || action === 'pan') {
          return;
        }
        strokeStartTimeRef.current = Date.now();

    if (radialLongPressTimerRef.current) {
      clearTimeout(radialLongPressTimerRef.current);
      radialLongPressTimerRef.current = null;
    }
    if (longPressRadialEnabledRef.current && toolbarLayoutModeRef.current === 'radial') {
      radialLongPressTimerRef.current = setTimeout(() => {
        radialLongPressTimerRef.current = null;
        setCurrentStroke(null);
        currentStrokeRef.current = null;
        setRadialMenuExpanded(true);
      }, 480);
    }
        const { locationX, locationY } = evt.nativeEvent;
        if (activeToolRef.current === 'text') {
          const effGeo = effectivePageGeoRef.current;
          pushUndoSnapshot(strokesRef.current, textBoxesRef.current, '텍스트 상자 추가');
          const newBox: FreeTextBox = {
            id: 'tb_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
            x: Math.max(20, Math.min((effGeo.totalWidth || 600) - 180, locationX)),
            y: Math.max(20, Math.min((effGeo.totalHeight || 800) - 80, locationY)),
            text: '',
            fontSize: defaultTextFontSize || 18,
            fontFamily: defaultTextFontFamilyRef.current,
            color: strokeColorRef.current,
            backgroundColor: 'transparent',
            pageIndex: currentPageRef.current,
            layerId: activeLayerIdRef.current,
          };
          const next = [...textBoxesRef.current, newBox];
          textBoxesRef.current = next;
          setTextBoxes(next);
          setSelectedTextBoxId(newBox.id);
          setActiveTool('hand');
          return;
        }
        setSelectedTextBoxId(null);

        if (activeToolRef.current === 'stamp') {
          placeStampAt(locationX, locationY, currentPageRef.current);
          return;
        }

        if (activeToolRef.current === 'comment') {
          placeCommentPinAt(locationX, locationY, currentPageRef.current);
          return;
        }

        if (activeToolRef.current === 'redact') {
          const draft = {
            startX: locationX,
            startY: locationY,
            currentX: locationX,
            currentY: locationY,
          };
          redactDraftRectRef.current = draft;
          setRedactDraftRect(draft);
          return;
        }

        if (activeToolRef.current === 'whiteout') {
          const draft = {
            startX: locationX,
            startY: locationY,
            currentX: locationX,
            currentY: locationY,
          };
          whiteoutDraftRectRef.current = draft;
          setWhiteoutDraftRect(draft);
          return;
        }

        if (activeToolRef.current === 'laser') {
          if (laserFadeTimerRef.current) clearTimeout(laserFadeTimerRef.current);
          setLaserPoint({ x: locationX, y: locationY });
          setLaserTrail([{ x: locationX, y: locationY }]);
          return;
        }

        if (
          activeToolRef.current === 'snippet' ||
          (isPdfMode &&
            activeToolRef.current === 'highlighter' &&
            highlighterPdfModeRef.current === 'text_line')
        ) {
          clearCapturedBlock();
          const draft = {
            startX: locationX,
            startY: locationY,
            currentX: locationX,
            currentY: locationY,
          };
          snippetDraftRectRef.current = draft;
          setSnippetDraftRect(draft);
          return;
        }

        if (activeToolRef.current === 'lasso') {
          const sBBox = selectionBBoxRef.current;
          if (
            sBBox &&
            locationX >= sBBox.minX &&
            locationX <= sBBox.maxX &&
            locationY >= sBBox.minY &&
            locationY <= sBBox.maxY
          ) {
            setIsDraggingSelection(true);
            lassoDragStartRef.current = { x: locationX, y: locationY };
            return;
          }
          clearLassoSelection();
          setIsDraggingSelection(false);
          setSelectionRect({
            startX: locationX,
            startY: locationY,
            currentX: locationX,
            currentY: locationY,
          });
          return;
        }

        if (activeToolRef.current === 'eraser') {
          isErasingRef.current = true;
          dragStartStrokesRef.current = strokesRef.current;
          hasErasedInThisDragRef.current = false;
          handleEraseAt(locationX, locationY);
          return;
        }

        if (activeToolRef.current === 'shape') {
          const shapeStroke: StrokeWithPage = {
            id: 'strk_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
            points: [{ x: locationX, y: locationY }],
            color: strokeColorRef.current,
            width: strokeWidthRef.current,
            tool: 'shape',
            shapeType: shapeTypeRef.current,
            shapeStart: { x: locationX, y: locationY },
            shapeEnd: { x: locationX, y: locationY },
            pageIndex: currentPageRef.current,
          };
          currentStrokeRef.current = shapeStroke;
          setCurrentStroke(shapeStroke);
          return;
        }

        const newStroke: StrokeWithPage = {
          id: 'strk_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
          points: [{ x: locationX, y: locationY }],
          color: strokeColorRef.current,
          width: strokeWidthRef.current,
          tool:
            activeToolRef.current === 'highlighter'
              ? 'highlighter'
              : activeToolRef.current === 'fountain'
              ? 'fountain'
              : 'pen',
          pageIndex: currentPageRef.current,
        };
        currentStrokeRef.current = newStroke;
        setCurrentStroke(newStroke);
      },
      onPanResponderMove: (evt: GestureResponderEvent) => {
        if (radialLongPressTimerRef.current) {
          clearTimeout(radialLongPressTimerRef.current);
          radialLongPressTimerRef.current = null;
        }
        const nativeEvt: any = evt.nativeEvent;
        const touches = nativeEvt.touches || [];
        if (touches.length >= 2) {
          if (currentStrokeRef.current) {
            const elapsed = Date.now() - strokeStartTimeRef.current;
            if (
              shouldCancelAccidentalStrokeOnSecondFinger({
                strokePointCount: currentStrokeRef.current.points.length,
                strokeElapsedMs: elapsed,
              })
            ) {
              currentStrokeRef.current = null;
              setCurrentStroke(null);
            }
          }
          const p1 = { x: touches[0].pageX, y: touches[0].pageY };
          const p2 = { x: touches[1].pageX, y: touches[1].pageY };
          const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
          const dist = Math.max(10, Math.hypot(p1.x - p2.x, p1.y - p2.y));

          if (!multiTouchRef.current.active || !multiTouchRef.current.prevMid) {
            pinchStartDistRef.current = dist;
            pinchStartZoomRef.current = zoomLevelRef.current || 1.0;
            multiTouchRef.current = {
              active: true,
              startAt: Date.now(),
              maxFingers: touches.length,
              maxTravel: 0,
              prevMid: mid,
              startDist: dist,
              startZoom: zoomLevelRef.current || 1.0,
              scrollNode: null,
            };
            triggerHaptic('gesturePanStart');
          } else {
            multiTouchRef.current.maxFingers = Math.max(
              multiTouchRef.current.maxFingers,
              touches.length
            );
            const tf = computeTwoFingerTransform({
              p1,
              p2,
              prevMid: multiTouchRef.current.prevMid,
              startDist: multiTouchRef.current.startDist,
              startZoom: multiTouchRef.current.startZoom,
              prevZoom: zoomLevelRef.current || 1.0,
              minZoom: 0.6,
              maxZoom: 2.5,
            });
            multiTouchRef.current.prevMid = { x: tf.midX, y: tf.midY };
            multiTouchRef.current.maxTravel += Math.hypot(tf.panDeltaX, tf.panDeltaY);
            setZoomLevel(tf.nextZoom);
            if (Math.abs(tf.panDeltaX) > 0.5 || Math.abs(tf.panDeltaY) > 0.5) {
              panScrollByDelta(tf.panDeltaX, tf.panDeltaY);
            }
            if (tf.snappedToOne) {
              triggerHaptic('zoomSnap');
            }
          }
          return;
        }
        if (pinchStartDistRef.current !== null || multiTouchRef.current.active) return;
        const { locationX, locationY } = evt.nativeEvent;
        if (activeToolRef.current === 'laser') {
          setLaserPoint({ x: locationX, y: locationY });
          setLaserTrail((prev) => {
            const next = [...prev, { x: locationX, y: locationY }];
            return next.length > 25 ? next.slice(next.length - 25) : next;
          });
          return;
        }

        if (activeToolRef.current === 'redact') {
          if (redactDraftRectRef.current) {
            const next = { ...redactDraftRectRef.current, currentX: locationX, currentY: locationY };
            redactDraftRectRef.current = next;
            setRedactDraftRect(next);
          }
          return;
        }

        if (activeToolRef.current === 'whiteout') {
          if (whiteoutDraftRectRef.current) {
            const next = { ...whiteoutDraftRectRef.current, currentX: locationX, currentY: locationY };
            whiteoutDraftRectRef.current = next;
            setWhiteoutDraftRect(next);
          }
          return;
        }

        if (
          activeToolRef.current === 'snippet' ||
          (isPdfMode &&
            activeToolRef.current === 'highlighter' &&
            highlighterPdfModeRef.current === 'text_line')
        ) {
          if (snippetDraftRectRef.current) {
            const next = { ...snippetDraftRectRef.current, currentX: locationX, currentY: locationY };
            snippetDraftRectRef.current = next;
            setSnippetDraftRect(next);
          }
          return;
        }

        if (activeToolRef.current === 'lasso') {
          if (isDraggingSelection && lassoDragStartRef.current && selectionBBoxRef.current) {
            const dx = locationX - lassoDragStartRef.current.x;
            const dy = locationY - lassoDragStartRef.current.y;
            lassoDragStartRef.current = { x: locationX, y: locationY };
            moveSelectedLassoObjects(dx, dy);
            return;
          }
          if (selectionRectRef.current) {
            setSelectionRect((prev) =>
              prev ? { ...prev, currentX: locationX, currentY: locationY } : null
            );
          }
          return;
        }

        if (activeToolRef.current === 'eraser') {
          handleEraseAt(locationX, locationY);
          return;
        }

        if (!currentStrokeRef.current) return;

        const prevPoints = currentStrokeRef.current.points;
        const lastPt = prevPoints[prevPoints.length - 1];
        if (lastPt) {
          triggerWritingScratch(
            locationX - lastPt.x,
            locationY - lastPt.y,
            writingSoundEnabledRef.current,
            currentStrokeRef.current.tool
          );
        }

        if (currentStrokeRef.current.tool === 'shape') {
          currentStrokeRef.current = {
            ...currentStrokeRef.current,
            shapeEnd: { x: locationX, y: locationY },
          };
          setCurrentStroke(currentStrokeRef.current);
          return;
        }

        currentStrokeRef.current = {
          ...currentStrokeRef.current,
          points: [...currentStrokeRef.current.points, { x: locationX, y: locationY }],
        };
        setCurrentStroke(currentStrokeRef.current);
      },
      onPanResponderRelease: () => {
        if (radialLongPressTimerRef.current) {
          clearTimeout(radialLongPressTimerRef.current);
          radialLongPressTimerRef.current = null;
        }
        pinchStartDistRef.current = null;
        stopWritingScratch();
        if (multiTouchRef.current.active) {
          const tapAction = evaluateMultiFingerTap({
            maxFingerCount: multiTouchRef.current.maxFingers,
            durationMs: Date.now() - multiTouchRef.current.startAt,
            maxTravelPx: multiTouchRef.current.maxTravel,
          });
          multiTouchRef.current.active = false;
          multiTouchRef.current.prevMid = null;
          if (tapAction === 'undo') {
            handleUndoRef.current();
            triggerHaptic('undo');
            setExportToastMessage('↩️ 2손가락 탭: 실행 취소');
            setTimeout(() => setExportToastMessage(null), 1500);
          } else if (tapAction === 'redo') {
            handleRedoRef.current();
            triggerHaptic('redo');
            setExportToastMessage('↪️ 3손가락 탭: 다시 실행');
            setTimeout(() => setExportToastMessage(null), 1500);
          }
          return;
        }
        if (activeToolRef.current === 'laser') {
          setLaserPoint(null);
          if (laserFadeTimerRef.current) clearTimeout(laserFadeTimerRef.current);
          laserFadeTimerRef.current = setTimeout(() => {
            setLaserTrail([]);
          }, 500);
          return;
        }

        if (activeToolRef.current === 'redact') {
          const draft = redactDraftRectRef.current;
          redactDraftRectRef.current = null;
          setRedactDraftRect(null);
          if (draft) {
            finalizeRedactionRect(draft.startX, draft.startY, draft.currentX, draft.currentY);
          }
          return;
        }

        if (activeToolRef.current === 'whiteout') {
          const draft = whiteoutDraftRectRef.current;
          whiteoutDraftRectRef.current = null;
          setWhiteoutDraftRect(null);
          if (draft) {
            finalizeWhiteoutRect(draft.startX, draft.startY, draft.currentX, draft.currentY);
          }
          return;
        }

        if (
          activeToolRef.current === 'snippet' ||
          (isPdfMode &&
            activeToolRef.current === 'highlighter' &&
            highlighterPdfModeRef.current === 'text_line')
        ) {
          const isLineHl =
            isPdfMode &&
            activeToolRef.current === 'highlighter' &&
            highlighterPdfModeRef.current === 'text_line';
          const draft = snippetDraftRectRef.current;
          snippetDraftRectRef.current = null;
          setSnippetDraftRect(null);
          if (draft) {
            if (isLineHl) {
              finalizeDirectTextHighlight(draft.startX, draft.startY, draft.currentX, draft.currentY);
            } else {
              finalizeSnippetCapture(draft.startX, draft.startY, draft.currentX, draft.currentY);
            }
          }
          return;
        }

        if (activeToolRef.current === 'eraser') {
          isErasingRef.current = false;
          if (hasErasedInThisDragRef.current) {
            pushUndoSnapshot(dragStartStrokesRef.current);
            hasErasedInThisDragRef.current = false;
            if (autoDeselectEraserRef.current) {
              penActionsRef.current.exitEraserToPen();
            }
          }
          return;
        }

        if (activeToolRef.current === 'lasso') {
          if (isDraggingSelection) {
            setIsDraggingSelection(false);
            lassoDragStartRef.current = null;
            return;
          }
          const rect = selectionRectRef.current;
          if (rect) {
            const minX = Math.min(rect.startX, rect.currentX);
            const maxX = Math.max(rect.startX, rect.currentX);
            const minY = Math.min(rect.startY, rect.currentY);
            const maxY = Math.max(rect.startY, rect.currentY);
            const width = maxX - minX;
            const height = maxY - minY;

            if (width > 4 || height > 4) {
              selectObjectsInMarquee(minX, minY, maxX, maxY);
            }
          }
          setSelectionRect(null);
          return;
        }

        const finished = currentStrokeRef.current;
        currentStrokeRef.current = null;
        setCurrentStroke(null);

        if (finished && finished.tool === 'shape' && finished.shapeStart && finished.shapeEnd) {
          const dist = Math.hypot(
            finished.shapeEnd.x - finished.shapeStart.x,
            finished.shapeEnd.y - finished.shapeStart.y
          );
          if (dist > 6) {
            pushUndoSnapshot();
            const nextStrokes = [...strokesRef.current, finished];
            strokesRef.current = nextStrokes;
            setStrokes(nextStrokes);
          }
          return;
        }

        if (finished && finished.points.length > 0) {
          commitDrawnStrokeWithShapeSnap(finished);
        }
      },
    })
  ).current;

  // 손바닥 도구(Hand Tool) 공통 Grab-to-Scroll 핸들러 (꾹 누르고 위아래/좌우 밀기 + 자연스러운 관성 스크롤)
  const findScrollableAncestor = (startEl: HTMLElement | null): HTMLElement | null => {
    const scrollRefNode: HTMLElement | null =
      (canvasScrollRef.current as any)?.getScrollableNode?.() || null;
    if (scrollRefNode && scrollRefNode.scrollHeight > scrollRefNode.clientHeight + 2) {
      return scrollRefNode;
    }
    let cur: HTMLElement | null = startEl;
    while (cur && cur !== document.body) {
      try {
        const cs = window.getComputedStyle(cur);
        const canScrollY =
          (cs.overflowY === 'auto' || cs.overflowY === 'scroll') &&
          cur.scrollHeight > cur.clientHeight + 2;
        const canScrollX =
          (cs.overflowX === 'auto' || cs.overflowX === 'scroll') &&
          cur.scrollWidth > cur.clientWidth + 2;
        if (canScrollY || canScrollX) return cur;
      } catch {
        // ignore
      }
      cur = cur.parentElement;
    }
    return scrollRefNode;
  };

  const startHandDragScroll = (e: any, forcePan = false) => {
    if (
      Platform.OS !== 'web' ||
      (!forcePan && activeToolRef.current !== 'hand' && !isSpacePanRef.current)
    ) {
      return;
    }
    if (e._handScrollHandled || Date.now() - justCreatedTextBoxAtRef.current < 260) return;
    const targetEl = e.target as HTMLElement | null;
    const targetTag = targetEl?.tagName?.toLowerCase?.() || '';
    if (
      targetTag === 'input' ||
      targetTag === 'textarea' ||
      targetTag === 'button' ||
      Boolean(targetEl?.closest?.('[data-textbox-wrapper="true"], [role="button"], [contenteditable="true"]'))
    ) {
      return;
    }

    e._handScrollHandled = true;
    e.preventDefault?.();

    if (handInertiaRafRef.current !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(handInertiaRafRef.current);
      handInertiaRafRef.current = null;
    }

    setSelectedTextBoxId(null);
    setIsHandPanning(true);

    const activePtrId: number | null = typeof e.pointerId === 'number' ? e.pointerId : null;
    const startClientY = e.clientY;
    const startClientX = e.clientX;
    const scrollNode = findScrollableAncestor((e.currentTarget || e.target) as HTMLElement | null);

    const startScrollY = scrollNode ? scrollNode.scrollTop : scrollOffsetRef.current.y;
    const startScrollX = scrollNode ? scrollNode.scrollLeft : scrollOffsetRef.current.x;

    let lastClientY = e.clientY;
    let lastClientX = e.clientX;
    let velocityY = 0;
    let velocityX = 0;

    const onHandMove = (ev: PointerEvent | MouseEvent) => {
      if (activePtrId !== null && 'pointerId' in ev && ev.pointerId !== activePtrId) return;
      // 2손가락 멀티터치 진입 시 단일 손가락 패닝 즉시 양보
      if (activePointersRef.current.size >= 2) {
        onHandUp();
        return;
      }
      ev.preventDefault();
      const dy = ev.clientY - startClientY;
      const dx = ev.clientX - startClientX;
      velocityY = ev.clientY - lastClientY;
      velocityX = ev.clientX - lastClientX;
      lastClientY = ev.clientY;
      lastClientX = ev.clientX;

      const maxScrollY = scrollNode ? Math.max(0, scrollNode.scrollHeight - scrollNode.clientHeight) : 5000;
      const maxScrollX = scrollNode ? Math.max(0, scrollNode.scrollWidth - scrollNode.clientWidth) : 2000;
      const nextY = Math.max(0, Math.min(maxScrollY, startScrollY - dy));
      const nextX = Math.max(0, Math.min(maxScrollX, startScrollX - dx));
      scrollOffsetRef.current = { x: nextX, y: nextY };
      if (scrollNode) {
        scrollNode.scrollTop = nextY;
        scrollNode.scrollLeft = nextX;
      } else {
        canvasScrollRef.current?.scrollTo({ y: nextY, animated: false });
      }
    };

    const onHandUp = (ev?: PointerEvent | MouseEvent) => {
      if (activePtrId !== null && ev && 'pointerId' in ev && ev.pointerId !== activePtrId) return;
      setIsHandPanning(false);
      window.removeEventListener('pointermove', onHandMove);
      window.removeEventListener('pointerup', onHandUp);
      window.removeEventListener('pointercancel', onHandUp);
      window.removeEventListener('mousemove', onHandMove);
      window.removeEventListener('mouseup', onHandUp);

      // 손으로 밀었을 때 자연스럽게 감속하며 미끄러지는 관성 스크롤 (Momentum Inertia)
      if ((Math.abs(velocityY) > 1.5 || Math.abs(velocityX) > 1.5) && typeof requestAnimationFrame !== 'undefined') {
        let vy = -velocityY * 0.95;
        let vx = -velocityX * 0.95;
        const stepInertia = () => {
          if (Math.abs(vy) < 0.45 && Math.abs(vx) < 0.45) {
            handInertiaRafRef.current = null;
            return;
          }
          const curY = scrollNode ? scrollNode.scrollTop : scrollOffsetRef.current.y;
          const curX = scrollNode ? scrollNode.scrollLeft : scrollOffsetRef.current.x;
          const maxScrollY = scrollNode ? Math.max(0, scrollNode.scrollHeight - scrollNode.clientHeight) : 5000;
          const maxScrollX = scrollNode ? Math.max(0, scrollNode.scrollWidth - scrollNode.clientWidth) : 2000;
          const nextY = Math.max(0, Math.min(maxScrollY, curY + vy));
          const nextX = Math.max(0, Math.min(maxScrollX, curX + vx));
          scrollOffsetRef.current = { x: nextX, y: nextY };
          if (scrollNode) {
            scrollNode.scrollTop = nextY;
            scrollNode.scrollLeft = nextX;
          } else {
            canvasScrollRef.current?.scrollTo({ y: nextY, animated: false });
          }
          vy *= 0.92;
          vx *= 0.92;
          handInertiaRafRef.current = requestAnimationFrame(stepInertia);
        };
        handInertiaRafRef.current = requestAnimationFrame(stepInertia);
      }
    };

    window.addEventListener('pointermove', onHandMove, { passive: false });
    window.addEventListener('pointerup', onHandUp);
    window.addEventListener('pointercancel', onHandUp);
    window.addEventListener('mousemove', onHandMove);
    window.addEventListener('mouseup', onHandUp);
  };

  const getLogicalPointFromWebPointer = (e: any) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const z = zoomLevelRef.current || 1.0;
    const pNum = currentPageRef.current;
    const rotDeg = pageRotationsRef.current[pNum] || 0;
    const geo = effectivePageGeoRef.current;
    return screenClientToLogicalPagePoint({
      clientX: e.clientX,
      clientY: e.clientY,
      rect,
      zoomLevel: z,
      rotationDeg: rotDeg,
      logicalWidth: geo.totalWidth,
      logicalHeight: geo.totalHeight,
    });
  };

  // 데스크톱·태블릿 웹 포인터/스타일러스/멀티터치 통합 핸들러
  // - 전용 펜('pen'): 자동 감지 + 즉시 필기 (S Pen 버튼/뒷면 지우개 자동 전환)
  // - 전용 펜 모드 ON + 손가락 1개('touch'): 부드러운 화면 이동/스크롤 + 관성 + 햅틱
  // - 2손가락 터치: 실수 획 자동 취소 + 동시 이동/핀치 확대·축소 (100% 스냅 햅틱)
  // - 2손가락 빠른 탭: 실행 취소(Undo) / 3손가락 빠른 탭: 다시 실행(Redo)
  const handleWebMouseDown = (e: any) => {
    if (Platform.OS !== 'web') return;

    const ptrDesc = {
      pointerType: e?.pointerType || e?.nativeEvent?.pointerType || 'mouse',
      button: typeof e?.button === 'number' ? e.button : e?.nativeEvent?.button ?? 0,
      buttons: typeof e?.buttons === 'number' ? e.buttons : e?.nativeEvent?.buttons ?? 0,
      width: Number(e?.width || e?.nativeEvent?.width || 0),
      height: Number(e?.height || e?.nativeEvent?.height || 0),
    };
    const kind = classifyPointerInput(ptrDesc);
    const pointerId = typeof e?.pointerId === 'number' ? e.pointerId : 1;

    // 전용 스타일러스(Apple Pencil / S Pen) 최초 접촉 시 전용 펜 우선 모드 자동 활성화
    if (kind === 'pen' && !isPalmRejectionRef.current && !stylusAutoDetectedRef.current) {
      stylusAutoDetectedRef.current = true;
      setStylusOnlyMode(true);
      triggerHaptic('stylusDetected');
      setExportToastMessage('✏️ 전용 펜 감지 · 펜으로 필기하고 손가락으로 화면을 이동하세요');
      setTimeout(() => setExportToastMessage(null), 2600);
    }

    // 멀티터치 포인터 맵 갱신 (touch 포인터 추적)
    if (kind === 'touch') {
      activePointersRef.current.set(pointerId, {
        id: pointerId,
        x: e.clientX,
        y: e.clientY,
        kind,
        downAt: Date.now(),
        startX: e.clientX,
        startY: e.clientY,
      });
    }

    const activeTouches = Array.from(activePointersRef.current.values());
    if (activeTouches.length >= 2) {
      // 1손가락 직후 2번째 손가락이 닿은 경우 실수 점/획 자동 취소
      if (currentStrokeRef.current) {
        const elapsed = Date.now() - strokeStartTimeRef.current;
        if (
          shouldCancelAccidentalStrokeOnSecondFinger({
            strokePointCount: currentStrokeRef.current.points.length,
            strokeElapsedMs: elapsed,
          })
        ) {
          currentStrokeRef.current = null;
          setCurrentStroke(null);
        }
      }
      const p1 = activeTouches[0];
      const p2 = activeTouches[1];
      const dist = Math.max(10, Math.hypot(p1.x - p2.x, p1.y - p2.y));
      const scrollNode = findScrollableAncestor((e.currentTarget || e.target) as HTMLElement | null);
      if (!multiTouchRef.current.active) {
        triggerHaptic('gesturePanStart');
      }
      multiTouchRef.current = {
        active: true,
        startAt: multiTouchRef.current.active ? multiTouchRef.current.startAt : Date.now(),
        maxFingers: Math.max(multiTouchRef.current.maxFingers, activeTouches.length),
        maxTravel: multiTouchRef.current.active ? multiTouchRef.current.maxTravel : 0,
        prevMid: { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 },
        startDist: dist,
        startZoom: zoomLevelRef.current || 1.0,
        scrollNode,
      };
      return;
    }

    const isStylusEraserButton = isStylusEraserInput(ptrDesc);
    const resolvedAction = resolveCanvasPointerAction({
      kind,
      activeTouchCount: Math.max(1, activeTouches.length),
      stylusOnlyMode: isPalmRejectionRef.current,
      isHandToolActive: activeToolRef.current === 'hand' || isSpacePanRef.current,
      isStylusEraser: isStylusEraserButton,
    });

    // 손바닥 오입력 차단
    if (resolvedAction === 'ignore') {
      return;
    }

    // 전용 펜 모드 손가락 1개 이동 / 손바닥 도구 / Spacebar 패닝 -> 자연스러운 스크롤 + 관성 + 햅틱
    if (resolvedAction === 'pan') {
      if (kind === 'touch' && isPalmRejectionRef.current && activeToolRef.current !== 'hand') {
        triggerHaptic('gesturePanStart');
      }
      startHandDragScroll(e, true);
      return;
    }

    // Apple Pencil / S Pen / Surface Pen 지우개 끝단 또는 사이드 지우개 버튼 자동 전환
    if (resolvedAction === 'erase' && activeToolRef.current !== 'eraser') {
      tempStylusEraserRef.current = true;
      activeToolRef.current = 'eraser';
      triggerHaptic('eraser');
    } else {
      tempStylusEraserRef.current = false;
    }

    strokeStartTimeRef.current = Date.now();

    if (radialLongPressTimerRef.current) {
      clearTimeout(radialLongPressTimerRef.current);
      radialLongPressTimerRef.current = null;
    }
    if (longPressRadialEnabledRef.current && toolbarLayoutModeRef.current === 'radial') {
      radialLongPressTimerRef.current = setTimeout(() => {
        radialLongPressTimerRef.current = null;
        setCurrentStroke(null);
        currentStrokeRef.current = null;
        setRadialMenuExpanded(true);
      }, 480);
    }

    const { x, y } = getLogicalPointFromWebPointer(e);

    if (activeToolRef.current === 'text') {
      e.stopPropagation?.();
      e._handScrollHandled = true;
      justCreatedTextBoxAtRef.current = Date.now();
      const effGeo = computeEffectivePageGeometry(
        pageLayout.width || 720,
        pageLayout.height || 1018,
        currentPageRef.current,
        pdfPageMargins,
        pdfPages[currentPageRef.current - 1]
      );
      const snapped = snapPointToGridOrGuide(
        x,
        y,
        snapStrengthRef.current,
        textBoxesRef.current
          .filter((t) => (t.pageIndex || 1) === currentPageRef.current)
          .map((t) => t.x),
        textBoxesRef.current
          .filter((t) => (t.pageIndex || 1) === currentPageRef.current)
          .map((t) => t.y)
      );
      pushUndoSnapshot(strokesRef.current, textBoxesRef.current, '텍스트 상자 추가');
      const newBox: FreeTextBox = {
        id: 'tb_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
        x: Math.max(20, Math.min(effGeo.totalWidth - 180, snapped.x)),
        y: Math.max(20, Math.min(effGeo.totalHeight - 80, snapped.y)),
        text: '',
        fontSize: defaultTextFontSize || 18,
        fontFamily: defaultTextFontFamilyRef.current,
        color: strokeColorRef.current,
        backgroundColor: 'transparent',
        pageIndex: currentPageRef.current,
        layerId: activeLayerIdRef.current,
      };
      const next = [...textBoxesRef.current, newBox];
      textBoxesRef.current = next;
      setTextBoxes(next);
      setSelectedTextBoxId(newBox.id);
      setActiveTool('hand');
      return;
    }
    setSelectedTextBoxId(null);
    setSelectedOverlayId(null);

    if (activeToolRef.current === 'stamp') {
      e.preventDefault?.();
      placeStampAt(x, y, currentPageRef.current);
      return;
    }

    if (activeToolRef.current === 'comment') {
      e.preventDefault?.();
      placeCommentPinAt(x, y, currentPageRef.current);
      return;
    }

    if (activeToolRef.current === 'redact') {
      e.preventDefault?.();
      const draft = {
        startX: x,
        startY: y,
        currentX: x,
        currentY: y,
      };
      redactDraftRectRef.current = draft;
      setRedactDraftRect(draft);
      return;
    }

    if (activeToolRef.current === 'whiteout') {
      e.preventDefault?.();
      const draft = {
        startX: x,
        startY: y,
        currentX: x,
        currentY: y,
      };
      whiteoutDraftRectRef.current = draft;
      setWhiteoutDraftRect(draft);
      return;
    }

    if (activeToolRef.current === 'laser') {
      if (laserFadeTimerRef.current) clearTimeout(laserFadeTimerRef.current);
      setLaserPoint({ x, y });
      setLaserTrail([{ x, y }]);
      return;
    }

    // Flexcil / LiquidText 스타일 PDF 영역 블록 지정 캡처 & 발췌 + 직접 줄 맞춤 형광펜 도구
    if (
      activeToolRef.current === 'snippet' ||
      (isPdfMode &&
        activeToolRef.current === 'highlighter' &&
        highlighterPdfModeRef.current === 'text_line')
    ) {
      e.preventDefault?.();
      clearCapturedBlock();
      const draft = {
        startX: x,
        startY: y,
        currentX: x,
        currentY: y,
      };
      snippetDraftRectRef.current = draft;
      setSnippetDraftRect(draft);
      return;
    }

    if (activeToolRef.current === 'lasso') {
      const sBBox = selectionBBoxRef.current;
      if (
        sBBox &&
        x >= sBBox.minX &&
        x <= sBBox.maxX &&
        y >= sBBox.minY &&
        y <= sBBox.maxY
      ) {
        setIsDraggingSelection(true);
        lassoDragStartRef.current = { x, y };
        return;
      }
      clearLassoSelection();
      setIsDraggingSelection(false);
      const selDraft = {
        startX: x,
        startY: y,
        currentX: x,
        currentY: y,
      };
      selectionRectRef.current = selDraft;
      setSelectionRect(selDraft);
      return;
    }

    if (activeToolRef.current === 'eraser') {
      isErasingRef.current = true;
      dragStartStrokesRef.current = strokesRef.current;
      hasErasedInThisDragRef.current = false;
      handleEraseAt(x, y);
      return;
    }

    const activeLayerObj = layersRef.current.find((l) => l.id === activeLayerIdRef.current);
    if (activeLayerObj?.locked) {
      setExportToastMessage(`🔒 '${activeLayerObj.name}' 레이어가 잠겨 있어 필기할 수 없습니다.`);
      setTimeout(() => setExportToastMessage(null), 1600);
      return;
    }

    lastDrawPointRef.current = { x, y };

    if (activeToolRef.current === 'shape') {
      const shapeStroke: StrokeWithPage = {
        id: 'strk_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
        points: [{ x, y }],
        color: strokeColorRef.current,
        width: strokeWidthRef.current,
        tool: 'shape',
        shapeType: shapeTypeRef.current,
        shapeStart: { x, y },
        shapeEnd: { x, y },
        pageIndex: currentPageRef.current,
        layerId: activeLayerIdRef.current,
        isTemporary: activeLayerObj?.isTemporary || undefined,
      };
      currentStrokeRef.current = shapeStroke;
      setCurrentStroke(shapeStroke);
      return;
    }

    const newStroke: StrokeWithPage = {
      id: 'strk_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
      points: [{ x, y }],
      color: strokeColorRef.current,
      width: strokeWidthRef.current,
      tool:
        activeToolRef.current === 'highlighter'
          ? 'highlighter'
          : activeToolRef.current === 'fountain'
          ? 'fountain'
          : 'pen',
      pageIndex: currentPageRef.current,
      layerId: activeLayerIdRef.current,
      isTemporary: activeLayerObj?.isTemporary || undefined,
    };
    currentStrokeRef.current = newStroke;
    setCurrentStroke(newStroke);
  };

  const handleWebMouseMove = (e: any) => {
    if (Platform.OS !== 'web') return;

    // 2손가락 멀티터치 동시 이동(패닝) + 핀치 확대/축소 처리
    const pointerId = typeof e?.pointerId === 'number' ? e.pointerId : 1;
    if (activePointersRef.current.has(pointerId)) {
      const existing = activePointersRef.current.get(pointerId)!;
      const moveDist = Math.hypot(e.clientX - existing.x, e.clientY - existing.y);
      if (moveDist > 6 && radialLongPressTimerRef.current) {
        clearTimeout(radialLongPressTimerRef.current);
        radialLongPressTimerRef.current = null;
      }
      existing.x = e.clientX;
      existing.y = e.clientY;
      if (multiTouchRef.current.active) {
        multiTouchRef.current.maxTravel += moveDist;
      }
    }

    const activeTouches = Array.from(activePointersRef.current.values());
    if (multiTouchRef.current.active && activeTouches.length >= 2 && multiTouchRef.current.prevMid) {
      e.preventDefault?.();
      const tf = computeTwoFingerTransform({
        p1: activeTouches[0],
        p2: activeTouches[1],
        prevMid: multiTouchRef.current.prevMid,
        startDist: multiTouchRef.current.startDist,
        startZoom: multiTouchRef.current.startZoom,
        prevZoom: zoomLevelRef.current || 1.0,
        minZoom: 0.6,
        maxZoom: 2.5,
      });
      multiTouchRef.current.prevMid = { x: tf.midX, y: tf.midY };
      setZoomLevel(tf.nextZoom);
      if (Math.abs(tf.panDeltaX) > 0.4 || Math.abs(tf.panDeltaY) > 0.4) {
        panScrollByDelta(tf.panDeltaX, tf.panDeltaY, multiTouchRef.current.scrollNode);
      }
      if (tf.snappedToOne) {
        triggerHaptic('zoomSnap');
      }
      return;
    }

    if (multiTouchRef.current.active) return;

    if (
      activeToolRef.current === 'hand' ||
      activeToolRef.current === 'text' ||
      activeToolRef.current === 'stamp' ||
      activeToolRef.current === 'comment'
    )
      return;

    const { x, y } = getLogicalPointFromWebPointer(e);

    if (activeToolRef.current === 'laser') {
      setLaserPoint({ x, y });
      setLaserTrail((prev) => {
        const next = [...prev, { x, y }];
        return next.length > 25 ? next.slice(next.length - 25) : next;
      });
      return;
    }

    if (activeToolRef.current === 'redact') {
      if (redactDraftRectRef.current) {
        const next = { ...redactDraftRectRef.current, currentX: x, currentY: y };
        redactDraftRectRef.current = next;
        setRedactDraftRect(next);
      }
      return;
    }

    if (activeToolRef.current === 'whiteout') {
      if (whiteoutDraftRectRef.current) {
        const next = { ...whiteoutDraftRectRef.current, currentX: x, currentY: y };
        whiteoutDraftRectRef.current = next;
        setWhiteoutDraftRect(next);
      }
      return;
    }

    if (
      activeToolRef.current === 'snippet' ||
      (isPdfMode &&
        activeToolRef.current === 'highlighter' &&
        highlighterPdfModeRef.current === 'text_line')
    ) {
      if (snippetDraftRectRef.current) {
        const next = { ...snippetDraftRectRef.current, currentX: x, currentY: y };
        snippetDraftRectRef.current = next;
        setSnippetDraftRect(next);
      }
      return;
    }

    if (activeToolRef.current === 'lasso') {
      if (isDraggingSelection && lassoDragStartRef.current && selectionBBoxRef.current) {
        const dx = x - lassoDragStartRef.current.x;
        const dy = y - lassoDragStartRef.current.y;
        lassoDragStartRef.current = { x, y };
        moveSelectedLassoObjects(dx, dy);
        return;
      }
      if (selectionRectRef.current) {
        const next = { ...selectionRectRef.current, currentX: x, currentY: y };
        selectionRectRef.current = next;
        setSelectionRect(next);
      }
      return;
    }

    if (activeToolRef.current === 'eraser') {
      if (isErasingRef.current) {
        handleEraseAt(x, y);
      }
      return;
    }

    if (!currentStrokeRef.current) return;

    const lastPt = lastDrawPointRef.current;
    const dx = lastPt ? x - lastPt.x : 2;
    const dy = lastPt ? y - lastPt.y : 2;
    if (lastPt && Math.hypot(dx, dy) < 1.1) return;

    lastDrawPointRef.current = { x, y };
    triggerWritingScratch(dx, dy, writingSoundEnabledRef.current, currentStrokeRef.current.tool);

    if (currentStrokeRef.current.tool === 'shape') {
      currentStrokeRef.current = {
        ...currentStrokeRef.current,
        shapeEnd: { x, y },
      };
      if (rafStrokeIdRef.current === null && typeof requestAnimationFrame !== 'undefined') {
        rafStrokeIdRef.current = requestAnimationFrame(() => {
          rafStrokeIdRef.current = null;
          if (currentStrokeRef.current) {
            setCurrentStroke({ ...currentStrokeRef.current });
          }
        });
      } else if (typeof requestAnimationFrame === 'undefined') {
        setCurrentStroke(currentStrokeRef.current);
      }
      return;
    }

    currentStrokeRef.current.points.push({ x, y });
    if (rafStrokeIdRef.current === null && typeof requestAnimationFrame !== 'undefined') {
      rafStrokeIdRef.current = requestAnimationFrame(() => {
        rafStrokeIdRef.current = null;
        if (currentStrokeRef.current) {
          setCurrentStroke({
            ...currentStrokeRef.current,
            points: [...currentStrokeRef.current.points],
          });
        }
      });
    } else if (typeof requestAnimationFrame === 'undefined') {
      setCurrentStroke({ ...currentStrokeRef.current });
    }
  };

  const handleWebMouseUp = (e?: any) => {
    if (Platform.OS !== 'web') return;

    if (radialLongPressTimerRef.current) {
      clearTimeout(radialLongPressTimerRef.current);
      radialLongPressTimerRef.current = null;
    }

    const pointerId = typeof e?.pointerId === 'number' ? e.pointerId : null;
    if (pointerId !== null && activePointersRef.current.has(pointerId)) {
      activePointersRef.current.delete(pointerId);
    } else if (e?.type === 'pointerleave') {
      // pointerleave는 멀티터치 진행 중 오작동 방지
      if (activePointersRef.current.size > 0) return;
    }

    if (multiTouchRef.current.active) {
      if (activePointersRef.current.size === 0) {
        const tapAction = evaluateMultiFingerTap({
          maxFingerCount: multiTouchRef.current.maxFingers,
          durationMs: Date.now() - multiTouchRef.current.startAt,
          maxTravelPx: multiTouchRef.current.maxTravel,
        });
        multiTouchRef.current.active = false;
        multiTouchRef.current.prevMid = null;
        multiTouchRef.current.maxFingers = 0;
        if (tapAction === 'undo') {
          handleUndoRef.current();
          triggerHaptic('undo');
          setExportToastMessage('↩️ 2손가락 탭: 실행 취소');
          setTimeout(() => setExportToastMessage(null), 1500);
        } else if (tapAction === 'redo') {
          handleRedoRef.current();
          triggerHaptic('redo');
          setExportToastMessage('↪️ 3손가락 탭: 다시 실행');
          setTimeout(() => setExportToastMessage(null), 1500);
        }
      }
      return;
    }

    stopWritingScratch();
    if (rafStrokeIdRef.current !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(rafStrokeIdRef.current);
      rafStrokeIdRef.current = null;
    }
    if (
      activeToolRef.current === 'hand' ||
      activeToolRef.current === 'text' ||
      activeToolRef.current === 'stamp' ||
      activeToolRef.current === 'comment'
    )
      return;

    if (activeToolRef.current === 'laser') {
      setLaserPoint(null);
      if (laserFadeTimerRef.current) clearTimeout(laserFadeTimerRef.current);
      laserFadeTimerRef.current = setTimeout(() => {
        setLaserTrail([]);
      }, 500);
      return;
    }

    if (activeToolRef.current === 'redact') {
      const draft = redactDraftRectRef.current;
      redactDraftRectRef.current = null;
      setRedactDraftRect(null);
      if (draft) {
        finalizeRedactionRect(draft.startX, draft.startY, draft.currentX, draft.currentY);
      }
      return;
    }

    if (activeToolRef.current === 'whiteout') {
      const draft = whiteoutDraftRectRef.current;
      whiteoutDraftRectRef.current = null;
      setWhiteoutDraftRect(null);
      if (draft) {
        finalizeWhiteoutRect(draft.startX, draft.startY, draft.currentX, draft.currentY);
      }
      return;
    }

    if (
      activeToolRef.current === 'snippet' ||
      (isPdfMode &&
        activeToolRef.current === 'highlighter' &&
        highlighterPdfModeRef.current === 'text_line')
    ) {
      const isLineHl =
        isPdfMode &&
        activeToolRef.current === 'highlighter' &&
        highlighterPdfModeRef.current === 'text_line';
      const draft = snippetDraftRectRef.current;
      snippetDraftRectRef.current = null;
      setSnippetDraftRect(null);
      if (draft) {
        if (isLineHl) {
          finalizeDirectTextHighlight(draft.startX, draft.startY, draft.currentX, draft.currentY);
        } else {
          finalizeSnippetCapture(draft.startX, draft.startY, draft.currentX, draft.currentY);
        }
      }
      return;
    }

    if (activeToolRef.current === 'eraser') {
      isErasingRef.current = false;
      if (hasErasedInThisDragRef.current) {
        pushUndoSnapshot(dragStartStrokesRef.current);
        hasErasedInThisDragRef.current = false;
        if (autoDeselectEraserRef.current) {
          penActionsRef.current.exitEraserToPen();
        }
      }
      if (tempStylusEraserRef.current) {
        tempStylusEraserRef.current = false;
        penActionsRef.current.exitEraserToPen();
      }
      return;
    }

    if (activeToolRef.current === 'lasso') {
      if (isDraggingSelection) {
        setIsDraggingSelection(false);
        lassoDragStartRef.current = null;
        return;
      }
      const rect = selectionRectRef.current;
      if (rect) {
        const minX = Math.min(rect.startX, rect.currentX);
        const maxX = Math.max(rect.startX, rect.currentX);
        const minY = Math.min(rect.startY, rect.currentY);
        const maxY = Math.max(rect.startY, rect.currentY);
        const width = maxX - minX;
        const height = maxY - minY;

        if (width > 4 || height > 4) {
          selectObjectsInMarquee(minX, minY, maxX, maxY);
        }
      }
      setSelectionRect(null);
      return;
    }

    const finished = currentStrokeRef.current;
    currentStrokeRef.current = null;
    setCurrentStroke(null);

    if (finished && finished.tool === 'shape' && finished.shapeStart && finished.shapeEnd) {
      const dist = Math.hypot(
        finished.shapeEnd.x - finished.shapeStart.x,
        finished.shapeEnd.y - finished.shapeStart.y
      );
      if (dist > 6) {
        pushUndoSnapshot();
        const nextStrokes = [...strokesRef.current, finished];
        strokesRef.current = nextStrokes;
        setStrokes(nextStrokes);
      }
      return;
    }

    if (finished && finished.points.length > 0) {
      commitDrawnStrokeWithShapeSnap(finished);
    }
  };

  // 현재 페이지의 스트로크 필터링 (useMemo로 60-120fps 렌더 프레임 극대화)
  const hiddenLayerIds = React.useMemo(
    () => new Set(layers.filter((l) => !l.visible).map((l) => l.id)),
    [layers]
  );
  const activeLayerObj = React.useMemo(
    () => layers.find((l) => l.id === activeLayerId) || layers[0],
    [layers, activeLayerId]
  );
  const tempStrokeCount = React.useMemo(() => {
    const tempIds = new Set(layers.filter((l) => l.isTemporary).map((l) => l.id));
    return strokes.filter((s) => s.isTemporary || (s.layerId && tempIds.has(s.layerId))).length;
  }, [layers, strokes]);

  const effectivePageGeo = React.useMemo(
    () =>
      computeEffectivePageGeometry(
        pageLayout.width || 720,
        pageLayout.height || 1018,
        currentPage,
        pdfPageMargins,
        pdfPages[currentPage - 1]
      ),
    [pageLayout.width, pageLayout.height, currentPage, pdfPageMargins, pdfPages]
  );

  pageRotationsRef.current = pageRotations;
  hiddenLayerIdsRef.current = hiddenLayerIds;
  effectivePageGeoRef.current = {
    totalWidth: effectivePageGeo.totalWidth,
    totalHeight: effectivePageGeo.totalHeight,
  };

  // 103 · 현재 쪽의 모든 텍스트 상자에 동일한 글꼴과 크기를 일괄 적용
  const handleBatchApplyTextBoxStyleOnCurrentPage = (partial: {
    fontSize?: number;
    fontFamily?: TextFontFamilyId;
  }) => {
    const pNum = currentPageRef.current;
    const targets = textBoxesRef.current.filter((t) => (t.pageIndex || 1) === pNum);
    if (targets.length === 0) return;
    pushUndoSnapshot(strokesRef.current, textBoxesRef.current, '텍스트 상자 서식 일괄 적용');
    const updated = textBoxesRef.current.map((t) =>
      (t.pageIndex || 1) === pNum
        ? {
            ...t,
            ...(partial.fontSize !== undefined ? { fontSize: partial.fontSize } : {}),
            ...(partial.fontFamily !== undefined ? { fontFamily: partial.fontFamily } : {}),
          }
        : t
    );
    textBoxesRef.current = updated;
    setTextBoxes(updated);
    setExportToastMessage(`✨ 현재 쪽 텍스트 상자 ${targets.length}개에 서식을 일괄 적용했습니다.`);
    setTimeout(() => setExportToastMessage(null), 1800);
  };

  const currentPageStrokes = React.useMemo(
    () =>
      strokes.filter(
        (s) => s.pageIndex === currentPage && (!s.layerId || !hiddenLayerIds.has(s.layerId))
      ),
    [strokes, currentPage, hiddenLayerIds]
  );

  // 내 파일에서 PDF 업로드 (실제 PDF 파일 파싱 · 암호 해제 모달 · 오류/대체 렌더 사유 표시)
  const loadPickedDocumentSource = async (
    fileSource: PdfInputSource,
    password?: string
  ) => {
    setExportToastMessage(`⏳ '${fileSource.name || 'PDF 문서'}' 페이지 준비 중 (1쪽 우선)...`);
    if (password !== undefined) {
      setPendingPdfPasswordPrompt((prev) => (prev ? { ...prev, isLoading: true } : prev));
    }
    try {
      const parsed = await parseUploadedPdfFile(fileSource, {
        throwOnPassword: true,
        ...(password !== undefined ? { password } : {}),
      });
      setPendingPdfPasswordPrompt(null);
      setTitle(parsed.fileName);
      setPdfPages(parsed.pages);
      if (parsed.meta) setPdfMeta(parsed.meta);
      setPdfOutline(parsed.outline || []);
      setTotalPages(parsed.pages.length);
      setCurrentPage(1);
      setPdfFallbackReason(parsed.fallbackReason || null);
      setIsScannedPdf(Boolean(parsed.isScannedPdf));
      setIsPdfLauncherOpen(false);
      setExportToastMessage(
        parsed.usedRealRenderer
          ? `📄 '${parsed.fileName}' 1쪽 준비 완료 (총 ${parsed.pages.length}쪽 · 검색 준비는 백그라운드 진행)`
          : `📄 '${parsed.fileName}' (${parsed.pages.length}페이지) 문서를 불러왔습니다.`
      );
      setTimeout(() => setExportToastMessage(null), 2600);
    } catch (err) {
      if (err instanceof PdfPasswordError) {
        setExportToastMessage(null);
        setPendingPdfPasswordPrompt({
          file: fileSource,
          incorrect: err.incorrectPassword,
          errorMessage: err.incorrectPassword
            ? '비밀번호가 올바르지 않습니다. 선택한 파일은 유지되니 다시 입력해 주세요.'
            : err.message,
          isLoading: false,
        });
        return;
      }
      setPendingPdfPasswordPrompt(null);
      const rawMsg = err instanceof Error && err.message ? err.message : '';
      const friendlyMsg = /invalid pdf|header|%pdf|corrupt|malformed|xref|eof|손상|지원하지 않/i.test(rawMsg)
        ? `손상되었거나 지원하지 않는 PDF 파일입니다. (${rawMsg})`
        : rawMsg || UI_MESSAGES.PDF_OPEN_INVALID;
      setExportToastMessage(`⚠️ ${friendlyMsg}`);
      setTimeout(() => setExportToastMessage(null), 3500);
    }
  };

  const handlePickDocument = async () => {
    if (Platform.OS === 'web') {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'application/pdf,.pdf';
      input.onchange = async (e: any) => {
        const file: File | undefined = e.target?.files?.[0];
        if (!file) return;
        await loadPickedDocumentSource(file);
      };
      input.click();
    } else {
      const pickedResult = await pickNativePdfFilesWithStatus(false);
      if (pickedResult.status === 'canceled') return;
      if (pickedResult.status === 'error' || pickedResult.files.length === 0) {
        setExportToastMessage(
          `⚠️ ${pickedResult.errorMessage || UI_MESSAGES.PDF_OPEN_INVALID}`
        );
        setTimeout(() => setExportToastMessage(null), 3200);
        return;
      }
      await loadPickedDocumentSource(pickedResult.files[0]);
    }
  };

  // 12색 감성 학업/문구 컬러 팔레트 (Notewise / Goodnotes 컬러 세트)
  const PALETTE_COLORS = [
    { color: '#1E293B', label: '클래식 차콜' },
    { color: '#2563EB', label: '코발트 블루' },
    { color: '#DC2626', label: '카민 레드' },
    { color: '#059669', label: '포레스트 그린' },
    { color: '#7C3AED', label: '로열 바이올렛' },
    { color: '#D97706', label: '앤틱 앰버' },
    { color: '#F59E0B', label: '형광 옐로우' },
    { color: '#10B981', label: '민트 그린' },
    { color: '#06B6D4', label: '스카이 사이언' },
    { color: '#EC4899', label: '코랄 핑크' },
    { color: '#8B5CF6', label: '소프트 라일락' },
    { color: '#64748B', label: '슬레이트 그레이' },
  ];

  const existingPdfNotes = React.useMemo(
    () =>
      notes.filter(
        (n) =>
          !n.isDeleted &&
          (n.noteType === 'pdf' ||
            Boolean(n.pdfName) ||
            Boolean(n.pdfPages && n.pdfPages.length > 0))
      ),
    [notes]
  );

  if (isPdfMode && isPdfLauncherOpen) {
    return (
      <SafeAreaView
        style={styles.workspaceContainer}
        edges={['top', 'left', 'right', 'bottom']}
        {...(Platform.OS === 'web' ? ({ dataSet: { pdfWorkspaceRoot: 'true' } } as any) : {})}
      >
        <PdfOpenLauncherView
          existingPdfNotes={existingPdfNotes}
          onOpenUploadedPdf={(fileName, pages, initialTab, meta, extra) => {
            setTitle(fileName);
            setPdfPages(pages);
            if (meta) setPdfMeta(meta);
            setPdfOutline(extra?.outline || []);
            setTotalPages(pages.length);
            setCurrentPage(1);
            setPdfFallbackReason(extra?.fallbackReason || null);
            setIsScannedPdf(Boolean(extra?.isScannedPdf));
            setRecentMergedSources(extra?.mergedSources || null);
            setPdfWorkspaceTab(initialTab);
            setIsPdfLauncherOpen(false);
            setExportToastMessage(
              extra?.mergedSources && extra.mergedSources.length > 1
                ? `✓ ${extra.mergedSources.length}개 PDF 병합 완료 (총 ${pages.length}쪽 · ${
                    extra?.usedRealRenderer === false
                      ? '구조·비율 불러오기 완료 · 프레임 필기 가능'
                      : '원본 페이지 렌더·필기 준비 완료'
                  })`
                : extra?.usedRealRenderer === false
                ? `📄 '${fileName}' (${pages.length}쪽) 페이지 구조·비율 가져오기 완료 · 원본 픽셀 미표시(프레임 위 필기 가능)`
                : `📄 '${fileName}' (${pages.length}쪽) 원본 페이지 렌더·필기 준비 완료`
            );
            setTimeout(() => setExportToastMessage(null), 2800);
          }}
          onCreateBlankPdf={(docName, pageCount, tpl, initialTab) => {
            const cleanName = docName.replace(/\.pdf$/i, '');
            const blankPages: PdfPageData[] = Array.from({ length: pageCount }).map((_, idx) => ({
              id: `pdfp_new_${Date.now()}_${idx + 1}`,
              pageNumber: idx + 1,
              title: `${cleanName} — Page ${idx + 1}`,
              subtitle: `${docName} (${idx + 1}/${pageCount} 페이지)`,
              content: '',
              sourcePdfName: docName,
              textIndexed: true,
            }));
            setTitle(docName);
            setPdfPages(blankPages);
            setPdfOutline([]);
            setTotalPages(pageCount);
            setPaperTemplate(tpl);
            setCurrentPage(1);
            setPdfFallbackReason(null);
            setIsScannedPdf(false);
            setPdfWorkspaceTab(initialTab);
            setIsPdfLauncherOpen(false);
            setExportToastMessage(`📄 새 PDF 문서 '${docName}' (${pageCount}페이지)가 생성되었습니다.`);
            setTimeout(() => setExportToastMessage(null), 2500);
          }}
          onSelectExistingNote={(pickedNote, initialTab) => {
            const loadPickedNote = () => {
              const extracted = extractPdfPagesFromNote(pickedNote);
              const restoredPage = Math.max(
                1,
                Math.min(extracted.length || 1, pickedNote.lastReadPage || 1)
              );
              pdfDocUidRef.current =
                pickedNote.pdfDocUid ||
                `pdfdoc_${pickedNote.id}_${Math.random().toString(36).substring(2, 6)}`;
              activeNoteIdRef.current = pickedNote.id;
              setActiveNoteId(pickedNote.id);
              setTitle(pickedNote.title || pickedNote.pdfName || 'PDF 문서.pdf');
              setPdfPages(extracted);
              setTotalPages(extracted.length);
              setCurrentPage(restoredPage);
              setPdfFallbackReason(pickedNote.pdfFallbackReason || null);
              setIsScannedPdf(Boolean(pickedNote.isScannedPdf));
              const existingStrokes = ((pickedNote.strokes as StrokeWithPage[]) || []).map((s) => ({
                ...s,
                pageIndex: s.pageIndex || 1,
              }));
              strokesRef.current = existingStrokes;
              setStrokes(existingStrokes);
              setTextBoxes(pickedNote.textBoxes || []);
              setAudioNotes(pickedNote.audioNotes || []);
              setPageImages(
                (pickedNote.images || []).map((img) => ({
                  ...img,
                  pageIndex: img.pageIndex || 1,
                }))
              );
              setPageOverlays(pickedNote.pageOverlays || []);
              setPaperTemplate(pickedNote.paperTemplate || 'blank');
              if (pickedNote.pdfWatermark) setPdfWatermark(pickedNote.pdfWatermark);
              if (pickedNote.pdfHeaderFooter) setPdfHeaderFooter(pickedNote.pdfHeaderFooter);
              setPdfStamps(pickedNote.pdfStamps || []);
              setPdfRedactions(pickedNote.pdfRedactions || []);
              setPdfComments(pickedNote.pdfComments || []);
              setPdfMeta(pickedNote.pdfMeta || {});
              setPdfOutline(pickedNote.pdfOutline || []);
              setBookmarkedPages(
                pickedNote.bookmarkedPages && pickedNote.bookmarkedPages.length > 0
                  ? pickedNote.bookmarkedPages
                  : [1]
              );
              setPageTemplates(pickedNote.pageTemplates || {});
              setPageRotations(pickedNote.pageRotations || {});
              setPdfWorkspaceTab(initialTab);
              setIsPdfLauncherOpen(false);
            };

            if (pickedNote.isLocked) {
              // 모달 중첩 충돌을 피하기 위해 허브를 닫고 PIN 확인 후 잠긴 PDF 열기
              onClose();
              openLockModal(pickedNote, () => {
                openPdfNoteAtPage(pickedNote, pickedNote.lastReadPage || 1, undefined, true);
              });
              return;
            }
            loadPickedNote();
          }}
          onCancel={() => {
            if (pdfPages.length > 0) {
              setIsPdfLauncherOpen(false);
            } else {
              onClose();
            }
          }}
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      style={styles.workspaceContainer}
      edges={['top', 'left', 'right', 'bottom']}
      {...(Platform.OS === 'web' ? ({ dataSet: { pdfWorkspaceRoot: 'true' } } as any) : {})}
    >
      {/* 1. 상단 고정 내비게이션 바: 좌측 [← · 제목] + 우측 [페이지 · 사이드노트 · 저장] 고정 (어떤 화면에서도 저장 버튼 비잘림) */}
      <View style={[styles.topNavigationBar, !isWideScreen && { paddingHorizontal: 8, gap: 4 }, isFullscreen && { display: 'none' }]}>
        <View style={[styles.navLeft, { minWidth: 0, flex: 1, gap: isWideScreen ? 10 : 6 }]}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={handleSaveAndExit}
            accessibilityRole="button"
            accessibilityLabel="저장 후 돌아가기"
          >
            <ArrowLeft size={20} color="#1E293B" />
          </TouchableOpacity>

          <View style={styles.docInfo}>
            <TextInput
              style={styles.docTitleInput}
              value={title}
              onChangeText={setTitle}
              placeholder="문서 제목"
              placeholderTextColor="#94A3B8"
            />
            {Boolean(autosaveLabel) && (
              <TouchableOpacity
                disabled={autosaveStatus !== 'error'}
                onPress={flushAutosave}
                accessibilityRole={autosaveStatus === 'error' ? 'button' : 'text'}
                style={{
                  alignSelf: 'flex-start',
                  flexShrink: 0,
                  marginTop: 2,
                  paddingHorizontal: 6,
                  paddingVertical: 1,
                  borderRadius: 999,
                  backgroundColor:
                    autosaveStatus === 'error'
                      ? '#FEF2F2'
                      : autosaveStatus === 'saving'
                      ? '#EFF6FF'
                      : '#ECFDF5',
                }}
              >
                <Text
                  numberOfLines={1}
                  style={[
                    {
                      fontSize: 10,
                      fontWeight: '700',
                      color:
                        autosaveStatus === 'error'
                          ? '#DC2626'
                          : autosaveStatus === 'saving'
                          ? '#2563EB'
                          : '#059669',
                    },
                    Platform.OS === 'web' ? ({ whiteSpace: 'nowrap' } as any) : null,
                  ]}
                >
                  {autosaveLabel}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* 우측 핵심 고정 액션: 페이지 점퍼 · 사이드 노트 · 저장 (절대 화면 밖으로 밀리지 않음) */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <View style={[styles.pageJumperPill, { paddingHorizontal: 4, gap: 2 }]}>
            <TouchableOpacity
              style={[styles.pageBtn, currentPage === 1 && styles.pageBtnDisabled]}
              disabled={currentPage === 1}
              onPress={() => commitReadingPage((p) => Math.max(1, p - 1))}
              accessibilityRole="button"
              accessibilityLabel="이전 페이지"
            >
              <ChevronLeft size={16} color={currentPage === 1 ? '#CBD5E1' : '#1E293B'} />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.pageNumberTouchArea}
              onPress={() => {
                setJumpPageInput(String(currentPage));
                setIsPageJumpModalOpen(true);
              }}
              accessibilityRole="button"
              accessibilityLabel={`현재 ${currentPage}쪽, 전체 ${totalPages}쪽, 페이지 이동`}
            >
              <Text style={styles.pageNumberText}>
                {currentPage}/{totalPages}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.pageBtn, currentPage === totalPages && styles.pageBtnDisabled]}
              disabled={currentPage === totalPages}
              onPress={() => commitReadingPage((p) => Math.min(totalPages, p + 1))}
              accessibilityRole="button"
              accessibilityLabel="다음 페이지"
            >
              <ChevronRight size={16} color={currentPage === totalPages ? '#CBD5E1' : '#1E293B'} />
            </TouchableOpacity>
          </View>

          {isPdfMode && (
            <TouchableOpacity
              style={[styles.sideNoteToggleBtn, isSideNoteOpen && styles.sideNoteToggleBtnActive]}
              onPress={() => {
                setPdfWorkspaceTab('annotate');
                setIsDocManageMenuOpen(false);
                setIsOverviewOpen(false);
                setIsSideNoteOpen((prev) => !prev);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: isSideNoteOpen }}
              accessibilityLabel="발췌 노트"
            >
              <PanelRight size={15} color={isSideNoteOpen ? '#B45309' : '#475569'} />
              {isWideScreen && (
                <Text
                  style={[
                    styles.sideNoteToggleText,
                    isSideNoteOpen && styles.sideNoteToggleTextActive,
                  ]}
                >
                  발췌 노트{sideNoteSnippets.length > 0 ? ` (${sideNoteSnippets.length})` : ''}
                </Text>
              )}
              {!isWideScreen && sideNoteSnippets.length > 0 && (
                <Text style={[styles.sideNoteToggleText, { color: '#B45309' }]}>
                  {sideNoteSnippets.length}
                </Text>
              )}
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={styles.saveExitBtn}
            onPress={handleSaveAndExit}
            accessibilityRole="button"
            accessibilityLabel="문서 저장 후 닫기"
          >
            <Check size={15} color="#FFFFFF" strokeWidth={3} />
            <Text style={styles.saveExitText}>저장</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* 일반 PDF 가져오기/재연결 시 영구 저장소 쓰기 실패로 이번 세션에서만 열리는 경우 경고 및 재시도 배너 (#17) */}
      {isPdfMode && !isFullscreen && (() => {
        void sessionOnlyRetryTick;
        const sessionOnlyIds = Array.from(
          new Set(
            pdfPages
              .map((p) => p?.sourceDocId)
              .filter((id): id is string => Boolean(id) && isPdfBinarySessionOnly(id))
          )
        );
        if (sessionOnlyIds.length === 0) return null;
        return (
          <View
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 8,
              backgroundColor: '#FFFBEB',
              borderBottomWidth: 1,
              borderBottomColor: '#FCD34D',
              paddingHorizontal: 12,
              paddingVertical: 7,
            }}
          >
            <Text style={{ flex: 1, minWidth: 160, fontSize: 11.5, fontWeight: '700', color: '#92400E' }}>
              ⚠️ 원본 PDF({sessionOnlyIds.length}개)가 영구 저장소에 기록되지 않아 이번 세션에서만 열립니다. 저장 공간이나 브라우저 권한을 확인하세요.
            </Text>
            <TouchableOpacity
              onPress={() => {
                void (async () => {
                  let allOk = true;
                  for (const docId of sessionOnlyIds) {
                    const bytes = getPdfBinary(docId);
                    if (!bytes) {
                      allOk = false;
                      continue;
                    }
                    const ok = await persistPdfBinary(docId, bytes);
                    if (!ok) allOk = false;
                  }
                  setSessionOnlyRetryTick((t) => t + 1);
                  setExportToastMessage(
                    allOk
                      ? '✓ 원본 PDF를 영구 저장소에 저장했습니다.'
                      : '⚠️ 여전히 영구 저장소에 쓰지 못했습니다. 저장 공간 확보 후 다시 시도하거나 원본 파일을 따로 보관하세요.'
                  );
                  setTimeout(() => setExportToastMessage(null), 2800);
                })();
              }}
              accessibilityRole="button"
              accessibilityLabel="원본 PDF 영구 저장 재시도"
              style={{
                backgroundColor: '#B45309',
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 7,
              }}
            >
              <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '800' }}>저장 재시도</Text>
            </TouchableOpacity>
          </View>
        );
      })()}

      {/* 2. 슬림 보조 제어 바 (필기·문서 관리 + 검색·배율·보기·녹음·내보내기 가로 스크롤) */}
      {!isFullscreen && (
        <View style={styles.acrobatModeBar}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ width: '100%' }}
            contentContainerStyle={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              paddingRight: 12,
            }}
          >
            {isPdfMode && (
              <>
                <TouchableOpacity
                  style={[
                    styles.acrobatTabBtn,
                    pdfWorkspaceTab === 'annotate' && !isDocManageMenuOpen && styles.acrobatTabBtnActiveBlue,
                  ]}
                  onPress={() => {
                    setPdfWorkspaceTab('annotate');
                    setIsDocManageMenuOpen(false);
                    setIsViewExtrasOpen(false);
                  }}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: pdfWorkspaceTab === 'annotate' }}
                  accessibilityLabel="편집 및 필기 모드"
                >
                  <Edit3
                    size={13}
                    color={pdfWorkspaceTab === 'annotate' ? '#1D4ED8' : '#475569'}
                  />
                  <Text
                    style={[
                      styles.acrobatTabText,
                      pdfWorkspaceTab === 'annotate' && styles.acrobatTabTextActiveBlue,
                    ]}
                  >
                    필기·발췌
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.acrobatTabBtn,
                    (isDocManageMenuOpen || pdfWorkspaceTab !== 'annotate') &&
                      styles.acrobatTabBtnActiveGreen,
                  ]}
                  onPress={() => {
                    setIsDocManageMenuOpen((prev) => !prev);
                    setIsViewExtrasOpen(false);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: isDocManageMenuOpen }}
                  accessibilityLabel="문서 관리 메뉴 열기 (페이지 구성, 병합, 분할, 워터마크)"
                >
                  <FolderCog
                    size={13}
                    color={
                      isDocManageMenuOpen || pdfWorkspaceTab !== 'annotate' ? '#047857' : '#475569'
                    }
                  />
                  <Text
                    style={[
                      styles.acrobatTabText,
                      (isDocManageMenuOpen || pdfWorkspaceTab !== 'annotate') &&
                        styles.acrobatTabTextActiveGreen,
                    ]}
                  >
                    문서 관리{pdfWorkspaceTab !== 'annotate' ? ' ●' : ''} ▾
                  </Text>
                </TouchableOpacity>

                {!isWideScreen && (
                  <>
                    <TouchableOpacity
                      style={[
                        styles.acrobatToolMiniBtn,
                        activeTool === 'snippet' && {
                          backgroundColor: '#FEF3C7',
                          borderColor: '#F59E0B',
                        },
                      ]}
                      onPress={() => {
                        setPdfWorkspaceTab('annotate');
                        setActiveTool('snippet');
                        setSelectedStrokeIds([]);
                        setSelectionBBox(null);
                        if (isSideNoteOpen) {
                          setIsSideNoteMinimizedForSnip(true);
                        }
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected: activeTool === 'snippet' }}
                      accessibilityLabel="상단 영역 발췌 켜기"
                    >
                      <Crop size={12} color={activeTool === 'snippet' ? '#B45309' : '#D97706'} />
                      <Text
                        style={[
                          styles.acrobatToolMiniText,
                          { color: '#B45309', fontWeight: '800' },
                        ]}
                      >
                        발췌
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[
                        styles.acrobatToolMiniBtn,
                        toolbarLayoutMode === 'radial' && styles.acrobatToolMiniBtnActive,
                      ]}
                      onPress={() =>
                        handleSwitchToolbarMode(
                          toolbarLayoutMode === 'radial' ? 'fixed' : 'radial'
                        )
                      }
                      accessibilityRole="button"
                      accessibilityLabel={
                        toolbarLayoutMode === 'radial'
                          ? '상단 고정 막대로 전환'
                          : '상단 원형 도구 전환'
                      }
                    >
                      <Compass
                        size={12}
                        color={toolbarLayoutMode === 'radial' ? '#1D4ED8' : '#475569'}
                      />
                      <Text
                        style={[
                          styles.acrobatToolMiniText,
                          toolbarLayoutMode === 'radial' && { color: '#1D4ED8' },
                        ]}
                      >
                        {toolbarLayoutMode === 'radial' ? '고정' : '원형'}
                      </Text>
                    </TouchableOpacity>
                  </>
                )}
              </>
            )}

            <TouchableOpacity
              style={[styles.acrobatToolMiniBtn, isSearchOpen && styles.acrobatToolMiniBtnActive]}
              onPress={() => setIsSearchOpen((prev) => !prev)}
              accessibilityRole="button"
              accessibilityLabel="문서 내 단어 검색"
            >
              <Search size={12} color={isSearchOpen ? '#1D4ED8' : '#475569'} />
              <Text style={[styles.acrobatToolMiniText, isSearchOpen && { color: '#1D4ED8' }]}>
                검색
              </Text>
            </TouchableOpacity>

            {isPdfMode && pdfUsageBacklinks.length > 0 && (
              <TouchableOpacity
                style={[
                  styles.acrobatToolMiniBtn,
                  (isUsageBacklinksOpen || currentPageUsageBacklinks.length > 0) && {
                    backgroundColor: '#EEF2FF',
                    borderColor: '#A5B4FC',
                  },
                ]}
                onPress={() => setIsUsageBacklinksOpen((prev) => !prev)}
                accessibilityRole="button"
                accessibilityLabel={`이 문서를 발췌해 사용한 메모 ${pdfUsageBacklinks.length}건 보기`}
              >
                <BookOpen size={12} color="#4338CA" />
                <Text style={[styles.acrobatToolMiniText, { color: '#4338CA', fontWeight: '800' }]}>
                  이 부분을 사용한 메모{' '}
                  {currentPageUsageBacklinks.length > 0
                    ? `${currentPageUsageBacklinks.length}개 (전체 ${pdfUsageBacklinks.length})`
                    : `${pdfUsageBacklinks.length}개`}
                </Text>
              </TouchableOpacity>
            )}

            <View style={styles.zoomControlGroup}>
              <TouchableOpacity
                style={styles.zoomBtn}
                onPress={() => setZoomLevel((z) => Math.max(0.6, Number((z - 0.2).toFixed(2))))}
                accessibilityRole="button"
                accessibilityLabel="화면 축소"
              >
                <ZoomOut size={13} color="#475569" />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.zoomLevelBadge}
                onPress={() => setZoomLevel(1.0)}
                accessibilityRole="button"
                accessibilityLabel="화면 배율 100% 초기화"
              >
                <Text style={styles.zoomLevelText}>{Math.round(zoomLevel * 100)}%</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.zoomBtn}
                onPress={() => setZoomLevel((z) => Math.min(2.4, Number((z + 0.2).toFixed(2))))}
                accessibilityRole="button"
                accessibilityLabel="화면 확대"
              >
                <ZoomIn size={13} color="#475569" />
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              testID="stylus-gesture-mode-badge"
              style={[
                styles.acrobatToolMiniBtn,
                isPalmRejectionEnabled && styles.acrobatToolMiniBtnActive,
              ]}
              onPress={() => {
                setIsPalmRejectionEnabled((prev) => {
                  const next = !prev;
                  triggerHaptic('stylusDetected');
                  setExportToastMessage(
                    next
                      ? '✏️ 전용 펜 우선 모드 ON · 펜=필기 · 손가락=화면 이동'
                      : '👆 터치 겸용 모드 · 1손가락=필기 · 2손가락=이동/확대'
                  );
                  setTimeout(() => setExportToastMessage(null), 2400);
                  return next;
                });
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: isPalmRejectionEnabled }}
              accessibilityLabel="전용 펜 우선 모드 전환 (펜으로 필기, 손가락으로 화면 이동)"
            >
              <Hand size={12} color={isPalmRejectionEnabled ? '#1D4ED8' : '#475569'} />
              <Text style={[styles.acrobatToolMiniText, isPalmRejectionEnabled && { color: '#1D4ED8' }]}>
                {isPalmRejectionEnabled ? '펜=필기·손=이동' : '터치=필기·2손=이동'}
              </Text>
            </TouchableOpacity>

            {/* 손글씨 모드에서는 쪽 추가·속지를 바로 노출해 빠른 강의 필기 지원 */}
            {!isPdfMode && (
              <>
                <TouchableOpacity
                  style={styles.acrobatToolMiniBtn}
                  onPress={() => setIsAddPageTemplateModalOpen(true)}
                  accessibilityRole="button"
                  accessibilityLabel="새 페이지 추가"
                >
                  <Plus size={12} color="#2563EB" />
                  <Text style={styles.acrobatToolMiniText}>쪽 추가</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.acrobatToolMiniBtn, isTemplateMenuOpen && styles.acrobatToolMiniBtnActive]}
                  onPress={() => setIsTemplateMenuOpen((prev) => !prev)}
                  accessibilityRole="button"
                  accessibilityLabel="속지 템플릿 변경"
                >
                  <BookOpen size={12} color={isTemplateMenuOpen ? '#1D4ED8' : '#475569'} />
                  <Text style={styles.acrobatToolMiniText}>속지</Text>
                </TouchableOpacity>
              </>
            )}

            <TouchableOpacity
              style={styles.acrobatToolMiniBtn}
              onPress={() => {
                void handlePickPageImages();
              }}
              accessibilityRole="button"
              accessibilityLabel="페이지에 사진 삽입"
            >
              <ImageIcon size={12} color="#1D4ED8" />
              <Text style={[styles.acrobatToolMiniText, { color: '#1D4ED8' }]}>사진</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.acrobatToolMiniBtn, isRecording && { backgroundColor: '#FEF2F2', borderColor: '#FCA5A5' }]}
              onPress={() => {
                if (isRecording) {
                  setRecordStopRequestCount((c) => c + 1);
                } else {
                  setIsRecording(true);
                }
              }}
              accessibilityRole="button"
              accessibilityLabel={isRecording ? '음성 녹음 중지 및 저장' : '음성 녹음 시작'}
            >
              <Mic size={12} color={isRecording ? '#DC2626' : '#475569'} />
              <Text style={[styles.acrobatToolMiniText, isRecording && { color: '#DC2626' }]}>녹음</Text>
            </TouchableOpacity>

            {audioNotes.length > 0 && (
              <TouchableOpacity
                style={[styles.acrobatToolMiniBtn, isAudioDockOpen && styles.acrobatToolMiniBtnActive]}
                onPress={() => setIsAudioDockOpen((prev) => !prev)}
                accessibilityRole="button"
                accessibilityLabel="문서 음성 메모 목록 열기"
              >
                <Volume2 size={12} color="#2563EB" />
                <Text style={styles.acrobatToolMiniText}>음성 ({audioNotes.length})</Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={styles.acrobatToolMiniBtn}
              onPress={() => {
                setIsSideNoteOpen(false);
                setIsOverviewOpen(false);
                setIsSearchOpen(false);
                setIsViewExtrasOpen(false);
                setIsDocManageMenuOpen(false);
                setPdfWorkspaceTab('annotate');
                setIsExportModalOpen(true);
              }}
              accessibilityRole="button"
              accessibilityLabel={isPdfMode ? 'PDF 공유 및 내보내기' : '손글씨 노트 내보내기'}
            >
              <Share2 size={12} color="#475569" />
              <Text style={styles.acrobatToolMiniText}>내보내기</Text>
            </TouchableOpacity>

            <TouchableOpacity
              testID="active-layer-status-chip"
              style={[
                styles.acrobatToolMiniBtn,
                isLayersPanelOpen && styles.acrobatToolMiniBtnActive,
                activeLayerObj?.locked && { backgroundColor: '#FEF2F2', borderColor: '#FCA5A5' },
                !activeLayerObj?.visible && { opacity: 0.72 },
              ]}
              onPress={() => {
                setIsLayersPanelOpen((prev) => !prev);
                setIsMarginPanelOpen(false);
                setIsViewExtrasOpen(false);
              }}
              accessibilityRole="button"
              accessibilityLabel={`필기 레이어 패널 열기 (${activeLayerObj?.name || '기본'}, ${activeLayerObj?.locked ? '잠김' : '편집 가능'}, ${activeLayerObj?.visible ? '표시' : '숨김'})`}
            >
              <View
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 4,
                  backgroundColor: activeLayerObj?.color || '#2563EB',
                }}
              />
              <Layers size={12} color={isLayersPanelOpen ? '#1D4ED8' : '#475569'} />
              <Text style={[styles.acrobatToolMiniText, isLayersPanelOpen && { color: '#1D4ED8' }]}>
                {activeLayerObj?.name || '기본'} · {activeLayerObj?.locked ? '잠김' : '편집'} · {activeLayerObj?.visible ? '표시' : '숨김'}
              </Text>
            </TouchableOpacity>

            {isPdfMode && (
              <TouchableOpacity
                style={[
                  styles.acrobatToolMiniBtn,
                  isMarginPanelOpen && styles.acrobatToolMiniBtnActive,
                ]}
                onPress={() => {
                  setIsMarginPanelOpen((prev) => !prev);
                  setIsLayersPanelOpen(false);
                  setIsViewExtrasOpen(false);
                }}
                accessibilityRole="button"
                accessibilityLabel="PDF 필기 여백 설정 열기"
              >
                <Maximize2 size={13} color={isMarginPanelOpen ? '#0F766E' : '#475569'} />
                <Text style={[styles.acrobatToolMiniText, isMarginPanelOpen && { color: '#0F766E' }]}>
                  여백{(effectivePageGeo.rightExtraPx > 0 || effectivePageGeo.bottomExtraPx > 0) ? '+' : ''}
                </Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[
                styles.acrobatToolMiniBtn,
                isViewExtrasOpen && styles.acrobatToolMiniBtnActive,
              ]}
              onPress={() => {
                setIsViewExtrasOpen((prev) => !prev);
                setIsDocManageMenuOpen(false);
              }}
              accessibilityRole="button"
              accessibilityState={{ expanded: isViewExtrasOpen }}
              accessibilityLabel="보기 및 보조 도구 더보기"
            >
              <MoreHorizontal size={13} color={isViewExtrasOpen ? '#1D4ED8' : '#475569'} />
              <Text style={[styles.acrobatToolMiniText, isViewExtrasOpen && { color: '#1D4ED8' }]}>
                보기·도구 ▾
              </Text>
            </TouchableOpacity>
          </ScrollView>

          {/* 역방향 사용처 트레이: 이 PDF 문서/페이지를 발췌해 사용한 메모 목록 및 즉시 열기 */}
          {isPdfMode && isUsageBacklinksOpen && pdfUsageBacklinks.length > 0 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{
                width: '100%',
                marginTop: 8,
                paddingTop: 8,
                borderTopWidth: 1,
                borderTopColor: '#E0E7FF',
              }}
              contentContainerStyle={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                paddingBottom: 2,
              }}
            >
              <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#3730A3' }}>
                🔗 발췌 사용 메모 ({pdfUsageBacklinks.length}건):
              </Text>
              {pdfUsageBacklinks.map((item, idx) => (
                <TouchableOpacity
                  key={`${item.note.id}_${item.excerptBlockId || item.excerptBlock?.id || idx}_${idx}`}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    paddingHorizontal: 10,
                    paddingVertical: 5,
                    borderRadius: 9,
                    backgroundColor:
                      item.resolvedPageNumber === currentPage ? '#E0E7FF' : '#F8FAFC',
                    borderWidth: 1,
                    borderColor:
                      item.resolvedPageNumber === currentPage ? '#818CF8' : '#CBD5E1',
                  }}
                  onPress={async () => {
                    persistCurrentDocumentState();
                    setIsUsageBacklinksOpen(false);
                    openEditNoteEditor(item.note);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`${item.note.title || '발췌 메모'} 열기`}
                >
                  <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#1E293B' }}>
                    P.{item.resolvedPageNumber} → {item.note.title || '발췌 메모'}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}

          {/* 보기·보조 도구 확장 트레이 (단일/연속/양면 레이아웃 · 야간 · 책갈피 · 목차 · 회전 · 댓글 · PDF 열기 · 전체화면) */}
          {isViewExtrasOpen && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ width: '100%', marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#E2E8F0' }}
              contentContainerStyle={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                paddingBottom: 2,
              }}
            >
              <View style={styles.viewLayoutSwitchPill}>
                {(
                  [
                    { id: 'single', label: '단일', icon: FileText },
                    { id: 'continuous', label: '연속', icon: Rows3 },
                    { id: 'two-up', label: '양면', icon: Columns2 },
                  ] as const
                ).map((ly) => {
                  const IconComp = ly.icon;
                  const isSel = viewLayout === ly.id && pdfWorkspaceTab === 'annotate';
                  return (
                    <TouchableOpacity
                      key={`view_tray_${ly.id}`}
                      style={[styles.viewLayoutBtn, isSel && styles.viewLayoutBtnActive]}
                      onPress={() => handleSwitchViewLayout(ly.id)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isSel }}
                      accessibilityLabel={`${ly.label} 페이지 보기`}
                    >
                      <IconComp size={11} color={isSel ? '#1D4ED8' : '#64748B'} />
                      <Text style={[styles.viewLayoutBtnText, isSel && styles.viewLayoutBtnTextActive]}>
                        {ly.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <TouchableOpacity
                style={[styles.acrobatToolMiniBtn, isNightMode && styles.acrobatToolMiniBtnActive]}
                onPress={() => setIsNightMode((prev) => !prev)}
                accessibilityRole="button"
                accessibilityState={{ selected: isNightMode }}
                accessibilityLabel="야간 다크 읽기 모드 전환"
              >
                {isNightMode ? <Sun size={12} color="#F59E0B" /> : <Moon size={12} color="#475569" />}
                <Text style={styles.acrobatToolMiniText}>{isNightMode ? '주간' : '야간'}</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.acrobatToolMiniBtn,
                  bookmarkedPages.includes(currentPage) && { backgroundColor: '#FEF3C7', borderColor: '#FCD34D' },
                ]}
                onPress={toggleBookmarkCurrentPage}
                accessibilityRole="button"
                accessibilityLabel="현재 페이지 책갈피"
              >
                <Bookmark
                  size={12}
                  color={bookmarkedPages.includes(currentPage) ? '#D97706' : '#475569'}
                  fill={bookmarkedPages.includes(currentPage) ? '#F59E0B' : 'none'}
                />
                <Text style={styles.acrobatToolMiniText}>책갈피</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.acrobatToolMiniBtn, isOverviewOpen && styles.acrobatToolMiniBtnActive]}
                onPress={() => {
                  setIsOverviewOpen((prev) => !prev);
                  setIsViewExtrasOpen(false);
                }}
                accessibilityRole="button"
                accessibilityLabel="페이지 썸네일 목차 열기"
              >
                <Layers size={12} color={isOverviewOpen ? '#1D4ED8' : '#475569'} />
                <Text style={styles.acrobatToolMiniText}>목차</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.acrobatToolMiniBtn}
                onPress={handleRotateCurrentPage}
                accessibilityRole="button"
                accessibilityLabel="현재 페이지 90도 회전"
              >
                <RotateCw size={12} color="#475569" />
                <Text style={styles.acrobatToolMiniText}>회전</Text>
              </TouchableOpacity>

              {isPdfMode && (
                <>
                  <TouchableOpacity
                    style={styles.acrobatToolMiniBtn}
                    onPress={() => {
                      setIsAddPageTemplateModalOpen(true);
                      setIsViewExtrasOpen(false);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="새 페이지 추가"
                  >
                    <Plus size={12} color="#2563EB" />
                    <Text style={styles.acrobatToolMiniText}>쪽 추가</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.acrobatToolMiniBtn, isTemplateMenuOpen && styles.acrobatToolMiniBtnActive]}
                    onPress={() => setIsTemplateMenuOpen((prev) => !prev)}
                    accessibilityRole="button"
                    accessibilityLabel="속지 템플릿 변경"
                  >
                    <BookOpen size={12} color={isTemplateMenuOpen ? '#1D4ED8' : '#475569'} />
                    <Text style={styles.acrobatToolMiniText}>속지</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.acrobatToolMiniBtn,
                      isCommentsDrawerOpen && styles.acrobatToolMiniBtnActive,
                    ]}
                    onPress={() => {
                      setPdfWorkspaceTab('annotate');
                      setIsCommentsDrawerOpen((p) => !p);
                      setIsViewExtrasOpen(false);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`댓글 패널 ${isCommentsDrawerOpen ? '닫기' : '열기'}`}
                  >
                    <MessageSquare
                      size={12}
                      color={isCommentsDrawerOpen ? '#1D4ED8' : '#475569'}
                    />
                    <Text
                      style={[
                        styles.acrobatToolMiniText,
                        isCommentsDrawerOpen && { color: '#1D4ED8' },
                      ]}
                    >
                      댓글{pdfComments.length > 0 ? ` (${pdfComments.length})` : ''}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.acrobatOpenHubBtn}
                    onPress={() => {
                      setIsPdfLauncherOpen(true);
                      setIsViewExtrasOpen(false);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="다른 PDF 열기 허브"
                  >
                    <Upload size={12} color="#2563EB" />
                    <Text style={styles.acrobatOpenHubText}>PDF 열기</Text>
                  </TouchableOpacity>
                </>
              )}

              <TouchableOpacity
                style={styles.acrobatToolMiniBtn}
                onPress={() => {
                  setIsFullscreen((f) => !f);
                  setIsViewExtrasOpen(false);
                }}
                accessibilityRole="button"
                accessibilityLabel="전체화면 전환"
              >
                <Maximize2 size={12} color="#475569" />
                <Text style={styles.acrobatToolMiniText}>전체화면</Text>
              </TouchableOpacity>
            </ScrollView>
          )}

          {/* 문서 관리 확장 트레이: 문서 전체 작업(페이지 구성 · 병합 · 분할 · 워터마크 · 비교 · 통계 · 보기 레이아웃) */}
          {isPdfMode && isDocManageMenuOpen && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ width: '100%', marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#E2E8F0' }}
              contentContainerStyle={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                paddingBottom: 2,
              }}
            >
              <TouchableOpacity
                style={[
                  styles.acrobatTabBtn,
                  pdfWorkspaceTab === 'organize' && styles.acrobatTabBtnActiveGreen,
                ]}
                onPress={() => {
                  setPdfWorkspaceTab('organize');
                  setIsDocManageMenuOpen(false);
                  setIsSideNoteOpen(false);
                  setIsOverviewOpen(false);
                  setIsSearchOpen(false);
                  setIsViewExtrasOpen(false);
                }}
                accessibilityRole="button"
                accessibilityLabel="페이지 관리"
              >
                <LayoutGrid
                  size={13}
                  color={pdfWorkspaceTab === 'organize' ? '#047857' : '#475569'}
                />
                <Text
                  style={[
                    styles.acrobatTabText,
                    pdfWorkspaceTab === 'organize' && styles.acrobatTabTextActiveGreen,
                  ]}
                >
                  페이지 관리 ({totalPages}쪽)
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.acrobatTabBtn,
                  pdfWorkspaceTab === 'merge' && styles.acrobatTabBtnActivePurple,
                ]}
                onPress={() => {
                  setPdfWorkspaceTab('merge');
                  setIsDocManageMenuOpen(false);
                }}
                accessibilityRole="button"
                accessibilityLabel="PDF 병합"
              >
                <Combine
                  size={13}
                  color={pdfWorkspaceTab === 'merge' ? '#6D28D9' : '#475569'}
                />
                <Text
                  style={[
                    styles.acrobatTabText,
                    pdfWorkspaceTab === 'merge' && styles.acrobatTabTextActivePurple,
                  ]}
                >
                  PDF 병합
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.acrobatTabBtn,
                  pdfWorkspaceTab === 'split' && styles.acrobatTabBtnActiveRed,
                ]}
                onPress={() => {
                  setPdfWorkspaceTab('split');
                  setIsDocManageMenuOpen(false);
                }}
                accessibilityRole="button"
                accessibilityLabel="PDF 분할 및 추출"
              >
                <Scissors
                  size={13}
                  color={pdfWorkspaceTab === 'split' ? '#B91C1C' : '#475569'}
                />
                <Text
                  style={[
                    styles.acrobatTabText,
                    pdfWorkspaceTab === 'split' && styles.acrobatTabTextActiveRed,
                  ]}
                >
                  PDF 분할
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.acrobatToolMiniBtn,
                  (pdfWatermark.enabled || pdfHeaderFooter.enabled) && styles.acrobatToolMiniBtnActive,
                ]}
                onPress={() => {
                  setIsWatermarkModalOpen(true);
                  setIsDocManageMenuOpen(false);
                }}
                accessibilityRole="button"
                accessibilityLabel="워터마크 및 머리글 바닥글 설정"
              >
                <Droplets
                  size={12}
                  color={pdfWatermark.enabled || pdfHeaderFooter.enabled ? '#1D4ED8' : '#475569'}
                />
                <Text
                  style={[
                    styles.acrobatToolMiniText,
                    (pdfWatermark.enabled || pdfHeaderFooter.enabled) && { color: '#1D4ED8' },
                  ]}
                >
                  워터마크·머리글
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.acrobatToolMiniBtn}
                onPress={() => {
                  setIsCompareModalOpen(true);
                  setIsDocManageMenuOpen(false);
                }}
                accessibilityRole="button"
                accessibilityLabel="두 PDF 문서 비교"
              >
                <GitCompare size={12} color="#6D28D9" />
                <Text style={styles.acrobatToolMiniText}>PDF 비교</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.acrobatToolMiniBtn}
                onPress={() => {
                  setIsPropertiesModalOpen(true);
                  setIsDocManageMenuOpen(false);
                }}
                accessibilityRole="button"
                accessibilityLabel="문서 속성 및 통계 보기"
              >
                <ChartBar size={12} color="#047857" />
                <Text style={styles.acrobatToolMiniText}>
                  통계 ({documentWordStats.totalWords}단어)
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.acrobatToolMiniBtn}
                onPress={() => {
                  setIsOcrModalOpen(true);
                  setIsDocManageMenuOpen(false);
                }}
                accessibilityRole="button"
                accessibilityLabel="한국어·영어 스캔 OCR 텍스트 인식 열기"
              >
                <Sparkles size={12} color="#2563EB" />
                <Text style={[styles.acrobatToolMiniText, { color: '#1D4ED8' }]}>
                  한/영 OCR
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.acrobatToolMiniBtn}
                onPress={() => {
                  handleAutoRedactSensitivePatterns();
                  setIsDocManageMenuOpen(false);
                }}
                accessibilityRole="button"
                accessibilityLabel="현재 페이지 민감정보 패턴 자동 먹칠"
              >
                <EyeOff size={12} color="#DC2626" />
                <Text style={styles.acrobatToolMiniText}>패턴 자동 먹칠</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.acrobatToolMiniBtn}
                onPress={() => {
                  handleAuditAndFixFauxRedactions();
                  setIsDocManageMenuOpen(false);
                }}
                accessibilityRole="button"
                accessibilityLabel="위장 먹칠 보안 감사 및 정식 먹칠 전환"
              >
                <AlertCircle size={12} color="#B45309" />
                <Text style={styles.acrobatToolMiniText}>위장 먹칠 감사</Text>
              </TouchableOpacity>

              {pageJumpHistory.back.length > 0 && (
                <TouchableOpacity
                  style={styles.acrobatToolMiniBtn}
                  onPress={handleNavigateJumpBack}
                  accessibilityRole="button"
                  accessibilityLabel="검색 또는 목차 이동 전 페이지로 돌아가기"
                >
                  <Text style={[styles.acrobatToolMiniText, { color: '#1D4ED8' }]}>
                    ⬅️ P.{pageJumpHistory.back[pageJumpHistory.back.length - 1]} 복귀
                  </Text>
                </TouchableOpacity>
              )}

              <View style={styles.viewLayoutSwitchPill}>
                {(
                  [
                    { id: 'single', label: '단일', icon: FileText },
                    { id: 'continuous', label: '연속', icon: Rows3 },
                    { id: 'two-up', label: '양면', icon: Columns2 },
                  ] as const
                ).map((ly) => {
                  const IconComp = ly.icon;
                  const isSel = viewLayout === ly.id && pdfWorkspaceTab === 'annotate';
                  return (
                    <TouchableOpacity
                      key={ly.id}
                      style={[styles.viewLayoutBtn, isSel && styles.viewLayoutBtnActive]}
                      onPress={() => handleSwitchViewLayout(ly.id)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isSel }}
                      accessibilityLabel={`${ly.label} 페이지 보기`}
                    >
                      <IconComp size={11} color={isSel ? '#1D4ED8' : '#64748B'} />
                      <Text style={[styles.viewLayoutBtnText, isSel && styles.viewLayoutBtnTextActive]}>
                        {ly.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <TouchableOpacity
                style={styles.acrobatCmdPaletteBtn}
                onPress={() => {
                  setIsCommandPaletteOpen(true);
                  setIsDocManageMenuOpen(false);
                }}
                accessibilityRole="button"
                accessibilityLabel="빠른 명령 팔레트 열기"
              >
                <Command size={11} color="#FFFFFF" />
                <Text style={styles.acrobatCmdPaletteText}>⌘K 명령</Text>
              </TouchableOpacity>
            </ScrollView>
          )}
        </View>
      )}

      {/* 원본 PDF 렌더러 미사용 사유 명시 배너 (기기별 차이/암호화 PDF 투명 안내) */}
      {isPdfMode && !isFullscreen && pdfFallbackReason && (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            backgroundColor: '#FFFBEB',
            borderBottomWidth: 1,
            borderBottomColor: '#FDE68A',
            paddingHorizontal: 14,
            paddingVertical: 7,
          }}
          accessibilityRole="alert"
        >
          <AlertCircle size={15} color="#B45309" />
          <Text style={{ flex: 1, fontSize: 12, color: '#92400E', lineHeight: 17, fontWeight: '600' }}>
            {pdfFallbackReason}
          </Text>
          <TouchableOpacity
            onPress={() => setPdfFallbackReason(null)}
            accessibilityRole="button"
            accessibilityLabel="렌더러 안내 배너 닫기"
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          >
            <X size={14} color="#92400E" />
          </TouchableOpacity>
        </View>
      )}

      {/* 페이지 준비 완료 vs 백그라운드 검색 인덱싱 분리 상태 표시 */}
      {isPdfMode && !isFullscreen && bgIndexProgress && bgIndexProgress.indexed < bgIndexProgress.total && (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            backgroundColor: '#EFF6FF',
            borderBottomWidth: 1,
            borderBottomColor: '#BFDBFE',
            paddingHorizontal: 14,
            paddingVertical: 5,
          }}
        >
          <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#1D4ED8' }}>
            ✓ 페이지 준비 완료 (P.{currentPage} 즉시 열람 가능) · ⏳ 검색 준비 중 ({bgIndexProgress.indexed}/{bgIndexProgress.total}쪽 인덱싱)
          </Text>
        </View>
      )}

      {/* 좁은 화면(360~859px) 양면 보기 축소 배율 경고 및 단일 전환 안내 */}
      {isPdfMode && !isFullscreen && pdfWorkspaceTab === 'annotate' && viewLayout === 'two-up' && windowWidth < 860 && (() => {
        const estimatedPct = Math.max(
          28,
          Math.min(100, Math.round(((windowWidth - 36) / ((pageLayout.width || 720) * 2 + 24)) * 100))
        );
        return (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              backgroundColor: '#FFFBEB',
              borderBottomWidth: 1,
              borderBottomColor: '#FDE68A',
              paddingHorizontal: 12,
              paddingVertical: 6,
            }}
          >
            <Text style={{ flex: 1, fontSize: 11, fontWeight: '700', color: '#92400E' }}>
              ⚠️ 좁은 화면(폭 {Math.round(windowWidth)}px) 양면 보기 · 예상 축소 배율 약 {estimatedPct}% (가독성이 낮으면 단일 쪽으로 전환하세요)
            </Text>
            <TouchableOpacity
              style={{
                backgroundColor: '#D97706',
                paddingHorizontal: 9,
                paddingVertical: 4,
                borderRadius: 6,
              }}
              onPress={() => handleSwitchViewLayout('single')}
              accessibilityRole="button"
              accessibilityLabel="단일 페이지 보기로 전환"
            >
              <Text style={{ fontSize: 11, fontWeight: '800', color: '#FFFFFF' }}>단일 보기</Text>
            </TouchableOpacity>
          </View>
        );
      })()}

      {/* 전체화면 복원 플로팅 버튼 */}
      {isFullscreen && (
        <TouchableOpacity
          testID="fullscreen-exit-btn"
          style={[
            styles.fullscreenFloatingExitBtn,
            isWideScreen && isSideNoteOpen && { right: sideNotePaneWidth + 14 },
          ]}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          onPress={() => setIsFullscreen(false)}
          accessibilityRole="button"
          accessibilityLabel="전체화면 종료"
        >
          <Minimize2 size={14} color="#FFFFFF" />
          <Text style={styles.fullscreenFloatingExitText}>전체화면 종료 (Esc)</Text>
        </TouchableOpacity>
      )}

      {/* 실시간 문서 내 단어 검색 바 (In-Document Search & Navigator) */}
      {isSearchOpen && (
        <View style={styles.inDocSearchBar}>
          <Search size={16} color="#64748B" />
          <TextInput
            style={styles.inDocSearchInput}
            placeholder="문서 내 단어 검색..."
            placeholderTextColor="#94A3B8"
            value={searchQuery}
            onChangeText={(text) => {
              setSearchQuery(text);
              setActiveSearchIndex(0);
            }}
            autoFocus
          />
          {searchQuery ? (
            <TouchableOpacity
              onPress={() => {
                setSearchQuery('');
                setActiveSearchIndex(0);
              }}
              style={{ padding: 4 }}
              accessibilityRole="button"
              accessibilityLabel="검색어 지우기"
            >
              <X size={15} color="#94A3B8" />
            </TouchableOpacity>
          ) : null}

          {/* 검색 결과 이전 / 다음 네비게이션 컨트롤 */}
          {searchMatches.length > 0 && (
            <View style={styles.searchNavigatorRow}>
              <Text style={styles.searchTotalCountText}>
                총 {totalSearchCount}건 ({activeSearchIndex + 1}/{searchMatches.length})
              </Text>
              <TouchableOpacity
                style={styles.searchNavArrowBtn}
                onPress={handlePrevSearchMatch}
                accessibilityRole="button"
                accessibilityLabel="이전 검색 결과"
              >
                <ChevronLeft size={15} color="#1E293B" />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.searchNavArrowBtn}
                onPress={handleNextSearchMatch}
                accessibilityRole="button"
                accessibilityLabel="다음 검색 결과"
              >
                <ChevronRight size={15} color="#1E293B" />
              </TouchableOpacity>
            </View>
          )}

          <View style={styles.searchMatchBadgeList}>
            {searchMatches.length > 0 ? (
              searchMatches.map((m, idx) => (
                <TouchableOpacity
                  key={m.pageNumber}
                  style={[
                    styles.searchMatchPill,
                    (m.pageNumber === currentPage || idx === activeSearchIndex) && styles.searchMatchPillActive,
                  ]}
                  onPress={() => {
                    setActiveSearchIndex(idx);
                    setCurrentPage(m.pageNumber);
                  }}
                >
                  <Text
                    style={[
                      styles.searchMatchPillText,
                      (m.pageNumber === currentPage || idx === activeSearchIndex) && styles.searchMatchPillTextActive,
                    ]}
                  >
                    P.{m.pageNumber} ({m.count}건)
                  </Text>
                </TouchableOpacity>
              ))
            ) : (() => {
              const docHasSearchableText =
                unredactedDocumentPages.some((p) => (p.content || '').trim().length > 0) ||
                pdfPages.some((p) => Array.isArray(p.textItems) && p.textItems.length > 0);
              const needsOcr = isScannedPdf || (!docHasSearchableText && !bgIndexProgress);
              const statusMsg = needsOcr
                ? '검색 가능한 텍스트 없음 (OCR 필요)'
                : searchQuery
                ? bgIndexProgress
                  ? `일치 결과 없음 (검색 준비 중: ${bgIndexProgress.indexed}/${bgIndexProgress.total}쪽)`
                  : '일치 결과 없음'
                : bgIndexProgress
                ? `검색 준비 중 (${bgIndexProgress.indexed}/${bgIndexProgress.total}쪽 인덱싱)...`
                : '키워드를 입력하면 페이지별 일치 항목이 표시됩니다';
              return (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <Text style={searchQuery ? styles.searchNoMatchText : styles.searchPromptText}>
                    {statusMsg}
                  </Text>
                  {needsOcr && (
                    <TouchableOpacity
                      style={[styles.acrobatToolMiniBtn, { backgroundColor: '#EFF6FF', borderColor: '#93C5FD' }]}
                      onPress={() => setIsOcrModalOpen(true)}
                    >
                      <Sparkles size={11} color="#1D4ED8" />
                      <Text style={[styles.acrobatToolMiniText, { color: '#1D4ED8' }]}>
                        한/영 OCR 실행
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              );
            })()}
          </View>
        </View>
      )}

      {/* 속지 템플릿 변경 바 (현재 쪽 / 이후 새 쪽 / 전체 쪽 분리 적용) */}
      {isTemplateMenuOpen && (
        <View style={[styles.templateSelectionBar, { flexWrap: 'wrap', gap: 6 }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Text style={styles.templateSelectionTitle}>적용 범위:</Text>
            {(
              [
                { key: 'current', label: `현재 쪽 (P.${currentPage})` },
                { key: 'future', label: '이후 새 쪽' },
                { key: 'all', label: `전체 쪽 (${totalPages}쪽)` },
              ] as const
            ).map((sc) => (
              <TouchableOpacity
                key={sc.key}
                testID={`template-scope-${sc.key}`}
                style={[
                  styles.templateOptionBtn,
                  templateScope === sc.key && { backgroundColor: '#0F766E', borderColor: '#0F766E' },
                ]}
                onPress={() => setTemplateScope(sc.key)}
                accessibilityRole="button"
                accessibilityState={{ selected: templateScope === sc.key }}
              >
                <Text
                  style={[
                    styles.templateOptionText,
                    templateScope === sc.key && { color: '#FFFFFF' },
                  ]}
                >
                  {sc.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <Text style={styles.templateSelectionTitle}>속지:</Text>
            {(
              [
                { key: 'blank', label: '무지' },
                { key: 'lined', label: '줄노트' },
                { key: 'grid', label: '모눈' },
                { key: 'dot', label: '도트' },
                { key: 'cornell', label: '코넬' },
                { key: 'dark', label: '다크 칠판' },
              ] as const
            ).map((t) => {
              const activeTpl =
                templateScope === 'current'
                  ? pageTemplates[currentPage] || paperTemplate
                  : paperTemplate;
              return (
                <TouchableOpacity
                  key={t.key}
                  style={[
                    styles.templateOptionBtn,
                    activeTpl === t.key && styles.templateOptionBtnActive,
                  ]}
                  onPress={() => {
                    if (templateScope === 'current') {
                      setPageTemplates((prev) => ({ ...prev, [currentPage]: t.key }));
                      if (totalPages <= 1) setPaperTemplate(t.key);
                      setExportToastMessage(`📄 P.${currentPage} 현재 쪽 속지를 '${t.label}'로 변경했습니다.`);
                    } else if (templateScope === 'future') {
                      setPageTemplates((prev) => {
                        const preserved = { ...prev };
                        for (let p = 1; p <= totalPages; p++) {
                          if (!preserved[p]) preserved[p] = paperTemplate;
                        }
                        return preserved;
                      });
                      setPaperTemplate(t.key);
                      setExportToastMessage(`📄 이후 추가되는 새 쪽 기본 속지를 '${t.label}'로 설정했습니다.`);
                    } else {
                      const nextAll: Record<number, PaperTemplate> = {};
                      for (let p = 1; p <= totalPages; p++) nextAll[p] = t.key;
                      setPageTemplates(nextAll);
                      setPaperTemplate(t.key);
                      setExportToastMessage(`📄 전체 ${totalPages}쪽 속지를 '${t.label}'로 일괄 변경했습니다.`);
                    }
                    setTimeout(() => setExportToastMessage(null), 2000);
                    setIsTemplateMenuOpen(false);
                  }}
                >
                  <Text
                    style={[
                      styles.templateOptionText,
                      activeTpl === t.key && styles.templateOptionTextActive,
                    ]}
                  >
                    {t.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      )}

      {/* 손바닥 탐색 모드 알림 배너 */}
      {activeTool === 'hand' && (!isPdfMode || pdfWorkspaceTab === 'annotate') && (
        <View style={styles.handModeNoticeBanner}>
          <Hand size={14} color="#059669" />
          <Text style={styles.handModeNoticeText}>
            손바닥 탐색 모드: 문서를 꾹 누른 채 위아래로 밀면 부드럽게 드래그 스크롤됩니다 (필기 방지 활성화)
          </Text>
        </View>
      )}

      {/* 실시간 오디오 레코딩 배너 (녹음 진행 중일 때만 상단 부유) */}
      {isRecording && (
        <View style={styles.audioFloatingWrapper}>
          <AudioRecordingStudio
            isRecording={isRecording}
            stopRequestCount={recordStopRequestCount}
            onStopRecording={handleStopRecording}
            onCancelRecording={() => setIsRecording(false)}
          />
        </View>
      )}

      {/* 플로팅 오디오 플레이어 독 (모든 페이지 오디오 컨트롤: -5초, +5초, 처음으로, 음소거 완비) */}
      {isAudioDockOpen && audioNotes.length > 0 && (
        <View style={styles.floatingAudioDock}>
          <View style={styles.audioDockHeader}>
            <View style={styles.audioDockHeaderLeft}>
              <Volume2 size={15} color="#2563EB" />
              <Text style={styles.audioDockTitle}>
                문서 음성 메모 ({audioNotes.length}개)
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => setIsAudioDockOpen(false)}
              style={styles.audioDockCloseBtn}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            >
              <X size={15} color="#64748B" />
            </TouchableOpacity>
          </View>
          <ScrollView style={styles.audioDockScroll} nestedScrollEnabled showsVerticalScrollIndicator>
            {audioNotes.map((audio, idx) => (
              <AudioPlayerBar
                key={audio.id}
                audio={audio}
                index={idx}
                totalCount={audioNotes.length}
                isPdfNote={true}
                accentColor="#2563EB"
                onDelete={() => handleDeleteAudio(audio.id)}
                onUpdateTitle={(newTitle) => handleUpdateAudio(audio.id, { title: newTitle })}
                onUpdateAudio={(partial) => handleUpdateAudio(audio.id, partial)}
                onPressPageBadge={(targetPage) => {
                  setCurrentPage(targetPage);
                }}
              />
            ))}
          </ScrollView>
        </View>
      )}

      {/* 1.8 스키마 v2: 필기 레이어 · 스냅 · 각도기 · PDF 확장 여백 패널 (111-119, 127, 130) */}
      <PdfLayersMarginPanel
        visible={isLayersPanelOpen || isMarginPanelOpen}
        mode={isMarginPanelOpen ? 'margin' : 'layers'}
        layers={layers}
        activeLayerId={activeLayerId}
        eraseActiveLayerOnly={eraseActiveLayerOnly}
        snapStrength={snapStrength}
        isRulerGuideOpen={isRulerGuideOpen}
        rulerAngleDeg={rulerAngleDeg}
        currentPage={currentPage}
        totalPages={totalPages}
        currentMargin={resolvePageMarginConfig(currentPage, pdfPageMargins, pdfPages[currentPage - 1])}
        isAllPagesMarginSame={Boolean(pdfPageMargins[0] && !pdfPageMargins[currentPage])}
        currentOrientationLock={pdfPages[currentPage - 1]?.orientationLock || 'auto'}
        canRedo={redoStack.length > 0}
        canUndo={undoStack.length > 0}
        canUndoMargin={marginUndoStack.length > 0}
        tempStrokeCount={tempStrokeCount}
        canAlignBoxes={textBoxes.filter((t) => (t.pageIndex || 1) === currentPage).length >= 2}
        onSelectLayer={(id) => {
          setActiveLayerId(id);
          const lyr = layers.find((l) => l.id === id);
          if (lyr && !lyr.visible) {
            setLayers((prev) => prev.map((l) => (l.id === id ? { ...l, visible: true } : l)));
          }
        }}
        onToggleLayerVisible={(id) =>
          setLayers((prev) => prev.map((l) => (l.id === id ? { ...l, visible: !l.visible } : l)))
        }
        onToggleLayerLocked={(id) =>
          setLayers((prev) => prev.map((l) => (l.id === id ? { ...l, locked: !l.locked } : l)))
        }
        onToggleEraseActiveLayerOnly={() => setEraseActiveLayerOnly((v) => !v)}
        onClearTemporaryLayers={handleClearTemporaryLayers}
        onUndoLast={handleUndo}
        onUndoMargin={handleUndoPageMargin}
        onChangeSnapStrength={(s) => setSnapStrength(s)}
        onToggleRulerGuide={() => setIsRulerGuideOpen((v) => !v)}
        onChangeRulerAngle={(deg) => setRulerAngleDeg(deg)}
        onInsertSymbolStamp={handleInsertSymbolStamp}
        onAlignTextBoxes={handleAlignTextBoxes}
        onRedo={handleRedo}
        onSetPageMargin={handleSetPageMargin}
        onSetOrientationLock={handleSetOrientationLock}
        onClose={() => {
          setIsLayersPanelOpen(false);
          setIsMarginPanelOpen(false);
        }}
      />

      {/* 2. 중앙 메인 작업 영역 (휴대폰은 발췌 노트를 아래로, 태블릿·데스크톱은 PDF와 나란히 배치) */}
      <View
        style={[
          styles.workspaceBody,
          !isWideScreen && isSideNoteOpen && { flexDirection: 'column' },
        ]}
      >
        {isPdfMode && pdfWorkspaceTab !== 'annotate' ? (
          <PdfAcrobatStudioPanel
            mode={pdfWorkspaceTab}
            title={title}
            pdfPages={pdfPages}
            currentPage={currentPage}
            pageRotations={pageRotations}
            strokeCountsByPage={strokeCountsByPage}
            allNotes={notes}
            currentNoteId={activeNoteId}
            mergedSources={recentMergedSources}
            onSelectPageAndAnnotate={(pNum) => {
              setCurrentPage(pNum);
              setPdfWorkspaceTab('annotate');
            }}
            onMovePage={handleMovePage}
            onRotatePage={handleRotatePageAt}
            onDuplicatePage={handleDuplicatePage}
            onDeletePage={handleDeletePage}
            onInsertBlankPageAfter={handleInsertBlankPageAfter}
            onMergePages={handleMergePages}
            onSplitPages={handleSplitPages}
            onDownloadSplitPdf={handleDownloadSplitPdf}
            onDownloadMergedPdf={() =>
              void handleDownloadSplitPdf(
                pdfPages.map((_, i) => i + 1),
                title
              )
            }
            onSwitchToOrganize={() => setPdfWorkspaceTab('organize')}
            onBatchRotatePages={handleBatchRotatePages}
            onBatchDeletePages={handleBatchDeletePages}
            onSplitEveryNPages={handleSplitEveryNPages}
            onCreateMergedPdfNote={handleCreateMergedPdfNote}
          />
        ) : (
          <>
        {/* 썸네일 오버뷰 사이드 드로어 (페이지 관리: 복제/삭제/추가) */}
        {isOverviewOpen && (
          <View style={styles.thumbnailSidebar}>
            <View style={styles.thumbnailHeader}>
              <Text style={styles.thumbnailHeaderText}>통합 탐색 ({totalPages}장)</Text>
              <TouchableOpacity
                onPress={() => setIsOverviewOpen(false)}
                accessibilityRole="button"
                accessibilityLabel="페이지 관리 닫기"
              >
                <X size={18} color="#94A3B8" />
              </TouchableOpacity>
            </View>

            {/* 통합 탐색 패널: 인라인 페이지 이동 + 이전 위치로 복귀 */}
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                paddingHorizontal: 10,
                paddingVertical: 7,
                backgroundColor: '#F8FAFC',
                borderBottomWidth: 1,
                borderBottomColor: '#E2E8F0',
              }}
            >
              <TextInput
                style={{
                  flex: 1,
                  backgroundColor: '#FFFFFF',
                  borderWidth: 1,
                  borderColor: '#CBD5E1',
                  borderRadius: 6,
                  paddingHorizontal: 8,
                  paddingVertical: 4,
                  fontSize: 12,
                  color: '#0F172A',
                }}
                value={overviewJumpInput}
                onChangeText={(v) => setOverviewJumpInput(v.replace(/[^0-9]/g, ''))}
                placeholder={`쪽 이동 (1~${totalPages})`}
                placeholderTextColor="#94A3B8"
                keyboardType="numeric"
                accessibilityLabel="통합 탐색 쪽 번호 입력"
                onSubmitEditing={() => {
                  const n = parseInt(overviewJumpInput, 10);
                  if (!isNaN(n) && n >= 1) {
                    jumpToPageWithHistory(n);
                    setOverviewJumpInput('');
                  }
                }}
              />
              <TouchableOpacity
                style={{
                  backgroundColor: '#2563EB',
                  borderRadius: 6,
                  paddingHorizontal: 9,
                  paddingVertical: 5,
                }}
                onPress={() => {
                  const n = parseInt(overviewJumpInput, 10);
                  if (!isNaN(n) && n >= 1) {
                    jumpToPageWithHistory(n);
                    setOverviewJumpInput('');
                  }
                }}
                accessibilityRole="button"
                accessibilityLabel="입력 페이지로 즉시 이동"
              >
                <Text style={{ fontSize: 11, fontWeight: '700', color: '#FFFFFF' }}>이동</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={pageJumpHistory.back.length === 0}
                onPress={handleNavigateJumpBack}
                style={{
                  backgroundColor: pageJumpHistory.back.length > 0 ? '#EFF6FF' : '#F1F5F9',
                  borderWidth: 1,
                  borderColor: pageJumpHistory.back.length > 0 ? '#93C5FD' : '#E2E8F0',
                  borderRadius: 6,
                  paddingHorizontal: 7,
                  paddingVertical: 5,
                  opacity: pageJumpHistory.back.length > 0 ? 1 : 0.45,
                }}
                accessibilityRole="button"
                accessibilityLabel="이전 위치로 돌아가기"
              >
                <Text
                  style={{
                    fontSize: 10.5,
                    fontWeight: '700',
                    color: pageJumpHistory.back.length > 0 ? '#1D4ED8' : '#64748B',
                  }}
                >
                  이전 위치로
                  {pageJumpHistory.back.length > 0
                    ? ` (P.${pageJumpHistory.back[pageJumpHistory.back.length - 1]})`
                    : ''}
                </Text>
              </TouchableOpacity>
            </View>

            {/* 즐겨찾기 북마크 및 목차 필터 탭 (Notewise / Flexcil / Goodnotes 벤치마크) */}
            <View style={styles.overviewFilterRow}>
              <TouchableOpacity
                style={[styles.overviewFilterChip, thumbnailFilter === 'all' && styles.overviewFilterChipActive]}
                onPress={() => setThumbnailFilter('all')}
              >
                <Text style={[styles.overviewFilterText, thumbnailFilter === 'all' && styles.overviewFilterTextActive]}>
                  전체 ({totalPages})
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.overviewFilterChip, thumbnailFilter === 'bookmarks' && styles.overviewFilterChipActive]}
                onPress={() => setThumbnailFilter('bookmarks')}
              >
                <Bookmark
                  size={12}
                  color={thumbnailFilter === 'bookmarks' ? '#F59E0B' : '#64748B'}
                  fill={thumbnailFilter === 'bookmarks' ? '#F59E0B' : 'none'}
                />
                <Text style={[styles.overviewFilterText, thumbnailFilter === 'bookmarks' && styles.overviewFilterTextActive]}>
                  즐겨찾기 ({bookmarkedPages.length})
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.overviewFilterChip, thumbnailFilter === 'outline' && styles.overviewFilterChipActive]}
                onPress={() => setThumbnailFilter('outline')}
              >
                <List
                  size={12}
                  color={thumbnailFilter === 'outline' ? '#2563EB' : '#64748B'}
                />
                <Text style={[styles.overviewFilterText, thumbnailFilter === 'outline' && styles.overviewFilterTextActive]}>
                  목차 {pdfOutline.length > 0 ? `(${pdfOutline.length})` : ''}
                </Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.thumbnailList}>
              {thumbnailFilter === 'outline' ? (
                <View style={styles.outlineSectionContainer}>
                  {pdfOutline.length > 0 ? (
                    pdfOutline.map((item, idx) => {
                      const targetP = Math.max(1, Math.min(totalPages, item.pageNumber || 1));
                      const isCur = targetP === currentPage;
                      const indentPx = Math.max(0, Math.min(3, item.level || 0)) * 14;
                      return (
                        <TouchableOpacity
                          key={item.id || `${idx}_${targetP}`}
                          style={[
                            styles.outlineItemCard,
                            isCur && styles.outlineItemCardActive,
                            indentPx > 0 && { marginLeft: indentPx },
                          ]}
                          onPress={() => {
                            setCurrentPage(targetP);
                            setIsOverviewOpen(false);
                            setExportToastMessage(`📑 P.${targetP} '${item.title}' 목차로 이동했습니다.`);
                            setTimeout(() => setExportToastMessage(null), 1800);
                          }}
                        >
                          <View style={[styles.outlineItemBadge, isCur && styles.outlineItemBadgeActive]}>
                            <Text style={[styles.outlineItemBadgeText, isCur && styles.outlineItemBadgeTextActive]}>
                              P.{targetP}
                            </Text>
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.outlineItemTitle, isCur && styles.outlineItemTitleActive]} numberOfLines={1}>
                              {item.title}
                            </Text>
                            {item.level ? (
                              <Text style={styles.outlineItemSubtitle} numberOfLines={1}>
                                하위 목차 · Level {item.level}
                              </Text>
                            ) : null}
                          </View>
                          <ChevronRight size={14} color={isCur ? '#2563EB' : '#94A3B8'} />
                        </TouchableOpacity>
                      );
                    })
                  ) : isPdfMode && activeDocument?.pages && activeDocument.pages.length > 0 ? (
                    activeDocument.pages.map((p) => {
                      const isCur = p.pageNumber === currentPage;
                      return (
                        <TouchableOpacity
                          key={p.pageNumber}
                          style={[styles.outlineItemCard, isCur && styles.outlineItemCardActive]}
                          onPress={() => {
                            setCurrentPage(p.pageNumber);
                            setIsOverviewOpen(false);
                            setExportToastMessage(`📑 P.${p.pageNumber} '${p.title}' 목차로 이동했습니다.`);
                            setTimeout(() => setExportToastMessage(null), 1800);
                          }}
                        >
                          <View style={[styles.outlineItemBadge, isCur && styles.outlineItemBadgeActive]}>
                            <Text style={[styles.outlineItemBadgeText, isCur && styles.outlineItemBadgeTextActive]}>
                              P.{p.pageNumber}
                            </Text>
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.outlineItemTitle, isCur && styles.outlineItemTitleActive]} numberOfLines={1}>
                              {p.title}
                            </Text>
                            {p.subtitle ? (
                              <Text style={styles.outlineItemSubtitle} numberOfLines={1}>
                                {p.subtitle}
                              </Text>
                            ) : null}
                          </View>
                          <ChevronRight size={14} color={isCur ? '#2563EB' : '#94A3B8'} />
                        </TouchableOpacity>
                      );
                    })
                  ) : (
                    <View style={styles.emptyBookmarksBox}>
                      <List size={24} color="#CBD5E1" />
                      <Text style={styles.emptyBookmarksText}>등록된 문서 목차가 없습니다.</Text>
                      <Text style={styles.emptyBookmarksSubtext}>
                        PDF 문서 페이지를 추가하거나 상단 북마크로 중요한 페이지를 마크하세요.
                      </Text>
                    </View>
                  )}
                </View>
              ) : (
                <>
                  {Array.from({ length: totalPages })
                    .map((_, idx) => idx + 1)
                    .filter((pNum) => thumbnailFilter === 'all' || bookmarkedPages.includes(pNum))
                    .map((pNum) => {
                      const idx = pNum - 1;
                      const isSelected = pNum === currentPage;
                      const isPageBookmarked = bookmarkedPages.includes(pNum);
                      return (
                        <View
                          key={pNum}
                          style={[styles.thumbnailCard, isSelected && styles.thumbnailCardSelected]}
                        >
                          <TouchableOpacity
                            style={styles.thumbnailTouchArea}
                            onPress={() => {
                              setCurrentPage(pNum);
                              setIsOverviewOpen(false);
                            }}
                          >
                            <View style={styles.thumbnailMiniPage}>
                              {isPageBookmarked && (
                                <View style={styles.thumbnailBookmarkRibbon}>
                                  <Bookmark size={11} color="#F59E0B" fill="#F59E0B" />
                                </View>
                              )}
                              {isPdfMode && pdfPages[idx]?.renderedImageUri ? (
                                <Image
                                  source={{ uri: pdfPages[idx].renderedImageUri }}
                                  style={{ width: '100%', height: '100%' }}
                                  resizeMode="contain"
                                />
                              ) : (
                                <Text style={styles.thumbnailPageContent} numberOfLines={4}>
                                  {isPdfMode && activeDocument?.pages[idx]
                                    ? activeDocument.pages[idx].title
                                    : `Page ${pNum} 노트`}
                                </Text>
                              )}
                            </View>
                            <Text style={[styles.thumbnailLabel, isSelected && styles.thumbnailLabelSelected]}>
                              페이지 {pNum}
                            </Text>
                          </TouchableOpacity>

                          {/* 페이지별 복제 및 삭제 액션 버튼 */}
                          <View style={styles.thumbnailActionsRow}>
                            <TouchableOpacity
                              style={styles.thumbnailActionBtn}
                              onPress={() => handleDuplicatePage(pNum)}
                              accessibilityRole="button"
                              accessibilityLabel={`페이지 ${pNum} 복제`}
                            >
                              <Copy size={12} color="#2563EB" />
                              <Text style={styles.thumbnailActionText}>복제</Text>
                            </TouchableOpacity>
                            {totalPages > 1 && (
                              <TouchableOpacity
                                style={styles.thumbnailActionBtn}
                                onPress={() => handleDeletePage(pNum)}
                              >
                                <Trash2 size={12} color="#EF4444" />
                                <Text style={[styles.thumbnailActionText, { color: '#EF4444' }]}>삭제</Text>
                              </TouchableOpacity>
                            )}
                          </View>
                        </View>
                      );
                    })}

                  {/* 즐겨찾기 비어있을 때 안내 */}
                  {thumbnailFilter === 'bookmarks' && bookmarkedPages.length === 0 && (
                    <View style={styles.emptyBookmarksBox}>
                      <Bookmark size={24} color="#CBD5E1" />
                      <Text style={styles.emptyBookmarksText}>즐겨찾기한 페이지가 없습니다.</Text>
                      <Text style={styles.emptyBookmarksSubtext}>
                        상단 바의 북마크 아이콘(🔖)을 눌러 등록해보세요.
                      </Text>
                    </View>
                  )}
                </>
              )}

              {/* 새 페이지 추가 버튼 */}
              <TouchableOpacity
                style={styles.addPageThumbnailBtn}
                onPress={() => setIsAddPageTemplateModalOpen(true)}
                accessibilityRole="button"
                accessibilityLabel="새 페이지 추가"
              >
                <Plus size={16} color="#2563EB" />
                <Text style={styles.addPageThumbnailText}>새 페이지 추가</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        )}

        {/* 스크롤 가능한 메인 문서 A4 뷰 (단일 / 연속 스크롤 / 양면 2쪽 지원) */}
        <ScrollView
          ref={canvasScrollRef}
          dataSet={{ pdfCanvasViewport: 'true' }}
          scrollEnabled={Platform.OS === 'web' ? true : activeTool === 'hand' || isPalmRejectionEnabled}
          style={[
            styles.canvasScrollView,
            Platform.OS === 'web' && (activeTool === 'hand' || isSpacePanning)
              ? ({ cursor: isHandPanning ? 'grabbing' : 'grab', userSelect: 'none' } as any)
              : null,
          ]}
          contentContainerStyle={[
            styles.canvasScrollContent,
            viewLayout === 'two-up' && styles.canvasScrollContentTwoUp,
            viewLayout === 'continuous' && { gap: 28 },
            !isWideScreen && { paddingBottom: 220 },
          ]}
          showsVerticalScrollIndicator={true}
          scrollEventThrottle={16}
          onScroll={(e) => {
            const offsetX = e.nativeEvent?.contentOffset?.x ?? 0;
            const offsetY = e.nativeEvent?.contentOffset?.y ?? 0;
            scrollOffsetRef.current = { x: offsetX, y: offsetY };
            if (viewLayout === 'continuous' && !isProgrammaticScrollRef.current && totalPages > 1) {
              const viewportH = e.nativeEvent?.layoutMeasurement?.height || windowHeight || 720;
              const focalY = offsetY + viewportH * 0.35;
              let detectedPage: number | null = null;
              let bestDist = Infinity;
              for (let p = 1; p <= totalPages; p++) {
                const box = continuousPageLayoutsRef.current[p];
                if (box && box.height > 0) {
                  if (focalY >= box.y && focalY <= box.y + box.height) {
                    detectedPage = p;
                    break;
                  }
                  const centerDist = Math.abs(box.y + box.height / 2 - focalY);
                  if (centerDist < bestDist) {
                    bestDist = centerDist;
                    detectedPage = p;
                  }
                }
              }
              if (detectedPage === null) {
                const sheetH = (pageLayout.height || 1018) * zoomLevel;
                const unitH = Math.max(200, sheetH + 28);
                detectedPage = Math.max(
                  1,
                  Math.min(totalPages, Math.floor(Math.max(0, focalY - 24) / unitH) + 1)
                );
              }
              if (detectedPage !== currentPageRef.current) {
                commitReadingPage(detectedPage, { fromScroll: true });
              }
            }
          }}
          {...(Platform.OS === 'web' && (activeTool === 'hand' || isSpacePanning)
            ? ({ onMouseDown: startHandDragScroll } as any)
            : {})}
        >
          {/* 연속 세로 스크롤(Continuous) 모드: 현재 페이지 앞의 페이지들 렌더링 (여백·회전·강조·레이어 통합) */}
          {viewLayout === 'continuous' &&
            Array.from({ length: Math.max(0, currentPage - 1) }).map((_, idx) => {
              const pNum = idx + 1;
              return (
                <PdfCompanionPageCard
                  key={`cont_prev_${pNum}`}
                  pageNumber={pNum}
                  totalPages={totalPages}
                  baseWidth={pageLayout.width || 720}
                  baseHeight={pageLayout.height || 1018}
                  isPdfMode={isPdfMode}
                  isNightMode={isNightMode}
                  paperTemplate={paperTemplate}
                  pageTemplate={pageTemplates[pNum]}
                  rotationDeg={pageRotations[pNum] || 0}
                  pageData={pdfPages[pNum - 1]}
                  docPageFallback={activeDocument?.pages[pNum - 1]}
                  pageMargins={pdfPageMargins}
                  strokes={strokes}
                  highlights={pdfHighlights}
                  textBoxes={textBoxes}
                  stamps={pdfStamps}
                  redactions={pdfRedactions}
                  pageImages={pageImages}
                  pageOverlays={pageOverlays}
                  headerFooter={pdfHeaderFooter}
                  hiddenLayerIds={hiddenLayerIds}
                  watermark={pdfWatermark}
                  sheetBaseStyle={styles.a4PageSheet}
                  companionSheetStyle={styles.companionPageSheet}
                  onSelectPage={(target) => commitReadingPage(target, { fromScroll: true })}
                  onPageLayout={(targetPageNum, y, height) => {
                    continuousPageLayoutsRef.current[targetPageNum] = { y, height };
                  }}
                />
              );
            })}

          {/* A4/원본비율 활성 문서 시트 (고해상도 그림자 및 경계선 · 확장 필기 여백 127 포함) */}
          <View
            ref={pageContainerRef}
            style={[
              styles.a4PageSheet,
              isNightMode
                ? { backgroundColor: '#0F172A', borderColor: '#1E293B' }
                : {
                    backgroundColor:
                      (pageTemplates[currentPage] || paperTemplate) === 'dark'
                        ? '#1E293B'
                        : '#FFFFFF',
                  },
              (effectivePageGeo.rightExtraPx > 0 || effectivePageGeo.bottomExtraPx > 0) && {
                width: effectivePageGeo.totalWidth,
                maxWidth: effectivePageGeo.totalWidth,
              },
              ((isPdfMode && Boolean(pdfPages[currentPage - 1]?.aspectRatio)) ||
                effectivePageGeo.rightExtraPx > 0 ||
                effectivePageGeo.bottomExtraPx > 0) && {
                minHeight: effectivePageGeo.totalHeight,
                height: effectivePageGeo.totalHeight,
              },
              {
                transform: [
                  { scale: zoomLevel },
                  ...(pageRotations[currentPage] ? [{ rotate: `${pageRotations[currentPage]}deg` }] : []),
                ],
              },
            ]}
            onLayout={(e) => {
              const { y, width, height } = e.nativeEvent.layout;
              const rawBaseW = Math.max(240, width - effectivePageGeo.rightExtraPx);
              const rawBaseH = Math.max(120, height - effectivePageGeo.bottomExtraPx);
              setPageLayout((prev) =>
                Math.abs(prev.width - rawBaseW) < 2 && Math.abs(prev.height - rawBaseH) < 2
                  ? prev
                  : { width: rawBaseW, height: rawBaseH }
              );
              continuousPageLayoutsRef.current[currentPageRef.current] = { y, height };
            }}
          >
            {/* 원본 PDF 페이지 영역 ([0,0,baseWidth,baseHeight] 고정 — 여백 추가 시에도 1:1 정렬 유지) */}
            <View
              style={
                effectivePageGeo.rightExtraPx > 0 || effectivePageGeo.bottomExtraPx > 0
                  ? {
                      position: 'absolute',
                      left: 0,
                      top: 0,
                      width: effectivePageGeo.baseWidth,
                      height: effectivePageGeo.baseHeight,
                    }
                  : StyleSheet.absoluteFill
              }
              pointerEvents="none"
            >
              {/* 속지 패턴 렌더링 (원본 PDF 이미지가 없을 때만 속지 표시) */}
              {!pdfPages[currentPage - 1]?.renderedImageUri &&
                (!isPdfMode || pageTemplates[currentPage] || !activeDocument?.pages[currentPage - 1]) && (
                <View style={StyleSheet.absoluteFill} pointerEvents="none">
                  <PaperTemplatePattern
                    template={isNightMode ? 'dark' : pageTemplates[currentPage] || paperTemplate}
                  />
                </View>
              )}

              {/* PDF 모드: 1순위 실제 PDF 원본 렌더링 이미지, 2순위 구조화 텍스트 본문 */}
              {isPdfMode && pdfPages[currentPage - 1]?.renderedImageUri ? (
                <View style={StyleSheet.absoluteFill} pointerEvents="none">
                  <Image
                    source={{ uri: pdfPages[currentPage - 1].renderedImageUri }}
                    style={{ width: '100%', height: '100%' }}
                    resizeMode="contain"
                  />
                </View>
              ) : isPdfMode && activeDocument?.pages[currentPage - 1] ? (
                <View
                  style={[styles.pdfPageContent, isNightMode && styles.pdfPageContentDark]}
                  pointerEvents="none"
                >
                  <View style={styles.pdfHeaderRow}>
                    <Text style={[styles.pdfDocTag, isNightMode && styles.pdfDocTagDark]}>
                      StickyCraft Document
                    </Text>
                    <Text style={[styles.pdfPageTag, isNightMode && styles.pdfPageTagDark]}>
                      PAGE {currentPage} OF {totalPages}
                    </Text>
                  </View>
                  <Text style={[styles.pdfPageTitle, isNightMode && styles.pdfPageTitleDark]}>
                    {activeDocument.pages[currentPage - 1].title}
                  </Text>
                  <Text style={[styles.pdfPageSubtitle, isNightMode && styles.pdfPageSubtitleDark]}>
                    {activeDocument.pages[currentPage - 1].subtitle}
                  </Text>
                  <View style={[styles.pdfDivider, isNightMode && styles.pdfDividerDark]} />
                  <Text style={[styles.pdfBodyText, isNightMode && styles.pdfBodyTextDark]}>
                    {activeDocument.pages[currentPage - 1].content}
                  </Text>
                </View>
              ) : null}
            </View>

            {/* 127 · 확장된 오른쪽 / 하단 필기 여백 영역 */}
            {effectivePageGeo.rightExtraPx > 0 && (
              <View
                pointerEvents="none"
                style={{
                  position: 'absolute',
                  left: effectivePageGeo.baseWidth,
                  top: 0,
                  width: effectivePageGeo.rightExtraPx,
                  height: effectivePageGeo.totalHeight,
                  backgroundColor: isNightMode ? '#1E293B' : '#F8FAFC',
                  borderLeftWidth: 1.5,
                  borderStyle: 'dashed',
                  borderLeftColor: isNightMode ? '#475569' : '#94A3B8',
                }}
              >
                <PaperTemplatePattern template={effectivePageGeo.backgroundPattern} />
              </View>
            )}
            {effectivePageGeo.bottomExtraPx > 0 && (
              <View
                pointerEvents="none"
                style={{
                  position: 'absolute',
                  left: 0,
                  top: effectivePageGeo.baseHeight,
                  width: effectivePageGeo.baseWidth,
                  height: effectivePageGeo.bottomExtraPx,
                  backgroundColor: isNightMode ? '#1E293B' : '#F8FAFC',
                  borderTopWidth: 1.5,
                  borderStyle: 'dashed',
                  borderTopColor: isNightMode ? '#475569' : '#94A3B8',
                }}
              >
                <PaperTemplatePattern template={effectivePageGeo.backgroundPattern} />
              </View>
            )}

            {/* 머리글 · 바닥글 · 자동 페이지 번호 오버레이 */}
            {pdfHeaderFooter.enabled && (
              <View style={StyleSheet.absoluteFill} pointerEvents="none">
                {pdfHeaderFooter.headerText.trim() ? (
                  <Text style={styles.pdfHeaderOverlayText}>{pdfHeaderFooter.headerText}</Text>
                ) : null}
                <View style={styles.pdfFooterOverlayRow}>
                  <Text style={styles.pdfFooterOverlayText}>{pdfHeaderFooter.footerText}</Text>
                  {pdfHeaderFooter.showPageNumbers && (
                    <Text style={styles.pdfFooterOverlayPageNum}>
                      {currentPage} / {totalPages}
                    </Text>
                  )}
                </View>
              </View>
            )}

            {/* 대각선 워터마크 오버레이 (기밀 CONFIDENTIAL / 초안 DRAFT 등) */}
            {pdfWatermark.enabled && pdfWatermark.text.trim().length > 0 && (
              <View style={styles.pdfWatermarkOverlay} pointerEvents="none">
                <Text
                  style={[
                    styles.pdfWatermarkText,
                    {
                      color: pdfWatermark.color || '#DC2626',
                      opacity: Math.max(0.05, Math.min(0.45, pdfWatermark.opacity || 0.14)),
                    },
                  ]}
                >
                  {pdfWatermark.text}
                </Text>
              </View>
            )}

            {/* 수정 테이프(Whiteout) 본체 레이어 — 필기·텍스트 상자 아래에서 원본 내용 가림 */}
            {pageOverlays
              .filter(
                (ov) =>
                  ov.type === 'whiteout' &&
                  (ov.pageIndex || 1) === currentPage &&
                  (!ov.layerId || !hiddenLayerIds.has(ov.layerId))
              )
              .map((ov) => (
                <View
                  key={`wo_bg_${ov.id}`}
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    left: ov.x,
                    top: ov.y,
                    width: Math.max(8, ov.width),
                    height: Math.max(8, ov.height),
                    backgroundColor: ov.whiteoutColor || '#FFFFFF',
                    alignItems: 'center',
                    justifyContent: 'center',
                    paddingHorizontal: 3,
                    borderWidth:
                      activeTool === 'whiteout' || activeTool === 'eraser' || selectedOverlayId === ov.id
                        ? 1
                        : 0,
                    borderStyle: 'dashed',
                    borderColor: '#0EA5E9',
                  }}
                >
                  {ov.replacementText ? (
                    <Text
                      numberOfLines={2}
                      style={{
                        fontSize: ov.replacementFontSize || 13,
                        fontWeight: '600',
                        color: ov.replacementTextColor || '#0F172A',
                        textAlign: 'center',
                      }}
                    >
                      {ov.replacementText}
                    </Text>
                  ) : null}
                </View>
              ))}

            {/* 손글씨 & 기하 도형 & PDF 블록 발췌 & 먹칠 드래그 실시간 벡터 SVG 오버레이 레이어 */}
            <View
              style={[
                StyleSheet.absoluteFill,
                Platform.OS === 'web' &&
                  ({
                    cursor:
                      activeTool === 'hand' || isSpacePanning
                        ? isHandPanning
                          ? 'grabbing'
                          : 'grab'
                        : activeTool === 'text'
                        ? 'text'
                        : 'crosshair',
                    userSelect: 'none',
                    touchAction: activeTool === 'hand' ? 'pan-y pan-x' : 'none',
                  } as any),
              ]}
              {...(Platform.OS !== 'web' ? panResponder.panHandlers : {})}
              {...(Platform.OS === 'web'
                ? ({
                    onPointerDown: handleWebMouseDown,
                    onPointerMove: handleWebMouseMove,
                    onPointerUp: handleWebMouseUp,
                    onPointerCancel: handleWebMouseUp,
                    onPointerLeave: handleWebMouseUp,
                  } as any)
                : {})}
            >
              <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
                {/* 126 · 본문 글자 영역에 스냅된 형광펜 강조 */}
                {pdfHighlights
                  .filter(
                    (hl) =>
                      hl.pageIndex === currentPage &&
                      (!hl.layerId || !hiddenLayerIds.has(hl.layerId))
                  )
                  .map((hl) => (
                    <Rect
                      key={hl.id}
                      x={hl.nx * effectivePageGeo.baseWidth}
                      y={hl.ny * effectivePageGeo.baseHeight}
                      width={Math.max(4, hl.nw * effectivePageGeo.baseWidth)}
                      height={Math.max(8, hl.nh * effectivePageGeo.baseHeight)}
                      fill={hl.color || '#FACC15'}
                      opacity={hl.opacity ?? 0.34}
                      rx={2}
                    />
                  ))}

                {/* 116 · 자·각도기 가이드 선 */}
                {isRulerGuideOpen && (() => {
                  const rad = (rulerAngleDeg * Math.PI) / 180;
                  const cx = effectivePageGeo.totalWidth / 2;
                  const cy = effectivePageGeo.totalHeight / 2;
                  const len = 480;
                  const dx = Math.cos(rad) * len;
                  const dy = Math.sin(rad) * len;
                  return (
                    <SvgLine
                      x1={cx - dx}
                      y1={cy - dy}
                      x2={cx + dx}
                      y2={cy + dy}
                      stroke="#0F766E"
                      strokeWidth={2}
                      strokeDasharray="8,4"
                    />
                  );
                })()}

                {/* 메모이제이션된 확정 필기/형광펜/도형 레이어 (60fps 드로잉 중 재연산 0%) */}
                <CommittedDocumentStrokesLayer
                  strokes={currentPageStrokes}
                  selectedStrokeIds={selectedStrokeIds}
                />

                {/* 실시간 직사각형 영역 선택 상자 (파란 점선 및 반투명 채우기) */}
                {selectionRect && (
                  <Rect
                    x={Math.min(selectionRect.startX, selectionRect.currentX)}
                    y={Math.min(selectionRect.startY, selectionRect.currentY)}
                    width={Math.max(1, Math.abs(selectionRect.currentX - selectionRect.startX))}
                    height={Math.max(1, Math.abs(selectionRect.currentY - selectionRect.startY))}
                    stroke="#2563EB"
                    strokeWidth={1.8}
                    strokeDasharray="6,4"
                    fill="rgba(37, 99, 235, 0.12)"
                    rx={3}
                  />
                )}

                {/* Flexcil 스타일 실시간 PDF 블록 캡처 드래그 영역 (주황 점선) */}
                {snippetDraftRect && (
                  <Rect
                    x={Math.min(snippetDraftRect.startX, snippetDraftRect.currentX)}
                    y={Math.min(snippetDraftRect.startY, snippetDraftRect.currentY)}
                    width={Math.max(1, Math.abs(snippetDraftRect.currentX - snippetDraftRect.startX))}
                    height={Math.max(1, Math.abs(snippetDraftRect.currentY - snippetDraftRect.startY))}
                    stroke="#D97706"
                    strokeWidth={2.2}
                    strokeDasharray="6,4"
                    fill="rgba(245, 158, 11, 0.14)"
                    rx={4}
                  />
                )}

                {/* 실시간 민감정보 먹칠(Redaction) 드래그 영역 프리뷰 */}
                {redactDraftRect && (
                  <Rect
                    x={Math.min(redactDraftRect.startX, redactDraftRect.currentX)}
                    y={Math.min(redactDraftRect.startY, redactDraftRect.currentY)}
                    width={Math.max(1, Math.abs(redactDraftRect.currentX - redactDraftRect.startX))}
                    height={Math.max(1, Math.abs(redactDraftRect.currentY - redactDraftRect.startY))}
                    stroke="#EF4444"
                    strokeWidth={2}
                    fill="rgba(9, 9, 11, 0.85)"
                    rx={2}
                  />
                )}

                {/* 실시간 수정 테이프(Whiteout) 드래그 영역 프리뷰 */}
                {whiteoutDraftRect && (
                  <Rect
                    x={Math.min(whiteoutDraftRect.startX, whiteoutDraftRect.currentX)}
                    y={Math.min(whiteoutDraftRect.startY, whiteoutDraftRect.currentY)}
                    width={Math.max(1, Math.abs(whiteoutDraftRect.currentX - whiteoutDraftRect.startX))}
                    height={Math.max(1, Math.abs(whiteoutDraftRect.currentY - whiteoutDraftRect.startY))}
                    stroke="#0EA5E9"
                    strokeWidth={2}
                    strokeDasharray="4,3"
                    fill="rgba(255, 255, 255, 0.92)"
                    rx={2}
                  />
                )}

                {/* 현재 실시간 드로잉 중인 도형 프리뷰 */}
                {currentStroke &&
                  currentStroke.tool === 'shape' &&
                  currentStroke.shapeStart &&
                  currentStroke.shapeEnd &&
                  (() => {
                    const s = currentStroke.shapeStart;
                    const e = currentStroke.shapeEnd;
                    if (currentStroke.shapeType === 'rect') {
                      return (
                        <Rect
                          x={Math.min(s.x, e.x)}
                          y={Math.min(s.y, e.y)}
                          width={Math.max(2, Math.abs(e.x - s.x))}
                          height={Math.max(2, Math.abs(e.y - s.y))}
                          stroke={currentStroke.color}
                          strokeWidth={currentStroke.width}
                          fill="none"
                          rx={4}
                        />
                      );
                    }
                    if (currentStroke.shapeType === 'circle') {
                      return (
                        <Circle
                          cx={(s.x + e.x) / 2}
                          cy={(s.y + e.y) / 2}
                          r={Math.max(2, Math.hypot(e.x - s.x, e.y - s.y) / 2)}
                          stroke={currentStroke.color}
                          strokeWidth={currentStroke.width}
                          fill="none"
                        />
                      );
                    }
                    if (currentStroke.shapeType === 'arrow') {
                      const angle = Math.atan2(e.y - s.y, e.x - s.x);
                      const headLen = Math.max(12, currentStroke.width * 3);
                      const lx = e.x - headLen * Math.cos(angle - Math.PI / 6);
                      const ly = e.y - headLen * Math.sin(angle - Math.PI / 6);
                      const rx = e.x - headLen * Math.cos(angle + Math.PI / 6);
                      const ry = e.y - headLen * Math.sin(angle + Math.PI / 6);
                      return (
                        <React.Fragment>
                          <SvgLine
                            x1={s.x}
                            y1={s.y}
                            x2={e.x}
                            y2={e.y}
                            stroke={currentStroke.color}
                            strokeWidth={currentStroke.width}
                            strokeLinecap="round"
                          />
                          <SvgPath
                            d={`M ${lx} ${ly} L ${e.x} ${e.y} L ${rx} ${ry}`}
                            stroke={currentStroke.color}
                            strokeWidth={currentStroke.width}
                            fill="none"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </React.Fragment>
                      );
                    }
                    return (
                      <SvgLine
                        x1={s.x}
                        y1={s.y}
                        x2={e.x}
                        y2={e.y}
                        stroke={currentStroke.color}
                        strokeWidth={currentStroke.width}
                        strokeLinecap="round"
                      />
                    );
                  })()}

                {/* 현재 실시간 드로잉 중인 펜/형광펜 스트로크 */}
                {currentStroke && currentStroke.tool !== 'shape' && (
                  <SvgPath
                    d={pointsToSvgPath(currentStroke.points)}
                    stroke={currentStroke.color}
                    strokeWidth={currentStroke.width}
                    fill="none"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity={currentStroke.tool === 'highlighter' ? 0.45 : 1}
                  />
                )}

                {/* Goodnotes 6 프레젠테이션 레이저 포인터 궤적 및 발광 점 */}
                {laserTrail.length > 1 && (
                  <SvgPath
                    d={pointsToSvgPath(laserTrail)}
                    stroke="#EF4444"
                    strokeWidth={4.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    fill="none"
                    opacity={0.85}
                  />
                )}
                {laserPoint && (
                  <>
                    <Circle
                      cx={laserPoint.x}
                      cy={laserPoint.y}
                      r={14}
                      fill="rgba(239, 68, 68, 0.25)"
                    />
                    <Circle
                      cx={laserPoint.x}
                      cy={laserPoint.y}
                      r={8}
                      fill="rgba(239, 68, 68, 0.55)"
                    />
                    <Circle
                      cx={laserPoint.x}
                      cy={laserPoint.y}
                      r={4.5}
                      fill="#FFFFFF"
                      stroke="#DC2626"
                      strokeWidth={2}
                    />
                  </>
                )}
              </Svg>
              {currentStroke &&
                currentStroke.tool === 'shape' &&
                currentStroke.shapeStart &&
                currentStroke.shapeEnd && (() => {
                  const deg = computeAngleDegBetweenPoints(
                    currentStroke.shapeStart,
                    currentStroke.shapeEnd
                  );
                  const dx = Math.round(Math.abs(currentStroke.shapeEnd.x - currentStroke.shapeStart.x));
                  const dy = Math.round(Math.abs(currentStroke.shapeEnd.y - currentStroke.shapeStart.y));
                  return (
                    <View
                      testID="live-shape-protractor-badge"
                      pointerEvents="none"
                      style={{
                        position: 'absolute',
                        left: Math.max(8, Math.min(effectivePageGeo.totalWidth - 150, currentStroke.shapeEnd.x + 10)),
                        top: Math.max(8, currentStroke.shapeEnd.y - 28),
                        backgroundColor: 'rgba(15, 23, 42, 0.88)',
                        paddingHorizontal: 8,
                        paddingVertical: 3,
                        borderRadius: 10,
                      }}
                    >
                      <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#FFFFFF' }}>
                        {Math.round(deg)}° · {dx}×{dy}px · 스냅 {snapStrength === 'off' ? '꺼짐' : snapStrength === 'light' ? '약' : '강'}
                      </Text>
                    </View>
                  );
                })()}
            </View>

            {/* 수정 테이프(Whiteout) 제거 핸들 (수정테이프/지우개/선택 시 표시) */}
            {pageOverlays
              .filter(
                (ov) =>
                  ov.type === 'whiteout' &&
                  (ov.pageIndex || 1) === currentPage &&
                  (!ov.layerId || !hiddenLayerIds.has(ov.layerId)) &&
                  (activeTool === 'whiteout' ||
                    activeTool === 'eraser' ||
                    selectedOverlayId === ov.id)
              )
              .map((ov) => (
                <View
                  key={`wo_ctrl_${ov.id}`}
                  pointerEvents="box-none"
                  style={{
                    position: 'absolute',
                    left: ov.x,
                    top: ov.y,
                    width: Math.max(8, ov.width),
                    height: Math.max(8, ov.height),
                    zIndex: 35,
                  }}
                >
                  <TouchableOpacity
                    style={styles.overlayRemoveCircle}
                    accessibilityRole="button"
                    accessibilityLabel="수정 테이프 삭제"
                    onPress={() => {
                      pushUndoSnapshot();
                      setPageOverlays((prev) => prev.filter((item) => item.id !== ov.id));
                      if (selectedOverlayId === ov.id) setSelectedOverlayId(null);
                    }}
                  >
                    <X size={10} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>
              ))}

            {/* 전자 서명 · 인감 · 이미지 오버레이 레이어 (드래그 이동 & 삭제) */}
            {pageOverlays
              .filter(
                (ov) =>
                  ov.type === 'image' &&
                  Boolean(ov.uri) &&
                  (ov.pageIndex || 1) === currentPage &&
                  (!ov.layerId || !hiddenLayerIds.has(ov.layerId))
              )
              .map((ov) => {
                const canDragOrEdit =
                  activeTool === 'hand' ||
                  activeTool === 'stamp' ||
                  activeTool === 'eraser' ||
                  selectedOverlayId === ov.id;
                const w = Math.max(24, ov.width || 160);
                const h = Math.max(20, ov.height || 80);
                return (
                  <View
                    key={`ov_img_${ov.id}`}
                    pointerEvents={canDragOrEdit ? 'auto' : 'none'}
                    style={{
                      position: 'absolute',
                      left: ov.x,
                      top: ov.y,
                      width: w,
                      height: h,
                      zIndex: 36,
                      borderWidth: selectedOverlayId === ov.id ? 1.5 : 0,
                      borderStyle: 'dashed',
                      borderColor: '#2563EB',
                      borderRadius: 6,
                      ...(Platform.OS === 'web' && canDragOrEdit ? ({ cursor: 'grab' } as any) : {}),
                    }}
                    {...(Platform.OS === 'web'
                      ? ({
                          onPointerDown: (e: any) => {
                            if (!canDragOrEdit) return;
                            e.stopPropagation?.();
                            setSelectedOverlayId(ov.id);
                            const startClientX = e.clientX;
                            const startClientY = e.clientY;
                            const originX = ov.x;
                            const originY = ov.y;
                            const onMove = (ev: PointerEvent) => {
                              const d = rotateScreenDeltaToLogical(
                                ev.clientX - startClientX,
                                ev.clientY - startClientY,
                                zoomLevelRef.current || 1,
                                pageRotationsRef.current[currentPageRef.current] || 0
                              );
                              const maxX = Math.max(0, (effectivePageGeoRef.current.totalWidth || 720) - w);
                              const maxY = Math.max(0, (effectivePageGeoRef.current.totalHeight || 1018) - h);
                              const nx = Math.max(0, Math.min(maxX, Math.round(originX + d.dx)));
                              const ny = Math.max(0, Math.min(maxY, Math.round(originY + d.dy)));
                              setPageOverlays((prev) =>
                                prev.map((item) =>
                                  item.id === ov.id ? { ...item, x: nx, y: ny } : item
                                )
                              );
                            };
                            const onUp = () => {
                              window.removeEventListener('pointermove', onMove);
                              window.removeEventListener('pointerup', onUp);
                            };
                            window.addEventListener('pointermove', onMove);
                            window.addEventListener('pointerup', onUp);
                          },
                        } as any)
                      : {})}
                  >
                    <Image
                      source={{ uri: ov.uri }}
                      resizeMode="contain"
                      style={{
                        width: '100%',
                        height: '100%',
                        transform: ov.rotation ? [{ rotate: `${ov.rotation}deg` }] : undefined,
                      }}
                    />
                    {canDragOrEdit && (
                      <TouchableOpacity
                        style={styles.overlayRemoveCircle}
                        accessibilityRole="button"
                        accessibilityLabel="서명 또는 오버레이 삭제"
                        onPress={() => {
                          pushUndoSnapshot();
                          setPageOverlays((prev) => prev.filter((item) => item.id !== ov.id));
                          if (selectedOverlayId === ov.id) setSelectedOverlayId(null);
                        }}
                      >
                        <X size={10} color="#FFFFFF" />
                      </TouchableOpacity>
                    )}
                  </View>
                );
              })}

            {/* 스탬프 배지 레이어 (승인 / 초안 / 검토 완료 / 중요 / 기밀) */}
            {pdfStamps
              .filter((st) => st.pageIndex === currentPage)
              .map((st) => (
                <View
                  key={st.id}
                  pointerEvents={
                    activeTool === 'stamp' || activeTool === 'eraser' ? 'auto' : 'none'
                  }
                  style={[
                    styles.pdfStampBadge,
                    {
                      left: st.x,
                      top: st.y,
                      borderColor: st.color,
                      transform: [{ rotate: `${st.rotation ?? -8}deg` }],
                    },
                  ]}
                >
                  <View style={[styles.pdfStampInnerBorder, { borderColor: st.color }]}>
                    <Text style={[styles.pdfStampLabel, { color: st.color }]}>{st.label}</Text>
                    {st.sublabel ? (
                      <Text style={[styles.pdfStampSublabel, { color: st.color }]}>
                        {st.sublabel}
                      </Text>
                    ) : null}
                  </View>
                  {(activeTool === 'stamp' || activeTool === 'eraser') && (
                    <TouchableOpacity
                      style={styles.overlayRemoveCircle}
                      onPress={() =>
                        setPdfStamps((prev) => prev.filter((item) => item.id !== st.id))
                      }
                    >
                      <X size={10} color="#FFFFFF" />
                    </TouchableOpacity>
                  )}
                </View>
              ))}

            {/* 민감정보 먹칠/가림 박스 레이어 (Redactions) */}
            {pdfRedactions
              .filter((rd) => rd.pageIndex === currentPage)
              .map((rd) => (
                <View
                  key={rd.id}
                  pointerEvents={
                    activeTool === 'redact' || activeTool === 'eraser' ? 'auto' : 'none'
                  }
                  style={[
                    styles.pdfRedactionBox,
                    {
                      left: rd.x,
                      top: rd.y,
                      width: rd.width,
                      height: rd.height,
                    },
                  ]}
                >
                  <Text style={styles.pdfRedactionLabel}>{rd.reason || 'REDACTED'}</Text>
                  {(activeTool === 'redact' || activeTool === 'eraser') && (
                    <TouchableOpacity
                      style={styles.overlayRemoveCircle}
                      onPress={() =>
                        setPdfRedactions((prev) => prev.filter((item) => item.id !== rd.id))
                      }
                    >
                      <X size={10} color="#FFFFFF" />
                    </TouchableOpacity>
                  )}
                </View>
              ))}

            {/* 스레드 댓글 핀 레이어 (클릭 시 우측 댓글 드로어에서 해당 스레드 포커스) */}
            {pdfComments
              .filter((cm) => cm.pageIndex === currentPage)
              .map((cm) => {
                const threadNumber = pdfComments.findIndex((t) => t.id === cm.id) + 1;
                const isSelected = activeCommentThreadId === cm.id;
                return (
                  <TouchableOpacity
                    key={cm.id}
                    style={[
                      styles.pdfCommentPin,
                      { left: cm.x, top: cm.y },
                      cm.resolved && styles.pdfCommentPinResolved,
                      isSelected && styles.pdfCommentPinSelected,
                    ]}
                    onPress={() => {
                      setActiveCommentThreadId(cm.id);
                      setIsCommentsDrawerOpen(true);
                    }}
                  >
                    <MessageSquare size={12} color="#FFFFFF" />
                    <Text style={styles.pdfCommentPinText}>#{threadNumber}</Text>
                  </TouchableOpacity>
                );
              })}

            {/* 발췌 스티커 [원문 보기] 왕복 하이라이트 오버레이 (Flexcil 참조 링크 벤치마크) */}
            {sourceHighlightTarget &&
              (sourceHighlightTarget.pageId
                ? pdfPages[currentPage - 1]?.id === sourceHighlightTarget.pageId
                : sourceHighlightTarget.pageNumber === currentPage) &&
              (() => {
                const pw = pageLayout.width || 720;
                const ph = pageLayout.height || 1018;
                const box = sourceHighlightTarget.normRect
                  ? {
                      x: sourceHighlightTarget.normRect.x * pw,
                      y: sourceHighlightTarget.normRect.y * ph,
                      width: Math.max(48, sourceHighlightTarget.normRect.width * pw),
                      height: Math.max(32, sourceHighlightTarget.normRect.height * ph),
                    }
                  : sourceHighlightTarget.cropRect
                  ? {
                      x: sourceHighlightTarget.cropRect.x,
                      y: sourceHighlightTarget.cropRect.y,
                      width: Math.max(48, sourceHighlightTarget.cropRect.width),
                      height: Math.max(32, sourceHighlightTarget.cropRect.height),
                    }
                  : {
                      x: 40,
                      y: 80,
                      width: Math.max(120, pw - 80),
                      height: 110,
                    };
                return (
                  <View
                    style={{
                      position: 'absolute',
                      left: box.x,
                      top: box.y,
                      width: box.width,
                      height: box.height,
                      backgroundColor: 'rgba(245, 158, 11, 0.20)',
                      borderWidth: 2.5,
                      borderColor: '#D97706',
                      borderRadius: 10,
                      zIndex: 85,
                    }}
                    pointerEvents="box-none"
                  >
                    <View
                      style={{
                        position: 'absolute',
                        top: -28,
                        left: 0,
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 6,
                        backgroundColor: '#D97706',
                        paddingHorizontal: 10,
                        paddingVertical: 4,
                        borderRadius: 999,
                      }}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '800', color: '#FFFFFF' }}>
                        🔍 발췌 원문 위치 (P.{currentPage})
                      </Text>
                      <TouchableOpacity onPress={() => setSourceHighlightTarget(null)}>
                        <X size={12} color="#FFFFFF" />
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })()}

            {/* 올가미 선택 영역 바운딩 박스 & 플로팅 액션 바 (범위·종류 요약 / 복제 / 색상변경 / 삭제 / 닫기) */}
            {selectionBBox &&
              selectedStrokeIds.length + selectedLassoTextIds.length + selectedLassoImageIds.length > 0 && (
              <View
                style={[
                  styles.selectionBoxOverlay,
                  {
                    left: selectionBBox.minX,
                    top: selectionBBox.minY,
                    width: Math.max(40, selectionBBox.maxX - selectionBBox.minX),
                    height: Math.max(30, selectionBBox.maxY - selectionBBox.minY),
                  },
                ]}
                pointerEvents="box-none"
              >
                <View style={styles.selectionDashedBorder} pointerEvents="none" />
                <View style={[styles.selectionCornerHandle, { top: -5, left: -5 }]} />
                <View style={[styles.selectionCornerHandle, { top: -5, right: -5 }]} />
                <View style={[styles.selectionCornerHandle, { bottom: -5, left: -5 }]} />
                <View style={[styles.selectionCornerHandle, { bottom: -5, right: -5 }]} />

                {/* Floating Action Menu above selection */}
                <View style={[styles.selectionFloatingToolbar, { flexWrap: 'wrap', maxWidth: 340 }]}>
                  <Text
                    testID="lasso-selection-summary"
                    style={{ fontSize: 10.5, fontWeight: '800', color: '#93C5FD', marginRight: 4 }}
                  >
                    P.{currentPage}: 획 {selectedStrokeIds.length}개 · 텍스트 {selectedLassoTextIds.length}개 · 이미지 {selectedLassoImageIds.length}개
                  </Text>
                  <TouchableOpacity
                    style={styles.selectionActionBtn}
                    onPress={handleDuplicateSelection}
                  >
                    <Copy size={11} color="#FFFFFF" />
                    <Text style={styles.selectionActionText}>복제</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.selectionActionBtn}
                    onPress={handleRecolorSelection}
                  >
                    <Palette size={11} color="#FFFFFF" />
                    <Text style={styles.selectionActionText}>색상 변경</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.selectionActionBtn, { backgroundColor: '#DC2626' }]}
                    onPress={handleDeleteSelection}
                  >
                    <Trash2 size={11} color="#FFFFFF" />
                    <Text style={styles.selectionActionText}>삭제</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.selectionCloseBtn}
                    onPress={clearLassoSelection}
                  >
                    <X size={11} color="#CBD5E1" />
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* Flexcil / LiquidText 스타일 PDF 블록 지정 캡처 프레임 & 플로팅 액션 바 (복사 / 새 노트 / 기존 노트 / 사이드 노트 / 강조) */}
            {capturedBlockRect && capturedBlockResult && (
              <View
                style={[
                  styles.snippetOverlayBox,
                  {
                    left: capturedBlockRect.x,
                    top: capturedBlockRect.y,
                    width: Math.max(40, capturedBlockRect.width),
                    height: Math.max(30, capturedBlockRect.height),
                  },
                ]}
                pointerEvents="box-none"
              >
                <View style={styles.snippetDashedFrame} pointerEvents="none" />
                <View style={[styles.snippetCornerDot, { top: -5, left: -5 }]} pointerEvents="none" />
                <View style={[styles.snippetCornerDot, { top: -5, right: -5 }]} pointerEvents="none" />
                <View style={[styles.snippetCornerDot, { bottom: -5, left: -5 }]} pointerEvents="none" />
                <View style={[styles.snippetCornerDot, { bottom: -5, right: -5 }]} pointerEvents="none" />

                {/* 플로팅 액션 바 (상단 공간이 좁으면 블록 아래로 자동 배치) */}
                <View
                  style={[
                    styles.snippetActionBar,
                    capturedBlockRect.y < 76
                      ? { bottom: -46, top: undefined }
                      : { top: -46, bottom: undefined },
                  ]}
                >
                  <TouchableOpacity
                    style={[styles.snippetActionBtn, { backgroundColor: '#1E293B' }]}
                    onPress={handleCopyCapturedBlock}
                  >
                    <ClipboardCopy size={12} color="#FFFFFF" />
                    <Text style={styles.snippetActionBtnText}>복사</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.snippetActionBtn, { backgroundColor: '#2563EB' }]}
                    onPress={handleSendBlockToNewNote}
                  >
                    <FilePlus2 size={12} color="#FFFFFF" />
                    <Text style={styles.snippetActionBtnText}>새 노트로</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.snippetActionBtn, { backgroundColor: '#7C3AED' }]}
                    onPress={() => setIsAppendNotePickerOpen((prev) => !prev)}
                  >
                    <Plus size={12} color="#FFFFFF" />
                    <Text style={styles.snippetActionBtnText}>기존 노트에</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.snippetActionBtn, { backgroundColor: '#D97706' }]}
                    onPress={handleSendBlockToSideNote}
                  >
                    <PanelRight size={12} color="#FFFFFF" />
                    <Text style={styles.snippetActionBtnText}>발췌 노트</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.snippetActionBtn, { backgroundColor: '#0F766E' }]}
                    onPress={async () => {
                      const resolved = await resolveActiveCapturedBlockResult();
                      if (!resolved) return;
                      const curPageObj = pdfPages[currentPage - 1];
                      const ocrRes = await recognizeImageRegionKoreanEnglish({
                        imageUri: resolved.imageDataUrl,
                        captionOrHintText:
                          resolved.extractedText || curPageObj?.content || curPageObj?.title,
                        page: curPageObj,
                        pageNumber: currentPage,
                        cropRect: resolved.cropRect || capturedBlockRect,
                        pageWidth: pageLayout.width || 720,
                        pageHeight: pageLayout.height || 1018,
                        language: 'ko+en',
                      });
                      if (ocrRes.extractedText) {
                        const updated = { ...resolved, extractedText: ocrRes.extractedText };
                        capturedBlockResultRef.current = updated;
                        setCapturedBlockResult((prev) =>
                          prev ? { ...prev, extractedText: ocrRes.extractedText } : prev
                        );
                        setExportToastMessage(
                          `🔤 캡처 영역 한/영 OCR 인식 완료 (${ocrRes.wordCount}단어 추출)`
                        );
                      } else {
                        setExportToastMessage('⚠️ 캡처 영역에서 인식된 한국어·영어 텍스트가 없습니다.');
                      }
                      setTimeout(() => setExportToastMessage(null), 2400);
                    }}
                  >
                    <Sparkles size={12} color="#FFFFFF" />
                    <Text style={styles.snippetActionBtnText}>한/영 OCR</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.snippetActionBtn, { backgroundColor: '#059669' }]}
                    onPress={handleHighlightCapturedBlock}
                  >
                    <Highlighter size={12} color="#FFFFFF" />
                    <Text style={styles.snippetActionBtnText}>강조</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.snippetCloseBtn}
                    onPress={clearCapturedBlock}
                  >
                    <X size={12} color="#94A3B8" />
                  </TouchableOpacity>
                </View>

                {/* 기존 노트 선택 인라인 팝오버 */}
                {isAppendNotePickerOpen && (
                  <View
                    style={[
                      styles.appendNotePickerCard,
                      capturedBlockRect.y < 76 ? { top: capturedBlockRect.height + 52 } : { top: 8 },
                    ]}
                  >
                    <View style={styles.appendNotePickerHeader}>
                      <Text style={styles.appendNotePickerTitle}>📎 발췌 블록을 추가할 기존 노트 선택</Text>
                      <TouchableOpacity onPress={() => setIsAppendNotePickerOpen(false)}>
                        <X size={13} color="#64748B" />
                      </TouchableOpacity>
                    </View>
                    <ScrollView style={{ maxHeight: 190 }} nestedScrollEnabled>
                      {notes
                        .filter((n) => !n.isDeleted && !n.isArchived && n.id !== activeNoteId)
                        .map((targetNote) => (
                          <TouchableOpacity
                            key={targetNote.id}
                            style={styles.appendNoteItemBtn}
                            onPress={() => handleAppendBlockToExistingNote(targetNote)}
                          >
                            <FileText size={13} color="#7C3AED" />
                            <Text style={styles.appendNoteItemTitle} numberOfLines={1}>
                              {targetNote.title || '제목 없음'}
                            </Text>
                            <Text style={styles.appendNoteItemTag}>추가 →</Text>
                          </TouchableOpacity>
                        ))}
                    </ScrollView>
                  </View>
                )}
              </View>
            )}

            {/* 자유 이동·크기 조절 첨부 이미지 레이어 (Ctrl+V / 드롭 / 사진 추가, 필기와 공존) */}
            {pageImages
              .filter((img) => (img.pageIndex || 1) === currentPage)
              .map((img) => (
                <DraggableCanvasImage
                  key={img.id}
                  image={img}
                  pageWidth={effectivePageGeo.totalWidth}
                  pageHeight={effectivePageGeo.totalHeight}
                  zoomScale={zoomLevel}
                  isSelected={selectedPageImageId === img.id}
                  allowDirectSelect={activeTool === 'hand' || activeTool === 'lasso' || activeTool === 'text'}
                  onSelect={() => {
                    setSelectedPageImageId(img.id);
                    setSelectedTextBoxId(null);
                  }}
                  onDeselect={() => setSelectedPageImageId(null)}
                  onUpdate={(partial) => handleUpdatePageImage(img.id, partial)}
                  onDuplicate={() => handleDuplicatePageImage(img)}
                  onDelete={() => handleDeletePageImage(img.id)}
                />
              ))}

            {/* 자유 텍스트 상자 목록 (Goodnotes / Notewise 스타일 · 정렬 스냅 · 회전/확대 대응 · 레이어 필터) */}
            {(() => {
              const currentPageBoxes = textBoxes.filter(
                (t) =>
                  (t.pageIndex || 1) === currentPage &&
                  (!t.layerId || !hiddenLayerIds.has(t.layerId))
              );
              return currentPageBoxes.map((t) => {
                const peerBoxes = currentPageBoxes.filter((other) => other.id !== t.id);
                return (
                  <DraggableTextBox
                    key={t.id}
                    textBox={t}
                    containerWidth={effectivePageGeo.totalWidth}
                    containerHeight={effectivePageGeo.totalHeight}
                    zoomScale={zoomLevel}
                    pageRotationDeg={pageRotations[currentPage] || 0}
                    snapGuidesX={peerBoxes.map((p) => p.x)}
                    snapGuidesY={peerBoxes.map((p) => p.y)}
                    snapStrength={snapStrength}
                    isSelected={selectedTextBoxId === t.id}
                    onSelect={(id) => setSelectedTextBoxId(id)}
                    onUpdate={handleUpdateTextBox}
                    onDelete={handleDeleteTextBox}
                  />
                );
              });
            })()}

            {/* 자유 위치 조정 가능한 공간 음성 녹음 핀 (Notewise & Noteshelf 스타일) */}
            {audioNotes
              .filter((a) => (a.pageIndex || 1) === currentPage)
              .map((audio) => (
                <DraggableAudioPin
                  key={audio.id}
                  audio={audio}
                  containerWidth={effectivePageGeo.totalWidth}
                  containerHeight={effectivePageGeo.totalHeight}
                  onUpdatePosition={handleUpdateAudioPos}
                  onUpdateAudio={handleUpdateAudio}
                  onDelete={handleDeleteAudio}
                />
              ))}
          </View>

          {/* 양면 나란히 보기(Two-Up) 또는 연속 세로 스크롤(Continuous): 뒤따르는 페이지 렌더링 (여백·회전·강조·레이어 통합) */}
          {(() => {
            const followingPages: number[] = [];
            if (viewLayout === 'continuous') {
              for (let p = currentPage + 1; p <= totalPages; p++) followingPages.push(p);
            } else if (viewLayout === 'two-up' && totalPages > 1) {
              const facing = currentPage < totalPages ? currentPage + 1 : currentPage - 1;
              if (facing >= 1 && facing <= totalPages && facing !== currentPage) {
                followingPages.push(facing);
              }
            }
            return followingPages.map((pNum) => (
              <PdfCompanionPageCard
                key={`comp_next_${pNum}`}
                pageNumber={pNum}
                totalPages={totalPages}
                baseWidth={pageLayout.width || 720}
                baseHeight={pageLayout.height || 1018}
                isPdfMode={isPdfMode}
                isNightMode={isNightMode}
                paperTemplate={paperTemplate}
                pageTemplate={pageTemplates[pNum]}
                rotationDeg={pageRotations[pNum] || 0}
                pageData={pdfPages[pNum - 1]}
                docPageFallback={activeDocument?.pages[pNum - 1]}
                pageMargins={pdfPageMargins}
                strokes={strokes}
                highlights={pdfHighlights}
                textBoxes={textBoxes}
                stamps={pdfStamps}
                redactions={pdfRedactions}
                pageImages={pageImages}
                pageOverlays={pageOverlays}
                headerFooter={pdfHeaderFooter}
                hiddenLayerIds={hiddenLayerIds}
                watermark={pdfWatermark}
                sheetBaseStyle={styles.a4PageSheet}
                companionSheetStyle={styles.companionPageSheet}
                onSelectPage={(target) => commitReadingPage(target, { fromScroll: true })}
                onPageLayout={(targetPageNum, y, height) => {
                  continuousPageLayoutsRef.current[targetPageNum] = { y, height };
                }}
              />
            ));
          })()}
        </ScrollView>

        {/* 우측 스레드 댓글 검토 드로어 */}
        {isCommentsDrawerOpen && (
          <PdfCommentsDrawer
            comments={pdfComments}
            activeThreadId={activeCommentThreadId}
            currentPage={currentPage}
            onSelectThread={(thread) => {
              setActiveCommentThreadId(thread.id);
              setCurrentPage(thread.pageIndex);
            }}
            onReplyThread={(threadId, replyText) => {
              setPdfComments((prev) =>
                prev.map((t) =>
                  t.id === threadId
                    ? {
                        ...t,
                        messages: [
                          ...t.messages,
                          {
                            id: `cmsg_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
                            author: pdfMeta.author || '검토자',
                            text: replyText,
                            createdAt: Date.now(),
                          },
                        ],
                      }
                    : t
                )
              );
            }}
            onToggleResolved={(threadId) => {
              setPdfComments((prev) =>
                prev.map((t) =>
                  t.id === threadId
                    ? { ...t, resolved: !t.resolved, status: !t.resolved ? 'resolved' : 'needs_check' }
                    : t
                )
              );
            }}
            onChangeStatus={(threadId, status) => {
              setPdfComments((prev) =>
                prev.map((t) =>
                  t.id === threadId
                    ? { ...t, status, resolved: status === 'resolved' }
                    : t
                )
              );
            }}
            onDeleteThread={(threadId) => {
              setPdfComments((prev) => prev.filter((t) => t.id !== threadId));
              if (activeCommentThreadId === threadId) setActiveCommentThreadId(null);
            }}
            onStartPlaceComment={() => {
              setActiveTool('comment');
              setExportToastMessage('💬 문서 위 원하는 위치를 클릭하면 스레드 댓글 핀이 생성됩니다!');
              setTimeout(() => setExportToastMessage(null), 2200);
            }}
            onClose={() => setIsCommentsDrawerOpen(false)}
          />
        )}

        {/* 반응형 분할 사이드 노트 패널 (휴대폰: 하단 시트 / 가로 태블릿·데스크톱: 우측 나란히 보기) */}
        {isSideNoteOpen && isSideNoteMinimizedForSnip && (
          <View
            style={{
              backgroundColor: '#FFFBEB',
              borderTopWidth: 2,
              borderTopColor: '#F59E0B',
              paddingHorizontal: 14,
              paddingVertical: 10,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 12, fontWeight: '800', color: '#92400E' }}>
                ✂️ PDF에서 영역 선택 중 — 드래그하면 발췌 노트가 자동으로 다시 열립니다
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => setIsSideNoteMinimizedForSnip(false)}
              style={{
                backgroundColor: '#D97706',
                paddingHorizontal: 10,
                paddingVertical: 6,
                borderRadius: 8,
              }}
              accessibilityRole="button"
              accessibilityLabel="발췌 노트 패널 다시 열기"
            >
              <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#FFFFFF' }}>
                다시 열기
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {isSideNoteOpen && !isSideNoteMinimizedForSnip && (
          <PdfSideNoteDrawer
            docTitle={title}
            allNotes={notes}
            currentNoteId={activeNoteId}
            linkedNoteId={sideLinkedNoteId}
            sideTitle={sideNoteTitle}
            sideContent={sideNoteContent}
            snippets={sideNoteSnippets}
            layoutMode={isWideScreen ? 'side' : 'bottom'}
            paneWidth={sideNotePaneWidth}
            paneHeight={sideNoteBottomHeight}
            onChangeLinkedNoteId={handleChangeSideLinkedNote}
            onChangeTitle={setSideNoteTitle}
            onChangeContent={setSideNoteContent}
            onRemoveSnippet={(id) =>
              setSideNoteSnippets((prev) => prev.filter((item) => item.id !== id))
            }
            onJumpToPage={(pNum) => {
              const clamped = commitReadingPage(pNum);
              setExportToastMessage(`📑 발췌 출처 P.${clamped} 페이지로 이동했습니다.`);
              setTimeout(() => setExportToastMessage(null), 1600);
            }}
            onCopySnippet={async (snip) => {
              await copyBlockToClipboard(snip.imageDataUrl, snip.extractedText);
              setExportToastMessage('📋 발췌 블록이 클립보드에 복사되었습니다!');
              setTimeout(() => setExportToastMessage(null), 1800);
            }}
            onAddExternalImage={() => {
              void handlePickSideNoteImages();
            }}
            onPasteClipboardImage={() => {
              void handlePasteSideNoteClipboard();
            }}
            isSnippetToolActive={activeTool === 'snippet'}
            onStartSnippetTool={() => {
              setActiveTool('snippet');
              setSelectedStrokeIds([]);
              setSelectionBBox(null);
              if (!isWideScreen) {
                setIsSideNoteMinimizedForSnip(true);
              }
              setExportToastMessage(
                '✂️ 영역 발췌 모드: PDF에서 원하는 영역을 드래그하면 발췌 블록이 준비됩니다.'
              );
              setTimeout(() => setExportToastMessage(null), 2600);
            }}
            onAdjustPaneWidth={isWideScreen ? handleAdjustSidePaneWidth : undefined}
            onSaveToBoard={handleSaveSideNoteToBoard}
            onClose={() => {
              setIsSideNoteMinimizedForSnip(false);
              setIsSideNoteOpen(false);
            }}
          />
        )}
          </>
        )}
      </View>

      {/* 3. 하단 플로팅 프로 툴박스 (모바일에서 발췌 노트 열림 시 본문 가림 방지를 위해 컴팩트 토글 알약으로 전환) */}
      {(!isPdfMode || pdfWorkspaceTab === 'annotate') &&
        (!isWideScreen && isSideNoteOpen && !isSideNoteMinimizedForSnip ? (
          <View
            pointerEvents="box-none"
            style={{
              position: 'absolute',
              right: 12,
              bottom: sideNoteBottomHeight + 10,
              zIndex: 20,
            }}
          >
            <TouchableOpacity
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                backgroundColor: '#0F172A',
                paddingHorizontal: 12,
                paddingVertical: 8,
                borderRadius: 20,
                shadowColor: '#000',
                shadowOffset: { width: 0, height: 3 },
                shadowOpacity: 0.2,
                shadowRadius: 8,
                elevation: 6,
              }}
              onPress={() => setIsSideNoteOpen(false)}
              accessibilityRole="button"
              accessibilityLabel="발췌 노트 닫고 필기 도구 보기"
            >
              <PenTool size={14} color="#FFFFFF" />
              <Text style={{ fontSize: 12, fontWeight: '700', color: '#FFFFFF' }}>
                필기 도구
              </Text>
            </TouchableOpacity>
          </View>
        ) : (
      <>
      <View
        pointerEvents="box-none"
        style={[
          styles.floatingToolboxContainer,
          {
            right: isWideScreen && isSideNoteOpen ? sideNotePaneWidth : 0,
            paddingHorizontal: isWideScreen ? 18 : 6,
            alignItems: !isWideScreen
              ? 'center'
              : toolbarHandedness === 'left'
              ? 'flex-start'
              : 'flex-end',
          },
          isSideNoteOpen && isWideScreen && { right: sideNotePaneWidth },
          toolbarLayoutMode === 'radial' && {
            bottom: radialMenuExpanded ? (isWideScreen ? 295 : 350) : 90,
            alignItems: toolbarHandedness === 'left' ? 'flex-start' : 'flex-end',
          },
        ]}
      >
        <ToolbarLayoutComparisonPanel
          visible={isToolbarComparisonOpen}
          onClose={() => setIsToolbarComparisonOpen(false)}
          toolbarMode={toolbarLayoutMode}
          onChangeToolbarMode={handleSwitchToolbarMode}
          handedness={toolbarHandedness}
          onChangeHandedness={setToolbarHandedness}
          radialTriggerMode={radialTriggerMode}
          onChangeRadialTriggerMode={setRadialTriggerMode}
          longPressRadialEnabled={longPressRadialEnabled}
          onToggleLongPressRadial={() => setLongPressRadialEnabled((prev) => !prev)}
          metrics={toolbarMetricsState}
          viewportWidth={windowWidth}
          viewportHeight={windowHeight}
          stylusOnlyMode={isPalmRejectionEnabled}
          onToggleStylusOnly={() => setIsPalmRejectionEnabled((p) => !p)}
        />
        {/* 활성 도구별 보조 컨트롤 팝오버 (고정 막대 & 원형 메뉴 공용) */}
        {lastShapeCorrection && (
          <View
            testID="shape-autocorrect-banner"
            style={[
              styles.subShapeToolbox,
              { backgroundColor: '#EFF6FF', borderColor: '#93C5FD', marginBottom: 4 },
            ]}
          >
            <Sparkles size={13} color="#2563EB" />
            <Text style={[styles.subShapeLabel, { color: '#1E3A8A' }]}>
              '{lastShapeCorrection.label}' 보정 미리보기
              {lastShapeCorrection.angleDeg !== undefined ? ` (${lastShapeCorrection.angleDeg}°)` : ''}
              {' · '}스냅 {snapStrength === 'off' ? '꺼짐' : snapStrength === 'light' ? '약' : '강'}
            </Text>
            <TouchableOpacity
              testID="revert-shape-correction-btn"
              style={[styles.subShapeBtn, { backgroundColor: '#FFFFFF', borderColor: '#2563EB', borderWidth: 1 }]}
              onPress={handleRevertLastShapeCorrection}
              accessibilityRole="button"
              accessibilityLabel="보정된 도형을 원래 획으로 되돌리기"
            >
              <Undo2 size={12} color="#1D4ED8" />
              <Text style={[styles.subShapeBtnText, { color: '#1D4ED8', fontWeight: '800' }]}>
                원래 획으로
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setLastShapeCorrection(null)}
              accessibilityRole="button"
              accessibilityLabel="도형 보정 알림 닫기"
            >
              <X size={13} color="#64748B" />
            </TouchableOpacity>
          </View>
        )}
        {activeTool === 'shape' && (
          <View style={[styles.subShapeToolbox, { flexWrap: 'wrap' }]}>
            <Text style={styles.subShapeLabel}>도형:</Text>
            {(
              [
                { type: 'rect', label: '사각형', icon: Square },
                { type: 'circle', label: '원형', icon: CircleIcon },
                { type: 'arrow', label: '화살표', icon: ArrowRight },
                { type: 'line', label: '직선', icon: Minus },
              ] as const
            ).map((item) => {
              const IconComp = item.icon;
              const isCurrentShape = shapeType === item.type;
              return (
                <TouchableOpacity
                  key={item.type}
                  style={[styles.subShapeBtn, isCurrentShape && styles.subShapeBtnActive]}
                  onPress={() => setShapeType(item.type)}
                >
                  <IconComp size={14} color={isCurrentShape ? '#2563EB' : '#475569'} />
                  <Text
                    style={[
                      styles.subShapeBtnText,
                      isCurrentShape && styles.subShapeBtnTextActive,
                    ]}
                  >
                    {item.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
            <View style={{ width: 1, height: 14, backgroundColor: '#CBD5E1', marginHorizontal: 2 }} />
            <TouchableOpacity
              testID="shape-protractor-toggle-btn"
              style={[styles.subShapeBtn, isRulerGuideOpen && styles.subShapeBtnActive]}
              onPress={() => setIsRulerGuideOpen((v) => !v)}
              accessibilityRole="button"
              accessibilityLabel="도형 자·각도기 가이드 전환"
            >
              <Ruler size={12} color={isRulerGuideOpen ? '#2563EB' : '#475569'} />
              <Text style={[styles.subShapeBtnText, isRulerGuideOpen && styles.subShapeBtnTextActive]}>
                각도기 {rulerAngleDeg}° · 스냅 {snapStrength === 'off' ? 'OFF' : snapStrength === 'light' ? '약' : '강'}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {(activeTool === 'fountain' || activeTool === 'pen') && (
          <View style={[styles.subShapeToolbox, { maxWidth: '94%', flexWrap: 'wrap' }]}>
            {/* Goodnotes & Notewise 스타일 스마트 도형 자동 보정 (Snap to Shape) */}
            <TouchableOpacity
              style={[styles.autoSnapBtn, autoSnapShape && styles.autoSnapBtnActive]}
              onPress={() => {
                setAutoSnapShape((prev) => {
                  const next = !prev;
                  setExportToastMessage(next ? '📐 스마트 도형 자동 보정 켜짐' : '📐 도형 자동 보정 꺼짐');
                  setTimeout(() => setExportToastMessage(null), 1800);
                  return next;
                });
              }}
            >
              <Sparkles size={12} color={autoSnapShape ? '#2563EB' : '#64748B'} />
              <Text style={[styles.autoSnapText, autoSnapShape && styles.autoSnapTextActive]}>
                도형 보정 {autoSnapShape ? 'ON' : 'OFF'}
              </Text>
            </TouchableOpacity>

            {/* 사각사각 필기음 ASMR 퀵 토글 (설정과 실시간 연동) */}
            <TouchableOpacity
              style={[styles.autoSnapBtn, writingSoundEnabled && styles.writingSoundQuickBtnActive]}
              onPress={() => {
                const next = !writingSoundEnabled;
                setWritingSoundEnabled(next);
                if (next) {
                  playWritingSoundPreview();
                } else {
                  stopWritingScratch();
                }
                setExportToastMessage(
                  next ? '✏️ 사각사각 필기 효과음 켜짐 (설정 연동)' : '🔇 필기 효과음 꺼짐'
                );
                setTimeout(() => setExportToastMessage(null), 1800);
              }}
            >
              {writingSoundEnabled ? (
                <Volume2 size={12} color="#059669" />
              ) : (
                <VolumeX size={12} color="#64748B" />
              )}
              <Text
                style={[
                  styles.autoSnapText,
                  writingSoundEnabled && styles.writingSoundQuickTextActive,
                ]}
              >
                필기음 {writingSoundEnabled ? 'ON' : 'OFF'}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {(activeTool === 'text' || selectedTextBoxId !== null) && (
          <View style={styles.subShapeToolbox}>
            <Type size={13} color="#2563EB" />
            <Text style={styles.subShapeLabel}>크기:</Text>
            {[12, 16, 20, 26, 34].map((sz) => {
              const currentBox = selectedTextBoxId ? textBoxes.find((t) => t.id === selectedTextBoxId) : null;
              const isCurrentSize = currentBox ? currentBox.fontSize === sz : defaultTextFontSize === sz;
              return (
                <TouchableOpacity
                  key={sz}
                  style={[styles.subShapeBtn, isCurrentSize && styles.subShapeBtnActive]}
                  onPress={() => {
                    setDefaultTextFontSize(sz);
                    if (selectedTextBoxId) {
                      handleUpdateTextBox(selectedTextBoxId, { fontSize: sz }, { recordUndo: true });
                    }
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`텍스트 상자 크기 ${sz}px`}
                >
                  <Text style={[styles.subShapeBtnText, isCurrentSize && styles.subShapeBtnTextActive]}>
                    {sz}
                  </Text>
                </TouchableOpacity>
              );
            })}
            <View style={{ width: 1, height: 16, backgroundColor: '#E2E8F0', marginHorizontal: 4 }} />
            <Text style={styles.subShapeLabel}>글꼴:</Text>
            {TEXT_FONT_OPTIONS.slice(0, 4).map((opt) => {
              const currentBox = selectedTextBoxId ? textBoxes.find((t) => t.id === selectedTextBoxId) : null;
              const activeFont = currentBox?.fontFamily || defaultTextFontFamily;
              const isCurrentFont = activeFont === opt.id;
              return (
                <TouchableOpacity
                  key={opt.id}
                  style={[styles.subShapeBtn, isCurrentFont && styles.subShapeBtnActive]}
                  onPress={() => {
                    setDefaultTextFontFamily(opt.id);
                    if (selectedTextBoxId) {
                      handleUpdateTextBox(
                        selectedTextBoxId,
                        { fontFamily: opt.id },
                        { recordUndo: true }
                      );
                    }
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`글꼴 ${opt.label}`}
                >
                  <Text style={[styles.subShapeBtnText, isCurrentFont && styles.subShapeBtnTextActive]}>
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
            {textBoxes.some((t) => (t.pageIndex || 1) === currentPage) && (
              <>
                <View style={{ width: 1, height: 16, backgroundColor: '#E2E8F0', marginHorizontal: 4 }} />
                <TouchableOpacity
                  style={styles.subShapeBtn}
                  onPress={() => {
                    const currentBox = selectedTextBoxId
                      ? textBoxes.find((t) => t.id === selectedTextBoxId)
                      : null;
                    handleBatchApplyTextBoxStyleOnCurrentPage({
                      fontSize: currentBox?.fontSize ?? defaultTextFontSize,
                      fontFamily: currentBox?.fontFamily ?? defaultTextFontFamily,
                    });
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="현재 쪽 모든 텍스트 상자에 같은 서식 적용"
                >
                  <Text style={[styles.subShapeBtnText, { color: '#1D4ED8', fontWeight: '800' }]}>
                    현재 쪽 일괄적용
                  </Text>
                </TouchableOpacity>
              </>
            )}
            {selectedTextBoxId && (
              <TouchableOpacity
                style={[styles.subShapeBtn, { marginLeft: 4 }]}
                onPress={() => setSelectedTextBoxId(null)}
                accessibilityRole="button"
                accessibilityLabel="텍스트 상자 선택 해제"
              >
                <X size={13} color="#64748B" />
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* 지우개 옵션 / 색상 / 굵기 공용 팝오버 (고정 막대 & 원형 메뉴 공통 사용) */}
        {activePenPopover === 'eraser' && (
          <View style={styles.colorPopover} testID="pen-eraser-popover">
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6, gap: 6 }}>
              <Text style={styles.popoverSectionTitle}>
                지우기 방식 ({eraserMode === 'stroke' ? '획 전체' : '부분 지우개'} · {eraserRadius}px{eraseHighlighterOnly ? ' · 형광만' : ''})
              </Text>
              {activeTool === 'eraser' && (
                <TouchableOpacity
                  testID="popover-return-prev-pen-btn"
                  style={[styles.subShapeBtn, { backgroundColor: '#EFF6FF', borderColor: '#2563EB' }]}
                  onPress={handleExitEraserToLastPen}
                  accessibilityRole="button"
                  accessibilityLabel={`직전 펜으로 복귀 (${lastPenSummary})`}
                >
                  <Text style={[styles.subShapeBtnText, { color: '#1D4ED8', fontWeight: '800' }]}>
                    ↩ {lastPenSummary}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
            <View style={[styles.paletteRow, { flexWrap: 'wrap', marginBottom: 8 }]}>
              {(
                [
                  { mode: 'stroke', label: '획 전체' },
                  { mode: 'standard', label: '부분 지우개' },
                ] as const
              ).map((item) => {
                const selected = eraserMode === item.mode;
                return (
                  <TouchableOpacity
                    key={item.mode}
                    testID={`eraser-mode-${item.mode}`}
                    style={[styles.subShapeBtn, selected && styles.subShapeBtnActive]}
                    onPress={() => updatePenEraserPrefsAction({ eraserMode: item.mode })}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityLabel={`지우개 방식 ${item.label}`}
                  >
                    <Text style={[styles.subShapeBtnText, selected && styles.subShapeBtnTextActive]}>
                      {item.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={styles.popoverSectionTitle}>지우개 크기</Text>
            <View style={[styles.paletteRow, { flexWrap: 'wrap', marginBottom: 8 }]}>
              {ERASER_WIDTH_PRESETS.map((item) => {
                const selected = eraserRadius === item.radius;
                return (
                  <TouchableOpacity
                    key={item.radius}
                    testID={`eraser-size-${item.radius}`}
                    style={[styles.subShapeBtn, selected && styles.subShapeBtnActive]}
                    onPress={() => updatePenEraserPrefsAction({ eraserRadius: item.radius })}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityLabel={`지우개 크기 ${item.label} ${item.radius}px`}
                  >
                    <Text style={[styles.subShapeBtnText, selected && styles.subShapeBtnTextActive]}>
                      {item.label} ({item.radius})
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
              <TouchableOpacity
                testID="eraser-auto-return-btn"
                style={[styles.autoDeselectBtn, autoDeselectEraser && styles.autoDeselectBtnActive]}
                onPress={() => updatePenEraserPrefsAction({ eraserAutoDeselect: !autoDeselectEraser })}
                accessibilityRole="button"
                accessibilityState={{ checked: autoDeselectEraser }}
                accessibilityLabel="한 번 지우고 돌아오기"
              >
                <Zap size={12} color={autoDeselectEraser ? '#2563EB' : '#64748B'} />
                <Text style={[styles.autoDeselectText, autoDeselectEraser && styles.autoDeselectTextActive]}>
                  한 번 지우고 돌아오기
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                testID="eraser-highlighter-only-btn"
                style={[
                  styles.eraserHighlighterOnlyBtn,
                  eraseHighlighterOnly && styles.eraserHighlighterOnlyBtnActive,
                ]}
                onPress={handleToggleEraseHighlighterOnly}
                accessibilityRole="button"
                accessibilityState={{ checked: eraseHighlighterOnly }}
                accessibilityLabel="형광펜만 지우기"
              >
                <Highlighter size={12} color={eraseHighlighterOnly ? '#D97706' : '#64748B'} />
                <Text
                  style={[
                    styles.eraserHighlighterOnlyText,
                    eraseHighlighterOnly && styles.eraserHighlighterOnlyTextActive,
                  ]}
                >
                  형광펜만 {eraseHighlighterOnly ? 'ON' : 'OFF'}
                </Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={styles.clearPageFloatingBtn}
              onPress={() => {
                setActivePenPopover(null);
                handleClearCurrentPageStrokes();
              }}
              accessibilityRole="button"
              accessibilityLabel="현재 페이지 필기 전체 비우기"
            >
              <Trash2 size={13} color="#DC2626" />
              <Text style={styles.clearPageFloatingText}>현재 페이지 전체 비우기</Text>
            </TouchableOpacity>
          </View>
        )}

        {activeTool !== 'eraser' && activePenPopover === 'color' && (
          <View style={styles.colorPopover} testID="pen-color-popover">
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View
                  style={{
                    width: 24,
                    height: Math.max(2, Math.min(10, Math.round(strokeWidth * 0.5))),
                    borderRadius: 4,
                    backgroundColor: strokeColor,
                  }}
                />
                <Text style={{ fontSize: 11, fontWeight: '700', color: '#0F172A' }}>
                  {getToolDisplayLabel(activeInkTool)} · {strokeWidth}px
                </Text>
              </View>
              {isSlotModified && (
                <Text style={{ fontSize: 10, fontWeight: '800', color: '#B45309' }}>
                  임시 변경됨
                </Text>
              )}
            </View>
            <Text style={styles.popoverSectionTitle}>고정 색상</Text>
            <View style={[styles.paletteRow, { flexWrap: 'wrap', marginBottom: 8 }]}>
              {FIXED_PEN_COLORS.map((item) => {
                const selected = strokeColor.toLowerCase() === item.color.toLowerCase();
                return (
                  <TouchableOpacity
                    key={item.color}
                    testID={`fixed-color-${item.color.replace('#', '')}`}
                    style={[
                      styles.paletteDot,
                      { backgroundColor: item.color },
                      selected && styles.paletteDotSelected,
                    ]}
                    onPress={() => handleSelectPenColor(item.color)}
                    accessibilityRole="button"
                    accessibilityLabel={`색상 ${item.label}`}
                    accessibilityState={{ selected }}
                  >
                    {selected && <Check size={12} color="#FFFFFF" strokeWidth={3} />}
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={styles.popoverSectionTitle}>최근 사용 색상</Text>
            <View style={[styles.paletteRow, { flexWrap: 'wrap', marginBottom: 8 }]}>
              {penPrefs.recentColors.map((rc) => {
                const selected = strokeColor.toLowerCase() === rc.toLowerCase();
                return (
                  <TouchableOpacity
                    key={`recent_${rc}`}
                    testID={`recent-color-${rc.replace('#', '')}`}
                    style={[
                      styles.paletteDot,
                      { backgroundColor: rc },
                      selected && styles.paletteDotSelected,
                    ]}
                    onPress={() => handleSelectPenColor(rc)}
                    accessibilityRole="button"
                    accessibilityLabel={`최근 색상 ${getPenColorDisplayName(rc)}`}
                    accessibilityState={{ selected }}
                  >
                    {selected && <Check size={12} color="#FFFFFF" strokeWidth={3} />}
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.popoverSaveRow}>
              {penPrefs.activeSlotId ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  <TouchableOpacity
                    testID="save-working-to-slot-btn"
                    style={styles.saveSlotActionBtn}
                    onPress={() => handleSaveCurrentPenToSlot(penPrefs.activeSlotId!)}
                    accessibilityRole="button"
                    accessibilityLabel="임시 변경을 슬롯에 저장"
                  >
                    <Check size={13} color="#FFFFFF" />
                    <Text style={styles.saveSlotActionText}>
                      {isSlotModified ? '임시 변경 · 슬롯에 저장' : '현재 설정을 슬롯에 저장'}
                    </Text>
                  </TouchableOpacity>
                  {isSlotModified && (
                    <TouchableOpacity
                      style={[styles.subShapeBtn, { borderColor: '#CBD5E1', borderWidth: 1 }]}
                      onPress={() => handleSelectFavoriteSlot(penPrefs.activeSlotId!)}
                      accessibilityRole="button"
                      accessibilityLabel="원본 즐겨찾기 설정으로 되돌리기"
                    >
                      <Text style={styles.subShapeBtnText}>슬롯 원본 복원</Text>
                    </TouchableOpacity>
                  )}
                </View>
              ) : (
                <View style={{ gap: 4 }}>
                  <Text style={styles.popoverSectionTitle}>현재 설정을 슬롯에 저장:</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
                    {penPrefs.favoritePens.map((slot) => (
                      <TouchableOpacity
                        key={`save_into_${slot.id}`}
                        testID={`save-into-${slot.id}`}
                        style={styles.saveSlotActionBtn}
                        onPress={() => handleSaveCurrentPenToSlot(slot.id)}
                        accessibilityRole="button"
                        accessibilityLabel={`현재 설정을 ${slot.label} 슬롯에 저장`}
                      >
                        <Text style={styles.saveSlotActionText}>{slot.label}에 저장</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              )}
            </View>
          </View>
        )}

        {activeTool !== 'eraser' && activePenPopover === 'thickness' && (
          <View style={styles.colorPopover} testID="pen-thickness-popover">
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
              <Text style={styles.popoverSectionTitle}>
                {getToolDisplayLabel(activeInkTool)} 굵기 ({getThicknessTierLabel(activeInkTool, strokeWidth)} · {strokeWidth}px)
              </Text>
              <View
                style={{
                  width: 32,
                  height: Math.max(2, Math.min(14, Math.round(strokeWidth * 0.5))),
                  borderRadius: 6,
                  backgroundColor: strokeColor,
                  opacity: activeInkTool === 'highlighter' ? 0.55 : 1,
                }}
              />
            </View>
            <View style={[styles.paletteRow, { flexWrap: 'wrap', marginBottom: 8 }]}>
              {getThicknessPresetsForTool(activeInkTool).map((preset) => {
                const selected = strokeWidth === preset.width;
                return (
                  <TouchableOpacity
                    key={`tier_${preset.width}`}
                    testID={`thickness-preset-${preset.width}`}
                    style={[styles.subShapeBtn, selected && styles.subShapeBtnActive]}
                    onPress={() => handleSelectPenWidth(preset.width)}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityLabel={`${preset.label} ${preset.width}px`}
                  >
                    <View
                      style={{
                        width: 12,
                        height: Math.max(2, Math.min(10, Math.round(preset.width * 0.4))),
                        borderRadius: 4,
                        backgroundColor: selected ? '#2563EB' : '#475569',
                      }}
                    />
                    <Text style={[styles.subShapeBtnText, selected && styles.subShapeBtnTextActive]}>
                      {preset.label} ({preset.width}px)
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.fineAdjustRow}>
              <Text style={styles.popoverSectionTitle}>미세 조절:</Text>
              <TouchableOpacity
                testID="thickness-minus-btn"
                style={styles.subShapeBtn}
                onPress={() => handleSelectPenWidth(strokeWidth - 1)}
                accessibilityRole="button"
                accessibilityLabel="굵기 1px 줄이기"
              >
                <Minus size={13} color="#0F172A" />
              </TouchableOpacity>
              <Text style={{ fontSize: 12, fontWeight: '800', color: '#0F172A', minWidth: 42, textAlign: 'center' }}>
                {strokeWidth}px
              </Text>
              <TouchableOpacity
                testID="thickness-plus-btn"
                style={styles.subShapeBtn}
                onPress={() => handleSelectPenWidth(strokeWidth + 1)}
                accessibilityRole="button"
                accessibilityLabel="굵기 1px 늘리기"
              >
                <Plus size={13} color="#0F172A" />
              </TouchableOpacity>
            </View>
            <Text style={{ fontSize: 10, color: '#64748B', marginTop: 4, marginBottom: 8 }}>
              확대 배율과 무관하게 문서 기준 굵기로 유지됩니다.
            </Text>

            <View style={styles.popoverSaveRow}>
              {penPrefs.activeSlotId ? (
                <TouchableOpacity
                  testID="thickness-save-slot-btn"
                  style={styles.saveSlotActionBtn}
                  onPress={() => handleSaveCurrentPenToSlot(penPrefs.activeSlotId!)}
                  accessibilityRole="button"
                  accessibilityLabel="현재 설정을 슬롯에 저장"
                >
                  <Check size={13} color="#FFFFFF" />
                  <Text style={styles.saveSlotActionText}>현재 설정을 슬롯에 저장</Text>
                </TouchableOpacity>
              ) : (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
                  {penPrefs.favoritePens.map((slot) => (
                    <TouchableOpacity
                      key={`w_save_into_${slot.id}`}
                      testID={`thickness-save-into-${slot.id}`}
                      style={styles.saveSlotActionBtn}
                      onPress={() => handleSaveCurrentPenToSlot(slot.id)}
                      accessibilityRole="button"
                      accessibilityLabel={`현재 설정을 ${slot.label} 슬롯에 저장`}
                    >
                      <Text style={styles.saveSlotActionText}>{slot.label}에 저장</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </View>
          </View>
        )}

        {activeTool === 'stamp' && (
          <View style={styles.subShapeToolbox}>
            <Stamp size={13} color="#DC2626" />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <Text style={styles.subShapeLabel}>
                스탬프 (시각적 서명/인감 · 전자서명 인증 아님) · 탭한 위치(140×46px)에 배치:
              </Text>
              <View
                style={{
                  borderWidth: 1.5,
                  borderStyle: 'dashed',
                  borderColor: STAMP_PRESETS[activeStampPresetIdx]?.color || '#DC2626',
                  borderRadius: 5,
                  paddingHorizontal: 6,
                  paddingVertical: 1,
                  backgroundColor: '#FFF5F5',
                }}
              >
                <Text
                  style={{
                    fontSize: 10,
                    fontWeight: '900',
                    color: STAMP_PRESETS[activeStampPresetIdx]?.color || '#DC2626',
                  }}
                >
                  미리보기: {STAMP_PRESETS[activeStampPresetIdx]?.label}
                </Text>
              </View>
            </View>
            {STAMP_PRESETS.map((preset, idx) => {
              const isCur = activeStampPresetIdx === idx;
              return (
                <TouchableOpacity
                  key={preset.label}
                  style={[
                    styles.subShapeBtn,
                    isCur && { backgroundColor: '#FEF2F2', borderColor: preset.color, borderWidth: 1 },
                  ]}
                  onPress={() => setActiveStampPresetIdx(idx)}
                >
                  <View
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 4,
                      backgroundColor: preset.color,
                    }}
                  />
                  <Text
                    style={[
                      styles.subShapeBtnText,
                      isCur && { color: preset.color, fontWeight: '800' },
                    ]}
                  >
                    {preset.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
            {pdfStamps.some((s) => s.pageIndex === currentPage) && (
              <TouchableOpacity
                style={styles.clearPageFloatingBtn}
                onPress={() =>
                  setPdfStamps((prev) => prev.filter((s) => s.pageIndex !== currentPage))
                }
              >
                <Trash2 size={12} color="#DC2626" />
                <Text style={styles.clearPageFloatingText}>P.{currentPage} 스탬프 지우기</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {activeTool === 'whiteout' && (
          <View style={styles.subShapeToolbox}>
            <Eraser size={13} color="#0284C7" />
            <Text style={styles.subShapeLabel}>
              🩹 수정 테이프 (화면 가리기 · 원본 데이터 유지): 가릴 영역을 드래그하세요. 개인정보 영구 삭제에는 [영구 먹칠]을 사용하세요.
            </Text>
          </View>
        )}

        {activeTool === 'redact' && (
          <View style={styles.subShapeToolbox}>
            <EyeOff size={13} color="#09090B" />
            <Text style={styles.subShapeLabel}>
              ⬛ 영구 삭제용 먹칠 (Redaction): 드래그한 영역의 원본 텍스트·이미지·검색 노출이 내보내기 시 영구 제거됩니다
            </Text>
            {pdfRedactions.some((r) => r.pageIndex === currentPage) && (
              <TouchableOpacity
                style={styles.clearPageFloatingBtn}
                onPress={() =>
                  setPdfRedactions((prev) => prev.filter((r) => r.pageIndex !== currentPage))
                }
              >
                <Trash2 size={12} color="#DC2626" />
                <Text style={styles.clearPageFloatingText}>P.{currentPage} 먹칠 해제</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {activeTool === 'highlighter' && (() => {
          const curPageData = isPdfMode ? pdfPages[currentPage - 1] : null;
          const hasSelectablePageText = Boolean(
            isPdfMode && Array.isArray(curPageData?.textItems) && curPageData.textItems.length > 0
          );
          if (!isPdfMode) {
            return (
              <View style={styles.subShapeToolbox}>
                <Highlighter size={13} color="#D97706" />
                <Text style={styles.subShapeLabel}>
                  ✏️ 자유 형광펜: 필기 위에 반투명 강조를 그립니다
                </Text>
              </View>
            );
          }
          return (
            <View style={[styles.subShapeToolbox, { flexWrap: 'wrap', gap: 6 }]} testID="pdf-highlighter-mode-bar">
              <Highlighter size={13} color="#D97706" />
              <TouchableOpacity
                testID="pdf-hl-mode-freehand"
                style={[
                  styles.subShapeBtn,
                  highlighterPdfMode === 'freehand' && {
                    backgroundColor: '#FEF3C7',
                    borderColor: '#D97706',
                    borderWidth: 1,
                  },
                ]}
                onPress={() => setHighlighterPdfMode('freehand')}
                accessibilityRole="button"
                accessibilityState={{ selected: highlighterPdfMode === 'freehand' }}
                accessibilityLabel="자유롭게 긋기 형광펜 모드"
              >
                <Text
                  style={[
                    styles.subShapeBtnText,
                    { color: highlighterPdfMode === 'freehand' ? '#92400E' : '#475569' },
                  ]}
                >
                  ✏️ 자유롭게 긋기
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                testID="pdf-hl-mode-text-line"
                disabled={!hasSelectablePageText}
                style={[
                  styles.subShapeBtn,
                  highlighterPdfMode === 'text_line' && hasSelectablePageText && {
                    backgroundColor: '#FEF3C7',
                    borderColor: '#D97706',
                    borderWidth: 1,
                  },
                  !hasSelectablePageText && { opacity: 0.45 },
                ]}
                onPress={() => setHighlighterPdfMode('text_line')}
                accessibilityRole="button"
                accessibilityState={{
                  selected: highlighterPdfMode === 'text_line' && hasSelectablePageText,
                  disabled: !hasSelectablePageText,
                }}
                accessibilityLabel="텍스트 줄에 맞추기 형광펜 모드"
              >
                <Text
                  style={[
                    styles.subShapeBtnText,
                    {
                      color:
                        highlighterPdfMode === 'text_line' && hasSelectablePageText
                          ? '#92400E'
                          : '#475569',
                    },
                  ]}
                >
                  📏 텍스트 줄에 맞추기
                </Text>
              </TouchableOpacity>

              {!hasSelectablePageText ? (
                <>
                  <Text style={styles.subShapeLabel}>
                    텍스트 선택 불가 페이지(스캔·모바일) — [자유롭게 긋기]를 사용하세요
                  </Text>
                  <TouchableOpacity
                    style={styles.subShapeBtn}
                    onPress={() => setIsOcrModalOpen(true)}
                    accessibilityRole="button"
                    accessibilityLabel="OCR로 텍스트 인식하기"
                  >
                    <Text style={[styles.subShapeBtnText, { color: '#2563EB' }]}>
                      OCR 인식
                    </Text>
                  </TouchableOpacity>
                </>
              ) : (
                <Text style={styles.subShapeLabel}>
                  {highlighterPdfMode === 'text_line'
                    ? '드래그하면 본문 글자 줄에 맞춰 바로 형광 강조됩니다'
                    : '펜처럼 자유롭게 긋기 (줄에 맞추려면 [텍스트 줄에 맞추기] 선택)'}
                </Text>
              )}
            </View>
          );
        })()}

        {/* 활성 도구 안내 뱃지 (레이저 포인터 / 직사각형 선택 / 댓글 핀 모드) */}
        {activeTool === 'comment' && (
          <View style={styles.toolGuideBadgeBlue}>
            <MessageSquare size={13} color="#2563EB" />
            <Text style={styles.toolGuideBadgeBlueText}>
              💬 스레드 댓글 핀 모드: 문서 위 원하는 위치를 클릭하면 댓글 핀이 찍히고 우측 스레드 창이 열립니다
            </Text>
          </View>
        )}
        {activeTool === 'laser' && (
          <View style={styles.toolGuideBadgeRed}>
            <Presentation size={13} color="#EF4444" />
            <Text style={styles.toolGuideBadgeRedText}>
              🎯 레이저 포인터 (발표용 · 저장되지 않음): 발표 중 일시 강조용이며 PDF·노트에 저장되지 않습니다 (0.5초 후 소멸)
            </Text>
          </View>
        )}
        {activeTool === 'lasso' && (
          <View style={styles.toolGuideBadgeBlue}>
            <BoxSelect size={13} color="#2563EB" />
            <Text style={styles.toolGuideBadgeBlueText}>
              📦 직사각형 선택 도구: 드래그하여 사각 영역 안의 필기를 묶어서 선택/이동
            </Text>
          </View>
        )}
        {activeTool === 'snippet' && (
          <View style={styles.toolGuideBadgeAmber}>
            <Crop size={13} color="#D97706" />
            <Text style={styles.toolGuideBadgeAmberText}>
              ✂️ 영역 발췌: PDF에서 원하는 영역을 드래그한 뒤 [발췌 노트] 또는 [새 노트로]를 눌러 추가하세요
            </Text>
          </View>
        )}
        {isSpacePanning && activeTool !== 'hand' && (
          <View style={styles.toolGuideBadgeBlue}>
            <Hand size={13} color="#059669" />
            <Text style={[styles.toolGuideBadgeBlueText, { color: '#047857' }]}>
              ✋ Space 임시 손바닥 모드: 드래그하여 화면을 부드럽게 스크롤하세요 (키를 떼면 이전 펜 복귀)
            </Text>
          </View>
        )}

        {/* 확장 보조 도구 트레이 (도형 · 텍스트 · 선택 · 스탬프 · 먹칠 · 댓글 · 레이저 · 다시 실행) */}
        {isMoreToolsOpen && (
          <View style={styles.subShapeToolbox}>
            <TouchableOpacity
              style={[styles.subShapeBtn, redoStack.length === 0 && { opacity: 0.4 }]}
              disabled={redoStack.length === 0}
              onPress={handleRedo}
              accessibilityRole="button"
              accessibilityLabel="다시 실행"
            >
              <Redo2 size={14} color="#475569" />
              <Text style={styles.subShapeBtnText}>다시실행</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.subShapeBtn, activeTool === 'shape' && styles.subShapeBtnActive]}
              onPress={() => {
                setActiveTool('shape');
                setIsMoreToolsOpen(false);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: activeTool === 'shape' }}
              accessibilityLabel="도형 그리기 도구"
            >
              <Square size={14} color={activeTool === 'shape' ? '#2563EB' : '#475569'} />
              <Text style={[styles.subShapeBtnText, activeTool === 'shape' && styles.subShapeBtnTextActive]}>
                도형
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.subShapeBtn, activeTool === 'text' && styles.subShapeBtnActive]}
              onPress={() => {
                setActiveTool('text');
                setIsMoreToolsOpen(false);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: activeTool === 'text' }}
              accessibilityLabel="텍스트 상자 도구"
            >
              <Type size={14} color={activeTool === 'text' ? '#2563EB' : '#475569'} />
              <Text style={[styles.subShapeBtnText, activeTool === 'text' && styles.subShapeBtnTextActive]}>
                텍스트
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.subShapeBtn, activeTool === 'lasso' && styles.subShapeBtnActive]}
              onPress={() => {
                setActiveTool('lasso');
                setSelectedStrokeIds([]);
                setSelectionBBox(null);
                clearCapturedBlock();
                setIsMoreToolsOpen(false);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: activeTool === 'lasso' }}
              accessibilityLabel="직사각형 필기 선택 도구"
            >
              <BoxSelect size={14} color={activeTool === 'lasso' ? '#2563EB' : '#475569'} />
              <Text style={[styles.subShapeBtnText, activeTool === 'lasso' && styles.subShapeBtnTextActive]}>
                선택
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.subShapeBtn, activeTool === 'stamp' && styles.subShapeBtnActive]}
              onPress={() => {
                setActiveTool('stamp');
                setSelectedStrokeIds([]);
                setSelectionBBox(null);
                setIsMoreToolsOpen(false);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: activeTool === 'stamp' }}
              accessibilityLabel="스탬프 도구"
            >
              <Stamp size={14} color={activeTool === 'stamp' ? '#DC2626' : '#475569'} />
              <Text style={[styles.subShapeBtnText, activeTool === 'stamp' && { color: '#DC2626' }]}>
                스탬프
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.subShapeBtn, activeTool === 'whiteout' && styles.subShapeBtnActive]}
              onPress={() => {
                setActiveTool('whiteout');
                setSelectedStrokeIds([]);
                setSelectionBBox(null);
                setIsMoreToolsOpen(false);
                setExportToastMessage('🩹 수정 테이프: 덮고 싶은 영역을 드래그하세요.');
                setTimeout(() => setExportToastMessage(null), 2000);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: activeTool === 'whiteout' }}
              accessibilityLabel="수정 테이프 도구"
            >
              <Eraser size={14} color={activeTool === 'whiteout' ? '#0284C7' : '#475569'} />
              <Text
                style={[
                  styles.subShapeBtnText,
                  activeTool === 'whiteout' && { color: '#0284C7' },
                ]}
              >
                수정테이프 (화면 가림)
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.subShapeBtn}
              onPress={() => {
                setIsMoreToolsOpen(false);
                setIsSignatureModalOpen(true);
              }}
              accessibilityRole="button"
              accessibilityLabel="시각적 서명 및 인감 도장 추가"
            >
              <PenTool size={14} color="#7C3AED" />
              <Text style={[styles.subShapeBtnText, { color: '#7C3AED' }]}>서명·인감</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.subShapeBtn, activeTool === 'redact' && styles.subShapeBtnActive]}
              onPress={() => {
                setActiveTool('redact');
                setSelectedStrokeIds([]);
                setSelectionBBox(null);
                setIsMoreToolsOpen(false);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: activeTool === 'redact' }}
              accessibilityLabel="민감정보 영구 먹칠 도구"
            >
              <EyeOff size={14} color={activeTool === 'redact' ? '#0F172A' : '#475569'} />
              <Text style={[styles.subShapeBtnText, activeTool === 'redact' && styles.subShapeBtnTextActive]}>
                영구 먹칠 (삭제)
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.subShapeBtn, activeTool === 'comment' && styles.subShapeBtnActive]}
              onPress={() => {
                setActiveTool('comment');
                setIsCommentsDrawerOpen(true);
                setIsMoreToolsOpen(false);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: activeTool === 'comment' }}
              accessibilityLabel="댓글 핀 추가 도구"
            >
              <MessageSquare size={14} color={activeTool === 'comment' ? '#2563EB' : '#475569'} />
              <Text style={[styles.subShapeBtnText, activeTool === 'comment' && styles.subShapeBtnTextActive]}>
                댓글핀
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.subShapeBtn, activeTool === 'laser' && styles.subShapeBtnActive]}
              onPress={() => {
                setActiveTool('laser');
                setSelectedStrokeIds([]);
                setSelectionBBox(null);
                clearCapturedBlock();
                setIsMoreToolsOpen(false);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: activeTool === 'laser' }}
              accessibilityLabel="프레젠테이션 레이저 포인터"
            >
              <Presentation size={14} color={activeTool === 'laser' ? '#EF4444' : '#475569'} />
              <Text style={[styles.subShapeBtnText, activeTool === 'laser' && { color: '#EF4444' }]}>
                레이저
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {toolbarLayoutMode === 'fixed' && (
          <>
        {/* 보조 도구 & 페이지 트레이 (탐색·일반 펜·선택·도형·발췌/사진·원형·다음쪽·더보기) */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          testID="secondary-tools-bar"
          style={[
            styles.secondaryTrayScroll,
            {
              maxWidth: Math.max(
                280,
                windowWidth - (isWideScreen && isSideNoteOpen ? sideNotePaneWidth : 0) - 16
              ),
            },
          ]}
          contentContainerStyle={styles.secondaryTrayContent}
        >
          <TouchableOpacity
            testID="sec-hand-btn"
            style={[styles.secondaryChipBtn, activeTool === 'hand' && styles.secondaryChipActiveGreen]}
            onPress={() => handleSelectGeneralTool('hand')}
            accessibilityRole="button"
            accessibilityState={{ selected: activeTool === 'hand' }}
            accessibilityLabel="손바닥 탐색"
          >
            <Hand size={13} color={activeTool === 'hand' ? '#FFFFFF' : '#334155'} />
            <Text style={[styles.secondaryChipText, activeTool === 'hand' && { color: '#FFFFFF' }]}>
              탐색
            </Text>
          </TouchableOpacity>

          {(
            [
              { tool: 'fountain', label: '만년필' },
              { tool: 'pen', label: '일반펜' },
              { tool: 'highlighter', label: '형광' },
            ] as const
          ).map(({ tool, label }) => {
            const selected = activeTool === tool && penPrefs.activeSlotId === null;
            return (
              <TouchableOpacity
                key={`general_${tool}`}
                testID={`general-tool-${tool}`}
                style={[styles.secondaryChipBtn, selected && styles.secondaryChipActiveBlue]}
                onPress={() => handleSelectGeneralTool(tool)}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`${label} 일반 도구 (즐겨찾기 슬롯과 분리)`}
              >
                <Text style={[styles.secondaryChipText, selected && { color: '#FFFFFF' }]}>
                  {label}
                </Text>
              </TouchableOpacity>
            );
          })}

          {activeTool === 'eraser' && (
            <TouchableOpacity
              testID="eraser-options-trigger"
              style={[
                styles.secondaryChipBtn,
                activePenPopover === 'eraser' && styles.secondaryChipActiveRed,
              ]}
              onPress={() =>
                setActivePenPopover((prev) => (prev === 'eraser' ? null : 'eraser'))
              }
              accessibilityRole="button"
              accessibilityState={{ expanded: activePenPopover === 'eraser' }}
              accessibilityLabel="지우개 옵션 열기"
            >
              <Sliders size={12} color={activePenPopover === 'eraser' ? '#FFFFFF' : '#DC2626'} />
              <Text
                style={[
                  styles.secondaryChipText,
                  { color: activePenPopover === 'eraser' ? '#FFFFFF' : '#DC2626' },
                ]}
              >
                지우개 ({eraserMode === 'stroke' ? '획 전체' : '부분 지우개'} · {eraserRadius}px{eraseHighlighterOnly ? ' · 형광만' : ''})
              </Text>
            </TouchableOpacity>
          )}

          {isPdfMode ? (
            <TouchableOpacity
              testID="sec-snippet-btn"
              style={[
                styles.secondaryChipBtn,
                activeTool === 'snippet' && styles.secondaryChipActiveAmber,
              ]}
              onPress={() => {
                handleSelectGeneralTool('snippet');
                setSelectedStrokeIds([]);
                setSelectionBBox(null);
                setExportToastMessage(
                  '✂️ 영역 발췌 모드: PDF에서 원하는 영역을 드래그해 복사하거나 발췌 노트로 가져오세요.'
                );
                setTimeout(() => setExportToastMessage(null), 2600);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: activeTool === 'snippet' }}
              accessibilityLabel="영역 발췌"
            >
              <Crop size={13} color={activeTool === 'snippet' ? '#FFFFFF' : '#B45309'} />
              <Text
                style={[
                  styles.secondaryChipText,
                  { color: activeTool === 'snippet' ? '#FFFFFF' : '#B45309' },
                ]}
              >
                발췌
              </Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              testID="sec-add-photo-btn"
              style={[styles.secondaryChipBtn, { backgroundColor: '#EFF6FF' }]}
              onPress={() => {
                void handlePickPageImages();
              }}
              accessibilityRole="button"
              accessibilityLabel="손글씨 페이지에 사진 추가"
            >
              <ImageIcon size={13} color="#1D4ED8" />
              <Text style={[styles.secondaryChipText, { color: '#1D4ED8' }]}>사진</Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            testID="sec-more-tools-btn"
            style={[
              styles.secondaryChipBtn,
              (isMoreToolsOpen ||
                ['shape', 'text', 'lasso', 'stamp', 'redact', 'whiteout', 'comment', 'laser'].includes(
                  activeTool
                )) &&
                styles.secondaryChipActiveIndigo,
            ]}
            onPress={() => setIsMoreToolsOpen((prev) => !prev)}
            accessibilityRole="button"
            accessibilityState={{ expanded: isMoreToolsOpen }}
            accessibilityLabel="도형, 텍스트, 선택, 스탬프 등 추가 도구 열기"
          >
            <MoreHorizontal size={13} color="#3730A3" />
            <Text style={[styles.secondaryChipText, { color: '#3730A3' }]}>더보기</Text>
          </TouchableOpacity>

          <TouchableOpacity
            testID="fixed-recent-swap-btn"
            style={styles.secondaryChipBtn}
            onPress={handleSwapRecentTwoTools}
            accessibilityRole="button"
            accessibilityLabel="최근 두 도구 전환"
          >
            <RefreshCw size={12} color="#2563EB" />
            <Text style={[styles.secondaryChipText, { color: '#1D4ED8' }]}>
              {getToolDisplayLabel(recentTwoTools[1] !== activeTool ? recentTwoTools[1] : recentTwoTools[0])}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            testID="fixed-next-page-btn"
            disabled={currentPage >= totalPages}
            style={[styles.secondaryChipBtn, currentPage >= totalPages && { opacity: 0.4 }]}
            onPress={() => commitReadingPage((p) => Math.min(totalPages, p + 1))}
            accessibilityRole="button"
            accessibilityLabel="도구 막대에서 다음 쪽으로 이동"
          >
            <Text style={styles.secondaryChipText}>다음쪽</Text>
            <ChevronRight size={12} color="#334155" />
          </TouchableOpacity>

          <TouchableOpacity
            testID="fixed-lock-btn"
            style={[
              styles.secondaryChipBtn,
              isWritingToolLocked && { backgroundColor: '#FEF3C7', borderColor: '#F59E0B' },
            ]}
            onPress={handleToggleWritingToolLock}
            accessibilityRole="button"
            accessibilityState={{ checked: isWritingToolLocked }}
            accessibilityLabel={isWritingToolLocked ? '도구 잠금 해제' : '도구 잠금'}
          >
            {isWritingToolLocked ? (
              <Lock size={12} color="#B45309" />
            ) : (
              <Unlock size={12} color="#64748B" />
            )}
          </TouchableOpacity>

          <TouchableOpacity
            testID="toolbar-comparison-toggle"
            style={[
              styles.secondaryChipBtn,
              isToolbarComparisonOpen && { backgroundColor: '#E0E7FF', borderColor: '#6366F1' },
            ]}
            onPress={() => setIsToolbarComparisonOpen((prev) => !prev)}
            accessibilityRole="button"
            accessibilityState={{ expanded: isToolbarComparisonOpen }}
            accessibilityLabel="도구 배치 및 비교 설정"
          >
            <Sliders size={12} color="#4F46E5" />
            <Text style={[styles.secondaryChipText, { color: '#4338CA' }]}>배치</Text>
          </TouchableOpacity>
        </ScrollView>

        {/* 다음 획 미리보기 / 지우개 상태 (형광펜만 표시·해제, 직전 펜 복귀) + 390px 원형 메뉴 고정 진입점 */}
        <View
          testID="toolbar-next-stroke-bar"
          style={{
            width: !isWideScreen ? Math.min(windowWidth - 10, 540) : undefined,
            maxWidth: 540,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 6,
            paddingHorizontal: 8,
            paddingVertical: 4,
            marginBottom: 4,
            borderRadius: 14,
            backgroundColor: activeTool === 'eraser' ? '#FEF2F2' : '#F8FAFC',
            borderWidth: 1,
            borderColor: activeTool === 'eraser' ? '#FECACA' : '#E2E8F0',
          }}
        >
          <View
            style={{
              flex: 1,
              flexDirection: 'row',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 5,
            }}
          >
            {activeTool === 'eraser' ? (
              <>
                <View
                  testID="next-stroke-indicator"
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                >
                  <Eraser size={12} color="#DC2626" />
                  <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#B91C1C' }}>
                    지우개 · {eraserMode === 'stroke' ? '획 전체' : '부분 지우개'} {eraserRadius}px
                  </Text>
                </View>

                <TouchableOpacity
                  testID="status-highlighter-only-toggle"
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 3,
                    paddingHorizontal: 7,
                    paddingVertical: 2,
                    borderRadius: 10,
                    backgroundColor: eraseHighlighterOnly ? '#FEF3C7' : '#FFFFFF',
                    borderWidth: 1,
                    borderColor: eraseHighlighterOnly ? '#D97706' : '#CBD5E1',
                  }}
                  onPress={handleToggleEraseHighlighterOnly}
                  accessibilityRole="button"
                  accessibilityState={{ checked: eraseHighlighterOnly }}
                  accessibilityLabel={eraseHighlighterOnly ? '형광펜만 지우기 해제' : '형광펜만 지우기 켜기'}
                >
                  <Highlighter size={10} color={eraseHighlighterOnly ? '#B45309' : '#64748B'} />
                  <Text
                    style={{
                      fontSize: 10,
                      fontWeight: '800',
                      color: eraseHighlighterOnly ? '#92400E' : '#475569',
                    }}
                  >
                    {eraseHighlighterOnly ? '형광만 ON ✕' : '전체 필기'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  testID="eraser-return-prev-pen-btn"
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 3,
                    paddingHorizontal: 7,
                    paddingVertical: 2,
                    borderRadius: 10,
                    backgroundColor: '#2563EB',
                  }}
                  onPress={handleExitEraserToLastPen}
                  accessibilityRole="button"
                  accessibilityLabel={`직전 펜으로 복귀 (${lastPenSummary})`}
                >
                  <Text style={{ fontSize: 10, fontWeight: '800', color: '#FFFFFF' }}>
                    ↩ {lastPenSummary}
                  </Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                <View
                  testID="next-stroke-indicator"
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}
                >
                  {activeTool === 'fountain' || activeTool === 'pen' || activeTool === 'highlighter' ? (
                    <>
                      <View
                        style={{
                          width: 14,
                          height: Math.max(3, Math.min(8, Math.round(strokeWidth * 0.42))),
                          borderRadius: 4,
                          backgroundColor: strokeColor,
                          opacity: activeInkTool === 'highlighter' ? 0.65 : 1,
                        }}
                      />
                      <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#0F172A' }}>
                        다음 획: {getToolDisplayLabel(activeInkTool)} ·{' '}
                        {getPenColorDisplayName(strokeColor).split(' (')[0]} {strokeWidth}px
                        {isPdfMode && activeInkTool === 'highlighter' && highlighterPdfMode === 'text_line'
                          ? ' · 줄맞춤'
                          : ''}
                      </Text>
                    </>
                  ) : (
                    <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#0F172A' }}>
                      현재 도구: {getToolDisplayLabel(activeTool)}
                    </Text>
                  )}
                </View>

                {eraseHighlighterOnly && (
                  <TouchableOpacity
                    testID="clear-highlighter-only-pill-btn"
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 3,
                      paddingHorizontal: 7,
                      paddingVertical: 2,
                      borderRadius: 10,
                      backgroundColor: '#FEF3C7',
                      borderWidth: 1,
                      borderColor: '#D97706',
                    }}
                    onPress={() => {
                      updatePenEraserPrefsAction({ eraseHighlighterOnly: false });
                      setExportToastMessage('🧹 지우개 설정: 전체 필기 지우기로 해제했습니다.');
                      setTimeout(() => setExportToastMessage(null), 1600);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="유지 중인 형광펜만 지우기 해제"
                  >
                    <Highlighter size={10} color="#B45309" />
                    <Text style={{ fontSize: 10, fontWeight: '800', color: '#92400E' }}>
                      형광만 지움 유지 ✕
                    </Text>
                  </TouchableOpacity>
                )}
              </>
            )}
          </View>

          <TouchableOpacity
            testID="fixed-to-radial-btn"
            style={[styles.secondaryChipBtn, { flexShrink: 0, paddingHorizontal: 8, paddingVertical: 4 }]}
            onPress={() => handleSwitchToolbarMode('radial')}
            accessibilityRole="button"
            accessibilityLabel="원형 빠른 도구 모드로 전환"
          >
            <Compass size={12} color="#0F172A" />
            <Text style={styles.secondaryChipText}>원형</Text>
          </TouchableOpacity>
        </View>

        {/* 임시 작업 펜 vs 활성 슬롯 구분 배지 + 빠른 슬롯 저장 (고정 막대 상단) */}
        {toolbarLayoutMode === 'fixed' &&
          activeTool !== 'eraser' &&
          (isSlotModified || penPrefs.activeSlotId === null) && (
            <View
              testID="working-pen-status-pill"
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                backgroundColor: '#FFFBEB',
                borderWidth: 1,
                borderColor: '#FCD34D',
                borderRadius: 14,
                paddingHorizontal: 10,
                paddingVertical: 4,
                marginBottom: 4,
              }}
            >
              <View
                style={{
                  width: 18,
                  height: Math.max(2, Math.min(8, Math.round(strokeWidth * 0.45))),
                  borderRadius: 4,
                  backgroundColor: strokeColor,
                }}
              />
              <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#92400E' }}>
                {isSlotModified
                  ? `임시 변경 (${getToolDisplayLabel(activeInkTool)} ${strokeWidth}px)`
                  : `임시 작업 펜 (${getToolDisplayLabel(activeInkTool)} ${strokeWidth}px)`}
              </Text>
              <TouchableOpacity
                style={{
                  backgroundColor: '#2563EB',
                  borderRadius: 10,
                  paddingHorizontal: 8,
                  paddingVertical: 2,
                }}
                onPress={() => {
                  if (penPrefs.activeSlotId) {
                    handleSaveCurrentPenToSlot(penPrefs.activeSlotId);
                  } else {
                    setActivePenPopover('color');
                  }
                }}
                accessibilityRole="button"
                accessibilityLabel="임시 변경 · 슬롯에 저장"
              >
                <Text style={{ fontSize: 10, fontWeight: '800', color: '#FFFFFF' }}>
                  임시 변경 · 슬롯에 저장
                </Text>
              </TouchableOpacity>
            </View>
          )}

        {/* 기본 고정 펜 막대: [본문 펜] [강조 펜] [형광펜] [색상] [굵기] [지우개] [실행 취소] */}
        <View
          testID="fixed-toolbar-pill"
          onLayout={(e) => {
            const { width, height } = e.nativeEvent.layout;
            if (width > 0 && height > 0) {
              setToolbarMetricsState((prev) =>
                updateToolbarOcclusion(prev, {
                  mode: 'fixed',
                  toolbarWidth: width,
                  toolbarHeight: height,
                  viewportWidth: windowWidth,
                  viewportHeight: windowHeight,
                })
              );
            }
          }}
          style={[
            styles.floatingToolboxPill,
            !isWideScreen
              ? {
                  width: Math.min(windowWidth - 10, 540),
                  paddingHorizontal: windowWidth <= 375 ? 3 : 5,
                  paddingVertical: 5,
                  gap: windowWidth <= 375 ? 2 : 3,
                  justifyContent: 'space-between',
                }
              : {
                  maxWidth: Math.max(
                    320,
                    windowWidth - (isWideScreen && isSideNoteOpen ? sideNotePaneWidth : 0) - 24
                  ),
                },
          ]}
        >
          {/* 1~3. 즐겨찾기 3슬롯: [본문 펜] [강조 펜] [형광펜] */}
          {penPrefs.favoritePens.map((slot, idx) => {
            const isSlotSelected =
              penPrefs.activeSlotId === slot.id && !penPrefs.isEraserActive && activeTool === slot.tool;
            const shortLabel = idx === 0 ? '본문' : idx === 1 ? '강조' : '형광';
            return (
              <TouchableOpacity
                key={slot.id}
                testID={`fav-slot-${idx}`}
                style={[
                  !isWideScreen
                    ? [styles.narrowPrimaryBtn, windowWidth <= 375 && { minWidth: 40 }]
                    : styles.penPresetPill,
                  isSlotSelected &&
                    (!isWideScreen ? styles.narrowPrimaryBtnActive : styles.penPresetPillActive),
                ]}
                onPress={() => handleSelectFavoriteSlot(slot.id)}
                onLongPress={() => setEditingPresetIndex(idx)}
                accessibilityRole="button"
                accessibilityState={{ selected: isSlotSelected }}
                accessibilityLabel={`${slot.label} 즐겨찾기 (${getToolDisplayLabel(toWorkspaceInkTool(slot.tool))} ${slot.width}px)`}
              >
                <View style={styles.slotTopRow}>
                  <View
                    style={{
                      width: 14,
                      height: Math.max(2, Math.min(8, Math.round(slot.width * 0.42))),
                      borderRadius: 4,
                      backgroundColor: slot.color,
                    }}
                  />
                  {slot.tool === 'highlighter' ? (
                    <Highlighter size={11} color={isSlotSelected ? '#2563EB' : '#64748B'} />
                  ) : (
                    <PenTool size={11} color={isSlotSelected ? '#2563EB' : '#64748B'} />
                  )}
                </View>
                <Text
                  style={[
                    styles.narrowPrimaryText,
                    isSlotSelected && styles.penPresetWidthTextActive,
                  ]}
                  numberOfLines={1}
                >
                  {isWideScreen ? slot.label : shortLabel}
                  {isSlotSelected && isSlotModified ? '*' : ''}
                </Text>
                <Text style={styles.narrowPxText}>{slot.width}px</Text>
              </TouchableOpacity>
            );
          })}

          {/* 4. [색상] 또는 지우개 중 [범위] (데스크톱에서는 인라인 펼침) */}
          {activeTool === 'eraser' ? (
            <>
              <TouchableOpacity
                testID="primary-eraser-scope-btn"
                style={[
                  !isWideScreen
                    ? [styles.narrowPrimaryBtn, windowWidth <= 375 && { minWidth: 40 }]
                    : styles.penPresetPill,
                  eraseHighlighterOnly && { borderColor: '#D97706', backgroundColor: '#FFFBEB' },
                  activePenPopover === 'eraser' &&
                    (!isWideScreen ? styles.narrowPrimaryBtnActive : styles.penPresetPillActive),
                ]}
                onPress={() =>
                  setActivePenPopover((prev) => (prev === 'eraser' ? null : 'eraser'))
                }
                accessibilityRole="button"
                accessibilityState={{ expanded: activePenPopover === 'eraser' }}
                accessibilityLabel={`지우개 범위 (${eraserMode === 'stroke' ? '획 전체' : '부분 지우개'}${eraseHighlighterOnly ? ', 형광펜만' : ''})`}
              >
                <Text
                  style={[
                    styles.narrowPrimaryText,
                    { color: eraseHighlighterOnly ? '#B45309' : '#DC2626' },
                  ]}
                  numberOfLines={1}
                >
                  범위
                </Text>
                <Text
                  style={[
                    styles.narrowPxText,
                    eraseHighlighterOnly && { color: '#B45309' },
                  ]}
                  numberOfLines={1}
                >
                  {eraseHighlighterOnly ? '형광만' : eraserMode === 'stroke' ? '획전체' : '부분'}
                </Text>
              </TouchableOpacity>

              {isWideScreen && (
                <View style={styles.quickColorSlotGroup} testID="wide-inline-eraser-scope">
                  <TouchableOpacity
                    style={[
                      styles.secondaryChipBtn,
                      eraserMode === 'stroke' && styles.secondaryChipActiveRed,
                    ]}
                    onPress={() => updatePenEraserPrefsAction({ eraserMode: 'stroke' })}
                    accessibilityRole="button"
                    accessibilityState={{ selected: eraserMode === 'stroke' }}
                    accessibilityLabel="획 전체 지우개"
                  >
                    <Text
                      style={[
                        styles.secondaryChipText,
                        eraserMode === 'stroke' && { color: '#FFFFFF' },
                      ]}
                    >
                      획전체
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.secondaryChipBtn,
                      eraserMode === 'standard' && styles.secondaryChipActiveRed,
                    ]}
                    onPress={() => updatePenEraserPrefsAction({ eraserMode: 'standard' })}
                    accessibilityRole="button"
                    accessibilityState={{ selected: eraserMode === 'standard' }}
                    accessibilityLabel="부분 지우개"
                  >
                    <Text
                      style={[
                        styles.secondaryChipText,
                        eraserMode === 'standard' && { color: '#FFFFFF' },
                      ]}
                    >
                      부분
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.secondaryChipBtn,
                      eraseHighlighterOnly && styles.secondaryChipActiveAmber,
                    ]}
                    onPress={handleToggleEraseHighlighterOnly}
                    accessibilityRole="button"
                    accessibilityState={{ checked: eraseHighlighterOnly }}
                    accessibilityLabel="형광펜만 지우기"
                  >
                    <Text
                      style={[
                        styles.secondaryChipText,
                        eraseHighlighterOnly && { color: '#FFFFFF' },
                      ]}
                    >
                      형광만
                    </Text>
                  </TouchableOpacity>
                </View>
              )}
            </>
          ) : (
            <>
              <TouchableOpacity
                testID="primary-color-btn"
                style={[
                  !isWideScreen
                    ? [styles.narrowPrimaryBtn, windowWidth <= 375 && { minWidth: 40 }]
                    : styles.penPresetPill,
                  activePenPopover === 'color' &&
                    (!isWideScreen ? styles.narrowPrimaryBtnActive : styles.penPresetPillActive),
                ]}
                onPress={() =>
                  setActivePenPopover((prev) => (prev === 'color' ? null : 'color'))
                }
                accessibilityRole="button"
                accessibilityState={{ expanded: activePenPopover === 'color' }}
                accessibilityLabel={`색상 (${getPenColorDisplayName(strokeColor)})`}
              >
                <View
                  style={[
                    styles.quickColorInnerDot,
                    {
                      width: 14,
                      height: 14,
                      borderRadius: 7,
                      backgroundColor: strokeColor,
                      borderWidth: 1.5,
                      borderColor: '#FFFFFF',
                    },
                  ]}
                />
                <Text style={styles.narrowPrimaryText} numberOfLines={1}>
                  색상
                </Text>
              </TouchableOpacity>

              {isWideScreen && (
                <View style={styles.quickColorSlotGroup} testID="wide-inline-colors">
                  {FIXED_PEN_COLORS.slice(0, 5).map((item) => {
                    const selected = strokeColor.toLowerCase() === item.color.toLowerCase();
                    return (
                      <TouchableOpacity
                        key={`wide_c_${item.color}`}
                        style={[
                          styles.quickColorSlotCircle,
                          selected && styles.quickColorSlotCircleActive,
                        ]}
                        onPress={() => handleSelectPenColor(item.color)}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        accessibilityLabel={`색상 ${item.label}`}
                      >
                        <View style={[styles.quickColorInnerDot, { backgroundColor: item.color }]} />
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            </>
          )}

          {/* 5. [굵기] 또는 지우개 중 [크기] (데스크톱에서는 인라인 펼침) */}
          {activeTool === 'eraser' ? (
            <>
              <TouchableOpacity
                testID="primary-eraser-size-btn"
                style={[
                  !isWideScreen
                    ? [styles.narrowPrimaryBtn, windowWidth <= 375 && { minWidth: 40 }]
                    : styles.penPresetPill,
                  activePenPopover === 'eraser' &&
                    (!isWideScreen ? styles.narrowPrimaryBtnActive : styles.penPresetPillActive),
                ]}
                onPress={() =>
                  setActivePenPopover((prev) => (prev === 'eraser' ? null : 'eraser'))
                }
                accessibilityRole="button"
                accessibilityState={{ expanded: activePenPopover === 'eraser' }}
                accessibilityLabel={`지우개 크기 (${eraserRadius}px)`}
              >
                <View
                  style={{
                    width: Math.max(8, Math.min(16, Math.round(eraserRadius * 0.42))),
                    height: Math.max(8, Math.min(16, Math.round(eraserRadius * 0.42))),
                    borderRadius: 9,
                    backgroundColor: '#FEE2E2',
                    borderWidth: 1.5,
                    borderColor: '#DC2626',
                  }}
                />
                <Text style={styles.narrowPrimaryText} numberOfLines={1}>
                  크기
                </Text>
                <Text style={styles.narrowPxText}>{eraserRadius}px</Text>
              </TouchableOpacity>

              {isWideScreen && (
                <View style={styles.widthSelectorGroup} testID="wide-inline-eraser-sizes">
                  {ERASER_WIDTH_PRESETS.map((preset) => {
                    const selected = eraserRadius === preset.radius;
                    const dotSize = preset.radius <= 14 ? 7 : preset.radius <= 28 ? 11 : 15;
                    return (
                      <TouchableOpacity
                        key={`wide_er_${preset.radius}`}
                        style={[styles.widthCircle, selected && styles.widthCircleSelected]}
                        onPress={() => updatePenEraserPrefsAction({ eraserRadius: preset.radius })}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        accessibilityLabel={`지우개 크기 ${preset.label} ${preset.radius}px`}
                      >
                        <View
                          style={{
                            width: dotSize,
                            height: dotSize,
                            borderRadius: 9,
                            backgroundColor: selected ? '#DC2626' : '#94A3B8',
                          }}
                        />
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            </>
          ) : (
            <>
              <TouchableOpacity
                testID="primary-thickness-btn"
                style={[
                  !isWideScreen
                    ? [styles.narrowPrimaryBtn, windowWidth <= 375 && { minWidth: 40 }]
                    : styles.penPresetPill,
                  activePenPopover === 'thickness' &&
                    (!isWideScreen ? styles.narrowPrimaryBtnActive : styles.penPresetPillActive),
                ]}
                onPress={() =>
                  setActivePenPopover((prev) => (prev === 'thickness' ? null : 'thickness'))
                }
                accessibilityRole="button"
                accessibilityState={{ expanded: activePenPopover === 'thickness' }}
                accessibilityLabel={`굵기 (${getThicknessTierLabel(activeInkTool, strokeWidth)} ${strokeWidth}px)`}
              >
                <View
                  style={{
                    width: 16,
                    height: Math.max(2, Math.min(9, Math.round(strokeWidth * 0.45))),
                    borderRadius: 4,
                    backgroundColor: strokeColor,
                  }}
                />
                <Text style={styles.narrowPrimaryText} numberOfLines={1}>
                  굵기
                </Text>
                <Text style={styles.narrowPxText}>{strokeWidth}px</Text>
              </TouchableOpacity>

              {isWideScreen && (
                <View style={styles.widthSelectorGroup} testID="wide-inline-thickness">
                  {getThicknessPresetsForTool(activeInkTool).map((preset) => {
                    const selected = strokeWidth === preset.width;
                    const dotSize =
                      activeInkTool === 'highlighter'
                        ? preset.width <= 14
                          ? 7
                          : preset.width <= 22
                          ? 11
                          : 15
                        : preset.width <= 2
                        ? 4
                        : preset.width <= 3
                        ? 6
                        : preset.width <= 5
                        ? 8
                        : 11;
                    return (
                      <TouchableOpacity
                        key={`wide_w_${preset.width}`}
                        style={[styles.widthCircle, selected && styles.widthCircleSelected]}
                        onPress={() => handleSelectPenWidth(preset.width)}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        accessibilityLabel={`${preset.label} ${preset.width}px`}
                      >
                        <View
                          style={{
                            width: dotSize,
                            height: dotSize,
                            borderRadius: 8,
                            backgroundColor: selected ? '#2563EB' : '#64748B',
                          }}
                        />
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            </>
          )}

          {/* 6. [지우개] (두 번 누르면 직전 펜·색상·굵기·즐겨찾기 슬롯 복원 / 길게 누르면 옵션 / 형광만 상태 항상 표시) */}
          <TouchableOpacity
            testID="primary-eraser-btn"
            style={[
              !isWideScreen
                ? [styles.narrowPrimaryBtn, windowWidth <= 375 && { minWidth: 40 }]
                : styles.toolBtn,
              isWideScreen && { width: 'auto', paddingHorizontal: 10, gap: 4, flexDirection: 'row' },
              activeTool !== 'eraser' &&
                eraseHighlighterOnly && {
                  borderColor: '#D97706',
                  backgroundColor: '#FFFBEB',
                },
              activeTool === 'eraser' &&
                (!isWideScreen ? styles.narrowPrimaryBtnEraser : styles.toolBtnActiveEraser),
            ]}
            onPress={handleToggleEraserTool}
            onLongPress={() =>
              setActivePenPopover((prev) => (prev === 'eraser' ? null : 'eraser'))
            }
            accessibilityRole="button"
            accessibilityState={{ selected: activeTool === 'eraser' }}
            accessibilityLabel={`지우개 도구 (${eraserMode === 'stroke' ? '획 전체' : '부분 지우개'} ${eraserRadius}px${eraseHighlighterOnly ? ', 형광펜만 지우기' : ''}, 두 번 누르면 직전 펜 복귀)`}
          >
            <Eraser size={15} color={activeTool === 'eraser' ? '#FFFFFF' : '#1E293B'} />
            <Text
              style={[
                styles.narrowPrimaryText,
                { color: activeTool === 'eraser' ? '#FFFFFF' : '#334155' },
              ]}
              numberOfLines={1}
            >
              {activeTool === 'eraser'
                ? eraserMode === 'stroke'
                  ? '획지움'
                  : '부분'
                : '지우개'}
            </Text>
            {activeTool === 'eraser' ? (
              <Text style={[styles.narrowPxText, { color: eraseHighlighterOnly ? '#FDE68A' : '#FEE2E2' }]}>
                {eraseHighlighterOnly ? '형광만' : `${eraserRadius}px`}
              </Text>
            ) : (
              eraseHighlighterOnly && (
                <Text style={[styles.narrowPxText, { color: '#B45309' }]}>형광만</Text>
              )
            )}
          </TouchableOpacity>

          {/* 7. [실행 취소] */}
          <TouchableOpacity
            testID="primary-undo-btn"
            style={[
              !isWideScreen
                ? [styles.narrowPrimaryBtn, windowWidth <= 375 && { minWidth: 40 }]
                : styles.toolBtn,
              isWideScreen && { width: 'auto', paddingHorizontal: 10, gap: 4, flexDirection: 'row' },
              undoStack.length === 0 && { opacity: 0.38 },
            ]}
            disabled={undoStack.length === 0}
            onPress={handleUndo}
            accessibilityRole="button"
            accessibilityLabel="실행 취소"
          >
            <Undo2 size={15} color="#1E293B" />
            <Text style={[styles.narrowPrimaryText, { color: '#334155' }]} numberOfLines={1}>
              취소
            </Text>
          </TouchableOpacity>
        </View>
          </>
        )}
      </View>

      <RadialPenQuickMenu
        visible={toolbarLayoutMode === 'radial'}
        isExpanded={radialMenuExpanded}
        onToggleExpand={() => setRadialMenuExpanded((prev) => !prev)}
        onCloseWheel={() => setRadialMenuExpanded(false)}
        activeTool={activeTool}
        preferredPenTool={preferredPenTool}
        strokeColor={strokeColor}
        strokeWidth={strokeWidth}
        recentTools={recentTwoTools}
        isToolLocked={isWritingToolLocked}
        onToggleToolLock={handleToggleWritingToolLock}
        handedness={toolbarHandedness}
        radialTriggerMode={radialTriggerMode}
        longPressRadialEnabled={longPressRadialEnabled}
        currentPage={currentPage}
        totalPages={totalPages}
        canUndo={undoStack.length > 0}
        favoritePens={penPrefs.favoritePens}
        activeSlotId={penPrefs.activeSlotId}
        isSlotModified={isSlotModified}
        onSelectFavoriteSlot={handleSelectFavoriteSlot}
        onSaveCurrentToSlot={() =>
          handleSaveCurrentPenToSlot(penPrefs.activeSlotId || penPrefs.favoritePens[0]?.id)
        }
        onOpenColorPicker={() =>
          setActivePenPopover((prev) =>
            activeTool === 'eraser' ? (prev === 'eraser' ? null : 'eraser') : prev === 'color' ? null : 'color'
          )
        }
        onOpenThicknessPicker={() =>
          setActivePenPopover((prev) =>
            activeTool === 'eraser'
              ? prev === 'eraser'
                ? null
                : 'eraser'
              : prev === 'thickness'
              ? null
              : 'thickness'
          )
        }
        onToggleEraser={handleToggleEraserTool}
        eraserMode={eraserMode}
        eraserRadius={eraserRadius}
        eraseHighlighterOnly={eraseHighlighterOnly}
        onToggleEraseHighlighterOnly={handleToggleEraseHighlighterOnly}
        onCycleEraserMode={() =>
          updatePenEraserPrefsAction({
            eraserMode: eraserMode === 'stroke' ? 'standard' : 'stroke',
          })
        }
        onSelectEraserRadius={(radius) => updatePenEraserPrefsAction({ eraserRadius: radius })}
        onExitEraserToLastPen={handleExitEraserToLastPen}
        lastPenLabel={lastPenSummary}
        onSelectTool={(tool) => {
          handleSelectGeneralTool(tool);
          if (tool === 'lasso') {
            clearLassoSelection();
          }
        }}
        onSwapRecentTool={handleSwapRecentTwoTools}
        onNextPage={() => commitReadingPage((p) => Math.min(totalPages, p + 1))}
        onUndo={handleUndo}
        onSwitchToFixed={() => handleSwitchToolbarMode('fixed')}
        onOpenComparisonSettings={() => setIsToolbarComparisonOpen((prev) => !prev)}
        insetRight={isWideScreen && isSideNoteOpen ? sideNotePaneWidth + 20 : 14}
        insetBottom={16}
        onContainerLayout={(w, h) => {
          setToolbarMetricsState((prev) =>
            updateToolbarOcclusion(prev, {
              mode: 'radial',
              toolbarWidth: w,
              toolbarHeight: h,
              viewportWidth: windowWidth,
              viewportHeight: windowHeight,
            })
          );
        }}
      />
      </>
        ))}

      {/* 4. 공유 및 내보내기 팝업 모달 (Goodnotes & Notewise 내보내기 1:1) */}
      <Modal
        visible={isExportModalOpen}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setIsExportModalOpen(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setIsExportModalOpen(false)}
        >
          <View style={styles.exportModalCard} accessibilityViewIsModal role="dialog" aria-modal={true} onStartShouldSetResponder={() => true}>
            <View style={styles.exportModalHeader}>
              <View style={styles.exportModalTitleRow}>
                <Share2 size={18} color="#2563EB" />
                <Text style={styles.exportModalTitle}>문서 공유 및 내보내기</Text>
              </View>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="내보내기 닫기"
                onPress={() => setIsExportModalOpen(false)}
              >
                <X size={18} color="#94A3B8" />
              </TouchableOpacity>
            </View>

            <Text style={styles.exportModalSubtitle}>
              현재 작업 중인 문서({title} · {totalPages}쪽)와 주석 데이터를 내보냅니다.
            </Text>

            {/* 포함 항목 안내 & 지원 기기 + 민감정보/먹칠 사전 검토 */}
            <View
              style={{
                backgroundColor: '#F8FAFC',
                borderWidth: 1,
                borderColor: '#E2E8F0',
                borderRadius: 10,
                padding: 10,
                gap: 6,
                marginBottom: 10,
              }}
            >
              <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#1E293B' }}>
                ✓ 내보내기 포함 항목: 원본 PDF · 필기({strokes.length}획) · 텍스트({textBoxes.length}) · 스탬프({pdfStamps.length}) · 영구 먹칠({pdfRedactions.length}) · 여백 · 회전
              </Text>
              <Text style={{ fontSize: 11, color: '#475569' }}>
                지원 기기: PDF/PNG 저장·인쇄는 웹 브라우저에서 직접 파일 출력 · 문서 복사·공유는 웹/모바일 지원
              </Text>
              {isPdfMode && (preExportAuditSummary.unredactedPiiCount > 0 || preExportAuditSummary.fauxRedactionCount > 0) ? (
                <View
                  style={{
                    backgroundColor: '#FEF2F2',
                    borderWidth: 1,
                    borderColor: '#FCA5A5',
                    borderRadius: 8,
                    padding: 8,
                    gap: 6,
                  }}
                >
                  <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#991B1B' }}>
                    ⚠️ 내보내기 전 민감정보 검토: 미먹칠 PII {preExportAuditSummary.unredactedPiiCount}건 · 위장 먹칠 {preExportAuditSummary.fauxRedactionCount}건 감지 (P.{preExportAuditSummary.flaggedPages.join(', ')})
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                    {preExportAuditSummary.unredactedPiiCount > 0 && (
                      <TouchableOpacity
                        style={{ backgroundColor: '#DC2626', borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4 }}
                        onPress={handleAutoRedactSensitivePatterns}
                      >
                        <Text style={{ fontSize: 11, fontWeight: '700', color: '#FFFFFF' }}>
                          현재 쪽 PII 자동 먹칠
                        </Text>
                      </TouchableOpacity>
                    )}
                    {preExportAuditSummary.fauxRedactionCount > 0 && (
                      <TouchableOpacity
                        style={{ backgroundColor: '#0F172A', borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4 }}
                        onPress={handleAuditAndFixFauxRedactions}
                      >
                        <Text style={{ fontSize: 11, fontWeight: '700', color: '#FFFFFF' }}>
                          위장 먹칠 → 영구 먹칠 전환
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              ) : isPdfMode ? (
                <Text style={{ fontSize: 11, fontWeight: '700', color: '#047857' }}>
                  ✓ 먹칠 보안 사전 검토 완료: 미먹칠 민감정보·위장 먹칠 없음
                </Text>
              ) : null}

              {lastExportArtifact && (
                <View
                  style={{
                    backgroundColor: '#ECFDF5',
                    borderWidth: 1,
                    borderColor: '#86EFAC',
                    borderRadius: 8,
                    padding: 8,
                    gap: 6,
                  }}
                >
                  <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#065F46' }}>
                    ✓ 내보내기 완료 & 사후 검증: {lastExportArtifact.fileName} (먹칠 {lastExportArtifact.redactionCount}건 마스킹 검증됨)
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <TouchableOpacity
                      style={{ backgroundColor: '#059669', borderRadius: 6, paddingHorizontal: 10, paddingVertical: 5 }}
                      onPress={() => {
                        void handleExportPdfOrPrint();
                      }}
                    >
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#FFFFFF' }}>
                        미리보기/열기
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={{ backgroundColor: '#2563EB', borderRadius: 6, paddingHorizontal: 10, paddingVertical: 5 }}
                      onPress={() => {
                        void handleShareLastExported();
                      }}
                    >
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#FFFFFF' }}>
                        공유하기
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </View>

            <ScrollView contentContainerStyle={styles.exportOptionsList}>
              <TouchableOpacity
                style={[styles.exportOptionItem, { borderColor: '#FECACA', backgroundColor: '#FEF2F2' }]}
                accessibilityRole="button"
                onPress={handleExportRealPdfBinary}
              >
                <View style={[styles.exportOptionIconBox, { backgroundColor: '#FEE2E2' }]}>
                  <FileDown size={20} color="#DC2626" />
                </View>
                <View style={styles.exportOptionTextBox}>
                  <Text style={[styles.exportOptionTitle, { color: '#991B1B' }]}>
                    PDF 저장
                  </Text>
                  <Text style={styles.exportOptionDesc}>
                    전체 쪽과 필기·텍스트·스탬프를 PDF로 저장합니다.
                  </Text>
                </View>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.exportOptionItem}
                accessibilityRole="button"
                onPress={handleExportCurrentPagePng}
              >
                <View style={[styles.exportOptionIconBox, { backgroundColor: '#FEF3C7' }]}>
                  <ImageDown size={20} color="#D97706" />
                </View>
                <View style={styles.exportOptionTextBox}>
                  <Text style={styles.exportOptionTitle}>
                    현재 쪽 이미지 저장 (P.{currentPage})
                  </Text>
                  <Text style={styles.exportOptionDesc}>
                    현재 쪽과 필기·텍스트·스탬프를 PNG로 저장합니다.
                  </Text>
                </View>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.exportOptionItem}
                accessibilityRole="button"
                onPress={handleExportBackupJson}
              >
                <View style={[styles.exportOptionIconBox, { backgroundColor: '#FAF5FF' }]}>
                  <Download size={20} color="#9333EA" />
                </View>
                <View style={styles.exportOptionTextBox}>
                  <Text style={styles.exportOptionTitle}>편집용 백업 (JSON)</Text>
                  <Text style={styles.exportOptionDesc}>필기·첨부·녹음 정보를 JSON으로 보관합니다. 앱 전체 복원에는 설정의 백업 파일을 사용하세요.</Text>
                </View>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.exportOptionItem}
                accessibilityRole="button"
                onPress={handleExportPdfOrPrint}
              >
                <View style={[styles.exportOptionIconBox, { backgroundColor: '#EFF6FF' }]}>
                  <Printer size={20} color="#2563EB" />
                </View>
                <View style={styles.exportOptionTextBox}>
                  <Text style={styles.exportOptionTitle}>브라우저 인쇄 대화상자 열기</Text>
                  <Text style={styles.exportOptionDesc}>시스템 인쇄창을 열어 프린터로 직접 출력합니다.</Text>
                </View>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.exportOptionItem}
                accessibilityRole="button"
                onPress={handleCopyDocumentContent}
              >
                <View style={[styles.exportOptionIconBox, { backgroundColor: '#F0FDF4' }]}>
                  <Copy size={20} color="#16A34A" />
                </View>
                <View style={styles.exportOptionTextBox}>
                  <Text style={styles.exportOptionTitle}>문서 텍스트 및 주석 전체 복사</Text>
                  <Text style={styles.exportOptionDesc}>문서 본문과 작성한 모든 텍스트 상자 주석을 클립보드에 텍스트로 복사합니다.</Text>
                </View>
              </TouchableOpacity>


            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* 5. 페이지 직접 점프 모달 (Jump to Page Dialog) */}
      <Modal
        visible={isPageJumpModalOpen}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setIsPageJumpModalOpen(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setIsPageJumpModalOpen(false)}
        >
          <View style={styles.pageJumpModalCard} accessibilityViewIsModal role="dialog" aria-modal={true} onStartShouldSetResponder={() => true}>
            <View style={styles.exportModalHeader}>
              <Text style={styles.exportModalTitle}>페이지 바로가기</Text>
              <TouchableOpacity
                onPress={() => setIsPageJumpModalOpen(false)}
                accessibilityRole="button"
                accessibilityLabel="페이지 바로가기 닫기"
              >
                <X size={18} color="#94A3B8" />
              </TouchableOpacity>
            </View>

            <Text style={styles.exportModalSubtitle}>
              이동할 페이지 번호를 선택하거나 직접 입력하세요. (1 ~ {totalPages})
            </Text>

            {/* 빠른 번호 버튼들 */}
            <View style={styles.pageNumberBtnRow}>
              {Array.from({ length: totalPages }).map((_, idx) => {
                const pNum = idx + 1;
                const isCur = pNum === currentPage;
                return (
                  <TouchableOpacity
                    key={pNum}
                    style={[styles.pageQuickBtn, isCur && styles.pageQuickBtnActive]}
                    onPress={() => handleJumpToPage(pNum)}
                  >
                    <Text style={[styles.pageQuickBtnText, isCur && styles.pageQuickBtnTextActive]}>
                      P.{pNum}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* 직접 번호 입력 */}
            <View style={styles.pageJumpInputRow}>
              <TextInput
                style={styles.pageJumpInput}
                placeholder={`1 ~ ${totalPages}`}
                placeholderTextColor="#94A3B8"
                keyboardType="numeric"
                accessibilityLabel="이동할 쪽 번호 입력"
                value={jumpPageInput}
                onChangeText={setJumpPageInput}
                onSubmitEditing={() => {
                  const num = parseInt(jumpPageInput, 10);
                  if (!isNaN(num)) handleJumpToPage(num);
                }}
              />
              <TouchableOpacity
                style={styles.pageJumpSubmitBtn}
                accessibilityRole="button"
                accessibilityLabel="입력한 쪽으로 이동"
                onPress={() => {
                  const num = parseInt(jumpPageInput, 10);
                  if (!isNaN(num)) handleJumpToPage(num);
                }}
              >
                <Text style={styles.pageJumpSubmitText}>이동</Text>
              </TouchableOpacity>
            </View>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* 6. 새 페이지 양식/속지 선택 모달 (Goodnotes & Notewise 페이지 추가 템플릿) */}
      <Modal
        visible={isAddPageTemplateModalOpen}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setIsAddPageTemplateModalOpen(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setIsAddPageTemplateModalOpen(false)}
        >
          <View style={styles.templatePickerModalCard} accessibilityViewIsModal role="dialog" aria-modal={true} onStartShouldSetResponder={() => true}>
            <View style={styles.exportModalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <BookOpen size={18} color="#2563EB" />
                <Text style={styles.exportModalTitle}>새 페이지 추가 양식</Text>
              </View>
              <TouchableOpacity
                onPress={() => setIsAddPageTemplateModalOpen(false)}
                accessibilityRole="button"
                accessibilityLabel="새 페이지 양식 닫기"
              >
                <X size={18} color="#94A3B8" />
              </TouchableOpacity>
            </View>

            <Text style={styles.exportModalSubtitle}>
              새로 생성할 {totalPages + 1}번 페이지의 용지 템플릿을 선택하세요.
            </Text>

            <View style={styles.templateChoicesGrid}>
              {[
                { id: 'blank' as PaperTemplate, name: '무지 (Blank)', desc: '자유로운 백지 스케치', icon: '📄' },
                { id: 'lined' as PaperTemplate, name: '줄노트 (Lined)', desc: '단정한 줄글 필기', icon: '📝' },
                { id: 'grid' as PaperTemplate, name: '모눈종이 (Grid)', desc: '도형 및 표, 수식 필기', icon: '📐' },
                { id: 'cornell' as PaperTemplate, name: '코넬 노트 (Cornell)', desc: '핵심어/필기/요약 3단', icon: '🎓' },
                { id: 'dark' as PaperTemplate, name: '다크 칠판 (Dark)', desc: '눈이 편한 칠판 모드', icon: '🌑' },
              ].map((tmpl) => (
                <TouchableOpacity
                  key={tmpl.id}
                  style={styles.templateChoiceCard}
                  onPress={() => handleAddNewPageWithTemplate(tmpl.id)}
                >
                  <Text style={styles.templateChoiceEmoji}>{tmpl.icon}</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.templateChoiceName}>{tmpl.name}</Text>
                    <Text style={styles.templateChoiceDesc}>{tmpl.desc}</Text>
                  </View>
                  <ChevronRight size={16} color="#94A3B8" />
                </TouchableOpacity>
              ))}
            </View>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* 7. 즐겨찾기 펜 슬롯 커스텀 모달 (Goodnotes & Notewise 스타일) */}
      <Modal
        visible={editingPresetIndex !== null}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setEditingPresetIndex(null)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setEditingPresetIndex(null)}
        >
          <View style={styles.presetModalCard} accessibilityViewIsModal role="dialog" aria-modal={true} onStartShouldSetResponder={() => true}>
            <View style={styles.exportModalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <PenTool size={18} color="#2563EB" />
                <Text style={styles.exportModalTitle}>
                  즐겨찾기 펜 #{editingPresetIndex !== null ? editingPresetIndex + 1 : 1} 설정
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setEditingPresetIndex(null)}
                accessibilityRole="button"
                accessibilityLabel="펜 슬롯 설정 닫기"
              >
                <X size={18} color="#94A3B8" />
              </TouchableOpacity>
            </View>

            {editingPresetIndex !== null && penPrefs.favoritePens[editingPresetIndex] && (() => {
              const editingSlot = penPrefs.favoritePens[editingPresetIndex];
              const updateSlotPatch = (
                patch: Partial<{ tool: 'fountain' | 'pen' | 'highlighter'; color: string; width: number }>
              ) => {
                const cur = useNoteStore.getState().penPrefs;
                const nextFavorites = cur.favoritePens.map((slot, i) =>
                  i === editingPresetIndex ? { ...slot, ...patch } : slot
                );
                const updatedSlot = nextFavorites[editingPresetIndex];
                const isActiveSlot = cur.activeSlotId === editingSlot.id;
                const next: SharedPenPreferences = {
                  ...cur,
                  favoritePens: nextFavorites,
                  ...(isActiveSlot
                    ? {
                        activeTool: updatedSlot.tool,
                        toolWorkingSettings: {
                          ...cur.toolWorkingSettings,
                          [updatedSlot.tool]: {
                            color: updatedSlot.color,
                            width: updatedSlot.width,
                          },
                        },
                      }
                    : {}),
                };
                useNoteStore.setState({ penPrefs: next });
                void persistPenPreferences(next);
                if (isActiveSlot && patch.tool) {
                  setActiveTool(patch.tool);
                }
              };
              return (
                <View style={{ gap: 14, marginTop: 6 }}>
                  {/* 1. 도구 종류 선택 */}
                  <View>
                    <Text style={styles.presetSectionLabel}>펜 유형</Text>
                    <View style={styles.presetToolRow}>
                      {(
                        [
                          { tool: 'fountain' as const, label: '만년필', icon: PenTool },
                          { tool: 'pen' as const, label: '펜', icon: PenTool },
                          { tool: 'highlighter' as const, label: '형광펜', icon: Highlighter },
                        ] as const
                      ).map((t) => {
                        const IconComp = t.icon;
                        const isSel = editingSlot.tool === t.tool;
                        return (
                          <TouchableOpacity
                            key={t.tool}
                            style={[styles.presetToolBtn, isSel && styles.presetToolBtnActive]}
                            onPress={() => updateSlotPatch({ tool: t.tool })}
                          >
                            <IconComp size={15} color={isSel ? '#2563EB' : '#64748B'} />
                            <Text style={[styles.presetToolBtnText, isSel && styles.presetToolBtnTextActive]}>
                              {t.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>

                  {/* 2. 잉크 색상 선택 */}
                  <View>
                    <Text style={styles.presetSectionLabel}>잉크 색상</Text>
                    <View style={styles.paletteRow}>
                      {FIXED_PEN_COLORS.map((item) => {
                        const isCurColor = editingSlot.color.toLowerCase() === item.color.toLowerCase();
                        return (
                          <TouchableOpacity
                            key={item.color}
                            style={[
                              styles.paletteDot,
                              { backgroundColor: item.color },
                              isCurColor && styles.paletteDotSelected,
                            ]}
                            onPress={() => updateSlotPatch({ color: item.color })}
                          >
                            {isCurColor && <Check size={12} color="#FFFFFF" strokeWidth={3} />}
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>

                  {/* 3. 획 굵기 선택 */}
                  <View>
                    <Text style={styles.presetSectionLabel}>
                      선 굵기: {editingSlot.width}px
                    </Text>
                    <View style={styles.presetWidthRow}>
                      {[2, 3, 5, 8, 14, 22, 32].map((w) => {
                        const isSel = editingSlot.width === w;
                        return (
                          <TouchableOpacity
                            key={w}
                            style={[styles.presetWidthBtn, isSel && styles.presetWidthBtnActive]}
                            onPress={() => updateSlotPatch({ width: w })}
                          >
                            <Text style={[styles.presetWidthBtnText, isSel && styles.presetWidthBtnTextActive]}>
                              {w}px
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>

                  {/* 확인 버튼 */}
                  <TouchableOpacity
                    style={styles.presetSaveConfirmBtn}
                    onPress={() => {
                      setEditingPresetIndex(null);
                      setExportToastMessage('펜 슬롯 설정이 저장되었습니다.');
                      setTimeout(() => setExportToastMessage(null), 1800);
                    }}
                  >
                    <Check size={16} color="#FFFFFF" />
                    <Text style={styles.presetSaveConfirmText}>설정 완료</Text>
                  </TouchableOpacity>
                </View>
              );
            })()}
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Stage 2 PDF 워크벤치 오버레이 모달 (Ctrl+K 명령 팔레트, 워터마크·머리글, 속성·통계, PDF 비교) */}
      <PdfCommandPaletteModal
        visible={isCommandPaletteOpen}
        commands={commandPaletteItems}
        onClose={() => setIsCommandPaletteOpen(false)}
      />

      <PdfWatermarkHeaderModal
        visible={isWatermarkModalOpen}
        watermark={pdfWatermark}
        headerFooter={pdfHeaderFooter}
        onChangeWatermark={setPdfWatermark}
        onChangeHeaderFooter={setPdfHeaderFooter}
        onClose={() => setIsWatermarkModalOpen(false)}
      />

      <PdfPropertiesStatsModal
        visible={isPropertiesModalOpen}
        title={title}
        currentPage={currentPage}
        meta={pdfMeta}
        stats={documentWordStats}
        pages={pdfPages}
        onJumpToPage={(p) => commitReadingPage(p)}
        onChangeTitle={setTitle}
        onChangeMeta={setPdfMeta}
        onClose={() => setIsPropertiesModalOpen(false)}
      />

      <PdfCompareModal
        visible={isCompareModalOpen}
        currentTitle={title}
        currentPages={pdfPages}
        allNotes={notes}
        currentNoteId={activeNoteId}
        onJumpToPage={(p) => commitReadingPage(p)}
        onApplyRevisionMigration={(migrated) => {
          pushUndoSnapshot(strokesRef.current, textBoxesRef.current, '개정판 필기 이관');
          strokesRef.current = migrated.strokes as StrokeWithPage[];
          setStrokes(migrated.strokes as StrokeWithPage[]);
          textBoxesRef.current = migrated.textBoxes;
          setTextBoxes(migrated.textBoxes);
          setPdfComments(migrated.pdfComments);
          setPdfStamps(migrated.pdfStamps);
          setPageImages(migrated.images);
          setPageOverlays(migrated.pageOverlays);
          setPdfHighlights(migrated.pdfHighlights);
          if (Object.keys(migrated.pdfPageMargins).length > 0) {
            setPdfPageMargins(migrated.pdfPageMargins);
          }
          if (Object.keys(migrated.pageTemplates).length > 0) {
            setPageTemplates((prev) => ({ ...prev, ...migrated.pageTemplates }));
          }
          if (Object.keys(migrated.pageRotations).length > 0) {
            setPageRotations((prev) => ({ ...prev, ...migrated.pageRotations }));
          }
          if (activeNoteIdRef.current) {
            const existingRev = notes.find((n) => n.id === activeNoteIdRef.current)?.revisionMigrations || [];
            updateNote(activeNoteIdRef.current, {
              revisionMigrations: [...existingRev, migrated.record],
            });
          }
          setExportToastMessage(
            `🪄 개정판 필기·주석 ${migrated.record.migratedCount}개를 옮겼습니다!`
          );
          setTimeout(() => setExportToastMessage(null), 2600);
        }}
        onClose={() => setIsCompareModalOpen(false)}
      />

      <PdfOcrModal
        visible={isOcrModalOpen}
        pages={pdfPages}
        currentPage={currentPage}
        isScannedPdf={isScannedPdf}
        glossary={ocrGlossary}
        onAddGlossaryEntry={addOcrGlossaryEntry}
        onRemoveGlossaryEntry={removeOcrGlossaryEntry}
        onCopyTableCsv={(_csv, rowCount) => {
          setExportToastMessage(`📊 P.${currentPage}에서 ${rowCount}개 행 표 데이터를 CSV로 복사했습니다!`);
          setTimeout(() => setExportToastMessage(null), 2400);
        }}
        onOpenResultViewer={(targetPg) => {
          setOcrResultInitialPage(targetPg || currentPage);
          setIsOcrResultModalOpen(true);
        }}
        onApplyOcrPages={(updatedPages, summary) => {
          const nextIsScanned = summary.totalRecognizedWords > 0 ? false : isScannedPdf;
          setPdfPages(updatedPages);
          if (summary.totalRecognizedWords > 0) {
            setIsScannedPdf(false);
          }
          persistCurrentDocumentState({
            title,
            strokes: strokesRef.current,
            paperTemplate,
            audioNotes,
            textBoxes,
            pageImages,
            pageOverlays,
            pdfPages: updatedPages,
            pdfWatermark,
            pdfHeaderFooter,
            pdfStamps,
            pdfRedactions,
            pdfComments,
            pdfMeta,
            bookmarkedPages,
            pageTemplates,
            pageRotations,
            totalPages,
            lastReadPage: currentPageRef.current,
            pdfFallbackReason,
            isScannedPdf: nextIsScanned,
          });
          const langLabel =
            summary.language === 'ko'
              ? '한국어'
              : summary.language === 'en'
              ? '영어'
              : '한국어+영어';
          const firstTargetPage =
            summary.recognizedPageNumbers?.[0] || currentPageRef.current || 1;
          setOcrToastAction({
            pageNumber: firstTargetPage,
            label: '인식 결과 보기',
          });
          setExportToastMessage(
            `✨ [${langLabel} OCR] ${summary.totalRecognizedWords}단어 인식 완료!${
              summary.totalAlreadyOnPageWords > 0
                ? ` (기존 본문 중복 ${summary.totalAlreadyOnPageWords}단어 제외)`
                : ''
            }`
          );
          if (ocrToastTimerRef.current) clearTimeout(ocrToastTimerRef.current);
          ocrToastTimerRef.current = setTimeout(() => {
            setExportToastMessage(null);
            setOcrToastAction(null);
          }, 7000);
        }}
        onClose={() => setIsOcrModalOpen(false)}
      />

      <PdfOcrResultModal
        visible={isOcrResultModalOpen}
        pages={pdfPages}
        initialPage={ocrResultInitialPage}
        glossary={ocrGlossary}
        onAddGlossaryEntry={addOcrGlossaryEntry}
        onSaveCorrectedPage={(pageNum, correctedText) => {
          const nextPages = pdfPages.map((pg, idx) =>
            idx === pageNum - 1 ? applyManualOcrCorrectionToPage(pg, correctedText) : pg
          );
          const nextIsScanned =
            correctedText.trim().length > 0 ? false : isScannedPdf;
          setPdfPages(nextPages);
          if (correctedText.trim().length > 0) {
            setIsScannedPdf(false);
          }
          persistCurrentDocumentState({
            title,
            strokes: strokesRef.current,
            paperTemplate,
            audioNotes,
            textBoxes,
            pageImages,
            pageOverlays,
            pdfPages: nextPages,
            pdfWatermark,
            pdfHeaderFooter,
            pdfStamps,
            pdfRedactions,
            pdfComments,
            pdfMeta,
            bookmarkedPages,
            pageTemplates,
            pageRotations,
            totalPages,
            lastReadPage: currentPageRef.current,
            pdfFallbackReason,
            isScannedPdf: nextIsScanned,
          });
          setExportToastMessage(`✅ P.${pageNum} OCR 정정 문장이 문서·통합 검색에 반영되었습니다!`);
          setTimeout(() => setExportToastMessage(null), 2600);
        }}
        onApplyRerunPage={(updatedPage) => {
          const targetIdx = Math.max(0, (updatedPage.pageNumber || 1) - 1);
          const nextPages = pdfPages.map((pg, idx) =>
            idx === targetIdx ? updatedPage : pg
          );
          setPdfPages(nextPages);
          if ((updatedPage.content || '').trim().length > 0) {
            setIsScannedPdf(false);
          }
          persistCurrentDocumentState({
            title,
            strokes: strokesRef.current,
            paperTemplate,
            audioNotes,
            textBoxes,
            pageImages,
            pageOverlays,
            pdfPages: nextPages,
            pdfWatermark,
            pdfHeaderFooter,
            pdfStamps,
            pdfRedactions,
            pdfComments,
            pdfMeta,
            bookmarkedPages,
            pageTemplates,
            pageRotations,
            totalPages,
            lastReadPage: currentPageRef.current,
            pdfFallbackReason,
            isScannedPdf:
              (updatedPage.content || '').trim().length > 0 ? false : isScannedPdf,
          });
        }}
        onJumpToSearch={(query, pageNum) => {
          setCurrentPage(pageNum);
          setIsSearchOpen(true);
          setSearchQuery(query);
          setActiveSearchIndex(0);
        }}
        onClose={() => setIsOcrResultModalOpen(false)}
      />

      <PdfSignatureModal
        visible={isSignatureModalOpen}
        onClose={() => setIsSignatureModalOpen(false)}
        onApplySignature={handleApplySignatureOverlay}
      />

      <PdfPasswordModal
        visible={Boolean(pendingPdfPasswordPrompt)}
        fileName={pendingPdfPasswordPrompt?.file?.name || ''}
        isIncorrectPassword={Boolean(pendingPdfPasswordPrompt?.incorrect)}
        isLoading={Boolean(pendingPdfPasswordPrompt?.isLoading)}
        errorMessage={pendingPdfPasswordPrompt?.errorMessage}
        onSubmit={(pwd) => {
          if (!pendingPdfPasswordPrompt) return;
          void loadPickedDocumentSource(pendingPdfPasswordPrompt.file, pwd);
        }}
        onCancel={() => setPendingPdfPasswordPrompt(null)}
        onPickAnotherFile={() => {
          setPendingPdfPasswordPrompt(null);
          void handlePickDocument();
        }}
      />

      <Modal visible={pendingPageDeletion.length > 0} transparent animationType="fade"
        onRequestClose={() => setPendingPageDeletion([])}>
        <View style={styles.modalBackdrop}>
          <View style={styles.exportModalCard} accessibilityViewIsModal role="dialog" aria-modal={true}>
            <Text style={styles.exportModalTitle}>선택한 쪽을 삭제할까요?</Text>
            <Text>삭제할 쪽: {pendingPageDeletion.join(', ')}</Text>
            <Text>
              필기 {deletionItemCount(strokes)}획 · 주석 {deletionItemCount([...textBoxes, ...pdfStamps, ...pdfComments, ...pdfRedactions])}개
              {' · '}사진 {deletionItemCount(pageImages)}개 · 녹음 {deletionItemCount(audioNotes)}개
            </Text>
            <View style={{ flexDirection: 'row', gap: 16, marginTop: 12 }}>
              <TouchableOpacity accessibilityRole="button" onPress={() => setPendingPageDeletion([])}>
                <Text style={{ color: '#334155', padding: 8 }}>취소</Text>
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button" onPress={confirmPageDeletion}>
                <Text style={{ color: '#B91C1C', padding: 8 }}>쪽 삭제</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
      {canUndoPageDeletion && pageDeletionUndo && (
        <View style={styles.toastBanner}>
          <Text style={styles.toastText} accessibilityLiveRegion="polite">쪽을 삭제했습니다.</Text>
          <TouchableOpacity accessibilityRole="button" onPress={() => {
            const loadedPages = new Map(pdfPages.map((page) => [page.id, page]));
            const restoredPages = pageDeletionUndo.before.pdfPages.map((page) => {
              const loaded = loadedPages.get(page.id);
              return loaded ? { ...loaded, pageNumber: page.pageNumber } : page;
            });
            applyPageState({ ...pageDeletionUndo.before, pdfPages: restoredPages }, pageDeletionUndo.previousPage);
            setPageDeletionUndo(null);
            setExportToastMessage('삭제한 쪽을 복구했습니다.');
            setTimeout(() => setExportToastMessage(null), 2200);
          }}>
            <Text style={{ color: '#BFDBFE', padding: 6 }}>되돌리기</Text>
          </TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" onPress={() => setPageDeletionUndo(null)}>
            <Text style={styles.toastText}>닫기</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* 8. 알림 토스트 배너 (OCR 결과 보기 등 상호작용 액션이 있을 때만 터치 허용) */}
      {exportToastMessage && (
        <View
          style={[styles.toastBanner, { flexWrap: 'wrap' }]}
          pointerEvents={ocrToastAction ? 'auto' : 'none'}
        >
          <CheckCheck size={16} color="#34D399" />
          <Text style={styles.toastText}>{exportToastMessage}</Text>
          {ocrToastAction && (
            <TouchableOpacity
              onPress={() => {
                const pg = ocrToastAction.pageNumber;
                setOcrToastAction(null);
                setExportToastMessage(null);
                if (ocrToastTimerRef.current) {
                  clearTimeout(ocrToastTimerRef.current);
                  ocrToastTimerRef.current = null;
                }
                setOcrResultInitialPage(pg);
                setIsOcrResultModalOpen(true);
              }}
              style={{
                backgroundColor: '#2563EB',
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 14,
              }}
              accessibilityRole="button"
              accessibilityLabel="인식 결과 보기"
            >
              <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#FFFFFF' }}>
                {ocrToastAction.label}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  workspaceContainer: {
    flex: 1,
    backgroundColor: '#0F172A',
    overflow: 'hidden',
  },
  topNavigationBar: {
    minHeight: 54,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    flexWrap: 'nowrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 6,
    gap: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    zIndex: 10,
  },
  navLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minWidth: 210,
    flexShrink: 1,
    flexGrow: 1,
  },
  backBtn: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
  },
  docInfo: {
    flex: 1,
    minWidth: 0,
  },
  docTitleInput: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
    paddingVertical: 0,
    minWidth: 0,
  },
  docSubtitle: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  pageJumperPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    borderRadius: 20,
    paddingHorizontal: 8,
    paddingVertical: 4,
    gap: 6,
  },
  pageBtn: {
    padding: 4,
  },
  pageBtnDisabled: {
    opacity: 0.4,
  },
  pageNumberText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1E293B',
    minWidth: 42,
    textAlign: 'center',
  },
  addPageBtn: {
    padding: 4,
    borderRadius: 12,
    backgroundColor: '#EFF6FF',
    marginLeft: 4,
  },
  pageQuickActionBtn: {
    padding: 5,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
    marginLeft: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    justifyContent: 'flex-end',
  },
  actionBtn: {
    padding: 8,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
  },
  actionBtnDisabled: {
    opacity: 0.4,
  },
  actionBtnActiveBlue: {
    backgroundColor: '#EFF6FF',
    borderColor: '#93C5FD',
    borderWidth: 1,
  },
  recordingActiveBtn: {
    backgroundColor: '#FEE2E2',
  },
  overviewActiveBtn: {
    backgroundColor: '#EFF6FF',
  },
  saveExitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#2563EB',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    marginLeft: 4,
  },
  saveExitText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  inDocSearchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    gap: 10,
    zIndex: 9,
  },
  inDocSearchInput: {
    flex: 1,
    maxWidth: 240,
    height: 32,
    backgroundColor: '#F1F5F9',
    borderRadius: 6,
    paddingHorizontal: 10,
    fontSize: 13,
    color: '#0F172A',
  },
  searchMatchBadgeList: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  searchMatchPill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: '#EFF6FF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  searchMatchPillActive: {
    backgroundColor: '#2563EB',
    borderColor: '#2563EB',
  },
  searchMatchPillText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#1D4ED8',
  },
  searchMatchPillTextActive: {
    color: '#FFFFFF',
  },
  searchNoMatchText: {
    fontSize: 12,
    color: '#94A3B8',
  },
  searchPromptText: {
    fontSize: 12,
    color: '#64748B',
  },
  templateSelectionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    gap: 8,
    zIndex: 9,
  },
  templateSelectionTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
  },
  templateOptionBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    backgroundColor: '#FFFFFF',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  templateOptionBtnActive: {
    backgroundColor: '#2563EB',
    borderColor: '#2563EB',
  },
  templateOptionText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#334155',
  },
  templateOptionTextActive: {
    color: '#FFFFFF',
  },
  handModeNoticeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ECFDF5',
    paddingVertical: 4,
    paddingHorizontal: 12,
    gap: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#A7F3D0',
    zIndex: 9,
  },
  handModeNoticeText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#065F46',
  },
  audioFloatingWrapper: {
    position: 'absolute',
    top: 60,
    left: 20,
    right: 20,
    zIndex: 99,
  },
  workspaceBody: {
    flex: 1,
    flexDirection: 'row',
  },
  thumbnailSidebar: {
    width: 220,
    backgroundColor: '#1E293B',
    borderRightWidth: 1,
    borderRightColor: '#334155',
    padding: 12,
  },
  thumbnailHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#334155',
  },
  thumbnailHeaderText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#F8FAFC',
  },
  thumbnailList: {
    flex: 1,
  },
  thumbnailCard: {
    borderRadius: 8,
    backgroundColor: '#334155',
    padding: 8,
    marginBottom: 10,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  thumbnailCardSelected: {
    borderColor: '#3B82F6',
    backgroundColor: '#1E3A8A',
  },
  thumbnailTouchArea: {
    width: '100%',
  },
  thumbnailMiniPage: {
    height: 110,
    backgroundColor: '#FFFFFF',
    borderRadius: 4,
    padding: 6,
    overflow: 'hidden',
  },
  thumbnailPageContent: {
    fontSize: 8,
    color: '#475569',
    lineHeight: 11,
  },
  thumbnailLabel: {
    fontSize: 11,
    color: '#94A3B8',
    textAlign: 'center',
    marginTop: 6,
    fontWeight: '600',
  },
  thumbnailLabelSelected: {
    color: '#60A5FA',
    fontWeight: '700',
  },
  thumbnailActionsRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 6,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.1)',
  },
  thumbnailActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  thumbnailActionText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#93C5FD',
  },
  addPageThumbnailBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#EFF6FF',
    borderRadius: 8,
    paddingVertical: 10,
    marginTop: 4,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderStyle: 'dashed',
  },
  addPageThumbnailText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2563EB',
  },
  canvasScrollView: {
    flex: 1,
    backgroundColor: '#334155',
  },
  canvasScrollContent: {
    alignItems: 'center',
    paddingTop: 24,
    paddingBottom: 140,
    paddingHorizontal: 16,
  },
  a4PageSheet: {
    width: '100%',
    maxWidth: 720,
    minHeight: 1018,
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    position: 'relative',
    overflow: 'hidden',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0.3,
        shadowRadius: 20,
      },
      android: {
        elevation: 12,
      },
      web: {
        boxShadow: '0 12px 36px rgba(0, 0, 0, 0.28)',
      },
    }),
  },
  pdfPageContent: {
    padding: 48,
  },
  pdfHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 20,
  },
  pdfDocTag: {
    fontSize: 11,
    fontWeight: '800',
    color: '#2563EB',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
  },
  pdfPageTag: {
    fontSize: 11,
    fontWeight: '700',
    color: '#94A3B8',
    letterSpacing: 1.1,
  },
  pdfPageTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: '#0F172A',
    marginBottom: 8,
    lineHeight: 32,
  },
  pdfPageSubtitle: {
    fontSize: 15,
    fontWeight: '600',
    color: '#475569',
    marginBottom: 16,
  },
  pdfDivider: {
    height: 2,
    backgroundColor: '#E2E8F0',
    marginBottom: 24,
  },
  pdfBodyText: {
    fontSize: 15,
    color: '#334155',
    lineHeight: 26,
  },
  floatingToolboxContainer: {
    position: 'absolute',
    bottom: 24,
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 50,
  },
  subShapeToolbox: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
    maxWidth: '95%',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 5,
    gap: 6,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 3 },
        shadowOpacity: 0.15,
        shadowRadius: 8,
      },
      android: {
        elevation: 6,
      },
      web: {
        boxShadow: '0 4px 16px rgba(0, 0, 0, 0.15)',
      },
    }),
  },
  subShapeLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
    marginRight: 2,
  },
  subShapeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: '#F1F5F9',
  },
  subShapeBtnActive: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#3B82F6',
  },
  subShapeBtnText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
  },
  subShapeBtnTextActive: {
    color: '#2563EB',
    fontWeight: '700',
  },
  clearPageFloatingBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FEE2E2',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 18,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#FCA5A5',
    ...Platform.select({
      web: {
        cursor: 'pointer',
      },
    }),
  },
  clearPageFloatingText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#DC2626',
  },
  toolGuideBadgeRed: {
    flexDirection: 'row',
    alignItems: 'center',
    maxWidth: '94%',
    gap: 6,
    backgroundColor: '#FEF2F2',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 16,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#FECACA',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 3,
  },
  toolGuideBadgeRedText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#DC2626',
  },
  toolGuideBadgeBlue: {
    flexDirection: 'row',
    alignItems: 'center',
    maxWidth: '94%',
    gap: 6,
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 16,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 3,
  },
  toolGuideBadgeBlueText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2563EB',
  },
  floatingToolboxPill: {
    flexDirection: 'row',
    alignItems: 'center',
    maxWidth: '95%',
    overflow: 'hidden',
    backgroundColor: '#FFFFFF',
    borderRadius: 30,
    paddingHorizontal: 14,
    paddingVertical: 8,
    gap: 10,
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.25,
        shadowRadius: 16,
      },
      android: {
        elevation: 10,
      },
      web: {
        boxShadow: '0 8px 30px rgba(0, 0, 0, 0.25)',
      },
    }),
  },
  toolBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
  },
  toolBtnActive: {
    backgroundColor: '#2563EB',
  },
  toolBtnActiveGreen: {
    backgroundColor: '#059669',
  },
  toolBtnActiveHighlighter: {
    backgroundColor: '#D97706',
  },
  toolBtnActiveEraser: {
    backgroundColor: '#DC2626',
  },
  toolboxDivider: {
    width: 1,
    height: 22,
    backgroundColor: '#E2E8F0',
  },
  quickColorSlotGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  quickColorSlotCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  quickColorSlotCircleActive: {
    borderColor: '#2563EB',
    transform: [{ scale: 1.15 }],
  },
  quickColorInnerDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
  },
  paletteTriggerBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    marginLeft: 2,
  },
  widthSelectorGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  widthCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
  },
  widthCircleSelected: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1.5,
    borderColor: '#2563EB',
  },
  colorPopover: {
    maxWidth: 340,
    marginBottom: 8,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.2,
        shadowRadius: 12,
      },
      android: {
        elevation: 8,
      },
      web: {
        boxShadow: '0 6px 20px rgba(0, 0, 0, 0.2)',
      },
    }),
  },
  popoverSectionTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
    marginBottom: 5,
  },
  popoverSaveRow: {
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  saveSlotActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#2563EB',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
  },
  saveSlotActionText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  fineAdjustRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  secondaryTrayScroll: {
    marginBottom: 6,
    flexGrow: 0,
  },
  secondaryTrayContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 2,
  },
  secondaryChipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    minHeight: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  secondaryChipActiveGreen: {
    backgroundColor: '#059669',
    borderColor: '#059669',
  },
  secondaryChipActiveBlue: {
    backgroundColor: '#2563EB',
    borderColor: '#1D4ED8',
  },
  secondaryChipActiveRed: {
    backgroundColor: '#DC2626',
    borderColor: '#B91C1C',
  },
  secondaryChipActiveAmber: {
    backgroundColor: '#D97706',
    borderColor: '#B45309',
  },
  secondaryChipActiveIndigo: {
    backgroundColor: '#E0E7FF',
    borderColor: '#818CF8',
  },
  secondaryChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#334155',
  },
  narrowPrimaryBtn: {
    flex: 1,
    minWidth: 44,
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 2,
    paddingVertical: 3,
    gap: 1,
  },
  narrowPrimaryBtnActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#2563EB',
    borderWidth: 1.5,
  },
  narrowPrimaryBtnEraser: {
    backgroundColor: '#DC2626',
    borderColor: '#B91C1C',
  },
  slotTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  narrowPrimaryText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#334155',
  },
  narrowPxText: {
    fontSize: 9,
    fontWeight: '700',
    color: '#64748B',
  },
  paletteRow: {
    flexDirection: 'row',
    gap: 8,
  },
  paletteDot: {
    width: 26,
    height: 26,
    borderRadius: 13,
    justifyContent: 'center',
    alignItems: 'center',
  },
  paletteDotSelected: {
    borderWidth: 2,
    borderColor: '#FFFFFF',
    transform: [{ scale: 1.15 }],
  },
  pageNumberTouchArea: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    backgroundColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  exportModalCard: {
    width: '100%',
    maxHeight: '92%',
    maxWidth: 480,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 22,
    gap: 16,
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0.25,
        shadowRadius: 20,
      },
      android: {
        elevation: 12,
      },
      web: {
        boxShadow: '0 20px 40px rgba(15, 23, 42, 0.25)',
      },
    }),
  },
  exportModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  exportModalTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  exportModalTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#0F172A',
  },
  exportModalSubtitle: {
    fontSize: 13,
    color: '#64748B',
    lineHeight: 18,
  },
  exportOptionsList: {
    gap: 10,
  },
  exportOptionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 14,
    backgroundColor: '#F8FAFC',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  exportOptionIconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  exportOptionTextBox: {
    flex: 1,
    gap: 2,
  },
  exportOptionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1E293B',
  },
  exportOptionDesc: {
    fontSize: 11,
    color: '#64748B',
    lineHeight: 15,
  },
  pageJumpModalCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 20,
    gap: 14,
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.2,
        shadowRadius: 16,
      },
      android: {
        elevation: 10,
      },
      web: {
        boxShadow: '0 16px 36px rgba(15, 23, 42, 0.22)',
      },
    }),
  },
  pageNumberBtnRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  pageQuickBtn: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  pageQuickBtnActive: {
    backgroundColor: '#2563EB',
    borderColor: '#2563EB',
  },
  pageQuickBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#475569',
  },
  pageQuickBtnTextActive: {
    color: '#FFFFFF',
  },
  pageJumpInputRow: {
    flexDirection: 'row',
    gap: 8,
  },
  pageJumpInput: {
    flex: 1,
    height: 42,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 14,
    color: '#0F172A',
  },
  pageJumpSubmitBtn: {
    backgroundColor: '#2563EB',
    paddingHorizontal: 18,
    height: 42,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  pageJumpSubmitText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
  },
  toastBanner: {
    position: 'absolute',
    bottom: 104,
    alignSelf: 'center',
    maxWidth: '92%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(15, 23, 42, 0.92)',
    paddingVertical: 9,
    paddingHorizontal: 16,
    borderRadius: 22,
    zIndex: 99999,
    ...Platform.select({
      web: {
        boxShadow: '0 8px 24px rgba(0, 0, 0, 0.25)',
      },
    }),
  },
  toastText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
  bookmarkBtnActive: {
    backgroundColor: '#FEF3C7',
    borderRadius: 8,
  },
  zoomControlGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    borderRadius: 16,
    paddingHorizontal: 4,
    paddingVertical: 2,
    gap: 2,
    marginRight: 4,
  },
  zoomBtn: {
    padding: 4,
    borderRadius: 12,
  },
  zoomBtnActive: {
    backgroundColor: '#DBEAFE',
  },
  zoomLevelBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  zoomLevelText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  fullscreenFloatingExitBtn: {
    position: 'absolute',
    top: 14,
    right: 14,
    zIndex: 9999,
    backgroundColor: 'rgba(15, 23, 42, 0.88)',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    ...Platform.select({
      web: {
        boxShadow: '0 4px 14px rgba(0,0,0,0.3)',
      },
    }),
  },
  fullscreenFloatingExitText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },
  toolBtnActiveLasso: {
    backgroundColor: '#4F46E5',
    shadowColor: '#4F46E5',
    shadowOpacity: 0.35,
    shadowRadius: 6,
    elevation: 4,
  },
  toolBtnActiveLaser: {
    backgroundColor: '#EF4444',
    shadowColor: '#DC2626',
    shadowOpacity: 0.45,
    shadowRadius: 7,
    elevation: 5,
  },
  autoDeselectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 14,
    backgroundColor: '#F1F5F9',
  },
  autoDeselectBtnActive: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#3B82F6',
  },
  autoDeselectText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
  },
  autoDeselectTextActive: {
    color: '#2563EB',
  },
  overviewFilterRow: {
    flexDirection: 'row',
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  overviewFilterChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
  },
  overviewFilterChipActive: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#3B82F6',
  },
  overviewFilterText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
  },
  overviewFilterTextActive: {
    color: '#2563EB',
    fontWeight: '700',
  },
  thumbnailBookmarkRibbon: {
    position: 'absolute',
    top: 3,
    right: 3,
    zIndex: 5,
  },
  emptyBookmarksBox: {
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  emptyBookmarksText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#64748B',
    marginTop: 6,
  },
  emptyBookmarksSubtext: {
    fontSize: 11,
    color: '#94A3B8',
    textAlign: 'center',
    lineHeight: 16,
  },
  selectionBoxOverlay: {
    position: 'absolute',
    zIndex: 40,
  },
  selectionDashedBorder: {
    ...StyleSheet.absoluteFillObject,
    borderWidth: 1.5,
    borderColor: '#2563EB',
    borderStyle: 'dashed',
    borderRadius: 4,
    backgroundColor: 'rgba(37, 99, 235, 0.05)',
  },
  selectionCornerHandle: {
    position: 'absolute',
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#2563EB',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  selectionFloatingToolbar: {
    position: 'absolute',
    top: -38,
    left: 0,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1E293B',
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 4,
    gap: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 5,
    zIndex: 50,
    minWidth: 190,
  },
  selectionActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  selectionActionText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  selectionCloseBtn: {
    padding: 3,
    borderRadius: 4,
    marginLeft: 2,
  },
  // 1. 야간 모드 버튼 (Top Nav)
  nightModeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  nightModeBtnActive: {
    backgroundColor: '#0F172A',
    borderColor: '#334155',
  },
  nightModeText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  nightModeTextActive: {
    color: '#F59E0B',
  },
  // 2. 야간 모드 PDF 페이지 스타일
  pdfPageContentDark: {
    backgroundColor: '#0F172A',
  },
  pdfDocTagDark: {
    backgroundColor: '#1E293B',
    color: '#94A3B8',
  },
  pdfPageTagDark: {
    backgroundColor: '#1E293B',
    color: '#60A5FA',
  },
  pdfPageTitleDark: {
    color: '#F8FAFC',
  },
  pdfPageSubtitleDark: {
    color: '#94A3B8',
  },
  pdfDividerDark: {
    backgroundColor: '#334155',
  },
  pdfBodyTextDark: {
    color: '#CBD5E1',
  },
  // 3. 스마트 도형 자동 보정 버튼 (Sub Toolbar)
  autoSnapBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  autoSnapBtnActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#93C5FD',
  },
  autoSnapText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
  },
  autoSnapTextActive: {
    color: '#2563EB',
  },
  // 4. Goodnotes / Notewise 시그니처 3-Slot 즐겨찾기 펜 랙
  quickPenPresetGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  penPresetPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 16,
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
  },
  penPresetPillActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#2563EB',
    shadowColor: '#2563EB',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 2,
  },
  penPresetColorDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.1)',
  },
  penPresetWidthText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#64748B',
  },
  penPresetWidthTextActive: {
    color: '#2563EB',
  },
  // 5. 새 페이지 양식/속지 선택 모달 (Goodnotes 스타일)
  templatePickerModalCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 20,
    width: '90%',
    maxWidth: 420,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.2,
    shadowRadius: 20,
    elevation: 10,
  },
  templateChoicesGrid: {
    gap: 8,
    marginTop: 8,
  },
  templateChoiceCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 10,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  templateChoiceEmoji: {
    fontSize: 22,
  },
  templateChoiceName: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
  },
  templateChoiceDesc: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  // 6. 펜 슬롯 커스텀 설정 모달
  presetModalCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 20,
    width: '90%',
    maxWidth: 400,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.2,
    shadowRadius: 20,
    elevation: 10,
  },
  presetSectionLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
    marginBottom: 8,
  },
  presetToolRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  presetToolBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  presetToolBtnActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#2563EB',
  },
  presetToolBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
  },
  presetToolBtnTextActive: {
    color: '#2563EB',
    fontWeight: '700',
  },
  presetWidthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  presetWidthBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  presetWidthBtnActive: {
    backgroundColor: '#2563EB',
    borderColor: '#2563EB',
  },
  presetWidthBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
  },
  presetWidthBtnTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  presetSaveConfirmBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#2563EB',
    paddingVertical: 11,
    borderRadius: 8,
    marginTop: 6,
  },
  presetSaveConfirmText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  // 7. 형광펜만 지우기 버튼 스타일
  eraserHighlighterOnlyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  eraserHighlighterOnlyBtnActive: {
    backgroundColor: '#FEF3C7',
    borderColor: '#F59E0B',
  },
  eraserHighlighterOnlyText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
  },
  eraserHighlighterOnlyTextActive: {
    color: '#D97706',
    fontWeight: '700',
  },
  // 8. 문서 내 단어 검색 네비게이터 바
  searchNavigatorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 6,
    borderLeftWidth: 1,
    borderLeftColor: '#E2E8F0',
  },
  searchTotalCountText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#2563EB',
  },
  searchNavArrowBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#F1F5F9',
    justifyContent: 'center',
    alignItems: 'center',
    ...Platform.select({
      web: { cursor: 'pointer' },
    }),
  },
  // 9. 문서 목차(Outline) 사이드바 섹션
  outlineSectionContainer: {
    padding: 10,
    gap: 8,
  },
  outlineItemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...Platform.select({
      web: { cursor: 'pointer' },
    }),
  },
  outlineItemCardActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#3B82F6',
  },
  outlineItemBadge: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: '#F1F5F9',
  },
  outlineItemBadgeActive: {
    backgroundColor: '#2563EB',
  },
  outlineItemBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  outlineItemBadgeTextActive: {
    color: '#FFFFFF',
  },
  outlineItemTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1E293B',
  },
  outlineItemTitleActive: {
    color: '#2563EB',
  },
  outlineItemSubtitle: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  audioCountBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    backgroundColor: '#2563EB',
    borderRadius: 8,
    minWidth: 15,
    height: 15,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 3,
  },
  audioCountBadgeText: {
    fontSize: 8.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  floatingAudioDock: {
    position: 'absolute',
    top: 54,
    right: 16,
    width: 340,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#93C5FD',
    padding: 10,
    zIndex: 9999,
    ...Platform.select({
      ios: {
        shadowColor: '#1E293B',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.2,
        shadowRadius: 12,
      },
      android: {
        elevation: 8,
      },
      web: {
        boxShadow: '0 8px 24px rgba(15, 23, 42, 0.22)',
      },
    }),
  },
  audioDockHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    marginBottom: 6,
  },
  audioDockHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  audioDockTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1E293B',
  },
  audioDockCloseBtn: {
    padding: 2,
  },
  audioDockScroll: {
    maxHeight: 280,
  },
  // Adobe Acrobat 스타일 PDF 4대 모드 바 (편집/주석 | 페이지 구성 | 병합 | 분할)
  acrobatModeBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
    backgroundColor: '#F8FAFC',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    paddingHorizontal: 14,
    paddingVertical: 7,
    zIndex: 9,
  },
  acrobatTabGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  acrobatTabBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...Platform.select({
      web: { cursor: 'pointer' },
    }),
  },
  acrobatTabBtnActiveBlue: {
    backgroundColor: '#EFF6FF',
    borderColor: '#2563EB',
  },
  acrobatTabBtnActiveGreen: {
    backgroundColor: '#ECFDF5',
    borderColor: '#059669',
  },
  acrobatTabBtnActivePurple: {
    backgroundColor: '#F5F3FF',
    borderColor: '#7C3AED',
  },
  acrobatTabBtnActiveRed: {
    backgroundColor: '#FEF2F2',
    borderColor: '#DC2626',
  },
  acrobatTabText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  acrobatTabTextActiveBlue: {
    color: '#1D4ED8',
    fontWeight: '700',
  },
  acrobatTabTextActiveGreen: {
    color: '#047857',
    fontWeight: '700',
  },
  acrobatTabTextActivePurple: {
    color: '#6D28D9',
    fontWeight: '700',
  },
  acrobatTabTextActiveRed: {
    color: '#B91C1C',
    fontWeight: '700',
  },
  acrobatOpenHubBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    ...Platform.select({
      web: { cursor: 'pointer' },
    }),
  },
  acrobatOpenHubText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#2563EB',
  },
  writingSoundQuickBtnActive: {
    backgroundColor: '#ECFDF5',
    borderColor: '#10B981',
  },
  writingSoundQuickTextActive: {
    color: '#059669',
    fontWeight: '700',
  },
  // 분할 사이드 노트 토글 버튼 (상단 바)
  sideNoteToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...Platform.select({
      web: { cursor: 'pointer' },
    }),
  },
  sideNoteToggleBtnActive: {
    backgroundColor: '#FEF3C7',
    borderColor: '#F59E0B',
  },
  sideNoteToggleText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#475569',
  },
  sideNoteToggleTextActive: {
    color: '#B45309',
  },
  // Acrobat 바 우측 액션 그룹 & 블록 발췌 퀵 버튼
  acrobatRightGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  acrobatSnippetQuickBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FCD34D',
    ...Platform.select({
      web: { cursor: 'pointer' },
    }),
  },
  acrobatSnippetQuickBtnActive: {
    backgroundColor: '#D97706',
    borderColor: '#B45309',
  },
  acrobatSnippetQuickText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#B45309',
  },
  acrobatSnippetQuickTextActive: {
    color: '#FFFFFF',
  },
  // 툴박스 블록 발췌 버튼 활성 & 안내 배지
  toolBtnActiveSnippet: {
    backgroundColor: '#D97706',
  },
  toolGuideBadgeAmber: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FCD34D',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 6,
    marginBottom: 8,
    ...Platform.select({
      web: { boxShadow: '0 4px 12px rgba(217, 119, 6, 0.14)' },
    }),
  },
  toolGuideBadgeAmberText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#92400E',
  },
  // PDF 블록 캡처 확정 오버레이 & 플로팅 액션 바
  snippetOverlayBox: {
    position: 'absolute',
    zIndex: 60,
  },
  snippetDashedFrame: {
    ...StyleSheet.absoluteFillObject,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: '#D97706',
    backgroundColor: 'rgba(245, 158, 11, 0.10)',
    borderRadius: 5,
  },
  snippetCornerDot: {
    position: 'absolute',
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: '#D97706',
  },
  snippetActionBar: {
    position: 'absolute',
    left: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#0F172A',
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 10,
    zIndex: 70,
    ...Platform.select({
      web: {
        boxShadow: '0 8px 24px rgba(15, 23, 42, 0.35)',
        whiteSpace: 'nowrap',
      },
    }),
  },
  snippetActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 6,
    ...Platform.select({
      web: { cursor: 'pointer' },
    }),
  },
  snippetActionBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  snippetCloseBtn: {
    padding: 5,
    borderRadius: 6,
    backgroundColor: 'rgba(255,255,255,0.1)',
    ...Platform.select({
      web: { cursor: 'pointer' },
    }),
  },
  appendNotePickerCard: {
    position: 'absolute',
    left: 0,
    width: 280,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#C4B5FD',
    padding: 8,
    zIndex: 80,
    ...Platform.select({
      web: { boxShadow: '0 10px 28px rgba(15, 23, 42, 0.25)' },
    }),
  },
  appendNotePickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 6,
    marginBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  appendNotePickerTitle: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#4C1D95',
  },
  appendNoteItemBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 8,
    paddingVertical: 7,
    borderRadius: 7,
    borderBottomWidth: 1,
    borderBottomColor: '#F8FAFC',
    ...Platform.select({
      web: { cursor: 'pointer' },
    }),
  },
  appendNoteItemTitle: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: '#1E293B',
  },
  appendNoteItemTag: {
    fontSize: 11,
    fontWeight: '700',
    color: '#7C3AED',
  },
  // Stage 1 + Stage 2 PDF 워크벤치 스타일 (보기 레이아웃, 워터마크, 스탬프, 먹칠, 댓글 핀)
  viewLayoutSwitchPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    borderRadius: 8,
    padding: 2,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  viewLayoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  viewLayoutBtnActive: {
    backgroundColor: '#FFFFFF',
  },
  viewLayoutBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
  },
  viewLayoutBtnTextActive: {
    color: '#1D4ED8',
    fontWeight: '800',
  },
  acrobatToolMiniBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
  },
  acrobatToolMiniBtnActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#93C5FD',
  },
  acrobatToolMiniText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#334155',
  },
  acrobatCmdPaletteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#1E293B',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
  },
  acrobatCmdPaletteText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  canvasScrollContentTwoUp: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'flex-start',
    gap: 22,
  },
  companionPageSheet: {
    borderWidth: 2,
    borderColor: '#60A5FA',
    opacity: 0.96,
  },
  companionFocusBadge: {
    position: 'absolute',
    bottom: 14,
    alignSelf: 'center',
    backgroundColor: 'rgba(30, 41, 59, 0.86)',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 16,
  },
  companionFocusBadgeText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '800',
  },
  pdfHeaderOverlayText: {
    position: 'absolute',
    top: 12,
    left: 28,
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
  },
  pdfFooterOverlayRow: {
    position: 'absolute',
    bottom: 10,
    left: 28,
    right: 28,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  pdfFooterOverlayText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
  },
  pdfFooterOverlayPageNum: {
    fontSize: 11,
    fontWeight: '800',
    color: '#475569',
  },
  pdfWatermarkOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pdfWatermarkText: {
    fontSize: 56,
    fontWeight: '900',
    letterSpacing: 3,
    textAlign: 'center',
    transform: [{ rotate: '-35deg' }],
  },
  pdfStampBadge: {
    position: 'absolute',
    width: 144,
    minHeight: 46,
    backgroundColor: 'rgba(255, 255, 255, 0.90)',
    borderWidth: 2.5,
    borderRadius: 6,
    padding: 3,
    zIndex: 55,
  },
  pdfStampInnerBorder: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 3,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  pdfStampLabel: {
    fontSize: 13.5,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  pdfStampSublabel: {
    fontSize: 8.5,
    fontWeight: '800',
    letterSpacing: 0.8,
    marginTop: 1,
  },
  pdfRedactionBox: {
    position: 'absolute',
    backgroundColor: '#09090B',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 2,
    zIndex: 58,
  },
  pdfRedactionLabel: {
    color: '#94A3B8',
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 1,
  },
  overlayRemoveCircle: {
    position: 'absolute',
    top: -8,
    right: -8,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pdfCommentPin: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#2563EB',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    zIndex: 59,
    ...Platform.select({
      web: {
        cursor: 'pointer',
        boxShadow: '0 4px 12px rgba(37, 99, 235, 0.35)',
      },
    }),
  },
  pdfCommentPinResolved: {
    backgroundColor: '#10B981',
  },
  pdfCommentPinSelected: {
    backgroundColor: '#D97706',
    transform: [{ scale: 1.08 }],
  },
  pdfCommentPinText: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '900',
  },
});


