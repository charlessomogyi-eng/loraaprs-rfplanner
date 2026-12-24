/* Known LoRa APRS iGates and digipeaters on the map, from the Wardriver server. Public beacon data only. */
import maplibregl from 'maplibre-gl';

export const NODES_URL = 'https://api.loraaprs.io/v1/nodes';
const SOURCE = 'lora-nodes';
const DOTS = 'lora-nodes-dots';
const LABELS = 'lora-nodes-labels';

export interface LoraNode {
  call: string;
  type: 'igate' | 'digi';
  lat: number;
  lon: number;
  last: number; // epoch seconds
}

export function parseNodes(body: unknown): LoraNode[] {
  const list = (body as { nodes?: unknown } | null)?.nodes;
  if (!Array.isArray(list)) throw new Error('not a node list');
  return list.filter(
    (n): n is LoraNode =>
      typeof n?.call === 'string' && Number.isFinite(n.lat) && Number.isFinite(n.lon) && Math.abs(n.lat) <= 85,
  );
}

export function nodesGeoJSON(nodes: LoraNode[]) {
  return {
    type: 'FeatureCollection' as const,
    features: nodes.map((n) => ({
      type: 'Feature' as const,
      geometry: { type: 'Point' as const, coordinates: [n.lon, n.lat] },
      properties: { call: n.call, type: n.type, last: n.last },
    })),
  };
}

export function lastSeen(epochSeconds: number, nowMs = Date.now()): string {
  const min = Math.max(0, Math.round((nowMs / 1000 - epochSeconds) / 60));
  if (min < 60) return `${min} min ago`;
  if (min < 48 * 60) return `${Math.round(min / 60)} h ago`;
  return `${Math.round(min / 1440)} days ago`;
}

/** Popup body. Built with DOM calls: callsigns come from the network and are never treated as HTML. */
export function popupElement(call: string, type: string, last: number, onTest: () => void, onPath: () => void): HTMLElement {
  const box = document.createElement('div');
  box.className = 'mt-popup';
  const line = (text: string, cls = 'mt-popup-row') => {
    const el = document.createElement('div');
    el.className = cls;
    el.textContent = text;
    box.appendChild(el);
    return el;
  };
  line(call).style.fontWeight = '700';
  line(`${type === 'digi' ? 'Digipeater' : 'iGate'}, seen ${lastSeen(last)}`);
  const button = (text: string, look: string, onClick: () => void) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = `mt-btn ${look} mt-btn-sm mt-2 w-full`;
    el.textContent = text;
    el.addEventListener('click', onClick);
    box.appendChild(el);
  };
  button('Test link to this node', 'mt-btn-primary', onTest);
  line('Uses the Tracker and radio height and gain for this end.', 'mt-hint mt-1').style.maxWidth = '14rem';
  button('Find a repeater path', 'mt-btn-secondary', onPath);
  return box;
}

export function removeNodes(map: maplibregl.Map) {
  for (const id of [LABELS, DOTS]) if (map.getLayer(id)) map.removeLayer(id);
  if (map.getSource(SOURCE)) map.removeSource(SOURCE);
}

export function drawNodes(map: maplibregl.Map, nodes: LoraNode[]) {
  removeNodes(map);
  map.addSource(SOURCE, { type: 'geojson', data: nodesGeoJSON(nodes) });
  map.addLayer({
    id: DOTS,
    type: 'circle',
    source: SOURCE,
    paint: {
      'circle-radius': 7,
      'circle-color': ['match', ['get', 'type'], 'digi', '#c084fc', '#22d3ee'],
      'circle-stroke-color': '#0f1017',
      'circle-stroke-width': 2,
    },
  });
  // Labels need the basemap's fonts; without them the dots still work.
  if (map.getStyle().glyphs) {
    map.addLayer({
      id: LABELS,
      type: 'symbol',
      source: SOURCE,
      minzoom: 8,
      layout: { 'text-field': ['get', 'call'], 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-offset': [0, 1.2], 'text-anchor': 'top' },
      paint: { 'text-color': '#ffffff', 'text-halo-color': '#0f1017', 'text-halo-width': 1.5 },
    });
  }
}

const TAP_PX = 22; // a fingertip is much bigger than the dot

/** The node nearest to a tap, if one (or its callsign) is within a fingertip of it. */
export function nodeAt(map: maplibregl.Map, point: { x: number; y: number }): LoraNode | null {
  const layers = [DOTS, LABELS].filter((id) => map.getLayer(id));
  if (!layers.length) return null;
  const hits = map.queryRenderedFeatures(
    [
      [point.x - TAP_PX, point.y - TAP_PX],
      [point.x + TAP_PX, point.y + TAP_PX],
    ],
    { layers },
  );
  let best: LoraNode | null = null;
  let bestPx = Infinity;
  for (const f of hits) {
    if (f.geometry.type !== 'Point') continue;
    const [lon, lat] = f.geometry.coordinates;
    const at = map.project([lon, lat]);
    const px = Math.hypot(at.x - point.x, at.y - point.y);
    if (px < bestPx) {
      bestPx = px;
      best = { ...(f.properties as Pick<LoraNode, 'call' | 'type' | 'last'>), lat: Number(lat.toFixed(4)), lon: Number(lon.toFixed(4)) };
    }
  }
  return best;
}
