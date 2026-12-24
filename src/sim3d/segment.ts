import { FlowGraph } from './maxflow';

/**
 * Cutting one fish out of one photo - spec 069 (FR-X01).
 *
 * PURE: a function of the pixels, the optional crop and the optional seed
 * point. No canvas, no DOM, no network - which is what lets it run in a test
 * and in a worker alike.
 *
 * THE METHOD, in the order it runs:
 *   (GrabCut: Rother, Kolmogorov & Blake, 2004.)
 *   1. Shrink the crop to at most `maxSide` pixels a side, averaging, in Lab
 *      colour (distances in Lab track what the eye calls "a different colour"
 *      far better than RGB).
 *   2. Outside the box is known background; inside starts as "maybe fish".
 *   3. Iterate: fit a Gaussian-mixture colour model to each side, then take
 *      the minimum graph cut (`maxflow.ts`) where each pixel pays for the
 *      label its colour fits worse and neighbours pay to disagree unless a
 *      colour edge runs between them.
 *   4. Keep the connected region the seed sits in (or the largest), fill its
 *      holes, and smooth its outline.
 *
 * WHAT IT CANNOT DO, said out loud (P6): a fish the same colour as what is
 * behind it - a clownfish in an orange anemone - will bleed into the
 * background. `confidence: 'low'` with a reason is how the caller finds out,
 * so the UI asks for a tighter crop instead of swimming a blob. A learned
 * segmenter can replace this function behind the same signature.
 */

export interface RgbaImage {
  width: number;
  height: number;
  /** RGBA, row-major, 4 bytes a pixel - the layout of `ImageData.data`. */
  data: Uint8ClampedArray | Uint8Array;
}

export interface Rect { x: number; y: number; w: number; h: number }
export interface Point { x: number; y: number }

/**
 * A binary mask over a resampled grid. Mask pixel (i, j) covers the source
 * pixel square starting at (originX + i*scale, originY + j*scale).
 */
export interface Mask {
  width: number;
  height: number;
  /** 1 = fish, 0 = not. */
  data: Uint8Array;
  scale: number;
  originX: number;
  originY: number;
}

export interface Segmentation {
  mask: Mask;
  /** Share of the crop the fish covers, 0-1. */
  coverage: number;
  confidence: 'ok' | 'low';
  reason?: string;
}

export interface SegmentOptions {
  /** A box the fish is inside, in source pixels; outside it is background. Defaults to the photo less a thin frame. */
  rect?: Rect;
  /** A point known to be on the fish, in source pixels. Defaults to the crop centre. */
  seed?: Point;
  /** Longest side of the working grid. */
  maxSide?: number;
}

type Lab = [number, number, number];


// ---------------------------------------------------------------------------
// Colour
// ---------------------------------------------------------------------------

function srgbToLinear(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

function labF(t: number): number {
  return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
}

export function rgbToLab(r: number, g: number, b: number): Lab {
  const R = srgbToLinear(r), G = srgbToLinear(g), B = srgbToLinear(b);
  const x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  const y = R * 0.2126 + G * 0.7152 + B * 0.0722;
  const z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const fx = labF(x), fy = labF(y), fz = labF(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

// ---------------------------------------------------------------------------
// Tiny k-means over Lab samples
// ---------------------------------------------------------------------------

function kmeans(samples: Float32Array, n: number, k: number, iterations = 6): Float32Array {
  const kk = Math.max(1, Math.min(k, n));
  const centres = new Float32Array(kk * 3);
  // Deterministic init: evenly spaced samples. Reproducible, which a random
  // init would not be without threading a seed through for no gain.
  for (let c = 0; c < kk; c++) {
    const s = Math.floor(((c + 0.5) / kk) * n);
    centres.set(samples.subarray(s * 3, s * 3 + 3), c * 3);
  }
  const sums = new Float64Array(kk * 3);
  const counts = new Uint32Array(kk);
  for (let it = 0; it < iterations; it++) {
    sums.fill(0); counts.fill(0);
    for (let i = 0; i < n; i++) {
      const c = nearest(centres, kk, samples[i * 3]!, samples[i * 3 + 1]!, samples[i * 3 + 2]!).index;
      sums[c * 3] = sums[c * 3]! + samples[i * 3]!;
      sums[c * 3 + 1] = sums[c * 3 + 1]! + samples[i * 3 + 1]!;
      sums[c * 3 + 2] = sums[c * 3 + 2]! + samples[i * 3 + 2]!;
      counts[c]!++;
    }
    for (let c = 0; c < kk; c++) {
      if (counts[c]! === 0) continue;
      centres[c * 3] = sums[c * 3]! / counts[c]!;
      centres[c * 3 + 1] = sums[c * 3 + 1]! / counts[c]!;
      centres[c * 3 + 2] = sums[c * 3 + 2]! / counts[c]!;
    }
  }
  return centres;
}

function nearest(centres: Float32Array, k: number, l: number, a: number, b: number) {
  let best = Infinity, index = 0;
  for (let c = 0; c < k; c++) {
    const dl = l - centres[c * 3]!, da = a - centres[c * 3 + 1]!, db = b - centres[c * 3 + 2]!;
    const d = dl * dl + da * da + db * db;
    if (d < best) { best = d; index = c; }
  }
  return { index, distance: Math.sqrt(best) };
}

// ---------------------------------------------------------------------------
// Binary morphology and regions
// ---------------------------------------------------------------------------

export function erode(m: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(m.length);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      out[i] = m[i]! & m[i - 1]! & m[i + 1]! & m[i - w]! & m[i + w]!;
    }
  }
  return out;
}

export function dilate(m: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(m.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      out[i] = m[i]!
        | (x > 0 ? m[i - 1]! : 0) | (x < w - 1 ? m[i + 1]! : 0)
        | (y > 0 ? m[i - w]! : 0) | (y < h - 1 ? m[i + w]! : 0);
    }
  }
  return out;
}

/** 4-connected component labels. Returns labels (0 = none) and sizes by label. */
export function components(m: Uint8Array, w: number, h: number) {
  const labels = new Int32Array(m.length);
  const sizes: number[] = [0];
  const stack: number[] = [];
  let next = 1;
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || labels[s]) continue;
    let size = 0;
    labels[s] = next; stack.push(s);
    while (stack.length) {
      const i = stack.pop()!;
      size++;
      const x = i % w, y = (i / w) | 0;
      const ns = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
      for (const j of ns) {
        if (j >= 0 && m[j] && !labels[j]) { labels[j] = next; stack.push(j); }
      }
    }
    sizes.push(size);
    next++;
  }
  return { labels, sizes };
}

/** Everything the border cannot reach through background becomes fish. */
export function fillHoles(m: Uint8Array, w: number, h: number): Uint8Array {
  const outside = new Uint8Array(m.length);
  const stack: number[] = [];
  const push = (i: number) => { if (!m[i] && !outside[i]) { outside[i] = 1; stack.push(i); } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w, y = (i / w) | 0;
    if (x > 0) push(i - 1);
    if (x < w - 1) push(i + 1);
    if (y > 0) push(i - w);
    if (y < h - 1) push(i + w);
  }
  const out = new Uint8Array(m.length);
  for (let i = 0; i < m.length; i++) out[i] = outside[i] ? 0 : 1;
  return out;
}

// ---------------------------------------------------------------------------
// Gaussian mixture colour models (GrabCut's)
// ---------------------------------------------------------------------------

interface Gaussian { w: number; mean: [number, number, number]; inv: number[]; logNorm: number }

function fitGmm(lab: Float32Array, members: Int32Array, n: number, k: number): Gaussian[] {
  // Seed the components with k-means over a stride of the members.
  const stride = Math.max(1, Math.floor(n / 3000));
  const m = Math.ceil(n / stride);
  const samples = new Float32Array(m * 3);
  for (let j = 0, i = 0; i < n; i += stride, j++) samples.set(lab.subarray(members[i]! * 3, members[i]! * 3 + 3), j * 3);
  const centres = kmeans(samples, m, k);
  const kk = centres.length / 3;
  const sum = new Float64Array(kk * 3), sq = new Float64Array(kk * 9), cnt = new Float64Array(kk);
  for (let i = 0; i < n; i++) {
    const p = members[i]! * 3;
    const l = lab[p]!, a = lab[p + 1]!, b = lab[p + 2]!;
    const c = nearest(centres, kk, l, a, b).index;
    const x = [l, a, b];
    cnt[c]!++;
    for (let r = 0; r < 3; r++) {
      sum[c * 3 + r]! += x[r]!;
      for (let q = 0; q < 3; q++) sq[c * 9 + r * 3 + q]! += x[r]! * x[q]!;
    }
  }
  const out: Gaussian[] = [];
  for (let c = 0; c < kk; c++) {
    if (cnt[c]! < 4) continue;
    const mean: [number, number, number] = [sum[c * 3]! / cnt[c]!, sum[c * 3 + 1]! / cnt[c]!, sum[c * 3 + 2]! / cnt[c]!];
    const cov: number[] = [];
    for (let r = 0; r < 3; r++) for (let q = 0; q < 3; q++) {
      cov.push(sq[c * 9 + r * 3 + q]! / cnt[c]! - mean[r]! * mean[q]! + (r === q ? 4 : 0));
    }
    const [a, b, cc, d, e, f, g, h, i] = cov as [number, number, number, number, number, number, number, number, number];
    const det = a * (e * i - f * h) - b * (d * i - f * g) + cc * (d * h - e * g);
    if (!(det > 1e-9)) continue;
    const inv = [
      (e * i - f * h) / det, (cc * h - b * i) / det, (b * f - cc * e) / det,
      (f * g - d * i) / det, (a * i - cc * g) / det, (cc * d - a * f) / det,
      (d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det,
    ];
    out.push({ w: cnt[c]! / n, mean, inv, logNorm: -0.5 * Math.log(det) });
  }
  return out;
}

/** -log likelihood of a colour under a mixture. */
function cost(g: Gaussian[], l: number, a: number, b: number): number {
  let p = 0;
  for (const c of g) {
    const x = l - c.mean[0], y = a - c.mean[1], z = b - c.mean[2];
    const v = c.inv;
    const q = x * (v[0]! * x + v[1]! * y + v[2]! * z) + y * (v[3]! * x + v[4]! * y + v[5]! * z) + z * (v[6]! * x + v[7]! * y + v[8]! * z);
    p += c.w * Math.exp(c.logNorm - 0.5 * q);
  }
  return -Math.log(p + 1e-30);
}

// ---------------------------------------------------------------------------
// The segmenter
// ---------------------------------------------------------------------------

export function segment(image: RgbaImage, options: SegmentOptions = {}): Segmentation {
  // The fish is assumed to be inside `rect`; everything outside it is known
  // background. With no rect, a thin frame round the whole photo plays that
  // part - which is why a user-drawn box gives a much better cut.
  const full = !options.rect;
  const inset = full ? Math.round(Math.min(image.width, image.height) * 0.04) : 0;
  const rect = options.rect
    ?? { x: inset, y: inset, w: image.width - 2 * inset, h: image.height - 2 * inset };
  // Work on the rect plus a margin of background to learn from.
  const pad = Math.round(Math.max(rect.w, rect.h) * 0.06);
  const area = {
    x: Math.max(0, rect.x - pad), y: Math.max(0, rect.y - pad),
    x1: Math.min(image.width, rect.x + rect.w + pad), y1: Math.min(image.height, rect.y + rect.h + pad),
  };
  const aw = area.x1 - area.x, ah = area.y1 - area.y;
  const maxSide = options.maxSide ?? 160;
  const scale = Math.max(1, Math.max(aw, ah) / maxSide);
  const W = Math.max(8, Math.round(aw / scale));
  const H = Math.max(8, Math.round(ah / scale));
  const count = W * H;

  // 1. Box-average into Lab.
  const lab = new Float32Array(count * 3);
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const x0 = Math.floor(area.x + i * scale), x1 = Math.max(x0 + 1, Math.floor(area.x + (i + 1) * scale));
      const y0 = Math.floor(area.y + j * scale), y1 = Math.max(y0 + 1, Math.floor(area.y + (j + 1) * scale));
      let r = 0, g = 0, b = 0, n = 0;
      for (let y = y0; y < y1 && y < image.height; y++) {
        for (let x = x0; x < x1 && x < image.width; x++) {
          const p = (y * image.width + x) * 4;
          r += image.data[p]!; g += image.data[p + 1]!; b += image.data[p + 2]!; n++;
        }
      }
      const [L, A, B] = rgbToLab(r / Math.max(1, n), g / Math.max(1, n), b / Math.max(1, n));
      const k = (j * W + i) * 3;
      lab[k] = L; lab[k + 1] = A; lab[k + 2] = B;
    }
  }

  // 2. Hard background: outside the rect, or a 2-cell frame if the rect
  // fills the working area (nothing outside it to learn from).
  const rx0 = (rect.x - area.x) / scale, ry0 = (rect.y - area.y) / scale;
  const rx1 = (rect.x + rect.w - area.x) / scale, ry1 = (rect.y + rect.h - area.y) / scale;
  const hardBg = new Uint8Array(count);
  let hardCount = 0;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const out = i < rx0 || j < ry0 || i >= rx1 || j >= ry1 || i < 2 || j < 2 || i >= W - 2 || j >= H - 2;
    if (out) { hardBg[j * W + i] = 1; hardCount++; }
  }

  // 3. Smoothness weights (GrabCut): neighbours pay gamma*exp(-beta*|dz|^2)
  // to disagree, so the cut prefers to run along colour edges.
  const nbr: [number, number, number][] = [[1, 0, 1], [0, 1, 1], [1, 1, Math.SQRT1_2], [-1, 1, Math.SQRT1_2]];
  let diffSum = 0, diffN = 0;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) for (const [dx, dy] of nbr) {
    const x = i + dx, y = j + dy;
    if (x < 0 || y < 0 || x >= W || y >= H) continue;
    const p = (j * W + i) * 3, q = (y * W + x) * 3;
    diffSum += (lab[p]! - lab[q]!) ** 2 + (lab[p + 1]! - lab[q + 1]!) ** 2 + (lab[p + 2]! - lab[q + 2]!) ** 2;
    diffN++;
  }
  const beta = 1 / (2 * Math.max(1e-6, diffSum / Math.max(1, diffN)));
  const gamma = 50;

  // 4. Iterate: fit the two mixtures to the current labels, cut, repeat.
  let fgMask = new Uint8Array(count);
  for (let i = 0; i < count; i++) fgMask[i] = hardBg[i] ? 0 : 1;
  const members = new Int32Array(count);
  const seedNode = options.seed
    ? Math.min(H - 1, Math.max(0, Math.round((options.seed.y - area.y) / scale))) * W
      + Math.min(W - 1, Math.max(0, Math.round((options.seed.x - area.x) / scale)))
    : -1;

  for (let round = 0; round < 4; round++) {
    let nf = 0;
    for (let i = 0; i < count; i++) if (fgMask[i]) members[nf++] = i;
    if (nf < 16) break;
    const fgModel = fitGmm(lab, members, nf, 5);
    let nb = 0;
    for (let i = 0; i < count; i++) if (!fgMask[i]) members[nb++] = i;
    const bgModel = fitGmm(lab, members, nb, 5);
    if (!fgModel.length || !bgModel.length) break;

    const S = count, T = count + 1;
    const graph = new FlowGraph(count + 2, count * 6 + 8);
    for (let i = 0; i < count; i++) {
      const p = i * 3;
      if (hardBg[i]) { graph.add(i, T, 1e9); continue; }
      const toFg = cost(fgModel, lab[p]!, lab[p + 1]!, lab[p + 2]!);
      const toBg = cost(bgModel, lab[p]!, lab[p + 1]!, lab[p + 2]!);
      if (i === seedNode) { graph.add(S, i, 1e9); continue; }
      // Cutting S->i labels i background, so it costs what background costs.
      graph.add(S, i, toBg);
      graph.add(i, T, toFg);
    }
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) for (const [dx, dy, wgt] of nbr) {
      const x = i + dx, y = j + dy;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const a = j * W + i, b = y * W + x;
      const p = a * 3, q = b * 3;
      const d2 = (lab[p]! - lab[q]!) ** 2 + (lab[p + 1]! - lab[q + 1]!) ** 2 + (lab[p + 2]! - lab[q + 2]!) ** 2;
      const c = gamma * wgt * Math.exp(-beta * d2);
      graph.add(a, b, c, c);
    }
    const side = graph.minCut(S, T);
    const next = new Uint8Array(count);
    let changed = 0;
    for (let i = 0; i < count; i++) { next[i] = side[i] && !hardBg[i] ? 1 : 0; if (next[i] !== fgMask[i]) changed++; }
    fgMask = next;
    if (changed < count * 0.002) break;
  }

  // 5. Keep the fish: the region the seed is in, or else the largest.
  const { labels, sizes } = components(fgMask, W, H);
  let keep = seedNode >= 0 ? labels[seedNode] ?? 0 : 0;
  if (!keep) {
    let best = 0;
    for (let lb = 1; lb < sizes.length; lb++) if (sizes[lb]! > best) { best = sizes[lb]!; keep = lb; }
  }
  const only = new Uint8Array(count);
  if (keep) for (let i = 0; i < count; i++) only[i] = labels[i] === keep ? 1 : 0;
  const m = fillHoles(erode(dilate(fillHoles(only, W, H), W, H), W, H), W, H);

  let fishArea = 0, edgeTouch = 0, edgeLen = 0;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const idx = j * W + i;
    fishArea += m[idx]!;
    // Cells just inside the hard background: a fish running all along them
    // has probably merged with something.
    const nearHard = !hardBg[idx] && (hardBg[idx - 1] || hardBg[idx + 1] || hardBg[idx - W] || hardBg[idx + W]);
    if (nearHard) { edgeLen++; if (m[idx]) edgeTouch++; }
  }
  const free = count - hardCount;
  const coverage = fishArea / Math.max(1, free);

  let confidence: Segmentation['confidence'] = 'ok';
  let reason: string | undefined;
  if (coverage < 0.03) {
    confidence = 'low'; reason = 'Almost nothing was found to cut out. Try a tighter box around just the fish, or a photo where it stands out from the background.';
  } else if (coverage > 0.85) {
    confidence = 'low'; reason = 'The cut-out fills nearly the whole box. Try a tighter box, or a photo with a plainer background.';
  } else if (edgeTouch > 0.45 * edgeLen) {
    confidence = 'low'; reason = 'The fish seems to run into the background. Try a tighter box.';
  }

  return {
    mask: { width: W, height: H, data: m, scale, originX: area.x, originY: area.y },
    coverage,
    confidence,
    ...(reason ? { reason } : {}),
  };
}
