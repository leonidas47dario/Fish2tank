/**
 * The phase 0 cast: four species from the keeper's 75G, three body plans
 * (spec 071). Names, adult size and water zone are NOT repeated here: they
 * come from the catalog, so the tank never states a fact the catalog doesn't.
 *
 * What is here is what a side-on photo can't give the engine on its own:
 * which body plan, where the eye is in the cut-out, and the fins that
 * background removal drops because they're translucent. Eye positions are in
 * cut-out pixels (public/fish3d/<id>.webp, nose facing right). Hand-placed for
 * four species; phase 1 has to detect them to cover the catalog.
 */
import type { BodyPlanId } from './bodyPlans';

export interface FinSpec {
  /** Start and end along the body, 0 = nose, 1 = tail base. */
  from: number;
  to: number;
  /** Height as a share of the body's half-depth where the fin sits. */
  height: number;
  /** How far the trailing tip sweeps back, as a share of fin height. */
  sweep?: number;
  shape?: 'rounded' | 'pointed' | 'low';
  /** sRGB hex. If absent, sampled from the photo near the fin's base. */
  tint?: string;
}

export interface CaudalSpec {
  shape: 'forked' | 'rounded' | 'truncate' | 'pointed';
  /** Length as a share of total length (overrides the body plan's tail share). */
  size?: number;
  tint?: string;
}

export interface Species3D {
  speciesId: string;
  plan: BodyPlanId;
  /** How many swim in the prototype tank. */
  count: number;
  /** Moves as a school with others of its species. */
  school: boolean;
  /** Eye centre and radius, in cut-out pixels. */
  eye: { x: number; y: number; r: number };
  fins: {
    dorsal?: FinSpec;
    anal?: FinSpec;
    caudal: CaudalSpec;
    pectoral?: { size: number; at: number; tint?: string };
    pelvic?: { size: number; at: number; tint?: string };
  };
}

export const CAST: Species3D[] = [
  {
    speciesId: 'sp_pinktail_chalceus',
    plan: 'slim',
    count: 7,
    school: true,
    eye: { x: 202, y: 20, r: 8 },
    fins: {
      dorsal: { from: 0.46, to: 0.6, height: 0.9, sweep: 0.5, shape: 'pointed' },
      anal: { from: 0.72, to: 0.9, height: 0.55, sweep: 0.3, shape: 'low' },
      // The pink tail the species is named for.
      caudal: { shape: 'forked', tint: '#d8443c' },
      pectoral: { size: 0.32, at: 0.24 },
      pelvic: { size: 0.38, at: 0.5, tint: '#e3d23a' },
    },
  },
  {
    speciesId: 'sp_super_red_severum',
    plan: 'deep',
    count: 2,
    school: false,
    eye: { x: 212, y: 114, r: 12 },
    fins: {
      dorsal: { from: 0.28, to: 1.02, height: 0.42, sweep: 0.9, shape: 'pointed', tint: '#c9603a' },
      anal: { from: 0.62, to: 1.02, height: 0.45, sweep: 0.9, shape: 'pointed', tint: '#d4542e' },
      caudal: { shape: 'rounded', tint: '#c95a33' },
      pectoral: { size: 0.26, at: 0.34 },
      pelvic: { size: 0.34, at: 0.4, tint: '#d4542e' },
    },
  },
  {
    speciesId: 'sp_kissing_gourami',
    plan: 'deep',
    count: 2,
    school: false,
    eye: { x: 244, y: 107, r: 16 },
    fins: {
      dorsal: { from: 0.22, to: 1.0, height: 0.34, sweep: 0.5, shape: 'rounded' },
      anal: { from: 0.4, to: 1.0, height: 0.36, sweep: 0.5, shape: 'rounded' },
      caudal: { shape: 'truncate' },
      pectoral: { size: 0.28, at: 0.36 },
      pelvic: { size: 0.3, at: 0.38 },
    },
  },
  {
    speciesId: 'sp_mastacembelus_armatus',
    plan: 'eel',
    count: 1,
    school: false,
    eye: { x: 241, y: 49, r: 4 },
    fins: {
      // Spiny eels: low continuous dorsal and anal fins along the rear half,
      // running into a small rounded tail.
      dorsal: { from: 0.55, to: 1.0, height: 0.55, sweep: 0.2, shape: 'low' },
      anal: { from: 0.62, to: 1.0, height: 0.5, sweep: 0.2, shape: 'low' },
      caudal: { shape: 'rounded', size: 0.05 },
      pectoral: { size: 0.4, at: 0.14 },
    },
  },
];
