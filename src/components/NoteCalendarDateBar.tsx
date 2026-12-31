import React, { useEffect, useState } from 'react';
import { Platform, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Calendar } from 'lucide-react-native';
import { ReminderInfo } from '../types/note';
import { localDateString } from '../utils/localDate';

interface NoteCalendarDateBarProps {
  reminder?: ReminderInfo;
  calendarSelectedDate?: string | null;
  onChangeReminder: (next: ReminderInfo | undefined) => void;
}

export function formatKoreanCalendarChipDate(dateStr?: string | null): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr || '';
  const [y, m, d] = dateStr.split('-').map(Number);
  const currentYear = new Date().getFullYear();
  return y === currentYear ? `${m}월 ${d}일` : `${y}년 ${m}월 ${d}일`;
}

function addDaysToLocalDate(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return localDateString(d);
}

/**
 * 메모/체크리스트 편집 화면 상단에 선택된 일정 날짜(`12월 18일 · 변경 · 제거`)를 명확히 표시하고,
 * 일반 메모 작성 중에도 원하는 일정 날짜를 직접 선택·해제할 수 있는 공용 바입니다.
 */
export const NoteCalendarDateBar: React.FC<NoteCalendarDateBarProps> = ({
  reminder,
  calendarSelectedDate,
  onChangeReminder,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [draftDate, setDraftDate] = useState(
    reminder?.date || calendarSelectedDate || localDateString()
  );
  const [dateError, setDateError] = useState<string | null>(null);

  useEffect(() => {
    if (!isEditing) {
      setDraftDate(reminder?.date || calendarSelectedDate || localDateString());
      setDateError(null);
    }
  }, [reminder?.date, calendarSelectedDate, isEditing]);

  const applyDate = (nextDateStr: string) => {
    const trimmed = nextDateStr.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      setDateError('YYYY-MM-DD 형식으로 입력해 주세요. (예: 2026-12-18)');
      return;
    }
    const [y, m, d] = trimmed.split('-').map(Number);
    const check = new Date(y, m - 1, d);
    if (
      check.getFullYear() !== y ||
      check.getMonth() !== m - 1 ||
      check.getDate() !== d
    ) {
      setDateError('올바른 달력 날짜를 입력해 주세요.');
      return;
    }
    setDateError(null);
    onChangeReminder({
      ...(reminder || { isCompleted: false, repeat: 'none' }),
      date: trimmed,
    });
    setIsEditing(false);
  };

  const todayStr = localDateString();
  const tomorrowStr = addDaysToLocalDate(1);
  const showCalendarPreset =
    Boolean(calendarSelectedDate) &&
    calendarSelectedDate !== todayStr &&
    calendarSelectedDate !== tomorrowStr &&
    /^\d{4}-\d{2}-\d{2}$/.test(calendarSelectedDate!);

  return (
    <View style={styles.wrapper}>
      <View style={styles.row}>
        <View style={styles.leftGroup}>
          <Calendar size={13} color={reminder?.date ? '#1D4ED8' : '#64748B'} />
          {reminder?.date ? (
            <>
              <View style={styles.activeDatePill}>
                <Text style={styles.activeDateText}>
                  {formatKoreanCalendarChipDate(reminder.date)}
                </Text>
                {reminder.time ? (
                  <Text style={styles.activeTimeText}>· {reminder.time}</Text>
                ) : null}
              </View>
              <TouchableOpacity
                style={styles.actionPill}
                onPress={() => {
                  setDraftDate(reminder.date);
                  setDateError(null);
                  setIsEditing((prev) => !prev);
                }}
                accessibilityRole="button"
                accessibilityLabel="일정 날짜 변경"
              >
                <Text style={styles.actionPillText}>변경</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.actionPill, styles.removePill]}
                onPress={() => {
                  setIsEditing(false);
                  setDateError(null);
                  onChangeReminder(undefined);
                }}
                accessibilityRole="button"
                accessibilityLabel="일정 날짜 제거"
              >
                <Text style={styles.removePillText}>제거</Text>
              </TouchableOpacity>
            </>
          ) : (
            <TouchableOpacity
              style={styles.addDateBtn}
              onPress={() => {
                setDraftDate(calendarSelectedDate || todayStr);
                setDateError(null);
                setIsEditing((prev) => !prev);
              }}
              accessibilityRole="button"
              accessibilityLabel="일정 날짜 추가"
            >
              <Text style={styles.addDateBtnText}>
                {isEditing ? '날짜 선택 닫기' : '일정 날짜 추가 (미지정)'}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {isEditing && (
        <View style={styles.pickerPanel}>
          <View style={styles.presetsRow}>
            <TouchableOpacity
              style={styles.presetChip}
              onPress={() => applyDate(todayStr)}
              accessibilityRole="button"
              accessibilityLabel="오늘 날짜로 일정 지정"
            >
              <Text style={styles.presetChipText}>오늘</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.presetChip}
              onPress={() => applyDate(tomorrowStr)}
              accessibilityRole="button"
              accessibilityLabel="내일 날짜로 일정 지정"
            >
              <Text style={styles.presetChipText}>내일</Text>
            </TouchableOpacity>
            {showCalendarPreset && calendarSelectedDate && (
              <TouchableOpacity
                style={[styles.presetChip, { backgroundColor: '#EFF6FF', borderColor: '#93C5FD' }]}
                onPress={() => applyDate(calendarSelectedDate)}
                accessibilityRole="button"
                accessibilityLabel={`달력 선택 날짜 ${formatKoreanCalendarChipDate(calendarSelectedDate)} 지정`}
              >
                <Text style={[styles.presetChipText, { color: '#1D4ED8' }]}>
                  {formatKoreanCalendarChipDate(calendarSelectedDate)}
                </Text>
              </TouchableOpacity>
            )}
          </View>

          <View style={styles.inputRow}>
            <TextInput
              style={[
                styles.dateInput,
                Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : null,
              ]}
              value={draftDate}
              onChangeText={(txt) => {
                setDraftDate(txt);
                setDateError(null);
              }}
              placeholder="YYYY-MM-DD"
              placeholderTextColor="#94A3B8"
              accessibilityLabel="일정 날짜 직접 입력"
              onSubmitEditing={() => applyDate(draftDate)}
            />
            <TouchableOpacity
              style={styles.applyBtn}
              onPress={() => applyDate(draftDate)}
              accessibilityRole="button"
              accessibilityLabel="일정 날짜 적용"
            >
              <Text style={styles.applyBtnText}>적용</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.cancelBtn}
              onPress={() => {
                setIsEditing(false);
                setDateError(null);
              }}
              accessibilityRole="button"
              accessibilityLabel="일정 날짜 선택 취소"
            >
              <Text style={styles.cancelBtnText}>닫기</Text>
            </TouchableOpacity>
          </View>

          {dateError && (
            <Text style={styles.errorText} accessibilityRole="alert">
              ⚠️ {dateError}
            </Text>
          )}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    backgroundColor: 'rgba(255,255,255,0.68)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(15,23,42,0.08)',
    gap: 6,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 6,
  },
  leftGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  activeDatePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#93C5FD',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  activeDateText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#1D4ED8',
  },
  activeTimeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#2563EB',
  },
  actionPill: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 7,
  },
  actionPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#334155',
  },
  removePill: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  removePillText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#DC2626',
  },
  addDateBtn: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  addDateBtnText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#475569',
  },
  pickerPanel: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    padding: 8,
    gap: 6,
  },
  presetsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  presetChip: {
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 7,
  },
  presetChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#334155',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dateInput: {
    flex: 1,
    minWidth: 120,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 7,
    paddingHorizontal: 8,
    paddingVertical: 4,
    fontSize: 12,
    color: '#0F172A',
  },
  applyBtn: {
    backgroundColor: '#2563EB',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 7,
  },
  applyBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  cancelBtn: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 7,
  },
  cancelBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#475569',
  },
  errorText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#DC2626',
  },
});
