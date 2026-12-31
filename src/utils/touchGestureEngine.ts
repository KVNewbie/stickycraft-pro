export type InputPointerKind = 'pen' | 'touch' | 'palm' | 'mouse';

export type ResolvedCanvasAction = 'draw' | 'erase' | 'pan' | 'pinch-pan' | 'ignore';

export interface PointerDescriptor {
  pointerType?: string;
  button?: number;
  buttons?: number;
  width?: number;
  height?: number;
  radiusX?: number;
  radiusY?: number;
  majorRadius?: number;
  /** React Native iOS Apple Pencil touchType === 'stylus' */
  touchType?: string;
  /** Stylus 필압 (0~1) */
  pressure?: number;
}

export interface ActivePointerPoint {
  id: number;
  x: number;
  y: number;
  kind: InputPointerKind;
  downAt: number;
  startX: number;
  startY: number;
}

/**
 * 웹 PointerEvent 및 RN NativeTouchEvent 메타데이터에서 입력 수단을 판별합니다.
 * - Apple Pencil / S Pen / Surface Pen -> 'pen'
 * - 넓은 면적의 손바닥 접촉 -> 'palm'
 * - 일반 손가락 -> 'touch'
 * - 마우스/트랙패드 -> 'mouse'
 */
export function classifyPointerInput(desc: PointerDescriptor): InputPointerKind {
  const pt = (desc.pointerType || '').toLowerCase();
  const touchType = (desc.touchType || '').toLowerCase();

  if (pt === 'pen' || touchType === 'stylus') {
    return 'pen';
  }
  if (pt === 'mouse') {
    return 'mouse';
  }

  // 넓은 손바닥 접촉 휴리스틱 (웹 width/height > 28px 또는 모바일 majorRadius/radius > 18pt)
  const w = typeof desc.width === 'number' ? desc.width : 0;
  const h = typeof desc.height === 'number' ? desc.height : 0;
  const rx = typeof desc.radiusX === 'number' ? desc.radiusX : 0;
  const ry = typeof desc.radiusY === 'number' ? desc.radiusY : 0;
  const mr = typeof desc.majorRadius === 'number' ? desc.majorRadius : 0;

  if (w > 28 || h > 28 || rx > 18 || ry > 18 || mr > 18) {
    return 'palm';
  }

  if (pt === 'touch' || touchType === 'direct') {
    return 'touch';
  }

  return 'mouse';
}

/**
 * S Pen 사이드 지우개 버튼(buttons & 32) 또는 Apple/Surface 펜 뒷면 지우개(button === 5) 감지
 */
export function isStylusEraserInput(desc: PointerDescriptor): boolean {
  const kind = classifyPointerInput(desc);
  if (kind !== 'pen') return false;
  const button = typeof desc.button === 'number' ? desc.button : 0;
  const buttons = typeof desc.buttons === 'number' ? desc.buttons : 0;
  return button === 5 || (buttons & 32) === 32;
}

/**
 * 현재 터치 개수, 입력 수단, 전용 펜 모드 여부에 따라 실행할 동작을 결정합니다.
 *
 * 1) 2손가락 이상 접촉 -> 항상 'pinch-pan' (화면 이동 + 확대/축소)
 * 2) 손바닥('palm') -> 항상 'ignore' (오입력 차단)
 * 3) 전용 펜 모드(stylusOnlyMode = true):
 *    - 펜('pen') / 마우스('mouse') -> 'draw' (또는 스타일러스 지우개 버튼이면 'erase')
 *    - 손가락 1개('touch') -> 'pan' (부드러운 화면 이동/스크롤!)
 * 4) 일반 겸용 모드(stylusOnlyMode = false):
 *    - 1손가락 / 펜 / 마우스 -> 'draw' (또는 스타일러스 지우개 버튼이면 'erase')
 */
export function resolveCanvasPointerAction(params: {
  kind: InputPointerKind;
  activeTouchCount: number;
  stylusOnlyMode: boolean;
  isHandToolActive?: boolean;
  isStylusEraser?: boolean;
}): ResolvedCanvasAction {
  const {
    kind,
    activeTouchCount,
    stylusOnlyMode,
    isHandToolActive = false,
    isStylusEraser = false,
  } = params;

  if (activeTouchCount >= 2) {
    return 'pinch-pan';
  }

  if (kind === 'palm') {
    return 'ignore';
  }

  if (isStylusEraser) {
    return 'erase';
  }

  if (isHandToolActive) {
    return 'pan';
  }

  if (stylusOnlyMode && kind === 'touch') {
    return 'pan';
  }

  return 'draw';
}

/**
 * 1손가락으로 쓰기 시작한 직후 두 번째 손가락이 닿았을 때,
 * 방금 찍힌 의도치 않은 미세 점/획을 자동 취소할지 판단합니다.
 */
export function shouldCancelAccidentalStrokeOnSecondFinger(params: {
  strokePointCount: number;
  strokeElapsedMs: number;
}): boolean {
  return params.strokeElapsedMs <= 220 || params.strokePointCount <= 6;
}

export interface TwoFingerTransformResult {
  nextZoom: number;
  panDeltaX: number;
  panDeltaY: number;
  midX: number;
  midY: number;
  dist: number;
  snappedToOne: boolean;
}

/**
 * 두 손가락 좌표로부터 동시 핀치 확대/축소(Zoom)와 중심점 화면 이동(Pan)을 계산합니다.
 * 1.0(100%) 근처를 통과할 때 부드러운 자석 스냅(snappedToOne)을 제공합니다.
 */
export function computeTwoFingerTransform(params: {
  p1: { x: number; y: number };
  p2: { x: number; y: number };
  prevMid: { x: number; y: number };
  startDist: number;
  startZoom: number;
  prevZoom: number;
  minZoom?: number;
  maxZoom?: number;
}): TwoFingerTransformResult {
  const minZoom = params.minZoom ?? 0.6;
  const maxZoom = params.maxZoom ?? 2.5;

  const midX = (params.p1.x + params.p2.x) / 2;
  const midY = (params.p1.y + params.p2.y) / 2;
  const dist = Math.max(10, Math.hypot(params.p1.x - params.p2.x, params.p1.y - params.p2.y));

  const panDeltaX = midX - params.prevMid.x;
  const panDeltaY = midY - params.prevMid.y;

  const scaleRatio = dist / Math.max(10, params.startDist);
  let nextZoom = Math.max(minZoom, Math.min(maxZoom, Number((params.startZoom * scaleRatio).toFixed(2))));

  let snappedToOne = false;
  if (Math.abs(nextZoom - 1.0) <= 0.03) {
    nextZoom = 1.0;
    if (Math.abs(params.prevZoom - 1.0) > 0.03) {
      snappedToOne = true;
    }
  }

  return {
    nextZoom,
    panDeltaX,
    panDeltaY,
    midX,
    midY,
    dist,
    snappedToOne,
  };
}

export type MultiFingerTapResult = 'undo' | 'redo' | null;

/**
 * 2손가락 빠른 탭 -> 실행 취소('undo'), 3손가락 빠른 탭 -> 다시 실행('redo') 판정
 * 조건: 전체 터치 지속 시간 <= 320ms, 각 손가락 이동 거리 <= 18px
 */
export function evaluateMultiFingerTap(params: {
  maxFingerCount: number;
  durationMs: number;
  maxTravelPx: number;
}): MultiFingerTapResult {
  if (params.durationMs > 320 || params.maxTravelPx > 18) {
    return null;
  }
  if (params.maxFingerCount === 2) return 'undo';
  if (params.maxFingerCount >= 3) return 'redo';
  return null;
}
