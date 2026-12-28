/* A set of sites as a small file, to move to another device or send to
 * someone. It holds each site's settings, not its coverage: opening the file
 * runs the sites again. Pure, so it is unit tested. */

import type { SplatParams } from './types';
import { CLIMATE_CODES, POLARIZATION_CODES } from './engine/params';
import { mergeParams } from './persist';
import { checkParams } from './validate';

export const FILE_APP = 'loraaprs-rfplanner';
/** More than this is too many to run in one go. */
export const MAX_FILE_SITES = 20;

export function sitesFileText(sites: SplatParams[]): string {
  return JSON.stringify({ app: FILE_APP, version: 1, sites }, null, 1);
}

export type ParsedSites = { sites: SplatParams[]; skipped: number } | { error: string };

/** Read a file's text. Sites that cannot be run are skipped and counted.
 * Missing settings come from `defaults`, and so does the display: colors belong
 * to the person looking, not to the file. */
export function parseSitesFile(text: string, defaults: SplatParams): ParsedSites {
  const notOurs = { error: 'That is not a sites file saved from this planner.' };
  let data: { app?: unknown; sites?: unknown } | null;
  try {
    data = JSON.parse(text);
  } catch {
    return notOurs;
  }
  if (data?.app !== FILE_APP || !Array.isArray(data.sites)) return notOurs;

  const sites = data.sites
    .slice(0, MAX_FILE_SITES)
    .map((raw) => {
      const p: SplatParams = { ...mergeParams(defaults, raw), display: { ...defaults.display } };
      p.transmitter.name = String(p.transmitter.name).slice(0, 80);
      return p;
    })
    .filter(
      (p) =>
        !checkParams(p) &&
        !(Number(p.transmitter.tx_lat) === 0 && Number(p.transmitter.tx_lon) === 0) &&
        Object.keys(CLIMATE_CODES).includes(p.environment.radio_climate) &&
        Object.keys(POLARIZATION_CODES).includes(p.environment.polarization)
    );
  if (!sites.length) return { error: 'That file has no sites that can be run.' };
  return { sites, skipped: data.sites.length - sites.length };
}
