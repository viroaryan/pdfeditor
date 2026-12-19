import 'regenerator-runtime/runtime';
import { PDFDocument, rgb, degrees } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import JSZip from 'jszip';
import { Document as DocxDocument, Packer, Paragraph, HeadingLevel, TextRun } from 'docx';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import PptxGenJS from 'pptxgenjs';
import { diffWords } from 'diff';
import type {
  AccessibilityIssue,
  BatesConfig,
  HeaderFooterConfig,
  WatermarkConfig,
} from '../types/pdf';
import { loadFontBytesForText } from './fontManager';
import {
  detectContentBounds,
  exportPageToVectorSvg,
  extractFullDocumentText,
  extractPageTextBlocks,
  hexToRgbArray,
  inspectPdfInternals,
  renderPagePixmap,
  applyTrueContentStreamMutations,
  searchDocument,
  applySecurityAndOptimization,
} from './mupdfEngine';

export const PAGE_SIZE_PRESETS: Record<string, { label: string; width: number; height: number }> = {
  A4: { label: 'A4 (210 × 297 mm)', width: 595.28, height: 841.89 },
  Letter: { label: 'US Letter (8.5 × 11 in)', width: 612, height: 792 },
  Legal: { label: 'US Legal (8.5 × 14 in)', width: 612, height: 1008 },
  Tabloid: { label: 'Tabloid (11 × 17 in)', width: 792, height: 1224 },
  A3: { label: 'A3 (297 × 420 mm)', width: 841.89, height: 1190.55 },
  A5: { label: 'A5 (148 × 210 mm)', width: 419.53, height: 595.28 },
  A2: { label: 'A2 (420 × 594 mm)', width: 1190.55, height: 1683.78 },
  A1: { label: 'A1 (594 × 841 mm)', width: 1683.78, height: 2383.94 },
  A0: { label: 'A0 (841 × 1189 mm)', width: 2383.94, height: 3370.39 },
  Slide16x9: { label: 'Presentation 16:9', width: 960, height: 540 },
};

export type BlankTemplateKind = 'blank' | 'lined' | 'grid' | 'invoice' | 'resume' | 'cornell';

export async function createBlankPdf(
  presetKey = 'A4',
  orientation: 'portrait' | 'landscape' = 'portrait',
  pageCount = 1,
  template: BlankTemplateKind = 'blank',
  customWidth?: number,
  customHeight?: number,
  nodeFontsDir?: string
): Promise<Uint8Array> {
  const preset = PAGE_SIZE_PRESETS[presetKey] || PAGE_SIZE_PRESETS.A4;
  let w = customWidth || preset.width;
  let h = customHeight || preset.height;
  if (orientation === 'landscape' && w < h) [w, h] = [h, w];
  if (orientation === 'portrait' && w > h) [w, h] = [h, w];

  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const regularBytes = await loadFontBytesForText('Noto Sans', 'normal', 'normal', 'Sample', nodeFontsDir);
  const boldBytes = await loadFontBytesForText('Noto Sans', 'bold', 'normal', 'Sample', nodeFontsDir);
  const fontReg = await doc.embedFont(regularBytes, { subset: true });
  const fontBold = await doc.embedFont(boldBytes, { subset: true });

  for (let i = 0; i < Math.max(1, pageCount); i++) {
    const page = doc.addPage([w, h]);
    if (template === 'lined') {
      for (let y = h - 72; y > 54; y -= 24) {
        page.drawLine({
          start: { x: 54, y },
          end: { x: w - 54, y },
          thickness: 0.6,
          color: rgb(0.78, 0.84, 0.92),
        });
      }
      page.drawLine({
        start: { x: 84, y: 54 },
        end: { x: 84, y: h - 48 },
        thickness: 0.8,
        color: rgb(0.95, 0.65, 0.65),
      });
    } else if (template === 'grid') {
      const step = 20;
      for (let x = 36; x < w - 36; x += step) {
        page.drawLine({ start: { x, y: 36 }, end: { x, y: h - 36 }, thickness: 0.4, color: rgb(0.84, 0.87, 0.91) });
      }
      for (let y = 36; y < h - 36; y += step) {
        page.drawLine({ start: { x: 36, y }, end: { x: w - 36, y }, thickness: 0.4, color: rgb(0.84, 0.87, 0.91) });
      }
    } else if (template === 'cornell') {
      page.drawRectangle({ x: 36, y: h - 90, width: w - 72, height: 54, borderColor: rgb(0.3, 0.4, 0.55), borderWidth: 1 });
      page.drawText('TOPIC / TITLE:', { x: 46, y: h - 60, size: 12, font: fontBold, color: rgb(0.2, 0.28, 0.4) });
      page.drawText('DATE:', { x: w - 180, y: h - 60, size: 10, font: fontReg, color: rgb(0.4, 0.45, 0.55) });
      page.drawLine({ start: { x: 185, y: 140 }, end: { x: 185, y: h - 90 }, thickness: 1, color: rgb(0.3, 0.4, 0.55) });
      page.drawLine({ start: { x: 36, y: 140 }, end: { x: w - 36, y: 140 }, thickness: 1, color: rgb(0.3, 0.4, 0.55) });
      page.drawText('CUES & QUESTIONS', { x: 46, y: h - 110, size: 9, font: fontBold, color: rgb(0.45, 0.5, 0.6) });
      page.drawText('NOTES', { x: 200, y: h - 110, size: 9, font: fontBold, color: rgb(0.45, 0.5, 0.6) });
      page.drawText('SUMMARY', { x: 46, y: 120, size: 9, font: fontBold, color: rgb(0.45, 0.5, 0.6) });
    } else if (template === 'invoice' && i === 0) {
      page.drawRectangle({ x: 0, y: h - 100, width: w, height: 100, color: rgb(0.09, 0.14, 0.25) });
      page.drawText('INVOICE', { x: 48, y: h - 55, size: 28, font: fontBold, color: rgb(1, 1, 1) });
      page.drawText('Invoice #INV-2026-001   |   Date: 18 Dec 2026', { x: 48, y: h - 80, size: 10, font: fontReg, color: rgb(0.75, 0.82, 0.95) });
      page.drawText('Bill To: Client Name & Company', { x: 48, y: h - 140, size: 12, font: fontBold, color: rgb(0.12, 0.16, 0.24) });
      page.drawText('Address Line 1, City, Country  |  client@company.com', { x: 48, y: h - 158, size: 10, font: fontReg, color: rgb(0.35, 0.4, 0.48) });
      page.drawRectangle({ x: 48, y: h - 220, width: w - 96, height: 28, color: rgb(0.93, 0.95, 0.98) });
      page.drawText('Description', { x: 58, y: h - 210, size: 10, font: fontBold, color: rgb(0.15, 0.2, 0.3) });
      page.drawText('Qty', { x: w - 230, y: h - 210, size: 10, font: fontBold, color: rgb(0.15, 0.2, 0.3) });
      page.drawText('Rate', { x: w - 170, y: h - 210, size: 10, font: fontBold, color: rgb(0.15, 0.2, 0.3) });
      page.drawText('Amount', { x: w - 110, y: h - 210, size: 10, font: fontBold, color: rgb(0.15, 0.2, 0.3) });
      page.drawText('Professional PDF Services', { x: 58, y: h - 246, size: 10, font: fontReg, color: rgb(0.2, 0.2, 0.2) });
      page.drawText('1', { x: w - 230, y: h - 246, size: 10, font: fontReg, color: rgb(0.2, 0.2, 0.2) });
      page.drawText('$1,200.00', { x: w - 170, y: h - 246, size: 10, font: fontReg, color: rgb(0.2, 0.2, 0.2) });
      page.drawText('$1,200.00', { x: w - 110, y: h - 246, size: 10, font: fontBold, color: rgb(0.1, 0.1, 0.1) });
      page.drawLine({ start: { x: 48, y: h - 265 }, end: { x: w - 48, y: h - 265 }, thickness: 0.7, color: rgb(0.85, 0.87, 0.9) });
      page.drawText('Total Due: $1,200.00', { x: w - 190, y: h - 300, size: 14, font: fontBold, color: rgb(0.09, 0.35, 0.75) });
    } else if (template === 'resume' && i === 0) {
      page.drawRectangle({ x: 0, y: h - 110, width: w, height: 110, color: rgb(0.12, 0.16, 0.24) });
      page.drawText('YOUR FULL NAME', { x: 48, y: h - 55, size: 24, font: fontBold, color: rgb(1, 1, 1) });
      page.drawText('Senior Product Engineer  |  email@example.com  |  +91 98765 43210', { x: 48, y: h - 82, size: 10, font: fontReg, color: rgb(0.75, 0.82, 0.92) });
      page.drawText('EXPERIENCE', { x: 48, y: h - 150, size: 13, font: fontBold, color: rgb(0.12, 0.32, 0.65) });
      page.drawLine({ start: { x: 48, y: h - 156 }, end: { x: w - 48, y: h - 156 }, thickness: 1, color: rgb(0.82, 0.86, 0.92) });
      page.drawText('Lead Software Architect — TechCorp (2023 – Present)', { x: 48, y: h - 178, size: 11, font: fontBold, color: rgb(0.12, 0.14, 0.18) });
      page.drawText('Built high-performance WebAssembly document processing platforms serving 500k+ users.', { x: 48, y: h - 196, size: 10, font: fontReg, color: rgb(0.3, 0.33, 0.38) });
      page.drawText('SKILLS & EDUCATION', { x: 48, y: h - 250, size: 13, font: fontBold, color: rgb(0.12, 0.32, 0.65) });
      page.drawLine({ start: { x: 48, y: h - 256 }, end: { x: w - 48, y: h - 256 }, thickness: 1, color: rgb(0.82, 0.86, 0.92) });
      page.drawText('TypeScript, React, Rust/WASM, MuPDF, Node.js, PostgreSQL, System Architecture', { x: 48, y: h - 278, size: 10, font: fontReg, color: rgb(0.25, 0.28, 0.33) });
    }
  }

  doc.setTitle('Untitled Document');
  doc.setCreator('PDF Studio Pro');
  return new Uint8Array(await doc.save());
}

/**
 * Generates an interactive 2-page Showcase PDF containing:
 * - Colored gradient-like banner with editable existing text (proves true background-preserving editing!)
 * - Hindi Devanagari + English paragraphs
 * - Sensitive sample PII (email, phone, account number) for testing Auto-Redact
 * - Structured metrics table
 */
export async function createShowcaseSamplePdf(nodeFontsDir?: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const regBytes = await loadFontBytesForText('Noto Sans', 'normal', 'normal', 'Sample', nodeFontsDir);
  const boldBytes = await loadFontBytesForText('Noto Sans', 'bold', 'normal', 'Sample', nodeFontsDir);
  const devaBytes = await loadFontBytesForText('Noto Sans Devanagari', 'normal', 'normal', 'नमस्ते', nodeFontsDir);
  const devaBoldBytes = await loadFontBytesForText('Noto Sans Devanagari', 'bold', 'normal', 'नमस्ते', nodeFontsDir);

  const fontReg = await doc.embedFont(regBytes, { subset: true });
  const fontBold = await doc.embedFont(boldBytes, { subset: true });
  const fontDeva = await doc.embedFont(devaBytes, { subset: true });
  const fontDevaBold = await doc.embedFont(devaBoldBytes, { subset: true });

  // Page 1
  const p1 = doc.addPage([595.28, 841.89]);
  // Colored header banner — editing text inside this proves true content-stream deletion without white boxes!
  p1.drawRectangle({ x: 0, y: 720, width: 595.28, height: 121.89, color: rgb(0.11, 0.24, 0.48) });
  p1.drawRectangle({ x: 0, y: 716, width: 595.28, height: 4, color: rgb(0.24, 0.62, 0.96) });

  p1.drawText('QUARTERLY ENTERPRISE REPORT 2026', {
    x: 44,
    y: 790,
    size: 20,
    font: fontBold,
    color: rgb(1, 1, 1),
  });
  p1.drawText('Click "Edit Text" in toolbar and double-click this line on the blue banner!', {
    x: 44,
    y: 758,
    size: 11.5,
    font: fontReg,
    color: rgb(0.82, 0.9, 1),
  });
  p1.drawText('True content-stream editing preserves this blue background completely.', {
    x: 44,
    y: 738,
    size: 10,
    font: fontReg,
    color: rgb(0.68, 0.82, 0.98),
  });

  // Executive Summary Card (soft tinted bg)
  p1.drawRectangle({
    x: 44,
    y: 575,
    width: 507,
    height: 115,
    color: rgb(0.95, 0.97, 1),
    borderColor: rgb(0.8, 0.86, 0.95),
    borderWidth: 1,
  });
  p1.drawText('1. Executive Summary (Editable Existing Text)', {
    x: 60,
    y: 665,
    size: 13.5,
    font: fontBold,
    color: rgb(0.1, 0.2, 0.4),
  });
  p1.drawText('PDF Studio Pro modifies existing PDF text streams directly using MuPDF WebAssembly.', {
    x: 60,
    y: 640,
    size: 10.5,
    font: fontReg,
    color: rgb(0.16, 0.2, 0.26),
  });
  p1.drawText('You can select, edit, move, resize, recolor, replace, or delete any existing paragraph.', {
    x: 60,
    y: 622,
    size: 10.5,
    font: fontReg,
    color: rgb(0.16, 0.2, 0.26),
  });
  p1.drawText('Try Find & Replace, Shapes, Freehand Draw, Signatures, Forms, OCR, and Redaction.', {
    x: 60,
    y: 604,
    size: 10.5,
    font: fontReg,
    color: rgb(0.16, 0.2, 0.26),
  });

  // Hindi Devanagari section
  p1.drawRectangle({
    x: 44,
    y: 455,
    width: 507,
    height: 95,
    color: rgb(1, 0.97, 0.91),
    borderColor: rgb(0.95, 0.82, 0.56),
    borderWidth: 1,
  });
  p1.drawText('2. हिंदी देवनागरी और यूनिकोड सपोर्ट', {
    x: 60,
    y: 525,
    size: 14,
    font: fontDevaBold,
    color: rgb(0.55, 0.28, 0.04),
  });
  p1.drawText('यह पीडीएफ एडिटर हिंदी और अंग्रेजी दोनों भाषाओं में असली टेक्स्ट एडिटिंग सपोर्ट करता है।', {
    x: 60,
    y: 498,
    size: 11,
    font: fontDeva,
    color: rgb(0.24, 0.18, 0.12),
  });
  p1.drawText('आप किसी भी मौजूदा टेक्स्ट को बदल सकते हैं या नया हिंदी टेक्स्ट जोड़ सकते हैं।', {
    x: 60,
    y: 476,
    size: 11,
    font: fontDeva,
    color: rgb(0.24, 0.18, 0.12),
  });

  // Confidential PII Section for Permanent Redaction Demo
  p1.drawRectangle({
    x: 44,
    y: 315,
    width: 507,
    height: 115,
    color: rgb(1, 0.95, 0.95),
    borderColor: rgb(0.92, 0.72, 0.72),
    borderWidth: 1,
  });
  p1.drawText('3. Confidential Records (Test Permanent Redaction Here)', {
    x: 60,
    y: 405,
    size: 13,
    font: fontBold,
    color: rgb(0.65, 0.08, 0.12),
  });
  p1.drawText('Primary Contact Email: finance.director@acmecorp.com', {
    x: 60,
    y: 380,
    size: 10.5,
    font: fontReg,
    color: rgb(0.2, 0.12, 0.12),
  });
  p1.drawText('Direct Phone Number: +91 98765-43210  |  Office: (415) 555-0199', {
    x: 60,
    y: 360,
    size: 10.5,
    font: fontReg,
    color: rgb(0.2, 0.12, 0.12),
  });
  p1.drawText('Corporate Account Number: 4532-8910-2244-7788  |  Tax ID: 123-45-6789', {
    x: 60,
    y: 340,
    size: 10.5,
    font: fontReg,
    color: rgb(0.2, 0.12, 0.12),
  });

  // Performance Table
  p1.drawText('4. Financial Breakdown (Q1 – Q4)', {
    x: 44,
    y: 280,
    size: 13,
    font: fontBold,
    color: rgb(0.12, 0.16, 0.24),
  });
  const cols = ['Quarter', 'Revenue', 'Growth', 'Status'];
  const rows = [
    ['Q1 2026', '$245,000', '+18.4%', 'Verified'],
    ['Q2 2026', '$312,500', '+27.5%', 'Verified'],
    ['Q3 2026', '$389,000', '+24.5%', 'Audited'],
    ['Q4 2026', '$460,200', '+18.3%', 'Projected'],
  ];
  const colX = [44, 180, 315, 430];
  const colW = [136, 135, 115, 121];
  p1.drawRectangle({ x: 44, y: 244, width: 507, height: 24, color: rgb(0.14, 0.22, 0.36) });
  cols.forEach((c, idx) => {
    p1.drawText(c, { x: colX[idx] + 8, y: 252, size: 10, font: fontBold, color: rgb(1, 1, 1) });
  });
  rows.forEach((row, rIdx) => {
    const ry = 220 - rIdx * 24;
    p1.drawRectangle({
      x: 44,
      y: ry,
      width: 507,
      height: 24,
      color: rIdx % 2 === 0 ? rgb(0.98, 0.99, 1) : rgb(0.94, 0.96, 0.99),
      borderColor: rgb(0.84, 0.87, 0.92),
      borderWidth: 0.5,
    });
    row.forEach((val, cIdx) => {
      p1.drawText(val, { x: colX[cIdx] + 8, y: ry + 8, size: 9.5, font: fontReg, color: rgb(0.15, 0.18, 0.24) });
    });
  });

  p1.drawText('Page 1 — Generated by PDF Studio Pro', { x: 44, y: 36, size: 8.5, font: fontReg, color: rgb(0.5, 0.54, 0.6) });

  // Page 2
  const p2 = doc.addPage([595.28, 841.89]);
  p2.drawRectangle({ x: 0, y: 760, width: 595.28, height: 81.89, color: rgb(0.1, 0.32, 0.28) });
  p2.drawText('DESIGN, SIGNATURES & APPROVAL WORKFLOW', {
    x: 44,
    y: 794,
    size: 18,
    font: fontBold,
    color: rgb(1, 1, 1),
  });
  p2.drawText('Use Shapes, Freehand Drawing, Digital Signatures, Fillable Forms & Stamps below.', {
    x: 44,
    y: 774,
    size: 10.5,
    font: fontReg,
    color: rgb(0.78, 0.95, 0.9),
  });

  p2.drawText('Approval Sign-Off Section', { x: 44, y: 710, size: 14, font: fontBold, color: rgb(0.12, 0.18, 0.22) });
  p2.drawText('Authorized Signatory Name: ____________________________', { x: 44, y: 675, size: 11, font: fontReg, color: rgb(0.2, 0.22, 0.26) });
  p2.drawText('Signature Date: _____________________', { x: 44, y: 645, size: 11, font: fontReg, color: rgb(0.2, 0.22, 0.26) });

  p2.drawRectangle({
    x: 44,
    y: 520,
    width: 240,
    height: 95,
    borderColor: rgb(0.65, 0.72, 0.8),
    borderWidth: 1,
    borderDashArray: [4, 3],
  });
  p2.drawText('Place Digital Signature Here', { x: 92, y: 565, size: 10, font: fontReg, color: rgb(0.5, 0.56, 0.64) });

  p2.drawRectangle({
    x: 310,
    y: 520,
    width: 240,
    height: 95,
    borderColor: rgb(0.65, 0.72, 0.8),
    borderWidth: 1,
    borderDashArray: [4, 3],
  });
  p2.drawText('Place Official Stamp Here', { x: 368, y: 565, size: 10, font: fontReg, color: rgb(0.5, 0.56, 0.64) });

  p2.drawText('Page 2 — Generated by PDF Studio Pro', { x: 44, y: 36, size: 8.5, font: fontReg, color: rgb(0.5, 0.54, 0.6) });

  doc.setTitle('Quarterly Enterprise Report 2026');
  doc.setAuthor('PDF Studio Pro');
  doc.setSubject('Interactive Sample PDF for True Editing & Redaction');
  doc.setKeywords(['PDF Studio', 'MuPDF', 'Hindi', 'Redaction']);
  return new Uint8Array(await doc.save());
}

// =========================================================================
// PAGE ORGANIZATION & CROP OPERATIONS
// =========================================================================

export function parsePageRange(rangeStr: string, totalPages: number): number[] {
  const clean = rangeStr.trim().toLowerCase();
  if (!clean || clean === 'all') {
    return Array.from({ length: totalPages }, (_, i) => i);
  }
  if (clean === 'odd') {
    return Array.from({ length: totalPages }, (_, i) => i).filter((i) => (i + 1) % 2 === 1);
  }
  if (clean === 'even') {
    return Array.from({ length: totalPages }, (_, i) => i).filter((i) => (i + 1) % 2 === 0);
  }
  const indices = new Set<number>();
  for (const part of clean.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    if (trimmed.includes('-')) {
      const [aStr, bStr] = trimmed.split('-');
      const a = Math.max(1, parseInt(aStr, 10) || 1);
      const b = Math.min(totalPages, parseInt(bStr, 10) || totalPages);
      for (let p = Math.min(a, b); p <= Math.max(a, b); p++) indices.add(p - 1);
    } else {
      const p = parseInt(trimmed, 10);
      if (p >= 1 && p <= totalPages) indices.add(p - 1);
    }
  }
  return Array.from(indices).sort((a, b) => a - b);
}

export async function insertBlankPageAt(
  bytes: Uint8Array,
  atIndex: number,
  width = 595.28,
  height = 841.89
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  doc.insertPage(Math.max(0, Math.min(atIndex, doc.getPageCount())), [width, height]);
  return new Uint8Array(await doc.save());
}

export async function deletePagesFromPdf(bytes: Uint8Array, pageIndices: number[]): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const total = doc.getPageCount();
  const sortedDesc = [...new Set(pageIndices)]
    .filter((i) => i >= 0 && i < total)
    .sort((a, b) => b - a);
  if (sortedDesc.length >= total) {
    throw new Error('Cannot delete all pages from a PDF document.');
  }
  for (const idx of sortedDesc) {
    doc.removePage(idx);
  }
  return new Uint8Array(await doc.save());
}

export async function duplicatePageInPdf(bytes: Uint8Array, pageIndex: number): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const [copied] = await doc.copyPages(doc, [pageIndex]);
  doc.insertPage(pageIndex + 1, copied);
  return new Uint8Array(await doc.save());
}

export async function rotatePagesInPdf(
  bytes: Uint8Array,
  pageIndices: number[],
  deltaDegrees: 90 | 180 | 270
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  for (const idx of pageIndices) {
    const page = doc.getPage(idx);
    if (!page) continue;
    const current = page.getRotation().angle;
    page.setRotation(degrees((current + deltaDegrees) % 360));
  }
  return new Uint8Array(await doc.save());
}

export async function reorderPagesInPdf(bytes: Uint8Array, newOrder: number[]): Promise<Uint8Array> {
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const out = await PDFDocument.create();
  const copied = await out.copyPages(src, newOrder);
  for (const p of copied) out.addPage(p);
  return new Uint8Array(await out.save());
}

export async function reversePageOrderInPdf(bytes: Uint8Array): Promise<Uint8Array> {
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const count = src.getPageCount();
  const order = Array.from({ length: count }, (_, i) => count - 1 - i);
  return reorderPagesInPdf(bytes, order);
}

export async function extractPagesFromPdf(bytes: Uint8Array, pageIndices: number[]): Promise<Uint8Array> {
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const out = await PDFDocument.create();
  const valid = pageIndices.filter((i) => i >= 0 && i < src.getPageCount());
  const copied = await out.copyPages(src, valid);
  for (const p of copied) out.addPage(p);
  return new Uint8Array(await out.save());
}

export async function mergePdfs(pdfList: Uint8Array[]): Promise<Uint8Array> {
  const merged = await PDFDocument.create();
  for (const bytes of pdfList) {
    const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const indices = src.getPageIndices();
    const copied = await merged.copyPages(src, indices);
    for (const p of copied) merged.addPage(p);
  }
  return new Uint8Array(await merged.save());
}

export async function splitPdfByEveryN(
  bytes: Uint8Array,
  pagesPerChunk: number
): Promise<Array<{ name: string; bytes: Uint8Array }>> {
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const total = src.getPageCount();
  const n = Math.max(1, pagesPerChunk);
  const parts: Array<{ name: string; bytes: Uint8Array }> = [];
  for (let start = 0; start < total; start += n) {
    const end = Math.min(total, start + n);
    const out = await PDFDocument.create();
    const indices = Array.from({ length: end - start }, (_, k) => start + k);
    const copied = await out.copyPages(src, indices);
    for (const p of copied) out.addPage(p);
    parts.push({
      name: `part_${start + 1}_to_${end}.pdf`,
      bytes: new Uint8Array(await out.save()),
    });
  }
  return parts;
}

export async function splitScannedSpreads(bytes: Uint8Array): Promise<Uint8Array> {
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const out = await PDFDocument.create();
  const total = src.getPageCount();
  for (let i = 0; i < total; i++) {
    const [leftPage, rightPage] = await out.copyPages(src, [i, i]);
    const { width, height } = leftPage.getSize();
    const halfW = width / 2;
    leftPage.setCropBox(0, 0, halfW, height);
    leftPage.setMediaBox(0, 0, halfW, height);
    rightPage.setCropBox(halfW, 0, halfW, height);
    rightPage.setMediaBox(halfW, 0, halfW, height);
    out.addPage(leftPage);
    out.addPage(rightPage);
  }
  return new Uint8Array(await out.save());
}

export async function cropPagesInPdf(
  bytes: Uint8Array,
  pageIndices: number[],
  rectTopLeft: { x: number; y: number; width: number; height: number }
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  for (const idx of pageIndices) {
    const page = doc.getPage(idx);
    if (!page) continue;
    const { width: pageW, height: pageH } = page.getSize();
    const cx = Math.max(0, Math.min(pageW - 10, rectTopLeft.x));
    const cw = Math.max(10, Math.min(pageW - cx, rectTopLeft.width));
    const ch = Math.max(10, Math.min(pageH, rectTopLeft.height));
    const cyBottom = Math.max(0, pageH - rectTopLeft.y - ch);
    page.setCropBox(cx, cyBottom, cw, ch);
    page.setMediaBox(cx, cyBottom, cw, ch);
  }
  return new Uint8Array(await doc.save());
}

export async function autoTrimWhiteMargins(bytes: Uint8Array, pageIndices: number[]): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  for (const idx of pageIndices) {
    const page = doc.getPage(idx);
    if (!page) continue;
    const { height: pageH } = page.getSize();
    const [bx, by, bw, bh] = detectContentBounds(bytes, idx);
    const cyBottom = Math.max(0, pageH - by - bh);
    page.setCropBox(bx, cyBottom, bw, bh);
    page.setMediaBox(bx, cyBottom, bw, bh);
  }
  return new Uint8Array(await doc.save());
}

export async function resizePagesInPdf(
  bytes: Uint8Array,
  pageIndices: number[],
  targetWidth: number,
  targetHeight: number
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  for (const idx of pageIndices) {
    const page = doc.getPage(idx);
    if (!page) continue;
    const { width, height } = page.getSize();
    const scaleX = targetWidth / width;
    const scaleY = targetHeight / height;
    const scale = Math.min(scaleX, scaleY);
    page.setSize(targetWidth, targetHeight);
    page.scaleContent(scale, scale);
  }
  return new Uint8Array(await doc.save());
}

// =========================================================================
// WATERMARK, HEADERS/FOOTERS & BATES NUMBERING
// =========================================================================

export async function applyWatermarkToPdf(
  bytes: Uint8Array,
  config: WatermarkConfig,
  nodeFontsDir?: string
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  doc.registerFontkit(fontkit);
  const indices = parsePageRange(config.pageRange, doc.getPageCount());
  const [r, g, b] = hexToRgbArray(config.color);

  let font;
  let embeddedImg;
  if (config.kind === 'text') {
    const fBytes = await loadFontBytesForText('Noto Sans', 'bold', 'normal', config.text, nodeFontsDir);
    font = await doc.embedFont(fBytes, { subset: true });
  } else if (config.imageSrc) {
    const b64 = config.imageSrc.split(',')[1] || '';
    const bin = typeof atob === 'function' ? atob(b64) : Buffer.from(b64, 'base64').toString('binary');
    const imgBytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) imgBytes[i] = bin.charCodeAt(i);
    embeddedImg = imgBytes[0] === 0xff ? await doc.embedJpg(imgBytes) : await doc.embedPng(imgBytes);
  }

  for (const idx of indices) {
    const page = doc.getPage(idx);
    const { width, height } = page.getSize();

    if (config.kind === 'text' && font) {
      let tw = config.text.length * config.fontSize * 0.55;
      try {
        tw = font.widthOfTextAtSize(config.text, config.fontSize);
      } catch {
        // fallback
      }
      if (config.position === 'tiled') {
        for (let x = 40; x < width; x += Math.max(180, tw + 70)) {
          for (let y = 60; y < height; y += 160) {
            page.drawText(config.text, {
              x,
              y,
              size: config.fontSize * 0.65,
              font,
              color: rgb(r, g, b),
              opacity: config.opacity,
              rotate: degrees(config.rotation),
            });
          }
        }
      } else {
        const yPos =
          config.position === 'top'
            ? height - 80
            : config.position === 'bottom'
            ? 60
            : height / 2;
        page.drawText(config.text, {
          x: Math.max(24, (width - tw) / 2),
          y: yPos,
          size: config.fontSize,
          font,
          color: rgb(r, g, b),
          opacity: config.opacity,
          rotate: degrees(config.rotation),
        });
      }
    } else if (embeddedImg) {
      const dims = embeddedImg.scaleToFit(width * 0.45, height * 0.45);
      page.drawImage(embeddedImg, {
        x: (width - dims.width) / 2,
        y: (height - dims.height) / 2,
        width: dims.width,
        height: dims.height,
        opacity: config.opacity,
        rotate: degrees(config.rotation),
      });
    }
  }

  return new Uint8Array(await doc.save());
}

export async function applyHeadersAndFooters(
  bytes: Uint8Array,
  config: HeaderFooterConfig,
  nodeFontsDir?: string
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  doc.registerFontkit(fontkit);
  const allText = `${config.headerLeft}${config.headerCenter}${config.headerRight}${config.footerLeft}${config.footerCenter}${config.footerRight}`;
  const fBytes = await loadFontBytesForText('Noto Sans', 'normal', 'normal', allText || 'Page', nodeFontsDir);
  const font = await doc.embedFont(fBytes, { subset: true });
  const [r, g, b] = hexToRgbArray(config.color);
  const total = doc.getPageCount();
  const dateStr = new Date().toLocaleDateString();

  const expand = (tpl: string, pageNum: number) =>
    tpl
      .replace(/\{page\}/gi, String(pageNum))
      .replace(/\{total\}/gi, String(total))
      .replace(/\{date\}/gi, dateStr);

  for (let i = 0; i < total; i++) {
    const page = doc.getPage(i);
    const { width, height } = page.getSize();
    const pNum = config.startPage + i;
    const m = config.margin || 28;
    const sz = config.fontSize || 9;

    const drawAligned = (text: string, align: 'left' | 'center' | 'right', y: number) => {
      if (!text.trim()) return;
      let tw = text.length * sz * 0.5;
      try {
        tw = font.widthOfTextAtSize(text, sz);
      } catch {
        // fallback
      }
      const x = align === 'left' ? m : align === 'center' ? (width - tw) / 2 : width - m - tw;
      page.drawText(text, { x, y, size: sz, font, color: rgb(r, g, b) });
    };

    drawAligned(expand(config.headerLeft, pNum), 'left', height - m);
    drawAligned(expand(config.headerCenter, pNum), 'center', height - m);
    drawAligned(expand(config.headerRight, pNum), 'right', height - m);
    drawAligned(expand(config.footerLeft, pNum), 'left', m - sz * 0.3);
    drawAligned(expand(config.footerCenter, pNum), 'center', m - sz * 0.3);
    drawAligned(expand(config.footerRight, pNum), 'right', m - sz * 0.3);
  }

  return new Uint8Array(await doc.save());
}

export async function applyBatesNumbering(
  bytes: Uint8Array,
  config: BatesConfig,
  nodeFontsDir?: string
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  doc.registerFontkit(fontkit);
  const fBytes = await loadFontBytesForText('Noto Sans Mono', 'normal', 'normal', '0123456789', nodeFontsDir);
  const font = await doc.embedFont(fBytes, { subset: true });
  const [r, g, b] = hexToRgbArray(config.color);

  for (let i = 0; i < doc.getPageCount(); i++) {
    const page = doc.getPage(i);
    const { width, height } = page.getSize();
    const numStr = String(config.startNumber + i).padStart(config.digits, '0');
    const label = `${config.prefix}${numStr}${config.suffix}`;
    let tw = label.length * config.fontSize * 0.6;
    try {
      tw = font.widthOfTextAtSize(label, config.fontSize);
    } catch {
      // fallback
    }
    let x = width - tw - 28;
    let y = 20;
    if (config.position === 'bottom-left') x = 28;
    else if (config.position === 'bottom-center') x = (width - tw) / 2;
    else if (config.position === 'top-left') {
      x = 28;
      y = height - 28;
    } else if (config.position === 'top-right') {
      x = width - tw - 28;
      y = height - 28;
    }
    page.drawText(label, { x, y, size: config.fontSize, font, color: rgb(r, g, b) });
  }

  return new Uint8Array(await doc.save());
}

// =========================================================================
// CONVERSIONS: PDF -> DOCX / XLSX / PPTX / IMAGES / HTML / SVG / TXT
// AND DOCX / XLSX / IMAGES / TXT / HTML -> PDF
// =========================================================================

export async function convertPdfToDocx(bytes: Uint8Array, title = 'Document'): Promise<Uint8Array> {
  const pages = extractFullDocumentText(bytes);
  const children: Paragraph[] = [
    new Paragraph({
      text: title,
      heading: HeadingLevel.HEADING_1,
    }),
  ];

  for (const p of pages) {
    children.push(
      new Paragraph({
        text: `Page ${p.pageIndex + 1}`,
        heading: HeadingLevel.HEADING_2,
      })
    );
    const lines = p.text.split(/\r?\n/);
    for (const line of lines) {
      if (line.trim()) {
        children.push(new Paragraph({ children: [new TextRun(line)] }));
      }
    }
  }

  const docxDoc = new DocxDocument({
    sections: [{ children }],
  });
  if (typeof window !== 'undefined' && typeof Blob !== 'undefined') {
    const blob = await Packer.toBlob(docxDoc);
    return new Uint8Array(await blob.arrayBuffer());
  }
  const buf = await Packer.toBuffer(docxDoc);
  return new Uint8Array(buf);
}

export function convertPdfToXlsx(bytes: Uint8Array): Uint8Array {
  const wb = XLSX.utils.book_new();
  const pages = extractFullDocumentText(bytes);
  for (const p of pages) {
    const blocks = extractPageTextBlocks(bytes, p.pageIndex);
    // Group blocks by approximate Y row (within 6pt) to reconstruct tabular rows!
    const sorted = [...blocks].sort((a, b) => a.y - b.y || a.x - b.x);
    const rows: string[][] = [];
    let currentY = -999;
    let currentRow: Array<{ x: number; text: string }> = [];

    for (const blk of sorted) {
      if (Math.abs(blk.y - currentY) > 7) {
        if (currentRow.length > 0) {
          currentRow.sort((a, b) => a.x - b.x);
          rows.push(currentRow.map((c) => c.text.trim()));
        }
        currentRow = [{ x: blk.x, text: blk.text }];
        currentY = blk.y;
      } else {
        currentRow.push({ x: blk.x, text: blk.text });
      }
    }
    if (currentRow.length > 0) {
      currentRow.sort((a, b) => a.x - b.x);
      rows.push(currentRow.map((c) => c.text.trim()));
    }
    const ws = XLSX.utils.aoa_to_sheet(rows.length > 0 ? rows : [[p.text]]);
    XLSX.utils.book_append_sheet(wb, ws, `Page_${p.pageIndex + 1}`);
  }
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  return new Uint8Array(out);
}

export async function convertPdfToPptx(bytes: Uint8Array, pageCount: number): Promise<Uint8Array> {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_16x9';
  for (let i = 0; i < pageCount; i++) {
    const bmp = renderPagePixmap(bytes, i, 1.5, 'normal');
    let bin = '';
    for (let k = 0; k < bmp.pngBytes.length; k++) bin += String.fromCharCode(bmp.pngBytes[k]);
    const b64 = typeof btoa === 'function' ? btoa(bin) : Buffer.from(bmp.pngBytes).toString('base64');
    const slide = pptx.addSlide();
    slide.addImage({
      data: `image/png;base64,${b64}`,
      x: 0.2,
      y: 0.2,
      w: 9.6,
      h: 5.2,
      sizing: { type: 'contain', w: 9.6, h: 5.2 },
    });
  }
  const buf = (await pptx.write({ outputType: 'uint8array' })) as Uint8Array;
  return new Uint8Array(buf);
}

export async function exportPdfPagesAsImagesZip(
  bytes: Uint8Array,
  pageCount: number,
  format: 'png' | 'jpg' | 'webp' = 'png',
  scale = 2
): Promise<Uint8Array> {
  const zip = new JSZip();
  for (let i = 0; i < pageCount; i++) {
    const bmp = renderPagePixmap(bytes, i, scale, 'normal');
    if (format === 'png' || typeof document === 'undefined') {
      zip.file(`page_${String(i + 1).padStart(3, '0')}.png`, bmp.pngBytes);
    } else {
      const canvas = document.createElement('canvas');
      canvas.width = bmp.width;
      canvas.height = bmp.height;
      const ctx = canvas.getContext('2d')!;
      ctx.putImageData(new ImageData(new Uint8ClampedArray(bmp.rgba), bmp.width, bmp.height), 0, 0);
      const mime = format === 'jpg' ? 'image/jpeg' : 'image/webp';
      const dataUrl = canvas.toDataURL(mime, 0.92);
      const b64 = dataUrl.split(',')[1];
      zip.file(`page_${String(i + 1).padStart(3, '0')}.${format}`, b64, { base64: true });
    }
  }
  return zip.generateAsync({ type: 'uint8array' });
}

export function convertPdfToHtml(bytes: Uint8Array, title = 'Document'): string {
  const pages = extractFullDocumentText(bytes);
  const body = pages
    .map(
      (p) =>
        `<section class="pdf-page" data-page="${p.pageIndex + 1}"><h2>Page ${p.pageIndex + 1}</h2><pre>${p.text
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')}</pre></section>`
    )
    .join('\n');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>body{font-family:system-ui,sans-serif;max-width:840px;margin:2rem auto;padding:0 1rem;background:#f8fafc;color:#0f172a}.pdf-page{background:#fff;padding:2rem;margin-bottom:1.5rem;border-radius:8px;box-shadow:0 1px 4px rgba(0,0,0,.08)}pre{white-space:pre-wrap;font-family:inherit;line-height:1.6}</style></head><body><h1>${title}</h1>${body}</body></html>`;
}

export function convertPdfToSvg(bytes: Uint8Array, pageIndex: number): string {
  // Genuine vector SVG output directly via MuPDF DocumentWriter (real <path> & <text> nodes!)
  return exportPageToVectorSvg(bytes, pageIndex);
}

export async function convertImagesToPdf(
  files: Array<{ bytes: Uint8Array; mimeType: string; name: string }>
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (const f of files) {
    const isJpg = f.mimeType.includes('jpeg') || f.mimeType.includes('jpg') || (f.bytes[0] === 0xff && f.bytes[1] === 0xd8);
    let img;
    if (isJpg) {
      img = await doc.embedJpg(f.bytes);
    } else if (f.bytes[0] === 0x89 && f.bytes[1] === 0x50) {
      img = await doc.embedPng(f.bytes);
    } else if (typeof document !== 'undefined') {
      // Convert WebP/SVG/etc. to PNG via canvas
      const blob = new Blob([f.bytes as BlobPart], { type: f.mimeType });
      const url = URL.createObjectURL(blob);
      const el = await new Promise<HTMLImageElement>((res, rej) => {
        const i = new Image();
        i.onload = () => res(i);
        i.onerror = rej;
        i.src = url;
      });
      const c = document.createElement('canvas');
      c.width = el.naturalWidth || 800;
      c.height = el.naturalHeight || 600;
      c.getContext('2d')!.drawImage(el, 0, 0);
      URL.revokeObjectURL(url);
      const b64 = c.toDataURL('image/png').split(',')[1];
      const bin = atob(b64);
      const pngBytes = new Uint8Array(bin.length);
      for (let k = 0; k < bin.length; k++) pngBytes[k] = bin.charCodeAt(k);
      img = await doc.embedPng(pngBytes);
    } else {
      continue;
    }
    const page = doc.addPage([img.width, img.height]);
    page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
  }
  return new Uint8Array(await doc.save());
}

export async function convertTextToPdf(
  text: string,
  title = 'Converted Document',
  nodeFontsDir?: string
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const fBytes = await loadFontBytesForText('Noto Sans', 'normal', 'normal', text, nodeFontsDir);
  const bBytes = await loadFontBytesForText('Noto Sans', 'bold', 'normal', title, nodeFontsDir);
  const font = await doc.embedFont(fBytes, { subset: true });
  const fontBold = await doc.embedFont(bBytes, { subset: true });

  const pageW = 595.28;
  const pageH = 841.89;
  const margin = 48;
  const maxW = pageW - margin * 2;
  const size = 11;
  const lineH = 16;

  let page = doc.addPage([pageW, pageH]);
  let y = pageH - margin;
  page.drawText(title, { x: margin, y: y - 16, size: 16, font: fontBold, color: rgb(0.1, 0.16, 0.28) });
  y -= 42;

  const paragraphs = text.split(/\r?\n/);
  for (const para of paragraphs) {
    if (!para.trim()) {
      y -= lineH * 0.7;
      continue;
    }
    const words = para.split(/\s+/);
    let line = '';
    for (const word of words) {
      const cand = line ? `${line} ${word}` : word;
      let w = cand.length * size * 0.55;
      try {
        w = font.widthOfTextAtSize(cand, size);
      } catch {
        // fallback
      }
      if (w > maxW && line) {
        if (y < margin + lineH) {
          page = doc.addPage([pageW, pageH]);
          y = pageH - margin;
        }
        page.drawText(line, { x: margin, y, size, font, color: rgb(0.12, 0.14, 0.18) });
        y -= lineH;
        line = word;
      } else {
        line = cand;
      }
    }
    if (line) {
      if (y < margin + lineH) {
        page = doc.addPage([pageW, pageH]);
        y = pageH - margin;
      }
      page.drawText(line, { x: margin, y, size, font, color: rgb(0.12, 0.14, 0.18) });
      y -= lineH;
    }
  }

  doc.setTitle(title);
  return new Uint8Array(await doc.save());
}

export async function convertDocxToPdf(
  docxBytes: Uint8Array,
  title = 'Word Document',
  nodeFontsDir?: string
): Promise<Uint8Array> {
  const result = await mammoth.extractRawText({ arrayBuffer: docxBytes.slice().buffer });
  return convertTextToPdf(result.value || '(Empty Document)', title, nodeFontsDir);
}

export async function convertXlsxToPdf(
  xlsxBytes: Uint8Array,
  title = 'Spreadsheet',
  nodeFontsDir?: string
): Promise<Uint8Array> {
  const wb = XLSX.read(xlsxBytes, { type: 'array' });
  const parts: string[] = [];
  for (const name of wb.SheetNames) {
    parts.push(`=== Sheet: ${name} ===`);
    const csv = XLSX.utils.sheet_to_csv(wb.Sheets[name]);
    parts.push(csv);
    parts.push('');
  }
  return convertTextToPdf(parts.join('\n'), title, nodeFontsDir);
}

export async function convertHtmlToPdf(
  html: string,
  title = 'HTML Document',
  nodeFontsDir?: string
): Promise<Uint8Array> {
  const stripped = html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<\/(p|div|h1|h2|h3|h4|li|tr|br)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/[ \t]+/g, ' ')
    .trim();
  return convertTextToPdf(stripped || '(Empty HTML)', title, nodeFontsDir);
}

// =========================================================================
// DOCUMENT COMPARISON (TEXT DIFF + VISUAL PIXEL DIFF)
// =========================================================================

export interface PageDiffResult {
  pageIndex: number;
  addedWords: number;
  removedWords: number;
  diffParts: Array<{ value: string; added?: boolean; removed?: boolean }>;
  pixelDiffPercent: number;
  overlayDataUrl?: string;
}

export function compareTwoPdfs(bytesA: Uint8Array, bytesB: Uint8Array): PageDiffResult[] {
  const textA = extractFullDocumentText(bytesA);
  const textB = extractFullDocumentText(bytesB);
  const maxPages = Math.max(textA.length, textB.length);
  const results: PageDiffResult[] = [];

  for (let i = 0; i < maxPages; i++) {
    const a = textA[i]?.text || '';
    const b = textB[i]?.text || '';
    const parts = diffWords(a, b);
    let addedWords = 0;
    let removedWords = 0;
    for (const p of parts) {
      const count = p.value.trim().split(/\s+/).filter(Boolean).length;
      if (p.added) addedWords += count;
      if (p.removed) removedWords += count;
    }

    let pixelDiffPercent = 0;
    let overlayDataUrl: string | undefined;

    if (i < textA.length && i < textB.length) {
      const bmpA = renderPagePixmap(bytesA, i, 1, 'normal');
      const bmpB = renderPagePixmap(bytesB, i, 1, 'normal');
      const w = Math.min(bmpA.width, bmpB.width);
      const h = Math.min(bmpA.height, bmpB.height);
      const totalPixels = Math.max(1, w * h);
      let changed = 0;
      const outRgba = new Uint8ClampedArray(w * h * 4);

      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const iA = (y * bmpA.width + x) * 4;
          const iB = (y * bmpB.width + x) * 4;
          const iO = (y * w + x) * 4;
          const dr = Math.abs(bmpA.rgba[iA] - bmpB.rgba[iB]);
          const dg = Math.abs(bmpA.rgba[iA + 1] - bmpB.rgba[iB + 1]);
          const db = Math.abs(bmpA.rgba[iA + 2] - bmpB.rgba[iB + 2]);
          if (dr + dg + db > 28) {
            changed++;
            // Highlight visual diff in vivid magenta/red
            outRgba[iO] = 239;
            outRgba[iO + 1] = 68;
            outRgba[iO + 2] = 68;
            outRgba[iO + 3] = 220;
          } else {
            // Faded grayscale base
            const lum = Math.round(bmpB.rgba[iB] * 0.3 + bmpB.rgba[iB + 1] * 0.59 + bmpB.rgba[iB + 2] * 0.11);
            const faded = Math.min(255, Math.round(lum * 0.35 + 165));
            outRgba[iO] = faded;
            outRgba[iO + 1] = faded;
            outRgba[iO + 2] = faded;
            outRgba[iO + 3] = 255;
          }
        }
      }
      pixelDiffPercent = Math.round((changed / totalPixels) * 10000) / 100;

      if (typeof document !== 'undefined') {
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        canvas.getContext('2d')!.putImageData(new ImageData(outRgba, w, h), 0, 0);
        overlayDataUrl = canvas.toDataURL('image/png');
      }
    } else {
      pixelDiffPercent = 100;
    }

    results.push({
      pageIndex: i,
      addedWords,
      removedWords,
      diffParts: parts.map((p) => ({ value: p.value, added: p.added, removed: p.removed })),
      pixelDiffPercent,
      overlayDataUrl,
    });
  }

  return results;
}

// =========================================================================
// ACCESSIBILITY & PREFLIGHT CHECKER
// =========================================================================

export function runAccessibilityAndPreflight(
  bytes: Uint8Array,
  metadata: { title: string; language: string }
): AccessibilityIssue[] {
  const issues: AccessibilityIssue[] = [];
  const report = inspectPdfInternals(bytes, 0);

  if (!metadata.title || !metadata.title.trim()) {
    issues.push({
      id: 'a11y-title',
      severity: 'error',
      rule: 'PDF/UA 7.1 — Document Title',
      message: 'Document is missing a Title in metadata (required for screen readers & PDF/UA).',
      fixable: true,
    });
  } else {
    issues.push({
      id: 'a11y-title-ok',
      severity: 'pass',
      rule: 'PDF/UA 7.1 — Document Title',
      message: `Document title set: "${metadata.title}"`,
    });
  }

  if (!metadata.language || !metadata.language.trim()) {
    issues.push({
      id: 'a11y-lang',
      severity: 'warning',
      rule: 'PDF/UA 7.2 — Document Language',
      message: 'Primary document language (e.g., "en" or "hi") is not set.',
      fixable: true,
    });
  } else {
    issues.push({
      id: 'a11y-lang-ok',
      severity: 'pass',
      rule: 'PDF/UA 7.2 — Document Language',
      message: `Primary language set: "${metadata.language}"`,
    });
  }

  if (!report.isTagged) {
    issues.push({
      id: 'a11y-tagged',
      severity: 'warning',
      rule: 'PDF/UA 7.1 — Tagged Structure Tree',
      message: 'Document has no /StructTreeRoot tags. Add headings/reading order metadata for full PDF/UA compliance.',
    });
  } else {
    issues.push({
      id: 'a11y-tagged-ok',
      severity: 'pass',
      rule: 'PDF/UA 7.1 — Tagged Structure Tree',
      message: 'PDF contains a valid logical structure tree.',
    });
  }

  const unembeddedFonts = report.fontsOnPage.filter((f) => !f.embedded);
  if (unembeddedFonts.length > 0) {
    issues.push({
      id: 'preflight-fonts',
      severity: 'warning',
      rule: 'PDF/A — Font Embedding',
      message: `${unembeddedFonts.length} font(s) on page 1 are not embedded (${unembeddedFonts.map((f) => f.name).join(', ')}).`,
    });
  } else {
    issues.push({
      id: 'preflight-fonts-ok',
      severity: 'pass',
      rule: 'PDF/A — Font Embedding',
      message: `All ${report.fontsOnPage.length} fonts detected on page 1 are embedded.`,
    });
  }

  if (report.hasJavaScript) {
    issues.push({
      id: 'sec-js',
      severity: 'error',
      rule: 'Security — Active JavaScript',
      message: 'Document contains embedded JavaScript actions. Use Security Center → Sanitize to strip.',
      fixable: true,
    });
  }

  // Detect scanned/blank pages
  const allTexts = extractFullDocumentText(bytes);
  for (const p of allTexts) {
    if (p.text.trim().length < 5) {
      const pRep = inspectPdfInternals(bytes, p.pageIndex);
      if (pRep.imagesOnPage > 0) {
        issues.push({
          id: `ocr-needed-${p.pageIndex}`,
          severity: 'warning',
          rule: 'Searchability — Scanned Page Detected',
          message: `Page ${p.pageIndex + 1} has ${pRep.imagesOnPage} image(s) and no selectable text. Run OCR Studio to make it searchable & editable.`,
          pageIndex: p.pageIndex,
        });
      } else {
        issues.push({
          id: `blank-page-${p.pageIndex}`,
          severity: 'info',
          rule: 'Preflight — Blank Page',
          message: `Page ${p.pageIndex + 1} appears blank.`,
          pageIndex: p.pageIndex,
        });
      }
    }
  }

  return issues;
}

// =========================================================================
// BATCH PROCESSING ENGINE
// =========================================================================

export type BatchOperation =
  | { kind: 'compress' }
  | { kind: 'watermark'; config: WatermarkConfig }
  | { kind: 'bates'; config: BatesConfig }
  | { kind: 'rotate'; degrees: 90 | 180 | 270 }
  | { kind: 'redact-regex'; pattern: string }
  | { kind: 'sanitize' }
  | { kind: 'to-docx' }
  | { kind: 'to-txt' };

export async function runBatchProcess(
  files: Array<{ name: string; bytes: Uint8Array }>,
  operation: BatchOperation,
  renamePrefix = '',
  renameSuffix = ''
): Promise<Uint8Array> {
  const zip = new JSZip();
  let runningBates = operation.kind === 'bates' ? operation.config.startNumber : 1;

  for (const file of files) {
    const baseName = file.name.replace(/\.pdf$/i, '');
    const outStem = `${renamePrefix}${baseName}${renameSuffix}`;

    if (operation.kind === 'compress') {
      const out = applySecurityAndOptimization(file.bytes, {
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
        linearize: true,
        compress: true,
      });
      zip.file(`${outStem}.pdf`, out);
    } else if (operation.kind === 'watermark') {
      const out = await applyWatermarkToPdf(file.bytes, operation.config);
      zip.file(`${outStem}.pdf`, out);
    } else if (operation.kind === 'bates') {
      const doc = await PDFDocument.load(file.bytes, { ignoreEncryption: true });
      const count = doc.getPageCount();
      const out = await applyBatesNumbering(file.bytes, {
        ...operation.config,
        startNumber: runningBates,
      });
      runningBates += count;
      zip.file(`${outStem}.pdf`, out);
    } else if (operation.kind === 'rotate') {
      const doc = await PDFDocument.load(file.bytes, { ignoreEncryption: true });
      const out = await rotatePagesInPdf(file.bytes, doc.getPageIndices(), operation.degrees);
      zip.file(`${outStem}.pdf`, out);
    } else if (operation.kind === 'redact-regex') {
      const matches = searchDocument(file.bytes, operation.pattern, { regex: true });
      const redMap = new Map<number, Array<{ rect: [number, number, number, number]; fillColor: [number, number, number] }>>();
      for (const m of matches) {
        const list = redMap.get(m.pageIndex) || [];
        list.push({
          rect: [m.bbox[0], m.bbox[1], m.bbox[0] + m.bbox[2], m.bbox[1] + m.bbox[3]],
          fillColor: [0, 0, 0],
        });
        redMap.set(m.pageIndex, list);
      }
      const out = applyTrueContentStreamMutations(file.bytes, new Map(), redMap);
      zip.file(`${outStem}_redacted.pdf`, out);
    } else if (operation.kind === 'sanitize') {
      const out = applySecurityAndOptimization(file.bytes, {
        encryptAes256: false,
        allowPrint: true,
        allowCopy: true,
        allowEdit: true,
        allowAnnotate: true,
        allowForm: true,
        sanitizeMetadata: true,
        removeJavaScript: true,
        removeAttachments: true,
        flattenAnnotations: true,
        flattenForms: true,
        linearize: false,
        compress: true,
      });
      zip.file(`${outStem}_sanitized.pdf`, out);
    } else if (operation.kind === 'to-docx') {
      const out = await convertPdfToDocx(file.bytes, baseName);
      zip.file(`${outStem}.docx`, out);
    } else if (operation.kind === 'to-txt') {
      const text = extractFullDocumentText(file.bytes)
        .map((p) => `--- Page ${p.pageIndex + 1} ---\n${p.text}`)
        .join('\n\n');
      zip.file(`${outStem}.txt`, text);
    }
  }

  return zip.generateAsync({ type: 'uint8array' });
}
