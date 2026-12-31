import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  Note,
  Board,
  ViewMode,
  FilterOptions,
  NoteColorId,
  ChecklistItem,
  NoteImage,
  DecoStyle,
  WidgetConfig,
  WidgetSize,
  ReminderInfo,
  SortOption,
  LunarDisplayMode,
  EditorTab,
  EditorMode,
  FreeHandStroke,
  PdfSourceLink,
  ExcerptBlock,
  SmartBoardDefinition,
  SmartBoardQuery,
  ReviewFlashcard,
  FlashcardType,
  FlashcardReviewRating,
  CanvasNoteLink,
  CanvasRelationType,
  NoteVersionSnapshot,
  WorkspaceSessionState,
  StudyPack,
  StudyPackItem,
  OcrGlossaryEntry,
  CanvasZone,
  WorkspaceUiPrefs,
  PdfViewLayout,
  NOTE_SCHEMA_VERSION,
} from '../types/note';
import { migrateNotesToV2, migrateNoteToV2 } from '../utils/schemaMigration';
import { DEFAULT_BOARDS } from '../constants/colors';
import { INITIAL_MOCK_NOTES } from '../constants/mockData';
import {
  sanitizeNotesForBackup,
  saveAutoBackupSnapshot,
  saveAutoBackupSnapshotNow,
} from '../utils/autoBackup';
import {
  NOTES_STORAGE_KEY,
  persistNotes as rawPersistNotes,
  persistRestoredData,
  recordBaselineNotes,
  setOnNotesMergedListener,
  waitForNotesWrite,
} from '../utils/notePersistence';
import {
  createExcerptBlock,
  getEffectiveLockState,
  getNormalizedExcerptBlocks,
  PdfSourceLinkStatus,
  resolvePdfSourceLink,
} from '../utils/pdfSourceLink';
import { setGlobalHapticsEnabled } from '../utils/haptics';
import { localDateString } from '../utils/localDate';
import {
  computeBackupAssetSummary,
  normalizePortableAttachmentsOnRestore,
  validateBackupPayload,
} from '../utils/backupInspector';
import { BUILT_IN_SMART_BOARDS } from '../utils/unifiedSearch';
import {
  appendVersionSnapshotToNote,
  buildCitationSummaryMarkdown,
  CitationSummaryOptions,
  cloneChecklistItemsForDuplicate,
  cloneExcerptBlocksForDuplicate,
  createFlashcardFromExcerpt,
  createNoteVersionSnapshot,
  evaluateFlashcardReview,
  findExistingNotesByClipUrl,
  normalizeClipUrl,
  syncLinkedChecklistCompletionInNotes,
} from '../utils/knowledgeWorkflow';
import {
  collectPdfBinariesForNotes,
  collectSyncPdfBinariesForNotes,
  pruneUnreferencedPdfBinaries,
  restorePdfBinariesFromBackup,
} from '../utils/pdfEngine';
import {
  cancelNoteReminderNotification,
  resyncAllNoteReminders,
  showWebReminderNotification,
  syncNoteReminderSchedule,
} from '../utils/reminderNotifications';
import {
  applyPenFavoriteSlot,
  createDefaultPenPreferences,
  persistPenPreferences,
  sanitizePenPreferences,
  saveWorkingPenToFavoriteSlot,
  selectWorkingPenTool,
  setWorkingPenColor,
  setWorkingPenWidth,
  SharedPenPreferences,
  SharedPenToolKind,
  STORAGE_KEY_PEN_PREFS,
  togglePenEraser,
} from '../utils/penToolPrefs';

export type SearchResultCategory = 'all' | 'memo' | 'pdf_text' | 'excerpt' | 'annotation';

export interface BatchNoteUndoSnapshot {
  id: string;
  boardId?: string;
  tags: string[];
  isArchived?: boolean;
  isDeleted?: boolean;
  deletedAt?: number;
  color: NoteColorId;
  isInbox?: boolean;
  changedFields?: Array<'boardId' | 'tags' | 'isArchived' | 'isDeleted' | 'color' | 'isInbox'>;
  addedTags?: string[];
  removedTags?: string[];
}

export interface PdfSourceLinkOpenResult {
  ok: boolean;
  status: PdfSourceLinkStatus;
  message: string;
}

export interface PdfLinkIssueModalState {
  status: 'ambiguous' | 'in_trash' | 'missing';
  link: PdfSourceLink;
  docTitle: string;
  message: string;
  candidates: Note[];
  trashedNote?: Note | null;
}

export function parseReminderScheduledDate(reminder?: Pick<ReminderInfo, 'date' | 'time'> | null): Date | null {
  if (!reminder?.date || !reminder.time) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(reminder.date) || !/^\d{2}:\d{2}$/.test(reminder.time)) return null;
  const dateParts = reminder.date.split('-').map(Number);
  const timeParts = reminder.time.split(':').map(Number);
  if (dateParts.length !== 3 || timeParts.length < 2) return null;
  const [y, m, d] = dateParts;
  const [hh, mm] = timeParts;
  if (
    !Number.isInteger(y) ||
    !Number.isInteger(m) ||
    !Number.isInteger(d) ||
    !Number.isInteger(hh) ||
    !Number.isInteger(mm) ||
    m < 1 ||
    m > 12 ||
    d < 1 ||
    d > 31 ||
    hh < 0 ||
    hh > 23 ||
    mm < 0 ||
    mm > 59
  ) {
    return null;
  }
  const dt = new Date(y, m - 1, d, hh, mm, 0, 0);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d || dt.getHours() !== hh || dt.getMinutes() !== mm) {
    return null;
  }
  return dt;
}

function formatYmdLocal(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

function advanceRepeatingReminder(reminder: ReminderInfo, now: Date): ReminderInfo {
  const repeat = reminder.repeat || 'none';
  if (repeat === 'none') {
    return { ...reminder, isCompleted: true };
  }
  const baseReminder: ReminderInfo =
    reminder.baseDate
      ? {
          ...reminder,
          date: reminder.baseDate,
          time: reminder.baseTime ?? reminder.time,
        }
      : reminder;
  const scheduled = parseReminderScheduledDate(baseReminder);
  if (!scheduled) {
    return { ...reminder, isCompleted: true };
  }
  const anchorDay = reminder.repeatDay || scheduled.getDate();
  const next = new Date(scheduled.getTime());

  let guard = 0;
  while (next.getTime() <= now.getTime() && guard < 1000) {
    guard++;
    if (repeat === 'daily') {
      next.setDate(next.getDate() + 1);
    } else if (repeat === 'weekly') {
      next.setDate(next.getDate() + 7);
    } else if (repeat === 'monthly') {
      const targetYear = next.getFullYear();
      const targetMonth = next.getMonth() + 1;
      const lastDay = new Date(targetYear, targetMonth + 1, 0).getDate();
      next.setFullYear(targetYear, targetMonth, Math.min(anchorDay, lastDay));
    }
  }

  return {
    ...reminder,
    date: formatYmdLocal(next),
    time: baseReminder.time,
    repeatDay: repeat === 'monthly' ? anchorDay : reminder.repeatDay,
    baseDate: undefined,
    baseTime: undefined,
    isCompleted: false,
  };
}

/**
 * 반복 알림이 특정 달력 날짜(YYYY-MM-DD)에 표시되어야 하는지 advanceRepeatingReminder와 동일한 규칙으로 계산합니다.
 * (예: 매월 31일 반복 알림은 2월에 28/29일, 4·6·9·11월에 30일로 자동 말일 보정)
 */
export function doesReminderOccurOnDate(
  reminder: ReminderInfo | undefined | null,
  targetDateStr: string
): boolean {
  if (!reminder?.date || !targetDateStr) return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(reminder.date) || !/^\d{4}-\d{2}-\d{2}$/.test(targetDateStr)) {
    return false;
  }
  if (targetDateStr === reminder.date) return true;

  const repeat = reminder.repeat || 'none';
  if (repeat === 'none' || targetDateStr < reminder.date) return false;

  const [sy, sm, sd] = reminder.date.split('-').map(Number);
  const [ty, tm, td] = targetDateStr.split('-').map(Number);

  if (repeat === 'daily') {
    return targetDateStr > reminder.date;
  }
  if (repeat === 'weekly') {
    return new Date(sy, sm - 1, sd).getDay() === new Date(ty, tm - 1, td).getDay();
  }
  if (repeat === 'monthly') {
    const isLaterMonth = ty > sy || (ty === sy && tm > sm);
    if (!isLaterMonth) return false;
    const anchorDay = reminder.repeatDay || sd;
    const lastDayInTargetMonth = new Date(ty, tm, 0).getDate();
    return td === Math.min(anchorDay, lastDayInTargetMonth);
  }
  return false;
}

const STORAGE_KEY_NOTES = NOTES_STORAGE_KEY;
let restoreInProgress = false;
const STORAGE_KEY_BOARDS = '@stickycraft_boards_v1';
const STORAGE_KEY_VIEWMODE = '@stickycraft_viewmode_v1';
const STORAGE_KEY_WIDGETS = '@stickycraft_widgets_v1';
const STORAGE_KEY_PIN = '@stickycraft_master_pin_v1';
const STORAGE_KEY_CANVAS_STROKES = '@stickycraft_canvas_strokes_v1';
const STORAGE_KEY_SORT = '@stickycraft_sort_v1';
const STORAGE_KEY_LAYOUT = '@stickycraft_layout_v1';
const STORAGE_KEY_LUNAR = '@stickycraft_lunar_mode_v1';
const STORAGE_KEY_CALENDAR_STICKERS = '@stickycraft_calendar_stickers_v1';
const STORAGE_KEY_AUTOBACKUP_ENABLED = '@stickycraft_autobackup_enabled_v1';
const STORAGE_KEY_WRITING_SOUND = '@stickycraft_writing_sound_v1';
const STORAGE_KEY_STYLUS_ONLY = '@stickycraft_stylus_only_v1';
const STORAGE_KEY_HAPTICS = '@stickycraft_haptics_v1';
const STORAGE_KEY_SMART_BOARDS = '@stickycraft_smart_boards_v1';
const STORAGE_KEY_FLASHCARDS = '@stickycraft_flashcards_v1';
const STORAGE_KEY_CANVAS_LINKS = '@stickycraft_canvas_links_v1';
const STORAGE_KEY_WORKSPACE_SESSION = '@stickycraft_workspace_session_v1';
const STORAGE_KEY_CALENDAR_VIEW = '@stickycraft_calendar_view_v1';
const STORAGE_KEY_STUDY_PACKS = '@stickycraft_study_packs_v2';
const STORAGE_KEY_OCR_GLOSSARY = '@stickycraft_ocr_glossary_v2';
const STORAGE_KEY_CANVAS_ZONES = '@stickycraft_canvas_zones_v2';
const STORAGE_KEY_UI_PREFS = '@stickycraft_ui_prefs_v2';

const isValidCalendarDateYmd = (value?: string | null): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

const isValidCalendarMonthYm = (value?: string | null): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}$/.test(value);

// 2D 캔버스에서 메모끼리 서로 겹치지 않고 자기 자리를 지키도록 하는 정밀 AABB 충돌 방지 좌표 탐색 엔진
const CARD_WIDTH = 280;
const CARD_GAP_X = 28;
const CARD_GAP_Y = 28;
const GRID_STEP_X = 320;
const GRID_STEP_Y = 560;

export function estimateNoteCardHeight(note?: Partial<Note> | null): number {
  if (!note) return 380;
  let h = 195; // 드래그 핸들 바 + 상단 툴바 + 제목 + 하단 여백

  const isPdf =
    note.noteType === 'pdf' ||
    !!note.pdfUri ||
    (note.pdfPages && note.pdfPages.length > 0) ||
    !!note.title?.toLowerCase?.().includes('.pdf');
  if (isPdf) {
    h += 215;
  } else if (note.noteType === 'canvas' || (note.strokes && note.strokes.length > 0) || note.freeDrawingData) {
    h += 185;
  }

  const audioCount = note.audioNotes?.length || 0;
  if (audioCount > 0) {
    h += Math.min(2, audioCount) * 108;
  }

  const imgCount = note.images?.length || 0;
  if (imgCount > 0) {
    h += 165;
  }

  const checkCount = note.checklist?.length || 0;
  if (checkCount > 0) {
    h += Math.min(220, 44 + checkCount * 30);
  }

  if (!isPdf && note.content) {
    const lineEst = Math.ceil(note.content.length / 26) + (note.content.match(/\n/g)?.length || 0);
    h += Math.min(210, Math.max(40, lineEst * 18));
  }

  if (note.tags && note.tags.length > 0) {
    h += 32;
  }

  return Math.max(240, Math.min(560, h));
}

export function findNonOverlappingPosition(
  desiredX: number,
  desiredY: number,
  existingNotes: Note[],
  excludeId?: string,
  activeBoardId: string = 'all',
  targetNote?: Partial<Note> | null
): { x: number; y: number } {
  const clampedX = Math.max(20, Math.min(2260, Math.round(desiredX)));
  const clampedY = Math.max(20, Math.min(2200, Math.round(desiredY)));

  const resolvedTarget = targetNote || (excludeId ? existingNotes.find((n) => n.id === excludeId) : null);
  const myHeight = estimateNoteCardHeight(resolvedTarget);

  const peers = existingNotes
    .filter((n) => {
      if (n.isDeleted || n.isArchived) return false;
      if (excludeId && n.id === excludeId) return false;
      if (activeBoardId !== 'all' && n.boardId !== activeBoardId) return false;
      return true;
    })
    .map((p) => ({
      x: p.canvasX ?? 40,
      y: p.canvasY ?? 40,
      w: CARD_WIDTH,
      h: estimateNoteCardHeight(p),
    }));

  const hasCollision = (cx: number, cy: number) => {
    return peers.some((p) => {
      const overlapX = cx < p.x + p.w + CARD_GAP_X && cx + CARD_WIDTH + CARD_GAP_X > p.x;
      const overlapY = cy < p.y + p.h + CARD_GAP_Y && cy + myHeight + CARD_GAP_Y > p.y;
      return overlapX && overlapY;
    });
  };

  if (!hasCollision(clampedX, clampedY)) {
    return { x: clampedX, y: clampedY };
  }

  // 1차: 충돌하는 피어의 바로 오른쪽/왼쪽/아래/위 등 밀어내기 후보 + 8방향 인접 슬롯 중 가장 가까운 빈 자리 탐색
  const candidates: Array<{ x: number; y: number }> = [];
  for (const p of peers) {
    const overlapX = clampedX < p.x + p.w + CARD_GAP_X && clampedX + CARD_WIDTH + CARD_GAP_X > p.x;
    const overlapY = clampedY < p.y + p.h + CARD_GAP_Y && clampedY + myHeight + CARD_GAP_Y > p.y;
    if (overlapX && overlapY) {
      candidates.push(
        { x: p.x + p.w + CARD_GAP_X, y: clampedY },
        { x: p.x - CARD_WIDTH - CARD_GAP_X, y: clampedY },
        { x: clampedX, y: p.y + p.h + CARD_GAP_Y },
        { x: clampedX, y: p.y - myHeight - CARD_GAP_Y }
      );
    }
  }

  const nearbyOffsets = [
    { dx: GRID_STEP_X, dy: 0 },
    { dx: -GRID_STEP_X, dy: 0 },
    { dx: 0, dy: myHeight + CARD_GAP_Y },
    { dx: 0, dy: -(myHeight + CARD_GAP_Y) },
    { dx: 0, dy: GRID_STEP_Y },
    { dx: GRID_STEP_X, dy: GRID_STEP_Y },
    { dx: -GRID_STEP_X, dy: GRID_STEP_Y },
    { dx: GRID_STEP_X, dy: -GRID_STEP_Y },
    { dx: -GRID_STEP_X, dy: -GRID_STEP_Y },
  ];
  for (const off of nearbyOffsets) {
    candidates.push({ x: clampedX + off.dx, y: clampedY + off.dy });
  }

  let bestCandidate: { x: number; y: number } | null = null;
  let bestDist = Infinity;

  for (const c of candidates) {
    const tx = Math.max(20, Math.min(2260, Math.round(c.x)));
    const ty = Math.max(20, Math.min(2200, Math.round(c.y)));
    if (!hasCollision(tx, ty)) {
      const dist = Math.hypot(tx - clampedX, ty - clampedY);
      if (dist < bestDist) {
        bestDist = dist;
        bestCandidate = { x: tx, y: ty };
      }
    }
  }

  if (bestCandidate) {
    return bestCandidate;
  }

  // 2차: 4열 정규 그리드 슬롯 순차 탐색
  for (let row = 0; row < 20; row++) {
    for (let col = 0; col < 4; col++) {
      const gx = 40 + col * GRID_STEP_X;
      const gy = 40 + row * GRID_STEP_Y;
      if (!hasCollision(gx, gy)) {
        return { x: gx, y: gy };
      }
    }
  }

  return { x: clampedX, y: clampedY };
}

interface NoteState {
  notes: Note[];
  boards: Board[];
  activeBoardId: string;
  viewMode: ViewMode;
  filters: FilterOptions;
  isSearchOpen: boolean;
  selectedNoteForEdit: Note | null;
  isEditorOpen: boolean;
  activeImageModalUri: string | null;
  activeImageModalCropRect: { nx: number; ny: number; nw: number; nh: number } | null;
  activeImageModalPins: import('../types/note').ImageAnnotationPin[] | null;
  isLoading: boolean;
  storageLoadError: string | null;
  storageSaveError: string | null;
  clearStorageSaveError: () => void;
  retryPersistNotes: () => Promise<boolean>;
  isBackupModalOpen: boolean;
  openBackupModal: () => void;
  closeBackupModal: () => void;

  // ColorNote 기능 1: 홈 화면 위젯 (Widget Studio)
  widgets: WidgetConfig[];
  isWidgetModalOpen: boolean;
  widgetTargetNote: Note | null;
  openWidgetModal: (note: Note) => void;
  closeWidgetModal: () => void;
  addWidget: (noteId: string, size?: WidgetSize, opacity?: number, showDeco?: boolean) => void;
  removeWidget: (id: string) => void;
  updateWidget: (id: string, partial: Partial<WidgetConfig>) => void;

  // ColorNote 기능 2: 메모 잠금 및 마스터 PIN
  masterPin: string | null;
  setMasterPin: (pin: string) => void;
  isLockModalOpen: boolean;
  lockTargetNote: Note | null;
  lockCallback: (() => void) | null;
  openLockModal: (note: Note, onSuccess: () => void) => void;
  closeLockModal: () => void;
  toggleNoteLock: (id: string, pin?: string) => void;

  // ColorNote 기능 3: 휴지통(Trash) & 보관함(Archive) 시스템
  deleteNote: (id: string) => void; // 휴지통 이동 (Soft Delete)
  restoreNote: (id: string) => void; // 휴지통에서 복원
  permanentDeleteNote: (id: string) => void; // 영구 삭제
  emptyTrash: () => void; // 휴지통 비우기
  toggleArchiveNote: (id: string) => void; // 보관함 토글
  lastArchiveUndo: {
    noteIds: string[];
    previous: Array<{ id: string; isArchived?: boolean }>;
  } | null;
  undoLastArchive: () => void;
  batchUpdateNotes: (
    noteIds: string[],
    patch: {
      boardId?: string;
      addTags?: string[];
      removeTags?: string[];
      isArchived?: boolean;
      isDeleted?: boolean;
      color?: NoteColorId;
      isInbox?: boolean;
    }
  ) => BatchNoteUndoSnapshot[];
  undoBatchNoteUpdate: (previousStates: BatchNoteUndoSnapshot[]) => void;

  // ColorNote 기능 4: 리마인더 & 알람
  setNoteReminder: (id: string, reminder?: ReminderInfo, options?: { skipSchedule?: boolean }) => void;
  isReminderModalOpen: boolean;
  reminderTargetNote: Note | null;
  openReminderModal: (note: Note) => void;
  closeReminderModal: () => void;

  // ColorNote 기능: 휴지통 & 보관함 모달
  isTrashModalOpen: boolean;
  trashModalInitialTab: 'trash' | 'archive';
  openTrashModal: (tab?: 'trash' | 'archive') => void;
  closeTrashModal: () => void;

  // ColorNote 기능 5: 정렬 (수정일, 생성일, 가나다, 색상, 알림)
  setSortBy: (sort: SortOption) => void;

  // ColorNote 기능 6: 캘린더 뷰 날짜 및 표시 월 선택
  selectedCalendarDate: string;
  calendarViewMonth: string;
  setSelectedCalendarDate: (date: string) => void;
  setCalendarViewMonth: (yearMonth: string) => void;

  // ColorNote 기능 7: 음력 날짜 표시 설정
  lunarDisplayMode: LunarDisplayMode;
  setLunarDisplayMode: (mode: LunarDisplayMode) => void;

  // ColorNote 기능 8: 달력 기념일 / 아이콘 스티커
  calendarDateStickers: Record<string, { emoji: string; label?: string }>;
  setCalendarDateSticker: (dateStr: string, sticker?: { emoji: string; label?: string }) => void;

  // ColorNote 기능 9: 자동 백업 옵션, 필기 사각사각 사운드, 전용 펜 & 햅틱 설정
  autoBackupEnabled: boolean;
  setAutoBackupEnabled: (enabled: boolean) => void;
  writingSoundEnabled: boolean;
  setWritingSoundEnabled: (enabled: boolean) => void;
  stylusOnlyMode: boolean;
  setStylusOnlyMode: (enabled: boolean) => void;
  hapticsEnabled: boolean;
  setHapticsEnabled: (enabled: boolean) => void;

  // ColorNote 기능 10: 실시간 알람 상태 & 스누즈/해제
  activeAlarmNote: Note | null;
  setActiveAlarmNote: (note: Note | null) => void;
  checkPendingAlarms: () => void;
  snoozeAlarm: (noteId: string, minutes?: number) => void;
  dismissAlarm: (noteId: string) => void;

  // Actions
  loadInitialData: () => Promise<void>;
  syncFromStorage: () => Promise<void>;
  addNote: (
    data: Omit<Note, 'id' | 'createdAt' | 'updatedAt' | 'zIndex' | 'canvasX' | 'canvasY' | 'rotation'>,
    destinationBoardId?: string
  ) => string;
  updateNote: (id: string, data: Partial<Note>) => void;
  duplicateNote: (
    id: string,
    options?: { targetBoardId?: string; linkMode?: 'independent' | 'preserve_links' }
  ) => string;
  togglePin: (id: string) => void;
  toggleChecklistItem: (noteId: string, itemId: string) => void;
  updateCanvasPosition: (id: string, x: number, y: number) => void;
  bringToFront: (id: string) => void;

  // Navigation & Board
  setActiveBoardId: (boardId: string) => void;
  setViewMode: (mode: ViewMode) => void;
  toggleViewMode: () => void;
  addBoard: (name: string, icon?: string) => void;
  renameBoard: (id: string, name: string, icon?: string) => void;
  getBoardDeleteImpact: (boardId: string) => {
    noteCount: number;
    crossBoardLinkCount: number;
    smartBoardCount: number;
  };
  deleteBoard: (id: string, options?: { targetBoardId?: string }) => void;

  // Filters & Search
  setSearchQuery: (query: string) => void;
  setSelectedTag: (tag: string | null) => void;
  setSelectedColor: (color: NoteColorId | null) => void;
  toggleFilterPinned: () => void;
  toggleFilterImages: () => void;
  toggleFilterChecklist: () => void;
  resetFilters: () => void;
  setIsSearchOpen: (open: boolean) => void;
  searchScopeToCurrentBoard: boolean;
  searchIncludeArchived: boolean;
  setSearchScopeToCurrentBoard: (scoped: boolean) => void;
  setSearchIncludeArchived: (include: boolean) => void;
  recentlyMovedNoteId: string | null;
  setRecentlyMovedNoteId: (noteId: string | null) => void;
  setListLayout: (layout: 'grid' | 'list') => void;

  // ColorNote 체크리스트 전용 액션
  checkAllChecklist: (noteId: string) => void;
  uncheckAllChecklist: (noteId: string) => void;
  toggleAutoSortChecked: (noteId: string) => void;

  // 벤치마크 1:1 전용 에디터 및 작업 공간 상태
  activeEditorType: 'text' | 'checklist' | 'canvas' | 'pdf' | null;
  isCreateNoteSheetOpen: boolean;
  selectedNoteForDedicatedEditor: Note | null;
  autoStartVoiceRecording: boolean;
  pendingCalendarDate: string | null;
  draftBoardId: string | null;
  setPendingCalendarDate: (date: string | null) => void;
  openCreateNoteSheet: () => void;
  closeCreateNoteSheet: () => void;
  openColorNoteTextEditor: (note?: Note | null, autoRecord?: boolean, destinationBoardId?: string) => void;
  openColorNoteChecklistEditor: (note?: Note | null, destinationBoardId?: string) => void;
  openCanvasWorkspace: (note?: Note | null, destinationBoardId?: string) => void;
  openPdfWorkspace: (note?: Note | null, destinationBoardId?: string) => void;
  closeDedicatedEditor: () => void;
  arrangeCanvasNotes: (targetNoteIds?: string[]) => void;

  // Modals
  openNewNoteEditor: (initialMode?: EditorMode | any, initialTabType?: EditorTab['type']) => void;
  openEditNoteEditor: (note: Note, bypassLockCheck?: boolean) => void;
  closeEditor: () => void;
  openImageViewer: (
    uri: string,
    options?: {
      cropRect?: { nx: number; ny: number; nw: number; nh: number } | null;
      pins?: import('../types/note').ImageAnnotationPin[] | null;
    }
  ) => void;
  closeImageViewer: () => void;

  // Noteshelf / Jnotes 스타일 다중 탭 & 모드 시스템
  editorMode: EditorMode;
  setEditorMode: (mode: EditorMode) => void;
  editorTabs: EditorTab[];
  activeEditorTabId: string;
  addEditorTab: (tab: Omit<EditorTab, 'id'>) => string;
  closeEditorTab: (id: string) => void;
  setActiveEditorTab: (id: string) => void;
  updateEditorTab: (id: string, partial: Partial<EditorTab>) => void;

  // 영역 캡처 스니펫 (PDF나 캔버스에서 캡처한 이미지 클립보드)
  capturedSnippet: string | null;
  setCapturedSnippet: (data: string | null) => void;

  // 기기간 공유 & 동기화 모달
  isDeviceSyncModalOpen: boolean;
  openDeviceSyncModal: () => void;
  closeDeviceSyncModal: () => void;

  // Backup / Reset
  inspectBackupExportScope: (options?: BackupExportOptions) => BackupExportScopePreview;
  prepareCompleteProjectBackup: (
    options?: BackupExportOptions
  ) => Promise<PreparedCompleteBackupResult>;
  exportAllData: (options?: BackupExportOptions) => string;
  exportCompleteProjectBackup: (options?: BackupExportOptions) => Promise<string>;
  importAllData: (
    jsonData: string,
    options?: BackupImportOptions
  ) => Promise<boolean>;
  resetToMockData: () => Promise<boolean>;

  // 1. 발췌 독립 블록 (ExcerptBlock) 관리 액션
  addExcerptBlockToNote: (
    noteId: string,
    params: {
      excerptText?: string;
      imageUri?: string;
      interpretation?: string;
      question?: string;
      isImportant?: boolean;
      sourceLink: PdfSourceLink;
    }
  ) => ExcerptBlock | null;
  updateExcerptBlock: (
    noteId: string,
    blockId: string,
    partial: Partial<Omit<ExcerptBlock, 'id'>>
  ) => void;
  removeExcerptBlock: (noteId: string, blockId: string) => void;
  reorderExcerptBlocks: (
    noteId: string,
    fromIndexOrOrderedIds: number | string[],
    toIndex?: number
  ) => void;
  moveExcerptBlockToPosition: (
    noteId: string,
    blockId: string,
    targetPosition1Based: number
  ) => void;
  relinkExcerptToPdf: (
    noteId: string,
    excerptBlockId: string,
    targetPdfNoteId: string,
    targetPageNumber?: number
  ) => boolean;
  detachBrokenSourceLink: (noteId: string, excerptBlockId: string) => boolean;
  exportCitationSummaryDigest: (
    options?: CitationSummaryOptions & { noteIds?: string[] }
  ) => string;

  // 2. 저장된 검색 조건 & 스마트 보드 (Smart Boards)
  smartBoards: SmartBoardDefinition[];
  activeSmartBoardId: string | null;
  setActiveSmartBoardId: (smartBoardId: string | null) => void;
  saveSmartBoard: (
    name: string,
    query: SmartBoardQuery,
    description?: string,
    icon?: string
  ) => SmartBoardDefinition;
  updateSmartBoard: (
    smartBoardId: string,
    name: string,
    query: SmartBoardQuery,
    description?: string
  ) => SmartBoardDefinition | null;
  deleteSmartBoard: (smartBoardId: string) => void;

  // 3. 빠른 수집함 & 웹 클립 (Quick Inbox)
  captureToQuickInbox: (input: {
    title?: string;
    content?: string;
    url?: string;
    pageTitle?: string;
    selectedQuote?: string;
    images?: NoteImage[];
    boardId?: string;
    tags?: string[];
    duplicateUrlAction?: 'create_new' | 'append_existing';
  }) => { noteId: string; appendedToExisting: boolean };
  batchOrganizeInboxNotes: (
    noteIds: string[],
    updates: { boardId?: string; addTags?: string[] }
  ) => void;

  // 4. 캔버스 메모 간 의미 관계 연결선 (Canvas Semantic Note Links)
  canvasNoteLinks: CanvasNoteLink[];
  pendingCanvasLinkFromId: string | null;
  startCanvasLinkSelection: (fromNoteId: string | null) => void;
  completeCanvasLinkSelection: (
    toNoteId: string,
    relationType?: CanvasRelationType,
    label?: string
  ) => CanvasNoteLink | null;
  addCanvasNoteLink: (params: {
    fromNoteId: string;
    toNoteId: string;
    relationType?: CanvasRelationType;
    label?: string;
    boardId?: string;
    fromExcerptBlockId?: string;
    toExcerptBlockId?: string;
  }) => CanvasNoteLink;
  updateCanvasNoteLink: (
    linkId: string,
    partial: Partial<Pick<CanvasNoteLink, 'relationType' | 'label'>>
  ) => void;
  removeCanvasNoteLink: (linkId: string) => void;

  // 5. 발췌 복습 질문 카드 (Review Flashcards)
  flashcards: ReviewFlashcard[];
  createFlashcard: (params: {
    noteId: string;
    excerptBlockId?: string;
    type: FlashcardType;
    frontPrompt?: string;
    backAnswer?: string;
    clozeTarget?: string;
    occlusionRect?: { x: number; y: number; width: number; height: number };
    audioId?: string;
    audioTimestamp?: number;
  }) => ReviewFlashcard | null;
  reviewFlashcard: (cardId: string, rating: FlashcardReviewRating) => ReviewFlashcard | null;
  updateFlashcard: (
    cardId: string,
    partial: Partial<Pick<ReviewFlashcard, 'frontPrompt' | 'backAnswer' | 'type' | 'clozeTarget'>>
  ) => ReviewFlashcard | null;
  undoFlashcardReview: (
    cardId: string,
    previousCard: ReviewFlashcard,
    previousBlockReviewedAt?: number
  ) => ReviewFlashcard | null;
  deleteFlashcard: (cardId: string) => void;

  // 6. 체크리스트 항목별 일정·마감일·중요도 업데이트
  updateChecklistItemSchedule: (
    noteId: string,
    itemId: string,
    partial: Partial<
      Pick<
        ChecklistItem,
        'scheduledDate' | 'dueDate' | 'scheduledTime' | 'priority' | 'repeat' | 'text'
      >
    >
  ) => void;

  // 7. 메모별 변경 기록 (Version History) & 작업 공간 복원 (Workspace Session)
  saveNoteVersionSnapshot: (
    noteId: string,
    reason?: NoteVersionSnapshot['reason']
  ) => NoteVersionSnapshot | null;
  restoreNoteVersion: (
    noteId: string,
    versionId: string,
    mode?: 'as_copy' | 'in_place'
  ) => string | null;
  workspaceSession: WorkspaceSessionState | null;
  saveWorkspaceSession: (partial?: Partial<WorkspaceSessionState>) => void;
  restoreWorkspaceSession: () => {
    restored: boolean;
    status: 'ok' | 'locked' | 'deleted' | 'empty';
    message?: string;
  };

  // DrawNote 화이트보드 캔버스 필기 및 연결선 (보드별 필기 분리 지원)
  canvasBoardStrokes: FreeHandStroke[];
  addCanvasBoardStroke: (stroke: FreeHandStroke) => void;
  setCanvasBoardStrokes: (strokes: FreeHandStroke[]) => void;
  setBoardCanvasStrokes: (boardId: string, strokes: FreeHandStroke[]) => void;
  clearCanvasBoardStrokes: (boardId?: string) => void;

  // 3차/4차: 스티커 원문 보기(문서·페이지 고유 ID 및 발췌 영역 하이라이트) & 홈 통합 검색 쪽수 이동
  pendingPdfTarget: {
    noteId?: string;
    pageNumber?: number;
    pageId?: string;
    normRect?: { x: number; y: number; width: number; height: number };
    cropRect?: { x: number; y: number; width: number; height: number };
    excerptText?: string;
    searchQuery?: string;
  } | null;
  clearPendingPdfTarget: () => void;
  pdfLinkIssue: PdfLinkIssueModalState | null;
  clearPdfLinkIssue: () => void;
  openPdfSourceLink: (link: PdfSourceLink) => PdfSourceLinkOpenResult;
  openPdfLinkCandidate: (targetNote: Note, link: PdfSourceLink) => void;
  openPdfNoteAtPage: (
    note: Note,
    pageNumber: number,
    searchQuery?: string,
    bypassLockCheck?: boolean
  ) => void;

  // 통합 검색 전체 결과 화면 및 스크롤/필터 상태 복원
  isFullSearchOpen: boolean;
  searchCategoryFilter: SearchResultCategory;
  searchScrollOffset: number;
  setIsFullSearchOpen: (open: boolean) => void;
  setSearchCategoryFilter: (cat: SearchResultCategory) => void;
  setSearchScrollOffset: (offset: number) => void;

  // 스키마 v2 (101–200) 확장 상태 & 액션
  studyPacks: import('../types/note').StudyPack[];
  ocrGlossary: import('../types/note').OcrGlossaryEntry[];
  canvasZones: import('../types/note').CanvasZone[];
  uiPrefs: import('../types/note').WorkspaceUiPrefs;
  restoreNoteToBoard: (id: string, targetBoardId?: string) => { ok: boolean; needsBoardSelection?: boolean; restoredBoardId?: string };
  restoreSingleNoteFromBackup: (
    jsonData: string,
    noteId: string,
    options?: { targetBoardId?: string }
  ) => Promise<{ ok: boolean; error?: string; restoredNoteId?: string; restoredBoardId?: string }>;
  createStudyPack: (params: {
    title: string;
    description?: string;
    boardId?: string;
    items: Omit<import('../types/note').StudyPackItem, 'id' | 'order'>[];
  }) => import('../types/note').StudyPack;
  updateStudyPack: (
    packId: string,
    partial: Partial<import('../types/note').StudyPack>
  ) => void;
  deleteStudyPack: (packId: string) => void;
  addOcrGlossaryEntry: (entry: Omit<import('../types/note').OcrGlossaryEntry, 'id'>) => import('../types/note').OcrGlossaryEntry;
  removeOcrGlossaryEntry: (id: string) => void;
  addCanvasZone: (zone: Omit<import('../types/note').CanvasZone, 'id' | 'createdAt'>) => import('../types/note').CanvasZone;
  removeCanvasZone: (zoneId: string) => void;
  updateUiPrefs: (partial: Partial<import('../types/note').WorkspaceUiPrefs>) => void;
  recordRecentSearchQuery: (query: string) => void;
  removeRecentSearchQuery: (query: string) => void;
  clearRecentSearchQueries: () => void;
  updateColorLabel: (color: NoteColorId, label: string) => void;
  recordRecentColor: (color: NoteColorId) => void;
  recordRecentNoteType: (type: 'text' | 'checklist' | 'canvas' | 'pdf') => void;
  saveDocumentViewState: (
    noteId: string,
    state: { page: number; zoom?: number; scrollY?: number; layout?: PdfViewLayout }
  ) => void;
  recordExternalBackupStatus: (hasAssets: boolean) => void;
  markLocalBackupSaved: (timestamp?: number) => void;

  // 공용 필기 도구 및 즐겨찾기 슬롯 설정 (영구 저장 + 슬롯 격리)
  penPrefs: SharedPenPreferences;
  applyPenFavoriteSlotAction: (slotId: string) => void;
  selectPenWorkingToolAction: (tool: SharedPenToolKind) => void;
  setPenWorkingColorAction: (color: string) => void;
  setPenWorkingWidthAction: (width: number) => void;
  savePenWorkingToSlotAction: (slotId: string) => void;
  togglePenEraserAction: (forceActive?: boolean) => void;
  updatePenEraserPrefsAction: (
    partial: Partial<
      Pick<
        SharedPenPreferences,
        'eraserMode' | 'eraserRadius' | 'eraserAutoDeselect' | 'eraseHighlighterOnly'
      >
    >
  ) => void;
  setPenRadialHandednessAction: (handedness: 'left' | 'right') => void;
}

export interface BackupExportOptions {
  boardIds?: string[];
  includeCrossBoardLinks?: boolean;
  includeCalendarStickers?: boolean;
  includeWorkspaceSession?: boolean;
}

export interface BackupImportOptions {
  selectedBoardIds?: string[];
  mergeSelectedBoardsOnly?: boolean;
  selectedNoteIds?: string[];
  mergeSelectedNotesOnly?: boolean;
  targetBoardMap?: Record<string, string>;
  includeCalendarStickers?: boolean;
  overwriteCalendarStickerConflicts?: boolean;
}

export interface CrossBoardLinkPreviewItem {
  linkId: string;
  fromNoteId: string;
  fromTitle: string;
  fromBoardId: string;
  toNoteId: string;
  toTitle: string;
  toBoardId: string;
  label: string;
}

export interface MissingPdfAssetItem {
  docId: string;
  noteIds: string[];
  noteTitles: string[];
  pdfName: string;
}

export interface BackupExportScopePreview {
  isSelective: boolean;
  boardIds: string[];
  exportedNoteCount: number;
  exportedFlashcardCount: number;
  exportedWidgetCount: number;
  includedCanvasLinkCount: number;
  crossBoardLinks: CrossBoardLinkPreviewItem[];
  includesWorkspaceSession: boolean;
  calendarStickerCount: number;
}

export interface PreparedCompleteBackupResult {
  json: string;
  missingDocIds: string[];
  missingPdfAssets: MissingPdfAssetItem[];
  hasMissingAssets: boolean;
  scopePreview: BackupExportScopePreview;
}

const initialFilters: FilterOptions = {
  searchQuery: '',
  selectedTag: null,
  selectedColor: null,
  onlyPinned: false,
  onlyHasImages: false,
  onlyChecklist: false,
  sortBy: 'updated',
  showArchived: false,
  showTrash: false,
  listLayout: 'grid',
};

function getStrokeBoardKey(s: FreeHandStroke): string {
  return s.boardId || 'all';
}

function tagStrokeForBoard(s: FreeHandStroke, boardId: string): FreeHandStroke {
  if (boardId === 'all' && !s.boardId) return s;
  return s.boardId === boardId ? s : { ...s, boardId };
}

function filterCanvasLinksExcludingNoteIds(
  links: CanvasNoteLink[],
  removedIds: Set<string>
): { nextLinks: CanvasNoteLink[]; changed: boolean } {
  const nextLinks = links.filter(
    (lnk) => !removedIds.has(lnk.fromNoteId) && !removedIds.has(lnk.toNoteId)
  );
  return { nextLinks, changed: nextLinks.length !== links.length };
}

function clearUiReferencesForRemovedNotes(
  state: Pick<
    NoteState,
    | 'activeAlarmNote'
    | 'reminderTargetNote'
    | 'isReminderModalOpen'
    | 'widgetTargetNote'
    | 'isWidgetModalOpen'
    | 'workspaceSession'
    | 'pendingCanvasLinkFromId'
  >,
  targetNoteIds: Set<string>,
  options?: { keepSession?: boolean }
): Partial<NoteState> {
  const patch: Partial<NoteState> = {};
  if (state.activeAlarmNote && targetNoteIds.has(state.activeAlarmNote.id)) {
    patch.activeAlarmNote = null;
  }
  if (state.reminderTargetNote && targetNoteIds.has(state.reminderTargetNote.id)) {
    patch.reminderTargetNote = null;
    patch.isReminderModalOpen = false;
  }
  if (state.widgetTargetNote && targetNoteIds.has(state.widgetTargetNote.id)) {
    patch.widgetTargetNote = null;
    patch.isWidgetModalOpen = false;
  }
  if (state.pendingCanvasLinkFromId && targetNoteIds.has(state.pendingCanvasLinkFromId)) {
    patch.pendingCanvasLinkFromId = null;
  }
  if (
    !options?.keepSession &&
    state.workspaceSession?.activeNoteId &&
    targetNoteIds.has(state.workspaceSession.activeNoteId)
  ) {
    patch.workspaceSession = null;
  }
  return patch;
}

function buildScopedBackupData(
  state: Pick<
    NoteState,
    | 'notes'
    | 'boards'
    | 'widgets'
    | 'canvasBoardStrokes'
    | 'calendarDateStickers'
    | 'lunarDisplayMode'
    | 'smartBoards'
    | 'flashcards'
    | 'canvasNoteLinks'
    | 'workspaceSession'
    | 'studyPacks'
    | 'ocrGlossary'
    | 'canvasZones'
  >,
  options?: BackupExportOptions
) {
  const boardFilter =
    options?.boardIds && options.boardIds.length > 0 ? new Set(options.boardIds) : null;
  const isSelective = Boolean(boardFilter);

  const targetNotes = boardFilter
    ? state.notes.filter((n) => boardFilter.has(n.boardId || 'all'))
    : state.notes;
  const sanitizedNotes = sanitizeNotesForBackup(targetNotes);
  const exportedNoteIds = new Set(sanitizedNotes.map((n) => n.id));
  const noteById = new Map(state.notes.map((n) => [n.id, n]));

  const withinScopeLinks = boardFilter
    ? state.canvasNoteLinks.filter(
        (lnk) => exportedNoteIds.has(lnk.fromNoteId) && exportedNoteIds.has(lnk.toNoteId)
      )
    : state.canvasNoteLinks;

  const crossBoardRawLinks = boardFilter
    ? state.canvasNoteLinks.filter((lnk) => {
        const fromIn = exportedNoteIds.has(lnk.fromNoteId);
        const toIn = exportedNoteIds.has(lnk.toNoteId);
        return fromIn !== toIn;
      })
    : [];

  const crossBoardLinks: CrossBoardLinkPreviewItem[] = crossBoardRawLinks.map((lnk) => {
    const fromNote = noteById.get(lnk.fromNoteId);
    const toNote = noteById.get(lnk.toNoteId);
    const fromLocked = fromNote ? getEffectiveLockState(state.notes, fromNote).isProtected : false;
    const toLocked = toNote ? getEffectiveLockState(state.notes, toNote).isProtected : false;
    return {
      linkId: lnk.id,
      fromNoteId: lnk.fromNoteId,
      fromTitle: fromLocked
        ? '🔒 보호된 메모'
        : (fromNote?.title || fromNote?.pdfName || '제목 없음').trim(),
      fromBoardId: fromNote?.boardId || 'all',
      toNoteId: lnk.toNoteId,
      toTitle: toLocked
        ? '🔒 보호된 메모'
        : (toNote?.title || toNote?.pdfName || '제목 없음').trim(),
      toBoardId: toNote?.boardId || 'all',
      label: lnk.label,
    };
  });

  const scopedCanvasLinks =
    boardFilter && options?.includeCrossBoardLinks
      ? [...withinScopeLinks, ...crossBoardRawLinks]
      : withinScopeLinks;

  const scopedBoards = boardFilter
    ? state.boards.filter((b) => b.id === 'all' || boardFilter.has(b.id))
    : state.boards;

  const scopedWidgets = boardFilter
    ? state.widgets.filter((w) => exportedNoteIds.has(w.noteId))
    : state.widgets;

  const scopedFlashcards = boardFilter
    ? state.flashcards.filter((fc) => exportedNoteIds.has(fc.noteId))
    : state.flashcards;

  const scopedStrokes = boardFilter
    ? state.canvasBoardStrokes.filter((s) => boardFilter.has(getStrokeBoardKey(s)))
    : state.canvasBoardStrokes;

  const scopedCustomSmartBoards = boardFilter
    ? state.smartBoards.filter(
        (sb) => !sb.isBuiltIn && Boolean(sb.query?.boardId && boardFilter.has(sb.query.boardId))
      )
    : state.smartBoards.filter((sb) => !sb.isBuiltIn);

  let scopedWorkspaceSession: WorkspaceSessionState | undefined;
  if (state.workspaceSession && options?.includeWorkspaceSession !== false) {
    if (!boardFilter) {
      scopedWorkspaceSession = state.workspaceSession;
    } else {
      const ws = state.workspaceSession;
      const noteInScope = ws.activeNoteId ? exportedNoteIds.has(ws.activeNoteId) : false;
      const boardInScope = Boolean(
        ws.activeBoardId && ws.activeBoardId !== 'all' && boardFilter.has(ws.activeBoardId)
      );
      if (noteInScope || (!ws.activeNoteId && boardInScope)) {
        const allowedSmartIds = new Set(scopedCustomSmartBoards.map((sb) => sb.id));
        scopedWorkspaceSession = {
          ...ws,
          activeBoardId: boardInScope ? ws.activeBoardId : options!.boardIds![0],
          activeSmartBoardId:
            ws.activeSmartBoardId && allowedSmartIds.has(ws.activeSmartBoardId)
              ? ws.activeSmartBoardId
              : null,
        };
      }
    }
  }

  const includeStickers = !isSelective || Boolean(options?.includeCalendarStickers);
  const scopedCalendarStickers = includeStickers ? state.calendarDateStickers : undefined;
  const scopedLunarDisplayMode = includeStickers ? state.lunarDisplayMode : undefined;

  const scopePreview: BackupExportScopePreview = {
    isSelective,
    boardIds: boardFilter ? Array.from(boardFilter) : [],
    exportedNoteCount: sanitizedNotes.length,
    exportedFlashcardCount: scopedFlashcards.length,
    exportedWidgetCount: scopedWidgets.length,
    includedCanvasLinkCount: scopedCanvasLinks.length,
    crossBoardLinks,
    includesWorkspaceSession: Boolean(scopedWorkspaceSession),
    calendarStickerCount: scopedCalendarStickers
      ? Object.keys(scopedCalendarStickers).length
      : 0,
  };

  const scopedStudyPacks = boardFilter
    ? state.studyPacks.filter(
        (sp) =>
          (sp.boardId && boardFilter.has(sp.boardId)) ||
          sp.items.some((it) => exportedNoteIds.has(it.noteId))
      )
    : state.studyPacks;

  const scopedOcrGlossary = boardFilter
    ? state.ocrGlossary.filter((g) => !g.scope || boardFilter.has(g.scope))
    : state.ocrGlossary;

  const scopedCanvasZones = boardFilter
    ? state.canvasZones.filter((z) => boardFilter.has(z.boardId || 'all'))
    : state.canvasZones;

  return {
    sanitizedNotes,
    scopedBoards,
    scopedWidgets,
    scopedStrokes,
    scopedCustomSmartBoards,
    scopedFlashcards,
    scopedCanvasLinks,
    scopedWorkspaceSession,
    scopedCalendarStickers,
    scopedLunarDisplayMode,
    scopedStudyPacks,
    scopedOcrGlossary,
    scopedCanvasZones,
    scopePreview,
  };
}

function buildMissingPdfAssetItems(notes: Note[], missingDocIds: string[]): MissingPdfAssetItem[] {
  if (!missingDocIds || missingDocIds.length === 0) return [];
  const docMap = new Map<string, { noteIds: string[]; noteTitles: string[]; pdfName: string }>();
  for (const id of missingDocIds) {
    docMap.set(id, { noteIds: [], noteTitles: [], pdfName: id });
  }
  for (const note of notes) {
    if (!note || !Array.isArray(note.pdfPages)) continue;
    for (const p of note.pdfPages) {
      const docId = p?.sourceDocId?.trim();
      if (!docId || !docMap.has(docId)) continue;
      const entry = docMap.get(docId)!;
      if (!entry.noteIds.includes(note.id)) {
        entry.noteIds.push(note.id);
        entry.noteTitles.push((note.title || note.pdfName || 'PDF 문서').trim());
      }
      if (note.pdfName && entry.pdfName === docId) {
        entry.pdfName = note.pdfName;
      }
    }
  }
  return Array.from(docMap.entries()).map(([docId, info]) => ({
    docId,
    noteIds: info.noteIds,
    noteTitles: info.noteTitles,
    pdfName: info.pdfName,
  }));
}

function triggerAutoBackupForState(
  state: Pick<
    NoteState,
    | 'autoBackupEnabled'
    | 'notes'
    | 'boards'
    | 'widgets'
    | 'canvasBoardStrokes'
    | 'calendarDateStickers'
    | 'lunarDisplayMode'
  > &
    Partial<
      Pick<
        NoteState,
        | 'smartBoards'
        | 'flashcards'
        | 'canvasNoteLinks'
        | 'workspaceSession'
        | 'studyPacks'
        | 'ocrGlossary'
        | 'canvasZones'
      >
    >
): void {
  if (!state.autoBackupEnabled) return;
  // 디바운스 직전 불필요한 PDF 바이너리 인코딩/정규화를 피하기 위해 실제 기록 시점에 영구 저장소까지 포함해 평가합니다.
  void saveAutoBackupSnapshot(async () => {
    const { binaries } = await collectPdfBinariesForNotes(state.notes);
    return {
      schemaVersion: NOTE_SCHEMA_VERSION,
      notes: sanitizeNotesForBackup(state.notes),
      boards: state.boards,
      widgets: state.widgets,
      canvasBoardStrokes: state.canvasBoardStrokes,
      calendarStickers: state.calendarDateStickers,
      lunarDisplayMode: state.lunarDisplayMode,
      pdfBinaries: binaries,
      smartBoards: (state.smartBoards || []).filter((sb) => !sb.isBuiltIn),
      flashcards: state.flashcards || [],
      canvasNoteLinks: state.canvasNoteLinks || [],
      workspaceSession: state.workspaceSession || undefined,
      studyPacks: state.studyPacks || [],
      ocrGlossary: state.ocrGlossary || [],
      canvasZones: state.canvasZones || [],
    };
  });
}

const pendingFailedChangedIds = new Set<string>();
const pendingFailedRemovedIds = new Set<string>();
const pendingPrunePdfDocIds = new Set<string>();
let pendingFailedReplaceAll = false;

const persistNotes: typeof rawPersistNotes = (notes, options) => {
  const opts = options || {};
  const attemptedChanged = Array.from(opts.changedIds || []);
  const attemptedRemoved = Array.from(opts.removedIds || []);
  const attemptedReplaceAll = Boolean(opts.replaceAll);

  return rawPersistNotes(notes, options)
    .then((res) => {
      if (attemptedReplaceAll) {
        pendingFailedReplaceAll = false;
        pendingFailedChangedIds.clear();
        pendingFailedRemovedIds.clear();
      } else {
        for (const id of attemptedChanged) pendingFailedChangedIds.delete(id);
        for (const id of attemptedRemoved) pendingFailedRemovedIds.delete(id);
      }
      if (
        !pendingFailedReplaceAll &&
        pendingFailedChangedIds.size === 0 &&
        pendingFailedRemovedIds.size === 0 &&
        pendingPrunePdfDocIds.size > 0
      ) {
        const docsToPrune = Array.from(pendingPrunePdfDocIds);
        pendingPrunePdfDocIds.clear();
        pruneUnreferencedPdfBinaries(useNoteStore.getState().notes, docsToPrune);
      }
      if (
        !pendingFailedReplaceAll &&
        pendingFailedChangedIds.size === 0 &&
        pendingFailedRemovedIds.size === 0 &&
        useNoteStore.getState().storageSaveError
      ) {
        useNoteStore.setState({ storageSaveError: null });
      }
      return res;
    })
    .catch((err) => {
      if (attemptedReplaceAll) {
        pendingFailedReplaceAll = true;
      } else {
        for (const id of attemptedChanged) pendingFailedChangedIds.add(id);
        for (const id of attemptedRemoved) pendingFailedRemovedIds.add(id);
      }
      const detail = err instanceof Error && err.message ? err.message : '';
      const message = detail
        ? `변경 사항 저장 실패: ${detail}`
        : '변경 사항을 저장소에 기록하지 못했습니다. 저장 공간을 확인하고 다시 저장해 주세요.';
      console.error('persistNotes failed:', err);
      useNoteStore.setState({ storageSaveError: message });
      throw err;
    });
};

export const useNoteStore = create<NoteState>((set, get) => ({
  notes: [],
  boards: DEFAULT_BOARDS,
  activeBoardId: 'all',
  viewMode: 'grid',
  filters: initialFilters,
  isSearchOpen: false,
  selectedNoteForEdit: null,
  isEditorOpen: false,
  activeImageModalUri: null,
  activeImageModalCropRect: null,
  activeImageModalPins: null,
  penPrefs: createDefaultPenPreferences(),
  isLoading: true,
  storageLoadError: null,
  storageSaveError: null,
  clearStorageSaveError: () => set({ storageSaveError: null }),
  retryPersistNotes: async () => {
    try {
      if (pendingFailedReplaceAll) {
        await persistNotes(get().notes, { replaceAll: true });
      } else if (pendingFailedChangedIds.size > 0 || pendingFailedRemovedIds.size > 0) {
        await persistNotes(get().notes, {
          changedIds: Array.from(pendingFailedChangedIds),
          removedIds: Array.from(pendingFailedRemovedIds),
        });
      } else {
        await persistNotes(get().notes, {
          changedIds: get().notes.map((n) => n.id),
        });
      }
      set({ storageSaveError: null });
      return true;
    } catch {
      return false;
    }
  },
  isBackupModalOpen: false,
  openBackupModal: () => set({ isBackupModalOpen: true }),
  closeBackupModal: () => set({ isBackupModalOpen: false }),

  widgets: [],
  isWidgetModalOpen: false,
  widgetTargetNote: null,
  masterPin: null,
  isLockModalOpen: false,
  lockTargetNote: null,
  lockCallback: null,
  selectedCalendarDate: localDateString(),
  calendarViewMonth: localDateString().slice(0, 7),
  isReminderModalOpen: false,
  reminderTargetNote: null,
  isTrashModalOpen: false,
  trashModalInitialTab: 'trash',

  lunarDisplayMode: 'key_days',
  setLunarDisplayMode: (mode) => {
    set({ lunarDisplayMode: mode });
    AsyncStorage.setItem(STORAGE_KEY_LUNAR, mode).catch(console.error);
    triggerAutoBackupForState(get());
  },
  calendarDateStickers: {},
  setCalendarDateSticker: (dateStr, sticker) => {
    const state = get();
    const updated = { ...state.calendarDateStickers };
    if (sticker) {
      updated[dateStr] = sticker;
    } else {
      delete updated[dateStr];
    }
    set({ calendarDateStickers: updated });
    AsyncStorage.setItem(STORAGE_KEY_CALENDAR_STICKERS, JSON.stringify(updated)).catch(console.error);
    triggerAutoBackupForState(get());
  },
  autoBackupEnabled: true,
  setAutoBackupEnabled: (enabled) => {
    set({ autoBackupEnabled: enabled });
    AsyncStorage.setItem(STORAGE_KEY_AUTOBACKUP_ENABLED, String(enabled)).catch(console.error);
  },
  writingSoundEnabled: true,
  setWritingSoundEnabled: (enabled) => {
    set({ writingSoundEnabled: enabled });
    AsyncStorage.setItem(STORAGE_KEY_WRITING_SOUND, String(enabled)).catch(console.error);
  },
  stylusOnlyMode: false,
  setStylusOnlyMode: (enabled) => {
    set({ stylusOnlyMode: enabled });
    AsyncStorage.setItem(STORAGE_KEY_STYLUS_ONLY, String(enabled)).catch(console.error);
  },
  hapticsEnabled: true,
  setHapticsEnabled: (enabled) => {
    setGlobalHapticsEnabled(enabled);
    set({ hapticsEnabled: enabled });
    AsyncStorage.setItem(STORAGE_KEY_HAPTICS, String(enabled)).catch(console.error);
  },
  studyPacks: [],
  ocrGlossary: [],
  canvasZones: [],
  uiPrefs: {},
  lastArchiveUndo: null,
  activeAlarmNote: null,
  setActiveAlarmNote: (note) => set({ activeAlarmNote: note }),
  checkPendingAlarms: () => {
    const state = get();
    if (state.activeAlarmNote) return;
    const now = new Date();
    for (const n of state.notes) {
      if (n.isDeleted || n.isArchived || !n.reminder || n.reminder.isCompleted) continue;
      const scheduled = parseReminderScheduledDate(n.reminder);
      if (scheduled && scheduled.getTime() <= now.getTime()) {
        const effLock = getEffectiveLockState(state.notes, n);
        set({ activeAlarmNote: n });
        showWebReminderNotification(n, { isProtected: effLock.isProtected });
        break;
      }
    }
  },
  snoozeAlarm: (noteId, minutes = 5) => {
    const state = get();
    const target = state.notes.find((n) => n.id === noteId);
    if (!target || !target.reminder) {
      set({ activeAlarmNote: null });
      return;
    }
    const now = new Date();
    now.setMinutes(now.getMinutes() + minutes);
    const newYMD = formatYmdLocal(now);
    const newTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const isRepeating = Boolean(target.reminder.repeat && target.reminder.repeat !== 'none');
    get().updateNote(noteId, {
      reminder: {
        ...target.reminder,
        date: newYMD,
        time: newTime,
        ...(isRepeating
          ? {
              baseDate: target.reminder.baseDate || target.reminder.date,
              baseTime: target.reminder.baseTime ?? target.reminder.time,
            }
          : {}),
        isCompleted: false,
      },
    });
    set({ activeAlarmNote: null });
  },
  dismissAlarm: (noteId) => {
    const state = get();
    const target = state.notes.find((n) => n.id === noteId);
    if (target && target.reminder) {
      get().updateNote(noteId, {
        reminder: advanceRepeatingReminder(target.reminder, new Date()),
      });
    }
    set({ activeAlarmNote: null });
  },

  // 벤치마크 1:1 전용 에디터 및 작업 공간 상태
  activeEditorType: null,
  isCreateNoteSheetOpen: false,
  selectedNoteForDedicatedEditor: null,
  autoStartVoiceRecording: false,
  pendingCalendarDate: null,
  draftBoardId: null,
  pendingPdfTarget: null,
  pdfLinkIssue: null,
  isFullSearchOpen: false,
  searchCategoryFilter: 'all',
  searchScrollOffset: 0,
  smartBoards: BUILT_IN_SMART_BOARDS,
  activeSmartBoardId: null,
  flashcards: [],
  canvasNoteLinks: [],
  pendingCanvasLinkFromId: null,
  workspaceSession: null,

  setPendingCalendarDate: (date) => set({ pendingCalendarDate: date }),
  clearPendingPdfTarget: () => set({ pendingPdfTarget: null }),
  clearPdfLinkIssue: () => set({ pdfLinkIssue: null }),
  setIsFullSearchOpen: (open) =>
    set((s) => ({
      isFullSearchOpen: open,
      ...(!open && !s.isSearchOpen
        ? {
            filters: { ...s.filters, searchQuery: '' },
            searchScopeToCurrentBoard: false,
            searchIncludeArchived: false,
          }
        : {}),
    })),
  setSearchCategoryFilter: (cat) => set({ searchCategoryFilter: cat }),
  setSearchScrollOffset: (offset) => set({ searchScrollOffset: Math.max(0, offset) }),

  openPdfSourceLink: (link) => {
    const state = get();
    const resolved = resolvePdfSourceLink(state.notes, link);

    if (resolved.status === 'linked' && resolved.targetNote) {
      set({
        pdfLinkIssue: null,
        pendingPdfTarget: {
          noteId: resolved.targetNote.id,
          pageNumber: resolved.pageNumber,
          pageId: link.sourcePageId,
          normRect: link.normRect,
          cropRect: link.cropRect,
          excerptText: link.excerptText,
        },
        activeEditorType: 'pdf',
        selectedNoteForDedicatedEditor: resolved.targetNote,
        isCreateNoteSheetOpen: false,
      });
      return { ok: true, status: 'linked', message: resolved.statusMessage };
    }

    if (resolved.status === 'locked' && resolved.targetNote) {
      const targetId = resolved.targetNote.id;
      const targetPage = resolved.pageNumber;
      // 열려 있는 에디터 모달과의 중첩 충돌 방지를 위해 먼저 닫고 PIN 잠금 모달을 표시
      set({
        pdfLinkIssue: null,
        activeEditorType: null,
        selectedNoteForDedicatedEditor: null,
        isCreateNoteSheetOpen: false,
      });
      get().openLockModal(resolved.targetNote, () => {
        const latestState = get();
        const latestNote =
          latestState.notes.find((n) => n.id === targetId && !n.isDeleted) ||
          resolved.targetNote!;
        set({
          pendingPdfTarget: {
            noteId: latestNote.id,
            pageNumber: targetPage,
            pageId: link.sourcePageId,
            normRect: link.normRect,
            cropRect: link.cropRect,
            excerptText: link.excerptText,
          },
          activeEditorType: 'pdf',
          selectedNoteForDedicatedEditor: latestNote,
          isCreateNoteSheetOpen: false,
        });
      });
      return { ok: true, status: 'locked', message: resolved.statusMessage };
    }

    // ambiguous / in_trash / missing: 현재 연결 상태를 사용자에게 명확히 안내
    const issueStatus: 'ambiguous' | 'in_trash' | 'missing' =
      resolved.status === 'ambiguous' || resolved.status === 'in_trash'
        ? resolved.status
        : 'missing';
    set({
      activeEditorType: null,
      selectedNoteForDedicatedEditor: null,
      pdfLinkIssue: {
        status: issueStatus,
        link,
        docTitle: resolved.docTitle,
        message: resolved.statusMessage,
        candidates: resolved.candidates,
        trashedNote: issueStatus === 'in_trash' ? resolved.targetNote : null,
      },
    });
    return { ok: false, status: issueStatus, message: resolved.statusMessage };
  },

  openPdfLinkCandidate: (targetNote, link) => {
    const state = get();
    const latest = state.notes.find((n) => n.id === targetNote.id && !n.isDeleted);
    set({ pdfLinkIssue: null });
    if (!latest) return;

    const openTarget = () => {
      const latestNow = get().notes.find((n) => n.id === latest.id && !n.isDeleted) || latest;
      const pages = latestNow.pdfPages || [];
      let pageNum = Math.max(1, link.fallbackPageNumber || 1);
      if (link.sourcePageId && pages.length > 0) {
        const idx = pages.findIndex((p) => p.id === link.sourcePageId);
        if (idx >= 0) pageNum = idx + 1;
      }
      if (pages.length > 0) pageNum = Math.min(pages.length, pageNum);
      set({
        pendingPdfTarget: {
          noteId: latestNow.id,
          pageNumber: pageNum,
          pageId: link.sourcePageId,
          normRect: link.normRect,
          cropRect: link.cropRect,
          excerptText: link.excerptText,
        },
        activeEditorType: 'pdf',
        selectedNoteForDedicatedEditor: latestNow,
        isCreateNoteSheetOpen: false,
      });
    };

    if (latest.isLocked) {
      get().openLockModal(latest, openTarget);
    } else {
      openTarget();
    }
  },

  openPdfNoteAtPage: (note, pageNumber, searchQuery, bypassLockCheck = false) => {
    const state = get();
    const latest = state.notes.find((n) => n.id === note.id) || note;
    if (latest.isDeleted) return;

    if (latest.isLocked && !bypassLockCheck) {
      set({
        activeEditorType: null,
        selectedNoteForDedicatedEditor: null,
      });
      get().openLockModal(latest, () => {
        const refreshed = get().notes.find((n) => n.id === latest.id) || latest;
        if (!refreshed.isDeleted) {
          get().openPdfNoteAtPage(refreshed, pageNumber, searchQuery, true);
        }
      });
      return;
    }

    const targetPage = Math.max(1, pageNumber || latest.lastReadPage || 1);
    const updatedLatest =
      latest.lastReadPage === targetPage ? latest : { ...latest, lastReadPage: targetPage };
    if (latest.lastReadPage !== targetPage) {
      const updatedNotes = state.notes.map((n) =>
        n.id === latest.id ? { ...n, lastReadPage: targetPage } : n
      );
      set({ notes: updatedNotes });
      persistNotes(updatedNotes, { changedIds: [latest.id] }).catch(console.error);
    }
    set({
      pendingPdfTarget: {
        noteId: latest.id,
        pageNumber: targetPage,
        searchQuery,
      },
      activeEditorType: 'pdf',
      selectedNoteForDedicatedEditor: updatedLatest,
      isCreateNoteSheetOpen: false,
    });
    get().saveWorkspaceSession({
      activeNoteId: latest.id,
      activeEditorType: 'pdf',
      pdfPage: targetPage,
    });
  },

  openCreateNoteSheet: () => set({ isCreateNoteSheetOpen: true }),
  closeCreateNoteSheet: () => set({ isCreateNoteSheetOpen: false }),

  openColorNoteTextEditor: (note = null, autoRecord = false, destinationBoardId) => {
    set({
      activeEditorType: 'text',
      draftBoardId: note ? null : destinationBoardId ?? get().activeBoardId,
      selectedNoteForDedicatedEditor: note,
      autoStartVoiceRecording: autoRecord,
      isCreateNoteSheetOpen: false,
    });
    if (note?.id) {
      get().saveWorkspaceSession({ activeNoteId: note.id, activeEditorType: 'text' });
    }
  },

  openColorNoteChecklistEditor: (note = null, destinationBoardId) => {
    set({
      activeEditorType: 'checklist',
      draftBoardId: note ? null : destinationBoardId ?? get().activeBoardId,
      selectedNoteForDedicatedEditor: note,
      autoStartVoiceRecording: false,
      isCreateNoteSheetOpen: false,
    });
    if (note?.id) {
      get().saveWorkspaceSession({ activeNoteId: note.id, activeEditorType: 'checklist' });
    }
  },

  openCanvasWorkspace: (note = null, destinationBoardId) => {
    set({
      activeEditorType: 'canvas',
      draftBoardId: note ? null : destinationBoardId ?? get().activeBoardId,
      selectedNoteForDedicatedEditor: note,
      autoStartVoiceRecording: false,
      isCreateNoteSheetOpen: false,
    });
    if (note?.id) {
      get().saveWorkspaceSession({ activeNoteId: note.id, activeEditorType: 'canvas' });
    }
  },

  openPdfWorkspace: (note = null, destinationBoardId) => {
    const state = get();
    const latest = note?.id ? state.notes.find((n) => n.id === note.id) || note : note;
    const sessionPage =
      latest?.id && state.workspaceSession?.activeNoteId === latest.id
        ? state.workspaceSession?.pdfPage
        : undefined;
    const restoredPage = latest ? Math.max(1, latest.lastReadPage || sessionPage || 1) : 1;
    set({
      activeEditorType: 'pdf',
      draftBoardId: latest ? null : destinationBoardId ?? state.activeBoardId,
      selectedNoteForDedicatedEditor: latest,
      autoStartVoiceRecording: false,
      isCreateNoteSheetOpen: false,
      ...(latest?.id
        ? {
            pendingPdfTarget: {
              noteId: latest.id,
              pageNumber: restoredPage,
            },
          }
        : {}),
    });
    if (latest?.id) {
      get().saveWorkspaceSession({
        activeNoteId: latest.id,
        activeEditorType: 'pdf',
        pdfPage: restoredPage,
      });
    }
  },

  closeDedicatedEditor: () =>
    set({
      activeEditorType: null,
      selectedNoteForDedicatedEditor: null,
      autoStartVoiceRecording: false,
      pendingCalendarDate: null,
      draftBoardId: null,
      pendingPdfTarget: null,
    }),

  // 탭 및 모드 시스템
  editorMode: 'text',
  editorTabs: [{ id: 'tab_default', title: '새 메모', type: 'note' }],
  activeEditorTabId: 'tab_default',
  capturedSnippet: null,
  isDeviceSyncModalOpen: false,

  // DrawNote 화이트보드 캔버스 필기
  canvasBoardStrokes: [],

  loadInitialData: async () => {
    try {
      await waitForNotesWrite().catch(() => {});
      const [
        savedNotes,
        savedBoards,
        savedViewMode,
        savedWidgets,
        savedPin,
        savedCanvasStrokes,
        savedSort,
        savedLayout,
        savedLunar,
        savedStickers,
        savedAutoBackupEnabled,
        savedWritingSound,
        savedStylusOnly,
        savedHaptics,
        savedSmartBoards,
        savedFlashcards,
        savedCanvasLinks,
        savedWorkspaceSession,
        savedCalendarView,
      ] = await Promise.all([
        AsyncStorage.getItem(STORAGE_KEY_NOTES),
        AsyncStorage.getItem(STORAGE_KEY_BOARDS),
        AsyncStorage.getItem(STORAGE_KEY_VIEWMODE),
        AsyncStorage.getItem(STORAGE_KEY_WIDGETS),
        AsyncStorage.getItem(STORAGE_KEY_PIN),
        AsyncStorage.getItem(STORAGE_KEY_CANVAS_STROKES),
        AsyncStorage.getItem(STORAGE_KEY_SORT),
        AsyncStorage.getItem(STORAGE_KEY_LAYOUT),
        AsyncStorage.getItem(STORAGE_KEY_LUNAR),
        AsyncStorage.getItem(STORAGE_KEY_CALENDAR_STICKERS),
        AsyncStorage.getItem(STORAGE_KEY_AUTOBACKUP_ENABLED),
        AsyncStorage.getItem(STORAGE_KEY_WRITING_SOUND),
        AsyncStorage.getItem(STORAGE_KEY_STYLUS_ONLY),
        AsyncStorage.getItem(STORAGE_KEY_HAPTICS),
        AsyncStorage.getItem(STORAGE_KEY_SMART_BOARDS),
        AsyncStorage.getItem(STORAGE_KEY_FLASHCARDS),
        AsyncStorage.getItem(STORAGE_KEY_CANVAS_LINKS),
        AsyncStorage.getItem(STORAGE_KEY_WORKSPACE_SESSION),
        AsyncStorage.getItem(STORAGE_KEY_CALENDAR_VIEW),
      ]);

      let notesLoadError: string | null = null;
      let finalNotes: Note[] = INITIAL_MOCK_NOTES;
      if (savedNotes !== null && savedNotes !== undefined) {
        try {
          const parsed = JSON.parse(savedNotes);
          if (Array.isArray(parsed)) {
            finalNotes = parsed;
          } else {
            finalNotes = [];
            notesLoadError =
              '저장된 메모 데이터 형식이 올바르지 않아 불러오지 못했습니다. 다시 시도하거나 백업에서 복원하세요.';
          }
        } catch (e) {
          console.warn('Failed to parse saved notes without falling back to sample data:', e);
          finalNotes = [];
          notesLoadError =
            '저장된 메모 데이터를 읽는 중 오류가 발생했습니다. 다시 시도하거나 백업에서 복원하세요.';
        }
      }

      // 오디오 메모 스마트 정규화 및 2D 캔버스 겹침 자동 해소
      let hasMigratedNotes = false;
      const placedNotes: Note[] = [];
      finalNotes = finalNotes.map((n) => {
        let noteCopy = { ...n };
        if (noteCopy.audioNotes && noteCopy.audioNotes.length > 0) {
          const isPdf =
            noteCopy.noteType === 'pdf' ||
            Boolean(noteCopy.pdfName) ||
            Boolean(noteCopy.pdfUri) ||
            Boolean(noteCopy.title?.toLowerCase().includes('.pdf'));

          const filteredAudios = noteCopy.audioNotes.filter(
            (a) => !a.uri?.includes('actions.google.com/sounds/v1/ambiences/')
          );
          if (filteredAudios.length !== noteCopy.audioNotes.length) {
            hasMigratedNotes = true;
          }

          const updatedAudios = filteredAudios.map((a, idx) => {
            let updated = { ...a };
            let changed = false;
            if (isPdf && updated.pageIndex === undefined) {
              updated.pageIndex = 1;
              changed = true;
            }
            if (!updated.title || updated.title.trim() === '' || updated.title === '음성 메모') {
              if (updated.pageIndex !== undefined) {
                updated.title = `P.${updated.pageIndex} 음성 메모${filteredAudios.length > 1 ? ` #${idx + 1}` : ''}`;
              } else {
                updated.title = `녹음 ${idx + 1}`;
              }
              changed = true;
            }
            if (changed) hasMigratedNotes = true;
            return updated;
          });
          noteCopy.audioNotes = updatedAudios;
        }

        // 캔버스에서 다른 메모와 겹쳐 있으면 자동으로 빈 슬롯으로 정렬
        if (!noteCopy.isDeleted && !noteCopy.isArchived) {
          const pos = findNonOverlappingPosition(
            noteCopy.canvasX ?? 40,
            noteCopy.canvasY ?? 40,
            placedNotes,
            noteCopy.id,
            'all',
            noteCopy
          );
          if (pos.x !== noteCopy.canvasX || pos.y !== noteCopy.canvasY) {
            noteCopy.canvasX = pos.x;
            noteCopy.canvasY = pos.y;
            hasMigratedNotes = true;
          }
        }
        placedNotes.push(noteCopy);
        return noteCopy;
      });

      if (hasMigratedNotes && !notesLoadError) {
        AsyncStorage.setItem(STORAGE_KEY_NOTES, JSON.stringify(finalNotes)).catch(() => {});
      }

      let finalBoards = DEFAULT_BOARDS;
      if (savedBoards) {
        try {
          const parsedBoards = JSON.parse(savedBoards);
          if (Array.isArray(parsedBoards) && parsedBoards.length > 0) {
            finalBoards = parsedBoards;
          }
        } catch (e) {
          console.warn('Failed to parse saved boards', e);
        }
      }

      const finalViewMode = (savedViewMode === 'canvas' || savedViewMode === 'calendar' ? savedViewMode : 'grid') as ViewMode;

      let finalWidgets: WidgetConfig[] = [];
      if (savedWidgets) {
        try {
          const parsedWidgets = JSON.parse(savedWidgets);
          if (Array.isArray(parsedWidgets)) {
            const validNoteIds = new Set(finalNotes.filter((n) => !n.isDeleted).map((n) => n.id));
            finalWidgets = parsedWidgets.filter(
              (w) => w && typeof w.id === 'string' && validNoteIds.has(w.noteId)
            );
            if (finalWidgets.length !== parsedWidgets.length) {
              AsyncStorage.setItem(STORAGE_KEY_WIDGETS, JSON.stringify(finalWidgets)).catch(() => {});
            }
          }
        } catch (e) {
          console.warn('Failed to parse saved widgets', e);
        }
      }

      let finalCanvasStrokes: FreeHandStroke[] = [];
      if (savedCanvasStrokes) {
        try {
          const parsedStrokes = JSON.parse(savedCanvasStrokes);
          if (Array.isArray(parsedStrokes)) {
            finalCanvasStrokes = parsedStrokes;
          }
        } catch (e) {
          console.warn('Failed to parse saved canvas strokes', e);
        }
      }

      let parsedStickers = {};
      if (savedStickers) {
        try {
          parsedStickers = JSON.parse(savedStickers);
        } catch (e) {}
      }

      let customSmartBoards: SmartBoardDefinition[] = [];
      if (savedSmartBoards) {
        try {
          const parsedSb = JSON.parse(savedSmartBoards);
          if (Array.isArray(parsedSb)) {
            customSmartBoards = parsedSb.filter(
              (sb) => sb && typeof sb.id === 'string' && !sb.isBuiltIn
            );
          }
        } catch {}
      }
      const finalSmartBoards = [...BUILT_IN_SMART_BOARDS, ...customSmartBoards];

      let finalFlashcards: ReviewFlashcard[] = [];
      if (savedFlashcards) {
        try {
          const parsedFc = JSON.parse(savedFlashcards);
          if (Array.isArray(parsedFc)) {
            finalFlashcards = parsedFc;
          }
        } catch {}
      }

      let finalCanvasLinks: CanvasNoteLink[] = [];
      if (savedCanvasLinks) {
        try {
          const parsedCl = JSON.parse(savedCanvasLinks);
          if (Array.isArray(parsedCl)) {
            finalCanvasLinks = parsedCl;
          }
        } catch {}
      }

      let finalWorkspaceSession: WorkspaceSessionState | null = null;
      if (savedWorkspaceSession) {
        try {
          const parsedWs = JSON.parse(savedWorkspaceSession);
          if (parsedWs && typeof parsedWs === 'object') {
            finalWorkspaceSession = parsedWs;
          }
        } catch {}
      }

      if (finalWorkspaceSession?.activeNoteId) {
        const wsTargetNote = finalNotes.find((n) => n.id === finalWorkspaceSession!.activeNoteId);
        if (
          wsTargetNote &&
          (finalWorkspaceSession.activeEditorType === 'pdf' ||
            wsTargetNote.noteType === 'pdf' ||
            Boolean(wsTargetNote.pdfPages?.length) ||
            Boolean(wsTargetNote.pdfName)) &&
          typeof wsTargetNote.lastReadPage === 'number' &&
          wsTargetNote.lastReadPage >= 1
        ) {
          finalWorkspaceSession = {
            ...finalWorkspaceSession,
            pdfPage: wsTargetNote.lastReadPage,
          };
        }
      }

      let finalSelectedCalendarDate = localDateString();
      let finalCalendarViewMonth = finalSelectedCalendarDate.slice(0, 7);
      if (savedCalendarView) {
        try {
          const parsedCal = JSON.parse(savedCalendarView);
          if (parsedCal && typeof parsedCal === 'object') {
            if (isValidCalendarDateYmd(parsedCal.selectedCalendarDate)) {
              finalSelectedCalendarDate = parsedCal.selectedCalendarDate;
              finalCalendarViewMonth = finalSelectedCalendarDate.slice(0, 7);
            }
            if (isValidCalendarMonthYm(parsedCal.calendarViewMonth)) {
              finalCalendarViewMonth = parsedCal.calendarViewMonth;
            }
          }
        } catch {}
      }

      if (!notesLoadError) {
        recordBaselineNotes(finalNotes);
      }

      const finalSort = (savedSort as SortOption) || 'updated';
      const finalLayout = (savedLayout === 'list' ? 'list' : 'grid') as 'grid' | 'list';
      const finalLunar = (savedLunar as LunarDisplayMode) || 'key_days';
      const finalAutoBackup = savedAutoBackupEnabled !== 'false';
      const finalWritingSound = savedWritingSound !== 'false';
      const finalStylusOnly = savedStylusOnly === 'true';
      const finalHaptics = savedHaptics !== 'false';
      setGlobalHapticsEnabled(finalHaptics);

      const migratedFinalNotes = migrateNotesToV2(finalNotes);

      const [
        savedStudyPacks,
        savedOcrGlossary,
        savedCanvasZones,
        savedUiPrefs,
        savedPenPrefs,
      ] = await Promise.all([
        AsyncStorage.getItem(STORAGE_KEY_STUDY_PACKS).catch(() => null),
        AsyncStorage.getItem(STORAGE_KEY_OCR_GLOSSARY).catch(() => null),
        AsyncStorage.getItem(STORAGE_KEY_CANVAS_ZONES).catch(() => null),
        AsyncStorage.getItem(STORAGE_KEY_UI_PREFS).catch(() => null),
        AsyncStorage.getItem(STORAGE_KEY_PEN_PREFS).catch(() => null),
      ]);

      let finalStudyPacks: StudyPack[] = [];
      try {
        const parsed = savedStudyPacks ? JSON.parse(savedStudyPacks) : null;
        if (Array.isArray(parsed)) finalStudyPacks = parsed;
      } catch {}

      let finalOcrGlossary: OcrGlossaryEntry[] = [];
      try {
        const parsed = savedOcrGlossary ? JSON.parse(savedOcrGlossary) : null;
        if (Array.isArray(parsed)) finalOcrGlossary = parsed;
      } catch {}

      let finalCanvasZones: CanvasZone[] = [];
      try {
        const parsed = savedCanvasZones ? JSON.parse(savedCanvasZones) : null;
        if (Array.isArray(parsed)) finalCanvasZones = parsed;
      } catch {}

      let finalUiPrefs: WorkspaceUiPrefs = {};
      try {
        const parsed = savedUiPrefs ? JSON.parse(savedUiPrefs) : null;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) finalUiPrefs = parsed;
      } catch {}

      const effectiveInitialSort =
        finalUiPrefs.sortByByBoard?.['all'] || finalSort;

      let finalPenPrefs = createDefaultPenPreferences();
      try {
        const parsed = savedPenPrefs ? JSON.parse(savedPenPrefs) : null;
        if (parsed && typeof parsed === 'object') {
          finalPenPrefs = sanitizePenPreferences(parsed);
        }
      } catch {}

      set({
        notes: migratedFinalNotes,
        storageLoadError: notesLoadError,
        boards: finalBoards,
        viewMode: finalViewMode,
        widgets: finalWidgets,
        masterPin: savedPin || null,
        canvasBoardStrokes: finalCanvasStrokes,
        smartBoards: finalSmartBoards,
        flashcards: finalFlashcards,
        canvasNoteLinks: finalCanvasLinks,
        workspaceSession: finalWorkspaceSession,
        selectedCalendarDate: finalSelectedCalendarDate,
        calendarViewMonth: finalCalendarViewMonth,
        filters: {
          ...initialFilters,
          sortBy: effectiveInitialSort,
          listLayout: finalLayout,
        },
        lunarDisplayMode: finalLunar,
        calendarDateStickers: parsedStickers,
        autoBackupEnabled: finalAutoBackup,
        writingSoundEnabled: finalWritingSound,
        stylusOnlyMode: finalStylusOnly,
        hapticsEnabled: finalHaptics,
        studyPacks: finalStudyPacks,
        ocrGlossary: finalOcrGlossary,
        canvasZones: finalCanvasZones,
        uiPrefs: finalUiPrefs,
        penPrefs: finalPenPrefs,
        isLoading: false,
      });

      // 자동 백업 실행 (데이터 보존용 스냅샷 - 전체 스키마 통일, PIN 평문 제외, 보드 필기 및 v2 메타 포함)
      // 읽기 오류가 발생한 경우 기존 자동 백업을 빈 배열/샘플 데이터로 덮어쓰지 않음
      if (finalAutoBackup && !notesLoadError) {
        triggerAutoBackupForState(get());
      }
      if (!notesLoadError) {
        void resyncAllNoteReminders(migratedFinalNotes, parseReminderScheduledDate);
      }
    } catch (error) {
      console.error('Error loading initial data:', error);
      set({
        notes: [],
        isLoading: false,
        storageLoadError:
          '저장소에서 메모를 불러오지 못했습니다. 다시 시도하거나 백업에서 복원하세요.',
      });
    }
  },

  syncFromStorage: async () => {
    try {
      await waitForNotesWrite().catch(() => {});
      const [
        savedNotes,
        savedBoards,
        savedWidgets,
        savedCanvasStrokes,
        savedStickers,
        savedLunar,
        savedCanvasLinks,
        savedFlashcards,
        savedSmartBoards,
        savedWorkspaceSession,
        savedCalendarView,
        savedStudyPacks,
        savedOcrGlossary,
        savedCanvasZones,
        savedUiPrefs,
      ] = await Promise.all([
        AsyncStorage.getItem(STORAGE_KEY_NOTES),
        AsyncStorage.getItem(STORAGE_KEY_BOARDS),
        AsyncStorage.getItem(STORAGE_KEY_WIDGETS),
        AsyncStorage.getItem(STORAGE_KEY_CANVAS_STROKES),
        AsyncStorage.getItem(STORAGE_KEY_CALENDAR_STICKERS),
        AsyncStorage.getItem(STORAGE_KEY_LUNAR),
        AsyncStorage.getItem(STORAGE_KEY_CANVAS_LINKS),
        AsyncStorage.getItem(STORAGE_KEY_FLASHCARDS),
        AsyncStorage.getItem(STORAGE_KEY_SMART_BOARDS),
        AsyncStorage.getItem(STORAGE_KEY_WORKSPACE_SESSION),
        AsyncStorage.getItem(STORAGE_KEY_CALENDAR_VIEW),
        AsyncStorage.getItem(STORAGE_KEY_STUDY_PACKS),
        AsyncStorage.getItem(STORAGE_KEY_OCR_GLOSSARY),
        AsyncStorage.getItem(STORAGE_KEY_CANVAS_ZONES),
        AsyncStorage.getItem(STORAGE_KEY_UI_PREFS),
      ]);

      const patch: Partial<NoteState> = {};
      if (savedNotes) {
        try {
          const parsed = JSON.parse(savedNotes);
          if (Array.isArray(parsed)) {
            patch.notes = parsed;
            patch.storageLoadError = null;
            const activeEditId = get().selectedNoteForDedicatedEditor?.id;
            recordBaselineNotes(
              parsed,
              activeEditId ? { preserveIds: [activeEditId] } : undefined
            );
            const curAlarm = get().activeAlarmNote;
            if (curAlarm) {
              const latestAlarmNote = parsed.find((n: Note) => n?.id === curAlarm.id);
              if (!latestAlarmNote || latestAlarmNote.isDeleted || latestAlarmNote.isArchived) {
                patch.activeAlarmNote = null;
              }
            }
            void resyncAllNoteReminders(parsed, parseReminderScheduledDate);
          }
        } catch {}
      }
      if (savedBoards) {
        try {
          const parsed = JSON.parse(savedBoards);
          if (Array.isArray(parsed) && parsed.length > 0) patch.boards = parsed;
        } catch {}
      }
      if (savedWidgets) {
        try {
          const parsed = JSON.parse(savedWidgets);
          if (Array.isArray(parsed)) patch.widgets = parsed;
        } catch {}
      }
      if (savedCanvasStrokes) {
        try {
          const parsed = JSON.parse(savedCanvasStrokes);
          if (Array.isArray(parsed)) patch.canvasBoardStrokes = parsed;
        } catch {}
      }
      if (savedStickers !== null) {
        try {
          const parsed = JSON.parse(savedStickers);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            patch.calendarDateStickers = parsed;
          }
        } catch {}
      }
      if (savedLunar === 'none' || savedLunar === 'all' || savedLunar === 'key_days') {
        patch.lunarDisplayMode = savedLunar;
      }
      if (savedCanvasLinks) {
        try {
          const parsedLinks = JSON.parse(savedCanvasLinks);
          if (Array.isArray(parsedLinks)) patch.canvasNoteLinks = parsedLinks;
        } catch {}
      }
      if (savedFlashcards !== null) {
        try {
          const parsedFc = JSON.parse(savedFlashcards);
          if (Array.isArray(parsedFc)) patch.flashcards = parsedFc;
        } catch {}
      }
      if (savedSmartBoards !== null) {
        try {
          const parsedSb = JSON.parse(savedSmartBoards);
          if (Array.isArray(parsedSb)) {
            const customSb = parsedSb.filter(
              (sb) => sb && typeof sb.id === 'string' && !sb.isBuiltIn
            );
            patch.smartBoards = [...BUILT_IN_SMART_BOARDS, ...customSb];
          }
        } catch {}
      }
      if (savedWorkspaceSession !== null) {
        try {
          const parsedWs = JSON.parse(savedWorkspaceSession);
          if (parsedWs && typeof parsedWs === 'object') {
            patch.workspaceSession = parsedWs;
          }
        } catch {}
      } else if (get().workspaceSession !== null) {
        patch.workspaceSession = null;
      }
      if (savedCalendarView) {
        try {
          const parsedCal = JSON.parse(savedCalendarView);
          if (parsedCal && typeof parsedCal === 'object') {
            if (isValidCalendarDateYmd(parsedCal.selectedCalendarDate)) {
              patch.selectedCalendarDate = parsedCal.selectedCalendarDate;
            }
            if (isValidCalendarMonthYm(parsedCal.calendarViewMonth)) {
              patch.calendarViewMonth = parsedCal.calendarViewMonth;
            }
          }
        } catch {}
      }
      if (savedStudyPacks !== null) {
        try {
          const parsedPacks = JSON.parse(savedStudyPacks);
          if (Array.isArray(parsedPacks)) patch.studyPacks = parsedPacks;
        } catch {}
      }
      if (savedOcrGlossary !== null) {
        try {
          const parsedGlossary = JSON.parse(savedOcrGlossary);
          if (Array.isArray(parsedGlossary)) patch.ocrGlossary = parsedGlossary;
        } catch {}
      }
      if (savedCanvasZones !== null) {
        try {
          const parsedZones = JSON.parse(savedCanvasZones);
          if (Array.isArray(parsedZones)) patch.canvasZones = parsedZones;
        } catch {}
      }
      if (savedUiPrefs !== null) {
        try {
          const parsedPrefs = JSON.parse(savedUiPrefs);
          if (parsedPrefs && typeof parsedPrefs === 'object' && !Array.isArray(parsedPrefs)) {
            patch.uiPrefs = parsedPrefs;
            const activeBoardSort = parsedPrefs.sortByByBoard?.[get().activeBoardId || 'all'];
            if (activeBoardSort) {
              patch.filters = { ...get().filters, sortBy: activeBoardSort };
            }
          }
        } catch {}
      }

      if (Object.keys(patch).length > 0) {
        set((prev) => ({
          ...patch,
          selectedNoteForDedicatedEditor:
            prev.selectedNoteForDedicatedEditor && patch.notes
              ? patch.notes.find((n) => n.id === prev.selectedNoteForDedicatedEditor!.id) ||
                prev.selectedNoteForDedicatedEditor
              : prev.selectedNoteForDedicatedEditor,
        }));
      }
    } catch {
      // ignore cross-tab sync read errors
    }
  },

  // ColorNote 기능 1: 홈 화면 위젯 (Widget Studio)
  openWidgetModal: (note) => set({ isWidgetModalOpen: true, widgetTargetNote: note }),
  closeWidgetModal: () => set({ isWidgetModalOpen: false, widgetTargetNote: null }),
  addWidget: (noteId, size = '2x2', opacity = 0.95, showDeco = true) => {
    const state = get();
    const newWidget: WidgetConfig = {
      id: 'widget_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
      noteId,
      size,
      opacity,
      showDeco,
      createdAt: Date.now(),
    };
    const updated = [...state.widgets, newWidget];
    set({ widgets: updated });
    AsyncStorage.setItem(STORAGE_KEY_WIDGETS, JSON.stringify(updated)).catch(console.error);
    triggerAutoBackupForState(get());
  },
  removeWidget: (id) => {
    const state = get();
    const updated = state.widgets.filter((w) => w.id !== id);
    set({ widgets: updated });
    AsyncStorage.setItem(STORAGE_KEY_WIDGETS, JSON.stringify(updated)).catch(console.error);
    triggerAutoBackupForState(get());
  },
  updateWidget: (id, partial) => {
    const state = get();
    const updated = state.widgets.map((w) => (w.id === id ? { ...w, ...partial } : w));
    set({ widgets: updated });
    AsyncStorage.setItem(STORAGE_KEY_WIDGETS, JSON.stringify(updated)).catch(console.error);
    triggerAutoBackupForState(get());
  },

  // ColorNote 기능 2: 메모 잠금 및 마스터 PIN
  setMasterPin: (pin) => {
    set({ masterPin: pin });
    AsyncStorage.setItem(STORAGE_KEY_PIN, pin).catch(console.error);
  },
  openLockModal: (note, onSuccess) => {
    set({ isLockModalOpen: true, lockTargetNote: note, lockCallback: onSuccess });
  },
  closeLockModal: () => {
    set({ isLockModalOpen: false, lockTargetNote: null, lockCallback: null });
  },
  toggleNoteLock: (id, pin) => {
    const state = get();
    const target = state.notes.find((n) => n.id === id);
    if (!target) return;
    const willBeLocked = !target.isLocked;
    if (willBeLocked && !state.masterPin && !pin && !target.lockPin) {
      set({
        isLockModalOpen: true,
        lockTargetNote: target,
        lockCallback: () => {
          const latestState = get();
          const updated = latestState.notes.map((n) =>
            n.id === id
              ? {
                  ...n,
                  isLocked: true,
                  lockPin: latestState.masterPin || undefined,
                  updatedAt: Date.now(),
                }
              : n
          );
          set({ notes: updated });
          persistNotes(updated, { changedIds: [id] }).catch(console.error);
          triggerAutoBackupForState(get());
        },
      });
      return;
    }

    const updatedNotes = state.notes.map((note) => {
      if (note.id !== id) return note;
      return {
        ...note,
        isLocked: willBeLocked,
        lockPin: willBeLocked ? (pin || state.masterPin || note.lockPin || undefined) : undefined,
        updatedAt: Date.now(),
      };
    });
    set({ notes: updatedNotes });
    persistNotes(updatedNotes, { changedIds: [id] }).catch(console.error);
    // 잠금 변경 시 본인 및 해당 PDF를 참조하는 발췌 메모의 OS 알림 표시 상태를 갱신
    for (const candidate of updatedNotes) {
      if (candidate.isDeleted || candidate.isArchived || !candidate.reminder || candidate.reminder.isCompleted) {
        continue;
      }
      const referencesLockedNote =
        candidate.id === id ||
        candidate.pdfSourceLink?.sourceNoteId === id ||
        candidate.pdfSourceLinks?.some((l) => l?.sourceNoteId === id) ||
        candidate.excerptBlocks?.some((b) => b?.sourceLink?.sourceNoteId === id);
      if (referencesLockedNote) {
        const effLock = getEffectiveLockState(updatedNotes, candidate);
        void syncNoteReminderSchedule(candidate, parseReminderScheduledDate, {
          isProtected: effLock.isProtected,
        });
      }
    }
    triggerAutoBackupForState(get());
  },

  // ColorNote 기능 3: 휴지통(Trash) & 보관함(Archive)
  deleteNote: (id) => {
    // Soft Delete (휴지통으로 이동 — restoreWorkspaceSession의 '휴지통/삭제됨' 안내 및 복원 후 재진입을 위해 세션은 유지)
    const state = get();
    const updatedNotes = state.notes.map((note) =>
      note.id === id ? { ...note, isDeleted: true, deletedAt: Date.now(), updatedAt: Date.now() } : note
    );
    const uiPatch = clearUiReferencesForRemovedNotes(state, new Set([id]), { keepSession: true });
    set({ notes: updatedNotes, ...uiPatch });
    persistNotes(updatedNotes, { changedIds: [id] }).catch(console.error);
    void cancelNoteReminderNotification(id);
    triggerAutoBackupForState(get());
  },
  restoreNote: (id) => {
    const state = get();
    const updatedNotes = state.notes.map((note) =>
      note.id === id ? { ...note, isDeleted: false, deletedAt: undefined, updatedAt: Date.now() } : note
    );
    set({ notes: updatedNotes });
    persistNotes(updatedNotes, { changedIds: [id] }).catch(console.error);
    const restoredNote = updatedNotes.find((n) => n.id === id);
    if (restoredNote) {
      void syncNoteReminderSchedule(restoredNote, parseReminderScheduledDate);
    }
    triggerAutoBackupForState(get());
  },
  permanentDeleteNote: (id) => {
    const state = get();
    const removedNote = state.notes.find((n) => n.id === id);
    const candidateDocIds = new Set<string>();
    for (const p of removedNote?.pdfPages || []) {
      if (p?.sourceDocId) candidateDocIds.add(p.sourceDocId);
    }
    const updatedNotes = state.notes.filter((note) => note.id !== id);
    // 연관된 위젯, 캔버스 연결선, 해당 메모 소속 복습 카드 및 UI 참조 함께 정리
    const updatedWidgets = state.widgets.filter((w) => w.noteId !== id);
    const removedSet = new Set([id]);
    const { nextLinks: updatedCanvasLinks, changed: linksChanged } =
      filterCanvasLinksExcludingNoteIds(state.canvasNoteLinks, removedSet);
    const updatedFlashcards = state.flashcards.filter((c) => c.noteId !== id);
    const flashcardsChanged = updatedFlashcards.length !== state.flashcards.length;
    const uiPatch = clearUiReferencesForRemovedNotes(state, removedSet);
    set({
      notes: updatedNotes,
      widgets: updatedWidgets,
      ...(linksChanged ? { canvasNoteLinks: updatedCanvasLinks } : {}),
      ...(flashcardsChanged ? { flashcards: updatedFlashcards } : {}),
      ...uiPatch,
    });
    // 메모 삭제가 저장소에 성공한 뒤에만 참조 없는 PDF 원본 바이너리와 연관 위젯/링크/복습카드/알림을 정리 (#107, #109)
    for (const docId of candidateDocIds) {
      pendingPrunePdfDocIds.add(docId);
    }
    persistNotes(updatedNotes, { removedIds: [id] })
      .then(() => {
        if (candidateDocIds.size > 0) {
          for (const docId of candidateDocIds) pendingPrunePdfDocIds.delete(docId);
          pruneUnreferencedPdfBinaries(get().notes, candidateDocIds);
        }
        void cancelNoteReminderNotification(id);
        AsyncStorage.setItem(STORAGE_KEY_WIDGETS, JSON.stringify(updatedWidgets)).catch(console.error);
        if (linksChanged) {
          AsyncStorage.setItem(STORAGE_KEY_CANVAS_LINKS, JSON.stringify(updatedCanvasLinks)).catch(
            console.error
          );
        }
        if (flashcardsChanged) {
          AsyncStorage.setItem(STORAGE_KEY_FLASHCARDS, JSON.stringify(updatedFlashcards)).catch(
            console.error
          );
        }
        if (uiPatch.workspaceSession === null) {
          AsyncStorage.removeItem(STORAGE_KEY_WORKSPACE_SESSION).catch(console.error);
        }
        triggerAutoBackupForState(get());
      })
      .catch(console.error);
  },
  emptyTrash: () => {
    const state = get();
    const deletedNotes = state.notes.filter((n) => n.isDeleted);
    const deletedIds = new Set(deletedNotes.map((n) => n.id));
    const candidateDocIds = new Set<string>();
    for (const removedNote of deletedNotes) {
      for (const p of removedNote.pdfPages || []) {
        if (p?.sourceDocId) candidateDocIds.add(p.sourceDocId);
      }
    }
    const updatedNotes = state.notes.filter((n) => !n.isDeleted);
    const updatedWidgets = state.widgets.filter((w) => !deletedIds.has(w.noteId));
    const { nextLinks: updatedCanvasLinks, changed: linksChanged } =
      filterCanvasLinksExcludingNoteIds(state.canvasNoteLinks, deletedIds);
    const updatedFlashcards = state.flashcards.filter((c) => !deletedIds.has(c.noteId));
    const flashcardsChanged = updatedFlashcards.length !== state.flashcards.length;
    const uiPatch = clearUiReferencesForRemovedNotes(state, deletedIds);
    set({
      notes: updatedNotes,
      widgets: updatedWidgets,
      ...(linksChanged ? { canvasNoteLinks: updatedCanvasLinks } : {}),
      ...(flashcardsChanged ? { flashcards: updatedFlashcards } : {}),
      ...uiPatch,
    });
    // 휴지통 비우기 저장이 성공한 뒤에만 참조 없는 PDF 원본 바이너리와 연관 위젯/링크/복습카드/알림을 정리 (#107, #109)
    for (const docId of candidateDocIds) {
      pendingPrunePdfDocIds.add(docId);
    }
    persistNotes(updatedNotes, { removedIds: deletedIds })
      .then(() => {
        if (candidateDocIds.size > 0) {
          for (const docId of candidateDocIds) pendingPrunePdfDocIds.delete(docId);
          pruneUnreferencedPdfBinaries(get().notes, candidateDocIds);
        }
        for (const deletedId of deletedIds) {
          void cancelNoteReminderNotification(deletedId);
        }
        AsyncStorage.setItem(STORAGE_KEY_WIDGETS, JSON.stringify(updatedWidgets)).catch(console.error);
        if (linksChanged) {
          AsyncStorage.setItem(STORAGE_KEY_CANVAS_LINKS, JSON.stringify(updatedCanvasLinks)).catch(
            console.error
          );
        }
        if (flashcardsChanged) {
          AsyncStorage.setItem(STORAGE_KEY_FLASHCARDS, JSON.stringify(updatedFlashcards)).catch(
            console.error
          );
        }
        if (uiPatch.workspaceSession === null) {
          AsyncStorage.removeItem(STORAGE_KEY_WORKSPACE_SESSION).catch(console.error);
        }
        triggerAutoBackupForState(get());
      })
      .catch(console.error);
  },
  toggleArchiveNote: (id) => {
    const state = get();
    const target = state.notes.find((note) => note.id === id);
    if (!target) return;
    const willBeArchived = !target.isArchived;
    const now = Date.now();
    const updatedNotes = state.notes.map((note) =>
      note.id === id ? { ...note, isArchived: willBeArchived, updatedAt: now } : note
    );
    const uiPatch = willBeArchived
      ? clearUiReferencesForRemovedNotes(state, new Set([id]), { keepSession: true })
      : {};
    const nextArchiveUndo = willBeArchived
      ? {
          noteIds: [id],
          previous: [{ id, isArchived: target.isArchived }],
        }
      : state.lastArchiveUndo && state.lastArchiveUndo.noteIds.includes(id)
      ? null
      : state.lastArchiveUndo;
    set({ notes: updatedNotes, lastArchiveUndo: nextArchiveUndo, ...uiPatch });
    persistNotes(updatedNotes, { changedIds: [id] }).catch(console.error);
    const updatedTarget = updatedNotes.find((n) => n.id === id);
    if (updatedTarget) {
      void syncNoteReminderSchedule(updatedTarget, parseReminderScheduledDate);
    }
    triggerAutoBackupForState(get());
  },

  undoLastArchive: () => {
    const state = get();
    const undo = state.lastArchiveUndo;
    if (!undo || !Array.isArray(undo.previous) || undo.previous.length === 0) return;
    const prevMap = new Map(undo.previous.map((item) => [item.id, item.isArchived]));
    const now = Date.now();
    const changedIds: string[] = [];
    const updatedNotes = state.notes.map((note) => {
      if (!prevMap.has(note.id)) return note;
      changedIds.push(note.id);
      return {
        ...note,
        isArchived: prevMap.get(note.id),
        updatedAt: now,
      };
    });
    set({ notes: updatedNotes, lastArchiveUndo: null });
    if (changedIds.length > 0) {
      persistNotes(updatedNotes, { changedIds }).catch(console.error);
      for (const id of changedIds) {
        const updatedTarget = updatedNotes.find((n) => n.id === id);
        if (updatedTarget) {
          void syncNoteReminderSchedule(updatedTarget, parseReminderScheduledDate);
        }
      }
      triggerAutoBackupForState(get());
    }
  },

  batchUpdateNotes: (noteIds, patch) => {
    const state = get();
    if (!Array.isArray(noteIds) || noteIds.length === 0) return [];
    const idSet = new Set(noteIds);
    const previousStates: BatchNoteUndoSnapshot[] = [];
    const now = Date.now();
    const normTag = (t: string) => t.trim().replace(/^#/, '');
    const addTagsClean = (patch.addTags || []).map(normTag).filter(Boolean);
    const removeTagsSet = new Set((patch.removeTags || []).map(normTag).filter(Boolean));

    const changedFields: Array<'boardId' | 'tags' | 'isArchived' | 'isDeleted' | 'color' | 'isInbox'> = [];
    if (patch.boardId !== undefined) changedFields.push('boardId');
    if (addTagsClean.length > 0 || removeTagsSet.size > 0) changedFields.push('tags');
    if (patch.isArchived !== undefined) changedFields.push('isArchived');
    if (patch.isDeleted !== undefined) changedFields.push('isDeleted');
    if (patch.color !== undefined) changedFields.push('color');
    if (patch.isInbox !== undefined) changedFields.push('isInbox');

    const updatedNotes = state.notes.map((note) => {
      if (!idSet.has(note.id)) return note;
      const origTags = [...(note.tags || [])];
      let nextTags = [...origTags];
      const actuallyRemovedTags: string[] = [];
      if (removeTagsSet.size > 0) {
        nextTags = nextTags.filter((t) => {
          const hit = removeTagsSet.has(normTag(t));
          if (hit) actuallyRemovedTags.push(t);
          return !hit;
        });
      }
      const actuallyAddedTags: string[] = [];
      if (addTagsClean.length > 0) {
        const existingSet = new Set(nextTags.map(normTag));
        for (const t of addTagsClean) {
          if (!existingSet.has(t)) {
            nextTags.push(t);
            actuallyAddedTags.push(t);
            existingSet.add(t);
          }
        }
      }

      const perNoteChangedFields: Array<'boardId' | 'tags' | 'isArchived' | 'isDeleted' | 'color' | 'isInbox'> = [];
      if (patch.boardId !== undefined) perNoteChangedFields.push('boardId');
      if (actuallyAddedTags.length > 0 || actuallyRemovedTags.length > 0) {
        perNoteChangedFields.push('tags');
      }
      if (patch.isArchived !== undefined) perNoteChangedFields.push('isArchived');
      if (patch.isDeleted !== undefined) perNoteChangedFields.push('isDeleted');
      if (patch.color !== undefined) perNoteChangedFields.push('color');
      if (patch.isInbox !== undefined) perNoteChangedFields.push('isInbox');

      if (perNoteChangedFields.length === 0) {
        return note;
      }

      previousStates.push({
        id: note.id,
        boardId: note.boardId,
        tags: origTags,
        isArchived: note.isArchived,
        isDeleted: note.isDeleted,
        deletedAt: note.deletedAt,
        color: note.color,
        isInbox: note.isInbox,
        changedFields: perNoteChangedFields,
        ...(actuallyAddedTags.length > 0 ? { addedTags: actuallyAddedTags } : {}),
        ...(actuallyRemovedTags.length > 0 ? { removedTags: actuallyRemovedTags } : {}),
      });

      const nextIsDeleted =
        patch.isDeleted !== undefined ? patch.isDeleted : note.isDeleted;
      const nextDeletedAt =
        patch.isDeleted === true
          ? note.deletedAt ?? now
          : patch.isDeleted === false
          ? undefined
          : note.deletedAt;

      return {
        ...note,
        ...(patch.boardId !== undefined ? { boardId: patch.boardId } : {}),
        tags: nextTags,
        ...(patch.isArchived !== undefined ? { isArchived: patch.isArchived } : {}),
        ...(patch.isDeleted !== undefined
          ? { isDeleted: nextIsDeleted, deletedAt: nextDeletedAt }
          : {}),
        ...(patch.color !== undefined ? { color: patch.color } : {}),
        ...(patch.isInbox !== undefined ? { isInbox: patch.isInbox } : {}),
        updatedAt: now,
      };
    });

    if (previousStates.length === 0) return [];
    const changedIds = previousStates.map((p) => p.id);
    const changedIdSet = new Set(changedIds);
    const uiPatch =
      patch.isArchived === true || patch.isDeleted === true
        ? clearUiReferencesForRemovedNotes(state, changedIdSet, { keepSession: true })
        : {};
    const nextArchiveUndo =
      patch.isArchived === true
        ? {
            noteIds: changedIds,
            previous: previousStates.map((p) => ({ id: p.id, isArchived: p.isArchived })),
          }
        : state.lastArchiveUndo;

    set((prev) => ({
      notes: updatedNotes,
      lastArchiveUndo: nextArchiveUndo,
      ...uiPatch,
      selectedNoteForDedicatedEditor:
        prev.selectedNoteForDedicatedEditor && changedIdSet.has(prev.selectedNoteForDedicatedEditor.id)
          ? updatedNotes.find((n) => n.id === prev.selectedNoteForDedicatedEditor!.id) ||
            prev.selectedNoteForDedicatedEditor
          : prev.selectedNoteForDedicatedEditor,
    }));

    persistNotes(updatedNotes, { changedIds }).catch(console.error);
    if (patch.isArchived !== undefined || patch.isDeleted !== undefined) {
      for (const id of changedIds) {
        const updatedTarget = updatedNotes.find((n) => n.id === id);
        if (updatedTarget) {
          void syncNoteReminderSchedule(updatedTarget, parseReminderScheduledDate);
        }
      }
    }
    triggerAutoBackupForState(get());
    return previousStates;
  },

  undoBatchNoteUpdate: (previousStates) => {
    if (!Array.isArray(previousStates) || previousStates.length === 0) return;
    const state = get();
    const prevMap = new Map(previousStates.map((p) => [p.id, p]));
    const now = Date.now();
    const changedIds: string[] = [];

    const updatedNotes = state.notes.map((note) => {
      const snap = prevMap.get(note.id);
      if (!snap) return note;
      changedIds.push(note.id);
      const fieldSet = snap.changedFields ? new Set(snap.changedFields) : null;
      const shouldRestore = (field: 'boardId' | 'tags' | 'isArchived' | 'isDeleted' | 'color' | 'isInbox') =>
        fieldSet ? fieldSet.has(field) : true;
      const restoredTags = (() => {
        if (!shouldRestore('tags')) return undefined;
        if (snap.addedTags || snap.removedTags) {
          const norm = (t: string) => t.trim().replace(/^#/, '');
          const addedSet = new Set((snap.addedTags || []).map(norm));
          let merged = (note.tags || []).filter((t) => !addedSet.has(norm(t)));
          const existingSet = new Set(merged.map(norm));
          for (const rt of snap.removedTags || []) {
            if (!existingSet.has(norm(rt))) {
              merged.push(rt);
              existingSet.add(norm(rt));
            }
          }
          return merged;
        }
        if (snap.changedFields) return undefined;
        return [...(snap.tags || [])];
      })();
      return {
        ...note,
        ...(shouldRestore('boardId') ? { boardId: snap.boardId ?? note.boardId } : {}),
        ...(restoredTags !== undefined ? { tags: restoredTags } : {}),
        ...(shouldRestore('isArchived') ? { isArchived: snap.isArchived } : {}),
        ...(shouldRestore('isDeleted')
          ? { isDeleted: snap.isDeleted, deletedAt: snap.deletedAt }
          : {}),
        ...(shouldRestore('color') ? { color: snap.color ?? note.color } : {}),
        ...(shouldRestore('isInbox') && 'isInbox' in snap ? { isInbox: snap.isInbox } : {}),
        updatedAt: now,
      };
    });

    if (changedIds.length === 0) return;
    const changedIdSet = new Set(changedIds);
    set((prev) => ({
      notes: updatedNotes,
      selectedNoteForDedicatedEditor:
        prev.selectedNoteForDedicatedEditor && changedIdSet.has(prev.selectedNoteForDedicatedEditor.id)
          ? updatedNotes.find((n) => n.id === prev.selectedNoteForDedicatedEditor!.id) ||
            prev.selectedNoteForDedicatedEditor
          : prev.selectedNoteForDedicatedEditor,
    }));
    persistNotes(updatedNotes, { changedIds }).catch(console.error);
    for (const id of changedIds) {
      const updatedTarget = updatedNotes.find((n) => n.id === id);
      if (updatedTarget) {
        void syncNoteReminderSchedule(updatedTarget, parseReminderScheduledDate);
      }
    }
    triggerAutoBackupForState(get());
  },

  // ColorNote 기능 4: 리마인더 & 알람
  setNoteReminder: (id, reminder, options) => {
    const state = get();
    const updatedNotes = state.notes.map((note) =>
      note.id === id ? { ...note, reminder, updatedAt: Date.now() } : note
    );
    set({ notes: updatedNotes });
    persistNotes(updatedNotes, { changedIds: [id] }).catch(console.error);
    const updatedTarget = updatedNotes.find((n) => n.id === id);
    if (updatedTarget && !options?.skipSchedule) {
      const effLock = getEffectiveLockState(updatedNotes, updatedTarget);
      void syncNoteReminderSchedule(updatedTarget, parseReminderScheduledDate, {
        requestPermissionIfNeeded: Boolean(reminder),
        isProtected: effLock.isProtected,
      });
    }
    triggerAutoBackupForState(get());
  },
  openReminderModal: (note) => set({ isReminderModalOpen: true, reminderTargetNote: note }),
  closeReminderModal: () => set({ isReminderModalOpen: false, reminderTargetNote: null }),

  // ColorNote 기능: 휴지통 & 보관함 모달
  openTrashModal: (tab = 'trash') => set({ isTrashModalOpen: true, trashModalInitialTab: tab }),
  closeTrashModal: () => set({ isTrashModalOpen: false }),

  // ColorNote 기능 5: 정렬 (보드별 정렬 상태 저장)
  setSortBy: (sort) => {
    const state = get();
    const boardKey = state.activeBoardId || 'all';
    const nextUiPrefs: WorkspaceUiPrefs = {
      ...state.uiPrefs,
      sortByByBoard: {
        ...(state.uiPrefs.sortByByBoard || {}),
        [boardKey]: sort,
      },
    };
    set((s) => ({
      filters: { ...s.filters, sortBy: sort },
      uiPrefs: nextUiPrefs,
    }));
    AsyncStorage.setItem(STORAGE_KEY_SORT, sort).catch(console.error);
    AsyncStorage.setItem(STORAGE_KEY_UI_PREFS, JSON.stringify(nextUiPrefs)).catch(console.error);
  },

  // ColorNote 기능: 그리드 / 리스트 레이아웃 토글
  setListLayout: (layout) => {
    set((s) => ({ filters: { ...s.filters, listLayout: layout } }));
    AsyncStorage.setItem(STORAGE_KEY_LAYOUT, layout).catch(console.error);
  },

  // ColorNote 기능: 체크리스트 전체 완료/해제/자동정렬
  checkAllChecklist: (noteId) => {
    const state = get();
    const updatedNotes = state.notes.map((note) => {
      if (note.id !== noteId) return note;
      const updatedChecklist = (note.checklist || []).map((item) => ({ ...item, completed: true }));
      return { ...note, checklist: updatedChecklist, updatedAt: Date.now() };
    });
    set({ notes: updatedNotes });
    persistNotes(updatedNotes, { changedIds: [noteId] }).catch(console.error);
    triggerAutoBackupForState(get());
  },

  uncheckAllChecklist: (noteId) => {
    const state = get();
    const updatedNotes = state.notes.map((note) => {
      if (note.id !== noteId) return note;
      const updatedChecklist = (note.checklist || []).map((item) => ({ ...item, completed: false }));
      return { ...note, checklist: updatedChecklist, updatedAt: Date.now() };
    });
    set({ notes: updatedNotes });
    persistNotes(updatedNotes, { changedIds: [noteId] }).catch(console.error);
    triggerAutoBackupForState(get());
  },

  toggleAutoSortChecked: (noteId) => {
    const state = get();
    const updatedNotes = state.notes.map((note) => {
      if (note.id !== noteId) return note;
      const willSort = !note.autoSortChecked;
      let list = [...(note.checklist || [])];
      if (willSort) {
        list.sort((a, b) => (a.completed === b.completed ? 0 : a.completed ? 1 : -1));
      }
      return { ...note, autoSortChecked: willSort, checklist: list, updatedAt: Date.now() };
    });
    set({ notes: updatedNotes });
    persistNotes(updatedNotes, { changedIds: [noteId] }).catch(console.error);
    triggerAutoBackupForState(get());
  },

  // ColorNote 기능 6: 캘린더 날짜 및 표시 월 저장
  setSelectedCalendarDate: (date) => {
    const nextMonth = isValidCalendarDateYmd(date) ? date.slice(0, 7) : get().calendarViewMonth;
    set({ selectedCalendarDate: date, calendarViewMonth: nextMonth });
    AsyncStorage.setItem(
      STORAGE_KEY_CALENDAR_VIEW,
      JSON.stringify({ selectedCalendarDate: date, calendarViewMonth: nextMonth })
    ).catch(console.error);
  },

  setCalendarViewMonth: (yearMonth) => {
    if (!isValidCalendarMonthYm(yearMonth)) return;
    const selectedCalendarDate = get().selectedCalendarDate;
    set({ calendarViewMonth: yearMonth });
    AsyncStorage.setItem(
      STORAGE_KEY_CALENDAR_VIEW,
      JSON.stringify({ selectedCalendarDate, calendarViewMonth: yearMonth })
    ).catch(console.error);
  },

  addNote: (data, destinationBoardId) => {
    const state = get();
    const newNoteId = 'note_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);
    const maxZ = state.notes.reduce((max, n) => Math.max(max, n.zIndex || 0), 0);
    const randomRotation = Number((Math.random() * 1.6 - 0.8).toFixed(1));

    const resolvedBoardId = destinationBoardId !== undefined
      ? ([destinationBoardId, state.activeBoardId, data.boardId, 'ideas'].find(
          (id) => id && id !== 'all' && state.boards.some((board) => board.id === id)
        ) ?? state.boards.find((board) => board.id !== 'all')?.id ?? 'all')
      : [state.activeBoardId, data.boardId].find((id) => id && id !== 'all') ?? 'ideas';

    // 기존 메모들과 겹치지 않는 첫 번째 빈 슬롯 탐색
    const safePos = findNonOverlappingPosition(40, 40, state.notes, newNoteId, resolvedBoardId, data);

    // 달력 뷰에서 특정 날짜를 선택하고 작성한 경우 해당 날짜로 일정 자동 연동
    // (단, 에디터에서 reminder 키를 명시 전달한 경우에는 일반 메모에 달력 날짜를 몰래 붙이지 않음)
    const hasExplicitReminder = Object.prototype.hasOwnProperty.call(data, 'reminder');
    const targetCalendarDate = hasExplicitReminder
      ? null
      : state.pendingCalendarDate || (state.viewMode === 'calendar' ? state.selectedCalendarDate : null);
    const resolvedReminder = hasExplicitReminder
      ? data.reminder
      : data.reminder ||
        (targetCalendarDate
          ? {
              date: targetCalendarDate,
              isCompleted: false,
              repeat: 'none',
            }
          : undefined);

    const isPdfNote =
      data.noteType === 'pdf' ||
      Boolean(data.pdfPages && data.pdfPages.length > 0) ||
      Boolean(data.pdfName);

    const createdAtNow = Date.now();
    const newNote: Note = {
      ...data,
      id: newNoteId,
      pdfDocUid: data.pdfDocUid || (isPdfNote ? `pdfdoc_${newNoteId}` : undefined),
      boardId: resolvedBoardId,
      reminder: resolvedReminder,
      canvasX: safePos.x,
      canvasY: safePos.y,
      zIndex: maxZ + 1,
      rotation: randomRotation,
      createdAt: createdAtNow,
      updatedAt: createdAtNow,
    };

    const rawNotes = [newNote, ...state.notes];
    const { updatedNotes, syncedNoteIds } =
      Array.isArray(newNote.checklist) && newNote.checklist.length > 0
        ? syncLinkedChecklistCompletionInNotes(rawNotes, newNoteId, [], newNote.checklist, createdAtNow)
        : { updatedNotes: rawNotes, syncedNoteIds: [] };

    set({ notes: updatedNotes, pendingCalendarDate: null });
    persistNotes(updatedNotes, { changedIds: [newNoteId, ...syncedNoteIds] }).catch(console.error);
    if (newNote.reminder) {
      void syncNoteReminderSchedule(newNote, parseReminderScheduledDate);
    }
    triggerAutoBackupForState(get());
    return newNoteId;
  },

  updateNote: (id, data) => {
    const state = get();
    const now = Date.now();
    const prevNote = state.notes.find((note) => note.id === id);
    const rawUpdatedNotes = state.notes.map((note) =>
      note.id === id ? { ...note, ...data, updatedAt: now } : note
    );
    const { updatedNotes, syncedNoteIds } =
      Array.isArray(data.checklist)
        ? syncLinkedChecklistCompletionInNotes(rawUpdatedNotes, id, prevNote?.checklist, data.checklist, now)
        : { updatedNotes: rawUpdatedNotes, syncedNoteIds: [] };
    const shouldSyncPdfPage =
      typeof data.lastReadPage === 'number' &&
      data.lastReadPage >= 1 &&
      (state.workspaceSession?.activeNoteId === id ||
        (state.activeEditorType === 'pdf' &&
          (!state.selectedNoteForDedicatedEditor ||
            state.selectedNoteForDedicatedEditor.id === id)));
    const nextSession = shouldSyncPdfPage
      ? {
          ...(state.workspaceSession || {}),
          activeNoteId: id,
          activeEditorType: 'pdf' as const,
          activeBoardId: state.workspaceSession?.activeBoardId ?? state.activeBoardId,
          activeSmartBoardId:
            state.workspaceSession?.activeSmartBoardId !== undefined
              ? state.workspaceSession.activeSmartBoardId
              : state.activeSmartBoardId,
          searchQuery: state.workspaceSession?.searchQuery ?? state.filters.searchQuery,
          pdfPage: Math.max(1, Math.round(data.lastReadPage!)),
          updatedAt: now,
        }
      : undefined;

    set((prev) => ({
      notes: updatedNotes,
      ...(nextSession ? { workspaceSession: nextSession } : {}),
      selectedNoteForDedicatedEditor:
        prev.selectedNoteForDedicatedEditor && prev.selectedNoteForDedicatedEditor.id === id
          ? { ...prev.selectedNoteForDedicatedEditor, ...data, updatedAt: now }
          : prev.selectedNoteForDedicatedEditor,
    }));
    if (nextSession) {
      AsyncStorage.setItem(STORAGE_KEY_WORKSPACE_SESSION, JSON.stringify(nextSession)).catch(
        console.error
      );
    }
    persistNotes(updatedNotes, { changedIds: [id, ...syncedNoteIds] }).catch(console.error);
    if (
      data.reminder !== undefined ||
      data.isDeleted !== undefined ||
      data.isArchived !== undefined
    ) {
      const updatedTarget = updatedNotes.find((n) => n.id === id);
      if (updatedTarget) {
        void syncNoteReminderSchedule(updatedTarget, parseReminderScheduledDate);
      }
    }
    triggerAutoBackupForState(get());
  },

  duplicateNote: (id, options) => {
    const state = get();
    const target = state.notes.find((n) => n.id === id);
    if (!target) return '';
    const maxZ = state.notes.reduce((max, n) => Math.max(max, n.zIndex || 0), 0);
    const now = Date.now();
    const rand = () => Math.random().toString(36).substring(2, 7);
    const newId = `note_${now}_${rand()}`;
    const targetBoardId =
      options?.targetBoardId && options.targetBoardId !== 'all'
        ? options.targetBoardId
        : target.boardId;
    const safePos = findNonOverlappingPosition(
      (target.canvasX || 40) + 320,
      target.canvasY || 40,
      state.notes,
      newId,
      targetBoardId || state.activeBoardId
    );
    const isPdf =
      target.noteType === 'pdf' ||
      Boolean(target.pdfPages && target.pdfPages.length > 0) ||
      Boolean(target.pdfDocUid) ||
      Boolean(target.pdfName);
    const isIndependent = options?.linkMode === 'independent';

    // PDF 문서 복제 시 새로운 문서 UID와 페이지 고유 ID를 부여하여 발췌 원문 링크가 원본 대신 사본을 열지 않도록 보장
    const clonedPdfPages = target.pdfPages
      ? target.pdfPages.map((p, idx) => ({
          ...p,
          id: `pdfp_copy_${now}_${idx + 1}_${rand()}`,
          pageNumber: p.pageNumber || idx + 1,
          textItems: p.textItems ? p.textItems.map((sp) => ({ ...sp })) : undefined,
        }))
      : undefined;

    const newTitle = target.title
      ? target.title.toLowerCase().endsWith('.pdf')
        ? `${target.title.slice(0, -4)} (사본).pdf`
        : `${target.title} (사본)`
      : '사본 메모';

    const newNote: Note = {
      ...target,
      id: newId,
      boardId: targetBoardId,
      title: newTitle,
      pdfName: target.pdfName
        ? target.pdfName.toLowerCase().endsWith('.pdf')
          ? `${target.pdfName.slice(0, -4)} (사본).pdf`
          : `${target.pdfName} (사본)`
        : target.pdfName,
      pdfDocUid: isPdf ? `pdfdoc_${newId}` : undefined,
      pdfPages: clonedPdfPages,
      images: (target.images || []).map((img) => ({
        ...img,
        id: `img_copy_${now}_${rand()}`,
      })),
      checklist: cloneChecklistItemsForDuplicate(target.checklist, {
        linkMode: options?.linkMode,
        nowMs: now,
      }),
      tags: [...(target.tags || [])],
      audioNotes: target.audioNotes
        ? target.audioNotes.map((a) => ({ ...a, id: `aud_copy_${now}_${rand()}` }))
        : undefined,
      stickers: target.stickers ? target.stickers.map((s) => ({ ...s })) : undefined,
      strokes: target.strokes
        ? target.strokes.map((s) => ({
            ...s,
            id: `strk_copy_${now}_${rand()}`,
            points: (s.points || []).map((pt) => ({ ...pt })),
          }))
        : undefined,
      textBoxes: target.textBoxes
        ? target.textBoxes.map((tb) => ({ ...tb, id: `tb_copy_${now}_${rand()}` }))
        : undefined,
      pageOverlays: target.pageOverlays
        ? target.pageOverlays.map((ov) => ({ ...ov, id: `ov_copy_${now}_${rand()}` }))
        : undefined,
      pdfStamps: target.pdfStamps
        ? target.pdfStamps.map((st) => ({ ...st, id: `stmp_copy_${now}_${rand()}` }))
        : undefined,
      pdfRedactions: target.pdfRedactions
        ? target.pdfRedactions.map((rd) => ({ ...rd, id: `rdct_copy_${now}_${rand()}` }))
        : undefined,
      pdfComments: target.pdfComments
        ? target.pdfComments.map((cm) => ({
            ...cm,
            id: `cmnt_copy_${now}_${rand()}`,
            messages: (cm.messages || []).map((m) => ({ ...m })),
          }))
        : undefined,
      pageRotations: target.pageRotations ? { ...target.pageRotations } : undefined,
      pageTemplates: target.pageTemplates ? { ...target.pageTemplates } : undefined,
      bookmarkedPages: target.bookmarkedPages ? [...target.bookmarkedPages] : undefined,
      pdfOutline: target.pdfOutline
        ? target.pdfOutline.map((o) => ({ ...o, id: `toc_copy_${now}_${rand()}` }))
        : undefined,
      excerptBlocks: cloneExcerptBlocksForDuplicate(target.excerptBlocks, {
        linkMode: options?.linkMode,
        nowMs: now,
      }),
      ...(isIndependent
        ? {
            pdfSourceLink: undefined,
            pdfSourceLinks: undefined,
            previousMeetingNoteId: undefined,
            linkedQuestionNoteId: undefined,
            linkedSolutionNoteId: undefined,
            revisionGroupId: undefined,
          }
        : {}),
      isOnboardingSample: undefined,
      versionHistory: undefined,
      isDeleted: false,
      deletedAt: undefined,
      isArchived: false,
      canvasX: safePos.x,
      canvasY: safePos.y,
      zIndex: maxZ + 1,
      createdAt: now,
      updatedAt: now,
    };
    const updatedNotes = [newNote, ...state.notes];
    set({ notes: updatedNotes });
    persistNotes(updatedNotes, { changedIds: [newId] }).catch(console.error);
    triggerAutoBackupForState(get());
    return newId;
  },

  togglePin: (id) => {
    const state = get();
    const updatedNotes = state.notes.map((note) =>
      note.id === id ? { ...note, isPinned: !note.isPinned, updatedAt: Date.now() } : note
    );
    set({ notes: updatedNotes });
    persistNotes(updatedNotes, { changedIds: [id] }).catch(console.error);
    triggerAutoBackupForState(get());
  },

  toggleChecklistItem: (noteId, itemId) => {
    const state = get();
    const now = Date.now();
    const prevNote = state.notes.find((note) => note.id === noteId);
    let nextTargetChecklist: ChecklistItem[] | undefined;
    const rawUpdatedNotes = state.notes.map((note) => {
      if (note.id !== noteId) return note;
      let updatedChecklist = note.checklist.map((item) =>
        item.id === itemId
          ? {
              ...item,
              completed: !item.completed,
              completedAt: !item.completed ? now : undefined,
            }
          : item
      );
      if (note.autoSortChecked) {
        updatedChecklist.sort((a, b) => (a.completed === b.completed ? 0 : a.completed ? 1 : -1));
      }
      nextTargetChecklist = updatedChecklist;
      return { ...note, checklist: updatedChecklist, updatedAt: now };
    });
    const { updatedNotes, syncedNoteIds } = syncLinkedChecklistCompletionInNotes(
      rawUpdatedNotes,
      noteId,
      prevNote?.checklist,
      nextTargetChecklist,
      now
    );
    set({ notes: updatedNotes });
    persistNotes(updatedNotes, { changedIds: [noteId, ...syncedNoteIds] }).catch(console.error);
    triggerAutoBackupForState(get());
  },

  updateCanvasPosition: (id, x, y) => {
    const state = get();
    // 다른 메모 위에 겹치게 놓으면 가장 가까운 빈 슬롯으로 자동 밀어내기(Snap-to-Free-Space)
    const safePos = findNonOverlappingPosition(x, y, state.notes, id, state.activeBoardId);
    const updatedNotes = state.notes.map((note) =>
      note.id === id ? { ...note, canvasX: safePos.x, canvasY: safePos.y } : note
    );
    set({ notes: updatedNotes });
    persistNotes(updatedNotes, { changedIds: [id] }).catch(console.error);
  },

  arrangeCanvasNotes: (targetNoteIds) => {
    const state = get();
    const targetIdSet = Array.isArray(targetNoteIds) ? new Set(targetNoteIds) : null;
    const colBottomY = [40, 40, 40, 40];
    const arrangedIds: string[] = [];
    let idx = 0;
    const updatedNotes = state.notes.map((note) => {
      if (targetIdSet && !targetIdSet.has(note.id)) return note;
      if (note.isDeleted || (note.isArchived && !state.filters.showArchived)) return note;
      if (state.activeBoardId !== 'all' && note.boardId !== state.activeBoardId) return note;

      // 가장 높이가 낮은 열에 배치하여 카드 길이가 달라도 절대 겹치지 않게 정돈 (Masonry Auto-Arrange)
      let targetCol = 0;
      for (let c = 1; c < colBottomY.length; c++) {
        if (colBottomY[c] < colBottomY[targetCol]) {
          targetCol = c;
        }
      }
      const x = 40 + targetCol * GRID_STEP_X;
      const y = colBottomY[targetCol];
      colBottomY[targetCol] = y + estimateNoteCardHeight(note) + CARD_GAP_Y;
      idx++;
      arrangedIds.push(note.id);
      return {
        ...note,
        canvasX: x,
        canvasY: y,
        rotation: 0,
        zIndex: idx,
      };
    });
    if (arrangedIds.length === 0) return;
    set({ notes: updatedNotes });
    persistNotes(updatedNotes, { changedIds: arrangedIds }).catch(console.error);
  },

  bringToFront: (id) => {
    const state = get();
    const maxZ = state.notes.reduce((max, n) => Math.max(max, n.zIndex || 0), 0);
    const updatedNotes = state.notes.map((note) =>
      note.id === id ? { ...note, zIndex: maxZ + 1 } : note
    );
    set({ notes: updatedNotes });
  },

  setActiveBoardId: (boardId) =>
    set((s) => {
      const savedSort = s.uiPrefs.sortByByBoard?.[boardId];
      return {
        activeBoardId: boardId,
        ...(savedSort ? { filters: { ...s.filters, sortBy: savedSort } } : {}),
        ...(boardId === 'all' && s.searchScopeToCurrentBoard
          ? { searchScopeToCurrentBoard: false }
          : {}),
      };
    }),

  setViewMode: (mode) => {
    set({ viewMode: mode });
    AsyncStorage.setItem(STORAGE_KEY_VIEWMODE, mode).catch(console.error);
  },

  toggleViewMode: () => {
    const current = get().viewMode;
    const nextMode = current === 'grid' ? 'canvas' : 'grid';
    set({ viewMode: nextMode });
    AsyncStorage.setItem(STORAGE_KEY_VIEWMODE, nextMode).catch(console.error);
  },

  addBoard: (name, icon = 'Folder') => {
    const state = get();
    const newBoard: Board = {
      id: 'board_' + Date.now(),
      name,
      icon,
    };
    const updatedBoards = [...state.boards, newBoard];
    set({ boards: updatedBoards, activeBoardId: newBoard.id });
    AsyncStorage.setItem(STORAGE_KEY_BOARDS, JSON.stringify(updatedBoards)).catch(console.error);
    triggerAutoBackupForState(get());
  },

  renameBoard: (id, name, icon) => {
    const trimmed = name.trim();
    if (!trimmed || id === 'all') return;
    const state = get();
    const updatedBoards = state.boards.map((b) =>
      b.id === id ? { ...b, name: trimmed, icon: icon || b.icon } : b
    );
    set({ boards: updatedBoards });
    AsyncStorage.setItem(STORAGE_KEY_BOARDS, JSON.stringify(updatedBoards)).catch(console.error);
    triggerAutoBackupForState(get());
  },

  getBoardDeleteImpact: (boardId) => {
    const state = get();
    if (!boardId || boardId === 'all') {
      return { noteCount: 0, crossBoardLinkCount: 0, smartBoardCount: 0 };
    }
    const boardNotes = state.notes.filter((n) => !n.isDeleted && n.boardId === boardId);
    const boardNoteIds = new Set(boardNotes.map((n) => n.id));
    const crossBoardLinkCount = state.canvasNoteLinks.filter((lnk) => {
      const fromIn = boardNoteIds.has(lnk.fromNoteId);
      const toIn = boardNoteIds.has(lnk.toNoteId);
      return fromIn !== toIn;
    }).length;
    const smartBoardCount = state.smartBoards.filter(
      (sb) => !sb.isBuiltIn && sb.query?.boardId === boardId
    ).length;
    return {
      noteCount: boardNotes.length,
      crossBoardLinkCount,
      smartBoardCount,
    };
  },

  deleteBoard: (id, options) => {
    const state = get();
    if (id === 'all') return;
    const destBoardId =
      options?.targetBoardId && options.targetBoardId !== id
        ? options.targetBoardId
        : id === 'ideas'
        ? 'all'
        : 'ideas';
    const updatedBoards = state.boards.filter((b) => b.id !== id);
    const movedIds: string[] = [];
    const updatedNotes = state.notes.map((n) => {
      if (n.boardId === id) {
        movedIds.push(n.id);
        return { ...n, boardId: destBoardId, updatedAt: Date.now() };
      }
      return n;
    });
    const movedIdSet = new Set(movedIds);
    let linksChanged = false;
    const updatedCanvasLinks = state.canvasNoteLinks.map((lnk) => {
      const touchesMovedNote =
        movedIdSet.has(lnk.fromNoteId) || movedIdSet.has(lnk.toNoteId);
      if (lnk.boardId === id || (touchesMovedNote && (!lnk.boardId || lnk.boardId === id))) {
        linksChanged = true;
        return { ...lnk, boardId: destBoardId };
      }
      return lnk;
    });
    const updatedBoardStrokes = state.canvasBoardStrokes.filter((s) => getStrokeBoardKey(s) !== id);
    const updatedSession =
      state.workspaceSession && state.workspaceSession.activeBoardId === id
        ? { ...state.workspaceSession, activeBoardId: destBoardId, updatedAt: Date.now() }
        : state.workspaceSession;
    const activeSmart = state.activeSmartBoardId
      ? state.smartBoards.find((sb) => sb.id === state.activeSmartBoardId)
      : null;
    const shouldClearSmartBoard = Boolean(activeSmart && activeSmart.query?.boardId === id);
    const nextBoardId = state.activeBoardId === id ? 'all' : state.activeBoardId;
    const restoredSortForNextBoard = state.uiPrefs.sortByByBoard?.[nextBoardId];
    let nextUiPrefs = state.uiPrefs;
    let uiPrefsChanged = false;
    if (state.uiPrefs.sortByByBoard && Object.prototype.hasOwnProperty.call(state.uiPrefs.sortByByBoard, id)) {
      const nextSortMap = { ...state.uiPrefs.sortByByBoard };
      delete nextSortMap[id];
      nextUiPrefs = { ...state.uiPrefs, sortByByBoard: nextSortMap };
      uiPrefsChanged = true;
    }
    set({
      boards: updatedBoards,
      notes: updatedNotes,
      canvasBoardStrokes: updatedBoardStrokes,
      ...(linksChanged ? { canvasNoteLinks: updatedCanvasLinks } : {}),
      ...(updatedSession !== state.workspaceSession ? { workspaceSession: updatedSession } : {}),
      ...(shouldClearSmartBoard ? { activeSmartBoardId: null } : {}),
      ...(uiPrefsChanged ? { uiPrefs: nextUiPrefs } : {}),
      ...(restoredSortForNextBoard && state.activeBoardId === id
        ? { filters: { ...state.filters, sortBy: restoredSortForNextBoard } }
        : {}),
      activeBoardId: nextBoardId,
    });
    AsyncStorage.setItem(STORAGE_KEY_BOARDS, JSON.stringify(updatedBoards)).catch(console.error);
    AsyncStorage.setItem(STORAGE_KEY_CANVAS_STROKES, JSON.stringify(updatedBoardStrokes)).catch(
      console.error
    );
    if (uiPrefsChanged) {
      AsyncStorage.setItem(STORAGE_KEY_UI_PREFS, JSON.stringify(nextUiPrefs)).catch(console.error);
    }
    if (linksChanged) {
      AsyncStorage.setItem(STORAGE_KEY_CANVAS_LINKS, JSON.stringify(updatedCanvasLinks)).catch(
        console.error
      );
    }
    if (updatedSession !== state.workspaceSession && updatedSession) {
      AsyncStorage.setItem(STORAGE_KEY_WORKSPACE_SESSION, JSON.stringify(updatedSession)).catch(
        console.error
      );
    }
    persistNotes(updatedNotes, { changedIds: movedIds }).catch(console.error);
    triggerAutoBackupForState(get());
  },

  setSearchQuery: (query) => set((s) => ({ filters: { ...s.filters, searchQuery: query } })),
  setSelectedTag: (tag) => set((s) => ({ filters: { ...s.filters, selectedTag: tag } })),
  setSelectedColor: (color) => set((s) => ({ filters: { ...s.filters, selectedColor: color } })),
  toggleFilterPinned: () => set((s) => ({ filters: { ...s.filters, onlyPinned: !s.filters.onlyPinned } })),
  toggleFilterImages: () => set((s) => ({ filters: { ...s.filters, onlyHasImages: !s.filters.onlyHasImages } })),
  toggleFilterChecklist: () => set((s) => ({ filters: { ...s.filters, onlyChecklist: !s.filters.onlyChecklist } })),
  resetFilters: () =>
    set((s) => ({
      filters: {
        ...initialFilters,
        listLayout: s.filters.listLayout,
        sortBy: s.filters.sortBy,
      },
      activeSmartBoardId: null,
      searchScopeToCurrentBoard: false,
      searchIncludeArchived: false,
    })),
  setIsSearchOpen: (open) =>
    set((s) => ({
      isSearchOpen: open,
      ...(!open && !s.isFullSearchOpen
        ? {
            filters: { ...s.filters, searchQuery: '' },
            searchScopeToCurrentBoard: false,
            searchIncludeArchived: false,
          }
        : {}),
    })),
  searchScopeToCurrentBoard: false,
  searchIncludeArchived: false,
  setSearchScopeToCurrentBoard: (scoped) => set({ searchScopeToCurrentBoard: scoped }),
  setSearchIncludeArchived: (include) => set({ searchIncludeArchived: include }),
  recentlyMovedNoteId: null,
  setRecentlyMovedNoteId: (noteId) => {
    set({ recentlyMovedNoteId: noteId });
    if (noteId) {
      setTimeout(() => {
        if (get().recentlyMovedNoteId === noteId) {
          set({ recentlyMovedNoteId: null });
        }
      }, 5000);
    }
  },

  openNewNoteEditor: (initialMode = 'text', initialTabType = 'note') => {
    if (initialMode === 'free' || initialTabType === 'canvas') {
      get().openCanvasWorkspace(null);
    } else if (initialTabType === 'pdf') {
      get().openPdfWorkspace(null);
    } else {
      get().openCreateNoteSheet();
    }
  },
  openEditNoteEditor: (note, bypassLockCheck = false) => {
    const state = get();
    const latest = state.notes.find((n) => n.id === note.id) || note;
    if (latest.isDeleted) return;

    if (!bypassLockCheck) {
      const lockState = getEffectiveLockState(state.notes, latest);
      if (lockState.isProtected && lockState.lockTarget) {
        set({
          activeEditorType: null,
          selectedNoteForDedicatedEditor: null,
        });
        get().openLockModal(lockState.lockTarget, () => {
          const refreshed = get().notes.find((n) => n.id === latest.id) || latest;
          if (!refreshed.isDeleted) {
            get().openEditNoteEditor(refreshed, true);
          }
        });
        return;
      }
    }

    // 벤치마크 1:1 라우팅
    // 1) 체크리스트 메모
    if (latest.noteType === 'checklist' || (latest.checklist && latest.checklist.length > 0)) {
      set({
        activeEditorType: 'checklist',
        selectedNoteForDedicatedEditor: latest,
      });
      get().saveWorkspaceSession({ activeNoteId: latest.id, activeEditorType: 'checklist' });
      return;
    }
    // 2) PDF 문서 메모
    if (
      latest.noteType === 'pdf' ||
      latest.pdfUri ||
      (latest.pdfPages && latest.pdfPages.length > 0) ||
      latest.title?.toLowerCase().includes('.pdf')
    ) {
      const sessionPage =
        state.workspaceSession?.activeNoteId === latest.id
          ? state.workspaceSession?.pdfPage
          : undefined;
      const restoredPage = Math.max(1, latest.lastReadPage || sessionPage || 1);
      set({
        activeEditorType: 'pdf',
        selectedNoteForDedicatedEditor: latest,
        pendingPdfTarget: {
          noteId: latest.id,
          pageNumber: restoredPage,
        },
      });
      get().saveWorkspaceSession({
        activeNoteId: latest.id,
        activeEditorType: 'pdf',
        pdfPage: restoredPage,
      });
      return;
    }
    // 3) 손글씨 캔버스 메모
    if (
      latest.noteType === 'canvas' ||
      (latest.strokes && latest.strokes.length > 0) ||
      latest.freeDrawingData
    ) {
      set({
        activeEditorType: 'canvas',
        selectedNoteForDedicatedEditor: latest,
      });
      get().saveWorkspaceSession({ activeNoteId: latest.id, activeEditorType: 'canvas' });
      return;
    }
    // 4) 기본 텍스트 메모 -> ColorNote 줄노트 에디터
    set({
      activeEditorType: 'text',
      selectedNoteForDedicatedEditor: latest,
    });
    get().saveWorkspaceSession({ activeNoteId: latest.id, activeEditorType: 'text' });
  },
  closeEditor: () =>
    set({
      selectedNoteForEdit: null,
      isEditorOpen: false,
      activeEditorType: null,
      selectedNoteForDedicatedEditor: null,
    }),

  // 탭 & 모드 & 캡처 액션
  setEditorMode: (mode) => set({ editorMode: mode }),
  setCapturedSnippet: (data) => set({ capturedSnippet: data }),
  addEditorTab: (tabData) => {
    const id = 'tab_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6);
    const newTab: EditorTab = { ...tabData, id };
    set((s) => ({
      editorTabs: [...s.editorTabs, newTab],
      activeEditorTabId: id,
      editorMode: tabData.type === 'canvas' ? 'free' : s.editorMode,
    }));
    return id;
  },
  closeEditorTab: (id) => {
    const state = get();
    if (state.editorTabs.length <= 1) return;
    const filtered = state.editorTabs.filter((t) => t.id !== id);
    const nextActiveId =
      state.activeEditorTabId === id ? filtered[filtered.length - 1].id : state.activeEditorTabId;
    set({ editorTabs: filtered, activeEditorTabId: nextActiveId });
  },
  setActiveEditorTab: (id) => {
    const state = get();
    const tab = state.editorTabs.find((t) => t.id === id);
    set({
      activeEditorTabId: id,
      ...(tab?.type === 'canvas' ? { editorMode: 'free' as EditorMode } : {}),
    });
  },
  updateEditorTab: (id, partial) => {
    set((s) => ({
      editorTabs: s.editorTabs.map((t) => (t.id === id ? { ...t, ...partial } : t)),
    }));
  },

  // 기기간 공유 모달
  openDeviceSyncModal: () => set({ isDeviceSyncModalOpen: true }),
  closeDeviceSyncModal: () => set({ isDeviceSyncModalOpen: false }),

  openImageViewer: (uri, options) =>
    set({
      activeImageModalUri: uri,
      activeImageModalCropRect: options?.cropRect || null,
      activeImageModalPins: options?.pins || null,
    }),
  closeImageViewer: () =>
    set({
      activeImageModalUri: null,
      activeImageModalCropRect: null,
      activeImageModalPins: null,
    }),

  inspectBackupExportScope: (options) => {
    return buildScopedBackupData(get(), options).scopePreview;
  },

  prepareCompleteProjectBackup: async (options) => {
    const state = get();
    const scoped = buildScopedBackupData(state, options);
    const { binaries: pdfBinaries, missingDocIds } = await collectPdfBinariesForNotes(
      scoped.sanitizedNotes
    );
    const missingPdfAssets = buildMissingPdfAssetItems(scoped.sanitizedNotes, missingDocIds);
    const assetSummary = computeBackupAssetSummary(
      scoped.sanitizedNotes,
      pdfBinaries,
      scoped.scopedFlashcards
    );
    const json = JSON.stringify(
      {
        version: '2.0.0',
        schemaVersion: NOTE_SCHEMA_VERSION,
        notes: scoped.sanitizedNotes,
        boards: scoped.scopedBoards,
        widgets: scoped.scopedWidgets,
        canvasBoardStrokes: scoped.scopedStrokes,
        boardStrokes: scoped.scopedStrokes,
        studyPacks: scoped.scopedStudyPacks,
        ocrGlossary: scoped.scopedOcrGlossary,
        canvasZones: scoped.scopedCanvasZones,
        ...(scoped.scopedCalendarStickers !== undefined
          ? { calendarStickers: scoped.scopedCalendarStickers }
          : {}),
        ...(scoped.scopedLunarDisplayMode !== undefined
          ? { lunarDisplayMode: scoped.scopedLunarDisplayMode }
          : {}),
        pdfBinaries,
        smartBoards: scoped.scopedCustomSmartBoards,
        flashcards: scoped.scopedFlashcards,
        canvasNoteLinks: scoped.scopedCanvasLinks,
        ...(scoped.scopedWorkspaceSession
          ? { workspaceSession: scoped.scopedWorkspaceSession }
          : {}),
        assetSummary,
        exportedAt: Date.now(),
      },
      null,
      2
    );
    return {
      json,
      missingDocIds,
      missingPdfAssets,
      hasMissingAssets: missingDocIds.length > 0,
      scopePreview: scoped.scopePreview,
    };
  },

  exportAllData: (options) => {
    const state = get();
    const scoped = buildScopedBackupData(state, options);
    const syncPdfBinaries = collectSyncPdfBinariesForNotes(scoped.sanitizedNotes);
    const assetSummary = computeBackupAssetSummary(
      scoped.sanitizedNotes,
      syncPdfBinaries,
      scoped.scopedFlashcards
    );
    return JSON.stringify(
      {
        version: '2.0.0',
        schemaVersion: NOTE_SCHEMA_VERSION,
        notes: scoped.sanitizedNotes,
        boards: scoped.scopedBoards,
        widgets: scoped.scopedWidgets,
        canvasBoardStrokes: scoped.scopedStrokes,
        boardStrokes: scoped.scopedStrokes,
        studyPacks: scoped.scopedStudyPacks,
        ocrGlossary: scoped.scopedOcrGlossary,
        canvasZones: scoped.scopedCanvasZones,
        ...(scoped.scopedCalendarStickers !== undefined
          ? { calendarStickers: scoped.scopedCalendarStickers }
          : {}),
        ...(scoped.scopedLunarDisplayMode !== undefined
          ? { lunarDisplayMode: scoped.scopedLunarDisplayMode }
          : {}),
        ...(Object.keys(syncPdfBinaries).length > 0 ? { pdfBinaries: syncPdfBinaries } : {}),
        ...(scoped.scopedCustomSmartBoards.length > 0
          ? { smartBoards: scoped.scopedCustomSmartBoards }
          : {}),
        ...(scoped.scopedFlashcards.length > 0 ? { flashcards: scoped.scopedFlashcards } : {}),
        ...(scoped.scopedCanvasLinks.length > 0
          ? { canvasNoteLinks: scoped.scopedCanvasLinks }
          : {}),
        ...(scoped.scopedWorkspaceSession
          ? { workspaceSession: scoped.scopedWorkspaceSession }
          : {}),
        assetSummary,
        exportedAt: Date.now(),
      },
      null,
      2
    );
  },

  exportCompleteProjectBackup: async (options) => {
    const prepared = await get().prepareCompleteProjectBackup(options);
    return prepared.json;
  },

  importAllData: async (jsonData, options) => {
    const validated = validateBackupPayload(jsonData);
    if (!validated.valid || !validated.data) {
      return false;
    }

    const {
      notes: restoredNotesRaw,
      boards: restoredBoardsRaw,
      widgets: restoredWidgetsRaw,
      canvasBoardStrokes: restoredBoardStrokes,
      calendarStickers: restoredStickersRaw,
      lunarDisplayMode: restoredLunar,
      pdfBinaries: restoredPdfBinaries,
      smartBoards: restoredSmartBoardsRaw,
      flashcards: restoredFlashcardsRaw,
      canvasNoteLinks: restoredCanvasLinksRaw,
      workspaceSession: restoredWorkspaceSession,
      studyPacks: restoredStudyPacksRaw,
      ocrGlossary: restoredOcrGlossaryRaw,
      canvasZones: restoredCanvasZonesRaw,
    } = validated.data;

    const state = get();
    const boardFilter =
      options?.selectedBoardIds && options.selectedBoardIds.length > 0
        ? new Set(options.selectedBoardIds)
        : null;
    const noteFilter =
      options?.selectedNoteIds && options.selectedNoteIds.length > 0
        ? new Set(options.selectedNoteIds)
        : null;
    const isSelectiveMerge = Boolean(
      (boardFilter && options?.mergeSelectedBoardsOnly !== false) ||
        (noteFilter && options?.mergeSelectedNotesOnly !== false)
    );

    // 기기 간 경로(file://, content:// 등)를 내장 휴대용 데이터(data URI / pdfBinaries)로 정규화하고 v2 스키마로 안전 업그레이드
    const normalizedBackupNotes = migrateNotesToV2(
      normalizePortableAttachmentsOnRestore(restoredNotesRaw, restoredPdfBinaries)
    );

    // 로컬 기기에 이미 존재하던 잠긴 메모의 개별 lockPin은 보존하되 백업 파일의 평문 PIN은 제외된 상태에서도 잠금 해제 가능하도록 유지
    const existingLocalPins = new Map<string, string>();
    const noteBoardMap = new Map<string, string>();
    for (const prevNote of state.notes) {
      noteBoardMap.set(prevNote.id, prevNote.boardId || 'all');
      if (prevNote.lockPin) {
        existingLocalPins.set(prevNote.id, prevNote.lockPin);
      }
    }

    const incomingRestoredNotes = normalizedBackupNotes
      .filter((n) => {
        const boardPass = !boardFilter || boardFilter.has(n.boardId || 'all');
        const notePass = !noteFilter || noteFilter.has(n.id);
        return boardPass && notePass;
      })
      .map((n) => {
        const targetBoardId = options?.targetBoardMap?.[n.id];
        const withBoard =
          targetBoardId && targetBoardId !== n.boardId ? { ...n, boardId: targetBoardId } : n;
        if (withBoard.isLocked && !withBoard.lockPin && existingLocalPins.has(withBoard.id)) {
          return { ...withBoard, lockPin: existingLocalPins.get(withBoard.id) };
        }
        return withBoard;
      });

    const incomingIds = new Set(incomingRestoredNotes.map((n) => n.id));
    for (const backupNote of incomingRestoredNotes) {
      noteBoardMap.set(backupNote.id, backupNote.boardId || 'all');
    }

    const keptLocalNotes = isSelectiveMerge
      ? state.notes.filter((n) => {
          if (incomingIds.has(n.id)) return false;
          if (noteFilter) return true;
          return !boardFilter || !boardFilter.has(n.boardId || 'all');
        })
      : [];
    const keptUnselectedNoteIds = new Set(keptLocalNotes.map((n) => n.id));
    const restoredNotes = isSelectiveMerge
      ? [...incomingRestoredNotes, ...keptLocalNotes]
      : incomingRestoredNotes;

    const validRestoredIds = new Set(restoredNotes.filter((n) => !n.isDeleted).map((n) => n.id));

    // 1. 보드 목록: 선택 복원 시 선택하지 않은 기존 보드는 그대로 보존하고 선택한 보드(또는 선택한 메모의 대상 보드)만 병합/갱신
    let nextBoards: Board[];
    if (isSelectiveMerge) {
      const referencedBoards = new Set(incomingRestoredNotes.map((n) => n.boardId || 'all'));
      const incomingBoardMap = new Map<string, Board>();
      for (const b of restoredBoardsRaw || []) {
        if (b && b.id) incomingBoardMap.set(b.id, b);
      }
      const mergedBoards: Board[] = [];
      const seenBoardIds = new Set<string>();
      for (const curBoard of state.boards) {
        if (boardFilter?.has(curBoard.id) && incomingBoardMap.has(curBoard.id)) {
          mergedBoards.push(incomingBoardMap.get(curBoard.id)!);
        } else {
          mergedBoards.push(curBoard);
        }
        seenBoardIds.add(curBoard.id);
      }
      for (const [bId, incBoard] of incomingBoardMap.entries()) {
        if ((boardFilter?.has(bId) || referencedBoards.has(bId)) && !seenBoardIds.has(bId)) {
          mergedBoards.push(incBoard);
          seenBoardIds.add(bId);
        }
      }
      nextBoards = mergedBoards.length > 0 ? mergedBoards : DEFAULT_BOARDS;
    } else {
      nextBoards =
        Array.isArray(restoredBoardsRaw) && restoredBoardsRaw.length > 0
          ? restoredBoardsRaw
          : DEFAULT_BOARDS;
    }

    // 2. 위젯 목록: 선택 복원 시 선택하지 않은 보드/메모의 기존 위젯은 유지
    let nextWidgets: WidgetConfig[];
    if (isSelectiveMerge) {
      const keptWidgets = state.widgets.filter(
        (w) =>
          validRestoredIds.has(w.noteId) &&
          (keptUnselectedNoteIds.has(w.noteId) ||
            (boardFilter ? !boardFilter.has(noteBoardMap.get(w.noteId) || 'all') : true))
      );
      const incomingWidgets = (restoredWidgetsRaw || []).filter(
        (w) =>
          validRestoredIds.has(w.noteId) &&
          (incomingIds.has(w.noteId) ||
            Boolean(boardFilter && boardFilter.has(noteBoardMap.get(w.noteId) || 'all')))
      );
      const byWidgetId = new Map<string, WidgetConfig>();
      for (const w of keptWidgets) byWidgetId.set(w.id, w);
      for (const w of incomingWidgets) byWidgetId.set(w.id, w);
      nextWidgets = Array.from(byWidgetId.values());
    } else {
      nextWidgets = Array.isArray(restoredWidgetsRaw)
        ? restoredWidgetsRaw.filter((w) => validRestoredIds.has(w.noteId))
        : [];
    }

    // 3. 캔버스 보드 필기(canvasBoardStrokes): 선택 보드 복원 시 선택하지 않은 보드의 필기는 보존
    const nextBoardStrokes: FreeHandStroke[] =
      isSelectiveMerge && boardFilter
        ? [
            ...state.canvasBoardStrokes.filter((s) => !boardFilter.has(getStrokeBoardKey(s))),
            ...(restoredBoardStrokes || []).filter((s) => boardFilter.has(getStrokeBoardKey(s))),
          ]
        : isSelectiveMerge
        ? state.canvasBoardStrokes
        : restoredBoardStrokes || [];

    // 4. 스마트 보드(smartBoards): 선택 보드 복원 시 선택하지 않은 보드의 사용자 스마트 보드는 유지
    const incomingCustomSmartBoards = Array.isArray(restoredSmartBoardsRaw)
      ? restoredSmartBoardsRaw.filter((sb) => sb && typeof sb.id === 'string' && !sb.isBuiltIn)
      : [];
    let customSmartBoards: SmartBoardDefinition[];
    if (isSelectiveMerge && boardFilter) {
      const existingCustom = state.smartBoards.filter((sb) => sb && !sb.isBuiltIn);
      const keptCustom = existingCustom.filter(
        (sb) => !sb.query?.boardId || !boardFilter.has(sb.query.boardId)
      );
      const scopedIncoming = incomingCustomSmartBoards.filter(
        (sb) => Boolean(sb.query?.boardId && boardFilter.has(sb.query.boardId))
      );
      const bySbId = new Map<string, SmartBoardDefinition>();
      for (const sb of keptCustom) bySbId.set(sb.id, sb);
      for (const sb of scopedIncoming) bySbId.set(sb.id, sb);
      customSmartBoards = Array.from(bySbId.values());
    } else if (isSelectiveMerge) {
      customSmartBoards = state.smartBoards.filter((sb) => sb && !sb.isBuiltIn);
    } else {
      customSmartBoards = incomingCustomSmartBoards;
    }
    const nextSmartBoards = [...BUILT_IN_SMART_BOARDS, ...customSmartBoards];

    // 5. 복습 카드(flashcards): 선택 복원 시 선택하지 않은 보드/메모에 속한 복습 카드는 100% 보존
    let nextFlashcards: ReviewFlashcard[];
    if (isSelectiveMerge) {
      const keptCards = state.flashcards.filter(
        (c) =>
          keptUnselectedNoteIds.has(c.noteId) ||
          (!incomingIds.has(c.noteId) &&
            (!boardFilter || !boardFilter.has(noteBoardMap.get(c.noteId) || 'all')))
      );
      const incomingCards = (restoredFlashcardsRaw || []).filter(
        (c) =>
          incomingIds.has(c.noteId) ||
          Boolean(boardFilter && boardFilter.has(noteBoardMap.get(c.noteId) || 'all'))
      );
      const byCardId = new Map<string, ReviewFlashcard>();
      for (const c of keptCards) byCardId.set(c.id, c);
      for (const c of incomingCards) byCardId.set(c.id, c);
      nextFlashcards = Array.from(byCardId.values());
    } else {
      nextFlashcards = Array.isArray(restoredFlashcardsRaw) ? restoredFlashcardsRaw : [];
    }

    // 6. 캔버스 의미 연결선(canvasNoteLinks): 선택 복원 시 선택하지 않은 보드/메모의 연결선은 100% 보존
    const resolveLinkBoard = (lnk: CanvasNoteLink): string => {
      if (lnk.boardId && lnk.boardId !== 'all') return lnk.boardId;
      const fromBoard = noteBoardMap.get(lnk.fromNoteId);
      const toBoard = noteBoardMap.get(lnk.toNoteId);
      if (boardFilter) {
        if (fromBoard && boardFilter.has(fromBoard)) return fromBoard;
        if (toBoard && boardFilter.has(toBoard)) return toBoard;
      }
      return fromBoard || toBoard || lnk.boardId || 'all';
    };

    let nextCanvasLinks: CanvasNoteLink[];
    if (isSelectiveMerge && boardFilter) {
      const keptLinks = state.canvasNoteLinks.filter(
        (lnk) => !boardFilter.has(resolveLinkBoard(lnk))
      );
      const incomingLinks = (restoredCanvasLinksRaw || []).filter((lnk) =>
        boardFilter.has(resolveLinkBoard(lnk))
      );
      const byLinkId = new Map<string, CanvasNoteLink>();
      for (const lnk of keptLinks) byLinkId.set(lnk.id, lnk);
      for (const lnk of incomingLinks) byLinkId.set(lnk.id, lnk);
      nextCanvasLinks = Array.from(byLinkId.values());
    } else if (isSelectiveMerge) {
      const incomingConnectedLinks = (restoredCanvasLinksRaw || []).filter(
        (lnk) =>
          validRestoredIds.has(lnk.fromNoteId) &&
          validRestoredIds.has(lnk.toNoteId) &&
          (incomingIds.has(lnk.fromNoteId) || incomingIds.has(lnk.toNoteId))
      );
      const byLinkId = new Map<string, CanvasNoteLink>();
      for (const lnk of state.canvasNoteLinks) byLinkId.set(lnk.id, lnk);
      for (const lnk of incomingConnectedLinks) byLinkId.set(lnk.id, lnk);
      nextCanvasLinks = Array.from(byLinkId.values());
    } else {
      nextCanvasLinks = Array.isArray(restoredCanvasLinksRaw) ? restoredCanvasLinksRaw : [];
    }

    let nextStickers: Record<string, { emoji: string; label?: string }>;
    if (isSelectiveMerge) {
      if (options?.includeCalendarStickers) {
        nextStickers = options.overwriteCalendarStickerConflicts
          ? { ...state.calendarDateStickers, ...(restoredStickersRaw || {}) }
          : { ...(restoredStickersRaw || {}), ...state.calendarDateStickers };
      } else {
        // 선택 복원 시 공통 달력 스티커는 기본 분리(현재 상태 유지)
        nextStickers = state.calendarDateStickers;
      }
    } else {
      nextStickers = restoredStickersRaw || {};
    }

    const nextLunar = isSelectiveMerge
      ? state.lunarDisplayMode || restoredLunar || 'key_days'
      : restoredLunar || 'key_days';
    const nextActiveBoardId = nextBoards.some((b) => b.id === state.activeBoardId)
      ? state.activeBoardId
      : 'all';
    const isRestoredSessionInScope =
      !restoredWorkspaceSession ||
      (!boardFilter && !noteFilter) ||
      (restoredWorkspaceSession.activeNoteId
        ? incomingIds.has(restoredWorkspaceSession.activeNoteId)
        : Boolean(
            boardFilter &&
              restoredWorkspaceSession.activeBoardId &&
              restoredWorkspaceSession.activeBoardId !== 'all' &&
              boardFilter.has(restoredWorkspaceSession.activeBoardId)
          ));
    const nextWorkspaceSession = isSelectiveMerge
      ? state.workspaceSession || (isRestoredSessionInScope ? restoredWorkspaceSession : null)
      : restoredWorkspaceSession ?? state.workspaceSession ?? null;

    const hasIncomingStudyPacks = Array.isArray(restoredStudyPacksRaw);
    const hasIncomingOcrGlossary = Array.isArray(restoredOcrGlossaryRaw);
    const hasIncomingCanvasZones = Array.isArray(restoredCanvasZonesRaw);

    const nextStudyPacks = !isSelectiveMerge
      ? hasIncomingStudyPacks
        ? restoredStudyPacksRaw!
        : state.studyPacks
      : hasIncomingStudyPacks && boardFilter
      ? (() => {
          const byId = new Map(state.studyPacks.map((p) => [p.id, p]));
          for (const sp of restoredStudyPacksRaw!) {
            if (
              (sp.boardId && boardFilter.has(sp.boardId)) ||
              sp.items.some((it) => incomingIds.has(it.noteId))
            ) {
              byId.set(sp.id, sp);
            }
          }
          return Array.from(byId.values());
        })()
      : state.studyPacks;

    const nextOcrGlossary = !isSelectiveMerge
      ? hasIncomingOcrGlossary
        ? restoredOcrGlossaryRaw!
        : state.ocrGlossary
      : state.ocrGlossary;

    const nextCanvasZones = !isSelectiveMerge
      ? hasIncomingCanvasZones
        ? restoredCanvasZonesRaw!
        : state.canvasZones
      : hasIncomingCanvasZones && boardFilter
      ? [
          ...state.canvasZones.filter((z) => !boardFilter.has(z.boardId || 'all')),
          ...restoredCanvasZonesRaw!.filter((z) => boardFilter.has(z.boardId || 'all')),
        ]
      : state.canvasZones;

    const incomingUiPrefs =
      restoredWorkspaceSession?.uiPrefs &&
      typeof restoredWorkspaceSession.uiPrefs === 'object' &&
      !Array.isArray(restoredWorkspaceSession.uiPrefs)
        ? restoredWorkspaceSession.uiPrefs
        : undefined;
    const nextUiPrefs: WorkspaceUiPrefs = isSelectiveMerge
      ? { ...state.uiPrefs, ...(incomingUiPrefs || {}) }
      : incomingUiPrefs || state.uiPrefs;

    if (restoreInProgress) return false;
    restoreInProgress = true;
    const { binaries: prevPdfBinaries } = await collectPdfBinariesForNotes(state.notes);
    try {
      // 복원 직전 안전 백업: 복원으로 변경될 수 있는 모든 데이터(메모·보드·위젯·필기·스마트보드·복습카드·캔버스연결·작업세션·PDF원본·v2메타)를 함께 스냅샷으로 보존
      await saveAutoBackupSnapshotNow(
        {
          schemaVersion: NOTE_SCHEMA_VERSION,
          notes: sanitizeNotesForBackup(state.notes),
          boards: state.boards,
          widgets: state.widgets,
          canvasBoardStrokes: state.canvasBoardStrokes,
          calendarStickers: state.calendarDateStickers,
          lunarDisplayMode: state.lunarDisplayMode,
          pdfBinaries: prevPdfBinaries,
          smartBoards: state.smartBoards.filter((sb) => !sb.isBuiltIn),
          flashcards: state.flashcards,
          canvasNoteLinks: state.canvasNoteLinks,
          workspaceSession: state.workspaceSession,
          studyPacks: state.studyPacks,
          ocrGlossary: state.ocrGlossary,
          canvasZones: state.canvasZones,
        },
        true
      );

      // 선택 복원 시에는 복원 대상 메모가 참조하는 PDF 바이너리만 검증·적용
      let targetPdfBinaries = restoredPdfBinaries;
      if (isSelectiveMerge && restoredPdfBinaries) {
        const neededDocIds = new Set<string>();
        for (const n of incomingRestoredNotes) {
          for (const p of n.pdfPages || []) {
            if (p?.sourceDocId) neededDocIds.add(p.sourceDocId);
          }
        }
        targetPdfBinaries = {};
        for (const [docId, entry] of Object.entries(restoredPdfBinaries)) {
          if (neededDocIds.has(docId)) {
            targetPdfBinaries[docId] = entry;
          }
        }
      }

      if (targetPdfBinaries && Object.keys(targetPdfBinaries).length > 0) {
        const binRes = await restorePdfBinariesFromBackup(targetPdfBinaries);
        if (binRes.failedDocIds.length > 0) {
          await restorePdfBinariesFromBackup(prevPdfBinaries).catch(() => {});
          return false;
        }
      }

      await persistRestoredData(restoredNotes, [
        [STORAGE_KEY_BOARDS, JSON.stringify(nextBoards)],
        [STORAGE_KEY_WIDGETS, JSON.stringify(nextWidgets)],
        [STORAGE_KEY_CANVAS_STROKES, JSON.stringify(nextBoardStrokes)],
        [STORAGE_KEY_CALENDAR_STICKERS, JSON.stringify(nextStickers)],
        [STORAGE_KEY_LUNAR, nextLunar],
        [STORAGE_KEY_SMART_BOARDS, JSON.stringify(customSmartBoards)],
        [STORAGE_KEY_FLASHCARDS, JSON.stringify(nextFlashcards)],
        [STORAGE_KEY_CANVAS_LINKS, JSON.stringify(nextCanvasLinks)],
        ...(hasIncomingStudyPacks || (boardFilter && isSelectiveMerge)
          ? ([[STORAGE_KEY_STUDY_PACKS, JSON.stringify(nextStudyPacks)]] as [string, string][])
          : []),
        ...(hasIncomingOcrGlossary
          ? ([[STORAGE_KEY_OCR_GLOSSARY, JSON.stringify(nextOcrGlossary)]] as [string, string][])
          : []),
        ...(hasIncomingCanvasZones || (boardFilter && isSelectiveMerge)
          ? ([[STORAGE_KEY_CANVAS_ZONES, JSON.stringify(nextCanvasZones)]] as [string, string][])
          : []),
        ...(nextWorkspaceSession
          ? ([[STORAGE_KEY_WORKSPACE_SESSION, JSON.stringify(nextWorkspaceSession)]] as [
              string,
              string,
            ][])
          : []),
        [STORAGE_KEY_UI_PREFS, JSON.stringify(nextUiPrefs)],
      ]);
    } catch {
      await restorePdfBinariesFromBackup(prevPdfBinaries).catch(() => {});
      return false;
    } finally {
      restoreInProgress = false;
    }

    set({
      notes: restoredNotes,
      storageLoadError: null,
      boards: nextBoards,
      widgets: nextWidgets,
      canvasBoardStrokes: nextBoardStrokes,
      calendarDateStickers: nextStickers,
      lunarDisplayMode: nextLunar,
      activeBoardId: nextActiveBoardId,
      smartBoards: nextSmartBoards,
      flashcards: nextFlashcards,
      canvasNoteLinks: nextCanvasLinks,
      workspaceSession: nextWorkspaceSession,
      studyPacks: nextStudyPacks,
      ocrGlossary: nextOcrGlossary,
      canvasZones: nextCanvasZones,
      uiPrefs: nextUiPrefs,
    });
    void resyncAllNoteReminders(restoredNotes, parseReminderScheduledDate);
    return true;
  },

  restoreNoteToBoard: (id, targetBoardId) => {
    const state = get();
    const note = state.notes.find((n) => n.id === id);
    if (!note) return { ok: false };
    const origBoard = note.boardId || 'all';
    const boardExists = origBoard === 'all' || state.boards.some((b) => b.id === origBoard);
    if (!targetBoardId && !boardExists) {
      return { ok: false, needsBoardSelection: true };
    }
    const resolvedBoardId = targetBoardId || (boardExists ? origBoard : 'all');
    const updatedNotes = state.notes.map((n) =>
      n.id === id
        ? {
            ...n,
            isDeleted: false,
            deletedAt: undefined,
            boardId: resolvedBoardId,
            updatedAt: Date.now(),
          }
        : n
    );
    set({ notes: updatedNotes });
    persistNotes(updatedNotes, { changedIds: [id] }).catch(console.error);
    triggerAutoBackupForState(get());
    return { ok: true, restoredBoardId: resolvedBoardId };
  },

  restoreSingleNoteFromBackup: async (jsonData, noteId, options) => {
    const validated = validateBackupPayload(jsonData);
    if (!validated.valid || !validated.data) {
      return {
        ok: false,
        error: validated.valid ? '백업 데이터가 비어 있습니다.' : validated.error,
      };
    }
    const rawTarget = validated.data.notes.find((n) => n && n.id === noteId);
    if (!rawTarget) {
      return { ok: false, error: '선택한 문서를 백업에서 찾을 수 없습니다.' };
    }

    const state = get();
    const normalizedArr = normalizePortableAttachmentsOnRestore(
      [migrateNoteToV2(rawTarget)],
      validated.data.pdfBinaries
    );
    const preparedTarget = normalizedArr[0];
    if (!preparedTarget) {
      return { ok: false, error: '문서 복원 데이터를 변환하지 못했습니다.' };
    }

    // 해당 문서가 참조하는 PDF 원본 바이너리만 안전하게 복원
    if (validated.data.pdfBinaries && Array.isArray(preparedTarget.pdfPages)) {
      const neededBinaries: NonNullable<typeof validated.data.pdfBinaries> = {};
      for (const p of preparedTarget.pdfPages) {
        const docId = p?.sourceDocId;
        if (docId && validated.data.pdfBinaries[docId]) {
          neededBinaries[docId] = validated.data.pdfBinaries[docId];
        }
      }
      if (Object.keys(neededBinaries).length > 0) {
        const binRes = await restorePdfBinariesFromBackup(neededBinaries);
        if (binRes.failedDocIds.length > 0) {
          return { ok: false, error: '선택한 문서의 PDF 원본 바이너리 복원에 실패했습니다.' };
        }
      }
    }

    const origBoard = preparedTarget.boardId || 'all';
    const boardExists = origBoard === 'all' || state.boards.some((b) => b.id === origBoard);
    const resolvedBoardId = options?.targetBoardId || (boardExists ? origBoard : 'all');

    const restoredNote: Note = {
      ...preparedTarget,
      isDeleted: false,
      deletedAt: undefined,
      boardId: resolvedBoardId,
      updatedAt: Math.max(Date.now(), preparedTarget.updatedAt || 0),
    };

    const alreadyInState = state.notes.some((n) => n.id === noteId);
    const updatedNotes = alreadyInState
      ? state.notes.map((n) => (n.id === noteId ? restoredNote : n))
      : [restoredNote, ...state.notes];

    let nextFlashcards = state.flashcards;
    let flashcardsChanged = false;
    if (Array.isArray(validated.data.flashcards)) {
      const noteCards = validated.data.flashcards.filter((fc) => fc && fc.noteId === noteId);
      if (noteCards.length > 0) {
        const byId = new Map(state.flashcards.map((fc) => [fc.id, fc]));
        for (const fc of noteCards) byId.set(fc.id, fc);
        nextFlashcards = Array.from(byId.values());
        flashcardsChanged = true;
      }
    }

    set({
      notes: updatedNotes,
      ...(flashcardsChanged ? { flashcards: nextFlashcards } : {}),
    });

    await persistNotes(updatedNotes, { changedIds: [noteId] });
    if (flashcardsChanged) {
      await AsyncStorage.setItem(STORAGE_KEY_FLASHCARDS, JSON.stringify(nextFlashcards)).catch(
        console.error
      );
    }
    triggerAutoBackupForState(get());
    return { ok: true, restoredNoteId: noteId, restoredBoardId: resolvedBoardId };
  },

  createStudyPack: ({ title, description, boardId, items }) => {
    const now = Date.now();
    const packId = `spack_${now}_${Math.random().toString(36).substring(2, 7)}`;
    const normalizedItems: StudyPackItem[] = (items || []).map((it, idx) => ({
      ...it,
      id: `spitem_${now}_${idx}_${Math.random().toString(36).substring(2, 6)}`,
      order: idx,
    }));
    const newPack: StudyPack = {
      id: packId,
      title: title.trim() || '새 시험 범위 묶음',
      description: description?.trim() || undefined,
      boardId,
      items: normalizedItems,
      currentIndex: 0,
      createdAt: now,
      updatedAt: now,
    };
    const nextPacks = [newPack, ...get().studyPacks];
    set({ studyPacks: nextPacks });
    AsyncStorage.setItem(STORAGE_KEY_STUDY_PACKS, JSON.stringify(nextPacks)).catch(console.error);
    return newPack;
  },

  updateStudyPack: (packId, partial) => {
    const nextPacks = get().studyPacks.map((p) =>
      p.id === packId ? { ...p, ...partial, updatedAt: Date.now() } : p
    );
    set({ studyPacks: nextPacks });
    AsyncStorage.setItem(STORAGE_KEY_STUDY_PACKS, JSON.stringify(nextPacks)).catch(console.error);
  },

  deleteStudyPack: (packId) => {
    const nextPacks = get().studyPacks.filter((p) => p.id !== packId);
    set({ studyPacks: nextPacks });
    AsyncStorage.setItem(STORAGE_KEY_STUDY_PACKS, JSON.stringify(nextPacks)).catch(console.error);
  },

  addOcrGlossaryEntry: (entry) => {
    const created: OcrGlossaryEntry = {
      ...entry,
      id: `ocrgl_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    };
    const next = [...get().ocrGlossary, created];
    set({ ocrGlossary: next });
    AsyncStorage.setItem(STORAGE_KEY_OCR_GLOSSARY, JSON.stringify(next)).catch(console.error);
    return created;
  },

  removeOcrGlossaryEntry: (id) => {
    const next = get().ocrGlossary.filter((g) => g.id !== id);
    set({ ocrGlossary: next });
    AsyncStorage.setItem(STORAGE_KEY_OCR_GLOSSARY, JSON.stringify(next)).catch(console.error);
  },

  addCanvasZone: (zone) => {
    const created: CanvasZone = {
      ...zone,
      id: `czone_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      createdAt: Date.now(),
    };
    const next = [...get().canvasZones, created];
    set({ canvasZones: next });
    AsyncStorage.setItem(STORAGE_KEY_CANVAS_ZONES, JSON.stringify(next)).catch(console.error);
    return created;
  },

  removeCanvasZone: (zoneId) => {
    const next = get().canvasZones.filter((z) => z.id !== zoneId);
    set({ canvasZones: next });
    AsyncStorage.setItem(STORAGE_KEY_CANVAS_ZONES, JSON.stringify(next)).catch(console.error);
  },

  updateUiPrefs: (partial) => {
    const next = { ...get().uiPrefs, ...partial };
    set({ uiPrefs: next });
    AsyncStorage.setItem(STORAGE_KEY_UI_PREFS, JSON.stringify(next)).catch(console.error);
  },

  recordRecentSearchQuery: (query) => {
    const trimmed = query.trim();
    if (!trimmed) return;
    const prevList = get().uiPrefs.recentSearchQueries || [];
    const nextList = [trimmed, ...prevList.filter((q) => q !== trimmed)].slice(0, 8);
    get().updateUiPrefs({ recentSearchQueries: nextList });
  },

  removeRecentSearchQuery: (query) => {
    const trimmed = query.trim();
    const prevList = get().uiPrefs.recentSearchQueries || [];
    const nextList = prevList.filter((q) => q !== query && q !== trimmed);
    get().updateUiPrefs({ recentSearchQueries: nextList });
  },

  clearRecentSearchQueries: () => {
    get().updateUiPrefs({ recentSearchQueries: [] });
  },

  updateColorLabel: (color, label) => {
    const trimmed = label.trim();
    const nextLabels = { ...(get().uiPrefs.colorLabels || {}) };
    if (!trimmed) {
      delete nextLabels[color];
    } else {
      nextLabels[color] = trimmed;
    }
    get().updateUiPrefs({ colorLabels: nextLabels });
  },

  recordRecentColor: (color) => {
    const prev = get().uiPrefs.recentColors || [];
    const next = [color, ...prev.filter((c) => c !== color)].slice(0, 8);
    get().updateUiPrefs({ recentColors: next });
  },

  recordRecentNoteType: (type) => {
    get().updateUiPrefs({ recentNoteType: type });
  },

  saveDocumentViewState: (noteId, viewState) => {
    if (!noteId) return;
    const normalizedPage = Math.max(1, Math.round(viewState.page || 1));
    const prevMem = get().uiPrefs.documentViewMemory || {};
    const prevEntry = prevMem[noteId];
    const nextEntry = {
      page: normalizedPage,
      ...(viewState.zoom !== undefined
        ? { zoom: viewState.zoom }
        : prevEntry?.zoom !== undefined
        ? { zoom: prevEntry.zoom }
        : {}),
      ...(viewState.scrollY !== undefined
        ? { scrollY: viewState.scrollY }
        : prevEntry?.scrollY !== undefined
        ? { scrollY: prevEntry.scrollY }
        : {}),
      ...(viewState.layout !== undefined
        ? { layout: viewState.layout }
        : prevEntry?.layout !== undefined
        ? { layout: prevEntry.layout }
        : {}),
    };
    get().updateUiPrefs({
      documentViewMemory: {
        ...prevMem,
        [noteId]: nextEntry,
      },
    });
  },

  recordExternalBackupStatus: (hasAssets) => {
    get().updateUiPrefs({
      lastExternalBackupAt: Date.now(),
      lastExternalBackupHasAssets: Boolean(hasAssets),
    });
  },

  markLocalBackupSaved: (timestamp) => {
    get().updateUiPrefs({
      lastLocalBackupAt:
        typeof timestamp === 'number' && Number.isFinite(timestamp) ? timestamp : Date.now(),
    });
  },

  resetToMockData: async () => {
    const prevState = get();
    // 예시 초기화 직전에도 현재 작업을 안전 복구점으로 먼저 보존 (미열람 PDF 원본 포함)
    if (!prevState.storageLoadError && prevState.notes.length > 0) {
      try {
        const { binaries: prevPdfBinaries } = await collectPdfBinariesForNotes(prevState.notes);
        await saveAutoBackupSnapshotNow(
          {
            schemaVersion: NOTE_SCHEMA_VERSION,
            notes: sanitizeNotesForBackup(prevState.notes),
            boards: prevState.boards,
            widgets: prevState.widgets,
            canvasBoardStrokes: prevState.canvasBoardStrokes,
            calendarStickers: prevState.calendarDateStickers,
            lunarDisplayMode: prevState.lunarDisplayMode,
            pdfBinaries: prevPdfBinaries,
            smartBoards: (prevState.smartBoards || []).filter((sb) => !sb.isBuiltIn),
            flashcards: prevState.flashcards || [],
            canvasNoteLinks: prevState.canvasNoteLinks || [],
            workspaceSession: prevState.workspaceSession || undefined,
            studyPacks: prevState.studyPacks || [],
            ocrGlossary: prevState.ocrGlossary || [],
            canvasZones: prevState.canvasZones || [],
          },
          true
        );
      } catch (err) {
        console.warn('Safety backup before resetToMockData failed:', err);
        return false;
      }
    }
    const validMockIds = new Set(INITIAL_MOCK_NOTES.map((n) => n.id));
    const nextWidgets = prevState.widgets.filter((w) => validMockIds.has(w.noteId));
    const backupEntries: Array<[string, string | null]> = [];
    const writeKeys = [
      STORAGE_KEY_BOARDS,
      STORAGE_KEY_WIDGETS,
      STORAGE_KEY_CANVAS_STROKES,
      STORAGE_KEY_FLASHCARDS,
      STORAGE_KEY_CANVAS_LINKS,
      STORAGE_KEY_SMART_BOARDS,
      STORAGE_KEY_STUDY_PACKS,
      STORAGE_KEY_OCR_GLOSSARY,
      STORAGE_KEY_CANVAS_ZONES,
      STORAGE_KEY_CALENDAR_VIEW,
      STORAGE_KEY_WORKSPACE_SESSION,
    ];
    try {
      for (const k of writeKeys) {
        backupEntries.push([k, await AsyncStorage.getItem(k)]);
      }
      await persistNotes(INITIAL_MOCK_NOTES, { replaceAll: true });
      await AsyncStorage.setItem(STORAGE_KEY_BOARDS, JSON.stringify(DEFAULT_BOARDS));
      await AsyncStorage.setItem(STORAGE_KEY_WIDGETS, JSON.stringify(nextWidgets));
      await AsyncStorage.setItem(STORAGE_KEY_CANVAS_STROKES, JSON.stringify([]));
      await AsyncStorage.setItem(STORAGE_KEY_FLASHCARDS, JSON.stringify([]));
      await AsyncStorage.setItem(STORAGE_KEY_CANVAS_LINKS, JSON.stringify([]));
      await AsyncStorage.setItem(STORAGE_KEY_SMART_BOARDS, JSON.stringify([]));
      await AsyncStorage.setItem(STORAGE_KEY_STUDY_PACKS, JSON.stringify([]));
      await AsyncStorage.setItem(STORAGE_KEY_OCR_GLOSSARY, JSON.stringify([]));
      await AsyncStorage.setItem(STORAGE_KEY_CANVAS_ZONES, JSON.stringify([]));
      await AsyncStorage.removeItem(STORAGE_KEY_CALENDAR_VIEW);
      await AsyncStorage.removeItem(STORAGE_KEY_WORKSPACE_SESSION);
    } catch (err) {
      console.warn('resetToMockData write failed, rolling back:', err);
      try {
        await rawPersistNotes(prevState.notes, { replaceAll: true });
        for (const [k, prevVal] of backupEntries) {
          if (prevVal === null) await AsyncStorage.removeItem(k);
          else await AsyncStorage.setItem(k, prevVal);
        }
      } catch (rbErr) {
        console.warn('resetToMockData rollback failed:', rbErr);
      }
      return false;
    }
    set({
      notes: INITIAL_MOCK_NOTES,
      boards: DEFAULT_BOARDS,
      widgets: nextWidgets,
      isWidgetModalOpen: false,
      widgetTargetNote: null,
      activeBoardId: 'all',
      activeSmartBoardId: null,
      canvasBoardStrokes: [],
      flashcards: [],
      canvasNoteLinks: [],
      smartBoards: BUILT_IN_SMART_BOARDS,
      studyPacks: [],
      ocrGlossary: [],
      canvasZones: [],
      workspaceSession: null,
      lastArchiveUndo: null,
      selectedCalendarDate: localDateString(),
      calendarViewMonth: localDateString().slice(0, 7),
    });
    triggerAutoBackupForState(get());
    return true;
  },

  // 1. 발췌 독립 블록 (ExcerptBlock) 관리 액션
  addExcerptBlockToNote: (noteId, params) => {
    const state = get();
    const target = state.notes.find((n) => n.id === noteId);
    if (!target) return null;
    const newBlock = createExcerptBlock(params);
    const existingBlocks = getNormalizedExcerptBlocks(target);
    const nextBlocks = [...existingBlocks, newBlock];
    const existingLinks =
      target.pdfSourceLinks || (target.pdfSourceLink ? [target.pdfSourceLink] : []);
    const nextLinks = [...existingLinks, newBlock.sourceLink];

    get().updateNote(noteId, {
      excerptBlocks: nextBlocks,
      pdfSourceLink: newBlock.sourceLink,
      pdfSourceLinks: nextLinks,
    });
    return newBlock;
  },

  updateExcerptBlock: (noteId, blockId, partial) => {
    const state = get();
    const target = state.notes.find((n) => n.id === noteId);
    if (!target) return;
    const blocks = getNormalizedExcerptBlocks(target);
    const nextBlocks = blocks.map((blk) =>
      blk.id === blockId
        ? {
            ...blk,
            ...partial,
            sourceLink: partial.sourceLink ? { ...blk.sourceLink, ...partial.sourceLink } : blk.sourceLink,
            updatedAt: Date.now(),
          }
        : blk
    );
    get().updateNote(noteId, {
      excerptBlocks: nextBlocks,
      pdfSourceLinks: nextBlocks.map((b) => b.sourceLink),
      pdfSourceLink: nextBlocks[nextBlocks.length - 1]?.sourceLink || target.pdfSourceLink,
    });
  },

  removeExcerptBlock: (noteId, blockId) => {
    const state = get();
    const target = state.notes.find((n) => n.id === noteId);
    if (!target) return;
    const blocks = getNormalizedExcerptBlocks(target);
    const nextBlocks = blocks.filter((b) => b.id !== blockId);
    const nextLinks = nextBlocks.map((b) => b.sourceLink);
    get().updateNote(noteId, {
      excerptBlocks: nextBlocks,
      pdfSourceLinks: nextLinks,
      pdfSourceLink: nextLinks[nextLinks.length - 1],
    });
  },

  reorderExcerptBlocks: (noteId, fromIndexOrOrderedIds, toIndex) => {
    const state = get();
    const target = state.notes.find((n) => n.id === noteId);
    if (!target) return;
    const blocks = [...getNormalizedExcerptBlocks(target)];
    let reordered: ExcerptBlock[] = blocks;
    if (Array.isArray(fromIndexOrOrderedIds)) {
      const byId = new Map(blocks.map((b) => [b.id, b]));
      const next: ExcerptBlock[] = [];
      for (const id of fromIndexOrOrderedIds) {
        const found = byId.get(id);
        if (found) {
          next.push(found);
          byId.delete(id);
        }
      }
      for (const rem of byId.values()) {
        next.push(rem);
      }
      reordered = next;
    } else {
      const fromIndex = fromIndexOrOrderedIds;
      if (
        typeof toIndex !== 'number' ||
        fromIndex < 0 ||
        fromIndex >= blocks.length ||
        toIndex < 0 ||
        toIndex >= blocks.length ||
        fromIndex === toIndex
      ) {
        return;
      }
      const [moved] = blocks.splice(fromIndex, 1);
      blocks.splice(toIndex, 0, moved);
      reordered = blocks;
    }
    const nextLinks = reordered.map((b) => b.sourceLink);
    get().updateNote(noteId, {
      excerptBlocks: reordered,
      pdfSourceLinks: nextLinks,
      pdfSourceLink: nextLinks[nextLinks.length - 1],
    });
  },

  moveExcerptBlockToPosition: (noteId, blockId, targetPosition1Based) => {
    const state = get();
    const target = state.notes.find((n) => n.id === noteId);
    if (!target) return;
    const blocks = getNormalizedExcerptBlocks(target);
    const fromIndex = blocks.findIndex((b) => b.id === blockId);
    if (fromIndex < 0) return;
    const clampedTargetIndex = Math.max(
      0,
      Math.min(blocks.length - 1, Math.round(targetPosition1Based) - 1)
    );
    if (fromIndex === clampedTargetIndex) return;
    get().reorderExcerptBlocks(noteId, fromIndex, clampedTargetIndex);
  },

  relinkExcerptToPdf: (noteId, excerptBlockId, targetPdfNoteId, targetPageNumber) => {
    const state = get();
    const targetNote = state.notes.find((n) => n.id === noteId && !n.isDeleted);
    const pdfNote = state.notes.find((n) => n.id === targetPdfNoteId && !n.isDeleted);
    if (!targetNote || !pdfNote) return false;

    const blocks = getNormalizedExcerptBlocks(targetNote);
    const targetBlock = blocks.find((b) => b.id === excerptBlockId);
    if (!targetBlock) return false;

    const pages = Array.isArray(pdfNote.pdfPages) ? pdfNote.pdfPages : [];
    const safePageNum = Math.max(
      1,
      Math.min(
        pages.length > 0 ? pages.length : 9999,
        targetPageNumber || targetBlock.sourceLink.fallbackPageNumber || 1
      )
    );
    const matchedPage =
      pages.find((p) => p.pageNumber === safePageNum) || pages[safePageNum - 1] || null;

    const nextSourceLink: PdfSourceLink = {
      ...targetBlock.sourceLink,
      sourceNoteId: pdfNote.id,
      sourceDocUid: pdfNote.pdfDocUid || `pdfdoc_${pdfNote.id}`,
      sourceDocName: pdfNote.pdfName || pdfNote.title || targetBlock.sourceLink.sourceDocName,
      sourcePageId: matchedPage?.id || '',
      fallbackPageNumber: safePageNum,
    };

    get().updateExcerptBlock(noteId, excerptBlockId, {
      sourceLink: nextSourceLink,
    });
    return true;
  },

  detachBrokenSourceLink: (noteId, excerptBlockId) => {
    const state = get();
    const targetNote = state.notes.find((n) => n.id === noteId && !n.isDeleted);
    if (!targetNote) return false;
    const blocks = getNormalizedExcerptBlocks(targetNote);
    const targetBlock = blocks.find((b) => b.id === excerptBlockId);
    if (!targetBlock) return false;

    // 저장된 발췌 본문과 내 해석/질문은 메모 본문에 보존하면서 끊어진 원문 링크 블록만 제거
    const preservedSegments = [
      targetBlock.excerptText ? `> ${targetBlock.excerptText}` : '',
      targetBlock.interpretation ? `💡 ${targetBlock.interpretation}` : '',
      targetBlock.question ? `❓ ${targetBlock.question}` : '',
    ].filter(Boolean);
    const nextBlocks = blocks.filter((b) => b.id !== excerptBlockId);
    const nextLinks = nextBlocks.map((b) => b.sourceLink);
    const appendedContent =
      preservedSegments.length > 0 &&
      !(targetNote.content || '').includes(targetBlock.excerptText || '__NONE__')
        ? `${targetNote.content || ''}\n\n${preservedSegments.join('\n')}`.trim()
        : targetNote.content;

    get().updateNote(noteId, {
      content: appendedContent,
      excerptBlocks: nextBlocks,
      pdfSourceLinks: nextLinks,
      pdfSourceLink: nextLinks[nextLinks.length - 1],
    });
    return true;
  },

  exportCitationSummaryDigest: (options) => {
    const state = get();
    const targetNotes =
      options?.noteIds && options.noteIds.length > 0
        ? state.notes.filter((n) => options.noteIds!.includes(n.id))
        : undefined;
    return buildCitationSummaryMarkdown(state.notes, targetNotes, options);
  },

  // 2. 저장된 검색 조건 & 스마트 보드 (Smart Boards)
  setActiveSmartBoardId: (smartBoardId) => {
    set({ activeSmartBoardId: smartBoardId });
  },

  saveSmartBoard: (name, query, description, icon = 'Sparkles') => {
    const state = get();
    const cleanName = (name || '사용자 스마트 보드').trim();
    const newBoard: SmartBoardDefinition = {
      id: `smart_custom_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name: cleanName,
      icon,
      description:
        description?.trim() ||
        [
          query.searchQuery ? `검색: "${query.searchQuery}"` : '',
          query.tags?.length ? `태그: #${query.tags.join(' #')}` : '',
          query.hasUncompletedChecklist ? '미완료 할 일' : '',
          query.onlyWithExcerpts ? '발췌 포함' : '',
        ]
          .filter(Boolean)
          .join(' · ') ||
        '저장된 맞춤 검색 조건',
      isBuiltIn: false,
      query: { ...query },
      createdAt: Date.now(),
    };
    const nextSmartBoards = [...state.smartBoards, newBoard];
    const customOnly = nextSmartBoards.filter((sb) => !sb.isBuiltIn);
    set({ smartBoards: nextSmartBoards, activeSmartBoardId: newBoard.id });
    AsyncStorage.setItem(STORAGE_KEY_SMART_BOARDS, JSON.stringify(customOnly)).catch(console.error);
    return newBoard;
  },

  updateSmartBoard: (smartBoardId, name, query, description) => {
    const state = get();
    const existing = state.smartBoards.find((sb) => sb.id === smartBoardId);
    if (!existing || existing.isBuiltIn) return null;
    const cleanName = (name || existing.name || '사용자 스마트 보드').trim();
    const updatedBoard: SmartBoardDefinition = {
      ...existing,
      name: cleanName,
      description:
        description?.trim() ||
        [
          query.searchQuery ? `검색: "${query.searchQuery}"` : '',
          query.color ? `색상: ${query.color}` : '',
          query.tags?.length ? `태그: #${query.tags.join(' #')}` : '',
          query.onlyPinned ? '고정 메모' : '',
          query.onlyHasImages ? '사진 포함' : '',
          query.onlyChecklist ? '체크리스트' : '',
          query.hasUncompletedChecklist ? '미완료 할 일' : '',
          query.onlyWithExcerpts ? '발췌 포함' : '',
        ]
          .filter(Boolean)
          .join(' · ') ||
        '저장된 맞춤 검색 조건',
      query: { ...query },
    };
    const nextSmartBoards = state.smartBoards.map((sb) =>
      sb.id === smartBoardId ? updatedBoard : sb
    );
    const customOnly = nextSmartBoards.filter((sb) => !sb.isBuiltIn);
    set({ smartBoards: nextSmartBoards });
    AsyncStorage.setItem(STORAGE_KEY_SMART_BOARDS, JSON.stringify(customOnly)).catch(console.error);
    return updatedBoard;
  },

  deleteSmartBoard: (smartBoardId) => {
    const state = get();
    const target = state.smartBoards.find((sb) => sb.id === smartBoardId);
    if (!target || target.isBuiltIn) return;
    const nextSmartBoards = state.smartBoards.filter((sb) => sb.id !== smartBoardId);
    const customOnly = nextSmartBoards.filter((sb) => !sb.isBuiltIn);
    set({
      smartBoards: nextSmartBoards,
      activeSmartBoardId:
        state.activeSmartBoardId === smartBoardId ? null : state.activeSmartBoardId,
    });
    AsyncStorage.setItem(STORAGE_KEY_SMART_BOARDS, JSON.stringify(customOnly)).catch(console.error);
  },

  // 3. 빠른 수집함 & 웹 클립 (Quick Inbox)
  captureToQuickInbox: (input) => {
    const state = get();
    const now = Date.now();
    const normalizedUrl = normalizeClipUrl(input.url);
    const existingUrlMatches = normalizedUrl
      ? findExistingNotesByClipUrl(state.notes, normalizedUrl)
      : [];

    if (
      existingUrlMatches.length > 0 &&
      input.duplicateUrlAction === 'append_existing'
    ) {
      const target = existingUrlMatches[0];
      const quoteBlock = input.selectedQuote
        ? `\n\n> ${input.selectedQuote}`
        : input.content
        ? `\n\n${input.content}`
        : '';
      const updatedContent = `${target.content || ''}${quoteBlock}`.trim();
      const updatedImages = [
        ...(target.images || []),
        ...(Array.isArray(input.images) ? input.images : []),
      ];
      get().updateNote(target.id, {
        content: updatedContent,
        images: updatedImages,
        webClip: {
          url: normalizedUrl,
          pageTitle: input.pageTitle || target.webClip?.pageTitle || target.title,
          clippedAt: now,
          selectedQuote: input.selectedQuote || target.webClip?.selectedQuote,
        },
      });
      return { noteId: target.id, appendedToExisting: true };
    }

    const hasExplicitClassification =
      Boolean(input.boardId && input.boardId !== 'all' && input.boardId !== 'inbox') &&
      Boolean(input.tags && input.tags.length > 0);
    const resolvedTitle =
      (input.title || input.pageTitle || '').trim() ||
      (normalizedUrl ? `🌐 웹 수집: ${normalizedUrl}` : '📥 빠른 수집 메모');
    const bodyLines = [
      input.selectedQuote ? `> ${input.selectedQuote}` : '',
      input.content || '',
      normalizedUrl ? `🔗 출처 URL: ${normalizedUrl}` : '',
    ].filter(Boolean);

    const createdId = get().addNote({
      title: resolvedTitle,
      content: bodyLines.join('\n\n') || resolvedTitle,
      color: 'yellow',
      decoStyle: 'minimal',
      images: Array.isArray(input.images) ? input.images : [],
      checklist: [],
      tags: Array.isArray(input.tags) ? input.tags : [],
      isPinned: false,
      isLocked: false,
      boardId: input.boardId || 'ideas',
      noteType: 'text',
      isInbox: !hasExplicitClassification,
      webClip: normalizedUrl
        ? {
            url: normalizedUrl,
            pageTitle: input.pageTitle || resolvedTitle,
            clippedAt: now,
            selectedQuote: input.selectedQuote,
          }
        : undefined,
    });
    return { noteId: createdId, appendedToExisting: false };
  },

  batchOrganizeInboxNotes: (noteIds, updates) => {
    const idSet = new Set(noteIds);
    const state = get();
    const now = Date.now();
    const updatedNotes = state.notes.map((n) => {
      if (!idSet.has(n.id)) return n;
      const mergedTags = Array.from(
        new Set([...(n.tags || []), ...(updates.addTags || [])])
      );
      const nextBoard = updates.boardId || n.boardId;
      return {
        ...n,
        boardId: nextBoard,
        tags: mergedTags,
        isInbox: false,
        updatedAt: now,
      };
    });
    set({ notes: updatedNotes });
    persistNotes(updatedNotes, { changedIds: idSet }).catch(console.error);
    triggerAutoBackupForState(get());
  },

  // 4. 캔버스 메모 간 의미 관계 연결선
  startCanvasLinkSelection: (fromNoteId) => {
    set({ pendingCanvasLinkFromId: fromNoteId });
  },

  completeCanvasLinkSelection: (toNoteId, relationType = 'custom', label) => {
    const state = get();
    const fromId = state.pendingCanvasLinkFromId;
    set({ pendingCanvasLinkFromId: null });
    if (!fromId || !toNoteId || fromId === toNoteId) {
      return null;
    }
    const fromNote = state.notes.find((n) => n.id === fromId);
    const toNote = state.notes.find((n) => n.id === toNoteId);
    if (!fromNote || !toNote) return null;
    const resolvedBoardId =
      state.activeBoardId && state.activeBoardId !== 'all'
        ? state.activeBoardId
        : fromNote.boardId || toNote.boardId || 'all';
    return get().addCanvasNoteLink({
      fromNoteId: fromId,
      toNoteId,
      relationType,
      label,
      boardId: resolvedBoardId,
    });
  },

  addCanvasNoteLink: (params) => {
    const state = get();
    const defaultLabels: Record<CanvasRelationType, string> = {
      evidence: '근거',
      counter: '반론',
      example: '예시',
      cause: '원인',
      question: '질문',
      followup: '후속 작업',
      custom: '연결',
    };
    const relType = params.relationType || 'custom';
    const newLink: CanvasNoteLink = {
      id: `cnvlnk_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      fromNoteId: params.fromNoteId,
      toNoteId: params.toNoteId,
      fromExcerptBlockId: params.fromExcerptBlockId,
      toExcerptBlockId: params.toExcerptBlockId,
      relationType: relType,
      label: (params.label || defaultLabels[relType]).trim(),
      boardId: params.boardId || state.activeBoardId || 'all',
      createdAt: Date.now(),
    };
    const nextLinks = [...state.canvasNoteLinks, newLink];
    set({ canvasNoteLinks: nextLinks });
    AsyncStorage.setItem(STORAGE_KEY_CANVAS_LINKS, JSON.stringify(nextLinks)).catch(console.error);
    triggerAutoBackupForState(get());
    return newLink;
  },

  updateCanvasNoteLink: (linkId, partial) => {
    const state = get();
    const nextLinks = state.canvasNoteLinks.map((lnk) =>
      lnk.id === linkId ? { ...lnk, ...partial } : lnk
    );
    set({ canvasNoteLinks: nextLinks });
    AsyncStorage.setItem(STORAGE_KEY_CANVAS_LINKS, JSON.stringify(nextLinks)).catch(console.error);
    triggerAutoBackupForState(get());
  },

  removeCanvasNoteLink: (linkId) => {
    const state = get();
    const nextLinks = state.canvasNoteLinks.filter((lnk) => lnk.id !== linkId);
    set({ canvasNoteLinks: nextLinks });
    AsyncStorage.setItem(STORAGE_KEY_CANVAS_LINKS, JSON.stringify(nextLinks)).catch(console.error);
    triggerAutoBackupForState(get());
  },

  // 5. 발췌 복습 질문 카드 (Review Flashcards)
  createFlashcard: (params) => {
    const state = get();
    const note = state.notes.find((n) => n.id === params.noteId);
    if (!note) return null;
    const blocks = getNormalizedExcerptBlocks(note);
    const blk = params.excerptBlockId
      ? blocks.find((b) => b.id === params.excerptBlockId)
      : blocks[0];
    const card = createFlashcardFromExcerpt({
      allNotes: state.notes,
      note,
      excerptBlock: blk,
      type: params.type,
      frontPrompt: params.frontPrompt,
      backAnswer: params.backAnswer,
      clozeTarget: params.clozeTarget,
      occlusionRect: params.occlusionRect,
      audioId: params.audioId,
      audioTimestamp: params.audioTimestamp,
    });
    const nextCards = [card, ...state.flashcards];
    set({ flashcards: nextCards });
    AsyncStorage.setItem(STORAGE_KEY_FLASHCARDS, JSON.stringify(nextCards)).catch(console.error);

    if (blk) {
      get().updateExcerptBlock(note.id, blk.id, {
        linkedFlashcardIds: Array.from(new Set([...(blk.linkedFlashcardIds || []), card.id])),
      });
    }
    return card;
  },

  reviewFlashcard: (cardId, rating) => {
    const state = get();
    const target = state.flashcards.find((c) => c.id === cardId);
    if (!target) return null;
    const now = Date.now();
    const updated = evaluateFlashcardReview(target, rating, now);
    const nextCards = state.flashcards.map((c) => (c.id === cardId ? updated : c));
    set({ flashcards: nextCards });
    AsyncStorage.setItem(STORAGE_KEY_FLASHCARDS, JSON.stringify(nextCards)).catch(console.error);

    if (rating === 'remembered' && target.noteId && target.excerptBlockId) {
      get().updateExcerptBlock(target.noteId, target.excerptBlockId, {
        reviewedAt: now,
      });
    }
    return updated;
  },

  updateFlashcard: (cardId, partial) => {
    const state = get();
    const target = state.flashcards.find((c) => c.id === cardId);
    if (!target) return null;
    const now = Date.now();
    const updated: ReviewFlashcard = {
      ...target,
      ...(partial.frontPrompt !== undefined ? { frontPrompt: partial.frontPrompt.trim() || target.frontPrompt } : {}),
      ...(partial.backAnswer !== undefined ? { backAnswer: partial.backAnswer.trim() || target.backAnswer } : {}),
      ...(partial.type !== undefined ? { type: partial.type } : {}),
      ...(partial.clozeTarget !== undefined ? { clozeTarget: partial.clozeTarget } : {}),
      updatedAt: now,
    };
    const nextCards = state.flashcards.map((c) => (c.id === cardId ? updated : c));
    set({ flashcards: nextCards });
    AsyncStorage.setItem(STORAGE_KEY_FLASHCARDS, JSON.stringify(nextCards)).catch(console.error);
    return updated;
  },

  undoFlashcardReview: (cardId, previousCard, previousBlockReviewedAt) => {
    const state = get();
    const exists = state.flashcards.some((c) => c.id === cardId);
    const restored: ReviewFlashcard = { ...previousCard, id: cardId };
    const nextCards = exists
      ? state.flashcards.map((c) => (c.id === cardId ? restored : c))
      : [restored, ...state.flashcards];
    set({ flashcards: nextCards });
    AsyncStorage.setItem(STORAGE_KEY_FLASHCARDS, JSON.stringify(nextCards)).catch(console.error);

    if (previousCard.noteId && previousCard.excerptBlockId) {
      get().updateExcerptBlock(previousCard.noteId, previousCard.excerptBlockId, {
        reviewedAt: previousBlockReviewedAt,
      });
    }
    return restored;
  },

  deleteFlashcard: (cardId) => {
    const state = get();
    const target = state.flashcards.find((c) => c.id === cardId);
    const nextCards = state.flashcards.filter((c) => c.id !== cardId);
    set({ flashcards: nextCards });
    AsyncStorage.setItem(STORAGE_KEY_FLASHCARDS, JSON.stringify(nextCards)).catch(console.error);

    if (target?.noteId && target.excerptBlockId) {
      const note = state.notes.find((n) => n.id === target.noteId);
      const blk = note?.excerptBlocks?.find((b) => b.id === target.excerptBlockId);
      if (note && blk && Array.isArray(blk.linkedFlashcardIds)) {
        get().updateExcerptBlock(note.id, blk.id, {
          linkedFlashcardIds: blk.linkedFlashcardIds.filter((id) => id !== cardId),
        });
      }
    }
  },

  // 6. 체크리스트 항목별 예정일·마감일·중요도 업데이트
  updateChecklistItemSchedule: (noteId, itemId, partial) => {
    const state = get();
    const target = state.notes.find((n) => n.id === noteId);
    if (!target || !Array.isArray(target.checklist)) return;
    const nextChecklist = target.checklist.map((item) =>
      item.id === itemId ? { ...item, ...partial } : item
    );
    get().updateNote(noteId, { checklist: nextChecklist });
  },

  // 7. 메모별 변경 기록 (Version History) & 작업 공간 복원 (Workspace Session)
  saveNoteVersionSnapshot: (noteId, reason = 'manual') => {
    const state = get();
    const target = state.notes.find((n) => n.id === noteId);
    if (!target) return null;
    const nextHistory = appendVersionSnapshotToNote(target, reason);
    get().updateNote(noteId, { versionHistory: nextHistory });
    return nextHistory[0] || null;
  },

  restoreNoteVersion: (noteId, versionId, mode = 'as_copy') => {
    const state = get();
    const target = state.notes.find((n) => n.id === noteId);
    if (!target || !Array.isArray(target.versionHistory)) return null;
    const version = target.versionHistory.find((v) => v.id === versionId);
    if (!version) return null;

    if (mode === 'in_place') {
      const safetyHistory = appendVersionSnapshotToNote(target, 'manual');
      get().updateNote(noteId, {
        title: version.title,
        content: version.content,
        tags: [...version.tags],
        ...(version.checklist ? { checklist: version.checklist.map((c) => ({ ...c })) } : {}),
        ...(version.excerptBlocks
          ? {
              excerptBlocks: version.excerptBlocks.map((b) => ({
                ...b,
                sourceLink: { ...b.sourceLink },
              })),
            }
          : {}),
        versionHistory: safetyHistory,
      });
      return noteId;
    }

    // 새 사본으로 복구 (기존 메모와 다른 메모들에 전혀 영향을 주지 않고 비교 가능)
    const now = Date.now();
    const rand = () => Math.random().toString(36).substring(2, 7);
    const clonedPages = target.pdfPages
      ? target.pdfPages.map((p, idx) => ({
          ...p,
          id: `pdfp_ver_${now}_${idx + 1}_${rand()}`,
          pageNumber: p.pageNumber || idx + 1,
          textItems: p.textItems ? p.textItems.map((sp) => ({ ...sp })) : undefined,
        }))
      : undefined;
    const rawExcerpts = version.excerptBlocks
      ? version.excerptBlocks
      : target.excerptBlocks;
    const clonedExcerpts = rawExcerpts
      ? rawExcerpts.map((b, bIdx) => ({
          ...b,
          id: `eb_ver_${now}_${bIdx}_${rand()}`,
          sourceLink: { ...b.sourceLink },
          linkedFlashcardIds: undefined,
        }))
      : undefined;

    const copyId = get().addNote({
      ...target,
      title: `${version.title || target.title} (복구본)`,
      content: version.content,
      tags: Array.from(new Set([...version.tags, '버전복구'])),
      checklist: version.checklist
        ? version.checklist.map((c) => ({ ...c }))
        : (target.checklist || []).map((c) => ({ ...c })),
      excerptBlocks: clonedExcerpts,
      pdfDocUid: undefined,
      pdfPages: clonedPages,
      versionHistory: undefined,
      isDeleted: false,
      deletedAt: undefined,
      isArchived: false,
      reminder: undefined,
      isPinned: false,
    });
    return copyId;
  },

  saveWorkspaceSession: (partial) => {
    const state = get();
    const nextSession: WorkspaceSessionState = {
      ...(state.workspaceSession || {}),
      activeNoteId:
        partial?.activeNoteId !== undefined
          ? partial.activeNoteId
          : state.selectedNoteForDedicatedEditor?.id || null,
      activeEditorType:
        partial?.activeEditorType !== undefined
          ? partial.activeEditorType
          : state.activeEditorType,
      activeBoardId: partial?.activeBoardId ?? state.activeBoardId,
      activeSmartBoardId:
        partial?.activeSmartBoardId !== undefined
          ? partial.activeSmartBoardId
          : state.activeSmartBoardId,
      searchQuery: partial?.searchQuery ?? state.filters.searchQuery,
      ...partial,
      updatedAt: Date.now(),
    };
    const targetId = nextSession.activeNoteId;
    const syncedPage =
      typeof partial?.pdfPage === 'number' && partial.pdfPage >= 1
        ? Math.max(1, Math.round(partial.pdfPage))
        : undefined;
    const targetNote =
      targetId && syncedPage ? state.notes.find((n) => n.id === targetId) : undefined;
    const shouldSyncNotePage =
      Boolean(targetNote) && targetNote!.lastReadPage !== syncedPage;

    if (shouldSyncNotePage && targetId && syncedPage) {
      const updatedNotes = state.notes.map((n) =>
        n.id === targetId ? { ...n, lastReadPage: syncedPage } : n
      );
      set((prev) => ({
        workspaceSession: nextSession,
        notes: updatedNotes,
        selectedNoteForDedicatedEditor:
          prev.selectedNoteForDedicatedEditor && prev.selectedNoteForDedicatedEditor.id === targetId
            ? { ...prev.selectedNoteForDedicatedEditor, lastReadPage: syncedPage }
            : prev.selectedNoteForDedicatedEditor,
      }));
      persistNotes(updatedNotes, { changedIds: [targetId] }).catch(console.error);
    } else {
      set({ workspaceSession: nextSession });
    }
    AsyncStorage.setItem(STORAGE_KEY_WORKSPACE_SESSION, JSON.stringify(nextSession)).catch(
      console.error
    );
  },

  restoreWorkspaceSession: () => {
    const state = get();
    const ws = state.workspaceSession;
    if (!ws) {
      return { restored: false, status: 'empty', message: '저장된 이전 작업 공간이 없습니다.' };
    }

    // 1. 복원 대상 문서와 저장된 보드/스마트보드 유효성을 먼저 검증 (실패 시 현재 보드·검색 상태 보존)
    let targetNote: Note | undefined;
    if (ws.activeNoteId) {
      targetNote = state.notes.find((n) => n.id === ws.activeNoteId);
      if (!targetNote || targetNote.isDeleted) {
        return {
          restored: false,
          status: 'deleted',
          message: '이전에 작업하던 문서가 휴지통에 있거나 삭제되었습니다.',
        };
      }
    }

    const validBoardId =
      ws.activeBoardId && state.boards.some((b) => b.id === ws.activeBoardId)
        ? ws.activeBoardId
        : undefined;
    const validSmartBoardId =
      ws.activeSmartBoardId === null
        ? null
        : ws.activeSmartBoardId &&
            state.smartBoards.some((sb) => sb.id === ws.activeSmartBoardId)
          ? ws.activeSmartBoardId
          : undefined;

    const applySavedViewFilters = () => {
      const nextPatch: Partial<NoteState> = {};
      if (validBoardId) {
        nextPatch.activeBoardId = validBoardId;
      }
      if (validSmartBoardId !== undefined) {
        nextPatch.activeSmartBoardId = validSmartBoardId;
      }
      const savedBoardSort = validBoardId
        ? get().uiPrefs.sortByByBoard?.[validBoardId]
        : undefined;
      if (typeof ws.searchQuery === 'string' || savedBoardSort) {
        nextPatch.filters = {
          ...get().filters,
          ...(typeof ws.searchQuery === 'string' ? { searchQuery: ws.searchQuery } : {}),
          ...(savedBoardSort ? { sortBy: savedBoardSort } : {}),
        };
      }
      if (Object.keys(nextPatch).length > 0) {
        set(nextPatch);
      }
    };

    if (!targetNote) {
      applySavedViewFilters();
      return { restored: true, status: 'ok' };
    }

    const isPdfTarget =
      ws.activeEditorType === 'pdf' ||
      targetNote.noteType === 'pdf' ||
      Boolean(targetNote.pdfPages?.length) ||
      Boolean(targetNote.pdfName);
    const resolvedResumePage =
      targetNote.lastReadPage &&
      targetNote.lastReadPage > 1 &&
      (!ws.pdfPage || ws.pdfPage === 1)
        ? targetNote.lastReadPage
        : ws.pdfPage || targetNote.lastReadPage || 1;

    const lockState = getEffectiveLockState(state.notes, targetNote);
    if (lockState.isProtected && lockState.lockTarget) {
      applySavedViewFilters();
      get().openLockModal(lockState.lockTarget, () => {
        if (isPdfTarget) {
          get().openPdfNoteAtPage(targetNote!, resolvedResumePage, undefined, true);
        } else {
          get().openEditNoteEditor(targetNote!, true);
        }
      });
      return {
        restored: false,
        status: 'locked',
        message: '이전에 작업하던 문서가 잠겨 있어 PIN 확인 후 이어서 엽니다.',
      };
    }

    applySavedViewFilters();
    if (isPdfTarget) {
      get().openPdfNoteAtPage(targetNote, resolvedResumePage);
    } else {
      get().openEditNoteEditor(targetNote);
    }
    return { restored: true, status: 'ok' };
  },

  // DrawNote 화이트보드 캔버스 필기 및 연결선 (보드별 필기 분리 지원)
  addCanvasBoardStroke: (stroke: FreeHandStroke) => {
    const state = get();
    const tagged = tagStrokeForBoard(stroke, state.activeBoardId);
    const next = [...state.canvasBoardStrokes, tagged];
    set({ canvasBoardStrokes: next });
    AsyncStorage.setItem(STORAGE_KEY_CANVAS_STROKES, JSON.stringify(next)).catch(console.error);
    triggerAutoBackupForState(get());
  },

  setBoardCanvasStrokes: (boardId: string, strokes: FreeHandStroke[]) => {
    const state = get();
    const targetBoard = boardId || 'all';
    const otherBoardStrokes = state.canvasBoardStrokes.filter(
      (s) => getStrokeBoardKey(s) !== targetBoard
    );
    const taggedCurrent = strokes.map((s) => tagStrokeForBoard(s, targetBoard));
    const next = [...otherBoardStrokes, ...taggedCurrent];
    set({ canvasBoardStrokes: next });
    AsyncStorage.setItem(STORAGE_KEY_CANVAS_STROKES, JSON.stringify(next)).catch(console.error);
    triggerAutoBackupForState(get());
  },

  setCanvasBoardStrokes: (strokes: FreeHandStroke[]) => {
    const state = get();
    const hasExplicitMultiBoard = strokes.some(
      (s) => Boolean(s.boardId) && s.boardId !== state.activeBoardId
    );
    if (!hasExplicitMultiBoard) {
      get().setBoardCanvasStrokes(state.activeBoardId, strokes);
      return;
    }
    set({ canvasBoardStrokes: strokes });
    AsyncStorage.setItem(STORAGE_KEY_CANVAS_STROKES, JSON.stringify(strokes)).catch(console.error);
    triggerAutoBackupForState(get());
  },

  clearCanvasBoardStrokes: (boardId?: string) => {
    const state = get();
    const targetBoard = boardId || state.activeBoardId || 'all';
    const remaining = state.canvasBoardStrokes.filter(
      (s) => getStrokeBoardKey(s) !== targetBoard
    );
    set({ canvasBoardStrokes: remaining });
    AsyncStorage.setItem(STORAGE_KEY_CANVAS_STROKES, JSON.stringify(remaining)).catch(console.error);
    triggerAutoBackupForState(get());
  },

  applyPenFavoriteSlotAction: (slotId: string) => {
    const next = applyPenFavoriteSlot(get().penPrefs, slotId);
    set({ penPrefs: next });
    void persistPenPreferences(next);
  },

  selectPenWorkingToolAction: (tool: SharedPenToolKind) => {
    const next = selectWorkingPenTool(get().penPrefs, tool);
    set({ penPrefs: next });
    void persistPenPreferences(next);
  },

  setPenWorkingColorAction: (color: string) => {
    const next = setWorkingPenColor(get().penPrefs, color);
    set({ penPrefs: next });
    void persistPenPreferences(next);
  },

  setPenWorkingWidthAction: (width: number) => {
    const next = setWorkingPenWidth(get().penPrefs, width);
    set({ penPrefs: next });
    void persistPenPreferences(next);
  },

  savePenWorkingToSlotAction: (slotId: string) => {
    const next = saveWorkingPenToFavoriteSlot(get().penPrefs, slotId);
    set({ penPrefs: next });
    void persistPenPreferences(next);
  },

  togglePenEraserAction: (forceActive?: boolean) => {
    const next = togglePenEraser(get().penPrefs, forceActive);
    set({ penPrefs: next });
    void persistPenPreferences(next);
  },

  updatePenEraserPrefsAction: (partial) => {
    const prev = get().penPrefs;
    const next: SharedPenPreferences = {
      ...prev,
      ...(partial.eraserMode ? { eraserMode: partial.eraserMode } : {}),
      ...(typeof partial.eraserRadius === 'number' && Number.isFinite(partial.eraserRadius)
        ? { eraserRadius: Math.max(8, Math.min(64, Math.round(partial.eraserRadius))) }
        : {}),
      ...(typeof partial.eraserAutoDeselect === 'boolean'
        ? { eraserAutoDeselect: partial.eraserAutoDeselect }
        : {}),
      ...(typeof partial.eraseHighlighterOnly === 'boolean'
        ? { eraseHighlighterOnly: partial.eraseHighlighterOnly }
        : {}),
    };
    set({ penPrefs: next });
    void persistPenPreferences(next);
  },

  setPenRadialHandednessAction: (handedness: 'left' | 'right') => {
    const prev = get().penPrefs;
    if (prev.radialHandedness === handedness) return;
    const next: SharedPenPreferences = {
      ...prev,
      radialHandedness: handedness,
    };
    set({ penPrefs: next });
    void persistPenPreferences(next);
  },
}));

// 다른 웹 탭의 저장 내역과 병합된 경우 현재 스토어의 메모 목록도 즉시 동기화
setOnNotesMergedListener((mergedNotes) => {
  useNoteStore.setState((prev) => ({
    notes: mergedNotes,
    selectedNoteForDedicatedEditor: prev.selectedNoteForDedicatedEditor
      ? mergedNotes.find((n) => n.id === prev.selectedNoteForDedicatedEditor!.id) ||
        prev.selectedNoteForDedicatedEditor
      : null,
  }));
});
