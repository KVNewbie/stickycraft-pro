import { Platform } from 'react-native';
import { jsPDF } from 'jspdf';
import {
  FreeHandStroke,
  CanvasTextBox,
  PageOverlayItem,
  PaperTemplate,
  PdfOutlineItem,
} from '../types/note';
import { getStrokeRenderDescriptor } from './inkPhysics';
import { drawRichTextBoxOnCanvas2D } from './richTextFormatting';

export interface ParsedPdfDocument {
  numPages: number;
  pageImages: Record<number, string>; // 1-based pageNumber -> DataURL
  pageTexts: Record<number, string>;  // 1-based pageNumber -> extracted text
  outline?: PdfOutlineItem[];          // 추출된 PDF 목차/TOC 목록
}

const PDFJS_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
const PDFJS_WORKER_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

/**
 * Web 환경에서 pdf.js 라이브러리를 동적으로 로드합니다.
 */
let pdfEnginePromise: Promise<any> | null = null;
async function ensurePdfJsLoaded(): Promise<any> {
  if (typeof window === 'undefined') throw new Error('PDF 가져오기는 웹에서 지원됩니다.');
  if ((window as any).pdfjsLib) return (window as any).pdfjsLib;
  if (pdfEnginePromise) return pdfEnginePromise;
  pdfEnginePromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const timeout = setTimeout(() => fail(), 20000);
    const fail = () => {
      clearTimeout(timeout); script.remove(); pdfEnginePromise = null;
      reject(new Error('PDF 엔진을 불러오지 못했습니다. 연결을 확인한 후 다시 시도해주세요.'));
    };
    script.src = PDFJS_CDN; script.async = true;
    script.onerror = fail;
    script.onload = () => {
      const engine = (window as any).pdfjsLib;
      if (!engine) { fail(); return; }
      clearTimeout(timeout);
      engine.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_CDN;
      resolve(engine);
    };
    document.head.appendChild(script);
  });
  return pdfEnginePromise;
}

/**
 * 실제 로컬 PDF 파일(File / Blob / DataURL)을 파싱하여
 * 각 페이지를 고해상도 이미지(DataURL)와 텍스트로 변환합니다.
 */
export async function loadPdfPagesFromFile(
  fileOrUri: File | Blob | string,
  maxPages: number = 100
): Promise<ParsedPdfDocument> {
  if (Platform.OS !== 'web' || typeof window === 'undefined') {
    throw new Error('PDF 가져오기는 현재 웹에서 지원됩니다.');
  }

  const pdfjsLib = await ensurePdfJsLoaded();
  if (!pdfjsLib) {
    throw new Error('PDF 엔진을 불러올 수 없습니다.');
  }

  let arrayBuffer: ArrayBuffer;
  if (typeof fileOrUri === 'string') {
    const res = await fetch(fileOrUri);
    if (!res.ok) throw new Error('PDF 파일을 읽지 못했습니다.');
    arrayBuffer = await res.arrayBuffer();
  } else {
    arrayBuffer = await fileOrUri.arrayBuffer();
  }

  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer, isEvalSupported: false });
  const pdf = await loadingTask.promise;
  try {
  const total = pdf.numPages;
  if (!Number.isInteger(total) || total < 1) throw new Error('유효한 PDF 페이지가 없습니다.');
  if (total > maxPages) throw new Error(`이 문서는 ${total}페이지입니다. 현재 한 번에 최대 ${maxPages}페이지를 가져올 수 있습니다. 문서를 나누어 가져와 주세요.`);

  const pageImages: Record<number, string> = {};
  const pageTexts: Record<number, string> = {};

  for (let pageNum = 1; pageNum <= total; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const viewport = page.getViewport({ scale: 1.6 });

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    canvas.width = viewport.width;
    canvas.height = viewport.height;

    try {
      if (!ctx) throw new Error('PDF 페이지를 그릴 수 없습니다.');
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
      pageImages[pageNum] = canvas.toDataURL('image/jpeg', 0.88);
      // Offscreen canvas 리소스 즉시 해제 (대용량 PDF 로드 시 GPU 메모리 누수 방지)
    } finally { canvas.width = 0; canvas.height = 0; }

    try {
      const textContent = await page.getTextContent();
      const strings = (textContent.items || []).map((item: any) => item.str || '');
      pageTexts[pageNum] = strings.join(' ').replace(/\s+/g, ' ').trim();
    } catch (e) {
      pageTexts[pageNum] = '';
    }
  }

  // PDF 문서에 내장된 목차(Outline / Bookmarks) 추출
  const outline: PdfOutlineItem[] = [];
  try {
    const rawOutline = await pdf.getOutline();
    if (rawOutline && Array.isArray(rawOutline)) {
      const processItems = async (items: any[], level = 0) => {
        for (const it of items) {
          let pageNum = 1;
          if (it.dest) {
            try {
              let destRef = it.dest;
              if (typeof destRef === 'string') {
                destRef = await pdf.getDestination(destRef);
              }
              if (Array.isArray(destRef) && destRef[0]) {
                const pageIndex = await pdf.getPageIndex(destRef[0]);
                pageNum = pageIndex + 1;
              }
            } catch {}
          }
          outline.push({
            id: 'toc_' + Math.random().toString(36).substring(2, 8),
            title: it.title || '목차 항목',
            pageNumber: Math.max(1, Math.min(total, pageNum)),
            level,
          });
          if (it.items && Array.isArray(it.items) && it.items.length > 0) {
            await processItems(it.items, level + 1);
          }
        }
      };
      await processItems(rawOutline, 0);
    }
  } catch (e) {}

  return {
    numPages: total,
    pageImages,
    pageTexts,
    outline,
  };
  } finally { await pdf.destroy(); }
}

/**
 * 이미지 파일(PNG/JPG/WebP)을 DataURL로 읽어옵니다.
 */
export function readFileAsDataUrl(file: File | Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = (e) => reject(e);
    reader.readAsDataURL(file);
  });
}

/**
 * HTMLImageElement 로더 헬퍼
 */
function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = src;
  });
}

export interface ExportWorkspacePdfOptions {
  title: string;
  totalPages: number;
  paperTemplate: PaperTemplate;
  pdfPageImages?: Record<number, string>;
  pageTexts?: Record<number, { section?: string; title?: string; body?: string }>;
  strokes: FreeHandStroke[];
  textBoxes: CanvasTextBox[];
  pageOverlays?: PageOverlayItem[];
  pageRotations?: Record<number, number>;
  watermark?: {
    text: string;
    opacity?: number;
    color?: string;
    angle?: number;
    fontSize?: number;
  };
  headerFooter?: {
    showPageNumbers?: boolean;
    headerTitle?: string;
  };
  metadata?: {
    author?: string;
    subject?: string;
    keywords?: string;
  };
  pageOrder?: number[];
  fileNameOverride?: string;
}

/**
 * 현재 문서 워크스페이스의 모든 페이지(배경 템플릿/원본 PDF 이미지 + 필기 스트로크 + 텍스트 박스 + 이미지/스탬프 오버레이)를
 * 실제 다중 페이지 PDF 파일(.pdf)로 렌더링하여 즉시 다운로드합니다.
 */
export async function exportWorkspaceToPdfFile(
  options: ExportWorkspacePdfOptions
): Promise<boolean> {
  const {
    title,
    totalPages,
    paperTemplate,
    pdfPageImages = {},
    pageTexts = {},
    strokes = [],
    textBoxes = [],
    pageOverlays = [],
    pageRotations = {},
    watermark,
    headerFooter,
    metadata,
    pageOrder,
    fileNameOverride,
  } = options;

  const safeTitle = (fileNameOverride || title || 'Document_Note').replace(/[\\/:*?"<>|]/g, '_');
  const pageW = 680;
  const pageH = 860;
  const scale = 2; // 고해상도 레티나 출력 (1360 x 1720)

  const targetPages = pageOrder && pageOrder.length > 0
    ? pageOrder
    : Array.from({ length: Math.max(1, totalPages) }, (_, i) => i + 1);

  const firstP = targetPages[0] || 1;
  const firstRot = (pageRotations[firstP] || 0) % 360;
  const firstIsLandscape = firstRot === 90 || firstRot === 270;
  const initialW = firstIsLandscape ? pageH : pageW;
  const initialH = firstIsLandscape ? pageW : pageH;

  const pdf = new jsPDF({
    orientation: firstIsLandscape ? 'landscape' : 'portrait',
    unit: 'pt',
    format: [initialW, initialH],
  });

  if (metadata) {
    pdf.setProperties({
      title: title || 'PdfCraft Document',
      author: metadata.author || 'PdfCraft User',
      subject: metadata.subject || '',
      keywords: metadata.keywords || '',
      creator: 'PdfCraft Workbench',
    });
  }

  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    for (let pageIdx = 0; pageIdx < targetPages.length; pageIdx++) {
      const p = targetPages[pageIdx];
      const rot = (pageRotations[p] || 0) % 360;
      const isLandscape = rot === 90 || rot === 270;
      const currentW = isLandscape ? pageH : pageW;
      const currentH = isLandscape ? pageW : pageH;

      if (pageIdx > 0) {
        pdf.addPage([currentW, currentH], isLandscape ? 'landscape' : 'portrait');
      }

      const canvas = document.createElement('canvas');
      canvas.width = currentW * scale;
      canvas.height = currentH * scale;
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      ctx.scale(scale, scale);

      // 페이지 회전 변환 (90도/270도는 가로 규격 캔버스에 비례 맞춤, 180도는 180도 회전)
      if (rot !== 0) {
        ctx.save();
        if (rot === 90) {
          ctx.translate(currentW, 0);
          ctx.rotate(Math.PI / 2);
        } else if (rot === 180) {
          ctx.translate(currentW, currentH);
          ctx.rotate(Math.PI);
        } else if (rot === 270) {
          ctx.translate(0, currentH);
          ctx.rotate((3 * Math.PI) / 2);
        }
      }

      // 1. 배경 렌더링
      const bgColor =
        paperTemplate === 'dark'
          ? '#1E293B'
          : paperTemplate === 'cornell' || paperTemplate === 'music'
          ? '#FFFDF9'
          : '#FFFFFF';
      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, pageW, pageH);

      // 1-A. 만약 업로드된 실제 PDF 페이지 이미지가 있으면 그리기
      if (pdfPageImages[p]) {
        try {
          const bgImg = await loadHtmlImage(pdfPageImages[p]);
          ctx.drawImage(bgImg, 0, 0, pageW, pageH);
        } catch (e) {
          // 이미지 로드 실패 시 기본 템플릿으로 대체
        }
      } else {
        // 1-B. 속지 템플릿 패턴 그리기
        const lineColor = paperTemplate === 'dark' ? '#334155' : '#E2E8F0';
        ctx.strokeStyle = lineColor;
        ctx.lineWidth = 1;

        if (paperTemplate === 'lined') {
          for (let y = 32; y < pageH; y += 32) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(pageW, y);
            ctx.stroke();
          }
        } else if (paperTemplate === 'grid') {
          for (let x = 28; x < pageW; x += 28) {
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, pageH);
            ctx.stroke();
          }
          for (let y = 28; y < pageH; y += 28) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(pageW, y);
            ctx.stroke();
          }
        } else if (paperTemplate === 'dot') {
          ctx.fillStyle = '#CBD5E1';
          for (let x = 24; x < pageW; x += 24) {
            for (let y = 24; y < pageH; y += 24) {
              ctx.beginPath();
              ctx.arc(x, y, 1.3, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        } else if (paperTemplate === 'cornell') {
          for (let y = 32; y < pageH; y += 32) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(pageW, y);
            ctx.stroke();
          }
          ctx.strokeStyle = '#FCA5A5';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(0, 72);
          ctx.lineTo(pageW, 72);
          ctx.moveTo(150, 72);
          ctx.lineTo(150, pageH - 130);
          ctx.moveTo(0, pageH - 130);
          ctx.lineTo(pageW, pageH - 130);
          ctx.stroke();
        }

        // 1-C. 기본 문서 본문 텍스트 렌더링
        const pageDoc = pageTexts[p];
        if (pageDoc && (pageDoc.title || pageDoc.body)) {
          const textColor = paperTemplate === 'dark' ? '#F8FAFC' : '#0F172A';
          const bodyColor = paperTemplate === 'dark' ? '#CBD5E1' : '#334155';

          if (pageDoc.section) {
            ctx.fillStyle = '#2563EB';
            ctx.font = 'bold 11px sans-serif';
            ctx.fillText(pageDoc.section, 48, 56);
          }
          if (pageDoc.title) {
            ctx.fillStyle = textColor;
            ctx.font = 'bold 20px sans-serif';
            ctx.fillText(pageDoc.title, 48, 84);
          }
          if (pageDoc.body) {
            ctx.fillStyle = bodyColor;
            ctx.font = '14px sans-serif';
            const paragraphs = pageDoc.body.split('\n');
            let cursorY = 124;
            for (const para of paragraphs) {
              const words = para.split(' ');
              let line = '';
              for (const w of words) {
                const testLine = line ? `${line} ${w}` : w;
                if (ctx.measureText(testLine).width > pageW - 96) {
                  ctx.fillText(line, 48, cursorY);
                  line = w;
                  cursorY += 22;
                } else {
                  line = testLine;
                }
              }
              if (line) {
                ctx.fillText(line, 48, cursorY);
                cursorY += 24;
              }
            }
          }
        }
      }

      // 2. 페이지 오버레이 (첨부 이미지, 스탬프, 전자 서명) 렌더링
      const overlaysOnPage = pageOverlays.filter((ov) => (ov.pageIndex || ov.page || 1) === p);
      for (const ov of overlaysOnPage) {
        if (ov.type === 'image' && ov.uri) {
          try {
            const ovImg = await loadHtmlImage(ov.uri);
            ctx.drawImage(ovImg, ov.x, ov.y, ov.width, ov.height);
          } catch (e) {}
        } else if (ov.type === 'stamp' && ov.stampLabel) {
          ctx.save();
          ctx.fillStyle = (ov.stampColor || '#EF4444') + '18';
          ctx.strokeStyle = ov.stampColor || '#EF4444';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.roundRect(ov.x, ov.y, ov.width, ov.height, 10);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = ov.stampColor || '#EF4444';
          ctx.font = 'bold 14px sans-serif';
          ctx.textBaseline = 'middle';
          ctx.fillText(ov.stampLabel, ov.x + 12, ov.y + ov.height / 2);
          ctx.restore();
        } else if (ov.type === 'redaction') {
          // 민감정보 영구 마스킹 (Redaction / 블랙아웃)
          ctx.save();
          ctx.fillStyle = ov.redactionFillColor || '#000000';
          ctx.fillRect(ov.x, ov.y, ov.width, ov.height);
          if (ov.redactionLabel) {
            ctx.fillStyle = '#FFFFFF';
            ctx.font = 'bold 11px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(ov.redactionLabel, ov.x + ov.width / 2, ov.y + ov.height / 2);
          }
          ctx.restore();
        } else if (ov.type === 'whiteout') {
          // 수정 테이프 (화이트아웃 & 오타 교체)
          ctx.save();
          ctx.fillStyle = ov.whiteoutColor || '#FFFFFF';
          ctx.fillRect(ov.x, ov.y, ov.width, ov.height);
          if (ov.replacementText) {
            ctx.fillStyle = ov.replacementTextColor || '#0F172A';
            const fSize = ov.replacementFontSize || 14;
            ctx.font = `${fSize}px sans-serif`;
            ctx.textBaseline = 'middle';
            ctx.fillText(ov.replacementText, ov.x + 6, ov.y + ov.height / 2);
          }
          ctx.restore();
        }
      }

      // 3. 텍스트 상자(CanvasTextBox) 렌더링
      const boxesOnPage = textBoxes.filter((tb) => (tb.pageIndex || tb.page || 1) === p);
      for (const tb of boxesOnPage) {
        if (!tb.text || !tb.text.trim()) continue;
        drawRichTextBoxOnCanvas2D(ctx, {
          text: tb.text,
          spans: tb.spans,
          x: tb.x,
          y: tb.y,
          maxWidth: tb.width || Math.max(160, Math.min(440, pageW - tb.x - 16)),
          fontSize: tb.fontSize || 16,
          fontFamily: tb.fontFamily,
          color: tb.color || '#0F172A',
          backgroundColor: tb.backgroundColor,
          letterSpacing: tb.letterSpacing,
          lineHeightMultiplier: tb.lineHeightMultiplier ?? 1.4,
          paragraphSpacing: tb.paragraphSpacing ?? 6,
          textAlign: tb.textAlign,
          indentLevel: tb.indentLevel,
          defaultFontWeight: '600',
        });
      }

      // 4. 필기 스트로크(FreeHandStroke) 렌더링 (만년필, 브러시, 형광펜, 점선, 도형 완벽 지원)
      const strokesOnPage = strokes.filter((s) => (s.pageIndex || s.page || 1) === p);
      for (const s of strokesOnPage) {
        const desc = getStrokeRenderDescriptor(s);
        if (!desc.d) continue;

        ctx.save();
        ctx.globalAlpha = desc.opacity;
        const path2d = new Path2D(desc.d);

        if (desc.isFilledOutline) {
          ctx.fillStyle = desc.color;
          ctx.fill(path2d);
        } else {
          ctx.strokeStyle = desc.color;
          ctx.lineWidth = desc.strokeWidth;
          ctx.lineCap = desc.strokeLinecap;
          ctx.lineJoin = desc.strokeLinejoin;
          if (desc.strokeDasharray) {
            const parts = desc.strokeDasharray
              .split(',')
              .map((n) => Number(n.trim()))
              .filter((n) => !isNaN(n));
            ctx.setLineDash(parts);
          }
          ctx.stroke(path2d);
        }
        ctx.restore();
      }

      // 5. PdfCraft 스타일 워터마크(Watermark) 렌더링
      if (watermark && watermark.text) {
        ctx.save();
        ctx.globalAlpha = watermark.opacity ?? 0.18;
        ctx.translate(pageW / 2, pageH / 2);
        ctx.rotate(((watermark.angle ?? -45) * Math.PI) / 180);
        ctx.font = `bold ${watermark.fontSize ?? 54}px sans-serif`;
        ctx.fillStyle = watermark.color ?? '#DC2626';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(watermark.text, 0, 0);
        ctx.restore();
      }

      // 6. PdfCraft 스타일 페이지 번호 및 머리글/바닥글 렌더링
      if (headerFooter) {
        ctx.save();
        ctx.font = '11px sans-serif';
        ctx.fillStyle = '#64748B';
        if (headerFooter.showPageNumbers) {
          ctx.textAlign = 'center';
          ctx.fillText(`- ${pageIdx + 1} / ${targetPages.length} -`, pageW / 2, pageH - 18);
        }
        if (headerFooter.headerTitle) {
          ctx.textAlign = 'left';
          ctx.fillText(headerFooter.headerTitle, 48, 26);
        }
        ctx.restore();
      }

      if (rot !== 0) {
        ctx.restore();
      }

      const pageDataUrl = canvas.toDataURL('image/jpeg', 0.92);
      pdf.addImage(pageDataUrl, 'JPEG', 0, 0, currentW, currentH);
      // Offscreen canvas 리소스 즉시 해제 (GPU 메모리 최적화)
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  pdf.save(`${safeTitle}.pdf`);
  return true;
}

/**
 * 선택한 페이지만 별도의 새 PDF 문서로 추출(Extract)하여 다운로드합니다.
 */
export async function extractPagesToPdf(
  options: ExportWorkspacePdfOptions,
  selectedPages: number[]
): Promise<boolean> {
  const sorted = [...selectedPages].sort((a, b) => a - b);
  return exportWorkspaceToPdfFile({
    ...options,
    pageOrder: sorted,
    fileNameOverride: `${options.title || 'Doc'}_extracted_${sorted.join('-')}`,
  });
}

/**
 * 문서를 지정된 페이지 수 단위(every N pages)로 분할(Split)하여 각각 다운로드합니다.
 */
export async function splitDocumentToPdfs(
  options: ExportWorkspacePdfOptions,
  everyN: number = 1
): Promise<number> {
  const total = Math.max(1, options.totalPages);
  let fileCount = 0;
  for (let start = 1; start <= total; start += everyN) {
    const end = Math.min(total, start + everyN - 1);
    const chunkPages: number[] = [];
    for (let p = start; p <= end; p++) chunkPages.push(p);

    await exportWorkspaceToPdfFile({
      ...options,
      pageOrder: chunkPages,
      fileNameOverride: `${options.title || 'Doc'}_part${fileCount + 1}_P${start}-P${end}`,
    });
    fileCount++;
  }
  return fileCount;
}
