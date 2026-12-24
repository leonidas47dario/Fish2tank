/**
 * Spec 069 (FR-X01): one photo in, one swimming fish out.
 */
import { describe, expect, it } from 'vitest';
import { segment } from './segment';
import { silhouette } from './silhouette';
import { inflate, isClosed } from './fish-mesh';
import { buildFishModel } from './pipeline';
import { drawTestFish } from './test-fish';
import { FlowGraph } from './maxflow';

describe('maxflow', () => {
  it('finds the minimum cut of a small graph', () => {
    // s=0, t=3; the cheapest way to separate them cuts 1->3 (2) and 0->2 (1).
    const g = new FlowGraph(4, 8);
    g.add(0, 1, 4); g.add(0, 2, 1); g.add(1, 3, 2); g.add(2, 3, 5); g.add(1, 2, 1);
    const side = g.minCut(0, 3);
    expect(side[0]).toBe(1);
    expect(side[3]).toBe(0);
  });
});

describe('segment', () => {
  it('cuts out the fish and leaves the background', () => {
    const img = drawTestFish();
    const s = segment(img);
    expect(s.confidence).toBe('ok');
    const { mask } = s;
    const at = (x: number, y: number) => {
      const mx = Math.floor((x - mask.originX) / mask.scale), my = Math.floor((y - mask.originY) / mask.scale);
      return mask.data[my * mask.width + mx];
    };
    expect(at(img.width * 0.55, img.height * 0.5)).toBe(1); // mid-body
    expect(at(img.width * 0.92, img.height * 0.15)).toBe(0); // open water
    expect(at(img.width * 0.5, img.height * 0.92)).toBe(0); // sand
  });

  it('says so when there is nothing to cut out, rather than inventing a fish', () => {
    const W = 120, H = 80;
    const data = new Uint8ClampedArray(W * H * 4).fill(128);
    const s = segment({ width: W, height: H, data });
    expect(s.confidence).toBe('low');
    expect(s.reason).toBeTruthy();
  });
});

describe('silhouette', () => {
  it('finds the head on the right', () => {
    const img = drawTestFish();
    const sil = silhouette(segment(img).mask, { image: img });
    expect(sil.headGuess).toBe('right');
  });

  it('finds the head on the left, and flip overrides it', () => {
    const img = drawTestFish({ headLeft: true });
    const mask = segment(img).mask;
    expect(silhouette(mask, { image: img }).headGuess).toBe('left');
    // Either way the model is laid out head at +X; flip reverses that choice.
    const a = silhouette(mask, { image: img });
    const b = silhouette(mask, { image: img, flip: true });
    const firstCol = (s: typeof a) => Array.from({ length: s.rows }, (_, r) => s.srcX[r * s.cols + 1]!);
    expect(Math.sign(firstCol(a)[Math.floor(a.rows / 2)]! - firstCol(b)[Math.floor(b.rows / 2)]!)).not.toBe(0);
  });
});

describe('inflate', () => {
  const img = drawTestFish();
  const { geometry: g } = buildFishModel(img);

  it('is closed: every edge is shared by two faces', () => {
    expect(isClosed(g)).toBe(true);
  });

  it('is one fish long, round in the body and thin at the edge', () => {
    let minX = Infinity, maxX = -Infinity;
    for (let i = 0; i < g.positions.length; i += 3) { minX = Math.min(minX, g.positions[i]!); maxX = Math.max(maxX, g.positions[i]!); }
    expect(maxX - minX).toBeCloseTo(1, 1);
    expect(g.thickness).toBeGreaterThan(0.05);
    expect(g.thickness).toBeLessThan(g.height);
  });

  it('marks the snout 1 and the tail 0 for the swimming wave', () => {
    let headAlong = 0, tailAlong = 1;
    for (let i = 0; i < g.along.length; i++) {
      const x = g.positions[i * 3]!;
      if (x > 0.45) headAlong = Math.max(headAlong, g.along[i]!);
      if (x < -0.45) tailAlong = Math.min(tailAlong, g.along[i]!);
    }
    expect(headAlong).toBeGreaterThan(0.9);
    expect(tailAlong).toBeLessThan(0.1);
  });

  it('faces outward: front faces point +Z', () => {
    // Sum of face normals' Z over faces whose vertices all have z > 0.
    let z = 0;
    const P = g.positions;
    for (let t = 0; t < g.indices.length; t += 3) {
      const [a, b, c] = [g.indices[t]! * 3, g.indices[t + 1]! * 3, g.indices[t + 2]! * 3];
      if (P[a + 2]! <= 0 || P[b + 2]! <= 0 || P[c + 2]! <= 0) continue;
      const ux = P[b]! - P[a]!, uy = P[b + 1]! - P[a + 1]!, vx = P[c]! - P[a]!, vy = P[c + 1]! - P[a + 1]!;
      z += ux * vy - uy * vx;
    }
    expect(z).toBeGreaterThan(0);
  });

  it('accepts a narrower body', () => {
    const narrow = inflate(silhouette(segment(img).mask, { image: img }), { imageWidth: img.width, imageHeight: img.height, widthRatio: 0.2 });
    expect(narrow.thickness).toBeLessThan(g.thickness);
  });
});
