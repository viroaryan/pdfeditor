import type { ColorMode, ExtractedTextBlock, PdfInspectionReport, SearchMatch } from '../types/pdf';
import {
  extractPageTextBlocks,
  findExactStringRectsOnPage,
  inspectOpenedPdf,
  inspectPdfInternals,
  renderPagePixmap,
  searchDocument,
  type OpenedPdfInfo,
} from './mupdfEngine';

interface PendingReq {
  resolve: (value: any) => void;
  reject: (err: Error) => void;
}

let workerInstance: Worker | null = null;
let workerFailed = false;
let reqSeq = 1;
const pending = new Map<number, PendingReq>();

function getWorker(): Worker | null {
  if (workerFailed || typeof window === 'undefined' || typeof Worker === 'undefined') {
    return null;
  }
  if (!workerInstance) {
    try {
      workerInstance = new Worker(new URL('../workers/pdfWorker.ts', import.meta.url), {
        type: 'module',
      });
      workerInstance.onmessage = (e: MessageEvent) => {
        const { id, ok, result, error } = e.data || {};
        const p = pending.get(id);
        if (!p) return;
        pending.delete(id);
        if (ok) p.resolve(result);
        else p.reject(new Error(error || 'PDF Worker error'));
      };
      workerInstance.onerror = () => {
        workerFailed = true;
        workerInstance = null;
        for (const p of pending.values()) {
          p.reject(new Error('PDF Worker crashed; falling back to main thread'));
        }
        pending.clear();
      };
    } catch {
      workerFailed = true;
      return null;
    }
  }
  return workerInstance;
}

function callWorker<T>(payload: Record<string, any>): Promise<T> {
  const w = getWorker();
  if (!w) return Promise.reject(new Error('NO_WORKER'));
  const id = reqSeq++;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    w.postMessage({ ...payload, id });
  });
}

const cachedKeys = new Set<string>();

export async function cacheDocInWorker(docKey: string, bytes: Uint8Array, password?: string): Promise<void> {
  if (cachedKeys.has(docKey)) return;
  try {
    await callWorker({ type: 'cacheDoc', docKey, bytes, password });
    cachedKeys.add(docKey);
  } catch {
    // Fallback mode doesn't need worker cache
  }
}

export function evictDocFromWorker(docKey: string): void {
  cachedKeys.delete(docKey);
  callWorker({ type: 'evictDoc', docKey }).catch(() => {});
}

export async function renderPageAsync(
  docKey: string,
  bytes: Uint8Array,
  pageIndex: number,
  scale: number,
  colorMode: ColorMode = 'normal',
  hiddenOcgIndices: number[] = []
): Promise<{ width: number; height: number; rgba: Uint8ClampedArray }> {
  try {
    const needBytes = !cachedKeys.has(docKey);
    const res = await callWorker<{ width: number; height: number; buffer: ArrayBuffer }>({
      type: 'renderPage',
      docKey,
      bytes: needBytes ? bytes : undefined,
      pageIndex,
      scale,
      colorMode,
      hiddenOcgIndices,
    });
    cachedKeys.add(docKey);
    return {
      width: res.width,
      height: res.height,
      rgba: new Uint8ClampedArray(res.buffer),
    };
  } catch {
    const bmp = renderPagePixmap(bytes, pageIndex, scale, colorMode, hiddenOcgIndices);
    return { width: bmp.width, height: bmp.height, rgba: bmp.rgba };
  }
}

export async function inspectOpenedAsync(bytes: Uint8Array, password?: string): Promise<OpenedPdfInfo> {
  try {
    return await callWorker<OpenedPdfInfo>({ type: 'inspectOpened', bytes, password });
  } catch {
    return inspectOpenedPdf(bytes, password);
  }
}

export async function extractPageTextAsync(
  docKey: string,
  bytes: Uint8Array,
  pageIndex: number
): Promise<ExtractedTextBlock[]> {
  try {
    const needBytes = !cachedKeys.has(docKey);
    const blocks = await callWorker<ExtractedTextBlock[]>({
      type: 'extractText',
      docKey,
      bytes: needBytes ? bytes : undefined,
      pageIndex,
    });
    cachedKeys.add(docKey);
    return blocks;
  } catch {
    return extractPageTextBlocks(bytes, pageIndex);
  }
}

export async function searchDocumentAsync(
  docKey: string,
  bytes: Uint8Array,
  query: string,
  options: { caseSensitive?: boolean; wholeWord?: boolean; regex?: boolean; pageIndex?: number }
): Promise<SearchMatch[]> {
  try {
    const needBytes = !cachedKeys.has(docKey);
    const res = await callWorker<SearchMatch[]>({
      type: 'search',
      docKey,
      bytes: needBytes ? bytes : undefined,
      query,
      options,
    });
    cachedKeys.add(docKey);
    return res;
  } catch {
    return searchDocument(bytes, query, options);
  }
}

export async function inspectInternalsAsync(
  docKey: string,
  bytes: Uint8Array,
  pageIndex: number
): Promise<PdfInspectionReport> {
  try {
    const needBytes = !cachedKeys.has(docKey);
    const res = await callWorker<PdfInspectionReport>({
      type: 'inspectInternals',
      docKey,
      bytes: needBytes ? bytes : undefined,
      pageIndex,
    });
    cachedKeys.add(docKey);
    return res;
  } catch {
    return inspectPdfInternals(bytes, pageIndex);
  }
}

export async function findExactStringsAsync(
  docKey: string,
  bytes: Uint8Array,
  pageIndex: number,
  needles: Array<{ label: string; text: string }>
): Promise<Array<{ label: string; text: string; bbox: [number, number, number, number] }>> {
  try {
    const needBytes = !cachedKeys.has(docKey);
    const res = await callWorker<Array<{ label: string; text: string; bbox: [number, number, number, number] }>>({
      type: 'findExactStrings',
      docKey,
      bytes: needBytes ? bytes : undefined,
      pageIndex,
      needles,
    });
    cachedKeys.add(docKey);
    return res;
  } catch {
    return findExactStringRectsOnPage(bytes, pageIndex, needles);
  }
}
