/* Relay path finder: where could one or two repeaters sit so that two stations
 * that cannot hear each other are joined? Everything here is geometry on top of
 * the engine's coverage and link answers, passed in as functions, so it has no
 * WASM or DOM dependency and is unit-tested directly.
 *
 * One relay: predict what each end reaches at the relay's antenna height. A
 * place both ends reach is a candidate, and it is as good as its weaker side.
 * Two relays: take good high ground each end reaches, then test pairs. */

import type { CoverageResult } from './CoverageEngine';
import type { PageRef } from './core';

/** Longest path searched, km. Bigger ones need too much terrain and time for a phone. */
export const MAX_PATH_KM = 100;
/** Longest single hop considered, km. */
export const MAX_HOP_KM = 60;
/** Closer than this, the link test is the right tool. */
export const MIN_PATH_KM = 2;
/** Margin wanted on every hop, dB: room for the trees and buildings the model does not know. */
export const GOOD_DB = 10;

export interface Place {
  lat: number;
  lon: number;
}
export interface Spot extends Place {
  groundM: number;
  /** Margin of the weaker side, dB. */
  marginDb: number;
}
export interface RelayPath {
  relays: Spot[];
  /** Margin of each hop in order, dB. */
  hops: number[];
  /** Length of each hop in order, km. */
  hopKm: number[];
  worstDb: number;
}
export interface RelayPlan {
  distanceKm: number;
  directDb: number;
  /** Best first. Empty when nothing works. */
  paths: RelayPath[];
  /** Weaker-side margin at every place both ends reach (NaN elsewhere), or null. */
  area: CoverageResult | null;
}
export interface RelayTools {
  /** Coverage from a place at the relay antenna height, dB of margin (NaN: not computed). */
  cover(from: 'a' | 'b', radiusKm: number): Promise<CoverageResult>;
  /** Margin of one hop, dB. */
  hop(from: 'a' | 'b' | Place, to: 'b' | Place): Promise<number>;
  ground: (lat: number, lon: number) => number;
  onStep?: (text: string, fraction: number) => void;
}

const RAD = Math.PI / 180;
export function distKm(a: Place, b: Place): number {
  const s =
    Math.sin(((b.lat - a.lat) * RAD) / 2) ** 2 +
    Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(((b.lon - a.lon) * RAD) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Ground height from the terrain pages the engine uses. Sea level where there is no page. */
export function groundLookup(pages: Map<string, Int16Array | null>, ippd = 1200) {
  return (lat: number, lon: number): number => {
    const west = lon <= 0 ? -lon : 360 - lon;
    const minNorth = Math.floor(lat);
    const minWest = Math.floor(west);
    const page = pages.get(pageKeyOf({ minNorth, minWest }));
    if (!page) return 0;
    const iy = Math.min(ippd - 1, Math.floor((lat - minNorth) * ippd));
    const ix = Math.min(ippd - 1, Math.floor((west - minWest) * ippd));
    return page[iy * ippd + ix];
  };
}
export const pageKeyOf = (r: PageRef) => `${r.minNorth}:${r.minWest}`;

/** The weaker of two margins at every place both rasters cover. */
export function weakerSide(a: CoverageResult, b: CoverageResult): CoverageResult | null {
  const d = a.pixelDegrees;
  const north = Math.min(a.bounds.north, b.bounds.north);
  const south = Math.max(a.bounds.south, b.bounds.south);
  const west = Math.max(a.bounds.west, b.bounds.west);
  const east = Math.min(a.bounds.east, b.bounds.east);
  const width = Math.round((east - west) / d);
  const height = Math.round((north - south) / d);
  if (width < 1 || height < 1) return null;
  const at = (r: CoverageResult) => ({
    row: Math.round((r.bounds.north - north) / d),
    col: Math.round((west - r.bounds.west) / d),
  });
  const pa = at(a);
  const pb = at(b);
  const dbm = new Float32Array(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const va = a.dbm[(pa.row + y) * a.width + pa.col + x];
      const vb = b.dbm[(pb.row + y) * b.width + pb.col + x];
      dbm[y * width + x] = Math.min(va, vb); // NaN when either is NaN
    }
  return { ...a, dbm, width, height, bounds: { north, south, east, west } };
}

/** Each place takes the worst value within one cell (about 100 m) of it. In hills a single cell can
 * look perfect only because it sits on a knife edge; a spot worth suggesting is good all around. */
export function steady(r: CoverageResult): CoverageResult {
  const { width: w, height: h, dbm } = r;
  const out = new Float32Array(dbm.length).fill(NaN);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      let v = Infinity;
      for (let j = -w; j <= w; j += w) for (let i = -1; i <= 1; i++) v = Math.min(v, dbm[y * w + x + j + i]);
      out[y * w + x] = v;
    }
  return { ...r, dbm: out };
}

/** The best cell of every block of the raster, for cells that pass `min` and stand on land. */
function blockBest(
  r: CoverageResult,
  blockKm: number,
  min: number,
  ground: RelayTools['ground'],
  score: (s: Spot) => number,
  keep: (p: Place) => boolean,
): { spot: Spot; score: number }[] {
  const n = Math.max(1, Math.round(blockKm / 111.2 / r.pixelDegrees));
  const best = new Map<number, { spot: Spot; score: number }>();
  for (let y = 0; y < r.height; y++)
    for (let x = 0; x < r.width; x++) {
      const marginDb = r.dbm[y * r.width + x];
      if (!(marginDb >= min)) continue;
      const lat = r.bounds.north - (y + 0.5) * r.pixelDegrees;
      const lon = r.bounds.west + (x + 0.5) * r.pixelDegrees;
      const groundM = ground(lat, lon);
      if (groundM <= 0) continue; // the sea
      const spot = { lat, lon, groundM, marginDb };
      const s = score(spot);
      const key = Math.floor(y / n) * 100000 + Math.floor(x / n);
      const had = best.get(key);
      if ((!had || s > had.score) && keep(spot)) best.set(key, { spot, score: s });
    }
  return [...best.values()].sort((p, q) => q.score - p.score);
}

/** Take from the top of a sorted list, skipping anything too near one already taken. */
function spread(list: { spot: Spot }[], count: number, apartKm: number): Spot[] {
  const out: Spot[] = [];
  for (const { spot } of list) {
    if (out.length >= count) break;
    if (out.every((o) => distKm(o, spot) >= apartKm)) out.push(spot);
  }
  return out;
}

/** How far a radio on this ground sees over a smooth earth, km. */
const horizonKm = (groundM: number, base: number, antennaM: number) =>
  4.12 * Math.sqrt(Math.max(1, groundM - base + antennaM));

export async function findRelays(a: Place, b: Place, relayHeightM: number, t: RelayTools): Promise<RelayPlan> {
  const distanceKm = distKm(a, b);
  t.onStep?.('Checking the direct path', 0.02);
  const directDb = await t.hop('a', 'b');
  if (directDb >= GOOD_DB) return { distanceKm, directDb, paths: [], area: null }; // nothing to bridge
  const radius = Math.min(MAX_HOP_KM, Math.max(2, distanceKm * 0.85));
  t.onStep?.('Predicting what your site reaches', 0.05);
  const fromA = steady(await t.cover('a', radius));
  t.onStep?.('Predicting what the other end reaches', 0.45);
  const fromB = steady(await t.cover('b', radius));
  t.onStep?.('Comparing the two', 0.88);

  const area = weakerSide(fromA, fromB);
  const apart = Math.max(1.5, distanceKm * 0.1);
  const clearOf = Math.min(1, distanceKm * 0.1);
  const keep = (p: Place) => distKm(p, a) > clearOf && distKm(p, b) > clearOf;
  const paths: RelayPath[] = [];

  if (area) {
    // Ties in margin go to the higher ground.
    const best = blockBest(area, 1, 0, t.ground, (s) => s.marginDb + s.groundM / 10000, keep);
    for (const s of spread(best, 8, apart)) {
      const hops = [await t.hop('a', s), await t.hop(s, 'b')];
      paths.push(toPath([s], hops, a, b));
    }
    paths.sort((p, q) => q.worstDb - p.worstDb);
  }

  // A second relay only when one is not comfortable: it is another station to build.
  if (!paths.some((p) => p.worstDb >= GOOD_DB)) {
    t.onStep?.('Trying two repeaters', 0.9);
    const base = Math.min(t.ground(a.lat, a.lon), t.ground(b.lat, b.lon));
    const reach = (s: Spot) => horizonKm(s.groundM, base, relayHeightM);
    const pool = (r: CoverageResult, target: Place) => {
      const score = (s: Spot) => reach(s) - distKm(s, target);
      const pick = (min: number) => spread(blockBest(r, 2, min, t.ground, score, keep), 10, Math.max(2, distanceKm * 0.05));
      const good = pick(GOOD_DB);
      return good.length >= 4 ? good : pick(3);
    };
    // The map gives the shortlist; each spot is then checked with the exact path.
    const near = pool(fromA, b);
    for (const s of near) s.marginDb = await t.hop('a', s);
    const far = pool(fromB, a);
    for (const s of far) s.marginDb = await t.hop(s, 'b');
    const pairs = near
      .flatMap((p) => far.map((q) => ({ p, q, d: distKm(p, q) })))
      .filter((x) => x.d <= MAX_HOP_KM && x.d > apart && Math.min(x.p.marginDb, x.q.marginDb) >= 0)
      .sort((x, y) => reach(y.p) + reach(y.q) - y.d - (reach(x.p) + reach(x.q) - x.d))
      .slice(0, 40);
    let top: { p: Spot; q: Spot; middle: number; worst: number } | null = null;
    let done = 0;
    for (const { p, q } of pairs) {
      const middle = await t.hop(p, q);
      const worst = Math.min(p.marginDb, middle, q.marginDb);
      if (!top || worst > top.worst) top = { p, q, middle, worst };
      t.onStep?.('Trying two repeaters', 0.9 + (0.1 * ++done) / pairs.length);
    }
    if (top && top.worst >= 0) {
      const { p, q } = top;
      const path = toPath([p, q], [p.marginDb, top.middle, q.marginDb], a, b);
      // Worth offering only if it clearly beats the best single repeater.
      if (path.worstDb >= (paths[0]?.worstDb ?? -Infinity) + 3) paths.unshift(path);
    }
  }
  return { distanceKm, directDb, paths: paths.filter((p) => p.worstDb >= 0).slice(0, 3), area: area && trim(area) };
}

/** Cut away the empty rim, so the map picture stays small enough for a phone. */
export function trim(r: CoverageResult): CoverageResult | null {
  let x0 = r.width, x1 = -1, y0 = r.height, y1 = -1;
  for (let y = 0; y < r.height; y++)
    for (let x = 0; x < r.width; x++)
      if (r.dbm[y * r.width + x] >= 0) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        y1 = y;
      }
  if (x1 < 0) return null;
  const width = x1 - x0 + 1;
  const height = y1 - y0 + 1;
  const dbm = new Float32Array(width * height);
  for (let y = 0; y < height; y++) dbm.set(r.dbm.subarray((y0 + y) * r.width + x0, (y0 + y) * r.width + x1 + 1), y * width);
  const { north, west } = r.bounds;
  const d = r.pixelDegrees;
  return { ...r, dbm, width, height, bounds: { north: north - y0 * d, south: north - (y1 + 1) * d, west: west + x0 * d, east: west + (x1 + 1) * d } };
}

/** Why this pair cannot be searched, or ''. */
export function pathProblem(km: number): string {
  const mi = (n: number) => Math.round(n * 0.621371).toLocaleString('en-US');
  if (km > MAX_PATH_KM)
    return `These two are ${Math.round(km).toLocaleString('en-US')} km (${mi(km)} mi) apart. The repeater finder works up to ${MAX_PATH_KM} km (${mi(MAX_PATH_KM)} mi). Pick a closer point.`;
  if (km < MIN_PATH_KM) return 'These two are very close together. Use the link test instead.';
  return '';
}

/** One line on what was found. */
export function planText(plan: RelayPlan): string {
  const db = (n: number) => `${n >= 0 ? '+' : ''}${Math.round(n)} dB`;
  if (plan.directDb >= GOOD_DB)
    return `The two may already reach each other directly (${db(plan.directDb)} margin), so no repeater is suggested.`;
  if (!plan.paths.length)
    return `No path with one or two repeaters was found (direct: ${db(plan.directDb)}). Try higher antennas or a closer point.`;
  return '';
}

function toPath(relays: Spot[], hops: number[], a: Place, b: Place): RelayPath {
  const stops = [a, ...relays, b];
  return {
    relays,
    hops,
    hopKm: hops.map((_, i) => distKm(stops[i], stops[i + 1])),
    worstDb: Math.min(...hops),
  };
}
