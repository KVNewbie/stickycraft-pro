import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
  Image,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Note } from '../types/note';
import { NOTE_COLORS } from '../constants/colors';
import { UI_MESSAGES } from '../constants/uiMessages';
import { useNoteStore } from '../store/useNoteStore';
import { downloadImageUri } from '../utils/imageClipboard';
import { copyTextToClipboard } from '../utils/textClipboard';
import { exportNoteToPdf } from '../utils/pdfExporter';
import { getEffectiveLockState, getNormalizedExcerptBlocks } from '../utils/pdfSourceLink';
import { useWebEscapeKey } from '../utils/useWebEscapeKey';

type ShareFormat = 'text' | 'image' | 'pdf';

interface ShareCardModalProps {
  visible: boolean;
  note: Note | null;
  onClose: () => void;
}

export const ShareCardModal: React.FC<ShareCardModalProps> = ({
  visible,
  note,
  onClose,
}) => {
  const notes = useNoteStore((s) => s.notes);
  const openLockModal = useNoteStore((s) => s.openLockModal);
  const cardPreviewRef = useRef<View>(null);
  const [selectedFormat, setSelectedFormat] = useState<ShareFormat>('image');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [statusIsError, setStatusIsError] = useState(false);
  const [lastFailedCopy, setLastFailedCopy] = useState<{ value: string; successMessage: string } | null>(null);
  const [sessionUnlockedNoteId, setSessionUnlockedNoteId] = useState<string | null>(null);
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  useEffect(() => {
    if (!visible) {
      setSessionUnlockedNoteId(null);
      setLastFailedCopy(null);
      setStatusMsg(null);
      setStatusIsError(false);
    }
  }, [visible]);

  useEffect(() => {
    setSessionUnlockedNoteId(null);
    setLastFailedCopy(null);
    setStatusMsg(null);
    setStatusIsError(false);
  }, [note?.id]);

  useWebEscapeKey(Boolean(visible && note), onClose);

  const liveNote = useMemo(() => {
    if (!note) return null;
    return notes.find((n) => n.id === note.id) || note;
  }, [notes, note]);

  const lockState = useMemo(() => {
    if (!liveNote) return { isProtected: false, lockTarget: null, reason: null };
    return getEffectiveLockState(notes, liveNote);
  }, [notes, liveNote]);

  if (!visible || !liveNote) return null;

  const isEffectiveProtected = lockState.isProtected && sessionUnlockedNoteId !== liveNote.id;
  const colorConfig = NOTE_COLORS[liveNote.color] || NOTE_COLORS.yellow;
  const citations = getNormalizedExcerptBlocks(liveNote);
  const checklist = Array.isArray(liveNote.checklist) ? liveNote.checklist : [];
  const completedCount = checklist.filter((c) => c.completed).length;
  const images = Array.isArray(liveNote.images) ? liveNote.images : [];
  const bodyLength = (liveNote.content || '').trim().length;

  const showStatus = (msg: string, isError = false) => {
    setStatusIsError(isError);
    setStatusMsg(msg);
  };

  const buildPlainTextPayload = () => {
    let fullText = `${liveNote.title ? `[${liveNote.title}]\n\n` : ''}${liveNote.content || ''}`;
    if (checklist.length > 0) {
      fullText += '\n\n[체크리스트]\n';
      checklist.forEach((item) => {
        fullText += `${item.completed ? '☑' : '☐'} ${item.text}\n`;
      });
    }
    if (citations.length > 0) {
      fullText += '\n\n[출처 · 발췌 인용]\n';
      citations.forEach((blk, idx) => {
        const docTitle = blk.sourceLink.sourceDocName || 'PDF 원문';
        const pg = blk.sourceLink.fallbackPageNumber || 1;
        fullText += `${idx + 1}. "${blk.excerptText}" (${docTitle}, P.${pg})\n`;
      });
    }
    if (liveNote.tags && liveNote.tags.length > 0) {
      fullText += `\n${liveNote.tags.map((t) => `#${t}`).join(' ')}`;
    }
    return fullText.trim();
  };

  const buildMarkdownPayload = () => {
    let md = `${liveNote.title ? `# ${liveNote.title}\n\n` : ''}${liveNote.content || ''}`;
    if (checklist.length > 0) {
      md += '\n\n### 할 일\n';
      checklist.forEach((item) => {
        md += `- [${item.completed ? 'x' : ' '}] ${item.text}\n`;
      });
    }
    if (citations.length > 0) {
      md += '\n\n### 출처 및 인용\n';
      citations.forEach((blk) => {
        const docTitle = blk.sourceLink.sourceDocName || 'PDF 원문';
        const pg = blk.sourceLink.fallbackPageNumber || 1;
        md += `> ${blk.excerptText}\n> — *${docTitle} (P.${pg})*\n\n`;
      });
    }
    if (liveNote.tags && liveNote.tags.length > 0) {
      md += `\n\n${liveNote.tags.map((t) => `\`#${t}\``).join(' ')}`;
    }
    return md.trim();
  };

  const copyText = async (value: string, successMessage: string) => {
    if (isEffectiveProtected) {
      showStatus('잠긴 메모는 잠금 해제 후 복사할 수 있습니다.', true);
      return;
    }
    const ok = await copyTextToClipboard(value);
    if (ok) {
      setLastFailedCopy(null);
      showStatus(successMessage, false);
    } else {
      setLastFailedCopy({ value, successMessage });
      showStatus('클립보드에 복사하지 못했습니다. 접근 권한을 확인한 뒤 다시 시도하세요.', true);
    }
  };

  const handleRetryCopy = async () => {
    if (!lastFailedCopy) return;
    await copyText(lastFailedCopy.value, lastFailedCopy.successMessage);
  };

  const handleCopyText = async () => {
    await copyText(buildPlainTextPayload(), '텍스트를 복사했습니다.');
  };

  const handleCopyMarkdown = async () => {
    await copyText(buildMarkdownPayload(), '마크다운을 복사했습니다.');
  };

  // 실제 2x 고해상도 HTML5 Canvas 포스트잇 PNG 카드 생성 및 즉시 파일 다운로드
  const handleDownloadCardImage = async () => {
    if (isEffectiveProtected) {
      showStatus('잠긴 메모는 잠금 해제 후 이미지 카드로 내보낼 수 있습니다.', true);
      return;
    }
    if (Platform.OS !== 'web' || typeof document === 'undefined') {
      showStatus('카드 PNG 파일 저장은 웹에서 지원됩니다. 텍스트 공유를 이용해 주세요.', true);
      return;
    }

    try {
      const cardW = 640;
      const padding = 44;
      const contentW = cardW - padding * 2;
      const dpr = 2;

      const wrapTextLines = (
        ctx: CanvasRenderingContext2D,
        text: string,
        maxW: number,
        maxLines: number
      ) => {
        const lines: string[] = [];
        for (const para of text.split('\n')) {
          if (!para.trim()) {
            lines.push('');
            continue;
          }
          let cur = '';
          for (const ch of para) {
            if (ctx.measureText(cur + ch).width > maxW && cur.length > 0) {
              lines.push(cur);
              cur = ch;
              if (lines.length >= maxLines) return lines;
            } else {
              cur += ch;
            }
          }
          if (cur) lines.push(cur);
          if (lines.length >= maxLines) return lines;
        }
        return lines.slice(0, maxLines);
      };

      const measureCanvas = document.createElement('canvas');
      const mCtx = measureCanvas.getContext('2d');
      if (!mCtx) throw new Error('Canvas unavailable');

      mCtx.font = '700 26px "Pretendard", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
      const titleLines = liveNote.title ? wrapTextLines(mCtx, liveNote.title, contentW, 3) : [];

      mCtx.font = '500 18px "Pretendard", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
      const bodyLines = liveNote.content ? wrapTextLines(mCtx, liveNote.content, contentW, 14) : [];
      const checkItems = checklist.slice(0, 10);

      let loadedImg: HTMLImageElement | null = null;
      let drawnImgH = 0;
      if (images[0]?.uri) {
        try {
          loadedImg = await new Promise<HTMLImageElement>((resolve, reject) => {
            const img = new window.Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => resolve(img);
            img.onerror = reject;
            img.src = images[0].uri;
          });
          const ratio = loadedImg.naturalHeight / Math.max(1, loadedImg.naturalWidth);
          drawnImgH = Math.min(260, Math.max(110, Math.round(contentW * ratio)));
        } catch {
          loadedImg = null;
        }
      }

      const estimatedH =
        86 +
        titleLines.length * 36 +
        (titleLines.length > 0 ? 14 : 0) +
        (loadedImg ? drawnImgH + 20 : 0) +
        bodyLines.length * 28 +
        (checkItems.length > 0 ? 16 + checkItems.length * 30 : 0) +
        (citations.length > 0 ? 40 : 0) +
        (liveNote.tags && liveNote.tags.length > 0 ? 44 : 0) +
        56;
      const cardH = Math.max(360, Math.min(1200, estimatedH));

      const canvas = document.createElement('canvas');
      canvas.width = cardW * dpr;
      canvas.height = cardH * dpr;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D unavailable');
      ctx.scale(dpr, dpr);

      ctx.fillStyle = colorConfig.bg || '#FEF9C3';
      ctx.beginPath();
      ctx.roundRect(12, 18, cardW - 24, cardH - 30, 22);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = colorConfig.cardBorder || '#FDE047';
      ctx.stroke();

      if (liveNote.decoStyle === 'tape') {
        ctx.fillStyle = colorConfig.tapeColor || 'rgba(234, 179, 8, 0.35)';
        ctx.fillRect(cardW / 2 - 58, 6, 116, 24);
      } else if (liveNote.decoStyle === 'pin') {
        ctx.fillStyle = '#EF4444';
        ctx.beginPath();
        ctx.arc(cardW / 2, 20, 10, 0, Math.PI * 2);
        ctx.fill();
      }

      let cursorY = 66;
      const textColor = colorConfig.text || '#1E293B';

      if (titleLines.length > 0) {
        ctx.fillStyle = textColor;
        ctx.font = '800 26px "Pretendard", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
        for (const line of titleLines) {
          ctx.fillText(line, padding, cursorY);
          cursorY += 36;
        }
        cursorY += 10;
      }

      if (loadedImg && drawnImgH > 0) {
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(padding, cursorY, contentW, drawnImgH, 12);
        ctx.clip();
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(padding, cursorY, contentW, drawnImgH);
        const scale = Math.min(contentW / loadedImg.naturalWidth, drawnImgH / loadedImg.naturalHeight);
        const dw = loadedImg.naturalWidth * scale;
        const dh = loadedImg.naturalHeight * scale;
        ctx.drawImage(
          loadedImg,
          padding + (contentW - dw) / 2,
          cursorY + (drawnImgH - dh) / 2,
          dw,
          dh
        );
        ctx.restore();
        cursorY += drawnImgH + 20;
      }

      if (bodyLines.length > 0) {
        ctx.fillStyle = textColor;
        ctx.font = '500 18px "Pretendard", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
        for (const line of bodyLines) {
          ctx.fillText(line, padding, cursorY);
          cursorY += 28;
        }
      }

      if (checkItems.length > 0) {
        cursorY += 12;
        ctx.font = '600 17px "Pretendard", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
        for (const item of checkItems) {
          ctx.fillStyle = item.completed ? '#64748B' : textColor;
          ctx.fillText(`${item.completed ? '☑' : '☐'} ${item.text}`, padding, cursorY);
          cursorY += 30;
        }
      }

      if (citations.length > 0) {
        cursorY += 12;
        ctx.font = '600 13px "Pretendard", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
        ctx.fillStyle = '#1D4ED8';
        const firstCite = citations[0];
        ctx.fillText(
          `📚 출처 인용 ${citations.length}건 · ${firstCite.sourceLink.sourceDocName || 'PDF'} (P.${firstCite.sourceLink.fallbackPageNumber || 1})`,
          padding,
          cursorY
        );
        cursorY += 24;
      }

      if (liveNote.tags && liveNote.tags.length > 0) {
        cursorY += 10;
        ctx.font = '700 14px "Pretendard", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
        ctx.fillStyle = '#475569';
        ctx.fillText(liveNote.tags.map((t) => `#${t}`).join('  '), padding, Math.min(cardH - 48, cursorY));
      }

      ctx.font = '700 12px "Pretendard", sans-serif';
      ctx.fillStyle = '#94A3B8';
      ctx.textAlign = 'right';
      ctx.fillText('✨ StickyCraft Pro', cardW - padding, cardH - 26);

      const pngUrl = canvas.toDataURL('image/png');
      const safeName = (liveNote.title || 'sticky-note').replace(/[\\/:*?"<>|]/g, '').slice(0, 32) || 'sticky-note';
      if (!downloadImageUri(pngUrl, `${safeName}.png`)) throw new Error('Download unavailable');
      showStatus(`'${safeName}.png' 카드 이미지 다운로드를 시작했습니다.`, false);
    } catch {
      showStatus('이미지 생성 중 오류가 발생했습니다. 다시 시도해 주세요.', true);
    }
  };

  const handleExportPdf = async () => {
    if (isEffectiveProtected) {
      showStatus('잠긴 메모는 잠금 해제 후 PDF로 내보낼 수 있습니다.', true);
      return;
    }
    setIsExportingPdf(true);
    try {
      const citationBlockText =
        citations.length > 0
          ? `\n\n[출처 및 발췌 인용]\n${citations
              .map(
                (blk, idx) =>
                  `${idx + 1}. "${blk.excerptText}" (${blk.sourceLink.sourceDocName || 'PDF 원문'} P.${
                    blk.sourceLink.fallbackPageNumber || 1
                  })`
              )
              .join('\n')}`
          : '';
      const pdfNotePayload: Partial<Note> = {
        ...liveNote,
        content: `${liveNote.content || ''}${citationBlockText}`.trim(),
      };
      const ok = await exportNoteToPdf({
        note: pdfNotePayload,
        pdfOrWorkspaceSnapshot: liveNote.freeDrawingData || images[0]?.uri || null,
      });
      if (ok) {
        showStatus(
          Platform.OS === 'web'
            ? `'${liveNote.title || '메모'}.pdf' PDF 파일 다운로드를 시작했습니다.`
            : '모바일 PDF 안내를 표시했습니다.',
          false
        );
      } else {
        showStatus('PDF를 생성하지 못했습니다. 잠시 후 다시 시도하세요.', true);
      }
    } finally {
      setIsExportingPdf(false);
    }
  };

  const inclusionItems = [
    {
      label: '본문',
      included: bodyLength > 0,
      detail: bodyLength > 0 ? `포함 (${bodyLength}자)` : '본문 없음',
    },
    {
      label: '이미지',
      included:
        selectedFormat === 'image'
          ? images.length > 0
          : selectedFormat === 'pdf'
          ? Boolean(liveNote.freeDrawingData || images.length > 0)
          : false,
      detail:
        selectedFormat === 'text'
          ? images.length > 0
            ? `미포함 (텍스트 전용 · 첨부 ${images.length}장)`
            : '없음'
          : images.length > 0
          ? `대표 이미지 1장 포함 (총 ${images.length}장)`
          : liveNote.freeDrawingData && selectedFormat === 'pdf'
          ? '필기 스냅샷 포함'
          : '첨부 이미지 없음',
    },
    {
      label: '체크리스트',
      included: checklist.length > 0,
      detail:
        checklist.length > 0
          ? `포함 (완료 ${completedCount}/${checklist.length}개)`
          : '항목 없음',
    },
    {
      label: '출처·인용',
      included: citations.length > 0,
      detail:
        citations.length > 0
          ? `포함 (발췌·출처 ${citations.length}건)`
          : '출처·인용 없음',
    },
  ];

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <View style={styles.container} accessibilityViewIsModal role="dialog" aria-modal={true}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <View style={styles.iconCircle}>
                <Ionicons name="share-social" size={20} color="#2563EB" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.title}>메모 공유 & 내보내기</Text>
                <Text style={styles.subtitle}>
                  형식을 선택하고 포함되는 항목(본문·이미지·체크리스트·출처)을 미리 확인하세요.
                </Text>
              </View>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} accessibilityRole="button" accessibilityLabel="공유 닫기">
              <Ionicons name="close" size={22} color="#64748B" />
            </TouchableOpacity>
          </View>

          {isEffectiveProtected ? (
            <View style={styles.lockedGuardBox}>
              <Ionicons name="lock-closed" size={28} color="#DC2626" />
              <Text style={styles.lockedGuardTitle}>{UI_MESSAGES.LOCKED_NOTE_TITLE}</Text>
              <Text style={styles.lockedGuardDesc}>
                {lockState.reason === 'source_pdf'
                  ? UI_MESSAGES.LOCKED_PDF_SOURCE_DESC
                  : UI_MESSAGES.LOCKED_NOTE_DESC}
              </Text>
              {lockState.lockTarget && (
                <TouchableOpacity
                  style={styles.unlockShareBtn}
                  accessibilityRole="button"
                  accessibilityLabel="잠금 해제 후 공유하기"
                  onPress={() =>
                    openLockModal(lockState.lockTarget!, () => {
                      setSessionUnlockedNoteId(liveNote.id);
                    })
                  }
                >
                  <Ionicons name="key-outline" size={16} color="#FFFFFF" />
                  <Text style={styles.unlockShareBtnText}>PIN 입력 후 공유하기</Text>
                </TouchableOpacity>
              )}
            </View>
          ) : (
            <ScrollView style={{ maxHeight: 540 }} showsVerticalScrollIndicator={false}>
              {/* Unified Format Picker: 텍스트 / 이미지 카드 / PDF */}
              <View style={styles.formatPickerRow}>
                {(
                  [
                    { id: 'text', label: '텍스트', icon: 'document-text-outline' as const },
                    { id: 'image', label: '이미지 카드', icon: 'image-outline' as const },
                    { id: 'pdf', label: 'PDF', icon: 'newspaper-outline' as const },
                  ] as const
                ).map((fmt) => {
                  const isActive = selectedFormat === fmt.id;
                  return (
                    <TouchableOpacity
                      key={fmt.id}
                      style={[styles.formatTab, isActive && styles.formatTabActive]}
                      onPress={() => {
                        setSelectedFormat(fmt.id);
                        setLastFailedCopy(null);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`${fmt.label} 형식 선택`}
                      accessibilityState={{ selected: isActive }}
                    >
                      <Ionicons
                        name={fmt.icon}
                        size={15}
                        color={isActive ? '#FFFFFF' : '#475569'}
                      />
                      <Text style={[styles.formatTabText, isActive && styles.formatTabTextActive]}>
                        {fmt.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Live Preview of What Is Included */}
              <View style={styles.inclusionPreviewBox}>
                <Text style={styles.inclusionPreviewTitle}>
                  포함 항목 미리보기 ({selectedFormat === 'text' ? '텍스트/마크다운' : selectedFormat === 'image' ? 'PNG 이미지 카드' : 'A4 PDF'})
                </Text>
                <View style={styles.inclusionGrid}>
                  {inclusionItems.map((inc) => (
                    <View key={inc.label} style={styles.inclusionChip}>
                      <Text style={styles.inclusionChipLabel}>
                        {inc.included ? '✓ ' : '· '}
                        {inc.label}:
                      </Text>
                      <Text
                        style={[
                          styles.inclusionChipValue,
                          !inc.included && { color: '#94A3B8' },
                        ]}
                      >
                        {inc.detail}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>

              {/* Format-Specific Live Preview */}
              {selectedFormat === 'text' ? (
                <View style={styles.textPreviewBox}>
                  <Text style={styles.textPreviewLabel}>복사될 텍스트 미리보기</Text>
                  <ScrollView style={styles.textPreviewScroll} nestedScrollEnabled>
                    <Text style={styles.textPreviewBody}>{buildPlainTextPayload() || '내용 없음'}</Text>
                  </ScrollView>
                </View>
              ) : (
                <View style={styles.previewCanvas}>
                  <View
                    ref={cardPreviewRef}
                    style={[
                      styles.card,
                      {
                        backgroundColor: colorConfig.bg,
                        borderColor: colorConfig.cardBorder,
                        shadowColor: colorConfig.shadow,
                      },
                    ]}
                  >
                    {liveNote.decoStyle === 'tape' && (
                      <View
                        style={[
                          styles.tape,
                          { backgroundColor: colorConfig.tapeColor },
                        ]}
                      />
                    )}
                    {liveNote.decoStyle === 'pin' && (
                      <View style={styles.pin}>
                        <View style={styles.pinHead} />
                      </View>
                    )}

                    <ScrollView style={styles.cardScroll} showsVerticalScrollIndicator={false}>
                      {liveNote.title ? (
                        <Text style={[styles.cardTitle, { color: colorConfig.text }]}>
                          {liveNote.title}
                        </Text>
                      ) : null}

                      {images[0]?.uri ? (
                        <Image
                          source={{ uri: images[0].uri }}
                          style={{ width: '100%', height: 110, borderRadius: 8, marginBottom: 8, backgroundColor: '#FFFFFF' }}
                          resizeMode="contain"
                        />
                      ) : null}

                      {liveNote.content ? (
                        <Text style={[styles.cardBody, { color: colorConfig.text }]}>
                          {liveNote.content}
                        </Text>
                      ) : null}

                      {checklist.length > 0 && (
                        <View style={styles.checkWrap}>
                          {checklist.map((item) => (
                            <View key={item.id} style={styles.checkRow}>
                              <Ionicons
                                name={item.completed ? 'checkbox' : 'square-outline'}
                                size={15}
                                color={item.completed ? '#10B981' : '#64748B'}
                              />
                              <Text
                                style={[
                                  styles.checkText,
                                  { color: colorConfig.text },
                                  item.completed && styles.checkCompleted,
                                ]}
                              >
                                {item.text}
                              </Text>
                            </View>
                          ))}
                        </View>
                      )}

                      {citations.length > 0 && (
                        <View style={styles.citationPreviewBox}>
                          <Text style={styles.citationPreviewTitle}>
                            📚 출처 · 발췌 인용 ({citations.length}건)
                          </Text>
                          {citations.slice(0, 2).map((blk) => (
                            <Text key={blk.id} style={styles.citationPreviewLine} numberOfLines={2}>
                              “{blk.excerptText}” — {blk.sourceLink.sourceDocName || 'PDF'} (P.{blk.sourceLink.fallbackPageNumber || 1})
                            </Text>
                          ))}
                        </View>
                      )}

                      {liveNote.tags && liveNote.tags.length > 0 && (
                        <View style={styles.tagsRow}>
                          {liveNote.tags.map((tag) => (
                            <View key={tag} style={styles.tagBadge}>
                              <Text style={styles.tagText}>#{tag}</Text>
                            </View>
                          ))}
                        </View>
                      )}
                    </ScrollView>

                    <View style={styles.cardBranding}>
                      <Ionicons name="sparkles" size={11} color="#D97706" />
                      <Text style={styles.brandingText}>
                        {selectedFormat === 'pdf' ? 'A4 PDF 미리보기 · StickyCraft Pro' : 'StickyCraft Pro'}
                      </Text>
                    </View>
                  </View>
                </View>
              )}

              {/* Status Feedback + Copy Retry Path */}
              {statusMsg && (
                <View
                  style={{
                    marginTop: 8,
                    marginBottom: 10,
                    backgroundColor: statusIsError ? '#FEF2F2' : '#ECFDF5',
                    borderWidth: 1,
                    borderColor: statusIsError ? '#FCA5A5' : '#A7F3D0',
                    borderRadius: 10,
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                    gap: 6,
                  }}
                  accessibilityLiveRegion="polite"
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '700',
                      color: statusIsError ? '#B91C1C' : '#065F46',
                      textAlign: 'center',
                    }}
                  >
                    {statusMsg}
                  </Text>
                  {lastFailedCopy && (
                    <TouchableOpacity
                      style={styles.retryCopyBtn}
                      onPress={() => {
                        void handleRetryCopy();
                      }}
                      accessibilityRole="button"
                      accessibilityLabel="복사 다시 시도"
                    >
                      <Ionicons name="refresh" size={14} color="#FFFFFF" />
                      <Text style={styles.retryCopyBtnText}>복사 다시 시도</Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}

              {/* Format-Aligned Actions */}
              {selectedFormat === 'text' && (
                <View style={styles.actions}>
                  <TouchableOpacity
                    style={[styles.actionBtn, styles.primaryActionBtn]}
                    accessibilityRole="button"
                    onPress={handleCopyText}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="copy-outline" size={18} color="#FFFFFF" />
                    <Text style={styles.primaryActionBtnText}>텍스트 복사</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.actionBtn}
                    accessibilityRole="button"
                    onPress={handleCopyMarkdown}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="logo-markdown" size={18} color="#059669" />
                    <Text style={[styles.actionBtnText, { color: '#059669' }]}>
                      마크다운 복사
                    </Text>
                  </TouchableOpacity>
                </View>
              )}

              {selectedFormat === 'image' && (
                <View style={styles.actions}>
                  <TouchableOpacity
                    style={[styles.actionBtn, styles.primaryActionBtn]}
                    accessibilityRole="button"
                    onPress={handleDownloadCardImage}
                    activeOpacity={0.85}
                  >
                    <Ionicons name="image-outline" size={18} color="#FFFFFF" />
                    <Text style={styles.primaryActionBtnText}>
                      {Platform.OS === 'web' ? 'PNG 이미지 카드 저장' : '이미지 저장은 웹에서 지원'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.actionBtn}
                    accessibilityRole="button"
                    onPress={handleCopyText}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="copy-outline" size={16} color="#2563EB" />
                    <Text style={styles.actionBtnText}>텍스트 함께 복사</Text>
                  </TouchableOpacity>
                </View>
              )}

              {selectedFormat === 'pdf' && (
                <View style={styles.actions}>
                  <TouchableOpacity
                    style={[styles.actionBtn, styles.primaryActionBtn, isExportingPdf && { opacity: 0.7 }]}
                    accessibilityRole="button"
                    disabled={isExportingPdf}
                    onPress={() => {
                      void handleExportPdf();
                    }}
                    activeOpacity={0.85}
                  >
                    <Ionicons name="document-outline" size={18} color="#FFFFFF" />
                    <Text style={styles.primaryActionBtnText}>
                      {isExportingPdf ? 'PDF 생성 중…' : Platform.OS === 'web' ? 'PDF 파일로 저장' : '모바일 PDF 안내'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.actionBtn}
                    accessibilityRole="button"
                    onPress={handleCopyMarkdown}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="logo-markdown" size={16} color="#059669" />
                    <Text style={[styles.actionBtnText, { color: '#059669' }]}>마크다운 복사</Text>
                  </TouchableOpacity>
                </View>
              )}
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.7)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  container: {
    width: '100%',
    maxWidth: 500,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.25,
    shadowRadius: 20,
    elevation: 15,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
  },
  subtitle: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  closeBtn: {
    padding: 6,
    borderRadius: 16,
    backgroundColor: '#F1F5F9',
  },
  previewCanvas: {
    backgroundColor: '#F1F5F9',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    maxHeight: 340,
    borderRadius: 14,
    borderWidth: 1,
    padding: 18,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 10,
    elevation: 6,
    position: 'relative',
  },
  tape: {
    position: 'absolute',
    top: -9,
    alignSelf: 'center',
    width: 60,
    height: 16,
    borderRadius: 2,
    transform: [{ rotate: '-1.5deg' }],
  },
  pin: {
    position: 'absolute',
    top: -8,
    alignSelf: 'center',
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#EF4444',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  pinHead: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#FFFFFF',
    marginTop: 2,
    marginLeft: 2,
  },
  cardScroll: {
    maxHeight: 240,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 8,
  },
  cardBody: {
    fontSize: 13,
    lineHeight: 19,
    opacity: 0.9,
    marginBottom: 10,
  },
  checkWrap: {
    gap: 4,
    marginTop: 6,
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  checkText: {
    fontSize: 12,
  },
  checkCompleted: {
    textDecorationLine: 'line-through',
    opacity: 0.5,
  },
  tagsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    marginTop: 10,
  },
  tagBadge: {
    backgroundColor: 'rgba(0,0,0,0.06)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  tagText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#475569',
  },
  cardBranding: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    justifyContent: 'flex-end',
    marginTop: 12,
    opacity: 0.6,
  },
  brandingText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#64748B',
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
  },
  actionBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2563EB',
  },
  primaryActionBtn: {
    backgroundColor: '#2563EB',
  },
  primaryActionBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  lockedGuardBox: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 16,
    padding: 20,
    gap: 10,
  },
  lockedGuardTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#991B1B',
  },
  lockedGuardDesc: {
    fontSize: 12.5,
    lineHeight: 18,
    color: '#7F1D1D',
    textAlign: 'center',
  },
  unlockShareBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#DC2626',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    marginTop: 4,
  },
  unlockShareBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  formatPickerRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
  },
  formatTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  formatTabActive: {
    backgroundColor: '#2563EB',
    borderColor: '#1D4ED8',
  },
  formatTabText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#475569',
  },
  formatTabTextActive: {
    color: '#FFFFFF',
  },
  inclusionPreviewBox: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 10,
    marginBottom: 12,
    gap: 6,
  },
  inclusionPreviewTitle: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#0F172A',
  },
  inclusionGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  inclusionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  inclusionChipLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1E293B',
  },
  inclusionChipValue: {
    fontSize: 11,
    fontWeight: '600',
    color: '#047857',
  },
  textPreviewBox: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
    gap: 6,
  },
  textPreviewLabel: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#334155',
  },
  textPreviewScroll: {
    maxHeight: 180,
  },
  textPreviewBody: {
    fontSize: 12.5,
    lineHeight: 19,
    color: '#0F172A',
  },
  citationPreviewBox: {
    backgroundColor: 'rgba(255, 255, 255, 0.72)',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(37, 99, 235, 0.25)',
    padding: 7,
    marginTop: 8,
    gap: 3,
  },
  citationPreviewTitle: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#1D4ED8',
  },
  citationPreviewLine: {
    fontSize: 10.5,
    lineHeight: 14,
    color: '#334155',
  },
  retryCopyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    gap: 5,
    backgroundColor: '#DC2626',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  retryCopyBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
