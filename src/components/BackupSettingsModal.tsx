import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Alert,
  Platform,
} from 'react-native';
import {
  X,
  Database,
  Download,
  Upload,
  RotateCcw,
  Smartphone,
  Share2,
  FolderOpen,
  Clock,
  Check,
  Moon,
  Sparkles,
  ShieldCheck,
  Volume2,
  PenTool,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  Copy,
  RefreshCw,
} from 'lucide-react-native';
import {
  useNoteStore,
  BackupExportOptions,
  BackupImportOptions,
  MissingPdfAssetItem,
  PreparedCompleteBackupResult,
} from '../store/useNoteStore';
import {
  exportAndShareBackupFile,
  pickAndReadBackupFileWithStatus,
  pickPdfBinaryFile,
  getAutoBackupHistory,
  saveAutoBackupSnapshotNow,
  sanitizeNotesForBackup,
  BackupSnapshotMeta,
  ExternalBackupMeta,
  getLastExternalBackupMeta,
  recordExternalBackupMeta,
} from '../utils/autoBackup';
import {
  getReminderCapabilityInfo,
  requestReminderPermission,
  ReminderCapabilityInfo,
} from '../utils/reminderNotifications';
import {
  persistPdfBinary,
  collectPdfBinariesForNotes,
  collectSyncPdfBinariesForNotes,
} from '../utils/pdfEngine';
import { formatLocalDateTime } from '../utils/localDate';
import {
  inspectBackupPayload,
  inspectWorkspaceLinkHealth,
  BackupImpactPreview,
  computeBackupAssetSummary,
  LinkHealthIssue,
} from '../utils/backupInspector';
import {
  compareBackupPayloads,
  listBackupNoteRestoreCandidates,
  BackupComparisonReport,
  BackupNoteRestoreCandidate,
} from '../utils/backupDiff';
import { buildDeviceMigrationReport } from '../utils/schemaMigration';
import { copyTextToClipboard } from '../utils/textClipboard';
import { playWritingSoundPreview } from '../utils/writingSound';
import { triggerHaptic } from '../utils/haptics';
import { CanvasSnapStrength, LunarDisplayMode, NOTE_SCHEMA_VERSION } from '../types/note';
import { useWebEscapeKey } from '../utils/useWebEscapeKey';

interface BackupSettingsModalProps {
  visible: boolean;
  onClose: () => void;
}

export const BackupSettingsModal: React.FC<BackupSettingsModalProps> = ({
  visible,
  onClose,
}) => {
  const {
    notes,
    boards,
    widgets,
    canvasBoardStrokes,
    calendarDateStickers,
    smartBoards,
    flashcards,
    canvasNoteLinks,
    workspaceSession,
    canvasZones,
    exportAllData,
    inspectBackupExportScope,
    prepareCompleteProjectBackup,
    importAllData,
    restoreSingleNoteFromBackup,
    resetToMockData,
    relinkExcerptToPdf,
    detachBrokenSourceLink,
    lunarDisplayMode,
    setLunarDisplayMode,
    autoBackupEnabled,
    setAutoBackupEnabled,
    writingSoundEnabled,
    setWritingSoundEnabled,
    stylusOnlyMode,
    setStylusOnlyMode,
    hapticsEnabled,
    setHapticsEnabled,
    studyPacks,
    ocrGlossary,
    uiPrefs,
    updateUiPrefs,
    recordExternalBackupStatus,
    markLocalBackupSaved,
    penPrefs,
    updatePenEraserPrefsAction,
    setPenRadialHandednessAction,
  } = useNoteStore();

  const [jsonText, setJsonText] = useState('');
  const [copiedMsg, setCopiedMsg] = useState(false);
  const [copyFailedPayload, setCopyFailedPayload] = useState<{
    json: string;
    noteCount: number;
    missingPdfCount: number;
    recordExternal: boolean;
  } | null>(null);
  const [lastExportErrorMode, setLastExportErrorMode] = useState<'file' | 'text' | null>(null);
  const [autoBackups, setAutoBackups] = useState<BackupSnapshotMeta[]>([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedSingleRestoreId, setSelectedSingleRestoreId] = useState<string | null>(null);
  const [singleRestoreTargetBoardId, setSingleRestoreTargetBoardId] = useState<string>('all');
  const [standaloneDiffReport, setStandaloneDiffReport] = useState<BackupComparisonReport | null>(null);
  const [jsonValidationError, setJsonValidationError] = useState<string | null>(null);
  const [showMigrationChecklist, setShowMigrationChecklist] = useState(false);
  const [showAdvancedJson, setShowAdvancedJson] = useState(false);
  const [postRestoreChecklist, setPostRestoreChecklist] = useState<{
    sourceLabel: string;
    items: Array<{ id: string; label: string; detail: string; ok: boolean }>;
  } | null>(null);
  const [pendingRestore, setPendingRestore] = useState<BackupImpactPreview | null>(null);
  const [selectedRestoreBoards, setSelectedRestoreBoards] = useState<string[]>([]);
  const [restoreIncludeCalendarStickers, setRestoreIncludeCalendarStickers] = useState(false);
  const [restoreOverwriteStickerConflicts, setRestoreOverwriteStickerConflicts] = useState(false);
  const [restoreMode, setRestoreMode] = useState<'keep_existing' | 'overwrite' | 'full_replace'>('keep_existing');
  const [conflictResolutions, setConflictResolutions] = useState<Record<string, 'keep_existing' | 'overwrite'>>({});
  const [exportChoiceMode, setExportChoiceMode] = useState<'all' | 'boards'>('all');
  const [selectedExportBoards, setSelectedExportBoards] = useState<string[]>([]);
  const [exportIncludeCrossBoardLinks, setExportIncludeCrossBoardLinks] = useState(false);
  const [exportIncludeCalendarStickers, setExportIncludeCalendarStickers] = useState(false);
  const [pendingMissingPdfExport, setPendingMissingPdfExport] = useState<{
    mode: 'file' | 'text';
    result: PreparedCompleteBackupResult;
  } | null>(null);
  const [storedExcerptPreviewText, setStoredExcerptPreviewText] = useState<string | null>(null);
  const [selectedRelinkTargetByIssue, setSelectedRelinkTargetByIssue] = useState<Record<string, string>>({});
  const [lastExternalBackup, setLastExternalBackup] = useState<ExternalBackupMeta | null>(null);
  const [reminderPermFeedback, setReminderPermFeedback] = useState<string>('');
  const [reminderCapability, setReminderCapability] = useState<ReminderCapabilityInfo>(() =>
    getReminderCapabilityInfo()
  );
  const contentScrollRef = useRef<ScrollView>(null);
  const backupFileSectionY = useRef(0);
  const exportingBackupRef = useRef(false);
  const [isExportingBackup, setIsExportingBackup] = useState(false);

  useEffect(() => {
    if (visible) {
      loadBackupHistory();
      setReminderCapability(getReminderCapabilityInfo());
      setReminderPermFeedback('');
      setPendingRestore(null);
      setPostRestoreChecklist(null);
      setSelectedRestoreBoards([]);
      setRestoreIncludeCalendarStickers(false);
      setRestoreOverwriteStickerConflicts(false);
      setRestoreMode('keep_existing');
      setConflictResolutions({});
      setPendingMissingPdfExport(null);
      setStoredExcerptPreviewText(null);
      setStandaloneDiffReport(null);
      setJsonValidationError(null);
      setCopyFailedPayload(null);
      setLastExportErrorMode(null);
      setErrorMsg(null);
    }
  }, [visible]);

  const currentExportOptions = useMemo<BackupExportOptions>(
    () => ({
      boardIds: selectedExportBoards.length > 0 ? selectedExportBoards : undefined,
      includeCrossBoardLinks: exportIncludeCrossBoardLinks,
      includeCalendarStickers:
        selectedExportBoards.length > 0 ? exportIncludeCalendarStickers : undefined,
    }),
    [selectedExportBoards, exportIncludeCrossBoardLinks, exportIncludeCalendarStickers]
  );

  const exportScopePreview = useMemo(() => {
    if (typeof inspectBackupExportScope !== 'function') return null;
    return inspectBackupExportScope(currentExportOptions);
  }, [
    inspectBackupExportScope,
    currentExportOptions,
    notes,
    boards,
    calendarDateStickers,
  ]);

  const preSaveExportCheck = useMemo(() => {
    const boardFilter =
      selectedExportBoards.length > 0 ? new Set(selectedExportBoards) : null;
    const scopedNotes = boardFilter
      ? notes.filter((n) => boardFilter.has(n.boardId || 'all'))
      : notes;
    const syncBins = collectSyncPdfBinariesForNotes(scopedNotes);
    const assets = computeBackupAssetSummary(scopedNotes, syncBins, flashcards);
    const linkHealth = inspectWorkspaceLinkHealth(scopedNotes, boards, syncBins);
    const crossBoardLinks = exportScopePreview?.crossBoardLinks || [];
    return {
      scopedNotesCount: scopedNotes.length,
      assets,
      linkHealth,
      crossBoardLinks,
    };
  }, [notes, boards, flashcards, selectedExportBoards, exportScopePreview]);

  const pendingRestoreCandidates = useMemo<BackupNoteRestoreCandidate[]>(() => {
    if (!pendingRestore?.rawJson) return [];
    const res = listBackupNoteRestoreCandidates(pendingRestore.rawJson, notes, boards);
    return res.ok ? res.candidates : [];
  }, [pendingRestore?.rawJson, notes, boards]);

  const pendingRestoreConflicts = useMemo(
    () => pendingRestoreCandidates.filter((c) => c.statusInCurrent === 'modified_in_current'),
    [pendingRestoreCandidates]
  );

  const pendingRestoreDiff = useMemo<BackupComparisonReport | null>(() => {
    if (!pendingRestore?.rawJson) return null;
    const res = compareBackupPayloads(pendingRestore.rawJson, notes);
    return res.ok ? res : null;
  }, [pendingRestore?.rawJson, notes]);

  const migrationReport = useMemo(() => {
    if (!showMigrationChecklist) return null;
    return buildDeviceMigrationReport(
      notes,
      boards,
      collectSyncPdfBinariesForNotes(notes),
      studyPacks,
      ocrGlossary
    );
  }, [showMigrationChecklist, notes, boards, studyPacks, ocrGlossary]);

  const buildPostRestoreChecklist = (sourceLabel: string) => {
    const live = useNoteStore.getState();
    const rep = buildDeviceMigrationReport(
      live.notes,
      live.boards,
      collectSyncPdfBinariesForNotes(live.notes),
      live.studyPacks,
      live.ocrGlossary
    );
    const activeRemCount = live.notes.filter(
      (n) => !n.isDeleted && n.reminder && !n.reminder.isCompleted
    ).length;
    setPostRestoreChecklist({
      sourceLabel,
      items: [
        {
          id: 'post_notes',
          label: '메모 · 보드 반영',
          detail: `활성 메모 ${rep.activeNoteCount}개 · 보드 ${rep.boardCount}개`,
          ok: true,
        },
        {
          id: 'post_assets',
          label: 'PDF 원본 · 첨부 자산 상태',
          detail:
            rep.missingPdfBinaryCount === 0
              ? `PDF 원본 ${rep.embeddedPdfBinaryCount}건 정상 연결됨`
              : `PDF 원본 누락 ${rep.missingPdfBinaryCount}건 — 아래 '자료 연결 상태 점검'에서 재연결 가능`,
          ok: rep.missingPdfBinaryCount === 0,
        },
        {
          id: 'post_schedule',
          label: '일정 · 리마인더 · 잠금 PIN',
          detail: `리마인더 ${activeRemCount}건 · ${
            live.masterPin ? '로컬 마스터 PIN 유지됨' : '마스터 PIN 미설정'
          }`,
          ok: true,
        },
      ],
    });
  };

  const handleRestoreSingleNoteOnly = async (candidate: BackupNoteRestoreCandidate) => {
    if (!pendingRestore?.rawJson) return;
    setIsRestoring(true);
    try {
      const targetBoard = candidate.boardExists
        ? candidate.boardId
        : singleRestoreTargetBoardId || 'all';
      const res = await restoreSingleNoteFromBackup(pendingRestore.rawJson, candidate.id, {
        targetBoardId: targetBoard,
      });
      if (res.ok) {
        const srcLabel = pendingRestore.sourceLabel;
        setPendingRestore(null);
        setSelectedSingleRestoreId(null);
        buildPostRestoreChecklist(`${srcLabel} (단일 문서)`);
        showStatus(`✓ '${candidate.title}' 문서 1건만 복구했습니다 (다른 메모 유지)`);
      } else {
        showError(res.error || '선택한 문서를 복원하지 못했습니다.');
      }
    } finally {
      setIsRestoring(false);
    }
  };

  const loadBackupHistory = async () => {
    const [list, extMeta] = await Promise.all([
      getAutoBackupHistory(),
      getLastExternalBackupMeta(),
    ]);
    setAutoBackups(list);
    setLastExternalBackup(extMeta);
    if (
      list[0]?.timestamp &&
      typeof markLocalBackupSaved === 'function' &&
      (!uiPrefs?.lastLocalBackupAt || list[0].timestamp > uiPrefs.lastLocalBackupAt)
    ) {
      markLocalBackupSaved(list[0].timestamp);
    }
  };

  const showStatus = (msg: string) => {
    setErrorMsg(null);
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg(null), 3200);
  };

  const showError = (msg: string) => {
    setStatusMsg(null);
    setErrorMsg(msg);
    setTimeout(() => setErrorMsg(null), 4000);
  };

  // 복원 전 백업 시점 & 현재 메모 영향도 미리보기 열기
  const openRestorePreview = (
    rawJson: string,
    options: {
      sourceLabel: string;
      fallbackDateLabel?: string;
      fallbackTimestamp?: number;
      selectedBoardIds?: string[];
    }
  ) => {
    if (restoring.current) return;
    const inspected = inspectBackupPayload(rawJson, notes, {
      ...options,
      currentCalendarStickers: calendarDateStickers,
      mergeSelectedBoardsOnly:
        Array.isArray(options.selectedBoardIds) && options.selectedBoardIds.length > 0,
    });
    if (!inspected.ok) {
      if (options.sourceLabel === '붙여넣은 JSON 텍스트') {
        setStandaloneDiffReport(null);
        setJsonValidationError(inspected.error);
      }
      showError(inspected.error);
      return;
    }
    setErrorMsg(null);
    setPostRestoreChecklist(null);
    setSelectedRestoreBoards(options.selectedBoardIds || []);
    setRestoreIncludeCalendarStickers(false);
    setRestoreOverwriteStickerConflicts(false);
    setRestoreMode('keep_existing');
    setConflictResolutions({});
    setPendingRestore(inspected.preview);
    contentScrollRef.current?.scrollTo({ y: 0, animated: true });
  };

  const toggleRestoreBoardFilter = (boardId: string) => {
    if (!pendingRestore) return;
    const nextBoardIds = selectedRestoreBoards.includes(boardId)
      ? selectedRestoreBoards.filter((id) => id !== boardId)
      : [...selectedRestoreBoards, boardId];
    const inspected = inspectBackupPayload(pendingRestore.rawJson, notes, {
      sourceLabel: pendingRestore.sourceLabel,
      fallbackDateLabel: pendingRestore.savedAtLabel,
      fallbackTimestamp: pendingRestore.savedAtTimestamp || undefined,
      currentCalendarStickers: calendarDateStickers,
      selectedBoardIds: nextBoardIds,
      mergeSelectedBoardsOnly: nextBoardIds.length > 0,
    });
    if (inspected.ok) {
      setSelectedRestoreBoards(nextBoardIds);
      if (nextBoardIds.length === 0) {
        setRestoreIncludeCalendarStickers(false);
        setRestoreOverwriteStickerConflicts(false);
      }
      setPendingRestore(inspected.preview);
    }
  };

  const restoring = useRef(false);
  const [isRestoring, setIsRestoring] = useState(false);

  useWebEscapeKey(
    visible,
    () => {
      if (!restoring.current) onClose();
    },
    {
      disabled: isRestoring,
      restoreFocusSelectors: ['[aria-label="설정 및 백업 열기"]'],
    }
  );

  const handleConfirmPendingRestore = async () => {
    if (!pendingRestore || restoring.current) return;
    restoring.current = true;
    setIsRestoring(true);
    setErrorMsg(null);
    try {
      let restoreOptions: BackupImportOptions | undefined;
      const scopedCandidates =
        selectedRestoreBoards.length > 0
          ? pendingRestoreCandidates.filter((c) => selectedRestoreBoards.includes(c.boardId))
          : pendingRestoreCandidates;

      if (restoreMode === 'full_replace') {
        restoreOptions =
          selectedRestoreBoards.length > 0
            ? {
                selectedBoardIds: selectedRestoreBoards,
                mergeSelectedBoardsOnly: true,
                includeCalendarStickers: restoreIncludeCalendarStickers,
                overwriteCalendarStickerConflicts: restoreOverwriteStickerConflicts,
              }
            : undefined;
      } else if (restoreMode === 'overwrite') {
        if (selectedRestoreBoards.length > 0) {
          restoreOptions = {
            selectedBoardIds: selectedRestoreBoards,
            mergeSelectedBoardsOnly: true,
            includeCalendarStickers: restoreIncludeCalendarStickers,
            overwriteCalendarStickerConflicts: restoreOverwriteStickerConflicts,
          };
        } else {
          restoreOptions = {
            selectedNoteIds: scopedCandidates.map((c) => c.id),
            mergeSelectedNotesOnly: true,
          };
        }
      } else {
        // 기본값: keep_existing (충돌 메모는 기존 유지, 개별 '백업으로 덮어쓰기' 지정 시 해당 ID만 포함)
        const allowedNoteIds = scopedCandidates
          .filter(
            (c) =>
              c.statusInCurrent !== 'modified_in_current' ||
              conflictResolutions[c.id] === 'overwrite'
          )
          .map((c) => c.id);

        if (allowedNoteIds.length === 0) {
          setPendingRestore(null);
          showStatus('모든 충돌 메모가 기존 유지로 선택되어 기존 작업을 그대로 유지했습니다.');
          return;
        }
        restoreOptions = {
          selectedNoteIds: allowedNoteIds,
          mergeSelectedNotesOnly: true,
          ...(selectedRestoreBoards.length > 0
            ? {
                includeCalendarStickers: restoreIncludeCalendarStickers,
                overwriteCalendarStickerConflicts: restoreOverwriteStickerConflicts,
              }
            : {}),
        };
      }

      if (!(await importAllData(pendingRestore.rawJson, restoreOptions))) {
        showError('현재 상태를 안전하게 보관하거나 백업을 저장하지 못했습니다. 저장 공간을 확인하고 다시 시도하세요.');
        return;
      }
      const restoredLabel = pendingRestore.savedAtLabel;
      const isSelectiveBoards =
        selectedRestoreBoards.length > 0 &&
        selectedRestoreBoards.length < pendingRestore.boardCount;
      const appliedCount = Array.isArray(restoreOptions?.selectedNoteIds)
        ? restoreOptions.selectedNoteIds.length
        : pendingRestore.totalNotes;
      const sourceLabel = pendingRestore.sourceLabel;
      const addCnt = pendingRestore.addedCount;
      const overwriteCnt = pendingRestore.overwrittenCount;
      const retainedCnt = pendingRestore.retainedCount;
      setPendingRestore(null);
      setSelectedRestoreBoards([]);
      setRestoreIncludeCalendarStickers(false);
      setRestoreOverwriteStickerConflicts(false);
      setRestoreMode('keep_existing');
      setConflictResolutions({});
      await loadBackupHistory();
      buildPostRestoreChecklist(sourceLabel);
      showStatus(
        isSelectiveBoards
          ? `✓ ${restoredLabel} 백업에서 선택한 ${selectedRestoreBoards.length}개 보드(대상 ${appliedCount}개 메모)를 복원했습니다.`
          : `✓ ${restoredLabel} 백업(적용 ${appliedCount}개 · 신규 ${addCnt} / 교체 ${overwriteCnt} / 유지 ${retainedCnt})으로 복원했습니다.`
      );
    } finally {
      restoring.current = false;
      setIsRestoring(false);
    }
  };

  const executePreparedExport = async (
    mode: 'file' | 'text',
    dataStr: string,
    missingOriginalCount = 0,
    noteCount = exportScopePreview?.exportedNoteCount ?? notes.length,
    recordExternal = true
  ) => {
    const partialTag =
      missingOriginalCount > 0 ? ` (누락된 PDF 원본 ${missingOriginalCount}개 제외 부분 백업)` : '';
    const hasAssets = missingOriginalCount === 0;
    if (mode === 'file') {
      const success = await exportAndShareBackupFile(dataStr);
      if (success) {
        setLastExportErrorMode(null);
        const meta = await recordExternalBackupMeta({
          mode: 'file',
          noteCount,
          missingPdfCount: missingOriginalCount,
          hasAssets,
        });
        setLastExternalBackup(meta);
        recordExternalBackupStatus?.(hasAssets);
        showStatus(
          missingOriginalCount > 0
            ? `✓ 부분 백업 파일이 준비/공유되었습니다${partialTag}`
            : '✓ 첨부파일(PDF 원본·사진·녹음)이 포함된 완전 백업 파일이 준비/공유되었습니다!'
        );
      } else {
        setLastExportErrorMode('file');
        showError('백업 파일을 저장하거나 공유하지 못했습니다. 다시 시도하거나 고급 JSON 복사를 이용해 주세요.');
      }
    } else {
      setJsonText(dataStr);
      setStandaloneDiffReport(null);
      setJsonValidationError(null);
      const copied = await copyTextToClipboard(dataStr);
      if (copied) {
        if (recordExternal) {
          const meta = await recordExternalBackupMeta({
            mode: 'text',
            noteCount,
            missingPdfCount: missingOriginalCount,
            hasAssets,
          });
          setLastExternalBackup(meta);
          recordExternalBackupStatus?.(hasAssets);
        }
        setCopyFailedPayload(null);
        setLastExportErrorMode(null);
        setCopiedMsg(true);
        setTimeout(() => setCopiedMsg(false), 3000);
        if (missingOriginalCount > 0) {
          showStatus(`✓ 부분 백업 JSON이 복사되었습니다${partialTag}`);
        }
      } else {
        setCopyFailedPayload({ json: dataStr, noteCount, missingPdfCount: missingOriginalCount, recordExternal });
        setLastExportErrorMode('text');
        showStatus(`✓ JSON 데이터가 생성되었으나 클립보드 복사에 실패했습니다. 다시 시도를 눌러 주세요.${partialTag}`);
      }
    }
  };

  const runBackupPreparationAndExport = async (mode: 'file' | 'text') => {
    if (exportingBackupRef.current) return;
    exportingBackupRef.current = true;
    setIsExportingBackup(true);
    try {
      const prepareFn = useNoteStore.getState().prepareCompleteProjectBackup;
      if (typeof prepareFn === 'function') {
        const prepared = await prepareFn(currentExportOptions);
        if (prepared.missingDocIds.length > 0) {
          setPendingMissingPdfExport({ mode, result: prepared });
          return;
        }
        setPendingMissingPdfExport(null);
        await executePreparedExport(mode, prepared.json, 0);
        return;
      }
      const exportFn = useNoteStore.getState().exportCompleteProjectBackup;
      const dataStr = exportFn
        ? await exportFn(currentExportOptions)
        : exportAllData(currentExportOptions);
      await executePreparedExport(mode, dataStr, 0);
    } catch {
      setLastExportErrorMode(mode);
      showError('백업을 준비하거나 내보내지 못했습니다. 다시 시도해 주세요.');
    } finally {
      exportingBackupRef.current = false;
      setIsExportingBackup(false);
    }
  };

  const handleSaveLocalSnapshotNow = async () => {
    try {
      const { binaries: collectedPdfBinaries } = await collectPdfBinariesForNotes(notes);
      await saveAutoBackupSnapshotNow(
        {
          schemaVersion: NOTE_SCHEMA_VERSION,
          notes: sanitizeNotesForBackup(notes),
          boards,
          widgets,
          canvasBoardStrokes,
          calendarStickers: calendarDateStickers,
          lunarDisplayMode,
          pdfBinaries: collectedPdfBinaries,
          smartBoards: (smartBoards || []).filter((sb) => !sb.isBuiltIn),
          flashcards,
          canvasNoteLinks,
          workspaceSession: workspaceSession || undefined,
          studyPacks,
          ocrGlossary,
          canvasZones,
        },
        true
      );
      const ts = Date.now();
      markLocalBackupSaved?.(ts);
      await loadBackupHistory();
      showStatus('✓ 현재 작업공간을 로컬 자동 백업 스냅샷으로 저장했습니다.');
    } catch {
      showError('로컬 스냅샷을 저장하지 못했습니다. 저장 공간을 확인한 뒤 다시 시도해 주세요.');
    }
  };

  const handleCopyCurrentDataSafeCopy = async () => {
    const json = exportAllData();
    setJsonText(json);
    const ok = await copyTextToClipboard(json);
    if (ok) {
      setCopyFailedPayload(null);
      setCopiedMsg(true);
      setTimeout(() => setCopiedMsg(false), 3000);
      showStatus('✓ 현재 전체 데이터를 클립보드 안전 사본으로 복사했습니다.');
    } else {
      setCopyFailedPayload({ json, noteCount: notes.length, missingPdfCount: 0, recordExternal: false });
      showError('클립보드 복사에 실패했습니다. 아래 복사 다시 시도를 눌러 주세요.');
    }
  };

  const handleRelinkMissingPdf = async (item: MissingPdfAssetItem) => {
    const picked = await pickPdfBinaryFile();
    if (!picked) return;
    const persisted = await persistPdfBinary(item.docId, picked.bytes);
    if (!persisted) {
      showError(
        `'${item.pdfName}' 원본을 메모리에 불러왔지만 영구 저장소에 쓰지 못해 이번 세션에서만 열립니다. 저장 공간이나 브라우저 권한을 확인하세요.`
      );
      return;
    }
    const prepareFn = useNoteStore.getState().prepareCompleteProjectBackup;
    if (typeof prepareFn === 'function') {
      const rechecked = await prepareFn(currentExportOptions);
      if (rechecked.missingDocIds.length === 0) {
        const mode = pendingMissingPdfExport?.mode || 'file';
        setPendingMissingPdfExport(null);
        showStatus(`✓ '${item.pdfName}' 원본을 다시 연결했습니다. 백업을 계속 저장할 수 있습니다.`);
        await executePreparedExport(mode, rechecked.json, 0);
      } else {
        setPendingMissingPdfExport((prev) =>
          prev ? { ...prev, result: rechecked } : { mode: 'file', result: rechecked }
        );
        showStatus(
          `✓ '${item.pdfName}' 원본을 연결했습니다. 남은 누락 PDF: ${rechecked.missingDocIds.length}개`
        );
      }
    }
  };

  const handleProceedPartialBackup = async () => {
    if (!pendingMissingPdfExport) return;
    const { mode, result } = pendingMissingPdfExport;
    setPendingMissingPdfExport(null);
    await executePreparedExport(mode, result.json, result.missingDocIds.length);
  };

  const renderMissingPdfWarningCard = (expectedMode: 'file' | 'text') => {
    if (
      !pendingMissingPdfExport ||
      pendingMissingPdfExport.mode !== expectedMode ||
      pendingMissingPdfExport.result.missingDocIds.length === 0
    ) {
      return null;
    }
    return (
      <View
        style={{
          backgroundColor: '#FEF2F2',
          borderRadius: 10,
          padding: 12,
          borderWidth: 1,
          borderColor: '#FCA5A5',
          marginBottom: 10,
          gap: 8,
        }}
      >
        <Text style={{ fontSize: 12.5, fontWeight: '800', color: '#991B1B' }}>
          ⚠️ PDF 원본 {pendingMissingPdfExport.result.missingDocIds.length}개 누락 — 파일 저장 전 확인
        </Text>
        <Text style={{ fontSize: 11.5, color: '#7F1D1D', lineHeight: 16 }}>
          아래 문서의 PDF 원본 바이너리를 찾을 수 없습니다. 원본을 다시 연결하거나 저장된 텍스트만 확인한 뒤 부분 백업으로 진행할 수 있습니다.
        </Text>
        {pendingMissingPdfExport.result.missingPdfAssets.map((asset) => {
          const pdfNote = notes.find((n) => asset.noteIds.includes(n.id));
          const pageCount = pdfNote?.pdfPages?.length || 0;
          const relatedExcerptsCount = notes.reduce((acc, n) => {
            if (n.isDeleted || !Array.isArray(n.excerptBlocks)) return acc;
            return (
              acc +
              n.excerptBlocks.filter(
                (blk) =>
                  (pdfNote && blk.sourceLink.sourceNoteId === pdfNote.id) ||
                  (pdfNote?.pdfDocUid && blk.sourceLink.sourceDocUid === pdfNote.pdfDocUid)
              ).length
            );
          }, 0);
          const fallbackText = pdfNote?.isLocked
            ? '🔒 잠긴 PDF입니다. PIN 해제 후 저장된 텍스트를 볼 수 있습니다.'
            : (pdfNote?.pdfPages || [])
                .map((p) => (p.content ? `[P.${p.pageNumber || 1}] ${p.content}` : ''))
                .filter(Boolean)
                .join('\n') || '저장된 페이지 텍스트가 없습니다.';
          return (
            <View
              key={asset.docId}
              style={{
                backgroundColor: '#FFFFFF',
                borderRadius: 7,
                padding: 8,
                borderWidth: 1,
                borderColor: '#FECACA',
                gap: 6,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#0F172A' }}>
                    {asset.noteTitles.join(', ') || asset.pdfName}
                  </Text>
                  <Text style={{ fontSize: 10.5, color: '#64748B' }}>
                    예상 파일명: {asset.pdfName} · 총 {pageCount}쪽 · 연결 발췌 {relatedExcerptsCount}건
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => {
                    void handleRelinkMissingPdf(asset);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`원본 다시 연결: ${asset.pdfName}`}
                  style={{
                    backgroundColor: '#EFF6FF',
                    paddingHorizontal: 9,
                    paddingVertical: 5,
                    borderRadius: 6,
                    borderWidth: 1,
                    borderColor: '#93C5FD',
                  }}
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#1D4ED8' }}>
                    원본 다시 연결
                  </Text>
                </TouchableOpacity>
              </View>
              <TouchableOpacity
                onPress={() => setStoredExcerptPreviewText(fallbackText)}
                accessibilityRole="button"
                accessibilityLabel={`바이너리 없이 저장된 텍스트 보기: ${asset.pdfName}`}
                style={{
                  alignSelf: 'flex-start',
                  backgroundColor: '#F8FAFC',
                  borderWidth: 1,
                  borderColor: '#CBD5E1',
                  borderRadius: 6,
                  paddingHorizontal: 8,
                  paddingVertical: 3,
                }}
              >
                <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#334155' }}>
                  바이너리 없이 저장된 텍스트 보기
                </Text>
              </TouchableOpacity>
            </View>
          );
        })}
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 2 }}>
          <TouchableOpacity
            onPress={() => setPendingMissingPdfExport(null)}
            accessibilityRole="button"
            accessibilityLabel="백업 생성 취소"
            style={{
              paddingHorizontal: 10,
              paddingVertical: 7,
              borderRadius: 7,
              backgroundColor: '#FFFFFF',
              borderWidth: 1,
              borderColor: '#CBD5E1',
            }}
          >
            <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#475569' }}>
              취소
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => {
              void handleProceedPartialBackup();
            }}
            accessibilityRole="button"
            accessibilityLabel="부분 백업 진행"
            style={{
              flex: 1,
              paddingHorizontal: 12,
              paddingVertical: 7,
              borderRadius: 7,
              backgroundColor: '#B45309',
              alignItems: 'center',
            }}
          >
            <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#FFFFFF' }}>
              부분 백업 진행
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  // 1. 파일로 내보내기 & 기기 공유 (PDF 원본·사진·녹음·발췌 링크 포함 완전 프로젝트 백업)
  const handleExportFile = async () => {
    await runBackupPreparationAndExport('file');
  };

  // 2. 파일에서 백업 가져와 복원 미리보기 열기
  const handleImportFile = async () => {
    const picked = await pickAndReadBackupFileWithStatus();
    if (picked.status === 'cancelled') return;
    if (picked.status === 'error') {
      showError(picked.message);
      return;
    }
    openRestorePreview(picked.content, { sourceLabel: '백업 파일' });
  };

  // 3. 텍스트 JSON 내보내기/복사 (PDF 원본 포함 완전 백업 JSON)
  const handleExportText = async () => {
    await runBackupPreparationAndExport('text');
  };

  // 4. 텍스트 JSON으로 복원 미리보기 열기
  const handleImportText = () => {
    setStandaloneDiffReport(null);
    if (!jsonText.trim()) {
      const msg = '복원할 JSON 데이터를 아래 텍스트 상자에 먼저 붙여넣어 주세요.';
      setJsonValidationError(msg);
      showError(msg);
      return;
    }
    setJsonValidationError(null);
    openRestorePreview(jsonText, { sourceLabel: '붙여넣은 JSON 텍스트' });
  };

  // 5. 자동 백업 스냅샷에서 복원 미리보기 열기
  const handleRestoreSnapshot = (snapshot: BackupSnapshotMeta) => {
    openRestorePreview(snapshot.data, {
      sourceLabel: '자동 백업 스냅샷',
      fallbackDateLabel: snapshot.dateStr,
      fallbackTimestamp: snapshot.timestamp,
    });
  };

  const handleResetData = () => {
    const runReset = async () => {
      const ok = await resetToMockData();
      if (!ok) {
        showError('초기화 직전 안전 백업 저장에 실패해 초기화를 중단했습니다. 저장 공간을 확인한 뒤 다시 시도해 주세요.');
        return;
      }
      onClose();
    };
    if (Platform.OS === 'web') {
      if (window.confirm('예시 가이드 스티커 메모들로 초기화하시겠습니까? 현재 메모는 덮어씌워집니다.')) {
        void runReset();
      }
    } else {
      Alert.alert(
        '데이터 초기화',
        '예시 가이드 스티커 메모들로 초기화하시겠습니까?',
        [
          { text: '취소', style: 'cancel' },
          {
            text: '초기화',
            style: 'destructive',
            onPress: () => {
              void runReset();
            },
          },
        ]
      );
    }
  };

  const alertOrNotice = (title: string, msg: string) => {
    if (Platform.OS === 'web') {
      window.alert(`${title}: ${msg}`);
    } else {
      Alert.alert(title, msg);
    }
  };

  const LUNAR_OPTIONS: { id: LunarDisplayMode; label: string; desc: string }[] = [
    { id: 'all', label: '항상 표시 (매일)', desc: '달력 모든 날짜 아래에 음력(예: 8.27) 표시' },
    { id: 'key_days', label: '주요 음력일만 표시', desc: '초하루(1일), 보름(15일), 설/추석 등 명절만 표시' },
    { id: 'none', label: '표시 안 함 (끄기)', desc: '양력 날짜만 표시' },
  ];

  return (
    <Modal
      visible={visible}
      animationType="fade"
      transparent={true}
      onRequestClose={() => { if (!restoring.current) onClose(); }}
    >
      <View style={styles.overlay}>
        <View style={styles.modalCard} accessibilityViewIsModal role="dialog" aria-modal={true}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerTitleRow}>
              <Database size={18} color="#0F172A" />
              <Text style={styles.title}>앱 환경설정 & 백업 스튜디오</Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              disabled={isRestoring}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel="환경설정 닫기"
            >
              <X size={20} color="#64748B" />
            </TouchableOpacity>
          </View>

          <ScrollView ref={contentScrollRef} style={styles.contentScroll} showsVerticalScrollIndicator={false}>
            {/* Status / Error notification toast message */}
            {statusMsg && (
              <View style={styles.statusToast}>
                <Text style={styles.statusToastText}>{statusMsg}</Text>
              </View>
            )}

            {/* 백업 보관 위치 · 마지막 로컬/외부 백업 · 기기별 알림 범위 요약 */}
            {(() => {
              const localBackupTs = uiPrefs?.lastLocalBackupAt || autoBackups[0]?.timestamp || null;
              const externalBackupTs =
                uiPrefs?.lastExternalBackupAt || lastExternalBackup?.exportedAt || null;
              const externalHasAssets =
                typeof uiPrefs?.lastExternalBackupHasAssets === 'boolean'
                  ? uiPrefs.lastExternalBackupHasAssets
                  : lastExternalBackup
                  ? (lastExternalBackup.missingPdfCount ?? 0) === 0
                  : null;
              return (
                <View
                  style={{
                    backgroundColor: '#F8FAFC',
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: '#CBD5E1',
                    padding: 12,
                    marginBottom: 12,
                    gap: 8,
                  }}
                >
                  <Text style={{ fontSize: 13, fontWeight: '800', color: '#0F172A' }}>
                    📌 데이터 보관 & 알림 지원 현황
                  </Text>
                  <View style={{ gap: 6 }}>
                    <View style={{ gap: 4 }}>
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#1E293B' }}>
                        • 마지막 로컬 자동 백업:{' '}
                        {localBackupTs
                          ? `${formatLocalDateTime(localBackupTs)} (로컬 스냅샷 ${autoBackups.length}/5개 보관)`
                          : '로컬 자동 백업 기록 없음'}
                      </Text>
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#1E293B' }}>
                        {externalBackupTs
                          ? `• 마지막 외부 백업: ${formatLocalDateTime(externalBackupTs)} (${
                              lastExternalBackup?.mode === 'text' ? 'JSON 복사' : '백업 파일 저장'
                            } · ${
                              externalHasAssets === false
                                ? '일부 첨부 누락(부분 백업)'
                                : '첨부자산(PDF 원본·사진·녹음) 포함'
                            })`
                          : '• 마지막 외부 백업: 아직 이 기기에서 파일/JSON으로 내보낸 기록이 없습니다.'}
                      </Text>
                    </View>

                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                      <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel="지금 로컬 백업 저장"
                        onPress={() => {
                          void handleSaveLocalSnapshotNow();
                        }}
                        style={{
                          backgroundColor: '#EFF6FF',
                          borderWidth: 1,
                          borderColor: '#93C5FD',
                          borderRadius: 6,
                          paddingHorizontal: 8,
                          paddingVertical: 4,
                        }}
                      >
                        <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#1D4ED8' }}>
                          지금 로컬 백업 저장
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel="파일 백업 및 복원 옵션으로 이동"
                        onPress={() => {
                          contentScrollRef.current?.scrollTo({ y: backupFileSectionY.current, animated: true });
                        }}
                        style={{
                          backgroundColor: '#0F172A',
                          borderRadius: 6,
                          paddingHorizontal: 9,
                          paddingVertical: 4,
                        }}
                      >
                        <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#FFFFFF' }}>
                          파일 백업·복원
                        </Text>
                      </TouchableOpacity>
                    </View>

                    <Text style={{ fontSize: 11, color: '#475569', lineHeight: 16 }}>
                      • 자동 백업은 현재 기기 로컬 저장소에만 보관되므로 안전한 기기 이전을 위해 외부 파일 백업을 주기적으로 저장하세요.
                    </Text>
                    <Text style={{ fontSize: 11, color: '#475569', lineHeight: 16 }}>
                      • 잠금 PIN 보호 범위: 마스터 PIN은 일반 앱 저장소에 기록되어 화면·검색·알림·공유·복원 미리보기 접근을 제한하며, 기기 저장 파일 자체를 별도 암호화하지는 않습니다. 외부 백업 시 개별 lockPin 평문은 제거됩니다.
                    </Text>
                  </View>

                  <View
                    style={{
                      borderTopWidth: 1,
                      borderTopColor: '#E2E8F0',
                      paddingTop: 8,
                      gap: 5,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 11.5,
                        fontWeight: '800',
                        color: reminderCapability.supportsBackgroundOsNotifications
                          ? '#065F46'
                          : '#92400E',
                      }}
                    >
                      {reminderCapability.supportsBackgroundOsNotifications ? '📱 ' : '🌐 '}
                      리마인더 알림: {reminderCapability.summaryLabel}
                    </Text>
                    <Text style={{ fontSize: 11, color: '#475569', lineHeight: 16 }}>
                      {reminderCapability.detailDescription}
                    </Text>
                    <Text style={{ fontSize: 10.5, color: '#64748B', lineHeight: 15 }}>
                      반복 알림 범위: 매일·매주(현재 주기 시작)는 OS 반복으로 계속 울리며, 매월 반복·미래 시작 반복은 앱을 다시 열지 않아도 이어지도록 다음 6~7회차까지 미리 예약됩니다.
                    </Text>
                    {(reminderCapability.supportsWebNotifications ||
                      reminderCapability.supportsBackgroundOsNotifications) && (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 2 }}>
                        <TouchableOpacity
                          accessibilityRole="button"
                          accessibilityLabel="알림 권한 허용 또는 확인"
                          onPress={async () => {
                            const perm = await requestReminderPermission();
                            setReminderCapability(getReminderCapabilityInfo());
                            setReminderPermFeedback(
                              perm.granted
                                ? '✓ 알림 권한이 허용되어 있습니다.'
                                : '⚠️ 알림 권한이 차단되었거나 거부되었습니다. 브라우저/OS 설정을 확인하세요.'
                            );
                          }}
                          style={{
                            backgroundColor:
                              reminderCapability.webPermission === 'granted' ? '#10B981' : '#0F172A',
                            paddingHorizontal: 10,
                            paddingVertical: 5,
                            borderRadius: 6,
                          }}
                        >
                          <Text style={{ fontSize: 11, fontWeight: '700', color: '#FFFFFF' }}>
                            {reminderCapability.webPermission === 'granted'
                              ? '✓ 알림 권한 허용됨'
                              : '알림 권한 요청/확인'}
                          </Text>
                        </TouchableOpacity>
                        {Boolean(reminderPermFeedback) && (
                          <Text style={{ fontSize: 11, color: '#334155', flex: 1 }}>
                            {reminderPermFeedback}
                          </Text>
                        )}
                      </View>
                    )}
                  </View>
                </View>
              );
            })()}
            {errorMsg && (
              <View style={styles.errorToast}>
                <Text style={styles.errorToastText}>⚠️ {errorMsg}</Text>
              </View>
            )}

            {/* 복원 완료 후 검증 체크리스트 */}
            {postRestoreChecklist && (
              <View
                style={{
                  backgroundColor: '#ECFDF5',
                  borderWidth: 1,
                  borderColor: '#6EE7B7',
                  borderRadius: 12,
                  padding: 12,
                  marginBottom: 12,
                  gap: 6,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Text style={{ fontSize: 12.5, fontWeight: '800', color: '#065F46' }}>
                    ✓ 가져오기 후 확인 체크리스트 ({postRestoreChecklist.sourceLabel})
                  </Text>
                  <TouchableOpacity
                    onPress={() => setPostRestoreChecklist(null)}
                    accessibilityRole="button"
                    accessibilityLabel="복원 후 체크리스트 닫기"
                  >
                    <X size={15} color="#065F46" />
                  </TouchableOpacity>
                </View>
                {postRestoreChecklist.items.map((chk) => (
                  <Text
                    key={chk.id}
                    style={{
                      fontSize: 11,
                      fontWeight: '600',
                      color: chk.ok ? '#047857' : '#B45309',
                    }}
                  >
                    {chk.ok ? '✓' : '⚠️'} {chk.label}: {chk.detail}
                  </Text>
                ))}
              </View>
            )}

            {/* 복원 전 백업 시점 & 충돌 비교 & 복원 방식 선택 패널 */}
            {pendingRestore && (
              <View style={styles.restorePreviewCard}>
                <View style={styles.restorePreviewHeader}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                    <RotateCcw size={16} color="#1D4ED8" />
                    <Text style={styles.restorePreviewTitle}>복원 전 백업 내용 및 충돌 확인</Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => setPendingRestore(null)}
                    accessibilityRole="button"
                    accessibilityLabel="복원 미리보기 닫기"
                    disabled={isRestoring}
                  >
                    <X size={16} color="#64748B" />
                  </TouchableOpacity>
                </View>

                <View style={styles.restoreMetaBox}>
                  <Text style={styles.restoreMetaLine}>
                    📅 <Text style={styles.restoreMetaStrong}>백업 시점:</Text> {pendingRestore.savedAtLabel} ({pendingRestore.sourceLabel})
                  </Text>
                  <Text style={styles.restoreMetaLine}>
                    📦 <Text style={styles.restoreMetaStrong}>백업 구성:</Text> 총 {pendingRestore.totalNotes}개 메모 (활성 {pendingRestore.activeNotes} · 보관 {pendingRestore.archivedNotes} · 휴지통 {pendingRestore.trashedNotes})
                    {pendingRestore.boardCount > 0 ? ` · 보드 ${pendingRestore.boardCount}개` : ''}
                    {pendingRestore.canvasStrokeCount > 0 ? ` · 캔버스 필기 ${pendingRestore.canvasStrokeCount}획` : ''}
                  </Text>
                  {pendingRestore.assetSummary && (
                    <Text style={styles.restoreMetaLine}>
                      🗂️ <Text style={styles.restoreMetaStrong}>첨부 자산:</Text> {pendingRestore.assetSummary.summaryLine} (원본 PDF 바이너리 {pendingRestore.assetSummary.pdfBinaryCount}개 · 예상 용량 {pendingRestore.assetSummary.estimatedSizeLabel})
                    </Text>
                  )}
                  {pendingRestore.assetSummary?.missingAttachments?.length > 0 && (
                    <Text style={[styles.restoreMetaLine, { color: '#B45309', fontWeight: '700' }]}>
                      ⚠️ 누락된 첨부 {pendingRestore.assetSummary.missingAttachments.length}건: {pendingRestore.assetSummary.missingAttachments[0].noteTitle} ({pendingRestore.assetSummary.missingAttachments[0].detail})
                    </Text>
                  )}
                </View>

                {/* 복원 방식 선택: 기존 유지(기본) vs 충돌 덮어쓰기 vs 전체 교체 */}
                <View
                  style={{
                    backgroundColor: '#FFFFFF',
                    borderRadius: 10,
                    padding: 10,
                    borderWidth: 1,
                    borderColor: '#BFDBFE',
                    gap: 6,
                  }}
                >
                  <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#1E3A8A' }}>
                    ⚖️ 복원 방식 선택 (충돌 시 기본: 기존 유지)
                  </Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {(
                      [
                        { id: 'keep_existing', label: '기존 유지 (기본 · 안전 병합)' },
                        { id: 'overwrite', label: '충돌 덮어쓰기 (병합)' },
                        { id: 'full_replace', label: '전체 교체 (초기화 후 복원)' },
                      ] as const
                    ).map((modeOpt) => {
                      const active = restoreMode === modeOpt.id;
                      return (
                        <TouchableOpacity
                          key={modeOpt.id}
                          onPress={() => setRestoreMode(modeOpt.id)}
                          accessibilityRole="button"
                          accessibilityLabel={`복원 방식 ${modeOpt.label}`}
                          accessibilityState={{ selected: active }}
                          style={{
                            paddingHorizontal: 9,
                            paddingVertical: 5,
                            borderRadius: 8,
                            backgroundColor: active
                              ? modeOpt.id === 'full_replace'
                                ? '#DC2626'
                                : '#2563EB'
                              : '#F1F5F9',
                            borderWidth: 1,
                            borderColor: active
                              ? modeOpt.id === 'full_replace'
                                ? '#B91C1C'
                                : '#1D4ED8'
                              : '#CBD5E1',
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 11,
                              fontWeight: '700',
                              color: active ? '#FFFFFF' : '#334155',
                            }}
                          >
                            {active ? '✓ ' : ''}
                            {modeOpt.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  <Text style={{ fontSize: 10.5, color: '#475569', lineHeight: 15 }}>
                    {restoreMode === 'keep_existing'
                      ? '새 메모·삭제된 메모만 복원하고, 현재 기기와 충돌하는 메모는 기본으로 현재 내용을 지킵니다(아래 목록에서 개별 덮어쓰기 지정 가능).'
                      : restoreMode === 'overwrite'
                      ? '백업과 충돌하는 메모는 백업 버전으로 덮어쓰고, 백업에 없는 현재 메모는 그대로 유지합니다.'
                      : '현재 작업공간을 비우고 선택한 백업 파일의 내용으로 완전히 교체합니다.'}
                  </Text>
                </View>

                {/* 메모별 충돌 및 차이 상세 검사 (backupDiff.ts) */}
                {pendingRestoreConflicts.length > 0 && (
                  <View
                    style={{
                      backgroundColor: '#FFFBEB',
                      borderRadius: 10,
                      padding: 10,
                      borderWidth: 1,
                      borderColor: '#FCD34D',
                      gap: 7,
                    }}
                  >
                    <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#92400E' }}>
                      🔍 충돌 메모 차이 검사 ({pendingRestoreConflicts.length}건 — 항목별 선택 가능)
                    </Text>
                    {pendingRestoreConflicts.map((cand) => {
                      const effectiveChoice =
                        restoreMode === 'overwrite' || restoreMode === 'full_replace'
                          ? 'overwrite'
                          : conflictResolutions[cand.id] || 'keep_existing';
                      return (
                        <View
                          key={`conf_${cand.id}`}
                          style={{
                            backgroundColor: '#FFFFFF',
                            borderRadius: 8,
                            padding: 8,
                            borderWidth: 1,
                            borderColor: '#FDE68A',
                            gap: 4,
                          }}
                        >
                          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                            <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#0F172A', flex: 1 }} numberOfLines={1}>
                              {cand.title}
                            </Text>
                            {restoreMode === 'keep_existing' && (
                              <TouchableOpacity
                                onPress={() =>
                                  setConflictResolutions((prev) => ({
                                    ...prev,
                                    [cand.id]:
                                      effectiveChoice === 'overwrite' ? 'keep_existing' : 'overwrite',
                                  }))
                                }
                                accessibilityRole="button"
                                accessibilityLabel={`${cand.title} 충돌 처리 전환`}
                                style={{
                                  paddingHorizontal: 8,
                                  paddingVertical: 3,
                                  borderRadius: 6,
                                  backgroundColor:
                                    effectiveChoice === 'overwrite' ? '#D97706' : '#ECFDF5',
                                  borderWidth: 1,
                                  borderColor:
                                    effectiveChoice === 'overwrite' ? '#B45309' : '#6EE7B7',
                                }}
                              >
                                <Text
                                  style={{
                                    fontSize: 10.5,
                                    fontWeight: '700',
                                    color: effectiveChoice === 'overwrite' ? '#FFFFFF' : '#065F46',
                                  }}
                                >
                                  {effectiveChoice === 'overwrite' ? '백업 덮어쓰기' : '기존 유지 (기본)'}
                                </Text>
                              </TouchableOpacity>
                            )}
                          </View>
                          {cand.diffDetails && cand.diffDetails.length > 0 && (
                            <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#B45309' }}>
                              변경 사항: {cand.diffDetails.join(' · ')}
                            </Text>
                          )}
                          <Text style={{ fontSize: 10, color: '#475569' }} numberOfLines={1}>
                            현재({cand.currentUpdatedAt ? formatLocalDateTime(cand.currentUpdatedAt) : '시간미상'}): {cand.currentPreview}
                          </Text>
                          <Text style={{ fontSize: 10, color: '#1D4ED8' }} numberOfLines={1}>
                            백업({cand.backupUpdatedAt ? formatLocalDateTime(cand.backupUpdatedAt) : '시간미상'}): {cand.backupPreview}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                )}

                {pendingRestore.availableBoardIds.length > 0 && (
                  <View style={{ marginBottom: 8 }}>
                    <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#1E293B', marginBottom: 4 }}>
                      🎯 선택 보드 복원 (선택하지 않으면 전체 범위 · 선택 시 다른 보드의 메모·카드·연결 유지)
                    </Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                      {pendingRestore.availableBoardIds.map((bId) => {
                        const isSel = selectedRestoreBoards.includes(bId);
                        const boardObj = boards.find((b) => b.id === bId);
                        return (
                          <TouchableOpacity
                            key={bId}
                            onPress={() => toggleRestoreBoardFilter(bId)}
                            style={{
                              paddingHorizontal: 10,
                              paddingVertical: 5,
                              borderRadius: 999,
                              backgroundColor: isSel ? '#2563EB' : '#F1F5F9',
                              borderWidth: 1,
                              borderColor: isSel ? '#1D4ED8' : '#CBD5E1',
                            }}
                            accessibilityRole="button"
                            accessibilityLabel={`선택 복원 보드 ${boardObj?.name || bId}`}
                          >
                            <Text
                              style={{
                                fontSize: 11,
                                fontWeight: '700',
                                color: isSel ? '#FFFFFF' : '#334155',
                              }}
                            >
                              {isSel ? '✓ ' : ''}
                              {boardObj?.name || bId}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                )}

                {selectedRestoreBoards.length > 0 && pendingRestore.calendarStickerCount > 0 && (
                  <View
                    style={{
                      marginBottom: 8,
                      padding: 9,
                      borderRadius: 8,
                      backgroundColor: '#F8FAFC',
                      borderWidth: 1,
                      borderColor: '#CBD5E1',
                      gap: 6,
                    }}
                  >
                    <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#1E293B' }}>
                      📅 공통 설정 옵션 (선택 보드 복원 시 달력 스티커는 기본 제외)
                    </Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                      <TouchableOpacity
                        onPress={() => setRestoreIncludeCalendarStickers((v) => !v)}
                        style={{
                          paddingHorizontal: 10,
                          paddingVertical: 5,
                          borderRadius: 999,
                          backgroundColor: restoreIncludeCalendarStickers ? '#0F766E' : '#FFFFFF',
                          borderWidth: 1,
                          borderColor: restoreIncludeCalendarStickers ? '#0F766E' : '#CBD5E1',
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={
                          restoreIncludeCalendarStickers
                            ? `달력 스티커 함께 복원 선택됨 (${pendingRestore.calendarStickerCount}일)`
                            : `달력 스티커 함께 복원 선택 (${pendingRestore.calendarStickerCount}일)`
                        }
                      >
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: '700',
                            color: restoreIncludeCalendarStickers ? '#FFFFFF' : '#334155',
                          }}
                        >
                          {restoreIncludeCalendarStickers
                            ? `✓ 달력 스티커 포함 (${pendingRestore.calendarStickerCount}일)`
                            : `달력 스티커 제외 (현재 값 유지)`}
                        </Text>
                      </TouchableOpacity>
                      {restoreIncludeCalendarStickers &&
                        pendingRestore.calendarStickerConflictCount > 0 && (
                          <TouchableOpacity
                            onPress={() => setRestoreOverwriteStickerConflicts((v) => !v)}
                            style={{
                              paddingHorizontal: 10,
                              paddingVertical: 5,
                              borderRadius: 999,
                              backgroundColor: restoreOverwriteStickerConflicts
                                ? '#D97706'
                                : '#EFF6FF',
                              borderWidth: 1,
                              borderColor: restoreOverwriteStickerConflicts
                                ? '#B45309'
                                : '#93C5FD',
                            }}
                            accessibilityRole="button"
                            accessibilityLabel="달력 스티커 충돌 날짜 덮어쓰기 전환"
                          >
                            <Text
                              style={{
                                fontSize: 11,
                                fontWeight: '700',
                                color: restoreOverwriteStickerConflicts ? '#FFFFFF' : '#1D4ED8',
                              }}
                            >
                              {restoreOverwriteStickerConflicts
                                ? `겹치는 날짜 ${pendingRestore.calendarStickerConflictCount}일 덮어쓰기`
                                : `겹치는 날짜 ${pendingRestore.calendarStickerConflictCount}일 기존 유지`}
                            </Text>
                          </TouchableOpacity>
                        )}
                    </View>
                  </View>
                )}

                <View style={styles.restoreImpactBox}>
                  <Text style={styles.restoreImpactTitle}>
                    ⚠️ 복원 전 영향 요약 (추가 · 교체 · 유지 · 연결 누락)
                  </Text>
                  <Text style={styles.restoreImpactDetail}>
                    • 추가 (새로 복원되는 메모): +{pendingRestore.addedCount}개
                  </Text>
                  <Text style={styles.restoreImpactDetail}>
                    • 교체 (내용이 변경되어 덮어쓰는 메모): {pendingRestore.overwrittenCount}개
                  </Text>
                  <Text style={styles.restoreImpactDetail}>
                    • 유지 (그대로 보존되는 메모): {pendingRestore.retainedCount}개 (동일 {pendingRestore.unchangedCount}개
                    {pendingRestore.retainedUnselectedCount > 0
                      ? ` · 선택 외 보드 보존 ${pendingRestore.retainedUnselectedCount}개`
                      : ''})
                  </Text>
                  <Text
                    style={[
                      styles.restoreImpactDetail,
                      pendingRestore.brokenLinkCount > 0 && { color: '#B45309', fontWeight: '700' },
                    ]}
                  >
                    • 연결 누락 (원문 PDF·쪽·첨부 누락): {pendingRestore.brokenLinkCount}건
                  </Text>
                  <Text style={[styles.restoreImpactDetail, pendingRestore.removedCount > 0 && { color: '#B91C1C', fontWeight: '700' }]}>
                    • 백업에 없어 현재 목록에서 제외될 메모: {pendingRestore.removedCount}개
                  </Text>
                  {selectedRestoreBoards.length > 0 && pendingRestore.calendarStickerCount > 0 && (
                    <Text style={styles.restoreImpactDetail}>
                      • 공통 달력 스티커:{' '}
                      {restoreIncludeCalendarStickers
                        ? restoreOverwriteStickerConflicts
                          ? `${pendingRestore.calendarStickerCount}일 함께 복원 (겹치는 날짜 덮어쓰기)`
                          : `${pendingRestore.calendarStickerCount}일 병합 (겹치는 날짜는 기존 스티커 유지)`
                        : '선택 보드와 분리되어 현재 달력 스티커 그대로 유지'}
                    </Text>
                  )}
                  <Text style={styles.restoreSafetyNote}>
                    🛡️ 안전 보호: 복원을 실행하면 메모·보드·스마트 보드·복습 카드·캔버스 연결·PDF 원본을 모두 포함한 안전 백업 스냅샷을 먼저 저장한 뒤 복원합니다.
                  </Text>
                </View>

                {/* 185 · 백업 시점 비교 요약 */}
                {pendingRestoreDiff && (
                  <View
                    style={{
                      backgroundColor: '#F8FAFC',
                      borderRadius: 10,
                      padding: 10,
                      borderWidth: 1,
                      borderColor: '#CBD5E1',
                      gap: 4,
                    }}
                  >
                    <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#0F172A' }}>
                      📊 현재 작업공간 대비 백업 차이 ({pendingRestoreDiff.summaryText})
                    </Text>
                    {pendingRestoreDiff.removed.slice(0, 3).map((item) => (
                      <Text key={`rem_${item.id}`} style={{ fontSize: 10.5, color: '#DC2626', fontWeight: '600' }}>
                        • 현재 삭제/없음(백업에만 존재): {item.title}
                      </Text>
                    ))}
                    {pendingRestoreDiff.added.slice(0, 3).map((item) => (
                      <Text key={`add_${item.id}`} style={{ fontSize: 10.5, color: '#059669', fontWeight: '600' }}>
                        • 백업 이후 새로 작성됨(보존 권장): {item.title}
                      </Text>
                    ))}
                  </View>
                )}

                {/* 186 · 한 문서만 골라서 복구 (이후 작성한 다른 메모는 그대로 유지) */}
                {pendingRestoreCandidates.length > 0 && (
                  <View
                    style={{
                      backgroundColor: '#ECFDF5',
                      borderRadius: 10,
                      padding: 10,
                      borderWidth: 1,
                      borderColor: '#6EE7B7',
                      gap: 7,
                    }}
                  >
                    <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#065F46' }}>
                      📄 한 문서만 선택 복구 (이후 생성한 메모는 그대로 보존)
                    </Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ maxHeight: 40 }}>
                      <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                        {pendingRestoreCandidates.slice(0, 12).map((cand) => {
                          const isSel = selectedSingleRestoreId === cand.id;
                          const isMissing = cand.statusInCurrent === 'missing_in_current' || cand.statusInCurrent === 'deleted_in_current';
                          return (
                            <TouchableOpacity
                              key={cand.id}
                              accessibilityRole="button"
                              accessibilityLabel={`단일 복원 후보: ${cand.title}`}
                              onPress={() => {
                                setSelectedSingleRestoreId(isSel ? null : cand.id);
                                setSingleRestoreTargetBoardId(cand.boardExists ? cand.boardId : 'all');
                              }}
                              style={{
                                paddingHorizontal: 9,
                                paddingVertical: 5,
                                borderRadius: 999,
                                backgroundColor: isSel ? '#047857' : isMissing ? '#FEF2F2' : '#FFFFFF',
                                borderWidth: 1,
                                borderColor: isSel ? '#065F46' : isMissing ? '#FCA5A5' : '#A7F3D0',
                              }}
                            >
                              <Text
                                style={{
                                  fontSize: 11,
                                  fontWeight: '700',
                                  color: isSel ? '#FFFFFF' : isMissing ? '#B91C1C' : '#065F46',
                                }}
                              >
                                {cand.isPdf ? '📕 ' : '📝 '}
                                {cand.title}
                                {cand.statusInCurrent === 'missing_in_current'
                                  ? ' (삭제됨)'
                                  : cand.statusInCurrent === 'deleted_in_current'
                                  ? ' (휴지통)'
                                  : ''}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </ScrollView>
                    {(() => {
                      const picked = pendingRestoreCandidates.find((c) => c.id === selectedSingleRestoreId);
                      if (!picked) return null;
                      return (
                        <View style={{ gap: 6, backgroundColor: '#FFFFFF', borderRadius: 8, padding: 8, borderWidth: 1, borderColor: '#A7F3D0' }}>
                          <Text style={{ fontSize: 11, fontWeight: '700', color: '#0F172A' }}>
                            선택됨: {picked.title} · PDF {picked.pageCount}쪽 · 첨부 {picked.attachmentCount} · 주석 {picked.annotationCount}
                          </Text>
                          {!picked.boardExists && (
                            <View style={{ gap: 4 }}>
                              <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#B45309' }}>
                                원래 보드가 삭제되어 복원할 보드 선택:
                              </Text>
                              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
                                {boards.map((b) => (
                                  <TouchableOpacity
                                    key={b.id}
                                    onPress={() => setSingleRestoreTargetBoardId(b.id)}
                                    style={{
                                      paddingHorizontal: 7,
                                      paddingVertical: 3,
                                      borderRadius: 6,
                                      backgroundColor: singleRestoreTargetBoardId === b.id ? '#D97706' : '#FEF3C7',
                                    }}
                                  >
                                    <Text style={{ fontSize: 10.5, fontWeight: '700', color: singleRestoreTargetBoardId === b.id ? '#FFFFFF' : '#92400E' }}>
                                      {b.name}
                                    </Text>
                                  </TouchableOpacity>
                                ))}
                              </View>
                            </View>
                          )}
                          <TouchableOpacity
                            accessibilityRole="button"
                            accessibilityLabel="선택한 문서 한 건만 복구"
                            disabled={isRestoring}
                            onPress={() => {
                              void handleRestoreSingleNoteOnly(picked);
                            }}
                            style={{
                              backgroundColor: '#059669',
                              borderRadius: 8,
                              paddingVertical: 8,
                              alignItems: 'center',
                            }}
                          >
                            <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#FFFFFF' }}>
                              ✓ 이 문서 1건만 복구 (다른 메모 유지)
                            </Text>
                          </TouchableOpacity>
                        </View>
                      );
                    })()}
                  </View>
                )}

                <View style={styles.restoreActionRow}>
                  <TouchableOpacity
                    style={styles.restoreCancelBtn}
                    onPress={() => setPendingRestore(null)}
                    accessibilityRole="button"
                    accessibilityLabel="복원 취소"
                    disabled={isRestoring}
                  >
                    <Text style={styles.restoreCancelText}>취소</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.restoreConfirmBtn}
                    disabled={isRestoring}
                    onPress={() => {
                      void handleConfirmPendingRestore();
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="이 백업으로 복원하기"
                  >
                    <Check size={14} color="#FFFFFF" />
                    <Text style={styles.restoreConfirmText}>{isRestoring ? '복원 중…' : '이 백업으로 복원하기'}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* Note & Attachment Stats + 자료 연결 상태 점검 (PDF Relink UI 강화) */}
            {(() => {
              const liveSummary = computeBackupAssetSummary(notes);
              const linkHealth = inspectWorkspaceLinkHealth(notes, boards);
              const pdfCandidates = notes.filter(
                (n) =>
                  !n.isDeleted &&
                  (n.noteType === 'pdf' ||
                    (Array.isArray(n.pdfPages) && n.pdfPages.length > 0) ||
                    Boolean(n.pdfName))
              );
              const handleRelinkBinaryForIssue = async (issue: LinkHealthIssue) => {
                const targetNote = notes.find((n) => n.id === issue.noteId);
                const docId =
                  targetNote?.pdfPages?.find((p) => Boolean(p?.sourceDocId))?.sourceDocId ||
                  targetNote?.pdfDocUid ||
                  `pdfdoc_${issue.noteId}`;
                const picked = await pickPdfBinaryFile();
                if (!picked) return;
                const persisted = await persistPdfBinary(docId, picked.bytes);
                if (!persisted) {
                  showError(
                    `'${issue.expectedFileName || issue.noteTitle}' 원본이 영구 저장소에 저장되지 않아 이번 세션에서만 열립니다.`
                  );
                  return;
                }
                showStatus(
                  `✓ '${issue.expectedFileName || issue.noteTitle}' 원본 PDF 바이너리를 다시 연결했습니다.`
                );
              };

              return (
                <>
                  <View style={styles.statsCard}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.statsLabel}>전체 백업 자산 요약</Text>
                      <Text style={{ fontSize: 12, color: '#475569', marginTop: 2, fontWeight: '600' }}>
                        {liveSummary.summaryLine} · 발췌 {liveSummary.excerptBlockCount}개
                      </Text>
                    </View>
                    <Text style={styles.statsNumber}>{liveSummary.estimatedSizeLabel}</Text>
                  </View>

                  <View style={styles.sectionCard}>
                    <View style={styles.sectionHeaderRow}>
                      <View style={styles.sectionHeaderInline}>
                        <ShieldCheck size={16} color={linkHealth.counts.total > 0 ? '#D97706' : '#059669'} />
                        <Text style={styles.sectionTitle}>
                          자료 연결 상태 점검 ({linkHealth.counts.total === 0 ? '모두 정상' : `${linkHealth.counts.total}건 점검 필요`})
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.sectionDesc}>
                      원본 파일이 없는 PDF({linkHealth.counts.missingSourcePdfCount}건) · 삭제된 페이지를 가리키는 발췌({linkHealth.counts.deletedSourcePageCount}건) · 백업 미포함 첨부({linkHealth.counts.missingBackupAttachmentCount}건)를 보드별로 확인하고 복구합니다.
                    </Text>

                    {storedExcerptPreviewText && (
                      <View
                        style={{
                          backgroundColor: '#EEF2FF',
                          borderRadius: 8,
                          padding: 9,
                          marginTop: 6,
                          borderWidth: 1,
                          borderColor: '#C7D2FE',
                          gap: 4,
                        }}
                      >
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                          <Text style={{ fontSize: 11, fontWeight: '800', color: '#3730A3' }}>
                            📖 저장된 텍스트 / 발췌 폴백 미리보기 (바이너리 불필요)
                          </Text>
                          <TouchableOpacity onPress={() => setStoredExcerptPreviewText(null)}>
                            <X size={14} color="#3730A3" />
                          </TouchableOpacity>
                        </View>
                        <Text style={{ fontSize: 12, color: '#1E293B' }}>
                          {storedExcerptPreviewText}
                        </Text>
                      </View>
                    )}

                    {Object.values(linkHealth.byBoard).map((boardGroup) => (
                      <View
                        key={boardGroup.boardId}
                        style={{
                          marginTop: 8,
                          padding: 9,
                          borderRadius: 8,
                          backgroundColor: '#FFFBEB',
                          borderWidth: 1,
                          borderColor: '#FDE68A',
                          gap: 6,
                        }}
                      >
                        <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#92400E' }}>
                          📁 {boardGroup.boardName} ({boardGroup.issues.length}건)
                        </Text>
                        {boardGroup.issues.map((issue) => {
                          const pickedCandidateId =
                            selectedRelinkTargetByIssue[issue.id] || pdfCandidates[0]?.id;
                          return (
                            <View
                              key={issue.id}
                              style={{
                                backgroundColor: '#FFFFFF',
                                borderRadius: 7,
                                padding: 8,
                                borderWidth: 1,
                                borderColor: '#FCD34D',
                                gap: 5,
                              }}
                            >
                              <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#0F172A' }}>
                                {issue.noteTitle}
                              </Text>
                              {(issue.expectedFileName || typeof issue.expectedPageCount === 'number') && (
                                <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#334155' }}>
                                  예상 파일명: {issue.expectedFileName || issue.sourceDocName || 'PDF'}
                                  {typeof issue.expectedPageCount === 'number'
                                    ? ` · 총 ${issue.expectedPageCount}쪽`
                                    : ''}
                                  {issue.targetPageNumber ? ` · 참조 P.${issue.targetPageNumber}` : ''}
                                </Text>
                              )}
                              <Text style={{ fontSize: 11, color: '#B45309' }}>
                                {issue.detail}
                              </Text>
                              {issue.affectedExcerpts && issue.affectedExcerpts.length > 0 && (
                                <View
                                  style={{
                                    backgroundColor: '#F8FAFC',
                                    borderRadius: 6,
                                    padding: 6,
                                    gap: 2,
                                  }}
                                >
                                  <Text style={{ fontSize: 10, fontWeight: '800', color: '#475569' }}>
                                    영향받는 발췌 ({issue.affectedExcerpts.length}건):
                                  </Text>
                                  {issue.affectedExcerpts.slice(0, 3).map((ex) => (
                                    <Text key={ex.excerptBlockId} style={{ fontSize: 10, color: '#334155' }} numberOfLines={1}>
                                      • [{ex.noteTitle} P.{ex.pageNumber}] {ex.excerptText || '발췌 본문'}
                                    </Text>
                                  ))}
                                </View>
                              )}
                              {issue.excerptBlockId && pdfCandidates.length > 1 && (
                                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
                                  {pdfCandidates.slice(0, 4).map((candPdf) => {
                                    const isSel = pickedCandidateId === candPdf.id;
                                    return (
                                      <TouchableOpacity
                                        key={candPdf.id}
                                        onPress={() =>
                                          setSelectedRelinkTargetByIssue((prev) => ({
                                            ...prev,
                                            [issue.id]: candPdf.id,
                                          }))
                                        }
                                        style={{
                                          paddingHorizontal: 6,
                                          paddingVertical: 2,
                                          borderRadius: 5,
                                          backgroundColor: isSel ? '#2563EB' : '#F1F5F9',
                                        }}
                                      >
                                        <Text
                                          style={{
                                            fontSize: 10,
                                            fontWeight: '700',
                                            color: isSel ? '#FFFFFF' : '#334155',
                                          }}
                                        >
                                          {candPdf.title || candPdf.pdfName || 'PDF'}
                                        </Text>
                                      </TouchableOpacity>
                                    );
                                  })}
                                </View>
                              )}
                              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                                {issue.availableActions.includes('relink_pdf') &&
                                  issue.excerptBlockId &&
                                  pdfCandidates.length > 0 && (
                                    <TouchableOpacity
                                      onPress={() => {
                                        const targetPdf =
                                          pdfCandidates.find((p) => p.id === pickedCandidateId) ||
                                          pdfCandidates[0];
                                        if (
                                          relinkExcerptToPdf(
                                            issue.noteId,
                                            issue.excerptBlockId!,
                                            targetPdf.id,
                                            issue.targetPageNumber || 1
                                          )
                                        ) {
                                          showStatus(
                                            `✓ '${issue.noteTitle}' 발췌를 '${targetPdf.title || targetPdf.pdfName}' 문서에 다시 연결했습니다.`
                                          );
                                        }
                                      }}
                                      style={{
                                        backgroundColor: '#EFF6FF',
                                        paddingHorizontal: 8,
                                        paddingVertical: 4,
                                        borderRadius: 5,
                                        borderWidth: 1,
                                        borderColor: '#93C5FD',
                                      }}
                                      accessibilityRole="button"
                                      accessibilityLabel={`발췌 다시 연결: ${issue.noteTitle}`}
                                    >
                                      <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#1D4ED8' }}>
                                        다시 연결
                                      </Text>
                                    </TouchableOpacity>
                                  )}
                                {issue.availableActions.includes('relink_pdf') &&
                                  !issue.excerptBlockId &&
                                  issue.category === 'missing_backup_attachment' && (
                                    <TouchableOpacity
                                      onPress={() => {
                                        void handleRelinkBinaryForIssue(issue);
                                      }}
                                      style={{
                                        backgroundColor: '#EFF6FF',
                                        paddingHorizontal: 8,
                                        paddingVertical: 4,
                                        borderRadius: 5,
                                        borderWidth: 1,
                                        borderColor: '#93C5FD',
                                      }}
                                      accessibilityRole="button"
                                      accessibilityLabel={`원본 PDF 파일 다시 연결: ${issue.noteTitle}`}
                                    >
                                      <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#1D4ED8' }}>
                                        원본 PDF 파일 연결
                                      </Text>
                                    </TouchableOpacity>
                                  )}
                                {(issue.availableActions.includes('view_stored_excerpt') ||
                                  Boolean(issue.storedFallbackText)) && (
                                  <TouchableOpacity
                                    onPress={() => {
                                      setStoredExcerptPreviewText(
                                        issue.storedFallbackText ||
                                          issue.storedExcerptText ||
                                          '저장된 텍스트가 없습니다.'
                                      );
                                    }}
                                    style={{
                                      backgroundColor: '#EEF2FF',
                                      paddingHorizontal: 8,
                                      paddingVertical: 4,
                                      borderRadius: 5,
                                      borderWidth: 1,
                                      borderColor: '#A5B4FC',
                                    }}
                                    accessibilityRole="button"
                                    accessibilityLabel={`저장된 발췌만 보기: ${issue.noteTitle}`}
                                  >
                                    <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#3730A3' }}>
                                      바이너리 없이 저장된 텍스트 보기
                                    </Text>
                                  </TouchableOpacity>
                                )}
                                {issue.availableActions.includes('remove_link') &&
                                  issue.excerptBlockId && (
                                    <TouchableOpacity
                                      onPress={() => {
                                        if (detachBrokenSourceLink(issue.noteId, issue.excerptBlockId!)) {
                                          showStatus(
                                            `✓ '${issue.noteTitle}'에서 끊어진 출처 연결을 제거하고 본문을 보존했습니다.`
                                          );
                                        }
                                      }}
                                      style={{
                                        backgroundColor: '#FEF2F2',
                                        paddingHorizontal: 8,
                                        paddingVertical: 4,
                                        borderRadius: 5,
                                        borderWidth: 1,
                                        borderColor: '#FCA5A5',
                                      }}
                                      accessibilityRole="button"
                                      accessibilityLabel={`연결 제거: ${issue.noteTitle}`}
                                    >
                                      <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#B91C1C' }}>
                                        연결 제거
                                      </Text>
                                    </TouchableOpacity>
                                  )}
                              </View>
                            </View>
                          );
                        })}
                      </View>
                    ))}
                  </View>
                </>
              );
            })()}

            {/* SECTION: 입력 · 오디오 · 햅틱 · 스타일러스 중앙 설정 + 활성 상태 요약 */}
            {(() => {
              const currentSnapStrength: CanvasSnapStrength = uiPrefs?.snapStrength || 'light';
              const isReducedMotion = Boolean(uiPrefs?.reducedMotion);
              const radialSide = penPrefs?.radialHandedness || 'right';
              const eraserAutoReturn = Boolean(penPrefs?.eraserAutoDeselect);

              return (
                <View style={styles.sectionCard}>
                  <View style={styles.sectionHeader}>
                    <PenTool size={16} color="#2563EB" />
                    <Text style={styles.sectionTitle}>입력 · 오디오 · 햅틱 · 스타일러스 설정</Text>
                  </View>

                  {/* 현재 활성 상태 한눈에 보기 */}
                  <View
                    style={{
                      flexDirection: 'row',
                      flexWrap: 'wrap',
                      gap: 6,
                      marginBottom: 10,
                      backgroundColor: '#F8FAFC',
                      borderRadius: 10,
                      padding: 8,
                      borderWidth: 1,
                      borderColor: '#E2E8F0',
                    }}
                  >
                    <Text style={styles.activeStatePill}>
                      입력: {stylusOnlyMode ? '펜 전용 ON' : '펜+터치 겸용'}
                    </Text>
                    <Text style={styles.activeStatePill}>
                      필기음: {writingSoundEnabled ? 'ON' : 'OFF'}
                    </Text>
                    <Text style={styles.activeStatePill}>
                      햅틱: {hapticsEnabled ? 'ON' : 'OFF'}
                    </Text>
                    <Text style={styles.activeStatePill}>
                      원형메뉴: {radialSide === 'left' ? '왼손잡이' : '오른손잡이'}
                    </Text>
                    <Text style={styles.activeStatePill}>
                      자석 스냅: {currentSnapStrength === 'off' ? '끔' : currentSnapStrength === 'strong' ? '강함' : '보통'}
                    </Text>
                    <Text style={styles.activeStatePill}>
                      모션 축소: {isReducedMotion ? 'ON' : 'OFF'}
                    </Text>
                  </View>

                  {/* 효과음 + 미리듣기 */}
                  <View style={styles.settingControlRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.settingControlLabel}>필기 사각사각 효과음 (ASMR)</Text>
                      <Text style={styles.settingControlSub}>종이 마찰음을 저지연으로 재생합니다.</Text>
                    </View>
                    <View style={styles.sectionToggleGroup}>
                      <TouchableOpacity
                        style={[
                          styles.toggleBtn,
                          { backgroundColor: '#FEF3C7', borderColor: '#FCD34D' },
                        ]}
                        accessibilityRole="button"
                        accessibilityLabel="필기 효과음 미리듣기"
                        onPress={() => {
                          playWritingSoundPreview();
                          showStatus('🔊 종이 필기 사각사각 효과음 미리듣기');
                        }}
                      >
                        <Text style={[styles.toggleBtnText, { color: '#B45309' }]}>미리듣기</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.toggleBtn, writingSoundEnabled && styles.toggleBtnActive]}
                        accessibilityRole="button"
                        accessibilityLabel={writingSoundEnabled ? '필기 효과음 끄기' : '필기 효과음 켜기'}
                        onPress={() => {
                          const next = !writingSoundEnabled;
                          setWritingSoundEnabled(next);
                          if (next) {
                            playWritingSoundPreview();
                            showStatus('✏️ 필기 사각사각 효과음이 켜졌습니다 (ON)');
                          } else {
                            showStatus('🔇 필기 사각사각 효과음이 꺼졌습니다 (OFF)');
                          }
                        }}
                      >
                        <Text style={[styles.toggleBtnText, writingSoundEnabled && styles.toggleBtnTextActive]}>
                          {writingSoundEnabled ? '효과음 ON' : '효과음 OFF'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>

                  {/* 스타일러스 + 햅틱 */}
                  <View style={styles.settingControlRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.settingControlLabel}>전용 펜 (Apple Pencil · S Pen) & 햅틱</Text>
                      <Text style={styles.settingControlSub}>펜은 필기, 손가락은 화면 이동으로 분리합니다.</Text>
                    </View>
                    <View style={styles.sectionToggleGroup}>
                      <TouchableOpacity
                        style={[styles.toggleBtn, stylusOnlyMode && styles.toggleBtnActive]}
                        accessibilityRole="button"
                        accessibilityLabel={stylusOnlyMode ? '전용 펜 모드 끄기' : '전용 펜 모드 켜기'}
                        onPress={() => {
                          const next = !stylusOnlyMode;
                          setStylusOnlyMode(next);
                          triggerHaptic('stylusDetected', true);
                          showStatus(
                            next
                              ? '✏️ 전용 펜 우선 모드 ON (펜=필기 · 손가락=화면 이동)'
                              : '👆 일반 터치 겸용 모드 (1손가락=필기 · 2손가락=이동/확대)'
                          );
                        }}
                      >
                        <Text style={[styles.toggleBtnText, stylusOnlyMode && styles.toggleBtnTextActive]}>
                          {stylusOnlyMode ? '펜=필기·손=이동 ON' : '펜 전용 OFF'}
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={[styles.toggleBtn, hapticsEnabled && styles.toggleBtnActive]}
                        accessibilityRole="button"
                        accessibilityLabel={hapticsEnabled ? '햅틱 진동 끄기' : '햅틱 진동 켜기'}
                        onPress={() => {
                          const next = !hapticsEnabled;
                          setHapticsEnabled(next);
                          if (next) {
                            triggerHaptic('shapeSnap', true);
                            showStatus('📳 촉각 햅틱 피드백이 켜졌습니다 (ON)');
                          } else {
                            showStatus('🔕 촉각 햅틱 피드백이 꺼졌습니다 (OFF)');
                          }
                        }}
                      >
                        <Text style={[styles.toggleBtnText, hapticsEnabled && styles.toggleBtnTextActive]}>
                          {hapticsEnabled ? '햅틱 ON' : '햅틱 OFF'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>

                  {/* 손잡이 위치 + 지우개 자동 복귀 + 모션/스냅 */}
                  <View style={styles.settingControlRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.settingControlLabel}>원형 펜 메뉴 & 지우개 동작</Text>
                      <Text style={styles.settingControlSub}>손 위치에 맞춰 빠른 메뉴와 지우개 복귀를 조정합니다.</Text>
                    </View>
                    <View style={styles.sectionToggleGroup}>
                      <TouchableOpacity
                        style={[styles.toggleBtn, radialSide === 'left' && styles.toggleBtnActive]}
                        accessibilityRole="button"
                        accessibilityLabel="원형 펜 메뉴 왼손잡이/오른손잡이 전환"
                        onPress={() => {
                          const nextHand = radialSide === 'left' ? 'right' : 'left';
                          setPenRadialHandednessAction?.(nextHand);
                        }}
                      >
                        <Text style={[styles.toggleBtnText, radialSide === 'left' && styles.toggleBtnTextActive]}>
                          {radialSide === 'left' ? '왼손잡이 배치' : '오른손잡이 배치'}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.toggleBtn, eraserAutoReturn && styles.toggleBtnActive]}
                        accessibilityRole="button"
                        accessibilityLabel="지우개 사용 후 이전 펜 자동 복귀 전환"
                        onPress={() => {
                          updatePenEraserPrefsAction?.({ eraserAutoDeselect: !eraserAutoReturn });
                        }}
                      >
                        <Text style={[styles.toggleBtnText, eraserAutoReturn && styles.toggleBtnTextActive]}>
                          {eraserAutoReturn ? '지우개 자동복귀 ON' : '지우개 자동복귀 OFF'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>

                  <View style={styles.settingControlRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.settingControlLabel}>자석 스냅 & 애니메이션 축소</Text>
                    </View>
                    <View style={styles.sectionToggleGroup}>
                      {(['off', 'light', 'strong'] as const).map((str) => (
                        <TouchableOpacity
                          key={str}
                          style={[styles.toggleBtn, currentSnapStrength === str && styles.toggleBtnActive]}
                          onPress={() => updateUiPrefs?.({ snapStrength: str })}
                          accessibilityRole="button"
                          accessibilityLabel={`자석 스냅 ${str}`}
                        >
                          <Text style={[styles.toggleBtnText, currentSnapStrength === str && styles.toggleBtnTextActive]}>
                            스냅 {str === 'off' ? '끔' : str === 'light' ? '보통' : '강함'}
                          </Text>
                        </TouchableOpacity>
                      ))}
                      <TouchableOpacity
                        style={[styles.toggleBtn, isReducedMotion && styles.toggleBtnActive]}
                        onPress={() => updateUiPrefs?.({ reducedMotion: !isReducedMotion })}
                        accessibilityRole="button"
                        accessibilityLabel="모션 축소 전환"
                      >
                        <Text style={[styles.toggleBtnText, isReducedMotion && styles.toggleBtnTextActive]}>
                          모션 축소 {isReducedMotion ? 'ON' : 'OFF'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>

                  <View style={[styles.gestureGuideBox, { marginTop: 6 }]}>
                    <Text style={styles.gestureGuideLine}>• 1손가락 터치: 바로 쓰기 (펜 전용 ON일 땐 손가락으로 화면 이동)</Text>
                    <Text style={styles.gestureGuideLine}>• 2손가락 드래그: 화면 자유 이동 + 핀치 확대/축소 (100% 스냅 진동)</Text>
                    <Text style={styles.gestureGuideLine}>• 2손가락 톡: 실행 취소(Undo) · 3손가락 톡: 다시 실행(Redo)</Text>
                  </View>
                </View>
              );
            })()}

            {/* SECTION 1: 환경설정 - 달력 음력 날짜 표시 설정 */}
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeader}>
                <Moon size={16} color="#2563EB" />
                <Text style={styles.sectionTitle}>달력 음력 날짜 표시</Text>
              </View>
              <Text style={styles.sectionDesc}>
                달력 화면에서 음력 날짜 및 전통 명절을 어떻게 표시할지 선택하세요.
              </Text>

              <View style={styles.radioGroup}>
                {LUNAR_OPTIONS.map((opt) => {
                  const isSelected = lunarDisplayMode === opt.id;
                  return (
                    <TouchableOpacity
                      key={opt.id}
                      style={[styles.radioItem, isSelected && styles.radioItemSelected]}
                      onPress={() => setLunarDisplayMode(opt.id)}
                      activeOpacity={0.7}
                    >
                      <View style={[styles.radioCircle, isSelected && styles.radioCircleSelected]}>
                        {isSelected && <View style={styles.radioInnerDot} />}
                      </View>
                      <View style={styles.radioTextWrap}>
                        <Text style={[styles.radioLabel, isSelected && styles.radioLabelSelected]}>
                          {opt.label}
                        </Text>
                        <Text style={styles.radioDesc}>{opt.desc}</Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* SECTION 2: 자동 백업 옵션 & 최근 자동 스냅샷 */}
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeaderRow}>
                <View style={styles.sectionHeaderInline}>
                  <ShieldCheck size={16} color="#059669" />
                  <Text style={styles.sectionTitle}>자동 백업 (Auto-Backup)</Text>
                </View>
                <TouchableOpacity
                  style={[styles.toggleBtn, autoBackupEnabled && styles.toggleBtnActive]}
                  accessibilityRole="button"
                  accessibilityLabel={autoBackupEnabled ? '자동 백업 끄기' : '자동 백업 켜기'}
                  onPress={() => setAutoBackupEnabled(!autoBackupEnabled)}
                >
                  <Text style={[styles.toggleBtnText, autoBackupEnabled && styles.toggleBtnTextActive]}>
                    {autoBackupEnabled ? '자동 백업 켜짐' : '꺼짐'}
                  </Text>
                </TouchableOpacity>
              </View>

              <Text style={styles.sectionDesc}>
                메모를 작성하거나 변경할 때마다 데이터 손실 방지를 위해 로컬에 안전한 스냅샷을 자동 보관합니다.
              </Text>

              {autoBackups.length > 0 ? (
                <View style={styles.snapshotList}>
                  <Text style={styles.snapshotHeading}>최근 자동 백업 기록 (최대 5개):</Text>
                  {autoBackups.map((snap) => (
                    <View key={snap.timestamp} style={styles.snapshotRow}>
                      <View style={styles.snapshotInfo}>
                        <Clock size={13} color="#64748B" />
                        <Text style={styles.snapshotDate}>{snap.dateStr}</Text>
                        <Text style={styles.snapshotCount}>({snap.noteCount}개 메모)</Text>
                      </View>
                      <TouchableOpacity
                        style={styles.snapshotRestoreBtn}
                        onPress={() => handleRestoreSnapshot(snap)}
                      >
                        <RotateCcw size={12} color="#2563EB" />
                        <Text style={styles.snapshotRestoreText}>복원</Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>

            {/* SECTION 3: 기기 이전 & 백업 파일 만들기 · 불러오기 (Primary) */}
            <View style={styles.sectionCard} onLayout={(event) => { backupFileSectionY.current = event.nativeEvent.layout.y; }}>
              <View style={styles.sectionHeader}>
                <Share2 size={16} color="#D97706" />
                <Text style={styles.sectionTitle}>백업 파일 만들기 & 불러오기 (기본 경로)</Text>
              </View>
              <Text style={styles.sectionDesc}>
                먼저 백업 범위를 고른 뒤, 전송용 백업 파일(.json)을 저장하거나 외부 백업 파일을 불러오세요.
              </Text>

              {/* 단순화된 초기 선택: 전체 백업 vs 보드 선택 */}
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
                <TouchableOpacity
                  onPress={() => {
                    setExportChoiceMode('all');
                    setSelectedExportBoards([]);
                    setPendingMissingPdfExport(null);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="전체 백업 선택"
                  style={{
                    flex: 1,
                    paddingVertical: 8,
                    borderRadius: 8,
                    alignItems: 'center',
                    backgroundColor: exportChoiceMode === 'all' && selectedExportBoards.length === 0 ? '#0F172A' : '#F1F5F9',
                    borderWidth: 1,
                    borderColor: exportChoiceMode === 'all' && selectedExportBoards.length === 0 ? '#0F172A' : '#CBD5E1',
                  }}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '800',
                      color: exportChoiceMode === 'all' && selectedExportBoards.length === 0 ? '#FFFFFF' : '#334155',
                    }}
                  >
                    전체 백업
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => {
                    setExportChoiceMode('boards');
                    if (selectedExportBoards.length === 0) {
                      const firstCustomBoard = boards.find((b) => b.id !== 'all');
                      if (firstCustomBoard) {
                        setSelectedExportBoards([firstCustomBoard.id]);
                      }
                    }
                    setPendingMissingPdfExport(null);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="보드 선택 백업"
                  style={{
                    flex: 1,
                    paddingVertical: 8,
                    borderRadius: 8,
                    alignItems: 'center',
                    backgroundColor: exportChoiceMode === 'boards' || selectedExportBoards.length > 0 ? '#2563EB' : '#F1F5F9',
                    borderWidth: 1,
                    borderColor: exportChoiceMode === 'boards' || selectedExportBoards.length > 0 ? '#1D4ED8' : '#CBD5E1',
                  }}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '800',
                      color: exportChoiceMode === 'boards' || selectedExportBoards.length > 0 ? '#FFFFFF' : '#334155',
                    }}
                  >
                    보드 선택
                  </Text>
                </TouchableOpacity>
              </View>

              {/* 내보내기 보드 범위 및 저장 전 사전 요약 */}
              <View
                style={{
                  backgroundColor: '#F8FAFC',
                  borderRadius: 9,
                  padding: 10,
                  borderWidth: 1,
                  borderColor: '#E2E8F0',
                  marginBottom: 10,
                  gap: 7,
                }}
              >
                {boards.filter((b) => b.id !== 'all').length > 0 && (
                  <>
                    <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#1E293B' }}>
                      보드 범위 선택 (개별 보드 탭 시 해당 보드만 포함)
                    </Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                      <TouchableOpacity
                        onPress={() => {
                          setExportChoiceMode('all');
                          setSelectedExportBoards([]);
                          setPendingMissingPdfExport(null);
                        }}
                        style={{
                          paddingHorizontal: 9,
                          paddingVertical: 4,
                          borderRadius: 999,
                          backgroundColor: selectedExportBoards.length === 0 ? '#0F172A' : '#FFFFFF',
                          borderWidth: 1,
                          borderColor: selectedExportBoards.length === 0 ? '#0F172A' : '#CBD5E1',
                        }}
                        accessibilityRole="button"
                        accessibilityLabel="전체 보드 내보내기"
                      >
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: '700',
                            color: selectedExportBoards.length === 0 ? '#FFFFFF' : '#334155',
                          }}
                        >
                          {selectedExportBoards.length === 0 ? '✓ ' : ''}전체 보드
                        </Text>
                      </TouchableOpacity>
                      {boards
                        .filter((b) => b.id !== 'all')
                        .map((b) => {
                          const isSel = selectedExportBoards.includes(b.id);
                          return (
                            <TouchableOpacity
                              key={b.id}
                              onPress={() => {
                                setPendingMissingPdfExport(null);
                                setSelectedExportBoards((prev) => {
                                  const next = prev.includes(b.id)
                                    ? prev.filter((id) => id !== b.id)
                                    : [...prev, b.id];
                                  setExportChoiceMode(next.length > 0 ? 'boards' : 'all');
                                  return next;
                                });
                              }}
                              style={{
                                paddingHorizontal: 9,
                                paddingVertical: 4,
                                borderRadius: 999,
                                backgroundColor: isSel ? '#2563EB' : '#FFFFFF',
                                borderWidth: 1,
                                borderColor: isSel ? '#1D4ED8' : '#CBD5E1',
                              }}
                              accessibilityRole="button"
                              accessibilityLabel={`내보내기 보드 ${b.name}`}
                            >
                              <Text
                                style={{
                                  fontSize: 11,
                                  fontWeight: '700',
                                  color: isSel ? '#FFFFFF' : '#334155',
                                }}
                              >
                                {isSel ? '✓ ' : ''}
                                {b.name}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                    </View>
                  </>
                )}

                {/* 저장 전 사전 요약: 누락 첨부 & 다른 보드 연결 */}
                <View style={{ gap: 5, marginTop: 2 }}>
                  <Text style={{ fontSize: 11, color: '#334155', fontWeight: '700' }}>
                    포함 범위:{' '}
                    {exportScopePreview
                      ? `메모 ${exportScopePreview.exportedNoteCount}개 · 복습 카드 ${exportScopePreview.exportedFlashcardCount}장 · 위젯 ${exportScopePreview.exportedWidgetCount}개 · 캔버스 연결 ${exportScopePreview.includedCanvasLinkCount}건`
                      : `메모 ${preSaveExportCheck.scopedNotesCount}개`}
                  </Text>
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '700',
                      color:
                        preSaveExportCheck.assets.missingAttachments.length > 0 ||
                        preSaveExportCheck.linkHealth.counts.missingBackupAttachmentCount > 0
                          ? '#B45309'
                          : '#047857',
                    }}
                  >
                    {preSaveExportCheck.assets.missingAttachments.length > 0 ||
                    preSaveExportCheck.linkHealth.counts.missingBackupAttachmentCount > 0
                      ? `⚠️ 저장 전 누락 첨부 감지: 누락 자산 ${Math.max(
                          preSaveExportCheck.assets.missingAttachments.length,
                          preSaveExportCheck.linkHealth.counts.missingBackupAttachmentCount
                        )}건`
                      : '✓ 저장 전 첨부(PDF 원본·사진·녹음) 상태 정상'}
                  </Text>

                  {exportScopePreview && exportScopePreview.crossBoardLinks.length > 0 && (
                    <View
                      style={{
                        backgroundColor: '#FEF3C7',
                        borderRadius: 7,
                        padding: 8,
                        borderWidth: 1,
                        borderColor: '#FDE68A',
                        gap: 4,
                      }}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#92400E' }}>
                        🔗 다른 보드에 걸친 연결 {exportScopePreview.crossBoardLinks.length}건 (
                        {exportScopePreview.crossBoardLinks[0].fromTitle} ↔{' '}
                        {exportScopePreview.crossBoardLinks[0].toTitle})
                      </Text>
                      <TouchableOpacity
                        onPress={() => setExportIncludeCrossBoardLinks((v) => !v)}
                        accessibilityRole="button"
                        accessibilityLabel="다른 보드에 걸친 연결 포함 여부 전환"
                        style={{
                          alignSelf: 'flex-start',
                          paddingHorizontal: 8,
                          paddingVertical: 4,
                          borderRadius: 6,
                          backgroundColor: exportIncludeCrossBoardLinks ? '#D97706' : '#FFFFFF',
                          borderWidth: 1,
                          borderColor: exportIncludeCrossBoardLinks ? '#B45309' : '#FCD34D',
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 10.5,
                            fontWeight: '700',
                            color: exportIncludeCrossBoardLinks ? '#FFFFFF' : '#92400E',
                          }}
                        >
                          {exportIncludeCrossBoardLinks
                            ? '✓ 다른 보드 연결 메타 포함'
                            : '다른 보드 연결 제외 (권장)'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )}

                  {exportScopePreview && exportScopePreview.isSelective && (
                    <TouchableOpacity
                      onPress={() => setExportIncludeCalendarStickers((v) => !v)}
                      accessibilityRole="button"
                      accessibilityLabel="내보내기에 공통 달력 스티커 포함 전환"
                      style={{
                        alignSelf: 'flex-start',
                        paddingHorizontal: 8,
                        paddingVertical: 4,
                        borderRadius: 6,
                        backgroundColor: exportIncludeCalendarStickers ? '#0F766E' : '#FFFFFF',
                        borderWidth: 1,
                        borderColor: exportIncludeCalendarStickers ? '#0F766E' : '#CBD5E1',
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 10.5,
                          fontWeight: '700',
                          color: exportIncludeCalendarStickers ? '#FFFFFF' : '#475569',
                        }}
                      >
                        {exportIncludeCalendarStickers
                          ? '✓ 공통 달력 스티커 포함됨'
                          : '공통 달력 스티커 제외 (보드 데이터만)'}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>

              {/* 누락된 PDF 원본 사전 경고 및 선택 패널 */}
              {renderMissingPdfWarningCard('file')}

              <View style={styles.fileActionRow}>
                <TouchableOpacity
                  style={[styles.primaryActionBtn, isExportingBackup && { opacity: 0.55 }]}
                  onPress={handleExportFile}
                  disabled={isExportingBackup}
                  accessibilityRole="button"
                  accessibilityState={{ busy: isExportingBackup, disabled: isExportingBackup }}
                >
                  <Download size={16} color="#FFFFFF" />
                  <Text style={styles.primaryActionText}>
                    {isExportingBackup ? '백업 준비 중…' : lastExportErrorMode === 'file' ? '파일 백업 다시 시도' : '백업 파일로 저장 / 공유'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity style={styles.secondaryActionBtn} onPress={handleImportFile} accessibilityRole="button">
                  <FolderOpen size={16} color="#0F172A" />
                  <Text style={styles.secondaryActionText}>파일에서 불러오기</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* SECTION 4 (고급): 원본 JSON 텍스트 복사 / 붙여넣기 */}
            <View style={styles.sectionCard}>
              <TouchableOpacity
                style={styles.sectionHeaderRow}
                onPress={() => setShowAdvancedJson((v) => !v)}
                accessibilityRole="button"
                accessibilityLabel="고급 원본 JSON 섹션 토글"
              >
                <View style={styles.sectionHeaderInline}>
                  <Database size={16} color="#64748B" />
                  <Text style={styles.sectionTitle}>고급: 원본 JSON 텍스트 복사 / 붙여넣기</Text>
                </View>
                {showAdvancedJson ? (
                  <ChevronUp size={16} color="#64748B" />
                ) : (
                  <ChevronDown size={16} color="#64748B" />
                )}
              </TouchableOpacity>

              {showAdvancedJson && (
                <>
                  {renderMissingPdfWarningCard('text')}

                  <View style={styles.fileActionRow}>
                    <TouchableOpacity
                      style={styles.textActionBtn}
                      onPress={handleExportText}
                      disabled={isExportingBackup}
                      accessibilityRole="button"
                      accessibilityLabel="백업 JSON 생성 및 복사"
                    >
                      <Download size={14} color="#334155" />
                      <Text style={styles.textActionText}>JSON 생성 / 복사</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.textActionBtn}
                      onPress={handleImportText}
                      accessibilityRole="button"
                      accessibilityLabel="아래 텍스트로 복원"
                    >
                      <Upload size={14} color="#334155" />
                      <Text style={styles.textActionText}>아래 텍스트로 복원</Text>
                    </TouchableOpacity>
                  </View>

                  {copyFailedPayload && (
                    <TouchableOpacity
                      style={[styles.textActionBtn, { marginTop: 6, backgroundColor: '#FEF2F2', borderColor: '#FCA5A5' }]}
                      onPress={() => {
                        void executePreparedExport(
                          'text',
                          copyFailedPayload.json,
                          copyFailedPayload.missingPdfCount,
                          copyFailedPayload.noteCount,
                          copyFailedPayload.recordExternal
                        ).catch(() => showError('JSON 백업을 다시 복사하지 못했습니다.'));
                      }}
                      accessibilityRole="button"
                      accessibilityLabel="JSON 복사 다시 시도"
                    >
                      <RefreshCw size={13} color="#DC2626" />
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#DC2626' }}>
                        클립보드 복사 다시 시도
                      </Text>
                    </TouchableOpacity>
                  )}

                  {copiedMsg && (
                    <Text style={styles.copiedNotice}>
                      ✓ 클립보드에 JSON 백업 데이터가 복사되었습니다!
                    </Text>
                  )}

                  <TextInput
                    style={styles.jsonInput}
                    multiline
                    placeholder="백업 JSON 텍스트를 여기에 붙여넣거나 확인할 수 있습니다."
                    placeholderTextColor="#94A3B8"
                    accessibilityLabel="백업 JSON 텍스트 입력"
                    value={jsonText}
                    onChangeText={(nextText) => {
                      setJsonText(nextText);
                      setStandaloneDiffReport(null);
                      setJsonValidationError(null);
                      setErrorMsg(null);
                      setStatusMsg(null);
                    }}
                  />

                  {jsonValidationError && (
                    <View
                      accessibilityRole="alert"
                      style={{
                        marginTop: 6,
                        paddingHorizontal: 10,
                        paddingVertical: 8,
                        borderRadius: 8,
                        backgroundColor: '#FEF2F2',
                        borderWidth: 1,
                        borderColor: '#FECACA',
                      }}
                    >
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#DC2626' }}>
                        ⚠️ {jsonValidationError}
                      </Text>
                    </View>
                  )}

                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                    <TouchableOpacity
                      style={styles.textActionBtn}
                      accessibilityRole="button"
                      accessibilityLabel="붙여넣은 JSON과 현재 작업 비교"
                      onPress={() => {
                        setStandaloneDiffReport(null);
                        setJsonValidationError(null);
                        if (!jsonText.trim()) {
                          const msg = '비교할 백업 JSON을 먼저 붙여넣어 주세요.';
                          setJsonValidationError(msg);
                          showError(msg);
                          return;
                        }
                        const report = compareBackupPayloads(jsonText, notes);
                        if (!report.ok) {
                          setStandaloneDiffReport(null);
                          setJsonValidationError(report.error);
                          showError(report.error);
                          return;
                        }
                        setJsonValidationError(null);
                        setStandaloneDiffReport(report);
                        showStatus(`✓ 백업 비교 완료: ${report.summaryText}`);
                      }}
                    >
                      <Text style={styles.textActionText}>현재 상태와 JSON 비교</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.textActionBtn}
                      accessibilityRole="button"
                      accessibilityLabel="기기 이전 검증 목록 토글"
                      onPress={() => setShowMigrationChecklist((v) => !v)}
                    >
                      <Text style={styles.textActionText}>
                        {showMigrationChecklist ? '이전 검증표 닫기' : '기기 이전 검증 목록'}
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {standaloneDiffReport && (
                    <View style={{ marginTop: 8, padding: 9, borderRadius: 8, backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#CBD5E1', gap: 3 }}>
                      <Text style={{ fontSize: 11, fontWeight: '800', color: '#0F172A' }}>
                        백업 비교 결과: {standaloneDiffReport.summaryText}
                      </Text>
                      {standaloneDiffReport.modified.slice(0, 4).map((m) => (
                        <Text key={`mod_${m.id}`} style={{ fontSize: 10.5, color: '#334155' }}>
                          • 수정됨: {m.title} ({m.changeDetails.join(', ')})
                        </Text>
                      ))}
                      {standaloneDiffReport.removed.slice(0, 4).map((r) => (
                        <Text key={`rem2_${r.id}`} style={{ fontSize: 10.5, color: '#DC2626' }}>
                          • 현재 없음: {r.title}
                        </Text>
                      ))}
                    </View>
                  )}

                  {showMigrationChecklist && migrationReport && (
                    <View style={{ marginTop: 8, padding: 10, borderRadius: 9, backgroundColor: migrationReport.readiness === 'ready' ? '#F0FDF4' : '#FFFBEB', borderWidth: 1, borderColor: migrationReport.readiness === 'ready' ? '#86EFAC' : '#FDE68A', gap: 5 }}>
                      <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#0F172A' }}>
                        📱 기기 이전 검증 체크리스트 ({migrationReport.readiness === 'ready' ? '이전 준비 완료' : '일부 확인 필요'})
                      </Text>
                      {migrationReport.items.map((item) => (
                        <Text
                          key={item.id}
                          style={{
                            fontSize: 10.5,
                            fontWeight: '600',
                            color: item.status === 'pass' ? '#166534' : '#B45309',
                          }}
                        >
                          {item.status === 'pass' ? '✓' : '⚠️'} {item.label}: {item.detail}
                        </Text>
                      ))}
                    </View>
                  )}
                </>
              )}
            </View>

            {/* SECTION 5: 안전 복구 도구 (데이터 보존 · 다시 시도 / 복원 / 현재 데이터 복사) */}
            <View style={styles.recoveryCard}>
              <View style={styles.sectionHeader}>
                <ShieldCheck size={16} color="#1D4ED8" />
                <Text style={[styles.sectionTitle, { color: '#1E3A8A' }]}>
                  안전 복구 도구 (데이터 보존)
                </Text>
              </View>
              <Text style={styles.sectionDesc}>
                초기화 없이 현재 데이터를 로컬에 다시 저장하거나, 최근 스냅샷으로 복원하거나, 현재 메모를 클립보드에 안전 복사해 둘 수 있습니다.
              </Text>
              <View style={styles.recoveryBtnRow}>
                <TouchableOpacity
                  style={styles.recoveryActionBtn}
                  onPress={() => {
                    void handleSaveLocalSnapshotNow();
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="저장 다시 시도"
                >
                  <RefreshCw size={13} color="#1D4ED8" />
                  <Text style={styles.recoveryActionText}>저장 다시 시도</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.recoveryActionBtn}
                  onPress={() => {
                    if (autoBackups.length > 0) {
                      handleRestoreSnapshot(autoBackups[0]);
                    } else {
                      showError('복원할 로컬 자동 백업 스냅샷이 아직 없습니다.');
                    }
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="최근 자동 백업으로 복원"
                >
                  <RotateCcw size={13} color="#1D4ED8" />
                  <Text style={styles.recoveryActionText}>최근 스냅샷 복원</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.recoveryActionBtn}
                  onPress={() => {
                    void handleCopyCurrentDataSafeCopy();
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="현재 데이터 복사해 두기"
                >
                  <Copy size={13} color="#1D4ED8" />
                  <Text style={styles.recoveryActionText}>현재 데이터 복사</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* SECTION 6: 위험 구역 — 공장 초기화 (Factory Reset) */}
            <View style={styles.dangerResetCard}>
              <View style={styles.sectionHeader}>
                <AlertTriangle size={16} color="#DC2626" />
                <Text style={[styles.sectionTitle, { color: '#991B1B' }]}>
                  위험 구역 · 초기화 (Factory Reset)
                </Text>
              </View>
              <Text style={styles.dangerResetDesc}>
                현재 작성한 모든 메모와 설정을 덮어쓰고 초기 예시 가이드 메모로 되돌립니다. 진행 전 위 '현재 데이터 복사' 또는 백업 파일 저장을 권장합니다.
              </Text>
              <TouchableOpacity style={styles.resetBtn} onPress={handleResetData}>
                <RotateCcw size={15} color="#DC2626" />
                <Text style={styles.resetBtnText}>예시 가이드 메모로 초기화</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalCard: {
    width: '100%',
    maxWidth: 480,
    maxHeight: '88%',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 18,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.25,
    shadowRadius: 20,
    elevation: 10,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
  },
  closeBtn: {
    padding: 4,
  },
  contentScroll: {
    flexGrow: 0,
  },
  statusToast: {
    backgroundColor: '#DCFCE7',
    borderWidth: 1,
    borderColor: '#86EFAC',
    borderRadius: 8,
    padding: 8,
    marginBottom: 10,
  },
  statusToastText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#166534',
    textAlign: 'center',
  },
  errorToast: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 8,
    padding: 8,
    marginBottom: 10,
  },
  errorToastText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#B91C1C',
    textAlign: 'center',
  },
  restorePreviewCard: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1.5,
    borderColor: '#93C5FD',
    borderRadius: 14,
    padding: 13,
    marginBottom: 14,
    gap: 10,
  },
  restorePreviewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  restorePreviewTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#1E3A8A',
  },
  restoreMetaBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    padding: 10,
    gap: 4,
    borderWidth: 1,
    borderColor: '#DBEAFE',
  },
  restoreMetaLine: {
    fontSize: 11.5,
    color: '#334155',
    lineHeight: 17,
  },
  restoreMetaStrong: {
    fontWeight: '700',
    color: '#0F172A',
  },
  restoreImpactBox: {
    backgroundColor: '#FFFBEB',
    borderRadius: 10,
    padding: 10,
    gap: 3,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  restoreImpactTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#92400E',
    marginBottom: 2,
  },
  restoreImpactDetail: {
    fontSize: 11.5,
    color: '#78350F',
    lineHeight: 16,
  },
  restoreSafetyNote: {
    marginTop: 4,
    fontSize: 11,
    fontWeight: '600',
    color: '#047857',
    lineHeight: 15,
  },
  restoreActionRow: {
    flexDirection: 'row',
    gap: 8,
  },
  restoreCancelBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 9,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  restoreCancelText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#475569',
  },
  restoreConfirmBtn: {
    flex: 1.6,
    flexDirection: 'row',
    gap: 5,
    paddingVertical: 9,
    borderRadius: 9,
    backgroundColor: '#2563EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  restoreConfirmText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  statsCard: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 12,
    alignItems: 'center',
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  statsLabel: {
    fontSize: 11,
    color: '#64748B',
    marginBottom: 2,
  },
  statsNumber: {
    fontSize: 20,
    fontWeight: '800',
    color: '#0F172A',
  },
  sectionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 8,
  },
  sectionHeaderInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  sectionToggleGroup: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
  },
  sectionDesc: {
    fontSize: 11.5,
    color: '#64748B',
    lineHeight: 16,
    marginBottom: 10,
  },
  gestureGuideBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 3,
  },
  gestureGuideLine: {
    fontSize: 11,
    color: '#334155',
    fontWeight: '600',
    lineHeight: 16,
  },
  radioGroup: {
    gap: 8,
  },
  radioItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 10,
  },
  radioItemSelected: {
    backgroundColor: '#EFF6FF',
    borderColor: '#3B82F6',
  },
  radioCircle: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: '#94A3B8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioCircleSelected: {
    borderColor: '#2563EB',
  },
  radioInnerDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#2563EB',
  },
  radioTextWrap: {
    flex: 1,
  },
  radioLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#334155',
  },
  radioLabelSelected: {
    color: '#1D4ED8',
  },
  radioDesc: {
    fontSize: 10.5,
    color: '#64748B',
    marginTop: 2,
  },
  toggleBtn: {
    backgroundColor: '#F1F5F9',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  toggleBtnActive: {
    backgroundColor: '#DCFCE7',
    borderColor: '#86EFAC',
  },
  toggleBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
  },
  toggleBtnTextActive: {
    color: '#166534',
  },
  snapshotList: {
    marginTop: 6,
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    padding: 8,
  },
  snapshotHeading: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
    marginBottom: 6,
  },
  snapshotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 5,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  snapshotInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  snapshotDate: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#1E293B',
  },
  snapshotCount: {
    fontSize: 10.5,
    color: '#64748B',
  },
  snapshotRestoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  snapshotRestoreText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#2563EB',
  },
  fileActionRow: {
    flexDirection: 'row',
    gap: 8,
  },
  primaryActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#0F172A',
    paddingVertical: 10,
    borderRadius: 10,
  },
  primaryActionText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  secondaryActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#F1F5F9',
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  secondaryActionText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0F172A',
  },
  textActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#F8FAFC',
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  textActionText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#334155',
  },
  copiedNotice: {
    color: '#059669',
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
    marginTop: 6,
  },
  jsonInput: {
    height: 70,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    padding: 8,
    fontSize: 10.5,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    color: '#334155',
    textAlignVertical: 'top',
    marginTop: 8,
  },
  resetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    marginTop: 4,
    marginBottom: 8,
  },
  resetBtnText: {
    color: '#DC2626',
    fontSize: 12,
    fontWeight: '600',
  },
  activeStatePill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#EEF2FF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    marginBottom: 8,
  },
  settingControlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 8,
  },
  settingControlLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1E293B',
  },
  settingControlSub: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
    lineHeight: 16,
  },
  recoveryCard: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 10,
    gap: 8,
  },
  recoveryBtnRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  recoveryActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#EEF2FF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
  },
  recoveryActionText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#4338CA',
  },
  dangerResetCard: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    marginTop: 4,
    marginBottom: 8,
    gap: 6,
  },
  dangerResetDesc: {
    fontSize: 11,
    color: '#991B1B',
    lineHeight: 16,
  },
});
