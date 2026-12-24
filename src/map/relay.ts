/* Draws a repeater plan: shaded ground where a repeater would reach both ends, the hops, and numbered spots. */
import maplibregl from 'maplibre-gl';
import { coverageImage } from './overlay';
import { GOOD_DB, type Place, type RelayPath, type RelayPlan } from '../engine/relay';

const AREA = 'relay-area';
const HOPS = 'relay-hops';
let markers: maplibregl.Marker[] = [];

export const hopColor = (db: number) => (db >= GOOD_DB ? '#67ea94' : db >= 0 ? '#f5c518' : '#ff5c5c');

export function clearRelays(map: maplibregl.Map) {
  for (const m of markers) m.remove();
  markers = [];
  for (const id of [HOPS, AREA]) {
    if (map.getLayer(id)) map.removeLayer(id);
    if (map.getSource(id)) map.removeSource(id);
  }
}

/** Lowest margin the shaded ground stands for: the comfortable one if any place has it. */
export function areaFloor(plan: RelayPlan): number {
  return plan.area?.dbm.some((v) => v >= GOOD_DB) ? GOOD_DB : 0;
}

export function drawRelays(map: maplibregl.Map, a: Place, b: Place, plan: RelayPlan, path: RelayPath | undefined) {
  clearRelays(map);
  if (plan.area) {
    const look = { color_scale: 'mesh', min_dbm: 0, max_dbm: 30, overlay_transparency: 45 };
    const floor = areaFloor(plan);
    const img = coverageImage(plan.area, look, floor, floor ? [79, 176, 109] : [245, 197, 24]);
    map.addSource(AREA, { type: 'image', url: img.url, coordinates: img.coordinates });
    map.addLayer({ id: AREA, type: 'raster', source: AREA, paint: { 'raster-fade-duration': 0, 'raster-resampling': 'nearest' } });
  }
  if (!path) return;
  const stops = [a, ...path.relays, b];
  map.addSource(HOPS, {
    type: 'geojson',
    data: {
      type: 'FeatureCollection',
      features: path.hops.map((db, i) => ({
        type: 'Feature',
        properties: { color: hopColor(db) },
        geometry: { type: 'LineString', coordinates: [[stops[i].lon, stops[i].lat], [stops[i + 1].lon, stops[i + 1].lat]] },
      })),
    },
  });
  map.addLayer({ id: HOPS, type: 'line', source: HOPS, layout: { 'line-cap': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 4 } });
  path.relays.forEach((r, i) => {
    const el = document.createElement('div');
    el.className = 'mt-relay';
    el.textContent = String(i + 1);
    el.title = `Possible repeater spot ${i + 1}`;
    markers.push(new maplibregl.Marker({ element: el }).setLngLat([r.lon, r.lat]).addTo(map));
  });
}
