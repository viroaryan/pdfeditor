import * as mupdf from 'mupdf';
import type {
  AttachmentItem,
  BookmarkItem,
  ColorMode,
  ExtractedTextBlock,
  LayerItem,
  PageMeta,
  PdfInspectionReport,
  PdfMetadata,
  PdfPermissions,
  SearchMatch,
  SecurityOptions,
} from '../types/pdf';
import { mapPdfFontNameToFamily } from './fontManager';

export interface OpenedPdfInfo {
  pageCount: number;
  pages: PageMeta[];
  metadata: PdfMetadata;
  permissions: PdfPermissions;
  bookmarks: BookmarkItem[];
  attachments: AttachmentItem[];
  ocgLayers: LayerItem[];
  wasRepaired: boolean;
  isEncrypted: boolean;
  needsPassword: boolean;
}

export interface RenderedPageBitmap {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  pngBytes: Uint8Array;
}

export interface ExtractedEmbeddedImage {
  id: string;
  pageIndex: number;
  bbox: [number, number, number, number];
  width: number;
  height: number;
  dataUrl: string;
}

function rgbColorToHex(color: number[] | undefined): string {
  if (!color || color.length === 0) return '#000000';
  if (color.length === 1) {
    const g = Math.max(0, Math.min(255, Math.round(color[0] * 255)));
    return `#${g.toString(16).padStart(2, '0').repeat(3)}`;
  }
  const r = Math.max(0, Math.min(255, Math.round((color[0] ?? 0) * 255)));
  const g = Math.max(0, Math.min(255, Math.round((color[1] ?? 0) * 255)));
  const b = Math.max(0, Math.min(255, Math.round((color[2] ?? 0) * 255)));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

export function hexToRgbArray(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return [0, 0, 0];
  return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
}

function uid(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

function mapOutlineItems(items: any[] | null | undefined, doc: mupdf.Document): BookmarkItem[] {
  if (!items || !Array.isArray(items)) return [];
  return items.map((item) => {
    let pageIndex = 0;
    if (typeof item.page === 'number' && item.page >= 0) {
      pageIndex = item.page;
    } else if (item.uri) {
      try {
        const resolved = doc.resolveLink(item.uri);
        if (typeof resolved === 'number' && resolved >= 0) pageIndex = resolved;
      } catch {
        pageIndex = 0;
      }
    }
    return {
      id: uid('bm'),
      title: item.title || 'Untitled Bookmark',
      pageIndex,
      uri: item.uri,
      open: Boolean(item.open ?? true),
      children: mapOutlineItems(item.down, doc),
    };
  });
}

export function openDocumentWithAuth(
  bytes: Uint8Array,
  password?: string
): { doc: mupdf.Document; pdf: mupdf.PDFDocument | null; needsPassword: boolean } {
  const doc = mupdf.Document.openDocument(bytes, 'application/pdf');
  let needsPassword = doc.needsPassword();
  if (needsPassword && password) {
    const ok = doc.authenticatePassword(password);
    if (ok > 0) needsPassword = false;
  }
  const pdf = doc.asPDF();
  return { doc, pdf, needsPassword };
}

export function inspectOpenedPdf(bytes: Uint8Array, password?: string): OpenedPdfInfo {
  const { doc, pdf, needsPassword } = openDocumentWithAuth(bytes, password);
  try {
    if (needsPassword) {
      return {
        pageCount: 0,
        pages: [],
        metadata: {
          title: '',
          author: '',
          subject: '',
          keywords: '',
          creator: '',
          producer: '',
          language: 'en',
        },
        permissions: {
          print: false,
          copy: false,
          edit: false,
          annotate: false,
          form: false,
          accessibility: false,
          assemble: false,
        },
        bookmarks: [],
        attachments: [],
        ocgLayers: [],
        wasRepaired: false,
        isEncrypted: true,
        needsPassword: true,
      };
    }

    const pageCount = doc.countPages();
    const pages: PageMeta[] = [];
    for (let i = 0; i < pageCount; i++) {
      const page = doc.loadPage(i);
      const bounds = page.getBounds();
      let label = String(i + 1);
      try {
        const lbl = page.getLabel();
        if (lbl) label = lbl;
      } catch {
        // default numeric
      }
      pages.push({
        index: i,
        width: Math.max(1, bounds[2] - bounds[0]),
        height: Math.max(1, bounds[3] - bounds[1]),
        rotation: 0,
        label,
      });
    }

    const metadata: PdfMetadata = {
      title: doc.getMetaData(mupdf.Document.META_INFO_TITLE) || '',
      author: doc.getMetaData(mupdf.Document.META_INFO_AUTHOR) || '',
      subject: doc.getMetaData(mupdf.Document.META_INFO_SUBJECT) || '',
      keywords: doc.getMetaData(mupdf.Document.META_INFO_KEYWORDS) || '',
      creator: doc.getMetaData(mupdf.Document.META_INFO_CREATOR) || '',
      producer: doc.getMetaData(mupdf.Document.META_INFO_PRODUCER) || '',
      language: pdf?.getLanguage() || 'en',
      creationDate: doc.getMetaData(mupdf.Document.META_INFO_CREATIONDATE) || '',
      modDate: doc.getMetaData(mupdf.Document.META_INFO_MODIFICATIONDATE) || '',
    };

    const permissions: PdfPermissions = {
      print: doc.hasPermission('print'),
      copy: doc.hasPermission('copy'),
      edit: doc.hasPermission('edit'),
      annotate: doc.hasPermission('annotate'),
      form: doc.hasPermission('form'),
      accessibility: doc.hasPermission('accessibility'),
      assemble: doc.hasPermission('assemble'),
    };

    const outline = doc.loadOutline();
    const bookmarks = mapOutlineItems(outline, doc);

    const attachments: AttachmentItem[] = [];
    const ocgLayers: LayerItem[] = [];

    if (pdf) {
      try {
        const ef = pdf.getEmbeddedFiles();
        for (const [key, ref] of Object.entries(ef || {})) {
          try {
            const params = pdf.getFilespecParams(ref);
            const buf = pdf.getEmbeddedFileContents(ref);
            const data = buf ? buf.asUint8Array().slice() : undefined;
            attachments.push({
              id: uid('att'),
              filename: params.filename || key,
              mimeType: params.mimetype || 'application/octet-stream',
              size: data?.length ?? 0,
              data,
              createdAt: params.creationDate?.toISOString?.() || undefined,
            });
          } catch {
            // Skip malformed filespec
          }
        }
      } catch {
        // No embedded files
      }

      try {
        const layerCount = pdf.countLayers();
        for (let i = 0; i < layerCount; i++) {
          ocgLayers.push({
            id: `ocg-${i}`,
            name: pdf.getLayerName(i) || `PDF Layer ${i + 1}`,
            visible: pdf.isLayerVisible(i),
            locked: false,
            opacity: 1,
            isPdfOcg: true,
            ocgIndex: i,
          });
        }
      } catch {
        // No OCG layers
      }
    }

    const encMeta = doc.getMetaData(mupdf.Document.META_ENCRYPTION) || '';
    const isEncrypted = encMeta.length > 0 && encMeta.toLowerCase() !== 'none';

    return {
      pageCount,
      pages,
      metadata,
      permissions,
      bookmarks,
      attachments,
      ocgLayers,
      wasRepaired: pdf ? pdf.wasRepaired() : false,
      isEncrypted,
      needsPassword: false,
    };
  } finally {
    doc.destroy();
  }
}

export function renderPagePixmap(
  bytes: Uint8Array,
  pageIndex: number,
  scale = 1.5,
  colorMode: ColorMode = 'normal',
  hiddenOcgIndices: number[] = []
): RenderedPageBitmap {
  const doc = mupdf.Document.openDocument(bytes, 'application/pdf');
  try {
    const pdf = doc.asPDF();
    if (pdf && hiddenOcgIndices.length > 0) {
      const total = pdf.countLayers();
      for (let i = 0; i < total; i++) {
        pdf.setLayerVisible(i, !hiddenOcgIndices.includes(i));
      }
    }
    const page = doc.loadPage(pageIndex);
    const matrix = mupdf.Matrix.scale(scale, scale);
    // alpha = false renders onto opaque white PDF paper (fixes black margins in JPG/thumbnails & Night/Sepia)
    const pix = page.toPixmap(matrix, mupdf.ColorSpace.DeviceRGB, false, true);
    try {
      if (colorMode === 'night') {
        pix.invertLuminance();
      } else if (colorMode === 'sepia') {
        pix.tint([0.18, 0.12, 0.06], [0.96, 0.91, 0.8]);
      }
      const width = pix.getWidth();
      const height = pix.getHeight();
      const src = pix.getPixels();
      const n = pix.getNumberOfComponents();
      const rgba = new Uint8ClampedArray(width * height * 4);
      if (n === 4) {
        rgba.set(src);
      } else {
        for (let s = 0, d = 0; d < rgba.length; s += n, d += 4) {
          rgba[d] = src[s];
          rgba[d + 1] = src[s + 1];
          rgba[d + 2] = src[s + 2];
          rgba[d + 3] = 255;
        }
      }
      const pngBytes = pix.asPNG().slice();
      return { width, height, rgba, pngBytes };
    } finally {
      pix.destroy();
    }
  } finally {
    doc.destroy();
  }
}

export function renderPageToBlobUrl(
  bytes: Uint8Array,
  pageIndex: number,
  scale = 1.5,
  colorMode: ColorMode = 'normal',
  hiddenOcgIndices: number[] = []
): { url: string; width: number; height: number } {
  const bmp = renderPagePixmap(bytes, pageIndex, scale, colorMode, hiddenOcgIndices);
  const blob = new Blob([bmp.pngBytes as BlobPart], { type: 'image/png' });
  return {
    url: URL.createObjectURL(blob),
    width: bmp.width,
    height: bmp.height,
  };
}

export function extractPageTextBlocks(bytes: Uint8Array, pageIndex: number): ExtractedTextBlock[] {
  const doc = mupdf.Document.openDocument(bytes, 'application/pdf');
  try {
    const page = doc.loadPage(pageIndex);
    const stext = page.toStructuredText('preserve-whitespace');
    try {
      const blocks: ExtractedTextBlock[] = [];
      let currentLineChars: Array<{
        c: string;
        fontName: string;
        isBold: boolean;
        isItalic: boolean;
        size: number;
        color: string;
        quad: number[];
        bidi: number;
      }> = [];
      let currentLineBbox: [number, number, number, number] = [0, 0, 0, 0];

      stext.walk({
        beginLine(bbox) {
          currentLineChars = [];
          currentLineBbox = [bbox[0], bbox[1], bbox[2], bbox[3]];
        },
        onChar(c, _origin, font, size, quad, color, bidi) {
          currentLineChars.push({
            c,
            fontName: font.getName(),
            isBold: font.isBold(),
            isItalic: font.isItalic(),
            size,
            color: rgbColorToHex(color),
            quad,
            bidi,
          });
        },
        endLine() {
          const text = currentLineChars.map((ch) => ch.c).join('');
          if (!text.trim()) return;

          // Compute dominant font/size/color from non-whitespace chars
          const visible = currentLineChars.filter((ch) => ch.c.trim().length > 0);
          const sample = visible[0] || currentLineChars[0];
          if (!sample) return;

          const mapped = mapPdfFontNameToFamily(sample.fontName);
          const fontWeight = sample.isBold ? 'bold' : mapped.weight;
          const fontStyle = sample.isItalic ? 'italic' : mapped.style;
          const avgSize =
            visible.reduce((sum, ch) => sum + ch.size, 0) / Math.max(1, visible.length);

          // Exact bounding box from line bbox
          const x = currentLineBbox[0];
          const y = currentLineBbox[1];
          const w = Math.max(8, currentLineBbox[2] - currentLineBbox[0]);
          const h = Math.max(avgSize, currentLineBbox[3] - currentLineBbox[1]);

          const isRtl = visible.some((ch) => (ch.bidi & 1) === 1);

          blocks.push({
            id: `etxt-${pageIndex}-${blocks.length}`,
            pageIndex,
            originalText: text,
            text,
            originalBbox: [x, y, w, h],
            x,
            y,
            width: w,
            height: h,
            fontName: sample.fontName,
            fontFamily: mapped.family,
            fontSize: Math.round(avgSize * 10) / 10,
            fontWeight,
            fontStyle,
            color: sample.color,
            backgroundColor: 'transparent',
            underline: false,
            strikethrough: false,
            superscript: false,
            subscript: false,
            textAlign: 'left',
            lineHeight: 1.25,
            letterSpacing: 0,
            paragraphSpacing: 4,
            indent: 0,
            rotation: 0,
            opacity: 1,
            direction: isRtl ? 'rtl' : 'ltr',
            modified: false,
            deleted: false,
          });
        },
      });

      return blocks;
    } finally {
      stext.destroy();
    }
  } finally {
    doc.destroy();
  }
}

export function extractFullDocumentText(bytes: Uint8Array): Array<{ pageIndex: number; text: string }> {
  const doc = mupdf.Document.openDocument(bytes, 'application/pdf');
  try {
    const count = doc.countPages();
    const pages: Array<{ pageIndex: number; text: string }> = [];
    for (let i = 0; i < count; i++) {
      const page = doc.loadPage(i);
      const stext = page.toStructuredText('preserve-whitespace');
      pages.push({ pageIndex: i, text: stext.asText() });
      stext.destroy();
    }
    return pages;
  } finally {
    doc.destroy();
  }
}

export function extractEmbeddedImagesFromPage(
  bytes: Uint8Array,
  pageIndex: number
): ExtractedEmbeddedImage[] {
  const doc = mupdf.Document.openDocument(bytes, 'application/pdf');
  try {
    const page = doc.loadPage(pageIndex);
    const stext = page.toStructuredText('preserve-images');
    const images: ExtractedEmbeddedImage[] = [];
    try {
      stext.walk({
        onImageBlock(bbox, _transform, image) {
          try {
            const pix = image.toPixmap();
            const rgbPix =
              pix.getColorSpace()?.isRGB()
                ? pix
                : pix.convertToColorSpace(mupdf.ColorSpace.DeviceRGB, true);
            const png = rgbPix.asPNG();
            let binary = '';
            for (let i = 0; i < png.length; i++) binary += String.fromCharCode(png[i]);
            const dataUrl = `data:image/png;base64,${btoa(binary)}`;
            images.push({
              id: uid('img-ext'),
              pageIndex,
              bbox: [bbox[0], bbox[1], bbox[2] - bbox[0], bbox[3] - bbox[1]],
              width: image.getWidth(),
              height: image.getHeight(),
              dataUrl,
            });
            if (rgbPix !== pix) rgbPix.destroy();
            pix.destroy();
          } catch {
            // Skip unsupported image mask
          }
        },
      });
    } finally {
      stext.destroy();
    }
    return images;
  } finally {
    doc.destroy();
  }
}

function quadToBbox(quad: number[]): [number, number, number, number] {
  const xs = [quad[0], quad[2], quad[4], quad[6]];
  const ys = [quad[1], quad[3], quad[5], quad[7]];
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return [minX, minY, Math.max(4, maxX - minX), Math.max(4, maxY - minY)];
}

/**
 * Finds exact glyph-accurate bounding boxes on a page for a list of matched substrings
 * using MuPDF's native `page.search()` engine (zero monospace approximation drift!).
 */
export function findExactStringRectsOnPage(
  bytes: Uint8Array,
  pageIndex: number,
  needles: Array<{ label: string; text: string }>
): Array<{ label: string; text: string; bbox: [number, number, number, number] }> {
  const doc = mupdf.Document.openDocument(bytes, 'application/pdf');
  try {
    const page = doc.loadPage(pageIndex);
    const out: Array<{ label: string; text: string; bbox: [number, number, number, number] }> = [];
    const seen = new Set<string>();

    for (const item of needles) {
      const needle = item.text.trim();
      if (!needle) continue;
      try {
        const hits = page.search(needle, '');
        for (const quadList of hits) {
          for (const q of quadList) {
            const bbox = quadToBbox(q);
            const key = `${Math.round(bbox[0])},${Math.round(bbox[1])},${Math.round(bbox[2])}`;
            if (seen.has(key)) continue;
            seen.add(key);
            out.push({ label: item.label, text: needle, bbox });
          }
        }
      } catch {
        // Fallback ignored for malformed needle
      }
    }
    return out;
  } finally {
    doc.destroy();
  }
}

export function searchDocument(
  bytes: Uint8Array,
  query: string,
  options: { caseSensitive?: boolean; wholeWord?: boolean; regex?: boolean; pageIndex?: number }
): SearchMatch[] {
  if (!query.trim()) return [];
  const doc = mupdf.Document.openDocument(bytes, 'application/pdf');
  try {
    const matches: SearchMatch[] = [];
    const total = doc.countPages();
    const startPage = options.pageIndex !== undefined ? options.pageIndex : 0;
    const endPage = options.pageIndex !== undefined ? options.pageIndex + 1 : total;

    let matcher: RegExp;
    try {
      const pattern = options.regex
        ? query
        : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const wrapped = options.wholeWord ? `\\b${pattern}\\b` : pattern;
      matcher = new RegExp(wrapped, options.caseSensitive ? 'g' : 'gi');
    } catch {
      return [];
    }

    for (let p = startPage; p < endPage; p++) {
      const page = doc.loadPage(p);
      const blocks = extractPageTextBlocks(bytes, p);
      for (const blk of blocks) {
        matcher.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = matcher.exec(blk.text)) !== null) {
          if (m[0].length === 0) {
            matcher.lastIndex++;
            continue;
          }
          // Try MuPDF exact glyph search first for pixel-accurate bbox!
          let exactBbox: [number, number, number, number] | null = null;
          try {
            const hits = page.search(m[0], '');
            for (const qList of hits) {
              for (const q of qList) {
                const bb = quadToBbox(q);
                // Must vertically overlap the current text block line
                if (Math.abs(bb[1] - blk.y) < blk.height * 1.2) {
                  exactBbox = bb;
                  break;
                }
              }
              if (exactBbox) break;
            }
          } catch {
            exactBbox = null;
          }

          if (!exactBbox) {
            const fracStart = m.index / Math.max(1, blk.text.length);
            const fracLen = m[0].length / Math.max(1, blk.text.length);
            exactBbox = [
              blk.x + blk.width * fracStart,
              blk.y,
              Math.max(12, blk.width * fracLen),
              blk.height,
            ];
          }

          matches.push({
            id: uid('srch'),
            pageIndex: p,
            snippet: blk.text.trim(),
            matchText: m[0],
            bbox: exactBbox,
            blockId: blk.id,
          });
        }
      }
    }
    return matches;
  } finally {
    doc.destroy();
  }
}

export interface PageRedactionSpec {
  rect: [number, number, number, number]; // [x0, y0, x1, y1] top-left PDF coordinates
  fillColor?: [number, number, number]; // if omitted, black
}

/**
 * Core true PDF content-stream mutation engine:
 * 1) Permanently strips deleted/modified original text regions WITHOUT painting opaque rectangles
 *    (preserving underlying colored backgrounds, tables, gradients, and images!).
 * 2) Permanently applies security redactions (destroying text + image pixels + covered line art).
 */
export function applyTrueContentStreamMutations(
  bytes: Uint8Array,
  textDeletionsByPage: Map<number, Array<[number, number, number, number]>>,
  permanentRedactionsByPage: Map<number, PageRedactionSpec[]>
): Uint8Array {
  if (textDeletionsByPage.size === 0 && permanentRedactionsByPage.size === 0) {
    return bytes;
  }

  const doc = mupdf.Document.openDocument(bytes, 'application/pdf');
  try {
    const pdf = doc.asPDF();
    if (!pdf) return bytes;

    // Step 1: True fill-less content-stream text deletion (preserves background & images!)
    for (const [pageIdx, rects] of textDeletionsByPage.entries()) {
      if (rects.length === 0 || pageIdx < 0 || pageIdx >= pdf.countPages()) continue;
      const page = pdf.loadPage(pageIdx) as mupdf.PDFPage;
      for (const rect of rects) {
        const annot = page.createAnnotation('Redact');
        // Inset slightly vertically (0.8pt) so tightly stacked lines above/below are never accidentally clipped
        const vInset = Math.min(1.2, Math.max(0.4, (rect[3] - rect[1]) * 0.12));
        annot.setRect([rect[0] - 0.4, rect[1] + vInset, rect[2] + 0.4, rect[3] - vInset]);
      }
      page.applyRedactions(
        false,
        mupdf.PDFPage.REDACT_IMAGE_NONE,
        mupdf.PDFPage.REDACT_LINE_ART_NONE,
        mupdf.PDFPage.REDACT_TEXT_REMOVE
      );
    }

    // Step 2: True permanent security redaction (strips text + image pixels + covered vectors)
    for (const [pageIdx, specs] of permanentRedactionsByPage.entries()) {
      if (specs.length === 0 || pageIdx < 0 || pageIdx >= pdf.countPages()) continue;
      const page = pdf.loadPage(pageIdx) as mupdf.PDFPage;
      for (const spec of specs) {
        const annot = page.createAnnotation('Redact');
        annot.setRect(spec.rect);
        if (spec.fillColor) {
          annot.setColor(spec.fillColor);
        }
      }
      page.applyRedactions(
        true,
        mupdf.PDFPage.REDACT_IMAGE_PIXELS,
        mupdf.PDFPage.REDACT_LINE_ART_REMOVE_IF_COVERED,
        mupdf.PDFPage.REDACT_TEXT_REMOVE
      );
    }

    return pdf.saveToBuffer('garbage=4,compress').asUint8Array().slice();
  } finally {
    doc.destroy();
  }
}

export function detectContentBounds(
  bytes: Uint8Array,
  pageIndex: number,
  whiteThreshold = 248
): [number, number, number, number] {
  const bmp = renderPagePixmap(bytes, pageIndex, 1, 'normal');
  const { width, height, rgba } = bmp;
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      if (r < whiteThreshold || g < whiteThreshold || b < whiteThreshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX <= minX || maxY <= minY) {
    return [0, 0, width, height];
  }

  const pad = 12;
  return [
    Math.max(0, minX - pad),
    Math.max(0, minY - pad),
    Math.min(width, maxX + pad) - Math.max(0, minX - pad),
    Math.min(height, maxY + pad) - Math.max(0, minY - pad),
  ];
}

export function applySecurityAndOptimization(
  bytes: Uint8Array,
  options: SecurityOptions,
  metadata?: PdfMetadata,
  bookmarks?: BookmarkItem[],
  attachments?: AttachmentItem[]
): Uint8Array {
  const doc = mupdf.Document.openDocument(bytes, 'application/pdf');
  try {
    const pdf = doc.asPDF();
    if (!pdf) return bytes;

    // Metadata sync or sanitization
    if (options.sanitizeMetadata) {
      pdf.setMetaData(mupdf.Document.META_INFO_TITLE, '');
      pdf.setMetaData(mupdf.Document.META_INFO_AUTHOR, '');
      pdf.setMetaData(mupdf.Document.META_INFO_SUBJECT, '');
      pdf.setMetaData(mupdf.Document.META_INFO_KEYWORDS, '');
      pdf.setMetaData(mupdf.Document.META_INFO_CREATOR, '');
      pdf.setMetaData(mupdf.Document.META_INFO_PRODUCER, '');
      try {
        const trailer = pdf.getTrailer();
        const root = trailer.get('Root');
        if (root && !root.isNull()) {
          root.delete('Metadata');
        }
      } catch {
        // Ignore
      }
    } else if (metadata) {
      if (metadata.title) pdf.setMetaData(mupdf.Document.META_INFO_TITLE, metadata.title);
      if (metadata.author) pdf.setMetaData(mupdf.Document.META_INFO_AUTHOR, metadata.author);
      if (metadata.subject) pdf.setMetaData(mupdf.Document.META_INFO_SUBJECT, metadata.subject);
      if (metadata.keywords) pdf.setMetaData(mupdf.Document.META_INFO_KEYWORDS, metadata.keywords);
      if (metadata.creator) pdf.setMetaData(mupdf.Document.META_INFO_CREATOR, metadata.creator);
      if (metadata.language) {
        try {
          pdf.setLanguage(metadata.language);
        } catch {
          // Ignore
        }
      }
    }

    // Remove JavaScript actions from catalog & pages
    if (options.removeJavaScript) {
      try {
        const root = pdf.getTrailer().get('Root');
        if (root && !root.isNull()) {
          root.delete('OpenAction');
          root.delete('AA');
          const names = root.get('Names');
          if (names && !names.isNull()) {
            names.delete('JavaScript');
          }
        }
      } catch {
        // Ignore
      }
    }

    // Attachments sync or strip
    if (options.removeAttachments) {
      try {
        const existing = pdf.getEmbeddedFiles();
        for (const key of Object.keys(existing || {})) {
          pdf.deleteEmbeddedFile(key);
        }
      } catch {
        // Ignore
      }
    } else if (attachments && attachments.length > 0) {
      for (const att of attachments) {
        if (att.data) {
          try {
            const now = new Date();
            const fsRef = pdf.addEmbeddedFile(att.filename, att.mimeType, att.data, now, now);
            pdf.insertEmbeddedFile(att.filename, fsRef);
          } catch {
            // Ignore duplicate
          }
        }
      }
    }

    // Bookmarks sync
    if (bookmarks && bookmarks.length > 0) {
      try {
        const iter = pdf.outlineIterator();
        // Clear existing outline items
        while (iter.item() !== null) {
          iter.delete();
        }
        const insertTree = (items: BookmarkItem[]) => {
          for (const bm of items) {
            const uri = bm.uri || `#page=${bm.pageIndex + 1}`;
            iter.insert({
              title: bm.title,
              uri,
              open: bm.open,
              page: bm.pageIndex,
            });
            if (bm.children && bm.children.length > 0) {
              iter.down();
              insertTree(bm.children);
              iter.up();
            }
            iter.next();
          }
        };
        insertTree(bookmarks);
      } catch {
        // Ignore outline write failure
      }
    }

    // Flatten annotations and/or forms
    if (options.flattenAnnotations || options.flattenForms) {
      pdf.bake(options.flattenAnnotations, options.flattenForms);
    }

    const saveOpts: string[] = ['garbage=4'];
    if (options.compress) saveOpts.push('compress', 'compress-images', 'compress-fonts');
    if (options.sanitizeMetadata) saveOpts.push('sanitize', 'clean');
    if (options.linearize) saveOpts.push('clean', 'compress');

    if (options.encryptAes256 && (options.userPassword || options.ownerPassword)) {
      saveOpts.push('encrypt=aes-256');
      if (options.userPassword) saveOpts.push(`user-password=${options.userPassword}`);
      if (options.ownerPassword) saveOpts.push(`owner-password=${options.ownerPassword}`);
      let permMask = 0;
      if (options.allowPrint) permMask |= mupdf.Document.PERMISSION.print | mupdf.Document.PERMISSION['print-hq'];
      if (options.allowCopy) permMask |= mupdf.Document.PERMISSION.copy;
      if (options.allowEdit) permMask |= mupdf.Document.PERMISSION.edit;
      if (options.allowAnnotate) permMask |= mupdf.Document.PERMISSION.annotate;
      if (options.allowForm) permMask |= mupdf.Document.PERMISSION.form;
      permMask |= mupdf.Document.PERMISSION.accessibility;
      saveOpts.push(`permissions=${permMask}`);
    }

    return pdf.saveToBuffer(saveOpts.join(',')).asUint8Array().slice();
  } finally {
    doc.destroy();
  }
}

export function repairPdfBytes(bytes: Uint8Array): { bytes: Uint8Array; wasRepaired: boolean } {
  const doc = mupdf.Document.openDocument(bytes, 'application/pdf');
  try {
    const pdf = doc.asPDF();
    if (!pdf) return { bytes, wasRepaired: false };
    const repaired = pdf.wasRepaired();
    const out = pdf.saveToBuffer('garbage=4,clean,compress').asUint8Array().slice();
    return { bytes: out, wasRepaired: repaired };
  } finally {
    doc.destroy();
  }
}

export function exportPageToVectorSvg(bytes: Uint8Array, pageIndex: number): string {
  const doc = mupdf.Document.openDocument(bytes, 'application/pdf');
  try {
    const page = doc.loadPage(pageIndex);
    const buf = new mupdf.Buffer();
    const writer = new mupdf.DocumentWriter(buf, 'svg', 'text=text');
    const dev = writer.beginPage(page.getBounds());
    page.run(dev, mupdf.Matrix.identity);
    writer.endPage();
    writer.close();
    const svg = buf.asString();
    buf.destroy();
    return svg;
  } finally {
    doc.destroy();
  }
}

export interface ExtractedFormWidget {
  name: string;
  label: string;
  fieldKind: 'text' | 'multiline' | 'checkbox' | 'radio' | 'dropdown' | 'listbox' | 'button';
  rect: [number, number, number, number]; // [x, y, w, h]
  value: string;
  options: string[];
  readOnly: boolean;
  maxLength?: number;
}

export function extractExistingFormWidgets(bytes: Uint8Array, pageIndex: number): ExtractedFormWidget[] {
  const doc = mupdf.Document.openDocument(bytes, 'application/pdf');
  try {
    const pdf = doc.asPDF();
    if (!pdf) return [];
    const page = pdf.loadPage(pageIndex) as mupdf.PDFPage;
    const widgets = page.getWidgets() || [];
    const out: ExtractedFormWidget[] = [];
    for (const w of widgets) {
      try {
        const r = w.getRect();
        const kind: ExtractedFormWidget['fieldKind'] = w.isCheckbox()
          ? 'checkbox'
          : w.isRadioButton()
          ? 'radio'
          : w.isPushButton()
          ? 'button'
          : w.isComboBox()
          ? 'dropdown'
          : w.isListBox()
          ? 'listbox'
          : w.isMultiline()
          ? 'multiline'
          : 'text';
        out.push({
          name: w.getName() || `field_${out.length + 1}`,
          label: w.getLabel() || w.getName() || `Field ${out.length + 1}`,
          fieldKind: kind,
          rect: [r[0], r[1], Math.max(14, r[2] - r[0]), Math.max(14, r[3] - r[1])],
          value: w.getValue() || '',
          options: w.isChoice() ? w.getOptions() || [] : [],
          readOnly: w.isReadOnly(),
          maxLength: w.getMaxLen() > 0 ? w.getMaxLen() : undefined,
        });
      } catch {
        // Skip unsupported widget
      }
    }
    return out;
  } finally {
    doc.destroy();
  }
}

export interface ExtractedPageLink {
  bbox: [number, number, number, number];
  uri: string;
  isExternal: boolean;
  targetPage?: number;
}

export function extractPageLinks(bytes: Uint8Array, pageIndex: number): ExtractedPageLink[] {
  const doc = mupdf.Document.openDocument(bytes, 'application/pdf');
  try {
    const page = doc.loadPage(pageIndex);
    const links = page.getLinks() || [];
    return links.map((l) => {
      const b = l.getBounds();
      const uri = l.getURI() || '';
      const isExt = l.isExternal();
      let targetPage: number | undefined;
      if (!isExt) {
        try {
          const p = doc.resolveLink(l);
          if (typeof p === 'number' && p >= 0) targetPage = p;
        } catch {
          // Ignore
        }
      }
      return {
        bbox: [b[0], b[1], Math.max(8, b[2] - b[0]), Math.max(8, b[3] - b[1])],
        uri,
        isExternal: isExt,
        targetPage,
      };
    });
  } finally {
    doc.destroy();
  }
}

export function unlockPdfWithPassword(bytes: Uint8Array, password: string): Uint8Array | null {
  const doc = mupdf.Document.openDocument(bytes, 'application/pdf');
  try {
    if (doc.needsPassword()) {
      const ok = doc.authenticatePassword(password);
      if (ok <= 0) return null;
    }
    const pdf = doc.asPDF();
    if (!pdf) return null;
    return pdf.saveToBuffer('encrypt=none,garbage=4,compress').asUint8Array().slice();
  } finally {
    doc.destroy();
  }
}

export function compressPdfWithLevel(
  bytes: Uint8Array,
  level: 'low' | 'balanced' | 'maximum'
): Uint8Array {
  const doc = mupdf.Document.openDocument(bytes, 'application/pdf');
  try {
    const pdf = doc.asPDF();
    if (!pdf) return bytes;

    if (level === 'low') {
      return pdf.saveToBuffer('garbage=3,compress,clean').asUint8Array().slice();
    }
    if (level === 'balanced') {
      try {
        pdf.subsetFonts();
      } catch {
        // Ignore if subset unsupported on legacy font
      }
      return pdf
        .saveToBuffer('garbage=4,compress,compress-images,compress-fonts,clean')
        .asUint8Array()
        .slice();
    }

    // Maximum compression: rebuild pages with compact JPEG streams if raster-heavy,
    // keeping smaller of MuPDF aggressive stream compression vs rasterized compact PDF
    try {
      pdf.subsetFonts();
    } catch {
      // Ignore
    }
    const structural = pdf
      .saveToBuffer('garbage=4,compress,compress-images,compress-fonts,clean,sanitize')
      .asUint8Array()
      .slice();

    // Also try JPEG-compressed page rebuild for scanned/heavy PDFs and return whichever is smaller!
    const count = pdf.countPages();
    if (count <= 30) {
      const outDoc = new mupdf.PDFDocument();
      try {
        for (let i = 0; i < count; i++) {
          const pg = pdf.loadPage(i);
          const bounds = pg.getBounds();
          const w = bounds[2] - bounds[0];
          const h = bounds[3] - bounds[1];
          const pix = pg.toPixmap(mupdf.Matrix.scale(1.15, 1.15), mupdf.ColorSpace.DeviceRGB, false, true);
          const jpgBytes = pix.asJPEG(62);
          pix.destroy();
          const img = new mupdf.Image(jpgBytes);
          const imgRef = outDoc.addImage(img);
          const resources = outDoc.newDictionary();
          const xobj = outDoc.newDictionary();
          xobj.put('Im0', imgRef);
          resources.put('XObject', xobj);
          const stream = `q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} 0 0 cm /Im0 Do Q`;
          const pageObj = outDoc.addPage([0, 0, w, h], 0, resources, stream);
          outDoc.insertPage(-1, pageObj);
          img.destroy();
        }
        const compact = outDoc.saveToBuffer('garbage=4,compress').asUint8Array().slice();
        if (compact.length < structural.length) {
          return compact;
        }
      } finally {
        outDoc.destroy();
      }
    }
    return structural;
  } finally {
    doc.destroy();
  }
}

export async function computeDocumentSha256(bytes: Uint8Array): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const hashBuf = await crypto.subtle.digest('SHA-256', bytes.slice().buffer);
    return Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  const nodeCrypto = await import('node:crypto');
  return nodeCrypto.createHash('sha256').update(bytes).digest('hex');
}

export function inspectPdfInternals(bytes: Uint8Array, pageIndex: number): PdfInspectionReport {
  const doc = mupdf.Document.openDocument(bytes, 'application/pdf');
  try {
    const pdf = doc.asPDF();
    const pageCount = doc.countPages();
    const safePage = Math.max(0, Math.min(pageIndex, pageCount - 1));
    const page = (pdf ? pdf.loadPage(safePage) : doc.loadPage(safePage)) as mupdf.PDFPage;

    let pdfVersion = '1.7';
    let objectCount = 0;
    let isTagged = false;
    let hasJavaScript = false;
    let contentStreamPreview = '';
    let trailerSummary = '';
    const fontsOnPage: Array<{ name: string; embedded: boolean; type: string }> = [];

    if (pdf) {
      const ver = pdf.getVersion();
      pdfVersion = `${Math.floor(ver / 10)}.${ver % 10}`;
      objectCount = pdf.countObjects();

      try {
        const trailer = pdf.getTrailer();
        trailerSummary = trailer.toString(false, true).slice(0, 1000);
        const root = trailer.get('Root');
        if (root && !root.isNull()) {
          const structTree = root.get('StructTreeRoot');
          isTagged = Boolean(structTree && !structTree.isNull());
          const names = root.get('Names');
          const openAction = root.get('OpenAction');
          const jsTree = names && !names.isNull() ? names.get('JavaScript') : null;
          hasJavaScript =
            Boolean(jsTree && !jsTree.isNull()) ||
            Boolean(openAction && !openAction.isNull() && openAction.toString().includes('/JavaScript'));
        }

        const pageObj = page.getObject();
        const res = pageObj.get('Resources');
        if (res && !res.isNull()) {
          const fontDict = res.get('Font');
          if (fontDict && fontDict.isDictionary()) {
            fontDict.forEach((fontRef: mupdf.PDFObject) => {
              try {
                const resolved = fontRef.resolve();
                const baseFont = resolved.get('BaseFont')?.asName?.() || 'Unknown';
                const subtype = resolved.get('Subtype')?.asName?.() || 'Font';
                const desc = resolved.get('FontDescriptor');
                const descFonts = resolved.get('DescendantFonts');
                let embedded = false;
                if (desc && !desc.isNull()) {
                  embedded =
                    !desc.get('FontFile').isNull() ||
                    !desc.get('FontFile2').isNull() ||
                    !desc.get('FontFile3').isNull();
                } else if (descFonts && descFonts.isArray() && descFonts.length > 0) {
                  const cidDesc = descFonts.get(0).resolve().get('FontDescriptor');
                  if (cidDesc && !cidDesc.isNull()) {
                    embedded =
                      !cidDesc.get('FontFile').isNull() ||
                      !cidDesc.get('FontFile2').isNull() ||
                      !cidDesc.get('FontFile3').isNull();
                  }
                }
                fontsOnPage.push({ name: baseFont, embedded, type: subtype });
              } catch {
                // Skip malformed font ref
              }
            });
          }
        }

        const contents = pageObj.get('Contents');
        if (contents && !contents.isNull()) {
          const resolvedContents = contents.resolve();
          if (resolvedContents.isStream()) {
            contentStreamPreview = resolvedContents.readStream().asString().slice(0, 1500);
          } else if (resolvedContents.isArray() && resolvedContents.length > 0) {
            const chunks: string[] = [];
            for (let ci = 0; ci < Math.min(resolvedContents.length, 6); ci++) {
              const sObj = resolvedContents.get(ci).resolve();
              if (sObj.isStream()) {
                chunks.push(sObj.readStream().asString());
              }
            }
            contentStreamPreview = chunks.join('\n').slice(0, 1500);
          }
        }
      } catch {
        // Ignore partial object inspection issues
      }
    }

    const imgs = extractEmbeddedImagesFromPage(bytes, safePage);
    const annots = pdf ? page.getAnnotations().length : 0;
    const widgets = pdf ? page.getWidgets().length : 0;
    const links = page.getLinks().length;
    const encMeta = doc.getMetaData(mupdf.Document.META_ENCRYPTION) || '';

    return {
      pdfVersion,
      objectCount,
      pageCount,
      fileSizeBytes: bytes.length,
      wasRepaired: pdf ? pdf.wasRepaired() : false,
      isEncrypted: encMeta.length > 0 && encMeta.toLowerCase() !== 'none',
      isTagged,
      hasJavaScript,
      fontsOnPage,
      imagesOnPage: imgs.length,
      annotationsOnPage: annots,
      widgetsOnPage: widgets,
      linksOnPage: links,
      contentStreamPreview,
      trailerSummary,
    };
  } finally {
    doc.destroy();
  }
}
