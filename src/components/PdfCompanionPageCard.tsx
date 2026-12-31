import React from 'react';
import { View, Text, Image, TouchableOpacity, StyleSheet, LayoutChangeEvent } from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import {
  FreeTextBox,
  NoteImage,
  PageOverlayItem,
  PaperTemplate,
  PdfHeaderFooterConfig,
  PdfPageData,
  PdfPageMarginConfig,
  PdfRedactionRect,
  PdfStampItem,
  PdfTextHighlightRect,
  PdfWatermarkConfig,
} from '../types/note';
import { computeEffectivePageGeometry } from '../utils/pdfMarginExport';
import { getEffectiveFontFamilyCss } from '../utils/richTextFormatting';
import { PaperTemplatePattern } from './PaperTemplatePattern';
import { CommittedDocumentStrokesLayer, StrokeWithPage } from './CommittedDocumentStrokesLayer';

interface CompanionDocPageFallback {
  title: string;
  subtitle: string;
  content: string;
}

interface PdfCompanionPageCardProps {
  pageNumber: number;
  totalPages: number;
  baseWidth: number;
  baseHeight: number;
  isPdfMode: boolean;
  isNightMode: boolean;
  paperTemplate: PaperTemplate;
  pageTemplate?: PaperTemplate;
  rotationDeg?: number;
  pageData?: PdfPageData;
  docPageFallback?: CompanionDocPageFallback;
  pageMargins: Record<number, PdfPageMarginConfig>;
  strokes: StrokeWithPage[];
  highlights: PdfTextHighlightRect[];
  textBoxes: FreeTextBox[];
  stamps: PdfStampItem[];
  redactions: PdfRedactionRect[];
  pageImages?: NoteImage[];
  pageOverlays?: PageOverlayItem[];
  headerFooter?: PdfHeaderFooterConfig;
  hiddenLayerIds: Set<string>;
  watermark?: PdfWatermarkConfig;
  sheetBaseStyle: any;
  companionSheetStyle: any;
  onSelectPage: (pageNumber: number) => void;
  onPageLayout?: (pageNumber: number, y: number, height: number) => void;
}

/**
 * 연속 세로 스크롤(Continuous) 및 양면 보기(Two-Up)에서 비활성 페이지를
 * 활성 시트와 동일한 여백(127)·회전(130)·하이라이트(126)·레이어 필터(111)·이미지·수정테이프·서명·텍스트 상자 규칙으로 렌더링합니다.
 */
export const PdfCompanionPageCard: React.FC<PdfCompanionPageCardProps> = React.memo(
  ({
    pageNumber,
    totalPages,
    baseWidth,
    baseHeight,
    isPdfMode,
    isNightMode,
    paperTemplate,
    pageTemplate,
    rotationDeg = 0,
    pageData,
    docPageFallback,
    pageMargins,
    strokes,
    highlights,
    textBoxes,
    stamps,
    redactions,
    pageImages = [],
    pageOverlays = [],
    headerFooter,
    hiddenLayerIds,
    watermark,
    sheetBaseStyle,
    companionSheetStyle,
    onSelectPage,
    onPageLayout,
  }) => {
    const geo = React.useMemo(
      () =>
        computeEffectivePageGeometry(
          baseWidth || 720,
          baseHeight || 1018,
          pageNumber,
          pageMargins,
          pageData
        ),
      [baseWidth, baseHeight, pageNumber, pageMargins, pageData]
    );

    const visibleStrokes = React.useMemo(
      () =>
        strokes.filter(
          (s) =>
            (s.pageIndex || 1) === pageNumber &&
            (!s.layerId || !hiddenLayerIds.has(s.layerId))
        ),
      [strokes, pageNumber, hiddenLayerIds]
    );

    const visibleHighlights = React.useMemo(
      () =>
        highlights.filter(
          (hl) =>
            hl.pageIndex === pageNumber &&
            (!hl.layerId || !hiddenLayerIds.has(hl.layerId))
        ),
      [highlights, pageNumber, hiddenLayerIds]
    );

    const visibleTextBoxes = React.useMemo(
      () =>
        textBoxes.filter(
          (tb) =>
            (tb.pageIndex || 1) === pageNumber &&
            (!tb.layerId || !hiddenLayerIds.has(tb.layerId))
        ),
      [textBoxes, pageNumber, hiddenLayerIds]
    );

    const pImages = React.useMemo(
      () => pageImages.filter((img) => (img.pageIndex || 1) === pageNumber),
      [pageImages, pageNumber]
    );
    const pOverlays = React.useMemo(
      () =>
        pageOverlays.filter(
          (ov) =>
            (ov.pageIndex || 1) === pageNumber &&
            (!ov.layerId || !hiddenLayerIds.has(ov.layerId))
        ),
      [pageOverlays, pageNumber, hiddenLayerIds]
    );

    const pStamps = React.useMemo(
      () => stamps.filter((st) => st.pageIndex === pageNumber),
      [stamps, pageNumber]
    );
    const pRedactions = React.useMemo(
      () => redactions.filter((rd) => rd.pageIndex === pageNumber),
      [redactions, pageNumber]
    );

    const hasExtraMargin = geo.rightExtraPx > 0 || geo.bottomExtraPx > 0;
    const hasCustomHeight =
      hasExtraMargin ||
      Boolean(isPdfMode && pageData?.aspectRatio && Math.abs(geo.baseHeight - (baseHeight || 1018)) > 4);
    const effectiveTemplate = pageTemplate || paperTemplate;

    const handleLayout = (e: LayoutChangeEvent) => {
      if (onPageLayout) {
        onPageLayout(pageNumber, e.nativeEvent.layout.y, e.nativeEvent.layout.height);
      }
    };

    return (
      <TouchableOpacity
        activeOpacity={0.95}
        onPress={() => onSelectPage(pageNumber)}
        onLayout={handleLayout}
        accessibilityRole="button"
        accessibilityLabel={`${pageNumber}페이지 선택하여 필기`}
        style={[
          sheetBaseStyle,
          companionSheetStyle,
          isNightMode
            ? { backgroundColor: '#0F172A', borderColor: '#1E293B' }
            : effectiveTemplate === 'dark'
            ? { backgroundColor: '#1E293B' }
            : null,
          hasExtraMargin && {
            width: geo.totalWidth,
            maxWidth: geo.totalWidth,
          },
          hasCustomHeight && {
            minHeight: geo.totalHeight,
            height: geo.totalHeight,
          },
          rotationDeg ? { transform: [{ rotate: `${rotationDeg}deg` }] } : null,
        ]}
      >
        <View
          style={
            hasExtraMargin
              ? {
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  width: geo.baseWidth,
                  height: geo.baseHeight,
                }
              : StyleSheet.absoluteFill
          }
          pointerEvents="none"
        >
          {!pageData?.renderedImageUri &&
            (!isPdfMode || pageTemplate || !docPageFallback) && (
              <View style={StyleSheet.absoluteFill}>
                <PaperTemplatePattern template={isNightMode ? 'dark' : effectiveTemplate} />
              </View>
            )}

          {pageData?.renderedImageUri ? (
            <Image
              source={{ uri: pageData.renderedImageUri }}
              style={StyleSheet.absoluteFill}
              resizeMode="contain"
            />
          ) : docPageFallback ? (
            <View style={[localStyles.fallbackContent, isNightMode && localStyles.fallbackContentDark]}>
              <View style={localStyles.headerRow}>
                <Text style={[localStyles.docTag, isNightMode && localStyles.docTagDark]}>
                  StickyCraft Document
                </Text>
                <Text style={[localStyles.pageTag, isNightMode && localStyles.pageTagDark]}>
                  PAGE {pageNumber} OF {totalPages}
                </Text>
              </View>
              <Text style={[localStyles.pageTitle, isNightMode && localStyles.pageTitleDark]}>
                {docPageFallback.title}
              </Text>
              <Text style={[localStyles.pageSubtitle, isNightMode && localStyles.pageSubtitleDark]}>
                {docPageFallback.subtitle}
              </Text>
              <View style={[localStyles.divider, isNightMode && localStyles.dividerDark]} />
              <Text style={[localStyles.bodyText, isNightMode && localStyles.bodyTextDark]}>
                {docPageFallback.content}
              </Text>
            </View>
          ) : null}
        </View>

        {geo.rightExtraPx > 0 && (
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: geo.baseWidth,
              top: 0,
              width: geo.rightExtraPx,
              height: geo.totalHeight,
              backgroundColor: isNightMode ? '#1E293B' : '#F8FAFC',
              borderLeftWidth: 1.5,
              borderStyle: 'dashed',
              borderLeftColor: isNightMode ? '#475569' : '#94A3B8',
            }}
          >
            <PaperTemplatePattern template={geo.backgroundPattern} />
          </View>
        )}

        {geo.bottomExtraPx > 0 && (
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: 0,
              top: geo.baseHeight,
              width: geo.baseWidth,
              height: geo.bottomExtraPx,
              backgroundColor: isNightMode ? '#1E293B' : '#F8FAFC',
              borderTopWidth: 1.5,
              borderStyle: 'dashed',
              borderTopColor: isNightMode ? '#475569' : '#94A3B8',
            }}
          >
            <PaperTemplatePattern template={geo.backgroundPattern} />
          </View>
        )}

        {watermark?.enabled && watermark.text.trim().length > 0 && (
          <View style={localStyles.watermarkOverlay} pointerEvents="none">
            <Text
              style={[
                localStyles.watermarkText,
                {
                  color: watermark.color || '#DC2626',
                  opacity: Math.max(0.05, Math.min(0.45, watermark.opacity || 0.14)),
                },
              ]}
            >
              {watermark.text}
            </Text>
          </View>
        )}

        {/* 수정 테이프(Whiteout) 오버레이 */}
        {pOverlays
          .filter((ov) => ov.type === 'whiteout')
          .map((ov) => (
            <View
              key={ov.id}
              pointerEvents="none"
              style={{
                position: 'absolute',
                left: ov.x,
                top: ov.y,
                width: Math.max(8, ov.width),
                height: Math.max(8, ov.height),
                backgroundColor: ov.whiteoutColor || '#FFFFFF',
                alignItems: 'center',
                justifyContent: 'center',
                paddingHorizontal: 3,
              }}
            >
              {ov.replacementText ? (
                <Text
                  numberOfLines={2}
                  style={{
                    fontSize: ov.replacementFontSize || 13,
                    fontWeight: '600',
                    color: ov.replacementTextColor || '#0F172A',
                    textAlign: 'center',
                  }}
                >
                  {ov.replacementText}
                </Text>
              ) : null}
            </View>
          ))}

        {/* 첨부 사진 및 서명/인감/스탬프 이미지 오버레이 */}
        {pImages.map((img) => {
          const w = Math.max(12, img.customWidth || img.width || 220);
          const h = Math.max(12, img.customHeight || img.height || 150);
          return (
            <Image
              key={img.id}
              source={{ uri: img.uri }}
              resizeMode="contain"
              style={{
                position: 'absolute',
                left: img.x ?? 48,
                top: img.y ?? 96,
                width: w,
                height: h,
                opacity: img.opacity ?? 1,
              }}
            />
          );
        })}
        {pOverlays
          .filter((ov) => ov.type === 'image' && Boolean(ov.uri))
          .map((ov) => (
            <Image
              key={ov.id}
              source={{ uri: ov.uri }}
              resizeMode="contain"
              style={{
                position: 'absolute',
                left: ov.x,
                top: ov.y,
                width: Math.max(16, ov.width),
                height: Math.max(16, ov.height),
                transform: ov.rotation ? [{ rotate: `${ov.rotation}deg` }] : undefined,
              }}
            />
          ))}

        <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" pointerEvents="none">
          {visibleHighlights.map((hl) => (
            <Rect
              key={hl.id}
              x={hl.nx * geo.baseWidth}
              y={hl.ny * geo.baseHeight}
              width={Math.max(4, hl.nw * geo.baseWidth)}
              height={Math.max(8, hl.nh * geo.baseHeight)}
              fill={hl.color || '#FACC15'}
              opacity={hl.opacity ?? 0.34}
              rx={2}
            />
          ))}
          <CommittedDocumentStrokesLayer strokes={visibleStrokes} selectedStrokeIds={[]} />
        </Svg>

        {visibleTextBoxes.map((tb) => {
          const cssFont = getEffectiveFontFamilyCss(tb.fontFamily);
          return (
            <View
              key={tb.id}
              pointerEvents="none"
              style={{
                position: 'absolute',
                left: tb.x,
                top: tb.y,
                paddingHorizontal: 6,
                paddingVertical: 4,
                borderRadius: 4,
                backgroundColor:
                  tb.backgroundColor && tb.backgroundColor !== 'transparent'
                    ? tb.backgroundColor
                    : undefined,
                maxWidth: Math.max(120, geo.totalWidth - tb.x - 16),
              }}
            >
              <Text
                style={{
                  fontSize: tb.fontSize || 16,
                  color: tb.color || '#1E293B',
                  lineHeight: Math.round((tb.fontSize || 16) * (tb.lineHeightMultiplier ?? 1.4)),
                  textAlign: tb.textAlign || 'left',
                  ...(cssFont ? { fontFamily: cssFont } : {}),
                }}
              >
                {tb.text || ''}
              </Text>
            </View>
          );
        })}

        {pStamps.map((st) => (
          <View
            key={st.id}
            pointerEvents="none"
            style={[
              localStyles.stampBadge,
              {
                left: st.x,
                top: st.y,
                borderColor: st.color,
                transform: [{ rotate: `${st.rotation ?? -8}deg` }],
              },
            ]}
          >
            <Text style={[localStyles.stampLabel, { color: st.color }]}>{st.label}</Text>
          </View>
        ))}

        {pOverlays
          .filter((ov) => ov.type === 'stamp')
          .map((ov) => (
            <View
              key={ov.id}
              pointerEvents="none"
              style={[
                localStyles.stampBadge,
                {
                  left: ov.x,
                  top: ov.y,
                  borderColor: ov.stampColor || '#DC2626',
                  transform: [{ rotate: `${ov.rotation ?? -6}deg` }],
                },
              ]}
            >
              <Text style={[localStyles.stampLabel, { color: ov.stampColor || '#DC2626' }]}>
                {ov.stampEmoji ? `${ov.stampEmoji} ` : ''}
                {ov.stampLabel || 'STAMP'}
              </Text>
            </View>
          ))}

        {pRedactions.map((rd) => (
          <View
            key={rd.id}
            pointerEvents="none"
            style={[
              localStyles.redactionBox,
              { left: rd.x, top: rd.y, width: rd.width, height: rd.height },
            ]}
          />
        ))}
        {pOverlays
          .filter((ov) => ov.type === 'redaction')
          .map((ov) => (
            <View
              key={ov.id}
              pointerEvents="none"
              style={[
                localStyles.redactionBox,
                {
                  left: ov.x,
                  top: ov.y,
                  width: ov.width,
                  height: ov.height,
                  backgroundColor: ov.redactionFillColor || '#09090B',
                },
              ]}
            />
          ))}

        {headerFooter?.enabled ? (
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            {headerFooter.headerText.trim() ? (
              <Text
                style={{
                  position: 'absolute',
                  top: 12,
                  left: 28,
                  fontSize: 11,
                  fontWeight: '600',
                  color: isNightMode ? '#94A3B8' : '#64748B',
                }}
              >
                {headerFooter.headerText.trim()}
              </Text>
            ) : null}
            {headerFooter.footerText.trim() ? (
              <Text
                style={{
                  position: 'absolute',
                  bottom: 12,
                  left: 28,
                  fontSize: 11,
                  fontWeight: '600',
                  color: isNightMode ? '#94A3B8' : '#64748B',
                }}
              >
                {headerFooter.footerText.trim()}
              </Text>
            ) : null}
            {headerFooter.showPageNumbers ? (
              <Text
                style={{
                  position: 'absolute',
                  bottom: 12,
                  right: 28,
                  fontSize: 11,
                  fontWeight: '600',
                  color: isNightMode ? '#94A3B8' : '#64748B',
                }}
              >
                {pageNumber} / {totalPages}
              </Text>
            ) : null}
          </View>
        ) : null}

        <View style={localStyles.focusBadge} pointerEvents="none">
          <Text style={localStyles.focusBadgeText}>
            P.{pageNumber} / {totalPages} · 클릭하여 이 페이지에 필기
          </Text>
        </View>
      </TouchableOpacity>
    );
  }
);

const localStyles = StyleSheet.create({
  fallbackContent: {
    flex: 1,
    padding: 36,
    backgroundColor: '#FFFFFF',
  },
  fallbackContentDark: {
    backgroundColor: '#0F172A',
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  docTag: {
    fontSize: 11,
    fontWeight: '700',
    color: '#94A3B8',
    letterSpacing: 1,
  },
  docTagDark: {
    color: '#64748B',
  },
  pageTag: {
    fontSize: 11,
    fontWeight: '700',
    color: '#3B82F6',
  },
  pageTagDark: {
    color: '#60A5FA',
  },
  pageTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: '#0F172A',
    marginBottom: 6,
  },
  pageTitleDark: {
    color: '#F8FAFC',
  },
  pageSubtitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#64748B',
    marginBottom: 14,
  },
  pageSubtitleDark: {
    color: '#94A3B8',
  },
  divider: {
    height: 1.5,
    backgroundColor: '#E2E8F0',
    marginBottom: 18,
  },
  dividerDark: {
    backgroundColor: '#1E293B',
  },
  bodyText: {
    fontSize: 15,
    lineHeight: 24,
    color: '#334155',
  },
  bodyTextDark: {
    color: '#CBD5E1',
  },
  watermarkOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  watermarkText: {
    fontSize: 56,
    fontWeight: '900',
    letterSpacing: 3,
    textAlign: 'center',
    transform: [{ rotate: '-35deg' }],
  },
  stampBadge: {
    position: 'absolute',
    borderWidth: 2.5,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.85)',
  },
  stampLabel: {
    fontSize: 13,
    fontWeight: '900',
    letterSpacing: 0.6,
  },
  redactionBox: {
    position: 'absolute',
    backgroundColor: '#09090B',
    borderWidth: 1,
    borderColor: '#18181B',
  },
  focusBadge: {
    position: 'absolute',
    bottom: 14,
    alignSelf: 'center',
    backgroundColor: 'rgba(30, 41, 59, 0.86)',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 16,
  },
  focusBadgeText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '800',
  },
});
