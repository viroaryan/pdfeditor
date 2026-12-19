import { create } from 'zustand';
import type {
  AttachmentItem,
  BookmarkItem,
  CanvasObject,
  ColorMode,
  CustomFontEntry,
  DocumentTab,
  DrawSubTool,
  EraserSubTool,
  ExtractedTextBlock,
  FormFieldKind,
  FormFieldObject,
  HistorySnapshot,
  LayerItem,
  PdfMetadata,
  RedactionAuditEntry,
  RedactionObject,
  RibbonTabId,
  SavedSignature,
  SearchMatch,
  ShapeKind,
  SidebarPanelId,
  StampPreset,
  TextSubTool,
  ToolId,
  UnitType,
  VersionCheckpoint,
  ViewMode,
} from '../types/pdf';
import {
  extractExistingFormWidgets,
  extractPageTextBlocks,
  inspectOpenedPdf,
} from '../engine/mupdfEngine';
import {
  cacheDocInWorker,
  evictDocFromWorker,
  extractPageTextAsync,
  inspectOpenedAsync,
} from '../engine/workerClient';
import { compileDocumentToPdf } from '../engine/pdfCompiler';
import {
  deleteAutosaveSession,
  loadAutosaveSessions,
  loadCustomFonts,
  loadRecentDocs,
  loadReusableSignatures,
  saveAutosaveSession,
  saveCustomFont,
  saveRecentDoc,
  saveReusableSignature,
  deleteReusableSignature,
  type RecentDocEntry,
} from '../engine/storage';
import { registerCustomFont } from '../engine/fontManager';
import { DEFAULT_AI_SETTINGS, type AiSettings } from '../engine/aiAssistant';
import { setHapticsEnabled, triggerHaptic } from '../utils/haptics';

export type ModalId =
  | null
  | 'all-tools'
  | 'new-pdf'
  | 'export'
  | 'compress'
  | 'security'
  | 'unlock'
  | 'ocr'
  | 'watermark'
  | 'headers-footers'
  | 'bates'
  | 'compare'
  | 'batch'
  | 'convert'
  | 'signature'
  | 'crop-pages'
  | 'page-resize'
  | 'split-merge'
  | 'accessibility'
  | 'metadata'
  | 'shortcuts'
  | 'print';

export type MobileSheetId =
  | null
  | 'properties'
  | 'pages'
  | 'search'
  | 'layers'
  | 'comments'
  | 'bookmarks'
  | 'attachments'
  | 'inspector'
  | 'versions'
  | 'ai';

export interface ToolDefaults {
  textSubTool: TextSubTool;
  fontFamily: string;
  fontSize: number;
  fontWeight: 'normal' | 'bold';
  fontStyle: 'normal' | 'italic';
  textColor: string;
  textBgColor: string;
  shapeKind: ShapeKind;
  strokeColor: string;
  strokeWidth: number;
  strokeStyle: 'solid' | 'dashed' | 'dotted' | 'double';
  fillColor: string;
  fillOpacity: number;
  drawSubTool: DrawSubTool;
  brushSize: number;
  brushColor: string;
  brushOpacity: number;
  eraserSubTool: EraserSubTool;
  whiteoutColor: string;
  whiteoutOpacity: number;
  whiteoutMode: 'rect' | 'circle' | 'freehand';
  redactionColor: string;
  redactionReason: string;
  annotColor: string;
  stampPreset: StampPreset;
  formFieldKind: FormFieldKind;
  measureUnit: UnitType;
  authorName: string;
}

export interface EditorState {
  // Documents & Tabs
  tabs: DocumentTab[];
  activeTabId: string | null;
  recentDocs: RecentDocEntry[];
  savedSignatures: SavedSignature[];
  customFonts: CustomFontEntry[];

  // UI & Workspace
  theme: 'dark' | 'light';
  hapticsOn: boolean;
  activeRibbonTab: RibbonTabId;
  activeTool: ToolId;
  toolDefaults: ToolDefaults;
  leftSidebarOpen: boolean;
  leftSidebarPanel: SidebarPanelId;
  rightSidebarOpen: boolean;
  mobileSheet: MobileSheetId;
  zoom: number;
  viewMode: ViewMode;
  colorMode: ColorMode;
  showRulers: boolean;
  showGrid: boolean;
  snapToGrid: boolean;
  snapToObjects: boolean;
  gridSize: number;
  isPresentationMode: boolean;
  commandPaletteOpen: boolean;
  quickFindOpen: boolean;
  favoriteTools: string[];
  activeModal: ModalId;
  toast: { message: string; kind: 'info' | 'success' | 'error' | 'warning' } | null;
  busyMessage: string | null;

  // Selection & Clipboard
  selectedObjectIds: string[];
  selectedTextBlockId: string | null;
  editingTextBlockId: string | null;
  clipboardObjects: CanvasObject[];
  copiedStyle: Record<string, any> | null;

  // Search
  searchQuery: string;
  replaceQuery: string;
  searchMatches: SearchMatch[];
  activeSearchIndex: number;

  // AI
  aiSettings: AiSettings;

  // Actions
  initPersistence: () => Promise<void>;
  setToast: (message: string, kind?: 'info' | 'success' | 'error' | 'warning') => void;
  setBusy: (msg: string | null) => void;
  setTheme: (theme: 'dark' | 'light') => void;
  toggleHaptics: () => void;
  setActiveRibbonTab: (tab: RibbonTabId) => void;
  setActiveTool: (tool: ToolId) => void;
  updateToolDefaults: (patch: Partial<ToolDefaults>) => void;
  setLeftSidebar: (open: boolean, panel?: SidebarPanelId) => void;
  setRightSidebarOpen: (open: boolean) => void;
  setMobileSheet: (sheet: MobileSheetId) => void;
  setZoom: (zoom: number) => void;
  setViewMode: (mode: ViewMode) => void;
  setColorMode: (mode: ColorMode) => void;
  toggleRulers: () => void;
  toggleGrid: () => void;
  toggleSnapToGrid: () => void;
  toggleSnapToObjects: () => void;
  setPresentationMode: (on: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setQuickFindOpen: (open: boolean) => void;
  toggleFavoriteTool: (toolId: string) => void;
  setActiveModal: (modal: ModalId) => void;
  setAiSettings: (patch: Partial<AiSettings>) => void;

  // Document lifecycle
  openPdfDocument: (name: string, bytes: Uint8Array, password?: string) => Promise<boolean>;
  replaceActivePdfBytes: (bytes: Uint8Array, clearObjects?: boolean, keepPage?: boolean) => void;
  closeTab: (tabId: string) => void;
  setActiveTab: (tabId: string) => void;
  setCurrentPage: (pageIndex: number) => void;
  ensurePageTextExtracted: (pageIndex: number) => void;

  // True Existing Text Editing
  selectTextBlock: (id: string | null, startEditing?: boolean) => void;
  updateExtractedTextBlock: (
    pageIndex: number,
    blockId: string,
    patch: Partial<ExtractedTextBlock>,
    pushHistory?: boolean
  ) => void;
  deleteExtractedTextBlock: (pageIndex: number, blockId: string) => void;
  duplicateExtractedTextBlock: (pageIndex: number, blockId: string) => void;
  replaceAllExtractedText: (
    findText: string,
    replaceWith: string,
    opts: { caseSensitive?: boolean; wholeWord?: boolean; regex?: boolean }
  ) => number;

  // Objects CRUD
  selectObjects: (ids: string[]) => void;
  addObject: (obj: CanvasObject) => void;
  updateObject: (id: string, patch: Partial<CanvasObject>, pushHistory?: boolean) => void;
  deleteSelectedObjects: () => void;
  deleteObjectById: (id: string) => void;
  duplicateSelectedObjects: () => void;
  copySelectedObjects: () => void;
  pasteObjects: () => void;
  copySelectedStyle: () => void;
  pasteSelectedStyle: () => void;

  // Forms helpers
  resetAllFormFields: () => void;
  flattenFormsNow: () => Promise<void>;
  detectBlankFieldsOnCurrentPage: () => Promise<number>;

  // Arrangement & Grouping
  bringToFront: () => void;
  sendToBack: () => void;
  moveObjectOrder: (id: string, dir: 'up' | 'down') => void;
  clearCurrentPageObjects: () => void;
  alignSelected: (alignment: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom') => void;
  distributeSelected: (axis: 'horizontal' | 'vertical') => void;
  groupSelected: () => void;
  ungroupSelected: () => void;
  toggleLockSelected: () => void;

  // Redaction permanent commit
  applyAllRedactionsNow: () => Promise<number>;

  // Undo / Redo
  pushHistorySnapshot: () => void;
  undo: () => void;
  redo: () => void;

  // Layers, Bookmarks, Attachments, Metadata, Checkpoints
  addLayer: (name: string) => void;
  updateLayer: (id: string, patch: Partial<LayerItem>) => void;
  deleteLayer: (id: string) => void;
  setActiveLayer: (id: string) => void;
  setBookmarks: (bookmarks: BookmarkItem[]) => void;
  addAttachment: (att: AttachmentItem) => void;
  deleteAttachment: (id: string) => void;
  updateMetadata: (patch: Partial<PdfMetadata>) => void;
  saveVersionCheckpoint: (label?: string) => Promise<void>;
  restoreVersionCheckpoint: (checkpointId: string) => void;

  // Reusable Signatures & Custom Fonts
  addSavedSignature: (sig: SavedSignature) => Promise<void>;
  removeSavedSignature: (id: string) => Promise<void>;
  addCustomFont: (entry: CustomFontEntry) => Promise<void>;

  // Search
  setSearchState: (query: string, replace: string, matches: SearchMatch[], activeIndex?: number) => void;
  triggerAutosave: () => Promise<void>;
}

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function cloneSnapshot(tab: DocumentTab): HistorySnapshot {
  return {
    objects: structuredClone(tab.objects),
    extractedTexts: structuredClone(tab.extractedTexts),
    bookmarks: structuredClone(tab.bookmarks),
    layers: structuredClone(tab.layers),
  };
}

function updateActiveTab(
  state: EditorState,
  updater: (tab: DocumentTab) => DocumentTab
): Partial<EditorState> {
  if (!state.activeTabId) return {};
  return {
    tabs: state.tabs.map((t) => (t.id === state.activeTabId ? updater(t) : t)),
  };
}

export function getActiveTab(state: EditorState): DocumentTab | null {
  return state.tabs.find((t) => t.id === state.activeTabId) || null;
}

export function getDocWorkerKey(tab: DocumentTab): string {
  return `${tab.id}:v${tab.version}`;
}

let autosaveTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleAutosave(fn: () => Promise<void>) {
  if (autosaveTimer) clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(() => {
    void fn();
  }, 1400);
}

function getInitialTheme(): 'dark' | 'light' {
  if (typeof window === 'undefined') return 'light';
  try {
    const saved = window.localStorage.getItem('pdf-studio-theme');
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Ignore
  }
  return 'light';
}

function applyThemeClass(theme: 'dark' | 'light') {
  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem('pdf-studio-theme', theme);
    } catch {
      // Ignore
    }
  }
}

const initialTheme = getInitialTheme();
applyThemeClass(initialTheme);

export const useEditorStore = create<EditorState>((set, get) => ({
  tabs: [],
  activeTabId: null,
  recentDocs: [],
  savedSignatures: [],
  customFonts: [],

  theme: initialTheme,
  hapticsOn: true,
  activeRibbonTab: 'edit',
  activeTool: 'select',
  toolDefaults: {
    textSubTool: 'box',
    fontFamily: 'Noto Sans',
    fontSize: 10,
    fontWeight: 'normal',
    fontStyle: 'normal',
    textColor: '#000000',
    textBgColor: 'transparent',
    shapeKind: 'rectangle',
    strokeColor: '#111111',
    strokeWidth: 2,
    strokeStyle: 'solid',
    fillColor: '#f5f5f5',
    fillOpacity: 0.25,
    drawSubTool: 'pen',
    brushSize: 2.5,
    brushColor: '#111111',
    brushOpacity: 1,
    eraserSubTool: 'object',
    whiteoutColor: '#ffffff',
    whiteoutOpacity: 1,
    whiteoutMode: 'rect',
    redactionColor: '#000000',
    redactionReason: 'REDACTED',
    annotColor: '#fde047',
    stampPreset: 'APPROVED',
    formFieldKind: 'text',
    measureUnit: 'mm',
    authorName: 'Author',
  },
  leftSidebarOpen: typeof window !== 'undefined' ? window.innerWidth >= 1180 : false,
  leftSidebarPanel: 'thumbnails',
  rightSidebarOpen: typeof window !== 'undefined' ? window.innerWidth >= 1024 : false,
  mobileSheet: null,
  zoom: typeof window !== 'undefined' && window.innerWidth < 768 ? 0.62 : 1.0,
  viewMode: 'single',
  colorMode: 'normal',
  showRulers: false,
  showGrid: false,
  snapToGrid: false,
  snapToObjects: true,
  gridSize: 16,
  isPresentationMode: false,
  commandPaletteOpen: false,
  quickFindOpen: false,
  favoriteTools: (() => {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('folio-fav-tools') : null;
      return raw ? (JSON.parse(raw) as string[]) : ['Edit PDF Text', 'Compress PDF', 'Sign PDF', 'Merge & Split'];
    } catch {
      return ['Edit PDF Text', 'Compress PDF', 'Sign PDF', 'Merge & Split'];
    }
  })(),
  activeModal: null,
  toast: null,
  busyMessage: null,

  selectedObjectIds: [],
  selectedTextBlockId: null,
  editingTextBlockId: null,
  clipboardObjects: [],
  copiedStyle: null,

  searchQuery: '',
  replaceQuery: '',
  searchMatches: [],
  activeSearchIndex: 0,

  aiSettings: DEFAULT_AI_SETTINGS,

  initPersistence: async () => {
    const [recentDocs, savedSignatures, customFonts, autosaves] = await Promise.all([
      loadRecentDocs(),
      loadReusableSignatures(),
      loadCustomFonts(),
      loadAutosaveSessions(),
    ]);
    for (const f of customFonts) {
      registerCustomFont(f);
    }
    set({ recentDocs, savedSignatures, customFonts });

    if (autosaves.length > 0 && get().tabs.length === 0) {
      const recoveredTabs: DocumentTab[] = [];
      for (const s of autosaves.slice(0, 3)) {
        try {
          const info = await inspectOpenedAsync(s.pdfBytes);
          if (info.needsPassword || info.pageCount === 0) continue;
          const objects = JSON.parse(s.objectsJson || '[]');
          const extractedTexts = JSON.parse(s.extractedTextsJson || '{}');
          const bookmarks = JSON.parse(s.bookmarksJson || '[]');
          const layers = JSON.parse(s.layersJson || '[]');
          const metadata = JSON.parse(s.metadataJson || '{}');
          const defaultLayers: LayerItem[] =
            layers.length > 0
              ? layers
              : [
                  { id: 'layer-default', name: 'Main Edits', visible: true, locked: false, opacity: 1 },
                  ...info.ocgLayers,
                ];
          const tab: DocumentTab = {
            id: s.id,
            name: s.name,
            pdfBytes: s.pdfBytes,
            version: 1,
            pageCount: info.pageCount,
            currentPage: 0,
            pages: info.pages,
            extractedTexts,
            objects,
            layers: defaultLayers,
            activeLayerId: defaultLayers[0].id,
            bookmarks: bookmarks.length > 0 ? bookmarks : info.bookmarks,
            attachments: info.attachments,
            metadata: { ...info.metadata, ...metadata },
            permissions: info.permissions,
            redactionAudit: [],
            checkpoints: [],
            wasRepaired: info.wasRepaired,
            isEncrypted: info.isEncrypted,
            dirty: objects.length > 0,
            lastSavedAt: s.updatedAt,
            history: [],
            historyIndex: -1,
          };
          tab.history = [cloneSnapshot(tab)];
          tab.historyIndex = 0;
          void cacheDocInWorker(getDocWorkerKey(tab), tab.pdfBytes);
          recoveredTabs.push(tab);
        } catch {
          // Ignore corrupted recovery item
        }
      }
      if (recoveredTabs.length > 0) {
        set({
          tabs: recoveredTabs,
          activeTabId: recoveredTabs[0].id,
          toast: { message: `Restored ${recoveredTabs.length} session(s)`, kind: 'info' },
        });
      }
    }
  },

  setToast: (message, kind = 'info') => {
    if (kind === 'success') triggerHaptic('success');
    else if (kind === 'error') triggerHaptic('error');
    else if (kind === 'warning') triggerHaptic('warning');
    set({ toast: { message, kind } });
    setTimeout(() => {
      const current = get().toast;
      if (current && current.message === message) {
        set({ toast: null });
      }
    }, 3200);
  },

  setBusy: (busyMessage) => set({ busyMessage }),

  setTheme: (theme) => {
    triggerHaptic('light');
    applyThemeClass(theme);
    set({ theme });
  },

  toggleHaptics: () => {
    const next = !get().hapticsOn;
    setHapticsEnabled(next);
    if (next) triggerHaptic('medium');
    set({ hapticsOn: next });
  },

  setActiveRibbonTab: (activeRibbonTab) => {
    triggerHaptic('tick');
    set({ activeRibbonTab });
  },

  setActiveTool: (activeTool) => {
    triggerHaptic('light');
    set({
      activeTool,
      editingTextBlockId: activeTool === 'edit-text' ? get().editingTextBlockId : null,
    });
  },

  updateToolDefaults: (patch) =>
    set((s) => ({ toolDefaults: { ...s.toolDefaults, ...patch } })),

  setLeftSidebar: (open, panel) => {
    triggerHaptic('tick');
    set((s) => ({
      leftSidebarOpen: open,
      leftSidebarPanel: panel || s.leftSidebarPanel,
    }));
  },

  setRightSidebarOpen: (rightSidebarOpen) => {
    triggerHaptic('tick');
    set({ rightSidebarOpen });
  },

  setMobileSheet: (mobileSheet) => {
    triggerHaptic('light');
    set({ mobileSheet });
  },

  setZoom: (z) => {
    const clamped = Math.max(0.25, Math.min(8, Math.round(z * 100) / 100));
    set({ zoom: clamped });
  },

  setViewMode: (viewMode) => {
    triggerHaptic('light');
    set({ viewMode });
  },

  setColorMode: (colorMode) => {
    triggerHaptic('light');
    set({ colorMode });
  },

  toggleRulers: () => {
    triggerHaptic('tick');
    set((s) => ({ showRulers: !s.showRulers }));
  },
  toggleGrid: () => {
    triggerHaptic('tick');
    set((s) => ({ showGrid: !s.showGrid }));
  },
  toggleSnapToGrid: () => {
    triggerHaptic('tick');
    set((s) => ({ snapToGrid: !s.snapToGrid }));
  },
  toggleSnapToObjects: () => {
    triggerHaptic('tick');
    set((s) => ({ snapToObjects: !s.snapToObjects }));
  },
  setPresentationMode: (isPresentationMode) => {
    triggerHaptic('medium');
    set({ isPresentationMode });
  },
  setCommandPaletteOpen: (commandPaletteOpen) => {
    if (commandPaletteOpen) triggerHaptic('light');
    set({ commandPaletteOpen });
  },
  setActiveModal: (activeModal) => {
    if (activeModal) triggerHaptic('light');
    set({ activeModal });
  },
  setAiSettings: (patch) => set((s) => ({ aiSettings: { ...s.aiSettings, ...patch } })),

  openPdfDocument: async (name, bytes, password) => {
    get().setBusy(`Opening ${name}...`);
    try {
      const info = await inspectOpenedAsync(bytes, password);
      if (info.needsPassword) {
        get().setToast('PDF is password-protected.', 'warning');
        return false;
      }
      if (info.pageCount === 0) {
        get().setToast('Invalid PDF: 0 pages.', 'error');
        return false;
      }

      const id = uid('doc');
      const docKey = `${id}:v1`;
      await cacheDocInWorker(docKey, bytes, password);
      const firstPageBlocks = await extractPageTextAsync(docKey, bytes, 0);

      // Extract any existing AcroForm widgets on page 0 so fillable PDFs work out of the box!
      const existingWidgets = extractExistingFormWidgets(bytes, 0);
      const initialFormObjects: FormFieldObject[] = existingWidgets.map((w, idx) => ({
        id: uid('xfld'),
        type: 'form-field',
        fieldKind: w.fieldKind,
        pageIndex: 0,
        layerId: 'layer-default',
        x: w.rect[0],
        y: w.rect[1],
        width: w.rect[2],
        height: w.rect[3],
        rotation: 0,
        opacity: 1,
        locked: false,
        visible: true,
        zIndex: idx + 1,
        name: w.name,
        label: w.label,
        value: w.value,
        defaultValue: w.value,
        checked: w.value === 'Yes' || w.value === 'On' || w.value === 'true',
        options: w.options.length > 0 ? w.options : undefined,
        required: false,
        readOnly: w.readOnly,
        fontSize: 10,
        fontFamily: 'Noto Sans',
        textColor: '#000000',
        borderColor: '#525252',
        backgroundColor: 'transparent',
        maxLength: w.maxLength,
        tabOrder: idx + 1,
      }));

      const layers: LayerItem[] = [
        { id: 'layer-default', name: 'Main Edits', visible: true, locked: false, opacity: 1 },
        ...info.ocgLayers,
      ];

      // Auto fit-width zoom nicely for phone & desktop viewports
      const firstW = info.pages[0]?.width || 595;
      let autoZoom = 1.0;
      if (typeof window !== 'undefined') {
        const vw = window.innerWidth;
        if (vw < 768) {
          autoZoom = Math.max(0.42, Math.min(0.95, (vw - 28) / firstW));
        } else if (vw < 1200) {
          autoZoom = Math.max(0.75, Math.min(1.05, (vw - 140) / firstW));
        }
      }

      const tab: DocumentTab = {
        id,
        name,
        pdfBytes: bytes.slice(),
        version: 1,
        pageCount: info.pageCount,
        currentPage: 0,
        pages: info.pages,
        extractedTexts: { 0: firstPageBlocks },
        objects: initialFormObjects,
        layers,
        activeLayerId: 'layer-default',
        bookmarks: info.bookmarks,
        attachments: info.attachments,
        metadata: info.metadata,
        permissions: info.permissions,
        redactionAudit: [],
        checkpoints: [
          {
            id: uid('cp'),
            label: 'Original Document',
            createdAt: new Date().toISOString(),
            pdfBytes: bytes.slice(),
            objectCount: 0,
            pageCount: info.pageCount,
          },
        ],
        wasRepaired: info.wasRepaired,
        isEncrypted: info.isEncrypted,
        dirty: false,
        lastSavedAt: Date.now(),
        history: [],
        historyIndex: -1,
      };
      tab.history = [cloneSnapshot(tab)];
      tab.historyIndex = 0;

      set((s) => ({
        tabs: [...s.tabs, tab],
        activeTabId: id,
        zoom: Math.round(autoZoom * 100) / 100,
        selectedObjectIds: [],
        selectedTextBlockId: null,
        editingTextBlockId: null,
        searchMatches: [],
        mobileSheet: null,
      }));

      await saveRecentDoc({
        id,
        name,
        pageCount: info.pageCount,
        sizeBytes: bytes.length,
        pdfBytes: bytes.slice(),
        openedAt: Date.now(),
      });
      const recentDocs = await loadRecentDocs();
      set({ recentDocs });
      scheduleAutosave(() => get().triggerAutosave());

      get().setToast(
        info.wasRepaired
          ? `Opened "${name}" (auto-repaired damaged xref)`
          : `Opened "${name}" · ${info.pageCount} page${info.pageCount > 1 ? 's' : ''}`,
        'success'
      );
      return true;
    } finally {
      get().setBusy(null);
    }
  },

  replaceActivePdfBytes: (bytes, clearObjects = true, keepPage = true) => {
    const active = getActiveTab(get());
    if (!active) return;
    evictDocFromWorker(getDocWorkerKey(active));
    const info = inspectOpenedPdf(bytes);
    const safePage = keepPage ? Math.min(active.currentPage, Math.max(0, info.pageCount - 1)) : 0;
    const blocks = info.pageCount > 0 ? extractPageTextBlocks(bytes, safePage) : [];
    const nextVersion = active.version + 1;
    void cacheDocInWorker(`${active.id}:v${nextVersion}`, bytes);

    set((s) =>
      updateActiveTab(s, (tab) => {
        const updated: DocumentTab = {
          ...tab,
          pdfBytes: bytes.slice(),
          version: nextVersion,
          pageCount: info.pageCount,
          currentPage: safePage,
          pages: info.pages,
          extractedTexts: { [safePage]: blocks },
          objects: clearObjects ? [] : tab.objects.filter((o) => o.pageIndex < info.pageCount),
          dirty: true,
          lastSavedAt: Date.now(),
        };
        updated.history = [cloneSnapshot(updated)];
        updated.historyIndex = 0;
        return updated;
      })
    );
    set({ selectedObjectIds: [], selectedTextBlockId: null, editingTextBlockId: null, searchMatches: [] });
    scheduleAutosave(() => get().triggerAutosave());
  },

  closeTab: (tabId) => {
    const target = get().tabs.find((t) => t.id === tabId);
    if (target) evictDocFromWorker(getDocWorkerKey(target));
    void deleteAutosaveSession(tabId);
    triggerHaptic('light');
    set((s) => {
      const remaining = s.tabs.filter((t) => t.id !== tabId);
      const nextActive =
        s.activeTabId === tabId ? remaining[remaining.length - 1]?.id || null : s.activeTabId;
      return {
        tabs: remaining,
        activeTabId: nextActive,
        selectedObjectIds: [],
        selectedTextBlockId: null,
        editingTextBlockId: null,
      };
    });
  },

  setActiveTab: (tabId) => {
    triggerHaptic('tick');
    set({
      activeTabId: tabId,
      selectedObjectIds: [],
      selectedTextBlockId: null,
      editingTextBlockId: null,
      searchMatches: [],
    });
  },

  setCurrentPage: (pageIndex) => {
    const tab = getActiveTab(get());
    if (!tab) return;
    const clamped = Math.max(0, Math.min(tab.pageCount - 1, pageIndex));
    if (clamped !== tab.currentPage) triggerHaptic('tick');
    set((s) => updateActiveTab(s, (t) => ({ ...t, currentPage: clamped })));
    set({ selectedTextBlockId: null, editingTextBlockId: null });
    get().ensurePageTextExtracted(clamped);
  },

  ensurePageTextExtracted: (pageIndex) => {
    const tab = getActiveTab(get());
    if (!tab || tab.extractedTexts[pageIndex]) return;
    const docKey = getDocWorkerKey(tab);
    const tabId = tab.id;
    const version = tab.version;
    void extractPageTextAsync(docKey, tab.pdfBytes, pageIndex).then((blocks) => {
      set((s) => ({
        tabs: s.tabs.map((t) =>
          t.id === tabId && t.version === version && !t.extractedTexts[pageIndex]
            ? { ...t, extractedTexts: { ...t.extractedTexts, [pageIndex]: blocks } }
            : t
        ),
      }));
    });
  },

  selectTextBlock: (id, startEditing = false) => {
    if (id) triggerHaptic('tick');
    set({
      selectedTextBlockId: id,
      editingTextBlockId: startEditing ? id : null,
      selectedObjectIds: id ? [] : get().selectedObjectIds,
    });
  },

  updateExtractedTextBlock: (pageIndex, blockId, patch, pushHistory = true) => {
    set((s) =>
      updateActiveTab(s, (tab) => {
        const pageBlocks = tab.extractedTexts[pageIndex] || [];
        const nextBlocks = pageBlocks.map((b) =>
          b.id === blockId ? { ...b, ...patch, modified: true } : b
        );
        const updated: DocumentTab = {
          ...tab,
          extractedTexts: { ...tab.extractedTexts, [pageIndex]: nextBlocks },
          dirty: true,
        };
        if (pushHistory) {
          const hist = updated.history.slice(0, updated.historyIndex + 1);
          hist.push(cloneSnapshot(updated));
          updated.history = hist.slice(-50);
          updated.historyIndex = updated.history.length - 1;
        }
        return updated;
      })
    );
    if (pushHistory) scheduleAutosave(() => get().triggerAutosave());
  },

  deleteExtractedTextBlock: (pageIndex, blockId) => {
    triggerHaptic('heavy');
    set((s) =>
      updateActiveTab(s, (tab) => {
        const pageBlocks = tab.extractedTexts[pageIndex] || [];
        const nextBlocks = pageBlocks.map((b) =>
          b.id === blockId ? { ...b, deleted: true, modified: true } : b
        );
        const updated: DocumentTab = {
          ...tab,
          extractedTexts: { ...tab.extractedTexts, [pageIndex]: nextBlocks },
          dirty: true,
        };
        const hist = updated.history.slice(0, updated.historyIndex + 1);
        hist.push(cloneSnapshot(updated));
        updated.history = hist.slice(-50);
        updated.historyIndex = updated.history.length - 1;
        return updated;
      })
    );
    set({ selectedTextBlockId: null, editingTextBlockId: null });
    scheduleAutosave(() => get().triggerAutosave());
  },

  duplicateExtractedTextBlock: (pageIndex, blockId) => {
    const tab = getActiveTab(get());
    if (!tab) return;
    const blk = (tab.extractedTexts[pageIndex] || []).find((b) => b.id === blockId);
    if (!blk) return;
    triggerHaptic('light');
    get().addObject({
      id: uid('txt'),
      type: 'text',
      subKind: 'box',
      pageIndex,
      layerId: tab.activeLayerId,
      x: blk.x + 14,
      y: blk.y + 18,
      width: Math.max(80, blk.width + 12),
      height: Math.max(24, blk.height + 6),
      rotation: blk.rotation,
      opacity: blk.opacity,
      locked: false,
      visible: true,
      zIndex: tab.objects.length + 1,
      text: blk.text,
      fontFamily: blk.fontFamily,
      fontSize: blk.fontSize,
      fontWeight: blk.fontWeight,
      fontStyle: blk.fontStyle,
      color: blk.color,
      backgroundColor: blk.backgroundColor,
      borderColor: 'transparent',
      borderWidth: 0,
      borderRadius: 0,
      padding: 2,
      underline: blk.underline,
      strikethrough: blk.strikethrough,
      superscript: blk.superscript,
      subscript: blk.subscript,
      textAlign: blk.textAlign,
      lineHeight: blk.lineHeight,
      letterSpacing: blk.letterSpacing,
      direction: blk.direction,
      autoFit: false,
    });
  },

  replaceAllExtractedText: (findText, replaceWith, opts) => {
    const tab = getActiveTab(get());
    if (!tab || !findText) return 0;

    let regex: RegExp;
    try {
      const pattern = opts.regex ? findText : findText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      regex = new RegExp(opts.wholeWord ? `\\b${pattern}\\b` : pattern, opts.caseSensitive ? 'g' : 'gi');
    } catch {
      return 0;
    }

    let count = 0;
    const nextExtracted: Record<number, ExtractedTextBlock[]> = { ...tab.extractedTexts };
    for (let p = 0; p < tab.pageCount; p++) {
      const blocks = nextExtracted[p] || extractPageTextBlocks(tab.pdfBytes, p);
      nextExtracted[p] = blocks.map((blk) => {
        if (blk.deleted) return blk;
        const matches = blk.text.match(regex);
        if (!matches || matches.length === 0) return blk;
        count += matches.length;
        return {
          ...blk,
          text: blk.text.replace(regex, replaceWith),
          modified: true,
        };
      });
    }

    if (count > 0) {
      triggerHaptic('success');
      set((s) =>
        updateActiveTab(s, (t) => {
          const updated: DocumentTab = { ...t, extractedTexts: nextExtracted, dirty: true };
          const hist = updated.history.slice(0, updated.historyIndex + 1);
          hist.push(cloneSnapshot(updated));
          updated.history = hist.slice(-50);
          updated.historyIndex = updated.history.length - 1;
          return updated;
        })
      );
      scheduleAutosave(() => get().triggerAutosave());
    }
    return count;
  },

  selectObjects: (ids) => {
    if (ids.length > 0) triggerHaptic('tick');
    set({
      selectedObjectIds: ids,
      selectedTextBlockId: ids.length > 0 ? null : get().selectedTextBlockId,
      editingTextBlockId: null,
    });
  },

  addObject: (obj) => {
    triggerHaptic('light');
    set((s) =>
      updateActiveTab(s, (tab) => {
        const nextObjects = [...tab.objects, obj];
        const updated: DocumentTab = { ...tab, objects: nextObjects, dirty: true };
        const hist = updated.history.slice(0, updated.historyIndex + 1);
        hist.push(cloneSnapshot(updated));
        updated.history = hist.slice(-50);
        updated.historyIndex = updated.history.length - 1;
        return updated;
      })
    );
    set({ selectedObjectIds: [obj.id], selectedTextBlockId: null, editingTextBlockId: null });
    scheduleAutosave(() => get().triggerAutosave());
  },

  updateObject: (id, patch, pushHistory = true) => {
    set((s) =>
      updateActiveTab(s, (tab) => {
        let nextObjects = tab.objects.map((o) =>
          o.id === id ? ({ ...o, ...patch } as CanvasObject) : o
        );

        // Live formula evaluation for calculated Form Fields (e.g., SUM(field1, field2))
        const changed = nextObjects.find((o) => o.id === id);
        if (changed?.type === 'form-field') {
          const valMap = new Map<string, number>();
          for (const o of nextObjects) {
            if (o.type === 'form-field') {
              const num = parseFloat(o.value);
              if (!Number.isNaN(num)) valMap.set(o.name, num);
            }
          }
          nextObjects = nextObjects.map((o) => {
            if (o.type !== 'form-field' || !o.formula?.trim()) return o;
            const m = o.formula.trim().match(/^SUM\(([^)]+)\)$/i);
            if (m) {
              const names = m[1].split(',').map((n) => n.trim());
              const total = names.reduce((sum, nm) => sum + (valMap.get(nm) || 0), 0);
              return { ...o, value: String(Math.round(total * 100) / 100) };
            }
            return o;
          });
        }

        const updated: DocumentTab = { ...tab, objects: nextObjects, dirty: true };
        if (pushHistory) {
          const hist = updated.history.slice(0, updated.historyIndex + 1);
          hist.push(cloneSnapshot(updated));
          updated.history = hist.slice(-50);
          updated.historyIndex = updated.history.length - 1;
        }
        return updated;
      })
    );
    if (pushHistory) scheduleAutosave(() => get().triggerAutosave());
  },

  deleteSelectedObjects: () => {
    const { selectedObjectIds, selectedTextBlockId } = get();
    const tab = getActiveTab(get());
    if (!tab) return;

    if (selectedTextBlockId) {
      get().deleteExtractedTextBlock(tab.currentPage, selectedTextBlockId);
      return;
    }

    if (selectedObjectIds.length === 0) return;
    triggerHaptic('heavy');
    const idSet = new Set(selectedObjectIds);
    set((s) =>
      updateActiveTab(s, (t) => {
        const nextObjects = t.objects.filter((o) => !idSet.has(o.id) || o.locked);
        const updated: DocumentTab = { ...t, objects: nextObjects, dirty: true };
        const hist = updated.history.slice(0, updated.historyIndex + 1);
        hist.push(cloneSnapshot(updated));
        updated.history = hist.slice(-50);
        updated.historyIndex = updated.history.length - 1;
        return updated;
      })
    );
    set({ selectedObjectIds: [] });
    scheduleAutosave(() => get().triggerAutosave());
  },

  deleteObjectById: (id) => {
    triggerHaptic('medium');
    set((s) =>
      updateActiveTab(s, (t) => {
        const nextObjects = t.objects.filter((o) => o.id !== id || o.locked);
        const updated: DocumentTab = { ...t, objects: nextObjects, dirty: true };
        const hist = updated.history.slice(0, updated.historyIndex + 1);
        hist.push(cloneSnapshot(updated));
        updated.history = hist.slice(-50);
        updated.historyIndex = updated.history.length - 1;
        return updated;
      })
    );
    set((s) => ({ selectedObjectIds: s.selectedObjectIds.filter((oid) => oid !== id) }));
    scheduleAutosave(() => get().triggerAutosave());
  },

  duplicateSelectedObjects: () => {
    const tab = getActiveTab(get());
    const { selectedObjectIds, selectedTextBlockId } = get();
    if (!tab) return;
    if (selectedTextBlockId) {
      get().duplicateExtractedTextBlock(tab.currentPage, selectedTextBlockId);
      return;
    }
    if (selectedObjectIds.length === 0) return;
    triggerHaptic('light');
    const copies: CanvasObject[] = [];
    let maxZ = tab.objects.reduce((m, o) => Math.max(m, o.zIndex), 0);
    for (const id of selectedObjectIds) {
      const orig = tab.objects.find((o) => o.id === id);
      if (!orig) continue;
      const cloned: CanvasObject = structuredClone(orig);
      cloned.id = uid(cloned.type);
      cloned.x += 16;
      cloned.y += 16;
      cloned.zIndex = ++maxZ;
      copies.push(cloned);
    }
    if (copies.length === 0) return;
    set((s) =>
      updateActiveTab(s, (t) => {
        const updated: DocumentTab = { ...t, objects: [...t.objects, ...copies], dirty: true };
        const hist = updated.history.slice(0, updated.historyIndex + 1);
        hist.push(cloneSnapshot(updated));
        updated.history = hist.slice(-50);
        updated.historyIndex = updated.history.length - 1;
        return updated;
      })
    );
    set({ selectedObjectIds: copies.map((c) => c.id) });
    scheduleAutosave(() => get().triggerAutosave());
  },

  copySelectedObjects: () => {
    const tab = getActiveTab(get());
    if (!tab) return;
    const selected = tab.objects.filter((o) => get().selectedObjectIds.includes(o.id));
    if (selected.length > 0) {
      triggerHaptic('light');
      set({ clipboardObjects: structuredClone(selected) });
      get().setToast(`Copied ${selected.length} item(s)`, 'info');
    }
  },

  pasteObjects: () => {
    const tab = getActiveTab(get());
    const { clipboardObjects } = get();
    if (!tab || clipboardObjects.length === 0) return;
    triggerHaptic('light');
    let maxZ = tab.objects.reduce((m, o) => Math.max(m, o.zIndex), 0);
    const pasted: CanvasObject[] = clipboardObjects.map((orig) => {
      const cloned: CanvasObject = structuredClone(orig);
      cloned.id = uid(cloned.type);
      cloned.pageIndex = tab.currentPage;
      cloned.x += 18;
      cloned.y += 18;
      cloned.zIndex = ++maxZ;
      return cloned;
    });
    set((s) =>
      updateActiveTab(s, (t) => {
        const updated: DocumentTab = { ...t, objects: [...t.objects, ...pasted], dirty: true };
        const hist = updated.history.slice(0, updated.historyIndex + 1);
        hist.push(cloneSnapshot(updated));
        updated.history = hist.slice(-50);
        updated.historyIndex = updated.history.length - 1;
        return updated;
      })
    );
    set({ selectedObjectIds: pasted.map((p) => p.id) });
  },

  copySelectedStyle: () => {
    const tab = getActiveTab(get());
    if (!tab) return;
    const { selectedObjectIds, selectedTextBlockId } = get();
    if (selectedTextBlockId) {
      const blk = (tab.extractedTexts[tab.currentPage] || []).find((b) => b.id === selectedTextBlockId);
      if (blk) {
        set({
          copiedStyle: {
            kind: 'text',
            fontFamily: blk.fontFamily,
            fontSize: blk.fontSize,
            fontWeight: blk.fontWeight,
            fontStyle: blk.fontStyle,
            color: blk.color,
            backgroundColor: blk.backgroundColor,
            underline: blk.underline,
            strikethrough: blk.strikethrough,
            textAlign: blk.textAlign,
            opacity: blk.opacity,
          },
        });
        get().setToast('Style copied', 'info');
      }
      return;
    }
    const obj = tab.objects.find((o) => o.id === selectedObjectIds[0]);
    if (!obj) return;
    if (obj.type === 'text') {
      set({
        copiedStyle: {
          kind: 'text',
          fontFamily: obj.fontFamily,
          fontSize: obj.fontSize,
          fontWeight: obj.fontWeight,
          fontStyle: obj.fontStyle,
          color: obj.color,
          backgroundColor: obj.backgroundColor,
          underline: obj.underline,
          strikethrough: obj.strikethrough,
          textAlign: obj.textAlign,
          opacity: obj.opacity,
        },
      });
      get().setToast('Text style copied', 'info');
    } else if (obj.type === 'shape') {
      set({
        copiedStyle: {
          kind: 'shape',
          strokeColor: obj.strokeColor,
          strokeWidth: obj.strokeWidth,
          strokeStyle: obj.strokeStyle,
          fillColor: obj.fillColor,
          fillOpacity: obj.fillOpacity,
          cornerRadius: obj.cornerRadius,
          opacity: obj.opacity,
          shadow: obj.shadow,
        },
      });
      get().setToast('Shape style copied', 'info');
    }
  },

  pasteSelectedStyle: () => {
    const { copiedStyle, selectedObjectIds, selectedTextBlockId } = get();
    const tab = getActiveTab(get());
    if (!tab || !copiedStyle) return;
    const { kind, ...styleProps } = copiedStyle;

    if (selectedTextBlockId && kind === 'text') {
      get().updateExtractedTextBlock(tab.currentPage, selectedTextBlockId, styleProps);
      get().setToast('Style applied', 'success');
      return;
    }

    for (const id of selectedObjectIds) {
      const obj = tab.objects.find((o) => o.id === id);
      if (obj && obj.type === kind) {
        get().updateObject(id, styleProps);
      }
    }
    get().setToast('Style applied', 'success');
  },

  resetAllFormFields: () => {
    triggerHaptic('medium');
    set((s) =>
      updateActiveTab(s, (t) => ({
        ...t,
        objects: t.objects.map((o) =>
          o.type === 'form-field'
            ? { ...o, value: o.defaultValue || '', checked: false }
            : o
        ),
        dirty: true,
      }))
    );
    get().pushHistorySnapshot();
    get().setToast('Reset all form fields to defaults', 'info');
  },

  flattenFormsNow: async () => {
    const tab = getActiveTab(get());
    if (!tab) return;
    get().setBusy('Flattening forms & annotations into PDF...');
    try {
      const bytes = await compileDocumentToPdf(tab, {
        security: {
          encryptAes256: false,
          allowPrint: true,
          allowCopy: true,
          allowEdit: true,
          allowAnnotate: true,
          allowForm: true,
          sanitizeMetadata: false,
          removeJavaScript: false,
          removeAttachments: false,
          flattenAnnotations: true,
          flattenForms: true,
          linearize: false,
          compress: true,
        },
      });
      get().replaceActivePdfBytes(bytes, true, true);
      get().setToast('Flattened all form fields permanently into PDF', 'success');
    } finally {
      get().setBusy(null);
    }
  },

  bringToFront: () => {
    const tab = getActiveTab(get());
    const ids = new Set(get().selectedObjectIds);
    if (!tab || ids.size === 0) return;
    triggerHaptic('tick');
    const maxZ = tab.objects.reduce((m, o) => Math.max(m, o.zIndex), 0);
    let nextZ = maxZ + 1;
    set((s) =>
      updateActiveTab(s, (t) => ({
        ...t,
        objects: t.objects.map((o) => (ids.has(o.id) ? { ...o, zIndex: nextZ++ } : o)),
        dirty: true,
      }))
    );
    get().pushHistorySnapshot();
  },

  sendToBack: () => {
    const tab = getActiveTab(get());
    const ids = new Set(get().selectedObjectIds);
    if (!tab || ids.size === 0) return;
    triggerHaptic('tick');
    const minZ = tab.objects.reduce((m, o) => Math.min(m, o.zIndex), 0);
    let nextZ = minZ - ids.size;
    set((s) =>
      updateActiveTab(s, (t) => ({
        ...t,
        objects: t.objects.map((o) => (ids.has(o.id) ? { ...o, zIndex: nextZ++ } : o)),
        dirty: true,
      }))
    );
    get().pushHistorySnapshot();
  },

  alignSelected: (alignment) => {
    const tab = getActiveTab(get());
    const ids = get().selectedObjectIds;
    if (!tab || ids.length === 0) return;
    triggerHaptic('tick');
    const page = tab.pages[tab.currentPage];
    const items = tab.objects.filter((o) => ids.includes(o.id) && !o.locked);
    if (items.length === 0) return;

    const minX = items.length > 1 ? Math.min(...items.map((o) => o.x)) : 0;
    const maxX = items.length > 1 ? Math.max(...items.map((o) => o.x + o.width)) : page.width;
    const minY = items.length > 1 ? Math.min(...items.map((o) => o.y)) : 0;
    const maxY = items.length > 1 ? Math.max(...items.map((o) => o.y + o.height)) : page.height;
    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;

    const idSet = new Set(items.map((i) => i.id));
    set((s) =>
      updateActiveTab(s, (t) => ({
        ...t,
        objects: t.objects.map((o) => {
          if (!idSet.has(o.id)) return o;
          if (alignment === 'left') return { ...o, x: minX };
          if (alignment === 'right') return { ...o, x: maxX - o.width };
          if (alignment === 'center') return { ...o, x: midX - o.width / 2 };
          if (alignment === 'top') return { ...o, y: minY };
          if (alignment === 'bottom') return { ...o, y: maxY - o.height };
          return { ...o, y: midY - o.height / 2 };
        }),
        dirty: true,
      }))
    );
    get().pushHistorySnapshot();
  },

  distributeSelected: (axis) => {
    const tab = getActiveTab(get());
    const ids = get().selectedObjectIds;
    if (!tab || ids.length < 3) return;
    const items = tab.objects.filter((o) => ids.includes(o.id) && !o.locked);
    if (items.length < 3) return;
    triggerHaptic('tick');

    const sorted = [...items].sort((a, b) => (axis === 'horizontal' ? a.x - b.x : a.y - b.y));
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const posMap = new Map<string, number>();

    if (axis === 'horizontal') {
      const span = last.x - first.x;
      const step = span / (sorted.length - 1);
      sorted.forEach((it, i) => posMap.set(it.id, first.x + step * i));
    } else {
      const span = last.y - first.y;
      const step = span / (sorted.length - 1);
      sorted.forEach((it, i) => posMap.set(it.id, first.y + step * i));
    }

    set((s) =>
      updateActiveTab(s, (t) => ({
        ...t,
        objects: t.objects.map((o) => {
          const val = posMap.get(o.id);
          if (val === undefined) return o;
          return axis === 'horizontal' ? { ...o, x: val } : { ...o, y: val };
        }),
        dirty: true,
      }))
    );
    get().pushHistorySnapshot();
  },

  groupSelected: () => {
    const ids = get().selectedObjectIds;
    if (ids.length < 2) return;
    triggerHaptic('medium');
    const gId = uid('grp');
    const idSet = new Set(ids);
    set((s) =>
      updateActiveTab(s, (t) => ({
        ...t,
        objects: t.objects.map((o) => (idSet.has(o.id) ? { ...o, groupId: gId } : o)),
        dirty: true,
      }))
    );
    get().pushHistorySnapshot();
    get().setToast(`Grouped ${ids.length} objects`, 'info');
  },

  ungroupSelected: () => {
    const ids = new Set(get().selectedObjectIds);
    if (ids.size === 0) return;
    triggerHaptic('light');
    set((s) =>
      updateActiveTab(s, (t) => ({
        ...t,
        objects: t.objects.map((o) => (ids.has(o.id) ? { ...o, groupId: undefined } : o)),
        dirty: true,
      }))
    );
    get().pushHistorySnapshot();
  },

  toggleLockSelected: () => {
    const ids = new Set(get().selectedObjectIds);
    if (ids.size === 0) return;
    triggerHaptic('light');
    set((s) =>
      updateActiveTab(s, (t) => ({
        ...t,
        objects: t.objects.map((o) => (ids.has(o.id) ? { ...o, locked: !o.locked } : o)),
        dirty: true,
      }))
    );
    get().pushHistorySnapshot();
  },

  applyAllRedactionsNow: async () => {
    const tab = getActiveTab(get());
    if (!tab) return 0;
    const pending = tab.objects.filter(
      (o): o is RedactionObject => o.type === 'redaction' && !o.applied
    );
    if (pending.length === 0) {
      get().setToast('No pending redaction marks', 'warning');
      return 0;
    }
    triggerHaptic('heavy');
    get().setBusy(`Permanently redacting ${pending.length} region(s)...`);
    try {
      const nowIso = new Date().toISOString();
      const auditEntries: RedactionAuditEntry[] = pending.map((r) => ({
        id: uid('aud'),
        pageIndex: r.pageIndex,
        rect: [r.x, r.y, r.width, r.height],
        reason: r.reason || 'REDACTED',
        author: r.author || get().toolDefaults.authorName,
        appliedAt: nowIso,
        snippet: r.targetSnippet || '[Area Redacted]',
      }));

      const compiledBytes = await compileDocumentToPdf(tab, { applyPendingRedactions: true });
      evictDocFromWorker(getDocWorkerKey(tab));
      const info = inspectOpenedPdf(compiledBytes);
      const blocks = extractPageTextBlocks(compiledBytes, tab.currentPage);
      const nextVersion = tab.version + 1;
      void cacheDocInWorker(`${tab.id}:v${nextVersion}`, compiledBytes);

      set((s) =>
        updateActiveTab(s, (t) => {
          const updated: DocumentTab = {
            ...t,
            pdfBytes: compiledBytes,
            version: nextVersion,
            pages: info.pages,
            extractedTexts: { [t.currentPage]: blocks },
            objects: [],
            redactionAudit: [...t.redactionAudit, ...auditEntries],
            dirty: true,
            lastSavedAt: Date.now(),
          };
          updated.history = [cloneSnapshot(updated)];
          updated.historyIndex = 0;
          return updated;
        })
      );
      set({ selectedObjectIds: [], selectedTextBlockId: null, editingTextBlockId: null, searchMatches: [] });
      get().setToast(`Permanently destroyed ${pending.length} redacted area(s)`, 'success');
      return pending.length;
    } finally {
      get().setBusy(null);
    }
  },

  pushHistorySnapshot: () => {
    set((s) =>
      updateActiveTab(s, (tab) => {
        const hist = tab.history.slice(0, tab.historyIndex + 1);
        hist.push(cloneSnapshot(tab));
        const trimmed = hist.slice(-50);
        return { ...tab, history: trimmed, historyIndex: trimmed.length - 1 };
      })
    );
    scheduleAutosave(() => get().triggerAutosave());
  },

  undo: () => {
    triggerHaptic('light');
    set((s) =>
      updateActiveTab(s, (tab) => {
        if (tab.historyIndex <= 0) return tab;
        const nextIdx = tab.historyIndex - 1;
        const snap = tab.history[nextIdx];
        return {
          ...tab,
          objects: structuredClone(snap.objects),
          extractedTexts: structuredClone(snap.extractedTexts),
          bookmarks: structuredClone(snap.bookmarks),
          layers: structuredClone(snap.layers),
          historyIndex: nextIdx,
          dirty: true,
        };
      })
    );
    set({ selectedObjectIds: [], editingTextBlockId: null });
  },

  redo: () => {
    triggerHaptic('light');
    set((s) =>
      updateActiveTab(s, (tab) => {
        if (tab.historyIndex >= tab.history.length - 1) return tab;
        const nextIdx = tab.historyIndex + 1;
        const snap = tab.history[nextIdx];
        return {
          ...tab,
          objects: structuredClone(snap.objects),
          extractedTexts: structuredClone(snap.extractedTexts),
          bookmarks: structuredClone(snap.bookmarks),
          layers: structuredClone(snap.layers),
          historyIndex: nextIdx,
          dirty: true,
        };
      })
    );
    set({ selectedObjectIds: [], editingTextBlockId: null });
  },

  addLayer: (name) => {
    triggerHaptic('light');
    const id = uid('layer');
    set((s) =>
      updateActiveTab(s, (tab) => ({
        ...tab,
        layers: [{ id, name, visible: true, locked: false, opacity: 1 }, ...tab.layers],
        activeLayerId: id,
        dirty: true,
      }))
    );
    get().pushHistorySnapshot();
  },

  updateLayer: (id, patch) => {
    set((s) =>
      updateActiveTab(s, (tab) => ({
        ...tab,
        layers: tab.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)),
        dirty: true,
      }))
    );
  },

  deleteLayer: (id) => {
    triggerHaptic('medium');
    set((s) =>
      updateActiveTab(s, (tab) => {
        const customLayers = tab.layers.filter((l) => !l.isPdfOcg);
        if (customLayers.length <= 1) return tab;
        const remaining = tab.layers.filter((l) => l.id !== id);
        const fallbackId = remaining.find((l) => !l.isPdfOcg)?.id || remaining[0].id;
        return {
          ...tab,
          layers: remaining,
          activeLayerId: tab.activeLayerId === id ? fallbackId : tab.activeLayerId,
          objects: tab.objects.filter((o) => o.layerId !== id),
          dirty: true,
        };
      })
    );
    get().pushHistorySnapshot();
  },

  setActiveLayer: (id) => {
    set((s) => updateActiveTab(s, (tab) => ({ ...tab, activeLayerId: id })));
  },

  setBookmarks: (bookmarks) => {
    set((s) => updateActiveTab(s, (tab) => ({ ...tab, bookmarks, dirty: true })));
    get().pushHistorySnapshot();
  },

  addAttachment: (att) => {
    set((s) =>
      updateActiveTab(s, (tab) => ({
        ...tab,
        attachments: [...tab.attachments, att],
        dirty: true,
      }))
    );
  },

  deleteAttachment: (id) => {
    set((s) =>
      updateActiveTab(s, (tab) => ({
        ...tab,
        attachments: tab.attachments.filter((a) => a.id !== id),
        dirty: true,
      }))
    );
  },

  updateMetadata: (patch) => {
    set((s) =>
      updateActiveTab(s, (tab) => ({
        ...tab,
        metadata: { ...tab.metadata, ...patch },
        dirty: true,
      }))
    );
  },

  saveVersionCheckpoint: async (label) => {
    const tab = getActiveTab(get());
    if (!tab) return;
    get().setBusy('Saving version checkpoint...');
    try {
      const bytes = await compileDocumentToPdf(tab);
      const cp: VersionCheckpoint = {
        id: uid('cp'),
        label: label || `Version ${tab.checkpoints.length + 1}`,
        createdAt: new Date().toISOString(),
        pdfBytes: bytes,
        objectCount: tab.objects.length,
        pageCount: tab.pageCount,
      };
      set((s) =>
        updateActiveTab(s, (t) => ({
          ...t,
          checkpoints: [cp, ...t.checkpoints].slice(0, 20),
        }))
      );
      get().setToast(`Saved "${cp.label}"`, 'success');
    } finally {
      get().setBusy(null);
    }
  },

  restoreVersionCheckpoint: (checkpointId) => {
    const tab = getActiveTab(get());
    if (!tab) return;
    const cp = tab.checkpoints.find((c) => c.id === checkpointId);
    if (!cp) return;
    get().replaceActivePdfBytes(cp.pdfBytes, true, true);
    get().setToast(`Restored "${cp.label}"`, 'success');
  },

  addSavedSignature: async (sig) => {
    await saveReusableSignature(sig);
    const savedSignatures = await loadReusableSignatures();
    set({ savedSignatures });
  },

  removeSavedSignature: async (id) => {
    await deleteReusableSignature(id);
    const savedSignatures = await loadReusableSignatures();
    set({ savedSignatures });
  },

  addCustomFont: async (entry) => {
    registerCustomFont(entry);
    await saveCustomFont(entry);
    const customFonts = await loadCustomFonts();
    set({ customFonts });
    get().setToast(`Loaded font "${entry.name}"`, 'success');
  },

  setSearchState: (searchQuery, replaceQuery, searchMatches, activeSearchIndex = 0) =>
    set({ searchQuery, replaceQuery, searchMatches, activeSearchIndex }),

  setQuickFindOpen: (quickFindOpen) => {
    triggerHaptic('tick');
    set({ quickFindOpen });
  },

  toggleFavoriteTool: (toolId) => {
    triggerHaptic('light');
    set((s) => {
      const exists = s.favoriteTools.includes(toolId);
      const next = exists
        ? s.favoriteTools.filter((id) => id !== toolId)
        : [toolId, ...s.favoriteTools];
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem('folio-fav-tools', JSON.stringify(next));
        }
      } catch {
        // Ignore storage quota error
      }
      return { favoriteTools: next };
    });
  },

  moveObjectOrder: (id, dir) => {
    triggerHaptic('tick');
    set((s) =>
      updateActiveTab(s, (tab) => {
        const pageObjs = tab.objects
          .filter((o) => o.pageIndex === tab.currentPage)
          .sort((a, b) => a.zIndex - b.zIndex);
        const idx = pageObjs.findIndex((o) => o.id === id);
        if (idx < 0) return tab;
        const swapIdx = dir === 'up' ? idx + 1 : idx - 1;
        if (swapIdx < 0 || swapIdx >= pageObjs.length) return tab;
        const a = pageObjs[idx];
        const b = pageObjs[swapIdx];
        const aZ = a.zIndex;
        const bZ = b.zIndex === aZ ? (dir === 'up' ? aZ + 1 : Math.max(0, aZ - 1)) : b.zIndex;
        return {
          ...tab,
          objects: tab.objects.map((o) => {
            if (o.id === a.id) return { ...o, zIndex: bZ };
            if (o.id === b.id) return { ...o, zIndex: aZ };
            return o;
          }),
          dirty: true,
        };
      })
    );
    get().pushHistorySnapshot();
  },

  clearCurrentPageObjects: () => {
    const tab = getActiveTab(get());
    if (!tab) return;
    const count = tab.objects.filter((o) => o.pageIndex === tab.currentPage).length;
    if (count === 0) return;
    triggerHaptic('warning');
    set((s) =>
      updateActiveTab(s, (t) => ({
        ...t,
        objects: t.objects.filter((o) => o.pageIndex !== t.currentPage),
        dirty: true,
      }))
    );
    set({ selectedObjectIds: [] });
    get().pushHistorySnapshot();
    get().setToast(`Removed ${count} element(s) on Page ${tab.currentPage + 1}`, 'info');
  },

  detectBlankFieldsOnCurrentPage: async () => {
    const tab = getActiveTab(get());
    if (!tab) return 0;
    const pageIdx = tab.currentPage;
    let blocks = tab.extractedTexts[pageIdx];
    if (!blocks || blocks.length === 0) {
      blocks = await extractPageTextAsync(getDocWorkerKey(tab), tab.pdfBytes, pageIdx);
      set((s) =>
        updateActiveTab(s, (t) => ({
          ...t,
          extractedTexts: { ...t.extractedTexts, [pageIdx]: blocks! },
        }))
      );
    }
    const pageMeta = tab.pages[pageIdx];
    const pageW = pageMeta?.width || 595;
    const existingOnPage = tab.objects.filter((o) => o.pageIndex === pageIdx);
    const createdIds: string[] = [];

    const overlapsExisting = (x: number, y: number, w: number, h: number) =>
      existingOnPage.some(
        (o) => x < o.x + o.width && x + w > o.x && y < o.y + o.height && y + h > o.y
      );

    for (const blk of blocks) {
      if (blk.deleted) continue;
      const text = blk.text;
      // Pattern 1: Explicit underscore / dotted / dashed fill lines (e.g., "Name: ___________" or "Date: ........")
      const blankMatch = /([_.…-]{4,})/.exec(text);
      if (blankMatch) {
        const startRatio = blankMatch.index / Math.max(1, text.length);
        const lenRatio = blankMatch[0].length / Math.max(1, text.length);
        const fx = blk.x + blk.width * startRatio + 2;
        const fw = Math.max(68, Math.min(pageW - fx - 24, blk.width * lenRatio));
        const fh = Math.max(16, blk.fontSize * 1.45);
        const fy = Math.max(4, blk.y - 2);
        if (!overlapsExisting(fx, fy, fw, fh)) {
          const id = uid('txt-det');
          createdIds.push(id);
          get().addObject({
            id,
            type: 'text',
            subKind: 'single',
            pageIndex: pageIdx,
            layerId: tab.activeLayerId,
            x: fx,
            y: fy,
            width: fw,
            height: fh,
            rotation: 0,
            opacity: 1,
            locked: false,
            visible: true,
            zIndex: (getActiveTab(get())?.objects.length || 0) + 2,
            text: '',
            fontFamily: blk.fontFamily || 'Noto Sans',
            fontSize: Math.max(9, Math.min(14, Math.round(blk.fontSize))),
            fontWeight: 'normal',
            fontStyle: 'normal',
            color: blk.color || '#111827',
            backgroundColor: 'transparent',
            borderColor: '#737373',
            borderWidth: 0.5,
            borderRadius: 2,
            padding: 2,
            underline: false,
            strikethrough: false,
            superscript: false,
            subscript: false,
            textAlign: 'left',
            lineHeight: 1.25,
            letterSpacing: 0,
            direction: 'ltr',
            autoFit: false,
          });
        }
        continue;
      }

      // Pattern 2: Short form label ending in ":" with open space to its right (e.g. "Signature:", "Date:", "Name:")
      const trimmed = text.trim();
      if (trimmed.length >= 3 && trimmed.length <= 32 && trimmed.endsWith(':')) {
        const fx = blk.x + blk.width + 6;
        const availableW = pageW - fx - 32;
        if (availableW >= 72) {
          const fw = Math.min(180, availableW);
          const fh = Math.max(16, blk.fontSize * 1.45);
          const fy = Math.max(4, blk.y - 1);
          const collidesText = blocks.some(
            (other) =>
              other.id !== blk.id &&
              !other.deleted &&
              Math.abs(other.y - blk.y) < blk.fontSize * 1.2 &&
              other.x >= fx - 6 &&
              other.x < fx + fw
          );
          if (!collidesText && !overlapsExisting(fx, fy, fw, fh)) {
            const id = uid('txt-det');
            createdIds.push(id);
            get().addObject({
              id,
              type: 'text',
              subKind: 'single',
              pageIndex: pageIdx,
              layerId: tab.activeLayerId,
              x: fx,
              y: fy,
              width: fw,
              height: fh,
              rotation: 0,
              opacity: 1,
              locked: false,
              visible: true,
              zIndex: (getActiveTab(get())?.objects.length || 0) + 2,
              text: '',
              fontFamily: blk.fontFamily || 'Noto Sans',
              fontSize: Math.max(9, Math.min(14, Math.round(blk.fontSize))),
              fontWeight: 'normal',
              fontStyle: 'normal',
              color: blk.color || '#111827',
              backgroundColor: 'transparent',
              borderColor: '#737373',
              borderWidth: 0.5,
              borderRadius: 2,
              padding: 2,
              underline: false,
              strikethrough: false,
              superscript: false,
              subscript: false,
              textAlign: 'left',
              lineHeight: 1.25,
              letterSpacing: 0,
              direction: 'ltr',
              autoFit: false,
            });
          }
        }
      }
    }

    if (createdIds.length > 0) {
      triggerHaptic('success');
      set({ selectedObjectIds: [createdIds[0]], activeTool: 'select' });
      get().setToast(`Detected ${createdIds.length} blank field(s) — click any box to type`, 'success');
    } else {
      get().setToast('No empty underscore or label blanks found on this page', 'info');
    }
    return createdIds.length;
  },

  triggerAutosave: async () => {
    const tab = getActiveTab(get());
    if (!tab) return;
    await saveAutosaveSession({
      id: tab.id,
      name: tab.name,
      pdfBytes: tab.pdfBytes,
      objectsJson: JSON.stringify(tab.objects),
      extractedTextsJson: JSON.stringify(tab.extractedTexts),
      bookmarksJson: JSON.stringify(tab.bookmarks),
      layersJson: JSON.stringify(tab.layers),
      metadataJson: JSON.stringify(tab.metadata),
      updatedAt: Date.now(),
    });
  },
}));
