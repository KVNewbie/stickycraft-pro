import { Board, Note } from '../types/note';
import {
  areNotesEquivalentForBackup,
  validateBackupPayload,
  ValidatedBackupData,
} from './backupInspector';
import { migrateNoteToV2 } from './schemaMigration';
import { getEffectiveLockState } from './pdfSourceLink';

export interface BackupNoteRestoreCandidate {
  note: Note;
  id: string;
  title: string;
  boardId: string;
  boardExists: boolean;
  isPdf: boolean;
  pageCount: number;
  attachmentCount: number;
  annotationCount: number;
  statusInCurrent:
    | 'missing_in_current'
    | 'deleted_in_current'
    | 'modified_in_current'
    | 'identical_in_current';
  currentUpdatedAt?: number;
  backupUpdatedAt?: number;
  diffDetails?: string[];
  currentPreview?: string;
  backupPreview?: string;
}

export interface BackupDiffNoteEntry {
  id: string;
  title: string;
  isPdf: boolean;
  olderUpdatedAt?: number;
  newerUpdatedAt?: number;
  changeDetails: string[];
}

export interface BackupComparisonReport {
  ok: true;
  olderExportedAt?: number;
  newerExportedAt?: number;
  added: BackupDiffNoteEntry[];
  removed: BackupDiffNoteEntry[];
  modified: BackupDiffNoteEntry[];
  unchangedCount: number;
  summaryText: string;
}

export function summarizeNoteDiff(olderNote: Note, newerNote: Note): string[] {
  const details: string[] = [];
  if ((olderNote.title || '') !== (newerNote.title || '')) {
    details.push('제목 변경');
  }
  if ((olderNote.content || '') !== (newerNote.content || '')) {
    details.push('본문 내용 수정');
  }
  const oldPages = olderNote.pdfPages?.length || 0;
  const newPages = newerNote.pdfPages?.length || 0;
  if (oldPages !== newPages) {
    details.push(`PDF 쪽수 ${oldPages}→${newPages}`);
  }
  const oldStrokes = olderNote.strokes?.length || 0;
  const newStrokes = newerNote.strokes?.length || 0;
  if (oldStrokes !== newStrokes) {
    details.push(`필기 획 ${oldStrokes}→${newStrokes}`);
  }
  const oldBoxes = olderNote.textBoxes?.length || 0;
  const newBoxes = newerNote.textBoxes?.length || 0;
  if (oldBoxes !== newBoxes) {
    details.push(`텍스트 상자 ${oldBoxes}→${newBoxes}`);
  }
  const oldChecks = olderNote.checklist?.length || 0;
  const newChecks = newerNote.checklist?.length || 0;
  if (oldChecks !== newChecks) {
    details.push(`체크리스트 ${oldChecks}→${newChecks}`);
  } else if (
    Array.isArray(olderNote.checklist) &&
    Array.isArray(newerNote.checklist)
  ) {
    const oldDone = olderNote.checklist.filter((c) => c.completed).length;
    const newDone = newerNote.checklist.filter((c) => c.completed).length;
    if (oldDone !== newDone) {
      details.push(`완료 항목 ${oldDone}→${newDone}`);
    }
  }
  const oldImgs = olderNote.images?.length || 0;
  const newImgs = newerNote.images?.length || 0;
  if (oldImgs !== newImgs) {
    details.push(`첨부 사진 ${oldImgs}→${newImgs}`);
  }
  const oldExcerpts = olderNote.excerptBlocks?.length || 0;
  const newExcerpts = newerNote.excerptBlocks?.length || 0;
  if (oldExcerpts !== newExcerpts) {
    details.push(`PDF 발췌 ${oldExcerpts}→${newExcerpts}`);
  }
  if (
    (olderNote.reminder?.date || '') !== (newerNote.reminder?.date || '') ||
    (olderNote.reminder?.time || '') !== (newerNote.reminder?.time || '')
  ) {
    details.push('달력 일정·알림 변경');
  }
  if (JSON.stringify(olderNote.tags || []) !== JSON.stringify(newerNote.tags || [])) {
    details.push('태그 변경');
  }
  if (Boolean(olderNote.isArchived) !== Boolean(newerNote.isArchived)) {
    details.push(newerNote.isArchived ? '보관함으로 이동' : '보관 해제');
  }
  if (details.length === 0) {
    details.push('속성 또는 주석 업데이트');
  }
  return details;
}

function buildSafeDiffTitle(note: Note, contextNotes: Note[]): string {
  const lockState = getEffectiveLockState(contextNotes, note);
  if (lockState.isProtected) {
    return lockState.reason === 'source_pdf'
      ? '🔒 잠긴 PDF에서 발췌된 메모'
      : '🔒 비밀번호로 보호된 메모';
  }
  return (note.title || note.pdfName || '제목 없는 문서').trim();
}

function buildSafeDiffPreview(note: Note | undefined, contextNotes: Note[] = []): string | undefined {
  if (!note) return undefined;
  const lockState = getEffectiveLockState(contextNotes, note);
  if (lockState.isProtected) {
    return lockState.reason === 'source_pdf'
      ? '🔒 잠긴 PDF 발췌 메모 (내용 숨김)'
      : '🔒 잠긴 메모 (내용 숨김)';
  }
  const raw = (note.content || '').trim();
  if (raw) {
    return raw.length > 90 ? `${raw.slice(0, 89)}…` : raw;
  }
  if (Array.isArray(note.checklist) && note.checklist.length > 0) {
    const done = note.checklist.filter((c) => c.completed).length;
    return `체크리스트 ${done}/${note.checklist.length}개 (${note.checklist[0]?.text || ''})`;
  }
  if (Array.isArray(note.pdfPages) && note.pdfPages.length > 0) {
    return `PDF 문서 (${note.pdfPages.length}쪽)`;
  }
  return '내용 없음';
}

/**
 * 186 · 백업 내 문서별 복원 후보 분석 (휴지통/삭제 상태 및 원 보드 존재 여부 포함)
 */
export function listBackupNoteRestoreCandidates(
  rawJson: string,
  currentNotes: Note[],
  currentBoards: Board[] = []
):
  | { ok: true; data: ValidatedBackupData; candidates: BackupNoteRestoreCandidate[] }
  | { ok: false; error: string } {
  const validated = validateBackupPayload(rawJson);
  if (!validated.valid || !validated.data) {
    return { ok: false, error: validated.error || '백업 데이터가 손상되어 있습니다.' };
  }

  const migratedBackupNotes = validated.data.notes
    .filter((n) => n && !n.isDeleted)
    .map((n) => migrateNoteToV2(n));

  const currentMap = new Map<string, Note>();
  for (const n of currentNotes || []) {
    if (n?.id) currentMap.set(n.id, n);
  }
  const validBoardIds = new Set<string>(['all', ...(currentBoards || []).map((b) => b.id)]);

  const candidates: BackupNoteRestoreCandidate[] = migratedBackupNotes.map((n) => {
      const cur = currentMap.get(n.id);
      let statusInCurrent: BackupNoteRestoreCandidate['statusInCurrent'] = 'missing_in_current';
      if (cur) {
        if (cur.isDeleted) {
          statusInCurrent = 'deleted_in_current';
        } else if (areNotesEquivalentForBackup(n, cur)) {
          statusInCurrent = 'identical_in_current';
        } else {
          statusInCurrent = 'modified_in_current';
        }
      }
      const isPdf = Boolean(
        n.noteType === 'pdf' || (Array.isArray(n.pdfPages) && n.pdfPages.length > 0) || n.pdfName
      );
      const pageCount = Array.isArray(n.pdfPages) ? n.pdfPages.length : 0;
      const attachmentCount =
        (n.images?.length || 0) + (n.audioNotes?.length || 0) + (n.pageOverlays?.length || 0);
      const annotationCount =
        (n.strokes?.length || 0) + (n.textBoxes?.length || 0) + (n.pdfComments?.length || 0);
      const boardId = n.boardId || 'all';
      const isCandidateProtected =
        getEffectiveLockState(migratedBackupNotes, n).isProtected ||
        Boolean(cur && getEffectiveLockState(currentNotes || [], cur).isProtected);
      const diffDetails =
        statusInCurrent === 'modified_in_current' && cur && !isCandidateProtected
          ? summarizeNoteDiff(cur, n)
          : statusInCurrent === 'modified_in_current' && isCandidateProtected
          ? ['잠긴 문서 변경됨 (잠금 해제 후 상세 비교)']
          : undefined;
      return {
        note: n,
        id: n.id,
        title: buildSafeDiffTitle(n, migratedBackupNotes),
        boardId,
        boardExists: validBoardIds.has(boardId),
        isPdf,
        pageCount,
        attachmentCount,
        annotationCount,
        statusInCurrent,
        currentUpdatedAt: cur?.updatedAt,
        backupUpdatedAt: n.updatedAt,
        diffDetails,
        currentPreview: cur ? buildSafeDiffPreview(cur, currentNotes || []) : undefined,
        backupPreview: buildSafeDiffPreview(n, migratedBackupNotes),
      };
    });

  // 삭제되었거나 현재 없는 문서를 상단에 우선 정렬
  const priorityWeight: Record<BackupNoteRestoreCandidate['statusInCurrent'], number> = {
    missing_in_current: 0,
    deleted_in_current: 1,
    modified_in_current: 2,
    identical_in_current: 3,
  };
  candidates.sort((a, b) => priorityWeight[a.statusInCurrent] - priorityWeight[b.statusInCurrent]);

  return { ok: true, data: validated.data, candidates };
}

/**
 * 185 · 두 백업 파일 간(또는 이전 백업 vs 현재 작업공간) 차이 비교 리포트
 */
export function compareBackupPayloads(
  olderJson: string,
  newerJsonOrNotes: string | Note[]
): BackupComparisonReport | { ok: false; error: string } {
  const olderVal = validateBackupPayload(olderJson);
  if (!olderVal.valid || !olderVal.data) {
    return { ok: false, error: `이전 백업 오류: ${olderVal.error || '유효하지 않은 백업'}` };
  }

  let newerNotes: Note[];
  let newerExportedAt: number | undefined;

  if (typeof newerJsonOrNotes === 'string') {
    const newerVal = validateBackupPayload(newerJsonOrNotes);
    if (!newerVal.valid || !newerVal.data) {
      return { ok: false, error: `비교 대상 백업 오류: ${newerVal.error || '유효하지 않은 백업'}` };
    }
    newerNotes = newerVal.data.notes.filter((n) => n && !n.isDeleted);
    newerExportedAt = newerVal.data.exportedAt;
  } else {
    newerNotes = (Array.isArray(newerJsonOrNotes) ? newerJsonOrNotes : []).filter(
      (n) => n && !n.isDeleted
    );
    newerExportedAt = Date.now();
  }

  const olderNotes = olderVal.data.notes.filter((n) => n && !n.isDeleted);
  const olderMigratedList = olderNotes.map((n) => migrateNoteToV2(n));
  const newerMigratedList = newerNotes.map((n) => migrateNoteToV2(n));
  const olderMap = new Map<string, Note>(olderMigratedList.map((n) => [n.id, n]));
  const newerMap = new Map<string, Note>(newerMigratedList.map((n) => [n.id, n]));

  const added: BackupDiffNoteEntry[] = [];
  const removed: BackupDiffNoteEntry[] = [];
  const modified: BackupDiffNoteEntry[] = [];
  let unchangedCount = 0;

  for (const [id, newNote] of newerMap.entries()) {
    const oldNote = olderMap.get(id);
    const isPdf = Boolean(
      newNote.noteType === 'pdf' || (newNote.pdfPages && newNote.pdfPages.length > 0)
    );
    const isNewProtected = getEffectiveLockState(newerMigratedList, newNote).isProtected;
    const safeTitle = buildSafeDiffTitle(newNote, newerMigratedList);
    if (!oldNote) {
      added.push({
        id,
        title: safeTitle,
        isPdf,
        newerUpdatedAt: newNote.updatedAt,
        changeDetails: ['새로 추가됨'],
      });
    } else if (areNotesEquivalentForBackup(oldNote, newNote)) {
      unchangedCount++;
    } else {
      const isOldProtected = getEffectiveLockState(olderMigratedList, oldNote).isProtected;
      modified.push({
        id,
        title: safeTitle,
        isPdf,
        olderUpdatedAt: oldNote.updatedAt,
        newerUpdatedAt: newNote.updatedAt,
        changeDetails:
          isNewProtected || isOldProtected
            ? ['잠긴 문서 변경됨']
            : summarizeNoteDiff(oldNote, newNote),
      });
    }
  }

  for (const [id, oldNote] of olderMap.entries()) {
    if (!newerMap.has(id)) {
      const isPdf = Boolean(
        oldNote.noteType === 'pdf' || (oldNote.pdfPages && oldNote.pdfPages.length > 0)
      );
      removed.push({
        id,
        title: buildSafeDiffTitle(oldNote, olderMigratedList),
        isPdf,
        olderUpdatedAt: oldNote.updatedAt,
        changeDetails: ['이후 시점에서 삭제 또는 제외됨'],
      });
    }
  }

  return {
    ok: true,
    olderExportedAt: olderVal.data.exportedAt,
    newerExportedAt,
    added,
    removed,
    modified,
    unchangedCount,
    summaryText: `추가 ${added.length}건 · 수정 ${modified.length}건 · 삭제됨 ${removed.length}건 · 변동 없음 ${unchangedCount}건`,
  };
}
