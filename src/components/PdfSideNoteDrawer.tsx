import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Image,
  Platform,
} from 'react-native';
import {
  X,
  FileText,
  Save,
  Copy,
  Trash2,
  ExternalLink,
  Plus,
  BookOpen,
  Check,
  ChevronDown,
  Image as ImageIcon,
  ClipboardPaste,
  Crop,
} from 'lucide-react-native';
import { Note, NoteImage, PdfSourceLink } from '../types/note';
import { getEffectiveLockState } from '../utils/pdfSourceLink';

export interface SideNoteSnippetItem {
  id: string;
  imageDataUrl: string | null;
  width?: number;
  height?: number;
  extractedText: string;
  pageNumber: number;
  docName: string;
  sourceLink?: PdfSourceLink;
  interpretation?: string;
  question?: string;
  isImportant?: boolean;
  createdAt: number;
}

interface PdfSideNoteDrawerProps {
  docTitle: string;
  allNotes: Note[];
  currentNoteId: string;
  linkedNoteId: string | null;
  sideTitle: string;
  sideContent: string;
  snippets: SideNoteSnippetItem[];
  layoutMode?: 'side' | 'bottom';
  paneWidth?: number;
  paneHeight?: number;
  onChangeLinkedNoteId: (noteId: string | null) => void;
  onChangeTitle: (val: string) => void;
  onChangeContent: (val: string) => void;
  onRemoveSnippet: (snippetId: string) => void;
  onJumpToPage: (pageNumber: number) => void;
  onCopySnippet: (snippet: SideNoteSnippetItem) => void;
  onAddExternalImage?: () => void;
  onPasteClipboardImage?: () => void;
  isSnippetToolActive?: boolean;
  onStartSnippetTool?: () => void;
  onAdjustPaneWidth?: (deltaPx: number) => void;
  onSaveToBoard: () => void;
  onClose: () => void;
}

export const PdfSideNoteDrawer: React.FC<PdfSideNoteDrawerProps> = React.memo(
  ({
    docTitle,
    allNotes,
    currentNoteId,
    linkedNoteId,
    sideTitle,
    sideContent,
    snippets,
    layoutMode = 'side',
    paneWidth = 340,
    paneHeight = 300,
    onChangeLinkedNoteId,
    onChangeTitle,
    onChangeContent,
    onRemoveSnippet,
    onJumpToPage,
    onCopySnippet,
    onAddExternalImage,
    onPasteClipboardImage,
    isSnippetToolActive = false,
    onStartSnippetTool,
    onAdjustPaneWidth,
    onSaveToBoard,
    onClose,
  }) => {
    const [isNotePickerOpen, setIsNotePickerOpen] = useState(false);

    const selectableNotes = allNotes.filter(
      (n) =>
        !n.isDeleted &&
        !n.isArchived &&
        !n.isLocked &&
        !getEffectiveLockState(allNotes, n).isProtected &&
        n.id !== currentNoteId &&
        n.noteType !== 'pdf'
    );

    const linkedNote = linkedNoteId
      ? selectableNotes.find((n) => n.id === linkedNoteId) || null
      : null;

    const isBottomLayout = layoutMode === 'bottom';

    return (
      <View
        style={[
          styles.drawerContainer,
          isBottomLayout
            ? [styles.drawerContainerBottom, { height: paneHeight }]
            : { width: paneWidth },
        ]}
      >
        {isBottomLayout && <View style={styles.bottomDragHandle} />}
        {/* 상단 헤더 */}
        <View style={styles.drawerHeader}>
          <View style={styles.drawerHeaderLeft}>
            <View style={styles.drawerIconBadge}>
              <BookOpen size={14} color="#D97706" />
            </View>
            <View>
              <Text style={styles.drawerTitle}>
                {isBottomLayout ? '발췌 노트' : '분할 사이드 노트'}
              </Text>
              <Text style={styles.drawerSubtitle}>
                {isBottomLayout ? '하단 발췌 · 원문 연동 메모' : 'PDF와 나란히 보는 발췌 연동'}
              </Text>
            </View>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            {!isBottomLayout && onAdjustPaneWidth && (
              <>
                <TouchableOpacity
                  style={styles.closeBtn}
                  onPress={() => onAdjustPaneWidth(-40)}
                  accessibilityRole="button"
                  accessibilityLabel="사이드 패널 좁히기"
                >
                  <Text style={{ fontSize: 12, fontWeight: '800', color: '#475569' }}>－</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.closeBtn}
                  onPress={() => onAdjustPaneWidth(40)}
                  accessibilityRole="button"
                  accessibilityLabel="사이드 패널 넓히기"
                >
                  <Text style={{ fontSize: 12, fontWeight: '800', color: '#475569' }}>＋</Text>
                </TouchableOpacity>
              </>
            )}
            <TouchableOpacity
              style={styles.closeBtn}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="발췌 노트 닫기"
            >
              <X size={16} color="#64748B" />
            </TouchableOpacity>
          </View>
        </View>

        {/* 대상 노트 선택기 (새 노트 vs 기존 노트 연결) */}
        <View style={styles.targetRow}>
          <TouchableOpacity
            style={styles.targetSelectorBtn}
            onPress={() => setIsNotePickerOpen((prev) => !prev)}
          >
            <FileText size={13} color="#2563EB" />
            <Text style={styles.targetSelectorText} numberOfLines={1}>
              {linkedNote ? `기존 노트: ${linkedNote.title || '제목 없음'}` : '✨ 새 스티커 노트로 저장'}
            </Text>
            <ChevronDown size={14} color="#64748B" />
          </TouchableOpacity>
        </View>

        {/* 패널 상단 고정 빠른 영역 선택 버튼 (스크롤 없이 즉시 접근 · 좁은 화면은 패널 접고 캡처 후 자동 복원) */}
        {onStartSnippetTool && (
          <View style={{ paddingHorizontal: 12, paddingBottom: 8 }}>
            <TouchableOpacity
              style={[
                styles.startSnippetBtn,
                { marginTop: 0, width: '100%', justifyContent: 'center' },
                isSnippetToolActive && styles.startSnippetBtnActive,
              ]}
              onPress={onStartSnippetTool}
              accessibilityRole="button"
              accessibilityState={{ selected: Boolean(isSnippetToolActive) }}
              accessibilityLabel="PDF에서 영역 선택"
            >
              <Crop size={13} color={isSnippetToolActive ? '#FFFFFF' : '#B45309'} />
              <Text
                style={[
                  styles.startSnippetBtnText,
                  isSnippetToolActive && styles.startSnippetBtnTextActive,
                ]}
              >
                {isSnippetToolActive
                  ? 'PDF에서 영역 선택 중 (드래그하세요)'
                  : 'PDF에서 영역 선택'}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {isNotePickerOpen && (
          <View style={styles.notePickerDropdown}>
            <TouchableOpacity
              style={[styles.notePickerItem, !linkedNoteId && styles.notePickerItemActive]}
              onPress={() => {
                onChangeLinkedNoteId(null);
                setIsNotePickerOpen(false);
              }}
            >
              <Plus size={13} color="#059669" />
              <Text style={[styles.notePickerItemText, { color: '#059669', fontWeight: '700' }]}>
                새 연동 스티커 노트 만들기
              </Text>
              {!linkedNoteId && <Check size={13} color="#059669" />}
            </TouchableOpacity>
            <ScrollView style={{ maxHeight: 160 }} nestedScrollEnabled>
              {selectableNotes.map((n) => {
                const isSelected = linkedNoteId === n.id;
                return (
                  <TouchableOpacity
                    key={n.id}
                    style={[styles.notePickerItem, isSelected && styles.notePickerItemActive]}
                    onPress={() => {
                      onChangeLinkedNoteId(n.id);
                      setIsNotePickerOpen(false);
                    }}
                  >
                    <Text style={styles.notePickerItemText} numberOfLines={1}>
                      {n.title || '제목 없음'}
                    </Text>
                    {isSelected && <Check size={13} color="#2563EB" />}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        )}

        {/* 본문 편집 + 발췌 블록 스크롤 영역 */}
        <ScrollView style={styles.drawerBody} contentContainerStyle={styles.drawerBodyContent}>
          <Text style={styles.fieldLabel}>노트 제목</Text>
          <TextInput
            style={[
              styles.titleInput,
              Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : null,
            ]}
            value={sideTitle}
            onChangeText={onChangeTitle}
            placeholder={`${docTitle.replace(/\.pdf$/i, '')} 요약 노트`}
            placeholderTextColor="#94A3B8"
          />

          <Text style={styles.fieldLabel}>자유 메모 & 발췌 정리</Text>
          <TextInput
            style={[
              styles.contentInput,
              Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : null,
            ]}
            value={sideContent}
            onChangeText={onChangeContent}
            placeholder="PDF를 보며 핵심 내용을 정리하거나, [영역 발췌] 또는 Ctrl+V로 웹 이미지를 바로 붙여넣으세요..."
            placeholderTextColor="#94A3B8"
            multiline
            textAlignVertical="top"
          />

          {/* 발췌된 PDF 블록 및 첨부 이미지 카드 목록 */}
          <View style={styles.snippetsHeaderRow}>
            <Text style={styles.fieldLabel}>발췌 · 이미지 ({snippets.length}개)</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              {onAddExternalImage && (
                <TouchableOpacity
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 3,
                    backgroundColor: '#EFF6FF',
                    borderWidth: 1,
                    borderColor: '#BFDBFE',
                    paddingHorizontal: 7,
                    paddingVertical: 3,
                    borderRadius: 6,
                  }}
                  onPress={onAddExternalImage}
                  accessibilityRole="button"
                  accessibilityLabel="사이드 노트에 사진 추가"
                >
                  <ImageIcon size={11} color="#1D4ED8" />
                  <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#1D4ED8' }}>사진</Text>
                </TouchableOpacity>
              )}
              {Platform.OS === 'web' && onPasteClipboardImage && (
                <TouchableOpacity
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 3,
                    backgroundColor: '#EFF6FF',
                    borderWidth: 1,
                    borderColor: '#BFDBFE',
                    paddingHorizontal: 7,
                    paddingVertical: 3,
                    borderRadius: 6,
                  }}
                  onPress={onPasteClipboardImage}
                  accessibilityRole="button"
                  accessibilityLabel="사이드 노트에 클립보드 이미지 붙여넣기"
                >
                  <ClipboardPaste size={11} color="#1D4ED8" />
                  <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#1D4ED8' }}>붙여넣기</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>

          {snippets.length === 0 ? (
            <View style={styles.emptySnippetsBox}>
              <Text style={styles.emptySnippetsTitle}>아직 가져온 PDF 발췌 영역이 없습니다</Text>
              <Text style={styles.emptySnippetsSub}>
                위쪽 [PDF에서 영역 선택]이나 하단 [영역 발췌] 도구를 켠 뒤, PDF에서 원하는 영역을 드래그하면 발췌 블록이 자동으로 추가됩니다.
              </Text>
            </View>
          ) : (
            snippets.map((snip) => (
              <View key={snip.id} style={styles.snippetCard}>
                <View style={styles.snippetCardTop}>
                  <TouchableOpacity
                    style={styles.pageBacklinkBadge}
                    onPress={() => onJumpToPage(snip.pageNumber)}
                  >
                    <ExternalLink size={10} color="#1D4ED8" />
                    <Text style={styles.pageBacklinkText}>P.{snip.pageNumber} 원문 이동</Text>
                  </TouchableOpacity>
                  <View style={styles.snippetCardActions}>
                    <TouchableOpacity
                      style={styles.snippetMiniBtn}
                      onPress={() => onCopySnippet(snip)}
                    >
                      <Copy size={11} color="#475569" />
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.snippetMiniBtn}
                      onPress={() => onRemoveSnippet(snip.id)}
                    >
                      <Trash2 size={11} color="#DC2626" />
                    </TouchableOpacity>
                  </View>
                </View>

                {snip.imageDataUrl ? (
                  <Image
                    source={{ uri: snip.imageDataUrl }}
                    style={styles.snippetThumb}
                    resizeMode="contain"
                  />
                ) : null}

                {snip.extractedText ? (
                  <Text style={styles.snippetExtractedText} numberOfLines={4}>
                    {snip.extractedText}
                  </Text>
                ) : null}
              </View>
            ))
          )}
        </ScrollView>

        {/* 하단 저장 액션 */}
        <View style={styles.drawerFooter}>
          <TouchableOpacity
            style={styles.saveNoteBtn}
            onPress={onSaveToBoard}
            accessibilityRole="button"
            accessibilityLabel={
              linkedNote ? '연결된 기존 노트에 반영' : '새 스티커 노트로 보드에 저장'
            }
          >
            <Save size={15} color="#FFFFFF" />
            <Text style={styles.saveNoteBtnText}>
              {linkedNote ? '연결된 기존 노트에 반영' : '새 스티커 노트로 보드에 저장'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }
);

const styles = StyleSheet.create({
  drawerContainer: {
    width: 340,
    backgroundColor: '#FFFBEB',
    borderLeftWidth: 1.5,
    borderLeftColor: '#FDE68A',
    flexDirection: 'column',
    zIndex: 12,
    ...Platform.select({
      web: {
        boxShadow: '-4px 0 20px rgba(15, 23, 42, 0.12)',
      },
    }),
  },
  drawerContainerBottom: {
    width: '100%',
    borderLeftWidth: 0,
    borderTopWidth: 2,
    borderTopColor: '#FCD34D',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    overflow: 'hidden',
    ...Platform.select({
      web: {
        boxShadow: '0 -6px 24px rgba(15, 23, 42, 0.16)',
      },
    }),
  },
  bottomDragHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#F59E0B',
    opacity: 0.45,
    alignSelf: 'center',
    marginTop: 6,
    marginBottom: 2,
  },
  drawerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 11,
    backgroundColor: '#FEF3C7',
    borderBottomWidth: 1,
    borderBottomColor: '#FDE68A',
  },
  drawerHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  drawerIconBadge: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#FCD34D',
  },
  drawerTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#78350F',
  },
  drawerSubtitle: {
    fontSize: 10.5,
    color: '#B45309',
  },
  closeBtn: {
    padding: 5,
    borderRadius: 6,
    backgroundColor: 'rgba(255,255,255,0.75)',
  },
  targetRow: {
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 6,
  },
  targetSelectorBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    ...Platform.select({
      web: { cursor: 'pointer' },
    }),
  },
  targetSelectorText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    color: '#1E293B',
  },
  notePickerDropdown: {
    marginHorizontal: 12,
    marginBottom: 8,
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    overflow: 'hidden',
    ...Platform.select({
      web: { boxShadow: '0 6px 18px rgba(15, 23, 42, 0.14)' },
    }),
  },
  notePickerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    ...Platform.select({
      web: { cursor: 'pointer' },
    }),
  },
  notePickerItemActive: {
    backgroundColor: '#EFF6FF',
  },
  notePickerItemText: {
    flex: 1,
    fontSize: 12,
    color: '#334155',
    fontWeight: '600',
  },
  drawerBody: {
    flex: 1,
  },
  drawerBodyContent: {
    padding: 12,
    gap: 8,
    paddingBottom: 24,
  },
  fieldLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#92400E',
    marginTop: 2,
  },
  titleInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  contentInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 9,
    minHeight: 110,
    fontSize: 12.5,
    lineHeight: 19,
    color: '#1E293B',
  },
  snippetsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  snippetsHint: {
    fontSize: 10,
    color: '#B45309',
  },
  emptySnippetsBox: {
    backgroundColor: 'rgba(255,255,255,0.75)',
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#FCD34D',
    borderRadius: 10,
    padding: 14,
    alignItems: 'center',
    gap: 4,
  },
  emptySnippetsTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#92400E',
  },
  emptySnippetsSub: {
    fontSize: 11,
    color: '#78716C',
    textAlign: 'center',
    lineHeight: 16,
  },
  startSnippetBtn: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#F59E0B',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    ...Platform.select({
      web: { cursor: 'pointer' },
    }),
  },
  startSnippetBtnActive: {
    backgroundColor: '#D97706',
    borderColor: '#B45309',
  },
  startSnippetBtnText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#B45309',
  },
  startSnippetBtnTextActive: {
    color: '#FFFFFF',
  },
  snippetCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#FDE68A',
    padding: 9,
    gap: 7,
  },
  snippetCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  pageBacklinkBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    borderColor: '#BFDBFE',
    borderWidth: 1,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    ...Platform.select({
      web: { cursor: 'pointer' },
    }),
  },
  pageBacklinkText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  snippetCardActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  snippetMiniBtn: {
    padding: 4,
    borderRadius: 5,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  snippetThumb: {
    width: '100%',
    height: 110,
    borderRadius: 6,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  snippetExtractedText: {
    fontSize: 11.5,
    lineHeight: 16,
    color: '#334155',
    backgroundColor: '#F8FAFC',
    padding: 7,
    borderRadius: 6,
  },
  drawerFooter: {
    padding: 12,
    backgroundColor: '#FEF3C7',
    borderTopWidth: 1,
    borderTopColor: '#FDE68A',
  },
  saveNoteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#D97706',
    borderRadius: 9,
    paddingVertical: 10,
    ...Platform.select({
      web: { cursor: 'pointer' },
    }),
  },
  saveNoteBtnText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
});
