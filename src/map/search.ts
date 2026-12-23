/* Place search (geocoder) control for MapLibre.
 *
 * Lets the user jump the map to a place by name — the single most useful
 * control for "plan coverage around <my town>". Picking a result also drops
 * the site pin there. Coordinates and Maidenhead grid squares are read right
 * here, without asking any service (see place.ts).
 *
 * Backed by OpenStreetMap Nominatim. To respect its usage policy we search
 * on submit (Enter), not per keystroke, and request at most 5 results.
 * If it does not answer, Photon (komoot, also OpenStreetMap data) is asked
 * instead.
 */

import type { IControl, Map as MlMap } from 'maplibre-gl';
import { parsePlace } from './place';

interface Place {
  label: string;
  lon: number;
  lat: number;
  bbox?: [number, number, number, number]; // [w, s, e, n]
  zoom?: number;
}

const SEARCH_TIMEOUT_MS = 8000;

/** `signal`, also firing after the timeout. (AbortSignal.any is too new for
 * older iPhones.) */
function withTimeout(signal: AbortSignal): AbortSignal {
  const ctl = new AbortController();
  const stop = () => ctl.abort();
  if (signal.aborted) stop();
  signal.addEventListener('abort', stop, { once: true });
  setTimeout(stop, SEARCH_TIMEOUT_MS);
  return ctl.signal;
}

async function searchNominatim(query: string, signal: AbortSignal): Promise<Place[]> {
  const url =
    'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=' +
    encodeURIComponent(query);
  const resp = await fetch(url, {
    signal: withTimeout(signal),
    headers: { Accept: 'application/json' },
  });
  if (!resp.ok) throw new Error(`geocoder HTTP ${resp.status}`);
  const rows = (await resp.json()) as Array<{
    display_name: string;
    lon: string;
    lat: string;
    boundingbox?: [string, string, string, string]; // [s, n, w, e]
  }>;
  return rows.map((r) => ({
    label: r.display_name,
    lon: Number(r.lon),
    lat: Number(r.lat),
    bbox: r.boundingbox
      ? [Number(r.boundingbox[2]), Number(r.boundingbox[0]), Number(r.boundingbox[3]), Number(r.boundingbox[1])]
      : undefined,
  }));
}

async function searchPhoton(query: string, signal: AbortSignal): Promise<Place[]> {
  const resp = await fetch('https://photon.komoot.io/api/?limit=5&q=' + encodeURIComponent(query), {
    signal: withTimeout(signal),
  });
  if (!resp.ok) throw new Error(`backup geocoder HTTP ${resp.status}`);
  const body = (await resp.json()) as {
    features: Array<{
      geometry: { coordinates: [number, number] };
      properties: Record<string, string | undefined>;
    }>;
  };
  return body.features.map(({ geometry, properties: p }) => ({
    label: [p.name ?? [p.housenumber, p.street].filter(Boolean).join(' '), p.city, p.state, p.country]
      .filter((v, i, all) => v && all.indexOf(v) === i)
      .join(', '),
    lon: geometry.coordinates[0],
    lat: geometry.coordinates[1],
  }));
}

async function search(query: string, signal: AbortSignal): Promise<Place[]> {
  try {
    return await searchNominatim(query, signal);
  } catch (err) {
    if (signal.aborted) throw err;
    return searchPhoton(query, signal);
  }
}

export class SearchControl implements IControl {
  private container?: HTMLElement;
  private map?: MlMap;
  private inFlight?: AbortController;

  /** `onPick` runs when the user picks a result (the store drops the site pin there). */
  constructor(private readonly onPick?: (lat: number, lon: number, label: string) => void) {}

  onAdd(map: MlMap): HTMLElement {
    this.map = map;
    const div = document.createElement('div');
    div.className = 'maplibregl-ctrl mt-search';

    const form = document.createElement('form');
    form.className = 'mt-search-form';

    const input = document.createElement('input');
    input.type = 'search';
    input.placeholder = 'Place or grid square, Enter';
    input.title = 'A town, an address, coordinates (40.35, -74.66) or a grid square (FN20qi)';
    input.enterKeyHint = 'search';
    input.className = 'mt-search-input';
    input.setAttribute('aria-label', 'Search for a place');

    const results = document.createElement('div');
    results.className = 'mt-search-results';
    results.hidden = true;

    const clearResults = () => {
      results.innerHTML = '';
      results.hidden = true;
    };

    const pick = (p: Place) => {
      if (p.bbox) {
        this.map?.fitBounds([[p.bbox[0], p.bbox[1]], [p.bbox[2], p.bbox[3]]], { maxZoom: 13, padding: 40 });
      } else {
        this.map?.flyTo({ center: [p.lon, p.lat], zoom: p.zoom ?? 11 });
      }
      input.value = p.label;
      input.blur(); // puts the phone keyboard away
      clearResults();
      this.onPick?.(p.lat, p.lon, p.label);
    };

    const renderResults = (places: Place[]) => {
      results.innerHTML = '';
      if (places.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'mt-search-empty';
        empty.textContent = 'No matches. Try a nearby town, coordinates or a grid square.';
        results.appendChild(empty);
      } else {
        for (const p of places) {
          const item = document.createElement('button');
          item.type = 'button';
          item.className = 'mt-search-item';
          item.textContent = p.label;
          item.title = p.label;
          item.onclick = () => pick(p);
          results.appendChild(item);
        }
      }
      results.hidden = false;
    };

    form.onsubmit = async (e) => {
      e.preventDefault();
      const q = input.value.trim();
      if (!q) return;
      this.inFlight?.abort();
      const typed = parsePlace(q);
      if (typed) {
        pick(typed);
        return;
      }
      const mine = (this.inFlight = new AbortController());
      results.innerHTML = '<div class="mt-search-empty">Searching…</div>';
      results.hidden = false;
      try {
        renderResults(await search(q, mine.signal));
      } catch (err) {
        if (mine.signal.aborted) return;
        results.innerHTML =
          '<div class="mt-search-empty">Place search is not answering. Type coordinates or a grid square, or use Place on map.</div>';
      }
    };

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        input.value = '';
        clearResults();
      }
    });
    // Don't let map keyboard shortcuts (zoom, pan) eat typing.
    input.addEventListener('keydown', (e) => e.stopPropagation());

    // Tappable magnifier: submits the search (Enter does the same).
    const go = document.createElement('button');
    go.type = 'submit';
    go.className = 'mt-search-go';
    go.setAttribute('aria-label', 'Search');
    go.title = 'Search';

    form.appendChild(input);
    form.appendChild(go);
    div.appendChild(form);
    div.appendChild(results);
    this.container = div;
    return div;
  }

  onRemove(): void {
    this.inFlight?.abort();
    this.container?.remove();
    this.map = undefined;
  }
}
