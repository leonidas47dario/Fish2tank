/**
 * The 3D tank's scene settings (spec 071, FR-G03 phase 0).
 *
 * WHY THESE ARE NOT IN tokens.css. The token contract covers `src/ui`, which
 * draws with CSS. These values feed WebGL shaders and lights, where a CSS
 * custom property cannot reach and a colour means "linear light", not "what
 * the stylesheet paints". They live here, in one versioned place, so the
 * scene is tuned in one file and never by a literal buried in a shader.
 */

/** The prototype tank, in inches (1 scene unit = 1 inch). Not the keeper's tank. */
export const TANK = { length: 96, height: 30, depth: 48 } as const;

/** Sand surface height above the tank floor, in inches. */
export const SAND_LEVEL = 2;

export const WATER = {
  /** What distant water fades to. */
  color: 0x0b3a4a,
  /** Exp² haze density: about 12% of the way to fogColor at 40 in, 40% at 80. */
  fogDensity: 0.0089,
  /**
   * Per-channel absorption per inch of path: red goes first, then green,
   * which is why deep water is blue-green rather than merely darker.
   */
  absorb: [0.0085, 0.0034, 0.0021] as const,
};

export const LIGHT = {
  sky: 0x9fd8ff,
  ground: 0x7a6a48,
  hemiIntensity: 0.95,
  sun: 0xfff1d6,
  sunIntensity: 2.4,
  /** Direction the sunlight comes FROM, above and slightly to one side. */
  sunFrom: [14, 70, 18] as const,
};

export const CAUSTICS = {
  scale: 0.11,
  strength: 1.15,
  speed: 0.55,
};

export const SAND = {
  light: [0.86, 0.78, 0.62] as const,
  dark: [0.55, 0.47, 0.34] as const,
};

export const PLANT = {
  base: [0.06, 0.22, 0.08] as const,
  tip: [0.36, 0.62, 0.22] as const,
};

/** Vertex colours are linear light: 0.2 here shows as about 0.5 on screen. */
export const ROCK = {
  light: [0.2, 0.18, 0.15] as const,
  dark: [0.035, 0.032, 0.028] as const,
};

export const WOOD = {
  light: [0.36, 0.25, 0.16] as const,
  dark: [0.12, 0.08, 0.05] as const,
};

export const RAYS = { color: 0xd8f4ff, strength: 0.07 };

export const SURFACE = {
  /** Inside Snell's window: the sky, bright. */
  sky: 0xcfefff,
  /** Outside it: the surface mirrors the water below (total internal reflection). */
  mirror: 0x1d5866,
};

export const PARTICLES = { count: 900, color: 0xcfe6e0 };

export const POST = {
  bloomStrength: 0.32,
  bloomRadius: 0.55,
  bloomThreshold: 0.82,
  exposure: 1.2,
  vignette: 0.42,
  grain: 0.035,
};

export const CAMERA = {
  fov: 52,
  /** Starting eye position and the point it looks at. */
  eye: [0, 14, 46] as const,
  target: [0, 13, 0] as const,
  minDistance: 10,
  maxDistance: 80,
  /** Seconds without input before the slow gallery drift resumes. */
  idleSeconds: 6,
  driftSpeed: 0.12,
};

/** Rendering quality tiers. `auto` starts at high and steps down on slow frames. */
export const QUALITY = {
  high: { pixelRatio: 2, shadows: 2048, bloom: true, antialias: true },
  medium: { pixelRatio: 1.5, shadows: 1024, bloom: true, antialias: false },
  low: { pixelRatio: 1, shadows: 0, bloom: false, antialias: false },
} as const;
export type QualityTier = keyof typeof QUALITY;

/** Step down when the average frame rate over the sample is below this. */
export const AUTO_QUALITY = { sampleSeconds: 2.5, minFps: 40 };
