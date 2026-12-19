import React, { useEffect, useState, useRef } from 'react';
import {
  LayoutGrid,
  Bookmark,
  Layers,
  Paperclip,
  MessageSquare,
  Search,
  Code2,
  Sparkles,
  History,
  Plus,
  Trash2,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  RotateCw,
  Copy,
  Download,
  CheckCircle2,
  ShieldAlert,
  ChevronRight,
  Send,
  Settings,
  FilePlus,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import { getActiveTab, getDocWorkerKey, useEditorStore } from '../store/useEditorStore';
import type { AnnotationObject, BookmarkItem, PdfInspectionReport, SidebarPanelId } from '../types/pdf';
import { extractFullDocumentText } from '../engine/mupdfEngine';
import { inspectInternalsAsync, renderPageAsync, searchDocumentAsync } from '../engine/workerClient';
import {
  deletePagesFromPdf,
  duplicatePageInPdf,
  insertBlankPageAt,
  reorderPagesInPdf,
  rotatePagesInPdf,
} from '../engine/pdfToolkit';
import { generatePdfFromPrompt, runAiTask } from '../engine/aiAssistant';
import { formatBytes, readFileAsUint8Array, triggerDownload } from '../utils/download';

const SIDEBAR_ITEMS: Array<{ id: SidebarPanelId; label: string; Icon: React.FC<{ className?: string }> }> = [
  { id: 'thumbnails', label: 'Pages', Icon: LayoutGrid },
  { id: 'bookmarks', label: 'Bookmarks', Icon: Bookmark },
  { id: 'layers', label: 'Layers', Icon: Layers },
  { id: 'attachments', label: 'Files', Icon: Paperclip },
  { id: 'comments', label: 'Comments', Icon: MessageSquare },
  { id: 'search', label: 'Search', Icon: Search },
  { id: 'inspector', label: 'Inspector', Icon: Code2 },
  { id: 'versions', label: 'History', Icon: History },
  { id: 'ai', label: 'Analyze', Icon: Sparkles },
];

interface LeftSidebarProps {
  mobileMode?: boolean;
}

export const LeftSidebar: React.FC<LeftSidebarProps> = ({ mobileMode = false }) => {
  const store = useEditorStore();
  const tab = getActiveTab(store);
  const attachInputRef = useRef<HTMLInputElement>(null);

  const [thumbs, setThumbs] = useState<Record<number, string>>({});
  const [draggedPage, setDraggedPage] = useState<number | null>(null);

  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [useRegex, setUseRegex] = useState(false);
  const [searching, setSearching] = useState(false);

  const [commentFilter, setCommentFilter] = useState<'all' | 'open' | 'resolved'>('all');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [inspection, setInspection] = useState<PdfInspectionReport | null>(null);
  const [newBmTitle, setNewBmTitle] = useState('');

  const [aiQuestion, setAiQuestion] = useState('');
  const [aiOutput, setAiOutput] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [showAiConfig, setShowAiConfig] = useState(false);
  const [promptPdfTopic, setPromptPdfTopic] = useState('');

  const activePanel: SidebarPanelId = mobileMode
    ? store.mobileSheet === 'pages'
      ? 'thumbnails'
      : store.mobileSheet === 'search'
      ? 'search'
      : (store.leftSidebarPanel || 'thumbnails')
    : store.leftSidebarPanel;

  const panelVisible = mobileMode || store.leftSidebarOpen;

  // Incremental OFF-THREAD Web Worker thumbnail rendering — ZERO UI freeze!
  useEffect(() => {
    if (!tab || !panelVisible || activePanel !== 'thumbnails') return;
    let cancelled = false;
    setThumbs({});

    const docKey = getDocWorkerKey(tab);
    const maxPages = Math.min(tab.pageCount, 40);

    (async () => {
      for (let i = 0; i < maxPages; i++) {
        if (cancelled) break;
        try {
          const bmp = await renderPageAsync(docKey, tab.pdfBytes, i, 0.24, store.colorMode, []);
          if (cancelled) break;
          const canvas = document.createElement('canvas');
          canvas.width = bmp.width;
          canvas.height = bmp.height;
          canvas.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(bmp.rgba), bmp.width, bmp.height), 0, 0);
          const url = canvas.toDataURL('image/jpeg', 0.72);
          setThumbs((prev) => ({ ...prev, [i]: url }));
        } catch {
          // Skip individual page render error
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [tab?.id, tab?.version, tab?.pageCount, panelVisible, activePanel, store.colorMode]);

  // Off-thread PDF Inspector
  useEffect(() => {
    if (!tab || !panelVisible || activePanel !== 'inspector') return;
    let cancelled = false;
    void inspectInternalsAsync(getDocWorkerKey(tab), tab.pdfBytes, tab.currentPage)
      .then((rep) => {
        if (!cancelled) setInspection(rep);
      })
      .catch(() => {
        if (!cancelled) setInspection(null);
      });
    return () => {
      cancelled = true;
    };
  }, [tab?.id, tab?.version, tab?.currentPage, panelVisible, activePanel]);

  const handleRunSearch = async () => {
    if (!tab || !store.searchQuery.trim()) return;
    setSearching(true);
    try {
      const matches = await searchDocumentAsync(getDocWorkerKey(tab), tab.pdfBytes, store.searchQuery, {
        caseSensitive,
        wholeWord,
        regex: useRegex,
      });
      store.setSearchState(store.searchQuery, store.replaceQuery, matches, 0);
      if (matches.length > 0) {
        store.setCurrentPage(matches[0].pageIndex);
        store.setToast(`${matches.length} match(es) found`, 'info');
      } else {
        store.setToast('No matches found', 'warning');
      }
    } finally {
      setSearching(false);
    }
  };

  const handleReplaceAll = () => {
    if (!tab || !store.searchQuery) return;
    const count = store.replaceAllExtractedText(store.searchQuery, store.replaceQuery, {
      caseSensitive,
      wholeWord,
      regex: useRegex,
    });
    if (count > 0) {
      store.setActiveTool('edit-text');
      store.setToast(`Replaced ${count} occurrence(s)`, 'success');
    } else {
      store.setToast('No occurrences matched', 'warning');
    }
  };

  const handleRedactAllMatches = () => {
    if (!tab || store.searchMatches.length === 0) return;
    let added = 0;
    for (const m of store.searchMatches) {
      store.addObject({
        id: `red-srch-${Date.now().toString(36)}-${added}`,
        type: 'redaction',
        pageIndex: m.pageIndex,
        layerId: tab.activeLayerId,
        x: m.bbox[0] - 1,
        y: m.bbox[1] - 1,
        width: m.bbox[2] + 2,
        height: m.bbox[3] + 2,
        rotation: 0,
        opacity: 1,
        locked: false,
        visible: true,
        zIndex: tab.objects.length + 10 + added,
        fillColor: store.toolDefaults.redactionColor,
        overlayText: store.toolDefaults.redactionReason,
        reason: `Search: ${store.searchQuery}`,
        author: store.toolDefaults.authorName,
        createdAt: new Date().toISOString(),
        applied: false,
        targetSnippet: m.matchText,
      });
      added++;
    }
    store.setToast(`Marked ${added} match(es) for permanent redaction`, 'warning');
  };

  const handleAddAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const data = await readFileAsUint8Array(file);
    store.addAttachment({
      id: `att-${Date.now().toString(36)}`,
      filename: file.name,
      mimeType: file.type || 'application/octet-stream',
      size: data.length,
      data,
      createdAt: new Date().toISOString(),
    });
    store.setToast(`Embedded "${file.name}"`, 'success');
    e.target.value = '';
  };

  const handleAutoGenerateBookmarks = () => {
    if (!tab) return;
    const pages = extractFullDocumentText(tab.pdfBytes);
    const generated: BookmarkItem[] = pages.map((p) => {
      const lines = p.text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length >= 4 && l.length <= 72);
      const heading = lines.find((l) => /^\d+\./.test(l) || l === l.toUpperCase()) || lines[0];
      return {
        id: `bm-auto-${p.pageIndex}`,
        title: heading || `Page ${p.pageIndex + 1}`,
        pageIndex: p.pageIndex,
        open: true,
        children: [],
      };
    });
    store.setBookmarks(generated);
    store.setToast(`Generated ${generated.length} bookmarks`, 'success');
  };

  const runAiAction = async (
    task: 'summarize' | 'keypoints' | 'stats' | 'outline' | 'entities' | 'qa' | 'translate-hi' | 'translate-en'
  ) => {
    if (!tab) return;
    setAiLoading(true);
    try {
      const res = await runAiTask(tab.pdfBytes, task, aiQuestion, store.aiSettings);
      setAiOutput(res);
    } catch (err: any) {
      setAiOutput(`Error: ${err?.message || 'Analysis failed'}`);
    } finally {
      setAiLoading(false);
    }
  };

  const handleCreatePdfFromPrompt = async () => {
    if (!promptPdfTopic.trim()) return;
    setAiLoading(true);
    try {
      const bytes = await generatePdfFromPrompt(promptPdfTopic, store.aiSettings);
      await store.openPdfDocument(`${promptPdfTopic.slice(0, 24).replace(/[^a-z0-9]+/gi, '_')}.pdf`, bytes);
      setPromptPdfTopic('');
    } finally {
      setAiLoading(false);
    }
  };

  const commentObjects = tab
    ? tab.objects.filter(
        (o): o is AnnotationObject =>
          o.type === 'annotation' &&
          (o.annotKind === 'sticky' || o.annotKind === 'callout' || o.text.trim().length > 0)
      )
    : [];
  const filteredComments = commentObjects.filter((c) =>
    commentFilter === 'all' ? true : c.status === commentFilter
  );

  const panelBody = (
    <div className="p-3 space-y-2.5 text-xs">
      {!tab && activePanel !== 'ai' && (
        <div className="text-neutral-500 text-center py-8">Open a PDF to view this panel.</div>
      )}

      {/* 1. THUMBNAILS */}
      {tab && activePanel === 'thumbnails' && (
        <div className={mobileMode ? 'grid grid-cols-2 gap-2.5' : 'space-y-2'}>
          {!mobileMode && <p className="text-[10px] text-neutral-400">Drag pages to reorder</p>}
          {tab.pages.map((p) => {
            const isCurrent = p.index === tab.currentPage;
            return (
              <div
                key={p.index}
                draggable={!mobileMode}
                onDragStart={() => setDraggedPage(p.index)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={async () => {
                  if (draggedPage === null || draggedPage === p.index) return;
                  const order = tab.pages.map((pg) => pg.index);
                  const [moved] = order.splice(draggedPage, 1);
                  order.splice(p.index, 0, moved);
                  const out = await reorderPagesInPdf(tab.pdfBytes, order);
                  store.replaceActivePdfBytes(out, true, false);
                  store.setCurrentPage(p.index);
                  setDraggedPage(null);
                  store.setToast(`Moved page ${draggedPage + 1} -> ${p.index + 1}`, 'success');
                }}
                onClick={() => {
                  store.setCurrentPage(p.index);
                  if (mobileMode) store.setMobileSheet(null);
                }}
                className={`tap-btn group relative p-2 rounded-xl border cursor-pointer ${
                  isCurrent
                    ? 'border-neutral-950 dark:border-white bg-neutral-100 dark:bg-neutral-900'
                    : 'border-neutral-200 dark:border-neutral-800 hover:border-neutral-400 dark:hover:border-neutral-600'
                }`}
              >
                <div className="aspect-[3/4] bg-neutral-100 dark:bg-neutral-900 rounded-lg overflow-hidden flex items-center justify-center mb-1.5">
                  {thumbs[p.index] ? (
                    <img src={thumbs[p.index]} alt={`Page ${p.index + 1}`} className="w-full h-full object-contain" />
                  ) : (
                    <span className="text-[10px] font-mono text-neutral-400">p.{p.index + 1}</span>
                  )}
                </div>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium font-mono">Page {p.label}</span>
                  <div className="flex items-center gap-0.5 opacity-85 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                    {p.index > 0 && (
                      <button
                        title="Move page up"
                        onClick={async (e) => {
                          e.stopPropagation();
                          const order = tab.pages.map((pg) => pg.index);
                          [order[p.index - 1], order[p.index]] = [order[p.index], order[p.index - 1]];
                          const out = await reorderPagesInPdf(tab.pdfBytes, order);
                          store.replaceActivePdfBytes(out, true, false);
                          store.setCurrentPage(p.index - 1);
                        }}
                        className="p-1 rounded hover:bg-neutral-200 dark:hover:bg-neutral-800 cursor-pointer"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                    )}
                    {p.index < tab.pageCount - 1 && (
                      <button
                        title="Move page down"
                        onClick={async (e) => {
                          e.stopPropagation();
                          const order = tab.pages.map((pg) => pg.index);
                          [order[p.index], order[p.index + 1]] = [order[p.index + 1], order[p.index]];
                          const out = await reorderPagesInPdf(tab.pdfBytes, order);
                          store.replaceActivePdfBytes(out, true, false);
                          store.setCurrentPage(p.index + 1);
                        }}
                        className="p-1 rounded hover:bg-neutral-200 dark:hover:bg-neutral-800 cursor-pointer"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                    )}
                    <button
                      title="Rotate 90°"
                      onClick={async (e) => {
                        e.stopPropagation();
                        const out = await rotatePagesInPdf(tab.pdfBytes, [p.index], 90);
                        store.replaceActivePdfBytes(out, false, true);
                      }}
                      className="p-1 rounded hover:bg-neutral-200 dark:hover:bg-neutral-800 cursor-pointer"
                    >
                      <RotateCw className="w-3 h-3" />
                    </button>
                    <button
                      title="Duplicate page"
                      onClick={async (e) => {
                        e.stopPropagation();
                        const out = await duplicatePageInPdf(tab.pdfBytes, p.index);
                        store.replaceActivePdfBytes(out, false, true);
                      }}
                      className="p-1 rounded hover:bg-neutral-200 dark:hover:bg-neutral-800 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                    </button>
                    {tab.pageCount > 1 && (
                      <button
                        title="Delete page"
                        onClick={async (e) => {
                          e.stopPropagation();
                          const out = await deletePagesFromPdf(tab.pdfBytes, [p.index]);
                          store.replaceActivePdfBytes(out, false, true);
                        }}
                        className="p-1 rounded hover:bg-red-500/15 text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          {/* Quick + Add Blank Page Card (SimplePDF pattern) */}
          <button
            onClick={async () => {
              const cur = tab.pages[tab.currentPage];
              const out = await insertBlankPageAt(tab.pdfBytes, tab.pageCount, cur?.width, cur?.height);
              store.replaceActivePdfBytes(out, false, true);
              store.setCurrentPage(tab.pageCount);
              store.setToast('Added blank page', 'success');
            }}
            className="tap-btn w-full py-3.5 rounded-xl border border-dashed border-neutral-300 dark:border-neutral-800 hover:border-neutral-950 dark:hover:border-white text-neutral-500 hover:text-neutral-950 dark:hover:text-white flex flex-col items-center justify-center gap-1 cursor-pointer"
            title="Append a new blank page"
          >
            <Plus className="w-4 h-4" />
            <span className="text-[10px] font-medium">Add Page</span>
          </button>
        </div>
      )}

      {/* 2. BOOKMARKS */}
      {tab && activePanel === 'bookmarks' && (
        <div className="space-y-2.5">
          <div className="flex gap-1">
            <input
              value={newBmTitle}
              onChange={(e) => setNewBmTitle(e.target.value)}
              placeholder={`Bookmark P${tab.currentPage + 1}...`}
              className="flex-1 px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950"
            />
            <button
              onClick={() => {
                const title = newBmTitle.trim() || `Page ${tab.currentPage + 1}`;
                store.setBookmarks([
                  ...tab.bookmarks,
                  { id: `bm-${Date.now().toString(36)}`, title, pageIndex: tab.currentPage, open: true, children: [] },
                ]);
                setNewBmTitle('');
              }}
              className="tap-btn px-2.5 rounded-lg bg-neutral-950 dark:bg-white text-white dark:text-black cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
          <button
            onClick={handleAutoGenerateBookmarks}
            className="tap-btn w-full py-1.5 px-2.5 rounded-lg border border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-900 font-medium cursor-pointer"
          >
            Auto-Generate from Headings
          </button>
          {tab.bookmarks.length === 0 ? (
            <p className="text-neutral-400 text-center py-4">No bookmarks yet.</p>
          ) : (
            <div className="space-y-1">
              {tab.bookmarks.map((bm) => (
                <div
                  key={bm.id}
                  onClick={() => store.setCurrentPage(bm.pageIndex)}
                  className="flex items-center justify-between gap-1 px-2 py-1.5 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-900 group cursor-pointer"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <ChevronRight className="w-3 h-3 text-neutral-400 shrink-0" />
                    <span className="truncate">{bm.title}</span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="text-[10px] font-mono text-neutral-400">p.{bm.pageIndex + 1}</span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        store.setBookmarks(tab.bookmarks.filter((b) => b.id !== bm.id));
                      }}
                      className="p-0.5 text-red-500 opacity-0 group-hover:opacity-100"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 3. LAYERS */}
      {tab && activePanel === 'layers' && (
        <div className="space-y-2">
          <button
            onClick={() => store.addLayer(`Layer ${tab.layers.length + 1}`)}
            className="tap-btn w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-neutral-950 dark:bg-white text-white dark:text-black font-medium cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> New Layer
          </button>
          <div className="space-y-1.5">
            {tab.layers.map((layer) => {
              const isActive = layer.id === tab.activeLayerId;
              const count = tab.objects.filter((o) => o.layerId === layer.id).length;
              return (
                <div
                  key={layer.id}
                  onClick={() => !layer.isPdfOcg && store.setActiveLayer(layer.id)}
                  className={`p-2 rounded-xl border cursor-pointer ${
                    isActive
                      ? 'border-neutral-950 dark:border-white bg-neutral-100 dark:bg-neutral-900'
                      : 'border-neutral-200 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-900/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-medium truncate">
                      {layer.name}
                      {layer.isPdfOcg && (
                        <span className="ml-1 text-[9px] px-1 rounded bg-neutral-200 dark:bg-neutral-800">OCG</span>
                      )}
                    </span>
                    <div className="flex items-center gap-0.5">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          store.updateLayer(layer.id, { visible: !layer.visible });
                        }}
                        className="p-1 rounded hover:bg-neutral-200 dark:hover:bg-neutral-800"
                      >
                        {layer.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5 text-neutral-400" />}
                      </button>
                      {!layer.isPdfOcg && (
                        <>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              store.updateLayer(layer.id, { locked: !layer.locked });
                            }}
                            className="p-1 rounded hover:bg-neutral-200 dark:hover:bg-neutral-800"
                          >
                            {layer.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5 text-neutral-400" />}
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              store.deleteLayer(layer.id);
                            }}
                            className="p-1 rounded hover:bg-red-500/15 text-red-500"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  {!layer.isPdfOcg && (
                    <div className="mt-1.5 flex items-center gap-2 text-[10px] text-neutral-400">
                      <span>{count} obj</span>
                      <input
                        type="range"
                        min={0.1}
                        max={1}
                        step={0.05}
                        value={layer.opacity}
                        onChange={(e) => store.updateLayer(layer.id, { opacity: parseFloat(e.target.value) })}
                        onClick={(e) => e.stopPropagation()}
                        className="flex-1 accent-neutral-900 dark:accent-white"
                      />
                      <span className="font-mono">{Math.round(layer.opacity * 100)}%</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 4. ATTACHMENTS */}
      {tab && activePanel === 'attachments' && (
        <div className="space-y-2">
          <button
            onClick={() => attachInputRef.current?.click()}
            className="tap-btn w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-neutral-950 dark:bg-white text-white dark:text-black font-medium cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Embed File
          </button>
          {tab.attachments.length === 0 ? (
            <p className="text-neutral-400 text-center py-4">No embedded files.</p>
          ) : (
            tab.attachments.map((att) => (
              <div key={att.id} className="p-2 rounded-xl border border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-medium truncate">{att.filename}</div>
                  <div className="text-[10px] text-neutral-400 font-mono">{formatBytes(att.size)}</div>
                </div>
                <div className="flex items-center gap-1">
                  {att.data && (
                    <button onClick={() => triggerDownload(att.data!, att.filename, att.mimeType)} className="p-1 rounded hover:bg-neutral-200 dark:hover:bg-neutral-800">
                      <Download className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button onClick={() => store.deleteAttachment(att.id)} className="p-1 rounded text-red-500">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* 5. COMMENTS */}
      {tab && activePanel === 'comments' && (
        <div className="space-y-2">
          <div className="grid grid-cols-3 gap-1 text-[11px]">
            {(['all', 'open', 'resolved'] as const).map((f) => (
              <button
                key={f}
                onClick={() => setCommentFilter(f)}
                className={`tap-btn py-1 rounded-lg capitalize cursor-pointer ${
                  commentFilter === f
                    ? 'bg-neutral-950 dark:bg-white text-white dark:text-black font-medium'
                    : 'bg-neutral-100 dark:bg-neutral-900 text-neutral-500'
                }`}
              >
                {f}
              </button>
            ))}
          </div>
          {filteredComments.length === 0 ? (
            <p className="text-neutral-400 text-center py-4">No comments yet.</p>
          ) : (
            filteredComments.map((c) => (
              <div
                key={c.id}
                onClick={() => {
                  store.setCurrentPage(c.pageIndex);
                  store.selectObjects([c.id]);
                }}
                className="p-2.5 rounded-xl border border-neutral-200 dark:border-neutral-800 space-y-1.5 cursor-pointer"
              >
                <div className="flex items-center justify-between text-[10px] text-neutral-400">
                  <span className="font-semibold text-neutral-800 dark:text-neutral-200">{c.author} · p.{c.pageIndex + 1}</span>
                  <span>{c.status}</span>
                </div>
                <p>{c.text || '(Empty)'}</p>
                {c.replies.map((r) => (
                  <div key={r.id} className="pl-2 border-l border-neutral-400 text-[11px] text-neutral-500">
                    <strong>{r.author}:</strong> {r.text}
                  </div>
                ))}
                <div className="flex gap-1 pt-1" onClick={(e) => e.stopPropagation()}>
                  <input
                    value={replyDrafts[c.id] || ''}
                    onChange={(e) => setReplyDrafts({ ...replyDrafts, [c.id]: e.target.value })}
                    placeholder="Reply..."
                    className="flex-1 px-2 py-1 text-[11px] rounded-lg border border-neutral-200 dark:border-neutral-800 bg-transparent"
                  />
                  <button
                    onClick={() => {
                      const txt = (replyDrafts[c.id] || '').trim();
                      if (!txt) return;
                      store.updateObject(c.id, {
                        replies: [...c.replies, { id: `rep-${Date.now()}`, author: store.toolDefaults.authorName, text: txt, createdAt: new Date().toISOString() }],
                      });
                      setReplyDrafts({ ...replyDrafts, [c.id]: '' });
                    }}
                    className="p-1.5 rounded-lg bg-neutral-950 dark:bg-white text-white dark:text-black"
                  >
                    <Send className="w-3 h-3" />
                  </button>
                  <button
                    onClick={() => store.updateObject(c.id, { status: c.status === 'resolved' ? 'open' : 'resolved' })}
                    className="p-1.5 rounded-lg bg-neutral-100 dark:bg-neutral-900"
                    title="Resolve"
                  >
                    <CheckCircle2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* 6. SEARCH & REPLACE */}
      {tab && activePanel === 'search' && (
        <div className="space-y-2">
          <input
            value={store.searchQuery}
            onChange={(e) => store.setSearchState(e.target.value, store.replaceQuery, store.searchMatches)}
            onKeyDown={(e) => e.key === 'Enter' && void handleRunSearch()}
            placeholder="Find text or regex..."
            className="w-full px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950"
          />
          <input
            value={store.replaceQuery}
            onChange={(e) => store.setSearchState(store.searchQuery, e.target.value, store.searchMatches)}
            placeholder="Replace existing text with..."
            className="w-full px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950"
          />
          <div className="flex items-center gap-3 text-[11px] text-neutral-500">
            <label className="flex items-center gap-1 cursor-pointer"><input type="checkbox" checked={caseSensitive} onChange={(e) => setCaseSensitive(e.target.checked)} /> Aa</label>
            <label className="flex items-center gap-1 cursor-pointer"><input type="checkbox" checked={wholeWord} onChange={(e) => setWholeWord(e.target.checked)} /> Word</label>
            <label className="flex items-center gap-1 cursor-pointer"><input type="checkbox" checked={useRegex} onChange={(e) => setUseRegex(e.target.checked)} /> Regex</label>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button onClick={() => void handleRunSearch()} disabled={searching} className="tap-btn py-1.5 rounded-lg bg-neutral-950 dark:bg-white text-white dark:text-black font-medium cursor-pointer">
              {searching ? 'Finding…' : 'Find All'}
            </button>
            <button onClick={handleReplaceAll} className="tap-btn py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-900 font-medium cursor-pointer">
              Replace All
            </button>
          </div>
          {store.searchMatches.length > 0 && (
            <button
              onClick={handleRedactAllMatches}
              className="tap-btn w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg border border-red-500/40 text-red-600 dark:text-red-400 hover:bg-red-600 hover:text-white font-medium cursor-pointer"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              Redact {store.searchMatches.length} Match(es)
            </button>
          )}
          <div className="space-y-1 pt-1">
            {store.searchMatches.map((m, idx) => (
              <div
                key={m.id}
                onClick={() => {
                  store.setCurrentPage(m.pageIndex);
                  store.setSearchState(store.searchQuery, store.replaceQuery, store.searchMatches, idx);
                  if (mobileMode) store.setMobileSheet(null);
                }}
                className={`p-2 rounded-lg border text-[11px] cursor-pointer ${
                  idx === store.activeSearchIndex
                    ? 'border-neutral-950 dark:border-white bg-neutral-100 dark:bg-neutral-900'
                    : 'border-neutral-200 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-900/50'
                }`}
              >
                <div className="text-[10px] font-mono font-semibold">Page {m.pageIndex + 1}</div>
                <div className="truncate text-neutral-600 dark:text-neutral-400">{m.snippet}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 7. PDF OBJECT INSPECTOR */}
      {tab && activePanel === 'inspector' && inspection && (
        <div className="space-y-2.5">
          <div className="p-2.5 rounded-xl bg-neutral-100 dark:bg-neutral-900 space-y-1 text-[11px]">
            <div className="flex justify-between"><span className="text-neutral-500">PDF Version</span><span className="font-mono font-semibold">{inspection.pdfVersion}</span></div>
            <div className="flex justify-between"><span className="text-neutral-500">Objects</span><span className="font-mono">{inspection.objectCount}</span></div>
            <div className="flex justify-between"><span className="text-neutral-500">Tagged</span><span>{inspection.isTagged ? 'Yes' : 'No'}</span></div>
            <div className="flex justify-between"><span className="text-neutral-500">Encrypted</span><span>{inspection.isEncrypted ? 'Yes' : 'No'}</span></div>
            <div className="flex justify-between"><span className="text-neutral-500">JavaScript</span><span className={inspection.hasJavaScript ? 'text-red-500 font-semibold' : ''}>{inspection.hasJavaScript ? 'Detected' : 'None'}</span></div>
            <div className="flex justify-between"><span className="text-neutral-500">Page Items</span><span className="font-mono">{inspection.imagesOnPage}i · {inspection.annotationsOnPage}a · {inspection.widgetsOnPage}f</span></div>
          </div>

          <div>
            <div className="text-[10px] font-semibold uppercase text-neutral-400 mb-1">Fonts ({inspection.fontsOnPage.length})</div>
            <div className="space-y-1">
              {inspection.fontsOnPage.map((f, i) => (
                <div key={i} className="p-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 text-[11px]">
                  <div className="font-mono truncate">{f.name}</div>
                  <div className="text-[10px] text-neutral-400 flex justify-between">
                    <span>{f.type}</span>
                    <span>{f.embedded ? 'Embedded' : 'System'}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <div className="text-[10px] font-semibold uppercase text-neutral-400 mb-1">Content Stream</div>
            <pre className="p-2 rounded-xl bg-neutral-950 text-neutral-300 font-mono text-[10px] max-h-40 overflow-auto whitespace-pre-wrap border border-neutral-800">
              {inspection.contentStreamPreview || '(Empty stream)'}
            </pre>
          </div>
        </div>
      )}

      {/* 8. VERSION HISTORY */}
      {tab && activePanel === 'versions' && (
        <div className="space-y-2">
          <button
            onClick={() => void store.saveVersionCheckpoint()}
            className="tap-btn w-full py-1.5 rounded-lg bg-neutral-950 dark:bg-white text-white dark:text-black font-medium cursor-pointer"
          >
            Save Checkpoint
          </button>
          {tab.checkpoints.map((cp) => (
            <div key={cp.id} className="p-2.5 rounded-xl border border-neutral-200 dark:border-neutral-800 space-y-1">
              <div className="font-medium">{cp.label}</div>
              <div className="text-[10px] font-mono text-neutral-400">
                {new Date(cp.createdAt).toLocaleTimeString()} · {cp.pageCount}p · {formatBytes(cp.pdfBytes.length)}
              </div>
              <button onClick={() => store.restoreVersionCheckpoint(cp.id)} className="text-[11px] underline cursor-pointer">
                Restore version
              </button>
            </div>
          ))}
        </div>
      )}

      {/* 9. DOCUMENT INTELLIGENCE / AI */}
      {activePanel === 'ai' && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-neutral-500">
              Engine: <strong className="text-neutral-900 dark:text-white uppercase">{store.aiSettings.provider}</strong>
            </span>
            <button onClick={() => setShowAiConfig((v) => !v)} className="p-1 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-900 cursor-pointer" title="Configure LLM">
              <Settings className="w-3.5 h-3.5" />
            </button>
          </div>

          {showAiConfig && (
            <div className="p-2.5 rounded-xl bg-neutral-100 dark:bg-neutral-900 space-y-1.5">
              <select
                value={store.aiSettings.provider}
                onChange={(e) => store.setAiSettings({ provider: e.target.value as any })}
                className="w-full px-2 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-black"
              >
                <option value="local">Local Algorithmic Engine (Offline)</option>
                <option value="gemini">Google Gemini API</option>
                <option value="openai">OpenAI Compatible API</option>
                <option value="ollama">Local Ollama</option>
              </select>
              {store.aiSettings.provider !== 'local' && (
                <>
                  <input type="password" value={store.aiSettings.apiKey} onChange={(e) => store.setAiSettings({ apiKey: e.target.value })} placeholder="API Key (memory only)" className="w-full px-2 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-black" />
                  <input value={store.aiSettings.model} onChange={(e) => store.setAiSettings({ model: e.target.value })} placeholder="Model ID" className="w-full px-2 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-black" />
                </>
              )}
            </div>
          )}

          {tab && (
            <>
              <div className="grid grid-cols-2 gap-1.5">
                <button onClick={() => void runAiAction('stats')} disabled={aiLoading} className="tap-btn py-1.5 px-2 rounded-lg border border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-900 cursor-pointer">Doc Stats</button>
                <button onClick={() => void runAiAction('summarize')} disabled={aiLoading} className="tap-btn py-1.5 px-2 rounded-lg border border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-900 cursor-pointer">Summary</button>
                <button onClick={() => void runAiAction('entities')} disabled={aiLoading} className="tap-btn py-1.5 px-2 rounded-lg border border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-900 cursor-pointer">Extract PII</button>
                <button onClick={() => void runAiAction('outline')} disabled={aiLoading} className="tap-btn py-1.5 px-2 rounded-lg border border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-900 cursor-pointer">Outline</button>
              </div>
              <div className="space-y-1.5">
                <textarea rows={2} value={aiQuestion} onChange={(e) => setAiQuestion(e.target.value)} placeholder="Search excerpts or ask about PDF..." className="w-full p-2 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950" />
                <button onClick={() => void runAiAction('qa')} disabled={aiLoading || !aiQuestion.trim()} className="tap-btn w-full py-1.5 rounded-lg bg-neutral-950 dark:bg-white text-white dark:text-black font-medium cursor-pointer disabled:opacity-35">
                  Search / Ask PDF
                </button>
              </div>
            </>
          )}

          {aiLoading && <div className="text-center text-neutral-400 py-2">Analyzing…</div>}
          {aiOutput && (
            <div className="p-2.5 rounded-xl bg-neutral-100 dark:bg-neutral-900 whitespace-pre-wrap text-[11px] leading-relaxed max-h-56 overflow-y-auto">
              {aiOutput}
            </div>
          )}

          <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800 space-y-1.5">
            <div className="text-[10px] font-semibold uppercase text-neutral-400">Text to PDF</div>
            <textarea rows={2} value={promptPdfTopic} onChange={(e) => setPromptPdfTopic(e.target.value)} placeholder="Paste notes or prompt to create a PDF..." className="w-full p-2 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950" />
            <button onClick={() => void handleCreatePdfFromPrompt()} disabled={aiLoading || !promptPdfTopic.trim()} className="tap-btn w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-900 font-medium cursor-pointer disabled:opacity-35">
              <FilePlus className="w-3.5 h-3.5" /> Create PDF
            </button>
          </div>
        </div>
      )}
    </div>
  );

  if (mobileMode) {
    return (
      <div>
        <input ref={attachInputRef} type="file" className="hidden" onChange={handleAddAttachment} />
        {panelBody}
      </div>
    );
  }

  return (
    <aside className="hidden md:flex h-full border-r border-neutral-200 dark:border-neutral-800/90 bg-white dark:bg-black select-none z-20 shrink-0">
      <input ref={attachInputRef} type="file" className="hidden" onChange={handleAddAttachment} />

      {/* Minimal Monochrome Icon Rail */}
      <div className="w-11 flex flex-col items-center py-2 gap-1 border-r border-neutral-200/80 dark:border-neutral-900 bg-neutral-50/70 dark:bg-black">
        {SIDEBAR_ITEMS.map(({ id, label, Icon }) => {
          const active = store.leftSidebarOpen && store.leftSidebarPanel === id;
          return (
            <button
              key={id}
              onClick={() => store.setLeftSidebar(active ? false : true, id)}
              title={label}
              className={`tap-btn w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${
                active
                  ? 'bg-neutral-950 dark:bg-white text-white dark:text-black'
                  : 'text-neutral-500 hover:text-neutral-950 dark:hover:text-white hover:bg-neutral-200/70 dark:hover:bg-neutral-900'
              }`}
            >
              <Icon className="w-4 h-4 stroke-[1.7]" />
            </button>
          );
        })}
      </div>

      {/* Expandable Drawer */}
      {store.leftSidebarOpen && (
        <div className="w-56 lg:w-64 flex flex-col h-full bg-white dark:bg-black overflow-hidden">
          <div className="px-3 py-2 border-b border-neutral-200/80 dark:border-neutral-900 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
              {SIDEBAR_ITEMS.find((i) => i.id === store.leftSidebarPanel)?.label}
            </span>
            {tab && store.leftSidebarPanel === 'thumbnails' && (
              <span className="text-[10px] font-mono text-neutral-400">{tab.pageCount}p</span>
            )}
          </div>
          <div className="flex-1 overflow-y-auto">{panelBody}</div>
        </div>
      )}
    </aside>
  );
};
