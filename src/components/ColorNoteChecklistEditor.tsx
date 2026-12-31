import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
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
  BackHandler,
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
  CheckSquare,
  Square,
  Plus,
  ArrowUpDown,
  MoreVertical,
  ChevronDown,
  ChevronUp,
  X,
  ListCheck,
  Copy,
  Search,
  Bell,
  Type,
  Archive,
  Folder,
  Tag,
} from 'lucide-react-native';
import { Note, NoteColorId, ChecklistItem, AudioNote, NoteFontSize, ReminderInfo } from '../types/note';
import { NOTE_COLORS, COLOR_KEYS } from '../constants/colors';
import { useNoteStore } from '../store/useNoteStore';
import { AudioRecordingStudio } from './AudioRecordingStudio';
import { ColorNoteColorMapModal } from './ColorNoteColorMapModal';
import { NoteCalendarDateBar, formatKoreanCalendarChipDate } from './NoteCalendarDateBar';
import { EditorExitRef, useEditorAutosave } from '../utils/useEditorAutosave';
import { waitForNotesWrite } from '../utils/notePersistence';
import { copyTextToClipboard } from '../utils/textClipboard';
import { localDateString } from '../utils/localDate';
import { useWebEscapeKey } from '../utils/useWebEscapeKey';
import {
  carryOverOpenAgendaItems,
  listPreviousMeetingAgendaCandidates,
} from '../utils/knowledgeWorkflow';

interface ColorNoteChecklistEditorProps {
  note?: Note | null;
  onClose: () => void;
  exitRef?: EditorExitRef;
}

const CHECKLIST_FONT_SIZES: { key: NoteFontSize; label: string; size: number }[] = [
  { key: 'sm', label: '소', size: 13 },
  { key: 'base', label: '보통', size: 15.5 },
  { key: 'lg', label: '크게', size: 18.5 },
  { key: 'xl', label: '특대', size: 22 },
];

export const ColorNoteChecklistEditor: React.FC<ColorNoteChecklistEditorProps> = ({
  note: initialNote,
  onClose,
  exitRef,
}) => {
  const {
    notes,
    boards,
    activeBoardId,
    draftBoardId,
    addNote,
    updateNote,
    deleteNote,
    toggleNoteLock,
    toggleArchiveNote,
    openReminderModal,
    openEditNoteEditor,
    selectedCalendarDate,
    pendingCalendarDate,
    setPendingCalendarDate,
  } = useNoteStore();

  const [noteId, setNoteId] = useState<string>(initialNote?.id || '');
  const noteIdRef = useRef<string>(initialNote?.id || '');
  const liveNote = notes.find((n) => n.id === noteId) || initialNote || null;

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

  const [title, setTitle] = useState<string>(initialNote?.title || '');
  const [color, setColor] = useState<NoteColorId>(initialNote?.color || 'mint');
  const [isPinned, setIsPinned] = useState<boolean>(initialNote?.isPinned || false);
  const [isLocked, setIsLocked] = useState<boolean>(initialNote?.isLocked || false);
  const [fontSize, setFontSize] = useState<NoteFontSize>(initialNote?.fontSize || 'base');
  const [boardId, setBoardId] = useState<string>(
    initialNote?.boardId ?? [draftBoardId, activeBoardId, 'ideas'].find(
      (id) => id && id !== 'all' && boards.some((board) => board.id === id)
    ) ?? boards.find((board) => board.id !== 'all')?.id ?? 'all'
  );
  const [tags, setTags] = useState<string[]>(
    initialNote?.tags && initialNote.tags.length > 0 ? initialNote.tags : ['체크리스트']
  );
  const [tagInput, setTagInput] = useState('');
  const [isMetaOpen, setIsMetaOpen] = useState(false);

  const ensureUniqueChecklistIds = (rawItems: ChecklistItem[]): ChecklistItem[] => {
    const seen = new Set<string>();
    const baseTs = Date.now();
    return rawItems.map((item, idx) => {
      if (item.id && !seen.has(item.id)) {
        seen.add(item.id);
        return item;
      }
      const nextId = `chk_dedup_${baseTs}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
      seen.add(nextId);
      return { ...item, id: nextId };
    });
  };

  const [items, setItems] = useState<ChecklistItem[]>(
    initialNote?.checklist ? ensureUniqueChecklistIds(initialNote.checklist) : []
  );
  const draftItemIdRef = useRef<string | null>(null);
  const [audioNotes, setAudioNotes] = useState<AudioNote[]>(initialNote?.audioNotes || []);

  const [newItemText, setNewItemText] = useState('');
  const [newItemAssignee, setNewItemAssignee] = useState('');
  const [isCarryOverOpen, setIsCarryOverOpen] = useState(false);
  const [showOtherBoardCarryOver, setShowOtherBoardCarryOver] = useState(false);
  const [editingMetaItemId, setEditingMetaItemId] = useState<string | null>(null);
  const [isColorPickerOpen, setIsColorPickerOpen] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordStopRequestCount, setRecordStopRequestCount] = useState(0);
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false);

  // 완료 항목 접기/숨기기, 다중 선택 및 1단계 실행 취소 상태
  const [isCompletedCollapsed, setIsCompletedCollapsed] = useState(false);
  const [isMultiSelectMode, setIsMultiSelectMode] = useState(false);
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [undoItemsSnapshot, setUndoItemsSnapshot] = useState<{
    label: string;
    kind: 'patch' | 'restore' | 'order';
    patches?: Array<{ id: string; completed: boolean; completedAt?: number }>;
    removed?: Array<{ item: ChecklistItem; index: number }>;
    orderIds?: string[];
  } | null>(null);
  const [dateDrafts, setDateDrafts] = useState<
    Record<
      string,
      {
        scheduledDate?: string;
        dueDate?: string;
        scheduledError?: string;
        dueError?: string;
      }
    >
  >({});
  const itemInputRefs = useRef<Record<string, TextInput | null>>({});

  const isValidIsoDate = (raw: string): boolean => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
    const [y, m, d] = raw.split('-').map(Number);
    if (m < 1 || m > 12 || d < 1 || d > 31) return false;
    const dt = new Date(y, m - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
  };

  // ColorNote 벤치마크: 목록 내 실시간 검색 상태
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const searchMatchCount = searchQuery.trim().length > 0
    ? items.filter((item) => item.text.toLowerCase().includes(searchQuery.trim().toLowerCase())).length
    : 0;

  const addItemInputRef = useRef<TextInput>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 1800);
  };

  const currentFontConfig =
    CHECKLIST_FONT_SIZES.find((f) => f.key === fontSize) || CHECKLIST_FONT_SIZES[1];

  const handleCycleFontSize = () => {
    const idx = CHECKLIST_FONT_SIZES.findIndex((f) => f.key === fontSize);
    const next = CHECKLIST_FONT_SIZES[(idx + 1) % CHECKLIST_FONT_SIZES.length];
    setFontSize(next.key);
    if (noteIdRef.current) {
      updateNote(noteIdRef.current, { fontSize: next.key });
    }
    showToast(`🔤 글자 크기: ${next.label} (${next.size}px)`);
  };

  const handleAddTag = () => {
    const cleaned = tagInput.trim().replace(/^#/, '');
    if (!cleaned) return;
    if (!tags.includes(cleaned)) {
      setTags((prev) => [...prev, cleaned]);
    }
    setTagInput('');
  };

  const handleRemoveTag = (tagToRemove: string) => {
    setTags((prev) => prev.filter((t) => t !== tagToRemove));
  };

  const handleCopyChecklist = async () => {
    const listText = items
      .map((item) => `${item.completed ? '[x]' : '[ ]'} ${item.text}`)
      .join('\n');
    const fullText = (title ? `${title}\n\n` : '') + listText;
    if (!fullText.trim()) {
      showToast('복사할 항목이 없습니다');
      return;
    }
    const copied = await copyTextToClipboard(fullText);
    if (copied) {
      showToast('📋 체크리스트가 텍스트로 복사되었습니다');
    } else {
      showToast('⚠️ 체크리스트를 복사하지 못했습니다. 클립보드 접근을 확인해 주세요.');
    }
  };

  const activeColorConfig = NOTE_COLORS[color] || NOTE_COLORS.mint;

  // 전체 진행도 계산
  const totalCount = items.length;
  const completedCount = items.filter((item) => item.completed).length;
  const progressPercent = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  // 실시간 자동 저장 스냅샷 (400ms 디바운스 + 백그라운드/언마운트/뒤로 가기 즉시 flush)
  const autosaveSnapshot = useMemo(() => {
    const trimmedDraftText = newItemText.trim();
    const trimmedDraftAssignee = newItemAssignee.trim();
    if (trimmedDraftText && !draftItemIdRef.current) {
      draftItemIdRef.current = `chk_draft_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    } else if (!trimmedDraftText) {
      draftItemIdRef.current = null;
    }
    const effectiveItems = trimmedDraftText
      ? [
          ...items,
          {
            id: draftItemIdRef.current!,
            text: trimmedDraftText,
            completed: false,
            ...(trimmedDraftAssignee ? { assignee: trimmedDraftAssignee } : {}),
          },
        ]
      : items;
    if (!noteIdRef.current && !title.trim() && effectiveItems.length === 0 && audioNotes.length === 0) {
      return null;
    }
    return {
      title: title.trim() || '체크리스트 할 일',
      checklist: effectiveItems,
      color,
      isPinned,
      isLocked,
      reminder: reminderDraft,
      fontSize,
      boardId,
      tags,
      audioNotes,
    };
  }, [title, items, newItemText, newItemAssignee, color, isPinned, isLocked, reminderDraft, fontSize, boardId, tags, audioNotes]);

  const writeAutosave = useCallback(
    async (snap: NonNullable<typeof autosaveSnapshot>) => {
      if (noteIdRef.current) {
        updateNote(noteIdRef.current, {
          ...snap,
          noteType: 'checklist',
        });
      } else {
        const createdId = addNote({
          ...snap,
          content: initialNote?.content || '',
          decoStyle: 'minimal',
          images: [],
          noteType: 'checklist',
        }, snap.boardId);
        noteIdRef.current = createdId;
        setNoteId(createdId);
      }
      await waitForNotesWrite();
    },
    [addNote, updateNote, initialNote?.content]
  );

  const {
    flush: flushAutosave,
    cancelPending: cancelAutosave,
    close: handleSaveAndExit,
    status: autosaveStatus,
    label: autosaveLabel,
  } = useEditorAutosave(autosaveSnapshot, writeAutosave, onClose, exitRef);

  const handleRequestCloseWithAutosave = useCallback(async () => {
    if (isRecording) {
      setRecordStopRequestCount((c) => c + 1);
      showToast('🎙️ 녹음을 안전하게 중지하고 있습니다. 저장 확인 후 닫아 주세요.');
      return false;
    }
    const ok = await flushAutosave();
    if (!ok) {
      showToast('⚠️ 저장 실패 · 다시 시도 (입력 중인 목록이 유지됩니다)');
      return false;
    }
    const hasInvalidDateDraft = Object.values(dateDrafts).some(
      (d) => Boolean(d?.scheduledError || d?.dueError)
    );
    if (hasInvalidDateDraft) {
      showToast('ℹ️ 형식이 올바르지 않은 날짜는 이전 저장값으로 유지했습니다.');
    }
    onClose();
    return true;
  }, [flushAutosave, onClose, isRecording, dateDrafts]);

  const handleSaveAndExitRef = useRef(handleRequestCloseWithAutosave);
  handleSaveAndExitRef.current = handleRequestCloseWithAutosave;

  useWebEscapeKey(
    true,
    () => {
      void handleSaveAndExitRef.current();
    },
    { priority: 1 }
  );
  useWebEscapeKey(
    isSearchOpen,
    () => {
      setIsSearchOpen(false);
      setSearchQuery('');
    },
    { priority: 2 }
  );
  useWebEscapeKey(isMoreMenuOpen, () => setIsMoreMenuOpen(false), { priority: 3 });
  useWebEscapeKey(isColorPickerOpen, () => setIsColorPickerOpen(false), { priority: 4 });

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (isColorPickerOpen) {
        setIsColorPickerOpen(false);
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
      void handleSaveAndExitRef.current();
      return true;
    });
    return () => sub.remove();
  }, [isColorPickerOpen, isMoreMenuOpen, isSearchOpen]);

  const parseMultiLineChecklistText = (
    raw: string
  ): Array<{ text: string; completed: boolean }> =>
    (raw || '')
      .split(/\r?\n/)
      .map((line) => {
        const trimmed = line.trim();
        if (!trimmed) return null;
        const checkedMatch = trimmed.match(/^(?:[-*•]\s+)?\[\s?[xX]\s?\]\s+(.+)$/);
        if (checkedMatch) return { text: checkedMatch[1].trim(), completed: true };
        const uncheckedMatch = trimmed.match(/^(?:[-*•]\s+)?\[\s?\]\s+(.+)$/);
        if (uncheckedMatch) return { text: uncheckedMatch[1].trim(), completed: false };
        const bulletOrNumbered = trimmed.replace(/^(?:[-*•]|\d+[.)])\s+/, '').trim();
        return bulletOrNumbered ? { text: bulletOrNumbered, completed: false } : null;
      })
      .filter((entry): entry is { text: string; completed: boolean } => Boolean(entry && entry.text));

  // 새 항목 추가 (단일 Enter 및 여러 줄 붙여넣기 분할 · - [x] 완료 상태 보존 지원)
  const handleAddItem = () => {
    const entries = parseMultiLineChecklistText(newItemText);
    if (entries.length === 0) return;
    const baseTs = Date.now();
    const createdItems: ChecklistItem[] = entries.map((entry, idx) => ({
      id: `chk_${baseTs}_${idx}_${Math.random().toString(36).substring(2, 6)}`,
      text: entry.text,
      completed: entry.completed,
      ...(entry.completed ? { completedAt: baseTs } : {}),
      ...(newItemAssignee.trim() ? { assignee: newItemAssignee.trim() } : {}),
    }));
    setItems((prev) => [...prev, ...createdItems]);
    draftItemIdRef.current = null;
    setNewItemText('');
    setNewItemAssignee('');
    if (entries.length > 1) {
      const doneCount = entries.filter((e) => e.completed).length;
      showToast(
        doneCount > 0
          ? `📋 ${entries.length}개 항목(완료 ${doneCount}개)으로 나누어 추가했습니다`
          : `📋 ${entries.length}개 할 일 항목으로 나누어 추가했습니다`
      );
    }
    // 키보드 포커스 유지
    addItemInputRef.current?.focus();
  };

  const handleNewItemTextChange = (raw: string) => {
    if (/\r?\n/.test(raw)) {
      const entries = parseMultiLineChecklistText(raw);
      if (entries.length > 1) {
        const baseTs = Date.now();
        const createdItems: ChecklistItem[] = entries.map((entry, idx) => ({
          id: `chk_${baseTs}_${idx}_${Math.random().toString(36).substring(2, 6)}`,
          text: entry.text,
          completed: entry.completed,
          ...(entry.completed ? { completedAt: baseTs } : {}),
          ...(newItemAssignee.trim() ? { assignee: newItemAssignee.trim() } : {}),
        }));
        setItems((prev) => [...prev, ...createdItems]);
        draftItemIdRef.current = null;
        setNewItemText('');
        setNewItemAssignee('');
        const doneCount = entries.filter((e) => e.completed).length;
        showToast(
          doneCount > 0
            ? `📋 여러 줄(${entries.length}건 · 완료 ${doneCount}건)을 할 일 목록으로 추가했습니다`
            : `📋 여러 줄(${entries.length}건)을 할 일 목록으로 분할 추가했습니다`
        );
        return;
      }
      const single = entries[0]?.text || '';
      if (single) {
        setNewItemText(single);
        return;
      }
    }
    setNewItemText(raw);
  };

  const insertNewItemAfter = (afterItemId: string) => {
    const newId = `chk_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    setItems((prev) => {
      const idx = prev.findIndex((i) => i.id === afterItemId);
      const nextItem: ChecklistItem = { id: newId, text: '', completed: false };
      if (idx === -1) return [...prev, nextItem];
      const copy = [...prev];
      copy.splice(idx + 1, 0, nextItem);
      return copy;
    });
    setTimeout(() => {
      itemInputRefs.current[newId]?.focus();
    }, 30);
  };

  // 데스크톱/웹 단축키: Ctrl+S 저장, Ctrl+F 목록 검색
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault?.();
        void flushAutosave().then((ok) => {
          showToast(
            ok
              ? '✓ 저장되었습니다'
              : '⚠️ 저장에 실패했습니다. [저장 실패 · 다시 시도]를 눌러 다시 저장하세요.'
          );
        });
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault?.();
        setIsSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [flushAutosave]);

  const currentBoardName = useMemo(() => {
    const found = boards.find((b) => b.id === boardId);
    return found ? found.name : '내 메모';
  }, [boards, boardId]);

  const toggleSelectItem = (id: string) => {
    setSelectedItemIds((prev) =>
      prev.includes(id) ? prev.filter((itemId) => itemId !== id) : [...prev, id]
    );
  };

  const completeSelectedItems = () => {
    if (selectedItemIds.length === 0) return;
    const selectedSet = new Set(selectedItemIds);
    const now = Date.now();
    const patches = items
      .filter((i) => selectedSet.has(i.id))
      .map((i) => ({ id: i.id, completed: i.completed, completedAt: i.completedAt }));
    setUndoItemsSnapshot({
      kind: 'patch',
      patches,
      label: `${selectedItemIds.length}개 선택 완료`,
    });
    const nextItems = items.map((i) =>
      selectedSet.has(i.id)
        ? { ...i, completed: true, completedAt: i.completedAt || now }
        : i
    );
    setItems(nextItems);
    if (noteIdRef.current) {
      updateNote(noteIdRef.current, { checklist: nextItems });
    }
    setSelectedItemIds([]);
    setIsMultiSelectMode(false);
    showToast(`✓ ${selectedSet.size}개 항목을 완료 처리했습니다`);
  };

  // 항목 ID 단위로 변경분만 되돌려 이후에 추가/수정한 다른 항목을 보존
  const handleUndoItemsAction = () => {
    if (!undoItemsSnapshot) return;
    setItems((prev) => {
      let next = prev;
      if (undoItemsSnapshot.kind === 'patch' && undoItemsSnapshot.patches) {
        const patchMap = new Map(undoItemsSnapshot.patches.map((p) => [p.id, p]));
        next = prev.map((item) => {
          const p = patchMap.get(item.id);
          if (!p) return item;
          return { ...item, completed: p.completed, completedAt: p.completedAt };
        });
      } else if (undoItemsSnapshot.kind === 'restore' && undoItemsSnapshot.removed) {
        const existingIds = new Set(prev.map((i) => i.id));
        const copy = [...prev];
        const sortedRemoved = [...undoItemsSnapshot.removed].sort((a, b) => a.index - b.index);
        for (const entry of sortedRemoved) {
          if (existingIds.has(entry.item.id)) continue;
          const insertIdx = Math.max(0, Math.min(copy.length, entry.index));
          copy.splice(insertIdx, 0, entry.item);
        }
        next = copy;
      } else if (undoItemsSnapshot.kind === 'order' && undoItemsSnapshot.orderIds) {
        const orderRank = new Map(undoItemsSnapshot.orderIds.map((oid, idx) => [oid, idx]));
        next = [...prev].sort((a, b) => {
          const ra = orderRank.has(a.id) ? orderRank.get(a.id)! : Number.MAX_SAFE_INTEGER;
          const rb = orderRank.has(b.id) ? orderRank.get(b.id)! : Number.MAX_SAFE_INTEGER;
          return ra - rb;
        });
      }
      if (noteIdRef.current) {
        updateNote(noteIdRef.current, { checklist: next });
      }
      return next;
    });
    showToast(`↩ '${undoItemsSnapshot.label}'을(를) 되돌렸습니다`);
    setUndoItemsSnapshot(null);
  };

  const resolvedCarryBoardScope =
    initialNote?.boardId && initialNote.boardId !== 'all'
      ? initialNote.boardId
      : activeBoardId !== 'all'
      ? activeBoardId
      : 'all';

  const currentCarryBoardName = useMemo(() => {
    const found = boards.find((b) => b.id === resolvedCarryBoardScope);
    return found ? found.name : '현재 보드';
  }, [boards, resolvedCarryBoardScope]);

  const previousAgendaCandidates = useMemo(
    () =>
      listPreviousMeetingAgendaCandidates(notes, noteIdRef.current || undefined, {
        currentBoardId: resolvedCarryBoardScope,
      }),
    [notes, resolvedCarryBoardScope]
  );

  const primaryCarryCandidates = useMemo(
    () =>
      previousAgendaCandidates.filter((cand) =>
        resolvedCarryBoardScope !== 'all'
          ? !cand.isSampleTutorial && cand.boardId === resolvedCarryBoardScope
          : !cand.isSampleTutorial
      ),
    [previousAgendaCandidates, resolvedCarryBoardScope]
  );

  const otherBoardOrSampleCandidates = useMemo(
    () =>
      previousAgendaCandidates.filter((cand) =>
        resolvedCarryBoardScope !== 'all'
          ? cand.isSampleTutorial || cand.boardId !== resolvedCarryBoardScope
          : cand.isSampleTutorial
      ),
    [previousAgendaCandidates, resolvedCarryBoardScope]
  );

  const handleCarryOverFromMeeting = (sourceNote: Note, linkCompletion = true) => {
    const carried = carryOverOpenAgendaItems(sourceNote, items, { linkCompletion });
    if (carried.length === 0) {
      showToast('모든 미결 안건이 이미 목록에 있습니다.');
      return;
    }
    const nextItems = [...items, ...carried];
    setItems(nextItems);
    if (noteIdRef.current) {
      updateNote(noteIdRef.current, {
        checklist: nextItems,
        ...(linkCompletion ? { previousMeetingNoteId: sourceNote.id } : {}),
      });
    }
    setIsCarryOverOpen(false);
    showToast(
      linkCompletion
        ? `🔗 '${sourceNote.title || '이전 회의록'}' 미결 안건 ${carried.length}건 연결 이어받기 완료 (완료 시 원본과 동기화)`
        : `📋 '${sourceNote.title || '이전 회의록'}' 미결 안건 ${carried.length}건을 독립 사본으로 복사했습니다`
    );
  };

  // 항목 토글 (연결된 이어받기 항목이면 원본 회의 완료 상태까지 즉시 반영)
  const toggleItem = (id: string) => {
    const now = Date.now();
    const nextItems = items.map((item) =>
      item.id === id
        ? {
            ...item,
            completed: !item.completed,
            completedAt: !item.completed ? now : undefined,
          }
        : item
    );
    setItems(nextItems);
    if (noteIdRef.current) {
      updateNote(noteIdRef.current, { checklist: nextItems });
    }
  };

  // 항목 텍스트 수정 (여러 줄 붙여넣기 시 자동 분할 · - [x] 완료 상태 보존)
  const updateItemText = (id: string, text: string) => {
    if (/\r?\n/.test(text)) {
      const entries = parseMultiLineChecklistText(text);
      if (entries.length > 1) {
        const baseTs = Date.now();
        setItems((prev) => {
          const idx = prev.findIndex((i) => i.id === id);
          if (idx === -1) return prev;
          const baseItem = prev[idx];
          const replacement: ChecklistItem[] = entries.map((entry, lIdx) =>
            lIdx === 0
              ? {
                  ...baseItem,
                  text: entry.text,
                  completed: entry.completed || baseItem.completed,
                  ...(entry.completed && !baseItem.completedAt ? { completedAt: baseTs } : {}),
                }
              : {
                  id: `chk_${baseTs}_${lIdx}_${Math.random().toString(36).substring(2, 6)}`,
                  text: entry.text,
                  completed: entry.completed,
                  ...(entry.completed ? { completedAt: baseTs } : {}),
                }
          );
          const next = [...prev];
          next.splice(idx, 1, ...replacement);
          return next;
        });
        const doneCount = entries.filter((e) => e.completed).length;
        showToast(
          doneCount > 0
            ? `📋 ${entries.length}개 항목(완료 ${doneCount}개)으로 나누어 입력했습니다`
            : `📋 ${entries.length}개 항목으로 나누어 입력했습니다`
        );
        return;
      }
    }
    setItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, text } : item))
    );
  };

  // 항목 담당자·예정일·마감일 메타데이터 수정
  const updateItemMeta = (
    id: string,
    partial: Partial<Pick<ChecklistItem, 'assignee' | 'scheduledDate' | 'dueDate'>>
  ) => {
    setItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...partial } : item))
    );
    if ('scheduledDate' in partial || 'dueDate' in partial) {
      setDateDrafts((prev) => {
        const cur = prev[id];
        if (!cur) return prev;
        const next = { ...cur };
        if ('scheduledDate' in partial) {
          next.scheduledDate = partial.scheduledDate;
          next.scheduledError = undefined;
        }
        if ('dueDate' in partial) {
          next.dueDate = partial.dueDate;
          next.dueError = undefined;
        }
        return { ...prev, [id]: next };
      });
    }
  };

  // 항목 삭제 (ID 단위 1단계 되돌리기 지원 - 이후 추가된 항목 보존)
  const deleteItem = (id: string) => {
    const idx = items.findIndex((item) => item.id === id);
    if (idx !== -1) {
      setUndoItemsSnapshot({
        kind: 'restore',
        removed: [{ item: { ...items[idx] }, index: idx }],
        label: '항목 삭제',
      });
    }
    setItems((prev) => prev.filter((item) => item.id !== id));
    setSelectedItemIds((prev) => prev.filter((sid) => sid !== id));
    setDateDrafts((prev) => {
      if (!prev[id]) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  // 미완료 그룹 내 순서 이동 (완료 그룹과 섞이지 않고 미완료 순서 보존)
  const moveUncompletedItem = (id: string, direction: 'up' | 'down') => {
    const uncompletedIds = items.filter((i) => !i.completed).map((i) => i.id);
    const pos = uncompletedIds.indexOf(id);
    if (pos === -1) return;
    const targetPos = direction === 'up' ? pos - 1 : pos + 1;
    if (targetPos < 0 || targetPos >= uncompletedIds.length) return;
    const swapTargetId = uncompletedIds[targetPos];
    const idxA = items.findIndex((i) => i.id === id);
    const idxB = items.findIndex((i) => i.id === swapTargetId);
    if (idxA === -1 || idxB === -1) return;
    const next = [...items];
    const tmp = next[idxA];
    next[idxA] = next[idxB];
    next[idxB] = tmp;
    setItems(next);
  };

  // ColorNote 고급 액션: 완료 항목 하단 자동 정렬 (되돌리기 지원)
  const sortCheckedToBottom = () => {
    setUndoItemsSnapshot({
      kind: 'order',
      orderIds: items.map((i) => i.id),
      label: '완료 항목 하단 정렬',
    });
    setItems((prev) => {
      const unchecked = prev.filter((i) => !i.completed);
      const checked = prev.filter((i) => i.completed);
      return [...unchecked, ...checked];
    });
    showToast('⇅ 완료 항목이 하단으로 정렬되었습니다.');
    setIsMoreMenuOpen(false);
  };

  // ColorNote & Keep 벤치마크 편의성: 가나다 / 알파벳 순 정렬 (되돌리기 지원)
  const sortAlphabetically = () => {
    setUndoItemsSnapshot({
      kind: 'order',
      orderIds: items.map((i) => i.id),
      label: '가나다순 정렬',
    });
    setItems((prev) => {
      return [...prev].sort((a, b) =>
        a.text.localeCompare(b.text, 'ko-KR', { sensitivity: 'base' })
      );
    });
    showToast('🔤 가나다순으로 정렬되었습니다.');
    setIsMoreMenuOpen(false);
  };

  // 체크리스트 항목 1-Tap 복제
  const duplicateItem = (id: string) => {
    const target = items.find((i) => i.id === id);
    if (!target) return;
    const newItem: ChecklistItem = {
      id: 'chk_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
      text: target.text + ' (복사본)',
      completed: false,
    };
    const index = items.findIndex((i) => i.id === id);
    const next = [...items];
    next.splice(index + 1, 0, newItem);
    setItems(next);
    showToast('📋 항목이 복제되었습니다.');
  };

  // 모두 완료 (completedAt 기록 및 되돌리기 지원)
  const checkAll = () => {
    const now = Date.now();
    const patches = items.map((i) => ({ id: i.id, completed: i.completed, completedAt: i.completedAt }));
    setUndoItemsSnapshot({ kind: 'patch', patches, label: '모두 완료' });
    setItems((prev) => prev.map((i) => ({ ...i, completed: true, completedAt: i.completedAt || now })));
    setIsMoreMenuOpen(false);
  };

  // 모두 미완료 (completedAt 해제 및 되돌리기 지원)
  const uncheckAll = () => {
    const patches = items.map((i) => ({ id: i.id, completed: i.completed, completedAt: i.completedAt }));
    setUndoItemsSnapshot({ kind: 'patch', patches, label: '모두 미완료' });
    setItems((prev) => prev.map((i) => ({ ...i, completed: false, completedAt: undefined })));
    setIsMoreMenuOpen(false);
  };

  // 완료된 항목 일괄 삭제 (ID 단위 되돌리기 지원 - 이후 추가된 항목 보존)
  const removeCompleted = () => {
    const removed = items
      .map((item, index) => ({ item: { ...item }, index }))
      .filter((entry) => entry.item.completed);
    const doneCnt = removed.length;
    if (doneCnt === 0) return;
    setUndoItemsSnapshot({
      kind: 'restore',
      removed,
      label: `완료 항목 ${doneCnt}개 삭제`,
    });
    const remaining = items.filter((i) => !i.completed);
    setItems(remaining);
    if (noteIdRef.current) {
      updateNote(noteIdRef.current, { checklist: remaining });
    }
    setSelectedItemIds((prev) => prev.filter((sid) => remaining.some((r) => r.id === sid)));
    setIsMoreMenuOpen(false);
    showToast(`🗑️ 완료 항목 ${doneCnt}개를 삭제했습니다`);
  };

  // 메모 삭제
  const handleDeleteNote = () => {
    cancelAutosave();
    if (noteIdRef.current) {
      deleteNote(noteIdRef.current);
    }
    onClose();
  };

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: activeColorConfig.bg }]}
      edges={['top', 'left', 'right', 'bottom']}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.keyboardContainer}
      >
        {/* ColorNote 상단 타이틀 바 */}
        <View style={[styles.headerBar, { borderBottomColor: activeColorConfig.cardBorder }]}>
          <TouchableOpacity
            style={styles.headerIconButton}
            onPress={() => handleRequestCloseWithAutosave()}
            accessibilityRole="button"
            accessibilityLabel="저장 후 돌아가기"
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          >
            <ArrowLeft size={24} color="#1E293B" />
          </TouchableOpacity>

          {/* 제목 입력창 */}
          <TextInput
            style={styles.titleInput}
            placeholder="체크리스트 제목"
            accessibilityLabel="체크리스트 제목"
            placeholderTextColor="#94A3B8"
            value={title}
            onChangeText={setTitle}
            maxLength={80}
          />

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
                  color: autosaveStatus === 'error' ? '#B91C1C' : '#1E293B',
                }}
              >
                {autosaveLabel}
              </Text>
            </TouchableOpacity>
          )}

          {/* 액션 아이콘들 */}
          <View style={styles.headerActions}>
            {/* 목록 내 검색 토글 */}
            <TouchableOpacity
              style={[styles.headerIconButton, isSearchOpen && styles.activeIconBlue]}
              accessibilityRole="button"
              accessibilityLabel="체크리스트 항목 검색"
              onPress={() => {
                setIsSearchOpen(!isSearchOpen);
                if (isSearchOpen) setSearchQuery('');
              }}
            >
              <Search size={20} color={isSearchOpen ? '#2563EB' : '#475569'} />
            </TouchableOpacity>

            {/* 텍스트 클립보드 복사 */}
            <TouchableOpacity
              style={styles.headerIconButton}
              onPress={() => {
                void handleCopyChecklist();
              }}
              accessibilityRole="button"
              accessibilityLabel="체크리스트 복사"
            >
              <Copy size={20} color="#475569" />
            </TouchableOpacity>

            {/* 음성 녹음 */}
            <TouchableOpacity
              style={[styles.headerIconButton, isRecording && styles.activeIcon]}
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
              <Mic size={20} color={isRecording ? '#DC2626' : '#475569'} />
            </TouchableOpacity>

            {/* 핀 고정 */}
            <TouchableOpacity
              style={styles.headerIconButton}
              onPress={() => setIsPinned(!isPinned)}
            >
              <Pin
                size={20}
                color={isPinned ? '#D97706' : '#94A3B8'}
                fill={isPinned ? '#F59E0B' : 'none'}
              />
            </TouchableOpacity>

            {/* ColorNote 컬러 맵 트리거 */}
            <TouchableOpacity
              style={[
                styles.colorTileHeaderBtn,
                { borderColor: activeColorConfig.cardBorder, backgroundColor: activeColorConfig.bg },
              ]}
              onPress={() => setIsColorPickerOpen(true)}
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

            {/* ColorNote 알람 & 리마인더 버튼 (실시간 스토어 반영) */}
            <TouchableOpacity
              style={[
                styles.headerIconButton,
                liveNote?.reminder && { backgroundColor: '#FEE2E2', borderRadius: 8 },
              ]}
              onPress={() => {
                if (liveNote) {
                  openReminderModal(liveNote);
                } else {
                  showToast('체크리스트를 먼저 저장하신 후 알람을 설정하실 수 있습니다');
                }
              }}
            >
              <Bell
                size={20}
                color={liveNote?.reminder ? '#DC2626' : '#475569'}
                fill={liveNote?.reminder?.pinToStatusBar ? '#DC2626' : 'none'}
              />
            </TouchableOpacity>

            {/* 잠금 토글 버튼 */}
            <TouchableOpacity
              style={styles.headerIconButton}
              onPress={() => {
                if (noteId) {
                  toggleNoteLock(noteId);
                  setIsLocked(!isLocked);
                } else {
                  setIsLocked(!isLocked);
                }
              }}
            >
              {isLocked ? (
                <Lock size={19} color="#EF4444" />
              ) : (
                <Unlock size={19} color="#64748B" />
              )}
            </TouchableOpacity>

            {/* 보관함 이동 버튼 */}
            {noteId ? (
              <TouchableOpacity
                style={styles.headerIconButton}
                accessibilityRole="button"
                accessibilityLabel="보관함으로 이동"
                onPress={() => {
                  void flushAutosave().then((ok) => {
                    if (!ok) {
                      showToast('⚠️ 저장에 실패해 보관을 보류했습니다. 다시 저장한 뒤 이동하세요.');
                      return;
                    }
                    toggleArchiveNote(noteIdRef.current || noteId);
                    onClose();
                  });
                }}
              >
                <Archive size={19} color="#64748B" />
              </TouchableOpacity>
            ) : null}

            {/* 더보기 메뉴 버튼 */}
            <TouchableOpacity
              style={styles.headerIconButton}
              accessibilityRole="button"
              accessibilityLabel="체크리스트 더보기 메뉴"
              onPress={() => setIsMoreMenuOpen(!isMoreMenuOpen)}
            >
              <MoreVertical size={20} color="#475569" />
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
              저장소 기록에 실패해 체크리스트 변경 내용이 아직 저장되지 않았습니다.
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
          testID="checklist-save-location-bar"
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: 14,
            paddingVertical: 5,
            backgroundColor: 'rgba(255,255,255,0.55)',
            borderBottomWidth: 1,
            borderBottomColor: 'rgba(148, 163, 184, 0.2)',
          }}
        >
          <TouchableOpacity
            onPress={() => setIsMetaOpen((v) => !v)}
            accessibilityRole="button"
            accessibilityLabel={`저장 위치 ${currentBoardName} 변경`}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}
          >
            <Folder size={12} color="#475569" />
            <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#334155' }}>
              저장 위치 · {currentBoardName}
            </Text>
          </TouchableOpacity>
          {Boolean(reminderDraft?.date) && (
            <Text style={{ fontSize: 11, fontWeight: '700', color: '#1D4ED8' }}>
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

        {/* 폴더(보드) & 태그 설정 패널 */}
        {isMetaOpen && (
          <View style={styles.metaConfigBar}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.metaBoardRow}>
              <Folder size={13} color="#64748B" />
              <Text style={styles.metaLabel}>폴더:</Text>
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
            </ScrollView>
            <View style={styles.metaTagInputRow}>
              <Tag size={13} color="#64748B" />
              <TextInput
                style={styles.metaTagInput}
                placeholder="태그 입력 후 Enter..."
                placeholderTextColor="#94A3B8"
                value={tagInput}
                onChangeText={setTagInput}
                onSubmitEditing={handleAddTag}
              />
              {tags.map((t) => (
                <TouchableOpacity key={t} style={styles.tagPill} onPress={() => handleRemoveTag(t)}>
                  <Text style={styles.tagPillText}>#{t} ×</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}

        {/* 체크리스트 내 실시간 검색 바 */}
        {isSearchOpen && (
          <View style={styles.inListSearchBar}>
            <Search size={15} color="#64748B" />
            <TextInput
              style={styles.inListSearchInput}
              placeholder="체크리스트 항목 검색..."
              placeholderTextColor="#94A3B8"
              value={searchQuery}
              onChangeText={setSearchQuery}
              autoFocus
            />
            {searchQuery.trim().length > 0 && (
              <View style={styles.searchMatchPill}>
                <Text style={styles.searchMatchPillText}>{searchMatchCount}건 일치</Text>
              </View>
            )}
            <TouchableOpacity
              style={styles.searchCloseBtn}
              accessibilityRole="button"
              accessibilityLabel="체크리스트 검색 닫기"
              onPress={() => {
                setIsSearchOpen(false);
                setSearchQuery('');
              }}
            >
              <X size={15} color="#64748B" />
            </TouchableOpacity>
          </View>
        )}

        {/* 더보기 드롭다운 팝업 메뉴 (ColorNote 스타일) */}
        {isMoreMenuOpen && (
          <View style={styles.dropdownMenu}>
            <TouchableOpacity style={styles.dropdownItem} onPress={sortCheckedToBottom}>
              <ArrowUpDown size={16} color="#2563EB" />
              <Text style={styles.dropdownText}>완료 항목 하단 정렬</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.dropdownItem} onPress={sortAlphabetically}>
              <ArrowUpDown size={16} color="#7C3AED" />
              <Text style={styles.dropdownText}>가나다 / 알파벳 순 정렬</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.dropdownItem} onPress={checkAll}>
              <CheckSquare size={16} color="#059669" />
              <Text style={styles.dropdownText}>모두 완료 체크</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.dropdownItem} onPress={uncheckAll}>
              <Square size={16} color="#64748B" />
              <Text style={styles.dropdownText}>모두 체크 해제</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.dropdownItem} onPress={removeCompleted}>
              <Trash2 size={16} color="#DC2626" />
              <Text style={[styles.dropdownText, { color: '#DC2626' }]}>완료 항목 삭제</Text>
            </TouchableOpacity>
            <View style={styles.menuDivider} />
            <TouchableOpacity style={styles.dropdownItem} onPress={handleDeleteNote}>
              <Trash2 size={16} color="#991B1B" />
              <Text style={[styles.dropdownText, { color: '#991B1B' }]}>이 메모 전체 삭제</Text>
            </TouchableOpacity>
          </View>
        )}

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

        {/* 음성 녹음 스튜디오 */}
        {(isRecording || audioNotes.length > 0) && (
          <AudioRecordingStudio
            isRecording={isRecording}
            stopRequestCount={recordStopRequestCount}
            audioNotes={audioNotes}
            onStopRecording={(newAudio) => {
              setAudioNotes((prev) => [...prev, newAudio]);
              setIsRecording(false);
            }}
            onCancelRecording={() => setIsRecording(false)}
            onDeleteAudio={(id) => setAudioNotes((prev) => prev.filter((a) => a.id !== id))}
          />
        )}

        {/* 체크리스트 진행도 바 (ColorNote 진행률 시각화) */}
        <View style={styles.progressContainer}>
          <View style={styles.progressInfoRow}>
            <View style={styles.progressBadge}>
              <ListCheck size={14} color="#059669" />
              <Text style={styles.progressText}>
                {totalCount}개 중 {completedCount}개 완료
              </Text>
            </View>
            <Text style={styles.progressPercentText}>{progressPercent}%</Text>
          </View>
          <View style={styles.progressBarBackground}>
            <View
              style={[
                styles.progressBarFill,
                { width: `${progressPercent}%`, backgroundColor: progressPercent === 100 ? '#10B981' : '#059669' },
              ]}
            />
          </View>
        </View>

        {/* ColorNote view_checklist_header_additem: 최상단 빠른 항목 추가 바 */}
        <View style={styles.addItemHeaderRow}>
          <TouchableOpacity
            style={styles.addItemPlusBtn}
            onPress={handleAddItem}
            accessibilityRole="button"
            accessibilityLabel="할 일 추가"
            disabled={!newItemText.trim()}
          >
            <Plus size={20} color="#FFFFFF" />
          </TouchableOpacity>
          <TextInput
            ref={addItemInputRef}
            style={[styles.addItemInput, { fontSize: currentFontConfig.size }]}
            placeholder="새 할 일 입력 (Enter로 다음 추가 · 여러 줄 붙여넣기 분할)"
            accessibilityLabel="새 할 일 입력"
            placeholderTextColor="#64748B"
            value={newItemText}
            onChangeText={handleNewItemTextChange}
            onSubmitEditing={handleAddItem}
            blurOnSubmit={false}
            autoFocus={!initialNote}
            returnKeyType="done"
            {...(Platform.OS === 'web'
              ? ({
                  onPaste: (e: any) => {
                    const pasted = e?.clipboardData?.getData?.('text/plain') || '';
                    if (/\r?\n/.test(pasted)) {
                      const lines = parseMultiLineChecklistText(pasted);
                      if (lines.length > 1) {
                        e.preventDefault();
                        handleNewItemTextChange(pasted);
                      }
                    }
                  },
                } as any)
              : {})}
          />
          <TextInput
            style={{
              width: 82,
              backgroundColor: '#FFFFFF',
              borderWidth: 1,
              borderColor: '#CBD5E1',
              borderRadius: 8,
              paddingHorizontal: 7,
              paddingVertical: 4,
              fontSize: 11.5,
              color: '#0F172A',
            }}
            placeholder="담당자"
            accessibilityLabel="할 일 담당자"
            placeholderTextColor="#94A3B8"
            value={newItemAssignee}
            onChangeText={setNewItemAssignee}
          />
          {newItemText.trim().length > 0 && (
            <TouchableOpacity style={styles.addItemConfirmBtn} onPress={handleAddItem} accessibilityRole="button">
              <Text style={styles.addItemConfirmText}>추가</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* 163 · 이전 회의 미결 안건 이어받기 바 */}
        <View style={{ paddingHorizontal: 14, paddingVertical: 6, backgroundColor: '#F8FAFC', borderBottomWidth: 1, borderBottomColor: '#E2E8F0', gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="이전 회의 미결 안건 이어받기"
              onPress={() => setIsCarryOverOpen((v) => !v)}
              style={{
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 7,
                backgroundColor: isCarryOverOpen ? '#2563EB' : '#EFF6FF',
                borderWidth: 1,
                borderColor: isCarryOverOpen ? '#1D4ED8' : '#93C5FD',
              }}
            >
              <Text style={{ fontSize: 11.5, fontWeight: '700', color: isCarryOverOpen ? '#FFFFFF' : '#1D4ED8' }}>
                ↩ 이전 회의 미결 안건 이어받기 ({primaryCarryCandidates.length})
              </Text>
            </TouchableOpacity>
            {liveNote?.previousMeetingNoteId && (() => {
              const prevMeeting = notes.find((n) => n.id === liveNote.previousMeetingNoteId);
              if (!prevMeeting) return null;
              return (
                <TouchableOpacity
                  onPress={() => openEditNoteEditor(prevMeeting)}
                  accessibilityRole="button"
                  accessibilityLabel="이전 회의록 원문 열기"
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#0F766E' }}>
                    🔗 연결됨: {prevMeeting.title || '이전 회의'}
                  </Text>
                </TouchableOpacity>
              );
            })()}
          </View>

          {isCarryOverOpen && (() => {
            const renderCandidateCard = (cand: (typeof previousAgendaCandidates)[number]) => {
              const sourceNote = notes.find((n) => n.id === cand.sourceNoteId);
              if (!sourceNote) return null;
              const candBoardName =
                boards.find((b) => b.id === cand.boardId)?.name ||
                (cand.boardId === 'all' ? '전체 메모' : cand.boardId);
              return (
                <View
                  key={cand.sourceNoteId}
                  style={{
                    backgroundColor: '#FFFFFF',
                    padding: 9,
                    borderRadius: 8,
                    borderWidth: 1,
                    borderColor: cand.isSampleTutorial ? '#FDE68A' : '#CBD5E1',
                    gap: 6,
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 5 }}>
                    <Text style={{ fontSize: 12, fontWeight: '800', color: '#0F172A' }}>
                      {cand.sourceNoteTitle}
                    </Text>
                    <View style={{ backgroundColor: '#F1F5F9', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 5 }}>
                      <Text style={{ fontSize: 10, fontWeight: '700', color: '#334155' }}>
                        {candBoardName}
                      </Text>
                    </View>
                    {cand.sourceDateLabel ? (
                      <View style={{ backgroundColor: '#EFF6FF', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 5 }}>
                        <Text style={{ fontSize: 10, fontWeight: '700', color: '#1D4ED8' }}>
                          {cand.sourceDateLabel}
                        </Text>
                      </View>
                    ) : null}
                    {cand.isSampleTutorial && (
                      <View style={{ backgroundColor: '#FEF3C7', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 5 }}>
                        <Text style={{ fontSize: 10, fontWeight: '800', color: '#B45309' }}>예제</Text>
                      </View>
                    )}
                  </View>

                  <Text style={{ fontSize: 10.5, color: '#475569' }}>
                    미완료 {cand.openItems.length}건 · 완료됨 {cand.completedSkippedCount}건 제외
                  </Text>

                  {cand.previewItemTexts.length > 0 && (
                    <Text style={{ fontSize: 11, color: '#334155' }} numberOfLines={2}>
                      가져올 항목: {cand.previewItemTexts.join(' · ')}
                      {cand.openItems.length > cand.previewItemTexts.length
                        ? ` 외 ${cand.openItems.length - cand.previewItemTexts.length}건`
                        : ''}
                    </Text>
                  )}

                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel={`${cand.sourceNoteTitle} 미결 안건 가져오기`}
                      onPress={() => handleCarryOverFromMeeting(sourceNote, true)}
                      style={{
                        paddingHorizontal: 9,
                        paddingVertical: 5,
                        borderRadius: 6,
                        backgroundColor: '#059669',
                      }}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#FFFFFF' }}>
                        연결 이어받기 ({cand.openItems.length}건)
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel={`${cand.sourceNoteTitle} 독립 복사`}
                      onPress={() => handleCarryOverFromMeeting(sourceNote, false)}
                      style={{
                        paddingHorizontal: 9,
                        paddingVertical: 5,
                        borderRadius: 6,
                        backgroundColor: '#F1F5F9',
                        borderWidth: 1,
                        borderColor: '#CBD5E1',
                      }}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#334155' }}>
                        독립 복사
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              );
            };

            return (
              <View style={{ gap: 6, marginTop: 2 }}>
                {primaryCarryCandidates.length === 0 ? (
                  <Text style={{ fontSize: 11, color: '#64748B' }}>
                    {resolvedCarryBoardScope !== 'all'
                      ? `${currentCarryBoardName} 보드에 이어받을 미완료 안건이 있는 이전 회의록이 없습니다.`
                      : '가져올 미완료 안건이 있는 이전 회의/체크리스트 노트가 없습니다.'}
                  </Text>
                ) : (
                  primaryCarryCandidates.slice(0, 6).map(renderCandidateCard)
                )}

                {otherBoardOrSampleCandidates.length > 0 && (
                  <View style={{ gap: 6, marginTop: 2 }}>
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel="다른 보드 및 예제 회의록 후보 토글"
                      onPress={() => setShowOtherBoardCarryOver((v) => !v)}
                      style={{
                        alignSelf: 'flex-start',
                        paddingHorizontal: 9,
                        paddingVertical: 5,
                        borderRadius: 6,
                        backgroundColor: '#FFFFFF',
                        borderWidth: 1,
                        borderColor: '#CBD5E1',
                      }}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#475569' }}>
                        {showOtherBoardCarryOver
                          ? `다른 보드 · 예제 접기 ▲`
                          : `다른 보드 · 예제 보기 (${otherBoardOrSampleCandidates.length}) ▼`}
                      </Text>
                    </TouchableOpacity>
                    {showOtherBoardCarryOver &&
                      otherBoardOrSampleCandidates.slice(0, 8).map(renderCandidateCard)}
                  </View>
                )}
              </View>
            );
          })()}
        </View>

        {/* 다중 선택 액션 바 & 1단계 실행 취소 바 */}
        {(isMultiSelectMode || undoItemsSnapshot || completedCount > 0) && (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 6,
              paddingHorizontal: 14,
              paddingVertical: 6,
              backgroundColor: isMultiSelectMode ? '#EFF6FF' : '#F8FAFC',
              borderBottomWidth: 1,
              borderBottomColor: '#E2E8F0',
            }}
          >
            <TouchableOpacity
              testID="checklist-multiselect-toggle"
              onPress={() => {
                setIsMultiSelectMode((prev) => !prev);
                setSelectedItemIds([]);
              }}
              accessibilityRole="button"
              accessibilityLabel="여러 항목 선택 모드 전환"
              style={{
                paddingHorizontal: 8,
                paddingVertical: 4,
                borderRadius: 6,
                backgroundColor: isMultiSelectMode ? '#2563EB' : '#FFFFFF',
                borderWidth: 1,
                borderColor: isMultiSelectMode ? '#1D4ED8' : '#CBD5E1',
              }}
            >
              <Text style={{ fontSize: 11, fontWeight: '700', color: isMultiSelectMode ? '#FFFFFF' : '#334155' }}>
                {isMultiSelectMode ? `선택 완료 (${selectedItemIds.length}개 선택)` : '다중 선택'}
              </Text>
            </TouchableOpacity>

            {isMultiSelectMode && (
              <>
                <Text style={{ fontSize: 11, fontWeight: '800', color: '#1D4ED8' }} testID="checklist-selected-count">
                  {selectedItemIds.length}개 선택됨
                </Text>
                <TouchableOpacity
                  testID="checklist-complete-selected-btn"
                  disabled={selectedItemIds.length === 0}
                  onPress={completeSelectedItems}
                  accessibilityRole="button"
                  accessibilityLabel="선택 완료"
                  style={{
                    paddingHorizontal: 8,
                    paddingVertical: 4,
                    borderRadius: 6,
                    backgroundColor: selectedItemIds.length > 0 ? '#059669' : '#CBD5E1',
                  }}
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#FFFFFF' }}>
                    선택 완료
                  </Text>
                </TouchableOpacity>
              </>
            )}

            {completedCount > 0 && (
              <>
                <TouchableOpacity
                  testID="checklist-toggle-completed-btn"
                  onPress={() => setIsCompletedCollapsed((prev) => !prev)}
                  accessibilityRole="button"
                  accessibilityLabel={isCompletedCollapsed ? '완료 항목 보기' : '완료 항목 숨기기'}
                  style={{
                    paddingHorizontal: 8,
                    paddingVertical: 4,
                    borderRadius: 6,
                    backgroundColor: '#FFFFFF',
                    borderWidth: 1,
                    borderColor: '#CBD5E1',
                  }}
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#475569' }}>
                    {isCompletedCollapsed
                      ? `완료 항목 보기 (${completedCount})`
                      : `완료 항목 숨기기 (${completedCount})`}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  testID="checklist-delete-completed-btn"
                  onPress={removeCompleted}
                  accessibilityRole="button"
                  accessibilityLabel="완료 항목 삭제"
                  style={{
                    paddingHorizontal: 8,
                    paddingVertical: 4,
                    borderRadius: 6,
                    backgroundColor: '#FEE2E2',
                    borderWidth: 1,
                    borderColor: '#FECACA',
                  }}
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#DC2626' }}>
                    완료 항목 삭제
                  </Text>
                </TouchableOpacity>
              </>
            )}

            {undoItemsSnapshot && (
              <TouchableOpacity
                testID="checklist-undo-bar"
                onPress={handleUndoItemsAction}
                accessibilityRole="button"
                accessibilityLabel="체크리스트 직전 작업 되돌리기"
                style={{
                  marginLeft: 'auto',
                  paddingHorizontal: 9,
                  paddingVertical: 4,
                  borderRadius: 6,
                  backgroundColor: '#FEF3C7',
                  borderWidth: 1,
                  borderColor: '#F59E0B',
                }}
              >
                <Text style={{ fontSize: 11, fontWeight: '800', color: '#B45309' }}>
                  ↩ 되돌리기 ({undoItemsSnapshot.label})
                </Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* 체크리스트 목록 영역 (미완료 순서 보존 + 접을 수 있는 완료 그룹) */}
        <ScrollView
          style={styles.itemsScrollView}
          contentContainerStyle={styles.itemsContentContainer}
          keyboardShouldPersistTaps="handled"
        >
          {(() => {
            const uncompletedEntries = items
              .map((it, idx) => ({ item: it, index: idx }))
              .filter(({ item }) => !item.completed);
            const completedEntries = items
              .map((it, idx) => ({ item: it, index: idx }))
              .filter(({ item }) => item.completed);
            const todayStr = localDateString();
            const addDaysLocal = (offset: number) => {
              const dt = new Date();
              dt.setDate(dt.getDate() + offset);
              return localDateString(dt);
            };

            const renderChecklistRow = (
              item: ChecklistItem,
              index: number,
              sectionPos: number,
              sectionTotal: number
            ) => {
              const isMatched =
                searchQuery.trim().length > 0 &&
                item.text.toLowerCase().includes(searchQuery.trim().toLowerCase());
              const isTodayScheduled = item.scheduledDate === todayStr;
              const isEditingMeta = editingMetaItemId === item.id;
              const isRowSelected = selectedItemIds.includes(item.id);
              return (
                <View
                  key={item.id}
                  {...(Platform.OS === 'web' ? {
                    onKeyDown: (event: React.KeyboardEvent) => {
                      if (event.key === ' ' && (event.target as HTMLElement).getAttribute('role') === 'checkbox') {
                        event.preventDefault();
                        if (!event.repeat) toggleItem(item.id);
                      }
                    },
                  } : {})}
                  style={[
                    styles.itemRow,
                    { flexDirection: 'column', alignItems: 'stretch' },
                    item.completed && styles.itemRowCompleted,
                    isMatched && styles.itemRowMatched,
                    isRowSelected && { backgroundColor: '#EFF6FF' },
                    { borderBottomColor: activeColorConfig.cardBorder },
                  ]}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    {isMultiSelectMode && (
                      <TouchableOpacity
                        testID={`checklist-select-${item.id}`}
                        onPress={() => toggleSelectItem(item.id)}
                        accessibilityRole="checkbox"
                        accessibilityLabel={`${item.text.trim() || `할 일 ${index + 1}`} 다중 선택`}
                        aria-checked={isRowSelected}
                        style={{ marginRight: 6 }}
                      >
                        <View
                          style={{
                            width: 18,
                            height: 18,
                            borderRadius: 9,
                            borderWidth: 1.5,
                            borderColor: isRowSelected ? '#2563EB' : '#94A3B8',
                            backgroundColor: isRowSelected ? '#2563EB' : '#FFFFFF',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          {isRowSelected && <Check size={11} color="#FFFFFF" strokeWidth={3} />}
                        </View>
                      </TouchableOpacity>
                    )}

                    {/* 체크박스 버튼 */}
                    <TouchableOpacity
                      style={styles.checkboxTouch}
                      onPress={() => toggleItem(item.id)}
                      accessibilityRole="checkbox"
                      accessibilityLabel={item.text.trim() || `할 일 ${index + 1}`}
                      aria-checked={item.completed}
                      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    >
                      {item.completed ? (
                        <View style={styles.checkedBox}>
                          <Check size={14} color="#FFFFFF" strokeWidth={3} />
                        </View>
                      ) : (
                        <View style={styles.uncheckSquare} />
                      )}
                    </TouchableOpacity>

                    {/* 항목 텍스트 입력창 + 담당자·실행예정·마감·원본 연결 배지 */}
                    <View style={{ flex: 1 }}>
                      <TextInput
                        ref={(el) => {
                          itemInputRefs.current[item.id] = el;
                        }}
                        style={[
                          styles.itemTextInput,
                          { fontSize: currentFontConfig.size },
                          item.completed && styles.itemTextCompleted,
                          isMatched && styles.itemTextMatched,
                        ]}
                        value={item.text}
                        onChangeText={(text) => updateItemText(item.id, text)}
                        onSubmitEditing={() => {
                          if (item.text.trim()) insertNewItemAfter(item.id);
                        }}
                        blurOnSubmit={false}
                        returnKeyType="next"
                      />
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 5, marginTop: 4 }}>
                        <TouchableOpacity
                          onPress={() =>
                            updateItemMeta(item.id, {
                              scheduledDate: isTodayScheduled ? undefined : todayStr,
                            })
                          }
                          accessibilityRole="button"
                          accessibilityLabel={`${item.text.trim() || `할 일 ${index + 1}`} ${isTodayScheduled ? '오늘 해제' : '오늘 지정'}`}
                          style={{
                            backgroundColor: isTodayScheduled ? '#DCFCE7' : '#F8FAFC',
                            paddingHorizontal: 7,
                            paddingVertical: 2,
                            borderRadius: 6,
                            borderWidth: 1,
                            borderColor: isTodayScheduled ? '#86EFAC' : '#CBD5E1',
                          }}
                        >
                          <Text style={{ fontSize: 10.5, fontWeight: '700', color: isTodayScheduled ? '#15803D' : '#475569' }}>
                            {isTodayScheduled ? '✓ 📅 오늘' : '📅 오늘'}
                          </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          onPress={() => setEditingMetaItemId(isEditingMeta ? null : item.id)}
                          accessibilityRole="button"
                          accessibilityLabel={`${item.text.trim() || `할 일 ${index + 1}`} 담당자·날짜 수정`}
                          style={{
                            backgroundColor: item.assignee ? '#EEF2FF' : '#F8FAFC',
                            paddingHorizontal: 7,
                            paddingVertical: 2,
                            borderRadius: 6,
                            borderWidth: 1,
                            borderColor: item.assignee ? '#C7D2FE' : '#CBD5E1',
                          }}
                        >
                          <Text style={{ fontSize: 10.5, fontWeight: '700', color: item.assignee ? '#4338CA' : '#475569' }}>
                            {item.assignee ? `👤 ${item.assignee}` : '+ 담당자'}
                          </Text>
                        </TouchableOpacity>

                        {/* 실행 예정(scheduledDate)과 마감(dueDate)을 분리하여 독립 표시 */}
                        <TouchableOpacity
                          onPress={() => setEditingMetaItemId(isEditingMeta ? null : item.id)}
                          accessibilityRole="button"
                          accessibilityLabel={`${item.text.trim() || `할 일 ${index + 1}`} 실행 예정 지정`}
                          style={{
                            backgroundColor: item.scheduledDate ? '#EFF6FF' : '#F8FAFC',
                            paddingHorizontal: 7,
                            paddingVertical: 2,
                            borderRadius: 6,
                            borderWidth: 1,
                            borderColor: item.scheduledDate ? '#93C5FD' : '#CBD5E1',
                          }}
                        >
                          <Text style={{ fontSize: 10.5, fontWeight: '700', color: item.scheduledDate ? '#1D4ED8' : '#475569' }}>
                            {item.scheduledDate
                              ? `📅 실행 예정 ${formatKoreanCalendarChipDate(item.scheduledDate)}`
                              : '📅 실행 예정'}
                          </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          onPress={() => setEditingMetaItemId(isEditingMeta ? null : item.id)}
                          accessibilityRole="button"
                          accessibilityLabel={`${item.text.trim() || `할 일 ${index + 1}`} 마감일 지정`}
                          style={{
                            backgroundColor: item.dueDate ? '#FEF3C7' : '#F8FAFC',
                            paddingHorizontal: 7,
                            paddingVertical: 2,
                            borderRadius: 6,
                            borderWidth: 1,
                            borderColor: item.dueDate ? '#FCD34D' : '#CBD5E1',
                          }}
                        >
                          <Text style={{ fontSize: 10.5, fontWeight: '700', color: item.dueDate ? '#B45309' : '#475569' }}>
                            {item.dueDate
                              ? `⏰ 마감 ${formatKoreanCalendarChipDate(item.dueDate)}`
                              : '⏰ 마감'}
                          </Text>
                        </TouchableOpacity>

                        {(item.carriedFromNoteId || item.carriedFromTitle) && (() => {
                          const srcNote = item.carriedFromNoteId
                            ? notes.find((n) => n.id === item.carriedFromNoteId)
                            : undefined;
                          const isLinked = item.linkCompletionToSource !== false && Boolean(srcNote);
                          const openSourceAction = () => {
                            if (!srcNote) return;
                            void flushAutosave().then((ok) => {
                              if (!ok) {
                                showToast('⚠️ 저장에 실패해 메모를 이동하기 전에 다시 저장해 주세요.');
                                return;
                              }
                              openEditNoteEditor(srcNote);
                            });
                          };
                          return (
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                              <View
                                style={{
                                  backgroundColor: isLinked ? '#ECFDF5' : '#F1F5F9',
                                  paddingHorizontal: 6,
                                  paddingVertical: 2,
                                  borderRadius: 5,
                                  borderWidth: 1,
                                  borderColor: isLinked ? '#A7F3D0' : '#CBD5E1',
                                }}
                              >
                                <Text style={{ fontSize: 10.5, fontWeight: '700', color: isLinked ? '#047857' : '#475569' }}>
                                  {isLinked
                                    ? `🔗 원본과 연결됨 (완료 연동) · ${item.carriedFromTitle || srcNote?.title || '이전 회의록'}`
                                    : `📋 독립 사본 (연동 안 함) · ${item.carriedFromTitle || '이전 회의록'}`}
                                </Text>
                              </View>
                              {srcNote && (
                                <TouchableOpacity
                                  onPress={openSourceAction}
                                  style={{
                                    backgroundColor: '#EFF6FF',
                                    paddingHorizontal: 6,
                                    paddingVertical: 2,
                                    borderRadius: 5,
                                    borderWidth: 1,
                                    borderColor: '#BFDBFE',
                                  }}
                                  accessibilityRole="button"
                                  accessibilityLabel={`이전 회의록 열기: ${item.carriedFromTitle || '회의'}`}
                                >
                                  <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#1D4ED8' }}>
                                    원본으로 이동
                                  </Text>
                                </TouchableOpacity>
                              )}
                            </View>
                          );
                        })()}
                      </View>
                    </View>

                    {/* 순서 조정 (미완료 목록 내 순서 보존), 복제 & 삭제 액션 */}
                    <View style={styles.itemActions}>
                      {!item.completed && sectionPos > 0 && (
                        <TouchableOpacity
                          style={styles.reorderBtn}
                          onPress={() => moveUncompletedItem(item.id, 'up')}
                        >
                          <ChevronUp size={16} color="#94A3B8" />
                        </TouchableOpacity>
                      )}
                      {!item.completed && sectionPos < sectionTotal - 1 && (
                        <TouchableOpacity
                          style={styles.reorderBtn}
                          onPress={() => moveUncompletedItem(item.id, 'down')}
                        >
                          <ChevronDown size={16} color="#94A3B8" />
                        </TouchableOpacity>
                      )}
                      <TouchableOpacity
                        style={styles.reorderBtn}
                        accessibilityRole="button"
                        accessibilityLabel={`${item.text || '항목'} 복제`}
                        onPress={() => duplicateItem(item.id)}
                      >
                        <Copy size={14} color="#94A3B8" />
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.deleteItemBtn}
                        onPress={() => deleteItem(item.id)}
                      >
                        <X size={16} color="#94A3B8" />
                      </TouchableOpacity>
                    </View>
                  </View>

                  {isEditingMeta && (
                    <View
                      style={{
                        marginTop: 8,
                        marginLeft: 34,
                        backgroundColor: '#FFFFFF',
                        borderWidth: 1,
                        borderColor: '#CBD5E1',
                        borderRadius: 9,
                        padding: 10,
                        gap: 8,
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <Text style={{ fontSize: 11, fontWeight: '800', color: '#334155', width: 54 }}>담당자</Text>
                        <TextInput
                          style={{
                            flex: 1,
                            minWidth: 110,
                            backgroundColor: '#F8FAFC',
                            borderWidth: 1,
                            borderColor: '#CBD5E1',
                            borderRadius: 7,
                            paddingHorizontal: 8,
                            paddingVertical: 4,
                            fontSize: 12,
                            color: '#0F172A',
                          }}
                          placeholder="담당자 이름"
                          placeholderTextColor="#94A3B8"
                          accessibilityLabel="항목 담당자 수정"
                          value={item.assignee || ''}
                          onChangeText={(txt) =>
                            updateItemMeta(item.id, { assignee: txt.trim() ? txt : undefined })
                          }
                        />
                        {Boolean(item.assignee) && (
                          <TouchableOpacity
                            onPress={() => updateItemMeta(item.id, { assignee: undefined })}
                            accessibilityRole="button"
                            accessibilityLabel="항목 담당자 지우기"
                            style={{ backgroundColor: '#FEF2F2', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 }}
                          >
                            <Text style={{ fontSize: 11, fontWeight: '700', color: '#DC2626' }}>해제</Text>
                          </TouchableOpacity>
                        )}
                      </View>

                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <Text style={{ fontSize: 11, fontWeight: '800', color: '#1D4ED8', width: 54 }}>실행 예정</Text>
                        <TextInput
                          style={{
                            width: 112,
                            backgroundColor: '#F8FAFC',
                            borderWidth: 1,
                            borderColor: '#CBD5E1',
                            borderRadius: 7,
                            paddingHorizontal: 8,
                            paddingVertical: 4,
                            fontSize: 12,
                            color: '#0F172A',
                          }}
                          placeholder="YYYY-MM-DD"
                          placeholderTextColor="#94A3B8"
                          accessibilityLabel="항목 실행 예정일 입력"
                          value={dateDrafts[item.id]?.scheduledDate ?? item.scheduledDate ?? ''}
                          onChangeText={(txt) => {
                            const trimmed = txt.trim();
                            if (!trimmed) {
                              setDateDrafts((prev) => ({
                                ...prev,
                                [item.id]: {
                                  ...prev[item.id],
                                  scheduledDate: '',
                                  scheduledError: item.scheduledDate
                                    ? '기존 예정일이 유지됩니다. 지우려면 해제 버튼을 누르세요.'
                                    : undefined,
                                },
                              }));
                            } else if (isValidIsoDate(trimmed)) {
                              setDateDrafts((prev) => ({ ...prev, [item.id]: { ...prev[item.id], scheduledDate: trimmed, scheduledError: undefined } }));
                              updateItemMeta(item.id, { scheduledDate: trimmed });
                            } else {
                              setDateDrafts((prev) => ({
                                ...prev,
                                [item.id]: {
                                  ...prev[item.id],
                                  scheduledDate: txt,
                                  scheduledError: '날짜 형식은 YYYY-MM-DD(실제 날짜)로 입력하세요.',
                                },
                              }));
                            }
                          }}
                        />
                        <TouchableOpacity
                          onPress={() => updateItemMeta(item.id, { scheduledDate: todayStr })}
                          accessibilityRole="button"
                          accessibilityLabel="실행 예정 오늘"
                          style={{ backgroundColor: '#DCFCE7', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 }}
                        >
                          <Text style={{ fontSize: 11, fontWeight: '700', color: '#15803D' }}>오늘</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => updateItemMeta(item.id, { scheduledDate: addDaysLocal(1) })}
                          accessibilityRole="button"
                          accessibilityLabel="실행 예정 내일"
                          style={{ backgroundColor: '#F1F5F9', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 }}
                        >
                          <Text style={{ fontSize: 11, fontWeight: '700', color: '#334155' }}>내일</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => updateItemMeta(item.id, { scheduledDate: addDaysLocal(7) })}
                          accessibilityRole="button"
                          accessibilityLabel="실행 예정 다음 주"
                          style={{ backgroundColor: '#EFF6FF', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 }}
                        >
                          <Text style={{ fontSize: 11, fontWeight: '700', color: '#1D4ED8' }}>다음 주</Text>
                        </TouchableOpacity>
                        {Boolean(item.scheduledDate) && (
                          <TouchableOpacity
                            onPress={() => updateItemMeta(item.id, { scheduledDate: undefined })}
                            accessibilityRole="button"
                            accessibilityLabel="실행 예정일 해제"
                            style={{ backgroundColor: '#FEF2F2', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 }}
                          >
                            <Text style={{ fontSize: 11, fontWeight: '700', color: '#DC2626' }}>해제</Text>
                          </TouchableOpacity>
                        )}
                      </View>

                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <Text style={{ fontSize: 11, fontWeight: '800', color: '#B45309', width: 54 }}>마감</Text>
                        <TextInput
                          style={{
                            width: 112,
                            backgroundColor: '#F8FAFC',
                            borderWidth: 1,
                            borderColor: '#CBD5E1',
                            borderRadius: 7,
                            paddingHorizontal: 8,
                            paddingVertical: 4,
                            fontSize: 12,
                            color: '#0F172A',
                          }}
                          placeholder="YYYY-MM-DD"
                          placeholderTextColor="#94A3B8"
                          accessibilityLabel="항목 마감일 입력"
                          value={dateDrafts[item.id]?.dueDate ?? item.dueDate ?? ''}
                          onChangeText={(txt) => {
                            const trimmed = txt.trim();
                            if (!trimmed) {
                              setDateDrafts((prev) => ({
                                ...prev,
                                [item.id]: {
                                  ...prev[item.id],
                                  dueDate: '',
                                  dueError: item.dueDate
                                    ? '기존 마감일이 유지됩니다. 지우려면 해제 버튼을 누르세요.'
                                    : undefined,
                                },
                              }));
                            } else if (isValidIsoDate(trimmed)) {
                              setDateDrafts((prev) => ({ ...prev, [item.id]: { ...prev[item.id], dueDate: trimmed, dueError: undefined } }));
                              updateItemMeta(item.id, { dueDate: trimmed });
                            } else {
                              setDateDrafts((prev) => ({
                                ...prev,
                                [item.id]: {
                                  ...prev[item.id],
                                  dueDate: txt,
                                  dueError: '날짜 형식은 YYYY-MM-DD(실제 날짜)로 입력하세요.',
                                },
                              }));
                            }
                          }}
                        />
                        <TouchableOpacity
                          onPress={() => updateItemMeta(item.id, { dueDate: todayStr })}
                          accessibilityRole="button"
                          accessibilityLabel="마감 오늘"
                          style={{ backgroundColor: '#FEF3C7', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 }}
                        >
                          <Text style={{ fontSize: 11, fontWeight: '700', color: '#B45309' }}>오늘</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => updateItemMeta(item.id, { dueDate: addDaysLocal(1) })}
                          accessibilityRole="button"
                          accessibilityLabel="마감 내일"
                          style={{ backgroundColor: '#F1F5F9', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 }}
                        >
                          <Text style={{ fontSize: 11, fontWeight: '700', color: '#334155' }}>내일</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => updateItemMeta(item.id, { dueDate: addDaysLocal(7) })}
                          accessibilityRole="button"
                          accessibilityLabel="마감 다음 주"
                          style={{ backgroundColor: '#FEF3C7', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 }}
                        >
                          <Text style={{ fontSize: 11, fontWeight: '700', color: '#92400E' }}>다음 주</Text>
                        </TouchableOpacity>
                        {Boolean(item.dueDate) && (
                          <TouchableOpacity
                            onPress={() => updateItemMeta(item.id, { dueDate: undefined })}
                            accessibilityRole="button"
                            accessibilityLabel="마감일 해제"
                            style={{ backgroundColor: '#FEF2F2', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 }}
                          >
                            <Text style={{ fontSize: 11, fontWeight: '700', color: '#DC2626' }}>해제</Text>
                          </TouchableOpacity>
                        )}
                        <TouchableOpacity
                          onPress={() => {
                            if (dateDrafts[item.id]?.scheduledError || dateDrafts[item.id]?.dueError) {
                              showToast('날짜 형식을 수정하거나 해제 버튼으로 지워 주세요.');
                              return;
                            }
                            setDateDrafts((prev) => {
                              if (!prev[item.id]) return prev;
                              const next = { ...prev };
                              delete next[item.id];
                              return next;
                            });
                            setEditingMetaItemId(null);
                          }}
                          accessibilityRole="button"
                          accessibilityLabel="항목 편집 닫기"
                          style={{ marginLeft: 'auto', backgroundColor: '#2563EB', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6 }}
                        >
                          <Text style={{ fontSize: 11, fontWeight: '700', color: '#FFFFFF' }}>완료</Text>
                        </TouchableOpacity>
                      </View>
                      {Boolean(dateDrafts[item.id]?.scheduledError) && (
                        <Text
                          accessibilityRole="alert"
                          style={{ fontSize: 11, fontWeight: '700', color: '#DC2626', marginLeft: 60 }}
                        >
                          실행 예정: {dateDrafts[item.id]?.scheduledError}
                        </Text>
                      )}
                      {Boolean(dateDrafts[item.id]?.dueError) && (
                        <Text
                          accessibilityRole="alert"
                          style={{ fontSize: 11, fontWeight: '700', color: '#DC2626', marginLeft: 60 }}
                        >
                          마감: {dateDrafts[item.id]?.dueError}
                        </Text>
                      )}
                    </View>
                  )}
                </View>
              );
            };

            return (
              <>
                {uncompletedEntries.map((entry, pos) =>
                  renderChecklistRow(entry.item, entry.index, pos, uncompletedEntries.length)
                )}

                {completedEntries.length > 0 && (
                  <View style={{ marginTop: 10 }} testID="checklist-completed-group">
                    <TouchableOpacity
                      onPress={() => setIsCompletedCollapsed((prev) => !prev)}
                      accessibilityRole="button"
                      accessibilityState={{ expanded: !isCompletedCollapsed }}
                      accessibilityLabel={`완료된 항목 ${completedEntries.length}개 접기 또는 펼치기`}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        paddingHorizontal: 14,
                        paddingVertical: 8,
                        backgroundColor: 'rgba(15, 23, 42, 0.05)',
                        borderTopWidth: 1,
                        borderBottomWidth: 1,
                        borderColor: activeColorConfig.cardBorder,
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        {isCompletedCollapsed ? (
                          <ChevronDown size={15} color="#475569" />
                        ) : (
                          <ChevronUp size={15} color="#475569" />
                        )}
                        <Text style={{ fontSize: 12, fontWeight: '800', color: '#475569' }}>
                          완료된 항목 ({completedEntries.length})
                        </Text>
                      </View>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#64748B' }}>
                        {isCompletedCollapsed ? '펼치기' : '접기'}
                      </Text>
                    </TouchableOpacity>

                    {!isCompletedCollapsed &&
                      completedEntries.map((entry, pos) =>
                        renderChecklistRow(entry.item, entry.index, pos, completedEntries.length)
                      )}
                  </View>
                )}
              </>
            );
          })()}

          {Boolean(newItemText.trim()) && (
            <Text style={styles.emptySubText}>
              입력 중인 할 일도 돌아갈 때 저장됩니다.
            </Text>
          )}
          {items.length === 0 && !newItemText.trim() && (
            <View style={styles.emptyContainer}>
              <ListCheck size={40} color="#94A3B8" />
              <Text style={styles.emptyText}>아직 추가된 할 일이 없습니다.</Text>
              <Text style={styles.emptySubText}>위 입력창에 할 일을 적고 + 버튼을 눌러 추가하세요.</Text>
            </View>
          )}
        </ScrollView>

        {/* 하단 툴바: 빠른 정리 액션 & 폰트 크기 & 폴더/태그 */}
        <View style={styles.bottomToolbar}>
          <TouchableOpacity style={styles.toolbarChip} onPress={handleCycleFontSize}>
            <Type size={13} color="#334155" />
            <Text style={styles.toolbarChipText}>크기: {currentFontConfig.label}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.toolbarChip, isMetaOpen && { backgroundColor: '#DBEAFE', borderColor: '#93C5FD' }]}
            onPress={() => setIsMetaOpen(!isMetaOpen)}
          >
            <Folder size={13} color={isMetaOpen ? '#1D4ED8' : '#334155'} />
            <Text style={[styles.toolbarChipText, isMetaOpen && { color: '#1D4ED8' }]}>폴더·태그</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.toolbarChip} onPress={sortCheckedToBottom}>
            <ArrowUpDown size={14} color="#334155" />
            <Text style={styles.toolbarChipText}>하단 정렬</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.toolbarChip} onPress={sortAlphabetically}>
            <Text style={styles.toolbarChipText}>🔤 가나다순</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.toolbarChip} onPress={checkAll}>
            <CheckSquare size={14} color="#334155" />
            <Text style={styles.toolbarChipText}>모두 체크</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.toolbarChip} onPress={uncheckAll}>
            <Square size={14} color="#334155" />
            <Text style={styles.toolbarChipText}>모두 해제</Text>
          </TouchableOpacity>
          {completedCount > 0 && (
            <TouchableOpacity
              style={[styles.toolbarChip, { backgroundColor: '#FEE2E2', borderColor: '#FECACA' }]}
              onPress={removeCompleted}
            >
              <Trash2 size={14} color="#DC2626" />
              <Text style={[styles.toolbarChipText, { color: '#DC2626' }]}>
                완료({completedCount}) 정리
              </Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity style={styles.toolbarChip} onPress={handleCopyChecklist}>
            <Copy size={13} color="#2563EB" />
            <Text style={[styles.toolbarChipText, { color: '#2563EB' }]}>텍스트 복사</Text>
          </TouchableOpacity>
        </View>

        {/* Floating Toast Notification */}
        {toastMessage && (
          <View style={styles.toastWrap} pointerEvents="none">
            <View style={styles.toastPill}>
              <Text style={styles.toastText}>{toastMessage}</Text>
            </View>
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  keyboardContainer: {
    flex: 1,
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.65)',
  },
  headerIconButton: {
    padding: 6,
    borderRadius: 8,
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
  activeIcon: {
    backgroundColor: '#FEE2E2',
  },
  activeIconBlue: {
    backgroundColor: '#DBEAFE',
  },
  metaConfigBar: {
    backgroundColor: 'rgba(255,255,255,0.92)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0,0,0,0.08)',
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
  },
  metaBoardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  metaLabel: {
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
  metaTagInputRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  metaTagInput: {
    minWidth: 140,
    fontSize: 12.5,
    color: '#1E293B',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  tagPill: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  tagPillText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#334155',
  },
  inListSearchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    gap: 8,
  },
  inListSearchInput: {
    flex: 1,
    fontSize: 14,
    color: '#0F172A',
    padding: 0,
  },
  searchMatchPill: {
    backgroundColor: '#FEF08A',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  searchMatchPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#854D0E',
  },
  searchCloseBtn: {
    padding: 4,
  },
  titleInput: {
    flex: 1,
    fontSize: 18,
    fontWeight: '700',
    color: '#0F172A',
    marginLeft: 8,
    marginRight: 8,
    paddingVertical: 4,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  dropdownMenu: {
    position: 'absolute',
    top: 55,
    right: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    paddingVertical: 6,
    width: 190,
    zIndex: 999,
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.18,
        shadowRadius: 10,
      },
      android: {
        elevation: 10,
      },
      web: {
        boxShadow: '0 8px 24px rgba(0,0,0,0.15)',
      },
    }),
  },
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  dropdownText: {
    fontSize: 14,
    color: '#1E293B',
    fontWeight: '500',
  },
  menuDivider: {
    height: 1,
    backgroundColor: '#F1F5F9',
    marginVertical: 4,
  },
  colorPickerContainer: {
    backgroundColor: '#FFFFFF',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  colorList: {
    paddingHorizontal: 16,
    gap: 12,
  },
  colorDot: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 2,
    justifyContent: 'center',
    alignItems: 'center',
  },
  colorDotSelected: {
    borderColor: '#0F172A',
    transform: [{ scale: 1.15 }],
  },
  progressContainer: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.4)',
  },
  progressInfoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  progressBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  progressText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#0F172A',
  },
  progressPercentText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#059669',
  },
  progressBarBackground: {
    height: 6,
    backgroundColor: 'rgba(0, 0, 0, 0.08)',
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    borderRadius: 3,
  },
  addItemHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 12,
    marginVertical: 10,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: 'rgba(0, 0, 0, 0.1)',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.06,
        shadowRadius: 3,
      },
      android: {
        elevation: 2,
      },
      web: {
        boxShadow: '0 2px 6px rgba(0,0,0,0.06)',
      },
    }),
  },
  addItemPlusBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#059669',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8,
  },
  addItemInput: {
    flex: 1,
    fontSize: 15,
    color: '#0F172A',
    paddingVertical: 4,
  },
  addItemConfirmBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: '#ECFDF5',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  addItemConfirmText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#059669',
  },
  itemsScrollView: {
    flex: 1,
  },
  itemsContentContainer: {
    paddingHorizontal: 12,
    paddingBottom: 24,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.8)',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 8,
    borderBottomWidth: 1,
  },
  itemRowCompleted: {
    backgroundColor: 'rgba(255, 255, 255, 0.45)',
    opacity: 0.8,
  },
  itemRowMatched: {
    backgroundColor: '#FEF9C3',
    borderColor: '#EAB308',
    borderWidth: 1.5,
  },
  checkboxTouch: {
    marginRight: 10,
  },
  uncheckSquare: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: '#94A3B8',
    backgroundColor: '#FFFFFF',
  },
  checkedBox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    backgroundColor: '#059669',
    justifyContent: 'center',
    alignItems: 'center',
  },
  itemTextInput: {
    flex: 1,
    fontSize: 15,
    color: '#1E293B',
    paddingVertical: 0,
    lineHeight: 20,
  },
  itemTextCompleted: {
    textDecorationLine: 'line-through',
    color: '#94A3B8',
  },
  itemTextMatched: {
    fontWeight: '700',
    color: '#713F12',
  },
  itemActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  reorderBtn: {
    padding: 4,
  },
  deleteItemBtn: {
    padding: 4,
    marginLeft: 4,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },
  emptyText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#64748B',
    marginTop: 12,
  },
  emptySubText: {
    fontSize: 13,
    color: '#94A3B8',
    marginTop: 4,
  },
  bottomToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(0, 0, 0, 0.08)',
    backgroundColor: 'rgba(255, 255, 255, 0.9)',
    flexWrap: 'wrap',
  },
  toolbarChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  toolbarChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#334155',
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
});
