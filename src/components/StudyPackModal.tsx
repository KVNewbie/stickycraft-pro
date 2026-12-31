import React, { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Image,
  StyleSheet,
  Platform,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { BookOpen, ChevronLeft, ChevronRight, Layers, Plus, Trash2, X, ExternalLink, Eye } from 'lucide-react-native';
import { Note, StudyPackItem } from '../types/note';
import { useNoteStore } from '../store/useNoteStore';
import {
  advanceStudyPackStep,
  buildStudyPackSequence,
  computeChapterProgressStats,
  computeStudyPackProgress,
  resolveStudyPackNoteTotalPages,
  resolveStudyPackPagePreviewText,
  summarizeErrorCauseDistribution,
  validateAndParsePdfPageRange,
} from '../utils/studyPackEngine';
import { useWebEscapeKey } from '../utils/useWebEscapeKey';
import { getEffectiveLockState } from '../utils/pdfSourceLink';

interface StudyPackModalProps {
  visible: boolean;
  onClose: () => void;
}

const LAST_PACK_STORAGE_KEY = '@studypack_last_selected_id_v1';

export const StudyPackModal: React.FC<StudyPackModalProps> = ({ visible, onClose }) => {
  const {
    notes,
    studyPacks,
    createStudyPack,
    updateStudyPack,
    deleteStudyPack,
    openPdfNoteAtPage,
    openEditNoteEditor,
  } = useNoteStore();

  useWebEscapeKey(visible, onClose);

  const [selectedPackId, setSelectedPackId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [draftItems, setDraftItems] = useState<Omit<StudyPackItem, 'id' | 'order'>[]>([]);
  const [pageRangeMap, setPageRangeMap] = useState<Record<string, { start: string; end: string }>>({});
  const [rangeErrorMap, setRangeErrorMap] = useState<Record<string, string>>({});
  const [thumbPickAnchorMap, setThumbPickAnchorMap] = useState<Record<string, number | null>>({});
  const [revealAnswerMask, setRevealAnswerMask] = useState(false);
  const [expandedErrorCategory, setExpandedErrorCategory] = useState<string | null>(null);
  const [deletedPackUndo, setDeletedPackUndo] = useState<{
    title: string;
    description?: string;
    boardId?: string;
    items: StudyPackItem[];
    currentIndex: number;
  } | null>(null);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    AsyncStorage.getItem(LAST_PACK_STORAGE_KEY)
      .then((savedId) => {
        if (!alive || !savedId) return;
        if (studyPacks.some((p) => p.id === savedId)) {
          setSelectedPackId(savedId);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [visible, studyPacks.length]);

  const selectPackAndPersist = (packId: string) => {
    setSelectedPackId(packId);
    setRevealAnswerMask(false);
    AsyncStorage.setItem(LAST_PACK_STORAGE_KEY, packId).catch(() => {});
  };

  const activeNotes = useMemo(
    () => (notes || []).filter((n) => n && !n.isDeleted && !n.isArchived),
    [notes]
  );

  const pdfNotes = useMemo(
    () =>
      activeNotes.filter(
        (n) => n.noteType === 'pdf' || (Array.isArray(n.pdfPages) && n.pdfPages.length > 0) || Boolean(n.pdfName)
      ),
    [activeNotes]
  );

  const memoNotes = useMemo(
    () => activeNotes.filter((n) => !pdfNotes.some((p) => p.id === n.id)),
    [activeNotes, pdfNotes]
  );

  const errorStats = useMemo(() => summarizeErrorCauseDistribution(activeNotes), [activeNotes]);

  const activePack = useMemo(
    () => studyPacks.find((p) => p.id === selectedPackId) || studyPacks[0] || null,
    [studyPacks, selectedPackId]
  );

  const packProgress = useMemo(
    () => (activePack ? computeStudyPackProgress(activePack, notes) : null),
    [activePack, notes]
  );

  const packSteps = useMemo(
    () => (activePack ? buildStudyPackSequence(activePack, notes) : []),
    [activePack, notes]
  );

  const handleAddPdfRangeToDraft = (pdfNote: Note) => {
    const maxPages = resolveStudyPackNoteTotalPages(pdfNote);
    const rng = pageRangeMap[pdfNote.id] || { start: '1', end: String(Math.min(maxPages, 3)) };
    const validated = validateAndParsePdfPageRange(rng.start, rng.end, maxPages);
    if (!validated.valid) {
      setRangeErrorMap((prev) => ({ ...prev, [pdfNote.id]: validated.error }));
      return;
    }
    setRangeErrorMap((prev) => {
      if (!prev[pdfNote.id]) return prev;
      const next = { ...prev };
      delete next[pdfNote.id];
      return next;
    });
    const { startPage, endPage } = validated;
    const stablePageIds = Array.isArray(pdfNote.pdfPages)
      ? pdfNote.pdfPages
          .slice(startPage - 1, endPage)
          .map((p) => p?.id)
          .filter((pid): pid is string => typeof pid === 'string' && pid.length > 0)
      : [];
    setDraftItems((prev) => [
      ...prev,
      {
        kind: 'pdf_range',
        noteId: pdfNote.id,
        title: `${(pdfNote.title || pdfNote.pdfName || 'PDF').trim()} (P.${startPage}~${endPage})`,
        startPage,
        endPage,
        ...(stablePageIds.length === endPage - startPage + 1 ? { pageIds: stablePageIds } : {}),
      },
    ]);
  };

  const handleAddNoteToDraft = (note: Note) => {
    setDraftItems((prev) => [
      ...prev,
      {
        kind: 'note',
        noteId: note.id,
        title: (note.title || '오답/요약 노트').trim(),
      },
    ]);
  };

  const handleCreatePack = () => {
    if (draftItems.length === 0) return;
    const created = createStudyPack({
      title: newTitle.trim() || `시험 범위 묶음 (${draftItems.length}건)`,
      items: draftItems,
    });
    selectPackAndPersist(created.id);
    setNewTitle('');
    setDraftItems([]);
    setIsCreating(false);
    setRevealAnswerMask(false);
  };

  const handleThumbSelectPage = (pdfNote: Note, pageNumber: number, maxPages: number) => {
    const anchor = thumbPickAnchorMap[pdfNote.id] ?? null;
    if (anchor === null) {
      setThumbPickAnchorMap((prev) => ({ ...prev, [pdfNote.id]: pageNumber }));
      setPageRangeMap((prev) => ({
        ...prev,
        [pdfNote.id]: { start: String(pageNumber), end: String(Math.min(maxPages, pageNumber)) },
      }));
    } else {
      const start = Math.min(anchor, pageNumber);
      const end = Math.max(anchor, pageNumber);
      setThumbPickAnchorMap((prev) => ({ ...prev, [pdfNote.id]: null }));
      setPageRangeMap((prev) => ({
        ...prev,
        [pdfNote.id]: { start: String(start), end: String(end) },
      }));
    }
    setRangeErrorMap((prev) => {
      if (!prev[pdfNote.id]) return prev;
      const next = { ...prev };
      delete next[pdfNote.id];
      return next;
    });
  };

  const handleOpenAnySourceNote = (targetNote: Note, pageNumber = 1) => {
    onClose();
    if (
      targetNote.noteType === 'pdf' ||
      (Array.isArray(targetNote.pdfPages) && targetNote.pdfPages.length > 0) ||
      Boolean(targetNote.pdfName)
    ) {
      openPdfNoteAtPage(targetNote, pageNumber);
    } else {
      openEditNoteEditor(targetNote);
    }
  };

  const handleStep = (dir: 'next' | 'prev') => {
    if (!activePack) return;
    const res = advanceStudyPackStep(activePack, notes, dir);
    updateStudyPack(activePack.id, {
      currentIndex: res.nextCurrentIndex,
      items: res.updatedItems,
    });
    setRevealAnswerMask(false);
  };

  const handleOpenCurrentSource = () => {
    const step = packProgress?.currentStep;
    if (!step || !step.note || step.isDeletedOrMissing) return;
    onClose();
    if (step.packItem.kind === 'pdf_range' || step.note.noteType === 'pdf' || step.note.pdfPages?.length) {
      openPdfNoteAtPage(step.note, step.pageNumber || 1);
    } else {
      openEditNoteEditor(step.note);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <TouchableOpacity
          testID="studypack-backdrop"
          style={StyleSheet.absoluteFill}
          activeOpacity={1}
          onPress={onClose}
          accessible={false}
        />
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
          <View style={styles.header}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Layers size={18} color="#2563EB" />
              <Text style={styles.headerTitle}>시험 범위 묶음 · 집중 학습 (146)</Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="새 시험 범위 묶음 만들기"
                style={[styles.newPackBtn, isCreating && styles.newPackBtnActive]}
                onPress={() => setIsCreating((v) => !v)}
              >
                <Plus size={14} color={isCreating ? '#FFFFFF' : '#1D4ED8'} />
                <Text style={[styles.newPackBtnText, isCreating && { color: '#FFFFFF' }]}>
                  {isCreating
                    ? '목록으로'
                    : draftItems.length > 0 || newTitle.trim().length > 0
                    ? '작성 이어서'
                    : '새 묶음'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={onClose} accessibilityRole="button" accessibilityLabel="시험 범위 묶음 닫기">
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>
          </View>

          <ScrollView style={{ maxHeight: 540 }} contentContainerStyle={{ gap: 12 }}>
            {isCreating ? (
              <View style={{ gap: 10 }}>
                <Text style={styles.sectionHeading}>1. 묶음 이름</Text>
                <TextInput
                  style={styles.textInput}
                  value={newTitle}
                  onChangeText={setNewTitle}
                  placeholder="예: 2026 중간고사 운영체제+알고리즘 범위"
                  placeholderTextColor="#94A3B8"
                  accessibilityLabel="시험 범위 묶음 이름"
                />

                <Text style={styles.sectionHeading}>2. PDF 범위 추가 ({pdfNotes.length}권)</Text>
                {pdfNotes.map((pn) => {
                  const maxP = resolveStudyPackNoteTotalPages(pn);
                  const curRng = pageRangeMap[pn.id] || {
                    start: '1',
                    end: String(Math.min(maxP, 3)),
                  };
                  const rangeErr = rangeErrorMap[pn.id];
                  const isPdfProtected = getEffectiveLockState(notes, pn).isProtected;
                  const safePdfLabel = isPdfProtected
                    ? '비밀번호로 보호된 PDF'
                    : pn.title || pn.pdfName || 'PDF';
                  return (
                    <View key={pn.id} style={{ gap: 4 }}>
                      <View style={styles.pickerRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.pickerTitle} numberOfLines={1}>
                            {isPdfProtected ? '🔒 ' : '📕 '}
                            {safePdfLabel} ({maxP}쪽)
                          </Text>
                        </View>
                        <TextInput
                          style={[
                            styles.pageNumInput,
                            rangeErr ? { borderColor: '#EF4444' } : null,
                          ]}
                          value={curRng.start}
                          keyboardType="numeric"
                          onChangeText={(v) => {
                            setPageRangeMap((prev) => ({
                              ...prev,
                              [pn.id]: { ...curRng, start: v },
                            }));
                            if (rangeErr) {
                              setRangeErrorMap((prev) => {
                                const next = { ...prev };
                                delete next[pn.id];
                                return next;
                              });
                            }
                          }}
                          accessibilityLabel={`${pn.title || 'PDF'} 시작 쪽`}
                        />
                        <Text style={{ fontSize: 12, color: '#64748B' }}>~</Text>
                        <TextInput
                          style={[
                            styles.pageNumInput,
                            rangeErr ? { borderColor: '#EF4444' } : null,
                          ]}
                          value={curRng.end}
                          keyboardType="numeric"
                          onChangeText={(v) => {
                            setPageRangeMap((prev) => ({
                              ...prev,
                              [pn.id]: { ...curRng, end: v },
                            }));
                            if (rangeErr) {
                              setRangeErrorMap((prev) => {
                                const next = { ...prev };
                                delete next[pn.id];
                                return next;
                              });
                            }
                          }}
                          accessibilityLabel={`${pn.title || 'PDF'} 끝 쪽`}
                        />
                        <TouchableOpacity
                          style={styles.addChipBtn}
                          onPress={() => handleAddPdfRangeToDraft(pn)}
                          accessibilityRole="button"
                          accessibilityLabel={`${pn.title || 'PDF'} 범위 추가`}
                        >
                          <Text style={styles.addChipBtnText}>+ 범위</Text>
                        </TouchableOpacity>
                      </View>
                      {rangeErr ? (
                        <Text
                          accessibilityRole="alert"
                          style={{ fontSize: 11, fontWeight: '700', color: '#DC2626', paddingLeft: 4 }}
                        >
                          ⚠️ {rangeErr}
                        </Text>
                      ) : null}
                      {/* 페이지 썸네일 범위 선택기 (탭하여 시작~끝 쪽 선택) */}
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={{ gap: 6, paddingVertical: 4 }}
                      >
                        {Array.from({ length: Math.min(20, maxP) }).map((_, pIdx) => {
                          const pNum = pIdx + 1;
                          const sNum = Number(curRng.start);
                          const eNum = Number(curRng.end);
                          const inSelectedRange =
                            !Number.isNaN(sNum) &&
                            !Number.isNaN(eNum) &&
                            pNum >= Math.min(sNum, eNum) &&
                            pNum <= Math.max(sNum, eNum);
                          const pageThumbUri = isPdfProtected ? undefined : pn.pdfPageImages?.[pNum];
                          const pageSnippet = isPdfProtected
                            ? '🔒 보호된 페이지'
                            : resolveStudyPackPagePreviewText(pn, pNum);
                          return (
                            <TouchableOpacity
                              key={`thumb_${pn.id}_${pNum}`}
                              testID={`studypack-page-thumb-${pn.id}-${pNum}`}
                              onPress={() => handleThumbSelectPage(pn, pNum, maxP)}
                              accessibilityRole="button"
                              accessibilityLabel={`${safePdfLabel} ${pNum}쪽 범위 선택`}
                              style={[
                                styles.pageThumbCard,
                                inSelectedRange && styles.pageThumbCardSelected,
                              ]}
                            >
                              {pageThumbUri ? (
                                <Image
                                  source={{ uri: pageThumbUri }}
                                  style={styles.pageThumbImg}
                                  resizeMode="cover"
                                />
                              ) : (
                                <Text style={styles.pageThumbSnippet} numberOfLines={2}>
                                  {pageSnippet}
                                </Text>
                              )}
                              <Text
                                style={[
                                  styles.pageThumbNum,
                                  inSelectedRange && { color: '#1D4ED8' },
                                ]}
                              >
                                P.{pNum}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </ScrollView>
                    </View>
                  );
                })}

                <Text style={styles.sectionHeading}>3. 오답/요약 노트 추가 ({memoNotes.length}개)</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ maxHeight: 42 }}>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {memoNotes.slice(0, 15).map((mn) => {
                      const isMemoProtected = getEffectiveLockState(notes, mn).isProtected;
                      const safeMemoTitle = isMemoProtected
                        ? '비밀번호로 보호된 메모'
                        : mn.title || '제목 없는 메모';
                      return (
                      <TouchableOpacity
                        key={mn.id}
                        style={styles.noteChip}
                        onPress={() => handleAddNoteToDraft(mn)}
                        accessibilityRole="button"
                        accessibilityLabel={`오답 노트 추가: ${safeMemoTitle}`}
                      >
                        <Text style={styles.noteChipText}>
                          + {isMemoProtected ? '🔒 ' : ''}{safeMemoTitle}
                        </Text>
                      </TouchableOpacity>
                      );
                    })}
                  </View>
                </ScrollView>

                {draftItems.length > 0 && (
                  <View style={styles.draftBox}>
                    <Text style={styles.sectionHeading}>
                      구성된 학습 순서 ({draftItems.length}건)
                    </Text>
                    {draftItems.map((it, idx) => {
                      const srcNote = notes.find((n) => n.id === it.noteId);
                      const isDraftProtected = srcNote
                        ? getEffectiveLockState(notes, srcNote).isProtected
                        : false;
                      const safeDraftTitle = isDraftProtected
                        ? `🔒 비밀번호로 보호된 자료${
                            it.kind === 'pdf_range' && it.startPage && it.endPage
                              ? ` (P.${it.startPage}~${it.endPage})`
                              : ''
                          }`
                        : it.title;
                      return (
                      <View key={`${it.noteId}_${idx}`} style={styles.draftItemRow}>
                        <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#0F172A', flex: 1 }}>
                          {idx + 1}. {safeDraftTitle}
                        </Text>
                        <TouchableOpacity
                          onPress={() =>
                            setDraftItems((prev) => prev.filter((_, i) => i !== idx))
                          }
                          accessibilityRole="button"
                          accessibilityLabel={`${safeDraftTitle} 초안에서 제거`}
                        >
                          <Trash2 size={13} color="#EF4444" />
                        </TouchableOpacity>
                      </View>
                      );
                    })}
                    <TouchableOpacity
                      style={styles.createConfirmBtn}
                      onPress={handleCreatePack}
                      accessibilityRole="button"
                      accessibilityLabel="시험 범위 묶음 저장하기"
                    >
                      <Text style={styles.createConfirmText}>✓ 시험 범위 묶음 저장</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            ) : (
              <>
                {studyPacks.length === 0 ? (
                  <View style={styles.emptyBox}>
                    <BookOpen size={28} color="#94A3B8" />
                    <Text style={{ fontSize: 13.5, fontWeight: '700', color: '#334155' }}>
                      저장된 시험 범위 묶음이 없습니다
                    </Text>
                    <Text style={{ fontSize: 11.5, color: '#64748B', textAlign: 'center' }}>
                      여러 PDF의 특정 쪽 범위와 오답 노트를 한 묶음으로 연결해 순서대로 복습하세요.
                    </Text>
                  </View>
                ) : (
                  <>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        {studyPacks.map((pack) => {
                          const isSel = activePack?.id === pack.id;
                          return (
                            <TouchableOpacity
                              key={pack.id}
                              style={[styles.packTab, isSel && styles.packTabActive]}
                              onPress={() => selectPackAndPersist(pack.id)}
                            >
                              <Text style={[styles.packTabText, isSel && { color: '#FFFFFF' }]}>
                                📚 {pack.title}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </ScrollView>

                    {deletedPackUndo && (
                      <View
                        accessibilityRole="alert"
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          backgroundColor: '#FFFBEB',
                          borderWidth: 1,
                          borderColor: '#FCD34D',
                          borderRadius: 8,
                          paddingHorizontal: 10,
                          paddingVertical: 6,
                        }}
                      >
                        <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#92400E', flex: 1 }}>
                          &apos;{deletedPackUndo.title}&apos;({deletedPackUndo.items.length}개 항목)을 삭제했습니다.
                        </Text>
                        <TouchableOpacity
                          onPress={() => {
                            const restored = createStudyPack({
                              title: deletedPackUndo.title,
                              description: deletedPackUndo.description,
                              boardId: deletedPackUndo.boardId,
                              items: deletedPackUndo.items.map(({ id: _id, order: _ord, ...rest }) => rest),
                            });
                            if (restored?.id) {
                              updateStudyPack(restored.id, {
                                items: deletedPackUndo.items,
                                currentIndex: deletedPackUndo.currentIndex,
                              });
                              selectPackAndPersist(restored.id);
                            }
                            setDeletedPackUndo(null);
                          }}
                          accessibilityRole="button"
                          accessibilityLabel="삭제한 시험 묶음 되돌리기"
                          style={{
                            backgroundColor: '#B45309',
                            paddingHorizontal: 9,
                            paddingVertical: 4,
                            borderRadius: 6,
                          }}
                        >
                          <Text style={{ fontSize: 11, fontWeight: '800', color: '#FFFFFF' }}>
                            되돌리기
                          </Text>
                        </TouchableOpacity>
                      </View>
                    )}

                    {activePack && packProgress && (
                      <View style={styles.playerCard}>
                        <View style={styles.playerHeader}>
                          <Text style={{ fontSize: 12.5, fontWeight: '800', color: '#1E293B', flex: 1 }}>
                            진행: {packProgress.currentStepIndex + 1} / {Math.max(1, packProgress.totalSteps)}단계 (항목 완료 {packProgress.completedItems}/{packProgress.totalItems})
                          </Text>
                          <TouchableOpacity
                            onPress={() => {
                              setDeletedPackUndo({
                                title: activePack.title,
                                description: activePack.description,
                                boardId: activePack.boardId,
                                items: activePack.items.map((it) => ({ ...it })),
                                currentIndex: activePack.currentIndex || 0,
                              });
                              deleteStudyPack(activePack.id);
                            }}
                            accessibilityRole="button"
                            accessibilityLabel={`이 시험 범위 묶음 삭제 (${activePack.items.length}개 항목)`}
                            style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}
                          >
                            <Trash2 size={14} color="#DC2626" />
                            <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#DC2626' }}>
                              삭제 ({activePack.items.length})
                            </Text>
                          </TouchableOpacity>
                        </View>

                        {packProgress.currentStep ? (() => {
                          const stepNote = packProgress.currentStep.note;
                          const isStepProtected = stepNote
                            ? getEffectiveLockState(notes, stepNote).isProtected
                            : false;
                          const isLastStep =
                            packProgress.currentStepIndex >= Math.max(0, packProgress.totalSteps - 1);
                          return (
                          <View style={styles.stepPreviewBox}>
                            <Text style={{ fontSize: 13.5, fontWeight: '800', color: '#0F172A' }}>
                              {isStepProtected ? '🔒 비밀번호로 보호된 자료' : packProgress.currentStep.label}
                            </Text>
                            {stepNote && !packProgress.currentStep.isDeletedOrMissing ? (
                              isStepProtected ? (
                                <View style={{ backgroundColor: '#FEF2F2', borderWidth: 1, borderColor: '#FECACA', padding: 12, borderRadius: 8 }}>
                                  <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#B91C1C' }}>
                                    🔒 잠긴 메모(또는 잠긴 PDF에서 파생된 자료)입니다. 원문 열기 후 PIN 확인이 필요합니다.
                                  </Text>
                                </View>
                              ) : (
                              <>
                                {packProgress.currentStep.packItem.kind === 'pdf_range' ? (
                                  <Text style={{ fontSize: 12, color: '#334155', lineHeight: 18 }}>
                                    {resolveStudyPackPagePreviewText(
                                      stepNote,
                                      packProgress.currentStep.pageNumber || 1
                                    )}
                                  </Text>
                                ) : (
                                  <View style={{ gap: 6 }}>
                                    <TouchableOpacity
                                      style={styles.maskToggleBtn}
                                      onPress={() => setRevealAnswerMask((r) => !r)}
                                      accessibilityRole="button"
                                      accessibilityLabel="오답 해설 가리개 토글"
                                    >
                                      <Eye size={13} color="#7C3AED" />
                                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#6D28D9' }}>
                                        {revealAnswerMask ? '풀이/해설 가리기' : '가려진 해설 확인하기'}
                                      </Text>
                                    </TouchableOpacity>
                                    {revealAnswerMask ? (
                                      <Text style={{ fontSize: 12, color: '#334155', lineHeight: 18 }}>
                                        {stepNote.content || '(메모 본문 없음)'}
                                      </Text>
                                    ) : (
                                      <View style={{ backgroundColor: '#E2E8F0', padding: 12, borderRadius: 8 }}>
                                        <Text style={{ fontSize: 11, fontWeight: '700', color: '#475569' }}>
                                          🫣 풀이 가리개 활성화됨 — 스스로 먼저 떠올린 뒤 위 버튼으로 확인하세요.
                                        </Text>
                                      </View>
                                    )}
                                  </View>
                                )}

                                {stepNote.pdfOutline &&
                                  stepNote.pdfOutline.length > 0 && (() => {
                                    const chStats = computeChapterProgressStats(stepNote);
                                    return (
                                      <Text style={{ fontSize: 10.5, fontWeight: '600', color: '#0F766E' }}>
                                        목차 진도: {chStats.done}/{chStats.total} 완료 ({chStats.percent}%)
                                      </Text>
                                    );
                                  })()}
                              </>
                              )
                            ) : (
                              <Text style={{ fontSize: 11.5, color: '#DC2626' }}>
                                원본 문서 또는 해당 쪽이 삭제되었거나 휴지통에 있습니다.
                              </Text>
                            )}

                            <View style={styles.playerControlsRow}>
                              <TouchableOpacity
                                style={styles.stepNavBtn}
                                onPress={() => handleStep('prev')}
                                accessibilityRole="button"
                                accessibilityLabel="이전 학습 자료"
                              >
                                <ChevronLeft size={14} color="#334155" />
                                <Text style={styles.stepNavText}>이전</Text>
                              </TouchableOpacity>

                              <TouchableOpacity
                                style={styles.openSourceBtn}
                                onPress={handleOpenCurrentSource}
                                accessibilityRole="button"
                                accessibilityLabel="원문 문서 해당 쪽 바로 열기"
                              >
                                <ExternalLink size={13} color="#FFFFFF" />
                                <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#FFFFFF' }}>
                                  원문 바로 열기
                                </Text>
                              </TouchableOpacity>

                              {packProgress.completedItems >= packProgress.totalItems &&
                              packProgress.totalItems > 0 &&
                              isLastStep ? (
                                <TouchableOpacity
                                  style={[styles.stepNavBtn, { backgroundColor: '#1D4ED8', borderColor: '#1D4ED8' }]}
                                  onPress={() => {
                                    updateStudyPack(activePack.id, {
                                      currentIndex: 0,
                                      items: activePack.items.map((it) => ({ ...it, completed: false })),
                                    });
                                    setRevealAnswerMask(false);
                                  }}
                                  accessibilityRole="button"
                                  accessibilityLabel="시험 묶음 처음부터 다시 학습"
                                >
                                  <Text style={[styles.stepNavText, { color: '#FFFFFF' }]}>다시 학습</Text>
                                </TouchableOpacity>
                              ) : (
                                <TouchableOpacity
                                  style={[
                                    styles.stepNavBtn,
                                    isLastStep && { backgroundColor: '#DCFCE7', borderColor: '#86EFAC' },
                                  ]}
                                  onPress={() => handleStep('next')}
                                  accessibilityRole="button"
                                  accessibilityLabel={isLastStep ? '시험 묶음 완료 처리' : '다음 학습 자료로 이동'}
                                >
                                  <Text style={[styles.stepNavText, isLastStep && { color: '#166534' }]}>
                                    {isLastStep ? '묶음 완료' : '다음 자료'}
                                  </Text>
                                  <ChevronRight size={14} color={isLastStep ? '#166534' : '#334155'} />
                                </TouchableOpacity>
                              )}
                            </View>
                            {packProgress.completedItems >= packProgress.totalItems &&
                              packProgress.totalItems > 0 && (
                                <View
                                  style={{
                                    backgroundColor: '#ECFDF5',
                                    borderWidth: 1,
                                    borderColor: '#86EFAC',
                                    borderRadius: 8,
                                    padding: 8,
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    gap: 8,
                                  }}
                                >
                                  <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#166534', flex: 1 }}>
                                    ✓ 모든 항목({packProgress.completedItems}/{packProgress.totalItems}) 학습 완료!
                                  </Text>
                                  <TouchableOpacity
                                    onPress={() => {
                                      setSelectedPackId(null);
                                      setRevealAnswerMask(false);
                                    }}
                                    accessibilityRole="button"
                                    accessibilityLabel="묶음 목록으로 돌아가기"
                                    style={{
                                      backgroundColor: '#FFFFFF',
                                      borderWidth: 1,
                                      borderColor: '#86EFAC',
                                      borderRadius: 6,
                                      paddingHorizontal: 8,
                                      paddingVertical: 4,
                                    }}
                                  >
                                    <Text style={{ fontSize: 11, fontWeight: '700', color: '#166534' }}>
                                      묶음 목록
                                    </Text>
                                  </TouchableOpacity>
                                </View>
                              )}
                            <TouchableOpacity
                              testID="studypack-toggle-step-done-btn"
                              style={{
                                alignSelf: 'flex-start',
                                paddingHorizontal: 9,
                                paddingVertical: 4,
                                borderRadius: 6,
                                backgroundColor: packProgress.currentStep.packItem.completed
                                  ? '#DCFCE7'
                                  : '#F1F5F9',
                                borderWidth: 1,
                                borderColor: packProgress.currentStep.packItem.completed
                                  ? '#86EFAC'
                                  : '#CBD5E1',
                              }}
                              onPress={() => {
                                const targetId = packProgress.currentStep!.packItem.id;
                                const nextItems = activePack.items.map((it) =>
                                  it.id === targetId
                                    ? {
                                        ...it,
                                        completed: !it.completed,
                                        lastStudiedAt: Date.now(),
                                      }
                                    : it
                                );
                                updateStudyPack(activePack.id, {
                                  items: nextItems,
                                  currentIndex: packProgress.currentStepIndex,
                                });
                              }}
                              accessibilityRole="button"
                              accessibilityLabel="현재 학습 항목 완료 상태 전환"
                            >
                              <Text
                                style={{
                                  fontSize: 11,
                                  fontWeight: '700',
                                  color: packProgress.currentStep.packItem.completed
                                    ? '#15803D'
                                    : '#475569',
                                }}
                              >
                                {packProgress.currentStep.packItem.completed
                                  ? '✓ 이 범위 학습 완료됨'
                                  : '○ 이 범위 학습 완료 표시'}
                              </Text>
                            </TouchableOpacity>
                          </View>
                          );
                        })() : null}

                        <View style={{ gap: 4, marginTop: 4 }}>
                          <Text style={{ fontSize: 11, fontWeight: '800', color: '#475569' }}>
                            포함된 전체 학습 항목 ({packSteps.length}단계)
                          </Text>
                          <ScrollView nestedScrollEnabled style={{ maxHeight: 220 }} contentContainerStyle={{ gap: 4 }}>
                            {packSteps.map((st) => {
                              const stProtected = st.note
                                ? getEffectiveLockState(notes, st.note).isProtected
                                : false;
                              return (
                                <TouchableOpacity
                                  key={`stp_${st.stepIndex}`}
                                  onPress={() => {
                                    updateStudyPack(activePack.id, { currentIndex: st.stepIndex });
                                    setRevealAnswerMask(false);
                                  }}
                                  style={[
                                    styles.stepListItem,
                                    st.stepIndex === packProgress.currentStepIndex && styles.stepListItemActive,
                                  ]}
                                >
                                  <Text style={{ fontSize: 11, fontWeight: '700', color: st.stepIndex === packProgress.currentStepIndex ? '#1D4ED8' : '#334155' }}>
                                    {st.stepIndex + 1}. {stProtected ? '🔒 보호된 자료' : st.label}
                                  </Text>
                                </TouchableOpacity>
                              );
                            })}
                          </ScrollView>
                        </View>
                      </View>
                    )}
                  </>
                )}

                {errorStats.length > 0 && (
                  <View style={styles.errorStatsBox} testID="studypack-error-stats">
                    <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#991B1B' }}>
                      📊 오답 원인별 통계 (탭하여 원인 메모 바로 열기)
                    </Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                      {errorStats.map((es) => {
                        const isCatOpen = expandedErrorCategory === es.category;
                        return (
                          <TouchableOpacity
                            key={es.category}
                            testID={`studypack-error-stat-${es.category}`}
                            style={[
                              styles.errorBadge,
                              isCatOpen && { backgroundColor: '#FEE2E2', borderColor: '#EF4444' },
                            ]}
                            onPress={() => {
                              if (es.noteIds.length === 1) {
                                const singleNote = activeNotes.find((n) => n.id === es.noteIds[0]);
                                if (singleNote) {
                                  handleOpenAnySourceNote(singleNote, singleNote.lastReadPage || 1);
                                  return;
                                }
                              }
                              setExpandedErrorCategory(isCatOpen ? null : es.category);
                            }}
                            accessibilityRole="button"
                            accessibilityLabel={`${es.label} ${es.count}건 원본 열기`}
                          >
                            <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#B91C1C' }}>
                              {es.label} {es.count}건 ↗
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                    {expandedErrorCategory && (() => {
                      const chosen = errorStats.find((e) => e.category === expandedErrorCategory);
                      if (!chosen) return null;
                      const linkedNotes = chosen.noteIds
                        .map((nid) => activeNotes.find((n) => n.id === nid))
                        .filter((n): n is Note => Boolean(n));
                      return (
                        <View style={{ gap: 4, marginTop: 4 }}>
                          {linkedNotes.map((ln) => {
                            const isErrNoteProtected = getEffectiveLockState(notes, ln).isProtected;
                            const safeErrTitle = isErrNoteProtected
                              ? '비밀번호로 보호된 오답 노트'
                              : ln.title || ln.pdfName || '제목 없는 오답 노트';
                            return (
                            <TouchableOpacity
                              key={`err_src_${ln.id}`}
                              testID={`studypack-error-note-${ln.id}`}
                              style={styles.errorSourceItem}
                              onPress={() => handleOpenAnySourceNote(ln, ln.lastReadPage || 1)}
                              accessibilityRole="button"
                              accessibilityLabel={`오답 원본 ${safeErrTitle} 바로 열기`}
                            >
                              <Text style={{ fontSize: 11, fontWeight: '700', color: '#7F1D1D', flex: 1 }} numberOfLines={1}>
                                {isErrNoteProtected ? '🔒 ' : '📄 '}
                                {safeErrTitle}
                              </Text>
                              <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#DC2626' }}>
                                바로 열기 ↗
                              </Text>
                            </TouchableOpacity>
                            );
                          })}
                        </View>
                      );
                    })()}
                  </View>
                )}
              </>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalCard: {
    width: '100%',
    maxWidth: 620,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 16,
    gap: 12,
    ...(Platform.OS === 'web' ? ({ boxShadow: '0 16px 40px rgba(0,0,0,0.22)' } as any) : { elevation: 12 }),
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    paddingBottom: 10,
  },
  headerTitle: { fontSize: 15.5, fontWeight: '800', color: '#0F172A' },
  newPackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 7,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#93C5FD',
  },
  newPackBtnActive: { backgroundColor: '#2563EB', borderColor: '#1D4ED8' },
  newPackBtnText: { fontSize: 11.5, fontWeight: '700', color: '#1D4ED8' },
  sectionHeading: { fontSize: 12, fontWeight: '800', color: '#334155' },
  textInput: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 12.5,
    color: '#0F172A',
  },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F8FAFC',
    padding: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  pickerTitle: { fontSize: 11.5, fontWeight: '700', color: '#1E293B' },
  pageNumInput: {
    width: 40,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 6,
    paddingVertical: 3,
    textAlign: 'center',
    fontSize: 11.5,
    backgroundColor: '#FFFFFF',
  },
  addChipBtn: {
    backgroundColor: '#2563EB',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 6,
  },
  addChipBtnText: { fontSize: 11, fontWeight: '700', color: '#FFFFFF' },
  noteChip: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  noteChipText: { fontSize: 11, fontWeight: '700', color: '#334155' },
  draftBox: {
    backgroundColor: '#F0FDF4',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#86EFAC',
    gap: 6,
  },
  draftItemRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  createConfirmBtn: {
    backgroundColor: '#059669',
    borderRadius: 8,
    paddingVertical: 9,
    alignItems: 'center',
    marginTop: 4,
  },
  createConfirmText: { fontSize: 12.5, fontWeight: '800', color: '#FFFFFF' },
  emptyBox: { alignItems: 'center', paddingVertical: 28, gap: 6 },
  packTab: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  packTabActive: { backgroundColor: '#2563EB', borderColor: '#1D4ED8' },
  packTabText: { fontSize: 11.5, fontWeight: '700', color: '#334155' },
  playerCard: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    gap: 10,
  },
  playerHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  stepPreviewBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 8,
  },
  maskToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: '#F5F3FF',
    borderWidth: 1,
    borderColor: '#DDD6FE',
  },
  playerControlsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginTop: 4 },
  stepNavBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 7,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  stepNavText: { fontSize: 11.5, fontWeight: '700', color: '#334155' },
  openSourceBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 7,
    backgroundColor: '#2563EB',
  },
  stepListItem: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  stepListItemActive: { backgroundColor: '#EFF6FF', borderColor: '#93C5FD' },
  errorStatsBox: {
    backgroundColor: '#FEF2F2',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#FCA5A5',
    gap: 6,
  },
  errorBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  pageThumbCard: {
    width: 72,
    height: 66,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
    padding: 4,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  pageThumbCardSelected: {
    borderWidth: 2,
    borderColor: '#2563EB',
    backgroundColor: '#EFF6FF',
  },
  pageThumbImg: {
    width: '100%',
    height: 40,
    borderRadius: 4,
  },
  pageThumbSnippet: {
    fontSize: 8.5,
    color: '#64748B',
    lineHeight: 11,
  },
  pageThumbNum: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#334155',
    textAlign: 'center',
  },
  errorSourceItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 7,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
});
