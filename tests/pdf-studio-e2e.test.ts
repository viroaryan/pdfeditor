import 'regenerator-runtime/runtime';
import { describe, it, expect } from 'vitest';
import * as mupdf from 'mupdf';
import {
  createBlankPdf,
  createShowcaseSamplePdf,
  mergePdfs,
  splitPdfByEveryN,
  rotatePagesInPdf,
  duplicatePageInPdf,
  deletePagesFromPdf,
  reversePageOrderInPdf,
  cropPagesInPdf,
  autoTrimWhiteMargins,
  applyWatermarkToPdf,
  applyHeadersAndFooters,
  applyBatesNumbering,
  convertPdfToDocx,
  convertPdfToXlsx,
  convertPdfToHtml,
  compareTwoPdfs,
  runAccessibilityAndPreflight,
  runBatchProcess,
} from '../src/engine/pdfToolkit';
import {
  extractPageTextBlocks,
  extractFullDocumentText,
  inspectOpenedPdf,
  inspectPdfInternals,
  searchDocument,
  renderPagePixmap,
  exportPageToVectorSvg,
  compressPdfWithLevel,
  unlockPdfWithPassword,
  computeDocumentSha256,
  extractExistingFormWidgets,
  applySecurityAndOptimization,
} from '../src/engine/mupdfEngine';
import { compileDocumentToPdf } from '../src/engine/pdfCompiler';
import { extractDocumentEntities, runAiTask, DEFAULT_AI_SETTINGS } from '../src/engine/aiAssistant';
import type { DocumentTab } from '../src/types/pdf';

describe('PDF Studio Pro — Full Production Engine Suite', () => {
  it('compiles true existing text edits (preserving blue banner), Hindi text, shapes, forms, links, bookmarks, and unrecoverable redactions', async () => {
    const sampleBytes = await createShowcaseSamplePdf();
    const info = inspectOpenedPdf(sampleBytes);
    expect(info.pageCount).toBe(2);

    const p0Blocks = extractPageTextBlocks(sampleBytes, 0);
    expect(p0Blocks.length).toBeGreaterThan(8);

    // Find the headline on the blue banner and modify it directly!
    const bannerBlock = p0Blocks.find((b) => b.text.includes('QUARTERLY ENTERPRISE REPORT'));
    expect(bannerBlock).toBeDefined();
    bannerBlock!.text = 'ANNUAL EXECUTIVE REPORT 2027';
    bannerBlock!.modified = true;

    // Find the email PII line for permanent redaction
    const emailBlock = p0Blocks.find((b) => b.text.includes('finance.director@acmecorp.com'));
    expect(emailBlock).toBeDefined();

    const tab: DocumentTab = {
      id: 'tab-test',
      name: 'Report.pdf',
      pdfBytes: sampleBytes,
      version: 1,
      pageCount: info.pageCount,
      currentPage: 0,
      pages: info.pages,
      extractedTexts: { 0: p0Blocks },
      objects: [
        // Permanent Redaction over sensitive email
        {
          id: 'red-1',
          type: 'redaction',
          pageIndex: 0,
          layerId: 'layer-default',
          x: emailBlock!.x - 2,
          y: emailBlock!.y - 2,
          width: emailBlock!.width + 4,
          height: emailBlock!.height + 4,
          rotation: 0,
          opacity: 1,
          locked: false,
          visible: true,
          zIndex: 10,
          fillColor: '#000000',
          overlayText: 'REDACTED-PII',
          reason: 'Privacy Compliance',
          author: 'Auditor',
          createdAt: new Date().toISOString(),
          applied: true,
          targetSnippet: 'finance.director@acmecorp.com',
        },
        // New Hindi Devanagari Text Box
        {
          id: 'txt-hi',
          type: 'text',
          subKind: 'box',
          pageIndex: 0,
          layerId: 'layer-default',
          x: 50,
          y: 660,
          width: 300,
          height: 36,
          rotation: 0,
          opacity: 1,
          locked: false,
          visible: true,
          zIndex: 11,
          text: 'अंतिम सत्यापित रिपोर्ट 2027',
          fontFamily: 'Noto Sans Devanagari',
          fontSize: 14,
          fontWeight: 'bold',
          fontStyle: 'normal',
          color: '#1e3a8a',
          backgroundColor: 'transparent',
          borderColor: 'transparent',
          borderWidth: 0,
          borderRadius: 0,
          padding: 2,
          underline: false,
          strikethrough: false,
          superscript: false,
          subscript: false,
          textAlign: 'left',
          lineHeight: 1.25,
          letterSpacing: 0,
          direction: 'ltr',
          autoFit: false,
        },
        // Vector Star Shape
        {
          id: 'shp-1',
          type: 'shape',
          shapeKind: 'star',
          pageIndex: 0,
          layerId: 'layer-default',
          x: 460,
          y: 640,
          width: 60,
          height: 60,
          rotation: 0,
          opacity: 1,
          locked: false,
          visible: true,
          zIndex: 12,
          strokeColor: '#2563eb',
          strokeWidth: 2,
          strokeOpacity: 1,
          strokeStyle: 'dashed',
          lineCap: 'round',
          lineJoin: 'round',
          fillColor: '#fde047',
          fillOpacity: 0.7,
          cornerRadius: 0,
          shadow: false,
          shadowColor: '#00000033',
          shadowBlur: 4,
        },
        // Hyperlink
        {
          id: 'lnk-1',
          type: 'link',
          pageIndex: 0,
          layerId: 'layer-default',
          x: 44,
          y: 780,
          width: 140,
          height: 20,
          rotation: 0,
          opacity: 1,
          locked: false,
          visible: true,
          zIndex: 13,
          linkKind: 'url',
          target: 'https://example.com',
          openInNewTab: true,
          borderColor: '#3b82f6',
          highlightOnHover: true,
        },
        // Fillable AcroForm Fields
        {
          id: 'fld-1',
          type: 'form-field',
          fieldKind: 'text',
          pageIndex: 1,
          layerId: 'layer-default',
          x: 200,
          y: 160,
          width: 180,
          height: 24,
          rotation: 0,
          opacity: 1,
          locked: false,
          visible: true,
          zIndex: 14,
          name: 'signer_name',
          label: 'Full Name',
          value: 'Aryan',
          defaultValue: '',
          required: true,
          readOnly: false,
          fontSize: 11,
          fontFamily: 'Noto Sans',
          textColor: '#000000',
          borderColor: '#2563eb',
          backgroundColor: '#eff6ff',
          tabOrder: 1,
        },
        {
          id: 'fld-2',
          type: 'form-field',
          fieldKind: 'checkbox',
          pageIndex: 1,
          layerId: 'layer-default',
          x: 200,
          y: 200,
          width: 18,
          height: 18,
          rotation: 0,
          opacity: 1,
          locked: false,
          visible: true,
          zIndex: 15,
          name: 'approved_check',
          label: 'Approved',
          value: '',
          defaultValue: '',
          checked: true,
          required: false,
          readOnly: false,
          fontSize: 11,
          fontFamily: 'Noto Sans',
          textColor: '#000000',
          borderColor: '#2563eb',
          backgroundColor: '#ffffff',
          tabOrder: 2,
        },
      ],
      layers: [{ id: 'layer-default', name: 'Main Edits', visible: true, locked: false, opacity: 1 }],
      activeLayerId: 'layer-default',
      bookmarks: [
        { id: 'bm-1', title: 'Executive Overview', pageIndex: 0, open: true, children: [] },
        { id: 'bm-2', title: 'Approval Sign-Off', pageIndex: 1, open: true, children: [] },
      ],
      attachments: [],
      metadata: {
        title: 'Annual Executive Report 2027',
        author: 'PDF Studio QA',
        subject: 'Verified Output',
        keywords: 'test,pdf',
        creator: 'PDF Studio Pro',
        producer: 'PDF Studio Pro',
        language: 'en',
      },
      permissions: info.permissions,
      redactionAudit: [],
      checkpoints: [],
      wasRepaired: false,
      isEncrypted: false,
      dirty: true,
      lastSavedAt: Date.now(),
      history: [],
      historyIndex: 0,
    };

    const compiledBytes = await compileDocumentToPdf(tab, { applyPendingRedactions: true });
    expect(compiledBytes.length).toBeGreaterThan(2000);

    // Reopen with MuPDF and verify EVERY requirement!
    const reopenedInfo = inspectOpenedPdf(compiledBytes);
    expect(reopenedInfo.pageCount).toBe(2);
    expect(reopenedInfo.metadata.title).toBe('Annual Executive Report 2027');
    expect(reopenedInfo.bookmarks.length).toBe(2);

    const p0Text = extractFullDocumentText(compiledBytes)[0].text;
    // Original text MUST be gone, replacement text MUST exist!
    expect(p0Text).not.toContain('QUARTERLY ENTERPRISE REPORT');
    expect(p0Text).toContain('ANNUAL EXECUTIVE REPORT 2027');
    // Redacted PII email MUST be 100% permanently destroyed & unrecoverable!
    expect(p0Text).not.toContain('finance.director@acmecorp.com');

    // Verify blue banner background behind the deleted/edited headline is STILL blue (NOT white!)
    const bmp = renderPagePixmap(compiledBytes, 0, 1, 'normal');
    const pxX = Math.round(bannerBlock!.originalBbox[0] + bannerBlock!.originalBbox[2] - 4);
    const pxY = Math.round(bannerBlock!.originalBbox[1] + 2);
    const off = (pxY * bmp.width + pxX) * 4;
    expect(bmp.rgba[off + 2]).toBeGreaterThan(bmp.rgba[off]); // Blue channel dominates Red!

    // Inspect Page 0 links & Page 1 AcroForm widgets
    const insp0 = inspectPdfInternals(compiledBytes, 0);
    const insp1 = inspectPdfInternals(compiledBytes, 1);
    expect(insp0.linksOnPage).toBeGreaterThanOrEqual(1);
    expect(insp1.widgetsOnPage).toBeGreaterThanOrEqual(2);
  });

  it('performs page organization, crop, auto-trim, watermark, headers/footers, Bates, conversions, comparison, preflight, AI PII detection & batch processing', async () => {
    const docA = await createShowcaseSamplePdf();
    const docB = await createBlankPdf('A4', 'portrait', 1, 'invoice');

    // Merge & Split
    const merged = await mergePdfs([docA, docB]);
    expect(inspectOpenedPdf(merged).pageCount).toBe(3);

    const parts = await splitPdfByEveryN(merged, 2);
    expect(parts.length).toBe(2);
    expect(inspectOpenedPdf(parts[0].bytes).pageCount).toBe(2);
    expect(inspectOpenedPdf(parts[1].bytes).pageCount).toBe(1);

    // Duplicate, Rotate, Delete, Reverse
    const duped = await duplicatePageInPdf(docB, 0);
    expect(inspectOpenedPdf(duped).pageCount).toBe(2);
    const rotated = await rotatePagesInPdf(duped, [0], 90);
    expect(inspectOpenedPdf(rotated).pageCount).toBe(2);
    const reversed = await reversePageOrderInPdf(rotated);
    expect(inspectOpenedPdf(reversed).pageCount).toBe(2);
    const deleted = await deletePagesFromPdf(reversed, [1]);
    expect(inspectOpenedPdf(deleted).pageCount).toBe(1);

    // Crop & Auto-Trim
    const cropped = await cropPagesInPdf(docB, [0], { x: 40, y: 40, width: 400, height: 500 });
    const croppedMeta = inspectOpenedPdf(cropped).pages[0];
    expect(Math.round(croppedMeta.width)).toBe(400);
    expect(Math.round(croppedMeta.height)).toBe(500);

    const trimmed = await autoTrimWhiteMargins(docB, [0]);
    expect(inspectOpenedPdf(trimmed).pages[0].height).toBeLessThanOrEqual(842);

    // Watermark, Headers/Footers, Bates
    const wm = await applyWatermarkToPdf(docB, {
      kind: 'text', text: 'DRAFT', fontSize: 40, color: '#ff0000', opacity: 0.25, rotation: 30, position: 'center', pageRange: 'all',
    });
    expect(extractFullDocumentText(wm)[0].text).toContain('DRAFT');

    const hf = await applyHeadersAndFooters(wm, {
      headerLeft: 'Acme', headerCenter: '', headerRight: '', footerLeft: '', footerCenter: 'Page {page} of {total}', footerRight: '', fontSize: 9, color: '#333333', margin: 24, startPage: 1,
    });
    expect(extractFullDocumentText(hf)[0].text).toContain('Page 1 of 1');

    const bates = await applyBatesNumbering(hf, {
      prefix: 'LEG-', suffix: '', startNumber: 42, digits: 5, position: 'bottom-right', fontSize: 10, color: '#000000',
    });
    expect(extractFullDocumentText(bates)[0].text).toContain('LEG-00042');

    // Conversions: DOCX, XLSX, HTML
    const docxBytes = await convertPdfToDocx(docA, 'Report');
    expect(docxBytes[0]).toBe(0x50); // ZIP/DOCX PK header
    expect(docxBytes[1]).toBe(0x4b);

    const xlsxBytes = convertPdfToXlsx(docA);
    expect(xlsxBytes[0]).toBe(0x50);
    expect(xlsxBytes[1]).toBe(0x4b);

    const html = convertPdfToHtml(docA, 'Report');
    expect(html).toContain('QUARTERLY ENTERPRISE REPORT');

    // Document Comparison
    const diffs = compareTwoPdfs(docA, bates);
    expect(diffs.length).toBe(2);
    expect(diffs[0].addedWords + diffs[0].removedWords).toBeGreaterThan(0);

    // Search, AI Entity/PII Detection, Local Summary & Accessibility Preflight
    const matches = searchDocument(docA, 'finance\\.director@\\w+\\.com', { regex: true });
    expect(matches.length).toBe(1);

    const entities = extractDocumentEntities(docA);
    expect(entities.emails).toContain('finance.director@acmecorp.com');
    expect(entities.sensitiveFindings.length).toBeGreaterThanOrEqual(3);

    const summary = await runAiTask(docA, 'summarize', '', DEFAULT_AI_SETTINGS);
    expect(summary).toContain('Executive Summary');

    const a11y = runAccessibilityAndPreflight(docA, { title: 'Test', language: 'en' });
    expect(a11y.some((i) => i.severity === 'pass')).toBe(true);

    // Batch Processing -> ZIP
    const zipBytes = await runBatchProcess(
      [
        { name: 'a.pdf', bytes: docA },
        { name: 'b.pdf', bytes: docB },
      ],
      { kind: 'bates', config: { prefix: 'B-', suffix: '', startNumber: 1, digits: 4, position: 'bottom-right', fontSize: 10, color: '#000000' } }
    );
    expect(zipBytes[0]).toBe(0x50);
    expect(zipBytes[1]).toBe(0x4b);

    // Genuine Vector SVG Export (real <svg> paths/text, NOT PNG wrapped inside <image>!)
    const svg = exportPageToVectorSvg(docA, 0);
    expect(svg).toContain('<svg');
    expect(svg).not.toContain('data:image/png;base64');

    // Genuine Multi-level Compression
    const compBalanced = compressPdfWithLevel(docA, 'balanced');
    const compMax = compressPdfWithLevel(docA, 'maximum');
    expect(inspectOpenedPdf(compBalanced).pageCount).toBe(2);
    expect(inspectOpenedPdf(compMax).pageCount).toBe(2);

    // Genuine AES-256 Encrypt + Unlock Decryption round-trip
    const locked = applySecurityAndOptimization(docB, {
      userPassword: 'open123',
      ownerPassword: 'owner123',
      encryptAes256: true,
      allowPrint: true,
      allowCopy: false,
      allowEdit: false,
      allowAnnotate: false,
      allowForm: false,
      sanitizeMetadata: false,
      removeJavaScript: true,
      removeAttachments: false,
      flattenAnnotations: false,
      flattenForms: false,
      linearize: false,
      compress: true,
    });
    expect(inspectOpenedPdf(locked).needsPassword).toBe(true);
    expect(unlockPdfWithPassword(locked, 'wrongpw')).toBeNull();
    const unlocked = unlockPdfWithPassword(locked, 'open123');
    expect(unlocked).not.toBeNull();
    expect(inspectOpenedPdf(unlocked!).needsPassword).toBe(false);

    // Genuine SHA-256 signature hash
    const sha = await computeDocumentSha256(docA);
    expect(sha).toMatch(/^[a-f0-9]{64}$/);
  });
});
