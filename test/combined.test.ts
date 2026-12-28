import { describe, it, expect } from 'vitest';

import { combineCoverage, combinedRGBA, combinedStats, groupTouching, OVERLAP_COLORS, sumStats } from '../src/combined';
import type { CoverageResult } from '../src/engine/CoverageEngine';

const DPP = 1 / 1200;
/** Largest count (spreading a big grid into Math.max overflows the stack). */
const most = (counts: Uint8Array) => counts.reduce((a, b) => (b > a ? b : a), 0);

/** A small grid whose top-left corner is at (north, west). `fill` gives each cell's dBm. */
function grid(north: number, west: number, width: number, height: number, fill: (r: number, c: number) => number, dpp = DPP): CoverageResult {
  const dbm = new Float32Array(width * height);
  for (let r = 0; r < height; r++) for (let c = 0; c < width; c++) dbm[r * width + c] = fill(r, c);
  return {
    dbm,
    width,
    height,
    bounds: { north, south: north - height * dpp, west, east: west + width * dpp },
    pixelDegrees: dpp,
    stats: { radials: 0, pages: 0, pagesWithData: 0, itmWarnings: [], elapsedMs: 0, workers: 1 },
  };
}

const strong = () => -100;
const THRESH = -120;

describe('combineCoverage', () => {
  it('returns null with nothing to combine', () => {
    expect(combineCoverage([])).toBeNull();
  });

  it('counts one site as 1 everywhere it covers', () => {
    const a = grid(40, -74, 10, 10, strong);
    const c = combineCoverage([{ result: a, thresholdDbm: THRESH }])!;
    expect(c.sites).toBe(1);
    expect(Array.from(c.counts).every((n) => n === 1)).toBe(true);
  });

  it('keeps separate sites apart (no overlap)', () => {
    const a = grid(40, -74, 10, 10, strong);
    const b = grid(40, -73, 10, 10, strong); // about 1 degree east, nothing shared
    const c = combineCoverage([
      { result: a, thresholdDbm: THRESH },
      { result: b, thresholdDbm: THRESH },
    ])!;
    expect(most(c.counts)).toBe(1);
    const stats = combinedStats(c);
    expect(stats.overlapKm2).toBe(0);
    expect(stats.anyKm2).toBeGreaterThan(0);
    expect(stats.onlyOneKm2).toBeCloseTo(stats.anyKm2, 9);
  });

  it('counts 2 where two sites share ground, and 3 for three', () => {
    const a = grid(40, -74, 10, 10, strong);
    const b = grid(40, -74 + 5 * DPP, 10, 10, strong); // half shared with a
    const d = grid(40, -74 + 7 * DPP, 10, 10, strong); // overlaps both
    const two = combineCoverage([
      { result: a, thresholdDbm: THRESH },
      { result: b, thresholdDbm: THRESH },
    ])!;
    expect(most(two.counts)).toBe(2);
    expect(combinedStats(two).overlapKm2).toBeGreaterThan(0);
    const three = combineCoverage([
      { result: a, thresholdDbm: THRESH },
      { result: b, thresholdDbm: THRESH },
      { result: d, thresholdDbm: THRESH },
    ])!;
    expect(most(three.counts)).toBe(3);
  });

  it('uses each site\'s own sensitivity, and ignores NaN and weak cells', () => {
    const a = grid(40, -74, 4, 4, (r, c) => (c < 2 ? -100 : -130)); // right half too weak
    const b = grid(40, -74, 4, 4, (r, c) => (r === 0 ? Number.NaN : -100)); // top row not computed
    const c = combineCoverage([
      { result: a, thresholdDbm: -120 },
      { result: b, thresholdDbm: -120 },
    ])!;
    const at = (r: number, col: number) => c.counts[r * c.width + col];
    expect(at(0, 0)).toBe(1); // a only (b is NaN there)
    expect(at(1, 0)).toBe(2); // both
    expect(at(1, 3)).toBe(1); // b only (a too weak)
    // a stricter threshold on a removes it entirely
    const strict = combineCoverage([{ result: a, thresholdDbm: -90 }])!;
    expect(most(strict.counts)).toBe(0);
  });

  it('puts a coarser site on the finer shared grid', () => {
    const fine = grid(40, -74, 12, 12, strong);
    const coarse = grid(40, -74, 3, 3, strong, DPP * 4); // same ground, 4x bigger cells
    const c = combineCoverage([
      { result: fine, thresholdDbm: THRESH },
      { result: coarse, thresholdDbm: THRESH },
    ])!;
    expect(c.pixelDegrees).toBeCloseTo(DPP, 12);
    expect(c.counts.every((n) => n === 2)).toBe(true);
  });

  it('makes cells coarser rather than build a grid too big for a phone', () => {
    const a = grid(40, -74, 400, 400, strong);
    const b = grid(39, -72, 400, 400, strong);
    const c = combineCoverage([
      { result: a, thresholdDbm: THRESH },
      { result: b, thresholdDbm: THRESH },
    ], 1_000_000)!;
    expect(c.width * c.height).toBeLessThanOrEqual(1_000_000);
    expect(c.pixelDegrees).toBeGreaterThan(DPP);
    expect(most(c.counts)).toBe(1);
  });
});

describe('groupTouching', () => {
  const at = (north: number, west: number) => ({ result: grid(north, west, 100, 100, strong), thresholdDbm: THRESH });

  it('keeps far-apart sites in separate, full-detail grids', () => {
    const groups = groupTouching([at(40, -74), at(35, -122), at(40.02, -74.02)]);
    expect(groups.map((g) => g.length).sort()).toEqual([1, 2]);
    const grids = groups.map((g) => combineCoverage(g)!);
    expect(grids.every((g) => g.pixelDegrees === DPP)).toBe(true);
    const total = sumStats(grids.map(combinedStats));
    expect(total.overlapKm2).toBeGreaterThan(0);
    expect(total.onlyOneKm2 + total.overlapKm2).toBeCloseTo(total.anyKm2, 6);
  });

  it('joins two groups when a later site bridges them', () => {
    const groups = groupTouching([at(40, -74), at(40, -73.88), at(40, -73.94)]);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toHaveLength(3);
  });
});

describe('combinedStats', () => {
  it('measures area close to the true size of the covered square', () => {
    const n = 100;
    const a = grid(0.1, 10, n, n, strong); // near the equator, so cell area is about (111.32 km / 1200)^2
    const c = combineCoverage([{ result: a, thresholdDbm: THRESH }])!;
    const cellKm = (DPP * 111.32);
    expect(combinedStats(c).anyKm2).toBeCloseTo(n * n * cellKm * cellKm, 1);
  });
});

describe('combinedRGBA', () => {
  it('is clear where nothing reaches, and colours 1, 2 and 3+ differently', () => {
    const c = {
      counts: Uint8Array.from([0, 1, 2, 3, 7]),
      width: 5,
      height: 1,
      bounds: { north: 1, south: 0, east: 1, west: 0 },
      pixelDegrees: 1,
      sites: 3,
    };
    const px = combinedRGBA(c, 200);
    const at = (i: number) => Array.from(px.subarray(i * 4, i * 4 + 4));
    expect(at(0)[3]).toBe(0);
    expect(at(1)).toEqual([...OVERLAP_COLORS[0], 200]);
    expect(at(2)).toEqual([...OVERLAP_COLORS[1], 200]);
    expect(at(3)).toEqual([...OVERLAP_COLORS[2], 200]);
    expect(at(4)).toEqual([...OVERLAP_COLORS[2], 200]);
  });
});
