import React, { useRef, useState } from 'react';
import {
  X,
  Lock,
  Unlock,
  ScanText,
  Download,
  FileOutput,
  GitCompare,
  Files,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Info,
  Trash2,
  Upload,
  Printer,
  Minimize2,
  Scissors,
  Signature,
  ShieldAlert,
  Crop,
  Droplets,
  Hash,
  FileCheck2,
  FilePlus,
} from 'lucide-react';
import { getActiveTab, useEditorStore, type ModalId } from '../store/useEditorStore';
import {
  applyBatesNumbering,
  applyHeadersAndFooters,
  applyWatermarkToPdf,
  autoTrimWhiteMargins,
  compareTwoPdfs,
  convertDocxToPdf,
  convertHtmlToPdf,
  convertImagesToPdf,
  convertPdfToDocx,
  convertPdfToHtml,
  convertPdfToPptx,
  convertPdfToSvg,
  convertPdfToXlsx,
  convertTextToPdf,
  convertXlsxToPdf,
  createBlankPdf,
  cropPagesInPdf,
  exportPdfPagesAsImagesZip,
  extractPagesFromPdf,
  mergePdfs,
  PAGE_SIZE_PRESETS,
  parsePageRange,
  resizePagesInPdf,
  runAccessibilityAndPreflight,
  runBatchProcess,
  splitPdfByEveryN,
  type BatchOperation,
  type BlankTemplateKind,
  type PageDiffResult,
} from '../engine/pdfToolkit';
import { compileDocumentToPdf } from '../engine/pdfCompiler';
import { embedOcrLayerIntoPdf, OCR_LANGUAGES, runOcrOnPages, type OcrPageResult } from '../engine/ocrEngine';
import {
  compressPdfWithLevel,
  computeDocumentSha256,
  extractFullDocumentText,
  unlockPdfWithPassword,
} from '../engine/mupdfEngine';
import { formatBytes, readFileAsDataUrl, readFileAsUint8Array, triggerDownload } from '../utils/download';
import JSZip from 'jszip';

export const StudioModals: React.FC = () => {
  const store = useEditorStore();
  const tab = getActiveTab(store);
  const modal = store.activeModal;

  // New PDF
  const [newPreset, setNewPreset] = useState('A4');
  const [newOrient, setNewOrient] = useState<'portrait' | 'landscape'>('portrait');
  const [newPages, setNewPages] = useState(1);
  const [newTemplate, setNewTemplate] = useState<BlankTemplateKind>('blank');

  // Signature
  const sigCanvasRef = useRef<HTMLCanvasElement>(null);
  const [sigTab, setSigTab] = useState<'draw' | 'type' | 'upload' | 'saved'>('draw');
  const [sigDrawing, setSigDrawing] = useState(false);
  const [sigColor, setSigColor] = useState('#111111');
  const [sigTypedText, setSigTypedText] = useState('Your Name');
  const [sigFont, setSigFont] = useState('Georgia, serif');
  const [sigSigner, setSigSigner] = useState(store.toolDefaults.authorName);
  const [sigReason, setSigReason] = useState('Approved');
  const [sigInitials, setSigInitials] = useState(false);
  const [sigStamp, setSigStamp] = useState(true);

  // Compress
  const [compressLevel, setCompressLevel] = useState<'low' | 'balanced' | 'maximum'>('balanced');
  const [compressPreview, setCompressPreview] = useState<{ before: number; after: number; bytes: Uint8Array } | null>(null);

  // Unlock PDF
  const [unlockBytes, setUnlockBytes] = useState<Uint8Array | null>(null);
  const [unlockName, setUnlockName] = useState('');
  const [unlockPassword, setUnlockPassword] = useState('');

  // OCR
  const [ocrLang, setOcrLang] = useState('eng+hin');
  const [ocrScope, setOcrScope] = useState<'current' | 'all'>('current');
  const [ocrEnhance, setOcrEnhance] = useState(true);
  const [ocrBinarize, setOcrBinarize] = useState(false);
  const [ocrProgress, setOcrProgress] = useState('');
  const [ocrResults, setOcrResults] = useState<OcrPageResult[]>([]);

  // Security
  const [userPw, setUserPw] = useState('');
  const [ownerPw, setOwnerPw] = useState('');
  const [allowPrint, setAllowPrint] = useState(true);
  const [allowCopy, setAllowCopy] = useState(true);
  const [allowEdit, setAllowEdit] = useState(false);
  const [sanitizeMeta, setSanitizeMeta] = useState(false);
  const [removeJs, setRemoveJs] = useState(true);
  const [removeAtt, setRemoveAtt] = useState(false);
  const [flattenAll, setFlattenAll] = useState(false);

  // Watermark
  const [wmText, setWmText] = useState('CONFIDENTIAL');
  const [wmSize, setWmSize] = useState(48);
  const [wmColor, setWmColor] = useState('#525252');
  const [wmOpacity, setWmOpacity] = useState(0.2);
  const [wmRotation, setWmRotation] = useState(35);
  const [wmPos, setWmPos] = useState<'center' | 'tiled' | 'top' | 'bottom'>('center');
  const [wmRange, setWmRange] = useState('all');

  // Headers / Footers
  const [hfHLeft, setHfHLeft] = useState('');
  const [hfHCenter, setHfHCenter] = useState('{date}');
  const [hfHRight, setHfHRight] = useState('');
  const [hfFLeft, setHfFLeft] = useState('');
  const [hfFCenter, setHfFCenter] = useState('Page {page} of {total}');
  const [hfFRight, setHfFRight] = useState('');

  // Bates
  const [batesPrefix, setBatesPrefix] = useState('DOC-');
  const [batesSuffix, setBatesSuffix] = useState('');
  const [batesStart, setBatesStart] = useState(1);
  const [batesDigits, setBatesDigits] = useState(6);
  const [batesPos, setBatesPos] = useState<'bottom-right' | 'bottom-left' | 'bottom-center' | 'top-right' | 'top-left'>('bottom-right');

  // Compare
  const [compareResults, setCompareResults] = useState<PageDiffResult[]>([]);
  const [compareFileName, setCompareFileName] = useState('');

  // Batch
  const [batchFiles, setBatchFiles] = useState<Array<{ name: string; bytes: Uint8Array }>>([]);
  const [batchOp, setBatchOp] = useState<'compress' | 'watermark' | 'bates' | 'rotate' | 'redact-regex' | 'sanitize' | 'to-docx' | 'to-txt'>('compress');
  const [batchRegex, setBatchRegex] = useState('\\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}\\b');
  const [batchPrefix, setBatchPrefix] = useState('');
  const [batchSuffix, setBatchSuffix] = useState('_processed');

  // Split / Merge
  const [splitEvery, setSplitEvery] = useState(1);
  const [extractRange, setExtractRange] = useState('1');
  const [mergeList, setMergeList] = useState<Array<{ name: string; bytes: Uint8Array }>>([]);

  // Crop / Resize
  const [cropScope, setCropScope] = useState('all');
  const [cropMargin, setCropMargin] = useState(36);
  const [resizePreset, setResizePreset] = useState('A4');

  if (!modal) return null;

  const close = () => store.setActiveModal(null);

  const primaryBtn =
    'tap-btn w-full py-2.5 rounded-xl bg-neutral-950 dark:bg-white text-white dark:text-black hover:bg-neutral-800 dark:hover:bg-neutral-200 font-medium cursor-pointer disabled:opacity-35 flex items-center justify-center gap-2';
  const secondaryBtn =
    'tap-btn py-2 px-3 rounded-xl border border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-900 font-medium cursor-pointer';
  const fieldCls =
    'w-full p-2 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 text-neutral-950 dark:text-neutral-100';

  const placeSignatureDataUrl = async (dataUrl: string, kind: 'drawn' | 'typed' | 'uploaded', saveReusable: boolean) => {
    if (!tab) return;
    if (saveReusable) {
      await store.addSavedSignature({
        id: `ssig-${Date.now().toString(36)}`,
        name: sigSigner || 'Signature',
        src: dataUrl,
        kind,
        isInitials: sigInitials,
        createdAt: new Date().toISOString(),
      });
    }
    const sha256 = await computeDocumentSha256(tab.pdfBytes);
    store.addObject({
      id: `sig-${Date.now().toString(36)}`,
      type: 'signature',
      pageIndex: tab.currentPage,
      layerId: tab.activeLayerId,
      x: 72,
      y: 220,
      width: sigInitials ? 90 : 185,
      height: sigInitials ? 50 : 74,
      rotation: 0,
      opacity: 1,
      locked: false,
      visible: true,
      zIndex: tab.objects.length + 1,
      src: dataUrl,
      kind,
      signerName: sigSigner || 'Signer',
      signedAt: new Date().toISOString(),
      reason: sigReason,
      isInitials: sigInitials,
      showMetadataStamp: sigStamp,
      certificateFingerprint: sha256,
    });
    store.setActiveTool('select');
    store.setToast('Placed signature with SHA-256 document hash', 'success');
    close();
  };

  const renderTypedSigToDataUrl = (): string => {
    const c = document.createElement('canvas');
    c.width = 480;
    c.height = 140;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = sigColor;
    ctx.font = `italic 56px ${sigFont}`;
    ctx.textBaseline = 'middle';
    ctx.fillText(sigTypedText || 'Signature', 20, 75);
    return c.toDataURL('image/png');
  };

  const allToolsItems: Array<{ label: string; desc: string; modal: ModalId; Icon: React.FC<{ className?: string }>; needsDoc?: boolean }> = [
    { label: 'New Blank / Template', desc: 'A4, Letter, Invoice, Resume', modal: 'new-pdf', Icon: FilePlus },
    { label: 'Compress PDF', desc: 'Real lossless & compact modes', modal: 'compress', Icon: Minimize2, needsDoc: true },
    { label: 'Merge & Split', desc: 'Combine, split, extract pages', modal: 'split-merge', Icon: Scissors, needsDoc: true },
    { label: 'Convert Studio', desc: 'Word, Excel, PPT, JPG, Vector SVG', modal: 'convert', Icon: FileOutput },
    { label: 'OCR Studio', desc: 'English & Hindi searchable text', modal: 'ocr', Icon: ScanText, needsDoc: true },
    { label: 'Sign Document', desc: 'Draw, type, upload + SHA-256', modal: 'signature', Icon: Signature, needsDoc: true },
    { label: 'Encrypt & Sanitize', desc: 'AES-256 password & scrub', modal: 'security', Icon: Lock, needsDoc: true },
    { label: 'Unlock PDF', desc: 'Decrypt password-locked PDF', modal: 'unlock', Icon: Unlock },
    { label: 'Compare PDFs', desc: 'Word & visual pixel diff', modal: 'compare', Icon: GitCompare, needsDoc: true },
    { label: 'Watermark', desc: 'Diagonal or tiled watermark', modal: 'watermark', Icon: Droplets, needsDoc: true },
    { label: 'Headers & Footers', desc: 'Page numbers & dates', modal: 'headers-footers', Icon: Hash, needsDoc: true },
    { label: 'Bates Numbering', desc: 'Sequential legal numbering', modal: 'bates', Icon: Hash, needsDoc: true },
    { label: 'Crop & Auto-Trim', desc: 'Remove white margins', modal: 'crop-pages', Icon: Crop, needsDoc: true },
    { label: 'Batch Toolkit', desc: 'Process many PDFs -> ZIP', modal: 'batch', Icon: Files },
    { label: 'Preflight & A11y', desc: 'PDF/UA & font audit', modal: 'accessibility', Icon: FileCheck2, needsDoc: true },
    { label: 'Export Center', desc: 'PDF, Flattened, ZIP, SVG, TXT', modal: 'export', Icon: Download, needsDoc: true },
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4"
      onClick={close}
    >
      <div
        className="animate-sheet-up w-full sm:max-w-2xl max-h-[88dvh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-white dark:bg-black border border-neutral-200 dark:border-neutral-800 shadow-2xl overflow-hidden text-neutral-950 dark:text-neutral-50"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-5 py-3.5 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
          <h2 className="font-editorial text-lg font-medium capitalize">
            {modal.replace(/-/g, ' ')}
          </h2>
          <button onClick={close} className="tap-btn p-1.5 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-900 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4 text-xs pb-safe">
          {/* 0. ALL TOOLS QUICK GRID */}
          {modal === 'all-tools' && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {allToolsItems.map((it) => {
                const disabled = Boolean(it.needsDoc && !tab);
                return (
                  <button
                    key={it.label}
                    disabled={disabled}
                    onClick={() => store.setActiveModal(it.modal)}
                    className="tap-btn p-3 rounded-xl border border-neutral-200 dark:border-neutral-800 hover:border-neutral-500 dark:hover:border-neutral-600 text-left space-y-1.5 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                  >
                    <it.Icon className="w-4 h-4 stroke-[1.7]" />
                    <div className="font-semibold">{it.label}</div>
                    <div className="text-[11px] text-neutral-500">{it.desc}</div>
                  </button>
                );
              })}
            </div>
          )}

          {/* 1. NEW PDF */}
          {modal === 'new-pdf' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="font-medium">Page Size</span>
                  <select value={newPreset} onChange={(e) => setNewPreset(e.target.value)} className={fieldCls}>
                    {Object.entries(PAGE_SIZE_PRESETS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-medium">Orientation</span>
                  <select value={newOrient} onChange={(e) => setNewOrient(e.target.value as any)} className={fieldCls}>
                    <option value="portrait">Portrait</option>
                    <option value="landscape">Landscape</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-medium">Pages</span>
                  <input type="number" min={1} max={100} value={newPages} onChange={(e) => setNewPages(Math.max(1, +e.target.value))} className={fieldCls} />
                </label>
                <label className="space-y-1">
                  <span className="font-medium">Template</span>
                  <select value={newTemplate} onChange={(e) => setNewTemplate(e.target.value as any)} className={fieldCls}>
                    <option value="blank">Blank White</option>
                    <option value="lined">Lined Notes</option>
                    <option value="grid">Engineering Grid</option>
                    <option value="cornell">Cornell Notes</option>
                    <option value="invoice">Invoice</option>
                    <option value="resume">Resume</option>
                  </select>
                </label>
              </div>
              <button
                onClick={async () => {
                  const bytes = await createBlankPdf(newPreset, newOrient, newPages, newTemplate);
                  await store.openPdfDocument(`${newTemplate}_${newPreset}.pdf`, bytes);
                  close();
                }}
                className={primaryBtn}
              >
                Create PDF Document
              </button>
            </div>
          )}

          {/* 2. REAL COMPRESS PDF (With Exact Size Savings!) */}
          {modal === 'compress' && tab && (
            <div className="space-y-3">
              <div className="p-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 flex justify-between items-center">
                <span>Current PDF Size</span>
                <strong className="font-mono">{formatBytes(tab.pdfBytes.length)}</strong>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ['low', 'Lossless', 'Clean xref & streams'],
                    ['balanced', 'Balanced', 'Subset fonts + linearize'],
                    ['maximum', 'Maximum', 'Compact rasterized streams'],
                  ] as const
                ).map(([lvl, lbl, sub]) => (
                  <button
                    key={lvl}
                    onClick={() => {
                      setCompressLevel(lvl);
                      setCompressPreview(null);
                    }}
                    className={`tap-btn p-2.5 rounded-xl border text-left cursor-pointer ${
                      compressLevel === lvl
                        ? 'bg-neutral-950 dark:bg-white text-white dark:text-black border-neutral-950 dark:border-white'
                        : 'border-neutral-200 dark:border-neutral-800'
                    }`}
                  >
                    <div className="font-semibold">{lbl}</div>
                    <div className="text-[10px] opacity-70 mt-0.5">{sub}</div>
                  </button>
                ))}
              </div>
              <button
                onClick={async () => {
                  store.setBusy('Compressing PDF...');
                  try {
                    const compiled = await compileDocumentToPdf(tab);
                    const out = compressPdfWithLevel(compiled, compressLevel);
                    setCompressPreview({ before: compiled.length, after: out.length, bytes: out });
                  } finally {
                    store.setBusy(null);
                  }
                }}
                className={primaryBtn}
              >
                <Minimize2 className="w-4 h-4" /> Run Compression
              </button>
              {compressPreview && (
                <div className="p-3 rounded-xl border border-neutral-200 dark:border-neutral-800 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-mono">
                      {formatBytes(compressPreview.before)} → <strong>{formatBytes(compressPreview.after)}</strong>
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-neutral-950 dark:bg-white text-white dark:text-black font-mono text-[11px]">
                      {Math.round(((compressPreview.before - compressPreview.after) / Math.max(1, compressPreview.before)) * 100)}% saved
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() => {
                        triggerDownload(compressPreview.bytes, tab.name.replace(/\.pdf$/i, '_compressed.pdf'));
                        close();
                      }}
                      className={primaryBtn}
                    >
                      Download Compressed
                    </button>
                    <button
                      onClick={() => {
                        store.replaceActivePdfBytes(compressPreview.bytes, true, true);
                        store.setToast('Applied compressed PDF in workspace', 'success');
                        close();
                      }}
                      className={secondaryBtn}
                    >
                      Replace Active Tab
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 3. UNLOCK ENCRYPTED PDF */}
          {modal === 'unlock' && (
            <div className="space-y-3">
              <label className="block p-6 rounded-xl border border-dashed border-neutral-300 dark:border-neutral-700 text-center cursor-pointer hover:border-neutral-500">
                <Unlock className="w-5 h-5 mx-auto mb-1.5" />
                <div className="font-medium">{unlockName || 'Select password-protected PDF'}</div>
                <input
                  type="file"
                  accept=".pdf"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    setUnlockName(f.name);
                    setUnlockBytes(await readFileAsUint8Array(f));
                  }}
                />
              </label>
              <input
                type="password"
                value={unlockPassword}
                onChange={(e) => setUnlockPassword(e.target.value)}
                placeholder="Enter authorized PDF password..."
                className={fieldCls}
              />
              <button
                disabled={!unlockBytes}
                onClick={async () => {
                  if (!unlockBytes) return;
                  const unlocked = unlockPdfWithPassword(unlockBytes, unlockPassword);
                  if (!unlocked) {
                    store.setToast('Incorrect password — decryption rejected', 'error');
                    return;
                  }
                  await store.openPdfDocument(unlockName.replace(/\.pdf$/i, '_unlocked.pdf'), unlocked);
                  triggerDownload(unlocked, unlockName.replace(/\.pdf$/i, '_unlocked.pdf'));
                  store.setToast('Unlocked & opened decrypted PDF', 'success');
                  close();
                }}
                className={primaryBtn}
              >
                <Unlock className="w-4 h-4" /> Unlock & Open PDF
              </button>
            </div>
          )}

          {/* 4. SIGNATURE STUDIO (With Genuine SHA-256 Fingerprint!) */}
          {modal === 'signature' && (
            <div className="space-y-3">
              <div className="flex gap-1 border-b border-neutral-200 dark:border-neutral-800 pb-2">
                {(['draw', 'type', 'upload', 'saved'] as const).map((t) => (
                  <button
                    key={t}
                    onClick={() => setSigTab(t)}
                    className={`tap-btn px-3 py-1.5 rounded-lg capitalize font-medium cursor-pointer ${
                      sigTab === t ? 'bg-neutral-950 dark:bg-white text-white dark:text-black' : 'bg-neutral-100 dark:bg-neutral-900'
                    }`}
                  >
                    {t === 'saved' ? `Saved (${store.savedSignatures.length})` : t}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input value={sigSigner} onChange={(e) => setSigSigner(e.target.value)} placeholder="Signer Name" className={fieldCls} />
                <input value={sigReason} onChange={(e) => setSigReason(e.target.value)} placeholder="Reason" className={fieldCls} />
              </div>
              <div className="flex flex-wrap items-center gap-4">
                <label className="flex items-center gap-1.5">Ink <input type="color" value={sigColor} onChange={(e) => setSigColor(e.target.value)} /></label>
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={sigInitials} onChange={(e) => setSigInitials(e.target.checked)} /> Initials</label>
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={sigStamp} onChange={(e) => setSigStamp(e.target.checked)} /> Embed SHA-256 & Date</label>
              </div>
              {sigTab === 'draw' && (
                <div className="space-y-2">
                  <canvas
                    ref={sigCanvasRef}
                    width={560}
                    height={160}
                    onPointerDown={(e) => {
                      const c = sigCanvasRef.current!;
                      const r = c.getBoundingClientRect();
                      const ctx = c.getContext('2d')!;
                      ctx.strokeStyle = sigColor;
                      ctx.lineWidth = 3;
                      ctx.lineCap = 'round';
                      ctx.beginPath();
                      ctx.moveTo(((e.clientX - r.left) / r.width) * c.width, ((e.clientY - r.top) / r.height) * c.height);
                      setSigDrawing(true);
                    }}
                    onPointerMove={(e) => {
                      if (!sigDrawing) return;
                      const c = sigCanvasRef.current!;
                      const r = c.getBoundingClientRect();
                      const ctx = c.getContext('2d')!;
                      ctx.lineTo(((e.clientX - r.left) / r.width) * c.width, ((e.clientY - r.top) / r.height) * c.height);
                      ctx.stroke();
                    }}
                    onPointerUp={() => setSigDrawing(false)}
                    className="w-full h-36 rounded-xl bg-white border border-dashed border-neutral-300 cursor-crosshair touch-none"
                  />
                  <div className="flex gap-2">
                    <button onClick={() => sigCanvasRef.current?.getContext('2d')?.clearRect(0, 0, 560, 160)} className={secondaryBtn}>Clear</button>
                    <button onClick={() => void placeSignatureDataUrl(sigCanvasRef.current!.toDataURL('image/png'), 'drawn', true)} className={primaryBtn}>
                      Save & Place Signature
                    </button>
                  </div>
                </div>
              )}
              {sigTab === 'type' && (
                <div className="space-y-2">
                  <input value={sigTypedText} onChange={(e) => setSigTypedText(e.target.value)} className={fieldCls} />
                  <div className="grid grid-cols-3 gap-2">
                    {[['Georgia, serif', 'Serif'], ['Brush Script MT, cursive', 'Script'], ['Inter, sans-serif', 'Sans']].map(([ff, lbl]) => (
                      <button key={ff} onClick={() => setSigFont(ff)} style={{ fontFamily: ff, color: sigColor }} className={`p-3 rounded-xl bg-white border text-lg italic cursor-pointer ${sigFont === ff ? 'border-neutral-950 ring-1 ring-neutral-950' : 'border-neutral-300'}`}>
                        {sigTypedText || lbl}
                      </button>
                    ))}
                  </div>
                  <button onClick={() => void placeSignatureDataUrl(renderTypedSigToDataUrl(), 'typed', true)} className={primaryBtn}>Place Typed Signature</button>
                </div>
              )}
              {sigTab === 'upload' && (
                <label className="block p-8 rounded-xl border border-dashed border-neutral-300 dark:border-neutral-700 text-center cursor-pointer">
                  <Upload className="w-5 h-5 mx-auto mb-1.5" />
                  <div>Upload PNG / JPG Signature</div>
                  <input type="file" accept="image/*" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (f) await placeSignatureDataUrl(await readFileAsDataUrl(f), 'uploaded', true); }} />
                </label>
              )}
              {sigTab === 'saved' && (
                <div className="grid grid-cols-2 gap-2">
                  {store.savedSignatures.length === 0 ? (
                    <div className="col-span-2 text-center py-6 text-neutral-400">No saved signatures yet.</div>
                  ) : (
                    store.savedSignatures.map((s) => (
                      <div key={s.id} className="p-2 rounded-xl border border-neutral-200 dark:border-neutral-800 space-y-1.5">
                        <div className="h-14 bg-white rounded-lg flex items-center justify-center p-1 cursor-pointer" onClick={() => void placeSignatureDataUrl(s.src, s.kind, false)}>
                          <img src={s.src} alt={s.name} className="max-h-full object-contain" />
                        </div>
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="truncate">{s.name}</span>
                          <button onClick={() => void store.removeSavedSignature(s.id)} className="text-red-500 p-1 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          )}

          {/* 5. OCR STUDIO */}
          {modal === 'ocr' && tab && (
            <div className="space-y-3">
              <p className="text-neutral-500">Tesseract.js WASM recognizes text from scanned PDFs (English, Hindi Devanagari & more) and embeds an invisible searchable layer.</p>
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="font-medium">Language</span>
                  <select value={ocrLang} onChange={(e) => setOcrLang(e.target.value)} className={fieldCls}>
                    {OCR_LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-medium">Pages</span>
                  <select value={ocrScope} onChange={(e) => setOcrScope(e.target.value as any)} className={fieldCls}>
                    <option value="current">Current Page ({tab.currentPage + 1})</option>
                    <option value="all">All Pages ({tab.pageCount})</option>
                  </select>
                </label>
              </div>
              <div className="flex flex-wrap gap-4">
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={ocrEnhance} onChange={(e) => setOcrEnhance(e.target.checked)} /> Clean scan shadows</label>
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={ocrBinarize} onChange={(e) => setOcrBinarize(e.target.checked)} /> B&W threshold</label>
              </div>
              <button
                onClick={async () => {
                  const indices = ocrScope === 'current' ? [tab.currentPage] : tab.pages.map((p) => p.index);
                  setOcrProgress('Starting Tesseract WASM...');
                  try {
                    const res = await runOcrOnPages(
                      tab.pdfBytes,
                      indices,
                      ocrLang,
                      ocrEnhance ? { brightness: 5, contrast: 25, grayscale: true, binarize: ocrBinarize, removeShadows: true } : null,
                      (info) => setOcrProgress(`Page ${info.pageIndex + 1}: ${info.status} (${Math.round(info.progress * 100)}%)`)
                    );
                    setOcrResults(res);
                    setOcrProgress(`Done — recognized ${res.reduce((a, r) => a + r.words.length, 0)} words.`);
                  } catch (err: any) {
                    setOcrProgress(`OCR error: ${err?.message || 'failed'}`);
                  }
                }}
                className={primaryBtn}
              >
                <ScanText className="w-4 h-4" /> Run OCR
              </button>
              {ocrProgress && <div className="p-2.5 rounded-xl bg-neutral-100 dark:bg-neutral-900 font-mono text-[11px]">{ocrProgress}</div>}
              {ocrResults.length > 0 && (
                <div className="space-y-2">
                  <textarea rows={5} readOnly value={ocrResults.map((r) => `=== Page ${r.pageIndex + 1} (${r.confidence}%) ===\n${r.text}`).join('\n\n')} className={`${fieldCls} font-mono text-[11px]`} />
                  <div className="flex gap-2">
                    <button
                      onClick={async () => {
                        const out = await embedOcrLayerIntoPdf(tab.pdfBytes, ocrResults);
                        store.replaceActivePdfBytes(out, false, true);
                        store.setToast('Embedded searchable OCR text layer', 'success');
                        close();
                      }}
                      className={primaryBtn}
                    >
                      Embed Searchable Layer
                    </button>
                    <button onClick={() => triggerDownload(ocrResults.map((r) => r.text).join('\n\n'), 'ocr.txt', 'text/plain')} className={secondaryBtn}>TXT</button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 6. SECURITY & ENCRYPTION */}
          {modal === 'security' && tab && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1"><span className="font-medium">Open Password (AES-256)</span><input type="password" value={userPw} onChange={(e) => setUserPw(e.target.value)} className={fieldCls} /></label>
                <label className="space-y-1"><span className="font-medium">Owner Password</span><input type="password" value={ownerPw} onChange={(e) => setOwnerPw(e.target.value)} className={fieldCls} /></label>
              </div>
              <div className="grid grid-cols-2 gap-2 p-3 rounded-xl bg-neutral-100 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800">
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={allowPrint} onChange={(e) => setAllowPrint(e.target.checked)} /> Allow Printing</label>
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={allowCopy} onChange={(e) => setAllowCopy(e.target.checked)} /> Allow Copying</label>
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={allowEdit} onChange={(e) => setAllowEdit(e.target.checked)} /> Allow Editing</label>
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={sanitizeMeta} onChange={(e) => setSanitizeMeta(e.target.checked)} /> Scrub Metadata</label>
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={removeJs} onChange={(e) => setRemoveJs(e.target.checked)} /> Strip JavaScript</label>
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={removeAtt} onChange={(e) => setRemoveAtt(e.target.checked)} /> Strip Attachments</label>
                <label className="flex items-center gap-1.5 col-span-2"><input type="checkbox" checked={flattenAll} onChange={(e) => setFlattenAll(e.target.checked)} /> Flatten All Annotations & Forms</label>
              </div>
              <button
                onClick={async () => {
                  store.setBusy('Encrypting & sanitizing PDF...');
                  try {
                    const out = await compileDocumentToPdf(tab, {
                      applyPendingRedactions: true,
                      security: {
                        userPassword: userPw || undefined,
                        ownerPassword: ownerPw || userPw || undefined,
                        encryptAes256: Boolean(userPw || ownerPw),
                        allowPrint, allowCopy, allowEdit, allowAnnotate: allowEdit, allowForm: allowEdit,
                        sanitizeMetadata: sanitizeMeta, removeJavaScript: removeJs, removeAttachments: removeAtt,
                        flattenAnnotations: flattenAll, flattenForms: flattenAll, linearize: false, compress: true,
                      },
                    });
                    triggerDownload(out, tab.name.replace(/\.pdf$/i, '_protected.pdf'));
                    store.setToast('Exported protected PDF', 'success');
                    close();
                  } finally {
                    store.setBusy(null);
                  }
                }}
                className={primaryBtn}
              >
                <Lock className="w-4 h-4" /> Export Protected PDF
              </button>
              {tab.redactionAudit.length > 0 && (
                <button onClick={() => triggerDownload(JSON.stringify(tab.redactionAudit, null, 2), 'redaction_audit.json', 'application/json')} className={`${secondaryBtn} w-full`}>
                  Download Redaction Audit ({tab.redactionAudit.length})
                </button>
              )}
            </div>
          )}

          {/* 7. EXPORT CENTER */}
          {modal === 'export' && tab && (
            <div className="grid grid-cols-2 gap-2.5">
              <button onClick={async () => { triggerDownload(await compileDocumentToPdf(tab), tab.name.replace(/\.pdf$/i, '_edited.pdf')); close(); }} className="tap-btn p-3 rounded-xl border border-neutral-200 dark:border-neutral-800 hover:border-neutral-500 text-left cursor-pointer">
                <div className="font-semibold">Edited PDF</div>
                <div className="text-[11px] text-neutral-500">Preserves text, forms & outline</div>
              </button>
              <button onClick={async () => { triggerDownload(await compileDocumentToPdf(tab, { security: { encryptAes256: false, allowPrint: true, allowCopy: true, allowEdit: true, allowAnnotate: true, allowForm: true, sanitizeMetadata: false, removeJavaScript: false, removeAttachments: false, flattenAnnotations: true, flattenForms: true, linearize: true, compress: true } }), tab.name.replace(/\.pdf$/i, '_flattened.pdf')); close(); }} className="tap-btn p-3 rounded-xl border border-neutral-200 dark:border-neutral-800 hover:border-neutral-500 text-left cursor-pointer">
                <div className="font-semibold">Flattened Fast-Web PDF</div>
                <div className="text-[11px] text-neutral-500">Linearized & baked archive</div>
              </button>
              <button onClick={async () => { const c = await compileDocumentToPdf(tab); triggerDownload(await exportPdfPagesAsImagesZip(c, tab.pageCount, 'png', 2), 'pages_png.zip', 'application/zip'); close(); }} className="tap-btn p-3 rounded-xl border border-neutral-200 dark:border-neutral-800 hover:border-neutral-500 text-left cursor-pointer">
                <div className="font-semibold">Pages as PNG (ZIP)</div>
                <div className="text-[11px] text-neutral-500">2x lossless raster images</div>
              </button>
              <button onClick={async () => { const c = await compileDocumentToPdf(tab); triggerDownload(await exportPdfPagesAsImagesZip(c, tab.pageCount, 'jpg', 2), 'pages_jpg.zip', 'application/zip'); close(); }} className="tap-btn p-3 rounded-xl border border-neutral-200 dark:border-neutral-800 hover:border-neutral-500 text-left cursor-pointer">
                <div className="font-semibold">Pages as JPG (ZIP)</div>
                <div className="text-[11px] text-neutral-500">Compact JPEG pages</div>
              </button>
              <button onClick={async () => { const c = await compileDocumentToPdf(tab); triggerDownload(convertPdfToSvg(c, tab.currentPage), `page_${tab.currentPage + 1}.svg`, 'image/svg+xml'); close(); }} className="tap-btn p-3 rounded-xl border border-neutral-200 dark:border-neutral-800 hover:border-neutral-500 text-left cursor-pointer">
                <div className="font-semibold">True Vector SVG</div>
                <div className="text-[11px] text-neutral-500">Real SVG paths & text via MuPDF</div>
              </button>
              <button onClick={async () => { const c = await compileDocumentToPdf(tab); const txt = extractFullDocumentText(c).map((p) => `--- Page ${p.pageIndex + 1} ---\n${p.text}`).join('\n\n'); triggerDownload(txt, tab.name.replace(/\.pdf$/i, '.txt'), 'text/plain'); close(); }} className="tap-btn p-3 rounded-xl border border-neutral-200 dark:border-neutral-800 hover:border-neutral-500 text-left cursor-pointer">
                <div className="font-semibold">Plain Text (.txt)</div>
                <div className="text-[11px] text-neutral-500">UTF-8 extracted text</div>
              </button>
            </div>
          )}

          {/* 8. CONVERT STUDIO */}
          {modal === 'convert' && (
            <div className="space-y-4">
              {tab && (
                <div className="space-y-2">
                  <div className="text-[10px] font-semibold uppercase text-neutral-400">Export Active PDF To</div>
                  <div className="grid grid-cols-3 gap-2">
                    <button onClick={async () => { const c = await compileDocumentToPdf(tab); triggerDownload(await convertPdfToDocx(c, tab.metadata.title || tab.name), tab.name.replace(/\.pdf$/i, '.docx'), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'); close(); }} className={secondaryBtn}>Word (.docx)</button>
                    <button onClick={async () => { const c = await compileDocumentToPdf(tab); triggerDownload(convertPdfToXlsx(c), tab.name.replace(/\.pdf$/i, '.xlsx'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); close(); }} className={secondaryBtn}>Excel (.xlsx)</button>
                    <button onClick={async () => { const c = await compileDocumentToPdf(tab); triggerDownload(await convertPdfToPptx(c, tab.pageCount), tab.name.replace(/\.pdf$/i, '.pptx'), 'application/vnd.openxmlformats-officedocument.presentationml.presentation'); close(); }} className={secondaryBtn}>PPTX</button>
                    <button onClick={async () => { const c = await compileDocumentToPdf(tab); triggerDownload(convertPdfToHtml(c, tab.name), tab.name.replace(/\.pdf$/i, '.html'), 'text/html'); close(); }} className={secondaryBtn}>HTML</button>
                    <button onClick={async () => { const c = await compileDocumentToPdf(tab); triggerDownload(convertPdfToSvg(c, tab.currentPage), `page_${tab.currentPage + 1}.svg`, 'image/svg+xml'); close(); }} className={secondaryBtn}>Vector SVG</button>
                    <button onClick={async () => { const c = await compileDocumentToPdf(tab); triggerDownload(await exportPdfPagesAsImagesZip(c, tab.pageCount, 'webp', 2), 'pages_webp.zip', 'application/zip'); close(); }} className={secondaryBtn}>WebP ZIP</button>
                  </div>
                </div>
              )}
              <div className="space-y-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
                <div className="text-[10px] font-semibold uppercase text-neutral-400">Import to PDF</div>
                <label className="block p-6 rounded-xl border border-dashed border-neutral-300 dark:border-neutral-700 text-center cursor-pointer hover:border-neutral-500">
                  <Upload className="w-5 h-5 mx-auto mb-1.5" />
                  <div className="font-medium">Word (.docx), Excel (.xlsx), HTML, TXT, or Images</div>
                  <input
                    type="file"
                    multiple
                    accept=".docx,.xlsx,.xls,.html,.htm,.txt,.md,image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const files = Array.from(e.target.files || []);
                      const imgs = files.filter((f) => f.type.startsWith('image/'));
                      if (imgs.length > 0) {
                        const list = await Promise.all(imgs.map(async (f) => ({ bytes: await readFileAsUint8Array(f), mimeType: f.type, name: f.name })));
                        await store.openPdfDocument('Images.pdf', await convertImagesToPdf(list));
                      }
                      for (const f of files.filter((x) => !x.type.startsWith('image/'))) {
                        const bytes = await readFileAsUint8Array(f);
                        const lower = f.name.toLowerCase();
                        const pdf = lower.endsWith('.docx')
                          ? await convertDocxToPdf(bytes, f.name)
                          : lower.endsWith('.xlsx') || lower.endsWith('.xls')
                          ? await convertXlsxToPdf(bytes, f.name)
                          : lower.endsWith('.html') || lower.endsWith('.htm')
                          ? await convertHtmlToPdf(new TextDecoder().decode(bytes), f.name)
                          : await convertTextToPdf(new TextDecoder().decode(bytes), f.name);
                        await store.openPdfDocument(f.name.replace(/\.[^.]+$/, '.pdf'), pdf);
                      }
                      close();
                    }}
                  />
                </label>
              </div>
            </div>
          )}

          {/* 9. WATERMARK */}
          {modal === 'watermark' && tab && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1 col-span-2"><span className="font-medium">Watermark Text</span><input value={wmText} onChange={(e) => setWmText(e.target.value)} className={fieldCls} /></label>
                <label className="space-y-1"><span className="font-medium">Size</span><input type="number" value={wmSize} onChange={(e) => setWmSize(+e.target.value)} className={fieldCls} /></label>
                <label className="space-y-1"><span className="font-medium">Angle (°)</span><input type="number" value={wmRotation} onChange={(e) => setWmRotation(+e.target.value)} className={fieldCls} /></label>
                <label className="space-y-1"><span className="font-medium">Position</span><select value={wmPos} onChange={(e) => setWmPos(e.target.value as any)} className={fieldCls}><option value="center">Center</option><option value="tiled">Tiled</option><option value="top">Top</option><option value="bottom">Bottom</option></select></label>
                <label className="space-y-1"><span className="font-medium">Pages</span><input value={wmRange} onChange={(e) => setWmRange(e.target.value)} className={fieldCls} /></label>
                <label className="space-y-1"><span className="font-medium">Color</span><input type="color" value={wmColor} onChange={(e) => setWmColor(e.target.value)} className="w-full h-9 rounded-lg" /></label>
                <label className="space-y-1"><span className="font-medium">Opacity ({Math.round(wmOpacity * 100)}%)</span><input type="range" min={0.05} max={0.9} step={0.05} value={wmOpacity} onChange={(e) => setWmOpacity(+e.target.value)} className="w-full accent-neutral-900 dark:accent-white mt-2" /></label>
              </div>
              <button onClick={async () => { const out = await applyWatermarkToPdf(tab.pdfBytes, { kind: 'text', text: wmText, fontSize: wmSize, color: wmColor, opacity: wmOpacity, rotation: wmRotation, position: wmPos, pageRange: wmRange }); store.replaceActivePdfBytes(out, false, true); store.setToast('Watermark applied', 'success'); close(); }} className={primaryBtn}>
                Apply Watermark
              </button>
            </div>
          )}

          {/* 10. HEADERS & FOOTERS */}
          {modal === 'headers-footers' && tab && (
            <div className="space-y-3">
              <p className="text-neutral-500 font-mono text-[11px]">Tokens: {'{page}'} · {'{total}'} · {'{date}'}</p>
              <div className="grid grid-cols-3 gap-2">
                <input value={hfHLeft} onChange={(e) => setHfHLeft(e.target.value)} placeholder="Header L" className={fieldCls} />
                <input value={hfHCenter} onChange={(e) => setHfHCenter(e.target.value)} placeholder="Header C" className={fieldCls} />
                <input value={hfHRight} onChange={(e) => setHfHRight(e.target.value)} placeholder="Header R" className={fieldCls} />
                <input value={hfFLeft} onChange={(e) => setHfFLeft(e.target.value)} placeholder="Footer L" className={fieldCls} />
                <input value={hfFCenter} onChange={(e) => setHfFCenter(e.target.value)} placeholder="Footer C" className={fieldCls} />
                <input value={hfFRight} onChange={(e) => setHfFRight(e.target.value)} placeholder="Footer R" className={fieldCls} />
              </div>
              <button onClick={async () => { const out = await applyHeadersAndFooters(tab.pdfBytes, { headerLeft: hfHLeft, headerCenter: hfHCenter, headerRight: hfHRight, footerLeft: hfFLeft, footerCenter: hfFCenter, footerRight: hfFRight, fontSize: 9, color: '#404040', margin: 28, startPage: 1 }); store.replaceActivePdfBytes(out, false, true); store.setToast('Applied headers & footers', 'success'); close(); }} className={primaryBtn}>
                Apply Headers & Footers
              </button>
            </div>
          )}

          {/* 11. BATES */}
          {modal === 'bates' && tab && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1"><span className="font-medium">Prefix</span><input value={batesPrefix} onChange={(e) => setBatesPrefix(e.target.value)} className={fieldCls} /></label>
                <label className="space-y-1"><span className="font-medium">Suffix</span><input value={batesSuffix} onChange={(e) => setBatesSuffix(e.target.value)} className={fieldCls} /></label>
                <label className="space-y-1"><span className="font-medium">Start #</span><input type="number" value={batesStart} onChange={(e) => setBatesStart(+e.target.value)} className={fieldCls} /></label>
                <label className="space-y-1"><span className="font-medium">Digits</span><input type="number" min={1} max={12} value={batesDigits} onChange={(e) => setBatesDigits(+e.target.value)} className={fieldCls} /></label>
                <label className="space-y-1 col-span-2"><span className="font-medium">Corner</span><select value={batesPos} onChange={(e) => setBatesPos(e.target.value as any)} className={fieldCls}><option value="bottom-right">Bottom Right</option><option value="bottom-left">Bottom Left</option><option value="bottom-center">Bottom Center</option><option value="top-right">Top Right</option><option value="top-left">Top Left</option></select></label>
              </div>
              <div className="p-2.5 rounded-xl bg-neutral-100 dark:bg-neutral-900 font-mono">
                {batesPrefix}{String(batesStart).padStart(batesDigits, '0')}{batesSuffix}
              </div>
              <button onClick={async () => { const out = await applyBatesNumbering(tab.pdfBytes, { prefix: batesPrefix, suffix: batesSuffix, startNumber: batesStart, digits: batesDigits, position: batesPos, fontSize: 10, color: '#171717' }); store.replaceActivePdfBytes(out, false, true); store.setToast('Applied Bates numbering', 'success'); close(); }} className={primaryBtn}>
                Apply Bates Numbering
              </button>
            </div>
          )}

          {/* 12. COMPARE */}
          {modal === 'compare' && tab && (
            <div className="space-y-3">
              <label className="flex items-center justify-center gap-2 p-5 rounded-xl border border-dashed border-neutral-300 dark:border-neutral-700 cursor-pointer hover:border-neutral-500">
                <GitCompare className="w-4 h-4" />
                <span>{compareFileName || 'Choose second PDF to compare'}</span>
                <input type="file" accept=".pdf" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; setCompareFileName(f.name); const b = await readFileAsUint8Array(f); const a = await compileDocumentToPdf(tab); setCompareResults(compareTwoPdfs(a, b)); }} />
              </label>
              {compareResults.map((d) => (
                <div key={d.pageIndex} className="p-3 rounded-xl border border-neutral-200 dark:border-neutral-800 space-y-2">
                  <div className="flex justify-between font-medium">
                    <span>Page {d.pageIndex + 1}</span>
                    <span className="font-mono text-[11px]">+{d.addedWords} / -{d.removedWords} · {d.pixelDiffPercent}% diff</span>
                  </div>
                  <div className="p-2 rounded-lg bg-neutral-50 dark:bg-neutral-950 max-h-28 overflow-y-auto leading-relaxed">
                    {d.diffParts.map((part, idx) => (
                      <span key={idx} className={part.added ? 'bg-emerald-500/20' : part.removed ? 'bg-red-500/20 line-through' : ''}>{part.value}</span>
                    ))}
                  </div>
                  {d.overlayDataUrl && <img src={d.overlayDataUrl} alt="Diff" className="max-h-52 mx-auto rounded-lg border border-neutral-200 dark:border-neutral-800" />}
                </div>
              ))}
            </div>
          )}

          {/* 13. BATCH */}
          {modal === 'batch' && (
            <div className="space-y-3">
              <label className="flex items-center justify-center gap-2 p-5 rounded-xl border border-dashed border-neutral-300 dark:border-neutral-700 cursor-pointer hover:border-neutral-500">
                <Files className="w-4 h-4" />
                <span>Add PDFs ({batchFiles.length} queued)</span>
                <input type="file" accept=".pdf" multiple className="hidden" onChange={async (e) => { const files = Array.from(e.target.files || []); const loaded = await Promise.all(files.map(async (f) => ({ name: f.name, bytes: await readFileAsUint8Array(f) }))); setBatchFiles((prev) => [...prev, ...loaded]); }} />
              </label>
              <select value={batchOp} onChange={(e) => setBatchOp(e.target.value as any)} className={fieldCls}>
                <option value="compress">Compress & Linearize</option>
                <option value="watermark">Watermark ("CONFIDENTIAL")</option>
                <option value="bates">Sequential Bates Numbering</option>
                <option value="rotate">Rotate 90°</option>
                <option value="redact-regex">Regex Permanent Redact</option>
                <option value="sanitize">Sanitize Metadata & JS</option>
                <option value="to-docx">Convert to Word (.docx)</option>
                <option value="to-txt">Extract Text (.txt)</option>
              </select>
              {batchOp === 'redact-regex' && <input value={batchRegex} onChange={(e) => setBatchRegex(e.target.value)} className={`${fieldCls} font-mono`} />}
              <div className="grid grid-cols-2 gap-2">
                <input value={batchPrefix} onChange={(e) => setBatchPrefix(e.target.value)} placeholder="Prefix" className={fieldCls} />
                <input value={batchSuffix} onChange={(e) => setBatchSuffix(e.target.value)} placeholder="Suffix" className={fieldCls} />
              </div>
              <button
                disabled={batchFiles.length === 0}
                onClick={async () => {
                  store.setBusy(`Processing ${batchFiles.length} file(s)...`);
                  try {
                    const op: BatchOperation =
                      batchOp === 'watermark' ? { kind: 'watermark', config: { kind: 'text', text: 'CONFIDENTIAL', fontSize: 48, color: '#525252', opacity: 0.2, rotation: 35, position: 'center', pageRange: 'all' } }
                      : batchOp === 'bates' ? { kind: 'bates', config: { prefix: 'BATCH-', suffix: '', startNumber: 1, digits: 6, position: 'bottom-right', fontSize: 10, color: '#111111' } }
                      : batchOp === 'rotate' ? { kind: 'rotate', degrees: 90 }
                      : batchOp === 'redact-regex' ? { kind: 'redact-regex', pattern: batchRegex }
                      : { kind: batchOp };
                    triggerDownload(await runBatchProcess(batchFiles, op, batchPrefix, batchSuffix), `batch_${batchOp}.zip`, 'application/zip');
                    close();
                  } finally {
                    store.setBusy(null);
                  }
                }}
                className={primaryBtn}
              >
                Process & Download ZIP
              </button>
            </div>
          )}

          {/* 14. SPLIT & MERGE */}
          {modal === 'split-merge' && tab && (
            <div className="space-y-3">
              <div className="p-3 rounded-xl border border-neutral-200 dark:border-neutral-800 space-y-2">
                <div className="font-semibold">Merge PDFs with Active Document</div>
                <input type="file" accept=".pdf" multiple onChange={async (e) => { const list = await Promise.all(Array.from(e.target.files || []).map(async (f) => ({ name: f.name, bytes: await readFileAsUint8Array(f) }))); setMergeList(list); }} />
                <button disabled={mergeList.length === 0} onClick={async () => { const merged = await mergePdfs([tab.pdfBytes, ...mergeList.map((m) => m.bytes)]); store.replaceActivePdfBytes(merged, false, true); store.setToast('Merged PDFs', 'success'); close(); }} className={primaryBtn}>
                  Append {mergeList.length} PDF(s)
                </button>
              </div>
              <div className="p-3 rounded-xl border border-neutral-200 dark:border-neutral-800 space-y-2">
                <div className="font-semibold">Extract Page Range to New Tab</div>
                <div className="flex gap-2">
                  <input value={extractRange} onChange={(e) => setExtractRange(e.target.value)} placeholder="1-2, 4" className={fieldCls} />
                  <button onClick={async () => { const idx = parsePageRange(extractRange, tab.pageCount); await store.openPdfDocument(`Pages_${extractRange}.pdf`, await extractPagesFromPdf(tab.pdfBytes, idx)); close(); }} className={secondaryBtn}>Extract</button>
                </div>
              </div>
              <div className="p-3 rounded-xl border border-neutral-200 dark:border-neutral-800 space-y-2">
                <div className="font-semibold">Split Every N Pages (ZIP)</div>
                <div className="flex gap-2">
                  <input type="number" min={1} max={tab.pageCount} value={splitEvery} onChange={(e) => setSplitEvery(Math.max(1, +e.target.value))} className="w-24 p-2 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950" />
                  <button onClick={async () => { const parts = await splitPdfByEveryN(tab.pdfBytes, splitEvery); const zip = new JSZip(); parts.forEach((p) => zip.file(p.name, p.bytes)); triggerDownload(await zip.generateAsync({ type: 'uint8array' }), 'split_pages.zip', 'application/zip'); close(); }} className={secondaryBtn}>Split ZIP</button>
                </div>
              </div>
            </div>
          )}

          {/* 15. CROP PAGES */}
          {modal === 'crop-pages' && tab && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1"><span className="font-medium">Margin (pt)</span><input type="number" min={0} max={200} value={cropMargin} onChange={(e) => setCropMargin(+e.target.value)} className={fieldCls} /></label>
                <label className="space-y-1"><span className="font-medium">Pages</span><input value={cropScope} onChange={(e) => setCropScope(e.target.value)} placeholder="all, odd, even" className={fieldCls} /></label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button onClick={async () => { const idx = parsePageRange(cropScope, tab.pageCount); const pm = tab.pages[tab.currentPage]; store.replaceActivePdfBytes(await cropPagesInPdf(tab.pdfBytes, idx, { x: cropMargin, y: cropMargin, width: Math.max(40, pm.width - cropMargin * 2), height: Math.max(40, pm.height - cropMargin * 2) }), true, true); close(); }} className={primaryBtn}>Apply Crop</button>
                <button onClick={async () => { const idx = parsePageRange(cropScope, tab.pageCount); store.replaceActivePdfBytes(await autoTrimWhiteMargins(tab.pdfBytes, idx), true, true); store.setToast('Auto-trimmed white margins', 'success'); close(); }} className={secondaryBtn}>Auto-Trim White</button>
              </div>
            </div>
          )}

          {/* 16. RESIZE PAGES */}
          {modal === 'page-resize' && tab && (
            <div className="space-y-3">
              <select value={resizePreset} onChange={(e) => setResizePreset(e.target.value)} className={fieldCls}>
                {Object.entries(PAGE_SIZE_PRESETS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
              <button onClick={async () => { const p = PAGE_SIZE_PRESETS[resizePreset]; store.replaceActivePdfBytes(await resizePagesInPdf(tab.pdfBytes, tab.pages.map((pg) => pg.index), p.width, p.height), true, true); store.setToast(`Resized to ${resizePreset}`, 'success'); close(); }} className={primaryBtn}>
                Resize All Pages
              </button>
            </div>
          )}

          {/* 17. ACCESSIBILITY & PREFLIGHT */}
          {modal === 'accessibility' && tab && (() => {
            const issues = runAccessibilityAndPreflight(tab.pdfBytes, tab.metadata);
            return (
              <div className="space-y-2.5">
                {issues.map((iss) => (
                  <div key={iss.id} className="p-2.5 rounded-xl border border-neutral-200 dark:border-neutral-800 flex items-start gap-2.5">
                    {iss.severity === 'pass' ? <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" /> : iss.severity === 'error' ? <AlertCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" /> : iss.severity === 'warning' ? <AlertTriangle className="w-4 h-4 text-neutral-500 shrink-0 mt-0.5" /> : <Info className="w-4 h-4 text-neutral-400 shrink-0 mt-0.5" />}
                    <div>
                      <div className="font-semibold">{iss.rule}</div>
                      <div className="text-neutral-500">{iss.message}</div>
                    </div>
                  </div>
                ))}
                <button onClick={() => { store.updateMetadata({ title: tab.metadata.title || tab.name.replace(/\.pdf$/i, ''), language: tab.metadata.language || 'en' }); store.setToast('Fixed Title & Language metadata', 'success'); }} className={primaryBtn}>
                  Auto-Fix Metadata & Language
                </button>
              </div>
            );
          })()}

          {/* 18. METADATA */}
          {modal === 'metadata' && tab && (
            <div className="space-y-2.5">
              {([['title', 'Title'], ['author', 'Author'], ['subject', 'Subject'], ['keywords', 'Keywords'], ['language', 'Language']] as const).map(([field, lbl]) => (
                <label key={field} className="block space-y-1">
                  <span className="font-medium">{lbl}</span>
                  <input value={(tab.metadata as any)[field] || ''} onChange={(e) => store.updateMetadata({ [field]: e.target.value })} className={fieldCls} />
                </label>
              ))}
              <button onClick={close} className={primaryBtn}>Done</button>
            </div>
          )}

          {/* 19. PRINT */}
          {modal === 'print' && tab && (
            <div className="space-y-3 text-center">
              <p className="text-neutral-500">Compile all live edits into a clean PDF for native system printing.</p>
              <button onClick={async () => { const b = await compileDocumentToPdf(tab); const url = URL.createObjectURL(new Blob([b as BlobPart], { type: 'application/pdf' })); const w = window.open(url, '_blank'); w?.addEventListener('load', () => w.print()); close(); }} className={primaryBtn}>
                <Printer className="w-4 h-4" /> Open Print Preview
              </button>
            </div>
          )}

          {/* 20. EVERY BUTTON EXPLAINED (A–Z) & KEYBOARD SHORTCUTS */}
          {modal === 'shortcuts' && (
            <div className="space-y-4">
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400 mb-2">
                  Every Button &amp; Tool Explained (A–Z)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-60 overflow-y-auto pr-1">
                  {[
                    ['Edit Text (TRUE)', 'T', 'Directly edits, recolors, resizes, moves, or deletes original PDF text inside the stream without breaking backgrounds.'],
                    ['Add Text / Comb', 'N', 'Click anywhere to type transparent/boxed English or Hindi text. Comb mode splits characters into equal form cells (PAN/ZIP/Date).'],
                    ['Checkmark ✓', 'K', 'Single-click anywhere on a form to stamp a crisp checkmark.'],
                    ['Detect Blanks', 'Forms', 'Scans underscores (____) and form prompts locally via MuPDF and drops editable transparent boxes automatically.'],
                    ['Whiteout vs Redact', 'W / R', 'Whiteout covers visually with paper fill; Redact + Apply Redactions permanently destroys underlying PDF bytes forever.'],
                    ['Floating Object Bar', 'Click', 'Select any text/shape/image to instantly resize, bold, recolor, toggle transparent/white background, rotate 90°, duplicate, or delete.'],
                    ['Shapes & Freehand', 'S / D', '30 vector shapes (arrows, callouts, flowcharts) + smooth drawing brush with rotation knob & 45°/90° haptic snap.'],
                    ['Items Stack (Right)', 'Panel', 'Reorder added elements front/back, hide/show, lock, or clear the page (just like iLovePDF Layers).'],
                    ['Quick Find & Replace', '⌘F', 'Floating top-right search pill with instant match jump and document-wide Replace All.'],
                    ['Split Export CTA', '⌘S', 'Download edited PDF, Print, Compress with real byte savings, or Export true vector SVG & TXT.'],
                  ].map(([name, key, desc]) => (
                    <div key={name} className="p-2.5 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200/70 dark:border-neutral-800 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[11px] text-neutral-950 dark:text-white">{name}</span>
                        <kbd className="px-1.5 py-0.5 rounded bg-white dark:bg-black border border-neutral-200 dark:border-neutral-800 font-mono text-[9px] text-neutral-500">{key}</kbd>
                      </div>
                      <p className="text-[10.5px] text-neutral-500 leading-snug">{desc}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400 mb-2">
                  Keyboard Shortcuts
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {[
                    ['⌘ / Ctrl + K', 'Command Palette'],
                    ['⌘ / Ctrl + F', 'Quick Find & Replace'],
                    ['⌘ / Ctrl + S', 'Export Edited PDF'],
                    ['⌘ / Ctrl + Z / Y', 'Undo / Redo'],
                    ['⌘ / Ctrl + D', 'Duplicate Selected'],
                    ['V / H / T / N / K', 'Select / Pan / Edit / Text / Check'],
                    ['S / D / E / W / R', 'Shape / Draw / Erase / Whiteout / Redact'],
                    ['? / Esc', 'Tool Guide / Cancel & Deselect'],
                  ].map(([k, desc]) => (
                    <div key={k} className="flex items-center justify-between p-2 rounded-xl bg-neutral-100 dark:bg-neutral-900 text-[11px]">
                      <span className="text-neutral-500 truncate pr-2">{desc}</span>
                      <kbd className="px-1.5 py-0.5 rounded bg-white dark:bg-black border border-neutral-200 dark:border-neutral-800 font-mono text-[10px] shrink-0">{k}</kbd>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
