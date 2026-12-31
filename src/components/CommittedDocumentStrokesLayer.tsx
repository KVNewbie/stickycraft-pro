import React from 'react';
import { Path as SvgPath, Rect, Circle, Line as SvgLine } from 'react-native-svg';
import { FreeHandStroke } from '../types/note';

export interface StrokeWithPage extends FreeHandStroke {
  pageIndex: number;
}

/**
 * 부드러운 Bézier 곡선 계산 또는 다각형/직사각형 직선/원형 SVG 경로 문자열 생성
 */
export const pointsToSvgPath = (
  points: { x: number; y: number }[],
  isPolygon?: boolean,
  shapeType?: string
): string => {
  if (!points || points.length === 0) return '';
  if (points.length === 1) {
    return `M ${points[0].x} ${points[0].y} L ${points[0].x + 0.1} ${points[0].y + 0.1}`;
  }
  if (points.length === 2) {
    return `M ${points[0].x} ${points[0].y} L ${points[1].x} ${points[1].y}`;
  }

  if (shapeType === 'circle') {
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    for (const p of points) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const rx = Math.max(2, (maxX - minX) / 2);
    const ry = Math.max(2, (maxY - minY) / 2);
    return `M ${cx - rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx + rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx - rx} ${cy} Z`;
  }

  const isClosedPoly =
    isPolygon ||
    shapeType === 'rect' ||
    shapeType === 'triangle' ||
    (points.length >= 4 &&
      points.length <= 8 &&
      Math.hypot(points[0].x - points[points.length - 1].x, points[0].y - points[points.length - 1].y) <
        2);

  if (isClosedPoly) {
    let polyPath = `M ${points[0].x} ${points[0].y}`;
    for (let i = 1; i < points.length; i++) {
      polyPath += ` L ${points[i].x} ${points[i].y}`;
    }
    return polyPath + ' Z';
  }

  let path = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const xc = (points[i].x + points[i + 1].x) / 2;
    const yc = (points[i].y + points[i + 1].y) / 2;
    path += ` Q ${points[i].x} ${points[i].y}, ${xc} ${yc}`;
  }
  const last = points[points.length - 1];
  path += ` L ${last.x} ${last.y}`;
  return path;
};

/**
 * 60fps 드로잉 최적화: 확정된 필기/형광펜/도형 레이어를 메모이제이션하여 드로잉 중 재계산 차단
 */
export const CommittedDocumentStrokesLayer = React.memo(
  ({
    strokes,
    selectedStrokeIds,
  }: {
    strokes: StrokeWithPage[];
    selectedStrokeIds: string[];
  }) => {
    const selectedSet = React.useMemo(() => new Set(selectedStrokeIds), [selectedStrokeIds]);

    return (
      <>
        {strokes
          .filter((s) => s.tool === 'highlighter')
          .map((stroke) => {
            const isSel = selectedSet.has(stroke.id);
            return (
              <SvgPath
                key={stroke.id}
                d={pointsToSvgPath(
                  stroke.points,
                  stroke.isPolygon || stroke.shapeType === 'rect' || stroke.shapeType === 'triangle',
                  stroke.shapeType
                )}
                stroke={stroke.color}
                strokeWidth={stroke.width || 24}
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={isSel ? 0.75 : 0.38}
              />
            );
          })}

        {strokes
          .filter((s) => s.tool !== 'highlighter')
          .map((stroke) => {
            const isSel = selectedSet.has(stroke.id);
            if (stroke.tool === 'shape' && stroke.shapeStart && stroke.shapeEnd) {
              const s = stroke.shapeStart;
              const e = stroke.shapeEnd;
              if (stroke.shapeType === 'rect') {
                const rx = Math.min(s.x, e.x);
                const ry = Math.min(s.y, e.y);
                const rw = Math.max(2, Math.abs(e.x - s.x));
                const rh = Math.max(2, Math.abs(e.y - s.y));
                return (
                  <Rect
                    key={stroke.id}
                    x={rx}
                    y={ry}
                    width={rw}
                    height={rh}
                    stroke={stroke.color}
                    strokeWidth={stroke.width}
                    strokeDasharray={isSel ? '4,4' : undefined}
                    fill="none"
                    rx={4}
                  />
                );
              }
              if (stroke.shapeType === 'circle') {
                const cx = (s.x + e.x) / 2;
                const cy = (s.y + e.y) / 2;
                const r = Math.max(2, Math.hypot(e.x - s.x, e.y - s.y) / 2);
                return (
                  <Circle
                    key={stroke.id}
                    cx={cx}
                    cy={cy}
                    r={r}
                    stroke={stroke.color}
                    strokeWidth={stroke.width}
                    strokeDasharray={isSel ? '4,4' : undefined}
                    fill="none"
                  />
                );
              }
              if (stroke.shapeType === 'arrow') {
                const angle = Math.atan2(e.y - s.y, e.x - s.x);
                const headLen = Math.max(12, stroke.width * 3);
                const lx = e.x - headLen * Math.cos(angle - Math.PI / 6);
                const ly = e.y - headLen * Math.sin(angle - Math.PI / 6);
                const rx = e.x - headLen * Math.cos(angle + Math.PI / 6);
                const ry = e.y - headLen * Math.sin(angle + Math.PI / 6);
                return (
                  <React.Fragment key={stroke.id}>
                    <SvgLine
                      x1={s.x}
                      y1={s.y}
                      x2={e.x}
                      y2={e.y}
                      stroke={stroke.color}
                      strokeWidth={stroke.width}
                      strokeDasharray={isSel ? '4,4' : undefined}
                      strokeLinecap="round"
                    />
                    <SvgPath
                      d={`M ${lx} ${ly} L ${e.x} ${e.y} L ${rx} ${ry}`}
                      stroke={stroke.color}
                      strokeWidth={stroke.width}
                      fill="none"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </React.Fragment>
                );
              }
              return (
                <SvgLine
                  key={stroke.id}
                  x1={s.x}
                  y1={s.y}
                  x2={e.x}
                  y2={e.y}
                  stroke={stroke.color}
                  strokeWidth={stroke.width}
                  strokeDasharray={isSel ? '4,4' : undefined}
                  strokeLinecap="round"
                />
              );
            }

            const pathData = pointsToSvgPath(
              stroke.points,
              stroke.isPolygon || stroke.shapeType === 'rect' || stroke.shapeType === 'triangle',
              stroke.shapeType
            );
            return (
              <SvgPath
                key={stroke.id}
                d={pathData}
                stroke={stroke.color}
                strokeWidth={stroke.width}
                strokeDasharray={isSel ? '4,4' : undefined}
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={1}
              />
            );
          })}
      </>
    );
  }
);
