import { Platform } from 'react-native';
import { NoteImage } from '../types/note';

export interface InitialImageSizeOptions {
  /** 최초 삽입 시 기본 최대 가로 폭 (px). 텍스트 메모 기본 260, 캔버스/PDF 기본 280 */
  maxWidth?: number;
  /** 세로가 매우 긴 이미지(웹 전체 캡처 등)의 최초 삽입 최대 높이 (px) */
  maxHeight?: number;
  /** 너무 작은 아이콘이 과도하게 찌그러지지 않도록 하는 최소 폭 */
  minWidth?: number;
}

export interface NormalizedImageResult {
  uri: string;
  naturalWidth: number;
  naturalHeight: number;
  displayWidth: number;
  displayHeight: number;
}

/**
 * 원본 이미지 해상도(naturalW x naturalH)를 바탕으로
 * 비율을 100% 유지하면서 부담 없는 최초 삽입 크기(displayWidth x displayHeight)를 계산합니다.
 * - 4K 스크린샷(3840x2160) -> maxWidth 260 기준 약 260x146으로 깔끔하게 시작
 * - 세로가 긴 모바일 캡처(900x2400) -> maxHeight 220 기준 약 83x220(최소 폭 보정 포함)
 * - 원래 작은 이미지(140x90) -> 불필요하게 억지로 키우지 않고 원본 크기 유지
 */
export function computeInitialImageDisplaySize(
  naturalWidth: number,
  naturalHeight: number,
  options: InitialImageSizeOptions = {}
): { width: number; height: number } {
  const maxWidth = options.maxWidth ?? 260;
  const maxHeight = options.maxHeight ?? 220;
  const minWidth = options.minWidth ?? 96;

  const safeW = Number.isFinite(naturalWidth) && naturalWidth > 0 ? naturalWidth : maxWidth;
  const safeH = Number.isFinite(naturalHeight) && naturalHeight > 0 ? naturalHeight : Math.round(maxWidth * 0.65);

  const scaleByW = safeW > maxWidth ? maxWidth / safeW : 1;
  const scaleByH = safeH > maxHeight ? maxHeight / safeH : 1;
  const scale = Math.min(scaleByW, scaleByH, 1);

  let width = Math.round(safeW * scale);
  let height = Math.round(safeH * scale);

  // 세로가 극단적으로 긴 이미지라도 조작 핸들이 겹치지 않도록 최소 폭 보장
  if (width < minWidth && safeW >= minWidth) {
    const ratio = safeH / safeW;
    width = minWidth;
    height = Math.min(Math.round(maxHeight * 1.25), Math.max(60, Math.round(width * ratio)));
  }

  return {
    width: Math.max(64, width),
    height: Math.max(48, height),
  };
}

/**
 * 주어진 가로 폭에 맞춰 원본 비율을 유지한 높이를 계산합니다.
 */
export function computeAspectHeight(
  targetWidth: number,
  naturalWidth?: number,
  naturalHeight?: number,
  fallbackHeight?: number
): number {
  if (naturalWidth && naturalHeight && naturalWidth > 0 && naturalHeight > 0) {
    return Math.max(48, Math.round((targetWidth * naturalHeight) / naturalWidth));
  }
  return Math.max(48, Math.round(fallbackHeight || targetWidth * 0.65));
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('이미지를 읽을 수 없습니다.'));
      }
    };
    reader.onerror = () => reject(new Error('이미지 읽기에 실패했습니다.'));
    reader.readAsDataURL(blob);
  });
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('이미지를 불러오지 못했습니다.'));
    img.src = src;
  });
}

/**
 * 웹 환경에서 대형 스크린샷/사진(4K 등)을 선명하면서도 저장 용량 부담이 적은
 * 최대 1400px 이하의 Data URL로 정규화하고, 적정 초기 표시 크기를 함께 반환합니다.
 */
export async function normalizeWebImage(
  input: Blob | string,
  options: InitialImageSizeOptions & { maxStoreEdge?: number } = {}
): Promise<NormalizedImageResult> {
  const maxStoreEdge = options.maxStoreEdge ?? 1400;
  const rawDataUrl = typeof input === 'string' ? input : await readBlobAsDataUrl(input);

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    const fallback = computeInitialImageDisplaySize(800, 520, options);
    return {
      uri: rawDataUrl,
      naturalWidth: 800,
      naturalHeight: 520,
      displayWidth: fallback.width,
      displayHeight: fallback.height,
    };
  }

  const img = await loadHtmlImage(rawDataUrl);
  const origW = img.naturalWidth || img.width || 800;
  const origH = img.naturalHeight || img.height || 520;

  let finalUri = rawDataUrl;
  let storedW = origW;
  let storedH = origH;

  // 큰 이미지(> 1400px 또는 > 450KB)는 오프스크린 캔버스에서 화질 손실 최소화 압축
  const isPng = rawDataUrl.startsWith('data:image/png');
  const needsResize = Math.max(origW, origH) > maxStoreEdge;
  const needsCompress = rawDataUrl.length > 480_000;

  if (needsResize || needsCompress) {
    const scale = needsResize ? maxStoreEdge / Math.max(origW, origH) : 1;
    storedW = Math.max(1, Math.round(origW * scale));
    storedH = Math.max(1, Math.round(origH * scale));

    try {
      const canvas = document.createElement('canvas');
      canvas.width = storedW;
      canvas.height = storedH;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, storedW, storedH);
        // PNG라도 대용량 스크린샷(투명도 불필요한 불투명 캡처)은 JPEG 0.88로 대폭 경량화
        if (isPng && rawDataUrl.length < 350_000) {
          finalUri = canvas.toDataURL('image/png');
        } else {
          const jpegCandidate = canvas.toDataURL('image/jpeg', 0.88);
          finalUri = jpegCandidate.length < rawDataUrl.length ? jpegCandidate : canvas.toDataURL('image/png');
        }
      }
    } catch {
      // canvas taint 등 예외 시 원본 유지
    }
  }

  const display = computeInitialImageDisplaySize(storedW, storedH, options);
  return {
    uri: finalUri,
    naturalWidth: storedW,
    naturalHeight: storedH,
    displayWidth: display.width,
    displayHeight: display.height,
  };
}

/**
 * 표준 NoteImage 객체 생성 헬퍼 (적정 초기 크기 + 비율 메타데이터 포함)
 */
export function buildNoteImageFromNormalized(
  normalized: NormalizedImageResult,
  extra: Partial<NoteImage> = {}
): NoteImage {
  return {
    id: `img_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    uri: normalized.uri,
    naturalWidth: normalized.naturalWidth,
    naturalHeight: normalized.naturalHeight,
    customWidth: normalized.displayWidth,
    customHeight: normalized.displayHeight,
    size: 'medium',
    placement: 'inline',
    align: 'left',
    wrapMode: 'break',
    opacity: 1,
    ...extra,
  };
}

/**
 * 웹 `paste` 이벤트(Ctrl+V / Cmd+V)에서 클립보드 이미지 Blob 목록 추출
 */
export function extractImageBlobsFromPasteEvent(e: ClipboardEvent): Blob[] {
  const items = e.clipboardData?.items;
  if (!items) return [];
  const blobs: Blob[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) blobs.push(file);
    }
  }
  return blobs;
}

/**
 * 웹 `drop` 이벤트에서 드래그된 이미지 파일 목록 추출
 */
export function extractImageFilesFromDropEvent(e: DragEvent): File[] {
  const files = e.dataTransfer?.files;
  if (!files) return [];
  const result: File[] = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    if (f && f.type.startsWith('image/')) {
      result.push(f);
    }
  }
  return result;
}

/**
 * 버튼 클릭으로 시스템 클립보드의 이미지를 직접 읽어옵니다 (Web Clipboard API).
 */
export async function readImagesFromClipboardApi(): Promise<{
  blobs: Blob[];
  errorMessage?: string;
}> {
  if (Platform.OS !== 'web' || typeof navigator === 'undefined') {
    return {
      blobs: [],
      errorMessage: '모바일에서는 사진 추가 버튼으로 이미지를 선택해 주세요.',
    };
  }
  if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
    return {
      blobs: [],
      errorMessage: '이 브라우저에서는 Ctrl+V(Cmd+V) 단축키로 직접 붙여넣어 주세요.',
    };
  }
  try {
    const items = await navigator.clipboard.read();
    const blobs: Blob[] = [];
    for (const item of items) {
      const imageType = item.types.find((t) => t.startsWith('image/'));
      if (imageType) {
        const blob = await item.getType(imageType);
        blobs.push(blob);
      }
    }
    if (blobs.length === 0) {
      return {
        blobs: [],
        errorMessage: '클립보드에 복사된 이미지가 없습니다. 웹에서 이미지를 복사한 뒤 다시 눌러보세요.',
      };
    }
    return { blobs };
  } catch (err: any) {
    if (err?.name === 'NotAllowedError') {
      return {
        blobs: [],
        errorMessage: '클립보드 읽기 권한이 거부되었습니다. 본문에서 Ctrl+V로 바로 붙여넣을 수 있습니다.',
      };
    }
    return {
      blobs: [],
      errorMessage: '클립보드 이미지를 읽지 못했습니다. Ctrl+V로 직접 붙여넣어 보세요.',
    };
  }
}

export interface NormalizedImageBatchResult {
  added: Array<{ image: NormalizedImageResult; name: string }>;
  failed: Array<{ blob: Blob; name: string; reason: string }>;
}

/**
 * 여러 Blob/File 이미지를 일괄 정규화하고 성공 목록 + 실패 파일명/사유를 함께 반환합니다.
 */
export async function normalizeImagesBatch(
  inputs: Array<Blob | File>,
  options: InitialImageSizeOptions & { maxStoreEdge?: number } = {}
): Promise<NormalizedImageBatchResult> {
  const added: NormalizedImageBatchResult['added'] = [];
  const failed: NormalizedImageBatchResult['failed'] = [];

  for (let i = 0; i < inputs.length; i++) {
    const item = inputs[i];
    const name =
      (item as File)?.name?.trim() ||
      `이미지_${i + 1}${item?.type ? `.${item.type.split('/')[1] || 'img'}` : ''}`;
    try {
      const normalized = await normalizeWebImage(item, options);
      added.push({ image: normalized, name });
    } catch (err: any) {
      failed.push({
        blob: item,
        name,
        reason: err?.message || '이미지 형식을 읽을 수 없습니다.',
      });
    }
  }

  return { added, failed };
}

/**
 * 기기(웹 파일 선택기 또는 모바일 갤러리)에서 이미지를 선택하고 성공 결과 + 실패 파일명을 반환합니다.
 */
export async function pickImagesWithReport(
  options: InitialImageSizeOptions = {}
): Promise<{
  added: NormalizedImageResult[];
  failedFiles: File[];
  failedNames: string[];
  errorMessage?: string;
}> {
  if (Platform.OS === 'web') {
    if (typeof document === 'undefined') {
      return { added: [], failedFiles: [], failedNames: [] };
    }
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      input.multiple = true;
      input.style.display = 'none';
      input.onchange = async () => {
        const files = input.files ? Array.from(input.files) : [];
        input.remove();
        const batch = await normalizeImagesBatch(files, options);
        resolve({
          added: batch.added.map((a) => a.image),
          failedFiles: batch.failed.map((f) => f.blob as File),
          failedNames: batch.failed.map((f) => f.name),
        });
      };
      input.oncancel = () => {
        input.remove();
        resolve({ added: [], failedFiles: [], failedNames: [] });
      };
      document.body.appendChild(input);
      input.click();
    });
  }

  try {
    const ImagePicker = require('expo-image-picker');
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      return {
        added: [],
        failedFiles: [],
        failedNames: [],
        errorMessage: '사진 보관함 접근 권한이 필요합니다. 기기 설정에서 권한을 허용해 주세요.',
      };
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsMultipleSelection: true,
      quality: 0.85,
      base64: true,
    });
    if (res.canceled || !res.assets) {
      return { added: [], failedFiles: [], failedNames: [] };
    }

    const added: NormalizedImageResult[] = [];
    const failedNames: string[] = [];
    res.assets.forEach((asset: any, idx: number) => {
      const uri = asset.base64
        ? `data:${asset.mimeType || 'image/jpeg'};base64,${asset.base64}`
        : asset.uri;
      if (!uri) {
        failedNames.push(asset.fileName || `사진_${idx + 1}`);
        return;
      }
      const natW = asset.width || 800;
      const natH = asset.height || 600;
      const display = computeInitialImageDisplaySize(natW, natH, options);
      added.push({
        uri,
        naturalWidth: natW,
        naturalHeight: natH,
        displayWidth: display.width,
        displayHeight: display.height,
      });
    });

    return { added, failedFiles: [], failedNames };
  } catch {
    return {
      added: [],
      failedFiles: [],
      failedNames: [],
      errorMessage: '사진을 불러오지 못했습니다. 다시 시도해 주세요.',
    };
  }
}

/**
 * 기기(웹 파일 선택기 또는 모바일 갤러리)에서 이미지를 선택해 정규화된 결과 배열 반환
 */
export async function pickImagesFromDevice(
  options: InitialImageSizeOptions = {}
): Promise<NormalizedImageResult[]> {
  const res = await pickImagesWithReport(options);
  return res.added;
}

export interface NormalizedCropRect {
  nx: number;
  ny: number;
  nw: number;
  nh: number;
}

/**
 * 원본 이미지 정규화 좌표(0~1)의 마커를 크롭된 뷰포트(0~1) 좌표로 변환합니다.
 */
export function mapOriginalPinToViewport(
  pin: { nx: number; ny: number },
  cropRect?: NormalizedCropRect | null
): { vx: number; vy: number; visible: boolean } {
  if (!cropRect) {
    return { vx: pin.nx, vy: pin.ny, visible: true };
  }
  const nw = Math.max(0.01, cropRect.nw);
  const nh = Math.max(0.01, cropRect.nh);
  const vx = (pin.nx - cropRect.nx) / nw;
  const vy = (pin.ny - cropRect.ny) / nh;
  return {
    vx: Math.max(0, Math.min(1, vx)),
    vy: Math.max(0, Math.min(1, vy)),
    visible: vx >= -0.02 && vx <= 1.02 && vy >= -0.02 && vy <= 1.02,
  };
}

/**
 * 뷰포트(크롭 영역 포함) 내 탭 좌표(0~1)를 원본 이미지 기준 정규화 좌표(0~1)로 변환합니다.
 */
export function mapViewportPointToOriginalPin(
  vx: number,
  vy: number,
  cropRect?: NormalizedCropRect | null
): { nx: number; ny: number } {
  const clampedVx = Math.max(0, Math.min(1, vx));
  const clampedVy = Math.max(0, Math.min(1, vy));
  if (!cropRect) {
    return { nx: clampedVx, ny: clampedVy };
  }
  return {
    nx: Math.max(0, Math.min(1, cropRect.nx + clampedVx * cropRect.nw)),
    ny: Math.max(0, Math.min(1, cropRect.ny + clampedVy * cropRect.nh)),
  };
}

export function isSameCropRect(
  a?: NormalizedCropRect | null,
  b?: NormalizedCropRect | null
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return (
    Math.abs(a.nx - b.nx) < 0.002 &&
    Math.abs(a.ny - b.ny) < 0.002 &&
    Math.abs(a.nw - b.nw) < 0.002 &&
    Math.abs(a.nh - b.nh) < 0.002
  );
}

/**
 * 네이티브 등 캔버스 크롭 변환이 제한된 환경에서도
 * 카드·에디터·뷰어가 동일한 cropRect 영역을 표시하도록 CSS/RN 크롭 뷰포트 스타일을 계산합니다.
 */
export function computeCropViewportTransform(cropRect?: NormalizedCropRect | null): {
  widthPct: string;
  heightPct: string;
  leftPct: string;
  topPct: string;
} | null {
  if (!cropRect) return null;
  const nw = Math.max(0.05, Math.min(1, cropRect.nw));
  const nh = Math.max(0.05, Math.min(1, cropRect.nh));
  const nx = Math.max(0, Math.min(1 - nw, cropRect.nx));
  const ny = Math.max(0, Math.min(1 - nh, cropRect.ny));
  return {
    widthPct: `${(100 / nw).toFixed(2)}%`,
    heightPct: `${(100 / nh).toFixed(2)}%`,
    leftPct: `${(-(nx / nw) * 100).toFixed(2)}%`,
    topPct: `${(-(ny / nh) * 100).toFixed(2)}%`,
  };
}

export interface CroppedImageRenderResult {
  uri: string;
  croppedApplied: boolean;
  unsupportedReason?: string;
}

/**
 * 비파괴 크롭 영역(cropRect)을 적용해 렌더링 URI와 실제 크롭 픽셀 변환 성공 여부를 반환합니다.
 * 네이티브 환경에서는 무음으로 원본을 통과시키지 않고 croppedApplied: false와 사유를 명시합니다.
 */
export async function renderCroppedImageWithStatus(
  uri: string,
  cropRect?: NormalizedCropRect | null
): Promise<CroppedImageRenderResult> {
  if (!cropRect) {
    return { uri, croppedApplied: true };
  }
  if (
    Platform.OS !== 'web' ||
    typeof document === 'undefined' ||
    typeof window === 'undefined'
  ) {
    return {
      uri,
      croppedApplied: false,
      unsupportedReason:
        '현재 플랫폼에서는 크롭 이미지 파일 내보내기가 지원되지 않아 화면 크롭 및 원본 복사로 동작합니다.',
    };
  }
  try {
    const img = await loadHtmlImage(uri);
    const fullW = img.naturalWidth || img.width || 400;
    const fullH = img.naturalHeight || img.height || 300;
    const sx = Math.max(0, Math.round(cropRect.nx * fullW));
    const sy = Math.max(0, Math.round(cropRect.ny * fullH));
    const sw = Math.max(1, Math.min(fullW - sx, Math.round(cropRect.nw * fullW)));
    const sh = Math.max(1, Math.min(fullH - sy, Math.round(cropRect.nh * fullH)));
    const canvas = document.createElement('canvas');
    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return {
        uri,
        croppedApplied: false,
        unsupportedReason: '캔버스 컨텍스트를 열 수 없어 크롭 이미지 변환에 실패했습니다.',
      };
    }
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
    return { uri: canvas.toDataURL('image/png'), croppedApplied: true };
  } catch {
    return {
      uri,
      croppedApplied: false,
      unsupportedReason: '이미지 보안 정책 또는 형식 제한으로 크롭 파일 생성에 실패했습니다.',
    };
  }
}

/**
 * 비파괴 크롭 영역(cropRect)이 지정된 경우 실제 크롭된 영역만 Data URL로 추출합니다. (원본 URI는 변경하지 않음)
 */
export async function renderCroppedImageDataUrl(
  uri: string,
  cropRect?: NormalizedCropRect | null
): Promise<string> {
  const res = await renderCroppedImageWithStatus(uri, cropRect);
  return res.uri;
}

export interface ClipboardImageCheckResult {
  supported: boolean;
  state: 'granted' | 'prompt' | 'denied' | 'unsupported';
  reason?: string;
}

/**
 * 현재 플랫폼·브라우저가 이미지 클립보드 쓰기를 지원하는지 동기적으로 판별합니다.
 */
export function isImageClipboardPlatformSupported(): boolean {
  if (Platform.OS !== 'web') return false;
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return true;
  }
  const ClipboardItemCtor = (window as any).ClipboardItem;
  return Boolean(
    navigator.clipboard &&
      typeof navigator.clipboard.write === 'function' &&
      ClipboardItemCtor
  );
}

/**
 * 이미지 클립보드 복사 전 플랫폼 지원 여부 및 브라우저 권한 상태를 사전 확인합니다.
 */
export async function checkImageClipboardPermission(): Promise<ClipboardImageCheckResult> {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      supported: false,
      state: 'unsupported',
      reason: '네이티브 모바일 환경에서는 이미지 클립보드 직접 복사를 지원하지 않습니다.',
    };
  }
  const ClipboardItemCtor = (window as any).ClipboardItem;
  if (!navigator.clipboard || typeof navigator.clipboard.write !== 'function' || !ClipboardItemCtor) {
    return {
      supported: false,
      state: 'unsupported',
      reason: '이 브라우저에서는 이미지 클립보드 쓰기(ClipboardItem)를 지원하지 않습니다.',
    };
  }
  try {
    if (navigator.permissions && typeof navigator.permissions.query === 'function') {
      const status = await navigator.permissions.query({
        name: 'clipboard-write' as PermissionName,
      });
      if (status?.state === 'denied') {
        return {
          supported: true,
          state: 'denied',
          reason: '클립보드 쓰기 권한이 거부되었습니다. 브라우저 권한 설정에서 허용해 주세요.',
        };
      }
      if (status?.state === 'granted' || status?.state === 'prompt') {
        return { supported: true, state: status.state };
      }
    }
  } catch {
    // Some browsers throw on querying 'clipboard-write'; proceed with prompt fallback
  }
  return { supported: true, state: 'prompt' };
}

export interface CopyImageClipboardResult {
  ok: boolean;
  croppedApplied: boolean;
  reason?: string;
}

/**
 * 이미지 Data URL(및 선택적 크롭 영역)을 PNG로 클립보드에 복사하며, 실패/미지원 사유를 명확히 반환합니다.
 */
export async function copyImageUriToClipboardDetailed(
  uri: string,
  cropRect?: NormalizedCropRect | null
): Promise<CopyImageClipboardResult> {
  const perm = await checkImageClipboardPermission();
  if (!perm.supported || perm.state === 'denied') {
    return {
      ok: false,
      croppedApplied: false,
      reason:
        cropRect && Platform.OS !== 'web'
          ? '네이티브 기기에서는 잘라낸 영역 이미지 클립보드 복사가 지원되지 않습니다. 웹 브라우저를 이용해 주세요.'
          : perm.reason || '클립보드 복사를 사용할 수 없습니다.',
    };
  }
  try {
    const img = await loadHtmlImage(uri);
    const fullW = img.naturalWidth || img.width || 400;
    const fullH = img.naturalHeight || img.height || 300;
    const sx = cropRect ? Math.max(0, Math.round(cropRect.nx * fullW)) : 0;
    const sy = cropRect ? Math.max(0, Math.round(cropRect.ny * fullH)) : 0;
    const sw = cropRect
      ? Math.max(1, Math.min(fullW - sx, Math.round(cropRect.nw * fullW)))
      : fullW;
    const sh = cropRect
      ? Math.max(1, Math.min(fullH - sy, Math.round(cropRect.nh * fullH)))
      : fullH;
    const canvas = document.createElement('canvas');
    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { ok: false, croppedApplied: false, reason: '캔버스 이미지 변환에 실패했습니다.' };
    }
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/png')
    );
    if (!pngBlob) {
      return { ok: false, croppedApplied: false, reason: 'PNG 이미지 인코딩에 실패했습니다.' };
    }
    const ClipboardItemCtor = (window as any).ClipboardItem;
    await navigator.clipboard.write([new ClipboardItemCtor({ 'image/png': pngBlob })]);
    return { ok: true, croppedApplied: Boolean(cropRect) };
  } catch (err: any) {
    return {
      ok: false,
      croppedApplied: false,
      reason:
        err?.name === 'NotAllowedError'
          ? '클립보드 접근 권한이 거부되었습니다. 브라우저 설정에서 클립보드를 허용해 주세요.'
          : '이미지 클립보드 복사에 실패했습니다. 원본 다운로드 또는 웹 브라우저를 확인해 주세요.',
    };
  }
}

/**
 * 이미지 Data URL(및 선택적 크롭 영역)을 PNG로 클립보드에 복사 (Web)
 */
export async function copyImageUriToClipboard(
  uri: string,
  cropRect?: NormalizedCropRect | null
): Promise<boolean> {
  const res = await copyImageUriToClipboardDetailed(uri, cropRect);
  return res.ok;
}

/**
 * 이미지 Data URL을 파일로 다운로드 저장 (Web)
 */
export function downloadImageUri(uri: string, filename = `stickycraft-image-${Date.now()}.png`): boolean {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return false;
  try {
    const a = document.createElement('a');
    a.href = uri;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    return true;
  } catch {
    return false;
  }
}
