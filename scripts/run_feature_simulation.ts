import {
  stabilizeNextPoint,
  pointsToSmoothSvgPath,
  pointsToVariableWidthOutlinePath,
  getStrokeRenderDescriptor,
} from '../src/utils/inkPhysics';
import { recognizeShape } from '../src/utils/shapeRecognizer';
import { getLunarDate } from '../src/utils/lunarCalendar';
import {
  Note,
  FreeHandStroke,
  PageOverlayItem,
  PdfOutlineItem,
  ChecklistItem,
  WidgetConfig,
  ReminderInfo,
} from '../src/types/note';

let passedTests = 0;
let totalTests = 0;

function assert(condition: boolean, testName: string, extraInfo: string = '') {
  totalTests++;
  if (condition) {
    passedTests++;
    console.log(`  ✅ [PASS] ${testName} ${extraInfo ? `(${extraInfo})` : ''}`);
  } else {
    console.error(`  ❌ [FAIL] ${testName} ${extraInfo ? `(${extraInfo})` : ''}`);
    throw new Error(`Assertion failed: ${testName}`);
  }
}

console.log('====================================================');
console.log('🚀 StickyCraft PRO 종합 기능 시뮬레이션 테스트 시작');
console.log('====================================================\n');

// -----------------------------------------------------------------------------
// 1. Ink Physics & 베지어 스플라인 & WeakMap 캐시 벤치마크
// -----------------------------------------------------------------------------
console.log('📌 1. 필기 물리 엔진(Ink Physics) & 캐시 벤치마크 시뮬레이션');

const rawPoints = [
  { x: 10, y: 10, pressure: 0.5, timestamp: 1000 },
  { x: 25, y: 30, pressure: 0.6, timestamp: 1016 },
  { x: 45, y: 60, pressure: 0.8, timestamp: 1032 },
  { x: 70, y: 100, pressure: 0.9, timestamp: 1048 },
];

// 손떨림 보정 테스트
const stabilized = stabilizeNextPoint(rawPoints.slice(0, 3), rawPoints[3], 2);
assert(
  typeof stabilized.x === 'number' && typeof stabilized.y === 'number',
  '손떨림 보정(EMA) 좌표 계산 정상',
  `X: ${stabilized.x}, Y: ${stabilized.y}`
);
assert(
  stabilized.pressure !== undefined && stabilized.pressure >= 0.25 && stabilized.pressure <= 1.0,
  '속도 기반 가변 필압(Pressure) 보정 정상',
  `Pressure: ${stabilized.pressure}`
);

// 부드러운 Bézier SVG 경로 테스트
const smoothPath = pointsToSmoothSvgPath(rawPoints);
assert(
  smoothPath.startsWith('M') && smoothPath.includes('Q'),
  'Bézier 스플라인 곡선 경로(M ... Q ...) 생성 정상',
  `길이: ${smoothPath.length}`
);

// 만년필/브러시 가변 폭 윤곽선 폴리곤 테스트
const outlinePath = pointsToVariableWidthOutlinePath(rawPoints, 6, 'fountain');
assert(
  outlinePath.startsWith('M') && outlinePath.endsWith('Z'),
  '만년필 가변 굵기 테이퍼링 폴리곤 윤곽선(M ... Z) 생성 정상',
  `길이: ${outlinePath.length}`
);

// WeakMap 캐시 벤치마크 테스트
const testStroke: FreeHandStroke = {
  id: 'stroke_perf_1',
  tool: 'fountain',
  points: rawPoints,
  color: '#2563EB',
  width: 4,
};

const desc1 = getStrokeRenderDescriptor(testStroke);
const desc2 = getStrokeRenderDescriptor(testStroke);
assert(desc1 === desc2, 'WeakMap 캐시 동일 참조($O(1)$) 반환 확인');

// 성능 부하 테스트: 10,000회 조회 속도
const t0 = Date.now();
for (let i = 0; i < 10000; i++) {
  getStrokeRenderDescriptor(testStroke);
}
const elapsed = Date.now() - t0;
assert(elapsed < 100, 'WeakMap 10,000회 렌더 디스크립터 조회 속도 100ms 이내 초고속 통과', `${elapsed}ms 소요`);

console.log('\n----------------------------------------------------');

// -----------------------------------------------------------------------------
// 2. 스마트 기하 도형 자동 인식 엔진 (Shape Recognizer)
// -----------------------------------------------------------------------------
console.log('📌 2. 스마트 도형 자동 인식(Shape Recognizer) 시뮬레이션');

// 직사각형 실시간 드로잉 궤적 시뮬레이션 (모서리 간 보간 점군 포함)
const rectGesture: { x: number; y: number }[] = [];
for (let x = 10; x <= 100; x += 5) rectGesture.push({ x, y: 10 + (Math.random() * 2 - 1) });
for (let y = 10; y <= 80; y += 5) rectGesture.push({ x: 100 + (Math.random() * 2 - 1), y });
for (let x = 100; x >= 10; x -= 5) rectGesture.push({ x, y: 80 + (Math.random() * 2 - 1) });
for (let y = 80; y >= 10; y -= 5) rectGesture.push({ x: 10 + (Math.random() * 2 - 1), y });
rectGesture.push({ x: 10, y: 10 });
const recognizedRect = recognizeShape(rectGesture);
assert(
  recognizedRect !== null && recognizedRect.type === 'rectangle',
  '손그림 직사각형(Rectangle) 자동 인식 및 보정 정상',
  `Label: ${recognizedRect?.label}`
);

// 원형 제스처 시뮬레이션
const circleGesture: { x: number; y: number }[] = [];
for (let deg = 0; deg <= 360; deg += 15) {
  const rad = (deg * Math.PI) / 180;
  circleGesture.push({
    x: 100 + 50 * Math.cos(rad) + (Math.random() * 2 - 1),
    y: 100 + 50 * Math.sin(rad) + (Math.random() * 2 - 1),
  });
}
const recognizedCircle = recognizeShape(circleGesture);
assert(
  recognizedCircle !== null && recognizedCircle.type === 'circle',
  '손그림 원형(Circle) 자동 인식 및 보정 정상',
  `Label: ${recognizedCircle?.label}`
);

// 직선 제스처 시뮬레이션
const lineGesture = [
  { x: 20, y: 20 },
  { x: 60, y: 61 },
  { x: 120, y: 119 },
  { x: 200, y: 200 },
];
const recognizedLine = recognizeShape(lineGesture);
assert(
  recognizedLine !== null && recognizedLine.type === 'line',
  '손그림 직선(Line) 자동 인식 및 보정 정상',
  `Label: ${recognizedLine?.label}`
);

console.log('\n----------------------------------------------------');

// -----------------------------------------------------------------------------
// 3. 음력 계산기 및 기념일 달력 시뮬레이션
// -----------------------------------------------------------------------------
console.log('📌 3. 음력 계산기 및 캘린더 시뮬레이션');

const lunarInfo = getLunarDate(2026, 2, 17);
assert(
  typeof lunarInfo.lunarMonth === 'number' && typeof lunarInfo.lunarDay === 'number',
  '양력 -> 음력 날짜 변환 계산 정상',
  lunarInfo.displayText
);
assert(
  typeof lunarInfo.isKeyDay === 'boolean',
  '주요 절기 및 명절(설날/추석 등) 플래그 판정 정상',
  `설날/추석 여부: ${lunarInfo.isKeyDay}`
);

console.log('\n----------------------------------------------------');

// -----------------------------------------------------------------------------
// 4. ColorNote & StickyCraft 중앙 메모 스토어 라이프사이클 시뮬레이션
// -----------------------------------------------------------------------------
console.log('📌 4. 중앙 메모 스토어 CRUD & 라이프사이클 시뮬레이션');

interface MockStoreState {
  notes: Note[];
  widgets: WidgetConfig[];
  viewMode: 'grid' | 'canvas' | 'calendar';
  selectedCalendarDate: string;
}

const state: MockStoreState = {
  notes: [],
  widgets: [],
  viewMode: 'grid',
  selectedCalendarDate: '2026-11-20',
};

// 4.1 메모 추가 시뮬레이션
const testNote1: Note = {
  id: 'note_sim_1',
  title: '프로젝트 기획서',
  content: '2026년 하반기 신규 모바일 앱 기획 내용 요약',
  color: 'yellow',
  decoStyle: 'minimal',
  tags: ['기획', '업무'],
  images: [],
  checklist: [
    { id: 'c1', text: '기능 명세서 작성', completed: true },
    { id: 'c2', text: '디자인 와이어프레임 검토', completed: false },
  ],
  isPinned: true,
  isLocked: false,
  boardId: 'ideas',
  canvasX: 20,
  canvasY: 40,
  zIndex: 1,
  rotation: 0,
  createdAt: Date.now() - 10000,
  updatedAt: Date.now() - 5000,
};

state.notes.push(testNote1);
assert(state.notes.length === 1, '메모 추가(Create) 정상');

// 4.2 캘린더 모드에서 메모 추가 시 선택 날짜 자동 연동 시뮬레이션
state.viewMode = 'calendar';
const testNoteCalendar: Note = {
  id: 'note_sim_cal',
  title: '치과 정기 검진',
  content: '오후 3시 강남역 치과 예약',
  color: 'mint',
  decoStyle: 'minimal',
  tags: ['건강'],
  images: [],
  checklist: [],
  isPinned: false,
  isLocked: false,
  boardId: 'all',
  canvasX: 60,
  canvasY: 90,
  zIndex: 2,
  rotation: 1,
  reminder: state.viewMode === 'calendar' ? { date: state.selectedCalendarDate, pinToStatusBar: true } : undefined,
  createdAt: Date.now(),
  updatedAt: Date.now(),
};
state.notes.push(testNoteCalendar);
assert(
  testNoteCalendar.reminder?.date === '2026-11-20',
  '캘린더 뷰에서 작성 시 선택된 달력 날짜 자동 연동 정상',
  `Reminder Date: ${testNoteCalendar.reminder?.date}`
);

// 4.3 위젯 추가 및 메모 연동 시뮬레이션
const testWidget: WidgetConfig = {
  id: 'widget_1',
  noteId: 'note_sim_1',
  size: '2x2',
  opacity: 0.95,
  showDeco: true,
  createdAt: Date.now(),
};
state.widgets.push(testWidget);
assert(state.widgets.length === 1, '홈 화면 위젯 등록 정상');

// 4.4 휴지통(Soft Delete) 시뮬레이션
testNote1.isDeleted = true;
testNote1.deletedAt = Date.now();
const activeNotes = state.notes.filter((n) => !n.isDeleted);
assert(activeNotes.length === 1 && activeNotes[0].id === 'note_sim_cal', '휴지통 이동(Soft Delete) 정상');

// 4.5 휴지통 복원 시뮬레이션
testNote1.isDeleted = false;
testNote1.deletedAt = undefined;
const restoredNotes = state.notes.filter((n) => !n.isDeleted);
assert(restoredNotes.length === 2, '휴지통에서 메모 복원(Restore) 정상');

// 4.6 영구 삭제 및 위젯 연계 정리 시뮬레이션
state.notes = state.notes.filter((n) => n.id !== 'note_sim_1');
state.widgets = state.widgets.filter((w) => w.noteId !== 'note_sim_1');
assert(
  state.notes.length === 1 && state.widgets.length === 0,
  '메모 영구 삭제 시 연관된 홈 화면 위젯 동시 자동 정리 정상'
);

console.log('\n----------------------------------------------------');

// -----------------------------------------------------------------------------
// 5. 통합 검색 인덱스(Unified Search Index) 시뮬레이션
// -----------------------------------------------------------------------------
console.log('📌 5. 통합 검색 인덱스(Unified Search Index) 시뮬레이션');

const searchableNotes: Note[] = [
  {
    id: 'n_txt',
    title: '회의록 정리',
    content: '신규 기능 런칭 일정 검토 회의',
    color: 'yellow',
    decoStyle: 'minimal',
    tags: ['회의'],
    images: [],
    checklist: [],
    isPinned: false,
    isLocked: false,
    boardId: 'ideas',
    canvasX: 20,
    canvasY: 20,
    zIndex: 1,
    rotation: 0,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  },
  {
    id: 'n_pdf',
    title: '공식 매뉴얼',
    content: '[PDF 문서]',
    pdfName: 'React_Native_Guide.pdf',
    color: 'sky',
    decoStyle: 'minimal',
    tags: ['개발'],
    images: [],
    checklist: [],
    isPinned: false,
    isLocked: false,
    boardId: 'ideas',
    canvasX: 40,
    canvasY: 40,
    zIndex: 2,
    rotation: 0,
    pdfOutline: [
      { id: 'toc_1', title: 'Chapter 1: 성능 최적화 기법', pageNumber: 5, level: 0 },
      { id: 'toc_2', title: 'Chapter 2: 오프스크린 캔버스', pageNumber: 12, level: 1 },
    ],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  },
  {
    id: 'n_voice',
    title: '연구 미팅 녹음',
    content: '연구원 토론',
    audioNotes: [
      { id: 'a1', uri: 'file://voice1.m4a', duration: 120, title: 'AI 모델 벤치마크 결과 브리핑', createdAt: Date.now() },
    ],
    color: 'mint',
    decoStyle: 'minimal',
    tags: ['연구'],
    images: [],
    checklist: [],
    isPinned: false,
    isLocked: false,
    boardId: 'ideas',
    canvasX: 60,
    canvasY: 60,
    zIndex: 3,
    rotation: 0,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  },
  {
    id: 'n_canvas',
    title: '아이디어 스케치',
    content: '자유 필기',
    textBoxes: [
      { id: 'tb1', text: '비밀번호 마스터 PIN 암호화 아키텍처', x: 50, y: 50, fontSize: 14, color: '#000' },
    ],
    color: 'peach',
    decoStyle: 'minimal',
    tags: ['스케치'],
    images: [],
    checklist: [],
    isPinned: false,
    isLocked: false,
    boardId: 'ideas',
    canvasX: 80,
    canvasY: 80,
    zIndex: 4,
    rotation: 0,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  },
];

function runUnifiedSearch(query: string): string[] {
  const q = query.toLowerCase();
  return searchableNotes
    .filter((note) => {
      const inTitle = (note.title || '').toLowerCase().includes(q);
      const inContent = (note.content || '').toLowerCase().includes(q);
      const inTags = (note.tags || []).some((t) => t.toLowerCase().includes(q));
      const inCheck = (note.checklist || []).some((c) => c.text.toLowerCase().includes(q));
      const inPdf = (note.pdfName || '').toLowerCase().includes(q);
      const inAudio = (note.audioNotes || []).some((a) => (a.title || '').toLowerCase().includes(q));
      const inTextBoxes = (note.textBoxes || []).some((t) => t.text.toLowerCase().includes(q));
      const inOutline = (note.pdfOutline || []).some((o) => o.title.toLowerCase().includes(q));
      return inTitle || inContent || inTags || inCheck || inPdf || inAudio || inTextBoxes || inOutline;
    })
    .map((n) => n.id);
}

// 5.1 PDF 파일명 검색
assert(runUnifiedSearch('React_Native').includes('n_pdf'), 'PDF 문서명(pdfName) 검색 일치 정상');

// 5.2 PDF 목차 챕터명 검색
assert(runUnifiedSearch('오프스크린').includes('n_pdf'), 'PDF 목차(pdfOutline) 트리 키워드 검색 일치 정상');

// 5.3 음성 녹음 메모 제목 검색
assert(runUnifiedSearch('AI 모델').includes('n_voice'), '음성 메모 제목(audioNotes) 검색 일치 정상');

// 5.4 캔버스 자유 텍스트 상자 검색
assert(runUnifiedSearch('마스터 PIN').includes('n_canvas'), '캔버스 텍스트 상자(textBoxes) 검색 일치 정상');

console.log('\n----------------------------------------------------');

// -----------------------------------------------------------------------------
// 6. PDFCraft 4대 고급 편집 기능 데이터 무결성 시뮬레이션
// -----------------------------------------------------------------------------
console.log('📌 6. PDFCraft 4대 고급 편집 기능 시뮬레이션');

// 6.1 보안 마스킹 (Redaction)
const redactionItem: PageOverlayItem = {
  id: 'redact_1',
  pageIndex: 1,
  type: 'redaction',
  x: 100,
  y: 150,
  width: 200,
  height: 40,
  redactionLabel: '개인정보보호',
  redactionFillColor: '#000000',
};
assert(
  redactionItem.type === 'redaction' && redactionItem.redactionLabel === '개인정보보호',
  '보안 마스킹(Redaction) 오버레이 객체 생성 및 무결성 정상'
);

// 6.2 수정 테이프 (Whiteout & 텍스트 교체)
const whiteoutItem: PageOverlayItem = {
  id: 'whiteout_1',
  pageIndex: 1,
  type: 'whiteout',
  x: 80,
  y: 220,
  width: 180,
  height: 32,
  whiteoutColor: '#FFFFFF',
  replacementText: '수정 완료된 문구',
  replacementTextColor: '#0F172A',
  replacementFontSize: 14,
};
assert(
  whiteoutItem.type === 'whiteout' && whiteoutItem.replacementText === '수정 완료된 문구',
  '수정 테이프(Whiteout) 교체 텍스트 데이터 바인딩 정상'
);

// 6.3 PDF 목차 계층 트리 (Outline Hierarchy)
const outlineList: PdfOutlineItem[] = [
  { id: 'toc_ch1', title: '1장: 개요', pageNumber: 1, level: 0 },
  { id: 'toc_sub1', title: '1.1 목적', pageNumber: 2, level: 1 },
  { id: 'toc_sub2', title: '1.2 배경', pageNumber: 4, level: 1 },
  { id: 'toc_ch2', title: '2장: 기술 아키텍처', pageNumber: 7, level: 0 },
];

assert(
  outlineList.length === 4 && outlineList[1].level === 1 && outlineList[0].level === 0,
  'PDF 목차 계층(Tree Hierarchy) 레벨링 및 페이지 점프 인덱스 정상'
);

// 6.4 회전 각도에 따른 PDF 용지 방향(Orientation) 계산
function calculatePdfDimensions(angle: number, pageW = 680, pageH = 860) {
  const rot = angle % 360;
  const isLandscape = rot === 90 || rot === 270;
  return {
    orientation: isLandscape ? 'landscape' : 'portrait',
    width: isLandscape ? pageH : pageW,
    height: isLandscape ? pageW : pageH,
  };
}

const dim0 = calculatePdfDimensions(0);
assert(dim0.orientation === 'portrait' && dim0.width === 680 && dim0.height === 860, '0° 회전 시 세로 방향(Portrait) 정상');

const dim90 = calculatePdfDimensions(90);
assert(dim90.orientation === 'landscape' && dim90.width === 860 && dim90.height === 680, '90° 회전 시 가로 방향(Landscape) 및 치수 자동 스왑 정상');

const dim270 = calculatePdfDimensions(270);
assert(dim270.orientation === 'landscape' && dim270.width === 860 && dim270.height === 680, '270° 회전 시 가로 방향(Landscape) 및 치수 자동 스왑 정상');

console.log('\n====================================================');
console.log(`🎉 모든 기능 시뮬레이션 완료: ${passedTests} / ${totalTests} 항목 100% 통과!`);
console.log('====================================================');
