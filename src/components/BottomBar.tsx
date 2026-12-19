import React from 'react';
import { ShieldCheck, HelpCircle, Search, Command } from 'lucide-react';
import { getActiveTab, useEditorStore } from '../store/useEditorStore';
import { formatBytes } from '../utils/download';

export const BottomBar: React.FC = () => {
  const store = useEditorStore();
  const tab = getActiveTab(store);

  if (!tab) {
    return (
      <footer className="hidden sm:flex h-7 px-4 items-center justify-between text-[11px] bg-white dark:bg-black border-t border-neutral-200 dark:border-neutral-900 text-neutral-500">
        <span>Folio PDF Studio · Local MuPDF WebAssembly Engine</span>
        <span className="flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5" />
          100% Local · Zero Cloud Upload · No Watermarks
        </span>
      </footer>
    );
  }

  const pageMeta = tab.pages[tab.currentPage];
  const widthMm = pageMeta ? ((pageMeta.width / 72) * 25.4).toFixed(0) : '210';
  const heightMm = pageMeta ? ((pageMeta.height / 72) * 25.4).toFixed(0) : '297';
  const editedTextCount = Object.values(tab.extractedTexts)
    .flat()
    .filter((b) => b.modified || b.deleted).length;

  return (
    <footer className="hidden md:flex h-7 px-3 items-center justify-between text-[11px] bg-white dark:bg-black border-t border-neutral-200 dark:border-neutral-900 text-neutral-500 select-none z-20 shrink-0">
      {/* Left: Local Privacy + Dimensions + Live Counters */}
      <div className="flex items-center gap-3 min-w-0">
        <span className="flex items-center gap-1.5 text-neutral-700 dark:text-neutral-300 font-medium">
          <span className="w-1.5 h-1.5 rounded-full bg-neutral-950 dark:bg-white" />
          Local
        </span>
        <span className="font-mono text-[10px]">
          {pageMeta ? `${Math.round(pageMeta.width)}×${Math.round(pageMeta.height)} pt (${widthMm}×${heightMm} mm)` : ''}
        </span>
        <span className="font-mono text-[10px]">{formatBytes(tab.pdfBytes.length)}</span>
        {(editedTextCount > 0 || tab.objects.length > 0) && (
          <span className="px-1.5 py-0.5 rounded bg-neutral-100 dark:bg-neutral-900 text-neutral-800 dark:text-neutral-200 font-medium">
            {editedTextCount} text · {tab.objects.length} obj
          </span>
        )}
      </div>

      {/* Right: Quick Helpers & Shortcuts */}
      <div className="flex items-center gap-2">
        <button
          onClick={() => store.setQuickFindOpen(!store.quickFindOpen)}
          className="tap-btn flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-neutral-100 dark:hover:bg-neutral-900 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
          title="Quick Find in Document (Ctrl+F)"
        >
          <Search className="w-3 h-3" />
          <span className="text-[10px]">Find</span>
        </button>
        <button
          onClick={() => store.setCommandPaletteOpen(true)}
          className="tap-btn flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-neutral-100 dark:hover:bg-neutral-900 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
          title="Command Palette (Ctrl+K)"
        >
          <Command className="w-3 h-3" />
          <span className="text-[10px] font-mono">⌘K</span>
        </button>
        <button
          onClick={() => store.setActiveModal('shortcuts')}
          className="tap-btn flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-neutral-100 dark:hover:bg-neutral-900 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
          title="Every Tool Explained (A–Z) & Keyboard Shortcuts (?)"
        >
          <HelpCircle className="w-3 h-3" />
          <span className="text-[10px]">Guide</span>
        </button>
      </div>
    </footer>
  );
};
