/**
 * Spec 070: a model from an image-to-3D service, laid out as a fish.
 */
import { describe, expect, it } from 'vitest';
import { normaliseFish } from './glb-fish';

/**
 * A point cloud shaped like a fish: deep body with an eye-free head end at
 * +X, a narrow peduncle and a flared tail at -X, then rotated and scaled the
 * way a service might hand it back.
 */
function fishCloud(angle: number, scale: number) {
  const pts: number[] = [];
  for (let i = 0; i <= 200; i++) {
    const x = -1 + (2 * i) / 200;
    // Half-depth along the body: tail fan, peduncle, round body, blunt head.
    const h = x < -0.75 ? 0.15 + (-0.75 - x) * 1.6 : x < -0.45 ? 0.08 : Math.sqrt(Math.max(0, 1 - ((x - 0.25) / 0.75) ** 2)) * 0.45 + 0.03;
    const w = x < -0.45 ? 0.01 : h * 0.4;
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      pts.push(x, Math.sin(a) * h, Math.cos(a) * w);
    }
  }
  const c = Math.cos(angle), s = Math.sin(angle);
  const out = new Float32Array(pts.length);
  for (let i = 0; i < pts.length; i += 3) {
    const x = pts[i]!, y = pts[i + 1]!, z = pts[i + 2]!;
    out[i] = (x * c - z * s) * scale + 5;
    out[i + 1] = y * scale - 2;
    out[i + 2] = (x * s + z * c) * scale + 1;
  }
  return out;
}

describe('normaliseFish', () => {
  it('lays any pose out one length long, centred, along X', () => {
    const g = normaliseFish({ positions: fishCloud(1.1, 37) });
    let minX = Infinity, maxX = -Infinity, sumY = 0;
    for (let i = 0; i < g.positions.length; i += 3) {
      minX = Math.min(minX, g.positions[i]!); maxX = Math.max(maxX, g.positions[i]!); sumY += g.positions[i + 1]!;
    }
    expect(maxX - minX).toBeCloseTo(1, 3);
    expect((maxX + minX) / 2).toBeCloseTo(0, 3);
    expect(g.thickness).toBeLessThan(g.height);
  });

  it('puts the head at +X and the tail at -X, from either way round', () => {
    for (const angle of [0.3, 0.3 + Math.PI]) {
      const g = normaliseFish({ positions: fishCloud(angle, 10) });
      // The deep body (big |y|) should sit on the +X half.
      let front = 0, back = 0;
      for (let i = 0; i < g.positions.length; i += 3) {
        const depth = Math.abs(g.positions[i + 1]!);
        if (g.positions[i]! > 0.1) front = Math.max(front, depth);
        if (g.positions[i]! < -0.1 && g.positions[i]! > -0.3) back = Math.max(back, depth);
      }
      expect(front).toBeGreaterThan(back);
    }
  });

  it('runs along from 0 at the tail to 1 at the snout, and flip swaps them', () => {
    const g = normaliseFish({ positions: fishCloud(0, 1) });
    const f = normaliseFish({ positions: fishCloud(0, 1) }, { flip: true });
    expect(Math.min(...g.along)).toBeCloseTo(0, 3);
    expect(Math.max(...g.along)).toBeCloseTo(1, 3);
    // Same vertex, opposite ends.
    expect(g.along[0]! + f.along[0]!).toBeCloseTo(1, 3);
  });
});
