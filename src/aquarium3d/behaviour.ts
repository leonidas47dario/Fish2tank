/**
 * How the fish move (spec 071): steering, not keyframes.
 *
 * Pure and deterministic given its inputs and a seed, so it is unit-tested
 * without WebGL. Each fish wanders, keeps to the band of the water column its
 * catalog record names, stays off the glass, floor and surface, keeps its
 * distance from other fish, and, if its species schools, aligns with and
 * closes on its own kind (Reynolds 1987).
 */
export type Zone = 'top' | 'mid' | 'bottom' | 'all' | 'unknown';

export interface Vec3 { x: number; y: number; z: number }

export interface Agent {
  pos: Vec3;
  vel: Vec3;
  /** Index into the group list. */
  group: number;
  /** Per-fish phase for wander noise, tail beat and speed variation. */
  seed: number;
  /** Last frame's yaw rate (rad/s), for banking and body bend. */
  turn: number;
  /** 0..1, set when the fish is resting (eels lie on the sand). */
  rest: number;
}

export interface Group {
  /** Total length in inches. */
  length: number;
  zone: Zone;
  school: boolean;
  /** Cruise speed in inches per second. */
  cruise: number;
  /** Bottom-dwellers that sometimes stop and rest on the sand. */
  rests: boolean;
}

export interface Bounds {
  minX: number; maxX: number;
  minY: number; maxY: number;
  minZ: number; maxZ: number;
}

/** The band of water each zone keeps to, as shares of the swimmable height. */
export const ZONE_BAND: Record<Zone, [number, number]> = {
  top: [0.66, 0.9],
  mid: [0.36, 0.66],
  bottom: [0.03, 0.2],
  all: [0.18, 0.85],
  unknown: [0.18, 0.85],
};

/** Small seeded PRNG (mulberry32), so a scene is the same on every load. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth noise in [-1, 1] from a few incommensurate sines. */
function wave(t: number, s: number) {
  return (Math.sin(t * 0.31 + s) + Math.sin(t * 0.17 + s * 2.3) * 0.6 + Math.sin(t * 0.073 + s * 4.1) * 0.4) / 2;
}

export function bandFor(zone: Zone, b: Bounds): [number, number] {
  const [lo, hi] = ZONE_BAND[zone];
  const h = b.maxY - b.minY;
  return [b.minY + lo * h, b.minY + hi * h];
}

/** Place fish in their bands, scattered, heading somewhere. */
export function spawn(groups: Group[], counts: number[], b: Bounds, seed = 7): Agent[] {
  const r = rng(seed);
  const agents: Agent[] = [];
  groups.forEach((g, gi) => {
    const [lo, hi] = bandFor(g.zone, b);
    // A school starts together; loners start anywhere.
    const cx = b.minX + (0.2 + 0.6 * r()) * (b.maxX - b.minX);
    const cz = b.minZ + (0.25 + 0.5 * r()) * (b.maxZ - b.minZ);
    for (let i = 0; i < (counts[gi] ?? 0); i++) {
      const spread = g.school ? g.length * 2.5 : (b.maxX - b.minX) * 0.4;
      const heading = r() * Math.PI * 2;
      agents.push({
        pos: {
          x: clamp(cx + (r() - 0.5) * spread, b.minX + g.length, b.maxX - g.length),
          y: lo + (hi - lo) * r(),
          z: clamp(cz + (r() - 0.5) * spread * 0.6, b.minZ + g.length * 0.5, b.maxZ - g.length * 0.5),
        },
        vel: { x: Math.cos(heading) * g.cruise, y: 0, z: Math.sin(heading) * g.cruise },
        group: gi,
        seed: r() * 1000,
        turn: 0,
        rest: 0,
      });
    }
  });
  return agents;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Advance every fish by dt seconds at scene time t. Mutates the agents. */
export function step(agents: Agent[], groups: Group[], b: Bounds, dt: number, t: number) {
  for (const a of agents) {
    const g = groups[a.group]!;
    const L = g.length;
    let sx = 0, sy = 0, sz = 0;

    // Speed: cruise with a slow per-fish variation. Resting fish nearly stop.
    const speedVar = 0.8 + 0.35 * wave(t * 0.6, a.seed * 3.1);
    if (g.rests) {
      const want = wave(t * 0.25, a.seed) > 0.35 ? 1 : 0;
      a.rest += (want - a.rest) * Math.min(1, dt * 0.4);
    }
    const target = g.cruise * speedVar * (1 - 0.92 * a.rest);

    // Wander: a heading that drifts smoothly.
    const yaw = Math.atan2(a.vel.z, a.vel.x) + wave(t, a.seed) * 0.9 * dt * 2;
    sx += Math.cos(yaw) * target - a.vel.x;
    sz += Math.sin(yaw) * target - a.vel.z;
    sy += wave(t * 0.7, a.seed + 5) * target * 0.15 - a.vel.y * 0.5;

    // Zone band: a spring back when outside it, none inside.
    const [lo, hi] = bandFor(g.zone, b);
    if (a.pos.y < lo) sy += (lo - a.pos.y) * 1.4;
    if (a.pos.y > hi) sy -= (a.pos.y - hi) * 1.4;

    // Soft walls: push back inside a margin that scales with the fish.
    const m = Math.max(4, L * 0.9);
    const push = (d: number) => (d < m ? ((m - d) / m) ** 2 * g.cruise * 3 : 0);
    sx += push(a.pos.x - b.minX) - push(b.maxX - a.pos.x);
    sz += push(a.pos.z - b.minZ) - push(b.maxZ - a.pos.z);
    sy += push(a.pos.y - b.minY) * 0.6 - push(b.maxY - a.pos.y);

    // Neighbours: separation from everyone, alignment and cohesion with a school.
    let ax = 0, az = 0, ay = 0, cx = 0, cy = 0, cz = 0, n = 0;
    for (const o of agents) {
      if (o === a) continue;
      const og = groups[o.group]!;
      const dx = a.pos.x - o.pos.x, dy = a.pos.y - o.pos.y, dz = a.pos.z - o.pos.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      // Personal space grows with both fish, but sideways, not end to end.
      const keep = (L + og.length) * 0.36;
      if (d2 < keep * keep && d2 > 1e-6) {
        const d = Math.sqrt(d2);
        const f = ((keep - d) / keep) * g.cruise * 2.5;
        sx += (dx / d) * f; sy += (dy / d) * f * 0.3; sz += (dz / d) * f;
      }
      if (g.school && o.group === a.group && d2 < (L * 5) ** 2) {
        ax += o.vel.x; ay += o.vel.y; az += o.vel.z;
        cx += o.pos.x; cy += o.pos.y; cz += o.pos.z;
        n++;
      }
    }
    if (n > 0) {
      sx += (ax / n - a.vel.x) * 0.6 + (cx / n - a.pos.x) * 0.25;
      sy += (ay / n - a.vel.y) * 0.4 + (cy / n - a.pos.y) * 0.2;
      sz += (az / n - a.vel.z) * 0.6 + (cz / n - a.pos.z) * 0.25;
    }

    // Integrate, with a turn-rate limit so nothing spins on the spot.
    const before = Math.atan2(a.vel.z, a.vel.x);
    a.vel.x += sx * dt * 1.4;
    a.vel.y += sy * dt * 1.4;
    a.vel.z += sz * dt * 1.4;
    const flat = Math.hypot(a.vel.x, a.vel.z);
    const max = g.cruise * 2.2;
    const speed = Math.hypot(flat, a.vel.y);
    if (speed > max) { a.vel.x *= max / speed; a.vel.y *= max / speed; a.vel.z *= max / speed; }
    // Fish swim mostly level: limit climb to about 30 degrees.
    const maxClimb = Math.max(flat, 0.1) * 0.58;
    a.vel.y = clamp(a.vel.y, -maxClimb, maxClimb);

    let dyaw = Math.atan2(a.vel.z, a.vel.x) - before;
    if (dyaw > Math.PI) dyaw -= Math.PI * 2;
    if (dyaw < -Math.PI) dyaw += Math.PI * 2;
    a.turn += (dyaw / Math.max(dt, 1e-3) - a.turn) * Math.min(1, dt * 4);

    a.pos.x = clamp(a.pos.x + a.vel.x * dt, b.minX, b.maxX);
    a.pos.y = clamp(a.pos.y + a.vel.y * dt, b.minY, b.maxY);
    a.pos.z = clamp(a.pos.z + a.vel.z * dt, b.minZ, b.maxZ);
  }
}
