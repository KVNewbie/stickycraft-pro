import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
} from 'react';
import {
  Platform,
  TextInput,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
import {
  RichTextStyleSpan,
  TextAlignOption,
  TextFontFamilyId,
} from '../types/note';
import {
  buildStyledParagraphLines,
  clampLetterSpacing,
  clampLineHeightMultiplier,
  clampParagraphSpacing,
  getEffectiveFontFamilyCss,
  normalizeRichSpans,
  normalizeTextAlign,
  spliceTextWithSpans,
} from '../utils/richTextFormatting';

export interface RichSelectionRange {
  start: number;
  end: number;
  rect?: {
    left: number;
    top: number;
    width: number;
    height: number;
  } | null;
  lastLineRect?: {
    left: number;
    top: number;
    width: number;
    height: number;
    viewportTop: number;
    viewportLeft: number;
    containerWidth: number;
    containerHeight: number;
  } | null;
}

export interface RichTextSurfaceHandle {
  focus: () => void;
  getSelection: () => RichSelectionRange;
  restoreSelection: (range: { start: number; end: number }) => void;
}

interface RichTextSurfaceProps {
  value: string;
  spans?: RichTextStyleSpan[];
  onChangeTextAndSpans: (nextText: string, nextSpans: RichTextStyleSpan[]) => void;
  onSelectionChangeRange?: (range: RichSelectionRange) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  fontFamily?: TextFontFamilyId;
  fontSize: number;
  color: string;
  letterSpacing?: number;
  lineHeightMultiplier?: number;
  paragraphSpacing?: number;
  textAlign?: TextAlignOption;
  indentLevel?: number;
  placeholder?: string;
  placeholderTextColor?: string;
  editable?: boolean;
  autoFocus?: boolean;
  minHeight?: number;
  accessibilityLabel?: string;
  style?: ViewStyle | TextStyle;
  defaultFontWeight?: '400' | '500' | '600' | '700';
}

function rgbCssToHex(cssColor: string): string | undefined {
  const c = (cssColor || '').trim();
  if (!c) return undefined;
  if (c.startsWith('#')) return c;
  const m = c.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (!m) return undefined;
  const toHex = (n: string) => Math.max(0, Math.min(255, Number(n))).toString(16).padStart(2, '0');
  return `#${toHex(m[1])}${toHex(m[2])}${toHex(m[3])}`.toUpperCase();
}

function getSerializedContentAndSpansFromDom(rootEl: HTMLElement): {
  text: string;
  spans: RichTextStyleSpan[];
} {
  let outText = '';
  const rawSpans: RichTextStyleSpan[] = [];

  const appendStyledText = (
    chunk: string,
    style: { bold?: boolean; underline?: boolean; color?: string }
  ) => {
    if (!chunk) return;
    const start = outText.length;
    outText += chunk;
    const end = outText.length;
    if (style.bold || style.underline || style.color) {
      rawSpans.push({
        start,
        end,
        ...(style.bold ? { bold: true } : {}),
        ...(style.underline ? { underline: true } : {}),
        ...(style.color ? { color: style.color } : {}),
      });
    }
  };

  const walkInline = (
    node: Node,
    inherited: { bold?: boolean; underline?: boolean; color?: string },
    isBlockEnd: boolean
  ) => {
    if (node.nodeType === Node.TEXT_NODE) {
      appendStyledText((node.textContent || '').replace(/\u200B/g, ''), inherited);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName.toUpperCase();
    if (tag === 'BR') {
      if (el.getAttribute('data-empty-line') === 'true') return;
      if (isBlockEnd && !el.nextSibling && el.parentElement !== rootEl) {
        // Trailing <br> inside an empty/end block in Chrome contentEditable
        const parentHasOtherText = Boolean((el.parentElement?.textContent || '').replace(/\u200B/g, '').length);
        if (!parentHasOtherText) return;
      }
      outText += '\n';
      return;
    }

    const nextStyle = { ...inherited };
    if (tag === 'B' || tag === 'STRONG' || el.getAttribute('data-bold') === 'true') {
      nextStyle.bold = true;
    } else if (el.style?.fontWeight) {
      const fw = el.style.fontWeight.toLowerCase();
      if (fw === 'bold' || Number(fw) >= 600) nextStyle.bold = true;
    }
    if (tag === 'U' || el.getAttribute('data-underline') === 'true') {
      nextStyle.underline = true;
    } else {
      const td = (el.style?.textDecoration || el.style?.textDecorationLine || '').toLowerCase();
      if (td.includes('underline')) nextStyle.underline = true;
    }
    const explicitColor = el.getAttribute('data-rich-color');
    if (explicitColor) {
      nextStyle.color = explicitColor;
    } else if (el.style?.color && el.getAttribute('data-para') !== 'true') {
      const hex = rgbCssToHex(el.style.color);
      if (hex) nextStyle.color = hex;
    }

    const children = Array.from(el.childNodes);
    children.forEach((child, idx) => {
      walkInline(child, nextStyle, idx === children.length - 1);
    });
  };

  const topChildren = Array.from(rootEl.childNodes);
  if (topChildren.length === 0) {
    return { text: '', spans: [] };
  }

  let hasEmittedBlock = false;
  topChildren.forEach((node) => {
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as HTMLElement;
      const tag = el.tagName.toUpperCase();
      if (tag === 'DIV' || tag === 'P') {
        if (hasEmittedBlock) {
          outText += '\n';
        }
        hasEmittedBlock = true;
        const children = Array.from(el.childNodes);
        children.forEach((child, idx) => {
          walkInline(child, {}, idx === children.length - 1);
        });
        return;
      }
    }
    if (node.nodeType === Node.TEXT_NODE && !(node.textContent || '').replace(/\u200B/g, '')) {
      return;
    }
    hasEmittedBlock = true;
    walkInline(node, {}, true);
  });

  return {
    text: outText,
    spans: normalizeRichSpans(outText.length, rawSpans),
  };
}

function getDomOffsetForRangePoint(
  rootEl: HTMLElement,
  targetContainer: Node,
  targetOffset: number
): number {
  let offset = 0;
  let found = false;

  const walkNode = (node: Node, insideBlock: boolean, isLastInBlock: boolean): boolean => {
    if (node === targetContainer) {
      if (node.nodeType === Node.TEXT_NODE) {
        offset += Math.min(targetOffset, (node.textContent || '').length);
        found = true;
        return true;
      }
      // targetContainer is an element: count chars up to childNodes[targetOffset]
      const kids = Array.from(node.childNodes);
      for (let i = 0; i < Math.min(targetOffset, kids.length); i++) {
        if (walkNode(kids[i], insideBlock, i === kids.length - 1)) return true;
      }
      found = true;
      return true;
    }

    if (node.nodeType === Node.TEXT_NODE) {
      offset += (node.textContent || '').replace(/\u200B/g, '').length;
      return false;
    }

    if (node.nodeType !== Node.ELEMENT_NODE) return false;
    const el = node as HTMLElement;
    const tag = el.tagName.toUpperCase();
    if (tag === 'BR') {
      if (el.getAttribute('data-empty-line') === 'true') return false;
      if (isLastInBlock && insideBlock) {
        const parentHasText = Boolean((el.parentElement?.textContent || '').replace(/\u200B/g, '').length);
        if (!parentHasText) return false;
      }
      offset += 1;
      return false;
    }

    const kids = Array.from(el.childNodes);
    for (let i = 0; i < kids.length; i++) {
      if (walkNode(kids[i], insideBlock, i === kids.length - 1)) return true;
    }
    return false;
  };

  const topChildren = Array.from(rootEl.childNodes);
  if (targetContainer === rootEl) {
    let blockStarted = false;
    for (let i = 0; i < Math.min(targetOffset, topChildren.length); i++) {
      const child = topChildren[i];
      if (child.nodeType === Node.ELEMENT_NODE) {
        const tag = (child as HTMLElement).tagName.toUpperCase();
        if (tag === 'DIV' || tag === 'P') {
          if (blockStarted) offset += 1;
          blockStarted = true;
          walkNode(child, true, true);
          continue;
        }
      }
      blockStarted = true;
      walkNode(child, false, true);
    }
    return offset;
  }

  let hasEmittedBlock = false;
  for (let i = 0; i < topChildren.length; i++) {
    const child = topChildren[i];
    if (child.nodeType === Node.ELEMENT_NODE) {
      const tag = (child as HTMLElement).tagName.toUpperCase();
      if (tag === 'DIV' || tag === 'P') {
        if (hasEmittedBlock) offset += 1;
        hasEmittedBlock = true;
        if (walkNode(child, true, true) || found) return offset;
        continue;
      }
    }
    if (child.nodeType === Node.TEXT_NODE && !(child.textContent || '').replace(/\u200B/g, '')) {
      continue;
    }
    hasEmittedBlock = true;
    if (walkNode(child, false, true) || found) return offset;
  }

  return offset;
}

function setDomRangeFromOffsets(
  rootEl: HTMLElement,
  startOffset: number,
  endOffset: number
): boolean {
  if (typeof window === 'undefined') return false;
  const sel = window.getSelection();
  if (!sel) return false;

  const findPoint = (targetPos: number): { node: Node; offset: number } | null => {
    let cursor = 0;
    let lastValid: { node: Node; offset: number } | null = null;
    const topChildren = Array.from(rootEl.childNodes);
    let hasEmittedBlock = false;

    const searchInNode = (node: Node, insideBlock: boolean, isLastInBlock: boolean): { node: Node; offset: number } | null => {
      if (node.nodeType === Node.TEXT_NODE) {
        const len = (node.textContent || '').length;
        lastValid = { node, offset: len };
        if (targetPos <= cursor + len) {
          return { node, offset: Math.max(0, targetPos - cursor) };
        }
        cursor += len;
        return null;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return null;
      const el = node as HTMLElement;
      const tag = el.tagName.toUpperCase();
      if (tag === 'BR') {
        if (el.getAttribute('data-empty-line') === 'true') {
          const parent = el.parentNode || rootEl;
          const idx = Array.from(parent.childNodes).indexOf(el);
          const pt = { node: parent, offset: Math.max(0, idx) };
          lastValid = pt;
          if (targetPos <= cursor) return pt;
          return null;
        }
        if (isLastInBlock && insideBlock && !(el.parentElement?.textContent || '').length) {
          return null;
        }
        cursor += 1;
        return null;
      }
      const kids = Array.from(el.childNodes);
      for (let i = 0; i < kids.length; i++) {
        const res = searchInNode(kids[i], insideBlock, i === kids.length - 1);
        if (res) return res;
      }
      return null;
    };

    for (let i = 0; i < topChildren.length; i++) {
      const child = topChildren[i];
      if (child.nodeType === Node.ELEMENT_NODE) {
        const tag = (child as HTMLElement).tagName.toUpperCase();
        if (tag === 'DIV' || tag === 'P') {
          if (hasEmittedBlock) {
            if (targetPos === cursor) {
              return lastValid || { node: child, offset: 0 };
            }
            cursor += 1;
          }
          hasEmittedBlock = true;
          if (targetPos === cursor && child.childNodes.length === 0) {
            return { node: child, offset: 0 };
          }
          const res = searchInNode(child, true, true);
          if (res) return res;
          if (targetPos <= cursor && lastValid) return lastValid;
          continue;
        }
      }
      hasEmittedBlock = true;
      const res = searchInNode(child, false, true);
      if (res) return res;
    }

    return lastValid || { node: rootEl, offset: rootEl.childNodes.length };
  };

  const s = findPoint(Math.max(0, startOffset));
  const e = findPoint(Math.max(startOffset, endOffset));
  if (!s || !e) return false;

  try {
    const range = document.createRange();
    range.setStart(s.node, s.offset);
    range.setEnd(e.node, e.offset);
    sel.removeAllRanges();
    sel.addRange(range);
    return true;
  } catch {
    return false;
  }
}

export const RichTextSurface = forwardRef<RichTextSurfaceHandle, RichTextSurfaceProps>(
  (
    {
      value,
      spans = [],
      onChangeTextAndSpans,
      onSelectionChangeRange,
      onFocus,
      onBlur,
      fontFamily = 'system',
      fontSize,
      color,
      letterSpacing = 0,
      lineHeightMultiplier = 1.45,
      paragraphSpacing = 6,
      textAlign = 'left',
      indentLevel = 0,
      placeholder = '내용을 입력하세요...',
      placeholderTextColor = '#94A3B8',
      editable = true,
      autoFocus = false,
      minHeight,
      accessibilityLabel,
      style,
      defaultFontWeight = '500',
    },
    ref
  ) => {
    const nativeInputRef = useRef<TextInput>(null);
    const webEditableRef = useRef<HTMLDivElement | null>(null);
    const isComposingRef = useRef(false);
    const savedSelectionRef = useRef<RichSelectionRange>({ start: 0, end: 0, rect: null });
    const pendingRestoreSelectionRef = useRef<{ start: number; end: number } | null>(null);

    const safeLetterSpacing = clampLetterSpacing(letterSpacing);
    const safeLineMult = clampLineHeightMultiplier(lineHeightMultiplier);
    const safeParaSpacing = clampParagraphSpacing(paragraphSpacing);
    const safeAlign = normalizeTextAlign(textAlign);
    const safeIndent = Math.max(0, Math.min(6, Math.round(indentLevel || 0)));
    const computedLineHeight = Math.round(fontSize * safeLineMult);
    const fontCss = getEffectiveFontFamilyCss(fontFamily);

    const lastSyncedModelRef = useRef<{
      text: string;
      spansKey: string;
      paraSpacing: number;
      indent: number;
      align: TextAlignOption;
      lineHeight: number;
      fontWeight: string;
    } | null>(null);

    const renderDomFromModel = useCallback(
      (
        el: HTMLDivElement,
        textVal: string,
        spansVal: RichTextStyleSpan[],
        force = false
      ) => {
        if (isComposingRef.current && !force) return;
        const normalized = normalizeRichSpans(textVal.length, spansVal);
        const spansKey = JSON.stringify(normalized);
        const sig = {
          text: textVal,
          spansKey,
          paraSpacing: safeParaSpacing,
          indent: safeIndent,
          align: safeAlign,
          lineHeight: computedLineHeight,
          fontWeight: defaultFontWeight,
        };
        const prev = lastSyncedModelRef.current;
        if (
          !force &&
          prev &&
          prev.text === sig.text &&
          prev.spansKey === sig.spansKey &&
          prev.paraSpacing === sig.paraSpacing &&
          prev.indent === sig.indent &&
          prev.align === sig.align &&
          prev.lineHeight === sig.lineHeight &&
          prev.fontWeight === sig.fontWeight
        ) {
          return;
        }
        lastSyncedModelRef.current = sig;

        const lines = buildStyledParagraphLines(textVal, normalized);
        el.innerHTML = '';
        lines.forEach((line, idx) => {
          const pDiv = document.createElement('div');
          pDiv.setAttribute('data-para', 'true');
          pDiv.style.marginBottom = idx < lines.length - 1 ? `${safeParaSpacing}px` : '0px';
          pDiv.style.paddingLeft = `${safeIndent * 18}px`;
          pDiv.style.textAlign = safeAlign;
          pDiv.style.minHeight = `${computedLineHeight}px`;

          const hasContent = line.segments.some((sg) => sg.text.length > 0);
          if (!hasContent) {
            const br = document.createElement('br');
            br.setAttribute('data-empty-line', 'true');
            pDiv.appendChild(br);
          } else {
            for (const seg of line.segments) {
              if (!seg.text) continue;
              if (!seg.bold && !seg.underline && !seg.color) {
                pDiv.appendChild(document.createTextNode(seg.text));
              } else {
                const span = document.createElement('span');
                span.setAttribute('data-seg', 'true');
                if (seg.bold) {
                  span.setAttribute('data-bold', 'true');
                  span.style.fontWeight = '700';
                }
                if (seg.underline) {
                  span.setAttribute('data-underline', 'true');
                  span.style.textDecoration = 'underline';
                }
                if (seg.color) {
                  span.setAttribute('data-rich-color', seg.color);
                  span.style.color = seg.color;
                }
                span.textContent = seg.text;
                pDiv.appendChild(span);
              }
            }
          }
          el.appendChild(pDiv);
        });
      },
      [safeParaSpacing, safeIndent, safeAlign, computedLineHeight, defaultFontWeight]
    );

    const captureWebSelection = useCallback(() => {
      if (Platform.OS !== 'web' || typeof window === 'undefined') return;
      const el = webEditableRef.current;
      if (!el) return;
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return;
      const range = sel.getRangeAt(0);
      if (!el.contains(range.startContainer) || !el.contains(range.endContainer)) return;

      const rawStart = getSerializedContentOffsetSafe(el, range.startContainer, range.startOffset);
      const rawEnd = getSerializedContentOffsetSafe(el, range.endContainer, range.endOffset);
      const start = Math.min(rawStart, rawEnd);
      const end = Math.max(rawStart, rawEnd);

      let rect: RichSelectionRange['rect'] = null;
      let lastLineRect: RichSelectionRange['lastLineRect'] = null;
      if (end > start) {
        const containerRect = el.getBoundingClientRect();
        const r = range.getBoundingClientRect();
        const clientRects = Array.from(range.getClientRects()).filter(
          (cr) => cr.width > 0 || cr.height > 0
        );
        const lastCr = clientRects.length > 0 ? clientRects[clientRects.length - 1] : r;
        if (r && (r.width > 0 || r.height > 0)) {
          rect = {
            left: r.left,
            top: r.top,
            width: r.width,
            height: r.height,
          };
          lastLineRect = {
            left: lastCr.left - containerRect.left,
            top: lastCr.top - containerRect.top,
            width: lastCr.width,
            height: lastCr.height,
            viewportTop: lastCr.top,
            viewportLeft: lastCr.left,
            containerWidth: containerRect.width,
            containerHeight: containerRect.height,
          };
        }
      }
      const nextRange: RichSelectionRange = { start, end, rect, lastLineRect };
      savedSelectionRef.current = nextRange;
      onSelectionChangeRange?.(nextRange);
    }, [onSelectionChangeRange]);

    function getSerializedContentOffsetSafe(
      rootEl: HTMLElement,
      container: Node,
      offset: number
    ): number {
      return getDomOffsetForRangePoint(rootEl, container, offset);
    }

    useEffect(() => {
      if (Platform.OS !== 'web') return;
      const el = webEditableRef.current;
      if (!el) return;
      if (isComposingRef.current) return;
      renderDomFromModel(el, value || '', spans);
      if (pendingRestoreSelectionRef.current) {
        const { start, end } = pendingRestoreSelectionRef.current;
        pendingRestoreSelectionRef.current = null;
        setDomRangeFromOffsets(el, start, end);
        savedSelectionRef.current = { ...savedSelectionRef.current, start, end };
      }
    }, [value, spans, renderDomFromModel]);

    useEffect(() => {
      if (Platform.OS !== 'web' || typeof document === 'undefined') return;
      const handleSelectionChange = () => {
        if (isComposingRef.current) return;
        captureWebSelection();
      };
      document.addEventListener('selectionchange', handleSelectionChange);
      return () => {
        document.removeEventListener('selectionchange', handleSelectionChange);
      };
    }, [captureWebSelection]);

    useEffect(() => {
      if (Platform.OS === 'web' && autoFocus && editable) {
        const timer = setTimeout(() => {
          webEditableRef.current?.focus();
        }, 20);
        return () => clearTimeout(timer);
      }
    }, [autoFocus, editable]);

    useImperativeHandle(
      ref,
      () => ({
        focus: () => {
          if (Platform.OS === 'web') {
            webEditableRef.current?.focus();
          } else {
            nativeInputRef.current?.focus();
          }
        },
        getSelection: () => savedSelectionRef.current,
        restoreSelection: (range: { start: number; end: number }) => {
          pendingRestoreSelectionRef.current = range;
          savedSelectionRef.current = {
            ...savedSelectionRef.current,
            start: range.start,
            end: range.end,
          };
          if (Platform.OS === 'web' && webEditableRef.current) {
            webEditableRef.current.focus();
            setDomRangeFromOffsets(webEditableRef.current, range.start, range.end);
          }
        },
      }),
      []
    );

    if (Platform.OS === 'web') {
      const showPlaceholder = !(value || '').length;
      return (
        <View style={[{ position: 'relative', minHeight }, style as ViewStyle]}>
          {showPlaceholder && (
            <div
              style={{
                position: 'absolute',
                top: 0,
                left: safeIndent * 18,
                right: 0,
                pointerEvents: 'none',
                color: placeholderTextColor,
                fontSize,
                fontFamily: fontCss,
                lineHeight: `${computedLineHeight}px`,
                letterSpacing: `${safeLetterSpacing}px`,
                textAlign: safeAlign,
                userSelect: 'none',
              }}
            >
              {placeholder}
            </div>
          )}
          <div
            ref={webEditableRef}
            contentEditable={editable}
            suppressContentEditableWarning
            role="textbox"
            aria-multiline="true"
            aria-label={accessibilityLabel || placeholder}
            data-rich-editor="true"
            onFocus={() => {
              onFocus?.();
            }}
            onBlur={() => {
              onBlur?.();
            }}
            onCompositionStart={() => {
              isComposingRef.current = true;
            }}
            onCompositionEnd={() => {
              isComposingRef.current = false;
              const el = webEditableRef.current;
              if (!el) return;
              const parsed = getSerializedContentAndSpansFromDom(el);
              lastSyncedModelRef.current = {
                text: parsed.text,
                spansKey: JSON.stringify(parsed.spans),
                paraSpacing: safeParaSpacing,
                indent: safeIndent,
                align: safeAlign,
                lineHeight: computedLineHeight,
                fontWeight: defaultFontWeight,
              };
              onChangeTextAndSpans(parsed.text, parsed.spans);
              captureWebSelection();
            }}
            onInput={() => {
              if (isComposingRef.current) return;
              const el = webEditableRef.current;
              if (!el) return;
              const parsed = getSerializedContentAndSpansFromDom(el);
              lastSyncedModelRef.current = {
                text: parsed.text,
                spansKey: JSON.stringify(parsed.spans),
                paraSpacing: safeParaSpacing,
                indent: safeIndent,
                align: safeAlign,
                lineHeight: computedLineHeight,
                fontWeight: defaultFontWeight,
              };
              onChangeTextAndSpans(parsed.text, parsed.spans);
              captureWebSelection();
            }}
            onMouseUp={() => {
              captureWebSelection();
            }}
            onKeyUp={() => {
              if (!isComposingRef.current) captureWebSelection();
            }}
            style={{
              outline: 'none',
              fontSize: `${fontSize}px`,
              fontFamily: fontCss,
              fontWeight: defaultFontWeight,
              color,
              lineHeight: `${computedLineHeight}px`,
              letterSpacing: `${safeLetterSpacing}px`,
              minHeight: minHeight ? `${minHeight}px` : `${computedLineHeight}px`,
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              cursor: editable ? 'text' : 'default',
            }}
          />
        </View>
      );
    }

    return (
      <TextInput
        ref={nativeInputRef}
        value={value}
        editable={editable}
        multiline
        autoFocus={autoFocus}
        placeholder={placeholder}
        placeholderTextColor={placeholderTextColor}
        accessibilityLabel={accessibilityLabel || placeholder}
        textAlignVertical="top"
        onFocus={onFocus}
        onBlur={onBlur}
        onSelectionChange={(e) => {
          const sel = e.nativeEvent.selection;
          const nextRange: RichSelectionRange = {
            start: Math.min(sel.start, sel.end),
            end: Math.max(sel.start, sel.end),
            rect: null,
          };
          savedSelectionRef.current = nextRange;
          onSelectionChangeRange?.(nextRange);
        }}
        onChangeText={(nextText) => {
          const nextSpans = spliceTextWithSpans(value || '', nextText, spans);
          onChangeTextAndSpans(nextText, nextSpans);
        }}
        style={[
          {
            fontSize,
            fontFamily: fontCss,
            fontWeight: defaultFontWeight,
            color,
            lineHeight: computedLineHeight,
            letterSpacing: safeLetterSpacing,
            textAlign: safeAlign,
            paddingLeft: safeIndent * 18,
            minHeight,
            padding: 0,
            margin: 0,
          },
          style as TextStyle,
        ]}
      />
    );
  }
);
