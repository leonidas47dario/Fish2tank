/**
 * A fish, built from its photo (spec 071).
 *
 * The body is lofted through the rings `profile.ts` lays out, and the photo is
 * wrapped onto both flanks, fitted column by column, so what was photographed
 * lands on the body. Fins are generated, because background removal drops
 * translucent fins. Eyes get a glossy cornea so they catch the light. Every
 * part shares one set of swim uniforms, so fins, eyes and the shadow follow
 * the body's wave exactly.
 */
import * as THREE from 'three';
import { BODY_PLANS, type BodyPlan } from './bodyPlans';
import { patch, swimUniforms, type Uniforms } from './patch';
import { bodyShape, pixelToFish, ringAt, type BodyShape, type CutoutProfile } from './profile';
import type { CaudalSpec, FinSpec, Species3D } from './species3d';

export interface FishAsset {
  def: Species3D;
  profile: CutoutProfile;
  texture: THREE.Texture;
  /** The cut-out's pixels, for sampling fin tints. */
  pixels: ImageData;
  lengthIn: number;
}

/** Geometry and base materials shared by every fish of a species. */
export interface FishKit {
  asset: FishAsset;
  plan: BodyPlan;
  shape: BodyShape;
  body: THREE.BufferGeometry;
  fins: Array<{ geometry: THREE.BufferGeometry; tint: THREE.Color }>;
  paddles: Array<{ geometry: THREE.BufferGeometry; tint: THREE.Color; place: (g: THREE.Object3D, side: number) => void; flap: number }>;
  /**
   * A clear cornea per side, over the eye the photo already shows: it adds
   * the wet highlight, not a second pupil. One geometry per side, because
   * mirroring by scale would flip the swim offset too.
   */
  eyes: THREE.BufferGeometry[];
  bodyMaterial: THREE.MeshPhysicalMaterial;
  finAlpha: THREE.Texture;
}

export interface FishInstance {
  group: THREE.Group;
  uniforms: Uniforms;
  pickable: THREE.Mesh;
  paddles: Array<{ obj: THREE.Object3D; side: number; flap: number }>;
  kit: FishKit;
}

const AROUND = 32;
// Superellipse exponents: fuller than an ellipse at the flanks, like a fish.
const PY = 0.9;
const PZ = 0.78;
const sgnPow = (v: number, p: number) => Math.sign(v) * Math.abs(v) ** p;

function bodyGeometry(shape: BodyShape, profile: CutoutProfile): THREE.BufferGeometry {
  const { rings } = shape;
  const W = profile.width;
  const H = profile.height;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (const r of rings) {
    const mid = (r.rowTop + r.rowBottom) / 2;
    const half = (r.rowBottom - r.rowTop) / 2;
    for (let j = 0; j < AROUND; j++) {
      const th = Math.PI / 2 + (j / AROUND) * Math.PI * 2;
      const sy = sgnPow(Math.sin(th), PY);
      const cz = sgnPow(Math.cos(th), PZ);
      pos.push(r.x, r.cy + r.h * sy, r.w * cz);
      uv.push(r.u / W, 1 - (mid - half * sy) / H);
    }
  }
  const first = rings[0]!;
  const last = rings[rings.length - 1]!;
  // Close the nose and the tail base with a point each.
  const noseI = pos.length / 3;
  pos.push(first.x + first.h * 0.35, first.cy, 0);
  uv.push(Math.min(1, (first.u + 2) / W), 1 - (first.rowTop + first.rowBottom) / 2 / H);
  const tailI = pos.length / 3;
  pos.push(last.x - last.h * 0.2, last.cy, 0);
  uv.push(last.u / W, 1 - (last.rowTop + last.rowBottom) / 2 / H);

  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < AROUND; j++) {
      const a = i * AROUND + j;
      const b = i * AROUND + ((j + 1) % AROUND);
      const c = (i + 1) * AROUND + j;
      const d = (i + 1) * AROUND + ((j + 1) % AROUND);
      idx.push(a, c, b, b, c, d);
    }
  }
  const lastRow = (rings.length - 1) * AROUND;
  for (let j = 0; j < AROUND; j++) {
    const j1 = (j + 1) % AROUND;
    idx.push(noseI, j, j1);
    idx.push(tailI, lastRow + j1, lastRow + j);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A flat grid fin in the fish's midplane: u runs along the base, v outward. */
function gridFin(n: number, m: number, at: (u: number, v: number) => [number, number]): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= m; j++) {
      const [x, y] = at(i / n, j / m);
      pos.push(x, y, 0);
      uv.push(i / n, j / m);
    }
  }
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < m; j++) {
      const a = i * (m + 1) + j;
      const b = a + 1;
      const c = a + (m + 1);
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function finHeight(shape: FinSpec['shape'], u: number): number {
  switch (shape) {
    case 'pointed': return u ** 0.7 * (1 - 0.1 * u) * smooth(0, 0.12, u) + 0.0;
    case 'low': return smooth(0, 0.2, u) * (0.8 + 0.2 * Math.sin(Math.PI * u));
    default: return Math.sin(Math.PI * Math.min(1, u * 1.05)) ** 0.7;
  }
}

function medianFin(shape: BodyShape, spec: FinSpec, side: 1 | -1, hMax: number): THREE.BufferGeometry {
  const bodyLen = shape.noseX - shape.tailX;
  return gridFin(20, 6, (u, v) => {
    const t = spec.from + (spec.to - spec.from) * u;
    const ring = ringAt(shape, Math.min(1, t));
    const x = shape.noseX - t * bodyLen;
    const base = ring.cy + side * ring.h * 0.86;
    const height = spec.height * hMax * finHeight(spec.shape, u);
    const sweep = (spec.sweep ?? 0.4) * height * v;
    return [x - sweep, base + side * height * v];
  });
}

function caudalFin(shape: BodyShape, spec: CaudalSpec, plan: BodyPlan): THREE.BufferGeometry {
  const last = shape.rings[shape.rings.length - 1]!;
  const R = shape.length * (spec.size ?? 1 - plan.bodyShare);
  const he = last.h;
  const reach = { forked: 0.55, rounded: 0.42, truncate: 0.5, pointed: 0.12 }[spec.shape];
  const radius = (p: number) => {
    const a = Math.abs(p);
    switch (spec.shape) {
      case 'forked': return 0.55 + 0.45 * a ** 0.9;
      case 'rounded': return 1 - 0.32 * a * a;
      case 'truncate': return 0.92 + 0.08 * a;
      case 'pointed': return 0.12 + 0.88 * (1 - a) ** 0.6;
    }
  };
  return gridFin(16, 8, (u, v) => {
    const p = u * 2 - 1;
    const x = last.x + R * 0.06 - v * R * radius(p);
    const y = last.cy + p * (he * 0.92 * (1 - v) + (he + R * reach) * v);
    return [x, y];
  });
}

function paddle(len: number, wid: number): THREE.BufferGeometry {
  // A rounded paddle, base at the origin, extending along -x (backwards).
  return gridFin(8, 5, (u, v) => {
    const w = Math.sin(Math.PI * Math.min(1, 0.15 + 0.85 * v)) ** 0.5 * wid;
    return [-v * len, (u - 0.5) * w];
  });
}

/** Translucent fin membrane: faint rays, fading toward the edge. */
function finAlphaTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(128, 128);
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      const u = x / 127;
      const v = 1 - y / 127; // canvas y is down; uv v=0 at the base
      const ray = Math.abs(Math.sin(u * Math.PI * 14)) ** 6;
      const edge = 1 - smooth(0.72, 1, v);
      const a = (0.55 + 0.35 * ray) * edge * (0.8 + 0.2 * (1 - v));
      const k = (y * 128 + x) * 4;
      const g = Math.round(Math.min(1, a) * 255);
      img.data[k] = g; img.data[k + 1] = g; img.data[k + 2] = g; img.data[k + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

let sharedFinAlpha: THREE.Texture | undefined;

/** Average colour of the solid pixels within r of (px, py), in linear light. */
function sample(p: ImageData, px: number, py: number, r: number): THREE.Color {
  let rs = 0, gs = 0, bs = 0, n = 0;
  for (let y = Math.max(0, Math.floor(py - r)); y < Math.min(p.height, py + r); y++) {
    for (let x = Math.max(0, Math.floor(px - r)); x < Math.min(p.width, px + r); x++) {
      const k = (y * p.width + x) * 4;
      if (p.data[k + 3]! < 200) continue;
      rs += p.data[k]!; gs += p.data[k + 1]!; bs += p.data[k + 2]!; n++;
    }
  }
  const c = new THREE.Color();
  if (n === 0) return c.setRGB(0.6, 0.6, 0.6, THREE.SRGBColorSpace);
  return c.setRGB(rs / n / 255, gs / n / 255, bs / n / 255, THREE.SRGBColorSpace);
}

const tint = (hex: string | undefined, fallback: THREE.Color) =>
  (hex ? new THREE.Color().setStyle(hex, THREE.SRGBColorSpace) : fallback.clone());

export function buildKit(asset: FishAsset): FishKit {
  const { def, profile, pixels } = asset;
  const plan = BODY_PLANS[def.plan];
  const shape = bodyShape(profile, plan, asset.lengthIn, def.fins.caudal.size);
  const body = bodyGeometry(shape, profile);
  let hMax = 0;
  for (const r of shape.rings) hMax = Math.max(hMax, r.h);

  const colAt = (t: number) => profile.noseX - t * (profile.noseX - profile.tailX);
  const rowOf = (t: number, edge: 'top' | 'bottom' | 'mid') => {
    const i = Math.round(Math.min(1, t) * (profile.x.length - 1));
    const top = profile.top[i]!;
    const bottom = profile.bottom[i]!;
    return edge === 'top' ? top + (bottom - top) * 0.12 : edge === 'bottom' ? bottom - (bottom - top) * 0.12 : (top + bottom) / 2;
  };
  const sr = Math.max(3, (profile.noseX - profile.tailX) * 0.04);
  const bodyTint = sample(pixels, colAt(0.55), rowOf(0.55, 'mid'), sr * 2);

  const fins: FishKit['fins'] = [];
  const f = def.fins;
  if (f.dorsal) {
    const mid = (f.dorsal.from + Math.min(1, f.dorsal.to)) / 2;
    fins.push({ geometry: medianFin(shape, f.dorsal, 1, hMax), tint: tint(f.dorsal.tint, sample(pixels, colAt(mid), rowOf(mid, 'top'), sr)) });
  }
  if (f.anal) {
    const mid = (f.anal.from + Math.min(1, f.anal.to)) / 2;
    fins.push({ geometry: medianFin(shape, f.anal, -1, hMax), tint: tint(f.anal.tint, sample(pixels, colAt(mid), rowOf(mid, 'bottom'), sr)) });
  }
  fins.push({ geometry: caudalFin(shape, f.caudal, plan), tint: tint(f.caudal.tint, sample(pixels, colAt(0.97), rowOf(0.97, 'mid'), sr)) });

  const paddles: FishKit['paddles'] = [];
  if (f.pectoral) {
    const p = f.pectoral;
    const ring = ringAt(shape, p.at);
    const len = hMax * 2 * p.size;
    paddles.push({
      geometry: paddle(len, len * 0.55),
      tint: tint(p.tint, bodyTint),
      flap: 1,
      place: (g, side) => {
        g.position.set(ring.x, ring.cy - ring.h * 0.3, side * ring.w * 0.85);
        g.rotation.set(0, side * 0.55, -0.25);
      },
    });
  }
  if (f.pelvic) {
    const p = f.pelvic;
    const ring = ringAt(shape, p.at);
    const len = hMax * 2 * p.size;
    paddles.push({
      geometry: paddle(len, len * 0.4),
      tint: tint(p.tint, sample(pixels, colAt(p.at), rowOf(p.at, 'bottom'), sr)),
      flap: 0.25,
      place: (g, side) => {
        g.position.set(ring.x, ring.cy - ring.h * 0.88, side * ring.w * 0.35);
        g.rotation.set(side * 0.35, 0, 0.9);
      },
    });
  }

  // Eyes: placed on the body surface at the eye's photo position.
  const e = pixelToFish(shape, profile, def.eye.x, def.eye.y);
  const er = def.eye.r * shape.scale;
  const eyeT = (profile.noseX - def.eye.x) / Math.max(1, profile.noseX - profile.tailX);
  const er0 = ringAt(shape, eyeT);
  const sy = Math.min(0.98, Math.abs((e.y - er0.cy) / Math.max(er0.h, 1e-3)));
  const surfZ = er0.w * Math.abs(Math.cos(Math.asin(sy ** (1 / PY)))) ** PZ;
  const eyes = [1, -1].map((side) => {
    const cornea = new THREE.SphereGeometry(er * 1.05, 24, 14);
    cornea.scale(1, 1, 0.32);
    cornea.translate(e.x, e.y, side * surfZ * 0.97);
    return cornea;
  });

  const bodyMaterial = new THREE.MeshPhysicalMaterial({
    map: asset.texture,
    bumpMap: asset.texture,
    bumpScale: 0.6,
    roughness: 0.42,
    metalness: 0,
    clearcoat: 0.55,
    clearcoatRoughness: 0.28,
    sheen: def.plan === 'slim' ? 0.4 : 0.15,
    sheenColor: new THREE.Color(0xbfe8ff),
    iridescence: def.plan === 'slim' ? 0.35 : 0.1,
  });

  sharedFinAlpha ??= finAlphaTexture();
  return { asset, plan, shape, body, fins, paddles, eyes, bodyMaterial, finAlpha: sharedFinAlpha };
}

/** One swimming fish from a species kit. */
export function makeFish(kit: FishKit, seed: number, shadows: boolean): FishInstance {
  const s = kit.plan.swim;
  const uniforms = swimUniforms({
    amp: s.amplitude, wave: s.wavelength, exp: s.exponent, base: s.base,
    noseX: kit.shape.noseX, len: kit.shape.length, phase: seed * 6.283,
  });
  const group = new THREE.Group();

  const bodyMat = patch(kit.bodyMaterial.clone(), { swim: uniforms, caustics: 0.3 });
  const body = new THREE.Mesh(kit.body, bodyMat);
  body.castShadow = shadows;
  body.customDepthMaterial = patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), { swim: uniforms });
  group.add(body);

  for (const fin of kit.fins) {
    const m = patch(new THREE.MeshStandardMaterial({
      color: fin.tint, alphaMap: kit.finAlpha, transparent: true, side: THREE.DoubleSide,
      depthWrite: false, roughness: 0.55, metalness: 0,
    }), { swim: uniforms, caustics: 0.3 });
    const mesh = new THREE.Mesh(fin.geometry, m);
    mesh.renderOrder = 2;
    group.add(mesh);
  }

  const paddles: FishInstance['paddles'] = [];
  for (const p of kit.paddles) {
    for (const side of [1, -1]) {
      const m = new THREE.MeshStandardMaterial({
        color: p.tint, alphaMap: kit.finAlpha, transparent: true, side: THREE.DoubleSide,
        depthWrite: false, roughness: 0.55,
      });
      const mesh = new THREE.Mesh(p.geometry, m);
      mesh.renderOrder = 2;
      const pivot = new THREE.Object3D();
      p.place(pivot, side);
      pivot.add(mesh);
      group.add(pivot);
      paddles.push({ obj: pivot, side, flap: p.flap });
    }
  }

  // Black and additive: the diffuse adds nothing, so only the reflection of
  // the light shows, which is what makes an eye look wet.
  const cornea = patch(new THREE.MeshPhysicalMaterial({
    color: 0x000000, roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.03, specularIntensity: 1,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  }), { swim: uniforms });
  for (const eye of kit.eyes) {
    const c = new THREE.Mesh(eye, cornea);
    c.renderOrder = 3;
    group.add(c);
  }

  return { group, uniforms, pickable: body, paddles, kit };
}
