import 'regenerator-runtime/runtime';
import type { CustomFontEntry } from '../types/pdf';

export interface BundledFontInfo {
  id: string;
  family: string;
  label: string;
  weight: 'normal' | 'bold';
  style: 'normal' | 'italic';
  url: string;
  script: 'latin' | 'devanagari';
}

export const BUNDLED_FONTS: BundledFontInfo[] = [
  {
    id: 'noto-sans-regular',
    family: 'Noto Sans',
    label: 'Noto Sans (Unicode)',
    weight: 'normal',
    style: 'normal',
    url: '/fonts/NotoSans-Regular.ttf',
    script: 'latin',
  },
  {
    id: 'noto-sans-bold',
    family: 'Noto Sans',
    label: 'Noto Sans Bold',
    weight: 'bold',
    style: 'normal',
    url: '/fonts/NotoSans-Bold.ttf',
    script: 'latin',
  },
  {
    id: 'noto-sans-italic',
    family: 'Noto Sans',
    label: 'Noto Sans Italic',
    weight: 'normal',
    style: 'italic',
    url: '/fonts/NotoSans-Italic.ttf',
    script: 'latin',
  },
  {
    id: 'noto-serif-regular',
    family: 'Noto Serif',
    label: 'Noto Serif',
    weight: 'normal',
    style: 'normal',
    url: '/fonts/NotoSerif-Regular.ttf',
    script: 'latin',
  },
  {
    id: 'noto-serif-bold',
    family: 'Noto Serif',
    label: 'Noto Serif Bold',
    weight: 'bold',
    style: 'normal',
    url: '/fonts/NotoSerif-Bold.ttf',
    script: 'latin',
  },
  {
    id: 'noto-mono-regular',
    family: 'Noto Sans Mono',
    label: 'Noto Sans Mono',
    weight: 'normal',
    style: 'normal',
    url: '/fonts/NotoSansMono-Regular.ttf',
    script: 'latin',
  },
  {
    id: 'noto-devanagari-regular',
    family: 'Noto Sans Devanagari',
    label: 'Noto Sans Devanagari (हिंदी)',
    weight: 'normal',
    style: 'normal',
    url: '/fonts/NotoSansDevanagari-Regular.ttf',
    script: 'devanagari',
  },
  {
    id: 'noto-devanagari-bold',
    family: 'Noto Sans Devanagari',
    label: 'Noto Sans Devanagari Bold (हिंदी)',
    weight: 'bold',
    style: 'normal',
    url: '/fonts/NotoSansDevanagari-Bold.ttf',
    script: 'devanagari',
  },
];

export const FONT_FAMILY_OPTIONS = [
  'Noto Sans',
  'Noto Serif',
  'Noto Sans Mono',
  'Noto Sans Devanagari',
  'Helvetica',
  'Times New Roman',
  'Courier New',
];

const DEVANAGARI_REGEX = /[\u0900-\u097F]/;

export function containsDevanagari(text: string): boolean {
  return DEVANAGARI_REGEX.test(text);
}

export function containsNonWinAnsi(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code > 255) return true;
  }
  return false;
}

const fontBytesCache = new Map<string, Uint8Array>();
const customFontsMap = new Map<string, CustomFontEntry>();

export function registerCustomFont(entry: CustomFontEntry): void {
  customFontsMap.set(entry.name, entry);
  fontBytesCache.set(`custom:${entry.name}`, entry.bytes);
  if (typeof window !== 'undefined' && typeof FontFace !== 'undefined') {
    try {
      const ab = entry.bytes.slice().buffer;
      const face = new FontFace(entry.name, ab);
      face.load().then((loaded) => {
        document.fonts.add(loaded);
      }).catch(() => {});
    } catch {
      // Ignore FontFace errors in non-DOM test environments
    }
  }
}

export function getCustomFonts(): CustomFontEntry[] {
  return Array.from(customFontsMap.values());
}

export function mapPdfFontNameToFamily(pdfFontName: string): {
  family: string;
  weight: 'normal' | 'bold';
  style: 'normal' | 'italic';
} {
  const lower = (pdfFontName || '').toLowerCase();
  const weight: 'normal' | 'bold' =
    lower.includes('bold') || lower.includes('black') || lower.includes('heavy') || lower.includes('demi')
      ? 'bold'
      : 'normal';
  const style: 'normal' | 'italic' =
    lower.includes('italic') || lower.includes('oblique') ? 'italic' : 'normal';

  if (lower.includes('devanagari') || lower.includes('mangal') || lower.includes('nirmala') || lower.includes('hindi')) {
    return { family: 'Noto Sans Devanagari', weight, style };
  }
  if (lower.includes('mono') || lower.includes('courier') || lower.includes('consolas') || lower.includes('code')) {
    return { family: 'Noto Sans Mono', weight, style };
  }
  if (lower.includes('serif') || lower.includes('times') || lower.includes('georgia') || lower.includes('garamond')) {
    return { family: 'Noto Serif', weight, style };
  }
  return { family: 'Noto Sans', weight, style };
}

export async function loadFontBytesForText(
  family: string,
  weight: 'normal' | 'bold',
  style: 'normal' | 'italic',
  text: string,
  nodeFontsDir?: string
): Promise<Uint8Array> {
  // 1. Check if text has Devanagari (Hindi) — auto-switch to Devanagari TTF for crisp rendering
  let chosenUrl = '/fonts/NotoSans-Regular.ttf';
  let cacheKey = '';

  if (containsDevanagari(text) || family === 'Noto Sans Devanagari') {
    chosenUrl =
      weight === 'bold'
        ? '/fonts/NotoSansDevanagari-Bold.ttf'
        : '/fonts/NotoSansDevanagari-Regular.ttf';
    cacheKey = chosenUrl;
  } else if (customFontsMap.has(family)) {
    return customFontsMap.get(family)!.bytes;
  } else {
    const f = family.toLowerCase();
    if (f.includes('mono') || f.includes('courier')) {
      chosenUrl = '/fonts/NotoSansMono-Regular.ttf';
    } else if (f.includes('serif') || f.includes('times')) {
      chosenUrl = weight === 'bold' ? '/fonts/NotoSerif-Bold.ttf' : '/fonts/NotoSerif-Regular.ttf';
    } else {
      if (weight === 'bold') chosenUrl = '/fonts/NotoSans-Bold.ttf';
      else if (style === 'italic') chosenUrl = '/fonts/NotoSans-Italic.ttf';
      else chosenUrl = '/fonts/NotoSans-Regular.ttf';
    }
    cacheKey = chosenUrl;
  }

  const cached = fontBytesCache.get(cacheKey);
  if (cached) return cached;

  // Browser fetch vs Node test fs fallback
  if (typeof window !== 'undefined' && typeof fetch === 'function') {
    const resp = await fetch(chosenUrl);
    if (!resp.ok) {
      throw new Error(`Failed to load bundled font: ${chosenUrl}`);
    }
    const bytes = new Uint8Array(await resp.arrayBuffer());
    fontBytesCache.set(cacheKey, bytes);
    return bytes;
  }

  // Node environment (Vitest tests)
  const fs = await import('node:fs');
  const path = await import('node:path');
  const baseDir = nodeFontsDir || path.resolve(process.cwd(), 'public');
  const filePath = path.join(baseDir, chosenUrl.replace(/^\//, ''));
  const bytes = new Uint8Array(fs.readFileSync(filePath));
  fontBytesCache.set(cacheKey, bytes);
  return bytes;
}

export function injectBundledFontFaces(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById('pdf-studio-bundled-fonts')) return;
  const styleEl = document.createElement('style');
  styleEl.id = 'pdf-studio-bundled-fonts';
  styleEl.textContent = BUNDLED_FONTS.map(
    (f) => `
@font-face {
  font-family: '${f.family}';
  src: url('${f.url}') format('truetype');
  font-weight: ${f.weight === 'bold' ? 700 : 400};
  font-style: ${f.style};
  font-display: swap;
}`
  ).join('\n');
  document.head.appendChild(styleEl);
}
