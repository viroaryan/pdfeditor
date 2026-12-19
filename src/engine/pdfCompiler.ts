import 'regenerator-runtime/runtime';
import {
  PDFDocument,
  PDFFont,
  PDFName,
  PDFString,
  PDFPage,
  rgb,
  degrees,
  LineCapStyle,
} from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import type {
  AnnotationObject,
  CanvasObject,
  DocumentTab,
  DrawingObject,
  ExtractedTextBlock,
  FormFieldObject,
  ImageObject,
  LinkObject,
  MeasurementObject,
  NewTextObject,
  RedactionObject,
  SecurityOptions,
  ShapeObject,
  SignatureObject,
  TableObject,
  WhiteoutObject,
} from '../types/pdf';
import { loadFontBytesForText } from './fontManager';
import {
  applySecurityAndOptimization,
  applyTrueContentStreamMutations,
  hexToRgbArray,
  type PageRedactionSpec,
} from './mupdfEngine';
import { buildShapeSvgPath, buildSmoothFreehandPath, isShapeLineOnly } from './shapePaths';

function toPdfRgb(hex: string) {
  const [r, g, b] = hexToRgbArray(hex);
  return rgb(r, g, b);
}

function wrapTextLines(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const paragraphs = text.split(/\r?\n/);
  const lines: string[] = [];
  const safeMax = Math.max(20, maxWidth);

  for (const para of paragraphs) {
    if (!para) {
      lines.push('');
      continue;
    }
    const words = para.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      let width = 0;
      try {
        width = font.widthOfTextAtSize(candidate, fontSize);
      } catch {
        width = candidate.length * fontSize * 0.55;
      }
      if (width > safeMax && current) {
        lines.push(current);
        current = word;
      } else {
        current = candidate;
      }
    }
    if (current) lines.push(current);
  }
  return lines.length > 0 ? lines : [''];
}

async function dataUrlToPngBytes(dataUrl: string, imgObj?: ImageObject): Promise<Uint8Array> {
  // In browser with canvas, apply image filters/flip/crop/bg-removal so exported PDF matches preview 1:1
  if (typeof document !== 'undefined' && imgObj) {
    const f = imgObj.filters;
    const needsProcessing =
      f.brightness !== 100 ||
      f.contrast !== 100 ||
      f.saturation !== 100 ||
      f.grayscale ||
      f.blur > 0 ||
      f.sharpen ||
      f.removeBgThreshold > 0 ||
      imgObj.flipH ||
      imgObj.flipV ||
      imgObj.maskShape !== 'none' ||
      imgObj.cropRect.x > 0 ||
      imgObj.cropRect.y > 0 ||
      imgObj.cropRect.w < 1 ||
      imgObj.cropRect.h < 1;

    if (needsProcessing) {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.crossOrigin = 'anonymous';
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = dataUrl;
      });
      const sx = Math.floor(img.naturalWidth * imgObj.cropRect.x);
      const sy = Math.floor(img.naturalHeight * imgObj.cropRect.y);
      const sw = Math.max(1, Math.floor(img.naturalWidth * imgObj.cropRect.w));
      const sh = Math.max(1, Math.floor(img.naturalHeight * imgObj.cropRect.h));

      const canvas = document.createElement('canvas');
      canvas.width = sw;
      canvas.height = sh;
      const ctx = canvas.getContext('2d')!;

      if (imgObj.maskShape === 'circle' || imgObj.maskShape === 'ellipse') {
        ctx.beginPath();
        ctx.ellipse(sw / 2, sh / 2, sw / 2, sh / 2, 0, 0, Math.PI * 2);
        ctx.clip();
      } else if (imgObj.maskShape === 'rounded') {
        const r = Math.min(sw, sh) * 0.12;
        ctx.beginPath();
        ctx.roundRect(0, 0, sw, sh, r);
        ctx.clip();
      }

      ctx.save();
      ctx.filter = [
        `brightness(${f.brightness}%)`,
        `contrast(${f.contrast}%)`,
        `saturate(${f.saturation}%)`,
        f.grayscale ? 'grayscale(100%)' : '',
        f.blur > 0 ? `blur(${f.blur}px)` : '',
      ]
        .filter(Boolean)
        .join(' ');
      ctx.translate(imgObj.flipH ? sw : 0, imgObj.flipV ? sh : 0);
      ctx.scale(imgObj.flipH ? -1 : 1, imgObj.flipV ? -1 : 1);
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
      ctx.restore();

      if (f.removeBgThreshold > 0) {
        const imageData = ctx.getImageData(0, 0, sw, sh);
        const d = imageData.data;
        const cutoff = 255 - Math.round((f.removeBgThreshold / 100) * 120);
        for (let i = 0; i < d.length; i += 4) {
          if (d[i] >= cutoff && d[i + 1] >= cutoff && d[i + 2] >= cutoff) {
            d[i + 3] = 0;
          }
        }
        ctx.putImageData(imageData, 0, 0);
      }

      const processedUrl = canvas.toDataURL('image/png');
      const b64 = processedUrl.split(',')[1];
      const bin = atob(b64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
  }

  // Raw decode (PNG or JPEG)
  if (dataUrl.startsWith('data:')) {
    const b64 = dataUrl.split(',')[1] || '';
    if (typeof atob === 'function') {
      const bin = atob(b64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }

  const resp = await fetch(dataUrl);
  return new Uint8Array(await resp.arrayBuffer());
}

export interface CompileOptions {
  security?: SecurityOptions;
  applyPendingRedactions?: boolean;
  nodeFontsDir?: string;
}

/**
 * Compiles a complete DocumentTab (including TRUE content-stream text edits, permanent redactions,
 * Unicode/Hindi fonts, vector shapes, drawings, images, tables, forms, annotations, links,
 * bookmarks, attachments, metadata, and optional AES-256 encryption) into standard PDF bytes!
 */
export async function compileDocumentToPdf(
  tab: DocumentTab,
  options: CompileOptions = {}
): Promise<Uint8Array> {
  // Phase 1: Collect TRUE content-stream text deletions & permanent redactions for MuPDF
  const textDeletions = new Map<number, Array<[number, number, number, number]>>();
  const permanentRedactions = new Map<number, PageRedactionSpec[]>();

  for (const [pageKey, blocks] of Object.entries(tab.extractedTexts)) {
    const pageIdx = Number(pageKey);
    for (const blk of blocks) {
      if (blk.deleted || blk.modified) {
        const list = textDeletions.get(pageIdx) || [];
        const [ox, oy, ow, oh] = blk.originalBbox;
        list.push([ox, oy, ox + ow, oy + oh]);
        textDeletions.set(pageIdx, list);
      }
    }
  }

  const redactionObjects = tab.objects.filter(
    (o): o is RedactionObject =>
      o.type === 'redaction' && o.visible && (o.applied || Boolean(options.applyPendingRedactions))
  );
  for (const r of redactionObjects) {
    const list = permanentRedactions.get(r.pageIndex) || [];
    list.push({
      rect: [r.x, r.y, r.x + r.width, r.y + r.height],
      fillColor: hexToRgbArray(r.fillColor),
    });
    permanentRedactions.set(r.pageIndex, list);
  }

  let workingBytes = applyTrueContentStreamMutations(
    tab.pdfBytes,
    textDeletions,
    permanentRedactions
  );

  // Phase 2: Load into pdf-lib + fontkit to write edited text, new text, vector objects, images, forms & links
  const pdfDoc = await PDFDocument.load(workingBytes, { ignoreEncryption: true });
  pdfDoc.registerFontkit(fontkit);

  const embeddedFontCache = new Map<string, PDFFont>();
  const getFont = async (
    family: string,
    weight: 'normal' | 'bold',
    style: 'normal' | 'italic',
    text: string
  ): Promise<PDFFont> => {
    const hasDeva = /[\u0900-\u097F]/.test(text);
    const key = `${hasDeva ? 'Noto Sans Devanagari' : family}|${weight}|${style}`;
    const existing = embeddedFontCache.get(key);
    if (existing) return existing;
    const bytes = await loadFontBytesForText(family, weight, style, text, options.nodeFontsDir);
    const embedded = await pdfDoc.embedFont(bytes, { subset: true });
    embeddedFontCache.set(key, embedded);
    return embedded;
  };

  const layerVisibleMap = new Map<string, boolean>();
  const layerOpacityMap = new Map<string, number>();
  for (const l of tab.layers) {
    layerVisibleMap.set(l.id, l.visible);
    layerOpacityMap.set(l.id, l.opacity);
  }

  const pages = pdfDoc.getPages();

  // 2A. Draw modified existing text blocks (not deleted) cleanly at their new position/style
  for (const [pageKey, blocks] of Object.entries(tab.extractedTexts)) {
    const pageIdx = Number(pageKey);
    const page = pages[pageIdx];
    if (!page) continue;
    const { height: pageH } = page.getSize();

    for (const blk of blocks) {
      if (blk.deleted || !blk.modified) continue;
      await drawExistingEditedText(page, pageH, blk, getFont);
    }
  }

  // 2B. Draw all visible canvas objects sorted by zIndex
  const sortedObjects = [...tab.objects]
    .filter((obj) => obj.visible && (layerVisibleMap.get(obj.layerId) ?? true))
    .sort((a, b) => a.zIndex - b.zIndex);

  const form = pdfDoc.getForm();
  const radioGroups = new Map<string, ReturnType<typeof form.createRadioGroup>>();

  for (const obj of sortedObjects) {
    const page = pages[obj.pageIndex];
    if (!page) continue;
    const { height: pageH } = page.getSize();
    const effOpacity = Math.max(0, Math.min(1, obj.opacity * (layerOpacityMap.get(obj.layerId) ?? 1)));

    switch (obj.type) {
      case 'whiteout':
        drawWhiteout(page, pageH, obj, effOpacity);
        break;
      case 'redaction':
        await drawRedactionLabel(page, pageH, obj, getFont, Boolean(options.applyPendingRedactions));
        break;
      case 'text':
        await drawNewTextObject(page, pageH, obj, effOpacity, getFont);
        break;
      case 'shape':
        await drawShapeObject(page, pageH, obj, effOpacity, getFont);
        break;
      case 'drawing':
        drawFreehandObject(page, pageH, obj, effOpacity);
        break;
      case 'image':
        await drawImageObject(pdfDoc, page, pageH, obj, effOpacity);
        break;
      case 'signature':
        await drawSignatureObject(pdfDoc, page, pageH, obj, effOpacity, getFont);
        break;
      case 'annotation':
        await drawAnnotationObject(pdfDoc, page, pageH, obj, effOpacity, getFont);
        break;
      case 'table':
        await drawTableObject(page, pageH, obj, effOpacity, getFont);
        break;
      case 'link':
        addHyperlinkToPage(pdfDoc, page, pageH, obj);
        break;
      case 'form-field':
        await addFormFieldToPage(pdfDoc, form, radioGroups, page, pageH, obj, getFont);
        break;
      case 'measurement':
        await drawMeasurementObject(page, pageH, obj, effOpacity, getFont);
        break;
    }
  }

  // Write basic metadata in pdf-lib too
  if (tab.metadata.title) pdfDoc.setTitle(tab.metadata.title);
  if (tab.metadata.author) pdfDoc.setAuthor(tab.metadata.author);
  if (tab.metadata.subject) pdfDoc.setSubject(tab.metadata.subject);
  if (tab.metadata.keywords) pdfDoc.setKeywords(tab.metadata.keywords.split(',').map((k) => k.trim()));
  pdfDoc.setCreator('Folio PDF Studio');
  pdfDoc.setProducer('Folio PDF Studio (MuPDF WASM + pdf-lib)');

  workingBytes = new Uint8Array(await pdfDoc.save({ useObjectStreams: false }));

  // Phase 3: Apply MuPDF bookmarks, attachments, metadata, compression, sanitization, flatten & AES-256
  const secOptions: SecurityOptions = options.security || {
    encryptAes256: false,
    allowPrint: true,
    allowCopy: true,
    allowEdit: true,
    allowAnnotate: true,
    allowForm: true,
    sanitizeMetadata: false,
    removeJavaScript: false,
    removeAttachments: false,
    flattenAnnotations: false,
    flattenForms: false,
    linearize: false,
    compress: true,
  };

  workingBytes = applySecurityAndOptimization(
    workingBytes,
    secOptions,
    tab.metadata,
    tab.bookmarks,
    tab.attachments
  );

  return workingBytes;
}

async function drawExistingEditedText(
  page: PDFPage,
  pageH: number,
  blk: ExtractedTextBlock,
  getFont: (f: string, w: 'normal' | 'bold', s: 'normal' | 'italic', t: string) => Promise<PDFFont>
) {
  const font = await getFont(blk.fontFamily, blk.fontWeight, blk.fontStyle, blk.text);
  const effectiveSize = blk.superscript || blk.subscript ? blk.fontSize * 0.72 : blk.fontSize;

  if (blk.backgroundColor && blk.backgroundColor !== 'transparent') {
    page.drawRectangle({
      x: blk.x,
      y: pageH - blk.y - blk.height,
      width: blk.width,
      height: blk.height,
      color: toPdfRgb(blk.backgroundColor),
      opacity: blk.opacity,
    });
  }

  const { width: pageW } = page.getSize();
  // If user expanded text on a single-line existing block without manually shrinking the box,
  // allow it to flow smoothly up to the right page margin rather than prematurely wrapping onto text below!
  const userShrankBox = blk.width < blk.originalBbox[2] - 4;
  const maxWrapWidth = userShrankBox
    ? Math.max(40, blk.width)
    : Math.max(blk.width, pageW - blk.x - 24);

  const lines = wrapTextLines(blk.text, font, effectiveSize, maxWrapWidth);
  const stepY = effectiveSize * blk.lineHeight;
  const baselineOffset = blk.superscript
    ? effectiveSize * 0.4
    : blk.subscript
    ? -effectiveSize * 0.25
    : 0;

  lines.forEach((line, idx) => {
    const drawY = pageH - blk.y - effectiveSize * 0.88 - idx * stepY + baselineOffset;
    let drawX = blk.x + (idx === 0 ? blk.indent : 0);
    let lineW = 0;
    try {
      lineW = font.widthOfTextAtSize(line, effectiveSize);
    } catch {
      lineW = line.length * effectiveSize * 0.5;
    }

    if (blk.textAlign === 'center') drawX = blk.x + (blk.width - lineW) / 2;
    else if (blk.textAlign === 'right') drawX = blk.x + blk.width - lineW;

    page.drawText(line, {
      x: drawX,
      y: drawY,
      size: effectiveSize,
      font,
      color: toPdfRgb(blk.color),
      opacity: blk.opacity,
      rotate: blk.rotation ? degrees(-blk.rotation) : undefined,
    });

    if (blk.underline && lineW > 0) {
      page.drawLine({
        start: { x: drawX, y: drawY - 1.5 },
        end: { x: drawX + lineW, y: drawY - 1.5 },
        thickness: Math.max(0.7, effectiveSize * 0.06),
        color: toPdfRgb(blk.color),
        opacity: blk.opacity,
      });
    }
    if (blk.strikethrough && lineW > 0) {
      page.drawLine({
        start: { x: drawX, y: drawY + effectiveSize * 0.32 },
        end: { x: drawX + lineW, y: drawY + effectiveSize * 0.32 },
        thickness: Math.max(0.7, effectiveSize * 0.06),
        color: toPdfRgb(blk.color),
        opacity: blk.opacity,
      });
    }
  });
}

async function drawNewTextObject(
  page: PDFPage,
  pageH: number,
  obj: NewTextObject,
  opacity: number,
  getFont: (f: string, w: 'normal' | 'bold', s: 'normal' | 'italic', t: string) => Promise<PDFFont>
) {
  const font = await getFont(obj.fontFamily, obj.fontWeight, obj.fontStyle, obj.text);
  const pdfY = pageH - obj.y - obj.height;

  // Background & border
  if ((obj.backgroundColor && obj.backgroundColor !== 'transparent') || obj.borderWidth > 0) {
    page.drawRectangle({
      x: obj.x,
      y: pdfY,
      width: obj.width,
      height: obj.height,
      color:
        obj.backgroundColor && obj.backgroundColor !== 'transparent'
          ? toPdfRgb(obj.backgroundColor)
          : undefined,
      borderColor: obj.borderWidth > 0 ? toPdfRgb(obj.borderColor) : undefined,
      borderWidth: obj.borderWidth,
      opacity,
      borderOpacity: opacity,
    });
  }

  let formattedText = obj.text;
  if (obj.subKind === 'bullet') {
    formattedText = obj.text
      .split(/\r?\n/)
      .map((l) => (l.trim() && !l.trim().startsWith('•') ? `• ${l}` : l))
      .join('\n');
  } else if (obj.subKind === 'numbered') {
    formattedText = obj.text
      .split(/\r?\n/)
      .map((l, i) => (l.trim() && !/^\d+\./.test(l.trim()) ? `${i + 1}. ${l}` : l))
      .join('\n');
  }

  const effectiveSize = obj.superscript || obj.subscript ? obj.fontSize * 0.72 : obj.fontSize;
  const pad = obj.padding || 4;

  // Vertical text mode
  if (obj.subKind === 'vertical') {
    const chars = Array.from(formattedText.replace(/\r?\n/g, ' '));
    chars.forEach((ch, idx) => {
      const cy = pageH - obj.y - pad - effectiveSize * (idx + 1);
      if (cy >= pdfY) {
        page.drawText(ch, {
          x: obj.x + obj.width / 2 - effectiveSize * 0.3,
          y: cy,
          size: effectiveSize,
          font,
          color: toPdfRgb(obj.color),
          opacity,
        });
      }
    });
    return;
  }

  // Curved arc text mode
  if (obj.subKind === 'curved') {
    const chars = Array.from(formattedText.replace(/\r?\n/g, ' '));
    const radius = obj.curveRadius || Math.max(40, obj.width * 0.45);
    const cx = obj.x + obj.width / 2;
    const cy = pageH - obj.y - obj.height;
    const totalAngle = Math.min(Math.PI * 0.9, chars.length * 0.12);
    const startAngle = Math.PI / 2 + totalAngle / 2;
    chars.forEach((ch, idx) => {
      const t = chars.length > 1 ? idx / (chars.length - 1) : 0.5;
      const angle = startAngle - t * totalAngle;
      const px = cx + radius * Math.cos(angle);
      const py = cy + radius * Math.sin(angle);
      const rotDeg = ((angle - Math.PI / 2) * 180) / Math.PI;
      page.drawText(ch, {
        x: px,
        y: py,
        size: effectiveSize,
        font,
        color: toPdfRgb(obj.color),
        opacity,
        rotate: degrees(rotDeg),
      });
    });
    return;
  }

  // Comb text mode (segmented equal-width character cells for PAN/Aadhaar/ZIP/Date forms)
  if (obj.subKind === 'comb') {
    const chars = Array.from(formattedText.replace(/\r?\n/g, ''));
    const cells = Math.max(2, obj.combCells || Math.max(6, chars.length));
    const cellW = obj.width / cells;
    const drawY = pdfY + (obj.height - effectiveSize * 0.72) / 2;
    chars.slice(0, cells).forEach((ch, idx) => {
      if (!ch.trim()) return;
      let cw = effectiveSize * 0.55;
      try {
        cw = font.widthOfTextAtSize(ch, effectiveSize);
      } catch {
        // fallback width
      }
      const cx = obj.x + idx * cellW + (cellW - cw) / 2;
      page.drawText(ch, {
        x: cx,
        y: drawY,
        size: effectiveSize,
        font,
        color: toPdfRgb(obj.color),
        opacity,
      });
    });
    return;
  }

  const lines = wrapTextLines(formattedText, font, effectiveSize, Math.max(20, obj.width - pad * 2));
  const stepY = effectiveSize * obj.lineHeight;

  lines.forEach((line, idx) => {
    const drawY = pageH - obj.y - pad - effectiveSize * 0.9 - idx * stepY;
    let drawX = obj.x + pad;
    let lineW = 0;
    try {
      lineW = font.widthOfTextAtSize(line, effectiveSize);
    } catch {
      lineW = line.length * effectiveSize * 0.5;
    }

    if (obj.textAlign === 'center') drawX = obj.x + (obj.width - lineW) / 2;
    else if (obj.textAlign === 'right') drawX = obj.x + obj.width - pad - lineW;

    page.drawText(line, {
      x: drawX,
      y: drawY,
      size: effectiveSize,
      font,
      color: toPdfRgb(obj.color),
      opacity,
      rotate: obj.rotation ? degrees(-obj.rotation) : undefined,
    });

    if (obj.underline && lineW > 0) {
      page.drawLine({
        start: { x: drawX, y: drawY - 1.5 },
        end: { x: drawX + lineW, y: drawY - 1.5 },
        thickness: Math.max(0.7, effectiveSize * 0.06),
        color: toPdfRgb(obj.color),
        opacity,
      });
    }
    if (obj.strikethrough && lineW > 0) {
      page.drawLine({
        start: { x: drawX, y: drawY + effectiveSize * 0.32 },
        end: { x: drawX + lineW, y: drawY + effectiveSize * 0.32 },
        thickness: Math.max(0.7, effectiveSize * 0.06),
        color: toPdfRgb(obj.color),
        opacity,
      });
    }
  });
}

async function drawShapeObject(
  page: PDFPage,
  pageH: number,
  obj: ShapeObject,
  opacity: number,
  getFont: (f: string, w: 'normal' | 'bold', s: 'normal' | 'italic', t: string) => Promise<PDFFont>
) {
  const path = buildShapeSvgPath(obj.shapeKind, obj.width, obj.height, obj.cornerRadius, obj.points);
  const lineOnly = isShapeLineOnly(obj.shapeKind);
  const hasFill = !lineOnly && obj.fillColor && obj.fillColor !== 'transparent' && obj.fillOpacity > 0;
  const hasStroke = obj.strokeWidth > 0 && obj.strokeColor !== 'transparent' && obj.strokeOpacity > 0;

  const dashArray =
    obj.strokeStyle === 'dashed'
      ? [obj.strokeWidth * 3.5, obj.strokeWidth * 2]
      : obj.strokeStyle === 'dotted'
      ? [obj.strokeWidth, obj.strokeWidth * 2]
      : undefined;

  const lineCap =
    obj.lineCap === 'round'
      ? LineCapStyle.Round
      : obj.lineCap === 'square'
      ? LineCapStyle.Projecting
      : LineCapStyle.Butt;

  page.drawSvgPath(path, {
    x: obj.x,
    y: pageH - obj.y,
    color: hasFill ? toPdfRgb(obj.fillColor) : undefined,
    opacity: hasFill ? opacity * obj.fillOpacity : undefined,
    borderColor: hasStroke ? toPdfRgb(obj.strokeColor) : undefined,
    borderWidth: hasStroke ? obj.strokeWidth : 0,
    borderOpacity: hasStroke ? opacity * obj.strokeOpacity : undefined,
    borderDashArray: dashArray,
    borderLineCap: lineCap,
  });

  // Double border effect
  if (obj.strokeStyle === 'double' && hasStroke && !lineOnly && obj.width > 12 && obj.height > 12) {
    const inset = obj.strokeWidth * 2.2;
    const innerPath = buildShapeSvgPath(
      obj.shapeKind,
      Math.max(4, obj.width - inset * 2),
      Math.max(4, obj.height - inset * 2),
      Math.max(0, obj.cornerRadius - inset)
    );
    page.drawSvgPath(innerPath, {
      x: obj.x + inset,
      y: pageH - (obj.y + inset),
      borderColor: toPdfRgb(obj.strokeColor),
      borderWidth: Math.max(0.5, obj.strokeWidth * 0.7),
      borderOpacity: opacity * obj.strokeOpacity,
    });
  }

  // Optional shape label (useful for callouts & flowcharts)
  if (obj.label && obj.label.trim()) {
    const font = await getFont('Noto Sans', 'normal', 'normal', obj.label);
    const size = 11;
    let w = obj.label.length * 6;
    try {
      w = font.widthOfTextAtSize(obj.label, size);
    } catch {
      // fallback
    }
    page.drawText(obj.label, {
      x: obj.x + (obj.width - w) / 2,
      y: pageH - obj.y - obj.height / 2 - size * 0.35,
      size,
      font,
      color: toPdfRgb('#111827'),
      opacity,
    });
  }
}

function drawFreehandObject(page: PDFPage, pageH: number, obj: DrawingObject, opacity: number) {
  if (obj.points.length < 2) return;
  const relPoints = obj.points.map((p) => ({ x: p.x - obj.x, y: p.y - obj.y }));
  const path = buildSmoothFreehandPath(relPoints, obj.smooth);
  const drawOpacity = obj.subTool === 'highlighter' ? Math.min(opacity, 0.35) : opacity;

  page.drawSvgPath(path, {
    x: obj.x,
    y: pageH - obj.y,
    borderColor: toPdfRgb(obj.strokeColor),
    borderWidth: obj.strokeWidth,
    borderOpacity: drawOpacity,
    borderLineCap: LineCapStyle.Round,
  });
}

function drawWhiteout(page: PDFPage, pageH: number, obj: WhiteoutObject, opacity: number) {
  if (obj.mode === 'circle') {
    page.drawEllipse({
      x: obj.x + obj.width / 2,
      y: pageH - obj.y - obj.height / 2,
      xScale: obj.width / 2,
      yScale: obj.height / 2,
      color: toPdfRgb(obj.fillColor),
      borderColor: obj.borderWidth > 0 ? toPdfRgb(obj.borderColor) : undefined,
      borderWidth: obj.borderWidth,
      opacity,
    });
    return;
  }

  if (obj.mode === 'freehand' && obj.points && obj.points.length >= 2) {
    const rel = obj.points.map((p) => ({ x: p.x - obj.x, y: p.y - obj.y }));
    const path = buildSmoothFreehandPath(rel, true);
    page.drawSvgPath(path, {
      x: obj.x,
      y: pageH - obj.y,
      borderColor: toPdfRgb(obj.fillColor),
      borderWidth: Math.max(10, obj.borderWidth || 14),
      borderOpacity: opacity,
      borderLineCap: LineCapStyle.Round,
    });
    return;
  }

  page.drawRectangle({
    x: obj.x,
    y: pageH - obj.y - obj.height,
    width: obj.width,
    height: obj.height,
    color: toPdfRgb(obj.fillColor),
    borderColor: obj.borderWidth > 0 ? toPdfRgb(obj.borderColor) : undefined,
    borderWidth: obj.borderWidth,
    opacity,
  });
}

async function drawRedactionLabel(
  page: PDFPage,
  pageH: number,
  obj: RedactionObject,
  getFont: (f: string, w: 'normal' | 'bold', s: 'normal' | 'italic', t: string) => Promise<PDFFont>,
  appliedAll: boolean
) {
  const isApplied = obj.applied || appliedAll;
  if (!isApplied) {
    // Draw redaction preview outline if saving unapplied mark
    page.drawRectangle({
      x: obj.x,
      y: pageH - obj.y - obj.height,
      width: obj.width,
      height: obj.height,
      borderColor: rgb(0.9, 0.1, 0.1),
      borderWidth: 1.5,
      color: rgb(0.9, 0.1, 0.1),
      opacity: 0.18,
    });
    return;
  }

  // Ensure exact custom fill color box & optional redaction reason overlay
  page.drawRectangle({
    x: obj.x,
    y: pageH - obj.y - obj.height,
    width: obj.width,
    height: obj.height,
    color: toPdfRgb(obj.fillColor),
  });

  const label = obj.overlayText || obj.reason;
  if (label) {
    const font = await getFont('Noto Sans', 'bold', 'normal', label);
    const size = Math.max(7, Math.min(11, obj.height * 0.55));
    const [r, g, b] = hexToRgbArray(obj.fillColor);
    const isDark = r * 0.299 + g * 0.587 + b * 0.114 < 0.5;
    page.drawText(label, {
      x: obj.x + 3,
      y: pageH - obj.y - obj.height / 2 - size * 0.35,
      size,
      font,
      color: isDark ? rgb(1, 1, 1) : rgb(0.1, 0.1, 0.1),
    });
  }
}

async function drawImageObject(
  pdfDoc: PDFDocument,
  page: PDFPage,
  pageH: number,
  obj: ImageObject,
  opacity: number
) {
  try {
    const bytes = await dataUrlToPngBytes(obj.src, obj);
    const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
    const embedded = isJpeg ? await pdfDoc.embedJpg(bytes) : await pdfDoc.embedPng(bytes);
    const pdfY = pageH - obj.y - obj.height;

    page.drawImage(embedded, {
      x: obj.x,
      y: pdfY,
      width: obj.width,
      height: obj.height,
      opacity,
      rotate: obj.rotation ? degrees(-obj.rotation) : undefined,
    });

    if (obj.borderWidth > 0) {
      page.drawRectangle({
        x: obj.x,
        y: pdfY,
        width: obj.width,
        height: obj.height,
        borderColor: toPdfRgb(obj.borderColor),
        borderWidth: obj.borderWidth,
        borderOpacity: opacity,
      });
    }
  } catch {
    // Gracefully skip invalid image data
  }
}

async function drawSignatureObject(
  pdfDoc: PDFDocument,
  page: PDFPage,
  pageH: number,
  obj: SignatureObject,
  opacity: number,
  getFont: (f: string, w: 'normal' | 'bold', s: 'normal' | 'italic', t: string) => Promise<PDFFont>
) {
  try {
    const bytes = await dataUrlToPngBytes(obj.src);
    const embedded = await pdfDoc.embedPng(bytes);
    const pdfY = pageH - obj.y - obj.height;
    page.drawImage(embedded, {
      x: obj.x,
      y: pdfY,
      width: obj.width,
      height: obj.showMetadataStamp ? obj.height * 0.75 : obj.height,
      opacity,
    });
    if (obj.showMetadataStamp) {
      const stampText = `Signed by ${obj.signerName} | ${obj.signedAt.slice(0, 10)}${obj.reason ? ` | ${obj.reason}` : ''}`;
      const font = await getFont('Noto Sans', 'normal', 'normal', stampText);
      page.drawText(stampText, {
        x: obj.x,
        y: pdfY + 2,
        size: 7.5,
        font,
        color: rgb(0.25, 0.3, 0.4),
        opacity,
      });
    }
  } catch {
    // Ignore invalid signature
  }
}

async function drawAnnotationObject(
  pdfDoc: PDFDocument,
  page: PDFPage,
  pageH: number,
  obj: AnnotationObject,
  opacity: number,
  getFont: (f: string, w: 'normal' | 'bold', s: 'normal' | 'italic', t: string) => Promise<PDFFont>
) {
  const pdfY = pageH - obj.y - obj.height;

  if (obj.annotKind === 'highlight') {
    page.drawRectangle({
      x: obj.x,
      y: pdfY,
      width: obj.width,
      height: obj.height,
      color: toPdfRgb(obj.color),
      opacity: Math.min(opacity, 0.35),
    });
    return;
  }

  if (obj.annotKind === 'underline') {
    page.drawLine({
      start: { x: obj.x, y: pdfY + 1 },
      end: { x: obj.x + obj.width, y: pdfY + 1 },
      thickness: 1.8,
      color: toPdfRgb(obj.color),
      opacity,
    });
    return;
  }

  if (obj.annotKind === 'strikethrough') {
    page.drawLine({
      start: { x: obj.x, y: pdfY + obj.height / 2 },
      end: { x: obj.x + obj.width, y: pdfY + obj.height / 2 },
      thickness: 1.6,
      color: toPdfRgb(obj.color),
      opacity,
    });
    return;
  }

  if (obj.annotKind === 'squiggly') {
    const pts: string[] = [];
    const step = 4;
    let up = true;
    for (let x = 0; x <= obj.width; x += step) {
      pts.push(`${x === 0 ? 'M' : 'L'} ${x} ${up ? 0 : 3}`);
      up = !up;
    }
    page.drawSvgPath(pts.join(' '), {
      x: obj.x,
      y: pdfY + 3,
      borderColor: toPdfRgb(obj.color),
      borderWidth: 1.2,
      borderOpacity: opacity,
    });
    return;
  }

  if (obj.annotKind === 'stamp') {
    if (obj.stampImageSrc) {
      const bytes = await dataUrlToPngBytes(obj.stampImageSrc);
      const img = await pdfDoc.embedPng(bytes);
      page.drawImage(img, {
        x: obj.x,
        y: pdfY,
        width: obj.width,
        height: obj.height,
        opacity,
        rotate: obj.rotation ? degrees(-obj.rotation) : undefined,
      });
      return;
    }
    const label = obj.text || obj.stampPreset || 'APPROVED';
    const font = await getFont('Noto Sans', 'bold', 'normal', label);
    page.drawRectangle({
      x: obj.x,
      y: pdfY,
      width: obj.width,
      height: obj.height,
      borderColor: toPdfRgb(obj.color),
      borderWidth: 2.5,
      color: toPdfRgb(obj.color),
      opacity: opacity * 0.12,
      borderOpacity: opacity,
    });
    const sz = Math.max(10, Math.min(20, obj.height * 0.45));
    let w = label.length * sz * 0.55;
    try {
      w = font.widthOfTextAtSize(label, sz);
    } catch {
      // fallback
    }
    page.drawText(label, {
      x: obj.x + (obj.width - w) / 2,
      y: pdfY + obj.height / 2 - sz * 0.35,
      size: sz,
      font,
      color: toPdfRgb(obj.color),
      opacity,
    });
    return;
  }

  // Sticky Note / Callout Comment
  page.drawRectangle({
    x: obj.x,
    y: pdfY,
    width: obj.width,
    height: obj.height,
    color: toPdfRgb(obj.color),
    borderColor: rgb(0.4, 0.35, 0.1),
    borderWidth: 1,
    opacity: Math.min(opacity, 0.94),
  });

  if (obj.text) {
    const font = await getFont('Noto Sans', 'normal', 'normal', obj.text);
    const lines = wrapTextLines(`${obj.author}: ${obj.text}`, font, 9, Math.max(30, obj.width - 10));
    lines.slice(0, 8).forEach((line, idx) => {
      page.drawText(line, {
        x: obj.x + 5,
        y: pageH - obj.y - 13 - idx * 11,
        size: 9,
        font,
        color: rgb(0.1, 0.1, 0.1),
        opacity,
      });
    });
  }
}

async function drawTableObject(
  page: PDFPage,
  pageH: number,
  obj: TableObject,
  opacity: number,
  getFont: (f: string, w: 'normal' | 'bold', s: 'normal' | 'italic', t: string) => Promise<PDFFont>
) {
  const cellW = obj.width / Math.max(1, obj.cols);
  const cellH = obj.height / Math.max(1, obj.rows);

  for (let r = 0; r < obj.rows; r++) {
    for (let c = 0; c < obj.cols; c++) {
      const cell = obj.cells[r]?.[c];
      if (!cell || cell.hidden) continue;
      const spanC = cell.colSpan || 1;
      const spanR = cell.rowSpan || 1;
      const cw = cellW * spanC;
      const ch = cellH * spanR;
      const cx = obj.x + c * cellW;
      const cy = obj.y + r * cellH;
      const pdfY = pageH - cy - ch;

      page.drawRectangle({
        x: cx,
        y: pdfY,
        width: cw,
        height: ch,
        color: cell.bgColor && cell.bgColor !== 'transparent' ? toPdfRgb(cell.bgColor) : undefined,
        borderColor: toPdfRgb(obj.borderColor),
        borderWidth: obj.borderWidth,
        opacity,
      });

      if (cell.text) {
        const font = await getFont(obj.fontFamily, cell.bold ? 'bold' : 'normal', 'normal', cell.text);
        const lines = wrapTextLines(cell.text, font, obj.fontSize, Math.max(12, cw - 8));
        lines.forEach((line, idx) => {
          let tx = cx + 4;
          let lw = line.length * obj.fontSize * 0.5;
          try {
            lw = font.widthOfTextAtSize(line, obj.fontSize);
          } catch {
            // fallback
          }
          if (cell.align === 'center') tx = cx + (cw - lw) / 2;
          else if (cell.align === 'right') tx = cx + cw - 4 - lw;
          const ty = pageH - cy - obj.fontSize - 3 - idx * (obj.fontSize * 1.2);
          if (ty >= pdfY + 1) {
            page.drawText(line, {
              x: tx,
              y: ty,
              size: obj.fontSize,
              font,
              color: toPdfRgb(cell.textColor),
              opacity,
            });
          }
        });
      }
    }
  }
}

function addHyperlinkToPage(pdfDoc: PDFDocument, page: PDFPage, pageH: number, obj: LinkObject) {
  const rect = [obj.x, pageH - obj.y - obj.height, obj.x + obj.width, pageH - obj.y];
  let uri = obj.target.trim();
  if (obj.linkKind === 'email' && !uri.startsWith('mailto:')) {
    uri = `mailto:${uri}`;
  } else if (obj.linkKind === 'url' && !/^https?:\/\//i.test(uri)) {
    uri = `https://${uri}`;
  }

  let annotDict;
  if (obj.linkKind === 'page') {
    const targetPageIdx = Math.max(0, Math.min(pdfDoc.getPageCount() - 1, (parseInt(uri, 10) || 1) - 1));
    const targetPageRef = pdfDoc.getPage(targetPageIdx).ref;
    annotDict = pdfDoc.context.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: rect,
      Border: [0, 0, 0],
      Dest: [targetPageRef, PDFName.of('Fit')],
    });
  } else {
    annotDict = pdfDoc.context.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: rect,
      Border: [0, 0, 0],
      A: {
        Type: 'Action',
        S: 'URI',
        URI: PDFString.of(uri),
      },
    });
  }

  const annotRef = pdfDoc.context.register(annotDict);
  const existingAnnots = page.node.lookup(PDFName.of('Annots'));
  if (existingAnnots && 'push' in existingAnnots && typeof (existingAnnots as any).push === 'function') {
    (existingAnnots as any).push(annotRef);
  } else {
    page.node.set(PDFName.of('Annots'), pdfDoc.context.obj([annotRef]));
  }
}

async function addFormFieldToPage(
  _pdfDoc: PDFDocument,
  form: ReturnType<PDFDocument['getForm']>,
  radioGroups: Map<string, ReturnType<ReturnType<PDFDocument['getForm']>['createRadioGroup']>>,
  page: PDFPage,
  pageH: number,
  obj: FormFieldObject,
  getFont: (f: string, w: 'normal' | 'bold', s: 'normal' | 'italic', t: string) => Promise<PDFFont>
) {
  const fieldName = obj.name || `field_${obj.id}`;
  const pdfY = pageH - obj.y - obj.height;
  const widgetOpts = {
    x: obj.x,
    y: pdfY,
    width: obj.width,
    height: obj.height,
    borderColor: toPdfRgb(obj.borderColor),
    backgroundColor:
      obj.backgroundColor && obj.backgroundColor !== 'transparent'
        ? toPdfRgb(obj.backgroundColor)
        : undefined,
    textColor: toPdfRgb(obj.textColor),
    borderWidth: 1,
  };

  try {
    switch (obj.fieldKind) {
      case 'text':
      case 'multiline':
      case 'date': {
        const tf = form.createTextField(fieldName);
        if (obj.fieldKind === 'multiline') tf.enableMultiline();
        if (obj.maxLength) tf.setMaxLength(obj.maxLength);
        if (obj.value || obj.defaultValue) tf.setText(obj.value || obj.defaultValue);
        if (obj.required) tf.enableRequired();
        if (obj.readOnly) tf.enableReadOnly();
        tf.addToPage(page, widgetOpts);
        break;
      }
      case 'checkbox': {
        const cb = form.createCheckBox(fieldName);
        if (obj.checked) cb.check();
        if (obj.required) cb.enableRequired();
        if (obj.readOnly) cb.enableReadOnly();
        cb.addToPage(page, widgetOpts);
        break;
      }
      case 'radio': {
        const gName = obj.groupName || 'radio_group';
        let rg = radioGroups.get(gName);
        if (!rg) {
          rg = form.createRadioGroup(gName);
          radioGroups.set(gName, rg);
        }
        const optVal = obj.value || obj.name || obj.id;
        rg.addOptionToPage(optVal, page, widgetOpts);
        if (obj.checked) rg.select(optVal);
        break;
      }
      case 'dropdown': {
        const dd = form.createDropdown(fieldName);
        const opts = obj.options && obj.options.length > 0 ? obj.options : ['Option 1', 'Option 2'];
        dd.addOptions(opts);
        if (obj.value && opts.includes(obj.value)) dd.select(obj.value);
        if (obj.required) dd.enableRequired();
        if (obj.readOnly) dd.enableReadOnly();
        dd.addToPage(page, widgetOpts);
        break;
      }
      case 'listbox': {
        const lb = form.createOptionList(fieldName);
        const opts = obj.options && obj.options.length > 0 ? obj.options : ['Item A', 'Item B', 'Item C'];
        lb.addOptions(opts);
        if (obj.value && opts.includes(obj.value)) lb.select(obj.value);
        lb.addToPage(page, widgetOpts);
        break;
      }
      case 'button': {
        const btn = form.createButton(fieldName);
        btn.addToPage(obj.label || 'Submit', page, widgetOpts);
        break;
      }
      case 'signature':
      case 'image': {
        page.drawRectangle({
          x: obj.x,
          y: pdfY,
          width: obj.width,
          height: obj.height,
          borderColor: toPdfRgb(obj.borderColor),
          borderWidth: 1.2,
          borderDashArray: [4, 3],
          color: rgb(0.95, 0.97, 1),
          opacity: 0.6,
        });
        const lbl = obj.fieldKind === 'signature' ? `Sign Here: ${obj.label || fieldName}` : `Image: ${obj.label || fieldName}`;
        const font = await getFont('Noto Sans', 'normal', 'italic', lbl);
        page.drawText(lbl, {
          x: obj.x + 6,
          y: pdfY + obj.height / 2 - 4,
          size: 9,
          font,
          color: rgb(0.3, 0.4, 0.6),
        });
        break;
      }
    }
  } catch {
    // Handle duplicate field names safely
  }
}

async function drawMeasurementObject(
  page: PDFPage,
  pageH: number,
  obj: MeasurementObject,
  opacity: number,
  getFont: (f: string, w: 'normal' | 'bold', s: 'normal' | 'italic', t: string) => Promise<PDFFont>
) {
  const dx = obj.x2 - obj.x1;
  const dy = obj.y2 - obj.y1;
  const distPt = Math.hypot(dx, dy);
  const label = formatMeasurement(distPt, obj.unit);
  page.drawLine({
    start: { x: obj.x1, y: pageH - obj.y1 },
    end: { x: obj.x2, y: pageH - obj.y2 },
    thickness: 1.5,
    color: toPdfRgb(obj.color),
    opacity,
  });
  const font = await getFont('Noto Sans', 'bold', 'normal', label);
  page.drawText(label, {
    x: (obj.x1 + obj.x2) / 2 + 4,
    y: pageH - (obj.y1 + obj.y2) / 2 + 4,
    size: 9,
    font,
    color: toPdfRgb(obj.color),
    opacity,
  });
}

export function formatMeasurement(pt: number, unit: 'pt' | 'mm' | 'cm' | 'in'): string {
  switch (unit) {
    case 'mm':
      return `${((pt / 72) * 25.4).toFixed(1)} mm`;
    case 'cm':
      return `${((pt / 72) * 2.54).toFixed(2)} cm`;
    case 'in':
      return `${(pt / 72).toFixed(2)} in`;
    default:
      return `${pt.toFixed(1)} pt`;
  }
}
