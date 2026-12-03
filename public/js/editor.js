// 32×32 pixel editor on a plain canvas.
// Tools: pencil, eraser, fill, eyedropper. Undo/redo via full-grid snapshots.
// The grid sits inside the canvas with a margin for axis markers, and can be
// zoomed (Ctrl/⌘+scroll, pinch, or the zoom buttons) and panned (scroll,
// right/middle-drag, or two-finger drag) when zoomed in.
import { SIZE, emptyPixels } from './pixels.js';

const UNDO_LIMIT = 100;
const MARGIN = { left: 28, top: 24, right: 14, bottom: 14 }; // CSS px around the grid
const BAR = { gap: 4, size: 7 }; // scrollbars in the right/bottom margin, shown when zoomed in
const MARKS = [1, 6, 11, 16, 21, 26, 31];
const ALL_MARKS = Array.from({ length: SIZE }, (_, i) => i + 1);
const UNIT_MARK_CELL = 20; // CSS px per cell at which every cell gets a marker
const MIN_ZOOM = 1;
const MAX_ZOOM = 8;

export class Editor {
  constructor(canvas, { onChange, onColorPick, onViewChange, onHistoryChange } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.pixels = emptyPixels();
    this.tool = 'pencil';
    this.color = [0, 0, 0];
    this.showGrid = true;
    this.undoStack = [];
    this.redoStack = [];
    this.onChange = onChange || (() => {});
    this.onColorPick = onColorPick || (() => {});
    this.onViewChange = onViewChange || (() => {});
    this.onHistoryChange = onHistoryChange || (() => {}); // undo/redo availability changed
    this.pointerId = null;
    this.last = null;
    this.before = null;

    // View state (CSS px). ox/oy offset the grid inside its area when zoomed.
    this.cssSize = 0;
    this.zoom = 1;
    this.ox = 0;
    this.oy = 0;
    this.pointers = new Map(); // active pointers, for pinch
    this.gesture = null; // { kind: 'pinch' | 'pan' | 'scroll', ... }

    // Offscreen 32×32 canvas holding the actual image.
    this.src = document.createElement('canvas');
    this.src.width = this.src.height = SIZE;
    this.srcCtx = this.src.getContext('2d');

    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointermove', (e) => this.move(e));
    canvas.addEventListener('pointerup', (e) => this.up(e));
    canvas.addEventListener('pointercancel', (e) => this.up(e, true));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('wheel', (e) => this.wheel(e), { passive: false });

    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }

  load(pixels) {
    this.pixels = new Uint8ClampedArray(pixels);
    this.undoStack = [];
    this.redoStack = [];
    this.render();
    this.onHistoryChange();
  }

  // --- history ---------------------------------------------------------
  snapshot() {
    return new Uint8ClampedArray(this.pixels);
  }

  commit(before) {
    if (same(before, this.pixels)) return;
    this.undoStack.push(before);
    if (this.undoStack.length > UNDO_LIMIT) this.undoStack.shift();
    this.redoStack = [];
    this.onChange();
    this.onHistoryChange();
  }

  undo() {
    if (!this.undoStack.length) return;
    this.redoStack.push(this.snapshot());
    this.pixels = this.undoStack.pop();
    this.render();
    this.onChange();
    this.onHistoryChange();
  }

  redo() {
    if (!this.redoStack.length) return;
    this.undoStack.push(this.snapshot());
    this.pixels = this.redoStack.pop();
    this.render();
    this.onChange();
    this.onHistoryChange();
  }

  clear() {
    const before = this.snapshot();
    this.pixels = emptyPixels();
    this.render();
    this.commit(before);
  }

  // --- pixel ops -------------------------------------------------------
  set(x, y, rgba) {
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
    const i = (y * SIZE + x) * 4;
    this.pixels[i] = rgba[0];
    this.pixels[i + 1] = rgba[1];
    this.pixels[i + 2] = rgba[2];
    this.pixels[i + 3] = rgba[3];
  }

  get(x, y) {
    const i = (y * SIZE + x) * 4;
    return [this.pixels[i], this.pixels[i + 1], this.pixels[i + 2], this.pixels[i + 3]];
  }

  paintColor() {
    return this.tool === 'eraser' ? [0, 0, 0, 0] : [...this.color, 255];
  }

  // Bresenham: fills every cell between two pointer samples so fast strokes have no gaps.
  line(x0, y0, x1, y1, rgba) {
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      this.set(x0, y0, rgba);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }

  fill(x, y, rgba) {
    const target = this.get(x, y);
    if (target.every((v, i) => v === rgba[i])) return;
    const stack = [[x, y]];
    while (stack.length) {
      const [cx, cy] = stack.pop();
      if (cx < 0 || cy < 0 || cx >= SIZE || cy >= SIZE) continue;
      const c = this.get(cx, cy);
      if (!c.every((v, i) => v === target[i])) continue;
      this.set(cx, cy, rgba);
      stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
    }
  }

  // --- view ------------------------------------------------------------
  // The square area the grid is drawn into (CSS px, canvas-relative).
  area() {
    const w = Math.max(0, Math.min(this.cssSize - MARGIN.left - MARGIN.right, this.cssSize - MARGIN.top - MARGIN.bottom));
    return { x: MARGIN.left, y: MARGIN.top, w };
  }

  cellSize() {
    return (this.area().w / SIZE) * this.zoom;
  }

  resize() {
    const size = this.canvas.clientWidth;
    if (!size) return;
    const oldW = this.area().w;
    const dpr = window.devicePixelRatio || 1;
    this.cssSize = size;
    this.dpr = dpr;
    const px = Math.round(size * dpr);
    if (this.canvas.width !== px) this.canvas.width = this.canvas.height = px;
    // Keep the same part of the drawing in view when the canvas changes size.
    if (oldW) {
      const k = this.area().w / oldW;
      this.ox *= k;
      this.oy *= k;
    }
    this.clampPan();
    this.render();
  }

  clampPan() {
    const { w } = this.area();
    const min = w - w * this.zoom;
    this.ox = Math.min(0, Math.max(min, this.ox));
    this.oy = Math.min(0, Math.max(min, this.oy));
  }

  // Scrollbar geometry (CSS px). Thumb length is the visible fraction of the grid,
  // its position how far the view is scrolled. Null at 100%, when there is nothing to scroll.
  scrollbars() {
    if (this.zoom <= 1) return null;
    const a = this.area();
    const len = a.w / this.zoom;
    const at = BAR.gap + a.w; // offset from the area's top/left to the bar
    return {
      x: { track: { x: a.x, y: a.y + at, w: a.w, h: BAR.size }, thumb: { x: a.x - this.ox / this.zoom, y: a.y + at, w: len, h: BAR.size } },
      y: { track: { x: a.x + at, y: a.y, w: BAR.size, h: a.w }, thumb: { x: a.x + at, y: a.y - this.oy / this.zoom, w: BAR.size, h: len } },
    };
  }

  // Zoom by `factor`, keeping the point (px, py) (canvas CSS px) fixed. Defaults to the grid centre.
  zoomBy(factor, px, py) {
    const a = this.area();
    if (px === undefined) { px = a.x + a.w / 2; py = a.y + a.w / 2; }
    const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.zoom * factor));
    if (z === this.zoom) return;
    const k = z / this.zoom;
    this.ox = px - a.x - (px - a.x - this.ox) * k;
    this.oy = py - a.y - (py - a.y - this.oy) * k;
    this.zoom = z;
    this.clampPan();
    this.render();
    this.onViewChange(this.zoom);
  }

  resetZoom() {
    this.zoom = 1;
    this.ox = this.oy = 0;
    this.render();
    this.onViewChange(this.zoom);
  }

  panBy(dx, dy) {
    this.ox += dx;
    this.oy += dy;
    this.clampPan();
    this.render();
  }

  // Move a scrollbar thumb so its start is at `pos` (CSS px), panning the view to match.
  scrollThumbTo(axis, pos) {
    const a = this.area();
    const o = -(pos - (axis === 'x' ? a.x : a.y)) * this.zoom;
    if (axis === 'x') this.ox = o; else this.oy = o;
    this.clampPan();
    this.render();
  }

  wheel(e) {
    const [px, py] = this.local(e);
    if (e.ctrlKey || e.metaKey) {
      // Ctrl/⌘+wheel, and trackpad pinch (which browsers report as ctrl+wheel).
      e.preventDefault();
      const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      this.zoomBy(Math.exp(-delta * 0.01), px, py);
    } else if (this.zoom > 1) {
      // Plain scroll pans while zoomed in; otherwise the page scrolls as usual.
      e.preventDefault();
      this.panBy(-e.deltaX, -e.deltaY);
    }
  }

  // --- pointer ---------------------------------------------------------
  local(e) {
    const r = this.canvas.getBoundingClientRect();
    return [e.clientX - r.left - this.canvas.clientLeft, e.clientY - r.top - this.canvas.clientTop];
  }

  // Cell under the pointer, or null outside the grid (unless clamp is set).
  cellAt(e, clamp = false) {
    const [px, py] = this.local(e);
    const a = this.area();
    if (!clamp && (px < a.x || py < a.y || px >= a.x + a.w || py >= a.y + a.w)) return null;
    const c = this.cellSize();
    const x = Math.floor((px - a.x - this.ox) / c);
    const y = Math.floor((py - a.y - this.oy) / c);
    if (clamp) return [Math.min(SIZE - 1, Math.max(0, x)), Math.min(SIZE - 1, Math.max(0, y))];
    return x < 0 || y < 0 || x >= SIZE || y >= SIZE ? null : [x, y];
  }

  // Cancel an in-progress stroke (e.g. a second finger turned it into a pinch).
  abortStroke() {
    if (this.pointerId === null) return;
    this.pixels = this.before;
    this.before = null;
    this.pointerId = null;
    this.render();
  }

  pinchState() {
    const [p, q] = [...this.pointers.values()];
    return { dist: Math.hypot(p.x - q.x, p.y - q.y) || 1, mx: (p.x + q.x) / 2, my: (p.y + q.y) / 2 };
  }

  down(e) {
    e.preventDefault();
    const [px, py] = this.local(e);
    this.pointers.set(e.pointerId, { x: px, y: py });
    try { this.canvas.setPointerCapture(e.pointerId); } catch {}

    // Two fingers: pinch-zoom / pan.
    if (this.pointers.size === 2) {
      this.abortStroke();
      this.gesture = { kind: 'pinch', ...this.pinchState() };
      return;
    }
    if (this.gesture || this.pointerId !== null) return;

    // Right or middle mouse button drags the view.
    if (e.pointerType === 'mouse' && (e.button === 1 || e.button === 2)) {
      this.gesture = { kind: 'pan', id: e.pointerId, x: px, y: py };
      return;
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    // Scrollbars: drag the thumb, or press the track to jump the thumb there.
    const bars = this.scrollbars();
    if (bars) {
      const hit = (r, pad = 4) => px >= r.x - pad && px <= r.x + r.w + pad && py >= r.y - pad && py <= r.y + r.h + pad;
      for (const axis of ['x', 'y']) {
        const { track, thumb } = bars[axis];
        if (!hit(track)) continue;
        const p = axis === 'x' ? px : py;
        const t0 = axis === 'x' ? thumb.x : thumb.y;
        const len = axis === 'x' ? thumb.w : thumb.h;
        if (p < t0 || p > t0 + len) this.scrollThumbTo(axis, p - len / 2); // jump, centred on the press
        // `grab` = where on the thumb it was held, so dragging doesn't make it jump.
        this.gesture = { kind: 'scroll', id: e.pointerId, axis, grab: p - this.scrollbars()[axis].thumb[axis] };
        this.render();
        return;
      }
    }

    const cell = this.cellAt(e);
    if (!cell) return;
    const [x, y] = cell;

    if (this.tool === 'eyedropper') {
      const c = this.get(x, y);
      if (c[3]) this.onColorPick(c.slice(0, 3));
      else this.onColorPick(null); // transparent → eraser
      return;
    }

    const before = this.snapshot();
    if (this.tool === 'fill') {
      this.fill(x, y, this.paintColor());
      this.render();
      this.commit(before);
      return;
    }

    this.pointerId = e.pointerId;
    this.before = before;
    this.last = [x, y];
    this.set(x, y, this.paintColor());
    this.render();
  }

  move(e) {
    if (this.pointers.has(e.pointerId)) {
      const [px, py] = this.local(e);
      this.pointers.set(e.pointerId, { x: px, y: py });
    }

    const g = this.gesture;
    if (g && g.kind === 'pinch' && this.pointers.size === 2) {
      const s = this.pinchState();
      this.ox += s.mx - g.mx;
      this.oy += s.my - g.my;
      this.clampPan();
      this.zoomBy(s.dist / g.dist, s.mx, s.my);
      this.render();
      Object.assign(g, s);
      return;
    }
    if (g && g.kind === 'scroll' && e.pointerId === g.id) {
      const [px, py] = this.local(e);
      this.scrollThumbTo(g.axis, (g.axis === 'x' ? px : py) - g.grab);
      return;
    }
    if (g && g.kind === 'pan' && e.pointerId === g.id) {
      const [px, py] = this.local(e);
      this.panBy(px - g.x, py - g.y);
      g.x = px;
      g.y = py;
      return;
    }

    if (e.pointerId !== this.pointerId) return;
    const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    const rgba = this.paintColor();
    for (const ev of events.length ? events : [e]) {
      const [x, y] = this.cellAt(ev, true);
      this.line(this.last[0], this.last[1], x, y, rgba);
      this.last = [x, y];
    }
    this.render();
  }

  up(e, cancelled = false) {
    this.pointers.delete(e.pointerId);
    // A gesture ends once every finger/button involved is lifted.
    if (this.gesture) {
      if (this.pointers.size === 0) {
        const wasScroll = this.gesture.kind === 'scroll';
        this.gesture = null;
        if (wasScroll) this.render(); // drop the thumb's pressed look
      }
      return;
    }
    if (e.pointerId !== this.pointerId) return;
    if (cancelled) { this.abortStroke(); return; }
    this.pointerId = null;
    this.commit(this.before);
    this.before = null;
  }

  // --- drawing ---------------------------------------------------------
  render() {
    const { ctx } = this;
    const dpr = this.dpr || 1;
    if (!this.cssSize) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, this.cssSize, this.cssSize);

    const a = this.area();
    const c = this.cellSize();
    const gx = a.x + this.ox;
    const gy = a.y + this.oy;
    const snap = (v) => Math.round(v * dpr) / dpr; // align to device pixels
    const line = (v) => (Math.round(v * dpr) + 0.5) / dpr; // crisp 1-device-px lines

    ctx.save();
    ctx.beginPath();
    ctx.rect(a.x, a.y, a.w, a.w);
    ctx.clip();

    // Checkerboard marks transparent cells. Only visible cells are drawn.
    const first = (o) => Math.max(0, Math.floor(-o / c));
    const lastCell = (o) => Math.min(SIZE - 1, Math.floor((a.w - o) / c));
    for (let y = first(this.oy); y <= lastCell(this.oy); y++) {
      for (let x = first(this.ox); x <= lastCell(this.ox); x++) {
        ctx.fillStyle = (x + y) % 2 ? '#e5e5e5' : '#ffffff';
        const x0 = snap(gx + x * c), y0 = snap(gy + y * c);
        ctx.fillRect(x0, y0, snap(gx + (x + 1) * c) - x0, snap(gy + (y + 1) * c) - y0);
      }
    }
    this.srcCtx.putImageData(new ImageData(new Uint8ClampedArray(this.pixels), SIZE, SIZE), 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.src, snap(gx), snap(gy), snap(gx + SIZE * c) - snap(gx), snap(gy + SIZE * c) - snap(gy));

    if (this.showGrid) {
      ctx.strokeStyle = 'rgba(0,0,0,0.15)';
      ctx.lineWidth = 1 / dpr;
      ctx.beginPath();
      for (let i = 1; i < SIZE; i++) {
        const vx = line(gx + i * c), vy = line(gy + i * c);
        ctx.moveTo(vx, gy);
        ctx.lineTo(vx, gy + SIZE * c);
        ctx.moveTo(gx, vy);
        ctx.lineTo(gx + SIZE * c, vy);
      }
      ctx.stroke();
    }

    // The grid's own border, clipped with it: only its visible edges show when zoomed in.
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1 / dpr;
    const x0 = line(gx), y0 = line(gy);
    ctx.strokeRect(x0, y0, line(gx + SIZE * c) - 1 / dpr - x0, line(gy + SIZE * c) - 1 / dpr - y0);
    ctx.restore();

    // Axis markers, centred on their cells; they follow zoom and pan.
    // Every cell gets a marker once cells are wide enough to fit the labels.
    const marks = c >= UNIT_MARK_CELL ? ALL_MARKS : MARKS;
    ctx.fillStyle = '#666';
    ctx.strokeStyle = '#666';
    ctx.font = '11px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.beginPath();
    for (const n of marks) {
      const cx = gx + (n - 0.5) * c;
      if (cx >= a.x && cx <= a.x + a.w) {
        ctx.moveTo(line(cx), a.y - 5);
        ctx.lineTo(line(cx), a.y - 1);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(String(n), cx, a.y - 8);
      }
      const cy = gy + (n - 0.5) * c;
      if (cy >= a.y && cy <= a.y + a.w) {
        ctx.moveTo(a.x - 5, line(cy));
        ctx.lineTo(a.x - 1, line(cy));
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(n), a.x - 8, cy);
      }
    }
    ctx.lineWidth = 1;
    ctx.stroke();

    // Scrollbars, only while zoomed in.
    const bars = this.scrollbars();
    if (bars) {
      const pill = (r, fill) => {
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.roundRect(r.x, r.y, r.w, r.h, BAR.size / 2);
        ctx.fill();
      };
      const active = this.gesture && this.gesture.kind === 'scroll' ? this.gesture.axis : null;
      for (const axis of ['x', 'y']) {
        pill(bars[axis].track, '#eeeeee');
        pill(bars[axis].thumb, active === axis ? '#666666' : '#9e9e9e');
      }
    }
  }

  isEmpty() {
    for (let i = 3; i < this.pixels.length; i += 4) if (this.pixels[i]) return false;
    return true;
  }
}

function same(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
