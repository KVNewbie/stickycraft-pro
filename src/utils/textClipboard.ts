import { Platform } from 'react-native';

/**
 * 웹(navigator.clipboard)과 네이티브(expo-clipboard)에서 실제로 클립보드 쓰기가 성공했을 때만 true를 반환합니다.
 * 클립보드 API가 없거나 권한 거부·예외가 발생하면 절대 성공으로 위장하지 않고 false를 반환합니다.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof text !== 'string') return false;

  if (Platform.OS === 'web') {
    if (
      typeof navigator === 'undefined' ||
      !navigator.clipboard ||
      typeof navigator.clipboard.writeText !== 'function'
    ) {
      return false;
    }
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const ExpoClipboard = require('expo-clipboard');
    const setStringAsync =
      ExpoClipboard?.setStringAsync || ExpoClipboard?.default?.setStringAsync;
    if (typeof setStringAsync !== 'function') {
      return false;
    }
    const result = await setStringAsync(text);
    return result !== false;
  } catch {
    return false;
  }
}
