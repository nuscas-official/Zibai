// Helpers shared by the participant page and the admin gallery.
export const SIZE = 32;
export const BYTES = SIZE * SIZE * 4;

export function emptyPixels() {
  return new Uint8ClampedArray(BYTES); // every cell rgba(0,0,0,0)
}

export function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

export function fromBase64(b64) {
  const s = atob(b64);
  const out = new Uint8ClampedArray(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

// Draws pixels onto a canvas at 1:1 (32×32). Scale it up with CSS + pixelated.
export function drawPixels(canvas, pixels) {
  canvas.width = SIZE;
  canvas.height = SIZE;
  canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels), SIZE, SIZE), 0, 0);
}

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}
