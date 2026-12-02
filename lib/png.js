import { PNG } from 'pngjs';
import { SIZE } from './validate.js';

// Builds the 32×32 RGBA avatar PNG from raw pixel bytes.
export function encodeAvatar(pixels) {
  const png = new PNG({ width: SIZE, height: SIZE, colorType: 6 });
  pixels.copy(png.data);
  return PNG.sync.write(png, { colorType: 6, inputColorType: 6 });
}
