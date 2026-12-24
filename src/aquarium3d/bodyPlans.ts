/**
 * Body plans: how a kind of fish is built and how it swims (spec 071).
 *
 * The photo gives a species its outline and colouring; the body plan gives
 * what a side-on photo cannot show: how thick the fish is, how it tapers to
 * its tail, and which of the three classic swimming modes it uses. The modes
 * are the textbook ones (Lindsey 1978; Sfakiotakis et al. 1999):
 *
 * - carangiform: the wave is confined to the rear third, the head barely moves.
 * - subcarangiform: more of the body bends; slower, deeper-bodied fish.
 * - anguilliform: the whole body undulates, more than one wave at a time.
 */
export type BodyPlanId = 'slim' | 'deep' | 'eel';

export interface BodyPlan {
  /** Half-width as a share of half-depth, at the thickest point. */
  thickness: number;
  /** Body (nose to tail base) as a share of total length, the rest is tail fin. */
  bodyShare: number;
  /** Where the body starts narrowing to the tail base, as a share of body length. */
  taperFrom: number;
  /** Depth at the tail base, as a share of the deepest point. */
  peduncle: number;
  swim: {
    /** Lateral amplitude at the tail tip, as a share of total length. */
    amplitude: number;
    /** Envelope: base + (1 - base) * s^exponent, s = 0 at the nose, 1 at the tail tip. */
    base: number;
    exponent: number;
    /** Wavelength as a share of total length. */
    wavelength: number;
    /** Tail beats per second at cruise. */
    beatHz: number;
  };
  /** Cruise speed in body lengths per second. */
  cruise: number;
  /**
   * Deepest body depth as a share of body length, when the plan, not the
   * photo, decides it. Eels are photographed coiled or foreshortened, so
   * their outline overstates depth; the photo still gives the skin.
   */
  depthRatio?: number;
}

export const BODY_PLANS: Record<BodyPlanId, BodyPlan> = {
  slim: {
    thickness: 0.56,
    bodyShare: 0.82,
    taperFrom: 0.86,
    peduncle: 0.38,
    swim: { amplitude: 0.075, base: 0.02, exponent: 2.2, wavelength: 1.0, beatHz: 2.4 },
    cruise: 0.55,
  },
  deep: {
    thickness: 0.34,
    bodyShare: 0.8,
    taperFrom: 0.72,
    peduncle: 0.26,
    swim: { amplitude: 0.06, base: 0.04, exponent: 1.7, wavelength: 1.15, beatHz: 1.6 },
    cruise: 0.32,
  },
  eel: {
    thickness: 0.88,
    bodyShare: 0.97,
    taperFrom: 0.7,
    peduncle: 0.12,
    swim: { amplitude: 0.07, base: 0.22, exponent: 1, wavelength: 0.6, beatHz: 0.9 },
    cruise: 0.18,
    depthRatio: 0.075,
  },
};
