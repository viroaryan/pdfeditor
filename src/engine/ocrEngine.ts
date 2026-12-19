import 'regenerator-runtime/runtime';
import { createWorker } from 'tesseract.js';
import { PDFDocument, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { renderPagePixmap } from './mupdfEngine';
import { loadFontBytesForText } from './fontManager';

export interface OcrWordBox {
  text: string;
  confidence: number;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

export interface OcrPageResult {
  pageIndex: number;
  text: string;
  confidence: number;
  words: OcrWordBox[];
}

export interface ScanEnhanceOptions {
  brightness: number; // -100..100
  contrast: number; // -100..100
  grayscale: boolean;
  binarize: boolean;
  removeShadows: boolean;
}

export const OCR_LANGUAGES = [
  { code: 'eng', label: 'English (eng)' },
  { code: 'hin', label: 'Hindi / Devanagari (hin)' },
  { code: 'eng+hin', label: 'English + Hindi (eng+hin)' },
  { code: 'spa', label: 'Spanish (spa)' },
  { code: 'fra', label: 'French (fra)' },
  { code: 'deu', label: 'German (deu)' },
  { code: 'ara', label: 'Arabic (ara)' },
  { code: 'chi_sim', label: 'Chinese Simplified (chi_sim)' },
];

export function enhanceScannedImageData(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  opts: ScanEnhanceOptions
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba);
  const contrastFactor = (259 * (opts.contrast + 255)) / (255 * (259 - opts.contrast));

  for (let i = 0; i < out.length; i += 4) {
    let r = out[i] + opts.brightness;
    let g = out[i + 1] + opts.brightness;
    let b = out[i + 2] + opts.brightness;

    r = contrastFactor * (r - 128) + 128;
    g = contrastFactor * (g - 128) + 128;
    b = contrastFactor * (b - 128) + 128;

    if (opts.removeShadows) {
      // Lift grayish background scan shadows cleanly toward white
      const avg = (r + g + b) / 3;
      if (avg > 175) {
        r = Math.min(255, r + (255 - r) * 0.65);
        g = Math.min(255, g + (255 - g) * 0.65);
        b = Math.min(255, b + (255 - b) * 0.65);
      }
    }

    if (opts.grayscale || opts.binarize) {
      let lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (opts.binarize) {
        lum = lum > 155 ? 255 : 0;
      }
      r = g = b = lum;
    }

    out[i] = Math.max(0, Math.min(255, Math.round(r)));
    out[i + 1] = Math.max(0, Math.min(255, Math.round(g)));
    out[i + 2] = Math.max(0, Math.min(255, Math.round(b)));
    out[i + 3] = 255;
  }
  void width;
  void height;
  return out;
}

export async function runOcrOnPages(
  pdfBytes: Uint8Array,
  pageIndices: number[],
  lang = 'eng',
  enhance: ScanEnhanceOptions | null = null,
  onProgress?: (info: { pageIndex: number; progress: number; status: string }) => void
): Promise<OcrPageResult[]> {
  const results: OcrPageResult[] = [];
  const scale = 2.0; // 144 DPI for sharp OCR accuracy

  const worker = await createWorker(lang, 1, {
    logger: (m) => {
      if (onProgress && typeof m.progress === 'number') {
        onProgress({
          pageIndex: pageIndices[0] ?? 0,
          progress: m.progress,
          status: m.status || 'Recognizing text...',
        });
      }
    },
  });

  try {
    for (const pIdx of pageIndices) {
      onProgress?.({ pageIndex: pIdx, progress: 0.1, status: `Rendering page ${pIdx + 1}...` });
      const bmp = renderPagePixmap(pdfBytes, pIdx, scale, 'normal');

      let imageInput: Uint8Array | HTMLCanvasElement = bmp.pngBytes;
      if (typeof document !== 'undefined') {
        const canvas = document.createElement('canvas');
        canvas.width = bmp.width;
        canvas.height = bmp.height;
        const ctx = canvas.getContext('2d')!;
        const pixels = enhance
          ? enhanceScannedImageData(bmp.rgba, bmp.width, bmp.height, enhance)
          : bmp.rgba;
        ctx.putImageData(new ImageData(new Uint8ClampedArray(pixels), bmp.width, bmp.height), 0, 0);
        imageInput = canvas;
      }

      const { data } = await worker.recognize(imageInput as any);
      const words: OcrWordBox[] = [];
      const anyData = data as any;
      const blocks = anyData.blocks || [];
      for (const blk of blocks) {
        for (const para of blk.paragraphs || []) {
          for (const line of para.lines || []) {
            for (const w of line.words || []) {
              if (!w.text?.trim()) continue;
              words.push({
                text: w.text,
                confidence: w.confidence ?? data.confidence,
                bbox: {
                  x0: w.bbox.x0 / scale,
                  y0: w.bbox.y0 / scale,
                  x1: w.bbox.x1 / scale,
                  y1: w.bbox.y1 / scale,
                },
              });
            }
          }
        }
      }

      results.push({
        pageIndex: pIdx,
        text: data.text || '',
        confidence: Math.round(data.confidence || 0),
        words,
      });
    }
  } finally {
    await worker.terminate();
  }

  return results;
}

/**
 * Embeds an invisible searchable OCR text layer at exact recognized word coordinates
 * so scanned PDFs become fully searchable, copyable, and editable!
 */
export async function embedOcrLayerIntoPdf(
  pdfBytes: Uint8Array,
  ocrResults: OcrPageResult[],
  nodeFontsDir?: string
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  doc.registerFontkit(fontkit);
  const allText = ocrResults.map((r) => r.text).join(' ');
  const fBytes = await loadFontBytesForText('Noto Sans', 'normal', 'normal', allText || 'OCR', nodeFontsDir);
  const font = await doc.embedFont(fBytes, { subset: true });

  for (const res of ocrResults) {
    const page = doc.getPage(res.pageIndex);
    if (!page) continue;
    const { height: pageH } = page.getSize();

    if (res.words.length > 0) {
      for (const w of res.words) {
        const boxH = Math.max(6, w.bbox.y1 - w.bbox.y0);
        const fontSize = Math.max(6, Math.min(48, boxH * 0.85));
        page.drawText(w.text, {
          x: w.bbox.x0,
          y: Math.max(2, pageH - w.bbox.y1 + boxH * 0.12),
          size: fontSize,
          font,
          color: rgb(0, 0, 0),
          opacity: 0.01, // Invisible selectable text layer over scan
        });
      }
    } else if (res.text.trim()) {
      const lines = res.text.split(/\r?\n/).filter((l) => l.trim());
      lines.forEach((line, idx) => {
        page.drawText(line, {
          x: 36,
          y: Math.max(20, pageH - 48 - idx * 14),
          size: 10,
          font,
          color: rgb(0, 0, 0),
          opacity: 0.01,
        });
      });
    }
  }

  return new Uint8Array(await doc.save());
}
