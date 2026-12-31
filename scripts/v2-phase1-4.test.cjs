/**
 * Phase 1–4 Automated Verification Suite (101–200 + 5 Priority Scenarios)
 * Executed via Node with TypeScript and React Native stubs.
 */
const assert = require('assert');
const Module = require('module');
const fs = require('node:fs');
const ts = require('typescript');
global.__DEV__ = false;

require.extensions['.ts'] = (module, filename) => {
  const source = fs.readFileSync(filename, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
    fileName: filename,
  });
  module._compile(outputText, filename);
};

const storageMap = new Map();
const AsyncStorageStub = {
  getItem: async (k) => (storageMap.has(k) ? storageMap.get(k) : null),
  setItem: async (k, v) => {
    storageMap.set(k, String(v));
  },
  removeItem: async (k) => {
    storageMap.delete(k);
  },
  multiGet: async (keys) => keys.map((k) => [k, storageMap.has(k) ? storageMap.get(k) : null]),
  multiSet: async (pairs) => {
    for (const [k, v] of pairs) storageMap.set(k, String(v));
  },
  multiRemove: async (keys) => {
    for (const k of keys) storageMap.delete(k);
  },
  getAllKeys: async () => Array.from(storageMap.keys()),
  clear: async () => {
    storageMap.clear();
  },
};

const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === '@react-native-async-storage/async-storage') {
    return { __esModule: true, default: AsyncStorageStub };
  }
  if (request === 'react-native') {
    return { Platform: { OS: 'web' } };
  }
  if (request === 'expo-sharing') {
    return { isAvailableAsync: async () => false };
  }
  if (request === 'expo-modules-core' || request.startsWith('expo-')) {
    return {
      EventEmitter: class {},
      requireNativeModule: () => ({}),
      requireOptionalNativeModule: () => null,
      NativeModulesProxy: {},
      Platform: { OS: 'web' },
    };
  }
  return origLoad.apply(this, arguments);
};

async function runPhase1Tests() {
  const {
    migrateNoteToV2,
    migrateBackupPayloadToV2,
    buildDeviceMigrationReport,
    CURRENT_NOTE_SCHEMA_VERSION,
  } = require('../src/utils/schemaMigration');
  const {
    areNotesEquivalentForBackup,
    validateBackupPayload,
  } = require('../src/utils/backupInspector');
  const {
    compareBackupPayloads,
    listBackupNoteRestoreCandidates,
  } = require('../src/utils/backupDiff');
  const {
    reuseOrRegisterSharedPdfBinary,
    registerPdfBinary,
    getPdfBinary,
    pruneUnreferencedPdfBinaries,
  } = require('../src/utils/pdfEngine');
  const { useNoteStore } = require('../src/store/useNoteStore');

  let passed = 0;
  function check(name, fn) {
    return Promise.resolve()
      .then(fn)
      .then(() => {
        passed++;
        console.log(`  PASS: ${name}`);
      });
  }

  await check('1. v1->v2 migration preserves canonical backup equality', () => {
    const v1Note = {
      id: 'n_v1_1',
      title: 'v1 메모',
      content: '내용',
      boardId: 'study',
      color: 'yellow',
      tags: ['math'],
      checklist: [{ id: 'c1', text: '할 일', completed: false }],
      isPinned: false,
      decoStyle: 'tape',
      zIndex: 1,
      canvasX: 40,
      canvasY: 40,
      rotation: 0,
      createdAt: 1000,
      updatedAt: 2000,
    };
    const v2Note = migrateNoteToV2(v1Note);
    assert.strictEqual(v2Note.schemaVersion, CURRENT_NOTE_SCHEMA_VERSION);
    assert.strictEqual(areNotesEquivalentForBackup(v1Note, v2Note), true);

    const payload = migrateBackupPayloadToV2({ version: '1.0.0', notes: [v1Note] });
    assert.strictEqual(payload.version, '2.0.0');
    assert.strictEqual(payload.schemaVersion, 2);
  });

  await check('2. Scenario 188 - shared PDF binary deduplication & safe prune', async () => {
    const sampleBytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52, 10, 1, 2, 3, 4]);
    const first = await reuseOrRegisterSharedPdfBinary(sampleBytes, 'pdf_shared_a');
    assert.strictEqual(first.reused, false);
    assert.strictEqual(first.sourceDocId, 'pdf_shared_a');

    const second = await reuseOrRegisterSharedPdfBinary(new Uint8Array(sampleBytes));
    assert.strictEqual(second.reused, true);
    assert.strictEqual(second.sourceDocId, 'pdf_shared_a');

    const noteA = { id: 'na', pdfPages: [{ id: 'p1', pageNumber: 1, title: 'p1', content: '', sourceDocId: 'pdf_shared_a' }] };
    const noteB = { id: 'nb', pdfPages: [{ id: 'p1', pageNumber: 1, title: 'p1', content: '', sourceDocId: 'pdf_shared_a' }] };
    // Deleting noteA must NOT prune binary because noteB still references it
    const prunedWithB = pruneUnreferencedPdfBinaries([noteB], ['pdf_shared_a']);
    assert.deepStrictEqual(prunedWithB, []);
    assert.ok(getPdfBinary('pdf_shared_a'));

    // Deleting both prunes cleanly
    const prunedAll = pruneUnreferencedPdfBinaries([], ['pdf_shared_a']);
    assert.deepStrictEqual(prunedAll, ['pdf_shared_a']);
    assert.strictEqual(getPdfBinary('pdf_shared_a'), null);
  });

  await check('3. Scenario 186 - restore single deleted PDF from older backup keeping newer notes', async () => {
    const pdfBytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55, 10, 65, 66, 67, 68]);
    const pdfBase64 = Buffer.from(pdfBytes).toString('base64');
    registerPdfBinary('doc_old_pdf_186', pdfBytes);

    const oldDeletedPdfNote = {
      id: 'note_pdf_old_186',
      noteType: 'pdf',
      title: '작년 운영체제 기출.pdf',
      pdfName: 'os_exam.pdf',
      content: 'PDF 본문 요약',
      boardId: 'all',
      color: 'sky',
      tags: ['OS'],
      isPinned: false,
      decoStyle: 'minimal',
      zIndex: 1,
      canvasX: 40,
      canvasY: 40,
      rotation: 0,
      images: [
        {
          id: 'img_186',
          uri: 'data:image/png;base64,iVBORw0KGgo=',
          size: 'medium',
          placement: 'inline',
        },
      ],
      strokes: [
        {
          id: 'stk_186',
          tool: 'pen',
          color: '#EF4444',
          strokeWidth: 3,
          points: [{ x: 10, y: 10 }, { x: 80, y: 40 }],
          pageIndex: 0,
        },
      ],
      pdfComments: [
        {
          id: 'cmt_186',
          pageIndex: 0,
          x: 120,
          y: 150,
          resolved: false,
          createdAt: 1000,
          messages: [{ id: 'm1', author: '나', text: '중요 공식 확인', createdAt: 1000 }],
        },
      ],
      pdfPages: [
        {
          id: 'pg_186_1',
          pageNumber: 1,
          title: 'Page 1',
          content: '세마포어와 뮤텍스 차이',
          sourceDocId: 'doc_old_pdf_186',
          sourcePageNumber: 1,
        },
      ],
      createdAt: 1000,
      updatedAt: 2000,
    };

    const olderBackupJson = JSON.stringify({
      version: '2.0.0',
      schemaVersion: 2,
      exportedAt: 5000,
      notes: [oldDeletedPdfNote],
      pdfBinaries: {
        doc_old_pdf_186: {
          base64: pdfBase64,
          byteLength: pdfBytes.byteLength,
        },
      },
    });

    // Clear PDF binary registry to simulate it was wiped after note deletion
    pruneUnreferencedPdfBinaries([], ['doc_old_pdf_186']);
    assert.strictEqual(getPdfBinary('doc_old_pdf_186'), null);

    // Current workspace has a brand-new note created AFTER that backup, and oldDeletedPdfNote was deleted
    const newerNote = {
      id: 'note_new_today',
      title: '오늘 작성한 최신 회의록',
      content: '새 메모 내용은 절대 사라지면 안됨',
      boardId: 'all',
      color: 'mint',
      tags: ['work'],
      isPinned: true,
      decoStyle: 'tape',
      zIndex: 2,
      canvasX: 100,
      canvasY: 100,
      rotation: 0,
      createdAt: 9000,
      updatedAt: 9500,
    };

    useNoteStore.setState({
      notes: [newerNote],
      boards: [{ id: 'all', name: '전체 메모', icon: '📋', isDefault: true }],
      flashcards: [],
    });

    // Check 185 diff + 186 candidate detection
    const diff = compareBackupPayloads(olderBackupJson, useNoteStore.getState().notes);
    assert.strictEqual(diff.ok, true);
    assert.strictEqual(diff.removed.length, 1);
    assert.strictEqual(diff.removed[0].id, 'note_pdf_old_186');
    assert.strictEqual(diff.added.length, 1);
    assert.strictEqual(diff.added[0].id, 'note_new_today');

    const candList = listBackupNoteRestoreCandidates(
      olderBackupJson,
      useNoteStore.getState().notes,
      useNoteStore.getState().boards
    );
    assert.strictEqual(candList.ok, true);
    assert.strictEqual(candList.candidates[0].statusInCurrent, 'missing_in_current');

    // Execute 1-document restore ONLY
    const res = await useNoteStore
      .getState()
      .restoreSingleNoteFromBackup(olderBackupJson, 'note_pdf_old_186');
    assert.strictEqual(res.ok, true);

    const afterNotes = useNoteStore.getState().notes;
    assert.strictEqual(afterNotes.length, 2);
    const restoredPdf = afterNotes.find((n) => n.id === 'note_pdf_old_186');
    const preservedNew = afterNotes.find((n) => n.id === 'note_new_today');
    assert.ok(restoredPdf, 'Deleted PDF note restored');
    assert.ok(preservedNew, 'Newer note preserved');
    assert.strictEqual(preservedNew.content, '새 메모 내용은 절대 사라지면 안됨');
    assert.strictEqual(restoredPdf.strokes.length, 1);
    assert.strictEqual(restoredPdf.pdfComments.length, 1);
    assert.strictEqual(restoredPdf.images.length, 1);
    assert.ok(getPdfBinary('doc_old_pdf_186'), 'Referenced PDF binary restored cleanly');
  });

  await check('4. Scenario 187 & 189 - deleted board trash restore prompt + migration checklist', () => {
    useNoteStore.setState({
      boards: [
        { id: 'all', name: '전체 메모', icon: '📋', isDefault: true },
        { id: 'target_study', name: '재배치 보드', icon: '📚' },
      ],
      notes: [
        {
          id: 'trashed_orphaned',
          title: '삭제된 보드 메모',
          content: '본문',
          boardId: 'deleted_board_xyz',
          color: 'yellow',
          tags: [],
          isPinned: false,
          decoStyle: 'tape',
          zIndex: 1,
          canvasX: 40,
          canvasY: 40,
          rotation: 0,
          isDeleted: true,
          deletedAt: 1000,
          createdAt: 900,
          updatedAt: 1000,
        },
      ],
    });

    const firstAttempt = useNoteStore.getState().restoreNoteToBoard('trashed_orphaned');
    assert.strictEqual(firstAttempt.ok, false);
    assert.strictEqual(firstAttempt.needsBoardSelection, true);

    const secondAttempt = useNoteStore
      .getState()
      .restoreNoteToBoard('trashed_orphaned', 'target_study');
    assert.strictEqual(secondAttempt.ok, true);
    assert.strictEqual(secondAttempt.restoredBoardId, 'target_study');
    const restoredNote = useNoteStore.getState().notes.find((n) => n.id === 'trashed_orphaned');
    assert.strictEqual(restoredNote.isDeleted, false);
    assert.strictEqual(restoredNote.boardId, 'target_study');

    const report = buildDeviceMigrationReport(
      useNoteStore.getState().notes,
      useNoteStore.getState().boards,
      {},
      [],
      []
    );
    assert.strictEqual(report.readiness, 'ready');
    assert.strictEqual(report.activeNoteCount, 1);
  });

  console.log(`\nPhase 1 checks completed: ${passed}/4 passed`);
}

async function runPhase2Tests() {
  const {
    computeRevisionPageMapping,
    migrateAnnotationsToRevisedPdf,
  } = require('../src/utils/pdfRevisionMigration');
  const {
    buildExportedPdfBytes,
    PDFDocument,
    registerPdfBinary,
  } = require('../src/utils/pdfEngine');
  const {
    computeEffectivePageGeometry,
    computeAngleDegBetweenPoints,
    snapPointToGridOrGuide,
  } = require('../src/utils/pdfMarginExport');
  const { getEffectiveNoteLayers } = require('../src/utils/schemaMigration');

  let passed = 0;
  function check(name, fn) {
    return Promise.resolve()
      .then(fn)
      .then(() => {
        passed++;
        console.log(`  PASS: ${name}`);
      });
  }

  await check('5. Scenario 121 & 122 - revision mapping across added + reordered pages + manual re-link', () => {
    const oldPages = [
      { id: 'op1', pageNumber: 1, title: '1장 운영체제 개요', content: '프로세스 스레드 컨텍스트 스위칭 스케줄링 핵심' },
      { id: 'op2', pageNumber: 2, title: '2장 동기화와 교착상태', content: '뮤텍스 세마포어 모니터 식사하는 철학자 교착상태 조건' },
      { id: 'op3', pageNumber: 3, title: '3장 메모리 관리', content: '페이징 세그멘테이션 가상메모리 TLB 페이지 폴트' },
      { id: 'op4', pageNumber: 4, title: '부록 시험 팁', content: '모호한 짧은 문장' },
    ];
    // Revised PDF: 2 brand new pages inserted, page 3 moved before page 2, page 4 completely rewritten (low confidence!)
    const newPages = [
      { id: 'np1', pageNumber: 1, title: '신규 표지', content: '2026 가을학기 강의계획 공지사항 평가기준 출석' },
      { id: 'np2', pageNumber: 2, title: '1장 운영체제 개요', content: '프로세스 스레드 컨텍스트 스위칭 스케줄링 핵심 최신화' },
      { id: 'np3', pageNumber: 3, title: '3장 메모리 관리', content: '페이징 세그멘테이션 가상메모리 TLB 페이지 폴트 심화' },
      { id: 'np4', pageNumber: 4, title: '2장 동기화와 교착상태', content: '뮤텍스 세마포어 모니터 식사하는 철학자 교착상태 조건' },
      { id: 'np5', pageNumber: 5, title: '신규 연습문제 모음', content: '중간고사 기출 변형 문제 10선' },
      { id: 'np6', pageNumber: 6, title: '전체 총정리 요약', content: '전혀 다른 결론과 새 도표 정리' },
    ];

    const plan = computeRevisionPageMapping(oldPages, newPages);
    const mapBySrc = new Map(plan.mappings.map((m) => [m.sourcePageNumber, m]));
    assert.strictEqual(mapBySrc.get(1).targetPageNumber, 2, 'Old P.1 matches Revised P.2');
    assert.strictEqual(mapBySrc.get(2).targetPageNumber, 4, 'Old P.2 moved to Revised P.4');
    assert.strictEqual(mapBySrc.get(3).targetPageNumber, 3, 'Old P.3 matches Revised P.3');
    assert.strictEqual(mapBySrc.get(2).status, 'moved');
    assert.ok(plan.addedTargetPages.includes(1) && plan.addedTargetPages.includes(5));

    const sourceNote = {
      id: 'note_rev_old',
      title: '강의안_v1.pdf',
      strokes: [
        { id: 's_p1', tool: 'pen', color: '#1E293B', strokeWidth: 2, points: [{ x: 20, y: 30 }], pageIndex: 1 },
        { id: 's_p2', tool: 'highlighter', color: '#FACC15', strokeWidth: 20, points: [{ x: 40, y: 50 }], pageIndex: 2 },
        { id: 's_p4', tool: 'pen', color: '#DC2626', strokeWidth: 3, points: [{ x: 60, y: 70 }], pageIndex: 4 },
      ],
      textBoxes: [{ id: 'tb_p3', x: 50, y: 90, text: 'TLB 히트율 중요', fontSize: 16, color: '#000', backgroundColor: 'transparent', pageIndex: 3 }],
      pdfComments: [{ id: 'cm_p2', pageIndex: 2, x: 100, y: 120, resolved: false, createdAt: 1000, messages: [{ id: 'm1', author: '나', text: '데드락 4조건', createdAt: 1000 }] }],
    };

    // Auto-migrate + manually re-link old P.4 -> revised P.6
    const migrated = migrateAnnotationsToRevisedPdf({
      sourceNote,
      oldPages,
      newPages,
      manualOverrides: { 4: 6 },
    });
    assert.strictEqual(migrated.record.migratedCount, 5);
    assert.strictEqual(migrated.strokes.find((s) => s.id.endsWith('s_p1')).pageIndex, 2);
    assert.strictEqual(migrated.strokes.find((s) => s.id.endsWith('s_p2')).pageIndex, 4);
    assert.strictEqual(migrated.strokes.find((s) => s.id.endsWith('s_p4')).pageIndex, 6);
    assert.strictEqual(migrated.textBoxes[0].pageIndex, 3);
    assert.strictEqual(migrated.pdfComments[0].pageIndex, 4);
    const p4Map = migrated.record.mappings.find((m) => m.sourcePageNumber === 4);
    assert.strictEqual(p4Map.confidence, 'manual');
    assert.strictEqual(p4Map.manuallyLinked, true);
  });

  await check('6. Scenario 127 - extendable PDF right/bottom margins preserved in geometry & exported .pdf', async () => {
    // Build a real vector 1-page PDF in memory and register binary
    const srcDoc = await PDFDocument.create();
    const p = srcDoc.addPage([595, 842]);
    p.drawText('Original Slide Content 127', { x: 40, y: 780, size: 18 });
    const srcBytes = await srcDoc.save();
    const docId = 'doc_margin_test_127';
    registerPdfBinary(docId, srcBytes);

    const margins = {
      1: { rightExtraPx: 240, bottomExtraPx: 180, backgroundPattern: 'lined' },
    };
    const geo = computeEffectivePageGeometry(720, 1018, 1, margins, null);
    assert.strictEqual(geo.totalWidth, 960);
    assert.strictEqual(geo.totalHeight, 1198);

    // Write a stroke inside the RIGHT extended margin (x = 820 > 720)
    const exportedBytes = await buildExportedPdfBytes({
      title: 'MarginExportTest.pdf',
      totalPages: 1,
      pageWidth: 720,
      pageHeight: 1018,
      isPdfMode: true,
      isNightMode: false,
      defaultTemplate: 'blank',
      pageTemplates: {},
      pageRotations: {},
      pageMargins: margins,
      pdfPages: [
        {
          id: 'mpg1',
          pageNumber: 1,
          title: 'Slide 1',
          content: 'Original Slide Content 127',
          sourceDocId: docId,
          sourcePageNumber: 1,
        },
      ],
      strokes: [
        {
          id: 'stk_margin_right',
          tool: 'pen',
          color: '#2563EB',
          width: 3,
          points: [{ x: 800, y: 120 }, { x: 910, y: 240 }],
          pageIndex: 1,
          layerId: 'layer_annotation',
        },
      ],
      textBoxes: [],
      stamps: [],
      redactions: [],
    });

    const outDoc = await PDFDocument.load(exportedBytes);
    assert.strictEqual(outDoc.getPageCount(), 1);
    const outPage = outDoc.getPage(0);
    const outSize = outPage.getSize();
    // Width grew proportionally from 595 by (960/720) ~ 793.33, height from 842 by (1198/1018) ~ 990.88
    assert.ok(outSize.width > 785 && outSize.width < 805, `Expanded PDF width=${outSize.width}`);
    assert.ok(outSize.height > 980 && outSize.height < 1005, `Expanded PDF height=${outSize.height}`);
  });

  await check('7. Layers 111-113 + Angle/Snap 115-116', () => {
    const layers = getEffectiveNoteLayers(null);
    assert.strictEqual(layers.length, 3);
    assert.ok(layers.some((l) => l.isTemporary === true));
    assert.strictEqual(computeAngleDegBetweenPoints({ x: 0, y: 0 }, { x: 100, y: 100 }), 45);
    const snapped = snapPointToGridOrGuide(103, 98, 'strong', [100], [100]);
    assert.strictEqual(snapped.x, 100);
    assert.strictEqual(snapped.y, 100);
    assert.strictEqual(snapped.snappedX, true);
  });

  console.log(`\nPhase 2 checks completed: ${passed}/3 passed`);
}

async function runPhase3Tests() {
  const { useNoteStore } = require('../src/store/useNoteStore');
  const {
    listPreviousMeetingAgendaCandidates,
    carryOverOpenAgendaItems,
    collectOpenTasksByAssignee,
    collectUndatedOpenTasks,
    extractWikiLinkTitles,
    findWikiBacklinksForNote,
    createDecisionHistoryEntry,
    expandQuickSnippetTrigger,
    extractDocumentOutlineHeadings,
    convertTsvOrCsvToMarkdownTable,
    applyScopedFindReplace,
  } = require('../src/utils/knowledgeWorkflow');
  const {
    buildStudyPackSequence,
    advanceStudyPackStep,
    computeStudyPackProgress,
    computeChapterProgressStats,
    summarizeErrorCauseDistribution,
  } = require('../src/utils/studyPackEngine');

  let passed = 0;
  function check(name, fn) {
    return Promise.resolve()
      .then(fn)
      .then(() => {
        passed++;
        console.log(`  PASS: ${name}`);
      });
  }

  await check('8. Scenario 163 & 164/165 - carry over ONLY open agenda items with assignee, dueDate, and source link', () => {
    const prevMeeting = {
      id: 'mtg_prev_1',
      title: '주간 스프린트 회의 #12',
      content: '회의 결정 요약',
      boardId: 'work',
      color: 'mint',
      tags: ['회의'],
      isPinned: false,
      decoStyle: 'tape',
      zIndex: 1,
      canvasX: 40,
      canvasY: 40,
      rotation: 0,
      checklist: [
        { id: 'c_done_1', text: 'API 스펙 배포 완료', completed: true, assignee: '김민수', dueDate: '2026-11-28' },
        { id: 'c_open_1', text: '결제 타임아웃 재시도 패치', completed: false, assignee: '이영희', dueDate: '2026-12-08', priority: 'high' },
        { id: 'c_open_2', text: 'QA 시나리오 검토', completed: false, assignee: '박지훈' },
      ],
      createdAt: 1000,
      updatedAt: 5000,
    };

    const cands = listPreviousMeetingAgendaCandidates([prevMeeting], 'mtg_today');
    assert.strictEqual(cands.length, 1);
    assert.strictEqual(cands[0].openItems.length, 2);
    assert.strictEqual(cands[0].completedSkippedCount, 1);

    const carried = carryOverOpenAgendaItems(prevMeeting, []);
    assert.strictEqual(carried.length, 2);
    assert.ok(carried.every((it) => it.completed === false), 'Only open items carried over');
    assert.strictEqual(carried[0].assignee, '이영희');
    assert.strictEqual(carried[0].dueDate, '2026-12-08');
    assert.strictEqual(carried[0].carriedFromNoteId, 'mtg_prev_1');
    assert.strictEqual(carried[0].carriedFromTitle, '주간 스프린트 회의 #12');
    assert.ok(!carried.some((it) => it.text.includes('API 스펙 배포 완료')));

    const byAssignee = collectOpenTasksByAssignee([prevMeeting]);
    assert.strictEqual(byAssignee.length, 2);
    const undated = collectUndatedOpenTasks([prevMeeting]);
    assert.strictEqual(undated.length, 1);
    assert.strictEqual(undated[0].item.id, 'c_open_2');
  });

  await check('9. Scenario 146 & 141/144 - multi-PDF + error note Study Pack creation & sequential stepping', () => {
    const mkPdf = (id, title, totalPages) => ({
      id,
      noteType: 'pdf',
      title,
      pdfName: `${title}.pdf`,
      content: `${title} 내용`,
      boardId: 'study',
      color: 'paper',
      tags: ['시험'],
      isPinned: false,
      decoStyle: 'minimal',
      zIndex: 1,
      canvasX: 40,
      canvasY: 40,
      rotation: 0,
      pdfPages: Array.from({ length: totalPages }, (_, i) => ({
        id: `${id}_p${i + 1}`,
        pageNumber: i + 1,
        title: `${title} P.${i + 1}`,
        content: `${title} ${i + 1}쪽 핵심 내용`,
      })),
      pdfOutline: [{ id: 'ch1', title: '1장', pageNumber: 1, level: 0 }],
      chapterProgress: { ch1: 'done' },
      createdAt: 1000,
      updatedAt: 2000,
    });

    const pdf1 = mkPdf('pdf_os', '운영체제', 10);
    const pdf2 = mkPdf('pdf_algo', '알고리즘', 8);
    const pdf3 = mkPdf('pdf_db', '데이터베이스', 6);
    const errNote = {
      id: 'note_err_deadlock',
      title: '교착상태 은행원 알고리즘 오답',
      content: '안전 순서 판별 실수 정리 [[운영체제]]',
      errorCategory: 'calculation',
      boardId: 'study',
      color: 'rose',
      tags: ['오답'],
      isPinned: false,
      decoStyle: 'tape',
      zIndex: 2,
      canvasX: 100,
      canvasY: 100,
      rotation: 0,
      createdAt: 3000,
      updatedAt: 3000,
    };

    const allNotes = [pdf1, pdf2, pdf3, errNote];
    useNoteStore.setState({ notes: allNotes, studyPacks: [] });

    const pack = useNoteStore.getState().createStudyPack({
      title: '중간고사 통합 범위',
      items: [
        { kind: 'pdf_range', noteId: 'pdf_os', title: 'OS 프로세스', startPage: 2, endPage: 3 },
        { kind: 'pdf_range', noteId: 'pdf_algo', title: 'DP 핵심', startPage: 5, endPage: 5 },
        { kind: 'pdf_range', noteId: 'pdf_db', title: '트랜잭션', startPage: 4, endPage: 4 },
        { kind: 'note', noteId: 'note_err_deadlock', title: '교착상태 오답' },
      ],
    });

    const steps = buildStudyPackSequence(pack, allNotes);
    assert.strictEqual(steps.length, 5); // OS p2, OS p3, Algo p5, DB p4, ErrNote
    assert.strictEqual(steps[0].note.id, 'pdf_os');
    assert.strictEqual(steps[0].pageNumber, 2);
    assert.strictEqual(steps[2].note.id, 'pdf_algo');
    assert.strictEqual(steps[2].pageNumber, 5);
    assert.strictEqual(steps[4].note.id, 'note_err_deadlock');

    const step1 = advanceStudyPackStep(pack, allNotes, 'next');
    assert.strictEqual(step1.nextCurrentIndex, 1);
    const pack2 = { ...pack, currentIndex: step1.nextCurrentIndex, items: step1.updatedItems };
    const step2 = advanceStudyPackStep(pack2, allNotes, 'next');
    assert.strictEqual(step2.nextCurrentIndex, 2);
    assert.strictEqual(step2.currentStep.note.id, 'pdf_algo');
    // Moving past OS range should mark OS pack item completed
    assert.strictEqual(step2.updatedItems[0].completed, true);

    const prog = computeStudyPackProgress({ ...pack2, currentIndex: 2, items: step2.updatedItems }, allNotes);
    assert.strictEqual(prog.completedItems, 1);
    assert.strictEqual(computeChapterProgressStats(pdf1).percent, 100);
    assert.strictEqual(summarizeErrorCauseDistribution(allNotes)[0].category, 'calculation');
  });

  await check('10. 104-110 & 161/166/167 - quick snippet ;결정, outline, CSV table, scoped replace, wiki backlinks', () => {
    const snip = expandQuickSnippetTrigger('회의 중 ;결정');
    assert.strictEqual(snip.didExpand, true);
    assert.ok(snip.expanded.includes('결정사항:') && snip.expanded.includes('근거:'));

    const outline = extractDocumentOutlineHeadings('# 1장\n본문\n## 1.1 절');
    assert.strictEqual(outline.length, 2);
    assert.strictEqual(outline[1].level, 2);

    const mdTable = convertTsvOrCsvToMarkdownTable('이름\t점수\n철수\t95');
    assert.ok(mdTable.includes('| 이름 | 점수 |') && mdTable.includes('| 철수 | 95 |'));

    const scoped = applyScopedFindReplace({
      content: '첫째 줄 old\n둘째 줄 old',
      findText: 'old',
      replaceText: 'new',
      scope: 'paragraph',
      cursorOffset: 3,
    });
    assert.strictEqual(scoped.nextContent, '첫째 줄 new\n둘째 줄 old');

    const targetNote = { id: 't1', title: '운영체제 핵심' };
    const linkerNote = { id: 'l1', title: '주간 요약', content: '참고: [[운영체제 핵심]] 다시 보기' };
    assert.deepStrictEqual(extractWikiLinkTitles(linkerNote.content), ['운영체제 핵심']);
    assert.strictEqual(findWikiBacklinksForNote(targetNote, [targetNote, linkerNote]).length, 1);

    const dec = createDecisionHistoryEntry({ decision: 'Redis 캐시 도입', rationale: '응답속도 3배 개선' });
    assert.ok(dec.id.startsWith('dec_') && dec.decision === 'Redis 캐시 도입');
  });

  console.log(`\nPhase 3 checks completed: ${passed}/3 passed`);
}

async function runPhase4Tests() {
  const {
    extractOcrTableFromSpans,
    reorderMultiColumnOcrSpans,
    applyOcrGlossaryCorrections,
    filterHeaderFooterLines,
  } = require('../src/utils/pdfOcrEngine');
  const { buildUnifiedSearchMatches } = require('../src/utils/unifiedSearch');
  const {
    applyNonDestructiveImageCrop,
    resetNonDestructiveImageCrop,
    addPinToImage,
    detectShortcutConflicts,
    clampRememberedSidePaneWidth,
  } = require('../src/utils/workspaceErgonomics');
  const { useNoteStore } = require('../src/store/useNoteStore');

  let passed = 0;
  function check(name, fn) {
    return Promise.resolve()
      .then(fn)
      .then(() => {
        passed++;
        console.log(`  PASS: ${name}`);
      });
  }

  await check('11. OCR enhancements (131 table CSV, 132 multi-col, 135 glossary, 136 header/footer filter)', () => {
    const spans = [
      { text: '과목', nx: 0.1, ny: 0.1, nw: 0.1, nh: 0.03 },
      { text: '점수', nx: 0.4, ny: 0.1, nw: 0.1, nh: 0.03 },
      { text: '알고리즘', nx: 0.1, ny: 0.2, nw: 0.15, nh: 0.03 },
      { text: '98', nx: 0.4, ny: 0.2, nw: 0.08, nh: 0.03 },
    ];
    const table = extractOcrTableFromSpans(spans);
    assert.strictEqual(table.rows.length, 2);
    assert.ok(table.csv.includes('과목,점수'));
    assert.ok(table.markdownTable.includes('| 알고리즘 | 98 |'));

    const twoCol = [
      { text: 'Right1', nx: 0.6, ny: 0.1, nw: 0.2, nh: 0.03 },
      { text: 'Left1', nx: 0.1, ny: 0.1, nw: 0.2, nh: 0.03 },
    ];
    const reordered = reorderMultiColumnOcrSpans(twoCol, [1, 0]);
    assert.strictEqual(reordered[0].text, 'Right1');

    const gl = applyOcrGlossaryCorrections('Ocr0pus와 Semaph0re 구조', [
      { wrongPattern: 'Ocr0pus', correctTerm: 'Octopus' },
      { wrongPattern: 'Semaph0re', correctTerm: 'Semaphore' },
    ]);
    assert.strictEqual(gl.replacementsApplied, 2);
    assert.strictEqual(gl.correctedText, 'Octopus와 Semaphore 구조');

    const filtered = filterHeaderFooterLines('Page 3\n본문 핵심\n- 3 -\n기관 기밀 헤더', '기관 기밀');
    assert.strictEqual(filtered, '본문 핵심');
  });

  await check('12. 138/140 Image OCR search + 175/176 Crop & Pins + 194/199 Ergonomics', () => {
    const img = {
      id: 'img_ocr_1',
      uri: 'data:image/png;base64,AA==',
      size: 'medium',
      placement: 'inline',
      ocrText: 'QUANTUM_ENTANGLEMENT_774',
      altText: '양자 얽힘 다이어그램',
    };
    const cropped = applyNonDestructiveImageCrop(img, { nx: 0.1, ny: 0.1, nw: 0.5, nh: 0.5 });
    assert.strictEqual(cropped.cropRect.nw, 0.5);
    const restored = resetNonDestructiveImageCrop(cropped);
    assert.strictEqual(restored.cropRect, undefined);
    const pinned = addPinToImage(cropped, { nx: 0.4, ny: 0.5, label: '수식 포인트' });
    assert.strictEqual(pinned.pins.length, 1);

    const searchNotes = [
      {
        id: 'n_img_srch',
        title: '물리학 필기',
        content: '수업 메모',
        boardId: 'study',
        color: 'sky',
        tags: [],
        isPinned: false,
        decoStyle: 'tape',
        zIndex: 1,
        canvasX: 40,
        canvasY: 40,
        rotation: 0,
        images: [pinned],
        createdAt: 1000,
        updatedAt: 2000,
      },
    ];
    const matches = buildUnifiedSearchMatches(searchNotes, 'QUANTUM_ENTANGLEMENT_774');
    assert.strictEqual(matches.length, 1);
    assert.ok(matches[0].snippet.includes('[이미지 OCR/설명]'));

    useNoteStore.getState().recordRecentSearchQuery('QUANTUM_ENTANGLEMENT_774');
    useNoteStore.getState().updateUiPrefs({ sidePanelWidthPx: clampRememberedSidePaneWidth(420, 1280), reducedMotion: true });
    assert.strictEqual(useNoteStore.getState().uiPrefs.recentSearchQueries[0], 'QUANTUM_ENTANGLEMENT_774');
    assert.strictEqual(useNoteStore.getState().uiPrefs.sidePanelWidthPx, 420);

    const conflicts = detectShortcutConflicts({ search: 'Ctrl+K', command: 'ctrl+k', undo: 'Ctrl+Z' });
    assert.strictEqual(conflicts.length, 1);
    assert.strictEqual(conflicts[0].combo, 'ctrl+k');
  });

  console.log(`\nPhase 4 checks completed: ${passed}/2 passed`);
}

async function runPhase5HardeningTests() {
  const {
    movePdfPageState,
    insertBlankPdfPageState,
    duplicatePdfPageState,
    splitPdfPagesState,
    mergePdfPagesState,
    deletePdfPagesState,
  } = require('../src/utils/pdfPageOrganize');
  const {
    screenClientToLogicalPagePoint,
    rotateScreenDeltaToLogical,
    buildTextSnappedHighlightRects,
  } = require('../src/utils/pdfMarginExport');
  const {
    moveParagraphAtCursor,
    extractInlineMathPreviews,
  } = require('../src/utils/knowledgeWorkflow');
  const {
    registerPdfBinary,
    getPdfBinary,
  } = require('../src/utils/pdfEngine');
  const {
    flushPendingAutoBackup,
    getAutoBackupHistory,
  } = require('../src/utils/autoBackup');
  const { useNoteStore } = require('../src/store/useNoteStore');

  let passed = 0;
  function check(name, fn) {
    return Promise.resolve()
      .then(fn)
      .then(() => {
        passed++;
        console.log(`  PASS: ${name}`);
      });
  }

  await check('13. Organize operations remap pdfPageMargins (keeping key 0 default) & pdfHighlights', () => {
    const baseState = {
      pdfPages: [
        { id: 'p1', pageNumber: 1, title: 'P1', content: 'one' },
        { id: 'p2', pageNumber: 2, title: 'P2', content: 'two' },
        { id: 'p3', pageNumber: 3, title: 'P3', content: 'three' },
      ],
      pageImages: [],
      strokes: [],
      textBoxes: [],
      audioNotes: [],
      pdfStamps: [],
      pdfRedactions: [],
      pdfComments: [],
      pageRotations: { 1: 90 },
      pageTemplates: { 1: 'grid' },
      pdfPageMargins: {
        0: { rightExtraPx: 80, bottomExtraPx: 0 },
        1: { rightExtraPx: 240, bottomExtraPx: 60 },
      },
      pdfHighlights: [
        {
          id: 'hl1',
          pageIndex: 1,
          nx: 0.1,
          ny: 0.2,
          nw: 0.5,
          nh: 0.03,
          color: '#FACC15',
          createdAt: 1000,
        },
      ],
      bookmarkedPages: [1],
      totalPages: 3,
    };

    // Move page 1 -> page 3
    const moved = movePdfPageState(baseState, 1, 3);
    assert.deepStrictEqual(moved.pdfPageMargins[0], { rightExtraPx: 80, bottomExtraPx: 0 });
    assert.strictEqual(moved.pdfPageMargins[1], undefined);
    assert.deepStrictEqual(moved.pdfPageMargins[3], { rightExtraPx: 240, bottomExtraPx: 60 });
    assert.strictEqual(moved.pdfHighlights[0].pageIndex, 3);

    // Insert blank after page 1 -> page 3 shifts to page 4
    const inserted = insertBlankPdfPageState(moved, 1, 'doc.pdf');
    assert.strictEqual(inserted.insertedPageNumber, 2);
    assert.deepStrictEqual(inserted.nextState.pdfPageMargins[4], { rightExtraPx: 240, bottomExtraPx: 60 });
    assert.strictEqual(inserted.nextState.pdfHighlights[0].pageIndex, 4);

    // Duplicate page 4 -> appends copy at page 5 with copied margin & cloned highlight ID
    const duplicated = duplicatePdfPageState(inserted.nextState, 4, 'doc.pdf', true);
    assert.strictEqual(duplicated.duplicatedPageNumber, 5);
    assert.deepStrictEqual(duplicated.nextState.pdfPageMargins[5], { rightExtraPx: 240, bottomExtraPx: 60 });
    assert.strictEqual(duplicated.nextState.pdfHighlights.length, 2);
    const hlOn5 = duplicated.nextState.pdfHighlights.find((h) => h.pageIndex === 5);
    assert.ok(hlOn5 && hlOn5.id !== 'hl1');

    // Delete page 2 (the blank page) -> 4->3, 5->4
    const deleted = deletePdfPagesState(duplicated.nextState, [2]);
    assert.ok(deleted);
    assert.deepStrictEqual(deleted.nextState.pdfPageMargins[3], { rightExtraPx: 240, bottomExtraPx: 60 });
    assert.deepStrictEqual(deleted.nextState.pdfPageMargins[4], { rightExtraPx: 240, bottomExtraPx: 60 });
    assert.strictEqual(deleted.nextState.pdfHighlights.some((h) => h.pageIndex === 3), true);
    assert.strictEqual(deleted.nextState.pdfHighlights.some((h) => h.pageIndex === 4), true);

    // Split page 3 & merge back -> preserves margins & highlights
    const split = splitPdfPagesState(deleted.nextState, [3], false);
    assert.deepStrictEqual(split.extractedState.pdfPageMargins[1], { rightExtraPx: 240, bottomExtraPx: 60 });
    assert.strictEqual(split.extractedState.pdfHighlights[0].pageIndex, 1);

    const merged = mergePdfPagesState(
      baseState,
      [{ id: 'inc1', pageNumber: 1, title: 'Inc', content: 'inc' }],
      {
        id: 'src_n',
        title: 'src',
        content: '',
        color: 'paper',
        tags: [],
        isPinned: false,
        decoStyle: 'minimal',
        zIndex: 1,
        canvasX: 0,
        canvasY: 0,
        rotation: 0,
        createdAt: 1,
        updatedAt: 1,
        pdfPageMargins: { 1: { rightExtraPx: 180, bottomExtraPx: 0 } },
        pdfHighlights: [
          { id: 'src_hl', pageIndex: 1, nx: 0.2, ny: 0.3, nw: 0.4, nh: 0.04, color: '#86EFAC', createdAt: 2 },
        ],
      },
      'prepend',
      1
    );
    assert.deepStrictEqual(merged.nextState.pdfPageMargins[1], { rightExtraPx: 180, bottomExtraPx: 0 });
    assert.deepStrictEqual(merged.nextState.pdfPageMargins[2], { rightExtraPx: 240, bottomExtraPx: 60 });
    assert.strictEqual(merged.nextState.pdfHighlights.some((h) => h.pageIndex === 1 && h.color === '#86EFAC'), true);
    assert.strictEqual(merged.nextState.pdfHighlights.some((h) => h.pageIndex === 2 && h.id === 'hl1'), true);
  });

  await check('14. Rotated pointer math + Multi-line/Multi-column text highlight snap (126/130)', () => {
    // 800x600 page rotated 90deg CW and zoomed 2x has AABB width=1200, height=1600
    const pt90 = screenClientToLogicalPagePoint({
      clientX: 100 + 1200, // visual right edge -> originally top (y=0) center (x=400)
      clientY: 50 + 800,
      rect: { left: 100, top: 50, width: 1200, height: 1600 },
      zoomLevel: 2,
      rotationDeg: 90,
      logicalWidth: 800,
      logicalHeight: 600,
    });
    assert.ok(Math.abs(pt90.x - 400) < 0.01 && Math.abs(pt90.y - 0) < 0.01);

    const delta180 = rotateScreenDeltaToLogical(20, -40, 2, 180);
    assert.ok(Math.abs(delta180.dx - -10) < 0.01 && Math.abs(delta180.dy - 20) < 0.01);

    const spans = [
      { text: 'First', nx: 0.1, ny: 0.1, nw: 0.1, nh: 0.03 },
      { text: 'line', nx: 0.22, ny: 0.1, nw: 0.08, nh: 0.03 },
      { text: 'RightCol', nx: 0.72, ny: 0.1, nw: 0.15, nh: 0.03 },
      { text: 'Second', nx: 0.1, ny: 0.18, nw: 0.12, nh: 0.03 },
    ];
    const rects = buildTextSnappedHighlightRects({
      pageIndex: 1,
      selectionRect: { x: 50, y: 80, width: 620, height: 150 },
      pageWidth: 720,
      pageHeight: 1018,
      textItems: spans,
      color: '#FACC15',
    });
    // Expect 3 highlight rects: line1 left ("First line"), line1 right ("RightCol"), line2 ("Second")
    assert.strictEqual(rects.length, 3);
    assert.ok(rects[0].text.includes('First') && rects[0].text.includes('line'));
    assert.strictEqual(rects[1].text, 'RightCol');
    assert.strictEqual(rects[2].text, 'Second');
  });

  await check('15. Store v2 completeness: exportAllData, selective importAllData, emptyTrash prune, syncFromStorage, autoBackup, resetToMockData', async () => {
    storageMap.clear();
    const trashBytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52, 10, 99, 98, 97]);
    const keepBytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52, 10, 11, 22, 33]);
    registerPdfBinary('doc_trash_only', trashBytes);
    registerPdfBinary('doc_keep_alive', keepBytes);

    useNoteStore.setState({
      autoBackupEnabled: true,
      boards: [
        { id: 'all', name: '전체', icon: '📋', isDefault: true },
        { id: 'study', name: '학습', icon: '📚' },
        { id: 'work', name: '업무', icon: '💼' },
      ],
      notes: [
        {
          id: 'trashed_pdf',
          title: '삭제될 PDF',
          content: '',
          boardId: 'study',
          color: 'paper',
          tags: [],
          isPinned: false,
          isDeleted: true,
          decoStyle: 'minimal',
          zIndex: 1,
          canvasX: 10,
          canvasY: 10,
          rotation: 0,
          pdfPages: [{ id: 'tp1', pageNumber: 1, title: 'T', content: '', sourceDocId: 'doc_trash_only' }],
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: 'kept_pdf',
          title: '유지될 PDF',
          content: 'Keep',
          boardId: 'work',
          color: 'paper',
          tags: [],
          isPinned: false,
          isDeleted: false,
          decoStyle: 'minimal',
          zIndex: 2,
          canvasX: 20,
          canvasY: 20,
          rotation: 0,
          pdfPages: [{ id: 'kp1', pageNumber: 1, title: 'K', content: '', sourceDocId: 'doc_keep_alive' }],
          createdAt: 2,
          updatedAt: 2,
        },
      ],
      studyPacks: [
        { id: 'sp_1', title: '중간고사', boardId: 'study', items: [], currentIndex: 0, createdAt: 1, updatedAt: 1 },
      ],
      ocrGlossary: [{ id: 'og_1', wrongPattern: 'rnath', correctTerm: 'math' }],
      canvasZones: [
        { id: 'cz_1', boardId: 'study', name: '핵심 구역', x: 50, y: 50, width: 400, height: 300, createdAt: 1 },
      ],
    });

    // Empty trash must prune doc_trash_only ONLY after persistNotes succeeds, while preserving doc_keep_alive
    useNoteStore.getState().emptyTrash();
    await new Promise((r) => setTimeout(r, 40));
    assert.strictEqual(getPdfBinary('doc_trash_only'), null);
    assert.ok(getPdfBinary('doc_keep_alive'));

    // AutoBackup lazy evaluation + flush produces schemaVersion 2 & v2 metadata
    await flushPendingAutoBackup();
    const history = await getAutoBackupHistory();
    assert.ok(history.length > 0);
    const snapParsed = JSON.parse(history[0].data);
    assert.strictEqual(snapParsed.schemaVersion, 2);
    assert.strictEqual(snapParsed.studyPacks.length, 1);
    assert.strictEqual(snapParsed.ocrGlossary.length, 1);
    assert.strictEqual(snapParsed.canvasZones.length, 1);

    // exportAllData includes schemaVersion 2 & v2 metadata
    const exportedJson = useNoteStore.getState().exportAllData();
    const exportedObj = JSON.parse(exportedJson);
    assert.strictEqual(exportedObj.schemaVersion, 2);
    assert.strictEqual(exportedObj.studyPacks.length, 1);
    assert.strictEqual(exportedObj.ocrGlossary[0].correctTerm, 'math');
    assert.strictEqual(exportedObj.canvasZones[0].name, '핵심 구역');

    // Selective importAllData with selectedNoteIds + targetBoardMap keeping existing notes
    const importCandidatePayload = JSON.stringify({
      version: '1.0.0',
      notes: [
        {
          id: 'imported_one',
          title: '선택 가져온 메모',
          content: '선택 복원',
          boardId: 'old_board',
          color: 'mint',
          tags: [],
          isPinned: false,
          decoStyle: 'tape',
          zIndex: 1,
          canvasX: 10,
          canvasY: 10,
          rotation: 0,
          createdAt: 10,
          updatedAt: 20,
        },
        {
          id: 'skipped_two',
          title: '제외될 메모',
          content: 'X',
          boardId: 'old_board',
          color: 'yellow',
          tags: [],
          isPinned: false,
          decoStyle: 'tape',
          zIndex: 1,
          canvasX: 10,
          canvasY: 10,
          rotation: 0,
          createdAt: 10,
          updatedAt: 20,
        },
      ],
    });
    const impOk = await useNoteStore.getState().importAllData(importCandidatePayload, {
      selectedNoteIds: ['imported_one'],
      mergeSelectedNotesOnly: true,
      targetBoardMap: { imported_one: 'work' },
    });
    assert.strictEqual(impOk, true);
    const notesAfterSel = useNoteStore.getState().notes;
    assert.ok(notesAfterSel.some((n) => n.id === 'kept_pdf'));
    const restoredSel = notesAfterSel.find((n) => n.id === 'imported_one');
    assert.ok(restoredSel);
    assert.strictEqual(restoredSel.boardId, 'work');
    assert.strictEqual(restoredSel.schemaVersion, 2);
    assert.strictEqual(notesAfterSel.some((n) => n.id === 'skipped_two'), false);

    // syncFromStorage reads v2 keys cleanly
    await AsyncStorageStub.setItem(
      '@stickycraft_ui_prefs_v2',
      JSON.stringify({ sidePanelWidthPx: 440, reducedMotion: true })
    );
    await AsyncStorageStub.setItem(
      '@stickycraft_canvas_zones_v2',
      JSON.stringify([{ id: 'cz_sync', boardId: 'all', name: '동기화 구역', x: 10, y: 10, width: 300, height: 200, createdAt: 1 }])
    );
    await useNoteStore.getState().syncFromStorage();
    assert.strictEqual(useNoteStore.getState().uiPrefs.sidePanelWidthPx, 440);
    assert.strictEqual(useNoteStore.getState().canvasZones[0].id, 'cz_sync');

    // resetToMockData clears v2 state
    await useNoteStore.getState().resetToMockData();
    assert.deepStrictEqual(useNoteStore.getState().studyPacks, []);
    assert.deepStrictEqual(useNoteStore.getState().ocrGlossary, []);
    assert.deepStrictEqual(useNoteStore.getState().canvasZones, []);
  });

  await check('16. Long-form text paragraph reorder (105) & inline math preview (109)', () => {
    const sample = '첫째 문단\n둘째 문단\n셋째 문단';
    const movedUp = moveParagraphAtCursor(sample, sample.indexOf('둘째'), 'up');
    assert.strictEqual(movedUp.moved, true);
    assert.strictEqual(movedUp.nextContent, '둘째 문단\n첫째 문단\n셋째 문단');

    const movedEdge = moveParagraphAtCursor(sample, 1, 'up');
    assert.strictEqual(movedEdge.moved, false);

    const movedDown = moveParagraphAtCursor(sample, sample.indexOf('둘째'), 'down');
    assert.strictEqual(movedDown.moved, true);
    assert.strictEqual(movedDown.nextContent, '첫째 문단\n셋째 문단\n둘째 문단');

    const math = extractInlineMathPreviews('에너지 $E = mc^{2}$ 및 물 $H_{2}O$ 및 분수 $\\frac{a}{b}$');
    assert.strictEqual(math.length, 3);
    assert.strictEqual(math[0], 'E = mc²');
    assert.strictEqual(math[1], 'H₂O');
    assert.strictEqual(math[2], '(a)/(b)');
  });

  console.log(`\nPhase 5 hardening checks completed: ${passed}/4 passed`);
}

async function runPhase6SecondPassTests() {
  const {
    serializeCardLockAndSource,
    parseCardLockAndSourceSnapshot,
  } = require('../src/utils/pdfSourceLink');
  const { validateBackupPayload } = require('../src/utils/backupInspector');
  const { useNoteStore } = require('../src/store/useNoteStore');
  const fs = require('fs');
  const path = require('path');

  let passed = 0;
  function check(name, fn) {
    return Promise.resolve()
      .then(fn)
      .then(() => {
        passed++;
        console.log(`  PASS: ${name}`);
      });
  }

  await check('17. O(1) serializeCardLockAndSource & linked-PDF protection propagation', () => {
    const pdfOpen = {
      id: 'pdf_src_open',
      noteType: 'pdf',
      title: '선형대수학.pdf',
      pdfName: '선형대수학.pdf',
      content: '',
      boardId: 'study',
      color: 'paper',
      tags: [],
      isPinned: false,
      isLocked: false,
      decoStyle: 'minimal',
      zIndex: 1,
      canvasX: 10,
      canvasY: 10,
      rotation: 0,
      pdfPages: [{ id: 'pg_lin_1', pageNumber: 1, title: '1쪽', content: '고유값 분해' }],
      createdAt: 1000,
      updatedAt: 1000,
    };
    const regularNote = {
      id: 'note_plain_1',
      title: '일반 메모',
      content: '내용',
      boardId: 'study',
      color: 'yellow',
      tags: [],
      isPinned: false,
      isLocked: false,
      decoStyle: 'tape',
      zIndex: 2,
      canvasX: 20,
      canvasY: 20,
      rotation: 0,
      createdAt: 1100,
      updatedAt: 1100,
    };
    const lockedRegular = { ...regularNote, id: 'note_plain_locked', isLocked: true };
    const excerptNote = {
      id: 'note_excerpt_lin',
      title: '고유값 요약',
      content: '발췌 내용',
      boardId: 'study',
      color: 'mint',
      tags: [],
      isPinned: false,
      isLocked: false,
      decoStyle: 'tape',
      zIndex: 3,
      canvasX: 30,
      canvasY: 30,
      rotation: 0,
      pdfSourceLink: {
        sourceNoteId: 'pdf_src_open',
        sourcePdfName: '선형대수학.pdf',
        sourcePageId: 'pg_lin_1',
        sourcePage: 1,
        excerptText: '고유값 분해',
      },
      createdAt: 1200,
      updatedAt: 1200,
    };

    const list1 = [pdfOpen, regularNote, lockedRegular, excerptNote];
    const listWithUnrelatedEdit = [
      pdfOpen,
      { ...regularNote, content: '다른 메모가 수정됨', updatedAt: 9999 },
      lockedRegular,
      excerptNote,
    ];

    assert.strictEqual(serializeCardLockAndSource(list1, regularNote), '');
    assert.strictEqual(serializeCardLockAndSource(listWithUnrelatedEdit, regularNote), '');
    assert.strictEqual(serializeCardLockAndSource(list1, lockedRegular), 'L|note_plain_locked');

    const excKeyBefore = serializeCardLockAndSource(list1, excerptNote);
    const excKeyAfterUnrelated = serializeCardLockAndSource(listWithUnrelatedEdit, excerptNote);
    assert.strictEqual(excKeyBefore, excKeyAfterUnrelated, 'Unrelated note edits must not alter excerpt card key');

    const snapOpen = parseCardLockAndSourceSnapshot(excKeyBefore, excerptNote.id);
    assert.strictEqual(snapOpen.isProtected, false);
    assert.ok(snapOpen.source && snapOpen.source.status === 'linked' && snapOpen.source.pageNumber === 1);

    const listLockedPdf = [{ ...pdfOpen, isLocked: true }, regularNote, lockedRegular, excerptNote];
    const snapLocked = parseCardLockAndSourceSnapshot(
      serializeCardLockAndSource(listLockedPdf, excerptNote),
      excerptNote.id
    );
    assert.strictEqual(snapLocked.isProtected, true);
    assert.strictEqual(snapLocked.reason, 'source_pdf');
    assert.strictEqual(snapLocked.lockTargetId, 'pdf_src_open');
    assert.ok(snapLocked.source && snapLocked.source.status === 'locked');
  });

  await check('18. Audio loop/speed/markers persistence & DeviceSync validation / PinLock cooldown wiring', async () => {
    storageMap.clear();
    const audioId = 'aud_persist_1';
    useNoteStore.setState({
      notes: [
        {
          id: 'note_aud_1',
          title: '강의 녹음 메모',
          content: '',
          boardId: 'study',
          color: 'sky',
          tags: [],
          isPinned: false,
          decoStyle: 'tape',
          zIndex: 1,
          canvasX: 20,
          canvasY: 20,
          rotation: 0,
          audioNotes: [
            {
              id: audioId,
              uri: 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA',
              duration: 45,
              createdAt: 1000,
              title: '녹음 1',
              playbackRate: 1.5,
              loopStartSec: 4,
              loopEndSec: 18,
              loopEnabled: false,
              markers: [{ id: 'm1', timeSec: 9, label: 'M1' }],
            },
          ],
          createdAt: 1000,
          updatedAt: 1000,
        },
      ],
    });

    const exported = useNoteStore.getState().exportAllData();
    const checkValid = validateBackupPayload(exported);
    assert.strictEqual(checkValid.valid, true);
    assert.strictEqual(checkValid.data.schemaVersion, 2);
    const badCheck = validateBackupPayload('{"notes": "corrupt"}');
    assert.strictEqual(badCheck.valid, false);

    // Clear and re-import via store
    useNoteStore.setState({ notes: [] });
    const ok = await useNoteStore.getState().importAllData(exported);
    assert.strictEqual(ok, true);
    const restoredAudio = useNoteStore.getState().notes[0].audioNotes[0];
    assert.strictEqual(restoredAudio.playbackRate, 1.5);
    assert.strictEqual(restoredAudio.loopStartSec, 4);
    assert.strictEqual(restoredAudio.loopEndSec, 18);
    assert.strictEqual(restoredAudio.loopEnabled, false);
    assert.strictEqual(restoredAudio.markers.length, 1);

    // Source contracts for wired audio persistence, PinLock cooldown, DeviceSync pre-validation, and zero TouchableOpacity onClick
    const rootDir = path.join(__dirname, '..');
    const audioBarSrc = fs.readFileSync(path.join(rootDir, 'src/components/AudioPlayerBar.tsx'), 'utf8');
    const pinSrc = fs.readFileSync(path.join(rootDir, 'src/components/DraggableAudioPin.tsx'), 'utf8');
    const lockModalSrc = fs.readFileSync(path.join(rootDir, 'src/components/PinLockModal.tsx'), 'utf8');
    const syncModalSrc = fs.readFileSync(path.join(rootDir, 'src/components/DeviceSyncModal.tsx'), 'utf8');
    const statusBannerSrc = fs.readFileSync(path.join(rootDir, 'src/components/StatusBarPinBanner.tsx'), 'utf8');
    const calSrc = fs.readFileSync(path.join(rootDir, 'src/components/CalendarView.tsx'), 'utf8');

    assert.ok(audioBarSrc.includes('onUpdateAudio?:') && audioBarSrc.includes('구간해제') && !audioBarSrc.includes('onClick:'));
    assert.ok(pinSrc.includes('onUpdateAudio?:') && !pinSrc.includes('onClick:'));
    assert.ok(lockModalSrc.includes('PIN_MAX_ATTEMPTS') && lockModalSrc.includes('cooldownUntilMs') && lockModalSrc.includes('accessibilityLabel={keyA11yLabel}'));
    assert.ok(syncModalSrc.includes('validateBackupPayload') && !syncModalSrc.includes('const { notes,'));
    assert.ok(statusBannerSrc.includes('useNoteStore((s) => s.notes)') && statusBannerSrc.includes('accessibilityLabel'));
    assert.ok(calSrc.includes('if (isProtected)') && calSrc.includes('openLockModal(lockState.lockTarget'));
  });

  console.log(`\nPhase 6 second-pass checks completed: ${passed}/2 passed`);
}

async function runPhase7UsabilityFixTests() {
  const {
    resolveStudyPackNoteTotalPages,
    resolveStudyPackPagePreviewText,
    validateAndParsePdfPageRange,
  } = require('../src/utils/studyPackEngine');
  const {
    applyManualOcrCorrectionToPage,
  } = require('../src/utils/pdfOcrEngine');
  const {
    assembleReadingOrderTextFromSpans,
  } = require('../src/utils/pdfEngine');
  const { buildUnifiedSearchMatches } = require('../src/utils/unifiedSearch');
  const fs = require('fs');
  const path = require('path');

  let passed = 0;
  function check(name, fn) {
    return Promise.resolve()
      .then(fn)
      .then(() => {
        passed++;
        console.log(`  PASS: ${name}`);
      });
  }

  await check('19. StudyPack total page consistency & non-clamping range validation', () => {
    const unexpandedSamplePdf = {
      id: 'sample_roadmap',
      noteType: 'pdf',
      title: '📄 2026 프로덕트 전략 로드맵.pdf',
      pdfName: '2026 프로덕트 전략 로드맵.pdf',
      content: '',
      boardId: 'study',
      color: 'paper',
      tags: [],
      isPinned: false,
      decoStyle: 'minimal',
      zIndex: 1,
      canvasX: 10,
      canvasY: 10,
      rotation: 0,
      createdAt: 1,
      updatedAt: 1,
    };
    assert.strictEqual(resolveStudyPackNoteTotalPages(unexpandedSamplePdf), 3);
    assert.ok(resolveStudyPackPagePreviewText(unexpandedSamplePdf, 2).includes('ColorNote'));

    const badOutOfRange = validateAndParsePdfPageRange('2', '5', 3);
    assert.strictEqual(badOutOfRange.valid, false);
    assert.ok(badOutOfRange.error.includes('3쪽'));

    const badInverted = validateAndParsePdfPageRange('3', '2', 3);
    assert.strictEqual(badInverted.valid, false);

    const validRange = validateAndParsePdfPageRange('2', '3', 3);
    assert.deepStrictEqual(validRange, { valid: true, startPage: 2, endPage: 3 });
  });

  await check('20. OCR manual correction rebuilds spans & search + Hangul compound joining + UI contracts', () => {
    // Tight Hangul word fragments join cleanly ('수업' + '자료' -> '수업자료')
    const joinedText = assembleReadingOrderTextFromSpans([
      { text: '수업', nx: 0.1, ny: 0.1, nw: 0.05, nh: 0.03 },
      { text: '자료', nx: 0.158, ny: 0.1, nw: 0.05, nh: 0.03 },
      { text: '검증', nx: 0.24, ny: 0.1, nw: 0.05, nh: 0.03 },
    ]);
    assert.strictEqual(joinedText, '수업자료 검증');

    const mangledPage = {
      id: 'ocr_p1',
      pageNumber: 1,
      title: '1쪽',
      content: '수업 자료 검증 0010005731',
      textItems: [
        { text: '수업', nx: 0.1, ny: 0.1, nw: 0.06, nh: 0.03 },
        { text: '자료', nx: 0.17, ny: 0.1, nw: 0.06, nh: 0.03 },
        { text: '검증', nx: 0.25, ny: 0.1, nw: 0.06, nh: 0.03 },
        { text: '0010005731', nx: 0.34, ny: 0.1, nw: 0.18, nh: 0.03 },
      ],
    };
    const fixedPage = applyManualOcrCorrectionToPage(mangledPage, '수업자료 검증 OCTOPUS731');
    assert.strictEqual(fixedPage.content, '수업자료 검증 OCTOPUS731');
    assert.ok(fixedPage.textItems.some((s) => s.text === 'OCTOPUS731'));
    assert.ok(fixedPage.textItems.some((s) => s.text === '수업자료'));

    const searchRes = buildUnifiedSearchMatches(
      [
        {
          id: 'scan_doc_1',
          noteType: 'pdf',
          title: '스캔.pdf',
          content: '',
          boardId: 'all',
          color: 'paper',
          tags: [],
          isPinned: false,
          decoStyle: 'minimal',
          zIndex: 1,
          canvasX: 10,
          canvasY: 10,
          rotation: 0,
          pdfPages: [fixedPage],
          createdAt: 1,
          updatedAt: 2,
        },
      ],
      'OCTOPUS731'
    );
    assert.strictEqual(searchRes.length, 1);

    const rootDir = path.join(__dirname, '..');
    const studySrc = fs.readFileSync(path.join(rootDir, 'src/components/StudyPackModal.tsx'), 'utf8');
    const radialSrc = fs.readFileSync(path.join(rootDir, 'src/components/RadialPenQuickMenu.tsx'), 'utf8');
    const docSrc = fs.readFileSync(path.join(rootDir, 'src/components/DocumentWorkspaceModal.tsx'), 'utf8');
    const editorSrc = fs.readFileSync(path.join(rootDir, 'src/components/ColorNoteTextEditor.tsx'), 'utf8');
    const drawerSrc = fs.readFileSync(path.join(rootDir, 'src/components/PdfSideNoteDrawer.tsx'), 'utf8');

    assert.ok(studySrc.includes('testID="studypack-backdrop"') && studySrc.includes('resolveStudyPackNoteTotalPages'));
    assert.ok(radialSrc.includes('insetRight?: number'));
    assert.ok(docSrc.includes('insetRight={isWideScreen && isSideNoteOpen ? sideNotePaneWidth + 20 : 14}') && docSrc.includes('PdfOcrResultModal') && docSrc.includes('인식 결과 보기') && !docSrc.includes('onClick:'));
    assert.ok(editorSrc.includes('lastLineRect') && editorSrc.includes('전체 ${decisions.length}건 보기'));
    assert.ok(drawerSrc.indexOf('PDF에서 영역 선택') < drawerSrc.indexOf('styles.drawerBody'));
  });

  console.log(`\nPhase 7 usability fix checks completed: ${passed}/2 passed`);
}

async function runPhase8ExtraUxTests() {
  const path = require('path');
  const fs = require('fs');
  const assert = require('assert');
  const {
    listPreviousMeetingAgendaCandidates,
    carryOverOpenAgendaItems,
  } = require('../src/utils/knowledgeWorkflow');
  const { useNoteStore } = require('../src/store/useNoteStore');

  let passed = 0;
  const check = async (name, fn) => {
    await fn();
    passed++;
    console.log(`  PASS: ${name}`);
  };

  await check('21. Calendar opt-in explicit reminder & linked carryover completion sync vs independent copy', () => {
    // 1) Explicit `reminder: undefined` in calendar mode must NOT silently attach selectedCalendarDate
    useNoteStore.setState({
      notes: [],
      viewMode: 'calendar',
      selectedCalendarDate: '2026-12-18',
      pendingCalendarDate: null,
      activeBoardId: 'study',
    });

    const generalId = useNoteStore.getState().addNote({
      title: '일반 메모 테스트',
      content: '달력 구경 중 일반 쓰기',
      color: 'yellow',
      decoStyle: 'tape',
      images: [],
      checklist: [],
      tags: [],
      isPinned: false,
      isLocked: false,
      boardId: 'study',
      noteType: 'text',
      reminder: undefined,
    });
    const generalNote = useNoteStore.getState().notes.find((n) => n.id === generalId);
    assert.strictEqual(generalNote.reminder, undefined);

    // 2) pendingCalendarDate attaches only when explicit ('이 날짜에 새 메모')
    useNoteStore.getState().setPendingCalendarDate('2026-12-18');
    const explicitCalId = useNoteStore.getState().addNote({
      title: '12월 18일 명시 메모',
      content: '',
      color: 'mint',
      decoStyle: 'minimal',
      images: [],
      checklist: [],
      tags: [],
      isPinned: false,
      isLocked: false,
      boardId: 'study',
      noteType: 'text',
    });
    const explicitCalNote = useNoteStore.getState().notes.find((n) => n.id === explicitCalId);
    assert.strictEqual(explicitCalNote.reminder?.date, '2026-12-18');

    // 3) Same-board priority & sample separation in listPreviousMeetingAgendaCandidates
    const origWorkMtgId = useNoteStore.getState().addNote({
      title: 'UX 업무 주간회의',
      content: '',
      color: 'mint',
      decoStyle: 'minimal',
      images: [],
      checklist: [
        { id: 'orig_deploy', text: 'UX 배포 확인', completed: false, assignee: '지훈' },
        { id: 'orig_indep', text: '독립 복사 테스트 항목', completed: false },
      ],
      tags: ['회의'],
      isPinned: false,
      isLocked: false,
      boardId: 'work',
      noteType: 'checklist',
      reminder: { date: '2026-12-04', isCompleted: false, repeat: 'none' },
    });
    const origStudyMtgId = useNoteStore.getState().addNote({
      title: 'UX 스터디 1차 회의',
      content: '',
      color: 'mint',
      decoStyle: 'minimal',
      images: [],
      checklist: [{ id: 'study_item', text: '논문 정리', completed: false, assignee: '수진' }],
      tags: ['스터디'],
      isPinned: false,
      isLocked: false,
      boardId: 'study',
      noteType: 'checklist',
    });
    useNoteStore.getState().addNote({
      title: '앱 둘러보기 · 체크리스트 예시',
      content: '',
      color: 'mint',
      decoStyle: 'minimal',
      images: [],
      checklist: [{ id: 'tour_1', text: 'ColorNote 체험', completed: false }],
      tags: ['앱둘러보기'],
      isPinned: false,
      isLocked: false,
      boardId: 'ideas',
      noteType: 'checklist',
    });

    const cands = listPreviousMeetingAgendaCandidates(useNoteStore.getState().notes, null, {
      currentBoardId: 'study',
    });
    assert.strictEqual(cands[0].sourceNoteTitle, 'UX 스터디 1차 회의');
    assert.strictEqual(cands[0].boardId, 'study');
    assert.ok(cands[0].previewItemTexts[0].includes('논문 정리'));
    assert.ok(cands.find((c) => c.sourceNoteTitle.includes('앱 둘러보기')).isSampleTutorial);

    // 4) Linked carryover completes original; independent copy leaves original open
    const origWorkNote = useNoteStore.getState().notes.find((n) => n.id === origWorkMtgId);
    const linkedCarried = carryOverOpenAgendaItems(origWorkNote, [], { linkCompletion: true });
    assert.strictEqual(linkedCarried[0].linkCompletionToSource, true);

    const newMtgId = useNoteStore.getState().addNote({
      title: '다음 회차 회의',
      content: '',
      color: 'mint',
      decoStyle: 'minimal',
      images: [],
      checklist: [linkedCarried[0]],
      tags: ['회의'],
      isPinned: false,
      isLocked: false,
      boardId: 'work',
      noteType: 'checklist',
    });
    useNoteStore.getState().toggleChecklistItem(newMtgId, linkedCarried[0].id);

    const updatedOrig = useNoteStore.getState().notes.find((n) => n.id === origWorkMtgId);
    assert.strictEqual(
      updatedOrig.checklist.find((i) => i.id === 'orig_deploy').completed,
      true,
      'Completing linked carried-over task must complete original meeting item'
    );

    const indepCarried = carryOverOpenAgendaItems(origWorkNote, [], { linkCompletion: false });
    const indepTarget = indepCarried.find((it) => it.text === '독립 복사 테스트 항목');
    assert.ok(indepTarget && indepTarget.linkCompletionToSource === false);
    const indepMtgId = useNoteStore.getState().addNote({
      title: '독립 회차 회의',
      content: '',
      color: 'mint',
      decoStyle: 'minimal',
      images: [],
      checklist: [indepTarget],
      tags: [],
      isPinned: false,
      isLocked: false,
      boardId: 'work',
      noteType: 'checklist',
    });
    useNoteStore.getState().toggleChecklistItem(indepMtgId, indepTarget.id);
    const updatedOrigAfterIndep = useNoteStore.getState().notes.find((n) => n.id === origWorkMtgId);
    assert.strictEqual(
      updatedOrigAfterIndep.checklist.find((i) => i.id === 'orig_indep').completed,
      false,
      'Independent copy completion must NOT mutate original meeting item'
    );
  });

  await check('22. Search board scope persistence, board move highlight, and UI contracts for all 8 extra UX fixes', () => {
    const { useNoteStore } = require('../src/store/useNoteStore');
    useNoteStore.getState().setActiveBoardId('study');
    useNoteStore.getState().setIsSearchOpen(true);
    useNoteStore.getState().setSearchScopeToCurrentBoard(true);
    useNoteStore.getState().setIsFullSearchOpen(true);
    // Closing FullSearchResultsView back to open SearchBar keeps scope true
    useNoteStore.getState().setIsFullSearchOpen(false);
    assert.strictEqual(useNoteStore.getState().searchScopeToCurrentBoard, true);
    // Closing SearchBar resets search session scope
    useNoteStore.getState().setIsSearchOpen(false);
    assert.strictEqual(useNoteStore.getState().searchScopeToCurrentBoard, false);

    useNoteStore.getState().setRecentlyMovedNoteId('note_hl_1');
    assert.strictEqual(useNoteStore.getState().recentlyMovedNoteId, 'note_hl_1');
    useNoteStore.getState().setRecentlyMovedNoteId(null);

    const rootDir = path.join(__dirname, '..');
    const backupSrc = fs.readFileSync(path.join(rootDir, 'src/components/BackupSettingsModal.tsx'), 'utf8');
    const checklistSrc = fs.readFileSync(path.join(rootDir, 'src/components/ColorNoteChecklistEditor.tsx'), 'utf8');
    const textSrc = fs.readFileSync(path.join(rootDir, 'src/components/ColorNoteTextEditor.tsx'), 'utf8');
    const moveSrc = fs.readFileSync(path.join(rootDir, 'src/components/NoteManagementActions.tsx'), 'utf8');
    const searchBarSrc = fs.readFileSync(path.join(rootDir, 'src/components/SearchBar.tsx'), 'utf8');
    const acrobatSrc = fs.readFileSync(path.join(rootDir, 'src/components/PdfAcrobatStudioPanel.tsx'), 'utf8');

    assert.ok(backupSrc.includes('jsonValidationError') && backupSrc.includes('setStandaloneDiffReport(null)'));
    assert.ok(checklistSrc.includes('NoteCalendarDateBar') && checklistSrc.includes('항목 담당자 수정') && checklistSrc.includes('독립 복사'));
    assert.ok(textSrc.includes('NoteCalendarDateBar'));
    assert.ok(moveSrc.includes('movedNoteId') && moveSrc.includes('setRecentlyMovedNoteId'));
    assert.ok(searchBarSrc.includes('searchScopeToCurrentBoard') && searchBarSrc.includes('현재 보드만'));
    assert.ok(acrobatSrc.includes('MergedSourceSummaryItem') && acrobatSrc.includes('병합 결과 열기') && acrobatSrc.includes('병합된 PDF 저장'));
  });

  console.log(`\nPhase 8 extra 8 UX fix checks completed: ${passed}/2 passed`);
}

async function runPhase9ReliabilityAndUxTests() {
  const fs = require('fs');
  const path = require('path');
  const { PDFDocument } = require('pdf-lib');
  const {
    PdfPasswordError,
    buildExportedPdfBytes,
  } = require('../src/utils/pdfEngine');
  const { computeEffectivePageGeometry } = require('../src/utils/pdfMarginExport');
  const { INITIAL_MOCK_NOTES } = require('../src/constants/mockData');
  const { useNoteStore } = require('../src/store/useNoteStore');
  const {
    NOTES_STORAGE_KEY,
    waitForNotesWrite,
  } = require('../src/utils/notePersistence');
  const { getNoteDisplayTitle } = require('../src/utils/unifiedSearch');
  const {
    recordExternalBackupMeta,
    getLastExternalBackupMeta,
  } = require('../src/utils/autoBackup');
  const {
    getReminderCapabilityInfo,
    syncNoteReminderSchedule,
  } = require('../src/utils/reminderNotifications');

  let passed = 0;
  function check(name, fn) {
    return Promise.resolve()
      .then(fn)
      .then(() => {
        passed++;
        console.log(`  PASS: ${name}`);
      });
  }

  await check('23. PDF page aspect ratio geometry, vector shapes/overlays export, and password error class', async () => {
    const geom = computeEffectivePageGeometry(595, 842, 1, null, {
      id: 'p_landscape',
      pageNumber: 1,
      aspectRatio: 1.6,
    });
    assert.ok(
      geom.baseWidth > geom.baseHeight && Math.abs(geom.baseWidth / geom.baseHeight - 1.6) < 0.02,
      'Wide aspectRatio PDF page must preserve horizontal aspect geometry'
    );

    const tinyPngDataUri =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const exportedBytes = await buildExportedPdfBytes({
      title: '내보내기 검증.pdf',
      totalPages: 1,
      pageWidth: 595,
      pageHeight: 842,
      isPdfMode: true,
      isNightMode: false,
      defaultTemplate: 'blank',
      pageTemplates: {},
      pageRotations: {},
      pdfPages: [
        {
          id: 'p_wide_1',
          pageNumber: 1,
          aspectRatio: 1.5,
          source: 'blank',
          text: '가로형 페이지',
        },
      ],
      strokes: [
        {
          id: 's_rect',
          tool: 'shape',
          shapeType: 'rect',
          shapeStart: { x: 100, y: 100 },
          shapeEnd: { x: 300, y: 220 },
          points: [
            { x: 100, y: 100 },
            { x: 300, y: 220 },
          ],
          color: '#2563EB',
          width: 3,
          pageIndex: 1,
        },
        {
          id: 's_arrow',
          tool: 'shape',
          shapeType: 'arrow',
          shapeStart: { x: 120, y: 260 },
          shapeEnd: { x: 320, y: 310 },
          points: [
            { x: 120, y: 260 },
            { x: 320, y: 310 },
          ],
          color: '#DC2626',
          width: 3,
          pageIndex: 1,
        },
        {
          id: 's_pen',
          tool: 'pen',
          points: [
            { x: 400, y: 140 },
            { x: 440, y: 165 },
            { x: 480, y: 145 },
          ],
          color: '#0F172A',
          width: 2.5,
          pageIndex: 1,
        },
      ],
      textBoxes: [],
      stamps: [],
      redactions: [],
      pageImages: [
        {
          id: 'img_ov_1',
          uri: tinyPngDataUri,
          x: 80,
          y: 350,
          width: 100,
          height: 80,
          pageIndex: 1,
        },
      ],
      pageOverlays: [
        {
          id: 'ov_white_1',
          pageIndex: 1,
          type: 'whiteout',
          x: 220,
          y: 350,
          width: 140,
          height: 40,
          whiteoutColor: '#FFFFFF',
          replacementText: '수정 텍스트',
        },
      ],
    });
    assert.ok(exportedBytes.byteLength > 200, 'Exported PDF bytes must be generated');
    const parsedPdf = await PDFDocument.load(exportedBytes);
    assert.strictEqual(parsedPdf.getPageCount(), 1);
    const outPage = parsedPdf.getPage(0);
    assert.ok(
      outPage.getWidth() > outPage.getHeight(),
      'Exported PDF page must maintain wide aspectRatio instead of forcing portrait A4'
    );

    const errNeed = new PdfPasswordError('NEED_PASSWORD', false);
    assert.strictEqual(errNeed.name, 'PdfPasswordError');
    assert.strictEqual(errNeed.incorrectPassword, false);
    const errBad = new PdfPasswordError('INCORRECT_PASSWORD', true);
    assert.strictEqual(errBad.incorrectPassword, true);
  });

  await check('24. Storage load distinguishes saved empty list vs read/parse error without falling back to sample notes', async () => {
    await waitForNotesWrite();
    await AsyncStorageStub.clear();
    useNoteStore.setState({ notes: [], storageLoadError: null });

    // 1) First install (null key) loads starter notes and none of them are pinned
    await useNoteStore.getState().loadInitialData();
    assert.strictEqual(useNoteStore.getState().notes.length, INITIAL_MOCK_NOTES.length);
    assert.strictEqual(useNoteStore.getState().storageLoadError, null);
    assert.strictEqual(
      INITIAL_MOCK_NOTES.every((n) => !n.isPinned),
      true,
      'Starter mock notes must not pin over user notes'
    );

    // 2) Explicitly saved empty list [] must preserve [] and NOT repopulate mock notes
    await AsyncStorageStub.setItem(NOTES_STORAGE_KEY, JSON.stringify([]));
    await useNoteStore.getState().loadInitialData();
    assert.strictEqual(useNoteStore.getState().notes.length, 0);
    assert.strictEqual(useNoteStore.getState().storageLoadError, null);

    // 3) Corrupted JSON must set storageLoadError, yield notes=[], and NOT overwrite raw storage
    await AsyncStorageStub.setItem(NOTES_STORAGE_KEY, '{corrupt-user-payload');
    await useNoteStore.getState().loadInitialData();
    assert.strictEqual(useNoteStore.getState().notes.length, 0);
    assert.ok(useNoteStore.getState().storageLoadError, 'Corrupted storage must expose storageLoadError');
    assert.strictEqual(
      await AsyncStorageStub.getItem(NOTES_STORAGE_KEY),
      '{corrupt-user-payload',
      'Corrupted raw payload must not be overwritten with mock notes'
    );

    // 4) AsyncStorage.getItem throwing must set storageLoadError and NOT fall back to mock notes
    const origGetItem = AsyncStorageStub.getItem;
    AsyncStorageStub.getItem = async () => {
      throw new Error('Disk read error');
    };
    try {
      await useNoteStore.getState().loadInitialData();
      assert.strictEqual(useNoteStore.getState().notes.length, 0);
      assert.ok(useNoteStore.getState().storageLoadError);
    } finally {
      AsyncStorageStub.getItem = origGetItem;
    }

    // 5) Retry after storage recovers reloads real notes and clears storageLoadError
    const realNote = {
      id: 'real_recovered_1',
      title: '실제 보관 메모',
      content: '복구 확인',
      color: 'yellow',
      decoStyle: 'minimal',
      images: [],
      checklist: [],
      tags: [],
      isPinned: false,
      isLocked: false,
      boardId: 'work',
      canvasX: 40,
      canvasY: 40,
      zIndex: 1,
      rotation: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await AsyncStorageStub.setItem(NOTES_STORAGE_KEY, JSON.stringify([realNote]));
    await useNoteStore.getState().loadInitialData();
    assert.strictEqual(useNoteStore.getState().storageLoadError, null);
    assert.strictEqual(useNoteStore.getState().notes.length, 1);
    assert.strictEqual(useNoteStore.getState().notes[0].id, 'real_recovered_1');
  });

  await check('25. Search close resets query, untitled note title helper, external backup meta, and reminder capability info', async () => {
    const store = useNoteStore.getState();
    store.setActiveBoardId('work');
    store.setIsSearchOpen(true);
    store.setSearchScopeToCurrentBoard(false);
    store.setSearchQuery('특정검색어');
    assert.strictEqual(useNoteStore.getState().filters.searchQuery, '특정검색어');
    // Closing search returns cleanly to original board without stale search filter
    store.setIsSearchOpen(false);
    assert.strictEqual(useNoteStore.getState().filters.searchQuery, '');
    assert.strictEqual(useNoteStore.getState().searchScopeToCurrentBoard, false);

    // FullSearch closed with SearchBar closed also resets query
    store.setIsFullSearchOpen(true);
    store.setSearchQuery('전체검색어');
    store.setIsFullSearchOpen(false);
    assert.strictEqual(useNoteStore.getState().filters.searchQuery, '');

    // Shared display title helper derives first content/checklist line while protecting locked notes
    assert.strictEqual(
      getNoteDisplayTitle({
        title: '',
        pdfName: '',
        content: '\n  # 첫 줄 제목 후보 \n두번째 줄',
        checklist: [],
        isLocked: false,
      }),
      '첫 줄 제목 후보'
    );
    assert.strictEqual(
      getNoteDisplayTitle({
        title: '',
        pdfName: '',
        content: '',
        checklist: [{ id: 'c1', text: '체크 항목 첫 줄', completed: false }],
        isLocked: false,
      }),
      '체크 항목 첫 줄'
    );
    assert.strictEqual(
      getNoteDisplayTitle({
        title: '',
        pdfName: '',
        content: '비밀 본문 노출 금지',
        checklist: [],
        isLocked: true,
      }),
      '🔒 비밀번호로 보호된 메모'
    );

    // External backup meta persistence
    const writtenMeta = await recordExternalBackupMeta({
      mode: 'file',
      noteCount: 7,
      exportedAt: 1700000000000,
    });
    assert.strictEqual(writtenMeta.noteCount, 7);
    const loadedMeta = await getLastExternalBackupMeta();
    assert.ok(loadedMeta);
    assert.strictEqual(loadedMeta.mode, 'file');
    assert.strictEqual(loadedMeta.exportedAt, 1700000000000);

    // Reminder capability & safe scheduling on web/headless
    const cap = getReminderCapabilityInfo();
    assert.strictEqual(cap.supportsBackgroundOsNotifications, false);
    assert.ok(cap.summaryLabel.includes('웹'));
    const schedResult = await syncNoteReminderSchedule(
      useNoteStore.getState().notes[0],
      () => new Date(Date.now() + 3600_000)
    );
    assert.strictEqual(schedResult, null);

    // Verify new components exist cleanly
    const rootDir = path.join(__dirname, '..');
    const passwordModalSrc = fs.readFileSync(
      path.join(rootDir, 'src/components/PdfPasswordModal.tsx'),
      'utf8'
    );
    const reminderUtilSrc = fs.readFileSync(
      path.join(rootDir, 'src/utils/reminderNotifications.ts'),
      'utf8'
    );
    assert.ok(passwordModalSrc.includes('NEED_PASSWORD') || passwordModalSrc.includes('onSubmit'));
    assert.ok(reminderUtilSrc.includes('scheduleNotificationAsync'));
  });

  console.log(`\nPhase 9 PDF reliability & P0/P1/P2 checks completed: ${passed}/3 passed`);
}

async function runPhase10PenAndImageUxTests() {
  const {
    STORAGE_KEY_PEN_PREFS,
    createDefaultPenPreferences,
    applyPenFavoriteSlot,
    selectWorkingPenTool,
    setWorkingPenColor,
    setWorkingPenWidth,
    saveWorkingPenToFavoriteSlot,
    togglePenEraser,
    splitPointsByEraser,
  } = require('../src/utils/penToolPrefs');
  const { useNoteStore } = require('../src/store/useNoteStore');
  const { waitForNotesWrite, NOTES_STORAGE_KEY } = require('../src/utils/notePersistence');
  const {
    mapOriginalPinToViewport,
    mapViewportPointToOriginalPin,
  } = require('../src/utils/imageClipboard');
  const { assembleReadingOrderTextFromSpans } = require('../src/utils/pdfEngine');

  let passed = 0;
  async function check(name, fn) {
    try {
      await fn();
      console.log(`  PASS: ${name}`);
      passed++;
    } catch (e) {
      console.error(`  FAIL: ${name}`);
      throw e;
    }
  }

  await check('26. Shared pen preferences persist across reload, isolate favorite slots, split partial strokes, and restore snapshot across eraser', async () => {
    const def = createDefaultPenPreferences();
    assert.strictEqual(def.favoritePens.length, 3);
    assert.deepStrictEqual(
      def.favoritePens.map((s) => s.label),
      ['본문 펜', '강조 펜', '형광펜']
    );

    // Pure isolation: selecting general pen -> blue 5 -> highlighter -> yellow 22 -> pen restores blue 5 without altering slots
    let prefs = selectWorkingPenTool(def, 'pen');
    prefs = setWorkingPenColor(prefs, '#2563EB');
    prefs = setWorkingPenWidth(prefs, 5);
    assert.strictEqual(prefs.favoritePens[0].width, 3);
    assert.strictEqual(prefs.favoritePens[1].color, '#DC2626');

    prefs = selectWorkingPenTool(prefs, 'highlighter');
    prefs = setWorkingPenColor(prefs, '#FACC15');
    prefs = setWorkingPenWidth(prefs, 22);
    prefs = selectWorkingPenTool(prefs, 'pen');
    assert.strictEqual(prefs.toolWorkingSettings.pen.color, '#2563EB');
    assert.strictEqual(prefs.toolWorkingSettings.pen.width, 5);
    assert.strictEqual(prefs.favoritePens[0].width, 3);
    assert.strictEqual(prefs.favoritePens[1].color, '#DC2626');

    // Explicit save slot mutates target favorite slot only
    prefs = applyPenFavoriteSlot(prefs, 'slot_body');
    prefs = setWorkingPenColor(prefs, '#059669');
    prefs = setWorkingPenWidth(prefs, 8);
    assert.strictEqual(prefs.favoritePens[0].width, 3);
    prefs = saveWorkingPenToFavoriteSlot(prefs, 'slot_body');
    assert.strictEqual(prefs.favoritePens[0].color, '#059669');
    assert.strictEqual(prefs.favoritePens[0].width, 8);

    // Eraser remembers full state including active favorite slot and restores it on exit
    prefs = togglePenEraser(prefs, true);
    assert.strictEqual(prefs.isEraserActive, true);
    prefs = togglePenEraser(prefs, false);
    assert.strictEqual(prefs.isEraserActive, false);
    assert.strictEqual(prefs.activeSlotId, 'slot_body');
    assert.strictEqual(prefs.toolWorkingSettings.fountain.color, '#059669');
    assert.strictEqual(prefs.toolWorkingSettings.fountain.width, 8);

    // Partial eraser stroke splitting ('닿은 부분')
    const pts = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 50, y: 0 },
      { x: 90, y: 0 },
      { x: 100, y: 0 },
    ];
    const splitSegs = splitPointsByEraser(pts, 50, 0, 15);
    assert.strictEqual(splitSegs.length, 2);
    assert.strictEqual(splitSegs[0].length, 2);
    assert.strictEqual(splitSegs[1].length, 2);

    // Store persistence across AsyncStorageStub reload
    await waitForNotesWrite();
    await AsyncStorageStub.clear();
    await AsyncStorageStub.setItem(NOTES_STORAGE_KEY, JSON.stringify([]));
    await useNoteStore.getState().loadInitialData();

    useNoteStore.getState().applyPenFavoriteSlotAction('slot_accent');
    useNoteStore.getState().setPenWorkingColorAction('#2563EB');
    useNoteStore.getState().setPenWorkingWidthAction(8);
    assert.strictEqual(
      useNoteStore.getState().penPrefs.favoritePens[1].color,
      '#DC2626',
      'Changing working color must not mutate slot_accent'
    );
    useNoteStore.getState().savePenWorkingToSlotAction('slot_accent');
    await new Promise((r) => setTimeout(r, 20));
    const savedRaw = await AsyncStorageStub.getItem(STORAGE_KEY_PEN_PREFS);
    assert.ok(savedRaw && savedRaw.includes('#2563EB'));

    // Reset memory state and verify loadInitialData restores saved penPrefs
    useNoteStore.setState({ penPrefs: createDefaultPenPreferences() });
    await useNoteStore.getState().loadInitialData();
    assert.strictEqual(useNoteStore.getState().penPrefs.favoritePens[1].color, '#2563EB');
    assert.strictEqual(useNoteStore.getState().penPrefs.favoritePens[1].width, 8);
  });

  await check('27. Crop coordinate mapping keeps markers aligned and OCR preserves multi-line Korean+English order', async () => {
    const cropRect = { nx: 0.2, ny: 0.2, nw: 0.6, nh: 0.6 };
    const origPt = mapViewportPointToOriginalPin(0.5, 0.5, cropRect);
    assert.ok(Math.abs(origPt.nx - 0.5) < 1e-6);
    assert.ok(Math.abs(origPt.ny - 0.5) < 1e-6);

    const visiblePin = mapOriginalPinToViewport(origPt, cropRect);
    assert.strictEqual(visiblePin.visible, true);
    assert.ok(Math.abs(visiblePin.vx - 0.5) < 1e-6);
    assert.ok(Math.abs(visiblePin.vy - 0.5) < 1e-6);

    const hiddenPin = mapOriginalPinToViewport({ nx: 0.05, ny: 0.5 }, cropRect);
    assert.strictEqual(hiddenPin.visible, false);

    // Mixed Korean+English 2-line image must keep top line before bottom line with singleColumn: true
    const spans = [
      { text: '둘째줄', nx: 0.08, ny: 0.58, nw: 0.16, nh: 0.08 },
      { text: 'English', nx: 0.26, ny: 0.58, nw: 0.18, nh: 0.08 },
      { text: 'line2', nx: 0.56, ny: 0.58, nw: 0.16, nh: 0.08 },
      { text: '첫줄', nx: 0.08, ny: 0.22, nw: 0.14, nh: 0.08 },
      { text: '한글', nx: 0.24, ny: 0.22, nw: 0.14, nh: 0.08 },
      { text: 'line1', nx: 0.56, ny: 0.22, nw: 0.18, nh: 0.08 },
    ];
    const ordered = assembleReadingOrderTextFromSpans(spans, { singleColumn: true });
    assert.strictEqual(
      ordered,
      '첫줄 한글    line1\n둘째줄 English    line2'
    );
  });

  console.log(`\nPhase 10 Pen & Image UX checks completed: ${passed}/2 passed`);
}

runPhase1Tests()
  .then(() => runPhase2Tests())
  .then(() => runPhase3Tests())
  .then(() => runPhase4Tests())
  .then(() => runPhase5HardeningTests())
  .then(() => runPhase6SecondPassTests())
  .then(() => runPhase7UsabilityFixTests())
  .then(() => runPhase8ExtraUxTests())
  .then(() => runPhase9ReliabilityAndUxTests())
  .then(() => runPhase10PenAndImageUxTests())
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
