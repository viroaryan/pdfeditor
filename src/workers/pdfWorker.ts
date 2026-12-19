import * as mupdf from 'mupdf';
import type { ColorMode, ExtractedTextBlock, PdfInspectionReport, SearchMatch } from '../types/pdf';
import {
  extractPageTextBlocks,
  findExactStringRectsOnPage,
  inspectOpenedPdf,
  inspectPdfInternals,
  searchDocument,
  type OpenedPdfInfo,
} from '../engine/mupdfEngine';

// Keep open MuPDF document handles cached in Worker memory by key (docId:version)
// Eliminates redundant PDF reparsing on every zoom, scroll, or thumbnail render!
interface CachedDoc {
  key: string;
  doc: mupdf.Document;
  bytes: Uint8Array;
  lastUsed: number;
}

const docCache = new Map<string, CachedDoc>();
const MAX_CACHED_DOCS = 4;

function getOrOpenDoc(docKey: string, bytes?: Uint8Array, password?: string): CachedDoc {
  const existing = docCache.get(docKey);
  if (existing) {
    existing.lastUsed = Date.now();
    return existing;
  }
  if (!bytes) {
    throw new Error(`Document ${docKey} not cached in worker and no bytes provided`);
  }
  // Evict oldest if cache exceeds limit
  if (docCache.size >= MAX_CACHED_DOCS) {
    let oldestKey: string | null = null;
    let oldestTs = Infinity;
    for (const [k, v] of docCache.entries()) {
      if (v.lastUsed < oldestTs) {
        oldestTs = v.lastUsed;
        oldestKey = k;
      }
    }
    if (oldestKey) {
      try {
        docCache.get(oldestKey)?.doc.destroy();
      } catch {
        // Ignore
      }
      docCache.delete(oldestKey);
    }
  }
  const doc = mupdf.Document.openDocument(bytes, 'application/pdf');
  if (doc.needsPassword() && password) {
    doc.authenticatePassword(password);
  }
  const entry: CachedDoc = { key: docKey, doc, bytes, lastUsed: Date.now() };
  docCache.set(docKey, entry);
  return entry;
}

function renderFastRgba(
  entry: CachedDoc,
  pageIndex: number,
  scale: number,
  colorMode: ColorMode,
  hiddenOcgIndices: number[]
): { width: number; height: number; rgba: Uint8ClampedArray } {
  const pdf = entry.doc.asPDF();
  if (pdf) {
    const total = pdf.countLayers();
    for (let i = 0; i < total; i++) {
      pdf.setLayerVisible(i, !hiddenOcgIndices.includes(i));
    }
  }
  const page = entry.doc.loadPage(pageIndex);
  const matrix = mupdf.Matrix.scale(scale, scale);
  // alpha = false renders onto opaque white paper (ISO 32000), preventing transparent margins
  // from turning black in JPEG thumbnails/exports and ensuring Night/Sepia modes tint the full page
  const pix = page.toPixmap(matrix, mupdf.ColorSpace.DeviceRGB, false, true);
  try {
    if (colorMode === 'night') {
      pix.invertLuminance();
    } else if (colorMode === 'sepia') {
      pix.tint([0.16, 0.12, 0.08], [0.96, 0.92, 0.84]);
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
    return { width, height, rgba };
  } finally {
    pix.destroy();
  }
}

export type WorkerRequest =
  | { id: number; type: 'cacheDoc'; docKey: string; bytes: Uint8Array; password?: string }
  | { id: number; type: 'evictDoc'; docKey: string }
  | { id: number; type: 'inspectOpened'; bytes: Uint8Array; password?: string }
  | {
      id: number;
      type: 'renderPage';
      docKey: string;
      bytes?: Uint8Array;
      pageIndex: number;
      scale: number;
      colorMode: ColorMode;
      hiddenOcgIndices: number[];
    }
  | { id: number; type: 'extractText'; docKey: string; bytes?: Uint8Array; pageIndex: number }
  | {
      id: number;
      type: 'search';
      docKey: string;
      bytes?: Uint8Array;
      query: string;
      options: { caseSensitive?: boolean; wholeWord?: boolean; regex?: boolean; pageIndex?: number };
    }
  | { id: number; type: 'inspectInternals'; docKey: string; bytes?: Uint8Array; pageIndex: number }
  | {
      id: number;
      type: 'findExactStrings';
      docKey: string;
      bytes?: Uint8Array;
      pageIndex: number;
      needles: Array<{ label: string; text: string }>;
    };

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  try {
    switch (req.type) {
      case 'cacheDoc': {
        getOrOpenDoc(req.docKey, req.bytes, req.password);
        self.postMessage({ id: req.id, ok: true, result: true });
        return;
      }
      case 'evictDoc': {
        const ex = docCache.get(req.docKey);
        if (ex) {
          try {
            ex.doc.destroy();
          } catch {
            // Ignore
          }
          docCache.delete(req.docKey);
        }
        self.postMessage({ id: req.id, ok: true, result: true });
        return;
      }
      case 'inspectOpened': {
        const result: OpenedPdfInfo = inspectOpenedPdf(req.bytes, req.password);
        self.postMessage({ id: req.id, ok: true, result });
        return;
      }
      case 'renderPage': {
        const entry = getOrOpenDoc(req.docKey, req.bytes);
        const { width, height, rgba } = renderFastRgba(
          entry,
          req.pageIndex,
          req.scale,
          req.colorMode,
          req.hiddenOcgIndices
        );
        // Zero-copy Transferable ArrayBuffer — instant 60fps delivery!
        (self as unknown as Worker).postMessage(
          { id: req.id, ok: true, result: { width, height, buffer: rgba.buffer } },
          [rgba.buffer]
        );
        return;
      }
      case 'extractText': {
        const entry = getOrOpenDoc(req.docKey, req.bytes);
        const blocks: ExtractedTextBlock[] = extractPageTextBlocks(entry.bytes, req.pageIndex);
        self.postMessage({ id: req.id, ok: true, result: blocks });
        return;
      }
      case 'search': {
        const entry = getOrOpenDoc(req.docKey, req.bytes);
        const matches: SearchMatch[] = searchDocument(entry.bytes, req.query, req.options);
        self.postMessage({ id: req.id, ok: true, result: matches });
        return;
      }
      case 'inspectInternals': {
        const entry = getOrOpenDoc(req.docKey, req.bytes);
        const report: PdfInspectionReport = inspectPdfInternals(entry.bytes, req.pageIndex);
        self.postMessage({ id: req.id, ok: true, result: report });
        return;
      }
      case 'findExactStrings': {
        const entry = getOrOpenDoc(req.docKey, req.bytes);
        const hits = findExactStringRectsOnPage(entry.bytes, req.pageIndex, req.needles);
        self.postMessage({ id: req.id, ok: true, result: hits });
        return;
      }
    }
  } catch (err: any) {
    self.postMessage({ id: req.id, ok: false, error: err?.message || String(err) });
  }
};
