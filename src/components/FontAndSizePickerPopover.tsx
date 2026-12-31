import React, { useEffect, useState } from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Check,
  IndentDecrease,
  IndentIncrease,
  Type,
  X,
} from 'lucide-react-native';
import { TextAlignOption, TextFontFamilyId } from '../types/note';
import {
  DEFAULT_RECENT_FONTS,
  FONT_SIZE_PREVIEW_OPTIONS,
  LETTER_SPACING_PRESETS,
  LINE_HEIGHT_PRESETS,
  PARAGRAPH_SPACING_PRESETS,
  TEXT_FONT_OPTIONS,
  clampCustomFontSize,
  clampLetterSpacing,
  clampLineHeightMultiplier,
  clampParagraphSpacing,
  getEffectiveFontFamilyCss,
  getTextFontOption,
  pushRecentFontFamily,
  stepFontSize,
} from '../utils/richTextFormatting';

interface FontAndSizePickerPopoverProps {
  visible: boolean;
  fontFamily: TextFontFamilyId;
  recentFonts?: TextFontFamilyId[];
  fontSize: number;
  letterSpacing: number;
  lineHeightMultiplier: number;
  paragraphSpacing: number;
  textAlign?: TextAlignOption;
  indentLevel?: number;
  onChangeFontFamily: (font: TextFontFamilyId) => void;
  onChangeFontSize: (size: number) => void;
  onChangeLetterSpacing: (val: number) => void;
  onChangeLineHeightMultiplier: (val: number) => void;
  onChangeParagraphSpacing: (val: number) => void;
  onChangeTextAlign?: (align: TextAlignOption) => void;
  onChangeIndentLevel?: (indent: number) => void;
  onClose: () => void;
  initialTab?: 'font' | 'size' | 'spacing';
  compact?: boolean;
}

const preventWebSelectionLossProps =
  Platform.OS === 'web'
    ? ({
        onMouseDown: (e: any) => {
          const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
          if (tag !== 'input') {
            e.preventDefault();
          }
          e.stopPropagation();
        },
      } as any)
    : {};

export const FontAndSizePickerPopover: React.FC<FontAndSizePickerPopoverProps> = ({
  visible,
  fontFamily,
  recentFonts,
  fontSize,
  letterSpacing,
  lineHeightMultiplier,
  paragraphSpacing,
  textAlign = 'left',
  indentLevel = 0,
  onChangeFontFamily,
  onChangeFontSize,
  onChangeLetterSpacing,
  onChangeLineHeightMultiplier,
  onChangeParagraphSpacing,
  onChangeTextAlign,
  onChangeIndentLevel,
  onClose,
  initialTab = 'font',
  compact = false,
}) => {
  const [activeTab, setActiveTab] = useState<'font' | 'size' | 'spacing'>(initialTab);
  const [sizeInput, setSizeInput] = useState<string>(String(fontSize));
  const [internalRecentFonts, setInternalRecentFonts] = useState<TextFontFamilyId[]>(() =>
    pushRecentFontFamily(DEFAULT_RECENT_FONTS, fontFamily)
  );

  const effectiveRecentFonts =
    Array.isArray(recentFonts) && recentFonts.length > 0 ? recentFonts : internalRecentFonts;

  const handleSelectFont = (nextFont: TextFontFamilyId) => {
    setInternalRecentFonts((prev) => pushRecentFontFamily(prev, nextFont));
    onChangeFontFamily(nextFont);
  };

  useEffect(() => {
    if (visible) {
      setActiveTab(initialTab);
    }
  }, [visible, initialTab]);

  useEffect(() => {
    setSizeInput(String(fontSize));
  }, [fontSize]);

  if (!visible) return null;

  const applyCustomNumericSize = () => {
    const parsed = parseInt(sizeInput.trim(), 10);
    if (!isNaN(parsed)) {
      const clamped = clampCustomFontSize(parsed);
      setSizeInput(String(clamped));
      onChangeFontSize(clamped);
    } else {
      setSizeInput(String(fontSize));
    }
  };

  return (
    <View
      style={[styles.card, compact && styles.cardCompact]}
      accessibilityViewIsModal
      accessibilityLabel="글꼴 크기 간격 선택창"
      {...preventWebSelectionLossProps}
    >
      {/* Top Tabs + Close */}
      <View style={styles.headerRow}>
        <View style={styles.tabGroup}>
          {(
            [
              { id: 'font', label: '글꼴 미리보기' },
              { id: 'size', label: '크기' },
              { id: 'spacing', label: '자간·줄·문단' },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <TouchableOpacity
                key={tab.id}
                style={[styles.tabPill, active && styles.tabPillActive]}
                onPress={() => setActiveTab(tab.id)}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                accessibilityLabel={tab.label}
                {...preventWebSelectionLossProps}
              >
                <Text style={[styles.tabText, active && styles.tabTextActive]}>{tab.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <TouchableOpacity
          onPress={onClose}
          style={styles.closeBtn}
          accessibilityRole="button"
          accessibilityLabel="글꼴 크기 선택창 닫기"
          {...preventWebSelectionLossProps}
        >
          <X size={15} color="#64748B" />
        </TouchableOpacity>
      </View>

      {/* Primary Quick Bar: 글자 크기 - / 현재 / + & 최근 글꼴 */}
      <View style={styles.primaryQuickBar} testID="font-popover-primary-bar">
        <View style={styles.primarySizeStepper}>
          <TouchableOpacity
            testID="popover-font-size-minus"
            style={styles.primaryStepBtn}
            onPress={() => onChangeFontSize(stepFontSize(fontSize, -1))}
            accessibilityRole="button"
            accessibilityLabel="글자 크기 작게"
            {...preventWebSelectionLossProps}
          >
            <Text style={styles.primaryStepBtnText}>−</Text>
          </TouchableOpacity>
          <TouchableOpacity
            testID="popover-font-size-current"
            style={styles.primaryCurrentSizePill}
            onPress={() => setActiveTab('size')}
            accessibilityRole="button"
            accessibilityLabel={`현재 글자 크기 ${fontSize}px`}
            {...preventWebSelectionLossProps}
          >
            <Text style={styles.primaryCurrentSizeText}>{fontSize}px</Text>
          </TouchableOpacity>
          <TouchableOpacity
            testID="popover-font-size-plus"
            style={styles.primaryStepBtn}
            onPress={() => onChangeFontSize(stepFontSize(fontSize, 1))}
            accessibilityRole="button"
            accessibilityLabel="글자 크기 크게"
            {...preventWebSelectionLossProps}
          >
            <Text style={styles.primaryStepBtnText}>+</Text>
          </TouchableOpacity>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.recentFontsRow}
        >
          <Text style={styles.recentLabel}>최근</Text>
          {effectiveRecentFonts.map((rf) => {
            const opt = getTextFontOption(rf);
            const active = fontFamily === rf;
            return (
              <TouchableOpacity
                key={`recent_${rf}`}
                testID={`popover-recent-font-${rf}`}
                style={[styles.recentFontChip, active && styles.recentFontChipActive]}
                onPress={() => handleSelectFont(rf)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`최근 글꼴 ${opt.label}`}
                {...preventWebSelectionLossProps}
              >
                <Text
                  style={[
                    styles.recentFontChipText,
                    active && styles.recentFontChipTextActive,
                    { fontFamily: getEffectiveFontFamilyCss(rf) },
                  ]}
                >
                  {opt.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      <ScrollView style={styles.bodyScroll} contentContainerStyle={{ gap: 10 }}>
        {activeTab === 'font' && (
          <View style={{ gap: 6 }}>
            <Text style={styles.sectionHint}>
              각 글꼴의 실제 한글·영문·숫자 가독성을 미리 보고 선택하세요.
            </Text>
            {TEXT_FONT_OPTIONS.map((opt) => {
              const selected = fontFamily === opt.id;
              const fontCss = getEffectiveFontFamilyCss(opt.id);
              return (
                <TouchableOpacity
                  key={opt.id}
                  style={[styles.fontOptionCard, selected && styles.fontOptionCardActive]}
                  onPress={() => handleSelectFont(opt.id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`${opt.label} 글꼴 선택`}
                  {...preventWebSelectionLossProps}
                >
                  <View style={{ flex: 1, gap: 2 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={[styles.fontNameLabel, selected && { color: '#1D4ED8' }]}>
                        {opt.label}
                      </Text>
                      <Text style={styles.fontDescLabel}>{opt.description}</Text>
                    </View>
                    <Text
                      style={{
                        fontSize: 16,
                        color: '#0F172A',
                        fontFamily: fontCss,
                        fontWeight: '500',
                      }}
                    >
                      {opt.previewText}
                    </Text>
                  </View>
                  {selected && <Check size={16} color="#2563EB" />}
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        {activeTab === 'size' && (
          <View style={{ gap: 10 }}>
            <View style={styles.numericRow}>
              <Text style={styles.fieldLabel}>직접 숫자 입력 (10~72px):</Text>
              <View style={styles.stepperGroup}>
                <TouchableOpacity
                  style={styles.stepBtn}
                  onPress={() => onChangeFontSize(stepFontSize(fontSize, -1))}
                  accessibilityRole="button"
                  accessibilityLabel="선택창 글자 크기 축소"
                  {...preventWebSelectionLossProps}
                >
                  <Text style={styles.stepBtnText}>A−</Text>
                </TouchableOpacity>
                <TextInput
                  style={styles.numericInput}
                  keyboardType="number-pad"
                  value={sizeInput}
                  onChangeText={setSizeInput}
                  onSubmitEditing={applyCustomNumericSize}
                  onBlur={applyCustomNumericSize}
                  accessibilityLabel="글자 크기 숫자 입력"
                />
                <Text style={styles.unitLabel}>px</Text>
                <TouchableOpacity
                  style={styles.applyBtn}
                  onPress={applyCustomNumericSize}
                  accessibilityRole="button"
                  accessibilityLabel="입력한 글자 크기 적용"
                  {...preventWebSelectionLossProps}
                >
                  <Text style={styles.applyBtnText}>적용</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.stepBtn}
                  onPress={() => onChangeFontSize(stepFontSize(fontSize, 1))}
                  accessibilityRole="button"
                  accessibilityLabel="선택창 글자 크기 확대"
                  {...preventWebSelectionLossProps}
                >
                  <Text style={styles.stepBtnText}>A+</Text>
                </TouchableOpacity>
              </View>
            </View>

            <View style={{ gap: 6 }}>
              {FONT_SIZE_PREVIEW_OPTIONS.map((preset) => {
                const selected = fontSize === preset.size;
                return (
                  <TouchableOpacity
                    key={preset.size}
                    style={[styles.sizePreviewRow, selected && styles.fontOptionCardActive]}
                    onPress={() => onChangeFontSize(preset.size)}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityLabel={`${preset.label} ${preset.size}px`}
                    {...preventWebSelectionLossProps}
                  >
                    <View style={styles.sizeBadge}>
                      <Text style={styles.sizeBadgeText}>{preset.size}px</Text>
                    </View>
                    <Text
                      style={{
                        flex: 1,
                        fontSize: Math.min(24, preset.size),
                        fontWeight: preset.size >= 20 ? '700' : '500',
                        color: selected ? '#1D4ED8' : '#0F172A',
                        fontFamily: getEffectiveFontFamilyCss(fontFamily),
                      }}
                      numberOfLines={1}
                    >
                      {preset.label} · {preset.sample}
                    </Text>
                    {selected && <Check size={15} color="#2563EB" />}
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        )}

        {activeTab === 'spacing' && (
          <View style={{ gap: 10 }}>
            {/* Live spacing preview box */}
            <View style={styles.spacingPreviewBox} testID="spacing-live-preview-box">
              <View style={styles.spacingPreviewMetaRow}>
                <Text style={styles.spacingPreviewTag}>실시간 서식 미리보기</Text>
                <Text style={styles.spacingPreviewStats}>
                  줄간격 {lineHeightMultiplier}x · 문단 {paragraphSpacing}px · 들여쓰기 {indentLevel}단
                </Text>
              </View>
              <View
                style={[
                  styles.spacingIndentSurface,
                  indentLevel > 0 && {
                    borderLeftWidth: Math.min(8, indentLevel * 2),
                    borderLeftColor: '#93C5FD',
                    paddingLeft: indentLevel * 12,
                  },
                ]}
              >
                <Text
                  style={{
                    fontSize: 13.5,
                    color: '#0F172A',
                    fontFamily: getEffectiveFontFamilyCss(fontFamily),
                    letterSpacing: clampLetterSpacing(letterSpacing),
                    lineHeight: Math.round(13.5 * clampLineHeightMultiplier(lineHeightMultiplier)),
                    textAlign,
                  }}
                >
                  한글 줄간격과 자간이 실시간으로 반영되는 첫 번째 문단입니다.
                </Text>
                <Text
                  style={{
                    fontSize: 13.5,
                    color: '#334155',
                    fontFamily: getEffectiveFontFamilyCss(fontFamily),
                    letterSpacing: clampLetterSpacing(letterSpacing),
                    lineHeight: Math.round(13.5 * clampLineHeightMultiplier(lineHeightMultiplier)),
                    marginTop: clampParagraphSpacing(paragraphSpacing),
                    textAlign,
                  }}
                >
                  두 번째 문단 여백({paragraphSpacing}px)과 정렬 상태를 확인하세요.
                </Text>
              </View>
            </View>

            {/* 1. 자간 (Letter Spacing) */}
            <View style={styles.spacingBlock}>
              <View style={styles.spacingHeader}>
                <Text style={styles.fieldLabel}>자간: {letterSpacing}px</Text>
                <View style={styles.miniStepper}>
                  <TouchableOpacity
                    style={styles.miniStepBtn}
                    onPress={() =>
                      onChangeLetterSpacing(clampLetterSpacing(letterSpacing - 0.5))
                    }
                    accessibilityRole="button"
                    accessibilityLabel="자간 좁히기"
                    {...preventWebSelectionLossProps}
                  >
                    <Text style={styles.miniStepText}>−</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.miniStepBtn}
                    onPress={() =>
                      onChangeLetterSpacing(clampLetterSpacing(letterSpacing + 0.5))
                    }
                    accessibilityRole="button"
                    accessibilityLabel="자간 넓히기"
                    {...preventWebSelectionLossProps}
                  >
                    <Text style={styles.miniStepText}>+</Text>
                  </TouchableOpacity>
                </View>
              </View>
              <View style={styles.chipRow}>
                {LETTER_SPACING_PRESETS.map((p) => {
                  const active = Math.abs(letterSpacing - p.value) < 0.05;
                  return (
                    <TouchableOpacity
                      key={p.label}
                      style={[styles.presetChip, active && styles.presetChipActive]}
                      onPress={() => onChangeLetterSpacing(p.value)}
                      accessibilityRole="button"
                      accessibilityLabel={`자간 ${p.label}`}
                      {...preventWebSelectionLossProps}
                    >
                      <Text style={[styles.presetChipText, active && styles.presetChipTextActive]}>
                        {p.label} ({p.value})
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* 2. 줄 간격 (Line Height) */}
            <View style={styles.spacingBlock}>
              <View style={styles.spacingHeader}>
                <Text style={styles.fieldLabel}>줄 간격: {lineHeightMultiplier}x</Text>
                <View style={styles.miniStepper}>
                  <TouchableOpacity
                    style={styles.miniStepBtn}
                    onPress={() =>
                      onChangeLineHeightMultiplier(
                        clampLineHeightMultiplier(lineHeightMultiplier - 0.1)
                      )
                    }
                    accessibilityRole="button"
                    accessibilityLabel="줄 간격 좁히기"
                    {...preventWebSelectionLossProps}
                  >
                    <Text style={styles.miniStepText}>−</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.miniStepBtn}
                    onPress={() =>
                      onChangeLineHeightMultiplier(
                        clampLineHeightMultiplier(lineHeightMultiplier + 0.1)
                      )
                    }
                    accessibilityRole="button"
                    accessibilityLabel="줄 간격 넓히기"
                    {...preventWebSelectionLossProps}
                  >
                    <Text style={styles.miniStepText}>+</Text>
                  </TouchableOpacity>
                </View>
              </View>
              <View style={styles.chipRow}>
                {LINE_HEIGHT_PRESETS.map((p) => {
                  const active = Math.abs(lineHeightMultiplier - p.value) < 0.05;
                  return (
                    <TouchableOpacity
                      key={p.label}
                      style={[styles.presetChip, active && styles.presetChipActive]}
                      onPress={() => onChangeLineHeightMultiplier(p.value)}
                      accessibilityRole="button"
                      accessibilityLabel={`줄 간격 ${p.label}`}
                      {...preventWebSelectionLossProps}
                    >
                      <Text style={[styles.presetChipText, active && styles.presetChipTextActive]}>
                        {p.label} ({p.value})
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* 3. 문단 간격 (Paragraph Spacing) */}
            <View style={styles.spacingBlock}>
              <View style={styles.spacingHeader}>
                <Text style={styles.fieldLabel}>문단 간격: {paragraphSpacing}px</Text>
                <View style={styles.miniStepper}>
                  <TouchableOpacity
                    style={styles.miniStepBtn}
                    onPress={() =>
                      onChangeParagraphSpacing(clampParagraphSpacing(paragraphSpacing - 2))
                    }
                    accessibilityRole="button"
                    accessibilityLabel="문단 간격 줄이기"
                    {...preventWebSelectionLossProps}
                  >
                    <Text style={styles.miniStepText}>−</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.miniStepBtn}
                    onPress={() =>
                      onChangeParagraphSpacing(clampParagraphSpacing(paragraphSpacing + 2))
                    }
                    accessibilityRole="button"
                    accessibilityLabel="문단 간격 늘리기"
                    {...preventWebSelectionLossProps}
                  >
                    <Text style={styles.miniStepText}>+</Text>
                  </TouchableOpacity>
                </View>
              </View>
              <View style={styles.chipRow}>
                {PARAGRAPH_SPACING_PRESETS.map((p) => {
                  const active = paragraphSpacing === p.value;
                  return (
                    <TouchableOpacity
                      key={p.label}
                      style={[styles.presetChip, active && styles.presetChipActive]}
                      onPress={() => onChangeParagraphSpacing(p.value)}
                      accessibilityRole="button"
                      accessibilityLabel={`문단 간격 ${p.label}`}
                      {...preventWebSelectionLossProps}
                    >
                      <Text style={[styles.presetChipText, active && styles.presetChipTextActive]}>
                        {p.label} ({p.value}px)
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* 4. 문단 정렬 & 들여쓰기 */}
            {(onChangeTextAlign || onChangeIndentLevel) && (
              <View style={[styles.spacingBlock, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }]}>
                {onChangeTextAlign && (
                  <View style={styles.chipRow}>
                    {(
                      [
                        { id: 'left', label: '왼쪽 정렬', Icon: AlignLeft },
                        { id: 'center', label: '가운데 정렬', Icon: AlignCenter },
                        { id: 'right', label: '오른쪽 정렬', Icon: AlignRight },
                      ] as const
                    ).map(({ id, label, Icon }) => {
                      const active = textAlign === id;
                      return (
                        <TouchableOpacity
                          key={id}
                          style={[styles.presetChip, active && styles.presetChipActive]}
                          onPress={() => onChangeTextAlign(id)}
                          accessibilityRole="button"
                          accessibilityLabel={label}
                          {...preventWebSelectionLossProps}
                        >
                          <Icon size={13} color={active ? '#1D4ED8' : '#475569'} />
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}

                {onChangeIndentLevel && (
                  <View style={styles.chipRow}>
                    <TouchableOpacity
                      style={styles.presetChip}
                      onPress={() => onChangeIndentLevel(Math.max(0, indentLevel - 1))}
                      accessibilityRole="button"
                      accessibilityLabel="내어쓰기"
                      {...preventWebSelectionLossProps}
                    >
                      <IndentDecrease size={13} color="#475569" />
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.presetChip}
                      onPress={() => onChangeIndentLevel(Math.min(4, indentLevel + 1))}
                      accessibilityRole="button"
                      accessibilityLabel="들여쓰기"
                      {...preventWebSelectionLossProps}
                    >
                      <IndentIncrease size={13} color="#475569" />
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            )}
          </View>
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    width: 340,
    maxWidth: '94%',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.18,
    shadowRadius: 16,
    elevation: 10,
    overflow: 'hidden',
    zIndex: 80,
  },
  cardCompact: {
    width: 310,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: '#F8FAFC',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  tabGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  tabPill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: 'transparent',
  },
  tabPillActive: {
    backgroundColor: '#DBEAFE',
  },
  tabText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#64748B',
  },
  tabTextActive: {
    color: '#1D4ED8',
  },
  closeBtn: {
    padding: 4,
  },
  primaryQuickBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  primarySizeStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 7,
    backgroundColor: '#F8FAFC',
    overflow: 'hidden',
  },
  primaryStepBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  primaryStepBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#1E293B',
  },
  primaryCurrentSizePill: {
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
  },
  primaryCurrentSizeText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#1D4ED8',
  },
  recentFontsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  recentLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#64748B',
    marginRight: 2,
  },
  recentFontChip: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  recentFontChipActive: {
    backgroundColor: '#DBEAFE',
    borderColor: '#60A5FA',
  },
  recentFontChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#334155',
  },
  recentFontChipTextActive: {
    color: '#1D4ED8',
  },
  spacingPreviewMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    marginBottom: 4,
  },
  spacingPreviewStats: {
    fontSize: 10,
    fontWeight: '700',
    color: '#2563EB',
  },
  spacingIndentSurface: {
    paddingVertical: 2,
  },
  bodyScroll: {
    maxHeight: 330,
    padding: 10,
  },
  sectionHint: {
    fontSize: 11,
    color: '#64748B',
    marginBottom: 2,
  },
  fontOptionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  fontOptionCardActive: {
    borderColor: '#3B82F6',
    backgroundColor: '#EFF6FF',
  },
  fontNameLabel: {
    fontSize: 12,
    fontWeight: '800',
    color: '#1E293B',
  },
  fontDescLabel: {
    fontSize: 10.5,
    color: '#64748B',
  },
  numericRow: {
    gap: 6,
  },
  fieldLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#334155',
  },
  stepperGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stepBtn: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 6,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  stepBtnText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#1E293B',
  },
  numericInput: {
    width: 52,
    height: 30,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 6,
    paddingHorizontal: 6,
    fontSize: 12.5,
    fontWeight: '700',
    color: '#0F172A',
    textAlign: 'center',
    backgroundColor: '#FFFFFF',
  },
  unitLabel: {
    fontSize: 11.5,
    color: '#64748B',
    fontWeight: '600',
  },
  applyBtn: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 6,
    backgroundColor: '#2563EB',
  },
  applyBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  sizePreviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  sizeBadge: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
  },
  sizeBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#475569',
  },
  spacingPreviewBox: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    padding: 9,
  },
  spacingPreviewTag: {
    fontSize: 10,
    fontWeight: '700',
    color: '#2563EB',
    marginBottom: 4,
  },
  spacingBlock: {
    gap: 5,
  },
  spacingHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  miniStepper: {
    flexDirection: 'row',
    gap: 4,
  },
  miniStepBtn: {
    width: 24,
    height: 24,
    borderRadius: 6,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  miniStepText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#1E293B',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
  },
  presetChip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  presetChipActive: {
    backgroundColor: '#DBEAFE',
    borderColor: '#60A5FA',
  },
  presetChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  presetChipTextActive: {
    color: '#1D4ED8',
  },
});
