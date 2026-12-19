import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bold,
  BringToFront,
  Check,
  Copy,
  Crop as CropIcon,
  Edit3,
  FlipHorizontal2,
  Grid3x3,
  Italic,
  Minus,
  Plus,
  RotateCcw,
  RotateCw,
  Sparkles,
  Trash2,
  Underline,
  X,
} from 'lucide-react';
import { getActiveTab, getDocWorkerKey, useEditorStore } from '../store/useEditorStore';
import type {
  AnnotationObject,
  CanvasObject,
  DrawingObject,
  ExtractedTextBlock,
  FormFieldObject,
  ImageObject,
  LinkObject,
  MeasurementObject,
  NewTextObject,
  RedactionObject,
  ShapeObject,
  SignatureObject,
  TableObject,
  WhiteoutObject,
} from '../types/pdf';
import { renderPageAsync } from '../engine/workerClient';
import { buildShapeSvgPath, buildSmoothFreehandPath, isShapeLineOnly } from '../engine/shapePaths';
import { formatMeasurement } from '../engine/pdfCompiler';
import { autoTrimWhiteMargins, cropPagesInPdf } from '../engine/pdfToolkit';
import { triggerHaptic } from '../utils/haptics';

interface PdfPageCanvasProps {
  pageIndex: number;
}

type DragAction =
  | { kind: 'move-obj'; id: string; startX: number; startY: number; origX: number; origY: number; currX: number; currY: number }
  | {
      kind: 'resize-obj';
      id: string;
      handle: string;
      startX: number;
      startY: number;
      origX: number;
      origY: number;
      origW: number;
      origH: number;
      x: number;
      y: number;
      w: number;
      h: number;
    }
  | { kind: 'rotate-obj'; id: string; cx: number; cy: number; angle: number }
  | { kind: 'move-etext'; id: string; startX: number; startY: number; origX: number; origY: number; currX: number; currY: number }
  | { kind: 'resize-etext'; id: string; startX: number; startY: number; origW: number; origH: number; w: number; h: number }
  | { kind: 'create-box'; startX: number; startY: number; currX: number; currY: number }
  | { kind: 'draw-freehand'; points: Array<{ x: number; y: number; pressure?: number }> }
  | { kind: 'crop-drag'; handle: string; startX: number; startY: number; orig: { x: number; y: number; w: number; h: number } };

function uid(p: string) {
  return `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

// Helper component to show real processed image (background removal + crop) live on canvas
const ProcessedImagePreview: React.FC<{ im: ImageObject; zoom: number; effOpacity: number }> = ({
  im,
  zoom,
  effOpacity,
}) => {
  const [processedUrl, setProcessedUrl] = useState<string>(im.src);
  const f = im.filters;
  const needsCanvas =
    f.removeBgThreshold > 0 ||
    im.cropRect.x > 0 ||
    im.cropRect.y > 0 ||
    im.cropRect.w < 1 ||
    im.cropRect.h < 1;

  useEffect(() => {
    if (!needsCanvas) {
      setProcessedUrl(im.src);
      return;
    }
    let cancelled = false;
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => {
      if (cancelled) return;
      const sx = Math.floor(el.naturalWidth * im.cropRect.x);
      const sy = Math.floor(el.naturalHeight * im.cropRect.y);
      const sw = Math.max(1, Math.floor(el.naturalWidth * im.cropRect.w));
      const sh = Math.max(1, Math.floor(el.naturalHeight * im.cropRect.h));
      const c = document.createElement('canvas');
      c.width = sw;
      c.height = sh;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(el, sx, sy, sw, sh, 0, 0, sw, sh);
      if (f.removeBgThreshold > 0) {
        const idata = ctx.getImageData(0, 0, sw, sh);
        const d = idata.data;
        const cutoff = 255 - Math.round((f.removeBgThreshold / 100) * 120);
        for (let i = 0; i < d.length; i += 4) {
          if (d[i] >= cutoff && d[i + 1] >= cutoff && d[i + 2] >= cutoff) {
            d[i + 3] = 0;
          }
        }
        ctx.putImageData(idata, 0, 0);
      }
      if (!cancelled) setProcessedUrl(c.toDataURL('image/png'));
    };
    el.src = im.src;
    return () => {
      cancelled = true;
    };
  }, [im.src, f.removeBgThreshold, im.cropRect.x, im.cropRect.y, im.cropRect.w, im.cropRect.h, needsCanvas]);

  const cssFilter = [
    `brightness(${f.brightness}%)`,
    `contrast(${f.contrast}%)`,
    `saturate(${f.saturation}%)`,
    f.grayscale ? 'grayscale(100%)' : '',
    f.blur > 0 ? `blur(${f.blur}px)` : '',
  ]
    .filter(Boolean)
    .join(' ');

  const radius =
    im.maskShape === 'circle' || im.maskShape === 'ellipse'
      ? '50%'
      : im.maskShape === 'rounded'
      ? `${12 * zoom}px`
      : `${im.borderRadius * zoom}px`;

  return (
    <div
      className="w-full h-full overflow-hidden"
      style={{
        opacity: effOpacity,
        borderRadius: radius,
        border: im.borderWidth > 0 ? `${im.borderWidth * zoom}px solid ${im.borderColor}` : 'none',
        boxShadow: im.shadow ? '0 8px 20px rgba(0,0,0,0.28)' : undefined,
      }}
    >
      <img
        src={processedUrl}
        alt={im.name}
        draggable={false}
        className="w-full h-full object-fill"
        style={{
          filter: cssFilter,
          transform: `scale(${im.flipH ? -1 : 1}, ${im.flipV ? -1 : 1})`,
        }}
      />
    </div>
  );
};

export const PdfPageCanvas: React.FC<PdfPageCanvasProps> = ({ pageIndex }) => {
  const store = useEditorStore();
  const tab = getActiveTab(store);
  const pageContainerRef = useRef<HTMLDivElement>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement>(null);

  const [drag, setDrag] = useState<DragAction | null>(null);
  const [editingObjId, setEditingObjId] = useState<string | null>(null);
  const editingCreatedAtRef = useRef<number>(0);
  const [loupePos, setLoupePos] = useState<{ x: number; y: number } | null>(null);
  const [sampledBgColors, setSampledBgColors] = useState<Record<string, string>>({});
  const [snapGuide, setSnapGuide] = useState<{ x?: number; y?: number }>({});
  const [renderLoading, setRenderLoading] = useState(false);

  // Debounced zoom for crisp HiDPI Worker re-render (instant GPU CSS scaling while zooming!)
  const [settledZoom, setSettledZoom] = useState(store.zoom);
  useEffect(() => {
    const timer = setTimeout(() => setSettledZoom(store.zoom), 150);
    return () => clearTimeout(timer);
  }, [store.zoom]);

  const pageMeta = tab?.pages[pageIndex];
  const pageW = pageMeta?.width || 595;
  const pageH = pageMeta?.height || 842;
  const [cropRect, setCropRect] = useState({ x: 36, y: 36, w: pageW - 72, h: pageH - 72 });

  useEffect(() => {
    setCropRect({ x: 36, y: 36, w: Math.max(80, pageW - 72), h: Math.max(80, pageH - 72) });
  }, [pageW, pageH, tab?.id, tab?.version]);

  useEffect(() => {
    if (tab && !tab.extractedTexts[pageIndex]) {
      store.ensurePageTextExtracted(pageIndex);
    }
  }, [tab?.id, tab?.version, pageIndex]);

  const hiddenOcgKey = useMemo(() => {
    if (!tab) return '';
    return tab.layers
      .filter((l) => l.isPdfOcg && !l.visible && l.ocgIndex !== undefined)
      .map((l) => l.ocgIndex)
      .join(',');
  }, [tab?.layers]);

  // Off-thread Web Worker rendering (ZERO main-thread jank!)
  useEffect(() => {
    if (!tab || !bgCanvasRef.current) return;
    let cancelled = false;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const renderScale = Math.max(0.8, Math.min(2.6, settledZoom * dpr));
    const hiddenIndices = hiddenOcgKey ? hiddenOcgKey.split(',').map(Number) : [];
    const docKey = getDocWorkerKey(tab);

    setRenderLoading(true);
    void renderPageAsync(docKey, tab.pdfBytes, pageIndex, renderScale, store.colorMode, hiddenIndices)
      .then((bmp) => {
        if (cancelled || !bgCanvasRef.current) return;
        const canvas = bgCanvasRef.current;
        canvas.width = bmp.width;
        canvas.height = bmp.height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.putImageData(new ImageData(new Uint8ClampedArray(bmp.rgba), bmp.width, bmp.height), 0, 0);

          // Sample seamless edge background color behind extracted text blocks
          const blocks = tab.extractedTexts[pageIndex] || [];
          const bgMap: Record<string, string> = {};
          for (const blk of blocks) {
            const sx = Math.max(0, Math.min(bmp.width - 1, Math.round((blk.originalBbox[0] - 2) * renderScale)));
            const sy = Math.max(0, Math.min(bmp.height - 1, Math.round((blk.originalBbox[1] + 2) * renderScale)));
            const idx = (sy * bmp.width + sx) * 4;
            bgMap[blk.id] = `rgb(${bmp.rgba[idx] ?? 255},${bmp.rgba[idx + 1] ?? 255},${bmp.rgba[idx + 2] ?? 255})`;
          }
          setSampledBgColors(bgMap);
        }
        setRenderLoading(false);
      })
      .catch(() => {
        if (!cancelled) setRenderLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [tab?.id, tab?.version, pageIndex, settledZoom, store.colorMode, hiddenOcgKey]);

  if (!tab || !pageMeta) return null;

  const zoom = store.zoom;
  const scaledW = pageW * zoom;
  const scaledH = pageH * zoom;

  const snap = (val: number) =>
    store.snapToGrid ? Math.round(val / store.gridSize) * store.gridSize : Math.round(val * 10) / 10;

  const clientToPdf = (clientX: number, clientY: number) => {
    const rect = pageContainerRef.current!.getBoundingClientRect();
    return {
      x: (clientX - rect.left) / zoom,
      y: (clientY - rect.top) / zoom,
    };
  };

  const layerMap = new Map(tab.layers.map((l) => [l.id, l]));
  const pageObjects = tab.objects
    .filter((o) => {
      if (o.pageIndex !== pageIndex || !o.visible) return false;
      const layer = layerMap.get(o.layerId);
      return layer ? layer.visible : true;
    })
    .sort((a, b) => a.zIndex - b.zIndex);

  const extractedBlocks = tab.extractedTexts[pageIndex] || [];
  const pageSearchMatches = store.searchMatches.filter((m) => m.pageIndex === pageIndex);

  const isInteractiveDrawTool =
    store.activeTool !== 'select' &&
    store.activeTool !== 'hand' &&
    store.activeTool !== 'edit-text' &&
    store.activeTool !== 'loupe';

  const handlePointerDownCanvas = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    store.setCurrentPage(pageIndex);
    const pt = clientToPdf(e.clientX, e.clientY);
    const tool = store.activeTool;

    if (tool === 'select' || tool === 'edit-text') {
      store.selectObjects([]);
      store.selectTextBlock(null, false);
      setEditingObjId(null);
      return;
    }

    if (tool === 'hand' || tool === 'loupe' || tool === 'crop') return;

    if (
      tool === 'draw' ||
      (tool === 'whiteout' && store.toolDefaults.whiteoutMode === 'freehand') ||
      (tool === 'eraser' && store.toolDefaults.eraserSubTool === 'freehand')
    ) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({
        kind: 'draw-freehand',
        points: [{ x: pt.x, y: pt.y, pressure: e.pressure || 0.5 }],
      });
      return;
    }

    if (tool === 'comment') {
      store.addObject({
        id: uid('note'),
        type: 'annotation',
        annotKind: 'sticky',
        pageIndex,
        layerId: tab.activeLayerId,
        x: snap(pt.x),
        y: snap(pt.y),
        width: 165,
        height: 105,
        rotation: 0,
        opacity: 1,
        locked: false,
        visible: true,
        zIndex: tab.objects.length + 1,
        color: '#fef08a',
        text: 'Add note...',
        author: store.toolDefaults.authorName,
        createdAt: new Date().toISOString(),
        status: 'open',
        replies: [],
      });
      store.setActiveTool('select');
      return;
    }

    if (tool === 'stamp') {
      const preset = store.toolDefaults.stampPreset;
      const colorMap: Record<string, string> = {
        APPROVED: '#15803d',
        REJECTED: '#b91c1c',
        DRAFT: '#171717',
        CONFIDENTIAL: '#b91c1c',
        REVIEWED: '#171717',
        FINAL: '#171717',
        COPY: '#525252',
        VOID: '#b91c1c',
        DYNAMIC: '#171717',
      };
      const label =
        preset === 'DYNAMIC'
          ? `${store.toolDefaults.authorName} · ${new Date().toLocaleDateString()}`
          : preset;
      store.addObject({
        id: uid('stmp'),
        type: 'annotation',
        annotKind: 'stamp',
        pageIndex,
        layerId: tab.activeLayerId,
        x: snap(pt.x - 70),
        y: snap(pt.y - 22),
        width: preset === 'DYNAMIC' ? 210 : 145,
        height: 44,
        rotation: -8,
        opacity: 0.9,
        locked: false,
        visible: true,
        zIndex: tab.objects.length + 1,
        color: colorMap[preset] || '#171717',
        text: label,
        author: store.toolDefaults.authorName,
        createdAt: new Date().toISOString(),
        status: 'open',
        replies: [],
        stampPreset: preset,
      });
      store.setActiveTool('select');
      return;
    }

    if (tool === 'table') {
      const rows = 3;
      const cols = 3;
      const cells = Array.from({ length: rows }, (_, r) =>
        Array.from({ length: cols }, (_, c) => ({
          text: r === 0 ? `Header ${c + 1}` : `Cell ${r},${c + 1}`,
          bgColor: r === 0 ? '#f5f5f5' : '#ffffff',
          textColor: '#0a0a0a',
          align: 'left' as const,
          bold: r === 0,
        }))
      );
      store.addObject({
        id: uid('tbl'),
        type: 'table',
        pageIndex,
        layerId: tab.activeLayerId,
        x: snap(pt.x),
        y: snap(pt.y),
        width: 300,
        height: 100,
        rotation: 0,
        opacity: 1,
        locked: false,
        visible: true,
        zIndex: tab.objects.length + 1,
        rows,
        cols,
        cells,
        borderColor: '#404040',
        borderWidth: 1,
        fontSize: 10,
        fontFamily: 'Noto Sans',
      });
      store.setActiveTool('select');
      return;
    }

    if (tool === 'checkmark') {
      e.preventDefault();
      e.stopPropagation();
      triggerHaptic('light');
      store.addObject({
        id: uid('chk'),
        type: 'text',
        subKind: 'single',
        pageIndex,
        layerId: tab.activeLayerId,
        x: snap(pt.x - 9),
        y: snap(pt.y - 10),
        width: 22,
        height: 22,
        rotation: 0,
        opacity: 1,
        locked: false,
        visible: true,
        zIndex: tab.objects.length + 1,
        text: '✓',
        fontFamily: 'Noto Sans',
        fontSize: 16,
        fontWeight: 'bold',
        fontStyle: 'normal',
        color: '#111827',
        backgroundColor: 'transparent',
        borderColor: 'transparent',
        borderWidth: 0,
        borderRadius: 0,
        padding: 0,
        underline: false,
        strikethrough: false,
        superscript: false,
        subscript: false,
        textAlign: 'center',
        lineHeight: 1.1,
        letterSpacing: 0,
        direction: 'ltr',
        autoFit: false,
      });
      return;
    }

    if (tool === 'add-text') {
      e.preventDefault();
      e.stopPropagation();
      const id = uid('txt');
      editingCreatedAtRef.current = Date.now();
      const isComb = store.toolDefaults.textSubTool === 'comb';
      store.addObject({
        id,
        type: 'text',
        subKind: store.toolDefaults.textSubTool,
        pageIndex,
        layerId: tab.activeLayerId,
        x: snap(pt.x),
        y: snap(pt.y),
        width: isComb ? 176 : 170,
        height: isComb ? 24 : 28,
        rotation: 0,
        opacity: 1,
        locked: false,
        visible: true,
        zIndex: tab.objects.length + 1,
        text: '',
        fontFamily: isComb ? 'Noto Sans Mono' : store.toolDefaults.fontFamily,
        fontSize: store.toolDefaults.fontSize,
        fontWeight: store.toolDefaults.fontWeight,
        fontStyle: store.toolDefaults.fontStyle,
        color: store.toolDefaults.textColor,
        backgroundColor: store.toolDefaults.textBgColor,
        borderColor: store.toolDefaults.textSubTool === 'callout' ? '#171717' : isComb ? '#737373' : 'transparent',
        borderWidth: store.toolDefaults.textSubTool === 'callout' ? 1.5 : isComb ? 0.8 : 0,
        borderRadius: isComb ? 2 : 4,
        padding: isComb ? 0 : 2,
        underline: false,
        strikethrough: false,
        superscript: false,
        subscript: false,
        textAlign: 'left',
        lineHeight: 1.25,
        letterSpacing: 0,
        direction: 'ltr',
        autoFit: false,
        combCells: isComb ? 8 : undefined,
      });
      setEditingObjId(id);
      return;
    }

    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({
      kind: 'create-box',
      startX: snap(pt.x),
      startY: snap(pt.y),
      currX: snap(pt.x),
      currY: snap(pt.y),
    });
  };

  const handlePointerMoveCanvas = (e: React.PointerEvent<HTMLDivElement>) => {
    const pt = clientToPdf(e.clientX, e.clientY);

    if (store.activeTool === 'loupe') {
      setLoupePos(pt);
    } else if (loupePos) {
      setLoupePos(null);
    }

    if (!drag) return;

    if (drag.kind === 'move-obj') {
      let nx = snap(drag.origX + (pt.x - drag.startX));
      let ny = snap(drag.origY + (pt.y - drag.startY));
      const obj = pageObjects.find((o) => o.id === drag.id);
      const guides: { x?: number; y?: number } = {};
      if (obj && store.snapToObjects) {
        const objMidX = nx + obj.width / 2;
        const objMidY = ny + obj.height / 2;
        if (Math.abs(objMidX - pageW / 2) < 6) {
          nx = pageW / 2 - obj.width / 2;
          guides.x = pageW / 2;
          if (snapGuide.x === undefined) triggerHaptic('tick');
        }
        if (Math.abs(objMidY - pageH / 2) < 6) {
          ny = pageH / 2 - obj.height / 2;
          guides.y = pageH / 2;
          if (snapGuide.y === undefined) triggerHaptic('tick');
        }
      }
      setSnapGuide(guides);
      setDrag({ ...drag, currX: nx, currY: ny });
    } else if (drag.kind === 'resize-obj') {
      const dx = pt.x - drag.startX;
      const dy = pt.y - drag.startY;
      let nx = drag.origX;
      let ny = drag.origY;
      let nw = drag.origW;
      let nh = drag.origH;
      if (drag.handle.includes('e')) nw = Math.max(14, drag.origW + dx);
      if (drag.handle.includes('s')) nh = Math.max(14, drag.origH + dy);
      if (drag.handle.includes('w')) {
        nw = Math.max(14, drag.origW - dx);
        nx = drag.origX + (drag.origW - nw);
      }
      if (drag.handle.includes('n')) {
        nh = Math.max(14, drag.origH - dy);
        ny = drag.origY + (drag.origH - nh);
      }
      setDrag({ ...drag, x: snap(nx), y: snap(ny), w: snap(nw), h: snap(nh) });
    } else if (drag.kind === 'rotate-obj') {
      let deg = (Math.atan2(pt.y - drag.cy, pt.x - drag.cx) * 180) / Math.PI + 90;
      for (const snapDeg of [0, 45, 90, 135, 180, -45, -90, -135, -180]) {
        if (Math.abs(deg - snapDeg) < 4) {
          if (Math.round(drag.angle) !== snapDeg) triggerHaptic('tick');
          deg = snapDeg;
          break;
        }
      }
      setDrag({ ...drag, angle: Math.round(deg) });
    } else if (drag.kind === 'move-etext') {
      setDrag({
        ...drag,
        currX: snap(drag.origX + (pt.x - drag.startX)),
        currY: snap(drag.origY + (pt.y - drag.startY)),
      });
    } else if (drag.kind === 'resize-etext') {
      setDrag({
        ...drag,
        w: Math.max(24, snap(drag.origW + (pt.x - drag.startX))),
        h: Math.max(12, snap(drag.origH + (pt.y - drag.startY))),
      });
    } else if (drag.kind === 'create-box') {
      setDrag({ ...drag, currX: snap(pt.x), currY: snap(pt.y) });
    } else if (drag.kind === 'draw-freehand') {
      setDrag({
        ...drag,
        points: [...drag.points, { x: pt.x, y: pt.y, pressure: e.pressure || 0.5 }],
      });
    } else if (drag.kind === 'crop-drag') {
      const dx = pt.x - drag.startX;
      const dy = pt.y - drag.startY;
      let { x, y, w, h } = drag.orig;
      if (drag.handle === 'move') {
        x = Math.max(0, Math.min(pageW - w, x + dx));
        y = Math.max(0, Math.min(pageH - h, y + dy));
      } else {
        if (drag.handle.includes('e')) w = Math.max(40, Math.min(pageW - x, w + dx));
        if (drag.handle.includes('s')) h = Math.max(40, Math.min(pageH - y, h + dy));
        if (drag.handle.includes('w')) {
          const nw = Math.max(40, w - dx);
          x = Math.max(0, x + (w - nw));
          w = nw;
        }
        if (drag.handle.includes('n')) {
          const nh = Math.max(40, h - dy);
          y = Math.max(0, y + (h - nh));
          h = nh;
        }
      }
      setCropRect({ x, y, w, h });
    }
  };

  const handlePointerUpCanvas = () => {
    setSnapGuide({});
    if (!drag) return;

    if (drag.kind === 'move-obj') {
      if (drag.currX !== drag.origX || drag.currY !== drag.origY) {
        store.updateObject(drag.id, { x: drag.currX, y: drag.currY }, true);
      }
      setDrag(null);
      return;
    }
    if (drag.kind === 'resize-obj') {
      store.updateObject(drag.id, { x: drag.x, y: drag.y, width: drag.w, height: drag.h }, true);
      setDrag(null);
      return;
    }
    if (drag.kind === 'rotate-obj') {
      store.updateObject(drag.id, { rotation: drag.angle }, true);
      setDrag(null);
      return;
    }
    if (drag.kind === 'move-etext') {
      if (drag.currX !== drag.origX || drag.currY !== drag.origY) {
        store.updateExtractedTextBlock(pageIndex, drag.id, { x: drag.currX, y: drag.currY }, true);
      }
      setDrag(null);
      return;
    }
    if (drag.kind === 'resize-etext') {
      store.updateExtractedTextBlock(pageIndex, drag.id, { width: drag.w, height: drag.h }, true);
      setDrag(null);
      return;
    }
    if (drag.kind === 'crop-drag') {
      setDrag(null);
      return;
    }

    if (drag.kind === 'draw-freehand') {
      const pts = drag.points;
      setDrag(null);
      if (pts.length < 2) return;
      const xs = pts.map((p) => p.x);
      const ys = pts.map((p) => p.y);
      const minX = Math.min(...xs);
      const minY = Math.min(...ys);
      const w = Math.max(8, Math.max(...xs) - minX);
      const h = Math.max(8, Math.max(...ys) - minY);

      if (store.activeTool === 'whiteout' || store.activeTool === 'eraser') {
        store.addObject({
          id: uid('wo'),
          type: 'whiteout',
          mode: 'freehand',
          pageIndex,
          layerId: tab.activeLayerId,
          x: minX,
          y: minY,
          width: w,
          height: h,
          rotation: 0,
          opacity: store.toolDefaults.whiteoutOpacity,
          locked: false,
          visible: true,
          zIndex: tab.objects.length + 1,
          fillColor: store.toolDefaults.whiteoutColor,
          borderColor: 'transparent',
          borderWidth: store.toolDefaults.brushSize * 3,
          points: pts,
        });
      } else {
        const sub = store.toolDefaults.drawSubTool;
        store.addObject({
          id: uid('draw'),
          type: 'drawing',
          subTool: sub,
          pageIndex,
          layerId: tab.activeLayerId,
          x: minX,
          y: minY,
          width: w,
          height: h,
          rotation: 0,
          opacity: sub === 'highlighter' ? 0.35 : store.toolDefaults.brushOpacity,
          locked: false,
          visible: true,
          zIndex: tab.objects.length + 1,
          points: pts,
          strokeColor: sub === 'highlighter' ? '#fde047' : store.toolDefaults.brushColor,
          strokeWidth:
            sub === 'highlighter'
              ? Math.max(12, store.toolDefaults.brushSize * 3)
              : store.toolDefaults.brushSize,
          smooth: true,
        });
      }
      return;
    }

    if (drag.kind === 'create-box') {
      const x = Math.min(drag.startX, drag.currX);
      const y = Math.min(drag.startY, drag.currY);
      const w = Math.max(16, Math.abs(drag.currX - drag.startX));
      const h = Math.max(12, Math.abs(drag.currY - drag.startY));
      const tool = store.activeTool;
      const d = store.toolDefaults;
      const { startX, startY, currX, currY } = drag;
      setDrag(null);

      if (tool === 'measure') {
        store.addObject({
          id: uid('msr'),
          type: 'measurement',
          pageIndex,
          layerId: tab.activeLayerId,
          x,
          y,
          width: w,
          height: h,
          rotation: 0,
          opacity: 1,
          locked: false,
          visible: true,
          zIndex: tab.objects.length + 1,
          x1: startX,
          y1: startY,
          x2: currX,
          y2: currY,
          unit: d.measureUnit,
          color: '#171717',
        });
        return;
      }

      if (tool === 'shape') {
        const sizeW = d.shapeKind === 'square' || d.shapeKind === 'circle' ? Math.max(w, h) : w;
        const sizeH = d.shapeKind === 'square' || d.shapeKind === 'circle' ? Math.max(w, h) : h;
        store.addObject({
          id: uid('shp'),
          type: 'shape',
          shapeKind: d.shapeKind,
          pageIndex,
          layerId: tab.activeLayerId,
          x,
          y,
          width: Math.max(24, sizeW),
          height: Math.max(20, sizeH),
          rotation: 0,
          opacity: 1,
          locked: false,
          visible: true,
          zIndex: tab.objects.length + 1,
          strokeColor: d.strokeColor,
          strokeWidth: d.strokeWidth,
          strokeOpacity: 1,
          strokeStyle: d.strokeStyle,
          lineCap: 'round',
          lineJoin: 'round',
          fillColor: isShapeLineOnly(d.shapeKind) ? 'transparent' : d.fillColor,
          fillOpacity: d.fillOpacity,
          cornerRadius: d.shapeKind === 'rounded-rect' ? 12 : 0,
          shadow: false,
          shadowColor: '#00000033',
          shadowBlur: 6,
        });
        return;
      }

      if (tool === 'whiteout') {
        store.addObject({
          id: uid('wo'),
          type: 'whiteout',
          mode: d.whiteoutMode === 'circle' ? 'circle' : 'rect',
          pageIndex,
          layerId: tab.activeLayerId,
          x,
          y,
          width: w,
          height: h,
          rotation: 0,
          opacity: d.whiteoutOpacity,
          locked: false,
          visible: true,
          zIndex: tab.objects.length + 1,
          fillColor: d.whiteoutColor,
          borderColor: 'transparent',
          borderWidth: 0,
        });
        return;
      }

      if (tool === 'eraser') {
        let removed = 0;
        for (const o of pageObjects) {
          if (o.locked) continue;
          const hit = !(o.x + o.width < x || o.x > x + w || o.y + o.height < y || o.y > y + h);
          if (hit) {
            store.deleteObjectById(o.id);
            removed++;
          }
        }
        for (const blk of extractedBlocks) {
          if (blk.deleted) continue;
          const hit = !(blk.x + blk.width < x || blk.x > x + w || blk.y + blk.height < y || blk.y > y + h);
          if (hit) {
            store.deleteExtractedTextBlock(pageIndex, blk.id);
            removed++;
          }
        }
        if (removed > 0) store.setToast(`Erased ${removed} element(s)`, 'info');
        return;
      }

      if (tool === 'redact') {
        store.addObject({
          id: uid('red'),
          type: 'redaction',
          pageIndex,
          layerId: tab.activeLayerId,
          x,
          y,
          width: w,
          height: h,
          rotation: 0,
          opacity: 1,
          locked: false,
          visible: true,
          zIndex: tab.objects.length + 1,
          fillColor: d.redactionColor,
          overlayText: d.redactionReason,
          reason: d.redactionReason,
          author: d.authorName,
          createdAt: new Date().toISOString(),
          applied: false,
          targetSnippet: 'Manual Redaction Zone',
        });
        store.setToast('Marked for redaction — Apply to permanently destroy', 'warning');
        return;
      }

      if (tool === 'highlight' || tool === 'underline' || tool === 'squiggly' || tool === 'strikethrough') {
        store.addObject({
          id: uid('ann'),
          type: 'annotation',
          annotKind: tool,
          pageIndex,
          layerId: tab.activeLayerId,
          x,
          y,
          width: w,
          height: Math.max(12, h),
          rotation: 0,
          opacity: tool === 'highlight' ? 0.35 : 0.95,
          locked: false,
          visible: true,
          zIndex: tab.objects.length + 1,
          color: tool === 'highlight' ? '#fde047' : tool === 'strikethrough' ? '#dc2626' : '#171717',
          text: '',
          author: d.authorName,
          createdAt: new Date().toISOString(),
          status: 'open',
          replies: [],
        });
        return;
      }

      if (tool === 'link') {
        const target = window.prompt('Enter URL (https://...), email, or target page number:', 'https://');
        if (!target) return;
        const isPage = /^\d+$/.test(target.trim());
        const isEmail = target.includes('@') && !target.includes('://');
        store.addObject({
          id: uid('lnk'),
          type: 'link',
          pageIndex,
          layerId: tab.activeLayerId,
          x,
          y,
          width: Math.max(40, w),
          height: Math.max(18, h),
          rotation: 0,
          opacity: 1,
          locked: false,
          visible: true,
          zIndex: tab.objects.length + 1,
          linkKind: isPage ? 'page' : isEmail ? 'email' : 'url',
          target: target.trim(),
          openInNewTab: true,
          borderColor: '#525252',
          highlightOnHover: true,
        });
        store.setActiveTool('select');
        return;
      }

      if (tool === 'form') {
        const fk = d.formFieldKind;
        const defW = fk === 'checkbox' || fk === 'radio' ? 18 : Math.max(120, w);
        const defH = fk === 'checkbox' || fk === 'radio' ? 18 : fk === 'multiline' ? Math.max(64, h) : Math.max(24, h);
        store.addObject({
          id: uid('fld'),
          type: 'form-field',
          fieldKind: fk,
          pageIndex,
          layerId: tab.activeLayerId,
          x,
          y,
          width: defW,
          height: defH,
          rotation: 0,
          opacity: 1,
          locked: false,
          visible: true,
          zIndex: tab.objects.length + 1,
          name: `${fk}_${tab.objects.length + 1}`,
          label: fk === 'button' ? 'Submit' : `${fk.toUpperCase()}`,
          value: '',
          defaultValue: '',
          checked: false,
          options: fk === 'dropdown' || fk === 'listbox' ? ['Option 1', 'Option 2', 'Option 3'] : undefined,
          groupName: fk === 'radio' ? 'radio_group_1' : undefined,
          required: false,
          readOnly: false,
          fontSize: 10,
          fontFamily: 'Noto Sans',
          textColor: '#0a0a0a',
          borderColor: '#404040',
          backgroundColor: '#fafafa',
          tabOrder: tab.objects.length + 1,
          dateFormat: fk === 'date' ? 'YYYY-MM-DD' : undefined,
          buttonAction: fk === 'button' ? 'submit' : undefined,
        });
        store.setActiveTool('select');
      }
    }
  };

  const renderObjectBody = (obj: CanvasObject, effW: number, effH: number) => {
    const layerOp = layerMap.get(obj.layerId)?.opacity ?? 1;
    const effOpacity = obj.opacity * layerOp;

    switch (obj.type) {
      case 'text': {
        const o = obj as NewTextObject;
        const isEditing = editingObjId === o.id;
        return (
          <div
            onDoubleClick={(e) => {
              e.stopPropagation();
              setEditingObjId(o.id);
            }}
            style={{
              width: '100%',
              height: '100%',
              opacity: effOpacity,
              backgroundColor: o.backgroundColor === 'transparent' ? 'transparent' : o.backgroundColor,
              border: o.borderWidth > 0 ? `${o.borderWidth * zoom}px solid ${o.borderColor}` : 'none',
              borderRadius: `${o.borderRadius * zoom}px`,
              padding: `${o.padding * zoom}px`,
              fontFamily: `'${o.fontFamily}', 'Noto Sans Devanagari', sans-serif`,
              fontSize: `${o.fontSize * zoom}px`,
              fontWeight: o.fontWeight,
              fontStyle: o.fontStyle,
              color: o.color,
              textAlign: o.textAlign,
              lineHeight: o.lineHeight,
              letterSpacing: `${o.letterSpacing * zoom}px`,
              textDecoration: [o.underline ? 'underline' : '', o.strikethrough ? 'line-through' : '']
                .filter(Boolean)
                .join(' '),
              direction: o.direction,
              writingMode: o.subKind === 'vertical' ? 'vertical-rl' : 'horizontal-tb',
              overflow: 'hidden',
              whiteSpace: 'pre-wrap',
            }}
          >
            {isEditing ? (
              <textarea
                autoFocus
                ref={(el) => {
                  if (el && document.activeElement !== el) {
                    requestAnimationFrame(() => el.focus());
                  }
                }}
                placeholder="Type here..."
                value={o.text}
                onChange={(e) => store.updateObject(o.id, { text: e.target.value }, false)}
                onBlur={() => {
                  if (Date.now() - editingCreatedAtRef.current < 260) return;
                  setEditingObjId(null);
                  if (!o.text.trim()) store.deleteObjectById(o.id);
                  else store.pushHistorySnapshot();
                }}
                onPointerDown={(e) => e.stopPropagation()}
                className="w-full h-full bg-transparent outline-none resize-none placeholder:text-neutral-400"
                style={{ font: 'inherit', color: 'inherit', textAlign: 'inherit' }}
              />
            ) : o.subKind === 'comb' ? (
              <div className="w-full h-full flex items-center">
                {Array.from({ length: Math.max(2, o.combCells || 8) }).map((_, ci) => {
                  const ch = Array.from(o.text.replace(/\r?\n/g, ''))[ci] || '';
                  return (
                    <div
                      key={ci}
                      className="flex-1 h-full flex items-center justify-center border-r last:border-r-0 border-neutral-400/70"
                    >
                      {ch}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div>
                {o.subKind === 'bullet'
                  ? o.text.split('\n').map((l, i) => <div key={i}>• {l}</div>)
                  : o.subKind === 'numbered'
                  ? o.text.split('\n').map((l, i) => <div key={i}>{i + 1}. {l}</div>)
                  : o.text}
              </div>
            )}
          </div>
        );
      }

      case 'shape': {
        const s = obj as ShapeObject;
        const path = buildShapeSvgPath(s.shapeKind, effW, effH, s.cornerRadius, s.points);
        const lineOnly = isShapeLineOnly(s.shapeKind);
        const dash =
          s.strokeStyle === 'dashed'
            ? `${s.strokeWidth * 3.5} ${s.strokeWidth * 2}`
            : s.strokeStyle === 'dotted'
            ? `${s.strokeWidth} ${s.strokeWidth * 2}`
            : undefined;
        const gradId = `grad-${s.id}`;
        return (
          <div className="w-full h-full relative" style={{ opacity: effOpacity }}>
            <svg
              viewBox={`0 0 ${effW} ${effH}`}
              className="w-full h-full overflow-visible"
              style={{ filter: s.shadow ? `drop-shadow(0 3px ${s.shadowBlur}px ${s.shadowColor})` : undefined }}
            >
              {s.gradientTo && (
                <defs>
                  <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor={s.fillColor} stopOpacity={s.fillOpacity} />
                    <stop offset="100%" stopColor={s.gradientTo} stopOpacity={s.fillOpacity} />
                  </linearGradient>
                </defs>
              )}
              <path
                d={path}
                fill={
                  lineOnly || s.fillColor === 'transparent'
                    ? 'none'
                    : s.gradientTo
                    ? `url(#${gradId})`
                    : s.fillColor
                }
                fillOpacity={s.gradientTo ? 1 : s.fillOpacity}
                stroke={s.strokeWidth > 0 ? s.strokeColor : 'none'}
                strokeWidth={s.strokeWidth}
                strokeOpacity={s.strokeOpacity}
                strokeDasharray={dash}
                strokeLinecap={s.lineCap}
                strokeLinejoin={s.lineJoin}
              />
            </svg>
            {s.label && (
              <div
                className="absolute inset-0 flex items-center justify-center text-center pointer-events-none px-1"
                style={{ fontSize: `${11 * zoom}px`, color: '#0a0a0a' }}
              >
                {s.label}
              </div>
            )}
          </div>
        );
      }

      case 'drawing': {
        const d = obj as DrawingObject;
        const rel = d.points.map((p) => ({ x: p.x - d.x, y: p.y - d.y }));
        return (
          <svg viewBox={`0 0 ${Math.max(1, d.width)} ${Math.max(1, d.height)}`} className="w-full h-full overflow-visible" style={{ opacity: effOpacity }}>
            <path d={buildSmoothFreehandPath(rel, d.smooth)} fill="none" stroke={d.strokeColor} strokeWidth={d.strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        );
      }

      case 'whiteout': {
        const w = obj as WhiteoutObject;
        if (w.mode === 'freehand' && w.points) {
          const rel = w.points.map((p) => ({ x: p.x - w.x, y: p.y - w.y }));
          return (
            <svg viewBox={`0 0 ${Math.max(1, w.width)} ${Math.max(1, w.height)}`} className="w-full h-full overflow-visible" style={{ opacity: effOpacity }}>
              <path d={buildSmoothFreehandPath(rel, true)} fill="none" stroke={w.fillColor} strokeWidth={Math.max(10, w.borderWidth || 14)} strokeLinecap="round" />
            </svg>
          );
        }
        return (
          <div
            className="w-full h-full"
            style={{
              backgroundColor: w.fillColor,
              opacity: effOpacity,
              borderRadius: w.mode === 'circle' ? '9999px' : '0px',
              border: w.borderWidth > 0 ? `${w.borderWidth * zoom}px solid ${w.borderColor}` : 'none',
            }}
          />
        );
      }

      case 'redaction': {
        const r = obj as RedactionObject;
        return (
          <div
            className="w-full h-full flex items-center justify-center overflow-hidden font-semibold tracking-wider"
            style={{
              backgroundColor: r.applied ? r.fillColor : 'rgba(220, 38, 38, 0.2)',
              border: r.applied ? 'none' : `${Math.max(1.5, 1.5 * zoom)}px dashed #dc2626`,
              color: r.applied ? '#ffffff' : '#991b1b',
              fontSize: `${Math.max(8, Math.min(11, effH * 0.48)) * zoom}px`,
            }}
          >
            <span className="truncate px-1">{r.overlayText || r.reason || 'REDACT'}</span>
          </div>
        );
      }

      case 'image':
        return <ProcessedImagePreview im={obj as ImageObject} zoom={zoom} effOpacity={effOpacity} />;

      case 'signature': {
        const sig = obj as SignatureObject;
        return (
          <div className="w-full h-full flex flex-col justify-between" style={{ opacity: effOpacity }}>
            <img src={sig.src} alt="Signature" draggable={false} className="w-full flex-1 object-contain min-h-0" />
            {sig.showMetadataStamp && (
              <div className="text-neutral-600 truncate leading-tight border-t border-neutral-400/50 pt-0.5 font-mono" style={{ fontSize: `${6.8 * zoom}px` }}>
                {sig.signerName} · {sig.signedAt.slice(0, 10)}
                {sig.certificateFingerprint ? ` · SHA256:${sig.certificateFingerprint.slice(0, 8)}` : ''}
              </div>
            )}
          </div>
        );
      }

      case 'annotation': {
        const ann = obj as AnnotationObject;
        if (ann.annotKind === 'highlight') return <div className="w-full h-full" style={{ backgroundColor: ann.color, opacity: effOpacity }} />;
        if (ann.annotKind === 'underline') return <div className="w-full h-full border-b-2" style={{ borderColor: ann.color, opacity: effOpacity }} />;
        if (ann.annotKind === 'strikethrough') {
          return <div className="w-full h-full flex items-center"><div className="w-full h-0.5" style={{ backgroundColor: ann.color, opacity: effOpacity }} /></div>;
        }
        if (ann.annotKind === 'squiggly') return <div className="w-full h-full" style={{ borderBottom: `2px wavy ${ann.color}`, opacity: effOpacity }} />;
        if (ann.annotKind === 'stamp') {
          return (
            <div
              className="w-full h-full flex items-center justify-center font-bold uppercase tracking-widest rounded"
              style={{
                border: `${2 * zoom}px solid ${ann.color}`,
                color: ann.color,
                backgroundColor: `${ann.color}14`,
                fontSize: `${Math.max(10, Math.min(18, effH * 0.42)) * zoom}px`,
                opacity: effOpacity,
              }}
            >
              {ann.text}
            </div>
          );
        }
        return (
          <div className="w-full h-full rounded shadow-md p-1.5 flex flex-col text-neutral-900 overflow-hidden" style={{ backgroundColor: ann.color, opacity: effOpacity, fontSize: `${9.5 * zoom}px` }}>
            <div className="font-semibold text-[0.85em] border-b border-black/15 pb-0.5 mb-0.5 flex justify-between">
              <span className="truncate">{ann.author}</span>
              <span className="opacity-60">{ann.status}</span>
            </div>
            <textarea
              value={ann.text}
              onChange={(e) => store.updateObject(ann.id, { text: e.target.value }, false)}
              onBlur={() => store.pushHistorySnapshot()}
              onPointerDown={(e) => e.stopPropagation()}
              className="w-full flex-1 bg-transparent resize-none outline-none leading-snug"
              style={{ fontSize: 'inherit' }}
            />
          </div>
        );
      }

      case 'form-field': {
        const fld = obj as FormFieldObject;
        return (
          <div
            className="w-full h-full flex items-center px-1 rounded"
            style={{
              backgroundColor: fld.backgroundColor,
              border: `1px solid ${fld.borderColor}`,
              color: fld.textColor,
              fontSize: `${fld.fontSize * zoom}px`,
            }}
            onPointerDown={(e) => {
              if (store.activeTool !== 'select') e.stopPropagation();
            }}
          >
            {fld.fieldKind === 'checkbox' ? (
              <input type="checkbox" checked={Boolean(fld.checked)} onChange={(e) => store.updateObject(fld.id, { checked: e.target.checked })} className="w-full h-full accent-neutral-950 cursor-pointer" />
            ) : fld.fieldKind === 'radio' ? (
              <input type="radio" checked={Boolean(fld.checked)} onChange={() => store.updateObject(fld.id, { checked: !fld.checked })} className="w-full h-full accent-neutral-950 cursor-pointer" />
            ) : fld.fieldKind === 'dropdown' ? (
              <select value={fld.value} onChange={(e) => store.updateObject(fld.id, { value: e.target.value })} className="w-full h-full bg-transparent outline-none">
                {(fld.options || ['Option 1']).map((op) => <option key={op} value={op}>{op}</option>)}
              </select>
            ) : fld.fieldKind === 'button' ? (
              <div className="w-full text-center font-medium">{fld.label}</div>
            ) : fld.fieldKind === 'multiline' ? (
              <textarea value={fld.value} placeholder={fld.label} readOnly={fld.readOnly} onChange={(e) => store.updateObject(fld.id, { value: e.target.value }, false)} className="w-full h-full bg-transparent outline-none resize-none" />
            ) : (
              <input type={fld.fieldKind === 'date' ? 'date' : 'text'} value={fld.value} placeholder={fld.label} readOnly={fld.readOnly} maxLength={fld.maxLength} onChange={(e) => store.updateObject(fld.id, { value: e.target.value }, false)} className="w-full h-full bg-transparent outline-none" />
            )}
          </div>
        );
      }

      case 'table': {
        const tbl = obj as TableObject;
        return (
          <table className="w-full h-full border-collapse table-fixed" style={{ opacity: effOpacity, fontSize: `${tbl.fontSize * zoom}px` }}>
            <tbody>
              {tbl.cells.map((row, rIdx) => (
                <tr key={rIdx}>
                  {row.map((cell, cIdx) => (
                    <td
                      key={cIdx}
                      style={{
                        backgroundColor: cell.bgColor,
                        color: cell.textColor,
                        border: `${tbl.borderWidth}px solid ${tbl.borderColor}`,
                        fontWeight: cell.bold ? 700 : 400,
                        textAlign: cell.align,
                        padding: `${2 * zoom}px`,
                      }}
                    >
                      <input
                        value={cell.text}
                        onPointerDown={(e) => e.stopPropagation()}
                        onChange={(e) => {
                          const nextCells = tbl.cells.map((r, ri) =>
                            r.map((c, ci) => (ri === rIdx && ci === cIdx ? { ...c, text: e.target.value } : c))
                          );
                          store.updateObject(tbl.id, { cells: nextCells }, false);
                        }}
                        onBlur={() => store.pushHistorySnapshot()}
                        className="w-full bg-transparent outline-none"
                        style={{ fontWeight: 'inherit', textAlign: 'inherit', color: 'inherit' }}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        );
      }

      case 'link': {
        const lnk = obj as LinkObject;
        return (
          <div
            onDoubleClick={() => {
              if (lnk.linkKind === 'page') store.setCurrentPage((parseInt(lnk.target, 10) || 1) - 1);
              else window.open(lnk.linkKind === 'email' ? `mailto:${lnk.target}` : lnk.target, '_blank');
            }}
            className="w-full h-full rounded border border-dashed border-neutral-600 bg-neutral-500/10 flex items-center justify-center text-neutral-800 font-medium truncate px-1"
            style={{ fontSize: `${9 * zoom}px` }}
            title={`Link -> ${lnk.target}`}
          >
            ↗ {lnk.target}
          </div>
        );
      }

      case 'measurement': {
        const m = obj as MeasurementObject;
        const dist = Math.hypot(m.x2 - m.x1, m.y2 - m.y1);
        const rx1 = m.x1 - m.x;
        const ry1 = m.y1 - m.y;
        const rx2 = m.x2 - m.x;
        const ry2 = m.y2 - m.y;
        return (
          <svg viewBox={`0 0 ${Math.max(1, m.width)} ${Math.max(1, m.height)}`} className="w-full h-full overflow-visible">
            <line x1={rx1} y1={ry1} x2={rx2} y2={ry2} stroke={m.color} strokeWidth={1.6} />
            <circle cx={rx1} cy={ry1} r={2.8} fill={m.color} />
            <circle cx={rx2} cy={ry2} r={2.8} fill={m.color} />
            <text x={(rx1 + rx2) / 2 + 4} y={(ry1 + ry2) / 2 - 4} fill={m.color} fontSize={10} fontWeight="bold">
              {formatMeasurement(dist, m.unit)}
            </text>
          </svg>
        );
      }
    }
  };

  const applyInteractiveCrop = async (scope: 'current' | 'all') => {
    const indices = scope === 'current' ? [pageIndex] : tab.pages.map((p) => p.index);
    const out = await cropPagesInPdf(tab.pdfBytes, indices, {
      x: cropRect.x,
      y: cropRect.y,
      width: cropRect.w,
      height: cropRect.h,
    });
    store.replaceActivePdfBytes(out, true, true);
    store.setActiveTool('select');
    store.setToast(`Cropped ${indices.length} page(s)`, 'success');
  };

  const handleAutoTrim = async () => {
    const out = await autoTrimWhiteMargins(tab.pdfBytes, [pageIndex]);
    store.replaceActivePdfBytes(out, true, true);
    store.setActiveTool('select');
    store.setToast('Auto-trimmed white margins', 'success');
  };

  const cursorClass =
    store.activeTool === 'hand'
      ? 'cursor-grab'
      : store.activeTool === 'select'
      ? 'cursor-default'
      : store.activeTool === 'edit-text'
      ? 'cursor-text'
      : 'cursor-crosshair';

  return (
    <div className="relative inline-block shadow-[0_8px_36px_rgba(0,0,0,0.14)] dark:shadow-[0_8px_40px_rgba(0,0,0,0.75)] ring-1 ring-neutral-200 dark:ring-neutral-800 bg-white my-2">
      {/* Subtle Minimal Page Header */}
      <div className="absolute -top-5 left-0 text-[10px] font-mono text-neutral-500 flex items-center gap-2 whitespace-nowrap">
        <span>Page {pageMeta.label}</span>
        {store.activeTool === 'edit-text' && (
          <span className="px-1.5 py-0.5 rounded bg-neutral-900 dark:bg-white text-white dark:text-black text-[9px] font-sans font-medium">
            Tap any text to edit
          </span>
        )}
        {renderLoading && <span className="opacity-50">· rendering…</span>}
      </div>

      {/* Main Interactive Page Canvas */}
      <div
        ref={pageContainerRef}
        onPointerDown={handlePointerDownCanvas}
        onPointerMove={handlePointerMoveCanvas}
        onPointerUp={handlePointerUpCanvas}
        style={{
          width: scaledW,
          height: scaledH,
          touchAction: isInteractiveDrawTool || drag ? 'none' : 'pan-x pan-y',
        }}
        className={`relative overflow-hidden ${cursorClass}`}
      >
        {/* Layer 1: Off-Thread Worker Rendered Canvas (GPU CSS-scaled smoothly during zoom!) */}
        <canvas
          ref={bgCanvasRef}
          style={{ width: scaledW, height: scaledH }}
          className="block pointer-events-none select-none"
        />

        {/* Grid Overlay */}
        {store.showGrid && (
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              backgroundImage:
                'linear-gradient(to right, rgba(0,0,0,0.12) 1px, transparent 1px), linear-gradient(to bottom, rgba(0,0,0,0.12) 1px, transparent 1px)',
              backgroundSize: `${store.gridSize * zoom}px ${store.gridSize * zoom}px`,
            }}
          />
        )}

        {/* Smart Center Alignment Snap Guides */}
        {snapGuide.x !== undefined && (
          <div
            className="absolute top-0 bottom-0 w-px bg-neutral-950/60 pointer-events-none z-50"
            style={{ left: snapGuide.x * zoom }}
          />
        )}
        {snapGuide.y !== undefined && (
          <div
            className="absolute left-0 right-0 h-px bg-neutral-950/60 pointer-events-none z-50"
            style={{ top: snapGuide.y * zoom }}
          />
        )}

        {/* Search Match Highlights */}
        {pageSearchMatches.map((m) => (
          <div
            key={m.id}
            className="absolute pointer-events-none bg-neutral-950/15 border border-neutral-900 rounded-xs"
            style={{
              left: m.bbox[0] * zoom,
              top: m.bbox[1] * zoom,
              width: m.bbox[2] * zoom,
              height: m.bbox[3] * zoom,
            }}
          />
        ))}

        {/* Layer 2: TRUE EXISTING PDF TEXT EDITING LAYER */}
        {extractedBlocks.map((blk: ExtractedTextBlock) => {
          const isSelected = store.selectedTextBlockId === blk.id;
          const isEditing = store.editingTextBlockId === blk.id;
          const showInteractive =
            store.activeTool === 'edit-text' ||
            store.activeTool === 'eraser' ||
            store.activeTool === 'redact' ||
            blk.modified ||
            blk.deleted;
          if (!showInteractive) return null;

          const bgPatch = sampledBgColors[blk.id] || '#ffffff';
          const effX = drag?.kind === 'move-etext' && drag.id === blk.id ? drag.currX : blk.x;
          const effY = drag?.kind === 'move-etext' && drag.id === blk.id ? drag.currY : blk.y;
          const effW = drag?.kind === 'resize-etext' && drag.id === blk.id ? drag.w : blk.width;
          const effH = drag?.kind === 'resize-etext' && drag.id === blk.id ? drag.h : blk.height;

          return (
            <React.Fragment key={blk.id}>
              {(blk.modified || blk.deleted) && (
                <div
                  className="absolute pointer-events-none"
                  style={{
                    left: (blk.originalBbox[0] - 1.5) * zoom,
                    top: (blk.originalBbox[1] - 1) * zoom,
                    width: (blk.originalBbox[2] + 3) * zoom,
                    height: (blk.originalBbox[3] + 2) * zoom,
                    backgroundColor: bgPatch,
                  }}
                />
              )}

              {!blk.deleted && (
                <div
                  data-etext-id={blk.id}
                  data-etext-text={blk.originalText.trim()}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    if (store.activeTool === 'eraser') {
                      store.deleteExtractedTextBlock(pageIndex, blk.id);
                      store.setToast('Deleted text line', 'info');
                      return;
                    }
                    if (store.activeTool === 'redact') {
                      store.addObject({
                        id: uid('red'),
                        type: 'redaction',
                        pageIndex,
                        layerId: tab.activeLayerId,
                        x: blk.x - 1,
                        y: blk.y - 1,
                        width: blk.width + 2,
                        height: blk.height + 2,
                        rotation: 0,
                        opacity: 1,
                        locked: false,
                        visible: true,
                        zIndex: tab.objects.length + 1,
                        fillColor: store.toolDefaults.redactionColor,
                        overlayText: store.toolDefaults.redactionReason,
                        reason: store.toolDefaults.redactionReason,
                        author: store.toolDefaults.authorName,
                        createdAt: new Date().toISOString(),
                        applied: false,
                        targetSnippet: blk.text.trim(),
                      });
                      store.setToast('Marked text line for permanent redaction', 'warning');
                      return;
                    }
                    if (store.activeTool !== 'edit-text' && !blk.modified) return;

                    // Mobile-friendly tap: tapping already-selected block opens inline editor right away!
                    if (isSelected && !isEditing) {
                      store.selectTextBlock(blk.id, true);
                      return;
                    }
                    store.selectTextBlock(blk.id, false);
                    if (!isEditing) {
                      const pt = clientToPdf(e.clientX, e.clientY);
                      setDrag({
                        kind: 'move-etext',
                        id: blk.id,
                        startX: pt.x,
                        startY: pt.y,
                        origX: blk.x,
                        origY: blk.y,
                        currX: blk.x,
                        currY: blk.y,
                      });
                    }
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    store.setActiveTool('edit-text');
                    store.selectTextBlock(blk.id, true);
                  }}
                  style={{
                    left: effX * zoom,
                    top: effY * zoom,
                    minWidth: effW * zoom,
                    minHeight: effH * zoom,
                    transform: blk.rotation ? `rotate(${blk.rotation}deg)` : undefined,
                    opacity: blk.opacity,
                    backgroundColor:
                      blk.backgroundColor !== 'transparent'
                        ? blk.backgroundColor
                        : isEditing
                        ? bgPatch
                        : 'transparent',
                  }}
                  className={`absolute rounded-xs transition-colors ${
                    isSelected
                      ? 'ring-1.5 ring-neutral-950 z-30'
                      : store.activeTool === 'edit-text' || store.activeTool === 'redact'
                      ? 'hover:ring-1 hover:ring-neutral-500/70 hover:bg-neutral-500/10 z-20 cursor-text'
                      : 'z-10'
                  }`}
                >
                  {isEditing ? (
                    <textarea
                      autoFocus
                      value={blk.text}
                      onChange={(e) =>
                        store.updateExtractedTextBlock(pageIndex, blk.id, { text: e.target.value }, false)
                      }
                      onBlur={() => {
                        store.selectTextBlock(blk.id, false);
                        store.pushHistorySnapshot();
                      }}
                      onPointerDown={(e) => e.stopPropagation()}
                      rows={Math.max(1, blk.text.split('\n').length)}
                      style={{
                        fontFamily: `'${blk.fontFamily}', 'Noto Sans Devanagari', sans-serif`,
                        fontSize: `${blk.fontSize * zoom}px`,
                        fontWeight: blk.fontWeight,
                        fontStyle: blk.fontStyle,
                        color: blk.color,
                        lineHeight: blk.lineHeight,
                        letterSpacing: `${blk.letterSpacing * zoom}px`,
                        textAlign: blk.textAlign,
                        direction: blk.direction,
                        minWidth: Math.max(
                          120,
                          Math.min(
                            (pageW - effX - 24) * zoom,
                            Math.max(effW * zoom + 40, blk.text.length * blk.fontSize * 0.65 * zoom)
                          )
                        ),
                      }}
                      className="w-full h-full bg-transparent outline-none resize overflow-hidden"
                    />
                  ) : blk.modified ? (
                    <div
                      style={{
                        fontFamily: `'${blk.fontFamily}', 'Noto Sans Devanagari', sans-serif`,
                        fontSize: `${blk.fontSize * zoom}px`,
                        fontWeight: blk.fontWeight,
                        fontStyle: blk.fontStyle,
                        color: blk.color,
                        lineHeight: blk.lineHeight,
                        letterSpacing: `${blk.letterSpacing * zoom}px`,
                        textAlign: blk.textAlign,
                        direction: blk.direction,
                        textDecoration: [blk.underline ? 'underline' : '', blk.strikethrough ? 'line-through' : '']
                          .filter(Boolean)
                          .join(' '),
                        maxWidth: `${Math.max(effW, pageW - effX - 24) * zoom}px`,
                        whiteSpace: 'pre-wrap',
                      }}
                    >
                      {blk.text}
                    </div>
                  ) : null}

                  {/* Floating Monochrome Micro-Actions for Touch + Desktop */}
                  {isSelected && !isEditing && (
                    <>
                      <div
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          const pt = clientToPdf(e.clientX, e.clientY);
                          setDrag({
                            kind: 'resize-etext',
                            id: blk.id,
                            startX: pt.x,
                            startY: pt.y,
                            origW: blk.width,
                            origH: blk.height,
                            w: blk.width,
                            h: blk.height,
                          });
                        }}
                        className="absolute -right-1.5 -bottom-1.5 w-3 h-3 rounded-full bg-neutral-950 border border-white cursor-se-resize"
                      />
                      <div
                        onPointerDown={(e) => e.stopPropagation()}
                        className="absolute -top-7 right-0 flex items-center gap-0.5 bg-neutral-950 text-white rounded-md px-1 py-0.5 shadow-lg text-[10px] whitespace-nowrap"
                      >
                        <button
                          onClick={() => store.selectTextBlock(blk.id, true)}
                          className="px-1.5 py-0.5 rounded hover:bg-neutral-800 flex items-center gap-0.5 cursor-pointer"
                        >
                          <Edit3 className="w-2.5 h-2.5" /> Edit
                        </button>
                        <button
                          onClick={() => store.deleteExtractedTextBlock(pageIndex, blk.id)}
                          className="p-0.5 rounded hover:bg-red-600 cursor-pointer"
                          title="Delete"
                        >
                          <Trash2 className="w-2.5 h-2.5" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </React.Fragment>
          );
        })}

        {/* Layer 3: Interactive Vector & Studio Objects (60fps local drag/resize/rotate!) */}
        {pageObjects.map((obj) => {
          const isSelected = store.selectedObjectIds.includes(obj.id);
          const effX =
            drag?.kind === 'move-obj' && drag.id === obj.id
              ? drag.currX
              : drag?.kind === 'resize-obj' && drag.id === obj.id
              ? drag.x
              : obj.x;
          const effY =
            drag?.kind === 'move-obj' && drag.id === obj.id
              ? drag.currY
              : drag?.kind === 'resize-obj' && drag.id === obj.id
              ? drag.y
              : obj.y;
          const effW = drag?.kind === 'resize-obj' && drag.id === obj.id ? drag.w : obj.width;
          const effH = drag?.kind === 'resize-obj' && drag.id === obj.id ? drag.h : obj.height;
          const effRot = drag?.kind === 'rotate-obj' && drag.id === obj.id ? drag.angle : obj.rotation;

          return (
            <div
              key={obj.id}
              onPointerDown={(e) => {
                e.stopPropagation();
                if (store.activeTool === 'eraser') {
                  store.deleteObjectById(obj.id);
                  return;
                }
                if (store.activeTool !== 'select' && obj.type !== 'form-field') return;
                if (e.shiftKey) {
                  const next = isSelected
                    ? store.selectedObjectIds.filter((i) => i !== obj.id)
                    : [...store.selectedObjectIds, obj.id];
                  store.selectObjects(next);
                } else {
                  store.selectObjects([obj.id]);
                }
                if (!obj.locked && store.activeTool === 'select') {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  const pt = clientToPdf(e.clientX, e.clientY);
                  setDrag({
                    kind: 'move-obj',
                    id: obj.id,
                    startX: pt.x,
                    startY: pt.y,
                    origX: obj.x,
                    origY: obj.y,
                    currX: obj.x,
                    currY: obj.y,
                  });
                }
              }}
              style={{
                left: effX * zoom,
                top: effY * zoom,
                width: Math.max(8, effW * zoom),
                height: Math.max(8, effH * zoom),
                transform: effRot ? `rotate(${effRot}deg)` : undefined,
                zIndex: 20 + obj.zIndex,
              }}
              className={`absolute ${
                isSelected
                  ? 'ring-1.5 ring-neutral-950'
                  : store.activeTool === 'select'
                  ? 'hover:ring-1 hover:ring-neutral-400'
                  : ''
              } ${obj.locked ? 'cursor-not-allowed' : store.activeTool === 'select' ? 'cursor-move' : ''}`}
            >
              {renderObjectBody(obj, effW, effH)}

              {/* Monochrome Resize Handles + Visual Rotation Knob */}
              {isSelected && !obj.locked && (
                <>
                  {/* Rotation Knob */}
                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      e.currentTarget.setPointerCapture(e.pointerId);
                      setDrag({
                        kind: 'rotate-obj',
                        id: obj.id,
                        cx: effX + effW / 2,
                        cy: effY + effH / 2,
                        angle: effRot,
                      });
                    }}
                    title="Drag to rotate"
                    className="absolute -top-6 left-1/2 -translate-x-1/2 w-4 h-4 rounded-full bg-neutral-950 text-white border border-white flex items-center justify-center cursor-grab shadow z-50"
                  >
                    <RotateCw className="w-2.5 h-2.5" />
                  </div>
                  {(['nw', 'ne', 'sw', 'se'] as const).map((h) => (
                    <div
                      key={h}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        e.currentTarget.setPointerCapture(e.pointerId);
                        const pt = clientToPdf(e.clientX, e.clientY);
                        setDrag({
                          kind: 'resize-obj',
                          id: obj.id,
                          handle: h,
                          startX: pt.x,
                          startY: pt.y,
                          origX: obj.x,
                          origY: obj.y,
                          origW: obj.width,
                          origH: obj.height,
                          x: obj.x,
                          y: obj.y,
                          w: obj.width,
                          h: obj.height,
                        });
                      }}
                      className={`absolute w-3 h-3 bg-white border-2 border-neutral-950 rounded-full z-50 ${
                        h === 'nw'
                          ? '-top-1.5 -left-1.5 cursor-nw-resize'
                          : h === 'ne'
                          ? '-top-1.5 -right-1.5 cursor-ne-resize'
                          : h === 'sw'
                          ? '-bottom-1.5 -left-1.5 cursor-sw-resize'
                          : '-bottom-1.5 -right-1.5 cursor-se-resize'
                      }`}
                    />
                  ))}
                </>
              )}
            </div>
          );
        })}

        {/* Floating Contextual Object Toolbar (SimplePDF + Sejda + iLovePDF inspired — horizontal, non-rotated, zero eye travel!) */}
        {store.selectedObjectIds.length === 1 && !drag && (() => {
          const obj = pageObjects.find((o) => o.id === store.selectedObjectIds[0]);
          if (!obj) return null;
          const placeBelow = obj.y * zoom < 64;
          const estBarW = obj.type === 'text' ? 356 : 220;
          const barLeft = Math.max(4, Math.min(Math.max(4, pageW * zoom - estBarW), obj.x * zoom));
          const barTop = placeBelow ? (obj.y + obj.height) * zoom + 12 : Math.max(4, obj.y * zoom - 56);
          const inkSwatches = ['#111827', '#525252', '#1d4ed8', '#dc2626', '#047857'];

          return (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              style={{ left: barLeft, top: barTop }}
              className="absolute z-50 flex items-center gap-0.5 px-1.5 py-1 rounded-full bg-neutral-950/95 text-white border border-neutral-700/90 shadow-2xl backdrop-blur-md select-none max-w-[96%] overflow-x-auto no-scrollbar"
            >
              {obj.type === 'text' && (() => {
                const t = obj as NewTextObject;
                return (
                  <>
                    <button
                      onClick={() => store.updateObject(t.id, { fontSize: Math.max(6, t.fontSize - 1) })}
                      className="tap-btn p-1 rounded-full hover:bg-white/15 cursor-pointer"
                      title="Decrease font size"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="text-[10px] font-mono px-1 min-w-[22px] text-center">{t.fontSize}</span>
                    <button
                      onClick={() => store.updateObject(t.id, { fontSize: Math.min(120, t.fontSize + 1) })}
                      className="tap-btn p-1 rounded-full hover:bg-white/15 cursor-pointer"
                      title="Increase font size"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                    <div className="w-px h-3.5 bg-white/15 mx-0.5" />
                    <button
                      onClick={() => store.updateObject(t.id, { fontWeight: t.fontWeight === 'bold' ? 'normal' : 'bold' })}
                      className={`tap-btn p-1 rounded-full cursor-pointer ${t.fontWeight === 'bold' ? 'bg-white text-black' : 'hover:bg-white/15'}`}
                      title="Bold"
                    >
                      <Bold className="w-3 h-3" />
                    </button>
                    <button
                      onClick={() => store.updateObject(t.id, { fontStyle: t.fontStyle === 'italic' ? 'normal' : 'italic' })}
                      className={`tap-btn p-1 rounded-full cursor-pointer ${t.fontStyle === 'italic' ? 'bg-white text-black' : 'hover:bg-white/15'}`}
                      title="Italic"
                    >
                      <Italic className="w-3 h-3" />
                    </button>
                    <button
                      onClick={() => store.updateObject(t.id, { underline: !t.underline })}
                      className={`tap-btn p-1 rounded-full cursor-pointer ${t.underline ? 'bg-white text-black' : 'hover:bg-white/15'}`}
                      title="Underline"
                    >
                      <Underline className="w-3 h-3" />
                    </button>
                    <div className="w-px h-3.5 bg-white/15 mx-0.5" />
                    {inkSwatches.map((hex) => (
                      <button
                        key={hex}
                        onClick={() => store.updateObject(t.id, { color: hex })}
                        className={`w-3.5 h-3.5 rounded-full mx-0.5 cursor-pointer border ${t.color === hex ? 'border-white scale-110' : 'border-white/30'}`}
                        style={{ backgroundColor: hex }}
                        title={`Text color ${hex}`}
                      />
                    ))}
                    <button
                      onClick={() =>
                        store.updateObject(t.id, {
                          backgroundColor: t.backgroundColor === 'transparent' ? '#ffffff' : 'transparent',
                        })
                      }
                      className={`tap-btn p-1 rounded-full cursor-pointer ${t.backgroundColor !== 'transparent' ? 'bg-white text-black' : 'hover:bg-white/15'}`}
                      title={t.backgroundColor === 'transparent' ? 'Switch to solid white paper background' : 'Switch to transparent background'}
                    >
                      <Grid3x3 className="w-3 h-3" />
                    </button>
                    {t.subKind === 'comb' && (
                      <>
                        <div className="w-px h-3.5 bg-white/15 mx-0.5" />
                        <button
                          onClick={() => store.updateObject(t.id, { combCells: Math.max(2, (t.combCells || 8) - 1) })}
                          className="tap-btn px-1 text-[10px] hover:bg-white/15 rounded cursor-pointer"
                          title="Fewer comb boxes"
                        >
                          −Box
                        </button>
                        <button
                          onClick={() => store.updateObject(t.id, { combCells: Math.min(24, (t.combCells || 8) + 1) })}
                          className="tap-btn px-1 text-[10px] hover:bg-white/15 rounded cursor-pointer"
                          title="More comb boxes"
                        >
                          +Box
                        </button>
                      </>
                    )}
                    <div className="w-px h-3.5 bg-white/15 mx-0.5" />
                  </>
                );
              })()}

              {(obj.type === 'shape' || obj.type === 'drawing') && (() => {
                const sw = obj.type === 'shape' ? (obj as ShapeObject).strokeWidth : (obj as DrawingObject).strokeWidth;
                return (
                  <>
                    <button
                      onClick={() => store.updateObject(obj.id, { strokeWidth: Math.max(0.5, sw - 0.5) })}
                      className="tap-btn p-1 rounded-full hover:bg-white/15 cursor-pointer"
                      title="Thinner stroke"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="text-[10px] font-mono px-1">{sw}pt</span>
                    <button
                      onClick={() => store.updateObject(obj.id, { strokeWidth: Math.min(24, sw + 0.5) })}
                      className="tap-btn p-1 rounded-full hover:bg-white/15 cursor-pointer"
                      title="Thicker stroke"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                    <div className="w-px h-3.5 bg-white/15 mx-0.5" />
                    <button
                      onClick={() => store.updateObject(obj.id, { rotation: (obj.rotation - 90 + 360) % 360 })}
                      className="tap-btn p-1 rounded-full hover:bg-white/15 cursor-pointer"
                      title="Rotate Left 90°"
                    >
                      <RotateCcw className="w-3 h-3" />
                    </button>
                    <button
                      onClick={() => store.updateObject(obj.id, { rotation: (obj.rotation + 90) % 360 })}
                      className="tap-btn p-1 rounded-full hover:bg-white/15 cursor-pointer"
                      title="Rotate Right 90°"
                    >
                      <RotateCw className="w-3 h-3" />
                    </button>
                    <div className="w-px h-3.5 bg-white/15 mx-0.5" />
                  </>
                );
              })()}

              {obj.type === 'image' && (() => {
                const im = obj as ImageObject;
                return (
                  <>
                    <button
                      onClick={() => store.updateObject(im.id, { rotation: (im.rotation + 90) % 360 })}
                      className="tap-btn p-1 rounded-full hover:bg-white/15 cursor-pointer"
                      title="Rotate Image 90°"
                    >
                      <RotateCw className="w-3 h-3" />
                    </button>
                    <button
                      onClick={() => store.updateObject(im.id, { flipH: !im.flipH })}
                      className={`tap-btn p-1 rounded-full cursor-pointer ${im.flipH ? 'bg-white text-black' : 'hover:bg-white/15'}`}
                      title="Flip Horizontal"
                    >
                      <FlipHorizontal2 className="w-3 h-3" />
                    </button>
                    <div className="w-px h-3.5 bg-white/15 mx-0.5" />
                  </>
                );
              })()}

              {/* Universal quick actions on every object */}
              <button
                onClick={() => store.duplicateSelectedObjects()}
                className="tap-btn p-1 rounded-full hover:bg-white/15 cursor-pointer"
                title="Duplicate (Ctrl+D)"
              >
                <Copy className="w-3 h-3" />
              </button>
              <button
                onClick={() => store.bringToFront()}
                className="tap-btn p-1 rounded-full hover:bg-white/15 cursor-pointer"
                title="Bring to Front"
              >
                <BringToFront className="w-3 h-3" />
              </button>
              <button
                onClick={() => store.deleteObjectById(obj.id)}
                className="tap-btn p-1 rounded-full hover:bg-red-600 text-red-400 hover:text-white cursor-pointer"
                title="Delete (Del)"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          );
        })()}

        {/* Live Creation Preview (Real SVG Shape when Shape tool active!) */}
        {drag?.kind === 'create-box' && (() => {
          const x = Math.min(drag.startX, drag.currX);
          const y = Math.min(drag.startY, drag.currY);
          const w = Math.max(4, Math.abs(drag.currX - drag.startX));
          const h = Math.max(4, Math.abs(drag.currY - drag.startY));
          if (store.activeTool === 'shape') {
            const path = buildShapeSvgPath(store.toolDefaults.shapeKind, w, h, store.toolDefaults.shapeKind === 'rounded-rect' ? 12 : 0);
            return (
              <svg
                viewBox={`0 0 ${w} ${h}`}
                style={{ left: x * zoom, top: y * zoom, width: w * zoom, height: h * zoom }}
                className="absolute pointer-events-none overflow-visible z-50"
              >
                <path
                  d={path}
                  fill={isShapeLineOnly(store.toolDefaults.shapeKind) ? 'none' : store.toolDefaults.fillColor}
                  fillOpacity={store.toolDefaults.fillOpacity}
                  stroke={store.toolDefaults.strokeColor}
                  strokeWidth={store.toolDefaults.strokeWidth}
                />
              </svg>
            );
          }
          return (
            <div
              className="absolute pointer-events-none border border-dashed border-neutral-950 bg-neutral-950/10 z-50"
              style={{ left: x * zoom, top: y * zoom, width: w * zoom, height: h * zoom }}
            />
          );
        })()}

        {/* Live Freehand Drawing Preview */}
        {drag?.kind === 'draw-freehand' && drag.points.length > 1 && (
          <svg viewBox={`0 0 ${pageW} ${pageH}`} className="absolute inset-0 w-full h-full pointer-events-none z-50">
            <path
              d={buildSmoothFreehandPath(drag.points, true)}
              fill="none"
              stroke={
                store.activeTool === 'whiteout'
                  ? store.toolDefaults.whiteoutColor
                  : store.toolDefaults.drawSubTool === 'highlighter'
                  ? '#fde047'
                  : store.toolDefaults.brushColor
              }
              strokeWidth={
                store.toolDefaults.drawSubTool === 'highlighter'
                  ? Math.max(12, store.toolDefaults.brushSize * 3)
                  : store.toolDefaults.brushSize
              }
              strokeOpacity={store.toolDefaults.drawSubTool === 'highlighter' ? 0.4 : store.toolDefaults.brushOpacity}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}

        {/* Interactive Crop Overlay */}
        {store.activeTool === 'crop' && (
          <div className="absolute inset-0 z-50 bg-black/45">
            <div
              onPointerDown={(e) => {
                e.stopPropagation();
                const pt = clientToPdf(e.clientX, e.clientY);
                setDrag({ kind: 'crop-drag', handle: 'move', startX: pt.x, startY: pt.y, orig: { ...cropRect } });
              }}
              style={{
                left: cropRect.x * zoom,
                top: cropRect.y * zoom,
                width: cropRect.w * zoom,
                height: cropRect.h * zoom,
              }}
              className="absolute border-2 border-white bg-transparent shadow-[0_0_0_9999px_rgba(0,0,0,0.48)] cursor-move"
            >
              {(['nw', 'ne', 'sw', 'se'] as const).map((h) => (
                <div
                  key={h}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    const pt = clientToPdf(e.clientX, e.clientY);
                    setDrag({ kind: 'crop-drag', handle: h, startX: pt.x, startY: pt.y, orig: { ...cropRect } });
                  }}
                  className={`absolute w-3.5 h-3.5 bg-white border-2 border-black rounded-full ${
                    h === 'nw'
                      ? '-top-2 -left-2 cursor-nw-resize'
                      : h === 'ne'
                      ? '-top-2 -right-2 cursor-ne-resize'
                      : h === 'sw'
                      ? '-bottom-2 -left-2 cursor-sw-resize'
                      : '-bottom-2 -right-2 cursor-se-resize'
                  }`}
                />
              ))}
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className="absolute -bottom-11 left-0 flex items-center gap-1 bg-neutral-950 text-white px-2 py-1.5 rounded-xl shadow-xl text-[11px] whitespace-nowrap"
              >
                <CropIcon className="w-3.5 h-3.5" />
                <span className="font-mono text-neutral-400">{Math.round(cropRect.w)}×{Math.round(cropRect.h)}</span>
                <button onClick={() => void applyInteractiveCrop('current')} className="tap-btn px-2 py-0.5 rounded-md bg-white text-black font-medium flex items-center gap-0.5 cursor-pointer">
                  <Check className="w-3 h-3" /> Page
                </button>
                <button onClick={() => void applyInteractiveCrop('all')} className="tap-btn px-2 py-0.5 rounded-md bg-neutral-800 hover:bg-neutral-700 cursor-pointer">
                  All
                </button>
                <button onClick={() => void handleAutoTrim()} className="tap-btn px-2 py-0.5 rounded-md bg-neutral-800 hover:bg-neutral-700 flex items-center gap-0.5 cursor-pointer">
                  <Sparkles className="w-3 h-3" /> Trim
                </button>
                <button onClick={() => store.setActiveTool('select')} className="tap-btn p-0.5 rounded hover:bg-neutral-800 cursor-pointer">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Magnifier Loupe */}
        {store.activeTool === 'loupe' && loupePos && bgCanvasRef.current && (
          <div
            className="absolute pointer-events-none w-36 h-36 rounded-full border-2 border-neutral-950 shadow-2xl overflow-hidden z-50 bg-white"
            style={{
              left: Math.max(0, Math.min(scaledW - 144, loupePos.x * zoom - 72)),
              top: Math.max(0, Math.min(scaledH - 144, loupePos.y * zoom - 72)),
              backgroundImage: `url(${bgCanvasRef.current.toDataURL()})`,
              backgroundSize: `${scaledW * 2.5}px ${scaledH * 2.5}px`,
              backgroundPosition: `${-(loupePos.x * zoom * 2.5 - 72)}px ${-(loupePos.y * zoom * 2.5 - 72)}px`,
            }}
          />
        )}
      </div>
    </div>
  );
};
