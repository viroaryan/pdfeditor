import React, { useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import { getActiveTab, useEditorStore } from './store/useEditorStore';
import { injectBundledFontFaces } from './engine/fontManager';
import { compileDocumentToPdf } from './engine/pdfCompiler';
import { triggerDownload } from './utils/download';
import { TopRibbon } from './components/TopRibbon';
import { LeftSidebar } from './components/LeftSidebar';
import { WorkspaceCanvas } from './components/WorkspaceCanvas';
import { RightPropertiesPanel } from './components/RightPropertiesPanel';
import { BottomBar } from './components/BottomBar';
import { MobileBottomDock } from './components/MobileBottomDock';
import { WelcomeScreen } from './components/WelcomeScreen';
import { StudioModals } from './components/StudioModals';
import { CommandPalette } from './components/CommandPalette';

export const App: React.FC = () => {
  const store = useEditorStore();
  const activeTab = getActiveTab(store);

  useEffect(() => {
    injectBundledFontFaces();
    void useEditorStore.getState().initPersistence();
  }, []);

  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (useEditorStore.getState().tabs.some((t) => t.dirty)) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, []);

  useEffect(() => {
    const onKeyDown = async (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      const s = useEditorStore.getState();

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        s.setCommandPaletteOpen(!s.commandPaletteOpen);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        s.setQuickFindOpen(!s.quickFindOpen);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        const t = getActiveTab(s);
        if (t) {
          s.setBusy('Exporting PDF...');
          try {
            const bytes = await compileDocumentToPdf(t);
            triggerDownload(bytes, t.name.replace(/\.pdf$/i, '_edited.pdf'));
            s.setToast('Exported PDF', 'success');
          } finally {
            s.setBusy(null);
          }
        }
        return;
      }

      if (e.key === 'Escape') {
        if (s.commandPaletteOpen) s.setCommandPaletteOpen(false);
        else if (s.quickFindOpen) s.setQuickFindOpen(false);
        else if (s.activeModal) s.setActiveModal(null);
        else if (s.mobileSheet) s.setMobileSheet(null);
        else if (s.isPresentationMode) s.setPresentationMode(false);
        else {
          s.selectObjects([]);
          s.selectTextBlock(null, false);
          s.setActiveTool('select');
        }
        return;
      }

      if (inInput) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        s.undo();
      } else if (
        ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'z')
      ) {
        e.preventDefault();
        s.redo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
        s.copySelectedObjects();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
        s.pasteObjects();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        s.duplicateSelectedObjects();
      } else if ((e.ctrlKey || e.metaKey) && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        s.setZoom(s.zoom + 0.15);
      } else if ((e.ctrlKey || e.metaKey) && e.key === '-') {
        e.preventDefault();
        s.setZoom(s.zoom - 0.15);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        s.deleteSelectedObjects();
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 'v') s.setActiveTool('select');
        else if (k === 'h') s.setActiveTool('hand');
        else if (k === 't') s.setActiveTool('edit-text');
        else if (k === 'n') s.setActiveTool('add-text');
        else if (k === 's') s.setActiveTool('shape');
        else if (k === 'd') s.setActiveTool('draw');
        else if (k === 'e') s.setActiveTool('eraser');
        else if (k === 'w') s.setActiveTool('whiteout');
        else if (k === 'r') s.setActiveTool('redact');
        else if (k === 'k') s.setActiveTool('checkmark');
        else if (e.key === '?') s.setActiveModal('shortcuts');
      }
    };

    const onPaste = (e: ClipboardEvent) => {
      const s = useEditorStore.getState();
      const tab = getActiveTab(s);
      if (!tab || !e.clipboardData) return;
      for (const item of Array.from(e.clipboardData.items)) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (!blob) continue;
          const reader = new FileReader();
          reader.onload = () => {
            const dataUrl = String(reader.result);
            const img = new Image();
            img.onload = () => {
              const w = Math.min(220, img.naturalWidth);
              const h = w * (img.naturalHeight / Math.max(1, img.naturalWidth));
              s.addObject({
                id: `img-paste-${Date.now().toString(36)}`,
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
                name: 'Clipboard.png',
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
              s.setToast('Pasted image from clipboard', 'success');
            };
            img.src = dataUrl;
          };
          reader.readAsDataURL(blob);
          break;
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('paste', onPaste);
    };
  }, []);

  return (
    <div className="h-[100dvh] w-screen flex flex-col overflow-hidden bg-white dark:bg-black text-neutral-950 dark:text-neutral-50">
      {!store.isPresentationMode && <TopRibbon />}

      <div className="flex flex-1 min-h-0 overflow-hidden">
        {!store.isPresentationMode && activeTab && <LeftSidebar />}
        {activeTab ? <WorkspaceCanvas /> : <WelcomeScreen />}
        {!store.isPresentationMode && activeTab && <RightPropertiesPanel />}
      </div>

      {!store.isPresentationMode && <BottomBar />}
      <MobileBottomDock />

      <StudioModals />
      <CommandPalette />

      {/* Minimal Monochrome Loader */}
      {store.busyMessage && (
        <div className="fixed inset-0 z-[60] bg-black/40 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="px-4 py-3 rounded-2xl bg-neutral-950 dark:bg-white text-white dark:text-black shadow-2xl flex items-center gap-2.5 text-xs font-medium">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>{store.busyMessage}</span>
          </div>
        </div>
      )}

      {/* Minimal Floating Toast */}
      {store.toast && (
        <div className="fixed bottom-20 md:bottom-11 left-1/2 -translate-x-1/2 md:left-auto md:translate-x-0 md:right-4 z-[60] max-w-[90vw] sm:max-w-sm px-4 py-2 rounded-full shadow-xl bg-neutral-950 dark:bg-white text-white dark:text-black border border-neutral-800 dark:border-neutral-200 text-xs font-medium">
          {store.toast.message}
        </div>
      )}
    </div>
  );
};

export default App;
