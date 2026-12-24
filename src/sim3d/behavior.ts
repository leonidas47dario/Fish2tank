/**
 * How a fish moves in the tank - spec 069 (FR-X01).
 *
 * PURE: `step(world, dt, rng)` is a function of the world, the time step and a
 * seeded random source (`rng.ts`), so a test can replay a minute of swimming
 * and assert on it. No three.js; the renderer only reads positions back out.
 *
 * WHAT MAKES IT LOOK LIKE A FISH, rather than a boid:
 *   - Burst-and-glide. Most fish swim in pulses: a few tail beats, then a
 *     coast. Speed rises and decays instead of holding constant.
 *   - A turn-rate limit, tighter for small fish, and a pitch limit - fish bank
 *     and climb gently; they do not loop.
 *   - Zone keeping from the catalog's water level, as a soft spring, so a
 *     mid-water fish can still dip.
 *   - Hovering and, for bottom dwellers, resting on the substrate.
 *   - Schooling (separation, alignment, cohesion) only between fish of the
 *     same kind, and only for species the catalog says shoal.
 *
 * Coordinates are the water volume in centimetres: x along the tank's length,
 * y up from the substrate, z front to back.
 */
import type { Rng } from './rng';
import { range } from './rng';
import type { SwimTraits } from './traits';

export type Vec3 = { x: number; y: number; z: number };
export interface Tank { length: number; height: number; depth: number }
export type SwimMode = 'cruise' | 'hover' | 'rest';

export interface FishAgent {
  id: string;
  /** Fish of the same kind school with each other and nothing else. */
  group: string;
  traits: SwimTraits;
  pos: Vec3;
  /** Unit heading. */
  dir: Vec3;
  speed: number;
  mode: SwimMode;
  modeLeft: number;
  target: Vec3;
  targetLeft: number;
  /** Seconds into the current burst-and-glide cycle. */
  pulse: number;
  pulseLength: number;
  /** Tail beat, for the renderer. */
  tailPhase: number;
  tailAmp: number;
  /** Signed yaw rate, rad/s, for bending the body into a turn. */
  yawRate: number;
}

export interface World { tank: Tank; fish: FishAgent[] }

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const add = (a: Vec3, b: Vec3) => v(a.x + b.x, a.y + b.y, a.z + b.z);
const sub = (a: Vec3, b: Vec3) => v(a.x - b.x, a.y - b.y, a.z - b.z);
const mul = (a: Vec3, s: number) => v(a.x * s, a.y * s, a.z * s);
const len = (a: Vec3) => Math.hypot(a.x, a.y, a.z);
const norm = (a: Vec3) => { const l = len(a); return l > 1e-9 ? mul(a, 1 / l) : v(1, 0, 0); };
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;

/**
 * Keep a fish's centre at least this far (cm) from the glass and substrate.
 * A quarter of a body length: the look-ahead turns a fish before its nose
 * reaches the glass, and a bigger margin left a large fish no room at all.
 */
function wallMargin(t: SwimTraits) { return Math.max(1.5, t.lengthCm * 0.25); }

/**
 * How far a fish's body reaches from its centre in direction `u` (unit): an
 * ellipsoid half a body long, and as deep and wide as its own model says (a
 * fifth of a length each way when unknown). A sphere would either let two
 * long fish overlap nose to tail or keep a shoal unnaturally far apart.
 */
export function bodyReach(f: FishAgent, u: Vec3): number {
  const L = f.traits.lengthCm;
  const a = 0.5 * L;
  const bh = 0.5 * L * (f.traits.bodyDepth ?? 0.4);
  const bw = 0.5 * L * (f.traits.bodyWidth ?? 0.4);
  const along = dot(u, f.dir);
  // Vertical part of what is left once the length axis is taken out.
  const rest = sub(u, mul(f.dir, along));
  const vert = rest.y;
  const lat2 = Math.max(0, dot(rest, rest) - vert * vert);
  return 1 / Math.sqrt((along * along) / (a * a) + (vert * vert) / (bh * bh) + lat2 / (bw * bw));
}

/** Closest the two bodies' centres may come along the line between them. */
export function contactDistance(f: FishAgent, o: FishAgent): number {
  const u = norm(sub(o.pos, f.pos));
  return bodyReach(f, u) + bodyReach(o, u);
}

function zoneBand(tank: Tank, t: SwimTraits): [number, number] {
  const m = wallMargin(t);
  const lo = Math.max(m, t.zone[0] * tank.height);
  const hi = Math.min(tank.height - m, t.zone[1] * tank.height);
  return lo < hi ? [lo, hi] : [tank.height / 2, tank.height / 2];
}

function pickTarget(tank: Tank, t: SwimTraits, rng: Rng): Vec3 {
  const m = wallMargin(t) + t.lengthCm;
  const [lo, hi] = zoneBand(tank, t);
  return v(
    range(rng, Math.min(m, tank.length / 2), Math.max(tank.length - m, tank.length / 2)),
    range(rng, lo, hi),
    range(rng, Math.min(m, tank.depth / 2), Math.max(tank.depth - m, tank.depth / 2)),
  );
}

export function spawn(id: string, group: string, traits: SwimTraits, tank: Tank, rng: Rng, near?: Vec3): FishAgent {
  const start = near
    ? clampInside(add(near, v(range(rng, -1, 1) * traits.lengthCm * 2, range(rng, -1, 1) * traits.lengthCm, range(rng, -1, 1) * traits.lengthCm * 2)), tank, traits)
    : pickTarget(tank, traits, rng);
  const a = range(rng, 0, Math.PI * 2);
  return {
    id, group, traits,
    pos: start,
    dir: v(Math.cos(a), 0, Math.sin(a)),
    speed: traits.cruiseBl * traits.lengthCm * 0.5,
    mode: 'cruise',
    modeLeft: range(rng, 4, 10),
    target: pickTarget(tank, traits, rng),
    targetLeft: range(rng, 3, 8),
    pulse: range(rng, 0, 1),
    pulseLength: range(rng, 1.1, 1.8),
    tailPhase: range(rng, 0, Math.PI * 2),
    tailAmp: 0.6,
    yawRate: 0,
  };
}

function clampInside(p: Vec3, tank: Tank, t: SwimTraits): Vec3 {
  const m = wallMargin(t);
  const c = (x: number, hi: number) => Math.min(Math.max(x, Math.min(m, hi / 2)), Math.max(hi - m, hi / 2));
  return v(c(p.x, tank.length), c(p.y, tank.height), c(p.z, tank.depth));
}

/** Rotate unit vector `from` toward `to` by at most `maxAngle` radians. */
export function turnToward(from: Vec3, to: Vec3, maxAngle: number): Vec3 {
  const cos = Math.min(1, Math.max(-1, dot(from, to)));
  const angle = Math.acos(cos);
  if (angle <= maxAngle || angle < 1e-6) return to;
  // Component of `to` perpendicular to `from`.
  let perp = sub(to, mul(from, cos));
  if (len(perp) < 1e-6) perp = v(-from.z, 0, from.x); // exactly opposite: turn flat
  perp = norm(perp);
  return norm(add(mul(from, Math.cos(maxAngle)), mul(perp, Math.sin(maxAngle))));
}

function chooseMode(f: FishAgent, rng: Rng): void {
  const r = rng();
  if (f.traits.benthic) {
    f.mode = r < 0.5 ? 'rest' : 'cruise';
    f.modeLeft = f.mode === 'rest' ? range(rng, 4, 12) : range(rng, 3, 8);
  } else {
    f.mode = r < 0.22 ? 'hover' : 'cruise';
    f.modeLeft = f.mode === 'hover' ? range(rng, 1.5, 4) : range(rng, 5, 14);
  }
}

export function step(world: World, dt: number, rng: Rng): void {
  const { tank, fish } = world;
  for (const f of fish) {
    const t = f.traits;
    const L = t.lengthCm;
    const cruise = t.cruiseBl * L;

    f.modeLeft -= dt;
    if (f.modeLeft <= 0) chooseMode(f, rng);
    f.targetLeft -= dt;
    if (f.targetLeft <= 0 || len(sub(f.target, f.pos)) < 2 * L) {
      f.target = pickTarget(tank, t, rng);
      f.targetLeft = range(rng, 4, 10);
    }

    // --- Steering -------------------------------------------------------
    let steer = mul(norm(sub(f.target, f.pos)), 1.0);

    const [lo, hi] = zoneBand(tank, t);
    if (f.pos.y < lo) steer = add(steer, v(0, (lo - f.pos.y) / Math.max(4, L), 0));
    if (f.pos.y > hi) steer = add(steer, v(0, -(f.pos.y - hi) / Math.max(4, L), 0));

    // Glass and substrate: push back harder the closer, and look ahead.
    // Look ahead a few body lengths, but never so far that every wall of a
    // small tank pushes at once and the pushes cancel into nothing.
    const look = Math.min(Math.max(6, 2.5 * L), 0.4 * Math.min(tank.length, tank.depth, tank.height));
    const m = wallMargin(t);
    const ahead = add(f.pos, mul(f.dir, Math.min(look, f.speed * 0.8 + L)));
    const wall = (p: number, size: number) => {
      let s = 0;
      const dLo = p - m, dHi = size - m - p;
      if (dLo < look) s += ((look - Math.max(0, dLo)) / look) ** 2;
      if (dHi < look) s -= ((look - Math.max(0, dHi)) / look) ** 2;
      return s;
    };
    steer = add(steer, mul(v(
      wall(ahead.x, tank.length) + wall(f.pos.x, tank.length),
      f.mode === 'rest' ? 0 : wall(ahead.y, tank.height) + wall(f.pos.y, tank.height),
      wall(ahead.z, tank.depth) + wall(f.pos.z, tank.depth),
    ), 3));

    // Company. Personal space is measured from body to body, not centre to
    // centre, so a big fish keeps a big fish's distance.
    let sep = v(0, 0, 0), ali = v(0, 0, 0), coh = v(0, 0, 0), avoid = v(0, 0, 0), mates = 0;
    let blocked = false;
    for (const o of fish) {
      if (o === f) continue;
      const d = sub(f.pos, o.pos);
      const dist = len(d);
      if (dist < 1e-6) continue;
      const contact = contactDistance(f, o);
      const gap = dist - contact;
      const comfort = Math.max(1.5, 0.35 * Math.min(L, o.traits.lengthCm)) + (o.group === f.group ? 0 : 0.25 * Math.max(L, o.traits.lengthCm));
      if (gap < comfort) sep = add(sep, mul(norm(d), Math.min(3, (comfort - gap) / comfort) ** 2 * 2));
      // Look ahead: a fish in our path within a couple of body lengths gets
      // steered round, to the side it is already off, rather than bumped.
      const toOther = mul(d, -1);
      const along = dot(toOther, f.dir);
      if (along > 0 && along < contact + 2 * L) {
        const lateral = sub(toOther, mul(f.dir, along));
        const off = len(lateral);
        if (off < contact * 1.2) {
          const awayDir = off > 1e-3 ? mul(norm(lateral), -1) : v(-f.dir.z, 0, f.dir.x);
          avoid = add(avoid, mul(awayDir, (1 - along / (contact + 2 * L)) * 2.5));
          if (along < contact + 0.5 * L) blocked = true;
        }
      }
      if (t.schooling && o.group === f.group && dist < 7 * L) {
        ali = add(ali, o.dir); coh = add(coh, o.pos); mates++;
      }
    }
    steer = add(steer, mul(sep, 2.5));
    steer = add(steer, avoid);
    if (mates > 0) {
      steer = add(steer, mul(norm(ali), 1.1));
      steer = add(steer, mul(norm(sub(mul(coh, 1 / mates), f.pos)), 0.9));
    }

    if (f.mode === 'rest') {
      // Settle onto the substrate and stay put, nose level.
      steer = v(steer.x * 0.2, -1, steer.z * 0.2);
    }

    // Fish climb and dive gently.
    let desired = norm(steer);
    const maxPitch = f.mode === 'rest' ? 0.7 : 0.42;
    if (Math.abs(desired.y) > maxPitch) {
      // Keep the heading's compass direction and cap the climb. With nothing
      // pulling sideways, carry on the way the fish already faces.
      let hx = desired.x, hz = desired.z;
      if (Math.hypot(hx, hz) < 1e-3) { hx = f.dir.x; hz = f.dir.z; }
      if (Math.hypot(hx, hz) < 1e-3) { hx = 1; hz = 0; }
      const flat = Math.hypot(hx, hz);
      const s = Math.sqrt(1 - maxPitch * maxPitch) / flat;
      desired = norm(v(hx * s, Math.sign(desired.y) * maxPitch, hz * s));
    }

    // --- Turning ----------------------------------------------------------
    const before = f.dir;
    const turnScale = f.mode === 'hover' ? 0.5 : 1;
    f.dir = turnToward(f.dir, desired, t.turnRate * turnScale * dt);
    if (Math.abs(f.dir.y) > maxPitch + 0.05) {
      const flat = Math.hypot(f.dir.x, f.dir.z) || 1;
      const s2 = Math.sqrt(1 - maxPitch * maxPitch) / flat;
      f.dir = norm(v(f.dir.x * s2, Math.sign(f.dir.y) * maxPitch, f.dir.z * s2));
    }
    const cross = before.z * f.dir.x - before.x * f.dir.z; // yaw sign about +Y
    const yawAngle = Math.acos(Math.min(1, Math.max(-1, dot(before, f.dir))));
    f.yawRate = dt > 0 ? Math.sign(cross) * yawAngle / dt : 0;

    // --- Speed: burst and glide ------------------------------------------
    f.pulse += dt;
    if (f.pulse > f.pulseLength) { f.pulse = 0; f.pulseLength = range(rng, 1.0, 1.9); }
    const thrusting = f.pulse < f.pulseLength * 0.45;
    let want = 0;
    if (f.mode === 'cruise') want = thrusting ? cruise * 1.35 : cruise * 0.55;
    else if (f.mode === 'hover') want = cruise * 0.08;
    // A wall dead ahead means slow down while turning away.
    const nearWall = Math.min(f.pos.x - m, tank.length - m - f.pos.x, f.pos.z - m, tank.depth - m - f.pos.z);
    if (nearWall < L) want *= 0.5;
    if (blocked) want *= 0.35;
    const accel = (want > f.speed ? 3.0 : 1.2) * L;
    f.speed += Math.sign(want - f.speed) * Math.min(Math.abs(want - f.speed), accel * dt);

    if (f.mode === 'rest' && f.pos.y <= m + 0.2) f.speed = Math.min(f.speed, 0.05 * L);

    f.pos = clampInside(add(f.pos, mul(f.dir, f.speed * dt)), tank, t);
    if (f.mode === 'rest' && f.pos.y <= m + 0.2) f.dir = norm(v(f.dir.x, 0, f.dir.z));

    // --- Tail ---------------------------------------------------------------
    // Beat frequency rises with speed in body lengths; a thrust phase beats
    // harder than a glide. Animation parameters, spec 069.
    const bl = f.speed / L;
    const freq = 0.7 + bl * 1.6 + (thrusting && f.mode === 'cruise' ? 0.8 : 0);
    f.tailPhase = (f.tailPhase + 2 * Math.PI * freq * dt) % (Math.PI * 2);
    const ampWant = f.mode === 'rest' && f.speed < 0.1 * L ? 0.12 : thrusting ? 1 : 0.45;
    f.tailAmp += (ampWant - f.tailAmp) * Math.min(1, dt * 4);
  }
  separateBodies(world);
}

/**
 * Bodies never pass through each other. Steering keeps fish apart almost all
 * the time; this catches what steering misses (two fish turning into each
 * other at once) by pushing overlapping pairs apart, the smaller fish further,
 * the way a big fish shoulders a small one aside.
 */
export function separateBodies(world: World): void {
  const { fish, tank } = world;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < fish.length; i++) {
      for (let j = i + 1; j < fish.length; j++) {
        const a = fish[i]!, b = fish[j]!;
        const d = sub(b.pos, a.pos);
        const dist = len(d);
        const contact = contactDistance(a, b);
        if (dist >= contact) continue;
        const n = dist > 1e-6 ? mul(d, 1 / dist) : v(0, 1, 0);
        const overlap = contact - dist;
        const ma = a.traits.lengthCm ** 3, mb = b.traits.lengthCm ** 3;
        const shareA = mb / (ma + mb), shareB = ma / (ma + mb);
        a.pos = clampInside(add(a.pos, mul(n, -overlap * shareA)), tank, a.traits);
        b.pos = clampInside(add(b.pos, mul(n, overlap * shareB)), tank, b.traits);
      }
    }
  }
}

/** Build a world with each kind's group size, schooling fish spawned together. */
export function populate(
  tank: Tank,
  kinds: { id: string; traits: SwimTraits; count?: number }[],
  rng: Rng,
): World {
  const fish: FishAgent[] = [];
  for (const k of kinds) {
    const n = k.count ?? k.traits.groupSize;
    const anchor = pickTarget(tank, k.traits, rng);
    for (let i = 0; i < n; i++) {
      fish.push(spawn(`${k.id}#${i}`, k.id, k.traits, tank, rng, k.traits.schooling ? anchor : undefined));
    }
  }
  return { tank, fish };
}
