import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Modal,
  Platform,
  useWindowDimensions,
} from 'react-native';
import {
  LayoutGrid,
  List,
  Move,
  Search,
  Plus,
  StickyNote,
  Briefcase,
  Coffee,
  Lightbulb,
  BookOpen,
  Folder,
  Layers,
  Settings,
  X,
  Database,
  Trash2,
  Calendar,
  Pencil,
} from 'lucide-react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNoteStore } from '../store/useNoteStore';
import { Board, ViewMode } from '../types/note';
import { UI_MESSAGES } from '../constants/uiMessages';
import { consumeSearchFocusRestore } from '../utils/searchFocus';
import { useWebEscapeKey } from '../utils/useWebEscapeKey';
import { isOnboardingSampleNote } from '../utils/unifiedSearch';

const BOARD_ICONS: Record<string, any> = {
  Layers,
  Briefcase,
  Coffee,
  Lightbulb,
  BookOpen,
  Folder,
};

interface HeaderProps {
  onOpenBackupModal: () => void;
}

export const Header: React.FC<HeaderProps> = ({ onOpenBackupModal }) => {
  const {
    notes,
    boards,
    activeBoardId,
    setActiveBoardId,
    viewMode,
    setViewMode,
    filters,
    setListLayout,
    isSearchOpen,
    setIsSearchOpen,
    isFullSearchOpen,
    addBoard,
    renameBoard,
    getBoardDeleteImpact,
    deleteBoard,
    openTrashModal,
  } = useNoteStore();

  const searchBtnRef = useRef<any>(null);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    if (!isSearchOpen && !isFullSearchOpen && consumeSearchFocusRestore()) {
      if (searchBtnRef.current && typeof searchBtnRef.current.focus === 'function') {
        searchBtnRef.current.focus();
      } else if (typeof document !== 'undefined') {
        const btn = document.querySelector?.('[aria-label="통합 검색 열기"]') as HTMLElement | null;
        btn?.focus?.();
      }
    }
  }, [isSearchOpen, isFullSearchOpen]);

  const { width } = useWindowDimensions();
  const isCompactWidth = width < 640;
  const [isAddBoardModalOpen, setIsAddBoardModalOpen] = useState(false);
  const [editingBoardId, setEditingBoardId] = useState<string | null>(null);
  const [newBoardName, setNewBoardName] = useState('');
  const [selectedBoardIcon, setSelectedBoardIcon] = useState<string>('Folder');
  const [deletingBoard, setDeletingBoard] = useState<Board | null>(null);
  const [deleteTargetBoardId, setDeleteTargetBoardId] = useState<string>('all');
  const [isBoardSearchOpen, setIsBoardSearchOpen] = useState(false);
  const [boardSearchText, setBoardSearchText] = useState('');

  const trimmedBoardSearch = boardSearchText.trim().toLowerCase();
  const matchedBoardsByQuery = trimmedBoardSearch
    ? boards.filter((b) => b.name.toLowerCase().includes(trimmedBoardSearch))
    : boards;
  const filteredBoards = trimmedBoardSearch
    ? boards.filter(
        (b) => b.id === activeBoardId || b.name.toLowerCase().includes(trimmedBoardSearch)
      )
    : boards;
  const hasNoBoardSearchMatches = Boolean(trimmedBoardSearch) && matchedBoardsByQuery.length === 0;

  useWebEscapeKey(isAddBoardModalOpen && !deletingBoard, () => setIsAddBoardModalOpen(false));
  useWebEscapeKey(Boolean(deletingBoard), () => setDeletingBoard(null), { priority: 20 });
  useWebEscapeKey(
    isBoardSearchOpen && !isAddBoardModalOpen && !deletingBoard,
    () => {
      setBoardSearchText('');
      setIsBoardSearchOpen(false);
    },
    { priority: 15 }
  );

  const activeNotes = notes.filter(
    (n) => !n.isDeleted && !n.isArchived && !isOnboardingSampleNote(n)
  );
  const deletedCount = notes.filter((n) => n.isDeleted).length;
  const activeBoard = boards.find((b) => b.id === activeBoardId) || boards[0];

  const getBoardNoteCount = (boardId: string) =>
    boardId === 'all'
      ? activeNotes.length
      : activeNotes.filter((n) => n.boardId === boardId).length;

  const openCreateBoardModal = () => {
    setEditingBoardId(null);
    setNewBoardName('');
    setSelectedBoardIcon('Folder');
    setIsAddBoardModalOpen(true);
  };

  const openEditBoardModal = (board: Board) => {
    if (board.id === 'all') return;
    setEditingBoardId(board.id);
    setNewBoardName(board.name);
    setSelectedBoardIcon(board.icon || 'Folder');
    setIsAddBoardModalOpen(true);
  };

  const openDeleteBoardModal = (board: Board) => {
    if (board.id === 'all') return;
    const candidates = boards.filter((item) => item.id !== board.id);
    const defaultTarget =
      board.id === 'ideas'
        ? 'all'
        : candidates.find((item) => item.id === 'ideas')?.id ||
          candidates.find((item) => item.id !== 'all')?.id ||
          'all';
    setDeleteTargetBoardId(defaultTarget);
    setDeletingBoard(board);
  };

  const handleConfirmDeleteBoard = () => {
    if (!deletingBoard) return;
    deleteBoard(deletingBoard.id, { targetBoardId: deleteTargetBoardId });
    setDeletingBoard(null);
  };

  const handleSaveBoardModal = () => {
    if (!newBoardName.trim()) return;
    if (editingBoardId) {
      renameBoard(editingBoardId, newBoardName.trim(), selectedBoardIcon);
    } else {
      addBoard(newBoardName.trim(), selectedBoardIcon);
    }
    setEditingBoardId(null);
    setNewBoardName('');
    setSelectedBoardIcon('Folder');
    setIsAddBoardModalOpen(false);
  };

  const isListLayout = filters.listLayout === 'list';

  const renderViewSwitcher = () => (
    <View
      style={styles.viewSegmentGroup}
      accessibilityRole="tablist"
      accessibilityLabel="보기 방식 전환"
    >
      {(
        [
          {
            id: 'grid',
            label: '그리드',
            icon: LayoutGrid,
            activeColor: '#1D4ED8',
            isActive: viewMode === 'grid' && !isListLayout,
            onSelect: () => {
              setListLayout('grid');
              setViewMode('grid');
            },
          },
          {
            id: 'list',
            label: '리스트',
            icon: List,
            activeColor: '#0F172A',
            isActive: viewMode === 'grid' && isListLayout,
            onSelect: () => {
              setListLayout('list');
              setViewMode('grid');
            },
          },
          {
            id: 'canvas',
            label: '캔버스',
            icon: Move,
            activeColor: '#B45309',
            isActive: viewMode === 'canvas',
            onSelect: () => setViewMode('canvas'),
          },
          {
            id: 'calendar',
            label: '달력',
            icon: Calendar,
            activeColor: '#047857',
            isActive: viewMode === 'calendar',
            onSelect: () => setViewMode('calendar'),
          },
        ] as const
      ).map((item) => {
        const IconComp = item.icon;
        return (
          <TouchableOpacity
            key={item.id}
            style={[
              styles.segmentBtn,
              item.isActive && styles.segmentBtnActive,
              item.isActive && { borderColor: item.activeColor },
            ]}
            onPress={item.onSelect}
            accessibilityRole="tab"
            accessibilityState={{ selected: item.isActive }}
            aria-selected={item.isActive}
            accessibilityLabel={`${item.label} 보기로 전환`}
            activeOpacity={0.8}
          >
            <IconComp size={13} color={item.isActive ? item.activeColor : '#64748B'} />
            <Text
              style={[
                styles.segmentText,
                item.isActive && { color: item.activeColor, fontWeight: '800' },
              ]}
            >
              {item.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );

  return (
    <View style={styles.container}>
      {/* Row 1: 현재 보드 타이틀 · 검색 · (넓은 화면일 때 보기 전환) · 유틸리티 */}
      <View style={styles.topBar}>
        <View style={styles.brandContainer}>
          <View style={styles.brandIconWrapper}>
            <StickyNote size={18} color="#D97706" />
          </View>
          <View style={{ flexShrink: 1 }}>
            <Text style={styles.brandTitle} numberOfLines={1}>
              {activeBoard?.name || '전체'}
            </Text>
            <Text style={styles.brandBadge}>StickyCraft PRO</Text>
          </View>
        </View>

        <View style={styles.actionControls}>
          {!isCompactWidth && (
            <View style={styles.inlineViewSwitchWrap}>
              <Text style={styles.sectionMiniLabel}>보기 방식</Text>
              {renderViewSwitcher()}
            </View>
          )}

          {/* 통합 검색 버튼 (항상 명확하게 접근 가능) */}
          <TouchableOpacity
            ref={searchBtnRef}
            style={[styles.searchPillBtn, isSearchOpen && styles.searchPillBtnActive]}
            onPress={() => setIsSearchOpen(!isSearchOpen)}
            accessibilityRole="button"
            accessibilityState={{ selected: isSearchOpen }}
            accessibilityLabel={isSearchOpen ? '검색 닫기' : '통합 검색 열기'}
            activeOpacity={0.8}
          >
            <Search size={16} color={isSearchOpen ? '#FFFFFF' : '#334155'} />
            <Text style={[styles.searchPillText, isSearchOpen && styles.searchPillTextActive]}>
              검색
            </Text>
          </TouchableOpacity>

          {/* 휴지통 및 보관함 */}
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={() => openTrashModal('trash')}
            accessibilityRole="button"
            accessibilityLabel={
              deletedCount > 0 ? `휴지통 열기 (${deletedCount}개 항목)` : '휴지통 및 보관함 열기'
            }
          >
            <Ionicons name="trash-outline" size={18} color="#475569" />
            {deletedCount > 0 && (
              <View style={styles.trashBadge}>
                <Text style={styles.trashBadgeText}>
                  {deletedCount > 9 ? '9+' : deletedCount}
                </Text>
              </View>
            )}
          </TouchableOpacity>

          {/* 설정 및 백업 */}
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={onOpenBackupModal}
            accessibilityRole="button"
            accessibilityLabel="설정 및 백업 열기"
          >
            <Settings size={18} color="#475569" />
          </TouchableOpacity>
        </View>
      </View>

      {/* 모바일(좁은 화면): 보기 방식 전용 줄로 명확히 분리 */}
      {isCompactWidth && (
        <View style={styles.compactViewBar}>
          <Text style={styles.sectionMiniLabel}>보기 방식</Text>
          {renderViewSwitcher()}
        </View>
      )}

      {/* 보드(분류) 탐색 탭 바 — 어떤 메모를 볼지 선택 */}
      <View style={styles.boardTabBar}>
        {isBoardSearchOpen && (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              paddingHorizontal: 12,
              paddingTop: 4,
              paddingBottom: 6,
            }}
          >
            <Search size={13} color="#64748B" />
            <TextInput
              style={{
                flex: 1,
                backgroundColor: '#F8FAFC',
                borderWidth: 1,
                borderColor: '#CBD5E1',
                borderRadius: 8,
                paddingHorizontal: 8,
                paddingVertical: 4,
                fontSize: 12,
                color: '#0F172A',
              }}
              placeholder="보드 이름으로 찾기..."
              placeholderTextColor="#64748B"
              value={boardSearchText}
              onChangeText={setBoardSearchText}
              autoFocus
              accessibilityLabel="보드 이름으로 검색"
            />
            <TouchableOpacity
              onPress={() => {
                setBoardSearchText('');
                setIsBoardSearchOpen(false);
              }}
              accessibilityRole="button"
              accessibilityLabel="보드 검색 닫기"
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            >
              <X size={14} color="#64748B" />
            </TouchableOpacity>
          </View>
        )}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.boardTabsScroll}
        >
          <Text style={styles.sectionMiniLabel}>보드</Text>
          {boards.length >= 5 && !isBoardSearchOpen && (
            <TouchableOpacity
              onPress={() => setIsBoardSearchOpen(true)}
              accessibilityRole="button"
              accessibilityLabel="보드 이름으로 검색 열기"
              style={{
                padding: 5,
                borderRadius: 7,
                backgroundColor: '#F1F5F9',
              }}
            >
              <Search size={12} color="#475569" />
            </TouchableOpacity>
          )}
          {hasNoBoardSearchMatches && (
            <Text style={{ fontSize: 11, fontWeight: '700', color: '#B45309', alignSelf: 'center', marginRight: 4 }}>
              일치하는 보드 없음 (현재 보드 유지)
            </Text>
          )}
          {filteredBoards.map((b) => {
            const isActive = activeBoardId === b.id;
            const IconComponent = BOARD_ICONS[b.icon] || Folder;
            const boardCount = getBoardNoteCount(b.id);
            return (
              <View
                key={b.id}
                style={[styles.boardTab, isActive && styles.boardTabActive]}
              >
                <TouchableOpacity
                  style={styles.boardTabTouchInner}
                  onPress={() => setActiveBoardId(b.id)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: isActive }}
                  accessibilityLabel={`${b.name} 보드 보기 (${boardCount}개)`}
                  activeOpacity={0.7}
                >
                  <IconComponent
                    size={14}
                    color={isActive ? '#FFFFFF' : '#64748B'}
                  />
                  <Text
                    style={[
                      styles.boardTabText,
                      isActive && styles.boardTabTextActive,
                    ]}
                  >
                    {b.name}
                  </Text>
                  <View
                    style={[
                      styles.boardCountBadge,
                      isActive && styles.boardCountBadgeActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.boardCountText,
                        isActive && styles.boardCountTextActive,
                      ]}
                    >
                      {boardCount}
                    </Text>
                  </View>
                </TouchableOpacity>
                {(b.id.startsWith('board_') || (isActive && b.id !== 'all')) && (
                  <TouchableOpacity
                    style={styles.deleteBoardMiniBtn}
                    onPress={() => openEditBoardModal(b)}
                    accessibilityRole="button"
                    accessibilityLabel={`${b.name} 보드 이름 변경`}
                    hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
                  >
                    <Pencil size={11} color={isActive ? '#CBD5E1' : '#94A3B8'} />
                  </TouchableOpacity>
                )}
                {b.id.startsWith('board_') && (
                  <TouchableOpacity
                    style={styles.deleteBoardMiniBtn}
                    onPress={() => openDeleteBoardModal(b)}
                    accessibilityRole="button"
                    accessibilityLabel={`${b.name} 보드 삭제`}
                    hitSlop={{ top: 6, bottom: 6, left: 4, right: 6 }}
                  >
                    <X size={12} color={isActive ? '#CBD5E1' : '#94A3B8'} />
                  </TouchableOpacity>
                )}
              </View>
            );
          })}

          <TouchableOpacity
            style={styles.addBoardBtn}
            onPress={openCreateBoardModal}
            accessibilityRole="button"
            accessibilityLabel="새 보드 추가"
          >
            <Plus size={14} color="#64748B" />
            <Text style={styles.addBoardBtnText}>새 보드</Text>
          </TouchableOpacity>
        </ScrollView>
      </View>

      {/* Add / Rename Board Modal */}
      <Modal
        visible={isAddBoardModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsAddBoardModalOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <View
            style={styles.modalCard}
            accessibilityViewIsModal
            role="dialog"
            aria-modal={true}
            accessibilityLabel={editingBoardId ? '보드 이름 및 아이콘 수정' : '새 보드 만들기'}
          >
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingBoardId ? '보드 이름 · 아이콘 수정' : '새 워크스페이스 보드 만들기'}
              </Text>
              <TouchableOpacity
                onPress={() => setIsAddBoardModalOpen(false)}
                accessibilityRole="button"
                accessibilityLabel="보드 모달 닫기"
              >
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>
            <TextInput
              style={[
                styles.boardInput,
                Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : null,
              ]}
              placeholder="보드 이름 입력 (예: 2026 자료구조, 여행 계획)"
              placeholderTextColor="#94A3B8"
              value={newBoardName}
              onChangeText={setNewBoardName}
              onSubmitEditing={handleSaveBoardModal}
              autoFocus
            />

            <Text style={styles.iconPickerLabel}>보드 아이콘 선택</Text>
            <View style={styles.iconPickerRow}>
              {Object.keys(BOARD_ICONS).map((iconKey) => {
                const IconComp = BOARD_ICONS[iconKey];
                const isSelected = selectedBoardIcon === iconKey;
                return (
                  <TouchableOpacity
                    key={iconKey}
                    style={[styles.iconPickerOption, isSelected && styles.iconPickerOptionActive]}
                    onPress={() => setSelectedBoardIcon(iconKey)}
                  >
                    <IconComp size={18} color={isSelected ? '#2563EB' : '#64748B'} />
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.modalActions}>
              {editingBoardId && editingBoardId.startsWith('board_') && (
                <TouchableOpacity
                  style={styles.deleteFromEditBtn}
                  onPress={() => {
                    const target = boards.find((item) => item.id === editingBoardId);
                    setIsAddBoardModalOpen(false);
                    if (target) openDeleteBoardModal(target);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="이 보드 삭제 확인 열기"
                >
                  <Text style={styles.deleteFromEditText}>보드 삭제</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setIsAddBoardModalOpen(false)}
              >
                <Text style={styles.cancelBtnText}>취소</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.confirmBtn}
                onPress={handleSaveBoardModal}
              >
                <Text style={styles.confirmBtnText}>
                  {editingBoardId ? '변경 저장' : '보드 생성'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Delete Board Impact & Target Board Picker Modal */}
      {deletingBoard && (() => {
        const impact = getBoardDeleteImpact(deletingBoard.id);
        const targetBoards = boards.filter((item) => item.id !== deletingBoard.id);
        return (
          <Modal
            visible={true}
            transparent
            animationType="fade"
            onRequestClose={() => setDeletingBoard(null)}
          >
            <View style={styles.modalOverlay}>
              <View
            style={styles.modalCard}
            accessibilityViewIsModal
            role="dialog"
            aria-modal={true}
            accessibilityLabel={UI_MESSAGES.BOARD_DELETE_CONFIRM_TITLE}
          >
                <View style={styles.modalHeader}>
                  <Text style={styles.modalTitle}>{UI_MESSAGES.BOARD_DELETE_CONFIRM_TITLE}</Text>
                  <TouchableOpacity
                    onPress={() => setDeletingBoard(null)}
                    accessibilityRole="button"
                    accessibilityLabel="보드 삭제 확인 닫기"
                  >
                    <X size={20} color="#64748B" />
                  </TouchableOpacity>
                </View>

                <Text style={styles.deleteConfirmLead}>
                  &apos;{deletingBoard.name}&apos; 보드를 삭제하면 아래 항목이 함께 정리됩니다.
                </Text>

                <View style={styles.impactBox}>
                  <Text style={styles.impactSummaryText}>
                    {`메모 ${impact.noteCount}개 → 이동할 보드 선택, 다른 보드와 연결 ${impact.crossBoardLinkCount}개`}
                  </Text>
                  {impact.smartBoardCount > 0 && (
                    <Text style={styles.impactSubText}>
                      저장한 검색(스마트 보드) {impact.smartBoardCount}개가 이 보드를 참조합니다.
                    </Text>
                  )}
                  {impact.noteCount === 0 && (
                    <Text style={styles.impactSubText}>{UI_MESSAGES.BOARD_DELETE_EMPTY_NOTE}</Text>
                  )}
                </View>

                <Text style={styles.iconPickerLabel}>{UI_MESSAGES.BOARD_DELETE_TARGET_LABEL}</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.deleteTargetRow}
                >
                  {targetBoards.map((candidate) => {
                    const selected = deleteTargetBoardId === candidate.id;
                    const label =
                      candidate.id === 'all' ? '전체 메모 (미분류)' : candidate.name;
                    return (
                      <TouchableOpacity
                        key={candidate.id}
                        style={[
                          styles.deleteTargetChip,
                          selected && styles.deleteTargetChipActive,
                        ]}
                        onPress={() => setDeleteTargetBoardId(candidate.id)}
                        accessibilityRole="button"
                        accessibilityLabel={`삭제 보드 메모를 ${label}로 이동`}
                      >
                        <Text
                          style={[
                            styles.deleteTargetChipText,
                            selected && styles.deleteTargetChipTextActive,
                          ]}
                        >
                          {label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>

                <View style={styles.modalActions}>
                  <TouchableOpacity
                    style={styles.cancelBtn}
                    onPress={() => setDeletingBoard(null)}
                    accessibilityRole="button"
                    accessibilityLabel="보드 삭제 취소"
                  >
                    <Text style={styles.cancelBtnText}>취소</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.confirmBtn, { backgroundColor: '#DC2626' }]}
                    onPress={handleConfirmDeleteBoard}
                    accessibilityRole="button"
                    accessibilityLabel="보드 삭제 및 메모 이동 실행"
                  >
                    <Text style={styles.confirmBtnText}>
                      {impact.noteCount > 0 ? '이동 후 삭제' : '보드 삭제'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          </Modal>
        );
      })()}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 8,
  },
  brandContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
    marginRight: 8,
  },
  brandIconWrapper: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: -0.3,
  },
  brandBadge: {
    fontSize: 10,
    fontWeight: '700',
    color: '#B45309',
    letterSpacing: 0.2,
  },
  actionControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  inlineViewSwitchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginRight: 4,
  },
  compactViewBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 6,
    backgroundColor: '#F8FAFC',
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  sectionMiniLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: '#64748B',
    marginRight: 2,
  },
  searchPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: 18,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  searchPillBtnActive: {
    backgroundColor: '#0F172A',
    borderColor: '#0F172A',
  },
  searchPillText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#334155',
  },
  searchPillTextActive: {
    color: '#FFFFFF',
  },
  viewSegmentGroup: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: 16,
    padding: 2,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  segmentBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    minHeight: 29,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  segmentBtnActive: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  segmentText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
  },
  segmentTextActive: {
    color: '#2563EB',
    fontWeight: '700',
  },
  trashBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    backgroundColor: '#B91C1C',
    borderRadius: 9,
    minWidth: 16,
    height: 16,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  trashBadgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '800',
  },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  iconBtnActive: {
    backgroundColor: '#0F172A',
    borderColor: '#0F172A',
  },
  boardTabBar: {
    paddingVertical: 7,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  boardTabsScroll: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
  },
  boardTab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 32,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 16,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  boardTabTouchInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  deleteBoardMiniBtn: {
    marginLeft: 2,
    padding: 2,
  },
  boardTabActive: {
    backgroundColor: '#0F172A',
  },
  boardTabText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
  },
  boardTabTextActive: {
    color: '#FFFFFF',
  },
  boardCountBadge: {
    backgroundColor: '#E2E8F0',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 8,
    minWidth: 18,
    alignItems: 'center',
  },
  boardCountBadgeActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
  },
  boardCountText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#475569',
  },
  boardCountTextActive: {
    color: '#FFFFFF',
  },
  addBoardBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#CBD5E1',
  },
  addBoardBtnText: {
    fontSize: 11.5,
    color: '#64748B',
    fontWeight: '500',
  },
  // Modal styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.25,
    shadowRadius: 15,
    elevation: 8,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0F172A',
  },
  boardInput: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    color: '#0F172A',
    marginBottom: 14,
  },
  iconPickerLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#64748B',
    marginBottom: 8,
  },
  iconPickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 18,
  },
  iconPickerOption: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconPickerOptionActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#3B82F6',
    borderWidth: 1.5,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
  },
  cancelBtn: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 8,
  },
  cancelBtnText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: '#64748B',
  },
  confirmBtn: {
    backgroundColor: '#0F172A',
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 8,
  },
  confirmBtnText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  deleteFromEditBtn: {
    marginRight: 'auto',
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 8,
    backgroundColor: '#FEF2F2',
  },
  deleteFromEditText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#DC2626',
  },
  deleteConfirmLead: {
    fontSize: 13,
    color: '#334155',
    marginBottom: 10,
    lineHeight: 19,
  },
  impactBox: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 10,
    padding: 10,
    marginBottom: 14,
    gap: 4,
  },
  impactSummaryText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#991B1B',
  },
  impactSubText: {
    fontSize: 11.5,
    color: '#B91C1C',
  },
  deleteTargetRow: {
    gap: 6,
    paddingBottom: 14,
  },
  deleteTargetChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  deleteTargetChipActive: {
    backgroundColor: '#0F172A',
    borderColor: '#0F172A',
  },
  deleteTargetChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  deleteTargetChipTextActive: {
    color: '#FFFFFF',
  },
});
