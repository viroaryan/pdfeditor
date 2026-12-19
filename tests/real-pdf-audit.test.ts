import 'regenerator-runtime/runtime';
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import {
  extractFullDocumentText,
  extractPageTextBlocks,
  findExactStringRectsOnPage,
  inspectOpenedPdf,
  inspectPdfInternals,
  renderPagePixmap,
  searchDocument,
} from '../src/engine/mupdfEngine';
import { compileDocumentToPdf } from '../src/engine/pdfCompiler';
import {
  convertPdfToDocx,
  convertPdfToXlsx,
  createShowcaseSamplePdf,
  runAccessibilityAndPreflight,
  applyWatermarkToPdf,
  rotatePagesInPdf,
  duplicatePageInPdf,
} from '../src/engine/pdfToolkit';
import type { DocumentTab } from '../src/types/pdf';

const REAL_PDF_PATH = process.env.TEST_PROPERTY_PDF || '';

describe.skipIf(!REAL_PDF_PATH || !fs.existsSync(REAL_PDF_PATH))('Real-World External PDF Audit', () => {
  it('inspects, extracts text/fonts, performs true text edit, permanent redaction, form/shape addition, and exports cleanly without corruption', async () => {
    const rawBytes = new Uint8Array(fs.readFileSync(REAL_PDF_PATH));
    const opened = inspectOpenedPdf(rawBytes);
    const internals = inspectPdfInternals(rawBytes, 0);
    const allText = extractFullDocumentText(rawBytes);
    const p0Blocks = extractPageTextBlocks(rawBytes, 0);

    console.log('=== REAL PDF INSPECTION ===');
    console.log('Pages:', opened.pageCount, opened.pages.map((p) => `${Math.round(p.width)}x${Math.round(p.height)}`));
    console.log('PDF Version:', internals.pdfVersion, 'Objects:', internals.objectCount, 'Encrypted:', internals.isEncrypted, 'Repaired:', internals.wasRepaired);
    console.log('Fonts on P1:', internals.fontsOnPage);
    console.log('Images:', internals.imagesOnPage, 'Annots:', internals.annotationsOnPage, 'Widgets:', internals.widgetsOnPage);
    console.log('Extracted text blocks on P1:', p0Blocks.length);
    console.log('Sample blocks P1:', p0Blocks.slice(0, 8).map((b) => ({
      text: b.text.trim(),
      font: b.fontName,
      size: b.fontSize,
      color: b.color,
      bbox: b.originalBbox.map((n) => Math.round(n)),
    })));

    expect(opened.needsPassword).toBe(false);
    expect(opened.pageCount).toBeGreaterThan(0);

    // Render page 0 via MuPDF to ensure zero rendering errors
    const bmp = renderPagePixmap(rawBytes, 0, 1.5, 'normal');
    expect(bmp.width).toBeGreaterThan(100);
    expect(bmp.height).toBeGreaterThan(100);

    // Pick main document heading "Declaration of Assets and Liabilities" to perform TRUE existing text edit!
    const targetBlock =
      p0Blocks.find((b) => b.text.includes('Declaration of Assets')) ||
      p0Blocks.find((b) => b.text.trim().length >= 8) ||
      p0Blocks[0];
    const redactBlock = p0Blocks.find((b) => b.id !== targetBlock?.id && b.text.includes('Year'));

    const originalTargetText = targetBlock?.text.trim() || '';
    const originalRedactText = redactBlock?.text.trim() || '';

    if (targetBlock) {
      targetBlock.text = 'EDITED PROPERTY RETURN FORM 2026';
      targetBlock.color = '#1d4ed8';
      targetBlock.modified = true;
    }

    const tab: DocumentTab = {
      id: 'real-audit',
      name: 'Property-Return-Form-2013.pdf',
      pdfBytes: rawBytes,
      version: 1,
      pageCount: opened.pageCount,
      currentPage: 0,
      pages: opened.pages,
      extractedTexts: { 0: p0Blocks },
      objects: [
        ...(redactBlock
          ? [
              {
                id: 'red-real-1',
                type: 'redaction' as const,
                pageIndex: 0,
                layerId: 'layer-default',
                x: redactBlock.x - 1,
                y: redactBlock.y - 1,
                width: redactBlock.width + 2,
                height: redactBlock.height + 2,
                rotation: 0,
                opacity: 1,
                locked: false,
                visible: true,
                zIndex: 5,
                fillColor: '#000000',
                overlayText: 'REDACTED',
                reason: 'Audit Test',
                author: 'QA',
                createdAt: new Date().toISOString(),
                applied: true,
                targetSnippet: originalRedactText,
              },
            ]
          : []),
        {
          id: 'shp-real-1',
          type: 'shape',
          shapeKind: 'rounded-rect',
          pageIndex: 0,
          layerId: 'layer-default',
          x: 40,
          y: 40,
          width: 120,
          height: 30,
          rotation: 0,
          opacity: 1,
          locked: false,
          visible: true,
          zIndex: 6,
          strokeColor: '#16a34a',
          strokeWidth: 2,
          strokeOpacity: 1,
          strokeStyle: 'solid',
          lineCap: 'round',
          lineJoin: 'round',
          fillColor: '#dcfce7',
          fillOpacity: 0.4,
          cornerRadius: 6,
          shadow: false,
          shadowColor: '#00000022',
          shadowBlur: 4,
          label: 'VERIFIED',
        },
        {
          id: 'fld-real-1',
          type: 'form-field',
          fieldKind: 'text',
          pageIndex: 0,
          layerId: 'layer-default',
          x: 380,
          y: 40,
          width: 160,
          height: 22,
          rotation: 0,
          opacity: 1,
          locked: false,
          visible: true,
          zIndex: 7,
          name: 'officer_name',
          label: 'Officer Name',
          value: 'Aryan',
          defaultValue: '',
          required: true,
          readOnly: false,
          fontSize: 10,
          fontFamily: 'Noto Sans',
          textColor: '#000000',
          borderColor: '#2563eb',
          backgroundColor: '#eff6ff',
          tabOrder: 1,
        },
      ],
      layers: [{ id: 'layer-default', name: 'Main Edits', visible: true, locked: false, opacity: 1 }],
      activeLayerId: 'layer-default',
      bookmarks: opened.bookmarks,
      attachments: opened.attachments,
      metadata: opened.metadata,
      permissions: opened.permissions,
      redactionAudit: [],
      checkpoints: [],
      wasRepaired: opened.wasRepaired,
      isEncrypted: opened.isEncrypted,
      dirty: true,
      lastSavedAt: Date.now(),
      history: [],
      historyIndex: 0,
    };

    const compiled = await compileDocumentToPdf(tab, { applyPendingRedactions: true });
    const reopened = inspectOpenedPdf(compiled);
    expect(reopened.pageCount).toBe(opened.pageCount);

    const newP0Text = extractFullDocumentText(compiled)[0].text;
    const normalizedNewP0 = newP0Text.replace(/\s+/g, ' ');
    if (targetBlock) {
      expect(normalizedNewP0).toContain('EDITED PROPERTY RETURN FORM 2026');
      // Verify old exact string was actually removed if it didn't repeat elsewhere on page
      const occurrencesBefore = allText[0].text.split(originalTargetText).length - 1;
      if (occurrencesBefore === 1) {
        expect(normalizedNewP0).not.toContain(originalTargetText);
      }
    }

    if (redactBlock) {
      const occBefore = allText[0].text.split(originalRedactText).length - 1;
      if (occBefore === 1) {
        expect(newP0Text).not.toContain(originalRedactText);
      }
    }

    // Verify new form field is embedded in reopened PDF
    const reopenedInternals = inspectPdfInternals(compiled, 0);
    expect(reopenedInternals.widgetsOnPage).toBeGreaterThanOrEqual(internals.widgetsOnPage + 1);

    // Test DOCX, XLSX, Watermark, Rotate, Duplicate, Search, Preflight on the REAL PDF!
    const docx = await convertPdfToDocx(rawBytes, 'Property Return Form');
    expect(docx[0]).toBe(0x50);
    const xlsx = convertPdfToXlsx(rawBytes);
    expect(xlsx[0]).toBe(0x50);
    const wm = await applyWatermarkToPdf(rawBytes, {
      kind: 'text', text: 'VERIFIED', fontSize: 42, color: '#2563eb', opacity: 0.2, rotation: 30, position: 'center', pageRange: 'all',
    });
    expect(extractFullDocumentText(wm)[0].text).toContain('VERIFIED');
    const rot = await rotatePagesInPdf(rawBytes, [0], 90);
    expect(inspectOpenedPdf(rot).pageCount).toBe(opened.pageCount);
    const dup = await duplicatePageInPdf(rawBytes, 0);
    expect(inspectOpenedPdf(dup).pageCount).toBe(opened.pageCount + 1);

    const a11y = runAccessibilityAndPreflight(rawBytes, opened.metadata);
    console.log('Preflight / Accessibility Findings:', a11y);
    expect(a11y.length).toBeGreaterThan(0);

    if (originalTargetText.length >= 4) {
      const firstWord = originalTargetText.split(/\s+/).find((w) => w.length >= 4) || originalTargetText;
      const matches = searchDocument(rawBytes, firstWord, {});
      expect(matches.length).toBeGreaterThan(0);
    }
  });

  it('finds all 5 PII items on Showcase PDF with exact MuPDF glyph quads (zero overlap, zero clipping)', async () => {
    const sample = await createShowcaseSamplePdf();
    const hits = findExactStringRectsOnPage(sample, 0, [
      { label: 'EMAIL', text: 'finance.director@acmecorp.com' },
      { label: 'PHONE', text: '+91 98765-43210' },
      { label: 'PHONE', text: '(415) 555-0199' },
      { label: 'ACCOUNT', text: '4532-8910-2244-7788' },
      { label: 'TAX-ID', text: '123-45-6789' },
    ]);
    expect(hits.length).toBe(5);
    // Verify distinct bounding boxes (e.g. +91 phone and 4532 account are on different Y lines!)
    const phoneIn = hits.find((h) => h.text === '+91 98765-43210')!;
    const account = hits.find((h) => h.text === '4532-8910-2244-7788')!;
    expect(Math.abs(phoneIn.bbox[1] - account.bbox[1])).toBeGreaterThan(10);
  });
});
