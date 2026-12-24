/**
 * From a cut-out's body profile to the rings of a 3D body (spec 071).
 *
 * Pure: no WebGL, no DOM, so the shape maths is unit-tested on its own.
 * Fish space: +x is forward, the nose at x = +length/2, y up, z to the fish's
 * left. One unit is one inch.
 */
import type { BodyPlan } from './bodyPlans';

/** What scripts/fish3d/cutout.py writes next to each cut-out. */
export interface CutoutProfile {
  width: number;
  height: number;
  noseX: number;
  tailX: number;
  /** Per column, nose to tail: x in px, and the body's top and bottom in px. */
  x: number[];
  top: number[];
  bottom: number[];
}

export interface Ring {
  /** Position along the body: 0 nose, 1 tail base. */
  t: number;
  /** Fish-space x of the ring. */
  x: number;
  /** Fish-space y of the ring's centre. */
  cy: number;
  /** Half-depth and half-width, fish space. */
  h: number;
  w: number;
  /** Photo column (px) and the photo's top/bottom rows there, for texturing. */
  u: number;
  rowTop: number;
  rowBottom: number;
}

export interface BodyShape {
  rings: Ring[];
  /** Inches per photo pixel. */
  scale: number;
  /** Fish-space x of the nose and of the tail base. */
  noseX: number;
  tailX: number;
  /** Total length including the tail fin, inches. */
  length: number;
  /** Photo row that maps to fish-space y = 0. */
  midRow: number;
}

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Lay out the rings. The photo fixes the outline; the plan fixes thickness
 * and the taper to the tail base, which several portraits crop off.
 */
export function bodyShape(profile: CutoutProfile, plan: BodyPlan, lengthIn: number, caudalShare?: number): BodyShape {
  const n = profile.x.length;
  const bodyLen = lengthIn * (caudalShare === undefined ? plan.bodyShare : 1 - caudalShare);
  const bodyPx = Math.max(1, profile.noseX - profile.tailX);
  const scale = bodyLen / bodyPx;
  const noseX = lengthIn / 2;
  const tailX = noseX - bodyLen;

  let maxHalf = 0;
  let sumMid = 0;
  for (let i = 0; i < n; i++) {
    const half = (profile.bottom[i]! - profile.top[i]!) / 2;
    if (half > maxHalf) { maxHalf = half; }
    sumMid += (profile.top[i]! + profile.bottom[i]!) / 2;
  }
  const midRow = sumMid / n;
  const pedHalf = maxHalf * plan.peduncle;
  const tailMid = (profile.top[n - 1]! + profile.bottom[n - 1]!) / 2;

  // A plan that fixes depth: a canonical eel-like envelope, full behind the
  // head, tapering to the tail; the photo's own outline only textures it.
  const canonical = plan.depthRatio === undefined ? undefined : (plan.depthRatio * bodyPx) / 2;
  const rings: Ring[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const top = profile.top[i]!;
    const bottom = profile.bottom[i]!;
    let half = canonical === undefined
      ? (bottom - top) / 2
      : canonical * (0.3 + 0.7 * Math.sqrt(smooth(0, 0.12, t))) * (1 - 0.55 * smooth(0.45, 1, t));
    let mid = (top + bottom) / 2;
    // Taper toward the tail base: blend the photo's depth down to the plan's
    // peduncle, and its centre line toward the tail's, over the last stretch.
    const k = smooth(plan.taperFrom, 1, t);
    half = half * (1 - k) + Math.min(half, pedHalf) * k;
    mid = mid * (1 - k * 0.5) + tailMid * k * 0.5;
    // Round the nose: the first few columns close toward a point.
    const nose = smooth(0, 0.06, t);
    half *= 0.35 + 0.65 * nose;
    // Thickness: fullest behind the head, thinning toward the tail.
    const w = half * plan.thickness * (1 - 0.45 * smooth(0.35, 1, t));
    rings.push({
      t,
      x: noseX - t * bodyLen,
      cy: -(mid - midRow) * scale,
      h: half * scale,
      w: w * scale,
      u: profile.x[i]!,
      rowTop: top,
      rowBottom: bottom,
    });
  }
  return { rings, scale, noseX, tailX, length: lengthIn, midRow };
}

/** Fish-space position of a point given in cut-out pixels. */
export function pixelToFish(shape: BodyShape, profile: CutoutProfile, px: number, py: number) {
  return {
    x: shape.noseX - (profile.noseX - px) * shape.scale,
    y: -(py - shape.midRow) * shape.scale,
  };
}

/** The ring nearest a body position t (0 nose, 1 tail base). */
export function ringAt(shape: BodyShape, t: number): Ring {
  const i = Math.round(Math.min(1, Math.max(0, t)) * (shape.rings.length - 1));
  return shape.rings[i]!;
}
