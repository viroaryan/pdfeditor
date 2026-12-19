export type ToolId =
  | 'select'
  | 'hand'
  | 'edit-text'
  | 'add-text'
  | 'eraser'
  | 'whiteout'
  | 'redact'
  | 'shape'
  | 'draw'
  | 'image'
  | 'crop'
  | 'highlight'
  | 'underline'
  | 'squiggly'
  | 'strikethrough'
  | 'comment'
  | 'stamp'
  | 'signature'
  | 'form'
  | 'link'
  | 'table'
  | 'measure'
  | 'loupe'
  | 'checkmark';

export type RibbonTabId =
  | 'file'
  | 'edit'
  | 'view'
  | 'insert'
  | 'annotate'
  | 'organize'
  | 'forms'
  | 'protect'
  | 'convert'
  | 'ai';

export type SidebarPanelId =
  | 'thumbnails'
  | 'bookmarks'
  | 'layers'
  | 'attachments'
  | 'comments'
  | 'search'
  | 'inspector'
  | 'ai'
  | 'versions';

export type ViewMode = 'single' | 'double' | 'continuous';
export type ColorMode = 'normal' | 'night' | 'sepia';
export type UnitType = 'pt' | 'mm' | 'cm' | 'in';

export type ShapeKind =
  | 'rectangle'
  | 'rounded-rect'
  | 'square'
  | 'circle'
  | 'ellipse'
  | 'line'
  | 'dashed-line'
  | 'dotted-line'
  | 'curved-line'
  | 'arrow'
  | 'double-arrow'
  | 'curved-arrow'
  | 'triangle'
  | 'pentagon'
  | 'hexagon'
  | 'octagon'
  | 'star'
  | 'heart'
  | 'cross'
  | 'plus'
  | 'minus'
  | 'speech-bubble'
  | 'thought-bubble'
  | 'callout'
  | 'flow-process'
  | 'flow-decision'
  | 'flow-terminator'
  | 'flow-document'
  | 'cloud'
  | 'bezier';

export type DrawSubTool = 'pencil' | 'brush' | 'pen' | 'highlighter' | 'eraser-brush';
export type EraserSubTool = 'object' | 'rect' | 'circle' | 'freehand';
export type TextSubTool = 'box' | 'single' | 'callout' | 'vertical' | 'curved' | 'bullet' | 'numbered' | 'comb';
export type FormFieldKind =
  | 'text'
  | 'multiline'
  | 'checkbox'
  | 'radio'
  | 'dropdown'
  | 'listbox'
  | 'button'
  | 'date'
  | 'signature'
  | 'image';

export type StampPreset =
  | 'APPROVED'
  | 'REJECTED'
  | 'DRAFT'
  | 'CONFIDENTIAL'
  | 'REVIEWED'
  | 'FINAL'
  | 'COPY'
  | 'VOID'
  | 'DYNAMIC';

export interface PageMeta {
  index: number;
  width: number;
  height: number;
  rotation: number;
  label: string;
}

export interface ExtractedTextBlock {
  id: string;
  pageIndex: number;
  originalText: string;
  text: string;
  originalBbox: [number, number, number, number]; // [x, y, w, h] in top-left PDF pts
  x: number;
  y: number;
  width: number;
  height: number;
  fontName: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: 'normal' | 'bold';
  fontStyle: 'normal' | 'italic';
  color: string;
  backgroundColor: string; // 'transparent' or hex
  underline: boolean;
  strikethrough: boolean;
  superscript: boolean;
  subscript: boolean;
  textAlign: 'left' | 'center' | 'right' | 'justify';
  lineHeight: number;
  letterSpacing: number;
  paragraphSpacing: number;
  indent: number;
  rotation: number;
  opacity: number;
  direction: 'ltr' | 'rtl';
  modified: boolean;
  deleted: boolean;
}

export interface BaseCanvasObject {
  id: string;
  pageIndex: number;
  layerId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  opacity: number;
  locked: boolean;
  visible: boolean;
  groupId?: string;
  zIndex: number;
}

export interface NewTextObject extends BaseCanvasObject {
  type: 'text';
  subKind: TextSubTool;
  text: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: 'normal' | 'bold';
  fontStyle: 'normal' | 'italic';
  color: string;
  backgroundColor: string;
  borderColor: string;
  borderWidth: number;
  borderRadius: number;
  padding: number;
  underline: boolean;
  strikethrough: boolean;
  superscript: boolean;
  subscript: boolean;
  textAlign: 'left' | 'center' | 'right' | 'justify';
  lineHeight: number;
  letterSpacing: number;
  direction: 'ltr' | 'rtl';
  autoFit: boolean;
  curveRadius?: number;
  combCells?: number;
}

export interface ShapeObject extends BaseCanvasObject {
  type: 'shape';
  shapeKind: ShapeKind;
  strokeColor: string;
  strokeWidth: number;
  strokeOpacity: number;
  strokeStyle: 'solid' | 'dashed' | 'dotted' | 'double';
  lineCap: 'butt' | 'round' | 'square';
  lineJoin: 'miter' | 'round' | 'bevel';
  fillColor: string;
  fillOpacity: number;
  gradientTo?: string;
  gradientAngle?: number;
  cornerRadius: number;
  shadow: boolean;
  shadowColor: string;
  shadowBlur: number;
  points?: Array<{ x: number; y: number }>; // normalized 0..1 or relative pts for bezier/curved
  label?: string;
}

export interface DrawingObject extends BaseCanvasObject {
  type: 'drawing';
  subTool: DrawSubTool;
  points: Array<{ x: number; y: number; pressure?: number }>; // page coordinates
  strokeColor: string;
  strokeWidth: number;
  smooth: boolean;
}

export interface ImageFilters {
  brightness: number; // 0..200 (100 normal)
  contrast: number; // 0..200
  saturation: number; // 0..200
  grayscale: boolean;
  blur: number; // 0..10
  sharpen: boolean;
  removeBgThreshold: number; // 0 = off, 1..100 removes near-white bg
}

export interface ImageObject extends BaseCanvasObject {
  type: 'image';
  src: string; // data URL
  name: string;
  naturalWidth: number;
  naturalHeight: number;
  flipH: boolean;
  flipV: boolean;
  lockAspectRatio: boolean;
  borderColor: string;
  borderWidth: number;
  borderRadius: number;
  shadow: boolean;
  maskShape: 'none' | 'circle' | 'rounded' | 'ellipse';
  cropRect: { x: number; y: number; w: number; h: number }; // 0..1 normalized
  filters: ImageFilters;
}

export interface WhiteoutObject extends BaseCanvasObject {
  type: 'whiteout';
  fillColor: string;
  borderColor: string;
  borderWidth: number;
  mode: 'rect' | 'circle' | 'freehand';
  points?: Array<{ x: number; y: number }>;
}

export interface RedactionObject extends BaseCanvasObject {
  type: 'redaction';
  fillColor: string;
  overlayText: string;
  reason: string;
  author: string;
  createdAt: string;
  applied: boolean;
  targetSnippet?: string;
}

export interface CommentReply {
  id: string;
  author: string;
  text: string;
  createdAt: string;
}

export interface AnnotationObject extends BaseCanvasObject {
  type: 'annotation';
  annotKind: 'highlight' | 'underline' | 'squiggly' | 'strikethrough' | 'sticky' | 'callout' | 'stamp';
  color: string;
  text: string;
  author: string;
  createdAt: string;
  status: 'open' | 'resolved';
  replies: CommentReply[];
  stampPreset?: StampPreset;
  stampImageSrc?: string;
}

export interface FormFieldObject extends BaseCanvasObject {
  type: 'form-field';
  fieldKind: FormFieldKind;
  name: string;
  label: string;
  value: string;
  defaultValue: string;
  checked?: boolean;
  options?: string[];
  groupName?: string;
  maxLength?: number;
  required: boolean;
  readOnly: boolean;
  fontSize: number;
  fontFamily: string;
  textColor: string;
  borderColor: string;
  backgroundColor: string;
  validationRegex?: string;
  inputMask?: string;
  formula?: string; // e.g., SUM(field1, field2)
  tabOrder: number;
  dateFormat?: string;
  buttonAction?: 'submit' | 'reset' | 'print' | 'custom';
}

export interface LinkObject extends BaseCanvasObject {
  type: 'link';
  linkKind: 'url' | 'email' | 'page' | 'file';
  target: string;
  openInNewTab: boolean;
  borderColor: string;
  highlightOnHover: boolean;
}

export interface TableCell {
  text: string;
  bgColor: string;
  textColor: string;
  align: 'left' | 'center' | 'right';
  bold: boolean;
  colSpan?: number;
  rowSpan?: number;
  hidden?: boolean;
}

export interface TableObject extends BaseCanvasObject {
  type: 'table';
  rows: number;
  cols: number;
  cells: TableCell[][];
  borderColor: string;
  borderWidth: number;
  fontSize: number;
  fontFamily: string;
}

export interface SignatureObject extends BaseCanvasObject {
  type: 'signature';
  src: string; // PNG data URL
  kind: 'drawn' | 'typed' | 'uploaded';
  signerName: string;
  signedAt: string;
  reason: string;
  isInitials: boolean;
  showMetadataStamp: boolean;
  certificateFingerprint?: string;
}

export interface MeasurementObject extends BaseCanvasObject {
  type: 'measurement';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  unit: UnitType;
  color: string;
}

export type CanvasObject =
  | NewTextObject
  | ShapeObject
  | DrawingObject
  | ImageObject
  | WhiteoutObject
  | RedactionObject
  | AnnotationObject
  | FormFieldObject
  | LinkObject
  | TableObject
  | SignatureObject
  | MeasurementObject;

export interface LayerItem {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  opacity: number;
  isPdfOcg?: boolean;
  ocgIndex?: number;
}

export interface BookmarkItem {
  id: string;
  title: string;
  pageIndex: number;
  uri?: string;
  children: BookmarkItem[];
  open: boolean;
}

export interface AttachmentItem {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
  data?: Uint8Array;
  createdAt?: string;
}

export interface PdfMetadata {
  title: string;
  author: string;
  subject: string;
  keywords: string;
  creator: string;
  producer: string;
  language: string;
  creationDate?: string;
  modDate?: string;
}

export interface PdfPermissions {
  print: boolean;
  copy: boolean;
  edit: boolean;
  annotate: boolean;
  form: boolean;
  accessibility: boolean;
  assemble: boolean;
}

export interface RedactionAuditEntry {
  id: string;
  pageIndex: number;
  rect: [number, number, number, number];
  reason: string;
  author: string;
  appliedAt: string;
  snippet: string;
}

export interface VersionCheckpoint {
  id: string;
  label: string;
  createdAt: string;
  pdfBytes: Uint8Array;
  objectCount: number;
  pageCount: number;
}

export interface SavedSignature {
  id: string;
  name: string;
  src: string;
  kind: 'drawn' | 'typed' | 'uploaded';
  isInitials: boolean;
  createdAt: string;
}

export interface CustomFontEntry {
  id: string;
  name: string;
  fileName: string;
  bytes: Uint8Array;
}

export interface SearchMatch {
  id: string;
  pageIndex: number;
  snippet: string;
  matchText: string;
  bbox: [number, number, number, number]; // [x, y, w, h]
  blockId?: string;
}

export interface HistorySnapshot {
  objects: CanvasObject[];
  extractedTexts: Record<number, ExtractedTextBlock[]>;
  bookmarks: BookmarkItem[];
  layers: LayerItem[];
}

export interface DocumentTab {
  id: string;
  name: string;
  pdfBytes: Uint8Array;
  version: number; // incremented whenever pdfBytes changes to refresh renders
  pageCount: number;
  currentPage: number;
  pages: PageMeta[];
  extractedTexts: Record<number, ExtractedTextBlock[]>;
  objects: CanvasObject[];
  layers: LayerItem[];
  activeLayerId: string;
  bookmarks: BookmarkItem[];
  attachments: AttachmentItem[];
  metadata: PdfMetadata;
  permissions: PdfPermissions;
  redactionAudit: RedactionAuditEntry[];
  checkpoints: VersionCheckpoint[];
  wasRepaired: boolean;
  isEncrypted: boolean;
  dirty: boolean;
  lastSavedAt: number;
  history: HistorySnapshot[];
  historyIndex: number;
}

export interface WatermarkConfig {
  kind: 'text' | 'image';
  text: string;
  imageSrc?: string;
  fontSize: number;
  color: string;
  opacity: number;
  rotation: number;
  position: 'center' | 'tiled' | 'top' | 'bottom';
  pageRange: string; // e.g. 'all' or '1-3,5'
}

export interface HeaderFooterConfig {
  headerLeft: string;
  headerCenter: string;
  headerRight: string;
  footerLeft: string;
  footerCenter: string;
  footerRight: string;
  fontSize: number;
  color: string;
  margin: number;
  startPage: number;
}

export interface BatesConfig {
  prefix: string;
  suffix: string;
  startNumber: number;
  digits: number;
  position: 'bottom-right' | 'bottom-left' | 'bottom-center' | 'top-right' | 'top-left';
  fontSize: number;
  color: string;
}

export interface SecurityOptions {
  userPassword?: string;
  ownerPassword?: string;
  encryptAes256: boolean;
  allowPrint: boolean;
  allowCopy: boolean;
  allowEdit: boolean;
  allowAnnotate: boolean;
  allowForm: boolean;
  sanitizeMetadata: boolean;
  removeJavaScript: boolean;
  removeAttachments: boolean;
  flattenAnnotations: boolean;
  flattenForms: boolean;
  linearize: boolean;
  compress: boolean;
}

export interface AccessibilityIssue {
  id: string;
  severity: 'error' | 'warning' | 'info' | 'pass';
  rule: string;
  message: string;
  pageIndex?: number;
  fixable?: boolean;
}

export interface PdfInspectionReport {
  pdfVersion: string;
  objectCount: number;
  pageCount: number;
  fileSizeBytes: number;
  wasRepaired: boolean;
  isEncrypted: boolean;
  isTagged: boolean;
  hasJavaScript: boolean;
  fontsOnPage: Array<{ name: string; embedded: boolean; type: string }>;
  imagesOnPage: number;
  annotationsOnPage: number;
  widgetsOnPage: number;
  linksOnPage: number;
  contentStreamPreview: string;
  trailerSummary: string;
}
