import { FreeHandStroke } from '../types/note';

export interface InkPoint {
  x: number;
  y: number;
  pressure?: number;
  timestamp?: number;
}

/**
 * 실시간 드로잉 중 손떨림 보정 (Exponential Moving Average)
 * level: 0 (끔) | 1 (약함) | 2 (표준) | 3 (강함 - 캘리그라피/도표용)
 */
export function stabilizeNextPoint(
  prevPoints: InkPoint[],
  rawPoint: InkPoint,
  level: 0 | 1 | 2 | 3 = 1
): InkPoint {
  if (prevPoints.length === 0 || level === 0) {
    return rawPoint;
  }
  const last = prevPoints[prevPoints.length - 1];
  const alphaMap: Record<number, number> = {
    0: 1.0,
    1: 0.68,
    2: 0.45,
    3: 0.28,
  };
  const alpha = alphaMap[level] ?? 0.68;

  const sx = Math.round((last.x + (rawPoint.x - last.x) * alpha) * 100) / 100;
  const sy = Math.round((last.y + (rawPoint.y - last.y) * alpha) * 100) / 100;

  // 이전 점과의 속도 기반 의사 필압(simulated pressure) 계산
  const dt = Math.max(8, (rawPoint.timestamp || Date.now()) - (last.timestamp || Date.now() - 16));
  const dist = Math.hypot(sx - last.x, sy - last.y);
  const velocity = dist / dt; // px per ms
  const simulatedPressure = Math.max(0.25, Math.min(1.0, 1.0 - velocity * 0.32));

  return {
    x: sx,
    y: sy,
    pressure: rawPoint.pressure ?? Math.round(simulatedPressure * 100) / 100,
    timestamp: rawPoint.timestamp ?? Date.now(),
  };
}

/**
 * 기본 2차 베지어 곡선 SVG 경로 생성 (볼펜, 형광펜, 연필, 점선펜 공용)
 */
export function pointsToSmoothSvgPath(points: InkPoint[]): string {
  if (!points || points.length === 0) return '';
  if (points.length === 1) {
    const p = points[0];
    return `M ${p.x} ${p.y} L ${p.x + 0.5} ${p.y + 0.5}`;
  }
  if (points.length === 2) {
    return `M ${points[0].x} ${points[0].y} L ${points[1].x} ${points[1].y}`;
  }

  let d = `M ${Math.round(points[0].x * 10) / 10} ${Math.round(points[0].y * 10) / 10}`;
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i];
    const nextP = points[i + 1];
    const midX = Math.round(((p.x + nextP.x) / 2) * 10) / 10;
    const midY = Math.round(((p.y + nextP.y) / 2) * 10) / 10;
    d += ` Q ${Math.round(p.x * 10) / 10} ${Math.round(p.y * 10) / 10} ${midX} ${midY}`;
  }
  const last = points[points.length - 1];
  d += ` L ${Math.round(last.x * 10) / 10} ${Math.round(last.y * 10) / 10}`;
  return d;
}

/**
 * 만년필(fountain) 및 브러시펜(brush) 전용 가변 굵기(Variable-Width) 폴리곤 윤곽선 SVG Path 생성
 * - 획의 시작/끝 테이퍼링(Tapering)
 * - 이동 속도/필압 및 만년필 닙 각도(Nib Angle)에 따른 굵기 변화 구현
 */
export function pointsToVariableWidthOutlinePath(
  points: InkPoint[],
  baseWidth: number,
  mode: 'fountain' | 'brush'
): string {
  if (!points || points.length < 3) {
    return '';
  }

  const leftPts: { x: number; y: number }[] = [];
  const rightPts: { x: number; y: number }[] = [];
  const n = points.length;
  const nibAngle = Math.PI / 4; // 45도 캘리그라피 만년필 촉 각도

  for (let i = 0; i < n; i++) {
    const prev = points[Math.max(0, i - 1)];
    const curr = points[i];
    const next = points[Math.min(n - 1, i + 1)];

    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const segLen = Math.hypot(dx, dy) || 1;

    // 법선 벡터 (Normal vector)
    const nx = -dy / segLen;
    const ny = dx / segLen;

    // 시작 및 끝부분 테이퍼링 (획 끝이 날렵하게 빠지는 효과)
    const taperWindow = mode === 'brush' ? Math.min(8, Math.floor(n / 2)) : Math.min(5, Math.floor(n / 3));
    let taper = 1.0;
    if (taperWindow > 1) {
      if (i < taperWindow) {
        taper = 0.25 + 0.75 * (i / taperWindow);
      } else if (i >= n - taperWindow) {
        taper = 0.2 + 0.8 * ((n - 1 - i) / taperWindow);
      }
    }

    // 속도 및 각도에 따른 굵기 계수
    const stepDist = Math.hypot(curr.x - prev.x, curr.y - prev.y);
    const speedFactor = Math.max(0.35, Math.min(1.25, 1.15 - stepDist * 0.028));
    const strokeAngle = Math.atan2(dy, dx);
    const angleFactor =
      mode === 'fountain'
        ? 0.65 + 0.55 * Math.abs(Math.sin(strokeAngle - nibAngle))
        : 0.85 + 0.45 * (curr.pressure ?? speedFactor);

    const radius =
      Math.max(
        0.6,
        (baseWidth * (mode === 'brush' ? 0.68 : 0.54)) *
          taper *
          speedFactor *
          angleFactor
      );

    leftPts.push({
      x: curr.x + nx * radius,
      y: curr.y + ny * radius,
    });
    rightPts.push({
      x: curr.x - nx * radius,
      y: curr.y - ny * radius,
    });
  }

  // 좌측 윤곽선 전진 + 우측 윤곽선 후진으로 닫힌 부드러운 폴리곤 생성
  const allPts = [...leftPts, ...rightPts.reverse()];
  if (allPts.length < 4) return '';

  let d = `M ${allPts[0].x.toFixed(1)} ${allPts[0].y.toFixed(1)}`;
  for (let i = 1; i < allPts.length - 1; i++) {
    const midX = ((allPts[i].x + allPts[i + 1].x) / 2).toFixed(1);
    const midY = ((allPts[i].y + allPts[i + 1].y) / 2).toFixed(1);
    d += ` Q ${allPts[i].x.toFixed(1)} ${allPts[i].y.toFixed(1)} ${midX} ${midY}`;
  }
  d += ' Z';
  return d;
}

/**
 * 별(Star) 도형 등 모든 도형 및 펜 스트로크의 통합 SVG 렌더링 디스크립터 반환
 */
export interface StrokeRenderDescriptor {
  isFilledOutline: boolean;
  d: string;
  color: string;
  strokeWidth: number;
  opacity: number;
  strokeDasharray?: string;
  strokeLinecap: 'round' | 'square' | 'butt';
  strokeLinejoin: 'round' | 'miter' | 'bevel';
}

const descriptorCache = new WeakMap<FreeHandStroke, StrokeRenderDescriptor>();

export function getStrokeRenderDescriptor(stroke: FreeHandStroke): StrokeRenderDescriptor {
  const cached = descriptorCache.get(stroke);
  if (cached) return cached;

  const result = computeStrokeRenderDescriptor(stroke);
  descriptorCache.set(stroke, result);
  return result;
}

function computeStrokeRenderDescriptor(stroke: FreeHandStroke): StrokeRenderDescriptor {
  const pts = stroke.points || [];
  const baseOpacity =
    stroke.opacity !== undefined
      ? stroke.opacity
      : stroke.tool === 'highlighter'
      ? 0.36
      : stroke.tool === 'pencil'
      ? 0.76
      : 1.0;

  // 1. 기하 도형(Shape) 스트로크인 경우
  if (stroke.shapeType && pts.length >= 2) {
    const start = pts[0];
    const end = pts[pts.length - 1];
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    pts.forEach((p) => {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    });

    let shapePath = '';
    if (stroke.shapeType === 'line') {
      shapePath = `M ${start.x} ${start.y} L ${end.x} ${end.y}`;
    } else if (stroke.shapeType === 'arrow') {
      const angle = Math.atan2(end.y - start.y, end.x - start.x);
      const headLen = Math.max(14, stroke.width * 3.5);
      const x1 = end.x - headLen * Math.cos(angle - Math.PI / 6);
      const y1 = end.y - headLen * Math.sin(angle - Math.PI / 6);
      const x2 = end.x - headLen * Math.cos(angle + Math.PI / 6);
      const y2 = end.y - headLen * Math.sin(angle + Math.PI / 6);
      shapePath = `M ${start.x} ${start.y} L ${end.x} ${end.y} M ${end.x} ${end.y} L ${x1} ${y1} M ${end.x} ${end.y} L ${x2} ${y2}`;
    } else if (stroke.shapeType === 'rect') {
      shapePath = `M ${minX} ${minY} L ${maxX} ${minY} L ${maxX} ${maxY} L ${minX} ${maxY} Z`;
    } else if (stroke.shapeType === 'triangle') {
      const topX = (minX + maxX) / 2;
      shapePath = `M ${topX} ${minY} L ${maxX} ${maxY} L ${minX} ${maxY} Z`;
    } else if (stroke.shapeType === 'circle') {
      const rx = Math.max(2, (maxX - minX) / 2);
      const ry = Math.max(2, (maxY - minY) / 2);
      const cx = minX + rx;
      const cy = minY + ry;
      shapePath = `M ${cx - rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx + rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx - rx} ${cy} Z`;
    } else if (stroke.shapeType === 'star') {
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      const outerR = Math.max(6, Math.min(maxX - minX, maxY - minY) / 2);
      const innerR = outerR * 0.42;
      const starPts: string[] = [];
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? outerR : innerR;
        const angle = -Math.PI / 2 + (i * Math.PI) / 5;
        const px = (cx + r * Math.cos(angle)).toFixed(1);
        const py = (cy + r * Math.sin(angle)).toFixed(1);
        starPts.push(`${i === 0 ? 'M' : 'L'} ${px} ${py}`);
      }
      shapePath = starPts.join(' ') + ' Z';
    }

    return {
      isFilledOutline: false,
      d: shapePath,
      color: stroke.color,
      strokeWidth: stroke.width,
      opacity: baseOpacity,
      strokeDasharray: stroke.tool === 'dashed' ? `${stroke.width * 2.5},${stroke.width * 1.8}` : undefined,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    };
  }

  // 2. 만년필(fountain) 또는 브러시펜(brush) -> 가변 굵기 윤곽선 렌더링
  if ((stroke.tool === 'fountain' || stroke.tool === 'brush') && pts.length >= 4) {
    const outlinePath = pointsToVariableWidthOutlinePath(pts, stroke.width, stroke.tool);
    if (outlinePath) {
      return {
        isFilledOutline: true,
        d: outlinePath,
        color: stroke.color,
        strokeWidth: 0,
        opacity: baseOpacity,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
      };
    }
  }

  // 3. 볼펜, 연필, 점선펜, 형광펜
  const smoothD = pointsToSmoothSvgPath(pts);
  let dashArray: string | undefined = undefined;
  if (stroke.tool === 'dashed') {
    const on = Math.max(6, Math.round(stroke.width * 2.6));
    const off = Math.max(5, Math.round(stroke.width * 1.9));
    dashArray = `${on},${off}`;
  } else if (stroke.tool === 'pencil') {
    // 연필 질감을 위한 미세 입자 대시 패턴
    dashArray = `${Math.max(2, stroke.width * 1.2)},0.7`;
  }

  return {
    isFilledOutline: false,
    d: smoothD,
    color: stroke.color,
    strokeWidth: stroke.tool === 'highlighter' ? Math.max(12, stroke.width) : stroke.width,
    opacity: baseOpacity,
    strokeDasharray: dashArray,
    strokeLinecap: stroke.tool === 'highlighter' ? 'square' : 'round',
    strokeLinejoin: 'round',
  };
}

/**
 * 지우개 엔진:
 * - mode === 'stroke' (획 지우개): 지우개 반경에 닿은 획 전체 삭제
 * - mode === 'partial' (부분 지우개): 긴 선분을 촘촘히 보간한 뒤 지우개 반경 내부 점만 도려내어 획을 2개 이상으로 분할!
 */
export function erasePointsFromStrokes(
  strokes: FreeHandStroke[],
  ex: number,
  ey: number,
  eraserRadius: number = 20,
  mode: 'stroke' | 'partial' = 'stroke'
): { nextStrokes: FreeHandStroke[]; changed: boolean } {
  let changed = false;

  if (mode === 'stroke') {
    const nextStrokes = strokes.filter((s) => {
      const hit = s.points.some((p, idx) => {
        if (Math.hypot(p.x - ex, p.y - ey) < eraserRadius) return true;
        if (idx > 0) {
          const prev = s.points[idx - 1];
          const midX = (prev.x + p.x) / 2;
          const midY = (prev.y + p.y) / 2;
          if (Math.hypot(midX - ex, midY - ey) < eraserRadius) return true;
        }
        return false;
      });
      if (hit) changed = true;
      return !hit;
    });
    return { nextStrokes, changed };
  }

  // 부분 지우개 (Partial Segment Eraser)
  const result: FreeHandStroke[] = [];

  for (const s of strokes) {
    // 빠른 바운딩 박스 검사
    let nearStroke = false;
    for (let i = 0; i < s.points.length; i++) {
      const p = s.points[i];
      if (Math.hypot(p.x - ex, p.y - ey) < eraserRadius + 60) {
        nearStroke = true;
        break;
      }
      if (i > 0) {
        const prev = s.points[i - 1];
        const midX = (prev.x + p.x) / 2;
        const midY = (prev.y + p.y) / 2;
        if (Math.hypot(midX - ex, midY - ey) < eraserRadius + 60) {
          nearStroke = true;
          break;
        }
      }
    }

    if (!nearStroke) {
      result.push(s);
      continue;
    }

    // 선분을 최대 5px 간격으로 조밀화(Densify)하여 정확한 부분 삭제 수행
    const densePoints: InkPoint[] = [];
    for (let i = 0; i < s.points.length; i++) {
      const curr = s.points[i];
      if (i === 0) {
        densePoints.push(curr);
      } else {
        const prev = s.points[i - 1];
        const dist = Math.hypot(curr.x - prev.x, curr.y - prev.y);
        if (dist > 6) {
          const steps = Math.ceil(dist / 5);
          for (let step = 1; step < steps; step++) {
            const t = step / steps;
            densePoints.push({
              x: Number((prev.x + (curr.x - prev.x) * t).toFixed(1)),
              y: Number((prev.y + (curr.y - prev.y) * t).toFixed(1)),
              pressure: prev.pressure,
            });
          }
        }
        densePoints.push(curr);
      }
    }

    // 지우개 원 바깥의 연속 구간들을 별도 스트로크 조각으로 분리
    const segments: InkPoint[][] = [];
    let currentSeg: InkPoint[] = [];
    let strokeWasHit = false;

    for (const pt of densePoints) {
      const insideEraser = Math.hypot(pt.x - ex, pt.y - ey) < eraserRadius;
      if (insideEraser) {
        strokeWasHit = true;
        if (currentSeg.length >= 2) {
          segments.push(currentSeg);
        }
        currentSeg = [];
      } else {
        currentSeg.push(pt);
      }
    }
    if (currentSeg.length >= 2) {
      segments.push(currentSeg);
    }

    if (!strokeWasHit) {
      result.push(s);
    } else {
      changed = true;
      segments.forEach((seg, idx) => {
        result.push({
          ...s,
          id: `${s.id}_part_${Date.now()}_${idx}`,
          points: seg,
          shapeType: undefined, // 부분 지우개로 잘린 도형은 자유선으로 전환
        });
      });
    }
  }

  return { nextStrokes: result, changed };
}
