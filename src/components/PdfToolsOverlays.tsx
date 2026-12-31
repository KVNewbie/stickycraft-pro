import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Image,
  Platform,
  useWindowDimensions,
} from 'react-native';
import {
  Command,
  Search,
  X,
  Droplets,
  FileText,
  ChartBar,
  GitCompare,
  MessageSquare,
  Check,
  CheckCircle2,
  Circle,
  Send,
  Trash2,
  Upload,
  Sparkles,
  ArrowRight,
  RotateCcw,
  AlertCircle,
  Eye,
  EyeOff,
  Edit3,
  Lock,
} from 'lucide-react-native';
import {
  Note,
  PdfCommentThread,
  PdfDocumentMeta,
  PdfHeaderFooterConfig,
  PdfPageData,
  PdfPageMarginConfig,
  PdfWatermarkConfig,
  FreeHandStroke,
  FreeTextBox,
  PdfStampItem,
  PdfTextHighlightRect,
  NoteImage,
  PageOverlayItem,
  PaperTemplate,
  OcrGlossaryEntry,
} from '../types/note';
import {
  computeRevisionPageMapping,
  migrateAnnotationsToRevisedPdf,
  MigrateAnnotationsResult,
} from '../utils/pdfRevisionMigration';
import {
  DocumentWordStats,
  PdfPageDiffResult,
  PdfPasswordError,
  diffPdfDocuments,
  renderRealPdfFile,
} from '../utils/pdfEngine';
import { UI_MESSAGES } from '../constants/uiMessages';
import { useWebEscapeKey } from '../utils/useWebEscapeKey';
import { copyTextToClipboard } from '../utils/textClipboard';
import {
  CameraScanLook,
  OcrLanguage,
  OcrPageScope,
  SUPPORTED_OCR_LANGUAGES,
  getOcrPlatformSupportStatus,
  runPdfDocumentOcrJob,
  extractOcrTableFromSpans,
  reorderMultiColumnOcrSpans,
  applyOcrGlossaryCorrections,
  filterHeaderFooterLines,
} from '../utils/pdfOcrEngine';
import { extractPdfPagesFromNote } from './PdfAcrobatStudioPanel';
import { PdfPasswordModal } from './PdfPasswordModal';
export { PdfPasswordModal };

/* ============================================================================
 * 1. Ctrl+K 명령 팔레트 모달 (PdfCommandPaletteModal)
 * ============================================================================ */
export type PdfCommandCategory = '읽기' | '필기' | '페이지' | '내보내기';

export interface PdfCommandItem {
  id: string;
  label: string;
  description: string;
  category: PdfCommandCategory;
  shortcut?: string;
  keywords?: string;
  onExecute: () => void;
}

interface PdfCommandPaletteModalProps {
  visible: boolean;
  commands: PdfCommandItem[];
  onClose: () => void;
}

export const PdfCommandPaletteModal: React.FC<PdfCommandPaletteModalProps> = React.memo(
  ({ visible, commands, onClose }) => {
    const [query, setQuery] = useState('');
    const [activeCategory, setActiveCategory] = useState<'all' | PdfCommandCategory>('all');
    const [selectedIdx, setSelectedIdx] = useState(0);

    useEffect(() => {
      if (visible) {
        setQuery('');
        setActiveCategory('all');
        setSelectedIdx(0);
      }
    }, [visible]);

    const filtered = useMemo(() => {
      const q = query.trim().toLowerCase();
      return commands.filter((c) => {
        if (activeCategory !== 'all' && c.category !== activeCategory) return false;
        if (!q) return true;
        const hay = `${c.label} ${c.description} ${c.category} ${c.keywords || ''}`.toLowerCase();
        return hay.includes(q);
      });
    }, [commands, query, activeCategory]);

    useEffect(() => {
      setSelectedIdx(0);
    }, [query, activeCategory]);

    useWebEscapeKey(visible, onClose);

    useEffect(() => {
      if (!visible || Platform.OS !== 'web' || typeof window === 'undefined') return;
      const onKeyDown = (e: KeyboardEvent) => {
        if ((e as any).isComposing || (e as any).keyCode === 229) return;
        if (
          (e.ctrlKey || e.metaKey) &&
          (e.key?.toLowerCase() === 'k' || e.code === 'KeyK')
        ) {
          e.preventDefault();
          e.stopImmediatePropagation?.();
          e.stopPropagation();
          onClose();
          return;
        }
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setSelectedIdx((prev) => (filtered.length > 0 ? (prev + 1) % filtered.length : 0));
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setSelectedIdx((prev) =>
            filtered.length > 0 ? (prev - 1 + filtered.length) % filtered.length : 0
          );
        } else if (e.key === 'Enter') {
          if (filtered[selectedIdx]) {
            e.preventDefault();
            const cmd = filtered[selectedIdx];
            onClose();
            cmd.onExecute();
          }
        }
      };
      window.addEventListener('keydown', onKeyDown, true);
      return () => window.removeEventListener('keydown', onKeyDown, true);
    }, [visible, filtered, selectedIdx, onClose]);

    const categoryColors: Record<PdfCommandCategory, { bg: string; fg: string }> = {
      읽기: { bg: '#EFF6FF', fg: '#1D4ED8' },
      필기: { bg: '#FEF3C7', fg: '#B45309' },
      페이지: { bg: '#ECFDF5', fg: '#047857' },
      내보내기: { bg: '#FEE2E2', fg: '#B91C1C' },
    };

    const orderedCategories: PdfCommandCategory[] = ['읽기', '필기', '페이지', '내보내기'];

    return (
      <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose}>
          <View
            style={styles.paletteCard}
            accessibilityViewIsModal
            role="dialog"
            aria-modal={true}
            onStartShouldSetResponder={() => true}
            {...(Platform.OS === 'web'
              ? ({ onClick: (e: any) => e.stopPropagation() } as any)
              : {})}
          >
            <View style={styles.paletteSearchRow}>
              <Command size={17} color="#2563EB" />
              <TextInput
                style={styles.paletteInput}
                placeholder="명령어 검색... (예: 워터마크, 양면, PDF 저장, 비교, 먹칠, 스탬프, 댓글)"
                placeholderTextColor="#94A3B8"
                value={query}
                onChangeText={setQuery}
                autoFocus
              />
              <View style={styles.escBadge}>
                <Text style={styles.escBadgeText}>ESC</Text>
              </View>
            </View>

            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                paddingHorizontal: 14,
                paddingVertical: 8,
                backgroundColor: '#F8FAFC',
                borderBottomWidth: 1,
                borderBottomColor: '#E2E8F0',
                flexWrap: 'wrap',
              }}
            >
              {(['all', ...orderedCategories] as const).map((catKey) => {
                const isSel = activeCategory === catKey;
                return (
                  <TouchableOpacity
                    key={catKey}
                    style={[styles.presetChip, isSel && styles.presetChipActive]}
                    onPress={() => setActiveCategory(catKey)}
                  >
                    <Text style={[styles.presetChipText, isSel && styles.presetChipTextActive]}>
                      {catKey === 'all' ? '전체' : catKey}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <ScrollView style={styles.paletteList} keyboardShouldPersistTaps="handled">
              {filtered.length === 0 ? (
                <View style={styles.emptyBox}>
                  <Search size={24} color="#CBD5E1" />
                  <Text style={styles.emptyTitle}>일치하는 명령어가 없습니다</Text>
                  <Text style={styles.emptyDesc}>다른 키워드로 검색해 보세요.</Text>
                </View>
              ) : (
                filtered.map((cmd, idx) => {
                  const active = idx === selectedIdx;
                  const cat = categoryColors[cmd.category];
                  return (
                    <TouchableOpacity
                      key={cmd.id}
                      style={[styles.paletteItem, active && styles.paletteItemActive]}
                      onPress={() => {
                        onClose();
                        cmd.onExecute();
                      }}
                    >
                      <View style={[styles.catBadge, { backgroundColor: cat.bg }]}>
                        <Text style={[styles.catBadgeText, { color: cat.fg }]}>{cmd.category}</Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.paletteItemLabel, active && { color: '#1D4ED8' }]}>
                          {cmd.label}
                        </Text>
                        <Text style={styles.paletteItemDesc} numberOfLines={1}>
                          {cmd.description}
                        </Text>
                      </View>
                      {cmd.shortcut ? (
                        <View style={styles.shortcutPill}>
                          <Text style={styles.shortcutText}>{cmd.shortcut}</Text>
                        </View>
                      ) : (
                        <ArrowRight size={14} color={active ? '#2563EB' : '#CBD5E1'} />
                      )}
                    </TouchableOpacity>
                  );
                })
              )}
            </ScrollView>

            <View style={styles.paletteFooter}>
              <Text style={styles.paletteFooterHint}>↑↓ 이동 · Enter 실행 · Ctrl+K 열기/닫기</Text>
              <Text style={styles.paletteFooterCount}>{filtered.length}개 명령</Text>
            </View>
          </View>
        </TouchableOpacity>
      </Modal>
    );
  }
);

/* ============================================================================
 * 2. 워터마크 & 머리글·바닥글·페이지 번호 설정 모달 (PdfWatermarkHeaderModal)
 * ============================================================================ */
interface PdfWatermarkHeaderModalProps {
  visible: boolean;
  watermark: PdfWatermarkConfig;
  headerFooter: PdfHeaderFooterConfig;
  onChangeWatermark: (next: PdfWatermarkConfig) => void;
  onChangeHeaderFooter: (next: PdfHeaderFooterConfig) => void;
  onClose: () => void;
}

const WATERMARK_PRESETS = ['기밀 CONFIDENTIAL', '초안 DRAFT', '대외비', '사본 COPY', '검토용'];
const WATERMARK_COLORS = ['#DC2626', '#2563EB', '#475569', '#059669', '#7C3AED', '#D97706'];
const OPACITY_PRESETS = [
  { label: '은은하게 (8%)', value: 0.08 },
  { label: '표준 (14%)', value: 0.14 },
  { label: '선명하게 (24%)', value: 0.24 },
  { label: '강하게 (36%)', value: 0.36 },
];

export const PdfWatermarkHeaderModal: React.FC<PdfWatermarkHeaderModalProps> = React.memo(
  ({ visible, watermark, headerFooter, onChangeWatermark, onChangeHeaderFooter, onClose }) => {
    const [previewPageKind, setPreviewPageKind] = useState<'standard' | 'rotated' | 'exception'>('standard');
    useWebEscapeKey(visible, onClose);
    const hasOverlapRisk =
      (watermark.enabled && headerFooter.enabled) ||
      (headerFooter.enabled &&
        headerFooter.footerText.trim().length > 24 &&
        headerFooter.showPageNumbers);
    return (
      <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose}>
          <View
            style={styles.modalCard}
            accessibilityViewIsModal
            role="dialog"
            aria-modal={true}
            onStartShouldSetResponder={() => true}
            {...(Platform.OS === 'web'
              ? ({ onClick: (e: any) => e.stopPropagation() } as any)
              : {})}
          >
            <View style={styles.modalHeader}>
              <View style={styles.modalTitleRow}>
                <Droplets size={18} color="#2563EB" />
                <Text style={styles.modalTitle}>워터마크 · 머리글 · 바닥글 · 페이지 번호</Text>
              </View>
              <TouchableOpacity
                onPress={onClose}
                style={styles.iconCloseBtn}
                accessibilityRole="button"
                accessibilityLabel="워터마크 및 머리글 설정 닫기"
              >
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 540 }} contentContainerStyle={{ gap: 16 }}>
              {/* 대표/회전/예외 쪽 실시간 미리보기 */}
              <View style={styles.sectionBox}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                  <Text style={styles.sectionTitle}>👁️ 배치 미리보기 (대표 · 회전 · 예외 쪽)</Text>
                  <View style={{ flexDirection: 'row', gap: 4 }}>
                    {(
                      [
                        { id: 'standard', label: '표준 쪽' },
                        { id: 'rotated', label: '회전 90°' },
                        { id: 'exception', label: '여백 예외 쪽' },
                      ] as const
                    ).map((opt) => (
                      <TouchableOpacity
                        key={opt.id}
                        style={[styles.presetChip, previewPageKind === opt.id && styles.presetChipActive]}
                        onPress={() => setPreviewPageKind(opt.id)}
                      >
                        <Text
                          style={[
                            styles.presetChipText,
                            previewPageKind === opt.id && styles.presetChipTextActive,
                          ]}
                        >
                          {opt.label}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>

                <View
                  style={{
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: '#F1F5F9',
                    borderRadius: 10,
                    padding: 12,
                  }}
                >
                  <View
                    style={{
                      width: previewPageKind === 'rotated' ? 210 : 150,
                      height: previewPageKind === 'rotated' ? 140 : 196,
                      backgroundColor: '#FFFFFF',
                      borderWidth: 1,
                      borderStyle: previewPageKind === 'exception' ? 'dashed' : 'solid',
                      borderColor: previewPageKind === 'exception' ? '#6366F1' : '#CBD5E1',
                      borderRadius: 6,
                      padding: 10,
                      justifyContent: 'space-between',
                      overflow: 'hidden',
                    }}
                  >
                    <Text style={{ fontSize: 9, color: '#475569' }} numberOfLines={1}>
                      {headerFooter.enabled && headerFooter.headerText
                        ? headerFooter.headerText
                        : '(머리글 없음)'}
                    </Text>
                    <View style={{ alignItems: 'center', justifyContent: 'center', gap: 4 }}>
                      {watermark.enabled && (
                        <Text
                          style={{
                            fontSize: 13,
                            fontWeight: '900',
                            color: watermark.color,
                            opacity: Math.max(0.25, watermark.opacity),
                            transform: [{ rotate: previewPageKind === 'rotated' ? '-25deg' : '-35deg' }],
                          }}
                          numberOfLines={1}
                        >
                          {watermark.text || 'WATERMARK'}
                        </Text>
                      )}
                      <Text style={{ fontSize: 8.5, color: '#94A3B8' }}>
                        {previewPageKind === 'exception'
                          ? '여백 확장 영역 포함 본문'
                          : previewPageKind === 'rotated'
                          ? '가로(90°) 회전 본문'
                          : '표준 본문 영역'}
                      </Text>
                    </View>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 4 }}>
                      <Text style={{ fontSize: 8.5, color: '#475569', flex: 1 }} numberOfLines={1}>
                        {headerFooter.enabled ? headerFooter.footerText : ''}
                      </Text>
                      <Text style={{ fontSize: 8.5, fontWeight: '700', color: '#1E293B' }}>
                        {headerFooter.enabled && headerFooter.showPageNumbers ? '1 / N' : ''}
                      </Text>
                    </View>
                  </View>
                </View>

                {hasOverlapRisk && (
                  <View
                    style={{
                      backgroundColor: '#FFFBEB',
                      borderWidth: 1,
                      borderColor: '#FDE68A',
                      borderRadius: 8,
                      padding: 8,
                    }}
                  >
                    <Text style={{ fontSize: 11, color: '#92400E', lineHeight: 15 }}>
                      ⚠️ 겹침 주의: 대각선 워터마크와 긴 머리글/바닥글·페이지 번호가 동시에 활성화되면 본문이나 여백 영역과 겹칠 수 있습니다.
                    </Text>
                  </View>
                )}
              </View>

              {/* 섹션 A: 대각선 워터마크 */}
              <View style={styles.sectionBox}>
                <View style={styles.sectionHeaderRow}>
                  <Text style={styles.sectionTitle}>💧 대각선 워터마크 (Watermark)</Text>
                  <TouchableOpacity
                    style={[styles.togglePill, watermark.enabled && styles.togglePillOn]}
                    onPress={() =>
                      onChangeWatermark({
                        ...watermark,
                        enabled: !watermark.enabled,
                        text: watermark.text || '기밀 CONFIDENTIAL',
                      })
                    }
                  >
                    <Text
                      style={[styles.togglePillText, watermark.enabled && styles.togglePillTextOn]}
                    >
                      {watermark.enabled ? '적용 중 ON' : '꺼짐 OFF'}
                    </Text>
                  </TouchableOpacity>
                </View>

                <Text style={styles.fieldLabel}>워터마크 문구</Text>
                <TextInput
                  style={styles.textInput}
                  value={watermark.text}
                  onChangeText={(text) =>
                    onChangeWatermark({
                      ...watermark,
                      text,
                      enabled: text.trim().length > 0 ? true : watermark.enabled,
                    })
                  }
                  placeholder="예: 기밀 CONFIDENTIAL, 대외비, 초안..."
                  placeholderTextColor="#94A3B8"
                />

                <View style={styles.chipRow}>
                  {WATERMARK_PRESETS.map((preset) => (
                    <TouchableOpacity
                      key={preset}
                      style={[
                        styles.presetChip,
                        watermark.text === preset && styles.presetChipActive,
                      ]}
                      onPress={() =>
                        onChangeWatermark({ ...watermark, text: preset, enabled: true })
                      }
                    >
                      <Text
                        style={[
                          styles.presetChipText,
                          watermark.text === preset && styles.presetChipTextActive,
                        ]}
                      >
                        {preset}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <Text style={styles.fieldLabel}>투명도</Text>
                <View style={styles.chipRow}>
                  {OPACITY_PRESETS.map((op) => {
                    const active = Math.abs((watermark.opacity || 0.14) - op.value) < 0.03;
                    return (
                      <TouchableOpacity
                        key={op.label}
                        style={[styles.presetChip, active && styles.presetChipActive]}
                        onPress={() => onChangeWatermark({ ...watermark, opacity: op.value })}
                      >
                        <Text
                          style={[styles.presetChipText, active && styles.presetChipTextActive]}
                        >
                          {op.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text style={styles.fieldLabel}>색상</Text>
                <View style={styles.colorRow}>
                  {WATERMARK_COLORS.map((c) => {
                    const sel = (watermark.color || '#DC2626') === c;
                    return (
                      <TouchableOpacity
                        key={c}
                        style={[
                          styles.colorSwatch,
                          { backgroundColor: c },
                          sel && styles.colorSwatchActive,
                        ]}
                        onPress={() => onChangeWatermark({ ...watermark, color: c })}
                      >
                        {sel && <Check size={13} color="#FFFFFF" strokeWidth={3} />}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              {/* 섹션 B: 머리글 / 바닥글 / 페이지 번호 */}
              <View style={styles.sectionBox}>
                <View style={styles.sectionHeaderRow}>
                  <Text style={styles.sectionTitle}>📑 머리글 · 바닥글 · 페이지 번호</Text>
                  <TouchableOpacity
                    style={[styles.togglePill, headerFooter.enabled && styles.togglePillOn]}
                    onPress={() =>
                      onChangeHeaderFooter({ ...headerFooter, enabled: !headerFooter.enabled })
                    }
                  >
                    <Text
                      style={[
                        styles.togglePillText,
                        headerFooter.enabled && styles.togglePillTextOn,
                      ]}
                    >
                      {headerFooter.enabled ? '적용 중 ON' : '꺼짐 OFF'}
                    </Text>
                  </TouchableOpacity>
                </View>

                <Text style={styles.fieldLabel}>머리글 (Header — 좌측 상단 표시)</Text>
                <TextInput
                  style={styles.textInput}
                  value={headerFooter.headerText}
                  onChangeText={(headerText) =>
                    onChangeHeaderFooter({ ...headerFooter, headerText, enabled: true })
                  }
                  placeholder="예: 2026 프로젝트 보고서 · 내부 검토용"
                  placeholderTextColor="#94A3B8"
                />

                <Text style={styles.fieldLabel}>바닥글 (Footer — 좌측 하단 표시)</Text>
                <TextInput
                  style={styles.textInput}
                  value={headerFooter.footerText}
                  onChangeText={(footerText) =>
                    onChangeHeaderFooter({ ...headerFooter, footerText, enabled: true })
                  }
                  placeholder="예: © StickyCraft Pro · 무단 배포 금지"
                  placeholderTextColor="#94A3B8"
                />

                <TouchableOpacity
                  style={styles.checkToggleRow}
                  onPress={() =>
                    onChangeHeaderFooter({
                      ...headerFooter,
                      enabled: true,
                      showPageNumbers: !headerFooter.showPageNumbers,
                    })
                  }
                >
                  {headerFooter.showPageNumbers ? (
                    <CheckCircle2 size={18} color="#2563EB" />
                  ) : (
                    <Circle size={18} color="#94A3B8" />
                  )}
                  <Text style={styles.checkToggleText}>
                    우측 하단에 자동 페이지 번호 (1 / N) 표시
                  </Text>
                </TouchableOpacity>
              </View>
            </ScrollView>

            <View style={styles.modalFooterRow}>
              <TouchableOpacity
                style={styles.secondaryBtn}
                onPress={() => {
                  onChangeWatermark({ enabled: false, text: '', opacity: 0.14, color: '#DC2626' });
                  onChangeHeaderFooter({
                    enabled: false,
                    headerText: '',
                    footerText: '',
                    showPageNumbers: false,
                  });
                }}
              >
                <RotateCcw size={14} color="#475569" />
                <Text style={styles.secondaryBtnText}>모두 초기화</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.primaryBtn} onPress={onClose}>
                <Check size={15} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>적용 완료 (화면 & PDF 저장 반영)</Text>
              </TouchableOpacity>
            </View>
          </View>
        </TouchableOpacity>
      </Modal>
    );
  }
);

/* ============================================================================
 * 3. 문서 속성 & 단어/주석 통계 모달 (PdfPropertiesStatsModal)
 * ============================================================================ */
interface PdfPropertiesStatsModalProps {
  visible: boolean;
  title: string;
  currentPage: number;
  meta: PdfDocumentMeta;
  stats: DocumentWordStats;
  pages?: PdfPageData[];
  onJumpToPage?: (pageNum: number) => void;
  onChangeTitle: (nextTitle: string) => void;
  onChangeMeta: (nextMeta: PdfDocumentMeta) => void;
  onClose: () => void;
}

export const PdfPropertiesStatsModal: React.FC<PdfPropertiesStatsModalProps> = React.memo(
  ({
    visible,
    title,
    currentPage,
    meta,
    stats,
    pages = [],
    onJumpToPage,
    onChangeTitle,
    onChangeMeta,
    onClose,
  }) => {
    useWebEscapeKey(visible, onClose);
    const emptyTextPageNums = useMemo(
      () =>
        pages
          .map((p, idx) => ({ p, num: idx + 1 }))
          .filter(({ p }) => !p.content?.trim() && (!p.textItems || p.textItems.length === 0))
          .map(({ num }) => num),
      [pages]
    );
    const statCards = [
      { label: '전체 페이지', value: `${stats.totalPages}쪽${stats.pagesWithoutText ? ` (빈 텍스트 ${stats.pagesWithoutText}쪽)` : ''}`, color: '#2563EB', bg: '#EFF6FF' },
      { label: '문서 총 단어 수 (먹칠 제외)', value: `${stats.totalWords.toLocaleString()}단어`, color: '#059669', bg: '#ECFDF5' },
      { label: '글자 수 (공백 제외 / 포함)', value: `${stats.totalChars.toLocaleString()} / ${(stats.totalCharsWithSpaces ?? stats.totalChars).toLocaleString()}자`, color: '#0D9488', bg: '#F0FDFA' },
      { label: `P.${currentPage} 단어/글자`, value: `${stats.currentPageWords} / ${stats.currentPageChars}`, color: '#7C3AED', bg: '#F3E8FF' },
      { label: '필기 / 도형', value: `${stats.strokeCount}획`, color: '#EA580C', bg: '#FFF7ED' },
      { label: '스탬프 / 먹칠', value: `${stats.stampCount} / ${stats.redactionCount}`, color: '#DC2626', bg: '#FEF2F2' },
      { label: '텍스트 상자', value: `${stats.textBoxCount}개`, color: '#0284C7', bg: '#F0F9FF' },
      {
        label: '검토 댓글',
        value: `미해결 ${stats.openCommentCount} / 총 ${stats.commentCount}`,
        color: '#B45309',
        bg: '#FEF3C7',
      },
    ];

    return (
      <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose}>
          <View
            style={styles.modalCard}
            accessibilityViewIsModal
            role="dialog"
            aria-modal={true}
            onStartShouldSetResponder={() => true}
            {...(Platform.OS === 'web'
              ? ({ onClick: (e: any) => e.stopPropagation() } as any)
              : {})}
          >
            <View style={styles.modalHeader}>
              <View style={styles.modalTitleRow}>
                <ChartBar size={18} color="#2563EB" />
                <Text style={styles.modalTitle}>문서 속성 · 단어 수 및 주석 통계</Text>
              </View>
              <TouchableOpacity
                onPress={onClose}
                style={styles.iconCloseBtn}
                accessibilityRole="button"
                accessibilityLabel="문서 속성 및 통계 닫기"
              >
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 540 }} contentContainerStyle={{ gap: 16 }}>
              <View
                style={{
                  backgroundColor: '#F8FAFC',
                  borderWidth: 1,
                  borderColor: '#E2E8F0',
                  borderRadius: 10,
                  padding: 10,
                  gap: 6,
                }}
              >
                <Text style={{ fontSize: 11.5, color: '#334155', lineHeight: 16 }}>
                  ℹ️ 집계 범위: 현재 열린 문서 {stats.totalPages}쪽 기준 · 영구 먹칠(Redaction) 영역 안의 텍스트는 단어/글자 통계에서 제외됩니다.
                </Text>
                {onJumpToPage && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: '#475569' }}>빠른 페이지 이동:</Text>
                    <TouchableOpacity
                      style={styles.presetChip}
                      onPress={() => {
                        onJumpToPage(currentPage);
                        onClose();
                      }}
                    >
                      <Text style={styles.presetChipText}>현재 P.{currentPage}</Text>
                    </TouchableOpacity>
                    {emptyTextPageNums.slice(0, 6).map((pNum) => (
                      <TouchableOpacity
                        key={`empty-${pNum}`}
                        style={[styles.presetChip, { backgroundColor: '#FFFBEB', borderColor: '#FDE68A' }]}
                        onPress={() => {
                          onJumpToPage(pNum);
                          onClose();
                        }}
                      >
                        <Text style={[styles.presetChipText, { color: '#92400E' }]}>
                          텍스트 없음 P.{pNum} 이동 →
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
              </View>

              {/* 통계 그리드 */}
              <View style={styles.statsGrid}>
                {statCards.map((s) => (
                  <View key={s.label} style={[styles.statCard, { backgroundColor: s.bg }]}>
                    <Text style={styles.statCardLabel}>{s.label}</Text>
                    <Text style={[styles.statCardValue, { color: s.color }]}>{s.value}</Text>
                  </View>
                ))}
              </View>

              {/* 메타데이터 편집 */}
              <View style={styles.sectionBox}>
                <Text style={styles.sectionTitle}>📋 PDF 메타데이터 (실제 .pdf 내보내기 시 포함)</Text>

                <Text style={styles.fieldLabel}>문서 제목 (Title)</Text>
                <TextInput
                  style={styles.textInput}
                  value={title}
                  onChangeText={onChangeTitle}
                  placeholder="문서 제목"
                  placeholderTextColor="#94A3B8"
                />

                <Text style={styles.fieldLabel}>작성자 (Author)</Text>
                <TextInput
                  style={styles.textInput}
                  value={meta.author || ''}
                  onChangeText={(author) => onChangeMeta({ ...meta, author })}
                  placeholder="예: 홍길동 / 기획팀"
                  placeholderTextColor="#94A3B8"
                />

                <Text style={styles.fieldLabel}>주제 (Subject)</Text>
                <TextInput
                  style={styles.textInput}
                  value={meta.subject || ''}
                  onChangeText={(subject) => onChangeMeta({ ...meta, subject })}
                  placeholder="예: 2026년 4분기 분기 보고서"
                  placeholderTextColor="#94A3B8"
                />

                <Text style={styles.fieldLabel}>키워드 (Keywords — 쉼표로 구분)</Text>
                <TextInput
                  style={styles.textInput}
                  value={meta.keywords || ''}
                  onChangeText={(keywords) => onChangeMeta({ ...meta, keywords })}
                  placeholder="예: 기획, 회의록, 검토, 최종안"
                  placeholderTextColor="#94A3B8"
                />
              </View>
            </ScrollView>

            <View style={styles.modalFooterRow}>
              <View />
              <TouchableOpacity style={styles.primaryBtn} onPress={onClose}>
                <Check size={15} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>확인</Text>
              </TouchableOpacity>
            </View>
          </View>
        </TouchableOpacity>
      </Modal>
    );
  }
);

/* ============================================================================
 * 4. 두 PDF 문서 나란히 비교 모달 (PdfCompareModal)
 * ============================================================================ */
interface PdfCompareModalProps {
  visible: boolean;
  currentTitle: string;
  currentPages: PdfPageData[];
  allNotes: Note[];
  currentNoteId?: string;
  onJumpToPage?: (pageNum: number) => void;
  onApplyRevisionMigration?: (migrated: MigrateAnnotationsResult) => void;
  onClose: () => void;
}

export const PdfCompareModal: React.FC<PdfCompareModalProps> = React.memo(
  ({
    visible,
    currentTitle,
    currentPages,
    allNotes,
    currentNoteId,
    onJumpToPage,
    onApplyRevisionMigration,
    onClose,
  }) => {
    const [targetTitle, setTargetTitle] = useState<string>('');
    const [targetPages, setTargetPages] = useState<PdfPageData[] | null>(null);
    const [selectedTargetNote, setSelectedTargetNote] = useState<Note | null>(null);
    const [onlyDiffs, setOnlyDiffs] = useState<boolean>(false);
    const [isUploading, setIsUploading] = useState<boolean>(false);
    const [compareError, setCompareError] = useState<string | null>(null);
    const [pendingPasswordFile, setPendingPasswordFile] = useState<{
      file: File;
      incorrect: boolean;
      errorMessage?: string;
    } | null>(null);
    const [syncScrollPage, setSyncScrollPage] = useState<number>(1);
    const [showSyncDualView, setShowSyncDualView] = useState<boolean>(false);
    const [manualOverrides, setManualOverrides] = useState<Record<number, number | null>>({});
    const [migrationBanner, setMigrationBanner] = useState<string | null>(null);

    useWebEscapeKey(visible, onClose);

    const candidateNotes = useMemo(
      () => allNotes.filter((n) => !n.isDeleted && n.id !== currentNoteId),
      [allNotes, currentNoteId]
    );

    const currentLiveNote = useMemo(
      () => allNotes.find((n) => n.id === currentNoteId) || null,
      [allNotes, currentNoteId]
    );

    // 현재 열려있는 문서를 "새 개정판", 선택한 이전 노트를 "기존 필기 원본"으로 간주하거나,
    // 또는 선택한 노트에 필기가 있으면 그 노트의 필기를 현재 PDF로 옮기는 자동 방향 결정
    const migrationSourceNote = useMemo(() => {
      if (
        selectedTargetNote &&
        ((selectedTargetNote.strokes?.length || 0) +
          (selectedTargetNote.textBoxes?.length || 0) +
          (selectedTargetNote.pdfComments?.length || 0) >
          0)
      ) {
        return selectedTargetNote;
      }
      return currentLiveNote;
    }, [selectedTargetNote, currentLiveNote]);

    const revisionMappingPlan = useMemo(() => {
      if (!targetPages) return null;
      const oldPages =
        migrationSourceNote && selectedTargetNote && migrationSourceNote.id === selectedTargetNote.id
          ? targetPages
          : currentPages;
      const newPages =
        migrationSourceNote && selectedTargetNote && migrationSourceNote.id === selectedTargetNote.id
          ? currentPages
          : targetPages;
      return computeRevisionPageMapping(oldPages, newPages);
    }, [targetPages, currentPages, migrationSourceNote, selectedTargetNote]);

    const diffResults: PdfPageDiffResult[] = useMemo(() => {
      if (!targetPages) return [];
      return diffPdfDocuments(currentPages, targetPages);
    }, [currentPages, targetPages]);

    const visibleDiffs = useMemo(
      () => (onlyDiffs ? diffResults.filter((d) => d.status !== 'same') : diffResults),
      [diffResults, onlyDiffs]
    );

    const summary = useMemo(() => {
      let same = 0;
      let modified = 0;
      let extra = 0;
      for (const d of diffResults) {
        if (d.status === 'same') same++;
        else if (d.status === 'modified') modified++;
        else extra++;
      }
      return { same, modified, extra };
    }, [diffResults]);

    const loadCompareFileWithOptions = async (file: File, password?: string) => {
      setIsUploading(true);
      setCompareError(null);
      try {
        const rendered = await renderRealPdfFile(file, {
          password,
          throwOnPassword: true,
        });
        setPendingPasswordFile(null);
        setSelectedTargetNote(null);
        setManualOverrides({});
        setMigrationBanner(null);
        setTargetTitle(file.name);
        setTargetPages(rendered.pages);
      } catch (err) {
        if (err instanceof PdfPasswordError) {
          setPendingPasswordFile({
            file,
            incorrect: err.incorrectPassword,
            errorMessage: err.message,
          });
        } else {
          setCompareError(
            err instanceof Error && err.message ? err.message : UI_MESSAGES.PDF_OPEN_INVALID
          );
        }
      } finally {
        setIsUploading(false);
      }
    };

    const handleUploadComparePdf = () => {
      if (Platform.OS !== 'web' || typeof document === 'undefined') return;
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'application/pdf,.pdf';
      input.onchange = async (e: any) => {
        const file: File | undefined = e.target?.files?.[0];
        if (!file) return;
        await loadCompareFileWithOptions(file);
      };
      input.click();
    };

    const statusBadge = (status: PdfPageDiffResult['status']) => {
      switch (status) {
        case 'same':
          return { label: '동일', bg: '#ECFDF5', fg: '#047857' };
        case 'modified':
          return { label: '변경됨', bg: '#FEF3C7', fg: '#B45309' };
        case 'only-a':
          return { label: '현재 문서에만 있음', bg: '#FEE2E2', fg: '#B91C1C' };
        case 'only-b':
          return { label: '비교 문서에만 있음', bg: '#DBEAFE', fg: '#1D4ED8' };
      }
    };

    return (
      <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose}>
          <View
            style={[styles.modalCard, { maxWidth: 880 }]}
            accessibilityViewIsModal
            role="dialog"
            aria-modal={true}
            onStartShouldSetResponder={() => true}
            {...(Platform.OS === 'web'
              ? ({ onClick: (e: any) => e.stopPropagation() } as any)
              : {})}
          >
            <View style={styles.modalHeader}>
              <View style={styles.modalTitleRow}>
                <GitCompare size={18} color="#7C3AED" />
                <Text style={styles.modalTitle}>두 PDF 문서 비교 (Compare Diff)</Text>
              </View>
              <TouchableOpacity
                onPress={onClose}
                style={styles.iconCloseBtn}
                accessibilityRole="button"
                accessibilityLabel="문서 비교 닫기"
              >
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>

            {/* 비교 대상 선택 바 */}
            <View style={styles.comparePickerBar}>
              <View style={styles.compareDocPill}>
                <Text style={styles.compareDocTag}>기준 (A)</Text>
                <Text style={styles.compareDocName} numberOfLines={1}>
                  {currentTitle} ({currentPages.length}쪽)
                </Text>
              </View>

              <Text style={styles.compareVsText}>VS</Text>

              <View style={[styles.compareDocPill, { borderColor: '#C4B5FD', backgroundColor: '#FAF5FF' }]}>
                <Text style={[styles.compareDocTag, { backgroundColor: '#7C3AED' }]}>비교 (B)</Text>
                <Text style={styles.compareDocName} numberOfLines={1}>
                  {targetPages ? `${targetTitle} (${targetPages.length}쪽)` : '아래에서 문서를 선택하세요'}
                </Text>
              </View>

              <TouchableOpacity
                style={styles.compareUploadBtn}
                onPress={handleUploadComparePdf}
                disabled={isUploading}
              >
                <Upload size={13} color="#FFFFFF" />
                <Text style={styles.compareUploadBtnText}>
                  {isUploading ? 'PDF 분석 중...' : '로컬 .pdf 열기'}
                </Text>
              </TouchableOpacity>
            </View>

            {compareError ? (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 7,
                  backgroundColor: '#FEF2F2',
                  borderWidth: 1,
                  borderColor: '#FECACA',
                  borderRadius: 10,
                  paddingHorizontal: 10,
                  paddingVertical: 8,
                }}
                accessibilityRole="alert"
              >
                <AlertCircle size={15} color="#DC2626" />
                <Text style={{ flex: 1, fontSize: 12, fontWeight: '600', color: '#991B1B' }}>
                  {compareError}
                </Text>
                <TouchableOpacity onPress={() => setCompareError(null)} accessibilityLabel="비교 오류 닫기">
                  <X size={14} color="#991B1B" />
                </TouchableOpacity>
              </View>
            ) : null}

            {/* 앱 보관함에서 비교 대상 빠른 선택 */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ maxHeight: 42 }}>
              <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#64748B' }}>보관함 비교:</Text>
                {candidateNotes.map((n) => {
                  const isPicked = targetTitle === (n.title || n.pdfName);
                  return (
                    <TouchableOpacity
                      key={n.id}
                      accessibilityRole="button"
                      accessibilityLabel={`비교 대상 선택: ${n.title || n.pdfName || '제목 없음'}`}
                      style={[styles.presetChip, isPicked && styles.presetChipActive]}
                      onPress={() => {
                        setSelectedTargetNote(n);
                        setManualOverrides({});
                        setMigrationBanner(null);
                        setSyncScrollPage(1);
                        setTargetTitle(n.title || n.pdfName || '문서');
                        setTargetPages(extractPdfPagesFromNote(n));
                      }}
                    >
                      <FileText size={11} color={isPicked ? '#2563EB' : '#64748B'} />
                      <Text
                        style={[styles.presetChipText, isPicked && styles.presetChipTextActive]}
                        numberOfLines={1}
                      >
                        {n.title || n.pdfName || '제목 없음'}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </ScrollView>

            {/* 비교 결과 요약 및 리스트 */}
            {targetPages ? (
              <>
                <View style={styles.compareSummaryRow}>
                  <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                    <View style={[styles.summaryBadge, { backgroundColor: '#ECFDF5' }]}>
                      <Text style={[styles.summaryBadgeText, { color: '#047857' }]}>
                        동일 {summary.same}쪽
                      </Text>
                    </View>
                    <View style={[styles.summaryBadge, { backgroundColor: '#FEF3C7' }]}>
                      <Text style={[styles.summaryBadgeText, { color: '#B45309' }]}>
                        내용 변경 {summary.modified}쪽
                      </Text>
                    </View>
                    <View style={[styles.summaryBadge, { backgroundColor: '#FEE2E2' }]}>
                      <Text style={[styles.summaryBadgeText, { color: '#B91C1C' }]}>
                        페이지 수 차이 {summary.extra}쪽
                      </Text>
                    </View>
                  </View>

                  <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                    <TouchableOpacity
                      style={[styles.presetChip, showSyncDualView && styles.presetChipActive]}
                      onPress={() => setShowSyncDualView((p) => !p)}
                      accessibilityRole="button"
                      accessibilityLabel="두 문서 동시 스크롤 보기 전환"
                    >
                      <Text style={[styles.presetChipText, showSyncDualView && styles.presetChipTextActive]}>
                        {showSyncDualView ? '✓ 동시 비교 뷰 ON' : '동시 스크롤 보기'}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.presetChip, onlyDiffs && styles.presetChipActive]}
                      onPress={() => setOnlyDiffs((p) => !p)}
                    >
                      <Text style={[styles.presetChipText, onlyDiffs && styles.presetChipTextActive]}>
                        {onlyDiffs ? '✓ 차이 있는 페이지만 보기' : '차이 있는 페이지만 보기'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {migrationBanner && (
                  <View style={{ backgroundColor: '#ECFDF5', borderRadius: 8, padding: 8, borderWidth: 1, borderColor: '#86EFAC' }}>
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#065F46' }}>{migrationBanner}</Text>
                  </View>
                )}

                {/* 121 · 개정판 내용 기반 페이지 매핑 & 필기·주석 옮기기 */}
                {revisionMappingPlan && (
                  <View style={{ backgroundColor: '#F5F3FF', borderRadius: 10, padding: 10, borderWidth: 1, borderColor: '#DDD6FE', gap: 7 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                      <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#4C1D95' }}>
                        🪄 개정판 페이지 매핑 & 필기 옮기기 (확인 필요 {revisionMappingPlan.needsReviewPages.length}쪽 · 새 추가 {revisionMappingPlan.addedTargetPages.length}쪽)
                      </Text>
                      {onApplyRevisionMigration && migrationSourceNote && (
                        <TouchableOpacity
                          accessibilityRole="button"
                          accessibilityLabel="개정판에 필기 옮기기 실행"
                          onPress={() => {
                            const oldPages =
                              selectedTargetNote && migrationSourceNote.id === selectedTargetNote.id
                                ? targetPages!
                                : currentPages;
                            const newPages =
                              selectedTargetNote && migrationSourceNote.id === selectedTargetNote.id
                                ? currentPages
                                : targetPages!;
                            const res = migrateAnnotationsToRevisedPdf({
                              sourceNote: migrationSourceNote,
                              oldPages,
                              newPages,
                              manualOverrides,
                            });
                            onApplyRevisionMigration(res);
                            setMigrationBanner(
                              `✓ 총 ${res.record.migratedCount}개 필기·텍스트·댓글을 내용 기반 매핑으로 개정판에 옮겼습니다 (확인 필요: ${res.record.needsReviewPages.length}쪽)`
                            );
                          }}
                          style={{ backgroundColor: '#6D28D9', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 7 }}
                        >
                          <Text style={{ fontSize: 11, fontWeight: '800', color: '#FFFFFF' }}>
                            필기·주석 옮기기 실행
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ maxHeight: 58 }}>
                      <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                        {revisionMappingPlan.mappings.map((m) => {
                          const hasManual = Object.prototype.hasOwnProperty.call(manualOverrides, m.sourcePageNumber);
                          const effTarget = hasManual ? manualOverrides[m.sourcePageNumber] : m.targetPageNumber;
                          const isLowConf = m.confidence === 'needs_confirm' || m.confidence === 'unmatched';
                          const maxTargetPage =
                            selectedTargetNote && migrationSourceNote?.id === selectedTargetNote.id
                              ? currentPages.length
                              : targetPages!.length;
                          return (
                            <View
                              key={`map_${m.sourcePageNumber}`}
                              style={{
                                backgroundColor: isLowConf && !hasManual ? '#FFFBEB' : '#FFFFFF',
                                borderWidth: 1,
                                borderColor: isLowConf && !hasManual ? '#F59E0B' : '#C4B5FD',
                                borderRadius: 7,
                                paddingHorizontal: 8,
                                paddingVertical: 4,
                                gap: 2,
                              }}
                            >
                              <Text style={{ fontSize: 10.5, fontWeight: '700', color: isLowConf && !hasManual ? '#92400E' : '#312E81' }}>
                                P.{m.sourcePageNumber} → {effTarget ? `P.${effTarget}` : '미연결'} ({Math.round(m.similarity * 100)}%{hasManual ? '·수동' : isLowConf ? '·확인' : ''})
                              </Text>
                              <View style={{ flexDirection: 'row', gap: 4 }}>
                                <TouchableOpacity
                                  onPress={() => {
                                    const nextP = effTarget ? Math.max(1, effTarget - 1) : 1;
                                    setManualOverrides((prev) => ({ ...prev, [m.sourcePageNumber]: nextP }));
                                  }}
                                  style={{ paddingHorizontal: 5, paddingVertical: 1, backgroundColor: '#EDE9FE', borderRadius: 4 }}
                                >
                                  <Text style={{ fontSize: 10, fontWeight: '700', color: '#5B21B6' }}>◀</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                  onPress={() => {
                                    const nextP = effTarget ? Math.min(maxTargetPage, effTarget + 1) : 1;
                                    setManualOverrides((prev) => ({ ...prev, [m.sourcePageNumber]: nextP }));
                                  }}
                                  style={{ paddingHorizontal: 5, paddingVertical: 1, backgroundColor: '#EDE9FE', borderRadius: 4 }}
                                >
                                  <Text style={{ fontSize: 10, fontWeight: '700', color: '#5B21B6' }}>▶</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                  onPress={() =>
                                    setManualOverrides((prev) => ({ ...prev, [m.sourcePageNumber]: null }))
                                  }
                                  style={{ paddingHorizontal: 5, paddingVertical: 1, backgroundColor: '#FEE2E2', borderRadius: 4 }}
                                >
                                  <Text style={{ fontSize: 10, fontWeight: '700', color: '#B91C1C' }}>제외</Text>
                                </TouchableOpacity>
                              </View>
                            </View>
                          );
                        })}
                      </View>
                    </ScrollView>
                  </View>
                )}

                {/* 123 · 두 문서 동시 스크롤 나란히 보기 */}
                {showSyncDualView && (
                  <View style={{ backgroundColor: '#F8FAFC', borderRadius: 10, padding: 10, borderWidth: 1, borderColor: '#CBD5E1', gap: 8 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#0F172A' }}>
                        동시 페이지 비교: P.{syncScrollPage} / {Math.max(currentPages.length, targetPages.length)}
                      </Text>
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        <TouchableOpacity
                          onPress={() => setSyncScrollPage((p) => Math.max(1, p - 1))}
                          style={styles.presetChip}
                        >
                          <Text style={styles.presetChipText}>◀ 이전 쪽</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() =>
                            setSyncScrollPage((p) =>
                              Math.min(Math.max(currentPages.length, targetPages.length), p + 1)
                            )
                          }
                          style={styles.presetChip}
                        >
                          <Text style={styles.presetChipText}>다음 쪽 ▶</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <View style={{ flex: 1, backgroundColor: '#FFFFFF', borderRadius: 8, padding: 8, borderWidth: 1, borderColor: '#E2E8F0' }}>
                        <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#1D4ED8', marginBottom: 4 }}>
                          기준 (A) P.{syncScrollPage}
                        </Text>
                        <Text style={{ fontSize: 11, color: '#334155' }} numberOfLines={5}>
                          {currentPages[syncScrollPage - 1]?.content || currentPages[syncScrollPage - 1]?.title || '(페이지 없음)'}
                        </Text>
                      </View>
                      <View style={{ flex: 1, backgroundColor: '#FFFFFF', borderRadius: 8, padding: 8, borderWidth: 1, borderColor: '#DDD6FE' }}>
                        <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#6D28D9', marginBottom: 4 }}>
                          비교 (B) P.{syncScrollPage}
                        </Text>
                        <Text style={{ fontSize: 11, color: '#334155' }} numberOfLines={5}>
                          {targetPages[syncScrollPage - 1]?.content || targetPages[syncScrollPage - 1]?.title || '(페이지 없음)'}
                        </Text>
                      </View>
                    </View>
                  </View>
                )}

                <ScrollView style={{ maxHeight: 410 }} contentContainerStyle={{ gap: 12 }}>
                  <Text style={{ fontSize: 11, color: '#64748B' }}>
                    ℹ️ 비교 기준: 추출 텍스트 라인 기준 ({currentPages.length}쪽 vs {targetPages.length}쪽 · 스캔 이미지는 OCR 후 비교 권장)
                  </Text>
                  {visibleDiffs.length === 0 ? (
                    <View style={styles.emptyBox}>
                      <Sparkles size={24} color="#10B981" />
                      <Text style={styles.emptyTitle}>두 문서의 모든 페이지 내용이 동일합니다!</Text>
                    </View>
                  ) : (
                    visibleDiffs.map((d) => {
                      const badge = statusBadge(d.status);
                      return (
                        <View key={d.pageNumber} style={styles.diffPageCard}>
                          <View style={styles.diffPageHeader}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                              <Text style={styles.diffPageNum}>Page {d.pageNumber}</Text>
                              <View style={[styles.catBadge, { backgroundColor: badge.bg }]}>
                                <Text style={[styles.catBadgeText, { color: badge.fg }]}>
                                  {badge.label}
                                </Text>
                              </View>
                              {onJumpToPage && d.pageNumber <= currentPages.length && (
                                <TouchableOpacity
                                  style={[styles.presetChip, { paddingVertical: 3, paddingHorizontal: 8 }]}
                                  onPress={() => {
                                    onJumpToPage(d.pageNumber);
                                    onClose();
                                  }}
                                  accessibilityRole="button"
                                  accessibilityLabel={`P.${d.pageNumber} 페이지로 이동`}
                                >
                                  <Text style={[styles.presetChipText, { color: '#2563EB' }]}>
                                    P.{d.pageNumber} 이동 →
                                  </Text>
                                </TouchableOpacity>
                              )}
                            </View>
                            <Text style={styles.diffCountsText}>
                              +{d.addedCount}줄 추가 · -{d.removedCount}줄 삭제
                              {d.replacedCount ? ` · ⇄${d.replacedCount}구간 교체` : ''}
                              {typeof d.oldWords === 'number' && typeof d.newWords === 'number'
                                ? ` (${d.oldWords}→${d.newWords}단어)`
                                : ''}
                            </Text>
                          </View>

                          {(d.imageA || d.imageB) && (
                            <View style={styles.diffThumbsRow}>
                              <View style={styles.diffThumbBox}>
                                <Text style={styles.diffThumbLabel}>A: {d.titleA}</Text>
                                {d.imageA ? (
                                  <Image
                                    source={{ uri: d.imageA }}
                                    style={styles.diffThumbImg}
                                    resizeMode="contain"
                                  />
                                ) : (
                                  <Text style={styles.diffNoImgText}>텍스트 페이지</Text>
                                )}
                              </View>
                              <View style={styles.diffThumbBox}>
                                <Text style={styles.diffThumbLabel}>B: {d.titleB}</Text>
                                {d.imageB ? (
                                  <Image
                                    source={{ uri: d.imageB }}
                                    style={styles.diffThumbImg}
                                    resizeMode="contain"
                                  />
                                ) : (
                                  <Text style={styles.diffNoImgText}>텍스트 페이지</Text>
                                )}
                              </View>
                            </View>
                          )}

                          <View style={styles.diffLinesBox}>
                            {d.lines.slice(0, 18).map((line, lIdx) => (
                              <View
                                key={lIdx}
                                style={[
                                  styles.diffLineRow,
                                  line.type === 'added' && styles.diffLineAdded,
                                  line.type === 'removed' && styles.diffLineRemoved,
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.diffLinePrefix,
                                    line.type === 'added' && { color: '#15803D' },
                                    line.type === 'removed' && { color: '#B91C1C' },
                                  ]}
                                >
                                  {line.type === 'added' ? '+' : line.type === 'removed' ? '-' : ' '}
                                </Text>
                                <Text
                                  style={[
                                    styles.diffLineText,
                                    line.type === 'added' && { color: '#14532D', fontWeight: '600' },
                                    line.type === 'removed' && { color: '#7F1D1D' },
                                  ]}
                                  numberOfLines={2}
                                >
                                  {line.text}
                                </Text>
                              </View>
                            ))}
                            {d.lines.length > 18 && (
                              <Text style={styles.diffMoreText}>
                                ... 외 {d.lines.length - 18}줄 생략
                              </Text>
                            )}
                          </View>
                        </View>
                      );
                    })
                  )}
                </ScrollView>
              </>
            ) : (
              <View style={styles.emptyBox}>
                <GitCompare size={28} color="#94A3B8" />
                <Text style={styles.emptyTitle}>비교할 PDF 문서를 선택하세요</Text>
                <Text style={styles.emptyDesc}>
                  위 보관함 목록에서 기존 문서를 클릭하거나 [로컬 .pdf 열기]로 수정 전/후 문서를 비교할 수 있습니다.
                </Text>
              </View>
            )}
          </View>
        </TouchableOpacity>
        <PdfPasswordModal
          visible={Boolean(pendingPasswordFile)}
          fileName={pendingPasswordFile?.file.name || ''}
          isIncorrectPassword={Boolean(pendingPasswordFile?.incorrect)}
          isLoading={isUploading}
          errorMessage={pendingPasswordFile?.errorMessage}
          onSubmit={(pwd) => {
            if (!pendingPasswordFile) return;
            void loadCompareFileWithOptions(pendingPasswordFile.file, pwd);
          }}
          onCancel={() => setPendingPasswordFile(null)}
        />
      </Modal>
    );
  }
);

/* ============================================================================
 * 5. 우측 스레드 댓글 검토 드로어 (PdfCommentsDrawer)
 * ============================================================================ */
interface PdfCommentsDrawerProps {
  comments: PdfCommentThread[];
  activeThreadId: string | null;
  currentPage: number;
  onSelectThread: (thread: PdfCommentThread) => void;
  onReplyThread: (threadId: string, text: string) => void;
  onToggleResolved: (threadId: string) => void;
  onChangeStatus?: (
    threadId: string,
    status: 'needs_check' | 'fix_requested' | 'resolved'
  ) => void;
  onDeleteThread: (threadId: string) => void;
  onStartPlaceComment: () => void;
  onClose: () => void;
}

export const PdfCommentsDrawer: React.FC<PdfCommentsDrawerProps> = React.memo(
  ({
    comments,
    activeThreadId,
    currentPage,
    onSelectThread,
    onReplyThread,
    onToggleResolved,
    onChangeStatus,
    onDeleteThread,
    onStartPlaceComment,
    onClose,
  }) => {
    const [filter, setFilter] = useState<'all' | 'unresolved' | 'needs_check' | 'fix_requested' | 'resolved'>('all');
    const [sortOrder, setSortOrder] = useState<'page' | 'recent'>('page');
    const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

    const filtered = useMemo(() => {
      const list = comments.filter((c) => {
        const effStatus = c.resolved ? 'resolved' : c.status || 'needs_check';
        if (filter === 'all') return true;
        if (filter === 'unresolved') return !c.resolved;
        return effStatus === filter;
      });
      return [...list].sort((a, b) =>
        sortOrder === 'page'
          ? (a.pageIndex || 1) - (b.pageIndex || 1) || (a.createdAt || 0) - (b.createdAt || 0)
          : (b.createdAt || 0) - (a.createdAt || 0)
      );
    }, [comments, filter, sortOrder]);

    const unresolvedCount = useMemo(() => comments.filter((c) => !c.resolved).length, [comments]);
    const needsCheckCount = useMemo(
      () => comments.filter((c) => !c.resolved && (c.status || 'needs_check') === 'needs_check').length,
      [comments]
    );
    const fixReqCount = useMemo(
      () => comments.filter((c) => !c.resolved && c.status === 'fix_requested').length,
      [comments]
    );
    const resolvedCount = useMemo(() => comments.filter((c) => c.resolved).length, [comments]);
    const activeThread = useMemo(
      () => comments.find((c) => c.id === activeThreadId) || null,
      [comments, activeThreadId]
    );
    const activeHiddenByFilter = Boolean(
      activeThread && !filtered.some((c) => c.id === activeThread.id)
    );

    const handleSendReply = (threadId: string) => {
      const txt = (replyDrafts[threadId] || '').trim();
      if (!txt) return;
      onReplyThread(threadId, txt);
      setReplyDrafts((prev) => ({ ...prev, [threadId]: '' }));
    };

    return (
      <View style={styles.commentsDrawer}>
        <View style={styles.drawerHeader}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
            <MessageSquare size={16} color="#2563EB" />
            <Text style={styles.drawerTitle}>주석 · 검토 목록 ({comments.length})</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <TouchableOpacity
              onPress={() => setSortOrder((s) => (s === 'page' ? 'recent' : 'page'))}
              style={{ paddingHorizontal: 6, paddingVertical: 3, backgroundColor: '#F1F5F9', borderRadius: 5 }}
            >
              <Text style={{ fontSize: 10, fontWeight: '700', color: '#475569' }}>
                {sortOrder === 'page' ? '쪽순' : '최신순'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={onClose} style={styles.iconCloseBtn}>
              <X size={16} color="#64748B" />
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.drawerFilterBar}>
          {(
            [
              { id: 'all', label: `전체(${comments.length})` },
              { id: 'unresolved', label: `미해결만(${unresolvedCount})` },
              { id: 'needs_check', label: `확인(${needsCheckCount})` },
              { id: 'fix_requested', label: `수정(${fixReqCount})` },
              { id: 'resolved', label: `완료(${resolvedCount})` },
            ] as const
          ).map((tab) => (
            <TouchableOpacity
              key={tab.id}
              style={[styles.drawerFilterChip, filter === tab.id && styles.drawerFilterChipActive]}
              onPress={() => setFilter(tab.id)}
            >
              <Text
                style={[
                  styles.drawerFilterText,
                  filter === tab.id && styles.drawerFilterTextActive,
                ]}
              >
                {tab.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {activeThread && (
          <View
            style={{
              marginHorizontal: 12,
              marginBottom: 8,
              backgroundColor: '#EFF6FF',
              borderWidth: 1,
              borderColor: '#93C5FD',
              borderRadius: 8,
              paddingHorizontal: 10,
              paddingVertical: 7,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 6,
            }}
          >
            <Text style={{ flex: 1, fontSize: 11, fontWeight: '700', color: '#1D4ED8' }} numberOfLines={1}>
              📌 선택된 핀 동기화: P.{activeThread.pageIndex} · {activeThread.messages[0]?.text || '댓글'}
            </Text>
            {activeHiddenByFilter && (
              <TouchableOpacity
                onPress={() => setFilter('all')}
                style={{ paddingHorizontal: 6, paddingVertical: 2, borderRadius: 5, backgroundColor: '#2563EB' }}
              >
                <Text style={{ fontSize: 10, fontWeight: '700', color: '#FFFFFF' }}>전체로 보기</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        <TouchableOpacity style={styles.addCommentBannerBtn} onPress={onStartPlaceComment}>
          <MessageSquare size={13} color="#FFFFFF" />
          <Text style={styles.addCommentBannerText}>
            + P.{currentPage} 페이지 원하는 위치에 댓글 핀 추가
          </Text>
        </TouchableOpacity>

        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 12, gap: 10 }}>
          {filtered.length === 0 ? (
            <View style={styles.emptyBox}>
              <MessageSquare size={24} color="#CBD5E1" />
              <Text style={styles.emptyTitle}>등록된 댓글이 없습니다</Text>
              <Text style={styles.emptyDesc}>
                상단 버튼이나 하단 💬 댓글 도구를 선택하고 문서 위를 클릭하면 스레드 댓글 핀이 생성됩니다.
              </Text>
            </View>
          ) : (
            filtered.map((thread, idx) => {
              const isSelected = thread.id === activeThreadId;
              const draft = replyDrafts[thread.id] || '';
              return (
                <View
                  key={thread.id}
                  style={[
                    styles.threadCard,
                    isSelected && styles.threadCardSelected,
                    thread.resolved && styles.threadCardResolved,
                  ]}
                >
                  <TouchableOpacity
                    style={styles.threadHeader}
                    onPress={() => onSelectThread(thread)}
                  >
                    <View style={styles.threadBadgeRow}>
                      <View
                        style={[
                          styles.threadNumBadge,
                          thread.resolved && { backgroundColor: '#10B981' },
                        ]}
                      >
                        <Text style={styles.threadNumText}>#{idx + 1}</Text>
                      </View>
                      <Text style={styles.threadPageLink}>P.{thread.pageIndex} 이동 →</Text>
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      {onChangeStatus ? (
                        <View style={{ flexDirection: 'row', gap: 3 }}>
                          {(
                            [
                              { id: 'needs_check', label: '확인', bg: '#FEF3C7', fg: '#92400E' },
                              { id: 'fix_requested', label: '수정', bg: '#FEE2E2', fg: '#B91C1C' },
                              { id: 'resolved', label: '완료', bg: '#DCFCE7', fg: '#166534' },
                            ] as const
                          ).map((stOpt) => {
                            const eff = thread.resolved ? 'resolved' : thread.status || 'needs_check';
                            const isCur = eff === stOpt.id;
                            return (
                              <TouchableOpacity
                                key={stOpt.id}
                                onPress={() => onChangeStatus(thread.id, stOpt.id)}
                                style={{
                                  paddingHorizontal: 5,
                                  paddingVertical: 2,
                                  borderRadius: 5,
                                  backgroundColor: isCur ? stOpt.bg : '#F1F5F9',
                                  borderWidth: 1,
                                  borderColor: isCur ? stOpt.fg : '#CBD5E1',
                                }}
                              >
                                <Text
                                  style={{
                                    fontSize: 9.5,
                                    fontWeight: '700',
                                    color: isCur ? stOpt.fg : '#64748B',
                                  }}
                                >
                                  {stOpt.label}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      ) : (
                        <TouchableOpacity
                          style={[
                            styles.resolveChip,
                            thread.resolved && styles.resolveChipDone,
                          ]}
                          onPress={() => onToggleResolved(thread.id)}
                        >
                          <Check size={11} color={thread.resolved ? '#FFFFFF' : '#059669'} />
                          <Text
                            style={[
                              styles.resolveChipText,
                              thread.resolved && { color: '#FFFFFF' },
                            ]}
                          >
                            {thread.resolved ? '해결됨' : '해결'}
                          </Text>
                        </TouchableOpacity>
                      )}
                      <TouchableOpacity
                        style={styles.threadDeleteBtn}
                        onPress={() => onDeleteThread(thread.id)}
                      >
                        <Trash2 size={12} color="#EF4444" />
                      </TouchableOpacity>
                    </View>
                  </TouchableOpacity>

                  <View style={styles.threadMessages}>
                    {thread.messages.map((msg) => (
                      <View key={msg.id} style={styles.msgBubble}>
                        <View style={styles.msgMetaRow}>
                          <Text style={styles.msgAuthor}>{msg.author}</Text>
                          <Text style={styles.msgTime}>
                            {new Date(msg.createdAt).toLocaleTimeString('ko-KR', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </Text>
                        </View>
                        <Text style={styles.msgText}>{msg.text}</Text>
                      </View>
                    ))}
                  </View>

                  <View style={styles.replyRow}>
                    <TextInput
                      style={styles.replyInput}
                      value={draft}
                      onChangeText={(v) =>
                        setReplyDrafts((prev) => ({ ...prev, [thread.id]: v }))
                      }
                      placeholder="답글 입력 후 Enter..."
                      placeholderTextColor="#94A3B8"
                      onSubmitEditing={() => handleSendReply(thread.id)}
                    />
                    <TouchableOpacity
                      style={[styles.replySendBtn, !draft.trim() && { opacity: 0.4 }]}
                      disabled={!draft.trim()}
                      onPress={() => handleSendReply(thread.id)}
                    >
                      <Send size={13} color="#FFFFFF" />
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      </View>
    );
  }
);

/* ============================================================================
 * 6. 한국어·영어 전용 스캔/이미지 OCR 텍스트 인식 모달 (PdfOcrModal — pdfcraft ocr_ui.rs 기반)
 * ============================================================================ */
interface PdfOcrModalProps {
  visible: boolean;
  pages: PdfPageData[];
  currentPage: number;
  isScannedPdf?: boolean;
  glossary?: OcrGlossaryEntry[];
  onAddGlossaryEntry?: (entry: Omit<OcrGlossaryEntry, 'id'>) => OcrGlossaryEntry;
  onRemoveGlossaryEntry?: (id: string) => void;
  onCopyTableCsv?: (csvText: string, rowCount: number) => void;
  onOpenResultViewer?: (targetPage?: number) => void;
  onApplyOcrPages: (
    updatedPages: PdfPageData[],
    summary: {
      language: OcrLanguage;
      totalRecognizedWords: number;
      totalAlreadyOnPageWords: number;
      skippedPageCount: number;
      glossaryReplacements?: number;
      recognizedPageNumbers?: number[];
    }
  ) => void;
  onClose: () => void;
}

export const PdfOcrModal: React.FC<PdfOcrModalProps> = React.memo(
  ({
    visible,
    pages,
    currentPage,
    isScannedPdf,
    glossary = [],
    onAddGlossaryEntry,
    onRemoveGlossaryEntry,
    onCopyTableCsv,
    onOpenResultViewer,
    onApplyOcrPages,
    onClose,
  }) => {
    const totalPages = Math.max(1, pages.length);
    const [pageScope, setPageScope] = useState<OcrPageScope>('all');
    const [fromPage, setFromPage] = useState<string>('1');
    const [toPage, setToPage] = useState<string>(String(totalPages));
    const [language, setLanguage] = useState<OcrLanguage>('ko+en');
    const [dpi, setDpi] = useState<number>(300);
    const [recognizeMixedTextPages, setRecognizeMixedTextPages] = useState<boolean>(false);
    const [enhanceScan, setEnhanceScan] = useState<boolean>(true);
    const [enhanceLook, setEnhanceLook] = useState<CameraScanLook>('greyscale');
    const [multiColumnReorder, setMultiColumnReorder] = useState<boolean>(false);
    const [filterHeadersFooters, setFilterHeadersFooters] = useState<boolean>(true);
    const [ignoreHeaderPattern, setIgnoreHeaderPattern] = useState<string>('');
    const [useGlossaryCorrection, setUseGlossaryCorrection] = useState<boolean>(true);
    const [wrongPatternDraft, setWrongPatternDraft] = useState<string>('');
    const [correctTermDraft, setCorrectTermDraft] = useState<string>('');
    const [isRunning, setIsRunning] = useState<boolean>(false);
    const [progress, setProgress] = useState<{ done: number; total: number; currentPageNumber?: number } | null>(null);
    const [failedPageNumbers, setFailedPageNumbers] = useState<number[]>([]);
    const [ocrFeedback, setOcrFeedback] = useState<{
      kind: 'error' | 'info';
      message: string;
    } | null>(null);
    const cancelRef = React.useRef<boolean>(false);
    const activeJobIdRef = React.useRef<number>(0);
    const platformSupport = useMemo(() => (visible ? getOcrPlatformSupportStatus() : null), [visible]);

    const handleRequestClose = React.useCallback(() => {
      cancelRef.current = true;
      activeJobIdRef.current += 1;
      setIsRunning(false);
      onClose();
    }, [onClose]);

    useWebEscapeKey(visible, handleRequestClose);

    useEffect(() => {
      if (visible) {
        setToPage(String(Math.max(1, pages.length)));
        setProgress(null);
        setFailedPageNumbers([]);
        setOcrFeedback(null);
        setIsRunning(false);
        cancelRef.current = false;
      } else {
        cancelRef.current = true;
        activeJobIdRef.current += 1;
        setIsRunning(false);
      }
    }, [visible, pages.length]);

    const handleCopyCurrentPageTableCsv = async () => {
      const targetPage = pages[currentPage - 1];
      const spans = targetPage?.textItems || [];
      const tbl = extractOcrTableFromSpans(spans);
      if (tbl.rows.length === 0 || !tbl.csv) {
        setOcrFeedback({
          kind: 'info',
          message: `P.${currentPage}에서 표 형태로 정렬된 텍스트 스팬을 찾지 못했습니다. 먼저 OCR을 실행해 주세요.`,
        });
        return;
      }
      const copied = await copyTextToClipboard(tbl.csv);
      if (!copied) {
        setOcrFeedback({
          kind: 'error',
          message: `⚠️ 클립보드 복사에 실패했습니다. 브라우저 권한을 확인하거나 다시 시도해 주세요. (P.${currentPage}, ${tbl.rows.length}개 행 CSV 준비됨)`,
        });
        return;
      }
      onCopyTableCsv?.(tbl.csv, tbl.rows.length);
      setOcrFeedback({
        kind: 'info',
        message: `📊 P.${currentPage}에서 ${tbl.rows.length}개 행을 표 CSV로 복사했습니다!`,
      });
    };

    const handleAddGlossaryRule = () => {
      const wrong = wrongPatternDraft.trim();
      const right = correctTermDraft.trim();
      if (!wrong || !right || !onAddGlossaryEntry) return;
      onAddGlossaryEntry({ wrongPattern: wrong, correctTerm: right });
      setWrongPatternDraft('');
      setCorrectTermDraft('');
    };

    const handleRunOcr = async (overrideTargetPages?: number[]) => {
      if (isRunning) return;
      const myJobId = ++activeJobIdRef.current;
      cancelRef.current = false;
      setOcrFeedback(null);
      setFailedPageNumbers([]);
      setIsRunning(true);
      const parsedFrom = Math.max(1, Math.min(totalPages, parseInt(fromPage, 10) || 1));
      const parsedTo = Math.max(parsedFrom, Math.min(totalPages, parseInt(toPage, 10) || totalPages));

      try {
        const res = await runPdfDocumentOcrJob({
          pages,
          pageScope,
          currentPage,
          fromPage: parsedFrom,
          toPage: parsedTo,
          targetPageNumbers: overrideTargetPages,
          settings: {
            language,
            dpi,
            skipTextPages: !recognizeMixedTextPages,
            enhanceScan,
            enhanceLook,
            enhanceLevel: 65,
          },
          onProgress: (done, total, currentPageNumber) => {
            if (activeJobIdRef.current !== myJobId || cancelRef.current) return false;
            setProgress({ done, total, currentPageNumber });
            return true;
          },
        });

        if (activeJobIdRef.current !== myJobId || cancelRef.current) {
          return;
        }

        if (res.failedPageNumbers.length > 0) {
          setFailedPageNumbers(res.failedPageNumbers);
        }

        if (res.cancelled) {
          setOcrFeedback({
            kind: 'info',
            message: 'OCR 인식이 사용자에 의해 중단되었습니다. 현재 페이지 상태는 유지됩니다.',
          });
          return;
        }

        if (res.engineError || (res.failedPageCount > 0 && res.totalRecognizedWords === 0)) {
          setOcrFeedback({
            kind: 'error',
            message:
              res.engineError ||
              `OCR 인식 중 ${res.failedPageCount}개 페이지에서 오류가 발생했습니다. 실패 페이지만 다시 시도해 주세요.`,
          });
          return;
        }

        if (res.totalRecognizedWords === 0) {
          const reason =
            res.skippedPageCount > 0 && !recognizeMixedTextPages
              ? '선택한 페이지에 이미 본문 텍스트가 있어 건너뛰었습니다. 도표·이미지 속 글자를 추가로 읽으려면 아래 [텍스트가 이미 있는 페이지의 이미지·도표 속 글자도 인식] 옵션을 켜고 다시 시도해 주세요.'
              : res.pageResults.find((r) => r.skippedReason)?.skippedReason ||
                '이미지에서 인식 가능한 한국어·영어 글자를 찾지 못했습니다. 스캔 보정 모드나 언어를 조정해 다시 시도해 주세요.';
          setOcrFeedback({
            kind: 'info',
            message: reason,
          });
          return;
        }

        let glossaryReplacements = 0;
        const processedPageSet = new Set(
          res.pageResults
            .filter((r) => !r.skippedReason || r.words.length > 0)
            .map((r) => r.pageNumber)
        );
        const postProcessedPages = res.updatedPages.map((pg) => {
          // 선택하지 않았거나 건너뛴 쪽의 기존 머리말/본문/스팬은 절대 변경하지 않음
          if (!processedPageSet.has(pg.pageNumber)) {
            return pg;
          }
          let nextSpans = pg.textItems;
          if (multiColumnReorder && Array.isArray(nextSpans) && nextSpans.length > 0) {
            nextSpans = reorderMultiColumnOcrSpans(nextSpans);
          }
          let nextContent = pg.content || '';
          if (multiColumnReorder && Array.isArray(nextSpans) && nextSpans.length > 0 && !nextContent) {
            nextContent = nextSpans.map((s) => s.text).join(' ');
          }
          if (filterHeadersFooters && nextContent) {
            const beforeLines = nextContent;
            nextContent = filterHeaderFooterLines(nextContent, ignoreHeaderPattern);
            // 제거된 머리말/꼬리말 줄과 일치하는 OCR 스팬도 함께 제외 (#095)
            if (Array.isArray(nextSpans) && nextContent !== beforeLines) {
              const keptSet = new Set(
                nextContent.split(/\r?\n/).map((ln) => ln.trim()).filter(Boolean)
              );
              const removedLines = beforeLines
                .split(/\r?\n/)
                .map((ln) => ln.trim())
                .filter((ln) => ln && !keptSet.has(ln));
              if (removedLines.length > 0) {
                const removedSet = new Set(removedLines);
                nextSpans = nextSpans.filter((sp) => !removedSet.has((sp.text || '').trim()));
              }
            }
          }
          if (useGlossaryCorrection && glossary.length > 0) {
            const fixed = applyOcrGlossaryCorrections(nextContent, glossary);
            nextContent = fixed.correctedText;
            glossaryReplacements += fixed.replacementsApplied;
            if (Array.isArray(nextSpans)) {
              nextSpans = nextSpans.map((sp) => ({
                ...sp,
                text: applyOcrGlossaryCorrections(sp.text, glossary).correctedText,
              }));
            }
          }
          return {
            ...pg,
            content: nextContent,
            ...(nextSpans ? { textItems: nextSpans } : {}),
          };
        });

        if (activeJobIdRef.current !== myJobId || cancelRef.current) {
          return;
        }
        onApplyOcrPages(postProcessedPages, {
          language,
          totalRecognizedWords: res.totalRecognizedWords,
          totalAlreadyOnPageWords: res.totalAlreadyOnPageWords,
          skippedPageCount: res.skippedPageCount,
          glossaryReplacements,
          recognizedPageNumbers: res.pageResults
            .filter((r) => r.words.length > 0)
            .map((r) => r.pageNumber),
        });
        if (res.failedPageNumbers.length > 0) {
          setOcrFeedback({
            kind: 'error',
            message: `일부 페이지는 적용되었으나 P.${res.failedPageNumbers.join(', ')} 인식에 실패했습니다. 아래 버튼으로 실패 페이지만 재시도할 수 있습니다.`,
          });
        } else {
          handleRequestClose();
        }
      } catch (err) {
        if (activeJobIdRef.current !== myJobId || cancelRef.current) return;
        setOcrFeedback({
          kind: 'error',
          message:
            err instanceof Error && err.message
              ? err.message
              : 'OCR 실행 중 예기치 않은 오류가 발생했습니다. 다시 시도해 주세요.',
        });
      } finally {
        if (activeJobIdRef.current === myJobId) {
          setIsRunning(false);
        }
      }
    };

    return (
      <Modal visible={visible} transparent animationType="fade" onRequestClose={handleRequestClose}>
        <View style={styles.backdrop}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={handleRequestClose}
            accessible={false}
          />
          <View
            style={styles.modalCard}
            accessibilityViewIsModal
            role="dialog"
            aria-modal={true}
            onStartShouldSetResponder={() => true}
          >
            <View style={styles.modalHeader}>
              <View style={styles.modalTitleRow}>
                <Sparkles size={18} color="#2563EB" />
                <Text style={styles.modalTitle}>한국어 · 영어 스캔 & OCR 텍스트 인식</Text>
              </View>
              <TouchableOpacity
                onPress={handleRequestClose}
                style={styles.iconCloseBtn}
                accessibilityRole="button"
                accessibilityLabel="OCR 인식 창 닫기"
              >
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 540 }} contentContainerStyle={{ gap: 14 }}>
              {platformSupport && (
                <View
                  style={{
                    backgroundColor: platformSupport.supported ? '#ECFDF5' : '#FEF2F2',
                    borderColor: platformSupport.supported ? '#A7F3D0' : '#FECACA',
                    borderWidth: 1,
                    borderRadius: 10,
                    padding: 10,
                    gap: 3,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '800',
                      color: platformSupport.supported ? '#065F46' : '#991B1B',
                    }}
                  >
                    {platformSupport.supported ? '✓' : '⚠️'} 실행 환경 ({platformSupport.platformLabel}): {platformSupport.summary}
                  </Text>
                  <Text
                    style={{
                      fontSize: 11,
                      color: platformSupport.supported ? '#047857' : '#B91C1C',
                      lineHeight: 15,
                    }}
                  >
                    {platformSupport.detail}
                  </Text>
                </View>
              )}
              {isScannedPdf && (
                <View
                  style={{
                    backgroundColor: '#EFF6FF',
                    borderColor: '#BFDBFE',
                    borderWidth: 1,
                    borderRadius: 10,
                    padding: 10,
                  }}
                >
                  <Text style={{ fontSize: 12, fontWeight: '800', color: '#1D4ED8' }}>
                    📄 스캔/이미지 PDF 문서 감지됨 — OCR을 실행하면 한국어·영어 검색과 블록 발췌가 활성화됩니다.
                  </Text>
                </View>
              )}

              {/* 1. 인식 언어 선택 (한국어·영어 국한) */}
              <View style={styles.sectionBox}>
                <Text style={styles.sectionTitle}>🔤 문서 인식 언어 (한국어 · 영어 전용)</Text>
                <View style={{ gap: 6 }}>
                  {SUPPORTED_OCR_LANGUAGES.map((opt) => {
                    const active = language === opt.code;
                    return (
                      <TouchableOpacity
                        key={opt.code}
                        style={[
                          styles.presetChip,
                          {
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            paddingVertical: 8,
                            paddingHorizontal: 12,
                          },
                          active && styles.presetChipActive,
                        ]}
                        onPress={() => setLanguage(opt.code)}
                      >
                        <View style={{ flex: 1 }}>
                          <Text
                            style={[
                              styles.presetChipText,
                              { fontSize: 12.5, fontWeight: '800' },
                              active && styles.presetChipTextActive,
                            ]}
                          >
                            {opt.label}
                          </Text>
                          <Text style={{ fontSize: 11, color: active ? '#1E40AF' : '#64748B' }}>
                            {opt.description}
                          </Text>
                        </View>
                        {active && <Check size={15} color="#2563EB" />}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              {/* 2. 페이지 범위 */}
              <View style={styles.sectionBox}>
                <Text style={styles.sectionTitle}>📑 인식할 페이지 범위</Text>
                <View style={styles.chipRow}>
                  {(
                    [
                      { id: 'all', label: `전체 페이지 (1~${totalPages}쪽)` },
                      { id: 'current', label: `현재 페이지 (P.${currentPage})` },
                      { id: 'range', label: '직접 범위 지정' },
                    ] as const
                  ).map((sc) => (
                    <TouchableOpacity
                      key={sc.id}
                      style={[styles.presetChip, pageScope === sc.id && styles.presetChipActive]}
                      onPress={() => setPageScope(sc.id)}
                    >
                      <Text
                        style={[
                          styles.presetChipText,
                          pageScope === sc.id && styles.presetChipTextActive,
                        ]}
                      >
                        {sc.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {pageScope === 'range' && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 }}>
                    <TextInput
                      style={[styles.textInput, { width: 70, textAlign: 'center' }]}
                      keyboardType="number-pad"
                      value={fromPage}
                      onChangeText={setFromPage}
                    />
                    <Text style={{ fontSize: 12, color: '#475569', fontWeight: '700' }}>쪽부터</Text>
                    <TextInput
                      style={[styles.textInput, { width: 70, textAlign: 'center' }]}
                      keyboardType="number-pad"
                      value={toPage}
                      onChangeText={setToPage}
                    />
                    <Text style={{ fontSize: 12, color: '#475569', fontWeight: '700' }}>쪽까지</Text>
                  </View>
                )}
              </View>

              {/* 3. 해상도 & 스캔 조명 보정 (Camera Clean) & 혼합 페이지 설정 */}
              <View style={styles.sectionBox}>
                <Text style={styles.sectionTitle}>⚙️ 스캔 화질 보정 및 세부 옵션</Text>

                <Text style={styles.fieldLabel}>렌더링 해상도 (Downsample to)</Text>
                <View style={styles.chipRow}>
                  {[150, 300, 600].map((v) => (
                    <TouchableOpacity
                      key={v}
                      style={[styles.presetChip, dpi === v && styles.presetChipActive]}
                      onPress={() => setDpi(v)}
                    >
                      <Text
                        style={[styles.presetChipText, dpi === v && styles.presetChipTextActive]}
                      >
                        {v} dpi{v === 300 ? ' (권장)' : ''}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <TouchableOpacity
                  style={[styles.checkToggleRow, { marginTop: 8 }]}
                  onPress={() => setEnhanceScan((p) => !p)}
                >
                  {enhanceScan ? (
                    <CheckCircle2 size={18} color="#2563EB" />
                  ) : (
                    <Circle size={18} color="#94A3B8" />
                  )}
                  <Text style={styles.checkToggleText}>
                    카메라/스캔 그림자 조명 균일화 및 점 노이즈 제거 (Camera Clean)
                  </Text>
                </TouchableOpacity>

                {enhanceScan && (
                  <View style={[styles.chipRow, { marginLeft: 24 }]}>
                    {(
                      [
                        { id: 'greyscale', label: '음영 회색조 (권장)' },
                        { id: 'bw', label: '선명한 흑백 이진화' },
                        { id: 'colour', label: '컬러 잉크 유지' },
                      ] as const
                    ).map((lk) => (
                      <TouchableOpacity
                        key={lk.id}
                        style={[
                          styles.presetChip,
                          enhanceLook === lk.id && styles.presetChipActive,
                        ]}
                        onPress={() => setEnhanceLook(lk.id)}
                      >
                        <Text
                          style={[
                            styles.presetChipText,
                            enhanceLook === lk.id && styles.presetChipTextActive,
                          ]}
                        >
                          {lk.label}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                )}

                <TouchableOpacity
                  style={[styles.checkToggleRow, { marginTop: 6 }]}
                  onPress={() => setRecognizeMixedTextPages((p) => !p)}
                >
                  {recognizeMixedTextPages ? (
                    <CheckCircle2 size={18} color="#2563EB" />
                  ) : (
                    <Circle size={18} color="#94A3B8" />
                  )}
                  <Text style={styles.checkToggleText}>
                    텍스트가 이미 있는 페이지의 이미지·도표 속 글자도 인식 (기존 본문 단어 중복 제외)
                  </Text>
                </TouchableOpacity>
              </View>

              {/* 4. 다단 정렬(132) · 머리글/바닥글 제외(136) · 용어집 교정(135) · 표 CSV(131) */}
              <View style={styles.sectionBox}>
                <Text style={styles.sectionTitle}>📚 다단·표 추출 & 용어집 교정</Text>

                <TouchableOpacity
                  style={styles.checkToggleRow}
                  onPress={() => setMultiColumnReorder((p) => !p)}
                  accessibilityRole="button"
                  accessibilityLabel="다단 논문 읽기 순서 보정 토글"
                >
                  {multiColumnReorder ? (
                    <CheckCircle2 size={18} color="#2563EB" />
                  ) : (
                    <Circle size={18} color="#94A3B8" />
                  )}
                  <Text style={styles.checkToggleText}>
                    2단/다단 문서 읽기 순서 보정 (왼쪽 단 → 오른쪽 단 순)
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.checkToggleRow}
                  onPress={() => setFilterHeadersFooters((p) => !p)}
                  accessibilityRole="button"
                  accessibilityLabel="반복 머리글 및 바닥글 제외 토글"
                >
                  {filterHeadersFooters ? (
                    <CheckCircle2 size={18} color="#2563EB" />
                  ) : (
                    <Circle size={18} color="#94A3B8" />
                  )}
                  <Text style={styles.checkToggleText}>
                    쪽 번호(Page N)·반복 머리글/바닥글 줄 자동 제외
                  </Text>
                </TouchableOpacity>

                {filterHeadersFooters && (
                  <TextInput
                    style={[styles.textInput, { marginTop: 4 }]}
                    value={ignoreHeaderPattern}
                    onChangeText={setIgnoreHeaderPattern}
                    placeholder="추가로 제외할 반복 문구 (예: Confidential, 2026 Lecture)"
                    placeholderTextColor="#94A3B8"
                  />
                )}

                <View style={{ marginTop: 8, gap: 6 }}>
                  <TouchableOpacity
                    style={styles.checkToggleRow}
                    onPress={() => setUseGlossaryCorrection((p) => !p)}
                    accessibilityRole="button"
                    accessibilityLabel="OCR 용어집 자동 치환 토글"
                  >
                    {useGlossaryCorrection ? (
                      <CheckCircle2 size={18} color="#2563EB" />
                    ) : (
                      <Circle size={18} color="#94A3B8" />
                    )}
                    <Text style={styles.checkToggleText}>
                      전공·과목 용어집 자동 교정 적용 ({glossary.length}개 등록)
                    </Text>
                  </TouchableOpacity>

                  {onAddGlossaryEntry && (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <TextInput
                        style={[styles.textInput, { flex: 1 }]}
                        value={wrongPatternDraft}
                        onChangeText={setWrongPatternDraft}
                        placeholder="오인식 (예: rnath)"
                        placeholderTextColor="#94A3B8"
                      />
                      <ArrowRight size={14} color="#64748B" />
                      <TextInput
                        style={[styles.textInput, { flex: 1 }]}
                        value={correctTermDraft}
                        onChangeText={setCorrectTermDraft}
                        placeholder="올바른 용어 (예: math)"
                        placeholderTextColor="#94A3B8"
                      />
                      <TouchableOpacity
                        style={[styles.presetChip, styles.presetChipActive, { paddingVertical: 8 }]}
                        onPress={handleAddGlossaryRule}
                        accessibilityRole="button"
                        accessibilityLabel="OCR 용어집 규칙 추가"
                      >
                        <Text style={[styles.presetChipText, styles.presetChipTextActive]}>추가</Text>
                      </TouchableOpacity>
                    </View>
                  )}

                  {glossary.length > 0 && (
                    <View style={styles.chipRow}>
                      {glossary.map((entry) => (
                        <View
                          key={entry.id}
                          style={[
                            styles.presetChip,
                            { flexDirection: 'row', alignItems: 'center', gap: 5 },
                          ]}
                        >
                          <Text style={styles.presetChipText}>
                            {entry.wrongPattern} → {entry.correctTerm}
                          </Text>
                          {onRemoveGlossaryEntry && (
                            <TouchableOpacity
                              onPress={() => onRemoveGlossaryEntry(entry.id)}
                              accessibilityRole="button"
                              accessibilityLabel={`용어 규칙 ${entry.wrongPattern} 삭제`}
                            >
                              <X size={12} color="#64748B" />
                            </TouchableOpacity>
                          )}
                        </View>
                      ))}
                    </View>
                  )}

                  <TouchableOpacity
                    style={[
                      styles.secondaryBtn,
                      { alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 7, marginTop: 4 },
                    ]}
                    onPress={handleCopyCurrentPageTableCsv}
                    accessibilityRole="button"
                    accessibilityLabel={`현재 ${currentPage}쪽 표를 CSV로 복사`}
                  >
                    <Text style={styles.secondaryBtnText}>
                      📊 현재 P.{currentPage} 표 셀 → CSV 복사
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              {progress && (
                <View
                  style={{
                    backgroundColor: '#F8FAFC',
                    borderRadius: 10,
                    padding: 10,
                    borderWidth: 1,
                    borderColor: '#CBD5E1',
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  <Text style={{ fontSize: 12, fontWeight: '800', color: '#1E293B', flex: 1 }}>
                    ⏳ 한국어·영어 텍스트 인식 중... ({progress.done} / {progress.total}쪽
                    {progress.currentPageNumber ? ` · P.${progress.currentPageNumber}` : ''})
                  </Text>
                  {isRunning && (
                    <TouchableOpacity
                      onPress={() => {
                        cancelRef.current = true;
                      }}
                      style={{
                        backgroundColor: '#FEE2E2',
                        borderWidth: 1,
                        borderColor: '#FECACA',
                        borderRadius: 6,
                        paddingHorizontal: 8,
                        paddingVertical: 4,
                      }}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '800', color: '#B91C1C' }}>
                        중단
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}

              {ocrFeedback && (
                <View
                  accessibilityRole="alert"
                  style={{
                    flexDirection: 'row',
                    alignItems: 'flex-start',
                    gap: 8,
                    backgroundColor: ocrFeedback.kind === 'error' ? '#FEF2F2' : '#FFFBEB',
                    borderRadius: 10,
                    padding: 11,
                    borderWidth: 1,
                    borderColor: ocrFeedback.kind === 'error' ? '#FECACA' : '#FDE68A',
                  }}
                >
                  <AlertCircle
                    size={16}
                    color={ocrFeedback.kind === 'error' ? '#DC2626' : '#D97706'}
                    style={{ marginTop: 1 }}
                  />
                  <Text
                    style={{
                      flex: 1,
                      fontSize: 12,
                      fontWeight: '700',
                      lineHeight: 17,
                      color: ocrFeedback.kind === 'error' ? '#991B1B' : '#92400E',
                    }}
                  >
                    {ocrFeedback.message}
                  </Text>
                </View>
              )}
            </ScrollView>

            <View style={[styles.modalFooterRow, { flexWrap: 'wrap' }]}>
              {failedPageNumbers.length > 0 && !isRunning && (
                <TouchableOpacity
                  style={[
                    styles.secondaryBtn,
                    { backgroundColor: '#FEF2F2', borderColor: '#FCA5A5' },
                  ]}
                  onPress={() => {
                    void handleRunOcr(failedPageNumbers);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="실패한 페이지 OCR 재시도"
                >
                  <RotateCcw size={14} color="#DC2626" />
                  <Text style={[styles.secondaryBtnText, { color: '#DC2626' }]}>
                    실패 {failedPageNumbers.length}쪽 재시도 (P.{failedPageNumbers.slice(0, 4).join(', ')}
                    {failedPageNumbers.length > 4 ? '…' : ''})
                  </Text>
                </TouchableOpacity>
              )}
              {onOpenResultViewer && (
                <TouchableOpacity
                  style={styles.secondaryBtn}
                  disabled={isRunning}
                  onPress={() => {
                    onClose();
                    onOpenResultViewer(currentPage);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="인식 결과 보기 및 오인식 정정"
                >
                  <Eye size={14} color="#2563EB" />
                  <Text style={[styles.secondaryBtnText, { color: '#1D4ED8' }]}>
                    인식 결과 보기
                  </Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                style={styles.secondaryBtn}
                onPress={() => {
                  if (isRunning) {
                    cancelRef.current = true;
                  } else {
                    onClose();
                  }
                }}
              >
                <Text style={styles.secondaryBtnText}>{isRunning ? '인식 중단' : '취소'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.primaryBtn, isRunning && { opacity: 0.6 }]}
                disabled={isRunning}
                onPress={() => {
                  void handleRunOcr();
                }}
                accessibilityRole="button"
                accessibilityLabel={
                  ocrFeedback ? 'OCR 다시 시도' : '텍스트 인식 실행'
                }
              >
                <Sparkles size={15} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>
                  {isRunning
                    ? 'OCR 인식 실행 중...'
                    : ocrFeedback
                    ? '다시 시도 (OCR 재실행)'
                    : '텍스트 인식 실행 (Searchable Image)'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    );
  }
);

/* ============================================================================
 * 7. OCR 인식 결과 보기 · 이미지 대조 · 오인식 정정 및 재인식 모달 (PdfOcrResultModal)
 * ============================================================================ */
interface PdfOcrResultModalProps {
  visible: boolean;
  pages: PdfPageData[];
  initialPage?: number;
  glossary?: OcrGlossaryEntry[];
  onAddGlossaryEntry?: (entry: Omit<OcrGlossaryEntry, 'id'>) => OcrGlossaryEntry;
  onSaveCorrectedPage: (pageNumber: number, correctedText: string) => void;
  onApplyRerunPage?: (updatedPage: PdfPageData) => void;
  onJumpToSearch?: (query: string, pageNumber: number) => void;
  onClose: () => void;
}

export const PdfOcrResultModal: React.FC<PdfOcrResultModalProps> = React.memo(
  ({
    visible,
    pages,
    initialPage = 1,
    glossary = [],
    onAddGlossaryEntry,
    onSaveCorrectedPage,
    onApplyRerunPage,
    onJumpToSearch,
    onClose,
  }) => {
    const { width } = useWindowDimensions();
    const isWide = width >= 760;
    const totalPages = Math.max(1, pages.length);
    const [selectedPage, setSelectedPage] = useState<number>(
      Math.max(1, Math.min(totalPages, initialPage))
    );
    const [draftText, setDraftText] = useState<string>('');
    const [replaceWrong, setReplaceWrong] = useState<string>('');
    const [replaceRight, setReplaceRight] = useState<string>('');
    const [saveRuleToGlossary, setSaveRuleToGlossary] = useState<boolean>(true);
    const [rerunLang, setRerunLang] = useState<OcrLanguage>('ko+en');
    const [rerunLook, setRerunLook] = useState<CameraScanLook>('original');
    const [isRerunning, setIsRerunning] = useState<boolean>(false);
    const [statusMsg, setStatusMsg] = useState<string | null>(null);

    useWebEscapeKey(visible, onClose);

    useEffect(() => {
      if (visible) {
        const clamped = Math.max(1, Math.min(totalPages, initialPage || 1));
        setSelectedPage(clamped);
        setDraftText(pages[clamped - 1]?.content || '');
        setReplaceWrong('');
        setReplaceRight('');
        setStatusMsg(null);
      }
    }, [visible, initialPage, totalPages]);

    const currentPageData = pages[selectedPage - 1] || null;
    const tokenList = useMemo(
      () =>
        (currentPageData?.textItems || [])
          .map((s) => (s?.text || '').trim())
          .filter(Boolean),
      [currentPageData]
    );

    const handleSwitchPage = (pNum: number) => {
      const clamped = Math.max(1, Math.min(totalPages, pNum));
      setSelectedPage(clamped);
      setDraftText(pages[clamped - 1]?.content || '');
      setStatusMsg(null);
    };

    const handleApplyQuickReplace = () => {
      const wrong = replaceWrong.trim();
      const right = replaceRight.trim();
      if (!wrong) return;
      const escaped = wrong.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'gi');
      const next = draftText.replace(regex, right);
      setDraftText(next);
      if (saveRuleToGlossary && onAddGlossaryEntry && right) {
        onAddGlossaryEntry({ wrongPattern: wrong, correctTerm: right });
      }
      setStatusMsg(`✏️ '${wrong}' → '${right}' 치환 적용 완료 (하단 정정 반영을 누르면 저장됩니다).`);
      setReplaceWrong('');
    };

    const handleRerunSelectedPage = async () => {
      if (!currentPageData || isRerunning) return;
      setIsRerunning(true);
      setStatusMsg(null);
      try {
        // 기존 텍스트가 이미 있어도 재인식할 수 있도록 강제 인식
        const res = await runPdfDocumentOcrJob({
          pages,
          pageScope: 'current',
          currentPage: selectedPage,
          settings: {
            language: rerunLang,
            dpi: 300,
            skipTextPages: false,
            enhanceScan: rerunLook !== 'original',
            enhanceLook: rerunLook,
            enhanceLevel: rerunLook === 'original' ? 0 : 45,
          },
        });
        if (res.engineError) {
          setStatusMsg(`⚠️ ${res.engineError}`);
          return;
        }
        const rawUpdated = res.updatedPages[selectedPage - 1];
        if (!rawUpdated) {
          setStatusMsg('⚠️ 다시 인식할 페이지 데이터를 찾지 못했습니다.');
          return;
        }
        let nextText = rawUpdated.content || '';
        if (glossary.length > 0 && nextText) {
          nextText = applyOcrGlossaryCorrections(nextText, glossary).correctedText;
        }
        const finalPage: PdfPageData = {
          ...rawUpdated,
          content: nextText,
        };
        setDraftText(nextText);
        onApplyRerunPage?.(finalPage);
        setStatusMsg(
          `🔄 P.${selectedPage} 다시 인식 완료 (${res.totalRecognizedWords}단어) — 필요 시 아래 내용을 바로 다듬어 주세요.`
        );
      } catch (err) {
        setStatusMsg(
          err instanceof Error && err.message
            ? `⚠️ ${err.message}`
            : '⚠️ 다시 인식하는 중 오류가 발생했습니다.'
        );
      } finally {
        setIsRerunning(false);
      }
    };

    if (!visible) return null;

    return (
      <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
        <View style={styles.backdrop}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={onClose}
            accessible={false}
          />
          <View
            style={[styles.modalCard, { maxWidth: isWide ? 920 : 620, maxHeight: '92%' }]}
            accessibilityViewIsModal
            role="dialog"
            aria-modal={true}
            onStartShouldSetResponder={() => true}
          >
            <View style={styles.modalHeader}>
              <View style={styles.modalTitleRow}>
                <Edit3 size={18} color="#2563EB" />
                <Text style={styles.modalTitle}>OCR 인식 결과 보기 및 정정</Text>
              </View>
              <TouchableOpacity
                onPress={onClose}
                style={styles.iconCloseBtn}
                accessibilityRole="button"
                accessibilityLabel="OCR 결과 보기 창 닫기"
              >
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>

            {/* 페이지 전환 탭 */}
            {totalPages > 1 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ maxHeight: 38 }}
                contentContainerStyle={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
              >
                {pages.map((pg, idx) => {
                  const pNum = idx + 1;
                  const active = pNum === selectedPage;
                  const wordCount = (pg.content || '').trim().split(/\s+/).filter(Boolean).length;
                  return (
                    <TouchableOpacity
                      key={pg.id || pNum}
                      style={[styles.presetChip, active && styles.presetChipActive]}
                      onPress={() => handleSwitchPage(pNum)}
                      accessibilityRole="button"
                      accessibilityLabel={`${pNum}쪽 인식 결과 보기`}
                    >
                      <Text
                        style={[
                          styles.presetChipText,
                          active && styles.presetChipTextActive,
                        ]}
                      >
                        P.{pNum} ({wordCount}단어)
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}

            <ScrollView style={{ maxHeight: 540 }} contentContainerStyle={{ gap: 12 }}>
              <View
                style={{
                  flexDirection: isWide ? 'row' : 'column',
                  gap: 12,
                  alignItems: 'stretch',
                }}
              >
                {/* 좌/상: 원본 스캔 페이지 이미지 및 재인식 옵션 */}
                <View style={[styles.sectionBox, { flex: 1 }]}>
                  <Text style={styles.sectionTitle}>
                    🖼️ P.{selectedPage} 원본 스캔 이미지
                  </Text>
                  <View
                    style={{
                      width: '100%',
                      height: isWide ? 310 : 210,
                      borderRadius: 10,
                      backgroundColor: '#FFFFFF',
                      borderWidth: 1,
                      borderColor: '#CBD5E1',
                      alignItems: 'center',
                      justifyContent: 'center',
                      overflow: 'hidden',
                    }}
                  >
                    {currentPageData?.renderedImageUri ? (
                      <Image
                        source={{ uri: currentPageData.renderedImageUri }}
                        style={{ width: '100%', height: '100%' }}
                        resizeMode="contain"
                        accessibilityLabel={`P.${selectedPage} 스캔 이미지 미리보기`}
                      />
                    ) : (
                      <Text style={{ fontSize: 12, color: '#64748B', textAlign: 'center', padding: 12 }}>
                        표시할 래스터 스캔 이미지가 없습니다.{'\n'}오른쪽 텍스트를 직접 정정할 수 있습니다.
                      </Text>
                    )}
                  </View>

                  <View style={{ gap: 6, marginTop: 4 }}>
                    <Text style={styles.fieldLabel}>재인식 설정</Text>
                    <View style={styles.chipRow}>
                      {(
                        [
                          { id: 'ko+en', label: '한국어+영어' },
                          { id: 'en', label: '영어 전용' },
                          { id: 'ko', label: '한국어 전용' },
                        ] as const
                      ).map((opt) => (
                        <TouchableOpacity
                          key={opt.id}
                          style={[
                            styles.presetChip,
                            rerunLang === opt.id && styles.presetChipActive,
                          ]}
                          onPress={() => setRerunLang(opt.id)}
                        >
                          <Text
                            style={[
                              styles.presetChipText,
                              rerunLang === opt.id && styles.presetChipTextActive,
                            ]}
                          >
                            {opt.label}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    <View style={styles.chipRow}>
                      {(
                        [
                          { id: 'original', label: '원본 선명 그대로' },
                          { id: 'greyscale', label: '음영 보정' },
                          { id: 'bw', label: '흑백 이진화' },
                        ] as const
                      ).map((lk) => (
                        <TouchableOpacity
                          key={lk.id}
                          style={[
                            styles.presetChip,
                            rerunLook === lk.id && styles.presetChipActive,
                          ]}
                          onPress={() => setRerunLook(lk.id)}
                        >
                          <Text
                            style={[
                              styles.presetChipText,
                              rerunLook === lk.id && styles.presetChipTextActive,
                            ]}
                          >
                            {lk.label}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    <TouchableOpacity
                      style={[
                        styles.secondaryBtn,
                        { alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 7 },
                        isRerunning && { opacity: 0.6 },
                      ]}
                      disabled={isRerunning}
                      onPress={handleRerunSelectedPage}
                      accessibilityRole="button"
                      accessibilityLabel={`현재 ${selectedPage}쪽 다시 인식`}
                    >
                      <RotateCcw size={13} color="#1D4ED8" />
                      <Text style={[styles.secondaryBtnText, { color: '#1D4ED8' }]}>
                        {isRerunning ? '다시 인식 중...' : `P.${selectedPage} 다시 인식`}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* 우/하: 추출된 문장 편집 + 토큰 조각 확인 + 빠른 오인식 치환 */}
                <View style={[styles.sectionBox, { flex: 1.15 }]}>
                  <Text style={styles.sectionTitle}>
                    📝 인식된 텍스트 정정 (저장 시 검색 즉시 반영)
                  </Text>
                  <TextInput
                    style={[
                      styles.textInput,
                      {
                        minHeight: isWide ? 220 : 150,
                        textAlignVertical: 'top',
                        lineHeight: 20,
                        fontSize: 13,
                      },
                    ]}
                    multiline
                    value={draftText}
                    onChangeText={setDraftText}
                    placeholder="인식된 텍스트가 비어 있거나 오인식이 있다면 여기에 직접 입력·정정하세요..."
                    placeholderTextColor="#94A3B8"
                    accessibilityLabel={`P.${selectedPage} OCR 인식 결과 텍스트 편집`}
                  />

                  {/* 빠른 오인식 치환 */}
                  <View style={{ gap: 5 }}>
                    <Text style={styles.fieldLabel}>
                      틀린 단어 빠른 정정 (예: 0010005731 → OCTOPUS731)
                    </Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <TextInput
                        style={[styles.textInput, { flex: 1, minWidth: 100 }]}
                        value={replaceWrong}
                        onChangeText={setReplaceWrong}
                        placeholder="오인식 (예: 0010005731)"
                        placeholderTextColor="#94A3B8"
                        accessibilityLabel="오인식 문자열 입력"
                      />
                      <ArrowRight size={14} color="#64748B" />
                      <TextInput
                        style={[styles.textInput, { flex: 1, minWidth: 100 }]}
                        value={replaceRight}
                        onChangeText={setReplaceRight}
                        placeholder="올바른 문구 (예: OCTOPUS731)"
                        placeholderTextColor="#94A3B8"
                        accessibilityLabel="올바른 정정 문자열 입력"
                      />
                      <TouchableOpacity
                        style={[styles.presetChip, styles.presetChipActive, { paddingVertical: 8 }]}
                        onPress={handleApplyQuickReplace}
                        accessibilityRole="button"
                        accessibilityLabel="오인식 문자열 치환 적용"
                      >
                        <Text style={[styles.presetChipText, styles.presetChipTextActive]}>
                          치환
                        </Text>
                      </TouchableOpacity>
                    </View>
                    {onAddGlossaryEntry && (
                      <TouchableOpacity
                        style={styles.checkToggleRow}
                        onPress={() => setSaveRuleToGlossary((v) => !v)}
                        accessibilityRole="button"
                        accessibilityLabel="치환 내용을 OCR 용어집에도 함께 저장"
                      >
                        {saveRuleToGlossary ? (
                          <CheckCircle2 size={15} color="#2563EB" />
                        ) : (
                          <Circle size={15} color="#94A3B8" />
                        )}
                        <Text style={{ fontSize: 11, color: '#475569', fontWeight: '600' }}>
                          치환 시 다음 OCR에서도 자동 교정되도록 용어집에 함께 저장
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>

                  {/* 추출된 개별 단어 스팬 미리보기 (누르면 오인식 입력칸에 채움) */}
                  {tokenList.length > 0 && (
                    <View style={{ gap: 4 }}>
                      <Text style={styles.fieldLabel}>
                        인식된 단어 조각 ({tokenList.length}개 · 탭하여 오인식 칸에 입력)
                      </Text>
                      <View style={styles.chipRow}>
                        {tokenList.slice(0, 36).map((tok, i) => (
                          <TouchableOpacity
                            key={`${tok}_${i}`}
                            style={styles.presetChip}
                            onPress={() => setReplaceWrong(tok)}
                            accessibilityRole="button"
                            accessibilityLabel={`토큰 ${tok} 선택`}
                          >
                            <Text style={styles.presetChipText}>{tok}</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </View>
                  )}
                </View>
              </View>

              {statusMsg && (
                <View
                  accessibilityRole="alert"
                  style={{
                    backgroundColor: statusMsg.startsWith('⚠️') ? '#FEF2F2' : '#EFF6FF',
                    borderRadius: 10,
                    padding: 10,
                    borderWidth: 1,
                    borderColor: statusMsg.startsWith('⚠️') ? '#FECACA' : '#BFDBFE',
                  }}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '700',
                      color: statusMsg.startsWith('⚠️') ? '#991B1B' : '#1E40AF',
                    }}
                  >
                    {statusMsg}
                  </Text>
                </View>
              )}
            </ScrollView>

            <View style={[styles.modalFooterRow, { flexWrap: 'wrap' }]}>
              <TouchableOpacity
                style={styles.secondaryBtn}
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel="OCR 결과 보기 닫기"
              >
                <Text style={styles.secondaryBtnText}>닫기</Text>
              </TouchableOpacity>
              {onJumpToSearch && draftText.trim().length > 0 && (
                <TouchableOpacity
                  style={styles.secondaryBtn}
                  onPress={() => {
                    const seed =
                      replaceRight.trim() ||
                      draftText.trim().split(/\s+/).find((t) => t.length >= 2) ||
                      '';
                    onSaveCorrectedPage(selectedPage, draftText);
                    onClose();
                    onJumpToSearch(seed, selectedPage);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="정정 반영 후 문서 검색 열기"
                >
                  <Search size={14} color="#2563EB" />
                  <Text style={[styles.secondaryBtnText, { color: '#1D4ED8' }]}>
                    반영 후 문서 검색
                  </Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                style={styles.primaryBtn}
                onPress={() => {
                  onSaveCorrectedPage(selectedPage, draftText);
                  setStatusMsg(`✅ P.${selectedPage} 정정 내용이 문서와 통합 검색에 반영되었습니다!`);
                }}
                accessibilityRole="button"
                accessibilityLabel="OCR 정정 내용 반영하기"
              >
                <Check size={15} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>정정 반영 (검색 즉시 적용)</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    );
  }
);

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.48)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 18,
  },
  paletteCard: {
    width: '100%',
    maxWidth: 620,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    ...Platform.select({
      web: { boxShadow: '0 22px 60px rgba(15, 23, 42, 0.35)' },
    }),
  },
  paletteSearchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  paletteInput: {
    flex: 1,
    fontSize: 14.5,
    color: '#0F172A',
    fontWeight: '600',
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  escBadge: {
    backgroundColor: '#F1F5F9',
    borderRadius: 5,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  escBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#64748B',
  },
  paletteList: {
    maxHeight: 390,
  },
  paletteItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F8FAFC',
  },
  paletteItemActive: {
    backgroundColor: '#EFF6FF',
  },
  catBadge: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
  },
  catBadgeText: {
    fontSize: 10.5,
    fontWeight: '800',
  },
  paletteItemLabel: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  paletteItemDesc: {
    fontSize: 11.5,
    color: '#64748B',
    marginTop: 1,
  },
  shortcutPill: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  shortcutText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#475569',
  },
  paletteFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: '#F8FAFC',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  paletteFooterHint: {
    fontSize: 11,
    color: '#64748B',
    fontWeight: '600',
  },
  paletteFooterCount: {
    fontSize: 11,
    fontWeight: '800',
    color: '#2563EB',
  },
  modalCard: {
    width: '100%',
    maxWidth: 620,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 18,
    gap: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...Platform.select({
      web: { boxShadow: '0 20px 55px rgba(15, 23, 42, 0.30)' },
    }),
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    paddingBottom: 10,
  },
  modalTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
  },
  iconCloseBtn: {
    padding: 5,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
  },
  sectionBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 8,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#1E293B',
  },
  togglePill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 14,
    backgroundColor: '#E2E8F0',
  },
  togglePillOn: {
    backgroundColor: '#2563EB',
  },
  togglePillText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#475569',
  },
  togglePillTextOn: {
    color: '#FFFFFF',
  },
  fieldLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#475569',
    marginTop: 2,
  },
  textInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 11,
    paddingVertical: 8,
    fontSize: 13,
    color: '#0F172A',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  presetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  presetChipActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#2563EB',
  },
  presetChipText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#475569',
    maxWidth: 180,
  },
  presetChipTextActive: {
    color: '#1D4ED8',
    fontWeight: '800',
  },
  colorRow: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
  },
  colorSwatch: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  colorSwatchActive: {
    borderColor: '#0F172A',
  },
  checkToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 4,
  },
  checkToggleText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#1E293B',
  },
  modalFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 9,
    backgroundColor: '#F1F5F9',
  },
  secondaryBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#475569',
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 9,
    backgroundColor: '#2563EB',
  },
  primaryBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  statCard: {
    width: '23.5%',
    minWidth: 125,
    flexGrow: 1,
    borderRadius: 10,
    padding: 10,
    gap: 4,
  },
  statCardLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  statCardValue: {
    fontSize: 15,
    fontWeight: '900',
  },
  comparePickerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  compareDocPill: {
    flex: 1,
    minWidth: 190,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 9,
    paddingHorizontal: 9,
    paddingVertical: 7,
  },
  compareDocTag: {
    backgroundColor: '#2563EB',
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
    overflow: 'hidden',
  },
  compareDocName: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    color: '#0F172A',
  },
  compareVsText: {
    fontSize: 12,
    fontWeight: '900',
    color: '#7C3AED',
  },
  compareUploadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#7C3AED',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 9,
  },
  compareUploadBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  compareSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
    paddingVertical: 4,
  },
  summaryBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  summaryBadgeText: {
    fontSize: 11.5,
    fontWeight: '800',
  },
  diffPageCard: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 11,
    overflow: 'hidden',
    backgroundColor: '#FFFFFF',
  },
  diffPageHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: '#F8FAFC',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  diffPageNum: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0F172A',
  },
  diffCountsText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#64748B',
  },
  diffThumbsRow: {
    flexDirection: 'row',
    gap: 10,
    padding: 10,
    backgroundColor: '#F8FAFC',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  diffThumbBox: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
  },
  diffThumbLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#475569',
  },
  diffThumbImg: {
    width: '100%',
    height: 110,
    backgroundColor: '#FFFFFF',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  diffNoImgText: {
    fontSize: 11,
    color: '#94A3B8',
    paddingVertical: 20,
  },
  diffLinesBox: {
    padding: 8,
    gap: 3,
  },
  diffLineRow: {
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  diffLineAdded: {
    backgroundColor: '#DCFCE7',
  },
  diffLineRemoved: {
    backgroundColor: '#FEE2E2',
  },
  diffLinePrefix: {
    fontSize: 11.5,
    fontWeight: '900',
    width: 12,
    color: '#94A3B8',
  },
  diffLineText: {
    flex: 1,
    fontSize: 11.5,
    color: '#334155',
  },
  diffMoreText: {
    fontSize: 11,
    color: '#64748B',
    textAlign: 'center',
    paddingTop: 4,
  },
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 32,
    paddingHorizontal: 16,
    gap: 6,
  },
  emptyTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#334155',
    textAlign: 'center',
  },
  emptyDesc: {
    fontSize: 12,
    color: '#64748B',
    textAlign: 'center',
    lineHeight: 18,
  },
  // Comments Drawer
  commentsDrawer: {
    width: 315,
    backgroundColor: '#FFFFFF',
    borderLeftWidth: 1,
    borderLeftColor: '#E2E8F0',
    height: '100%',
  },
  drawerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  drawerTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#0F172A',
  },
  drawerFilterBar: {
    flexDirection: 'row',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: '#F8FAFC',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  drawerFilterChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 5,
    borderRadius: 7,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  drawerFilterChipActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#2563EB',
  },
  drawerFilterText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
  },
  drawerFilterTextActive: {
    color: '#1D4ED8',
  },
  addCommentBannerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#2563EB',
    marginHorizontal: 10,
    marginTop: 10,
    paddingVertical: 8,
    borderRadius: 9,
  },
  addCommentBannerText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '800',
  },
  threadCard: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 11,
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
  },
  threadCardSelected: {
    borderColor: '#2563EB',
    borderWidth: 1.8,
  },
  threadCardResolved: {
    opacity: 0.78,
    backgroundColor: '#F8FAFC',
  },
  threadHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 7,
    backgroundColor: '#F8FAFC',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  threadBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  threadNumBadge: {
    backgroundColor: '#2563EB',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  threadNumText: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '800',
  },
  threadPageLink: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#1D4ED8',
  },
  resolveChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  resolveChipDone: {
    backgroundColor: '#10B981',
    borderColor: '#059669',
  },
  resolveChipText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#047857',
  },
  threadDeleteBtn: {
    padding: 4,
    borderRadius: 6,
  },
  threadMessages: {
    padding: 10,
    gap: 7,
  },
  msgBubble: {
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    padding: 8,
    gap: 3,
  },
  msgMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  msgAuthor: {
    fontSize: 11,
    fontWeight: '800',
    color: '#334155',
  },
  msgTime: {
    fontSize: 10,
    color: '#94A3B8',
  },
  msgText: {
    fontSize: 12.5,
    color: '#0F172A',
    lineHeight: 17,
  },
  replyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingBottom: 10,
  },
  replyInput: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 6,
    fontSize: 12,
    color: '#0F172A',
  },
  replySendBtn: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: '#2563EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
