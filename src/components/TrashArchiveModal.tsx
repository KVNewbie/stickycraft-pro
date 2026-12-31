import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
  TextInput,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BatchNoteUndoSnapshot, useNoteStore } from '../store/useNoteStore';
import { NOTE_COLORS } from '../constants/colors';
import { Note } from '../types/note';
import { UI_MESSAGES } from '../constants/uiMessages';
import { getNoteDisplayTitle, noteMatchesSearchQuery } from '../utils/unifiedSearch';
import { restoreFocusBySelectors, useWebEscapeKey } from '../utils/useWebEscapeKey';

interface Props {
  visible: boolean;
  onClose: () => void;
  initialTab?: 'trash' | 'archive';
}

function summarizeTrashAttachments(targetNotes: Note[]): string {
  let imageCount = 0;
  let audioCount = 0;
  let pdfCount = 0;
  let excerptCount = 0;
  for (const n of targetNotes) {
    if (!n) continue;
    imageCount += Array.isArray(n.images) ? n.images.length : 0;
    audioCount += Array.isArray(n.audioNotes) ? n.audioNotes.length : 0;
    if (
      n.noteType === 'pdf' ||
      Boolean(Array.isArray(n.pdfPages) && n.pdfPages.length > 0) ||
      Boolean(n.pdfName)
    ) {
      pdfCount += 1;
    }
    excerptCount += Array.isArray(n.excerptBlocks) ? n.excerptBlocks.length : 0;
  }
  const parts: string[] = [];
  if (pdfCount > 0) parts.push(`PDF 문서 ${pdfCount}개`);
  if (imageCount > 0) parts.push(`이미지 ${imageCount}개`);
  if (audioCount > 0) parts.push(`음성 ${audioCount}개`);
  if (excerptCount > 0) parts.push(`발췌 블록 ${excerptCount}개`);
  return parts.length > 0 ? parts.join(' · ') : '첨부파일 없음';
}

export const TrashArchiveModal: React.FC<Props> = ({
  visible,
  onClose,
  initialTab = 'trash',
}) => {
  const {
    notes,
    boards,
    restoreNoteToBoard,
    permanentDeleteNote,
    emptyTrash,
    toggleArchiveNote,
    deleteNote,
    lastArchiveUndo,
    undoLastArchive,
    batchUpdateNotes,
    undoBatchNoteUpdate,
  } = useNoteStore();

  const [activeTab, setActiveTab] = useState<'trash' | 'archive'>(initialTab);
  const [feedback, setFeedback] = useState('');
  const [pendingBoardPickNoteId, setPendingBoardPickNoteId] = useState<string | null>(null);
  const [pendingDeleteConfirm, setPendingDeleteConfirm] = useState<{
    mode: 'single' | 'empty';
    noteId?: string;
    title?: string;
    count: number;
    summary: string;
  } | null>(null);

  const [archiveSearchQuery, setArchiveSearchQuery] = useState('');
  const [archiveBoardFilter, setArchiveBoardFilter] = useState<string>('all');
  const [isArchiveSelectMode, setIsArchiveSelectMode] = useState(false);
  const [selectedArchiveIds, setSelectedArchiveIds] = useState<string[]>([]);
  const [archiveBatchUndo, setArchiveBatchUndo] = useState<BatchNoteUndoSnapshot[] | null>(null);
  const [isBatchBoardPickerOpen, setIsBatchBoardPickerOpen] = useState(false);

  const handleClose = () => {
    setPendingDeleteConfirm(null);
    onClose();
    restoreFocusBySelectors([
      '[aria-label="휴지통 및 보관함 열기"]',
      '[aria-label^="휴지통 열기"]',
    ]);
  };

  useWebEscapeKey(visible && !pendingDeleteConfirm, onClose, {
    restoreFocusSelectors: ['[aria-label="휴지통 및 보관함 열기"]', '[aria-label^="휴지통 열기"]'],
  });
  useWebEscapeKey(visible && Boolean(pendingDeleteConfirm), () => setPendingDeleteConfirm(null), {
    priority: 20,
  });

  useEffect(() => {
    if (visible) {
      setActiveTab(initialTab);
      setFeedback('');
      setPendingBoardPickNoteId(null);
      setPendingDeleteConfirm(null);
      setIsArchiveSelectMode(false);
      setSelectedArchiveIds([]);
      setIsBatchBoardPickerOpen(false);
    }
  }, [visible, initialTab]);

  const deletedNotes = useMemo(() => notes.filter((n) => n.isDeleted), [notes]);
  const archivedNotes = useMemo(() => notes.filter((n) => !n.isDeleted && n.isArchived), [notes]);

  const filteredArchivedNotes = useMemo(() => {
    return archivedNotes.filter((n) => {
      if (archiveBoardFilter !== 'all' && n.boardId !== archiveBoardFilter) return false;
      if (archiveSearchQuery.trim() && !noteMatchesSearchQuery(notes, n, archiveSearchQuery)) {
        return false;
      }
      return true;
    });
  }, [archivedNotes, archiveBoardFilter, archiveSearchQuery, notes]);

  if (!visible) return null;

  const handleEmptyTrash = () => {
    if (deletedNotes.length === 0) return;
    setPendingDeleteConfirm({
      mode: 'empty',
      count: deletedNotes.length,
      summary: summarizeTrashAttachments(deletedNotes),
    });
  };

  const handlePermanentDelete = (note: Note) => {
    setPendingDeleteConfirm({
      mode: 'single',
      noteId: note.id,
      title: note.isLocked ? '비밀번호로 보호된 메모' : getNoteDisplayTitle(note),
      count: 1,
      summary: summarizeTrashAttachments([note]),
    });
  };

  const executeConfirmedDelete = () => {
    if (!pendingDeleteConfirm) return;
    if (pendingDeleteConfirm.mode === 'empty') {
      emptyTrash();
      setFeedback(`휴지통 메모 ${pendingDeleteConfirm.count}개를 영구 삭제했습니다.`);
    } else if (pendingDeleteConfirm.noteId) {
      permanentDeleteNote(pendingDeleteConfirm.noteId);
      setFeedback('선택한 메모를 영구 삭제했습니다.');
    }
    setPendingDeleteConfirm(null);
  };

  const toggleArchiveSelection = (id: string) => {
    setSelectedArchiveIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleBatchArchiveUpdate = (
    patch: Parameters<typeof batchUpdateNotes>[1],
    doneMessage: string
  ) => {
    if (selectedArchiveIds.length === 0) return;
    const snapshots = batchUpdateNotes(selectedArchiveIds, patch);
    if (snapshots.length > 0) {
      setArchiveBatchUndo(snapshots);
      setFeedback(doneMessage);
    }
    setSelectedArchiveIds([]);
    setIsArchiveSelectMode(false);
    setIsBatchBoardPickerOpen(false);
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={handleClose}
    >
      <View style={styles.overlay}>
        <View style={styles.container} accessibilityViewIsModal role="dialog" aria-modal={true}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerTitleWrap}>
              <Ionicons
                name={activeTab === 'trash' ? 'trash-bin-outline' : 'archive-outline'}
                size={22}
                color={activeTab === 'trash' ? '#EF4444' : '#2563EB'}
              />
              <Text style={styles.headerTitle}>휴지통 · 보관함</Text>
            </View>
            <TouchableOpacity
              onPress={handleClose}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel="휴지통 닫기"
            >
              <Ionicons name="close" size={24} color="#64748B" />
            </TouchableOpacity>
          </View>

          {/* Tab Bar */}
          <View style={styles.tabBar} role="tablist" accessibilityLabel="휴지통 및 보관함">
            <TouchableOpacity
              style={[styles.tabItem, activeTab === 'trash' && styles.tabItemActive]}
              accessibilityRole="tab"
              aria-selected={activeTab === 'trash'}
              onPress={() => {
                setActiveTab('trash');
                setFeedback('');
                setPendingDeleteConfirm(null);
              }}
            >
              <Ionicons
                name="trash-outline"
                size={16}
                color={activeTab === 'trash' ? '#EF4444' : '#64748B'}
              />
              <Text
                style={[
                  styles.tabItemText,
                  activeTab === 'trash' && styles.tabItemTextActiveTrash,
                ]}
              >
                휴지통 ({deletedNotes.length})
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.tabItem, activeTab === 'archive' && styles.tabItemActive]}
              accessibilityRole="tab"
              aria-selected={activeTab === 'archive'}
              onPress={() => {
                setActiveTab('archive');
                setFeedback('');
                setPendingDeleteConfirm(null);
              }}
            >
              <Ionicons
                name="archive-outline"
                size={16}
                color={activeTab === 'archive' ? '#2563EB' : '#64748B'}
              />
              <Text
                style={[
                  styles.tabItemText,
                  activeTab === 'archive' && styles.tabItemTextActiveArchive,
                ]}
              >
                보관함 ({archivedNotes.length})
              </Text>
            </TouchableOpacity>
          </View>

          {/* Subheader action bar for Trash */}
          {activeTab === 'trash' && deletedNotes.length > 0 && (
            <View style={styles.actionBar}>
              <Text style={styles.actionGuide}>
                복원 시 원래 보드로 돌아가며, 삭제된 보드는 새 보드를 선택할 수 있습니다.
              </Text>
              <TouchableOpacity
                style={styles.emptyTrashBtn}
                onPress={handleEmptyTrash}
                accessibilityRole="button"
                accessibilityLabel="휴지통 비우기"
              >
                <Ionicons name="trash" size={14} color="#EF4444" />
                <Text style={styles.emptyTrashText}>휴지통 비우기</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Archive search, board filter & multi-select bar */}
          {activeTab === 'archive' && (
            <View style={styles.archiveFilterWrap}>
              {lastArchiveUndo && lastArchiveUndo.noteIds.length > 0 && (
                <View style={styles.undoBanner}>
                  <Text style={styles.undoBannerText}>
                    최근 {lastArchiveUndo.noteIds.length}개 메모가 보관함으로 이동되었습니다.
                  </Text>
                  <TouchableOpacity
                    style={styles.undoBannerBtn}
                    onPress={() => {
                      undoLastArchive();
                      setFeedback('최근 보관을 되돌렸습니다.');
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="최근 보관 실행 취소"
                  >
                    <Text style={styles.undoBannerBtnText}>{UI_MESSAGES.ARCHIVE_UNDO_ACTION}</Text>
                  </TouchableOpacity>
                </View>
              )}

              <View style={styles.archiveSearchRow}>
                <TextInput
                  style={styles.archiveSearchInput}
                  placeholder="보관함 검색 (제목·본문·태그)"
                  placeholderTextColor="#94A3B8"
                  value={archiveSearchQuery}
                  onChangeText={setArchiveSearchQuery}
                  accessibilityLabel="보관함 메모 검색"
                />
                {archivedNotes.length > 0 && (
                  <TouchableOpacity
                    style={[styles.selectModeBtn, isArchiveSelectMode && styles.selectModeBtnActive]}
                    onPress={() => {
                      setIsArchiveSelectMode((prev) => !prev);
                      setSelectedArchiveIds([]);
                      setIsBatchBoardPickerOpen(false);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={isArchiveSelectMode ? '보관함 여러 개 선택 취소' : '보관함 여러 개 선택'}
                  >
                    <Text
                      style={[
                        styles.selectModeBtnText,
                        isArchiveSelectMode && styles.selectModeBtnTextActive,
                      ]}
                    >
                      {isArchiveSelectMode ? UI_MESSAGES.BATCH_SELECT_CANCEL : UI_MESSAGES.BATCH_SELECT_START}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.archiveBoardFilterScroll}
              >
                <TouchableOpacity
                  style={[
                    styles.archiveBoardChip,
                    archiveBoardFilter === 'all' && styles.archiveBoardChipActive,
                  ]}
                  onPress={() => setArchiveBoardFilter('all')}
                  accessibilityRole="button"
                >
                  <Text
                    style={[
                      styles.archiveBoardChipText,
                      archiveBoardFilter === 'all' && styles.archiveBoardChipTextActive,
                    ]}
                  >
                    전체 ({archivedNotes.length})
                  </Text>
                </TouchableOpacity>
                {boards
                  .filter((b) => b.id !== 'all')
                  .map((b) => {
                    const cnt = archivedNotes.filter((n) => n.boardId === b.id).length;
                    const active = archiveBoardFilter === b.id;
                    return (
                      <TouchableOpacity
                        key={`arch_b_${b.id}`}
                        style={[
                          styles.archiveBoardChip,
                          active && styles.archiveBoardChipActive,
                        ]}
                        onPress={() => setArchiveBoardFilter(b.id)}
                        accessibilityRole="button"
                      >
                        <Text
                          style={[
                            styles.archiveBoardChipText,
                            active && styles.archiveBoardChipTextActive,
                          ]}
                        >
                          {b.name} ({cnt})
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
              </ScrollView>

              {isArchiveSelectMode && (
                <View style={styles.batchBar}>
                  <View style={styles.batchBarRow}>
                    <Text style={styles.batchCountText}>{selectedArchiveIds.length}개 선택됨</Text>
                    <TouchableOpacity
                      style={styles.batchSmallBtn}
                      onPress={() =>
                        setSelectedArchiveIds(
                          selectedArchiveIds.length === filteredArchivedNotes.length
                            ? []
                            : filteredArchivedNotes.map((n) => n.id)
                        )
                      }
                      accessibilityRole="button"
                    >
                      <Text style={styles.batchSmallBtnText}>
                        {selectedArchiveIds.length === filteredArchivedNotes.length ? '선택 해제' : '전체 선택'}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.batchSmallBtn, { backgroundColor: '#EFF6FF', borderColor: '#93C5FD' }]}
                      disabled={selectedArchiveIds.length === 0}
                      onPress={() =>
                        handleBatchArchiveUpdate(
                          { isArchived: false },
                          `${selectedArchiveIds.length}개 메모의 보관을 해제했습니다.`
                        )
                      }
                      accessibilityRole="button"
                      accessibilityLabel="선택한 보관 메모 일괄 보관 해제"
                    >
                      <Text style={[styles.batchSmallBtnText, { color: '#1D4ED8' }]}>보관 해제</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.batchSmallBtn}
                      disabled={selectedArchiveIds.length === 0}
                      onPress={() => setIsBatchBoardPickerOpen((prev) => !prev)}
                      accessibilityRole="button"
                    >
                      <Text style={styles.batchSmallBtnText}>{UI_MESSAGES.BATCH_MOVE_BOARD}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.batchSmallBtn, { backgroundColor: '#FEF2F2', borderColor: '#FECACA' }]}
                      disabled={selectedArchiveIds.length === 0}
                      onPress={() =>
                        handleBatchArchiveUpdate(
                          { isDeleted: true },
                          `${selectedArchiveIds.length}개 메모를 휴지통으로 옮겼습니다.`
                        )
                      }
                      accessibilityRole="button"
                    >
                      <Text style={[styles.batchSmallBtnText, { color: '#DC2626' }]}>휴지통</Text>
                    </TouchableOpacity>
                  </View>

                  {isBatchBoardPickerOpen && selectedArchiveIds.length > 0 && (
                    <View style={[styles.batchBarRow, { marginTop: 4 }]}>
                      {boards
                        .filter((b) => b.id !== 'all')
                        .map((b) => (
                          <TouchableOpacity
                            key={`batch_arch_move_${b.id}`}
                            style={styles.batchSmallBtn}
                            onPress={() =>
                              handleBatchArchiveUpdate(
                                { boardId: b.id },
                                `${selectedArchiveIds.length}개 메모를 '${b.name}' 보드로 이동했습니다.`
                              )
                            }
                            accessibilityRole="button"
                          >
                            <Text style={styles.batchSmallBtnText}>{b.name}</Text>
                          </TouchableOpacity>
                        ))}
                    </View>
                  )}
                </View>
              )}
            </View>
          )}

          {/* Permanent Delete Confirmation Box with exact count & attachment summary */}
          {pendingDeleteConfirm && (
            <View style={styles.confirmDeletePanel} accessibilityRole="alert">
              <Text style={styles.confirmDeleteTitle}>
                {pendingDeleteConfirm.mode === 'empty'
                  ? `휴지통 메모 ${pendingDeleteConfirm.count}개 영구 삭제 확인`
                  : `'${pendingDeleteConfirm.title}' (${pendingDeleteConfirm.count}개) 영구 삭제 확인`}
              </Text>
              <Text style={styles.confirmDeleteDesc}>
                포함 항목: {pendingDeleteConfirm.summary} · 영구 삭제 후에는 되돌릴 수 없습니다.
              </Text>
              <View style={styles.confirmDeleteActions}>
                <TouchableOpacity
                  style={styles.confirmCancelBtn}
                  onPress={() => setPendingDeleteConfirm(null)}
                  accessibilityRole="button"
                  accessibilityLabel="영구 삭제 취소"
                >
                  <Text style={styles.confirmCancelText}>취소</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.confirmExecuteBtn}
                  onPress={executeConfirmedDelete}
                  accessibilityRole="button"
                  accessibilityLabel="영구 삭제 실행"
                >
                  <Text style={styles.confirmExecuteText}>영구 삭제 확정</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {Boolean(feedback) && (
            <View style={styles.feedbackRow}>
              <Text
                role="status"
                accessibilityLiveRegion="polite"
                style={{ flex: 1, color: '#047857', fontSize: 12, fontWeight: '700' }}
              >
                {feedback}
              </Text>
              {archiveBatchUndo && (
                <TouchableOpacity
                  style={styles.undoBannerBtn}
                  onPress={() => {
                    undoBatchNoteUpdate(archiveBatchUndo);
                    setArchiveBatchUndo(null);
                    setFeedback(UI_MESSAGES.BATCH_UNDO_DONE);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="보관함 일괄 변경 되돌리기"
                >
                  <Text style={styles.undoBannerBtnText}>실행 취소</Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {/* Content Scroll */}
          <ScrollView style={styles.listScroll} contentContainerStyle={styles.listContent}>
            {activeTab === 'trash' ? (
              deletedNotes.length === 0 ? (
                <View style={styles.emptyState}>
                  <Ionicons name="trash-outline" size={48} color="#CBD5E1" />
                  <Text style={styles.emptyTitle}>휴지통이 비어 있습니다.</Text>
                  <Text style={styles.emptyDesc}>삭제된 메모가 이곳에 안전하게 보관됩니다.</Text>
                </View>
              ) : (
                deletedNotes.map((note) => {
                  const color = NOTE_COLORS[note.color] || NOTE_COLORS.yellow;
                  const origBoardId = note.boardId || 'all';
                  const destBoard =
                    origBoardId === 'all'
                      ? boards.find((b) => b.id === 'all')
                      : boards.find((b) => b.id === origBoardId);
                  const origBoardExists = origBoardId === 'all' || Boolean(destBoard);
                  const destBoardLabel =
                    origBoardId === 'all'
                      ? '전체 메모'
                      : destBoard?.name || '삭제된 보드';

                  return (
                    <View
                      key={note.id}
                      style={[
                        styles.noteCard,
                        { backgroundColor: color.bg, borderColor: color.cardBorder },
                      ]}
                    >
                      <View style={styles.noteTop}>
                        <View style={[styles.colorStrip, { backgroundColor: color.shadow }]} />
                        <Text style={[styles.noteTitle, { color: color.text }]} numberOfLines={1}>
                          {note.isLocked ? '비밀번호로 보호된 메모' : getNoteDisplayTitle(note)}
                        </Text>
                      </View>

                      <View style={styles.destBoardBadge}>
                        <Text
                          style={[
                            styles.destBoardText,
                            !origBoardExists && { color: '#B45309' },
                          ]}
                        >
                          {origBoardExists
                            ? `복원 대상 보드: ${destBoardLabel}${note.isArchived ? ' (보관함)' : ''}`
                            : '원래 보드 삭제됨 · 복원 시 보드 선택 필요'}
                        </Text>
                      </View>

                      {note.isLocked ? (
                        <Text style={[styles.noteBody, { color: color.textMuted, fontStyle: 'italic' }]}>
                          🔒 비밀번호로 보호된 메모
                        </Text>
                      ) : note.content ? (
                        <Text style={[styles.noteBody, { color: color.text }]} numberOfLines={2}>
                          {note.content}
                        </Text>
                      ) : null}

                      <View style={styles.cardActions}>
                        <TouchableOpacity
                          style={styles.restoreBtn}
                          accessibilityRole="button"
                          onPress={() => {
                            const res = restoreNoteToBoard(note.id);
                            if (res.needsBoardSelection) {
                              setPendingBoardPickNoteId(note.id);
                              setFeedback('원래 보드가 삭제되어 복원할 대상 보드를 선택하세요.');
                              return;
                            }
                            setPendingBoardPickNoteId(null);
                            setFeedback(
                              note.isArchived
                                ? '보관함으로 복원했습니다.'
                                : `'${destBoardLabel}' 보드로 복원했습니다.`
                            );
                          }}
                        >
                          <Ionicons name="refresh-outline" size={16} color="#2563EB" />
                          <Text style={styles.restoreBtnText}>
                            {origBoardExists ? `${destBoardLabel}(으)로 복원` : '보드 선택 후 복원'}
                          </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={styles.deleteForeverBtn}
                          onPress={() => handlePermanentDelete(note)}
                          accessibilityRole="button"
                          accessibilityLabel={`${note.title || '제목 없는 메모'} 영구 삭제`}
                        >
                          <Ionicons name="trash-outline" size={16} color="#EF4444" />
                          <Text style={styles.deleteForeverBtnText}>영구 삭제</Text>
                        </TouchableOpacity>
                      </View>
                      {pendingBoardPickNoteId === note.id && (
                        <View
                          style={{
                            marginTop: 8,
                            padding: 9,
                            borderRadius: 8,
                            backgroundColor: '#FFFBEB',
                            borderWidth: 1,
                            borderColor: '#FDE68A',
                            gap: 6,
                          }}
                        >
                          <Text style={{ fontSize: 11, fontWeight: '800', color: '#92400E' }}>
                            원래 보드가 삭제됨 — 복원할 보드를 선택하세요
                          </Text>
                          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                            {boards.map((b) => (
                              <TouchableOpacity
                                key={b.id}
                                accessibilityRole="button"
                                accessibilityLabel={`${b.name} 보드로 복원`}
                                onPress={() => {
                                  restoreNoteToBoard(note.id, b.id);
                                  setPendingBoardPickNoteId(null);
                                  setFeedback(`'${b.name}' 보드로 복원했습니다.`);
                                }}
                                style={{
                                  paddingHorizontal: 9,
                                  paddingVertical: 5,
                                  borderRadius: 6,
                                  backgroundColor: '#FFFFFF',
                                  borderWidth: 1,
                                  borderColor: '#F59E0B',
                                }}
                              >
                                <Text style={{ fontSize: 11, fontWeight: '700', color: '#B45309' }}>
                                  {b.id === 'all' ? '전체 메모 (미분류)' : b.name}
                                </Text>
                              </TouchableOpacity>
                            ))}
                          </View>
                        </View>
                      )}
                    </View>
                  );
                })
              )
            ) : (
              /* Archive Tab */
              filteredArchivedNotes.length === 0 ? (
                <View style={styles.emptyState}>
                  <Ionicons name="archive-outline" size={48} color="#CBD5E1" />
                  <Text style={styles.emptyTitle}>
                    {archivedNotes.length === 0
                      ? '보관된 메모가 없습니다.'
                      : '조건에 맞는 보관 메모가 없습니다.'}
                  </Text>
                  <Text style={styles.emptyDesc}>
                    {archivedNotes.length === 0
                      ? '자주 보지 않는 메모를 보관함에 보관하여 메인 화면을 깔끔하게 유지해보세요.'
                      : '검색어나 보드 필터를 초기화하면 전체 보관 메모를 볼 수 있습니다.'}
                  </Text>
                </View>
              ) : (
                filteredArchivedNotes.map((note) => {
                  const color = NOTE_COLORS[note.color] || NOTE_COLORS.yellow;
                  const isSelected = selectedArchiveIds.includes(note.id);
                  const noteBoardName =
                    boards.find((b) => b.id === note.boardId)?.name || '전체';
                  return (
                    <View
                      key={note.id}
                      style={[
                        styles.noteCard,
                        { backgroundColor: color.bg, borderColor: isSelected ? '#2563EB' : color.cardBorder },
                        isSelected && { borderWidth: 2 },
                      ]}
                    >
                      <View style={styles.noteTop}>
                        {isArchiveSelectMode && (
                          <TouchableOpacity
                            style={[styles.checkPill, isSelected && styles.checkPillActive]}
                            onPress={() => toggleArchiveSelection(note.id)}
                            accessibilityRole="checkbox"
                            accessibilityState={{ checked: isSelected }}
                            accessibilityLabel={`${getNoteDisplayTitle(note)} 선택`}
                          >
                            <Text style={{ fontSize: 11, fontWeight: '800', color: isSelected ? '#FFFFFF' : '#475569' }}>
                              {isSelected ? '✓' : ''}
                            </Text>
                          </TouchableOpacity>
                        )}
                        <View style={[styles.colorStrip, { backgroundColor: color.shadow }]} />
                        <Text style={[styles.noteTitle, { color: color.text }]} numberOfLines={1}>
                          {note.isLocked ? '비밀번호로 보호된 메모' : getNoteDisplayTitle(note)}
                        </Text>
                        <Text style={styles.boardTagPill}>{noteBoardName}</Text>
                      </View>

                      {note.isLocked ? (
                        <Text style={[styles.noteBody, { color: color.textMuted, fontStyle: 'italic' }]}>
                          🔒 비밀번호로 보호된 메모
                        </Text>
                      ) : note.content ? (
                        <Text style={[styles.noteBody, { color: color.text }]} numberOfLines={2}>
                          {note.content}
                        </Text>
                      ) : null}

                      <View style={styles.cardActions}>
                        <TouchableOpacity
                          style={styles.restoreBtn}
                          accessibilityRole="button"
                          onPress={() => {
                            toggleArchiveNote(note.id);
                            setFeedback('메모 목록으로 복원했습니다.');
                          }}
                        >
                          <Ionicons name="arrow-undo-outline" size={16} color="#2563EB" />
                          <Text style={styles.restoreBtnText}>보관 해제</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={styles.deleteForeverBtn}
                          onPress={() => deleteNote(note.id)}
                        >
                          <Ionicons name="trash-outline" size={16} color="#EF4444" />
                          <Text style={styles.deleteForeverBtnText}>휴지통으로</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                })
              )
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  container: {
    width: '100%',
    maxWidth: 500,
    maxHeight: '85%',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.25,
    shadowRadius: 20,
    elevation: 15,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 12,
  },
  headerTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0F172A',
  },
  closeBtn: {
    padding: 6,
    borderRadius: 20,
    backgroundColor: '#F1F5F9',
  },
  tabBar: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    paddingHorizontal: 20,
    gap: 16,
  },
  tabItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
    gap: 6,
  },
  tabItemActive: {
    borderBottomColor: '#0F172A',
  },
  tabItemText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#64748B',
  },
  tabItemTextActiveTrash: {
    color: '#EF4444',
    fontWeight: '700',
  },
  tabItemTextActiveArchive: {
    color: '#2563EB',
    fontWeight: '700',
  },
  actionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 10,
    backgroundColor: '#FEF2F2',
    borderBottomWidth: 1,
    borderBottomColor: '#FEE2E2',
  },
  actionGuide: {
    fontSize: 11,
    color: '#991B1B',
    flex: 1,
  },
  emptyTrashBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  emptyTrashText: {
    fontSize: 11,
    color: '#EF4444',
    fontWeight: '700',
  },
  listScroll: {
    flex: 1,
  },
  listContent: {
    padding: 16,
    gap: 12,
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 48,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#475569',
    marginTop: 12,
  },
  emptyDesc: {
    fontSize: 12,
    color: '#94A3B8',
    marginTop: 4,
    textAlign: 'center',
    maxWidth: 260,
  },
  noteCard: {
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
  },
  noteTop: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  colorStrip: {
    width: 4,
    height: 16,
    borderRadius: 2,
    marginRight: 8,
  },
  noteTitle: {
    fontSize: 14,
    fontWeight: '700',
    flex: 1,
  },
  noteBody: {
    fontSize: 12,
    lineHeight: 18,
    opacity: 0.8,
    marginBottom: 10,
  },
  cardActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    paddingTop: 8,
    borderTopWidth: 0.5,
    borderTopColor: 'rgba(0,0,0,0.08)',
  },
  restoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  restoreBtnText: {
    fontSize: 12,
    color: '#2563EB',
    fontWeight: '700',
  },
  deleteForeverBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FEF2F2',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  deleteForeverBtnText: {
    fontSize: 12,
    color: '#EF4444',
    fontWeight: '700',
  },
  archiveFilterWrap: {
    backgroundColor: '#F8FAFC',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 8,
  },
  undoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  undoBannerText: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '700',
    color: '#047857',
  },
  undoBannerBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#10B981',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  undoBannerBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#047857',
  },
  archiveSearchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  archiveSearchInput: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 12.5,
    color: '#0F172A',
  },
  selectModeBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  selectModeBtnActive: {
    backgroundColor: '#0F172A',
    borderColor: '#0F172A',
  },
  selectModeBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#334155',
  },
  selectModeBtnTextActive: {
    color: '#FFFFFF',
  },
  archiveBoardFilterScroll: {
    gap: 6,
    paddingVertical: 2,
  },
  archiveBoardChip: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  archiveBoardChipActive: {
    backgroundColor: '#2563EB',
    borderColor: '#2563EB',
  },
  archiveBoardChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  archiveBoardChipTextActive: {
    color: '#FFFFFF',
  },
  batchBar: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    padding: 8,
    gap: 4,
  },
  batchBarRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  batchCountText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#1E293B',
    marginRight: 4,
  },
  batchSmallBtn: {
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  batchSmallBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#334155',
  },
  confirmDeletePanel: {
    marginHorizontal: 16,
    marginTop: 10,
    padding: 12,
    borderRadius: 10,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    gap: 6,
  },
  confirmDeleteTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#991B1B',
  },
  confirmDeleteDesc: {
    fontSize: 11.5,
    color: '#7F1D1D',
    lineHeight: 16,
  },
  confirmDeleteActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 4,
  },
  confirmCancelBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  confirmCancelText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#475569',
  },
  confirmExecuteBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: '#DC2626',
  },
  confirmExecuteText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  feedbackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  destBoardBadge: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(255,255,255,0.75)',
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
    marginBottom: 6,
  },
  destBoardText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1E40AF',
  },
  checkPill: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: '#64748B',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },
  checkPillActive: {
    backgroundColor: '#2563EB',
    borderColor: '#2563EB',
  },
  boardTagPill: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#475569',
    backgroundColor: 'rgba(255,255,255,0.7)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    marginLeft: 6,
  },
});
