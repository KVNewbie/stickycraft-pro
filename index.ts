// Hermes TextDecoder latin1 / binary polyfill (only when runtime lacks native support)
if (typeof TextDecoder !== 'undefined') {
  const OriginalTextDecoder = TextDecoder;
  const needsPolyfill = (() => {
    try {
      new OriginalTextDecoder('latin1');
      new OriginalTextDecoder('windows-1252');
      return false;
    } catch {
      return true;
    }
  })();

  if (needsPolyfill) {
    // WHATWG Windows-1252 0x80..0x9F code point mapping
    const WIN1252_HIGH = [
      0x20ac, 0x0081, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021,
      0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0x008d, 0x017d, 0x008f,
      0x0090, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014,
      0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x009d, 0x017e, 0x0178,
    ];
    const WIN1252_LABELS = new Set([
      'latin1', 'latin', 'iso88591', 'windows1252', 'cp1252', 'ascii', 'usascii',
    ]);
    const RAW_BYTE_LABELS = new Set(['binary', 'xuserdefined']);

    (globalThis as any).TextDecoder = class PatchedTextDecoder {
      encoding: string;
      decoder: any;
      fatal: boolean;
      ignoreBOM: boolean;
      private useWin1252 = false;
      private useRawBytes = false;

      constructor(label: string = 'utf-8', options?: any) {
        const normalized = (label || 'utf-8').toLowerCase().replace(/[^a-z0-9]/g, '');
        if (WIN1252_LABELS.has(normalized)) {
          this.encoding = 'windows-1252';
          this.useWin1252 = true;
          this.decoder = null;
        } else if (RAW_BYTE_LABELS.has(normalized)) {
          this.encoding = 'latin1';
          this.useRawBytes = true;
          this.decoder = null;
        } else {
          this.encoding = label;
          try {
            this.decoder = new OriginalTextDecoder(label, options);
          } catch {
            this.decoder = new OriginalTextDecoder('utf-8', options);
          }
        }
        this.fatal = options?.fatal || false;
        this.ignoreBOM = options?.ignoreBOM || false;
      }

      decode(input?: BufferSource, options?: any): string {
        if (this.useWin1252 || this.useRawBytes) {
          if (!input) return '';
          const bytes =
            input instanceof Uint8Array
              ? input
              : ArrayBuffer.isView(input)
              ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
              : new Uint8Array(input);
          const CHUNK = 4096;
          const parts: string[] = [];
          for (let start = 0; start < bytes.length; start += CHUNK) {
            const end = Math.min(bytes.length, start + CHUNK);
            const codes = new Array<number>(end - start);
            for (let i = start; i < end; i++) {
              const b = bytes[i];
              codes[i - start] =
                this.useWin1252 && b >= 0x80 && b <= 0x9f ? WIN1252_HIGH[b - 0x80] : b;
            }
            parts.push(String.fromCharCode(...codes));
          }
          return parts.join('');
        }
        return this.decoder ? this.decoder.decode(input, options) : '';
      }
    };
  }
}

if (typeof document !== 'undefined' && document.documentElement) {
  document.documentElement.lang = 'ko';
}

import { registerRootComponent } from 'expo';
import App from './App';

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
