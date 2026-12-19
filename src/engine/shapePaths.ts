import type { ShapeKind } from '../types/pdf';

export interface ShapeDefinition {
  kind: ShapeKind;
  label: string;
  category: 'Basic' | 'Lines' | 'Arrows' | 'Geometry' | 'Symbols' | 'Callouts' | 'Flowchart' | 'Advanced';
  defaultStrokeStyle?: 'solid' | 'dashed' | 'dotted' | 'double';
  isLineOnly?: boolean;
}

export const SHAPE_LIBRARY: ShapeDefinition[] = [
  // Basic
  { kind: 'rectangle', label: 'Rectangle', category: 'Basic' },
  { kind: 'rounded-rect', label: 'Rounded Rect', category: 'Basic' },
  { kind: 'square', label: 'Square', category: 'Basic' },
  { kind: 'circle', label: 'Circle', category: 'Basic' },
  { kind: 'ellipse', label: 'Ellipse', category: 'Basic' },
  // Lines
  { kind: 'line', label: 'Straight Line', category: 'Lines', isLineOnly: true },
  { kind: 'dashed-line', label: 'Dashed Line', category: 'Lines', defaultStrokeStyle: 'dashed', isLineOnly: true },
  { kind: 'dotted-line', label: 'Dotted Line', category: 'Lines', defaultStrokeStyle: 'dotted', isLineOnly: true },
  { kind: 'curved-line', label: 'Curved Line', category: 'Lines', isLineOnly: true },
  // Arrows
  { kind: 'arrow', label: 'Single Arrow', category: 'Arrows', isLineOnly: true },
  { kind: 'double-arrow', label: 'Double Arrow', category: 'Arrows', isLineOnly: true },
  { kind: 'curved-arrow', label: 'Curved Arrow', category: 'Arrows', isLineOnly: true },
  // Geometry
  { kind: 'triangle', label: 'Triangle', category: 'Geometry' },
  { kind: 'pentagon', label: 'Pentagon', category: 'Geometry' },
  { kind: 'hexagon', label: 'Hexagon', category: 'Geometry' },
  { kind: 'octagon', label: 'Octagon', category: 'Geometry' },
  // Symbols
  { kind: 'star', label: '5-Point Star', category: 'Symbols' },
  { kind: 'heart', label: 'Heart', category: 'Symbols' },
  { kind: 'cross', label: 'Cross (X)', category: 'Symbols', isLineOnly: true },
  { kind: 'plus', label: 'Plus (+)', category: 'Symbols' },
  { kind: 'minus', label: 'Minus (-)', category: 'Symbols' },
  // Callouts
  { kind: 'speech-bubble', label: 'Speech Bubble', category: 'Callouts' },
  { kind: 'thought-bubble', label: 'Thought Bubble', category: 'Callouts' },
  { kind: 'callout', label: 'Box Callout', category: 'Callouts' },
  // Flowchart
  { kind: 'flow-process', label: 'Process', category: 'Flowchart' },
  { kind: 'flow-decision', label: 'Decision', category: 'Flowchart' },
  { kind: 'flow-terminator', label: 'Terminator', category: 'Flowchart' },
  { kind: 'flow-document', label: 'Document', category: 'Flowchart' },
  // Advanced
  { kind: 'cloud', label: 'Cloud', category: 'Advanced' },
  { kind: 'bezier', label: 'Bezier Curve', category: 'Advanced', isLineOnly: true },
];

function regularPolygonPath(sides: number, w: number, h: number, rotationDeg = -90): string {
  const cx = w / 2;
  const cy = h / 2;
  const rx = w / 2;
  const ry = h / 2;
  const pts: string[] = [];
  for (let i = 0; i < sides; i++) {
    const angle = ((rotationDeg + (360 / sides) * i) * Math.PI) / 180;
    const x = cx + rx * Math.cos(angle);
    const y = cy + ry * Math.sin(angle);
    pts.push(`${i === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`);
  }
  return `${pts.join(' ')} Z`;
}

function roundedRectPath(w: number, h: number, r: number): string {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  if (rad <= 0.1) {
    return `M 0 0 L ${w} 0 L ${w} ${h} L 0 ${h} Z`;
  }
  return [
    `M ${rad} 0`,
    `L ${w - rad} 0`,
    `Q ${w} 0 ${w} ${rad}`,
    `L ${w} ${h - rad}`,
    `Q ${w} ${h} ${w - rad} ${h}`,
    `L ${rad} ${h}`,
    `Q 0 ${h} 0 ${h - rad}`,
    `L 0 ${rad}`,
    `Q 0 0 ${rad} 0`,
    'Z',
  ].join(' ');
}

function ellipsePath(w: number, h: number): string {
  const cx = w / 2;
  const cy = h / 2;
  const rx = w / 2;
  const ry = h / 2;
  // Cubic bezier approximation of ellipse (kappa = 0.5522847498)
  const kx = rx * 0.5522847498;
  const ky = ry * 0.5522847498;
  return [
    `M ${cx} 0`,
    `C ${cx + kx} 0 ${w} ${cy - ky} ${w} ${cy}`,
    `C ${w} ${cy + ky} ${cx + kx} ${h} ${cx} ${h}`,
    `C ${cx - kx} ${h} 0 ${cy + ky} 0 ${cy}`,
    `C 0 ${cy - ky} ${cx - kx} 0 ${cx} 0`,
    'Z',
  ].join(' ');
}

/**
 * Generates an SVG path string in local top-left space [0..w, 0..h]
 * compatible with BOTH browser <svg><path d=.../></svg> and pdf-lib drawSvgPath!
 */
export function buildShapeSvgPath(
  kind: ShapeKind,
  w: number,
  h: number,
  cornerRadius = 0,
  customPoints?: Array<{ x: number; y: number }>
): string {
  const sw = Math.max(4, w);
  const sh = Math.max(4, h);

  switch (kind) {
    case 'rectangle':
    case 'square':
    case 'flow-process':
      return roundedRectPath(sw, sh, cornerRadius);

    case 'rounded-rect':
      return roundedRectPath(sw, sh, Math.max(cornerRadius, Math.min(sw, sh) * 0.18));

    case 'flow-terminator':
      return roundedRectPath(sw, sh, Math.min(sw, sh) * 0.5);

    case 'circle':
    case 'ellipse':
      return ellipsePath(sw, sh);

    case 'line':
    case 'dashed-line':
    case 'dotted-line':
      return `M 0 ${sh / 2} L ${sw} ${sh / 2}`;

    case 'curved-line':
      return `M 0 ${sh * 0.85} Q ${sw * 0.5} ${-sh * 0.25} ${sw} ${sh * 0.85}`;

    case 'arrow': {
      const head = Math.min(18, sw * 0.28, sh * 0.45);
      const mid = sh / 2;
      return `M 0 ${mid} L ${sw} ${mid} M ${sw - head} ${mid - head * 0.65} L ${sw} ${mid} L ${sw - head} ${mid + head * 0.65}`;
    }

    case 'double-arrow': {
      const head = Math.min(18, sw * 0.24, sh * 0.45);
      const mid = sh / 2;
      return [
        `M 0 ${mid} L ${sw} ${mid}`,
        `M ${head} ${mid - head * 0.65} L 0 ${mid} L ${head} ${mid + head * 0.65}`,
        `M ${sw - head} ${mid - head * 0.65} L ${sw} ${mid} L ${sw - head} ${mid + head * 0.65}`,
      ].join(' ');
    }

    case 'curved-arrow': {
      const head = Math.min(16, sw * 0.22);
      return [
        `M 4 ${sh * 0.8} Q ${sw * 0.5} ${sh * 0.05} ${sw - 4} ${sh * 0.65}`,
        `M ${sw - 4 - head} ${sh * 0.65 - head * 0.55} L ${sw - 4} ${sh * 0.65} L ${sw - 4 - head * 0.35} ${sh * 0.65 - head * 1.15}`,
      ].join(' ');
    }

    case 'triangle':
      return `M ${sw / 2} 0 L ${sw} ${sh} L 0 ${sh} Z`;

    case 'flow-decision':
      return `M ${sw / 2} 0 L ${sw} ${sh / 2} L ${sw / 2} ${sh} L 0 ${sh / 2} Z`;

    case 'pentagon':
      return regularPolygonPath(5, sw, sh, -90);

    case 'hexagon':
      return regularPolygonPath(6, sw, sh, 0);

    case 'octagon':
      return regularPolygonPath(8, sw, sh, -67.5);

    case 'star': {
      const cx = sw / 2;
      const cy = sh / 2;
      const outerRx = sw / 2;
      const outerRy = sh / 2;
      const innerRx = outerRx * 0.4;
      const innerRy = outerRy * 0.4;
      const pts: string[] = [];
      for (let i = 0; i < 10; i++) {
        const rX = i % 2 === 0 ? outerRx : innerRx;
        const rY = i % 2 === 0 ? outerRy : innerRy;
        const angle = ((-90 + i * 36) * Math.PI) / 180;
        pts.push(`${i === 0 ? 'M' : 'L'} ${(cx + rX * Math.cos(angle)).toFixed(2)} ${(cy + rY * Math.sin(angle)).toFixed(2)}`);
      }
      return `${pts.join(' ')} Z`;
    }

    case 'heart':
      return [
        `M ${sw * 0.5} ${sh * 0.92}`,
        `C ${sw * 0.15} ${sh * 0.68} 0 ${sh * 0.42} 0 ${sh * 0.28}`,
        `C 0 ${sh * 0.1} ${sw * 0.14} 0 ${sw * 0.28} 0`,
        `C ${sw * 0.38} 0 ${sw * 0.46} ${sh * 0.08} ${sw * 0.5} ${sh * 0.18}`,
        `C ${sw * 0.54} ${sh * 0.08} ${sw * 0.62} 0 ${sw * 0.72} 0`,
        `C ${sw * 0.86} 0 ${sw} ${sh * 0.1} ${sw} ${sh * 0.28}`,
        `C ${sw} ${sh * 0.42} ${sw * 0.85} ${sh * 0.68} ${sw * 0.5} ${sh * 0.92}`,
        'Z',
      ].join(' ');

    case 'cross':
      return `M 4 4 L ${sw - 4} ${sh - 4} M ${sw - 4} 4 L 4 ${sh - 4}`;

    case 'plus': {
      const tX = sw * 0.35;
      const tY = sh * 0.35;
      return `M ${tX} 0 L ${sw - tX} 0 L ${sw - tX} ${tY} L ${sw} ${tY} L ${sw} ${sh - tY} L ${sw - tX} ${sh - tY} L ${sw - tX} ${sh} L ${tX} ${sh} L ${tX} ${sh - tY} L 0 ${sh - tY} L 0 ${tY} L ${tX} ${tY} Z`;
    }

    case 'minus':
      return `M 0 ${sh * 0.35} L ${sw} ${sh * 0.35} L ${sw} ${sh * 0.65} L 0 ${sh * 0.65} Z`;

    case 'speech-bubble': {
      const r = Math.min(12, sw * 0.12, sh * 0.15);
      const bh = sh * 0.76;
      return [
        `M ${r} 0 L ${sw - r} 0 Q ${sw} 0 ${sw} ${r}`,
        `L ${sw} ${bh - r} Q ${sw} ${bh} ${sw - r} ${bh}`,
        `L ${sw * 0.42} ${bh} L ${sw * 0.22} ${sh} L ${sw * 0.26} ${bh}`,
        `L ${r} ${bh} Q 0 ${bh} 0 ${bh - r} L 0 ${r} Q 0 0 ${r} 0 Z`,
      ].join(' ');
    }

    case 'thought-bubble':
    case 'cloud':
      return [
        `M ${sw * 0.25} ${sh * 0.75}`,
        `C ${sw * 0.08} ${sh * 0.75} 0 ${sh * 0.62} ${sw * 0.04} ${sh * 0.48}`,
        `C ${sw * 0.02} ${sh * 0.3} ${sw * 0.16} ${sh * 0.18} ${sw * 0.3} ${sh * 0.22}`,
        `C ${sw * 0.36} ${sh * 0.04} ${sw * 0.62} ${sh * 0.04} ${sw * 0.68} ${sh * 0.2}`,
        `C ${sw * 0.84} ${sh * 0.16} ${sw} ${sh * 0.3} ${sw * 0.96} ${sh * 0.46}`,
        `C ${sw} ${sh * 0.62} ${sw * 0.88} ${sh * 0.75} ${sw * 0.74} ${sh * 0.75}`,
        `C ${sw * 0.66} ${sh * 0.86} ${sw * 0.36} ${sh * 0.86} ${sw * 0.25} ${sh * 0.75} Z`,
      ].join(' ');

    case 'callout':
      return `M 0 0 L ${sw} 0 L ${sw} ${sh * 0.78} L ${sw * 0.34} ${sh * 0.78} L ${sw * 0.15} ${sh} L ${sw * 0.2} ${sh * 0.78} L 0 ${sh * 0.78} Z`;

    case 'flow-document':
      return [
        `M 0 0 L ${sw} 0 L ${sw} ${sh * 0.82}`,
        `Q ${sw * 0.75} ${sh * 0.68} ${sw * 0.5} ${sh * 0.84}`,
        `Q ${sw * 0.25} ${sh} 0 ${sh * 0.86} Z`,
      ].join(' ');

    case 'bezier': {
      if (customPoints && customPoints.length >= 2) {
        let d = `M ${customPoints[0].x} ${customPoints[0].y}`;
        for (let i = 1; i < customPoints.length; i++) {
          const prev = customPoints[i - 1];
          const curr = customPoints[i];
          const mx = (prev.x + curr.x) / 2;
          const my = (prev.y + curr.y) / 2;
          d += ` Q ${prev.x} ${prev.y} ${mx} ${my}`;
        }
        const last = customPoints[customPoints.length - 1];
        d += ` L ${last.x} ${last.y}`;
        return d;
      }
      return `M 0 ${sh * 0.8} C ${sw * 0.3} ${sh * 0.05} ${sw * 0.7} ${sh * 0.95} ${sw} ${sh * 0.2}`;
    }

    default:
      return roundedRectPath(sw, sh, cornerRadius);
  }
}

export function isShapeLineOnly(kind: ShapeKind): boolean {
  return Boolean(SHAPE_LIBRARY.find((s) => s.kind === kind)?.isLineOnly);
}

export function buildSmoothFreehandPath(points: Array<{ x: number; y: number }>, smooth = true): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)} L ${(points[0].x + 0.5).toFixed(1)} ${(points[0].y + 0.5).toFixed(1)}`;
  }
  if (!smooth || points.length === 2) {
    return points
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
  }
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const midX = (points[i].x + points[i + 1].x) / 2;
    const midY = (points[i].y + points[i + 1].y) / 2;
    d += ` Q ${points[i].x.toFixed(1)} ${points[i].y.toFixed(1)} ${midX.toFixed(1)} ${midY.toFixed(1)}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
  return d;
}
