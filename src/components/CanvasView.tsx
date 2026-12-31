import React, { useRef, useState, useEffect, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  PanResponder,
  TouchableOpacity,
  Dimensions,
  useWindowDimensions,
  Platform,
  GestureResponderEvent,
} from 'react-native';
import Svg, { Path as SvgPath, Defs, Pattern, Circle as SvgCircle, Rect as SvgRect } from 'react-native-svg';
import { StickyCard } from './StickyCard';
import { useNoteStore, estimateNoteCardHeight } from '../store/useNoteStore';
import { Note, FreeHandStroke, CanvasNoteLink } from '../types/note';
import {
  Move,
  Sparkles,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  PenTool,
  ArrowRight,
  Highlighter,
  Eraser,
  Undo2,
  Redo2,
  Trash2,
  LayoutGrid,
  Volume2,
  VolumeX,
  Hand,
  Link2,
  Navigation,
  X,
  Plus,
  Compass,
  Sliders,
  Check,
  MoreHorizontal,
} from 'lucide-react-native';
import { recognizeShape } from '../utils/shapeRecognizer';
import { isOnboardingSampleNote } from '../utils/unifiedSearch';
import { triggerWritingScratch, stopWritingScratch, playWritingSoundPreview } from '../utils/writingSound';
import { triggerHaptic } from '../utils/haptics';
import { noteMatchesSearchQuery } from '../utils/unifiedSearch';
import { useWebEscapeKey } from '../utils/useWebEscapeKey';
import {
  ERASER_WIDTH_PRESETS,
  FIXED_PEN_COLORS,
  getActivePenWorkingSetting,
  getPenColorDisplayName,
  getThicknessPresetsForTool,
  isWorkingDifferentFromActiveSlot,
  splitPointsByEraser,
} from '../utils/penToolPrefs';
import { getToolDisplayLabel } from '../utils/toolbarMetrics';
import { RadialPenQuickMenu } from './RadialPenQuickMenu';
import {
  ActivePointerPoint,
  classifyPointerInput,
  isStylusEraserInput,
  resolveCanvasPointerAction,
  shouldCancelAccidentalStrokeOnSecondFinger,
  computeTwoFingerTransform,
  evaluateMultiFingerTap,
} from '../utils/touchGestureEngine';

const CANVAS_WIDTH = 2600;
const CANVAS_HEIGHT = 2600;
const CANVAS_CARD_WIDTH = 280;
const DEFAULT_CARD_HEIGHT = 200;

const getCanvasCardTitle = (note?: Note | null): string => {
  if (!note) return '카드';
  if (note.isLocked) return note.title?.trim() || '잠긴 메모';
  if (note.title?.trim()) return note.title.trim();
  const firstLine = (note.content || '')
    .split('\n')
    .map((line) => line.trim())
    .find(Boolean);
  if (firstLine) return firstLine.slice(0, 24);
  if (note.pdfName?.trim()) return note.pdfName.trim();
  return '제목 없는 메모';
};

const appendRoParticle = (label: string): string => {
  const clean = (label || '').trim();
  if (!clean) return '여기로';
  const lastChar = clean[clean.length - 1];
  const lastCode = clean.charCodeAt(clean.length - 1);
  if (lastCode >= 0xac00 && lastCode <= 0xd7a3) {
    const jong = (lastCode - 0xac00) % 28;
    return jong === 0 || jong === 8 ? `${clean}로` : `${clean}으로`;
  }
  if (/[036]/.test(lastChar)) {
    return `${clean}으로`;
  }
  if (/[1245789]/.test(lastChar)) {
    return `${clean}로`;
  }
  return `${clean}로`;
};

const computeCardLinkGeometry = (
  fromNote: Note,
  toNote: Note,
  cardHeights: Record<string, number>
) => {
  const x1 = fromNote.canvasX ?? 50;
  const y1 = fromNote.canvasY ?? 50;
  const h1 = cardHeights[fromNote.id] || DEFAULT_CARD_HEIGHT;
  const x2 = toNote.canvasX ?? 50;
  const y2 = toNote.canvasY ?? 50;
  const h2 = cardHeights[toNote.id] || DEFAULT_CARD_HEIGHT;

  const cx1 = x1 + CANVAS_CARD_WIDTH / 2;
  const cy1 = y1 + h1 / 2;
  const cx2 = x2 + CANVAS_CARD_WIDTH / 2;
  const cy2 = y2 + h2 / 2;

  const dx = cx2 - cx1;
  const dy = cy2 - cy1;
  const dist = Math.max(1, Math.hypot(dx, dy));

  const edgePoint = (cx: number, cy: number, h: number, vx: number, vy: number) => {
    const hw = CANVAS_CARD_WIDTH / 2 + 4;
    const hh = h / 2 + 4;
    const tx = Math.abs(vx) > 0.001 ? hw / Math.abs(vx) : Infinity;
    const ty = Math.abs(vy) > 0.001 ? hh / Math.abs(vy) : Infinity;
    const t = Math.min(0.45, Math.min(tx, ty));
    return { x: cx + vx * t, y: cy + vy * t };
  };

  const p1 = edgePoint(cx1, cy1, h1, dx, dy);
  const p2 = edgePoint(cx2, cy2, h2, -dx, -dy);

  // Subtle quadratic curve perpendicular to segment so overlapping links remain legible
  const nx = -dy / dist;
  const ny = dx / dist;
  const curveOffset = Math.min(28, dist * 0.08);
  const ctrlX = (p1.x + p2.x) / 2 + nx * curveOffset;
  const ctrlY = (p1.y + p2.y) / 2 + ny * curveOffset;

  const tangentAngle = Math.atan2(p2.y - ctrlY, p2.x - ctrlX);
  const arrowLen = 13;
  const arrowAngle = Math.PI / 6;
  const ax1 = p2.x - arrowLen * Math.cos(tangentAngle - arrowAngle);
  const ay1 = p2.y - arrowLen * Math.sin(tangentAngle - arrowAngle);
  const ax2 = p2.x - arrowLen * Math.cos(tangentAngle + arrowAngle);
  const ay2 = p2.y - arrowLen * Math.sin(tangentAngle + arrowAngle);

  const linePath = `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} Q ${ctrlX.toFixed(1)} ${ctrlY.toFixed(
    1
  )} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  const arrowHeadPath = `M ${ax1.toFixed(1)} ${ay1.toFixed(1)} L ${p2.x.toFixed(
    1
  )} ${p2.y.toFixed(1)} L ${ax2.toFixed(1)} ${ay2.toFixed(1)}`;
  const midX = 0.25 * p1.x + 0.5 * ctrlX + 0.25 * p2.x;
  const midY = 0.25 * p1.y + 0.5 * ctrlY + 0.25 * p2.y;

  return { linePath, arrowHeadPath, midX, midY, p1, p2 };
};

// 초경량 도트 그리드 배경 (기존 2,025개 DOM View → 단일 CSS/SVG 패턴 노드로 최적화)
const CanvasDotGridBackground = React.memo(() => {
  if (Platform.OS === 'web') {
    return (
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFillObject,
          {
            backgroundImage: 'radial-gradient(circle, rgba(148, 163, 184, 0.42) 1.6px, transparent 1.6px)',
            backgroundSize: '36px 36px',
            backgroundPosition: '12px 12px',
          } as any,
        ]}
      />
    );
  }
  return (
    <View style={StyleSheet.absoluteFillObject} pointerEvents="none">
      <Svg width={CANVAS_WIDTH} height={CANVAS_HEIGHT}>
        <Defs>
          <Pattern id="canvasDotGrid" width="36" height="36" patternUnits="userSpaceOnUse">
            <SvgCircle cx="18" cy="18" r="1.6" fill="rgba(148, 163, 184, 0.42)" />
          </Pattern>
        </Defs>
        <SvgRect width={CANVAS_WIDTH} height={CANVAS_HEIGHT} fill="url(#canvasDotGrid)" />
      </Svg>
    </View>
  );
});

interface CrossBoardCardLink {
  link: CanvasNoteLink;
  direction: 'outgoing' | 'incoming';
  partnerNote: Note;
  partnerBoardId: string;
  partnerBoardName: string;
  partnerTitle: string;
}

interface DraggableStickyProps {
  note: Note;
  zoomLevel: number;
  connectedLinks?: CanvasNoteLink[];
  crossBoardLinks?: CrossBoardCardLink[];
  isHighlighted?: boolean;
  highlightRole?: 'from' | 'to' | null;
  onCompleteLink?: (targetNote: Note) => void;
  onFocusConnection?: (note: Note) => void;
  onJumpToOppositeCard?: (note: Note, link: CanvasNoteLink) => void;
  onJumpToCrossBoardCard?: (entry: CrossBoardCardLink) => void;
  onMeasureHeight?: (noteId: string, height: number) => void;
  onDragStart?: () => void;
  onDragEnd: (id: string, x: number, y: number) => void;
  onBringToFront: (id: string) => void;
}

const DraggableSticky: React.FC<DraggableStickyProps> = React.memo(({
  note,
  zoomLevel,
  connectedLinks = [],
  crossBoardLinks = [],
  isHighlighted = false,
  highlightRole = null,
  onCompleteLink,
  onFocusConnection,
  onJumpToOppositeCard,
  onJumpToCrossBoardCard,
  onMeasureHeight,
  onDragStart,
  onDragEnd,
  onBringToFront,
}) => {
  const [position, setPosition] = useState({ x: note.canvasX || 50, y: note.canvasY || 50 });
  const [isDragging, setIsDragging] = useState(false);

  const currentPosRef = useRef({ x: note.canvasX || 50, y: note.canvasY || 50 });
  const startPosRef = useRef({ x: note.canvasX || 50, y: note.canvasY || 50 });
  const zoomRef = useRef(zoomLevel || 1);
  zoomRef.current = zoomLevel || 1;

  useEffect(() => {
    if (!isDragging) {
      const updated = { x: note.canvasX || 50, y: note.canvasY || 50 };
      setPosition(updated);
      currentPosRef.current = updated;
    }
  }, [note.canvasX, note.canvasY, isDragging]);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onStartShouldSetPanResponderCapture: () => true,
      onMoveShouldSetPanResponder: (_, gesture) => {
        return Math.abs(gesture.dx) > 1 || Math.abs(gesture.dy) > 1;
      },
      onMoveShouldSetPanResponderCapture: (_, gesture) => {
        return Math.abs(gesture.dx) > 1 || Math.abs(gesture.dy) > 1;
      },
      onPanResponderGrant: () => {
        setIsDragging(true);
        onBringToFront(note.id);
        onDragStart?.();
        startPosRef.current = { x: currentPosRef.current.x, y: currentPosRef.current.y };
      },
      onPanResponderMove: (_, gesture) => {
        const z = zoomRef.current || 1;
        const newX = Math.max(10, Math.min(CANVAS_WIDTH - 300, startPosRef.current.x + gesture.dx / z));
        const newY = Math.max(10, Math.min(CANVAS_HEIGHT - 320, startPosRef.current.y + gesture.dy / z));
        setPosition({ x: newX, y: newY });
        currentPosRef.current = { x: newX, y: newY };
      },
      onPanResponderTerminationRequest: () => false,
      onPanResponderRelease: (_, gesture) => {
        const z = zoomRef.current || 1;
        const finalX = Math.max(10, Math.min(CANVAS_WIDTH - 300, startPosRef.current.x + gesture.dx / z));
        const finalY = Math.max(10, Math.min(CANVAS_HEIGHT - 320, startPosRef.current.y + gesture.dy / z));
        setPosition({ x: finalX, y: finalY });
        currentPosRef.current = { x: finalX, y: finalY };
        onDragEnd(note.id, finalX, finalY);
        setIsDragging(false);
      },
      onPanResponderTerminate: () => {
        onDragEnd(note.id, currentPosRef.current.x, currentPosRef.current.y);
        setIsDragging(false);
      },
    })
  ).current;

  const pendingCanvasLinkFromId = useNoteStore((s) => s.pendingCanvasLinkFromId);
  const startCanvasLinkSelection = useNoteStore((s) => s.startCanvasLinkSelection);
  const completeCanvasLinkSelection = useNoteStore((s) => s.completeCanvasLinkSelection);
  const isLinkSource = pendingCanvasLinkFromId === note.id;
  const isLinkTargetCandidate =
    Boolean(pendingCanvasLinkFromId) && pendingCanvasLinkFromId !== note.id;
  const cardTitle = getCanvasCardTitle(note);

  return (
    <View
      onLayout={(e) => {
        const h = e?.nativeEvent?.layout?.height;
        if (typeof h === 'number' && h > 40) {
          onMeasureHeight?.(note.id, h);
        }
      }}
      style={[
        styles.draggableItem,
        {
          left: position?.x ?? note.canvasX ?? 50,
          top: position?.y ?? note.canvasY ?? 50,
          zIndex: isDragging ? 9999 : isHighlighted ? Math.max(9000, note.zIndex || 1) : note.zIndex || 1,
          transform: isDragging ? [{ scale: 1.03 }] : [{ scale: 1 }],
          opacity: isDragging ? 0.95 : 1,
        },
        isHighlighted && styles.draggableItemHighlighted,
        isLinkSource && styles.draggableItemLinkSource,
        isHighlighted && {
          borderWidth: 2.5,
          borderColor: highlightRole === 'from' ? '#2563EB' : '#059669',
          borderRadius: 14,
          shadowColor: highlightRole === 'from' ? '#2563EB' : '#059669',
          shadowOpacity: 0.28,
          shadowRadius: 10,
        },
        Platform.OS === 'web'
          ? ({
              transition: isDragging
                ? 'none'
                : 'left 0.22s cubic-bezier(0.22, 1, 0.36, 1), top 0.22s cubic-bezier(0.22, 1, 0.36, 1)',
            } as any)
          : null,
      ]}
    >
      {/* Top Control Bar: 열기 · 이동 · 드래그 없는 2단계 카드 연결 (WCAG 2.2 Dragging Movements 대안) */}
      <View style={styles.topControlBar}>
        <View {...(panResponder?.panHandlers || {})} style={styles.dragHandleTrigger} accessibilityLabel="카드 위치 이동">
          <View style={[styles.dragPill, isDragging && styles.dragPillActive]}>
            <Move size={11} color={isDragging ? '#FFFFFF' : '#475569'} />
            <Text style={[styles.dragText, isDragging && styles.dragTextActive]}>
              {isDragging ? '이동 중…' : '카드 위치 이동'}
            </Text>
          </View>
        </View>

        <TouchableOpacity
          style={[
            styles.canvasCardActionBtn,
            isLinkSource && { backgroundColor: '#DBEAFE', borderColor: '#3B82F6' },
            isLinkTargetCandidate && { backgroundColor: '#DCFCE7', borderColor: '#22C55E' },
          ]}
          onPress={() => {
            if (isLinkSource) {
              startCanvasLinkSelection(null);
            } else if (isLinkTargetCandidate) {
              if (onCompleteLink) {
                onCompleteLink(note);
              } else {
                completeCanvasLinkSelection(note.id, 'custom');
              }
            } else {
              startCanvasLinkSelection(note.id);
            }
          }}
          accessibilityRole="button"
          accessibilityLabel={
            isLinkSource
              ? `${cardTitle} 연결 취소`
              : isLinkTargetCandidate
              ? `${appendRoParticle(cardTitle)} 연결`
              : `${cardTitle} 카드 연결`
          }
        >
          <ArrowRight
            size={11}
            color={isLinkSource ? '#1D4ED8' : isLinkTargetCandidate ? '#15803D' : '#334155'}
          />
          <Text
            style={[
              styles.canvasCardActionText,
              isLinkSource && { color: '#1D4ED8' },
              isLinkTargetCandidate && { color: '#15803D' },
            ]}
          >
            {isLinkSource ? '연결 취소' : isLinkTargetCandidate ? '여기에 연결' : '카드 연결'}
          </Text>
        </TouchableOpacity>

        {connectedLinks.length > 0 && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <TouchableOpacity
              style={[
                styles.canvasLinkCountPill,
                isHighlighted && styles.canvasLinkCountPillHighlighted,
              ]}
              onPress={() => onFocusConnection?.(note)}
              accessibilityRole="button"
              accessibilityLabel={`${cardTitle} 연결 ${connectedLinks.length}개 보기`}
            >
              <Link2 size={10} color={isHighlighted ? '#FFFFFF' : '#1D4ED8'} />
              <Text
                style={[
                  styles.canvasLinkCountText,
                  isHighlighted && { color: '#FFFFFF' },
                ]}
              >
                {isHighlighted
                  ? highlightRole === 'from'
                    ? '방금 연결 · 출발 →'
                    : '→ 방금 연결 · 도착'
                  : `연결 ${connectedLinks.length}`}
              </Text>
            </TouchableOpacity>
            {onJumpToOppositeCard && (
              <TouchableOpacity
                style={[styles.canvasLinkCountPill, { backgroundColor: '#EEF2FF', borderColor: '#C7D2FE' }]}
                onPress={() => onJumpToOppositeCard(note, connectedLinks[connectedLinks.length - 1])}
                accessibilityRole="button"
                accessibilityLabel={`${cardTitle} 상대 카드로 이동`}
              >
                <Navigation size={10} color="#4338CA" />
                <Text style={[styles.canvasLinkCountText, { color: '#4338CA' }]}>상대 카드</Text>
              </TouchableOpacity>
            )}
          </View>
        )}
      </View>

      {/* Sticky Note Body */}
      <StickyCard note={note} isCanvasItem={true} />

      {/* 다른 보드에 있는 카드와의 연결 배지 및 바로 이동 */}
      {crossBoardLinks.length > 0 && (
        <View style={styles.crossBoardLinksCard}>
          <View style={styles.crossBoardLinksHeader}>
            <Link2 size={11} color="#4338CA" />
            <Text style={styles.crossBoardLinksHeading}>
              다른 보드 연결 {crossBoardLinks.length}건
            </Text>
          </View>
          {crossBoardLinks.map((entry) => (
            <View key={`xb_${entry.link.id}`} style={styles.crossBoardLinkRow}>
              <Text style={styles.crossBoardLinkText} numberOfLines={2}>
                {entry.direction === 'outgoing' ? '→' : '←'} {entry.partnerTitle} ({entry.partnerBoardName} · {entry.link.label})
              </Text>
              <TouchableOpacity
                style={styles.crossBoardJumpBtn}
                onPress={() => onJumpToCrossBoardCard?.(entry)}
                accessibilityRole="button"
                accessibilityLabel={`${entry.partnerTitle} 상대 카드로 이동`}
                accessibilityHint={`${entry.partnerBoardName} 보드의 ${entry.partnerTitle} 카드로 이동합니다`}
              >
                <Navigation size={10} color="#FFFFFF" />
                <Text style={styles.crossBoardJumpBtnText}>상대 카드로 이동</Text>
              </TouchableOpacity>
            </View>
          ))}
        </View>
      )}
    </View>
  );
});

// Quadratic Bézier curve & closed polygon smoothing engine
const strokePointsToPath = (
  points?: { x: number; y: number }[],
  isRuler?: boolean,
  isPolygon?: boolean
) => {
  if (!points || points.length === 0) return '';
  if (isRuler && points.length >= 2) {
    return `M ${points[0].x} ${points[0].y} L ${points[points.length - 1].x} ${points[points.length - 1].y}`;
  }
  const isClosedPoly =
    isPolygon ||
    (points.length >= 4 &&
      points.length <= 8 &&
      Math.hypot(points[0].x - points[points.length - 1].x, points[0].y - points[points.length - 1].y) < 2);
  if (isClosedPoly) {
    let polyPath = `M ${points[0].x} ${points[0].y}`;
    for (let i = 1; i < points.length; i++) {
      polyPath += ` L ${points[i].x} ${points[i].y}`;
    }
    return polyPath + ' Z';
  }
  if (points.length === 1) {
    return `M ${points[0].x} ${points[0].y} L ${points[0].x + 0.5} ${points[0].y + 0.5}`;
  }
  let path = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const xc = (points[i].x + points[i + 1].x) / 2;
    const yc = (points[i].y + points[i + 1].y) / 2;
    path += ` Q ${points[i].x} ${points[i].y}, ${xc} ${yc}`;
  }
  const last = points[points.length - 1];
  path += ` L ${last.x} ${last.y}`;
  return path;
};

// 화살표 연결선 및 일반 스트로크 통합 렌더 엔진
const renderStrokePath = (stroke: FreeHandStroke) => {
  const points = stroke.points;
  if (!points || points.length === 0) return '';

  if (stroke.tool === 'connector' && points.length >= 2) {
    const p0 = points[0];
    const p1 = points[points.length - 1];
    const angle = Math.atan2(p1.y - p0.y, p1.x - p0.x);
    const arrowLen = Math.max(16, stroke.width * 3.5);
    const arrowAngle = Math.PI / 6; // 30 degrees
    const ax1 = p1.x - arrowLen * Math.cos(angle - arrowAngle);
    const ay1 = p1.y - arrowLen * Math.sin(angle - arrowAngle);
    const ax2 = p1.x - arrowLen * Math.cos(angle + arrowAngle);
    const ay2 = p1.y - arrowLen * Math.sin(angle + arrowAngle);

    return `M ${p0.x} ${p0.y} L ${p1.x} ${p1.y} M ${ax1} ${ay1} L ${p1.x} ${p1.y} L ${ax2} ${ay2}`;
  }

  return strokePointsToPath(points, stroke.isRuler, stroke.isPolygon);
};

// 선분과 점 사이의 거리 계산
const distanceToSegment = (
  p: { x: number; y: number },
  v: { x: number; y: number },
  w: { x: number; y: number }
) => {
  const l2 = (w.x - v.x) ** 2 + (w.y - v.y) ** 2;
  if (l2 === 0) return Math.hypot(p.x - v.x, p.y - v.y);
  let t = ((p.x - v.x) * (w.x - v.x) + (p.y - v.y) * (w.y - v.y)) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (v.x + t * (w.x - v.x)), p.y - (v.y + t * (w.y - v.y)));
};

const strokeHitsEraser = (
  stroke: FreeHandStroke,
  ex: number,
  ey: number,
  radius = 28
) => {
  if (!stroke.points || stroke.points.length === 0) return false;
  const strokeHitRadius = radius + (stroke.width ? stroke.width / 2 : 2);
  if (stroke.points.length === 1) {
    return Math.hypot(stroke.points[0].x - ex, stroke.points[0].y - ey) < strokeHitRadius;
  }
  for (let i = 0; i < stroke.points.length - 1; i++) {
    const d = distanceToSegment({ x: ex, y: ey }, stroke.points[i], stroke.points[i + 1]);
    if (d < strokeHitRadius) {
      return true;
    }
  }
  return false;
};

// 확정된 화이트보드 필기 레이어 메모이제이션 (60fps 드로잉 중 불필요한 SVG 경로 재계산 차단)
const CommittedBoardStrokesLayer = React.memo(({ strokes }: { strokes: FreeHandStroke[] }) => {
  return (
    <>
      {strokes.map((s) => {
        const d = renderStrokePath(s);
        if (!d) return null;
        const isHl = s.tool === 'highlighter';
        return (
          <SvgPath
            key={s.id}
            d={d}
            stroke={s.color}
            strokeWidth={s.width}
            strokeOpacity={isHl ? 0.4 : 1.0}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        );
      })}
    </>
  );
});

export const CanvasView: React.FC = () => {
  const notes = useNoteStore((s) => s.notes);
  const boards = useNoteStore((s) => s.boards);
  const activeBoardId = useNoteStore((s) => s.activeBoardId);
  const setActiveBoardId = useNoteStore((s) => s.setActiveBoardId);
  const filters = useNoteStore((s) => s.filters);
  const allCanvasBoardStrokes = useNoteStore((s) => s.canvasBoardStrokes);
  const canvasNoteLinks = useNoteStore((s) => s.canvasNoteLinks);
  const pendingCanvasLinkFromId = useNoteStore((s) => s.pendingCanvasLinkFromId);
  const writingSoundEnabled = useNoteStore((s) => s.writingSoundEnabled);
  const stylusOnlyMode = useNoteStore((s) => s.stylusOnlyMode);

  const updateCanvasPosition = useNoteStore((s) => s.updateCanvasPosition);
  const arrangeCanvasNotes = useNoteStore((s) => s.arrangeCanvasNotes);
  const bringToFront = useNoteStore((s) => s.bringToFront);
  const duplicateNote = useNoteStore((s) => s.duplicateNote);
  const openEditNoteEditor = useNoteStore((s) => s.openEditNoteEditor);
  const setBoardCanvasStrokes = useNoteStore((s) => s.setBoardCanvasStrokes);
  const clearCanvasBoardStrokes = useNoteStore((s) => s.clearCanvasBoardStrokes);
  const setWritingSoundEnabled = useNoteStore((s) => s.setWritingSoundEnabled);
  const setStylusOnlyMode = useNoteStore((s) => s.setStylusOnlyMode);
  const startCanvasLinkSelection = useNoteStore((s) => s.startCanvasLinkSelection);
  const completeCanvasLinkSelection = useNoteStore((s) => s.completeCanvasLinkSelection);
  const removeCanvasNoteLink = useNoteStore((s) => s.removeCanvasNoteLink);
  const canvasZones = useNoteStore((s) => s.canvasZones);
  const addCanvasZone = useNoteStore((s) => s.addCanvasZone);
  const removeCanvasZone = useNoteStore((s) => s.removeCanvasZone);
  const uiPrefs = useNoteStore((s) => s.uiPrefs);
  const penPrefs = useNoteStore((s) => s.penPrefs);
  const applyPenFavoriteSlotAction = useNoteStore((s) => s.applyPenFavoriteSlotAction);
  const selectPenWorkingToolAction = useNoteStore((s) => s.selectPenWorkingToolAction);
  const setPenWorkingColorAction = useNoteStore((s) => s.setPenWorkingColorAction);
  const setPenWorkingWidthAction = useNoteStore((s) => s.setPenWorkingWidthAction);
  const savePenWorkingToSlotAction = useNoteStore((s) => s.savePenWorkingToSlotAction);
  const togglePenEraserAction = useNoteStore((s) => s.togglePenEraserAction);
  const updatePenEraserPrefsAction = useNoteStore((s) => s.updatePenEraserPrefsAction);
  const setPenRadialHandednessAction = useNoteStore((s) => s.setPenRadialHandednessAction);

  const [boardPenPopover, setBoardPenPopover] = useState<'color' | 'thickness' | 'eraser' | null>(null);
  const [isBoardMoreToolsOpen, setIsBoardMoreToolsOpen] = useState<boolean>(false);
  const [boardToolbarMode, setBoardToolbarMode] = useState<'fixed' | 'radial'>('fixed');
  const [boardRadialExpanded, setBoardRadialExpanded] = useState<boolean>(false);
  const [isBoardArrangeMenuOpen, setIsBoardArrangeMenuOpen] = useState<boolean>(false);

  useWebEscapeKey(Boolean(pendingCanvasLinkFromId), () => startCanvasLinkSelection(null), { priority: 0 });

  const { width: winWidth, height: winHeight } = useWindowDimensions();
  const [viewportSize, setViewportSize] = useState({
    width: winWidth || 720,
    height: Math.max(360, (winHeight || 731) - 160),
  });
  const [scrollSnapshot, setScrollSnapshot] = useState({ x: 0, y: 0 });
  const [cardHeights, setCardHeights] = useState<Record<string, number>>({});
  const [highlightedLink, setHighlightedLink] = useState<{
    linkId: string;
    fromNoteId: string;
    toNoteId: string;
  } | null>(null);
  const [linkFeedback, setLinkFeedback] = useState<{
    linkId: string;
    fromNoteId: string;
    toNoteId: string;
    fromTitle: string;
    toTitle: string;
  } | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    };
  }, []);

  const activeBoardKey = activeBoardId || 'all';
  const activeBoardKeyRef = useRef(activeBoardKey);
  activeBoardKeyRef.current = activeBoardKey;

  // 보드별 화이트보드 필기 및 구역 격리
  const canvasBoardStrokes = useMemo(
    () => allCanvasBoardStrokes.filter((s) => (s.boardId || 'all') === activeBoardKey),
    [allCanvasBoardStrokes, activeBoardKey]
  );
  const visibleBoardZones = useMemo(
    () => canvasZones.filter((z) => (z.boardId || 'all') === activeBoardKey),
    [canvasZones, activeBoardKey]
  );

  const commitCurrentBoardStrokes = useCallback(
    (nextBoardStrokes: FreeHandStroke[]) => {
      setBoardCanvasStrokes(activeBoardKeyRef.current, nextBoardStrokes);
    },
    [setBoardCanvasStrokes]
  );

  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [preFitViewport, setPreFitViewport] = useState<{ zoom: number; x: number; y: number } | null>(null);
  const [arrangePreview, setArrangePreview] = useState<
    Array<{ id: string; title: string; x: number; y: number; h: number }> | null
  >(null);
  const [arrangeUndoSnapshot, setArrangeUndoSnapshot] = useState<
    Array<{ id: string; x: number; y: number; rotation?: number; zIndex?: number }> | null
  >(null);
  const [pendingZoneDelete, setPendingZoneDelete] = useState<{
    id: string;
    name: string;
    cardCount: number;
  } | null>(null);
  const [pendingClearBoardConfirm, setPendingClearBoardConfirm] = useState<{
    boardKey: string;
    boardName: string;
    strokeCount: number;
  } | null>(null);
  const [isDraggingAny, setIsDraggingAny] = useState<boolean>(false);
  const [gestureToast, setGestureToast] = useState<string | null>(null);
  const outerScrollRef = useRef<ScrollView>(null);
  const innerScrollRef = useRef<ScrollView>(null);
  const boardScrollPosRef = useRef({ x: 0, y: 0 });
  const zoomLevelRef = useRef(zoomLevel);
  zoomLevelRef.current = zoomLevel;
  const stylusOnlyRef = useRef(stylusOnlyMode);
  stylusOnlyRef.current = stylusOnlyMode;
  const stylusAutoDetectedRef = useRef(false);
  const boardActivePointersRef = useRef<Map<number, ActivePointerPoint>>(new Map());
  const boardActiveStrokeRef = useRef<FreeHandStroke | null>(null);
  const boardStrokeStartAtRef = useRef<number>(0);
  const boardMultiRef = useRef<{
    active: boolean;
    startAt: number;
    maxFingers: number;
    maxTravel: number;
    prevMid: { x: number; y: number } | null;
    startDist: number;
    startZoom: number;
  }>({
    active: false,
    startAt: 0,
    maxFingers: 0,
    maxTravel: 0,
    prevMid: null,
    startDist: 0,
    startZoom: 1,
  });

  const showBoardToast = useCallback((msg: string) => {
    setGestureToast(msg);
    const t = setTimeout(() => setGestureToast(null), 1900);
    (t as any)?.unref?.();
  }, []);

  const triggerLinkHighlight = useCallback(
    (linkId: string, fromNoteId: string, toNoteId: string) => {
      setHighlightedLink({ linkId, fromNoteId, toNoteId });
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
      const t = setTimeout(() => {
        setHighlightedLink((prev) => (prev && prev.linkId === linkId ? null : prev));
      }, 5500);
      (t as any)?.unref?.();
    },
    []
  );

  const handleMeasureCardHeight = useCallback((noteId: string, h: number) => {
    setCardHeights((prev) => {
      if (prev[noteId] && Math.abs(prev[noteId] - h) < 4) return prev;
      return { ...prev, [noteId]: h };
    });
  }, []);

  const panBoardScrollBy = useCallback((dx: number, dy: number) => {
    const nextX = Math.max(0, Math.min(CANVAS_WIDTH, boardScrollPosRef.current.x - dx));
    const nextY = Math.max(0, Math.min(CANVAS_HEIGHT, boardScrollPosRef.current.y - dy));
    boardScrollPosRef.current = { x: nextX, y: nextY };
    if (Platform.OS === 'web') {
      const outerEl: any = (outerScrollRef.current as any)?.getScrollableNode?.();
      const innerEl: any = (innerScrollRef.current as any)?.getScrollableNode?.();
      if (outerEl) outerEl.scrollLeft = nextX;
      if (innerEl) innerEl.scrollTop = nextY;
      return;
    }
    outerScrollRef.current?.scrollTo({ x: nextX, animated: false });
    innerScrollRef.current?.scrollTo({ y: nextY, animated: false });
  }, []);

  const handleNoteDragStart = useCallback(() => setIsDraggingAny(true), []);
  const handleNoteDragEnd = useCallback(
    (id: string, x: number, y: number) => {
      setIsDraggingAny(false);
      updateCanvasPosition(id, x, y);
    },
    [updateCanvasPosition]
  );

  // DrawNote 화이트보드 모드: 'pan' (이동 및 스크롤) vs 'draw' (자유 필기 및 연결선)
  const [canvasMode, setCanvasMode] = useState<'pan' | 'draw'>('pan');
  const [boardTool, setBoardTool] = useState<'pen' | 'connector' | 'highlighter' | 'eraser'>(() =>
    penPrefs.isEraserActive
      ? 'eraser'
      : penPrefs.activeTool === 'highlighter'
      ? 'highlighter'
      : 'pen'
  );
  const isNarrowBoard = (winWidth || viewportSize.width || 720) < 640;
  const [connectorColor, setConnectorColor] = useState<string>('#2563EB');
  const [connectorWidth, setConnectorWidth] = useState<number>(3);
  const penWorkingSetting = getActivePenWorkingSetting(penPrefs);
  const boardColor = boardTool === 'connector' ? connectorColor : penWorkingSetting.color;
  const boardWidth = boardTool === 'connector' ? connectorWidth : penWorkingSetting.width;
  const boardSlotModified = isWorkingDifferentFromActiveSlot(penPrefs);
  const [autoSnapShape, setAutoSnapShape] = useState<boolean>(true);
  const [currentBoardStroke, setCurrentBoardStroke] = useState<FreeHandStroke | null>(null);
  const [boardUndoMap, setBoardUndoMap] = useState<Record<string, FreeHandStroke[][]>>({});
  const [boardRedoMap, setBoardRedoMap] = useState<Record<string, FreeHandStroke[][]>>({});

  const boardUndoStack = boardUndoMap[activeBoardKey] || [];
  const boardRedoStack = boardRedoMap[activeBoardKey] || [];

  useEffect(() => {
    boardActiveStrokeRef.current = null;
    isErasingRef.current = false;
    hasErasedInThisBoardDragRef.current = false;
    setCurrentBoardStroke(null);
  }, [activeBoardKey]);

  const pushBoardUndoSnapshot = useCallback((snapshot: FreeHandStroke[]) => {
    const key = activeBoardKeyRef.current;
    setBoardUndoMap((prev) => ({
      ...prev,
      [key]: [...(prev[key] || []), snapshot],
    }));
    setBoardRedoMap((prev) => ({
      ...prev,
      [key]: [],
    }));
  }, []);

  const filteredNotes = useMemo(() => {
    const hideSamples = Boolean(uiPrefs?.hideOnboardingSamples);
    return notes.filter((note) => {
      if (note.isDeleted) return false;
      if (note.isArchived && !filters.showArchived) return false;
      if (hideSamples && isOnboardingSampleNote(note)) return false;

      if (activeBoardId !== 'all' && note.boardId !== activeBoardId) return false;
      if (filters.searchQuery.trim()) {
        if (!noteMatchesSearchQuery(notes, note, filters.searchQuery)) return false;
      }
      if (filters.selectedTag && (!note.tags || !note.tags.includes(filters.selectedTag))) return false;
      if (filters.selectedColor && note.color !== filters.selectedColor) return false;
      if (filters.onlyPinned && !note.isPinned) return false;
      if (filters.onlyHasImages && (!note.images || note.images.length === 0)) return false;
      if (filters.onlyChecklist && (!note.checklist || note.checklist.length === 0)) return false;
      return true;
    });
  }, [notes, activeBoardId, filters, uiPrefs?.hideOnboardingSamples]);

  const visibleNoteMap = useMemo(() => {
    const map = new Map<string, Note>();
    filteredNotes.forEach((n) => map.set(n.id, n));
    return map;
  }, [filteredNotes]);

  const allActiveNoteMap = useMemo(() => {
    const map = new Map<string, Note>();
    notes.forEach((n) => {
      if (!n.isDeleted && !n.isArchived) {
        map.set(n.id, n);
      }
    });
    return map;
  }, [notes]);

  const boardNameMap = useMemo(() => {
    const map = new Map<string, string>();
    boards.forEach((b) => map.set(b.id, b.name));
    return map;
  }, [boards]);

  const visibleCanvasLinks = useMemo(() => {
    return (canvasNoteLinks || []).filter(
      (lnk) => visibleNoteMap.has(lnk.fromNoteId) && visibleNoteMap.has(lnk.toNoteId)
    );
  }, [canvasNoteLinks, visibleNoteMap]);

  const linksByNoteId = useMemo(() => {
    const map = new Map<string, CanvasNoteLink[]>();
    for (const lnk of visibleCanvasLinks) {
      if (!map.has(lnk.fromNoteId)) map.set(lnk.fromNoteId, []);
      if (!map.has(lnk.toNoteId)) map.set(lnk.toNoteId, []);
      map.get(lnk.fromNoteId)!.push(lnk);
      map.get(lnk.toNoteId)!.push(lnk);
    }
    return map;
  }, [visibleCanvasLinks]);

  const crossBoardLinksByNoteId = useMemo(() => {
    const map = new Map<string, CrossBoardCardLink[]>();
    for (const lnk of canvasNoteLinks || []) {
      const fromVisible = visibleNoteMap.has(lnk.fromNoteId);
      const toVisible = visibleNoteMap.has(lnk.toNoteId);
      if (fromVisible && toVisible) continue;
      if (!fromVisible && !toVisible) continue;

      const visibleNoteId = fromVisible ? lnk.fromNoteId : lnk.toNoteId;
      const partnerId = fromVisible ? lnk.toNoteId : lnk.fromNoteId;
      const partnerNote = allActiveNoteMap.get(partnerId);
      if (!partnerNote) continue;

      const partnerBoardId = partnerNote.boardId || 'ideas';
      const partnerBoardName = boardNameMap.get(partnerBoardId) || partnerBoardId;
      const entry: CrossBoardCardLink = {
        link: lnk,
        direction: fromVisible ? 'outgoing' : 'incoming',
        partnerNote,
        partnerBoardId,
        partnerBoardName,
        partnerTitle: getCanvasCardTitle(partnerNote),
      };
      if (!map.has(visibleNoteId)) map.set(visibleNoteId, []);
      map.get(visibleNoteId)!.push(entry);
    }
    return map;
  }, [canvasNoteLinks, visibleNoteMap, allActiveNoteMap, boardNameMap]);

  const pendingJumpCardRef = useRef<{
    noteId: string;
    linkId: string;
    fromNoteId: string;
    toNoteId: string;
    targetBoardName: string;
    partnerTitle: string;
  } | null>(null);
  const lastAutoFocusedKeyRef = useRef<string | null>(null);

  const scrollCanvasViewportTo = useCallback(
    (targetX: number, targetY: number, z: number, animated = true) => {
      const effectiveAnimated = animated && !uiPrefs?.reducedMotion;
      const vw = viewportSize.width || 720;
      const vh = viewportSize.height || 520;
      const maxX = Math.max(0, CANVAS_WIDTH * z - vw);
      const maxY = Math.max(0, CANVAS_HEIGHT * z - vh);
      const clampedX = Math.max(0, Math.min(maxX, targetX));
      const clampedY = Math.max(0, Math.min(maxY, targetY));
      boardScrollPosRef.current = { x: clampedX, y: clampedY };
      setScrollSnapshot({ x: clampedX, y: clampedY });
      if (Platform.OS === 'web') {
        const outerEl: any = (outerScrollRef.current as any)?.getScrollableNode?.();
        const innerEl: any = (innerScrollRef.current as any)?.getScrollableNode?.();
        if (outerEl && typeof outerEl.scrollLeft === 'number') outerEl.scrollLeft = clampedX;
        if (innerEl && typeof innerEl.scrollTop === 'number') innerEl.scrollTop = clampedY;
      }
      outerScrollRef.current?.scrollTo?.({ x: clampedX, animated: effectiveAnimated });
      innerScrollRef.current?.scrollTo?.({ y: clampedY, animated: effectiveAnimated });
    },
    [viewportSize, uiPrefs?.reducedMotion]
  );

  // 보드에 처음 진입하거나 보드 전환 시 모든 카드가 화면 밖에 있으면 첫 카드 위치로 자동 스크롤 (카드 좌표는 변경하지 않음)
  useEffect(() => {
    const pendingJump = pendingJumpCardRef.current;
    if (pendingJump) {
      const targetNote = visibleNoteMap.get(pendingJump.noteId);
      if (targetNote) {
        pendingJumpCardRef.current = null;
        lastAutoFocusedKeyRef.current = activeBoardKey;
        const z = zoomLevelRef.current || 1;
        const vw = viewportSize.width || 720;
        const vh = viewportSize.height || 520;
        const h = cardHeights[targetNote.id] || DEFAULT_CARD_HEIGHT;
        const targetX = ((targetNote.canvasX ?? 50) + CANVAS_CARD_WIDTH / 2) * z - vw / 2;
        const targetY = ((targetNote.canvasY ?? 50) + h / 2) * z - vh / 2;
        scrollCanvasViewportTo(targetX, targetY, z, true);
        triggerLinkHighlight(pendingJump.linkId, pendingJump.fromNoteId, pendingJump.toNoteId);
        showBoardToast(`🔗 ${pendingJump.targetBoardName} · ${pendingJump.partnerTitle} 카드로 이동했습니다`);
        return;
      }
    }

    if (filteredNotes.length === 0) {
      lastAutoFocusedKeyRef.current = `${activeBoardKey}:empty`;
      return;
    }

    const focusKey = `${activeBoardKey}:ready`;
    if (lastAutoFocusedKeyRef.current === focusKey) return;
    lastAutoFocusedKeyRef.current = focusKey;

    const z = zoomLevelRef.current || 1;
    const sx = boardScrollPosRef.current.x;
    const sy = boardScrollPosRef.current.y;
    const vw = viewportSize.width || 720;
    const vh = viewportSize.height || 520;

    const anyVisible = filteredNotes.some((n) => {
      const x = (n.canvasX ?? 50) * z;
      const y = (n.canvasY ?? 50) * z;
      const w = CANVAS_CARD_WIDTH * z;
      const h = (cardHeights[n.id] || DEFAULT_CARD_HEIGHT) * z;
      const overlapX = Math.min(x + w, sx + vw) - Math.max(x, sx);
      const overlapY = Math.min(y + h, sy + vh) - Math.max(y, sy);
      return overlapX >= 24 && overlapY >= 24;
    });

    if (!anyVisible) {
      const topCard = [...filteredNotes].sort(
        (a, b) =>
          (a.canvasY ?? 50) +
          (a.canvasX ?? 50) * 0.25 -
          ((b.canvasY ?? 50) + (b.canvasX ?? 50) * 0.25)
      )[0];
      const tx = Math.max(0, (topCard.canvasX ?? 50) * z - 36);
      const ty = Math.max(0, (topCard.canvasY ?? 50) * z - 36);
      scrollCanvasViewportTo(tx, ty, z, false);
      showBoardToast(`📍 화면 밖 카드 "${getCanvasCardTitle(topCard)}" 위치로 이동했습니다`);
    }
  }, [
    activeBoardKey,
    filteredNotes,
    visibleNoteMap,
    viewportSize,
    cardHeights,
    scrollCanvasViewportTo,
    triggerLinkHighlight,
    showBoardToast,
  ]);

  const handleFitAllCards = useCallback(() => {
    if (filteredNotes.length === 0) {
      showBoardToast('현재 보드에 표시할 카드가 없습니다');
      return;
    }
    setPreFitViewport({
      zoom: zoomLevelRef.current || 1,
      x: boardScrollPosRef.current.x,
      y: boardScrollPosRef.current.y,
    });
    const vw = viewportSize.width || 720;
    const vh = viewportSize.height || 520;
    const minX = Math.min(...filteredNotes.map((n) => n.canvasX ?? 50));
    const minY = Math.min(...filteredNotes.map((n) => n.canvasY ?? 50));
    const maxX = Math.max(...filteredNotes.map((n) => (n.canvasX ?? 50) + CANVAS_CARD_WIDTH));
    const maxY = Math.max(
      ...filteredNotes.map((n) => (n.canvasY ?? 50) + (cardHeights[n.id] || DEFAULT_CARD_HEIGHT))
    );
    const spanW = Math.max(CANVAS_CARD_WIDTH, maxX - minX + 64);
    const spanH = Math.max(DEFAULT_CARD_HEIGHT, maxY - minY + 64);
    const fitZoom = Number(
      Math.max(0.25, Math.min(1, Math.min(vw / spanW, vh / spanH))).toFixed(2)
    );
    setZoomLevel(fitZoom);
    zoomLevelRef.current = fitZoom;

    const midX = ((minX + maxX) / 2) * fitZoom;
    const midY = ((minY + maxY) / 2) * fitZoom;
    scrollCanvasViewportTo(midX - vw / 2, midY - vh / 2, fitZoom, true);
    showBoardToast(`🔍 전체 카드 ${filteredNotes.length}장을 화면에 맞췄습니다 (${Math.round(fitZoom * 100)}%)`);
  }, [filteredNotes, viewportSize, cardHeights, scrollCanvasViewportTo, showBoardToast]);

  const handleRestorePreFitViewport = useCallback(() => {
    if (!preFitViewport) return;
    const { zoom, x, y } = preFitViewport;
    setZoomLevel(zoom);
    zoomLevelRef.current = zoom;
    scrollCanvasViewportTo(x, y, zoom, true);
    setPreFitViewport(null);
    showBoardToast(`↩️ 이전 화면 배율(${Math.round(zoom * 100)}%)과 위치로 돌아왔습니다.`);
  }, [preFitViewport, scrollCanvasViewportTo, showBoardToast]);

  const handlePreviewAutoArrange = useCallback(() => {
    if (filteredNotes.length === 0) {
      showBoardToast('정렬할 카드가 없습니다.');
      return;
    }
    const colBottomY = [40, 40, 40, 40];
    const preview: Array<{ id: string; title: string; x: number; y: number; h: number }> = [];
    for (const note of filteredNotes) {
      let targetCol = 0;
      for (let c = 1; c < colBottomY.length; c++) {
        if (colBottomY[c] < colBottomY[targetCol]) targetCol = c;
      }
      const x = 40 + targetCol * 320;
      const y = colBottomY[targetCol];
      const h = estimateNoteCardHeight(note);
      colBottomY[targetCol] = y + h + 28;
      preview.push({ id: note.id, title: getCanvasCardTitle(note), x, y, h });
    }
    setArrangePreview(preview);
  }, [filteredNotes, showBoardToast]);

  const handleApplyAutoArrange = useCallback(() => {
    const snap = filteredNotes.map((n) => ({
      id: n.id,
      x: n.canvasX ?? 50,
      y: n.canvasY ?? 50,
      rotation: n.rotation ?? 0,
      zIndex: n.zIndex ?? 0,
    }));
    setArrangeUndoSnapshot(snap);
    arrangeCanvasNotes(filteredNotes.map((n) => n.id));
    setArrangePreview(null);
    showBoardToast(`📐 카드 ${snap.length}장을 격자로 정렬했습니다. 필요 시 '정렬 되돌리기'를 누르세요.`);
  }, [filteredNotes, arrangeCanvasNotes, showBoardToast]);

  const handleUndoAutoArrange = useCallback(() => {
    if (!arrangeUndoSnapshot || arrangeUndoSnapshot.length === 0) return;
    const snapMap = new Map(arrangeUndoSnapshot.map((it) => [it.id, it]));
    const { updateNote } = useNoteStore.getState();
    for (const item of arrangeUndoSnapshot) {
      updateCanvasPosition(item.id, item.x, item.y);
      const prev = snapMap.get(item.id);
      if (prev && (prev.rotation !== undefined || prev.zIndex !== undefined)) {
        updateNote(item.id, {
          ...(prev.rotation !== undefined ? { rotation: prev.rotation } : {}),
          ...(prev.zIndex !== undefined ? { zIndex: prev.zIndex } : {}),
        });
      }
    }
    setArrangeUndoSnapshot(null);
    showBoardToast('↩️ 자동 정렬 이전 카드 위치·회전·순서로 되돌렸습니다.');
  }, [arrangeUndoSnapshot, updateCanvasPosition, showBoardToast]);

  // 118 · 보이는 카드들을 가로·세로 균등 간격으로 정렬 배치 (1단계 실행 취소 지원)
  const handleDistributeCardsEvenly = useCallback(() => {
    if (filteredNotes.length < 2) return;
    setArrangeUndoSnapshot(
      filteredNotes.map((n) => ({ id: n.id, x: n.canvasX ?? 50, y: n.canvasY ?? 50 }))
    );
    const ordered = [...filteredNotes].sort(
      (a, b) => (a.canvasY ?? 50) - (b.canvasY ?? 50) || (a.canvasX ?? 50) - (b.canvasX ?? 50)
    );
    const cols = Math.max(2, Math.min(4, Math.ceil(Math.sqrt(ordered.length))));
    const baseX = Math.max(32, Math.min(...ordered.map((n) => n.canvasX ?? 60)));
    const baseY = Math.max(32, Math.min(...ordered.map((n) => n.canvasY ?? 60)));
    const gapX = 48;
    const gapY = 38;
    const colWidth = CANVAS_CARD_WIDTH + gapX;
    let curY = baseY;
    for (let rowStart = 0; rowStart < ordered.length; rowStart += cols) {
      const rowNotes = ordered.slice(rowStart, rowStart + cols);
      let rowMaxH = DEFAULT_CARD_HEIGHT;
      rowNotes.forEach((n, colIdx) => {
        const x = Math.min(CANVAS_WIDTH - CANVAS_CARD_WIDTH - 24, baseX + colIdx * colWidth);
        const y = Math.min(CANVAS_HEIGHT - DEFAULT_CARD_HEIGHT - 24, curY);
        updateCanvasPosition(n.id, Math.round(x), Math.round(y));
        rowMaxH = Math.max(rowMaxH, cardHeights[n.id] || DEFAULT_CARD_HEIGHT);
      });
      curY += rowMaxH + gapY;
    }
    showBoardToast(`📐 카드 ${ordered.length}장을 가로·세로 균등 간격으로 정돈했습니다.`);
  }, [filteredNotes, cardHeights, updateCanvasPosition, showBoardToast]);

  const handleRequestZoneDelete = useCallback(
    (zone: { id: string; name: string; x: number; y: number; width: number; height: number }) => {
      const insideCount = filteredNotes.filter((n) => {
        const cx = (n.canvasX ?? 50) + CANVAS_CARD_WIDTH / 2;
        const cy = (n.canvasY ?? 50) + (cardHeights[n.id] || DEFAULT_CARD_HEIGHT) / 2;
        return cx >= zone.x && cx <= zone.x + zone.width && cy >= zone.y && cy <= zone.y + zone.height;
      }).length;
      setPendingZoneDelete({ id: zone.id, name: zone.name, cardCount: insideCount });
    },
    [filteredNotes, cardHeights]
  );

  // 120 · 현재 보드 카메라 주변에 캔버스 구역 생성 및 구역 빠른 이동
  const handleCreateQuickZone = useCallback(() => {
    const idx = visibleBoardZones.length;
    const presetNames = ['💡 아이디어 구역', '🔎 검토 구역', '✅ 확정 구역'];
    const presetColors = ['#DBEAFE', '#FEF3C7', '#D1FAE5', '#F3E8FF'];
    const z = zoomLevelRef.current || 1;
    const vw = (viewportSize.width || 720) / z;
    const vh = (viewportSize.height || 520) / z;
    const camX = (boardScrollPosRef.current.x || 0) / z;
    const camY = (boardScrollPosRef.current.y || 0) / z;
    const zoneW = 540;
    const zoneH = 380;
    const zoneX = Math.max(24, Math.min(CANVAS_WIDTH - zoneW - 24, Math.round(camX + Math.max(24, (vw - zoneW) / 2))));
    const zoneY = Math.max(24, Math.min(CANVAS_HEIGHT - zoneH - 24, Math.round(camY + Math.max(24, (vh - zoneH) / 2))));
    const name = presetNames[idx] || `📌 작업 구역 ${idx + 1}`;
    const created = addCanvasZone({
      boardId: activeBoardKeyRef.current,
      name,
      x: zoneX,
      y: zoneY,
      width: zoneW,
      height: zoneH,
      color: presetColors[idx % presetColors.length],
    });
    showBoardToast(`🗺️ '${created.name}' 구역을 현재 위치에 추가했습니다.`);
  }, [visibleBoardZones.length, viewportSize, addCanvasZone, showBoardToast]);

  const handleJumpToZone = useCallback(
    (zone: { name: string; x: number; y: number; width: number; height: number }) => {
      const z = zoomLevelRef.current || 1;
      const vw = viewportSize.width || 720;
      const vh = viewportSize.height || 520;
      const targetX = (zone.x + zone.width / 2) * z - vw / 2;
      const targetY = (zone.y + zone.height / 2) * z - vh / 2;
      scrollCanvasViewportTo(targetX, targetY, z, true);
      showBoardToast(`🗺️ '${zone.name}' 구역으로 이동했습니다.`);
    },
    [viewportSize, scrollCanvasViewportTo, showBoardToast]
  );

  const handleJumpToCrossBoardCard = useCallback(
    (entry: CrossBoardCardLink) => {
      pendingJumpCardRef.current = {
        noteId: entry.partnerNote.id,
        linkId: entry.link.id,
        fromNoteId: entry.link.fromNoteId,
        toNoteId: entry.link.toNoteId,
        targetBoardName: entry.partnerBoardName,
        partnerTitle: entry.partnerTitle,
      };
      setActiveBoardId(entry.partnerBoardId);
    },
    [setActiveBoardId]
  );

  const pendingSourceNote = useMemo(
    () =>
      pendingCanvasLinkFromId
        ? notes.find((n) => n.id === pendingCanvasLinkFromId && !n.isDeleted) || null
        : null,
    [pendingCanvasLinkFromId, notes]
  );

  useEffect(() => {
    if (!linkFeedback) return;
    const stillExists = canvasNoteLinks.some((l) => l.id === linkFeedback.linkId);
    if (!stillExists) {
      setLinkFeedback(null);
      setHighlightedLink(null);
    }
  }, [canvasNoteLinks, linkFeedback]);

  const isCardOutsideViewport = useCallback(
    (note: Note | undefined) => {
      if (!note) return false;
      const z = zoomLevel || 1;
      const x = (note.canvasX ?? 50) * z;
      const y = (note.canvasY ?? 50) * z;
      const w = CANVAS_CARD_WIDTH * z;
      const h = (cardHeights[note.id] || DEFAULT_CARD_HEIGHT) * z;
      const sx = scrollSnapshot.x;
      const sy = scrollSnapshot.y;
      const vw = viewportSize.width || 720;
      const vh = viewportSize.height || 520;
      return x < sx || x + w > sx + vw || y < sy || y + h > sy + vh;
    },
    [zoomLevel, cardHeights, scrollSnapshot, viewportSize]
  );

  const scrollToConnectedPair = useCallback(
    (fromNote?: Note, toNote?: Note) => {
      if (!fromNote && !toNote) return;
      const nodes = [fromNote, toNote].filter(Boolean) as Note[];
      const z = zoomLevelRef.current || 1;
      const vw = viewportSize.width || 720;
      const vh = viewportSize.height || 520;
      const xs = nodes.map((n) => (n.canvasX ?? 50) * z);
      const ys = nodes.map((n) => (n.canvasY ?? 50) * z);
      const rightXs = nodes.map((n) => ((n.canvasX ?? 50) + CANVAS_CARD_WIDTH) * z);
      const bottomYs = nodes.map(
        (n) => ((n.canvasY ?? 50) + (cardHeights[n.id] || DEFAULT_CARD_HEIGHT)) * z
      );
      const midX = (Math.min(...xs) + Math.max(...rightXs)) / 2;
      const midY = (Math.min(...ys) + Math.max(...bottomYs)) / 2;
      const targetX = Math.max(0, Math.min(Math.max(0, CANVAS_WIDTH * z - vw), midX - vw / 2));
      const targetY = Math.max(0, Math.min(Math.max(0, CANVAS_HEIGHT * z - vh), midY - vh / 2));
      boardScrollPosRef.current = { x: targetX, y: targetY };
      setScrollSnapshot({ x: targetX, y: targetY });
      if (Platform.OS === 'web') {
        const outerEl: any = (outerScrollRef.current as any)?.getScrollableNode?.();
        const innerEl: any = (innerScrollRef.current as any)?.getScrollableNode?.();
        if (outerEl && typeof outerEl.scrollLeft === 'number') outerEl.scrollLeft = targetX;
        if (innerEl && typeof innerEl.scrollTop === 'number') innerEl.scrollTop = targetY;
      }
      outerScrollRef.current?.scrollTo?.({ x: targetX, animated: true });
      innerScrollRef.current?.scrollTo?.({ y: targetY, animated: true });
    },
    [viewportSize, cardHeights]
  );

  const handleCompleteCardLink = useCallback(
    (targetNote: Note) => {
      const sourceId = useNoteStore.getState().pendingCanvasLinkFromId;
      const sourceNote = sourceId
        ? notes.find((n) => n.id === sourceId)
        : undefined;
      const created = completeCanvasLinkSelection(targetNote.id, 'custom');
      if (!created) return;
      const fromTitle = getCanvasCardTitle(sourceNote);
      const toTitle = getCanvasCardTitle(targetNote);
      setLinkFeedback({
        linkId: created.id,
        fromNoteId: created.fromNoteId,
        toNoteId: created.toNoteId,
        fromTitle,
        toTitle,
      });
      triggerLinkHighlight(created.id, created.fromNoteId, created.toNoteId);
    },
    [notes, completeCanvasLinkSelection, triggerLinkHighlight]
  );

  const handleFocusCardConnection = useCallback(
    (cardNote: Note) => {
      const cardLinks = linksByNoteId.get(cardNote.id) || [];
      if (cardLinks.length === 0) return;
      const targetLink = cardLinks[cardLinks.length - 1];
      const fromNote = visibleNoteMap.get(targetLink.fromNoteId);
      const toNote = visibleNoteMap.get(targetLink.toNoteId);
      triggerLinkHighlight(targetLink.id, targetLink.fromNoteId, targetLink.toNoteId);
      setLinkFeedback({
        linkId: targetLink.id,
        fromNoteId: targetLink.fromNoteId,
        toNoteId: targetLink.toNoteId,
        fromTitle: getCanvasCardTitle(fromNote),
        toTitle: getCanvasCardTitle(toNote),
      });
      if (isCardOutsideViewport(fromNote) || isCardOutsideViewport(toNote)) {
        scrollToConnectedPair(fromNote, toNote);
      }
    },
    [linksByNoteId, visibleNoteMap, triggerLinkHighlight, isCardOutsideViewport, scrollToConnectedPair]
  );

  const handleJumpToOppositeCard = useCallback(
    (sourceCard: Note, link: CanvasNoteLink) => {
      const oppositeId = link.fromNoteId === sourceCard.id ? link.toNoteId : link.fromNoteId;
      const oppositeNote = visibleNoteMap.get(oppositeId);
      const fromNote = visibleNoteMap.get(link.fromNoteId);
      const toNote = visibleNoteMap.get(link.toNoteId);
      triggerLinkHighlight(link.id, link.fromNoteId, link.toNoteId);
      setLinkFeedback({
        linkId: link.id,
        fromNoteId: link.fromNoteId,
        toNoteId: link.toNoteId,
        fromTitle: getCanvasCardTitle(fromNote),
        toTitle: getCanvasCardTitle(toNote),
      });
      if (!oppositeNote) return;
      const z = zoomLevelRef.current || 1;
      const vw = viewportSize.width || 720;
      const vh = viewportSize.height || 520;
      const h = cardHeights[oppositeNote.id] || DEFAULT_CARD_HEIGHT;
      const tx = ((oppositeNote.canvasX ?? 50) + CANVAS_CARD_WIDTH / 2) * z - vw / 2;
      const ty = ((oppositeNote.canvasY ?? 50) + h / 2) * z - vh / 2;
      scrollCanvasViewportTo(tx, ty, z, true);
      showBoardToast(
        `🔗 ${link.fromNoteId === sourceCard.id ? '도착 카드' : '출발 카드'} '${getCanvasCardTitle(oppositeNote)}' 위치로 이동했습니다.`
      );
    },
    [visibleNoteMap, triggerLinkHighlight, viewportSize, cardHeights, scrollCanvasViewportTo, showBoardToast]
  );

  const feedbackHasOffscreenCard = useMemo(() => {
    if (!linkFeedback) return false;
    const f = visibleNoteMap.get(linkFeedback.fromNoteId);
    const t = visibleNoteMap.get(linkFeedback.toNoteId);
    return isCardOutsideViewport(f) || isCardOutsideViewport(t);
  }, [linkFeedback, visibleNoteMap, isCardOutsideViewport]);

  const handleZoomIn = () => {
    setZoomLevel((prev) => Math.min(1.4, Number((prev + 0.15).toFixed(2))));
  };

  const handleZoomOut = () => {
    setZoomLevel((prev) => Math.max(0.35, Number((prev - 0.15).toFixed(2))));
  };

  const handleResetZoom = () => {
    setZoomLevel(1);
    if (filteredNotes.length > 0) {
      const anyAtOriginVisible = filteredNotes.some((n) => {
        const x = n.canvasX ?? 50;
        const y = n.canvasY ?? 50;
        return x < (viewportSize.width || 720) - 24 && y < (viewportSize.height || 520) - 24;
      });
      if (!anyAtOriginVisible) {
        const topCard = [...filteredNotes].sort(
          (a, b) => (a.canvasY ?? 50) - (b.canvasY ?? 50)
        )[0];
        scrollCanvasViewportTo(
          Math.max(0, (topCard.canvasX ?? 50) - 36),
          Math.max(0, (topCard.canvasY ?? 50) - 36),
          1,
          true
        );
        return;
      }
    }
    scrollCanvasViewportTo(0, 0, 1, true);
  };

  const handleSelectBoardTool = (nextTool: 'pen' | 'connector' | 'highlighter' | 'eraser') => {
    if (nextTool === 'eraser') {
      if (boardTool === 'eraser') {
        togglePenEraserAction(false);
        const restored = useNoteStore.getState().penPrefs.activeTool;
        setBoardTool(restored === 'highlighter' ? 'highlighter' : 'pen');
      } else {
        togglePenEraserAction(true);
        setBoardTool('eraser');
      }
      setBoardPenPopover(null);
      return;
    }
    if (nextTool === 'connector') {
      if (boardTool === 'eraser') {
        togglePenEraserAction(false);
      }
      setBoardTool('connector');
      setBoardPenPopover(null);
      return;
    }
    selectPenWorkingToolAction(nextTool);
    setBoardTool(nextTool);
    setBoardPenPopover(null);
  };

  const handleExitBoardEraserToPen = () => {
    togglePenEraserAction(false);
    const restored = useNoteStore.getState().penPrefs.activeTool;
    setBoardTool(restored === 'highlighter' ? 'highlighter' : 'pen');
    setBoardPenPopover(null);
  };

  const handleSelectBoardColor = (color: string) => {
    if (boardTool === 'eraser') {
      setBoardPenPopover('eraser');
      showBoardToast('🧹 지우개 사용 중입니다. 펜 슬롯이나 [직전 펜 복귀]를 눌러 필기로 돌아가세요.');
      return;
    }
    if (boardTool === 'connector') {
      setConnectorColor(color);
    } else {
      setPenWorkingColorAction(color);
    }
    if (boardToolbarMode === 'fixed') {
      setBoardPenPopover(null);
    }
  };

  const handleSelectBoardWidth = (w: number) => {
    if (boardTool === 'eraser') {
      setBoardPenPopover('eraser');
      showBoardToast('🧹 지우개 사용 중입니다. 펜 슬롯이나 [직전 펜 복귀]를 눌러 필기로 돌아가세요.');
      return;
    }
    if (boardTool === 'connector') {
      setConnectorWidth(w);
    } else {
      setPenWorkingWidthAction(w);
    }
  };

  // PanResponder 및 Web 이벤트 최신 상태 동기화용 Mutable Refs
  const boardToolRef = useRef(boardTool);
  boardToolRef.current = boardTool;

  const penPrefsRef = useRef(penPrefs);
  penPrefsRef.current = penPrefs;

  const boardColorRef = useRef(boardColor);
  boardColorRef.current = boardColor;

  const boardWidthRef = useRef(boardWidth);
  boardWidthRef.current = boardWidth;

  const autoSnapShapeRef = useRef(autoSnapShape);
  autoSnapShapeRef.current = autoSnapShape;

  const writingSoundEnabledRef = useRef(writingSoundEnabled);
  writingSoundEnabledRef.current = writingSoundEnabled;

  const canvasModeRef = useRef(canvasMode);
  canvasModeRef.current = canvasMode;

  const strokesRef = useRef(canvasBoardStrokes);
  strokesRef.current = canvasBoardStrokes;

  const dragStartBoardStrokesRef = useRef<FreeHandStroke[]>([]);
  const hasErasedInThisBoardDragRef = useRef(false);
  const isErasingRef = useRef(false);
  const rafBoardIdRef = useRef<number | null>(null);

  // 화이트보드 실행 취소 (Undo / Redo - 보드별 스냅샷 기반)
  const handleBoardUndo = () => {
    const key = activeBoardKeyRef.current;
    const curUndo = boardUndoMap[key] || [];
    if (curUndo.length === 0) return;
    const prev = curUndo[curUndo.length - 1];
    setBoardUndoMap((m) => ({ ...m, [key]: (m[key] || []).slice(0, -1) }));
    setBoardRedoMap((m) => ({ ...m, [key]: [...(m[key] || []), strokesRef.current] }));
    strokesRef.current = prev;
    commitCurrentBoardStrokes(prev);
  };

  const handleBoardRedo = () => {
    const key = activeBoardKeyRef.current;
    const curRedo = boardRedoMap[key] || [];
    if (curRedo.length === 0) return;
    const next = curRedo[curRedo.length - 1];
    setBoardRedoMap((m) => ({ ...m, [key]: (m[key] || []).slice(0, -1) }));
    setBoardUndoMap((m) => ({ ...m, [key]: [...(m[key] || []), strokesRef.current] }));
    strokesRef.current = next;
    commitCurrentBoardStrokes(next);
  };

  // 화이트보드 현재 보드 필기 전체 지우기 (보드 이름 + 획 수 확인 후 삭제)
  const handleBoardClear = () => {
    const key = activeBoardKeyRef.current;
    const strokeCount = strokesRef.current.length;
    if (strokeCount === 0) {
      showBoardToast('현재 보드에 지울 필기가 없습니다.');
      return;
    }
    const boardName = key === 'all' ? '전체 보드' : boardNameMap.get(key) || key;
    setPendingClearBoardConfirm({ boardKey: key, boardName, strokeCount });
  };

  const confirmBoardClear = () => {
    if (!pendingClearBoardConfirm) return;
    const { boardKey, boardName, strokeCount } = pendingClearBoardConfirm;
    setCurrentBoardStroke(null);
    if (strokesRef.current.length > 0) {
      pushBoardUndoSnapshot(strokesRef.current);
      strokesRef.current = [];
      clearCanvasBoardStrokes(boardKey);
    }
    setPendingClearBoardConfirm(null);
    showBoardToast(`🧹 '${boardName}' 보드의 필기 ${strokeCount}획을 지웠습니다.`);
  };

  // 캔버스 보드 지우개 연속 드래그 동기 삭제 (획 전체 / 부분 지우개 + 형광펜만 지우기 + 반경 공유)
  const handleBoardEraseAt = (x: number, y: number) => {
    const currentList = strokesRef.current;
    const prefs = penPrefsRef.current;
    const radius = prefs?.eraserRadius || 28;
    const mode = prefs?.eraserMode || 'stroke';
    const onlyHighlighter = Boolean(prefs?.eraseHighlighterOnly);
    const matchesEraserTarget = (s: FreeHandStroke) => !onlyHighlighter || s.tool === 'highlighter';

    if (mode === 'standard') {
      let changed = false;
      const nextList: FreeHandStroke[] = [];
      for (const s of currentList) {
        if (!matchesEraserTarget(s) || !strokeHitsEraser(s, x, y, radius)) {
          nextList.push(s);
          continue;
        }
        changed = true;
        if (!s.points || s.points.length <= 1 || s.tool === 'connector') {
          continue;
        }
        const segments = splitPointsByEraser(s.points, x, y, radius);
        segments.forEach((seg, segIdx) => {
          nextList.push({
            ...s,
            id: `${s.id}_p${segIdx}_${Date.now()}`,
            points: seg,
          });
        });
      }
      if (!changed) return;
      hasErasedInThisBoardDragRef.current = true;
      strokesRef.current = nextList;
      commitCurrentBoardStrokes(nextList);
      return;
    }

    const toErase = currentList.filter(
      (s) => matchesEraserTarget(s) && strokeHitsEraser(s, x, y, radius)
    );
    if (toErase.length === 0) return;

    hasErasedInThisBoardDragRef.current = true;
    const erasedIds = new Set(toErase.map((s) => s.id));
    const remaining = currentList.filter((s) => !erasedIds.has(s.id));
    strokesRef.current = remaining;
    commitCurrentBoardStrokes(remaining);
  };

  // 보드 필기 모드 PanResponder (Mobile/Touch: 1손가락=필기, 펜전용ON 시 손가락=이동, 2손가락=이동+핀치줌, 2/3손가락 탭=Undo/Redo + 햅틱)
  const handleBoardUndoRef = useRef(handleBoardUndo);
  handleBoardUndoRef.current = handleBoardUndo;
  const handleBoardRedoRef = useRef(handleBoardRedo);
  handleBoardRedoRef.current = handleBoardRedo;

  const boardPanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: (evt) => {
        if (canvasModeRef.current !== 'draw') return false;
        const nativeEvt: any = evt.nativeEvent;
        const touches = nativeEvt.touches || [];
        if (touches.length >= 2) return true;
        const kind = classifyPointerInput(nativeEvt);
        if (kind === 'pen' && !stylusOnlyRef.current && !stylusAutoDetectedRef.current) {
          stylusAutoDetectedRef.current = true;
          setStylusOnlyMode(true);
          triggerHaptic('stylusDetected');
          showBoardToast('✏️ 전용 펜 감지 · 펜=필기 · 손가락=캔버스 이동');
        }
        if (stylusOnlyRef.current && kind === 'touch') {
          triggerHaptic('gesturePanStart');
          return false;
        }
        return true;
      },
      onStartShouldSetPanResponderCapture: (evt) => {
        if (canvasModeRef.current !== 'draw') return false;
        const nativeEvt: any = evt.nativeEvent;
        const touches = nativeEvt.touches || [];
        if (touches.length >= 2) return true;
        const kind = classifyPointerInput(nativeEvt);
        if (stylusOnlyRef.current && kind === 'touch') return false;
        return true;
      },
      onMoveShouldSetPanResponder: (evt) => {
        if (canvasModeRef.current !== 'draw') return false;
        const nativeEvt: any = evt.nativeEvent;
        const touches = nativeEvt.touches || [];
        if (touches.length >= 2) return true;
        const kind = classifyPointerInput(nativeEvt);
        if (stylusOnlyRef.current && kind === 'touch') return false;
        return true;
      },
      onMoveShouldSetPanResponderCapture: (evt) => {
        if (canvasModeRef.current !== 'draw') return false;
        const nativeEvt: any = evt.nativeEvent;
        const touches = nativeEvt.touches || [];
        if (touches.length >= 2) return true;
        const kind = classifyPointerInput(nativeEvt);
        if (stylusOnlyRef.current && kind === 'touch') return false;
        return true;
      },
      onPanResponderGrant: (evt: GestureResponderEvent) => {
        const nativeEvt: any = evt.nativeEvent;
        const touches = nativeEvt.touches || [];
        if (touches.length >= 2) {
          boardActiveStrokeRef.current = null;
          setCurrentBoardStroke(null);
          const p1 = { x: touches[0].pageX, y: touches[0].pageY };
          const p2 = { x: touches[1].pageX, y: touches[1].pageY };
          boardMultiRef.current = {
            active: true,
            startAt: Date.now(),
            maxFingers: touches.length,
            maxTravel: 0,
            prevMid: { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 },
            startDist: Math.max(10, Math.hypot(p1.x - p2.x, p1.y - p2.y)),
            startZoom: zoomLevelRef.current,
          };
          triggerHaptic('gesturePanStart');
          return;
        }
        const kind = classifyPointerInput(nativeEvt);
        if (kind === 'palm') return;
        const { locationX, locationY } = evt.nativeEvent;
        boardStrokeStartAtRef.current = Date.now();
        if (boardToolRef.current === 'eraser' || isStylusEraserInput(nativeEvt)) {
          isErasingRef.current = true;
          dragStartBoardStrokesRef.current = strokesRef.current;
          hasErasedInThisBoardDragRef.current = false;
          handleBoardEraseAt(locationX, locationY);
          return;
        }

        const newStroke: FreeHandStroke = {
          id: 'bstroke_' + Date.now(),
          points: [{ x: locationX, y: locationY }],
          color: boardColorRef.current,
          width:
            boardToolRef.current === 'connector'
              ? boardWidthRef.current * 1.2
              : boardWidthRef.current,
          tool: boardToolRef.current,
          isRuler: boardToolRef.current === 'connector',
        };
        boardActiveStrokeRef.current = newStroke;
        setCurrentBoardStroke(newStroke);
      },
      onPanResponderMove: (evt: GestureResponderEvent) => {
        const nativeEvt: any = evt.nativeEvent;
        const touches = nativeEvt.touches || [];
        if (touches.length >= 2) {
          if (boardActiveStrokeRef.current) {
            const elapsed = Date.now() - boardStrokeStartAtRef.current;
            if (
              shouldCancelAccidentalStrokeOnSecondFinger({
                strokePointCount: boardActiveStrokeRef.current.points.length,
                strokeElapsedMs: elapsed,
              })
            ) {
              boardActiveStrokeRef.current = null;
              setCurrentBoardStroke(null);
            }
          }
          const p1 = { x: touches[0].pageX, y: touches[0].pageY };
          const p2 = { x: touches[1].pageX, y: touches[1].pageY };
          if (!boardMultiRef.current.active || !boardMultiRef.current.prevMid) {
            boardMultiRef.current = {
              active: true,
              startAt: Date.now(),
              maxFingers: touches.length,
              maxTravel: 0,
              prevMid: { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 },
              startDist: Math.max(10, Math.hypot(p1.x - p2.x, p1.y - p2.y)),
              startZoom: zoomLevelRef.current,
            };
            triggerHaptic('gesturePanStart');
          } else {
            boardMultiRef.current.maxFingers = Math.max(
              boardMultiRef.current.maxFingers,
              touches.length
            );
            const tf = computeTwoFingerTransform({
              p1,
              p2,
              prevMid: boardMultiRef.current.prevMid,
              startDist: boardMultiRef.current.startDist,
              startZoom: boardMultiRef.current.startZoom,
              prevZoom: zoomLevelRef.current,
              minZoom: 0.65,
              maxZoom: 1.5,
            });
            boardMultiRef.current.prevMid = { x: tf.midX, y: tf.midY };
            boardMultiRef.current.maxTravel += Math.hypot(tf.panDeltaX, tf.panDeltaY);
            setZoomLevel(tf.nextZoom);
            panBoardScrollBy(tf.panDeltaX, tf.panDeltaY);
            if (tf.snappedToOne) triggerHaptic('zoomSnap');
          }
          return;
        }
        if (boardMultiRef.current.active) return;
        const { locationX, locationY } = evt.nativeEvent;
        if (isErasingRef.current || boardToolRef.current === 'eraser') {
          handleBoardEraseAt(locationX, locationY);
          return;
        }

        setCurrentBoardStroke((prev) => {
          if (!prev) return null;
          const lastPt = prev.points[prev.points.length - 1];
          if (lastPt) {
            triggerWritingScratch(
              locationX - lastPt.x,
              locationY - lastPt.y,
              writingSoundEnabledRef.current,
              prev.tool
            );
          }
          const updated =
            prev.tool === 'connector'
              ? { ...prev, points: [prev.points[0], { x: locationX, y: locationY }] }
              : { ...prev, points: [...prev.points, { x: locationX, y: locationY }] };
          boardActiveStrokeRef.current = updated;
          return updated;
        });
      },
      onPanResponderRelease: () => {
        stopWritingScratch();
        if (boardMultiRef.current.active) {
          const tapAction = evaluateMultiFingerTap({
            maxFingerCount: boardMultiRef.current.maxFingers,
            durationMs: Date.now() - boardMultiRef.current.startAt,
            maxTravelPx: boardMultiRef.current.maxTravel,
          });
          boardMultiRef.current.active = false;
          boardMultiRef.current.prevMid = null;
          if (tapAction === 'undo') {
            handleBoardUndoRef.current();
            triggerHaptic('undo');
            showBoardToast('↩️ 2손가락 탭: 실행 취소');
          } else if (tapAction === 'redo') {
            handleBoardRedoRef.current();
            triggerHaptic('redo');
            showBoardToast('↪️ 3손가락 탭: 다시 실행');
          }
          return;
        }
        if (isErasingRef.current || boardToolRef.current === 'eraser') {
          isErasingRef.current = false;
          if (hasErasedInThisBoardDragRef.current) {
            pushBoardUndoSnapshot(dragStartBoardStrokesRef.current);
            hasErasedInThisBoardDragRef.current = false;
          }
          return;
        }

        setCurrentBoardStroke((active) => {
          boardActiveStrokeRef.current = null;
          if (active && active.points.length > 0) {
            let finalStroke = active;
            if (
              autoSnapShapeRef.current &&
              (active.tool === 'pen' || active.tool === 'highlighter')
            ) {
              const recognized = recognizeShape(active.points);
              if (recognized) {
                finalStroke = {
                  ...active,
                  points: recognized.points,
                  isPolygon:
                    recognized.isPolygon ??
                    (recognized.type === 'rectangle' || recognized.type === 'triangle'),
                };
                triggerHaptic('shapeSnap');
              }
            }
            pushBoardUndoSnapshot(strokesRef.current);
            const next = [...strokesRef.current, finalStroke];
            strokesRef.current = next;
            commitCurrentBoardStrokes(next);
          }
          return null;
        });
      },
    })
  ).current;

  // 데스크톱·태블릿 Web Pointer/Stylus/Multi-Touch 드로잉 및 2손가락 패닝·확대 핸들러
  const boardDrawRectRef = useRef<DOMRect | null>(null);
  const boardWebLastPtRef = useRef<{ x: number; y: number } | null>(null);
  const boardFingerPanRef = useRef<{ active: boolean; pointerId: number; lastX: number; lastY: number }>({
    active: false,
    pointerId: -1,
    lastX: 0,
    lastY: 0,
  });

  const handleWebPointerDown = (e: any) => {
    if (Platform.OS !== 'web' || canvasModeRef.current !== 'draw') return;

    const ptrDesc = {
      pointerType: e?.pointerType || e?.nativeEvent?.pointerType || 'mouse',
      button: typeof e?.button === 'number' ? e.button : e?.nativeEvent?.button ?? 0,
      buttons: typeof e?.buttons === 'number' ? e.buttons : e?.nativeEvent?.buttons ?? 0,
      width: Number(e?.width || e?.nativeEvent?.width || 0),
      height: Number(e?.height || e?.nativeEvent?.height || 0),
    };
    const kind = classifyPointerInput(ptrDesc);
    const pointerId = typeof e?.pointerId === 'number' ? e.pointerId : 1;

    if (kind === 'pen' && !stylusOnlyRef.current && !stylusAutoDetectedRef.current) {
      stylusAutoDetectedRef.current = true;
      setStylusOnlyMode(true);
      triggerHaptic('stylusDetected');
      showBoardToast('✏️ 전용 펜 감지 · 펜=필기 · 손가락=캔버스 이동');
    }

    if (kind === 'touch') {
      boardActivePointersRef.current.set(pointerId, {
        id: pointerId,
        x: e.clientX,
        y: e.clientY,
        kind,
        downAt: Date.now(),
        startX: e.clientX,
        startY: e.clientY,
      });
    }

    const activeTouches = Array.from(boardActivePointersRef.current.values());
    if (activeTouches.length >= 2) {
      boardFingerPanRef.current.active = false;
      if (boardActiveStrokeRef.current) {
        const elapsed = Date.now() - boardStrokeStartAtRef.current;
        if (
          shouldCancelAccidentalStrokeOnSecondFinger({
            strokePointCount: boardActiveStrokeRef.current.points.length,
            strokeElapsedMs: elapsed,
          })
        ) {
          boardActiveStrokeRef.current = null;
          setCurrentBoardStroke(null);
        }
      }
      const p1 = activeTouches[0];
      const p2 = activeTouches[1];
      if (!boardMultiRef.current.active) {
        triggerHaptic('gesturePanStart');
      }
      boardMultiRef.current = {
        active: true,
        startAt: boardMultiRef.current.active ? boardMultiRef.current.startAt : Date.now(),
        maxFingers: Math.max(boardMultiRef.current.maxFingers, activeTouches.length),
        maxTravel: boardMultiRef.current.active ? boardMultiRef.current.maxTravel : 0,
        prevMid: { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 },
        startDist: Math.max(10, Math.hypot(p1.x - p2.x, p1.y - p2.y)),
        startZoom: zoomLevelRef.current,
      };
      return;
    }

    const action = resolveCanvasPointerAction({
      kind,
      activeTouchCount: Math.max(1, activeTouches.length),
      stylusOnlyMode: stylusOnlyRef.current,
      isStylusEraser: isStylusEraserInput(ptrDesc),
    });

    if (action === 'ignore') return;

    if (action === 'pan') {
      triggerHaptic('gesturePanStart');
      boardFingerPanRef.current = {
        active: true,
        pointerId,
        lastX: e.clientX,
        lastY: e.clientY,
      };
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    boardDrawRectRef.current = rect;
    const z = zoomLevelRef.current || 1;
    const x = (e.clientX - rect.left) / z;
    const y = (e.clientY - rect.top) / z;
    boardStrokeStartAtRef.current = Date.now();

    if (action === 'erase' || boardToolRef.current === 'eraser') {
      if (action === 'erase') triggerHaptic('eraser');
      isErasingRef.current = true;
      dragStartBoardStrokesRef.current = strokesRef.current;
      hasErasedInThisBoardDragRef.current = false;
      handleBoardEraseAt(x, y);
      return;
    }

    const newStroke: FreeHandStroke = {
      id: 'bstroke_' + Date.now(),
      points: [{ x, y }],
      color: boardColorRef.current,
      width:
        boardToolRef.current === 'connector'
          ? boardWidthRef.current * 1.2
          : boardWidthRef.current,
      tool: boardToolRef.current,
      isRuler: boardToolRef.current === 'connector',
    };
    boardActiveStrokeRef.current = newStroke;
    boardWebLastPtRef.current = { x, y };
    setCurrentBoardStroke(newStroke);
  };

  const handleWebPointerMove = (e: any) => {
    if (Platform.OS !== 'web' || canvasModeRef.current !== 'draw') return;

    const pointerId = typeof e?.pointerId === 'number' ? e.pointerId : 1;
    if (boardActivePointersRef.current.has(pointerId)) {
      const ptr = boardActivePointersRef.current.get(pointerId)!;
      const moveDist = Math.hypot(e.clientX - ptr.x, e.clientY - ptr.y);
      ptr.x = e.clientX;
      ptr.y = e.clientY;
      if (boardMultiRef.current.active) {
        boardMultiRef.current.maxTravel += moveDist;
      }
    }

    const activeTouches = Array.from(boardActivePointersRef.current.values());
    if (boardMultiRef.current.active && activeTouches.length >= 2 && boardMultiRef.current.prevMid) {
      e.preventDefault?.();
      const tf = computeTwoFingerTransform({
        p1: activeTouches[0],
        p2: activeTouches[1],
        prevMid: boardMultiRef.current.prevMid,
        startDist: boardMultiRef.current.startDist,
        startZoom: boardMultiRef.current.startZoom,
        prevZoom: zoomLevelRef.current,
        minZoom: 0.65,
        maxZoom: 1.5,
      });
      boardMultiRef.current.prevMid = { x: tf.midX, y: tf.midY };
      setZoomLevel(tf.nextZoom);
      panBoardScrollBy(tf.panDeltaX, tf.panDeltaY);
      if (tf.snappedToOne) triggerHaptic('zoomSnap');
      return;
    }

    if (boardFingerPanRef.current.active && boardFingerPanRef.current.pointerId === pointerId) {
      e.preventDefault?.();
      const dx = e.clientX - boardFingerPanRef.current.lastX;
      const dy = e.clientY - boardFingerPanRef.current.lastY;
      boardFingerPanRef.current.lastX = e.clientX;
      boardFingerPanRef.current.lastY = e.clientY;
      panBoardScrollBy(dx, dy);
      return;
    }

    if (boardMultiRef.current.active) return;

    const rect = boardDrawRectRef.current || e.currentTarget.getBoundingClientRect();
    const z = zoomLevelRef.current || 1;
    const curX = (e.clientX - rect.left) / z;
    const curY = (e.clientY - rect.top) / z;

    if (isErasingRef.current) {
      handleBoardEraseAt(curX, curY);
      return;
    }

    const activeStroke = boardActiveStrokeRef.current;
    if (!activeStroke || !boardWebLastPtRef.current) return;

    const dx = curX - boardWebLastPtRef.current.x;
    const dy = curY - boardWebLastPtRef.current.y;
    if (Math.hypot(dx, dy) < 1.2) return;

    triggerWritingScratch(dx, dy, writingSoundEnabledRef.current, activeStroke.tool);
    boardWebLastPtRef.current = { x: curX, y: curY };

    if (activeStroke.tool === 'connector') {
      boardActiveStrokeRef.current = {
        ...activeStroke,
        points: [activeStroke.points[0], { x: curX, y: curY }],
      };
    } else {
      activeStroke.points.push({ x: curX, y: curY });
      boardActiveStrokeRef.current = { ...activeStroke };
    }

    if (rafBoardIdRef.current === null && typeof requestAnimationFrame !== 'undefined') {
      rafBoardIdRef.current = requestAnimationFrame(() => {
        rafBoardIdRef.current = null;
        if (boardActiveStrokeRef.current) {
          setCurrentBoardStroke({ ...boardActiveStrokeRef.current });
        }
      });
    } else if (typeof requestAnimationFrame === 'undefined' && boardActiveStrokeRef.current) {
      setCurrentBoardStroke(boardActiveStrokeRef.current);
    }
  };

  const handleWebPointerUp = (e?: any) => {
    if (Platform.OS !== 'web') return;
    const pointerId = typeof e?.pointerId === 'number' ? e.pointerId : null;
    if (pointerId !== null && boardActivePointersRef.current.has(pointerId)) {
      boardActivePointersRef.current.delete(pointerId);
    }
    if (boardFingerPanRef.current.active && (pointerId === null || boardFingerPanRef.current.pointerId === pointerId)) {
      boardFingerPanRef.current.active = false;
      return;
    }
    if (boardMultiRef.current.active) {
      if (boardActivePointersRef.current.size === 0) {
        const tapAction = evaluateMultiFingerTap({
          maxFingerCount: boardMultiRef.current.maxFingers,
          durationMs: Date.now() - boardMultiRef.current.startAt,
          maxTravelPx: boardMultiRef.current.maxTravel,
        });
        boardMultiRef.current.active = false;
        boardMultiRef.current.prevMid = null;
        boardMultiRef.current.maxFingers = 0;
        if (tapAction === 'undo') {
          handleBoardUndoRef.current();
          triggerHaptic('undo');
          showBoardToast('↩️ 2손가락 탭: 실행 취소');
        } else if (tapAction === 'redo') {
          handleBoardRedoRef.current();
          triggerHaptic('redo');
          showBoardToast('↪️ 3손가락 탭: 다시 실행');
        }
      }
      return;
    }

    stopWritingScratch();
    if (rafBoardIdRef.current !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(rafBoardIdRef.current);
      rafBoardIdRef.current = null;
    }

    if (isErasingRef.current) {
      isErasingRef.current = false;
      if (hasErasedInThisBoardDragRef.current) {
        pushBoardUndoSnapshot(dragStartBoardStrokesRef.current);
        hasErasedInThisBoardDragRef.current = false;
      }
      return;
    }

    const activeStroke = boardActiveStrokeRef.current;
    boardActiveStrokeRef.current = null;
    boardWebLastPtRef.current = null;
    if (activeStroke && activeStroke.points.length > 0) {
      let finalStroke = activeStroke;
      if (
        autoSnapShapeRef.current &&
        (activeStroke.tool === 'pen' || activeStroke.tool === 'highlighter')
      ) {
        const recognized = recognizeShape(activeStroke.points);
        if (recognized) {
          finalStroke = {
            ...activeStroke,
            points: recognized.points,
            isPolygon:
              recognized.isPolygon ??
              (recognized.type === 'rectangle' || recognized.type === 'triangle'),
          };
          triggerHaptic('shapeSnap');
        }
      }
      pushBoardUndoSnapshot(strokesRef.current);
      const next = [...strokesRef.current, finalStroke];
      strokesRef.current = next;
      commitCurrentBoardStrokes(next);
      setCurrentBoardStroke(null);
    }
  };

  return (
    <View style={styles.container}>
      {/* Top Banner & Mode Toggle Bar */}
      <View style={styles.bannerGuide}>
        <View style={styles.bannerLeft}>
          <View
            testID="canvas-mode-status-badge"
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
              paddingHorizontal: 8,
              paddingVertical: 3,
              borderRadius: 999,
              backgroundColor: canvasMode === 'pan' ? '#ECFDF5' : '#EFF6FF',
              borderWidth: 1,
              borderColor: canvasMode === 'pan' ? '#6EE7B7' : '#93C5FD',
            }}
          >
            <Text
              style={{
                fontSize: 11,
                fontWeight: '800',
                color: canvasMode === 'pan' ? '#047857' : '#1D4ED8',
              }}
            >
              {canvasMode === 'pan' ? '🖐️ 이동 중' : '✏️ 필기 중'}
            </Text>
          </View>
          <Text style={styles.bannerGuideText}>
            {canvasMode === 'pan'
              ? '카드를 끌어 배치하거나 [격자 자동 정렬] 미리보기를 확인하세요.'
              : `보드 필기 활성 (${boardTool === 'eraser' ? `${penPrefs.eraserMode === 'standard' ? '부분 지우개' : '획 전체'} · ${penPrefs.eraserRadius}px` : `${boardWidth}px`})`}
          </Text>
        </View>

        {/* Fit-All View Button (좌표를 바꾸지 않고 화면 배율과 위치만 맞춤) */}
        <TouchableOpacity
          style={styles.fitAllBtn}
          onPress={handleFitAllCards}
          accessibilityRole="button"
          accessibilityLabel="전체 카드 보기"
        >
          <Navigation size={12} color="#047857" />
          <Text style={styles.fitAllBtnText}>전체 카드 보기</Text>
        </TouchableOpacity>
        {preFitViewport && (
          <TouchableOpacity
            testID="canvas-fit-restore-btn"
            style={[styles.fitAllBtn, { backgroundColor: '#EFF6FF', borderColor: '#93C5FD' }]}
            onPress={handleRestorePreFitViewport}
            accessibilityRole="button"
            accessibilityLabel="전체 보기 전 화면으로 복귀"
          >
            <RotateCcw size={12} color="#1D4ED8" />
            <Text style={[styles.fitAllBtnText, { color: '#1D4ED8' }]}>
              이전 화면 ({Math.round(preFitViewport.zoom * 100)}%)
            </Text>
          </TouchableOpacity>
        )}

        {/* Auto-Arrange Grid Button (미리보기 + 1단계 실행 취소) */}
        <TouchableOpacity
          style={styles.autoArrangeBtn}
          onPress={handlePreviewAutoArrange}
          accessibilityRole="button"
          accessibilityLabel="격자 자동 정렬"
        >
          <LayoutGrid size={12} color="#1D4ED8" />
          <Text style={styles.autoArrangeBtnText}>격자 자동 정렬</Text>
        </TouchableOpacity>
        {arrangeUndoSnapshot && (
          <TouchableOpacity
            testID="canvas-arrange-undo-btn"
            style={[styles.autoArrangeBtn, { backgroundColor: '#FEF2F2', borderColor: '#FCA5A5' }]}
            onPress={handleUndoAutoArrange}
            accessibilityRole="button"
            accessibilityLabel="자동 정렬 되돌리기"
          >
            <Undo2 size={12} color="#DC2626" />
            <Text style={[styles.autoArrangeBtnText, { color: '#B91C1C' }]}>정렬 되돌리기</Text>
          </TouchableOpacity>
        )}

        {/* 118 · 카드 등간격 정렬 버튼 */}
        {filteredNotes.length >= 2 && (
          <TouchableOpacity
            style={styles.autoArrangeBtn}
            onPress={handleDistributeCardsEvenly}
            accessibilityRole="button"
            accessibilityLabel="카드 간격 균등 배치"
          >
            <Text style={styles.autoArrangeBtnText}>간격 맞춤</Text>
          </TouchableOpacity>
        )}

        {/* 120 · 구역 생성 버튼 */}
        <TouchableOpacity
          style={[styles.autoArrangeBtn, { backgroundColor: '#F5F3FF', borderColor: '#DDD6FE' }]}
          onPress={handleCreateQuickZone}
          accessibilityRole="button"
          accessibilityLabel="캔버스 구역 추가"
        >
          <Plus size={12} color="#6D28D9" />
          <Text style={[styles.autoArrangeBtnText, { color: '#6D28D9' }]}>구역 추가</Text>
        </TouchableOpacity>

        {/* Mode Switch Pills */}
        <View style={styles.modeToggleGroup}>
          <TouchableOpacity
            style={[styles.modeToggleBtn, canvasMode === 'pan' && styles.modeToggleBtnActive]}
            onPress={() => setCanvasMode('pan')}
          >
            <Move size={12} color={canvasMode === 'pan' ? '#FFFFFF' : '#475569'} />
            <Text
              style={[
                styles.modeToggleBtnText,
                canvasMode === 'pan' && styles.modeToggleBtnTextActive,
              ]}
            >
              이동/탐색
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.modeToggleBtn, canvasMode === 'draw' && styles.modeToggleBtnActive]}
            onPress={() => setCanvasMode('draw')}
          >
            <PenTool size={12} color={canvasMode === 'draw' ? '#FFFFFF' : '#475569'} />
            <Text
              style={[
                styles.modeToggleBtnText,
                canvasMode === 'draw' && styles.modeToggleBtnTextActive,
              ]}
            >
              보드 필기
            </Text>
          </TouchableOpacity>
        </View>

        {/* Zoom Controls */}
        <View style={styles.zoomControlGroup}>
          <TouchableOpacity style={styles.zoomBtn} onPress={handleZoomOut}>
            <ZoomOut size={13} color="#475569" />
          </TouchableOpacity>
          <TouchableOpacity style={styles.zoomResetBtn} onPress={handleResetZoom}>
            <Text style={styles.zoomText}>{Math.round(zoomLevel * 100)}%</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.zoomBtn} onPress={handleZoomIn}>
            <ZoomIn size={13} color="#475569" />
          </TouchableOpacity>
          <TouchableOpacity style={styles.zoomBtn} onPress={handleResetZoom} accessibilityRole="button" accessibilityLabel="캔버스 확대 및 위치 초기화">
            <RotateCcw size={13} color="#475569" />
          </TouchableOpacity>
        </View>
      </View>

      {/* 120 · 보드 구역 빠른 이동 바 */}
      {visibleBoardZones.length > 0 && (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            paddingHorizontal: 14,
            paddingVertical: 6,
            backgroundColor: '#F8FAFC',
            borderBottomWidth: 1,
            borderBottomColor: '#E2E8F0',
          }}
        >
          <Text style={{ fontSize: 11, fontWeight: '800', color: '#475569' }}>구역 이동:</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {visibleBoardZones.map((zone) => (
              <View
                key={zone.id}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                  backgroundColor: zone.color || '#DBEAFE',
                  borderWidth: 1,
                  borderColor: 'rgba(15,23,42,0.12)',
                  borderRadius: 12,
                  paddingHorizontal: 9,
                  paddingVertical: 4,
                }}
              >
                <TouchableOpacity
                  onPress={() => handleJumpToZone(zone)}
                  accessibilityRole="button"
                  accessibilityLabel={`${zone.name} 구역으로 이동`}
                >
                  <Text style={{ fontSize: 11, fontWeight: '800', color: '#1E293B' }}>
                    {zone.name}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => handleRequestZoneDelete(zone)}
                  accessibilityRole="button"
                  accessibilityLabel={`${zone.name} 구역 삭제`}
                >
                  <X size={11} color="#475569" />
                </TouchableOpacity>
              </View>
            ))}
          </ScrollView>
        </View>
      )}

      {/* 자동 정렬 미리보기 확인 바 */}
      {arrangePreview && (
        <View testID="canvas-arrange-preview-banner" style={styles.linkingToolbarBar}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
            <LayoutGrid size={14} color="#1D4ED8" />
            <Text style={styles.linkingToolbarTitle}>
              격자 자동 정렬 미리보기 · 카드 {arrangePreview.length}장 재배치 (점선 위치로 이동)
            </Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <TouchableOpacity
              testID="canvas-arrange-apply-btn"
              style={[styles.linkFeedbackMoveBtn, { backgroundColor: '#2563EB', borderColor: '#1D4ED8' }]}
              onPress={handleApplyAutoArrange}
              accessibilityRole="button"
              accessibilityLabel="자동 정렬 적용"
            >
              <Text style={[styles.linkFeedbackMoveText, { color: '#FFFFFF' }]}>정렬 적용</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.linkingToolbarCancelBtn}
              onPress={() => setArrangePreview(null)}
              accessibilityRole="button"
              accessibilityLabel="자동 정렬 미리보기 취소"
            >
              <Text style={styles.linkingToolbarCancelText}>취소</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* 구역 삭제 경고 배너 (구역 안 카드 수 안내 · 카드는 삭제되지 않음) */}
      {pendingZoneDelete && (
        <View
          testID="canvas-zone-delete-confirm"
          style={[styles.linkingToolbarBar, { backgroundColor: '#FFFBEB', borderBottomColor: '#FDE68A' }]}
        >
          <Text style={[styles.linkingToolbarTitle, { color: '#92400E', flex: 1 }]}>
            {pendingZoneDelete.cardCount > 0
              ? `⚠️ '${pendingZoneDelete.name}' 구역 안에 카드 ${pendingZoneDelete.cardCount}장이 있습니다. 구역 테두리만 삭제할까요? (카드는 유지됩니다)`
              : `'${pendingZoneDelete.name}' 빈 구역을 삭제할까요?`}
          </Text>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <TouchableOpacity
              testID="confirm-zone-delete-btn"
              style={[styles.linkingToolbarCancelBtn, { backgroundColor: '#DC2626', borderColor: '#B91C1C' }]}
              onPress={() => {
                removeCanvasZone(pendingZoneDelete.id);
                showBoardToast(`🗺️ '${pendingZoneDelete.name}' 구역을 삭제했습니다.`);
                setPendingZoneDelete(null);
              }}
              accessibilityRole="button"
              accessibilityLabel="구역 삭제 확정"
            >
              <Text style={[styles.linkingToolbarCancelText, { color: '#FFFFFF' }]}>구역만 삭제</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.linkingToolbarCancelBtn}
              onPress={() => setPendingZoneDelete(null)}
              accessibilityRole="button"
              accessibilityLabel="구역 삭제 취소"
            >
              <Text style={styles.linkingToolbarCancelText}>취소</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* 보드 전체 지우기 확인 배너 (보드 이름 + 획 수 명시) */}
      {pendingClearBoardConfirm && (
        <View
          testID="canvas-clear-confirm-banner"
          style={[styles.linkingToolbarBar, { backgroundColor: '#FEF2F2', borderBottomColor: '#FCA5A5' }]}
        >
          <Text style={[styles.linkingToolbarTitle, { color: '#991B1B', flex: 1 }]}>
            🧹 '{pendingClearBoardConfirm.boardName}' 보드의 필기 {pendingClearBoardConfirm.strokeCount}획을 모두 지울까요?
          </Text>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <TouchableOpacity
              testID="confirm-board-clear-btn"
              style={[styles.linkingToolbarCancelBtn, { backgroundColor: '#DC2626', borderColor: '#B91C1C' }]}
              onPress={confirmBoardClear}
              accessibilityRole="button"
              accessibilityLabel="보드 필기 전체 지우기 확정"
            >
              <Text style={[styles.linkingToolbarCancelText, { color: '#FFFFFF' }]}>
                {pendingClearBoardConfirm.strokeCount}획 지우기
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.linkingToolbarCancelBtn}
              onPress={() => setPendingClearBoardConfirm(null)}
              accessibilityRole="button"
              accessibilityLabel="보드 필기 지우기 취소"
            >
              <Text style={styles.linkingToolbarCancelText}>취소</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* 카드 연결 중 툴바 안내: 출발 카드 제목 표시 + 취소 버튼 */}
      {pendingSourceNote && (
        <View style={styles.linkingToolbarBar}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, minWidth: 180 }}>
            <Link2 size={14} color="#1D4ED8" />
            <Text style={styles.linkingToolbarTitle} numberOfLines={1}>
              출발: {getCanvasCardTitle(pendingSourceNote)}
            </Text>
            <Text style={styles.linkingToolbarHint} numberOfLines={1}>
              · 연결할 대상 카드의 [여기에 연결]을 선택하세요
            </Text>
          </View>
          <TouchableOpacity
            style={styles.linkingToolbarCancelBtn}
            onPress={() => startCanvasLinkSelection(null)}
            accessibilityRole="button"
            accessibilityLabel="취소"
            accessibilityHint="진행 중인 카드 연결을 취소합니다"
          >
            <X size={13} color="#B91C1C" />
            <Text style={styles.linkingToolbarCancelText}>취소</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* 카드 연결 완료 피드백 배너: A → B 연결됨 + (화면 밖 카드 포함 시) 연결 위치로 이동 + 되돌리기 */}
      {linkFeedback && (
        <View style={styles.linkFeedbackBar}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, minWidth: 180 }}>
            <Link2 size={14} color="#047857" />
            <Text style={styles.linkFeedbackText} numberOfLines={2}>
              {linkFeedback.fromTitle} → {linkFeedback.toTitle} 연결됨
            </Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <TouchableOpacity
              style={styles.linkFeedbackMoveBtn}
              onPress={() => {
                const toN = visibleNoteMap.get(linkFeedback.toNoteId);
                if (toN) {
                  const z = zoomLevelRef.current || 1;
                  const vw = viewportSize.width || 720;
                  const vh = viewportSize.height || 520;
                  const h = cardHeights[toN.id] || DEFAULT_CARD_HEIGHT;
                  scrollCanvasViewportTo(
                    ((toN.canvasX ?? 50) + CANVAS_CARD_WIDTH / 2) * z - vw / 2,
                    ((toN.canvasY ?? 50) + h / 2) * z - vh / 2,
                    z,
                    true
                  );
                  triggerLinkHighlight(
                    linkFeedback.linkId,
                    linkFeedback.fromNoteId,
                    linkFeedback.toNoteId
                  );
                }
              }}
              accessibilityRole="button"
              accessibilityLabel="도착 상대 카드로 이동"
            >
              <Navigation size={12} color="#1D4ED8" />
              <Text style={styles.linkFeedbackMoveText}>상대 카드로 이동</Text>
            </TouchableOpacity>
            {feedbackHasOffscreenCard && (
              <TouchableOpacity
                style={styles.linkFeedbackMoveBtn}
                onPress={() => {
                  const fromN = visibleNoteMap.get(linkFeedback.fromNoteId);
                  const toN = visibleNoteMap.get(linkFeedback.toNoteId);
                  scrollToConnectedPair(fromN, toN);
                  triggerLinkHighlight(
                    linkFeedback.linkId,
                    linkFeedback.fromNoteId,
                    linkFeedback.toNoteId
                  );
                }}
                accessibilityRole="button"
                accessibilityLabel="연결 위치로 이동"
              >
                <Navigation size={12} color="#1D4ED8" />
                <Text style={styles.linkFeedbackMoveText}>연결 위치로 이동</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={styles.linkFeedbackUndoBtn}
              onPress={() => {
                removeCanvasNoteLink(linkFeedback.linkId);
                setLinkFeedback(null);
                setHighlightedLink(null);
                showBoardToast('↩️ 카드 연결을 되돌렸습니다');
              }}
              accessibilityRole="button"
              accessibilityLabel="되돌리기"
              accessibilityHint="방금 만든 카드 연결을 취소합니다"
            >
              <Undo2 size={12} color="#B91C1C" />
              <Text style={styles.linkFeedbackUndoText}>되돌리기</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.linkFeedbackCloseBtn}
              onPress={() => setLinkFeedback(null)}
              accessibilityRole="button"
              accessibilityLabel="연결 완료 알림 닫기"
            >
              <X size={13} color="#475569" />
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* DrawNote Whiteboard Drawing Toolbar (390px 좁은 화면에서도 가로 스크롤 없이 필수 7버튼 · 44px 터치 크기 통일) */}
      {canvasMode === 'draw' && boardToolbarMode === 'fixed' && (
        <View style={styles.floatingBoardToolbarWrap}>
          {/* 상단 다음 획 / 지우개 상태 배지 + 형광만 1탭 해제 + 직전 펜 복귀 + 원형 전환 */}
          <View
            testID="board-next-stroke-bar"
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 6,
              marginBottom: 6,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, flex: 1 }}>
              {boardTool === 'eraser' ? (
                <>
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 5,
                      backgroundColor: '#FEF2F2',
                      borderWidth: 1,
                      borderColor: '#FCA5A5',
                      borderRadius: 999,
                      paddingHorizontal: 9,
                      paddingVertical: 4,
                    }}
                  >
                    <Eraser size={12} color="#DC2626" />
                    <Text style={{ fontSize: 11, fontWeight: '800', color: '#991B1B' }}>
                      지우개 · {penPrefs.eraserMode === 'standard' ? '부분' : '획 전체'} · {penPrefs.eraserRadius}px
                      {penPrefs.eraseHighlighterOnly ? ' · 형광펜만' : ''}
                    </Text>
                  </View>
                  <TouchableOpacity
                    testID="board-status-highlighter-only-btn"
                    onPress={() => {
                      const next = !penPrefs.eraseHighlighterOnly;
                      updatePenEraserPrefsAction({ eraseHighlighterOnly: next });
                      showBoardToast(
                        next ? '🖍️ 형광펜만 지우기 ON (일반 펜 보호)' : '🧹 전체 필기 지우기 모드'
                      );
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ checked: penPrefs.eraseHighlighterOnly }}
                    accessibilityLabel="형광펜만 지우기 전환"
                    style={{
                      backgroundColor: penPrefs.eraseHighlighterOnly ? '#FEF3C7' : '#F8FAFC',
                      borderWidth: 1,
                      borderColor: penPrefs.eraseHighlighterOnly ? '#F59E0B' : '#CBD5E1',
                      borderRadius: 999,
                      paddingHorizontal: 8,
                      paddingVertical: 4,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 10.5,
                        fontWeight: '800',
                        color: penPrefs.eraseHighlighterOnly ? '#92400E' : '#334155',
                      }}
                    >
                      {penPrefs.eraseHighlighterOnly ? '형광만 ON · 해제' : '형광만 켜기'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    testID="board-eraser-return-prev-btn"
                    onPress={handleExitBoardEraserToPen}
                    accessibilityRole="button"
                    accessibilityLabel="직전 펜 복귀"
                    style={{
                      backgroundColor: '#2563EB',
                      borderRadius: 999,
                      paddingHorizontal: 9,
                      paddingVertical: 4,
                    }}
                  >
                    <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#FFFFFF' }}>
                      ↩ 직전 펜({penPrefs.lastPenSnapshot?.width || 3}px) 복귀
                    </Text>
                  </TouchableOpacity>
                </>
              ) : (
                <>
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 5,
                      backgroundColor: '#F8FAFC',
                      borderWidth: 1,
                      borderColor: '#E2E8F0',
                      borderRadius: 999,
                      paddingHorizontal: 9,
                      paddingVertical: 4,
                    }}
                  >
                    <View
                      style={{
                        width: 10,
                        height: 10,
                        borderRadius: 5,
                        backgroundColor: boardColor,
                      }}
                    />
                    <Text style={{ fontSize: 11, fontWeight: '700', color: '#0F172A' }}>
                      다음 획:{' '}
                      {boardTool === 'connector'
                        ? '연결선'
                        : penPrefs.favoritePens.find((s) => s.id === penPrefs.activeSlotId)?.label ||
                          (boardTool === 'highlighter' ? '형광펜' : '펜')}{' '}
                      · {getPenColorDisplayName(boardColor)} {boardWidth}px
                    </Text>
                  </View>
                  {penPrefs.eraseHighlighterOnly && (
                    <TouchableOpacity
                      testID="board-clear-highlighter-only-btn"
                      onPress={() => {
                        updatePenEraserPrefsAction({ eraseHighlighterOnly: false });
                        showBoardToast('🧹 지우개가 전체 필기 모드로 해제되었습니다.');
                      }}
                      accessibilityRole="button"
                      accessibilityLabel="형광펜만 지우기 설정 해제"
                      style={{
                        backgroundColor: '#FEF3C7',
                        borderWidth: 1,
                        borderColor: '#F59E0B',
                        borderRadius: 999,
                        paddingHorizontal: 8,
                        paddingVertical: 4,
                      }}
                    >
                      <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#92400E' }}>
                        🖍️ 형광만 지우기 ON · 해제
                      </Text>
                    </TouchableOpacity>
                  )}
                </>
              )}
            </View>

            <TouchableOpacity
              testID="board-to-radial-btn"
              onPress={() => {
                setBoardToolbarMode('radial');
                setBoardRadialExpanded(true);
                setBoardPenPopover(null);
              }}
              accessibilityRole="button"
              accessibilityLabel="원형 빠른 도구 모드로 전환"
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
                backgroundColor: '#EEF2FF',
                borderWidth: 1,
                borderColor: '#C7D2FE',
                borderRadius: 999,
                paddingHorizontal: 9,
                paddingVertical: 5,
              }}
            >
              <Compass size={12} color="#3730A3" />
              <Text style={{ fontSize: 11, fontWeight: '800', color: '#3730A3' }}>원형</Text>
            </TouchableOpacity>
          </View>

          {/* 1줄 (비-스크롤 고정 7버튼): [본문] [강조] [형광] [색상/범위] [굵기/크기] [지우개] [취소] */}
          <View
            testID="board-fixed-toolbar-pill"
            style={{
              flexDirection: 'row',
              alignItems: 'stretch',
              justifyContent: 'space-between',
              gap: isNarrowBoard ? 3 : 6,
            }}
          >
            {penPrefs.favoritePens.map((slot, idx) => {
              const slotSelected =
                penPrefs.activeSlotId === slot.id &&
                boardTool !== 'connector' &&
                boardTool !== 'eraser' &&
                !penPrefs.isEraserActive;
              const shortLabel = idx === 0 ? '본문' : idx === 1 ? '강조' : '형광';
              return (
                <TouchableOpacity
                  key={slot.id}
                  testID={`board-fav-slot-${idx}`}
                  style={[
                    styles.boardPrimaryBtn,
                    slotSelected && styles.boardPrimaryBtnActive,
                  ]}
                  onPress={() => {
                    applyPenFavoriteSlotAction(slot.id);
                    setBoardTool(slot.tool === 'highlighter' ? 'highlighter' : 'pen');
                    setBoardPenPopover(null);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: slotSelected }}
                  accessibilityLabel={`${slot.label} 즐겨찾기 (${slot.width}px)`}
                >
                  <View
                    style={{
                      width: 14,
                      height: Math.max(2, Math.min(8, Math.round(slot.width * 0.42))),
                      borderRadius: 4,
                      backgroundColor: slot.color,
                    }}
                  />
                  <Text
                    style={[
                      styles.boardPrimaryLabel,
                      slotSelected && styles.boardPrimaryLabelActive,
                    ]}
                    numberOfLines={1}
                  >
                    {isNarrowBoard ? shortLabel : slot.label}
                    {slotSelected && boardSlotModified ? '*' : ''}
                  </Text>
                  <Text style={styles.boardPrimarySub}>{slot.width}px</Text>
                </TouchableOpacity>
              );
            })}

            {boardTool === 'eraser' ? (
              <>
                <TouchableOpacity
                  testID="board-eraser-scope-btn"
                  style={[
                    styles.boardPrimaryBtn,
                    boardPenPopover === 'eraser' && styles.boardPrimaryBtnActive,
                    penPrefs.eraseHighlighterOnly && {
                      borderColor: '#F59E0B',
                      backgroundColor: '#FFFBEB',
                    },
                  ]}
                  onPress={() =>
                    updatePenEraserPrefsAction({
                      eraserMode: penPrefs.eraserMode === 'stroke' ? 'standard' : 'stroke',
                    })
                  }
                  accessibilityRole="button"
                  accessibilityLabel={`지우기 범위 전환 (현재 ${
                    penPrefs.eraserMode === 'stroke' ? '획 전체' : '부분 지우개'
                  }${penPrefs.eraseHighlighterOnly ? ', 형광펜만' : ''})`}
                >
                  <Text style={styles.boardPrimaryLabel} numberOfLines={1}>
                    {penPrefs.eraseHighlighterOnly ? '형광만' : '범위'}
                  </Text>
                  <Text style={styles.boardPrimarySub} numberOfLines={1}>
                    {penPrefs.eraserMode === 'stroke' ? '획전체' : '부분'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  testID="board-eraser-size-btn"
                  style={[
                    styles.boardPrimaryBtn,
                    boardPenPopover === 'eraser' && styles.boardPrimaryBtnActive,
                  ]}
                  onPress={() =>
                    setBoardPenPopover((prev) => (prev === 'eraser' ? null : 'eraser'))
                  }
                  accessibilityRole="button"
                  accessibilityState={{ expanded: boardPenPopover === 'eraser' }}
                  accessibilityLabel={`지우개 크기 ${penPrefs.eraserRadius}px 선택`}
                >
                  <Text style={styles.boardPrimaryLabel} numberOfLines={1}>
                    크기
                  </Text>
                  <Text style={styles.boardPrimarySub}>{penPrefs.eraserRadius}px</Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                <TouchableOpacity
                  testID="board-color-btn"
                  style={[
                    styles.boardPrimaryBtn,
                    boardPenPopover === 'color' && styles.boardPrimaryBtnActive,
                  ]}
                  onPress={() =>
                    setBoardPenPopover((prev) => (prev === 'color' ? null : 'color'))
                  }
                  accessibilityRole="button"
                  accessibilityState={{ expanded: boardPenPopover === 'color' }}
                  accessibilityLabel={`색상 선택 (${getPenColorDisplayName(boardColor)})`}
                >
                  <View
                    style={{
                      width: 16,
                      height: 16,
                      borderRadius: 8,
                      backgroundColor: boardColor,
                      borderWidth: 1.5,
                      borderColor: '#FFFFFF',
                    }}
                  />
                  <Text style={styles.boardPrimaryLabel} numberOfLines={1}>
                    색상
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  testID="board-thickness-btn"
                  style={[
                    styles.boardPrimaryBtn,
                    boardPenPopover === 'thickness' && styles.boardPrimaryBtnActive,
                  ]}
                  onPress={() =>
                    setBoardPenPopover((prev) => (prev === 'thickness' ? null : 'thickness'))
                  }
                  accessibilityRole="button"
                  accessibilityState={{ expanded: boardPenPopover === 'thickness' }}
                  accessibilityLabel={`선 폭 선택 (${boardWidth}px)`}
                >
                  <View
                    style={{
                      width: 16,
                      height: Math.max(2, Math.min(9, Math.round(boardWidth * 0.45))),
                      borderRadius: 4,
                      backgroundColor: boardColor,
                    }}
                  />
                  <Text style={styles.boardPrimaryLabel} numberOfLines={1}>
                    굵기
                  </Text>
                  <Text style={styles.boardPrimarySub}>{boardWidth}px</Text>
                </TouchableOpacity>
              </>
            )}

            <TouchableOpacity
              testID="board-tool-eraser"
              style={[
                styles.boardPrimaryBtn,
                boardTool === 'eraser' && {
                  backgroundColor: '#DC2626',
                  borderColor: '#B91C1C',
                },
                boardTool !== 'eraser' &&
                  penPrefs.eraseHighlighterOnly && {
                    borderColor: '#F59E0B',
                    backgroundColor: '#FFFBEB',
                  },
              ]}
              onPress={() => handleSelectBoardTool('eraser')}
              accessibilityRole="button"
              accessibilityState={{ selected: boardTool === 'eraser' }}
              accessibilityLabel="보드 지우개 (다시 누르면 직전 펜 복귀)"
            >
              <Eraser size={15} color={boardTool === 'eraser' ? '#FFFFFF' : '#DC2626'} />
              <Text
                style={[
                  styles.boardPrimaryLabel,
                  boardTool === 'eraser' && { color: '#FFFFFF' },
                ]}
                numberOfLines={1}
              >
                {boardTool === 'eraser'
                  ? penPrefs.eraseHighlighterOnly
                    ? '형광지움'
                    : penPrefs.eraserMode === 'standard'
                    ? '부분'
                    : '획지움'
                  : penPrefs.eraseHighlighterOnly
                  ? '형광만'
                  : '지우개'}
              </Text>
              {boardTool === 'eraser' && (
                <Text style={[styles.boardPrimarySub, { color: '#FEE2E2' }]}>
                  {penPrefs.eraserRadius}px
                </Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              testID="board-undo-btn"
              onPress={handleBoardUndo}
              disabled={boardUndoStack.length === 0}
              style={[styles.boardPrimaryBtn, boardUndoStack.length === 0 && { opacity: 0.38 }]}
              accessibilityRole="button"
              accessibilityLabel="보드 필기 실행 취소"
            >
              <Undo2 size={15} color="#1E293B" />
              <Text style={styles.boardPrimaryLabel} numberOfLines={1}>
                취소
              </Text>
            </TouchableOpacity>
          </View>

          {/* 2줄 (줄바꿈 보조 행): 연결선 · 표준 4굵기(또는 지우개 옵션) · 더보기 */}
          <View
            testID="board-secondary-row"
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 6,
              marginTop: 6,
            }}
          >
            <TouchableOpacity
              testID="board-tool-connector"
              style={[styles.fToolBtn, boardTool === 'connector' && styles.fToolBtnActive]}
              onPress={() => handleSelectBoardTool('connector')}
              accessibilityRole="button"
              accessibilityState={{ selected: boardTool === 'connector' }}
              accessibilityLabel="보드 연결선 화살표 도구"
            >
              <ArrowRight size={14} color={boardTool === 'connector' ? '#2563EB' : '#475569'} />
              <Text style={[styles.fToolText, boardTool === 'connector' && styles.fToolTextActive]}>
                연결선 화살표
              </Text>
            </TouchableOpacity>

            {boardTool === 'eraser' ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 5 }}>
                {ERASER_WIDTH_PRESETS.map((preset) => {
                  const selected = penPrefs.eraserRadius === preset.radius;
                  return (
                    <TouchableOpacity
                      key={`b_er_${preset.radius}`}
                      testID={`board-eraser-preset-${preset.radius}`}
                      style={[
                        styles.fWidthBtn,
                        selected && { backgroundColor: '#FEE2E2', borderColor: '#EF4444', borderWidth: 1 },
                      ]}
                      onPress={() => updatePenEraserPrefsAction({ eraserRadius: preset.radius })}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      accessibilityLabel={`지우개 크기 ${preset.label} ${preset.radius}px`}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: selected ? '#B91C1C' : '#475569' }}>
                        {preset.label}({preset.radius})
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : (
              <View style={styles.fWidthGroup}>
                {getThicknessPresetsForTool(boardTool === 'highlighter' ? 'highlighter' : 'pen').map(
                  (w) => {
                    const dotSize =
                      boardTool === 'highlighter'
                        ? w.width <= 14
                          ? 7
                          : w.width <= 22
                          ? 10
                          : 14
                        : w.width <= 2
                        ? 4
                        : w.width <= 3
                        ? 6
                        : w.width <= 5
                        ? 8
                        : 11;
                    const isSelected = boardWidth === w.width;
                    return (
                      <TouchableOpacity
                        key={`bw_${w.width}`}
                        style={[styles.fWidthBtn, isSelected && styles.fWidthBtnActive]}
                        onPress={() => handleSelectBoardWidth(w.width)}
                        accessibilityRole="button"
                        accessibilityState={{ selected: isSelected }}
                        accessibilityLabel={`${
                          boardTool === 'highlighter'
                            ? '형광펜'
                            : boardTool === 'connector'
                            ? '연결선'
                            : '펜'
                        } 굵기 ${w.label} (${w.width}px)`}
                      >
                        <View
                          style={{
                            width: dotSize,
                            height: dotSize,
                            borderRadius: 10,
                            backgroundColor: isSelected ? '#2563EB' : '#94A3B8',
                          }}
                        />
                        <Text
                          style={{
                            fontSize: 10,
                            fontWeight: '700',
                            color: isSelected ? '#1D4ED8' : '#64748B',
                            marginLeft: 3,
                          }}
                        >
                          {w.width}px
                        </Text>
                      </TouchableOpacity>
                    );
                  }
                )}
              </View>
            )}

            <TouchableOpacity
              testID="board-more-tools-btn"
              style={[styles.fToolBtn, isBoardMoreToolsOpen && styles.fToolBtnActive]}
              onPress={() => setIsBoardMoreToolsOpen((prev) => !prev)}
              accessibilityRole="button"
              accessibilityState={{ expanded: isBoardMoreToolsOpen }}
              accessibilityLabel="보드 추가 필기 도구 열기"
            >
              <MoreHorizontal size={14} color={isBoardMoreToolsOpen ? '#2563EB' : '#475569'} />
              <Text style={[styles.fToolText, isBoardMoreToolsOpen && styles.fToolTextActive]}>
                더보기
              </Text>
            </TouchableOpacity>

            {boardTool !== 'eraser' &&
              boardTool !== 'connector' &&
              penPrefs.activeSlotId &&
              boardSlotModified && (
                <TouchableOpacity
                  testID="board-save-slot-btn"
                  style={[styles.fToolBtn, { backgroundColor: '#EFF6FF', borderColor: '#2563EB', borderWidth: 1 }]}
                  onPress={() => {
                    savePenWorkingToSlotAction(penPrefs.activeSlotId!);
                    showBoardToast('현재 설정을 즐겨찾기 슬롯에 저장했습니다.');
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="임시 변경을 슬롯에 저장"
                >
                  <Text style={[styles.fToolText, { color: '#1D4ED8', fontWeight: '800' }]}>
                    슬롯 저장
                  </Text>
                </TouchableOpacity>
              )}
          </View>

          {/* 팝오버: 색상 팔레트 / 굵기 / 지우개 상세 설정 */}
          {boardPenPopover === 'color' && boardTool !== 'eraser' && (
            <View
              testID="board-color-popover"
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: 8,
                marginTop: 8,
                paddingTop: 8,
                borderTopWidth: 1,
                borderTopColor: '#E2E8F0',
              }}
            >
              {FIXED_PEN_COLORS.map((c) => {
                const isSelected = boardColor.toLowerCase() === c.color.toLowerCase();
                return (
                  <TouchableOpacity
                    key={c.color}
                    style={[
                      styles.fColorDot,
                      { backgroundColor: c.color },
                      isSelected && styles.fColorDotActive,
                    ]}
                    onPress={() => handleSelectBoardColor(c.color)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                    accessibilityLabel={`색상 ${c.label}`}
                  >
                    {isSelected && <Check size={12} color="#FFFFFF" strokeWidth={3} />}
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          {boardPenPopover === 'eraser' && (
            <View
              testID="board-eraser-popover"
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: 6,
                marginTop: 8,
                paddingTop: 8,
                borderTopWidth: 1,
                borderTopColor: '#E2E8F0',
              }}
            >
              {(
                [
                  { mode: 'stroke', label: '획 전체' },
                  { mode: 'standard', label: '부분 지우개' },
                ] as const
              ).map((item) => (
                <TouchableOpacity
                  key={`b_em_${item.mode}`}
                  style={[styles.fToolBtn, penPrefs.eraserMode === item.mode && styles.fToolBtnActive]}
                  onPress={() => updatePenEraserPrefsAction({ eraserMode: item.mode })}
                >
                  <Text
                    style={[
                      styles.fToolText,
                      penPrefs.eraserMode === item.mode && styles.fToolTextActive,
                    ]}
                  >
                    {item.label}
                  </Text>
                </TouchableOpacity>
              ))}
              <TouchableOpacity
                style={[
                  styles.fToolBtn,
                  penPrefs.eraseHighlighterOnly && {
                    backgroundColor: '#FEF3C7',
                    borderColor: '#F59E0B',
                    borderWidth: 1,
                  },
                ]}
                onPress={() =>
                  updatePenEraserPrefsAction({ eraseHighlighterOnly: !penPrefs.eraseHighlighterOnly })
                }
              >
                <Text
                  style={[
                    styles.fToolText,
                    penPrefs.eraseHighlighterOnly && { color: '#92400E', fontWeight: '800' },
                  ]}
                >
                  형광펜만 {penPrefs.eraseHighlighterOnly ? 'ON' : 'OFF'}
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {isBoardMoreToolsOpen && (
            <View
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: 6,
                marginTop: 8,
                paddingTop: 8,
                borderTopWidth: 1,
                borderTopColor: '#E2E8F0',
              }}
            >
              <TouchableOpacity
                testID="board-tool-pen"
                style={[styles.fToolBtn, boardTool === 'pen' && styles.fToolBtnActive]}
                onPress={() => handleSelectBoardTool('pen')}
                accessibilityRole="button"
                accessibilityState={{ selected: boardTool === 'pen' }}
                accessibilityLabel="보드 펜 도구"
              >
                <PenTool size={14} color={boardTool === 'pen' ? '#2563EB' : '#475569'} />
                <Text style={[styles.fToolText, boardTool === 'pen' && styles.fToolTextActive]}>
                  일반 펜
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                testID="board-tool-highlighter"
                style={[styles.fToolBtn, boardTool === 'highlighter' && styles.fToolBtnActive]}
                onPress={() => handleSelectBoardTool('highlighter')}
                accessibilityRole="button"
                accessibilityState={{ selected: boardTool === 'highlighter' }}
                accessibilityLabel="보드 형광펜 도구"
              >
                <Highlighter size={14} color={boardTool === 'highlighter' ? '#2563EB' : '#475569'} />
                <Text style={[styles.fToolText, boardTool === 'highlighter' && styles.fToolTextActive]}>
                  형광펜
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.fToolBtn, autoSnapShape && styles.fToolBtnActive]}
                onPress={() => setAutoSnapShape(!autoSnapShape)}
                accessibilityRole="button"
                accessibilityState={{ checked: autoSnapShape }}
                accessibilityLabel="도형 자동 보정 토글"
              >
                <Sparkles size={12} color={autoSnapShape ? '#2563EB' : '#64748B'} />
                <Text style={[styles.fToolText, autoSnapShape && styles.fToolTextActive]}>
                  도형보정 {autoSnapShape ? 'ON' : 'OFF'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.fToolBtn,
                  writingSoundEnabled && { backgroundColor: '#ECFDF5', borderColor: '#10B981', borderWidth: 1 },
                ]}
                onPress={() => {
                  const next = !writingSoundEnabled;
                  setWritingSoundEnabled(next);
                  if (next) playWritingSoundPreview();
                  else stopWritingScratch();
                }}
                accessibilityRole="button"
                accessibilityState={{ checked: writingSoundEnabled }}
                accessibilityLabel="필기 소리 토글"
              >
                {writingSoundEnabled ? (
                  <Volume2 size={12} color="#059669" />
                ) : (
                  <VolumeX size={12} color="#64748B" />
                )}
                <Text
                  style={[
                    styles.fToolText,
                    writingSoundEnabled && { color: '#059669', fontWeight: '700' },
                  ]}
                >
                  필기음 {writingSoundEnabled ? 'ON' : 'OFF'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.fToolBtn, stylusOnlyMode && styles.fToolBtnActive]}
                onPress={() => {
                  const next = !stylusOnlyMode;
                  setStylusOnlyMode(next);
                  triggerHaptic('stylusDetected');
                  showBoardToast(
                    next
                      ? '✏️ 전용 펜 우선 ON · 펜=필기 · 손가락=캔버스 이동'
                      : '👆 터치 겸용 · 1손가락=필기 · 2손가락=이동/확대'
                  );
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: stylusOnlyMode }}
                accessibilityLabel="캔버스 전용 펜 우선 모드 전환"
              >
                <Hand size={12} color={stylusOnlyMode ? '#2563EB' : '#64748B'} />
                <Text style={[styles.fToolText, stylusOnlyMode && styles.fToolTextActive]}>
                  {stylusOnlyMode ? '펜=필기·손=이동' : '펜 전용'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={handleBoardRedo}
                disabled={boardRedoStack.length === 0}
                style={[styles.fToolBtn, boardRedoStack.length === 0 && { opacity: 0.35 }]}
                accessibilityRole="button"
                accessibilityLabel="보드 필기 다시 실행"
              >
                <Redo2 size={14} color={boardRedoStack.length === 0 ? '#CBD5E1' : '#475569'} />
                <Text style={styles.fToolText}>다시 실행</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={handleBoardClear}
                style={styles.fToolBtn}
                accessibilityRole="button"
                accessibilityLabel="보드 필기 전체 지우기"
              >
                <Trash2 size={14} color="#EF4444" />
                <Text style={[styles.fToolText, { color: '#DC2626' }]}>전체 지우기</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      )}

      {canvasMode === 'draw' && (
        <RadialPenQuickMenu
          visible={boardToolbarMode === 'radial'}
          isExpanded={boardRadialExpanded}
          onToggleExpand={() => setBoardRadialExpanded((prev) => !prev)}
          onCloseWheel={() => setBoardRadialExpanded(false)}
          activeTool={boardTool === 'eraser' ? 'eraser' : boardTool === 'highlighter' ? 'highlighter' : 'pen'}
          preferredPenTool="pen"
          strokeColor={boardColor}
          strokeWidth={boardWidth}
          recentTools={['pen', 'highlighter']}
          isToolLocked={false}
          onToggleToolLock={() => {}}
          handedness={penPrefs.radialHandedness}
          radialTriggerMode="screen_button"
          longPressRadialEnabled={false}
          currentPage={1}
          totalPages={1}
          canUndo={boardUndoStack.length > 0}
          showSelectionTool={false}
          favoritePens={penPrefs.favoritePens}
          activeSlotId={penPrefs.activeSlotId}
          isSlotModified={boardSlotModified}
          onSelectFavoriteSlot={(slotId) => {
            applyPenFavoriteSlotAction(slotId);
            const slot = penPrefs.favoritePens.find((s) => s.id === slotId);
            if (slot) setBoardTool(slot.tool === 'highlighter' ? 'highlighter' : 'pen');
          }}
          onOpenColorPicker={() => {
            setBoardToolbarMode('fixed');
            setBoardRadialExpanded(false);
            setBoardPenPopover('color');
          }}
          onOpenThicknessPicker={() => {
            setBoardToolbarMode('fixed');
            setBoardRadialExpanded(false);
            setBoardPenPopover('thickness');
          }}
          onToggleEraser={() => handleSelectBoardTool('eraser')}
          eraserMode={penPrefs.eraserMode}
          eraserRadius={penPrefs.eraserRadius}
          eraseHighlighterOnly={penPrefs.eraseHighlighterOnly}
          onToggleEraseHighlighterOnly={() =>
            updatePenEraserPrefsAction({ eraseHighlighterOnly: !penPrefs.eraseHighlighterOnly })
          }
          onCycleEraserMode={() =>
            updatePenEraserPrefsAction({
              eraserMode: penPrefs.eraserMode === 'stroke' ? 'standard' : 'stroke',
            })
          }
          onSelectEraserRadius={(r) => updatePenEraserPrefsAction({ eraserRadius: r })}
          onExitEraserToLastPen={handleExitBoardEraserToPen}
          lastPenLabel={`${penPrefs.lastPenSnapshot?.width || 3}px`}
          onSelectTool={(t) => {
            if (t === 'highlighter') handleSelectBoardTool('highlighter');
            else if (t === 'eraser') handleSelectBoardTool('eraser');
            else if (t === 'hand') setCanvasMode('pan');
            else handleSelectBoardTool('pen');
          }}
          onSwapRecentTool={() =>
            handleSelectBoardTool(boardTool === 'highlighter' ? 'pen' : 'highlighter')
          }
          onNextPage={() => {}}
          onUndo={handleBoardUndo}
          onSwitchToFixed={() => {
            setBoardToolbarMode('fixed');
            setBoardRadialExpanded(false);
          }}
          onOpenComparisonSettings={() => setPenRadialHandednessAction(penPrefs.radialHandedness === 'right' ? 'left' : 'right')}
          insetRight={14}
          insetBottom={16}
        />
      )}

      {/* 2D Scrollable Infinite Canvas */}
      <ScrollView
        ref={outerScrollRef}
        horizontal
        scrollEnabled={(canvasMode === 'pan' || stylusOnlyMode) && !isDraggingAny}
        scrollEventThrottle={16}
        onLayout={(e) => {
          const w = e?.nativeEvent?.layout?.width;
          const h = e?.nativeEvent?.layout?.height;
          if (typeof w === 'number' && typeof h === 'number' && w > 0 && h > 0) {
            setViewportSize((prev) =>
              Math.abs(prev.width - w) < 2 && Math.abs(prev.height - h) < 2
                ? prev
                : { width: w, height: h }
            );
          }
        }}
        onScroll={(e) => {
          const nx = e.nativeEvent.contentOffset.x;
          boardScrollPosRef.current.x = nx;
          setScrollSnapshot((prev) =>
            Math.abs(prev.x - nx) > 40 ? { ...prev, x: nx } : prev
          );
        }}
        showsHorizontalScrollIndicator={true}
        style={styles.outerScroll}
        contentContainerStyle={[styles.outerScrollContent, { width: CANVAS_WIDTH * zoomLevel }]}
      >
        <ScrollView
          ref={innerScrollRef}
          scrollEnabled={(canvasMode === 'pan' || stylusOnlyMode) && !isDraggingAny}
          scrollEventThrottle={16}
          onScroll={(e) => {
            const ny = e.nativeEvent.contentOffset.y;
            boardScrollPosRef.current.y = ny;
            setScrollSnapshot((prev) =>
              Math.abs(prev.y - ny) > 40 ? { ...prev, y: ny } : prev
            );
          }}
          showsVerticalScrollIndicator={true}
          style={styles.innerScroll}
          contentContainerStyle={[
            styles.canvasBoard,
            {
              width: CANVAS_WIDTH,
              height: CANVAS_HEIGHT,
              transform: [{ scale: zoomLevel }],
              transformOrigin: 'top left',
            },
          ]}
        >
          {/* 초경량 단일 노드 도트 그리드 배경 (2,025개 View 제거) */}
          <CanvasDotGridBackground />

          {/* 120 · 보드 구역 배경 프레임 (카드/필기 뒤 레이어) */}
          {visibleBoardZones.map((zone) => (
            <View
              key={`canvas_zone_${zone.id}`}
              pointerEvents="none"
              style={{
                position: 'absolute',
                left: zone.x,
                top: zone.y,
                width: zone.width,
                height: zone.height,
                borderRadius: 18,
                backgroundColor: zone.color ? `${zone.color}55` : 'rgba(219, 234, 254, 0.35)',
                borderWidth: 2,
                borderStyle: 'dashed',
                borderColor: '#64748B',
                padding: 12,
              }}
            >
              <Text style={{ fontSize: 13, fontWeight: '900', color: '#334155' }}>
                {zone.name}
              </Text>
            </View>
          ))}

          {/* Whiteboard Board Strokes + Card Semantic Link Arrows SVG Layer */}
          <View style={StyleSheet.absoluteFillObject} pointerEvents="none">
            <Svg width={CANVAS_WIDTH} height={CANVAS_HEIGHT}>
              {/* 캔버스 카드 간 영속 연결선 (저장/재진입 후에도 유지) */}
              {visibleCanvasLinks.map((lnk) => {
                const fromNote = visibleNoteMap.get(lnk.fromNoteId);
                const toNote = visibleNoteMap.get(lnk.toNoteId);
                if (!fromNote || !toNote) return null;
                const geom = computeCardLinkGeometry(fromNote, toNote, cardHeights);
                const isHl = highlightedLink?.linkId === lnk.id;
                return (
                  <React.Fragment key={lnk.id}>
                    {isHl && (
                      <SvgPath
                        d={geom.linePath}
                        stroke="#60A5FA"
                        strokeWidth={9}
                        strokeOpacity={0.55}
                        strokeLinecap="round"
                        fill="none"
                      />
                    )}
                    <SvgPath
                      d={geom.linePath}
                      stroke={isHl ? '#2563EB' : '#475569'}
                      strokeWidth={isHl ? 3.5 : 2.3}
                      strokeLinecap="round"
                      fill="none"
                    />
                    <SvgPath
                      d={geom.arrowHeadPath}
                      stroke={isHl ? '#2563EB' : '#475569'}
                      strokeWidth={isHl ? 3.5 : 2.3}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      fill="none"
                    />
                  </React.Fragment>
                );
              })}

              <CommittedBoardStrokesLayer strokes={canvasBoardStrokes} />

              {/* Active drawing stroke */}
              {currentBoardStroke && (
                <SvgPath
                  d={renderStrokePath(currentBoardStroke)}
                  stroke={currentBoardStroke.color}
                  strokeWidth={currentBoardStroke.width}
                  strokeOpacity={currentBoardStroke.tool === 'highlighter' ? 0.4 : 1.0}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                />
              )}
            </Svg>
          </View>

          {/* Interactive Board Drawing Capture Layer (Draw Mode: Pointer Events + Multi-Touch) */}
          {canvasMode === 'draw' && (
            <View
              style={[
                StyleSheet.absoluteFillObject,
                Platform.OS === 'web' &&
                  ({
                    cursor: 'crosshair',
                    touchAction: 'none',
                    userSelect: 'none',
                  } as any),
              ]}
              {...(Platform.OS !== 'web' ? boardPanResponder.panHandlers : {})}
              {...(Platform.OS === 'web'
                ? ({
                    onPointerDown: handleWebPointerDown,
                    onPointerMove: handleWebPointerMove,
                    onPointerUp: handleWebPointerUp,
                    onPointerCancel: handleWebPointerUp,
                  } as any)
                : {})}
            />
          )}

          {/* 자동 정렬 미리보기 점선 가이드 프레임 */}
          {arrangePreview &&
            arrangePreview.map((item) => (
              <View
                key={`arr_prev_${item.id}`}
                pointerEvents="none"
                style={{
                  position: 'absolute',
                  left: item.x,
                  top: item.y,
                  width: CANVAS_CARD_WIDTH,
                  height: item.h,
                  borderRadius: 12,
                  borderWidth: 2,
                  borderStyle: 'dashed',
                  borderColor: '#2563EB',
                  backgroundColor: 'rgba(37, 99, 235, 0.08)',
                  padding: 8,
                  zIndex: 9000,
                }}
              >
                <Text style={{ fontSize: 11, fontWeight: '800', color: '#1D4ED8' }} numberOfLines={1}>
                  📐 {item.title}
                </Text>
              </View>
            ))}

          {/* Placed Sticky Notes */}
          {filteredNotes.map((note) => {
            const cardLinks = linksByNoteId.get(note.id) || [];
            const crossLinks = crossBoardLinksByNoteId.get(note.id) || [];
            const isHighlightedCard =
              highlightedLink?.fromNoteId === note.id || highlightedLink?.toNoteId === note.id;
            const highlightRole =
              highlightedLink?.fromNoteId === note.id
                ? 'from'
                : highlightedLink?.toNoteId === note.id
                ? 'to'
                : null;
            return (
              <DraggableSticky
                key={note.id}
                note={note}
                zoomLevel={zoomLevel}
                connectedLinks={cardLinks}
                crossBoardLinks={crossLinks}
                isHighlighted={isHighlightedCard}
                highlightRole={highlightRole}
                onCompleteLink={handleCompleteCardLink}
                onFocusConnection={handleFocusCardConnection}
                onJumpToOppositeCard={handleJumpToOppositeCard}
                onJumpToCrossBoardCard={handleJumpToCrossBoardCard}
                onMeasureHeight={handleMeasureCardHeight}
                onDragStart={handleNoteDragStart}
                onDragEnd={handleNoteDragEnd}
                onBringToFront={bringToFront}
              />
            );
          })}

          {/* 연결선 관계 라벨 오버레이 (출발 → 도착 확인 및 강조/해제 가능) */}
          {visibleCanvasLinks.length > 0 && (
            <View
              style={[StyleSheet.absoluteFillObject, { zIndex: 9100 }]}
              pointerEvents={canvasMode === 'pan' ? 'box-none' : 'none'}
            >
              {visibleCanvasLinks.map((lnk) => {
                const fromNote = visibleNoteMap.get(lnk.fromNoteId);
                const toNote = visibleNoteMap.get(lnk.toNoteId);
                if (!fromNote || !toNote) return null;
                const fromTitle = getCanvasCardTitle(fromNote);
                const toTitle = getCanvasCardTitle(toNote);
                const geom = computeCardLinkGeometry(fromNote, toNote, cardHeights);
                const isHl = highlightedLink?.linkId === lnk.id;
                return (
                  <View
                    key={`label_${lnk.id}`}
                    style={[
                      styles.canvasEdgeLabelWrap,
                      {
                        left: Math.max(8, Math.min(CANVAS_WIDTH - 140, geom.midX - 54)),
                        top: Math.max(8, Math.min(CANVAS_HEIGHT - 36, geom.midY - 14)),
                      },
                      isHl && styles.canvasEdgeLabelWrapHighlighted,
                    ]}
                  >
                    <TouchableOpacity
                      onPress={() => {
                        triggerLinkHighlight(lnk.id, lnk.fromNoteId, lnk.toNoteId);
                        setLinkFeedback({
                          linkId: lnk.id,
                          fromNoteId: lnk.fromNoteId,
                          toNoteId: lnk.toNoteId,
                          fromTitle,
                          toTitle,
                        });
                        if (isCardOutsideViewport(fromNote) || isCardOutsideViewport(toNote)) {
                          scrollToConnectedPair(fromNote, toNote);
                        }
                      }}
                      style={styles.canvasEdgeLabelBtn}
                      accessibilityRole="button"
                      accessibilityLabel={`${fromTitle} → ${toTitle} 연결선 (${lnk.label})`}
                    >
                      <Link2 size={10} color={isHl ? '#FFFFFF' : '#1D4ED8'} />
                      <Text
                        style={[
                          styles.canvasEdgeLabelText,
                          isHl && { color: '#FFFFFF' },
                        ]}
                        numberOfLines={1}
                      >
                        {lnk.label}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => {
                        removeCanvasNoteLink(lnk.id);
                        showBoardToast(`${fromTitle} → ${toTitle} 연결을 해제했습니다`);
                      }}
                      style={styles.canvasEdgeDeleteBtn}
                      accessibilityRole="button"
                      accessibilityLabel={`${fromTitle}에서 ${toTitle} 연결 해제`}
                    >
                      <X size={10} color={isHl ? '#DBEAFE' : '#64748B'} />
                    </TouchableOpacity>
                  </View>
                );
              })}
            </View>
          )}
        </ScrollView>
      </ScrollView>

      {gestureToast && (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            bottom: 84,
            alignSelf: 'center',
            backgroundColor: 'rgba(15, 23, 42, 0.92)',
            paddingHorizontal: 14,
            paddingVertical: 8,
            borderRadius: 20,
            zIndex: 999,
          }}
        >
          <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }}>
            {gestureToast}
          </Text>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  bannerGuide: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: '#FDE68A',
    gap: 8,
    flexWrap: 'wrap',
  },
  bannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    minWidth: 200,
  },
  bannerGuideText: {
    fontSize: 11.5,
    color: '#92400E',
    fontWeight: '600',
  },
  autoArrangeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#93C5FD',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  autoArrangeBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  modeToggleGroup: {
    flexDirection: 'row',
    backgroundColor: 'rgba(255,255,255,0.85)',
    borderRadius: 8,
    padding: 2,
    borderWidth: 1,
    borderColor: '#FCD34D',
    gap: 2,
  },
  modeToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  modeToggleBtnActive: {
    backgroundColor: '#0F172A',
  },
  modeToggleBtnText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
  },
  modeToggleBtnTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  zoomControlGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#FCD34D',
  },
  zoomBtn: {
    padding: 3,
  },
  zoomResetBtn: {
    paddingHorizontal: 4,
  },
  zoomText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  floatingBoardToolbarWrap: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    paddingVertical: 7,
    paddingHorizontal: 10,
    zIndex: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
    elevation: 4,
  },
  floatingBoardToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingRight: 16,
  },
  floatingToolGroup: {
    flexDirection: 'row',
    backgroundColor: '#F8FAFC',
    borderRadius: 20,
    padding: 2,
    gap: 2,
  },
  fToolBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 16,
  },
  fToolBtnActive: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  fToolText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
  },
  fToolTextActive: {
    color: '#2563EB',
    fontWeight: '700',
  },
  fWidthGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 5,
    paddingHorizontal: 2,
  },
  fWidthBtn: {
    minWidth: 42,
    minHeight: 34,
    paddingHorizontal: 7,
    paddingVertical: 5,
    borderRadius: 10,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fWidthBtnActive: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1.5,
    borderColor: '#2563EB',
  },
  fColorPalette: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  fColorDot: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: 'rgba(15, 23, 42, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fColorDotActive: {
    borderColor: '#0F172A',
    borderWidth: 2.5,
    transform: [{ scale: 1.12 }],
  },
  boardPrimaryBtn: {
    flex: 1,
    minWidth: 42,
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
    paddingVertical: 4,
    gap: 2,
  },
  boardPrimaryBtnActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#2563EB',
    borderWidth: 1.5,
  },
  boardPrimaryLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#334155',
  },
  boardPrimaryLabelActive: {
    color: '#1D4ED8',
    fontWeight: '800',
  },
  boardPrimarySub: {
    fontSize: 9,
    fontWeight: '700',
    color: '#64748B',
  },
  fActionGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderLeftWidth: 1,
    borderLeftColor: '#E2E8F0',
    paddingLeft: 6,
  },
  fActionBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  outerScroll: {
    flex: 1,
  },
  outerScrollContent: {
    minWidth: CANVAS_WIDTH,
  },
  innerScroll: {
    flex: 1,
  },
  canvasBoard: {
    position: 'relative',
  },
  gridBackgroundLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: CANVAS_WIDTH,
    height: CANVAS_HEIGHT,
    padding: 20,
    justifyContent: 'space-between',
  },
  dotRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    width: '100%',
  },
  gridDot: {
    width: 3.5,
    height: 3.5,
    borderRadius: 2,
    backgroundColor: '#CBD5E1',
    opacity: 0.65,
  },
  draggableItem: {
    position: 'absolute',
    width: 280,
    borderRadius: 12,
    padding: 2,
  },
  draggableItemHighlighted: {
    borderWidth: 2.5,
    borderColor: '#2563EB',
    backgroundColor: 'rgba(219, 234, 254, 0.55)',
    shadowColor: '#2563EB',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 6,
  },
  draggableItemLinkSource: {
    borderWidth: 2,
    borderColor: '#3B82F6',
    backgroundColor: 'rgba(239, 246, 255, 0.45)',
  },
  canvasLinkCountPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#93C5FD',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 12,
  },
  canvasLinkCountPillHighlighted: {
    backgroundColor: '#2563EB',
    borderColor: '#1D4ED8',
  },
  canvasLinkCountText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#1D4ED8',
  },
  linkingToolbarBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#EFF6FF',
    borderBottomWidth: 1,
    borderBottomColor: '#93C5FD',
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 10,
    flexWrap: 'wrap',
  },
  linkingToolbarTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#1E3A8A',
    flexShrink: 1,
  },
  linkingToolbarHint: {
    fontSize: 11,
    fontWeight: '600',
    color: '#2563EB',
    flexShrink: 1,
  },
  linkingToolbarCancelBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  linkingToolbarCancelText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#B91C1C',
  },
  linkFeedbackBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#ECFDF5',
    borderBottomWidth: 1,
    borderBottomColor: '#6EE7B7',
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 10,
    flexWrap: 'wrap',
  },
  linkFeedbackText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#065F46',
    flexShrink: 1,
  },
  linkFeedbackMoveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#93C5FD',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
  },
  linkFeedbackMoveText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#1D4ED8',
  },
  linkFeedbackUndoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
  },
  linkFeedbackUndoText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#B91C1C',
  },
  linkFeedbackCloseBtn: {
    padding: 4,
    borderRadius: 6,
    backgroundColor: 'rgba(255,255,255,0.75)',
  },
  canvasEdgeLabelWrap: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    paddingLeft: 7,
    paddingRight: 4,
    paddingVertical: 3,
    gap: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 3,
    elevation: 3,
  },
  canvasEdgeLabelWrapHighlighted: {
    backgroundColor: '#2563EB',
    borderColor: '#1D4ED8',
    shadowColor: '#2563EB',
    shadowOpacity: 0.28,
    shadowRadius: 6,
    elevation: 6,
  },
  canvasEdgeLabelBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  canvasEdgeLabelText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#1E293B',
  },
  canvasEdgeDeleteBtn: {
    padding: 2,
    borderRadius: 8,
  },
  topControlBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 4,
  },
  dragHandleTrigger: {
    alignItems: 'center',
  },
  dragPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 3,
    elevation: 3,
  },
  dragPillActive: {
    backgroundColor: '#0F172A',
    borderColor: '#0F172A',
    transform: [{ scale: 1.05 }],
  },
  dragText: {
    fontSize: 10,
    color: '#475569',
    fontWeight: '600',
  },
  dragTextActive: {
    color: '#FFFFFF',
  },
  canvasCardActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 2,
    elevation: 2,
  },
  canvasCardActionBtnPinned: {
    backgroundColor: '#FFF1F2',
    borderColor: '#FECDD3',
  },
  canvasCardActionText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#334155',
  },
  duplicatePill: {
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 4,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 2,
    elevation: 2,
  },
  fitAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#6EE7B7',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  fitAllBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#047857',
  },
  crossBoardLinksCard: {
    marginTop: 6,
    backgroundColor: '#EEF2FF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    borderRadius: 10,
    paddingHorizontal: 9,
    paddingVertical: 7,
    gap: 5,
  },
  crossBoardLinksHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  crossBoardLinksHeading: {
    fontSize: 11,
    fontWeight: '800',
    color: '#4338CA',
  },
  crossBoardLinkRow: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E0E7FF',
    borderRadius: 7,
    paddingHorizontal: 8,
    paddingVertical: 6,
    gap: 5,
  },
  crossBoardLinkText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#1E293B',
    lineHeight: 15,
  },
  crossBoardJumpBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#4F46E5',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  crossBoardJumpBtnText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
});
