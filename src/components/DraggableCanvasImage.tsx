import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  TouchableOpacity,
  PanResponder,
  Platform,
} from 'react-native';
import { Maximize2, Trash2, Copy, Check, Eye, Move, Lock, Unlock } from 'lucide-react-native';
import { NoteImage } from '../types/note';
import { computeAspectHeight, renderCroppedImageDataUrl } from '../utils/imageClipboard';

interface DraggableCanvasImageProps {
  image: NoteImage;
  pageWidth: number;
  pageHeight: number;
  zoomScale: number;
  isSelected: boolean;
  /** 그리기 도구 활성화 중 비선택 이미지는 포인터를 통과시켜 이미지 위 바로 필기 가능 */
  allowDirectSelect: boolean;
  onSelect: () => void;
  onDeselect: () => void;
  onUpdate: (partial: Partial<NoteImage>) => void;
  onDuplicate: () => void;
  onDelete: () => void;
}

const CANVAS_SIZE_PRESETS = [
  { label: '소', width: 170 },
  { label: '보통', width: 280 },
  { label: '크게', width: 440 },
];

export const DraggableCanvasImage: React.FC<DraggableCanvasImageProps> = ({
  image,
  pageWidth,
  pageHeight,
  zoomScale,
  isSelected,
  allowDirectSelect,
  onSelect,
  onDeselect,
  onUpdate,
  onDuplicate,
  onDelete,
}) => {
  const safeScale = zoomScale > 0 ? zoomScale : 1;
  const natW = image.naturalWidth || image.customWidth || 280;
  const natH = image.naturalHeight || image.customHeight || 200;

  const [pos, setPos] = useState({ x: image.x ?? 60, y: image.y ?? 100 });
  const [dims, setDims] = useState({
    width: image.customWidth || 280,
    height: image.customHeight || computeAspectHeight(image.customWidth || 280, natW, natH, 200),
  });
  const [isTransforming, setIsTransforming] = useState(false);

  const posRef = useRef(pos);
  posRef.current = pos;
  const dimsRef = useRef(dims);
  dimsRef.current = dims;
  const startPosRef = useRef(pos);
  const startDimsRef = useRef(dims);
  const scaleRef = useRef(safeScale);
  scaleRef.current = safeScale;
  const onUpdateRef = useRef(onUpdate);
  onUpdateRef.current = onUpdate;
  const isWebMouseRef = useRef(false);

  const isLocked = Boolean(image.isPositionLocked);
  const fillMode = image.frameFillMode === 'cover' ? 'cover' : 'contain';
  const [croppedPreviewUri, setCroppedPreviewUri] = useState<string>(image.uri);

  useEffect(() => {
    setCroppedPreviewUri(image.uri);
    if (image.cropRect) {
      let alive = true;
      void renderCroppedImageDataUrl(image.uri, image.cropRect).then((cropped) => {
        if (alive && cropped) setCroppedPreviewUri(cropped);
      });
      return () => {
        alive = false;
      };
    }
  }, [image.uri, image.cropRect]);

  useEffect(() => {
    if (!isTransforming) {
      setPos({ x: image.x ?? 60, y: image.y ?? 100 });
      setDims({
        width: image.customWidth || 280,
        height: image.customHeight || computeAspectHeight(image.customWidth || 280, natW, natH, 200),
      });
    }
  }, [image.x, image.y, image.customWidth, image.customHeight, natW, natH, isTransforming]);

  const clampPosition = (x: number, y: number, w: number, h: number) => ({
    x: Math.round(Math.max(8, Math.min(pageWidth - Math.min(w, pageWidth - 16) - 8, x))),
    y: Math.round(Math.max(8, Math.min(pageHeight - Math.min(h, pageHeight - 16) - 8, y))),
  });

  // 이동 PanResponder (위치 잠금 시 이동 차단)
  const movePanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => !image.isPositionLocked,
      onMoveShouldSetPanResponder: () => !image.isPositionLocked,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        if (image.isPositionLocked) return;
        setIsTransforming(true);
        startPosRef.current = { ...posRef.current };
      },
      onPanResponderMove: (_, gesture) => {
        if (image.isPositionLocked) return;
        const next = clampPosition(
          startPosRef.current.x + gesture.dx / scaleRef.current,
          startPosRef.current.y + gesture.dy / scaleRef.current,
          dimsRef.current.width,
          dimsRef.current.height
        );
        setPos(next);
        posRef.current = next;
      },
      onPanResponderRelease: () => {
        setIsTransforming(false);
        if (!image.isPositionLocked) {
          onUpdateRef.current({ x: posRef.current.x, y: posRef.current.y });
        }
      },
    })
  ).current;

  const computeAxisResizedCanvasDims = (
    axis: 'corner' | 'right' | 'bottom',
    originW: number,
    originH: number,
    dx: number,
    dy: number
  ) => {
    const maxW = Math.max(120, pageWidth - posRef.current.x - 16);
    const maxH = Math.max(120, pageHeight - posRef.current.y - 16);
    if (axis === 'right') {
      return { width: Math.round(Math.max(80, Math.min(maxW, originW + dx))), height: originH };
    }
    if (axis === 'bottom') {
      return { width: originW, height: Math.round(Math.max(60, Math.min(maxH, originH + dy))) };
    }
    const delta = Math.abs(dx) >= Math.abs(dy) ? dx : dy;
    const frameRatio = originW > 0 ? originH / originW : natH / Math.max(1, natW);
    const nextW = Math.round(Math.max(90, Math.min(maxW, originW + delta)));
    return { width: nextW, height: Math.round(Math.max(60, nextW * frameRatio)) };
  };

  const finishCanvasResize = () => {
    setIsTransforming(false);
    onUpdateRef.current({
      customWidth: dimsRef.current.width,
      customHeight: dimsRef.current.height,
    });
  };

  const createCanvasAxisPanResponder = (axis: 'corner' | 'right' | 'bottom') =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => !isWebMouseRef.current,
      onStartShouldSetPanResponderCapture: () => !isWebMouseRef.current,
      onMoveShouldSetPanResponder: () => !isWebMouseRef.current,
      onMoveShouldSetPanResponderCapture: () => !isWebMouseRef.current,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        setIsTransforming(true);
        startDimsRef.current = { ...dimsRef.current };
      },
      onPanResponderMove: (_, gesture) => {
        const next = computeAxisResizedCanvasDims(
          axis,
          startDimsRef.current.width,
          startDimsRef.current.height,
          gesture.dx / scaleRef.current,
          gesture.dy / scaleRef.current
        );
        setDims(next);
        dimsRef.current = next;
      },
      onPanResponderRelease: finishCanvasResize,
      onPanResponderTerminate: finishCanvasResize,
    });

  const rightPanResponder = useRef(createCanvasAxisPanResponder('right')).current;
  const bottomPanResponder = useRef(createCanvasAxisPanResponder('bottom')).current;
  const resizePanResponder = useRef(createCanvasAxisPanResponder('corner')).current;

  const handleWebDragMove = (e: any) => {
    if (Platform.OS !== 'web') return;
    isWebMouseRef.current = true;
    e.stopPropagation();
    e.preventDefault();
    if (!isSelected) {
      isWebMouseRef.current = false;
      onSelect();
      return;
    }
    if (isLocked) {
      isWebMouseRef.current = false;
      return;
    }
    const startX = e.clientX;
    const startY = e.clientY;
    const origin = { ...posRef.current };
    setIsTransforming(true);

    const onMove = (ev: MouseEvent) => {
      const next = clampPosition(
        origin.x + (ev.clientX - startX) / scaleRef.current,
        origin.y + (ev.clientY - startY) / scaleRef.current,
        dimsRef.current.width,
        dimsRef.current.height
      );
      setPos(next);
      posRef.current = next;
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      isWebMouseRef.current = false;
      setIsTransforming(false);
      onUpdateRef.current({ x: posRef.current.x, y: posRef.current.y });
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // 역할 분리 리사이즈: right=가로만, bottom=세로만, corner=비율 고정
  const handleWebResize = (e: any, axis: 'corner' | 'right' | 'bottom' = 'corner') => {
    if (Platform.OS !== 'web') return;
    isWebMouseRef.current = true;
    e.stopPropagation();
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const originW = dimsRef.current.width;
    const originH = dimsRef.current.height;
    setIsTransforming(true);

    const onMove = (ev: MouseEvent) => {
      const next = computeAxisResizedCanvasDims(
        axis,
        originW,
        originH,
        (ev.clientX - startX) / scaleRef.current,
        (ev.clientY - startY) / scaleRef.current
      );
      setDims(next);
      dimsRef.current = next;
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      isWebMouseRef.current = false;
      finishCanvasResize();
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const makeWebPointerGuard = () =>
    Platform.OS === 'web'
      ? {
          onPointerDown: (e: any) => {
            const pType = e?.nativeEvent?.pointerType ?? e?.pointerType;
            isWebMouseRef.current = pType !== 'touch';
            e.stopPropagation();
          },
        }
      : {};

  const applyPresetWidth = (targetW: number) => {
    const maxW = Math.max(120, pageWidth - posRef.current.x - 16);
    const nextW = Math.round(Math.min(maxW, targetW));
    const nextH = computeAspectHeight(nextW, natW, natH, dimsRef.current.height);
    setDims({ width: nextW, height: nextH });
    onUpdate({ customWidth: nextW, customHeight: nextH });
  };

  const currentOpacity = image.opacity ?? 1;

  return (
    <View
      pointerEvents={isSelected || allowDirectSelect ? 'box-none' : 'none'}
      style={[
        styles.wrapper,
        {
          left: pos.x,
          top: pos.y,
          width: dims.width,
          height: dims.height,
          zIndex: isSelected ? 45 : 8,
        },
      ]}
    >
      {/* 선택 시 상단 플로팅 미니 툴바 */}
      {isSelected && (
        <View style={styles.floatingToolbar}>
          <View style={styles.dragTag}>
            <Move size={11} color="#2563EB" />
          </View>
          {CANVAS_SIZE_PRESETS.map((p) => (
            <TouchableOpacity
              key={p.label}
              style={[
                styles.toolChip,
                Math.abs(dims.width - p.width) <= 22 && styles.toolChipActive,
              ]}
              onPress={() => applyPresetWidth(p.width)}
              accessibilityRole="button"
              accessibilityLabel={`크기 ${p.label}`}
            >
              <Text
                style={[
                  styles.toolChipText,
                  Math.abs(dims.width - p.width) <= 22 && styles.toolChipTextActive,
                ]}
              >
                {p.label}
              </Text>
            </TouchableOpacity>
          ))}
          <TouchableOpacity
            style={[styles.toolChip, fillMode === 'cover' && styles.toolChipActive]}
            onPress={() => onUpdate({ frameFillMode: fillMode === 'cover' ? 'contain' : 'cover' })}
            accessibilityRole="button"
            accessibilityLabel="맞춤 채우기 전환"
          >
            <Text style={[styles.toolChipText, fillMode === 'cover' && styles.toolChipTextActive]}>
              {fillMode === 'cover' ? '채우기' : '맞춤'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.toolChip, isLocked && styles.toolChipActive]}
            onPress={() => onUpdate({ isPositionLocked: !isLocked })}
            accessibilityRole="button"
            accessibilityState={{ checked: isLocked }}
            accessibilityLabel="위치 잠금"
          >
            {isLocked ? <Lock size={11} color="#FFFFFF" /> : <Unlock size={11} color="#475569" />}
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.toolChip}
            onPress={() => onUpdate({ opacity: currentOpacity < 0.9 ? 1 : 0.65 })}
            accessibilityRole="button"
            accessibilityLabel={`투명도 ${Math.round(currentOpacity * 100)}%`}
          >
            <Eye size={11} color="#475569" />
            <Text style={styles.toolChipText}>{Math.round(currentOpacity * 100)}%</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.toolIconBtn}
            onPress={onDuplicate}
            accessibilityRole="button"
            accessibilityLabel="이미지 복제"
          >
            <Copy size={12} color="#334155" />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.toolIconBtn}
            onPress={onDelete}
            accessibilityRole="button"
            accessibilityLabel="이미지 삭제"
          >
            <Trash2 size={12} color="#DC2626" />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.doneMiniBtn}
            onPress={onDeselect}
            accessibilityRole="button"
            accessibilityLabel="편집 완료"
          >
            <Check size={12} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      )}

      {/* 이미지 본체 (이동 드래그 가능, 위치 잠금 시 고정) */}
      <View
        {...(isSelected
          ? Platform.OS === 'web'
            ? ({
                ...makeWebPointerGuard(),
                onMouseDown: handleWebDragMove,
                style: [
                  styles.imageFrame,
                  styles.imageFrameSelected,
                  { cursor: isLocked ? 'default' : 'move', opacity: currentOpacity },
                ],
              } as any)
            : {
                style: [styles.imageFrame, styles.imageFrameSelected, { opacity: currentOpacity }],
                ...movePanResponder.panHandlers,
              }
          : { style: [styles.imageFrame, { opacity: currentOpacity }] })}
      >
        <TouchableOpacity
          activeOpacity={0.95}
          disabled={isSelected}
          onPress={onSelect}
          style={StyleSheet.absoluteFill}
        >
          <Image
            source={{ uri: croppedPreviewUri }}
            style={styles.img}
            resizeMode={fillMode}
          />
        </TouchableOpacity>

        {isTransforming && (
          <View style={styles.liveDimBadge} pointerEvents="none">
            <Text style={styles.liveDimBadgeText}>
              {dims.width} × {dims.height}
            </Text>
          </View>
        )}
      </View>

      {/* 우측 변 핸들 (가로만 조절) */}
      {isSelected && (
        <View
          {...rightPanResponder.panHandlers}
          {...(Platform.OS === 'web'
            ? ({
                ...makeWebPointerGuard(),
                onMouseDown: (e: any) => handleWebResize(e, 'right'),
                style: [styles.rightEdgeHandle, { cursor: 'ew-resize' }],
              } as any)
            : { style: styles.rightEdgeHandle })}
        >
          <View style={styles.edgeBarVertical} />
        </View>
      )}

      {/* 하단 변 핸들 (세로만 조절) */}
      {isSelected && (
        <View
          {...bottomPanResponder.panHandlers}
          {...(Platform.OS === 'web'
            ? ({
                ...makeWebPointerGuard(),
                onMouseDown: (e: any) => handleWebResize(e, 'bottom'),
                style: [styles.bottomEdgeHandle, { cursor: 'ns-resize' }],
              } as any)
            : { style: styles.bottomEdgeHandle })}
        >
          <View style={styles.edgeBarHorizontal} />
        </View>
      )}

      {/* 선택 시 우하단 코너 리사이즈 핸들 (비율 고정) */}
      {isSelected && (
        <View
          {...resizePanResponder.panHandlers}
          {...(Platform.OS === 'web'
            ? ({
                ...makeWebPointerGuard(),
                onMouseDown: (e: any) => handleWebResize(e, 'corner'),
                style: [styles.resizeHandle, { cursor: 'nwse-resize' }],
              } as any)
            : { style: styles.resizeHandle })}
        >
          <Maximize2 size={12} color="#FFFFFF" />
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
  },
  floatingToolbar: {
    position: 'absolute',
    top: -40,
    left: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 6,
    paddingVertical: 4,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.16,
    shadowRadius: 8,
    elevation: 8,
    zIndex: 60,
  },
  dragTag: {
    paddingHorizontal: 3,
  },
  toolChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: '#F1F5F9',
  },
  toolChipActive: {
    backgroundColor: '#2563EB',
  },
  toolChipText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#334155',
  },
  toolChipTextActive: {
    color: '#FFFFFF',
  },
  toolIconBtn: {
    padding: 4,
    borderRadius: 6,
    backgroundColor: '#F8FAFC',
  },
  doneMiniBtn: {
    padding: 4,
    borderRadius: 6,
    backgroundColor: '#059669',
  },
  imageFrame: {
    width: '100%',
    height: '100%',
    borderRadius: 8,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(15, 23, 42, 0.14)',
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
  },
  imageFrameSelected: {
    borderWidth: 2,
    borderColor: '#2563EB',
    shadowColor: '#2563EB',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
  },
  img: {
    width: '100%',
    height: '100%',
  },
  liveDimBadge: {
    position: 'absolute',
    bottom: 6,
    left: 6,
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
  },
  liveDimBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
  },
  resizeHandle: {
    position: 'absolute',
    right: -11,
    bottom: -11,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#2563EB',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.28,
    shadowRadius: 4,
    elevation: 6,
    zIndex: 55,
  },
  rightEdgeHandle: {
    position: 'absolute',
    right: -10,
    top: '50%',
    marginTop: -18,
    width: 20,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 52,
  },
  edgeBarVertical: {
    width: 5,
    height: 24,
    borderRadius: 3,
    backgroundColor: '#2563EB',
    borderWidth: 1,
    borderColor: '#FFFFFF',
  },
  bottomEdgeHandle: {
    position: 'absolute',
    bottom: -10,
    left: '50%',
    marginLeft: -18,
    width: 36,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 52,
  },
  edgeBarHorizontal: {
    width: 24,
    height: 5,
    borderRadius: 3,
    backgroundColor: '#2563EB',
    borderWidth: 1,
    borderColor: '#FFFFFF',
  },
});
