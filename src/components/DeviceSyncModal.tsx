import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  TextInput,
  Platform,
  ScrollView,
} from 'react-native';
import {
  Share2,
  Download,
  Upload,
  Copy,
  Check,
  X,
  Smartphone,
  HardDrive,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  ShieldCheck,
} from 'lucide-react-native';
import { useNoteStore } from '../store/useNoteStore';
import { validateBackupPayload } from '../utils/backupInspector';
import {
  exportAndShareBackupFile,
  pickAndReadBackupFile,
  recordExternalBackupMeta,
} from '../utils/autoBackup';
import { buildDeviceMigrationReport } from '../utils/schemaMigration';
import { collectSyncPdfBinariesForNotes } from '../utils/pdfEngine';
import { copyTextToClipboard } from '../utils/textClipboard';
import { useWebEscapeKey } from '../utils/useWebEscapeKey';

interface DeviceSyncModalProps {
  visible: boolean;
  onClose: () => void;
}

interface PostImportCheckItem {
  id: string;
  label: string;
  detail: string;
  ok: boolean;
}

export const DeviceSyncModal: React.FC<DeviceSyncModalProps> = ({ visible, onClose }) => {
  const noteCount = useNoteStore((s) => s.notes.length);
  const {
    exportAllData,
    prepareCompleteProjectBackup,
    importAllData,
    recordExternalBackupStatus,
  } = useNoteStore.getState();
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const [importText, setImportText] = useState('');
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [showAdvancedJson, setShowAdvancedJson] = useState(false);
  const [pendingPartialConfirm, setPendingPartialConfirm] = useState<{
    mode: 'file' | 'copy';
    json: string;
    missingCount: number;
    pdfBinaryCount: number;
    noteCount: number;
  } | null>(null);
  const [postImportChecklist, setPostImportChecklist] = useState<{
    sourceLabel: string;
    schemaVersion: number;
    items: PostImportCheckItem[];
  } | null>(null);

  useEffect(() => {
    if (!visible) {
      setPendingPartialConfirm(null);
      setPostImportChecklist(null);
      setCopyFailed(false);
    }
  }, [visible]);

  const importPreview = React.useMemo(() => {
    const trimmed = importText.trim();
    if (!trimmed) return null;
    const checked = validateBackupPayload(trimmed);
    if (!checked.valid || !checked.data) {
      return { valid: false as const, error: checked.error || '올바른 백업 JSON 형식이 아닙니다.' };
    }
    const d = checked.data;
    const schemaVer = d.schemaVersion ?? 1;
    const boardCount = d.boards?.length ?? 0;
    const pdfBinCount = d.pdfBinaries ? Object.keys(d.pdfBinaries).length : 0;
    const packCount = d.studyPacks?.length ?? 0;
    const extraParts: string[] = [`Schema v${schemaVer}`, `메모 ${d.notes.length}개`];
    if (boardCount > 0) extraParts.push(`보드 ${boardCount}개`);
    if (pdfBinCount > 0) extraParts.push(`첨부 PDF ${pdfBinCount}개`);
    if (packCount > 0) extraParts.push(`학습 팩 ${packCount}개`);
    return {
      valid: true as const,
      summary: extraParts.join(' · '),
      noteCount: d.notes.length,
      schemaVersion: schemaVer,
    };
  }, [importText]);

  useWebEscapeKey(visible, onClose);

  if (!visible) return null;

  const prepareTransferPayload = async (mode: 'file' | 'copy') => {
    if (typeof prepareCompleteProjectBackup === 'function') {
      const prepared = await prepareCompleteProjectBackup();
      const validated = validateBackupPayload(prepared.json);
      const pdfBinaryCount = validated.data?.pdfBinaries
        ? Object.keys(validated.data.pdfBinaries).length
        : 0;
      const exportedNotesCount = validated.data?.notes.length ?? noteCount;
      if (prepared.missingDocIds.length > 0) {
        setPendingPartialConfirm({
          mode,
          json: prepared.json,
          missingCount: prepared.missingDocIds.length,
          pdfBinaryCount,
          noteCount: exportedNotesCount,
        });
        return null;
      }
      return {
        json: prepared.json,
        missingCount: 0,
        pdfBinaryCount,
        noteCount: exportedNotesCount,
      };
    }
    return {
      json: exportAllData(),
      missingCount: 0,
      pdfBinaryCount: 0,
      noteCount,
    };
  };

  const executeFileTransfer = async (
    jsonData: string,
    missingCount: number,
    pdfBinaryCount: number,
    exportedCount: number
  ) => {
    const ok = await exportAndShareBackupFile(jsonData);
    if (!ok) {
      setImportStatus(
        '❌ 이 환경에서 기기 공유/파일 내보내기를 완료하지 못했습니다. 아래 고급 JSON 복사를 이용해 주세요.'
      );
      return;
    }
    await recordExternalBackupMeta({
      mode: 'file',
      noteCount: exportedCount,
      pdfBinaryCount,
      missingPdfCount: missingCount,
    });
    recordExternalBackupStatus?.(missingCount === 0);
    setImportStatus(
      missingCount > 0
        ? `✅ 부분 기기 이전 파일 생성 완료 (누락 PDF 원본 ${missingCount}개 제외)`
        : '✅ 기기 이전 백업 파일(.json)이 생성/공유되었습니다!'
    );
  };

  const executeCopyTransfer = async (
    jsonData: string,
    missingCount: number,
    pdfBinaryCount: number,
    exportedCount: number
  ) => {
    const ok = await copyTextToClipboard(jsonData);
    if (ok) {
      setCopied(true);
      setCopyFailed(false);
      await recordExternalBackupMeta({
        mode: 'text',
        noteCount: exportedCount,
        pdfBinaryCount,
        missingPdfCount: missingCount,
      });
      recordExternalBackupStatus?.(missingCount === 0);
      setTimeout(() => setCopied(false), 2500);
    } else {
      setCopyFailed(true);
      setImportStatus('❌ 클립보드에 백업 데이터를 복사하지 못했습니다. 다시 시도해 주세요.');
    }
  };

  // 1. 기본 경로: 기기 이전 백업 파일 생성/공유
  const handleCreateTransferFile = async () => {
    try {
      setPendingPartialConfirm(null);
      const prepared = await prepareTransferPayload('file');
      if (!prepared) return;
      await executeFileTransfer(
        prepared.json,
        prepared.missingCount,
        prepared.pdfBinaryCount,
        prepared.noteCount
      );
    } catch {
      setImportStatus('❌ 기기 이전 파일을 생성하지 못했습니다.');
    }
  };

  // 2. 고급 경로: 클립보드로 전체 데이터 백업 복사
  const handleCopyBackup = async () => {
    try {
      setPendingPartialConfirm(null);
      const prepared = await prepareTransferPayload('copy');
      if (!prepared) return;
      await executeCopyTransfer(
        prepared.json,
        prepared.missingCount,
        prepared.pdfBinaryCount,
        prepared.noteCount
      );
    } catch {
      setCopyFailed(true);
      setImportStatus('❌ 백업 데이터를 준비하는 중 오류가 발생했습니다.');
    }
  };

  const applyValidatedImport = async (rawJson: string, sourceLabel: string) => {
    const checked = validateBackupPayload(rawJson);
    if (!checked.valid || !checked.data) {
      setImportStatus(`❌ ${checked.error || '올바른 백업 JSON 형식이 아닙니다.'}`);
      return false;
    }
    const success = await importAllData(rawJson);
    if (success) {
      const liveState = useNoteStore.getState();
      const report = buildDeviceMigrationReport(
        liveState.notes,
        liveState.boards,
        collectSyncPdfBinariesForNotes(liveState.notes),
        liveState.studyPacks,
        liveState.ocrGlossary
      );
      const activeReminders = liveState.notes.filter(
        (n) => !n.isDeleted && n.reminder && !n.reminder.isCompleted
      ).length;
      const stickerDays = Object.keys(liveState.calendarDateStickers || {}).length;
      const schemaVer = checked.data.schemaVersion ?? 1;

      setPostImportChecklist({
        sourceLabel,
        schemaVersion: schemaVer,
        items: [
          {
            id: 'notes_boards',
            label: '메모 · 보드 복원',
            detail: `활성 메모 ${report.activeNoteCount}개 · 보드 ${report.boardCount}개 (Schema v${schemaVer})`,
            ok: true,
          },
          {
            id: 'pdf_assets',
            label: 'PDF 원본 · 첨부 자산',
            detail:
              report.missingPdfBinaryCount === 0 &&
              report.externalImageCount === 0 &&
              report.externalAudioCount === 0
                ? `PDF 원본 ${report.embeddedPdfBinaryCount}건 · 첨부 자산 정상`
                : `PDF 원본 누락 ${report.missingPdfBinaryCount}건 · 외부 경로 이미지 ${report.externalImageCount}장 / 음성 ${report.externalAudioCount}건 (백업 설정에서 재연결 가능)`,
            ok:
              report.missingPdfBinaryCount === 0 &&
              report.externalImageCount === 0 &&
              report.externalAudioCount === 0,
          },
          {
            id: 'schedule_stickers',
            label: '일정 · 리마인더 · 달력 스티커',
            detail: `진행 중 리마인더 ${activeReminders}건 · 달력 기념일 스티커 ${stickerDays}일`,
            ok: true,
          },
          {
            id: 'pin_guard',
            label: '잠금 메모 보호 확인',
            detail: liveState.masterPin
              ? '로컬 마스터 PIN이 안전하게 유지되었습니다.'
              : '잠긴 메모 열람 시 새 PIN을 설정할 수 있습니다.',
            ok: true,
          },
        ],
      });
      setImportStatus(
        `✅ ${sourceLabel} 복원 완료! 아래 가져오기 후 확인 체크리스트를 점검하세요.`
      );
      return true;
    }
    setImportStatus('❌ 백업을 복원하지 못했습니다. 파일 형식과 저장 공간을 확인하세요.');
    return false;
  };

  // 3. 기본 경로: 파일 선택으로 가져오기 (웹/모바일 공용)
  const handlePickAndImportFile = async () => {
    const content = await pickAndReadBackupFile();
    if (!content) return;
    await applyValidatedImport(content, '백업 파일');
  };

  // 4. 고급 경로: 텍스트 붙여넣기로 복원
  const handleTextImport = async () => {
    const trimmed = importText.trim();
    if (!trimmed) return;
    const ok = await applyValidatedImport(trimmed, 'JSON 텍스트');
    if (ok) {
      setImportText('');
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.modalCard} accessibilityViewIsModal role="dialog" aria-modal={true}>
          {/* 헤더 */}
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <View style={styles.iconCircle}>
                <Share2 size={20} color="#2563eb" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.headerTitle}>기기간 데이터 이전 & 동기화</Text>
                <Text style={styles.headerSub}>
                  기기 이전용 백업 파일(.json)을 만들어 다른 기기로 옮기거나 가져오세요.
                </Text>
              </View>
            </View>
            <TouchableOpacity
              style={styles.closeBtn}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="기기간 동기화 닫기"
            >
              <X size={18} color="#64748b" />
            </TouchableOpacity>
          </View>

          <ScrollView style={{ maxHeight: 540 }} showsVerticalScrollIndicator={false}>
            {/* 상태 알림 */}
            {importStatus && (
              <View style={styles.statusBanner} accessibilityLiveRegion="polite">
                <Text style={styles.statusText}>{importStatus}</Text>
              </View>
            )}

            {/* 가져오기 후 확인 체크리스트 */}
            {postImportChecklist && (
              <View style={styles.checklistCard}>
                <View style={styles.sectionHeader}>
                  <ShieldCheck size={16} color="#059669" />
                  <Text style={styles.checklistTitle}>
                    가져오기 후 확인 체크리스트 ({postImportChecklist.sourceLabel})
                  </Text>
                </View>
                {postImportChecklist.items.map((item) => (
                  <View key={item.id} style={styles.checkItemRow}>
                    <Text
                      style={[
                        styles.checkItemTitle,
                        { color: item.ok ? '#065F46' : '#B45309' },
                      ]}
                    >
                      {item.ok ? '✓' : '⚠️'} {item.label}
                    </Text>
                    <Text style={styles.checkItemDetail}>{item.detail}</Text>
                  </View>
                ))}
                <TouchableOpacity
                  style={styles.doneCloseBtn}
                  onPress={() => {
                    setPostImportChecklist(null);
                    onClose();
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="확인 완료 후 닫기"
                >
                  <Check size={15} color="#FFFFFF" />
                  <Text style={styles.doneCloseBtnText}>확인 완료 · 닫기</Text>
                </TouchableOpacity>
              </View>
            )}

            <View style={styles.body}>
              {/* 누락 PDF 부분 백업 확인 카드 */}
              {pendingPartialConfirm && (
                <View style={styles.partialWarnCard}>
                  <Text style={styles.partialWarnTitle}>
                    ⚠️ PDF 원본 {pendingPartialConfirm.missingCount}개 누락 확인
                  </Text>
                  <Text style={styles.partialWarnDesc}>
                    일부 PDF 원본 바이너리를 찾을 수 없습니다. 누락된 원본을 제외하고 부분 이전 데이터를 생성할까요?
                  </Text>
                  <View style={styles.btnRow}>
                    <TouchableOpacity
                      style={styles.actionBtn}
                      onPress={() => setPendingPartialConfirm(null)}
                      accessibilityRole="button"
                      accessibilityLabel="이전 파일 생성 취소"
                    >
                      <Text style={styles.actionBtnText}>취소</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.actionBtnPrimary, { backgroundColor: '#b45309' }]}
                      onPress={async () => {
                        const target = pendingPartialConfirm;
                        setPendingPartialConfirm(null);
                        if (target.mode === 'file') {
                          await executeFileTransfer(
                            target.json,
                            target.missingCount,
                            target.pdfBinaryCount,
                            target.noteCount
                          );
                        } else {
                          await executeCopyTransfer(
                            target.json,
                            target.missingCount,
                            target.pdfBinaryCount,
                            target.noteCount
                          );
                        }
                      }}
                      accessibilityRole="button"
                      accessibilityLabel="부분 백업 계속 진행"
                    >
                      <Text style={styles.actionBtnPrimaryText}>부분 백업 계속</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}

              {/* 섹션 1: 기기 이전 파일 만들기 (Primary) */}
              <View style={styles.sectionCard}>
                <View style={styles.sectionHeader}>
                  <HardDrive size={16} color="#0284c7" />
                  <Text style={styles.sectionTitle}>1. 이전 파일 만들기 (이 기기 → 다른 기기)</Text>
                </View>
                <Text style={styles.sectionDesc}>
                  현재 총 {noteCount}개의 메모와 PDF 원본·필기·학습팩·일정 데이터(Schema v2)를 하나의 전송 파일(.json)로 만듭니다.
                </Text>

                <TouchableOpacity
                  style={styles.actionBtnPrimary}
                  onPress={() => {
                    void handleCreateTransferFile();
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="기기 이전 백업 파일 만들기"
                >
                  <Download size={16} color="#ffffff" />
                  <Text style={styles.actionBtnPrimaryText}>기기 이전 백업 파일 만들기 (.json)</Text>
                </TouchableOpacity>
              </View>

              {/* 섹션 2: 다른 기기 백업 파일 불러오기 (Primary) */}
              <View style={styles.sectionCard}>
                <View style={styles.sectionHeader}>
                  <Smartphone size={16} color="#16a34a" />
                  <Text style={styles.sectionTitle}>2. 이전 파일 불러오기 (다른 기기 → 이 기기)</Text>
                </View>
                <Text style={styles.sectionDesc}>
                  다른 기기에서 저장한 .json 백업 파일을 선택해 데이터를 가져옵니다. 복원 후 체크리스트로 누락 여부를 바로 점검합니다.
                </Text>

                <TouchableOpacity
                  style={styles.filePickBtn}
                  onPress={() => {
                    void handlePickAndImportFile();
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="백업 JSON 파일 선택하여 가져오기"
                >
                  <Upload size={16} color="#2563eb" />
                  <Text style={styles.filePickBtnText}>백업 JSON 파일 열기</Text>
                </TouchableOpacity>
              </View>

              {/* 섹션 3: 고급 — 원본 JSON 텍스트 복사 / 붙여넣기 */}
              <View style={styles.advancedCard}>
                <TouchableOpacity
                  style={styles.advancedToggleHeader}
                  onPress={() => setShowAdvancedJson((v) => !v)}
                  accessibilityRole="button"
                  accessibilityLabel="고급 JSON 텍스트 복사 및 붙여넣기 토글"
                >
                  <Text style={styles.advancedToggleTitle}>
                    고급: 원본 JSON 텍스트 복사 / 붙여넣기
                  </Text>
                  {showAdvancedJson ? (
                    <ChevronUp size={16} color="#475569" />
                  ) : (
                    <ChevronDown size={16} color="#475569" />
                  )}
                </TouchableOpacity>

                {showAdvancedJson && (
                  <View style={{ gap: 10, marginTop: 10 }}>
                    <Text style={styles.advancedHint}>
                      파일 전송이 어려울 때 전체 JSON 텍스트를 직접 복사하거나 붙여넣을 수 있습니다. (대용량 첨부 시 느릴 수 있으므로 파일 이전을 권장합니다.)
                    </Text>

                    <View style={styles.btnRow}>
                      <TouchableOpacity
                        style={styles.actionBtn}
                        onPress={() => {
                          void handleCopyBackup();
                        }}
                        accessibilityRole="button"
                        accessibilityLabel="전체 백업 JSON 클립보드로 복사"
                      >
                        {copied ? (
                          <Check size={16} color="#059669" />
                        ) : (
                          <Copy size={16} color="#334155" />
                        )}
                        <Text
                          style={[
                            styles.actionBtnText,
                            copied && { color: '#059669', fontWeight: '700' },
                          ]}
                        >
                          {copied ? '클립보드 복사됨!' : copyFailed ? 'JSON 복사 다시 시도' : '원본 JSON 복사'}
                        </Text>
                      </TouchableOpacity>
                    </View>

                    <View style={styles.inputWrap}>
                      <TextInput
                        style={styles.textInput}
                        placeholder="복사한 백업 JSON 데이터를 여기에 붙여넣기..."
                        placeholderTextColor="#94a3b8"
                        value={importText}
                        onChangeText={setImportText}
                        multiline
                      />
                      {importPreview && (
                        <View
                          style={[
                            styles.statusBanner,
                            {
                              backgroundColor: importPreview.valid ? '#ECFDF5' : '#FEF2F2',
                              borderColor: importPreview.valid ? '#86EFAC' : '#FECACA',
                              marginBottom: 0,
                              borderRadius: 8,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.statusText,
                              { color: importPreview.valid ? '#047857' : '#DC2626' },
                            ]}
                          >
                            {importPreview.valid
                              ? `검증 완료 · ${importPreview.summary}`
                              : `⚠️ ${importPreview.error}`}
                          </Text>
                        </View>
                      )}
                      {importText.trim().length > 0 && (
                        <TouchableOpacity
                          style={[
                            styles.restoreBtn,
                            importPreview && !importPreview.valid && { opacity: 0.45 },
                          ]}
                          disabled={Boolean(importPreview && !importPreview.valid)}
                          onPress={() => {
                            void handleTextImport();
                          }}
                          accessibilityRole="button"
                          accessibilityLabel="붙여넣은 백업 데이터 복원 적용"
                        >
                          <RefreshCw size={14} color="#ffffff" />
                          <Text style={styles.restoreBtnText}>JSON 텍스트로 복원 적용</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                )}
              </View>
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
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 540,
    backgroundColor: '#ffffff',
    borderRadius: 16,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.25,
    shadowRadius: 20,
    elevation: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 18,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
    backgroundColor: '#ffffff',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#eff6ff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
  },
  headerSub: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusBanner: {
    backgroundColor: '#f0fdf4',
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#bbf7d0',
    alignItems: 'center',
  },
  statusText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#166534',
  },
  body: {
    padding: 20,
    gap: 16,
  },
  sectionCard: {
    backgroundColor: '#f8fafc',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 16,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1e293b',
  },
  sectionDesc: {
    fontSize: 12,
    color: '#64748b',
    marginBottom: 14,
    lineHeight: 18,
  },
  btnRow: {
    flexDirection: 'row',
    gap: 10,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    paddingVertical: 10,
    borderRadius: 8,
    gap: 6,
  },
  actionBtnText: {
    fontSize: 13,
    color: '#334155',
    fontWeight: '600',
  },
  actionBtnPrimary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#2563eb',
    paddingVertical: 10,
    borderRadius: 8,
    gap: 6,
  },
  actionBtnPrimaryText: {
    fontSize: 13,
    color: '#ffffff',
    fontWeight: '700',
  },
  fileUploadLabel: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#eff6ff',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#93c5fd',
    borderRadius: 8,
    paddingVertical: 10,
    paddingHorizontal: 16,
    marginBottom: 10,
  },
  inputWrap: {
    gap: 8,
  },
  textInput: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    padding: 10,
    fontSize: 12,
    color: '#1e293b',
    height: 60,
    textAlignVertical: 'top',
  },
  restoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#16a34a',
    paddingVertical: 8,
    borderRadius: 8,
    gap: 6,
  },
  restoreBtnText: {
    fontSize: 12,
    color: '#ffffff',
    fontWeight: '700',
  },
  filePickBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#eff6ff',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#93c5fd',
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 16,
    gap: 8,
  },
  filePickBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#2563eb',
  },
  partialWarnCard: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  partialWarnTitle: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#991B1B',
  },
  partialWarnDesc: {
    fontSize: 11.5,
    lineHeight: 16,
    color: '#7F1D1D',
  },
  checklistCard: {
    marginHorizontal: 20,
    marginTop: 14,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#6EE7B7',
    borderRadius: 12,
    padding: 14,
    gap: 8,
  },
  checklistTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#065F46',
  },
  checkItemRow: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    padding: 8,
    borderWidth: 1,
    borderColor: '#A7F3D0',
    gap: 2,
  },
  checkItemTitle: {
    fontSize: 12,
    fontWeight: '800',
  },
  checkItemDetail: {
    fontSize: 11,
    color: '#475569',
  },
  doneCloseBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#059669',
    paddingVertical: 9,
    borderRadius: 8,
    marginTop: 4,
  },
  doneCloseBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  advancedCard: {
    backgroundColor: '#f8fafc',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    padding: 12,
  },
  advancedToggleHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  advancedToggleTitle: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#334155',
  },
  advancedHint: {
    fontSize: 11,
    lineHeight: 16,
    color: '#64748b',
  },
});
