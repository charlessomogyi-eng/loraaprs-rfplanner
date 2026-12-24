import { describe, expect, it } from 'vitest';

import createSplatModule from '../../src/engine/generated/splat_driver.mjs';
import { EngineContext, runCoverageSlice } from '../../src/engine/core';
import type { CoverageResult } from '../../src/engine/CoverageEngine';
import { toEngineParams, type CoverageRequest } from '../../src/engine/params';
import { distKm, findRelays, GOOD_DB, groundLookup, pageKeyOf, pathProblem, planText, steady, trim, weakerSide, type Place } from '../../src/engine/relay';
import { loadCase, loadPageData } from '../helpers';

const modulePromise = createSplatModule();
const SENS = -137;

/** findRelays on the real engine with the fixture terrain, 8 m antennas everywhere. */
async function solve(a: Place, b: Place, heightM = 8) {
  const m = await modulePromise;
  const base = { ...loadCase('monterey_25km'), tx_height: heightM, rx_height: heightM, tx_power: 20, tx_gain: 7 + 7 - 2.14, system_loss: 1.5, frequency_mhz: 433.775 };
  const at = (w: 'a' | 'b' | Place) => (w === 'a' ? a : w === 'b' ? b : w);
  const pages = new Map<string, Int16Array | null>();
  const load = (ctx: EngineContext) => ctx.pages().map((r) => {
    const p = loadPageData(r);
    pages.set(pageKeyOf(r), p);
    return p;
  });
  const params = (p: Place, km: number) => toEngineParams({ ...base, lat: p.lat, lon: p.lon, radius: km * 1000 } as CoverageRequest);
  const t0 = performance.now();
  let hops = 0;
  const plan = await findRelays(a, b, heightM, {
    ground: groundLookup(pages),
    async cover(from, km): Promise<CoverageResult> {
      const p = params(at(from), km);
      const ctx = EngineContext.create(m, p);
      const data = load(ctx);
      ctx.destroy();
      const r = await runCoverageSlice(m, p, data, { chunk: 512 });
      const dbm = new Float32Array(r.signal.length);
      for (let i = 0; i < dbm.length; i++) dbm[i] = (r.mask[i] & 248) !== 0 ? r.signal[i] - 200 - SENS : NaN;
      const { north, south, east, west, width, height } = r.region;
      return { dbm, width, height, bounds: { north, south, east, west }, pixelDegrees: 1 / 1200, stats: {} as CoverageResult['stats'] };
    },
    async hop(from, to) {
      hops++;
      const p = at(from);
      const q = at(to);
      const ctx = EngineContext.create(m, params(p, distKm(p, q) * 1.2 + 2));
      load(ctx).forEach((d, i) => d && ctx.loadPage(i, d));
      const link = ctx.pointToPoint(q.lat, q.lon, heightM / 0.3048);
      ctx.destroy();
      return link.dbm - SENS;
    },
  });
  if (process.env.SHOW) console.log(JSON.stringify({ ms: Math.round(performance.now() - t0), hops, km: plan.distanceKm, direct: plan.directDb, paths: plan.paths }));
  return plan;
}

const raster = (north: number, west: number, w: number, h: number, v: (x: number, y: number) => number): CoverageResult => ({
  dbm: Float32Array.from({ length: w * h }, (_, i) => v(i % w, Math.floor(i / w))),
  width: w, height: h, pixelDegrees: 0.1,
  bounds: { north, west, south: north - h * 0.1, east: west + w * 0.1 }, stats: {} as CoverageResult['stats'],
});

describe('weakerSide', () => {
  it('lines the two rasters up and keeps the lower margin', () => {
    const a = raster(41, -75, 10, 10, (x) => x);
    const b = raster(40.8, -74.7, 10, 10, () => 5);
    const r = weakerSide(a, b)!;
    expect([r.width, r.height]).toEqual([7, 8]);
    expect(Array.from(r.dbm.slice(0, 7))).toEqual([3, 4, 5, 5, 5, 5, 5]);
  });
  it('is empty where the two do not meet, and keeps gaps as gaps', () => {
    expect(weakerSide(raster(41, -75, 5, 5, () => 1), raster(41, -70, 5, 5, () => 1))).toBeNull();
    expect(weakerSide(raster(41, -75, 5, 5, () => NaN), raster(41, -75, 5, 5, () => 1))!.dbm[0]).toBeNaN();
  });
});

describe('findRelays on real terrain (Monterey)', () => {
  it('joins Monterey and Hollister over the hills', async () => {
    const plan = await solve({ lat: 36.6, lon: -121.89 }, { lat: 36.85, lon: -121.4 });
    expect(plan.paths.length).toBeGreaterThan(0);
    expect(plan.paths[0].worstDb).toBeGreaterThan(plan.directDb);
    expect(plan.paths[0].worstDb).toBeGreaterThanOrEqual(GOOD_DB);
    for (const p of plan.paths) for (const r of p.relays) expect(r.groundM).toBeGreaterThan(0);
  }, 240000);
  it('uses two repeaters when one cannot see both ends', async () => {
    const plan = await solve({ lat: 36.95, lon: -122.02 }, { lat: 36.2, lon: -121.14 });
    expect(plan.paths[0].relays).toHaveLength(2);
    expect(plan.paths[0].worstDb).toBeGreaterThanOrEqual(GOOD_DB);
  }, 400000);
});

describe('limits and helpers', () => {
  it('refuses New Jersey to California, and next-door neighbours', () => {
    expect(pathProblem(distKm({ lat: 40.4, lon: -74.5 }, { lat: 37.8, lon: -122.4 }))).toMatch(/apart.*up to 100 km \(62 mi\)/);
    expect(pathProblem(0.5)).toMatch(/link test/);
    expect(pathProblem(46)).toBe('');
  });
  it('says so when no repeater is needed or none was found', () => {
    expect(planText({ distanceKm: 30, directDb: 16, paths: [], area: null })).toMatch(/already reach/);
    expect(planText({ distanceKm: 30, directDb: -20, paths: [], area: null })).toMatch(/No path/);
  });
  it('a lone good cell does not count as a good spot', () => {
    const r = steady(raster(41, -75, 5, 5, (x, y) => (x === 2 && y === 2 ? 40 : -5)));
    expect(r.dbm[12]).toBe(-5);
  });
  it('trims the empty rim and keeps the place', () => {
    const t = trim(raster(41, -75, 5, 5, (x, y) => (x === 2 && y === 3 ? 12 : NaN)))!;
    expect([t.width, t.height, t.dbm[0]]).toEqual([1, 1, 12]);
    expect(t.bounds.north).toBeCloseTo(40.7);
    expect(t.bounds.west).toBeCloseTo(-74.8);
  });
});
