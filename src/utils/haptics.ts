import { Platform } from 'react-native';

export type HapticCue =
  | 'toolSwitch'
  | 'gesturePanStart'
  | 'zoomSnap'
  | 'undo'
  | 'redo'
  | 'shapeSnap'
  | 'stylusDetected'
  | 'pageTurn'
  | 'eraser';

let globalHapticsEnabled = true;

export function setGlobalHapticsEnabled(enabled: boolean): void {
  globalHapticsEnabled = enabled;
}

export function getGlobalHapticsEnabled(): boolean {
  return globalHapticsEnabled;
}

const WEB_VIBRATE_PATTERNS: Record<HapticCue, number | number[]> = {
  toolSwitch: 8,
  gesturePanStart: 12,
  zoomSnap: 14,
  undo: [14, 24, 10],
  redo: [10, 20, 14],
  shapeSnap: [10, 28, 18],
  stylusDetected: [10, 20, 10],
  pageTurn: 8,
  eraser: 10,
};

/**
 * 크로스 플랫폼 햅틱 피드백 엔진:
 * - iOS / Android: expo-haptics 네이티브 Taptic Engine / Linear Resonant Actuator 호출
 * - Android Web 등 진동 지원 브라우저: navigator.vibrate 경량 패턴 폴백
 * - 미지원 환경(데스크톱 브라우저 등)에서는 예외 없이 조용히 무시
 */
export function triggerHaptic(cue: HapticCue, enabledOverride?: boolean): void {
  const isEnabled = enabledOverride ?? globalHapticsEnabled;
  if (!isEnabled) return;

  if (Platform.OS === 'web') {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(WEB_VIBRATE_PATTERNS[cue]);
      }
    } catch {
      // ignore unsupported vibration API
    }
    return;
  }

  try {
    const Haptics = require('expo-haptics');
    if (!Haptics) return;

    switch (cue) {
      case 'toolSwitch':
      case 'pageTurn':
      case 'zoomSnap':
        Haptics.selectionAsync?.().catch?.(() => {});
        break;
      case 'gesturePanStart':
      case 'stylusDetected':
      case 'eraser':
        Haptics.impactAsync?.(Haptics.ImpactFeedbackStyle.Light).catch?.(() => {});
        break;
      case 'undo':
      case 'redo':
        Haptics.impactAsync?.(Haptics.ImpactFeedbackStyle.Medium).catch?.(() => {});
        break;
      case 'shapeSnap':
        Haptics.notificationAsync?.(Haptics.NotificationFeedbackType.Success).catch?.(() => {});
        break;
    }
  } catch {
    // ignore if native module unavailable
  }
}
