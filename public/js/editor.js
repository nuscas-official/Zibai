// 32×32 pixel editor on a plain canvas.
// Tools: pencil, eraser, fill, eyedropper. Undo/redo via full-grid snapshots.
import { SIZE, emptyPixels } from './pixels.js';

const CELL = 16; // internal pixels per cell → 512×512 backing canvas
const UNDO_LIMIT = 100;

export class Editor {
  constructor(canvas, { onChange, onColorPick } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    canvas.width = canvas.height = SIZE * CELL;
    this.pixels = emptyPixels();
    this.tool = 'pencil';
    this.color = [0, 0, 0];
    this.showGrid = true;
    this.undoStack = [];
    this.redoStack = [];
    this.onChange = onChange || (() => {});
    this.onColorPick = onColorPick || (() => {});
    this.pointerId = null;
    this.last = null;
    this.before = null;

    // Offscreen 32×32 canvas holding the actual image.
    this.src = document.createElement('canvas');
    this.src.width = this.src.height = SIZE;
    this.srcCtx = this.src.getContext('2d');

    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointermove', (e) => this.move(e));
    canvas.addEventListener('pointerup', (e) => this.up(e));
    canvas.addEventListener('pointercancel', (e) => this.up(e));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    this.render();
  }

  load(pixels) {
    this.pixels = new Uint8ClampedArray(pixels);
    this.undoStack = [];
    this.redoStack = [];
    this.render();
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
  }

  undo() {
    if (!this.undoStack.length) return;
    this.redoStack.push(this.snapshot());
    this.pixels = this.undoStack.pop();
    this.render();
    this.onChange();
  }

  redo() {
    if (!this.redoStack.length) return;
    this.undoStack.push(this.snapshot());
    this.pixels = this.redoStack.pop();
    this.render();
    this.onChange();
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

  // --- pointer ---------------------------------------------------------
  cellAt(e) {
    const r = this.canvas.getBoundingClientRect();
    return [
      Math.min(SIZE - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * SIZE))),
      Math.min(SIZE - 1, Math.max(0, Math.floor(((e.clientY - r.top) / r.height) * SIZE))),
    ];
  }

  down(e) {
    if (this.pointerId !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    const [x, y] = this.cellAt(e);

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
    this.canvas.setPointerCapture(e.pointerId);
    this.before = before;
    this.last = [x, y];
    this.set(x, y, this.paintColor());
    this.render();
  }

  move(e) {
    if (e.pointerId !== this.pointerId) return;
    const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    const rgba = this.paintColor();
    for (const ev of events.length ? events : [e]) {
      const [x, y] = this.cellAt(ev);
      this.line(this.last[0], this.last[1], x, y, rgba);
      this.last = [x, y];
    }
    this.render();
  }

  up(e) {
    if (e.pointerId !== this.pointerId) return;
    this.pointerId = null;
    this.commit(this.before);
    this.before = null;
  }

  // --- drawing ---------------------------------------------------------
  render() {
    const { ctx } = this;
    // Checkerboard marks transparent cells.
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        ctx.fillStyle = (x + y) % 2 ? '#e5e5e5' : '#ffffff';
        ctx.fillRect(x * CELL, y * CELL, CELL, CELL);
      }
    }
    this.srcCtx.putImageData(new ImageData(new Uint8ClampedArray(this.pixels), SIZE, SIZE), 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.src, 0, 0, SIZE * CELL, SIZE * CELL);

    if (this.showGrid) {
      ctx.strokeStyle = 'rgba(0,0,0,0.15)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 1; i < SIZE; i++) {
        ctx.moveTo(i * CELL + 0.5, 0);
        ctx.lineTo(i * CELL + 0.5, SIZE * CELL);
        ctx.moveTo(0, i * CELL + 0.5);
        ctx.lineTo(SIZE * CELL, i * CELL + 0.5);
      }
      ctx.stroke();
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
