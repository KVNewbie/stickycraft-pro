import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';
import {
  Note,
  Board,
  WidgetConfig,
  FreeHandStroke,
  LunarDisplayMode,
  SmartBoardDefinition,
  ReviewFlashcard,
  CanvasNoteLink,
  WorkspaceSessionState,
  StudyPack,
  OcrGlossaryEntry,
  CanvasZone,
  NOTE_SCHEMA_VERSION,
} from '../types/note';
import { PortablePdfBinaryEntry, base64ToUint8Array } from './pdfEngine';
import { withCrossTabStorageLock } from './notePersistence';

export const STORAGE_KEY_AUTOBACKUPS = '@stickycraft_autobackups_v1';
export const STORAGE_KEY_AUTOBACKUPS_CORRUPTED = '@stickycraft_autobackups_corrupted_v1';
export const STORAGE_KEY_AUTOBACKUP_ENABLED = '@stickycraft_autobackup_enabled_v1';
export const STORAGE_KEY_EXTERNAL_BACKUP_META = '@stickycraft_last_external_backup_v1';

export interface ExternalBackupMeta {
  exportedAt: number;
  mode: 'file' | 'text';
  noteCount: number;
  pdfBinaryCount?: number;
  missingPdfCount?: number;
  hasAssets?: boolean;
}

export async function recordExternalBackupMeta(
  meta: Omit<ExternalBackupMeta, 'exportedAt'> & { exportedAt?: number }
): Promise<ExternalBackupMeta> {
  const entry: ExternalBackupMeta = {
    exportedAt: typeof meta.exportedAt === 'number' ? meta.exportedAt : Date.now(),
    mode: meta.mode,
    noteCount: meta.noteCount,
    pdfBinaryCount: meta.pdfBinaryCount,
    missingPdfCount: meta.missingPdfCount,
    hasAssets:
      typeof meta.hasAssets === 'boolean'
        ? meta.hasAssets
        : (meta.missingPdfCount ?? 0) === 0,
  };
  try {
    await AsyncStorage.setItem(STORAGE_KEY_EXTERNAL_BACKUP_META, JSON.stringify(entry));
  } catch (e) {
    console.warn('Failed to persist external backup metadata:', e);
  }
  return entry;
}

export async function getLatestLocalAutoBackupTimestamp(): Promise<number | null> {
  const list = await getAutoBackupHistory();
  return list[0]?.timestamp ?? null;
}

export async function getLastExternalBackupMeta(): Promise<ExternalBackupMeta | null> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY_EXTERNAL_BACKUP_META);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed.exportedAt === 'number' &&
      (parsed.mode === 'file' || parsed.mode === 'text')
    ) {
      return parsed as ExternalBackupMeta;
    }
    return null;
  } catch {
    return null;
  }
}

export interface BackupPayload {
  version: string;
  schemaVersion?: number;
  timestamp: number;
  noteCount: number;
  notes: Note[];
  boards?: Board[];
  widgets?: WidgetConfig[];
  canvasBoardStrokes?: FreeHandStroke[];
  calendarStickers?: Record<string, { emoji: string; label?: string }>;
  lunarDisplayMode?: LunarDisplayMode;
  pdfBinaries?: Record<string, PortablePdfBinaryEntry>;
  smartBoards?: SmartBoardDefinition[];
  flashcards?: ReviewFlashcard[];
  canvasNoteLinks?: CanvasNoteLink[];
  workspaceSession?: WorkspaceSessionState | null;
  studyPacks?: StudyPack[];
  ocrGlossary?: OcrGlossaryEntry[];
  canvasZones?: CanvasZone[];
}

export interface BackupSnapshotMeta {
  timestamp: number;
  dateStr: string;
  noteCount: number;
  data: string; // JSON serialized BackupPayload
}

export type AutoBackupPayloadInput = Omit<BackupPayload, 'version' | 'timestamp' | 'noteCount'>;
export type AutoBackupPayloadSource =
  | AutoBackupPayloadInput
  | (() => AutoBackupPayloadInput | Promise<AutoBackupPayloadInput>);

/**
 * 일반 백업 내보내기와 자동/안전 백업 모두 동일한 규칙으로 개별 메모 PIN 평문(lockPin)을 제거합니다.
 */
export function sanitizeNotesForBackup(notes: Note[]): Note[] {
  if (!Array.isArray(notes)) return [];
  return notes.map(({ lockPin, ...rest }) => rest as Note);
}

const MAX_SNAPSHOTS = 5;
let backupDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let pendingDebouncedPayload: AutoBackupPayloadSource | null = null;
let snapshotWriteQueue: Promise<void> = Promise.resolve();
let lastSnapshotTs = 0;

async function writeSnapshotNow(
  payloadOrFactory: AutoBackupPayloadSource,
  forceEvenIfDisabled = false
): Promise<void> {
  snapshotWriteQueue = snapshotWriteQueue
    .catch(() => {})
    .then(async () => {
      try {
        if (!forceEvenIfDisabled) {
          const isEnabled = await AsyncStorage.getItem(STORAGE_KEY_AUTOBACKUP_ENABLED);
          if (isEnabled === 'false') return;
        }

        const payload =
          typeof payloadOrFactory === 'function'
            ? await payloadOrFactory()
            : payloadOrFactory;

        const nowTs = Math.max(Date.now(), lastSnapshotTs + 1);
        lastSnapshotTs = nowTs;

        const sanitizedNotes = sanitizeNotesForBackup(payload.notes);
        const fullPayload: BackupPayload = {
          version: '2.0.0',
          schemaVersion: payload.schemaVersion ?? NOTE_SCHEMA_VERSION,
          timestamp: nowTs,
          noteCount: sanitizedNotes.length,
          ...payload,
          notes: sanitizedNotes,
        };

        const d = new Date(fullPayload.timestamp);
        const dateStr = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;

        const newSnapshot: BackupSnapshotMeta = {
          timestamp: fullPayload.timestamp,
          dateStr,
          noteCount: fullPayload.noteCount,
          data: JSON.stringify(fullPayload),
        };

        await withCrossTabStorageLock(async () => {
          const existingJson = await AsyncStorage.getItem(STORAGE_KEY_AUTOBACKUPS);
          let list: BackupSnapshotMeta[] = [];
          if (existingJson) {
            try {
              const parsed = JSON.parse(existingJson);
              if (Array.isArray(parsed)) {
                list = parsed;
              }
            } catch {
              // 손상된 스냅샷 기록을 덮어쓰지 않고 별도 키에 보존 (#110)
              try {
                await AsyncStorage.setItem(STORAGE_KEY_AUTOBACKUPS_CORRUPTED, existingJson);
              } catch {
                // ignore quota error when quarantining corrupted JSON
              }
              list = [];
            }
          }

          // 동일 내용의 스냅샷을 반복 저장해 이전 정상 복원점을 밀어내지 않도록 timestamp 제외 후 중복 제거
          const stripVolatileMeta = (raw: string): string =>
            raw.replace(/"timestamp":\d+,?/, '');
          const latestExisting = list[0];
          const isDuplicateLatest =
            !forceEvenIfDisabled &&
            Boolean(latestExisting) &&
            latestExisting.noteCount === newSnapshot.noteCount &&
            stripVolatileMeta(latestExisting.data) === stripVolatileMeta(newSnapshot.data);

          if (isDuplicateLatest) {
            return;
          }

          // 최신 순으로 추가하고 최대 5개 유지
          list = [newSnapshot, ...list.slice(0, MAX_SNAPSHOTS - 1)];

          try {
            await AsyncStorage.setItem(STORAGE_KEY_AUTOBACKUPS, JSON.stringify(list));
          } catch {
            try {
              await AsyncStorage.setItem(STORAGE_KEY_AUTOBACKUPS, JSON.stringify(list.slice(0, 2)));
            } catch {
              await AsyncStorage.setItem(STORAGE_KEY_AUTOBACKUPS, JSON.stringify(list.slice(0, 1)));
            }
          }
        });
      } catch (e) {
        if (forceEvenIfDisabled) throw e;
        console.warn('Auto backup snapshot error:', e);
      }
    });
  return snapshotWriteQueue;
}

/**
 * 대기 중인 디바운스 자동 백업이 있다면 즉시 디스크 큐에 기록합니다.
 */
export async function flushPendingAutoBackup(): Promise<void> {
  if (backupDebounceTimer) {
    clearTimeout(backupDebounceTimer);
    backupDebounceTimer = null;
  }
  if (pendingDebouncedPayload) {
    const toFlush = pendingDebouncedPayload;
    pendingDebouncedPayload = null;
    await writeSnapshotNow(toFlush, false);
  }
  await snapshotWriteQueue.catch(() => {});
}

/**
 * 즉시 안전 백업 스냅샷 저장 (복원 직전 안전 보관 및 테스트용 직렬화 저장)
 */
export async function saveAutoBackupSnapshotNow(
  payloadOrFactory: AutoBackupPayloadSource,
  forceEvenIfDisabled = false
): Promise<void> {
  if (backupDebounceTimer) {
    clearTimeout(backupDebounceTimer);
    backupDebounceTimer = null;
  }
  pendingDebouncedPayload = null;
  return writeSnapshotNow(payloadOrFactory, forceEvenIfDisabled);
}

/**
 * 자동 백업 스냅샷 저장 (900ms 디바운스 + 지연 평가 + 직렬화 큐 + 조회 시 즉시 flush 보장)
 */
export async function saveAutoBackupSnapshot(
  payloadOrFactory: AutoBackupPayloadSource
): Promise<void> {
  pendingDebouncedPayload = payloadOrFactory;
  if (backupDebounceTimer) {
    clearTimeout(backupDebounceTimer);
  }
  backupDebounceTimer = setTimeout(() => {
    backupDebounceTimer = null;
    const target = pendingDebouncedPayload;
    pendingDebouncedPayload = null;
    if (target) {
      void writeSnapshotNow(target, false);
    }
  }, 900);
  (backupDebounceTimer as any)?.unref?.();
}

/**
 * 자동 백업 히스토리 목록 불러오기 (대기 중인 최신 스냅샷을 먼저 반영)
 */
export async function getAutoBackupHistory(): Promise<BackupSnapshotMeta[]> {
  await flushPendingAutoBackup();
  try {
    const json = await AsyncStorage.getItem(STORAGE_KEY_AUTOBACKUPS);
    if (!json) return [];
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * 백업 데이터를 파일로 내보내기 & 공유
 */
export async function exportAndShareBackupFile(jsonData: string): Promise<boolean> {
  const filename = `StickyCraft_Backup_${new Date().toISOString().replace(/[:.]/g, '-')}.json`;

  if (Platform.OS === 'web') {
    try {
      const blob = new Blob([jsonData], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      return true;
    } catch (e) {
      console.error('Web file export failed:', e);
      return false;
    }
  } else {
    try {
      const fileUri = `${FileSystem.documentDirectory}${filename}`;
      await FileSystem.writeAsStringAsync(fileUri, jsonData, {
        encoding: FileSystem.EncodingType.UTF8,
      });

      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(fileUri, {
          mimeType: 'application/json',
          dialogTitle: 'StickyCraft Pro 메모 백업 파일 전달/공유',
          UTI: 'public.json',
        });
        return true;
      }
      return false;
    } catch (e) {
      console.error('Native file share failed:', e);
      return false;
    }
  }
}

/**
 * 백업 JSON 파일 선택 결과 상태 (취소와 읽기 오류 구분)
 */
export type PickBackupFileResult =
  | { status: 'ok'; content: string }
  | { status: 'cancelled' }
  | { status: 'error'; message: string };

/**
 * 백업 JSON 파일 선택하여 읽어오기 (취소 / 오류 상태 포함)
 */
export async function pickAndReadBackupFileWithStatus(): Promise<PickBackupFileResult> {
  if (Platform.OS === 'web') {
    return new Promise((resolve) => {
      let settled = false;
      const done = (res: PickBackupFileResult) => {
        if (settled) return;
        settled = true;
        resolve(res);
      };
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.json,application/json';
      input.onchange = (e: any) => {
        const file = e.target.files?.[0];
        if (!file) {
          done({ status: 'cancelled' });
          return;
        }
        const reader = new FileReader();
        reader.onload = (event) => {
          const text = event.target?.result;
          if (typeof text === 'string') {
            done({ status: 'ok', content: text });
          } else {
            done({ status: 'error', message: '백업 파일 내용을 텍스트로 읽지 못했습니다.' });
          }
        };
        reader.onerror = () =>
          done({ status: 'error', message: '백업 파일을 읽는 중 오류가 발생했습니다.' });
        reader.readAsText(file);
      };
      input.oncancel = () => done({ status: 'cancelled' });
      input.click();
    });
  } else {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['application/json', 'text/*'],
        copyToCacheDirectory: true,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        const content = await FileSystem.readAsStringAsync(asset.uri, {
          encoding: FileSystem.EncodingType.UTF8,
        });
        return { status: 'ok', content };
      }
      return { status: 'cancelled' };
    } catch (e: any) {
      console.error('Document picker error:', e);
      return {
        status: 'error',
        message: e?.message || '백업 파일을 여는 중 오류가 발생했습니다.',
      };
    }
  }
}

/**
 * 백업 JSON 파일 선택하여 읽어오기 (기존 호환 래퍼)
 */
export async function pickAndReadBackupFile(): Promise<string | null> {
  const result = await pickAndReadBackupFileWithStatus();
  return result.status === 'ok' ? result.content : null;
}

/**
 * 누락된 원본 PDF 파일(바이너리)을 사용자 기기에서 선택해 Uint8Array로 읽어옵니다.
 */
export async function pickPdfBinaryFile(): Promise<{ bytes: Uint8Array; name: string } | null> {
  if (Platform.OS === 'web') {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.pdf,application/pdf';
      input.onchange = (e: any) => {
        const file = e.target?.files?.[0];
        if (!file) {
          resolve(null);
          return;
        }
        const reader = new FileReader();
        reader.onload = (event) => {
          const buf = event.target?.result;
          if (buf instanceof ArrayBuffer) {
            resolve({ bytes: new Uint8Array(buf), name: file.name || 'document.pdf' });
          } else {
            resolve(null);
          }
        };
        reader.onerror = () => resolve(null);
        reader.readAsArrayBuffer(file);
      };
      input.click();
    });
  } else {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf'],
        copyToCacheDirectory: true,
      });
      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        const b64 = await FileSystem.readAsStringAsync(asset.uri, {
          encoding: FileSystem.EncodingType.Base64,
        });
        const bytes = base64ToUint8Array(b64);
        if (bytes.byteLength > 0) {
          return { bytes, name: asset.name || 'document.pdf' };
        }
      }
      return null;
    } catch (e) {
      console.error('PDF picker error:', e);
      return null;
    }
  }
}
