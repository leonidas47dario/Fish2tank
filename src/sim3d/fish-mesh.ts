/**
 * Inflating an outline into a fish body - spec 069 (FR-X01).
 *
 * PURE, and free of three.js: returns flat arrays a renderer can upload, so
 * the geometry can be tested (is it closed? is it the right way round?)
 * without a GPU.
 *
 * THE IDEA ("silhouette inflation"). Thickness at a point grows with its
 * distance from the outline, on a circular profile:
 *
 *     z = k * sqrt(d * (2D - d))      d = distance to the edge, D = its maximum
 *
 * so the middle of the body is round, the edge meets at zero, and anything
 * thin in the photo - fins, barbels, a betta's veil - comes out thin without
 * any fin detection at all. `k` is the width-to-depth ratio of the body.
 *
 * Front (+Z) and back (-Z) surfaces share every rim vertex, which is what
 * makes the mesh closed; the photo is projected straight onto both flanks.
 *
 * Units: the fish is 1 long along X, head at +X, centred on the origin.
 */
import type { Silhouette } from './silhouette';

export interface FishGeometry {
  positions: Float32Array;
  uvs: Float32Array;
  /** 0 at the tail tip, 1 at the snout - drives the swimming body wave. */
  along: Float32Array;
  indices: Uint32Array;
  /** Bounding sizes in fish lengths. */
  height: number;
  thickness: number;
}

export interface MeshOptions {
  /** Body width over body depth. An animation parameter, not a measurement (spec 069). */
  widthRatio?: number;
  imageWidth: number;
  imageHeight: number;
}

/** 42%: about a tetra or a cichlid. Spec 069 lists this as a look, not a fact. */
export const DEFAULT_WIDTH_RATIO = 0.42;

export function inflate(s: Silhouette, options: MeshOptions): FishGeometry {
  const { cols, rows, inside, dist, srcX, srcY } = s;
  const k = options.widthRatio ?? DEFAULT_WIDTH_RATIO;

  let D = 0;
  for (let i = 0; i < dist.length; i++) D = Math.max(D, dist[i]!);
  D = Math.max(1, D - 1);

  const isInside = (c: number, r: number) =>
    c >= 0 && r >= 0 && c < cols && r < rows && inside[r * cols + c] === 1;
  const isRim = (c: number, r: number) =>
    isInside(c, r) && !(isInside(c - 1, r) && isInside(c + 1, r) && isInside(c, r - 1) && isInside(c, r + 1));

  // Centre on the fish's extents, not the grid.
  let cmin = cols, cmax = 0, rmin = rows, rmax = 0;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (isInside(c, r)) {
    cmin = Math.min(cmin, c); cmax = Math.max(cmax, c); rmin = Math.min(rmin, r); rmax = Math.max(rmax, r);
  }
  const length = Math.max(1, cmax - cmin);
  const cMid = (cmin + cmax) / 2, rMid = (rmin + rmax) / 2;

  const front = new Int32Array(cols * rows).fill(-1);
  const back = new Int32Array(cols * rows).fill(-1);
  const pos: number[] = [];
  const uv: number[] = [];
  const al: number[] = [];

  const sampleUv = (c: number, r: number): [number, number] => {
    // Pull samples near the edge inwards along the distance gradient, so the
    // texture does not pick up the background the fish was cut out of.
    const i = r * cols + c;
    const d = dist[i]!;
    let x = srcX[i]!, y = srcY[i]!;
    const inset = 2.5 - d;
    if (inset > 0) {
      const gx = (dist[r * cols + Math.min(cols - 1, c + 1)]! - dist[r * cols + Math.max(0, c - 1)]!) / 2;
      const gy = (dist[Math.min(rows - 1, r + 1) * cols + c]! - dist[Math.max(0, r - 1) * cols + c]!) / 2;
      const g = Math.hypot(gx, gy);
      if (g > 1e-6) {
        const tc = Math.min(cols - 1, Math.max(0, Math.round(c + (gx / g) * inset)));
        const tr = Math.min(rows - 1, Math.max(0, Math.round(r + (gy / g) * inset)));
        const j = tr * cols + tc;
        if (inside[j]) { x = srcX[j]!; y = srcY[j]!; }
      }
    }
    return [x / options.imageWidth, 1 - y / options.imageHeight];
  };

  let maxZ = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!isInside(c, r)) continue;
      const i = r * cols + c;
      const x = (c - cMid) / length;
      const y = -(r - rMid) / length;
      const [u, v] = sampleUv(c, r);
      const a = (c - cmin) / length;
      if (isRim(c, r)) {
        front[i] = back[i] = pos.length / 3;
        pos.push(x, y, 0); uv.push(u, v); al.push(a);
        continue;
      }
      const d = Math.min(D, dist[i]! - 1);
      const z = (k * Math.sqrt(Math.max(0, d * (2 * D - d)))) / length;
      maxZ = Math.max(maxZ, z);
      front[i] = pos.length / 3;
      pos.push(x, y, z); uv.push(u, v); al.push(a);
      back[i] = pos.length / 3;
      pos.push(x, y, -z); uv.push(u, v); al.push(a);
    }
  }

  const idx: number[] = [];
  const tri = (ids: Int32Array, p: number, q: number, s2: number, reverse: boolean) => {
    if (reverse) idx.push(ids[p]!, ids[s2]!, ids[q]!);
    else idx.push(ids[p]!, ids[q]!, ids[s2]!);
  };
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c, b = a + 1, cc = a + cols, d = cc + 1;
      const ia = inside[a]!, ib = inside[b]!, ic = inside[cc]!, id = inside[d]!;
      const n = ia + ib + ic + id;
      if (n < 3) continue;
      // Triangles listed counter-clockwise as seen from +Z (row index runs down).
      const faces: [number, number, number][] = [];
      if (n === 4) { faces.push([a, cc, b], [b, cc, d]); }
      else if (!ia) faces.push([b, cc, d]);
      else if (!ib) faces.push([a, cc, d]);
      else if (!ic) faces.push([a, d, b]);
      else faces.push([a, cc, b]);
      for (const [p, q, s2] of faces) {
        tri(front, p, q, s2, false);
        tri(back, p, q, s2, true);
      }
    }
  }

  return {
    positions: new Float32Array(pos),
    uvs: new Float32Array(uv),
    along: new Float32Array(al),
    indices: new Uint32Array(idx),
    height: (rmax - rmin) / length,
    thickness: 2 * maxZ,
  };
}

/** Every directed edge has its reverse: the surface has no holes. */
export function isClosed(g: FishGeometry): boolean {
  const edges = new Map<string, number>();
  const add = (p: number, q: number) => {
    const key = `${p},${q}`;
    edges.set(key, (edges.get(key) ?? 0) + 1);
  };
  for (let t = 0; t < g.indices.length; t += 3) {
    const a = g.indices[t]!, b = g.indices[t + 1]!, c = g.indices[t + 2]!;
    add(a, b); add(b, c); add(c, a);
  }
  for (const [key, count] of edges) {
    const [p, q] = key.split(',');
    if ((edges.get(`${q},${p}`) ?? 0) !== count) return false;
  }
  return true;
}
