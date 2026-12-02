// 4:3 crop on a canvas: drag to move, slider to zoom. Output is 640×480 PNG.
const OUT_W = 640;
const OUT_H = 480;
const VIEW_MAX = 800; // backing size of the on-screen canvas (longest side)

export class Cropper {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.img = null;
    this.rect = null; // crop rect in image pixels
    this.zoom = 1; // 1 = largest 4:3 rect that fits
    this.drag = null;

    canvas.addEventListener('pointerdown', (e) => {
      if (!this.img) return;
      canvas.setPointerCapture(e.pointerId);
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.drag || e.pointerId !== this.drag.id) return;
      const k = this.img.naturalWidth / canvas.getBoundingClientRect().width;
      this.rect.x += (e.clientX - this.drag.x) * k;
      this.rect.y += (e.clientY - this.drag.y) * k;
      this.drag.x = e.clientX;
      this.drag.y = e.clientY;
      this.clamp();
      this.render();
    });
    const end = () => (this.drag = null);
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
  }

  async load(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      this.img = img;
    } finally {
      URL.revokeObjectURL(url);
    }
    const { naturalWidth: w, naturalHeight: h } = this.img;
    const scale = Math.min(1, VIEW_MAX / Math.max(w, h));
    this.canvas.width = Math.round(w * scale);
    this.canvas.height = Math.round(h * scale);
    this.zoom = 1;
    this.rect = null;
    this.setZoom(1);
  }

  maxRect() {
    const { naturalWidth: w, naturalHeight: h } = this.img;
    return w / h > OUT_W / OUT_H ? { w: h * (OUT_W / OUT_H), h } : { w, h: w * (OUT_H / OUT_W) };
  }

  setZoom(z) {
    if (!this.img) return;
    this.zoom = z;
    const max = this.maxRect();
    const cx = this.rect ? this.rect.x + this.rect.w / 2 : this.img.naturalWidth / 2;
    const cy = this.rect ? this.rect.y + this.rect.h / 2 : this.img.naturalHeight / 2;
    const w = max.w / z;
    const h = max.h / z;
    this.rect = { x: cx - w / 2, y: cy - h / 2, w, h };
    this.clamp();
    this.render();
  }

  clamp() {
    const r = this.rect;
    r.x = Math.max(0, Math.min(this.img.naturalWidth - r.w, r.x));
    r.y = Math.max(0, Math.min(this.img.naturalHeight - r.h, r.y));
  }

  render() {
    const { ctx, canvas, img, rect } = this;
    const s = canvas.width / img.naturalWidth;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    // Dim everything outside the crop.
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    const x = rect.x * s, y = rect.y * s, w = rect.w * s, h = rect.h * s;
    ctx.fillRect(0, 0, canvas.width, y);
    ctx.fillRect(0, y + h, canvas.width, canvas.height - y - h);
    ctx.fillRect(0, y, x, h);
    ctx.fillRect(x + w, y, canvas.width - x - w, h);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
  }

  toBlob() {
    const out = document.createElement('canvas');
    out.width = OUT_W;
    out.height = OUT_H;
    const ctx = out.getContext('2d');
    ctx.fillStyle = '#fff'; // flatten any transparency
    ctx.fillRect(0, 0, OUT_W, OUT_H);
    ctx.imageSmoothingQuality = 'high';
    const r = this.rect;
    ctx.drawImage(this.img, r.x, r.y, r.w, r.h, 0, 0, OUT_W, OUT_H);
    return new Promise((resolve) => out.toBlob(resolve, 'image/png'));
  }
}
