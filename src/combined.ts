/* "Where do my sites overlap?" view.
 *
 * Each simulated site has its own dBm grid (its own extent). This lays them on
 * one shared grid and counts, for every spot, how many of the sites reach it at
 * or above that site's own sensitivity. The map then shows 1 site, 2 sites,
 * 3 or more, so a gap or a doubly-covered area is easy to see.
 *
 * Pure typed-array work (like coverageStats.ts and overlay.ts) so it is unit
 * tested. Only combinedImage() touches the DOM, to make the PNG for the map. */

import type { CoverageResult } from './engine/CoverageEngine';
import { latFromMercatorY, mercatorY } from './map/overlay';

export interface CombineInput {
  result: CoverageResult;
  /** Counts as covered at or above this signal, dBm. */
  thresholdDbm: number;
}

export interface CombinedCoverage {
  /** Row-major, row 0 = north. Number of sites reaching each cell (0 = none). */
  counts: Uint8Array;
  width: number;
  height: number;
  bounds: { north: number; south: number; east: number; west: number };
  pixelDegrees: number;
  /** How many sites were combined. */
  sites: number;
}

export interface CombinedStats {
  /** Reached by at least one site, km2. */
  anyKm2: number;
  /** Reached by exactly one site, km2. */
  onlyOneKm2: number;
  /** Reached by two or more sites, km2. */
  overlapKm2: number;
}

/** Most cells the shared grid may have. Sites far apart would otherwise make a
 * huge, mostly empty grid, so the cells are made coarser instead. */
export const MAX_COMBINED_CELLS = 4_000_000;
/** Phones commonly refuse map pictures wider or taller than this. */
const MAX_SIDE = 4096;

const M_PER_DEG_LAT = 111320;

/** Combine two or more coverage grids onto one. Null when there is nothing to
 * combine (no sites). */
export function combineCoverage(inputs: CombineInput[], maxCells = MAX_COMBINED_CELLS): CombinedCoverage | null {
  const list = inputs.filter((i) => i.result.width > 0 && i.result.height > 0);
  if (!list.length) return null;

  let north = -Infinity;
  let south = Infinity;
  let east = -Infinity;
  let west = Infinity;
  let dpp = Infinity;
  for (const { result } of list) {
    north = Math.max(north, result.bounds.north);
    south = Math.min(south, result.bounds.south);
    east = Math.max(east, result.bounds.east);
    west = Math.min(west, result.bounds.west);
    dpp = Math.min(dpp, result.pixelDegrees);
  }

  // Whole cells across a span; the slack stops rounding noise (12.0000001)
  // from adding an empty row or column.
  const cells = (span: number, size: number) => Math.max(1, Math.ceil(span / size - 1e-6));
  // Coarser cells when the sites are far apart.
  const tooBig = () => {
    const w = cells(east - west, dpp);
    const h = cells(north - south, dpp);
    return w * h > maxCells || w > MAX_SIDE || h > MAX_SIDE;
  };
  while (tooBig()) dpp *= 1.1;
  const width = cells(east - west, dpp);
  const height = cells(north - south, dpp);
  const counts = new Uint8Array(width * height);

  for (const { result, thresholdDbm } of list) {
    const { dbm, bounds } = result;
    const sdpp = result.pixelDegrees;
    // Only walk the part of the shared grid this site can touch.
    const r0 = Math.max(0, Math.floor((north - bounds.north) / dpp));
    const r1 = Math.min(height, Math.ceil((north - bounds.south) / dpp));
    const c0 = Math.max(0, Math.floor((bounds.west - west) / dpp));
    const c1 = Math.min(width, Math.ceil((bounds.east - west) / dpp));
    for (let r = r0; r < r1; r++) {
      const lat = north - (r + 0.5) * dpp;
      const srcRow = Math.floor((bounds.north - lat) / sdpp);
      if (srcRow < 0 || srcRow >= result.height) continue;
      const srcBase = srcRow * result.width;
      const outBase = r * width;
      for (let c = c0; c < c1; c++) {
        const lon = west + (c + 0.5) * dpp;
        const srcCol = Math.floor((lon - bounds.west) / sdpp);
        if (srcCol < 0 || srcCol >= result.width) continue;
        const v = dbm[srcBase + srcCol];
        if (!Number.isNaN(v) && v >= thresholdDbm && counts[outBase + c] < 255) counts[outBase + c]++;
      }
    }
  }

  return { counts, width, height, bounds: { north, south, east, west }, pixelDegrees: dpp, sites: list.length };
}

/** Split sites into groups whose plots touch. Sites in different groups cannot
 * overlap, so each group gets its own grid and keeps its full detail, however
 * far apart the groups are. */
export function groupTouching(inputs: CombineInput[]): CombineInput[][] {
  const touch = (a: CombineInput, b: CombineInput) => {
    const p = a.result.bounds;
    const q = b.result.bounds;
    return p.west < q.east && q.west < p.east && p.south < q.north && q.south < p.north;
  };
  let groups: CombineInput[][] = [];
  for (const input of inputs) {
    const joined = groups.filter((g) => g.some((other) => touch(input, other)));
    groups = groups.filter((g) => !joined.includes(g));
    groups.push([...joined.flat(), input]);
  }
  return groups;
}

/** Add up the areas of several groups. */
export function sumStats(all: CombinedStats[]): CombinedStats {
  return all.reduce(
    (t, s) => ({
      anyKm2: t.anyKm2 + s.anyKm2,
      onlyOneKm2: t.onlyOneKm2 + s.onlyOneKm2,
      overlapKm2: t.overlapKm2 + s.overlapKm2,
    }),
    { anyKm2: 0, onlyOneKm2: 0, overlapKm2: 0 }
  );
}

/** Areas reached by one site and by several. */
export function combinedStats(c: CombinedCoverage): CombinedStats {
  const cellHeightM = c.pixelDegrees * M_PER_DEG_LAT;
  let any = 0;
  let one = 0;
  let many = 0;
  for (let r = 0; r < c.height; r++) {
    const lat = c.bounds.north - (r + 0.5) * c.pixelDegrees;
    const cellM2 = cellHeightM * cellHeightM * Math.cos((lat * Math.PI) / 180);
    const base = r * c.width;
    for (let i = 0; i < c.width; i++) {
      const n = c.counts[base + i];
      if (n === 0) continue;
      any += cellM2;
      if (n === 1) one += cellM2;
      else many += cellM2;
    }
  }
  return { anyKm2: any / 1e6, onlyOneKm2: one / 1e6, overlapKm2: many / 1e6 };
}

/** Colors for 1, 2 and 3-or-more sites. Blue, orange and pink stay apart for
 * most kinds of color blindness and read on both light and dark maps. */
export const OVERLAP_COLORS: [number, number, number][] = [
  [74, 163, 255], // 1 site
  [255, 176, 0], // 2 sites
  [255, 61, 129], // 3 or more
];

/** RGBA bytes for the shared grid: transparent where no site reaches. */
export function combinedRGBA(c: CombinedCoverage, alpha: number): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(c.width * c.height * 4);
  for (let i = 0; i < c.counts.length; i++) {
    const n = c.counts[i];
    if (n === 0) continue;
    const col = OVERLAP_COLORS[Math.min(n, 3) - 1];
    const o = i * 4;
    out[o] = col[0];
    out[o + 1] = col[1];
    out[o + 2] = col[2];
    out[o + 3] = alpha;
  }
  return out;
}

/** Place equirectangular rows by mercator latitude, as the single-site overlay
 * does, so the picture lines up with the map. */
export function mercatorRows(src: Uint8ClampedArray, c: CombinedCoverage): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(src.length);
  const yN = mercatorY(c.bounds.north);
  const yS = mercatorY(c.bounds.south);
  const rowBytes = c.width * 4;
  for (let r = 0; r < c.height; r++) {
    const y = yN + ((r + 0.5) / c.height) * (yS - yN);
    const lat = latFromMercatorY(y);
    let srcRow = Math.floor((c.bounds.north - lat) / c.pixelDegrees);
    if (srcRow < 0) srcRow = 0;
    if (srcRow >= c.height) srcRow = c.height - 1;
    out.set(src.subarray(srcRow * rowBytes, (srcRow + 1) * rowBytes), r * rowBytes);
  }
  return out;
}

/** PNG and corner coordinates for a map image source. */
export function combinedImage(c: CombinedCoverage, transparencyPercent: number) {
  const alpha = Math.round(255 * (1 - transparencyPercent / 100));
  const out = mercatorRows(combinedRGBA(c, alpha), c);
  const canvas = document.createElement('canvas');
  canvas.width = c.width;
  canvas.height = c.height;
  canvas.getContext('2d')!.putImageData(new ImageData(out, c.width, c.height), 0, 0);
  const { north, south, east, west } = c.bounds;
  return {
    url: canvas.toDataURL('image/png'),
    coordinates: [
      [west, north],
      [east, north],
      [east, south],
      [west, south],
    ] as [[number, number], [number, number], [number, number], [number, number]],
  };
}
