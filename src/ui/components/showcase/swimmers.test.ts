import { describe, expect, it } from 'vitest';
import { placeSwimmers, ZONE_BAND, ZONE_WORDS } from './swimmers';
import type { TankResident } from '@/domain/tank-stats';

function resident(id: string, quantity: number, waterZone?: TankResident['waterZone']): TankResident {
  return {
    holding: { id, kind: 'group', openingQuantity: quantity, openingBalance: true, createdAt: '2026-01-01T00:00:00.000Z' },
    quantity,
    commonName: id,
    waterZone,
  } as TankResident;
}

describe('placeSwimmers (spec 069, FR-G01)', () => {
  it('never draws more fish than a holding has', () => {
    const s = placeSwimmers([resident('a', 1), resident('b', 2), resident('c', 40)]);
    const count = (id: string) => s.filter((x) => x.resident.holding.id === id).length;
    expect(count('a')).toBe(1);
    expect(count('b')).toBe(2);
    expect(count('c')).toBe(3); // capped per holding, never invented
  });

  it('draws nothing for an empty tank - no decorative fish', () => {
    expect(placeSwimmers([])).toEqual([]);
    expect(placeSwimmers([resident('gone', 0)])).toEqual([]);
  });

  it('keeps every fish inside the band of the water column it uses', () => {
    const zones = ['top', 'mid', 'bottom', 'all-levels', undefined] as const;
    const s = placeSwimmers(zones.flatMap((z, i) =>
      Array.from({ length: 5 }, (_, j) => resident(`h${i}-${j}`, 3, z))));
    for (const fish of s) {
      const [lo, hi] = ZONE_BAND[fish.zone];
      expect(fish.y).toBeGreaterThanOrEqual(lo);
      expect(fish.y).toBeLessThanOrEqual(hi);
    }
  });

  it('says nothing about where an unrecorded fish swims', () => {
    const [fish] = placeSwimmers([resident('x', 1)]);
    expect(fish?.zone).toBe('unknown');
    expect(ZONE_WORDS[fish!.zone]).toBeUndefined();
  });

  it('is deterministic, so the same tank always looks the same', () => {
    const tank = [resident('a', 3, 'top'), resident('b', 2, 'bottom')];
    expect(placeSwimmers(tank)).toEqual(placeSwimmers(tank));
  });

  it('never puts a fish with no picture in the nearest plane', () => {
    const s = placeSwimmers(Array.from({ length: 30 }, (_, i) => resident(`np${i}`, 3)));
    expect(s.some((x) => x.depth === 'near')).toBe(false);
  });

  it('gives fish sharing a plane and band their own lanes', () => {
    const s = placeSwimmers(Array.from({ length: 12 }, (_, i) =>
      ({ ...resident(`m${i}`, 1, 'mid'), artUrl: 'x.jpg' })));
    for (const depth of ['far', 'mid', 'near'] as const) {
      const ys = s.filter((x) => x.depth === depth).map((x) => x.y).sort((a, b) => a - b);
      for (let i = 1; i < ys.length; i++) expect(ys[i]! - ys[i - 1]!).toBeGreaterThan(0.5);
    }
  });

  it('round-robins under the cap so a lone fish is not crowded out', () => {
    const s = placeSwimmers([resident('school', 40), resident('lone', 1)], { max: 2 });
    expect(s.map((x) => x.resident.holding.id).sort()).toEqual(['lone', 'school']);
  });
});
