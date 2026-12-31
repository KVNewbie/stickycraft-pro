import React from 'react';
import {
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  ArrowRight,
  BarChart2,
  BoxSelect,
  Check,
  Compass,
  Eraser,
  Hand,
  Highlighter,
  Lock,
  PenTool,
  RefreshCw,
  Sliders,
  Undo2,
  Unlock,
  X,
} from 'lucide-react-native';
import {
  getToolDisplayLabel,
  getViewportCategory,
  RadialTriggerMode,
  ToolbarComparisonState,
  ToolbarHandedness,
  ToolbarLayoutMode,
  WorkspaceToolId,
} from '../utils/toolbarMetrics';
import { PenFavoriteSlot } from '../utils/penToolPrefs';

export interface RadialPenQuickMenuProps {
  visible: boolean;
  isExpanded: boolean;
  onToggleExpand: () => void;
  onCloseWheel: () => void;
  activeTool: WorkspaceToolId;
  preferredPenTool: 'fountain' | 'pen';
  strokeColor: string;
  strokeWidth: number;
  recentTools: [WorkspaceToolId, WorkspaceToolId];
  isToolLocked: boolean;
  onToggleToolLock: () => void;
  handedness: ToolbarHandedness;
  radialTriggerMode: RadialTriggerMode;
  longPressRadialEnabled: boolean;
  currentPage: number;
  totalPages: number;
  canUndo: boolean;
  onSelectTool: (tool: WorkspaceToolId, source?: 'radial' | 'recent_swap') => void;
  onSwapRecentTool: () => void;
  onNextPage: () => void;
  onUndo: () => void;
  onSwitchToFixed: () => void;
  onOpenComparisonSettings: () => void;
  favoritePens?: PenFavoriteSlot[];
  activeSlotId?: string | null;
  isSlotModified?: boolean;
  onSelectFavoriteSlot?: (slotId: string) => void;
  onSaveCurrentToSlot?: () => void;
  onOpenColorPicker?: () => void;
  onOpenThicknessPicker?: () => void;
  onToggleEraser?: () => void;
  eraserMode?: 'stroke' | 'standard';
  eraserRadius?: number;
  eraseHighlighterOnly?: boolean;
  onToggleEraseHighlighterOnly?: () => void;
  onCycleEraserMode?: () => void;
  onSelectEraserRadius?: (radius: number) => void;
  onExitEraserToLastPen?: () => void;
  lastPenLabel?: string;
  showSelectionTool?: boolean;
  onContainerLayout?: (width: number, height: number) => void;
  insetRight?: number;
  insetBottom?: number;
}

export const RadialPenQuickMenu: React.FC<RadialPenQuickMenuProps> = ({
  visible,
  isExpanded,
  onToggleExpand,
  onCloseWheel,
  activeTool,
  preferredPenTool,
  strokeColor,
  strokeWidth,
  recentTools,
  isToolLocked,
  onToggleToolLock,
  handedness,
  radialTriggerMode,
  longPressRadialEnabled,
  currentPage,
  totalPages,
  canUndo,
  onSelectTool,
  onSwapRecentTool,
  onNextPage,
  onUndo,
  onSwitchToFixed,
  onOpenComparisonSettings,
  favoritePens,
  activeSlotId,
  isSlotModified,
  onSelectFavoriteSlot,
  onSaveCurrentToSlot,
  onOpenColorPicker,
  onOpenThicknessPicker,
  onToggleEraser,
  eraserMode = 'stroke',
  eraserRadius = 28,
  eraseHighlighterOnly = false,
  onToggleEraseHighlighterOnly,
  onCycleEraserMode,
  onSelectEraserRadius,
  onExitEraserToLastPen,
  lastPenLabel,
  showSelectionTool = true,
  onContainerLayout,
  insetRight,
  insetBottom,
}) => {
  if (!visible) return null;

  const isLeft = handedness === 'left';
  const alternateTool = recentTools[1] !== activeTool ? recentTools[1] : recentTools[0];
  const activeLabel = getToolDisplayLabel(activeTool);
  const altLabel = getToolDisplayLabel(alternateTool);
  const isPenActive = activeTool === 'fountain' || activeTool === 'pen';
  const isHighlighterActive = activeTool === 'highlighter';
  const isSelectActive = activeTool === 'lasso';
  const isEraserActive = activeTool === 'eraser';

  const swatchThickness = Math.max(
    2,
    Math.min(12, activeTool === 'highlighter' ? Math.round(strokeWidth * 0.32) : strokeWidth)
  );

  return (
    <View
      pointerEvents="box-none"
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        if (onContainerLayout && width > 0 && height > 0) {
          onContainerLayout(width, height);
        }
      }}
      style={[
        styles.wrapper,
        { bottom: insetBottom ?? 16 },
        isLeft
          ? { left: 14, alignItems: 'flex-start' }
          : { right: insetRight ?? 14, alignItems: 'flex-end' },
      ]}
    >
      {/* 4방위 원형 빠른 도구 메뉴 + 즐겨찾기 슬롯 3개 + 색상/굵기(또는 지우개 범위/크기) */}
      {isExpanded && (
        <View style={{ alignItems: isLeft ? 'flex-start' : 'flex-end', gap: 6 }}>
          {favoritePens && favoritePens.length > 0 && onSelectFavoriteSlot && (
            <View style={styles.radialFavRow} testID="radial-favorite-slots-row">
              {favoritePens.map((slot) => {
                const isSelected = activeSlotId === slot.id && !isEraserActive;
                return (
                  <TouchableOpacity
                    key={slot.id}
                    testID={`radial-fav-${slot.id}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                    accessibilityLabel={`${slot.label} 즐겨찾기 (${slot.width}px)`}
                    style={[styles.radialFavChip, isSelected && styles.radialFavChipActive]}
                    onPress={() => {
                      onSelectFavoriteSlot(slot.id);
                      onCloseWheel();
                    }}
                  >
                    <View
                      style={[
                        styles.activeColorDot,
                        { backgroundColor: slot.color, borderColor: '#FFFFFF' },
                      ]}
                    />
                    <Text
                      style={[
                        styles.radialFavChipText,
                        isSelected && styles.radialFavChipTextActive,
                      ]}
                      numberOfLines={1}
                    >
                      {slot.label} · {slot.width}px
                      {isSelected && isSlotModified ? '*' : ''}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          <View style={styles.wheelBox} testID="radial-wheel-container">
            {/* 위쪽: 선택(올가미/박스) */}
            {showSelectionTool && (
              <TouchableOpacity
                testID="radial-btn-top-select"
                accessibilityRole="button"
                accessibilityState={{ selected: isSelectActive }}
                accessibilityLabel="원형 위쪽 선택 도구"
                style={[
                  styles.cardinalBtn,
                  styles.topPos,
                  isSelectActive && styles.cardinalBtnActiveBlue,
                ]}
                onPress={() => {
                  onSelectTool('lasso', 'radial');
                  onCloseWheel();
                }}
              >
                <BoxSelect size={15} color={isSelectActive ? '#FFFFFF' : '#2563EB'} />
                <Text style={[styles.cardinalLabel, isSelectActive && styles.cardinalLabelActive]}>
                  선택
                </Text>
              </TouchableOpacity>
            )}

            {/* 왼쪽: 펜 (만년필/펜) */}
            <TouchableOpacity
              testID="radial-btn-left-pen"
              accessibilityRole="button"
              accessibilityState={{ selected: isPenActive }}
              accessibilityLabel="원형 왼쪽 펜 도구"
              style={[
                styles.cardinalBtn,
                styles.leftPos,
                isPenActive && styles.cardinalBtnActiveBlue,
              ]}
              onPress={() => {
                onSelectTool(preferredPenTool, 'radial');
                onCloseWheel();
              }}
            >
              <PenTool size={15} color={isPenActive ? '#FFFFFF' : '#1E293B'} />
              <Text style={[styles.cardinalLabel, isPenActive && styles.cardinalLabelActive]}>
                펜
              </Text>
            </TouchableOpacity>

            {/* 중앙: 현재 도구 표시 + 잉크 견본 + 닫기 */}
            <TouchableOpacity
              testID="radial-wheel-center-close"
              accessibilityRole="button"
              accessibilityLabel="원형 메뉴 닫기"
              style={styles.centerBadgeBtn}
              onPress={onCloseWheel}
            >
              <View
                style={[
                  styles.inkSwatchPreview,
                  {
                    backgroundColor: isEraserActive ? '#FCA5A5' : strokeColor,
                    height: isEraserActive ? 4 : swatchThickness,
                    opacity: isHighlighterActive ? 0.5 : 1,
                  },
                ]}
              />
              <Text style={styles.centerToolName} numberOfLines={1}>
                {activeLabel}
              </Text>
              <Text style={styles.centerStrokeText} numberOfLines={1}>
                {isEraserActive
                  ? `${eraserMode === 'standard' ? '부분' : '획'}${eraseHighlighterOnly ? '·형광' : ''} ${eraserRadius}px`
                  : `${strokeWidth}px`}
              </Text>
            </TouchableOpacity>

            {/* 오른쪽: 형광펜 */}
            <TouchableOpacity
              testID="radial-btn-right-highlighter"
              accessibilityRole="button"
              accessibilityState={{ selected: isHighlighterActive }}
              accessibilityLabel="원형 오른쪽 형광펜 도구"
              style={[
                styles.cardinalBtn,
                styles.rightPos,
                isHighlighterActive && styles.cardinalBtnActiveAmber,
              ]}
              onPress={() => {
                onSelectTool('highlighter', 'radial');
                onCloseWheel();
              }}
            >
              <Highlighter size={15} color={isHighlighterActive ? '#FFFFFF' : '#D97706'} />
              <Text style={[styles.cardinalLabel, isHighlighterActive && styles.cardinalLabelActive]}>
                형광펜
              </Text>
            </TouchableOpacity>

            {/* 아래쪽: 지우개 (다시 누르면 직전 펜 복원) */}
            <TouchableOpacity
              testID="radial-btn-bottom-eraser"
              accessibilityRole="button"
              accessibilityState={{ selected: isEraserActive }}
              accessibilityLabel="원형 아래쪽 지우개 도구"
              style={[
                styles.cardinalBtn,
                styles.bottomPos,
                isEraserActive && styles.cardinalBtnActiveRed,
              ]}
              onPress={() => {
                if (onToggleEraser) onToggleEraser();
                else onSelectTool('eraser', 'radial');
                onCloseWheel();
              }}
            >
              <Eraser size={15} color={isEraserActive ? '#FFFFFF' : '#DC2626'} />
              <Text style={[styles.cardinalLabel, isEraserActive && styles.cardinalLabelActive]}>
                {eraseHighlighterOnly ? '형광지움' : '지우개'}
              </Text>
            </TouchableOpacity>
          </View>

          {isEraserActive ? (
            <View style={[styles.radialAttrRow, { flexWrap: 'wrap' }]} testID="radial-eraser-controls-row">
              {onCycleEraserMode && (
                <TouchableOpacity
                  testID="radial-eraser-mode-btn"
                  accessibilityRole="button"
                  accessibilityLabel="지우기 방식 전환"
                  style={styles.radialAttrBtn}
                  onPress={onCycleEraserMode}
                >
                  <Text style={styles.radialAttrText}>
                    방식: {eraserMode === 'stroke' ? '획 전체' : '부분'}
                  </Text>
                </TouchableOpacity>
              )}
              {onToggleEraseHighlighterOnly && (
                <TouchableOpacity
                  testID="radial-eraser-highlighter-only-btn"
                  accessibilityRole="button"
                  accessibilityState={{ checked: eraseHighlighterOnly }}
                  accessibilityLabel="형광펜만 지우기 전환"
                  style={[
                    styles.radialAttrBtn,
                    eraseHighlighterOnly && { backgroundColor: '#FEF3C7', borderColor: '#F59E0B' },
                  ]}
                  onPress={onToggleEraseHighlighterOnly}
                >
                  <Text
                    style={[
                      styles.radialAttrText,
                      eraseHighlighterOnly && { color: '#92400E' },
                    ]}
                  >
                    형광만 {eraseHighlighterOnly ? 'ON' : 'OFF'}
                  </Text>
                </TouchableOpacity>
              )}
              {onSelectEraserRadius &&
                [14, 28, 42].map((rad) => (
                  <TouchableOpacity
                    key={`r_er_${rad}`}
                    testID={`radial-eraser-size-${rad}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: eraserRadius === rad }}
                    accessibilityLabel={`지우개 크기 ${rad}px`}
                    style={[
                      styles.radialAttrBtn,
                      eraserRadius === rad && { backgroundColor: '#FEE2E2', borderColor: '#EF4444' },
                    ]}
                    onPress={() => onSelectEraserRadius(rad)}
                  >
                    <Text
                      style={[
                        styles.radialAttrText,
                        eraserRadius === rad && { color: '#B91C1C' },
                      ]}
                    >
                      {rad}px
                    </Text>
                  </TouchableOpacity>
                ))}
              {onExitEraserToLastPen && (
                <TouchableOpacity
                  testID="radial-return-prev-pen-btn"
                  accessibilityRole="button"
                  accessibilityLabel="직전 펜으로 복귀"
                  style={styles.radialSaveSlotBtn}
                  onPress={() => {
                    onExitEraserToLastPen();
                    onCloseWheel();
                  }}
                >
                  <Text style={styles.radialSaveSlotText}>
                    ↩ {lastPenLabel || '직전 펜 복귀'}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          ) : (
            (onOpenColorPicker || onOpenThicknessPicker) && (
              <View style={styles.radialAttrRow}>
                {onOpenColorPicker && (
                  <TouchableOpacity
                    testID="radial-color-picker-btn"
                    accessibilityRole="button"
                    accessibilityLabel={`색상 선택 (${strokeColor})`}
                    style={styles.radialAttrBtn}
                    onPress={onOpenColorPicker}
                  >
                    <View
                      style={[
                        styles.activeColorDot,
                        { backgroundColor: strokeColor, borderColor: '#CBD5E1' },
                      ]}
                    />
                    <Text style={styles.radialAttrText}>색상</Text>
                  </TouchableOpacity>
                )}
                {onOpenThicknessPicker && (
                  <TouchableOpacity
                    testID="radial-thickness-picker-btn"
                    accessibilityRole="button"
                    accessibilityLabel={`굵기 선택 (${strokeWidth}px)`}
                    style={styles.radialAttrBtn}
                    onPress={onOpenThicknessPicker}
                  >
                    <View
                      style={{
                        width: 14,
                        height: Math.max(2, Math.min(8, Math.round(strokeWidth * 0.45))),
                        borderRadius: 4,
                        backgroundColor: '#0F172A',
                      }}
                    />
                    <Text style={styles.radialAttrText}>굵기 {strokeWidth}px</Text>
                  </TouchableOpacity>
                )}
                {isSlotModified && onSaveCurrentToSlot && (
                  <TouchableOpacity
                    testID="radial-save-slot-btn"
                    accessibilityRole="button"
                    accessibilityLabel="임시 변경 슬롯에 저장"
                    style={styles.radialSaveSlotBtn}
                    onPress={onSaveCurrentToSlot}
                  >
                    <Check size={11} color="#FFFFFF" />
                    <Text style={styles.radialSaveSlotText}>임시 변경 · 슬롯에 저장</Text>
                  </TouchableOpacity>
                )}
              </View>
            )
          )}
        </View>
      )}

      {/* 한 손 썸 영역 빠른 액션 묶음 (손잡이 방향에 맞춰 좌/우 자동 반전) */}
      <View
        style={[
          styles.actionRow,
          isLeft ? { flexDirection: 'row' } : { flexDirection: 'row-reverse' },
        ]}
      >
        {/* 메인 원형 메뉴 호출 버튼 (화면 버튼 또는 펜 버튼) */}
        <TouchableOpacity
          testID="radial-trigger-btn"
          accessibilityRole="button"
          accessibilityState={{ expanded: isExpanded }}
          accessibilityLabel={
            radialTriggerMode === 'pen_button'
              ? '펜 버튼으로 원형 도구 메뉴 열기'
              : '화면 버튼으로 원형 도구 메뉴 열기'
          }
          style={[
            styles.mainTriggerBtn,
            isExpanded && styles.mainTriggerBtnExpanded,
            isEraserActive && !isExpanded && { backgroundColor: '#991B1B' },
          ]}
          onPress={onToggleExpand}
          onLongPress={() => {
            if (longPressRadialEnabled && !isExpanded) {
              onToggleExpand();
            }
          }}
        >
          <Compass size={15} color="#FFFFFF" />
          <View>
            <Text style={styles.mainTriggerTitle}>
              {isEraserActive
                ? `${activeLabel} (${eraserMode === 'standard' ? '부분' : '획 전체'}${eraseHighlighterOnly ? ' · 형광만' : ''} · ${eraserRadius}px)`
                : `${activeLabel} · ${strokeWidth}px`}
            </Text>
            <Text style={styles.mainTriggerSub}>
              {isExpanded
                ? '닫기'
                : isEraserActive
                ? '범위·크기 · 탭해 열기'
                : isSlotModified
                ? '임시 변경됨 · 원형메뉴'
                : radialTriggerMode === 'pen_button'
                ? '펜 버튼 원형메뉴'
                : '원형 도구 열기'}
            </Text>
          </View>
          <View
            style={[
              styles.activeColorDot,
              {
                backgroundColor: isEraserActive ? '#FCA5A5' : strokeColor,
                opacity: isHighlighterActive ? 0.6 : 1,
              },
            ]}
          />
        </TouchableOpacity>

        {/* 최근 두 도구 원터치 전환 */}
        <TouchableOpacity
          testID="radial-recent-swap-btn"
          accessibilityRole="button"
          accessibilityLabel={`최근 도구(${altLabel})로 전환`}
          style={styles.compactChipBtn}
          onPress={onSwapRecentTool}
        >
          <RefreshCw size={12} color="#2563EB" />
          <Text style={styles.compactChipText}>{altLabel}</Text>
        </TouchableOpacity>

        {/* 다음 쪽 한 손 이동 */}
        <TouchableOpacity
          testID="radial-next-page-btn"
          accessibilityRole="button"
          accessibilityLabel="다음 쪽으로 이동"
          disabled={currentPage >= totalPages}
          style={[
            styles.compactChipBtn,
            currentPage >= totalPages && { opacity: 0.45 },
          ]}
          onPress={onNextPage}
        >
          <Text style={styles.compactChipText}>
            {currentPage}/{totalPages}
          </Text>
          <ArrowRight size={12} color="#0F172A" />
        </TouchableOpacity>

        {/* 실행 취소 */}
        <TouchableOpacity
          testID="radial-undo-btn"
          accessibilityRole="button"
          accessibilityLabel="직전 필기 취소"
          disabled={!canUndo}
          style={[styles.iconChipBtn, !canUndo && { opacity: 0.4 }]}
          onPress={onUndo}
        >
          <Undo2 size={13} color="#334155" />
        </TouchableOpacity>

        {/* 탐색 손바닥 빠른 전환 */}
        <TouchableOpacity
          testID="radial-hand-btn"
          accessibilityRole="button"
          accessibilityState={{ selected: activeTool === 'hand' }}
          accessibilityLabel="탐색 모드"
          style={[
            styles.iconChipBtn,
            activeTool === 'hand' && { backgroundColor: '#DCFCE7', borderColor: '#16A34A' },
          ]}
          onPress={() => {
            onSelectTool('hand', 'radial');
            onCloseWheel();
          }}
        >
          <Hand size={13} color={activeTool === 'hand' ? '#15803D' : '#334155'} />
        </TouchableOpacity>

        {/* 도구 잠금 */}
        <TouchableOpacity
          testID="radial-lock-btn"
          accessibilityRole="button"
          accessibilityState={{ checked: isToolLocked }}
          accessibilityLabel={isToolLocked ? '도구 잠금 해제' : '도구 잠금'}
          style={[
            styles.iconChipBtn,
            isToolLocked && { backgroundColor: '#FEF3C7', borderColor: '#F59E0B' },
          ]}
          onPress={onToggleToolLock}
        >
          {isToolLocked ? (
            <Lock size={13} color="#B45309" />
          ) : (
            <Unlock size={13} color="#64748B" />
          )}
        </TouchableOpacity>

        {/* 배치/비교 & 고정 막대 전환 */}
        <TouchableOpacity
          testID="radial-settings-btn"
          accessibilityRole="button"
          accessibilityLabel="도구 배치 및 비교 열기"
          style={styles.iconChipBtn}
          onPress={onOpenComparisonSettings}
        >
          <Sliders size={13} color="#4F46E5" />
        </TouchableOpacity>

        <TouchableOpacity
          testID="radial-to-fixed-btn"
          accessibilityRole="button"
          accessibilityLabel="고정 막대로 전환"
          style={[styles.compactChipBtn, { backgroundColor: '#F1F5F9' }]}
          onPress={onSwitchToFixed}
        >
          <Text style={[styles.compactChipText, { color: '#334155' }]}>고정막대</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

export interface ToolbarLayoutComparisonPanelProps {
  visible: boolean;
  onClose: () => void;
  toolbarMode: ToolbarLayoutMode;
  onChangeToolbarMode: (mode: ToolbarLayoutMode) => void;
  handedness: ToolbarHandedness;
  onChangeHandedness: (h: ToolbarHandedness) => void;
  radialTriggerMode: RadialTriggerMode;
  onChangeRadialTriggerMode: (mode: RadialTriggerMode) => void;
  longPressRadialEnabled: boolean;
  onToggleLongPressRadial: () => void;
  metrics: ToolbarComparisonState;
  viewportWidth: number;
  viewportHeight: number;
  stylusOnlyMode?: boolean;
  onToggleStylusOnly?: () => void;
}

export const ToolbarLayoutComparisonPanel: React.FC<ToolbarLayoutComparisonPanelProps> = ({
  visible,
  onClose,
  toolbarMode,
  onChangeToolbarMode,
  handedness,
  onChangeHandedness,
  radialTriggerMode,
  onChangeRadialTriggerMode,
  longPressRadialEnabled,
  onToggleLongPressRadial,
  metrics,
  viewportWidth,
  viewportHeight,
  stylusOnlyMode = false,
  onToggleStylusOnly,
}) => {
  const [padDetectedKind, setPadDetectedKind] = React.useState<'none' | 'pen' | 'touch' | 'mouse'>('none');
  const [padEventCount, setPadEventCount] = React.useState(0);
  if (!visible) return null;
  const vpCategory = getViewportCategory(viewportWidth);

  const handleTestPadInput = (rawKind: string) => {
    const norm: 'pen' | 'touch' | 'mouse' =
      rawKind === 'pen' ? 'pen' : rawKind === 'touch' ? 'touch' : 'mouse';
    setPadDetectedKind(norm);
    setPadEventCount((c) => c + 1);
  };

  return (
    <View style={styles.compareCard} testID="toolbar-comparison-card">
      <View style={styles.compareHeader}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <BarChart2 size={15} color="#2563EB" />
          <Text style={styles.compareTitle}>필기 도구 배치 · 원형 메뉴 비교</Text>
        </View>
        <TouchableOpacity
          testID="toolbar-comparison-close"
          accessibilityRole="button"
          accessibilityLabel="도구 배치 비교 창 닫기"
          onPress={onClose}
        >
          <X size={16} color="#64748B" />
        </TouchableOpacity>
      </View>

      <View style={styles.compareSectionRow}>
        <Text style={styles.compareLabel}>도구 배치</Text>
        <View style={styles.segmentRow}>
          <TouchableOpacity
            testID="toolbar-mode-fixed"
            accessibilityRole="button"
            accessibilityState={{ selected: toolbarMode === 'fixed' }}
            style={[styles.segmentBtn, toolbarMode === 'fixed' && styles.segmentBtnActive]}
            onPress={() => onChangeToolbarMode('fixed')}
          >
            <Text style={[styles.segmentText, toolbarMode === 'fixed' && styles.segmentTextActive]}>
              고정 막대 (기본)
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            testID="toolbar-mode-radial"
            accessibilityRole="button"
            accessibilityState={{ selected: toolbarMode === 'radial' }}
            style={[styles.segmentBtn, toolbarMode === 'radial' && styles.segmentBtnActive]}
            onPress={() => onChangeToolbarMode('radial')}
          >
            <Text style={[styles.segmentText, toolbarMode === 'radial' && styles.segmentTextActive]}>
              원형 메뉴
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.compareSectionRow}>
        <Text style={styles.compareLabel}>손잡이 위치</Text>
        <View style={styles.segmentRow}>
          <TouchableOpacity
            testID="toolbar-handedness-left"
            accessibilityRole="button"
            accessibilityState={{ selected: handedness === 'left' }}
            style={[styles.segmentBtn, handedness === 'left' && styles.segmentBtnActive]}
            onPress={() => onChangeHandedness('left')}
          >
            <Text style={[styles.segmentText, handedness === 'left' && styles.segmentTextActive]}>
              왼손 배치
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            testID="toolbar-handedness-right"
            accessibilityRole="button"
            accessibilityState={{ selected: handedness === 'right' }}
            style={[styles.segmentBtn, handedness === 'right' && styles.segmentBtnActive]}
            onPress={() => onChangeHandedness('right')}
          >
            <Text style={[styles.segmentText, handedness === 'right' && styles.segmentTextActive]}>
              오른손 배치
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.compareSectionRow}>
        <Text style={styles.compareLabel}>원형 호출</Text>
        <View style={styles.segmentRow}>
          <TouchableOpacity
            testID="radial-trigger-screen-btn"
            accessibilityRole="button"
            accessibilityState={{ selected: radialTriggerMode === 'screen_button' }}
            style={[
              styles.segmentBtn,
              radialTriggerMode === 'screen_button' && styles.segmentBtnActive,
            ]}
            onPress={() => onChangeRadialTriggerMode('screen_button')}
          >
            <Text
              style={[
                styles.segmentText,
                radialTriggerMode === 'screen_button' && styles.segmentTextActive,
              ]}
            >
              화면 버튼
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            testID="radial-trigger-pen-btn"
            accessibilityRole="button"
            accessibilityState={{ selected: radialTriggerMode === 'pen_button' }}
            style={[
              styles.segmentBtn,
              radialTriggerMode === 'pen_button' && styles.segmentBtnActive,
            ]}
            onPress={() => onChangeRadialTriggerMode('pen_button')}
          >
            <Text
              style={[
                styles.segmentText,
                radialTriggerMode === 'pen_button' && styles.segmentTextActive,
              ]}
            >
              펜 버튼
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            testID="radial-longpress-toggle"
            accessibilityRole="button"
            accessibilityState={{ checked: longPressRadialEnabled }}
            style={[styles.segmentBtn, longPressRadialEnabled && styles.segmentBtnActiveGreen]}
            onPress={onToggleLongPressRadial}
          >
            {longPressRadialEnabled && <Check size={11} color="#15803D" />}
            <Text
              style={[
                styles.segmentText,
                longPressRadialEnabled && { color: '#15803D', fontWeight: '800' },
              ]}
            >
              길게 누르기 {longPressRadialEnabled ? 'ON' : 'OFF'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* 실측 전환 속도 · 화면 가림률 · 오조작 비교 테이블 */}
      <View style={styles.metricsBox}>
        <Text style={styles.metricsSubtitle}>
          화면 ({Math.round(viewportWidth)}×{Math.round(viewportHeight)} ·{' '}
          {vpCategory === 'tablet' ? '태블릿' : '좁은 화면'}) 실측 비교
        </Text>
        <View style={styles.metricsTable}>
          <View style={[styles.metricsRow, styles.metricsHeaderRow]}>
            <Text style={[styles.metricsCell, styles.metricsHeaderText, { flex: 1.2 }]}>방식</Text>
            <Text style={[styles.metricsCell, styles.metricsHeaderText]}>전환</Text>
            <Text style={[styles.metricsCell, styles.metricsHeaderText]}>평균속도</Text>
            <Text style={[styles.metricsCell, styles.metricsHeaderText]}>가림률</Text>
            <Text style={[styles.metricsCell, styles.metricsHeaderText]}>오조작</Text>
            <Text style={[styles.metricsCell, styles.metricsHeaderText]}>흐름완료</Text>
          </View>
          {(['fixed', 'radial'] as const).map((mKey) => {
            const agg = metrics[mKey];
            const isCur = toolbarMode === mKey;
            return (
              <View
                key={mKey}
                testID={`metrics-row-${mKey}`}
                style={[styles.metricsRow, isCur && { backgroundColor: '#EFF6FF' }]}
              >
                <Text style={[styles.metricsCell, { flex: 1.2, fontWeight: '700', color: '#0F172A' }]}>
                  {mKey === 'fixed' ? '고정 막대' : '원형 메뉴'}
                </Text>
                <Text style={styles.metricsCell}>{agg.switchCount}회</Text>
                <Text style={styles.metricsCell}>{agg.avgSwitchMs}ms</Text>
                <Text style={styles.metricsCell}>{agg.occlusionPercent.toFixed(1)}%</Text>
                <Text style={styles.metricsCell}>{agg.misclickCount}회</Text>
                <Text style={styles.metricsCell}>
                  {agg.workflowCompletions > 0
                    ? `${agg.workflowCompletions}회(${agg.lastWorkflowDurationMs ?? 0}ms)`
                    : '0회'}
                </Text>
              </View>
            );
          })}
        </View>
        <Text style={styles.metricsHint}>
          ※ 기준 작업: 필기(펜) → 강조(형광펜) → 지우기(지우개) → 다음 쪽 이동
        </Text>
      </View>

      {/* 스타일러스 / 손가락 / 제스처 테스트 패드 */}
      <View style={styles.testPadContainer}>
        <View style={styles.compareSectionRow}>
          <Text style={styles.compareLabel}>입력 테스트</Text>
          <View style={styles.segmentRow}>
            {onToggleStylusOnly && (
              <TouchableOpacity
                testID="settings-stylus-mode-toggle"
                accessibilityRole="button"
                accessibilityState={{ selected: stylusOnlyMode }}
                style={[styles.segmentBtn, stylusOnlyMode && styles.segmentBtnActive]}
                onPress={onToggleStylusOnly}
              >
                <Text style={[styles.segmentText, stylusOnlyMode && styles.segmentTextActive]}>
                  {stylusOnlyMode ? '펜=필기 · 손=이동' : '터치 겸용 (1손가락=필기)'}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
        <View
          testID="stylus-gesture-test-pad"
          style={styles.testPadBox}
          onTouchStart={() => handleTestPadInput('touch')}
          onStartShouldSetResponder={() => true}
          onResponderGrant={() => handleTestPadInput('touch')}
          {...(Platform.OS === 'web'
            ? ({
                onPointerDown: (e: any) =>
                  handleTestPadInput(e?.pointerType || e?.nativeEvent?.pointerType || 'mouse'),
              } as any)
            : {})}
        >
          <Text style={styles.testPadTitle}>
            여기를 펜·손가락·마우스로 터치해 인식 테스트 ({padEventCount}회)
          </Text>
          <Text style={styles.testPadStatus}>
            {padDetectedKind === 'none'
              ? `현재 모드: ${stylusOnlyMode ? '펜 전용 (손가락은 화면 이동)' : '터치 겸용 (1손가락 필기 · 2손가락 이동/확대)'}`
              : padDetectedKind === 'pen'
              ? '감지됨: 스타일러스 펜 → 필기 입력으로 동작합니다'
              : padDetectedKind === 'touch'
              ? stylusOnlyMode
                ? '감지됨: 손가락 터치 → 전용 펜 모드에서 화면 이동으로 동작합니다'
                : '감지됨: 손가락 터치 → 1손가락 필기 / 2손가락 이동·확대'
              : '감지됨: 마우스 → 선택한 도구로 입력됩니다'}
          </Text>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    bottom: 16,
    zIndex: 60,
    gap: 10,
    maxWidth: '94%',
  },
  wheelBox: {
    width: 196,
    height: 196,
    borderRadius: 98,
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    position: 'relative',
    ...Platform.select({
      web: {
        boxShadow: '0 10px 28px rgba(15, 23, 42, 0.22)',
      },
      ios: {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.2,
        shadowRadius: 14,
      },
      android: {
        elevation: 10,
      },
    }),
  },
  cardinalBtn: {
    position: 'absolute',
    width: 60,
    height: 52,
    borderRadius: 16,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    ...Platform.select({
      web: { cursor: 'pointer' },
    }),
  },
  topPos: { top: 8, left: 68 },
  bottomPos: { bottom: 8, left: 68 },
  leftPos: { left: 8, top: 72 },
  rightPos: { right: 8, top: 72 },
  cardinalBtnActiveBlue: {
    backgroundColor: '#2563EB',
    borderColor: '#1D4ED8',
  },
  cardinalBtnActiveAmber: {
    backgroundColor: '#D97706',
    borderColor: '#B45309',
  },
  cardinalBtnActiveRed: {
    backgroundColor: '#DC2626',
    borderColor: '#B91C1C',
  },
  cardinalLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#334155',
  },
  cardinalLabelActive: {
    color: '#FFFFFF',
  },
  centerBadgeBtn: {
    position: 'absolute',
    left: 65,
    top: 65,
    width: 66,
    height: 66,
    borderRadius: 33,
    backgroundColor: '#0F172A',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    ...Platform.select({
      web: { cursor: 'pointer' },
    }),
  },
  inkSwatchPreview: {
    width: 28,
    borderRadius: 6,
    marginBottom: 3,
  },
  centerToolName: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '800',
  },
  centerStrokeText: {
    color: '#94A3B8',
    fontSize: 9.5,
    fontWeight: '700',
  },
  actionRow: {
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    borderRadius: 24,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    ...Platform.select({
      web: { boxShadow: '0 6px 20px rgba(15, 23, 42, 0.16)' },
      ios: {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.16,
        shadowRadius: 10,
      },
      android: { elevation: 8 },
    }),
  },
  mainTriggerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#0F172A',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 18,
    ...Platform.select({ web: { cursor: 'pointer' } }),
  },
  mainTriggerBtnExpanded: {
    backgroundColor: '#2563EB',
  },
  mainTriggerTitle: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  mainTriggerSub: {
    color: '#CBD5E1',
    fontSize: 9.5,
    fontWeight: '600',
  },
  activeColorDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  compactChipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 14,
    ...Platform.select({ web: { cursor: 'pointer' } }),
  },
  compactChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  iconChipBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
    ...Platform.select({ web: { cursor: 'pointer' } }),
  },
  radialFavRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    borderRadius: 18,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  radialFavChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    minHeight: 36,
    borderRadius: 14,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...Platform.select({ web: { cursor: 'pointer' } }),
  },
  radialFavChipActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#2563EB',
  },
  radialFavChipText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#334155',
  },
  radialFavChipTextActive: {
    color: '#1D4ED8',
    fontWeight: '800',
  },
  radialAttrRow: {
    flexDirection: 'row',
    gap: 6,
  },
  radialAttrBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 38,
    paddingHorizontal: 11,
    borderRadius: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    ...Platform.select({ web: { cursor: 'pointer' } }),
  },
  radialAttrText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0F172A',
  },
  radialSaveSlotBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 38,
    paddingHorizontal: 10,
    borderRadius: 16,
    backgroundColor: '#2563EB',
    ...Platform.select({ web: { cursor: 'pointer' } }),
  },
  radialSaveSlotText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  testPadContainer: {
    gap: 6,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  testPadBox: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#94A3B8',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 10,
    gap: 3,
  },
  testPadTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1E293B',
  },
  testPadStatus: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#2563EB',
  },
  compareCard: {
    width: '94%',
    maxWidth: 460,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    padding: 12,
    marginBottom: 8,
    gap: 8,
    ...Platform.select({
      web: { boxShadow: '0 8px 26px rgba(15, 23, 42, 0.18)' },
      ios: {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 5 },
        shadowOpacity: 0.18,
        shadowRadius: 12,
      },
      android: { elevation: 9 },
    }),
  },
  compareHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  compareTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0F172A',
  },
  compareSectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  compareLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#475569',
    minWidth: 64,
  },
  segmentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
    flex: 1,
    justifyContent: 'flex-end',
  },
  segmentBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...Platform.select({ web: { cursor: 'pointer' } }),
  },
  segmentBtnActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#2563EB',
  },
  segmentBtnActiveGreen: {
    backgroundColor: '#DCFCE7',
    borderColor: '#16A34A',
  },
  segmentText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
  },
  segmentTextActive: {
    color: '#1D4ED8',
    fontWeight: '800',
  },
  metricsBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 8,
    gap: 4,
  },
  metricsSubtitle: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#475569',
  },
  metricsTable: {
    borderRadius: 6,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  metricsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 5,
    paddingHorizontal: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  metricsHeaderRow: {
    backgroundColor: '#F1F5F9',
  },
  metricsHeaderText: {
    fontWeight: '800',
    color: '#334155',
  },
  metricsCell: {
    flex: 1,
    fontSize: 10,
    color: '#475569',
    textAlign: 'center',
  },
  metricsHint: {
    fontSize: 9.5,
    color: '#64748B',
  },
});
