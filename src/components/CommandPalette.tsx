import React, { useMemo, useState } from 'react';
import { Command, Search } from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';

interface PaletteAction {
  id: string;
  label: string;
  category: string;
  run: () => void;
}

export const CommandPalette: React.FC = () => {
  const store = useEditorStore();
  const [query, setQuery] = useState('');

  const actions = useMemo<PaletteAction[]>(
    () => [
      { id: 'all-tools', label: 'Open All PDF Tools Hub', category: 'Tools', run: () => store.setActiveModal('all-tools') },
      { id: 'edit-text', label: 'Edit Existing PDF Text (True Stream Edit)', category: 'Text', run: () => store.setActiveTool('edit-text') },
      { id: 'add-text', label: 'Add Transparent Text Box', category: 'Text', run: () => store.setActiveTool('add-text') },
      { id: 'find', label: 'Find & Replace Across Document', category: 'Text', run: () => store.setLeftSidebar(true, 'search') },
      { id: 'redact', label: 'Mark Permanent Redaction', category: 'Protect', run: () => store.setActiveTool('redact') },
      { id: 'apply-redact', label: 'Apply All Permanent Redactions', category: 'Protect', run: () => { void store.applyAllRedactionsNow(); } },
      { id: 'encrypt', label: 'Encrypt PDF (AES-256) & Sanitize', category: 'Protect', run: () => store.setActiveModal('security') },
      { id: 'unlock', label: 'Unlock Password-Protected PDF', category: 'Protect', run: () => store.setActiveModal('unlock') },
      { id: 'compress', label: 'Compress PDF (Lossless / Compact)', category: 'Optimize', run: () => store.setActiveModal('compress') },
      { id: 'whiteout', label: 'Whiteout Tool', category: 'Edit', run: () => store.setActiveTool('whiteout') },
      { id: 'eraser', label: 'Eraser Tool', category: 'Edit', run: () => store.setActiveTool('eraser') },
      { id: 'shape', label: 'Vector Shapes (30 Shapes)', category: 'Insert', run: () => store.setActiveTool('shape') },
      { id: 'draw', label: 'Freehand Pen / Highlighter', category: 'Insert', run: () => store.setActiveTool('draw') },
      { id: 'table', label: 'Insert Editable Table', category: 'Insert', run: () => store.setActiveTool('table') },
      { id: 'crop', label: 'Interactive Crop & Auto-Trim', category: 'Pages', run: () => store.setActiveTool('crop') },
      { id: 'resize', label: 'Resize Pages (A0–A5, Letter)', category: 'Pages', run: () => store.setActiveModal('page-resize') },
      { id: 'split-merge', label: 'Merge, Split & Extract Pages', category: 'Pages', run: () => store.setActiveModal('split-merge') },
      { id: 'ocr', label: 'OCR Studio (English & Hindi)', category: 'OCR', run: () => store.setActiveModal('ocr') },
      { id: 'sig', label: 'Sign PDF (SHA-256 Stamp)', category: 'Sign', run: () => store.setActiveModal('signature') },
      { id: 'form', label: 'Insert Fillable Form Field', category: 'Forms', run: () => store.setActiveTool('form') },
      { id: 'link', label: 'Insert Hyperlink', category: 'Links', run: () => store.setActiveTool('link') },
      { id: 'watermark', label: 'Add Watermark', category: 'Tools', run: () => store.setActiveModal('watermark') },
      { id: 'hf', label: 'Headers, Footers & Page Numbers', category: 'Tools', run: () => store.setActiveModal('headers-footers') },
      { id: 'bates', label: 'Bates Numbering', category: 'Tools', run: () => store.setActiveModal('bates') },
      { id: 'compare', label: 'Compare Two PDFs', category: 'Tools', run: () => store.setActiveModal('compare') },
      { id: 'convert', label: 'Convert PDF ↔ Word / Excel / PPT / SVG', category: 'Convert', run: () => store.setActiveModal('convert') },
      { id: 'batch', label: 'Batch Process Multiple PDFs', category: 'Tools', run: () => store.setActiveModal('batch') },
      { id: 'inspector', label: 'Internal PDF Object Inspector', category: 'Inspect', run: () => store.setLeftSidebar(true, 'inspector') },
      { id: 'a11y', label: 'Accessibility & Preflight Audit', category: 'Audit', run: () => store.setActiveModal('accessibility') },
      { id: 'export', label: 'Export & Download Center', category: 'File', run: () => store.setActiveModal('export') },
      { id: 'theme', label: 'Toggle Pure White / Pure Black Theme', category: 'View', run: () => store.setTheme(store.theme === 'dark' ? 'light' : 'dark') },
    ],
    [store]
  );

  if (!store.commandPaletteOpen) return null;

  const filtered = actions.filter(
    (a) =>
      a.label.toLowerCase().includes(query.toLowerCase()) ||
      a.category.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-start justify-center pt-16 sm:pt-20 p-4"
      onClick={() => store.setCommandPaletteOpen(false)}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-white dark:bg-black border border-neutral-200 dark:border-neutral-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-neutral-200 dark:border-neutral-800">
          <Search className="w-4 h-4 text-neutral-400" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') store.setCommandPaletteOpen(false);
              if (e.key === 'Enter' && filtered[0]) {
                filtered[0].run();
                store.setCommandPaletteOpen(false);
                setQuery('');
              }
            }}
            placeholder="Search any tool or command..."
            className="flex-1 bg-transparent outline-none text-sm text-neutral-950 dark:text-white placeholder:text-neutral-400"
          />
          <Command className="w-4 h-4 text-neutral-400" />
        </div>
        <div className="max-h-80 overflow-y-auto p-1.5">
          {filtered.map((item) => (
            <button
              key={item.id}
              onClick={() => {
                item.run();
                store.setCommandPaletteOpen(false);
                setQuery('');
              }}
              className="tap-btn w-full flex items-center justify-between px-3 py-2 rounded-xl text-left text-xs hover:bg-neutral-950 hover:text-white dark:hover:bg-white dark:hover:text-black cursor-pointer"
            >
              <span className="font-medium">{item.label}</span>
              <span className="text-[10px] opacity-60 uppercase font-mono">{item.category}</span>
            </button>
          ))}
          {filtered.length === 0 && (
            <div className="p-6 text-center text-xs text-neutral-400">No matching tools.</div>
          )}
        </div>
      </div>
    </div>
  );
};
