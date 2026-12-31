import {
  PaperTemplate,
  PdfPageData,
  PdfPageMarginConfig,
  PdfTextHighlightRect,
  PdfTextSpan,
} from '../types/note';

export interface EffectivePageGeometry {
  baseWidth: number;
  baseHeight: number;
  rightExtraPx: number;
  bottomExtraPx: number;
  totalWidth: number;
  totalHeight: number;
  backgroundPattern: PaperTemplate;
}

export function resolvePageMarginConfig(
  pageNumber: number,
  pageMargins?: Record<number, PdfPageMarginConfig> | null,
  pageData?: PdfPageData | null
): PdfPageMarginConfig {
  const perPage = pageMargins?.[pageNumber] || pageData?.marginConfig;
  const docDefault = pageMargins?.[0];
  const rightExtraPx = Math.max(
    0,
    Math.min(900, Math.round(perPage?.rightExtraPx ?? docDefault?.rightExtraPx ?? 0))
  );
  const bottomExtraPx = Math.max(
    0,
    Math.min(900, Math.round(perPage?.bottomExtraPx ?? docDefault?.bottomExtraPx ?? 0))
  );
  const backgroundPattern =
    perPage?.backgroundPattern ?? docDefault?.backgroundPattern ?? 'lined';
  return { rightExtraPx, bottomExtraPx, backgroundPattern };
}

export function computeEffectivePageGeometry(
  baseWidth: number,
  baseHeight: number,
  pageNumber: number,
  pageMargins?: Record<number, PdfPageMarginConfig> | null,
  pageData?: PdfPageData | null
): EffectivePageGeometry {
  const safeBaseW = Math.max(100, baseWidth);
  const aspect =
    pageData &&
    typeof pageData.aspectRatio === 'number' &&
    Number.isFinite(pageData.aspectRatio) &&
    pageData.aspectRatio > 0.12 &&
    pageData.aspectRatio < 12
      ? pageData.aspectRatio
      : null;
  const safeBaseH = aspect
    ? Math.max(120, Math.round(safeBaseW / aspect))
    : Math.max(100, baseHeight);
  const cfg = resolvePageMarginConfig(pageNumber, pageMargins, pageData);
  return {
    baseWidth: safeBaseW,
    baseHeight: safeBaseH,
    rightExtraPx: cfg.rightExtraPx,
    bottomExtraPx: cfg.bottomExtraPx,
    totalWidth: safeBaseW + cfg.rightExtraPx,
    totalHeight: safeBaseH + cfg.bottomExtraPx,
    backgroundPattern: cfg.backgroundPattern || 'lined',
  };
}

export function computeAngleDegBetweenPoints(
  p1: { x: number; y: number },
  p2: { x: number; y: number }
): number {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  if (dx === 0 && dy === 0) return 0;
  const raw = (Math.atan2(dy, dx) * 180) / Math.PI;
  const normalized = ((raw % 360) + 360) % 360;
  return Number(normalized.toFixed(1));
}

export function snapPointToGridOrGuide(
  x: number,
  y: number,
  strength: 'off' | 'light' | 'strong',
  guidesX: number[] = [],
  guidesY: number[] = []
): { x: number; y: number; snappedX: boolean; snappedY: boolean } {
  if (strength === 'off') return { x, y, snappedX: false, snappedY: false };
  const threshold = strength === 'strong' ? 14 : 6;
  const gridStep = strength === 'strong' ? 24 : 12;

  let nextX = x;
  let nextY = y;
  let snappedX = false;
  let snappedY = false;

  for (const gx of guidesX) {
    if (Math.abs(x - gx) <= threshold) {
      nextX = gx;
      snappedX = true;
      break;
    }
  }
  if (!snappedX) {
    const gridX = Math.round(x / gridStep) * gridStep;
    if (Math.abs(x - gridX) <= threshold * 0.65) {
      nextX = gridX;
      snappedX = true;
    }
  }

  for (const gy of guidesY) {
    if (Math.abs(y - gy) <= threshold) {
      nextY = gy;
      snappedY = true;
      break;
    }
  }
  if (!snappedY) {
    const gridY = Math.round(y / gridStep) * gridStep;
    if (Math.abs(y - gridY) <= threshold * 0.65) {
      nextY = gridY;
      snappedY = true;
    }
  }

  return { x: nextX, y: nextY, snappedX, snappedY };
}

/**
 * 130 · 확대·회전된 페이지 DOM 요소 위 포인터 좌표를 회전·확대 역변환하여 논리 페이지 좌표(0..totalWidth, 0..totalHeight)로 환산합니다.
 */
export function screenClientToLogicalPagePoint(params: {
  clientX: number;
  clientY: number;
  rect: { left: number; top: number; width: number; height: number };
  zoomLevel?: number;
  rotationDeg?: number;
  logicalWidth?: number;
  logicalHeight?: number;
}): { x: number; y: number } {
  const z = params.zoomLevel && params.zoomLevel > 0 ? params.zoomLevel : 1.0;
  const normalizedDeg = (((Math.round(params.rotationDeg || 0) % 360) + 360) % 360);
  if (normalizedDeg === 0) {
    return {
      x: (params.clientX - params.rect.left) / z,
      y: (params.clientY - params.rect.top) / z,
    };
  }
  const rad = (normalizedDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const cx = params.rect.left + params.rect.width / 2;
  const cy = params.rect.top + params.rect.height / 2;
  const rx = (params.clientX - cx) / z;
  const ry = (params.clientY - cy) / z;
  // CSS rotate(+deg)은 시계 방향이므로 역회전(-rad)을 적용해 원본 페이지 좌표로 복원
  const lx = rx * cos + ry * sin;
  const ly = -rx * sin + ry * cos;
  const isQuarterTurn = normalizedDeg === 90 || normalizedDeg === 270;
  const fallbackW = isQuarterTurn ? params.rect.height / z : params.rect.width / z;
  const fallbackH = isQuarterTurn ? params.rect.width / z : params.rect.height / z;
  const w = params.logicalWidth && params.logicalWidth > 0 ? params.logicalWidth : fallbackW;
  const h = params.logicalHeight && params.logicalHeight > 0 ? params.logicalHeight : fallbackH;
  return {
    x: w / 2 + lx,
    y: h / 2 + ly,
  };
}

/**
 * 확대 및 회전된 페이지 위에서 발생한 화면 드래그 이동량(dx, dy)을 논리 페이지 좌표 이동량으로 역변환합니다.
 */
export function rotateScreenDeltaToLogical(
  dxScreen: number,
  dyScreen: number,
  zoomLevel = 1.0,
  rotationDeg = 0
): { dx: number; dy: number } {
  const z = zoomLevel > 0 ? zoomLevel : 1.0;
  const rx = dxScreen / z;
  const ry = dyScreen / z;
  const normalizedDeg = (((Math.round(rotationDeg || 0) % 360) + 360) % 360);
  if (normalizedDeg === 0) return { dx: rx, dy: ry };
  const rad = (normalizedDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    dx: rx * cos + ry * sin,
    dy: -rx * sin + ry * cos,
  };
}

/**
 * 126 · 본문 글자(textItems)의 줄바꿈 및 다단 여백을 따라가는 정규화 형광펜 하이라이트 사각형 목록 생성
 */
export function buildTextSnappedHighlightRects(params: {
  pageIndex: number;
  selectionRect: { x: number; y: number; width: number; height: number };
  pageWidth: number;
  pageHeight: number;
  textItems?: PdfTextSpan[];
  pageAspectRatio?: number;
  color?: string;
  opacity?: number;
  layerId?: string;
  capturedText?: string;
  createdAt?: number;
}): PdfTextHighlightRect[] {
  const safeW = Math.max(1, params.pageWidth);
  const safeH = Math.max(1, params.pageHeight);
  const selX = Math.max(0, Math.min(safeW, params.selectionRect.x));
  const selY = Math.max(0, Math.min(safeH, params.selectionRect.y));
  const selMaxX = Math.max(selX + 4, Math.min(safeW, params.selectionRect.x + params.selectionRect.width));
  const selMaxY = Math.max(selY + 8, Math.min(safeH, params.selectionRect.y + params.selectionRect.height));
  const selW = selMaxX - selX;
  const selH = selMaxY - selY;
  const color = params.color || '#FACC15';
  const opacity = params.opacity ?? 0.34;
  const now = params.createdAt ?? Date.now();

  const makeUid = (idx: number) =>
    `hl_${params.pageIndex}_${now}_${idx}_${Math.random().toString(36).substring(2, 6)}`;

  const overlaps = (ax: number, ay: number, aw: number, ah: number) =>
    ax <= selMaxX && ax + aw >= selX && ay <= selMaxY && ay + ah >= selY;

  if (Array.isArray(params.textItems) && params.textItems.length > 0) {
    const boxRatio = safeW / safeH;
    const imgRatio =
      typeof params.pageAspectRatio === 'number' && params.pageAspectRatio > 0
        ? params.pageAspectRatio
        : boxRatio;
    let drawX = 0;
    let drawY = 0;
    let drawW = safeW;
    let drawH = safeH;
    if (imgRatio > boxRatio) {
      drawH = safeW / imgRatio;
      drawY = (safeH - drawH) / 2;
    } else {
      drawW = safeH * imgRatio;
      drawX = (safeW - drawW) / 2;
    }

    type MatchedSpan = {
      nx: number;
      ny: number;
      nw: number;
      nh: number;
      midY: number;
      text: string;
    };
    const matched: MatchedSpan[] = [];

    for (const sp of params.textItems) {
      if (!sp || typeof sp.text !== 'string' || !sp.text.trim()) continue;
      const cx = drawX + sp.nx * drawW;
      const cy = drawY + sp.ny * drawH;
      const cw = Math.max(4, sp.nw * drawW);
      const ch = Math.max(8, sp.nh * drawH);
      const dx = sp.nx * safeW;
      const dy = sp.ny * safeH;
      const dw = Math.max(4, sp.nw * safeW);
      const dh = Math.max(8, sp.nh * safeH);
      const hitContain = overlaps(cx, cy, cw, ch);
      const hitDirect = overlaps(dx, dy, dw, dh);
      if (!hitContain && !hitDirect) continue;

      const useBox = hitContain
        ? { x: cx, y: cy, w: cw, h: ch }
        : { x: dx, y: dy, w: dw, h: dh };
      const nx = Math.max(0, Math.min(1, useBox.x / safeW));
      const ny = Math.max(0, Math.min(1, useBox.y / safeH));
      const nw = Math.max(0.005, Math.min(1 - nx, useBox.w / safeW));
      const nh = Math.max(0.01, Math.min(1 - ny, useBox.h / safeH));
      matched.push({ nx, ny, nw, nh, midY: ny + nh / 2, text: sp.text.trim() });
    }

    if (matched.length > 0) {
      matched.sort((a, b) => a.midY - b.midY || a.nx - b.nx);
      type LineCluster = { midY: number; maxH: number; spans: MatchedSpan[] };
      const lines: LineCluster[] = [];
      for (const m of matched) {
        const prevLine = lines[lines.length - 1];
        if (
          prevLine &&
          Math.abs(m.midY - prevLine.midY) <= Math.max(m.nh, prevLine.maxH) * 0.6
        ) {
          prevLine.spans.push(m);
          prevLine.maxH = Math.max(prevLine.maxH, m.nh);
          prevLine.midY =
            prevLine.spans.reduce((acc, s) => acc + s.midY, 0) / prevLine.spans.length;
        } else {
          lines.push({ midY: m.midY, maxH: m.nh, spans: [m] });
        }
      }

      const out: PdfTextHighlightRect[] = [];
      for (const line of lines) {
        line.spans.sort((a, b) => a.nx - b.nx);
        const horizontalGapThreshold = Math.max(0.035, line.maxH * 2.5);
        let group: MatchedSpan[] = [];
        const flushGroup = () => {
          if (group.length === 0) return;
          const minX = Math.min(...group.map((g) => g.nx));
          const minY = Math.min(...group.map((g) => g.ny));
          const maxX = Math.max(...group.map((g) => g.nx + g.nw));
          const maxY = Math.max(...group.map((g) => g.ny + g.nh));
          out.push({
            id: makeUid(out.length),
            pageIndex: params.pageIndex,
            nx: minX,
            ny: minY,
            nw: Math.max(0.01, maxX - minX),
            nh: Math.max(0.012, maxY - minY),
            color,
            opacity,
            text: group.map((g) => g.text).join(' '),
            layerId: params.layerId,
            createdAt: now,
          });
          group = [];
        };

        for (const sp of line.spans) {
          if (group.length === 0) {
            group.push(sp);
            continue;
          }
          const prevRight = Math.max(...group.map((g) => g.nx + g.nw));
          if (sp.nx - prevRight <= horizontalGapThreshold) {
            group.push(sp);
          } else {
            flushGroup();
            group.push(sp);
          }
        }
        flushGroup();
      }
      if (out.length > 0) return out;
    }
  }

  return [
    {
      id: makeUid(0),
      pageIndex: params.pageIndex,
      nx: selX / safeW,
      ny: selY / safeH,
      nw: Math.max(0.01, selW / safeW),
      nh: Math.max(0.014, selH / safeH),
      color,
      opacity,
      text: params.capturedText?.trim() || undefined,
      layerId: params.layerId,
      createdAt: now,
    },
  ];
}
