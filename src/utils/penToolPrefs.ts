import AsyncStorage from '@react-native-async-storage/async-storage';

export const STORAGE_KEY_PEN_PREFS = '@stickycraft_pen_prefs_v1';

export type SharedPenToolKind =
  | 'fountain'
  | 'pen'
  | 'highlighter'
  | 'brush'
  | 'pencil'
  | 'dashed';

export interface PenFavoriteSlot {
  id: string;
  label: string;
  tool: SharedPenToolKind;
  color: string;
  width: number;
}

export interface ToolWorkingPenSetting {
  color: string;
  width: number;
}

export interface PenSnapshotForEraser {
  tool: SharedPenToolKind;
  color: string;
  width: number;
  activeSlotId: string | null;
}

export interface SharedPenPreferences {
  favoritePens: PenFavoriteSlot[];
  activeTool: SharedPenToolKind;
  activeSlotId: string | null;
  isEraserActive: boolean;
  eraserMode: 'stroke' | 'standard';
  eraserRadius: number;
  eraserAutoDeselect: boolean;
  eraseHighlighterOnly: boolean;
  lastPenSnapshot: PenSnapshotForEraser;
  toolWorkingSettings: Record<SharedPenToolKind, ToolWorkingPenSetting>;
  recentColors: string[];
  radialHandedness: 'left' | 'right';
}

export const FIXED_PEN_COLORS: Array<{ color: string; label: string }> = [
  { color: '#0F172A', label: '검정' },
  { color: '#DC2626', label: '빨강' },
  { color: '#2563EB', label: '파랑' },
  { color: '#059669', label: '초록' },
  { color: '#D97706', label: '주황' },
  { color: '#7C3AED', label: '보라' },
  { color: '#FACC15', label: '노랑 형광' },
  { color: '#38BDF8', label: '하늘 형광' },
];

export const STANDARD_PEN_THICKNESS_PRESETS: Array<{ width: number; label: string }> = [
  { width: 2, label: '얇게' },
  { width: 3, label: '보통' },
  { width: 5, label: '표준' },
  { width: 8, label: '굵게' },
];

export const STANDARD_HIGHLIGHTER_THICKNESS_PRESETS: Array<{ width: number; label: string }> = [
  { width: 14, label: '얇게' },
  { width: 22, label: '보통' },
  { width: 32, label: '굵게' },
];

export const ERASER_WIDTH_PRESETS: Array<{ radius: number; label: string }> = [
  { radius: 14, label: '작게' },
  { radius: 28, label: '보통' },
  { radius: 42, label: '넓게' },
];

export function createDefaultPenPreferences(): SharedPenPreferences {
  const defaultWorking: Record<SharedPenToolKind, ToolWorkingPenSetting> = {
    fountain: { color: '#0F172A', width: 3 },
    pen: { color: '#DC2626', width: 5 },
    highlighter: { color: '#FACC15', width: 22 },
    brush: { color: '#0F172A', width: 5 },
    pencil: { color: '#334155', width: 3 },
    dashed: { color: '#2563EB', width: 3 },
  };

  return {
    favoritePens: [
      { id: 'slot_body', label: '본문 펜', tool: 'fountain', color: '#0F172A', width: 3 },
      { id: 'slot_accent', label: '강조 펜', tool: 'pen', color: '#DC2626', width: 5 },
      { id: 'slot_highlighter', label: '형광펜', tool: 'highlighter', color: '#FACC15', width: 22 },
    ],
    activeTool: 'fountain',
    activeSlotId: 'slot_body',
    isEraserActive: false,
    eraserMode: 'stroke',
    eraserRadius: 28,
    eraserAutoDeselect: false,
    eraseHighlighterOnly: false,
    lastPenSnapshot: {
      tool: 'fountain',
      color: '#0F172A',
      width: 3,
      activeSlotId: 'slot_body',
    },
    toolWorkingSettings: defaultWorking,
    recentColors: ['#0F172A', '#DC2626', '#2563EB', '#FACC15'],
    radialHandedness: 'right',
  };
}

export function getActivePenWorkingSetting(prefs: SharedPenPreferences): ToolWorkingPenSetting {
  return (
    prefs.toolWorkingSettings[prefs.activeTool] || {
      color: '#0F172A',
      width: prefs.activeTool === 'highlighter' ? 22 : 3,
    }
  );
}

export function getThicknessPresetsForTool(
  tool: SharedPenToolKind
): Array<{ width: number; label: string }> {
  return tool === 'highlighter'
    ? STANDARD_HIGHLIGHTER_THICKNESS_PRESETS
    : STANDARD_PEN_THICKNESS_PRESETS;
}

export function getThicknessTierLabel(tool: SharedPenToolKind, width: number): string {
  const presets = getThicknessPresetsForTool(tool);
  const exact = presets.find((p) => p.width === width);
  if (exact) return exact.label;
  if (tool === 'highlighter') {
    return width < 18 ? '얇게' : width > 28 ? '굵게' : '보통';
  }
  return width <= 2 ? '얇게' : width >= 8 ? '굵게' : '보통';
}

export function isWorkingPenMatchingSlot(
  prefs: SharedPenPreferences,
  slot: PenFavoriteSlot
): boolean {
  if (prefs.isEraserActive) return false;
  if (prefs.activeTool !== slot.tool) return false;
  const working = getActivePenWorkingSetting(prefs);
  return (
    working.color.toLowerCase() === slot.color.toLowerCase() &&
    working.width === slot.width
  );
}

export function isWorkingDifferentFromActiveSlot(prefs: SharedPenPreferences): boolean {
  if (!prefs.activeSlotId || prefs.isEraserActive) return false;
  const slot = prefs.favoritePens.find((s) => s.id === prefs.activeSlotId);
  if (!slot) return false;
  return !isWorkingPenMatchingSlot(prefs, slot);
}

export function applyPenFavoriteSlot(
  prefs: SharedPenPreferences,
  slotId: string
): SharedPenPreferences {
  const slot = prefs.favoritePens.find((s) => s.id === slotId);
  if (!slot) return prefs;

  return {
    ...prefs,
    isEraserActive: false,
    activeTool: slot.tool,
    activeSlotId: slot.id,
    toolWorkingSettings: {
      ...prefs.toolWorkingSettings,
      [slot.tool]: { color: slot.color, width: slot.width },
    },
    lastPenSnapshot: {
      tool: slot.tool,
      color: slot.color,
      width: slot.width,
      activeSlotId: slot.id,
    },
  };
}

export function selectWorkingPenTool(
  prefs: SharedPenPreferences,
  tool: SharedPenToolKind
): SharedPenPreferences {
  const working = prefs.toolWorkingSettings[tool] || {
    color: '#0F172A',
    width: tool === 'highlighter' ? 22 : 3,
  };
  return {
    ...prefs,
    isEraserActive: false,
    activeTool: tool,
    // General tool selection intentionally detaches from favorite slot so width/color tweaks never corrupt another preset
    activeSlotId: null,
    lastPenSnapshot: {
      tool,
      color: working.color,
      width: working.width,
      activeSlotId: null,
    },
  };
}

export function setWorkingPenColor(
  prefs: SharedPenPreferences,
  color: string
): SharedPenPreferences {
  const clean = (color || '').trim();
  if (!clean) return prefs;
  const current = getActivePenWorkingSetting(prefs);
  const nextRecent = [clean, ...prefs.recentColors.filter((c) => c.toLowerCase() !== clean.toLowerCase())].slice(
    0,
    6
  );

  return {
    ...prefs,
    toolWorkingSettings: {
      ...prefs.toolWorkingSettings,
      [prefs.activeTool]: { ...current, color: clean },
    },
    lastPenSnapshot: {
      ...prefs.lastPenSnapshot,
      tool: prefs.activeTool,
      color: clean,
      width: current.width,
    },
    recentColors: nextRecent,
  };
}

export function setWorkingPenWidth(
  prefs: SharedPenPreferences,
  width: number
): SharedPenPreferences {
  const minW = prefs.activeTool === 'highlighter' ? 8 : 1;
  const maxW = prefs.activeTool === 'highlighter' ? 48 : 24;
  const clamped = Math.max(minW, Math.min(maxW, Math.round(Number(width) || minW)));
  const current = getActivePenWorkingSetting(prefs);

  return {
    ...prefs,
    toolWorkingSettings: {
      ...prefs.toolWorkingSettings,
      [prefs.activeTool]: { ...current, width: clamped },
    },
    lastPenSnapshot: {
      ...prefs.lastPenSnapshot,
      tool: prefs.activeTool,
      color: current.color,
      width: clamped,
    },
  };
}

export function saveWorkingPenToFavoriteSlot(
  prefs: SharedPenPreferences,
  slotId: string
): SharedPenPreferences {
  const current = getActivePenWorkingSetting(prefs);
  const nextFavorites = prefs.favoritePens.map((slot) =>
    slot.id === slotId
      ? {
          ...slot,
          tool: prefs.activeTool,
          color: current.color,
          width: current.width,
        }
      : slot
  );
  return {
    ...prefs,
    isEraserActive: false,
    favoritePens: nextFavorites,
    activeSlotId: slotId,
    lastPenSnapshot: {
      tool: prefs.activeTool,
      color: current.color,
      width: current.width,
      activeSlotId: slotId,
    },
  };
}

export function togglePenEraser(
  prefs: SharedPenPreferences,
  forceActive?: boolean
): SharedPenPreferences {
  const targetActive = typeof forceActive === 'boolean' ? forceActive : !prefs.isEraserActive;
  if (targetActive === prefs.isEraserActive) return prefs;

  if (targetActive) {
    const working = getActivePenWorkingSetting(prefs);
    return {
      ...prefs,
      isEraserActive: true,
      lastPenSnapshot: {
        tool: prefs.activeTool,
        color: working.color,
        width: working.width,
        activeSlotId: prefs.activeSlotId,
      },
    };
  }

  // Exiting eraser restores exact previous tool + color + width + active slot
  const snap = prefs.lastPenSnapshot;
  return {
    ...prefs,
    isEraserActive: false,
    activeTool: snap.tool,
    activeSlotId: snap.activeSlotId,
    toolWorkingSettings: {
      ...prefs.toolWorkingSettings,
      [snap.tool]: { color: snap.color, width: snap.width },
    },
  };
}

export function sanitizePenPreferences(raw: unknown): SharedPenPreferences {
  const defaults = createDefaultPenPreferences();
  if (!raw || typeof raw !== 'object') return defaults;
  const obj = raw as Partial<SharedPenPreferences>;

  const validTool = (t: unknown): t is SharedPenToolKind =>
    t === 'fountain' ||
    t === 'pen' ||
    t === 'highlighter' ||
    t === 'brush' ||
    t === 'pencil' ||
    t === 'dashed';

  const favoritePens =
    Array.isArray(obj.favoritePens) && obj.favoritePens.length === 3
      ? obj.favoritePens.map((slot, idx) => {
          const fallback = defaults.favoritePens[idx];
          if (!slot || typeof slot !== 'object') return fallback;
          return {
            id: typeof slot.id === 'string' && slot.id ? slot.id : fallback.id,
            label: typeof slot.label === 'string' && slot.label ? slot.label : fallback.label,
            tool: validTool(slot.tool) ? slot.tool : fallback.tool,
            color: typeof slot.color === 'string' && slot.color ? slot.color : fallback.color,
            width:
              typeof slot.width === 'number' && Number.isFinite(slot.width)
                ? Math.max(1, Math.min(48, Math.round(slot.width)))
                : fallback.width,
          };
        })
      : defaults.favoritePens;

  const toolWorkingSettings = { ...defaults.toolWorkingSettings };
  if (obj.toolWorkingSettings && typeof obj.toolWorkingSettings === 'object') {
    for (const k of Object.keys(defaults.toolWorkingSettings) as SharedPenToolKind[]) {
      const candidate = (obj.toolWorkingSettings as any)[k];
      if (candidate && typeof candidate === 'object') {
        toolWorkingSettings[k] = {
          color:
            typeof candidate.color === 'string' && candidate.color
              ? candidate.color
              : defaults.toolWorkingSettings[k].color,
          width:
            typeof candidate.width === 'number' && Number.isFinite(candidate.width)
              ? Math.max(1, Math.min(48, Math.round(candidate.width)))
              : defaults.toolWorkingSettings[k].width,
        };
      }
    }
  }

  const activeTool = validTool(obj.activeTool) ? obj.activeTool : defaults.activeTool;
  const activeSlotId =
    typeof obj.activeSlotId === 'string' && favoritePens.some((s) => s.id === obj.activeSlotId)
      ? obj.activeSlotId
      : obj.activeSlotId === null
      ? null
      : defaults.activeSlotId;

  const lastPenSnapshot: PenSnapshotForEraser =
    obj.lastPenSnapshot &&
    typeof obj.lastPenSnapshot === 'object' &&
    validTool(obj.lastPenSnapshot.tool)
      ? {
          tool: obj.lastPenSnapshot.tool,
          color:
            typeof obj.lastPenSnapshot.color === 'string' && obj.lastPenSnapshot.color
              ? obj.lastPenSnapshot.color
              : toolWorkingSettings[obj.lastPenSnapshot.tool].color,
          width:
            typeof obj.lastPenSnapshot.width === 'number' &&
            Number.isFinite(obj.lastPenSnapshot.width)
              ? Math.max(1, Math.min(48, Math.round(obj.lastPenSnapshot.width)))
              : toolWorkingSettings[obj.lastPenSnapshot.tool].width,
          activeSlotId:
            typeof obj.lastPenSnapshot.activeSlotId === 'string'
              ? obj.lastPenSnapshot.activeSlotId
              : null,
        }
      : {
          tool: activeTool,
          color: toolWorkingSettings[activeTool].color,
          width: toolWorkingSettings[activeTool].width,
          activeSlotId,
        };

  return {
    favoritePens,
    activeTool,
    activeSlotId,
    isEraserActive: false,
    eraserMode: obj.eraserMode === 'standard' ? 'standard' : 'stroke',
    eraserRadius:
      typeof obj.eraserRadius === 'number' && Number.isFinite(obj.eraserRadius)
        ? Math.max(8, Math.min(64, Math.round(obj.eraserRadius)))
        : defaults.eraserRadius,
    eraserAutoDeselect: Boolean(obj.eraserAutoDeselect),
    eraseHighlighterOnly: Boolean(obj.eraseHighlighterOnly),
    lastPenSnapshot,
    toolWorkingSettings,
    recentColors:
      Array.isArray(obj.recentColors) && obj.recentColors.length > 0
        ? obj.recentColors.filter((c): c is string => typeof c === 'string').slice(0, 6)
        : defaults.recentColors,
    radialHandedness: obj.radialHandedness === 'left' ? 'left' : 'right',
  };
}

export async function persistPenPreferences(prefs: SharedPenPreferences): Promise<void> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY_PEN_PREFS, JSON.stringify(prefs));
  } catch (e) {
    console.warn('Failed to persist pen preferences:', e);
  }
}

export function getPenColorDisplayName(color: string): string {
  const clean = (color || '').trim().toUpperCase();
  const match = FIXED_PEN_COLORS.find((item) => item.color.toUpperCase() === clean);
  return match ? `${match.label} (${clean})` : clean;
}

/**
 * Splits a freehand point list into contiguous segments outside the eraser circle.
 * Used when eraserMode === 'standard' ('닿은 부분' partial erasing).
 */
export function splitPointsByEraser<T extends { x: number; y: number }>(
  points: T[],
  ex: number,
  ey: number,
  radius: number
): T[][] {
  if (!points || points.length === 0) return [];
  const r2 = radius * radius;
  const segments: T[][] = [];
  let current: T[] = [];

  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    const dx = pt.x - ex;
    const dy = pt.y - ey;
    if (dx * dx + dy * dy <= r2) {
      if (current.length >= 2 || (points.length === 1 && current.length >= 1)) {
        segments.push(current);
      }
      current = [];
    } else {
      current.push(pt);
    }
  }
  if (current.length >= 2 || (points.length === 1 && current.length >= 1)) {
    segments.push(current);
  }
  return segments;
}
