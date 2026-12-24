/**
 * Spec 069 (FR-X01): the swimming model, replayed from a seed.
 */
import { describe, expect, it } from 'vitest';
import { makeRng } from './rng';
import { contactDistance, populate, step, turnToward, type World } from './behavior';
import { traitsFor, DEFAULT_LENGTH_CM, socialWord } from './traits';

const TANK = { length: 91, height: 41, depth: 46 };

function run(world: World, seconds: number, seed = 1, each?: (w: World) => void) {
  const rng = makeRng(seed);
  for (let i = 0; i < seconds * 60; i++) { step(world, 1 / 60, rng); each?.(world); }
}

describe('traitsFor', () => {
  it('reads the catalog facts it is given', () => {
    const t = traitsFor({ waterZone: 'bottom', adultSizeIn: 3, social: 'shoal' });
    expect(t.lengthCm).toBeCloseTo(7.62);
    expect(t.sizeKnown).toBe(true);
    expect(t.zoneKnown).toBe(true);
    expect(t.benthic).toBe(true);
    expect(t.schooling).toBe(true);
    expect(t.groupSize).toBeGreaterThan(1);
  });

  it('says "not recorded" instead of guessing (P6)', () => {
    const t = traitsFor({});
    expect(t.sizeKnown).toBe(false);
    expect(t.lengthCm).toBe(DEFAULT_LENGTH_CM);
    expect(t.zoneKnown).toBe(false);
    expect(t.zoneLabel).toMatch(/not recorded/i);
    expect(t.groupSize).toBe(1);
  });

  it('reads the social word out of a catalog difficulty list', () => {
    expect(socialWord([{ measure: 'space', word: 'big' }, { measure: 'social', word: 'shoal' }])).toBe('shoal');
    expect(socialWord(undefined)).toBeUndefined();
  });
});

describe('turnToward', () => {
  it('never turns further than allowed', () => {
    const r = turnToward({ x: 1, y: 0, z: 0 }, { x: -1, y: 0, z: 0 }, 0.1);
    expect(Math.acos(r.x)).toBeCloseTo(0.1, 5);
  });
});

describe('step', () => {
  it('keeps every fish inside the tank for a minute', () => {
    const rng = makeRng(7);
    const world = populate(TANK, [
      { id: 'tetra', traits: traitsFor({ waterZone: 'mid', adultSizeIn: 1.2, social: 'shoal' }) },
      { id: 'cory', traits: traitsFor({ waterZone: 'bottom', adultSizeIn: 3, social: 'shoal' }) },
      { id: 'big', traits: traitsFor({ waterZone: 'mid', adultSizeIn: 10 }) },
      { id: 'unknown', traits: traitsFor({}) },
    ], rng);
    run(world, 60, 7, (w) => {
      for (const f of w.fish) {
        expect(f.pos.x).toBeGreaterThanOrEqual(0);
        expect(f.pos.x).toBeLessThanOrEqual(TANK.length);
        expect(f.pos.y).toBeGreaterThanOrEqual(0);
        expect(f.pos.y).toBeLessThanOrEqual(TANK.height);
        expect(f.pos.z).toBeGreaterThanOrEqual(0);
        expect(f.pos.z).toBeLessThanOrEqual(TANK.depth);
        // Fish climb and dive gently; none ends up nose-down.
        expect(Math.abs(f.dir.y)).toBeLessThan(0.8);
      }
    });
  });

  it('keeps a bottom fish low and a top fish high', () => {
    const world = populate(TANK, [
      { id: 'cory', traits: traitsFor({ waterZone: 'bottom', adultSizeIn: 3 }), count: 1 },
      { id: 'hatchet', traits: traitsFor({ waterZone: 'top', adultSizeIn: 2 }), count: 1 },
    ], makeRng(2));
    let low = 0, high = 0, n = 0;
    run(world, 60, 2, (w) => {
      n++;
      if (w.fish[0]!.pos.y < TANK.height / 3) low++;
      if (w.fish[1]!.pos.y > (TANK.height * 2) / 3) high++;
    });
    expect(low / n).toBeGreaterThan(0.7);
    expect(high / n).toBeGreaterThan(0.7);
  });

  it('keeps a shoal together', () => {
    const traits = traitsFor({ waterZone: 'mid', adultSizeIn: 1.5, social: 'shoal' });
    const world = populate(TANK, [{ id: 'tetra', traits, count: 7 }], makeRng(5));
    run(world, 30, 5);
    let spread = 0;
    const sample = 600;
    run(world, 10, 6, (w) => {
      const c = w.fish.reduce((a, f) => ({ x: a.x + f.pos.x / 7, y: a.y + f.pos.y / 7, z: a.z + f.pos.z / 7 }), { x: 0, y: 0, z: 0 });
      spread += w.fish.reduce((a, f) => a + Math.hypot(f.pos.x - c.x, f.pos.y - c.y, f.pos.z - c.z), 0) / 7 / sample;
    });
    // Mean distance from the shoal's centre, in body lengths.
    expect(spread / traits.lengthCm).toBeLessThan(6);
  });

  it('gives a big fish in a small tank room to swim level', () => {
    // A 24-inch fish in a 72 x 24 x 22 in tank once ended up pointing at the
    // floor, every wall's push cancelling every other's.
    const tank = { length: 183, depth: 61, height: 56 };
    const world = populate(tank, [{ id: 'jaguar', traits: traitsFor({ waterZone: 'mid', adultSizeIn: 24 }) }], makeRng(69));
    let level = 0, n = 0;
    run(world, 30, 69, (w) => { n++; if (Math.abs(w.fish[0]!.dir.y) < 0.45) level++; });
    expect(level / n).toBeGreaterThan(0.95);
  });

  it('keeps bodies from passing through each other, big fish included', () => {
    // Ryan's demo feedback: the bigger fish swam into each other.
    const rng = makeRng(11);
    const world = populate(TANK, [
      // A discus is nearly as deep as it is long.
      { id: 'discus', traits: { ...traitsFor({ waterZone: 'mid', adultSizeIn: 6, social: 'shoal' }), bodyDepth: 0.9, bodyWidth: 0.2 } },
      { id: 'tetra', traits: traitsFor({ waterZone: 'mid', adultSizeIn: 1.2, social: 'shoal' }) },
      { id: 'big', traits: traitsFor({ waterZone: 'mid', adultSizeIn: 10 }), count: 2 },
      { id: 'loach', traits: traitsFor({ waterZone: 'bottom', adultSizeIn: 6 }), count: 2 },
    ], rng);
    let worst = 1;
    run(world, 60, 11, (w) => {
      for (let i = 0; i < w.fish.length; i++) for (let j = i + 1; j < w.fish.length; j++) {
        const a = w.fish[i]!, b = w.fish[j]!;
        const d = Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y, a.pos.z - b.pos.z);
        worst = Math.min(worst, d / contactDistance(a, b));
      }
    });
    // Never closer than touching, give or take the last sub-step's rounding.
    expect(worst).toBeGreaterThan(0.97);
  });

  it('is deterministic for a seed', () => {
    const make = () => populate(TANK, [{ id: 'a', traits: traitsFor({ waterZone: 'mid', adultSizeIn: 2 }) }], makeRng(9));
    const a = make(), b = make();
    run(a, 5, 3); run(b, 5, 3);
    expect(a.fish[0]!.pos).toEqual(b.fish[0]!.pos);
  });
});
