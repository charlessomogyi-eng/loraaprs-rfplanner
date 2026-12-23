/* Turns whatever went wrong into something a person can act on. */

import { TerrainError } from './terrain/TerrainService';

export function friendlyError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (err instanceof TerrainError) {
    if (typeof DecompressionStream === 'undefined')
      return 'This browser is too old to read the terrain data. Please update it, or try a current Chrome, Firefox or Safari.';
    return `The terrain data did not download. Check your connection and try again. The free terrain service may also be having trouble. (${err.tile})`;
  }
  // A new version was published while this page was open.
  if (/dynamically imported module|importing a module script|error loading dynamically|module script failed/i.test(msg))
    return 'The planner could not load one of its files. It may have been updated since you opened this page. Reload the page and run again; your settings are kept.';
  if (/out of memory|memory access|allocation failed|cannot enlarge|array buffer/i.test(msg))
    return 'This run needs more memory than your device can give. Lower Max range or turn off High resolution terrain, then try again.';
  return msg;
}
