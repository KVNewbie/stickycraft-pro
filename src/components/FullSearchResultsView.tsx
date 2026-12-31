import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  FlatList,
  ScrollView,
  StyleSheet,
  NativeSyntheticEvent,
  NativeScrollEvent,
} from 'react-native';
import {
  ArrowLeft,
  Search,
  X,
  FileText,
  StickyNote,
  BookOpen,
  MessageSquare,
  ChevronRight,
  Lock,
  AlertTriangle,
  Sparkles,
  Plus,
  RotateCcw,
  Pencil,
  Inbox,
} from 'lucide-react-native';
import { BatchNoteUndoSnapshot, SearchResultCategory, useNoteStore } from '../store/useNoteStore';
import { NOTE_COLORS } from '../constants/colors';
import { UI_MESSAGES } from '../constants/uiMessages';
import { NoteColorId, SmartBoardQuery } from '../types/note';
import {
  buildUnifiedSearchMatches,
  countMatchesByCategory,
  filterNotesBySmartBoard,
  findNoteSearchMatchDetails,
  getNoteDisplayTitle,
  IndexedSearchMatch,
  isOnboardingSampleNote,
  splitHighlightSegments,
} from '../utils/unifiedSearch';
import { getEffectiveLockState, getPrimaryPdfSourceLink } from '../utils/pdfSourceLink';
import { markSearchFocusRestore } from '../utils/searchFocus';
import { useWebEscapeKey } from '../utils/useWebEscapeKey';
import {
  collectOpenTasksByAssignee,
  collectUndatedOpenTasks,
} from '../utils/knowledgeWorkflow';

const CATEGORY_TABS: Array<{
  id: SearchResultCategory;
  label: string;
}> = [
  { id: 'all', label: '전체' },
  { id: 'memo', label: '메모' },
  { id: 'pdf_text', label: 'PDF 본문' },
  { id: 'excerpt', label: '발췌' },
  { id: 'annotation', label: '주석' },
];

const CATEGORY_BADGE_META: Record<
  Exclude<SearchResultCategory, 'all'>,
  { label: string; bg: string; color: string; border: string }
> = {
  memo: { label: '메모', bg: '#FEF9C3', color: '#854D0E', border: '#FDE047' },
  pdf_text: { label: 'PDF 본문', bg: '#EFF6FF', color: '#1D4ED8', border: '#BFDBFE' },
  excerpt: { label: '발췌', bg: '#EEF2FF', color: '#4338CA', border: '#C7D2FE' },
  annotation: { label: '주석', bg: '#F5F3FF', color: '#6D28D9', border: '#DDD6FE' },
};

function describeSmartBoardDraft(
  q: SmartBoardQuery,
  boards: Array<{ id: string; name: string }>
): string {
  const parts: string[] = [];
  if (q.searchQuery?.trim()) parts.push(`검색어 "${q.searchQuery.trim()}"`);
  if (q.boardId && q.boardId !== 'all') {
    const bName = boards.find((b) => b.id === q.boardId)?.name || q.boardId;
    parts.push(`보드: ${bName}`);
  }
  if (q.color) {
    const cLabel = NOTE_COLORS[q.color]?.name || q.color;
    parts.push(`색상: ${cLabel}`);
  }
  if (q.tags && q.tags.length > 0) parts.push(`태그: #${q.tags.join(' #')}`);
  if (q.onlyPinned) parts.push('고정 메모');
  if (q.onlyHasImages) parts.push('사진 포함');
  if (q.onlyChecklist) parts.push('체크리스트');
  if (q.includeArchived) parts.push('보관함 포함');
  if (q.hasUncompletedChecklist) parts.push('미완료 할 일');
  if (q.onlyWithExcerpts) parts.push('발췌 포함');
  if (q.unreviewedImportantExcerptsOnly) parts.push('중요 미복습 발췌');
  if (q.hasUnresolvedQuestionsOnly) parts.push('미해결 질문');
  if (q.untaggedOnly) parts.push('태그 없는 메모');
  if (q.inboxOnly) parts.push('정리 안 된 수집함');
  if (q.recentPdfDays) parts.push(`최근 ${q.recentPdfDays}일 PDF`);
  return parts.length > 0 ? parts.join(' · ') : '모든 활성 메모';
}

export const FullSearchResultsView: React.FC = () => {
  const notes = useNoteStore((s) => s.notes);
  const boards = useNoteStore((s) => s.boards);
  const activeBoardId = useNoteStore((s) => s.activeBoardId);
  const filters = useNoteStore((s) => s.filters);
  const activeEditorType = useNoteStore((s) => s.activeEditorType);
  const activeImageModalUri = useNoteStore((s) => s.activeImageModalUri);
  const isLockModalOpen = useNoteStore((s) => s.isLockModalOpen);
  const isTrashModalOpen = useNoteStore((s) => s.isTrashModalOpen);
  const isReminderModalOpen = useNoteStore((s) => s.isReminderModalOpen);
  const isWidgetModalOpen = useNoteStore((s) => s.isWidgetModalOpen);
  const isDeviceSyncModalOpen = useNoteStore((s) => s.isDeviceSyncModalOpen);
  const searchCategoryFilter = useNoteStore((s) => s.searchCategoryFilter);
  const searchScrollOffset = useNoteStore((s) => s.searchScrollOffset);
  const smartBoards = useNoteStore((s) => s.smartBoards);
  const activeSmartBoardId = useNoteStore((s) => s.activeSmartBoardId);
  const setActiveSmartBoardId = useNoteStore((s) => s.setActiveSmartBoardId);
  const saveSmartBoard = useNoteStore((s) => s.saveSmartBoard);
  const updateSmartBoard = useNoteStore((s) => s.updateSmartBoard);
  const deleteSmartBoard = useNoteStore((s) => s.deleteSmartBoard);
  const setSearchQuery = useNoteStore((s) => s.setSearchQuery);
  const setSearchCategoryFilter = useNoteStore((s) => s.setSearchCategoryFilter);
  const setSearchScrollOffset = useNoteStore((s) => s.setSearchScrollOffset);
  const setIsFullSearchOpen = useNoteStore((s) => s.setIsFullSearchOpen);
  const openEditNoteEditor = useNoteStore((s) => s.openEditNoteEditor);
  const openPdfNoteAtPage = useNoteStore((s) => s.openPdfNoteAtPage);
  const openPdfSourceLink = useNoteStore((s) => s.openPdfSourceLink);
  const uiPrefs = useNoteStore((s) => s.uiPrefs);
  const updateUiPrefs = useNoteStore((s) => s.updateUiPrefs);
  const recordRecentSearchQuery = useNoteStore((s) => s.recordRecentSearchQuery);
  const removeRecentSearchQuery = useNoteStore((s) => s.removeRecentSearchQuery);
  const clearRecentSearchQueries = useNoteStore((s) => s.clearRecentSearchQueries);
  const scopeToCurrentBoard = useNoteStore((s) => s.searchScopeToCurrentBoard);
  const setScopeToCurrentBoard = useNoteStore((s) => s.setSearchScopeToCurrentBoard);
  const includeArchivedInSearch = useNoteStore((s) => s.searchIncludeArchived);
  const setIncludeArchivedInSearch = useNoteStore((s) => s.setSearchIncludeArchived);
  const resetFilters = useNoteStore((s) => s.resetFilters);
  const batchUpdateNotes = useNoteStore((s) => s.batchUpdateNotes);
  const undoBatchNoteUpdate = useNoteStore((s) => s.undoBatchNoteUpdate);

  const [taskPanelMode, setTaskPanelMode] = useState<'none' | 'assignee' | 'undated' | 'inbox'>('none');

  // 저장한 검색(스마트 보드) 생성/편집 상태 및 실시간 일치 개수 미리보기
  const [isSavedSearchFormOpen, setIsSavedSearchFormOpen] = useState(false);
  const [editingSmartBoardId, setEditingSmartBoardId] = useState<string | null>(null);
  const [draftSbName, setDraftSbName] = useState('');
  const [draftSbQueryText, setDraftSbQueryText] = useState('');
  const [draftSbBoardId, setDraftSbBoardId] = useState<string>('all');
  const [draftSbTagsInput, setDraftSbTagsInput] = useState('');
  const [draftSbColor, setDraftSbColor] = useState<NoteColorId | undefined>(undefined);
  const [draftSbOnlyPinned, setDraftSbOnlyPinned] = useState(false);
  const [draftSbOnlyImages, setDraftSbOnlyImages] = useState(false);
  const [draftSbOnlyChecklist, setDraftSbOnlyChecklist] = useState(false);
  const [draftSbIncludeArchived, setDraftSbIncludeArchived] = useState(false);
  const [draftSbUncompletedChecklist, setDraftSbUncompletedChecklist] = useState(false);
  const [draftSbOnlyExcerpts, setDraftSbOnlyExcerpts] = useState(false);
  const [draftSbUnreviewedExcerpts, setDraftSbUnreviewedExcerpts] = useState(false);
  const [draftSbUnresolvedQuestions, setDraftSbUnresolvedQuestions] = useState(false);
  const [draftSbUntaggedOnly, setDraftSbUntaggedOnly] = useState(false);
  const [draftSbInboxOnly, setDraftSbInboxOnly] = useState(false);
  const [draftSbRecentPdf, setDraftSbRecentPdf] = useState(false);

  // 빠른 수집함(Quick Inbox) 다중 선택 일괄 정리 + 1단계 실행 취소
  const [selectedInboxIds, setSelectedInboxIds] = useState<string[]>([]);
  const [inboxTargetBoardId, setInboxTargetBoardId] = useState<string>(
    boards.find((b) => b.id !== 'all')?.id || 'ideas'
  );
  const [inboxTagInput, setInboxTagInput] = useState('');
  const [inboxFeedback, setInboxFeedback] = useState<{
    message: string;
    undoSnapshots?: BatchNoteUndoSnapshot[];
  } | null>(null);

  const tasksByAssignee = useMemo(() => collectOpenTasksByAssignee(notes), [notes]);
  const undatedTasks = useMemo(() => collectUndatedOpenTasks(notes), [notes]);
  const inboxNotes = useMemo(
    () =>
      notes.filter(
        (n) =>
          !n.isDeleted &&
          !n.isArchived &&
          filterNotesBySmartBoard([n], { inboxOnly: true }).length > 0
      ),
    [notes]
  );
  const recentQueries = uiPrefs?.recentSearchQueries || [];
  const hideOnboardingSamples = Boolean(uiPrefs?.hideOnboardingSamples);

  const listRef = useRef<FlatList<IndexedSearchMatch>>(null);
  const lastScrollYRef = useRef<number>(searchScrollOffset);

  const activeSmartBoard = useMemo(
    () => smartBoards.find((sb) => sb.id === activeSmartBoardId) || null,
    [smartBoards, activeSmartBoardId]
  );

  const currentBoardName = useMemo(() => {
    const found = boards.find((b) => b.id === activeBoardId);
    return found ? found.name : '전체 보드';
  }, [boards, activeBoardId]);

  const draftSmartBoardQuery = useMemo<SmartBoardQuery>(() => {
    const parsedTags = draftSbTagsInput
      .split(',')
      .map((t) => t.trim().replace(/^#/, ''))
      .filter(Boolean);
    return {
      ...(draftSbQueryText.trim() ? { searchQuery: draftSbQueryText.trim() } : {}),
      ...(draftSbBoardId !== 'all' ? { boardId: draftSbBoardId } : {}),
      ...(draftSbColor ? { color: draftSbColor } : {}),
      ...(parsedTags.length > 0 ? { tags: parsedTags } : {}),
      ...(draftSbOnlyPinned ? { onlyPinned: true } : {}),
      ...(draftSbOnlyImages ? { onlyHasImages: true } : {}),
      ...(draftSbOnlyChecklist ? { onlyChecklist: true } : {}),
      ...(draftSbIncludeArchived ? { includeArchived: true } : {}),
      ...(draftSbUncompletedChecklist ? { hasUncompletedChecklist: true } : {}),
      ...(draftSbOnlyExcerpts ? { onlyWithExcerpts: true } : {}),
      ...(draftSbUnreviewedExcerpts ? { unreviewedImportantExcerptsOnly: true } : {}),
      ...(draftSbUnresolvedQuestions ? { hasUnresolvedQuestionsOnly: true } : {}),
      ...(draftSbUntaggedOnly ? { untaggedOnly: true } : {}),
      ...(draftSbInboxOnly ? { inboxOnly: true } : {}),
      ...(draftSbRecentPdf ? { recentPdfDays: 7, unreviewedPdfOnly: true } : {}),
    };
  }, [
    draftSbQueryText,
    draftSbBoardId,
    draftSbColor,
    draftSbTagsInput,
    draftSbOnlyPinned,
    draftSbOnlyImages,
    draftSbOnlyChecklist,
    draftSbIncludeArchived,
    draftSbUncompletedChecklist,
    draftSbOnlyExcerpts,
    draftSbUnreviewedExcerpts,
    draftSbUnresolvedQuestions,
    draftSbUntaggedOnly,
    draftSbInboxOnly,
    draftSbRecentPdf,
  ]);

  const draftPreviewMatches = useMemo(
    () => filterNotesBySmartBoard(notes, draftSmartBoardQuery),
    [notes, draftSmartBoardQuery]
  );

  const openSavedSearchCreate = () => {
    setEditingSmartBoardId(null);
    const trimmed = filters.searchQuery.trim();
    setDraftSbName(trimmed ? `🔍 ${trimmed}` : '');
    setDraftSbQueryText(trimmed);
    setDraftSbBoardId(scopeToCurrentBoard && activeBoardId !== 'all' ? activeBoardId : 'all');
    setDraftSbColor(filters.selectedColor || undefined);
    setDraftSbTagsInput(filters.selectedTag || '');
    setDraftSbOnlyPinned(Boolean(filters.onlyPinned));
    setDraftSbOnlyImages(Boolean(filters.onlyHasImages));
    setDraftSbOnlyChecklist(Boolean(filters.onlyChecklist));
    setDraftSbIncludeArchived(includeArchivedInSearch);
    setDraftSbUncompletedChecklist(false);
    setDraftSbOnlyExcerpts(false);
    setDraftSbUnreviewedExcerpts(false);
    setDraftSbUnresolvedQuestions(false);
    setDraftSbUntaggedOnly(false);
    setDraftSbInboxOnly(false);
    setDraftSbRecentPdf(false);
    setIsSavedSearchFormOpen(true);
  };

  const openSavedSearchEdit = (sb: (typeof smartBoards)[number]) => {
    setEditingSmartBoardId(sb.id);
    setDraftSbName(sb.name);
    setDraftSbQueryText(sb.query.searchQuery || '');
    setDraftSbBoardId(sb.query.boardId || 'all');
    setDraftSbColor(sb.query.color || undefined);
    setDraftSbTagsInput((sb.query.tags || []).join(', '));
    setDraftSbOnlyPinned(Boolean(sb.query.onlyPinned));
    setDraftSbOnlyImages(Boolean(sb.query.onlyHasImages));
    setDraftSbOnlyChecklist(Boolean(sb.query.onlyChecklist));
    setDraftSbIncludeArchived(Boolean(sb.query.includeArchived));
    setDraftSbUncompletedChecklist(Boolean(sb.query.hasUncompletedChecklist));
    setDraftSbOnlyExcerpts(Boolean(sb.query.onlyWithExcerpts));
    setDraftSbUnreviewedExcerpts(Boolean(sb.query.unreviewedImportantExcerptsOnly));
    setDraftSbUnresolvedQuestions(Boolean(sb.query.hasUnresolvedQuestionsOnly));
    setDraftSbUntaggedOnly(Boolean(sb.query.untaggedOnly));
    setDraftSbInboxOnly(Boolean(sb.query.inboxOnly));
    setDraftSbRecentPdf(Boolean(sb.query.recentPdfDays));
    setIsSavedSearchFormOpen(true);
  };

  const handleSaveSmartBoardDraft = () => {
    const finalName = draftSbName.trim() || (draftSbQueryText.trim() ? `🔍 ${draftSbQueryText.trim()}` : '새 저장한 검색');
    const summaryDesc = describeSmartBoardDraft(draftSmartBoardQuery, boards);
    if (editingSmartBoardId) {
      updateSmartBoard(editingSmartBoardId, finalName, draftSmartBoardQuery, summaryDesc);
    } else {
      saveSmartBoard(finalName, draftSmartBoardQuery, summaryDesc);
    }
    setIsSavedSearchFormOpen(false);
    setEditingSmartBoardId(null);
  };

  const allMatches = useMemo(() => {
    const effectiveBoardId =
      scopeToCurrentBoard && activeBoardId !== 'all' ? activeBoardId : 'all';
    const matchesFacetFilters = (m: IndexedSearchMatch): boolean => {
      const n = m.note;
      if (filters.selectedTag && (!n.tags || !n.tags.includes(filters.selectedTag))) return false;
      if (filters.selectedColor && n.color !== filters.selectedColor) return false;
      if (filters.onlyPinned && !n.isPinned) return false;
      if (filters.onlyHasImages && (!n.images || n.images.length === 0)) return false;
      if (filters.onlyChecklist && (!n.checklist || n.checklist.length === 0)) return false;
      return true;
    };
    const effectiveIncludeArchived =
      includeArchivedInSearch || Boolean(activeSmartBoard?.query.includeArchived);
    if (filters.searchQuery.trim()) {
      return buildUnifiedSearchMatches(notes, filters.searchQuery, {
        boardId: effectiveBoardId,
        includeArchived: effectiveIncludeArchived,
        includeOnboardingSamples: !hideOnboardingSamples,
        smartBoardQuery: activeSmartBoard?.query || null,
      }).filter(matchesFacetFilters);
    }
    if (activeSmartBoard) {
      const matchedNotes = filterNotesBySmartBoard(notes, activeSmartBoard).filter(
        (n) =>
          (effectiveIncludeArchived || !n.isArchived) &&
          (!hideOnboardingSamples || !isOnboardingSampleNote(n)) &&
          (effectiveBoardId === 'all' || n.boardId === effectiveBoardId)
      );
      return matchedNotes
        .map((n): IndexedSearchMatch => {
          const primary = getPrimaryPdfSourceLink(n);
          const isPdf =
            n.noteType === 'pdf' ||
            Boolean(n.pdfPages && n.pdfPages.length > 0) ||
            Boolean(n.pdfName);
          const effLock = getEffectiveLockState(notes, n);
          return {
            key: `smart_${activeSmartBoard.id}_${n.id}`,
            note: n,
            category: primary ? 'excerpt' : isPdf ? 'pdf_text' : 'memo',
            field: 'title',
            matchLocationLabel: primary ? '발췌' : isPdf ? 'PDF' : '본문',
            isOnboardingSample: isOnboardingSampleNote(n),
            documentName: effLock.isProtected ? '비밀번호로 보호된 메모' : getNoteDisplayTitle(n),
            snippet:
              effLock.isProtected
                ? effLock.reason === 'source_pdf'
                  ? '🔒 잠긴 PDF에서 발췌된 메모'
                  : '🔒 비밀번호로 보호된 메모'
                : (n.content || activeSmartBoard.description || '').slice(0, 110),
            pageNumber: isPdf ? n.lastReadPage || 1 : primary?.fallbackPageNumber,
            isLocked: Boolean(effLock.isProtected),
            sourceLink: primary,
            score: 800,
          };
        })
        .filter(matchesFacetFilters);
    }
    return [];
  }, [
    notes,
    filters.searchQuery,
    filters.selectedTag,
    filters.selectedColor,
    filters.onlyPinned,
    filters.onlyHasImages,
    filters.onlyChecklist,
    scopeToCurrentBoard,
    activeBoardId,
    includeArchivedInSearch,
    hideOnboardingSamples,
    activeSmartBoard,
  ]);

  const counts = useMemo(() => countMatchesByCategory(allMatches), [allMatches]);

  const visibleMatches = useMemo(() => {
    if (searchCategoryFilter === 'all') return allMatches;
    return allMatches.filter((m) => m.category === searchCategoryFilter);
  }, [allMatches, searchCategoryFilter]);

  const uniqueDocCount = useMemo(
    () => new Set(visibleMatches.map((m) => m.note.id)).size,
    [visibleMatches]
  );

  const boardNameMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const b of boards) map[b.id] = b.name;
    return map;
  }, [boards]);

  const closeFullSearch = useCallback(() => {
    markSearchFocusRestore();
    setIsFullSearchOpen(false);
  }, [setIsFullSearchOpen]);

  useWebEscapeKey(
    !(
      activeEditorType ||
      activeImageModalUri ||
      isLockModalOpen ||
      isTrashModalOpen ||
      isReminderModalOpen ||
      isWidgetModalOpen ||
      isDeviceSyncModalOpen
    ),
    closeFullSearch,
    { priority: 0 }
  );

  // 에디터/PDF에서 뒤로 돌아오거나 전체 결과 화면 마운트 시 마지막 스크롤 위치 복원
  useEffect(() => {
    if (activeEditorType === null && searchScrollOffset > 0) {
      const timer = setTimeout(() => {
        listRef.current?.scrollToOffset?.({
          offset: searchScrollOffset,
          animated: false,
        });
      }, 40);
      return () => clearTimeout(timer);
    }
  }, [activeEditorType, searchScrollOffset]);

  const handleScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = Math.max(0, e.nativeEvent.contentOffset.y);
    lastScrollYRef.current = y;
  };

  const handleScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = Math.max(0, e.nativeEvent.contentOffset.y);
    lastScrollYRef.current = y;
    setSearchScrollOffset(y);
  };

  const handleOpenMatch = (match: IndexedSearchMatch) => {
    const q = filters.searchQuery.trim();
    if (q) recordRecentSearchQuery(q);
    // 열기 전에 현재 스크롤 위치 저장 -> 뒤로 가기 시 복원
    setSearchScrollOffset(lastScrollYRef.current);
    const { note, pageNumber } = match;
    const isPdf =
      note.noteType === 'pdf' ||
      Boolean(note.pdfPages && note.pdfPages.length > 0) ||
      Boolean(note.pdfName);

    if (isPdf) {
      openPdfNoteAtPage(note, pageNumber || note.lastReadPage || 1, q);
    } else {
      openEditNoteEditor(note);
    }
  };

  const handleClearAll = () => {
    resetFilters();
    setSearchCategoryFilter('all');
    setSearchScrollOffset(0);
  };

  const renderCategoryIcon = (cat: Exclude<SearchResultCategory, 'all'>) => {
    if (cat === 'pdf_text') return <FileText size={12} color="#1D4ED8" />;
    if (cat === 'excerpt') return <BookOpen size={12} color="#4338CA" />;
    if (cat === 'annotation') return <MessageSquare size={12} color="#6D28D9" />;
    return <StickyNote size={12} color="#854D0E" />;
  };

  const renderItem = ({ item }: { item: IndexedSearchMatch }) => {
    const colorCfg = NOTE_COLORS[item.note.color] || NOTE_COLORS.yellow;
    const badge = CATEGORY_BADGE_META[item.category];
    const primaryLink = item.sourceLink || getPrimaryPdfSourceLink(item.note);
    const displayTitle = item.isLocked
      ? '비밀번호로 보호된 메모'
      : getNoteDisplayTitle(item.note);
    const detail =
      !item.matchLocationLabel && filters.searchQuery.trim()
        ? findNoteSearchMatchDetails(notes, item.note, filters.searchQuery)
        : null;
    const locationBadge = item.matchLocationLabel || detail?.matchLocation;
    const resolvedSnippet = item.snippet || detail?.snippet || '';
    const segments = splitHighlightSegments(resolvedSnippet, filters.searchQuery);
    const boardName =
      item.note.boardId && item.note.boardId !== 'all'
        ? boardNameMap[item.note.boardId] || undefined
        : undefined;
    const updatedDateLabel = (() => {
      const ts = item.note.updatedAt || item.note.createdAt;
      if (!ts || !Number.isFinite(ts)) return '';
      const d = new Date(ts);
      if (Number.isNaN(d.getTime())) return '';
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    })();

    return (
      <View style={styles.resultCard}>
        <View style={[styles.colorStripe, { backgroundColor: colorCfg.cardBorder }]} />
        <View style={styles.resultBody}>
          <TouchableOpacity
            onPress={() => handleOpenMatch(item)}
            accessibilityRole="button"
            accessibilityLabel={`${displayTitle}${
              item.pageNumber ? ` ${item.pageNumber}쪽` : ''
            } 검색 결과 열기`}
            activeOpacity={0.75}
            style={{ gap: 5 }}
          >
            <View style={styles.resultHeaderRow}>
              <View
                style={[
                  styles.catBadge,
                  { backgroundColor: badge.bg, borderColor: badge.border },
                ]}
              >
                {renderCategoryIcon(item.category)}
                <Text style={[styles.catBadgeText, { color: badge.color }]}>
                  {badge.label}
                </Text>
              </View>

              {locationBadge && (
                <View style={styles.matchLocPill}>
                  <Text style={styles.matchLocPillText}>{locationBadge}</Text>
                </View>
              )}

              {item.isLocked && (
                <View style={styles.lockMiniPill}>
                  <Lock size={10} color="#DC2626" />
                  <Text style={styles.lockMiniPillText}>잠금</Text>
                </View>
              )}

              {typeof item.pageNumber === 'number' && !item.isLocked && (
                <View style={styles.pagePill}>
                  <Text style={styles.pagePillText}>P.{item.pageNumber}쪽</Text>
                </View>
              )}

              {item.isOnboardingSample && (
                <View style={styles.sampleMiniPill}>
                  <Text style={styles.sampleMiniPillText}>{UI_MESSAGES.ONBOARDING_SAMPLE_BADGE}</Text>
                </View>
              )}

              <Text style={styles.docTitle} numberOfLines={1}>
                {displayTitle}
              </Text>
            </View>

            <Text style={styles.snippetText} numberOfLines={3}>
              {segments.map((seg, idx) =>
                seg.highlight ? (
                  <Text key={idx} style={styles.highlightText}>
                    {seg.text}
                  </Text>
                ) : (
                  <Text key={idx}>{seg.text}</Text>
                )
              )}
            </Text>

            {(boardName || updatedDateLabel) && (
              <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 1 }}>
                {boardName && (
                  <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#475569' }}>
                    보드: {boardName}
                  </Text>
                )}
                {boardName && updatedDateLabel && (
                  <Text style={{ fontSize: 10.5, color: '#94A3B8' }}>·</Text>
                )}
                {updatedDateLabel ? (
                  <Text style={{ fontSize: 10.5, fontWeight: '600', color: '#64748B' }}>
                    수정 {updatedDateLabel}
                  </Text>
                ) : null}
              </View>
            )}
          </TouchableOpacity>

          {/* 발췌 항목: 원문 연결 상태 및 바로가기 (중첩 button 방지) */}
          {primaryLink && (
            <View style={styles.sourceLinkRow}>
              <TouchableOpacity
                style={[
                  styles.sourceLinkBtn,
                  item.sourceLinkStatus === 'locked' && styles.sourceLinkBtnLocked,
                  (item.sourceLinkStatus === 'missing' ||
                    item.sourceLinkStatus === 'in_trash' ||
                    item.sourceLinkStatus === 'ambiguous') &&
                    styles.sourceLinkBtnWarn,
                ]}
                onPress={() => {
                  setSearchScrollOffset(lastScrollYRef.current);
                  openPdfSourceLink(primaryLink);
                }}
                accessibilityRole="button"
                accessibilityLabel="발췌 원문 PDF 보기"
              >
                {item.sourceLinkStatus === 'locked' ? (
                  <Lock size={11} color="#DC2626" />
                ) : item.sourceLinkStatus === 'missing' ||
                  item.sourceLinkStatus === 'in_trash' ||
                  item.sourceLinkStatus === 'ambiguous' ? (
                  <AlertTriangle size={11} color="#B45309" />
                ) : (
                  <BookOpen size={11} color="#4338CA" />
                )}
                <Text
                  style={[
                    styles.sourceLinkBtnText,
                    item.sourceLinkStatus === 'locked' && { color: '#DC2626' },
                    (item.sourceLinkStatus === 'missing' ||
                      item.sourceLinkStatus === 'in_trash' ||
                      item.sourceLinkStatus === 'ambiguous') && { color: '#B45309' },
                  ]}
                  numberOfLines={1}
                >
                  {item.sourceLinkStatus === 'locked'
                    ? `잠긴 원문 · ${item.sourceDocTitle || 'PDF'} (잠금 해제 후 보기)`
                    : item.sourceLinkStatus === 'missing'
                    ? '원문 삭제됨 · 연결 상태 확인'
                    : item.sourceLinkStatus === 'in_trash'
                    ? '원문 휴지통에 있음 · 복원 확인'
                    : item.sourceLinkStatus === 'ambiguous'
                    ? '동일 이름 PDF 여러 개 · 연결 선택'
                    : `원문 보기 · ${item.sourceDocTitle || 'PDF'}${
                        item.pageNumber ? ` (P.${item.pageNumber}쪽)` : ''
                      }`}
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
        <ChevronRight size={16} color="#94A3B8" />
      </View>
    );
  };

  return (
    <View style={styles.container}>
      {/* 상단 검색 입력 바 + 검색 범위 칩 나란히 배치 */}
      <View style={styles.headerBar}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={closeFullSearch}
          accessibilityRole="button"
          accessibilityLabel="검색 결과 닫고 홈으로 돌아가기"
        >
          <ArrowLeft size={20} color="#0F172A" />
        </TouchableOpacity>

        <View style={styles.searchInputWrap}>
          <Search size={16} color="#64748B" />
          <TextInput
            style={styles.searchInput}
            placeholder="메모, PDF 본문, 발췌, 주석 통합 검색..."
            placeholderTextColor="#64748B"
            accessibilityLabel="통합 검색어 입력"
            autoFocus
            value={filters.searchQuery}
            onChangeText={(txt) => {
              setSearchQuery(txt);
              setSearchScrollOffset(0);
            }}
            onSubmitEditing={() => {
              const q = filters.searchQuery.trim();
              if (q) recordRecentSearchQuery(q);
            }}
            onKeyPress={(e) => {
              if ((e as any)?.nativeEvent?.key === 'Escape') {
                closeFullSearch();
              }
            }}
            returnKeyType="search"
          />
          {filters.searchQuery.length > 0 && (
            <TouchableOpacity
              onPress={() => {
                setSearchQuery('');
                setSearchScrollOffset(0);
              }}
              accessibilityRole="button"
              accessibilityLabel="검색어 지우기"
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <X size={16} color="#64748B" />
            </TouchableOpacity>
          )}
        </View>

        <View style={styles.scopePillsGroup}>
          <TouchableOpacity
            style={[
              styles.scopePill,
              (!scopeToCurrentBoard || activeBoardId === 'all') && styles.scopePillActive,
            ]}
            onPress={() => setScopeToCurrentBoard(false)}
            accessibilityRole="button"
            accessibilityLabel="전체 보드로 검색"
          >
            <Text
              style={[
                styles.scopePillText,
                (!scopeToCurrentBoard || activeBoardId === 'all') && styles.scopePillTextActive,
              ]}
            >
              전체 보드
            </Text>
          </TouchableOpacity>
          {activeBoardId !== 'all' && (
            <TouchableOpacity
              style={[styles.scopePill, scopeToCurrentBoard && styles.scopePillActive]}
              onPress={() => setScopeToCurrentBoard(!scopeToCurrentBoard)}
              accessibilityRole="button"
            >
              <Text
                style={[
                  styles.scopePillText,
                  scopeToCurrentBoard && styles.scopePillTextActive,
                ]}
              >
                {scopeToCurrentBoard ? '현재 보드만' : '현재 보드'}
              </Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={[styles.scopePill, includeArchivedInSearch && styles.scopePillActive]}
            onPress={() => setIncludeArchivedInSearch(!includeArchivedInSearch)}
            accessibilityRole="button"
          >
            <Text
              style={[
                styles.scopePillText,
                includeArchivedInSearch && styles.scopePillTextActive,
              ]}
            >
              보관 포함
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* 카테고리 필터 탭 (전체 · 메모 · PDF 본문 · 발췌 · 주석) */}
      <View style={styles.filterTabBar}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterTabScroll}
        >
          {CATEGORY_TABS.map((tab) => {
            const isSelected = searchCategoryFilter === tab.id;
            const count = counts[tab.id];
            return (
              <TouchableOpacity
                key={tab.id}
                style={[styles.filterTabChip, isSelected && styles.filterTabChipActive]}
                onPress={() => {
                  setSearchCategoryFilter(tab.id);
                  setSearchScrollOffset(0);
                  listRef.current?.scrollToOffset?.({ offset: 0, animated: false });
                }}
                accessibilityRole="tab"
                accessibilityState={{ selected: isSelected }}
                accessibilityLabel={`${tab.label} ${count}건`}
              >
                <Text
                  style={[
                    styles.filterTabText,
                    isSelected && styles.filterTabTextActive,
                  ]}
                >
                  {tab.label}
                </Text>
                <View
                  style={[
                    styles.filterCountPill,
                    isSelected && styles.filterCountPillActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.filterCountText,
                      isSelected && styles.filterCountTextActive,
                    ]}
                  >
                    {count}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* 검색 범위 표시 & 저장한 검색(스마트 보드) 바 */}
      <View style={styles.scopeAndSmartBar}>
        {(() => {
          const trimmedQuery = filters.searchQuery.trim();
          const boardScopeText =
            scopeToCurrentBoard && activeBoardId !== 'all'
              ? `현재 보드(${currentBoardName})`
              : '전체 보드';
          const archiveScopeText = includeArchivedInSearch ? '보관함 포함' : '보관함 제외';
          const activeCategoryLabel =
            searchCategoryFilter !== 'all'
              ? CATEGORY_TABS.find((t) => t.id === searchCategoryFilter)?.label
              : null;
          let scopeHeadline = `검색 범위: ${boardScopeText} · ${archiveScopeText}`;
          if (activeSmartBoard && trimmedQuery) {
            scopeHeadline = `검색 범위: ${activeSmartBoard.name} 안에서 "${trimmedQuery}" 검색 중 · ${boardScopeText} · ${archiveScopeText}`;
          } else if (activeSmartBoard) {
            scopeHeadline = `검색 범위: ${activeSmartBoard.name} 저장한 검색 · ${boardScopeText} · ${archiveScopeText}`;
          } else if (trimmedQuery) {
            scopeHeadline = `검색 범위: "${trimmedQuery}" 검색 중 · ${boardScopeText} · ${archiveScopeText}`;
          }
          const hasRemovableCondition =
            Boolean(activeSmartBoard) ||
            Boolean(trimmedQuery) ||
            Boolean(filters.selectedColor) ||
            Boolean(filters.selectedTag) ||
            Boolean(filters.onlyPinned) ||
            Boolean(filters.onlyHasImages) ||
            Boolean(filters.onlyChecklist) ||
            (scopeToCurrentBoard && activeBoardId !== 'all') ||
            includeArchivedInSearch ||
            Boolean(activeCategoryLabel);

          return (
            <>
              <View style={styles.scopeRow}>
                <Text style={styles.scopeLabel}>{scopeHeadline}</Text>
                <View style={styles.scopePillsGroup}>
                  <TouchableOpacity
                    style={[styles.scopePill, { backgroundColor: '#EFF6FF', borderColor: '#93C5FD' }]}
                    onPress={openSavedSearchCreate}
                    accessibilityRole="button"
                    accessibilityLabel="현재 검색 조건을 스마트 보드로 저장"
                  >
                    <Plus size={11} color="#1D4ED8" />
                    <Text style={[styles.scopePillText, { color: '#1D4ED8', fontWeight: '700' }]}>
                      새 저장한 검색
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.scopePill, !hideOnboardingSamples && styles.scopePillActive]}
                    onPress={() => updateUiPrefs({ hideOnboardingSamples: !hideOnboardingSamples })}
                    accessibilityRole="button"
                  >
                    <Text style={styles.scopePillText}>
                      {hideOnboardingSamples ? '예시 제외 중' : '예시 포함'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              {hasRemovableCondition && (
                <View
                  style={{
                    flexDirection: 'row',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    gap: 6,
                    paddingHorizontal: 14,
                  }}
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#64748B' }}>
                    적용 조건:
                  </Text>
                  {activeSmartBoard && (
                    <TouchableOpacity
                      style={[
                        styles.scopePill,
                        { backgroundColor: '#EEF2FF', borderColor: '#A5B4FC' },
                      ]}
                      onPress={() => {
                        if (
                          activeSmartBoard.query.searchQuery &&
                          filters.searchQuery.trim() === activeSmartBoard.query.searchQuery.trim()
                        ) {
                          setSearchQuery('');
                        }
                        setActiveSmartBoardId(null);
                        setSearchScrollOffset(0);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`스마트 보드 조건 해제: ${activeSmartBoard.name}`}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#4338CA' }}>
                        저장한 검색: {activeSmartBoard.name}
                      </Text>
                      <X size={11} color="#4338CA" />
                    </TouchableOpacity>
                  )}
                  {activeSmartBoard?.query.color && !filters.selectedColor && (
                    <View
                      style={[
                        styles.scopePill,
                        {
                          backgroundColor: NOTE_COLORS[activeSmartBoard.query.color]?.bg || '#FEF9C3',
                          borderColor: NOTE_COLORS[activeSmartBoard.query.color]?.cardBorder || '#FDE047',
                        },
                      ]}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#0F172A' }}>
                        저장 색상: {NOTE_COLORS[activeSmartBoard.query.color]?.name || activeSmartBoard.query.color}
                      </Text>
                    </View>
                  )}
                  {Boolean(trimmedQuery) && (
                    <TouchableOpacity
                      style={[
                        styles.scopePill,
                        { backgroundColor: '#EFF6FF', borderColor: '#93C5FD' },
                      ]}
                      onPress={() => {
                        setSearchQuery('');
                        setSearchScrollOffset(0);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`검색어 조건 해제: ${trimmedQuery}`}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#1D4ED8' }}>
                        검색어: &quot;{trimmedQuery}&quot;
                      </Text>
                      <X size={11} color="#1D4ED8" />
                    </TouchableOpacity>
                  )}
                  {scopeToCurrentBoard && activeBoardId !== 'all' && (
                    <TouchableOpacity
                      style={[
                        styles.scopePill,
                        { backgroundColor: '#ECFDF5', borderColor: '#6EE7B7' },
                      ]}
                      onPress={() => setScopeToCurrentBoard(false)}
                      accessibilityRole="button"
                      accessibilityLabel={`보드 제한 해제: ${currentBoardName}`}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#047857' }}>
                        보드: {currentBoardName}
                      </Text>
                      <X size={11} color="#047857" />
                    </TouchableOpacity>
                  )}
                  {activeSmartBoard?.query.includeArchived ? (
                    <View
                      style={[
                        styles.scopePill,
                        { backgroundColor: '#FEF3C7', borderColor: '#FCD34D' },
                      ]}
                      accessibilityLabel="저장된 검색 조건으로 보관함이 항상 포함됩니다"
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#B45309' }}>
                        보관함 포함 (저장 조건 고정)
                      </Text>
                    </View>
                  ) : includeArchivedInSearch ? (
                    <TouchableOpacity
                      style={[
                        styles.scopePill,
                        { backgroundColor: '#FEF3C7', borderColor: '#FCD34D' },
                      ]}
                      onPress={() => setIncludeArchivedInSearch(false)}
                      accessibilityRole="button"
                      accessibilityLabel="보관함 포함 조건 해제"
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#B45309' }}>
                        보관함 포함
                      </Text>
                      <X size={11} color="#B45309" />
                    </TouchableOpacity>
                  ) : null}
                  {activeCategoryLabel && (
                    <TouchableOpacity
                      style={[
                        styles.scopePill,
                        { backgroundColor: '#F3E8FF', borderColor: '#D8B4FE' },
                      ]}
                      onPress={() => setSearchCategoryFilter('all')}
                      accessibilityRole="button"
                      accessibilityLabel={`분류 조건 해제: ${activeCategoryLabel}`}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#6D28D9' }}>
                        분류: {activeCategoryLabel}
                      </Text>
                      <X size={11} color="#6D28D9" />
                    </TouchableOpacity>
                  )}
                  {Boolean(filters.selectedColor) && (
                    <View
                      style={[
                        styles.scopePill,
                        { backgroundColor: '#FEF9C3', borderColor: '#FDE047' },
                      ]}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#854D0E' }}>
                        색상: {NOTE_COLORS[filters.selectedColor!]?.name || filters.selectedColor}
                      </Text>
                    </View>
                  )}
                  {Boolean(filters.selectedTag) && (
                    <View
                      style={[
                        styles.scopePill,
                        { backgroundColor: '#E0F2FE', borderColor: '#7DD3FC' },
                      ]}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#0369A1' }}>
                        태그: #{filters.selectedTag}
                      </Text>
                    </View>
                  )}
                  {Boolean(filters.onlyPinned) && (
                    <View style={styles.scopePill}>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#334155' }}>고정 메모</Text>
                    </View>
                  )}
                  {Boolean(filters.onlyHasImages) && (
                    <View style={styles.scopePill}>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#334155' }}>사진 포함</Text>
                    </View>
                  )}
                  {Boolean(filters.onlyChecklist) && (
                    <View style={styles.scopePill}>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#334155' }}>체크리스트</Text>
                    </View>
                  )}
                  <TouchableOpacity
                    style={[
                      styles.scopePill,
                      { backgroundColor: '#FEE2E2', borderColor: '#FECACA' },
                    ]}
                    onPress={handleClearAll}
                    accessibilityRole="button"
                    accessibilityLabel="모든 검색 조건 초기화"
                  >
                    <RotateCcw size={10} color="#DC2626" />
                    <Text style={{ fontSize: 11, fontWeight: '800', color: '#DC2626' }}>
                      모두 초기화
                    </Text>
                  </TouchableOpacity>
                </View>
              )}
            </>
          );
        })()}

        {/* 저장한 검색(스마트 보드) 목록 + 편집/미리보기 */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.smartBoardScroll}
        >
          <Text style={{ fontSize: 11, fontWeight: '800', color: '#4338CA', alignSelf: 'center' }}>
            저장한 검색:
          </Text>
          {smartBoards.map((sb) => {
            const isActive = activeSmartBoardId === sb.id;
            const matchCount = filterNotesBySmartBoard(notes, sb).length;
            return (
              <View key={sb.id} style={[styles.smartBoardChip, isActive && styles.smartBoardChipActive]}>
                <TouchableOpacity
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                  onPress={() => {
                    if (isActive) {
                      setActiveSmartBoardId(null);
                      if (
                        sb.query.searchQuery &&
                        filters.searchQuery.trim() === sb.query.searchQuery.trim()
                      ) {
                        setSearchQuery('');
                      }
                    } else {
                      setActiveSmartBoardId(sb.id);
                      setSearchQuery(sb.query.searchQuery || '');
                      setIncludeArchivedInSearch(Boolean(sb.query.includeArchived));
                      setSearchCategoryFilter('all');
                    }
                    setSearchScrollOffset(0);
                  }}
                  onLongPress={() => {
                    if (!sb.isBuiltIn) deleteSmartBoard(sb.id);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`스마트 보드 ${sb.name} (${matchCount}개)`}
                >
                  <Sparkles size={11} color={isActive ? '#FFFFFF' : '#4338CA'} />
                  <Text
                    style={[
                      styles.smartBoardChipText,
                      isActive && styles.smartBoardChipTextActive,
                    ]}
                  >
                    {sb.name} ({matchCount})
                  </Text>
                </TouchableOpacity>
                {!sb.isBuiltIn && (
                  <TouchableOpacity
                    onPress={() => openSavedSearchEdit(sb)}
                    accessibilityRole="button"
                    accessibilityLabel={`저장한 검색 ${sb.name} 편집`}
                    hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
                  >
                    <Pencil size={10} color={isActive ? '#E0E7FF' : '#4338CA'} />
                  </TouchableOpacity>
                )}
              </View>
            );
          })}
        </ScrollView>

        {/* 저장한 검색 만들기 / 편집기 (실시간 조건 요약 + 일치 개수 미리보기) */}
        {isSavedSearchFormOpen && (
          <View style={styles.savedSearchEditorCard} accessibilityLabel="저장한 검색 편집">
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 13, fontWeight: '800', color: '#1E293B' }}>
                {editingSmartBoardId ? '저장한 검색 수정' : '새 저장한 검색 만들기'}
              </Text>
              <TouchableOpacity
                onPress={() => setIsSavedSearchFormOpen(false)}
                accessibilityRole="button"
                accessibilityLabel="저장한 검색 편집 닫기"
              >
                <X size={16} color="#64748B" />
              </TouchableOpacity>
            </View>

            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
              <TextInput
                style={[styles.savedSearchInput, { flex: 1, minWidth: 140 }]}
                placeholder="저장할 이름 (예: 시험 직전 핵심)"
                placeholderTextColor="#94A3B8"
                value={draftSbName}
                onChangeText={setDraftSbName}
                accessibilityLabel="저장한 검색 이름"
              />
              <TextInput
                style={[styles.savedSearchInput, { flex: 1, minWidth: 140 }]}
                placeholder="검색 키워드 (선택)"
                placeholderTextColor="#94A3B8"
                value={draftSbQueryText}
                onChangeText={setDraftSbQueryText}
                accessibilityLabel="저장한 검색 키워드"
              />
              <TextInput
                style={[styles.savedSearchInput, { flex: 1, minWidth: 120 }]}
                placeholder="태그 (쉼표 구분)"
                placeholderTextColor="#94A3B8"
                value={draftSbTagsInput}
                onChangeText={setDraftSbTagsInput}
                accessibilityLabel="저장한 검색 태그"
              />
            </View>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 5 }}>
              {boards.map((b) => {
                const active = draftSbBoardId === b.id;
                return (
                  <TouchableOpacity
                    key={`sb_b_${b.id}`}
                    style={[styles.scopePill, active && styles.scopePillActive]}
                    onPress={() => setDraftSbBoardId(b.id)}
                  >
                    <Text style={[styles.scopePillText, active && styles.scopePillTextActive]}>
                      {b.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 5, alignItems: 'center' }}>
              <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#64748B' }}>색상:</Text>
              <TouchableOpacity
                style={[styles.scopePill, !draftSbColor && styles.scopePillActive]}
                onPress={() => setDraftSbColor(undefined)}
              >
                <Text style={[styles.scopePillText, !draftSbColor && styles.scopePillTextActive]}>
                  전체
                </Text>
              </TouchableOpacity>
              {(Object.keys(NOTE_COLORS) as NoteColorId[]).map((cKey) => {
                const active = draftSbColor === cKey;
                const cfg = NOTE_COLORS[cKey];
                return (
                  <TouchableOpacity
                    key={`sb_c_${cKey}`}
                    style={[
                      styles.scopePill,
                      { backgroundColor: cfg.bg, borderColor: active ? '#1D4ED8' : cfg.cardBorder },
                    ]}
                    onPress={() => setDraftSbColor(active ? undefined : cKey)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={`저장한 검색 색상 ${cfg.name}`}
                  >
                    <Text style={{ fontSize: 11, fontWeight: active ? '800' : '600', color: '#0F172A' }}>
                      {active ? '✓ ' : ''}{cfg.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
              {[
                { label: '고정 메모', val: draftSbOnlyPinned, set: setDraftSbOnlyPinned },
                { label: '사진 포함', val: draftSbOnlyImages, set: setDraftSbOnlyImages },
                { label: '체크리스트', val: draftSbOnlyChecklist, set: setDraftSbOnlyChecklist },
                { label: '보관함 포함', val: draftSbIncludeArchived, set: setDraftSbIncludeArchived },
                { label: '미완료 할 일', val: draftSbUncompletedChecklist, set: setDraftSbUncompletedChecklist },
                { label: '발췌 포함', val: draftSbOnlyExcerpts, set: setDraftSbOnlyExcerpts },
                { label: '중요 미복습 발췌', val: draftSbUnreviewedExcerpts, set: setDraftSbUnreviewedExcerpts },
                { label: '미해결 질문', val: draftSbUnresolvedQuestions, set: setDraftSbUnresolvedQuestions },
                { label: '태그 없음', val: draftSbUntaggedOnly, set: setDraftSbUntaggedOnly },
                { label: '수집함 메모', val: draftSbInboxOnly, set: setDraftSbInboxOnly },
                { label: '최근 7일 PDF', val: draftSbRecentPdf, set: setDraftSbRecentPdf },
              ].map((opt) => (
                <TouchableOpacity
                  key={opt.label}
                  style={[styles.scopePill, opt.val && styles.scopePillActive]}
                  onPress={() => opt.set(!opt.val)}
                >
                  <Text style={[styles.scopePillText, opt.val && styles.scopePillTextActive]}>
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <View style={styles.livePreviewBox}>
              <Text style={{ fontSize: 12, fontWeight: '800', color: '#1D4ED8' }}>
                실시간 일치 미리보기: {draftPreviewMatches.length}건
              </Text>
              <Text style={{ fontSize: 11, color: '#475569' }}>
                조건: {describeSmartBoardDraft(draftSmartBoardQuery, boards)}
              </Text>
            </View>

            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
              <TouchableOpacity
                style={styles.scopePill}
                onPress={() => setIsSavedSearchFormOpen(false)}
              >
                <Text style={styles.scopePillText}>취소</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.scopePill, { backgroundColor: '#1D4ED8', borderColor: '#1D4ED8' }]}
                onPress={handleSaveSmartBoardDraft}
                accessibilityRole="button"
                accessibilityLabel="저장한 검색 저장하기"
              >
                <Text style={[styles.scopePillText, { color: '#FFFFFF', fontWeight: '800' }]}>
                  {editingSmartBoardId ? '수정 저장' : '저장한 검색 추가'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* 140 최근 검색(개별 X 삭제 + 전체 삭제) & 빠른 수집함/할 일 점검 바 */}
        <View style={{ paddingHorizontal: 14, gap: 6, paddingTop: 4 }}>
          {recentQueries.length > 0 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 6, alignItems: 'center' }}
            >
              <Text style={{ fontSize: 11, fontWeight: '700', color: '#64748B' }}>최근:</Text>
              {recentQueries.map((q) => (
                <View key={`full_recent_${q}`} style={[styles.scopePill, { backgroundColor: '#F8FAFC', gap: 5 }]}>
                  <TouchableOpacity
                    onPress={() => {
                      setSearchQuery(q);
                      setSearchScrollOffset(0);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`최근 검색어 ${q} 검색`}
                  >
                    <Text style={styles.scopePillText}>{q}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => removeRecentSearchQuery(q)}
                    accessibilityRole="button"
                    accessibilityLabel={`최근 검색어 ${q} 삭제`}
                    hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
                  >
                    <X size={11} color="#64748B" />
                  </TouchableOpacity>
                </View>
              ))}
              <TouchableOpacity
                onPress={() => clearRecentSearchQueries()}
                accessibilityRole="button"
                accessibilityLabel={UI_MESSAGES.SEARCH_CLEAR_RECENT}
                style={{ paddingHorizontal: 6, paddingVertical: 2 }}
              >
                <Text style={{ fontSize: 11, fontWeight: '700', color: '#64748B' }}>전체 삭제</Text>
              </TouchableOpacity>
            </ScrollView>
          )}

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            <TouchableOpacity
              style={[styles.scopePill, taskPanelMode === 'inbox' && styles.scopePillActive]}
              onPress={() =>
                setTaskPanelMode((prev) => (prev === 'inbox' ? 'none' : 'inbox'))
              }
              accessibilityRole="button"
              accessibilityLabel={`빠른 수집함 일괄 정리 ${inboxNotes.length}건`}
            >
              <Inbox size={11} color={taskPanelMode === 'inbox' ? '#3730A3' : '#475569'} />
              <Text
                style={[
                  styles.scopePillText,
                  taskPanelMode === 'inbox' && styles.scopePillTextActive,
                ]}
              >
                빠른 수집함 ({inboxNotes.length})
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.scopePill, taskPanelMode === 'assignee' && styles.scopePillActive]}
              onPress={() =>
                setTaskPanelMode((prev) => (prev === 'assignee' ? 'none' : 'assignee'))
              }
              accessibilityRole="button"
              accessibilityLabel={`담당자별 미완료 할 일 ${tasksByAssignee.length}개 그룹`}
            >
              <Text
                style={[
                  styles.scopePillText,
                  taskPanelMode === 'assignee' && styles.scopePillTextActive,
                ]}
              >
                👤 담당자별 할 일 ({tasksByAssignee.reduce((sum, g) => sum + g.items.length, 0)})
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.scopePill, taskPanelMode === 'undated' && styles.scopePillActive]}
              onPress={() =>
                setTaskPanelMode((prev) => (prev === 'undated' ? 'none' : 'undated'))
              }
              accessibilityRole="button"
              accessibilityLabel={`기한 없는 미완료 할 일 ${undatedTasks.length}건`}
            >
              <Text
                style={[
                  styles.scopePillText,
                  taskPanelMode === 'undated' && styles.scopePillTextActive,
                ]}
              >
                📅 기한 없는 할 일 ({undatedTasks.length})
              </Text>
            </TouchableOpacity>
          </View>

          {taskPanelMode === 'inbox' && (
            <View style={styles.inboxBatchPanel}>
              {inboxFeedback && (
                <View style={styles.inboxUndoBanner}>
                  <Text style={{ flex: 1, fontSize: 11.5, fontWeight: '700', color: '#047857' }}>
                    {inboxFeedback.message}
                  </Text>
                  {inboxFeedback.undoSnapshots && (
                    <TouchableOpacity
                      style={[styles.scopePill, { backgroundColor: '#FFFFFF', borderColor: '#10B981' }]}
                      onPress={() => {
                        undoBatchNoteUpdate(inboxFeedback.undoSnapshots!);
                        setInboxFeedback({ message: UI_MESSAGES.BATCH_UNDO_DONE });
                      }}
                      accessibilityRole="button"
                      accessibilityLabel="빠른 수집함 일괄 정리 되돌리기"
                    >
                      <Text style={{ fontSize: 11, fontWeight: '800', color: '#047857' }}>되돌리기</Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}

              {inboxNotes.length === 0 ? (
                <Text style={{ fontSize: 12, color: '#64748B', fontWeight: '600' }}>
                  정리가 필요한 수집 메모가 없습니다.
                </Text>
              ) : (
                <>
                  <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                    <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#1E293B' }}>
                      {selectedInboxIds.length}개 선택됨
                    </Text>
                    <TouchableOpacity
                      style={styles.scopePill}
                      onPress={() =>
                        setSelectedInboxIds(
                          selectedInboxIds.length === inboxNotes.length
                            ? []
                            : inboxNotes.map((n) => n.id)
                        )
                      }
                    >
                      <Text style={styles.scopePillText}>
                        {selectedInboxIds.length === inboxNotes.length ? '선택 해제' : '전체 선택'}
                      </Text>
                    </TouchableOpacity>
                    <TextInput
                      style={[styles.savedSearchInput, { flex: 1, minWidth: 110, paddingVertical: 3 }]}
                      placeholder="태그 추가 (선택)"
                      placeholderTextColor="#94A3B8"
                      value={inboxTagInput}
                      onChangeText={setInboxTagInput}
                    />
                  </View>

                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 5 }}>
                    {boards
                      .filter((b) => b.id !== 'all')
                      .map((b) => {
                        const active = inboxTargetBoardId === b.id;
                        return (
                          <TouchableOpacity
                            key={`inb_b_${b.id}`}
                            style={[styles.scopePill, active && styles.scopePillActive]}
                            onPress={() => setInboxTargetBoardId(b.id)}
                          >
                            <Text style={[styles.scopePillText, active && styles.scopePillTextActive]}>
                              대상: {b.name}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    <TouchableOpacity
                      style={[
                        styles.scopePill,
                        { backgroundColor: '#1D4ED8', borderColor: '#1D4ED8' },
                      ]}
                      disabled={selectedInboxIds.length === 0}
                      onPress={() => {
                        const addTags = inboxTagInput
                          .split(',')
                          .map((t) => t.trim().replace(/^#/, ''))
                          .filter(Boolean);
                        const snapshots = batchUpdateNotes(selectedInboxIds, {
                          boardId: inboxTargetBoardId,
                          ...(addTags.length > 0 ? { addTags } : {}),
                          isInbox: false,
                        });
                        const targetBoardName =
                          boards.find((b) => b.id === inboxTargetBoardId)?.name || '선택 보드';
                        setInboxFeedback({
                          message: `${selectedInboxIds.length}개 수집 메모를 '${targetBoardName}' 보드로 정리했습니다.`,
                          undoSnapshots: snapshots,
                        });
                        setSelectedInboxIds([]);
                        setInboxTagInput('');
                      }}
                      accessibilityRole="button"
                      accessibilityLabel="선택한 빠른 수집함 메모 일괄 정리"
                    >
                      <Text style={[styles.scopePillText, { color: '#FFFFFF', fontWeight: '800' }]}>
                        선택 정리 ({selectedInboxIds.length})
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.scopePill,
                        {
                          backgroundColor: '#059669',
                          borderColor: '#059669',
                          opacity: selectedInboxIds.length === 0 ? 0.5 : 1,
                        },
                      ]}
                      disabled={selectedInboxIds.length === 0}
                      onPress={() => {
                        const snapshots = batchUpdateNotes(selectedInboxIds, {
                          isInbox: false,
                        });
                        setInboxFeedback({
                          message: `${selectedInboxIds.length}개 수집 메모를 현재 보드·태그 그대로 정리 완료 처리했습니다.`,
                          undoSnapshots: snapshots,
                        });
                        setSelectedInboxIds([]);
                        setInboxTagInput('');
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ disabled: selectedInboxIds.length === 0 }}
                      accessibilityLabel="선택한 빠른 수집함 메모를 보드 변경 없이 정리 완료 처리"
                    >
                      <Text style={[styles.scopePillText, { color: '#FFFFFF', fontWeight: '800' }]}>
                        정리 완료 ({selectedInboxIds.length})
                      </Text>
                    </TouchableOpacity>
                  </ScrollView>

                  <ScrollView nestedScrollEnabled style={{ maxHeight: 150 }} contentContainerStyle={{ gap: 4 }}>
                    {inboxNotes.map((n) => {
                      const checked = selectedInboxIds.includes(n.id);
                      return (
                        <View
                          key={`inb_item_${n.id}`}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 8,
                            paddingVertical: 4,
                            paddingHorizontal: 6,
                            borderRadius: 6,
                            backgroundColor: checked ? '#EFF6FF' : '#FFFFFF',
                            borderWidth: 1,
                            borderColor: checked ? '#93C5FD' : '#E2E8F0',
                          }}
                        >
                          <TouchableOpacity
                            style={[
                              styles.inboxCheckbox,
                              checked && { backgroundColor: '#2563EB', borderColor: '#2563EB' },
                            ]}
                            onPress={() =>
                              setSelectedInboxIds((prev) =>
                                prev.includes(n.id)
                                  ? prev.filter((id) => id !== n.id)
                                  : [...prev, n.id]
                              )
                            }
                            accessibilityRole="checkbox"
                            accessibilityState={{ checked }}
                          >
                            <Text style={{ fontSize: 10, fontWeight: '800', color: '#FFFFFF' }}>
                              {checked ? '✓' : ''}
                            </Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={{ flex: 1 }}
                            onPress={() => openEditNoteEditor(n)}
                          >
                            <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#0F172A' }} numberOfLines={1}>
                              {getEffectiveLockState(notes, n).isProtected ? '비밀번호로 보호된 메모' : getNoteDisplayTitle(n)}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      );
                    })}
                  </ScrollView>
                </>
              )}
            </View>
          )}

          {(taskPanelMode === 'assignee' || taskPanelMode === 'undated') && (
            <View
              style={{
                backgroundColor: '#F8FAFC',
                borderRadius: 10,
                borderWidth: 1,
                borderColor: '#CBD5E1',
                padding: 10,
                maxHeight: 190,
              }}
            >
              <ScrollView nestedScrollEnabled contentContainerStyle={{ gap: 6 }}>
                {taskPanelMode === 'assignee' ? (
                  tasksByAssignee.length === 0 ? (
                    <Text style={{ fontSize: 12, color: '#64748B', fontWeight: '600' }}>
                      미완료된 할 일이 없습니다.
                    </Text>
                  ) : (
                    tasksByAssignee.map((grp) => (
                      <View key={grp.assignee} style={{ gap: 3 }}>
                        <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#1E293B' }}>
                          {grp.assignee} ({grp.items.length})
                        </Text>
                        {grp.items.slice(0, 6).map((t) => (
                          <TouchableOpacity
                            key={t.item.id}
                            onPress={() => {
                              const found = notes.find((n) => n.id === t.noteId);
                              if (found) openEditNoteEditor(found);
                            }}
                            style={{ paddingVertical: 3, paddingLeft: 8 }}
                            accessibilityRole="button"
                            accessibilityLabel={`${t.noteTitle}에서 ${t.item.text} 열기`}
                          >
                            <Text style={{ fontSize: 11.5, color: '#334155' }} numberOfLines={1}>
                              • [{t.noteTitle}] {t.item.text}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    ))
                  )
                ) : undatedTasks.length === 0 ? (
                  <Text style={{ fontSize: 12, color: '#64748B', fontWeight: '600' }}>
                    날짜가 지정되지 않은 할 일이 없습니다.
                  </Text>
                ) : (
                  undatedTasks.map((t) => (
                    <TouchableOpacity
                      key={t.item.id}
                      onPress={() => {
                        const found = notes.find((n) => n.id === t.noteId);
                        if (found) openEditNoteEditor(found);
                      }}
                      style={{ paddingVertical: 3 }}
                      accessibilityRole="button"
                      accessibilityLabel={`${t.noteTitle}에서 기한 없는 할 일 ${t.item.text} 열기`}
                    >
                      <Text style={{ fontSize: 11.5, color: '#334155' }} numberOfLines={1}>
                        • [{t.noteTitle}] {t.item.text}
                      </Text>
                    </TouchableOpacity>
                  ))
                )}
              </ScrollView>
            </View>
          )}
        </View>
      </View>

      {/* 결과 요약 바 */}
      <View style={styles.summaryBar}>
        <Text style={styles.summaryText} accessibilityLiveRegion="polite">
          {activeSmartBoard && filters.searchQuery.trim()
            ? `⚡ ${activeSmartBoard.name} 안에서 "${filters.searchQuery.trim()}" 검색 결과 문서 ${uniqueDocCount}개 · 일치 ${visibleMatches.length}곳 (제목→태그·발췌→본문 가중치 순)`
            : filters.searchQuery.trim()
            ? `"${filters.searchQuery.trim()}" 검색 결과 문서 ${uniqueDocCount}개 · 일치 ${visibleMatches.length}곳 (제목→태그·발췌→본문 가중치 순)`
            : activeSmartBoard
            ? `⚡ 저장한 검색 [${activeSmartBoard.name}]: ${activeSmartBoard.description} (문서 ${uniqueDocCount}개 · 일치 ${visibleMatches.length}곳)`
            : '검색어를 입력하거나 저장한 검색을 선택하면 메모·PDF·발췌·주석을 즉시 찾습니다.'}
        </Text>
      </View>

      {/* 전체 검색 결과 목록 (건수 제한 없음 · 스크롤 복원 지원) */}
      <FlatList
        ref={listRef}
        data={visibleMatches}
        keyExtractor={(item) => item.key}
        renderItem={renderItem}
        contentContainerStyle={styles.listContent}
        onScroll={handleScroll}
        onMomentumScrollEnd={handleScrollEnd}
        onScrollEndDrag={handleScrollEnd}
        scrollEventThrottle={64}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Search size={30} color="#CBD5E1" />
            <Text style={styles.emptyTitle}>
              {activeSmartBoard && filters.searchQuery.trim()
                ? `${activeSmartBoard.name} 안에서 "${filters.searchQuery.trim()}" 결과가 없습니다`
                : scopeToCurrentBoard && activeBoardId !== 'all' && filters.searchQuery.trim()
                ? `현재 보드(${currentBoardName}) 0건 → 전체 보드에서 찾기`
                : filters.searchQuery.trim()
                ? '일치하는 검색 결과가 없습니다'
                : activeSmartBoard
                ? `${activeSmartBoard.name}에 해당하는 메모가 없습니다`
                : '찾고 싶은 단어를 입력해 보세요'}
            </Text>
            <Text style={styles.emptySub}>
              {activeSmartBoard || filters.searchQuery.trim() || searchCategoryFilter !== 'all'
                ? '적용된 조건 중 일부를 개별 해제하거나 다른 필터를 선택해 보세요.'
                : '메모 제목·본문, PDF 모든 쪽의 텍스트, 발췌 스티커, 필기 주석과 댓글까지 한 번에 검색합니다.'}
            </Text>
            {(activeSmartBoard ||
              Boolean(filters.searchQuery.trim()) ||
              searchCategoryFilter !== 'all' ||
              (scopeToCurrentBoard && activeBoardId !== 'all')) && (
              <View
                style={{
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  justifyContent: 'center',
                  gap: 8,
                  marginTop: 6,
                }}
              >
                {scopeToCurrentBoard && activeBoardId !== 'all' && (
                  <TouchableOpacity
                    style={[
                      styles.scopePill,
                      { backgroundColor: '#2563EB', borderColor: '#2563EB', paddingVertical: 6 },
                    ]}
                    onPress={() => setScopeToCurrentBoard(false)}
                    accessibilityRole="button"
                    accessibilityLabel="현재 보드 0건 전체 보드에서 찾기"
                  >
                    <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#FFFFFF' }}>
                      전체 보드에서 찾기
                    </Text>
                  </TouchableOpacity>
                )}
                {activeSmartBoard && (
                  <TouchableOpacity
                    style={[
                      styles.scopePill,
                      { backgroundColor: '#EEF2FF', borderColor: '#A5B4FC', paddingVertical: 6 },
                    ]}
                    onPress={() => {
                      setActiveSmartBoardId(null);
                      setSearchScrollOffset(0);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="빈 결과에서 스마트 보드 해제"
                  >
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#4338CA' }}>
                      저장한 검색 해제 ({activeSmartBoard.name})
                    </Text>
                  </TouchableOpacity>
                )}
                {Boolean(filters.searchQuery.trim()) && (
                  <TouchableOpacity
                    style={[
                      styles.scopePill,
                      { backgroundColor: '#EFF6FF', borderColor: '#93C5FD', paddingVertical: 6 },
                    ]}
                    onPress={() => {
                      setSearchQuery('');
                      setSearchScrollOffset(0);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="빈 결과에서 검색어 지우기"
                  >
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#1D4ED8' }}>
                      검색어 지우기
                    </Text>
                  </TouchableOpacity>
                )}
                {searchCategoryFilter !== 'all' && (
                  <TouchableOpacity
                    style={[
                      styles.scopePill,
                      { backgroundColor: '#F3E8FF', borderColor: '#D8B4FE', paddingVertical: 6 },
                    ]}
                    onPress={() => setSearchCategoryFilter('all')}
                    accessibilityRole="button"
                    accessibilityLabel="빈 결과에서 카테고리 전체 보기"
                  >
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#6D28D9' }}>
                      전체 분류 보기
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            )}
          </View>
        }
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  headerBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchInputWrap: {
    flex: 1,
    minWidth: 180,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F1F5F9',
    borderRadius: 12,
    paddingHorizontal: 12,
    minHeight: 40,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: '#0F172A',
    paddingVertical: 6,
  },
  filterTabBar: {
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    paddingVertical: 8,
  },
  scopeAndSmartBar: {
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    paddingVertical: 8,
    gap: 6,
  },
  scopeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    flexWrap: 'wrap',
    gap: 6,
  },
  scopeLabel: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#475569',
  },
  scopePillsGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  scopePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#F8FAFC',
  },
  scopePillActive: {
    backgroundColor: '#EEF2FF',
    borderColor: '#818CF8',
  },
  scopePillText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
  },
  scopePillTextActive: {
    color: '#3730A3',
    fontWeight: '700',
  },
  smartBoardScroll: {
    paddingHorizontal: 14,
    gap: 6,
  },
  smartBoardChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: '#EEF2FF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
  },
  smartBoardChipActive: {
    backgroundColor: '#4338CA',
    borderColor: '#4338CA',
  },
  smartBoardChipText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#4338CA',
  },
  smartBoardChipTextActive: {
    color: '#FFFFFF',
  },
  filterTabScroll: {
    paddingHorizontal: 14,
    gap: 8,
    alignItems: 'center',
  },
  filterTabChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 18,
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
  },
  filterTabChipActive: {
    backgroundColor: '#1E293B',
    borderColor: '#0F172A',
  },
  filterTabText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#475569',
  },
  filterTabTextActive: {
    color: '#FFFFFF',
  },
  filterCountPill: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 9,
    backgroundColor: '#E2E8F0',
  },
  filterCountPillActive: {
    backgroundColor: 'rgba(255,255,255,0.22)',
  },
  filterCountText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#334155',
  },
  filterCountTextActive: {
    color: '#FFFFFF',
  },
  summaryBar: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: '#F8FAFC',
  },
  summaryText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
  },
  listContent: {
    paddingHorizontal: 14,
    paddingBottom: 96,
    gap: 8,
  },
  resultCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingRight: 12,
    overflow: 'hidden',
    gap: 10,
  },
  colorStripe: {
    width: 6,
    alignSelf: 'stretch',
  },
  resultBody: {
    flex: 1,
    paddingVertical: 11,
    gap: 5,
  },
  resultHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  catBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  catBadgeText: {
    fontSize: 11,
    fontWeight: '800',
  },
  lockMiniPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  lockMiniPillText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#DC2626',
  },
  pagePill: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  pagePillText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#1D4ED8',
  },
  docTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#0F172A',
    flexShrink: 1,
  },
  snippetText: {
    fontSize: 12.5,
    lineHeight: 18,
    color: '#475569',
  },
  highlightText: {
    backgroundColor: '#FEF08A',
    color: '#0F172A',
    fontWeight: '800',
  },
  sourceLinkRow: {
    flexDirection: 'row',
    marginTop: 2,
  },
  sourceLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#EEF2FF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    maxWidth: '100%',
  },
  sourceLinkBtnLocked: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  sourceLinkBtnWarn: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  sourceLinkBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#4338CA',
    flexShrink: 1,
  },
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
    paddingHorizontal: 24,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#334155',
    marginTop: 4,
  },
  emptySub: {
    fontSize: 12.5,
    lineHeight: 18,
    color: '#64748B',
    textAlign: 'center',
  },
  matchLocPill: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  matchLocPillText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#1D4ED8',
  },
  sampleMiniPill: {
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  sampleMiniPillText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#B45309',
  },
  savedSearchEditorCard: {
    marginHorizontal: 14,
    marginTop: 4,
    padding: 10,
    borderRadius: 12,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    gap: 8,
  },
  savedSearchInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 12,
    color: '#0F172A',
  },
  livePreviewBox: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 8,
    padding: 8,
    gap: 2,
  },
  inboxBatchPanel: {
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    padding: 10,
    gap: 7,
  },
  inboxUndoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  inboxCheckbox: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: '#64748B',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
