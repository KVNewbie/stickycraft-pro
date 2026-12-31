import React, { useState, useRef, useMemo, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Alert,
  Modal,
  ActivityIndicator,
  BackHandler,
  Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ArrowLeft,
  Pin,
  Lock,
  Unlock,
  Trash2,
  Mic,
  Palette,
  Check,
  Calendar,
  List,
  Edit3,
  Copy,
  Search,
  Type,
  X,
  Eye,
  Bell,
  Tag,
  Sparkles,
  Folder,
  Archive,
  Smile,
  Layers,
  Plus,
  BookOpen,
  MoreHorizontal,
  Image as ImageIcon,
  ClipboardPaste,
  Heading2,
  CheckSquare,
  Minus,
  Undo2,
  Redo2,
  FileDown,
} from 'lucide-react-native';
import {
  Note,
  NoteColorId,
  NoteImage,
  AudioNote,
  NoteFontSize,
  PaperTemplate,
  DecoStyle,
  PlannerSticker,
  RichTextStyleSpan,
  TextAlignOption,
  TextFontFamilyId,
  ReminderInfo,
  ReviewFlashcard,
  FlashcardReviewRating,
} from '../types/note';
import { NoteCalendarDateBar } from './NoteCalendarDateBar';
import {
  CaretPendingStyle,
  DEFAULT_RECENT_FONTS,
  applyCaretPendingStyleToInsertedText,
  applySpanFormatToRange,
  buildStyledParagraphLines,
  clampCustomFontSize,
  clampLetterSpacing,
  clampLineHeightMultiplier,
  clampParagraphSpacing,
  getEffectiveFontFamilyCss,
  getSelectionFormatState,
  getSelectionLineCount,
  getTextFontOption,
  normalizeRichSpans,
  pushRecentFontFamily,
  spliceTextWithSpans,
  stepFontSize,
} from '../utils/richTextFormatting';
import {
  RichSelectionRange,
  RichTextSurface,
  RichTextSurfaceHandle,
} from './RichTextSurface';
import { FontAndSizePickerPopover } from './FontAndSizePickerPopover';
import { SelectionFormatMiniBar } from './SelectionFormatMiniBar';
import { exportNoteToPdf } from '../utils/pdfExporter';
import { NOTE_COLORS, COLOR_KEYS } from '../constants/colors';
import { useNoteStore } from '../store/useNoteStore';
import { PaperTemplatePattern } from './PaperTemplatePattern';
import { AudioRecordingStudio } from './AudioRecordingStudio';
import { ColorNoteColorMapModal } from './ColorNoteColorMapModal';
import { PlannerStickerModal } from './PlannerStickerModal';
import { ResizableNoteImageCard } from './ResizableNoteImageCard';
import { EditorExitRef, useEditorAutosave } from '../utils/useEditorAutosave';
import { waitForNotesWrite } from '../utils/notePersistence';
import { copyTextToClipboard } from '../utils/textClipboard';
import { useWebEscapeKey } from '../utils/useWebEscapeKey';
import {
  getPrimaryPdfSourceLink,
  getNormalizedExcerptBlocks,
  resolvePdfSourceLink,
} from '../utils/pdfSourceLink';
import {
  applyScopedFindReplace,
  convertTsvOrCsvToMarkdownTable,
  createDecisionHistoryEntry,
  expandQuickSnippetTrigger,
  extractDocumentOutlineHeadings,
  extractInlineMathPreviews,
  findWikiBacklinksForNote,
  moveParagraphAtCursor,
} from '../utils/knowledgeWorkflow';
import {
  evaluateFlashcardReview,
  formatFlashcardNextReviewSchedule,
  getFlashcardsForExcerptBlock,
  resolveFlashcardSourceInfo,
} from '../utils/knowledgeWorkflow';
import { recognizeImageRegionKoreanEnglish } from '../utils/pdfOcrEngine';
import {
  normalizeImagesBatch,
  pickImagesWithReport,
  buildNoteImageFromNormalized,
  extractImageBlobsFromPasteEvent,
  extractImageFilesFromDropEvent,
  readImagesFromClipboardApi,
  copyImageUriToClipboardDetailed,
  renderCroppedImageWithStatus,
  computeCropViewportTransform,
} from '../utils/imageClipboard';

interface ColorNoteTextEditorProps {
  note?: Note | null;
  onClose: () => void;
  exitRef?: EditorExitRef;
}

const FONT_PRESETS: Record<NoteFontSize, { label: string; size: number; lineHeight: number }> = {
  sm: { label: '소', size: 13, lineHeight: 22 },
  base: { label: '보통', size: 16, lineHeight: 28 },
  lg: { label: '크게', size: 20, lineHeight: 34 },
  xl: { label: '특대', size: 26, lineHeight: 42 },
};

const TEMPLATE_OPTIONS: { id: PaperTemplate; label: string }[] = [
  { id: 'lined', label: '줄노트' },
  { id: 'grid', label: '모눈' },
  { id: 'dot', label: '도트' },
  { id: 'cornell', label: '코넬' },
  { id: 'blank', label: '무지' },
  { id: 'dark', label: '칠판' },
];

const DECO_OPTIONS: { id: DecoStyle; label: string }[] = [
  { id: 'tape', label: '테이프' },
  { id: 'pin', label: '압정 핀' },
  { id: 'corner-fold', label: '모서리접기' },
  { id: 'minimal', label: '미니멀' },
];

/**
 * 본문 앞부분의 문단이 추가·삭제될 때 이후 문단에 고정된 이미지의 paragraphIndex 앵커를 보정합니다.
 */
function adjustImageParagraphAnchors(
  prevText: string,
  nextText: string,
  images: NoteImage[]
): NoteImage[] {
  if (!Array.isArray(images) || images.length === 0 || prevText === nextText) return images;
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
  const prevSlice = prevText.slice(prefix, prevSuffix);
  const nextSlice = nextText.slice(prefix, nextSuffix);
  const prevNewlines = (prevSlice.match(/\n/g) || []).length;
  const nextNewlines = (nextSlice.match(/\n/g) || []).length;
  const deltaNewlines = nextNewlines - prevNewlines;
  if (deltaNewlines === 0) return images;

  const editParaIndex = prevText.slice(0, prefix).split('\n').length;
  const nextTotalParas = nextText ? nextText.split('\n').length : 1;
  let changed = false;
  const nextImages = images.map((img) => {
    if (typeof img.paragraphIndex !== 'number' || img.paragraphIndex <= 0) return img;
    if (img.paragraphIndex >= editParaIndex) {
      changed = true;
      return {
        ...img,
        paragraphIndex: Math.max(1, Math.min(nextTotalParas, img.paragraphIndex + deltaNewlines)),
      };
    }
    return img;
  });
  return changed ? nextImages : images;
}

export const ColorNoteTextEditor: React.FC<ColorNoteTextEditorProps> = ({
  note: initialNote,
  onClose,
  exitRef,
}) => {
  const {
    notes,
    boards,
    activeBoardId,
    draftBoardId,
    autoStartVoiceRecording,
    addNote,
    updateNote,
    deleteNote,
    toggleNoteLock,
    toggleArchiveNote,
    openReminderModal,
    openPdfSourceLink,
    openImageViewer,
    updateExcerptBlock,
    removeExcerptBlock,
    reorderExcerptBlocks,
    moveExcerptBlockToPosition,
    relinkExcerptToPdf,
    detachBrokenSourceLink,
    exportCitationSummaryDigest,
    flashcards,
    createFlashcard,
    reviewFlashcard,
    undoFlashcardReview,
    updateFlashcard,
    deleteFlashcard,
    saveNoteVersionSnapshot,
    restoreNoteVersion,
    openEditNoteEditor,
    openPdfNoteAtPage,
    selectedCalendarDate,
    pendingCalendarDate,
    setPendingCalendarDate,
  } = useNoteStore();

  const [noteId, setNoteId] = useState<string>(initialNote?.id || '');
  const noteIdRef = useRef<string>(initialNote?.id || '');
  const liveNote = useMemo(
    () => (noteId ? notes.find((n) => n.id === noteId) || initialNote : initialNote),
    [notes, noteId, initialNote]
  );

  const [reminderDraft, setReminderDraft] = useState<ReminderInfo | undefined>(() => {
    if (initialNote) return initialNote.reminder;
    return pendingCalendarDate
      ? { date: pendingCalendarDate, isCompleted: false, repeat: 'none' }
      : undefined;
  });

  useEffect(() => {
    if (!noteIdRef.current || !liveNote) return;
    setReminderDraft(liveNote.reminder);
  }, [
    liveNote?.id,
    liveNote?.reminder?.date,
    liveNote?.reminder?.time,
    liveNote?.reminder?.repeat,
    liveNote?.reminder?.isCompleted,
    liveNote?.reminder?.pinToStatusBar,
  ]);

  const [title, setTitle] = useState<string>(
    initialNote?.title || (autoStartVoiceRecording ? '음성 녹음 메모' : '')
  );
  const [content, setContent] = useState<string>(initialNote?.content || '');
  const [color, setColor] = useState<NoteColorId>(initialNote?.color || 'yellow');
  const [isPinned, setIsPinned] = useState<boolean>(initialNote?.isPinned || false);
  const [isLocked, setIsLocked] = useState<boolean>(initialNote?.isLocked || false);
  const [images, setImages] = useState<NoteImage[]>(initialNote?.images || []);
  const [selectedImageId, setSelectedImageId] = useState<string | null>(null);
  const lastImageSelectAtRef = useRef<number>(0);
  const selectImageAndBlurText = useCallback((imgId: string | null) => {
    if (imgId) {
      lastImageSelectAtRef.current = Date.now();
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        const activeEl = document.activeElement as HTMLElement | null;
        if (activeEl && activeEl !== document.body && typeof activeEl.blur === 'function') {
          activeEl.blur();
        }
      }
    }
    setSelectedImageId(imgId);
  }, []);
  const [isDragOver, setIsDragOver] = useState<boolean>(false);
  const [audioNotes, setAudioNotes] = useState<AudioNote[]>(initialNote?.audioNotes || []);
  const [boardId, setBoardId] = useState<string>(
    initialNote?.boardId && initialNote.boardId !== 'all'
      ? initialNote.boardId
      : [draftBoardId, activeBoardId, 'ideas'].find(
          (id) => id && id !== 'all' && boards.some((board) => board.id === id)
        ) ?? boards.find((board) => board.id !== 'all')?.id ?? 'all'
  );
  const [tags, setTags] = useState<string[]>(initialNote?.tags || []);
  const [tagInput, setTagInput] = useState<string>('');
  const [stickers, setStickers] = useState<PlannerSticker[]>(initialNote?.stickers || []);
  const [paperTemplate, setPaperTemplate] = useState<PaperTemplate>(
    initialNote?.paperTemplate || 'lined'
  );
  const [decoStyle, setDecoStyle] = useState<DecoStyle>(initialNote?.decoStyle || 'tape');
  const [isMetaPanelOpen, setIsMetaPanelOpen] = useState<boolean>(false);
  const [isStickerModalOpen, setIsStickerModalOpen] = useState<boolean>(false);

  // ColorNote 1:1 읽기 모드 (View) vs 편집 모드 (Edit)
  const [isEditMode, setIsEditMode] = useState<boolean>(
    !initialNote || (!initialNote.title && !initialNote.content)
  );

  // 글자 크기 (소, 보통, 크게, 특대) + 사용자 지정 타이포그래피·서식 스팬
  const [fontSize, setFontSize] = useState<NoteFontSize>(initialNote?.fontSize || 'base');
  const [customFontSize, setCustomFontSize] = useState<number>(
    initialNote?.customFontSize || (FONT_PRESETS[initialNote?.fontSize || 'base']?.size ?? 16)
  );
  const [fontFamily, setFontFamily] = useState<TextFontFamilyId>(
    initialNote?.fontFamily || 'system'
  );
  const [letterSpacing, setLetterSpacing] = useState<number>(
    clampLetterSpacing(initialNote?.letterSpacing ?? 0)
  );
  const [lineHeightMultiplier, setLineHeightMultiplier] = useState<number>(
    clampLineHeightMultiplier(initialNote?.lineHeightMultiplier ?? 1.65)
  );
  const [paragraphSpacing, setParagraphSpacing] = useState<number>(
    clampParagraphSpacing(initialNote?.paragraphSpacing ?? 6)
  );
  const [textAlign, setTextAlign] = useState<TextAlignOption>(initialNote?.textAlign || 'left');
  const [indentLevel, setIndentLevel] = useState<number>(initialNote?.indentLevel || 0);
  const [contentSpans, setContentSpans] = useState<RichTextStyleSpan[]>(
    normalizeRichSpans((initialNote?.content || '').length, initialNote?.contentSpans)
  );
  const [selectionRange, setSelectionRange] = useState<RichSelectionRange>({
    start: 0,
    end: 0,
    rect: null,
  });
  const [isFontPopoverOpen, setIsFontPopoverOpen] = useState<boolean>(false);
  const [recentFonts, setRecentFonts] = useState<TextFontFamilyId[]>(() =>
    pushRecentFontFamily(DEFAULT_RECENT_FONTS, initialNote?.fontFamily || 'system')
  );
  const [isImeComposing, setIsImeComposing] = useState(false);
  const [pendingCaretStyle, setPendingCaretStyle] = useState<CaretPendingStyle | null>(null);

  type NoteEditUndoSnapshot = {
    actionLabel?: string;
    content: string;
    contentSpans: RichTextStyleSpan[];
    fontSize: NoteFontSize;
    customFontSize: number;
    fontFamily: TextFontFamilyId;
    letterSpacing: number;
    lineHeightMultiplier: number;
    paragraphSpacing: number;
    textAlign: TextAlignOption;
    indentLevel: number;
    images: NoteImage[];
  };
  const [undoHistory, setUndoHistory] = useState<NoteEditUndoSnapshot[]>([]);
  const [redoHistory, setRedoHistory] = useState<NoteEditUndoSnapshot[]>([]);
  const lastTextUndoAtRef = useRef<number>(0);

  // 이미지 문단 이동 드래그, 실패 첨부 재시도 & 통합 OCR 검토 패널 상태
  const bodyScrollRef = useRef<ScrollView>(null);
  const stopImageDragRef = useRef<(() => void) | null>(null);
  const [imageDropGuide, setImageDropGuide] = useState<{ x: number; y: number; width: number; label: string } | null>(null);
  useEffect(() => () => stopImageDragRef.current?.(), []);
  const [failedAttachments, setFailedAttachments] = useState<
    Array<{ blob: Blob; name: string; reason: string }>
  >([]);
  const hasShownImageFirstEditHintRef = useRef(false);
  const ocrRequestIdRef = useRef(0);
  const [ocrReviewState, setOcrReviewState] = useState<{
    visible: boolean;
    requestId: number;
    targetImages: NoteImage[];
    activePreviewImgId?: string;
    previewUriMap?: Record<string, string>;
    previewCroppedMap?: Record<string, boolean>;
    scope: 'crop' | 'original';
    status: 'idle' | 'loading' | 'done' | 'empty' | 'error';
    errorReason?: string;
    perImageTexts: Record<string, string>;
    perImageErrors: Record<string, string>;
  } | null>(null);
  const activeOcrImageId = ocrReviewState?.activePreviewImgId;
  const reviewedOcrText = ocrReviewState?.targetImages
    .map((img) => ocrReviewState.perImageTexts[img.id]?.trim())
    .filter(Boolean)
    .join('\n\n') ?? '';

  const closeOcrReview = useCallback(() => {
    ocrRequestIdRef.current += 1;
    setOcrReviewState(null);
  }, []);

  useEffect(() => () => {
    ocrRequestIdRef.current += 1;
  }, []);

  // 본문 내 실시간 검색 & N/M 탐색
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeSearchMatchIndex, setActiveSearchMatchIndex] = useState(0);

  // 복사 / 알림 토스트
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [isColorPickerOpen, setIsColorPickerOpen] = useState(false);
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false);
  const [isVersionPanelOpen, setIsVersionPanelOpen] = useState(false);
  const [showSummaryPreview, setShowSummaryPreview] = useState(false);
  const [excerptRelinkState, setExcerptRelinkState] = useState<{
    blockId: string;
    targetPdfNoteId: string;
    targetPageNumber: number;
  } | null>(null);
  const [lastFlashcardReviewUndo, setLastFlashcardReviewUndo] = useState<{
    cardId: string;
    previousCard: ReviewFlashcard;
    previousBlockReviewedAt?: number;
    newScheduleLabel: string;
  } | null>(null);
  const [flashcardPanelState, setFlashcardPanelState] = useState<{
    blockId: string;
    mode: 'view_existing' | 'create_new' | 'edit_existing';
    editingCardId?: string;
    draftQuestion: string;
    draftAnswer: string;
  } | null>(null);
  const [isRecording, setIsRecording] = useState<boolean>(Boolean(autoStartVoiceRecording));
  const [recordStopRequestCount, setRecordStopRequestCount] = useState<number>(0);
  const [recordingSec, setRecordingSec] = useState<number>(0);

  // 스키마 v2 Phase 3: 구간 찾아바꾸기(110), 개요(104), [[ 링크(166-167), 결정이력(161)
  const [replaceQuery, setReplaceQuery] = useState('');
  const [replaceScope, setReplaceScope] = useState<'all' | 'selection' | 'paragraph'>('all');
  const [isOutlineDrawerOpen, setIsOutlineDrawerOpen] = useState(false);
  const [decisionRationaleDraft, setDecisionRationaleDraft] = useState('');
  const [decisionBeforeDraft, setDecisionBeforeDraft] = useState('');
  const [decisionAfterDraft, setDecisionAfterDraft] = useState('');
  const [isDecisionFormOpen, setIsDecisionFormOpen] = useState(false);
  const [showAllDecisions, setShowAllDecisions] = useState(false);
  const [expandedDecisionIds, setExpandedDecisionIds] = useState<Record<string, boolean>>({});
  const [editorSurfaceWidth, setEditorSurfaceWidth] = useState<number>(360);

  useWebEscapeKey(isFontPopoverOpen, () => setIsFontPopoverOpen(false), { priority: 2 });
  useWebEscapeKey(isMetaPanelOpen, () => setIsMetaPanelOpen(false), { priority: 2 });
  useWebEscapeKey(
    isSearchOpen,
    () => {
      setIsSearchOpen(false);
      setSearchQuery('');
    },
    { priority: 3 }
  );
  useWebEscapeKey(isMoreMenuOpen, () => setIsMoreMenuOpen(false), { priority: 4 });
  useWebEscapeKey(isVersionPanelOpen, () => setIsVersionPanelOpen(false), { priority: 4 });
  useWebEscapeKey(Boolean(flashcardPanelState), () => setFlashcardPanelState(null), { priority: 5 });
  useWebEscapeKey(Boolean(ocrReviewState?.visible), closeOcrReview, { priority: 6 });

  useEffect(() => {
    if (!isRecording) {
      setRecordingSec(0);
      return;
    }
    const iv = setInterval(() => setRecordingSec((s) => s + 1), 1000);
    return () => clearInterval(iv);
  }, [isRecording]);

  const contentInputRef = useRef<RichTextSurfaceHandle>(null);
  const nativeBodyInputRef = useRef<TextInput>(null);
  const isEmptyNewNote = !initialNote || (!initialNote.title?.trim() && !initialNote.content?.trim());

  // 빈 새 메모는 제목이 아닌 본문에 먼저 포커스
  useEffect(() => {
    if (!isEmptyNewNote || !isEditMode || autoStartVoiceRecording) return;
    const timer = setTimeout(() => {
      if (contentInputRef.current) {
        contentInputRef.current.focus();
      } else {
        nativeBodyInputRef.current?.focus();
      }
    }, 30);
    return () => clearTimeout(timer);
  }, [isEmptyNewNote, isEditMode, autoStartVoiceRecording]);

  // 웹 한글 IME 조합 중 미니 서식 막대 보호
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onCompStart = (ev: Event) => {
      const target = ev.target as HTMLElement | null;
      if (target?.closest?.('[data-rich-editor="true"]')) {
        setIsImeComposing(true);
      }
    };
    const onCompEnd = (ev: Event) => {
      const target = ev.target as HTMLElement | null;
      if (target?.closest?.('[data-rich-editor="true"]')) {
        setIsImeComposing(false);
      }
    };
    window.addEventListener('compositionstart', onCompStart, true);
    window.addEventListener('compositionend', onCompEnd, true);
    return () => {
      window.removeEventListener('compositionstart', onCompStart, true);
      window.removeEventListener('compositionend', onCompEnd, true);
    };
  }, []);

  const activeColorConfig = NOTE_COLORS[color] || NOTE_COLORS.yellow;
  const currentFontConfig = FONT_PRESETS[fontSize] || FONT_PRESETS.base;
  const effectiveFontSize = clampCustomFontSize(customFontSize || currentFontConfig.size);
  const effectiveLineHeight = Math.round(effectiveFontSize * lineHeightMultiplier);
  const isDarkTemplate = paperTemplate === 'dark';
  const effectiveTextColor = isDarkTemplate ? '#F8FAFC' : activeColorConfig.text;
  const effectiveMutedColor = isDarkTemplate ? '#94A3B8' : activeColorConfig.textMuted;

  const cloneImagesForUndo = useCallback(
    (list: NoteImage[]): NoteImage[] =>
      list.map((img) => ({
        ...img,
        cropRect: img.cropRect ? { ...img.cropRect } : undefined,
        pins: img.pins ? img.pins.map((p) => ({ ...p })) : undefined,
      })),
    []
  );

  const captureUndoSnapshot = useCallback(
    (actionLabel?: string): NoteEditUndoSnapshot => ({
      actionLabel,
      content,
      contentSpans: contentSpans.map((s) => ({ ...s })),
      fontSize,
      customFontSize: effectiveFontSize,
      fontFamily,
      letterSpacing,
      lineHeightMultiplier,
      paragraphSpacing,
      textAlign,
      indentLevel,
      images: cloneImagesForUndo(images),
    }),
    [
      content,
      contentSpans,
      fontSize,
      effectiveFontSize,
      fontFamily,
      letterSpacing,
      lineHeightMultiplier,
      paragraphSpacing,
      textAlign,
      indentLevel,
      images,
      cloneImagesForUndo,
    ]
  );

  const pushFormattingUndo = useCallback(
    (forceImmediate = true, actionLabel = '본문 편집') => {
      const now = Date.now();
      if (!forceImmediate && now - lastTextUndoAtRef.current <= 900) {
        return;
      }
      lastTextUndoAtRef.current = forceImmediate ? 0 : now;
      const snap = captureUndoSnapshot(actionLabel);
      setUndoHistory((prev) => [...prev.slice(-29), snap]);
      setRedoHistory([]);
    },
    [captureUndoSnapshot]
  );

  const applyUndoSnapshot = useCallback(
    (snap: NoteEditUndoSnapshot) => {
      setContent(snap.content);
      setContentSpans(snap.contentSpans);
      setFontSize(snap.fontSize);
      setCustomFontSize(snap.customFontSize);
      setFontFamily(snap.fontFamily);
      setLetterSpacing(snap.letterSpacing);
      setLineHeightMultiplier(snap.lineHeightMultiplier);
      setParagraphSpacing(snap.paragraphSpacing);
      setTextAlign(snap.textAlign);
      setIndentLevel(snap.indentLevel);
      setImages(cloneImagesForUndo(snap.images));
    },
    [cloneImagesForUndo]
  );

  const handleNoteUndo = useCallback(() => {
    if (undoHistory.length === 0) return;
    const prev = undoHistory[undoHistory.length - 1];
    const current = captureUndoSnapshot(prev.actionLabel);
    setUndoHistory((h) => h.slice(0, -1));
    setRedoHistory((h) => [...h.slice(-29), current]);
    applyUndoSnapshot(prev);
    if (prev.actionLabel) {
      setToastMessage(`↩ 실행 취소: ${prev.actionLabel}`);
      setTimeout(() => setToastMessage(null), 1800);
    }
  }, [undoHistory, captureUndoSnapshot, applyUndoSnapshot]);

  const handleNoteRedo = useCallback(() => {
    if (redoHistory.length === 0) return;
    const next = redoHistory[redoHistory.length - 1];
    const current = captureUndoSnapshot(next.actionLabel);
    setRedoHistory((h) => h.slice(0, -1));
    setUndoHistory((h) => [...h.slice(-29), current]);
    applyUndoSnapshot(next);
  }, [redoHistory, captureUndoSnapshot, applyUndoSnapshot]);

  const handleNoteUndoRef = useRef(handleNoteUndo);
  handleNoteUndoRef.current = handleNoteUndo;
  const handleNoteRedoRef = useRef(handleNoteRedo);
  handleNoteRedoRef.current = handleNoteRedo;

  const applySelectionFormat = useCallback(
    (patch: { toggleBold?: boolean; toggleUnderline?: boolean; color?: string | null }) => {
      if (isImeComposing) {
        setToastMessage('한글 조합 중입니다. 글자 완성 후 서식이 적용됩니다.');
        setTimeout(() => setToastMessage(null), 1600);
        return;
      }
      const sel =
        selectionRange.end > selectionRange.start
          ? { start: selectionRange.start, end: selectionRange.end }
          : contentInputRef.current?.getSelection() || { start: 0, end: 0 };
      if (sel.end <= sel.start) {
        // 커서 위치(선택 없음) -> 다음 입력 텍스트 서식 토글
        setPendingCaretStyle((prev) => {
          const next: CaretPendingStyle = { ...(prev || {}) };
          if (patch.toggleBold) next.bold = !prev?.bold;
          if (patch.toggleUnderline) next.underline = !prev?.underline;
          if (patch.color !== undefined) next.color = patch.color || undefined;
          return next.bold || next.underline || next.color ? next : null;
        });
        return;
      }
      pushFormattingUndo(true, '선택 서식 적용');
      const nextSpans = applySpanFormatToRange(content, contentSpans, sel, patch);
      setContentSpans(nextSpans);
      contentInputRef.current?.restoreSelection({ start: sel.start, end: sel.end });
    },
    [selectionRange, content, contentSpans, pushFormattingUndo, isImeComposing]
  );

  const handleAddTag = () => {
    const cleaned = tagInput.trim().replace(/^#/, '');
    if (!cleaned) return;
    if (!tags.includes(cleaned)) {
      const nextTags = [...tags, cleaned];
      setTags(nextTags);
      if (noteIdRef.current) updateNote(noteIdRef.current, { tags: nextTags });
    }
    setTagInput('');
  };

  const handleRemoveTag = (tagToRemove: string) => {
    const nextTags = tags.filter((t) => t !== tagToRemove);
    setTags(nextTags);
    if (noteIdRef.current) updateNote(noteIdRef.current, { tags: nextTags });
  };

  // 실시간 자동 저장 스냅샷 (400ms 디바운스 + 백그라운드/언마운트/뒤로 가기 즉시 flush)
  const autosaveSnapshot = useMemo(() => {
    const hasContent =
      Boolean(title.trim()) ||
      Boolean(content.trim()) ||
      images.length > 0 ||
      audioNotes.length > 0 ||
      stickers.length > 0;
    if (!noteIdRef.current && !hasContent) return null;
    return {
      title: title.trim(),
      content,
      contentSpans,
      images,
      color,
      decoStyle,
      tags,
      stickers,
      boardId,
      paperTemplate,
      isPinned,
      isLocked,
      reminder: reminderDraft,
      audioNotes,
      fontSize,
      customFontSize: effectiveFontSize,
      fontFamily,
      letterSpacing,
      lineHeightMultiplier,
      paragraphSpacing,
      textAlign,
      indentLevel,
    };
  }, [
    title,
    content,
    contentSpans,
    images,
    color,
    decoStyle,
    tags,
    stickers,
    boardId,
    paperTemplate,
    isPinned,
    isLocked,
    reminderDraft,
    audioNotes,
    fontSize,
    effectiveFontSize,
    fontFamily,
    letterSpacing,
    lineHeightMultiplier,
    paragraphSpacing,
    textAlign,
    indentLevel,
  ]);

  const writeAutosave = useCallback(
    async (snap: NonNullable<typeof autosaveSnapshot>) => {
      if (noteIdRef.current) {
        updateNote(noteIdRef.current, {
          ...snap,
          noteType: 'text',
          editorMode: 'text',
        });
      } else {
        const createdId = addNote({
          ...snap,
          checklist: [],
          noteType: 'text',
          editorMode: 'text',
        }, snap.boardId);
        noteIdRef.current = createdId;
        setNoteId(createdId);
      }
      await waitForNotesWrite();
    },
    [addNote, updateNote]
  );

  const {
    flush: flushAutosave,
    cancelPending: cancelAutosave,
    close: handleSaveAndExit,
    status: autosaveStatus,
    label: autosaveLabel,
  } = useEditorAutosave(autosaveSnapshot, writeAutosave, onClose, exitRef);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 2600);
  }, []);

  const handleRequestCloseWithAutosave = useCallback(async () => {
    if (isRecording) {
      setRecordStopRequestCount((c) => c + 1);
      showToast('🎙️ 녹음을 안전하게 중지하고 있습니다. 저장 확인 후 닫아 주세요.');
      return false;
    }
    const savedSelection =
      selectionRange.end >= selectionRange.start
        ? { start: selectionRange.start, end: selectionRange.end }
        : null;
    const ok = await flushAutosave();
    if (!ok) {
      showToast('⚠️ 저장 실패 · 다시 시도 (초안과 선택 영역이 그대로 유지됩니다)');
      if (savedSelection && isEditMode) {
        contentInputRef.current?.restoreSelection(savedSelection);
      }
      return false;
    }
    onClose();
    return true;
  }, [flushAutosave, onClose, showToast, selectionRange, isEditMode, isRecording]);

  const handleSaveAndExitRef = useRef(handleRequestCloseWithAutosave);
  handleSaveAndExitRef.current = handleRequestCloseWithAutosave;

  useWebEscapeKey(
    true,
    () => {
      void handleSaveAndExitRef.current();
    },
    { priority: 1 }
  );

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (ocrReviewState?.visible) {
        closeOcrReview();
        return true;
      }
      if (flashcardPanelState) {
        setFlashcardPanelState(null);
        return true;
      }
      if (isVersionPanelOpen) {
        setIsVersionPanelOpen(false);
        return true;
      }
      if (isMoreMenuOpen) {
        setIsMoreMenuOpen(false);
        return true;
      }
      if (isSearchOpen) {
        setIsSearchOpen(false);
        setSearchQuery('');
        return true;
      }
      if (isMetaPanelOpen) {
        setIsMetaPanelOpen(false);
        return true;
      }
      if (isFontPopoverOpen) {
        setIsFontPopoverOpen(false);
        return true;
      }
      void handleSaveAndExitRef.current();
      return true;
    });
    return () => sub.remove();
  }, [
    ocrReviewState?.visible,
    closeOcrReview,
    flashcardPanelState,
    isVersionPanelOpen,
    isMoreMenuOpen,
    isSearchOpen,
    isMetaPanelOpen,
    isFontPopoverOpen,
  ]);

  const handleSelectFontFamily = useCallback(
    (nextFont: TextFontFamilyId) => {
      pushFormattingUndo(true, '글꼴 변경');
      setFontFamily(nextFont);
      setRecentFonts((prev) => pushRecentFontFamily(prev, nextFont));
    },
    [pushFormattingUndo]
  );

  // 이미지 첨부 / 클립보드 붙여넣기 / 드롭 공통 처리 (성공 건수 + 실패 파일명 보고 + 재시도 + 첫 편집 힌트)
  const appendBlobsAsImages = useCallback(
    async (blobs: Array<Blob | File>, sourceLabel: string) => {
      if (!blobs.length) return;
      const batch = await normalizeImagesBatch(blobs, {
        maxWidth: 260,
        maxHeight: 220,
      });
      const added = batch.added.map((item) => buildNoteImageFromNormalized(item.image));
      setFailedAttachments(batch.failed);

      if (added.length === 0) {
        const failedNamesStr = batch.failed.map((f) => f.name).join(', ');
        showToast(
          failedNamesStr
            ? `⚠️ 이미지를 불러오지 못했습니다 (${failedNamesStr}). 실패 파일만 다시 시도할 수 있습니다.`
            : '이미지를 불러오지 못했습니다. PNG/JPG 이미지인지 확인해 주세요.'
        );
        return;
      }

      pushFormattingUndo(true, '이미지 추가');
      setImages((prev) => [...prev, ...added]);
      selectImageAndBlurText(added[added.length - 1].id);
      setIsEditMode(true);

      const failedSummary =
        batch.failed.length > 0
          ? ` · 실패 ${batch.failed.length}건(${batch.failed.map((f) => f.name).join(', ')})`
          : '';
      if (!hasShownImageFirstEditHintRef.current) {
        hasShownImageFirstEditHintRef.current = true;
        showToast(
          `🖼️ ${sourceLabel} ${added.length}장 추가${failedSummary} · 모서리=비율 조절, 변=가로/세로, 자르기·마커·OCR 가능`
        );
      } else {
        showToast(`🖼️ ${sourceLabel} ${added.length}장 추가됨${failedSummary}`);
      }
    },
    [pushFormattingUndo, selectImageAndBlurText, showToast]
  );

  const handleRetryFailedAttachments = useCallback(async () => {
    if (failedAttachments.length === 0) return;
    const retryBlobs = failedAttachments.map((f) => f.blob);
    await appendBlobsAsImages(retryBlobs, '실패 파일 재시도');
  }, [failedAttachments, appendBlobsAsImages]);

  const handlePickDeviceImages = useCallback(async () => {
    const picked = await pickImagesWithReport({ maxWidth: 260, maxHeight: 220 });
    if (picked.errorMessage) {
      showToast(`⚠️ ${picked.errorMessage}`);
      return;
    }
    if (picked.failedFiles.length > 0) {
      setFailedAttachments(
        picked.failedFiles.map((file, idx) => ({
          blob: file,
          name: picked.failedNames[idx] || file.name || `파일_${idx + 1}`,
          reason: '이미지 변환 실패',
        }))
      );
    } else if (picked.failedNames.length === 0) {
      setFailedAttachments([]);
    }
    if (picked.added.length === 0) {
      if (picked.failedNames.length > 0) {
        showToast(`⚠️ 불러오기 실패 (${picked.failedNames.join(', ')})`);
      }
      return;
    }
    pushFormattingUndo(true, '이미지 추가');
    const added = picked.added.map((norm) => buildNoteImageFromNormalized(norm));
    setImages((prev) => [...prev, ...added]);
    selectImageAndBlurText(added[added.length - 1].id);
    setIsEditMode(true);
    const failedSuffix =
      picked.failedNames.length > 0
        ? ` · 실패 ${picked.failedNames.length}건(${picked.failedNames.join(', ')})`
        : '';
    if (!hasShownImageFirstEditHintRef.current) {
      hasShownImageFirstEditHintRef.current = true;
      showToast(
        `🖼️ ${added.length}장 추가됨${failedSuffix} · 모서리 드래그=비율, 변=가로/세로, 자르기·마커·OCR 지원`
      );
    } else {
      showToast(`🖼️ 이미지 ${added.length}장 추가됨${failedSuffix}`);
    }
  }, [pushFormattingUndo, selectImageAndBlurText, showToast]);

  const handlePasteFromClipboardButton = useCallback(async () => {
    const { blobs, errorMessage } = await readImagesFromClipboardApi();
    if (errorMessage) {
      showToast(errorMessage);
      return;
    }
    await appendBlobsAsImages(blobs, '클립보드 이미지');
  }, [appendBlobsAsImages, showToast]);

  const handleUpdateImage = useCallback((imgId: string, partial: Partial<NoteImage>) => {
    setImages((prev) => prev.map((img) => (img.id === imgId ? { ...img, ...partial } : img)));
  }, []);

  const handleRemoveImage = useCallback(
    (imgId: string) => {
      pushFormattingUndo(true, '이미지 삭제');
      setImages((prev) => prev.filter((img) => img.id !== imgId));
      setSelectedImageId((prev) => (prev === imgId ? null : prev));
      showToast('🗑️ 이미지를 삭제했습니다');
    },
    [pushFormattingUndo, showToast]
  );

  const handleMoveImage = useCallback(
    (imgId: string, direction: 'up' | 'down') => {
      const idx = images.findIndex((i) => i.id === imgId);
      if (idx === -1) return;
      const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
      const paraList = content ? content.split('\n') : [];
      const curPara = images[idx].paragraphIndex;
      if (targetIdx >= 0 && targetIdx < images.length) {
        pushFormattingUndo(true, '이미지 순서 이동');
        const reordered = [...images];
        const [moved] = reordered.splice(idx, 1);
        reordered.splice(targetIdx, 0, moved);
        setImages(reordered);
        return;
      }
      // 첫/마지막 이미지일 경우 문단 anchor 인덱스 위/아래 이동
      if (paraList.length > 0) {
        const nextPara =
          direction === 'up'
            ? typeof curPara === 'number'
              ? Math.max(0, curPara - 1)
              : paraList.length
            : typeof curPara === 'number'
            ? Math.min(paraList.length, curPara + 1)
            : 1;
        if (nextPara !== curPara) {
          pushFormattingUndo(true, '이미지 문단 이동');
          setImages((prev) =>
            prev.map((img) => (img.id === imgId ? { ...img, paragraphIndex: nextPara } : img))
          );
        }
      }
    },
    [images, content, pushFormattingUndo]
  );

  const runUnifiedOcrForImages = useCallback(
    async (targetImages: NoteImage[], scope: 'crop' | 'original') => {
      if (targetImages.length === 0) return;
      const requestId = ++ocrRequestIdRef.current;
      setOcrReviewState({
        visible: true,
        requestId,
        targetImages,
        activePreviewImgId: targetImages[0]?.id,
        previewUriMap: {},
        previewCroppedMap: {},
        scope,
        status: 'loading',
        errorReason: undefined,
        perImageTexts: {},
        perImageErrors: {},
      });

      try {
        const perTexts: Record<string, string> = {};
        const perImageErrors: Record<string, string> = {};
        const previewUriMap: Record<string, string> = {};
        const previewCroppedMap: Record<string, boolean> = {};
        for (const img of targetImages) {
          if (ocrRequestIdRef.current !== requestId) return;
          const targetRes =
            scope === 'crop' && img.cropRect
              ? await renderCroppedImageWithStatus(img.uri, img.cropRect)
              : { uri: img.uri, croppedApplied: true };
          if (ocrRequestIdRef.current !== requestId) return;
          previewUriMap[img.id] = targetRes.uri;
          previewCroppedMap[img.id] = targetRes.croppedApplied;
          if (!targetRes.croppedApplied) {
            perImageErrors[img.id] = '자른 영역을 읽을 수 없습니다. 원본 전체를 선택하거나 다시 시도하세요.';
            continue;
          }
          const res = await recognizeImageRegionKoreanEnglish({
            imageUri: targetRes.uri,
            captionOrHintText: img.caption || img.altText || title,
            language: 'ko+en',
            singleColumn: true,
          });
          if (ocrRequestIdRef.current !== requestId) return;
          if (res.errorReason) perImageErrors[img.id] = res.errorReason;
          const txt = (res.extractedText || '').trim();
          if (txt) {
            perTexts[img.id] = txt;
          }
        }

        const hasText = Object.keys(perTexts).length > 0;
        setOcrReviewState((prev) =>
          prev?.requestId === requestId
            ? {
                ...prev,
                previewUriMap,
                previewCroppedMap,
                status: hasText ? 'done' : Object.keys(perImageErrors).length ? 'error' : 'empty',
                perImageTexts: perTexts,
                perImageErrors,
              }
            : prev
        );
      } catch (err: any) {
        setOcrReviewState((prev) =>
          prev?.requestId === requestId
            ? {
                ...prev,
                status: 'error',
                errorReason: err?.message || '이미지 글자 인식 중 오류가 발생했습니다.',
              }
            : prev
        );
      }
    },
    [title]
  );

  const handleStartDragMoveImage = useCallback(
    (imgId: string, e: MouseEvent) => {
      if (Platform.OS !== 'web' || typeof window === 'undefined') return;
      const scroller = bodyScrollRef.current?.getScrollableNode();
      const movingImage = images.find((img) => img.id === imgId);
      if (!(scroller instanceof HTMLElement) || !movingImage || movingImage.isPositionLocked || e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();
      stopImageDragRef.current?.();

      const cards = Array.from(scroller.querySelectorAll<HTMLElement>('[data-testid="note-image-drop-target"]'));
      const paragraphs = content
        ? Array.from(scroller.querySelectorAll<HTMLElement>('[data-rich-editor="true"] > div'))
        : [];
      const targets = [
        ...cards.map((node, idx) => ({
          node, edge: 'top' as const, imageIndex: idx, paragraphIndex: 0, label: `첨부 순서 ${idx + 1}`,
        })),
        ...(cards.length ? [{
          node: cards[cards.length - 1], edge: 'bottom' as const, imageIndex: cards.length,
          paragraphIndex: 0, label: '첨부 목록 맨 뒤',
        }] : []),
        ...paragraphs.map((node, idx) => ({
          node, edge: 'bottom' as const, imageIndex: null, paragraphIndex: idx + 1, label: `문단 ${idx + 1} 뒤`,
        })),
      ];
      let pointerY = e.clientY;
      let pointerX = e.clientX;
      let hasMoved = false;
      let frameId = 0;
      let activeTarget: (typeof targets)[number] | undefined;

      const updateGuide = () => {
        const viewport = scroller.getBoundingClientRect();
        activeTarget = undefined;
        let closestDistance = Infinity;
        let guide: typeof imageDropGuide = null;
        if (hasMoved && pointerX >= viewport.left && pointerX <= viewport.right &&
          pointerY >= viewport.top && pointerY <= viewport.bottom) {
          if (pointerY < viewport.top + 48) scroller.scrollTop -= 8;
          else if (pointerY > viewport.bottom - 48) scroller.scrollTop += 8;
          for (const target of targets) {
            const rect = target.node.getBoundingClientRect();
            const y = rect[target.edge];
            const distance = Math.abs(y - pointerY);
            if (y < viewport.top || y > viewport.bottom || distance >= closestDistance) continue;
            closestDistance = distance;
            activeTarget = target;
            guide = { x: rect.left, y, width: rect.width, label: target.label };
          }
        }
        setImageDropGuide((prev) =>
          prev?.x === guide?.x && prev?.y === guide?.y && prev?.label === guide?.label &&
            prev?.width === guide?.width ? prev : guide
        );
        frameId = window.requestAnimationFrame(updateGuide);
      };
      const onMove = (event: MouseEvent) => {
        pointerX = event.clientX;
        pointerY = event.clientY;
        hasMoved ||= Math.hypot(pointerX - e.clientX, pointerY - e.clientY) >= 5;
      };
      const stop = () => {
        window.cancelAnimationFrame(frameId);
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        window.removeEventListener('blur', cancel);
        stopImageDragRef.current = null;
      };
      const cancel = () => {
        stop();
        setImageDropGuide(null);
      };
      const onUp = () => {
        cancel();
        if (!activeTarget) return;
        const imageIndex = images.indexOf(movingImage);
        const destination = activeTarget.imageIndex;
        const reordered = [...images];
        reordered.splice(imageIndex, 1);
        const insertAt = destination === null
          ? imageIndex
          : destination > imageIndex ? destination - 1 : destination;
        if (insertAt === imageIndex && activeTarget.paragraphIndex === (movingImage.paragraphIndex ?? 0)) return;
        reordered.splice(insertAt, 0, { ...movingImage, paragraphIndex: activeTarget.paragraphIndex });
        pushFormattingUndo(true, '이미지 위치 변경');
        setImages(reordered);
        showToast(`이미지를 ${activeTarget.label}(으)로 이동했습니다`);
      };
      stopImageDragRef.current = stop;
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      window.addEventListener('blur', cancel);
      frameId = window.requestAnimationFrame(updateGuide);
    },
    [images, content, pushFormattingUndo, showToast]
  );

  // 웹 Ctrl+V 이미지 붙여넣기, 드래그 앤 드롭, Ctrl+S 저장, Ctrl+F 본문 검색
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;

    const handlePaste = (e: ClipboardEvent) => {
      const blobs = extractImageBlobsFromPasteEvent(e);
      if (blobs.length > 0) {
        e.preventDefault();
        void appendBlobsAsImages(blobs, '클립보드 이미지');
      }
    };

    const handleDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes('Files')) {
        e.preventDefault();
        setIsDragOver(true);
      }
    };

    const handleDragLeave = (e: DragEvent) => {
      if (e.relatedTarget === null) {
        setIsDragOver(false);
      }
    };

    const handleDrop = (e: DragEvent) => {
      const files = extractImageFilesFromDropEvent(e);
      setIsDragOver(false);
      if (files.length > 0) {
        e.preventDefault();
        void appendBlobsAsImages(files, '드롭 이미지');
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void flushAutosave().then((ok) => {
          showToast(
            ok
              ? '✓ 저장되었습니다'
              : '⚠️ 저장에 실패했습니다. [저장 실패 · 다시 시도]를 눌러 다시 저장하세요.'
          );
        });
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setIsSearchOpen(true);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        const target = e.target as HTMLElement | null;
        if (target?.closest?.('[data-rich-editor="true"]')) {
          e.preventDefault();
          if (e.shiftKey) {
            handleNoteRedoRef.current();
          } else {
            handleNoteUndoRef.current();
          }
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        const target = e.target as HTMLElement | null;
        if (target?.closest?.('[data-rich-editor="true"]')) {
          e.preventDefault();
          handleNoteRedoRef.current();
        }
      }
    };

    window.addEventListener('paste', handlePaste);
    window.addEventListener('dragover', handleDragOver);
    window.addEventListener('dragleave', handleDragLeave);
    window.addEventListener('drop', handleDrop);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('paste', handlePaste);
      window.removeEventListener('dragover', handleDragOver);
      window.removeEventListener('dragleave', handleDragLeave);
      window.removeEventListener('drop', handleDrop);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [appendBlobsAsImages, flushAutosave, showToast]);

  // 클립보드 전체 복사 (웹·Android·iOS 실제 클립보드 반영 여부 검증)
  const handleCopyAll = async () => {
    const fullText = (title ? title + '\n\n' : '') + content;
    if (!fullText.trim()) {
      showToast('복사할 내용이 없습니다');
      return;
    }
    const copied = await copyTextToClipboard(fullText);
    if (copied) {
      showToast('📋 전체 내용이 클립보드에 복사되었습니다');
    } else {
      showToast('⚠️ 클립보드에 복사하지 못했습니다. 권한을 확인해 주세요.');
    }
  };

  // 글자 크기 순환 토글 (소 -> 보통 -> 크게 -> 특대)
  const handleCycleFontSize = () => {
    pushFormattingUndo(true);
    const order: NoteFontSize[] = ['sm', 'base', 'lg', 'xl'];
    const next = order[(order.indexOf(fontSize) + 1) % order.length];
    const nextPx = FONT_PRESETS[next].size;
    setFontSize(next);
    setCustomFontSize(nextPx);
    if (noteIdRef.current) {
      updateNote(noteIdRef.current, { fontSize: next, customFontSize: nextPx });
    }
    showToast(`🔤 글자 크기: ${FONT_PRESETS[next].label} (${nextPx}px) • 줄간격 자동 동기화`);
  };

  // 오늘 날짜 / 녹음 경과 타임스탬프 삽입 헬퍼 (강의 녹음 중이면 [🎙 02:15] 자동 삽입)
  const handleInsertDate = () => {
    pushFormattingUndo(true);
    if (isRecording) {
      const mm = Math.floor(recordingSec / 60).toString().padStart(2, '0');
      const ss = (recordingSec % 60).toString().padStart(2, '0');
      const stamp = `[🎙 ${mm}:${ss}] `;
      setContent((prev) => (prev ? `${prev}\n${stamp}` : stamp));
      showToast(`🎙️ 녹음 타임스탬프 ${mm}:${ss} 삽입됨`);
      return;
    }
    const now = new Date();
    const dateStr = `[${now.getFullYear()}.${now.getMonth() + 1}.${now.getDate()} ${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}] `;
    setContent((prev) => (prev ? prev + '\n' + dateStr : dateStr));
  };

  // 불릿 목록 삽입 헬퍼
  const handleInsertBullet = () => {
    pushFormattingUndo(true);
    setContent((prev) => (prev ? prev + '\n• ' : '• '));
  };

  // 수업·강의 필기용 소제목(##) / 체크박스(☐) / 구분선 삽입 헬퍼
  const handleInsertHeading = () => {
    pushFormattingUndo(true);
    setContent((prev) => (prev ? prev + '\n\n## ' : '## '));
  };

  const handleInsertCheckbox = () => {
    pushFormattingUndo(true);
    setContent((prev) => (prev ? prev + '\n☐ ' : '☐ '));
  };

  const handleInsertDivider = () => {
    pushFormattingUndo(true);
    setContent((prev) => (prev ? prev + '\n────────────\n' : '────────────\n'));
  };

  // 단어 & 글자 수 계산
  const charCount = content.length;
  const wordCount = content.trim() ? content.trim().split(/\s+/).length : 0;
  const currentBoardName = useMemo(() => {
    const found = boards.find((b) => b.id === boardId);
    return found ? found.name : '내 메모';
  }, [boards, boardId]);

  // 본문 검색 매치 목록 & N / M 탐색
  const searchMatches = useMemo(() => {
    const qRaw = searchQuery.trim();
    if (!qRaw || !content) return [] as Array<{ start: number; end: number }>;
    const q = qRaw.toLowerCase();
    const lower = content.toLowerCase();
    const matches: Array<{ start: number; end: number }> = [];
    let pos = 0;
    while ((pos = lower.indexOf(q, pos)) !== -1) {
      matches.push({ start: pos, end: pos + q.length });
      pos += Math.max(1, q.length);
    }
    return matches;
  }, [content, searchQuery]);
  const searchMatchCount = searchMatches.length;

  useEffect(() => {
    if (searchMatches.length === 0) {
      setActiveSearchMatchIndex(0);
    } else if (activeSearchMatchIndex >= searchMatches.length) {
      setActiveSearchMatchIndex(0);
    }
  }, [searchMatches.length, activeSearchMatchIndex]);

  const navigateSearchMatch = useCallback(
    (delta: -1 | 1) => {
      if (searchMatches.length === 0) return;
      const nextIdx = (activeSearchMatchIndex + delta + searchMatches.length) % searchMatches.length;
      setActiveSearchMatchIndex(nextIdx);
      const target = searchMatches[nextIdx];
      if (!target) return;
      if (isEditMode) {
        contentInputRef.current?.restoreSelection(target);
      } else {
        setIsEditMode(true);
        setTimeout(() => {
          contentInputRef.current?.restoreSelection(target);
        }, 40);
      }
    },
    [searchMatches, activeSearchMatchIndex, isEditMode]
  );

  const scopedReplacePreviewCount = useMemo(() => {
    if (!searchQuery) return 0;
    const res = applyScopedFindReplace({
      content,
      findText: searchQuery,
      replaceText: replaceQuery,
      scope: replaceScope,
      selection: selectionRange,
    });
    return res.replacedCount;
  }, [content, searchQuery, replaceQuery, replaceScope, selectionRange]);

  const primarySourceLink = getPrimaryPdfSourceLink(liveNote);
  const resolvedSourceLink = useMemo(
    () => (primarySourceLink ? resolvePdfSourceLink(notes, primarySourceLink) : null),
    [notes, primarySourceLink]
  );

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: isDarkTemplate ? '#1E293B' : activeColorConfig.bg }]}>
      {/* Paper Template Background (폰트 lineHeight와 1:1 줄간격 자동 동기화) */}
      <View style={StyleSheet.absoluteFillObject} pointerEvents="none">
        <PaperTemplatePattern
          template={paperTemplate}
          colorHex={effectiveMutedColor}
          lineSpacing={effectiveLineHeight}
        />
      </View>

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.keyboardContainer}
      >
        {/* Top Header Bar (ColorNote Signature Top Bar) */}
        <View style={[styles.headerBar, { borderBottomColor: activeColorConfig.cardBorder, backgroundColor: isDarkTemplate ? 'rgba(15,23,42,0.75)' : 'rgba(255,255,255,0.4)' }]}>
          {/* Back & Auto-save button */}
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => handleRequestCloseWithAutosave()}
            accessibilityRole="button"
            accessibilityLabel="저장 후 돌아가기"
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <ArrowLeft size={22} color={effectiveTextColor} />
          </TouchableOpacity>

          {/* Title Field (Editable in Edit Mode, Label in View Mode) */}
          {isEditMode ? (
            <TextInput
              style={[
                styles.headerTitleInput,
                { color: effectiveTextColor },
                Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : null,
              ]}
              placeholder="제목 없음"
              placeholderTextColor={effectiveMutedColor}
              value={title}
              onChangeText={setTitle}
              maxLength={100}
            />
          ) : (
            <TouchableOpacity
              style={styles.headerTitleReadWrap}
              onPress={() => setIsEditMode(true)}
            >
              <Text
                style={[styles.headerTitleText, { color: effectiveTextColor }]}
                numberOfLines={1}
              >
                {title || '제목 없음'}
              </Text>
            </TouchableOpacity>
          )}

          {/* 실시간 자동 저장 상태 표시 ('저장 중…' / '저장됨' / '저장 실패 · 다시 시도') */}
          {Boolean(autosaveLabel) && (
            <TouchableOpacity
              activeOpacity={autosaveStatus === 'error' ? 0.7 : 1}
              disabled={autosaveStatus !== 'error'}
              onPress={() => {
                void flushAutosave().then((ok) => {
                  showToast(
                    ok
                      ? '✓ 저장되었습니다'
                      : '⚠️ 저장에 실패했습니다. [저장 실패 · 다시 시도]를 눌러 재시도하세요.'
                  );
                });
              }}
              accessibilityRole={autosaveStatus === 'error' ? 'button' : 'text'}
              accessibilityLabel={
                autosaveStatus === 'error' ? '저장 실패, 다시 시도' : autosaveLabel
              }
              style={{
                paddingHorizontal: 8,
                paddingVertical: 3,
                borderRadius: 8,
                backgroundColor:
                  autosaveStatus === 'error' ? '#FEE2E2' : 'rgba(15, 23, 42, 0.08)',
                borderWidth: autosaveStatus === 'error' ? 1 : 0,
                borderColor: '#FCA5A5',
                marginRight: 4,
              }}
            >
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: '700',
                  color: autosaveStatus === 'error' ? '#B91C1C' : effectiveTextColor,
                }}
              >
                {autosaveLabel}
              </Text>
            </TouchableOpacity>
          )}

          {/* 발췌 스티커인 경우: 원본 PDF 연결 상태 및 원문 보기 버튼 */}
          {primarySourceLink && resolvedSourceLink && (
            <TouchableOpacity
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
                backgroundColor:
                  resolvedSourceLink.status === 'locked'
                    ? '#FEF2F2'
                    : resolvedSourceLink.status === 'linked'
                    ? '#EFF6FF'
                    : '#FFFBEB',
                borderWidth: 1,
                borderColor:
                  resolvedSourceLink.status === 'locked'
                    ? '#FECACA'
                    : resolvedSourceLink.status === 'linked'
                    ? '#93C5FD'
                    : '#FCD34D',
                paddingHorizontal: 9,
                paddingVertical: 5,
                borderRadius: 10,
                marginRight: 4,
              }}
              onPress={async () => {
                const ok = await flushAutosave();
                if (!ok) {
                  showToast('⚠️ 저장에 실패해 원문으로 이동하지 않았습니다. 다시 저장해 주세요.');
                  return;
                }
                const res = openPdfSourceLink(primarySourceLink);
                if (!res.ok) {
                  showToast(res.message);
                }
              }}
              accessibilityRole="button"
              accessibilityLabel={`발췌 원문 보기 (${resolvedSourceLink.statusLabel})`}
            >
              <BookOpen
                size={13}
                color={
                  resolvedSourceLink.status === 'locked'
                    ? '#DC2626'
                    : resolvedSourceLink.status === 'linked'
                    ? '#1D4ED8'
                    : '#B45309'
                }
              />
              <Text
                style={{
                  fontSize: 11.5,
                  fontWeight: '800',
                  color:
                    resolvedSourceLink.status === 'locked'
                      ? '#DC2626'
                      : resolvedSourceLink.status === 'linked'
                      ? '#1D4ED8'
                      : '#B45309',
                }}
              >
                {resolvedSourceLink.status === 'linked'
                  ? `원문 P.${resolvedSourceLink.pageNumber}`
                  : resolvedSourceLink.status === 'locked'
                  ? '🔒 잠긴 원문'
                  : `⚠️ ${resolvedSourceLink.statusLabel}`}
              </Text>
            </TouchableOpacity>
          )}

          {/* Right Action Buttons: 핵심 4버튼(완료/편집 · 색상 · 녹음 · 더보기)만 노출해 상단 혼잡 해소 */}
          <View style={styles.headerActions}>
            {isEditMode ? (
              <TouchableOpacity
                style={styles.completeBtn}
                onPress={() => handleRequestCloseWithAutosave()}
                accessibilityRole="button"
                accessibilityLabel="저장하고 닫기"
              >
                <Check size={16} color="#FFFFFF" strokeWidth={2.5} />
                <Text style={styles.completeBtnText}>저장</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={styles.editBtnHeader}
                onPress={() => {
                  setIsEditMode(true);
                  setTimeout(() => contentInputRef.current?.focus(), 100);
                }}
                accessibilityRole="button"
                accessibilityLabel="메모 편집 모드로 전환"
              >
                <Edit3 size={15} color="#2563EB" />
                <Text style={styles.editBtnHeaderText}>편집</Text>
              </TouchableOpacity>
            )}

            {/* Color Palette Picker */}
            <TouchableOpacity
              style={[
                styles.colorTileHeaderBtn,
                { borderColor: activeColorConfig.cardBorder, backgroundColor: activeColorConfig.bg },
              ]}
              onPress={() => setIsColorPickerOpen(true)}
              accessibilityRole="button"
              accessibilityLabel="메모 색상 변경"
              activeOpacity={0.7}
            >
              <View
                style={[
                  styles.colorTileInner,
                  { backgroundColor: activeColorConfig.cardBorder },
                ]}
              >
                <Palette size={12} color="#FFFFFF" />
              </View>
            </TouchableOpacity>

            {/* Audio Recording Toggle */}
            <TouchableOpacity
              style={[styles.iconBtn, isRecording && styles.iconBtnActiveRed]}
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
              <Mic size={18} color={isRecording ? '#EF4444' : effectiveTextColor} />
            </TouchableOpacity>

            {/* More Actions Menu Toggle (검색 · 복사 · 고정 · 알람 · 잠금 · 보관 · 삭제) */}
            <TouchableOpacity
              style={[styles.iconBtn, isMoreMenuOpen && styles.iconBtnActive]}
              onPress={() => setIsMoreMenuOpen((prev) => !prev)}
              accessibilityRole="button"
              accessibilityState={{ expanded: isMoreMenuOpen }}
              accessibilityLabel="메모 추가 메뉴 열기"
            >
              <MoreHorizontal size={18} color={isMoreMenuOpen ? '#2563EB' : effectiveTextColor} />
            </TouchableOpacity>
          </View>
        </View>

        {autosaveStatus === 'error' && (
          <View
            accessibilityRole="alert"
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              backgroundColor: '#FEF2F2',
              borderBottomWidth: 1,
              borderBottomColor: '#FECACA',
              paddingHorizontal: 14,
              paddingVertical: 8,
            }}
          >
            <Text style={{ flex: 1, fontSize: 12, fontWeight: '700', color: '#991B1B' }}>
              저장소 기록에 실패해 변경 내용이 임시 보관 중입니다.
            </Text>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="저장 실패 다시 시도"
              onPress={() => {
                void flushAutosave().then((ok) => {
                  showToast(
                    ok
                      ? '✓ 저장되었습니다'
                      : '⚠️ 저장에 실패했습니다. 저장 공간이나 권한을 확인한 뒤 다시 시도하세요.'
                  );
                });
              }}
              style={{
                backgroundColor: '#DC2626',
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 6,
              }}
            >
              <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#FFFFFF' }}>
                다시 저장
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* 저장 위치 · 보드명 및 연결된 날짜 안내 바 */}
        <View
          testID="note-save-location-bar"
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: 14,
            paddingVertical: 5,
            backgroundColor: isDarkTemplate ? 'rgba(15,23,42,0.55)' : 'rgba(255,255,255,0.5)',
            borderBottomWidth: 1,
            borderBottomColor: activeColorConfig.cardBorder,
          }}
        >
          <TouchableOpacity
            onPress={() => setIsMetaPanelOpen((v) => !v)}
            accessibilityRole="button"
            accessibilityLabel={`저장 위치 ${currentBoardName} 변경`}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}
          >
            <Folder size={12} color={effectiveMutedColor} />
            <Text style={{ fontSize: 11.5, fontWeight: '700', color: effectiveTextColor }}>
              저장 위치 · {currentBoardName}
            </Text>
          </TouchableOpacity>
          {Boolean(reminderDraft?.date) && (
            <Text style={{ fontSize: 11, fontWeight: '700', color: isDarkTemplate ? '#93C5FD' : '#1D4ED8' }}>
              📅 연결 날짜 · {reminderDraft?.date}
            </Text>
          )}
        </View>

        <NoteCalendarDateBar
          reminder={reminderDraft}
          calendarSelectedDate={selectedCalendarDate}
          onChangeReminder={(next) => {
            setReminderDraft(next);
            if (!next && pendingCalendarDate) {
              setPendingCalendarDate(null);
            }
            if (noteIdRef.current) {
              updateNote(noteIdRef.current, { reminder: next });
            }
          }}
        />

        {/* 정돈된 추가 메뉴 패널 (기능명과 아이콘을 함께 표시) */}
        {isMoreMenuOpen && (
          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              gap: 8,
              paddingHorizontal: 14,
              paddingVertical: 10,
              backgroundColor: 'rgba(255,255,255,0.96)',
              borderBottomWidth: 1,
              borderBottomColor: '#E2E8F0',
            }}
          >
            <TouchableOpacity
              style={styles.toolPill}
              onPress={() => {
                setIsMoreMenuOpen(false);
                setIsSearchOpen(!isSearchOpen);
                if (isSearchOpen) setSearchQuery('');
              }}
              accessibilityRole="button"
              accessibilityLabel="메모 본문 검색"
            >
              <Search size={14} color="#2563EB" />
              <Text style={[styles.toolPillText, { color: '#1E293B' }]}>본문 검색</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.toolPill}
              onPress={() => {
                setIsMoreMenuOpen(false);
                void handleCopyAll();
              }}
              accessibilityRole="button"
              accessibilityLabel="전체 내용 복사"
            >
              <Copy size={14} color="#334155" />
              <Text style={[styles.toolPillText, { color: '#1E293B' }]}>전체 복사</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.toolPill}
              onPress={() => {
                setIsMoreMenuOpen(false);
                void exportNoteToPdf({
                  note: {
                    title,
                    content,
                    contentSpans,
                    color,
                    paperTemplate,
                    tags,
                    images,
                    fontFamily,
                    customFontSize: effectiveFontSize,
                    letterSpacing,
                    lineHeightMultiplier,
                    paragraphSpacing,
                    textAlign,
                    indentLevel,
                    updatedAt: Date.now(),
                  },
                }).then((ok) => {
                  showToast(
                    ok
                      ? '📄 서식이 반영된 PDF 파일을 내보냈습니다'
                      : '⚠️ PDF 내보내기에 실패했습니다'
                  );
                });
              }}
              accessibilityRole="button"
              accessibilityLabel="메모를 PDF로 내보내기"
            >
              <FileDown size={14} color="#2563EB" />
              <Text style={[styles.toolPillText, { color: '#1D4ED8' }]}>PDF 내보내기</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.toolPill, isPinned && { backgroundColor: '#FFF1F2', borderColor: '#FECDD3' }]}
              onPress={() => {
                setIsPinned(!isPinned);
                setIsMoreMenuOpen(false);
              }}
              accessibilityRole="button"
              accessibilityLabel={isPinned ? '고정 해제' : '상단 고정'}
            >
              <Pin size={14} color={isPinned ? '#E11D48' : '#334155'} fill={isPinned ? '#E11D48' : 'none'} />
              <Text style={[styles.toolPillText, { color: isPinned ? '#BE123C' : '#1E293B' }]}>
                {isPinned ? '고정 해제' : '상단 고정'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.toolPill, liveNote?.reminder && { backgroundColor: '#FEF2F2', borderColor: '#FECACA' }]}
              onPress={() => {
                setIsMoreMenuOpen(false);
                if (liveNote) {
                  openReminderModal(liveNote);
                } else {
                  showToast('메모를 먼저 작성하고 저장한 후 알림을 설정해 주세요');
                }
              }}
              accessibilityRole="button"
              accessibilityLabel="알람 및 리마인더 설정"
            >
              <Bell size={14} color={liveNote?.reminder ? '#DC2626' : '#334155'} />
              <Text style={[styles.toolPillText, { color: liveNote?.reminder ? '#DC2626' : '#1E293B' }]}>
                알람 설정
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.toolPill, isLocked && { backgroundColor: '#FEF2F2', borderColor: '#FECACA' }]}
              onPress={() => {
                setIsMoreMenuOpen(false);
                if (noteId) {
                  toggleNoteLock(noteId);
                  setIsLocked(!isLocked);
                } else {
                  setIsLocked(!isLocked);
                }
              }}
              accessibilityRole="button"
              accessibilityLabel={isLocked ? '잠금 해제' : '메모 잠금'}
            >
              {isLocked ? <Lock size={14} color="#DC2626" /> : <Unlock size={14} color="#334155" />}
              <Text style={[styles.toolPillText, { color: isLocked ? '#DC2626' : '#1E293B' }]}>
                {isLocked ? '잠금 해제' : '잠금'}
              </Text>
            </TouchableOpacity>

            {noteId ? (
              <TouchableOpacity
                style={[styles.toolPill, isVersionPanelOpen && { backgroundColor: '#EFF6FF', borderColor: '#93C5FD' }]}
                onPress={() => {
                  saveNoteVersionSnapshot(noteId, 'manual');
                  setIsVersionPanelOpen((prev) => !prev);
                  showToast('🕘 현재 메모 변경 기록(버전)을 저장했습니다');
                }}
                accessibilityRole="button"
                accessibilityLabel="메모 변경 기록 저장 및 버전 목록 열기"
              >
                <Layers size={14} color="#2563EB" />
                <Text style={[styles.toolPillText, { color: '#1E293B' }]}>
                  버전 기록 ({liveNote?.versionHistory?.length || 0})
                </Text>
              </TouchableOpacity>
            ) : null}

            {noteId ? (
              <TouchableOpacity
                style={styles.toolPill}
                onPress={() => {
                  setIsMoreMenuOpen(false);
                  void flushAutosave().then((ok) => {
                    if (!ok) {
                      showToast('⚠️ 저장에 실패해 보관을 보류했습니다. 다시 저장한 뒤 이동하세요.');
                      return;
                    }
                    toggleArchiveNote(noteIdRef.current || noteId);
                    onClose();
                  });
                }}
                accessibilityRole="button"
                accessibilityLabel="보관함으로 이동"
              >
                <Archive size={14} color="#475569" />
                <Text style={[styles.toolPillText, { color: '#1E293B' }]}>보관</Text>
              </TouchableOpacity>
            ) : null}

            {noteId ? (
              <TouchableOpacity
                style={[styles.toolPill, { backgroundColor: '#FEF2F2', borderColor: '#FECACA' }]}
                onPress={() => {
                  setIsMoreMenuOpen(false);
                  if (Platform.OS === 'web') {
                    if (confirm('이 메모를 휴지통으로 이동하시겠습니까?')) {
                      cancelAutosave();
                      deleteNote(noteIdRef.current || noteId);
                      onClose();
                    }
                  } else {
                    Alert.alert('메모 삭제', '이 메모를 휴지통으로 이동하시겠습니까?', [
                      { text: '취소', style: 'cancel' },
                      {
                        text: '삭제',
                        style: 'destructive',
                        onPress: () => {
                          cancelAutosave();
                          deleteNote(noteIdRef.current || noteId);
                          onClose();
                        },
                      },
                    ]);
                  }
                }}
                accessibilityRole="button"
                accessibilityLabel="메모 휴지통으로 삭제"
              >
                <Trash2 size={14} color="#DC2626" />
                <Text style={[styles.toolPillText, { color: '#DC2626' }]}>삭제</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        )}

        {/* Collapsible Metadata & Styling Panel (보드 / 속지 / 카드데코 / #태그 / 플래너 스티커) */}
        {isMetaPanelOpen && (
          <View style={[styles.metaPanel, { borderBottomColor: activeColorConfig.cardBorder }]}>
            {/* 1. 보드 & 속지 & 데코 선택 행 (줄바꿈 지원으로 데스크톱/모바일 가로 잘림 방지) */}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
              <View style={styles.metaGroup}>
                <Folder size={13} color="#64748B" />
                <Text style={styles.metaGroupLabel}>폴더:</Text>
                {boards
                  .filter((b) => b.id !== 'all')
                  .map((b) => (
                    <TouchableOpacity
                      key={b.id}
                      style={[styles.metaChip, boardId === b.id && styles.metaChipActive]}
                      onPress={() => setBoardId(b.id)}
                    >
                      <Text style={[styles.metaChipText, boardId === b.id && styles.metaChipTextActive]}>
                        {b.name}
                      </Text>
                    </TouchableOpacity>
                  ))}
              </View>

              <View style={styles.metaDivider} />

              <View style={styles.metaGroup}>
                <Layers size={13} color="#64748B" />
                <Text style={styles.metaGroupLabel}>속지:</Text>
                {TEMPLATE_OPTIONS.map((tpl) => (
                  <TouchableOpacity
                    key={tpl.id}
                    style={[styles.metaChip, paperTemplate === tpl.id && styles.metaChipActive]}
                    onPress={() => setPaperTemplate(tpl.id)}
                  >
                    <Text style={[styles.metaChipText, paperTemplate === tpl.id && styles.metaChipTextActive]}>
                      {tpl.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <View style={styles.metaDivider} />

              <View style={styles.metaGroup}>
                <Sparkles size={13} color="#64748B" />
                <Text style={styles.metaGroupLabel}>상단장식:</Text>
                {DECO_OPTIONS.map((deco) => (
                  <TouchableOpacity
                    key={deco.id}
                    style={[styles.metaChip, decoStyle === deco.id && styles.metaChipActive]}
                    onPress={() => setDecoStyle(deco.id)}
                  >
                    <Text style={[styles.metaChipText, decoStyle === deco.id && styles.metaChipTextActive]}>
                      {deco.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            {/* 2. 태그 입력 & 플래너 스티커 행 */}
            <View style={styles.metaTagStickerRow}>
              <View style={styles.tagInputBox}>
                <Tag size={13} color="#64748B" />
                <TextInput
                  style={[
                    styles.tagTextInput,
                    Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : null,
                  ]}
                  placeholder="태그 추가 후 Enter..."
                  placeholderTextColor="#94A3B8"
                  value={tagInput}
                  onChangeText={setTagInput}
                  onSubmitEditing={handleAddTag}
                />
                {tagInput.trim().length > 0 && (
                  <TouchableOpacity
                    style={styles.tagAddMiniBtn}
                    onPress={handleAddTag}
                  >
                    <Text style={styles.tagAddMiniBtnText}>추가</Text>
                  </TouchableOpacity>
                )}
              </View>

              <TouchableOpacity
                style={styles.stickerOpenBtn}
                onPress={() => setIsStickerModalOpen(true)}
              >
                <Smile size={14} color="#7C3AED" />
                <Text style={styles.stickerOpenBtnText}>스티커 ({stickers.length})</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* Active Tags & Stickers Preview Strip */}
        {(tags.length > 0 || stickers.length > 0) && (
          <View style={styles.activeBadgesStrip}>
            {stickers.map((st) => (
              <TouchableOpacity
                key={st.id}
                style={styles.stickerBadgePill}
                onPress={() => {
                  const next = stickers.filter((s) => s.id !== st.id);
                  setStickers(next);
                  if (noteId) updateNote(noteId, { stickers: next });
                }}
              >
                <Text style={styles.stickerBadgeEmoji}>
                  {st.emoji} {st.label} ×
                </Text>
              </TouchableOpacity>
            ))}
            {tags.map((t) => (
              <TouchableOpacity
                key={t}
                style={styles.tagBadgePill}
                onPress={() => handleRemoveTag(t)}
              >
                <Text style={styles.tagBadgeText}>#{t} ×</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}

        {/* In-Note Search & Scoped Replace Bar (N/M, Prev/Next, Replace Current, Replace All + 1-step Undo) */}
        {isSearchOpen && (
          <View style={{ backgroundColor: 'rgba(255,255,255,0.95)', borderBottomWidth: 1, borderBottomColor: '#E2E8F0', paddingBottom: 6 }}>
            <View style={styles.inNoteSearchBar}>
              <Search size={15} color="#64748B" />
              <TextInput
                style={[
                  styles.inNoteSearchInput,
                  Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : null,
                ]}
                placeholder="찾을 내용 입력..."
                placeholderTextColor="#94A3B8"
                value={searchQuery}
                onChangeText={setSearchQuery}
                autoFocus
              />
              {searchQuery.trim().length > 0 && (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <View style={styles.searchMatchPill}>
                    <Text style={styles.searchMatchPillText} testID="find-match-counter">
                      {searchMatchCount > 0 ? activeSearchMatchIndex + 1 : 0} / {searchMatchCount}
                    </Text>
                  </View>
                  <TouchableOpacity
                    testID="find-prev-btn"
                    disabled={searchMatchCount === 0}
                    onPress={() => navigateSearchMatch(-1)}
                    accessibilityRole="button"
                    accessibilityLabel="이전 검색 결과"
                    style={{
                      paddingHorizontal: 6,
                      paddingVertical: 3,
                      borderRadius: 5,
                      backgroundColor: '#F1F5F9',
                      opacity: searchMatchCount === 0 ? 0.4 : 1,
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '700', color: '#334155' }}>이전</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    testID="find-next-btn"
                    disabled={searchMatchCount === 0}
                    onPress={() => navigateSearchMatch(1)}
                    accessibilityRole="button"
                    accessibilityLabel="다음 검색 결과"
                    style={{
                      paddingHorizontal: 6,
                      paddingVertical: 3,
                      borderRadius: 5,
                      backgroundColor: '#F1F5F9',
                      opacity: searchMatchCount === 0 ? 0.4 : 1,
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '700', color: '#334155' }}>다음</Text>
                  </TouchableOpacity>
                </View>
              )}
              <TouchableOpacity
                style={styles.searchCloseBtn}
                onPress={() => {
                  setSearchQuery('');
                  setReplaceQuery('');
                  setIsSearchOpen(false);
                }}
              >
                <X size={15} color="#64748B" />
              </TouchableOpacity>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, flexWrap: 'wrap' }}>
              <TextInput
                style={{
                  flex: 1,
                  minWidth: 120,
                  borderWidth: 1,
                  borderColor: '#CBD5E1',
                  borderRadius: 6,
                  paddingHorizontal: 8,
                  paddingVertical: 3,
                  fontSize: 11.5,
                  color: '#0F172A',
                  backgroundColor: '#FFFFFF',
                }}
                placeholder="바꿀 내용 입력..."
                placeholderTextColor="#94A3B8"
                value={replaceQuery}
                onChangeText={setReplaceQuery}
              />
              {(
                [
                  { id: 'all', label: '문서전체' },
                  { id: 'paragraph', label: '현재문단' },
                  { id: 'selection', label: '선택영역' },
                ] as const
              ).map((sc) => (
                <TouchableOpacity
                  key={sc.id}
                  onPress={() => setReplaceScope(sc.id)}
                  style={{
                    paddingHorizontal: 7,
                    paddingVertical: 4,
                    borderRadius: 6,
                    backgroundColor: replaceScope === sc.id ? '#2563EB' : '#F1F5F9',
                  }}
                >
                  <Text style={{ fontSize: 10.5, fontWeight: '700', color: replaceScope === sc.id ? '#FFFFFF' : '#475569' }}>
                    {sc.label}
                  </Text>
                </TouchableOpacity>
              ))}
              <TouchableOpacity
                testID="replace-current-btn"
                disabled={searchMatches.length === 0}
                onPress={() => {
                  const targetMatch = searchMatches[activeSearchMatchIndex] || searchMatches[0];
                  if (!targetMatch) {
                    showToast('바꿀 일치 항목이 없습니다.');
                    return;
                  }
                  pushFormattingUndo(true, '현재 바꾸기');
                  const nextContent =
                    content.slice(0, targetMatch.start) +
                    replaceQuery +
                    content.slice(targetMatch.end);
                  setContentSpans(spliceTextWithSpans(content, nextContent, contentSpans));
                  setImages((prev) => adjustImageParagraphAnchors(content, nextContent, prev));
                  setContent(nextContent);
                  showToast('✓ 현재 항목 1곳을 바꾸었습니다 (취소로 되돌리기 가능)');
                }}
                style={{
                  paddingHorizontal: 8,
                  paddingVertical: 4,
                  borderRadius: 6,
                  backgroundColor: '#2563EB',
                  opacity: searchMatches.length === 0 ? 0.45 : 1,
                }}
                accessibilityRole="button"
                accessibilityLabel="현재 검색 결과 하나 바꾸기"
              >
                <Text style={{ fontSize: 11, fontWeight: '700', color: '#FFFFFF' }}>현재 바꾸기</Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID="replace-all-btn"
                disabled={scopedReplacePreviewCount === 0}
                onPress={() => {
                  const res = applyScopedFindReplace({
                    content,
                    findText: searchQuery,
                    replaceText: replaceQuery,
                    scope: replaceScope,
                    selection: selectionRange,
                  });
                  if (res.replacedCount > 0) {
                    pushFormattingUndo(true, '전체 바꾸기');
                    setContentSpans(spliceTextWithSpans(content, res.nextContent, contentSpans));
                    setImages((prev) => adjustImageParagraphAnchors(content, res.nextContent, prev));
                    setContent(res.nextContent);
                    showToast(`✓ ${res.replacedCount}곳을 모두 바꾸었습니다 · 하단 '취소'로 1회 되돌리기 가능`);
                  } else {
                    showToast('선택한 범위에서 바꿀 항목이 없습니다.');
                  }
                }}
                style={{
                  paddingHorizontal: 9,
                  paddingVertical: 4,
                  borderRadius: 6,
                  backgroundColor: '#059669',
                  opacity: scopedReplacePreviewCount === 0 ? 0.45 : 1,
                }}
                accessibilityRole="button"
                accessibilityLabel="지정 범위 찾아 바꾸기 실행"
              >
                <Text style={{ fontSize: 11, fontWeight: '700', color: '#FFFFFF' }}>
                  전체 바꾸기 ({scopedReplacePreviewCount}건)
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* 104 문서 개요 · 108 표 변환 · 161 결정 이력 · 167 역방향 링크 유틸 바 */}
        {(() => {
          const headings = extractDocumentOutlineHeadings(content);
          const backlinks = liveNote ? findWikiBacklinksForNote(liveNote, notes) : [];
          const hasWikiDraft = content.includes('[[');
          const wikiSuggestMatch = content.match(/\[\[([^\]\n]{0,20})$/);
          const wikiQuery = wikiSuggestMatch ? wikiSuggestMatch[1].trim().toLowerCase() : null;
          const wikiCandidates =
            wikiQuery !== null
              ? notes
                  .filter(
                    (n) =>
                      !n.isDeleted &&
                      n.id !== noteIdRef.current &&
                      Boolean(n.title) &&
                      n.title.toLowerCase().includes(wikiQuery)
                  )
                  .slice(0, 5)
              : [];
          const decisions = liveNote?.decisionHistory || [];
          const mathPreviews = extractInlineMathPreviews(content);
          const hasMultiParagraphs = content.includes('\n');

          if (
            headings.length === 0 &&
            backlinks.length === 0 &&
            wikiCandidates.length === 0 &&
            decisions.length === 0 &&
            mathPreviews.length === 0 &&
            !hasMultiParagraphs &&
            !isOutlineDrawerOpen &&
            !isDecisionFormOpen
          ) {
            return null;
          }
          return (
            <View style={{ paddingHorizontal: 14, paddingVertical: 6, backgroundColor: 'rgba(255,255,255,0.88)', borderBottomWidth: 1, borderBottomColor: '#E2E8F0', gap: 5 }}>
              {wikiCandidates.length > 0 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <View style={{ flexDirection: 'row', gap: 5, alignItems: 'center' }}>
                    <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#6D28D9' }}>
                      [[ 노트 연결:
                    </Text>
                    {wikiCandidates.map((cand) => (
                      <TouchableOpacity
                        key={cand.id}
                        onPress={() => {
                          const replaced = content.replace(/\[\[([^\]\n]{0,20})$/, `[[${cand.title}]] `);
                          setContent(replaced);
                        }}
                        style={{ paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6, backgroundColor: '#F5F3FF', borderWidth: 1, borderColor: '#DDD6FE' }}
                      >
                        <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#5B21B6' }}>
                          {cand.title}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </ScrollView>
              )}

              {(headings.length > 0 ||
                backlinks.length > 0 ||
                decisions.length > 0 ||
                hasMultiParagraphs ||
                mathPreviews.length > 0) && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                    {hasMultiParagraphs && (
                      <>
                        <TouchableOpacity
                          onPress={() => {
                            const moved = moveParagraphAtCursor(
                              content,
                              selectionRange.start,
                              'up'
                            );
                            if (moved.moved) {
                              pushFormattingUndo(false);
                              setContentSpans(
                                spliceTextWithSpans(content, moved.nextContent, contentSpans)
                              );
                              setContent(moved.nextContent);
                            }
                          }}
                          accessibilityRole="button"
                          accessibilityLabel="현재 문단 위로 이동"
                          style={{ paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6, backgroundColor: '#F1F5F9', borderWidth: 1, borderColor: '#CBD5E1' }}
                        >
                          <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#334155' }}>
                            ⬆️ 문단 위
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => {
                            const moved = moveParagraphAtCursor(
                              content,
                              selectionRange.start,
                              'down'
                            );
                            if (moved.moved) {
                              pushFormattingUndo(false);
                              setContentSpans(
                                spliceTextWithSpans(content, moved.nextContent, contentSpans)
                              );
                              setContent(moved.nextContent);
                            }
                          }}
                          accessibilityRole="button"
                          accessibilityLabel="현재 문단 아래로 이동"
                          style={{ paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6, backgroundColor: '#F1F5F9', borderWidth: 1, borderColor: '#CBD5E1' }}
                        >
                          <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#334155' }}>
                            ⬇️ 문단 아래
                          </Text>
                        </TouchableOpacity>
                      </>
                    )}
                    {headings.length > 0 && (
                      <TouchableOpacity
                        onPress={() => setIsOutlineDrawerOpen((v) => !v)}
                        style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, backgroundColor: '#EFF6FF', borderWidth: 1, borderColor: '#BFDBFE' }}
                      >
                        <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#1D4ED8' }}>
                          📑 개요 ({headings.length})
                        </Text>
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity
                      onPress={() => setIsDecisionFormOpen((v) => !v)}
                      style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, backgroundColor: '#FEF3C7', borderWidth: 1, borderColor: '#FDE68A' }}
                    >
                      <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#92400E' }}>
                        ⚖️ 결정 이력 ({decisions.length})
                      </Text>
                    </TouchableOpacity>
                    {backlinks.map((bl) => (
                      <TouchableOpacity
                        key={`bl_${bl.id}`}
                        onPress={() => {
                          void flushAutosave().then((ok) => {
                            if (!ok) {
                              showToast('⚠️ 저장에 실패해 메모를 이동하기 전에 다시 저장해 주세요.');
                              return;
                            }
                            openEditNoteEditor(bl);
                          });
                        }}
                        style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, backgroundColor: '#ECFDF5', borderWidth: 1, borderColor: '#A7F3D0' }}
                      >
                        <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#047857' }}>
                          🔗 역참조: {bl.title || '메모'}
                        </Text>
                      </TouchableOpacity>
                    ))}
                    {hasWikiDraft && (
                      <TouchableOpacity
                        onPress={() => {
                          const tbl = convertTsvOrCsvToMarkdownTable(content);
                          if (tbl !== content) {
                            setContent(tbl);
                            showToast('📊 탭/쉼표 데이터를 표 형식으로 정리했습니다.');
                          }
                        }}
                        style={{ paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6, backgroundColor: '#F1F5F9' }}
                      >
                        <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#334155' }}>표 정리</Text>
                      </TouchableOpacity>
                    )}
                    {mathPreviews.length > 0 && (
                      <View
                        style={{
                          paddingHorizontal: 8,
                          paddingVertical: 3,
                          borderRadius: 6,
                          backgroundColor: '#FAF5FF',
                          borderWidth: 1,
                          borderColor: '#E9D5FF',
                        }}
                      >
                        <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#6B21A8' }}>
                          𝑓(x): {mathPreviews.join('  ·  ')}
                        </Text>
                      </View>
                    )}
                  </View>
                </ScrollView>
              )}

              {isOutlineDrawerOpen && headings.length > 0 && (
                <View style={{ backgroundColor: '#F8FAFC', borderRadius: 7, padding: 6, gap: 3 }}>
                  {headings.map((hd) => (
                    <TouchableOpacity
                      key={`hd_${hd.lineIndex}`}
                      accessibilityRole="button"
                      accessibilityLabel={`${hd.title} (줄 ${hd.lineIndex + 1})로 이동`}
                      onPress={() => {
                        const lines = content.split('\n');
                        let offset = 0;
                        for (let i = 0; i < Math.min(hd.lineIndex, lines.length); i++) {
                          offset += lines[i].length + 1;
                        }
                        const lineLen = lines[hd.lineIndex]?.length || 0;
                        setIsEditMode(true);
                        setTimeout(() => {
                          if (contentInputRef.current) {
                            contentInputRef.current.focus();
                            contentInputRef.current.restoreSelection({
                              start: offset,
                              end: offset + lineLen,
                            });
                          } else {
                            nativeBodyInputRef.current?.focus();
                            nativeBodyInputRef.current?.setNativeProps?.({
                              selection: { start: offset, end: offset + lineLen },
                            });
                          }
                        }, 40);
                        showToast(`📍 '${hd.title}' (줄 ${hd.lineIndex + 1}) 위치로 이동했습니다`);
                      }}
                      style={{
                        paddingVertical: 4,
                        paddingHorizontal: 6,
                        borderRadius: 5,
                        paddingLeft: 6 + (hd.level - 1) * 10,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 11.5,
                          fontWeight: hd.level === 1 ? '800' : '600',
                          color: '#1D4ED8',
                        }}
                      >
                        {'• '} {hd.title} (줄 {hd.lineIndex + 1})
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              {isDecisionFormOpen && (
                <View style={{ backgroundColor: '#FFFBEB', borderRadius: 8, padding: 8, borderWidth: 1, borderColor: '#FDE68A', gap: 6 }}>
                  <View style={{ flexDirection: 'row', gap: 5, flexWrap: 'wrap' }}>
                    <TextInput
                      style={{ flex: 1, minWidth: 110, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#FDE68A', borderRadius: 6, paddingHorizontal: 7, paddingVertical: 3, fontSize: 10.5 }}
                      placeholder="변경 전 (선택)"
                      value={decisionBeforeDraft}
                      onChangeText={setDecisionBeforeDraft}
                      accessibilityLabel="변경 전 결정 내용"
                    />
                    <TextInput
                      style={{ flex: 1, minWidth: 110, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#FDE68A', borderRadius: 6, paddingHorizontal: 7, paddingVertical: 3, fontSize: 10.5 }}
                      placeholder="변경 후 결정 (선택)"
                      value={decisionAfterDraft}
                      onChangeText={setDecisionAfterDraft}
                      accessibilityLabel="변경 후 결정 내용"
                    />
                  </View>
                  <View style={{ flexDirection: 'row', gap: 5 }}>
                    <TextInput
                      style={{ flex: 1, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#FCD34D', borderRadius: 6, paddingHorizontal: 7, paddingVertical: 3, fontSize: 11 }}
                      placeholder="결정 변경 내용 및 근거 입력..."
                      value={decisionRationaleDraft}
                      onChangeText={setDecisionRationaleDraft}
                    />
                    <TouchableOpacity
                      onPress={() => {
                        if (!decisionRationaleDraft.trim()) return;
                        const prevDec =
                          decisionBeforeDraft.trim() ||
                          decisions[0]?.decision ||
                          undefined;
                        const entry = createDecisionHistoryEntry({
                          decision:
                            decisionAfterDraft.trim() || title || '결정 변경',
                          previousDecision: prevDec,
                          rationale: decisionRationaleDraft.trim(),
                        });
                        if (noteIdRef.current) {
                          updateNote(noteIdRef.current, {
                            decisionHistory: [entry, ...decisions],
                          });
                        }
                        setDecisionRationaleDraft('');
                        setDecisionBeforeDraft('');
                        setDecisionAfterDraft('');
                        showToast('⚖️ 결정 변경 근거를 기록했습니다.');
                      }}
                      style={{ backgroundColor: '#D97706', paddingHorizontal: 9, paddingVertical: 4, borderRadius: 6, justifyContent: 'center' }}
                      accessibilityRole="button"
                      accessibilityLabel="결정 이력 기록"
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#FFFFFF' }}>기록</Text>
                    </TouchableOpacity>
                  </View>
                  {(showAllDecisions ? decisions : decisions.slice(0, 3)).map((d) => {
                    const isItemExpanded = Boolean(expandedDecisionIds[d.id]);
                    return (
                      <TouchableOpacity
                        key={d.id}
                        onPress={() =>
                          setExpandedDecisionIds((prev) => ({
                            ...prev,
                            [d.id]: !prev[d.id],
                          }))
                        }
                        accessibilityRole="button"
                        accessibilityState={{ expanded: isItemExpanded }}
                        accessibilityLabel={`결정 이력 상세 ${isItemExpanded ? '접기' : '펼치기'}: ${d.rationale}`}
                        style={{
                          backgroundColor: '#FFFFFF',
                          borderRadius: 6,
                          paddingHorizontal: 8,
                          paddingVertical: 5,
                          borderWidth: 1,
                          borderColor: '#FDE68A',
                          gap: 3,
                        }}
                      >
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                          <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#78350F', flex: 1 }} numberOfLines={isItemExpanded ? undefined : 1}>
                            • {d.rationale} ({new Date(d.changedAt).toLocaleDateString('ko-KR')})
                          </Text>
                          <Text style={{ fontSize: 10, fontWeight: '700', color: '#B45309' }}>
                            {isItemExpanded ? '접기 ▲' : '상세 ▾'}
                          </Text>
                        </View>
                        {isItemExpanded && (
                          <View style={{ borderTopWidth: 1, borderTopColor: '#FEF3C7', paddingTop: 4, gap: 2 }}>
                            <Text style={{ fontSize: 10, color: '#64748B' }}>
                              변경 전: {d.previousDecision || '(기록된 이전 결정 없음)'}
                            </Text>
                            <Text style={{ fontSize: 10, fontWeight: '700', color: '#0F172A' }}>
                              변경 후: {d.decision || '-'}
                            </Text>
                            <Text style={{ fontSize: 10, color: '#92400E' }}>
                              근거: {d.rationale}
                            </Text>
                          </View>
                        )}
                      </TouchableOpacity>
                    );
                  })}
                  {decisions.length > 3 && (
                    <TouchableOpacity
                      onPress={() => setShowAllDecisions((v) => !v)}
                      accessibilityRole="button"
                      accessibilityLabel={
                        showAllDecisions
                          ? '최신 3건만 보기'
                          : `전체 ${decisions.length}건 보기`
                      }
                      style={{
                        alignSelf: 'flex-start',
                        paddingHorizontal: 9,
                        paddingVertical: 4,
                        borderRadius: 6,
                        backgroundColor: '#FEF3C7',
                        borderWidth: 1,
                        borderColor: '#F59E0B',
                      }}
                    >
                      <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#92400E' }}>
                        {showAllDecisions
                          ? '최신 3건만 보기'
                          : `전체 ${decisions.length}건 보기`}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}
            </View>
          );
        })()}

        {/* ColorNote Signature Color Map Picker Modal */}
        <ColorNoteColorMapModal
          visible={isColorPickerOpen}
          currentColor={color}
          onSelectColor={(k) => {
            setColor(k);
            if (noteId) {
              updateNote(noteId, { color: k });
            }
            showToast(`🎨 메모 색상 변경: ${NOTE_COLORS[k]?.name || k}`);
          }}
          onClose={() => setIsColorPickerOpen(false)}
        />

        {/* Planner Sticker Picker Modal */}
        <PlannerStickerModal
          visible={isStickerModalOpen}
          onSelectSticker={(sticker) => {
            setStickers((prev) => {
              const next = [...prev, sticker];
              if (noteId) updateNote(noteId, { stickers: next });
              return next;
            });
            showToast(`${sticker.emoji} '${sticker.label}' 스티커 부착됨`);
          }}
          onInsertStickerText={(txt) => {
            setContent((prev) => (prev ? `${prev}\n${txt}` : txt));
            setIsEditMode(true);
          }}
          onClose={() => setIsStickerModalOpen(false)}
        />

        {/* Audio Recording Studio (Live Recording Pill & Track Player) */}
        {(isRecording || audioNotes.length > 0) && (
          <View style={styles.audioStudioWrap}>
            <AudioRecordingStudio
              isRecording={isRecording}
              stopRequestCount={recordStopRequestCount}
              onStopRecording={(newAudio) => {
                setAudioNotes((prev) => [...prev, newAudio]);
                setIsRecording(false);
              }}
              onCancelRecording={() => setIsRecording(false)}
              audioNotes={audioNotes}
              onDeleteAudio={(id) => {
                setAudioNotes((prev) => prev.filter((a) => a.id !== id));
              }}
            />
          </View>
        )}

        {/* 웹 이미지 드래그 앤 드롭 안내 오버레이 */}
        {isDragOver && (
          <View style={styles.dropOverlay} pointerEvents="none">
            <View style={styles.dropOverlayCard}>
              <ImageIcon size={28} color="#2563EB" />
              <Text style={styles.dropOverlayTitle}>여기에 이미지를 놓으세요</Text>
              <Text style={styles.dropOverlaySub}>
                부담 없는 적정 크기(260px)로 바로 삽입되며 모서리를 끌어 자유롭게 조절할 수 있습니다
              </Text>
            </View>
          </View>
        )}

        {/* Lined Note Body Area (View Mode vs Edit Mode) */}
        <ScrollView
          ref={bodyScrollRef}
          style={styles.scrollArea}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={true}
          keyboardShouldPersistTaps="handled"
        >
          {/* 독립 발췌 블록 (ExcerptBlock) 섹션: 각 발췌별 출처·원문 이동·순서 변경·내 해석·질문·복습 카드·요약집 복사 */}
          {liveNote && getNormalizedExcerptBlocks(liveNote).length > 0 && (
            <View
              style={{
                marginBottom: 14,
                padding: 12,
                borderRadius: 12,
                backgroundColor: 'rgba(255,255,255,0.88)',
                borderWidth: 1,
                borderColor: '#CBD5E1',
                gap: 10,
              }}
            >
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 8,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <BookOpen size={14} color="#1D4ED8" />
                  <Text style={{ fontSize: 12.5, fontWeight: '800', color: '#1E293B' }}>
                    독립 발췌 블록 ({getNormalizedExcerptBlocks(liveNote).length}개)
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <TouchableOpacity
                    testID="excerpt-summary-preview-toggle"
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 4,
                      paddingHorizontal: 9,
                      paddingVertical: 5,
                      borderRadius: 8,
                      backgroundColor: showSummaryPreview ? '#2563EB' : '#F8FAFC',
                      borderWidth: 1,
                      borderColor: showSummaryPreview ? '#1D4ED8' : '#CBD5E1',
                    }}
                    onPress={() => setShowSummaryPreview((v) => !v)}
                    accessibilityRole="button"
                    accessibilityLabel="출처 포함 요약집 미리보기"
                  >
                    <Eye size={12} color={showSummaryPreview ? '#FFFFFF' : '#475569'} />
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: showSummaryPreview ? '#FFFFFF' : '#475569' }}>
                      {showSummaryPreview ? '미리보기 닫기' : '요약집 미리보기'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 4,
                      paddingHorizontal: 10,
                      paddingVertical: 5,
                      borderRadius: 8,
                      backgroundColor: '#EFF6FF',
                      borderWidth: 1,
                      borderColor: '#BFDBFE',
                    }}
                    onPress={async () => {
                      const md = exportCitationSummaryDigest({
                        noteIds: [liveNote.id],
                        groupBy: 'by_source',
                      });
                      const ok = await copyTextToClipboard(md);
                      showToast(
                        ok
                          ? '📑 출처 포함 요약집(Markdown)을 클립보드에 복사했습니다'
                          : '요약집을 생성했습니다'
                      );
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="출처 포함 요약집 마크다운 복사"
                  >
                    <Copy size={12} color="#1D4ED8" />
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#1D4ED8' }}>
                      출처 포함 요약집 복사
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              {showSummaryPreview && (() => {
                const previewMd = exportCitationSummaryDigest({
                  noteIds: [liveNote.id],
                  groupBy: 'by_source',
                });
                return (
                  <View
                    testID="excerpt-summary-preview-box"
                    style={{
                      backgroundColor: '#F8FAFC',
                      borderWidth: 1,
                      borderColor: '#CBD5E1',
                      borderRadius: 8,
                      padding: 10,
                      gap: 6,
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '800', color: '#1E3A8A' }}>
                      📑 복사될 마크다운 요약집 미리보기
                    </Text>
                    <Text style={{ fontSize: 11.5, color: '#334155', lineHeight: 17 }}>
                      {previewMd || '(포함할 발췌 인용 내용이 없습니다)'}
                    </Text>
                  </View>
                );
              })()}

              {getNormalizedExcerptBlocks(liveNote).map((blk, idx, arr) => {
                const resolved = resolvePdfSourceLink(notes, blk.sourceLink);
                const isExplicitBlock = Boolean(
                  liveNote.excerptBlocks?.some((b) => b.id === blk.id)
                );
                const blockFlashcards = getFlashcardsForExcerptBlock(
                  flashcards,
                  liveNote.id,
                  blk,
                  arr.length
                );
                const defaultQuestion =
                  blk.question?.trim() ||
                  `${resolved.docTitle} P.${resolved.pageNumber} 핵심 내용은?`;
                const defaultAnswer =
                  blk.interpretation?.trim() ||
                  blk.excerptText ||
                  liveNote.title ||
                  '정답 내용을 입력해 주세요.';
                const isPanelOpenForBlock = flashcardPanelState?.blockId === blk.id;
                const ratingLabelMap: Record<string, string> = {
                  remembered: '기억함',
                  confused: '헷갈림',
                  forgot: '잊음',
                };
                return (
                  <View
                    key={blk.id}
                    style={{
                      padding: 10,
                      borderRadius: 10,
                      backgroundColor: '#F8FAFC',
                      borderWidth: 1,
                      borderColor: blk.isImportant ? '#F59E0B' : '#E2E8F0',
                      gap: 6,
                    }}
                  >
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: 6,
                      }}
                    >
                      <TouchableOpacity
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 5,
                          paddingHorizontal: 8,
                          paddingVertical: 4,
                          borderRadius: 7,
                          backgroundColor:
                            resolved.status === 'linked' ? '#DBEAFE' : '#FEF3C7',
                        }}
                        onPress={async () => {
                          const ok = await flushAutosave();
                          if (!ok) {
                            showToast('⚠️ 저장에 실패해 원문으로 이동하지 않았습니다. 다시 저장해 주세요.');
                            return;
                          }
                          const res = openPdfSourceLink(blk.sourceLink);
                          if (!res.ok) showToast(res.message);
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={`발췌 ${idx + 1} 원문 이동`}
                      >
                        <BookOpen size={12} color="#1D4ED8" />
                        <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#1E3A8A' }}>
                          #{idx + 1} {resolved.docTitle} · P.{resolved.pageNumber || blk.sourceLink.fallbackPageNumber || blk.sourceLink.sourcePage || 1} 원문 이동
                        </Text>
                      </TouchableOpacity>

                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                        {isExplicitBlock && idx > 0 && (
                          <TouchableOpacity
                            style={{
                              paddingHorizontal: 7,
                              paddingVertical: 3,
                              borderRadius: 6,
                              backgroundColor: '#E2E8F0',
                            }}
                            onPress={() => {
                              reorderExcerptBlocks(liveNote.id, idx, idx - 1);
                            }}
                            accessibilityRole="button"
                            accessibilityLabel="발췌 순서 위로 이동"
                          >
                            <Text style={{ fontSize: 11, fontWeight: '800', color: '#334155' }}>▲</Text>
                          </TouchableOpacity>
                        )}
                        {isExplicitBlock && idx < arr.length - 1 && (
                          <TouchableOpacity
                            style={{
                              paddingHorizontal: 7,
                              paddingVertical: 3,
                              borderRadius: 6,
                              backgroundColor: '#E2E8F0',
                            }}
                            onPress={() => {
                              reorderExcerptBlocks(liveNote.id, idx, idx + 1);
                            }}
                            accessibilityRole="button"
                            accessibilityLabel="발췌 순서 아래로 이동"
                          >
                            <Text style={{ fontSize: 11, fontWeight: '800', color: '#334155' }}>▼</Text>
                          </TouchableOpacity>
                        )}
                        {isExplicitBlock && arr.length > 2 && idx > 0 && (
                          <TouchableOpacity
                            style={{
                              paddingHorizontal: 6,
                              paddingVertical: 3,
                              borderRadius: 6,
                              backgroundColor: '#E2E8F0',
                            }}
                            onPress={() => moveExcerptBlockToPosition(liveNote.id, blk.id, 1)}
                            accessibilityRole="button"
                            accessibilityLabel="발췌 맨 위로 이동"
                          >
                            <Text style={{ fontSize: 10, fontWeight: '800', color: '#334155' }}>1번</Text>
                          </TouchableOpacity>
                        )}
                        {isExplicitBlock && (
                          <TouchableOpacity
                            testID={`excerpt-relink-btn-${blk.id}`}
                            style={{
                              paddingHorizontal: 7,
                              paddingVertical: 3,
                              borderRadius: 6,
                              backgroundColor: resolved.status === 'linked' ? '#F1F5F9' : '#FEF3C7',
                            }}
                            onPress={() => {
                              if (excerptRelinkState?.blockId === blk.id) {
                                setExcerptRelinkState(null);
                                return;
                              }
                              const pdfCandidates = notes.filter(
                                (n) =>
                                  !n.isDeleted &&
                                  (n.noteType === 'pdf' ||
                                    Boolean(n.pdfName) ||
                                    (Array.isArray(n.pdfPages) && n.pdfPages.length > 0))
                              );
                              const firstPdf =
                                pdfCandidates.find((p) => p.id === blk.sourceLink.sourceNoteId) ||
                                pdfCandidates[0];
                              if (!firstPdf) {
                                showToast('다시 연결할 PDF 문서가 없습니다.');
                                return;
                              }
                              setExcerptRelinkState({
                                blockId: blk.id,
                                targetPdfNoteId: firstPdf.id,
                                targetPageNumber: blk.sourceLink.fallbackPageNumber || 1,
                              });
                            }}
                            accessibilityRole="button"
                            accessibilityLabel="발췌 원문 다시 연결"
                          >
                            <Text style={{ fontSize: 10.5, fontWeight: '800', color: resolved.status === 'linked' ? '#475569' : '#B45309' }}>
                              원문 재연결
                            </Text>
                          </TouchableOpacity>
                        )}
                        {isExplicitBlock && (
                          <TouchableOpacity
                            style={{
                              paddingHorizontal: 7,
                              paddingVertical: 3,
                              borderRadius: 6,
                              backgroundColor: blk.isImportant ? '#FEF3C7' : '#E2E8F0',
                            }}
                            onPress={() =>
                              updateExcerptBlock(liveNote.id, blk.id, {
                                isImportant: !blk.isImportant,
                              })
                            }
                            accessibilityRole="button"
                            accessibilityLabel="중요 발췌 표시 전환"
                          >
                            <Text
                              style={{
                                fontSize: 11,
                                fontWeight: '800',
                                color: blk.isImportant ? '#B45309' : '#475569',
                              }}
                            >
                              {blk.isImportant ? '★ 중요' : '☆ 중요'}
                            </Text>
                          </TouchableOpacity>
                        )}
                        <TouchableOpacity
                          style={{
                            paddingHorizontal: 7,
                            paddingVertical: 3,
                            borderRadius: 6,
                            backgroundColor: blockFlashcards.length > 0 ? '#DDD6FE' : '#EDE9FE',
                          }}
                          onPress={() => {
                            if (blockFlashcards.length > 0) {
                              setFlashcardPanelState({
                                blockId: blk.id,
                                mode: 'view_existing',
                                draftQuestion: defaultQuestion,
                                draftAnswer: defaultAnswer,
                              });
                            } else {
                              setFlashcardPanelState({
                                blockId: blk.id,
                                mode: 'create_new',
                                draftQuestion: defaultQuestion,
                                draftAnswer: defaultAnswer,
                              });
                            }
                          }}
                          accessibilityRole="button"
                          accessibilityLabel="이 발췌로 복습 카드 만들기"
                        >
                          <Text style={{ fontSize: 11, fontWeight: '800', color: '#6D28D9' }}>
                            {blockFlashcards.length > 0
                              ? `🃏 기존 카드 보기 (${blockFlashcards.length})`
                              : '🃏 복습 카드'}
                          </Text>
                        </TouchableOpacity>
                        {isExplicitBlock && (
                          <TouchableOpacity
                            style={{
                              paddingHorizontal: 6,
                              paddingVertical: 3,
                              borderRadius: 6,
                              backgroundColor: '#FEE2E2',
                            }}
                            onPress={() => removeExcerptBlock(liveNote.id, blk.id)}
                            accessibilityRole="button"
                            accessibilityLabel="발췌 블록 삭제"
                          >
                            <Text style={{ fontSize: 11, fontWeight: '800', color: '#DC2626' }}>×</Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    </View>

                    {blk.excerptText ? (
                      <Text
                        style={{
                          fontSize: 12.5,
                          lineHeight: 18,
                          color: '#334155',
                          backgroundColor: '#FFFFFF',
                          padding: 8,
                          borderRadius: 6,
                          borderLeftWidth: 3,
                          borderLeftColor: '#3B82F6',
                        }}
                      >
                        {blk.excerptText}
                      </Text>
                    ) : null}

                    {/* 발췌 원문 재연결 & 변경 전후(Diff) 미리보기 패널 */}
                    {isExplicitBlock && excerptRelinkState?.blockId === blk.id && (() => {
                      const pdfCandidates = notes.filter(
                        (n) =>
                          !n.isDeleted &&
                          (n.noteType === 'pdf' ||
                            Boolean(n.pdfName) ||
                            (Array.isArray(n.pdfPages) && n.pdfPages.length > 0))
                      );
                      const chosenPdf =
                        pdfCandidates.find((p) => p.id === excerptRelinkState.targetPdfNoteId) ||
                        pdfCandidates[0];
                      const maxPages = chosenPdf
                        ? Math.max(1, chosenPdf.pdfPages?.length || chosenPdf.totalPages || 1)
                        : 1;
                      const safePage = Math.max(
                        1,
                        Math.min(maxPages, excerptRelinkState.targetPageNumber || 1)
                      );
                      const targetPageText =
                        chosenPdf?.pdfPages?.[safePage - 1]?.content?.slice(0, 110) ||
                        '(선택한 페이지 텍스트 미리보기)';
                      return (
                        <View
                          testID={`excerpt-relink-panel-${blk.id}`}
                          style={{
                            backgroundColor: '#FFFBEB',
                            borderWidth: 1,
                            borderColor: '#FCD34D',
                            borderRadius: 8,
                            padding: 9,
                            gap: 6,
                          }}
                        >
                          <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#92400E' }}>
                            🔗 원문 PDF 재연결 · 변경 전후(Diff) 미리보기
                          </Text>
                          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
                            {pdfCandidates.map((pdf) => (
                              <TouchableOpacity
                                key={pdf.id}
                                onPress={() =>
                                  setExcerptRelinkState({
                                    blockId: blk.id,
                                    targetPdfNoteId: pdf.id,
                                    targetPageNumber: 1,
                                  })
                                }
                                style={{
                                  paddingHorizontal: 7,
                                  paddingVertical: 3,
                                  borderRadius: 6,
                                  backgroundColor:
                                    chosenPdf?.id === pdf.id ? '#2563EB' : '#FFFFFF',
                                  borderWidth: 1,
                                  borderColor: '#CBD5E1',
                                }}
                              >
                                <Text
                                  style={{
                                    fontSize: 10.5,
                                    fontWeight: '700',
                                    color: chosenPdf?.id === pdf.id ? '#FFFFFF' : '#334155',
                                  }}
                                >
                                  {pdf.title || pdf.pdfName || 'PDF'}
                                </Text>
                              </TouchableOpacity>
                            ))}
                          </View>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <Text style={{ fontSize: 11, fontWeight: '700', color: '#475569' }}>
                              대상 쪽 (1~{maxPages}):
                            </Text>
                            <TouchableOpacity
                              onPress={() =>
                                setExcerptRelinkState((prev) =>
                                  prev
                                    ? { ...prev, targetPageNumber: Math.max(1, safePage - 1) }
                                    : prev
                                )
                              }
                              style={{ paddingHorizontal: 7, paddingVertical: 2, borderRadius: 5, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#CBD5E1' }}
                            >
                              <Text style={{ fontSize: 11, fontWeight: '800' }}>−</Text>
                            </TouchableOpacity>
                            <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#1E293B' }}>
                              P.{safePage}
                            </Text>
                            <TouchableOpacity
                              onPress={() =>
                                setExcerptRelinkState((prev) =>
                                  prev
                                    ? { ...prev, targetPageNumber: Math.min(maxPages, safePage + 1) }
                                    : prev
                                )
                              }
                              style={{ paddingHorizontal: 7, paddingVertical: 2, borderRadius: 5, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#CBD5E1' }}
                            >
                              <Text style={{ fontSize: 11, fontWeight: '800' }}>+</Text>
                            </TouchableOpacity>
                          </View>
                          <View style={{ backgroundColor: '#FFFFFF', padding: 7, borderRadius: 6, gap: 3 }}>
                            <Text style={{ fontSize: 10.5, color: '#DC2626', fontWeight: '700' }}>
                              − 기존 출처: {resolved.docTitle} · P.{resolved.pageNumber || blk.sourceLink.fallbackPageNumber}
                            </Text>
                            <Text style={{ fontSize: 10.5, color: '#059669', fontWeight: '700' }}>
                              + 새 연결: {chosenPdf?.title || chosenPdf?.pdfName} · P.{safePage}
                            </Text>
                            <Text style={{ fontSize: 10.5, color: '#64748B' }} numberOfLines={2}>
                              대상 쪽 내용: {targetPageText}
                            </Text>
                          </View>
                          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                            {chosenPdf && (
                              <TouchableOpacity
                                style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6, backgroundColor: '#2563EB' }}
                                onPress={() => {
                                  relinkExcerptToPdf(liveNote.id, blk.id, chosenPdf.id, safePage);
                                  setExcerptRelinkState(null);
                                  showToast(`🔗 '${chosenPdf.title || 'PDF'}' P.${safePage}로 연결했습니다`);
                                }}
                              >
                                <Text style={{ fontSize: 11, fontWeight: '800', color: '#FFFFFF' }}>
                                  재연결 적용
                                </Text>
                              </TouchableOpacity>
                            )}
                            {resolved.status !== 'linked' && (
                              <TouchableOpacity
                                style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6, backgroundColor: '#F1F5F9', borderWidth: 1, borderColor: '#CBD5E1' }}
                                onPress={() => {
                                  detachBrokenSourceLink(liveNote.id, blk.id);
                                  setExcerptRelinkState(null);
                                  showToast('끊어진 출처 링크를 분리하고 본문 인용구로 보존했습니다');
                                }}
                              >
                                <Text style={{ fontSize: 11, fontWeight: '700', color: '#475569' }}>
                                  링크 해제(인용문 보존)
                                </Text>
                              </TouchableOpacity>
                            )}
                            <TouchableOpacity
                              style={{ paddingHorizontal: 9, paddingVertical: 5, borderRadius: 6, backgroundColor: '#E2E8F0' }}
                              onPress={() => setExcerptRelinkState(null)}
                            >
                              <Text style={{ fontSize: 11, fontWeight: '700', color: '#475569' }}>닫기</Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                      );
                    })()}

                    {/* 연결된 복습 카드 일정 요약 (패널이 닫혀 있을 때도 바로 일정 확인 및 열기 가능) */}
                    {blockFlashcards.length > 0 && !isPanelOpenForBlock && (
                      <TouchableOpacity
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          backgroundColor: '#F5F3FF',
                          borderWidth: 1,
                          borderColor: '#DDD6FE',
                          borderRadius: 8,
                          paddingHorizontal: 10,
                          paddingVertical: 6,
                        }}
                        onPress={() =>
                          setFlashcardPanelState({
                            blockId: blk.id,
                            mode: 'view_existing',
                            draftQuestion: defaultQuestion,
                            draftAnswer: defaultAnswer,
                          })
                        }
                        accessibilityRole="button"
                        accessibilityLabel="기존 복습 카드 상세 및 일정 보기"
                      >
                        <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#5B21B6', flex: 1 }}>
                          🃏 복습 카드 {blockFlashcards.length}장 ·{' '}
                          {formatFlashcardNextReviewSchedule(blockFlashcards[0]).summaryText}
                        </Text>
                        <Text style={{ fontSize: 11, fontWeight: '800', color: '#6D28D9' }}>
                          기존 카드 보기
                        </Text>
                      </TouchableOpacity>
                    )}

                    {/* 복습 카드 생성(질문·답 편집) 및 기존 카드 관리 통합 패널 */}
                    {isPanelOpenForBlock && flashcardPanelState && (
                      <View
                        style={{
                          backgroundColor: '#F5F3FF',
                          borderWidth: 1,
                          borderColor: '#C4B5FD',
                          borderRadius: 9,
                          padding: 10,
                          gap: 8,
                          marginTop: 2,
                        }}
                      >
                        {flashcardPanelState.mode === 'view_existing' && blockFlashcards.length > 0 ? (
                          <View style={{ gap: 8 }}>
                            <View
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                              }}
                            >
                              <Text style={{ fontSize: 12, fontWeight: '800', color: '#5B21B6' }}>
                                🃏 기존 카드 보기 ({blockFlashcards.length}장)
                              </Text>
                              <TouchableOpacity
                                onPress={() => setFlashcardPanelState(null)}
                                accessibilityRole="button"
                                accessibilityLabel="복습 카드 패널 닫기"
                              >
                                <Text style={{ fontSize: 11, fontWeight: '700', color: '#64748B' }}>
                                  닫기
                                </Text>
                              </TouchableOpacity>
                            </View>

                            {blockFlashcards.map((card, cIdx) => {
                              const schedule = formatFlashcardNextReviewSchedule(card);
                              const lastRatingLabel = card.lastRating
                                ? ratingLabelMap[card.lastRating] || card.lastRating
                                : '미평가';
                              const sourceInfo = resolveFlashcardSourceInfo(notes, card);
                              const linkHealthText = sourceInfo.isLocked
                                ? '🔒 잠긴 원문'
                                : sourceInfo.canOpenLiveSource
                                ? `🟢 원문 연결 정상 (${sourceInfo.displayDocTitle} P.${sourceInfo.displayPageNumber})`
                                : sourceInfo.resolved?.status === 'in_trash'
                                ? '🗑️ 원문이 휴지통에 있음 (스냅샷 보존)'
                                : '⚠️ 원문 연결 끊어짐 (스냅샷 보존)';
                              const ratingPreviews = (
                                [
                                  { id: 'remembered', label: '기억함', bg: '#DCFCE7', fg: '#15803D' },
                                  { id: 'confused', label: '헷갈림', bg: '#FEF3C7', fg: '#B45309' },
                                  { id: 'forgot', label: '잊음', bg: '#FEE2E2', fg: '#DC2626' },
                                ] as const
                              ).map((opt) => ({
                                ...opt,
                                nextSchedule: formatFlashcardNextReviewSchedule(
                                  evaluateFlashcardReview(card, opt.id)
                                ),
                              }));
                              return (
                                <View
                                  key={card.id}
                                  style={{
                                    backgroundColor: '#FFFFFF',
                                    borderRadius: 8,
                                    padding: 9,
                                    borderWidth: 1,
                                    borderColor: '#E9D5FF',
                                    gap: 4,
                                  }}
                                >
                                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 4 }}>
                                    <Text style={{ fontSize: 10.5, fontWeight: '700', color: sourceInfo.canOpenLiveSource ? '#047857' : '#B45309' }}>
                                      {linkHealthText}
                                    </Text>
                                    {sourceInfo.canOpenLiveSource && sourceInfo.resolved?.targetNote && (
                                      <TouchableOpacity
                                        onPress={() => {
                                          if (card.sourceLink) {
                                            openPdfSourceLink(card.sourceLink);
                                          } else if (sourceInfo.resolved?.targetNote) {
                                            openPdfNoteAtPage(
                                              sourceInfo.resolved.targetNote,
                                              sourceInfo.displayPageNumber
                                            );
                                          }
                                        }}
                                        style={{ paddingHorizontal: 6, paddingVertical: 2, borderRadius: 5, backgroundColor: '#EFF6FF' }}
                                      >
                                        <Text style={{ fontSize: 10, fontWeight: '800', color: '#1D4ED8' }}>
                                          원문 보기
                                        </Text>
                                      </TouchableOpacity>
                                    )}
                                  </View>
                                  <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#1E293B' }}>
                                    Q{blockFlashcards.length > 1 ? cIdx + 1 : ''}. {sourceInfo.frontPrompt}
                                  </Text>
                                  <Text style={{ fontSize: 11.5, color: '#334155', lineHeight: 16 }}>
                                    A. {sourceInfo.backAnswer}
                                  </Text>

                                  {/* 평가 전 다음 복습일 미리보기 + 즉시 평가 + 평가 되돌리기 */}
                                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 2 }}>
                                    {ratingPreviews.map((rp) => (
                                      <TouchableOpacity
                                        key={rp.id}
                                        testID={`editor-flashcard-rate-${card.id}-${rp.id}`}
                                        style={{
                                          paddingHorizontal: 7,
                                          paddingVertical: 4,
                                          borderRadius: 6,
                                          backgroundColor: rp.bg,
                                        }}
                                        onPress={() => {
                                          const prevSnap = { ...card };
                                          const prevBlkReviewed = blk.reviewedAt;
                                          const updated = reviewFlashcard(card.id, rp.id);
                                          if (updated) {
                                            const nextFmt = formatFlashcardNextReviewSchedule(updated);
                                            setLastFlashcardReviewUndo({
                                              cardId: card.id,
                                              previousCard: prevSnap,
                                              previousBlockReviewedAt: prevBlkReviewed,
                                              newScheduleLabel: nextFmt.dateKor,
                                            });
                                            showToast(
                                              `✓ '${rp.label}' 반영 · 다음 복습 ${nextFmt.dateKor}`
                                            );
                                          }
                                        }}
                                        accessibilityRole="button"
                                        accessibilityLabel={`${rp.label} 평가 (다음 복습 ${rp.nextSchedule.dateKor})`}
                                      >
                                        <Text style={{ fontSize: 10, fontWeight: '800', color: rp.fg }}>
                                          {rp.label} → {rp.nextSchedule.dateKor}
                                        </Text>
                                      </TouchableOpacity>
                                    ))}
                                    {lastFlashcardReviewUndo?.cardId === card.id && (
                                      <TouchableOpacity
                                        testID={`editor-flashcard-undo-${card.id}`}
                                        style={{
                                          paddingHorizontal: 7,
                                          paddingVertical: 4,
                                          borderRadius: 6,
                                          backgroundColor: '#FEF3C7',
                                          borderWidth: 1,
                                          borderColor: '#F59E0B',
                                        }}
                                        onPress={() => {
                                          undoFlashcardReview(
                                            lastFlashcardReviewUndo.cardId,
                                            lastFlashcardReviewUndo.previousCard,
                                            lastFlashcardReviewUndo.previousBlockReviewedAt
                                          );
                                          setLastFlashcardReviewUndo(null);
                                          showToast('↩ 직전 복습 평가를 되돌렸습니다');
                                        }}
                                        accessibilityRole="button"
                                        accessibilityLabel="직전 복습 평가 되돌리기"
                                      >
                                        <Text style={{ fontSize: 10, fontWeight: '800', color: '#B45309' }}>
                                          ↩ 평가 되돌리기
                                        </Text>
                                      </TouchableOpacity>
                                    )}
                                  </View>

                                  <View
                                    style={{
                                      flexDirection: 'row',
                                      alignItems: 'center',
                                      justifyContent: 'space-between',
                                      flexWrap: 'wrap',
                                      gap: 6,
                                      marginTop: 4,
                                      paddingTop: 4,
                                      borderTopWidth: 1,
                                      borderTopColor: '#F1F5F9',
                                    }}
                                  >
                                    <Text style={{ fontSize: 11, fontWeight: '700', color: '#6D28D9' }}>
                                      📅 {schedule.summaryText} · 복습 {card.reviewCount || 0}회 ({lastRatingLabel})
                                    </Text>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                      <TouchableOpacity
                                        style={{
                                          paddingHorizontal: 8,
                                          paddingVertical: 3,
                                          borderRadius: 6,
                                          backgroundColor: '#EDE9FE',
                                        }}
                                        onPress={() =>
                                          setFlashcardPanelState({
                                            blockId: blk.id,
                                            mode: 'edit_existing',
                                            editingCardId: card.id,
                                            draftQuestion: card.frontPrompt,
                                            draftAnswer: card.backAnswer,
                                          })
                                        }
                                        accessibilityRole="button"
                                        accessibilityLabel="복습 카드 질문·답 편집"
                                      >
                                        <Text style={{ fontSize: 11, fontWeight: '800', color: '#5B21B6' }}>
                                          질문·답 편집
                                        </Text>
                                      </TouchableOpacity>
                                      <TouchableOpacity
                                        style={{
                                          paddingHorizontal: 8,
                                          paddingVertical: 3,
                                          borderRadius: 6,
                                          backgroundColor: '#FEE2E2',
                                        }}
                                        onPress={() => {
                                          deleteFlashcard(card.id);
                                          showToast('복습 카드를 삭제했습니다');
                                          if (blockFlashcards.length <= 1) {
                                            setFlashcardPanelState(null);
                                          }
                                        }}
                                        accessibilityRole="button"
                                        accessibilityLabel="복습 카드 삭제"
                                      >
                                        <Text style={{ fontSize: 11, fontWeight: '800', color: '#DC2626' }}>
                                          삭제
                                        </Text>
                                      </TouchableOpacity>
                                    </View>
                                  </View>
                                </View>
                              );
                            })}

                            <TouchableOpacity
                              style={{
                                alignSelf: 'flex-start',
                                paddingHorizontal: 10,
                                paddingVertical: 5,
                                borderRadius: 7,
                                backgroundColor: '#EDE9FE',
                                borderWidth: 1,
                                borderColor: '#C4B5FD',
                              }}
                              onPress={() =>
                                setFlashcardPanelState({
                                  blockId: blk.id,
                                  mode: 'create_new',
                                  draftQuestion: defaultQuestion,
                                  draftAnswer: defaultAnswer,
                                })
                              }
                              accessibilityRole="button"
                              accessibilityLabel="별도 복습 카드 추가"
                            >
                              <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#5B21B6' }}>
                                + 별도 복습 카드 추가
                              </Text>
                            </TouchableOpacity>
                          </View>
                        ) : (
                          <View style={{ gap: 6 }}>
                            <Text style={{ fontSize: 12, fontWeight: '800', color: '#5B21B6' }}>
                              {flashcardPanelState.mode === 'edit_existing'
                                ? '✏️ 복습 카드 질문·답 편집'
                                : '🃏 새 복습 카드 만들기 (질문·답 확인 및 편집)'}
                            </Text>
                            <View style={{ gap: 3 }}>
                              <Text style={{ fontSize: 11, fontWeight: '700', color: '#475569' }}>
                                질문 (앞면)
                              </Text>
                              <TextInput
                                style={{
                                  fontSize: 12,
                                  color: '#0F172A',
                                  backgroundColor: '#FFFFFF',
                                  borderWidth: 1,
                                  borderColor: '#C4B5FD',
                                  borderRadius: 6,
                                  paddingHorizontal: 8,
                                  paddingVertical: 5,
                                }}
                                placeholder="복습 질문을 입력하세요"
                                placeholderTextColor="#94A3B8"
                                accessibilityLabel="복습 카드 질문 입력"
                                value={flashcardPanelState.draftQuestion}
                                onChangeText={(txt) =>
                                  setFlashcardPanelState((prev) =>
                                    prev ? { ...prev, draftQuestion: txt } : prev
                                  )
                                }
                              />
                            </View>
                            <View style={{ gap: 3 }}>
                              <Text style={{ fontSize: 11, fontWeight: '700', color: '#475569' }}>
                                정답 (뒷면)
                              </Text>
                              <TextInput
                                style={{
                                  fontSize: 12,
                                  color: '#0F172A',
                                  backgroundColor: '#FFFFFF',
                                  borderWidth: 1,
                                  borderColor: '#C4B5FD',
                                  borderRadius: 6,
                                  paddingHorizontal: 8,
                                  paddingVertical: 5,
                                }}
                                placeholder="복습 정답을 입력하세요"
                                placeholderTextColor="#94A3B8"
                                accessibilityLabel="복습 카드 정답 입력"
                                value={flashcardPanelState.draftAnswer}
                                onChangeText={(txt) =>
                                  setFlashcardPanelState((prev) =>
                                    prev ? { ...prev, draftAnswer: txt } : prev
                                  )
                                }
                              />
                            </View>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 }}>
                              <TouchableOpacity
                                style={{
                                  paddingHorizontal: 11,
                                  paddingVertical: 6,
                                  borderRadius: 7,
                                  backgroundColor: '#7C3AED',
                                }}
                                onPress={() => {
                                  if (
                                    flashcardPanelState.mode === 'edit_existing' &&
                                    flashcardPanelState.editingCardId
                                  ) {
                                    updateFlashcard(flashcardPanelState.editingCardId, {
                                      frontPrompt:
                                        flashcardPanelState.draftQuestion.trim() || defaultQuestion,
                                      backAnswer:
                                        flashcardPanelState.draftAnswer.trim() || defaultAnswer,
                                    });
                                    showToast('🃏 복습 카드의 질문·답을 수정했습니다');
                                  } else {
                                    createFlashcard({
                                      noteId: liveNote.id,
                                      excerptBlockId: isExplicitBlock ? blk.id : undefined,
                                      type: 'qa',
                                      frontPrompt:
                                        flashcardPanelState.draftQuestion.trim() || defaultQuestion,
                                      backAnswer:
                                        flashcardPanelState.draftAnswer.trim() || defaultAnswer,
                                    });
                                    showToast('🃏 이 발췌에서 복습 질문 카드를 만들었습니다');
                                  }
                                  setFlashcardPanelState({
                                    blockId: blk.id,
                                    mode: 'view_existing',
                                    draftQuestion: defaultQuestion,
                                    draftAnswer: defaultAnswer,
                                  });
                                }}
                                accessibilityRole="button"
                                accessibilityLabel={
                                  flashcardPanelState.mode === 'edit_existing'
                                    ? '복습 카드 수정 저장'
                                    : '복습 카드 저장'
                                }
                              >
                                <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#FFFFFF' }}>
                                  {flashcardPanelState.mode === 'edit_existing' ? '수정 저장' : '카드 저장'}
                                </Text>
                              </TouchableOpacity>
                              <TouchableOpacity
                                style={{
                                  paddingHorizontal: 10,
                                  paddingVertical: 6,
                                  borderRadius: 7,
                                  backgroundColor: '#E2E8F0',
                                }}
                                onPress={() => {
                                  if (blockFlashcards.length > 0) {
                                    setFlashcardPanelState({
                                      blockId: blk.id,
                                      mode: 'view_existing',
                                      draftQuestion: defaultQuestion,
                                      draftAnswer: defaultAnswer,
                                    });
                                  } else {
                                    setFlashcardPanelState(null);
                                  }
                                }}
                                accessibilityRole="button"
                                accessibilityLabel="복습 카드 작성 취소"
                              >
                                <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#475569' }}>
                                  취소
                                </Text>
                              </TouchableOpacity>
                            </View>
                          </View>
                        )}
                      </View>
                    )}

                    {isExplicitBlock && (
                      <View style={{ gap: 6, marginTop: 2 }}>
                        <TextInput
                          style={{
                            fontSize: 12,
                            color: '#0F172A',
                            backgroundColor: '#FFFFFF',
                            borderWidth: 1,
                            borderColor: '#CBD5E1',
                            borderRadius: 6,
                            paddingHorizontal: 8,
                            paddingVertical: 5,
                          }}
                          placeholder="💡 내 해석 / 요약 메모..."
                          placeholderTextColor="#94A3B8"
                          value={blk.interpretation || ''}
                          onChangeText={(txt) =>
                            updateExcerptBlock(liveNote.id, blk.id, { interpretation: txt })
                          }
                        />
                        <TextInput
                          style={{
                            fontSize: 12,
                            color: '#0F172A',
                            backgroundColor: '#FFFFFF',
                            borderWidth: 1,
                            borderColor: '#CBD5E1',
                            borderRadius: 6,
                            paddingHorizontal: 8,
                            paddingVertical: 5,
                          }}
                          placeholder="❓ 질문 / 복습할 논점..."
                          placeholderTextColor="#94A3B8"
                          value={blk.question || ''}
                          onChangeText={(txt) =>
                            updateExcerptBlock(liveNote.id, blk.id, { question: txt })
                          }
                        />
                      </View>
                    )}
                  </View>
                );
              })}
            </View>
          )}

          {/* 메모별 버전 기록 복구 패널 */}
          {isVersionPanelOpen && liveNote?.versionHistory && liveNote.versionHistory.length > 0 && (
            <View
              style={{
                marginBottom: 12,
                padding: 10,
                borderRadius: 10,
                backgroundColor: '#EFF6FF',
                borderWidth: 1,
                borderColor: '#BFDBFE',
                gap: 6,
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: '800', color: '#1E3A8A' }}>
                🕘 저장된 변경 기록 ({liveNote.versionHistory.length}개)
              </Text>
              {liveNote.versionHistory.slice(0, 8).map((ver) => {
                const verDateStr = new Date(ver.createdAt).toLocaleString('ko-KR', {
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                });
                const charDelta = content.length - (ver.content || '').length;
                const imgDelta = images.length - (ver.imagesCount || 0);
                const titleChanged = (ver.title || '') !== title.trim();
                const reasonLabel =
                  ver.reason === 'manual'
                    ? '수동 저장'
                    : ver.reason === 'major_edit'
                    ? '주요 편집'
                    : ver.reason === 'page_organize'
                    ? '페이지 정리'
                    : '세션 저장';
                const diffSummary = [
                  titleChanged ? '제목 다름' : '제목 동일',
                  `본문 ${charDelta === 0 ? '차이 없음' : `${charDelta > 0 ? '+' : ''}${charDelta}자`}`,
                  `사진 ${imgDelta === 0 ? `${ver.imagesCount}장` : `${imgDelta > 0 ? '+' : ''}${imgDelta}장`}`,
                ].join(' · ');
                return (
                  <View
                    key={ver.id}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      backgroundColor: '#FFFFFF',
                      paddingHorizontal: 10,
                      paddingVertical: 7,
                      borderRadius: 8,
                    }}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#1E293B' }} numberOfLines={1}>
                        {verDateStr} ({reasonLabel}) · {ver.title || '제목 없음'}
                      </Text>
                      <Text style={{ fontSize: 10.5, color: '#64748B' }} numberOfLines={1}>
                        현재 대비: {diffSummary}
                      </Text>
                    </View>
                    <TouchableOpacity
                      style={{
                        paddingHorizontal: 8,
                        paddingVertical: 5,
                        borderRadius: 6,
                        backgroundColor: '#DBEAFE',
                      }}
                      onPress={() => {
                        restoreNoteVersion(liveNote.id, ver.id, 'as_copy');
                        showToast('📄 선택한 버전을 새 사본 메모로 복원했습니다');
                      }}
                      accessibilityRole="button"
                      accessibilityLabel="새 사본으로 버전 복구"
                    >
                      <Text style={{ fontSize: 11, fontWeight: '800', color: '#1D4ED8' }}>
                        새 사본으로 복원
                      </Text>
                    </TouchableOpacity>
                  </View>
                );
              })}
            </View>
          )}

          {/* 첨부 실패 이미지 목록 + 실패 파일만 재시도 배너 */}
          {failedAttachments.length > 0 && (
            <View
              testID="image-attach-error-banner"
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                paddingHorizontal: 10,
                paddingVertical: 7,
                marginBottom: 8,
                borderRadius: 8,
                backgroundColor: '#FEF2F2',
                borderWidth: 1,
                borderColor: '#FECACA',
              }}
            >
              <Text style={{ flex: 1, fontSize: 11.5, fontWeight: '700', color: '#991B1B' }}>
                ⚠️ 첨부 실패 {failedAttachments.length}건 ({failedAttachments.map((f) => f.name).join(', ')})
              </Text>
              <TouchableOpacity
                testID="retry-failed-images-btn"
                onPress={() => void handleRetryFailedAttachments()}
                accessibilityRole="button"
                accessibilityLabel="실패 파일만 다시 시도"
                style={{
                  paddingHorizontal: 9,
                  paddingVertical: 4,
                  borderRadius: 6,
                  backgroundColor: '#DC2626',
                }}
              >
                <Text style={{ fontSize: 11, fontWeight: '800', color: '#FFFFFF' }}>
                  실패만 다시 시도
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {/* 첨부 / 클립보드 붙여넣기 / PDF 발췌 이미지 영역 (편집 모드: 드래그 삽입선 + 통합 OCR) */}
          {images.length > 0 && (
            <View style={styles.imagesSection}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 6,
                }}
              >
                <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#475569' }}>
                  🖼️ 첨부 이미지 ({images.length}장)
                </Text>
                <TouchableOpacity
                  testID="batch-image-ocr-btn"
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    paddingHorizontal: 9,
                    paddingVertical: 4,
                    borderRadius: 8,
                    backgroundColor: '#EFF6FF',
                    borderWidth: 1,
                    borderColor: '#BFDBFE',
                  }}
                  onPress={() => {
                    void runUnifiedOcrForImages(images, 'crop');
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="첨부 이미지에서 한국어·영어 텍스트 OCR 추출"
                >
                  <Sparkles size={12} color="#1D4ED8" />
                  <Text style={{ fontSize: 11, fontWeight: '800', color: '#1D4ED8' }}>
                    이미지 한/영 OCR
                  </Text>
                </TouchableOpacity>
              </View>
              {images.map((img, imgIdx) => {
                if (!isEditMode && typeof img.paragraphIndex === 'number' && img.paragraphIndex > 0 && content.trim()) {
                  return null;
                }
                const isExcerptImg =
                  Boolean(primarySourceLink) &&
                  (Boolean(img.caption?.includes('발췌')) ||
                    img.id.startsWith('pdfsnip_') ||
                    img.id.startsWith('img_sidesnip_'));
                const sourceLabel =
                  isExcerptImg && resolvedSourceLink
                    ? resolvedSourceLink.status === 'linked'
                      ? `${resolvedSourceLink.docTitle} · P.${resolvedSourceLink.pageNumber} 원문 보기`
                      : `${resolvedSourceLink.docTitle} · ${resolvedSourceLink.statusLabel}`
                    : null;
                const paraTotal = content ? content.split('\n').length : 0;
                return (
                  <View key={img.id} testID="note-image-drop-target">
                    <ResizableNoteImageCard
                      image={img}
                      isEditMode={isEditMode}
                      isSelected={selectedImageId === img.id}
                      sourcePageLabel={sourceLabel}
                      paragraphLabel={
                        typeof img.paragraphIndex === 'number' && img.paragraphIndex > 0
                          ? `문단 ${img.paragraphIndex} 뒤`
                          : null
                      }
                      canMoveUp={
                        imgIdx > 0 || (typeof img.paragraphIndex === 'number' && img.paragraphIndex > 0)
                      }
                      canMoveDown={
                        imgIdx < images.length - 1 ||
                        (paraTotal > 0 && (img.paragraphIndex ?? 0) < paraTotal)
                      }
                      onSelect={() => selectImageAndBlurText(img.id)}
                      onDeselect={() => selectImageAndBlurText(null)}
                      onBeforeImageEdit={(actionLabel) =>
                        pushFormattingUndo(true, actionLabel || '이미지 편집')
                      }
                      onUpdate={(partial) => handleUpdateImage(img.id, partial)}
                      onRemove={() => handleRemoveImage(img.id)}
                      onMoveUp={() => handleMoveImage(img.id, 'up')}
                      onMoveDown={() => handleMoveImage(img.id, 'down')}
                      onDragMoveStart={(e) => handleStartDragMoveImage(img.id, e)}
                      onOpenZoom={(uri, cropRect, pins) =>
                        openImageViewer(uri, { cropRect, pins })
                      }
                      onCopyImage={async (uri, cropRect) => {
                        const res = await copyImageUriToClipboardDetailed(uri, cropRect || undefined);
                        showToast(
                          res.ok
                            ? cropRect
                              ? '📋 잘라낸 이미지를 클립보드에 복사했습니다'
                              : '📋 원본 이미지를 클립보드에 복사했습니다'
                            : `⚠️ ${res.reason || '클립보드 복사를 지원하지 않는 환경입니다'}`
                        );
                      }}
                      onOpenOcrReview={(targetImg) => {
                        void runUnifiedOcrForImages([targetImg], 'crop');
                      }}
                      onOpenSourcePdf={
                        primarySourceLink
                          ? async () => {
                              const ok = await flushAutosave();
                              if (!ok) {
                                showToast(
                                  '⚠️ 저장에 실패해 원문으로 이동하지 않았습니다. 다시 저장해 주세요.'
                                );
                                return;
                              }
                              const res = openPdfSourceLink(primarySourceLink);
                              if (!res.ok) showToast(res.message);
                            }
                          : undefined
                      }
                    />
                  </View>
                );
              })}
            </View>
          )}

          {isEditMode ? (
            <View
              style={{ position: 'relative', flex: 1 }}
              onLayout={(e) => {
                const w = e.nativeEvent.layout.width;
                if (w > 0) setEditorSurfaceWidth(w);
              }}
            >
              {selectionRange.end > selectionRange.start ? (() => {
                const selState = getSelectionFormatState(content, contentSpans, selectionRange);
                const selectedLines = getSelectionLineCount(content, selectionRange);
                const lr = selectionRange.lastLineRect;
                const miniBarEstimatedW = 248;
                const miniBarH = 38;
                let floatingStyle: any = { marginBottom: 8, zIndex: 75 };
                if (Platform.OS === 'web' && lr) {
                  const availW = editorSurfaceWidth || lr.containerWidth || 340;
                  const maxLeft = Math.max(4, availW - miniBarEstimatedW - 4);
                  const clampedLeft = Math.max(4, Math.min(maxLeft, Math.round(lr.left)));
                  const hasRoomAbove = lr.top >= miniBarH + 10 && lr.viewportTop >= 135;
                  const computedTop = hasRoomAbove
                    ? Math.round(lr.top - miniBarH - 8)
                    : Math.round(
                        Math.min(
                          Math.max(4, (lr.containerHeight || 360) - miniBarH - 4),
                          lr.top + lr.height + 8
                        )
                      );
                  floatingStyle = {
                    position: 'absolute',
                    left: clampedLeft,
                    top: Math.max(2, computedTop),
                    zIndex: 85,
                  };
                }
                return (
                  <SelectionFormatMiniBar
                    visible={true}
                    scopeMode="selection"
                    selectedLineCount={selectedLines}
                    isComposing={isImeComposing}
                    containerStyle={floatingStyle}
                    isBold={selState.isBold}
                    isUnderline={selState.isUnderline}
                    activeColor={selState.activeColor}
                    selectedLength={selectionRange.end - selectionRange.start}
                    onToggleBold={() => applySelectionFormat({ toggleBold: true })}
                    onToggleUnderline={() => applySelectionFormat({ toggleUnderline: true })}
                    onSelectColor={(c) => applySelectionFormat({ color: c })}
                    onOpenFontMenu={() => setIsFontPopoverOpen((prev) => !prev)}
                  />
                );
              })() : (
                <SelectionFormatMiniBar
                  visible={true}
                  scopeMode="caret"
                  isComposing={isImeComposing}
                  containerStyle={{ marginBottom: 8, zIndex: 75 }}
                  isBold={Boolean(pendingCaretStyle?.bold)}
                  isUnderline={Boolean(pendingCaretStyle?.underline)}
                  activeColor={pendingCaretStyle?.color}
                  selectedLength={0}
                  onToggleBold={() => applySelectionFormat({ toggleBold: true })}
                  onToggleUnderline={() => applySelectionFormat({ toggleUnderline: true })}
                  onSelectColor={(c) => applySelectionFormat({ color: c })}
                  onOpenFontMenu={() => setIsFontPopoverOpen((prev) => !prev)}
                />
              )}
              {Platform.OS === 'web' &&
              typeof document !== 'undefined' &&
              typeof document.createElement === 'function' ? (
                <RichTextSurface
                  ref={contentInputRef}
                  value={content}
                  spans={contentSpans}
                  onChangeTextAndSpans={(nextText, nextSpans) => {
                    pushFormattingUndo(false, '본문 입력');
                    const expandedRes = expandQuickSnippetTrigger(nextText);
                    const finalText = expandedRes.didExpand ? expandedRes.expanded : nextText;
                    const baseSpans = expandedRes.didExpand
                      ? spliceTextWithSpans(nextText, expandedRes.expanded, nextSpans)
                      : nextSpans;
                    const finalSpans =
                      pendingCaretStyle && !isImeComposing
                        ? applyCaretPendingStyleToInsertedText(
                            content,
                            finalText,
                            baseSpans,
                            pendingCaretStyle
                          )
                        : baseSpans;
                    if (expandedRes.didExpand) {
                      showToast('✨ 빠른 문구(;결정/;회의/;인용)가 확장되었습니다.');
                    }
                    setImages((prev) => adjustImageParagraphAnchors(content, finalText, prev));
                    setContent(finalText);
                    setContentSpans(finalSpans);
                  }}
                  onSelectionChangeRange={setSelectionRange}
                  onFocus={() => {
                    if (Date.now() - lastImageSelectAtRef.current < 180) return;
                    setSelectedImageId(null);
                  }}
                  fontFamily={fontFamily}
                  fontSize={effectiveFontSize}
                  color={effectiveTextColor}
                  letterSpacing={letterSpacing}
                  lineHeightMultiplier={lineHeightMultiplier}
                  paragraphSpacing={paragraphSpacing}
                  textAlign={textAlign}
                  indentLevel={indentLevel}
                  minHeight={360}
                  placeholder={
                    Platform.OS === 'web'
                      ? '메모를 작성하세요... (Ctrl+V로 클립보드 이미지 바로 붙여넣기 가능)'
                      : '메모를 작성하세요...'
                  }
                  placeholderTextColor={effectiveMutedColor}
                  autoFocus={isEmptyNewNote && !autoStartVoiceRecording}
                  accessibilityLabel="메모 본문 입력"
                  style={styles.contentTextEditor}
                />
              ) : (
                <TextInput
                  ref={nativeBodyInputRef}
                  style={[
                    styles.contentTextEditor,
                    {
                      color: effectiveTextColor,
                      fontSize: effectiveFontSize,
                      lineHeight: effectiveLineHeight,
                      letterSpacing,
                      fontFamily: getEffectiveFontFamilyCss(fontFamily),
                      textAlign,
                      paddingLeft: indentLevel * 18,
                    },
                    Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : null,
                  ]}
                  placeholder={
                    Platform.OS === 'web'
                      ? '메모를 작성하세요... (Ctrl+V로 클립보드 이미지 바로 붙여넣기 가능)'
                      : '메모를 작성하세요...'
                  }
                  placeholderTextColor={effectiveMutedColor}
                  value={content}
                  onChangeText={(nextText) => {
                    pushFormattingUndo(false, '본문 입력');
                    const expandedRes = expandQuickSnippetTrigger(nextText);
                    const finalText = expandedRes.didExpand ? expandedRes.expanded : nextText;
                    const nextSpans = pendingCaretStyle
                      ? applyCaretPendingStyleToInsertedText(
                          content,
                          finalText,
                          contentSpans,
                          pendingCaretStyle
                        )
                      : spliceTextWithSpans(content, finalText, contentSpans);
                    setImages((prev) => adjustImageParagraphAnchors(content, finalText, prev));
                    setContentSpans(nextSpans);
                    setContent(finalText);
                  }}
                  onSelectionChange={(e) => {
                    const sel = e.nativeEvent.selection;
                    setSelectionRange({
                      start: Math.min(sel.start, sel.end),
                      end: Math.max(sel.start, sel.end),
                      rect: null,
                    });
                  }}
                  onFocus={() => {
                    if (Date.now() - lastImageSelectAtRef.current < 180) return;
                    setSelectedImageId(null);
                  }}
                  multiline
                  textAlignVertical="top"
                  autoFocus={isEmptyNewNote && !autoStartVoiceRecording}
                />
              )}
            </View>
          ) : (
            <TouchableOpacity
              activeOpacity={0.9}
              onPress={() => {
                setIsEditMode(true);
                setTimeout(() => contentInputRef.current?.focus(), 100);
              }}
              style={styles.readOnlyContainer}
            >
              {content ? (
                (() => {
                  const styledLines = buildStyledParagraphLines(content, contentSpans);
                  const escapedQuery = searchQuery.trim()
                    ? searchQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
                    : '';
                  const fontCss = getEffectiveFontFamilyCss(fontFamily);
                  const renderAnchoredImagesAt = (afterParaNum: number) => {
                    if (afterParaNum < 1) return null;
                    const matched = images.filter((img) => {
                      if (typeof img.paragraphIndex !== 'number' || img.paragraphIndex <= 0) return false;
                      const clamped = Math.max(1, Math.min(styledLines.length, img.paragraphIndex));
                      return clamped === afterParaNum;
                    });
                    if (matched.length === 0) return null;
                    return (
                      <View style={{ marginTop: 6, marginBottom: 10 }}>
                        {matched.map((img) => (
                          <ResizableNoteImageCard
                            key={`read_anchored_${img.id}`}
                            image={img}
                            isEditMode={false}
                            isSelected={false}
                            onSelect={() => {}}
                            onUpdate={(partial) => handleUpdateImage(img.id, partial)}
                            onRemove={() => handleRemoveImage(img.id)}
                            onOpenZoom={(uri, cropRect, pins) =>
                              openImageViewer(uri, { cropRect, pins })
                            }
                          />
                        ))}
                      </View>
                    );
                  };

                  return (
                    <View>
                      {styledLines.map((line, lIdx) => (
                        <React.Fragment key={lIdx}>
                          <Text
                            style={[
                              styles.contentTextRead,
                              {
                                color: effectiveTextColor,
                                fontSize: effectiveFontSize,
                                lineHeight: effectiveLineHeight,
                                letterSpacing,
                                fontFamily: fontCss,
                                textAlign,
                                paddingLeft: indentLevel * 18,
                                marginBottom:
                                  lIdx < styledLines.length - 1 ? paragraphSpacing : 0,
                              },
                            ]}
                          >
                            {line.segments.map((seg, sIdx) => {
                              if (!seg.text) return null;
                              const segStyle = {
                                fontWeight: (seg.bold ? '700' : '400') as '700' | '400',
                                textDecorationLine: (seg.underline ? 'underline' : 'none') as
                                  | 'underline'
                                  | 'none',
                                ...(seg.color ? { color: seg.color } : {}),
                              };
                              if (!escapedQuery) {
                                return (
                                  <Text key={sIdx} style={segStyle}>
                                    {seg.text}
                                  </Text>
                                );
                              }
                              const parts = seg.text.split(new RegExp(`(${escapedQuery})`, 'gi'));
                              return (
                                <Text key={sIdx} style={segStyle}>
                                  {parts.map((part, pIdx) =>
                                    part.toLowerCase() === searchQuery.toLowerCase() ? (
                                      <Text key={pIdx} style={styles.searchHighlight}>
                                        {part}
                                      </Text>
                                    ) : (
                                      part
                                    )
                                  )}
                                </Text>
                              );
                            })}
                          </Text>
                          {renderAnchoredImagesAt(lIdx + 1)}
                        </React.Fragment>
                      ))}
                    </View>
                  );
                })()
              ) : (
                <Text style={[styles.emptyContentHint, { color: effectiveMutedColor }]}>
                  내용이 비어있습니다. 탭하여 메모 작성을 시작하세요...
                </Text>
              )}
            </TouchableOpacity>
          )}
        </ScrollView>

        {isFontPopoverOpen && (
          <View
            style={{
              position: 'absolute',
              bottom: 58,
              left: 14,
              right: 14,
              alignItems: 'flex-start',
              zIndex: 80,
            }}
          >
            <FontAndSizePickerPopover
              visible={true}
              fontFamily={fontFamily}
              recentFonts={recentFonts}
              fontSize={effectiveFontSize}
              letterSpacing={letterSpacing}
              lineHeightMultiplier={lineHeightMultiplier}
              paragraphSpacing={paragraphSpacing}
              textAlign={textAlign}
              indentLevel={indentLevel}
              onChangeFontFamily={handleSelectFontFamily}
              onChangeFontSize={(nextPx) => {
                pushFormattingUndo(true, '글자 크기 변경');
                setCustomFontSize(nextPx);
                const nearest: NoteFontSize =
                  nextPx <= 14 ? 'sm' : nextPx <= 18 ? 'base' : nextPx <= 23 ? 'lg' : 'xl';
                setFontSize(nearest);
              }}
              onChangeLetterSpacing={(nextLs) => {
                pushFormattingUndo(true, '자간 변경');
                setLetterSpacing(nextLs);
              }}
              onChangeLineHeightMultiplier={(nextLh) => {
                pushFormattingUndo(true, '줄 간격 변경');
                setLineHeightMultiplier(nextLh);
              }}
              onChangeParagraphSpacing={(nextPs) => {
                pushFormattingUndo(true, '문단 간격 변경');
                setParagraphSpacing(nextPs);
              }}
              onChangeTextAlign={(nextAlign) => {
                pushFormattingUndo(true, '문단 정렬 변경');
                setTextAlign(nextAlign);
              }}
              onChangeIndentLevel={(nextIndent) => {
                pushFormattingUndo(true, '들여쓰기 변경');
                setIndentLevel(nextIndent);
              }}
              onClose={() => setIsFontPopoverOpen(false)}
            />
          </View>
        )}

        {/* Bottom Status & Fast Tool Bar (강의·수업 필기 + 이미지 붙여넣기 빠른 툴바) */}
        <View style={[styles.bottomBar, { borderTopColor: activeColorConfig.cardBorder, backgroundColor: isDarkTemplate ? 'rgba(15,23,42,0.85)' : 'rgba(255,255,255,0.72)' }]}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.quickTools}
          >
            {/* 사진 첨부 & 클립보드 붙여넣기 (항상 빠른 접근) */}
            <TouchableOpacity
              style={[styles.toolPill, styles.imageToolPill]}
              onPress={() => {
                void handlePickDeviceImages();
              }}
              accessibilityRole="button"
              accessibilityLabel="사진 추가"
            >
              <ImageIcon size={13} color="#1D4ED8" />
              <Text style={[styles.toolPillText, { color: '#1D4ED8' }]}>
                사진{images.length > 0 ? ` (${images.length})` : ''}
              </Text>
            </TouchableOpacity>

            {Platform.OS === 'web' && (
              <TouchableOpacity
                style={[styles.toolPill, styles.imageToolPill]}
                onPress={() => {
                  void handlePasteFromClipboardButton();
                }}
                accessibilityRole="button"
                accessibilityLabel="클립보드 이미지 붙여넣기"
              >
                <ClipboardPaste size={13} color="#1D4ED8" />
                <Text style={[styles.toolPillText, { color: '#1D4ED8' }]}>
                  붙여넣기
                </Text>
              </TouchableOpacity>
            )}

            {isEditMode && (
              <>
                <TouchableOpacity
                  style={styles.toolPill}
                  onPress={handleInsertHeading}
                  accessibilityRole="button"
                  accessibilityLabel="소제목 삽입"
                >
                  <Heading2 size={13} color="#1E293B" />
                  <Text style={[styles.toolPillText, { color: '#1E293B' }]}>소제목</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.toolPill}
                  onPress={handleInsertCheckbox}
                  accessibilityRole="button"
                  accessibilityLabel="체크박스 삽입"
                >
                  <CheckSquare size={13} color="#1E293B" />
                  <Text style={[styles.toolPillText, { color: '#1E293B' }]}>체크</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.toolPill}
                  onPress={handleInsertBullet}
                  accessibilityRole="button"
                  accessibilityLabel="글머리 기호 삽입"
                >
                  <List size={13} color="#1E293B" />
                  <Text style={[styles.toolPillText, { color: '#1E293B' }]}>목록</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.toolPill}
                  onPress={handleInsertDivider}
                  accessibilityRole="button"
                  accessibilityLabel="구분선 삽입"
                >
                  <Minus size={13} color="#1E293B" />
                  <Text style={[styles.toolPillText, { color: '#1E293B' }]}>구분선</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.toolPill, isRecording && { backgroundColor: '#FEF2F2', borderColor: '#FECACA' }]}
                  onPress={handleInsertDate}
                  accessibilityRole="button"
                  accessibilityLabel={isRecording ? '녹음 타임스탬프 삽입' : '현재 날짜와 시간 삽입'}
                >
                  <Calendar size={13} color={isRecording ? '#DC2626' : '#1E293B'} />
                  <Text style={[styles.toolPillText, { color: isRecording ? '#DC2626' : '#1E293B' }]}>
                    {isRecording ? '타임스탬프' : '날짜'}
                  </Text>
                </TouchableOpacity>
              </>
            )}

            {/* 실행 취소 / 다시 실행 (작업명 표시 + 서식·입력 복원) */}
            {isEditMode && (
              <>
                <TouchableOpacity
                  style={[styles.toolPill, undoHistory.length === 0 && { opacity: 0.45 }]}
                  disabled={undoHistory.length === 0}
                  onPress={handleNoteUndo}
                  accessibilityRole="button"
                  accessibilityLabel="메모 편집 실행 취소"
                >
                  <Undo2 size={13} color="#1E293B" />
                  <Text style={[styles.toolPillText, { color: '#1E293B' }]}>
                    취소
                    {undoHistory.length > 0 && undoHistory[undoHistory.length - 1].actionLabel
                      ? ` (${undoHistory[undoHistory.length - 1].actionLabel})`
                      : ''}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.toolPill, redoHistory.length === 0 && { opacity: 0.45 }]}
                  disabled={redoHistory.length === 0}
                  onPress={handleNoteRedo}
                  accessibilityRole="button"
                  accessibilityLabel="메모 편집 다시 실행"
                >
                  <Redo2 size={13} color="#1E293B" />
                  <Text style={[styles.toolPillText, { color: '#1E293B' }]}>재실행</Text>
                </TouchableOpacity>
              </>
            )}

            {/* 기본 바 글자 크기 - / 현재 / + & 최근 글꼴 */}
            <View
              testID="primary-bar-font-stepper"
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                backgroundColor: '#FFFFFF',
                borderWidth: 1,
                borderColor: '#CBD5E1',
                borderRadius: 16,
                overflow: 'hidden',
              }}
            >
              <TouchableOpacity
                testID="primary-font-size-minus"
                style={{ paddingHorizontal: 8, paddingVertical: 5 }}
                onPress={() => {
                  pushFormattingUndo(true, '글자 크기 축소');
                  const nextPx = stepFontSize(effectiveFontSize, -1);
                  setCustomFontSize(nextPx);
                  setFontSize(nextPx <= 14 ? 'sm' : nextPx <= 18 ? 'base' : nextPx <= 23 ? 'lg' : 'xl');
                }}
                accessibilityRole="button"
                accessibilityLabel="글자 크기 줄이기"
              >
                <Text style={{ fontSize: 12, fontWeight: '800', color: '#1E293B' }}>−</Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID="primary-font-size-current"
                style={{ paddingHorizontal: 6, paddingVertical: 5, borderLeftWidth: 1, borderRightWidth: 1, borderColor: '#E2E8F0' }}
                onPress={() => setIsFontPopoverOpen((prev) => !prev)}
                accessibilityRole="button"
                accessibilityLabel={`현재 글자 크기 ${effectiveFontSize}px`}
              >
                <Text style={{ fontSize: 11, fontWeight: '800', color: '#1D4ED8' }}>
                  {effectiveFontSize}px
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID="primary-font-size-plus"
                style={{ paddingHorizontal: 8, paddingVertical: 5 }}
                onPress={() => {
                  pushFormattingUndo(true, '글자 크기 확대');
                  const nextPx = stepFontSize(effectiveFontSize, 1);
                  setCustomFontSize(nextPx);
                  setFontSize(nextPx <= 14 ? 'sm' : nextPx <= 18 ? 'base' : nextPx <= 23 ? 'lg' : 'xl');
                }}
                accessibilityRole="button"
                accessibilityLabel="글자 크기 키우기"
              >
                <Text style={{ fontSize: 12, fontWeight: '800', color: '#1E293B' }}>+</Text>
              </TouchableOpacity>
            </View>

            {recentFonts.slice(0, 3).map((rf) => {
              const opt = getTextFontOption(rf);
              const isCur = fontFamily === rf;
              return (
                <TouchableOpacity
                  key={`bar_recent_${rf}`}
                  testID={`primary-recent-font-${rf}`}
                  style={[styles.toolPill, isCur && styles.toolPillActive]}
                  onPress={() => handleSelectFontFamily(rf)}
                  accessibilityRole="button"
                  accessibilityLabel={`최근 글꼴 ${opt.label}`}
                >
                  <Text
                    style={[
                      styles.toolPillText,
                      {
                        color: isCur ? '#2563EB' : '#1E293B',
                        fontFamily: getEffectiveFontFamilyCss(rf),
                      },
                    ]}
                  >
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              );
            })}

            {/* 글꼴 · 크기 · 자간/줄/문단 선택창 */}
            <TouchableOpacity
              style={[styles.toolPill, isFontPopoverOpen && styles.toolPillActive]}
              onPress={() => setIsFontPopoverOpen((prev) => !prev)}
              accessibilityRole="button"
              accessibilityLabel="글꼴 크기 간격 선택 열기"
            >
              <Type size={13} color={isFontPopoverOpen ? '#2563EB' : '#1E293B'} />
              <Text style={[styles.toolPillText, { color: isFontPopoverOpen ? '#2563EB' : '#1E293B' }]}>
                글꼴·간격 ({effectiveFontSize}px)
              </Text>
            </TouchableOpacity>

            {/* Font Size Toggle Button (소/중/대/특대) */}
            <TouchableOpacity
              style={styles.toolPill}
              onPress={handleCycleFontSize}
              accessibilityRole="button"
              accessibilityLabel="글자 크기 변경"
            >
              <Type size={13} color="#1E293B" />
              <Text style={[styles.toolPillText, { color: '#1E293B' }]}>
                크기: {currentFontConfig.label}
              </Text>
            </TouchableOpacity>

            {/* Metadata / Template / Tag / Sticker Toggle Button */}
            <TouchableOpacity
              style={[styles.toolPill, isMetaPanelOpen && styles.toolPillActive]}
              onPress={() => setIsMetaPanelOpen(!isMetaPanelOpen)}
              accessibilityRole="button"
              accessibilityLabel="속지 태그 꾸미기 열기"
            >
              <Sparkles size={13} color={isMetaPanelOpen ? '#2563EB' : '#1E293B'} />
              <Text style={[styles.toolPillText, { color: isMetaPanelOpen ? '#2563EB' : '#1E293B' }]}>
                속지·태그·꾸미기
              </Text>
            </TouchableOpacity>
          </ScrollView>

          {/* Word & Character Counter */}
          <Text style={[styles.counterText, { color: effectiveMutedColor }]}>
            {charCount}자 · {wordCount}단어{images.length > 0 ? ` · 사진 ${images.length}` : ''}
          </Text>
        </View>

        {/* Floating Toast Notification */}
        {toastMessage && (
          <View style={styles.toastWrap} pointerEvents="none">
            <View style={styles.toastPill}>
              <Text style={styles.toastText}>{toastMessage}</Text>
            </View>
          </View>
        )}

        {imageDropGuide && (
          <View
            pointerEvents="none"
            testID="img-drop-insertion-indicator"
            style={[
              styles.dropInsertionLine,
              { position: 'fixed', left: imageDropGuide.x, top: imageDropGuide.y, width: imageDropGuide.width } as any,
            ]}
          >
            <Text style={styles.dropInsertionLabel}>{imageDropGuide.label}</Text>
          </View>
        )}

        {/* 통합 이미지 OCR 검토 패널 (개별 OCR + 일괄 OCR 공용) */}
        <Modal
          visible={Boolean(ocrReviewState?.visible)}
          transparent={true}
          animationType="fade"
          onRequestClose={closeOcrReview}
        >
          <TouchableOpacity
            style={styles.ocrModalBackdrop}
            activeOpacity={1}
            onPress={closeOcrReview}
          >
            <View
              style={[
                styles.ocrModalCard,
                editorSurfaceWidth >= 560 && styles.ocrModalCardWide,
              ]}
              testID="unified-ocr-review-modal"
              accessibilityViewIsModal
              role="dialog"
              aria-modal={true}
              onStartShouldSetResponder={() => true}
            >
              <View style={styles.ocrModalHeader}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Sparkles size={16} color="#2563EB" />
                  <Text style={styles.ocrModalTitle}>
                    이미지 글자 인식 검토 ({ocrReviewState?.targetImages.length || 1}장)
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={closeOcrReview}
                  accessibilityRole="button"
                  accessibilityLabel="OCR 검토 창 닫기"
                >
                  <X size={18} color="#64748B" />
                </TouchableOpacity>
              </View>

              {/* 지원 범위 및 플랫폼 크롭 OCR 상태 안내 */}
              {(() => {
                const hasCropError = Boolean(
                  ocrReviewState &&
                    ocrReviewState.scope === 'crop' &&
                    ocrReviewState.targetImages.some(
                      (img) => img.cropRect && ocrReviewState.previewCroppedMap?.[img.id] === false
                    )
                );
                return (
                  <View
                    style={[
                      styles.ocrPlatformBanner,
                      hasCropError && styles.ocrPlatformBannerWarn,
                    ]}
                    testID="unified-ocr-platform-status"
                  >
                    <Text style={styles.ocrPlatformBannerText}>
                      지원 범위: 한국어 + 영어 · 읽기 순서 정렬 · 크롭/원본 전환
                    </Text>
                    <Text
                      style={[
                        styles.ocrPlatformBannerSub,
                        hasCropError && { color: '#9A3412' },
                      ]}
                    >
                      {hasCropError
                        ? '자른 영역을 읽지 못한 이미지는 인식에서 제외했습니다.'
                        : '이미지별로 결과를 수정하고 검색에 저장할 수 있습니다.'}
                    </Text>
                  </View>
                );
              })()}

              {/* 인식 범위 선택: 현재 크롭 영역(기본) / 원본 전체 */}
              <View style={styles.ocrScopeRow}>
                <Text style={styles.ocrScopeLabel}>인식 대상:</Text>
                {(
                  [
                    { id: 'crop', label: '현재 크롭 영역' },
                    { id: 'original', label: '원본 전체' },
                  ] as const
                ).map((opt) => {
                  const selected = (ocrReviewState?.scope || 'crop') === opt.id;
                  return (
                    <TouchableOpacity
                      key={opt.id}
                      testID={`unified-ocr-scope-${opt.id}`}
                      style={[styles.ocrScopeBtn, selected && styles.ocrScopeBtnActive]}
                      onPress={() => {
                        if (ocrReviewState && !selected) {
                          void runUnifiedOcrForImages(ocrReviewState.targetImages, opt.id);
                        }
                      }}
                      accessibilityRole="button"
                      disabled={selected}
                      accessibilityState={{ selected, disabled: selected }}
                      accessibilityLabel={`OCR 대상 ${opt.label}`}
                    >
                      <Text style={[styles.ocrScopeBtnText, selected && styles.ocrScopeBtnTextActive]}>
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* 이미지 미리보기 + 인식 텍스트 편집 나란히 보기 */}
              <View
                testID="unified-ocr-side-by-side"
                style={[
                  styles.ocrSideBySideRow,
                  editorSurfaceWidth < 520 && styles.ocrSideBySideStack,
                ]}
              >
                {(() => {
                  const targets = ocrReviewState?.targetImages || [];
                  const activePreviewImg =
                    targets.find((i) => i.id === ocrReviewState?.activePreviewImgId) || targets[0];
                  if (!activePreviewImg) return null;
                  const previewUri =
                    ocrReviewState?.previewUriMap?.[activePreviewImg.id] || activePreviewImg.uri;
                  const croppedApplied =
                    ocrReviewState?.previewCroppedMap?.[activePreviewImg.id] !== false;
                  const cropTx =
                    ocrReviewState?.scope === 'crop' && activePreviewImg.cropRect && !croppedApplied
                      ? computeCropViewportTransform(activePreviewImg.cropRect)
                      : null;
                  return (
                    <View
                      testID="unified-ocr-preview-pane"
                      style={[
                        styles.ocrPreviewPane,
                        editorSurfaceWidth < 520 && styles.ocrPreviewPaneFull,
                      ]}
                    >
                      {targets.length > 1 && (
                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          contentContainerStyle={{ gap: 4, paddingBottom: 4 }}
                        >
                          {targets.map((tImg, idx) => {
                            const isSel = tImg.id === activePreviewImg.id;
                            return (
                              <TouchableOpacity
                                key={tImg.id}
                                testID={`unified-ocr-img-tab-${idx}`}
                                style={[styles.ocrImgTabChip, isSel && styles.ocrImgTabChipActive]}
                                onPress={() =>
                                  setOcrReviewState((prev) =>
                                    prev ? { ...prev, activePreviewImgId: tImg.id } : null
                                  )
                                }
                                accessibilityRole="button"
                                accessibilityLabel={`${idx + 1}번째 이미지 미리보기`}
                              >
                                <Text
                                  style={[
                                    styles.ocrImgTabText,
                                    isSel && styles.ocrImgTabTextActive,
                                  ]}
                                >
                                  #{idx + 1}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </ScrollView>
                      )}
                      <View style={styles.ocrPreviewFrame}>
                        <Image
                          source={{ uri: previewUri }}
                          style={
                            cropTx
                              ? ({
                                  position: 'absolute',
                                  width: cropTx.widthPct as any,
                                  height: cropTx.heightPct as any,
                                  left: cropTx.leftPct as any,
                                  top: cropTx.topPct as any,
                                } as any)
                              : { width: '100%', height: '100%' }
                          }
                          resizeMode={cropTx ? 'stretch' : 'contain'}
                          accessibilityLabel={
                            activePreviewImg.caption ||
                            activePreviewImg.altText ||
                            'OCR 대상 이미지 미리보기'
                          }
                        />
                      </View>
                      <View style={styles.ocrPreviewMetaRow}>
                        <Text style={styles.ocrPreviewMetaText} numberOfLines={1}>
                          {ocrReviewState?.scope === 'crop' && activePreviewImg.cropRect
                            ? '크롭 영역 기준'
                            : '원본 이미지 기준'}
                          {activePreviewImg.caption ? ` · ${activePreviewImg.caption}` : ''}
                        </Text>
                        {activePreviewImg.ocrOutdated ? (
                          <Text style={styles.ocrOutdatedMiniText} testID="unified-ocr-outdated-hint">
                            ⚠️ 크롭 변경됨 — 재확인 필요
                          </Text>
                        ) : null}
                      </View>
                    </View>
                  );
                })()}

                {/* 상태별 본문: loading / error / empty / done */}
                <View style={styles.ocrTextPane} testID="unified-ocr-text-pane">
                  {ocrReviewState?.status === 'loading' ? (
                    <View style={styles.ocrStatusBox} testID="unified-ocr-loading">
                      <ActivityIndicator size="small" color="#2563EB" />
                      <Text style={styles.ocrStatusText}>한글과 영어를 읽기 순서대로 인식하는 중...</Text>
                    </View>
                  ) : (
                    <>
                      {(ocrReviewState?.errorReason ||
                        (activeOcrImageId && ocrReviewState?.perImageErrors[activeOcrImageId])) && (
                        <View style={styles.ocrErrorBox} testID="unified-ocr-error">
                          <Text style={styles.ocrErrorText}>
                            ⚠️ {ocrReviewState?.errorReason ||
                              (activeOcrImageId && ocrReviewState?.perImageErrors[activeOcrImageId])}
                          </Text>
                          <TouchableOpacity
                            style={styles.ocrRetryBtn}
                            onPress={() => {
                              if (ocrReviewState) {
                                void runUnifiedOcrForImages(
                                  ocrReviewState.targetImages,
                                  ocrReviewState.scope
                                );
                              }
                            }}
                            accessibilityRole="button"
                            accessibilityLabel="OCR 다시 시도"
                          >
                            <Text style={styles.ocrRetryText}>다시 시도</Text>
                          </TouchableOpacity>
                        </View>
                      )}

                      {activeOcrImageId && !ocrReviewState?.errorReason &&
                        !ocrReviewState?.perImageErrors[activeOcrImageId] &&
                        !ocrReviewState?.perImageTexts[activeOcrImageId]?.trim() && (
                        <View style={styles.ocrEmptyBox} testID="unified-ocr-empty">
                          <Text style={styles.ocrEmptyText}>
                            인식된 글자가 없습니다. '원본 전체'로 전환하거나 직접 입력할 수 있습니다.
                          </Text>
                        </View>
                      )}

                      <TextInput
                        testID="unified-ocr-result-input"
                        multiline
                        style={styles.ocrResultInput}
                        value={activeOcrImageId ? ocrReviewState?.perImageTexts[activeOcrImageId] || '' : ''}
                        onChangeText={(txt) =>
                          setOcrReviewState((prev) =>
                            prev && activeOcrImageId
                              ? { ...prev, perImageTexts: { ...prev.perImageTexts, [activeOcrImageId]: txt } }
                              : prev
                          )
                        }
                        placeholder="인식된 텍스트를 확인하거나 수정하세요..."
                        placeholderTextColor="#94A3B8"
                        textAlignVertical="top"
                        accessibilityLabel="OCR 인식 결과 편집 상자"
                      />
                    </>
                  )}
                </View>
              </View>

              {/* 검토 후 동작: 복사 / 커서 위치에 삽입 / 검색에 저장 */}
              <View style={styles.ocrFooterRow}>
                <TouchableOpacity
                  testID="unified-ocr-copy-btn"
                  disabled={!reviewedOcrText}
                  style={[
                    styles.ocrFooterSecondaryBtn,
                    !reviewedOcrText && { opacity: 0.45 },
                  ]}
                  onPress={async () => {
                    const txt = reviewedOcrText;
                    if (!txt) return;
                    const ok = await copyTextToClipboard(txt);
                    showToast(
                      ok ? '📋 인식된 텍스트를 복사했습니다' : '클립보드 복사를 지원하지 않는 환경입니다'
                    );
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="인식 결과 복사"
                >
                  <Copy size={13} color="#334155" />
                  <Text style={styles.ocrFooterSecondaryText}>
                    {(ocrReviewState?.targetImages.length ?? 0) > 1 ? '전체 결과 복사' : '복사'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  testID="unified-ocr-insert-btn"
                  disabled={!reviewedOcrText}
                  style={[
                    styles.ocrFooterPrimaryBtn,
                    !reviewedOcrText && { opacity: 0.45 },
                  ]}
                  onPress={() => {
                    const insertTxt = reviewedOcrText;
                    if (!insertTxt) return;
                    pushFormattingUndo(true, 'OCR 텍스트 삽입');
                    const sel = contentInputRef.current?.getSelection() || selectionRange;
                    const start = Math.max(0, Math.min(content.length, sel.start ?? content.length));
                    const end = Math.max(start, Math.min(content.length, sel.end ?? start));
                    const prefixNeedBreak =
                      start > 0 && content[start - 1] !== '\n' && !content.slice(0, start).endsWith(' ')
                        ? '\n'
                        : '';
                    const nextContent =
                      content.slice(0, start) + prefixNeedBreak + insertTxt + content.slice(end);
                    setContent(nextContent);
                    setContentSpans(spliceTextWithSpans(content, nextContent, contentSpans));
                    setImages((prev) => adjustImageParagraphAnchors(content, nextContent, prev));
                    setIsEditMode(true);
                    closeOcrReview();
                    showToast('📝 커서 위치에 인식된 텍스트를 삽입했습니다');
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="커서 위치에 삽입"
                >
                  <Text style={styles.ocrFooterPrimaryText}>
                    {(ocrReviewState?.targetImages.length ?? 0) > 1 ? '전체 결과 삽입' : '커서 위치에 삽입'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  testID="unified-ocr-save-search-btn"
                  disabled={!reviewedOcrText}
                  style={[
                    styles.ocrFooterSearchBtn,
                    !reviewedOcrText && { opacity: 0.45 },
                  ]}
                  onPress={() => {
                    if (!ocrReviewState || !reviewedOcrText) return;
                    pushFormattingUndo(true, 'OCR 검색 색인 저장');
                    const targets = new Map(ocrReviewState.targetImages.map((img) => [img.id, img]));
                    const nowTs = Date.now();
                    setImages((prev) =>
                      prev.map((img) => {
                        const target = targets.get(img.id);
                        const specific = ocrReviewState.perImageTexts[img.id]?.trim();
                        if (!target || target.uri !== img.uri || !specific) return img;
                        return {
                          ...img,
                          ocrText: specific,
                          ocrUpdatedAt: nowTs,
                          ocrCropRect: ocrReviewState.scope === 'crop' && target.cropRect
                            ? { ...target.cropRect }
                            : null,
                          ocrOutdated: false,
                        };
                      })
                    );
                    closeOcrReview();
                    showToast('🔍 인식 텍스트를 검색 색인에 저장했습니다');
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="검색에 저장"
                >
                  <Text style={styles.ocrFooterPrimaryText}>검색에 저장</Text>
                </TouchableOpacity>
              </View>
            </View>
          </TouchableOpacity>
        </Modal>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    position: 'relative',
  },
  imagesSection: {
    marginBottom: 8,
  },
  imageToolPill: {
    backgroundColor: '#EFF6FF',
    borderColor: '#93C5FD',
  },
  dropOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(37, 99, 235, 0.14)',
    zIndex: 999,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  dropOverlayCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: '#2563EB',
    borderRadius: 18,
    paddingHorizontal: 28,
    paddingVertical: 24,
    alignItems: 'center',
    gap: 8,
    maxWidth: 360,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.15,
    shadowRadius: 18,
    elevation: 10,
  },
  dropOverlayTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#1D4ED8',
  },
  dropOverlaySub: {
    fontSize: 12.5,
    color: '#475569',
    textAlign: 'center',
    lineHeight: 18,
  },
  keyboardContainer: {
    flex: 1,
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    backgroundColor: 'rgba(255,255,255,0.4)',
    gap: 8,
  },
  backBtn: {
    padding: 6,
    borderRadius: 8,
  },
  headerTitleInput: {
    flex: 1,
    fontSize: 18,
    fontWeight: '700',
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  headerTitleReadWrap: {
    flex: 1,
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  headerTitleText: {
    fontSize: 18,
    fontWeight: '700',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  completeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#059669',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    marginRight: 4,
  },
  completeBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  editBtnHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    marginRight: 4,
  },
  editBtnHeaderText: {
    color: '#2563EB',
    fontSize: 13,
    fontWeight: '700',
  },
  iconBtn: {
    padding: 7,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnActive: {
    backgroundColor: '#DBEAFE',
  },
  iconBtnActiveRed: {
    backgroundColor: '#FEE2E2',
  },
  colorTileHeaderBtn: {
    width: 30,
    height: 30,
    borderRadius: 8,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.12,
    shadowRadius: 2,
    elevation: 2,
  },
  colorTileInner: {
    width: '100%',
    height: '100%',
    borderRadius: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaPanel: {
    backgroundColor: 'rgba(255,255,255,0.92)',
    borderBottomWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
  },
  metaRowScroll: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  metaGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  metaGroupLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#475569',
    marginRight: 2,
  },
  metaChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  metaChipActive: {
    backgroundColor: '#DBEAFE',
    borderColor: '#3B82F6',
  },
  metaChipText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#475569',
  },
  metaChipTextActive: {
    color: '#1D4ED8',
    fontWeight: '700',
  },
  metaDivider: {
    width: 1,
    height: 18,
    backgroundColor: '#CBD5E1',
    marginHorizontal: 4,
  },
  metaTagStickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  tagInputBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 10,
    paddingVertical: 5,
    gap: 6,
  },
  tagTextInput: {
    flex: 1,
    fontSize: 12.5,
    color: '#1E293B',
    padding: 0,
  },
  tagAddMiniBtn: {
    backgroundColor: '#2563EB',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  tagAddMiniBtnText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  stickerOpenBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#F3E8FF',
    borderWidth: 1,
    borderColor: '#DDD6FE',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  stickerOpenBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#6D28D9',
  },
  activeBadgesStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  stickerBadgePill: {
    backgroundColor: 'rgba(255,255,255,0.85)',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.08)',
  },
  stickerBadgeEmoji: {
    fontSize: 15,
  },
  tagBadgePill: {
    backgroundColor: 'rgba(255,255,255,0.8)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.1)',
  },
  tagBadgeText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#334155',
  },
  inNoteSearchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    marginHorizontal: 14,
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  inNoteSearchInput: {
    flex: 1,
    fontSize: 13.5,
    color: '#1E293B',
    padding: 0,
  },
  searchMatchPill: {
    backgroundColor: '#FEF08A',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
  },
  searchMatchPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#854D0E',
  },
  searchCloseBtn: {
    padding: 4,
  },
  searchHighlight: {
    backgroundColor: '#FDE047',
    color: '#854D0E',
    fontWeight: '700',
    borderRadius: 2,
  },
  audioStudioWrap: {
    paddingHorizontal: 16,
    paddingTop: 6,
  },
  scrollArea: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 40,
  },
  contentTextEditor: {
    flex: 1,
    minHeight: 480,
    padding: 0,
  },
  readOnlyContainer: {
    minHeight: 460,
    flex: 1,
  },
  contentTextRead: {
    letterSpacing: 0.2,
  },
  emptyContentHint: {
    fontSize: 15,
    fontStyle: 'italic',
    paddingTop: 8,
  },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderTopWidth: 1,
    backgroundColor: 'rgba(255,255,255,0.72)',
  },
  quickTools: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'nowrap',
    gap: 6,
    paddingRight: 4,
  },
  editModeSwitchBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#2563EB',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  editModeSwitchText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  toolPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.88)',
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.08)',
  },
  toolPillActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#93C5FD',
  },
  toolPillText: {
    fontSize: 12,
    fontWeight: '600',
  },
  counterText: {
    fontSize: 11,
    fontWeight: '600',
    flexShrink: 0,
  },
  toastWrap: {
    position: 'absolute',
    bottom: 60,
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 999,
  },
  toastPill: {
    backgroundColor: 'rgba(15, 23, 42, 0.92)',
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
    elevation: 6,
  },
  toastText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
  dropInsertionLine: {
    borderTopWidth: 3,
    borderTopColor: '#2563EB',
    backgroundColor: '#EFF6FF',
    paddingVertical: 4,
    paddingHorizontal: 8,
    zIndex: 100,
    borderRadius: 6,
  },
  dropInsertionLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: '#1D4ED8',
    textAlign: 'center',
  },
  ocrModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  ocrModalCard: {
    width: '100%',
    maxWidth: 460,
    maxHeight: '86%',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    gap: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.22,
    shadowRadius: 20,
    elevation: 12,
  },
  ocrModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  ocrModalTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0F172A',
  },
  ocrScopeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  ocrScopeLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
  },
  ocrScopeBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  ocrScopeBtnActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#2563EB',
  },
  ocrScopeBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#475569',
  },
  ocrScopeBtnTextActive: {
    color: '#1D4ED8',
  },
  ocrStatusBox: {
    minHeight: 110,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 16,
  },
  ocrStatusText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#334155',
  },
  ocrErrorBox: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    borderRadius: 8,
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  ocrErrorText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#B91C1C',
    flex: 1,
  },
  ocrRetryBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    backgroundColor: '#DC2626',
  },
  ocrRetryText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  ocrEmptyBox: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 8,
    padding: 9,
  },
  ocrEmptyText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#92400E',
  },
  ocrResultInput: {
    minHeight: 130,
    maxHeight: 230,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    padding: 10,
    fontSize: 13,
    lineHeight: 20,
    color: '#0F172A',
  },
  ocrFooterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
    paddingTop: 4,
  },
  ocrFooterSecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  ocrFooterSecondaryText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  ocrFooterPrimaryBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#2563EB',
  },
  ocrFooterSearchBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#059669',
  },
  ocrFooterPrimaryText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  ocrModalCardWide: {
    maxWidth: 680,
  },
  ocrPlatformBanner: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    gap: 2,
  },
  ocrPlatformBannerWarn: {
    backgroundColor: '#FFF7ED',
    borderColor: '#FED7AA',
  },
  ocrPlatformBannerText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#1E3A8A',
  },
  ocrPlatformBannerSub: {
    fontSize: 11,
    fontWeight: '600',
    color: '#2563EB',
  },
  ocrSideBySideRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 12,
  },
  ocrSideBySideStack: {
    flexDirection: 'column',
  },
  ocrPreviewPane: {
    width: 196,
    gap: 6,
  },
  ocrPreviewPaneFull: {
    width: '100%',
  },
  ocrImgTabChip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  ocrImgTabChipActive: {
    backgroundColor: '#DBEAFE',
    borderColor: '#2563EB',
  },
  ocrImgTabText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  ocrImgTabTextActive: {
    color: '#1D4ED8',
  },
  ocrPreviewFrame: {
    width: '100%',
    height: 170,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#F8FAFC',
    overflow: 'hidden',
    position: 'relative',
  },
  ocrPreviewMetaRow: {
    gap: 2,
  },
  ocrPreviewMetaText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
  },
  ocrOutdatedMiniText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#B45309',
  },
  ocrTextPane: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
});
