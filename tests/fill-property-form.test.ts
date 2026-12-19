import 'regenerator-runtime/runtime';
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { registerCustomFont } from '../src/engine/fontManager';
import {
  extractPageTextBlocks,
  inspectOpenedPdf,
  renderPagePixmap,
} from '../src/engine/mupdfEngine';
import { compileDocumentToPdf } from '../src/engine/pdfCompiler';
import type { CanvasObject, DocumentTab, NewTextObject } from '../src/types/pdf';

const SRC_PDF = process.env.TEST_PROPERTY_PDF || '';
const OUT_PDF = path.join(os.tmpdir(), 'property-return-filled.pdf');
const PREVIEW_DIR = path.join(os.tmpdir(), 'prop_filled_pages');

describe.skipIf(!SRC_PDF || !fs.existsSync(SRC_PDF))('Fill Property-Return-Form seamlessly', () => {
  it('fills every blank across all pages with native transparent Verdana text and verifies visually', async () => {
    // Register exact Windows Verdana & Verdana-Bold TTF fonts into our PDF Studio FontManager!
    const verdanaReg = new Uint8Array(fs.readFileSync('C:\\Windows\\Fonts\\verdana.ttf'));
    const verdanaBold = new Uint8Array(fs.readFileSync('C:\\Windows\\Fonts\\verdanab.ttf'));
    registerCustomFont({ id: 'win-verdana', name: 'Verdana', fileName: 'verdana.ttf', bytes: verdanaReg });
    registerCustomFont({ id: 'win-verdanab', name: 'Verdana-Bold', fileName: 'verdanab.ttf', bytes: verdanaBold });

    const rawBytes = new Uint8Array(fs.readFileSync(SRC_PDF));
    const info = inspectOpenedPdf(rawBytes);

    // Extract existing text blocks on Pages 1, 2, 3 for TRUE content-stream replacement of dotted blanks!
    const p0Blocks = extractPageTextBlocks(rawBytes, 0);
    const p1Blocks = extractPageTextBlocks(rawBytes, 1);
    const p2Blocks = extractPageTextBlocks(rawBytes, 2);

    const replaceBlock = (
      blocks: typeof p0Blocks,
      matchSubstr: string,
      newText: string,
      fontFamily: 'Verdana' | 'Verdana-Bold' = 'Verdana',
      fontSize?: number
    ) => {
      const blk = blocks.find((b) => b.text.includes(matchSubstr));
      expect(blk, `Expected block containing "${matchSubstr}"`).toBeDefined();
      blk!.text = newText;
      blk!.fontFamily = fontFamily;
      blk!.fontWeight = fontFamily === 'Verdana-Bold' ? 'bold' : 'normal';
      if (fontSize) blk!.fontSize = fontSize;
      blk!.color = '#000000';
      blk!.backgroundColor = 'transparent';
      blk!.modified = true;
    };

    // === PAGE 1 INLINE BLANKS (True content-stream replacement — removes dots cleanly!) ===
    replaceBlock(p0Blocks, 'Year.........................', 'Year : 2026', 'Verdana-Bold', 10);
    replaceBlock(
      p0Blocks,
      'son/daughter/wife of',
      'I, Rajesh Kumar Sharma, son of Shri Mohan Lal Sharma,',
      'Verdana',
      10
    );
    replaceBlock(
      p0Blocks,
      'belonging to',
      'aged 38 years, belonging to Bihar Administrative Service (B.A.S.)',
      'Verdana',
      10
    );
    replaceBlock(
      p0Blocks,
      'presently working as',
      'service and presently working as Deputy Secretary, Finance Dept., Patna',
      'Verdana',
      10
    );

    // === PAGE 2 HEADER BLANK ("on …………………..") ===
    replaceBlock(p1Blocks, 'on …', 'on 31/03/2026', 'Verdana-Bold', 8);

    // === PAGE 3 BOTTOM DECLARATION BLANKS (True content-stream replacement!) ===
    replaceBlock(p2Blocks, 'Signature .........', 'Signature :  Rajesh Kumar Sharma', 'Verdana', 10);
    replaceBlock(p2Blocks, 'Name of Employee:', 'Name of Employee: Rajesh Kumar Sharma', 'Verdana', 10);
    replaceBlock(p2Blocks, 'Place:....', 'Place: Patna', 'Verdana', 10);
    replaceBlock(p2Blocks, 'Designation:....', 'Designation: Deputy Secretary', 'Verdana', 10);
    replaceBlock(p2Blocks, 'Date:....', 'Date: 18/12/2026', 'Verdana', 10);
    replaceBlock(p2Blocks, 'Department:....', 'Department: Finance Department', 'Verdana', 10);

    // Helper for transparent, native-matched Verdana text inside table cells & boxes
    let z = 1;
    const objects: CanvasObject[] = [];
    const addCellText = (
      pageIndex: number,
      x: number,
      y: number,
      width: number,
      height: number,
      text: string,
      opts?: { size?: number; align?: 'left' | 'center' | 'right'; bold?: boolean; pad?: number }
    ) => {
      const obj: NewTextObject = {
        id: `fill-${pageIndex}-${z}`,
        type: 'text',
        subKind: 'box',
        pageIndex,
        layerId: 'layer-default',
        x,
        y,
        width,
        height,
        rotation: 0,
        opacity: 1,
        locked: false,
        visible: true,
        zIndex: z++,
        text,
        fontFamily: opts?.bold ? 'Verdana-Bold' : 'Verdana',
        fontSize: opts?.size ?? 8.2,
        fontWeight: opts?.bold ? 'bold' : 'normal',
        fontStyle: 'normal',
        color: '#000000',
        backgroundColor: 'transparent', // 100% transparent — blends natively with PDF paper & gridlines!
        borderColor: 'transparent',
        borderWidth: 0,
        borderRadius: 0,
        padding: opts?.pad ?? 3,
        underline: false,
        strikethrough: false,
        superscript: false,
        subscript: false,
        textAlign: opts?.align ?? 'left',
        lineHeight: 1.22,
        letterSpacing: 0,
        direction: 'ltr',
        autoFit: false,
      };
      objects.push(obj);
    };

    // =========================================================================
    // PAGE 1 — TABLE A: MOVABLE ASSETS
    // Cols: Self (192..297, w=105), Spouse (297..362, w=65), Dep1 (362..419, w=57),
    //       Dep2 (419..482, w=63), Dep3 (482..539, w=57)
    // =========================================================================
    const p1Cols = [
      { x: 193, w: 103 }, // Self
      { x: 298, w: 63 },  // Spouse
      { x: 363, w: 55 },  // Dep-1
      { x: 420, w: 61 },  // Dep-2
      { x: 483, w: 55 },  // Dep-3
    ];
    const p1Rows: Array<{ y: number; h: number; vals: string[] }> = [
      // (i) Cash
      { y: 315, h: 23, vals: ['Rs. 45,000/-', 'Rs. 25,000/-', 'Nil', 'Nil', 'N/A'] },
      // (ii) Deposits in Banks / NBFCs
      {
        y: 340,
        h: 82,
        vals: [
          'SBI Main Br. Patna\nSB A/c: Rs. 4,85,000\nFD: Rs. 6,00,000/-',
          'PNB Boring Rd.\nSB: Rs. 2,10,000\nFD: Rs. 3,50,000',
          'SBI Minor A/c\nRs. 85,000/-',
          'SBI Minor A/c\nRs. 60,000/-',
          'N/A',
        ],
      },
      // (iii) Bonds, Debentures and Shares
      {
        y: 425,
        h: 60,
        vals: [
          'SBI Bluechip MF:\nRs. 2,40,000/-\nNSC: Rs. 1,50,000',
          'HDFC Midcap MF:\nRs. 1,25,000/-',
          'Nil',
          'Nil',
          'N/A',
        ],
      },
      // (iv) Other financial institutions, NSS, Postal Savings, LIC
      {
        y: 487,
        h: 70,
        vals: [
          'PPF A/c Patna GPO:\nRs. 7,20,000/-\nLIC Policy #5124:\nSA Rs. 10,00,000',
          'LIC Jeevan Anand\nSA Rs. 5,00,000\nPPF: Rs. 2,40,000',
          'Sukanya / PPF:\nRs. 1,10,000/-',
          'Sukanya Samriddhi\nRs. 1,45,000/-',
          'N/A',
        ],
      },
      // (v) Motor Vehicles
      {
        y: 560,
        h: 47,
        vals: [
          'Maruti Baleno (2022)\nReg: BR-01-FP-4582\nVal: Rs. 6,80,000',
          'Honda Activa 6G\nBR-01-EM-2190\nRs. 55,000/-',
          'Nil',
          'Nil',
          'N/A',
        ],
      },
      // (vi) Jewellery
      {
        y: 609,
        h: 59,
        vals: [
          'Gold Ring & Chain\n30 grams\nVal: Rs. 2,25,000',
          'Gold Ornaments\n180g (Rs. 13.5L)\nSilver 500g (45k)',
          'Gold Chain 10g\nRs. 75,000/-',
          'Gold Earrings 10g\nRs. 75,000/-',
          'N/A',
        ],
      },
      // (vii) Other assets
      {
        y: 671,
        h: 46,
        vals: ['Laptop & Household\nItems: Rs. 1,20,000', 'Nil', 'Nil', 'Nil', 'N/A'],
      },
    ];
    for (const row of p1Rows) {
      row.vals.forEach((txt, ci) => {
        addCellText(0, p1Cols[ci].x, row.y, p1Cols[ci].w, row.h, txt, { size: ci === 0 ? 8 : 7.5 });
      });
    }

    // =========================================================================
    // PAGE 2 — TABLE B: IMMOVABLE ASSETS
    // Cols: Self (225..298, w=73), Spouse (298..362, w=64), Dep1 (362..419, w=57),
    //       Dep2 (419..475, w=56), Dep3 (475..539, w=64)
    // =========================================================================
    const p2Cols = [
      { x: 226, w: 71 },
      { x: 299, w: 62 },
      { x: 363, w: 55 },
      { x: 420, w: 54 },
      { x: 476, w: 62 },
    ];
    const p2Rows: Array<{ y: number; h: number; vals: string[] }> = [
      // (i) Agricultural Land
      {
        y: 129,
        h: 71,
        vals: [
          'Bihta, Patna\nKhata 142, Plot 89\n1.25 Acre (Joint)\nRs. 18,00,000/-',
          'Nil',
          'Nil',
          'Nil',
          'N/A',
        ],
      },
      // (ii) Non-Agricultural Land
      {
        y: 202,
        h: 72,
        vals: [
          'Danapur, Patna\nPlot No. 214/B\n1800 Sq. Ft.\nRs. 24,00,000/-',
          'Phulwari Sharif\nPlot No. 76\n1200 Sq. Ft.\nRs. 14,50,000',
          'Nil',
          'Nil',
          'N/A',
        ],
      },
      // (iii) Buildings
      { y: 276, h: 107, vals: ['Nil', 'Nil', 'Nil', 'Nil', 'N/A'] },
      // (iv) Houses / Apartments
      {
        y: 386,
        h: 106,
        vals: [
          'Kankarbagh, Patna\nFlat 402, Surya Apt.\n1450 Sq. Ft.\n50% Joint Share\nRs. 58,00,000/-',
          '50% Joint Owner\nFlat 402, Surya\nApt., Kankarbagh,\nPatna',
          'Nil',
          'Nil',
          'N/A',
        ],
      },
      // (v) Others
      { y: 495, h: 23, vals: ['Nil', 'Nil', 'Nil', 'Nil', 'N/A'] },
    ];
    for (const row of p2Rows) {
      row.vals.forEach((txt, ci) => {
        addCellText(1, p2Cols[ci].x, row.y, p2Cols[ci].w, row.h, txt, { size: 7.5 });
      });
    }

    // =========================================================================
    // PAGE 2 — TABLE (2): LIABILITIES (Cols: 256..412 w=156, 412..528 w=116)
    // =========================================================================
    const p2LiabRows: Array<{ y: number; h: number; bank: string; amt: string }> = [
      { y: 618, h: 13, bank: 'SBI Home Loan, Bailey Road, Patna', amt: 'Rs. 14,20,000/-' },
      { y: 632, h: 23, bank: 'Nil', amt: 'Nil' },
      { y: 657, h: 46, bank: 'Building Construction Dept., Bihar', amt: 'Nil (No Dues)' },
      { y: 706, h: 35, bank: 'Patna Municipal Corp. (Water)', amt: 'Nil (Paid up to date)' },
      { y: 743, h: 46, bank: 'SBPDCL Patna Electricity', amt: 'Nil (Paid up to date)' },
    ];
    for (const r of p2LiabRows) {
      addCellText(1, 258, r.y, 152, r.h, r.bank, { size: r.h <= 14 ? 7.5 : 8.2, pad: r.h <= 14 ? 1.5 : 3 });
      addCellText(1, 414, r.y, 112, r.h, r.amt, { size: r.h <= 14 ? 7.5 : 8.2, pad: r.h <= 14 ? 1.5 : 3 });
    }

    // =========================================================================
    // PAGE 3 — TABLE (2) CONTINUED: LIABILITIES & TAXES
    // =========================================================================
    const p3LiabRows: Array<{ y: number; h: number; bank: string; amt: string }> = [
      { y: 70, h: 23, bank: 'BSNL Patna Telecom District', amt: 'Nil' },
      { y: 95, h: 46, bank: 'State Transport Dept., Bihar', amt: 'Nil' },
      { y: 144, h: 23, bank: 'Nil', amt: 'Nil' },
      { y: 169, h: 70, bank: 'Income Tax Dept., Circle-2, Patna\nITR Filed up to AY 2025-26\nPAN: ABCPK4829M', amt: 'Nil\n(All Tax Paid)' },
      { y: 242, h: 46, bank: 'Not Applicable', amt: 'Nil' },
      { y: 291, h: 35, bank: 'Not Applicable', amt: 'Nil' },
      { y: 327, h: 13, bank: 'Patna Municipal Corporation', amt: 'Nil (Paid 2025-26)' },
    ];
    for (const r of p3LiabRows) {
      addCellText(2, 258, r.y, 152, r.h, r.bank, { size: r.h <= 14 ? 7.5 : 8.2, pad: r.h <= 14 ? 1.5 : 3 });
      addCellText(2, 414, r.y, 112, r.h, r.amt, { size: r.h <= 14 ? 7.5 : 8.2, pad: r.h <= 14 ? 1.5 : 3 });
    }

    // =========================================================================
    // PAGE 3 — SECTION C: PERSONAL DETAIL VECTOR BOXES (Exact Coordinates!)
    // =========================================================================
    // GPF/CPF/PRAN No. box: x=216, y=381..403
    addCellText(2, 220, 384, 180, 18, 'PRAN-110045892314', { size: 9.5, bold: true });

    // Gender box: x=216, y=407, w=40, h=18
    addCellText(2, 216, 408, 40, 17, 'M', { size: 10, align: 'center', bold: true });

    // Date of Birth (DD/MM/YYYY) — 8 exact boxes: 1 5 0 8 1 9 8 7
    const dobBoxes = [
      { x: 216, w: 28, ch: '1' },
      { x: 243, w: 30, ch: '5' },
      { x: 272, w: 30, ch: '0' },
      { x: 301, w: 30, ch: '8' },
      { x: 330, w: 30, ch: '1' },
      { x: 360, w: 30, ch: '9' },
      { x: 389, w: 30, ch: '8' },
      { x: 418, w: 30, ch: '7' },
    ];
    for (const db of dobBoxes) {
      addCellText(2, db.x, 440, db.w, 18, db.ch, { size: 10.5, align: 'center', bold: true });
    }

    // Class/Group box: x=216, y=482, w=63, h=20
    addCellText(2, 216, 484, 63, 18, 'A', { size: 10, align: 'center', bold: true });

    // Cadre box: x=216, y=512, w=289, h=17
    addCellText(2, 219, 513, 282, 16, 'B.A.S. - Bihar Administrative Service', { size: 9, pad: 2 });

    // Home District box: x=211, y=575, w=172, h=19
    addCellText(2, 214, 577, 166, 17, 'Patna, Bihar', { size: 9.5, pad: 2 });

    // Sign each page bottom-right lightly as instructed by Page 4 Note ("Please sign each page")
    for (const pIdx of [0, 1, 3]) {
      addCellText(pIdx, 405, 804, 150, 18, 'Sd/- Rajesh K. Sharma', { size: 8.5, align: 'right' });
    }

    const tab: DocumentTab = {
      id: 'prop-fill',
      name: 'Property-Return-Form-2013.pdf',
      pdfBytes: rawBytes,
      version: 1,
      pageCount: info.pageCount,
      currentPage: 0,
      pages: info.pages,
      extractedTexts: { 0: p0Blocks, 1: p1Blocks, 2: p2Blocks },
      objects,
      layers: [{ id: 'layer-default', name: 'Filled Form Text', visible: true, locked: false, opacity: 1 }],
      activeLayerId: 'layer-default',
      bookmarks: info.bookmarks,
      attachments: info.attachments,
      metadata: {
        ...info.metadata,
        title: 'Declaration of Assets and Liabilities (Filled 2026)',
        author: 'Rajesh Kumar Sharma',
      },
      permissions: info.permissions,
      redactionAudit: [],
      checkpoints: [],
      wasRepaired: info.wasRepaired,
      isEncrypted: false,
      dirty: true,
      lastSavedAt: Date.now(),
      history: [],
      historyIndex: 0,
    };

    const filledBytes = await compileDocumentToPdf(tab);
    fs.writeFileSync(OUT_PDF, filledBytes);
    expect(fs.existsSync(OUT_PDF)).toBe(true);

    // Stage filled PDF into browser_sandbox/uploads so we can show it live inside PDF Studio Pro too!
    const uploadDir =
      'C:\\Users\\aryan\\.gemini\\antigravity\\brain\\2ff0d2f7-a807-4994-bd8d-6b479e7519f6\\browser_sandbox\\uploads';
    fs.mkdirSync(uploadDir, { recursive: true });
    fs.writeFileSync(path.join(uploadDir, 'Property-Return-Form-2013_filled.pdf'), filledBytes);

    // Render all 4 pages of the filled PDF to PNGs so we can visually inspect EVERY SINGLE PIXEL!
    fs.mkdirSync(PREVIEW_DIR, { recursive: true });
    for (let p = 0; p < 4; p++) {
      const bmp = renderPagePixmap(filledBytes, p, 1.8, 'normal');
      fs.writeFileSync(path.join(PREVIEW_DIR, `filled_page_${p + 1}.png`), bmp.pngBytes);
    }
  });
});
