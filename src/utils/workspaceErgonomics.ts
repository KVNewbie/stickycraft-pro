import { ImageAnnotationPin, NoteImage } from '../types/note';

export interface NonDestructiveCropRect {
  nx: number;
  ny: number;
  nw: number;
  nh: number;
}

export function applyNonDestructiveImageCrop(
  image: NoteImage,
  cropRect: NonDestructiveCropRect
): NoteImage {
  const safeRect: NonDestructiveCropRect = {
    nx: Math.max(0, Math.min(0.95, cropRect.nx)),
    ny: Math.max(0, Math.min(0.95, cropRect.ny)),
    nw: Math.max(0.05, Math.min(1 - Math.max(0, cropRect.nx), cropRect.nw)),
    nh: Math.max(0.05, Math.min(1 - Math.max(0, cropRect.ny), cropRect.nh)),
  };
  return {
    ...image,
    cropRect: safeRect,
  };
}

export function resetNonDestructiveImageCrop(image: NoteImage): NoteImage {
  const { cropRect: _removed, ...rest } = image;
  return rest;
}

export function addPinToImage(
  image: NoteImage,
  pin: Omit<ImageAnnotationPin, 'id'>
): NoteImage {
  const created: ImageAnnotationPin = {
    ...pin,
    id: `imgpin_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
  };
  return {
    ...image,
    pins: [...(image.pins || []), created],
  };
}

export interface ShortcutConflict {
  combo: string;
  actionIds: string[];
}

/**
 * 199 · 사용자 단축키 충돌 검사
 */
export function detectShortcutConflicts(
  bindings: Record<string, string>
): ShortcutConflict[] {
  const byCombo = new Map<string, string[]>();
  for (const [actionId, rawCombo] of Object.entries(bindings || {})) {
    const combo = (rawCombo || '').trim().toLowerCase();
    if (!combo) continue;
    const arr = byCombo.get(combo) || [];
    arr.push(actionId);
    byCombo.set(combo, arr);
  }
  const conflicts: ShortcutConflict[] = [];
  for (const [combo, actionIds] of byCombo.entries()) {
    if (actionIds.length > 1) {
      conflicts.push({ combo, actionIds });
    }
  }
  return conflicts;
}

/**
 * 194 · 분할 사이드 패널 너비 안전 클램핑 및 기억
 */
export function clampRememberedSidePaneWidth(
  requestedPx: number,
  viewportWidth = 1280
): number {
  const minW = 260;
  const maxW = Math.max(minW, Math.min(680, Math.round(viewportWidth * 0.6)));
  return Math.max(minW, Math.min(maxW, Math.round(requestedPx)));
}
