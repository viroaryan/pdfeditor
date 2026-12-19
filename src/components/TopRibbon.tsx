import React, { useRef } from 'react';
import {
  FilePlus,
  FolderOpen,
  Download,
  Printer,
  Undo2,
  Redo2,
  MousePointer2,
  Hand,
  Type,
  FileEdit,
  Eraser,
  Square,
  PenTool,
  Image as ImageIcon,
  Crop,
  Highlighter,
  Underline,
  Strikethrough,
  MessageSquarePlus,
  Stamp,
  Signature,
  FormInput,
  Link2,
  Table2,
  Ruler,
  Search,
  ShieldAlert,
  Lock,
  Unlock,
  ScanText,
  Sparkles,
  Layers,
  GitCompare,
  Files,
  FileOutput,
  Moon,
  Sun,
  Command,
  Maximize2,
  Presentation,
  Trash2,
  Copy,
  ClipboardPaste,
  Paintbrush,
  RotateCw,
  Droplets,
  Hash,
  FileCheck2,
  Wrench,
  X,
  Plus,
  Grid,
  Magnet,
  Eye,
  Volume2,
  ZoomIn,
  ChevronDown,
  AlignLeft,
  AlignCenter,
  AlignRight,
  BringToFront,
  SendToBack,
  Group,
  Ungroup,
  Check,
  Minimize2,
  LayoutGrid,
  RotateCcw,
  HelpCircle,
  Wand2,
  Columns3,
  CheckSquare,
} from 'lucide-react';
import { getActiveTab, getDocWorkerKey, useEditorStore } from '../store/useEditorStore';
import type { RibbonTabId, ToolId } from '../types/pdf';
import { SHAPE_LIBRARY } from '../engine/shapePaths';
import {
  createShowcaseSamplePdf,
  rotatePagesInPdf,
  duplicatePageInPdf,
  deletePagesFromPdf,
  insertBlankPageAt,
  reversePageOrderInPdf,
  splitScannedSpreads,
} from '../engine/pdfToolkit';
import {
  repairPdfBytes,
  extractEmbeddedImagesFromPage,
  exportPageToVectorSvg,
  extractFullDocumentText,
} from '../engine/mupdfEngine';
import { findExactStringsAsync } from '../engine/workerClient';
import { compileDocumentToPdf } from '../engine/pdfCompiler';
import { readFileAsDataUrl, readFileAsUint8Array, triggerDownload } from '../utils/download';
import { BrandLogo } from './BrandLogo';
import { triggerHaptic } from '../utils/haptics';

const RIBBON_TABS: Array<{ id: RibbonTabId; label: string }> = [
  { id: 'file', label: 'File' },
  { id: 'edit', label: 'Edit' },
  { id: 'insert', label: 'Insert' },
  { id: 'annotate', label: 'Annotate' },
  { id: 'organize', label: 'Pages' },
  { id: 'forms', label: 'Forms' },
  { id: 'protect', label: 'Protect' },
  { id: 'convert', label: 'Convert' },
  { id: 'view', label: 'View' },
];

const TOOL_HELPERS: Partial<Record<ToolId, string>> = {
  select: 'Select (V) — Click, drag, resize, or rotate any added text, shape, image, or form object',
  hand: 'Pan (H) — Drag smoothly across zoomed PDF pages without moving objects',
  'edit-text': 'Edit Existing Text (T) — Modify, recolor, resize, move, or delete original PDF text directly inside the PDF stream',
  'add-text': 'Add Text (N) — Click anywhere on the page to type transparent or boxed text (supports English & Hindi)',
  checkmark: 'Checkmark (K) — Single-click anywhere to stamp a crisp ✓ checkmark on checkboxes & forms',
  eraser: 'Object Eraser (E) — Click any added annotation, shape, text, or drawing to remove it cleanly',
  whiteout: 'Whiteout (W) — Visually cover unwanted text or scan noise with paper-colored rectangles or brush',
  redact: 'Permanent Redact (R) — Draw over sensitive data or tap a line, then click Apply Redactions to destroy underlying bytes forever',
  shape: 'Vector Shapes (S) — Drag to draw crisp rectangles, arrows, callouts, flowchart symbols, or lines',
  draw: 'Freehand Draw (D) — Sketch notes, circles, or highlights with smooth pressure-sensitive strokes',
  crop: 'Crop Page — Drag crop box on page or auto-trim white margins cleanly',
  highlight: 'Highlight — Drag over text to add translucent marker highlights',
  underline: 'Underline — Draw clean underlines beneath text lines',
  squiggly: 'Squiggly — Add wavy review underlines',
  strikethrough: 'Strikethrough — Mark deleted text with strikeout lines',
  comment: 'Sticky Note — Click anywhere to drop a review comment thread',
  stamp: 'Stamp — Click to place Approved, Confidential, Draft, or Dynamic date stamps',
  form: 'Form Field — Drag to create interactive AcroForm fields (text, checkbox, radio, dropdown, signature)',
  link: 'Hyperlink — Drag to create clickable web URL or internal page jump links',
  table: 'Table — Click to drop an editable multi-row table onto the page',
  measure: 'Measure — Drag between two points to measure exact distance in pt, mm, cm, or inches',
  loupe: 'Loupe Magnifier — Hover over any area for a 2.5× precision zoom lens',
};

export const TopRibbon: React.FC = () => {
  const store = useEditorStore();
  const activeTab = getActiveTab(store);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imgInputRef = useRef<HTMLInputElement>(null);
  const fontInputRef = useRef<HTMLInputElement>(null);
  const [shapeMenuOpen, setShapeMenuOpen] = React.useState(false);
  const [exportMenuOpen, setExportMenuOpen] = React.useState(false);

  const handleOpenFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    for (const file of Array.from(files)) {
      const bytes = await readFileAsUint8Array(file);
      if (file.name.toLowerCase().endsWith('.pdf')) {
        const ok = await store.openPdfDocument(file.name, bytes);
        if (!ok) {
          const pw = window.prompt(`"${file.name}" is encrypted. Enter password:`);
          if (pw !== null) await store.openPdfDocument(file.name, bytes, pw);
        }
      } else {
        store.setActiveModal('convert');
      }
    }
    e.target.value = '';
  };

  const handleInsertImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeTab) return;
    const dataUrl = await readFileAsDataUrl(file);
    const img = new Image();
    img.onload = () => {
      const maxW = 220;
      const ratio = img.naturalHeight / Math.max(1, img.naturalWidth);
      const w = Math.min(maxW, img.naturalWidth);
      const h = w * ratio;
      store.addObject({
        id: `img-${Date.now().toString(36)}`,
        type: 'image',
        pageIndex: activeTab.currentPage,
        layerId: activeTab.activeLayerId,
        x: 64,
        y: 110,
        width: w,
        height: h,
        rotation: 0,
        opacity: 1,
        locked: false,
        visible: true,
        zIndex: activeTab.objects.length + 1,
        src: dataUrl,
        name: file.name,
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
        flipH: false,
        flipV: false,
        lockAspectRatio: true,
        borderColor: '#171717',
        borderWidth: 0,
        borderRadius: 0,
        shadow: false,
        maskShape: 'none',
        cropRect: { x: 0, y: 0, w: 1, h: 1 },
        filters: {
          brightness: 100,
          contrast: 100,
          saturation: 100,
          grayscale: false,
          blur: 0,
          sharpen: false,
          removeBgThreshold: 0,
        },
      });
      store.setActiveTool('select');
      store.setToast(`Inserted "${file.name}"`, 'success');
    };
    img.src = dataUrl;
    e.target.value = '';
  };

  const handleUploadCustomFont = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const bytes = await readFileAsUint8Array(file);
    const fontName = file.name.replace(/\.(ttf|otf)$/i, '');
    await store.addCustomFont({
      id: `font-${Date.now().toString(36)}`,
      name: fontName,
      fileName: file.name,
      bytes,
    });
    e.target.value = '';
  };

  const handleQuickSavePdf = async () => {
    if (!activeTab) return;
    triggerHaptic('medium');
    store.setBusy('Compiling PDF...');
    try {
      const bytes = await compileDocumentToPdf(activeTab);
      const outName = activeTab.name.replace(/\.pdf$/i, '') + '_edited.pdf';
      triggerDownload(bytes, outName, 'application/pdf');
      store.setToast(`Exported ${outName}`, 'success');
    } catch (err: any) {
      store.setToast(`Export failed: ${err?.message || 'error'}`, 'error');
    } finally {
      store.setBusy(null);
    }
  };

  const handleCommitEditsToStream = async () => {
    if (!activeTab) return;
    triggerHaptic('medium');
    store.setBusy('Committing changes into PDF stream...');
    try {
      const bytes = await compileDocumentToPdf(activeTab);
      store.replaceActivePdfBytes(bytes, true, true);
      store.setToast('Edits baked cleanly into PDF stream', 'success');
    } catch (err: any) {
      store.setToast(`Commit failed: ${err?.message || 'error'}`, 'error');
    } finally {
      store.setBusy(null);
    }
  };

  const handleAutoRedactPii = async () => {
    if (!activeTab) return;
    const pageBlocks = activeTab.extractedTexts[activeTab.currentPage] || [];
    const pageText = pageBlocks.filter((b) => !b.deleted).map((b) => b.text).join('\n');
    const patterns = [
      { label: 'EMAIL', re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
      { label: 'ACCOUNT', re: /\b\d{4}[-\s]\d{4}[-\s]\d{4}[-\s]\d{4}\b/g },
      { label: 'TAX-ID', re: /\b\d{3}-\d{2}-\d{4}\b/g },
      { label: 'PHONE', re: /(?:\+\d{1,3}[\s-]\d{5}[\s-]\d{5}|\(\d{3}\)\s?\d{3}[-\s]\d{4}|\+\d{1,3}[\s-]\d{10}\b)/g },
      { label: 'PAN', re: /\b[A-Z]{5}\d{4}[A-Z]\b/g },
    ];
    const needles: Array<{ label: string; text: string }> = [];
    for (const pat of patterns) {
      pat.re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = pat.re.exec(pageText)) !== null) {
        needles.push({ label: pat.label, text: m[0].trim() });
      }
    }
    const exactHits = await findExactStringsAsync(
      getDocWorkerKey(activeTab),
      activeTab.pdfBytes,
      activeTab.currentPage,
      needles
    );
    let added = 0;
    for (const hit of exactHits) {
      store.addObject({
        id: `red-${Date.now().toString(36)}-${added}`,
        type: 'redaction',
        pageIndex: activeTab.currentPage,
        layerId: activeTab.activeLayerId,
        x: hit.bbox[0] - 2,
        y: hit.bbox[1] - 1,
        width: hit.bbox[2] + 4,
        height: hit.bbox[3] + 2,
        rotation: 0,
        opacity: 1,
        locked: false,
        visible: true,
        zIndex: activeTab.objects.length + 10 + added,
        fillColor: store.toolDefaults.redactionColor,
        overlayText: hit.label,
        reason: `Auto-detected ${hit.label}`,
        author: store.toolDefaults.authorName,
        createdAt: new Date().toISOString(),
        applied: false,
        targetSnippet: hit.text,
      });
      added++;
    }
    if (added > 0) {
      store.setToast(`Marked ${added} PII item(s) — tap Apply Redactions to burn`, 'warning');
    } else {
      store.setToast('No PII detected on this page', 'info');
    }
  };

  const handleOpenSample = async () => {
    store.setBusy('Preparing sample PDF...');
    try {
      const bytes = await createShowcaseSamplePdf();
      await store.openPdfDocument('Quarterly_Report_2026_Sample.pdf', bytes);
    } finally {
      store.setBusy(null);
    }
  };

  const handleExtractPageImages = () => {
    if (!activeTab) return;
    const imgs = extractEmbeddedImagesFromPage(activeTab.pdfBytes, activeTab.currentPage);
    if (imgs.length === 0) {
      store.setToast('No embedded images on this page', 'info');
      return;
    }
    imgs.forEach((im, idx) => {
      const a = document.createElement('a');
      a.href = im.dataUrl;
      a.download = `page${activeTab.currentPage + 1}_img_${idx + 1}.png`;
      a.click();
    });
    store.setToast(`Extracted ${imgs.length} image(s)`, 'success');
  };

  const handleRepairPdf = () => {
    if (!activeTab) return;
    const res = repairPdfBytes(activeTab.pdfBytes);
    store.replaceActivePdfBytes(res.bytes, false, true);
    store.setToast(res.wasRepaired ? 'Repaired damaged PDF structure' : 'Validated & cleaned PDF xref', 'success');
  };

  const handleReadAloud = () => {
    if (!activeTab || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      store.setToast('Read Aloud unavailable in this browser', 'warning');
      return;
    }
    if (window.speechSynthesis.speaking) {
      window.speechSynthesis.cancel();
      store.setToast('Stopped reading', 'info');
      return;
    }
    const blocks = activeTab.extractedTexts[activeTab.currentPage] || [];
    const text = blocks.filter((b) => !b.deleted).map((b) => b.text).join(' ');
    if (!text.trim()) {
      store.setToast('No selectable text on this page', 'warning');
      return;
    }
    window.speechSynthesis.speak(new SpeechSynthesisUtterance(text));
    store.setToast('Reading page aloud...', 'info');
  };

  const toolBtn = (tool: ToolId, label: string, Icon: React.FC<{ className?: string }>, badge?: string) => {
    const active = store.activeTool === tool;
    return (
      <button
        key={tool}
        onClick={() => store.setActiveTool(tool)}
        title={TOOL_HELPERS[tool] || label}
        className={`tap-btn relative flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium shrink-0 cursor-pointer border ${
          active
            ? 'bg-neutral-950 dark:bg-white text-white dark:text-black border-neutral-950 dark:border-white'
            : 'bg-transparent border-transparent text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-900 hover:text-neutral-950 dark:hover:text-white'
        }`}
      >
        <Icon className="w-3.5 h-3.5 stroke-[1.7]" />
        <span className="whitespace-nowrap">{label}</span>
        {badge && (
          <span
            className={`px-1 py-0.2 text-[9px] font-semibold rounded ${
              active
                ? 'bg-white/20 dark:bg-black/20'
                : 'bg-neutral-200 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300'
            }`}
          >
            {badge}
          </span>
        )}
      </button>
    );
  };

  const actionBtn = (
    label: string,
    Icon: React.FC<{ className?: string }>,
    onClick: () => void,
    disabled = false,
    variant: 'default' | 'primary' | 'danger' = 'default'
  ) => (
    <button
      onClick={() => {
        if (!disabled) {
          triggerHaptic('light');
          onClick();
        }
      }}
      disabled={disabled}
      title={label}
      className={`tap-btn flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium shrink-0 cursor-pointer border disabled:opacity-35 disabled:cursor-not-allowed ${
        variant === 'primary'
          ? 'bg-neutral-950 dark:bg-white text-white dark:text-black border-neutral-950 dark:border-white hover:bg-neutral-800 dark:hover:bg-neutral-200'
          : variant === 'danger' && !disabled
          ? 'bg-neutral-950 dark:bg-white text-white dark:text-black border-neutral-950 dark:border-white hover:bg-neutral-800 dark:hover:bg-neutral-200'
          : 'bg-transparent border-transparent text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-900 hover:text-neutral-950 dark:hover:text-white'
      }`}
    >
      <Icon className="w-3.5 h-3.5 stroke-[1.7]" />
      <span className="whitespace-nowrap">{label}</span>
    </button>
  );

  const canUndo = activeTab ? activeTab.historyIndex > 0 : false;
  const canRedo = activeTab ? activeTab.historyIndex < activeTab.history.length - 1 : false;
  const pendingRedactions = activeTab
    ? activeTab.objects.filter((o) => o.type === 'redaction' && !o.applied).length
    : 0;

  return (
    <header className="flex flex-col border-b border-neutral-200 dark:border-neutral-800/90 bg-white dark:bg-black select-none z-30 shrink-0">
      <input ref={fileInputRef} type="file" accept=".pdf" multiple className="hidden" onChange={handleOpenFile} />
      <input ref={imgInputRef} type="file" accept="image/*" className="hidden" onChange={handleInsertImage} />
      <input ref={fontInputRef} type="file" accept=".ttf,.otf" className="hidden" onChange={handleUploadCustomFont} />

      {/* Top Navigation Row (Clean on BOTH Mobile Phone & Desktop) */}
      <div className="flex items-center justify-between h-12 px-2.5 sm:px-3 gap-2">
        {/* Left: Brand + Document Tabs */}
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            onClick={() => store.setActiveModal('all-tools')}
            className="tap-btn flex items-center gap-2 shrink-0 pr-1 cursor-pointer"
            title="All PDF Tools"
          >
            <BrandLogo size={24} />
            <span className="font-editorial text-base font-medium tracking-tight text-neutral-950 dark:text-white hidden sm:inline">
              Folio
            </span>
          </button>

          {/* Document Tabs Strip */}
          {store.tabs.length > 0 && (
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar min-w-0 flex-1">
              {store.tabs.map((tab) => {
                const isActive = tab.id === store.activeTabId;
                return (
                  <div
                    key={tab.id}
                    onClick={() => store.setActiveTab(tab.id)}
                    className={`tap-btn group flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs max-w-[140px] sm:max-w-[200px] cursor-pointer border ${
                      isActive
                        ? 'bg-neutral-100 dark:bg-neutral-900 text-neutral-950 dark:text-white font-medium border-neutral-200 dark:border-neutral-800'
                        : 'bg-transparent border-transparent text-neutral-500 hover:bg-neutral-100/70 dark:hover:bg-neutral-900/60'
                    }`}
                  >
                    {tab.dirty && (
                      <span className="w-1.5 h-1.5 rounded-full bg-neutral-950 dark:bg-white shrink-0" />
                    )}
                    <span className="truncate">{tab.name}</span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        store.closeTab(tab.id);
                      }}
                      className="p-0.5 rounded hover:bg-neutral-200 dark:hover:bg-neutral-800 opacity-60 group-hover:opacity-100"
                      title="Close Tab"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
              <button
                onClick={() => fileInputRef.current?.click()}
                className="tap-btn p-1.5 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-900 text-neutral-500 hover:text-neutral-950 dark:hover:text-white cursor-pointer shrink-0"
                title="Open PDF"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Right: Essential Monochrome Controls */}
        <div className="flex items-center gap-1 shrink-0">
          {activeTab && (
            <>
              <button
                onClick={() => store.undo()}
                disabled={!canUndo}
                title="Undo (Ctrl+Z)"
                className="tap-btn p-2 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-900 disabled:opacity-25 cursor-pointer"
              >
                <Undo2 className="w-4 h-4 stroke-[1.7]" />
              </button>
              <button
                onClick={() => store.redo()}
                disabled={!canRedo}
                title="Redo (Ctrl+Y)"
                className="tap-btn p-2 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-900 disabled:opacity-25 cursor-pointer"
              >
                <Redo2 className="w-4 h-4 stroke-[1.7]" />
              </button>
            </>
          )}

          {activeTab && (
            <button
              onClick={() => store.setQuickFindOpen(!store.quickFindOpen)}
              className={`tap-btn p-2 rounded-lg cursor-pointer ${
                store.quickFindOpen
                  ? 'bg-neutral-950 dark:bg-white text-white dark:text-black'
                  : 'hover:bg-neutral-100 dark:hover:bg-neutral-900 text-neutral-700 dark:text-neutral-300'
              }`}
              title="Quick Find & Replace (Ctrl+F)"
            >
              <Search className="w-4 h-4 stroke-[1.7]" />
            </button>
          )}

          <button
            onClick={() => store.setActiveModal('all-tools')}
            className="tap-btn p-2 sm:px-2.5 sm:py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-900 text-xs font-medium text-neutral-700 dark:text-neutral-300 flex items-center gap-1.5 cursor-pointer"
            title="All PDF Tools Hub"
          >
            <LayoutGrid className="w-3.5 h-3.5 stroke-[1.7]" />
            <span className="hidden md:inline">All Tools</span>
          </button>

          <button
            onClick={() => store.setActiveModal('shortcuts')}
            className="tap-btn hidden sm:flex p-2 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-900 text-neutral-600 dark:text-neutral-400 cursor-pointer"
            title="Every Button Explained (A–Z) & Keyboard Shortcuts (?)"
          >
            <HelpCircle className="w-4 h-4 stroke-[1.7]" />
          </button>

          <button
            onClick={() => store.setCommandPaletteOpen(true)}
            className="tap-btn hidden lg:flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-900 text-xs text-neutral-500 cursor-pointer"
            title="Command Palette — Search & run any tool (Ctrl+K)"
          >
            <Command className="w-3.5 h-3.5" />
            <kbd className="text-[10px] font-mono">⌘K</kbd>
          </button>

          {/* Split Primary Export CTA (SimplePDF + Smallpdf pattern) */}
          {activeTab && (
            <div className="relative flex items-center">
              <button
                onClick={handleQuickSavePdf}
                className="tap-btn flex items-center gap-1.5 pl-3 pr-2.5 py-1.5 rounded-l-lg bg-neutral-950 dark:bg-white text-white dark:text-black hover:bg-neutral-800 dark:hover:bg-neutral-200 text-xs font-medium cursor-pointer"
                title="Download Edited PDF (Ctrl+S)"
              >
                <Download className="w-3.5 h-3.5 stroke-[1.8]" />
                <span className="hidden xs:inline sm:inline">Export</span>
              </button>
              <button
                onClick={() => setExportMenuOpen((v) => !v)}
                className="tap-btn px-1.5 py-1.5 rounded-r-lg bg-neutral-950 dark:bg-white text-white dark:text-black hover:bg-neutral-800 dark:hover:bg-neutral-200 border-l border-white/20 dark:border-black/20 cursor-pointer"
                title="More export & print options"
                aria-label="More export options"
              >
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
              {exportMenuOpen && (
                <div className="absolute right-0 top-full mt-1.5 w-52 rounded-xl bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 shadow-2xl p-1.5 z-50 text-xs space-y-0.5">
                  <button
                    onClick={() => {
                      setExportMenuOpen(false);
                      void handleQuickSavePdf();
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-900 cursor-pointer text-left"
                  >
                    <span className="flex items-center gap-2 font-medium"><Download className="w-3.5 h-3.5" /> Download PDF</span>
                    <kbd className="text-[10px] font-mono text-neutral-400">⌘S</kbd>
                  </button>
                  <button
                    onClick={() => {
                      setExportMenuOpen(false);
                      store.setActiveModal('print');
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-900 cursor-pointer text-left"
                  >
                    <Printer className="w-3.5 h-3.5" /> Print Document
                  </button>
                  <button
                    onClick={() => {
                      setExportMenuOpen(false);
                      store.setActiveModal('compress');
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-900 cursor-pointer text-left"
                  >
                    <Minimize2 className="w-3.5 h-3.5" /> Compress & Optimize
                  </button>
                  <button
                    onClick={() => {
                      setExportMenuOpen(false);
                      const svg = exportPageToVectorSvg(activeTab.pdfBytes, activeTab.currentPage);
                      triggerDownload(svg, `page_${activeTab.currentPage + 1}.svg`, 'image/svg+xml');
                      store.setToast(`Exported Page ${activeTab.currentPage + 1} as vector SVG`, 'success');
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-900 cursor-pointer text-left"
                  >
                    <FileOutput className="w-3.5 h-3.5" /> Export Page Vector SVG
                  </button>
                  <button
                    onClick={() => {
                      setExportMenuOpen(false);
                      const allTxt = extractFullDocumentText(activeTab.pdfBytes)
                        .map((p) => `--- Page ${p.pageIndex + 1} ---\n${p.text}`)
                        .join('\n\n');
                      triggerDownload(allTxt, activeTab.name.replace(/\.pdf$/i, '.txt'), 'text/plain');
                      store.setToast('Exported document text (.txt)', 'success');
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-900 cursor-pointer text-left"
                  >
                    <Type className="w-3.5 h-3.5" /> Extract All Text (.txt)
                  </button>
                  <div className="border-t border-neutral-100 dark:border-neutral-900 my-1" />
                  <button
                    onClick={() => {
                      setExportMenuOpen(false);
                      store.setActiveModal('export');
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-900 cursor-pointer text-left text-neutral-500"
                  >
                    <FileOutput className="w-3.5 h-3.5" /> Open Full Export Center...
                  </button>
                </div>
              )}
            </div>
          )}

          <button
            onClick={() => store.setTheme(store.theme === 'dark' ? 'light' : 'dark')}
            className="tap-btn p-2 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-900 text-neutral-700 dark:text-neutral-300 cursor-pointer"
            title={store.theme === 'dark' ? 'Switch to Pure White Mode' : 'Switch to Pure Black Mode'}
          >
            {store.theme === 'dark' ? (
              <Sun className="w-4 h-4 stroke-[1.7]" />
            ) : (
              <Moon className="w-4 h-4 stroke-[1.7]" />
            )}
          </button>
        </div>
      </div>

      {/* Desktop Compact Monochrome Ribbon (Hidden on Phones < 768px where Bottom Dock shines) */}
      {activeTab && (
        <div className="hidden md:flex flex-col border-t border-neutral-100 dark:border-neutral-900">
          {/* Menu Tabs */}
          <div className="flex items-center gap-1 px-3 py-1 overflow-x-auto no-scrollbar bg-neutral-50/70 dark:bg-neutral-950 border-b border-neutral-200/70 dark:border-neutral-900">
            {RIBBON_TABS.map((rt) => {
              const active = store.activeRibbonTab === rt.id;
              return (
                <button
                  key={rt.id}
                  onClick={() => store.setActiveRibbonTab(rt.id)}
                  className={`tap-btn px-2.5 py-1 text-[11px] font-medium rounded-md cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-neutral-950 dark:bg-white text-white dark:text-black'
                      : 'text-neutral-500 hover:text-neutral-950 dark:hover:text-white hover:bg-neutral-200/60 dark:hover:bg-neutral-900'
                  }`}
                >
                  {rt.label}
                </button>
              );
            })}
          </div>

          {/* Tool Strip */}
          <div className="flex items-center gap-1 px-3 py-1.5 min-h-[42px] bg-white dark:bg-black overflow-x-auto no-scrollbar">
            {store.activeRibbonTab === 'file' && (
              <>
                {actionBtn('Open', FolderOpen, () => fileInputRef.current?.click())}
                {actionBtn('New', FilePlus, () => store.setActiveModal('new-pdf'))}
                {actionBtn('Sample', Sparkles, handleOpenSample)}
                <div className="w-px h-5 bg-neutral-200 dark:bg-neutral-800 mx-1" />
                {actionBtn('Export PDF', Download, handleQuickSavePdf, false, 'primary')}
                {actionBtn('Export Center', FileOutput, () => store.setActiveModal('export'))}
                {actionBtn('Compress', Minimize2, () => store.setActiveModal('compress'))}
                {actionBtn('Checkpoint', Check, () => void store.saveVersionCheckpoint())}
                {actionBtn('Print', Printer, () => store.setActiveModal('print'))}
                <div className="w-px h-5 bg-neutral-200 dark:bg-neutral-800 mx-1" />
                {actionBtn('Metadata', FileCheck2, () => store.setActiveModal('metadata'))}
                {actionBtn('Repair', Wrench, handleRepairPdf)}
                {actionBtn('Shortcuts', Command, () => store.setActiveModal('shortcuts'))}
              </>
            )}

            {store.activeRibbonTab === 'edit' && (
              <>
                {toolBtn('select', 'Select', MousePointer2)}
                {toolBtn('hand', 'Pan', Hand)}
                <div className="w-px h-5 bg-neutral-200 dark:bg-neutral-800 mx-1" />
                {toolBtn('edit-text', 'Edit Text', FileEdit, 'TRUE')}
                {toolBtn('add-text', 'Add Text', Type)}
                {toolBtn('checkmark', 'Check ✓', CheckSquare)}
                <button
                  onClick={() => {
                    store.updateToolDefaults({ textSubTool: 'comb' });
                    store.setActiveTool('add-text');
                  }}
                  title="Comb Text — Segmented character boxes (A|B|C) for PAN, Aadhaar, ZIP & Date forms"
                  className={`tap-btn flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium shrink-0 cursor-pointer border ${
                    store.activeTool === 'add-text' && store.toolDefaults.textSubTool === 'comb'
                      ? 'bg-neutral-950 dark:bg-white text-white dark:text-black border-neutral-950 dark:border-white'
                      : 'bg-transparent border-transparent text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-900'
                  }`}
                >
                  <Columns3 className="w-3.5 h-3.5 stroke-[1.7]" />
                  <span>Comb</span>
                </button>
                {actionBtn('Detect Blanks', Wand2, () => void store.detectBlankFieldsOnCurrentPage())}
                {actionBtn('Font', Type, () => fontInputRef.current?.click())}
                <div className="w-px h-5 bg-neutral-200 dark:bg-neutral-800 mx-1" />
                {toolBtn('eraser', 'Eraser', Eraser)}
                {toolBtn('whiteout', 'Whiteout', Square)}
                {toolBtn('crop', 'Crop', Crop)}
                <div className="w-px h-5 bg-neutral-200 dark:bg-neutral-800 mx-1" />
                {actionBtn('Find', Search, () => store.setLeftSidebar(true, 'search'))}
                {actionBtn('Copy', Copy, () => store.copySelectedObjects(), store.selectedObjectIds.length === 0)}
                {actionBtn('Paste', ClipboardPaste, () => store.pasteObjects(), store.clipboardObjects.length === 0)}
                {actionBtn('Style', Paintbrush, () => store.copySelectedStyle())}
                {actionBtn('Apply', Paintbrush, () => store.pasteSelectedStyle(), !store.copiedStyle)}
                <div className="w-px h-5 bg-neutral-200 dark:bg-neutral-800 mx-1" />
                {actionBtn('L', AlignLeft, () => store.alignSelected('left'), store.selectedObjectIds.length === 0)}
                {actionBtn('C', AlignCenter, () => store.alignSelected('center'), store.selectedObjectIds.length === 0)}
                {actionBtn('R', AlignRight, () => store.alignSelected('right'), store.selectedObjectIds.length === 0)}
                {actionBtn('Front', BringToFront, () => store.bringToFront(), store.selectedObjectIds.length === 0)}
                {actionBtn('Back', SendToBack, () => store.sendToBack(), store.selectedObjectIds.length === 0)}
                {actionBtn('Group', Group, () => store.groupSelected(), store.selectedObjectIds.length < 2)}
                {actionBtn('Ungroup', Ungroup, () => store.ungroupSelected(), store.selectedObjectIds.length === 0)}
                {actionBtn('Delete', Trash2, () => store.deleteSelectedObjects(), store.selectedObjectIds.length === 0 && !store.selectedTextBlockId)}
                <div className="w-px h-5 bg-neutral-200 dark:bg-neutral-800 mx-1" />
                {actionBtn('Commit Stream', Check, handleCommitEditsToStream, false, 'primary')}
              </>
            )}

            {store.activeRibbonTab === 'insert' && (
              <>
                {toolBtn('add-text', 'Text', Type)}
                <div className="relative">
                  <button
                    onClick={() => {
                      store.setActiveTool('shape');
                      setShapeMenuOpen((v) => !v);
                    }}
                    className={`tap-btn flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer border ${
                      store.activeTool === 'shape'
                        ? 'bg-neutral-950 dark:bg-white text-white dark:text-black border-neutral-950 dark:border-white'
                        : 'border-transparent text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-900'
                    }`}
                  >
                    <Square className="w-3.5 h-3.5" />
                    <span>Shape: {store.toolDefaults.shapeKind}</span>
                    <ChevronDown className="w-3 h-3" />
                  </button>
                  {shapeMenuOpen && (
                    <div className="fixed mt-1.5 left-16 w-[400px] max-h-[380px] overflow-y-auto bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-2xl shadow-2xl p-3 z-50">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-semibold">Vector Shapes (30)</span>
                        <button onClick={() => setShapeMenuOpen(false)} className="p-1 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-900 cursor-pointer">
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {(['Basic', 'Lines', 'Arrows', 'Geometry', 'Symbols', 'Callouts', 'Flowchart', 'Advanced'] as const).map((cat) => (
                        <div key={cat} className="mb-2.5">
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400 mb-1">{cat}</div>
                          <div className="grid grid-cols-3 gap-1">
                            {SHAPE_LIBRARY.filter((s) => s.category === cat).map((shape) => (
                              <button
                                key={shape.kind}
                                onClick={() => {
                                  store.updateToolDefaults({
                                    shapeKind: shape.kind,
                                    strokeStyle: shape.defaultStrokeStyle || 'solid',
                                  });
                                  store.setActiveTool('shape');
                                  setShapeMenuOpen(false);
                                }}
                                className={`tap-btn px-2 py-1.5 rounded-lg text-left text-[11px] truncate cursor-pointer ${
                                  store.toolDefaults.shapeKind === shape.kind
                                    ? 'bg-neutral-950 dark:bg-white text-white dark:text-black font-medium'
                                    : 'bg-neutral-100 dark:bg-neutral-900 hover:bg-neutral-200 dark:hover:bg-neutral-800'
                                }`}
                              >
                                {shape.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                {toolBtn('draw', 'Draw', PenTool)}
                <div className="w-px h-5 bg-neutral-200 dark:bg-neutral-800 mx-1" />
                {actionBtn('Image', ImageIcon, () => imgInputRef.current?.click())}
                {actionBtn('Extract Imgs', ImageIcon, handleExtractPageImages)}
                {toolBtn('table', 'Table', Table2)}
                {toolBtn('link', 'Link', Link2)}
                <div className="w-px h-5 bg-neutral-200 dark:bg-neutral-800 mx-1" />
                {actionBtn('Signature', Signature, () => store.setActiveModal('signature'))}
                {toolBtn('stamp', 'Stamp', Stamp)}
                {actionBtn('Watermark', Droplets, () => store.setActiveModal('watermark'))}
                {actionBtn('Header/Footer', Hash, () => store.setActiveModal('headers-footers'))}
                {actionBtn('Bates #', Hash, () => store.setActiveModal('bates'))}
              </>
            )}

            {store.activeRibbonTab === 'annotate' && (
              <>
                {toolBtn('highlight', 'Highlight', Highlighter)}
                {toolBtn('underline', 'Underline', Underline)}
                {toolBtn('squiggly', 'Squiggly', Underline)}
                {toolBtn('strikethrough', 'Strike', Strikethrough)}
                <div className="w-px h-5 bg-neutral-200 dark:bg-neutral-800 mx-1" />
                {toolBtn('comment', 'Note', MessageSquarePlus)}
                {toolBtn('stamp', 'Stamp', Stamp)}
                {toolBtn('draw', 'Freehand', PenTool)}
                {toolBtn('measure', 'Measure', Ruler)}
                {actionBtn('Comments', MessageSquarePlus, () => store.setLeftSidebar(true, 'comments'))}
              </>
            )}

            {store.activeRibbonTab === 'organize' && (
              <>
                {actionBtn('Blank Page', FilePlus, async () => {
                  const page = activeTab.pages[activeTab.currentPage];
                  const out = await insertBlankPageAt(activeTab.pdfBytes, activeTab.currentPage + 1, page?.width, page?.height);
                  store.replaceActivePdfBytes(out, false, true);
                  store.setToast('Inserted blank page', 'success');
                })}
                {actionBtn('Duplicate', Copy, async () => {
                  const out = await duplicatePageInPdf(activeTab.pdfBytes, activeTab.currentPage);
                  store.replaceActivePdfBytes(out, false, true);
                  store.setToast('Duplicated page', 'success');
                })}
                {actionBtn('Rotate 90°', RotateCw, async () => {
                  const out = await rotatePagesInPdf(activeTab.pdfBytes, [activeTab.currentPage], 90);
                  store.replaceActivePdfBytes(out, false, true);
                  store.setToast('Rotated page 90°', 'success');
                })}
                {actionBtn('Delete', Trash2, async () => {
                  if (activeTab.pageCount <= 1) return;
                  const out = await deletePagesFromPdf(activeTab.pdfBytes, [activeTab.currentPage]);
                  store.replaceActivePdfBytes(out, false, true);
                  store.setToast('Deleted page', 'success');
                }, activeTab.pageCount <= 1)}
                {actionBtn('Reverse', RotateCw, async () => {
                  const out = await reversePageOrderInPdf(activeTab.pdfBytes);
                  store.replaceActivePdfBytes(out, true, false);
                  store.setToast('Reversed page order', 'success');
                }, activeTab.pageCount <= 1)}
                {actionBtn('Split Spreads', Files, async () => {
                  const out = await splitScannedSpreads(activeTab.pdfBytes);
                  store.replaceActivePdfBytes(out, true, false);
                  store.setToast('Split 2-up spreads', 'success');
                })}
                <div className="w-px h-5 bg-neutral-200 dark:bg-neutral-800 mx-1" />
                {actionBtn('Merge / Split', Files, () => store.setActiveModal('split-merge'))}
                {actionBtn('Crop', Crop, () => store.setActiveModal('crop-pages'))}
                {actionBtn('Resize', Maximize2, () => store.setActiveModal('page-resize'))}
                {actionBtn('Layers', Layers, () => store.setLeftSidebar(true, 'layers'))}
              </>
            )}

            {store.activeRibbonTab === 'forms' && (
              <>
                {(
                  [
                    ['text', 'Text'],
                    ['multiline', 'Multiline'],
                    ['checkbox', 'Checkbox'],
                    ['radio', 'Radio'],
                    ['dropdown', 'Dropdown'],
                    ['listbox', 'List'],
                    ['date', 'Date'],
                    ['button', 'Button'],
                    ['signature', 'Sign Field'],
                  ] as const
                ).map(([kind, lbl]) => (
                  <button
                    key={kind}
                    onClick={() => {
                      store.updateToolDefaults({ formFieldKind: kind });
                      store.setActiveTool('form');
                    }}
                    className={`tap-btn flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer shrink-0 ${
                      store.activeTool === 'form' && store.toolDefaults.formFieldKind === kind
                        ? 'bg-neutral-950 dark:bg-white text-white dark:text-black'
                        : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-900'
                    }`}
                  >
                    <FormInput className="w-3.5 h-3.5" />
                    <span>{lbl}</span>
                  </button>
                ))}
                <div className="w-px h-5 bg-neutral-200 dark:bg-neutral-800 mx-1" />
                {actionBtn('Detect Fields', Wand2, () => void store.detectBlankFieldsOnCurrentPage(), false, 'primary')}
                {toolBtn('checkmark', 'Check ✓', CheckSquare)}
                {actionBtn('Reset', RotateCcw, () => store.resetAllFormFields())}
                {actionBtn('Flatten', Check, () => void store.flattenFormsNow())}
                {actionBtn('Export JSON', FileOutput, () => {
                  const fields = activeTab.objects.filter((o) => o.type === 'form-field');
                  triggerDownload(JSON.stringify(fields, null, 2), 'form-data.json', 'application/json');
                  store.setToast(`Exported ${fields.length} field(s)`, 'success');
                })}
              </>
            )}

            {store.activeRibbonTab === 'protect' && (
              <>
                {toolBtn('redact', 'Mark Redact', ShieldAlert, pendingRedactions > 0 ? String(pendingRedactions) : undefined)}
                {actionBtn('Auto-Redact PII', Sparkles, () => void handleAutoRedactPii())}
                {actionBtn(
                  `Apply Redactions${pendingRedactions > 0 ? ` (${pendingRedactions})` : ''}`,
                  ShieldAlert,
                  () => void store.applyAllRedactionsNow(),
                  pendingRedactions === 0,
                  'danger'
                )}
                <div className="w-px h-5 bg-neutral-200 dark:bg-neutral-800 mx-1" />
                {actionBtn('Encrypt AES-256', Lock, () => store.setActiveModal('security'))}
                {actionBtn('Unlock PDF', Unlock, () => store.setActiveModal('unlock'))}
                {actionBtn('Sign', Signature, () => store.setActiveModal('signature'))}
                {actionBtn('Inspector', Layers, () => store.setLeftSidebar(true, 'inspector'))}
                {actionBtn('Preflight', FileCheck2, () => store.setActiveModal('accessibility'))}
              </>
            )}

            {store.activeRibbonTab === 'convert' && (
              <>
                {actionBtn('OCR (EN/HI)', ScanText, () => store.setActiveModal('ocr'), false, 'primary')}
                {actionBtn('Convert Studio', FileOutput, () => store.setActiveModal('convert'))}
                {actionBtn('Compress', Minimize2, () => store.setActiveModal('compress'))}
                {actionBtn('Compare', GitCompare, () => store.setActiveModal('compare'))}
                {actionBtn('Batch ZIP', Files, () => store.setActiveModal('batch'))}
              </>
            )}

            {store.activeRibbonTab === 'view' && (
              <>
                {actionBtn('Single', Eye, () => store.setViewMode('single'))}
                {actionBtn('2-Page', Eye, () => store.setViewMode('double'))}
                {actionBtn('Continuous', Eye, () => store.setViewMode('continuous'))}
                <div className="w-px h-5 bg-neutral-200 dark:bg-neutral-800 mx-1" />
                {actionBtn('Normal', Sun, () => store.setColorMode('normal'))}
                {actionBtn('Night', Moon, () => store.setColorMode('night'))}
                {actionBtn('Sepia', Eye, () => store.setColorMode('sepia'))}
                <div className="w-px h-5 bg-neutral-200 dark:bg-neutral-800 mx-1" />
                {actionBtn(store.showRulers ? 'Rulers ON' : 'Rulers', Ruler, () => store.toggleRulers())}
                {actionBtn(store.showGrid ? 'Grid ON' : 'Grid', Grid, () => store.toggleGrid())}
                {actionBtn(store.snapToGrid ? 'Snap ON' : 'Snap', Magnet, () => store.toggleSnapToGrid())}
                {toolBtn('loupe', 'Loupe', ZoomIn)}
                <div className="w-px h-5 bg-neutral-200 dark:bg-neutral-800 mx-1" />
                {actionBtn('Read Aloud', Volume2, handleReadAloud)}
                {actionBtn('Present', Presentation, () => store.setPresentationMode(!store.isPresentationMode))}
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
};
