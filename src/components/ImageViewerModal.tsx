import React, { useState, useEffect, useMemo } from 'react';
import {
  Modal,
  View,
  Image,
  StyleSheet,
  TouchableOpacity,
  Text,
  SafeAreaView,
  ScrollView,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { X, Download, Copy, ZoomIn, ZoomOut } from 'lucide-react-native';
import { useNoteStore } from '../store/useNoteStore';
import {
  checkImageClipboardPermission,
  computeCropViewportTransform,
  copyImageUriToClipboardDetailed,
  downloadImageUri,
  mapOriginalPinToViewport,
  renderCroppedImageWithStatus,
} from '../utils/imageClipboard';
import { useWebEscapeKey } from '../utils/useWebEscapeKey';

const ZOOM_STEPS = [1, 1.75, 2.5];

export const ImageViewerModal: React.FC = () => {
  const {
    notes,
    activeImageModalUri,
    activeImageModalCropRect,
    activeImageModalPins,
    closeImageViewer,
  } = useNoteStore();
  const { width: winW, height: winH } = useWindowDimensions();
  const [zoomIndex, setZoomIndex] = useState(0);
  const [showOriginal, setShowOriginal] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [displayUri, setDisplayUri] = useState<string | null>(activeImageModalUri);
  const [cropApplied, setCropApplied] = useState(true);
  const [cropUnsupportedReason, setCropUnsupportedReason] = useState<string | null>(null);
  const [clipboardPermHint, setClipboardPermHint] = useState<string | null>(null);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);

  const matchedImageMeta = useMemo(() => {
    if (!activeImageModalUri) return null;
    for (const n of notes || []) {
      const found = (n?.images || []).find((im) => im.uri === activeImageModalUri);
      if (found) return found;
    }
    return null;
  }, [notes, activeImageModalUri]);

  const fillMode = matchedImageMeta?.frameFillMode === 'cover' ? 'cover' : 'contain';
  const effectiveCropRect = showOriginal ? null : activeImageModalCropRect;

  useEffect(() => {
    setZoomIndex(0);
    setShowOriginal(false);
    setCropUnsupportedReason(null);
    if (!activeImageModalUri) {
      setDisplayUri(null);
      setCropApplied(true);
      return;
    }
    setDisplayUri(activeImageModalUri);
    setCropApplied(!activeImageModalCropRect);

    let alive = true;
    void checkImageClipboardPermission().then((perm) => {
      if (!alive) return;
      if (!perm.supported || perm.state === 'denied') {
        setClipboardPermHint(perm.reason || null);
      } else {
        setClipboardPermHint(null);
      }
    });

    if (matchedImageMeta?.naturalWidth && matchedImageMeta?.naturalHeight) {
      setNaturalSize({ w: matchedImageMeta.naturalWidth, h: matchedImageMeta.naturalHeight });
    } else if (typeof Image.getSize === 'function' && !activeImageModalUri.startsWith('data:image/svg')) {
      Image.getSize(
        activeImageModalUri,
        (w, h) => {
          if (alive && w > 0 && h > 0) setNaturalSize({ w, h });
        },
        () => {}
      );
    }

    if (activeImageModalCropRect) {
      void renderCroppedImageWithStatus(activeImageModalUri, activeImageModalCropRect).then((res) => {
        if (!alive) return;
        setDisplayUri(res.uri);
        setCropApplied(res.croppedApplied);
        setCropUnsupportedReason(res.croppedApplied ? null : res.unsupportedReason || null);
      });
      return () => {
        alive = false;
      };
    }

    return () => {
      alive = false;
    };
  }, [activeImageModalUri, activeImageModalCropRect, matchedImageMeta?.naturalWidth, matchedImageMeta?.naturalHeight]);

  useWebEscapeKey(Boolean(activeImageModalUri), closeImageViewer);

  if (!activeImageModalUri) return null;

  const zoom = ZOOM_STEPS[zoomIndex] || 1;
  const resolvedUri = showOriginal ? activeImageModalUri : displayUri || activeImageModalUri;
  const visualCropTransform =
    effectiveCropRect && !cropApplied ? computeCropViewportTransform(effectiveCropRect) : null;

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2400);
  };

  const handleCycleZoom = () => {
    setZoomIndex((prev) => (prev + 1) % ZOOM_STEPS.length);
  };

  const handleDownload = async () => {
    if (effectiveCropRect) {
      const croppedRes = await renderCroppedImageWithStatus(activeImageModalUri, effectiveCropRect);
      if (!croppedRes.croppedApplied) {
        showToast(
          croppedRes.unsupportedReason ||
            '현재 환경에서는 잘라낸 영역 이미지 저장을 지원하지 않습니다. 원본 보기로 저장하세요.'
        );
        return;
      }
      const ok = downloadImageUri(croppedRes.uri, `stickycraft-cropped-${Date.now()}.png`);
      showToast(ok ? '💾 잘라낸 이미지를 다운로드했습니다' : '웹 브라우저에서 다운로드를 지원합니다');
      return;
    }
    const ok = downloadImageUri(activeImageModalUri, `stickycraft-image-${Date.now()}.png`);
    showToast(ok ? '💾 원본 이미지를 다운로드했습니다' : '웹 브라우저에서 다운로드를 지원합니다');
  };

  const handleCopy = async (useOriginal: boolean) => {
    const targetCrop = useOriginal ? null : effectiveCropRect;
    const res = await copyImageUriToClipboardDetailed(activeImageModalUri, targetCrop);
    if (res.ok) {
      showToast(
        targetCrop ? '📋 잘라낸 이미지를 클립보드에 복사했습니다' : '📋 원본 이미지를 클립보드에 복사했습니다'
      );
    } else {
      showToast(`⚠️ ${res.reason || '클립보드 복사가 지원되지 않는 환경입니다'}`);
    }
  };

  const baseW = Math.max(260, winW - 32);
  const baseH = Math.max(260, winH - 180);
  // Fit inner stage to exact aspect ratio so overlay pins remain locked to image coordinates
  const rawW = naturalSize?.w || baseW;
  const rawH = naturalSize?.h || baseH;
  const aspectW = effectiveCropRect ? rawW * effectiveCropRect.nw : rawW;
  const aspectH = effectiveCropRect ? rawH * effectiveCropRect.nh : rawH;
  const fitScale = Math.min(baseW / Math.max(1, aspectW), baseH / Math.max(1, aspectH));
  const stageW = Math.round(Math.max(140, aspectW * fitScale) * zoom);
  const stageH = Math.round(Math.max(120, aspectH * fitScale) * zoom);

  return (
    <Modal
      visible={!!activeImageModalUri}
      transparent={true}
      animationType="fade"
      onRequestClose={closeImageViewer}
    >
      <View style={styles.backdrop} accessibilityViewIsModal role="dialog" aria-modal={true}>
        {/* Top Bar */}
        <SafeAreaView style={styles.topBar}>
          <TouchableOpacity
            style={styles.closeBtn}
            onPress={closeImageViewer}
            accessibilityRole="button"
            accessibilityLabel="사진 상세 보기 닫기"
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <X size={22} color="#FFFFFF" />
          </TouchableOpacity>

          <Text style={styles.headerTitle}>
            사진 상세 보기 ({Math.round(zoom * 100)}%{activeImageModalCropRect ? (showOriginal ? ' · 원본' : ' · 크롭') : ''})
          </Text>

          <View style={styles.topActions}>
            {activeImageModalCropRect && (
              <TouchableOpacity
                testID="viewer-toggle-original-btn"
                style={[styles.actionPill, showOriginal && { backgroundColor: '#2563EB' }]}
                onPress={() => setShowOriginal((prev) => !prev)}
                accessibilityRole="button"
                accessibilityLabel={showOriginal ? '크롭 영역으로 보기' : '원본 보기'}
              >
                <Text style={styles.actionPillText}>{showOriginal ? '크롭 보기' : '원본 보기'}</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={styles.actionPill}
              onPress={handleCycleZoom}
              accessibilityRole="button"
              accessibilityLabel="사진 확대 배율 전환"
            >
              {zoom > 1 ? <ZoomOut size={16} color="#FFFFFF" /> : <ZoomIn size={16} color="#FFFFFF" />}
              <Text style={styles.actionPillText}>{zoom === 1 ? '확대' : `${zoom}x`}</Text>
            </TouchableOpacity>
            {activeImageModalCropRect && !showOriginal && (
              <TouchableOpacity
                testID="viewer-copy-cropped-btn"
                style={styles.actionPill}
                onPress={() => void handleCopy(false)}
                accessibilityRole="button"
                accessibilityLabel="크롭 이미지 복사"
              >
                <Copy size={14} color="#FFFFFF" />
                <Text style={styles.actionPillText}>크롭 복사</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              testID="viewer-copy-original-btn"
              style={styles.actionPill}
              onPress={() => void handleCopy(true)}
              accessibilityRole="button"
              accessibilityLabel="원본 복사"
            >
              <Copy size={14} color="#FFFFFF" />
              <Text style={styles.actionPillText}>원본 복사</Text>
            </TouchableOpacity>
            {Platform.OS === 'web' && (
              <TouchableOpacity
                style={styles.actionPill}
                onPress={handleDownload}
                accessibilityRole="button"
                accessibilityLabel="이미지 저장"
              >
                <Download size={15} color="#FFFFFF" />
              </TouchableOpacity>
            )}
          </View>
        </SafeAreaView>

        {(cropUnsupportedReason || clipboardPermHint) && (
          <View style={styles.noticeBanner} testID="viewer-status-notice">
            <Text style={styles.noticeBannerText}>
              ℹ️ {cropUnsupportedReason || clipboardPermHint}
            </Text>
          </View>
        )}

        {/* Center Zoomable Image (배경 클릭 시 닫기) */}
        <ScrollView
          style={styles.scrollArea}
          contentContainerStyle={[
            styles.imageContainer,
            { minWidth: winW, minHeight: baseH },
          ]}
          horizontal={zoom > 1}
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
        >
          <TouchableOpacity
            activeOpacity={1}
            onPress={() => {
              if (zoom === 1) closeImageViewer();
              else setZoomIndex(0);
            }}
            style={styles.backdropTapZone}
          >
            <TouchableOpacity activeOpacity={1} onPress={handleCycleZoom}>
              <View style={{ position: 'relative', width: stageW, height: stageH, overflow: 'hidden' }}>
                {visualCropTransform ? (
                  <Image
                    source={{ uri: activeImageModalUri }}
                    style={{
                      position: 'absolute',
                      width: visualCropTransform.widthPct as any,
                      height: visualCropTransform.heightPct as any,
                      left: visualCropTransform.leftPct as any,
                      top: visualCropTransform.topPct as any,
                    }}
                    resizeMode="stretch"
                  />
                ) : (
                  <Image
                    source={{ uri: resolvedUri }}
                    style={{
                      width: stageW,
                      height: stageH,
                    }}
                    resizeMode={fillMode}
                  />
                )}
                {Array.isArray(activeImageModalPins) &&
                  activeImageModalPins.map((pin) => {
                    const mapped = mapOriginalPinToViewport(pin, effectiveCropRect);
                    if (!mapped.visible) return null;
                    return (
                      <View
                        key={pin.id}
                        pointerEvents="none"
                        style={{
                          position: 'absolute',
                          left: `${Math.round(mapped.vx * 100)}%` as any,
                          top: `${Math.round(mapped.vy * 100)}%` as any,
                          width: 24,
                          height: 24,
                          borderRadius: 12,
                          backgroundColor: pin.color || '#EF4444',
                          borderWidth: 2,
                          borderColor: '#FFFFFF',
                          alignItems: 'center',
                          justifyContent: 'center',
                          transform: [{ translateX: -12 }, { translateY: -12 }],
                        }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: '900', color: '#FFFFFF' }}>
                          {pin.label}
                        </Text>
                      </View>
                    );
                  })}
              </View>
            </TouchableOpacity>
          </TouchableOpacity>
        </ScrollView>

        {toast && (
          <View style={styles.toastWrap} pointerEvents="none">
            <Text style={styles.toastText}>{toast}</Text>
          </View>
        )}

        {/* Bottom Hint */}
        <SafeAreaView style={styles.bottomBar}>
          <Text style={styles.hintText}>
            사진을 탭하면 확대/축소 · 바깥 영역 또는 ESC로 닫기
          </Text>
        </SafeAreaView>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.94)',
    justifyContent: 'space-between',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingTop: Platform.OS === 'ios' ? 10 : 16,
    paddingBottom: 8,
    zIndex: 10,
  },
  closeBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  actionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255,255,255,0.16)',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 16,
  },
  actionPillText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  scrollArea: {
    flex: 1,
  },
  imageContainer: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 12,
  },
  backdropTapZone: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  toastWrap: {
    position: 'absolute',
    bottom: 58,
    alignSelf: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.9)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
  },
  toastText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  bottomBar: {
    alignItems: 'center',
    paddingBottom: 18,
    paddingTop: 6,
  },
  hintText: {
    color: 'rgba(255,255,255,0.65)',
    fontSize: 12,
  },
  noticeBanner: {
    marginHorizontal: 16,
    marginBottom: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(30, 41, 59, 0.88)',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.35)',
  },
  noticeBannerText: {
    color: '#E2E8F0',
    fontSize: 11.5,
    fontWeight: '600',
    textAlign: 'center',
  },
});
