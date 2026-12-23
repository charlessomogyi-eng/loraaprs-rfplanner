/* Distances and areas in both unit systems, and the short plain-language
 * summary of a finished run. Pure, so it is unit-tested. */

import type { CoverageStats } from './coverageStats';

const MI_PER_KM = 0.621371;
const FT_PER_M = 3.28084;

const short = (n: number) => (n >= 10 ? String(Math.round(n)) : n.toFixed(1));

/** "24 km (15 mi)" */
export const kmMi = (km: number): string => `${short(km)} km (${short(km * MI_PER_KM)} mi)`;

/** "812 km² (313 mi²)" */
export const areaKmMi = (km2: number): string => `${short(km2)} km² (${short(km2 * MI_PER_KM * MI_PER_KM)} mi²)`;

/** Feet for a height typed in metres, or '' when the field is empty. */
export function feetHint(m: unknown): string {
  if (m === '' || m == null || !Number.isFinite(Number(m))) return '';
  return `= ${Math.round(Number(m) * FT_PER_M)} ft`;
}

/** Miles for a distance typed in kilometres, or '' when the field is empty. */
export function milesHint(km: unknown): string {
  if (km === '' || km == null || !Number.isFinite(Number(km))) return '';
  return `= ${Math.round(Number(km) * MI_PER_KM)} mi`;
}

/** One line on what the run found. */
export function statsText(s: CoverageStats): string {
  if (!s.areaKm2) return 'No coverage predicted with these settings.';
  return `Covers ${areaKmMi(s.areaKm2)}, reaches ${kmMi(s.maxRangeKm)}.`;
}

/** Anything the reader should know before trusting the picture, or ''. */
export function statsNote(s: CoverageStats, extentKm: number, pagesWithData: number): string {
  if (pagesWithData === 0)
    return 'No terrain data was found here, so the ground was treated as flat. Do not rely on this result over land.';
  if (s.maxRangeKm >= extentKm * 0.98)
    return `Coverage reaches the edge of the ${Math.round(extentKm)} km plot. Raise Max range under Simulation Options to see the rest.`;
  return '';
}

/** `name`, or `name (2)`, `name (3)`... when it is already taken. */
export function uniqueName(name: string, taken: string[]): string {
  const base = name.trim() || 'Site';
  if (!taken.includes(base)) return base;
  let n = 2;
  while (taken.includes(`${base} (${n})`)) n++;
  return `${base} (${n})`;
}
