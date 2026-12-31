import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
// Metro ESM tslib.default 호환성 충돌을 방지하기 위해 단일 번들(pdf-lib.min.js)에서 로드
// eslint-disable-next-line @typescript-eslint/no-var-requires
export const {
  PDFDocument,
  degrees,
  rgb,
  PDFName,
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFNumber,
  PDFString,
  StandardFonts,
  LineCapStyle,
} = require('pdf-lib/dist/pdf-lib.min.js') as typeof import('pdf-lib');
import {
  FreeHandStroke,
  FreeTextBox,
  Note,
  NoteImage,
  PageOverlayItem,
  PaperTemplate,
  PdfCommentThread,
  PdfDocumentMeta,
  PdfHeaderFooterConfig,
  PdfOutlineItem,
  PdfPageData,
  PdfPageMarginConfig,
  PdfRedactionRect,
  PdfStampItem,
  PdfTextHighlightRect,
  PdfTextSpan,
  PdfWatermarkConfig,
} from '../types/note';
import { UI_MESSAGES } from '../constants/uiMessages';
import { getUnredactedPdfPageText, getUnredactedTextBoxes } from './pdfRedaction';
import { drawRichTextBoxOnCanvas2D } from './richTextFormatting';
import { computeEffectivePageGeometry, resolvePageMarginConfig } from './pdfMarginExport';
import {
  PdfOcrFontExportStatus,
  filterTextForFontCharSet,
  hasNonWinAnsiText,
  loadKoreanPdfFontBytes,
  loadPdfFontkit,
} from './koreanPdfFont';
export type { PdfOcrFontExportStatus } from './koreanPdfFont';

let cachedPdfJs: any = null;

/**
 * 암호로 보호된 PDF 문서를 열 때 비밀번호 입력 또는 재시도가 필요함을 알리는 오류 클래스
 */
export class PdfPasswordError extends Error {
  incorrectPassword: boolean;
  constructor(message: string, incorrectPassword = false) {
    super(message);
    this.name = 'PdfPasswordError';
    this.incorrectPassword = incorrectPassword;
  }
}

/**
 * 원본 PDF 바이너리 메모리 레지스트리 + 영구 저장소(IndexedDB / FileSystem / AsyncStorage 폴백)
 * - 새로고침 후에도 원본 PDF 그래픽을 온디맨드 재렌더링할 수 있도록 바이너리를 영속화합니다.
 */
const pdfBinaryRegistry = new Map<string, Uint8Array>();
const pdfJsDocCache = new Map<string, Promise<any>>();
const pdfJsPasswordCache = new Map<string, string>();
const MAX_CACHED_PDF_DOCS = 4;

const PDF_IDB_NAME = 'stickycraft_pdf_binaries_v1';
const PDF_IDB_STORE = 'binaries';
const PDF_STORAGE_PREFIX = '@stickycraft_pdfbin_';

function openPdfBinaryIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(PDF_IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(PDF_IDB_STORE)) {
          db.createObjectStore(PDF_IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writePdfBinaryToIdb(sourceDocId: string, bytes: Uint8Array): Promise<boolean> {
  const db = await openPdfBinaryIdb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(PDF_IDB_STORE, 'readwrite');
      const store = tx.objectStore(PDF_IDB_STORE);
      store.put(new Uint8Array(bytes), sourceDocId);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

async function readPdfBinaryFromIdb(sourceDocId: string): Promise<Uint8Array | null> {
  const db = await openPdfBinaryIdb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(PDF_IDB_STORE, 'readonly');
      const store = tx.objectStore(PDF_IDB_STORE);
      const getReq = store.get(sourceDocId);
      getReq.onsuccess = () => {
        const val = getReq.result;
        db.close();
        if (val instanceof Uint8Array) {
          resolve(val);
        } else if (val instanceof ArrayBuffer) {
          resolve(new Uint8Array(val));
        } else if (val && ArrayBuffer.isView(val)) {
          resolve(new Uint8Array(val.buffer, val.byteOffset, val.byteLength));
        } else {
          resolve(null);
        }
      };
      getReq.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export function registerPdfBinary(sourceDocId: string, bytes: Uint8Array): void {
  pdfBinaryRegistry.set(sourceDocId, bytes);
}

const sessionOnlyPdfDocIds = new Set<string>();

export function isPdfBinarySessionOnly(sourceDocId?: string): boolean {
  if (!sourceDocId) return false;
  return sessionOnlyPdfDocIds.has(sourceDocId);
}

async function deletePdfBinaryFromIdb(sourceDocId: string): Promise<boolean> {
  const db = await openPdfBinaryIdb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(PDF_IDB_STORE, 'readwrite');
      const store = tx.objectStore(PDF_IDB_STORE);
      store.delete(sourceDocId);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function deletePersistedPdfBinary(sourceDocId: string): Promise<void> {
  if (!sourceDocId) return;
  sessionOnlyPdfDocIds.delete(sourceDocId);
  if (Platform.OS !== 'web' && FileSystem.documentDirectory) {
    try {
      const safeId = sourceDocId.replace(/[^a-zA-Z0-9_-]/g, '_');
      const fileUri = `${FileSystem.documentDirectory}pdfcache_${safeId}.pdf`;
      await FileSystem.deleteAsync(fileUri, { idempotent: true });
    } catch {
      // ignore missing file
    }
  }
  await deletePdfBinaryFromIdb(sourceDocId).catch(() => {});
  try {
    await AsyncStorage.removeItem(`${PDF_STORAGE_PREFIX}${sourceDocId}`);
  } catch {
    // ignore
  }
}

export async function persistPdfBinary(sourceDocId: string, bytes: Uint8Array): Promise<boolean> {
  if (!sourceDocId || !bytes || bytes.byteLength === 0) return false;
  const copy = new Uint8Array(bytes.slice(0));
  pdfBinaryRegistry.set(sourceDocId, copy);

  if (Platform.OS !== 'web' && FileSystem.documentDirectory) {
    try {
      const safeId = sourceDocId.replace(/[^a-zA-Z0-9_-]/g, '_');
      const fileUri = `${FileSystem.documentDirectory}pdfcache_${safeId}.pdf`;
      await FileSystem.writeAsStringAsync(fileUri, uint8ArrayToBase64(copy), {
        encoding: FileSystem.EncodingType.Base64,
      });
      sessionOnlyPdfDocIds.delete(sourceDocId);
      return true;
    } catch {
      // fall through to AsyncStorage fallback
    }
  }

  const savedToIdb = await writePdfBinaryToIdb(sourceDocId, copy);
  if (savedToIdb) {
    sessionOnlyPdfDocIds.delete(sourceDocId);
    return true;
  }

  // IndexedDB 미지원 환경(사파리 제한 모드·테스트 환경)용 소용량 폴백
  if (copy.byteLength <= 1_800_000) {
    try {
      const b64 = uint8ArrayToBase64(copy);
      if (b64) {
        await AsyncStorage.setItem(`${PDF_STORAGE_PREFIX}${sourceDocId}`, b64);
        sessionOnlyPdfDocIds.delete(sourceDocId);
        return true;
      }
    } catch {
      // quota exceeded or unavailable — mark session-only below
    }
  }
  sessionOnlyPdfDocIds.add(sourceDocId);
  return false;
}

export function getPdfBinary(sourceDocId?: string): Uint8Array | null {
  if (!sourceDocId) return null;
  return pdfBinaryRegistry.get(sourceDocId) || null;
}

export async function loadPdfBinary(sourceDocId?: string): Promise<Uint8Array | null> {
  if (!sourceDocId) return null;
  const inMem = pdfBinaryRegistry.get(sourceDocId);
  if (inMem) return inMem;

  if (Platform.OS !== 'web' && FileSystem.documentDirectory) {
    try {
      const safeId = sourceDocId.replace(/[^a-zA-Z0-9_-]/g, '_');
      const fileUri = `${FileSystem.documentDirectory}pdfcache_${safeId}.pdf`;
      const info = await FileSystem.getInfoAsync(fileUri);
      if (info.exists) {
        const b64 = await FileSystem.readAsStringAsync(fileUri, {
          encoding: FileSystem.EncodingType.Base64,
        });
        if (b64) {
          const bytes = base64ToUint8Array(b64);
          pdfBinaryRegistry.set(sourceDocId, bytes);
          return bytes;
        }
      }
    } catch {
      // fall through
    }
  }

  const fromIdb = await readPdfBinaryFromIdb(sourceDocId);
  if (fromIdb && fromIdb.byteLength > 0) {
    pdfBinaryRegistry.set(sourceDocId, fromIdb);
    return fromIdb;
  }

  try {
    const b64 = await AsyncStorage.getItem(`${PDF_STORAGE_PREFIX}${sourceDocId}`);
    if (b64) {
      const bytes = base64ToUint8Array(b64);
      if (bytes.byteLength > 0) {
        pdfBinaryRegistry.set(sourceDocId, bytes);
        return bytes;
      }
    }
  } catch {
    // ignore
  }

  return null;
}

export interface PortablePdfBinaryEntry {
  base64: string;
  byteLength: number;
  checksum: string;
}

/**
 * FNV-1a 32-bit 해시 기반 PDF 원본 바이너리 무결성 체크섬 계산
 */
export function computePdfBytesChecksum(bytes: Uint8Array): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.byteLength; i++) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function collectReferencedSourceDocIds(notes: Note[]): string[] {
  const docIds = new Set<string>();
  for (const n of notes) {
    if (!n || !Array.isArray(n.pdfPages)) continue;
    for (const p of n.pdfPages) {
      if (p && typeof p.sourceDocId === 'string' && p.sourceDocId.trim()) {
        docIds.add(p.sourceDocId.trim());
      }
    }
  }
  return Array.from(docIds);
}

/**
 * 동기 백업 내보내기(`exportAllData`)에서도 메모리에 로드된 원본 PDF 바이너리를 함께 패키징합니다.
 */
export function collectSyncPdfBinariesForNotes(
  notes: Note[]
): Record<string, PortablePdfBinaryEntry> {
  const result: Record<string, PortablePdfBinaryEntry> = {};
  for (const docId of collectReferencedSourceDocIds(notes)) {
    const bytes = pdfBinaryRegistry.get(docId);
    if (bytes && bytes.byteLength > 0) {
      const b64 = uint8ArrayToBase64(bytes);
      if (b64) {
        result[docId] = {
          base64: b64,
          byteLength: bytes.byteLength,
          checksum: computePdfBytesChecksum(bytes),
        };
      }
    }
  }
  return result;
}

/**
 * 비동기 완전 프로젝트 백업(`exportCompleteProjectBackup`) 시 IndexedDB/파일시스템에 저장된 모든 원본 PDF 바이너리를 수집합니다.
 */
export async function collectPdfBinariesForNotes(
  notes: Note[]
): Promise<{
  binaries: Record<string, PortablePdfBinaryEntry>;
  missingDocIds: string[];
}> {
  const binaries: Record<string, PortablePdfBinaryEntry> = {};
  const missingDocIds: string[] = [];
  for (const docId of collectReferencedSourceDocIds(notes)) {
    const bytes = await loadPdfBinary(docId);
    if (bytes && bytes.byteLength > 0) {
      const b64 = uint8ArrayToBase64(bytes);
      if (b64) {
        binaries[docId] = {
          base64: b64,
          byteLength: bytes.byteLength,
          checksum: computePdfBytesChecksum(bytes),
        };
        continue;
      }
    }
    missingDocIds.push(docId);
  }
  return { binaries, missingDocIds };
}

/**
 * 백업 패키지에 포함된 PDF 원본 바이너리의 체크섬과 시그니처를 검증하고 새 기기 저장소에 복원합니다.
 */
export async function restorePdfBinariesFromBackup(
  pdfBinaries?: Record<string, PortablePdfBinaryEntry>
): Promise<{ restoredCount: number; failedDocIds: string[] }> {
  if (!pdfBinaries || typeof pdfBinaries !== 'object') {
    return { restoredCount: 0, failedDocIds: [] };
  }
  let restoredCount = 0;
  const failedDocIds: string[] = [];

  for (const [docId, entry] of Object.entries(pdfBinaries)) {
    if (!docId || !entry || typeof entry.base64 !== 'string' || !entry.base64) {
      failedDocIds.push(docId);
      continue;
    }
    try {
      const bytes = base64ToUint8Array(entry.base64);
      if (!hasValidPdfSignature(bytes)) {
        failedDocIds.push(docId);
        continue;
      }
      if (
        typeof entry.byteLength === 'number' &&
        entry.byteLength > 0 &&
        bytes.byteLength !== entry.byteLength
      ) {
        failedDocIds.push(docId);
        continue;
      }
      if (
        typeof entry.checksum === 'string' &&
        entry.checksum.trim() &&
        computePdfBytesChecksum(bytes) !== entry.checksum.trim()
      ) {
        failedDocIds.push(docId);
        continue;
      }
      const persisted = await persistPdfBinary(docId, bytes);
      if (!persisted) {
        failedDocIds.push(docId);
        continue;
      }
      restoredCount++;
    } catch {
      failedDocIds.push(docId);
    }
  }
  return { restoredCount, failedDocIds };
}

export async function clearInMemoryPdfBinariesForReloadSimulation(): Promise<void> {
  const docIds = Array.from(pdfJsDocCache.keys());
  for (const id of docIds) {
    await releasePdfDocument(id);
  }
  pdfBinaryRegistry.clear();
  pdfJsPasswordCache.clear();
}

export function computeFastPdfFingerprint(bytes: Uint8Array): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  const step = bytes.byteLength > 65536 ? Math.floor(bytes.byteLength / 16384) : 1;
  for (let i = 0; i < bytes.byteLength; i += step) {
    h1 ^= bytes[i];
    h1 = Math.imul(h1, 0x01000193);
  }
  for (let i = 0; i < Math.min(bytes.byteLength, 2048); i++) {
    h2 ^= bytes[i];
    h2 = Math.imul(h2, 16777619);
  }
  return `pdfchk_${bytes.byteLength}_${(h1 >>> 0).toString(16)}_${(h2 >>> 0).toString(16)}`;
}

function bytesEqualExact(a: Uint8Array, b: Uint8Array): boolean {
  if (a === b) return true;
  if (a.byteLength !== b.byteLength) return false;
  for (let i = 0; i < a.byteLength; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * 188 · 동일 PDF 바이너리 중복 저장 방지(Content-Addressed Binary Sharing)
 * 같은 바이트의 PDF를 여러 메모/보드에서 가져와도 원본 바이너리는 sourceDocId 1개로 공유하고,
 * 각 메모의 strokes/textBoxes/comments는 독립적으로 저장합니다.
 */
export async function reuseOrRegisterSharedPdfBinary(
  rawBytes: Uint8Array,
  preferredDocId?: string
): Promise<{ sourceDocId: string; checksum: string; reused: boolean; persisted: boolean }> {
  const checksum = computeFastPdfFingerprint(rawBytes);
  for (const [existingId, existingBytes] of pdfBinaryRegistry.entries()) {
    if (existingBytes && bytesEqualExact(existingBytes, rawBytes)) {
      return {
        sourceDocId: existingId,
        checksum,
        reused: true,
        persisted: !sessionOnlyPdfDocIds.has(existingId),
      };
    }
  }
  const sourceDocId =
    preferredDocId || `pdfsrc_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const persisted = await persistPdfBinary(sourceDocId, rawBytes);
  return { sourceDocId, checksum, reused: false, persisted };
}

export function isPdfSourceDocReferencedByNotes(
  notes: Note[],
  sourceDocId: string,
  excludingNoteIds?: Set<string>
): boolean {
  if (!sourceDocId || !Array.isArray(notes)) return false;
  for (const n of notes) {
    if (!n || (excludingNoteIds && excludingNoteIds.has(n.id))) continue;
    for (const p of n.pdfPages || []) {
      if (p?.sourceDocId === sourceDocId) return true;
    }
  }
  return false;
}

export function pruneUnreferencedPdfBinaries(
  remainingNotes: Note[],
  candidateDocIds: Iterable<string>
): string[] {
  const removed: string[] = [];
  for (const docId of candidateDocIds) {
    if (!docId) continue;
    if (!isPdfSourceDocReferencedByNotes(remainingNotes, docId)) {
      pdfBinaryRegistry.delete(docId);
      pdfJsPasswordCache.delete(docId);
      void releasePdfDocument(docId);
      void deletePersistedPdfBinary(docId);
      removed.push(docId);
    }
  }
  return removed;
}

export async function releasePdfDocument(sourceDocId?: string): Promise<void> {
  if (!sourceDocId) return;
  const cached = pdfJsDocCache.get(sourceDocId);
  pdfJsDocCache.delete(sourceDocId);
  if (cached) {
    try {
      const doc = await cached;
      await doc?.destroy?.();
    } catch {
      // ignore
    }
  }
}

async function getOrOpenPdfJsDocument(
  sourceDocId: string,
  rawBytes: Uint8Array,
  password?: string
): Promise<any | null> {
  const cachedPassword = pdfJsPasswordCache.get(sourceDocId);
  const effectivePassword = password !== undefined ? password : cachedPassword;
  const existing = pdfJsDocCache.get(sourceDocId);
  if (existing && (password === undefined || password === cachedPassword)) {
    try {
      return await existing;
    } catch {
      pdfJsDocCache.delete(sourceDocId);
    }
  } else if (existing && password !== undefined && password !== cachedPassword) {
    await releasePdfDocument(sourceDocId);
  }

  const pdfjs = await loadOfflinePdfJs();
  if (!pdfjs) return null;

  // LRU 상한 초과 시 가장 오래된 문서 핸들 해제
  if (pdfJsDocCache.size >= MAX_CACHED_PDF_DOCS) {
    const oldestKey = pdfJsDocCache.keys().next().value;
    if (oldestKey) {
      void releasePdfDocument(oldestKey);
    }
  }

  const openPromise = pdfjs
    .getDocument({
      data: new Uint8Array(rawBytes.slice(0)),
      useSystemFonts: true,
      ...(effectivePassword !== undefined ? { password: effectivePassword } : {}),
    })
    .promise.then((doc: any) => {
      if (effectivePassword !== undefined) {
        pdfJsPasswordCache.set(sourceDocId, effectivePassword);
      }
      return doc;
    })
    .catch((err: unknown) => {
      pdfJsDocCache.delete(sourceDocId);
      throw err;
    });

  pdfJsDocCache.set(sourceDocId, openPromise);
  return openPromise;
}

function hasValidPdfSignature(bytes: Uint8Array): boolean {
  if (!bytes || bytes.byteLength < 8) return false;
  const scanLimit = Math.min(bytes.byteLength, 1024);
  let header = '';
  for (let i = 0; i < scanLimit; i++) {
    header += String.fromCharCode(bytes[i]);
  }
  return header.includes('%PDF-');
}

/**
 * pdfcraft-main/crates/render/src/text.rs (#3086, #3348) 기반:
 * 2D 글자 위치 스팬(PdfTextSpan[])을 읽기 순서(2단 다단 컬럼 분리 · 베이스라인 클러스터링 · 자간 기반 공백 복원 · 목차 점선 리더 보존)로 조합합니다.
 */
export function assembleReadingOrderTextFromSpans(
  spans: PdfTextSpan[],
  options?: { singleColumn?: boolean }
): string {
  if (!Array.isArray(spans) || spans.length === 0) return '';
  const valid = spans.filter((s) => s && typeof s.text === 'string' && s.text.trim().length > 0);
  if (valid.length === 0) return '';

  const heights = valid
    .map((s) => (typeof s.nh === 'number' && s.nh > 0 ? s.nh : 0.02))
    .sort((a, b) => a - b);
  const medianNh = heights[Math.floor(heights.length / 2)] || 0.02;
  // 줄 높이 비례 허용 오차 (큰 글씨/다소 기울어진 이미지에서도 동일 줄 단어가 위아래 줄과 섞이지 않도록)
  const sameLineTol = Math.max(0.008, Math.min(0.032, medianNh * 0.45));

  const buildBlockLines = (blockSpans: PdfTextSpan[]): string[] => {
    const sorted = [...blockSpans].sort((a, b) =>
      Math.abs(a.ny - b.ny) <= sameLineTol ? a.nx - b.nx : a.ny - b.ny
    );
    const lines: string[] = [];
    let currentLine: PdfTextSpan[] = [];
    let anchorNy: number | null = null;

    const flushLine = () => {
      if (currentLine.length === 0) return;
      currentLine.sort((a, b) => a.nx - b.nx);
      let lineStr = '';
      let prevRight = 0;
      let prevText = '';
      for (let k = 0; k < currentLine.length; k++) {
        const cur = currentLine[k];
        const clean = cur.text.trim();
        if (!clean) continue;
        if (lineStr.length > 0) {
          const gap = cur.nx - prevRight;
          const isSingleCjkPair =
            prevText.length === 1 &&
            clean.length === 1 &&
            /[\u3131-\uD79D\u4E00-\u9FFF]/.test(prevText) &&
            /[\u3131-\uD79D\u4E00-\u9FFF]/.test(clean);
          const isTightHangulWordFragment =
            /[\uAC00-\uD7A3]$/.test(prevText) &&
            /^[\uAC00-\uD7A3]/.test(clean) &&
            gap <= 0.014;
          const isTrackedDots = /^[.·…]+$/.test(prevText) && /^[.·…]+$/.test(clean);

          if (gap > 0.06) {
            lineStr += '    ';
          } else if (
            ((isSingleCjkPair || isTrackedDots) && gap <= 0.009) ||
            isTightHangulWordFragment
          ) {
            // 음절/어절 단위 한글 스팬이나 연속 점선 리더(..., ......)는 불필요한 공백 삽입 방지 (#3086, #3348)
            lineStr += '';
          } else if (gap > 0.003 || (!isSingleCjkPair && !isTrackedDots)) {
            lineStr += ' ';
          }
        }
        lineStr += clean;
        prevRight = cur.nx + cur.nw;
        prevText = clean;
      }
      if (lineStr.trim()) lines.push(lineStr.trim());
      currentLine = [];
    };

    for (const sp of sorted) {
      if (anchorNy !== null && Math.abs(sp.ny - anchorNy) > sameLineTol) {
        flushLine();
        anchorNy = sp.ny;
      } else if (anchorNy === null) {
        anchorNy = sp.ny;
      }
      currentLine.push(sp);
    }
    flushLine();
    return lines;
  };

  // 2단(Two-Column) 논문 레이아웃 자동 감지:
  // 일반 짧은 이미지/단일 단락(한·영 혼용 2줄 등)에서 2단으로 오인해 좌측·우측 줄 순서가 뒤섞이지 않도록
  // 좌·우 컬럼 모두 충분한 스팬과 뚜렷한 여백(gutter)이 존재할 때만 2단 분리를 적용합니다.
  const leftCol: PdfTextSpan[] = [];
  const rightCol: PdfTextSpan[] = [];
  const spanning: PdfTextSpan[] = [];

  for (const sp of valid) {
    const rightEdge = sp.nx + sp.nw;
    if (rightEdge <= 0.48) {
      leftCol.push(sp);
    } else if (sp.nx >= 0.52) {
      rightCol.push(sp);
    } else {
      spanning.push(sp);
    }
  }

  const leftRowCount = new Set(leftCol.map((s) => Math.round(s.ny / Math.max(0.015, sameLineTol)))).size;
  const rightRowCount = new Set(rightCol.map((s) => Math.round(s.ny / Math.max(0.015, sameLineTol)))).size;
  const hasHorizontalSentenceBridge = valid.some((a) =>
    valid.some(
      (b) =>
        a !== b &&
        Math.abs(a.ny - b.ny) <= sameLineTol &&
        a.nx + a.nw <= 0.52 &&
        b.nx >= 0.46 &&
        b.nx - (a.nx + a.nw) < 0.06
    )
  );

  const isTwoColumn =
    !options?.singleColumn &&
    !hasHorizontalSentenceBridge &&
    leftCol.length >= 2 &&
    rightCol.length >= 2 &&
    leftRowCount >= 2 &&
    rightRowCount >= 2 &&
    spanning.length <= Math.max(2, Math.floor(valid.length * 0.2));

  if (!isTwoColumn) {
    return buildBlockLines(valid).join('\n').trim();
  }

  const minColY = Math.min(
    ...leftCol.map((s) => s.ny),
    ...rightCol.map((s) => s.ny)
  );
  const maxColY = Math.max(
    ...leftCol.map((s) => s.ny + s.nh),
    ...rightCol.map((s) => s.ny + s.nh)
  );
  const topSpanning = spanning.filter((s) => s.ny < minColY);
  const midOrBottomSpanning = spanning.filter((s) => s.ny >= minColY && s.ny <= maxColY);
  const bottomSpanning = spanning.filter((s) => s.ny > maxColY);

  const orderedLines: string[] = [
    ...buildBlockLines(topSpanning),
    ...buildBlockLines([...leftCol, ...midOrBottomSpanning]),
    ...buildBlockLines(rightCol),
    ...buildBlockLines(bottomSpanning),
  ];

  return orderedLines.join('\n').trim();
}

async function extractPageTextAndSpans(
  page: any,
  pageW: number,
  pageH: number,
  viewportTransform?: number[]
): Promise<{ extractedText: string; textItems: PdfTextSpan[] }> {
  let extractedText = '';
  const textItems: PdfTextSpan[] = [];
  const vp =
    Array.isArray(viewportTransform) && viewportTransform.length >= 6
      ? viewportTransform
      : [1, 0, 0, -1, 0, pageH];
  const [va, vb, vc, vd, ve, vf] = vp;
  const projectPoint = (x: number, y: number): [number, number] => [
    va * x + vc * y + ve,
    vb * x + vd * y + vf,
  ];

  try {
    const textContent = await page.getTextContent();
    for (const item of textContent.items as any[]) {
      const str = typeof item.str === 'string' ? item.str : '';
      if (!str || !str.trim()) continue;
      const tm = Array.isArray(item.transform) ? item.transform : [12, 0, 0, 12, 0, 0];
      const ta = Number(tm[0]) || 0;
      const tb = Number(tm[1]) || 0;
      const tc = Number(tm[2]) || 0;
      const td = Number(tm[3]) || 0;
      const tx = Number(tm[4]) || 0;
      const ty = Number(tm[5]) || 0;

      const advMag = Math.hypot(ta, tb);
      const ascMag = Math.hypot(tc, td);
      const fontH = Math.max(8, ascMag || advMag || 12);
      const itemW =
        typeof item.width === 'number' && item.width > 0
          ? item.width
          : Math.max(fontH * 0.5, str.length * fontH * 0.52);
      const itemH = typeof item.height === 'number' && item.height > 0 ? item.height : fontH;

      const ux = advMag > 1e-6 ? ta / advMag : 1;
      const uy = advMag > 1e-6 ? tb / advMag : 0;
      const vx = ascMag > 1e-6 ? tc / ascMag : -uy;
      const vy = ascMag > 1e-6 ? td / ascMag : ux;

      const desc = itemH * 0.3;
      const asc = itemH * 0.85;
      const c1 = projectPoint(tx - vx * desc, ty - vy * desc);
      const c2 = projectPoint(tx + ux * itemW - vx * desc, ty + uy * itemW - vy * desc);
      const c3 = projectPoint(tx + vx * asc, ty + vy * asc);
      const c4 = projectPoint(tx + ux * itemW + vx * asc, ty + uy * itemW + vy * asc);

      const rawMinX = Math.min(c1[0], c2[0], c3[0], c4[0]);
      const rawMaxX = Math.max(c1[0], c2[0], c3[0], c4[0]);
      const rawMinY = Math.min(c1[1], c2[1], c3[1], c4[1]);
      const rawMaxY = Math.max(c1[1], c2[1], c3[1], c4[1]);

      if (rawMaxX <= 0 || rawMinX >= pageW || rawMaxY <= 0 || rawMinY >= pageH) {
        continue;
      }

      const clampedMinX = Math.max(0, Math.min(pageW, rawMinX));
      const clampedMaxX = Math.max(clampedMinX, Math.min(pageW, rawMaxX));
      const clampedMinY = Math.max(0, Math.min(pageH, rawMinY));
      const clampedMaxY = Math.max(clampedMinY, Math.min(pageH, rawMaxY));

      const nx = clampedMinX / pageW;
      const ny = clampedMinY / pageH;
      const nw = Math.max(0.005, Math.min(1 - nx, (clampedMaxX - clampedMinX) / pageW));
      const nh = Math.max(0.008, Math.min(1 - ny, (clampedMaxY - clampedMinY) / pageH));

      const span: PdfTextSpan = { text: str, nx, ny, nw, nh };
      textItems.push(span);
    }

    extractedText = assembleReadingOrderTextFromSpans(textItems);
  } catch {
    // ignore text extraction errors
  }
  return { extractedText, textItems };
}

export const __testExtractPageTextAndSpans = extractPageTextAndSpans;

export function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.includes(',') ? base64.split(',')[1] : base64;
  if (typeof atob === 'function') {
    const bin = atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const lookup = new Uint8Array(256);
  for (let i = 0; i < chars.length; i++) lookup[chars.charCodeAt(i)] = i;
  let bufferLength = clean.length * 0.75;
  if (clean[clean.length - 1] === '=') bufferLength--;
  if (clean[clean.length - 2] === '=') bufferLength--;
  const bytes = new Uint8Array(bufferLength);
  let p = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const encoded1 = lookup[clean.charCodeAt(i)];
    const encoded2 = lookup[clean.charCodeAt(i + 1)];
    const encoded3 = lookup[clean.charCodeAt(i + 2)];
    const encoded4 = lookup[clean.charCodeAt(i + 3)];
    bytes[p++] = (encoded1 << 2) | (encoded2 >> 4);
    if (p < bufferLength) bytes[p++] = ((encoded2 & 15) << 4) | (encoded3 >> 2);
    if (p < bufferLength) bytes[p++] = ((encoded3 & 3) << 6) | (encoded4 & 63);
  }
  return bytes;
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, Array.from(sub));
  }
  if (typeof btoa === 'function') return btoa(binary);
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
  return '';
}

/**
 * public/pdfjs/ 에 배치된 오프라인 pdfjs-dist 엔진을 동적으로 로드 (Metro 번들러 충돌/비대화 0%)
 */
async function loadOfflinePdfJs(): Promise<any | null> {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  if (cachedPdfJs) return cachedPdfJs;

  try {
    const dynamicImport = new Function('u', 'return import(u)') as (u: string) => Promise<any>;
    const origin = window.location.origin;
    const pdfjs = await dynamicImport(`${origin}/pdfjs/pdf.min.mjs`);
    if (pdfjs?.GlobalWorkerOptions) {
      pdfjs.GlobalWorkerOptions.workerSrc = `${origin}/pdfjs/pdf.worker.min.mjs`;
    }
    cachedPdfJs = pdfjs;
    return pdfjs;
  } catch (err) {
    console.warn('Offline PDF.js load fallback:', err);
    return null;
  }
}

/**
 * 이미지 Data URL을 HTMLImageElement로 비동기 로드
 */
function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = src;
  });
}

/**
 * 단어/문자 단위 Canvas 2D 줄바꿈 유틸 (한글/영문 혼용 정밀 지원)
 */
function wrapCanvasLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const result: string[] = [];
  const paragraphs = (text || '').split('\n');
  for (const para of paragraphs) {
    if (!para.trim()) {
      result.push('');
      continue;
    }
    let current = '';
    for (let i = 0; i < para.length; i++) {
      const ch = para[i];
      const next = current + ch;
      if (ctx.measureText(next).width > maxWidth && current.length > 0) {
        result.push(current);
        current = ch === ' ' ? '' : ch;
      } else {
        current = next;
      }
    }
    if (current) result.push(current);
  }
  return result;
}

/**
 * 지연 렌더링된 페이지(대용량 PDF의 중간/후반 페이지)를 실제로 화면에 보여줄 때
 * 캐시된 PDF.js 문서 핸들을 재사용하여 즉시 렌더링 (+ 미인덱싱 본문 텍스트 동시 추출)
 */
export async function ensurePdfPageRendered(pageData: PdfPageData): Promise<string | undefined> {
  if (pageData.renderedImageUri && pageData.textIndexed !== false) {
    return pageData.renderedImageUri;
  }
  if (!pageData.sourceDocId || !pageData.sourcePageNumber) return pageData.renderedImageUri;
  const rawBytes = await loadPdfBinary(pageData.sourceDocId);
  if (!rawBytes) return pageData.renderedImageUri;
  if (Platform.OS !== 'web' || typeof document === 'undefined') return pageData.renderedImageUri;

  try {
    const pdfDoc = await getOrOpenPdfJsDocument(pageData.sourceDocId, rawBytes);
    if (!pdfDoc) return pageData.renderedImageUri;

    const pNum = Math.max(1, Math.min(pdfDoc.numPages || 1, pageData.sourcePageNumber));
    const page = await pdfDoc.getPage(pNum);
    const baseViewport = page.getViewport({ scale: 1.0 });
    const pageW = Math.max(1, baseViewport.width);
    const pageH = Math.max(1, baseViewport.height);
    pageData.aspectRatio = pageW / pageH;

    let dataUrl = pageData.renderedImageUri;
    if (!dataUrl) {
      const targetWidth = 960;
      const renderScale = Math.min(2.0, Math.max(1.0, targetWidth / pageW));
      const viewport = page.getViewport({ scale: renderScale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport }).promise;
        dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        pageData.renderedImageUri = dataUrl;
      }
    }

    if (pageData.textIndexed === false) {
      const { extractedText, textItems } = await extractPageTextAndSpans(
        page,
        pageW,
        pageH,
        baseViewport.transform
      );
      pageData.content = extractedText;
      pageData.textItems = textItems;
      const firstLine = extractedText.split('\n').find((l) => l.trim().length > 2);
      if (firstLine) pageData.title = firstLine.slice(0, 48);
      pageData.textIndexed = true;
    }

    return dataUrl;
  } catch (err) {
    console.warn('On-demand PDF page render error:', err);
    return pageData.renderedImageUri;
  }
}

/**
 * 긴 PDF 문서의 나머지 페이지 본문 검색 데이터(content, textItems)와 썸네일/원본 그래픽을
 * UI 차단 없이 백그라운드 청크로 점진적으로 준비합니다.
 */
export async function hydratePdfPagesInBackground(
  sourceDocId: string,
  pages: PdfPageData[],
  onBatchHydrated: (
    updates: Array<{
      pageIndex: number;
      pageId?: string;
      sourceDocId?: string;
      sourcePageNumber?: number;
      content: string;
      textItems: PdfTextSpan[];
      title?: string;
      aspectRatio: number;
      renderedImageUri?: string;
    }>,
    progress: { indexed: number; total: number; isComplete: boolean; isScannedPdf: boolean }
  ) => void,
  signal?: AbortSignal
): Promise<void> {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;
  if (pages.length === 0) return;

  const docCache = new Map<string, any>();
  const getDocForId = async (docId: string): Promise<any | null> => {
    if (docCache.has(docId)) return docCache.get(docId);
    const rawBytes = await loadPdfBinary(docId);
    if (!rawBytes) {
      docCache.set(docId, null);
      return null;
    }
    try {
      const doc = await getOrOpenPdfJsDocument(docId, rawBytes);
      docCache.set(docId, doc || null);
      return doc || null;
    } catch {
      docCache.set(docId, null);
      return null;
    }
  };

  if (sourceDocId) {
    const primaryDoc = await getDocForId(sourceDocId);
    if (!primaryDoc && !pages.some((p) => p.sourceDocId && p.sourceDocId !== sourceDocId)) {
      return;
    }
  }

  const total = pages.length;
  const shouldRenderPreviewInBg = total <= 24;
  let indexedCount = pages.filter(
    (p) => p.textIndexed !== false && (!shouldRenderPreviewInBg || Boolean(p.renderedImageUri))
  ).length;
  let totalTextChars = pages.reduce((sum, p) => sum + (p.content?.trim().length || 0), 0);

  const pendingIndices: number[] = [];
  for (let idx = 0; idx < pages.length; idx++) {
    const p = pages[idx];
    if (!p.sourceDocId) continue;
    const needsText = p.textIndexed === false;
    const needsImage = shouldRenderPreviewInBg && !p.renderedImageUri;
    if (needsText || needsImage) {
      pendingIndices.push(idx);
    }
  }

  if (pendingIndices.length === 0) {
    onBatchHydrated([], {
      indexed: total,
      total,
      isComplete: true,
      isScannedPdf: totalTextChars < 20,
    });
    return;
  }

  const CHUNK_SIZE = 3;
  for (let start = 0; start < pendingIndices.length; start += CHUNK_SIZE) {
    if (signal?.aborted) return;
    const slice = pendingIndices.slice(start, start + CHUNK_SIZE);
    const batchUpdates: Array<{
      pageIndex: number;
      pageId?: string;
      sourceDocId?: string;
      sourcePageNumber?: number;
      content: string;
      textItems: PdfTextSpan[];
      title?: string;
      aspectRatio: number;
      renderedImageUri?: string;
    }> = [];

    for (const pageIdx of slice) {
      if (signal?.aborted) return;
      const target = pages[pageIdx];
      const docId = target.sourceDocId;
      if (!docId) {
        indexedCount++;
        continue;
      }
      const pNum = target.sourcePageNumber || pageIdx + 1;
      try {
        const pdfDoc = await getDocForId(docId);
        if (!pdfDoc) {
          indexedCount++;
          continue;
        }
        const page = await pdfDoc.getPage(Math.max(1, Math.min(pdfDoc.numPages || 1, pNum)));
        const baseViewport = page.getViewport({ scale: 1.0 });
        const pageW = Math.max(1, baseViewport.width);
        const pageH = Math.max(1, baseViewport.height);

        let renderedImageUri = target.renderedImageUri;
        if (!renderedImageUri && shouldRenderPreviewInBg) {
          const targetWidth = 900;
          const renderScale = Math.min(2.0, Math.max(1.0, targetWidth / pageW));
          const viewport = page.getViewport({ scale: renderScale });
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(viewport.width);
          canvas.height = Math.round(viewport.height);
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            await page.render({ canvasContext: ctx, viewport }).promise;
            renderedImageUri = canvas.toDataURL('image/jpeg', 0.8);
          }
        }

        let extractedText = target.content || '';
        let textItems = target.textItems || [];
        if (target.textIndexed === false) {
          const res = await extractPageTextAndSpans(
            page,
            pageW,
            pageH,
            baseViewport.transform
          );
          extractedText = res.extractedText;
          textItems = res.textItems;
          totalTextChars += extractedText.trim().length;
        }
        const firstLine = extractedText.split('\n').find((l) => l.trim().length > 2);

        batchUpdates.push({
          pageIndex: pageIdx,
          pageId: target.id,
          sourceDocId: docId,
          sourcePageNumber: target.sourcePageNumber,
          content: extractedText,
          textItems,
          title: firstLine ? firstLine.slice(0, 48) : undefined,
          aspectRatio: pageW / pageH,
          renderedImageUri,
        });
        indexedCount++;
      } catch {
        indexedCount++;
      }
    }

    const isComplete = start + CHUNK_SIZE >= pendingIndices.length;
    onBatchHydrated(batchUpdates, {
      indexed: Math.min(total, indexedCount),
      total,
      isComplete,
      isScannedPdf: isComplete && totalTextChars < 20,
    });

    // 다음 프레임 양보 (60~120fps 스크롤/필기 유지)
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

export type PdfInputSource =
  | File
  | {
      name: string;
      bytes: Uint8Array | ArrayBuffer;
    };

/**
 * 실제 업로드된 .pdf 바이너리 파일을 첫 페이지와 주변 페이지만 먼저 렌더링해 즉시 열고,
 * 나머지 페이지의 본문 검색 데이터는 백그라운드에서 점진적으로 준비합니다.
 * 원본 렌더러를 사용할 수 없거나 손상/암호화된 파일일 경우 명확한 사유(fallbackReason)를 반환합니다.
 */
/**
 * PDF.js 문서 객체에서 표준 PDF 목차(/Outlines) 계층을 추출합니다.
 */
export async function extractPdfJsOutlineItems(
  pdfDoc: any,
  maxItems = 300
): Promise<PdfOutlineItem[]> {
  if (!pdfDoc || typeof pdfDoc.getOutline !== 'function') return [];
  try {
    const rawOutline = await pdfDoc.getOutline();
    if (!Array.isArray(rawOutline) || rawOutline.length === 0) return [];
    const numPages = Math.max(1, Number(pdfDoc.numPages) || 1);
    const items: PdfOutlineItem[] = [];

    const walk = async (nodes: any[], level: number) => {
      for (const node of nodes) {
        if (items.length >= maxItems) return;
        let pageNumber = 1;
        try {
          let destArr: any = null;
          if (typeof node?.dest === 'string' && typeof pdfDoc.getDestination === 'function') {
            destArr = await pdfDoc.getDestination(node.dest);
          } else if (Array.isArray(node?.dest)) {
            destArr = node.dest;
          }
          if (Array.isArray(destArr) && destArr.length > 0) {
            const first = destArr[0];
            if (typeof first === 'number' && Number.isFinite(first)) {
              pageNumber = Math.max(1, Math.min(numPages, Math.floor(first) + 1));
            } else if (first && typeof first === 'object' && typeof pdfDoc.getPageIndex === 'function') {
              const pIdx = await pdfDoc.getPageIndex(first);
              if (Number.isFinite(pIdx)) {
                pageNumber = Math.max(1, Math.min(numPages, pIdx + 1));
              }
            }
          }
        } catch {
          // 잘못된 dest는 1쪽으로 폴백
        }

        const cleanTitle = String(node?.title || '').trim() || `목차 ${items.length + 1}`;
        items.push({
          id: `outl_${items.length}_${level}_${pageNumber}`,
          title: cleanTitle,
          pageNumber,
          level,
        });

        if (Array.isArray(node?.items) && node.items.length > 0) {
          await walk(node.items, level + 1);
        }
      }
    };

    await walk(rawOutline, 0);
    return items;
  } catch {
    return [];
  }
}

/**
 * pdf-lib PDFDocument 객체에서 표준 /Outlines 트리를 직접 파싱합니다.
 * (PDF.js 워커가 없는 Node 테스트 또는 네이티브 폴백 경로에서도 한글/영문 계층 목차 복원 보장)
 */
export function extractPdfLibOutlineItems(
  pdfLibDoc: any,
  maxItems = 300
): PdfOutlineItem[] {
  if (!pdfLibDoc || !pdfLibDoc.catalog || !pdfLibDoc.context) return [];
  try {
    const outlinesObj = pdfLibDoc.catalog.lookup(PDFName.of('Outlines'));
    if (!(outlinesObj instanceof PDFDict)) return [];
    const pages = typeof pdfLibDoc.getPages === 'function' ? pdfLibDoc.getPages() : [];
    const numPages = Math.max(1, pages.length || 1);
    const items: PdfOutlineItem[] = [];
    const visited = new Set<any>();

    const resolvePageFromDest = (destObj: any): number => {
      if (!(destObj instanceof PDFArray) || destObj.size() === 0) return 1;
      const first = destObj.get(0);
      const firstKey = typeof first?.toString === 'function' ? first.toString() : '';
      const pIdx = pages.findIndex(
        (p: any) => p.ref === first || (firstKey && typeof p.ref?.toString === 'function' && p.ref.toString() === firstKey)
      );
      return pIdx >= 0 ? Math.max(1, Math.min(numPages, pIdx + 1)) : 1;
    };

    const walkChain = (headRef: any, level: number) => {
      let cur = headRef;
      while (cur && items.length < maxItems) {
        const looked = pdfLibDoc.context.lookup(cur);
        if (!(looked instanceof PDFDict) || visited.has(looked)) break;
        visited.add(looked);

        const titleObj = looked.lookup(PDFName.of('Title'));
        let rawTitle = '';
        if (titleObj && typeof (titleObj as any).decodeText === 'function') {
          rawTitle = String((titleObj as any).decodeText());
        } else if (titleObj) {
          rawTitle = String(titleObj);
        }
        const cleanTitle = rawTitle.trim() || `목차 ${items.length + 1}`;

        let destObj = looked.lookup(PDFName.of('Dest'));
        if (!destObj) {
          const actionObj = looked.lookup(PDFName.of('A'));
          if (actionObj instanceof PDFDict) {
            destObj = actionObj.lookup(PDFName.of('D'));
          }
        }
        const pageNumber = resolvePageFromDest(destObj);

        items.push({
          id: `outl_${items.length}_${level}_${pageNumber}`,
          title: cleanTitle,
          pageNumber,
          level,
        });

        const firstChild = looked.get(PDFName.of('First'));
        if (firstChild) {
          walkChain(firstChild, level + 1);
        }
        cur = looked.get(PDFName.of('Next'));
      }
    };

    const rootFirst = outlinesObj.get(PDFName.of('First'));
    if (rootFirst) {
      walkChain(rootFirst, 0);
    }
    return items;
  } catch {
    return [];
  }
}

export interface RenderRealPdfOptions {
  password?: string;
  throwOnPassword?: boolean;
}

export async function renderRealPdfFile(
  fileOrSource: PdfInputSource,
  onProgressOrOptions?: ((current: number, total: number) => void) | RenderRealPdfOptions,
  maybeOptions?: RenderRealPdfOptions
): Promise<{
  pages: PdfPageData[];
  meta: PdfDocumentMeta;
  usedRealRenderer: boolean;
  sourceDocId: string;
  fallbackReason?: string;
  isScannedPdf?: boolean;
  outline?: PdfOutlineItem[];
}> {
  const onProgress =
    typeof onProgressOrOptions === 'function' ? onProgressOrOptions : undefined;
  const options: RenderRealPdfOptions =
    typeof onProgressOrOptions === 'object' && onProgressOrOptions !== null
      ? onProgressOrOptions
      : maybeOptions || {};
  const fileName = fileOrSource.name || '불러온_문서.pdf';
  const baseName = fileName.replace(/\.pdf$/i, '') || '불러온 문서';
  const rawBuffer: ArrayBuffer =
    typeof (fileOrSource as File).arrayBuffer === 'function'
      ? await (fileOrSource as File).arrayBuffer()
      : (fileOrSource as { bytes: Uint8Array | ArrayBuffer }).bytes instanceof Uint8Array
      ? ((fileOrSource as { bytes: Uint8Array }).bytes.buffer.slice(
          (fileOrSource as { bytes: Uint8Array }).bytes.byteOffset,
          (fileOrSource as { bytes: Uint8Array }).bytes.byteOffset +
            (fileOrSource as { bytes: Uint8Array }).bytes.byteLength
        ) as ArrayBuffer)
      : ((fileOrSource as { bytes: ArrayBuffer }).bytes as ArrayBuffer);

  const rawBytes = new Uint8Array(rawBuffer.slice(0));
  if (!hasValidPdfSignature(rawBytes)) {
    throw new Error(UI_MESSAGES.PDF_OPEN_INVALID);
  }

  const { sourceDocId } = await reuseOrRegisterSharedPdfBinary(rawBytes);

  let fallbackReason: string | undefined;

  // 1차: 실제 PDF.js 엔진으로 중소형 문서(최대 12쪽)는 즉시 전체 렌더링 + 대용량 문서는 지연/백그라운드 처리
  const pdfjs = await loadOfflinePdfJs();
  if (pdfjs && typeof document !== 'undefined') {
    try {
      const pdfDoc = await getOrOpenPdfJsDocument(sourceDocId, rawBytes, options.password);
      const numPages = Math.max(1, pdfDoc.numPages || 1);

      let meta: PdfDocumentMeta = {};
      try {
        const metaObj = await pdfDoc.getMetadata();
        const info = metaObj?.info || {};
        meta = {
          author: info.Author ? String(info.Author) : undefined,
          subject: info.Subject ? String(info.Subject) : undefined,
          keywords: info.Keywords ? String(info.Keywords) : undefined,
        };
      } catch {
        // ignore metadata errors
      }

      // 12쪽 이하 PDF(예: 8쪽 테스트 문서)는 모든 쪽의 원본 그림을 즉시 렌더링하여 새로고침 직후에도 누락 0% 보장
      const eagerPageCount = Math.min(numPages, 12);
      const pages: PdfPageData[] = [];
      let defaultAspect = 720 / 1018;
      let eagerTextChars = 0;

      for (let i = 1; i <= eagerPageCount; i++) {
        onProgress?.(i, eagerPageCount);
        const page = await pdfDoc.getPage(i);
        const baseViewport = page.getViewport({ scale: 1.0 });
        const pageW = Math.max(1, baseViewport.width);
        const pageH = Math.max(1, baseViewport.height);
        if (i === 1) defaultAspect = pageW / pageH;

        const targetWidth = numPages > 6 ? 900 : 1080;
        const renderScale = Math.min(2.0, Math.max(1.0, targetWidth / pageW));
        const viewport = page.getViewport({ scale: renderScale });

        const canvas = document.createElement('canvas');
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        const ctx = canvas.getContext('2d');
        let renderedImageUri: string | undefined;
        if (ctx) {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvasContext: ctx, viewport }).promise;
          renderedImageUri = canvas.toDataURL('image/jpeg', numPages > 6 ? 0.78 : 0.86);
        }

        const { extractedText, textItems } = await extractPageTextAndSpans(
          page,
          pageW,
          pageH,
          baseViewport.transform
        );
        eagerTextChars += extractedText.trim().length;
        const firstLine = extractedText.split('\n').find((l) => l.trim().length > 2);

        pages.push({
          id: `pdfp_${Date.now()}_${i}_${Math.random().toString(36).substring(2, 6)}`,
          pageNumber: i,
          title: firstLine ? firstLine.slice(0, 48) : `${baseName} — Page ${i}`,
          subtitle: `${fileName} (${i}/${numPages} 페이지 · 원본 PDF)`,
          content: extractedText,
          sourcePdfName: fileName,
          renderedImageUri,
          aspectRatio: pageW / pageH,
          textItems,
          sourceDocId,
          sourcePageNumber: i,
          textIndexed: true,
        });
      }

      // 나머지 페이지는 경량 메타 엔트리로 즉시 구성 (표시 시 지연 렌더링 + 백그라운드 텍스트 인덱싱)
      for (let i = eagerPageCount + 1; i <= numPages; i++) {
        pages.push({
          id: `pdfp_${Date.now()}_${i}_${Math.random().toString(36).substring(2, 6)}`,
          pageNumber: i,
          title: `${baseName} — Page ${i}`,
          subtitle: `${fileName} (${i}/${numPages} 페이지 · 원본 PDF)`,
          content: '',
          sourcePdfName: fileName,
          aspectRatio: defaultAspect,
          sourceDocId,
          sourcePageNumber: i,
          textIndexed: false,
        });
      }

      let outline = await extractPdfJsOutlineItems(pdfDoc);
      if (outline.length === 0) {
        try {
          const pdfLibDoc = await PDFDocument.load(rawBytes, { ignoreEncryption: true });
          outline = extractPdfLibOutlineItems(pdfLibDoc);
        } catch {
          // pdf-lib 목차 보조 파싱 실패 시 무시
        }
      }

      const isScannedPdf = eagerPageCount > 0 && eagerTextChars < 20;
      return {
        pages,
        meta,
        usedRealRenderer: true,
        sourceDocId,
        isScannedPdf,
        outline,
      };
    } catch (err: any) {
      if (err instanceof PdfPasswordError) throw err;
      const errName = String(err?.name || '').toLowerCase();
      const errMsg = String(err?.message || '').toLowerCase();
      const isPasswordErr =
        errName.includes('password') || errMsg.includes('password') || errMsg.includes('encrypted');
      if (isPasswordErr) {
        if (options.throwOnPassword) {
          const incorrect =
            Number(err?.code) === 2 || errMsg.includes('incorrect') || options.password !== undefined;
          throw new PdfPasswordError(
            incorrect
              ? 'PDF 비밀번호가 올바르지 않습니다. 다시 입력해 주세요.'
              : '이 PDF 문서는 암호로 보호되어 있습니다. 비밀번호를 입력해 주세요.',
            incorrect
          );
        }
        fallbackReason = UI_MESSAGES.PDF_OPEN_ENCRYPTED;
      } else {
        fallbackReason =
          '브라우저 PDF 원본 렌더러로 이 파일을 해석하지 못해 기본 페이지 구조 모드로 열었습니다.';
      }
      console.warn('PDF.js render failed, falling back to pdf-lib:', err);
    }
  } else {
    fallbackReason = UI_MESSAGES.PDF_NATIVE_RENDERER_FALLBACK;
  }

  // 2차 폴백 (네이티브 환경 또는 PDF.js 미지원 시): pdf-lib로 정확한 페이지 수·비율·메타 파싱 + 사유 명시
  let pageCount = 0;
  let fallbackMeta: PdfDocumentMeta = {};
  let fallbackOutline: PdfOutlineItem[] = [];
  const pageAspects: number[] = [];

  try {
    const pdfLibDoc = await PDFDocument.load(rawBytes, { ignoreEncryption: true });
    if (pdfLibDoc.isEncrypted && options.throwOnPassword && !options.password) {
      throw new PdfPasswordError(
        '이 PDF 문서는 암호로 보호되어 있습니다. 비밀번호를 입력해 주세요.',
        false
      );
    }
    pageCount = Math.max(1, pdfLibDoc.getPageCount());
    if (pdfLibDoc.isEncrypted && !fallbackReason) {
      fallbackReason = UI_MESSAGES.PDF_OPEN_ENCRYPTED;
    }
    fallbackMeta = {
      author: pdfLibDoc.getAuthor() || undefined,
      subject: pdfLibDoc.getSubject() || undefined,
      keywords: pdfLibDoc.getKeywords() || undefined,
    };
    fallbackOutline = extractPdfLibOutlineItems(pdfLibDoc);
    for (let i = 0; i < pageCount; i++) {
      const pg = pdfLibDoc.getPage(i);
      const crop = typeof pg.getCropBox === 'function' ? pg.getCropBox() : pg.getSize();
      const rawW = Math.max(1, crop?.width || pg.getSize().width);
      const rawH = Math.max(1, crop?.height || pg.getSize().height);
      const rot = (((pg.getRotation?.().angle || 0) % 360) + 360) % 360;
      const visW = rot === 90 || rot === 270 ? rawH : rawW;
      const visH = rot === 90 || rot === 270 ? rawW : rawH;
      pageAspects.push(visW / Math.max(1, visH));
    }
  } catch (fallbackErr) {
    if (fallbackErr instanceof PdfPasswordError) throw fallbackErr;
    let raw = '';
    const maxScan = Math.min(rawBytes.length, 4 * 1024 * 1024);
    for (let i = 0; i < maxScan; i++) {
      raw += String.fromCharCode(rawBytes[i]);
    }
    const pageMatches = raw.match(/\/Type\s*\/Page\b(?!s)/g);
    if (!pageMatches || pageMatches.length === 0) {
      throw new Error(UI_MESSAGES.PDF_OPEN_INVALID);
    }
    pageCount = pageMatches.length;
  }

  const sizeKb = Math.max(1, Math.round(rawBytes.byteLength / 1024));
  const pages: PdfPageData[] = Array.from({ length: pageCount }).map((_, idx) => ({
    id: `pdfp_${Date.now()}_${idx + 1}_${Math.random().toString(36).substring(2, 6)}`,
    pageNumber: idx + 1,
    title: `${baseName} — Page ${idx + 1}`,
    subtitle: `${fileName} (${idx + 1}/${pageCount} 페이지 · ${sizeKb} KB)`,
    content: fallbackReason || UI_MESSAGES.PDF_NATIVE_RENDERER_FALLBACK,
    sourcePdfName: fileName,
    aspectRatio: pageAspects[idx] || 720 / 1018,
    sourceDocId,
    sourcePageNumber: idx + 1,
    textIndexed: true,
  }));

  return {
    pages,
    meta: fallbackMeta,
    usedRealRenderer: false,
    sourceDocId,
    fallbackReason: fallbackReason || UI_MESSAGES.PDF_NATIVE_RENDERER_FALLBACK,
    isScannedPdf: false,
    outline: fallbackOutline,
  };
}

export interface PdfPlatformCapabilities {
  platform: string;
  supportsOriginalPageRaster: boolean;
  supportsEmbeddedTextAndAspectFallback: boolean;
  supportsImagesToPdf: boolean;
  summaryLabel: string;
  prePickNotice: string;
}

/**
 * 실행 플랫폼(웹 vs Android/iOS)에서 PDF 원본 렌더링 및 변환 기능의 지원 범위를 반환합니다.
 */
export function getPdfPlatformCapabilities(): PdfPlatformCapabilities {
  if (Platform.OS === 'web') {
    return {
      platform: 'web',
      supportsOriginalPageRaster: true,
      supportsEmbeddedTextAndAspectFallback: true,
      supportsImagesToPdf: true,
      summaryLabel: '원본 PDF 렌더링 · 텍스트 검색 · 필기 · 이미지→PDF 지원',
      prePickNotice:
        '실제 PDF 원본 레이아웃·표·이미지를 고화질 렌더링하고 텍스트 검색 및 필기까지 자동 지원합니다.',
    };
  }

  return {
    platform: Platform.OS,
    supportsOriginalPageRaster: false,
    supportsEmbeddedTextAndAspectFallback: true,
    supportsImagesToPdf: false,
    summaryLabel: '페이지 수·비율 불러오기 + 프레임 위 필기 지원 (원본 픽셀·내장 OCR 웹 전용)',
    prePickNotice:
      '모바일 기기에서는 PDF 페이지 수·비율·목차를 불러와 프레임 위 필기·메모를 할 수 있습니다. 원본 페이지 그래픽 렌더링 및 이미지 여러 장→PDF 변환은 웹 브라우저 환경에서 지원됩니다.',
  };
}

/**
 * 여러 장의 이미지 파일(.png, .jpg, .webp 등)을 하나의 PDF 페이지 배열로 즉시 변환 (Create PDF from Images)
 */
export async function createPdfPagesFromImages(files: File[]): Promise<PdfPageData[]> {
  const pages: PdfPageData[] = [];

  for (let idx = 0; idx < files.length; idx++) {
    const file = files[idx];
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });

    // 이미지 용량 최적화 (최대 폭 1240px JPEG 압축)
    let optimizedUri = dataUrl;
    let aspectRatio = 720 / 1018;

    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      if (!dataUrl.startsWith('data:image/')) {
        throw new Error(`'${file.name}' 파일은 지원되는 이미지 형식이 아닙니다. PNG/JPG/WEBP 파일을 선택해 주세요.`);
      }
      try {
        const img = await loadHtmlImage(dataUrl);
        aspectRatio = img.width / Math.max(1, img.height);
        const maxW = 1240;
        const scale = img.width > maxW ? maxW / img.width : 1;
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        const ctx = c.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, c.width, c.height);
          ctx.drawImage(img, 0, 0, c.width, c.height);
          optimizedUri = c.toDataURL('image/jpeg', 0.88);
        }
      } catch {
        throw new Error(`'${file.name}' 이미지를 불러오지 못했습니다. 손상되지 않은 이미지인지 확인해 주세요.`);
      }
    }

    pages.push({
      id: `imgpdf_${Date.now()}_${idx + 1}_${Math.random().toString(36).substring(2, 6)}`,
      pageNumber: idx + 1,
      title: file.name.replace(/\.[^.]+$/, '') || `이미지 페이지 ${idx + 1}`,
      subtitle: `이미지에서 생성됨 (${idx + 1}/${files.length})`,
      content: '',
      sourcePdfName: file.name,
      renderedImageUri: optimizedUri,
      aspectRatio,
    });
  }

  return pages;
}

export interface CompositePageRenderParams {
  pageNumber: number;
  totalPages: number;
  pageWidth: number;
  pageHeight: number;
  isPdfMode: boolean;
  isNightMode: boolean;
  paperTemplate: PaperTemplate;
  pdfPage: PdfPageData | null;
  marginConfig?: PdfPageMarginConfig;
  basePageWidth?: number;
  basePageHeight?: number;
  strokes: FreeHandStroke[];
  textBoxes: FreeTextBox[];
  stamps: PdfStampItem[];
  redactions: PdfRedactionRect[];
  pageImages?: NoteImage[];
  pageOverlays?: PageOverlayItem[];
  pageHighlights?: PdfTextHighlightRect[];
  watermark?: PdfWatermarkConfig;
  headerFooter?: PdfHeaderFooterConfig;
  scale?: number;
  /** true일 경우 원본 배경/PDF 이미지를 그리지 않고 필기·텍스트·스탬프·워터마크만 투명 캔버스에 렌더링 (원본 벡터 PDF 페이지 위 오버레이용) */
  annotationOnlyTransparent?: boolean;
}

/**
 * 단일 문서 페이지(원본 PDF 이미지/본문 + 속지 + 수정테이프 + 첨부사진/서명 + 워터마크 + 머리글/바닥글 + 필기 + 텍스트 + 스탬프 + 먹칠)를
 * 고해상도 HTML5 Canvas로 합성합니다. (실제 PDF 내보내기 & PNG 저장 공용 엔진)
 */
export async function renderCompositePageToCanvas(
  params: CompositePageRenderParams
): Promise<HTMLCanvasElement | null> {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return null;

  const {
    pageNumber,
    totalPages,
    pageWidth,
    pageHeight,
    isPdfMode,
    isNightMode,
    paperTemplate,
    pdfPage,
    marginConfig,
    basePageWidth,
    basePageHeight,
    strokes,
    textBoxes,
    stamps,
    redactions,
    pageImages = [],
    pageOverlays = [],
    pageHighlights = [],
    watermark,
    headerFooter,
    scale = 2,
    annotationOnlyTransparent = false,
  } = params;

  const contentW =
    basePageWidth && basePageWidth > 0 ? Math.min(pageWidth, basePageWidth) : pageWidth;
  const contentH =
    basePageHeight && basePageHeight > 0 ? Math.min(pageHeight, basePageHeight) : pageHeight;

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(pageWidth * scale);
  canvas.height = Math.round(pageHeight * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.scale(scale, scale);

  if (!annotationOnlyTransparent) {
    // 지연 렌더링된 페이지가 아직 렌더링되지 않았다면 지금 즉시 렌더링
    if (isPdfMode && pdfPage && !pdfPage.renderedImageUri && pdfPage.sourceDocId) {
      await ensurePdfPageRendered(pdfPage);
    }

    // 1. 배경색 및 속지 패턴
    const isDarkBg = isNightMode || paperTemplate === 'dark';
    ctx.fillStyle = isNightMode ? '#0F172A' : paperTemplate === 'dark' ? '#1E293B' : '#FFFFFF';
    ctx.fillRect(0, 0, pageWidth, pageHeight);

    if (!pdfPage?.renderedImageUri && (!isPdfMode || paperTemplate !== 'blank')) {
      if (paperTemplate === 'lined' || paperTemplate === 'cornell') {
        ctx.strokeStyle = isDarkBg ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)';
        ctx.lineWidth = 1;
        for (let y = 14; y < contentH; y += 28) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(contentW, y);
          ctx.stroke();
        }
        if (paperTemplate === 'cornell') {
          ctx.strokeStyle = 'rgba(225,29,72,0.24)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(contentW * 0.28, 0);
          ctx.lineTo(contentW * 0.28, contentH);
          ctx.stroke();
        }
      } else if (paperTemplate === 'grid' || paperTemplate === 'dark') {
        ctx.strokeStyle = isDarkBg ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.07)';
        ctx.lineWidth = 1;
        for (let x = 0; x <= contentW; x += 24) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, contentH);
          ctx.stroke();
        }
        for (let y = 0; y <= contentH; y += 24) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(contentW, y);
          ctx.stroke();
        }
      } else if (paperTemplate === 'dot') {
        ctx.fillStyle = 'rgba(15,23,42,0.16)';
        for (let x = 10; x < contentW; x += 20) {
          for (let y = 10; y < contentH; y += 20) {
            ctx.beginPath();
            ctx.arc(x, y, 1.2, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }

    // 1.5 확장 필기 여백 영역 배경/구분선 렌더링 (127)
    if (marginConfig && (marginConfig.rightExtraPx > 0 || marginConfig.bottomExtraPx > 0)) {
      ctx.save();
      ctx.fillStyle = isDarkBg ? '#1E293B' : '#F8FAFC';
      if (marginConfig.rightExtraPx > 0 && pageWidth > contentW) {
        ctx.fillRect(contentW, 0, pageWidth - contentW, pageHeight);
      }
      if (marginConfig.bottomExtraPx > 0 && pageHeight > contentH) {
        ctx.fillRect(0, contentH, contentW, pageHeight - contentH);
      }
      ctx.strokeStyle = isDarkBg ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.1)';
      ctx.lineWidth = 0.8;
      for (let y = 24; y < pageHeight; y += 24) {
        if (marginConfig.rightExtraPx > 0 && pageWidth > contentW) {
          ctx.beginPath();
          ctx.moveTo(contentW + 6, y);
          ctx.lineTo(pageWidth - 6, y);
          ctx.stroke();
        }
      }
      if (marginConfig.bottomExtraPx > 0 && pageHeight > contentH) {
        for (let y = contentH + 24; y < pageHeight; y += 24) {
          ctx.beginPath();
          ctx.moveTo(8, y);
          ctx.lineTo(contentW - 8, y);
          ctx.stroke();
        }
      }
      ctx.strokeStyle = isDarkBg ? '#475569' : '#CBD5E1';
      ctx.setLineDash([4, 4]);
      if (marginConfig.rightExtraPx > 0 && pageWidth > contentW) {
        ctx.beginPath();
        ctx.moveTo(contentW, 0);
        ctx.lineTo(contentW, pageHeight);
        ctx.stroke();
      }
      if (marginConfig.bottomExtraPx > 0 && pageHeight > contentH) {
        ctx.beginPath();
        ctx.moveTo(0, contentH);
        ctx.lineTo(pageWidth, contentH);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 2. 원본 PDF 렌더링 이미지 또는 텍스트 기반 PDF 레이아웃 (원본 페이지 [0,0,contentW,contentH] 영역에 고정)
    if (isPdfMode && pdfPage) {
      if (pdfPage.renderedImageUri) {
        try {
          const img = await loadHtmlImage(pdfPage.renderedImageUri);
          const imgRatio = img.width / Math.max(1, img.height);
          const pageRatio = contentW / Math.max(1, contentH);
          let drawW = contentW;
          let drawH = contentH;
          let drawX = 0;
          let drawY = 0;
          if (imgRatio > pageRatio) {
            drawH = contentW / imgRatio;
            drawY = (contentH - drawH) / 2;
          } else {
            drawW = contentH * imgRatio;
            drawX = (contentW - drawW) / 2;
          }
          ctx.drawImage(img, drawX, drawY, drawW, drawH);
        } catch {
          // fall through
        }
      } else {
        const padX = 40;
        const contentMaxW = Math.max(200, contentW - padX * 2);
        let cy = 54;

        ctx.font = '700 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        ctx.fillStyle = isNightMode ? '#60A5FA' : '#2563EB';
        ctx.fillText('STICKYCRAFT DOCUMENT', padX, cy);

        ctx.fillStyle = isNightMode ? '#94A3B8' : '#64748B';
        const pTag = `PAGE ${pageNumber} OF ${totalPages}`;
        ctx.fillText(pTag, contentW - padX - ctx.measureText(pTag).width, cy);
        cy += 32;

        ctx.font = '800 22px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        ctx.fillStyle = isNightMode ? '#F8FAFC' : '#0F172A';
        for (const line of wrapCanvasLines(ctx, pdfPage.title || '', contentMaxW)) {
          ctx.fillText(line, padX, cy);
          cy += 30;
        }

        if (pdfPage.subtitle) {
          cy += 2;
          ctx.font = '600 14px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
          ctx.fillStyle = isNightMode ? '#94A3B8' : '#475569';
          for (const line of wrapCanvasLines(ctx, pdfPage.subtitle, contentMaxW)) {
            ctx.fillText(line, padX, cy);
            cy += 22;
          }
        }

        cy += 8;
        ctx.strokeStyle = isNightMode ? '#334155' : '#E2E8F0';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padX, cy);
        ctx.lineTo(pageWidth - padX, cy);
        ctx.stroke();

        cy += 28;
        ctx.font = '400 14px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        ctx.fillStyle = isNightMode ? '#E2E8F0' : '#334155';
        for (const line of wrapCanvasLines(ctx, pdfPage.content || '', contentMaxW)) {
          if (!line) {
            cy += 16;
            continue;
          }
          ctx.fillText(line, padX, cy);
          cy += 24;
        }
      }
    }

    // 2.5 본문 텍스트 스냅 형광펜 (126) — PNG 및 래스터 PDF 내보내기 반영
    for (const hl of pageHighlights) {
      ctx.save();
      ctx.fillStyle = hl.color || '#FACC15';
      ctx.globalAlpha = hl.opacity ?? 0.34;
      ctx.fillRect(
        hl.nx * contentW,
        hl.ny * contentH,
        Math.max(4, hl.nw * contentW),
        Math.max(8, hl.nh * contentH)
      );
      ctx.restore();
    }
  }

  // 2.8 수정 테이프(Whiteout) 오버레이 (원본 위·필기/텍스트 아래)
  for (const ov of pageOverlays) {
    if (ov.type !== 'whiteout') continue;
    ctx.save();
    ctx.fillStyle = ov.whiteoutColor || '#FFFFFF';
    ctx.fillRect(ov.x, ov.y, Math.max(8, ov.width), Math.max(8, ov.height));
    if (ov.replacementText && ov.replacementText.trim()) {
      ctx.fillStyle = ov.replacementTextColor || '#0F172A';
      const fs = Math.max(10, ov.replacementFontSize || 13);
      ctx.font = `600 ${fs}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        ov.replacementText.trim(),
        ov.x + Math.max(8, ov.width) / 2,
        ov.y + Math.max(8, ov.height) / 2,
        Math.max(8, ov.width - 8)
      );
    }
    ctx.restore();
  }

  // 2.9 자유 첨부 사진(pageImages) 및 서명·이미지 오버레이(pageOverlays.type === 'image')
  for (const imgItem of pageImages) {
    if (!imgItem?.uri) continue;
    try {
      const loadedImg = await loadHtmlImage(imgItem.uri);
      const drawW = Math.max(12, imgItem.customWidth || imgItem.width || 220);
      const drawH = Math.max(
        12,
        imgItem.customHeight ||
          imgItem.height ||
          Math.round((drawW * (loadedImg.height || 150)) / Math.max(1, loadedImg.width || 220))
      );
      const drawX = imgItem.x ?? 48;
      const drawY = imgItem.y ?? 96;
      ctx.save();
      ctx.globalAlpha = Math.max(0.1, Math.min(1, imgItem.opacity ?? 1));
      ctx.drawImage(loadedImg, drawX, drawY, drawW, drawH);
      ctx.restore();
    } catch {
      // skip broken image
    }
  }
  for (const ov of pageOverlays) {
    if (ov.type !== 'image' || !ov.uri) continue;
    try {
      const loadedImg = await loadHtmlImage(ov.uri);
      const drawW = Math.max(16, ov.width || 160);
      const drawH = Math.max(16, ov.height || 70);
      ctx.save();
      ctx.translate(ov.x + drawW / 2, ov.y + drawH / 2);
      if (ov.rotation) {
        ctx.rotate((ov.rotation * Math.PI) / 180);
      }
      ctx.drawImage(loadedImg, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();
    } catch {
      // skip broken overlay image
    }
  }

  // 3. 머리글 / 바닥글 / 페이지 번호 (Header & Footer)
  if (headerFooter?.enabled) {
    ctx.save();
    ctx.font = '600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillStyle = isNightMode ? '#94A3B8' : '#64748B';
    if (headerFooter.headerText.trim()) {
      ctx.fillText(headerFooter.headerText.trim(), 28, 24);
    }
    if (headerFooter.footerText.trim()) {
      ctx.fillText(headerFooter.footerText.trim(), 28, pageHeight - 16);
    }
    if (headerFooter.showPageNumbers) {
      const numStr = `${pageNumber} / ${totalPages}`;
      ctx.fillText(numStr, pageWidth - 28 - ctx.measureText(numStr).width, pageHeight - 16);
    }
    ctx.restore();
  }

  // 4. 대각선 워터마크 (Watermark)
  if (watermark?.enabled && watermark.text.trim()) {
    ctx.save();
    ctx.translate(pageWidth / 2, pageHeight / 2);
    ctx.rotate(-Math.PI / 5);
    ctx.globalAlpha = Math.max(0.05, Math.min(0.45, watermark.opacity || 0.14));
    ctx.font = '900 58px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillStyle = watermark.color || '#DC2626';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(watermark.text.trim(), 0, 0);
    ctx.restore();
  }

  // 5. 형광펜 & 필기/도형 스트로크
  const drawStrokes = (list: FreeHandStroke[], alpha: number) => {
    for (const s of list) {
      if (s.tool === 'eraser') continue;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = s.color || '#1E293B';
      ctx.lineWidth = s.width || 3;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (s.tool === 'shape' && s.shapeStart && s.shapeEnd) {
        const st = s.shapeStart;
        const en = s.shapeEnd;
        if (s.shapeType === 'rect') {
          ctx.strokeRect(
            Math.min(st.x, en.x),
            Math.min(st.y, en.y),
            Math.abs(en.x - st.x),
            Math.abs(en.y - st.y)
          );
        } else if (s.shapeType === 'circle') {
          ctx.beginPath();
          ctx.arc(
            (st.x + en.x) / 2,
            (st.y + en.y) / 2,
            Math.hypot(en.x - st.x, en.y - st.y) / 2,
            0,
            Math.PI * 2
          );
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.moveTo(st.x, st.y);
          ctx.lineTo(en.x, en.y);
          ctx.stroke();
          if (s.shapeType === 'arrow') {
            const angle = Math.atan2(en.y - st.y, en.x - st.x);
            const hl = Math.max(12, (s.width || 3) * 3);
            ctx.beginPath();
            ctx.moveTo(en.x - hl * Math.cos(angle - Math.PI / 6), en.y - hl * Math.sin(angle - Math.PI / 6));
            ctx.lineTo(en.x, en.y);
            ctx.lineTo(en.x - hl * Math.cos(angle + Math.PI / 6), en.y - hl * Math.sin(angle + Math.PI / 6));
            ctx.stroke();
          }
        }
      } else if (s.points && s.points.length > 0) {
        ctx.beginPath();
        ctx.moveTo(s.points[0].x, s.points[0].y);
        if (s.points.length === 1) {
          ctx.lineTo(s.points[0].x + 0.5, s.points[0].y + 0.5);
        } else if (s.isPolygon || s.shapeType === 'rect' || s.shapeType === 'triangle') {
          for (let i = 1; i < s.points.length; i++) ctx.lineTo(s.points[i].x, s.points[i].y);
          ctx.closePath();
        } else {
          for (let i = 1; i < s.points.length - 1; i++) {
            const xc = (s.points[i].x + s.points[i + 1].x) / 2;
            const yc = (s.points[i].y + s.points[i + 1].y) / 2;
            ctx.quadraticCurveTo(s.points[i].x, s.points[i].y, xc, yc);
          }
          const last = s.points[s.points.length - 1];
          ctx.lineTo(last.x, last.y);
        }
        ctx.stroke();
      }
      ctx.restore();
    }
  };

  drawStrokes(strokes.filter((s) => s.tool === 'highlighter'), 0.38);
  drawStrokes(strokes.filter((s) => s.tool !== 'highlighter'), 1.0);

  // 6. 자유 텍스트 상자 (다중 줄 · 문단 간격 · 줄 간격 · 자간 · 글꼴 · 선택 범위 굵게/색상/밑줄 지원)
  for (const tb of textBoxes) {
    if (!tb.text || !tb.text.trim()) continue;
    drawRichTextBoxOnCanvas2D(ctx, {
      text: tb.text,
      spans: tb.spans,
      x: tb.x,
      y: tb.y,
      maxWidth: tb.width || Math.max(160, Math.min(440, pageWidth - tb.x - 16)),
      fontSize: tb.fontSize || 16,
      fontFamily: tb.fontFamily,
      color: tb.color || '#1E293B',
      backgroundColor: tb.backgroundColor,
      letterSpacing: tb.letterSpacing,
      lineHeightMultiplier: tb.lineHeightMultiplier ?? 1.4,
      paragraphSpacing: tb.paragraphSpacing ?? 6,
      textAlign: tb.textAlign,
      indentLevel: tb.indentLevel,
      defaultFontWeight: '500',
    });
  }

  // 7. 스탬프 (승인 / 초안 / 기밀 / 검토 완료 / 오버레이 스탬프 등)
  for (const st of stamps) {
    ctx.save();
    ctx.translate(st.x + 68, st.y + 22);
    ctx.rotate(((st.rotation ?? -8) * Math.PI) / 180);
    ctx.strokeStyle = st.color || '#DC2626';
    ctx.lineWidth = 3;
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    ctx.fillRect(-68, -22, 136, 44);
    ctx.strokeRect(-68, -22, 136, 44);
    ctx.lineWidth = 1;
    ctx.strokeRect(-64, -18, 128, 36);
    ctx.fillStyle = st.color || '#DC2626';
    ctx.font = '900 15px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(st.label, 0, st.sublabel ? -5 : 0);
    if (st.sublabel) {
      ctx.font = '700 9px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillText(st.sublabel, 0, 10);
    }
    ctx.restore();
  }
  for (const ov of pageOverlays) {
    if (ov.type !== 'stamp') continue;
    const w = Math.max(64, ov.width || 120);
    const h = Math.max(32, ov.height || 44);
    const stampColor = ov.stampColor || '#DC2626';
    ctx.save();
    ctx.translate(ov.x + w / 2, ov.y + h / 2);
    ctx.rotate(((ov.rotation ?? -6) * Math.PI) / 180);
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.strokeStyle = stampColor;
    ctx.lineWidth = 2.5;
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.strokeRect(-w / 2, -h / 2, w, h);
    ctx.fillStyle = stampColor;
    ctx.font = '800 13px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${ov.stampEmoji ? ov.stampEmoji + ' ' : ''}${ov.stampLabel || 'STAMP'}`, 0, 0);
    ctx.restore();
  }

  // 8. 민감정보 먹칠/가림 (Redaction — 최상위 영구 검정 마스킹)
  const combinedRedactions: Array<{ x: number; y: number; width: number; height: number; reason?: string; fill?: string }> = [
    ...redactions.map((rd) => ({
      x: rd.x,
      y: rd.y,
      width: rd.width,
      height: rd.height,
      reason: rd.reason,
      fill: '#09090B',
    })),
    ...pageOverlays
      .filter((ov) => ov.type === 'redaction')
      .map((ov) => ({
        x: ov.x,
        y: ov.y,
        width: ov.width,
        height: ov.height,
        reason: ov.redactionLabel || 'REDACTED',
        fill: ov.redactionFillColor || '#09090B',
      })),
  ];
  for (const rd of combinedRedactions) {
    ctx.save();
    ctx.fillStyle = rd.fill || '#09090B';
    ctx.fillRect(rd.x, rd.y, rd.width, rd.height);
    if (rd.reason) {
      ctx.fillStyle = '#94A3B8';
      ctx.font = '700 10px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(rd.reason, rd.x + rd.width / 2, rd.y + rd.height / 2);
    }
    ctx.restore();
  }

  return canvas;
}

function parseHexRgb(hex?: string): { r: number; g: number; b: number } {
  const clean = (hex || '#1E293B').replace('#', '').trim();
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    if (!isNaN(r) && !isNaN(g) && !isNaN(b)) return { r, g, b };
  }
  return { r: 0.12, g: 0.16, b: 0.23 };
}

function buildScaledVectorSvgPath(
  points: Array<{ x: number; y: number }>,
  sx: number,
  sy: number,
  closePolygon: boolean
): string {
  if (!points || points.length === 0) return '';
  const fmt = (n: number) => Number(n.toFixed(2));
  const p0x = fmt(points[0].x * sx);
  const p0y = fmt(points[0].y * sy);
  if (points.length === 1) {
    return `M ${p0x} ${p0y} L ${fmt(p0x + 0.5)} ${fmt(p0y + 0.5)}`;
  }
  if (closePolygon || points.length === 2) {
    const segs = [`M ${p0x} ${p0y}`];
    for (let i = 1; i < points.length; i++) {
      segs.push(`L ${fmt(points[i].x * sx)} ${fmt(points[i].y * sy)}`);
    }
    if (closePolygon) segs.push('Z');
    return segs.join(' ');
  }
  const segs = [`M ${p0x} ${p0y}`];
  for (let i = 1; i < points.length - 1; i++) {
    const p1x = points[i].x * sx;
    const p1y = points[i].y * sy;
    const xc = fmt((p1x + points[i + 1].x * sx) / 2);
    const yc = fmt((p1y + points[i + 1].y * sy) / 2);
    segs.push(`Q ${fmt(p1x)} ${fmt(p1y)} ${xc} ${yc}`);
  }
  const last = points[points.length - 1];
  segs.push(`L ${fmt(last.x * sx)} ${fmt(last.y * sy)}`);
  return segs.join(' ');
}

/**
 * pdf-lib 페이지 위에 벡터 필기 스트로크(도형·자유곡선·형광펜)를 직접 그려 넣습니다.
 */
function drawVectorStrokesOnPdfPage(
  pdfPage: any,
  strokes: FreeHandStroke[],
  uiWidth: number,
  uiHeight: number
) {
  const { width: pdfW, height: pdfH } = pdfPage.getSize();
  const sx = pdfW / Math.max(1, uiWidth);
  const sy = pdfH / Math.max(1, uiHeight);

  for (const s of strokes) {
    if (s.tool === 'eraser') continue;
    const c = parseHexRgb(s.color);
    const colorObj = rgb(c.r, c.g, c.b);
    const opacity = s.tool === 'highlighter' ? 0.38 : 1.0;
    const thickness = Math.max(1, (s.width || 3) * sx);

    if (s.tool === 'shape' && s.shapeStart && s.shapeEnd) {
      const x1 = s.shapeStart.x * sx;
      const y1 = pdfH - s.shapeStart.y * sy;
      const x2 = s.shapeEnd.x * sx;
      const y2 = pdfH - s.shapeEnd.y * sy;

      if (s.shapeType === 'rect') {
        pdfPage.drawRectangle({
          x: Math.min(x1, x2),
          y: Math.min(y1, y2),
          width: Math.max(1, Math.abs(x2 - x1)),
          height: Math.max(1, Math.abs(y2 - y1)),
          borderColor: colorObj,
          borderWidth: thickness,
          borderOpacity: opacity,
        });
      } else if (s.shapeType === 'circle') {
        const radius = Math.max(1, Math.hypot(x2 - x1, y2 - y1) / 2);
        pdfPage.drawCircle({
          x: (x1 + x2) / 2,
          y: (y1 + y2) / 2,
          size: radius,
          borderColor: colorObj,
          borderWidth: thickness,
          borderOpacity: opacity,
        });
      } else {
        pdfPage.drawLine({
          start: { x: x1, y: y1 },
          end: { x: x2, y: y2 },
          thickness,
          color: colorObj,
          opacity,
        });
        if (s.shapeType === 'arrow') {
          const angle = Math.atan2(y2 - y1, x2 - x1);
          const headLen = Math.max(8, thickness * 3);
          pdfPage.drawLine({
            start: {
              x: x2 - headLen * Math.cos(angle - Math.PI / 6),
              y: y2 - headLen * Math.sin(angle - Math.PI / 6),
            },
            end: { x: x2, y: y2 },
            thickness,
            color: colorObj,
            opacity,
          });
          pdfPage.drawLine({
            start: {
              x: x2 - headLen * Math.cos(angle + Math.PI / 6),
              y: y2 - headLen * Math.sin(angle + Math.PI / 6),
            },
            end: { x: x2, y: y2 },
            thickness,
            color: colorObj,
            opacity,
          });
        }
      }
    } else if (s.points && s.points.length > 0) {
      if (s.points.length === 1) {
        const px = s.points[0].x * sx;
        const py = pdfH - s.points[0].y * sy;
        pdfPage.drawCircle({
          x: px,
          y: py,
          size: Math.max(0.6, thickness / 2),
          color: colorObj,
          opacity,
        });
      } else {
        const isClosed = Boolean(
          s.isPolygon || s.shapeType === 'rect' || s.shapeType === 'triangle'
        );
        const svgPath = buildScaledVectorSvgPath(s.points, sx, sy, isClosed);
        if (svgPath && typeof pdfPage.drawSvgPath === 'function') {
          try {
            pdfPage.drawSvgPath(svgPath, {
              x: 0,
              y: pdfH,
              borderColor: colorObj,
              borderWidth: thickness,
              borderOpacity: opacity,
              borderLineCap: LineCapStyle.Round,
            });
            continue;
          } catch {
            // fallback to segment lines below
          }
        }
        for (let i = 0; i < s.points.length - 1; i++) {
          const p1 = s.points[i];
          const p2 = s.points[i + 1];
          pdfPage.drawLine({
            start: { x: p1.x * sx, y: pdfH - p1.y * sy },
            end: { x: p2.x * sx, y: pdfH - p2.y * sy },
            thickness,
            color: colorObj,
            opacity,
          });
        }
      }
    }
  }
}

export interface ExportRealPdfParams {
  title: string;
  totalPages: number;
  pageWidth: number;
  pageHeight: number;
  isPdfMode: boolean;
  isNightMode: boolean;
  defaultTemplate: PaperTemplate;
  pageTemplates: Record<number, PaperTemplate>;
  pageRotations: Record<number, number>;
  pdfPages: PdfPageData[];
  strokes: Array<FreeHandStroke & { pageIndex?: number }>;
  textBoxes: FreeTextBox[];
  stamps: PdfStampItem[];
  redactions: PdfRedactionRect[];
  pageImages?: NoteImage[];
  pageOverlays?: PageOverlayItem[];
  watermark?: PdfWatermarkConfig;
  headerFooter?: PdfHeaderFooterConfig;
  meta?: PdfDocumentMeta;
  pdfOutline?: PdfOutlineItem[];
  pageMargins?: Record<number, PdfPageMarginConfig>;
  pageHighlights?: PdfTextHighlightRect[];
  onOcrFontStatus?: (status: PdfOcrFontExportStatus) => void;
}

/**
 * 계층형 목차(PdfOutlineItem[])를 PDF 1.7 표준 /Outlines 사전 트리로 직렬화하여 카탈로그에 기록합니다.
 * - PDFHexString.fromText를 사용하여 한국어·영어·특수문자 북마크를 깨짐 없이 보존합니다.
 */
export function writePdfOutlinesToDoc(pdfDoc: any, outlines?: PdfOutlineItem[]): void {
  if (!pdfDoc || !pdfDoc.catalog || !pdfDoc.context) return;
  if (!Array.isArray(outlines) || outlines.length === 0) return;
  const pages = typeof pdfDoc.getPages === 'function' ? pdfDoc.getPages() : [];
  if (pages.length === 0) return;

  interface OutlineTreeNode {
    title: string;
    pageIndex: number;
    children: OutlineTreeNode[];
  }

  const root: OutlineTreeNode = { title: 'root', pageIndex: 0, children: [] };
  const stack: Array<{ node: OutlineTreeNode; level: number }> = [{ node: root, level: -1 }];

  for (const raw of outlines) {
    if (!raw) continue;
    const title = String(raw.title || '').trim();
    if (!title) continue;
    const level = Math.max(0, Math.round(raw.level ?? 0));
    const pageIndex = Math.max(0, Math.min(pages.length - 1, Math.round(raw.pageNumber || 1) - 1));
    const node: OutlineTreeNode = { title, pageIndex, children: [] };
    while (stack.length > 1 && stack[stack.length - 1].level >= level) {
      stack.pop();
    }
    stack[stack.length - 1].node.children.push(node);
    stack.push({ node, level });
  }

  if (root.children.length === 0) return;

  const outlinesDict = pdfDoc.context.obj({
    Type: PDFName.of('Outlines'),
  });
  const outlinesRef = pdfDoc.context.register(outlinesDict);

  const attachSiblings = (
    nodes: OutlineTreeNode[],
    parentRef: any
  ): { firstRef: any; lastRef: any; openCount: number } => {
    const entries = nodes.map((node) => {
      const dict = pdfDoc.context.obj({
        Title: PDFHexString.fromText(node.title),
        Parent: parentRef,
        Dest: pdfDoc.context.obj([pages[node.pageIndex].ref, PDFName.of('Fit')]),
      });
      const ref = pdfDoc.context.register(dict);
      return { node, dict, ref };
    });

    let openCount = 0;
    for (let i = 0; i < entries.length; i++) {
      const { node, dict, ref } = entries[i];
      if (i > 0) dict.set(PDFName.of('Prev'), entries[i - 1].ref);
      if (i < entries.length - 1) dict.set(PDFName.of('Next'), entries[i + 1].ref);
      openCount += 1;
      if (node.children.length > 0) {
        const sub = attachSiblings(node.children, ref);
        dict.set(PDFName.of('First'), sub.firstRef);
        dict.set(PDFName.of('Last'), sub.lastRef);
        dict.set(PDFName.of('Count'), PDFNumber.of(sub.openCount));
        openCount += sub.openCount;
      }
    }

    return {
      firstRef: entries[0].ref,
      lastRef: entries[entries.length - 1].ref,
      openCount,
    };
  };

  const top = attachSiblings(root.children, outlinesRef);
  outlinesDict.set(PDFName.of('First'), top.firstRef);
  outlinesDict.set(PDFName.of('Last'), top.lastRef);
  outlinesDict.set(PDFName.of('Count'), PDFNumber.of(top.openCount));
  pdfDoc.catalog.set(PDFName.of('Outlines'), outlinesRef);
}

/**
 * 스캔 PDF OCR로 인식된 검색 토큰(한글/CJK 포함)을 투명(opacity: 0) 텍스트 레이어로 기록합니다.
 * - 가림 영역(redactions)과 겹치는 단어는 제외합니다.
 * - 한글 등 비-WinAnsi 글자는 NanumGothic 서브셋 폰트로 기록하며, 폰트 로드 실패 시 WinAnsi 토큰만 안전 기록합니다.
 */
function drawInvisibleOcrTextOnPdfPage(
  pdfPage: any,
  pageData: PdfPageData | null,
  pageRedactions: PdfRedactionRect[],
  helveticaFont: any,
  koreanFontBundle: { font: any; charSet: Set<number> | null } | null,
  workspaceW: number,
  workspaceH: number,
  stats: PdfOcrFontExportStatus,
  targetRect?: {
    contentPdfW: number;
    contentPdfH: number;
    offsetYPt: number;
    includeNonOcrText?: boolean;
  }
): void {
  const allowText = Boolean(pageData?.ocrApplied || targetRect?.includeNonOcrText);
  if (!allowText || !Array.isArray(pageData?.textItems) || pageData.textItems.length === 0) {
    return;
  }
  const pageSize = pdfPage.getSize();
  const pdfW = targetRect ? targetRect.contentPdfW : pageSize.width;
  const pdfH = targetRect ? targetRect.contentPdfH : pageSize.height;
  const baseY = targetRect ? targetRect.offsetYPt : 0;
  const safeW = Math.max(1, workspaceW);
  const safeH = Math.max(1, workspaceH);

  for (const span of pageData.textItems) {
    if (!span || !span.text) continue;
    const sx = (span.nx || 0) * safeW;
    const sy = (span.ny || 0) * safeH;
    const sw = Math.max(2, (span.nw || 0) * safeW);
    const sh = Math.max(2, (span.nh || 0) * safeH);
    const isRedacted = pageRedactions.some(
      (r) => sx < r.x + r.width && sx + sw > r.x && sy < r.y + r.height && sy + sh > r.y
    );
    if (isRedacted) continue;

    const rawText = String(span.text);
    const containsNonWinAnsi = hasNonWinAnsiText(rawText);
    let drawTextStr = '';
    let fontToUse = helveticaFont;

    if (containsNonWinAnsi && koreanFontBundle?.font) {
      const filtered = filterTextForFontCharSet(rawText, koreanFontBundle.charSet);
      drawTextStr = filtered.text;
      fontToUse = koreanFontBundle.font;
      stats.droppedUnsupportedGlyphs += filtered.droppedChars;
      if (!drawTextStr) {
        stats.skippedNonAsciiSpans += 1;
        continue;
      }
    } else {
      if (containsNonWinAnsi) {
        stats.skippedNonAsciiSpans += 1;
      }
      // StandardFonts.Helvetica WinAnsi 인코딩 가능 문자열만 안전 추출
      drawTextStr = rawText
        .replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (!drawTextStr) continue;
    }

    const xPt = Math.max(0, Math.min(pdfW - 4, (span.nx || 0) * pdfW));
    const nh = Math.max(0.01, span.nh || 0.015);
    const hPt = nh * pdfH;
    const yPt = baseY + Math.max(2, Math.min(pdfH - 4, pdfH - ((span.ny || 0) + nh * 0.85) * pdfH));
    const fontSize = Math.max(4, Math.min(48, hPt * 0.85));

    try {
      pdfPage.drawText(drawTextStr, {
        x: xPt,
        y: yPt,
        size: fontSize,
        font: fontToUse,
        color: rgb(0, 0, 0),
        opacity: 0,
      });
      if (containsNonWinAnsi && koreanFontBundle?.font) {
        stats.embeddedNonAsciiSpans += 1;
      }
    } catch {
      if (containsNonWinAnsi && koreanFontBundle?.font) {
        stats.skippedNonAsciiSpans += 1;
      }
      // 인코딩 불가능한 예외 문자는 내보내기 전체를 중단시키지 않고 건너뜀
    }
  }
}

function drawVectorWhiteoutsOnPdfPage(
  pdfPage: any,
  pageOverlays: PageOverlayItem[],
  uiWidth: number,
  uiHeight: number
): void {
  const whiteouts = pageOverlays.filter((o) => o.type === 'whiteout');
  if (whiteouts.length === 0) return;
  const { width: pdfW, height: pdfH } = pdfPage.getSize();
  const sx = pdfW / Math.max(1, uiWidth);
  const sy = pdfH / Math.max(1, uiHeight);
  for (const ov of whiteouts) {
    const c = parseHexRgb(ov.whiteoutColor || '#FFFFFF');
    const w = Math.max(4, ov.width) * sx;
    const h = Math.max(4, ov.height) * sy;
    pdfPage.drawRectangle({
      x: ov.x * sx,
      y: pdfH - ov.y * sy - h,
      width: w,
      height: h,
      color: rgb(c.r, c.g, c.b),
    });
  }
}

function drawVectorRedactionsOnPdfPage(
  pdfPage: any,
  redactions: PdfRedactionRect[],
  uiWidth: number,
  uiHeight: number,
  targetRect?: { contentPdfW: number; contentPdfH: number; offsetYPt: number }
): void {
  if (!redactions || redactions.length === 0) return;
  const pageSize = pdfPage.getSize();
  const pdfW = targetRect ? targetRect.contentPdfW : pageSize.width;
  const pdfH = targetRect ? targetRect.contentPdfH : pageSize.height;
  const baseY = targetRect ? targetRect.offsetYPt : 0;
  const sx = pdfW / Math.max(1, uiWidth);
  const sy = pdfH / Math.max(1, uiHeight);
  for (const rd of redactions) {
    const w = Math.max(4, rd.width) * sx;
    const h = Math.max(4, rd.height) * sy;
    pdfPage.drawRectangle({
      x: rd.x * sx,
      y: baseY + Math.max(0, pdfH - rd.y * sy - h),
      width: w,
      height: h,
      color: rgb(0.06, 0.09, 0.16),
    });
  }
}

/**
 * 원본 PDF의 벡터 텍스트·폰트·도형을 그대로 보존(copyPages / CropBox·Rotation 정규화 embedPage)하면서
 * 그 위에 필기·형광펜·도형·사진·서명·수정테이프·텍스트 상자·스탬프·워터마크를 합성한 실제 .pdf 바이너리를 생성합니다.
 */
export async function buildExportedPdfBytes(params: ExportRealPdfParams): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(params.title || 'StickyCraft Document');
  if (params.meta?.author) pdfDoc.setAuthor(params.meta.author);
  if (params.meta?.subject) pdfDoc.setSubject(params.meta.subject);
  if (params.meta?.keywords) {
    pdfDoc.setKeywords(
      params.meta.keywords
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean)
    );
  }
  pdfDoc.setProducer('StickyCraft Pro PDF Engine');
  pdfDoc.setCreator('StickyCraft Pro');

  // 원본 PDF 문서 캐시 로드 (동일 sourceDocId는 1회만 파싱, 새로고침 후에는 영속 저장소에서 복원)
  const loadedSourceDocs = new Map<string, any>();
  let cachedHelveticaFont: any = null;
  const getHelveticaFont = async () => {
    if (!cachedHelveticaFont) {
      cachedHelveticaFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
    }
    return cachedHelveticaFont;
  };
  let koreanFontAttempted = false;
  let cachedKoreanFontBundle: { font: any; charSet: Set<number> | null } | null = null;
  const ocrFontStatus: PdfOcrFontExportStatus = {
    embeddedNonAsciiSpans: 0,
    skippedNonAsciiSpans: 0,
    droppedUnsupportedGlyphs: 0,
    usedKoreanFont: false,
  };
  const getKoreanFontBundleForPage = async (pageData: PdfPageData | null) => {
    const needsKorean = Boolean(
      pageData?.textItems?.some((sp) => sp?.text && hasNonWinAnsiText(sp.text))
    );
    if (!needsKorean) return null;
    if (!koreanFontAttempted) {
      koreanFontAttempted = true;
      const [fontkit, fontBytes] = await Promise.all([
        loadPdfFontkit(),
        loadKoreanPdfFontBytes(),
      ]);
      if (fontkit && fontBytes) {
        try {
          pdfDoc.registerFontkit(fontkit);
          const font = await pdfDoc.embedFont(fontBytes, { subset: true });
          const rawCharSet =
            typeof font.getCharacterSet === 'function' ? font.getCharacterSet() : null;
          cachedKoreanFontBundle = {
            font,
            charSet: Array.isArray(rawCharSet) ? new Set<number>(rawCharSet) : null,
          };
          ocrFontStatus.usedKoreanFont = true;
        } catch (err) {
          console.warn('Korean PDF font embed failed, falling back to WinAnsi:', err);
          cachedKoreanFontBundle = null;
        }
      }
    }
    return cachedKoreanFontBundle;
  };
  const getLoadedSourceDoc = async (sourceDocId?: string) => {
    if (!sourceDocId) return null;
    if (loadedSourceDocs.has(sourceDocId)) return loadedSourceDocs.get(sourceDocId);
    const bytes = await loadPdfBinary(sourceDocId);
    if (!bytes) return null;
    try {
      const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
      loadedSourceDocs.set(sourceDocId, doc);
      return doc;
    } catch {
      return null;
    }
  };

  const count = Math.max(1, params.totalPages);
  for (let pNum = 1; pNum <= count; pNum++) {
    const pageData = params.pdfPages[pNum - 1] || null;
    const pageStrokes = params.strokes.filter((s) => (s.pageIndex || 1) === pNum);
    const pageTextBoxes = params.textBoxes.filter((t) => (t.pageIndex || 1) === pNum);
    const pageStamps = params.stamps.filter((s) => s.pageIndex === pNum);
    const pageRedactions = params.redactions.filter((r) => r.pageIndex === pNum);
    const pagePageImages = (params.pageImages || []).filter((img) => (img.pageIndex || 1) === pNum);
    const pagePageOverlays = (params.pageOverlays || []).filter(
      (ov) => (ov.pageIndex || 1) === pNum
    );
    const pageHighlights = (params.pageHighlights || []).filter((h) => h.pageIndex === pNum);
    const effectiveRedactions: PdfRedactionRect[] = [
      ...pageRedactions,
      ...pagePageOverlays
        .filter((o) => o.type === 'redaction')
        .map((o) => ({
          id: o.id,
          pageIndex: pNum,
          x: o.x,
          y: o.y,
          width: o.width,
          height: o.height,
          reason: o.redactionLabel,
        })),
    ];

    const marginCfg = resolvePageMarginConfig(pNum, params.pageMargins, pageData);
    const pageGeo = computeEffectivePageGeometry(
      params.pageWidth,
      params.pageHeight,
      pNum,
      params.pageMargins,
      pageData
    );
    const baseUiW = pageGeo.baseWidth;
    const baseUiH = pageGeo.baseHeight;
    const totalUiW = pageGeo.totalWidth;
    const totalUiH = pageGeo.totalHeight;

    const srcDoc =
      effectiveRedactions.length === 0 ? await getLoadedSourceDoc(pageData?.sourceDocId) : null;
    const canCopyVectorSource = Boolean(
      srcDoc && !(srcDoc as any).isEncrypted && pageData?.sourcePageNumber
    );

    if (canCopyVectorSource && srcDoc && pageData?.sourcePageNumber) {
      // 원본 벡터 PDF 페이지를 복사(또는 /Rotate·CropBox 정규화 embedPage)하여 원문 텍스트 선택·검색 100% 유지
      const srcIdx = Math.max(0, Math.min(srcDoc.getPageCount() - 1, pageData.sourcePageNumber - 1));
      const rawSrcPage = srcDoc.getPage(srcIdx);
      const rawRot = (((rawSrcPage.getRotation?.().angle || 0) % 360) + 360) % 360;
      const cropBox =
        typeof rawSrcPage.getCropBox === 'function'
          ? rawSrcPage.getCropBox()
          : { x: 0, y: 0, ...rawSrcPage.getSize() };
      const mediaBox =
        typeof rawSrcPage.getMediaBox === 'function'
          ? rawSrcPage.getMediaBox()
          : { x: 0, y: 0, ...rawSrcPage.getSize() };
      const hasNonZeroOriginOrCrop =
        Math.abs(cropBox.x) > 0.5 ||
        Math.abs(cropBox.y) > 0.5 ||
        Math.abs(cropBox.width - mediaBox.width) > 0.5 ||
        Math.abs(cropBox.height - mediaBox.height) > 0.5;
      const hasContents = Boolean(
        typeof rawSrcPage.node?.Contents === 'function' && rawSrcPage.node.Contents()
      );

      let pdfPage: any = null;
      let pdfW = Math.max(1, cropBox.width);
      let pdfH = Math.max(1, cropBox.height);
      let extraRightPt = 0;
      let extraBottomPt = 0;
      let expandedPdfW = pdfW;
      let expandedPdfH = pdfH;

      if ((rawRot !== 0 || hasNonZeroOriginOrCrop) && hasContents) {
        try {
          const embeddedSrc = await pdfDoc.embedPage(rawSrcPage, {
            left: cropBox.x,
            bottom: cropBox.y,
            right: cropBox.x + cropBox.width,
            top: cropBox.y + cropBox.height,
          });
          pdfW = rawRot === 90 || rawRot === 270 ? cropBox.height : cropBox.width;
          pdfH = rawRot === 90 || rawRot === 270 ? cropBox.width : cropBox.height;
          extraRightPt =
            marginCfg.rightExtraPx > 0 ? pdfW * (marginCfg.rightExtraPx / baseUiW) : 0;
          extraBottomPt =
            marginCfg.bottomExtraPx > 0 ? pdfH * (marginCfg.bottomExtraPx / baseUiH) : 0;
          expandedPdfW = pdfW + extraRightPt;
          expandedPdfH = pdfH + extraBottomPt;
          pdfPage = pdfDoc.addPage([expandedPdfW, expandedPdfH]);
          let drawX = 0;
          let drawY = 0;
          let drawRotDeg = 0;
          if (rawRot === 90) {
            drawX = 0;
            drawY = pdfH;
            drawRotDeg = -90;
          } else if (rawRot === 180) {
            drawX = pdfW;
            drawY = pdfH;
            drawRotDeg = 180;
          } else if (rawRot === 270) {
            drawX = pdfW;
            drawY = 0;
            drawRotDeg = 90;
          }
          pdfPage.drawPage(embeddedSrc, {
            x: drawX,
            y: drawY + extraBottomPt,
            width: cropBox.width,
            height: cropBox.height,
            rotate: degrees(drawRotDeg),
          });
        } catch {
          pdfPage = null;
        }
      }

      if (!pdfPage) {
        const [copiedPage] = await pdfDoc.copyPages(srcDoc, [srcIdx]);
        pdfPage = pdfDoc.addPage(copiedPage);
        const copiedSz = pdfPage.getSize();
        pdfW = copiedSz.width;
        pdfH = copiedSz.height;
        extraRightPt =
          marginCfg.rightExtraPx > 0 ? pdfW * (marginCfg.rightExtraPx / baseUiW) : 0;
        extraBottomPt =
          marginCfg.bottomExtraPx > 0 ? pdfH * (marginCfg.bottomExtraPx / baseUiH) : 0;
        expandedPdfW = pdfW + extraRightPt;
        expandedPdfH = pdfH + extraBottomPt;
        if (extraRightPt > 0 || extraBottomPt > 0) {
          if (extraBottomPt > 0 && typeof pdfPage.translateContent === 'function') {
            pdfPage.translateContent(0, extraBottomPt);
          }
          pdfPage.setMediaBox(0, 0, expandedPdfW, expandedPdfH);
          if (typeof pdfPage.setCropBox === 'function') {
            pdfPage.setCropBox(0, 0, expandedPdfW, expandedPdfH);
          }
        }
      }

      if (extraRightPt > 0 || extraBottomPt > 0) {
        if (extraRightPt > 0) {
          pdfPage.drawRectangle({
            x: pdfW,
            y: 0,
            width: extraRightPt,
            height: expandedPdfH,
            color: rgb(0.985, 0.988, 0.996),
          });
          pdfPage.drawLine({
            start: { x: pdfW, y: 0 },
            end: { x: pdfW, y: expandedPdfH },
            thickness: 0.75,
            color: rgb(0.78, 0.82, 0.89),
          });
        }
        if (extraBottomPt > 0) {
          pdfPage.drawRectangle({
            x: 0,
            y: 0,
            width: expandedPdfW,
            height: extraBottomPt,
            color: rgb(0.985, 0.988, 0.996),
          });
          pdfPage.drawLine({
            start: { x: 0, y: extraBottomPt },
            end: { x: expandedPdfW, y: extraBottomPt },
            thickness: 0.75,
            color: rgb(0.78, 0.82, 0.89),
          });
        }
      }

      if (pageData?.ocrApplied && Array.isArray(pageData.textItems) && pageData.textItems.length > 0) {
        const hFont = await getHelveticaFont();
        const kFontBundle = await getKoreanFontBundleForPage(pageData);
        drawInvisibleOcrTextOnPdfPage(
          pdfPage,
          pageData,
          effectiveRedactions,
          hFont,
          kFontBundle,
          baseUiW,
          baseUiH,
          ocrFontStatus,
          { contentPdfW: pdfW, contentPdfH: pdfH, offsetYPt: extraBottomPt }
        );
      }

      for (const hl of pageHighlights) {
        const c = parseHexRgb(hl.color || '#FACC15');
        pdfPage.drawRectangle({
          x: hl.nx * pdfW,
          y: extraBottomPt + pdfH - (hl.ny + hl.nh) * pdfH,
          width: Math.max(2, hl.nw * pdfW),
          height: Math.max(2, hl.nh * pdfH),
          color: rgb(c.r, c.g, c.b),
          opacity: hl.opacity ?? 0.32,
        });
      }

      const hasAnnotations =
        pageStrokes.length > 0 ||
        pageTextBoxes.length > 0 ||
        pageStamps.length > 0 ||
        pagePageImages.length > 0 ||
        pagePageOverlays.length > 0 ||
        Boolean(params.watermark?.enabled && params.watermark.text.trim()) ||
        Boolean(params.headerFooter?.enabled);

      if (hasAnnotations) {
        // 0. 수정 테이프(Whiteout) 벡터 사각형 먼저 적용
        drawVectorWhiteoutsOnPdfPage(pdfPage, pagePageOverlays, totalUiW, totalUiH);

        // 1. 벡터 스트로크(도형·자유필기·형광펜)를 PDF 페이지 컨텐츠 스트림에 직접 기록
        if (pageStrokes.length > 0) {
          drawVectorStrokesOnPdfPage(pdfPage, pageStrokes, totalUiW, totalUiH);
        }
        // 2. 사진·서명·텍스트 상자·스탬프·워터마크·머리글이 있는 경우 투명 PNG 오버레이도 함께 합성
        const hasRichOverlay =
          pageTextBoxes.length > 0 ||
          pageStamps.length > 0 ||
          pagePageImages.length > 0 ||
          pagePageOverlays.length > 0 ||
          Boolean(params.watermark?.enabled && params.watermark.text.trim()) ||
          Boolean(params.headerFooter?.enabled);

        if (hasRichOverlay && Platform.OS === 'web' && typeof document !== 'undefined') {
          const overlayCanvas = await renderCompositePageToCanvas({
            pageNumber: pNum,
            totalPages: count,
            pageWidth: totalUiW,
            pageHeight: totalUiH,
            basePageWidth: baseUiW,
            basePageHeight: baseUiH,
            marginConfig: marginCfg,
            isPdfMode: params.isPdfMode,
            isNightMode: params.isNightMode,
            paperTemplate: params.pageTemplates[pNum] || params.defaultTemplate,
            pdfPage: pageData,
            strokes: [], // 벡터로 이미 기록됨
            textBoxes: pageTextBoxes,
            stamps: pageStamps,
            redactions: [],
            pageImages: pagePageImages,
            pageOverlays: pagePageOverlays,
            watermark: params.watermark,
            headerFooter: params.headerFooter,
            scale: 1.8,
            annotationOnlyTransparent: true,
          });
          if (overlayCanvas) {
            const pngDataUrl = overlayCanvas.toDataURL('image/png');
            const pngBytes = base64ToUint8Array(pngDataUrl);
            const embeddedPng = await pdfDoc.embedPng(pngBytes);
            pdfPage.drawImage(embeddedPng, {
              x: 0,
              y: 0,
              width: expandedPdfW,
              height: expandedPdfH,
            });
          }
        }
      }

      const rot = params.pageRotations[pNum] || 0;
      if (rot % 360 !== 0) {
        const curRot = pdfPage.getRotation().angle || 0;
        pdfPage.setRotation(degrees((curRot + rot) % 360));
      }
      continue;
    }

    // 원본 바이너리가 없거나 암호화/민감정보 먹칠(Redaction) 영구 마스킹 페이지 (페이지별 비율·여백 보존)
    const contentPdfW = 595.28;
    const contentPdfH = (baseUiH / baseUiW) * 595.28;
    const a4W = contentPdfW * (totalUiW / baseUiW);
    const a4H = (totalUiH / baseUiW) * 595.28;
    const offsetYPt = Math.max(0, a4H - contentPdfH);
    const pdfPage = pdfDoc.addPage([a4W, a4H]);

    const canvas = await renderCompositePageToCanvas({
      pageNumber: pNum,
      totalPages: count,
      pageWidth: totalUiW,
      pageHeight: totalUiH,
      basePageWidth: baseUiW,
      basePageHeight: baseUiH,
      marginConfig: marginCfg,
      isPdfMode: params.isPdfMode,
      isNightMode: params.isNightMode,
      paperTemplate: params.pageTemplates[pNum] || params.defaultTemplate,
      pdfPage: pageData,
      strokes: pageStrokes,
      textBoxes: pageTextBoxes,
      stamps: pageStamps,
      redactions: pageRedactions,
      pageImages: pagePageImages,
      pageOverlays: pagePageOverlays,
      pageHighlights,
      watermark: params.watermark,
      headerFooter: params.headerFooter,
      scale: 1.8,
    });

    if (canvas) {
      const jpgDataUrl = canvas.toDataURL('image/jpeg', 0.92);
      const bytes = base64ToUint8Array(jpgDataUrl);
      const embeddedImg = await pdfDoc.embedJpg(bytes);
      pdfPage.drawImage(embeddedImg, { x: 0, y: 0, width: a4W, height: a4H });
    } else {
      drawVectorWhiteoutsOnPdfPage(pdfPage, pagePageOverlays, totalUiW, totalUiH);
      drawVectorRedactionsOnPdfPage(pdfPage, effectiveRedactions, baseUiW, baseUiH, {
        contentPdfW,
        contentPdfH,
        offsetYPt,
      });
      if (pageStrokes.length > 0) {
        drawVectorStrokesOnPdfPage(pdfPage, pageStrokes, totalUiW, totalUiH);
      }
    }

    if (
      (pageData?.ocrApplied || effectiveRedactions.length > 0) &&
      Array.isArray(pageData?.textItems) &&
      pageData.textItems.length > 0
    ) {
      const hFont = await getHelveticaFont();
      const kFontBundle = await getKoreanFontBundleForPage(pageData);
      drawInvisibleOcrTextOnPdfPage(
        pdfPage,
        pageData,
        effectiveRedactions,
        hFont,
        kFontBundle,
        baseUiW,
        baseUiH,
        ocrFontStatus,
        {
          contentPdfW,
          contentPdfH,
          offsetYPt,
          includeNonOcrText: effectiveRedactions.length > 0,
        }
      );
    }

    const rot = params.pageRotations[pNum] || 0;
    if (rot % 360 !== 0) {
      pdfPage.setRotation(degrees(rot % 360));
    }
  }

  writePdfOutlinesToDoc(pdfDoc, params.pdfOutline);
  params.onOcrFontStatus?.(ocrFontStatus);
  return await pdfDoc.save();
}

export function countNonWinAnsiOcrSpans(pages?: PdfPageData[]): number {
  if (!Array.isArray(pages)) return 0;
  let count = 0;
  for (const p of pages) {
    for (const sp of p?.textItems || []) {
      const txt = String(sp?.text || '');
      if (/[^\x00-\x7E\xA0-\xFF]/.test(txt)) {
        count += 1;
      }
    }
  }
  return count;
}

export function sanitizeExportFileName(rawTitle?: string): string {
  const cleaned = String(rawTitle || 'document')
    .replace(/\.pdf$/i, '')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 80);
  return `${cleaned || 'document'}.pdf`;
}

/**
 * pdf-lib를 사용하여 원문 텍스트와 필기·주석이 모두 반영된 실제 .pdf 파일을 다운로드(웹)하거나 시스템 공유 시트(모바일)로 공유합니다.
 */
export async function exportDocumentToRealPdf(params: ExportRealPdfParams): Promise<boolean> {
  const pdfBytes = await buildExportedPdfBytes(params);
  const safeName = sanitizeExportFileName(params.title);

  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const blob = new Blob([pdfBytes as any], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = safeName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  }

  try {
    const uniquePrefix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}_`;
    const fileUri = `${FileSystem.documentDirectory || ''}${uniquePrefix}${safeName}`;
    const base64Data = uint8ArrayToBase64(pdfBytes);
    await FileSystem.writeAsStringAsync(fileUri, base64Data, {
      encoding: FileSystem.EncodingType.Base64,
    });
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(fileUri, {
        mimeType: 'application/pdf',
        dialogTitle: `${safeName} 공유`,
        UTI: 'com.adobe.pdf',
      });
    }
    return true;
  } catch (err) {
    console.warn('Mobile PDF share failed:', err);
    return false;
  }
}

function rotateCanvasByDeg(srcCanvas: HTMLCanvasElement, rotationDeg: number): HTMLCanvasElement {
  const rot = (((Math.round(rotationDeg) % 360) + 360) % 360);
  if (rot === 0) return srcCanvas;
  const swap = rot === 90 || rot === 270;
  const out = document.createElement('canvas');
  out.width = swap ? srcCanvas.height : srcCanvas.width;
  out.height = swap ? srcCanvas.width : srcCanvas.height;
  const ctx = out.getContext('2d');
  if (!ctx) return srcCanvas;
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate((rot * Math.PI) / 180);
  ctx.drawImage(srcCanvas, -srcCanvas.width / 2, -srcCanvas.height / 2);
  return out;
}

/**
 * 현재 페이지를 2x HiDPI PNG 이미지 파일로 즉시 다운로드 (Export to Image)
 */
export async function exportPageToPngFile(
  params: CompositePageRenderParams & { fileNameBase: string; rotationDeg?: number }
): Promise<boolean> {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return false;
  const rawCanvas = await renderCompositePageToCanvas({ ...params, scale: 2 });
  if (!rawCanvas) return false;
  const canvas = params.rotationDeg ? rotateCanvasByDeg(rawCanvas, params.rotationDeg) : rawCanvas;
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return false;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${params.fileNameBase.replace(/\.pdf$/i, '')}_P${params.pageNumber}.png`;
  document.body.appendChild(a);
  try {
    a.click();
  } finally {
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return true;
}

/**
 * 웹 브라우저에서 사이드바·도구모음을 제외한 순수 문서·주석 시트만 인쇄 대화상자로 출력합니다.
 */
export async function printPdfDocumentPages(params: ExportRealPdfParams): Promise<boolean> {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || typeof document === 'undefined') {
    return false;
  }
  const count = Math.max(1, params.totalPages);
  const dataUrls: string[] = [];

  for (let pNum = 1; pNum <= count; pNum++) {
    const pageData = params.pdfPages[pNum - 1] || null;
    const pageGeo = computeEffectivePageGeometry(
      params.pageWidth,
      params.pageHeight,
      pNum,
      params.pageMargins,
      pageData
    );
    const rawCanvas = await renderCompositePageToCanvas({
      pageNumber: pNum,
      totalPages: count,
      pageWidth: pageGeo.totalWidth,
      pageHeight: pageGeo.totalHeight,
      basePageWidth: pageGeo.baseWidth,
      basePageHeight: pageGeo.baseHeight,
      marginConfig: resolvePageMarginConfig(pNum, params.pageMargins, pageData),
      isPdfMode: params.isPdfMode,
      isNightMode: params.isNightMode,
      paperTemplate: params.pageTemplates[pNum] || params.defaultTemplate,
      pdfPage: pageData,
      strokes: params.strokes.filter((s) => (s.pageIndex || 1) === pNum),
      textBoxes: params.textBoxes.filter((t) => (t.pageIndex || 1) === pNum),
      stamps: params.stamps.filter((s) => s.pageIndex === pNum),
      redactions: params.redactions.filter((r) => r.pageIndex === pNum),
      pageImages: (params.pageImages || []).filter((img) => (img.pageIndex || 1) === pNum),
      pageOverlays: (params.pageOverlays || []).filter((ov) => (ov.pageIndex || 1) === pNum),
      pageHighlights: (params.pageHighlights || []).filter((hl) => hl.pageIndex === pNum),
      watermark: params.watermark,
      headerFooter: params.headerFooter,
      scale: 1.8,
    });
    if (!rawCanvas) continue;
    const rot = params.pageRotations[pNum] || 0;
    const finalCanvas = rot ? rotateCanvasByDeg(rawCanvas, rot) : rawCanvas;
    dataUrls.push(finalCanvas.toDataURL('image/png'));
  }

  if (dataUrls.length === 0) {
    window.print();
    return true;
  }

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '1px';
  iframe.style.height = '1px';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const cleanup = () => {
    try {
      iframe.remove();
    } catch {
      // ignore
    }
  };

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) {
    cleanup();
    window.print();
    return true;
  }

  const escapedTitle = (params.title || 'StickyCraft Document')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const imgsHtml = dataUrls
    .map(
      (src, idx) =>
        `<div class="print-page"><img src="${src}" alt="Page ${idx + 1}" /></div>`
    )
    .join('');

  doc.open();
  doc.write(
    `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapedTitle}</title><style>@page{margin:8mm;}*{box-sizing:border-box;}body{margin:0;padding:0;background:#fff;}.print-page{width:100%;display:flex;align-items:center;justify-content:center;page-break-after:always;}.print-page:last-child{page-break-after:auto;}.print-page img{max-width:100%;max-height:96vh;height:auto;display:block;object-fit:contain;}</style></head><body>${imgsHtml}</body></html>`
  );
  doc.close();

  const imgs = Array.from(doc.querySelectorAll('img'));
  await Promise.all(
    imgs.map(
      (img) =>
        img.complete
          ? Promise.resolve()
          : new Promise<void>((res) => {
              img.onload = () => res();
              img.onerror = () => res();
            })
    )
  );

  try {
    iframe.contentWindow?.addEventListener('afterprint', cleanup, { once: true });
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
  } catch {
    window.print();
  }
  setTimeout(cleanup, 60000);
  return true;
}

/**
 * 문서 단어/글자 수 및 주석 통계 집계 (pdfcraft-main/crates/engine/src/word_count.rs 스타일)
 * - 먹칠(Redaction) 영역과 겹치는 문장 및 텍스트 상자는 통계에서 제외합니다.
 * - 공백 제외 글자 수(totalChars), 공백 포함 글자 수(totalCharsWithSpaces), 텍스트 없는 쪽 수(pagesWithoutText)를 함께 제공합니다.
 */
export interface DocumentWordStats {
  totalPages: number;
  totalChars: number;
  totalCharsWithSpaces: number;
  totalWords: number;
  currentPageChars: number;
  currentPageCharsWithSpaces: number;
  currentPageWords: number;
  pagesWithoutText: number;
  strokeCount: number;
  textBoxCount: number;
  stampCount: number;
  redactionCount: number;
  commentCount: number;
  openCommentCount: number;
}

export function computeDocumentWordStats(params: {
  pdfPages: PdfPageData[];
  currentPage: number;
  totalPages: number;
  strokes: FreeHandStroke[];
  textBoxes: FreeTextBox[];
  stamps: PdfStampItem[];
  redactions: PdfRedactionRect[];
  comments: PdfCommentThread[];
}): DocumentWordStats {
  const countText = (str: string) => {
    const clean = (str || '').trim();
    const charsWithSpaces = clean.length;
    const chars = clean.replace(/\s/g, '').length;
    const words = clean ? clean.split(/\s+/).filter(Boolean).length : 0;
    return { chars, charsWithSpaces, words };
  };

  let totalChars = 0;
  let totalCharsWithSpaces = 0;
  let totalWords = 0;
  let currentPageChars = 0;
  let currentPageCharsWithSpaces = 0;
  let currentPageWords = 0;
  let pagesWithoutText = 0;

  const unredactedBoxes = getUnredactedTextBoxes(params.textBoxes, params.redactions);

  params.pdfPages.forEach((p, idx) => {
    const pageNum = idx + 1;
    const safePage = getUnredactedPdfPageText(p, pageNum, params.redactions);
    const text = [safePage.title, safePage.subtitle || '', safePage.content || '']
      .filter(Boolean)
      .join('\n');
    const c = countText(text);
    const hasBoxTextOnPage = unredactedBoxes.some(
      (tb) => (tb.pageIndex || 1) === pageNum && Boolean(tb.text?.trim())
    );
    if (c.chars === 0 && !hasBoxTextOnPage) {
      pagesWithoutText++;
    }
    totalChars += c.chars;
    totalCharsWithSpaces += c.charsWithSpaces;
    totalWords += c.words;
    if (pageNum === params.currentPage) {
      currentPageChars += c.chars;
      currentPageCharsWithSpaces += c.charsWithSpaces;
      currentPageWords += c.words;
    }
  });

  for (const tb of unredactedBoxes) {
    const c = countText(tb.text);
    totalChars += c.chars;
    totalCharsWithSpaces += c.charsWithSpaces;
    totalWords += c.words;
    if ((tb.pageIndex || 1) === params.currentPage) {
      currentPageChars += c.chars;
      currentPageCharsWithSpaces += c.charsWithSpaces;
      currentPageWords += c.words;
    }
  }

  return {
    totalPages: params.totalPages,
    totalChars,
    totalCharsWithSpaces,
    totalWords,
    currentPageChars,
    currentPageCharsWithSpaces,
    currentPageWords,
    pagesWithoutText,
    strokeCount: params.strokes.length,
    textBoxCount: params.textBoxes.length,
    stampCount: params.stamps.length,
    redactionCount: params.redactions.length,
    commentCount: params.comments.length,
    openCommentCount: params.comments.filter((c) => !c.resolved).length,
  };
}

/**
 * pdfcraft-main/crates/compare/src/lib.rs 기반:
 * 공통 접두/접미 제거 + Patience 앵커(LIS) + Myers O((N+M)·D) 순서 보존 비교 알고리즘
 */
export interface PdfDiffChangeBlock {
  kind: 'inserted' | 'deleted' | 'replaced';
  oldText: string;
  newText: string;
}

export interface PdfPageDiffResult {
  pageNumber: number;
  status: 'same' | 'modified' | 'only-a' | 'only-b';
  titleA: string;
  titleB: string;
  imageA?: string;
  imageB?: string;
  lines: Array<{ type: 'same' | 'added' | 'removed'; text: string }>;
  changes: PdfDiffChangeBlock[];
  addedCount: number;
  removedCount: number;
  replacedCount: number;
  oldWords: number;
  newWords: number;
}

type DiffOp = 'equal' | 'delete' | 'insert';

function findPatienceAnchors(a: string[], b: string[]): Array<[number, number]> {
  const counts = new Map<string, { countA: number; countB: number; idxA: number; idxB: number }>();
  for (let i = 0; i < a.length; i++) {
    const key = a[i];
    const cur = counts.get(key) || { countA: 0, countB: 0, idxA: 0, idxB: 0 };
    cur.countA += 1;
    cur.idxA = i;
    counts.set(key, cur);
  }
  for (let j = 0; j < b.length; j++) {
    const cur = counts.get(b[j]);
    if (cur) {
      cur.countB += 1;
      cur.idxB = j;
    }
  }
  const pairs: Array<[number, number]> = [];
  for (const entry of counts.values()) {
    if (entry.countA === 1 && entry.countB === 1) {
      pairs.push([entry.idxA, entry.idxB]);
    }
  }
  pairs.sort((p1, p2) => p1[0] - p2[0]);
  if (pairs.length === 0) return [];

  // Longest Increasing Subsequence (LIS) on b indices
  const tails: number[] = [];
  const prev = new Array<number>(pairs.length).fill(-1);
  for (let k = 0; k < pairs.length; k++) {
    const y = pairs[k][1];
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (pairs[tails[mid]][1] < y) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[k] = tails[lo - 1];
    if (lo === tails.length) tails.push(k);
    else tails[lo] = k;
  }

  const out: Array<[number, number]> = [];
  let curIdx = tails.length > 0 ? tails[tails.length - 1] : -1;
  while (curIdx !== -1) {
    out.push(pairs[curIdx]);
    curIdx = prev[curIdx];
  }
  out.reverse();
  return out;
}

function runMyersDiff(a: string[], b: string[]): DiffOp[] {
  const n = a.length;
  const m = b.length;
  if (n === 0 || m === 0) {
    return [
      ...new Array<DiffOp>(n).fill('delete'),
      ...new Array<DiffOp>(m).fill('insert'),
    ];
  }
  const max = n + m;
  const off = max + 1;
  const v = new Array<number>(2 * max + 3).fill(0);
  const trace: number[][] = [];
  let found = false;

  outer: for (let d = 0; d <= max; d++) {
    const startSlice = Math.max(0, off - d - 1);
    const endSlice = Math.min(v.length, off + d + 2);
    trace.push(v.slice(startSlice, endSlice));
    for (let k = -d; k <= d; k += 2) {
      const i = k + off;
      let x =
        k === -d || (k !== d && v[i - 1] < v[i + 1]) ? v[i + 1] : v[i - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[i] = x;
      if (x >= n && y >= m) {
        found = true;
        break outer;
      }
    }
  }

  if (!found) {
    return [
      ...new Array<DiffOp>(n).fill('delete'),
      ...new Array<DiffOp>(m).fill('insert'),
    ];
  }

  const ops: DiffOp[] = [];
  let x = n;
  let y = m;
  for (let d = trace.length - 1; d >= 0; d--) {
    const vd = trace[d];
    const k = x - y;
    const base = Math.max(0, off - d - 1);
    const idxOf = (diag: number) => diag + off - base;
    const prevK =
      k === -d || (k !== d && vd[idxOf(k - 1)] < vd[idxOf(k + 1)]) ? k + 1 : k - 1;
    const prevX = vd[idxOf(prevK)];
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      ops.push('equal');
      x--;
      y--;
    }
    if (d > 0) {
      ops.push(x === prevX ? 'insert' : 'delete');
    }
    x = prevX;
    y = prevY;
  }
  ops.reverse();
  return ops;
}

function computePatienceMyersOps(a: string[], b: string[], depth = 0): DiffOp[] {
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) {
    prefix++;
  }
  let suffix = 0;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix++;
  }

  const out: DiffOp[] = new Array<DiffOp>(prefix).fill('equal');
  const ma = a.slice(prefix, a.length - suffix);
  const mb = b.slice(prefix, b.length - suffix);

  if (ma.length + mb.length <= 600) {
    out.push(...runMyersDiff(ma, mb));
  } else {
    const anchors = depth > 6 ? [] : findPatienceAnchors(ma, mb);
    if (anchors.length === 0) {
      out.push(
        ...new Array<DiffOp>(ma.length).fill('delete'),
        ...new Array<DiffOp>(mb.length).fill('insert')
      );
    } else {
      let i = 0;
      let j = 0;
      for (const [ax, by] of anchors) {
        out.push(...computePatienceMyersOps(ma.slice(i, ax), mb.slice(j, by), depth + 1));
        out.push('equal');
        i = ax + 1;
        j = by + 1;
      }
      out.push(...computePatienceMyersOps(ma.slice(i), mb.slice(j), depth + 1));
    }
  }

  for (let s = 0; s < suffix; s++) {
    out.push('equal');
  }
  return out;
}

export function diffPdfDocuments(
  pagesA: PdfPageData[],
  pagesB: PdfPageData[]
): PdfPageDiffResult[] {
  const maxLen = Math.max(pagesA.length, pagesB.length);
  const results: PdfPageDiffResult[] = [];
  const countWordsInLines = (lines: string[]) =>
    lines
      .join(' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean).length;

  for (let i = 0; i < maxLen; i++) {
    const a = pagesA[i];
    const b = pagesB[i];
    if (a && !b) {
      const aLines = [a.title, ...(a.content || '').split('\n')]
        .map((l) => (l || '').trim())
        .filter(Boolean);
      const oldWords = countWordsInLines(aLines);
      results.push({
        pageNumber: i + 1,
        status: 'only-a',
        titleA: a.title,
        titleB: '(페이지 없음)',
        imageA: a.renderedImageUri,
        lines: aLines.map((t) => ({ type: 'removed', text: t })),
        changes: aLines.length > 0 ? [{ kind: 'deleted', oldText: aLines.join('\n'), newText: '' }] : [],
        addedCount: 0,
        removedCount: aLines.length,
        replacedCount: 0,
        oldWords,
        newWords: 0,
      });
      continue;
    }
    if (!a && b) {
      const bLines = [b.title, ...(b.content || '').split('\n')]
        .map((l) => (l || '').trim())
        .filter(Boolean);
      const newWords = countWordsInLines(bLines);
      results.push({
        pageNumber: i + 1,
        status: 'only-b',
        titleA: '(페이지 없음)',
        titleB: b.title,
        imageB: b.renderedImageUri,
        lines: bLines.map((t) => ({ type: 'added', text: t })),
        changes: bLines.length > 0 ? [{ kind: 'inserted', oldText: '', newText: bLines.join('\n') }] : [],
        addedCount: bLines.length,
        removedCount: 0,
        replacedCount: 0,
        oldWords: 0,
        newWords,
      });
      continue;
    }

    const linesA = [a.title, a.subtitle || '', ...(a.content || '').split('\n')]
      .map((l) => l.trim())
      .filter(Boolean);
    const linesB = [b.title, b.subtitle || '', ...(b.content || '').split('\n')]
      .map((l) => l.trim())
      .filter(Boolean);

    const ops = computePatienceMyersOps(linesA, linesB);
    const diffLines: Array<{ type: 'same' | 'added' | 'removed'; text: string }> = [];
    const changes: PdfDiffChangeBlock[] = [];
    let addedCount = 0;
    let removedCount = 0;
    let replacedCount = 0;

    let idxA = 0;
    let idxB = 0;
    let pendingDeleted: string[] = [];
    let pendingInserted: string[] = [];

    const flushChangeRun = () => {
      if (pendingDeleted.length === 0 && pendingInserted.length === 0) return;
      if (pendingDeleted.length > 0 && pendingInserted.length > 0) {
        changes.push({
          kind: 'replaced',
          oldText: pendingDeleted.join('\n'),
          newText: pendingInserted.join('\n'),
        });
        replacedCount++;
      } else if (pendingDeleted.length > 0) {
        changes.push({
          kind: 'deleted',
          oldText: pendingDeleted.join('\n'),
          newText: '',
        });
      } else if (pendingInserted.length > 0) {
        changes.push({
          kind: 'inserted',
          oldText: '',
          newText: pendingInserted.join('\n'),
        });
      }
      pendingDeleted = [];
      pendingInserted = [];
    };

    for (const op of ops) {
      if (op === 'equal') {
        flushChangeRun();
        diffLines.push({ type: 'same', text: linesA[idxA] });
        idxA++;
        idxB++;
      } else if (op === 'delete') {
        const txt = linesA[idxA++];
        diffLines.push({ type: 'removed', text: txt });
        pendingDeleted.push(txt);
        removedCount++;
      } else if (op === 'insert') {
        const txt = linesB[idxB++];
        diffLines.push({ type: 'added', text: txt });
        pendingInserted.push(txt);
        addedCount++;
      }
    }
    flushChangeRun();

    results.push({
      pageNumber: i + 1,
      status: addedCount === 0 && removedCount === 0 ? 'same' : 'modified',
      titleA: a.title,
      titleB: b.title,
      imageA: a.renderedImageUri,
      imageB: b.renderedImageUri,
      lines: diffLines,
      changes,
      addedCount,
      removedCount,
      replacedCount,
      oldWords: countWordsInLines(linesA),
      newWords: countWordsInLines(linesB),
    });
  }

  return results;
}

// ============================================================================
// pdfcraft-main/crates/render/src/reading.rs 기반:
// 읽기 전용 고대비 색상 치환 설정 (Replace Document Colors: black-on-white, white-on-black, yellow-on-black, green-on-black, custom)
// ============================================================================

export type PdfReadingColorMode =
  | 'off'
  | 'black-on-white'
  | 'white-on-black'
  | 'yellow-on-black'
  | 'green-on-black'
  | 'custom';

export interface PdfReadingColorsConfig {
  mode: PdfReadingColorMode;
  textHex: string | null;
  backgroundHex: string | null;
  onlyBlack: boolean;
  lineArt: boolean;
}

const READING_COLOR_PRESETS: Record<
  Exclude<PdfReadingColorMode, 'off' | 'custom'>,
  { textHex: string; backgroundHex: string }
> = {
  'black-on-white': { textHex: '#000000', backgroundHex: '#ffffff' },
  'white-on-black': { textHex: '#ffffff', backgroundHex: '#000000' },
  'yellow-on-black': { textHex: '#ffff00', backgroundHex: '#000000' },
  'green-on-black': { textHex: '#00ff00', backgroundHex: '#000000' },
};

function normalizeHex6(name: string, val?: string): string {
  const raw = (val || '').trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(raw)) {
    throw new Error(
      `invalid ${name} colour ${JSON.stringify(val)}; expected #rrggbb (six hex digits, e.g. #00ff00)`
    );
  }
  return raw.toLowerCase();
}

export function parsePdfReadingColors(params: {
  mode: string;
  textHex?: string;
  backgroundHex?: string;
  onlyBlack?: boolean;
  lineArt?: boolean;
}): PdfReadingColorsConfig {
  const mode = params.mode as PdfReadingColorMode;
  if (mode === 'off') {
    return {
      mode: 'off',
      textHex: null,
      backgroundHex: null,
      onlyBlack: false,
      lineArt: true,
    };
  }
  const onlyBlack = params.onlyBlack ?? false;
  const lineArt = params.lineArt ?? true;
  const hasFlagOverride = onlyBlack !== false || lineArt !== true;

  if (mode in READING_COLOR_PRESETS) {
    const preset = READING_COLOR_PRESETS[mode as Exclude<PdfReadingColorMode, 'off' | 'custom'>];
    return {
      mode: hasFlagOverride ? 'custom' : mode,
      textHex: preset.textHex,
      backgroundHex: preset.backgroundHex,
      onlyBlack,
      lineArt,
    };
  }

  if (mode === 'custom') {
    if (!params.textHex && !params.backgroundHex) {
      throw new Error('custom needs text and background as #rrggbb');
    }
    if (!params.textHex) {
      throw new Error('custom needs text as #rrggbb');
    }
    if (!params.backgroundHex) {
      throw new Error('custom needs background as #rrggbb');
    }
    return {
      mode: 'custom',
      textHex: normalizeHex6('text', params.textHex),
      backgroundHex: normalizeHex6('background', params.backgroundHex),
      onlyBlack,
      lineArt,
    };
  }

  throw new Error(
    `unknown mode ${JSON.stringify(params.mode)}; expected one of: off, black-on-white, white-on-black, yellow-on-black, green-on-black, custom`
  );
}
