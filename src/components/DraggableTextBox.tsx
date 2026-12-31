import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  TouchableOpacity,
  Platform,
  PanResponder,
  PanResponderGestureState,
} from 'react-native';
import { Trash2, GripHorizontal, Type, Check } from 'lucide-react-native';
import {
  FreeTextBox,
  RichTextStyleSpan,
  TextAlignOption,
  TextFontFamilyId,
} from '../types/note';
import {
  FORMAT_TEXT_COLORS,
  applySpanFormatToRange,
  clampLetterSpacing,
  clampLineHeightMultiplier,
  clampParagraphSpacing,
  cycleFontSize,
  getEffectiveFontFamilyCss,
  getSelectionFormatState,
  normalizeRichSpans,
  spliceTextWithSpans,
  stepFontSize,
} from '../utils/richTextFormatting';
import {
  RichSelectionRange,
  RichTextSurface,
  RichTextSurfaceHandle,
} from './RichTextSurface';
import { FontAndSizePickerPopover } from './FontAndSizePickerPopover';
import { SelectionFormatMiniBar } from './SelectionFormatMiniBar';
import {
  rotateScreenDeltaToLogical,
  snapPointToGridOrGuide,
} from '../utils/pdfMarginExport';

interface DraggableTextBoxProps {
  textBox: FreeTextBox;
  containerWidth: number;
  containerHeight: number;
  zoomScale?: number;
  pageRotationDeg?: number;
  snapGuidesX?: number[];
  snapGuidesY?: number[];
  snapStrength?: 'off' | 'light' | 'strong';
  isSelected: boolean;
  onSelect: (id: string) => void;
  onUpdate: (id: string, updates: Partial<FreeTextBox>, options?: { recordUndo?: boolean }) => void;
  onDelete: (id: string) => void;
}

const preventWebControlBlur =
  Platform.OS === 'web'
    ? ({
        onMouseDown: (e: any) => {
          e.preventDefault();
          e.stopPropagation();
        },
      } as any)
    : {};

export const DraggableTextBox: React.FC<DraggableTextBoxProps> = ({
  textBox,
  containerWidth,
  containerHeight,
  zoomScale = 1,
  pageRotationDeg = 0,
  snapGuidesX,
  snapGuidesY,
  snapStrength = 'light',
  isSelected,
  onSelect,
  onUpdate,
  onDelete,
}) => {
  const [posX, setPosX] = useState(textBox.x || 100);
  const [posY, setPosY] = useState(textBox.y || 100);
  const [text, setText] = useState(textBox.text || '');
  const [spans, setSpans] = useState<RichTextStyleSpan[]>(
    normalizeRichSpans((textBox.text || '').length, textBox.spans)
  );
  const [fontSize, setFontSize] = useState(textBox.fontSize || 16);
  const [fontFamily, setFontFamily] = useState<TextFontFamilyId>(textBox.fontFamily || 'system');
  const [color, setColor] = useState(textBox.color || '#1E293B');
  const [bgColor, setBgColor] = useState(textBox.backgroundColor || 'transparent');
  const [letterSpacing, setLetterSpacing] = useState(clampLetterSpacing(textBox.letterSpacing));
  const [lineHeightMultiplier, setLineHeightMultiplier] = useState(
    clampLineHeightMultiplier(textBox.lineHeightMultiplier ?? 1.4)
  );
  const [paragraphSpacing, setParagraphSpacing] = useState(
    clampParagraphSpacing(textBox.paragraphSpacing ?? 6)
  );
  const [textAlign, setTextAlign] = useState<TextAlignOption>(textBox.textAlign || 'left');
  const [indentLevel, setIndentLevel] = useState<number>(textBox.indentLevel || 0);

  const [showColorPicker, setShowColorPicker] = useState(false);
  const [fontPopoverTab, setFontPopoverTab] = useState<'font' | 'size' | 'spacing' | null>(null);
  const [selectionRange, setSelectionRange] = useState<RichSelectionRange>({
    start: 0,
    end: 0,
    rect: null,
  });

  const surfaceRef = useRef<RichTextSurfaceHandle>(null);

  // Dragging refs for web & native
  const posRef = useRef({ x: posX, y: posY });
  posRef.current = { x: posX, y: posY };

  const layoutBoundsRef = useRef({
    containerWidth,
    containerHeight,
    zoomScale,
    pageRotationDeg,
    snapGuidesX: snapGuidesX || [],
    snapGuidesY: snapGuidesY || [],
    snapStrength,
  });
  layoutBoundsRef.current = {
    containerWidth,
    containerHeight,
    zoomScale,
    pageRotationDeg,
    snapGuidesX: snapGuidesX || [],
    snapGuidesY: snapGuidesY || [],
    snapStrength,
  };

  const dragStartRef = useRef({ x: 0, y: 0 });
  const dragOriginPosRef = useRef({ x: 0, y: 0 });
  const isDraggingRef = useRef(false);

  useEffect(() => {
    setPosX(textBox.x || 100);
    setPosY(textBox.y || 100);
    setText(textBox.text || '');
    setSpans(normalizeRichSpans((textBox.text || '').length, textBox.spans));
    setFontSize(textBox.fontSize || 16);
    setFontFamily(textBox.fontFamily || 'system');
    setColor(textBox.color || '#1E293B');
    setBgColor(textBox.backgroundColor || 'transparent');
    setLetterSpacing(clampLetterSpacing(textBox.letterSpacing));
    setLineHeightMultiplier(clampLineHeightMultiplier(textBox.lineHeightMultiplier ?? 1.4));
    setParagraphSpacing(clampParagraphSpacing(textBox.paragraphSpacing ?? 6));
    setTextAlign(textBox.textAlign || 'left');
    setIndentLevel(textBox.indentLevel || 0);
  }, [textBox]);

  useEffect(() => {
    if (!isSelected) {
      setShowColorPicker(false);
      setFontPopoverTab(null);
      setSelectionRange({ start: 0, end: 0, rect: null });
    }
  }, [isSelected]);

  // PanResponder for drag handling
  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, gesture) => {
        return Math.abs(gesture.dx) > 3 || Math.abs(gesture.dy) > 3;
      },
      onPanResponderGrant: () => {
        dragStartRef.current = { ...posRef.current };
        onSelect(textBox.id);
      },
      onPanResponderMove: (_, gesture: PanResponderGestureState) => {
        const b = layoutBoundsRef.current;
        const delta = rotateScreenDeltaToLogical(
          gesture.dx,
          gesture.dy,
          b.zoomScale,
          b.pageRotationDeg
        );
        const snapped = snapPointToGridOrGuide(
          dragStartRef.current.x + delta.dx,
          dragStartRef.current.y + delta.dy,
          b.snapStrength,
          b.snapGuidesX,
          b.snapGuidesY
        );
        const nextX = Math.max(10, Math.min(b.containerWidth - 120, snapped.x));
        const nextY = Math.max(10, Math.min(b.containerHeight - 60, snapped.y));
        setPosX(nextX);
        setPosY(nextY);
      },
      onPanResponderRelease: () => {
        onUpdate(textBox.id, { x: posRef.current.x, y: posRef.current.y });
      },
    })
  ).current;

  // Web desktop mouse drag handlers (확대·회전 역변환 + 동료 텍스트 상자 기준선 스냅)
  const handleWebDragStart = (e: any) => {
    if (Platform.OS !== 'web') return;
    e.stopPropagation();
    isDraggingRef.current = true;
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
    };
    dragOriginPosRef.current = { ...posRef.current };
    onSelect(textBox.id);

    const onMouseMove = (ev: MouseEvent) => {
      if (!isDraggingRef.current) return;
      const b = layoutBoundsRef.current;
      const delta = rotateScreenDeltaToLogical(
        ev.clientX - dragStartRef.current.x,
        ev.clientY - dragStartRef.current.y,
        b.zoomScale,
        b.pageRotationDeg
      );
      const snapped = snapPointToGridOrGuide(
        dragOriginPosRef.current.x + delta.dx,
        dragOriginPosRef.current.y + delta.dy,
        b.snapStrength,
        b.snapGuidesX,
        b.snapGuidesY
      );
      const nextX = Math.max(10, Math.min(b.containerWidth - 120, snapped.x));
      const nextY = Math.max(10, Math.min(b.containerHeight - 60, snapped.y));
      setPosX(nextX);
      setPosY(nextY);
    };

    const onMouseUp = () => {
      if (isDraggingRef.current) {
        isDraggingRef.current = false;
        onUpdate(textBox.id, { x: posRef.current.x, y: posRef.current.y });
      }
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  const handleTextAndSpansChange = (nextText: string, nextSpans: RichTextStyleSpan[]) => {
    setText(nextText);
    setSpans(nextSpans);
    onUpdate(textBox.id, { text: nextText, spans: nextSpans }, { recordUndo: true });
  };

  const handleCycleFontSize = () => {
    const nextSize = cycleFontSize(fontSize);
    setFontSize(nextSize);
    onUpdate(textBox.id, { fontSize: nextSize }, { recordUndo: true });
  };

  const handleStepFontSize = (dir: -1 | 1) => {
    const nextSize = stepFontSize(fontSize, dir);
    setFontSize(nextSize);
    onUpdate(textBox.id, { fontSize: nextSize }, { recordUndo: true });
  };

  const handleCycleBgColor = () => {
    const nextBg =
      bgColor === 'transparent'
        ? '#FEF08A'
        : bgColor === '#FEF08A'
        ? 'rgba(255, 255, 255, 0.92)'
        : 'transparent';
    setBgColor(nextBg);
    onUpdate(textBox.id, { backgroundColor: nextBg }, { recordUndo: true });
  };

  const handleSelectBoxColor = (selectedColor: string) => {
    setColor(selectedColor);
    setShowColorPicker(false);
    onUpdate(textBox.id, { color: selectedColor }, { recordUndo: true });
  };

  const getActiveSelection = (): { start: number; end: number } => {
    const fromState = selectionRange;
    if (fromState.end > fromState.start) {
      return { start: fromState.start, end: fromState.end };
    }
    const fromRef = surfaceRef.current?.getSelection();
    if (fromRef && fromRef.end > fromRef.start) {
      return { start: fromRef.start, end: fromRef.end };
    }
    return { start: 0, end: 0 };
  };

  const applySelectionFormat = (patch: {
    toggleBold?: boolean;
    toggleUnderline?: boolean;
    color?: string | null;
  }) => {
    const range = getActiveSelection();
    if (range.end <= range.start) return;
    const nextSpans = applySpanFormatToRange(text, spans, range, patch);
    setSpans(nextSpans);
    onUpdate(textBox.id, { spans: nextSpans }, { recordUndo: true });
    surfaceRef.current?.restoreSelection(range);
  };

  const selectedLen = Math.max(0, selectionRange.end - selectionRange.start);
  const selFormatState = getSelectionFormatState(text, spans, selectionRange);

  const lineCount = Math.max(1, (text || '').split('\n').length);
  const autoFitMode = textBox.autoFitMode || 'none';
  const effectiveDisplayFontSize =
    autoFitMode === 'shrink_font' && text.length > 60
      ? Math.max(11, Math.round(fontSize * Math.max(0.72, 60 / Math.max(60, text.length))))
      : fontSize;
  const computedLineHeight = Math.round(effectiveDisplayFontSize * lineHeightMultiplier);
  const computedMinHeight = Math.max(
    computedLineHeight + 12,
    (autoFitMode === 'grow_box' ? lineCount + 1 : lineCount) * computedLineHeight +
      Math.max(0, lineCount - 1) * paragraphSpacing +
      12
  );

  return (
    <View
      style={[
        styles.boxWrapper,
        {
          left: posX,
          top: posY,
          backgroundColor: bgColor,
          borderColor: isSelected ? '#2563EB' : 'transparent',
          borderWidth: isSelected ? 1.5 : 1,
          borderStyle: isSelected ? 'dashed' : 'solid',
        },
      ]}
      onTouchStart={() => onSelect(textBox.id)}
      {...(Platform.OS === 'web'
        ? ({
            'data-textbox-wrapper': 'true',
            onMouseDown: (e: any) => {
              e.stopPropagation();
              onSelect(textBox.id);
            },
            onClick: (e: any) => {
              e.stopPropagation();
              onSelect(textBox.id);
            },
          } as any)
        : {})}
    >
      {/* Selection Control Header Bar */}
      {isSelected && (
        <View style={styles.floatingControlsBar} {...preventWebControlBlur}>
          {/* Drag Handle */}
          <View
            style={styles.dragHandle}
            {...panResponder.panHandlers}
            {...(Platform.OS === 'web' ? ({ onMouseDown: handleWebDragStart } as any) : {})}
          >
            <GripHorizontal size={14} color="#64748B" />
          </View>

          {/* Font Size Step Down (A-) */}
          <TouchableOpacity
            style={styles.pillBtn}
            onPress={() => handleStepFontSize(-1)}
            accessibilityRole="button"
            accessibilityLabel="글자 크기 축소"
            {...preventWebControlBlur}
          >
            <Text style={styles.pillBtnText}>A-</Text>
          </TouchableOpacity>

          {/* Font Size Toggle / Picker */}
          <TouchableOpacity
            style={styles.pillBtn}
            onPress={handleCycleFontSize}
            accessibilityRole="button"
            accessibilityLabel={`글자 크기 ${fontSize}px 변경`}
            {...preventWebControlBlur}
          >
            <Text style={styles.pillBtnText}>{fontSize}px</Text>
          </TouchableOpacity>

          {/* Font Size Step Up (A+) */}
          <TouchableOpacity
            style={styles.pillBtn}
            onPress={() => handleStepFontSize(1)}
            accessibilityRole="button"
            accessibilityLabel="글자 크기 확대"
            {...preventWebControlBlur}
          >
            <Text style={styles.pillBtnText}>A+</Text>
          </TouchableOpacity>

          {/* Font & Size & Spacing Preview Picker */}
          <TouchableOpacity
            style={[styles.pillBtn, fontPopoverTab !== null && styles.pillBtnActive]}
            onPress={() => {
              setShowColorPicker(false);
              setFontPopoverTab((prev) => (prev ? null : 'font'));
            }}
            accessibilityRole="button"
            accessibilityLabel="글꼴 크기 간격 선택 열기"
            {...preventWebControlBlur}
          >
            <Type size={12} color={fontPopoverTab ? '#1D4ED8' : '#334155'} />
          </TouchableOpacity>

          {/* Color Picker Toggle */}
          <TouchableOpacity
            style={styles.pillBtn}
            onPress={() => {
              setFontPopoverTab(null);
              setShowColorPicker((prev) => !prev);
            }}
            accessibilityRole="button"
            accessibilityLabel="텍스트 색상 선택 열기"
            {...preventWebControlBlur}
          >
            <View style={[styles.colorPreviewDot, { backgroundColor: color }]} />
          </TouchableOpacity>

          {/* Background Toggle (Post-it / Transparent) */}
          <TouchableOpacity
            style={styles.pillBtn}
            onPress={handleCycleBgColor}
            accessibilityRole="button"
            accessibilityLabel="텍스트 상자 배경 전환"
            {...preventWebControlBlur}
          >
            <Text style={styles.pillBtnText}>
              {bgColor === 'transparent' ? '투명' : bgColor === '#FEF08A' ? '노랑' : '흰색'}
            </Text>
          </TouchableOpacity>

          {/* Auto-Fit Mode Cycle (101 · 상자 자동 맞춤) */}
          <TouchableOpacity
            style={styles.pillBtn}
            onPress={() => {
              const order: Array<'none' | 'grow_box' | 'shrink_font'> = [
                'none',
                'grow_box',
                'shrink_font',
              ];
              const nextMode = order[(order.indexOf(autoFitMode as any) + 1) % order.length];
              onUpdate(textBox.id, { autoFitMode: nextMode }, { recordUndo: true });
            }}
            accessibilityRole="button"
            accessibilityLabel="텍스트 상자 자동 맞춤 전환"
            {...preventWebControlBlur}
          >
            <Text style={styles.pillBtnText}>
              {autoFitMode === 'grow_box'
                ? '확장'
                : autoFitMode === 'shrink_font'
                ? '축소'
                : '고정'}
            </Text>
          </TouchableOpacity>

          {/* Delete Button */}
          <TouchableOpacity
            style={styles.deleteBtn}
            onPress={() => onDelete(textBox.id)}
            accessibilityRole="button"
            accessibilityLabel="텍스트 상자 삭제"
            {...preventWebControlBlur}
          >
            <Trash2 size={13} color="#EF4444" />
          </TouchableOpacity>
        </View>
      )}

      {/* Selection-only Mini Formatting Bar (굵게 · 밑줄 · 선택 색상 · 글꼴/간격) */}
      {isSelected && selectedLen > 0 && (
        <View style={styles.miniBarAnchor}>
          <SelectionFormatMiniBar
            visible={true}
            isBold={selFormatState.isBold}
            isUnderline={selFormatState.isUnderline}
            activeColor={selFormatState.activeColor}
            selectedLength={selectedLen}
            onToggleBold={() => applySelectionFormat({ toggleBold: true })}
            onToggleUnderline={() => applySelectionFormat({ toggleUnderline: true })}
            onSelectColor={(c) => applySelectionFormat({ color: c })}
            onOpenFontMenu={() => {
              setShowColorPicker(false);
              setFontPopoverTab((prev) => (prev ? null : 'font'));
            }}
          />
        </View>
      )}

      {/* Box Color Picker Popover */}
      {isSelected && showColorPicker && (
        <View style={styles.colorPopover} {...preventWebControlBlur}>
          {FORMAT_TEXT_COLORS.map((c) => (
            <TouchableOpacity
              key={c}
              style={[styles.colorOption, { backgroundColor: c }]}
              onPress={() => handleSelectBoxColor(c)}
              accessibilityRole="button"
              accessibilityLabel={`텍스트 색상 ${c}`}
              {...preventWebControlBlur}
            >
              {color === c && <Check size={11} color="#FFFFFF" strokeWidth={3} />}
            </TouchableOpacity>
          ))}
        </View>
      )}

      {/* Font / Size / Spacing Preview Popover */}
      {isSelected && fontPopoverTab !== null && (
        <View style={styles.fontPopoverAnchor}>
          <FontAndSizePickerPopover
            visible={true}
            compact
            initialTab={fontPopoverTab}
            fontFamily={fontFamily}
            fontSize={fontSize}
            letterSpacing={letterSpacing}
            lineHeightMultiplier={lineHeightMultiplier}
            paragraphSpacing={paragraphSpacing}
            textAlign={textAlign}
            indentLevel={indentLevel}
            onChangeFontFamily={(nextFont) => {
              setFontFamily(nextFont);
              onUpdate(textBox.id, { fontFamily: nextFont }, { recordUndo: true });
            }}
            onChangeFontSize={(nextSize) => {
              setFontSize(nextSize);
              onUpdate(textBox.id, { fontSize: nextSize }, { recordUndo: true });
            }}
            onChangeLetterSpacing={(nextLs) => {
              setLetterSpacing(nextLs);
              onUpdate(textBox.id, { letterSpacing: nextLs }, { recordUndo: true });
            }}
            onChangeLineHeightMultiplier={(nextLh) => {
              setLineHeightMultiplier(nextLh);
              onUpdate(textBox.id, { lineHeightMultiplier: nextLh }, { recordUndo: true });
            }}
            onChangeParagraphSpacing={(nextPs) => {
              setParagraphSpacing(nextPs);
              onUpdate(textBox.id, { paragraphSpacing: nextPs }, { recordUndo: true });
            }}
            onChangeTextAlign={(nextAlign) => {
              setTextAlign(nextAlign);
              onUpdate(textBox.id, { textAlign: nextAlign }, { recordUndo: true });
            }}
            onChangeIndentLevel={(nextIndent) => {
              setIndentLevel(nextIndent);
              onUpdate(textBox.id, { indentLevel: nextIndent }, { recordUndo: true });
            }}
            onClose={() => setFontPopoverTab(null)}
          />
        </View>
      )}

      {/* Main Rich Text Surface (Web DOM) / TextInput (Native & Headless) */}
      {Platform.OS === 'web' &&
      typeof document !== 'undefined' &&
      typeof document.createElement === 'function' ? (
        <RichTextSurface
          ref={surfaceRef}
          value={text}
          spans={spans}
          onChangeTextAndSpans={handleTextAndSpansChange}
          onSelectionChangeRange={(range) => {
            setSelectionRange(range);
          }}
          onFocus={() => onSelect(textBox.id)}
          fontFamily={fontFamily}
          fontSize={effectiveDisplayFontSize}
          color={color}
          letterSpacing={letterSpacing}
          lineHeightMultiplier={lineHeightMultiplier}
          paragraphSpacing={paragraphSpacing}
          textAlign={textAlign}
          indentLevel={indentLevel}
          minHeight={computedMinHeight}
          placeholder="텍스트 입력..."
          placeholderTextColor="#94A3B8"
          autoFocus={isSelected && text === ''}
          accessibilityLabel="PDF 텍스트 상자 입력"
          style={styles.textInput}
        />
      ) : (
        <TextInput
          style={[
            styles.textInput,
            {
              fontSize: effectiveDisplayFontSize,
              fontFamily: getEffectiveFontFamilyCss(fontFamily),
              color,
              lineHeight: computedLineHeight,
              letterSpacing,
              textAlign,
              minHeight: computedMinHeight,
              fontWeight: '500',
              outlineStyle: 'none' as any,
            },
          ]}
          value={text}
          onChangeText={(val) => {
            const nextSpans = spliceTextWithSpans(text, val, spans);
            handleTextAndSpansChange(val, nextSpans);
          }}
          onSelectionChange={(e) => {
            const sel = e.nativeEvent.selection;
            setSelectionRange({
              start: Math.min(sel.start, sel.end),
              end: Math.max(sel.start, sel.end),
              rect: null,
            });
          }}
          onFocus={() => onSelect(textBox.id)}
          placeholder="텍스트 입력..."
          placeholderTextColor="#94A3B8"
          multiline
          autoFocus={isSelected && text === ''}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  boxWrapper: {
    position: 'absolute',
    minWidth: 168,
    maxWidth: 440,
    borderRadius: 8,
    padding: 6,
    zIndex: 40,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 5,
    elevation: 3,
  },
  floatingControlsBar: {
    position: 'absolute',
    top: -36,
    left: 0,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 4,
    zIndex: 50,
    gap: 4,
  },
  miniBarAnchor: {
    position: 'absolute',
    top: -76,
    left: 0,
    zIndex: 75,
  },
  fontPopoverAnchor: {
    position: 'absolute',
    top: '100%',
    marginTop: 6,
    left: 0,
    zIndex: 85,
  },
  dragHandle: {
    paddingHorizontal: 4,
    paddingVertical: 2,
    ...Platform.select({
      web: {
        cursor: 'grab' as any,
      },
    }),
  },
  pillBtn: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    backgroundColor: '#F1F5F9',
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillBtnActive: {
    backgroundColor: '#DBEAFE',
  },
  pillBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#334155',
  },
  colorPreviewDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.15)',
  },
  deleteBtn: {
    padding: 3,
    marginLeft: 2,
  },
  colorPopover: {
    position: 'absolute',
    top: -70,
    left: 30,
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    padding: 6,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 6,
    elevation: 6,
    zIndex: 60,
    gap: 6,
  },
  colorOption: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textInput: {
    padding: 2,
    margin: 0,
  },
});
