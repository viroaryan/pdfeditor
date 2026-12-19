# Folio — Minimal Studio PDF Editor

A fast, zero-upload, local-first PDF editor built with **React**, **TypeScript**, **Tailwind CSS v4**, **MuPDF WebAssembly** (off-thread Web Worker rendering), **pdf-lib**, and **Tesseract.js**.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fviroaryan%2Fpdfeditor)

---

## Key Features

- **True Content-Stream Text Editing:** Select, edit, move, resize, recolor, replace, or delete existing PDF text directly inside PDF streams without destroying colored backgrounds or layouts.
- **Unicode & Hindi (Devanagari) Typography:** Bundled Noto Sans, Noto Serif, Noto Sans Mono, and Noto Sans Devanagari fonts with OpenType shaping (`@pdf-lib/fontkit`) plus custom `.ttf`/`.otf` upload.
- **Permanent Redaction & PII Detection:** Auto-detect and permanently destroy underlying sensitive bytes (email, phone, account, tax ID) using exact MuPDF glyph quads, separate from visual whiteout and object eraser.
- **Zero-Lag Web Worker Engine:** Off-thread MuPDF WASM rendering with zero-copy `Transferable` RGBA buffers, 60fps canvas transforms, pinch-to-zoom, and debounced IndexedDB autosave.
- **Complete Studio Toolkit:** 30 vector shapes, freehand drawing, floating contextual object toolbar, quick find & replace (`Ctrl+F`), auto-detect form blanks, checkmark (`✓`), comb text (`A|B|C`), interactive AcroForms with `SUM(...)` formulas, SHA-256 signature stamps, real compression (low/balanced/maximum), AES-256 encrypt & unlock, OCR (English + Hindi), vector SVG export, PDF comparison, preflight, and batch ZIP processing.
- **Desktop & Phone Native Polish:** Pure White (`#FFFFFF`) & Pure OLED Black (`#000000`) monochrome UI, mobile floating bottom tool dock, slide-up sheets, and tactile haptics.

## Local Development

```bash
npm install
npm run dev
```

## Testing & Production Build

```bash
npm test
npm run build
```

## Deploying on Vercel

This repository includes a pre-configured `vercel.json` with Vite SPA rewrites, COOP/COEP headers for WebAssembly/Web Workers, `application/wasm` headers, and immutable Edge caching for fonts and WASM chunks.

1. Click **Deploy with Vercel** above (or import `viroaryan/pdfeditor` at [vercel.com/new](https://vercel.com/new)).
2. Keep defaults (`Framework: Vite`, `Build Command: npm run build`, `Output Directory: dist`).
3. Click **Deploy** — live in under 60 seconds with zero environment variables required.
