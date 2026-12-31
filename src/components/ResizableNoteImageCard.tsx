import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  PanResponder,
  Platform,
  useWindowDimensions,
} from 'react-native';
import {
  Maximize2,
  Trash2,
  Copy,
  AlignLeft,
  AlignCenter,
  AlignRight,
  ZoomIn,
  Minus,
  Plus,
  BookOpen,
  Type,
  Check,
  GripVertical,
  ArrowUp,
  ArrowDown,
  Lock,
  Unlock,
  RotateCcw,
  Crop,
  MapPin,
  X,
} from 'lucide-react-native';
import { ImageAnnotationPin, NoteImage } from '../types/note';
import {
  isImageClipboardPlatformSupported,
  computeAspectHeight,
  computeCropViewportTransform,
  isSameCropRect,
  mapOriginalPinToViewport,
  mapViewportPointToOriginalPin,
  NormalizedCropRect,
  renderCroppedImageWithStatus,
} from '../utils/imageClipboard';
import { addPinToImage } from '../utils/workspaceErgonomics';
import { getOcrPlatformSupportStatus, recognizeImageRegionKoreanEnglish } from '../utils/pdfOcrEngine';

interface ResizableNoteImageCardProps {
  image: NoteImage;
  isEditMode: boolean;
  isSelected: boolean;
  maxContainerWidth?: number;
  sourcePageLabel?: string | null;
  paragraphLabel?: string | null;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  onSelect: () => void;
  onDeselect?: () => void;
  onBeforeImageEdit?: (actionLabel?: string) => void;
  onUpdate: (partial: Partial<NoteImage>) => void;
  onRemove: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  onDragMoveStart?: (e: any) => void;
  onOpenZoom: (
    uri: string,
    cropRect?: NormalizedCropRect | null,
    pins?: ImageAnnotationPin[] | null
  ) => void;
  onCopyImage?: (uri: string, cropRect?: NormalizedCropRect | null) => void;
  onOpenSourcePdf?: () => void;
  onOpenOcrReview?: (image: NoteImage) => void;
}

const SIZE_PRESETS = [
  { id: 'small' as const, label: '소', width: 160 },
  { id: 'medium' as const, label: '보통', width: 260 },
  { id: 'large' as const, label: '크게', width: 400 },
  { id: 'full' as const, label: '폭맞춤', width: 9999 },
];

export const ResizableNoteImageCard: React.FC<ResizableNoteImageCardProps> = ({
  image,
  isEditMode,
  isSelected,
  maxContainerWidth,
  sourcePageLabel,
  paragraphLabel,
  canMoveUp = false,
  canMoveDown = false,
  onSelect,
  onDeselect,
  onBeforeImageEdit,
  onUpdate,
  onRemove,
  onMoveUp,
  onMoveDown,
  onDragMoveStart,
  onOpenZoom,
  onCopyImage,
  onOpenSourcePdf,
  onOpenOcrReview,
}) => {
  const { width: windowWidth } = useWindowDimensions();
  const maxAllowedWidth = Math.max(
    180,
    Math.min(maxContainerWidth ?? windowWidth - 44, windowWidth - 36, 780)
  );
  const isPositionLocked = Boolean(image.isPositionLocked);
  const fillMode = image.frameFillMode === 'cover' ? 'cover' : 'contain';

  // 원본 해상도 자동 감지 (기존 저장된 이미지에 naturalWidth가 없어도 비율 보존)
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({
    w: image.naturalWidth || image.customWidth || 260,
    h: image.naturalHeight || image.customHeight || 180,
  });

  useEffect(() => {
    if (image.naturalWidth && image.naturalHeight) {
      setNaturalSize({ w: image.naturalWidth, h: image.naturalHeight });
      return;
    }
    if (image.uri && !image.uri.startsWith('data:image/svg')) {
      Image.getSize(
        image.uri,
        (w, h) => {
          if (w > 0 && h > 0) setNaturalSize({ w, h });
        },
        () => {}
      );
    }
  }, [image.uri, image.naturalWidth, image.naturalHeight]);

  const initialWidth = Math.min(
    maxAllowedWidth,
    Math.max(96, image.customWidth || (image.size === 'small' ? 160 : image.size === 'large' ? 400 : 260))
  );
  const initialHeight =
    image.customHeight ||
    computeAspectHeight(initialWidth, naturalSize.w, naturalSize.h, 175);

  const [liveDims, setLiveDims] = useState({ width: initialWidth, height: initialHeight });
  const [widthInputDraft, setWidthInputDraft] = useState(String(initialWidth));
  const [heightInputDraft, setHeightInputDraft] = useState(String(initialHeight));
  const [isDragging, setIsDragging] = useState(false);
  const [isEditingCaption, setIsEditingCaption] = useState(false);
  const [captionDraft, setCaptionDraft] = useState(image.caption || '');

  // 비파괴 자르기 렌더링 및 인터랙티브 크롭 편집 상태
  const [croppedDisplayUri, setCroppedDisplayUri] = useState<string>(image.uri);
  const [cropApplied, setCropApplied] = useState<boolean>(!image.cropRect);
  const [isCropMode, setIsCropMode] = useState(false);
  const [draftCrop, setDraftCrop] = useState<NormalizedCropRect>(
    image.cropRect || { nx: 0.08, ny: 0.08, nw: 0.84, nh: 0.84 }
  );

  // 원본 좌표계 기준 번호 핀 / 마커 모드 & 선택 팝오버
  const [isPinPlaceMode, setIsPinPlaceMode] = useState(false);
  const [movingPinId, setMovingPinId] = useState<string | null>(null);
  const [activePinId, setActivePinId] = useState<string | null>(null);
  const [pinLabelDraft, setPinLabelDraft] = useState('');

  const [isRunningImageOcr, setIsRunningImageOcr] = useState(false);

  const liveDimsRef = useRef(liveDims);
  liveDimsRef.current = liveDims;
  const startDimsRef = useRef(liveDims);
  const naturalRef = useRef(naturalSize);
  naturalRef.current = naturalSize;
  const maxWidthRef = useRef(maxAllowedWidth);
  maxWidthRef.current = maxAllowedWidth;
  const onUpdateRef = useRef(onUpdate);
  onUpdateRef.current = onUpdate;
  const onBeforeEditRef = useRef(onBeforeImageEdit);
  onBeforeEditRef.current = onBeforeImageEdit;
  const draftCropRef = useRef(draftCrop);
  draftCropRef.current = draftCrop;
  const lastDragEndedAtRef = useRef(0);
  const isWebMouseRef = useRef(false);

  useEffect(() => {
    setCroppedDisplayUri(image.uri);
    setCropApplied(!image.cropRect);
    if (image.cropRect) {
      let alive = true;
      void renderCroppedImageWithStatus(image.uri, image.cropRect).then((res) => {
        if (!alive) return;
        setCroppedDisplayUri(res.uri || image.uri);
        setCropApplied(res.croppedApplied);
      });
      return () => {
        alive = false;
      };
    }
  }, [image.uri, image.cropRect]);

  useEffect(() => {
    if (!isDragging) {
      const nextW = Math.min(
        maxAllowedWidth,
        Math.max(80, image.customWidth || initialWidth)
      );
      const nextH =
        image.customHeight && image.customWidth
          ? image.customWidth > maxAllowedWidth
            ? Math.round((nextW * image.customHeight) / image.customWidth)
            : Math.max(60, Math.round(image.customHeight))
          : computeAspectHeight(nextW, naturalSize.w, naturalSize.h, initialHeight);
      setLiveDims({ width: nextW, height: nextH });
      setWidthInputDraft(String(nextW));
      setHeightInputDraft(String(nextH));
    }
  }, [image.customWidth, image.customHeight, maxAllowedWidth, naturalSize.w, naturalSize.h, isDragging]);

  useEffect(() => {
    setCaptionDraft(image.caption || '');
  }, [image.caption]);

  useEffect(() => {
    if (!isSelected) {
      setIsCropMode(false);
      setIsPinPlaceMode(false);
      setMovingPinId(null);
      setActivePinId(null);
    }
  }, [isSelected]);

  const applyWidthPreset = (targetWidth: number, presetId?: NoteImage['size']) => {
    onBeforeEditRef.current?.('이미지 크기 조절');
    const clampedW = Math.round(Math.max(80, Math.min(maxWidthRef.current, targetWidth)));
    const nextH = computeAspectHeight(
      clampedW,
      naturalRef.current.w,
      naturalRef.current.h,
      liveDimsRef.current.height
    );
    const next = { width: clampedW, height: nextH };
    setLiveDims(next);
    liveDimsRef.current = next;
    setWidthInputDraft(String(clampedW));
    setHeightInputDraft(String(nextH));
    onUpdateRef.current({
      customWidth: clampedW,
      customHeight: nextH,
      naturalWidth: naturalRef.current.w,
      naturalHeight: naturalRef.current.h,
      ...(presetId ? { size: presetId } : {}),
    });
  };

  const commitExplicitDims = (targetW: number, targetH: number) => {
    const cleanW = Math.round(Math.max(80, Math.min(maxWidthRef.current, targetW || liveDimsRef.current.width)));
    const cleanH = Math.round(Math.max(60, Math.min(960, targetH || liveDimsRef.current.height)));
    if (cleanW === liveDimsRef.current.width && cleanH === liveDimsRef.current.height) {
      setWidthInputDraft(String(cleanW));
      setHeightInputDraft(String(cleanH));
      return;
    }
    onBeforeEditRef.current?.('이미지 크기 입력');
    const next = { width: cleanW, height: cleanH };
    setLiveDims(next);
    liveDimsRef.current = next;
    setWidthInputDraft(String(cleanW));
    setHeightInputDraft(String(cleanH));
    onUpdateRef.current({
      customWidth: cleanW,
      customHeight: cleanH,
      naturalWidth: naturalRef.current.w,
      naturalHeight: naturalRef.current.h,
    });
  };

  const commitDimChangesFromResize = () => {
    onBeforeEditRef.current?.('이미지 크기 조절');
    setWidthInputDraft(String(liveDimsRef.current.width));
    setHeightInputDraft(String(liveDimsRef.current.height));
    onUpdateRef.current({
      customWidth: liveDimsRef.current.width,
      customHeight: liveDimsRef.current.height,
      naturalWidth: naturalRef.current.w,
      naturalHeight: naturalRef.current.h,
    });
  };

  const computeAxisResizedDims = (
    axis: 'corner' | 'right' | 'bottom',
    startW: number,
    startH: number,
    dx: number,
    dy: number
  ) => {
    if (axis === 'right') {
      return {
        width: Math.round(Math.max(80, Math.min(maxWidthRef.current, startW + dx))),
        height: startH,
      };
    }
    if (axis === 'bottom') {
      return {
        width: startW,
        height: Math.round(Math.max(60, Math.min(960, startH + dy))),
      };
    }
    const delta = Math.abs(dx) >= Math.abs(dy) ? dx : dy;
    const frameRatio =
      startW > 0 ? startH / startW : naturalRef.current.h / Math.max(1, naturalRef.current.w);
    const maxWFromMaxH = frameRatio > 0 ? Math.floor(960 / frameRatio) : maxWidthRef.current;
    const minWFromMinH = frameRatio > 0 ? Math.ceil(60 / frameRatio) : 80;
    const clampedW = Math.round(
      Math.max(Math.max(80, minWFromMinH), Math.min(maxWidthRef.current, maxWFromMaxH, startW + delta))
    );
    return {
      width: clampedW,
      height: Math.round(Math.max(60, Math.min(960, clampedW * frameRatio))),
    };
  };

  const computeEdgeCroppedRect = (
    edge: 'left' | 'right' | 'top' | 'bottom',
    orig: NormalizedCropRect,
    dxPx: number,
    dyPx: number
  ): NormalizedCropRect => {
    const boxW = Math.max(80, liveDimsRef.current.width);
    const boxH = Math.max(60, liveDimsRef.current.height);
    const dx = dxPx / boxW;
    const dy = dyPx / boxH;
    const minSpan = 0.14;
    let next = { ...orig };
    if (edge === 'left') {
      const rightEdge = orig.nx + orig.nw;
      const newLeft = Math.max(0, Math.min(rightEdge - minSpan, orig.nx + dx));
      next = { ...orig, nx: newLeft, nw: rightEdge - newLeft };
    } else if (edge === 'right') {
      next = { ...orig, nw: Math.max(minSpan, Math.min(1 - orig.nx, orig.nw + dx)) };
    } else if (edge === 'top') {
      const bottomEdge = orig.ny + orig.nh;
      const newTop = Math.max(0, Math.min(bottomEdge - minSpan, orig.ny + dy));
      next = { ...orig, ny: newTop, nh: bottomEdge - newTop };
    } else if (edge === 'bottom') {
      next = { ...orig, nh: Math.max(minSpan, Math.min(1 - orig.ny, orig.nh + dy)) };
    }
    return {
      nx: Number(next.nx.toFixed(3)),
      ny: Number(next.ny.toFixed(3)),
      nw: Number(next.nw.toFixed(3)),
      nh: Number(next.nh.toFixed(3)),
    };
  };

  const finishResizePan = () => {
    lastDragEndedAtRef.current = Date.now();
    setIsDragging(false);
    commitDimChangesFromResize();
  };

  const createAxisResizePanResponder = (axis: 'corner' | 'right' | 'bottom') =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => !isWebMouseRef.current,
      onStartShouldSetPanResponderCapture: () => !isWebMouseRef.current,
      onMoveShouldSetPanResponder: () => !isWebMouseRef.current,
      onMoveShouldSetPanResponderCapture: () => !isWebMouseRef.current,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        setIsDragging(true);
        startDimsRef.current = { ...liveDimsRef.current };
      },
      onPanResponderMove: (_, gesture) => {
        const next = computeAxisResizedDims(
          axis,
          startDimsRef.current.width,
          startDimsRef.current.height,
          gesture.dx,
          gesture.dy
        );
        setLiveDims(next);
        liveDimsRef.current = next;
      },
      onPanResponderRelease: finishResizePan,
      onPanResponderTerminate: finishResizePan,
    });

  const rightResizePanResponder = useRef(createAxisResizePanResponder('right')).current;
  const bottomResizePanResponder = useRef(createAxisResizePanResponder('bottom')).current;
  const cornerResizePanResponder = useRef(createAxisResizePanResponder('corner')).current;

  const createCropEdgePanResponder = (edge: 'left' | 'right' | 'top' | 'bottom') => {
    let orig: NormalizedCropRect = { ...draftCropRef.current };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => !isWebMouseRef.current,
      onStartShouldSetPanResponderCapture: () => !isWebMouseRef.current,
      onMoveShouldSetPanResponder: () => !isWebMouseRef.current,
      onMoveShouldSetPanResponderCapture: () => !isWebMouseRef.current,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        orig = { ...draftCropRef.current };
      },
      onPanResponderMove: (_, gesture) => {
        const rounded = computeEdgeCroppedRect(edge, orig, gesture.dx, gesture.dy);
        draftCropRef.current = rounded;
        setDraftCrop(rounded);
      },
      onPanResponderRelease: () => {
        lastDragEndedAtRef.current = Date.now();
      },
      onPanResponderTerminate: () => {
        lastDragEndedAtRef.current = Date.now();
      },
    });
  };

  const cropLeftPan = useRef(createCropEdgePanResponder('left')).current;
  const cropRightPan = useRef(createCropEdgePanResponder('right')).current;
  const cropTopPan = useRef(createCropEdgePanResponder('top')).current;
  const cropBottomPan = useRef(createCropEdgePanResponder('bottom')).current;

  // 웹 마우스 드래그 리사이즈 (right=가로만 / bottom=세로만 / corner=비율 고정)
  const handleWebResizeMouseDown = (e: any, axis: 'corner' | 'right' | 'bottom') => {
    if (Platform.OS !== 'web') return;
    isWebMouseRef.current = true;
    e.stopPropagation();
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const startW = liveDimsRef.current.width;
    const startH = liveDimsRef.current.height;
    setIsDragging(true);

    const onMove = (ev: MouseEvent) => {
      const next = computeAxisResizedDims(axis, startW, startH, ev.clientX - startX, ev.clientY - startY);
      setLiveDims(next);
      liveDimsRef.current = next;
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      isWebMouseRef.current = false;
      finishResizePan();
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // 인터랙티브 4면 자르기 핸들 (상/하/좌/우)
  const handleWebCropEdgeDrag = (e: any, edge: 'left' | 'right' | 'top' | 'bottom') => {
    if (Platform.OS !== 'web') return;
    isWebMouseRef.current = true;
    e.stopPropagation();
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const orig = { ...draftCropRef.current };

    const onMove = (ev: MouseEvent) => {
      const rounded = computeEdgeCroppedRect(edge, orig, ev.clientX - startX, ev.clientY - startY);
      draftCropRef.current = rounded;
      setDraftCrop(rounded);
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      isWebMouseRef.current = false;
      lastDragEndedAtRef.current = Date.now();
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

  const alignStyle =
    image.align === 'center'
      ? 'center'
      : image.align === 'right'
      ? 'flex-end'
      : 'flex-start';

  const commitCaption = () => {
    setIsEditingCaption(false);
    const cleaned = captionDraft.trim();
    if (cleaned !== (image.caption || '')) {
      onBeforeEditRef.current?.();
      onUpdate({ caption: cleaned || undefined });
    }
  };

  const getTapFraction = (e: any): { vx: number; vy: number } => {
    const natEv = e?.nativeEvent || {};
    const w = Math.max(1, liveDimsRef.current.width);
    const h = Math.max(1, liveDimsRef.current.height);
    let lx = typeof natEv.locationX === 'number' ? natEv.locationX : undefined;
    let ly = typeof natEv.locationY === 'number' ? natEv.locationY : undefined;
    if (lx === undefined && typeof natEv.offsetX === 'number') lx = natEv.offsetX;
    if (ly === undefined && typeof natEv.offsetY === 'number') ly = natEv.offsetY;
    if ((lx === undefined || ly === undefined) && e?.currentTarget?.getBoundingClientRect) {
      const rect = e.currentTarget.getBoundingClientRect();
      const cx = natEv.clientX ?? e?.clientX;
      const cy = natEv.clientY ?? e?.clientY;
      if (typeof cx === 'number' && typeof cy === 'number' && rect.width > 0 && rect.height > 0) {
        lx = cx - rect.left;
        ly = cy - rect.top;
      }
    }
    return {
      vx: Math.max(0.02, Math.min(0.98, (lx ?? w * 0.5) / w)),
      vy: Math.max(0.02, Math.min(0.98, (ly ?? h * 0.5) / h)),
    };
  };

  const handleOpenCropMode = () => {
    setIsPinPlaceMode(false);
    setMovingPinId(null);
    setActivePinId(null);
    const initialCrop = image.cropRect
      ? { ...image.cropRect }
      : { nx: 0.08, ny: 0.08, nw: 0.84, nh: 0.84 };
    setDraftCrop(initialCrop);
    draftCropRef.current = initialCrop;
    setIsCropMode(true);
  };

  const handleApplyCrop = () => {
    onBeforeEditRef.current?.('이미지 자르기');
    const activeCrop = draftCropRef.current || draftCrop;
    const cleaned: NormalizedCropRect = {
      nx: Math.max(0, Math.min(0.9, Number(activeCrop.nx.toFixed(3)))),
      ny: Math.max(0, Math.min(0.9, Number(activeCrop.ny.toFixed(3)))),
      nw: Math.max(0.1, Math.min(1, Number(activeCrop.nw.toFixed(3)))),
      nh: Math.max(0.1, Math.min(1, Number(activeCrop.nh.toFixed(3)))),
    };
    const ocrDidDrift =
      Boolean(image.ocrText) && !isSameCropRect(cleaned, image.ocrCropRect ?? image.cropRect);
    onUpdate({
      cropRect: cleaned,
      ...(ocrDidDrift ? { ocrOutdated: true } : {}),
    });
    setIsCropMode(false);
  };

  const handleClearCrop = () => {
    if (!image.cropRect) return;
    onBeforeEditRef.current?.('자르기 해제');
    const ocrDidDrift = Boolean(image.ocrText) && !isSameCropRect(null, image.ocrCropRect ?? image.cropRect);
    onUpdate({
      cropRect: undefined,
      ...(ocrDidDrift ? { ocrOutdated: true } : {}),
    });
    setIsCropMode(false);
  };

  const handleResetLayout = () => {
    onBeforeEditRef.current?.('크기·위치 초기화');
    const defaultW = Math.min(maxAllowedWidth, 260);
    const defaultH = computeAspectHeight(defaultW, naturalSize.w, naturalSize.h, 175);
    setLiveDims({ width: defaultW, height: defaultH });
    setWidthInputDraft(String(defaultW));
    setHeightInputDraft(String(defaultH));
    setIsCropMode(false);
    setIsPinPlaceMode(false);
    setActivePinId(null);
    const ocrDidDrift =
      Boolean(image.ocrText) && Boolean(image.cropRect || image.ocrCropRect);
    onUpdate({
      customWidth: defaultW,
      customHeight: defaultH,
      align: 'left',
      cropRect: undefined,
      frameFillMode: 'contain',
      isPositionLocked: false,
      ...(ocrDidDrift ? { ocrOutdated: true } : {}),
    });
  };

  const handleRunImageOcr = async () => {
    if (onOpenOcrReview) {
      onOpenOcrReview(image);
      return;
    }
    if (isRunningImageOcr) return;
    setIsRunningImageOcr(true);
    try {
      const targetRes = image.cropRect
        ? await renderCroppedImageWithStatus(image.uri, image.cropRect)
        : { uri: image.uri, croppedApplied: true };
      const res = await recognizeImageRegionKoreanEnglish({
        imageUri: targetRes.uri,
        captionOrHintText: image.caption || image.altText,
        singleColumn: true,
      });
      const text = (res.extractedText || '').trim();
      if (text) {
        onBeforeEditRef.current?.('이미지 OCR 저장');
        onUpdate({
          ocrText: text,
          ocrUpdatedAt: Date.now(),
          ocrCropRect: image.cropRect ? { ...image.cropRect } : null,
          ocrOutdated: false,
        });
      }
    } catch {
      // ignore OCR runtime failures cleanly
    } finally {
      setIsRunningImageOcr(false);
    }
  };

  const widthPercent = Math.round((liveDims.width / maxAllowedWidth) * 100);
  const activePinObj = (image.pins || []).find((p) => p.id === activePinId) || null;
  const displaySourceUri = isCropMode ? image.uri : croppedDisplayUri;
  const visualCropTransform =
    !isCropMode && image.cropRect && !cropApplied
      ? computeCropViewportTransform(image.cropRect)
      : null;

  return (
    <View style={[styles.outerWrap, { alignItems: alignStyle }]}>
      <View style={[styles.frameWrap, { width: liveDims.width }]}>
        {/* 편집 중 상단 이동 & 위치 상태 바 */}
        {isEditMode && isSelected && (
          <View style={styles.moveHeaderBar}>
            <View
              testID="img-drag-move-handle"
              {...(Platform.OS === 'web' && onDragMoveStart && !isPositionLocked
                ? ({
                    onPointerDown: (e: any) => e.stopPropagation(),
                    onMouseDown: onDragMoveStart,
                    style: [styles.moveDragGrip, { cursor: 'grab' }],
                  } as any)
                : { style: [styles.moveDragGrip, isPositionLocked && { opacity: 0.45 }] })}
              accessibilityLabel={
                isPositionLocked
                  ? '위치 잠금 상태'
                  : Platform.OS === 'web'
                  ? '드래그하여 문단 순서 이동'
                  : '위·아래 이동 버튼으로 이미지 위치 이동'
              }
            >
              <GripVertical size={13} color="#2563EB" />
              <Text style={styles.moveDragGripText}>
                {isPositionLocked
                  ? '위치 잠김'
                  : paragraphLabel
                  ? `이동 (${paragraphLabel})`
                  : Platform.OS === 'web'
                  ? '문단 이동'
                  : '위치 이동'}
              </Text>
            </View>

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
              {onMoveUp && (
                <TouchableOpacity
                  testID="img-move-up-btn"
                  disabled={!canMoveUp || isPositionLocked}
                  style={[styles.miniIconBtn, (!canMoveUp || isPositionLocked) && { opacity: 0.35 }]}
                  onPress={onMoveUp}
                  accessibilityRole="button"
                  accessibilityLabel="이미지 위로 이동"
                >
                  <ArrowUp size={12} color="#334155" />
                </TouchableOpacity>
              )}
              {onMoveDown && (
                <TouchableOpacity
                  testID="img-move-down-btn"
                  disabled={!canMoveDown || isPositionLocked}
                  style={[styles.miniIconBtn, (!canMoveDown || isPositionLocked) && { opacity: 0.35 }]}
                  onPress={onMoveDown}
                  accessibilityRole="button"
                  accessibilityLabel="이미지 아래로 이동"
                >
                  <ArrowDown size={12} color="#334155" />
                </TouchableOpacity>
              )}
              <TouchableOpacity
                testID="img-lock-btn"
                style={[styles.miniIconBtn, isPositionLocked && styles.miniIconBtnActive]}
                onPress={() => {
                  onBeforeEditRef.current?.('이미지 위치 잠금');
                  onUpdate({ isPositionLocked: !isPositionLocked });
                }}
                accessibilityRole="button"
                accessibilityState={{ checked: isPositionLocked }}
                accessibilityLabel="이미지 위치 잠금"
              >
                {isPositionLocked ? (
                  <Lock size={12} color="#1D4ED8" />
                ) : (
                  <Unlock size={12} color="#64748B" />
                )}
              </TouchableOpacity>
            </View>
          </View>
        )}

        <View
          style={[
            styles.imageBox,
            {
              width: liveDims.width,
              height: liveDims.height,
            },
            isSelected && isEditMode && styles.imageBoxSelected,
          ]}
        >
          <TouchableOpacity
            activeOpacity={0.94}
            onPress={(e) => {
              if (!isEditMode) {
                onOpenZoom(image.uri, image.cropRect || null, image.pins || null);
                return;
              }
              if (isCropMode) return;
              if (movingPinId) {
                const { vx, vy } = getTapFraction(e);
                const origCoord = mapViewportPointToOriginalPin(vx, vy, image.cropRect);
                onBeforeEditRef.current?.('마커 이동');
                onUpdate({
                  pins: (image.pins || []).map((p) =>
                    p.id === movingPinId ? { ...p, nx: origCoord.nx, ny: origCoord.ny } : p
                  ),
                });
                setMovingPinId(null);
                return;
              }
              if (isPinPlaceMode) {
                const { vx, vy } = getTapFraction(e);
                const origCoord = mapViewportPointToOriginalPin(vx, vy, image.cropRect);
                const curCount = (image.pins || []).length;
                onBeforeEditRef.current?.('마커 추가');
                const next = addPinToImage(image, {
                  nx: origCoord.nx,
                  ny: origCoord.ny,
                  label: String(curCount + 1),
                  color: '#EF4444',
                });
                onUpdate({ pins: next.pins });
                setIsPinPlaceMode(false);
                return;
              }
              if (Date.now() - lastDragEndedAtRef.current < 300) {
                return;
              }
              if (isSelected) {
                onDeselect?.();
              } else {
                onSelect();
              }
            }}
            style={[StyleSheet.absoluteFill, { overflow: 'hidden', borderRadius: 10 }]}
            accessibilityRole="button"
            accessibilityLabel={
              isPinPlaceMode
                ? '이미지를 탭해 마커 배치'
                : movingPinId
                ? '새 위치를 탭해 마커 이동'
                : isEditMode
                ? '이미지 크기 조절 및 편집 옵션 열기'
                : '이미지 크게 보기'
            }
          >
            {visualCropTransform ? (
              <Image
                source={{ uri: image.uri }}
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
                source={{ uri: displaySourceUri }}
                style={styles.img}
                resizeMode={fillMode}
              />
            )}
          </TouchableOpacity>

          {/* 인터랙티브 온-이미지 자르기 오버레이 (4면 드래그 + 어두운 마스크) */}
          {isCropMode && isEditMode && (
            <View style={styles.cropOverlayLayer} pointerEvents="box-none">
              <View
                style={{
                  position: 'absolute',
                  left: `${draftCrop.nx * 100}%` as any,
                  top: `${draftCrop.ny * 100}%` as any,
                  width: `${draftCrop.nw * 100}%` as any,
                  height: `${draftCrop.nh * 100}%` as any,
                  borderWidth: 2,
                  borderColor: '#38BDF8',
                  backgroundColor: 'rgba(56, 189, 248, 0.08)',
                }}
              >
                {/* 좌변 핸들 */}
                <View
                  testID="crop-handle-left"
                  {...cropLeftPan.panHandlers}
                  {...(Platform.OS === 'web'
                    ? ({
                        ...makeWebPointerGuard(),
                        onMouseDown: (ev: any) => handleWebCropEdgeDrag(ev, 'left'),
                        style: [styles.cropEdgeHandleV, { left: -9, cursor: 'ew-resize' }],
                      } as any)
                    : { style: [styles.cropEdgeHandleV, { left: -9 }] })}
                >
                  <View style={styles.cropEdgeBarV} />
                </View>
                {/* 우변 핸들 */}
                <View
                  testID="crop-handle-right"
                  {...cropRightPan.panHandlers}
                  {...(Platform.OS === 'web'
                    ? ({
                        ...makeWebPointerGuard(),
                        onMouseDown: (ev: any) => handleWebCropEdgeDrag(ev, 'right'),
                        style: [styles.cropEdgeHandleV, { right: -9, cursor: 'ew-resize' }],
                      } as any)
                    : { style: [styles.cropEdgeHandleV, { right: -9 }] })}
                >
                  <View style={styles.cropEdgeBarV} />
                </View>
                {/* 상변 핸들 */}
                <View
                  testID="crop-handle-top"
                  {...cropTopPan.panHandlers}
                  {...(Platform.OS === 'web'
                    ? ({
                        ...makeWebPointerGuard(),
                        onMouseDown: (ev: any) => handleWebCropEdgeDrag(ev, 'top'),
                        style: [styles.cropEdgeHandleH, { top: -9, cursor: 'ns-resize' }],
                      } as any)
                    : { style: [styles.cropEdgeHandleH, { top: -9 }] })}
                >
                  <View style={styles.cropEdgeBarH} />
                </View>
                {/* 하변 핸들 */}
                <View
                  testID="crop-handle-bottom"
                  {...cropBottomPan.panHandlers}
                  {...(Platform.OS === 'web'
                    ? ({
                        ...makeWebPointerGuard(),
                        onMouseDown: (ev: any) => handleWebCropEdgeDrag(ev, 'bottom'),
                        style: [styles.cropEdgeHandleH, { bottom: -9, cursor: 'ns-resize' }],
                      } as any)
                    : { style: [styles.cropEdgeHandleH, { bottom: -9 }] })}
                >
                  <View style={styles.cropEdgeBarH} />
                </View>
              </View>

              <View style={styles.cropConfirmFloatBar}>
                <Text style={styles.cropDimsText}>
                  {Math.round(draftCrop.nw * 100)}%×{Math.round(draftCrop.nh * 100)}%
                </Text>
                <TouchableOpacity
                  testID="crop-apply-btn"
                  style={styles.cropApplyBtn}
                  onPress={handleApplyCrop}
                  accessibilityRole="button"
                  accessibilityLabel="자르기 적용"
                >
                  <Check size={12} color="#FFFFFF" />
                  <Text style={styles.cropApplyText}>적용</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  testID="crop-cancel-btn"
                  style={styles.cropCancelBtn}
                  onPress={() => setIsCropMode(false)}
                  accessibilityRole="button"
                  accessibilityLabel="자르기 취소"
                >
                  <X size={12} color="#E2E8F0" />
                  <Text style={styles.cropCancelText}>취소</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* 비파괴 자르기 상태 뱃지 */}
          {image.cropRect && !isCropMode && (
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                left: 6,
                bottom: 6,
                backgroundColor: 'rgba(15, 23, 42, 0.72)',
                paddingHorizontal: 6,
                paddingVertical: 2,
                borderRadius: 6,
              }}
            >
              <Text style={{ fontSize: 10, fontWeight: '800', color: '#FFFFFF' }}>
                ✂️ 잘라낸 이미지
              </Text>
            </View>
          )}

          {/* 마커 배치/이동 안내 뱃지 */}
          {(isPinPlaceMode || movingPinId) && (
            <View style={styles.pinGuideBadge} pointerEvents="none">
              <Text style={styles.pinGuideBadgeText}>
                {movingPinId ? '핀을 놓을 새 위치를 탭하세요' : '이미지 위 원하는 위치를 탭해 마커 추가'}
              </Text>
            </View>
          )}

          {/* 원본 좌표계 번호 핀 / 주석 마커 (자르기/크기 변경 시에도 동일 위치 유지, 탭 시 액션 팝오버) */}
          {!isCropMode &&
            (image.pins || []).map((pin) => {
              const mapped = mapOriginalPinToViewport(pin, image.cropRect);
              if (!mapped.visible) return null;
              const isPinActive = activePinId === pin.id;
              return (
                <TouchableOpacity
                  key={pin.id}
                  testID={`img-pin-${pin.id}`}
                  onPress={() => {
                    if (!isEditMode) return;
                    if (!isSelected) onSelect();
                    if (isPinActive) {
                      setActivePinId(null);
                    } else {
                      setActivePinId(pin.id);
                      setPinLabelDraft(pin.label || '');
                    }
                  }}
                  style={{
                    position: 'absolute',
                    left: `${(mapped.vx * 100).toFixed(1)}%` as any,
                    top: `${(mapped.vy * 100).toFixed(1)}%` as any,
                    marginLeft: -12,
                    marginTop: -12,
                    width: 24,
                    height: 24,
                    borderRadius: 12,
                    backgroundColor: pin.color || '#EF4444',
                    borderWidth: 2,
                    borderColor: isPinActive ? '#38BDF8' : '#FFFFFF',
                    alignItems: 'center',
                    justifyContent: 'center',
                    zIndex: isPinActive ? 30 : 12,
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`마커 핀 ${pin.label}${isEditMode ? ' (옵션 열기)' : ''}`}
                >
                  <Text style={{ fontSize: 10.5, fontWeight: '900', color: '#FFFFFF' }}>
                    {pin.label}
                  </Text>
                </TouchableOpacity>
              );
            })}

          {/* 위치 잠금 상태 배지 (비선택 상태에서도 표시) */}
          {isPositionLocked && !isCropMode && (
            <View
              testID="img-locked-badge"
              pointerEvents="none"
              style={{
                position: 'absolute',
                left: 6,
                top: 6,
                backgroundColor: 'rgba(29, 78, 216, 0.88)',
                paddingHorizontal: 6,
                paddingVertical: 2,
                borderRadius: 6,
                zIndex: 9,
              }}
            >
              <Text style={{ fontSize: 9.5, fontWeight: '800', color: '#FFFFFF' }}>
                🔒 위치 잠김
              </Text>
            </View>
          )}

          {/* 드래그 중 실시간 치수 뱃지 및 선택 시 WxH 판독기 */}
          {isDragging ? (
            <View style={styles.liveDimBadge} testID="img-live-dim-pill" pointerEvents="none">
              <Text style={styles.liveDimBadgeText}>
                {liveDims.width} × {liveDims.height}px ({widthPercent}%)
              </Text>
            </View>
          ) : isEditMode && isSelected && !isCropMode ? (
            <View
              style={[styles.liveDimBadge, isPositionLocked && { top: 28 }]}
              testID="img-dim-readout"
              pointerEvents="none"
            >
              <Text style={styles.liveDimBadgeText}>
                {liveDims.width} × {liveDims.height}px · {fillMode === 'cover' ? '채우기' : '맞춤'}
              </Text>
            </View>
          ) : null}

          {/* 읽기 모드 또는 비선택 상태의 우상단 확대 버튼 */}
          {(!isEditMode || !isSelected) && (
            <TouchableOpacity
              style={styles.quickZoomBtn}
              onPress={(e) => {
                e.stopPropagation();
                onOpenZoom(image.uri, image.cropRect || null, image.pins || null);
              }}
              accessibilityRole="button"
              accessibilityLabel="이미지 전체 화면으로 보기"
            >
              <ZoomIn size={13} color="#FFFFFF" />
            </TouchableOpacity>
          )}

          {/* PDF 발췌 출처 바로가기 뱃지 */}
          {sourcePageLabel && onOpenSourcePdf && (
            <TouchableOpacity
              style={styles.sourceBadge}
              onPress={(e) => {
                e.stopPropagation();
                onOpenSourcePdf();
              }}
              accessibilityRole="button"
              accessibilityLabel={`${sourcePageLabel} 원문 보기`}
            >
              <BookOpen size={11} color="#FFFFFF" />
              <Text style={styles.sourceBadgeText} numberOfLines={1}>
                {sourcePageLabel}
              </Text>
            </TouchableOpacity>
          )}

          {/* 우측 변 핸들: 가로폭만 조절 (좌상단 및 높이 고정) */}
          {isEditMode && isSelected && !isCropMode && (
            <View
              testID="img-handle-right"
              {...rightResizePanResponder.panHandlers}
              {...(Platform.OS === 'web'
                ? ({
                    ...makeWebPointerGuard(),
                    onMouseDown: (e: any) => handleWebResizeMouseDown(e, 'right'),
                    style: [styles.rightEdgeHandle, { cursor: 'ew-resize' }],
                  } as any)
                : { style: styles.rightEdgeHandle })}
              accessibilityLabel="우측 변 드래그로 가로만 조절"
            >
              <View style={styles.rightEdgeBar} />
            </View>
          )}

          {/* 하단 변 핸들: 높이만 조절 (좌상단 및 너비 고정) */}
          {isEditMode && isSelected && !isCropMode && (
            <View
              testID="img-handle-bottom"
              {...bottomResizePanResponder.panHandlers}
              {...(Platform.OS === 'web'
                ? ({
                    ...makeWebPointerGuard(),
                    onMouseDown: (e: any) => handleWebResizeMouseDown(e, 'bottom'),
                    style: [styles.bottomEdgeHandle, { cursor: 'ns-resize' }],
                  } as any)
                : { style: styles.bottomEdgeHandle })}
              accessibilityLabel="하단 변 드래그로 세로만 조절"
            >
              <View style={styles.bottomEdgeBar} />
            </View>
          )}

          {/* 우하단 코너 핸들: 현재 프레임 비율 고정 크기 조절 */}
          {isEditMode && isSelected && !isCropMode && (
            <View
              testID="img-handle-corner"
              {...cornerResizePanResponder.panHandlers}
              {...(Platform.OS === 'web'
                ? ({
                    ...makeWebPointerGuard(),
                    onMouseDown: (e: any) => handleWebResizeMouseDown(e, 'corner'),
                    style: [styles.cornerHandle, { cursor: 'nwse-resize' }],
                  } as any)
                : { style: styles.cornerHandle })}
              accessibilityLabel="모서리 드래그로 비율 유지 크기 조절"
            >
              <Maximize2 size={13} color="#FFFFFF" />
            </View>
          )}
        </View>

        {/* 마커 핀 클릭 시 나타나는 액션 팝오버 (즉시 삭제 방지 -> 라벨 편집/위치 이동/삭제) */}
        {isEditMode && isSelected && activePinObj && (
          <View style={styles.pinPopoverBox} testID="img-pin-action-popover">
            <TextInput
              testID="img-pin-label-input"
              style={styles.pinLabelInput}
              value={pinLabelDraft}
              onChangeText={setPinLabelDraft}
              placeholder="마커 라벨"
              placeholderTextColor="#94A3B8"
              onSubmitEditing={() => {
                onBeforeEditRef.current?.();
                onUpdate({
                  pins: (image.pins || []).map((p) =>
                    p.id === activePinObj.id ? { ...p, label: pinLabelDraft.trim() || p.label } : p
                  ),
                });
                setActivePinId(null);
              }}
            />
            <TouchableOpacity
              style={styles.cropApplyBtn}
              onPress={() => {
                onBeforeEditRef.current?.();
                onUpdate({
                  pins: (image.pins || []).map((p) =>
                    p.id === activePinObj.id ? { ...p, label: pinLabelDraft.trim() || p.label } : p
                  ),
                });
                setActivePinId(null);
              }}
              accessibilityRole="button"
              accessibilityLabel="마커 라벨 저장"
            >
              <Text style={styles.cropApplyText}>라벨 저장</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="img-pin-move-btn"
              style={styles.actionChip}
              onPress={() => {
                setMovingPinId(activePinObj.id);
                setIsPinPlaceMode(false);
                setActivePinId(null);
              }}
              accessibilityRole="button"
              accessibilityLabel="이 마커 이동"
            >
              <Text style={styles.actionChipText}>이동</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="img-pin-delete-btn"
              style={[styles.actionChip, styles.deleteChip]}
              onPress={() => {
                onBeforeEditRef.current?.();
                onUpdate({ pins: (image.pins || []).filter((p) => p.id !== activePinObj.id) });
                setActivePinId(null);
              }}
              accessibilityRole="button"
              accessibilityLabel="이 마커 삭제"
            >
              <Trash2 size={11} color="#DC2626" />
              <Text style={[styles.actionChipText, { color: '#DC2626' }]}>삭제</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.miniIconBtn}
              onPress={() => setActivePinId(null)}
              accessibilityRole="button"
              accessibilityLabel="마커 메뉴 닫기"
            >
              <X size={12} color="#64748B" />
            </TouchableOpacity>
          </View>
        )}

        {/* 캡션 표시 / 인라인 편집 */}
        {isEditingCaption ? (
          <View style={styles.captionEditRow}>
            <TextInput
              style={[
                styles.captionInput,
                Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : null,
              ]}
              value={captionDraft}
              onChangeText={setCaptionDraft}
              placeholder="이미지 설명 입력 (예: 그림 1. 핵심 구조)..."
              placeholderTextColor="#94A3B8"
              autoFocus
              onSubmitEditing={commitCaption}
              onBlur={commitCaption}
            />
            <TouchableOpacity style={styles.captionDoneBtn} onPress={commitCaption}>
              <Check size={13} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
        ) : image.caption ? (
          <TouchableOpacity
            onPress={() => {
              if (isEditMode) setIsEditingCaption(true);
            }}
            activeOpacity={isEditMode ? 0.7 : 1}
          >
            <Text style={styles.captionText} numberOfLines={2}>
              {image.caption}
            </Text>
          </TouchableOpacity>
        ) : null}

        {image.ocrText ? (
          <View style={{ marginTop: 4, gap: 3 }}>
            {image.ocrOutdated && (
              <TouchableOpacity
                testID="img-ocr-outdated-badge"
                onPress={handleRunImageOcr}
                accessibilityRole="button"
                accessibilityLabel="크롭 변경됨 — OCR 재확인 필요"
                style={{
                  alignSelf: 'flex-start',
                  backgroundColor: '#FEF3C7',
                  borderWidth: 1,
                  borderColor: '#F59E0B',
                  paddingHorizontal: 7,
                  paddingVertical: 2,
                  borderRadius: 6,
                }}
              >
                <Text style={{ fontSize: 10, fontWeight: '800', color: '#B45309' }}>
                  ⚠️ 크롭 변경됨 — 재확인 필요
                </Text>
              </TouchableOpacity>
            )}
            <Text
              style={{
                fontSize: 10.5,
                color: '#475569',
                backgroundColor: '#F8FAFC',
                paddingHorizontal: 7,
                paddingVertical: 3,
                borderRadius: 6,
              }}
              numberOfLines={2}
            >
              🔍 {image.ocrText}
            </Text>
          </View>
        ) : null}
      </View>

      {/* 편집 모드에서 선택 시 나타나는 리사이즈 · 자르기 · 마커 · 맞춤/채우기 컨트롤 바 */}
      {isEditMode && isSelected && (
        <View style={styles.controlBar}>
          {/* 1줄: 크기 프리셋 + 직접 숫자 W/H 입력 + 맞춤/채우기 */}
          <View style={styles.controlGroup}>
            {SIZE_PRESETS.map((preset) => {
              const targetW =
                preset.id === 'full' ? maxAllowedWidth : Math.min(preset.width, maxAllowedWidth);
              const isNear = Math.abs(liveDims.width - targetW) <= 18;
              return (
                <TouchableOpacity
                  key={preset.id}
                  style={[styles.presetChip, isNear && styles.presetChipActive]}
                  onPress={() => applyWidthPreset(targetW, preset.id)}
                  accessibilityRole="button"
                  accessibilityLabel={`이미지 크기 ${preset.label}`}
                >
                  <Text style={[styles.presetChipText, isNear && styles.presetChipTextActive]}>
                    {preset.label}
                  </Text>
                </TouchableOpacity>
              );
            })}

            <View style={styles.dimInputGroup}>
              <Text style={styles.dimLabel}>W</Text>
              <TextInput
                testID="img-width-input"
                style={styles.dimNumericInput}
                keyboardType="numeric"
                value={widthInputDraft}
                onChangeText={setWidthInputDraft}
                onBlur={() => commitExplicitDims(Number(widthInputDraft), liveDims.height)}
                onSubmitEditing={() => commitExplicitDims(Number(widthInputDraft), liveDims.height)}
                accessibilityLabel="이미지 가로 크기 직접 입력"
              />
              <Text style={styles.dimLabel}>H</Text>
              <TextInput
                testID="img-height-input"
                style={styles.dimNumericInput}
                keyboardType="numeric"
                value={heightInputDraft}
                onChangeText={setHeightInputDraft}
                onBlur={() => commitExplicitDims(liveDims.width, Number(heightInputDraft))}
                onSubmitEditing={() => commitExplicitDims(liveDims.width, Number(heightInputDraft))}
                accessibilityLabel="이미지 세로 크기 직접 입력"
              />
            </View>

            <TouchableOpacity
              testID="img-fill-mode-btn"
              style={[styles.actionChip, fillMode === 'cover' && { backgroundColor: '#EFF6FF', borderColor: '#93C5FD' }]}
              onPress={() => {
                onBeforeEditRef.current?.();
                onUpdate({ frameFillMode: fillMode === 'cover' ? 'contain' : 'cover' });
              }}
              accessibilityRole="button"
              accessibilityLabel={`프레임 채우기 모드 전환 (현재 ${fillMode === 'cover' ? '채우기' : '맞춤'})`}
            >
              <Text style={[styles.actionChipText, fillMode === 'cover' && { color: '#1D4ED8' }]}>
                {fillMode === 'cover' ? '채우기' : '맞춤'}
              </Text>
            </TouchableOpacity>
          </View>

          {/* 2줄: 정렬 + 캡션 + 확대 + 복사 + 자르기/해제 + 마커 + OCR + 초기화 + 삭제 */}
          <View style={styles.controlGroup}>
            <View style={styles.alignGroup}>
              {(
                [
                  { id: 'left', icon: AlignLeft, label: '왼쪽 정렬' },
                  { id: 'center', icon: AlignCenter, label: '가운데 정렬' },
                  { id: 'right', icon: AlignRight, label: '오른쪽 정렬' },
                ] as const
              ).map((al) => {
                const IconComp = al.icon;
                const active = (image.align || 'left') === al.id;
                return (
                  <TouchableOpacity
                    key={al.id}
                    style={[styles.miniIconBtn, active && styles.miniIconBtnActive]}
                    onPress={() => {
                      onBeforeEditRef.current?.();
                      onUpdate({ align: al.id });
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={al.label}
                  >
                    <IconComp size={12} color={active ? '#2563EB' : '#475569'} />
                  </TouchableOpacity>
                );
              })}
            </View>

            <TouchableOpacity
              style={styles.actionChip}
              onPress={() => setIsEditingCaption((prev) => !prev)}
              accessibilityRole="button"
              accessibilityLabel="이미지 캡션 편집"
            >
              <Type size={11} color="#475569" />
              <Text style={styles.actionChipText}>캡션</Text>
            </TouchableOpacity>

            <TouchableOpacity
              testID="img-zoom-btn"
              style={styles.actionChip}
              onPress={() => onOpenZoom(image.uri, image.cropRect || null, image.pins || null)}
              accessibilityRole="button"
              accessibilityLabel="이미지 전체 화면 확대"
            >
              <ZoomIn size={11} color="#475569" />
              <Text style={styles.actionChipText}>확대</Text>
            </TouchableOpacity>

            {onCopyImage && (() => {
              const copySupported = isImageClipboardPlatformSupported();
              return (
                <>
                  <TouchableOpacity
                    testID="img-copy-btn"
                    style={[styles.actionChip, !copySupported && { opacity: 0.55 }]}
                    onPress={() => onCopyImage(image.uri, image.cropRect || null)}
                    accessibilityRole="button"
                    accessibilityLabel={
                      !copySupported
                        ? '이미지 클립보드 복사 (현재 기기 미지원 · 웹 전용)'
                        : image.cropRect
                        ? '크롭 영역 클립보드 복사'
                        : '이미지 클립보드 복사'
                    }
                  >
                    <Copy size={11} color="#475569" />
                    <Text style={styles.actionChipText}>
                      {!copySupported
                        ? image.cropRect
                          ? '크롭 복사(웹전용)'
                          : '복사(웹전용)'
                        : image.cropRect
                        ? '크롭 복사'
                        : '복사'}
                    </Text>
                  </TouchableOpacity>
                  {image.cropRect && (
                    <TouchableOpacity
                      testID="img-copy-original-btn"
                      style={[styles.actionChip, !copySupported && { opacity: 0.55 }]}
                      onPress={() => onCopyImage(image.uri, null)}
                      accessibilityRole="button"
                      accessibilityLabel={
                        copySupported
                          ? '원본 이미지 클립보드 복사'
                          : '원본 이미지 클립보드 복사 (웹 전용)'
                      }
                    >
                      <Copy size={11} color="#475569" />
                      <Text style={styles.actionChipText}>
                        {copySupported ? '원본 복사' : '원본(웹전용)'}
                      </Text>
                    </TouchableOpacity>
                  )}
                </>
              );
            })()}

            <TouchableOpacity
              testID="img-crop-btn"
              style={[
                styles.actionChip,
                isCropMode && { backgroundColor: '#EFF6FF', borderColor: '#2563EB' },
              ]}
              onPress={() => (isCropMode ? setIsCropMode(false) : handleOpenCropMode())}
              accessibilityRole="button"
              accessibilityLabel="이미지 영역 자르기 편집"
            >
              <Crop size={11} color={isCropMode ? '#1D4ED8' : '#475569'} />
              <Text style={[styles.actionChipText, isCropMode && { color: '#1D4ED8' }]}>
                자르기
              </Text>
            </TouchableOpacity>

            {image.cropRect && (
              <TouchableOpacity
                testID="img-crop-clear-btn"
                style={[styles.actionChip, { backgroundColor: '#FEF3C7', borderColor: '#F59E0B' }]}
                onPress={handleClearCrop}
                accessibilityRole="button"
                accessibilityLabel="자르기 해제"
              >
                <Text style={[styles.actionChipText, { color: '#B45309' }]}>자르기 해제</Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              testID="img-pin-mode-btn"
              style={[
                styles.actionChip,
                isPinPlaceMode && { backgroundColor: '#FEE2E2', borderColor: '#EF4444' },
              ]}
              onPress={() => {
                setIsCropMode(false);
                setMovingPinId(null);
                setIsPinPlaceMode((prev) => !prev);
              }}
              accessibilityRole="button"
              accessibilityState={{ checked: isPinPlaceMode }}
              accessibilityLabel="마커 추가"
            >
              <MapPin size={11} color={isPinPlaceMode ? '#DC2626' : '#475569'} />
              <Text style={[styles.actionChipText, isPinPlaceMode && { color: '#DC2626' }]}>
                마커 추가
              </Text>
            </TouchableOpacity>

            {(() => {
              const ocrSupported = getOcrPlatformSupportStatus().supported;
              return (
                <TouchableOpacity
                  testID="img-ocr-btn"
                  style={[styles.actionChip, !ocrSupported && { opacity: 0.55 }]}
                  onPress={handleRunImageOcr}
                  disabled={isRunningImageOcr}
                  accessibilityRole="button"
                  accessibilityLabel={
                    ocrSupported
                      ? '이미지 글자 인식 (OCR 검토)'
                      : '이미지 글자 인식 (내장 OCR 미지원 · 웹 전용)'
                  }
                >
                  <Text style={styles.actionChipText}>
                    {isRunningImageOcr ? 'OCR...' : ocrSupported ? 'OCR' : 'OCR(웹전용)'}
                  </Text>
                </TouchableOpacity>
              );
            })()}

            <TouchableOpacity
              testID="img-reset-layout-btn"
              style={styles.actionChip}
              onPress={handleResetLayout}
              accessibilityRole="button"
              accessibilityLabel="크기·위치 초기화"
            >
              <RotateCcw size={11} color="#475569" />
              <Text style={styles.actionChipText}>초기화</Text>
            </TouchableOpacity>

            <TouchableOpacity
              testID="img-delete-btn"
              style={[styles.actionChip, styles.deleteChip]}
              onPress={onRemove}
              accessibilityRole="button"
              accessibilityLabel="이미지 삭제"
            >
              <Trash2 size={11} color="#DC2626" />
              <Text style={[styles.actionChipText, { color: '#DC2626' }]}>삭제</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.dragTipText}>
            오른쪽 변=가로만 · 아래 변=세로만 · 모서리(↘)=비율 고정 · 마커 추가 후 이미지를 탭해 핀을 놓으세요
          </Text>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  outerWrap: {
    width: '100%',
    marginBottom: 12,
  },
  frameWrap: {
    maxWidth: '100%',
  },
  imageBox: {
    borderRadius: 12,
    overflow: 'visible',
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: 'rgba(15, 23, 42, 0.12)',
    position: 'relative',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 2,
  },
  imageBoxSelected: {
    borderWidth: 2,
    borderColor: '#2563EB',
    shadowColor: '#2563EB',
    shadowOpacity: 0.18,
    shadowRadius: 10,
  },
  img: {
    width: '100%',
    height: '100%',
    borderRadius: 10,
    backgroundColor: '#F8FAFC',
  },
  liveDimBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    zIndex: 10,
  },
  liveDimBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  quickZoomBtn: {
    position: 'absolute',
    top: 7,
    right: 7,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 5,
  },
  sourceBadge: {
    position: 'absolute',
    left: 7,
    bottom: 7,
    right: 36,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(37, 99, 235, 0.88)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 7,
    zIndex: 6,
  },
  sourceBadgeText: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '700',
    flexShrink: 1,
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
    zIndex: 20,
  },
  rightEdgeBar: {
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
    zIndex: 20,
  },
  bottomEdgeBar: {
    width: 24,
    height: 5,
    borderRadius: 3,
    backgroundColor: '#2563EB',
    borderWidth: 1,
    borderColor: '#FFFFFF',
  },
  cornerHandle: {
    position: 'absolute',
    right: -12,
    bottom: -12,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#2563EB',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 5,
    zIndex: 25,
  },
  moveHeaderBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  moveDragGrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  moveDragGripText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  cropOverlayLayer: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(15, 23, 42, 0.35)',
    borderRadius: 10,
    zIndex: 28,
  },
  cropEdgeHandleV: {
    position: 'absolute',
    top: '20%',
    bottom: '20%',
    width: 18,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 30,
  },
  cropEdgeBarV: {
    width: 5,
    height: 28,
    borderRadius: 3,
    backgroundColor: '#38BDF8',
    borderWidth: 1,
    borderColor: '#0F172A',
  },
  cropEdgeHandleH: {
    position: 'absolute',
    left: '20%',
    right: '20%',
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 30,
  },
  cropEdgeBarH: {
    width: 28,
    height: 5,
    borderRadius: 3,
    backgroundColor: '#38BDF8',
    borderWidth: 1,
    borderColor: '#0F172A',
  },
  cropConfirmFloatBar: {
    position: 'absolute',
    bottom: 6,
    right: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(15, 23, 42, 0.9)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    zIndex: 35,
  },
  cropDimsText: {
    color: '#93C5FD',
    fontSize: 10,
    fontWeight: '700',
  },
  cropApplyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#2563EB',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  cropApplyText: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '700',
  },
  cropCancelBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#475569',
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 6,
  },
  cropCancelText: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '700',
  },
  pinGuideBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    right: 8,
    backgroundColor: 'rgba(220, 38, 38, 0.9)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    zIndex: 32,
  },
  pinGuideBadgeText: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '700',
    textAlign: 'center',
  },
  pinPopoverBox: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginTop: 6,
    padding: 7,
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#93C5FD',
  },
  pinLabelInput: {
    minWidth: 70,
    maxWidth: 110,
    fontSize: 11.5,
    color: '#0F172A',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  dimInputGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F8FAFC',
    borderRadius: 7,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  dimLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: '#64748B',
  },
  dimNumericInput: {
    width: 44,
    fontSize: 11,
    fontWeight: '700',
    color: '#0F172A',
    textAlign: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 5,
    paddingVertical: 1,
    paddingHorizontal: 3,
  },
  captionText: {
    marginTop: 5,
    fontSize: 11.5,
    color: '#475569',
    fontWeight: '600',
    paddingHorizontal: 2,
  },
  captionEditRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 6,
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#93C5FD',
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  captionInput: {
    flex: 1,
    fontSize: 12,
    color: '#0F172A',
    paddingVertical: 2,
  },
  captionDoneBtn: {
    backgroundColor: '#2563EB',
    borderRadius: 6,
    padding: 5,
  },
  controlBar: {
    marginTop: 14,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    padding: 9,
    gap: 7,
    maxWidth: '100%',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
  },
  controlGroup: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 5,
  },
  presetChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 7,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  presetChipActive: {
    backgroundColor: '#2563EB',
    borderColor: '#2563EB',
  },
  presetChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#334155',
  },
  presetChipTextActive: {
    color: '#FFFFFF',
  },
  stepGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginLeft: 2,
    backgroundColor: '#F8FAFC',
    borderRadius: 7,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  dimReadout: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#475569',
    minWidth: 38,
    textAlign: 'center',
  },
  alignGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: '#F8FAFC',
    borderRadius: 7,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 2,
  },
  miniIconBtn: {
    padding: 4,
    borderRadius: 5,
  },
  miniIconBtnActive: {
    backgroundColor: '#DBEAFE',
  },
  actionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 7,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  deleteChip: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  actionChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  dragTipText: {
    fontSize: 10.5,
    color: '#64748B',
    fontWeight: '500',
  },
});
