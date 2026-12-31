import React, { useMemo, useRef, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ScrollView,
  FlatList,
  Platform,
  NativeSyntheticEvent,
  NativeScrollEvent,
} from 'react-native';
import {
  Search,
  X,
  Pin,
  Image as ImageIcon,
  CheckSquare,
  RotateCcw,
  Tag,
  ArrowUpDown,
  BookOpen,
  ChevronRight,
  Lock,
} from 'lucide-react-native';
import { SearchResultCategory, useNoteStore } from '../store/useNoteStore';
import { NOTE_COLORS, COLOR_KEYS } from '../constants/colors';
import { UI_MESSAGES } from '../constants/uiMessages';
import { SortOption } from '../types/note';
import {
  buildUnifiedSearchMatches,
  countMatchesByCategory,
  findNoteSearchMatchDetails,
  getNoteDisplayTitle,
  IndexedSearchMatch,
  isOnboardingSampleNote,
  splitHighlightSegments,
} from '../utils/unifiedSearch';
import { getPrimaryPdfSourceLink } from '../utils/pdfSourceLink';
import { consumeSearchFocusRestore } from '../utils/searchFocus';
import { useWebEscapeKey } from '../utils/useWebEscapeKey';

const SORT_OPTIONS: { id: SortOption; label: string }[] = [
  { id: 'updated', label: '최근 수정순' },
  { id: 'created', label: '작성일순' },
  { id: 'title', label: '제목순' },
  { id: 'color', label: '색상순' },
  { id: 'reminder', label: '알람/리마인더순' },
];

const QUICK_CATEGORY_FILTERS: Array<{ id: SearchResultCategory; label: string }> = [
  { id: 'all', label: '전체' },
  { id: 'memo', label: '메모' },
  { id: 'pdf_text', label: 'PDF 본문' },
  { id: 'excerpt', label: '발췌' },
  { id: 'annotation', label: '주석' },
];

export const SearchBar: React.FC = () => {
  const {
    notes,
    boards,
    activeBoardId,
    filters,
    searchCategoryFilter,
    setSearchCategoryFilter,
    setIsFullSearchOpen,
    searchScrollOffset,
    setSearchScrollOffset,
    searchScopeToCurrentBoard,
    setSearchScopeToCurrentBoard,
    searchIncludeArchived,
    setSearchIncludeArchived,
    setSearchQuery,
    setSelectedTag,
    setSelectedColor,
    toggleFilterPinned,
    toggleFilterImages,
    toggleFilterChecklist,
    setSortBy,
    resetFilters,
    smartBoards,
    activeSmartBoardId,
    setActiveSmartBoardId,
    openEditNoteEditor,
    openPdfNoteAtPage,
    openPdfSourceLink,
  } = useNoteStore();

  const isSearchOpen = useNoteStore((s) => s.isSearchOpen);
  const setIsSearchOpen = useNoteStore((s) => s.setIsSearchOpen);
  const isFullSearchOpen = useNoteStore((s) => s.isFullSearchOpen);
  const activeEditorType = useNoteStore((s) => s.activeEditorType);
  const activeImageModalUri = useNoteStore((s) => s.activeImageModalUri);
  const isLockModalOpen = useNoteStore((s) => s.isLockModalOpen);
  const isTrashModalOpen = useNoteStore((s) => s.isTrashModalOpen);
  const isReminderModalOpen = useNoteStore((s) => s.isReminderModalOpen);
  const isWidgetModalOpen = useNoteStore((s) => s.isWidgetModalOpen);
  const isDeviceSyncModalOpen = useNoteStore((s) => s.isDeviceSyncModalOpen);
  const uiPrefs = useNoteStore((s) => s.uiPrefs);
  const updateUiPrefs = useNoteStore((s) => s.updateUiPrefs);
  const recordRecentSearchQuery = useNoteStore((s) => s.recordRecentSearchQuery);
  const removeRecentSearchQuery = useNoteStore((s) => s.removeRecentSearchQuery);
  const clearRecentSearchQueries = useNoteStore((s) => s.clearRecentSearchQueries);
  const searchInputRef = useRef<TextInput>(null);
  const resultsListRef = useRef<FlatList<IndexedSearchMatch>>(null);
  const lastScrollYRef = useRef<number>(searchScrollOffset || 0);
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);

  useWebEscapeKey(
    isSearchOpen &&
      !isFullSearchOpen &&
      !activeEditorType &&
      !activeImageModalUri &&
      !isLockModalOpen &&
      !isTrashModalOpen &&
      !isReminderModalOpen &&
      !isWidgetModalOpen &&
      !isDeviceSyncModalOpen,
    () => setIsSearchOpen(false),
    {
      priority: 0,
      restoreFocusSelectors: [
        '[aria-label="검색 닫기"]',
        '[aria-label="통합 검색 열기"]',
      ],
    }
  );

  useEffect(() => {
    if (isFullSearchOpen) return;
    const restoringFromFullSearch = consumeSearchFocusRestore();
    if (restoringFromFullSearch) {
      searchInputRef.current?.focus?.();
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        const el = document.querySelector?.('[aria-label="메모·PDF 검색"]') as HTMLElement | null;
        el?.focus?.();
      }
      return;
    }
    const timer = setTimeout(() => {
      searchInputRef.current?.focus?.();
    }, 30);
    return () => clearTimeout(timer);
  }, [isFullSearchOpen]);

  // PDF/에디터에서 복귀 시 저장된 검색 스크롤 위치 복원
  useEffect(() => {
    if (activeEditorType === null && !isFullSearchOpen && searchScrollOffset > 0 && filters.searchQuery.trim()) {
      const timer = setTimeout(() => {
        resultsListRef.current?.scrollToOffset?.({
          offset: searchScrollOffset,
          animated: false,
        });
      }, 45);
      return () => clearTimeout(timer);
    }
  }, [activeEditorType, isFullSearchOpen, searchScrollOffset, filters.searchQuery]);

  // 모든 메모에서 사용된 태그 고유 목록 추출
  const availableTags = useMemo(() => {
    const set = new Set<string>();
    notes.forEach((n) => n.tags.forEach((t) => set.add(t)));
    return Array.from(set);
  }, [notes]);

  const currentBoardName = useMemo(() => {
    const found = boards.find((b) => b.id === activeBoardId);
    return found ? found.name : '전체 보드';
  }, [boards, activeBoardId]);

  const activeSmartBoard = useMemo(
    () => smartBoards.find((sb) => sb.id === activeSmartBoardId) || null,
    [smartBoards, activeSmartBoardId]
  );

  const hideOnboardingSamples = Boolean(uiPrefs?.hideOnboardingSamples);
  const hasAnyOnboardingSamples = useMemo(
    () => notes.some((n) => !n.isDeleted && isOnboardingSampleNote(n)),
    [notes]
  );

  const effectiveSearchBoardId =
    searchScopeToCurrentBoard && activeBoardId !== 'all' ? activeBoardId : 'all';

  // 통합 검색 인덱스 매칭 목록 (메모 · PDF 본문 · 발췌 · 주석 · 사진 OCR · 잠긴 원문 보호)
  const indexedMatches = useMemo(() => {
    const raw = buildUnifiedSearchMatches(notes, filters.searchQuery, {
      boardId: effectiveSearchBoardId,
      includeArchived: searchIncludeArchived,
      includeOnboardingSamples: !hideOnboardingSamples,
      smartBoardQuery: activeSmartBoard?.query || null,
    });
    return raw.filter((m) => {
      const n = m.note;
      if (filters.selectedTag && (!n.tags || !n.tags.includes(filters.selectedTag))) return false;
      if (filters.selectedColor && n.color !== filters.selectedColor) return false;
      if (filters.onlyPinned && !n.isPinned) return false;
      if (filters.onlyHasImages && (!n.images || n.images.length === 0)) return false;
      if (filters.onlyChecklist && (!n.checklist || n.checklist.length === 0)) return false;
      return true;
    });
  }, [
    notes,
    filters.searchQuery,
    filters.selectedTag,
    filters.selectedColor,
    filters.onlyPinned,
    filters.onlyHasImages,
    filters.onlyChecklist,
    effectiveSearchBoardId,
    searchIncludeArchived,
    hideOnboardingSamples,
    activeSmartBoard,
  ]);

  const categoryCounts = useMemo(
    () => countMatchesByCategory(indexedMatches),
    [indexedMatches]
  );

  const filteredMatches = useMemo(() => {
    if (searchCategoryFilter === 'all') return indexedMatches;
    return indexedMatches.filter((m) => m.category === searchCategoryFilter);
  }, [indexedMatches, searchCategoryFilter]);

  const trimmedQuery = filters.searchQuery.trim();
  const isSearchingText = trimmedQuery.length > 0;

  const hasActiveFilters =
    Boolean(activeSmartBoardId) ||
    trimmedQuery !== '' ||
    filters.selectedTag !== null ||
    filters.selectedColor !== null ||
    filters.onlyPinned ||
    filters.onlyHasImages ||
    filters.onlyChecklist ||
    (searchScopeToCurrentBoard && activeBoardId !== 'all') ||
    searchIncludeArchived ||
    searchCategoryFilter !== 'all' ||
    filters.sortBy !== 'updated';

  const handleClearAllFilters = () => {
    resetFilters();
    setSearchCategoryFilter('all');
    setSearchScrollOffset(0);
  };

  const handleOpenSearchResult = (match: IndexedSearchMatch) => {
    if (trimmedQuery) recordRecentSearchQuery(trimmedQuery);
    setSearchScrollOffset(lastScrollYRef.current);
    const { note, pageNumber } = match;
    const isPdf =
      note.noteType === 'pdf' ||
      Boolean(note.pdfPages && note.pdfPages.length > 0) ||
      Boolean(note.pdfName);

    if (isPdf) {
      openPdfNoteAtPage(note, pageNumber || note.lastReadPage || 1, trimmedQuery);
    } else {
      openEditNoteEditor(note);
    }
  };

  const handleScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    lastScrollYRef.current = Math.max(0, e.nativeEvent.contentOffset.y);
  };

  const handleScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = Math.max(0, e.nativeEvent.contentOffset.y);
    lastScrollYRef.current = y;
    setSearchScrollOffset(y);
  };

  const recentQueries = uiPrefs?.recentSearchQueries || [];

  const renderMatchCard = ({ item }: { item: IndexedSearchMatch }) => {
    const { note, snippet, pageNumber, isLocked, sourceLinkStatus } = item;
    const colorCfg = NOTE_COLORS[note.color] || NOTE_COLORS.yellow;
    const primaryLink = item.sourceLink || getPrimaryPdfSourceLink(note);
    const displayTitle = isLocked
      ? '비밀번호로 보호된 메모'
      : getNoteDisplayTitle(note);
    const matchDetail =
      !item.matchLocationLabel && trimmedQuery
        ? findNoteSearchMatchDetails(notes, note, trimmedQuery)
        : null;
    const locationLabel = item.matchLocationLabel || matchDetail?.matchLocation || '본문';
    const resolvedSnippet = snippet || matchDetail?.snippet || '';
    const segments = splitHighlightSegments(resolvedSnippet, filters.searchQuery);

    return (
      <View style={styles.indexResultItem}>
        <TouchableOpacity
          style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}
          onPress={() => handleOpenSearchResult(item)}
          accessibilityRole="button"
          accessibilityLabel={`${displayTitle}${pageNumber ? ` ${pageNumber}쪽` : ''} 열기`}
          activeOpacity={0.7}
        >
          <View style={[styles.indexItemColorDot, { backgroundColor: colorCfg.cardBorder }]} />
          <View style={styles.indexItemTextWrap}>
            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 5 }}>
              <View style={styles.locationBadge}>
                <Text style={styles.locationBadgeText}>{locationLabel}</Text>
              </View>
              {isLocked && (
                <View style={styles.lockPill}>
                  <Lock size={9} color="#DC2626" />
                  <Text style={styles.lockPillText}>잠금</Text>
                </View>
              )}
              {typeof pageNumber === 'number' && !isLocked && (
                <View style={styles.pagePill}>
                  <Text style={styles.pagePillText}>P.{pageNumber}쪽</Text>
                </View>
              )}
              {item.isOnboardingSample && (
                <View style={styles.samplePill}>
                  <Text style={styles.samplePillText}>{UI_MESSAGES.ONBOARDING_SAMPLE_BADGE}</Text>
                </View>
              )}
              <Text style={[styles.indexItemTitle, { flexShrink: 1 }]} numberOfLines={1}>
                {displayTitle}
              </Text>
            </View>
            <Text style={styles.indexItemSnippet} numberOfLines={2}>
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
          </View>
        </TouchableOpacity>
        {primaryLink && (
          <TouchableOpacity
            style={{
              backgroundColor:
                sourceLinkStatus === 'locked'
                  ? '#FEF2F2'
                  : sourceLinkStatus === 'missing' ||
                    sourceLinkStatus === 'in_trash' ||
                    sourceLinkStatus === 'ambiguous'
                  ? '#FFFBEB'
                  : '#EEF2FF',
              borderWidth: 1,
              borderColor:
                sourceLinkStatus === 'locked'
                  ? '#FECACA'
                  : sourceLinkStatus === 'missing' ||
                    sourceLinkStatus === 'in_trash' ||
                    sourceLinkStatus === 'ambiguous'
                  ? '#FDE68A'
                  : '#C7D2FE',
              paddingHorizontal: 7,
              paddingVertical: 3,
              borderRadius: 6,
            }}
            onPress={() => {
              setSearchScrollOffset(lastScrollYRef.current);
              openPdfSourceLink(primaryLink);
            }}
            accessibilityRole="button"
            accessibilityLabel="발췌 원문 PDF 보기"
          >
            <Text
              style={{
                fontSize: 10.5,
                fontWeight: '800',
                color:
                  sourceLinkStatus === 'locked'
                    ? '#DC2626'
                    : sourceLinkStatus === 'missing' ||
                      sourceLinkStatus === 'in_trash' ||
                      sourceLinkStatus === 'ambiguous'
                    ? '#B45309'
                    : '#4338CA',
              }}
            >
              {sourceLinkStatus === 'locked' ? '🔒 원문' : '원문 보기'}
            </Text>
          </TouchableOpacity>
        )}
        <ChevronRight size={14} color="#94A3B8" />
      </View>
    );
  };

  return (
    <View style={[styles.container, isSearchingText && styles.containerExpanded]}>
      {/* Search Input Row + Scope Chips right beside input */}
      <View style={styles.searchTopRow}>
        <View style={styles.inputWrapper}>
          <Search size={16} color="#64748B" />
          <TextInput
            ref={searchInputRef}
            style={[
              styles.input,
              Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : null,
            ]}
            placeholder="메모·PDF 검색"
            accessibilityLabel="메모·PDF 검색"
            autoFocus
            placeholderTextColor="#64748B"
            value={filters.searchQuery}
            onChangeText={(txt) => {
              setSearchQuery(txt);
              setSearchScrollOffset(0);
            }}
            onSubmitEditing={() => {
              const q = filters.searchQuery.trim();
              if (q.length > 0) {
                recordRecentSearchQuery(q);
                setIsFullSearchOpen(true);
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

        {/* Scope Chips beside Search Input */}
        <View style={styles.scopeChipsBeside}>
          <TouchableOpacity
            style={[
              styles.scopeChip,
              (!searchScopeToCurrentBoard || activeBoardId === 'all') && styles.scopeChipActive,
            ]}
            onPress={() => {
              setSearchScopeToCurrentBoard(false);
              setSearchScrollOffset(0);
            }}
            accessibilityRole="button"
            accessibilityLabel="전체 보드로 검색"
          >
            <Text
              style={[
                styles.scopeChipText,
                (!searchScopeToCurrentBoard || activeBoardId === 'all') && styles.scopeChipTextActive,
              ]}
            >
              전체 보드
            </Text>
          </TouchableOpacity>

          {activeBoardId !== 'all' && (
            <TouchableOpacity
              style={[styles.scopeChip, searchScopeToCurrentBoard && styles.scopeChipActiveGreen]}
              onPress={() => {
                setSearchScopeToCurrentBoard(!searchScopeToCurrentBoard);
                setSearchScrollOffset(0);
              }}
              accessibilityRole="button"
              accessibilityLabel={
                searchScopeToCurrentBoard ? '전체 보드로 검색 범위 넓히기' : '현재 보드만으로 검색 범위 좁히기'
              }
            >
              <Text
                style={[
                  styles.scopeChipText,
                  searchScopeToCurrentBoard && styles.scopeChipTextActiveGreen,
                ]}
              >
                {searchScopeToCurrentBoard ? '현재 보드만' : '현재 보드'}
              </Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={[styles.scopeChip, searchIncludeArchived && styles.scopeChipActiveAmber]}
            onPress={() => {
              setSearchIncludeArchived(!searchIncludeArchived);
              setSearchScrollOffset(0);
            }}
            accessibilityRole="button"
            accessibilityLabel="보관함 포함 여부 전환"
          >
            <Text
              style={[
                styles.scopeChipText,
                searchIncludeArchived && styles.scopeChipTextActiveAmber,
              ]}
            >
              보관 포함
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.scopeChip, showAdvancedFilters && styles.scopeChipActive]}
            onPress={() => setShowAdvancedFilters((v) => !v)}
            accessibilityRole="button"
            accessibilityLabel="정렬 및 상세 필터 열기"
          >
            <Text style={[styles.scopeChipText, showAdvancedFilters && styles.scopeChipTextActive]}>
              필터
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.scopeChip}
            onPress={() => {
              if (trimmedQuery) recordRecentSearchQuery(trimmedQuery);
              setIsFullSearchOpen(true);
            }}
            accessibilityRole="button"
            accessibilityLabel="저장한 검색 및 상세 검색 화면 열기"
          >
            <Text style={[styles.scopeChipText, { color: '#1D4ED8' }]}>저장한 검색</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* 최근 검색어 기록 칩 (개별 X 삭제 + 전체 삭제) */}
      {!isSearchingText && recentQueries.length > 0 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 6, paddingTop: 6, paddingBottom: 2, alignItems: 'center' }}
        >
          <Text style={{ fontSize: 11, fontWeight: '700', color: '#64748B', marginRight: 2 }}>
            최근 검색:
          </Text>
          {recentQueries.map((q) => (
            <View key={q} style={styles.recentChipWrap}>
              <TouchableOpacity
                onPress={() => {
                  setSearchQuery(q);
                  setSearchScrollOffset(0);
                }}
                style={styles.recentChipTextBtn}
                accessibilityRole="button"
                accessibilityLabel={`최근 검색어 ${q} 입력`}
              >
                <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#334155' }}>{q}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => removeRecentSearchQuery(q)}
                style={styles.recentChipDeleteBtn}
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
            style={styles.clearRecentBtn}
            accessibilityRole="button"
            accessibilityLabel={UI_MESSAGES.SEARCH_CLEAR_RECENT}
          >
            <Text style={styles.clearRecentText}>전체 삭제</Text>
          </TouchableOpacity>
        </ScrollView>
      )}

      {/* 활성 필터 칩 (개별 해제 + 모두 초기화) */}
      {hasActiveFilters && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.activeFiltersRow}
        >
          <Text style={{ fontSize: 11, fontWeight: '700', color: '#64748B' }}>적용 필터:</Text>
          {activeSmartBoard && (
            <TouchableOpacity
              style={styles.activeFilterChip}
              onPress={() => setActiveSmartBoardId(null)}
              accessibilityRole="button"
              accessibilityLabel={`저장한 검색 조건 해제: ${activeSmartBoard.name}`}
            >
              <Text style={styles.activeFilterChipText}>저장한 검색: {activeSmartBoard.name}</Text>
              <X size={11} color="#1D4ED8" />
            </TouchableOpacity>
          )}
          {searchScopeToCurrentBoard && activeBoardId !== 'all' && (
            <TouchableOpacity
              style={styles.activeFilterChip}
              onPress={() => setSearchScopeToCurrentBoard(false)}
              accessibilityRole="button"
              accessibilityLabel={`보드 제한 해제: ${currentBoardName}`}
            >
              <Text style={styles.activeFilterChipText}>보드: {currentBoardName}</Text>
              <X size={11} color="#1D4ED8" />
            </TouchableOpacity>
          )}
          {searchIncludeArchived && (
            <TouchableOpacity
              style={styles.activeFilterChip}
              onPress={() => setSearchIncludeArchived(false)}
              accessibilityRole="button"
              accessibilityLabel="보관함 포함 조건 해제"
            >
              <Text style={styles.activeFilterChipText}>보관 포함</Text>
              <X size={11} color="#1D4ED8" />
            </TouchableOpacity>
          )}
          {searchCategoryFilter !== 'all' && (
            <TouchableOpacity
              style={styles.activeFilterChip}
              onPress={() => setSearchCategoryFilter('all')}
              accessibilityRole="button"
            >
              <Text style={styles.activeFilterChipText}>
                분류: {QUICK_CATEGORY_FILTERS.find((c) => c.id === searchCategoryFilter)?.label}
              </Text>
              <X size={11} color="#1D4ED8" />
            </TouchableOpacity>
          )}
          {filters.selectedColor && (
            <TouchableOpacity
              style={styles.activeFilterChip}
              onPress={() => setSelectedColor(null)}
              accessibilityRole="button"
            >
              <Text style={styles.activeFilterChipText}>
                색상: {uiPrefs?.colorLabels?.[filters.selectedColor] || NOTE_COLORS[filters.selectedColor]?.name}
              </Text>
              <X size={11} color="#1D4ED8" />
            </TouchableOpacity>
          )}
          {filters.selectedTag && (
            <TouchableOpacity
              style={styles.activeFilterChip}
              onPress={() => setSelectedTag(null)}
              accessibilityRole="button"
            >
              <Text style={styles.activeFilterChipText}>#{filters.selectedTag}</Text>
              <X size={11} color="#1D4ED8" />
            </TouchableOpacity>
          )}
          {filters.onlyPinned && (
            <TouchableOpacity
              style={styles.activeFilterChip}
              onPress={toggleFilterPinned}
              accessibilityRole="button"
            >
              <Text style={styles.activeFilterChipText}>고정 메모</Text>
              <X size={11} color="#1D4ED8" />
            </TouchableOpacity>
          )}
          {filters.onlyHasImages && (
            <TouchableOpacity
              style={styles.activeFilterChip}
              onPress={toggleFilterImages}
              accessibilityRole="button"
            >
              <Text style={styles.activeFilterChipText}>사진 포함</Text>
              <X size={11} color="#1D4ED8" />
            </TouchableOpacity>
          )}
          {filters.onlyChecklist && (
            <TouchableOpacity
              style={styles.activeFilterChip}
              onPress={toggleFilterChecklist}
              accessibilityRole="button"
            >
              <Text style={styles.activeFilterChipText}>할 일 목록</Text>
              <X size={11} color="#1D4ED8" />
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={styles.resetBtn}
            onPress={handleClearAllFilters}
            accessibilityRole="button"
            accessibilityLabel="적용된 검색 및 필터 모두 초기화"
          >
            <RotateCcw size={11} color="#DC2626" />
            <Text style={styles.resetBtnText}>모두 초기화</Text>
          </TouchableOpacity>
        </ScrollView>
      )}

      {/* Sort & Filter Pills (shown when search query empty OR user toggled 필터) */}
      {(!isSearchingText || showAdvancedFilters) && (
        <>
          <View style={styles.sortBar}>
            <View style={styles.sortLabelWrap}>
              <ArrowUpDown size={12} color="#64748B" />
              <Text style={styles.sortLabel}>정렬:</Text>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.sortScrollContent}
            >
              {SORT_OPTIONS.map((opt) => {
                const isSelected = (filters.sortBy || 'updated') === opt.id;
                return (
                  <TouchableOpacity
                    key={opt.id}
                    style={[styles.sortChip, isSelected && styles.sortChipActive]}
                    onPress={() => setSortBy(opt.id)}
                  >
                    <Text
                      style={[
                        styles.sortChipText,
                        isSelected && styles.sortChipTextActive,
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.pillsScroll}
            contentContainerStyle={styles.pillsContent}
          >
            <TouchableOpacity
              style={[styles.filterPill, filters.onlyPinned && styles.filterPillActive]}
              onPress={toggleFilterPinned}
            >
              <Pin size={12} color={filters.onlyPinned ? '#FFFFFF' : '#475569'} />
              <Text
                style={[
                  styles.filterPillText,
                  filters.onlyPinned && styles.filterPillTextActive,
                ]}
              >
                고정 메모
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.filterPill,
                filters.onlyHasImages && styles.filterPillActive,
              ]}
              onPress={toggleFilterImages}
            >
              <ImageIcon size={12} color={filters.onlyHasImages ? '#FFFFFF' : '#475569'} />
              <Text
                style={[
                  styles.filterPillText,
                  filters.onlyHasImages && styles.filterPillTextActive,
                ]}
              >
                사진 포함
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.filterPill,
                filters.onlyChecklist && styles.filterPillActive,
              ]}
              onPress={toggleFilterChecklist}
            >
              <CheckSquare size={12} color={filters.onlyChecklist ? '#FFFFFF' : '#475569'} />
              <Text
                style={[
                  styles.filterPillText,
                  filters.onlyChecklist && styles.filterPillTextActive,
                ]}
              >
                할 일 목록
              </Text>
            </TouchableOpacity>

            {hasAnyOnboardingSamples && (
              <TouchableOpacity
                style={[styles.filterPill, !hideOnboardingSamples && styles.filterPillActive]}
                onPress={() => updateUiPrefs({ hideOnboardingSamples: !hideOnboardingSamples })}
                accessibilityRole="button"
              >
                <BookOpen size={12} color={!hideOnboardingSamples ? '#FFFFFF' : '#475569'} />
                <Text
                  style={[
                    styles.filterPillText,
                    !hideOnboardingSamples && styles.filterPillTextActive,
                  ]}
                >
                  {hideOnboardingSamples ? '예시 제외 중' : '예시 포함'}
                </Text>
              </TouchableOpacity>
            )}

            <View style={styles.colorFilterGroup}>
              {COLOR_KEYS.slice(0, 8).map((cKey) => {
                const isSelected = filters.selectedColor === cKey;
                const colorCfg = NOTE_COLORS[cKey];
                return (
                  <TouchableOpacity
                    key={cKey}
                    onPress={() => setSelectedColor(isSelected ? null : cKey)}
                    style={[
                      styles.colorDot,
                      { backgroundColor: colorCfg.bg, borderColor: colorCfg.cardBorder },
                      isSelected && styles.colorDotSelected,
                    ]}
                  />
                );
              })}
            </View>

            {availableTags.map((tag) => {
              const isSelected = filters.selectedTag === tag;
              return (
                <TouchableOpacity
                  key={tag}
                  onPress={() => setSelectedTag(isSelected ? null : tag)}
                  style={[styles.tagChip, isSelected && styles.tagChipSelected]}
                >
                  <Tag size={10} color={isSelected ? '#FFFFFF' : '#64748B'} />
                  <Text
                    style={[styles.tagChipText, isSelected && styles.tagChipTextActive]}
                  >
                    #{tag}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </>
      )}

      {/* 단일 통합 검색 결과 목록 (검색어 입력 시 전체 건수 제한 없이 단일 목록 표시) */}
      {isSearchingText && (
        <View style={styles.unifiedResultsContainer}>
          <View style={styles.indexHeader}>
            <Text style={styles.indexTitle} numberOfLines={1} accessibilityLiveRegion="polite">
              통합 검색 결과 ({filteredMatches.length}건) ·{' '}
              {effectiveSearchBoardId === 'all' ? '전체 보드' : `현재 보드(${currentBoardName})`}
            </Text>
            <TouchableOpacity
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 3,
                backgroundColor: '#2563EB',
                paddingHorizontal: 9,
                paddingVertical: 4,
                borderRadius: 8,
              }}
              onPress={() => {
                if (trimmedQuery) recordRecentSearchQuery(trimmedQuery);
                setIsFullSearchOpen(true);
              }}
              accessibilityRole="button"
              accessibilityLabel={`전체 검색 결과 ${indexedMatches.length}건 모두 보기`}
            >
              <Text style={{ fontSize: 11, fontWeight: '800', color: '#FFFFFF' }}>
                상세 화면
              </Text>
              <ChevronRight size={12} color="#FFFFFF" />
            </TouchableOpacity>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 6, paddingBottom: 6 }}
          >
            {QUICK_CATEGORY_FILTERS.map((cat) => {
              const active = searchCategoryFilter === cat.id;
              const cnt = categoryCounts[cat.id];
              return (
                <TouchableOpacity
                  key={cat.id}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    paddingHorizontal: 9,
                    paddingVertical: 4,
                    borderRadius: 12,
                    backgroundColor: active ? '#1E293B' : '#FFFFFF',
                    borderWidth: 1,
                    borderColor: active ? '#0F172A' : '#CBD5E1',
                  }}
                  onPress={() => setSearchCategoryFilter(cat.id)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`${cat.label} 필터 ${cnt}건`}
                >
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '700',
                      color: active ? '#FFFFFF' : '#475569',
                    }}
                  >
                    {cat.label} {cnt}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {filteredMatches.length > 0 ? (
            <FlatList
              ref={resultsListRef}
              data={filteredMatches}
              keyExtractor={(item) => item.key}
              renderItem={renderMatchCard}
              style={styles.unifiedFlatList}
              contentContainerStyle={{ paddingBottom: 80 }}
              onScroll={handleScroll}
              onMomentumScrollEnd={handleScrollEnd}
              onScrollEndDrag={handleScrollEnd}
              scrollEventThrottle={64}
              keyboardShouldPersistTaps="handled"
            />
          ) : (
            <View style={{ paddingVertical: 20, alignItems: 'center', gap: 8 }}>
              <Text style={styles.indexEmptyText}>
                {activeBoardId !== 'all' && searchScopeToCurrentBoard
                  ? `현재 보드(${currentBoardName}) 0건 → 전체 보드에서 찾기`
                  : '선택한 필터에 일치하는 결과가 없습니다.'}
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {activeBoardId !== 'all' && searchScopeToCurrentBoard && (
                  <TouchableOpacity
                    onPress={() => setSearchScopeToCurrentBoard(false)}
                    accessibilityRole="button"
                    accessibilityLabel="전체 보드로 검색 범위 확장"
                    style={{
                      backgroundColor: '#2563EB',
                      paddingHorizontal: 12,
                      paddingVertical: 7,
                      borderRadius: 999,
                    }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '800', color: '#FFFFFF' }}>
                      전체 보드에서 찾기
                    </Text>
                  </TouchableOpacity>
                )}
                {hasActiveFilters && (
                  <TouchableOpacity
                    onPress={handleClearAllFilters}
                    accessibilityRole="button"
                    style={{
                      backgroundColor: '#FFFFFF',
                      borderWidth: 1,
                      borderColor: '#CBD5E1',
                      paddingHorizontal: 12,
                      paddingVertical: 7,
                      borderRadius: 999,
                    }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '700', color: '#334155' }}>
                      모든 필터 초기화
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          )}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 8,
  },
  inputWrapper: {
    flex: 1,
    minWidth: 180,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 40,
    gap: 8,
  },
  input: {
    flex: 1,
    fontSize: 13.5,
    color: '#0F172A',
    paddingVertical: 0,
  },
  sortBar: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    gap: 6,
  },
  sortLabelWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  sortLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
  },
  sortScrollContent: {
    gap: 6,
    paddingRight: 10,
  },
  sortChip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  sortChipActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#3B82F6',
  },
  sortChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
  },
  sortChipTextActive: {
    color: '#1D4ED8',
    fontWeight: '700',
  },
  pillsScroll: {
    marginTop: 8,
  },
  pillsContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingRight: 12,
  },
  resetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FEE2E2',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
  },
  resetBtnText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#DC2626',
  },
  filterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
  },
  filterPillActive: {
    backgroundColor: '#0F172A',
    borderColor: '#0F172A',
  },
  filterPillText: {
    fontSize: 11.5,
    color: '#475569',
    fontWeight: '500',
  },
  filterPillTextActive: {
    color: '#FFFFFF',
  },
  colorFilterGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 4,
  },
  colorDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
  },
  colorDotSelected: {
    borderColor: '#0F172A',
    transform: [{ scale: 1.2 }],
  },
  tagChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 4.5,
    borderRadius: 10,
  },
  tagChipSelected: {
    backgroundColor: '#3B82F6',
  },
  tagChipText: {
    fontSize: 11,
    color: '#475569',
    fontWeight: '500',
  },
  tagChipTextActive: {
    color: '#FFFFFF',
  },
  indexBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginTop: 8,
    padding: 10,
  },
  indexHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  indexTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  indexTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#1D4ED8',
  },
  indexListScroll: {
    maxHeight: 180,
  },
  indexResultItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    padding: 8,
    marginVertical: 3,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 8,
  },
  indexItemColorDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  indexItemTextWrap: {
    flex: 1,
  },
  indexItemTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0F172A',
  },
  indexItemSnippet: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 1,
  },
  indexEmptyText: {
    fontSize: 12,
    color: '#94A3B8',
    paddingVertical: 6,
    textAlign: 'center',
  },
  containerExpanded: {
    flex: 1,
  },
  searchTopRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  scopeChipsBeside: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 4,
  },
  scopeChip: {
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  scopeChipActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#93C5FD',
  },
  scopeChipActiveGreen: {
    backgroundColor: '#ECFDF5',
    borderColor: '#6EE7B7',
  },
  scopeChipActiveAmber: {
    backgroundColor: '#FEF3C7',
    borderColor: '#FCD34D',
  },
  scopeChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  scopeChipTextActive: {
    color: '#1D4ED8',
  },
  scopeChipTextActiveGreen: {
    color: '#047857',
  },
  scopeChipTextActiveAmber: {
    color: '#B45309',
  },
  recentChipWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    paddingLeft: 8,
    paddingRight: 4,
    paddingVertical: 3,
    gap: 4,
  },
  recentChipTextBtn: {
    paddingVertical: 1,
  },
  recentChipDeleteBtn: {
    padding: 2,
    borderRadius: 8,
  },
  clearRecentBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  clearRecentText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
  },
  activeFiltersRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingTop: 6,
    paddingBottom: 2,
  },
  activeFilterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#93C5FD',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  activeFilterChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  unifiedResultsContainer: {
    flex: 1,
    marginTop: 8,
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 10,
  },
  unifiedFlatList: {
    flex: 1,
  },
  locationBadge: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 5,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  locationBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#1D4ED8',
  },
  lockPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 5,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  lockPillText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#DC2626',
  },
  pagePill: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 5,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  pagePillText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#1D4ED8',
  },
  samplePill: {
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 5,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  samplePillText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#B45309',
  },
  highlightText: {
    backgroundColor: '#FEF08A',
    color: '#0F172A',
    fontWeight: '800',
  },
});
