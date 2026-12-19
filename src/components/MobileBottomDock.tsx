import React, { useRef } from 'react';
import {
  MousePointer2,
  FileEdit,
  Type,
  PenTool,
  Square,
  Highlighter,
  Eraser,
  ShieldAlert,
  Signature,
  Crop,
  Image as ImageIcon,
  SlidersHorizontal,
  LayoutGrid,
  Search,
  Check,
  X,
  ChevronLeft,
  ChevronRight,
  CheckSquare,
  Wand2,
} from 'lucide-react';
import { getActiveTab, useEditorStore } from '../store/useEditorStore';
import { compileDocumentToPdf } from '../engine/pdfCompiler';
import { readFileAsDataUrl } from '../utils/download';
import { triggerHaptic } from '../utils/haptics';
import { RightPropertiesPanel } from './RightPropertiesPanel';
import { LeftSidebar } from './LeftSidebar';

/**
 * Mobile-first floating bottom tool dock + native slide-up bottom sheet.
 * Gives phones a smooth, thumb-friendly, zero-clutter editing experience with haptics!
 */
export const MobileBottomDock: React.FC = () => {
  const store = useEditorStore();
  const tab = getActiveTab(store);
  const imgRef = useRef<HTMLInputElement>(null);

  if (!tab || store.isPresentationMode) return null;

  const hasChanges =
    tab.objects.length > 0 ||
    Object.values(tab.extractedTexts).flat().some((b) => b.modified || b.deleted);

  const handleInsertImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const dataUrl = await readFileAsDataUrl(file);
    const img = new Image();
    img.onload = () => {
      const w = Math.min(200, img.naturalWidth);
      const h = w * (img.naturalHeight / Math.max(1, img.naturalWidth));
      store.addObject({
        id: `img-${Date.now().toString(36)}`,
        type: 'image',
        pageIndex: tab.currentPage,
        layerId: tab.activeLayerId,
        x: 50,
        y: 100,
        width: w,
        height: h,
        rotation: 0,
        opacity: 1,
        locked: false,
        visible: true,
        zIndex: tab.objects.length + 1,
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
      store.setToast('Image placed', 'success');
    };
    img.src = dataUrl;
    e.target.value = '';
  };

  const handleCommit = async () => {
    triggerHaptic('medium');
    store.setBusy('Saving edits to PDF stream...');
    try {
      const bytes = await compileDocumentToPdf(tab);
      store.replaceActivePdfBytes(bytes, true, true);
      store.setToast('Saved edits to PDF stream', 'success');
    } finally {
      store.setBusy(null);
    }
  };

  const dockItems: Array<{
    id: string;
    label: string;
    Icon: React.FC<{ className?: string }>;
    active?: boolean;
    onClick: () => void;
  }> = [
    { id: 'select', label: 'Select', Icon: MousePointer2, active: store.activeTool === 'select', onClick: () => store.setActiveTool('select') },
    { id: 'edit-text', label: 'Edit', Icon: FileEdit, active: store.activeTool === 'edit-text', onClick: () => store.setActiveTool('edit-text') },
    { id: 'add-text', label: 'Text', Icon: Type, active: store.activeTool === 'add-text', onClick: () => store.setActiveTool('add-text') },
    { id: 'checkmark', label: 'Check', Icon: CheckSquare, active: store.activeTool === 'checkmark', onClick: () => store.setActiveTool('checkmark') },
    { id: 'detect', label: 'Detect', Icon: Wand2, onClick: () => void store.detectBlankFieldsOnCurrentPage() },
    { id: 'draw', label: 'Draw', Icon: PenTool, active: store.activeTool === 'draw', onClick: () => store.setActiveTool('draw') },
    { id: 'shape', label: 'Shape', Icon: Square, active: store.activeTool === 'shape', onClick: () => store.setActiveTool('shape') },
    { id: 'highlight', label: 'Mark', Icon: Highlighter, active: store.activeTool === 'highlight', onClick: () => store.setActiveTool('highlight') },
    { id: 'eraser', label: 'Erase', Icon: Eraser, active: store.activeTool === 'eraser', onClick: () => store.setActiveTool('eraser') },
    { id: 'redact', label: 'Redact', Icon: ShieldAlert, active: store.activeTool === 'redact', onClick: () => store.setActiveTool('redact') },
    { id: 'image', label: 'Image', Icon: ImageIcon, onClick: () => imgRef.current?.click() },
    { id: 'sign', label: 'Sign', Icon: Signature, onClick: () => store.setActiveModal('signature') },
    { id: 'crop', label: 'Crop', Icon: Crop, active: store.activeTool === 'crop', onClick: () => store.setActiveTool('crop') },
    {
      id: 'style',
      label: 'Style',
      Icon: SlidersHorizontal,
      active: store.mobileSheet === 'properties',
      onClick: () => store.setMobileSheet(store.mobileSheet === 'properties' ? null : 'properties'),
    },
    {
      id: 'pages',
      label: 'Pages',
      Icon: LayoutGrid,
      active: store.mobileSheet === 'pages',
      onClick: () => {
        store.setLeftSidebar(true, 'thumbnails');
        store.setMobileSheet(store.mobileSheet === 'pages' ? null : 'pages');
      },
    },
    {
      id: 'search',
      label: 'Find',
      Icon: Search,
      active: store.mobileSheet === 'search',
      onClick: () => {
        store.setLeftSidebar(true, 'search');
        store.setMobileSheet(store.mobileSheet === 'search' ? null : 'search');
      },
    },
  ];

  return (
    <div className="md:hidden">
      <input ref={imgRef} type="file" accept="image/*" className="hidden" onChange={handleInsertImage} />

      {/* Floating Compact Page Switcher + Commit Pill above Mobile Dock */}
      <div className="fixed bottom-[72px] left-1/2 -translate-x-1/2 z-30 flex items-center gap-1.5">
        <div className="flex items-center gap-1 px-2 py-1 rounded-full bg-white/95 dark:bg-neutral-950/95 border border-neutral-200 dark:border-neutral-800 shadow-lg text-xs">
          <button
            onClick={() => store.setCurrentPage(tab.currentPage - 1)}
            disabled={tab.currentPage === 0}
            className="tap-btn p-1 rounded-full disabled:opacity-25 cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <span className="font-mono text-[11px] px-1">
            {tab.currentPage + 1} / {tab.pageCount}
          </span>
          <button
            onClick={() => store.setCurrentPage(tab.currentPage + 1)}
            disabled={tab.currentPage >= tab.pageCount - 1}
            className="tap-btn p-1 rounded-full disabled:opacity-25 cursor-pointer"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {hasChanges && (
          <button
            onClick={handleCommit}
            className="tap-btn flex items-center gap-1 px-3 py-1.5 rounded-full bg-neutral-950 dark:bg-white text-white dark:text-black text-[11px] font-medium shadow-lg cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            Apply
          </button>
        )}
      </div>

      {/* Bottom Scrollable Monochrome Tool Dock */}
      <nav className="fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-black/95 backdrop-blur-md border-t border-neutral-200 dark:border-neutral-800 pb-safe">
        <div className="flex items-center gap-1 px-2 py-1.5 overflow-x-auto no-scrollbar">
          {dockItems.map((item) => (
            <button
              key={item.id}
              onClick={item.onClick}
              className={`tap-btn flex flex-col items-center justify-center gap-0.5 min-w-[52px] py-1.5 px-2 rounded-xl text-[10px] font-medium shrink-0 cursor-pointer ${
                item.active
                  ? 'bg-neutral-950 dark:bg-white text-white dark:text-black'
                  : 'text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-900'
              }`}
            >
              <item.Icon className="w-4 h-4 stroke-[1.7]" />
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      </nav>

      {/* Native Slide-Up Mobile Bottom Sheet for Properties / Pages / Search */}
      {store.mobileSheet && (
        <div
          className="fixed inset-0 z-40 bg-black/45 flex flex-col justify-end"
          onClick={() => store.setMobileSheet(null)}
        >
          <div
            className="animate-sheet-up max-h-[72dvh] rounded-t-2xl bg-white dark:bg-neutral-950 border-t border-neutral-200 dark:border-neutral-800 flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-neutral-200 dark:border-neutral-800">
              <div className="w-8 h-1 rounded-full bg-neutral-300 dark:bg-neutral-700 mx-auto absolute left-1/2 -translate-x-1/2 top-2" />
              <span className="text-xs font-semibold uppercase tracking-wider text-neutral-600 dark:text-neutral-300">
                {store.mobileSheet}
              </span>
              <button
                onClick={() => store.setMobileSheet(null)}
                className="tap-btn p-1.5 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              {store.mobileSheet === 'properties' ? (
                <RightPropertiesPanel mobileMode />
              ) : (
                <LeftSidebar mobileMode />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
