import 'regenerator-runtime/runtime';
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as mupdf from 'mupdf';
import { PDFDocument, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';

describe('MuPDF WASM + pdf-lib True Editing Engine Verification', () => {
  it('performs true content-stream text deletion preserving colored background, re-inserts Hindi/English text, permanently redacts, and AES-256 encrypts', async () => {
    const fontsDir = path.resolve(process.cwd(), 'public/fonts');
    const notoSans = fs.readFileSync(path.join(fontsDir, 'NotoSans-Regular.ttf'));
    const notoDeva = fs.readFileSync(path.join(fontsDir, 'NotoSansDevanagari-Regular.ttf'));

    // 1. Build test PDF with colored yellow banner + English & Hindi text + sensitive secret
    const pdfDoc = await PDFDocument.create();
    pdfDoc.registerFontkit(fontkit);
    const fontEn = await pdfDoc.embedFont(notoSans);
    const fontHi = await pdfDoc.embedFont(notoDeva);
    const page = pdfDoc.addPage([600, 400]);

    // Yellow background banner behind text
    page.drawRectangle({
      x: 40,
      y: 280,
      width: 520,
      height: 80,
      color: rgb(1, 0.92, 0.4),
    });

    page.drawText('Original Headline Text', {
      x: 60,
      y: 315,
      size: 22,
      font: fontEn,
      color: rgb(0.1, 0.1, 0.1),
    });

    page.drawText('SECRET-SSN-123-45-6789', {
      x: 60,
      y: 200,
      size: 16,
      font: fontEn,
      color: rgb(0.8, 0, 0),
    });

    page.drawText('नमस्ते भारत', {
      x: 60,
      y: 120,
      size: 20,
      font: fontHi,
      color: rgb(0.05, 0.2, 0.6),
    });

    const initialBytes = await pdfDoc.save();

    // 2. Open with MuPDF WASM and extract structured text with exact coordinates
    const mDoc = mupdf.Document.openDocument(initialBytes, 'application/pdf').asPDF()!;
    expect(mDoc).not.toBeNull();
    const mPage = mDoc.loadPage(0) as mupdf.PDFPage;
    const stext = mPage.toStructuredText('preserve-whitespace');
    const rawText = stext.asText();
    expect(rawText).toContain('Original Headline Text');
    expect(rawText).toContain('SECRET-SSN-123-45-6789');

    const json = JSON.parse(stext.asJSON());
    expect(json.blocks.length).toBeGreaterThan(0);

    // Find exact bbox of "Original Headline Text" and "SECRET-SSN-123-45-6789"
    let headlineRect: [number, number, number, number] | null = null;
    let secretRect: [number, number, number, number] | null = null;
    for (const block of json.blocks) {
      if (block.type !== 'text') continue;
      for (const line of block.lines || []) {
        if (line.text?.includes('Original Headline')) {
          const b = line.bbox;
          headlineRect = [b.x, b.y, b.x + b.w, b.y + b.h];
        }
        if (line.text?.includes('SECRET-SSN')) {
          const b = line.bbox;
          secretRect = [b.x, b.y, b.x + b.w, b.y + b.h];
        }
      }
    }
    expect(headlineRect).not.toBeNull();
    expect(secretRect).not.toBeNull();

    // 3. TRUE CONTENT-STREAM TEXT DELETION (NO opaque box, preserves yellow banner!)
    const editAnnot = mPage.createAnnotation('Redact');
    editAnnot.setRect(headlineRect!);
    mPage.applyRedactions(
      false,
      mupdf.PDFPage.REDACT_IMAGE_NONE,
      mupdf.PDFPage.REDACT_LINE_ART_NONE,
      mupdf.PDFPage.REDACT_TEXT_REMOVE
    );

    // 4. TRUE PERMANENT REDACTION (black box, strips content permanently)
    const redactAnnot = mPage.createAnnotation('Redact');
    redactAnnot.setRect(secretRect!);
    redactAnnot.setColor([0, 0, 0]);
    mPage.applyRedactions(
      true,
      mupdf.PDFPage.REDACT_IMAGE_PIXELS,
      mupdf.PDFPage.REDACT_LINE_ART_REMOVE_IF_COVERED,
      mupdf.PDFPage.REDACT_TEXT_REMOVE
    );

    const strippedBytes = mDoc.saveToBuffer('garbage=4,compress').asUint8Array().slice();
    mDoc.destroy();

    // Verify original headline AND secret are permanently stripped, AND yellow background is preserved!
    const verifyDoc = mupdf.Document.openDocument(strippedBytes, 'application/pdf').asPDF()!;
    const verifyPage = verifyDoc.loadPage(0);
    const afterText = verifyPage.toStructuredText('preserve-whitespace').asText();
    expect(afterText).not.toContain('Original Headline');
    expect(afterText).not.toContain('SECRET-SSN');

    // Check pixel inside where headline used to be — must still be yellow (~255, ~235, ~102), NOT white or black!
    const pix = verifyPage.toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceRGB, false, true);
    const pixels = pix.getPixels();
    const stride = pix.getStride();
    const sampleX = Math.round((headlineRect![0] + headlineRect![2]) / 2);
    const sampleY = Math.round((headlineRect![1] + headlineRect![3]) / 2);
    const offset = sampleY * stride + sampleX * 3;
    const r = pixels[offset];
    const g = pixels[offset + 1];
    const b = pixels[offset + 2];
    expect(r).toBeGreaterThan(230);
    expect(g).toBeGreaterThan(200);
    expect(b).toBeLessThan(140);
    verifyDoc.destroy();

    // 5. Re-insert edited replacement text with pdf-lib + fontkit
    const editPdf = await PDFDocument.load(strippedBytes);
    editPdf.registerFontkit(fontkit);
    const embEn = await editPdf.embedFont(notoSans);
    const embHi = await editPdf.embedFont(notoDeva);
    const p0 = editPdf.getPage(0);
    p0.drawText('Updated Production Headline', {
      x: 60,
      y: 315,
      size: 22,
      font: embEn,
      color: rgb(0.05, 0.35, 0.15),
    });
    p0.drawText('संपादित हिंदी टेक्स्ट', {
      x: 60,
      y: 60,
      size: 18,
      font: embHi,
      color: rgb(0.4, 0.1, 0.5),
    });
    const finalBytes = await editPdf.save();

    // 6. Re-open & encrypt with AES-256 via MuPDF
    const encDoc = mupdf.Document.openDocument(finalBytes, 'application/pdf').asPDF()!;
    const finalText = encDoc.loadPage(0).toStructuredText('preserve-whitespace').asText();
    expect(finalText).toContain('Updated Production Headline');
    expect(finalText).not.toContain('Original Headline');
    expect(finalText).not.toContain('SECRET-SSN');

    const encryptedBytes = encDoc
      .saveToBuffer('garbage=4,compress,encrypt=aes-256,user-password=myuserpw,owner-password=myownerpw')
      .asUint8Array()
      .slice();
    encDoc.destroy();

    // Verify AES-256 password protection works
    const lockedDoc = mupdf.Document.openDocument(encryptedBytes, 'application/pdf');
    expect(lockedDoc.needsPassword()).toBe(true);
    expect(lockedDoc.authenticatePassword('wrong')).toBe(0);
    expect(lockedDoc.authenticatePassword('myuserpw')).toBeGreaterThan(0);
    lockedDoc.destroy();
  });
});
