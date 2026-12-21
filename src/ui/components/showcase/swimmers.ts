/**
 * Who swims where in the aquarium scene - spec 069, FR-G01.
 *
 * A pure function of the residents it is handed, deliberately: the scene is
 * DRAWN FROM THE DATA, and a function with no clock and no randomness is one
 * whose answer can be tested and that does not reshuffle the tank every time
 * React re-renders it. "Random" placement comes from a hash of the holding id,
 * so the same tank always looks the same and a guest sees what the keeper saw.
 *
 * P6 applies to a picture as much as to a number. Every swimmer is a fish the
 * keeper owns: a holding of six draws at most `perHolding` of them and never
 * more than it has, and nothing decorative is added to fill an empty tank.
 */
import { forDisplay, type TankResident } from '@/domain/tank-stats';

export type Depth = 'far' | 'mid' | 'near';

export interface Swimmer {
  /** Stable across renders: holding id plus which copy this is. */
  key: string;
  resident: TankResident & { ownMediaId?: string };
  depth: Depth;
  /** Vertical position as a percentage of the scene height. */
  y: number;
  /** Seconds for one there-and-back lap. */
  duration: number;
  /** Negative seconds, so every fish starts mid-lap rather than in a line. */
  delay: number;
  /**
   * Horizontal turning points as percentages of the visible track (0 = fully
   * in view at the left wall, 100 = at the right). Below 0 or above 100 the
   * fish leaves the frame and comes back.
   */
  x0: number;
  x1: number;
  /**
   * Where this fish rests when motion is off (FR-R04). Spread across the
   * width rather than parked at x0, or a still tank would draw every fish
   * stacked against the left wall.
   */
  xs: number;
  /** Seconds for one vertical bob, and its amplitude in % of height. */
  bob: number;
  /** Where this fish's band of the water column runs, for the placard. */
  zone: 'top' | 'mid' | 'bottom' | 'all' | 'unknown';
}

/**
 * The band of the water column each zone occupies, as % of the scene height.
 *
 * The sand bed starts at about 82%, so "bottom" stops above it rather than
 * drawing a fish half-buried. "all" and unrecorded both roam the full height: an
 * unrecorded zone is not evidence of any particular one, and pinning those
 * fish to mid-water would draw a fact nobody recorded. They stay separate
 * keys because only one of them may SAY so on a placard.
 */
export const ZONE_BAND: Record<Swimmer['zone'], [number, number]> = {
  top: [10, 30],
  mid: [32, 56],
  bottom: [58, 74],
  all: [12, 72],
  unknown: [12, 72],
};

/** FNV-1a. Small, deterministic, and good enough to spread fish around. */
export function hash(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** A deterministic number in [0, 1) for one property of one fish. */
function unit(seed: string, salt: string): number {
  return (hash(`${seed}:${salt}`) % 10_000) / 10_000;
}

function zoneOf(resident: TankResident): Swimmer['zone'] {
  switch (resident.waterZone) {
    case 'top': return 'top';
    case 'mid': return 'mid';
    case 'bottom': return 'bottom';
    case 'all-levels': return 'all';
    default: return 'unknown';
  }
}

const DEPTHS: Depth[] = ['far', 'mid', 'near'];

/** Larger planes cross faster, which is most of what sells the parallax. */
const SPEED: Record<Depth, [number, number]> = {
  far: [34, 48],
  mid: [24, 34],
  near: [17, 25],
};

export interface SwimmerOptions {
  /** Copies drawn for one holding, before the holding's own quantity caps it. */
  perHolding?: number;
  /** Total swimmers in the scene. Frame rate, not honesty, sets this one. */
  max?: number;
}

export function placeSwimmers(
  residents: Array<TankResident & { ownMediaId?: string }>,
  { perHolding = 3, max = 36 }: SwimmerOptions = {},
): Swimmer[] {
  const out: Swimmer[] = [];
  /*
   * Round-robin across holdings rather than filling each one in turn, so a
   * tank of forty neons and one arowana still shows the arowana when the cap
   * bites.
   */
  const shown = forDisplay(residents);
  const copies = shown.map((r) => Math.min(Math.max(r.quantity, 0), perHolding));
  const rounds = Math.max(0, ...copies);

  for (let copy = 0; copy < rounds && out.length < max; copy++) {
    for (const [i, resident] of shown.entries()) {
      if (out.length >= max) break;
      if (copy >= (copies[i] ?? 0)) continue;
      const key = `${resident.holding.id}#${copy}`;
      const zone = zoneOf(resident);
      const [lo, hi] = ZONE_BAND[zone];
      /* A fish with no picture is drawn as a silhouette, and a silhouette
         in the nearest plane becomes the biggest thing in the tank - the
         focal point is then the one fish nobody can see. It swims further
         back instead. */
      const pictured = Boolean(resident.artUrl || resident.ownMediaId);
      const planes: Depth[] = pictured ? DEPTHS : ['far', 'mid'];
      const depth = planes[hash(`${key}:depth`) % planes.length] ?? 'mid';
      const [slow, fast] = SPEED[depth];
      const duration = slow + (fast - slow) * unit(key, 'speed');
      /*
       * Turning points are percentages of the VISIBLE TRACK - 0 is the left
       * wall, 100 the right wall, both with the whole fish in view. About a
       * third of the fish swim out of frame at one end and come back in,
       * which is what "swimming through" looks like.
       */
      const start = 30 * unit(key, 'x0');
      const end = 70 + 30 * unit(key, 'x1');
      const exits = unit(key, 'exit');
      out.push({
        key,
        resident,
        depth,
        zone,
        y: lo + (hi - lo) * unit(key, 'y'),
        duration: Math.round(duration * 10) / 10,
        delay: -Math.round(duration * unit(key, 'phase') * 10) / 10,
        x0: Math.round(exits < 0.17 ? start - 40 : start),
        x1: Math.round(exits > 0.83 ? end + 40 : end),
        xs: Math.round(100 * unit(key, 'rest')),
        bob: Math.round((3 + 3 * unit(key, 'bob')) * 10) / 10,
      });
    }
  }
  spreadLanes(out);
  // Far planes first, so near fish paint over them without a z-index per fish.
  const order: Record<Depth, number> = { far: 0, mid: 1, near: 2 };
  return out.sort((a, b) => order[a.depth] - order[b.depth]);
}

/**
 * One lane per fish within its plane and band, rather than a hashed height.
 *
 * Hashing each fish's height independently is uniform in the limit and lumpy
 * at the counts real tanks have: four or five lenses landed on the same line
 * mid-tank. Fish sharing a plane and a band are instead given evenly spaced
 * lanes across that band, keeping a little of the hash as jitter so the rows
 * do not look ruled. Every lane stays inside the band, so the water-column
 * rule still holds.
 */
function spreadLanes(swimmers: Swimmer[]): void {
  const groups = new Map<string, Swimmer[]>();
  for (const s of swimmers) {
    const k = `${s.depth}|${s.zone}`;
    groups.set(k, [...(groups.get(k) ?? []), s]);
  }
  for (const group of groups.values()) {
    const first = group[0];
    if (!first) continue;
    const [lo, hi] = ZONE_BAND[first.zone];
    const lane = (hi - lo) / group.length;
    group
      .sort((a, b) => a.y - b.y)
      .forEach((s, i) => {
        const jitter = (unit(s.key, 'lane') - 0.5) * lane * 0.5;
        s.y = Math.round(Math.min(hi, Math.max(lo, lo + lane * (i + 0.5) + jitter)) * 10) / 10;
      });
  }
}

/**
 * The words a placard uses for a zone. `unknown` has none: a placard that
 * said "roams every level" for a fish nobody recorded would be the scene
 * inventing a fact, so it says nothing instead.
 */
export const ZONE_WORDS: Record<Swimmer['zone'], string | undefined> = {
  top: 'Swims near the surface',
  mid: 'Swims mid-water',
  bottom: 'Lives near the bottom',
  all: 'Roams every level',
  unknown: undefined,
};
