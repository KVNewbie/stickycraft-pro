import {
  Board,
  NOTE_SCHEMA_VERSION,
  Note,
  OcrGlossaryEntry,
  StrokeLayer,
  StudyPack,
  CanvasZone,
} from '../types/note';

export const CURRENT_NOTE_SCHEMA_VERSION = NOTE_SCHEMA_VERSION;
export const CURRENT_BACKUP_VERSION = '2.0.0';

export function createDefaultStrokeLayers(): StrokeLayer[] {
  return [
    {
      id: 'layer_main',
      name: '기본 필기',
      visible: true,
      locked: false,
      isTemporary: false,
      color: '#2563EB',
      order: 0,
    },
    {
      id: 'layer_annotation',
      name: '해설 · 형광펜',
      visible: true,
      locked: false,
      isTemporary: false,
      color: '#10B981',
      order: 1,
    },
    {
      id: 'layer_temp',
      name: '임시 낙서',
      visible: true,
      locked: false,
      isTemporary: true,
      color: '#F59E0B',
      order: 2,
    },
  ];
}

export function getEffectiveNoteLayers(note?: Partial<Note> | null): StrokeLayer[] {
  if (note?.layers && Array.isArray(note.layers) && note.layers.length > 0) {
    return [...note.layers].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }
  return createDefaultStrokeLayers();
}

export function migrateNoteToV2(rawNote: Note): Note {
  if (!rawNote || typeof rawNote !== 'object') return rawNote;
  if (rawNote.schemaVersion === CURRENT_NOTE_SCHEMA_VERSION) {
    return rawNote;
  }

  const migrated: Note = {
    ...rawNote,
    schemaVersion: CURRENT_NOTE_SCHEMA_VERSION,
  };

  if (Array.isArray(rawNote.checklist)) {
    migrated.checklist = rawNote.checklist.map((item) => ({
      ...item,
      assignee: typeof item.assignee === 'string' && item.assignee.trim() ? item.assignee.trim() : item.assignee,
    }));
  }

  if (Array.isArray(rawNote.pdfPages)) {
    migrated.pdfPages = rawNote.pdfPages.map((page, idx) => ({
      ...page,
      pageNumber:
        typeof page.pageNumber === 'number' && Number.isFinite(page.pageNumber)
          ? page.pageNumber
          : idx + 1,
    }));
  }

  return migrated;
}

export function migrateNotesToV2(notes: Note[]): Note[] {
  if (!Array.isArray(notes)) return [];
  return notes.map((n) => migrateNoteToV2(n));
}

export interface MigratedBackupEnvelope<T extends Record<string, any> = Record<string, any>> {
  version: string;
  schemaVersion: number;
  notes: Note[];
  studyPacks?: StudyPack[];
  ocrGlossary?: OcrGlossaryEntry[];
  canvasZones?: CanvasZone[];
  payload: T;
}

export function migrateBackupPayloadToV2<T extends Record<string, any>>(rawPayload: T): T {
  if (!rawPayload || typeof rawPayload !== 'object') return rawPayload;
  const migratedNotes = Array.isArray(rawPayload.notes)
    ? migrateNotesToV2(rawPayload.notes as Note[])
    : [];

  return {
    ...rawPayload,
    version:
      typeof rawPayload.version === 'string' && rawPayload.version.startsWith('2.')
        ? rawPayload.version
        : CURRENT_BACKUP_VERSION,
    schemaVersion: CURRENT_NOTE_SCHEMA_VERSION,
    notes: migratedNotes,
    studyPacks: Array.isArray(rawPayload.studyPacks) ? rawPayload.studyPacks : undefined,
    ocrGlossary: Array.isArray(rawPayload.ocrGlossary) ? rawPayload.ocrGlossary : undefined,
    canvasZones: Array.isArray(rawPayload.canvasZones) ? rawPayload.canvasZones : undefined,
  };
}

export interface DeviceMigrationCheckItem {
  id: string;
  label: string;
  status: 'pass' | 'warn';
  detail: string;
}

export interface DeviceMigrationReport {
  readiness: 'ready' | 'attention_needed';
  activeNoteCount: number;
  pdfNoteCount: number;
  embeddedPdfBinaryCount: number;
  missingPdfBinaryCount: number;
  portableImageCount: number;
  externalImageCount: number;
  portableAudioCount: number;
  externalAudioCount: number;
  studyPackCount: number;
  glossaryCount: number;
  boardCount: number;
  items: DeviceMigrationCheckItem[];
}

function isExternalUri(uri?: string): boolean {
  if (!uri || typeof uri !== 'string') return false;
  const t = uri.trim();
  if (!t || t.startsWith('data:') || t.startsWith('blob:') || /^https?:\/\//i.test(t)) return false;
  return (
    t.startsWith('file://') ||
    t.startsWith('content://') ||
    t.startsWith('ph://') ||
    t.startsWith('/data/user/') ||
    t.startsWith('/var/mobile/') ||
    t.startsWith('/storage/emulated/')
  );
}

/**
 * 189 · 기기 이전 검증 목록 리포트 생성
 */
export function buildDeviceMigrationReport(
  notes: Note[],
  boards: Board[] = [],
  pdfBinaries: Record<string, { base64?: string; byteLength?: number }> = {},
  studyPacks: StudyPack[] = [],
  ocrGlossary: OcrGlossaryEntry[] = []
): DeviceMigrationReport {
  const safeNotes = (Array.isArray(notes) ? notes : []).filter((n) => n && !n.isDeleted);
  const pdfNotes = safeNotes.filter(
    (n) => n.noteType === 'pdf' || (Array.isArray(n.pdfPages) && n.pdfPages.length > 0)
  );

  const referencedDocIds = new Set<string>();
  const missingDocIds = new Set<string>();
  let portableImageCount = 0;
  let externalImageCount = 0;
  let portableAudioCount = 0;
  let externalAudioCount = 0;

  for (const note of safeNotes) {
    for (const p of note.pdfPages || []) {
      if (p?.sourceDocId) {
        referencedDocIds.add(p.sourceDocId);
        const hasBin = Boolean(pdfBinaries[p.sourceDocId]?.base64);
        if (!hasBin && !p.renderedImageUri) {
          missingDocIds.add(p.sourceDocId);
        }
      }
    }
    for (const img of note.images || []) {
      const anyImg = img as any;
      if (isExternalUri(img?.uri) && !anyImg?.dataUri && !anyImg?.base64) {
        externalImageCount++;
      } else if (img?.uri) {
        portableImageCount++;
      }
    }
    for (const aud of note.audioNotes || []) {
      const anyAud = aud as any;
      if (isExternalUri(aud?.uri) && !anyAud?.dataUri && !anyAud?.base64) {
        externalAudioCount++;
      } else if (aud?.uri) {
        portableAudioCount++;
      }
    }
  }

  const items: DeviceMigrationCheckItem[] = [
    {
      id: 'chk_schema',
      label: '노트 · 스키마 버전 호환',
      status: 'pass',
      detail: `활성 노트 ${safeNotes.length}건 · 보드 ${boards.length}개 (Schema v${CURRENT_NOTE_SCHEMA_VERSION} 준비)`,
    },
    {
      id: 'chk_pdf_bin',
      label: 'PDF 원본 파일 포함 여부',
      status: missingDocIds.size === 0 ? 'pass' : 'warn',
      detail:
        missingDocIds.size === 0
          ? `PDF ${pdfNotes.length}권 · 원본 바이너리 ${Object.keys(pdfBinaries).length}건 검증 완료`
          : `원본 바이너리 누락 ${missingDocIds.size}건 (새 기기에서 고해상도 재렌더링 제한 가능)`,
    },
    {
      id: 'chk_images',
      label: '이미지 첨부 휴대성',
      status: externalImageCount === 0 ? 'pass' : 'warn',
      detail:
        externalImageCount === 0
          ? `휴대용 인라인 이미지 ${portableImageCount}장 포함`
          : `기기 내부 경로 이미지 ${externalImageCount}장 (휴대용 변환 권장)`,
    },
    {
      id: 'chk_audio',
      label: '음성 녹음 파일 휴대성',
      status: externalAudioCount === 0 ? 'pass' : 'warn',
      detail:
        externalAudioCount === 0
          ? `휴대용 음성 녹음 ${portableAudioCount}건 포함`
          : `기기 내부 경로 음성 ${externalAudioCount}건 (새 기기에서 재생 불가 위험)`,
    },
    {
      id: 'chk_packs_glossary',
      label: '시험 범위 묶음 · OCR 용어집',
      status: 'pass',
      detail: `학습 묶음 ${studyPacks.length}개 · OCR 용어집 ${ocrGlossary.length}개 포함`,
    },
  ];

  const readiness = items.some((i) => i.status === 'warn') ? 'attention_needed' : 'ready';

  return {
    readiness,
    activeNoteCount: safeNotes.length,
    pdfNoteCount: pdfNotes.length,
    embeddedPdfBinaryCount: Object.keys(pdfBinaries).length,
    missingPdfBinaryCount: missingDocIds.size,
    portableImageCount,
    externalImageCount,
    portableAudioCount,
    externalAudioCount,
    studyPackCount: studyPacks.length,
    glossaryCount: ocrGlossary.length,
    boardCount: boards.length,
    items,
  };
}
