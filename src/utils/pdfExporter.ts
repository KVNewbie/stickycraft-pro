import { Platform, Alert } from 'react-native';
import { Note, ChecklistItem } from '../types/note';
import { NOTE_COLORS } from '../constants/colors';
import {
  clampCustomFontSize,
  drawRichTextBoxOnCanvas2D,
  getTextFontOption,
} from './richTextFormatting';

interface ExportPdfOptions {
  note: Partial<Note>;
  drawingCanvasElement?: HTMLCanvasElement | null;
  pdfOrWorkspaceSnapshot?: string | null;
}

export const exportNoteToPdf = async ({
  note,
  drawingCanvasElement,
  pdfOrWorkspaceSnapshot,
}: ExportPdfOptions): Promise<boolean> => {
  try {
    if (Platform.OS !== 'web') {
      Alert.alert(
        'PDF 내보내기 안내',
        '모바일 기기에서는 [기기 공유] 기능을 통해 메모 내용과 사진을 PDF 또는 텍스트로 즉시 공유하실 수 있습니다.'
      );
      return true;
    }

    const { jsPDF } = await import('jspdf');
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
    });

    const pageWidth = 210;
    const pageHeight = 297;
    const margin = 15;
    const contentWidth = pageWidth - margin * 2;

    const noteColor =
      note.color && NOTE_COLORS[note.color] ? NOTE_COLORS[note.color] : NOTE_COLORS.yellow;

    // 웹 브라우저 Canvas 2D가 지원되는 경우 한글 + 글꼴 + 자간/줄/문단 간격 + 선택 범위 굵게/밑줄/색상을 고화질로 렌더링
    if (typeof document !== 'undefined') {
      const a4PxW = 794;
      const a4PxH = 1123;
      const scale = 2;
      const canvas = document.createElement('canvas');
      canvas.width = a4PxW * scale;
      canvas.height = a4PxH * scale;
      const ctx = canvas.getContext('2d');

      if (ctx) {
        ctx.scale(scale, scale);
        const isDark = note.paperTemplate === 'dark';
        ctx.fillStyle = isDark ? '#1E293B' : noteColor.bg;
        ctx.fillRect(0, 0, a4PxW, a4PxH);

        // 속지 패턴
        if (note.paperTemplate === 'lined' || note.paperTemplate === 'cornell') {
          ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)';
          ctx.lineWidth = 1;
          for (let y = 140; y < a4PxH - 40; y += 30) {
            ctx.beginPath();
            ctx.moveTo(48, y);
            ctx.lineTo(a4PxW - 48, y);
            ctx.stroke();
          }
        } else if (note.paperTemplate === 'grid') {
          ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.07)';
          ctx.lineWidth = 1;
          for (let x = 48; x <= a4PxW - 48; x += 24) {
            ctx.beginPath();
            ctx.moveTo(x, 120);
            ctx.lineTo(x, a4PxH - 40);
            ctx.stroke();
          }
          for (let y = 120; y <= a4PxH - 40; y += 24) {
            ctx.beginPath();
            ctx.moveTo(48, y);
            ctx.lineTo(a4PxW - 48, y);
            ctx.stroke();
          }
        }

        let cy = 62;
        const padX = 52;
        const maxW = a4PxW - padX * 2;
        const textColor = isDark ? '#F8FAFC' : noteColor.text || '#1E293B';
        const mutedColor = isDark ? '#94A3B8' : noteColor.textMuted || '#64748B';
        const fontCss = getTextFontOption(note.fontFamily).canvasFontFamily;

        // 제목
        ctx.fillStyle = textColor;
        ctx.font = `800 26px ${fontCss}`;
        ctx.fillText(note.title || '무제 메모', padX, cy);
        cy += 24;

        // 날짜 및 태그
        const dateStr = note.updatedAt
          ? new Date(note.updatedAt).toLocaleString('ko-KR')
          : new Date().toLocaleString('ko-KR');
        const tagsStr =
          note.tags && note.tags.length > 0 ? `  |  ${note.tags.map((t) => '#' + t).join(' ')}` : '';
        ctx.fillStyle = mutedColor;
        ctx.font = `500 12px ${fontCss}`;
        ctx.fillText(`${dateStr}${tagsStr}`, padX, cy);
        cy += 16;

        ctx.strokeStyle = isDark ? '#334155' : 'rgba(15,23,42,0.14)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padX, cy);
        ctx.lineTo(a4PxW - padX, cy);
        ctx.stroke();
        cy += 24;

        let snapshotData = pdfOrWorkspaceSnapshot || note.freeDrawingData;
        if (!snapshotData && drawingCanvasElement) {
          try {
            snapshotData = drawingCanvasElement.toDataURL('image/png');
          } catch {
            // ignore
          }
        }
        if (snapshotData) {
          try {
            const img = await new Promise<HTMLImageElement>((resolve, reject) => {
              const el = new window.Image();
              el.crossOrigin = 'anonymous';
              el.onload = () => resolve(el);
              el.onerror = reject;
              el.src = snapshotData!;
            });
            const drawH = 260;
            ctx.drawImage(img, padX, cy, maxW, drawH);
            cy += drawH + 20;
          } catch {
            // ignore
          }
        }

        // 본문 서식 렌더링
        if (note.content) {
          const presetSize =
            note.fontSize === 'sm'
              ? 13
              : note.fontSize === 'lg'
              ? 20
              : note.fontSize === 'xl'
              ? 26
              : 16;
          const drawn = drawRichTextBoxOnCanvas2D(ctx, {
            text: note.content,
            spans: note.contentSpans,
            x: padX,
            y: cy,
            maxWidth: maxW,
            fontSize: clampCustomFontSize(note.customFontSize || presetSize),
            fontFamily: note.fontFamily,
            color: textColor,
            letterSpacing: note.letterSpacing,
            lineHeightMultiplier: note.lineHeightMultiplier ?? 1.6,
            paragraphSpacing: note.paragraphSpacing ?? 6,
            textAlign: note.textAlign,
            indentLevel: note.indentLevel,
            defaultFontWeight: '400',
          });
          cy += drawn.height + 24;
        }

        // 체크리스트
        if (note.checklist && note.checklist.length > 0 && cy < a4PxH - 60) {
          ctx.fillStyle = textColor;
          ctx.font = `700 15px ${fontCss}`;
          ctx.fillText('체크리스트', padX, cy);
          cy += 22;
          ctx.font = `500 13px ${fontCss}`;
          for (const item of note.checklist as ChecklistItem[]) {
            if (cy > a4PxH - 40) break;
            ctx.fillStyle = item.completed ? mutedColor : textColor;
            ctx.fillText(`${item.completed ? '[✓]' : '[ ]'} ${item.text}`, padX + 4, cy);
            cy += 20;
          }
        }

        const jpegUrl = canvas.toDataURL('image/jpeg', 0.92);
        doc.addImage(jpegUrl, 'JPEG', 0, 0, pageWidth, pageHeight, undefined, 'FAST');
        const sanitizedTitle = (note.title || 'StickyCraft_Note').replace(/[/\\?%*:|"<>]/g, '_');
        doc.save(`${sanitizedTitle}.pdf`);
        return true;
      }
    }

    const sanitizedTitle = (note.title || 'StickyCraft_Note').replace(/[/\\?%*:|"<>]/g, '_');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.text(note.title || 'StickyCraft Note', margin, margin + 10);
    if (note.content) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(11);
      doc.text(doc.splitTextToSize(note.content, contentWidth), margin, margin + 22);
    }
    doc.save(`${sanitizedTitle}.pdf`);
    return true;
  } catch (error) {
    console.error('PDF export error:', error);
    return false;
  }
};
