import { NoteManagementActions } from './NoteManagementActions';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  FlatList,
  TextInput,
  useWindowDimensions,
  TouchableOpacity,
  Platform,
} from 'react-native';
import { StickyCard } from './StickyCard';
import { BatchNoteUndoSnapshot, useNoteStore } from '../store/useNoteStore';
import {
  Pin,
  Sparkles,
  CheckSquare,
  Image as ImageIcon,
  X,
  ArrowUpDown,
  FileText,
  BookOpen,
  Mic,
  Pencil,
  Palette,
  RotateCcw,
  Compass,
  Inbox,
} from 'lucide-react-native';
import { Ionicons } from '@expo/vector-icons';
import { Note, NoteColorId, ReviewFlashcard, SortOption } from '../types/note';
import { NOTE_COLORS, COLOR_KEYS } from '../constants/colors';
import { UI_MESSAGES } from '../constants/uiMessages';
import {
  getEffectiveLockState,
  getPrimaryPdfSourceLink,
  parseCardLockAndSourceSnapshot,
  serializeCardLockAndSource,
} from '../utils/pdfSourceLink';
import {
  findNoteSearchMatchDetails,
  getNoteDisplayTitle,
  isOnboardingSampleNote,
  noteMatchesSearchQuery,
  noteMatchesSmartBoardQuery,
  NoteSearchMatchDetail,
} from '../utils/unifiedSearch';
import {
  collectActionableChecklistTasks,
  formatFlashcardNextReviewSchedule,
  getDueFlashcardsForToday,
  resolveFlashcardSourceInfo,
} from '../utils/knowledgeWorkflow';

const savedGridScrollOffsets: Record<string, number> = {};
const savedGridAnchorNoteIds: Record<string, string> = {};

const SORT_LABELS: Record<SortOption, string> = {
  updated: '최신순',
  created: '생성일순',
  title: '가나다순',
  color: '색상순',
  reminder: '알람순',
};

/**
 * ColorNote 스타일 컴팩트 리스트 아이템
 */
const NoteListItem: React.FC<{
  note: Note;
  compact?: boolean;
  selectionMode?: boolean;
  isSelected?: boolean;
  onToggleSelect?: (id: string) => void;
  searchDetail?: NoteSearchMatchDetail | null;
  onAnchorNote?: (id: string) => void;
}> = React.memo(({
  note,
  compact = false,
  selectionMode = false,
  isSelected = false,
  onToggleSelect,
  searchDetail,
  onAnchorNote,
}) => {
  const { openEditNoteEditor } = useNoteStore.getState();
  const cardMetaRaw = useNoteStore((s) => serializeCardLockAndSource(s.notes, note));
  const isRecentlyMoved = useNoteStore((s) => s.recentlyMovedNoteId === note.id);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const colorCfg = NOTE_COLORS[note.color] || NOTE_COLORS.yellow;
  const formattedDate = new Date(note.updatedAt).toLocaleDateString('ko-KR', {
    month: 'short',
    day: 'numeric',
  });

  const lockState = React.useMemo(
    () => parseCardLockAndSourceSnapshot(cardMetaRaw, note.id),
    [cardMetaRaw, note.id]
  );
  const isProtected = lockState.isProtected;
  const isPdfNote =
    note.noteType === 'pdf' ||
    Boolean(note.pdfPages && note.pdfPages.length > 0) ||
    Boolean(note.pdfName) ||
    Boolean(note.pdfUri);
  const isExcerpt = Boolean(getPrimaryPdfSourceLink(note));
  const isSample = isOnboardingSampleNote(note);

  const handlePress = () => {
    onAnchorNote?.(note.id);
    if (selectionMode && onToggleSelect) {
      onToggleSelect(note.id);
      return;
    }
    openEditNoteEditor(note);
  };

  const checklistCount = note.checklist ? note.checklist.length : 0;
  const completedCount = note.checklist ? note.checklist.filter((c) => c.completed).length : 0;
  const pdfPageCount = note.pdfPages?.length || note.totalPages || 0;

  return (
    <View
      style={[
        styles.listItemCard,
        { backgroundColor: isSelected ? '#EFF6FF' : isRecentlyMoved ? '#EFF6FF' : '#FFFFFF' },
        (isRecentlyMoved || isSelected) && { borderColor: '#2563EB', borderWidth: 2 },
      ]}
    >
      <View style={styles.listItemTopRow}>
      {/* Left Color Indicator Bar */}
      <View style={[styles.listColorBar, { backgroundColor: isRecentlyMoved || isSelected ? '#2563EB' : colorCfg.cardBorder }]} />

      {selectionMode && (
        <TouchableOpacity
          style={[styles.selectCheckbox, isSelected && styles.selectCheckboxActive]}
          onPress={() => onToggleSelect?.(note.id)}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: isSelected }}
          accessibilityLabel={`${note.isLocked ? '비밀번호로 보호된 메모' : getNoteDisplayTitle(note)} 선택`}
        >
          <Text style={{ fontSize: 11, fontWeight: '800', color: isSelected ? '#FFFFFF' : '#475569' }}>
            {isSelected ? '✓' : ''}
          </Text>
        </TouchableOpacity>
      )}

      <TouchableOpacity
        style={[styles.listItemBody, compact && { paddingVertical: 6, paddingHorizontal: 10, gap: 2 }]}
        onPress={handlePress}
        accessibilityRole="button"
        accessibilityLabel={`${note.isLocked ? '비밀번호로 보호된 메모' : getNoteDisplayTitle(note)} 메모 열기`}
        activeOpacity={0.7}
      >
        {/* Title row */}
        <View style={styles.listTitleRow}>
          {isRecentlyMoved && (
            <View
              style={{
                backgroundColor: '#DBEAFE',
                borderWidth: 1,
                borderColor: '#93C5FD',
                borderRadius: 5,
                paddingHorizontal: 6,
                paddingVertical: 1,
                marginRight: 6,
              }}
            >
              <Text style={{ fontSize: 10, fontWeight: '800', color: '#1D4ED8' }}>
                ✨ 방금 이동됨
              </Text>
            </View>
          )}
          {isProtected ? (
            <Ionicons name="lock-closed" size={14} color="#EF4444" style={{ marginRight: 5 }} />
          ) : null}
          <Text style={styles.listTitleText} numberOfLines={1}>
            {note.isLocked ? '비밀번호로 보호된 메모' : getNoteDisplayTitle(note)}
          </Text>
          {isSample && (
            <View style={styles.sampleMiniBadge}>
              <Text style={styles.sampleMiniBadgeText}>{UI_MESSAGES.ONBOARDING_SAMPLE_BADGE}</Text>
            </View>
          )}
        </View>

        {/* Content Preview / Search Match Snippet / Checklist Preview */}
        {isProtected ? (
          <Text style={styles.listSnippetText} numberOfLines={1}>
            {lockState.reason === 'source_pdf'
              ? '🔒 잠긴 PDF에서 발췌된 메모 · 잠금 해제 후 확인'
              : '🔒 비밀번호로 보호된 메모'}
          </Text>
        ) : searchDetail?.matched && searchDetail.snippet ? (
          <View style={styles.searchMatchRow}>
            {searchDetail.matchLocation && (
              <View style={styles.matchLocationBadge}>
                <Text style={styles.matchLocationText}>{searchDetail.matchLocation}</Text>
              </View>
            )}
            <Text style={[styles.listSnippetText, { flex: 1 }]} numberOfLines={1}>
              {searchDetail.snippet}
            </Text>
          </View>
        ) : (
          <Text style={styles.listSnippetText} numberOfLines={1}>
            {note.content && !(checklistCount > 0)
              ? note.content.replace(/\n/g, ' ')
              : checklistCount > 0
              ? note.checklist.map((c) => c.text).join(' • ')
              : isPdfNote
              ? `PDF 문서 (${pdfPageCount || 1}쪽)`
              : '내용 없음'}
          </Text>
        )}

        {/* Badges Row (색상뿐 아니라 아이콘+텍스트로 고정·잠금·PDF·체크리스트·발췌 명확 구분) */}
        <View style={styles.listMetaRow}>
          {note.isPinned && (
            <View style={[styles.listBadge, { backgroundColor: '#FFF1F2' }]}>
              <Pin size={10} color="#E11D48" fill="#E11D48" />
              <Text style={[styles.listBadgeText, { color: '#BE123C' }]}>고정</Text>
            </View>
          )}
          {isProtected && (
            <View style={[styles.listBadge, { backgroundColor: '#FEF2F2' }]}>
              <Ionicons name="lock-closed" size={10} color="#DC2626" />
              <Text style={[styles.listBadgeText, { color: '#DC2626' }]}>잠금</Text>
            </View>
          )}
          {isPdfNote && (
            <View style={[styles.listBadge, { backgroundColor: '#EFF6FF' }]}>
              <FileText size={10} color="#1D4ED8" />
              <Text style={[styles.listBadgeText, { color: '#1D4ED8' }]}>
                PDF{pdfPageCount > 0 ? ` ${pdfPageCount}쪽` : ''}
              </Text>
            </View>
          )}
          {isExcerpt && (
            <View style={[styles.listBadge, { backgroundColor: '#EEF2FF' }]}>
              <BookOpen size={10} color="#4338CA" />
              <Text style={[styles.listBadgeText, { color: '#4338CA' }]}>발췌</Text>
            </View>
          )}
          {checklistCount > 0 && (
            <View style={[styles.listBadge, { backgroundColor: '#ECFDF5' }]}>
              <CheckSquare size={10} color="#059669" />
              <Text style={[styles.listBadgeText, { color: '#047857' }]}>
                체크 {completedCount}/{checklistCount}
              </Text>
            </View>
          )}
          {!isProtected && note.images && note.images.length > 0 && (
            <View style={styles.listBadge}>
              <ImageIcon size={10} color="#2563EB" />
              <Text style={styles.listBadgeText}>사진 {note.images.length}</Text>
            </View>
          )}
          {!isProtected && note.audioNotes && note.audioNotes.length > 0 && (
            <View style={styles.listBadge}>
              <Mic size={10} color="#0F766E" />
              <Text style={[styles.listBadgeText, { color: '#0F766E' }]}>
                음성 {note.audioNotes.length}
              </Text>
            </View>
          )}
          {(note.freeDrawingData || (note.strokes && note.strokes.length > 0)) && !isPdfNote && (
            <View style={styles.listBadge}>
              <Ionicons name="brush" size={10} color="#7C3AED" />
              <Text style={[styles.listBadgeText, { color: '#7C3AED' }]}>손글씨</Text>
            </View>
          )}
          {note.reminder && (
            <View style={[styles.listBadge, { backgroundColor: '#FEE2E2' }]}>
              <Ionicons name="alarm" size={10} color="#DC2626" />
              <Text style={[styles.listBadgeText, { color: '#DC2626' }]}>
                {note.reminder.date}
              </Text>
            </View>
          )}
          <Text style={styles.listDateText}>{formattedDate}</Text>
        </View>
      </TouchableOpacity>

      <View style={styles.listRightActions}>
        <TouchableOpacity style={styles.listActionChip} onPress={() => setIsMenuOpen(!isMenuOpen)}
          accessibilityRole="button" accessibilityLabel="메모 메뉴 더보기" aria-expanded={isMenuOpen}>
          <Ionicons name="ellipsis-horizontal" size={16} color="#334155" />
        </TouchableOpacity>
      </View>
      </View>
      {isMenuOpen && <View style={styles.listBoardPickerBar}>
        <NoteManagementActions note={note} onDone={() => setIsMenuOpen(false)} />
      </View>}

    </View>
  );
});

export interface GridViewProps {
  onOpenTourModal?: () => void;
}

export const GridView: React.FC<GridViewProps> = ({ onOpenTourModal } = {}) => {
  const { width, fontScale } = useWindowDimensions();
  const [isColorFilterOpen, setIsColorFilterOpen] = useState(false);
  const [isSortMenuOpen, setIsSortMenuOpen] = useState(false);
  const [isSmartBoardBarOpen, setIsSmartBoardBarOpen] = useState(false);
  const [isTodayHubOpen, setIsTodayHubOpen] = useState(true);
  const [revealedCardId, setRevealedCardId] = useState<string | null>(null);
  const [lastReviewedBanner, setLastReviewedBanner] = useState<string | null>(null);
  const [lastReviewUndoState, setLastReviewUndoState] = useState<{
    cardBefore: ReviewFlashcard;
    blockReviewedAtBefore?: number;
  } | null>(null);
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedNoteIds, setSelectedNoteIds] = useState<string[]>([]);
  const [batchSubPanel, setBatchSubPanel] = useState<'none' | 'board' | 'tag' | 'color'>('none');
  const [batchTagInput, setBatchTagInput] = useState('');
  const [batchUndoState, setBatchUndoState] = useState<{
    message: string;
    snapshots: BatchNoteUndoSnapshot[];
  } | null>(null);
  const [isColorLabelEditorOpen, setIsColorLabelEditorOpen] = useState(false);
  const [editingColorLabelId, setEditingColorLabelId] = useState<NoteColorId>('yellow');
  const [editingColorLabelText, setEditingColorLabelText] = useState('');
  const [resumeFeedback, setResumeFeedback] = useState<string | null>(null);
  const [isTourInlineOpen, setIsTourInlineOpen] = useState(false);

  const notes = useNoteStore((s) => s.notes);
  const boards = useNoteStore((s) => s.boards);
  const activeBoardId = useNoteStore((s) => s.activeBoardId);
  const filters = useNoteStore((s) => s.filters);
  const smartBoards = useNoteStore((s) => s.smartBoards);
  const activeSmartBoardId = useNoteStore((s) => s.activeSmartBoardId);
  const setActiveSmartBoardId = useNoteStore((s) => s.setActiveSmartBoardId);
  const flashcards = useNoteStore((s) => s.flashcards);
  const reviewFlashcard = useNoteStore((s) => s.reviewFlashcard);
  const undoFlashcardReview = useNoteStore((s) => s.undoFlashcardReview);
  const toggleChecklistItem = useNoteStore((s) => s.toggleChecklistItem);
  const workspaceSession = useNoteStore((s) => s.workspaceSession);
  const restoreWorkspaceSession = useNoteStore((s) => s.restoreWorkspaceSession);
  const saveWorkspaceSession = useNoteStore((s) => s.saveWorkspaceSession);
  const openPdfSourceLink = useNoteStore((s) => s.openPdfSourceLink);
  const openEditNoteEditor = useNoteStore((s) => s.openEditNoteEditor);
  const openColorNoteTextEditor = useNoteStore((s) => s.openColorNoteTextEditor);
  const openPdfWorkspace = useNoteStore((s) => s.openPdfWorkspace);
  const openTrashModal = useNoteStore((s) => s.openTrashModal);
  const setSelectedColor = useNoteStore((s) => s.setSelectedColor);
  const setSearchQuery = useNoteStore((s) => s.setSearchQuery);
  const setSortBy = useNoteStore((s) => s.setSortBy);
  const resetFilters = useNoteStore((s) => s.resetFilters);
  const isSearchOpen = useNoteStore((s) => s.isSearchOpen);
  const isFullSearchOpen = useNoteStore((s) => s.isFullSearchOpen);
  const searchScopeToCurrentBoard = useNoteStore((s) => s.searchScopeToCurrentBoard);
  const searchIncludeArchived = useNoteStore((s) => s.searchIncludeArchived);
  const setSearchScopeToCurrentBoard = useNoteStore((s) => s.setSearchScopeToCurrentBoard);
  const setIsSearchOpen = useNoteStore((s) => s.setIsSearchOpen);
  const storageLoadError = useNoteStore((s) => s.storageLoadError);
  const loadInitialData = useNoteStore((s) => s.loadInitialData);
  const openBackupModal = useNoteStore((s) => s.openBackupModal);
  const uiPrefs = useNoteStore((s) => s.uiPrefs);
  const updateUiPrefs = useNoteStore((s) => s.updateUiPrefs);
  const updateColorLabel = useNoteStore((s) => s.updateColorLabel);
  const recordRecentColor = useNoteStore((s) => s.recordRecentColor);
  const batchUpdateNotes = useNoteStore((s) => s.batchUpdateNotes);
  const undoBatchNoteUpdate = useNoteStore((s) => s.undoBatchNoteUpdate);
  const lastArchiveUndo = useNoteStore((s) => s.lastArchiveUndo);
  const undoLastArchive = useNoteStore((s) => s.undoLastArchive);

  const flatListRef = useRef<FlatList<any>>(null);
  const anchorNoteIdRef = useRef<string | null>(savedGridAnchorNoteIds[activeBoardId || 'all'] || null);
  const viewabilityConfigRef = useRef({ itemVisiblePercentThreshold: 25 });

  const hideOnboardingSamples = Boolean(uiPrefs?.hideOnboardingSamples);
  const gridDensity = uiPrefs?.gridDensity === 'compact' ? 'compact' : 'comfortable';

  const orderedColorKeys = useMemo(() => {
    const recent = (uiPrefs?.recentColors || []).filter((c) => c in NOTE_COLORS);
    const recentSet = new Set(recent);
    return [...recent, ...COLOR_KEYS.filter((c) => !recentSet.has(c))];
  }, [uiPrefs?.recentColors]);

  const onboardingSampleNotes = useMemo(
    () => notes.filter((n) => !n.isDeleted && isOnboardingSampleNote(n)),
    [notes]
  );

  const inboxCount = useMemo(
    () =>
      notes.filter(
        (n) =>
          !n.isDeleted &&
          !n.isArchived &&
          noteMatchesSmartBoardQuery(notes, n, { inboxOnly: true })
      ).length,
    [notes]
  );

  const dueFlashcardsSummary = useMemo(
    () => getDueFlashcardsForToday(flashcards, Date.now(), 12, notes),
    [flashcards, notes]
  );

  const actionableTasksSummary = useMemo(
    () => collectActionableChecklistTasks(notes),
    [notes]
  );

  const todayPriorityTasks = useMemo(
    () => [
      ...actionableTasksSummary.overdue,
      ...actionableTasksSummary.today,
      ...actionableTasksSummary.unscheduled.slice(0, 3),
    ],
    [actionableTasksSummary]
  );

  const onboardingTourTasks = useMemo(
    () => actionableTasksSummary.onboarding || [],
    [actionableTasksSummary]
  );

  const sessionTargetRawNote = useMemo(() => {
    if (!workspaceSession?.activeNoteId) return null;
    return notes.find((n) => n.id === workspaceSession.activeNoteId) || null;
  }, [notes, workspaceSession]);

  const resumeStatus = useMemo<'none' | 'live' | 'deleted' | 'missing' | 'archived'>(() => {
    if (!workspaceSession?.activeNoteId) return 'none';
    if (!sessionTargetRawNote) return 'missing';
    if (sessionTargetRawNote.isDeleted) return 'deleted';
    if (sessionTargetRawNote.isArchived) return 'archived';
    return 'live';
  }, [workspaceSession, sessionTargetRawNote]);

  const resumeTargetNote =
    resumeStatus === 'live' || resumeStatus === 'archived' ? sessionTargetRawNote : null;

  const resumePdfPage = useMemo(() => {
    if (!resumeTargetNote) return undefined;
    const isPdf =
      workspaceSession?.activeEditorType === 'pdf' ||
      resumeTargetNote.noteType === 'pdf' ||
      Boolean(resumeTargetNote.pdfPages?.length) ||
      Boolean(resumeTargetNote.pdfName);
    if (!isPdf) return workspaceSession?.pdfPage;
    if (
      resumeTargetNote.lastReadPage &&
      resumeTargetNote.lastReadPage > 1 &&
      (!workspaceSession?.pdfPage || workspaceSession.pdfPage === 1)
    ) {
      return resumeTargetNote.lastReadPage;
    }
    return workspaceSession?.pdfPage || resumeTargetNote.lastReadPage || 1;
  }, [resumeTargetNote, workspaceSession]);

  const hasTodayHubContent =
    dueFlashcardsSummary.dueCards.length > 0 ||
    dueFlashcardsSummary.lockedCount > 0 ||
    todayPriorityTasks.length > 0 ||
    onboardingTourTasks.length > 0 ||
    resumeStatus !== 'none' ||
    Boolean(lastReviewedBanner);

  const activeSmartBoard = useMemo(
    () => (activeSmartBoardId ? smartBoards.find((b) => b.id === activeSmartBoardId) || null : null),
    [smartBoards, activeSmartBoardId]
  );

  const isListMode = filters.listLayout === 'list';
  const hasActiveFilterOrSearch =
    Boolean(activeSmartBoard) ||
    Boolean(filters.searchQuery.trim()) ||
    Boolean(filters.selectedColor) ||
    Boolean(filters.selectedTag) ||
    filters.onlyPinned ||
    filters.onlyHasImages ||
    filters.onlyChecklist;

  const activeFilterSummary = useMemo(() => {
    const viewName = activeSmartBoard ? activeSmartBoard.name : '검색·필터 적용됨';
    const conditions: string[] = [];
    if (activeSmartBoard) {
      if (activeSmartBoard.description) {
        conditions.push(activeSmartBoard.description);
      } else {
        const q = activeSmartBoard.query;
        if (q.unreviewedImportantExcerptsOnly) {
          conditions.push('중요 표시가 있고 아직 복습하지 않은 발췌');
        }
        if (q.hasUncompletedChecklist) {
          conditions.push('미완료 체크리스트 포함');
        }
        if (q.recentPdfDays) {
          conditions.push(`최근 ${q.recentPdfDays}일 이내 열람·필기한 PDF`);
        }
        if (q.tags && q.tags.length > 0) {
          conditions.push(`태그 (${q.tags.map((t) => `#${t}`).join(', ')})`);
        }
        if (q.untaggedOnly) {
          conditions.push('태그 없는 메모');
        }
        if (q.inboxOnly) {
          conditions.push('빠른 수집함 메모');
        }
        if (q.searchQuery) {
          conditions.push(`키워드 "${q.searchQuery}"`);
        }
        if (q.hasUnresolvedQuestionsOnly) {
          conditions.push('질문이 남은 발췌');
        }
      }
    }
    if (filters.searchQuery.trim()) {
      conditions.push(`검색어 "${filters.searchQuery.trim()}"`);
    }
    if (filters.selectedColor) {
      conditions.push(`색상 (${NOTE_COLORS[filters.selectedColor]?.name || filters.selectedColor})`);
    }
    if (filters.selectedTag) {
      conditions.push(`태그 #${filters.selectedTag}`);
    }
    if (filters.onlyPinned) {
      conditions.push('상단 고정만');
    }
    if (filters.onlyHasImages) {
      conditions.push('이미지 포함만');
    }
    if (filters.onlyChecklist) {
      conditions.push('체크리스트만');
    }
    return {
      viewTitle: `현재 보기: ${viewName}`,
      conditionsText: `적용 조건: ${conditions.length > 0 ? conditions.join(' · ') : '선택한 필터 조건'}`,
    };
  }, [activeSmartBoard, filters]);

  // 좁은 화면(< 380px) 또는 큰 글자 설정(fontScale >= 1.25)에서는 1열로 자동 전환하여 가독성 확보
  const isNarrowOrLargeText = width < 380 || fontScale >= 1.25;
  const numColumns = isNarrowOrLargeText
    ? 1
    : gridDensity === 'compact'
    ? width > 900
      ? 5
      : width > 600
      ? 4
      : 2
    : width > 900
    ? 4
    : width > 600
    ? 3
    : 2;

  const isLiveSearchQueryActive = Boolean(filters.searchQuery.trim());
  const useAllBoardsForLiveSearch =
    (isSearchOpen || isFullSearchOpen) && isLiveSearchQueryActive && !searchScopeToCurrentBoard;

  // 필터링 및 정렬 적용 (SearchBar/전체 검색과 100% 동일한 noteMatchesSearchQuery 및 스마트 보드 동적 필터 사용)
  const filteredNotes = useMemo(() => {
    const list = notes.filter((note) => {
      if (note.isDeleted) return false;
      if (hideOnboardingSamples && isOnboardingSampleNote(note)) {
        return false;
      }
      if (activeSmartBoard) {
        if (!noteMatchesSmartBoardQuery(notes, note, activeSmartBoard.query)) {
          return false;
        }
      } else {
        const allowArchived = filters.showArchived || (isSearchOpen && searchIncludeArchived);
        if (note.isArchived && !allowArchived) return false;
        if (
          !useAllBoardsForLiveSearch &&
          activeBoardId !== 'all' &&
          note.boardId !== activeBoardId
        ) {
          return false;
        }
      }
      if (
        filters.searchQuery.trim() &&
        !noteMatchesSearchQuery(notes, note, filters.searchQuery, {
          includeOnboardingSamples: !hideOnboardingSamples,
        })
      ) {
        return false;
      }
      if (filters.selectedTag && (!note.tags || !note.tags.includes(filters.selectedTag))) {
        return false;
      }
      if (filters.selectedColor && note.color !== filters.selectedColor) {
        return false;
      }
      if (filters.onlyPinned && !note.isPinned) {
        return false;
      }
      if (filters.onlyHasImages && (!note.images || note.images.length === 0)) {
        return false;
      }
      if (filters.onlyChecklist && (!note.checklist || note.checklist.length === 0)) {
        return false;
      }
      return true;
    });

    // ColorNote 다중 정렬 알고리즘
    const sortBy = filters.sortBy || 'updated';
    const COLOR_ORDER: Record<string, number> = {
      yellow: 1,
      orange: 2,
      peach: 3,
      green: 4,
      mint: 5,
      sky: 6,
      blue: 7,
      pink: 8,
      purple: 9,
      lavender: 10,
      cream: 11,
      white: 12,
      gray: 13,
      dark: 14,
    };

    return list.sort((a, b) => {
      if (sortBy === 'created') {
        return (b.createdAt || 0) - (a.createdAt || 0);
      }
      if (sortBy === 'title') {
        return getNoteDisplayTitle(a).localeCompare(getNoteDisplayTitle(b));
      }
      if (sortBy === 'color') {
        const orderA = COLOR_ORDER[a.color] || 99;
        const orderB = COLOR_ORDER[b.color] || 99;
        if (orderA !== orderB) return orderA - orderB;
        return (b.updatedAt || 0) - (a.updatedAt || 0);
      }
      if (sortBy === 'reminder') {
        const hasRemA = a.reminder ? 1 : 0;
        const hasRemB = b.reminder ? 1 : 0;
        if (hasRemA !== hasRemB) return hasRemB - hasRemA;
        if (a.reminder && b.reminder) {
          return (a.reminder.date || '').localeCompare(b.reminder.date || '');
        }
        return (b.updatedAt || 0) - (a.updatedAt || 0);
      }
      // Default: 'updated'
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    });
  }, [
    notes,
    activeBoardId,
    filters,
    activeSmartBoard,
    isSearchOpen,
    useAllBoardsForLiveSearch,
    searchIncludeArchived,
    hideOnboardingSamples,
  ]);

  // 핀 고정 메모, 일반 메모, 온보딩 둘러보기 예시 메모 분리 (사용자 메모가 항상 먼저 표시)
  const pinnedUserNotes = useMemo(
    () => filteredNotes.filter((n) => n.isPinned && !isOnboardingSampleNote(n)),
    [filteredNotes]
  );
  const otherUserNotes = useMemo(
    () => filteredNotes.filter((n) => !n.isPinned && !isOnboardingSampleNote(n)),
    [filteredNotes]
  );
  const tourSampleNotes = useMemo(
    () => filteredNotes.filter((n) => isOnboardingSampleNote(n)),
    [filteredNotes]
  );

  const currentSortLabel = SORT_LABELS[filters.sortBy || 'updated'] || '최신순';
  const currentBoardLabel =
    boards.find((b) => b.id === activeBoardId)?.name || '전체 메모';

  type GridVirtualRow =
    | {
        kind: 'header';
        id: string;
        title: string;
        subtitle?: string;
        isPinned: boolean;
        isTour?: boolean;
        isFirstSection: boolean;
      }
    | { kind: 'list-item'; id: string; note: Note }
    | { kind: 'grid-row'; id: string; notes: Note[] };

  const virtualNoteRows = useMemo<GridVirtualRow[]>(() => {
    if (storageLoadError || filteredNotes.length === 0) return [];
    const rows: GridVirtualRow[] = [];

    const appendSection = (list: Note[], prefix: string) => {
      if (isListMode) {
        for (const note of list) {
          rows.push({ kind: 'list-item', id: `${prefix}-list-${note.id}`, note });
        }
      } else {
        for (let i = 0; i < list.length; i += numColumns) {
          rows.push({
            kind: 'grid-row',
            id: `${prefix}-row-${Math.floor(i / numColumns)}`,
            notes: list.slice(i, i + numColumns),
          });
        }
      }
    };

    if (pinnedUserNotes.length > 0) {
      rows.push({
        kind: 'header',
        id: 'header-pinned',
        title: `고정된 메모 (${pinnedUserNotes.length})`,
        subtitle: `상단 고정 우선 · ${currentSortLabel}`,
        isPinned: true,
        isFirstSection: true,
      });
      appendSection(pinnedUserNotes, 'pin');
    }

    if (otherUserNotes.length > 0) {
      if (pinnedUserNotes.length > 0) {
        rows.push({
          kind: 'header',
          id: 'header-other',
          title: `모든 메모 (${otherUserNotes.length})`,
          subtitle: `고정 외 메모 · ${currentSortLabel}`,
          isPinned: false,
          isFirstSection: false,
        });
      }
      appendSection(otherUserNotes, 'other');
    }

    if (tourSampleNotes.length > 0) {
      rows.push({
        kind: 'header',
        id: 'header-tour',
        title: `🧭 앱 둘러보기 예시 (${tourSampleNotes.length})`,
        subtitle: '체험용 예시 · 기본 메모와 분리됨',
        isPinned: false,
        isTour: true,
        isFirstSection: pinnedUserNotes.length === 0 && otherUserNotes.length === 0,
      });
      appendSection(tourSampleNotes, 'tour');
    }

    return rows;
  }, [
    storageLoadError,
    filteredNotes.length,
    pinnedUserNotes,
    otherUserNotes,
    tourSampleNotes,
    isListMode,
    numColumns,
    currentSortLabel,
  ]);

  const setAnchorNote = useCallback(
    (noteId: string) => {
      anchorNoteIdRef.current = noteId;
      savedGridAnchorNoteIds[activeBoardId || 'all'] = noteId;
    },
    [activeBoardId]
  );

  const onViewableItemsChangedRef = useRef(
    ({ viewableItems }: { viewableItems: Array<{ item?: GridVirtualRow }> }) => {
      for (const entry of viewableItems || []) {
        const row = entry?.item;
        if (!row) continue;
        if (row.kind === 'list-item') {
          anchorNoteIdRef.current = row.note.id;
          savedGridAnchorNoteIds[useNoteStore.getState().activeBoardId || 'all'] = row.note.id;
          break;
        }
        if (row.kind === 'grid-row' && row.notes.length > 0) {
          anchorNoteIdRef.current = row.notes[0].id;
          savedGridAnchorNoteIds[useNoteStore.getState().activeBoardId || 'all'] =
            row.notes[0].id;
          break;
        }
      }
    }
  );

  const prevIsListModeRef = useRef(isListMode);
  useEffect(() => {
    if (prevIsListModeRef.current === isListMode) return;
    prevIsListModeRef.current = isListMode;
    const anchorId =
      anchorNoteIdRef.current || savedGridAnchorNoteIds[activeBoardId || 'all'];
    if (!anchorId || virtualNoteRows.length === 0) return;
    const targetIdx = virtualNoteRows.findIndex(
      (row) =>
        (row.kind === 'list-item' && row.note.id === anchorId) ||
        (row.kind === 'grid-row' && row.notes.some((n) => n.id === anchorId))
    );
    if (targetIdx >= 0) {
      setTimeout(() => {
        flatListRef.current?.scrollToIndex?.({
          index: targetIdx,
          animated: false,
          viewPosition: 0,
        });
      }, 20);
    }
  }, [isListMode, virtualNoteRows, activeBoardId]);

  useEffect(() => {
    const boardKey = activeBoardId || 'all';
    const savedOffset = savedGridScrollOffsets[boardKey] || 0;
    if (savedOffset > 0 && virtualNoteRows.length > 0) {
      setTimeout(() => {
        flatListRef.current?.scrollToOffset?.({ offset: savedOffset, animated: false });
      }, 30);
    }
  }, [activeBoardId]);

  const visibleNoteIdSet = useMemo(
    () => new Set(filteredNotes.map((n) => n.id)),
    [filteredNotes]
  );

  const visibleSelectedNoteIds = useMemo(
    () => selectedNoteIds.filter((id) => visibleNoteIdSet.has(id)),
    [selectedNoteIds, visibleNoteIdSet]
  );

  // 보드 변경 시 숨겨진 메모가 실수로 일괄 이동/삭제되지 않도록 선택 해제
  useEffect(() => {
    setSelectedNoteIds([]);
    setBatchSubPanel('none');
  }, [activeBoardId]);

  const toggleNoteSelection = useCallback((id: string) => {
    setSelectedNoteIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }, []);

  const handleBatchNotes = useCallback(
    (patch: Parameters<typeof batchUpdateNotes>[1], message: string) => {
      if (visibleSelectedNoteIds.length === 0) return;
      const snapshots = batchUpdateNotes(visibleSelectedNoteIds, patch);
      if (snapshots.length > 0) {
        setBatchUndoState({ message, snapshots });
      }
      setSelectedNoteIds([]);
      setIsSelectionMode(false);
      setBatchSubPanel('none');
      setBatchTagInput('');
    },
    [visibleSelectedNoteIds, batchUpdateNotes]
  );

  const renderVirtualNoteRow = useCallback(
    ({ item }: { item: GridVirtualRow }) => {
      if (item.kind === 'header') {
        return (
          <View
            style={[
              styles.sectionHeader,
              !item.isFirstSection && { marginTop: 12 },
              item.isTour && styles.tourSectionHeader,
            ]}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
              {item.isPinned && <Pin size={13} color="#E11D48" fill="#E11D48" />}
              <Text style={[styles.sectionTitle, item.isTour && { color: '#92400E' }]}>
                {item.title}
              </Text>
              {Boolean(item.subtitle) && (
                <Text style={styles.sectionSubNotice}>{item.subtitle}</Text>
              )}
            </View>
            {item.isTour && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                {onOpenTourModal && (
                  <TouchableOpacity
                    style={styles.tourHeaderMiniBtn}
                    onPress={onOpenTourModal}
                    accessibilityRole="button"
                    accessibilityLabel="앱 둘러보기 안내 열기"
                  >
                    <Text style={styles.tourHeaderMiniText}>둘러보기</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  style={styles.tourHeaderMiniBtn}
                  onPress={() => updateUiPrefs({ hideOnboardingSamples: true })}
                  accessibilityRole="button"
                  accessibilityLabel={UI_MESSAGES.ONBOARDING_HIDE_SAMPLES}
                >
                  <Text style={styles.tourHeaderMiniText}>숨기기</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        );
      }
      if (item.kind === 'list-item') {
        const searchDetail = isLiveSearchQueryActive
          ? findNoteSearchMatchDetails(notes, item.note, filters.searchQuery)
          : null;
        return (
          <View style={{ marginBottom: gridDensity === 'compact' ? 5 : 8 }}>
            <NoteListItem
              note={item.note}
              compact={gridDensity === 'compact'}
              selectionMode={isSelectionMode}
              isSelected={selectedNoteIds.includes(item.note.id)}
              onToggleSelect={toggleNoteSelection}
              searchDetail={searchDetail}
              onAnchorNote={setAnchorNote}
            />
          </View>
        );
      }
      const emptySlots = Math.max(0, numColumns - item.notes.length);
      return (
        <View
          style={[
            styles.gridRow,
            {
              marginBottom: gridDensity === 'compact' ? 6 : 10,
              gap: gridDensity === 'compact' ? 6 : 10,
            },
          ]}
        >
          {item.notes.map((note) => {
            const isSelected = selectedNoteIds.includes(note.id);
            const searchDetail = isLiveSearchQueryActive
              ? findNoteSearchMatchDetails(notes, note, filters.searchQuery)
              : null;
            return (
              <View
                key={note.id}
                style={[
                  styles.gridCol,
                  isSelected && styles.gridCardSelectedFrame,
                ]}
              >
                {isSelectionMode && (
                  <TouchableOpacity
                    style={[
                      styles.gridSelectStrip,
                      isSelected && styles.gridSelectStripActive,
                    ]}
                    onPress={() => toggleNoteSelection(note.id)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: isSelected }}
                    accessibilityLabel={`${note.isLocked ? '비밀번호로 보호된 메모' : getNoteDisplayTitle(note)} 선택`}
                  >
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: '800',
                        color: isSelected ? '#FFFFFF' : '#334155',
                      }}
                    >
                      {isSelected ? '✓ 선택됨' : '선택'}
                    </Text>
                  </TouchableOpacity>
                )}
                {searchDetail?.matched && searchDetail.matchLocation && (
                  <View style={styles.gridSearchChipRow}>
                    <View style={styles.matchLocationBadge}>
                      <Text style={styles.matchLocationText}>{searchDetail.matchLocation}</Text>
                    </View>
                    <Text style={styles.gridSearchSnippet} numberOfLines={1}>
                      {searchDetail.snippet}
                    </Text>
                  </View>
                )}
                <StickyCard note={note} isCanvasItem={false} />
              </View>
            );
          })}
          {emptySlots > 0 &&
            Array.from({ length: emptySlots }).map((_, slotIdx) => (
              <View key={`empty-slot-${item.id}-${slotIdx}`} style={styles.gridCol} />
            ))}
        </View>
      );
    },
    [
      numColumns,
      gridDensity,
      isSelectionMode,
      selectedNoteIds,
      toggleNoteSelection,
      isLiveSearchQueryActive,
      notes,
      filters.searchQuery,
      setAnchorNote,
      onOpenTourModal,
      updateUiPrefs,
    ]
  );

  const renderEmptyOrErrorSection = () => {
    if (storageLoadError) {
      return (
        <View style={styles.emptyContainer}>
          <View
            accessibilityRole="alert"
            style={{
              backgroundColor: '#FEF2F2',
              borderWidth: 1,
              borderColor: '#FECACA',
              borderRadius: 14,
              padding: 18,
              maxWidth: 460,
              width: '100%',
              gap: 10,
              alignItems: 'center',
            }}
          >
            <Text style={{ fontSize: 16, fontWeight: '800', color: '#991B1B', textAlign: 'center' }}>
              저장소에서 메모를 불러오지 못했습니다
            </Text>
            <Text style={{ fontSize: 13, color: '#7F1D1D', textAlign: 'center', lineHeight: 19 }}>
              {storageLoadError} 기존 저장 데이터는 덮어쓰지 않고 안전하게 보존 중입니다.
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'center', marginTop: 4 }}>
              <TouchableOpacity
                style={[styles.emptyCreateBtn, { backgroundColor: '#DC2626' }]}
                onPress={() => {
                  void loadInitialData();
                }}
                accessibilityRole="button"
                accessibilityLabel="메모 저장소 다시 불러오기"
              >
                <RotateCcw size={15} color="#FFFFFF" />
                <Text style={styles.emptyCreateBtnText}>다시 불러오기</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.emptyCreateBtn,
                  {
                    backgroundColor: '#FFFFFF',
                    borderWidth: 1.5,
                    borderColor: '#FCA5A5',
                  },
                ]}
                onPress={() => openBackupModal()}
                accessibilityRole="button"
                accessibilityLabel="백업에서 메모 복원하기"
              >
                <FileText size={15} color="#B91C1C" />
                <Text style={[styles.emptyCreateBtnText, { color: '#B91C1C' }]}>
                  백업에서 복원하기
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      );
    }

    if (filteredNotes.length === 0) {
      if (hasActiveFilterOrSearch) {
        return (
          <View style={styles.emptyContainer}>
            <View style={styles.emptyIconBg}>
              <RotateCcw size={28} color="#64748B" />
            </View>
            <Text style={styles.emptyTitle}>
              {isSearchOpen && isLiveSearchQueryActive && searchScopeToCurrentBoard && activeBoardId !== 'all'
                ? '현재 보드에서 일치하는 메모가 없습니다'
                : '조건에 맞는 메모가 없습니다'}
            </Text>
            <View
              style={{
                backgroundColor: '#F8FAFC',
                borderWidth: 1,
                borderColor: '#E2E8F0',
                borderRadius: 10,
                paddingHorizontal: 14,
                paddingVertical: 10,
                marginBottom: 10,
                alignItems: 'center',
                gap: 4,
                maxWidth: 420,
              }}
            >
              <Text style={{ fontSize: 12.5, fontWeight: '800', color: '#1E293B', textAlign: 'center' }}>
                {activeFilterSummary.viewTitle}
              </Text>
              <Text style={{ fontSize: 11.5, fontWeight: '600', color: '#475569', textAlign: 'center', lineHeight: 16 }}>
                {activeFilterSummary.conditionsText}
              </Text>
            </View>
            <Text style={styles.emptySubtitle}>
              검색어나 색상·스마트 보드 필터를 초기화하면 전체 메모 목록으로 바로 돌아갑니다.
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'center' }}>
              {isSearchOpen && isLiveSearchQueryActive && searchScopeToCurrentBoard && activeBoardId !== 'all' && (
                <TouchableOpacity
                  style={[styles.emptyCreateBtn, { backgroundColor: '#2563EB' }]}
                  onPress={() => setSearchScopeToCurrentBoard(false)}
                  accessibilityRole="button"
                  accessibilityLabel="전체 보드에서 검색하기"
                >
                  <Text style={styles.emptyCreateBtnText}>전체 보드에서 찾기</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                style={styles.emptyCreateBtn}
                onPress={() => {
                  resetFilters();
                  setIsSearchOpen(false);
                  setActiveSmartBoardId(null);
                  setIsSmartBoardBarOpen(false);
                  setIsColorFilterOpen(false);
                }}
                accessibilityRole="button"
                accessibilityLabel="검색 및 필터 초기화"
              >
                <RotateCcw size={15} color="#FFFFFF" />
                <Text style={styles.emptyCreateBtnText}>검색·필터 초기화</Text>
              </TouchableOpacity>
            </View>
          </View>
        );
      }

      return (
        <View style={styles.emptyContainer}>
          <View style={styles.emptyIconBg}>
            <Sparkles size={34} color="#EAB308" />
          </View>
          <Text style={styles.emptyTitle}>메모나 PDF로 작업을 시작해 보세요</Text>
          <Text style={styles.emptySubtitle}>
            빠르게 메모를 적거나 PDF 문서를 불러와 필기·발췌·검색을 한곳에서 관리할 수 있습니다.
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10 }}>
            <TouchableOpacity
              style={styles.emptyCreateBtn}
              onPress={() => openColorNoteTextEditor(null)}
              accessibilityRole="button"
              accessibilityLabel="새 메모 쓰기"
            >
              <Pencil size={16} color="#FFFFFF" />
              <Text style={styles.emptyCreateBtnText}>메모 쓰기</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.emptyCreateBtn,
                {
                  backgroundColor: '#FFFFFF',
                  borderWidth: 1.5,
                  borderColor: '#FECDD3',
                },
              ]}
              onPress={() => openPdfWorkspace(null)}
              accessibilityRole="button"
              accessibilityLabel="PDF 문서 열기"
            >
              <BookOpen size={16} color="#BE123C" />
              <Text style={[styles.emptyCreateBtnText, { color: '#BE123C' }]}>PDF 열기</Text>
            </TouchableOpacity>
          </View>
        </View>
      );
    }

    return null;
  };

  const todayHubSection =
    !storageLoadError && !isSearchOpen && isTodayHubOpen ? (
      <View
        style={{
          marginHorizontal: 2,
          marginTop: 8,
          marginBottom: 8,
          padding: 10,
          borderRadius: 12,
          backgroundColor: '#F8FAFC',
          borderWidth: 1,
          borderColor: '#CBD5E1',
          gap: 8,
        }}
      >
        {/* 1) 이어서 작업 (Workspace Session Resume — 삭제/휴지통/잠금/보관 상태 명확 처리) */}
        {(resumeStatus === 'deleted' || resumeStatus === 'missing') && (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              backgroundColor: '#FEF2F2',
              borderRadius: 8,
              paddingHorizontal: 10,
              paddingVertical: 7,
              borderWidth: 1,
              borderColor: '#FECACA',
            }}
          >
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 11, fontWeight: '800', color: '#B91C1C' }}>
                {resumeStatus === 'deleted'
                  ? '🗑️ 이전 작업 문서가 휴지통에 있습니다'
                  : '⚠️ 이전 작업 문서를 찾을 수 없습니다 (삭제됨)'}
              </Text>
              <Text style={{ fontSize: 11.5, fontWeight: '600', color: '#7F1D1D' }} numberOfLines={1}>
                {sessionTargetRawNote
                  ? sessionTargetRawNote.isLocked
                    ? '🔒 비밀번호로 보호된 메모'
                    : getNoteDisplayTitle(sessionTargetRawNote)
                  : '영구 삭제된 문서입니다. 새 메모를 작성하거나 다른 작업을 이어서 진행하세요.'}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {resumeStatus === 'deleted' && (
                <TouchableOpacity
                  onPress={() => openTrashModal('trash')}
                  style={{
                    backgroundColor: '#DC2626',
                    paddingHorizontal: 9,
                    paddingVertical: 5,
                    borderRadius: 6,
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="휴지통에서 삭제된 작업 문서 확인"
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#FFFFFF' }}>
                    휴지통 확인
                  </Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                onPress={() => saveWorkspaceSession({ activeNoteId: null, activeEditorType: null })}
                style={{
                  backgroundColor: '#FFFFFF',
                  borderWidth: 1,
                  borderColor: '#FCA5A5',
                  paddingHorizontal: 8,
                  paddingVertical: 5,
                  borderRadius: 6,
                }}
                accessibilityRole="button"
                accessibilityLabel="이전 작업 기록 닫기"
              >
                <Text style={{ fontSize: 11, fontWeight: '700', color: '#991B1B' }}>닫기</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {resumeTargetNote && (() => {
          const resumeLock = getEffectiveLockState(notes, resumeTargetNote);
          const resumeDisplayTitle = resumeTargetNote.isLocked
            ? '🔒 비밀번호로 보호된 메모'
            : resumeLock.isProtected
            ? '🔒 잠긴 PDF에서 발췌된 메모 · 잠금 해제 후 확인'
            : `${resumeTargetNote.title || resumeTargetNote.pdfName || '최근 작업 문서'}${
                resumePdfPage ? ` · P.${resumePdfPage}쪽` : ''
              }`;
          return (
          <View
            style={{
              backgroundColor: resumeLock.isProtected ? '#FFFBEB' : '#EFF6FF',
              borderRadius: 8,
              paddingHorizontal: 10,
              paddingVertical: 7,
              borderWidth: 1,
              borderColor: resumeLock.isProtected ? '#FDE68A' : '#BFDBFE',
              gap: 4,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: '800',
                    color: resumeLock.isProtected ? '#B45309' : '#1D4ED8',
                  }}
                >
                  {resumeLock.isProtected
                    ? '🔒 잠긴 작업 이어서 열기 (PIN 확인 필요)'
                    : resumeStatus === 'archived'
                    ? '📦 보관함 문서 이어서 작업'
                    : '▶️ 이어서 작업'}
                </Text>
                <Text style={{ fontSize: 12, fontWeight: '600', color: '#0F172A' }} numberOfLines={1}>
                  {resumeDisplayTitle}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => {
                  const res = restoreWorkspaceSession();
                  if (!res.restored && res.message) {
                    setResumeFeedback(res.message);
                  } else {
                    setResumeFeedback(null);
                  }
                }}
                style={{
                  backgroundColor: resumeLock.isProtected ? '#D97706' : '#2563EB',
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 6,
                }}
                accessibilityRole="button"
                accessibilityLabel="이어서 작업 열기"
              >
                <Text style={{ fontSize: 11, fontWeight: '700', color: '#FFFFFF' }}>
                  {resumeLock.isProtected ? '잠금 해제 후 열기' : '이어서 열기'}
                </Text>
              </TouchableOpacity>
            </View>
            {Boolean(resumeFeedback) && (
              <Text style={{ fontSize: 11, fontWeight: '600', color: '#B45309' }}>
                {resumeFeedback}
              </Text>
            )}
          </View>
          );
        })()}

        {/* 방금 복습 평가한 카드의 다음 복습 예정일 안내 및 되돌리기 배너 */}
        {lastReviewedBanner && (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 8,
              backgroundColor: '#ECFDF5',
              borderRadius: 8,
              paddingHorizontal: 10,
              paddingVertical: 6,
              borderWidth: 1,
              borderColor: '#A7F3D0',
            }}
          >
            <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#047857', flex: 1 }}>
              {lastReviewedBanner}
            </Text>
            {lastReviewUndoState && (
              <TouchableOpacity
                onPress={() => {
                  undoFlashcardReview(
                    lastReviewUndoState.cardBefore.id,
                    lastReviewUndoState.cardBefore,
                    lastReviewUndoState.blockReviewedAtBefore
                  );
                  setRevealedCardId(lastReviewUndoState.cardBefore.id);
                  setLastReviewUndoState(null);
                  setLastReviewedBanner(null);
                }}
                style={{
                  backgroundColor: '#FFFFFF',
                  borderWidth: 1,
                  borderColor: '#10B981',
                  paddingHorizontal: 9,
                  paddingVertical: 4,
                  borderRadius: 6,
                }}
                accessibilityRole="button"
                accessibilityLabel="복습 평가 되돌리기"
              >
                <Text style={{ fontSize: 11, fontWeight: '800', color: '#047857' }}>
                  평가 되돌리기
                </Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* 2) 오늘 복습할 질문 카드 (Due Flashcards) */}
        {dueFlashcardsSummary.dueCards.length > 0 && (() => {
          const currentCard = dueFlashcardsSummary.dueCards[0];
          const sourceInfo = resolveFlashcardSourceInfo(notes, currentCard);
          const isRevealed = revealedCardId === currentCard.id;
          return (
            <View
              style={{
                backgroundColor: '#FFFFFF',
                borderRadius: 9,
                padding: 10,
                borderWidth: 1,
                borderColor: '#C7D2FE',
                gap: 6,
              }}
            >
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#4338CA' }}>
                  🃏 오늘 복습 카드 ({dueFlashcardsSummary.dueCards.length}개 예정
                  {dueFlashcardsSummary.deferredCount > 0 ? ` · ${dueFlashcardsSummary.deferredCount}개 내일 이월` : ''})
                </Text>
                <Text style={{ fontSize: 10.5, fontWeight: '600', color: '#64748B' }}>
                  출처: {sourceInfo.displayDocTitle} P.{sourceInfo.displayPageNumber}
                </Text>
              </View>

              <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#0F172A' }}>
                Q. {sourceInfo.frontPrompt}
              </Text>

              {isRevealed ? (
                <View
                  style={{
                    backgroundColor: '#EEF2FF',
                    borderRadius: 7,
                    padding: 8,
                    gap: 4,
                  }}
                >
                  <Text style={{ fontSize: 12, fontWeight: '700', color: '#1E1B4B' }}>
                    A. {sourceInfo.backAnswer}
                  </Text>
                  {sourceInfo.snapshotExcerptText && (
                    <Text style={{ fontSize: 11, color: '#475569' }} numberOfLines={2}>
                      발췌: "{sourceInfo.snapshotExcerptText}"
                    </Text>
                  )}
                  {sourceInfo.canOpenLiveSource && currentCard.sourceLink && (
                    <TouchableOpacity
                      onPress={() => openPdfSourceLink(currentCard.sourceLink!)}
                      style={{ alignSelf: 'flex-start', marginTop: 2 }}
                      accessibilityRole="button"
                      accessibilityLabel="복습 카드 원문 열기"
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#2563EB' }}>
                        📄 원문 PDF P.{sourceInfo.displayPageNumber} 열기
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              ) : (
                <TouchableOpacity
                  onPress={() => setRevealedCardId(currentCard.id)}
                  style={{
                    alignSelf: 'flex-start',
                    backgroundColor: '#EEF2FF',
                    paddingHorizontal: 10,
                    paddingVertical: 5,
                    borderRadius: 6,
                    borderWidth: 1,
                    borderColor: '#A5B4FC',
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="복습 카드 정답 확인"
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#3730A3' }}>
                    정답 확인
                  </Text>
                </TouchableOpacity>
              )}

              <View style={{ flexDirection: 'row', gap: 6, marginTop: 2 }}>
                {(
                  [
                    { rating: 'forgot' as const, label: '잊음 (1일)', bg: '#FEE2E2', color: '#B91C1C' },
                    { rating: 'confused' as const, label: '헷갈림', bg: '#FEF3C7', color: '#B45309' },
                    { rating: 'remembered' as const, label: '기억함', bg: '#DCFCE7', color: '#15803D' },
                  ]
                ).map((btn) => (
                  <TouchableOpacity
                    key={btn.rating}
                    onPress={() => {
                      const cardSnapshot: ReviewFlashcard = { ...currentCard };
                      const targetNote = notes.find((n) => n.id === currentCard.noteId);
                      const targetBlock = targetNote?.excerptBlocks?.find(
                        (b) => b.id === currentCard.excerptBlockId
                      );
                      const prevBlockReviewedAt = targetBlock?.reviewedAt;
                      const updated = reviewFlashcard(currentCard.id, btn.rating);
                      setRevealedCardId(null);
                      if (updated) {
                        const schedule = formatFlashcardNextReviewSchedule(updated);
                        setLastReviewUndoState({
                          cardBefore: cardSnapshot,
                          blockReviewedAtBefore: prevBlockReviewedAt,
                        });
                        setLastReviewedBanner(
                          `✓ 복습 완료 (${btn.label}) · 다음 복습 ${schedule.dateKor} · 다음 복습일: ${schedule.isoDate} (${updated.intervalDays}일 뒤)`
                        );
                      }
                    }}
                    style={{
                      flex: 1,
                      backgroundColor: btn.bg,
                      paddingVertical: 6,
                      borderRadius: 6,
                      alignItems: 'center',
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`복습 평가 ${btn.rating === 'forgot' ? '잊음' : btn.rating === 'confused' ? '헷갈림' : '기억함'}`}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '800', color: btn.color }}>
                      {btn.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          );
        })()}

        {dueFlashcardsSummary.lockedCount > 0 && (
          <Text style={{ fontSize: 11, color: '#64748B', fontWeight: '600' }}>
            🔒 잠긴 메모/PDF의 복습 카드 {dueFlashcardsSummary.lockedCount}개는 PIN 잠금 해제 후 표시됩니다.
          </Text>
        )}

        {/* 3) 오늘 실행할 할 일 (사용자 할 일만 표시 · 빈 화면에는 날짜 지정 방법 한 줄 안내) */}
        <View
          style={{
            backgroundColor: '#FFFFFF',
            borderRadius: 9,
            padding: 10,
            borderWidth: 1,
            borderColor: '#A7F3D0',
            gap: 5,
          }}
        >
          <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#047857' }}>
            ✅ 오늘 실행할 일 ({todayPriorityTasks.length}건)
          </Text>
          {todayPriorityTasks.length > 0 ? (
            todayPriorityTasks.slice(0, 5).map((task) => (
              <View
                key={`${task.noteId}_${task.item.id}`}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingVertical: 3,
                }}
              >
                <TouchableOpacity
                  onPress={() => toggleChecklistItem(task.noteId, task.item.id)}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}
                  accessibilityRole="button"
                  accessibilityLabel={`오늘 할 일 완료: ${task.item.text}`}
                >
                  <CheckSquare size={14} color="#059669" />
                  <Text style={{ fontSize: 12, fontWeight: '600', color: '#0F172A' }} numberOfLines={1}>
                    {task.item.text}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => {
                    const target = notes.find((n) => n.id === task.noteId);
                    if (target) openEditNoteEditor(target);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`${task.noteTitle} 원본 메모 열기`}
                >
                  <Text style={{ fontSize: 10.5, fontWeight: '600', color: '#64748B' }}>
                    {task.noteTitle}
                  </Text>
                </TouchableOpacity>
              </View>
            ))
          ) : (
            <Text style={{ fontSize: 11.5, color: '#64748B', lineHeight: 16 }}>
              체크리스트 메모에서 항목의 [📅 오늘] 또는 날짜 버튼을 눌러 예정일을 붙이면 오늘 할 일에 표시됩니다. (항목별 담당자·마감일 수정 가능)
            </Text>
          )}
        </View>

        {/* 4) 앱 둘러보기 (예시 체크리스트 체험 항목을 사용자 오늘 할 일과 분리 표시) */}
        {onboardingTourTasks.length > 0 && (
          <View
            style={{
              backgroundColor: '#FFFBEB',
              borderRadius: 9,
              padding: 10,
              borderWidth: 1,
              borderColor: '#FDE68A',
              gap: 5,
            }}
          >
            <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#B45309' }}>
              🧭 앱 둘러보기 ({onboardingTourTasks.length}건)
            </Text>
            {onboardingTourTasks.map((task) => (
              <View
                key={`${task.noteId}_${task.item.id}`}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingVertical: 3,
                }}
              >
                <TouchableOpacity
                  onPress={() => toggleChecklistItem(task.noteId, task.item.id)}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}
                  accessibilityRole="button"
                  accessibilityLabel={`앱 둘러보기 완료: ${task.item.text}`}
                >
                  <CheckSquare size={14} color="#D97706" />
                  <Text style={{ fontSize: 12, fontWeight: '600', color: '#0F172A' }} numberOfLines={1}>
                    {task.item.text}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => {
                    const target = notes.find((n) => n.id === task.noteId);
                    if (target) openEditNoteEditor(target);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`${task.noteTitle} 원본 메모 열기`}
                >
                  <Text style={{ fontSize: 10.5, fontWeight: '600', color: '#92400E' }}>
                    앱 둘러보기
                  </Text>
                </TouchableOpacity>
              </View>
            ))}
          </View>
        )}

        {/* 숨겨진 온보딩 예시 메모 전용 둘러보기 진입점 */}
        {hideOnboardingSamples && onboardingSampleNotes.length > 0 && (
          <View style={styles.hiddenTourCard}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                <Compass size={14} color="#B45309" />
                <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#92400E' }}>
                  앱 둘러보기 예시 ({onboardingSampleNotes.length}개 숨김)
                </Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <TouchableOpacity
                  style={styles.tourHeaderMiniBtn}
                  onPress={() => (onOpenTourModal ? onOpenTourModal() : setIsTourInlineOpen((v) => !v))}
                  accessibilityRole="button"
                  accessibilityLabel="숨긴 예시 메모 둘러보기 열기"
                >
                  <Text style={styles.tourHeaderMiniText}>둘러보기</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.tourHeaderMiniBtn}
                  onPress={() => updateUiPrefs({ hideOnboardingSamples: false })}
                  accessibilityRole="button"
                  accessibilityLabel={UI_MESSAGES.ONBOARDING_SHOW_SAMPLES}
                >
                  <Text style={styles.tourHeaderMiniText}>목록에 표시</Text>
                </TouchableOpacity>
              </View>
            </View>
            {isTourInlineOpen && (
              <View style={{ gap: 4, marginTop: 6 }}>
                {onboardingSampleNotes.map((sample) => (
                  <TouchableOpacity
                    key={`tour_inline_${sample.id}`}
                    style={styles.tourInlineItem}
                    onPress={() => openEditNoteEditor(sample)}
                    accessibilityRole="button"
                  >
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#0F172A' }} numberOfLines={1}>
                      {getNoteDisplayTitle(sample)}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>
        )}
      </View>
    ) : null;

  return (
    <View style={styles.container}>
      {/* 슬림 상단 유틸리티 바 (개수 + 보기 밀도 + 다중 선택 + 저장한 검색 + 색상 필터 + 정렬) */}
      <View style={styles.topControlSection}>
        <View style={styles.topControlRow}>
          <View style={{ flexShrink: 1 }}>
            <Text style={styles.noteCountText}>
              {useAllBoardsForLiveSearch
                ? '전체 보드 검색 결과 '
                : filters.selectedColor
                ? `${uiPrefs?.colorLabels?.[filters.selectedColor] || NOTE_COLORS[filters.selectedColor]?.name} 메모 `
                : '내 메모 '}
              <Text style={styles.noteCountBold}>
                ({useAllBoardsForLiveSearch ? filteredNotes.length : pinnedUserNotes.length + otherUserNotes.length})
              </Text>
              {!useAllBoardsForLiveSearch && tourSampleNotes.length > 0
                ? ` · 예시 ${tourSampleNotes.length}`
                : ''}
            </Text>
            <Text style={styles.sortMemoryNotice} numberOfLines={1}>
              고정 메모 상단 유지 · {currentBoardLabel} 정렬: {currentSortLabel}
            </Text>
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-start', gap: 5, flexShrink: 1, maxWidth: '100%' }}>
            {!isSearchOpen && (
              <TouchableOpacity
                style={[
                  styles.sortSelectorBtn,
                  (isTodayHubOpen && hasTodayHubContent) && {
                    backgroundColor: '#ECFDF5',
                    borderColor: '#6EE7B7',
                  },
                ]}
                onPress={() => setIsTodayHubOpen((prev) => !prev)}
                accessibilityRole="button"
                accessibilityState={{ expanded: isTodayHubOpen }}
                accessibilityLabel="오늘 복습 및 이어서 작업 열기"
                activeOpacity={0.75}
              >
                <CheckSquare
                  size={12}
                  color={isTodayHubOpen && hasTodayHubContent ? '#059669' : '#475569'}
                />
                <Text
                  style={[
                    styles.sortSelectorText,
                    isTodayHubOpen && hasTodayHubContent && { color: '#047857' },
                  ]}
                >
                  오늘 ({dueFlashcardsSummary.dueCards.length + todayPriorityTasks.length})
                </Text>
              </TouchableOpacity>
            )}

            {!isSearchOpen && (
              <TouchableOpacity
                style={[
                  styles.sortSelectorBtn,
                  (isSmartBoardBarOpen || Boolean(activeSmartBoard)) && {
                    backgroundColor: '#EEF2FF',
                    borderColor: '#818CF8',
                  },
                ]}
                onPress={() => setIsSmartBoardBarOpen((prev) => !prev)}
                accessibilityRole="button"
                accessibilityState={{ expanded: isSmartBoardBarOpen }}
                accessibilityLabel="스마트 보드 열기"
                activeOpacity={0.75}
              >
                <Sparkles size={12} color={activeSmartBoard ? '#4F46E5' : '#475569'} />
                <Text
                  style={[
                    styles.sortSelectorText,
                    (isSmartBoardBarOpen || Boolean(activeSmartBoard)) && { color: '#4338CA' },
                  ]}
                >
                  {activeSmartBoard ? `${activeSmartBoard.icon} ${activeSmartBoard.name}` : '저장한 검색'}
                </Text>
              </TouchableOpacity>
            )}

            {!isSearchOpen && (
              <TouchableOpacity
                style={[
                  styles.sortSelectorBtn,
                  (isColorFilterOpen || Boolean(filters.selectedColor)) && {
                    backgroundColor: '#EFF6FF',
                    borderColor: '#93C5FD',
                  },
                ]}
                onPress={() => setIsColorFilterOpen((prev) => !prev)}
                accessibilityRole="button"
                accessibilityState={{ expanded: isColorFilterOpen }}
                accessibilityLabel="메모 색상 필터 열기"
                activeOpacity={0.75}
              >
                {filters.selectedColor ? (
                  <View
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: 5,
                      backgroundColor: NOTE_COLORS[filters.selectedColor]?.bg || '#FDE047',
                      borderWidth: 1,
                      borderColor: NOTE_COLORS[filters.selectedColor]?.cardBorder || '#CA8A04',
                    }}
                  />
                ) : (
                  <Palette size={12} color="#475569" />
                )}
                <Text
                  style={[
                    styles.sortSelectorText,
                    (isColorFilterOpen || Boolean(filters.selectedColor)) && { color: '#1D4ED8' },
                  ]}
                >
                  {filters.selectedColor
                    ? uiPrefs?.colorLabels?.[filters.selectedColor] || NOTE_COLORS[filters.selectedColor]?.name
                    : '색상'}
                </Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[
                styles.sortSelectorBtn,
                gridDensity === 'compact' && { backgroundColor: '#F1F5F9', borderColor: '#64748B' },
              ]}
              onPress={() =>
                updateUiPrefs({
                  gridDensity: gridDensity === 'compact' ? 'comfortable' : 'compact',
                })
              }
              accessibilityRole="button"
              accessibilityLabel={gridDensity === 'compact' ? '여유 보기로 전환' : '모아 보기로 전환'}
              activeOpacity={0.75}
            >
              <Text style={styles.sortSelectorText}>
                {gridDensity === 'compact'
                  ? UI_MESSAGES.GRID_DENSITY_COMPACT
                  : UI_MESSAGES.GRID_DENSITY_COMFORTABLE}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.sortSelectorBtn,
                isSelectionMode && { backgroundColor: '#0F172A', borderColor: '#0F172A' },
              ]}
              onPress={() => {
                setIsSelectionMode((prev) => !prev);
                setSelectedNoteIds([]);
                setBatchSubPanel('none');
              }}
              accessibilityRole="button"
              accessibilityLabel={isSelectionMode ? '여러 메모 선택 취소' : '여러 메모 선택 시작'}
              activeOpacity={0.75}
            >
              <Text style={[styles.sortSelectorText, isSelectionMode && { color: '#FFFFFF' }]}>
                {isSelectionMode ? UI_MESSAGES.BATCH_SELECT_CANCEL : '선택'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.sortSelectorBtn,
                isSortMenuOpen && { backgroundColor: '#EFF6FF', borderColor: '#93C5FD' },
              ]}
              onPress={() => setIsSortMenuOpen((prev) => !prev)}
              accessibilityRole="button"
              accessibilityState={{ expanded: isSortMenuOpen }}
              accessibilityLabel="메모 정렬 기준 메뉴 열기"
              activeOpacity={0.7}
            >
              <ArrowUpDown size={12} color={isSortMenuOpen ? '#1D4ED8' : '#475569'} />
              <Text style={[styles.sortSelectorText, isSortMenuOpen && { color: '#1D4ED8' }]}>
                {currentSortLabel}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {isSortMenuOpen && (
          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: 6,
              paddingTop: 6,
            }}
          >
            <Text style={{ fontSize: 11, fontWeight: '700', color: '#64748B' }}>정렬 기준:</Text>
            {(
              [
                { id: 'updated', label: '최근 수정순' },
                { id: 'created', label: '최근 작성순' },
                { id: 'title', label: '제목순' },
                { id: 'color', label: '색상순' },
                { id: 'reminder', label: '알림순' },
              ] as Array<{ id: SortOption; label: string }>
            ).map((opt) => {
              const active = (filters.sortBy || 'updated') === opt.id;
              return (
                <TouchableOpacity
                  key={`sort_opt_${opt.id}`}
                  style={[
                    styles.sortSelectorBtn,
                    active && { backgroundColor: '#1D4ED8', borderColor: '#1D4ED8' },
                  ]}
                  onPress={() => {
                    setSortBy(opt.id);
                    setIsSortMenuOpen(false);
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: active, selected: active }}
                  accessibilityLabel={`${opt.label}으로 정렬`}
                >
                  <Text
                    style={[
                      styles.sortSelectorText,
                      active && { color: '#FFFFFF', fontWeight: '800' },
                    ]}
                  >
                    {active ? '✓ ' : ''}{opt.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        {/* 다중 선택 일괄 작업 바 */}
        {isSelectionMode && (
          <View style={styles.batchToolbar}>
            <View style={styles.batchToolbarRow}>
              <Text style={styles.batchCountBadge}>{visibleSelectedNoteIds.length}개 선택됨</Text>
              <TouchableOpacity
                style={styles.batchActionBtn}
                disabled={filteredNotes.length === 0}
                onPress={() =>
                  setSelectedNoteIds(
                    filteredNotes.length > 0 && visibleSelectedNoteIds.length === filteredNotes.length
                      ? []
                      : filteredNotes.map((n) => n.id)
                  )
                }
                accessibilityRole="button"
              >
                <Text style={styles.batchActionBtnText}>
                  {filteredNotes.length > 0 && visibleSelectedNoteIds.length === filteredNotes.length
                    ? '선택 해제'
                    : '전체 선택'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.batchActionBtn}
                disabled={visibleSelectedNoteIds.length === 0}
                onPress={() => setBatchSubPanel((p) => (p === 'board' ? 'none' : 'board'))}
                accessibilityRole="button"
              >
                <Text style={styles.batchActionBtnText}>{UI_MESSAGES.BATCH_MOVE_BOARD}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.batchActionBtn}
                disabled={visibleSelectedNoteIds.length === 0}
                onPress={() => setBatchSubPanel((p) => (p === 'tag' ? 'none' : 'tag'))}
                accessibilityRole="button"
              >
                <Text style={styles.batchActionBtnText}>{UI_MESSAGES.BATCH_ADD_TAG}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.batchActionBtn}
                disabled={visibleSelectedNoteIds.length === 0}
                onPress={() => setBatchSubPanel((p) => (p === 'color' ? 'none' : 'color'))}
                accessibilityRole="button"
              >
                <Text style={styles.batchActionBtnText}>{UI_MESSAGES.BATCH_COLOR_CHANGE}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.batchActionBtn}
                disabled={visibleSelectedNoteIds.length === 0}
                onPress={() =>
                  handleBatchNotes(
                    { isArchived: true },
                    `${visibleSelectedNoteIds.length}개 메모를 보관함으로 이동했습니다.`
                  )
                }
                accessibilityRole="button"
              >
                <Text style={styles.batchActionBtnText}>{UI_MESSAGES.BATCH_ARCHIVE}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.batchActionBtn, { backgroundColor: '#FEF2F2', borderColor: '#FECACA' }]}
                disabled={visibleSelectedNoteIds.length === 0}
                onPress={() =>
                  handleBatchNotes(
                    { isDeleted: true },
                    `${visibleSelectedNoteIds.length}개 메모를 휴지통으로 이동했습니다.`
                  )
                }
                accessibilityRole="button"
              >
                <Text style={[styles.batchActionBtnText, { color: '#DC2626' }]}>
                  {UI_MESSAGES.BATCH_DELETE}
                </Text>
              </TouchableOpacity>
            </View>

            {batchSubPanel === 'board' && visibleSelectedNoteIds.length > 0 && (
              <View style={styles.batchSubRow}>
                {boards
                  .filter((b) => b.id !== 'all')
                  .map((b) => (
                    <TouchableOpacity
                      key={`grid_batch_b_${b.id}`}
                      style={styles.batchActionBtn}
                      onPress={() =>
                        handleBatchNotes(
                          { boardId: b.id, isInbox: false },
                          `${visibleSelectedNoteIds.length}개 메모를 '${b.name}' 보드로 이동했습니다.`
                        )
                      }
                      accessibilityRole="button"
                    >
                      <Text style={styles.batchActionBtnText}>{b.name}</Text>
                    </TouchableOpacity>
                  ))}
              </View>
            )}

            {batchSubPanel === 'tag' && visibleSelectedNoteIds.length > 0 && (
              <View style={styles.batchSubRow}>
                <TextInput
                  style={styles.batchTagInput}
                  placeholder="추가할 태그 입력 (쉼표 구분)"
                  placeholderTextColor="#94A3B8"
                  value={batchTagInput}
                  onChangeText={setBatchTagInput}
                  accessibilityLabel="일괄 추가할 태그 입력"
                />
                <TouchableOpacity
                  style={[styles.batchActionBtn, { backgroundColor: '#0F172A', borderColor: '#0F172A' }]}
                  onPress={() => {
                    const tagsToAdd = batchTagInput
                      .split(',')
                      .map((t) => t.trim().replace(/^#/, ''))
                      .filter(Boolean);
                    if (tagsToAdd.length === 0) return;
                    handleBatchNotes(
                      { addTags: tagsToAdd },
                      `${visibleSelectedNoteIds.length}개 메모에 #${tagsToAdd.join(' #')} 태그를 추가했습니다.`
                    );
                  }}
                  accessibilityRole="button"
                >
                  <Text style={[styles.batchActionBtnText, { color: '#FFFFFF' }]}>태그 적용</Text>
                </TouchableOpacity>
              </View>
            )}

            {batchSubPanel === 'color' && visibleSelectedNoteIds.length > 0 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 6, paddingTop: 4 }}
              >
                {orderedColorKeys.map((cKey) => {
                  const cfg = NOTE_COLORS[cKey];
                  const customLabel = uiPrefs?.colorLabels?.[cKey];
                  return (
                    <TouchableOpacity
                      key={`grid_batch_col_${cKey}`}
                      style={[
                        styles.colorFilterChip,
                        { backgroundColor: cfg.bg, borderColor: cfg.cardBorder },
                      ]}
                      onPress={() => {
                        recordRecentColor(cKey);
                        handleBatchNotes(
                          { color: cKey },
                          `${visibleSelectedNoteIds.length}개 메모 색상을 ${customLabel || cfg.name}(으)로 변경했습니다.`
                        );
                      }}
                      accessibilityRole="button"
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: cfg.text }}>
                        {customLabel || cfg.name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}
          </View>
        )}

        {/* 1-step Undo 배너 (다중 일괄 변경 및 최근 보관) */}
        {(batchUndoState || (lastArchiveUndo && lastArchiveUndo.noteIds.length > 0)) && (
          <View style={styles.batchUndoBanner} accessibilityRole="alert">
            <Text style={styles.batchUndoText}>
              {batchUndoState
                ? batchUndoState.message
                : `최근 ${lastArchiveUndo?.noteIds.length}개 메모가 보관함으로 이동되었습니다.`}
            </Text>
            <TouchableOpacity
              style={styles.batchUndoBtn}
              onPress={() => {
                if (batchUndoState) {
                  undoBatchNoteUpdate(batchUndoState.snapshots);
                  setBatchUndoState(null);
                } else if (lastArchiveUndo) {
                  undoLastArchive();
                }
              }}
              accessibilityRole="button"
              accessibilityLabel="방금 변경 되돌리기"
            >
              <Text style={styles.batchUndoBtnText}>되돌리기</Text>
            </TouchableOpacity>
            {batchUndoState && (
              <TouchableOpacity
                style={styles.batchUndoCloseBtn}
                onPress={() => setBatchUndoState(null)}
                accessibilityRole="button"
                accessibilityLabel="되돌리기 배너 닫기"
              >
                <X size={13} color="#CBD5E1" />
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* 저장한 검색(스마트 보드) + 빠른 수집함 원클릭 바 */}
        {!isSearchOpen && (isSmartBoardBarOpen || Boolean(activeSmartBoard)) && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={[styles.quickColorScroll, { paddingRight: 16, gap: 6 }]}
          >
            <TouchableOpacity
              style={[
                styles.quickColorAllBtn,
                !activeSmartBoardId && styles.quickColorAllBtnActive,
              ]}
              onPress={() => {
                setActiveSmartBoardId(null);
                setIsSmartBoardBarOpen(false);
              }}
              accessibilityRole="button"
              accessibilityLabel="스마트 보드 필터 해제"
            >
              <Text
                style={[
                  styles.quickColorAllText,
                  !activeSmartBoardId && styles.quickColorAllTextActive,
                ]}
              >
                일반 보드
              </Text>
            </TouchableOpacity>
            {smartBoards.map((sb) => {
              const isSelected = activeSmartBoardId === sb.id;
              const isInboxBoard = sb.id === 'smart_unsorted_inbox';
              return (
                <TouchableOpacity
                  key={sb.id}
                  onPress={() => {
                    const nextId = isSelected ? null : sb.id;
                    setActiveSmartBoardId(nextId);
                    if (nextId === 'smart_unsorted_inbox') {
                      setIsSelectionMode(true);
                    }
                  }}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    paddingHorizontal: 10,
                    paddingVertical: 5,
                    borderRadius: 999,
                    backgroundColor: isSelected ? '#4F46E5' : '#EEF2FF',
                    borderWidth: 1,
                    borderColor: isSelected ? '#4338CA' : '#C7D2FE',
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`${sb.name} 스마트 보드`}
                >
                  {isInboxBoard && (
                    <Inbox size={11} color={isSelected ? '#FFFFFF' : '#3730A3'} />
                  )}
                  <Text
                    style={{
                      fontSize: 11.5,
                      fontWeight: '700',
                      color: isSelected ? '#FFFFFF' : '#3730A3',
                    }}
                  >
                    {sb.icon} {sb.name}
                    {isInboxBoard ? ` (${inboxCount})` : ''}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        )}

        {/* 접이식 1-Tap 색상 필터 바 (최근 사용 색상 우선 + 사용자 라벨 지원) */}
        {!isSearchOpen && (isColorFilterOpen || Boolean(filters.selectedColor)) && (
          <View style={{ gap: 6 }}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={[styles.quickColorScroll, { paddingRight: 16 }]}
            >
              <TouchableOpacity
                style={[
                  styles.quickColorAllBtn,
                  !filters.selectedColor && styles.quickColorAllBtnActive,
                ]}
                onPress={() => {
                  setSelectedColor(null);
                  setIsColorFilterOpen(false);
                }}
                accessibilityRole="button"
                accessibilityLabel="모든 색상 보기"
              >
                <Text
                  style={[
                    styles.quickColorAllText,
                    !filters.selectedColor && styles.quickColorAllTextActive,
                  ]}
                >
                  전체
                </Text>
              </TouchableOpacity>
              {orderedColorKeys.map((cKey) => {
                const isSelected = filters.selectedColor === cKey;
                const c = NOTE_COLORS[cKey];
                const customLabel = uiPrefs?.colorLabels?.[cKey];
                return (
                  <TouchableOpacity
                    key={cKey}
                    onPress={() => {
                      if (!isSelected) recordRecentColor(cKey);
                      setSelectedColor(isSelected ? null : cKey);
                    }}
                    style={[
                      customLabel ? styles.colorFilterChip : styles.quickColorDot,
                      { backgroundColor: c.bg, borderColor: c.cardBorder },
                      isSelected && styles.quickColorDotSelected,
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={`${c.name} 색상 필터`}
                    hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
                  >
                    {customLabel ? (
                      <Text style={{ fontSize: 10.5, fontWeight: '800', color: c.text }}>
                        {customLabel}
                      </Text>
                    ) : isSelected ? (
                      <View style={[styles.quickColorDotInner, { backgroundColor: c.text }]} />
                    ) : null}
                  </TouchableOpacity>
                );
              })}
              <TouchableOpacity
                style={styles.quickColorAllBtn}
                onPress={() => {
                  const target = filters.selectedColor || orderedColorKeys[0] || 'yellow';
                  setEditingColorLabelId(target);
                  setEditingColorLabelText(uiPrefs?.colorLabels?.[target] || '');
                  setIsColorLabelEditorOpen((v) => !v);
                }}
                accessibilityRole="button"
                accessibilityLabel="색상 라벨 이름 편집"
              >
                <Text style={styles.quickColorAllText}>
                  {isColorLabelEditorOpen ? '라벨 닫기' : '라벨 편집'}
                </Text>
              </TouchableOpacity>
            </ScrollView>

            {isColorLabelEditorOpen && (
              <View style={styles.batchSubRow}>
                <Text style={{ fontSize: 11, fontWeight: '700', color: '#475569' }}>
                  {NOTE_COLORS[editingColorLabelId]?.name}:
                </Text>
                <TextInput
                  style={styles.batchTagInput}
                  placeholder={UI_MESSAGES.COLOR_LABEL_PLACEHOLDER}
                  placeholderTextColor="#94A3B8"
                  value={editingColorLabelText}
                  onChangeText={setEditingColorLabelText}
                  accessibilityLabel="색상 라벨 텍스트 입력"
                />
                <TouchableOpacity
                  style={[styles.batchActionBtn, { backgroundColor: '#0F172A', borderColor: '#0F172A' }]}
                  onPress={() => {
                    updateColorLabel(editingColorLabelId, editingColorLabelText);
                    setIsColorLabelEditorOpen(false);
                  }}
                  accessibilityRole="button"
                >
                  <Text style={[styles.batchActionBtnText, { color: '#FFFFFF' }]}>저장</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        )}

        {/* 검색창이 닫혀 있을 때만 활성 검색어 배너 표시 */}
        {!isSearchOpen && filters.searchQuery.trim() ? (
          <View style={styles.searchBannerRow}>
            <View style={styles.searchBadge}>
              <Text style={styles.searchBadgeText}>
                검색: "{filters.searchQuery}" ({filteredNotes.length}개 일치)
              </Text>
            </View>
            <TouchableOpacity
              style={styles.searchClearBtn}
              onPress={() => setSearchQuery('')}
              accessibilityRole="button"
              accessibilityLabel="검색어 초기화"
            >
              <X size={13} color="#64748B" />
              <Text style={styles.searchClearBtnText}>초기화</Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </View>

      {virtualNoteRows.length === 0 ? (
        <ScrollView
          style={styles.scrollArea}
          contentContainerStyle={[
            styles.scrollContent,
            gridDensity === 'compact' && { paddingHorizontal: 8, paddingTop: 6 },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {renderEmptyOrErrorSection()}
          {todayHubSection}
        </ScrollView>
      ) : (
        <FlatList
          ref={flatListRef}
          data={virtualNoteRows}
          keyExtractor={(item) => item.id}
          renderItem={renderVirtualNoteRow}
          ListFooterComponent={todayHubSection}
          style={styles.scrollArea}
          contentContainerStyle={[
            styles.scrollContent,
            gridDensity === 'compact' && { paddingHorizontal: 8, paddingTop: 6 },
          ]}
          showsVerticalScrollIndicator={false}
          initialNumToRender={12}
          maxToRenderPerBatch={10}
          windowSize={7}
          removeClippedSubviews={Platform.OS === 'android'}
          keyboardShouldPersistTaps="handled"
          viewabilityConfig={viewabilityConfigRef.current}
          onViewableItemsChanged={onViewableItemsChangedRef.current}
          onScroll={(e) => {
            const offsetY = Math.max(0, e.nativeEvent.contentOffset.y);
            savedGridScrollOffsets[activeBoardId || 'all'] = offsetY;
          }}
          scrollEventThrottle={64}
          onScrollToIndexFailed={(info) => {
            flatListRef.current?.scrollToOffset?.({
              offset: Math.max(0, info.averageItemLength * info.index),
              animated: false,
            });
          }}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  topControlSection: {
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    paddingHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 8,
    gap: 8,
  },
  topControlRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  noteCountText: {
    fontSize: 12.5,
    color: '#64748B',
    fontWeight: '500',
  },
  noteCountBold: {
    fontWeight: '700',
    color: '#0F172A',
  },
  layoutToggleGroup: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: 8,
    padding: 2,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  layoutToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  layoutToggleBtnActive: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 1,
  },
  layoutToggleText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#94A3B8',
  },
  layoutToggleTextActive: {
    color: '#0F172A',
  },
  quickColorScroll: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 2,
  },
  quickColorAllBtn: {
    paddingHorizontal: 10,
    paddingVertical: 3.5,
    borderRadius: 12,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  quickColorAllBtnActive: {
    backgroundColor: '#0F172A',
    borderColor: '#0F172A',
  },
  quickColorAllText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
  },
  quickColorAllTextActive: {
    color: '#FFFFFF',
  },
  quickColorDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickColorDotSelected: {
    transform: [{ scale: 1.15 }],
    borderColor: '#0F172A',
  },
  quickColorDotInner: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  scrollArea: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 140,
  },
  section: {
    marginBottom: 16,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
    paddingHorizontal: 4,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#64748B',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  gridRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 10,
  },
  gridCol: {
    flex: 1,
  },
  listContainer: {
    gap: 8,
  },
  listItemCard: {
    flexDirection: 'column',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 1,
  },
  listItemTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
  },
  listRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingRight: 10,
    paddingLeft: 4,
    flexShrink: 0,
  },
  listActionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 5,
    borderRadius: 7,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  listActionChipActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#93C5FD',
  },
  listActionChipPinned: {
    backgroundColor: '#FFF1F2',
    borderColor: '#FECDD3',
  },
  listActionChipText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#475569',
  },
  listBoardPickerBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: '#F8FAFC',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  listBoardPickerLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
  },
  listBoardChip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 7,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  listBoardChipActive: {
    backgroundColor: '#0F172A',
    borderColor: '#0F172A',
  },
  listBoardChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#334155',
  },
  listBoardChipTextActive: {
    color: '#FFFFFF',
  },
  listColorBar: {
    width: 6,
    alignSelf: 'stretch',
  },
  listItemBody: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 3,
  },
  listTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  listTitleText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
    flex: 1,
  },
  listSnippetText: {
    fontSize: 12,
    color: '#64748B',
    lineHeight: 16,
  },
  listMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  listBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  listBadgeText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#475569',
  },
  listDateText: {
    fontSize: 10.5,
    color: '#94A3B8',
    marginLeft: 'auto',
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    paddingBottom: 80,
  },
  emptyIconBg: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#FEF9C3',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
    shadowColor: '#CA8A04',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 3,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1E293B',
    marginBottom: 8,
  },
  emptySubtitle: {
    fontSize: 13.5,
    color: '#64748B',
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 20,
  },
  emptyCreateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#0F172A',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 5,
    elevation: 4,
  },
  emptyCreateBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
  searchBannerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#EFF6FF',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginTop: 8,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  searchBadge: {
    flex: 1,
  },
  searchBadgeText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#1D4ED8',
  },
  searchClearBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#DBEAFE',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    ...Platform.select({
      web: {
        cursor: 'pointer',
      },
    }),
  },
  searchClearBtnText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#1E40AF',
  },
  listPinTouchArea: {
    padding: 3,
    marginLeft: 6,
  },
  sortSelectorBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...Platform.select({
      web: {
        cursor: 'pointer',
      },
    }),
  },
  sortSelectorText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  selectCheckbox: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: '#64748B',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 10,
  },
  selectCheckboxActive: {
    backgroundColor: '#2563EB',
    borderColor: '#2563EB',
  },
  sampleMiniBadge: {
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 5,
    paddingHorizontal: 5,
    paddingVertical: 1,
    marginLeft: 6,
  },
  sampleMiniBadgeText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#B45309',
  },
  searchMatchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  matchLocationBadge: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 4,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  matchLocationText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#1D4ED8',
  },
  sectionSubNotice: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#64748B',
    marginLeft: 4,
  },
  tourSectionHeader: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
    marginBottom: 8,
  },
  tourHeaderMiniBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#F59E0B',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  tourHeaderMiniText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#B45309',
  },
  hiddenTourCard: {
    backgroundColor: '#FFFBEB',
    borderRadius: 9,
    padding: 9,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  tourInlineItem: {
    backgroundColor: '#FFFFFF',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  gridCardSelectedFrame: {
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#2563EB',
    backgroundColor: '#EFF6FF',
    padding: 3,
  },
  gridSelectStrip: {
    backgroundColor: '#F1F5F9',
    borderRadius: 6,
    paddingVertical: 4,
    paddingHorizontal: 8,
    marginBottom: 4,
    alignItems: 'center',
  },
  gridSelectStripActive: {
    backgroundColor: '#2563EB',
  },
  gridSearchChipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 4,
    paddingHorizontal: 2,
  },
  gridSearchSnippet: {
    flex: 1,
    fontSize: 10.5,
    color: '#475569',
  },
  sortMemoryNotice: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#64748B',
    marginTop: 1,
  },
  batchToolbar: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    padding: 8,
    gap: 6,
  },
  batchToolbarRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 5,
  },
  batchCountBadge: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#1E293B',
    marginRight: 4,
  },
  batchActionBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 7,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  batchActionBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#334155',
  },
  batchSubRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 5,
  },
  batchTagInput: {
    flex: 1,
    minWidth: 140,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 7,
    paddingHorizontal: 9,
    paddingVertical: 5,
    fontSize: 11.5,
    color: '#0F172A',
  },
  colorFilterChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  batchUndoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#0F172A',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  batchUndoText: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  batchUndoBtn: {
    backgroundColor: '#3B82F6',
    borderRadius: 6,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  batchUndoBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  batchUndoCloseBtn: {
    padding: 3,
  },
});
