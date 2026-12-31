import { NoteManagementFeedback } from './src/components/NoteManagementActions';
import React, { useEffect, useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  Modal,
  AppState,
  Platform,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { BookOpen, ChevronUp, Clock, Compass, Pencil, X } from 'lucide-react-native';

import { useNoteStore } from './src/store/useNoteStore';
import { subscribeToCrossTabStorageChanges } from './src/utils/notePersistence';
import { initializeReminderNotificationHandler } from './src/utils/reminderNotifications';
import { getEffectiveLockState } from './src/utils/pdfSourceLink';
import { getNoteDisplayTitle, isOnboardingSampleNote } from './src/utils/unifiedSearch';
import { NOTE_TYPE_LABELS, UI_MESSAGES } from './src/constants/uiMessages';
import { useWebEscapeKey } from './src/utils/useWebEscapeKey';
import { Header } from './src/components/Header';
import { SearchBar } from './src/components/SearchBar';
import { FullSearchResultsView } from './src/components/FullSearchResultsView';
import { GridView } from './src/components/GridView';
import { CanvasView } from './src/components/CanvasView';
import { CalendarView } from './src/components/CalendarView';
import { CreateNoteBottomSheet } from './src/components/CreateNoteBottomSheet';
import { ColorNoteTextEditor } from './src/components/ColorNoteTextEditor';
import { ColorNoteChecklistEditor } from './src/components/ColorNoteChecklistEditor';
import { DocumentWorkspaceModal } from './src/components/DocumentWorkspaceModal';
import { ImageViewerModal } from './src/components/ImageViewerModal';
import { BackupSettingsModal } from './src/components/BackupSettingsModal';
import { WidgetStudioModal } from './src/components/WidgetStudioModal';
import { PinLockModal } from './src/components/PinLockModal';
import { TrashArchiveModal } from './src/components/TrashArchiveModal';
import { ReminderModal } from './src/components/ReminderModal';
import { StatusBarPinBanner } from './src/components/StatusBarPinBanner';
import { AlarmAlertModal } from './src/components/AlarmAlertModal';
import { PdfLinkIssueModal } from './src/components/PdfLinkIssueModal';
import { StudyPackModal } from './src/components/StudyPackModal';

export default function App() {
  const viewMode = useNoteStore((s) => s.viewMode);
  const isSearchOpen = useNoteStore((s) => s.isSearchOpen);
  const isFullSearchOpen = useNoteStore((s) => s.isFullSearchOpen);
  const isLoading = useNoteStore((s) => s.isLoading);
  const storageLoadError = useNoteStore((s) => s.storageLoadError);
  const storageSaveError = useNoteStore((s) => s.storageSaveError);
  const retryPersistNotes = useNoteStore((s) => s.retryPersistNotes);
  const clearStorageSaveError = useNoteStore((s) => s.clearStorageSaveError);
  const activeEditorType = useNoteStore((s) => s.activeEditorType);
  const selectedNoteForDedicatedEditor = useNoteStore((s) => s.selectedNoteForDedicatedEditor);
  const isReminderModalOpen = useNoteStore((s) => s.isReminderModalOpen);
  const reminderTargetNote = useNoteStore((s) => s.reminderTargetNote);
  const isTrashModalOpen = useNoteStore((s) => s.isTrashModalOpen);
  const trashModalInitialTab = useNoteStore((s) => s.trashModalInitialTab);
  const activeAlarmNote = useNoteStore((s) => s.activeAlarmNote);

  const loadInitialData = useNoteStore((s) => s.loadInitialData);
  const openCreateNoteSheet = useNoteStore((s) => s.openCreateNoteSheet);
  const openTextEditor = useNoteStore((s) => s.openColorNoteTextEditor);
  const openChecklistEditor = useNoteStore((s) => s.openColorNoteChecklistEditor);
  const openCanvasWorkspace = useNoteStore((s) => s.openCanvasWorkspace);
  const openPdfWorkspace = useNoteStore((s) => s.openPdfWorkspace);
  const notes = useNoteStore((s) => s.notes);
  const filters = useNoteStore((s) => s.filters);
  const uiPrefs = useNoteStore((s) => s.uiPrefs);
  const updateUiPrefs = useNoteStore((s) => s.updateUiPrefs);
  const recordRecentNoteType = useNoteStore((s) => s.recordRecentNoteType);
  const setPendingCalendarDate = useNoteStore((s) => s.setPendingCalendarDate);
  const closeDedicatedEditor = useNoteStore((s) => s.closeDedicatedEditor);
  const closeReminderModal = useNoteStore((s) => s.closeReminderModal);
  const closeTrashModal = useNoteStore((s) => s.closeTrashModal);
  const snoozeAlarm = useNoteStore((s) => s.snoozeAlarm);
  const dismissAlarm = useNoteStore((s) => s.dismissAlarm);
  const openEditNoteEditor = useNoteStore((s) => s.openEditNoteEditor);
  const checkPendingAlarms = useNoteStore((s) => s.checkPendingAlarms);
  const setIsSearchOpen = useNoteStore((s) => s.setIsSearchOpen);
  const isBackupModalOpen = useNoteStore((s) => s.isBackupModalOpen);
  const openBackupModal = useNoteStore((s) => s.openBackupModal);
  const closeBackupModal = useNoteStore((s) => s.closeBackupModal);
  const setIsBackupModalOpen = (open: boolean) => {
    if (open) openBackupModal();
    else closeBackupModal();
  };
  const [isStudyPackModalOpen, setIsStudyPackModalOpen] = useState(false);
  const [isTourModalOpen, setIsTourModalOpen] = useState(false);

  useWebEscapeKey(isTourModalOpen, () => setIsTourModalOpen(false), { priority: 20 });

  const onboardingSampleNotes = notes.filter(
    (n) => !n.isDeleted && isOnboardingSampleNote(n)
  );
  const hideOnboardingSamples = Boolean(uiPrefs?.hideOnboardingSamples);
  const recentType = uiPrefs?.recentNoteType;
  const showRecentTypeShortcut = recentType === 'checklist' || recentType === 'canvas';
  const isLiveSearchUnifiedActive =
    isSearchOpen && !isFullSearchOpen && Boolean(filters.searchQuery.trim());

  const handleOpenRecentNoteType = (type: 'checklist' | 'canvas') => {
    setPendingCalendarDate(null);
    recordRecentNoteType(type);
    if (type === 'checklist') {
      openChecklistEditor(null);
    } else {
      openCanvasWorkspace(null);
    }
  };

  // 데스크톱/웹 홈 단축키: Ctrl+K 또는 '/' -> 통합 검색 열기, Ctrl+N -> 새 메모 작성
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      const { isCreateNoteSheetOpen, isWidgetModalOpen, isLockModalOpen, activeImageModalUri } =
        useNoteStore.getState();
      if (
        activeEditorType ||
        isBackupModalOpen ||
        isReminderModalOpen ||
        isTrashModalOpen ||
        isFullSearchOpen ||
        isCreateNoteSheetOpen ||
        isStudyPackModalOpen ||
        isTourModalOpen ||
        isWidgetModalOpen ||
        isLockModalOpen ||
        activeImageModalUri
      ) {
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      const isTyping = tag === 'input' || tag === 'textarea' || (e.target as HTMLElement | null)?.isContentEditable;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsSearchOpen(!isSearchOpen);
        return;
      }
      if (!isTyping && e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setIsSearchOpen(true);
        return;
      }
      if (!isTyping && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setPendingCalendarDate(null);
        recordRecentNoteType('text');
        openTextEditor(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeEditorType,
    isBackupModalOpen,
    isReminderModalOpen,
    isTrashModalOpen,
    isFullSearchOpen,
    isSearchOpen,
    isStudyPackModalOpen,
    isTourModalOpen,
    setIsSearchOpen,
    setPendingCalendarDate,
    recordRecentNoteType,
    openTextEditor,
  ]);
  const editorExitRef = useRef<(() => void) | null>(null);
  const requestCloseEditor = () => {
    if (editorExitRef.current) {
      editorExitRef.current();
    } else {
      closeDedicatedEditor();
    }
  };

  useEffect(() => {
    let mounted = true;
    void initializeReminderNotificationHandler();
    loadInitialData().then(() => {
      if (mounted) checkPendingAlarms();
    });

    // 실행 중 주기적 점검 + 백그라운드에서 앱으로 복귀할 때 놓친 알람 즉시 점검
    const timer = setInterval(() => {
      checkPendingAlarms();
    }, 15000);

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        checkPendingAlarms();
      }
    });

    const unsubCrossTab = subscribeToCrossTabStorageChanges(() => {
      void useNoteStore.getState().syncFromStorage();
    });

    return () => {
      mounted = false;
      clearInterval(timer);
      appStateSub.remove();
      unsubCrossTab();
    };
  }, []);

  // 웹 브라우저 탭 제목(document.title)을 현재 화면과 동기화 (잠긴/보호된 메모 제목 마스킹)
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    let screenTitle = '홈';
    if (activeEditorType) {
      const activeNote = selectedNoteForDedicatedEditor
        ? notes.find((n) => n.id === selectedNoteForDedicatedEditor.id) ??
          selectedNoteForDedicatedEditor
        : null;
      const typeLabel =
        activeEditorType === 'pdf'
          ? 'PDF'
          : activeEditorType === 'checklist'
            ? '체크리스트'
            : activeEditorType === 'canvas'
              ? '캔버스'
              : '메모';
      if (activeNote) {
        const isProtected = getEffectiveLockState(notes, activeNote).isProtected;
        const displayTitle = isProtected
          ? '🔒 보호된 메모'
          : getNoteDisplayTitle(activeNote, '제목 없음');
        screenTitle = `${typeLabel}: ${displayTitle}`;
      } else {
        screenTitle = `새 ${typeLabel}`;
      }
    } else if (isFullSearchOpen) {
      screenTitle = '통합 검색';
    } else if (viewMode === 'calendar') {
      screenTitle = '달력';
    } else if (viewMode === 'canvas') {
      screenTitle = '캔버스';
    }
    document.title = `${screenTitle} · StickyCraft Pro`;
  }, [activeEditorType, selectedNoteForDedicatedEditor, isFullSearchOpen, viewMode, notes]);

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#D97706" />
        <Text style={styles.loadingText}>스티커 메모를 불러오는 중...</Text>
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
        <StatusBar style="dark" backgroundColor="#FFFFFF" />

        {isFullSearchOpen && <FullSearchResultsView />}

        <View style={isFullSearchOpen ? styles.hiddenLayer : styles.mainShell}>
          {/* Top Header */}
          <Header onOpenBackupModal={() => setIsBackupModalOpen(true)} />

          {/* ColorNote 상태표시줄 고정 알림 배너 */}
          <StatusBarPinBanner />
          <NoteManagementFeedback />

          {/* 그리드 이외의 보기(캔버스·달력)에서도 저장소 열기 오류를 즉시 복구할 수 있는 공통 배너 */}
          {storageLoadError && viewMode !== 'grid' && (
            <View
              accessibilityRole="alert"
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                backgroundColor: '#FEF2F2',
                borderBottomWidth: 1,
                borderBottomColor: '#FCA5A5',
                paddingHorizontal: 14,
                paddingVertical: 9,
              }}
            >
              <Text style={{ flex: 1, fontSize: 12, fontWeight: '700', color: '#991B1B' }}>
                {storageLoadError}
              </Text>
              <TouchableOpacity
                onPress={() => void loadInitialData()}
                accessibilityRole="button"
                accessibilityLabel="저장소 다시 불러오기"
                style={{
                  backgroundColor: '#DC2626',
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 7,
                }}
              >
                <Text style={{ color: '#FFFFFF', fontSize: 11.5, fontWeight: '800' }}>다시 불러오기</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setIsBackupModalOpen(true)}
                accessibilityRole="button"
                accessibilityLabel="백업에서 복원 열기"
                style={{
                  backgroundColor: '#FFFFFF',
                  borderWidth: 1,
                  borderColor: '#FCA5A5',
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 7,
                }}
              >
                <Text style={{ color: '#991B1B', fontSize: 11.5, fontWeight: '800' }}>백업 복원</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* 카드·보드·일정 저장 실패 시 모든 보기에서 재시도 가능한 전역 배너 */}
          {storageSaveError && (
            <View
              accessibilityRole="alert"
              accessibilityLiveRegion="assertive"
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 8,
                backgroundColor: '#FFFBEB',
                borderBottomWidth: 1,
                borderBottomColor: '#FCD34D',
                paddingHorizontal: 14,
                paddingVertical: 8,
              }}
            >
              <Text style={{ flex: 1, minWidth: 160, fontSize: 12, fontWeight: '700', color: '#92400E' }}>
                ⚠️ {storageSaveError}
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <TouchableOpacity
                  onPress={() => void retryPersistNotes()}
                  accessibilityRole="button"
                  accessibilityLabel="변경 사항 다시 저장"
                  style={{
                    backgroundColor: '#B45309',
                    paddingHorizontal: 10,
                    paddingVertical: 5,
                    borderRadius: 7,
                  }}
                >
                  <Text style={{ color: '#FFFFFF', fontSize: 11.5, fontWeight: '800' }}>다시 저장</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => clearStorageSaveError()}
                  accessibilityRole="button"
                  accessibilityLabel="저장 오류 안내 닫기"
                  style={{
                    backgroundColor: '#FFFFFF',
                    borderWidth: 1,
                    borderColor: '#FCD34D',
                    paddingHorizontal: 8,
                    paddingVertical: 5,
                    borderRadius: 7,
                  }}
                >
                  <Text style={{ color: '#92400E', fontSize: 11.5, fontWeight: '700' }}>닫기</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* Search & Filter Bar (Toggled — 검색어 입력 시 단일 통합 검색 결과 목록에 집중) */}
          {isSearchOpen && (
            <View style={isLiveSearchUnifiedActive ? styles.unifiedSearchShell : undefined}>
              <SearchBar />
            </View>
          )}

          {/* Main Content Area (3-Way View: Grid, 2D Free Canvas, or ColorNote Calendar) */}
          <View
            style={[
              styles.contentArea,
              isLiveSearchUnifiedActive && styles.hiddenLayer,
            ]}
          >
            {viewMode === 'grid' ? (
              <GridView onOpenTourModal={() => setIsTourModalOpen(true)} />
            ) : viewMode === 'canvas' ? (
              <CanvasView />
            ) : (
              <CalendarView />
            )}

            {/* 홈 화면 빠른 실행 바: 보조 버튼(최근 유형 · 시험 묶음 · PDF 열기) + 기본 버튼(메모 쓰기 / 유형 선택) */}
            <View style={styles.fabCluster}>
              {showRecentTypeShortcut && (
                <TouchableOpacity
                  style={styles.recentTypeFabBtn}
                  accessibilityRole="button"
                  accessibilityLabel={`최근 유형 ${NOTE_TYPE_LABELS[recentType]} 바로 만들기`}
                  onPress={() => handleOpenRecentNoteType(recentType)}
                  activeOpacity={0.85}
                >
                  <Clock size={15} color="#1D4ED8" />
                  <Text style={styles.recentTypeFabText}>
                    최근 · {NOTE_TYPE_LABELS[recentType]}
                  </Text>
                </TouchableOpacity>
              )}

              <TouchableOpacity
                style={styles.pdfSecondaryBtn}
                accessibilityRole="button"
                accessibilityLabel="시험 범위 묶음 열기"
                onPress={() => setIsStudyPackModalOpen(true)}
                activeOpacity={0.85}
              >
                <BookOpen size={17} color="#2563EB" />
                <Text style={[styles.pdfSecondaryText, { color: '#1D4ED8' }]}>시험 묶음</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.pdfSecondaryBtn}
                accessibilityRole="button"
                accessibilityLabel="PDF 열기"
                onPress={() => {
                  setPendingCalendarDate(null);
                  recordRecentNoteType('pdf');
                  openPdfWorkspace(null);
                }}
                activeOpacity={0.85}
              >
                <BookOpen size={17} color="#BE123C" />
                <Text style={styles.pdfSecondaryText}>PDF 열기</Text>
              </TouchableOpacity>

              <View style={styles.fab}>
                <TouchableOpacity
                  style={styles.quickWrite}
                  accessibilityRole="button"
                  accessibilityLabel="메모 쓰기"
                  onPress={() => {
                    setPendingCalendarDate(null);
                    recordRecentNoteType('text');
                    openTextEditor(null);
                  }}
                  activeOpacity={0.85}
                >
                  <Pencil size={18} color="#0F172A" />
                  <Text style={styles.fabText}>메모 쓰기</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.moreTypes}
                  accessibilityRole="button"
                  accessibilityLabel="다른 메모 유형 선택"
                  onPress={() => {
                    setPendingCalendarDate(null);
                    openCreateNoteSheet();
                  }}
                  activeOpacity={0.85}
                >
                  <ChevronUp size={20} color="#0F172A" />
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </View>

        {/* 앱 둘러보기 (온보딩 예시 메모 전용 진입 모달) */}
        {isTourModalOpen && (
          <Modal
            visible={isTourModalOpen}
            transparent
            animationType="fade"
            onRequestClose={() => setIsTourModalOpen(false)}
          >
            <View style={styles.tourOverlay}>
              <View style={styles.tourCard} accessibilityViewIsModal role="dialog" aria-modal={true}>
                <View style={styles.tourHeader}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Compass size={18} color="#B45309" />
                    <Text style={styles.tourTitle}>앱 둘러보기 · 예시 메모 ({onboardingSampleNotes.length})</Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => setIsTourModalOpen(false)}
                    accessibilityRole="button"
                    accessibilityLabel="앱 둘러보기 닫기"
                  >
                    <X size={18} color="#64748B" />
                  </TouchableOpacity>
                </View>

                <Text style={styles.tourDesc}>
                  기능 체험용 예시 메모를 한곳에서 열어보거나, 홈 목록·검색에서 깔끔하게 숨길 수 있습니다.
                </Text>

                <View style={styles.tourList}>
                  {onboardingSampleNotes.map((sample) => (
                    <TouchableOpacity
                      key={sample.id}
                      style={styles.tourItem}
                      onPress={() => {
                        setIsTourModalOpen(false);
                        openEditNoteEditor(sample);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`${getNoteDisplayTitle(sample)} 예시 메모 열기`}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={styles.tourItemTitle} numberOfLines={1}>
                          {getNoteDisplayTitle(sample)}
                        </Text>
                        <Text style={styles.tourItemSub} numberOfLines={1}>
                          {(sample.content || sample.checklist?.map((c) => c.text).join(' · ') || '예시 메모').replace(/\n/g, ' ')}
                        </Text>
                      </View>
                      <Text style={styles.tourItemAction}>열기</Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <TouchableOpacity
                  style={styles.tourToggleBtn}
                  onPress={() =>
                    updateUiPrefs({ hideOnboardingSamples: !hideOnboardingSamples })
                  }
                  accessibilityRole="button"
                  accessibilityLabel={
                    hideOnboardingSamples
                      ? UI_MESSAGES.ONBOARDING_SHOW_SAMPLES
                      : UI_MESSAGES.ONBOARDING_HIDE_SAMPLES
                  }
                >
                  <Text style={styles.tourToggleText}>
                    {hideOnboardingSamples
                      ? '홈 목록·검색에 예시 메모 다시 표시하기'
                      : '홈 목록·검색에서 예시 메모 숨기기 (둘러보기에서만 보기)'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </Modal>
        )}

        {/* 1:1 벤치마크 신규 메모 선택 바텀시트 (DrawNote & Notewise) */}
        <CreateNoteBottomSheet />

        {/* 1:1 벤치마크 전용 에디터들 (Android 시스템 뒤로 가기도 저장 flush 후 종료) */}
        {activeEditorType === 'text' && (
          <Modal visible={true} animationType="slide" onRequestClose={requestCloseEditor}>
            <ColorNoteTextEditor
              note={selectedNoteForDedicatedEditor}
              onClose={closeDedicatedEditor}
              exitRef={editorExitRef}
            />
          </Modal>
        )}

        {activeEditorType === 'checklist' && (
          <Modal visible={true} animationType="slide" onRequestClose={requestCloseEditor}>
            <ColorNoteChecklistEditor
              note={selectedNoteForDedicatedEditor}
              onClose={closeDedicatedEditor}
              exitRef={editorExitRef}
            />
          </Modal>
        )}

        {(activeEditorType === 'canvas' || activeEditorType === 'pdf') && (
          <Modal visible={true} animationType="slide" onRequestClose={requestCloseEditor}>
            <DocumentWorkspaceModal
              note={selectedNoteForDedicatedEditor}
              initialMode={activeEditorType}
              onClose={closeDedicatedEditor}
              exitRef={editorExitRef}
            />
          </Modal>
        )}

        {/* 보조 유틸리티 모달들 */}
        <ImageViewerModal />
        <BackupSettingsModal
          visible={isBackupModalOpen}
          onClose={() => setIsBackupModalOpen(false)}
        />
        <StudyPackModal
          visible={isStudyPackModalOpen}
          onClose={() => setIsStudyPackModalOpen(false)}
        />
        <WidgetStudioModal />
        <PinLockModal />
        <PdfLinkIssueModal />
        <TrashArchiveModal
          visible={isTrashModalOpen}
          initialTab={trashModalInitialTab}
          onClose={closeTrashModal}
        />
        <ReminderModal
          visible={isReminderModalOpen}
          note={reminderTargetNote}
          onClose={closeReminderModal}
        />
        <AlarmAlertModal
          note={activeAlarmNote}
          onDismiss={() => {
            if (activeAlarmNote) dismissAlarm(activeAlarmNote.id);
          }}
          onSnooze={(mins) => {
            if (activeAlarmNote) snoozeAlarm(activeAlarmNote.id, mins);
          }}
          onOpenNote={(note) => {
            dismissAlarm(note.id);
            openEditNoteEditor(note);
          }}
        />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  loadingContainer: {
    flex: 1,
    backgroundColor: '#FAF9F6',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  loadingText: {
    fontSize: 14,
    color: '#78716C',
    fontWeight: '600',
  },
  contentArea: {
    flex: 1,
    position: 'relative',
    backgroundColor: '#F8FAFC',
  },
  fabCluster: {
    position: 'absolute',
    bottom: 22,
    right: 16,
    left: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    flexWrap: 'wrap',
    gap: 10,
    zIndex: 999,
    pointerEvents: 'box-none',
  },
  pdfSecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 46,
    paddingHorizontal: 15,
    borderRadius: 26,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#FECDD3',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.14,
    shadowRadius: 8,
    elevation: 6,
  },
  pdfSecondaryText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#BE123C',
  },
  fab: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FDE047',
    borderRadius: 30,
    shadowColor: '#CA8A04',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 8,
    borderWidth: 1.5,
    borderColor: '#FEF08A',
  },
  fabText: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#0F172A',
  },
  quickWrite: {
    minHeight: 46,
    paddingLeft: 17,
    paddingRight: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  moreTypes: {
    width: 44,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderLeftWidth: 1,
    borderLeftColor: '#D5B934',
  },
  mainShell: {
    flex: 1,
  },
  hiddenLayer: {
    display: 'none',
  },
  unifiedSearchShell: {
    flex: 1,
  },
  recentTypeFabBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 42,
    paddingHorizontal: 12,
    borderRadius: 22,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  recentTypeFabText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  tourOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  tourCard: {
    width: '100%',
    maxWidth: 460,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 18,
    gap: 12,
  },
  tourHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  tourTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
  },
  tourDesc: {
    fontSize: 12.5,
    color: '#475569',
    lineHeight: 18,
  },
  tourList: {
    gap: 8,
  },
  tourItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  tourItemTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
  },
  tourItemSub: {
    fontSize: 11.5,
    color: '#64748B',
    marginTop: 2,
  },
  tourItemAction: {
    fontSize: 12,
    fontWeight: '800',
    color: '#B45309',
  },
  tourToggleBtn: {
    backgroundColor: '#0F172A',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  tourToggleText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
