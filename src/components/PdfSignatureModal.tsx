import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  TextInput,
  Platform,
} from 'react-native';
import {
  PenTool,
  X,
  Check,
  RotateCcw,
  Sparkles,
  Stamp,
  Type,
} from 'lucide-react-native';
import { useWebEscapeKey } from '../utils/useWebEscapeKey';

interface PdfSignatureModalProps {
  visible: boolean;
  onClose: () => void;
  onApplySignature: (signatureDataUrl: string, width: number, height: number) => void;
}

export const PdfSignatureModal: React.FC<PdfSignatureModalProps> = ({
  visible,
  onClose,
  onApplySignature,
}) => {
  const [activeTab, setActiveTab] = useState<'draw' | 'type' | 'seal'>('draw');
  const [strokeColor, setStrokeColor] = useState<'#0F172A' | '#1E40AF' | '#DC2626'>('#0F172A');
  const [typedName, setTypedName] = useState('홍길동');
  const [hasDrawn, setHasDrawn] = useState(false);

  useWebEscapeKey(visible, onClose);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (visible && activeTab === 'draw' && Platform.OS === 'web') {
      setTimeout(() => {
        const cvs = canvasRef.current;
        if (cvs) {
          const ctx = cvs.getContext('2d');
          if (ctx) {
            ctx.clearRect(0, 0, cvs.width, cvs.height);
            setHasDrawn(false);
          }
        }
      }, 50);
    }
  }, [visible, activeTab]);

  if (!visible) return null;

  const handleClearDraw = () => {
    if (Platform.OS === 'web' && canvasRef.current) {
      const ctx = canvasRef.current.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
        setHasDrawn(false);
      }
    }
  };

  const handleApply = () => {
    if (activeTab === 'draw') {
      if (Platform.OS === 'web' && canvasRef.current) {
        const dataUrl = canvasRef.current.toDataURL('image/png');
        onApplySignature(dataUrl, 180, 75);
        onClose();
      }
    } else if (activeTab === 'type') {
      // 텍스트 필기체 서명 렌더링
      if (Platform.OS === 'web') {
        const offCanvas = document.createElement('canvas');
        offCanvas.width = 360;
        offCanvas.height = 150;
        const ctx = offCanvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, 360, 150);
          ctx.font = 'italic 600 48px "Brush Script MT", "Segoe Script", cursive, sans-serif';
          ctx.fillStyle = strokeColor;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(typedName || 'Signature', 180, 75);
          const dataUrl = offCanvas.toDataURL('image/png');
          onApplySignature(dataUrl, 180, 75);
          onClose();
        }
      }
    } else if (activeTab === 'seal') {
      // 한국형 인감 도장 (Square / Round Seal)
      if (Platform.OS === 'web') {
        const offCanvas = document.createElement('canvas');
        offCanvas.width = 160;
        offCanvas.height = 160;
        const ctx = offCanvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, 160, 160);
          // 테두리
          ctx.strokeStyle = '#DC2626';
          ctx.lineWidth = 4;
          ctx.strokeRect(8, 8, 144, 144);

          // 인장 텍스트 (예: 홍길동인)
          const sealText = typedName ? (typedName.length <= 3 ? typedName + '인' : typedName) : '인감';
          ctx.fillStyle = '#DC2626';
          ctx.font = 'bold 36px "Batang", "Gungsuh", serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';

          if (sealText.length === 4) {
            ctx.fillText(sealText[0] + sealText[1], 80, 52);
            ctx.fillText(sealText[2] + sealText[3], 80, 108);
          } else {
            ctx.fillText(sealText, 80, 80);
          }

          const dataUrl = offCanvas.toDataURL('image/png');
          onApplySignature(dataUrl, 90, 90);
          onClose();
        }
      }
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.container} accessibilityViewIsModal role="dialog" aria-modal={true}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerTitleWrap}>
              <View style={styles.iconBadge}>
                <PenTool size={18} color="#2563EB" />
              </View>
              <View>
                <Text style={styles.title}>PdfCraft 시각적 서명 및 인감 날인</Text>
                <Text style={styles.subtitle}>
                  문서 위에 서명 이미지나 인감 스탬프를 배치합니다
                </Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel="전자 서명 닫기"
            >
              <X size={18} color="#64748B" />
            </TouchableOpacity>
          </View>

          <View
            style={{
              backgroundColor: '#FEF3C7',
              borderWidth: 1,
              borderColor: '#FDE68A',
              borderRadius: 8,
              paddingHorizontal: 10,
              paddingVertical: 7,
              marginBottom: 10,
            }}
          >
            <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#92400E', lineHeight: 16 }}>
              ℹ️ 시각적 서명/인감 (전자서명 인증 아님) · 법적 PKI·타임스탬프 전자서명이 아닌 이미지 레이어로 삽입되며, 배치 후 위치·크기 조절이 가능합니다.
            </Text>
          </View>

          {/* Mode Tabs */}
          <View style={styles.tabRow}>
            <TouchableOpacity
              style={[styles.tabBtn, activeTab === 'draw' && styles.tabBtnActive]}
              onPress={() => setActiveTab('draw')}
            >
              <PenTool size={14} color={activeTab === 'draw' ? '#2563EB' : '#64748B'} />
              <Text style={[styles.tabBtnText, activeTab === 'draw' && styles.tabBtnTextActive]}>
                직접 그리기
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.tabBtn, activeTab === 'type' && styles.tabBtnActive]}
              onPress={() => setActiveTab('type')}
            >
              <Type size={14} color={activeTab === 'type' ? '#2563EB' : '#64748B'} />
              <Text style={[styles.tabBtnText, activeTab === 'type' && styles.tabBtnTextActive]}>
                이름 타이핑
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.tabBtn, activeTab === 'seal' && styles.tabBtnActive]}
              onPress={() => setActiveTab('seal')}
            >
              <Stamp size={14} color={activeTab === 'seal' ? '#2563EB' : '#64748B'} />
              <Text style={[styles.tabBtnText, activeTab === 'seal' && styles.tabBtnTextActive]}>
                인감 도장
              </Text>
            </TouchableOpacity>
          </View>

          {/* Color Choices */}
          <View style={styles.colorSelectRow}>
            <Text style={styles.colorSelectLabel}>잉크 색상:</Text>
            {[
              { id: '#0F172A', label: '블랙' },
              { id: '#1E40AF', label: '블루 잉크' },
              { id: '#DC2626', label: '인주 레드' },
            ].map((c) => (
              <TouchableOpacity
                key={c.id}
                style={[
                  styles.inkDot,
                  { backgroundColor: c.id },
                  strokeColor === c.id && styles.inkDotActive,
                ]}
                onPress={() => setStrokeColor(c.id as any)}
              />
            ))}
          </View>

          {/* Tab 1: Draw Signature */}
          {activeTab === 'draw' && (
            <View style={styles.canvasAreaWrap}>
              {Platform.OS === 'web' ? (
                <canvas
                  ref={canvasRef as any}
                  width={460}
                  height={180}
                  onMouseDown={(e: any) => {
                    isDrawingRef.current = true;
                    setHasDrawn(true);
                    const rect = e.currentTarget.getBoundingClientRect();
                    const x = e.clientX - rect.left;
                    const y = e.clientY - rect.top;
                    lastPointRef.current = { x, y };

                    const ctx = e.currentTarget.getContext('2d');
                    if (ctx) {
                      ctx.strokeStyle = strokeColor;
                      ctx.lineWidth = 3;
                      ctx.lineCap = 'round';
                      ctx.lineJoin = 'round';
                      ctx.beginPath();
                      ctx.moveTo(x, y);
                    }
                  }}
                  onMouseMove={(e: any) => {
                    if (!isDrawingRef.current || !lastPointRef.current) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    const x = e.clientX - rect.left;
                    const y = e.clientY - rect.top;

                    const ctx = e.currentTarget.getContext('2d');
                    if (ctx) {
                      ctx.lineTo(x, y);
                      ctx.stroke();
                    }
                    lastPointRef.current = { x, y };
                  }}
                  onMouseUp={() => {
                    isDrawingRef.current = false;
                    lastPointRef.current = null;
                  }}
                  onMouseLeave={() => {
                    isDrawingRef.current = false;
                    lastPointRef.current = null;
                  }}
                  style={{
                    width: '100%',
                    height: 180,
                    backgroundColor: '#FFFFFF',
                    borderRadius: 8,
                    cursor: 'crosshair',
                  }}
                />
              ) : null}

              <TouchableOpacity style={styles.clearCanvasBtn} onPress={handleClearDraw}>
                <RotateCcw size={13} color="#64748B" />
                <Text style={styles.clearCanvasText}>지우기</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Tab 2: Typed Name */}
          {activeTab === 'type' && (
            <View style={styles.typeInputWrap}>
              <Text style={styles.inputLabel}>서명할 이름 입력</Text>
              <TextInput
                style={styles.nameTextInput}
                placeholder="예: 홍길동 또는 John Doe"
                placeholderTextColor="#94A3B8"
                value={typedName}
                onChangeText={setTypedName}
                autoFocus
              />
              <View style={styles.typePreviewCard}>
                <Text
                  style={[
                    styles.cursivePreviewText,
                    { color: strokeColor },
                  ]}
                >
                  {typedName || 'Signature'}
                </Text>
              </View>
            </View>
          )}

          {/* Tab 3: Korean Seal */}
          {activeTab === 'seal' && (
            <View style={styles.sealInputWrap}>
              <Text style={styles.inputLabel}>인감 도장 이름</Text>
              <TextInput
                style={styles.nameTextInput}
                placeholder="예: 홍길동"
                placeholderTextColor="#94A3B8"
                value={typedName}
                onChangeText={setTypedName}
                maxLength={4}
              />
              <View style={styles.sealPreviewCard}>
                <View style={styles.sealSquare}>
                  <Text style={styles.sealTextTop}>
                    {typedName ? typedName.slice(0, 2) : '홍길'}
                  </Text>
                  <Text style={styles.sealTextBottom}>
                    {typedName ? (typedName.length > 2 ? typedName.slice(2) : '인') : '동인'}
                  </Text>
                </View>
              </View>
            </View>
          )}

          {/* 배치 크기·위치 미리보기 */}
          <View
            style={{
              backgroundColor: '#F8FAFC',
              borderWidth: 1,
              borderColor: '#E2E8F0',
              borderRadius: 8,
              paddingHorizontal: 10,
              paddingVertical: 8,
              marginTop: 8,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
            }}
          >
            <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#334155' }}>
              배치 미리보기: {activeTab === 'draw' ? '서명 180×75px (중앙 기준)' : '도장 90×90px (중앙 기준)'}
            </Text>
            <Text style={{ fontSize: 11, color: '#64748B' }}>
              날인 후 드래그·코너 리사이즈 가능
            </Text>
          </View>

          {/* Footer */}
          <View style={styles.footer}>
            <TouchableOpacity style={styles.cancelBtn} onPress={onClose}>
              <Text style={styles.cancelBtnText}>취소</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.applyBtn} onPress={handleApply}>
              <Check size={16} color="#FFFFFF" strokeWidth={2.5} />
              <Text style={styles.applyBtnText}>문서에 날인하기</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  container: {
    width: '100%',
    maxWidth: 500,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.25,
    shadowRadius: 20,
    elevation: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  headerTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  iconBadge: {
    width: 34,
    height: 34,
    borderRadius: 8,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
  },
  subtitle: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  closeBtn: {
    padding: 6,
  },
  tabRow: {
    flexDirection: 'row',
    paddingHorizontal: 18,
    paddingTop: 12,
    gap: 8,
  },
  tabBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
  },
  tabBtnActive: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#93C5FD',
  },
  tabBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
  },
  tabBtnTextActive: {
    color: '#2563EB',
    fontWeight: '700',
  },
  colorSelectRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingTop: 10,
    gap: 8,
  },
  colorSelectLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
  },
  inkDot: {
    width: 20,
    height: 20,
    borderRadius: 10,
  },
  inkDotActive: {
    borderWidth: 2.5,
    borderColor: '#2563EB',
  },
  canvasAreaWrap: {
    margin: 18,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#CBD5E1',
    borderRadius: 10,
    backgroundColor: '#FAFAFA',
    position: 'relative',
    overflow: 'hidden',
  },
  clearCanvasBtn: {
    position: 'absolute',
    right: 10,
    top: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255,255,255,0.9)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  clearCanvasText: {
    fontSize: 11,
    color: '#64748B',
    fontWeight: '600',
  },
  typeInputWrap: {
    padding: 18,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
    marginBottom: 6,
  },
  nameTextInput: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 14,
    color: '#0F172A',
    marginBottom: 12,
  },
  typePreviewCard: {
    height: 100,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cursivePreviewText: {
    fontSize: 34,
    fontStyle: 'italic',
    fontWeight: '700',
  },
  sealInputWrap: {
    padding: 18,
  },
  sealPreviewCard: {
    height: 120,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sealSquare: {
    width: 76,
    height: 76,
    borderWidth: 3,
    borderColor: '#DC2626',
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 4,
  },
  sealTextTop: {
    color: '#DC2626',
    fontSize: 20,
    fontWeight: '900',
    lineHeight: 24,
  },
  sealTextBottom: {
    color: '#DC2626',
    fontSize: 20,
    fontWeight: '900',
    lineHeight: 24,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 10,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    backgroundColor: '#FAFAFA',
  },
  cancelBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  cancelBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748B',
  },
  applyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#2563EB',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
  },
  applyBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});