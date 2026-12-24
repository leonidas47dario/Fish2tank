/**
 * Catalog facts to swimming traits - spec 069 (FR-X01).
 *
 * PURE. The catalog says where a fish lives, how long it grows and whether it
 * shoals; this turns those into the knobs `behavior.ts` steers by.
 *
 * TWO KINDS OF NUMBER LIVE HERE, and they must not be confused:
 *   - FACTS, read from the catalog (zone, adult size, social word). When one is
 *     missing the trait says so (`zoneKnown`, `sizeKnown`) and the sandbox
 *     prints it (P6). Nothing here guesses a fact.
 *   - ANIMATION PARAMETERS (speeds in body lengths a second, turn rates, rest
 *     odds). Chosen to look like fish, never shown as data. Spec 069.
 */
import type { WaterZone } from '@/data/seed/taxonomy';

export interface SpeciesFacts {
  commonName?: string;
  waterZone?: WaterZone;
  adultSizeIn?: number;
  /** The catalog's social word: 'shoal' | 'kept alone' | 'in a pair' | 'unknown'. */
  social?: string;
}

export interface SwimTraits {
  lengthCm: number;
  sizeKnown: boolean;
  /** Band of the water column, as fractions of water depth from the floor. */
  zone: [number, number];
  zoneKnown: boolean;
  zoneLabel: string;
  /** How many of this fish go in the tank. */
  groupSize: number;
  schooling: boolean;
  /** Spends time resting on the substrate. */
  benthic: boolean;
  /** Animation parameters below - spec 069. */
  cruiseBl: number;
  burstBl: number;
  turnRate: number;
  /**
   * Body depth and width over length, from the fish's own 3D model when it
   * has one (the tank sets these). A discus is nearly as deep as it is long;
   * a neon is not. Used to keep bodies apart.
   */
  bodyDepth?: number;
  bodyWidth?: number;
}

/** Drawn at this length when the catalog has no adult size, and labelled so. */
export const DEFAULT_LENGTH_CM = 8;

const ZONES: Record<WaterZone, [number, number]> = {
  top: [0.72, 0.96],
  mid: [0.3, 0.8],
  bottom: [0.02, 0.28],
  'all-levels': [0.06, 0.94],
};

const ZONE_LABELS: Record<WaterZone, string> = {
  top: 'Keeps near the surface',
  mid: 'Keeps to mid-water',
  bottom: 'Keeps to the bottom',
  'all-levels': 'Uses every level',
};

/** Read the social word out of a catalog row's `difficulty` list. */
export function socialWord(difficulty: { measure: string; word: string }[] | undefined): string | undefined {
  return difficulty?.find((d) => d.measure === 'social')?.word;
}

export function traitsFor(facts: SpeciesFacts): SwimTraits {
  const sizeKnown = typeof facts.adultSizeIn === 'number' && facts.adultSizeIn > 0;
  const lengthCm = sizeKnown ? facts.adultSizeIn! * 2.54 : DEFAULT_LENGTH_CM;
  const zoneKnown = !!facts.waterZone;
  const zone = facts.waterZone ? ZONES[facts.waterZone] : ZONES['all-levels'];
  const zoneLabel = facts.waterZone
    ? ZONE_LABELS[facts.waterZone]
    : 'Water level not recorded, so it swims every level';

  const schooling = facts.social === 'shoal';
  let groupSize = 1;
  if (schooling) groupSize = lengthCm < 10 ? 7 : lengthCm < 20 ? 4 : 3;
  else if (facts.social === 'in a pair') groupSize = 2;

  // Small fish cover more body lengths a second and turn tighter. Animation
  // parameters, spec 069.
  const rel = Math.max(0.2, lengthCm / 5);
  const cruiseBl = clamp(1.6 * rel ** -0.35, 0.35, 2.4);
  const burstBl = cruiseBl * 2.6;
  const turnRate = clamp(3.6 * rel ** -0.3, 0.7, 5);

  return {
    lengthCm, sizeKnown, zone, zoneKnown, zoneLabel, groupSize, schooling,
    benthic: facts.waterZone === 'bottom',
    cruiseBl, burstBl, turnRate,
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
