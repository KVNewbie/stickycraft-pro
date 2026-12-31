import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView } from 'react-native';
import { Eye, EyeOff, Lock, Unlock, Layers, Maximize2, Ruler, Trash2, Redo2, RotateCw, AlignLeft } from 'lucide-react-native';
import {
  CanvasSnapStrength,
  PaperTemplate,
  PdfPageMarginConfig,
  StrokeLayer,
} from '../types/note';

interface PdfLayersMarginPanelProps {
  visible: boolean;
  mode: 'layers' | 'margin';
  layers: StrokeLayer[];
  activeLayerId: string;
  eraseActiveLayerOnly: boolean;
  snapStrength: CanvasSnapStrength;
  isRulerGuideOpen: boolean;
  rulerAngleDeg: number;
  currentPage: number;
  totalPages?: number;
  currentMargin: PdfPageMarginConfig;
  isAllPagesMarginSame: boolean;
  currentOrientationLock?: 'auto' | 'portrait' | 'landscape';
  canRedo: boolean;
  canAlignBoxes: boolean;
  tempStrokeCount?: number;
  canUndo?: boolean;
  canUndoMargin?: boolean;
  onSelectLayer: (layerId: string) => void;
  onToggleLayerVisible: (layerId: string) => void;
  onToggleLayerLocked: (layerId: string) => void;
  onToggleEraseActiveLayerOnly: () => void;
  onClearTemporaryLayers: () => void;
  onUndoLast?: () => void;
  onUndoMargin?: () => void;
  onChangeSnapStrength: (s: CanvasSnapStrength) => void;
  onToggleRulerGuide: () => void;
  onChangeRulerAngle: (deg: number) => void;
  onInsertSymbolStamp: (kind: 'axes' | 'check' | 'star' | 'arrow_math') => void;
  onAlignTextBoxes: (mode: 'left' | 'center' | 'distribute_v') => void;
  onRedo: () => void;
  onSetPageMargin: (cfg: PdfPageMarginConfig, applyAllPages: boolean) => void;
  onSetOrientationLock: (lock: 'auto' | 'portrait' | 'landscape') => void;
  onClose: () => void;
}

export const PdfLayersMarginPanel: React.FC<PdfLayersMarginPanelProps> = React.memo(
  ({
    visible,
    mode,
    layers,
    activeLayerId,
    eraseActiveLayerOnly,
    snapStrength,
    isRulerGuideOpen,
    rulerAngleDeg,
    currentPage,
    totalPages = 1,
    currentMargin,
    isAllPagesMarginSame,
    currentOrientationLock = 'auto',
    canRedo,
    canAlignBoxes,
    tempStrokeCount = 0,
    canUndo = false,
    canUndoMargin = false,
    onSelectLayer,
    onToggleLayerVisible,
    onToggleLayerLocked,
    onToggleEraseActiveLayerOnly,
    onClearTemporaryLayers,
    onUndoLast,
    onUndoMargin,
    onChangeSnapStrength,
    onToggleRulerGuide,
    onChangeRulerAngle,
    onInsertSymbolStamp,
    onAlignTextBoxes,
    onRedo,
    onSetPageMargin,
    onSetOrientationLock,
    onClose,
  }) => {
    const [applyAllPages, setApplyAllPages] = React.useState(isAllPagesMarginSame);
    const [confirmTempClear, setConfirmTempClear] = React.useState(false);
    if (!visible) return null;

    if (mode === 'margin') {
      const marginPresets: Array<{ label: string; right: number; bottom: number; pat?: PaperTemplate }> = [
        { label: '기본 (여백 없음)', right: 0, bottom: 0 },
        { label: '오른쪽 +240px (필기칸)', right: 240, bottom: 0, pat: 'lined' },
        { label: '오른쪽 +400px (넓게)', right: 400, bottom: 0, pat: 'grid' },
        { label: '아래쪽 +240px (풀이칸)', right: 0, bottom: 240, pat: 'lined' },
        { label: '오른쪽+아래 +240px', right: 240, bottom: 240, pat: 'grid' },
      ];

      return (
        <View style={styles.panelCard}>
          <View style={styles.panelHeader}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Maximize2 size={15} color="#0F766E" />
              <Text style={styles.panelTitle}>
                PDF 필기 여백 확장 & 방향 고정 (P.{currentPage})
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} accessibilityRole="button" accessibilityLabel="여백 패널 닫기">
              <Text style={styles.closeText}>닫기</Text>
            </TouchableOpacity>
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
            <Text style={styles.subLabel}>
              적용 범위: {applyAllPages ? `문서 전체 (${totalPages}쪽)` : `현재 P.${currentPage}만`} · 현재 여백 +{currentMargin.rightExtraPx}px(우) / +{currentMargin.bottomExtraPx}px(하)
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              {canUndoMargin && onUndoMargin && (
                <TouchableOpacity
                  testID="margin-undo-btn"
                  style={[styles.chipBtn, { borderColor: '#93C5FD', backgroundColor: '#EFF6FF' }]}
                  onPress={onUndoMargin}
                  accessibilityRole="button"
                  accessibilityLabel="여백 변경 되돌리기"
                >
                  <Text style={[styles.chipText, { color: '#1D4ED8' }]}>여백 되돌리기</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                style={[styles.chipBtn, applyAllPages && styles.chipBtnActiveTeal]}
                onPress={() => setApplyAllPages((v) => !v)}
                accessibilityRole="button"
                accessibilityLabel="전체 페이지 일괄 여백 적용 전환"
              >
                <Text style={[styles.chipText, applyAllPages && styles.chipTextWhite]}>
                  {applyAllPages ? `✓ 문서 전체 ${totalPages}쪽 적용` : `P.${currentPage} 현재 쪽만`}
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {marginPresets.map((p) => {
                const isSel =
                  currentMargin.rightExtraPx === p.right &&
                  currentMargin.bottomExtraPx === p.bottom;
                return (
                  <TouchableOpacity
                    key={p.label}
                    accessibilityRole="button"
                    accessibilityLabel={`여백 프리셋: ${p.label}`}
                    style={[styles.chipBtn, isSel && styles.chipBtnActiveTeal]}
                    onPress={() =>
                      onSetPageMargin(
                        {
                          rightExtraPx: p.right,
                          bottomExtraPx: p.bottom,
                          backgroundPattern: p.pat || 'lined',
                        },
                        applyAllPages
                      )
                    }
                  >
                    <Text style={[styles.chipText, isSel && styles.chipTextWhite]}>{p.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </ScrollView>

          {/* 130 · 쪽 방향 혼합 보정 (자동/세로/가로 기억) */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <RotateCw size={13} color="#475569" />
            <Text style={styles.subLabel}>P.{currentPage} 보기 방향 고정:</Text>
            {(
              [
                { id: 'auto', label: '자동 맞춤' },
                { id: 'portrait', label: '세로 고정 (0°)' },
                { id: 'landscape', label: '가로 도표 (90°)' },
              ] as const
            ).map((opt) => (
              <TouchableOpacity
                key={opt.id}
                style={[styles.chipBtn, currentOrientationLock === opt.id && styles.chipBtnActiveBlue]}
                onPress={() => onSetOrientationLock(opt.id)}
              >
                <Text
                  style={[
                    styles.chipText,
                    currentOrientationLock === opt.id && styles.chipTextWhite,
                  ]}
                >
                  {opt.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      );
    }

    return (
      <View style={styles.panelCard}>
        <View style={styles.panelHeader}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Layers size={15} color="#2563EB" />
            <Text style={styles.panelTitle}>필기 레이어 · 스냅 · 각도 · 기호 묶음</Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            {canRedo && (
              <TouchableOpacity
                style={[styles.chipBtn, styles.chipBtnActiveBlue]}
                onPress={onRedo}
                accessibilityRole="button"
                accessibilityLabel="빠른 다시 실행"
              >
                <Redo2 size={12} color="#FFFFFF" />
                <Text style={styles.chipTextWhite}>빠른 재실행</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity onPress={onClose} accessibilityRole="button" accessibilityLabel="레이어 패널 닫기">
              <Text style={styles.closeText}>닫기</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* 111-113 레이어 목록 */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {layers.map((layer) => {
              const isAct = layer.id === activeLayerId;
              return (
                <View
                  key={layer.id}
                  style={[
                    styles.layerItem,
                    isAct && styles.layerItemActive,
                    !layer.visible && { opacity: 0.55 },
                  ]}
                >
                  <TouchableOpacity
                    onPress={() => onSelectLayer(layer.id)}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}
                    accessibilityRole="button"
                    accessibilityLabel={`레이어 선택: ${layer.name}`}
                  >
                    <View
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: 4,
                        backgroundColor: layer.color || '#2563EB',
                      }}
                    />
                    <Text style={[styles.chipText, isAct && { color: '#1D4ED8', fontWeight: '800' }]}>
                      {layer.name}
                      {layer.isTemporary ? ' (임시)' : ''}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => onToggleLayerVisible(layer.id)}
                    accessibilityRole="button"
                    accessibilityLabel={`${layer.name} 표시 전환`}
                  >
                    {layer.visible ? (
                      <Eye size={13} color="#334155" />
                    ) : (
                      <EyeOff size={13} color="#94A3B8" />
                    )}
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => onToggleLayerLocked(layer.id)}
                    accessibilityRole="button"
                    accessibilityLabel={`${layer.name} 잠금 전환`}
                  >
                    {layer.locked ? (
                      <Lock size={13} color="#DC2626" />
                    ) : (
                      <Unlock size={13} color="#64748B" />
                    )}
                  </TouchableOpacity>
                </View>
              );
            })}
          </View>
        </ScrollView>

        {/* 112/113/115/116 컨트롤 행 */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          <TouchableOpacity
            style={[styles.chipBtn, eraseActiveLayerOnly && styles.chipBtnActiveBlue]}
            onPress={onToggleEraseActiveLayerOnly}
            accessibilityRole="button"
            accessibilityLabel="현재 레이어만 지우기 토글"
          >
            <Text style={[styles.chipText, eraseActiveLayerOnly && styles.chipTextWhite]}>
              {eraseActiveLayerOnly ? '✓ 현재 레이어만 지우기' : '현재 레이어만 지우기'}
            </Text>
          </TouchableOpacity>

          {!confirmTempClear ? (
            <TouchableOpacity
              testID="clear-temp-layers-btn"
              style={[styles.chipBtn, { borderColor: '#FCA5A5', backgroundColor: '#FEF2F2' }]}
              onPress={() => {
                if (tempStrokeCount > 0) {
                  setConfirmTempClear(true);
                } else {
                  onClearTemporaryLayers();
                }
              }}
              accessibilityRole="button"
              accessibilityLabel="임시 필기 레이어 비우기"
            >
              <Trash2 size={11} color="#DC2626" />
              <Text style={[styles.chipText, { color: '#B91C1C' }]}>
                임시 낙서 삭제 ({tempStrokeCount}획)
              </Text>
            </TouchableOpacity>
          ) : (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <TouchableOpacity
                testID="confirm-clear-temp-layers-btn"
                style={[styles.chipBtn, { backgroundColor: '#DC2626', borderColor: '#B91C1C' }]}
                onPress={() => {
                  setConfirmTempClear(false);
                  onClearTemporaryLayers();
                }}
                accessibilityRole="button"
                accessibilityLabel={`임시 레이어 ${tempStrokeCount}획 삭제 확정`}
              >
                <Text style={styles.chipTextWhite}>
                  전체 임시 획 {tempStrokeCount}개 삭제
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.chipBtn}
                onPress={() => setConfirmTempClear(false)}
                accessibilityRole="button"
                accessibilityLabel="임시 레이어 삭제 취소"
              >
                <Text style={styles.chipText}>취소</Text>
              </TouchableOpacity>
            </View>
          )}
          {canUndo && onUndoLast && (
            <TouchableOpacity
              testID="layers-undo-last-btn"
              style={[styles.chipBtn, { borderColor: '#93C5FD', backgroundColor: '#EFF6FF' }]}
              onPress={onUndoLast}
              accessibilityRole="button"
              accessibilityLabel="방금 작업 실행 취소"
            >
              <Text style={[styles.chipText, { color: '#1D4ED8' }]}>실행 취소</Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={[styles.chipBtn, isRulerGuideOpen && styles.chipBtnActiveTeal]}
            onPress={onToggleRulerGuide}
            accessibilityRole="button"
            accessibilityLabel="자 각도기 도구 토글"
          >
            <Ruler size={12} color={isRulerGuideOpen ? '#FFFFFF' : '#475569'} />
            <Text style={[styles.chipText, isRulerGuideOpen && styles.chipTextWhite]}>
              자·각도기 ({rulerAngleDeg}°)
            </Text>
          </TouchableOpacity>

          {isRulerGuideOpen && (
            <View style={{ flexDirection: 'row', gap: 4 }}>
              {[0, 30, 45, 60, 90].map((deg) => (
                <TouchableOpacity
                  key={deg}
                  onPress={() => onChangeRulerAngle(deg)}
                  style={[styles.miniDegBtn, rulerAngleDeg === deg && styles.chipBtnActiveTeal]}
                >
                  <Text style={[styles.chipText, rulerAngleDeg === deg && styles.chipTextWhite]}>
                    {deg}°
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </View>

        {/* 115 스냅 강도 + 118 정렬 + 119 반복 기호 묶음 */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          <Text style={styles.subLabel}>스냅:</Text>
          {(['off', 'light', 'strong'] as const).map((s) => (
            <TouchableOpacity
              key={s}
              style={[styles.miniDegBtn, snapStrength === s && styles.chipBtnActiveBlue]}
              onPress={() => onChangeSnapStrength(s)}
            >
              <Text style={[styles.chipText, snapStrength === s && styles.chipTextWhite]}>
                {s === 'off' ? '꺼짐' : s === 'light' ? '약' : '강'}
              </Text>
            </TouchableOpacity>
          ))}

          <View style={{ width: 1, height: 14, backgroundColor: '#CBD5E1', marginHorizontal: 2 }} />
          <Text style={styles.subLabel}>빠른 기호:</Text>
          <TouchableOpacity style={styles.miniDegBtn} onPress={() => onInsertSymbolStamp('axes')}>
            <Text style={styles.chipText}>➕ 좌표축</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.miniDegBtn} onPress={() => onInsertSymbolStamp('check')}>
            <Text style={styles.chipText}>✅ 정답표시</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.miniDegBtn} onPress={() => onInsertSymbolStamp('star')}>
            <Text style={styles.chipText}>⭐ 중요</Text>
          </TouchableOpacity>

          {canAlignBoxes && (
            <>
              <View style={{ width: 1, height: 14, backgroundColor: '#CBD5E1', marginHorizontal: 2 }} />
              <TouchableOpacity
                style={styles.miniDegBtn}
                onPress={() => onAlignTextBoxes('left')}
                accessibilityLabel="텍스트 상자 왼쪽 정렬"
              >
                <AlignLeft size={11} color="#334155" />
                <Text style={styles.chipText}>좌측정렬</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.miniDegBtn}
                onPress={() => onAlignTextBoxes('distribute_v')}
                accessibilityLabel="텍스트 상자 세로 균등 배치"
              >
                <Text style={styles.chipText}>세로간격균등</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      </View>
    );
  }
);

const styles = StyleSheet.create({
  panelCard: {
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
  },
  panelHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  panelTitle: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#0F172A',
  },
  closeText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#64748B',
  },
  subLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
  },
  chipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 7,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  chipBtnActiveTeal: {
    backgroundColor: '#0F766E',
    borderColor: '#0F766E',
  },
  chipBtnActiveBlue: {
    backgroundColor: '#2563EB',
    borderColor: '#2563EB',
  },
  chipText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#334155',
  },
  chipTextWhite: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  layerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  layerItemActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#2563EB',
  },
  miniDegBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
});
