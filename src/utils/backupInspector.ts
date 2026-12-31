import {
  Board,
  CanvasNoteLink,
  FreeHandStroke,
  LunarDisplayMode,
  Note,
  ReviewFlashcard,
  SmartBoardDefinition,
  WidgetConfig,
  WorkspaceSessionState,
} from '../types/note';
import { formatLocalDateTime } from './localDate';
import {
  base64ToUint8Array,
  computePdfBytesChecksum,
  getPdfBinary,
  PortablePdfBinaryEntry,
} from './pdfEngine';
import { getNormalizedExcerptBlocks, resolvePdfSourceLink } from './pdfSourceLink';

export type LinkHealthIssueCategory =
  | 'missing_source_pdf'
  | 'deleted_source_page'
  | 'missing_backup_attachment';

export type LinkHealthActionType =
  | 'relink_pdf'
  | 'view_stored_excerpt'
  | 'remove_link';

export interface LinkHealthIssue {
  id: string;
  category: LinkHealthIssueCategory;
  boardId: string;
  boardName: string;
  noteId: string;
  noteTitle: string;
  excerptBlockId?: string;
  storedExcerptText?: string;
  sourceDocName?: string;
  targetPageNumber?: number;
  expectedFileName?: string;
  expectedPageCount?: number;
  affectedExcerpts?: Array<{
    noteId: string;
    noteTitle: string;
    excerptBlockId: string;
    pageNumber: number;
    excerptText: string;
  }>;
  storedFallbackText?: string;
  detail: string;
  availableActions: LinkHealthActionType[];
}

export interface BoardLinkHealthGroup {
  boardId: string;
  boardName: string;
  issues: LinkHealthIssue[];
}

export interface WorkspaceLinkHealthReport {
  issues: LinkHealthIssue[];
  byBoard: Record<string, BoardLinkHealthGroup>;
  counts: {
    total: number;
    missingSourcePdfCount: number;
    deletedSourcePageCount: number;
    missingBackupAttachmentCount: number;
  };
}

export interface MissingAttachmentReport {
  noteId: string;
  noteTitle: string;
  kind: 'pdf_binary' | 'image' | 'audio';
  detail: string;
}

export interface BackupAssetSummary {
  noteCount: number;
  pdfCount: number;
  pdfBinaryCount: number;
  regenerablePreviewCount: number;
  imageCount: number;
  audioCount: number;
  excerptBlockCount: number;
  flashcardCount: number;
  estimatedBytes: number;
  estimatedSizeLabel: string;
  summaryLine: string;
  missingAttachments: MissingAttachmentReport[];
}

export interface ValidatedBackupData {
  version: string;
  notes: Note[];
  boards?: Board[];
  widgets?: WidgetConfig[];
  canvasBoardStrokes: FreeHandStroke[];
  calendarStickers?: Record<string, { emoji: string; label?: string }>;
  lunarDisplayMode?: LunarDisplayMode;
  pdfBinaries?: Record<string, PortablePdfBinaryEntry>;
  smartBoards?: SmartBoardDefinition[];
  flashcards?: ReviewFlashcard[];
  canvasNoteLinks?: CanvasNoteLink[];
  workspaceSession?: WorkspaceSessionState;
  schemaVersion?: number;
  studyPacks?: import('../types/note').StudyPack[];
  ocrGlossary?: import('../types/note').OcrGlossaryEntry[];
  canvasZones?: import('../types/note').CanvasZone[];
  exportedAt?: number;
}

export interface BackupValidationResult {
  valid: boolean;
  data?: ValidatedBackupData;
  error?: string;
}

export interface BackupImpactPreview {
  sourceLabel: string;
  rawJson: string;
  savedAtLabel: string;
  savedAtTimestamp: number | null;
  totalNotes: number;
  activeNotes: number;
  trashedNotes: number;
  archivedNotes: number;
  boardCount: number;
  widgetCount: number;
  canvasStrokeCount: number;
  currentNoteCount: number;
  addedCount: number;
  /** 같은 ID 중 실제 내용이나 상태가 달라 덮어써지는 메모 수 */
  overwrittenCount: number;
  /** 같은 ID이면서 현재 상태와 내용이 완전히 동일한 메모 수 */
  unchangedCount: number;
  /** 복원 후 그대로 유지되는 메모 수 (동일 메모 + 선택 복원 시 선택하지 않은 보드의 기존 메모) */
  retainedCount: number;
  /** 선택 복원 시 선택하지 않은 보드에서 보존되는 기존 메모 수 */
  retainedUnselectedCount: number;
  /** 복원 결과에서 원문 PDF·원문 쪽·백업 첨부 연결이 누락된 항목 수 */
  brokenLinkCount: number;
  /** 같은 ID 전체 메모 수 (overwrittenCount + unchangedCount) */
  sameIdCount: number;
  removedCount: number;
  /** 첨부파일(PDF 원본·사진·녹음·발췌) 요약 및 누락 진단 */
  assetSummary: BackupAssetSummary;
  /** 보드별 자료 연결 상태 진단 리포트 */
  linkHealthReport: WorkspaceLinkHealthReport;
  /** 선택 복원 가능한 보드 목록 */
  availableBoardIds: string[];
  /** 백업 파일에 포함된 달력 스티커 날짜 수 */
  calendarStickerCount: number;
  /** 현재 로컬 달력 스티커와 날짜가 겹치는 항목 수 */
  calendarStickerConflictCount: number;
  /** 선택 보드 밖으로 걸쳐 있는 캔버스 연결 수 */
  crossBoardLinkCount: number;
}

export function formatByteSize(bytes: number): string {
  const safe = Math.max(0, Math.round(bytes));
  if (safe < 1024) return `${safe} B`;
  if (safe < 1024 * 1024) return `${(safe / 1024).toFixed(1)} KB`;
  if (safe < 1024 * 1024 * 1024) return `${(safe / (1024 * 1024)).toFixed(1)} MB`;
  return `${(safe / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/**
 * 메모 목록과 PDF 원본 바이너리 패키지를 분석해
 * "메모 N개 · PDF M개 · 사진 K장 · 녹음 L개", 예상 용량, 원본 vs 재생성 가능 미리보기, 누락 첨부파일을 집계합니다.
 */
export function computeBackupAssetSummary(
  notes: Note[],
  pdfBinaries?: Record<string, PortablePdfBinaryEntry>,
  flashcards?: ReviewFlashcard[],
  rawJsonLength?: number
): BackupAssetSummary {
  const safeNotes = Array.isArray(notes) ? notes.filter((n) => n && !n.isDeleted) : [];
  let pdfCount = 0;
  let imageCount = 0;
  let audioCount = 0;
  let excerptBlockCount = 0;
  let regenerablePreviewCount = 0;
  const missingAttachments: MissingAttachmentReport[] = [];
  const binaryMap = pdfBinaries && typeof pdfBinaries === 'object' ? pdfBinaries : {};
  const referencedDocIds = new Set<string>();

  for (const note of safeNotes) {
    const noteTitle = (note.title || note.pdfName || '제목 없음').trim();
    const isPdf =
      note.noteType === 'pdf' ||
      Boolean(Array.isArray(note.pdfPages) && note.pdfPages.length > 0) ||
      Boolean(note.pdfName);
    if (isPdf) {
      pdfCount++;
    }

    if (Array.isArray(note.images)) {
      for (const img of note.images) {
        imageCount++;
        if (!img?.uri || typeof img.uri !== 'string' || !img.uri.trim()) {
          missingAttachments.push({
            noteId: note.id,
            noteTitle,
            kind: 'image',
            detail: '사진 데이터(URI)가 비어 있습니다.',
          });
        }
      }
    }

    if (Array.isArray(note.audioNotes)) {
      for (const aud of note.audioNotes) {
        audioCount++;
        if (!aud?.uri || typeof aud.uri !== 'string' || !aud.uri.trim()) {
          missingAttachments.push({
            noteId: note.id,
            noteTitle,
            kind: 'audio',
            detail: `음성 녹음(${aud?.title || aud?.id || '녹음'}) 파일 경로가 누락되었습니다.`,
          });
        }
      }
    }

    if (Array.isArray(note.excerptBlocks)) {
      excerptBlockCount += note.excerptBlocks.length;
    }

    if (Array.isArray(note.pdfPages)) {
      const noteMissingDocIds = new Set<string>();
      for (const p of note.pdfPages) {
        if (p?.renderedImageUri) {
          regenerablePreviewCount++;
        }
        if (p?.sourceDocId) {
          referencedDocIds.add(p.sourceDocId);
          const hasBin = Boolean(binaryMap[p.sourceDocId]?.base64);
          if (!hasBin && !p.renderedImageUri) {
            noteMissingDocIds.add(p.sourceDocId);
          }
        }
      }
      if (noteMissingDocIds.size > 0) {
        missingAttachments.push({
          noteId: note.id,
          noteTitle,
          kind: 'pdf_binary',
          detail: `원본 PDF 바이너리(${Array.from(noteMissingDocIds).join(', ')})가 백업 패키지에 포함되지 않았습니다.`,
        });
      }
    }
  }

  const pdfBinaryCount = Object.keys(binaryMap).filter((k) => referencedDocIds.has(k) || Boolean(binaryMap[k]?.base64)).length;
  const estimatedBytes =
    typeof rawJsonLength === 'number' && rawJsonLength > 0
      ? rawJsonLength
      : JSON.stringify({ notes: safeNotes, pdfBinaries: binaryMap, flashcards: flashcards || [] }).length;

  return {
    noteCount: safeNotes.length,
    pdfCount,
    pdfBinaryCount,
    regenerablePreviewCount,
    imageCount,
    audioCount,
    excerptBlockCount,
    flashcardCount: Array.isArray(flashcards) ? flashcards.length : 0,
    estimatedBytes,
    estimatedSizeLabel: formatByteSize(estimatedBytes),
    summaryLine: `메모 ${safeNotes.length}개 · PDF ${pdfCount}개 · 사진 ${imageCount}장 · 녹음 ${audioCount}개`,
    missingAttachments,
  };
}

const VALID_LUNAR_MODES = new Set<LunarDisplayMode>(['none', 'all', 'key_days']);

function isPlainObject(val: unknown): val is Record<string, any> {
  return Boolean(val && typeof val === 'object' && !Array.isArray(val));
}

function isNonEmptyString(val: unknown): val is string {
  return typeof val === 'string' && val.trim().length > 0;
}

function isValidStrokeObject(s: unknown): boolean {
  if (!isPlainObject(s)) return false;
  if (!isNonEmptyString(s.id)) return false;
  if (!Array.isArray(s.points)) return false;
  for (const pt of s.points) {
    if (
      !isPlainObject(pt) ||
      typeof pt.x !== 'number' ||
      !Number.isFinite(pt.x) ||
      typeof pt.y !== 'number' ||
      !Number.isFinite(pt.y)
    ) {
      return false;
    }
  }
  return true;
}

function canonicalizeValue(val: unknown): unknown {
  if (val === undefined) return undefined;
  if (val === null || typeof val !== 'object') return val;
  if (Array.isArray(val)) {
    return val.map((item) => canonicalizeValue(item));
  }
  const obj = val as Record<string, unknown>;
  const sortedKeys = Object.keys(obj)
    .filter((k) => k !== 'lockPin' && k !== 'schemaVersion' && obj[k] !== undefined)
    .sort();
  const out: Record<string, unknown> = {};
  for (const k of sortedKeys) {
    out[k] = canonicalizeValue(obj[k]);
  }
  return out;
}

/**
 * 백업 제외 필드(lockPin)를 무시하고 두 메모의 실제 데이터·상태가 동일한지 비교합니다.
 */
export function areNotesEquivalentForBackup(a: Note, b: Note): boolean {
  return JSON.stringify(canonicalizeValue(a)) === JSON.stringify(canonicalizeValue(b));
}

/**
 * 백업 JSON 문자열의 구조 무결성을 엄격하게 검증합니다.
 * 손상된 JSON, null 항목, 중복 ID, 비어 있는 보드 항목, 잘못된 PDF 쪽/주석/체크리스트/위젯/음력 설정을 복원 전에 차단합니다.
 */
export function validateBackupPayload(rawJson: string): BackupValidationResult {
  if (typeof rawJson !== 'string' || !rawJson.trim()) {
    return { valid: false, error: '백업 데이터가 비어 있습니다.' };
  }

  let parsed: any;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { valid: false, error: '올바른 JSON 형식의 백업 파일이 아닙니다.' };
  }

  if (!isPlainObject(parsed)) {
    return { valid: false, error: '백업 최상위 구조가 올바르지 않습니다.' };
  }

  if (!Array.isArray(parsed.notes)) {
    return { valid: false, error: '백업 데이터에 메모 목록(notes)이 없습니다.' };
  }

  const seenIds = new Set<string>();
  for (let i = 0; i < parsed.notes.length; i++) {
    const n = parsed.notes[i];
    if (!isPlainObject(n)) {
      return { valid: false, error: `${i + 1}번째 메모 항목이 손상되어 있습니다.` };
    }
    if (!isNonEmptyString(n.id)) {
      return { valid: false, error: `${i + 1}번째 메모의 고유 ID가 누락되었습니다.` };
    }
    if (seenIds.has(n.id)) {
      return { valid: false, error: `중복된 메모 ID('${n.id}')가 포함되어 있습니다.` };
    }
    seenIds.add(n.id);

    const noteLabel = typeof n.title === 'string' && n.title.trim() ? n.title : n.id;

    if (n.title !== undefined && typeof n.title !== 'string') {
      return { valid: false, error: `메모('${noteLabel}')의 제목 형식이 올바르지 않습니다.` };
    }
    if (n.content !== undefined && typeof n.content !== 'string') {
      return { valid: false, error: `메모('${noteLabel}')의 본문 형식이 올바르지 않습니다.` };
    }
    if (n.pdfName !== undefined && typeof n.pdfName !== 'string') {
      return { valid: false, error: `메모('${noteLabel}')의 PDF 파일명 형식이 올바르지 않습니다.` };
    }

    if (n.tags !== undefined) {
      if (!Array.isArray(n.tags) || !n.tags.every((t: unknown) => typeof t === 'string')) {
        return { valid: false, error: `메모('${noteLabel}')의 태그 목록이 손상되어 있습니다.` };
      }
    }

    if (n.checklist !== undefined) {
      if (!Array.isArray(n.checklist)) {
        return { valid: false, error: `메모('${noteLabel}')의 체크리스트 형식이 올바르지 않습니다.` };
      }
      for (const item of n.checklist) {
        if (
          !isPlainObject(item) ||
          !isNonEmptyString(item.id) ||
          typeof item.text !== 'string' ||
          (item.completed !== undefined && typeof item.completed !== 'boolean')
        ) {
          return { valid: false, error: `메모('${noteLabel}')에 손상된 체크리스트 항목이 있습니다.` };
        }
      }
    }

    if (n.images !== undefined) {
      if (!Array.isArray(n.images)) {
        return { valid: false, error: `메모('${noteLabel}')의 첨부 사진 목록 형식이 올바르지 않습니다.` };
      }
      for (const img of n.images) {
        if (!isPlainObject(img) || !isNonEmptyString(img.id) || !isNonEmptyString(img.uri)) {
          return { valid: false, error: `메모('${noteLabel}')에 손상된 사진 항목이 있습니다.` };
        }
      }
    }

    if (n.pdfPages !== undefined) {
      if (!Array.isArray(n.pdfPages)) {
        return { valid: false, error: `메모('${noteLabel}')의 PDF 페이지 목록 형식이 올바르지 않습니다.` };
      }
      for (let pIdx = 0; pIdx < n.pdfPages.length; pIdx++) {
        const p = n.pdfPages[pIdx];
        if (!isPlainObject(p) || !isNonEmptyString(p.id)) {
          return {
            valid: false,
            error: `메모('${noteLabel}')의 ${pIdx + 1}번째 PDF 쪽 데이터가 손상되어 있습니다.`,
          };
        }
        if (
          p.pageNumber !== undefined &&
          (typeof p.pageNumber !== 'number' || !Number.isFinite(p.pageNumber) || p.pageNumber < 1)
        ) {
          return {
            valid: false,
            error: `메모('${noteLabel}')의 ${pIdx + 1}번째 PDF 쪽 번호가 올바르지 않습니다.`,
          };
        }
        if (typeof p.title !== 'string' || typeof p.content !== 'string') {
          return {
            valid: false,
            error: `메모('${noteLabel}')의 ${pIdx + 1}번째 PDF 쪽 제목 또는 본문이 손상되어 있습니다.`,
          };
        }
        if (p.subtitle !== undefined && typeof p.subtitle !== 'string') {
          return {
            valid: false,
            error: `메모('${noteLabel}')의 ${pIdx + 1}번째 PDF 쪽 부제목 형식이 올바르지 않습니다.`,
          };
        }
        if (p.renderedImageUri !== undefined && typeof p.renderedImageUri !== 'string') {
          return {
            valid: false,
            error: `메모('${noteLabel}')의 ${pIdx + 1}번째 PDF 쪽 이미지 데이터가 손상되어 있습니다.`,
          };
        }
        if (p.textItems !== undefined) {
          if (
            !Array.isArray(p.textItems) ||
            !p.textItems.every(
              (sp: unknown) =>
                isPlainObject(sp) &&
                typeof sp.text === 'string' &&
                typeof sp.nx === 'number' &&
                Number.isFinite(sp.nx) &&
                typeof sp.ny === 'number' &&
                Number.isFinite(sp.ny) &&
                typeof sp.nw === 'number' &&
                Number.isFinite(sp.nw) &&
                typeof sp.nh === 'number' &&
                Number.isFinite(sp.nh)
            )
          ) {
            return {
              valid: false,
              error: `메모('${noteLabel}')의 ${pIdx + 1}번째 PDF 쪽 텍스트 좌표 데이터가 손상되어 있습니다.`,
            };
          }
        }
      }
    }

    if (n.strokes !== undefined) {
      if (!Array.isArray(n.strokes) || !n.strokes.every(isValidStrokeObject)) {
        return { valid: false, error: `메모('${noteLabel}')의 필기 데이터가 손상되어 있습니다.` };
      }
    }

    if (n.textBoxes !== undefined) {
      if (
        !Array.isArray(n.textBoxes) ||
        !n.textBoxes.every(
          (tb: unknown) =>
            isPlainObject(tb) && isNonEmptyString(tb.id) && typeof tb.text === 'string'
        )
      ) {
        return { valid: false, error: `메모('${noteLabel}')의 텍스트 상자 주석이 손상되어 있습니다.` };
      }
    }

    if (n.audioNotes !== undefined) {
      if (
        !Array.isArray(n.audioNotes) ||
        !n.audioNotes.every(
          (a: unknown) =>
            isPlainObject(a) && isNonEmptyString(a.id) && isNonEmptyString(a.uri)
        )
      ) {
        return { valid: false, error: `메모('${noteLabel}')의 음성 메모 데이터가 손상되어 있습니다.` };
      }
    }

    if (n.pdfOutline !== undefined) {
      if (
        !Array.isArray(n.pdfOutline) ||
        !n.pdfOutline.every((o: unknown) => isPlainObject(o) && typeof o.title === 'string')
      ) {
        return { valid: false, error: `메모('${noteLabel}')의 PDF 목차 데이터가 손상되어 있습니다.` };
      }
    }

    if (n.pdfComments !== undefined) {
      if (
        !Array.isArray(n.pdfComments) ||
        !n.pdfComments.every(
          (c: unknown) =>
            isPlainObject(c) &&
            isNonEmptyString(c.id) &&
            Array.isArray(c.messages) &&
            c.messages.every((m: unknown) => isPlainObject(m) && typeof m.text === 'string')
        )
      ) {
        return { valid: false, error: `메모('${noteLabel}')의 PDF 댓글 데이터가 손상되어 있습니다.` };
      }
    }

    if (n.pdfRedactions !== undefined) {
      if (
        !Array.isArray(n.pdfRedactions) ||
        !n.pdfRedactions.every(
          (r: unknown) =>
            isPlainObject(r) &&
            isNonEmptyString(r.id) &&
            typeof r.pageIndex === 'number' &&
            Number.isFinite(r.pageIndex) &&
            typeof r.x === 'number' &&
            Number.isFinite(r.x) &&
            typeof r.y === 'number' &&
            Number.isFinite(r.y) &&
            typeof r.width === 'number' &&
            Number.isFinite(r.width) &&
            typeof r.height === 'number' &&
            Number.isFinite(r.height)
        )
      ) {
        return { valid: false, error: `메모('${noteLabel}')의 PDF 먹칠 데이터가 손상되어 있습니다.` };
      }
    }

    if (n.reminder !== undefined && n.reminder !== null) {
      if (!isPlainObject(n.reminder) || !isNonEmptyString(n.reminder.date)) {
        return { valid: false, error: `메모('${noteLabel}')의 알림 설정 데이터가 손상되어 있습니다.` };
      }
    }

    if (n.excerptBlocks !== undefined) {
      if (
        !Array.isArray(n.excerptBlocks) ||
        !n.excerptBlocks.every(
          (blk: unknown) =>
            isPlainObject(blk) &&
            isNonEmptyString(blk.id) &&
            typeof blk.excerptText === 'string' &&
            isPlainObject(blk.sourceLink) &&
            typeof blk.sourceLink.fallbackPageNumber === 'number'
        )
      ) {
        return { valid: false, error: `메모('${noteLabel}')의 발췌 블록(excerptBlocks) 데이터가 손상되어 있습니다.` };
      }
    }
  }

  let validatedPdfBinaries: Record<string, PortablePdfBinaryEntry> | undefined;
  if (parsed.pdfBinaries !== undefined) {
    if (!isPlainObject(parsed.pdfBinaries)) {
      return { valid: false, error: 'PDF 원본 바이너리 패키지(pdfBinaries) 형식이 올바르지 않습니다.' };
    }
    validatedPdfBinaries = {};
    for (const [docId, entry] of Object.entries(parsed.pdfBinaries)) {
      if (
        !isPlainObject(entry) ||
        !isNonEmptyString(entry.base64) ||
        typeof entry.byteLength !== 'number' ||
        entry.byteLength <= 0
      ) {
        return {
          valid: false,
          error: `PDF 원본 바이너리('${docId}') 항목이 손상되어 있습니다.`,
        };
      }
      const bytes = base64ToUint8Array(entry.base64);
      if (bytes.byteLength !== entry.byteLength) {
        return {
          valid: false,
          error: `PDF 원본 바이너리('${docId}') 크기가 일치하지 않습니다.`,
        };
      }
      if (
        typeof entry.checksum === 'string' &&
        entry.checksum.trim() &&
        computePdfBytesChecksum(bytes) !== entry.checksum.trim()
      ) {
        return {
          valid: false,
          error: `PDF 원본 바이너리('${docId}') 무결성 체크섬 검증에 실패했습니다.`,
        };
      }
      validatedPdfBinaries[docId] = {
        base64: entry.base64,
        byteLength: entry.byteLength,
        checksum: entry.checksum || computePdfBytesChecksum(bytes),
      };
    }
  }

  if (parsed.boards !== undefined) {
    if (!Array.isArray(parsed.boards)) {
      return { valid: false, error: '보드 목록(boards) 형식이 올바르지 않습니다.' };
    }
    const seenBoardIds = new Set<string>();
    for (let bIdx = 0; bIdx < parsed.boards.length; bIdx++) {
      const b = parsed.boards[bIdx];
      if (!isPlainObject(b) || !isNonEmptyString(b.id) || !isNonEmptyString(b.name)) {
        return {
          valid: false,
          error: `${bIdx + 1}번째 보드 항목이 비어 있거나 손상되어 있습니다.`,
        };
      }
      if (b.icon !== undefined && typeof b.icon !== 'string') {
        return {
          valid: false,
          error: `보드('${b.name}')의 아이콘 형식이 올바르지 않습니다.`,
        };
      }
      if (seenBoardIds.has(b.id)) {
        return {
          valid: false,
          error: `중복된 보드 ID('${b.id}')가 포함되어 있습니다.`,
        };
      }
      seenBoardIds.add(b.id);
    }
  }

  if (parsed.widgets !== undefined) {
    if (!Array.isArray(parsed.widgets)) {
      return { valid: false, error: '위젯 목록(widgets) 형식이 올바르지 않습니다.' };
    }
    for (let wIdx = 0; wIdx < parsed.widgets.length; wIdx++) {
      const w = parsed.widgets[wIdx];
      if (!isPlainObject(w) || !isNonEmptyString(w.id) || !isNonEmptyString(w.noteId)) {
        return {
          valid: false,
          error: `${wIdx + 1}번째 위젯 항목이 손상되어 있습니다.`,
        };
      }
    }
  }

  if (
    parsed.lunarDisplayMode !== undefined &&
    !VALID_LUNAR_MODES.has(parsed.lunarDisplayMode)
  ) {
    return { valid: false, error: '음력 표시 설정값이 올바르지 않습니다.' };
  }

  const rawStrokes = parsed.canvasBoardStrokes ?? parsed.boardStrokes;
  if (rawStrokes !== undefined) {
    if (!Array.isArray(rawStrokes) || !rawStrokes.every(isValidStrokeObject)) {
      return { valid: false, error: '캔버스 필기 데이터 형식이 올바르지 않습니다.' };
    }
  }

  const rawStickers = parsed.calendarStickers ?? parsed.calendarDateStickers;
  if (rawStickers !== undefined) {
    if (!isPlainObject(rawStickers)) {
      return { valid: false, error: '달력 스티커 데이터 형식이 올바르지 않습니다.' };
    }
    for (const [dateKey, st] of Object.entries(rawStickers)) {
      if (!isPlainObject(st) || !isNonEmptyString(st.emoji)) {
        return {
          valid: false,
          error: `달력 스티커('${dateKey}') 항목이 손상되어 있습니다.`,
        };
      }
    }
  }

  return {
    valid: true,
    data: {
      version: typeof parsed.version === 'string' ? parsed.version : '1.0.0',
      notes: parsed.notes as Note[],
      boards: parsed.boards as Board[] | undefined,
      widgets: parsed.widgets as WidgetConfig[] | undefined,
      canvasBoardStrokes: Array.isArray(rawStrokes) ? (rawStrokes as FreeHandStroke[]) : [],
      calendarStickers: rawStickers,
      lunarDisplayMode: parsed.lunarDisplayMode,
      pdfBinaries: validatedPdfBinaries,
      smartBoards: Array.isArray(parsed.smartBoards) ? (parsed.smartBoards as SmartBoardDefinition[]) : undefined,
      flashcards: Array.isArray(parsed.flashcards) ? (parsed.flashcards as ReviewFlashcard[]) : undefined,
      canvasNoteLinks: Array.isArray(parsed.canvasNoteLinks)
        ? (parsed.canvasNoteLinks as CanvasNoteLink[])
        : undefined,
      workspaceSession: isPlainObject(parsed.workspaceSession)
        ? (parsed.workspaceSession as unknown as WorkspaceSessionState)
        : undefined,
      schemaVersion: typeof parsed.schemaVersion === 'number' ? parsed.schemaVersion : undefined,
      studyPacks: Array.isArray(parsed.studyPacks)
        ? (parsed.studyPacks as import('../types/note').StudyPack[])
        : undefined,
      ocrGlossary: Array.isArray(parsed.ocrGlossary)
        ? (parsed.ocrGlossary as import('../types/note').OcrGlossaryEntry[])
        : undefined,
      canvasZones: Array.isArray(parsed.canvasZones)
        ? (parsed.canvasZones as import('../types/note').CanvasZone[])
        : undefined,
      exportedAt:
        typeof parsed.exportedAt === 'number'
          ? parsed.exportedAt
          : typeof parsed.timestamp === 'number'
          ? parsed.timestamp
          : undefined,
    },
  };
}

function isExternalDeviceLocalPath(uri: string | undefined): boolean {
  if (!uri || typeof uri !== 'string') return false;
  const trimmed = uri.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:') || /^https?:\/\//i.test(trimmed)) {
    return false;
  }
  return (
    trimmed.startsWith('file://') ||
    trimmed.startsWith('content://') ||
    trimmed.startsWith('ph://') ||
    trimmed.startsWith('/data/user/') ||
    trimmed.startsWith('/var/mobile/') ||
    trimmed.startsWith('/storage/emulated/')
  );
}

/**
 * 기기 이동·재설치 복원 시 휴대폰 내부 경로(file://, content:// 등)로 기록된 사진·음성·발췌·PDF 미리보기를
 * 백업에 내장된 휴대용 데이터(data URI / base64 / pdfBinaries)로 정규화하여 오프라인 상태에서도 즉시 열리고 재생되도록 보정합니다.
 */
export function normalizePortableAttachmentsOnRestore(
  notes: Note[],
  pdfBinaries?: Record<string, PortablePdfBinaryEntry>
): Note[] {
  if (!Array.isArray(notes)) return [];
  const binaryMap = pdfBinaries && typeof pdfBinaries === 'object' ? pdfBinaries : {};

  return notes.map((note) => {
    if (!note || typeof note !== 'object') return note;
    let nextNote: Note = { ...note };

    // 1. 사진 첨부 경로 정규화
    const portableImageMap = new Map<string, string>();
    if (Array.isArray(note.images) && note.images.length > 0) {
      nextNote.images = note.images.map((img: any) => {
        if (!img || typeof img !== 'object') return img;
        const inlineDataUri =
          typeof img.dataUri === 'string' && img.dataUri.startsWith('data:')
            ? img.dataUri
            : typeof img.base64 === 'string' && img.base64.trim()
            ? img.base64.startsWith('data:')
              ? img.base64
              : `data:${img.mimeType || 'image/png'};base64,${img.base64.trim()}`
            : typeof img.previewDataUri === 'string' && img.previewDataUri.startsWith('data:')
            ? img.previewDataUri
            : undefined;

        if (isExternalDeviceLocalPath(img.uri) && inlineDataUri) {
          portableImageMap.set(img.uri, inlineDataUri);
          return {
            ...img,
            originalDeviceUri: img.originalDeviceUri || img.uri,
            uri: inlineDataUri,
          };
        }
        if (typeof img.uri === 'string' && img.uri.startsWith('data:')) {
          if (typeof img.originalDeviceUri === 'string') {
            portableImageMap.set(img.originalDeviceUri, img.uri);
          }
        }
        return img;
      });
    }

    // 2. 음성 녹음 경로 정규화 (다른 기기 오프라인 끝까지 재생 보장)
    if (Array.isArray(note.audioNotes) && note.audioNotes.length > 0) {
      nextNote.audioNotes = note.audioNotes.map((aud: any) => {
        if (!aud || typeof aud !== 'object') return aud;
        const inlineAudioUri =
          typeof aud.dataUri === 'string' && aud.dataUri.startsWith('data:')
            ? aud.dataUri
            : typeof aud.base64 === 'string' && aud.base64.trim()
            ? aud.base64.startsWith('data:')
              ? aud.base64
              : `data:${aud.mimeType || 'audio/mp4'};base64,${aud.base64.trim()}`
            : undefined;
        if (isExternalDeviceLocalPath(aud.uri) && inlineAudioUri) {
          return {
            ...aud,
            originalDeviceUri: aud.originalDeviceUri || aud.uri,
            uri: inlineAudioUri,
          };
        }
        return aud;
      });
    }

    // 3. 발췌 블록 캡처 이미지 경로 정규화
    if (Array.isArray(note.excerptBlocks) && note.excerptBlocks.length > 0) {
      nextNote.excerptBlocks = note.excerptBlocks.map((blk: any) => {
        if (!blk || typeof blk !== 'object') return blk;
        const inlineImg =
          (typeof blk.imageDataUri === 'string' && blk.imageDataUri.startsWith('data:')
            ? blk.imageDataUri
            : undefined) ||
          (typeof blk.imageUri === 'string' ? portableImageMap.get(blk.imageUri) : undefined);
        if (isExternalDeviceLocalPath(blk.imageUri) && inlineImg) {
          return {
            ...blk,
            imageUri: inlineImg,
          };
        }
        return blk;
      });
    }

    // 4. PDF 페이지 미리보기 경로 정규화 (이전 기기 캐시 경로 제거 및 내장 바이너리 기반 재렌더링)
    if (Array.isArray(note.pdfPages) && note.pdfPages.length > 0) {
      nextNote.pdfPages = note.pdfPages.map((p: any) => {
        if (!p || typeof p !== 'object') return p;
        const inlinePageUri =
          typeof p.previewDataUri === 'string' && p.previewDataUri.startsWith('data:')
            ? p.previewDataUri
            : undefined;
        if (isExternalDeviceLocalPath(p.renderedImageUri)) {
          const hasPortableBinary =
            Boolean(p.sourceDocId && (binaryMap[p.sourceDocId]?.base64 || getPdfBinary(p.sourceDocId)));
          if (inlinePageUri) {
            return { ...p, renderedImageUri: inlinePageUri };
          }
          if (hasPortableBinary) {
            const { renderedImageUri: _staleDeviceUri, ...restPage } = p;
            return restPage;
          }
        }
        return p;
      });
    }

    return nextNote;
  });
}

/**
 * 백업 전과 복원 후에 자료 연결 상태를 점검합니다:
 * 1) 원본 파일이 없는 PDF (missing_source_pdf)
 * 2) 삭제된 페이지를 가리키는 발췌 (deleted_source_page)
 * 3) 백업에 포함되지 않은 첨부 (missing_backup_attachment)
 * 결과를 보드별로 묶고 각 항목에서 가능한 복구 동작(relink_pdf / view_stored_excerpt / remove_link)을 제공합니다.
 */
export function inspectWorkspaceLinkHealth(
  notes: Note[],
  boards?: Board[],
  pdfBinaries?: Record<string, PortablePdfBinaryEntry>
): WorkspaceLinkHealthReport {
  const safeNotes = Array.isArray(notes) ? notes.filter((n) => n && !n.isDeleted) : [];
  const boardNameMap = new Map<string, string>();
  boardNameMap.set('all', '전체 보드');
  for (const b of boards || []) {
    if (b && b.id) {
      boardNameMap.set(b.id, b.name || b.id);
    }
  }

  const binaryMap = pdfBinaries && typeof pdfBinaries === 'object' ? pdfBinaries : {};
  const issues: LinkHealthIssue[] = [];
  let missingSourcePdfCount = 0;
  let deletedSourcePageCount = 0;
  let missingBackupAttachmentCount = 0;

  for (const note of safeNotes) {
    const boardId = note.boardId || 'all';
    const boardName = boardNameMap.get(boardId) || boardId;
    const noteTitle = (note.title || note.pdfName || '제목 없는 메모').trim();

    // 1. PDF 메모의 원본 바이너리 누락 여부 점검
    if (Array.isArray(note.pdfPages) && note.pdfPages.length > 0) {
      const missingDocIds = new Set<string>();
      for (const page of note.pdfPages) {
        if (!page?.sourceDocId) continue;
        const hasPortableBin = Boolean(binaryMap[page.sourceDocId]?.base64);
        const hasMemoryBin = Boolean(getPdfBinary(page.sourceDocId));
        if (!hasPortableBin && !hasMemoryBin && !page.renderedImageUri) {
          missingDocIds.add(page.sourceDocId);
        }
      }
      if (missingDocIds.size > 0) {
        missingBackupAttachmentCount++;
        const expectedFileName = note.pdfName || noteTitle;
        const expectedPageCount = note.pdfPages.length;
        const affectedExcerpts: NonNullable<LinkHealthIssue['affectedExcerpts']> = [];
        for (const candidate of safeNotes) {
          const cBlocks = getNormalizedExcerptBlocks(candidate);
          for (const blk of cBlocks) {
            const link = blk.sourceLink;
            const matchesById = Boolean(link.sourceNoteId && link.sourceNoteId === note.id);
            const matchesByUid = Boolean(
              link.sourceDocUid && note.pdfDocUid && link.sourceDocUid === note.pdfDocUid
            );
            if (matchesById || matchesByUid) {
              affectedExcerpts.push({
                noteId: candidate.id,
                noteTitle: (candidate.title || '제목 없는 메모').trim(),
                excerptBlockId: blk.id,
                pageNumber: link.fallbackPageNumber || 1,
                excerptText: candidate.isLocked || note.isLocked
                  ? '🔒 잠긴 메모의 발췌입니다.'
                  : (blk.excerptText || '').trim(),
              });
            }
          }
        }
        const pageTexts = note.isLocked
          ? []
          : note.pdfPages
              .map((p) => {
                const txt = (p.content || '').trim();
                return txt ? `[P.${p.pageNumber || 1}] ${txt}` : '';
              })
              .filter(Boolean);
        const storedFallbackText = note.isLocked
          ? '🔒 잠긴 PDF입니다. PIN 해제 후 저장된 텍스트를 확인할 수 있습니다.'
          : pageTexts.join('\n\n') ||
            affectedExcerpts.map((e) => `[${e.noteTitle} P.${e.pageNumber}] ${e.excerptText}`).join('\n') ||
            undefined;

        issues.push({
          id: `issue_pdf_bin_${note.id}`,
          category: 'missing_backup_attachment',
          boardId,
          boardName,
          noteId: note.id,
          noteTitle,
          sourceDocName: expectedFileName,
          expectedFileName,
          expectedPageCount,
          affectedExcerpts,
          storedFallbackText,
          detail: `예상 파일 '${expectedFileName}' (${expectedPageCount}쪽)의 원본 PDF 바이너리(${Array.from(missingDocIds).join(', ')})가 누락되었습니다.${affectedExcerpts.length > 0 ? ` 영향받는 발췌 ${affectedExcerpts.length}건` : ''}`,
          availableActions: storedFallbackText ? ['relink_pdf', 'view_stored_excerpt'] : ['relink_pdf'],
        });
      }
    }

    // 2. 외부 기기 전용 경로로만 남아 있는 사진/오디오 첨부 점검
    for (const img of note.images || []) {
      const anyImg = img as any;
      if (
        isExternalDeviceLocalPath(img?.uri) &&
        !anyImg?.dataUri &&
        !anyImg?.base64 &&
        !anyImg?.previewDataUri
      ) {
        missingBackupAttachmentCount++;
        issues.push({
          id: `issue_img_${note.id}_${img.id}`,
          category: 'missing_backup_attachment',
          boardId,
          boardName,
          noteId: note.id,
          noteTitle,
          detail: `사진 첨부('${img.uri}')가 기기 내부 경로로만 지정되어 다른 기기에서 열리지 않을 수 있습니다.`,
          availableActions: ['remove_link'],
        });
      }
    }

    for (const aud of note.audioNotes || []) {
      const anyAud = aud as any;
      if (isExternalDeviceLocalPath(aud?.uri) && !anyAud?.dataUri && !anyAud?.base64) {
        missingBackupAttachmentCount++;
        issues.push({
          id: `issue_aud_${note.id}_${aud.id}`,
          category: 'missing_backup_attachment',
          boardId,
          boardName,
          noteId: note.id,
          noteTitle,
          detail: `음성 녹음('${aud.uri}')이 기기 내부 경로로만 지정되어 백업에 원본이 포함되지 않았습니다.`,
          availableActions: ['remove_link'],
        });
      }
    }

    // 3. 발췌 블록의 원문 PDF / 원문 쪽 연결 점검
    const blocks = getNormalizedExcerptBlocks(note);
    for (const blk of blocks) {
      const resolved = resolvePdfSourceLink(safeNotes, blk.sourceLink);
      const storedText = (blk.excerptText || blk.sourceLink.excerptText || '').trim();
      const sourceDocName = resolved.docTitle || blk.sourceLink.sourceDocName || 'PDF 원문';
      const targetPageNumber = resolved.pageNumber || blk.sourceLink.fallbackPageNumber || 1;

      if (resolved.status === 'missing') {
        const isPageDeleted = resolved.statusLabel === '원문 쪽 삭제됨';
        const expectedPageCount = resolved.targetNote?.pdfPages?.length;
        const safeFallbackText =
          note.isLocked || resolved.targetNote?.isLocked
            ? '🔒 잠긴 메모의 발췌입니다. PIN 해제 후 확인하세요.'
            : storedText || undefined;
        if (isPageDeleted) {
          deletedSourcePageCount++;
          issues.push({
            id: `issue_page_${note.id}_${blk.id}`,
            category: 'deleted_source_page',
            boardId,
            boardName,
            noteId: note.id,
            noteTitle,
            excerptBlockId: blk.id,
            storedExcerptText: safeFallbackText,
            storedFallbackText: safeFallbackText,
            sourceDocName,
            expectedFileName: sourceDocName,
            expectedPageCount,
            targetPageNumber,
            detail: `'${sourceDocName}' 문서에서 발췌했던 P.${targetPageNumber}쪽이 삭제되었습니다.`,
            availableActions: ['relink_pdf', 'view_stored_excerpt', 'remove_link'],
          });
        } else {
          missingSourcePdfCount++;
          issues.push({
            id: `issue_pdf_${note.id}_${blk.id}`,
            category: 'missing_source_pdf',
            boardId,
            boardName,
            noteId: note.id,
            noteTitle,
            excerptBlockId: blk.id,
            storedExcerptText: safeFallbackText,
            storedFallbackText: safeFallbackText,
            sourceDocName,
            expectedFileName: sourceDocName,
            expectedPageCount,
            targetPageNumber,
            detail: `원본 PDF 문서('${sourceDocName}')를 찾을 수 없습니다.`,
            availableActions: ['relink_pdf', 'view_stored_excerpt', 'remove_link'],
          });
        }
      } else if (resolved.status === 'in_trash') {
        missingSourcePdfCount++;
        const expectedPageCount = resolved.targetNote?.pdfPages?.length;
        const safeFallbackText =
          note.isLocked || resolved.targetNote?.isLocked
            ? '🔒 잠긴 메모의 발췌입니다. PIN 해제 후 확인하세요.'
            : storedText || undefined;
        issues.push({
          id: `issue_trash_pdf_${note.id}_${blk.id}`,
          category: 'missing_source_pdf',
          boardId,
          boardName,
          noteId: note.id,
          noteTitle,
          excerptBlockId: blk.id,
          storedExcerptText: safeFallbackText,
          storedFallbackText: safeFallbackText,
          sourceDocName,
          expectedFileName: sourceDocName,
          expectedPageCount,
          targetPageNumber,
          detail: `원본 PDF 문서('${sourceDocName}')가 휴지통에 있습니다.`,
          availableActions: ['relink_pdf', 'view_stored_excerpt', 'remove_link'],
        });
      }
    }
  }

  const byBoard: Record<string, BoardLinkHealthGroup> = {};
  for (const issue of issues) {
    if (!byBoard[issue.boardId]) {
      byBoard[issue.boardId] = {
        boardId: issue.boardId,
        boardName: issue.boardName,
        issues: [],
      };
    }
    byBoard[issue.boardId].issues.push(issue);
  }

  return {
    issues,
    byBoard,
    counts: {
      total: issues.length,
      missingSourcePdfCount,
      deletedSourcePageCount,
      missingBackupAttachmentCount,
    },
  };
}

/**
 * 복원 실행 전 사용자에게 보여줄 백업 시점과 현재 메모에 미치는 영향(신규·실제 변경 덮어쓰기·동일 유지·선택 외 보드 유지·연결 누락·첨부 무결성)을 분석합니다.
 */
export function inspectBackupPayload(
  rawJson: string,
  currentNotes: Note[],
  options: {
    sourceLabel?: string;
    fallbackDateLabel?: string;
    fallbackTimestamp?: number;
    selectedBoardIds?: string[];
    mergeSelectedBoardsOnly?: boolean;
    currentCalendarStickers?: Record<string, { emoji: string; label?: string }>;
  } = {}
): { ok: true; preview: BackupImpactPreview } | { ok: false; error: string } {
  const checked = validateBackupPayload(rawJson);
  if (!checked.valid || !checked.data) {
    return { ok: false, error: checked.error || '올바른 백업 파일 형식이 아닙니다.' };
  }

  const {
    notes,
    boards,
    widgets,
    canvasBoardStrokes,
    calendarStickers,
    pdfBinaries,
    flashcards,
    canvasNoteLinks,
    exportedAt,
  } = checked.data;
  const boardFilter =
    Array.isArray(options.selectedBoardIds) && options.selectedBoardIds.length > 0
      ? new Set(options.selectedBoardIds)
      : null;
  const isSelectiveMerge = Boolean(boardFilter && options.mergeSelectedBoardsOnly !== false);

  const incomingScopedNotes = boardFilter
    ? notes.filter((n) => boardFilter.has(n.boardId || 'all'))
    : notes;
  const incomingScopedIds = new Set(incomingScopedNotes.map((n) => n.id));
  const incomingScopedFlashcards = boardFilter
    ? (flashcards || []).filter((c) => incomingScopedIds.has(c.noteId))
    : flashcards;

  const assetSummary = computeBackupAssetSummary(
    incomingScopedNotes,
    pdfBinaries,
    incomingScopedFlashcards,
    rawJson.length
  );
  const availableBoardIds = Array.from(
    new Set([
      ...(Array.isArray(boards) ? boards.map((b) => b.id) : []),
      ...notes.map((n) => n.boardId || 'all'),
    ])
  ).filter((id) => id && id !== 'all');

  // 백업 생성 시점 추론 (exportedAt -> 스냅샷 fallbackTimestamp -> 백업 내 최신 메모 updatedAt)
  let resolvedTs: number | null =
    exportedAt ?? options.fallbackTimestamp ?? null;
  if (!resolvedTs && notes.length > 0) {
    const newest = Math.max(
      ...notes.map((n) => (typeof n.updatedAt === 'number' ? n.updatedAt : n.createdAt || 0))
    );
    if (newest > 0) resolvedTs = newest;
  }

  const savedAtLabel =
    options.fallbackDateLabel ||
    (resolvedTs ? formatLocalDateTime(resolvedTs) : '저장 시각 미기록 (이전 형식 백업)');

  const currentMap = new Map<string, Note>();
  for (const cur of currentNotes) {
    currentMap.set(cur.id, cur);
  }
  const incomingIdSet = new Set(incomingScopedNotes.map((n) => n.id));

  let addedCount = 0;
  let overwrittenCount = 0;
  let unchangedCount = 0;

  for (const backupNote of incomingScopedNotes) {
    const cur = currentMap.get(backupNote.id);
    if (!cur) {
      addedCount++;
    } else if (areNotesEquivalentForBackup(cur, backupNote)) {
      unchangedCount++;
    } else {
      overwrittenCount++;
    }
  }

  let removedCount = 0;
  let retainedUnselectedCount = 0;
  for (const [id, curNote] of currentMap.entries()) {
    const curBoardId = curNote.boardId || 'all';
    if (isSelectiveMerge && boardFilter && !boardFilter.has(curBoardId)) {
      retainedUnselectedCount++;
    } else if (!incomingIdSet.has(id)) {
      removedCount++;
    }
  }

  const simulatedNotesAfterRestore = isSelectiveMerge && boardFilter
    ? [
        ...currentNotes.filter((n) => !boardFilter.has(n.boardId || 'all') && !incomingIdSet.has(n.id)),
        ...incomingScopedNotes,
      ]
    : incomingScopedNotes;

  const linkHealthReport = inspectWorkspaceLinkHealth(
    simulatedNotesAfterRestore,
    boards,
    pdfBinaries
  );
  const retainedCount = unchangedCount + retainedUnselectedCount;
  const brokenLinkCount = linkHealthReport.counts.total;

  const trashedNotes = incomingScopedNotes.filter((n) => n.isDeleted).length;
  const archivedNotes = incomingScopedNotes.filter((n) => !n.isDeleted && n.isArchived).length;
  const activeNotes = incomingScopedNotes.length - trashedNotes - archivedNotes;

  const backupStickerKeys = calendarStickers ? Object.keys(calendarStickers) : [];
  const currentStickers = options.currentCalendarStickers || {};
  const calendarStickerConflictCount = backupStickerKeys.filter((k) =>
    Object.prototype.hasOwnProperty.call(currentStickers, k)
  ).length;
  const crossBoardLinkCount = boardFilter
    ? (canvasNoteLinks || []).filter((lnk) => {
        const fromIn = incomingScopedIds.has(lnk.fromNoteId);
        const toIn = incomingScopedIds.has(lnk.toNoteId);
        return fromIn !== toIn;
      }).length
    : 0;

  return {
    ok: true,
    preview: {
      sourceLabel: options.sourceLabel || '백업 데이터',
      rawJson,
      savedAtLabel,
      savedAtTimestamp: resolvedTs,
      totalNotes: incomingScopedNotes.length,
      activeNotes,
      trashedNotes,
      archivedNotes,
      boardCount: Array.isArray(boards) ? boards.length : 0,
      widgetCount: Array.isArray(widgets) ? widgets.length : 0,
      canvasStrokeCount: canvasBoardStrokes.length,
      currentNoteCount: currentNotes.length,
      addedCount,
      overwrittenCount,
      unchangedCount,
      retainedCount,
      retainedUnselectedCount,
      brokenLinkCount,
      sameIdCount: overwrittenCount + unchangedCount,
      removedCount,
      assetSummary,
      linkHealthReport,
      availableBoardIds,
      calendarStickerCount: backupStickerKeys.length,
      calendarStickerConflictCount,
      crossBoardLinkCount,
    },
  };
}
