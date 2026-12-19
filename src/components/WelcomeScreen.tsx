import React, { useRef, useState } from 'react';
import {
  Upload,
  FilePlus,
  Sparkles,
  Clock,
  FileEdit,
  ScanText,
  GitCompare,
  Lock,
  Unlock,
  Files,
  Scissors,
  Minimize2,
  FileOutput,
  Signature,
  ShieldAlert,
  Crop,
  Layers,
  ArrowUpRight,
  Search,
  Star,
  ShieldCheck,
  Globe,
} from 'lucide-react';
import { useEditorStore, type ModalId } from '../store/useEditorStore';
import {
  createBlankPdf,
  createShowcaseSamplePdf,
  convertDocxToPdf,
  convertImagesToPdf,
  convertTextToPdf,
  convertXlsxToPdf,
  type BlankTemplateKind,
} from '../engine/pdfToolkit';
import { formatBytes, readFileAsUint8Array } from '../utils/download';
import { BrandLogo } from './BrandLogo';
import { triggerHaptic } from '../utils/haptics';

interface ToolCardDef {
  title: string;
  desc: string;
  Icon: React.FC<{ className?: string }>;
  action: 'upload-edit' | ModalId;
}

const TOOL_HUB_CARDS: ToolCardDef[] = [
  { title: 'Edit PDF Text', desc: 'Modify existing text directly', Icon: FileEdit, action: 'upload-edit' },
  { title: 'Merge & Split', desc: 'Combine or extract pages', Icon: Scissors, action: 'split-merge' },
  { title: 'Compress PDF', desc: 'Reduce size with real savings', Icon: Minimize2, action: 'compress' },
  { title: 'Convert Studio', desc: 'Word, Excel, PPT, JPG, SVG', Icon: FileOutput, action: 'convert' },
  { title: 'Sign PDF', desc: 'Draw, type & SHA-256 stamp', Icon: Signature, action: 'signature' },
  { title: 'Permanent Redact', desc: 'Destroy sensitive PII forever', Icon: ShieldAlert, action: 'upload-edit' },
  { title: 'OCR Studio', desc: 'English & Hindi text layer', Icon: ScanText, action: 'ocr' },
  { title: 'Protect PDF', desc: 'AES-256 & permissions lock', Icon: Lock, action: 'security' },
  { title: 'Unlock PDF', desc: 'Decrypt password-locked file', Icon: Unlock, action: 'unlock' },
  { title: 'Crop & Trim', desc: 'Auto-remove white margins', Icon: Crop, action: 'crop-pages' },
  { title: 'Compare PDFs', desc: 'Text & visual pixel diff', Icon: GitCompare, action: 'compare' },
  { title: 'Batch Toolkit', desc: 'Process many PDFs to ZIP', Icon: Files, action: 'batch' },
];

export const WelcomeScreen: React.FC = () => {
  const store = useEditorStore();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [toolSearch, setToolSearch] = useState('');
  const [urlOpen, setUrlOpen] = useState(false);
  const [pdfUrl, setPdfUrl] = useState('');

  const handleLoadFromUrl = async () => {
    const u = pdfUrl.trim();
    if (!u) return;
    triggerHaptic('medium');
    store.setBusy('Loading PDF from URL...');
    try {
      const resp = await fetch(u);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const buf = new Uint8Array(await resp.arrayBuffer());
      const name = u.split('/').pop()?.split('?')[0] || 'Remote_Document.pdf';
      await store.openPdfDocument(name.endsWith('.pdf') ? name : `${name}.pdf`, buf);
      setUrlOpen(false);
      setPdfUrl('');
    } catch (err: any) {
      store.setToast(`Could not fetch URL (CORS or invalid link): ${err?.message || ''}`, 'error');
    } finally {
      store.setBusy(null);
    }
  };

  const sortedFilteredTools = [...TOOL_HUB_CARDS]
    .filter((c) => {
      const q = toolSearch.trim().toLowerCase();
      if (!q) return true;
      return c.title.toLowerCase().includes(q) || c.desc.toLowerCase().includes(q);
    })
    .sort((a, b) => {
      const aFav = store.favoriteTools.includes(a.title) ? 0 : 1;
      const bFav = store.favoriteTools.includes(b.title) ? 0 : 1;
      return aFav - bFav;
    });

  const handleFiles = async (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (arr.length === 0) return;
    triggerHaptic('medium');

    const imageFiles = arr.filter((f) => f.type.startsWith('image/'));
    const otherFiles = arr.filter((f) => !f.type.startsWith('image/'));

    if (imageFiles.length > 0) {
      store.setBusy(`Converting ${imageFiles.length} image(s) to PDF...`);
      try {
        const list = await Promise.all(
          imageFiles.map(async (f) => ({
            bytes: await readFileAsUint8Array(f),
            mimeType: f.type,
            name: f.name,
          }))
        );
        const pdfBytes = await convertImagesToPdf(list);
        await store.openPdfDocument(`${imageFiles[0].name.replace(/\.[^.]+$/, '')}.pdf`, pdfBytes);
      } finally {
        store.setBusy(null);
      }
    }

    for (const file of otherFiles) {
      const bytes = await readFileAsUint8Array(file);
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.pdf')) {
        const ok = await store.openPdfDocument(file.name, bytes);
        if (!ok) {
          const pw = window.prompt(`"${file.name}" is encrypted. Enter password:`);
          if (pw !== null) await store.openPdfDocument(file.name, bytes, pw);
        }
      } else if (lower.endsWith('.docx')) {
        store.setBusy(`Converting ${file.name}...`);
        const pdf = await convertDocxToPdf(bytes, file.name.replace(/\.docx$/i, ''));
        await store.openPdfDocument(file.name.replace(/\.docx$/i, '.pdf'), pdf);
        store.setBusy(null);
      } else if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
        store.setBusy(`Converting ${file.name}...`);
        const pdf = await convertXlsxToPdf(bytes, file.name.replace(/\.xlsx?$/i, ''));
        await store.openPdfDocument(file.name.replace(/\.xlsx?$/i, '.pdf'), pdf);
        store.setBusy(null);
      } else if (lower.endsWith('.txt') || lower.endsWith('.md')) {
        const text = new TextDecoder().decode(bytes);
        const pdf = await convertTextToPdf(text, file.name);
        await store.openPdfDocument(file.name.replace(/\.[^.]+$/, '.pdf'), pdf);
      }
    }
  };

  const openTemplate = async (tpl: BlankTemplateKind, title: string) => {
    triggerHaptic('light');
    store.setBusy(`Creating ${title}...`);
    try {
      const bytes = await createBlankPdf('A4', 'portrait', 1, tpl);
      await store.openPdfDocument(`${title.replace(/\s+/g, '_')}.pdf`, bytes);
    } finally {
      store.setBusy(null);
    }
  };

  const openSample = async () => {
    triggerHaptic('medium');
    store.setBusy('Preparing interactive sample PDF...');
    try {
      const bytes = await createShowcaseSamplePdf();
      await store.openPdfDocument('Quarterly_Report_2026_Sample.pdf', bytes);
      store.setActiveTool('edit-text');
    } finally {
      store.setBusy(null);
    }
  };

  const handleCardClick = (card: ToolCardDef) => {
    triggerHaptic('light');
    if (card.action === 'upload-edit') {
      fileInputRef.current?.click();
      return;
    }
    if (card.action === 'batch' || card.action === 'convert' || card.action === 'unlock' || card.action === 'new-pdf') {
      store.setActiveModal(card.action);
      return;
    }
    // Needs an open PDF first
    store.setToast(`Open a PDF first to use ${card.title}`, 'info');
    fileInputRef.current?.click();
  };

  return (
    <div
      className="flex-1 overflow-y-auto bg-white dark:bg-black text-neutral-950 dark:text-neutral-50 px-4 py-6 sm:px-8 sm:py-10"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        if (e.dataTransfer.files) void handleFiles(e.dataTransfer.files);
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.docx,.xlsx,.txt,image/*"
        multiple
        className="hidden"
        onChange={(e) => e.target.files && void handleFiles(e.target.files)}
      />

      <div className="max-w-4xl mx-auto space-y-8 pb-10">
        {/* Claude-Inspired Minimal Editorial Header */}
        <div className="flex flex-col items-center text-center space-y-3 pt-2">
          <BrandLogo size={42} />
          <h1 className="font-editorial text-3xl sm:text-5xl font-medium tracking-tight text-neutral-950 dark:text-white">
            Edit PDFs with precision.
          </h1>
          <p className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400 max-w-lg leading-relaxed">
            True content-stream text editing, permanent redaction, OCR, forms, signatures, and conversion.
            Runs 100% locally in your browser with zero uploads.
          </p>
        </div>

        {/* Minimal Monochrome Dropzone */}
        <div
          onClick={() => fileInputRef.current?.click()}
          className={`tap-btn rounded-2xl border border-dashed p-6 sm:p-9 text-center cursor-pointer transition-all ${
            dragging
              ? 'border-neutral-950 dark:border-white bg-neutral-100 dark:bg-neutral-900 scale-[1.005]'
              : 'border-neutral-300 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-950 hover:border-neutral-500 dark:hover:border-neutral-600'
          }`}
        >
          <div className="w-11 h-11 mx-auto mb-3 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-black flex items-center justify-center text-neutral-800 dark:text-neutral-200">
            <Upload className="w-5 h-5 stroke-[1.6]" />
          </div>
          <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
            Drop a PDF, Word, Excel, or image — or tap to choose
          </div>
          <div className="text-[11px] text-neutral-500 mt-1">
            MuPDF WebAssembly · Instant local processing · Works on phone & desktop
          </div>

          <div
            className="mt-5 flex flex-wrap items-center justify-center gap-2"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => fileInputRef.current?.click()}
              className="tap-btn px-4 py-2 rounded-xl bg-neutral-950 dark:bg-white text-white dark:text-black text-xs font-medium hover:bg-neutral-800 dark:hover:bg-neutral-200 cursor-pointer flex items-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5" />
              Select File
            </button>
            <button
              onClick={openSample}
              className="tap-btn px-4 py-2 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 hover:bg-neutral-100 dark:hover:bg-neutral-900 text-xs font-medium cursor-pointer flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Try Sample (EN + हिंदी)
            </button>
            <button
              onClick={() => store.setActiveModal('new-pdf')}
              className="tap-btn px-4 py-2 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 hover:bg-neutral-100 dark:hover:bg-neutral-900 text-xs font-medium cursor-pointer flex items-center gap-1.5"
            >
              <FilePlus className="w-3.5 h-3.5" />
              New Blank PDF
            </button>
            <button
              onClick={() => setUrlOpen((v) => !v)}
              className="tap-btn px-3.5 py-2 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 hover:bg-neutral-100 dark:hover:bg-neutral-900 text-xs font-medium cursor-pointer flex items-center gap-1.5"
              title="Open a CORS-enabled public PDF URL"
            >
              <Globe className="w-3.5 h-3.5" />
              From URL
            </button>
          </div>

          {urlOpen && (
            <div
              className="mt-4 max-w-md mx-auto flex items-center gap-1.5"
              onClick={(e) => e.stopPropagation()}
            >
              <input
                value={pdfUrl}
                onChange={(e) => setPdfUrl(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void handleLoadFromUrl()}
                placeholder="https://example.com/document.pdf"
                className="flex-1 px-3 py-1.5 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-black text-xs outline-none"
              />
              <button
                onClick={() => void handleLoadFromUrl()}
                className="tap-btn px-3.5 py-1.5 rounded-xl bg-neutral-950 dark:bg-white text-white dark:text-black text-xs font-medium cursor-pointer"
              >
                Load
              </button>
            </div>
          )}

          {/* Monochrome Privacy & Speed Trust Bar (PDFgear + Smallpdf + Sejda pattern) */}
          <div className="mt-5 pt-4 border-t border-neutral-200/70 dark:border-neutral-800/70 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[11px] text-neutral-500">
            <span className="flex items-center gap-1"><ShieldCheck className="w-3.5 h-3.5 text-neutral-700 dark:text-neutral-300" /> 100% Local in Browser</span>
            <span>·</span>
            <span>Zero Server Uploads</span>
            <span>·</span>
            <span>True PDF Stream Editing</span>
            <span>·</span>
            <span>No Watermarks</span>
          </div>
        </div>

        {/* All-in-One Monochrome PDF Toolkit Grid with Search & Pin Favorites (PDF24 + iLovePDF pattern) */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-[11px] font-semibold uppercase tracking-widest text-neutral-500">
                All PDF Tools
              </h2>
              <span className="text-[10px] text-neutral-400">★ Pin favorites to top</span>
            </div>
            <div className="relative w-full sm:w-56">
              <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                value={toolSearch}
                onChange={(e) => setToolSearch(e.target.value)}
                placeholder="Search 12 tools..."
                className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 text-xs outline-none focus:border-neutral-400 dark:focus:border-neutral-600"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
            {sortedFilteredTools.map((card) => {
              const isFav = store.favoriteTools.includes(card.title);
              return (
                <div
                  key={card.title}
                  onClick={() => handleCardClick(card)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => e.key === 'Enter' && handleCardClick(card)}
                  className="tap-btn group p-3.5 rounded-xl border border-neutral-200 dark:border-neutral-800/90 bg-white dark:bg-neutral-950 hover:border-neutral-400 dark:hover:border-neutral-600 hover:bg-neutral-50 dark:hover:bg-neutral-900/70 text-left flex flex-col gap-2 cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <div className="w-8 h-8 rounded-lg bg-neutral-100 dark:bg-neutral-900 border border-neutral-200/80 dark:border-neutral-800 flex items-center justify-center text-neutral-800 dark:text-neutral-200">
                      <card.Icon className="w-4 h-4 stroke-[1.6]" />
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          store.toggleFavoriteTool(card.title);
                        }}
                        title={isFav ? 'Unpin favorite' : 'Pin to top'}
                        className={`p-1 rounded-md transition-colors cursor-pointer ${
                          isFav
                            ? 'text-neutral-950 dark:text-white'
                            : 'text-neutral-300 dark:text-neutral-700 hover:text-neutral-600 dark:hover:text-neutral-400'
                        }`}
                      >
                        <Star className={`w-3.5 h-3.5 ${isFav ? 'fill-current' : ''}`} />
                      </button>
                      <ArrowUpRight className="w-3.5 h-3.5 text-neutral-300 dark:text-neutral-700 group-hover:text-neutral-700 dark:group-hover:text-neutral-300 transition-colors" />
                    </div>
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                      {card.title}
                    </div>
                    <div className="text-[11px] text-neutral-500 line-clamp-1 mt-0.5">
                      {card.desc}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Quick Blank Templates */}
        <div className="space-y-2.5">
          <h2 className="text-[11px] font-semibold uppercase tracking-widest text-neutral-500">
            Start from Template
          </h2>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['blank', 'Blank A4'],
                ['invoice', 'Invoice'],
                ['resume', 'Resume'],
                ['lined', 'Lined Notes'],
                ['grid', 'Dot Grid'],
                ['cornell', 'Cornell Notes'],
              ] as const
            ).map(([tpl, label]) => (
              <button
                key={tpl}
                onClick={() => openTemplate(tpl, label)}
                className="tap-btn px-3 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 hover:bg-neutral-100 dark:hover:bg-neutral-900 text-xs font-medium text-neutral-800 dark:text-neutral-200 cursor-pointer flex items-center gap-1.5"
              >
                <Layers className="w-3 h-3 text-neutral-400" />
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Recent Local Documents */}
        {store.recentDocs.length > 0 && (
          <div className="space-y-2.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-widest text-neutral-500">
              <Clock className="w-3 h-3" /> Recent Documents
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
              {store.recentDocs.slice(0, 6).map((doc) => (
                <button
                  key={doc.id}
                  onClick={() => store.openPdfDocument(doc.name, doc.pdfBytes)}
                  className="tap-btn p-3 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 hover:border-neutral-400 dark:hover:border-neutral-600 text-left cursor-pointer"
                >
                  <div className="text-xs font-medium truncate text-neutral-900 dark:text-neutral-100">
                    {doc.name}
                  </div>
                  <div className="text-[11px] text-neutral-500 mt-0.5">
                    {doc.pageCount} pages · {formatBytes(doc.sizeBytes)}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
