import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';

export const KOREAN_PDF_FONT_FAMILY = 'NanumGothic';

export interface PdfOcrFontExportStatus {
  embeddedNonAsciiSpans: number;
  skippedNonAsciiSpans: number;
  droppedUnsupportedGlyphs: number;
  usedKoreanFont: boolean;
}

const NON_WIN_ANSI_RE = /[^\x00-\x7E\xA0-\xFF]/;

export function hasNonWinAnsiText(text: string): boolean {
  return NON_WIN_ANSI_RE.test(String(text || ''));
}

let cachedFontBytes: Uint8Array | null = null;
let overrideLoader: (() => Promise<Uint8Array | null>) | null = null;
let cachedFontkit: any | null = null;

/**
 * 단위 테스트(Node) 환경에서 폰트 바이트 로더를 주입할 때 사용합니다.
 */
export function setKoreanPdfFontBytesLoader(
  loader: (() => Promise<Uint8Array | null>) | null
): void {
  overrideLoader = loader;
  cachedFontBytes = null;
}

function decodeBase64ToBytes(base64: string): Uint8Array {
  const clean = base64.includes(',') ? base64.split(',')[1] : base64;
  if (typeof globalThis.atob === 'function') {
    const bin = globalThis.atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(clean, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  throw new Error('Base64 decoder unavailable');
}

/**
 * NanumGothic-Regular.ttf (SIL OFL 1.1) 바이트를 지연 로드합니다.
 * - 앱 초기 JS 번들에 2MB를 포함하지 않고, 비-WinAnsi(한글 등) PDF 내보내기 시점에만 로드합니다.
 */
export async function loadKoreanPdfFontBytes(): Promise<Uint8Array | null> {
  if (cachedFontBytes && cachedFontBytes.byteLength > 0) {
    return cachedFontBytes;
  }
  if (overrideLoader) {
    try {
      const bytes = await overrideLoader();
      if (bytes && bytes.byteLength > 0) {
        cachedFontBytes = bytes;
        return cachedFontBytes;
      }
    } catch {
      return null;
    }
    return null;
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { Asset } = require('expo-asset');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const fontModule = require('../../assets/fonts/NanumGothic-Regular.ttf');
    const asset = Asset.fromModule(fontModule);
    if (!asset.localUri) {
      await asset.downloadAsync();
    }
    const uri = asset.localUri || asset.uri;
    if (!uri) return null;

    if (Platform.OS === 'web' && typeof fetch === 'function') {
      const res = await fetch(uri);
      if (!res.ok) return null;
      const ab = await res.arrayBuffer();
      if (ab.byteLength === 0) return null;
      cachedFontBytes = new Uint8Array(ab);
      return cachedFontBytes;
    }

    const base64 = await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    if (!base64) return null;
    const bytes = decodeBase64ToBytes(base64);
    if (bytes.byteLength === 0) return null;
    cachedFontBytes = bytes;
    return cachedFontBytes;
  } catch (err) {
    console.warn('Korean PDF font load failed, falling back to WinAnsi:', err);
    return null;
  }
}

/**
 * @pdf-lib/fontkit 모듈을 지연 로드합니다.
 */
export async function loadPdfFontkit(): Promise<any | null> {
  if (cachedFontkit) return cachedFontkit;
  try {
    const mod: any = await import('@pdf-lib/fontkit');
    const kit = mod?.default && typeof mod.default.create === 'function' ? mod.default : mod;
    if (kit && typeof kit.create === 'function') {
      cachedFontkit = kit;
      return cachedFontkit;
    }
  } catch (err) {
    console.warn('@pdf-lib/fontkit load failed, falling back to WinAnsi:', err);
  }
  return null;
}

/**
 * 폰트 문자 집합에 포함된 글자만 남기고, 이모지·희귀 한자 등 미지원 글자만 안전하게 제거합니다.
 */
export function filterTextForFontCharSet(
  rawText: string,
  charSet: Set<number> | null
): { text: string; droppedChars: number } {
  const input = String(rawText || '').replace(/\r?\n/g, ' ');
  if (!charSet) {
    return { text: input.replace(/\s+/g, ' ').trim(), droppedChars: 0 };
  }
  let out = '';
  let droppedChars = 0;
  for (const ch of Array.from(input)) {
    const cp = ch.codePointAt(0);
    if (cp === undefined) continue;
    if (ch === ' ' || ch === '\t' || charSet.has(cp)) {
      out += ch;
    } else {
      droppedChars += 1;
      out += ' ';
    }
  }
  return { text: out.replace(/\s+/g, ' ').trim(), droppedChars };
}
