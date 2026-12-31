import React, { useState } from 'react';
import { Platform, StyleProp, StyleSheet, Text, TouchableOpacity, View, ViewStyle } from 'react-native';
import { Bold, Check, Palette, Type, Underline } from 'lucide-react-native';
import { FORMAT_TEXT_COLORS } from '../utils/richTextFormatting';

interface SelectionFormatMiniBarProps {
  visible: boolean;
  isBold: boolean;
  isUnderline: boolean;
  activeColor?: string;
  selectedLength: number;
  selectedLineCount?: number;
  scopeMode?: 'selection' | 'caret';
  isComposing?: boolean;
  containerStyle?: StyleProp<ViewStyle>;
  onToggleBold: () => void;
  onToggleUnderline: () => void;
  onSelectColor: (color: string) => void;
  onOpenFontMenu?: () => void;
}

const preventWebBlur =
  Platform.OS === 'web'
    ? ({
        onMouseDown: (e: any) => {
          e.preventDefault();
          e.stopPropagation();
        },
      } as any)
    : {};

export const SelectionFormatMiniBar: React.FC<SelectionFormatMiniBarProps> = ({
  visible,
  isBold,
  isUnderline,
  activeColor,
  selectedLength,
  selectedLineCount = 1,
  scopeMode,
  isComposing = false,
  containerStyle,
  onToggleBold,
  onToggleUnderline,
  onSelectColor,
  onOpenFontMenu,
}) => {
  const [showColors, setShowColors] = useState(false);

  const effectiveScope: 'selection' | 'caret' =
    scopeMode || (selectedLength > 0 ? 'selection' : 'caret');

  if (!visible || (effectiveScope === 'selection' && selectedLength <= 0)) {
    return null;
  }

  const scopeLabel = isComposing
    ? '한글 조합 중 · 완료 후 적용'
    : effectiveScope === 'selection'
    ? selectedLineCount > 1
      ? `선택 ${selectedLength}자 · ${selectedLineCount}줄만`
      : `선택 ${selectedLength}자만`
    : '커서 · 다음 입력 글자';

  return (
    <View
      style={[styles.wrapper, containerStyle]}
      testID="selection-format-mini-bar"
      accessibilityLabel={
        effectiveScope === 'selection'
          ? '선택 범위 전용 서식 미니 도구 막대'
          : '커서 위치 다음 입력 서식 미니 도구 막대'
      }
      {...preventWebBlur}
    >
      <View style={styles.bar}>
        <View
          style={[
            styles.scopePill,
            effectiveScope === 'caret' && styles.scopePillCaret,
            isComposing && styles.scopePillComposing,
          ]}
        >
          <Text
            style={[
              styles.selectionBadge,
              effectiveScope === 'caret' && styles.selectionBadgeCaret,
              isComposing && styles.selectionBadgeComposing,
            ]}
            testID="format-scope-label"
          >
            {scopeLabel}
          </Text>
        </View>

        <TouchableOpacity
          style={[styles.btn, isBold && styles.btnActive, isComposing && styles.btnDisabled]}
          disabled={isComposing}
          onPress={onToggleBold}
          accessibilityRole="button"
          accessibilityState={{ selected: isBold, disabled: isComposing }}
          accessibilityLabel={
            effectiveScope === 'selection' ? '선택 텍스트 굵게' : '다음 입력 텍스트 굵게'
          }
          {...preventWebBlur}
        >
          <Bold size={13} color={isBold ? '#1D4ED8' : '#334155'} strokeWidth={2.6} />
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.btn, isUnderline && styles.btnActive, isComposing && styles.btnDisabled]}
          disabled={isComposing}
          onPress={onToggleUnderline}
          accessibilityRole="button"
          accessibilityState={{ selected: isUnderline, disabled: isComposing }}
          accessibilityLabel={
            effectiveScope === 'selection' ? '선택 텍스트 밑줄' : '다음 입력 텍스트 밑줄'
          }
          {...preventWebBlur}
        >
          <Underline size={13} color={isUnderline ? '#1D4ED8' : '#334155'} strokeWidth={2.4} />
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.btn, showColors && styles.btnActive, isComposing && styles.btnDisabled]}
          disabled={isComposing}
          onPress={() => setShowColors((prev) => !prev)}
          accessibilityRole="button"
          accessibilityState={{ disabled: isComposing }}
          accessibilityLabel={
            effectiveScope === 'selection'
              ? '선택 텍스트 색상 팔레트'
              : '다음 입력 텍스트 색상 팔레트'
          }
          {...preventWebBlur}
        >
          <View style={styles.colorBtnInner}>
            <Palette size={12} color="#334155" />
            <View
              style={[
                styles.colorDot,
                { backgroundColor: activeColor || '#1E293B' },
              ]}
            />
          </View>
        </TouchableOpacity>

        {onOpenFontMenu && (
          <TouchableOpacity
            style={styles.btn}
            onPress={onOpenFontMenu}
            accessibilityRole="button"
            accessibilityLabel="글꼴 및 간격 열기"
            {...preventWebSelectionOrPass()}
          >
            <Type size={13} color="#334155" />
          </TouchableOpacity>
        )}
      </View>

      {showColors && !isComposing && (
        <View style={styles.colorPopover} {...preventWebBlur}>
          {FORMAT_TEXT_COLORS.map((c) => {
            const isSel = activeColor?.toLowerCase() === c.toLowerCase();
            return (
              <TouchableOpacity
                key={c}
                style={[styles.swatch, { backgroundColor: c }]}
                onPress={() => {
                  onSelectColor(c);
                  setShowColors(false);
                }}
                accessibilityRole="button"
                accessibilityLabel={`선택 영역 색상 ${c}`}
                {...preventWebBlur}
              >
                {isSel && <Check size={11} color="#FFFFFF" strokeWidth={3} />}
              </TouchableOpacity>
            );
          })}
        </View>
      )}
    </View>
  );
};

function preventWebSelectionOrPass() {
  return preventWebBlur;
}

const styles = StyleSheet.create({
  wrapper: {
    zIndex: 75,
    alignItems: 'flex-start',
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#0F172A',
    borderRadius: 9,
    paddingHorizontal: 7,
    paddingVertical: 5,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.22,
    shadowRadius: 8,
    elevation: 6,
  },
  selectionBadge: {
    fontSize: 10,
    fontWeight: '700',
    color: '#93C5FD',
    paddingHorizontal: 4,
  },
  scopePill: {
    borderRadius: 5,
    backgroundColor: 'rgba(59, 130, 246, 0.16)',
    paddingHorizontal: 3,
    paddingVertical: 2,
  },
  scopePillCaret: {
    backgroundColor: 'rgba(16, 185, 129, 0.18)',
  },
  scopePillComposing: {
    backgroundColor: 'rgba(245, 158, 11, 0.25)',
  },
  selectionBadgeCaret: {
    color: '#6EE7B7',
  },
  selectionBadgeComposing: {
    color: '#FDE68A',
  },
  btn: {
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnActive: {
    backgroundColor: '#DBEAFE',
  },
  btnDisabled: {
    opacity: 0.45,
  },
  colorBtnInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  colorDot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.2)',
  },
  colorPopover: {
    marginTop: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    borderRadius: 9,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 8,
    elevation: 7,
  },
  swatch: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
