export type WorkspaceToolId =
  | 'hand'
  | 'fountain'
  | 'pen'
  | 'highlighter'
  | 'eraser'
  | 'shape'
  | 'text'
  | 'lasso'
  | 'snippet'
  | 'laser'
  | 'stamp'
  | 'redact'
  | 'whiteout'
  | 'comment';

export type ToolbarLayoutMode = 'fixed' | 'radial';
export type ToolbarHandedness = 'right' | 'left';
export type RadialTriggerMode = 'screen_button' | 'pen_button';
export type ViewportCategory = 'tablet' | 'compact';

export interface ToolbarViewportStats {
  switchCount: number;
  totalSwitchMs: number;
  avgSwitchMs: number;
  misclickCount: number;
  occlusionPercent: number;
}

export interface ToolbarModeAggregate {
  mode: ToolbarLayoutMode;
  switchCount: number;
  totalSwitchMs: number;
  avgSwitchMs: number;
  misclickCount: number;
  workflowCompletions: number;
  lastWorkflowDurationMs: number | null;
  occlusionPercent: number;
  samplesByViewport: Record<ViewportCategory, ToolbarViewportStats>;
}

export interface ToolbarComparisonState {
  fixed: ToolbarModeAggregate;
  radial: ToolbarModeAggregate;
  lastActionAt: number | null;
  lastTool: WorkspaceToolId | null;
  prevTool: WorkspaceToolId | null;
  workflowProgressIndex: number;
  workflowStartedAt: number | null;
}

const SWAP_ELIGIBLE_TOOLS: ReadonlySet<WorkspaceToolId> = new Set([
  'fountain',
  'pen',
  'highlighter',
  'eraser',
  'lasso',
  'shape',
  'text',
  'hand',
]);

export function getViewportCategory(viewportWidth: number): ViewportCategory {
  return viewportWidth >= 768 ? 'tablet' : 'compact';
}

export function getToolDisplayLabel(tool: WorkspaceToolId): string {
  switch (tool) {
    case 'fountain':
      return '만년필';
    case 'pen':
      return '펜';
    case 'highlighter':
      return '형광펜';
    case 'eraser':
      return '지우개';
    case 'lasso':
      return '선택';
    case 'hand':
      return '탐색';
    case 'shape':
      return '도형';
    case 'text':
      return '텍스트';
    case 'snippet':
      return '발췌';
    case 'laser':
      return '레이저';
    case 'stamp':
      return '스탬프';
    case 'redact':
      return '가림';
    case 'whiteout':
      return '수정테이프';
    case 'comment':
      return '댓글핀';
    default:
      return String(tool);
  }
}

export function getNextRecentToolsPair(
  currentPair: [WorkspaceToolId, WorkspaceToolId],
  nextTool: WorkspaceToolId
): [WorkspaceToolId, WorkspaceToolId] {
  if (!SWAP_ELIGIBLE_TOOLS.has(nextTool)) return currentPair;
  if (nextTool === currentPair[0]) return currentPair;
  return [nextTool, currentPair[0]];
}

export function calculateToolbarOcclusionPercent(
  toolbarWidth: number,
  toolbarHeight: number,
  viewportWidth: number,
  viewportHeight: number
): number {
  const vw = Math.max(1, viewportWidth);
  const vh = Math.max(1, viewportHeight);
  const area = Math.max(0, toolbarWidth) * Math.max(0, toolbarHeight);
  const pct = (area / (vw * vh)) * 100;
  return Math.max(0, Math.min(100, Math.round(pct * 10) / 10));
}

function createEmptyModeAggregate(mode: ToolbarLayoutMode): ToolbarModeAggregate {
  return {
    mode,
    switchCount: 0,
    totalSwitchMs: 0,
    avgSwitchMs: 0,
    misclickCount: 0,
    workflowCompletions: 0,
    lastWorkflowDurationMs: null,
    occlusionPercent: 0,
    samplesByViewport: {
      tablet: {
        switchCount: 0,
        totalSwitchMs: 0,
        avgSwitchMs: 0,
        misclickCount: 0,
        occlusionPercent: 0,
      },
      compact: {
        switchCount: 0,
        totalSwitchMs: 0,
        avgSwitchMs: 0,
        misclickCount: 0,
        occlusionPercent: 0,
      },
    },
  };
}

export function createEmptyToolbarComparisonState(): ToolbarComparisonState {
  return {
    fixed: createEmptyModeAggregate('fixed'),
    radial: createEmptyModeAggregate('radial'),
    lastActionAt: null,
    lastTool: 'fountain',
    prevTool: 'highlighter',
    workflowProgressIndex: 0,
    workflowStartedAt: null,
  };
}

export function updateToolbarOcclusion(
  state: ToolbarComparisonState,
  params: {
    mode: ToolbarLayoutMode;
    toolbarWidth: number;
    toolbarHeight: number;
    viewportWidth: number;
    viewportHeight: number;
  }
): ToolbarComparisonState {
  const vp = getViewportCategory(params.viewportWidth);
  const pct = calculateToolbarOcclusionPercent(
    params.toolbarWidth,
    params.toolbarHeight,
    params.viewportWidth,
    params.viewportHeight
  );
  const target = state[params.mode];
  return {
    ...state,
    [params.mode]: {
      ...target,
      occlusionPercent: pct,
      samplesByViewport: {
        ...target.samplesByViewport,
        [vp]: {
          ...target.samplesByViewport[vp],
          occlusionPercent: pct,
        },
      },
    },
  };
}

export function recordToolbarWorkflowAction(
  state: ToolbarComparisonState,
  params: {
    mode: ToolbarLayoutMode;
    actionType: 'tool_switch' | 'next_page';
    toTool?: WorkspaceToolId;
    viewportWidth: number;
    now?: number;
  }
): ToolbarComparisonState {
  const now = typeof params.now === 'number' ? params.now : Date.now();
  const vp = getViewportCategory(params.viewportWidth);
  const prevAggregate = state[params.mode];

  const elapsed =
    state.lastActionAt !== null && now >= state.lastActionAt && now - state.lastActionAt <= 25000
      ? now - state.lastActionAt
      : null;

  let nextAgg: ToolbarModeAggregate = {
    ...prevAggregate,
    samplesByViewport: {
      ...prevAggregate.samplesByViewport,
      [vp]: { ...prevAggregate.samplesByViewport[vp] },
    },
  };

  let nextLastTool = state.lastTool;
  let nextPrevTool = state.prevTool;
  let workflowIdx = state.workflowProgressIndex;
  let workflowStart = state.workflowStartedAt;

  if (params.actionType === 'tool_switch' && params.toTool) {
    const toTool = params.toTool;
    if (toTool !== state.lastTool) {
      const addMs = elapsed !== null ? elapsed : 0;
      const newCount = nextAgg.switchCount + 1;
      const newTotalMs = nextAgg.totalSwitchMs + addMs;
      const isRapidBounceMisclick =
        elapsed !== null && elapsed > 0 && elapsed < 650 && state.prevTool === toTool;

      const prevVpStats = nextAgg.samplesByViewport[vp];
      const vpCount = prevVpStats.switchCount + 1;
      const vpTotalMs = prevVpStats.totalSwitchMs + addMs;

      nextAgg = {
        ...nextAgg,
        switchCount: newCount,
        totalSwitchMs: newTotalMs,
        avgSwitchMs: Math.round(newTotalMs / newCount),
        misclickCount: nextAgg.misclickCount + (isRapidBounceMisclick ? 1 : 0),
        samplesByViewport: {
          ...nextAgg.samplesByViewport,
          [vp]: {
            ...prevVpStats,
            switchCount: vpCount,
            totalSwitchMs: vpTotalMs,
            avgSwitchMs: Math.round(vpTotalMs / vpCount),
            misclickCount: prevVpStats.misclickCount + (isRapidBounceMisclick ? 1 : 0),
          },
        },
      };

      nextPrevTool = state.lastTool;
      nextLastTool = toTool;
    }

    if (toTool === 'fountain' || toTool === 'pen') {
      workflowIdx = 1;
      workflowStart = now;
    } else if (workflowIdx === 1 && toTool === 'highlighter') {
      workflowIdx = 2;
    } else if (workflowIdx === 2 && toTool === 'eraser') {
      workflowIdx = 3;
    }
  } else if (params.actionType === 'next_page') {
    if (workflowIdx === 3) {
      const durationMs = workflowStart !== null ? Math.max(0, now - workflowStart) : 0;
      nextAgg = {
        ...nextAgg,
        workflowCompletions: nextAgg.workflowCompletions + 1,
        lastWorkflowDurationMs: durationMs,
      };
      workflowIdx = 0;
      workflowStart = null;
    }
  }

  return {
    ...state,
    [params.mode]: nextAgg,
    lastActionAt: now,
    lastTool: nextLastTool,
    prevTool: nextPrevTool,
    workflowProgressIndex: workflowIdx,
    workflowStartedAt: workflowStart,
  };
}
