import React, { useRef, useState } from 'react';
import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Copy,
  Trash2,
  FlipHorizontal2,
  FlipVertical2,
  Lock,
  Unlock,
  BringToFront,
  SendToBack,
  Plus,
  Minus,
  ShieldAlert,
  SlidersHorizontal,
  ChevronRight,
  Download,
  RefreshCw,
  Smartphone,
  Eye,
  EyeOff,
  ArrowUp,
  ArrowDown,
  Layers,
} from 'lucide-react';
import { getActiveTab, useEditorStore } from '../store/useEditorStore';
import { FONT_FAMILY_OPTIONS } from '../engine/fontManager';
import { SHAPE_LIBRARY } from '../engine/shapePaths';
import { readFileAsDataUrl } from '../utils/download';
import type {
  AnnotationObject,
  DrawingObject,
  FormFieldObject,
  ImageObject,
  LinkObject,
  NewTextObject,
  RedactionObject,
  ShapeObject,
  SignatureObject,
  StampPreset,
  TableObject,
  WhiteoutObject,
} from '../types/pdf';

interface RightPropertiesPanelProps {
  mobileMode?: boolean;
}

export const RightPropertiesPanel: React.FC<RightPropertiesPanelProps> = ({ mobileMode = false }) => {
  const store = useEditorStore();
  const tab = getActiveTab(store);
  const replaceImgRef = useRef<HTMLInputElement>(null);
  const [inspectorTab, setInspectorTab] = useState<'properties' | 'elements'>('properties');

  if (!mobileMode && !store.rightSidebarOpen) {
    return (
      <div className="hidden md:flex w-10 border-l border-neutral-200 dark:border-neutral-800/90 bg-neutral-50/70 dark:bg-black flex-col items-center py-2 shrink-0">
        <button
          onClick={() => store.setRightSidebarOpen(true)}
          title="Open Inspector"
          className="tap-btn p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-900 cursor-pointer text-neutral-600 dark:text-neutral-400"
        >
          <SlidersHorizontal className="w-4 h-4 stroke-[1.7]" />
        </button>
      </div>
    );
  }

  const fontFamilies = [...FONT_FAMILY_OPTIONS, ...store.customFonts.map((f) => f.name)];

  const selectedBlock =
    tab && store.selectedTextBlockId
      ? (tab.extractedTexts[tab.currentPage] || []).find((b) => b.id === store.selectedTextBlockId) || null
      : null;

  const selectedObj =
    tab && store.selectedObjectIds.length > 0
      ? tab.objects.find((o) => o.id === store.selectedObjectIds[0]) || null
      : null;

  const inputCls =
    'w-full px-2 py-1.5 text-xs rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 text-neutral-950 dark:text-neutral-100';

  const toggleCls = (on: boolean) =>
    `tap-btn p-1.5 rounded-lg border cursor-pointer ${
      on
        ? 'bg-neutral-950 dark:bg-white text-white dark:text-black border-neutral-950 dark:border-white'
        : 'border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-900'
    }`;

  const numField = (label: string, val: number, onChange: (n: number) => void, min?: number, max?: number, step = 1) => (
    <label className="flex flex-col gap-0.5">
      <span className="text-[10px] text-neutral-500">{label}</span>
      <input
        type="number"
        value={Math.round(val * 10) / 10}
        min={min}
        max={max}
        step={step}
        onChange={(e) => {
          const n = parseFloat(e.target.value);
          if (!Number.isNaN(n)) onChange(n);
        }}
        className={inputCls}
      />
    </label>
  );

  const bodyContent = (
    <div className="p-3 space-y-4 text-xs">
      {/* A. EXISTING PDF TEXT BLOCK */}
      {tab && selectedBlock && (
        <>
          <div className="p-2.5 rounded-xl bg-neutral-100 dark:bg-neutral-900 text-[11px] text-neutral-600 dark:text-neutral-300">
            Original font: <code className="font-mono font-semibold text-neutral-950 dark:text-white">{selectedBlock.fontName}</code>
          </div>

          <div className="space-y-1">
            <span className="text-[10px] font-semibold uppercase text-neutral-400">Text</span>
            <textarea
              rows={3}
              value={selectedBlock.text}
              onChange={(e) => store.updateExtractedTextBlock(tab.currentPage, selectedBlock.id, { text: e.target.value })}
              className={inputCls}
            />
          </div>

          <div className="space-y-2">
            <span className="text-[10px] font-semibold uppercase text-neutral-400">Typography</span>
            <select
              value={selectedBlock.fontFamily}
              onChange={(e) => store.updateExtractedTextBlock(tab.currentPage, selectedBlock.id, { fontFamily: e.target.value })}
              className={inputCls}
            >
              {fontFamilies.map((f) => <option key={f} value={f}>{f}</option>)}
            </select>

            <div className="grid grid-cols-3 gap-1.5">
              {numField('Size', selectedBlock.fontSize, (n) => store.updateExtractedTextBlock(tab.currentPage, selectedBlock.id, { fontSize: Math.max(4, n) }), 4, 144)}
              {numField('Line', selectedBlock.lineHeight, (n) => store.updateExtractedTextBlock(tab.currentPage, selectedBlock.id, { lineHeight: Math.max(0.8, n) }), 0.8, 3, 0.05)}
              {numField('Track', selectedBlock.letterSpacing, (n) => store.updateExtractedTextBlock(tab.currentPage, selectedBlock.id, { letterSpacing: n }), -5, 20, 0.5)}
            </div>

            <div className="flex flex-wrap gap-1">
              <button onClick={() => store.updateExtractedTextBlock(tab.currentPage, selectedBlock.id, { fontWeight: selectedBlock.fontWeight === 'bold' ? 'normal' : 'bold' })} className={toggleCls(selectedBlock.fontWeight === 'bold')}><Bold className="w-3.5 h-3.5" /></button>
              <button onClick={() => store.updateExtractedTextBlock(tab.currentPage, selectedBlock.id, { fontStyle: selectedBlock.fontStyle === 'italic' ? 'normal' : 'italic' })} className={toggleCls(selectedBlock.fontStyle === 'italic')}><Italic className="w-3.5 h-3.5" /></button>
              <button onClick={() => store.updateExtractedTextBlock(tab.currentPage, selectedBlock.id, { underline: !selectedBlock.underline })} className={toggleCls(selectedBlock.underline)}><Underline className="w-3.5 h-3.5" /></button>
              <button onClick={() => store.updateExtractedTextBlock(tab.currentPage, selectedBlock.id, { strikethrough: !selectedBlock.strikethrough })} className={toggleCls(selectedBlock.strikethrough)}><Strikethrough className="w-3.5 h-3.5" /></button>
              <button onClick={() => store.updateExtractedTextBlock(tab.currentPage, selectedBlock.id, { superscript: !selectedBlock.superscript, subscript: false })} className={`${toggleCls(selectedBlock.superscript)} px-2 text-[10px] font-bold`}>X²</button>
              <button onClick={() => store.updateExtractedTextBlock(tab.currentPage, selectedBlock.id, { subscript: !selectedBlock.subscript, superscript: false })} className={`${toggleCls(selectedBlock.subscript)} px-2 text-[10px] font-bold`}>X₂</button>
              <button onClick={() => store.updateExtractedTextBlock(tab.currentPage, selectedBlock.id, { direction: selectedBlock.direction === 'rtl' ? 'ltr' : 'rtl' })} className={`${toggleCls(selectedBlock.direction === 'rtl')} px-2 text-[10px] font-mono`}>{selectedBlock.direction.toUpperCase()}</button>
            </div>

            <div className="grid grid-cols-3 gap-1">
              {(['left', 'center', 'right'] as const).map((al) => (
                <button key={al} onClick={() => store.updateExtractedTextBlock(tab.currentPage, selectedBlock.id, { textAlign: al })} className={`${toggleCls(selectedBlock.textAlign === al)} flex justify-center`}>
                  {al === 'left' ? <AlignLeft className="w-3.5 h-3.5" /> : al === 'center' ? <AlignCenter className="w-3.5 h-3.5" /> : <AlignRight className="w-3.5 h-3.5" />}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-0.5">
                <span className="text-[10px] text-neutral-500">Ink Color</span>
                <input type="color" value={selectedBlock.color} onChange={(e) => store.updateExtractedTextBlock(tab.currentPage, selectedBlock.id, { color: e.target.value })} className="w-full h-7 rounded-lg cursor-pointer" />
              </label>
              <label className="flex flex-col gap-0.5">
                <span className="text-[10px] text-neutral-500">Background</span>
                <div className="flex gap-1">
                  <input type="color" value={selectedBlock.backgroundColor === 'transparent' ? '#ffffff' : selectedBlock.backgroundColor} onChange={(e) => store.updateExtractedTextBlock(tab.currentPage, selectedBlock.id, { backgroundColor: e.target.value })} className="flex-1 h-7 rounded-lg cursor-pointer" />
                  <button onClick={() => store.updateExtractedTextBlock(tab.currentPage, selectedBlock.id, { backgroundColor: 'transparent' })} className="px-2 rounded-lg border border-neutral-200 dark:border-neutral-800 text-[10px]" title="Transparent">∅</button>
                </div>
              </label>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {numField('X', selectedBlock.x, (n) => store.updateExtractedTextBlock(tab.currentPage, selectedBlock.id, { x: n }))}
            {numField('Y', selectedBlock.y, (n) => store.updateExtractedTextBlock(tab.currentPage, selectedBlock.id, { y: n }))}
            {numField('Width', selectedBlock.width, (n) => store.updateExtractedTextBlock(tab.currentPage, selectedBlock.id, { width: Math.max(16, n) }))}
            {numField('Rotate °', selectedBlock.rotation, (n) => store.updateExtractedTextBlock(tab.currentPage, selectedBlock.id, { rotation: n }))}
          </div>

          <div className="grid grid-cols-2 gap-1.5 pt-2 border-t border-neutral-200 dark:border-neutral-800">
            <button onClick={() => store.duplicateExtractedTextBlock(tab.currentPage, selectedBlock.id)} className="tap-btn flex items-center justify-center gap-1 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-900 cursor-pointer">
              <Copy className="w-3.5 h-3.5" /> Duplicate
            </button>
            <button onClick={() => store.deleteExtractedTextBlock(tab.currentPage, selectedBlock.id)} className="tap-btn flex items-center justify-center gap-1 py-1.5 rounded-lg border border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-600 hover:text-white cursor-pointer">
              <Trash2 className="w-3.5 h-3.5" /> Delete
            </button>
          </div>
        </>
      )}

      {/* B. SELECTED CANVAS OBJECT */}
      {tab && selectedObj && (
        <>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase text-neutral-400">Transform</span>
              <div className="flex gap-1">
                <button onClick={() => store.bringToFront()} className="tap-btn p-1 rounded hover:bg-neutral-100 dark:hover:bg-neutral-900 cursor-pointer" title="Bring Front"><BringToFront className="w-3.5 h-3.5" /></button>
                <button onClick={() => store.sendToBack()} className="tap-btn p-1 rounded hover:bg-neutral-100 dark:hover:bg-neutral-900 cursor-pointer" title="Send Back"><SendToBack className="w-3.5 h-3.5" /></button>
                <button onClick={() => store.toggleLockSelected()} className="tap-btn p-1 rounded hover:bg-neutral-100 dark:hover:bg-neutral-900 cursor-pointer" title="Lock">{selectedObj.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5 text-neutral-400" />}</button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {numField('X', selectedObj.x, (n) => store.updateObject(selectedObj.id, { x: n }))}
              {numField('Y', selectedObj.y, (n) => store.updateObject(selectedObj.id, { y: n }))}
              {numField('W', selectedObj.width, (n) => store.updateObject(selectedObj.id, { width: Math.max(8, n) }))}
              {numField('H', selectedObj.height, (n) => store.updateObject(selectedObj.id, { height: Math.max(8, n) }))}
              {numField('Rotate °', selectedObj.rotation, (n) => store.updateObject(selectedObj.id, { rotation: n }))}
              <label className="flex flex-col gap-0.5">
                <span className="text-[10px] text-neutral-500">Opacity {Math.round(selectedObj.opacity * 100)}%</span>
                <input type="range" min={0.05} max={1} step={0.05} value={selectedObj.opacity} onChange={(e) => store.updateObject(selectedObj.id, { opacity: parseFloat(e.target.value) })} className="accent-neutral-900 dark:accent-white mt-1.5" />
              </label>
            </div>
          </div>

          {/* TEXT BOX */}
          {selectedObj.type === 'text' && (() => {
            const t = selectedObj as NewTextObject;
            return (
              <div className="space-y-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
                <span className="text-[10px] font-semibold uppercase text-neutral-400">Text Style</span>
                <select value={t.subKind} onChange={(e) => store.updateObject(t.id, { subKind: e.target.value as any })} className={inputCls}>
                  <option value="box">Paragraph Box</option>
                  <option value="single">Single-line</option>
                  <option value="callout">Callout</option>
                  <option value="bullet">Bullet List</option>
                  <option value="numbered">Numbered List</option>
                  <option value="vertical">Vertical</option>
                  <option value="curved">Curved Arc</option>
                </select>
                <select value={t.fontFamily} onChange={(e) => store.updateObject(t.id, { fontFamily: e.target.value })} className={inputCls}>
                  {fontFamilies.map((f) => <option key={f} value={f}>{f}</option>)}
                </select>
                <div className="grid grid-cols-2 gap-1.5">
                  {numField('Size', t.fontSize, (n) => store.updateObject(t.id, { fontSize: Math.max(6, n) }))}
                  {numField('Border', t.borderWidth, (n) => store.updateObject(t.id, { borderWidth: Math.max(0, n) }))}
                </div>
                <div className="flex gap-1">
                  <button onClick={() => store.updateObject(t.id, { fontWeight: t.fontWeight === 'bold' ? 'normal' : 'bold' })} className={toggleCls(t.fontWeight === 'bold')}><Bold className="w-3.5 h-3.5" /></button>
                  <button onClick={() => store.updateObject(t.id, { fontStyle: t.fontStyle === 'italic' ? 'normal' : 'italic' })} className={toggleCls(t.fontStyle === 'italic')}><Italic className="w-3.5 h-3.5" /></button>
                  <button onClick={() => store.updateObject(t.id, { underline: !t.underline })} className={toggleCls(t.underline)}><Underline className="w-3.5 h-3.5" /></button>
                  <button onClick={() => store.updateObject(t.id, { strikethrough: !t.strikethrough })} className={toggleCls(t.strikethrough)}><Strikethrough className="w-3.5 h-3.5" /></button>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <label className="flex flex-col gap-0.5"><span className="text-[10px] text-neutral-500">Ink</span><input type="color" value={t.color} onChange={(e) => store.updateObject(t.id, { color: e.target.value })} className="w-full h-7 rounded-lg" /></label>
                  <label className="flex flex-col gap-0.5">
                    <span className="text-[10px] text-neutral-500">Fill</span>
                    <div className="flex gap-0.5">
                      <input type="color" value={t.backgroundColor === 'transparent' ? '#ffffff' : t.backgroundColor} onChange={(e) => store.updateObject(t.id, { backgroundColor: e.target.value })} className="flex-1 h-7 rounded-lg" />
                      <button onClick={() => store.updateObject(t.id, { backgroundColor: 'transparent' })} className="px-1 rounded border border-neutral-200 dark:border-neutral-800 text-[9px]" title="Transparent">∅</button>
                    </div>
                  </label>
                  <label className="flex flex-col gap-0.5"><span className="text-[10px] text-neutral-500">Border</span><input type="color" value={t.borderColor === 'transparent' ? '#171717' : t.borderColor} onChange={(e) => store.updateObject(t.id, { borderColor: e.target.value, borderWidth: Math.max(1, t.borderWidth) })} className="w-full h-7 rounded-lg" /></label>
                </div>
              </div>
            );
          })()}

          {/* VECTOR SHAPE */}
          {selectedObj.type === 'shape' && (() => {
            const s = selectedObj as ShapeObject;
            return (
              <div className="space-y-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
                <span className="text-[10px] font-semibold uppercase text-neutral-400">Shape</span>
                <select value={s.shapeKind} onChange={(e) => store.updateObject(s.id, { shapeKind: e.target.value as any })} className={inputCls}>
                  {SHAPE_LIBRARY.map((def) => <option key={def.kind} value={def.kind}>{def.category}: {def.label}</option>)}
                </select>
                <div className="grid grid-cols-2 gap-1.5">
                  {numField('Stroke W', s.strokeWidth, (n) => store.updateObject(s.id, { strokeWidth: Math.max(0, n) }), 0, 32, 0.5)}
                  {numField('Radius', s.cornerRadius, (n) => store.updateObject(s.id, { cornerRadius: Math.max(0, n) }), 0, 100)}
                </div>
                <select value={s.strokeStyle} onChange={(e) => store.updateObject(s.id, { strokeStyle: e.target.value as any })} className={inputCls}>
                  <option value="solid">Solid Stroke</option>
                  <option value="dashed">Dashed Stroke</option>
                  <option value="dotted">Dotted Stroke</option>
                  <option value="double">Double Border</option>
                </select>
                <div className="grid grid-cols-3 gap-1.5">
                  <label className="flex flex-col gap-0.5"><span className="text-[10px] text-neutral-500">Stroke</span><input type="color" value={s.strokeColor} onChange={(e) => store.updateObject(s.id, { strokeColor: e.target.value })} className="w-full h-7 rounded-lg" /></label>
                  <label className="flex flex-col gap-0.5"><span className="text-[10px] text-neutral-500">Fill</span><input type="color" value={s.fillColor === 'transparent' ? '#f5f5f5' : s.fillColor} onChange={(e) => store.updateObject(s.id, { fillColor: e.target.value })} className="w-full h-7 rounded-lg" /></label>
                  <label className="flex flex-col gap-0.5"><span className="text-[10px] text-neutral-500">Gradient</span><input type="color" value={s.gradientTo || '#d4d4d4'} onChange={(e) => store.updateObject(s.id, { gradientTo: e.target.value })} className="w-full h-7 rounded-lg" /></label>
                </div>
                <label className="flex flex-col">
                  <span className="text-[10px] text-neutral-500">Fill Opacity ({Math.round(s.fillOpacity * 100)}%)</span>
                  <input type="range" min={0} max={1} step={0.05} value={s.fillOpacity} onChange={(e) => store.updateObject(s.id, { fillOpacity: parseFloat(e.target.value) })} className="accent-neutral-900 dark:accent-white" />
                </label>
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={s.shadow} onChange={(e) => store.updateObject(s.id, { shadow: e.target.checked })} /> Shadow</label>
                  <button onClick={() => store.updateObject(s.id, { fillColor: 'transparent', gradientTo: undefined })} className="text-[11px] underline cursor-pointer">No Fill</button>
                </div>
                <input value={s.label || ''} onChange={(e) => store.updateObject(s.id, { label: e.target.value })} placeholder="Shape label..." className={inputCls} />
              </div>
            );
          })()}

          {/* FREEHAND DRAWING */}
          {selectedObj.type === 'drawing' && (() => {
            const d = selectedObj as DrawingObject;
            return (
              <div className="space-y-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
                <span className="text-[10px] font-semibold uppercase text-neutral-400">Ink Stroke</span>
                <div className="grid grid-cols-2 gap-1.5">
                  {numField('Width', d.strokeWidth, (n) => store.updateObject(d.id, { strokeWidth: Math.max(1, n) }), 1, 48)}
                  <label className="flex flex-col gap-0.5"><span className="text-[10px] text-neutral-500">Color</span><input type="color" value={d.strokeColor} onChange={(e) => store.updateObject(d.id, { strokeColor: e.target.value })} className="w-full h-7 rounded-lg" /></label>
                </div>
              </div>
            );
          })()}

          {/* IMAGE EDITING STUDIO (Real Live Crop, BG Removal, Replace & Download!) */}
          {selectedObj.type === 'image' && (() => {
            const im = selectedObj as ImageObject;
            const setFilter = (patch: Partial<ImageObject['filters']>) =>
              store.updateObject(im.id, { filters: { ...im.filters, ...patch } });
            return (
              <div className="space-y-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
                <input
                  ref={replaceImgRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const url = await readFileAsDataUrl(f);
                    store.updateObject(im.id, { src: url, name: f.name });
                    e.target.value = '';
                  }}
                />
                <span className="text-[10px] font-semibold uppercase text-neutral-400">Image Studio</span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button onClick={() => store.updateObject(im.id, { flipH: !im.flipH })} className="tap-btn py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 flex items-center justify-center gap-1 cursor-pointer"><FlipHorizontal2 className="w-3.5 h-3.5" /> Flip H</button>
                  <button onClick={() => store.updateObject(im.id, { flipV: !im.flipV })} className="tap-btn py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 flex items-center justify-center gap-1 cursor-pointer"><FlipVertical2 className="w-3.5 h-3.5" /> Flip V</button>
                  <button onClick={() => replaceImgRef.current?.click()} className="tap-btn py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 flex items-center justify-center gap-1 cursor-pointer"><RefreshCw className="w-3 h-3" /> Replace</button>
                  <button onClick={() => { const a = document.createElement('a'); a.href = im.src; a.download = im.name || 'image.png'; a.click(); }} className="tap-btn py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 flex items-center justify-center gap-1 cursor-pointer"><Download className="w-3 h-3" /> Save</button>
                </div>
                <select value={im.maskShape} onChange={(e) => store.updateObject(im.id, { maskShape: e.target.value as any })} className={inputCls}>
                  <option value="none">Mask: Rectangle</option>
                  <option value="rounded">Mask: Rounded</option>
                  <option value="circle">Mask: Circle / Oval</option>
                </select>
                <label className="flex flex-col"><span className="text-[10px] text-neutral-500">Brightness ({im.filters.brightness}%)</span><input type="range" min={20} max={200} value={im.filters.brightness} onChange={(e) => setFilter({ brightness: +e.target.value })} className="accent-neutral-900 dark:accent-white" /></label>
                <label className="flex flex-col"><span className="text-[10px] text-neutral-500">Contrast ({im.filters.contrast}%)</span><input type="range" min={20} max={200} value={im.filters.contrast} onChange={(e) => setFilter({ contrast: +e.target.value })} className="accent-neutral-900 dark:accent-white" /></label>
                <label className="flex flex-col"><span className="text-[10px] text-neutral-500">Saturation ({im.filters.saturation}%)</span><input type="range" min={0} max={200} value={im.filters.saturation} onChange={(e) => setFilter({ saturation: +e.target.value })} className="accent-neutral-900 dark:accent-white" /></label>
                <label className="flex flex-col"><span className="text-[10px] text-neutral-500">Remove White BG ({im.filters.removeBgThreshold}%)</span><input type="range" min={0} max={100} value={im.filters.removeBgThreshold} onChange={(e) => setFilter({ removeBgThreshold: +e.target.value })} className="accent-neutral-900 dark:accent-white" /></label>
                <label className="flex flex-col">
                  <span className="text-[10px] text-neutral-500">Crop Inset ({Math.round(im.cropRect.x * 100)}%)</span>
                  <input
                    type="range"
                    min={0}
                    max={0.4}
                    step={0.02}
                    value={im.cropRect.x}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      store.updateObject(im.id, { cropRect: { x: v, y: v, w: Math.max(0.2, 1 - v * 2), h: Math.max(0.2, 1 - v * 2) } });
                    }}
                    className="accent-neutral-900 dark:accent-white"
                  />
                </label>
                <div className="flex items-center gap-4">
                  <label className="flex items-center gap-1 cursor-pointer"><input type="checkbox" checked={im.filters.grayscale} onChange={(e) => setFilter({ grayscale: e.target.checked })} /> Grayscale</label>
                  <label className="flex items-center gap-1 cursor-pointer"><input type="checkbox" checked={im.shadow} onChange={(e) => store.updateObject(im.id, { shadow: e.target.checked })} /> Shadow</label>
                </div>
              </div>
            );
          })()}

          {/* WHITEOUT */}
          {selectedObj.type === 'whiteout' && (() => {
            const w = selectedObj as WhiteoutObject;
            return (
              <div className="space-y-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
                <span className="text-[10px] font-semibold uppercase text-neutral-400">Whiteout</span>
                <label className="flex flex-col gap-0.5"><span className="text-[10px] text-neutral-500">Cover Color</span><input type="color" value={w.fillColor} onChange={(e) => store.updateObject(w.id, { fillColor: e.target.value })} className="w-full h-7 rounded-lg" /></label>
              </div>
            );
          })()}

          {/* REDACTION */}
          {selectedObj.type === 'redaction' && (() => {
            const r = selectedObj as RedactionObject;
            return (
              <div className="space-y-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
                <span className="text-[10px] font-semibold uppercase text-red-500">Permanent Redaction</span>
                <label className="flex flex-col gap-0.5"><span className="text-[10px] text-neutral-500">Fill Color</span><input type="color" value={r.fillColor} onChange={(e) => store.updateObject(r.id, { fillColor: e.target.value })} className="w-full h-7 rounded-lg" /></label>
                <input value={r.overlayText} onChange={(e) => store.updateObject(r.id, { overlayText: e.target.value, reason: e.target.value })} placeholder="Reason label" className={inputCls} />
                <button onClick={() => void store.applyAllRedactionsNow()} className="tap-btn w-full flex items-center justify-center gap-1.5 py-2 rounded-lg bg-red-600 text-white font-medium cursor-pointer">
                  <ShieldAlert className="w-3.5 h-3.5" /> Destroy Permanently
                </button>
              </div>
            );
          })()}

          {/* ANNOTATION */}
          {selectedObj.type === 'annotation' && (() => {
            const a = selectedObj as AnnotationObject;
            return (
              <div className="space-y-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
                <span className="text-[10px] font-semibold uppercase text-neutral-400">{a.annotKind}</span>
                <input type="color" value={a.color} onChange={(e) => store.updateObject(a.id, { color: e.target.value })} className="w-full h-7 rounded-lg" />
                <textarea rows={3} value={a.text} onChange={(e) => store.updateObject(a.id, { text: e.target.value })} placeholder="Note / stamp text..." className={inputCls} />
              </div>
            );
          })()}

          {/* FORM FIELD (With Real Calculation Formula!) */}
          {selectedObj.type === 'form-field' && (() => {
            const f = selectedObj as FormFieldObject;
            return (
              <div className="space-y-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
                <span className="text-[10px] font-semibold uppercase text-neutral-400">Form Field ({f.fieldKind})</span>
                <input value={f.name} onChange={(e) => store.updateObject(f.id, { name: e.target.value })} placeholder="Field name" className={inputCls} />
                <input value={f.label} onChange={(e) => store.updateObject(f.id, { label: e.target.value })} placeholder="Label / Placeholder" className={inputCls} />
                <input value={f.formula || ''} onChange={(e) => store.updateObject(f.id, { formula: e.target.value })} placeholder="Formula e.g. SUM(text_1, text_2)" className={`${inputCls} font-mono`} />
                {(f.fieldKind === 'dropdown' || f.fieldKind === 'listbox') && (
                  <textarea rows={3} value={(f.options || []).join('\n')} onChange={(e) => store.updateObject(f.id, { options: e.target.value.split('\n') })} placeholder="One option per line" className={inputCls} />
                )}
                <div className="flex gap-4">
                  <label className="flex items-center gap-1"><input type="checkbox" checked={f.required} onChange={(e) => store.updateObject(f.id, { required: e.target.checked })} /> Required</label>
                  <label className="flex items-center gap-1"><input type="checkbox" checked={f.readOnly} onChange={(e) => store.updateObject(f.id, { readOnly: e.target.checked })} /> Read-only</label>
                </div>
              </div>
            );
          })()}

          {/* TABLE */}
          {selectedObj.type === 'table' && (() => {
            const tbl = selectedObj as TableObject;
            return (
              <div className="space-y-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
                <span className="text-[10px] font-semibold uppercase text-neutral-400">Table ({tbl.rows}×{tbl.cols})</span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    onClick={() =>
                      store.updateObject(tbl.id, {
                        rows: tbl.rows + 1,
                        height: tbl.height + 26,
                        cells: [...tbl.cells, Array.from({ length: tbl.cols }, () => ({ text: '', bgColor: '#ffffff', textColor: '#0a0a0a', align: 'left' as const, bold: false }))],
                      })
                    }
                    className="tap-btn py-1 rounded-lg border border-neutral-200 dark:border-neutral-800 flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Row
                  </button>
                  <button
                    onClick={() => tbl.rows > 1 && store.updateObject(tbl.id, { rows: tbl.rows - 1, height: Math.max(30, tbl.height - 26), cells: tbl.cells.slice(0, -1) })}
                    className="tap-btn py-1 rounded-lg border border-neutral-200 dark:border-neutral-800 flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Minus className="w-3 h-3" /> Row
                  </button>
                  <button
                    onClick={() =>
                      store.updateObject(tbl.id, {
                        cols: tbl.cols + 1,
                        width: tbl.width + 75,
                        cells: tbl.cells.map((r, ri) => [...r, { text: '', bgColor: ri === 0 ? '#f5f5f5' : '#ffffff', textColor: '#0a0a0a', align: 'left' as const, bold: ri === 0 }]),
                      })
                    }
                    className="tap-btn py-1 rounded-lg border border-neutral-200 dark:border-neutral-800 flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Col
                  </button>
                  <button
                    onClick={() => tbl.cols > 1 && store.updateObject(tbl.id, { cols: tbl.cols - 1, cells: tbl.cells.map((r) => r.slice(0, -1)) })}
                    className="tap-btn py-1 rounded-lg border border-neutral-200 dark:border-neutral-800 flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Minus className="w-3 h-3" /> Col
                  </button>
                </div>
              </div>
            );
          })()}

          {/* LINK */}
          {selectedObj.type === 'link' && (() => {
            const l = selectedObj as LinkObject;
            return (
              <div className="space-y-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
                <span className="text-[10px] font-semibold uppercase text-neutral-400">Hyperlink</span>
                <select value={l.linkKind} onChange={(e) => store.updateObject(l.id, { linkKind: e.target.value as any })} className={inputCls}>
                  <option value="url">URL</option>
                  <option value="email">Email</option>
                  <option value="page">Page #</option>
                </select>
                <input value={l.target} onChange={(e) => store.updateObject(l.id, { target: e.target.value })} className={inputCls} />
              </div>
            );
          })()}

          {/* SIGNATURE */}
          {selectedObj.type === 'signature' && (() => {
            const s = selectedObj as SignatureObject;
            return (
              <div className="space-y-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
                <span className="text-[10px] font-semibold uppercase text-neutral-400">Signature</span>
                <input value={s.signerName} onChange={(e) => store.updateObject(s.id, { signerName: e.target.value })} placeholder="Signer" className={inputCls} />
                <input value={s.reason} onChange={(e) => store.updateObject(s.id, { reason: e.target.value })} placeholder="Reason" className={inputCls} />
                <label className="flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={s.showMetadataStamp} onChange={(e) => store.updateObject(s.id, { showMetadataStamp: e.target.checked })} /> Show SHA-256 & Date Stamp</label>
                {s.certificateFingerprint && (
                  <div className="p-2 rounded-lg bg-neutral-100 dark:bg-neutral-900 font-mono text-[9px] break-all text-neutral-500">
                    SHA-256: {s.certificateFingerprint}
                  </div>
                )}
              </div>
            );
          })()}

          <div className="grid grid-cols-2 gap-1.5 pt-2 border-t border-neutral-200 dark:border-neutral-800">
            <button onClick={() => store.duplicateSelectedObjects()} className="tap-btn flex items-center justify-center gap-1 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-900 cursor-pointer"><Copy className="w-3.5 h-3.5" /> Duplicate</button>
            <button onClick={() => store.deleteSelectedObjects()} className="tap-btn flex items-center justify-center gap-1 py-1.5 rounded-lg border border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-600 hover:text-white cursor-pointer"><Trash2 className="w-3.5 h-3.5" /> Delete</button>
          </div>
        </>
      )}

      {/* C. TOOL DEFAULTS WHEN NOTHING SELECTED */}
      {!selectedBlock && !selectedObj && (
        <div className="space-y-3">
          {store.activeTool === 'edit-text' && (
            <div className="p-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 space-y-1">
              <div className="font-semibold">True Existing Text Editor</div>
              <p className="text-[11px] text-neutral-500 leading-relaxed">
                Tap any existing line on the PDF to edit, move, resize, recolor, or delete it directly in the content stream without white overlays.
              </p>
            </div>
          )}

          {store.activeTool === 'add-text' && (
            <div className="space-y-2">
              <span className="text-[10px] font-semibold uppercase text-neutral-400">New Text Defaults</span>
              <select value={store.toolDefaults.fontFamily} onChange={(e) => store.updateToolDefaults({ fontFamily: e.target.value })} className={inputCls}>
                {fontFamilies.map((f) => <option key={f} value={f}>{f}</option>)}
              </select>
              <div className="grid grid-cols-2 gap-1.5">
                {numField('Size', store.toolDefaults.fontSize, (n) => store.updateToolDefaults({ fontSize: Math.max(6, n) }))}
                <label className="flex flex-col gap-0.5"><span className="text-[10px] text-neutral-500">Ink</span><input type="color" value={store.toolDefaults.textColor} onChange={(e) => store.updateToolDefaults({ textColor: e.target.value })} className="w-full h-7 rounded-lg" /></label>
              </div>
            </div>
          )}

          {store.activeTool === 'shape' && (
            <div className="space-y-2">
              <span className="text-[10px] font-semibold uppercase text-neutral-400">Shape Defaults</span>
              <select value={store.toolDefaults.shapeKind} onChange={(e) => store.updateToolDefaults({ shapeKind: e.target.value as any })} className={inputCls}>
                {SHAPE_LIBRARY.map((s) => <option key={s.kind} value={s.kind}>{s.category}: {s.label}</option>)}
              </select>
              <div className="grid grid-cols-2 gap-1.5">
                {numField('Stroke W', store.toolDefaults.strokeWidth, (n) => store.updateToolDefaults({ strokeWidth: Math.max(0.5, n) }), 0.5, 24, 0.5)}
                <label className="flex flex-col gap-0.5"><span className="text-[10px] text-neutral-500">Stroke</span><input type="color" value={store.toolDefaults.strokeColor} onChange={(e) => store.updateToolDefaults({ strokeColor: e.target.value })} className="w-full h-7 rounded-lg" /></label>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <label className="flex flex-col gap-0.5"><span className="text-[10px] text-neutral-500">Fill</span><input type="color" value={store.toolDefaults.fillColor} onChange={(e) => store.updateToolDefaults({ fillColor: e.target.value })} className="w-full h-7 rounded-lg" /></label>
                <label className="flex flex-col gap-0.5"><span className="text-[10px] text-neutral-500">Opacity</span><input type="range" min={0} max={1} step={0.05} value={store.toolDefaults.fillOpacity} onChange={(e) => store.updateToolDefaults({ fillOpacity: +e.target.value })} className="accent-neutral-900 dark:accent-white mt-2" /></label>
              </div>
            </div>
          )}

          {store.activeTool === 'draw' && (
            <div className="space-y-2">
              <span className="text-[10px] font-semibold uppercase text-neutral-400">Draw Tool</span>
              <div className="grid grid-cols-2 gap-1">
                {(['pen', 'pencil', 'brush', 'highlighter'] as const).map((sub) => (
                  <button key={sub} onClick={() => store.updateToolDefaults({ drawSubTool: sub })} className={`tap-btn py-1.5 rounded-lg capitalize cursor-pointer border ${store.toolDefaults.drawSubTool === sub ? 'bg-neutral-950 dark:bg-white text-white dark:text-black border-neutral-950 dark:border-white' : 'border-neutral-200 dark:border-neutral-800'}`}>{sub}</button>
                ))}
              </div>
              <label className="flex flex-col"><span className="text-[10px] text-neutral-500">Stroke ({store.toolDefaults.brushSize}px)</span><input type="range" min={1} max={32} value={store.toolDefaults.brushSize} onChange={(e) => store.updateToolDefaults({ brushSize: +e.target.value })} className="accent-neutral-900 dark:accent-white" /></label>
              <label className="flex flex-col gap-0.5"><span className="text-[10px] text-neutral-500">Color</span><input type="color" value={store.toolDefaults.brushColor} onChange={(e) => store.updateToolDefaults({ brushColor: e.target.value })} className="w-full h-7 rounded-lg" /></label>
            </div>
          )}

          {store.activeTool === 'stamp' && (
            <div className="grid grid-cols-2 gap-1">
              {(['APPROVED', 'REJECTED', 'DRAFT', 'CONFIDENTIAL', 'REVIEWED', 'FINAL', 'COPY', 'VOID', 'DYNAMIC'] as StampPreset[]).map((st) => (
                <button key={st} onClick={() => store.updateToolDefaults({ stampPreset: st })} className={`tap-btn py-1.5 px-2 rounded-lg text-[10px] font-semibold border cursor-pointer ${store.toolDefaults.stampPreset === st ? 'bg-neutral-950 dark:bg-white text-white dark:text-black border-neutral-950 dark:border-white' : 'border-neutral-200 dark:border-neutral-800'}`}>
                  {st}
                </button>
              ))}
            </div>
          )}

          {/* Tactile Haptics & Author Preferences */}
          <div className="pt-3 border-t border-neutral-200 dark:border-neutral-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[11px] font-medium"><Smartphone className="w-3.5 h-3.5 text-neutral-500" /> Touch Haptics</span>
              <button
                onClick={() => store.toggleHaptics()}
                className={`tap-btn px-2.5 py-1 rounded-full text-[10px] font-semibold cursor-pointer ${
                  store.hapticsOn ? 'bg-neutral-950 dark:bg-white text-white dark:text-black' : 'bg-neutral-200 dark:bg-neutral-800 text-neutral-500'
                }`}
              >
                {store.hapticsOn ? 'ON' : 'OFF'}
              </button>
            </div>
            <label className="block space-y-1">
              <span className="text-[10px] text-neutral-500 uppercase font-semibold">Author Name</span>
              <input value={store.toolDefaults.authorName} onChange={(e) => store.updateToolDefaults({ authorName: e.target.value })} className={inputCls} />
            </label>
          </div>
        </div>
      )}
    </div>
  );

  const pageElements = tab
    ? [...tab.objects]
        .filter((o) => o.pageIndex === tab.currentPage)
        .sort((a, b) => b.zIndex - a.zIndex)
    : [];

  const describeElement = (o: any): string => {
    if (o.type === 'text') return o.text?.trim() ? o.text.trim().slice(0, 26) : 'Empty Text';
    if (o.type === 'shape') return `Shape · ${o.shapeKind}`;
    if (o.type === 'image') return o.name || 'Image';
    if (o.type === 'drawing') return `Drawing (${o.subTool})`;
    if (o.type === 'signature') return `Signature · ${o.signerName}`;
    if (o.type === 'redaction') return `Redact · ${o.overlayText || 'Area'}`;
    if (o.type === 'whiteout') return `Whiteout (${o.mode})`;
    if (o.type === 'form-field') return `Field · ${o.name || o.fieldKind}`;
    if (o.type === 'annotation') return `${o.annotKind}${o.text ? ` · ${o.text.slice(0, 16)}` : ''}`;
    if (o.type === 'table') return `Table (${o.rows}×${o.cols})`;
    if (o.type === 'link') return o.uri || `Page ${Number(o.targetPage || 0) + 1}`;
    return o.type;
  };

  const elementsBody = (
    <div className="p-3 space-y-2.5 text-xs">
      <div className="p-2.5 rounded-xl bg-neutral-100 dark:bg-neutral-900 text-[11px] text-neutral-600 dark:text-neutral-300 flex items-center justify-between gap-2">
        <span>Reorder items front / back on Page {(tab?.currentPage ?? 0) + 1}.</span>
      </div>
      {pageElements.length > 0 && (
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
            {pageElements.length} Element{pageElements.length === 1 ? '' : 's'}
          </span>
          <button
            onClick={() => store.clearCurrentPageObjects()}
            className="text-[11px] text-neutral-500 hover:text-red-600 underline underline-offset-2 cursor-pointer"
          >
            Remove all
          </button>
        </div>
      )}
      {pageElements.length === 0 ? (
        <div className="py-10 text-center text-neutral-400 space-y-1.5">
          <Layers className="w-5 h-5 mx-auto opacity-40" />
          <p className="text-[11px]">No added elements on this page yet.</p>
          <p className="text-[10px]">Add text, shapes, images, or signatures to manage their order here.</p>
        </div>
      ) : (
        <div className="space-y-1.5">
          {pageElements.map((el, idx) => {
            const active = store.selectedObjectIds.includes(el.id);
            return (
              <div
                key={el.id}
                onClick={() => {
                  store.setActiveTool('select');
                  store.selectObjects([el.id]);
                }}
                className={`group flex items-center gap-1.5 px-2 py-1.5 rounded-xl border cursor-pointer transition-colors ${
                  active
                    ? 'border-neutral-950 dark:border-white bg-neutral-100 dark:bg-neutral-900'
                    : 'border-neutral-200 dark:border-neutral-800 hover:border-neutral-400 dark:hover:border-neutral-700'
                }`}
              >
                <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-neutral-200/80 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 shrink-0">
                  {el.type.slice(0, 4)}
                </span>
                <span className={`flex-1 truncate text-[11px] font-medium ${!el.visible ? 'opacity-40 line-through' : ''}`}>
                  {describeElement(el)}
                </span>
                <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                  <button
                    disabled={idx === 0}
                    onClick={() => store.moveObjectOrder(el.id, 'up')}
                    title="Move forward (on top)"
                    className="p-1 rounded hover:bg-neutral-200 dark:hover:bg-neutral-800 disabled:opacity-25 cursor-pointer"
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button
                    disabled={idx === pageElements.length - 1}
                    onClick={() => store.moveObjectOrder(el.id, 'down')}
                    title="Move backward (behind)"
                    className="p-1 rounded hover:bg-neutral-200 dark:hover:bg-neutral-800 disabled:opacity-25 cursor-pointer"
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                  <button
                    onClick={() => store.updateObject(el.id, { visible: !el.visible })}
                    title={el.visible ? 'Hide element' : 'Show element'}
                    className="p-1 rounded hover:bg-neutral-200 dark:hover:bg-neutral-800 cursor-pointer"
                  >
                    {el.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3 opacity-50" />}
                  </button>
                  <button
                    onClick={() => store.updateObject(el.id, { locked: !el.locked })}
                    title={el.locked ? 'Unlock' : 'Lock position'}
                    className="p-1 rounded hover:bg-neutral-200 dark:hover:bg-neutral-800 cursor-pointer"
                  >
                    {el.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3 opacity-40" />}
                  </button>
                  <button
                    onClick={() => store.deleteObjectById(el.id)}
                    title="Delete element"
                    className="p-1 rounded hover:bg-red-500/15 text-neutral-400 hover:text-red-500 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  if (mobileMode) {
    return (
      <div>
        <div className="flex gap-1 px-3 pt-2">
          <button
            onClick={() => setInspectorTab('properties')}
            className={`flex-1 py-1.5 rounded-lg text-[11px] font-medium cursor-pointer ${
              inspectorTab === 'properties'
                ? 'bg-neutral-950 dark:bg-white text-white dark:text-black'
                : 'bg-neutral-100 dark:bg-neutral-900 text-neutral-500'
            }`}
          >
            Properties
          </button>
          <button
            onClick={() => setInspectorTab('elements')}
            className={`flex-1 py-1.5 rounded-lg text-[11px] font-medium cursor-pointer ${
              inspectorTab === 'elements'
                ? 'bg-neutral-950 dark:bg-white text-white dark:text-black'
                : 'bg-neutral-100 dark:bg-neutral-900 text-neutral-500'
            }`}
          >
            Elements ({pageElements.length})
          </button>
        </div>
        {inspectorTab === 'properties' ? bodyContent : elementsBody}
      </div>
    );
  }

  return (
    <aside className="hidden md:flex w-60 lg:w-68 border-l border-neutral-200 dark:border-neutral-800/90 bg-white dark:bg-black flex-col h-full select-none shrink-0 z-20">
      <div className="px-2.5 py-2 border-b border-neutral-200/80 dark:border-neutral-900 flex items-center justify-between gap-1.5">
        <div className="flex items-center p-0.5 rounded-lg bg-neutral-100 dark:bg-neutral-900 flex-1">
          <button
            onClick={() => setInspectorTab('properties')}
            className={`flex-1 py-1 rounded-md text-[10px] font-semibold uppercase tracking-wider cursor-pointer transition-colors ${
              inspectorTab === 'properties'
                ? 'bg-white dark:bg-neutral-800 text-neutral-950 dark:text-white shadow-xs'
                : 'text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200'
            }`}
          >
            {selectedBlock ? 'Text' : selectedObj ? selectedObj.type.slice(0, 8) : 'Style'}
          </button>
          <button
            onClick={() => setInspectorTab('elements')}
            className={`flex-1 py-1 rounded-md text-[10px] font-semibold uppercase tracking-wider cursor-pointer transition-colors ${
              inspectorTab === 'elements'
                ? 'bg-white dark:bg-neutral-800 text-neutral-950 dark:text-white shadow-xs'
                : 'text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200'
            }`}
          >
            Items ({pageElements.length})
          </button>
        </div>
        <button onClick={() => store.setRightSidebarOpen(false)} className="tap-btn p-1 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-900 cursor-pointer" title="Collapse Inspector">
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto">{inspectorTab === 'properties' ? bodyContent : elementsBody}</div>
    </aside>
  );
};
