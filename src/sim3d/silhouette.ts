/**
 * From a cut-out to a straightened, measured outline - spec 069 (FR-X01).
 *
 * PURE. Takes the mask `segment()` produced and returns the fish laid along
 * +X with its head at +X, sampled on a regular grid, plus a distance field
 * (how far each inside point is from the outline) that `fish-mesh.ts` inflates
 * into a body.
 *
 * WHICH END IS THE HEAD is a guess, and it is presented as one: `headGuess`
 * says what was decided and `headConfident` says whether the evidence was
 * clear. The sandbox shows a Flip control either way, because a photo of a
 * round fish with a clipped tail gives nothing to go on.
 */
import type { Mask, RgbaImage } from './segment';

export interface Silhouette {
  cols: number;
  rows: number;
  /** 1 where the grid point is on the fish. Row 0 is the TOP of the fish. */
  inside: Uint8Array;
  /** Distance to the outline in grid cells (0 outside). */
  dist: Float32Array;
  /** Source-image pixel each grid point samples, for texture coordinates. */
  srcX: Float32Array;
  srcY: Float32Array;
  /** Grid cell size in source pixels. */
  cellPx: number;
  /** Rotation that was undone, radians. */
  angle: number;
  headGuess: 'left' | 'right';
  headConfident: boolean;
  /** Body depth (tallest column) over length, 0-1+. */
  aspect: number;
}

export interface SilhouetteOptions {
  /** Grid columns along the body. */
  cols?: number;
  /** Override the head guess: true flips whatever was guessed. */
  flip?: boolean;
  /** The photo the mask came from. With it, the eye is used to find the head. */
  image?: RgbaImage;
}

/** Rotations steeper than this are treated as a tall fish, not a tilted one. */
const MAX_TILT = (35 * Math.PI) / 180;

export function principalAngle(mask: Mask): number {
  const { width: W, height: H, data } = mask;
  let n = 0, mx = 0, my = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (data[y * W + x]) { n++; mx += x; my += y; }
  if (n === 0) return 0;
  mx /= n; my /= n;
  let sxx = 0, syy = 0, sxy = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!data[y * W + x]) continue;
      const dx = x - mx, dy = y - my;
      sxx += dx * dx; syy += dy * dy; sxy += dx * dy;
    }
  }
  let angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  // An angelfish or a discus is taller than long once its fins count, and
  // PCA would stand it on its nose; a betta's veil drags the axis toward its
  // tail. Only a mild tilt of a clearly elongated outline is corrected.
  const tr = sxx + syy, det = sxx * syy - sxy * sxy;
  const gap = Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
  const elongation = (tr / 2 + gap) / Math.max(1e-9, tr / 2 - gap);
  if (Math.abs(angle) > MAX_TILT || elongation < 2.5) angle = 0;
  return angle;
}

/** Two-pass 3-4 chamfer distance, scaled to cell units. */
export function distanceField(inside: Uint8Array, w: number, h: number): Float32Array {
  const INF = 1e9;
  const d = new Float32Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = inside[i] ? INF : 0;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : d[y * w + x]!);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!d[i]) continue;
      d[i] = Math.min(d[i]!, at(x - 1, y) + 3, at(x, y - 1) + 3, at(x - 1, y - 1) + 4, at(x + 1, y - 1) + 4);
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      if (!d[i]) continue;
      d[i] = Math.min(d[i]!, at(x + 1, y) + 3, at(x, y + 1) + 3, at(x + 1, y + 1) + 4, at(x - 1, y + 1) + 4);
    }
  }
  for (let i = 0; i < d.length; i++) d[i] = d[i]! / 3;
  return d;
}

/** Height of the fish in each column, lightly smoothed. */
export function columnHeights(inside: Uint8Array, cols: number, rows: number): number[] {
  const raw: number[] = [];
  for (let x = 0; x < cols; x++) {
    let top = -1, bottom = -1;
    for (let y = 0; y < rows; y++) {
      if (inside[y * cols + x]) { if (top < 0) top = y; bottom = y; }
    }
    raw.push(top < 0 ? 0 : bottom - top + 1);
  }
  return raw.map((_, i) => {
    let s = 0, n = 0;
    for (let k = -2; k <= 2; k++) { const v = raw[i + k]; if (v !== undefined) { s += v; n++; } }
    return s / n;
  });
}

/**
 * Score how much one end looks like a tail: a narrow waist (the caudal
 * peduncle) in the last third, then the fin flaring out again after it.
 * `fromRight` reads the profile from the right-hand end.
 */
export function tailScore(heights: number[], fromRight: boolean): number {
  const h = fromRight ? [...heights].reverse() : heights;
  const n = h.length;
  const max = Math.max(...h, 1);
  // Walk from the end inwards over the outer 40%.
  let waist = Infinity, waistAt = -1;
  for (let i = Math.floor(n * 0.04); i < Math.floor(n * 0.4); i++) {
    if (h[i]! > 0 && h[i]! < waist) { waist = h[i]!; waistAt = i; }
  }
  if (waistAt < 0) return 0;
  let flare = 0;
  for (let i = 0; i < waistAt; i++) flare = Math.max(flare, h[i]!);
  const narrowness = 1 - waist / max;
  const flareGain = (flare - waist) / max;
  return narrowness * 0.5 + flareGain;
}

/**
 * Positive when the head looks to be on the right. Two cues, added:
 *   - THE THICK CORE SITS FORWARD. The deepest part of a fish's body is nearer
 *     its head, and the tail fin is thin, so the centre of the thick core lies
 *     toward the head from the centre of the whole outline. This is the cue
 *     that survives a betta's veil tail or a tail lost in a dark background.
 *   - THE PEDUNCLE. A narrow waist then a flare marks the tail end.
 */
export function headEvidence(inside: Uint8Array, cols: number, rows: number, heights: number[]): number {
  const dist = distanceField(inside, cols, rows);
  let D = 0;
  for (let i = 0; i < dist.length; i++) D = Math.max(D, dist[i]!);
  let all = 0, allX = 0, core = 0, coreX = 0;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const i = r * cols + c;
    if (!inside[i]) continue;
    all++; allX += c;
    if (dist[i]! > 0.55 * D) { core++; coreX += c; }
  }
  if (!all || !core) return 0;
  const shift = (coreX / core - allX / all) / (cols - 2);
  const peduncle = tailScore(heights, false) - tailScore(heights, true);
  return shift * 4 + peduncle * 0.5;
}

/**
 * Positive when an eye shows on the right. An eye is the strongest head cue a
 * side-on photo has: a small dark disc ringed by lighter tissue, in the front
 * third, above the midline. Scored with box sums from an integral image, at a
 * few sizes, over each end third; returns the difference in contrast between
 * the best candidates at each end, in units of the fish's own contrast.
 */
export function eyeEvidence(inside: Uint8Array, lum: Float32Array, cols: number, rows: number): number {
  const W = cols + 1;
  const sum = new Float64Array(W * (rows + 1));
  const cnt = new Float64Array(W * (rows + 1));
  let mean = 0, n = 0;
  for (let i = 0; i < lum.length; i++) if (inside[i]) { mean += lum[i]!; n++; }
  if (!n) return 0;
  mean /= n;
  let sd = 0;
  for (let i = 0; i < lum.length; i++) if (inside[i]) sd += (lum[i]! - mean) ** 2;
  sd = Math.sqrt(sd / n) || 1;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const i = r * cols + c, j = (r + 1) * W + (c + 1);
    sum[j] = (inside[i] ? lum[i]! : 0) + sum[j - 1]! + sum[j - W]! - sum[j - W - 1]!;
    cnt[j] = inside[i]! + cnt[j - 1]! + cnt[j - W]! - cnt[j - W - 1]!;
  }
  const box = (a: Float64Array, c0: number, r0: number, c1: number, r1: number) =>
    a[r1 * W + c1]! - a[r0 * W + c1]! - a[r1 * W + c0]! + a[r0 * W + c0]!;
  // Column extents, to keep the search above the midline.
  const top = new Int32Array(cols).fill(-1), bot = new Int32Array(cols).fill(-1);
  for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) if (inside[r * cols + c]) { if (top[c]! < 0) top[c] = r; bot[c] = r; }
  const inner = cols - 2;
  const best = [0, 0]; // left, right
  for (const frac of [0.022, 0.035, 0.05]) {
    const rad = Math.max(1, Math.round(frac * inner));
    for (let c = 1 + 2 * rad; c < cols - 1 - 2 * rad; c++) {
      const side = c < cols * 0.36 ? 0 : c > cols * 0.64 ? 1 : -1;
      if (side < 0 || top[c]! < 0) continue;
      const mid = (top[c]! + bot[c]!) / 2;
      for (let r = top[c]! + rad; r <= mid; r++) {
        const c0 = c - rad, c1 = c + rad + 1, r0 = r - rad, r1 = r + rad + 1;
        if (r0 - rad < 0 || r1 + rad > rows) continue;
        const dn = box(cnt, c0, r0, c1, r1);
        if (dn < (2 * rad + 1) ** 2) continue; // the disc must be on the fish
        const on = box(cnt, c0 - rad, r0 - rad, c1 + rad, r1 + rad);
        if (on < 0.9 * (4 * rad + 1) ** 2) continue; // and so must its ring
        const disc = box(sum, c0, r0, c1, r1) / dn;
        const ring = (box(sum, c0 - rad, r0 - rad, c1 + rad, r1 + rad) - box(sum, c0, r0, c1, r1)) / (on - dn);
        const contrast = (ring - disc) / sd;
        if (contrast > best[side]!) best[side] = contrast;
      }
    }
  }
  return Math.max(-1, Math.min(1, (best[1]! - best[0]!) / 2));
}

export function silhouette(mask: Mask, options: SilhouetteOptions = {}): Silhouette {
  const { width: W, height: H, data } = mask;
  const angle = principalAngle(mask);
  const ux = Math.cos(angle), uy = Math.sin(angle);
  const vx = -uy, vy = ux;

  let n = 0, cx = 0, cy = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (data[y * W + x]) { n++; cx += x + 0.5; cy += y + 0.5; }
  cx /= Math.max(1, n); cy /= Math.max(1, n);

  let umin = Infinity, umax = -Infinity, vmin = Infinity, vmax = -Infinity;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!data[y * W + x]) continue;
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
      const u = dx * ux + dy * uy, v = dx * vx + dy * vy;
      umin = Math.min(umin, u); umax = Math.max(umax, u);
      vmin = Math.min(vmin, v); vmax = Math.max(vmax, v);
    }
  }
  if (!Number.isFinite(umin)) { umin = -1; umax = 1; vmin = -1; vmax = 1; }
  // One cell of margin all round so the outline never touches the grid edge,
  // which the distance field and the mesh's rim both rely on.
  const inner = options.cols ?? 120;
  const cell = (umax - umin) / inner;
  const cols = inner + 2;
  const rows = Math.min(200, Math.max(12, Math.ceil((vmax - vmin) / cell))) + 2;
  const u0 = umin - cell, v0 = vmin - cell;

  const inside = new Uint8Array(cols * rows);
  const srcX = new Float32Array(cols * rows);
  const srcY = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const u = u0 + (c + 0.5) * cell, v = v0 + (r + 0.5) * cell;
      const mxp = cx + u * ux + v * vx, myp = cy + u * uy + v * vy;
      const i = r * cols + c;
      const mi = Math.floor(mxp), mj = Math.floor(myp);
      inside[i] = mi >= 0 && mj >= 0 && mi < W && mj < H && data[mj * W + mi] ? 1 : 0;
      srcX[i] = mask.originX + mxp * mask.scale;
      srcY[i] = mask.originY + myp * mask.scale;
    }
  }
  // Clear the margin, whatever sampling put there.
  for (let c = 0; c < cols; c++) { inside[c] = 0; inside[(rows - 1) * cols + c] = 0; }
  for (let r = 0; r < rows; r++) { inside[r * cols] = 0; inside[r * cols + cols - 1] = 0; }

  const heights = columnHeights(inside, cols, rows);
  let evidence = headEvidence(inside, cols, rows, heights);
  if (options.image) {
    const lum = new Float32Array(cols * rows);
    const img = options.image;
    for (let i = 0; i < lum.length; i++) {
      const x = Math.min(img.width - 1, Math.max(0, Math.round(srcX[i]!)));
      const y = Math.min(img.height - 1, Math.max(0, Math.round(srcY[i]!)));
      const p = (y * img.width + x) * 4;
      lum[i] = 0.299 * img.data[p]! + 0.587 * img.data[p + 1]! + 0.114 * img.data[p + 2]!;
    }
    evidence += eyeEvidence(inside, lum, cols, rows) * 2;
  }
  const headGuess: Silhouette['headGuess'] = evidence >= 0 ? 'right' : 'left';
  const headConfident = Math.abs(evidence) > 0.08;
  const headRight = options.flip ? headGuess !== 'right' : headGuess === 'right';

  if (!headRight) {
    // Mirror the columns so the head always sits at +X.
    for (const arr of [inside, srcX, srcY] as const) {
      for (let r = 0; r < rows; r++) {
        const row = arr.subarray(r * cols, (r + 1) * cols);
        row.reverse();
      }
    }
  }

  const dist = distanceField(inside, cols, rows);
  const aspect = Math.max(...heights) / inner;

  return {
    cols, rows, inside, dist, srcX, srcY,
    cellPx: cell * mask.scale, angle, headGuess, headConfident, aspect,
  };
}
