/* MapLibre basemaps from OpenFreeMap (https://openfreemap.org): free vector
 * tiles with no API key, no registration and no stated request limits.
 * Attribution (OpenMapTiles, OpenStreetMap) comes with the tile source and is
 * shown by MapLibre's attribution control.
 *
 * LoRa APRS change: the Meshtastic Site Planner used keyless Esri and Stadia
 * raster URLs here. Esri's terms want an ArcGIS account and Stadia needs a key
 * in production, so this file now loads OpenFreeMap vector styles instead.
 *
 * As upstream did, we keep ONE style for the map's whole lifetime and swap
 * only the basemap's sources and layers in place (map.setStyle would tear
 * down the coverage overlays). Every basemap source and layer id gets the
 * BASEMAP_PREFIX, and its layers are inserted below everything else so the
 * coverage overlays stay on top. */

import type {
  LayerSpecification,
  SourceSpecification,
  StyleSpecification,
} from 'maplibre-gl';

const OFM_STYLES = 'https://tiles.openfreemap.org/styles/';
/** All OpenFreeMap styles share these fonts. Set up front so the empty
 * startup style can already render text. */
const OFM_GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';

/** Basemap name (shown in the switcher) -> OpenFreeMap style URL. */
export const BASEMAPS: Record<string, string> = {
  Dark: `${OFM_STYLES}dark`,
  Light: `${OFM_STYLES}positron`,
  Streets: `${OFM_STYLES}liberty`,
};

/* Dark: matches the site's look, and the coverage colors stand out on it. */
export const DEFAULT_BASEMAP = 'Dark';

/** Stable id prefix for basemap sources/layers so they can be found+removed. */
export const BASEMAP_PREFIX = 'basemap-';

/** Minimal style; the actual basemap is applied in-place via applyBasemap. */
export function emptyStyle(): StyleSpecification {
  return { version: 8, glyphs: OFM_GLYPHS, sources: {}, layers: [] };
}

/** A style's sources and layers with every id (and layer->source reference)
 * prefixed, ready to add to the live map. Pure, so it is unit-tested. */
export function prefixedBasemap(style: StyleSpecification): {
  sources: Record<string, SourceSpecification>;
  layers: LayerSpecification[];
} {
  const sources: Record<string, SourceSpecification> = {};
  for (const [id, src] of Object.entries(style.sources ?? {})) {
    sources[`${BASEMAP_PREFIX}${id}`] = src;
  }
  const layers = (style.layers ?? []).map((layer) => {
    const copy = { ...layer, id: `${BASEMAP_PREFIX}${layer.id}` } as LayerSpecification & { source?: unknown };
    if (typeof copy.source === 'string') copy.source = `${BASEMAP_PREFIX}${copy.source}`;
    return copy as LayerSpecification;
  });
  return { sources, layers };
}

const styleCache = new Map<string, Promise<StyleSpecification>>();

function loadStyle(url: string): Promise<StyleSpecification> {
  let p = styleCache.get(url);
  if (!p) {
    p = fetch(url).then((r) => {
      if (!r.ok) throw new Error(`basemap style HTTP ${r.status}`);
      return r.json() as Promise<StyleSpecification>;
    });
    // Don't cache failures, so a later switch can retry.
    p.catch(() => styleCache.delete(url));
    styleCache.set(url, p);
  }
  return p;
}

/** Bumped on every switch so a slow style fetch can't overwrite a newer pick. */
let generation = 0;

/** Remove every basemap layer and source currently on the map. */
function removeBasemap(map: import('maplibre-gl').Map): void {
  for (const layer of map.getStyle().layers ?? []) {
    if (layer.id.startsWith(BASEMAP_PREFIX)) map.removeLayer(layer.id);
  }
  for (const sourceId of Object.keys(map.getStyle().sources ?? {})) {
    if (sourceId.startsWith(BASEMAP_PREFIX)) map.removeSource(sourceId);
  }
}

/**
 * Swap the basemap in place: fetch the style (cached), remove any existing
 * basemap source/layers and add the requested one BELOW everything else
 * (beforeId = the lowest non-basemap layer) so coverage overlays stay on top.
 */
export async function applyBasemap(map: import('maplibre-gl').Map, name: string): Promise<boolean> {
  const myGen = ++generation;
  const url = BASEMAPS[name] ?? BASEMAPS[DEFAULT_BASEMAP];
  let style: StyleSpecification;
  try {
    style = await loadStyle(url);
  } catch (err) {
    console.warn('Basemap failed to load:', err);
    return false; // keep whatever basemap is showing
  }
  if (myGen !== generation) return true; // a newer switch won

  removeBasemap(map);
  if (typeof style.glyphs === 'string') map.setGlyphs(style.glyphs);
  if (typeof style.sprite === 'string') map.setSprite(style.sprite);

  const beforeId = (map.getStyle().layers ?? []).find((l) => !l.id.startsWith(BASEMAP_PREFIX))?.id;
  const { sources, layers } = prefixedBasemap(style);
  for (const [id, src] of Object.entries(sources)) map.addSource(id, src);
  for (const layer of layers) map.addLayer(layer, beforeId);
  return true;
}
