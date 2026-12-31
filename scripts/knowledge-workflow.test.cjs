const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const { PDFDocument } = require('pdf-lib');

const projectRoot = path.resolve(__dirname, '..');
const storage = new Map();

const adapter = {
  async getItem(key) {
    return storage.get(key) ?? null;
  },
  async setItem(key, value) {
    storage.set(key, String(value));
  },
  async removeItem(key) {
    storage.delete(key);
  },
  async multiGet(keys) {
    return keys.map((key) => [key, storage.get(key) ?? null]);
  },
  async multiRemove(keys) {
    keys.forEach((key) => storage.delete(key));
  },
  async multiSet(entries) {
    entries.forEach(([k, v]) => storage.set(k, String(v)));
  },
};

const origLoad = Module._load;
Module._load = function (id, ...args) {
  if (id === '@react-native-async-storage/async-storage') {
    return { default: adapter, ...adapter };
  }
  if (id === 'react-native') {
    return {
      Platform: { OS: 'web', select: (o) => o.web ?? o.default },
    };
  }
  if (
    id.startsWith('expo-file-system') ||
    ['expo-sharing', 'expo-document-picker', 'expo-haptics', 'expo-clipboard', 'expo-av'].includes(id)
  ) {
    return {};
  }
  return origLoad.call(this, id, ...args);
};

function compileTs(module, filename) {
  const isTsx = filename.endsWith('.tsx');
  const transpiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    fileName: filename,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
      jsx: isTsx ? ts.JsxEmit.React : undefined,
    },
  });
  module._compile(transpiled.outputText, filename);
}

require.extensions['.ts'] = compileTs;
require.extensions['.tsx'] = compileTs;

function createHarness() {
  global.window = {
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
    },
  };
  global.localStorage = global.window.localStorage;

  function importTs(relPath) {
    return require(path.resolve(projectRoot, relPath));
  }

  return {
    storage,
    importTs,
    cleanup() {},
  };
}

test('1. 발췌 독립 블록 (ExcerptBlock) 10개 · PDF 3종 혼합 · 순서 변경 · 문서명 변경 · 쪽 이동 · 역방향 사용처 검증', async () => {
  const h = createHarness();
  try {
    const { useNoteStore } = h.importTs('src/store/useNoteStore');
    const {
      createExcerptBlock,
      resolvePdfSourceLink,
      findPdfUsageBacklinks,
      summarizePdfUsageByPage,
      getNormalizedExcerptBlocks,
    } = h.importTs('src/utils/pdfSourceLink');
    const { movePdfPageState } = h.importTs('src/utils/pdfPageOrganize');

    const s = useNoteStore.getState();

    // 1. 서로 다른 PDF 3개 생성
    const pdfConfigs = [
      {
        title: '논문A_운영체제커널.pdf',
        uid: 'pdfdoc_paper_a',
        pageCount: 4,
      },
      {
        title: '교재B_분산시스템.pdf',
        uid: 'pdfdoc_book_b',
        pageCount: 4,
      },
      {
        title: '강의자료C_파일시스템.pdf',
        uid: 'pdfdoc_slide_c',
        pageCount: 4,
      },
    ];

    const pdfNoteIds = pdfConfigs.map((cfg) => {
      const pages = Array.from({ length: cfg.pageCount }, (_, i) => ({
        id: `${cfg.uid}_p${i + 1}`,
        pageNumber: i + 1,
        title: `${cfg.title} P.${i + 1}`,
        subtitle: `섹션 ${i + 1}`,
        content: `${cfg.title} ${i + 1}쪽 본문 내용입니다.`,
      }));
      return s.addNote({
        title: cfg.title,
        pdfName: cfg.title,
        pdfDocUid: cfg.uid,
        pdfPages: pages,
        totalPages: cfg.pageCount,
        content: pages[0].content,
        color: 'paper',
        images: [],
        checklist: [],
        tags: ['PDF'],
        isPinned: false,
        isLocked: false,
        boardId: 'work',
        noteType: 'pdf',
      });
    });

    // 2. 하나의 정리 메모 생성 후 3개 PDF에서 발췌 10개 추가
    const studyNoteId = s.addNote({
      title: '운영체제 종합 정리 노트',
      content: '핵심 발췌 10개 모음',
      color: 'yellow',
      images: [],
      checklist: [],
      tags: ['운영체제', '정리'],
      isPinned: true,
      isLocked: false,
      boardId: 'work',
      noteType: 'text',
    });

    const expectedTargets = [];
    for (let i = 0; i < 10; i++) {
      const pdfIndex = i % 3;
      const pageNum = (i % 4) + 1;
      const pdfCfg = pdfConfigs[pdfIndex];
      const pdfNoteId = pdfNoteIds[pdfIndex];
      const pageId = `${pdfCfg.uid}_p${pageNum}`;

      const block = createExcerptBlock({
        id: `exblk_test_${i + 1}`,
        excerptText: `발췌 #${i + 1}: ${pdfCfg.title} ${pageNum}쪽 핵심 문장`,
        interpretation: `내 해석 #${i + 1}: 시험 출제 포인트`,
        question: `질문 #${i + 1}: 왜 이 구조가 필요한가?`,
        isImportant: i % 2 === 0,
        sourceLink: {
          sourceNoteId: pdfNoteId,
          sourceDocUid: pdfCfg.uid,
          sourceDocName: pdfCfg.title,
          sourcePageId: pageId,
          fallbackPageNumber: pageNum,
          excerptText: `발췌 #${i + 1}`,
        },
      });

      useNoteStore.getState().addExcerptBlockToNote(studyNoteId, block);
      expectedTargets.push({
        blockId: block.id,
        pdfNoteId,
        pdfDocUid: pdfCfg.uid,
        pageId,
        initialPageNum: pageNum,
      });
    }

    let studyNote = useNoteStore.getState().notes.find((n) => n.id === studyNoteId);
    assert.equal(studyNote.excerptBlocks.length, 10, '10개의 독립 발췌 블록이 저장되어야 합니다');

    // 3. 발췌 블록 순서를 역순으로 섞기
    const reversedIds = [...expectedTargets].reverse().map((t) => t.blockId);
    useNoteStore.getState().reorderExcerptBlocks(studyNoteId, reversedIds);

    studyNote = useNoteStore.getState().notes.find((n) => n.id === studyNoteId);
    assert.deepEqual(
      studyNote.excerptBlocks.map((b) => b.id),
      reversedIds,
      '발췌 블록 순서 변경이 정확히 반영되어야 합니다'
    );

    // 4. 3개 PDF의 문서명을 모두 변경하고, 첫 번째 PDF의 1쪽을 4쪽으로 이동
    useNoteStore.getState().updateNote(pdfNoteIds[0], {
      title: '개정판_논문A_커널아키텍처.pdf',
      pdfName: '개정판_논문A_커널아키텍처.pdf',
    });
    useNoteStore.getState().updateNote(pdfNoteIds[1], {
      title: '개정판_교재B_클라우드분산.pdf',
      pdfName: '개정판_교재B_클라우드분산.pdf',
    });
    useNoteStore.getState().updateNote(pdfNoteIds[2], {
      title: '개정판_강의C_스토리지.pdf',
      pdfName: '개정판_강의C_스토리지.pdf',
    });

    const pdfANote = useNoteStore.getState().notes.find((n) => n.id === pdfNoteIds[0]);
    const movedPdfAState = movePdfPageState(
      {
        pdfPages: pdfANote.pdfPages,
        pageImages: [],
        pageOverlays: [],
        strokes: [],
        textBoxes: [],
        audioNotes: [],
        pdfStamps: [],
        pdfRedactions: [],
        pdfComments: [],
        pageRotations: {},
        pageTemplates: {},
        bookmarkedPages: [],
        totalPages: pdfANote.pdfPages.length,
      },
      1,
      4
    );
    useNoteStore.getState().updateNote(pdfNoteIds[0], {
      pdfPages: movedPdfAState.pdfPages,
    });

    // 5. 10개 발췌 각각이 순서 변경·문서명 변경·쪽 이동 후에도 정확한 원문 PDF와 쪽으로 복귀하는지 검증
    const allNotesNow = useNoteStore.getState().notes;
    const blocksNow = getNormalizedExcerptBlocks(
      allNotesNow.find((n) => n.id === studyNoteId)
    );
    assert.equal(blocksNow.length, 10);

    for (const blk of blocksNow) {
      const target = expectedTargets.find((t) => t.blockId === blk.id);
      assert.ok(target);
      const resolved = resolvePdfSourceLink(allNotesNow, blk.sourceLink);
      assert.equal(resolved.status, 'linked', `${blk.id} 원문 링크가 linked 상태여야 합니다`);
      assert.equal(resolved.targetNote.id, target.pdfNoteId, `${blk.id} 원본 PDF 문서 ID가 일치해야 합니다`);

      // 실제 페이지 ID가 가리키는 현재 페이지 번호 확인
      const actualPageIdx = resolved.targetNote.pdfPages.findIndex((p) => p.id === target.pageId);
      assert.equal(
        resolved.pageNumber,
        actualPageIdx + 1,
        `${blk.id}가 이동된 실제 페이지 번호(${actualPageIdx + 1})를 정확히 찾아야 합니다`
      );

      const openRes = useNoteStore.getState().openPdfSourceLink(blk.sourceLink);
      assert.equal(openRes.ok, true);
      assert.equal(useNoteStore.getState().pendingPdfTarget.noteId, target.pdfNoteId);
      assert.equal(useNoteStore.getState().pendingPdfTarget.pageNumber, actualPageIdx + 1);
    }

    // 6. 역방향 사용처 (PDF -> 이 문서를 사용한 메모/발췌 목록) 확인
    const pdfABacklinks = findPdfUsageBacklinks(
      allNotesNow,
      allNotesNow.find((n) => n.id === pdfNoteIds[0])
    );
    assert.equal(pdfABacklinks.length, 4, '논문 A에서 가져온 발췌 4개가 역방향 사용처로 조회되어야 합니다');
    const pageMapA = summarizePdfUsageByPage(
      allNotesNow,
      allNotesNow.find((n) => n.id === pdfNoteIds[0])
    );
    assert.equal(pageMapA[4].length, 1, '기존 1쪽이 이동한 4쪽에 발췌가 정확히 매핑되어야 합니다');
    assert.equal(pageMapA[3].length, 1, '기존 4쪽이 시프트된 3쪽에 발췌가 정확히 매핑되어야 합니다');
    assert.equal(Object.keys(pageMapA).length, 4, '1~4쪽 각 페이지별 사용처가 모두 집계되어야 합니다');
  } finally {
    h.cleanup();
  }
});

test('2. 통합 검색 고도화 (가중치 순위 · 다중 단어 · 한국어 띄어쓰기/초성 · 구간 검색 · 범위) 및 스마트 보드 검증', async () => {
  const h = createHarness();
  try {
    const { useNoteStore } = h.importTs('src/store/useNoteStore');
    const {
      buildUnifiedSearchMatches,
      filterNotesBySmartBoard,
    } = h.importTs('src/utils/unifiedSearch');
    const { createExcerptBlock } = h.importTs('src/utils/pdfSourceLink');

    await useNoteStore.getState().importAllData(JSON.stringify({ notes: [], boards: [] }));
    const s = useNoteStore.getState();

    // 1. 제목 일치 vs 태그/발췌 일치 vs 본문 일치 메모 생성
    const bodyMatchId = s.addNote({
      title: '컴퓨터 구조 강의 노트',
      content: '이 문서의 후반부에서 운영체제 스케줄러와 교착상태 예방 기법을 설명합니다.',
      color: 'yellow',
      images: [],
      checklist: [],
      tags: ['컴퓨터구조'],
      isPinned: false,
      isLocked: false,
      boardId: 'work',
      noteType: 'text',
    });

    const tagExcerptMatchId = s.addNote({
      title: '중간고사 핵심 요약',
      content: '뮤텍스와 세마포어 비교 및 교착 상태 조건 정리',
      color: 'mint',
      images: [],
      checklist: [{ id: 'chk_1', text: '데드락 예제 복습', completed: false }],
      tags: ['운영체제', '시험질문'],
      isPinned: false,
      isLocked: false,
      boardId: 'work',
      noteType: 'text',
      excerptBlocks: [
        createExcerptBlock({
          id: 'ex_search_1',
          excerptText: '상호 배제와 점유 대기 조건이 동시에 성립할 때 발생한다.',
          interpretation: '4가지 필요조건 중 하나라도 깨면 예방 가능',
          question: '은행원 알고리즘의 단점은 무엇인가?',
          isImportant: true,
          sourceLink: {
            sourceNoteId: 'pdf_os_1',
            sourceDocUid: 'uid_os_1',
            sourceDocName: '운영체제론.pdf',
            sourcePageId: 'p_3',
            fallbackPageNumber: 3,
          },
        }),
      ],
    });

    const titleExactMatchId = s.addNote({
      title: '운영체제',
      content: '프로세스 관리와 메모리 가상화 개요',
      color: 'sky',
      images: [],
      checklist: [],
      tags: ['전공'],
      isPinned: false,
      isLocked: false,
      boardId: 'personal',
      noteType: 'text',
    });

    const allNotes = useNoteStore.getState().notes;

    // 검증 A: 검색 가중치 순위 (제목 정확 일치 > 태그/발췌 일치 > 본문 일치)
    const ranked = buildUnifiedSearchMatches(allNotes, '운영체제', {
      boardId: 'all',
      includeArchived: true,
    });
    const noteOrder = [];
    for (const item of ranked) {
      if (!noteOrder.includes(item.note.id)) noteOrder.push(item.note.id);
    }
    assert.equal(noteOrder[0], titleExactMatchId, '제목 정확 일치가 1순위여야 합니다');
    assert.equal(noteOrder[1], tagExcerptMatchId, '태그/발췌 일치가 2순위여야 합니다');
    assert.equal(noteOrder[2], bodyMatchId, '본문 일치가 3순위여야 합니다');

    // 검증 B: 여러 단어 검색 (두 단어가 떨어져 있어도 검색) + 한국어 띄어쓰기 무시 ('교착상태' vs '교착 상태')
    const multiWordResults = buildUnifiedSearchMatches(allNotes, '운영체제 교착상태', {
      boardId: 'all',
    });
    const multiWordIds = new Set(multiWordResults.map((r) => r.note.id));
    assert.equal(multiWordIds.has(bodyMatchId), true, '본문에 두 단어가 떨어져 있는 메모를 찾아야 합니다');
    assert.equal(
      multiWordIds.has(tagExcerptMatchId),
      true,
      '태그(운영체제)와 본문(교착 상태 - 띄어쓰기 포함)에 나뉘어 있는 메모도 찾아야 합니다'
    );

    // 검증 C: 한국어 초성 검색 (제목과 태그에서 'ㅇㅇㅊㅈ' -> '운영체제' 매칭)
    const choseongResults = buildUnifiedSearchMatches(allNotes, 'ㅇㅇㅊㅈ', {
      boardId: 'all',
    });
    const choseongIds = new Set(choseongResults.map((r) => r.note.id));
    assert.equal(choseongIds.has(titleExactMatchId), true, '제목 초성 검색이 동작해야 합니다');
    assert.equal(choseongIds.has(tagExcerptMatchId), true, '태그 초성 검색이 동작해야 합니다');

    // 검증 D: 구간(발췌 블록) 개별 검색 및 검색 범위(현재 보드 한정)
    const excerptSegResults = buildUnifiedSearchMatches(allNotes, '은행원 알고리즘', {
      boardId: 'work',
    });
    assert.ok(
      excerptSegResults.some(
        (r) => r.field === 'excerpt_block' && r.excerptBlockId === 'ex_search_1'
      ),
      '발췌 블록 내 질문/해석 구간을 개별 결과로 찾아야 합니다'
    );

    const personalBoardOnly = buildUnifiedSearchMatches(allNotes, '은행원 알고리즘', {
      boardId: 'personal',
    });
    assert.equal(personalBoardOnly.length, 0, '현재 보드(personal) 범위에서는 work 보드 메모가 제외되어야 합니다');

    // 검증 E: 기본 스마트 보드 & 사용자 조건 저장 스마트 보드 실시간 반영
    const smartBoards = useNoteStore.getState().smartBoards;
    const examSmartBoard = smartBoards.find((b) => b.id === 'smart_exam_questions');
    const rereadSmartBoard = smartBoards.find((b) => b.id === 'smart_reread_excerpts');
    assert.ok(examSmartBoard);
    assert.ok(rereadSmartBoard);

    const examMatched = filterNotesBySmartBoard(useNoteStore.getState().notes, examSmartBoard);
    assert.equal(
      examMatched.some((n) => n.id === tagExcerptMatchId),
      true,
      '질문이 포함된 발췌/시험질문 태그 메모가 [시험 전 질문] 스마트 보드에 자동 포함되어야 합니다'
    );

    // 사용자 정의 스마트 보드 저장 후 메모 상태 변경 시 즉시 반영 확인
    const customBoard = useNoteStore.getState().saveSmartBoard(
      '긴급 복습할 전공',
      {
        tags: ['긴급복습'],
        onlyWithExcerpts: true,
      },
      '긴급 복습용 발췌 메모',
      '🔥'
    );
    assert.equal(
      filterNotesBySmartBoard(useNoteStore.getState().notes, customBoard).length,
      0
    );

    // 메모에 '긴급복습' 태그를 추가하면 재검색 없이 스마트 보드 결과에 즉시 반영되어야 함 (원래 보드 'work'는 유지)
    useNoteStore.getState().updateNote(tagExcerptMatchId, {
      tags: ['운영체제', '시험질문', '긴급복습'],
    });
    const updatedMatches = filterNotesBySmartBoard(
      useNoteStore.getState().notes,
      customBoard
    );
    assert.equal(updatedMatches.length, 1);
    assert.equal(updatedMatches[0].id, tagExcerptMatchId);
    assert.equal(updatedMatches[0].boardId, 'work', '원래 보드에서 메모를 옮기지 않고도 스마트 보드에 나타나야 합니다');
  } finally {
    h.cleanup();
  }
});

test('3. 첨부파일(PDF 원본 바이너리 · 사진 · 녹음 · 발췌) 포함 완전 백업 및 빈 저장소 복원 후 미방문 8쪽 열람·내보내기 검증', async () => {
  const h = createHarness();
  try {
    const { useNoteStore } = h.importTs('src/store/useNoteStore');
    const {
      persistPdfBinary,
      loadPdfBinary,
      clearInMemoryPdfBinariesForReloadSimulation,
      buildExportedPdfBytes,
    } = h.importTs('src/utils/pdfEngine');
    const { inspectBackupPayload } = h.importTs('src/utils/backupInspector');
    const { createExcerptBlock } = h.importTs('src/utils/pdfSourceLink');

    await useNoteStore.getState().importAllData(JSON.stringify({ notes: [], boards: [] }));

    // 1. 실제 8쪽짜리 PDF 바이너리 생성 및 저장
    const pdfDoc = await PDFDocument.create();
    for (let i = 1; i <= 8; i++) {
      const page = pdfDoc.addPage([600, 840]);
      page.drawRectangle({
        x: 36 + i * 10,
        y: 250 + i * 15,
        width: 180,
        height: 110,
      });
    }
    const pdfBytes = await pdfDoc.save();
    const docId = 'pdf_portable_8pages';
    await persistPdfBinary(docId, pdfBytes);

    const pages = Array.from({ length: 8 }, (_, idx) => ({
      id: `p8_${idx + 1}`,
      pageNumber: idx + 1,
      title: `Page ${idx + 1}`,
      subtitle: '',
      content: `${idx + 1}쪽 원문 텍스트`,
      sourceDocId: docId,
      sourcePageNumber: idx + 1,
      renderedImageUri: idx === 0 ? 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=' : '',
    }));

    const pdfNoteId = useNoteStore.getState().addNote({
      title: '8쪽_연구보고서.pdf',
      pdfName: '8쪽_연구보고서.pdf',
      pdfDocUid: 'uid_portable_8p',
      pdfUri: `idb://stickycraft-pdf/${docId}`,
      pdfPages: pages,
      totalPages: 8,
      content: '1쪽 원문 텍스트',
      color: 'paper',
      images: [
        {
          id: 'img_p8_1',
          uri: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
          pageIndex: 8,
        },
      ],
      checklist: [],
      tags: ['보고서'],
      isPinned: false,
      isLocked: false,
      boardId: 'work',
      noteType: 'pdf',
    });

    // 음성 녹음 및 8쪽 발췌가 포함된 메모 추가
    const excerptNoteId = useNoteStore.getState().addNote({
      title: '8쪽 결론 발췌 및 음성 메모',
      content: '결론부 핵심 발췌와 녹음',
      color: 'yellow',
      images: [],
      checklist: [],
      tags: ['발췌'],
      isPinned: false,
      isLocked: false,
      boardId: 'work',
      noteType: 'text',
      audioNotes: [
        {
          id: 'aud_1',
          uri: 'data:audio/webm;base64,GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQRChYECGFOAZwH/////////',
          duration: 14,
          createdAt: '2026-11-28',
          title: '결론 코멘트 녹음',
        },
      ],
      excerptBlocks: [
        createExcerptBlock({
          id: 'ex_p8_1',
          excerptText: '8쪽 원문 텍스트',
          interpretation: '미방문 8쪽 복원 검증용 발췌',
          sourceLink: {
            sourceNoteId: pdfNoteId,
            sourceDocUid: 'uid_portable_8p',
            sourceDocName: '8쪽_연구보고서.pdf',
            sourcePageId: 'p8_8',
            fallbackPageNumber: 8,
          },
        }),
      ],
    });

    // 2. 첨부 포함 완전 백업 내보내기 및 사전 요약 정보(메모·PDF·사진·녹음·원본 바이너리·체크섬) 검증
    const backupJson = await useNoteStore.getState().exportCompleteProjectBackup();
    const inspection = inspectBackupPayload(backupJson, []);
    assert.equal(inspection.ok, true, '완전 백업 검증이 통과해야 합니다');
    assert.equal(inspection.preview.assetSummary.noteCount, 2);
    assert.equal(inspection.preview.assetSummary.pdfCount, 1);
    assert.equal(inspection.preview.assetSummary.imageCount, 1);
    assert.equal(inspection.preview.assetSummary.audioCount, 1);
    assert.equal(inspection.preview.assetSummary.pdfBinaryCount, 1);
    assert.equal(inspection.preview.assetSummary.missingAttachments.length, 0);

    // 3. 빈 저장소로 초기화 + 모든 메모리/스토리지 PDF 원본 바이너리 삭제
    await useNoteStore.getState().importAllData(JSON.stringify({ notes: [], boards: [] }));
    clearInMemoryPdfBinariesForReloadSimulation();
    h.storage.clear();
    assert.equal(useNoteStore.getState().notes.length, 0);
    assert.equal(await loadPdfBinary(docId), null, '복원 전 PDF 바이너리가 완전히 비워져야 합니다');

    // 4. 빈 저장소에 백업 복원 후 미방문 8쪽 원본 바이너리, 발췌 연결, 음성 메모 복원 확인
    const restoreOk = await useNoteStore.getState().importAllData(backupJson);
    assert.equal(restoreOk, true, '백업 복원이 성공해야 합니다');
    assert.equal(useNoteStore.getState().notes.length, 2);

    const restoredBinary = await loadPdfBinary(docId);
    assert.ok(restoredBinary, '복원 후 PDF 원본 바이너리가 즉시 복구되어야 합니다');
    assert.equal(restoredBinary.byteLength, pdfBytes.byteLength);

    // 한 번도 열지 않은 8쪽을 포함한 전체 PDF 내보내기가 원본 바이너리를 사용해 정상 동작해야 함
    const restoredPdfNote = useNoteStore.getState().notes.find((n) => n.id === pdfNoteId);
    const exportedBytes = await buildExportedPdfBytes({
      title: restoredPdfNote.title,
      pdfPages: restoredPdfNote.pdfPages,
      totalPages: 8,
      strokes: [],
      textBoxes: [],
      stamps: [],
      redactions: [],
      pageRotations: {},
      pageTemplates: {},
      paperTemplate: 'blank',
      watermark: { enabled: false, text: '', opacity: 0.15, color: '#000000' },
      headerFooter: { enabled: false, headerText: '', footerText: '', showPageNumbers: false },
      meta: { title: '8쪽_연구보고서', author: '', subject: '', keywords: '' },
      pageWidth: 600,
      pageHeight: 840,
    });
    const exportedDoc = await PDFDocument.load(exportedBytes);
    assert.equal(exportedDoc.getPageCount(), 8, '미방문 8쪽까지 모두 포함된 8쪽 PDF가 복원·내보내기되어야 합니다');

    // 발췌 링크와 녹음 메모가 그대로 동작하는지 확인
    const restoredExcerptNote = useNoteStore.getState().notes.find((n) => n.id === excerptNoteId);
    assert.equal(restoredExcerptNote.audioNotes.length, 1);
    assert.ok(restoredExcerptNote.audioNotes[0].uri.startsWith('data:audio/'));
    const linkRes = useNoteStore
      .getState()
      .openPdfSourceLink(restoredExcerptNote.excerptBlocks[0].sourceLink);
    assert.equal(linkRes.ok, true);
    assert.equal(useNoteStore.getState().pendingPdfTarget.pageNumber, 8);
  } finally {
    h.cleanup();
  }
});

test('4. 출처 포함 요약집 · 복습 카드(원문 삭제 후 스냅샷 보존) · 오늘 실행할 일 · 빠른 수집함 · 버전 복구 · 작업 공간 복원 검증', async () => {
  const h = createHarness();
  try {
    const { useNoteStore } = h.importTs('src/store/useNoteStore');
    const { createExcerptBlock } = h.importTs('src/utils/pdfSourceLink');
    const {
      getDueFlashcardsForToday,
      resolveFlashcardSourceInfo,
      collectActionableChecklistTasks,
    } = h.importTs('src/utils/knowledgeWorkflow');

    await useNoteStore.getState().importAllData(JSON.stringify({ notes: [], boards: [] }));

    // 1. 출처 포함 요약집 내보내기 (Citation-Included Summary Digest)
    const pdfId = useNoteStore.getState().addNote({
      title: '분산트랜잭션_논문.pdf',
      pdfName: '분산트랜잭션_논문.pdf',
      pdfDocUid: 'uid_dist_tx',
      pdfPages: [
        { id: 'tx_p1', pageNumber: 1, title: '2PC 개요', subtitle: '', content: '2단계 커밋 프로토콜' },
        { id: 'tx_p2', pageNumber: 2, title: 'Raft 합의', subtitle: '', content: '리더 선출과 로그 복제' },
      ],
      totalPages: 2,
      content: '2단계 커밋 프로토콜',
      color: 'paper',
      images: [],
      checklist: [],
      tags: ['논문'],
      isPinned: false,
      isLocked: false,
      boardId: 'work',
      noteType: 'pdf',
    });

    const summaryNoteId = useNoteStore.getState().addNote({
      title: '분산 합의 요약 노트',
      content: '논문 정리',
      color: 'yellow',
      images: [],
      checklist: [
        {
          id: 'todo_overdue',
          text: '어제까지 제출할 논문 요약',
          completed: false,
          dueDate: '2026-11-27',
          priority: 'high',
        },
        {
          id: 'todo_today',
          text: '오늘 복습할 Raft 알고리즘',
          completed: false,
          scheduledDate: '2026-11-28',
          priority: 'medium',
        },
        {
          id: 'todo_upcoming',
          text: '다음 주 발표 슬라이드 초안',
          completed: false,
          scheduledDate: '2026-12-02',
          priority: 'low',
        },
      ],
      tags: ['분산시스템'],
      isPinned: false,
      isLocked: false,
      boardId: 'work',
      noteType: 'text',
      excerptBlocks: [
        createExcerptBlock({
          id: 'ex_tx_1',
          excerptText: '코디네이터 장애 시 참여 노드가 블로킹될 수 있다.',
          interpretation: '2PC의 핵심 한계점',
          question: '3PC나 Paxos는 이를 어떻게 해결하는가?',
          isImportant: true,
          sourceLink: {
            sourceNoteId: pdfId,
            sourceDocUid: 'uid_dist_tx',
            sourceDocName: '분산트랜잭션_논문.pdf',
            sourcePageId: 'tx_p1',
            fallbackPageNumber: 1,
          },
        }),
      ],
    });

    const digestMd = useNoteStore.getState().exportCitationSummaryDigest({
      noteIds: [summaryNoteId],
      groupBy: 'by_source',
    });
    assert.ok(digestMd.includes('분산트랜잭션_논문'), '요약집에 원본 문서 제목이 포함되어야 합니다');
    assert.ok(digestMd.includes('P.1'), '요약집에 원본 페이지 번호가 포함되어야 합니다');
    assert.ok(digestMd.includes('2PC의 핵심 한계점'), '요약집에 내 해석이 포함되어야 합니다');
    assert.ok(digestMd.includes('3PC나 Paxos는 이를 어떻게 해결하는가?'), '요약집에 질문이 포함되어야 합니다');

    // 2. 복습 질문 카드 생성 · 일일 상한(12개) · 간격 조정 · 원문 삭제 후에도 스냅샷 유지 검증
    let card = useNoteStore.getState().createFlashcard({
      noteId: summaryNoteId,
      excerptBlockId: 'ex_tx_1',
      type: 'cloze',
      clozeTarget: '코디네이터 장애',
    });
    assert.ok(card);
    const cardId = card.id;
    assert.ok(card.frontPrompt.includes('[...]') || card.frontPrompt.includes('___') || !card.frontPrompt.includes('코디네이터 장애'), '빈칸(cloze) 질문 카드가 생성되어야 합니다');

    // 추가 카드 15개를 만들어 일일 복습 기본 상한(12개) 동작 확인
    for (let i = 0; i < 15; i++) {
      useNoteStore.getState().createFlashcard({
        noteId: summaryNoteId,
        type: 'qa',
        frontPrompt: `질문 ${i}`,
        backAnswer: `답변 ${i}`,
      });
    }
    const dueToday = getDueFlashcardsForToday(useNoteStore.getState().flashcards);
    assert.equal(dueToday.dueCards.length, 12, '하루 복습 기본 상한은 12개여야 합니다');
    assert.equal(dueToday.totalDueCount, 16);
    assert.equal(dueToday.deferredCount, 4);

    // 복습 평가 ('remembered') 시 다음 복습 간격이 증가해야 함
    useNoteStore.getState().reviewFlashcard(cardId, 'remembered');
    card = useNoteStore.getState().flashcards.find((c) => c.id === cardId);
    assert.ok(card.intervalDays >= 1);
    assert.equal(card.lastRating, 'remembered');

    // 원본 PDF를 영구 삭제한 뒤에도 복습 카드는 생성 시점 스냅샷을 유지해야 함
    useNoteStore.getState().permanentDeleteNote(pdfId);
    const resolvedCardSource = resolveFlashcardSourceInfo(
      useNoteStore.getState().notes,
      card
    );
    assert.equal(resolvedCardSource.canOpenLiveSource, false);
    assert.equal(resolvedCardSource.displayDocTitle, '분산트랜잭션_논문');
    assert.equal(resolvedCardSource.displayPageNumber, 1);
    assert.ok(resolvedCardSource.snapshotExcerptText.includes('코디네이터 장애'));

    // 3. 체크리스트 항목별 예정일·마감일 및 '오늘 실행할 일' 집계 + 완료 시 원본 메모 반영
    const taskBuckets = collectActionableChecklistTasks(
      useNoteStore.getState().notes,
      '2026-11-28'
    );
    assert.equal(taskBuckets.overdue.length, 1);
    assert.equal(taskBuckets.overdue[0].item.id, 'todo_overdue');
    assert.equal(taskBuckets.today.length, 1);
    assert.equal(taskBuckets.today[0].item.id, 'todo_today');
    assert.equal(taskBuckets.upcoming.length, 1);
    assert.equal(taskBuckets.upcoming[0].item.id, 'todo_upcoming');

    useNoteStore.getState().toggleChecklistItem(summaryNoteId, 'todo_today');
    const afterCompleteBuckets = collectActionableChecklistTasks(
      useNoteStore.getState().notes,
      '2026-11-28'
    );
    assert.equal(afterCompleteBuckets.today.length, 0, '완료 처리한 할 일은 오늘 할 일에서 즉시 완료 반영되어야 합니다');

    // 4. 빠른 수집함 (중복 URL 감지 및 기존 메모 이어 붙이기 + 일괄 정리)
    const clip1 = useNoteStore.getState().captureToQuickInbox({
      title: 'Raft 공식 사이트 요약',
      content: '첫 번째 발췌 문단',
      url: 'https://raft.github.io/?utm_source=test#section1',
      pageTitle: 'Raft Consensus Algorithm',
      selectedQuote: 'Raft is a consensus algorithm that is designed to be easy to understand.',
    });
    assert.equal(clip1.appendedToExisting, false);

    // 같은 URL(UTM 파라미터만 다른 경우)을 append_existing으로 수집하면 기존 메모에 이어 붙여야 함
    const clip2 = useNoteStore.getState().captureToQuickInbox({
      content: '두 번째 발췌 문단',
      url: 'https://raft.github.io/',
      selectedQuote: 'It is equivalent to Paxos in fault-tolerance and performance.',
      duplicateUrlAction: 'append_existing',
    });
    assert.equal(clip2.appendedToExisting, true);
    assert.equal(clip2.noteId, clip1.noteId, '동일 URL은 기존 수집 메모에 이어 붙여야 합니다');

    // 일괄 정리 (수집함 -> work 보드 이동 + 태그 부여)
    useNoteStore.getState().batchOrganizeInboxNotes([clip1.noteId], {
      boardId: 'work',
      addTags: ['합의알고리즘'],
    });
    const organizedClipNote = useNoteStore.getState().notes.find((n) => n.id === clip1.noteId);
    assert.equal(organizedClipNote.isInbox, false);
    assert.equal(organizedClipNote.boardId, 'work');
    assert.ok(organizedClipNote.tags.includes('합의알고리즘'));

    // 5. 메모별 변경 기록 (이전 버전을 새 사본으로 복구 시 다른 메모는 영향 없음)
    const snap = useNoteStore.getState().saveNoteVersionSnapshot(summaryNoteId, 'manual');
    assert.ok(snap);
    useNoteStore.getState().updateNote(summaryNoteId, {
      content: '실수로 덮어쓴 본문',
    });
    const noteCountBeforeRestore = useNoteStore.getState().notes.length;
    const restoredCopyId = useNoteStore
      .getState()
      .restoreNoteVersion(summaryNoteId, snap.id, 'as_copy');
    assert.ok(restoredCopyId);
    assert.equal(
      useNoteStore.getState().notes.length,
      noteCountBeforeRestore + 1,
      '새 사본으로 버전 복구 시 기존 메모들을 건드리지 않고 사본 메모가 추가되어야 합니다'
    );
    const restoredCopyNote = useNoteStore
      .getState()
      .notes.find((n) => n.id === restoredCopyId);
    assert.equal(restoredCopyNote.content, '논문 정리');

    // 6. 작업 공간 복원 (정상 복원 vs 잠긴 메모 vs 삭제된 메모 안전 처리)
    useNoteStore.getState().saveWorkspaceSession({
      activeBoardId: 'work',
      activeNoteId: summaryNoteId,
      activeEditorType: 'text',
      canvasScrollY: 240,
      canvasZoom: 1.25,
    });
    const normalSessionRes = useNoteStore.getState().restoreWorkspaceSession();
    assert.equal(normalSessionRes.restored, true);
    assert.equal(normalSessionRes.status, 'ok');

    // 대상 메모가 잠긴 경우: 잠금 해제창을 띄우고 본문을 바로 노출하지 않아야 함
    useNoteStore.getState().updateNote(summaryNoteId, { isLocked: true });
    const lockedSessionRes = useNoteStore.getState().restoreWorkspaceSession();
    assert.equal(lockedSessionRes.status, 'locked');
    assert.equal(useNoteStore.getState().isLockModalOpen, true);

    // 대상 메모가 삭제된 경우: 오류 없이 기본 화면으로 이동하고 안내 메시지를 반환해야 함
    useNoteStore.getState().deleteNote(summaryNoteId);
    const deletedSessionRes = useNoteStore.getState().restoreWorkspaceSession();
    assert.equal(deletedSessionRes.status, 'deleted');
    assert.ok(deletedSessionRes.message.includes('삭제'));
  } finally {
    h.cleanup();
  }
});
