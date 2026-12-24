/**
 * A synthetic side-on fish for the spec 069 tests: an elliptical body, a
 * narrow peduncle and a forked tail, painted on a noisy two-tone background,
 * with a dark eye near the head. Head on the right unless `headLeft`.
 */
import type { RgbaImage } from './segment';
import { makeRng } from './rng';

export function drawTestFish(opts: { width?: number; height?: number; headLeft?: boolean } = {}): RgbaImage {
  const W = opts.width ?? 240, H = opts.height ?? 160;
  const data = new Uint8ClampedArray(W * H * 4);
  const rng = makeRng(3);
  const cx = W * 0.55, cy = H * 0.5, rx = W * 0.25, ry = H * 0.22;
  for (let y = 0; y < H; y++) {
    for (let x0 = 0; x0 < W; x0++) {
      const x = opts.headLeft ? W - 1 - x0 : x0;
      const p = (y * W + x0) * 4;
      // Background: blue-green water over pale sand, with noise.
      const n = (rng() - 0.5) * 18;
      let r = y > H * 0.8 ? 190 : 20, g = y > H * 0.8 ? 170 : 70, b = y > H * 0.8 ? 130 : 90;
      const body = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
      const pedX = x > W * 0.2 && x < cx - rx * 0.6 && Math.abs(y - cy) < H * 0.05;
      const tailX = x > W * 0.08 && x <= W * 0.2;
      const tail = tailX && Math.abs(y - cy) < (W * 0.2 - x) * 0.9 + H * 0.05 && Math.abs(y - cy) > (W * 0.2 - x) * 0.25;
      if (body || pedX || tail) { r = 235; g = 120; b = 30; }
      const eye = Math.hypot(x - (cx + rx * 0.62), y - (cy - ry * 0.3)) < W * 0.018;
      if (eye) { r = 10; g = 10; b = 10; }
      data[p] = r + n; data[p + 1] = g + n; data[p + 2] = b + n; data[p + 3] = 255;
    }
  }
  return { width: W, height: H, data };
}
