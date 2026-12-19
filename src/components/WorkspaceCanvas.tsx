import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  ZoomIn,
  ZoomOut,
  Search,
  X,
  Maximize2,
  Columns2,
  File,
  ScrollText,
  Moon,
  Sun,
  Replace,
  LayoutTemplate,
} from 'lucide-react';
import { getActiveTab, getDocWorkerKey, useEditorStore } from '../store/useEditorStore';
import { PdfPageCanvas } from './PdfPageCanvas';
import { readFileAsDataUrl, readFileAsUint8Array } from '../utils/download';
import { searchDocumentAsync } from '../engine/workerClient';
import { triggerHaptic } from '../utils/haptics';

export const WorkspaceCanvas: React.FC = () => {
  const store = useEditorStore();
  const tab = getActiveTab(store);
  const scrollRef = useRef<HTMLDivElement>(null);
  const findInputRef = useRef<HTMLInputElement>(null);
  const [panning, setPanning] = useState<{ x: number; y: number; sx: number; sy: number } | null>(null);
  const pinchStartRef = useRef<{ dist: number; zoom: number } | null>(null);

  // Floating Viewbar local UI state (iLovePDF + SimplePDF inspired)
  const [pageInput, setPageInput] = useState('1');
  const [zoomMenuOpen, setZoomMenuOpen] = useState(false);
  const [viewMenuOpen, setViewMenuOpen] = useState(false);

  // Floating Quick Find state (SimplePDF + Apryse WebViewer inspired)
  const [findBusy, setFindBusy] = useState(false);
  const [showQuickReplace, setShowQuickReplace] = useState(false);

  useEffect(() => {
    if (tab) setPageInput(String(tab.currentPage + 1));
  }, [tab?.currentPage, tab?.id]);

  useEffect(() => {
    if (store.quickFindOpen) {
      requestAnimationFrame(() => findInputRef.current?.focus());
    }
  }, [store.quickFindOpen]);

  if (!tab) return null;

  const pagesToRender: number[] =
    store.viewMode === 'continuous'
      ? tab.pages.map((p) => p.index)
      : store.viewMode === 'double'
      ? [tab.currentPage, ...(tab.currentPage + 1 < tab.pageCount ? [tab.currentPage + 1] : [])]
      : [tab.currentPage];

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.1 : -0.1;
      store.setZoom(store.zoom + delta);
    }
  };

  // Native smooth 2-finger pinch-to-zoom on phones & tablets!
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStartRef.current = { dist: Math.hypot(dx, dy), zoom: store.zoom };
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchStartRef.current) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const ratio = Math.hypot(dx, dy) / Math.max(10, pinchStartRef.current.dist);
      store.setZoom(pinchStartRef.current.zoom * ratio);
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length < 2) {
      pinchStartRef.current = null;
    }
  };

  const handleDropOnCanvas = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const files = Array.from(e.dataTransfer.files || []);
    for (const file of files) {
      if (file.name.toLowerCase().endsWith('.pdf')) {
        const bytes = await readFileAsUint8Array(file);
        await store.openPdfDocument(file.name, bytes);
      } else if (file.type.startsWith('image/')) {
        const dataUrl = await readFileAsDataUrl(file);
        const img = new Image();
        img.onload = () => {
          const w = Math.min(220, img.naturalWidth);
          const h = w * (img.naturalHeight / Math.max(1, img.naturalWidth));
          store.addObject({
            id: `img-${Date.now().toString(36)}`,
            type: 'image',
            pageIndex: tab.currentPage,
            layerId: tab.activeLayerId,
            x: 70,
            y: 110,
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
          store.setToast(`Dropped "${file.name}"`, 'success');
        };
        img.src = dataUrl;
      }
    }
  };

  const pageMeta = tab.pages[tab.currentPage];
  const pageW = pageMeta?.width || 595;
  const pageH = pageMeta?.height || 842;
  const rulerTicks = Array.from({ length: Math.ceil((pageW * store.zoom) / 50) + 12 }, (_, i) => i * 50);

  const fitToWidth = () => {
    const availW = Math.max(300, (scrollRef.current?.clientWidth || 860) - 64);
    store.setZoom(Math.max(0.35, Math.min(2.5, availW / pageW)));
    setZoomMenuOpen(false);
    triggerHaptic('tick');
  };

  const fitToPage = () => {
    const availW = Math.max(300, (scrollRef.current?.clientWidth || 860) - 64);
    const availH = Math.max(360, (scrollRef.current?.clientHeight || 680) - 96);
    const z = Math.min(availW / pageW, availH / pageH);
    store.setZoom(Math.max(0.35, Math.min(2.5, z)));
    setZoomMenuOpen(false);
    triggerHaptic('tick');
  };

  const commitPageJump = () => {
    const num = parseInt(pageInput, 10);
    if (!Number.isNaN(num)) store.setCurrentPage(num - 1);
    else setPageInput(String(tab.currentPage + 1));
  };

  const runQuickFind = async (queryOverride?: string) => {
    const q = (queryOverride ?? store.searchQuery).trim();
    if (!q) {
      store.setSearchState('', store.replaceQuery, [], 0);
      return;
    }
    setFindBusy(true);
    try {
      const matches = await searchDocumentAsync(getDocWorkerKey(tab), tab.pdfBytes, q, {});
      store.setSearchState(q, store.replaceQuery, matches, 0);
      if (matches.length > 0) {
        store.setCurrentPage(matches[0].pageIndex);
      } else {
        store.setToast(`No matches for "${q}"`, 'info');
      }
    } finally {
      setFindBusy(false);
    }
  };

  const stepSearchMatch = (delta: number) => {
    if (store.searchMatches.length === 0) return;
    const nextIdx = (store.activeSearchIndex + delta + store.searchMatches.length) % store.searchMatches.length;
    store.setSearchState(store.searchQuery, store.replaceQuery, store.searchMatches, nextIdx);
    store.setCurrentPage(store.searchMatches[nextIdx].pageIndex);
    triggerHaptic('tick');
  };

  const runQuickReplaceAll = () => {
    if (!store.searchQuery.trim()) return;
    const count = store.replaceAllExtractedText(store.searchQuery, store.replaceQuery, {});
    if (count > 0) {
      store.setActiveTool('edit-text');
      store.setToast(`Replaced ${count} match(es) directly in PDF stream`, 'success');
    } else {
      store.setToast('No matching text found to replace', 'warning');
    }
  };

  return (
    <main
      className="flex-1 flex flex-col min-w-0 h-full overflow-hidden relative studio-canvas-bg"
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDropOnCanvas}
    >
      {/* Top Ruler (Desktop optional) */}
      {store.showRulers && !store.isPresentationMode && (
        <div className="hidden md:flex h-5 bg-white dark:bg-black border-b border-neutral-200 dark:border-neutral-800 items-end overflow-hidden pl-5 select-none shrink-0">
          <div className="relative h-full w-full">
            {rulerTicks.map((px) => (
              <div
                key={px}
                style={{ left: px }}
                className="absolute bottom-0 h-2.5 border-l border-neutral-300 dark:border-neutral-700 text-[8px] font-mono text-neutral-400 pl-0.5 leading-none"
              >
                {Math.round(px / store.zoom)}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Floating Top-Right Quick Find Pill (SimplePDF + Apryse WebViewer pattern) */}
      {store.quickFindOpen && (
        <div
          className="absolute top-3 right-3 z-40 w-[300px] sm:w-[340px] rounded-2xl bg-white/95 dark:bg-neutral-950/95 backdrop-blur-md border border-neutral-200 dark:border-neutral-800 shadow-2xl p-2 space-y-1.5"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-1.5">
            <Search className="w-3.5 h-3.5 text-neutral-400 ml-1 shrink-0" />
            <input
              ref={findInputRef}
              value={store.searchQuery}
              onChange={(e) => store.setSearchState(e.target.value, store.replaceQuery, store.searchMatches, 0)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  if (e.shiftKey) stepSearchMatch(-1);
                  else if (store.searchMatches.length > 0 && store.searchQuery.trim()) void runQuickFind();
                  else void runQuickFind();
                } else if (e.key === 'Escape') {
                  store.setQuickFindOpen(false);
                }
              }}
              placeholder="Find in document..."
              className="flex-1 min-w-0 bg-transparent text-xs outline-none text-neutral-950 dark:text-white placeholder:text-neutral-400"
            />
            {store.searchMatches.length > 0 && (
              <span className="text-[10px] font-mono text-neutral-500 px-1 shrink-0">
                {store.activeSearchIndex + 1}/{store.searchMatches.length}
              </span>
            )}
            <button
              onClick={() => void runQuickFind()}
              disabled={findBusy}
              className="tap-btn px-2 py-1 rounded-lg bg-neutral-950 dark:bg-white text-white dark:text-black text-[10px] font-medium cursor-pointer shrink-0"
              title="Search document (Enter)"
            >
              {findBusy ? '...' : 'Go'}
            </button>
            <button
              onClick={() => stepSearchMatch(-1)}
              disabled={store.searchMatches.length === 0}
              className="tap-btn p-1 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-900 disabled:opacity-30 cursor-pointer"
              title="Previous match"
            >
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => stepSearchMatch(1)}
              disabled={store.searchMatches.length === 0}
              className="tap-btn p-1 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-900 disabled:opacity-30 cursor-pointer"
              title="Next match"
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setShowQuickReplace((v) => !v)}
              className={`tap-btn p-1 rounded-lg cursor-pointer ${
                showQuickReplace
                  ? 'bg-neutral-950 dark:bg-white text-white dark:text-black'
                  : 'hover:bg-neutral-100 dark:hover:bg-neutral-900 text-neutral-500'
              }`}
              title="Toggle Find & Replace"
            >
              <Replace className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => store.setQuickFindOpen(false)}
              className="tap-btn p-1 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-900 text-neutral-500 cursor-pointer"
              title="Close Find (Esc)"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          {showQuickReplace && (
            <div className="flex items-center gap-1.5 pt-1 border-t border-neutral-100 dark:border-neutral-900">
              <input
                value={store.replaceQuery}
                onChange={(e) => store.setSearchState(store.searchQuery, e.target.value, store.searchMatches, store.activeSearchIndex)}
                placeholder="Replace with..."
                className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-neutral-100 dark:bg-neutral-900 text-xs outline-none text-neutral-950 dark:text-white"
              />
              <button
                onClick={runQuickReplaceAll}
                className="tap-btn px-2.5 py-1 rounded-lg bg-neutral-950 dark:bg-white text-white dark:text-black text-[10px] font-medium cursor-pointer shrink-0"
              >
                Replace All
              </button>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-1 min-h-0 overflow-hidden">
        {store.showRulers && !store.isPresentationMode && (
          <div className="hidden md:block w-5 bg-white dark:bg-black border-r border-neutral-200 dark:border-neutral-800 overflow-hidden select-none shrink-0 relative">
            {rulerTicks.map((px) => (
              <div
                key={px}
                style={{ top: px }}
                className="absolute right-0 w-2.5 border-t border-neutral-300 dark:border-neutral-700 text-[7px] font-mono text-neutral-400"
              >
                <span className="block -rotate-90 origin-top-left translate-y-3">{Math.round(px / store.zoom)}</span>
              </div>
            ))}
          </div>
        )}

        {/* Smooth Scrollable + Pinch-Zoomable Viewport */}
        <div
          ref={scrollRef}
          onWheel={handleWheel}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onMouseDown={(e) => {
            if (store.activeTool === 'hand' && scrollRef.current) {
              setPanning({
                x: e.clientX,
                y: e.clientY,
                sx: scrollRef.current.scrollLeft,
                sy: scrollRef.current.scrollTop,
              });
            }
          }}
          onMouseMove={(e) => {
            if (panning && scrollRef.current) {
              scrollRef.current.scrollLeft = panning.sx - (e.clientX - panning.x);
              scrollRef.current.scrollTop = panning.sy - (e.clientY - panning.y);
            }
          }}
          onMouseUp={() => setPanning(null)}
          onMouseLeave={() => setPanning(null)}
          className="flex-1 overflow-auto px-3 pt-7 pb-32 md:px-8 md:pt-8 md:pb-20"
        >
          <div
            className={`min-w-fit mx-auto flex ${
              store.viewMode === 'double'
                ? 'flex-row flex-wrap items-start justify-center gap-6'
                : 'flex-col items-center gap-6'
            }`}
          >
            {pagesToRender.map((pIdx) => (
              <PdfPageCanvas key={`${tab.id}-${pIdx}`} pageIndex={pIdx} />
            ))}
          </div>
        </div>
      </div>

      {/* Floating Monochrome Bottom Viewbar on Desktop (iLovePDF + SimplePDF inspired) */}
      {!store.isPresentationMode && (
        <div
          className="hidden md:flex items-center gap-1 px-2 py-1.5 rounded-full bg-neutral-950/92 dark:bg-neutral-900/95 text-white border border-neutral-800 dark:border-neutral-700/90 shadow-2xl backdrop-blur-md absolute bottom-4 left-1/2 -translate-x-1/2 z-30 select-none"
          onPointerDown={(e) => e.stopPropagation()}
        >
          {/* Page Jumper */}
          <button
            onClick={() => store.setCurrentPage(tab.currentPage - 1)}
            disabled={tab.currentPage === 0}
            className="tap-btn p-1.5 rounded-full hover:bg-white/10 disabled:opacity-25 cursor-pointer"
            title="Previous Page"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <div className="flex items-center gap-1 px-0.5 text-[11px] font-mono">
            <input
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              onBlur={commitPageJump}
              onKeyDown={(e) => e.key === 'Enter' && commitPageJump()}
              aria-label="Current page number"
              className="w-8 text-center bg-white/10 border border-white/15 rounded-md py-0.5 text-[11px] font-mono text-white outline-none focus:border-white/50"
            />
            <span className="text-neutral-400 whitespace-nowrap shrink-0">/ {tab.pageCount}</span>
          </div>
          <button
            onClick={() => store.setCurrentPage(tab.currentPage + 1)}
            disabled={tab.currentPage >= tab.pageCount - 1}
            className="tap-btn p-1.5 rounded-full hover:bg-white/10 disabled:opacity-25 cursor-pointer"
            title="Next Page"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-4 bg-white/15 mx-1" />

          {/* Zoom Controls + Preset Popover */}
          <button
            onClick={() => store.setZoom(store.zoom - 0.15)}
            className="tap-btn p-1.5 rounded-full hover:bg-white/10 cursor-pointer"
            title="Zoom Out (Ctrl+-)"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <div className="relative">
            <button
              onClick={() => {
                setZoomMenuOpen((v) => !v);
                setViewMenuOpen(false);
              }}
              className="tap-btn px-2 py-1 rounded-full hover:bg-white/10 text-[11px] font-mono font-medium min-w-[46px] text-center cursor-pointer"
              title="Zoom presets & fit options"
            >
              {Math.round(store.zoom * 100)}%
            </button>
            {zoomMenuOpen && (
              <div className="absolute bottom-full mb-2 left-1/2 -translate-x-1/2 w-36 rounded-xl bg-neutral-950 border border-neutral-800 shadow-2xl p-1.5 space-y-0.5 text-xs">
                <button onClick={fitToWidth} className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-white/10 text-neutral-200 cursor-pointer">
                  Fit Width
                </button>
                <button onClick={fitToPage} className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-white/10 text-neutral-200 cursor-pointer">
                  Fit Page
                </button>
                <div className="border-t border-white/10 my-1" />
                {[50, 75, 100, 125, 150, 200, 300].map((pct) => (
                  <button
                    key={pct}
                    onClick={() => {
                      store.setZoom(pct / 100);
                      setZoomMenuOpen(false);
                    }}
                    className={`w-full text-left px-2.5 py-1 rounded-lg font-mono cursor-pointer ${
                      Math.round(store.zoom * 100) === pct
                        ? 'bg-white text-black font-semibold'
                        : 'hover:bg-white/10 text-neutral-300'
                    }`}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            )}
          </div>
          <button
            onClick={() => store.setZoom(store.zoom + 0.15)}
            className="tap-btn p-1.5 rounded-full hover:bg-white/10 cursor-pointer"
            title="Zoom In (Ctrl++)"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={fitToPage}
            className="tap-btn p-1.5 rounded-full hover:bg-white/10 cursor-pointer"
            title="Fit Page"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-4 bg-white/15 mx-1" />

          {/* View Mode & Night Reading Popover */}
          <div className="relative">
            <button
              onClick={() => {
                setViewMenuOpen((v) => !v);
                setZoomMenuOpen(false);
              }}
              className="tap-btn p-1.5 rounded-full hover:bg-white/10 cursor-pointer"
              title="Page layout & reading mode"
            >
              <LayoutTemplate className="w-3.5 h-3.5" />
            </button>
            {viewMenuOpen && (
              <div className="absolute bottom-full mb-2 right-0 w-44 rounded-xl bg-neutral-950 border border-neutral-800 shadow-2xl p-1.5 space-y-0.5 text-xs">
                {(
                  [
                    ['single', File, 'Single Page'],
                    ['double', Columns2, 'Two-Page Spread'],
                    ['continuous', ScrollText, 'Continuous Scroll'],
                  ] as const
                ).map(([mode, Icon, lbl]) => (
                  <button
                    key={mode}
                    onClick={() => {
                      store.setViewMode(mode);
                      setViewMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg cursor-pointer ${
                      store.viewMode === mode
                        ? 'bg-white text-black font-medium'
                        : 'hover:bg-white/10 text-neutral-300'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{lbl}</span>
                  </button>
                ))}
                <div className="border-t border-white/10 my-1" />
                <button
                  onClick={() => {
                    store.setColorMode(store.colorMode === 'night' ? 'normal' : 'night');
                    setViewMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg cursor-pointer ${
                    store.colorMode === 'night'
                      ? 'bg-white text-black font-medium'
                      : 'hover:bg-white/10 text-neutral-300'
                  }`}
                >
                  {store.colorMode === 'night' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                  <span>{store.colorMode === 'night' ? 'Normal Paper' : 'Invert Night Paper'}</span>
                </button>
              </div>
            )}
          </div>

          {/* Quick Find Pill Trigger */}
          <button
            onClick={() => store.setQuickFindOpen(!store.quickFindOpen)}
            className={`tap-btn p-1.5 rounded-full cursor-pointer ${
              store.quickFindOpen ? 'bg-white text-black' : 'hover:bg-white/10'
            }`}
            title="Quick Find & Replace (Ctrl+F)"
          >
            <Search className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {store.isPresentationMode && (
        <button
          onClick={() => store.setPresentationMode(false)}
          className="tap-btn fixed top-4 right-4 px-3.5 py-1.5 rounded-full bg-neutral-950 dark:bg-white text-white dark:text-black text-xs font-medium shadow-xl z-50 cursor-pointer"
        >
          Exit Presentation (Esc)
        </button>
      )}
    </main>
  );
};
