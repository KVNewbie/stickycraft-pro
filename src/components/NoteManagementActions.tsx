import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { create } from 'zustand';
import { useNoteStore } from '../store/useNoteStore';
import { DecoStyle, Note, NoteColorId } from '../types/note';
import { COLOR_KEYS, NOTE_COLORS } from '../constants/colors';
import { UI_MESSAGES } from '../constants/uiMessages';

type Feedback = {
  message: string;
  undo?: () => void;
  boardId?: string;
  movedNoteId?: string;
  targetBoardName?: string;
};
const useFeedback = create<{ current: Feedback | null }>(() => ({ current: null }));

const DECO_OPTIONS: Array<{ id: DecoStyle; label: string }> = [
  { id: 'minimal', label: '깔끔' },
  { id: 'tape', label: '마스킹테이프' },
  { id: 'pin', label: '압정' },
  { id: 'corner-fold', label: '접힌 모서리' },
];

export function NoteManagementActions({ note, onDone }: { note: Note; onDone: () => void }) {
  const [activePanel, setActivePanel] = useState<'none' | 'board' | 'duplicate' | 'color'>('none');
  const [dupTargetBoardId, setDupTargetBoardId] = useState<string>(
    note.boardId && note.boardId !== 'all' ? note.boardId : 'ideas'
  );
  const [dupLinkMode, setDupLinkMode] = useState<'independent' | 'preserve_links'>('independent');
  const [isDecoMenuOpen, setIsDecoMenuOpen] = useState(false);
  const [labelColorId, setLabelColorId] = useState<NoteColorId>(note.color || 'yellow');
  const [colorLabelDraft, setColorLabelDraft] = useState<string>('');

  const boards = useNoteStore((state) => state.boards);
  const uiPrefs = useNoteStore((state) => state.uiPrefs);

  const orderedColors = useMemo(() => {
    const recent = (uiPrefs?.recentColors || []).filter((c) => c in NOTE_COLORS);
    const recentSet = new Set(recent);
    return [...recent, ...COLOR_KEYS.filter((c) => !recentSet.has(c))];
  }, [uiPrefs?.recentColors]);

  const finish = (feedback: Feedback) => {
    useFeedback.setState({ current: feedback });
    onDone();
  };

  const togglePanel = (panel: 'board' | 'duplicate' | 'color') => {
    if (panel === 'color') {
      const currentColor = note.color || 'yellow';
      setLabelColorId(currentColor);
      setColorLabelDraft(uiPrefs?.colorLabels?.[currentColor] || '');
    }
    setActivePanel((prev) => (prev === panel ? 'none' : panel));
  };

  const selectableBoards = boards.filter((board) => board.id !== 'all');

  return (
    <View style={styles.group}>
      <View style={styles.row}>
        <Action
          label="보드로 이동"
          expanded={activePanel === 'board'}
          onPress={() => togglePanel('board')}
        />
        <Action
          label="복제"
          expanded={activePanel === 'duplicate'}
          onPress={() => togglePanel('duplicate')}
        />
        <Action
          label="색상·꾸미기"
          expanded={activePanel === 'color'}
          onPress={() => togglePanel('color')}
        />
        <Action
          label={note.isPinned ? '고정 해제' : '고정'}
          onPress={() => {
            useNoteStore.getState().togglePin(note.id);
            onDone();
          }}
        />
        <Action
          label="보관"
          onPress={() => {
            useNoteStore.getState().toggleArchiveNote(note.id);
            finish({
              message: UI_MESSAGES.ARCHIVE_MOVED_TOAST,
              undo: () => {
                const state = useNoteStore.getState();
                if (state.lastArchiveUndo?.noteIds.includes(note.id)) {
                  state.undoLastArchive();
                  return;
                }
                const current = state.notes.find((item) => item.id === note.id);
                if (current?.isArchived && !current.isDeleted) {
                  state.toggleArchiveNote(note.id);
                }
              },
            });
          }}
        />
        <Action
          label="휴지통으로 이동"
          onPress={() => {
            useNoteStore.getState().deleteNote(note.id);
            finish({
              message: '메모를 휴지통으로 옮겼습니다.',
              undo: () => {
                const state = useNoteStore.getState();
                if (state.notes.some((item) => item.id === note.id && item.isDeleted)) {
                  state.restoreNote(note.id);
                }
              },
            });
          }}
        />
      </View>

      {activePanel === 'board' && (
        <View style={styles.row}>
          {selectableBoards.map((board) => (
            <Action
              key={board.id}
              label={board.id === note.boardId ? `${board.name} (현재)` : board.name}
              disabled={board.id === note.boardId}
              onPress={() => {
                useNoteStore.getState().updateNote(note.id, { boardId: board.id, isInbox: false });
                finish({
                  message: `${board.name} 보드로 옮겼습니다.`,
                  boardId: board.id,
                  movedNoteId: note.id,
                  targetBoardName: board.name,
                  undo: () => {
                    const state = useNoteStore.getState();
                    const current = state.notes.find((item) => item.id === note.id);
                    if (
                      current?.boardId === board.id &&
                      !current.isDeleted &&
                      state.boards.some((item) => item.id === note.boardId)
                    ) {
                      state.updateNote(note.id, { boardId: note.boardId, isInbox: note.isInbox });
                      if (state.activeBoardId === board.id) {
                        state.setActiveBoardId(note.boardId);
                      }
                      state.setRecentlyMovedNoteId?.(note.id);
                    }
                  },
                });
              }}
            />
          ))}
        </View>
      )}

      {activePanel === 'duplicate' && (
        <View style={styles.subPanel} accessibilityLabel="메모 복제 옵션">
          <Text style={styles.subPanelLabel}>복제할 대상 보드</Text>
          <View style={styles.row}>
            {selectableBoards.map((board) => {
              const selected = dupTargetBoardId === board.id;
              return (
                <Action
                  key={`dup_${board.id}`}
                  label={board.name}
                  active={selected}
                  onPress={() => setDupTargetBoardId(board.id)}
                />
              );
            })}
          </View>
          <Text style={styles.subPanelLabel}>연결 처리 방식</Text>
          <View style={styles.row}>
            <Action
              label={UI_MESSAGES.DUPLICATE_MODE_INDEPENDENT}
              active={dupLinkMode === 'independent'}
              onPress={() => setDupLinkMode('independent')}
            />
            <Action
              label={UI_MESSAGES.DUPLICATE_MODE_PRESERVE_LINKS}
              active={dupLinkMode === 'preserve_links'}
              onPress={() => setDupLinkMode('preserve_links')}
            />
          </View>
          <View style={styles.row}>
            <Action
              label="이 설정으로 복제하기"
              active
              onPress={() => {
                const state = useNoteStore.getState();
                const newId = state.duplicateNote(note.id, {
                  targetBoardId: dupTargetBoardId,
                  linkMode: dupLinkMode,
                });
                const targetBoard = boards.find((b) => b.id === dupTargetBoardId);
                if (newId) {
                  state.setRecentlyMovedNoteId?.(newId);
                }
                finish({
                  message: `${targetBoard?.name || '현재'} 보드에 사본을 만들었습니다.`,
                  boardId: dupTargetBoardId,
                  movedNoteId: newId || note.id,
                  targetBoardName: targetBoard?.name,
                });
              }}
            />
          </View>
        </View>
      )}

      {activePanel === 'color' && (
        <View style={styles.subPanel} accessibilityLabel="색상 및 종이 꾸미기 선택">
          <Text style={styles.subPanelLabel}>메모 색상 (최근 사용 우선)</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.colorScroll}
          >
            {orderedColors.map((cKey) => {
              const cfg = NOTE_COLORS[cKey];
              const customLabel = uiPrefs?.colorLabels?.[cKey];
              const isCurrent = note.color === cKey;
              const isRecent = (uiPrefs?.recentColors || []).includes(cKey);
              return (
                <TouchableOpacity
                  key={`act_col_${cKey}`}
                  style={[
                    styles.colorChip,
                    { backgroundColor: cfg.bg, borderColor: isCurrent ? '#0F172A' : cfg.cardBorder },
                    isCurrent && styles.colorChipActive,
                  ]}
                  onPress={(event) => {
                    event.stopPropagation();
                    const state = useNoteStore.getState();
                    state.updateNote(note.id, { color: cKey });
                    state.recordRecentColor(cKey);
                    setLabelColorId(cKey);
                    setColorLabelDraft(uiPrefs?.colorLabels?.[cKey] || '');
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`${customLabel || cfg.name} 색상 적용`}
                >
                  <Text style={[styles.colorChipText, { color: cfg.text }]}>
                    {isRecent ? '★ ' : ''}
                    {customLabel || cfg.name}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          <View style={styles.labelEditRow}>
            <TextInput
              style={styles.labelInput}
              placeholder={UI_MESSAGES.COLOR_LABEL_PLACEHOLDER}
              placeholderTextColor="#94A3B8"
              value={colorLabelDraft}
              onChangeText={setColorLabelDraft}
              accessibilityLabel="색상 사용자 라벨 입력"
            />
            <Action
              label="라벨 저장"
              onPress={() => {
                useNoteStore.getState().updateColorLabel(labelColorId, colorLabelDraft);
              }}
            />
          </View>

          <Action
            label={isDecoMenuOpen ? '종이 꾸미기 숨기기 ▴' : '종이 꾸미기 (테이프·압정) ▾'}
            expanded={isDecoMenuOpen}
            onPress={() => setIsDecoMenuOpen((prev) => !prev)}
          />
          {isDecoMenuOpen && (
            <View style={styles.row}>
              {DECO_OPTIONS.map((opt) => (
                <Action
                  key={`deco_${opt.id}`}
                  label={opt.label}
                  active={(note.decoStyle || 'minimal') === opt.id}
                  onPress={() => {
                    useNoteStore.getState().updateNote(note.id, { decoStyle: opt.id });
                  }}
                />
              ))}
            </View>
          )}
        </View>
      )}
    </View>
  );
}

function Action({ label, onPress, disabled, expanded, active }: {
  label: string; onPress: () => void; disabled?: boolean; expanded?: boolean; active?: boolean;
}) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      aria-expanded={expanded}
      disabled={disabled}
      onPress={(event) => {
        event.stopPropagation();
        onPress();
      }}
      style={[styles.action, active && styles.actionActive]}
    >
      <Text style={[styles.actionText, active && styles.actionTextActive, disabled && styles.disabled]}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

export function NoteManagementFeedback() {
  const current = useFeedback((state) => state.current);
  if (!current) return null;
  const dismiss = () => useFeedback.setState({ current: null });
  return (
    <View style={styles.feedback}>
      <Text accessibilityLiveRegion="polite" role="status" style={styles.message}>{current.message}</Text>
      <View style={styles.row}>
        {current.undo && <Action label="되돌리기" onPress={() => {
          current.undo?.();
          useFeedback.setState({ current: { message: '이전 상태로 되돌렸습니다.' } });
        }} />}
        {current.boardId && <Action label="이동한 보드 보기" onPress={() => {
          const state = useNoteStore.getState();
          if (current.boardId && state.boards.some((board) => board.id === current.boardId)) {
            state.setActiveBoardId(current.boardId);
          }
          if (current.movedNoteId) {
            state.setRecentlyMovedNoteId?.(current.movedNoteId);
          }
          useFeedback.setState({
            current: {
              ...current,
              boardId: undefined,
              message: current.targetBoardName
                ? `${current.targetBoardName} 보드로 이동했습니다. 확인 후 되돌릴 수 있습니다.`
                : current.message,
            },
          });
        }} />}
        <Action label="닫기" onPress={dismiss} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { width: '100%', gap: 6 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  action: { backgroundColor: '#F1F5F9', paddingHorizontal: 9, minHeight: 36, justifyContent: 'center', borderRadius: 6 },
  actionActive: { backgroundColor: '#0F172A' },
  actionText: { color: '#1E293B', fontSize: 12, fontWeight: '700' },
  actionTextActive: { color: '#FFFFFF' },
  disabled: { color: '#64748B' },
  subPanel: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    padding: 8,
    gap: 6,
  },
  subPanelLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: '#475569',
  },
  colorScroll: {
    gap: 6,
    paddingVertical: 2,
  },
  colorChip: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  colorChipActive: {
    borderWidth: 2,
  },
  colorChipText: {
    fontSize: 11,
    fontWeight: '700',
  },
  labelEditRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  labelInput: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 6,
    fontSize: 11.5,
    color: '#0F172A',
  },
  feedback: { paddingHorizontal: 12, paddingVertical: 6, backgroundColor: '#0F172A', gap: 4 },
  message: { color: '#FFFFFF', fontWeight: '600' },
});
