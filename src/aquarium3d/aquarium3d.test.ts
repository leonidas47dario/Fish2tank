/**
 * Spec 071 (FR-G03 phase 0): the parts of the 3D tank that are plain maths.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { bandFor, rng, spawn, step, type Bounds, type Group } from './behaviour';
import { BODY_PLANS } from './bodyPlans';
import { bodyShape, pixelToFish, type CutoutProfile } from './profile';
import { CAST } from './species3d';
import { CATALOG_BY_SPECIES } from '@/data/catalog';

const B: Bounds = { minX: -45, maxX: 45, minY: 4.5, maxY: 27.5, minZ: -21, maxZ: 21 };

function sim(groups: Group[], counts: number[], seconds: number, seed = 3) {
  const agents = spawn(groups, counts, B, seed);
  const dt = 1 / 30;
  const trace: number[][] = agents.map(() => []);
  for (let t = 0; t < seconds; t += dt) {
    step(agents, groups, B, dt, t);
    agents.forEach((a, i) => trace[i]!.push(a.pos.y));
  }
  return { agents, trace };
}

describe('behaviour', () => {
  it('is deterministic for a seed', () => {
    const g: Group[] = [{ length: 8, zone: 'mid', school: false, cruise: 3, rests: false }];
    const a = sim(g, [3], 20, 9).agents.map((x) => x.pos);
    const b = sim(g, [3], 20, 9).agents.map((x) => x.pos);
    expect(a).toEqual(b);
    const r1 = rng(5), r2 = rng(5);
    expect([r1(), r1(), r1()]).toEqual([r2(), r2(), r2()]);
  });

  it('keeps every fish inside the tank', () => {
    const g: Group[] = [
      { length: 10, zone: 'mid', school: true, cruise: 5.5, rests: false },
      { length: 36, zone: 'bottom', school: false, cruise: 6.5, rests: true },
    ];
    const { agents } = sim(g, [7, 1], 120);
    for (const a of agents) {
      expect(a.pos.x).toBeGreaterThanOrEqual(B.minX);
      expect(a.pos.x).toBeLessThanOrEqual(B.maxX);
      expect(a.pos.z).toBeGreaterThanOrEqual(B.minZ);
      expect(a.pos.z).toBeLessThanOrEqual(B.maxZ);
      expect(Number.isFinite(a.vel.x + a.vel.y + a.vel.z)).toBe(true);
    }
  });

  it('keeps bottom dwellers low and mid-water fish in the middle, most of the time', () => {
    const g: Group[] = [
      { length: 8, zone: 'mid', school: false, cruise: 2.6, rests: false },
      { length: 36, zone: 'bottom', school: false, cruise: 6.5, rests: true },
    ];
    const { trace } = sim(g, [1, 1], 90);
    const mean = (xs: number[]) => xs.reduce((s, v) => s + v, 0) / xs.length;
    const [midLo, midHi] = bandFor('mid', B);
    const [, botHi] = bandFor('bottom', B);
    const mid = mean(trace[0]!.slice(300));
    const bottom = mean(trace[1]!.slice(300));
    expect(mid).toBeGreaterThan(midLo - 2);
    expect(mid).toBeLessThan(midHi + 2);
    expect(bottom).toBeLessThan(botHi + 2);
    expect(bottom).toBeLessThan(mid);
  });

  it('holds a school together and loners apart', () => {
    const spreadOf = (school: boolean) => {
      const g: Group[] = [{ length: 10, zone: 'mid', school, cruise: 5.5, rests: false }];
      const { agents } = sim(g, [7], 60, 21);
      const cx = agents.reduce((s, a) => s + a.pos.x, 0) / agents.length;
      const cz = agents.reduce((s, a) => s + a.pos.z, 0) / agents.length;
      return agents.reduce((s, a) => s + Math.hypot(a.pos.x - cx, a.pos.z - cz), 0) / agents.length;
    };
    expect(spreadOf(true)).toBeLessThan(spreadOf(false));
  });

  it('never climbs or dives steeper than about 30 degrees', () => {
    const g: Group[] = [{ length: 12, zone: 'all', school: false, cruise: 4, rests: false }];
    const agents = spawn(g, [4], B, 4);
    for (let t = 0; t < 30; t += 1 / 30) {
      step(agents, g, B, 1 / 30, t);
      for (const a of agents) {
        const flat = Math.hypot(a.vel.x, a.vel.z);
        expect(Math.abs(a.vel.y)).toBeLessThanOrEqual(Math.max(flat, 0.1) * 0.58 + 1e-9);
      }
    }
  });
});

const profileOf = (id: string) =>
  JSON.parse(readFileSync(resolve(__dirname, '../../public/fish3d', `${id}.json`), 'utf8')) as CutoutProfile;

describe('profile', () => {
  it('ships a cut-out profile for every cast member, nose to the right', () => {
    for (const def of CAST) {
      const p = profileOf(def.speciesId);
      expect(p.x.length).toBe(p.top.length);
      expect(p.x.length).toBe(p.bottom.length);
      expect(p.noseX).toBeGreaterThan(p.tailX);
      p.top.forEach((t, i) => expect(p.bottom[i]!).toBeGreaterThanOrEqual(t));
      // The eye was placed on the body, not on a fin or the background.
      expect(def.eye.x).toBeGreaterThan(p.tailX);
      expect(def.eye.x).toBeLessThanOrEqual(p.noseX);
    }
  });

  it('builds a body at the catalog length, no thicker than it is deep', () => {
    for (const def of CAST) {
      const p = profileOf(def.speciesId);
      const len = CATALOG_BY_SPECIES.get(def.speciesId)!.adultSizeIn!;
      const plan = BODY_PLANS[def.plan];
      const s = bodyShape(p, plan, len, def.fins.caudal.size);
      expect(s.noseX).toBeCloseTo(len / 2);
      expect(s.noseX - s.tailX).toBeCloseTo(len * (def.fins.caudal.size === undefined ? plan.bodyShare : 1 - def.fins.caudal.size));
      for (const r of s.rings) {
        expect(r.h).toBeGreaterThan(0);
        expect(r.w).toBeLessThanOrEqual(r.h + 1e-9);
      }
      // The tail base is narrower than the deepest point: the taper took.
      const deepest = Math.max(...s.rings.map((r) => r.h));
      expect(s.rings[s.rings.length - 1]!.h).toBeLessThan(deepest * 0.6);
      // The nose pixel maps to the nose.
      expect(pixelToFish(s, p, p.noseX, s.midRow).x).toBeCloseTo(s.noseX);
    }
  });

  it('every cast member is in the catalog with an adult size (P6: no guessed lengths)', () => {
    for (const def of CAST) {
      expect(CATALOG_BY_SPECIES.get(def.speciesId)?.adultSizeIn).toBeGreaterThan(0);
    }
  });
});
