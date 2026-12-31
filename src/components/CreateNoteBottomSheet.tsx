import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Platform,
  useWindowDimensions,
} from 'react-native';
import {
  CheckSquare,
  Palette,
  BookOpen,
  X,
  Sparkles,
  ChevronRight,
  FileText,
  Folder,
} from 'lucide-react-native';
import { useNoteStore } from '../store/useNoteStore';
import { useWebEscapeKey } from '../utils/useWebEscapeKey';
import { COLOR_KEYS, NOTE_COLORS } from '../constants/colors';
import { UI_MESSAGES } from '../constants/uiMessages';
import { NoteColorId } from '../types/note';

function formatShortKoreanDate(dateStr?: string | null): string | null {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const [, m, d] = dateStr.split('-').map(Number);
  return `${m}월 ${d}일`;
}

export const CreateNoteBottomSheet: React.FC = () => {
  const { height: windowHeight } = useWindowDimensions();
  const {
    isCreateNoteSheetOpen,
    pendingCalendarDate,
    boards,
    activeBoardId,
    uiPrefs,
    recordRecentNoteType,
    recordRecentColor,
    updateColorLabel,
    closeCreateNoteSheet,
    openColorNoteTextEditor,
    openColorNoteChecklistEditor,
    openCanvasWorkspace,
    openPdfWorkspace,
  } = useNoteStore();

  const [isBoardPickerOpen, setIsBoardPickerOpen] = useState(false);
  const [draftDestination, setDraftDestination] = useState<string | null>(null);
  const [isColorOptionsOpen, setIsColorOptionsOpen] = useState(false);
  const [editingColorId, setEditingColorId] = useState<NoteColorId>('yellow');
  const [colorLabelDraft, setColorLabelDraft] = useState('');

  const dismissCreateSheet = () => {
    setDraftDestination(null);
    setIsBoardPickerOpen(false);
    setIsColorOptionsOpen(false);
    closeCreateNoteSheet();
  };
  useWebEscapeKey(isCreateNoteSheetOpen, dismissCreateSheet);

  const orderedColors = useMemo(() => {
    const recent = (uiPrefs?.recentColors || []).filter((c) => c in NOTE_COLORS);
    const recentSet = new Set(recent);
    return [...recent, ...COLOR_KEYS.filter((c) => !recentSet.has(c))];
  }, [uiPrefs?.recentColors]);

  if (!isCreateNoteSheetOpen) return null;

  const calendarLabel = formatShortKoreanDate(pendingCalendarDate);
  const effectiveBoardId = draftDestination ?? (activeBoardId !== 'all' ? activeBoardId : 'ideas');
  const targetBoard =
    boards.find((b) => b.id === effectiveBoardId) ||
    boards.find((b) => b.id === 'ideas') ||
    boards.find((b) => b.id !== 'all') ||
    boards[0];
  const recentType = uiPrefs?.recentNoteType;

  const handleSelect = (type: 'text' | 'checklist' | 'canvas' | 'pdf') => {
    recordRecentNoteType(type);
    dismissCreateSheet();
    const destination = targetBoard?.id;
    if (type === 'text') {
      openColorNoteTextEditor(null, false, destination);
    } else if (type === 'checklist') {
      openColorNoteChecklistEditor(null, destination);
    } else if (type === 'canvas') {
      openCanvasWorkspace(null, destination);
    } else if (type === 'pdf') {
      openPdfWorkspace(null, destination);
    }
  };

  const ITEMS = [
    {
      id: 'text',
      title: '일반 메모 쓰기',
      desc: '제목·본문·서식과 사진을 빠르게 기록합니다.',
      icon: FileText,
      iconColor: '#D97706',
      bgColor: '#FEF3C7',
    },
    {
      id: 'checklist',
      title: '체크리스트 만들기',
      desc: '할 일 체크하기 · 항목별 완료와 일정을 관리합니다.',
      icon: CheckSquare,
      iconColor: '#059669',
      bgColor: '#ECFDF5',
    },
    {
      id: 'canvas',
      title: '손글씨 노트 쓰기',
      desc: '빈 페이지에 손글씨 · 줄·격자 속지에 필기합니다.',
      icon: Palette,
      iconColor: '#7C3AED',
      bgColor: '#F5F3FF',
    },
    {
      id: 'pdf',
      title: 'PDF에 필기하기',
      desc: 'PDF에 필기 · 문서를 열어 주석·형광펜·발췌를 남깁니다.',
      icon: BookOpen,
      iconColor: '#E11D48',
      bgColor: '#FFF1F2',
    },
  ] as const;

  return (
    <Modal
      visible={isCreateNoteSheetOpen}
      transparent
      animationType="fade"
      onRequestClose={dismissCreateSheet}
    >
      <View style={styles.overlay}>
        <TouchableOpacity
          style={StyleSheet.absoluteFill}
          activeOpacity={1}
          accessible={false}
          onPress={dismissCreateSheet}
        />
        <View
          style={[styles.sheetContainer, { maxHeight: Math.max(240, windowHeight - 24) }]}
          accessibilityViewIsModal
          accessibilityLabel={calendarLabel ? `${calendarLabel} 일정 메모 작성` : '새 메모 작성'}
          role="dialog"
          aria-modal={true}
        >
              {/* Top Handle */}
              <View style={styles.handleBar} />

              {/* Header */}
              <View style={styles.header}>
                <View style={styles.headerTitleWrap}>
                  <Sparkles size={18} color="#D97706" />
                  <Text style={styles.headerTitle}>
                    {calendarLabel ? `${calendarLabel} 일정 메모 작성` : '새 메모 작성'}
                  </Text>
                </View>
                <TouchableOpacity
                  style={styles.closeBtn}
                  onPress={dismissCreateSheet}
                  accessibilityRole="button"
                  accessibilityLabel="새 메모 작성 닫기"
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <X size={18} color="#64748B" />
                </TouchableOpacity>
              </View>

              <ScrollView
                style={styles.sheetBodyScroll}
                contentContainerStyle={styles.sheetBodyContent}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
              >
              {/* 저장 위치 표시 및 보드 변경 */}
              <View style={styles.locationBanner}>
                <View style={styles.locationTextWrap}>
                  <Folder size={13} color="#475569" />
                  <Text style={styles.locationText}>
                    저장 위치 · {targetBoard?.name || '아이디어'}
                    {calendarLabel ? ` · ${calendarLabel} 일정 연동` : ''}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => setIsBoardPickerOpen((prev) => !prev)}
                  accessibilityRole="button"
                  accessibilityLabel="새 메모 저장 보드 변경"
                  style={styles.locationChangeBtn}
                >
                  <Text style={styles.locationChangeText}>
                    {isBoardPickerOpen ? '닫기' : '보드 변경'}
                  </Text>
                </TouchableOpacity>
              </View>

              {isBoardPickerOpen && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.boardPickerScroll}
                >
                  {boards
                    .filter((b) => b.id !== 'all')
                    .map((b) => {
                      const active = effectiveBoardId === b.id;
                      return (
                        <TouchableOpacity
                          key={b.id}
                          style={[styles.boardChip, active && styles.boardChipActive]}
                          onPress={() => {
                            setDraftDestination(b.id);
                            setIsBoardPickerOpen(false);
                          }}
                          accessibilityRole="button"
                          accessibilityLabel={`저장 위치를 ${b.name} 보드로 선택`}
                        >
                          <Text style={[styles.boardChipText, active && styles.boardChipTextActive]}>
                            {b.name}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                </ScrollView>
              )}

              {/* Items List */}
              <View style={styles.itemsList}>
                {ITEMS.map((item) => {
                  const IconComp = item.icon;
                  const isRecent = recentType === item.id;
                  return (
                    <TouchableOpacity
                      key={item.id}
                      style={[styles.actionCard, isRecent && styles.actionCardRecent]}
                      onPress={() => handleSelect(item.id)}
                      accessibilityRole="button"
                      accessibilityLabel={item.title}
                      accessibilityHint={item.desc}
                      activeOpacity={0.7}
                    >
                      <View style={[styles.iconBox, { backgroundColor: item.bgColor }]}>
                        <IconComp size={22} color={item.iconColor} />
                      </View>

                      <View style={styles.actionContent}>
                        <View style={styles.actionTitleRow}>
                          <Text style={styles.actionTitle}>{item.title}</Text>
                          {isRecent && (
                            <View style={styles.recentBadge}>
                              <Text style={styles.recentBadgeText}>최근 사용</Text>
                            </View>
                          )}
                        </View>
                        <Text style={styles.actionDesc}>{item.desc}</Text>
                      </View>

                      <ChevronRight size={18} color="#CBD5E1" />
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* 보조 메뉴: 최근 색상 & 사용자 지정 라벨 관리 */}
              <View style={styles.secondarySection}>
                <TouchableOpacity
                  style={styles.secondaryToggle}
                  onPress={() => setIsColorOptionsOpen((prev) => !prev)}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: isColorOptionsOpen }}
                  accessibilityLabel="색상 라벨 및 꾸미기 보조 옵션"
                >
                  <Text style={styles.secondaryToggleText}>
                    {isColorOptionsOpen ? '▾ 색상 라벨 · 최근 색상 숨기기' : '▸ 색상 라벨 · 최근 색상 설정'}
                  </Text>
                </TouchableOpacity>

                {isColorOptionsOpen && (
                  <View style={styles.colorOptionsPanel}>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={{ gap: 6, paddingVertical: 4 }}
                    >
                      {orderedColors.map((cKey) => {
                        const cfg = NOTE_COLORS[cKey];
                        const customLabel = uiPrefs?.colorLabels?.[cKey];
                        const isSelected = editingColorId === cKey;
                        const isRecent = (uiPrefs?.recentColors || []).includes(cKey);
                        return (
                          <TouchableOpacity
                            key={cKey}
                            style={[
                              styles.colorPill,
                              { backgroundColor: cfg.bg, borderColor: isSelected ? '#0F172A' : cfg.cardBorder },
                              isSelected && { borderWidth: 2 },
                            ]}
                            onPress={() => {
                              setEditingColorId(cKey);
                              setColorLabelDraft(customLabel || '');
                              recordRecentColor(cKey);
                            }}
                            accessibilityRole="button"
                            accessibilityLabel={`${customLabel || cfg.name} 색상 선택`}
                          >
                            <Text style={[styles.colorPillText, { color: cfg.text }]}>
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
                        accessibilityLabel="선택한 색상의 사용자 라벨 입력"
                      />
                      <TouchableOpacity
                        style={styles.labelSaveBtn}
                        onPress={() => {
                          updateColorLabel(editingColorId, colorLabelDraft);
                        }}
                        accessibilityRole="button"
                        accessibilityLabel="색상 라벨 저장"
                      >
                        <Text style={styles.labelSaveBtnText}>라벨 저장</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                )}
              </View>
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
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  sheetContainer: {
    width: '100%',
    maxWidth: 540,
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: Platform.OS === 'ios' ? 36 : 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -8 },
    shadowOpacity: 0.15,
    shadowRadius: 20,
    elevation: 20,
  },
  handleBar: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#E2E8F0',
    alignSelf: 'center',
    marginBottom: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    marginBottom: 12,
    flexShrink: 0,
  },
  sheetBodyScroll: {
    flexShrink: 1,
    width: '100%',
  },
  sheetBodyContent: {
    paddingBottom: 6,
  },
  headerTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#0F172A',
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemsList: {
    gap: 10,
  },
  actionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 12,
  },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionContent: {
    flex: 1,
  },
  actionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 3,
  },
  actionTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  actionDesc: {
    fontSize: 11.5,
    color: '#64748B',
  },
  locationBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginBottom: 10,
    gap: 8,
  },
  locationTextWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  locationText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  locationChangeBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  locationChangeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  boardPickerScroll: {
    gap: 6,
    paddingBottom: 10,
  },
  boardChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  boardChipActive: {
    backgroundColor: '#0F172A',
    borderColor: '#0F172A',
  },
  boardChipText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#334155',
  },
  boardChipTextActive: {
    color: '#FFFFFF',
  },
  actionCardRecent: {
    borderColor: '#93C5FD',
    backgroundColor: '#F8FAFC',
  },
  recentBadge: {
    backgroundColor: '#DBEAFE',
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 999,
  },
  recentBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#1D4ED8',
  },
  secondarySection: {
    marginTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingTop: 8,
  },
  secondaryToggle: {
    paddingVertical: 4,
  },
  secondaryToggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#64748B',
  },
  colorOptionsPanel: {
    marginTop: 6,
    padding: 10,
    borderRadius: 12,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 8,
  },
  colorPill: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  colorPillText: {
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
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 12,
    color: '#0F172A',
  },
  labelSaveBtn: {
    backgroundColor: '#0F172A',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
  },
  labelSaveBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
