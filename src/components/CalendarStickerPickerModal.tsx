import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  TextInput,
  ScrollView,
} from 'react-native';
import { X, Sparkles, Trash2, Check, Repeat } from 'lucide-react-native';
import { useWebEscapeKey } from '../utils/useWebEscapeKey';
import { localDateString } from '../utils/localDate';

export type AnniversaryRepeat = 'none' | 'yearly' | 'monthly';

export const STORAGE_KEY_ANNIVERSARY_REPEATS = '@stickycraft_calendar_anniversary_repeats_v1';

export function computeNextAnniversaryOccurrence(
  anchorDateStr: string,
  repeat: AnniversaryRepeat,
  referenceDateStr: string = localDateString()
): string | null {
  if (repeat === 'none') return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(anchorDateStr)) return null;
  const [ay, am, ad] = anchorDateStr.split('-').map(Number);
  if (!ay || !am || !ad) return null;

  const minTarget = referenceDateStr > anchorDateStr ? referenceDateStr : anchorDateStr;
  const [ry, rm] = minTarget.split('-').map(Number);

  if (repeat === 'yearly') {
    const buildYearCandidate = (yr: number) => {
      const lastDay = new Date(yr, am, 0).getDate();
      const day = Math.min(ad, lastDay);
      return `${yr}-${String(am).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    };
    let candidate = buildYearCandidate(ry);
    if (candidate <= anchorDateStr || candidate < minTarget) {
      candidate = buildYearCandidate(Math.max(ry, ay) + (candidate <= anchorDateStr ? 1 : candidate < minTarget ? 1 : 0));
    }
    if (candidate <= anchorDateStr) {
      candidate = buildYearCandidate(ay + 1);
    }
    return candidate;
  }

  // monthly
  const buildMonthCandidate = (yr: number, mo: number) => {
    const d = new Date(yr, mo - 1, 1);
    const ty = d.getFullYear();
    const tm = d.getMonth() + 1;
    const lastDay = new Date(ty, tm, 0).getDate();
    const day = Math.min(ad, lastDay);
    return `${ty}-${String(tm).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  };
  let offset = 0;
  while (offset < 24) {
    const candidate = buildMonthCandidate(ry, rm + offset);
    if (candidate > anchorDateStr && candidate >= minTarget) {
      return candidate;
    }
    offset++;
  }
  return buildMonthCandidate(ay, am + 1);
}

export function doesAnniversaryOccurOnDate(
  anchorDateStr: string,
  repeat: AnniversaryRepeat | undefined,
  targetDateStr: string
): boolean {
  if (!repeat || repeat === 'none') return anchorDateStr === targetDateStr;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(anchorDateStr) || !/^\d{4}-\d{2}-\d{2}$/.test(targetDateStr)) {
    return false;
  }
  if (targetDateStr < anchorDateStr) return false;
  if (targetDateStr === anchorDateStr) return true;

  const [, am, ad] = anchorDateStr.split('-').map(Number);
  const [ty, tm, td] = targetDateStr.split('-').map(Number);
  const lastDayInTargetMonth = new Date(ty, tm, 0).getDate();

  if (repeat === 'yearly') {
    return tm === am && td === Math.min(ad, lastDayInTargetMonth);
  }
  return td === Math.min(ad, lastDayInTargetMonth);
}

interface CalendarStickerPickerModalProps {
  visible: boolean;
  dateStr: string; // YYYY-MM-DD
  currentSticker?: { emoji: string; label?: string };
  currentRepeat?: AnniversaryRepeat;
  onSave: (sticker?: { emoji: string; label?: string }) => void;
  onSaveRepeat?: (repeat: AnniversaryRepeat) => void;
  onClose: () => void;
}

const STICKER_CATEGORIES = [
  {
    category: '🎉 기념일 & 축하',
    emojis: ['🎂', '🎉', '❤️', '💍', '🎁', '💐', '🥳', '🎈', '🍾', '🎀'],
  },
  {
    category: '📅 일정 & 약속',
    emojis: ['☕', '🍽️', '✈️', '🚗', '💼', '🏥', '🏖️', '🚆', '🏨', '🎬'],
  },
  {
    category: '💪 할 일 & 루틴',
    emojis: ['🏃', '💊', '📚', '💰', '🛒', '🧹', '🏋️', '🐶', '🧘', '✍️'],
  },
  {
    category: '⭐ 상태 & 기분',
    emojis: ['⭐', '🔥', '🏆', '☀️', '🌧️', '🌈', '😊', '😴', '🍀', '💡'],
  },
];

export const CalendarStickerPickerModal: React.FC<CalendarStickerPickerModalProps> = ({
  visible,
  dateStr,
  currentSticker,
  currentRepeat = 'none',
  onSave,
  onSaveRepeat,
  onClose,
}) => {
  const [selectedEmoji, setSelectedEmoji] = useState(currentSticker?.emoji || '🎂');
  const [label, setLabel] = useState(currentSticker?.label || '');
  const [repeatMode, setRepeatMode] = useState<AnniversaryRepeat>(currentRepeat || 'none');

  useEffect(() => {
    if (visible) {
      setSelectedEmoji(currentSticker?.emoji || '🎂');
      setLabel(currentSticker?.label || '');
      setRepeatMode(currentRepeat || 'none');
    }
  }, [visible, dateStr, currentSticker?.emoji, currentSticker?.label, currentRepeat]);

  const nextOccurrenceDate = useMemo(
    () => computeNextAnniversaryOccurrence(dateStr, repeatMode),
    [dateStr, repeatMode]
  );

  useWebEscapeKey(visible, onClose);

  if (!visible) return null;

  const handleSave = () => {
    onSave({ emoji: selectedEmoji, label: label.trim() || undefined });
    onSaveRepeat?.(repeatMode);
    onClose();
  };

  const handleRemove = () => {
    onSave(undefined);
    onSaveRepeat?.('none');
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <TouchableOpacity style={styles.overlay} activeOpacity={1} onPress={onClose}>
        <TouchableOpacity
          style={styles.dialogCard}
          accessibilityViewIsModal
          role="dialog"
          aria-modal={true}
          activeOpacity={1}
          onPress={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerTitleWrap}>
              <Sparkles size={18} color="#D97706" />
              <Text style={styles.title}>달력 기념일 & 스티커 설정</Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel="달력 스티커 닫기"
            >
              <X size={18} color="#64748B" />
            </TouchableOpacity>
          </View>

          <Text style={styles.dateLabel}>
            선택 날짜: {dateStr} · 일정/알림 시간과는 별개의 기념일 스티커입니다.
          </Text>

          {/* Current Selection Preview & Label Input */}
          <View style={styles.previewBox}>
            <Text style={styles.previewEmoji}>{selectedEmoji}</Text>
            <View style={styles.inputWrap}>
              <Text style={styles.inputGuide}>기념일 / 스티커 이름 (선택):</Text>
              <TextInput
                style={styles.labelInput}
                placeholder="예: 생일, 결혼기념일, 마감일, 월급날"
                placeholderTextColor="#94A3B8"
                value={label}
                onChangeText={setLabel}
                maxLength={20}
              />
            </View>
          </View>

          {/* Recurring Anniversary Selector */}
          <View style={styles.repeatSection}>
            <View style={styles.repeatHeaderRow}>
              <Repeat size={13} color="#B45309" />
              <Text style={styles.repeatSectionLabel}>반복 기념일 설정</Text>
            </View>
            <View style={styles.repeatOptionsRow}>
              {(
                [
                  { id: 'none', label: '반복 안 함' },
                  { id: 'yearly', label: '매년 반복' },
                  { id: 'monthly', label: '매월 반복' },
                ] as const
              ).map((opt) => {
                const isSelected = repeatMode === opt.id;
                return (
                  <TouchableOpacity
                    key={opt.id}
                    style={[styles.repeatChip, isSelected && styles.repeatChipActive]}
                    onPress={() => setRepeatMode(opt.id)}
                    accessibilityRole="button"
                    accessibilityLabel={`기념일 ${opt.label}`}
                    accessibilityState={{ selected: isSelected }}
                  >
                    <Text
                      style={[
                        styles.repeatChipText,
                        isSelected && styles.repeatChipTextActive,
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            {nextOccurrenceDate && (
              <Text style={styles.nextOccurrenceText}>
                🔁 다음 반복 일정: {nextOccurrenceDate}
              </Text>
            )}
          </View>

          {/* Emoji Collections */}
          <ScrollView style={styles.emojiScroll} showsVerticalScrollIndicator={false}>
            {STICKER_CATEGORIES.map((cat, idx) => (
              <View key={idx} style={styles.categorySection}>
                <Text style={styles.categoryTitle}>{cat.category}</Text>
                <View style={styles.emojiGrid}>
                  {cat.emojis.map((em) => {
                    const isSelected = selectedEmoji === em;
                    return (
                      <TouchableOpacity
                        key={em}
                        style={[styles.emojiBtn, isSelected && styles.emojiBtnSelected]}
                        onPress={() => setSelectedEmoji(em)}
                      >
                        <Text style={styles.emojiChar}>{em}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            ))}
          </ScrollView>

          {/* Footer Actions */}
          <View style={styles.footer}>
            {currentSticker ? (
              <TouchableOpacity
                style={styles.removeBtn}
                onPress={handleRemove}
                accessibilityRole="button"
                accessibilityLabel="아이콘 삭제"
              >
                <Trash2 size={16} color="#DC2626" />
                <Text style={styles.removeBtnText}>아이콘 삭제</Text>
              </TouchableOpacity>
            ) : <View />}

            <TouchableOpacity
              style={styles.saveBtn}
              onPress={handleSave}
              accessibilityRole="button"
              accessibilityLabel="아이콘 저장"
            >
              <Check size={16} color="#FFFFFF" />
              <Text style={styles.saveBtnText}>아이콘 저장</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </TouchableOpacity>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
    zIndex: 1000,
  },
  dialogCard: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '85%',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.25,
    shadowRadius: 20,
    elevation: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  headerTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
  },
  closeBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#2563EB',
    marginBottom: 12,
  },
  previewBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: 14,
    padding: 12,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 12,
  },
  previewEmoji: {
    fontSize: 34,
    backgroundColor: '#FFFFFF',
    padding: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  inputWrap: {
    flex: 1,
  },
  inputGuide: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
    marginBottom: 4,
  },
  labelInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 13,
    color: '#0F172A',
  },
  emojiScroll: {
    maxHeight: 220,
    marginBottom: 16,
  },
  repeatSection: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 12,
    padding: 10,
    marginBottom: 12,
    gap: 6,
  },
  repeatHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  repeatSectionLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#92400E',
  },
  repeatOptionsRow: {
    flexDirection: 'row',
    gap: 6,
  },
  repeatChip: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FCD34D',
    alignItems: 'center',
  },
  repeatChipActive: {
    backgroundColor: '#D97706',
    borderColor: '#B45309',
  },
  repeatChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#92400E',
  },
  repeatChipTextActive: {
    color: '#FFFFFF',
  },
  nextOccurrenceText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#B45309',
  },
  categorySection: {
    marginBottom: 14,
  },
  categoryTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
    marginBottom: 6,
  },
  emojiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  emojiBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  emojiBtnSelected: {
    backgroundColor: '#FEF3C7',
    borderColor: '#F59E0B',
    transform: [{ scale: 1.15 }],
  },
  emojiChar: {
    fontSize: 20,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  removeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: '#FEE2E2',
  },
  removeBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#DC2626',
  },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 16,
    borderRadius: 10,
    backgroundColor: '#0F172A',
    marginLeft: 'auto',
  },
  saveBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
