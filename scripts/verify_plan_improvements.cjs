const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const storage = new Map();
const adapter = {
  async getItem(key) {
    return storage.get(key) ?? null;
  },
  async setItem(key, value) {
    storage.set(key, value);
  },
  async multiSet(entries) {
    entries.forEach(([k, v]) => storage.set(k, v));
  },
};

const originalLoad = Module._load;
Module._load = function (id, ...args) {
  if (id === '@react-native-async-storage/async-storage') return adapter;
  if (id === 'react-native') return { Platform: { OS: 'web' } };
  if (['expo-file-system/legacy', 'expo-sharing', 'expo-document-picker'].includes(id)) {
    return {};
  }
  return originalLoad.call(this, id, ...args);
};

require.extensions['.ts'] = (module, filename) =>
  module._compile(
    ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText,
    filename
  );

const { useNoteStore } = require('../src/store/useNoteStore.ts');
const {
  resolvePdfSourceLink,
  getEffectiveLockState,
} = require('../src/utils/pdfSourceLink.ts');
const {
  buildUnifiedSearchMatches,
  countMatchesByCategory,
  noteMatchesSearchQuery,
} = require('../src/utils/unifiedSearch.ts');
const { INITIAL_MOCK_NOTES } = require('../src/constants/mockData.ts');
const { startRealWebAudioRecording } = require('../src/utils/audioRecorder.ts');
const { renderRealPdfFile, PDFDocument } = require('../src/utils/pdfEngine.ts');
const { UI_MESSAGES } = require('../src/constants/uiMessages.ts');
const {
  computeInitialImageDisplaySize,
  computeAspectHeight,
} = require('../src/utils/imageClipboard.ts');
const {
  classifyPointerInput,
  isStylusEraserInput,
  resolveCanvasPointerAction,
  shouldCancelAccidentalStrokeOnSecondFinger,
  computeTwoFingerTransform,
  evaluateMultiFingerTap,
} = require('../src/utils/touchGestureEngine.ts');

const initialState = useNoteStore.getState();

function makeNote(overrides = {}) {
  return {
    id: 'note_' + Math.random().toString(36).slice(2, 8),
    title: '샘플 노트',
    content: '본문 내용',
    color: 'yellow',
    decoStyle: 'minimal',
    images: [],
    checklist: [],
    tags: [],
    isPinned: false,
    isLocked: false,
    boardId: 'ideas',
    canvasX: 40,
    canvasY: 40,
    zIndex: 1,
    rotation: 0,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    ...overrides,
  };
}

beforeEach(() => {
  storage.clear();
  useNoteStore.setState(initialState, true);
});

// ---------------------------------------------------------------------------
// 1. P0 · 음성 녹음 신뢰성 (합성 WAV 완전 제거 + 권한 거부/빈 오디오 차단)
// ---------------------------------------------------------------------------
function setupWebAudioMock(t, opts = {}) {
  const originals = ['navigator', 'MediaRecorder', 'FileReader'].map((k) => [
    k,
    Object.getOwnPropertyDescriptor(globalThis, k),
  ]);
  let stoppedTracks = 0;
  const fakeStream = {
    getTracks: () => [{ stop: () => stoppedTracks++ }],
  };

  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: opts.noMediaDevices
      ? {}
      : {
          mediaDevices: {
            getUserMedia: opts.getUserMedia || (async () => fakeStream),
          },
        },
  });

  if (opts.noMediaRecorder) {
    delete globalThis.MediaRecorder;
  } else {
    class MockMediaRecorder {
      constructor() {
        this.state = 'inactive';
        this.mimeType = 'audio/webm';
      }
      static isTypeSupported() {
        return true;
      }
      start() {
        this.state = 'recording';
      }
      stop() {
        this.state = 'inactive';
        queueMicrotask(() => {
          if (!opts.emptyBlob) {
            this.ondataavailable?.({
              data: new Blob(['real-mic-audio-bytes'], { type: 'audio/webm' }),
            });
          }
          this.onstop?.();
        });
      }
    }
    globalThis.MediaRecorder = MockMediaRecorder;
  }

  globalThis.FileReader = class {
    readAsDataURL(blob) {
      blob.text().then((txt) => {
        this.result = 'data:audio/webm;base64,' + Buffer.from(txt).toString('base64');
        this.onload?.();
      });
    }
  };

  t.after(() => {
    for (const [k, desc] of originals) {
      if (desc) Object.defineProperty(globalThis, k, desc);
      else delete globalThis[k];
    }
  });

  return { fakeStream, getStoppedTracks: () => stoppedTracks };
}

test('P0 Audio: AudioRecordingStudio source contains zero synthetic WAV fallback', () => {
  const src = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'components', 'AudioRecordingStudio.tsx'),
    'utf8'
  );
  assert.equal(src.includes('buildPlayableWavDataUrl'), false);
  assert.equal(src.includes('data:audio/wav;base64'), false);
});

test('P0 Audio: mic permission denial rejects cleanly and adds nothing', async (t) => {
  setupWebAudioMock(t, {
    getUserMedia: async () => {
      const err = new Error('Permission denied');
      err.name = 'NotAllowedError';
      throw err;
    },
  });
  await assert.rejects(
    startRealWebAudioRecording(),
    (err) => err.message === UI_MESSAGES.AUDIO_PERMISSION_DENIED
  );
});

test('P0 Audio: empty recorded blob rejects instead of creating synthetic WAV', async (t) => {
  const mock = setupWebAudioMock(t, { emptyBlob: true });
  const session = await startRealWebAudioRecording();
  await assert.rejects(
    session.stop(),
    (err) => err.message === UI_MESSAGES.AUDIO_RECORD_EMPTY
  );
  assert.equal(mock.getStoppedTracks(), 1);
});

test('P0 Audio: cancelling while permission pending releases late stream tracks', async (t) => {
  let resolveStream;
  const mock = setupWebAudioMock(t, {
    getUserMedia: () => new Promise((r) => (resolveStream = r)),
  });
  const controller = new AbortController();
  const pending = startRealWebAudioRecording(controller.signal);
  controller.abort();
  resolveStream(mock.fakeStream);
  await assert.rejects(pending, /취소/);
  assert.equal(mock.getStoppedTracks(), 1);
});

test('P0 Audio: valid recording produces durable data:audio URL and releases mic', async (t) => {
  const mock = setupWebAudioMock(t);
  const session = await startRealWebAudioRecording();
  const res = await session.stop();
  assert.ok(res.uri.startsWith('data:audio/webm;base64,'));
  assert.equal(
    Buffer.from(res.uri.split(',')[1], 'base64').toString(),
    'real-mic-audio-bytes'
  );
  assert.equal(mock.getStoppedTracks(), 1);
});

// ---------------------------------------------------------------------------
// 2. P0 · 잠긴 PDF 접근 보호 & 원문 링크 연결 상태
// ---------------------------------------------------------------------------
test('P0 Locked PDF: openPdfSourceLink requires PIN unlock before opening locked PDF', () => {
  const lockedPdf = makeNote({
    id: 'pdf_secret',
    title: '기밀 보고서.pdf',
    noteType: 'pdf',
    isLocked: true,
    lockPin: '1234',
    pdfPages: [
      { id: 'p1', pageNumber: 1, title: '표지', content: '비밀 내용 1' },
      { id: 'p2', pageNumber: 2, title: '재무', content: '비밀 재무 핵심 지표' },
    ],
  });
  useNoteStore.setState({ notes: [lockedPdf] });

  const link = {
    sourceNoteId: 'pdf_secret',
    sourceDocName: '기밀 보고서.pdf',
    sourcePageId: 'p2',
    fallbackPageNumber: 2,
    normRect: { x: 0.1, y: 0.2, width: 0.5, height: 0.2 },
    cropRect: { x: 72, y: 200, width: 360, height: 200 },
    excerptText: '비밀 재무 핵심 지표',
  };

  const res = useNoteStore.getState().openPdfSourceLink(link);
  assert.equal(res.status, 'locked');
  // 잠금 확인 없이 바로 열리면 안 됨
  assert.equal(useNoteStore.getState().activeEditorType, null);
  assert.equal(useNoteStore.getState().isLockModalOpen, true);
  assert.equal(useNoteStore.getState().lockTargetNote.id, 'pdf_secret');

  // PIN 인증 성공 시 해당 페이지로 정확히 열림
  useNoteStore.getState().lockCallback();
  assert.equal(useNoteStore.getState().activeEditorType, 'pdf');
  assert.equal(useNoteStore.getState().selectedNoteForDedicatedEditor.id, 'pdf_secret');
  assert.equal(useNoteStore.getState().pendingPdfTarget.pageNumber, 2);
});

test('P0 Locked PDF: excerpt note linked to locked PDF is protected in editor & search', () => {
  const lockedPdf = makeNote({
    id: 'pdf_locked_1',
    title: '계약서.pdf',
    noteType: 'pdf',
    isLocked: true,
    pdfPages: [{ id: 'pg_1', pageNumber: 1, title: '조항', content: '극비 위약금 조항' }],
  });
  const excerptNote = makeNote({
    id: 'note_excerpt_1',
    title: '계약서 발췌',
    content: '극비 위약금 조항 요약',
    isLocked: false,
    pdfSourceLink: {
      sourceNoteId: 'pdf_locked_1',
      sourceDocName: '계약서.pdf',
      sourcePageId: 'pg_1',
      fallbackPageNumber: 1,
      normRect: { x: 0, y: 0, width: 1, height: 0.2 },
      cropRect: { x: 0, y: 0, width: 100, height: 100 },
    },
  });
  useNoteStore.setState({ notes: [lockedPdf, excerptNote] });

  // 발췌 카드 자체도 원문 PDF 잠금 상태를 상속해 보호됨
  const lockState = getEffectiveLockState([lockedPdf, excerptNote], excerptNote);
  assert.equal(lockState.isProtected, true);
  assert.equal(lockState.reason, 'source_pdf');
  assert.equal(lockState.lockTarget.id, 'pdf_locked_1');

  // 본문 키워드 검색 시 잠긴 PDF의 발췌 본문이 노출되지 않음
  const hits = buildUnifiedSearchMatches([lockedPdf, excerptNote], '위약금');
  assert.equal(hits.length, 0);

  // 발췌 노트 열기 시도 시 PIN 잠금 모달이 먼저 표시됨
  useNoteStore.getState().openEditNoteEditor(excerptNote);
  assert.equal(useNoteStore.getState().activeEditorType, null);
  assert.equal(useNoteStore.getState().isLockModalOpen, true);
});

test('P0 Source Link Status: detects ambiguous same-name PDFs, trashed PDF, and deleted PDF', () => {
  const dupA = makeNote({ id: 'dup_a', title: '논문.pdf', noteType: 'pdf', pdfPages: [] });
  const dupB = makeNote({ id: 'dup_b', title: '논문.pdf', noteType: 'pdf', pdfPages: [] });
  const link = {
    sourceDocName: '논문.pdf',
    sourcePageId: 'unknown_page',
    fallbackPageNumber: 3,
    normRect: { x: 0, y: 0, width: 0.5, height: 0.2 },
    cropRect: { x: 0, y: 0, width: 100, height: 50 },
  };

  // 동일 이름 2개 -> ambiguous
  useNoteStore.setState({ notes: [dupA, dupB] });
  const amb = useNoteStore.getState().openPdfSourceLink(link);
  assert.equal(amb.ok, false);
  assert.equal(amb.status, 'ambiguous');
  assert.equal(useNoteStore.getState().pdfLinkIssue.candidates.length, 2);

  // 휴지통 이동 -> in_trash
  const trashed = makeNote({ id: 'tr_1', title: '논문.pdf', noteType: 'pdf', isDeleted: true });
  useNoteStore.setState({ notes: [trashed] });
  const inTrash = resolvePdfSourceLink([trashed], link);
  assert.equal(inTrash.status, 'in_trash');

  // 영구 삭제 -> missing
  const missing = resolvePdfSourceLink([], link);
  assert.equal(missing.status, 'missing');
});

// ---------------------------------------------------------------------------
// 3. P1 · PDF 오류 사유 및 대체 렌더 사유 명시
// ---------------------------------------------------------------------------
test('P1 PDF Engine: rejects corrupt non-PDF bytes with clear Korean reason', async () => {
  const badBytes = new TextEncoder().encode('not-a-pdf-file');
  await assert.rejects(
    renderRealPdfFile({ name: 'broken.pdf', bytes: badBytes }),
    (err) => err.message === UI_MESSAGES.PDF_OPEN_INVALID
  );
});

test('P1 PDF Engine: valid PDF without browser PDF.js reports explicit fallbackReason & accurate pages', async () => {
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]);
  doc.addPage([595, 842]);
  doc.addPage([595, 842]);
  const bytes = await doc.save();

  const parsed = await renderRealPdfFile({ name: 'report.pdf', bytes });
  assert.equal(parsed.usedRealRenderer, false);
  assert.equal(parsed.pages.length, 3);
  assert.ok(parsed.fallbackReason && parsed.fallbackReason.length > 10);
});

// ---------------------------------------------------------------------------
// 4. P1 · 통합 검색 전체 결과 (8건 제한 없음) & 카테고리 필터/스크롤 복원
// ---------------------------------------------------------------------------
test('P1 Search: returns all 15+ matches without 8-item cap and categorizes accurately', () => {
  const manyNotes = [];
  // 일반 메모 5건
  for (let i = 1; i <= 5; i++) {
    manyNotes.push(
      makeNote({
        id: `m_${i}`,
        title: `회의록 ${i}`,
        content: `핵심키워드 논의 사항 ${i}`,
      })
    );
  }
  // PDF 본문 6쪽 + 텍스트 상자 주석 2건 + 댓글 1건
  manyNotes.push(
    makeNote({
      id: 'pdf_big',
      title: '설계문서.pdf',
      noteType: 'pdf',
      pdfPages: Array.from({ length: 6 }, (_, idx) => ({
        id: `pg_${idx + 1}`,
        pageNumber: idx + 1,
        title: `챕터 ${idx + 1}`,
        content: `핵심키워드 본문 설명 ${idx + 1}쪽`,
      })),
      textBoxes: [
        { id: 'tb1', x: 10, y: 10, text: '핵심키워드 주석1', fontSize: 16, color: '#000', pageIndex: 2 },
        { id: 'tb2', x: 20, y: 20, text: '핵심키워드 주석2', fontSize: 16, color: '#000', pageIndex: 4 },
      ],
      pdfComments: [
        {
          id: 'cm1',
          pageIndex: 3,
          x: 50,
          y: 50,
          resolved: false,
          createdAt: Date.now(),
          messages: [{ id: 'msg1', author: '검토자', text: '핵심키워드 댓글 검토', createdAt: Date.now() }],
        },
      ],
    })
  );
  // 발췌 스티커 2건
  for (let i = 1; i <= 2; i++) {
    manyNotes.push(
      makeNote({
        id: `ex_${i}`,
        title: `발췌 ${i}`,
        content: `핵심키워드 발췌문 ${i}`,
        pdfSourceLink: {
          sourceNoteId: 'pdf_big',
          sourceDocName: '설계문서.pdf',
          sourcePageId: `pg_${i}`,
          fallbackPageNumber: i,
          normRect: { x: 0, y: 0, width: 0.5, height: 0.2 },
          cropRect: { x: 0, y: 0, width: 100, height: 50 },
        },
      })
    );
  }

  const matches = buildUnifiedSearchMatches(manyNotes, '핵심키워드');
  assert.equal(matches.length, 16); // 5 memo + 6 pdf_text + 3 annotation + 2 excerpt
  const counts = countMatchesByCategory(matches);
  assert.equal(counts.all, 16);
  assert.equal(counts.memo, 5);
  assert.equal(counts.pdf_text, 6);
  assert.equal(counts.annotation, 3);
  assert.equal(counts.excerpt, 2);

  // 스토어에 검색 필터 및 스크롤 위치가 저장/복원됨
  useNoteStore.getState().setSearchCategoryFilter('pdf_text');
  useNoteStore.getState().setSearchScrollOffset(420);
  assert.equal(useNoteStore.getState().searchCategoryFilter, 'pdf_text');
  assert.equal(useNoteStore.getState().searchScrollOffset, 420);
});

// ---------------------------------------------------------------------------
// 5. 알람 점검 & 앱 방향 설정
// ---------------------------------------------------------------------------
test('Alarms: catches overdue alarms after background/relaunch and advances repeating reminders', () => {
  const overdueDaily = makeNote({
    id: 'alarm_daily',
    title: '매일 복약 알림',
    reminder: { date: '2024-01-01', time: '09:00', repeat: 'daily', isCompleted: false },
  });
  const archivedAlarm = makeNote({
    id: 'alarm_arch',
    isArchived: true,
    reminder: { date: '2024-01-01', time: '08:00', isCompleted: false },
  });
  useNoteStore.setState({ notes: [archivedAlarm, overdueDaily] });

  useNoteStore.getState().checkPendingAlarms();
  assert.equal(useNoteStore.getState().activeAlarmNote?.id, 'alarm_daily');

  useNoteStore.getState().dismissAlarm('alarm_daily');
  assert.equal(useNoteStore.getState().activeAlarmNote, null);
  const updated = useNoteStore.getState().notes.find((n) => n.id === 'alarm_daily');
  assert.equal(updated.reminder.isCompleted, false);
  assert.ok(updated.reminder.date > '2024-01-01');
});

test('Layout config: app.json allows landscape orientation for tablet split-screen', () => {
  const appJson = JSON.parse(
    fs.readFileSync(path.join(__dirname, '..', 'app.json'), 'utf8')
  );
  assert.equal(appJson.expo.orientation, 'default');
});

test('Wave 2 UX: GridView search parity matches sample PDF text & blocks locked content', () => {
  const samplePdf = INITIAL_MOCK_NOTES.find((n) => n.noteType === 'pdf');
  assert.ok(samplePdf, 'sample PDF mock note should exist');

  const unifiedHits = buildUnifiedSearchMatches(INITIAL_MOCK_NOTES, '프로젝트');
  assert.ok(unifiedHits.length >= 1, 'unified search should match sample PDF page text');
  assert.equal(
    noteMatchesSearchQuery(INITIAL_MOCK_NOTES, samplePdf, '프로젝트'),
    true,
    'GridView search filter must match the same PDF note'
  );

  const lockedPdf = { ...samplePdf, id: 'locked_sample_pdf', isLocked: true };
  assert.equal(
    noteMatchesSearchQuery([lockedPdf], lockedPdf, '프로젝트'),
    false,
    'locked PDF body text must not leak through GridView search'
  );
});

test('Wave 2 UX: mock notes have no broken external audio URLs or checklist duplication, and lunar defaults to key_days', () => {
  for (const n of INITIAL_MOCK_NOTES) {
    for (const audio of n.audioNotes || []) {
      assert.equal(
        audio.uri.includes('actions.google.com'),
        false,
        'broken external ORB audio URL must not exist in mock data'
      );
    }
  }
  const checklistDemo = INITIAL_MOCK_NOTES.find((n) => n.id === 'note-checklist-demo');
  assert.ok(checklistDemo);
  assert.equal(checklistDemo.content.includes('[x]'), false);
  assert.equal(checklistDemo.content.includes('[ ]'), false);
  assert.equal(useNoteStore.getState().lunarDisplayMode, 'key_days');
});

test('Wave 3 Image Sizing: scales 4K/portrait/small clipboard images cleanly while locking aspect ratio', () => {
  // 4K 16:9 screenshot -> comfortable 260x146 default in text note
  const uhd = computeInitialImageDisplaySize(3840, 2160, { maxWidth: 260, maxHeight: 220 });
  assert.equal(uhd.width, 260);
  assert.equal(uhd.height, 146);

  // Tall vertical capture -> constrained by maxHeight without collapsing too narrow
  const tall = computeInitialImageDisplaySize(800, 2400, { maxWidth: 260, maxHeight: 220 });
  assert.ok(tall.width >= 96 && tall.width <= 260);
  assert.ok(tall.height <= 275);

  // Already small image -> stays natural size (never upscaled awkwardly)
  const small = computeInitialImageDisplaySize(140, 90, { maxWidth: 260, maxHeight: 220 });
  assert.equal(small.width, 140);
  assert.equal(small.height, 90);

  // Aspect-ratio lock during manual drag resize (e.g. resized to 400px wide)
  const resizedH = computeAspectHeight(400, 3840, 2160);
  assert.equal(resizedH, 225);
});

test('Wave 3 Boards: renameBoard updates custom board name & icon while protecting all board', () => {
  useNoteStore.getState().addBoard('자료구조', 'Folder');
  const created = useNoteStore.getState().boards.find((b) => b.name === '자료구조');
  assert.ok(created);

  useNoteStore.getState().renameBoard(created.id, '2026 알고리즘', 'BookOpen');
  const renamed = useNoteStore.getState().boards.find((b) => b.id === created.id);
  assert.equal(renamed.name, '2026 알고리즘');
  assert.equal(renamed.icon, 'BookOpen');

  // 'all' board cannot be renamed
  useNoteStore.getState().renameBoard('all', '임의이름');
  assert.equal(useNoteStore.getState().boards.find((b) => b.id === 'all').name, '전체 메모');
});

// ---------------------------------------------------------------------------
// 6. 전용 펜(스타일러스) 우선 모드 · 멀티터치 제스처 · 햅틱 설정
// ---------------------------------------------------------------------------
test('Stylus & Touch Engine: separates pen=draw, finger=pan in stylusOnlyMode, and blocks palm', () => {
  assert.equal(classifyPointerInput({ pointerType: 'pen' }), 'pen');
  assert.equal(classifyPointerInput({ touchType: 'stylus' }), 'pen');
  assert.equal(classifyPointerInput({ pointerType: 'touch', width: 10, height: 10 }), 'touch');
  assert.equal(classifyPointerInput({ pointerType: 'touch', width: 42, height: 42 }), 'palm');
  assert.equal(classifyPointerInput({ majorRadius: 24 }), 'palm');
  assert.equal(isStylusEraserInput({ pointerType: 'pen', buttons: 32 }), true);
  assert.equal(isStylusEraserInput({ pointerType: 'pen', button: 5 }), true);

  // 전용 펜 모드 ON: 펜=필기, 손가락 1개=화면 이동(pan), 손바닥=무시, 2손가락=이동/확대
  assert.equal(
    resolveCanvasPointerAction({ kind: 'pen', activeTouchCount: 1, stylusOnlyMode: true }),
    'draw'
  );
  assert.equal(
    resolveCanvasPointerAction({ kind: 'touch', activeTouchCount: 1, stylusOnlyMode: true }),
    'pan'
  );
  assert.equal(
    resolveCanvasPointerAction({ kind: 'palm', activeTouchCount: 1, stylusOnlyMode: true }),
    'ignore'
  );
  assert.equal(
    resolveCanvasPointerAction({ kind: 'touch', activeTouchCount: 2, stylusOnlyMode: true }),
    'pinch-pan'
  );

  // 일반 터치 겸용 모드 OFF: 1손가락=필기, 2손가락=이동/확대
  assert.equal(
    resolveCanvasPointerAction({ kind: 'touch', activeTouchCount: 1, stylusOnlyMode: false }),
    'draw'
  );
  assert.equal(
    resolveCanvasPointerAction({ kind: 'touch', activeTouchCount: 2, stylusOnlyMode: false }),
    'pinch-pan'
  );
});

test('Multi-Touch Pan/Pinch & Tap Gestures: simultaneous pan+zoom, 100% snap, accidental stroke guard, 2/3-finger tap', () => {
  assert.equal(
    shouldCancelAccidentalStrokeOnSecondFinger({ strokePointCount: 2, strokeElapsedMs: 80 }),
    true
  );
  assert.equal(
    shouldCancelAccidentalStrokeOnSecondFinger({ strokePointCount: 25, strokeElapsedMs: 650 }),
    false
  );

  // 두 손가락이 벌어지며 우하단으로 이동 -> 줌 확대 + panDelta 양수
  const tfZoomIn = computeTwoFingerTransform({
    p1: { x: 100, y: 100 },
    p2: { x: 300, y: 100 }, // dist 200 (startDist 100 -> 2.0x)
    prevMid: { x: 180, y: 90 },
    startDist: 100,
    startZoom: 1.0,
    prevZoom: 1.0,
  });
  assert.equal(tfZoomIn.nextZoom, 2.0);
  assert.equal(tfZoomIn.panDeltaX, 20);
  assert.equal(tfZoomIn.panDeltaY, 10);

  // 100% 근처를 지나갈 때 자석 스냅 + 햅틱 트리거 신호(snappedToOne)
  const tfSnap = computeTwoFingerTransform({
    p1: { x: 100, y: 100 },
    p2: { x: 202, y: 100 }, // 1.02x -> snaps to 1.0
    prevMid: { x: 151, y: 100 },
    startDist: 100,
    startZoom: 1.0,
    prevZoom: 1.15,
  });
  assert.equal(tfSnap.nextZoom, 1.0);
  assert.equal(tfSnap.snappedToOne, true);

  // 2손가락 빠른 탭 -> Undo, 3손가락 빠른 탭 -> Redo, 드래그/긴 터치는 무시
  assert.equal(evaluateMultiFingerTap({ maxFingerCount: 2, durationMs: 140, maxTravelPx: 5 }), 'undo');
  assert.equal(evaluateMultiFingerTap({ maxFingerCount: 3, durationMs: 180, maxTravelPx: 6 }), 'redo');
  assert.equal(evaluateMultiFingerTap({ maxFingerCount: 2, durationMs: 140, maxTravelPx: 45 }), null);
  assert.equal(evaluateMultiFingerTap({ maxFingerCount: 2, durationMs: 500, maxTravelPx: 4 }), null);

  // 스토어 설정 토글 확인
  useNoteStore.getState().setStylusOnlyMode(true);
  useNoteStore.getState().setHapticsEnabled(false);
  assert.equal(useNoteStore.getState().stylusOnlyMode, true);
  assert.equal(useNoteStore.getState().hapticsEnabled, false);
});
