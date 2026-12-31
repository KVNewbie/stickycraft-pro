import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Platform,
  useWindowDimensions,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { Sparkles, Moon, Calendar as CalendarIcon, Clock, CheckSquare } from 'lucide-react-native';
import { doesReminderOccurOnDate, useNoteStore } from '../store/useNoteStore';
import { NOTE_COLORS } from '../constants/colors';
import { ChecklistItem, Note, ReminderInfo } from '../types/note';
import { getLunarDate } from '../utils/lunarCalendar';
import { localDateString } from '../utils/localDate';
import { getEffectiveLockState } from '../utils/pdfSourceLink';
import { isOnboardingSampleNote } from '../utils/unifiedSearch';
import {
  AnniversaryRepeat,
  CalendarStickerPickerModal,
  STORAGE_KEY_ANNIVERSARY_REPEATS,
  computeNextAnniversaryOccurrence,
  doesAnniversaryOccurOnDate,
} from './CalendarStickerPickerModal';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

type CalendarAgendaTab = 'calendar' | 'overdue' | 'today' | 'unscheduled';

function getNextReminderOccurrenceDate(
  reminder: ReminderInfo | undefined,
  referenceDateStr: string
): string | null {
  if (!reminder?.date || !reminder.repeat || reminder.repeat === 'none') return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(reminder.date)) return null;
  const anchor = reminder.date;
  const startFrom = referenceDateStr >= anchor ? referenceDateStr : anchor;
  const [sy, sm, sd] = startFrom.split('-').map(Number);
  const base = new Date(sy, sm - 1, sd);
  for (let offset = 1; offset <= 366; offset++) {
    const candidate = localDateString(
      new Date(base.getFullYear(), base.getMonth(), base.getDate() + offset)
    );
    if (doesReminderOccurOnDate(reminder, candidate)) {
      return candidate;
    }
  }
  return null;
}

interface DayCell {
  dateStr: string; // YYYY-MM-DD
  dayNumber: number;
  year: number;
  month: number;
  isCurrentMonth: boolean;
  isToday: boolean;
  notes: Note[];
}

export const CalendarView: React.FC = () => {
  const notes = useNoteStore((s) => s.notes);
  const activeBoardId = useNoteStore((s) => s.activeBoardId);
  const uiPrefs = useNoteStore((s) => s.uiPrefs);
  const selectedCalendarDate = useNoteStore((s) => s.selectedCalendarDate);
  const calendarViewMonth = useNoteStore((s) => s.calendarViewMonth);
  const lunarDisplayMode = useNoteStore((s) => s.lunarDisplayMode);
  const calendarDateStickers = useNoteStore((s) => s.calendarDateStickers);
  const {
    setSelectedCalendarDate,
    setCalendarViewMonth,
    setPendingCalendarDate,
    openEditNoteEditor,
    openNewNoteEditor,
    openLockModal,
    toggleChecklistItem,
    setLunarDisplayMode,
    setCalendarDateSticker,
    setNoteReminder,
    updateChecklistItemSchedule,
  } = useNoteStore.getState();

  const { width } = useWindowDimensions();
  const isWideDesktop = width >= 900;
  const [activeTab, setActiveTab] = useState<CalendarAgendaTab>('calendar');
  const [isStickerPickerOpen, setIsStickerPickerOpen] = useState(false);
  const [anniversaryRepeats, setAnniversaryRepeats] = useState<Record<string, AnniversaryRepeat>>({});
  const [calendarStatusMsg, setCalendarStatusMsg] = useState<string | null>(null);
  const dayCellRefs = useRef<Record<string, any>>({});
  const pendingFocusDateRef = useRef<string | null>(null);
  const lunarModeSnapshotRef = useRef(lunarDisplayMode);
  lunarModeSnapshotRef.current = lunarDisplayMode;

  useEffect(() => {
    let mounted = true;
    AsyncStorage.getItem(STORAGE_KEY_ANNIVERSARY_REPEATS)
      .then((raw) => {
        if (!mounted || !raw) return;
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          setAnniversaryRepeats(parsed);
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  const persistAnniversaryRepeat = useCallback((dateKey: string, repeat: AnniversaryRepeat) => {
    setAnniversaryRepeats((prev) => {
      const next = { ...prev };
      if (repeat === 'none') {
        delete next[dateKey];
      } else {
        next[dateKey] = repeat;
      }
      AsyncStorage.setItem(STORAGE_KEY_ANNIVERSARY_REPEATS, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  const showCalendarStatus = useCallback((msg: string) => {
    setCalendarStatusMsg(msg);
    setTimeout(() => setCalendarStatusMsg(null), 2600);
  }, []);

  // Active month/year state (마지막 본 월/날짜 복원 유지)
  const [currentDate, setCurrentDate] = useState(() => {
    const sourceYm = calendarViewMonth || (selectedCalendarDate ? selectedCalendarDate.slice(0, 7) : '');
    if (sourceYm) {
      const [y, m] = sourceYm.split('-').map(Number);
      if (!Number.isNaN(y) && !Number.isNaN(m)) {
        return new Date(y, m - 1, 1);
      }
    }
    return new Date();
  });

  useEffect(() => {
    const sourceYm = calendarViewMonth || (selectedCalendarDate ? selectedCalendarDate.slice(0, 7) : '');
    if (!sourceYm) return;
    const [ty, tm] = sourceYm.split('-').map(Number);
    if (Number.isNaN(ty) || Number.isNaN(tm)) return;
    setCurrentDate((prev) =>
      prev.getFullYear() === ty && prev.getMonth() === tm - 1
        ? prev
        : new Date(ty, tm - 1, 1)
    );
  }, [calendarViewMonth, selectedCalendarDate]);

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth(); // 0-indexed

  const activeNotes = useMemo(
    () => {
      const hideSamples = Boolean(uiPrefs?.hideOnboardingSamples);
      return notes.filter((note) =>
        !note.isDeleted && !note.isArchived &&
        (!hideSamples || !isOnboardingSampleNote(note)) &&
        (activeBoardId === 'all' || note.boardId === activeBoardId)
      );
    },
    [notes, activeBoardId, uiPrefs?.hideOnboardingSamples]
  );

  // Keep an undated note on the day it was created, even after editing it.
  const getNotesForDate = useMemo(() => {
    const exactMap: Record<string, Note[]> = {};
    const repeatNotes: Note[] = [];

    const addToDateMap = (targetDate: string, targetNote: Note) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) return;
      if (!exactMap[targetDate]) {
        exactMap[targetDate] = [];
      }
      if (!exactMap[targetDate].some((existing) => existing.id === targetNote.id)) {
        exactMap[targetDate].push(targetNote);
      }
    };

    activeNotes.forEach((note) => {
      let primaryDate = '';
      if (note.reminder && note.reminder.date) {
        primaryDate = note.reminder.date;
        if (note.reminder.repeat && note.reminder.repeat !== 'none') {
          repeatNotes.push(note);
        }
      } else {
        const d = new Date(note.createdAt);
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        primaryDate = `${y}-${m}-${day}`;
      }

      addToDateMap(primaryDate, note);

      if (Array.isArray(note.checklist)) {
        for (const item of note.checklist) {
          if (!item) continue;
          if (item.scheduledDate) addToDateMap(item.scheduledDate, note);
          if (item.dueDate) addToDateMap(item.dueDate, note);
        }
      }
    });

    return (targetDateStr: string): Note[] => {
      const baseList = exactMap[targetDateStr] ? [...exactMap[targetDateStr]] : [];
      if (repeatNotes.length === 0) return baseList;

      const baseIds = new Set(baseList.map((n) => n.id));
      for (const rNote of repeatNotes) {
        if (baseIds.has(rNote.id) || !rNote.reminder?.date) continue;
        if (doesReminderOccurOnDate(rNote.reminder, targetDateStr)) {
          baseList.push(rNote);
        }
      }
      return baseList;
    };
  }, [activeNotes]);

  // Generate 42 calendar cells
  const calendarCells = useMemo<DayCell[]>(() => {
    const today = new Date();
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(
      today.getDate()
    ).padStart(2, '0')}`;

    const firstDayOfMonth = new Date(year, month, 1).getDay(); // 0(Sun) ~ 6(Sat)
    const daysInCurrentMonth = new Date(year, month + 1, 0).getDate();
    const daysInPrevMonth = new Date(year, month, 0).getDate();

    const cells: DayCell[] = [];

    // Prev month padding
    for (let i = firstDayOfMonth - 1; i >= 0; i--) {
      const dNum = daysInPrevMonth - i;
      const prevDate = new Date(year, month - 1, dNum);
      const prevY = prevDate.getFullYear();
      const prevM = prevDate.getMonth() + 1;
      const dateStr = `${prevY}-${String(prevM).padStart(2, '0')}-${String(dNum).padStart(2, '0')}`;
      cells.push({
        dateStr,
        dayNumber: dNum,
        year: prevY,
        month: prevM,
        isCurrentMonth: false,
        isToday: dateStr === todayStr,
        notes: getNotesForDate(dateStr),
      });
    }

    // Current month days
    for (let d = 1; d <= daysInCurrentMonth; d++) {
      const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({
        dateStr,
        dayNumber: d,
        year,
        month: month + 1,
        isCurrentMonth: true,
        isToday: dateStr === todayStr,
        notes: getNotesForDate(dateStr),
      });
    }

    // Next month padding to fill 42 cells (6 rows)
    const remaining = 42 - cells.length;
    for (let d = 1; d <= remaining; d++) {
      const nextDate = new Date(year, month + 1, d);
      const nextY = nextDate.getFullYear();
      const nextM = nextDate.getMonth() + 1;
      const dateStr = `${nextY}-${String(nextM).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({
        dateStr,
        dayNumber: d,
        year: nextY,
        month: nextM,
        isCurrentMonth: false,
        isToday: dateStr === todayStr,
        notes: getNotesForDate(dateStr),
      });
    }

    return cells;
  }, [year, month, getNotesForDate]);

  // Notes on currently selected date
  const selectedDateNotes = useMemo(() => {
    return getNotesForDate(selectedCalendarDate);
  }, [getNotesForDate, selectedCalendarDate]);

  // Selected date lunar info
  const selectedDateLunar = useMemo(() => {
    if (!selectedCalendarDate) return getLunarDate(year, month + 1, 1);
    const [y, m, d] = selectedCalendarDate.split('-').map(Number);
    return getLunarDate(y, m, d);
  }, [selectedCalendarDate, year, month]);

  const offsetDateStr = useCallback((baseDateStr: string, deltaDays: number): string => {
    const parts = (baseDateStr || '').split('-').map(Number);
    const base =
      parts.length === 3 && !parts.some(Number.isNaN)
        ? new Date(parts[0], parts[1] - 1, parts[2])
        : new Date();
    const moved = new Date(base.getFullYear(), base.getMonth(), base.getDate() + deltaDays);
    return `${moved.getFullYear()}-${String(moved.getMonth() + 1).padStart(2, '0')}-${String(
      moved.getDate()
    ).padStart(2, '0')}`;
  }, []);

  const todayStr = localDateString();
  const tomorrowStr = offsetDateStr(todayStr, 1);
  const nextWeekStr = offsetDateStr(todayStr, 7);

  const resolveStickerForDate = useCallback(
    (dateStr: string): {
      sticker: { emoji: string; label?: string };
      repeat: AnniversaryRepeat;
      anchorDateStr: string;
      isRecurringInstance: boolean;
      nextOccurrenceDate: string | null;
    } | null => {
      const exact = calendarDateStickers[dateStr];
      if (exact) {
        const repeat = anniversaryRepeats[dateStr] || 'none';
        return {
          sticker: exact,
          repeat,
          anchorDateStr: dateStr,
          isRecurringInstance: false,
          nextOccurrenceDate: computeNextAnniversaryOccurrence(dateStr, repeat, dateStr),
        };
      }
      for (const [anchorDate, st] of Object.entries(calendarDateStickers)) {
        const rep = anniversaryRepeats[anchorDate];
        if (!rep || rep === 'none') continue;
        if (doesAnniversaryOccurOnDate(anchorDate, rep, dateStr)) {
          return {
            sticker: st,
            repeat: rep,
            anchorDateStr: anchorDate,
            isRecurringInstance: true,
            nextOccurrenceDate: computeNextAnniversaryOccurrence(anchorDate, rep, dateStr),
          };
        }
      }
      return null;
    },
    [calendarDateStickers, anniversaryRepeats]
  );

  const exactSelectedSticker = calendarDateStickers[selectedCalendarDate];
  const selectedStickerInfo = resolveStickerForDate(selectedCalendarDate);
  const selectedStickerRepeat: AnniversaryRepeat =
    anniversaryRepeats[selectedCalendarDate] || 'none';

  interface AgendaScheduleEntry {
    key: string;
    kind: 'note_reminder' | 'checklist_item';
    note: Note;
    checklistItem?: ChecklistItem;
    dateStr: string;
    dateRoleLabel: string;
    timeStr?: string;
    repeat?: string;
    nextOccurrenceDate?: string | null;
  }

  const { overdueEntries, todayEntries, unscheduledNotes } = useMemo(() => {
    const overdue: AgendaScheduleEntry[] = [];
    const today: AgendaScheduleEntry[] = [];
    const unscheduled: Note[] = [];

    for (const note of activeNotes) {
      const hasNoteDate = Boolean(note.reminder?.date);
      const hasChecklistDate =
        Array.isArray(note.checklist) &&
        note.checklist.some((c) => Boolean(c?.scheduledDate || c?.dueDate));

      if (note.reminder?.date && !note.reminder.isCompleted) {
        const nextOccur = getNextReminderOccurrenceDate(note.reminder, todayStr);
        if (note.reminder.date < todayStr) {
          overdue.push({
            key: `rem_over_${note.id}`,
            kind: 'note_reminder',
            note,
            dateStr: note.reminder.date,
            dateRoleLabel: note.reminder.time ? '달력 일정 · 리마인더' : '달력 일정 날짜',
            timeStr: note.reminder.time,
            repeat: note.reminder.repeat,
            nextOccurrenceDate: nextOccur,
          });
        } else if (
          note.reminder.date === todayStr ||
          doesReminderOccurOnDate(note.reminder, todayStr)
        ) {
          today.push({
            key: `rem_today_${note.id}`,
            kind: 'note_reminder',
            note,
            dateStr: todayStr,
            dateRoleLabel: note.reminder.time ? '오늘 리마인더' : '오늘 달력 일정',
            timeStr: note.reminder.time,
            repeat: note.reminder.repeat,
            nextOccurrenceDate: nextOccur,
          });
        }
      }

      if (Array.isArray(note.checklist)) {
        for (const item of note.checklist) {
          if (!item || item.completed) continue;
          const effDate = item.dueDate || item.scheduledDate;
          if (!effDate) continue;
          const roleLabel = item.dueDate
            ? item.scheduledDate && item.scheduledDate !== item.dueDate
              ? `할 일 예정(${item.scheduledDate}) · 마감`
              : '할 일 마감일'
            : '할 일 예정일';

          if (effDate < todayStr || (item.scheduledDate && item.scheduledDate < todayStr)) {
            overdue.push({
              key: `chk_over_${note.id}_${item.id}`,
              kind: 'checklist_item',
              note,
              checklistItem: item,
              dateStr: effDate < todayStr ? effDate : item.scheduledDate!,
              dateRoleLabel: roleLabel,
              timeStr: item.scheduledTime,
            });
          }
          if (item.scheduledDate === todayStr || item.dueDate === todayStr) {
            today.push({
              key: `chk_today_${note.id}_${item.id}`,
              kind: 'checklist_item',
              note,
              checklistItem: item,
              dateStr: todayStr,
              dateRoleLabel: item.dueDate === todayStr ? '오늘 마감' : roleLabel,
              timeStr: item.scheduledTime,
            });
          }
        }
      }

      if (!hasNoteDate && !hasChecklistDate) {
        unscheduled.push(note);
      }
    }

    overdue.sort((a, b) => a.dateStr.localeCompare(b.dateStr));
    return { overdueEntries: overdue, todayEntries: today, unscheduledNotes: unscheduled };
  }, [activeNotes, todayStr]);

  const handleQuickMoveNoteDate = useCallback(
    (note: Note, targetDateStr: string | null) => {
      const lockState = getEffectiveLockState(notes, note);
      const isProtected = lockState.isProtected;
      const runMove = () => {
        if (targetDateStr === null) {
          setNoteReminder(note.id, undefined);
          showCalendarStatus(
            `'${note.title || '메모'}' 일정을 해제해 '예정 없음'으로 옮겼습니다.`
          );
          return;
        }
        setNoteReminder(note.id, {
          ...(note.reminder || { isCompleted: false, repeat: 'none' }),
          date: targetDateStr,
          isCompleted: false,
        });
        showCalendarStatus(`'${note.title || '메모'}' 일정을 ${targetDateStr}로 이동했습니다.`);
      };
      if (isProtected) {
        if (lockState.lockTarget) {
          openLockModal(lockState.lockTarget, runMove);
        }
        return;
      }
      runMove();
    },
    [notes, setNoteReminder, openLockModal, showCalendarStatus]
  );

  const handleQuickMoveChecklistDate = useCallback(
    (
      note: Note,
      item: ChecklistItem,
      targetDateStr: string | null,
      preferredField?: 'scheduled' | 'due'
    ) => {
      const lockState = getEffectiveLockState(notes, note);
      const isProtected = lockState.isProtected;
      const runMove = () => {
        if (targetDateStr === null) {
          if (preferredField === 'scheduled') {
            updateChecklistItemSchedule(note.id, item.id, { scheduledDate: undefined });
            showCalendarStatus(`할 일 '${item.text}'의 실행 예정일을 해제했습니다.`);
          } else if (preferredField === 'due') {
            updateChecklistItemSchedule(note.id, item.id, { dueDate: undefined });
            showCalendarStatus(`할 일 '${item.text}'의 마감일을 해제했습니다.`);
          } else {
            updateChecklistItemSchedule(note.id, item.id, {
              scheduledDate: undefined,
              dueDate: undefined,
            });
            showCalendarStatus(`할 일 '${item.text}' 날짜를 해제했습니다.`);
          }
          return;
        }
        const patch =
          preferredField === 'due' || (item.dueDate && !item.scheduledDate && preferredField !== 'scheduled')
            ? { dueDate: targetDateStr }
            : { scheduledDate: targetDateStr };
        updateChecklistItemSchedule(note.id, item.id, patch);
        showCalendarStatus(
          `할 일 '${item.text}' ${patch.dueDate ? '마감일' : '실행 예정일'}을 ${targetDateStr}로 이동했습니다.`
        );
      };
      if (isProtected) {
        if (lockState.lockTarget) {
          openLockModal(lockState.lockTarget, runMove);
        }
        return;
      }
      runMove();
    },
    [notes, updateChecklistItemSchedule, openLockModal, showCalendarStatus]
  );

  const handlePrevMonth = () => {
    const preservedLunar = lunarModeSnapshotRef.current;
    const prev = new Date(year, month - 1, 1);
    setCurrentDate(prev);
    const prevYm = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`;
    setCalendarViewMonth(prevYm);
    if (useNoteStore.getState().lunarDisplayMode !== preservedLunar) {
      setLunarDisplayMode(preservedLunar);
    }
  };

  const handleNextMonth = () => {
    const preservedLunar = lunarModeSnapshotRef.current;
    const next = new Date(year, month + 1, 1);
    setCurrentDate(next);
    const nextYm = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`;
    setCalendarViewMonth(nextYm);
    if (useNoteStore.getState().lunarDisplayMode !== preservedLunar) {
      setLunarDisplayMode(preservedLunar);
    }
  };

  const handleGoToday = () => {
    const preservedLunar = lunarModeSnapshotRef.current;
    const today = new Date();
    setCurrentDate(new Date(today.getFullYear(), today.getMonth(), 1));
    const currentTodayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(
      today.getDate()
    ).padStart(2, '0')}`;
    setSelectedCalendarDate(currentTodayStr);
    if (useNoteStore.getState().lunarDisplayMode !== preservedLunar) {
      setLunarDisplayMode(preservedLunar);
    }
  };

  useEffect(() => {
    if (Platform.OS !== 'web' || !pendingFocusDateRef.current) return;
    const target = pendingFocusDateRef.current;
    pendingFocusDateRef.current = null;
    const node = dayCellRefs.current[target];
    if (node && typeof node.focus === 'function') {
      node.focus();
    }
  }, [year, month]);

  const offsetMonthDateStr = useCallback((baseDateStr: string, deltaMonths: number): string => {
    const parts = (baseDateStr || '').split('-').map(Number);
    const y0 = parts[0] || year;
    const m0 = (parts[1] || month + 1) - 1;
    const d0 = parts[2] || 1;
    const targetMonthStart = new Date(y0, m0 + deltaMonths, 1);
    const maxDay = new Date(
      targetMonthStart.getFullYear(),
      targetMonthStart.getMonth() + 1,
      0
    ).getDate();
    const clampedDay = Math.min(d0, maxDay);
    return `${targetMonthStart.getFullYear()}-${String(targetMonthStart.getMonth() + 1).padStart(
      2,
      '0'
    )}-${String(clampedDay).padStart(2, '0')}`;
  }, [year, month]);

  const moveFocusAndSelectDate = useCallback(
    (targetDateStr: string) => {
      const [ty, tm] = targetDateStr.split('-').map(Number);
      setSelectedCalendarDate(targetDateStr);
      if (ty !== year || tm !== month + 1) {
        pendingFocusDateRef.current = targetDateStr;
        setCurrentDate(new Date(ty, tm - 1, 1));
      } else if (Platform.OS === 'web') {
        const node = dayCellRefs.current[targetDateStr];
        if (node && typeof node.focus === 'function') {
          node.focus();
        }
      }
    },
    [setSelectedCalendarDate, year, month]
  );

  const handleCalendarGridKeyDown = useCallback(
    (e: any) => {
      if (Platform.OS !== 'web') return;
      const key = e?.key;
      const arrowKeys = [
        'ArrowLeft',
        'ArrowRight',
        'ArrowUp',
        'ArrowDown',
        'Home',
        'End',
        'PageUp',
        'PageDown',
      ];
      if (!arrowKeys.includes(key)) return;

      const focusedDate =
        (typeof document !== 'undefined' &&
          (document.activeElement as HTMLElement | null)?.getAttribute?.('data-calendar-date')) ||
        selectedCalendarDate;
      if (!focusedDate) return;

      e.preventDefault?.();
      e.stopPropagation?.();

      if (key === 'ArrowLeft') {
        moveFocusAndSelectDate(offsetDateStr(focusedDate, -1));
      } else if (key === 'ArrowRight') {
        moveFocusAndSelectDate(offsetDateStr(focusedDate, 1));
      } else if (key === 'ArrowUp') {
        moveFocusAndSelectDate(offsetDateStr(focusedDate, -7));
      } else if (key === 'ArrowDown') {
        moveFocusAndSelectDate(offsetDateStr(focusedDate, 7));
      } else if (key === 'Home') {
        const [fy, fm] = focusedDate.split('-').map(Number);
        moveFocusAndSelectDate(`${fy}-${String(fm).padStart(2, '0')}-01`);
      } else if (key === 'End') {
        const [fy, fm] = focusedDate.split('-').map(Number);
        const lastDay = new Date(fy, fm, 0).getDate();
        moveFocusAndSelectDate(`${fy}-${String(fm).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`);
      } else if (key === 'PageUp') {
        moveFocusAndSelectDate(offsetMonthDateStr(focusedDate, -1));
      } else if (key === 'PageDown') {
        moveFocusAndSelectDate(offsetMonthDateStr(focusedDate, 1));
      }
    },
    [selectedCalendarDate, moveFocusAndSelectDate, offsetDateStr, offsetMonthDateStr]
  );

  const lunarDisplayLabel =
    lunarDisplayMode === 'all' ? '음력' : lunarDisplayMode === 'key_days' ? '초하루/보름' : '음력 끔';

  const handleCreateNoteForSelectedDate = () => {
    const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(selectedCalendarDate)
      ? selectedCalendarDate
      : localDateString();
    setPendingCalendarDate(targetDate);
    openNewNoteEditor();
  };

  const renderAgendaItemCard = (entry: AgendaScheduleEntry, isOverdue: boolean) => {
    const { note, checklistItem } = entry;
    const color = NOTE_COLORS[note.color] || NOTE_COLORS.yellow;
    const lockState = getEffectiveLockState(notes, note);
    const isProtected = lockState.isProtected;

    const entryDateField: 'scheduled' | 'due' | undefined =
      entry.kind === 'checklist_item'
        ? entry.dateRoleLabel?.includes('마감')
          ? 'due'
          : 'scheduled'
        : undefined;

    const moveTarget = (
      targetDateStr: string | null,
      overrideField?: 'scheduled' | 'due'
    ) => {
      if (entry.kind === 'checklist_item' && checklistItem) {
        handleQuickMoveChecklistDate(
          note,
          checklistItem,
          targetDateStr,
          overrideField ?? entryDateField
        );
      } else {
        handleQuickMoveNoteDate(note, targetDateStr);
      }
    };

    return (
      <View
        key={entry.key}
        style={[
          styles.noteListItem,
          {
            backgroundColor: color.bg,
            borderColor: isOverdue ? '#FCA5A5' : color.cardBorder,
          },
        ]}
      >
        <TouchableOpacity
          onPress={() => openEditNoteEditor(note)}
          accessibilityRole="button"
          accessibilityLabel={
            note.isLocked
              ? '비밀번호로 보호된 메모 열기'
              : `${note.title || '제목 없는 메모'} 열기`
          }
          activeOpacity={0.85}
        >
          <View style={styles.noteItemHeader}>
            <View style={[styles.itemColorBar, { backgroundColor: color.shadow }]} />
            <Text style={[styles.noteItemTitle, { color: color.text }]} numberOfLines={1}>
              {isProtected ? '비밀번호로 보호된 메모' : note.title || '제목 없는 메모'}
            </Text>
            {isProtected && (
              <Ionicons name="lock-closed" size={14} color="#EF4444" style={{ marginLeft: 4 }} />
            )}
            <View style={[styles.roleBadge, isOverdue && styles.roleBadgeOverdue]}>
              <Text style={[styles.roleBadgeText, isOverdue && styles.roleBadgeTextOverdue]}>
                {entry.dateRoleLabel}
              </Text>
            </View>
          </View>

          <View style={styles.metaChipsRow}>
            <View style={styles.dateSourceChip}>
              <CalendarIcon size={11} color="#1D4ED8" />
              <Text style={styles.dateSourceChipText}>
                {isOverdue ? `지남 · ${entry.dateStr}` : entry.dateStr}
              </Text>
            </View>
            {entry.timeStr ? (
              <View style={styles.reminderBadge}>
                <Clock size={11} color="#DC2626" />
                <Text style={styles.reminderBadgeText}>알림 {entry.timeStr}</Text>
              </View>
            ) : (
              <View style={styles.noTimeChip}>
                <Text style={styles.noTimeChipText}>알림 시간 미설정</Text>
              </View>
            )}
            {entry.repeat && entry.repeat !== 'none' && entry.nextOccurrenceDate && (
              <View style={styles.repeatChipBadge}>
                <Text style={styles.repeatChipBadgeText}>
                  반복 · 다음 {entry.nextOccurrenceDate}
                </Text>
              </View>
            )}
          </View>

          {!isProtected && checklistItem && (
            <Text style={[styles.noteItemBody, { color: color.text }]} numberOfLines={2}>
              ☑ 할 일: {checklistItem.text}
            </Text>
          )}
          {isProtected && (
            <Text style={[styles.noteItemBody, { color: color.textMuted, fontStyle: 'italic' }]}>
              🔒 잠긴 메모입니다. 일정 변경 및 열람 전 PIN 확인이 필요합니다.
            </Text>
          )}
        </TouchableOpacity>

        <View style={styles.quickMoveRow}>
          {entry.dateStr !== todayStr && (
            <TouchableOpacity
              style={styles.quickMoveBtn}
              onPress={() => moveTarget(todayStr)}
              accessibilityRole="button"
              accessibilityLabel={`${note.title || '메모'} 오늘로 이동`}
            >
              <Text style={styles.quickMoveBtnText}>오늘로</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={styles.quickMoveBtn}
            onPress={() => moveTarget(tomorrowStr)}
            accessibilityRole="button"
            accessibilityLabel={`${note.title || '메모'} 내일로 이동`}
          >
            <Text style={styles.quickMoveBtnText}>내일로</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.quickMoveBtn}
            onPress={() => moveTarget(nextWeekStr)}
            accessibilityRole="button"
            accessibilityLabel={`${note.title || '메모'} 다음 주로 이동`}
          >
            <Text style={styles.quickMoveBtnText}>다음 주</Text>
          </TouchableOpacity>
          {selectedCalendarDate && selectedCalendarDate !== entry.dateStr && selectedCalendarDate !== todayStr && (
            <TouchableOpacity
              style={styles.quickMoveBtn}
              onPress={() => moveTarget(selectedCalendarDate)}
              accessibilityRole="button"
              accessibilityLabel={`${note.title || '메모'} 선택일 ${selectedCalendarDate}로 이동`}
            >
              <Text style={styles.quickMoveBtnText}>{selectedCalendarDate}로</Text>
            </TouchableOpacity>
          )}
          {entry.kind === 'checklist_item' &&
            checklistItem?.scheduledDate &&
            checklistItem?.dueDate && (
              <>
                <TouchableOpacity
                  style={[styles.quickMoveBtn, styles.quickClearBtn]}
                  onPress={() => moveTarget(null, 'scheduled')}
                  accessibilityRole="button"
                  accessibilityLabel={`${checklistItem.text} 실행 예정일만 해제`}
                >
                  <Text style={styles.quickClearBtnText}>예정 해제</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.quickMoveBtn, styles.quickClearBtn]}
                  onPress={() => moveTarget(null, 'due')}
                  accessibilityRole="button"
                  accessibilityLabel={`${checklistItem.text} 마감일만 해제`}
                >
                  <Text style={styles.quickClearBtnText}>마감 해제</Text>
                </TouchableOpacity>
              </>
            )}
          <TouchableOpacity
            style={[styles.quickMoveBtn, styles.quickClearBtn]}
            onPress={() => moveTarget(null, entry.kind === 'checklist_item' && checklistItem?.scheduledDate && checklistItem?.dueDate ? undefined : entryDateField)}
            accessibilityRole="button"
            accessibilityLabel={`${note.title || '메모'} 일정 해제`}
          >
            <Text style={styles.quickClearBtnText}>
              {entry.kind === 'checklist_item' && checklistItem?.scheduledDate && checklistItem?.dueDate
                ? '전체 해제'
                : '일정 해제'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.mainScroll}
        contentContainerStyle={[
          styles.mainScrollContent,
          isWideDesktop && styles.mainScrollContentWide,
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Top Schedule View Switcher */}
        <View style={styles.agendaTabBar}>
          {(
            [
              { id: 'calendar', label: '달력 보기' },
              { id: 'overdue', label: `기한 지남 (${overdueEntries.length})` },
              { id: 'today', label: `오늘 할 일 (${todayEntries.length})` },
              { id: 'unscheduled', label: `예정 없음 (${unscheduledNotes.length})` },
            ] as const
          ).map((tab) => {
            const isActive = activeTab === tab.id;
            const isOverdueHighlight = tab.id === 'overdue' && overdueEntries.length > 0;
            return (
              <TouchableOpacity
                key={tab.id}
                style={[
                  styles.agendaTabBtn,
                  isActive && styles.agendaTabBtnActive,
                  !isActive && isOverdueHighlight && styles.agendaTabBtnWarn,
                ]}
                onPress={() => setActiveTab(tab.id)}
                accessibilityRole="button"
                accessibilityLabel={tab.label}
                accessibilityState={{ selected: isActive }}
              >
                <Text
                  style={[
                    styles.agendaTabText,
                    isActive && styles.agendaTabTextActive,
                    !isActive && isOverdueHighlight && styles.agendaTabTextWarn,
                  ]}
                >
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {calendarStatusMsg && (
          <View style={styles.statusFeedbackBanner} accessibilityLiveRegion="polite">
            <Text style={styles.statusFeedbackText}>{calendarStatusMsg}</Text>
          </View>
        )}

        {activeTab === 'overdue' && (
          <View style={styles.detailSection}>
            <View style={styles.detailHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.detailDateTitle}>기한 지남 ({overdueEntries.length})</Text>
                <Text style={styles.detailSubtext}>
                  오늘({todayStr}) 이전의 미완료 달력 일정·리마인더와 체크리스트 예정·마감 항목입니다.
                </Text>
              </View>
            </View>
            {overdueEntries.length === 0 ? (
              <View style={styles.emptyDayWrap}>
                <Ionicons name="checkmark-done-circle-outline" size={40} color="#10B981" />
                <Text style={styles.emptyDayTitle}>기한이 지난 일정이 없습니다.</Text>
              </View>
            ) : (
              <View style={styles.dayNotesList}>
                {overdueEntries.map((entry) => renderAgendaItemCard(entry, true))}
              </View>
            )}
          </View>
        )}

        {activeTab === 'today' && (
          <View style={styles.detailSection}>
            <View style={styles.detailHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.detailDateTitle}>오늘 일정 ({todayEntries.length})</Text>
                <Text style={styles.detailSubtext}>
                  오늘({todayStr})에 연결된 달력 일정·리마인더 시간 및 체크리스트 할 일입니다.
                </Text>
              </View>
              <TouchableOpacity
                style={styles.addNoteForDateBtn}
                onPress={() => {
                  setPendingCalendarDate(todayStr);
                  openNewNoteEditor();
                }}
                accessibilityRole="button"
                accessibilityLabel="오늘 날짜로 새 메모"
              >
                <Ionicons name="add" size={16} color="#FFF" />
                <Text style={styles.addNoteForDateText}>오늘 새 메모</Text>
              </TouchableOpacity>
            </View>
            {todayEntries.length === 0 ? (
              <View style={styles.emptyDayWrap}>
                <Ionicons name="sunny-outline" size={40} color="#F59E0B" />
                <Text style={styles.emptyDayTitle}>오늘 예정된 일정이 없습니다.</Text>
              </View>
            ) : (
              <View style={styles.dayNotesList}>
                {todayEntries.map((entry) => renderAgendaItemCard(entry, false))}
              </View>
            )}
          </View>
        )}

        {activeTab === 'unscheduled' && (
          <View style={styles.detailSection}>
            <View style={styles.detailHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.detailDateTitle}>예정 없음 ({unscheduledNotes.length})</Text>
                <Text style={styles.detailSubtext}>
                  달력 일정 날짜나 체크리스트 예정·마감일이 아직 지정되지 않은 메모입니다.
                </Text>
              </View>
            </View>
            {unscheduledNotes.length === 0 ? (
              <View style={styles.emptyDayWrap}>
                <Ionicons name="calendar-clear-outline" size={40} color="#CBD5E1" />
                <Text style={styles.emptyDayTitle}>일정이 없는 메모가 없습니다.</Text>
              </View>
            ) : (
              <View style={styles.dayNotesList}>
                {unscheduledNotes.map((note) => {
                  const color = NOTE_COLORS[note.color] || NOTE_COLORS.yellow;
                  const lockState = getEffectiveLockState(notes, note);
                  const isProtected = lockState.isProtected;
                  return (
                    <View
                      key={note.id}
                      style={[
                        styles.noteListItem,
                        { backgroundColor: color.bg, borderColor: color.cardBorder },
                      ]}
                    >
                      <TouchableOpacity
                        onPress={() => openEditNoteEditor(note)}
                        accessibilityRole="button"
                        accessibilityLabel={
                          note.isLocked
                            ? '비밀번호로 보호된 메모 열기'
                            : `${note.title || '제목 없는 메모'} 열기`
                        }
                      >
                        <View style={styles.noteItemHeader}>
                          <View style={[styles.itemColorBar, { backgroundColor: color.shadow }]} />
                          <Text style={[styles.noteItemTitle, { color: color.text }]} numberOfLines={1}>
                            {isProtected ? '비밀번호로 보호된 메모' : note.title || '제목 없는 메모'}
                          </Text>
                          <View style={styles.noTimeChip}>
                            <Text style={styles.noTimeChipText}>일정 미지정</Text>
                          </View>
                        </View>
                        {!isProtected && Boolean(note.content) && (
                          <Text style={[styles.noteItemBody, { color: color.text }]} numberOfLines={2}>
                            {note.content}
                          </Text>
                        )}
                      </TouchableOpacity>
                      <View style={styles.quickMoveRow}>
                        <TouchableOpacity
                          style={styles.quickMoveBtn}
                          onPress={() => handleQuickMoveNoteDate(note, todayStr)}
                          accessibilityRole="button"
                          accessibilityLabel={`${note.title || '메모'} 오늘로 일정 지정`}
                        >
                          <Text style={styles.quickMoveBtnText}>오늘로 배정</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.quickMoveBtn}
                          onPress={() => handleQuickMoveNoteDate(note, tomorrowStr)}
                          accessibilityRole="button"
                          accessibilityLabel={`${note.title || '메모'} 내일로 일정 지정`}
                        >
                          <Text style={styles.quickMoveBtnText}>내일로 배정</Text>
                        </TouchableOpacity>
                        {selectedCalendarDate && selectedCalendarDate !== todayStr && (
                          <TouchableOpacity
                            style={styles.quickMoveBtn}
                            onPress={() => handleQuickMoveNoteDate(note, selectedCalendarDate)}
                            accessibilityRole="button"
                            accessibilityLabel={`${note.title || '메모'} ${selectedCalendarDate}로 배정`}
                          >
                            <Text style={styles.quickMoveBtnText}>{selectedCalendarDate}로 배정</Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        )}

        {activeTab === 'calendar' && (
        <View style={isWideDesktop ? styles.desktopSplitRow : undefined}>
        {/* Calendar Card */}
        <View style={[styles.calendarCard, isWideDesktop && styles.calendarCardWide]}>
          {/* Header Month Navigation */}
          <View style={styles.header}>
            <View style={styles.monthDisplay}>
              <Ionicons name="calendar-outline" size={22} color="#2563EB" />
              <Text style={styles.monthText}>
                {year}년 {month + 1}월
              </Text>
            </View>

            <View style={styles.navButtons}>
              {/* Lunar Display Mode Toggle (음력 설정) */}
              <TouchableOpacity
                style={[
                  styles.lunarToggleBtn,
                  lunarDisplayMode !== 'none' && styles.lunarToggleBtnActive,
                ]}
                onPress={() => {
                  const nextMode =
                    lunarDisplayMode === 'all'
                      ? 'key_days'
                      : lunarDisplayMode === 'key_days'
                      ? 'none'
                      : 'all';
                  setLunarDisplayMode(nextMode);
                }}
                accessibilityRole="button"
                accessibilityLabel={`음력 표시 전환 (현재: ${lunarDisplayLabel})`}
                activeOpacity={0.7}
              >
                <Moon size={12} color={lunarDisplayMode !== 'none' ? '#2563EB' : '#64748B'} />
                <Text
                  style={[
                    styles.lunarToggleText,
                    lunarDisplayMode !== 'none' && styles.lunarToggleTextActive,
                  ]}
                >
                  {lunarDisplayLabel}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={handleGoToday}
                style={styles.todayBtn}
                accessibilityRole="button"
                accessibilityLabel="오늘"
              >
                <Text style={styles.todayBtnText}>오늘</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handlePrevMonth}
                style={styles.arrowBtn}
                accessibilityRole="button"
                accessibilityLabel="이전 달"
              >
                <Ionicons name="chevron-back" size={20} color="#475569" />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleNextMonth}
                style={styles.arrowBtn}
                accessibilityRole="button"
                accessibilityLabel="다음 달"
              >
                <Ionicons name="chevron-forward" size={20} color="#475569" />
              </TouchableOpacity>
            </View>
          </View>

          {/* Weekday Labels */}
          <View style={styles.weekRow}>
            {WEEKDAYS.map((w, idx) => (
              <View key={w} style={styles.weekCell}>
                <Text
                  style={[
                    styles.weekText,
                    idx === 0 && styles.sundayText,
                    idx === 6 && styles.saturdayText,
                  ]}
                >
                  {w}
                </Text>
              </View>
            ))}
          </View>

          {/* Grid Cells (6 rows x 7 cols) */}
          <View
            style={styles.grid}
            {...(Platform.OS === 'web' ? ({ onKeyDown: handleCalendarGridKeyDown } as any) : {})}
          >
            {(() => {
              const rovingTabDate = calendarCells.some((c) => c.dateStr === selectedCalendarDate)
                ? selectedCalendarDate
                : calendarCells.find((c) => c.isToday)?.dateStr ||
                  calendarCells.find((c) => c.isCurrentMonth)?.dateStr ||
                  calendarCells[0]?.dateStr;
              return calendarCells.map((cell) => {
              const isSelected = cell.dateStr === selectedCalendarDate;
              const isTabStop = cell.dateStr === rovingTabDate;
              const lunar = getLunarDate(cell.year, cell.month, cell.dayNumber);
              const exactSticker = calendarDateStickers[cell.dateStr];
              const resolvedSticker = resolveStickerForDate(cell.dateStr);
              const showLunar =
                lunarDisplayMode === 'all' ||
                (lunarDisplayMode === 'key_days' && lunar.isKeyDay);
              const cellAccessibilityLabel = [
                `${cell.year}년 ${cell.month}월 ${cell.dayNumber}일`,
                ...(cell.isToday ? ['오늘'] : []),
                ...(exactSticker ? [`기념일 ${exactSticker.label || exactSticker.emoji}`] : []),
                `메모 ${cell.notes.length}개`,
                ...(isSelected ? ['선택됨'] : []),
              ].join(', ');

              return (
                <TouchableOpacity
                  key={cell.dateStr}
                  ref={(el: any) => {
                    if (el) dayCellRefs.current[cell.dateStr] = el;
                    else delete dayCellRefs.current[cell.dateStr];
                  }}
                  style={[
                    styles.dayCell,
                    isWideDesktop && styles.dayCellWide,
                    !cell.isCurrentMonth && styles.dayCellOutside,
                    isSelected && styles.dayCellSelected,
                    cell.isToday && styles.dayCellToday,
                  ]}
                  onPress={() => setSelectedCalendarDate(cell.dateStr)}
                  accessibilityRole="button"
                  accessibilityLabel={cellAccessibilityLabel}
                  accessibilityState={{ selected: isSelected }}
                  aria-pressed={isSelected}
                  {...(Platform.OS === 'web'
                    ? ({
                        tabIndex: isTabStop ? 0 : -1,
                        'aria-current': cell.isToday ? 'date' : undefined,
                        dataSet: { calendarDate: cell.dateStr },
                      } as any)
                    : {})}
                  activeOpacity={0.7}
                >
                  {/* Day Number & Distinct Sticker Badge */}
                  <View style={styles.cellTopRow}>
                    <Text
                      style={[
                        styles.dayNumber,
                        !cell.isCurrentMonth && styles.dayNumberOutside,
                        cell.isToday && styles.dayNumberToday,
                        isSelected && styles.dayNumberSelected,
                      ]}
                    >
                      {cell.dayNumber}
                    </Text>

                    {resolvedSticker && (
                      <View
                        style={[
                          styles.cellStickerBadge,
                          resolvedSticker.isRecurringInstance && styles.cellStickerBadgeRecurring,
                        ]}
                      >
                        <Text style={styles.cellStickerEmoji}>{resolvedSticker.sticker.emoji}</Text>
                      </View>
                    )}
                  </View>

                  {/* Lunar Date Display */}
                  {showLunar && (
                    <Text
                      style={[
                        styles.cellLunarText,
                        lunar.holidayName ? styles.cellLunarHoliday : null,
                        !cell.isCurrentMonth && styles.cellLunarOutside,
                        isSelected && styles.cellLunarSelected,
                      ]}
                      numberOfLines={1}
                    >
                      {lunar.shortText}
                    </Text>
                  )}

                  {/* Distinct Schedule Markers (Reminder vs Checklist vs Created Memo) */}
                  <View style={styles.noteIndicators}>
                    {cell.notes.slice(0, 3).map((note) => {
                      const color = NOTE_COLORS[note.color] || NOTE_COLORS.yellow;
                      const isRemOnDay =
                        note.reminder?.date === cell.dateStr ||
                        doesReminderOccurOnDate(note.reminder, cell.dateStr);
                      const isChecklistOnDay =
                        !isRemOnDay &&
                        Array.isArray(note.checklist) &&
                        note.checklist.some(
                          (c) => c.scheduledDate === cell.dateStr || c.dueDate === cell.dateStr
                        );
                      return (
                        <View key={note.id} style={styles.scheduleMarkerRow}>
                          <View
                            style={[
                              isRemOnDay
                                ? styles.markerDotReminder
                                : isChecklistOnDay
                                ? styles.markerDotChecklist
                                : styles.markerDotCreated,
                            ]}
                          />
                          <View
                            style={[
                              styles.colorStrip,
                              {
                                backgroundColor: color.shadow,
                                opacity: isRemOnDay || isChecklistOnDay ? 1 : 0.55,
                              },
                            ]}
                          />
                        </View>
                      );
                    })}
                    {cell.notes.length > 3 && (
                      <Text style={styles.moreNotesCount}>+{cell.notes.length - 3}</Text>
                    )}
                  </View>
                </TouchableOpacity>
              );
              });
            })()}
          </View>

          {/* Visual Legend: Stickers vs Schedule Markers */}
          <View style={styles.legendRow}>
            <View style={styles.legendItem}>
              <View style={styles.legendStickerPill}>
                <Text style={styles.legendStickerEmoji}>🎂</Text>
              </View>
              <Text style={styles.legendText}>기념일 스티커</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={styles.markerDotReminder} />
              <Text style={styles.legendText}>일정·알림</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={styles.markerDotChecklist} />
              <Text style={styles.legendText}>할 일 예정/마감</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={styles.markerDotCreated} />
              <Text style={styles.legendText}>작성일 메모</Text>
            </View>
          </View>
        </View>

        {/* Selected Date Note List Section (ColorNote Signature) */}
        <View style={[styles.detailSection, isWideDesktop && styles.detailSectionWide]}>
          <View style={styles.detailHeader}>
            <View style={{ flex: 1, minWidth: 160 }}>
              <Text style={styles.detailDateTitle}>
                {selectedCalendarDate} 메모 ({selectedDateNotes.length})
              </Text>
              <Text style={styles.detailSubtext}>
                새 메모 작성 시 {selectedCalendarDate} 날짜가 연결됩니다 (할 일 예정일·알림 시간은 별도 구분).
              </Text>
            </View>

            <TouchableOpacity
              style={styles.addNoteForDateBtn}
              onPress={handleCreateNoteForSelectedDate}
              accessibilityRole="button"
              accessibilityLabel="이 날짜에 새 메모"
              accessibilityHint={`${selectedCalendarDate} 날짜에 새 메모를 만듭니다`}
              activeOpacity={0.8}
            >
              <Ionicons name="add" size={18} color="#FFF" />
              <Text style={styles.addNoteForDateText}>이 날짜에 새 메모</Text>
            </TouchableOpacity>
          </View>

          {/* Selected Date Lunar Info & Anniversary Sticker Bar */}
          <View style={styles.dateMetaBar}>
            <View style={styles.dateMetaLeft}>
              <View style={styles.selectedLunarBadge}>
                <Moon size={13} color="#2563EB" />
                <Text style={styles.selectedLunarBadgeText}>
                  {selectedDateLunar.displayText}
                </Text>
              </View>

              {selectedStickerInfo && (
                <View style={styles.selectedStickerPill}>
                  <Text style={styles.selectedStickerEmoji}>{selectedStickerInfo.sticker.emoji}</Text>
                  <Text style={styles.selectedStickerLabel}>
                    {selectedStickerInfo.sticker.label || '기념일'}
                    {selectedStickerInfo.repeat !== 'none'
                      ? ` (${selectedStickerInfo.repeat === 'yearly' ? '매년' : '매월'} 반복${
                          selectedStickerInfo.nextOccurrenceDate
                            ? ` · 다음 ${selectedStickerInfo.nextOccurrenceDate}`
                            : ''
                        })`
                      : ''}
                  </Text>
                </View>
              )}
            </View>

            <TouchableOpacity
              style={styles.stickerTriggerBtn}
              onPress={() => setIsStickerPickerOpen(true)}
              accessibilityRole="button"
              accessibilityLabel={exactSelectedSticker ? '기념일/아이콘 수정' : '기념일/아이콘 추가'}
              activeOpacity={0.8}
            >
              <Sparkles size={14} color="#D97706" />
              <Text style={styles.stickerTriggerBtnText}>
                {exactSelectedSticker ? '기념일/아이콘 수정' : '기념일/아이콘 추가'}
              </Text>
            </TouchableOpacity>
          </View>

          {selectedDateNotes.length === 0 ? (
            <View style={styles.emptyDayWrap}>
              <Ionicons name="clipboard-outline" size={40} color="#CBD5E1" />
              <Text style={styles.emptyDayTitle}>이 날짜에 등록된 메모가 없습니다.</Text>
              <Text style={styles.emptyDayDesc}>
                상단의 '이 날짜에 새 메모' 버튼을 눌러 중요한 일정이나 할 일을 기록해보세요.
              </Text>
            </View>
          ) : (
            <View style={styles.dayNotesList}>
              {selectedDateNotes.map((note) => {
                const color = NOTE_COLORS[note.color] || NOTE_COLORS.yellow;
                const lockState = getEffectiveLockState(notes, note);
                const isProtected = lockState.isProtected;
                const hasRemOnDate =
                  note.reminder?.date === selectedCalendarDate ||
                  doesReminderOccurOnDate(note.reminder, selectedCalendarDate);
                const matchingChecklist = (note.checklist || []).filter(
                  (c) => c.scheduledDate === selectedCalendarDate || c.dueDate === selectedCalendarDate
                );
                const isCreatedFallback = !hasRemOnDate && matchingChecklist.length === 0;
                const nextReminderDate = getNextReminderOccurrenceDate(note.reminder, todayStr);

                return (
                  <View
                    key={note.id}
                    style={[
                      styles.noteListItem,
                      { backgroundColor: color.bg, borderColor: color.cardBorder },
                    ]}
                  >
                    <TouchableOpacity
                      onPress={() => openEditNoteEditor(note)}
                      accessibilityRole="button"
                      accessibilityLabel={
                        note.isLocked
                          ? '비밀번호로 보호된 메모 열기'
                          : `${note.title || '제목 없는 메모'} 열기`
                      }
                      activeOpacity={0.85}
                    >
                      <View style={styles.noteItemHeader}>
                        <View style={[styles.itemColorBar, { backgroundColor: color.shadow }]} />
                        <Text
                          style={[styles.noteItemTitle, { color: color.text }]}
                          numberOfLines={1}
                        >
                          {note.isLocked ? '비밀번호로 보호된 메모' : note.title || '제목 없는 메모'}
                        </Text>

                        {note.isPinned && (
                          <Ionicons name="pin" size={14} color={color.shadow} style={{ marginLeft: 6 }} />
                        )}
                        {isProtected && (
                          <Ionicons name="lock-closed" size={14} color="#EF4444" style={{ marginLeft: 4 }} />
                        )}
                        {note.reminder && (
                          <View style={styles.reminderBadge}>
                            <Ionicons name="alarm-outline" size={12} color="#DC2626" />
                            <Text style={styles.reminderBadgeText}>
                              {note.reminder.time ? `알림 ${note.reminder.time}` : '일정만(종일)'}
                            </Text>
                          </View>
                        )}
                      </View>

                      {/* Distinguish calendar date vs checklist scheduledDate vs reminder time */}
                      <View style={styles.metaChipsRow}>
                        {hasRemOnDate && note.reminder?.date && (
                          <View style={styles.dateSourceChip}>
                            <CalendarIcon size={11} color="#1D4ED8" />
                            <Text style={styles.dateSourceChipText}>
                              달력 일정 {note.reminder.date}
                            </Text>
                          </View>
                        )}
                        {matchingChecklist.length > 0 && (
                          <View style={styles.checklistSourceChip}>
                            <CheckSquare size={11} color="#047857" />
                            <Text style={styles.checklistSourceChipText}>
                              할 일 일정 {matchingChecklist.length}건
                            </Text>
                          </View>
                        )}
                        {isCreatedFallback && (
                          <View style={styles.noTimeChip}>
                            <Text style={styles.noTimeChipText}>작성일 기준</Text>
                          </View>
                        )}
                        {note.reminder?.repeat && note.reminder.repeat !== 'none' && nextReminderDate && (
                          <View style={styles.repeatChipBadge}>
                            <Text style={styles.repeatChipBadgeText}>
                              🔁 다음 일정 {nextReminderDate}
                            </Text>
                          </View>
                        )}
                      </View>

                      {isProtected ? (
                        <Text style={[styles.noteItemBody, { color: color.textMuted, fontStyle: 'italic' }]}>
                          {lockState.reason === 'source_pdf'
                            ? '🔒 잠긴 PDF에서 발췌된 메모입니다. 탭하여 원문 PIN을 입력하고 확인하세요.'
                            : '🔒 비밀번호로 보호된 메모입니다. 탭하여 PIN을 입력하고 확인하세요.'}
                        </Text>
                      ) : note.content ? (
                        <Text
                          style={[styles.noteItemBody, { color: color.text }]}
                          numberOfLines={3}
                        >
                          {note.content}
                        </Text>
                      ) : null}
                    </TouchableOpacity>

                    {/* Checklist preview (형제 영역으로 분리하여 체크박스 클릭 시 에디터로 오작동 방지) */}
                    {!isProtected && note.checklist && note.checklist.length > 0 && (
                      <View style={styles.checklistPreview}>
                        {note.checklist.slice(0, 3).map((item) => (
                          <TouchableOpacity
                            key={item.id}
                            style={styles.checkItemRow}
                            onPress={() => {
                              if (isProtected) {
                                if (lockState.lockTarget) {
                                  openLockModal(lockState.lockTarget, () =>
                                    toggleChecklistItem(note.id, item.id)
                                  );
                                }
                                return;
                              }
                              toggleChecklistItem(note.id, item.id);
                            }}
                            accessibilityRole="checkbox"
                            accessibilityState={{ checked: item.completed }}
                            aria-checked={item.completed}
                            accessibilityLabel={`${item.text} 완료 전환`}
                          >
                            <Ionicons
                              name={item.completed ? 'checkbox' : 'square-outline'}
                              size={16}
                              color={item.completed ? '#10B981' : '#64748B'}
                            />
                            <Text
                              style={[
                                styles.checkItemText,
                                { color: color.text },
                                item.completed && styles.checkItemCompleted,
                              ]}
                              numberOfLines={1}
                            >
                              {item.text}
                            </Text>
                            {item.scheduledDate && (
                              <Text style={styles.checkItemDateTag}>예정 {item.scheduledDate}</Text>
                            )}
                            {item.dueDate && (
                              <Text style={styles.checkItemDueTag}>마감 {item.dueDate}</Text>
                            )}
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}

                    {/* Quick date-move actions */}
                    <View style={styles.quickMoveRow}>
                      {selectedCalendarDate !== todayStr && (
                        <TouchableOpacity
                          style={styles.quickMoveBtn}
                          onPress={() => handleQuickMoveNoteDate(note, todayStr)}
                          accessibilityRole="button"
                          accessibilityLabel={`${note.title || '메모'} 오늘로 이동`}
                        >
                          <Text style={styles.quickMoveBtnText}>오늘로</Text>
                        </TouchableOpacity>
                      )}
                      {selectedCalendarDate !== tomorrowStr && (
                        <TouchableOpacity
                          style={styles.quickMoveBtn}
                          onPress={() => handleQuickMoveNoteDate(note, tomorrowStr)}
                          accessibilityRole="button"
                          accessibilityLabel={`${note.title || '메모'} 내일로 이동`}
                        >
                          <Text style={styles.quickMoveBtnText}>내일로</Text>
                        </TouchableOpacity>
                      )}
                      <TouchableOpacity
                        style={styles.quickMoveBtn}
                        onPress={() => handleQuickMoveNoteDate(note, offsetDateStr(selectedCalendarDate, 7))}
                        accessibilityRole="button"
                        accessibilityLabel={`${note.title || '메모'} 7일 뒤로 이동`}
                      >
                        <Text style={styles.quickMoveBtnText}>+7일</Text>
                      </TouchableOpacity>
                      {note.reminder && (
                        <TouchableOpacity
                          style={[styles.quickMoveBtn, styles.quickClearBtn]}
                          onPress={() => handleQuickMoveNoteDate(note, null)}
                          accessibilityRole="button"
                          accessibilityLabel={`${note.title || '메모'} 일정 해제`}
                        >
                          <Text style={styles.quickClearBtnText}>일정 해제</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </View>
        </View>
        )}
      </ScrollView>

      {/* Calendar Date Sticker / Anniversary Picker Modal */}
      <CalendarStickerPickerModal
        visible={isStickerPickerOpen}
        dateStr={selectedCalendarDate}
        currentSticker={exactSelectedSticker}
        currentRepeat={selectedStickerRepeat}
        onSave={(st) => setCalendarDateSticker(selectedCalendarDate, st)}
        onSaveRepeat={(rep) => persistAnniversaryRepeat(selectedCalendarDate, rep)}
        onClose={() => setIsStickerPickerOpen(false)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F1F5F9',
  },
  mainScroll: {
    flex: 1,
  },
  mainScrollContent: {
    padding: 14,
    paddingBottom: 140,
  },
  mainScrollContentWide: {
    padding: 20,
    paddingBottom: 140,
    maxWidth: 1320,
    width: '100%',
    alignSelf: 'center',
  },
  desktopSplitRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 16,
  },
  calendarCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 3,
    marginBottom: 14,
  },
  calendarCardWide: {
    flex: 1.2,
    marginBottom: 0,
    padding: 16,
  },
  header: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 12,
  },
  monthDisplay: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  monthText: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0F172A',
  },
  navButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  lunarToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
  },
  lunarToggleBtnActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#93C5FD',
  },
  lunarToggleText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
  },
  lunarToggleTextActive: {
    color: '#2563EB',
    fontWeight: '700',
  },
  todayBtn: {
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  todayBtnText: {
    color: '#2563EB',
    fontSize: 12,
    fontWeight: '700',
  },
  arrowBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  weekRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    paddingBottom: 8,
    marginBottom: 6,
  },
  weekCell: {
    flex: 1,
    alignItems: 'center',
  },
  weekText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#64748B',
  },
  sundayText: {
    color: '#EF4444',
  },
  saturdayText: {
    color: '#3B82F6',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCell: {
    width: `${100 / 7}%`,
    minHeight: 56,
    paddingVertical: 4,
    paddingHorizontal: 3,
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  dayCellWide: {
    minHeight: 64,
    paddingVertical: 5,
  },
  dayCellOutside: {
    opacity: 0.35,
  },
  dayCellSelected: {
    backgroundColor: '#EFF6FF',
    borderColor: '#3B82F6',
  },
  dayCellToday: {
    backgroundColor: '#F8FAFC',
  },
  dayNumber: {
    fontSize: 12,
    fontWeight: '600',
    color: '#1E293B',
    marginBottom: 1,
  },
  dayNumberOutside: {
    color: '#94A3B8',
  },
  dayNumberToday: {
    color: '#2563EB',
    fontWeight: '800',
  },
  dayNumberSelected: {
    color: '#1D4ED8',
    fontWeight: '800',
  },
  cellTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    width: '100%',
  },
  cellStickerEmoji: {
    fontSize: 10,
    marginLeft: 2,
  },
  cellLunarText: {
    fontSize: 9,
    lineHeight: 12,
    color: '#64748B',
    fontWeight: '500',
    marginTop: 1,
    marginBottom: 4,
  },
  cellLunarHoliday: {
    color: '#DC2626',
    fontWeight: '700',
  },
  cellLunarOutside: {
    color: '#CBD5E1',
  },
  cellLunarSelected: {
    color: '#1D4ED8',
    fontWeight: '700',
  },
  dateMetaBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  dateMetaLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
    flex: 1,
  },
  selectedLunarBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  selectedLunarBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  selectedStickerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  selectedStickerEmoji: {
    fontSize: 13,
  },
  selectedStickerLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#B45309',
  },
  stickerTriggerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    marginLeft: 8,
  },
  stickerTriggerBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
  },
  noteIndicators: {
    width: '100%',
    alignItems: 'center',
    gap: 2,
  },
  colorStrip: {
    width: '85%',
    height: 4,
    borderRadius: 2,
  },
  moreNotesCount: {
    fontSize: 9,
    color: '#64748B',
    fontWeight: '700',
  },
  detailSection: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 3,
  },
  detailSectionWide: {
    flex: 1,
    minHeight: 460,
  },
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
    flexWrap: 'wrap',
    gap: 10,
  },
  detailDateTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
  },
  detailSubtext: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  addNoteForDateBtn: {
    backgroundColor: '#2563EB',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  addNoteForDateText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  emptyDayWrap: {
    alignItems: 'center',
    paddingVertical: 36,
  },
  emptyDayTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#475569',
    marginTop: 10,
  },
  emptyDayDesc: {
    fontSize: 12,
    color: '#94A3B8',
    marginTop: 4,
    textAlign: 'center',
  },
  dayNotesList: {
    gap: 12,
  },
  noteListItem: {
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 4,
    elevation: 2,
  },
  noteItemHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  itemColorBar: {
    width: 4,
    height: 16,
    borderRadius: 2,
    marginRight: 8,
  },
  noteItemTitle: {
    fontSize: 14,
    fontWeight: '700',
    flex: 1,
  },
  reminderBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#FEE2E2',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    marginLeft: 6,
  },
  reminderBadgeText: {
    fontSize: 10,
    color: '#DC2626',
    fontWeight: '700',
  },
  noteItemBody: {
    fontSize: 12,
    lineHeight: 18,
    opacity: 0.85,
    marginBottom: 6,
  },
  checklistPreview: {
    marginTop: 4,
    gap: 4,
    paddingTop: 6,
    borderTopWidth: 0.5,
    borderTopColor: 'rgba(0,0,0,0.08)',
  },
  checkItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  checkItemText: {
    fontSize: 12,
    flex: 1,
  },
  checkItemCompleted: {
    textDecorationLine: 'line-through',
    opacity: 0.5,
  },
  agendaTabBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  agendaTabBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  agendaTabBtnActive: {
    backgroundColor: '#2563EB',
    borderColor: '#1D4ED8',
  },
  agendaTabBtnWarn: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FCA5A5',
  },
  agendaTabText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
  },
  agendaTabTextActive: {
    color: '#FFFFFF',
  },
  agendaTabTextWarn: {
    color: '#DC2626',
  },
  statusFeedbackBanner: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 12,
  },
  statusFeedbackText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#065F46',
  },
  cellStickerBadge: {
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#F59E0B',
    borderRadius: 6,
    paddingHorizontal: 3,
    paddingVertical: 1,
  },
  cellStickerBadgeRecurring: {
    backgroundColor: '#F3E8FF',
    borderColor: '#A855F7',
    borderStyle: 'dashed',
  },
  scheduleMarkerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    width: '92%',
  },
  markerDotReminder: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: '#DC2626',
  },
  markerDotChecklist: {
    width: 5,
    height: 5,
    borderRadius: 1,
    backgroundColor: '#059669',
  },
  markerDotCreated: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#94A3B8',
  },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  legendStickerPill: {
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#F59E0B',
    borderRadius: 5,
    paddingHorizontal: 3,
    paddingVertical: 0.5,
  },
  legendStickerEmoji: {
    fontSize: 10,
  },
  legendText: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#64748B',
  },
  roleBadge: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    marginLeft: 6,
  },
  roleBadgeOverdue: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  roleBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  roleBadgeTextOverdue: {
    color: '#DC2626',
  },
  metaChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  dateSourceChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  dateSourceChipText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  checklistSourceChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ECFDF5',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  checklistSourceChipText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#047857',
  },
  noTimeChip: {
    backgroundColor: '#F1F5F9',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  noTimeChipText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#64748B',
  },
  repeatChipBadge: {
    backgroundColor: '#F3E8FF',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  repeatChipBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#7E22CE',
  },
  checkItemDateTag: {
    fontSize: 10,
    fontWeight: '700',
    color: '#047857',
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  checkItemDueTag: {
    fontSize: 10,
    fontWeight: '700',
    color: '#B45309',
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  quickMoveRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 0.5,
    borderTopColor: 'rgba(15, 23, 42, 0.08)',
  },
  quickMoveBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  quickMoveBtnText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#334155',
  },
  quickClearBtn: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  quickClearBtnText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#DC2626',
  },
});
