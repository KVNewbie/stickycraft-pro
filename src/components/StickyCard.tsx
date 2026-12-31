import { NoteManagementActions } from './NoteManagementActions';
import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Image,
  Dimensions,
  Platform,
} from 'react-native';
import {
  Pin,
  CheckSquare,
  Square,
  Image as ImageIcon,
  Tag,
  Clock,
  Copy,
  FileText,
} from 'lucide-react-native';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Path as SvgPath, SvgXml, Rect, Circle, Line as SvgLine } from 'react-native-svg';
import { Note } from '../types/note';
import { NOTE_COLORS } from '../constants/colors';
import { useNoteStore } from '../store/useNoteStore';
import { ShareCardModal } from './ShareCardModal';
import { PaperTemplatePattern } from './PaperTemplatePattern';
import { AudioPlayerBar } from './AudioPlayerBar';
import { getSampleDocumentForNote } from '../constants/sampleDocuments';
import {
  getPrimaryPdfSourceLink,
  parseCardLockAndSourceSnapshot,
  serializeCardLockAndSource,
} from '../utils/pdfSourceLink';
import { getUnredactedNotePdfPages } from '../utils/pdfRedaction';
import { getNoteDisplayTitle } from '../utils/unifiedSearch';
import {
  computeCropViewportTransform,
  mapOriginalPinToViewport,
  NormalizedCropRect,
  renderCroppedImageWithStatus,
} from '../utils/imageClipboard';

interface StickyCardProps {
  note: Note;
  isCanvasItem?: boolean;
  onPress?: () => void;
  onLongPress?: () => void;
  style?: object;
}

// Notewise/Goodnotes 스타일 부드러운 베지어(Bézier) 곡선 및 다각형 SVG Path 생성 엔진
const strokePointsToPath = (points?: { x: number; y: number }[], isRuler?: boolean, isPolygon?: boolean) => {
  if (!points || points.length === 0) return '';
  if (isRuler && points.length >= 2) {
    return `M ${points[0].x} ${points[0].y} L ${points[points.length - 1].x} ${points[points.length - 1].y}`;
  }

  // 직사각형, 삼각형 등 다각형이거나 끝점과 시작점이 일치하는 닫힌 다각형 점군인 경우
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

// Goodnotes / DrawNote / Notewise 벡터 스트로크 및 기하 도형(사각형, 원, 화살표, 선) 렌더러
const renderStrokeItem = (stroke: any) => {
  if (!stroke) return null;
  // 기하 도형 렌더링
  if (stroke.tool === 'shape' && stroke.shapeStart && stroke.shapeEnd) {
    const s = stroke.shapeStart;
    const e = stroke.shapeEnd;
    if (stroke.shapeType === 'rect') {
      const rx = Math.min(s.x, e.x);
      const ry = Math.min(s.y, e.y);
      const rw = Math.max(2, Math.abs(e.x - s.x));
      const rh = Math.max(2, Math.abs(e.y - s.y));
      return (
        <Rect
          key={stroke.id}
          x={rx}
          y={ry}
          width={rw}
          height={rh}
          stroke={stroke.color || '#2563EB'}
          strokeWidth={stroke.width || 3}
          fill="none"
          rx={4}
        />
      );
    }
    if (stroke.shapeType === 'circle') {
      const cx = (s.x + e.x) / 2;
      const cy = (s.y + e.y) / 2;
      const r = Math.max(2, Math.hypot(e.x - s.x, e.y - s.y) / 2);
      return (
        <Circle
          key={stroke.id}
          cx={cx}
          cy={cy}
          r={r}
          stroke={stroke.color || '#2563EB'}
          strokeWidth={stroke.width || 3}
          fill="none"
        />
      );
    }
    if (stroke.shapeType === 'arrow') {
      const angle = Math.atan2(e.y - s.y, e.x - s.x);
      const headLen = Math.max(12, (stroke.width || 3) * 3);
      const lx = e.x - headLen * Math.cos(angle - Math.PI / 6);
      const ly = e.y - headLen * Math.sin(angle - Math.PI / 6);
      const rx = e.x - headLen * Math.cos(angle + Math.PI / 6);
      const ry = e.y - headLen * Math.sin(angle + Math.PI / 6);
      return (
        <React.Fragment key={stroke.id}>
          <SvgLine
            x1={s.x}
            y1={s.y}
            x2={e.x}
            y2={e.y}
            stroke={stroke.color || '#DC2626'}
            strokeWidth={stroke.width || 3}
            strokeLinecap="round"
          />
          <SvgPath
            d={`M ${lx} ${ly} L ${e.x} ${e.y} L ${rx} ${ry}`}
            stroke={stroke.color || '#DC2626'}
            strokeWidth={stroke.width || 3}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </React.Fragment>
      );
    }
    return (
      <SvgLine
        key={stroke.id}
        x1={s.x}
        y1={s.y}
        x2={e.x}
        y2={e.y}
        stroke={stroke.color || '#2563EB'}
        strokeWidth={stroke.width || 3}
        strokeLinecap="round"
      />
    );
  }

  // 일반 펜 및 형광펜 Bézier 곡선 스트로크 또는 다각형
  const pathData = strokePointsToPath(
    stroke.points,
    stroke.isRuler,
    stroke.isPolygon || stroke.shapeType === 'rect' || stroke.shapeType === 'triangle'
  );
  if (!pathData) return null;
  const isHighlighter = stroke.tool === 'highlighter';
  return (
    <SvgPath
      key={stroke.id}
      d={pathData}
      stroke={stroke.color || '#1E293B'}
      strokeWidth={isHighlighter ? (stroke.width || 22) * 1.2 : stroke.width || 3}
      strokeOpacity={isHighlighter ? 0.42 : 1}
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
  );
};

// SVG 벡터 데이터 및 일반 래스터 이미지(비파괴 크롭 + 채우기 모드 + 마커 일관 렌더링) 통합 렌더러
const RenderCardImage: React.FC<{
  uri: string;
  cropRect?: NormalizedCropRect;
  frameFillMode?: 'contain' | 'cover';
  pins?: Note['images'][number]['pins'];
  style: any;
  resizeMode?: any;
}> = ({ uri, cropRect, frameFillMode, pins, style, resizeMode }) => {
  const effectiveMode = frameFillMode || resizeMode || 'contain';
  const [resolvedUri, setResolvedUri] = useState(uri);
  const [cropApplied, setCropApplied] = useState(!cropRect);

  useEffect(() => {
    setResolvedUri(uri);
    setCropApplied(!cropRect);
    if (cropRect) {
      let alive = true;
      void renderCroppedImageWithStatus(uri, cropRect).then((res) => {
        if (!alive) return;
        setResolvedUri(res.uri);
        setCropApplied(res.croppedApplied);
      });
      return () => {
        alive = false;
      };
    }
  }, [uri, cropRect]);

  if (resolvedUri && resolvedUri.startsWith('data:image/svg+xml;utf8,')) {
    try {
      const xml = decodeURIComponent(resolvedUri.replace('data:image/svg+xml;utf8,', ''));
      return (
        <View style={[{ overflow: 'hidden' }, style]}>
          <SvgXml xml={xml} width="100%" height="100%" />
        </View>
      );
    } catch (e) {
      // ignore
    }
  }

  const visualTransform =
    cropRect && !cropApplied ? computeCropViewportTransform(cropRect) : null;
  const hasPins = Array.isArray(pins) && pins.length > 0;

  if (visualTransform || hasPins) {
    return (
      <View style={[{ overflow: 'hidden', position: 'relative' }, style]}>
        {visualTransform ? (
          <Image
            source={{ uri }}
            style={{
              position: 'absolute',
              width: visualTransform.widthPct as any,
              height: visualTransform.heightPct as any,
              left: visualTransform.leftPct as any,
              top: visualTransform.topPct as any,
            }}
            resizeMode="stretch"
          />
        ) : (
          <Image
            source={{ uri: resolvedUri }}
            style={{ width: '100%', height: '100%' }}
            resizeMode={effectiveMode}
          />
        )}
        {hasPins &&
          pins!.map((pin) => {
            const mapped = mapOriginalPinToViewport(pin, cropRect);
            if (!mapped.visible) return null;
            return (
              <View
                key={pin.id}
                pointerEvents="none"
                style={{
                  position: 'absolute',
                  left: `${(mapped.vx * 100).toFixed(1)}%` as any,
                  top: `${(mapped.vy * 100).toFixed(1)}%` as any,
                  width: 16,
                  height: 16,
                  borderRadius: 8,
                  marginLeft: -8,
                  marginTop: -8,
                  backgroundColor: pin.color || '#EF4444',
                  borderWidth: 1.5,
                  borderColor: '#FFFFFF',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text style={{ fontSize: 8.5, fontWeight: '900', color: '#FFFFFF' }}>
                  {pin.label}
                </Text>
              </View>
            );
          })}
      </View>
    );
  }

  return <Image source={{ uri: resolvedUri }} style={style} resizeMode={effectiveMode} />;
};

export const StickyCard: React.FC<StickyCardProps> = React.memo(({
  note,
  isCanvasItem = false,
  onPress,
  onLongPress,
  style,
}) => {
  const {
    updateNote,
    togglePin,
    toggleChecklistItem,
    openEditNoteEditor,
    openImageViewer,
    setSelectedTag,
    duplicateNote,
    openWidgetModal,
    openLockModal,
    toggleNoteLock,
    openReminderModal,
    openPdfSourceLink,
  } = useNoteStore.getState();

  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [isActionMenuOpen, setIsActionMenuOpen] = useState(false);
  const isRecentlyMoved = useNoteStore((s) => s.recentlyMovedNoteId === note.id);
  const cardLockAndSourceRaw = useNoteStore((s) =>
    serializeCardLockAndSource(s.notes, note)
  );

  const primarySourceLink = getPrimaryPdfSourceLink(note);

  const cardSnapshot = React.useMemo(
    () => parseCardLockAndSourceSnapshot(cardLockAndSourceRaw, note.id),
    [cardLockAndSourceRaw, note.id]
  );

  // 발췌 스티커의 원문 문서명·현재 쪽수·연결 상태 및 잠금 상태를 경량 스냅샷으로 조회 (O(N²) 재렌더 방지)
  const resolvedSourceInfo = cardSnapshot.source;
  const lockState = cardSnapshot;
  const isContentProtected = lockState.isProtected;

  const resolveLockTargetNote = (): Note | null => {
    if (!lockState.lockTargetId) return null;
    if (lockState.lockTargetId === note.id) return note;
    return (
      useNoteStore.getState().notes.find((n) => n.id === lockState.lockTargetId) || null
    );
  };

  // 체크리스트 메모의 중복 [x]/[ ] 원문 미러 및 발췌 스티커의 정적 [출처: ...] 중복 줄 제거
  const displayContent = React.useMemo(() => {
    if (!note.content) return '';
    if (note.checklist && note.checklist.length > 0) {
      const cleanedLines = note.content
        .split('\n')
        .filter((line) => !/^\s*\[[xX\s]\]\s*/.test(line))
        .join('\n')
        .trim();
      if (!cleanedLines) return '';
      if (!primarySourceLink) return cleanedLines;
      return cleanedLines.replace(/\n*\s*\[출처:[^\]]+\]\s*$/g, '').trim();
    }
    if (!primarySourceLink) return note.content;
    return note.content.replace(/\n*\s*\[출처:[^\]]+\]\s*$/g, '').trim();
  }, [note.content, note.checklist, primarySourceLink]);

  // 실제 오디오 스트림(data:audio, blob:, file:, http)이 존재하는 음성 메모만 표시 (가짜 시뮬레이션 항목 제외)
  const validAudioNotes = React.useMemo(
    () =>
      (note.audioNotes || []).filter((a) =>
        Boolean(
          a.uri &&
            (a.uri.startsWith('data:audio') ||
              a.uri.startsWith('blob:') ||
              a.uri.startsWith('file:') ||
              a.uri.startsWith('http'))
        )
      ),
    [note.audioNotes]
  );

  const colorConfig = NOTE_COLORS[note.color] || NOTE_COLORS.yellow;
  const rotationDeg = isCanvasItem ? `${note.rotation || 0}deg` : '0deg';

  const handleCardPress = () => {
    if (onPress) {
      const target = isContentProtected ? resolveLockTargetNote() : null;
      if (isContentProtected && target) {
        openLockModal(target, () => onPress());
        return;
      }
      onPress();
      return;
    }
    openEditNoteEditor(note);
  };

  const runProtectedAction = (action: () => void) => {
    const target = isContentProtected ? resolveLockTargetNote() : null;
    if (isContentProtected && target) {
      openLockModal(target, action);
    } else {
      action();
    }
  };

  const formattedDate = new Date(note.updatedAt).toLocaleDateString('ko-KR', {
    month: 'short',
    day: 'numeric',
  });

  // 타이포그래피 스타일 동적 계산
  const dynamicFontSize =
    note.fontSize === 'sm' ? 12 : note.fontSize === 'lg' ? 15.5 : note.fontSize === 'xl' ? 18 : 13;

  const dynamicLineHeight =
    note.lineHeight === 'tight'
      ? Math.round(dynamicFontSize * 1.35)
      : note.lineHeight === 'relaxed'
      ? Math.round(dynamicFontSize * 1.9)
      : Math.round(dynamicFontSize * 1.55);

  // 상단 / 인라인 / 어울림 사진 분류
  const images = note.images || [];
  const wrappedImages = images.filter((img) => img.wrapMode && img.wrapMode !== 'break');
  const standardImages = images.filter((img) => !img.wrapMode || img.wrapMode === 'break');
  const topImages = standardImages.filter((img) => !img.placement || img.placement === 'top');
  const inlineImages = standardImages.filter((img) => img.placement === 'inline' || img.placement === 'bottom');

  const isPdfNote =
    note.noteType === 'pdf' ||
    Boolean(note.pdfPages && note.pdfPages.length > 0) ||
    Boolean(note.pdfName) ||
    Boolean(note.pdfUri) ||
    Boolean(note.title?.toLowerCase().includes('.pdf'));

  const pdfDoc = isPdfNote
    ? note.pdfPages && note.pdfPages.length > 0
      ? {
          id: note.id,
          name: note.pdfName || note.title,
          pages: getUnredactedNotePdfPages(note).map((p, idx) => ({
            pageNumber: p.pageNumber || idx + 1,
            title: p.title,
            subtitle:
              p.subtitle ||
              (note.pdfPages?.[idx]?.sourcePdfName
                ? `원본: ${note.pdfPages[idx].sourcePdfName}`
                : ''),
            content: p.content,
          })),
        }
      : (() => {
          const sample = getSampleDocumentForNote(note.title, note.pdfName);
          if (!sample) return null;
          return {
            ...sample,
            pages: getUnredactedNotePdfPages(note, sample.pages),
          };
        })()
    : null;

  return (
    <View
      style={[
        styles.wrapper,
        isCanvasItem && { transform: [{ rotate: rotationDeg }] },
        style,
      ]}
    >
      {/* Deco Element: Masking Tape */}
      {note.decoStyle === 'tape' && (
        <View
          style={[
            styles.tape,
            { backgroundColor: colorConfig.tapeColor },
          ]}
        />
      )}

      {/* Deco Element: Push Pin */}
      {note.decoStyle === 'pin' && (
        <View style={styles.pushPinContainer}>
          <View style={styles.pushPinHead} />
          <View style={styles.pushPinPoint} />
        </View>
      )}

      {/* Main Sticky Note Card */}
      <View
        style={[
          styles.card,
          {
            backgroundColor: colorConfig.bg,
            borderColor: isRecentlyMoved ? '#2563EB' : colorConfig.cardBorder,
            shadowColor: isRecentlyMoved ? '#2563EB' : colorConfig.shadow,
          },
          isRecentlyMoved && {
            borderWidth: 2.5,
          },
        ]}
      >
        {isRecentlyMoved && (
          <View
            accessibilityRole="text"
            style={{
              alignSelf: 'flex-start',
              backgroundColor: '#EFF6FF',
              borderWidth: 1,
              borderColor: '#93C5FD',
              borderRadius: 6,
              paddingHorizontal: 7,
              paddingVertical: 2,
              marginBottom: 4,
            }}
          >
            <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#1D4ED8' }}>
              ✨ 방금 이동됨
            </Text>
          </View>
        )}
        {/* Noteshelf 페이퍼 속지 템플릿 패턴 (줄간격 동기화) */}
        <PaperTemplatePattern template={note.paperTemplate} lineSpacing={dynamicLineHeight} />

        {/* Card Header (색상뿐 아니라 아이콘+텍스트로 고정·잠금·PDF·체크리스트 상태를 명확 구분) */}
        <View style={styles.header}>
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 4, flex: 1 }}>
            <TouchableOpacity
              style={styles.pinButton}
              onPress={(e) => {
                e.stopPropagation();
                togglePin(note.id);
              }}
              accessibilityRole="button"
              accessibilityLabel={note.isPinned ? '고정 해제' : '고정'}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Pin
                size={14}
                color={note.isPinned ? '#E11D48' : colorConfig.textMuted}
                fill={note.isPinned ? '#E11D48' : 'none'}
              />
            </TouchableOpacity>

            {note.isPinned && (
              <View style={{ backgroundColor: 'rgba(225,29,72,0.12)', paddingHorizontal: 5, paddingVertical: 1.5, borderRadius: 5 }}>
                <Text style={{ fontSize: 10, fontWeight: '800', color: '#BE123C' }}>고정</Text>
              </View>
            )}

            {isContentProtected && (
              <TouchableOpacity
                style={{ flexDirection: 'row', alignItems: 'center', gap: 2, backgroundColor: 'rgba(239,68,68,0.12)', paddingHorizontal: 5, paddingVertical: 1.5, borderRadius: 5 }}
                onPress={(e) => {
                  e.stopPropagation();
                  if (note.isLocked) {
                    openLockModal(note, () => toggleNoteLock(note.id));
                  } else {
                    const target = resolveLockTargetNote();
                    if (target) {
                      openLockModal(target, () => openEditNoteEditor(note, true));
                    }
                  }
                }}
                accessibilityRole="button"
                accessibilityLabel="잠긴 메모 잠금 해제"
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              >
                <Ionicons name="lock-closed" size={11} color="#DC2626" />
                <Text style={{ fontSize: 10, fontWeight: '800', color: '#DC2626' }}>잠금</Text>
              </TouchableOpacity>
            )}

            {isPdfNote && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, backgroundColor: 'rgba(37,99,235,0.12)', paddingHorizontal: 5, paddingVertical: 1.5, borderRadius: 5 }}>
                <FileText size={10} color="#1D4ED8" />
                <Text style={{ fontSize: 10, fontWeight: '800', color: '#1D4ED8' }}>PDF</Text>
              </View>
            )}

            {note.checklist && note.checklist.length > 0 && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, backgroundColor: 'rgba(5,150,105,0.12)', paddingHorizontal: 5, paddingVertical: 1.5, borderRadius: 5 }}>
                <CheckSquare size={10} color="#047857" />
                <Text style={{ fontSize: 10, fontWeight: '800', color: '#047857' }}>체크</Text>
              </View>
            )}

            {note.reminder && (
              <TouchableOpacity
                onPress={(e) => {
                  e.stopPropagation();
                  openReminderModal(note);
                }}
                accessibilityRole="button"
                accessibilityLabel="리마인더 설정 열기"
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              >
                <Ionicons name="alarm" size={13} color="#DC2626" />
              </TouchableOpacity>
            )}
          </View>

          <View style={styles.headerRight}>
            <Text style={[styles.dateText, { color: colorConfig.textMuted }]} numberOfLines={1}>
              {formattedDate}
            </Text>

            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="메모 메뉴 더보기"
              aria-expanded={isActionMenuOpen}
              onPress={(e) => {
                e.stopPropagation();
                setIsActionMenuOpen((prev) => !prev);
              }}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              style={[
                styles.headerActionBtn,
                {
                  paddingHorizontal: 5,
                  paddingVertical: 2,
                  borderRadius: 6,
                  backgroundColor: isActionMenuOpen ? 'rgba(15, 23, 42, 0.08)' : 'transparent',
                },
              ]}
            >
              <Ionicons
                name={isActionMenuOpen ? 'close' : 'ellipsis-horizontal'}
                size={15}
                color={colorConfig.text}
              />
            </TouchableOpacity>
          </View>
        </View>

        {/* 더보기(⋯) 클릭 시 펼쳐지는 빠른 액션 바 (모바일/데스크톱 넓은 터치 영역) */}
        {isActionMenuOpen && (
          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: 6,
              paddingVertical: 6,
              paddingHorizontal: 8,
              marginBottom: 8,
              borderRadius: 10,
              backgroundColor: 'rgba(255, 255, 255, 0.86)',
              borderWidth: 1,
              borderColor: 'rgba(15, 23, 42, 0.08)',
            }}
          >
            <NoteManagementActions note={note} onDone={() => setIsActionMenuOpen(false)} />
            <TouchableOpacity
              onPress={(e) => {
                e.stopPropagation();
                setIsActionMenuOpen(false);
                runProtectedAction(() => openWidgetModal(note));
              }}
              accessibilityRole="button"
              accessibilityLabel="위젯 미리보기 열기"
              style={{ flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 6, paddingVertical: 3 }}
            >
              <Ionicons name="apps-outline" size={13} color="#334155" />
              <Text style={{ fontSize: 11, fontWeight: '700', color: '#334155' }}>위젯 미리보기</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={(e) => {
                e.stopPropagation();
                setIsActionMenuOpen(false);
                openReminderModal(note);
              }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 6, paddingVertical: 3 }}
            >
              <Ionicons
                name={note.reminder ? 'alarm' : 'alarm-outline'}
                size={13}
                color={note.reminder ? '#DC2626' : '#334155'}
              />
              <Text style={{ fontSize: 11, fontWeight: '700', color: note.reminder ? '#DC2626' : '#334155' }}>
                알람
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={(e) => {
                e.stopPropagation();
                setIsActionMenuOpen(false);
                if (note.isLocked) {
                  openLockModal(note, () => {
                    toggleNoteLock(note.id);
                  });
                } else {
                  toggleNoteLock(note.id);
                }
              }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 6, paddingVertical: 3 }}
            >
              <Ionicons
                name={note.isLocked ? 'lock-closed' : 'lock-open-outline'}
                size={13}
                color={note.isLocked ? '#EF4444' : '#334155'}
              />
              <Text style={{ fontSize: 11, fontWeight: '700', color: note.isLocked ? '#EF4444' : '#334155' }}>
                {note.isLocked ? '잠금해제' : '잠금'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={(e) => {
                e.stopPropagation();
                setIsActionMenuOpen(false);
                runProtectedAction(() => duplicateNote(note.id));
              }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 6, paddingVertical: 3 }}
            >
              <Copy size={12} color="#334155" />
              <Text style={{ fontSize: 11, fontWeight: '700', color: '#334155' }}>복제</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={(e) => {
                e.stopPropagation();
                setIsActionMenuOpen(false);
                runProtectedAction(() => setIsShareModalOpen(true));
              }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 6, paddingVertical: 3 }}
            >
              <Ionicons name="share-outline" size={13} color="#334155" />
              <Text style={{ fontSize: 11, fontWeight: '700', color: '#334155' }}>공유</Text>
            </TouchableOpacity>


          </View>
        )}

        {/* Title (잠금 배지는 상단 헤더 1곳 + 본문 보호 실드로 통일하여 아이콘 3중 중복 제거) */}
        {note.isLocked ? (
          <TouchableOpacity activeOpacity={0.8} onPress={handleCardPress} accessibilityRole="button" accessibilityLabel="비밀번호로 보호된 메모 열기" style={styles.lockedTitleRow}>
            <Text style={[styles.title, { color: colorConfig.text }]} numberOfLines={2}>
              비밀번호로 보호된 메모
            </Text>
          </TouchableOpacity>
        ) : (() => {
          const derivedTitle = getNoteDisplayTitle(note, '');
          if (!derivedTitle) return null;
          return (
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={handleCardPress}
              accessibilityRole="button"
              accessibilityLabel={`${derivedTitle} 메모 열기`}
              style={Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : undefined}
            >
              <Text
                style={[styles.title, { color: colorConfig.text }]}
                numberOfLines={2}
              >
                {derivedTitle}
              </Text>
            </TouchableOpacity>
          );
        })()}

        {/* PDF 발췌 스티커: 원문 보기 + 실시간 연결 상태(연결됨 / 잠긴 원문 / 동일 이름 / 휴지통 / 삭제됨) 함께 표시 */}
        {!note.isLocked && primarySourceLink && resolvedSourceInfo && (
          <TouchableOpacity
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              alignSelf: 'flex-start',
              gap: 5,
              backgroundColor:
                resolvedSourceInfo.status === 'locked'
                  ? '#FEF2F2'
                  : resolvedSourceInfo.status === 'linked'
                  ? '#EFF6FF'
                  : '#FFFBEB',
              borderWidth: 1,
              borderColor:
                resolvedSourceInfo.status === 'locked'
                  ? '#FECACA'
                  : resolvedSourceInfo.status === 'linked'
                  ? '#93C5FD'
                  : '#FCD34D',
              paddingHorizontal: 9,
              paddingVertical: 4,
              borderRadius: 8,
              marginBottom: 6,
              maxWidth: '100%',
            }}
            onPress={(e) => {
              e.stopPropagation();
              openPdfSourceLink(primarySourceLink);
            }}
            accessibilityRole="button"
            accessibilityLabel={`원문 보기 ${resolvedSourceInfo.docTitle} ${resolvedSourceInfo.statusLabel}`}
          >
            <Ionicons
              name={
                resolvedSourceInfo.status === 'locked'
                  ? 'lock-closed'
                  : resolvedSourceInfo.status === 'linked'
                  ? 'book-outline'
                  : 'warning-outline'
              }
              size={12}
              color={
                resolvedSourceInfo.status === 'locked'
                  ? '#DC2626'
                  : resolvedSourceInfo.status === 'linked'
                  ? '#1D4ED8'
                  : '#B45309'
              }
            />
            <Text
              style={{
                fontSize: 11,
                fontWeight: '800',
                color:
                  resolvedSourceInfo.status === 'locked'
                    ? '#DC2626'
                    : resolvedSourceInfo.status === 'linked'
                    ? '#1D4ED8'
                    : '#B45309',
                flexShrink: 1,
              }}
              numberOfLines={1}
            >
              {resolvedSourceInfo.status === 'linked'
                ? `원문 보기 · ${resolvedSourceInfo.docTitle} (P.${resolvedSourceInfo.pageNumber}쪽) · 연결됨`
                : resolvedSourceInfo.status === 'locked'
                ? `원문 보기 · ${resolvedSourceInfo.docTitle} (${resolvedSourceInfo.statusLabel})`
                : `원문 연결 확인 · ${resolvedSourceInfo.docTitle} (${resolvedSourceInfo.statusLabel})`}
            </Text>
          </TouchableOpacity>
        )}

        {/* Reminder Badge */}
        {note.reminder && (
          <TouchableOpacity
            style={styles.reminderBadge}
            onPress={(e) => {
              e.stopPropagation();
              openReminderModal(note);
            }}
          >
            <Ionicons name="alarm" size={12} color="#DC2626" />
            <Text style={styles.reminderBadgeText}>
              {note.reminder.date} {note.reminder.time || '종일'}
              {note.reminder.repeat && note.reminder.repeat !== 'none' ? ` (${note.reminder.repeat})` : ''}
            </Text>
          </TouchableOpacity>
        )}

        {/* Jnotes 다이어리 플래너 스티커 스탬프 배지 */}
        {note.stickers && note.stickers.length > 0 && (
          <View style={styles.cardStickerRow}>
            {note.stickers.map((st) => (
              <View
                key={st.id}
                style={[
                  styles.cardStickerBadge,
                  {
                    backgroundColor: (st.color || '#8B5CF6') + '18',
                    borderColor: (st.color || '#8B5CF6') + '44',
                  },
                ]}
              >
                <Text style={styles.cardStickerEmoji}>{st.emoji}</Text>
                <Text style={[styles.cardStickerLabel, { color: st.color || colorConfig.text }]}>
                  {st.label}
                </Text>
              </View>
            ))}
          </View>
        )}

        {/* In-Note Scrollable Content Area or Locked Shield (잠긴 메모 및 잠긴 PDF 발췌문 동일 보호) */}
        <View style={[styles.contentContainer, (isPdfNote || (note.audioNotes && note.audioNotes.length > 0)) && { maxHeight: 340 }]}>
          {isContentProtected ? (
            <TouchableOpacity
              style={styles.lockedContainer}
              onPress={handleCardPress}
              accessibilityRole="button"
              accessibilityLabel="잠긴 내용 PIN 입력 후 열기"
              activeOpacity={0.8}
            >
              <View style={styles.lockedIconWrap}>
                <Ionicons name="lock-closed" size={24} color="#64748B" />
              </View>
              <Text style={styles.lockedText}>
                {lockState.reason === 'source_pdf'
                  ? '잠긴 PDF에서 발췌된 메모'
                  : '비밀번호로 보호된 메모'}
              </Text>
              <Text style={styles.lockedSubText}>탭하여 PIN 입력 후 열기</Text>
            </TouchableOpacity>
          ) : (
            <ScrollView
              style={styles.innerScrollView}
              nestedScrollEnabled={true}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.scrollContent}
            >
            {/* Top Images Horizontal Slider */}
            {topImages.length > 0 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.imageScrollContainer}
              >
                {topImages.map((img, idx) => (
                  <TouchableOpacity
                    key={img.id || idx.toString()}
                    activeOpacity={0.85}
                    onPress={(e) => {
                      e.stopPropagation();
                      openImageViewer(img.uri, { cropRect: img.cropRect, pins: img.pins });
                    }}
                    style={styles.imageThumbWrapper}
                  >
                    <RenderCardImage
                      uri={img.uri}
                      cropRect={img.cropRect}
                      frameFillMode={img.frameFillMode}
                      pins={img.pins}
                      style={[
                        styles.imageThumb,
                        img.size === 'small' && { width: 60, height: 60 },
                        img.size === 'large' && { width: 130, height: 110 },
                      ]}
                    />
                    <View style={styles.zoomBadge}>
                      <ImageIcon size={9} color="#FFFFFF" />
                    </View>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}

            {/* Goodnotes / Notewise 스타일 정품 규격 PDF 문서 시트 프리뷰 */}
            {isPdfNote && pdfDoc ? (
              <TouchableOpacity
                activeOpacity={0.92}
                onPress={handleCardPress}
                style={styles.pdfMiniSheetWrapper}
              >
                <View style={styles.pdfMiniSheet}>
                  {note.pdfPages?.[0]?.renderedImageUri ? (
                    <>
                      {/* 실제 PDF 원본 1페이지 렌더링 이미지 */}
                      <Image
                        source={{ uri: note.pdfPages[0].renderedImageUri }}
                        style={styles.pdfMiniRealImage}
                        resizeMode="contain"
                      />
                      <View style={styles.pdfMiniRealBadge} pointerEvents="none">
                        <FileText size={10} color="#FFFFFF" />
                        <Text style={styles.pdfMiniRealBadgeText}>
                          PDF · {pdfDoc.pages.length}쪽
                        </Text>
                      </View>
                    </>
                  ) : (
                  <>
                  {/* 1. 상단 공식 헤더 */}
                  <View style={styles.pdfMiniHeaderRow}>
                    <View style={styles.pdfMiniDocBadge}>
                      <FileText size={11} color="#2563EB" />
                      <Text style={styles.pdfMiniDocTag}>STICKYCRAFT DOCUMENT</Text>
                    </View>
                    <Text style={styles.pdfMiniPageTag}>
                      PAGE 1 OF {pdfDoc.pages.length}
                    </Text>
                  </View>

                  {/* 2. 문서 공식 타이틀 및 소제목 */}
                  <Text style={styles.pdfMiniTitle} numberOfLines={2}>
                    {pdfDoc.pages[0]?.title || note.title}
                  </Text>
                  {pdfDoc.pages[0]?.subtitle ? (
                    <Text style={styles.pdfMiniSubtitle} numberOfLines={1}>
                      {pdfDoc.pages[0].subtitle}
                    </Text>
                  ) : null}

                  <View style={styles.pdfMiniDivider} />

                  {/* 3. 문서 본문 텍스트 (실제 PDF 문서 내용) */}
                  <Text style={styles.pdfMiniBodyText} numberOfLines={5}>
                    {pdfDoc.pages[0]?.content || note.content}
                  </Text>
                  </>
                  )}

                  {/* 4. 실시간 Bézier 벡터 필기 & 기하 도형(사각형, 원, 화살표) 오버레이 */}
                  {note.strokes && note.strokes.length > 0 && (
                    <View style={StyleSheet.absoluteFillObject} pointerEvents="none">
                      <Svg width="100%" height="100%" viewBox="0 0 720 1018" preserveAspectRatio="none">
                        {note.strokes
                          .filter((s) => (s.pageIndex || 1) === 1)
                          .map(renderStrokeItem)}
                      </Svg>
                    </View>
                  )}

                  {/* 5. 공간 배치 주석 메모 스티커 (textBoxes) */}
                  {note.textBoxes &&
                    note.textBoxes
                      .filter((t) => (t.pageIndex || 1) === 1)
                      .map((t) => {
                        const leftPct = Math.min(68, Math.max(4, (t.x / 720) * 100));
                        const topPct = Math.min(70, Math.max(6, (t.y / 1018) * 100));
                        return (
                          <View
                            key={t.id}
                            style={[
                              styles.pdfMiniStickyNote,
                              {
                                left: `${leftPct}%`,
                                top: `${topPct}%`,
                                backgroundColor: t.backgroundColor || '#FEF08A',
                              },
                            ]}
                            pointerEvents="none"
                          >
                            <Text
                              style={[
                                styles.pdfMiniStickyText,
                                { color: t.color || '#1E293B' },
                              ]}
                              numberOfLines={2}
                            >
                              {t.text || '📌 주석 메모'}
                            </Text>
                          </View>
                        );
                      })}

                  {/* 6. 공간 오디오 핀 인디케이터 (audioNotes) */}
                  {note.audioNotes &&
                    note.audioNotes
                      .filter((a) => (a.pageIndex || 1) === 1 && a.x !== undefined && a.y !== undefined)
                      .map((a) => {
                        const leftPct = Math.min(75, Math.max(4, ((a.x || 52) / 720) * 100));
                        const topPct = Math.min(75, Math.max(6, ((a.y || 215) / 1018) * 100));
                        return (
                          <View
                            key={a.id}
                            style={[
                              styles.pdfMiniAudioPin,
                              {
                                left: `${leftPct}%`,
                                top: `${topPct}%`,
                              },
                            ]}
                            pointerEvents="none"
                          >
                            <Text style={styles.pdfMiniAudioPinText}>
                              🎙️ {Math.floor(a.duration / 60)}:{(a.duration % 60).toString().padStart(2, '0')}
                            </Text>
                          </View>
                        );
                      })}

                  </View>
              </TouchableOpacity>
            ) : (
              <>
                {/* Text & Image Wrapping Render Engine */}
                {(() => {
                  const wrapImg = images.find((i) => i.wrapMode && i.wrapMode !== 'break');

                  // Case 1: 좌측 어울림 (사진 좌 + 글 우)
                  if (wrapImg && wrapImg.wrapMode === 'wrap-left') {
                    return (
                      <View style={styles.wrapContainerRow}>
                        <TouchableOpacity
                          activeOpacity={0.85}
                          onPress={(e) => {
                            e.stopPropagation();
                            openImageViewer(wrapImg.uri, {
                              cropRect: wrapImg.cropRect,
                              pins: wrapImg.pins,
                            });
                          }}
                          style={styles.wrapImageThumb}
                        >
                          <RenderCardImage
                            uri={wrapImg.uri}
                            cropRect={wrapImg.cropRect}
                            frameFillMode={wrapImg.frameFillMode}
                            pins={wrapImg.pins}
                            style={{
                              width: wrapImg.customWidth ? Math.min(130, wrapImg.customWidth) : 95,
                              height: wrapImg.customHeight ? Math.min(130, wrapImg.customHeight) : 85,
                              borderRadius: 8,
                            }}
                            resizeMode="cover"
                          />
                        </TouchableOpacity>
                        {note.content ? (
                          <TouchableOpacity activeOpacity={0.9} onPress={handleCardPress} style={{ flex: 1 }}>
                            <Text
                              style={[
                                styles.contentText,
                                {
                                  color: colorConfig.text,
                                  fontSize: dynamicFontSize,
                                  lineHeight: dynamicLineHeight,
                                },
                              ]}
                            >
                              {note.content}
                            </Text>
                          </TouchableOpacity>
                        ) : null}
                      </View>
                    );
                  }

                  // Case 2: 우측 어울림 (글 좌 + 사진 우)
                  if (wrapImg && wrapImg.wrapMode === 'wrap-right') {
                    return (
                      <View style={styles.wrapContainerRow}>
                        {note.content ? (
                          <TouchableOpacity activeOpacity={0.9} onPress={handleCardPress} style={{ flex: 1 }}>
                            <Text
                              style={[
                                styles.contentText,
                                {
                                  color: colorConfig.text,
                                  fontSize: dynamicFontSize,
                                  lineHeight: dynamicLineHeight,
                                },
                              ]}
                            >
                              {note.content}
                            </Text>
                          </TouchableOpacity>
                        ) : null}
                        <TouchableOpacity
                          activeOpacity={0.85}
                          onPress={(e) => {
                            e.stopPropagation();
                            openImageViewer(wrapImg.uri, {
                              cropRect: wrapImg.cropRect,
                              pins: wrapImg.pins,
                            });
                          }}
                          style={styles.wrapImageThumb}
                        >
                          <RenderCardImage
                            uri={wrapImg.uri}
                            cropRect={wrapImg.cropRect}
                            frameFillMode={wrapImg.frameFillMode}
                            pins={wrapImg.pins}
                            style={{
                              width: wrapImg.customWidth ? Math.min(130, wrapImg.customWidth) : 95,
                              height: wrapImg.customHeight ? Math.min(130, wrapImg.customHeight) : 85,
                              borderRadius: 8,
                            }}
                            resizeMode="cover"
                          />
                        </TouchableOpacity>
                      </View>
                    );
                  }

                  // Case 3: 사진 위에 글쓰기 (글 뒤로 / 워터마크 배경)
                  if (wrapImg && wrapImg.wrapMode === 'behind-text') {
                    return (
                      <TouchableOpacity
                        activeOpacity={0.9}
                        onPress={handleCardPress}
                        style={styles.behindTextWrapper}
                      >
                        <RenderCardImage
                          uri={wrapImg.uri}
                          cropRect={wrapImg.cropRect}
                          frameFillMode={wrapImg.frameFillMode}
                          style={[
                            StyleSheet.absoluteFillObject,
                            { opacity: wrapImg.opacity ?? 0.45, borderRadius: 8 },
                          ]}
                          resizeMode="cover"
                        />
                        <Text
                          style={[
                            styles.contentText,
                            {
                              color: colorConfig.text,
                              fontSize: dynamicFontSize,
                              lineHeight: dynamicLineHeight,
                              zIndex: 2,
                              textShadowColor: 'rgba(255,255,255,0.7)',
                              textShadowOffset: { width: 0, height: 1 },
                              textShadowRadius: 2,
                            },
                          ]}
                        >
                          {note.content}
                        </Text>
                      </TouchableOpacity>
                    );
                  }

                  // Case 4: 글 중간 삽입 (inline placement)
                  const middleImg = inlineImages[0];
                  if (middleImg && note.content) {
                    const parts = note.content.split('\n\n');
                    if (parts.length > 1) {
                      return (
                        <>
                          <TouchableOpacity activeOpacity={0.9} onPress={handleCardPress}>
                            <Text
                              style={[
                                styles.contentText,
                                {
                                  color: colorConfig.text,
                                  fontSize: dynamicFontSize,
                                  lineHeight: dynamicLineHeight,
                                },
                              ]}
                            >
                              {parts[0]}
                            </Text>
                          </TouchableOpacity>

                          <View style={styles.inlineImagesContainer}>
                            <TouchableOpacity
                              activeOpacity={0.85}
                              onPress={(e) => {
                                e.stopPropagation();
                                openImageViewer(middleImg.uri, {
                                  cropRect: middleImg.cropRect,
                                  pins: middleImg.pins,
                                });
                              }}
                              style={styles.inlineImageWrapper}
                            >
                            <RenderCardImage
                              uri={middleImg.uri}
                              cropRect={middleImg.cropRect}
                              frameFillMode={middleImg.frameFillMode}
                              pins={middleImg.pins}
                              style={{
                                width: '100%',
                                height: middleImg.customHeight ? Math.min(180, middleImg.customHeight) : 130,
                                borderRadius: 8,
                              }}
                              resizeMode={middleImg.frameFillMode || 'contain'}
                            />
                              <View style={styles.zoomBadge}>
                                <ImageIcon size={10} color="#FFFFFF" />
                              </View>
                            </TouchableOpacity>
                          </View>

                          <TouchableOpacity activeOpacity={0.9} onPress={handleCardPress}>
                            <Text
                              style={[
                                styles.contentText,
                                {
                                  color: colorConfig.text,
                                  fontSize: dynamicFontSize,
                                  lineHeight: dynamicLineHeight,
                                },
                              ]}
                            >
                              {parts.slice(1).join('\n\n')}
                            </Text>
                          </TouchableOpacity>
                        </>
                      );
                    }
                  }

                  // Case 5: 기본 분리 / 자리차지 (텍스트 일반 표시 + 아래 인라인 이미지)
                  return (
                    <>
                      {displayContent ? (
                        <TouchableOpacity
                          activeOpacity={0.9}
                          onPress={handleCardPress}
                        >
                          <Text
                            numberOfLines={isCanvasItem ? undefined : 4}
                            style={[
                              styles.contentText,
                              {
                                color: colorConfig.text,
                                fontSize: dynamicFontSize,
                                lineHeight: dynamicLineHeight,
                              },
                            ]}
                          >
                            {displayContent}
                          </Text>
                        </TouchableOpacity>
                      ) : null}

                      {note.noteType !== 'canvas' && inlineImages.length > 0 && (
                        <View style={styles.inlineImagesContainer}>
                          {inlineImages.map((img, idx) => {
                            const hasCustom = img.customWidth || img.customHeight;
                            const cardAlign =
                              img.align === 'center'
                                ? 'center'
                                : img.align === 'right'
                                ? 'flex-end'
                                : 'flex-start';
                            return (
                              <TouchableOpacity
                                key={img.id || idx.toString()}
                                activeOpacity={0.85}
                                onPress={(e) => {
                                  e.stopPropagation();
                                  openImageViewer(img.uri, {
                                    cropRect: img.cropRect,
                                    pins: img.pins,
                                  });
                                }}
                                style={[
                                  styles.inlineImageWrapper,
                                  {
                                    alignSelf: cardAlign,
                                    maxWidth: '100%',
                                    transform: [
                                      { translateX: img.x || 0 },
                                      { translateY: img.y || 0 },
                                      { scale: img.scale || 1 },
                                    ],
                                  },
                                ]}
                              >
                                {(() => {
                                  const isPdfExcerptImg =
                                    !!img.caption?.includes('발췌') ||
                                    !!img.id?.startsWith('pdfsnip_') ||
                                    !!img.id?.startsWith('img_sidesnip_');
                                  return (
                                    <>
                                      <RenderCardImage
                                        uri={img.uri}
                                        cropRect={img.cropRect}
                                        frameFillMode={img.frameFillMode}
                                        pins={img.pins}
                                        style={[
                                          styles.inlineImage,
                                          hasCustom
                                            ? {
                                                width: Math.min(260, img.customWidth || 180),
                                                maxWidth: '100%',
                                                height: Math.min(180, img.customHeight || 130),
                                                backgroundColor: '#FFFFFF',
                                              }
                                            : isPdfExcerptImg
                                            ? {
                                                height: 150,
                                                width: '100%',
                                                backgroundColor: '#FFFFFF',
                                                borderWidth: 1,
                                                borderColor: '#E2E8F0',
                                              }
                                            : img.size === 'small'
                                            ? { height: 90, width: 120 }
                                            : img.size === 'large'
                                            ? { height: 200, width: '100%' }
                                            : { height: 140, width: '100%' },
                                        ]}
                                        resizeMode={img.frameFillMode || (isPdfExcerptImg || hasCustom ? 'contain' : 'cover')}
                                      />
                                      {isPdfExcerptImg && img.caption ? (
                                        <View
                                          style={{
                                            position: 'absolute',
                                            left: 6,
                                            right: 28,
                                            bottom: 6,
                                            alignSelf: 'flex-start',
                                            backgroundColor: 'rgba(15, 23, 42, 0.78)',
                                            paddingHorizontal: 6,
                                            paddingVertical: 2,
                                            borderRadius: 5,
                                          }}
                                        >
                                          <Text style={{ fontSize: 9.5, fontWeight: '700', color: '#FFFFFF' }} numberOfLines={1}>
                                            📄 {img.caption}
                                          </Text>
                                        </View>
                                      ) : null}
                                    </>
                                  );
                                })()}
                                <View style={styles.zoomBadge}>
                                  <ImageIcon size={10} color="#FFFFFF" />
                                </View>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      )}
                    </>
                  );
                })()}

                {/* Free Drawing / Handwriting Strokes + TextBox Layer (DrawNote & Notewise) */}
                {(note.freeDrawingData ||
                  (note.strokes && note.strokes.length > 0) ||
                  (note.noteType === 'canvas' &&
                    ((note.textBoxes && note.textBoxes.length > 0) ||
                      (note.images && note.images.length > 0)))) && (
                  <TouchableOpacity
                    activeOpacity={0.9}
                    onPress={handleCardPress}
                    style={styles.drawingCardContainer}
                  >
                    {note.freeDrawingData ? (
                      <RenderCardImage
                        uri={note.freeDrawingData}
                        style={styles.drawingImage}
                        resizeMode="contain"
                      />
                    ) : (
                      <View style={styles.drawingSvgWrap}>
                        {note.paperTemplate && (
                          <View style={StyleSheet.absoluteFillObject} pointerEvents="none">
                            <PaperTemplatePattern template={note.paperTemplate} />
                          </View>
                        )}
                        {/* 1페이지 첨부 이미지 썸네일 오버레이 */}
                        {note.noteType === 'canvas' &&
                          note.images
                            ?.filter((img) => (img.pageIndex || 1) === 1)
                            .map((img) => {
                              const leftPct = Math.min(68, Math.max(3, ((img.x || 72) / 720) * 100));
                              const topPct = Math.min(62, Math.max(4, ((img.y || 120) / 1018) * 100));
                              const widthPct = Math.min(65, Math.max(20, ((img.customWidth || 260) / 720) * 100));
                              return (
                                <View
                                  key={img.id}
                                  pointerEvents="none"
                                  style={{
                                    position: 'absolute',
                                    left: `${leftPct}%`,
                                    top: `${topPct}%`,
                                    width: `${widthPct}%`,
                                    height: 54,
                                    borderRadius: 4,
                                    overflow: 'hidden',
                                    borderWidth: 1,
                                    borderColor: 'rgba(15,23,42,0.12)',
                                    backgroundColor: '#FFFFFF',
                                  }}
                                >
                                  <RenderCardImage
                                    uri={img.uri}
                                    cropRect={img.cropRect}
                                    frameFillMode={img.frameFillMode}
                                    style={{ width: '100%', height: '100%' }}
                                    resizeMode={img.frameFillMode || 'contain'}
                                  />
                                </View>
                              );
                            })}
                        <Svg width="100%" height={140} viewBox="0 0 720 1018" preserveAspectRatio="xMidYMid meet">
                          {note.strokes
                            ?.filter((s) => (s.pageIndex || 1) === 1)
                            .map(renderStrokeItem)}
                        </Svg>
                        {/* 1페이지 텍스트 상자 미리보기 */}
                        {note.textBoxes &&
                          note.textBoxes
                            .filter((t) => (t.pageIndex || 1) === 1 && t.text?.trim())
                            .map((t) => {
                              const leftPct = Math.min(64, Math.max(4, (t.x / 720) * 100));
                              const topPct = Math.min(72, Math.max(6, (t.y / 1018) * 100));
                              return (
                                <View
                                  key={t.id}
                                  pointerEvents="none"
                                  style={[
                                    styles.pdfMiniStickyNote,
                                    {
                                      left: `${leftPct}%`,
                                      top: `${topPct}%`,
                                      backgroundColor: t.backgroundColor || 'rgba(255,255,255,0.92)',
                                    },
                                  ]}
                                >
                                  <Text
                                    style={[
                                      styles.pdfMiniStickyText,
                                      { color: t.color || '#1E293B' },
                                    ]}
                                    numberOfLines={2}
                                  >
                                    {t.text}
                                  </Text>
                                </View>
                              );
                            })}
                      </View>
                    )}
                  </TouchableOpacity>
                )}
              </>
            )}

            {/* ColorNote 스타일 인터랙티브 체크리스트 (진행률 바 & 취소선 & 통계) */}
            {note.checklist && note.checklist.length > 0 && (() => {
              const completedCount = note.checklist.filter((c) => c.completed).length;
              const totalCount = note.checklist.length;
              const percent = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

              return (
                <View style={styles.checklistContainer}>
                  {/* Checklist Mini Header & Progress */}
                  <View style={styles.checklistHeaderRow}>
                    <View style={[styles.checklistStatsBadge, { backgroundColor: colorConfig.headerBg }]}>
                      <Text style={[styles.checklistStatsText, { color: colorConfig.text }]}>
                        ✓ {completedCount}/{totalCount} 완료 ({percent}%)
                      </Text>
                    </View>
                    <View style={styles.checklistProgressBar}>
                      <View
                        style={[
                          styles.checklistProgressFill,
                          {
                            width: `${percent}%`,
                            backgroundColor: percent === 100 ? '#10B981' : colorConfig.text,
                          },
                        ]}
                      />
                    </View>
                  </View>

                  {note.checklist.map((item) => (
                    <TouchableOpacity
                      key={item.id}
                      style={styles.checkItemRow}
                      activeOpacity={0.7}
                      onPress={(e) => {
                        e.stopPropagation();
                        toggleChecklistItem(note.id, item.id);
                      }}
                    >
                      {item.completed ? (
                        <CheckSquare size={16} color="#059669" />
                      ) : (
                        <Square size={16} color={colorConfig.textMuted} />
                      )}
                      <Text
                        style={[
                          styles.checkItemText,
                          {
                            color: colorConfig.text,
                            fontSize: dynamicFontSize,
                            lineHeight: Math.round(dynamicFontSize * 1.4),
                          },
                          item.completed && [
                            styles.checkItemCompleted,
                            { color: colorConfig.textMuted, textDecorationLine: 'line-through' },
                          ],
                        ]}
                        numberOfLines={2}
                      >
                        {item.text}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              );
            })()}

            {/* Noteshelf & Jnotes 음성 녹음 메모 (실제 재생 가능한 오디오 스트림이 있는 녹음만 노출) */}
            {validAudioNotes.length > 0 && (
              <View style={{ marginTop: 8, gap: 4 }}>
                {validAudioNotes.map((audio, idx) => (
                  <AudioPlayerBar
                    key={audio.id}
                    audio={audio}
                    index={idx}
                    totalCount={validAudioNotes.length}
                    isPdfNote={isPdfNote}
                    accentColor={colorConfig.text}
                    onUpdateTitle={(newTitle) => {
                      if (note.audioNotes) {
                        updateNote(note.id, {
                          audioNotes: note.audioNotes.map((a) =>
                            a.id === audio.id ? { ...a, title: newTitle } : a
                          ),
                        });
                      }
                    }}
                    onUpdateAudio={(partial) => {
                      if (note.audioNotes) {
                        updateNote(note.id, {
                          audioNotes: note.audioNotes.map((a) =>
                            a.id === audio.id ? { ...a, ...partial } : a
                          ),
                        });
                      }
                    }}
                    onPressPageBadge={() => {
                      handleCardPress();
                    }}
                  />
                ))}
              </View>
            )}
          </ScrollView>
          )}
        </View>

        {/* Card Footer: Tags */}
        {note.tags && note.tags.length > 0 && (
          <View style={styles.footerTags}>
            {note.tags.slice(0, 3).map((tag) => (
              <TouchableOpacity
                key={tag}
                style={[
                  styles.tagBadge,
                  { backgroundColor: colorConfig.headerBg },
                ]}
                onPress={(e) => {
                  e.stopPropagation();
                  setSelectedTag(tag);
                }}
              >
                <Tag size={9} color={colorConfig.text} />
                <Text style={[styles.tagText, { color: colorConfig.text }]}>
                  #{tag}
                </Text>
              </TouchableOpacity>
            ))}
            {note.tags.length > 3 && (
              <Text style={[styles.tagMore, { color: colorConfig.textMuted }]}>
                +{note.tags.length - 3}
              </Text>
            )}
          </View>
        )}

        {/* Deco Element: Bottom Right Corner Fold */}
        {note.decoStyle === 'corner-fold' && (
          <View
            style={[
              styles.cornerFold,
              { borderTopColor: colorConfig.cardBorder },
            ]}
          />
        )}
      </View>

      {/* 액자 카드 공유 모달 */}
      <ShareCardModal
        visible={isShareModalOpen}
        onClose={() => setIsShareModalOpen(false)}
        note={note}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  wrapper: {
    position: 'relative',
    marginVertical: 8,
    paddingTop: 10,
  },
  card: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 10,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 7,
    elevation: 4,
    overflow: 'hidden',
  },
  tape: {
    position: 'absolute',
    top: -8,
    alignSelf: 'center',
    width: 68,
    height: 18,
    borderRadius: 2,
    zIndex: 10,
    transform: [{ rotate: '-1.5deg' }],
    borderWidth: 0.5,
    borderColor: 'rgba(255,255,255,0.4)',
  },
  pushPinContainer: {
    position: 'absolute',
    top: -7,
    alignSelf: 'center',
    alignItems: 'center',
    zIndex: 10,
  },
  pushPinHead: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#DC2626',
    borderWidth: 1.5,
    borderColor: '#FEE2E2',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 2,
    elevation: 3,
  },
  pushPinPoint: {
    width: 2,
    height: 4,
    backgroundColor: '#71717A',
  },
  cornerFold: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 0,
    height: 0,
    backgroundColor: 'transparent',
    borderStyle: 'solid',
    borderRightWidth: 16,
    borderTopWidth: 16,
    borderRightColor: 'transparent',
    borderTopColor: '#CBD5E1',
    opacity: 0.85,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  pinButton: {
    padding: 2,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  headerActionBtn: {
    padding: 3,
    borderRadius: 4,
  },
  dateText: {
    fontSize: 10,
    fontWeight: '500',
    marginLeft: 2,
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
    lineHeight: 20,
    marginBottom: 6,
  },
  lockedTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  reminderBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FEE2E2',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    alignSelf: 'flex-start',
    marginBottom: 8,
  },
  reminderBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#DC2626',
  },
  cardStickerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    marginBottom: 6,
  },
  cardStickerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  cardStickerEmoji: {
    fontSize: 11,
  },
  cardStickerLabel: {
    fontSize: 10,
    fontWeight: '700',
  },
  lockedContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 24,
    paddingHorizontal: 16,
    backgroundColor: 'rgba(0,0,0,0.03)',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.06)',
    borderStyle: 'dashed',
    marginVertical: 4,
  },
  lockedIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.05)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  lockedText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#475569',
    textAlign: 'center',
  },
  lockedSubText: {
    fontSize: 11,
    color: '#94A3B8',
    marginTop: 2,
    textAlign: 'center',
  },
  contentContainer: {
    maxHeight: 260,
  },
  innerScrollView: {
    flexGrow: 0,
  },
  scrollContent: {
    paddingBottom: 4,
  },
  contentText: {
    fontWeight: '400',
  },
  imageScrollContainer: {
    flexDirection: 'row',
    marginBottom: 8,
  },
  imageThumbWrapper: {
    marginRight: 8,
    position: 'relative',
    borderRadius: 8,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.08)',
  },
  wrapContainerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginBottom: 6,
  },
  wrapImageThumb: {
    borderRadius: 8,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.08)',
  },
  behindTextWrapper: {
    position: 'relative',
    padding: 8,
    borderRadius: 8,
    overflow: 'hidden',
    minHeight: 80,
  },
  imageThumb: {
    width: 80,
    height: 80,
    borderRadius: 7,
    backgroundColor: '#E2E8F0',
  },
  inlineImagesContainer: {
    marginVertical: 8,
    gap: 8,
  },
  inlineImageWrapper: {
    position: 'relative',
    borderRadius: 8,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.08)',
  },
  inlineImage: {
    borderRadius: 8,
    backgroundColor: '#E2E8F0',
  },
  zoomBadge: {
    position: 'absolute',
    bottom: 4,
    right: 4,
    backgroundColor: 'rgba(0,0,0,0.6)',
    borderRadius: 4,
    padding: 2,
  },
  drawingCardContainer: {
    marginVertical: 6,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: 'rgba(255, 255, 255, 0.4)',
    borderWidth: 1,
    borderColor: 'rgba(0, 0, 0, 0.06)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  drawingImage: {
    width: '100%',
    height: 140,
    borderRadius: 8,
  },
  drawingSvgWrap: {
    width: '100%',
    height: 140,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checklistContainer: {
    marginTop: 8,
    gap: 5,
  },
  checklistHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  checklistStatsBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  checklistStatsText: {
    fontSize: 10,
    fontWeight: '700',
  },
  checklistProgressBar: {
    flex: 1,
    height: 4,
    backgroundColor: 'rgba(0, 0, 0, 0.08)',
    borderRadius: 2,
    overflow: 'hidden',
  },
  checklistProgressFill: {
    height: '100%',
    borderRadius: 2,
  },
  checkItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 2,
  },
  checkItemText: {
    fontSize: 12.5,
    flex: 1,
    lineHeight: 17,
  },
  checkItemCompleted: {
    textDecorationLine: 'line-through',
    opacity: 0.55,
  },
  footerTags: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    marginTop: 8,
    paddingTop: 6,
    borderTopWidth: 0.5,
    borderTopColor: 'rgba(0,0,0,0.06)',
    alignItems: 'center',
  },
  tagBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 6,
  },
  tagText: {
    fontSize: 10,
    fontWeight: '600',
  },
  tagMore: {
    fontSize: 10,
    fontWeight: '500',
  },
  // Goodnotes / Notewise 정품 규격 PDF 문서 시트 프리뷰 스타일
  pdfMiniSheetWrapper: {
    marginVertical: 4,
    borderRadius: 9,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 5,
    elevation: 3,
  },
  pdfMiniSheet: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 26,
    minHeight: 185,
    maxHeight: 220,
    overflow: 'hidden',
    position: 'relative',
  },
  pdfMiniRealImage: {
    ...StyleSheet.absoluteFillObject,
    width: '100%',
    height: '100%',
    backgroundColor: '#FFFFFF',
  },
  pdfMiniRealBadge: {
    position: 'absolute',
    right: 6,
    bottom: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(220, 38, 38, 0.92)',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
  },
  pdfMiniRealBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
  },
  pdfMiniHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  pdfMiniDocBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  pdfMiniDocTag: {
    fontSize: 8,
    fontWeight: '800',
    color: '#64748B',
    letterSpacing: 0.6,
  },
  pdfMiniPageTag: {
    fontSize: 7.5,
    fontWeight: '700',
    color: '#94A3B8',
  },
  pdfMiniTitle: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#0F172A',
    lineHeight: 15,
  },
  pdfMiniSubtitle: {
    fontSize: 9.5,
    fontWeight: '600',
    color: '#2563EB',
    marginTop: 2,
  },
  pdfMiniDivider: {
    height: 1,
    backgroundColor: '#F1F5F9',
    marginVertical: 5,
  },
  pdfMiniBodyText: {
    fontSize: 8.5,
    color: '#475569',
    lineHeight: 12.5,
  },
  pdfMiniStickyNote: {
    position: 'absolute',
    borderRadius: 4,
    borderWidth: 0.8,
    borderColor: '#FACC15',
    paddingHorizontal: 5,
    paddingVertical: 2,
    maxWidth: '55%',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.12,
    shadowRadius: 2,
    elevation: 2,
    zIndex: 5,
  },
  pdfMiniStickyText: {
    fontSize: 8,
    fontWeight: '700',
    lineHeight: 11,
  },
  pdfMiniAudioPin: {
    position: 'absolute',
    backgroundColor: '#2563EB',
    borderRadius: 8,
    paddingHorizontal: 4,
    paddingVertical: 1.5,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.15,
    shadowRadius: 2,
    elevation: 2,
    zIndex: 6,
  },
  pdfMiniAudioPinText: {
    fontSize: 7.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
