import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';

interface EscapeStackEntry {
  token: symbol;
  priority: number;
}

const activeEscapeStack: EscapeStackEntry[] = [];
let suppressKeyUpUntil = 0;
let interceptedDocumentRef: Document | null = null;

function getTopEscapeToken(): symbol | null {
  if (activeEscapeStack.length === 0) return null;
  let best = activeEscapeStack[0];
  for (let i = 1; i < activeEscapeStack.length; i++) {
    if (activeEscapeStack[i].priority >= best.priority) {
      best = activeEscapeStack[i];
    }
  }
  return best.token;
}

/**
 * React Native Web의 <Modal>은 document 'keyup'('Escape')에서 onRequestClose를 호출합니다.
 * keydown에서 이미 Escape를 소비한 경우 같은 키 입력의 keyup이 하위 모달을 연쇄 종료하지 않도록 차단합니다.
 */
export function suppressNextEscapeKeyUp(): void {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;
  if (typeof document.addEventListener !== 'function') return;
  suppressKeyUpUntil = Date.now() + 1200;
  if (interceptedDocumentRef !== document) {
    interceptedDocumentRef = document;
    document.addEventListener(
      'keyup',
      (ev: KeyboardEvent) => {
        if (ev.key !== 'Escape') return;
        if ((ev as any).isComposing || (ev as any).keyCode === 229 || Date.now() <= suppressKeyUpUntil) {
          suppressKeyUpUntil = 0;
          ev.preventDefault?.();
          ev.stopImmediatePropagation?.();
          ev.stopPropagation?.();
        }
      },
      true
    );
  }
}

export function restoreFocusBySelectors(selectors?: string[]): void {
  if (!Array.isArray(selectors) || selectors.length === 0) return;
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;
  for (const selector of selectors) {
    const el = document.querySelector?.(selector) as HTMLElement | null;
    if (el && typeof el.focus === 'function') {
      el.focus();
      break;
    }
  }
}

/**
 * 데스크톱 웹 환경에서 활성화된 모달/시트를 최상단 우선순위(Escape 스택)로 닫고,
 * capture 단계에서 수신해 TextInput의 stopPropagation 뒤에서도 동작하며,
 * 필요한 경우 모달을 열었던 트리거 요소로 포커스를 복원하는 공통 훅입니다.
 */
export function useWebEscapeKey(
  visible: boolean,
  onClose: () => void,
  options?: {
    disabled?: boolean;
    priority?: number;
    restoreFocusSelectors?: string[];
  }
): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const selectorsKey = (options?.restoreFocusSelectors || []).join('\n');
  const disabled = Boolean(options?.disabled);
  const priority = options?.priority ?? 10;

  useEffect(() => {
    if (!visible || disabled || Platform.OS !== 'web' || typeof window === 'undefined') {
      return;
    }

    const token = Symbol('web_escape_modal');
    activeEscapeStack.push({ token, priority });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || (e as any).repeat) return;
      if ((e as any).isComposing || (e as any).keyCode === 229) {
        suppressNextEscapeKeyUp();
        return;
      }
      if (getTopEscapeToken() !== token) return;
      suppressNextEscapeKeyUp();
      e.preventDefault?.();
      e.stopImmediatePropagation?.();
      e.stopPropagation?.();
      onCloseRef.current();
      if (selectorsKey) {
        restoreFocusBySelectors(selectorsKey.split('\n').filter(Boolean));
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      const idx = activeEscapeStack.findIndex((entry) => entry.token === token);
      if (idx >= 0) activeEscapeStack.splice(idx, 1);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [visible, disabled, priority, selectorsKey]);
}
