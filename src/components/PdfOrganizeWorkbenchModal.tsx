import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
  Image,
  Alert,
  Platform,
  TextInput,
} from 'react-native';
import {
  Layers,
  RotateCw,
  RotateCcw,
  Copy,
  Trash2,
  Plus,
  FilePlus,
  Download,
  Scissors,
  CheckSquare,
  Square,
  ArrowLeft,
  ArrowRight,
  X,
  Check,
  Sparkles,
  Undo2,
} from 'lucide-react-native';
import { PaperTemplate } from '../types/note';
import { loadPdfPagesFromFile, readFileAsDataUrl } from '../utils/pdfUtils';
import { useWebEscapeKey } from '../utils/useWebEscapeKey';

interface PdfOrganizeWorkbenchModalProps {
  visible: boolean;
  onClose: () => void;
  totalPages: number;
  currentPage: number;
  pdfPageImages: Record<number, string>;
  pageRotations: Record<number, number>;
  onSelectPage: (pNum: number) => void;
  onUpdateRotations: (rotations: Record<number, number>) => void;
  onReorderPages: (newOrder: number[]) => void;
  onInsertBlankPage: (atIndex: number, template: PaperTemplate) => void;
  onInsertPagesFromExternalPdf: (atIndex: number, newPageImages: Record<number, string>, count: number) => void;
  onDuplicatePage: (pNum: number) => void;
  onDeletePages: (pagesToDelete: number[]) => void;
  onExtractPages: (pagesToExtract: number[]) => void;
  onSplitDocument: (everyN: number, outputFileName?: string) => void;
  onMergeFromWorkbench?: (params: {
    mode: 'insert' | 'new_pdf';
    targetIndex: number;
    externalPages: Record<number, string>;
    externalCount: number;
    newTitle?: string;
    sourceLabel?: string;
  }) => void;
}

export const PdfOrganizeWorkbenchModal: React.FC<PdfOrganizeWorkbenchModalProps> = ({
  visible,
  onClose,
  totalPages,
  currentPage,
  pdfPageImages,
  pageRotations,
  onSelectPage,
  onUpdateRotations,
  onReorderPages,
  onInsertBlankPage,
  onInsertPagesFromExternalPdf,
  onDuplicatePage,
  onDeletePages,
  onExtractPages,
  onSplitDocument,
  onMergeFromWorkbench,
}) => {
  // 현재 작업 중인 페이지 순서 (1..totalPages)
  const [pageOrder, setPageOrder] = useState<number[]>(
    Array.from({ length: totalPages }, (_, i) => i + 1)
  );
  // 다중 선택된 페이지 번호 집합
  const [selectedPages, setSelectedPages] = useState<number[]>([]);
  // 로컬 회전 상태
  const [rotations, setRotations] = useState<Record<number, number>>(pageRotations || {});
  // 1단계 실행 취소 스냅샷
  const [undoSnapshot, setUndoSnapshot] = useState<{
    pageOrder: number[];
    rotations: Record<number, number>;
    label: string;
  } | null>(null);
  // 삽입·병합 및 분할 세부 패널 상태
  const [isMergeOptionsOpen, setIsMergeOptionsOpen] = useState(false);
  const [mergeMode, setMergeMode] = useState<'insert' | 'new_pdf'>('insert');
  const [mergeTargetPos, setMergeTargetPos] = useState<'end' | 'after_current' | 'start'>('end');
  const [mergeNewDocTitle, setMergeNewDocTitle] = useState('병합된_새문서.pdf');
  const [mergeSourceRange, setMergeSourceRange] = useState('');
  const [isSplitPanelOpen, setIsSplitPanelOpen] = useState(false);
  const [splitEveryNInput, setSplitEveryNInput] = useState('1');
  const [splitFileNamePrefix, setSplitFileNamePrefix] = useState('분할문서');

  // 동기화
  React.useEffect(() => {
    if (visible) {
      setPageOrder(Array.from({ length: totalPages }, (_, i) => i + 1));
      setRotations(pageRotations || {});
      setSelectedPages([]);
      setUndoSnapshot(null);
      setIsMergeOptionsOpen(false);
      setIsSplitPanelOpen(false);
    }
  }, [visible, totalPages, pageRotations]);

  useWebEscapeKey(visible, onClose);

  if (!visible) return null;

  const originalOrder = Array.from({ length: pageOrder.length }, (_, i) => i + 1);
  const hasOrderChanged = pageOrder.some((p, i) => p !== i + 1);
  const trackedCurrentPos = Math.max(1, pageOrder.indexOf(currentPage) + 1);

  const commitUndoSnapshot = (label: string) => {
    setUndoSnapshot({
      pageOrder: [...pageOrder],
      rotations: { ...rotations },
      label,
    });
  };

  const handleUndoLastWorkbench = () => {
    if (!undoSnapshot) return;
    setPageOrder(undoSnapshot.pageOrder);
    setRotations(undoSnapshot.rotations);
    onReorderPages(undoSnapshot.pageOrder);
    onUpdateRotations(undoSnapshot.rotations);
    const restoredCurrentPos = undoSnapshot.pageOrder.indexOf(currentPage) + 1;
    if (restoredCurrentPos > 0) {
      onSelectPage(restoredCurrentPos);
    }
    setUndoSnapshot(null);
  };

  const toggleSelectPage = (pNum: number) => {
    setSelectedPages((prev) =>
      prev.includes(pNum) ? prev.filter((p) => p !== pNum) : [...prev, pNum]
    );
  };

  const handleSelectAll = () => {
    if (selectedPages.length === pageOrder.length) {
      setSelectedPages([]);
    } else {
      setSelectedPages([...pageOrder]);
    }
  };

  // 선택된 페이지 90도 시계방향 회전
  const handleRotateSelected = (delta: 90 | -90) => {
    commitUndoSnapshot(`${delta > 0 ? '+90°' : '-90°'} 회전`);
    const targets = selectedPages.length > 0 ? selectedPages : [currentPage];
    const nextRot = { ...rotations };
    targets.forEach((p) => {
      const cur = nextRot[p] || 0;
      nextRot[p] = (cur + delta + 360) % 360;
    });
    setRotations(nextRot);
    onUpdateRotations(nextRot);
  };

  // 선택한 단일 페이지 앞/뒤 이동 (현재 보고 있는 페이지 위치 유지)
  const handleMovePage = (index: number, direction: 'left' | 'right') => {
    const targetIdx = direction === 'left' ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= pageOrder.length) return;

    commitUndoSnapshot(`P.${pageOrder[index]} 이동`);
    const next = [...pageOrder];
    const temp = next[index];
    next[index] = next[targetIdx];
    next[targetIdx] = temp;
    setPageOrder(next);
    onReorderPages(next);
    const newCurPos = next.indexOf(currentPage) + 1;
    if (newCurPos > 0 && newCurPos !== trackedCurrentPos) {
      onSelectPage(newCurPos);
    }
  };

  // 선택된 페이지 일괄 삭제
  const handleDeleteSelected = () => {
    if (selectedPages.length === 0) {
      Alert.alert('삭제할 페이지를 먼저 선택해주세요');
      return;
    }
    if (selectedPages.length >= pageOrder.length) {
      Alert.alert('삭제 불가', '문서에 최소 1개 이상의 페이지가 남아있어야 합니다');
      return;
    }
    if (
      Platform.OS === 'web'
        ? confirm(`선택한 ${selectedPages.length}개 페이지를 삭제하시겠습니까?`)
        : true
    ) {
      commitUndoSnapshot(`${selectedPages.length}쪽 삭제`);
      onDeletePages(selectedPages);
      setSelectedPages([]);
    }
  };

  const resolveWorkbenchInsertIdx = (): number => {
    if (mergeTargetPos === 'start') return 0;
    if (mergeTargetPos === 'after_current') return Math.max(1, trackedCurrentPos);
    return pageOrder.length;
  };

  // 다른 PDF 파일에서 페이지 병합 (Combine / Merge from another PDF)
  const handlePickExternalPdfToCombine = async () => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'application/pdf,image/*';
      input.onchange = async (e: any) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          const targetIndex = resolveWorkbenchInsertIdx();
          if (file.type === 'application/pdf' || file.name.endsWith('.pdf')) {
            const parsed = await loadPdfPagesFromFile(file);
            if (parsed.numPages > 0) {
              // Optional page range slice (e.g. "1-2")
              let filteredImages = parsed.pageImages;
              let filteredCount = parsed.numPages;
              if (mergeSourceRange.trim()) {
                const picks: number[] = [];
                for (const raw of mergeSourceRange.split(',')) {
                  const t = raw.trim();
                  if (/^\d+-\d+$/.test(t)) {
                    const [a, b] = t.split('-').map(Number);
                    for (let k = Math.max(1, Math.min(a, b)); k <= Math.min(parsed.numPages, Math.max(a, b)); k++) {
                      if (!picks.includes(k)) picks.push(k);
                    }
                  } else if (/^\d+$/.test(t)) {
                    const n = Number(t);
                    if (n >= 1 && n <= parsed.numPages && !picks.includes(n)) picks.push(n);
                  }
                }
                if (picks.length > 0) {
                  filteredImages = {};
                  picks.forEach((origP, idx) => {
                    if (parsed.pageImages[origP]) filteredImages[idx + 1] = parsed.pageImages[origP];
                  });
                  filteredCount = picks.length;
                }
              }
              if (mergeMode === 'new_pdf' && onMergeFromWorkbench) {
                onMergeFromWorkbench({
                  mode: 'new_pdf',
                  targetIndex,
                  externalPages: filteredImages,
                  externalCount: filteredCount,
                  newTitle: mergeNewDocTitle.trim() || `${file.name.replace(/\.pdf$/i, '')}_병합본.pdf`,
                  sourceLabel: file.name,
                });
              } else {
                onInsertPagesFromExternalPdf(targetIndex, filteredImages, filteredCount);
              }
            }
          } else {
            const dataUrl = await readFileAsDataUrl(file);
            onInsertPagesFromExternalPdf(targetIndex, { 1: dataUrl }, 1);
          }
        } catch (err) {
          Alert.alert('PDF 병합 오류', '파일을 불러오는 중 문제가 발생했습니다.');
        }
      };
      input.click();
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.workbenchContainer} accessibilityViewIsModal role="dialog" aria-modal={true}>
          {/* Top Header */}
          <View style={styles.header}>
            <View style={styles.headerTitleWrap}>
              <View style={styles.iconBadge}>
                <Layers size={18} color="#2563EB" />
              </View>
              <View>
                <Text style={styles.title}>PdfCraft 페이지 워크벤치 (Organize Pages)</Text>
                <Text style={styles.subtitle}>
                  모든 페이지를 한눈에 보며 회전, 순서 변경, 삭제, 병합, 추출을 수행합니다
                </Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel="페이지 워크벤치 닫기"
            >
              <X size={20} color="#64748B" />
            </TouchableOpacity>
          </View>

          {/* Action Toolbar */}
          <View style={styles.toolbar}>
            {/* Multi-selection Toggle */}
            <TouchableOpacity style={styles.toolBtn} onPress={handleSelectAll}>
              {selectedPages.length === pageOrder.length ? (
                <CheckSquare size={15} color="#2563EB" />
              ) : (
                <Square size={15} color="#64748B" />
              )}
              <Text style={styles.toolBtnText}>
                {selectedPages.length === pageOrder.length ? '선택 해제' : '모두 선택'}
              </Text>
            </TouchableOpacity>

            <View style={styles.divider} />

            {/* Rotate Buttons */}
            <TouchableOpacity
              style={styles.toolBtn}
              onPress={() => handleRotateSelected(90)}
            >
              <RotateCw size={15} color="#1E293B" />
              <Text style={styles.toolBtnText}>90° 회전</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.toolBtn}
              onPress={() => handleRotateSelected(-90)}
            >
              <RotateCcw size={15} color="#1E293B" />
              <Text style={styles.toolBtnText}>-90° 회전</Text>
            </TouchableOpacity>

            <View style={styles.divider} />

            {/* Insert Blank Page */}
            <TouchableOpacity
              style={styles.toolBtn}
              onPress={() => onInsertBlankPage(pageOrder.length, 'lined')}
            >
              <Plus size={15} color="#2563EB" />
              <Text style={[styles.toolBtnText, { color: '#2563EB' }]}>빈 페이지 삽입</Text>
            </TouchableOpacity>

            {/* Combine / Merge from File */}
            <TouchableOpacity
              style={[styles.toolBtn, isMergeOptionsOpen && { borderColor: '#059669', backgroundColor: '#ECFDF5' }]}
              onPress={() => setIsMergeOptionsOpen((v) => !v)}
            >
              <FilePlus size={15} color="#059669" />
              <Text style={[styles.toolBtnText, { color: '#059669' }]}>다른 PDF 병합 ▾</Text>
            </TouchableOpacity>

            <View style={styles.divider} />

            {/* Extract Selected Pages */}
            <TouchableOpacity
              style={[
                styles.toolBtn,
                selectedPages.length === 0 && { opacity: 0.4 },
              ]}
              disabled={selectedPages.length === 0}
              onPress={() => onExtractPages(selectedPages)}
            >
              <Download size={15} color="#7C3AED" />
              <Text style={[styles.toolBtnText, { color: '#7C3AED' }]}>
                선택 추출 ({selectedPages.length})
              </Text>
            </TouchableOpacity>

            {/* Split Document */}
            <TouchableOpacity
              style={[styles.toolBtn, isSplitPanelOpen && { borderColor: '#D97706', backgroundColor: '#FFFBEB' }]}
              onPress={() => setIsSplitPanelOpen((v) => !v)}
            >
              <Scissors size={15} color="#D97706" />
              <Text style={[styles.toolBtnText, { color: '#D97706' }]}>분할 설정 ▾</Text>
            </TouchableOpacity>

            <TouchableOpacity
              testID="workbench-undo-btn"
              style={[styles.toolBtn, !undoSnapshot && { opacity: 0.4 }]}
              disabled={!undoSnapshot}
              onPress={handleUndoLastWorkbench}
              accessibilityRole="button"
              accessibilityLabel="페이지 작업 1단계 실행 취소"
            >
              <Undo2 size={15} color="#0F172A" />
              <Text style={styles.toolBtnText}>
                {undoSnapshot ? `되돌리기 (${undoSnapshot.label})` : '되돌리기'}
              </Text>
            </TouchableOpacity>

            {/* Delete Selected */}
            {selectedPages.length > 0 && (
              <TouchableOpacity
                style={[styles.toolBtn, styles.deleteToolBtn]}
                onPress={handleDeleteSelected}
              >
                <Trash2 size={15} color="#DC2626" />
                <Text style={[styles.toolBtnText, { color: '#DC2626', fontWeight: '700' }]}>
                  삭제 ({selectedPages.length})
                </Text>
              </TouchableOpacity>
            )}
          </View>

          {/* Selection Count + Before/After Order Preview */}
          <View
            style={{
              backgroundColor: '#FFFFFF',
              borderBottomWidth: 1,
              borderBottomColor: '#E2E8F0',
              paddingHorizontal: 16,
              paddingVertical: 8,
              gap: 6,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: '#1E293B' }}>
                선택 {selectedPages.length}개 / 총 {pageOrder.length}쪽 · 현재 열람 쪽: P.{trackedCurrentPos}
              </Text>
              {hasOrderChanged ? (
                <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#2563EB' }}>
                  순서 미리보기: 기존 [{originalOrder.slice(0, 8).join(', ')}{originalOrder.length > 8 ? '…' : ''}] → 변경 [{pageOrder.slice(0, 8).join(', ')}{pageOrder.length > 8 ? '…' : ''}]
                </Text>
              ) : (
                <Text style={{ fontSize: 11.5, color: '#64748B' }}>
                  현재 순서: [{pageOrder.slice(0, 10).join(' · ')}{pageOrder.length > 10 ? ' …' : ''}] (좌/우 화살표로 순서 변경)
                </Text>
              )}
            </View>

            {isMergeOptionsOpen && (
              <View
                style={{
                  backgroundColor: '#F0FDF4',
                  borderWidth: 1,
                  borderColor: '#BBF7D0',
                  borderRadius: 10,
                  padding: 10,
                  gap: 8,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#166534' }}>병합 방식:</Text>
                  {(
                    [
                      { id: 'insert', label: '현재 문서에 삽입' },
                      ...(onMergeFromWorkbench ? ([{ id: 'new_pdf', label: '새 PDF 만들기' }] as const) : []),
                    ] as const
                  ).map((mOpt) => (
                    <TouchableOpacity
                      key={mOpt.id}
                      style={[
                        styles.toolBtn,
                        mergeMode === mOpt.id && { backgroundColor: '#166534', borderColor: '#166534' },
                      ]}
                      onPress={() => setMergeMode(mOpt.id)}
                    >
                      <Text style={[styles.toolBtnText, mergeMode === mOpt.id && { color: '#FFFFFF' }]}>
                        {mOpt.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                  <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#166534', marginLeft: 4 }}>삽입 위치:</Text>
                  {(
                    [
                      { id: 'start', label: '맨 앞' },
                      { id: 'after_current', label: `P.${trackedCurrentPos} 뒤` },
                      { id: 'end', label: '맨 끝' },
                    ] as const
                  ).map((pOpt) => (
                    <TouchableOpacity
                      key={pOpt.id}
                      style={[
                        styles.toolBtn,
                        mergeTargetPos === pOpt.id && { backgroundColor: '#059669', borderColor: '#059669' },
                      ]}
                      onPress={() => setMergeTargetPos(pOpt.id)}
                    >
                      <Text style={[styles.toolBtnText, mergeTargetPos === pOpt.id && { color: '#FFFFFF' }]}>
                        {pOpt.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <TextInput
                    style={{
                      backgroundColor: '#FFFFFF',
                      borderWidth: 1,
                      borderColor: '#A7F3D0',
                      borderRadius: 6,
                      paddingHorizontal: 8,
                      paddingVertical: 4,
                      fontSize: 12,
                      minWidth: 130,
                      color: '#0F172A',
                    }}
                    value={mergeSourceRange}
                    onChangeText={setMergeSourceRange}
                    placeholder="가져올 쪽 (예: 1-2, 비우면 전체)"
                    placeholderTextColor="#94A3B8"
                  />
                  {mergeMode === 'new_pdf' && (
                    <TextInput
                      style={{
                        backgroundColor: '#FFFFFF',
                        borderWidth: 1,
                        borderColor: '#A7F3D0',
                        borderRadius: 6,
                        paddingHorizontal: 8,
                        paddingVertical: 4,
                        fontSize: 12,
                        minWidth: 160,
                        color: '#0F172A',
                      }}
                      value={mergeNewDocTitle}
                      onChangeText={setMergeNewDocTitle}
                      placeholder="새 PDF 파일 이름"
                      placeholderTextColor="#94A3B8"
                    />
                  )}
                  <TouchableOpacity
                    style={[styles.toolBtn, { backgroundColor: '#059669', borderColor: '#059669' }]}
                    onPress={handlePickExternalPdfToCombine}
                  >
                    <FilePlus size={14} color="#FFFFFF" />
                    <Text style={[styles.toolBtnText, { color: '#FFFFFF' }]}>
                      파일 선택해 {mergeMode === 'new_pdf' ? '새 PDF 생성' : '삽입'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {isSplitPanelOpen && (() => {
              const parsedN = parseInt(splitEveryNInput, 10);
              const validN = !isNaN(parsedN) && parsedN >= 1 && parsedN <= Math.max(1, pageOrder.length);
              const safeN = validN ? parsedN : 1;
              const chunkCount = Math.ceil(pageOrder.length / safeN);
              const prefix = splitFileNamePrefix.trim().replace(/\.pdf$/i, '') || '분할문서';
              return (
                <View
                  style={{
                    backgroundColor: '#FFFBEB',
                    borderWidth: 1,
                    borderColor: '#FDE68A',
                    borderRadius: 10,
                    padding: 10,
                    gap: 8,
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#92400E' }}>쪽 단위 분할:</Text>
                    <TextInput
                      style={{
                        backgroundColor: '#FFFFFF',
                        borderWidth: 1,
                        borderColor: validN ? '#FCD34D' : '#DC2626',
                        borderRadius: 6,
                        paddingHorizontal: 8,
                        paddingVertical: 4,
                        width: 56,
                        textAlign: 'center',
                        fontSize: 12,
                        color: '#0F172A',
                      }}
                      value={splitEveryNInput}
                      onChangeText={(v) => setSplitEveryNInput(v.replace(/[^0-9]/g, ''))}
                      keyboardType="numeric"
                      accessibilityLabel="분할 페이지 단위"
                    />
                    <TextInput
                      style={{
                        backgroundColor: '#FFFFFF',
                        borderWidth: 1,
                        borderColor: '#FCD34D',
                        borderRadius: 6,
                        paddingHorizontal: 8,
                        paddingVertical: 4,
                        minWidth: 140,
                        fontSize: 12,
                        color: '#0F172A',
                      }}
                      value={splitFileNamePrefix}
                      onChangeText={setSplitFileNamePrefix}
                      placeholder="출력 파일명 접두어"
                      accessibilityLabel="분할 출력 파일명"
                    />
                    <Text
                      style={{
                        fontSize: 11.5,
                        fontWeight: '700',
                        color: validN ? '#B45309' : '#DC2626',
                      }}
                    >
                      {validN
                        ? `${chunkCount}개 생성 · 각 최대 ${safeN}쪽 (예: ${prefix}_1.pdf)`
                        : `1~${pageOrder.length} 사이의 숫자를 입력하세요`}
                    </Text>
                    <TouchableOpacity
                      style={[
                        styles.toolBtn,
                        { backgroundColor: '#D97706', borderColor: '#D97706' },
                        (!validN || chunkCount < 2) && { opacity: 0.45 },
                      ]}
                      disabled={!validN || chunkCount < 2}
                      onPress={() => onSplitDocument(safeN, `${prefix}.pdf`)}
                    >
                      <Scissors size={14} color="#FFFFFF" />
                      <Text style={[styles.toolBtnText, { color: '#FFFFFF' }]}>
                        {chunkCount}개로 분할
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })()}
          </View>

          {/* Cards on a Table Grid View */}
          <ScrollView contentContainerStyle={styles.gridContent}>
            {pageOrder.map((pNum, index) => {
              const isSelected = selectedPages.includes(pNum);
              const isCurrent = pNum === currentPage;
              const rot = rotations[pNum] || 0;

              return (
                <View
                  key={pNum}
                  style={[
                    styles.pageCard,
                    isSelected && styles.pageCardSelected,
                    isCurrent && !isSelected && styles.pageCardCurrent,
                  ]}
                >
                  {/* Card Header (Checkbox + Page Number + Rotation Badge) */}
                  <View style={styles.cardHeader}>
                    <TouchableOpacity
                      style={styles.checkboxTouch}
                      onPress={() => toggleSelectPage(pNum)}
                    >
                      {isSelected ? (
                        <CheckSquare size={16} color="#2563EB" />
                      ) : (
                        <Square size={16} color="#94A3B8" />
                      )}
                      <Text style={styles.pageNumberBadge}>P.{pNum}</Text>
                    </TouchableOpacity>

                    {rot > 0 && (
                      <View style={styles.rotBadge}>
                        <RotateCw size={10} color="#7C3AED" />
                        <Text style={styles.rotBadgeText}>{rot}°</Text>
                      </View>
                    )}
                  </View>

                  {/* Thumbnail Preview (Rotated if specified) */}
                  <TouchableOpacity
                    style={styles.thumbnailWrap}
                    onPress={() => {
                      onSelectPage(pNum);
                      onClose();
                    }}
                  >
                    <View
                      style={[
                        styles.thumbnailInner,
                        { transform: [{ rotate: `${rot}deg` }] },
                      ]}
                    >
                      {pdfPageImages[pNum] ? (
                        <Image
                          source={{ uri: pdfPageImages[pNum] }}
                          style={styles.thumbnailImg}
                          resizeMode="contain"
                        />
                      ) : (
                        <View style={styles.blankPagePlaceholder}>
                          <View style={styles.placeholderLine} />
                          <View style={[styles.placeholderLine, { width: '60%' }]} />
                          <View style={[styles.placeholderLine, { width: '80%' }]} />
                        </View>
                      )}
                    </View>
                  </TouchableOpacity>

                  {/* Card Footer Quick Actions (Move Earlier, Move Later, Duplicate, Delete) */}
                  <View style={styles.cardFooterActions}>
                    <TouchableOpacity
                      style={[styles.cardActionBtn, index === 0 && { opacity: 0.3 }]}
                      disabled={index === 0}
                      onPress={() => handleMovePage(index, 'left')}
                    >
                      <ArrowLeft size={13} color="#475569" />
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[
                        styles.cardActionBtn,
                        index === pageOrder.length - 1 && { opacity: 0.3 },
                      ]}
                      disabled={index === pageOrder.length - 1}
                      onPress={() => handleMovePage(index, 'right')}
                    >
                      <ArrowRight size={13} color="#475569" />
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.cardActionBtn}
                      onPress={() => {
                        const cur = (rotations[pNum] || 0) + 90;
                        const next = { ...rotations, [pNum]: cur % 360 };
                        setRotations(next);
                        onUpdateRotations(next);
                      }}
                    >
                      <RotateCw size={13} color="#475569" />
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.cardActionBtn}
                      onPress={() => onDuplicatePage(pNum)}
                    >
                      <Copy size={13} color="#2563EB" />
                    </TouchableOpacity>

                    {pageOrder.length > 1 && (
                      <TouchableOpacity
                        style={styles.cardActionBtn}
                        onPress={() => onDeletePages([pNum])}
                      >
                        <Trash2 size={13} color="#DC2626" />
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              );
            })}
          </ScrollView>

          {/* Bottom Bar */}
          <View style={styles.bottomBar}>
            <Text style={styles.statusText}>
              총 {pageOrder.length}개 페이지 • {selectedPages.length}개 선택됨
            </Text>
            <TouchableOpacity style={styles.doneBtn} onPress={onClose}>
              <Check size={16} color="#FFFFFF" strokeWidth={2.5} />
              <Text style={styles.doneBtnText}>워크벤치 완료</Text>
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
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  workbenchContainer: {
    width: '100%',
    maxWidth: 960,
    height: '92%',
    backgroundColor: '#F8FAFC',
    borderRadius: 16,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.3,
    shadowRadius: 24,
    elevation: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 14,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  headerTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  iconBadge: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0F172A',
  },
  subtitle: {
    fontSize: 11.5,
    color: '#64748B',
    marginTop: 2,
  },
  closeBtn: {
    padding: 6,
  },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    gap: 6,
  },
  toolBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
  },
  deleteToolBtn: {
    backgroundColor: '#FEE2E2',
  },
  toolBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#334155',
  },
  divider: {
    width: 1,
    height: 18,
    backgroundColor: '#E2E8F0',
    marginHorizontal: 4,
  },
  gridContent: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    padding: 18,
    gap: 16,
    justifyContent: 'flex-start',
  },
  pageCard: {
    width: 165,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  pageCardSelected: {
    borderColor: '#2563EB',
    backgroundColor: '#F0F7FF',
    transform: [{ scale: 1.02 }],
  },
  pageCardCurrent: {
    borderColor: '#93C5FD',
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  checkboxTouch: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pageNumberBadge: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#1E293B',
  },
  rotBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: '#F3E8FF',
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 4,
  },
  rotBadgeText: {
    fontSize: 9.5,
    fontWeight: '700',
    color: '#7C3AED',
  },
  thumbnailWrap: {
    height: 180,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    padding: 8,
  },
  thumbnailInner: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbnailImg: {
    width: '100%',
    height: '100%',
    borderRadius: 4,
  },
  blankPagePlaceholder: {
    width: '85%',
    height: '85%',
    backgroundColor: '#FFFFFF',
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    padding: 10,
    justifyContent: 'center',
  },
  placeholderLine: {
    height: 4,
    backgroundColor: '#E2E8F0',
    borderRadius: 2,
    marginBottom: 6,
  },
  cardFooterActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    backgroundColor: '#FFFFFF',
  },
  cardActionBtn: {
    padding: 5,
    borderRadius: 6,
  },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  statusText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#64748B',
  },
  doneBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#2563EB',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
  },
  doneBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
});