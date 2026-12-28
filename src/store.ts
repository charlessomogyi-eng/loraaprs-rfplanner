import { defineStore } from 'pinia';
import { markRaw } from 'vue';
// import { useLocalStorage } from '@vueuse/core';
import maplibregl from 'maplibre-gl';
import { type Site, type SplatParams } from './types.ts';
import { cloneObject } from './utils.ts';
import { draftPinElement, sitePinElement, targetPinElement } from './layers.ts';
import { BASEMAPS, DEFAULT_BASEMAP, applyBasemap, emptyStyle } from './map/styles.ts';
import { BasemapControl, ExportControl, MeasureControl } from './map/controls.ts';
import { SearchControl } from './map/search.ts';
import { NODES_URL, drawNodes, nodeAt, parseNodes, popupElement, removeNodes, type LoraNode } from './map/nodes.ts';
import { clearRelays, drawRelays } from './map/relay.ts';
import { coverageImage, cropToRadius } from './map/overlay.ts';
import { coverageContours } from './map/contours.ts';
import { canShareFiles, download, exportGeoJSON, exportKml, exportPngWorldFile, postCoverageToBridge, shareGeoJSON } from './map/export.ts';
import { combineCoverage, combinedImage, combinedStats, groupTouching, sumStats, type CombinedCoverage, type CombinedStats } from './combined.ts';
import { parseSitesFile, sitesFileText } from './sitesFile.ts';
import { dropSites, keepSite, keptSites } from './siteStore.ts';
import type { WasmCoverageEngine } from './engine/WasmCoverageEngine.ts';
import type { CoverageProgress } from './engine/CoverageEngine.ts';
import { LORA_APRS_FREQ_MHZ, LORA_APRS_SENSITIVITY_DBM } from './presets.ts';
import { toEngineParams, type CoverageRequest, METERS_PER_FOOT, MAX_RADIUS_METERS } from './engine/params.ts';
import { analyzeLink, type LinkAnalysis } from './engine/link.ts';
import { findRelays, groundLookup, pageKeyOf, pathProblem, type Place, type RelayPlan } from './engine/relay.ts';
import { loadParams, mergeParams, saveParams } from './persist.ts';
import {
  decodeSharedHash,
  decodeSharedQuery,
  sharedRunRequested,
  buildShareUrl,
  clearSharedHash,
  clearSharedQuery,
} from './permalink.ts';
import { coverageStats } from './coverageStats.ts';
import { areaKmMi, kmMi, statsNote, statsText, uniqueName } from './format.ts';
import { checkParams } from './validate.ts';
import { friendlyError } from './errors.ts';
import { TerrainError, TerrainService } from './terrain/TerrainService.ts';

// Module-level singletons: workers, terrain cache, and map handles outlive
// store hot-reloads and never need to be reactive.
let engine: WasmCoverageEngine | undefined;
let terrain: TerrainService | undefined;
let abortController: AbortController | undefined;
let map: maplibregl.Map | undefined;
let currentMarker: maplibregl.Marker | undefined;
const siteMarkers = new Map<string, maplibregl.Marker>();
// Active only while "place on map" is armed.
let placeEscHandler: ((e: KeyboardEvent) => void) | undefined;
let placeClickHandler: ((e: maplibregl.MapMouseEvent) => void) | undefined;
// Point-to-point link mode (#14): target marker, arming handlers, in-flight run.
let targetMarker: maplibregl.Marker | undefined;
let linkEscHandler: ((e: KeyboardEvent) => void) | undefined;
let linkClickHandler: ((e: maplibregl.MapMouseEvent) => void) | undefined;
let linkAbort: AbortController | undefined;
let relayAbort: AbortController | undefined;
const LINK_LINE_ID = 'mt-p2p-link';
// Measure/ruler tool (#15).
let measureControl: MeasureControl | undefined;
let measureClickHandler: ((e: maplibregl.MapMouseEvent) => void) | undefined;
let measureEscHandler: ((e: KeyboardEvent) => void) | undefined;
let measureA: { lat: number; lon: number } | null = null;
const MEASURE_SRC = 'mt-measure';
let noticeTimer: ReturnType<typeof setTimeout> | undefined;
// Overlap view: the combined grid is rebuilt only when the visible sites change.
const COMBINED_ID = 'coverage-combined';
let combinedCache: { key: string; grids: CombinedCoverage[]; stats: CombinedStats } | undefined;
let combinedLayers: string[] = [];
/** The site name the planner filled in itself; it may replace it until the
 * user types their own. */
let autoName = 'Site 1';

/** Wrap a longitude into [-180, 180). */
function wrapLon(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

/** Great-circle distance in km (for sizing the link's terrain region). */
function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Initial great-circle bearing from A to B, degrees (0 = north, clockwise). */
function bearingDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const φ1 = toRad(lat1);
  const φ2 = toRad(lat2);
  const Δλ = toRad(lon2 - lon1);
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

// Lazily import the WASM engine so it (and the wasm glue) stays out of the
// initial bundle — it's only needed once the user runs a simulation, link, or
// highpoint search (#16, code-split).
async function getEngine(): Promise<WasmCoverageEngine> {
  if (!engine) {
    const { WasmCoverageEngine } = await import('./engine/WasmCoverageEngine.ts');
    engine = new WasmCoverageEngine();
  }
  return engine;
}

function getTerrain(): TerrainService {
  terrain ??= new TerrainService();
  return terrain;
}

/** Map popup DOM for a simulated site: parameters + georeferenced export
 * buttons (#64). Built as a DOM element so the export buttons can be wired
 * directly. */
function buildSitePopup(site: Site): HTMLElement {
  const t = site.params.transmitter;
  const s = site.stats;
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
  const el = document.createElement('div');
  el.className = 'mt-popup';
  el.innerHTML = `
    <div class="mt-popup-title">${esc(t.name)}</div>
    <div class="mt-popup-row"><span>Frequency</span><span>${t.tx_freq} MHz</span></div>
    <div class="mt-popup-row"><span>Power</span><span>${t.tx_power} W</span></div>
    <div class="mt-popup-row"><span>Antenna height</span><span>${t.tx_height} m</span></div>
    <div class="mt-popup-row"><span>Plot radius</span><span>${site.params.simulation.simulation_extent} km</span></div>
    <div class="mt-popup-row"><span>Coverage (≥ ${s.thresholdDbm} dBm)</span><span>${areaKmMi(s.areaKm2)}</span></div>
    <div class="mt-popup-row"><span>Max usable range</span><span>${kmMi(s.maxRangeKm)}</span></div>
    <div class="mt-popup-row"><span>Share of the plot covered</span><span>${Math.round(s.coveredFraction * 100)}%</span></div>
    <div class="mt-popup-export">
      <span>Export</span>
      <button type="button" data-fmt="geojson">GeoJSON</button>
      <button type="button" data-fmt="png">PNG</button>
      <button type="button" data-fmt="kml">KML</button>
      ${canShareFiles() ? '<button type="button" data-fmt="share">Send to App</button>' : ''}
    </div>`;
  el.querySelectorAll<HTMLButtonElement>('button[data-fmt]').forEach((b) =>
    b.addEventListener('click', () => {
      const fmt = b.dataset.fmt;
      if (fmt === 'geojson') exportGeoJSON(site);
      else if (fmt === 'png') void exportPngWorldFile(site);
      else if (fmt === 'kml') void exportKml(site);
      else if (fmt === 'share') void shareGeoJSON(site);
    })
  );
  return el;
}

/** Everything that decides a site's coverage; its name and colors do not. */
function settingsKey(p: SplatParams): string {
  const numbers = (o: object) => Object.entries(o).filter(([k]) => k !== 'name').map(([k, v]) => `${k}=${v}`).sort();
  return [p.transmitter, p.receiver, p.environment, p.simulation].flatMap(numbers).join();
}

/** SPLAT!'s ERP-to-EIRP offset (a half-wave dipole's gain over isotropic). */
const DIPOLE_GAIN_DBI = 2.14;

/** The legacy /predict payload shape, now consumed locally. */
function buildCoverageRequest(p: SplatParams): CoverageRequest {
  return {
    lat: p.transmitter.tx_lat,
    lon: p.transmitter.tx_lon,
    tx_height: p.transmitter.tx_height,
    tx_power: 10 * Math.log10(p.transmitter.tx_power) + 30, // W -> dBm
    // LoRa APRS change: SPLAT! treats this value as ERP (dipole-referenced)
    // and adds 2.14 dB internally to get EIRP, but the UI gain is in dBi, so
    // subtract 2.14 here. Upstream also left the tracker's antenna gain out of
    // area coverage (only the link tool used it); the path loss is
    // reciprocal, so adding it here gives received power at the tracker's
    // antenna. The engine itself is unchanged.
    tx_gain: p.transmitter.tx_gain + p.receiver.rx_gain - DIPOLE_GAIN_DBI,
    system_loss: p.receiver.rx_loss,
    frequency_mhz: p.transmitter.tx_freq,
    rx_height: p.receiver.rx_height,
    clutter_height: p.environment.clutter_height,
    ground_dielectric: p.environment.ground_dielectric,
    ground_conductivity: p.environment.ground_conductivity,
    atmosphere_bending: p.environment.atmosphere_bending,
    radio_climate: p.environment.radio_climate,
    polarization: p.environment.polarization,
    radius: p.simulation.simulation_extent * 1000, // km -> m
    situation_fraction: p.simulation.situation_fraction,
    time_fraction: p.simulation.time_fraction,
    high_resolution: p.simulation.high_resolution,
  };
}

/** Fresh factory-default site parameters (new object each call so callers
 * never share nested references; the site name is randomized per call). */
function defaultParams(): SplatParams {
  return {
    transmitter: {
      name: autoName,
      // No default place: the user picks the site (search, locate or tap).
      tx_lat: 0,
      tx_lon: 0,
      tx_power: 0.1, // T3 V1.6.1, 20 dBm
      tx_freq: LORA_APRS_FREQ_MHZ,
      tx_height: 8.0, // house roof
      tx_gain: 7.0,
    },
    receiver: { rx_sensitivity: LORA_APRS_SENSITIVITY_DBM, rx_height: 1.5, rx_gain: 3.0, rx_loss: 1.5 },
    environment: {
      radio_climate: 'continental_temperate',
      polarization: 'vertical',
      clutter_height: 1.0,
      ground_dielectric: 15.0,
      ground_conductivity: 0.005,
      atmosphere_bending: 301.0,
    },
    simulation: {
      situation_fraction: 95.0,
      time_fraction: 95.0,
      simulation_extent: 30.0,
      high_resolution: false,
    },
    display: { color_scale: 'plasma', min_dbm: LORA_APRS_SENSITIVITY_DBM, max_dbm: LORA_APRS_SENSITIVITY_DBM + 40, overlay_transparency: 50 },
  };
}

/** Initial params: a shared permalink (#9) wins over the persisted params
 * (#12), which win over the factory defaults. */
function initialParams(): SplatParams {
  const d = defaultParams();
  const cfg = decodeSharedHash();
  const query = decodeSharedQuery();
  // An explicit deep link — a shared #cfg permalink (#9) or the flat ?lat=&lon=…
  // app hand-off — wins over persisted params (#12); cfg is the base and the
  // query overrides it, so `#cfg=…` and `?lat=…` can be combined.
  if (cfg || query) {
    let p = cfg ? mergeParams(d, cfg) : d;
    if (query) p = mergeParams(p, query);
    return p;
  }
  return loadParams(d);
}

/* Whether the user has picked a real site yet. First-time visitors start on a
 * world view with no pin; a shared link, or a site picked in an earlier visit,
 * counts as chosen. */
const SITE_CHOSEN_KEY = 'lora-site-chosen';
const OLD_UPSTREAM_DEFAULT = { lat: 51.102167, lon: -114.098667 };
function initialSiteChosen(p: SplatParams): boolean {
  if (decodeSharedHash() || decodeSharedQuery()) return true;
  try {
    if (localStorage.getItem(SITE_CHOSEN_KEY) === '1') return true;
  } catch {
    /* storage unavailable */
  }
  const { tx_lat, tx_lon } = p.transmitter;
  const isZero = tx_lat === 0 && tx_lon === 0;
  const isOldDefault = tx_lat === OLD_UPSTREAM_DEFAULT.lat && tx_lon === OLD_UPSTREAM_DEFAULT.lon;
  return !isZero && !isOldDefault;
}

const useStore = defineStore('store', {
  state() {
    return {
      localSites: [] as Site[], //useLocalStorage('localSites', ),
      simulationState: 'idle',
      progress: null as CoverageProgress | null,
      errorMessage: '' as string,
      /** True while "place on map" is armed (drives crosshair + hint). */
      placingMode: false,
      /** Live, global render style for every coverage overlay. */
      overlayStyle: 'heatmap' as 'heatmap' | 'contours',
      /** Overlap view: show how many sites reach each spot, not each site's own colors. */
      combinedView: false,
      /** What the overlap view found, while it is on the map. */
      combinedInfo: null as (CombinedStats & { sites: number }) | null,
      /** False once the browser refuses to keep the sites for the next visit. */
      sitesKept: true,
      /** Which site is running, while a sites file is being opened. */
      plotLabel: '' as string,
      /** Known LoRa nodes layer. */
      showNodes: false,
      nodesLoading: false,
      /** Point-to-point link mode (#14). */
      linkTarget: null as { lat: number; lon: number } | null,
      linkAnalysis: null as LinkAnalysis | null,
      linkAzimuthDeg: 0,
      linkState: 'idle' as 'idle' | 'placing' | 'computing' | 'done' | 'error',
      linkError: '' as string,
      /** Repeater finder: from the site pin to the link target. */
      relayState: 'idle' as 'idle' | 'running' | 'done' | 'error',
      relayStep: '' as string,
      relayError: '' as string,
      relayPlan: null as RelayPlan | null,
      relayPick: 0,
      farHeight: 8,
      relayHeight: 8,
      /** Find-highpoint (#39) status. */
      highpointBusy: false,
      highpointMessage: '' as string,
      // Restore from a shared link (#9) or the last-used params (#12).
      splatParams: initialParams(),
      /** False until the user picks a site (see initialSiteChosen). */
      siteChosen: false,
      /** Shown under Run Simulation when there is nothing to run yet. */
      runHint: '' as string,
      /** Short message over the map; clears itself. */
      notice: '' as string,
      /** Set when the map cannot be drawn at all (no WebGL). */
      mapError: '' as string,
      /** True while an unplotted pin is on the map. */
      hasDraft: false,
      /** What the last run found, for the card over the map on phones. */
      lastResult: null as { name: string; text: string; note: string } | null,
      /** App hand-off: run coverage as soon as the map is ready (#cfg/?run=1).
       * Captured at store creation, before consumeSharedLink() clears the URL. */
      autoRun: sharedRunRequested(),
      /** Transient "Copied!" feedback for the share button (#9). */
      shareCopied: false,
      /** Measure/ruler tool (#15). */
      measureMode: false,
      measureResult: null as { distanceKm: number; bearingDeg: number } | null,
    }
  },
  actions: {
    /** Non-reactive map handle for components (markers, click handlers). */
    getMap(): maplibregl.Map | undefined {
      return map;
    },
    setTxCoords(lat: number, lon: number) {
      this.splatParams.transmitter.tx_lat = lat
      this.splatParams.transmitter.tx_lon = lon
    },
    showNotice(text: string, ms = 7000) {
      this.notice = text;
      clearTimeout(noticeTimer);
      noticeTimer = setTimeout(() => {
        this.notice = '';
      }, ms);
    },
    /** Name the site after the place just picked, unless the user named it. */
    suggestName(label?: string) {
      const t = this.splatParams.transmitter;
      if (t.name && t.name !== autoName) return;
      const place = label?.split(',')[0].trim();
      // A search for coordinates has no place name: "40.4" would be a poor site name.
      autoName = (place && !/^[-+]?[\d.]+$/.test(place) && place) || `Site ${this.localSites.length + 1}`;
      t.name = autoName;
    },
    /** True when a site is on the map; otherwise says what to do first. */
    needSite(): boolean {
      if (this.siteChosen) return false;
      this.runHint = 'Pick your site first: search for a place, use your location, or tap Place on map.';
      this.showNotice(this.runHint);
      return true;
    },
    /** Place or move the draggable draft transmitter marker. */
    setDraftMarker(lat: number, lon: number) {
      if (!map) return;
      this.clearRelay();
      if (!this.siteChosen) {
        this.siteChosen = true;
        try {
          localStorage.setItem(SITE_CHOSEN_KEY, '1');
        } catch {
          /* storage unavailable */
        }
      }
      this.runHint = '';
      this.hasDraft = true;
      this.lastResult = null;
      if (currentMarker) {
        currentMarker.setLngLat([lon, lat]);
        return;
      }
      currentMarker = new maplibregl.Marker({
        element: draftPinElement(),
        anchor: 'bottom',
        draggable: true,
      })
        .setLngLat([lon, lat])
        .addTo(map);
      // Dragging the pin updates the transmitter coordinates live.
      currentMarker.on('dragend', () => {
        const ll = currentMarker!.getLngLat();
        const lng = ((((ll.lng + 180) % 360) + 360) % 360) - 180;
        this.setTxCoords(Number(ll.lat.toFixed(6)), Number(lng.toFixed(6)));
      });
    },
    clearDraftMarker() {
      currentMarker?.remove();
      currentMarker = undefined;
      this.hasDraft = false;
    },
    /** Arm (or disarm) click-to-place mode: crosshair + Esc to cancel. */
    beginPlaceOnMap() {
      if (!map) return;
      if (this.placingMode) {
        this.cancelPlaceOnMap();
        return;
      }
      this.placingMode = true;
      map.getCanvas().style.cursor = 'crosshair';
      placeClickHandler = (e: maplibregl.MapMouseEvent) => {
        const lng = ((((e.lngLat.lng + 180) % 360) + 360) % 360) - 180;
        this.setTxCoords(Number(e.lngLat.lat.toFixed(6)), Number(lng.toFixed(6)));
        this.setDraftMarker(e.lngLat.lat, lng);
        this.suggestName();
        this.cancelPlaceOnMap();
      };
      map.on('click', placeClickHandler);
      placeEscHandler = (ev: KeyboardEvent) => {
        if (ev.key === 'Escape') this.cancelPlaceOnMap();
      };
      window.addEventListener('keydown', placeEscHandler);
    },
    cancelPlaceOnMap() {
      this.placingMode = false;
      if (map) map.getCanvas().style.cursor = '';
      if (placeClickHandler) {
        map?.off('click', placeClickHandler);
        placeClickHandler = undefined;
      }
      if (placeEscHandler) {
        window.removeEventListener('keydown', placeEscHandler);
        placeEscHandler = undefined;
      }
    },

    /* ---- Known LoRa nodes on the map ---- */
    async toggleNodes(on: boolean) {
      this.showNodes = on;
      if (!map) return;
      if (!on) {
        removeNodes(map);
        return;
      }
      this.nodesLoading = true;
      let nodes: LoraNode[];
      try {
        const res = await fetch(NODES_URL, { signal: AbortSignal.timeout(15000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        nodes = parseNodes(await res.json());
      } catch (error) {
        console.error('Node list failed:', error);
        this.showNodes = false;
        this.showNotice('The list of known LoRa nodes could not be loaded. Try again later.');
        return;
      } finally {
        this.nodesLoading = false;
      }
      if (!this.showNodes || !map) return;
      if (!nodes.length) this.showNotice('No known LoRa nodes yet. Try again later.');
      const draw = () => {
        if (map && this.showNodes) drawNodes(map, nodes);
      };
      try {
        draw();
      } catch {
        map.once('idle', draw);
      }
    },
    async testLinkToNode(call: string, lat: number, lon: number) {
      if (this.needSite()) return;
      this.cancelPlaceTarget();
      this.clearRelay();
      this.linkTarget = { lat, lon };
      this.drawLink();
      await this.computeLink();
      const a = this.linkAnalysis;
      if (this.linkState === 'done' && a && this.linkTarget?.lat === lat)
        this.showNotice(
          `${call}: ${a.marginDb >= 0 ? '+' : ''}${a.marginDb.toFixed(0)} dB margin, line of sight ${a.losClear ? 'clear' : 'blocked'}. Details under Point-to-point link.`,
        );
      else if (this.linkState === 'error') this.showNotice(this.linkError);
    },

    /* ---- Repeater finder: one or two repeaters between two stations ---- */
    async findRelayPathToNode(lat: number, lon: number) {
      if (this.needSite()) return;
      this.cancelPlaceTarget();
      linkAbort?.abort();
      this.linkState = 'idle';
      this.linkTarget = { lat, lon };
      this.linkAnalysis = null; // it belonged to the old target
      this.drawLink();
      await this.findRelayPath();
    },
    async findRelayPath() {
      if (this.needSite()) return;
      this.clearRelay();
      const fail = (text: string) => {
        this.relayError = text;
        this.relayState = 'error';
        this.showNotice(text);
      };
      if (!this.linkTarget) return fail('Pick the other end first: tap Pick the other end on map, or tap a known node.');
      if (this.simulationState === 'running') return fail('A simulation is running. Wait for it to finish, then try again.');
      const problem = checkParams(this.splatParams);
      if (problem) return fail(problem);
      for (const [h, label] of [[this.farHeight, 'Other end height'], [this.relayHeight, 'Repeater height']] as const)
        if (!(Number(h) >= 1 && Number(h) <= 1000)) return fail(`${label} must be between 1 and 1000 m.`);

      const site = cloneObject(this.splatParams);
      const a: Place = { lat: Number(site.transmitter.tx_lat), lon: Number(site.transmitter.tx_lon) };
      const b: Place = { ...this.linkTarget };
      const tooFar = pathProblem(haversineKm(a.lat, a.lon, b.lat, b.lon));
      if (tooFar) return fail(tooFar);

      relayAbort = new AbortController();
      const signal = relayAbort.signal;
      const relayHeight = Number(this.relayHeight);
      const farHeight = Number(this.farHeight);
      this.relayState = 'running';
      this.relayStep = 'Starting';
      const place = (w: 'a' | 'b' | Place) => (w === 'a' ? a : w === 'b' ? b : w);
      const height = (w: 'a' | 'b' | Place) => (w === 'a' ? Number(site.transmitter.tx_height) : w === 'b' ? farHeight : relayHeight);
      /** Fixed station to fixed station: the site's power and antenna at both ends. */
      const engineParams = (from: 'a' | 'b' | Place, rxHeight: number, radiusKm: number) => {
        const p = cloneObject(site);
        const at = place(from);
        p.transmitter.tx_lat = at.lat;
        p.transmitter.tx_lon = at.lon;
        p.transmitter.tx_height = height(from);
        p.receiver.rx_height = rxHeight;
        p.receiver.rx_gain = p.transmitter.tx_gain;
        const request = buildCoverageRequest(p);
        request.radius = radiusKm * 1000;
        request.high_resolution = false;
        return toEngineParams(request);
      };
      const sensitivity = Number(site.receiver.rx_sensitivity);
      const pages = new Map<string, Int16Array | null>();
      const service = getTerrain();
      const watched = {
        getPage: async (...args: Parameters<TerrainService['getPage']>) => {
          const page = await service.getPage(...args);
          pages.set(pageKeyOf(args[0]), page);
          return page;
        },
      };
      try {
        const eng = await getEngine();
        const plan = await findRelays(a, b, relayHeight, {
          ground: groundLookup(pages),
          onStep: (text) => {
            if (!signal.aborted) this.relayStep = text;
          },
          cover: async (from, radiusKm) => {
            const base = from === 'a' ? 'your site' : 'the other end';
            const result = await eng.run(engineParams(from, relayHeight, radiusKm), {
              terrain: watched,
              signal,
              onProgress: (p) => {
                if (!signal.aborted)
                  this.relayStep = p.phase === 'terrain' ? `Downloading terrain (${p.completed}/${p.total} tiles)` : `Predicting what ${base} reaches (${Math.round(p.fraction * 100)}%)`;
              },
            });
            for (let i = 0; i < result.dbm.length; i++) result.dbm[i] -= sensitivity;
            return result;
          },
          hop: async (from, to) => {
            await new Promise((r) => setTimeout(r)); // let the page breathe between links
            signal.throwIfAborted();
            const p = place(from);
            const q = place(to);
            const rx = height(to);
            const link = await eng.runLink(
              engineParams(from, rx, haversineKm(p.lat, p.lon, q.lat, q.lon) * 1.2 + 2),
              { lat: q.lat, lon: q.lon, altFeet: rx / METERS_PER_FOOT },
              { terrain: watched, signal },
            );
            return link.dbm - sensitivity;
          },
        });
        if (signal.aborted) return;
        this.relayPlan = markRaw(plan);
        this.relayPick = 0;
        this.relayState = 'done';
        this.drawRelay(a, b);
      } catch (error) {
        if (signal.aborted || (error instanceof DOMException && error.name === 'AbortError')) return;
        console.error('Repeater finder failed:', error);
        fail(friendlyError(error));
      }
    },
    drawRelay(a: Place, b: Place) {
      const plan = this.relayPlan;
      if (!map || !plan) return;
      const draw = () => {
        if (map && this.relayPlan === plan) drawRelays(map, a, b, plan, plan.paths[this.relayPick]);
      };
      try {
        draw();
      } catch {
        map.once('idle', draw);
      }
      const stops = [a, b, ...plan.paths.flatMap((p) => p.relays)];
      const lats = stops.map((s) => s.lat);
      const lons = stops.map((s) => s.lon);
      const wide = window.matchMedia('(min-width: 1024px)').matches;
      map.fitBounds(
        [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]],
        { padding: wide ? { top: 100, bottom: 60, left: 80, right: 440 } : { top: 150, bottom: 320, left: 40, right: 40 }, duration: 900 },
      );
    },
    nextRelayPath() {
      const plan = this.relayPlan;
      if (!plan?.paths.length || !this.linkTarget) return;
      this.relayPick = (this.relayPick + 1) % plan.paths.length;
      const t = this.splatParams.transmitter;
      this.drawRelay({ lat: Number(t.tx_lat), lon: Number(t.tx_lon) }, this.linkTarget);
    },
    clearRelay() {
      relayAbort?.abort();
      relayAbort = undefined;
      this.relayState = 'idle';
      this.relayPlan = null;
      this.relayPick = 0;
      this.relayError = '';
      if (map) clearRelays(map);
    },

    /* ---- Point-to-point link mode (#14) ---- */
    /** Arm click-to-place for the link target (crosshair + Esc to cancel). */
    beginPlaceTarget() {
      if (!map) return;
      if (this.linkState === 'placing') {
        this.cancelPlaceTarget();
        return;
      }
      if (this.needSite()) return;
      this.cancelPlaceOnMap(); // never arm both at once
      this.linkState = 'placing';
      map.getCanvas().style.cursor = 'crosshair';
      linkClickHandler = (e: maplibregl.MapMouseEvent) => {
        const lon = wrapLon(e.lngLat.lng);
        this.cancelPlaceTarget();
        this.setLinkTarget(Number(e.lngLat.lat.toFixed(6)), Number(lon.toFixed(6)));
      };
      map.on('click', linkClickHandler);
      linkEscHandler = (ev: KeyboardEvent) => {
        if (ev.key === 'Escape') this.cancelPlaceTarget();
      };
      window.addEventListener('keydown', linkEscHandler);
    },
    cancelPlaceTarget() {
      if (this.linkState === 'placing')
        this.linkState = this.linkAnalysis ? 'done' : 'idle';
      if (map) map.getCanvas().style.cursor = '';
      if (linkClickHandler) {
        map?.off('click', linkClickHandler);
        linkClickHandler = undefined;
      }
      if (linkEscHandler) {
        window.removeEventListener('keydown', linkEscHandler);
        linkEscHandler = undefined;
      }
    },
    /** Set or move the link target, then (re)compute the link. */
    setLinkTarget(lat: number, lon: number) {
      this.clearRelay();
      this.linkTarget = { lat, lon };
      this.drawLink();
      void this.computeLink();
    },
    async computeLink() {
      if (!this.linkTarget) return;
      linkAbort?.abort();
      linkAbort = new AbortController();
      const signal = linkAbort.signal;
      this.linkError = checkParams(this.splatParams) ?? '';
      if (this.linkError) {
        this.linkState = 'error';
        return;
      }
      this.linkState = 'computing';
      try {
        const request = buildCoverageRequest(this.splatParams);
        // The engine region is a disk around the TX; widen the radius so it
        // reaches the target (plus margin), capped at the terrain-data limit.
        const distKm = haversineKm(request.lat, request.lon, this.linkTarget.lat, this.linkTarget.lon);
        request.radius = Math.min(MAX_RADIUS_METERS, (distKm * 1.2 + 2) * 1000);
        request.high_resolution = false; // a single path doesn't need HD pages
        const params = toEngineParams(request);
        const target = {
          lat: this.linkTarget.lat,
          lon: this.linkTarget.lon,
          altFeet: this.splatParams.receiver.rx_height / METERS_PER_FOOT,
        };
        const link = await (await getEngine()).runLink(params, target, { terrain: getTerrain(), signal });
        if (signal.aborted) return;
        this.linkAzimuthDeg = link.azimuthDeg;
        this.linkAnalysis = analyzeLink({
          profile: link.profile,
          txHeightM: this.splatParams.transmitter.tx_height,
          rxHeightM: this.splatParams.receiver.rx_height,
          frequencyMhz: this.splatParams.transmitter.tx_freq,
          dbm: link.dbm,
          rxGainDbi: 0, // already folded into the engine power (buildCoverageRequest)
          rxSensitivityDbm: this.splatParams.receiver.rx_sensitivity,
        });
        this.linkState = 'done';
        this.drawLink(); // recolor the line by viability
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        this.linkError = friendlyError(error);
        this.linkState = 'error';
      }
    },
    clearLink() {
      this.clearRelay();
      linkAbort?.abort();
      this.cancelPlaceTarget();
      this.linkTarget = null;
      this.linkAnalysis = null;
      this.linkState = 'idle';
      this.linkError = '';
      targetMarker?.remove();
      targetMarker = undefined;
      if (map?.getLayer(LINK_LINE_ID)) map.removeLayer(LINK_LINE_ID);
      if (map?.getSource(LINK_LINE_ID)) map.removeSource(LINK_LINE_ID);
    },
    /** Draw or update the target marker and the TX->target line. */
    drawLink() {
      if (!map || !this.linkTarget) return;
      const tx = this.splatParams.transmitter;
      const tgt = this.linkTarget;
      if (targetMarker) {
        targetMarker.setLngLat([tgt.lon, tgt.lat]);
      } else {
        targetMarker = new maplibregl.Marker({ element: targetPinElement(), anchor: 'bottom', draggable: true })
          .setLngLat([tgt.lon, tgt.lat])
          .addTo(map);
        targetMarker.on('dragend', () => {
          const ll = targetMarker!.getLngLat();
          this.setLinkTarget(Number(ll.lat.toFixed(6)), Number(wrapLon(ll.lng).toFixed(6)));
        });
      }
      const a = this.linkAnalysis;
      const color = !a
        ? '#9aa0aa'
        : a.marginDb >= 0 && a.fresnelClear
          ? '#67ea94'
          : a.marginDb >= 0
            ? '#f5c518'
            : '#ff5c5c';
      const geojson = {
        type: 'Feature' as const,
        geometry: {
          type: 'LineString' as const,
          coordinates: [
            [tx.tx_lon, tx.tx_lat],
            [tgt.lon, tgt.lat],
          ],
        },
        properties: {},
      };
      const draw = () => {
        if (!map) return;
        const src = map.getSource(LINK_LINE_ID) as maplibregl.GeoJSONSource | undefined;
        if (src) {
          src.setData(geojson);
          map.setPaintProperty(LINK_LINE_ID, 'line-color', color);
        } else {
          map.addSource(LINK_LINE_ID, { type: 'geojson', data: geojson });
          map.addLayer({
            id: LINK_LINE_ID,
            type: 'line',
            source: LINK_LINE_ID,
            layout: { 'line-cap': 'round' },
            paint: { 'line-color': color, 'line-width': 2.5, 'line-dasharray': [2, 1.5] },
          });
        }
      };
      // addSource/addLayer succeed once the style spec is parsed (even while
      // tiles stream and isStyleLoaded() is false); only the brief initial
      // load / a basemap switch can throw, so try now and retry on idle.
      try {
        draw();
      } catch {
        map.once('idle', () => {
          try {
            draw();
          } catch {
            /* ignore */
          }
        });
      }
    },

    /* ---- Find highpoint (#39) ---- */
    /** Move the transmitter to the highest terrain within radiusKm of it. */
    async findHighpoint(radiusKm = 1) {
      if (this.highpointBusy || this.needSite()) return;
      this.highpointBusy = true;
      this.highpointMessage = '';
      const ac = new AbortController();
      try {
        const request = buildCoverageRequest(this.splatParams);
        const r = Math.max(0.2, Math.min(10, radiusKm));
        request.radius = r * 1000; // search disk = engine region
        request.high_resolution = false;
        const params = toEngineParams(request);
        const hp = await (await getEngine()).findHighpoint(params, r, {
          terrain: getTerrain(),
          signal: ac.signal,
        });
        const movedM = haversineKm(request.lat, request.lon, hp.lat, hp.lon) * 1000;
        if (movedM < 5) {
          this.highpointMessage = `Already at the local high point (${Math.round(hp.elevationM)} m).`;
        } else {
          this.setTxCoords(Number(hp.lat.toFixed(6)), Number(hp.lon.toFixed(6)));
          this.setDraftMarker(hp.lat, hp.lon);
          map?.flyTo({ center: [hp.lon, hp.lat] });
          this.highpointMessage = `Moved ${Math.round(movedM)} m to a ${Math.round(hp.elevationM)} m high point.`;
        }
      } catch (error) {
        this.highpointMessage = friendlyError(error);
      } finally {
        this.highpointBusy = false;
      }
    },

    /* ---- Shareable permalink (#9) ---- */
    /** Copy a link encoding the current parameters to the clipboard. */
    async copyShareLink() {
      const url = buildShareUrl(this.splatParams);
      try {
        await navigator.clipboard.writeText(url);
        this.shareCopied = true;
        this.showNotice('Link copied. It includes the exact location of the site.');
        setTimeout(() => {
          this.shareCopied = false;
        }, 2000);
      } catch {
        // Clipboard unavailable (e.g. insecure context): show the URL instead.
        window.prompt('Copy this link:', url);
      }
      return url;
    },
    /** If the page opened from a shared link, persist those params and drop the
     * hash so later edits aren't overridden by the link on the next reload. */
    consumeSharedLink() {
      if (decodeSharedHash() || decodeSharedQuery()) {
        saveParams(this.splatParams);
        clearSharedHash();
        clearSharedQuery();
      }
    },

    /* ---- Measure / ruler tool (#15) ---- */
    toggleMeasure() {
      if (this.measureMode) {
        this.endMeasure();
        return;
      }
      this.cancelPlaceOnMap();
      this.cancelPlaceTarget();
      this.measureMode = true;
      this.measureResult = null;
      measureA = null;
      measureControl?.setActive(true);
      if (map) map.getCanvas().style.cursor = 'crosshair';
      measureClickHandler = (e: maplibregl.MapMouseEvent) => {
        const lat = e.lngLat.lat;
        const lon = wrapLon(e.lngLat.lng);
        if (!measureA) {
          measureA = { lat, lon };
          this.measureResult = null;
          this.drawMeasure(measureA, null);
        } else {
          const b = { lat, lon };
          this.measureResult = {
            distanceKm: haversineKm(measureA.lat, measureA.lon, b.lat, b.lon),
            bearingDeg: bearingDeg(measureA.lat, measureA.lon, b.lat, b.lon),
          };
          this.drawMeasure(measureA, b);
          measureA = null; // next click starts a new measurement
        }
      };
      map?.on('click', measureClickHandler);
      measureEscHandler = (ev: KeyboardEvent) => {
        if (ev.key === 'Escape') this.endMeasure();
      };
      window.addEventListener('keydown', measureEscHandler);
    },
    endMeasure() {
      this.measureMode = false;
      this.measureResult = null;
      measureA = null;
      measureControl?.setActive(false);
      if (map) map.getCanvas().style.cursor = '';
      if (measureClickHandler) {
        map?.off('click', measureClickHandler);
        measureClickHandler = undefined;
      }
      if (measureEscHandler) {
        window.removeEventListener('keydown', measureEscHandler);
        measureEscHandler = undefined;
      }
      if (map?.getLayer(`${MEASURE_SRC}-line`)) map.removeLayer(`${MEASURE_SRC}-line`);
      if (map?.getLayer(`${MEASURE_SRC}-pts`)) map.removeLayer(`${MEASURE_SRC}-pts`);
      if (map?.getSource(MEASURE_SRC)) map.removeSource(MEASURE_SRC);
    },
    drawMeasure(a: { lat: number; lon: number } | null, b: { lat: number; lon: number } | null) {
      if (!map) return;
      const features: GeoJSON.Feature[] = [];
      if (a) features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [a.lon, a.lat] }, properties: {} });
      if (b) features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [b.lon, b.lat] }, properties: {} });
      if (a && b)
        features.push({
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: [[a.lon, a.lat], [b.lon, b.lat]] },
          properties: {},
        });
      const fc: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features };
      const draw = () => {
        if (!map) return;
        const src = map.getSource(MEASURE_SRC) as maplibregl.GeoJSONSource | undefined;
        if (src) {
          src.setData(fc);
          return;
        }
        map.addSource(MEASURE_SRC, { type: 'geojson', data: fc });
        map.addLayer({
          id: `${MEASURE_SRC}-line`,
          type: 'line',
          source: MEASURE_SRC,
          filter: ['==', ['geometry-type'], 'LineString'],
          layout: { 'line-cap': 'round' },
          paint: { 'line-color': '#67ea94', 'line-width': 2.5, 'line-dasharray': [2, 1.5] },
        });
        map.addLayer({
          id: `${MEASURE_SRC}-pts`,
          type: 'circle',
          source: MEASURE_SRC,
          filter: ['==', ['geometry-type'], 'Point'],
          paint: {
            'circle-radius': 4,
            'circle-color': '#67ea94',
            'circle-stroke-color': '#0f1017',
            'circle-stroke-width': 2,
          },
        });
      };
      // addSource/addLayer succeed once the style spec is parsed (even while
      // tiles stream and isStyleLoaded() is false); only the brief initial
      // load / a basemap switch can throw, so try now and retry on idle.
      try {
        draw();
      } catch {
        map.once('idle', () => {
          try {
            draw();
          } catch {
            /* ignore */
          }
        });
      }
    },

    removeSite(index: number) {
      const [removed] = this.localSites.splice(index, 1)
      if (removed) {
        siteMarkers.get(removed.id)?.remove();
        siteMarkers.delete(removed.id);
        if (map) this.removeOverlay(removed.id);
        void dropSites([removed.id]);
        if (this.combinedView) this.syncOverlays();
      }
    },
    removeAllSites() {
      while (this.localSites.length) this.removeSite(this.localSites.length - 1);
      this.lastResult = null;
    },
    /** Show/hide one site's overlay + marker (#61). */
    toggleSiteVisibility(index: number) {
      const site = this.localSites[index];
      if (!site) return;
      site.visible = !site.visible;
      const el = siteMarkers.get(site.id)?.getElement();
      if (el) el.style.display = site.visible ? '' : 'none';
      this.syncOverlays();
      void this.keep(site);
    },
    /** Remove every layer/source for one site's overlay (either style). */
    removeOverlay(siteId: string) {
      if (!map) return;
      const id = `coverage-${siteId}`;
      for (const layerId of [`${id}-line`, id]) {
        if (map.getLayer(layerId)) map.removeLayer(layerId);
      }
      if (map.getSource(id)) map.removeSource(id);
    },
    /** Remove the overlap picture from the map. */
    removeCombined() {
      if (!map) return;
      for (const id of combinedLayers) {
        if (map.getLayer(id)) map.removeLayer(id);
        if (map.getSource(id)) map.removeSource(id);
      }
      combinedLayers = [];
    },
    /** Turn the overlap view on or off. */
    setCombinedView(on: boolean) {
      this.combinedView = on;
      this.syncOverlays();
    },
    /** Switch all overlays between the raster heatmap and vector contours. */
    setOverlayStyle(style: 'heatmap' | 'contours') {
      if (this.overlayStyle === style) return;
      this.overlayStyle = style;
      this.syncOverlays();
    },
    /** Live-apply the Display panel to every existing overlay without
     * recomputing (#1). The engine output is cached per site, so re-coloring
     * (and re-thresholding/opacity) is a pure re-render — instant even after a
     * slow HD run. Mirrors the panel onto each site so the list swatches and
     * the on-map legend stay in sync. */
    applyDisplayLive() {
      const d = this.splatParams.display;
      for (const site of this.localSites) Object.assign(site.params.display, d);
      this.syncOverlays();
    },
    /** (Re-)adds every site's overlay in the current style; safe after
     * style switches and idempotent. */
    syncOverlays() {
      if (!map) return;
      // addSource/addLayer throw if the style is mid-load (initial load, or
      // a basemap switch still settling). Defer until the map is idle.
      if (!map.isStyleLoaded()) {
        map.once('idle', () => this.syncOverlays());
        return;
      }
      this.removeCombined();
      const shown = this.localSites.filter((s) => s.visible !== false);
      if (this.combinedView && shown.length >= 2) {
        // One picture for all visible sites: how many reach each spot.
        for (const site of this.localSites) this.removeOverlay(site.id);
        const key = shown.map((s) => `${s.id}@${s.params.receiver.rx_sensitivity}`).join('|');
        if (combinedCache?.key !== key) {
          const inputs = shown.map((s) => ({ result: s.result, thresholdDbm: Number(s.params.receiver.rx_sensitivity) }));
          const grids = groupTouching(inputs)
            .map((group) => combineCoverage(group))
            .filter((g): g is CombinedCoverage => g !== null);
          combinedCache = { key, grids, stats: sumStats(grids.map(combinedStats)) };
        }
        const { grids, stats } = combinedCache;
        const transparency = shown[shown.length - 1].params.display.overlay_transparency;
        grids.forEach((grid, i) => {
          const id = `${COMBINED_ID}-${i}`;
          const image = combinedImage(grid, transparency);
          combinedLayers.push(id);
          map!.addSource(id, { type: 'image', url: image.url, coordinates: image.coordinates });
          map!.addLayer({ id, type: 'raster', source: id, paint: { 'raster-opacity': 1, 'raster-resampling': 'nearest' } });
        });
        this.combinedInfo = { ...stats, sites: shown.length };
        return;
      }
      this.combinedInfo = null;
      this.localSites.forEach((site: Site) => {
        const id = `coverage-${site.id}`;
        this.removeOverlay(site.id);
        if (site.visible === false) return; // hidden via the site-list toggle
        const opacity = 1 - site.params.display.overlay_transparency / 100;

        if (this.overlayStyle === 'contours') {
          const geojson = coverageContours(site.result, {
            colorScale: site.params.display.color_scale,
            minDbm: site.params.display.min_dbm,
            maxDbm: site.params.display.max_dbm,
            sensitivityDbm: site.params.receiver.rx_sensitivity,
          });
          map!.addSource(id, { type: 'geojson', data: geojson });
          // Features are ordered weakest→strongest, so the stronger bands
          // paint on top and the visible color is the highest level reached.
          map!.addLayer({
            id,
            type: 'fill',
            source: id,
            paint: { 'fill-color': ['get', 'color'], 'fill-opacity': opacity },
          });
          map!.addLayer({
            id: `${id}-line`,
            type: 'line',
            source: id,
            paint: { 'line-color': ['get', 'color'], 'line-width': 0.6, 'line-opacity': Math.min(1, opacity + 0.25) },
          });
        } else {
          const image = coverageImage(
            site.result,
            site.params.display,
            site.params.receiver.rx_sensitivity
          );
          map!.addSource(id, {
            type: 'image',
            url: image.url,
            coordinates: image.coordinates,
          });
          map!.addLayer({
            id,
            type: 'raster',
            source: id,
            paint: { 'raster-opacity': 1, 'raster-resampling': 'nearest' },
          });
        }
      });
    },
    initMap() {
      this.siteChosen = initialSiteChosen(this.splatParams);
      try {
        map = new maplibregl.Map({
        container: 'map',
        // Start from an empty style and add the basemap in place (see
        // src/map/styles.ts for why setStyle-based switching is avoided).
        style: emptyStyle(),
        center: this.siteChosen
          ? [this.splatParams.transmitter.tx_lon, this.splatParams.transmitter.tx_lat]
          : [-40, 35],
        zoom: this.siteChosen ? 9 : 1.5,
        // Needed so the export control can read the WebGL canvas.
        canvasContextAttributes: { preserveDrawingBuffer: true },
        // Default attribution disabled; added explicitly below at bottom-left
        // (the right sidebar would otherwise cover a bottom-right control).
        attributionControl: false,
        });
      } catch (err) {
        console.error('Map failed to start:', err);
        this.mapError =
          'The map cannot be drawn because this browser has no working 3D graphics (WebGL). Turn on hardware acceleration in the browser settings, or try another browser or device.';
        return;
      }

      map.addControl(
        new SearchControl((lat, lon, label) => {
          // Picking a search result drops the site pin there too.
          if (this.simulationState === 'running') return;
          if (this.placingMode) this.cancelPlaceOnMap();
          this.setTxCoords(Number(lat.toFixed(6)), Number(lon.toFixed(6)));
          this.setDraftMarker(lat, lon);
          this.suggestName(label);
        }),
        'top-left'
      );
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-left');
      map.addControl(new maplibregl.ScaleControl({ maxWidth: 40, unit: navigator.language === 'en-US' ? 'imperial' : 'metric' }), 'bottom-left');
      map.addControl(
        (() => {
          const geo = new maplibregl.GeolocateControl({
            positionOptions: { enableHighAccuracy: true },
            showUserLocation: true,
          });
          // "Use my location" also drops the site pin there.
          geo.on('geolocate', (pos: GeolocationPosition) => {
            if (this.simulationState === 'running') return;
            const { latitude, longitude } = pos.coords;
            this.setTxCoords(Number(latitude.toFixed(6)), Number(longitude.toFixed(6)));
            this.setDraftMarker(latitude, longitude);
            this.suggestName();
          });
          geo.on('error', () =>
            this.showNotice('Your location is not available. Allow location for this site in your browser, or search for a place instead.')
          );
          return geo;
        })(),
        'bottom-left'
      );
      map.addControl(new ExportControl(), 'bottom-left');
      measureControl = new MeasureControl(() => this.toggleMeasure());
      map.addControl(measureControl, 'bottom-left');
      map.addControl(
        new BasemapControl(Object.keys(BASEMAPS), DEFAULT_BASEMAP, (name) => {
          // Swap the basemap raster source/layers in place (keeps overlays,
          // markers, and the GL context intact).
          if (map) void this.loadBasemap(name);
        }),
        'bottom-left'
      );
      // Compact (collapsed to an "i" that expands on click), bottom-left so the
      // right-hand drawer never covers it. Basemap credits come from the tile
      // source; the terrain and license credits are added here.
      const attribution = new maplibregl.AttributionControl({
          compact: true,
          customAttribution:
            'Terrain: SRTM courtesy of the U.S. Geological Survey, via AWS Open Data · ' +
            '<a href="https://github.com/charlessomogyi-eng/loraaprs-rfplanner">Source (GPL-3.0)</a>',
      });
      map.addControl(attribution, 'bottom-left');
      // MapLibre opens the compact control on first load and only folds it up
      // after the first map move. Start folded so the credits show as the "i"
      // (still one tap away) instead of a banner across a phone screen.
      attribution._container?.classList.remove('maplibregl-compact-show');

      // Apply the default basemap and (re-)add overlays once the empty
      // style is ready.
      map.on('load', () => {
        if (!map) return;
        void this.loadBasemap(DEFAULT_BASEMAP);
        // Get the engine now, while the page and its files are the same version.
        setTimeout(() => {
          void getEngine()
            .then((e) => e.warmUp())
            .catch(() => {
              engine = undefined;
            });
        }, 1500);
        this.syncOverlays();
        // App hand-off (#cfg/?run=1): compute coverage once the map is ready, so
        // the resulting overlay and site marker have somewhere to attach.
        void this.restoreSites().finally(() => {
          if (!this.autoRun) return;
          this.autoRun = false;
          void this.runSimulation();
        });
      });

      // Tap a contour band to read its signal level (vector-only). Querying
      // the live coverage fill layers each click keeps it correct as sites
      // are added/removed; ignored while placing a transmitter.
      map.on('click', (e: maplibregl.MapMouseEvent) => {
        if (!map || this.placingMode || this.measureMode || this.linkState === 'placing') return;
        const node = nodeAt(map, e.point);
        if (!node) return;
        const { call, type, last, lat, lon } = node;
        const popup = new maplibregl.Popup({ closeButton: true, offset: 10 });
        popup
          .setLngLat([lon, lat])
          .setDOMContent(
            popupElement(call, type, last, () => {
              popup.remove();
              void this.testLinkToNode(call, lat, lon);
            }, () => {
              popup.remove();
              void this.findRelayPathToNode(lat, lon);
            }),
          )
          .addTo(map);
      });

      map.on('click', (e: maplibregl.MapMouseEvent) => {
        if (!map || this.placingMode || this.measureMode || this.overlayStyle !== 'contours') return;
        if (nodeAt(map, e.point)) return;
        const layerIds = this.localSites
          .map((s) => `coverage-${s.id}`)
          .filter((id) => map!.getLayer(id));
        if (layerIds.length === 0) return;
        const hits = map.queryRenderedFeatures(e.point, { layers: layerIds });
        if (hits.length === 0) return;
        const strongest = hits.reduce((a, b) =>
          ((b.properties?.dbm ?? -999) > (a.properties?.dbm ?? -999) ? b : a)
        );
        // LoRa APRS change: also show the margin above that site's sensitivity.
        const site = this.localSites.find((s) => `coverage-${s.id}` === strongest.layer.id);
        const dbm = Number(strongest.properties?.dbm);
        const marginRow =
          site && Number.isFinite(dbm)
            ? `<div class="mt-popup-row"><span>Margin</span><span>≥ ${Math.round(dbm - Number(site.params.receiver.rx_sensitivity))} dB</span></div>`
            : '';
        new maplibregl.Popup({ closeButton: false })
          .setLngLat(e.lngLat)
          .setHTML(
            `<div class="mt-popup"><div class="mt-popup-row"><span>Signal</span>` +
            `<span>${strongest.properties?.label ?? ''}</span></div>${marginRow}</div>`
          )
          .addTo(map);
      });
      map.on('mousemove', (e: maplibregl.MapMouseEvent) => {
        // Leave the cursor alone while placing (crosshair) or in heatmap mode.
        if (!map || this.placingMode || this.measureMode || this.overlayStyle !== 'contours') return;
        const layerIds = this.localSites
          .map((s) => `coverage-${s.id}`)
          .filter((id) => map!.getLayer(id));
        if (layerIds.length === 0) return;
        const over = map.queryRenderedFeatures(e.point, { layers: layerIds }).length > 0;
        map.getCanvas().style.cursor = over ? 'pointer' : '';
      });

      // The map can construct before the page has its final layout
      // (embedded webviews size the window late), leaving the GL canvas at
      // its pre-layout size. Track the container explicitly and fall back
      // to window resize for environments where ResizeObserver is quiet.
      const container = document.getElementById('map');
      if (container && typeof ResizeObserver !== 'undefined') {
        new ResizeObserver(() => map?.resize()).observe(container);
      }
      window.addEventListener('resize', () => map?.resize());
      map.once('load', () => map?.resize());

      if (this.siteChosen) {
        this.setDraftMarker(
          this.splatParams.transmitter.tx_lat,
          this.splatParams.transmitter.tx_lon
        );
      }
      // Site markers survive in-session navigation.
      for (const marker of siteMarkers.values()) marker.addTo(map);
    },
    /** Show a basemap; when the free tile service fails, say so and retry once. */
    async loadBasemap(name: string, retry = true) {
      if (!map || (await applyBasemap(map, name))) return;
      this.showNotice('The background map did not load. Coverage still works without it.');
      if (retry) setTimeout(() => void this.loadBasemap(name, false), 10000);
    },
    /** Frame the covered area, clear of the header, search box and panel. */
    fitCoverage(lat: number, lon: number, rangeKm: number) {
      if (!map) return;
      const r = Math.max(rangeKm * 1.08, 2);
      const dLat = r / 111.32;
      const dLon = dLat / Math.max(0.1, Math.cos((lat * Math.PI) / 180));
      const wide = window.matchMedia('(min-width: 1024px)').matches;
      map.fitBounds(
        [[lon - dLon, lat - dLat], [lon + dLon, lat + dLat]],
        { padding: wide ? { top: 80, bottom: 40, left: 70, right: 420 } : { top: 125, bottom: 300, left: 20, right: 20 }, duration: 900 }
      );
    },
    focusSite(index: number) {
      const site = this.localSites[index];
      if (!site || !map) return;
      const { tx_lat, tx_lon } = site.params.transmitter;
      map.flyTo({ center: [tx_lon, tx_lat], zoom: Math.max(map.getZoom(), 9) });
      const marker = siteMarkers.get(site.id);
      if (marker && !marker.getPopup()?.isOpen()) marker.togglePopup();
    },
    cancelSimulation() {
      abortController?.abort();
    },

    /* ---- Sites that stay for the next visit, and the sites file ---- */
    async keep(site: Site) {
      this.sitesKept = await keepSite(site);
    },
    addSiteMarker(site: Site) {
      if (!map) return;
      const { tx_lat, tx_lon } = site.params.transmitter;
      const popup = new maplibregl.Popup({ closeButton: true, offset: 46 }).setDOMContent(buildSitePopup(site));
      const element = sitePinElement();
      const marker = new maplibregl.Marker({ element, anchor: 'bottom' }).setLngLat([tx_lon, tx_lat]).setPopup(popup).addTo(map);
      if (!site.visible) element.style.display = 'none';
      siteMarkers.set(site.id, marker);
    },
    /** Put the sites from the last visit back on the map. */
    async restoreSites() {
      const kept = (await keptSites()).filter((k) => !this.localSites.some((s) => s.id === k.id));
      if (!kept.length) return;
      for (const site of kept) {
        Object.assign(site.params.display, this.splatParams.display); // one color scale for all
        this.addSiteMarker(site);
      }
      this.localSites.unshift(...kept);
      // The pin of the last run became that site's own pin.
      const t = this.splatParams.transmitter;
      if (kept.some((s) => s.visible && s.params.transmitter.tx_lat === t.tx_lat && s.params.transmitter.tx_lon === t.tx_lon))
        this.clearDraftMarker();
      // That site has its name; the next place picked gets its own.
      if (kept.some((s) => s.params.transmitter.name === t.name)) autoName = t.name;
      this.syncOverlays();
      if (!this.autoRun) this.fitAllSites();
    },
    /** Copy a site's settings into the form, in place (panels hold references to it). */
    setParams(p: SplatParams) {
      for (const k of Object.keys(p) as (keyof SplatParams)[]) Object.assign(this.splatParams[k], p[k]);
    },
    saveSitesFile() {
      const text = sitesFileText(this.localSites.map((s) => s.params));
      download('loraaprs-sites.json', new Blob([text], { type: 'application/json' }));
      this.showNotice('Saved to your downloads. The file includes the exact location of each site.');
    },
    async openSitesFile(file: File) {
      const defaults = { ...defaultParams(), display: cloneObject(this.splatParams.display) };
      const parsed = parseSitesFile(file.size < 1_000_000 ? await file.text() : '', defaults);
      if ('error' in parsed) this.showNotice(parsed.error);
      else await this.plotSites(parsed.sites, parsed.skipped);
    },
    /** Run each site in turn, then frame them all. Sites already on the
     * map with the same settings are not plotted twice. */
    async plotSites(list: SplatParams[], skipped: number) {
      if (this.simulationState === 'running' || this.plotLabel) {
        this.showNotice('A simulation is running. Wait for it to finish, then try again.');
        return;
      }
      const todo = list.filter((p) => !this.localSites.some((s) => settingsKey(s.params) === settingsKey(p)));
      const already = list.length - todo.length;
      if (!todo.length) {
        this.showNotice(list.length === 1 ? 'That site is already on the map.' : 'Those sites are already on the map.');
        return;
      }
      // The form is the person's own work in progress: put it back afterwards.
      // With nothing in it yet, it stays on the last site opened.
      const keep = this.siteChosen ? cloneObject(this.splatParams) : null;
      const hadDraft = this.hasDraft;
      this.siteChosen = true;
      let done = 0;
      try {
        for (const p of todo) {
          this.plotLabel = `Site ${done + 1} of ${todo.length}`;
          this.setParams(p);
          await this.runSimulation();
          if (this.simulationState !== 'completed') break;
          done++;
        }
      } finally {
        this.plotLabel = '';
        if (keep) this.setParams(keep);
        else autoName = this.splatParams.transmitter.name;
        if (keep && hadDraft) this.setDraftMarker(Number(keep.transmitter.tx_lat), Number(keep.transmitter.tx_lon));
      }
      this.fitAllSites();
      const bits = [`Opened ${done} of ${todo.length} site${todo.length === 1 ? '' : 's'}.`];
      if (already) bits.push(`${already} already on the map.`);
      if (skipped) bits.push(`${skipped} in the file could not be used.`);
      this.lastResult = null;
      this.showNotice(bits.join(' '), 9000);
    },
    /** Frame every site that is showing. */
    fitAllSites() {
      if (!map) return;
      const shown = this.localSites.filter((s) => s.visible !== false);
      if (!shown.length) return;
      const wide = window.matchMedia('(min-width: 1024px)').matches;
      const bounds = new maplibregl.LngLatBounds();
      for (const s of shown) {
        bounds.extend([s.result.bounds.west, s.result.bounds.south]);
        bounds.extend([s.result.bounds.east, s.result.bounds.north]);
      }
      map.fitBounds(bounds, {
        padding: wide ? { top: 80, bottom: 40, left: 70, right: 420 } : { top: 125, bottom: 300, left: 20, right: 20 },
        duration: 900,
      });
    },
    async runSimulation() {
      if (this.simulationState === 'running') {
        return;
      }
      if (this.needSite()) return;
      if (this.relayState === 'running') this.clearRelay();
      this.lastResult = null;
      this.errorMessage = checkParams(this.splatParams) ?? '';
      if (this.errorMessage) {
        this.simulationState = 'failed';
        return;
      }
      this.simulationState = 'running';
      this.progress = { phase: 'terrain', completed: 0, total: 1, fraction: 0 };
      abortController = new AbortController();

      try {
        const request = buildCoverageRequest(this.splatParams);
        // Correct meters -> feet conversion for the transmitter height.
        // (The legacy backend passed it through unconverted, so SPLAT!
        // consumed meters as feet; toEngineParams can replicate that with
        // legacyTxHeightAsFeet for comparisons.)
        const params = toEngineParams(request);

        const result = await (await getEngine()).run(params, {
          terrain: getTerrain(),
          signal: abortController.signal,
          onProgress: (p) => {
            this.progress = p;
          },
        });
        console.log(
          `Computed ${result.stats.radials} radials over ${result.stats.pages} pages ` +
            `in ${(result.stats.elapsedMs / 1000).toFixed(1)}s using ${result.stats.workers} workers`
        );

        const cropped = cropToRadius(result, request.lat, request.lon, request.radius);
        const siteParams = cloneObject(this.splatParams);
        // The very same run again (a shared link reopened, say) replaces the old one.
        const again = this.localSites.findIndex((s) => settingsKey(s.params) === settingsKey(siteParams));
        if (again >= 0) this.removeSite(again);
        siteParams.transmitter.name = uniqueName(
          siteParams.transmitter.name,
          this.localSites.map((s) => s.params.transmitter.name)
        );
        const id = crypto.randomUUID();
        const stats = coverageStats(
          cropped,
          request.lat,
          request.lon,
          siteParams.receiver.rx_sensitivity
        );
        const site: Site = { params: siteParams, id, result: cropped, visible: true, stats, savedAt: Date.now() };
        const note = statsNote(stats, request.radius / 1000, result.stats.pagesWithData);
        site.note = note;
        // Same spot, new settings: hide the earlier plot so the two are not
        // painted on top of each other. The list can bring it back.
        const earlier = this.localSites.filter(
          (s) =>
            s.visible &&
            Number(s.params.transmitter.tx_lat) === Number(request.lat) &&
            Number(s.params.transmitter.tx_lon) === Number(request.lon)
        );
        for (const s of earlier) {
          s.visible = false;
          const el = siteMarkers.get(s.id)?.getElement();
          if (el) el.style.display = 'none';
          void this.keep(s);
        }
        this.localSites.push(site);
        if (earlier.length)
          this.showNotice('Your earlier run at this spot is hidden. Turn it back on under Simulated sites to compare.');

        // The draft pin becomes a persistent, labeled site marker.
        this.cancelPlaceOnMap();
        this.clearDraftMarker();
        this.addSiteMarker(site);
        void this.keep(site);

        this.syncOverlays();
        this.simulationState = 'completed';
        this.lastResult = { name: siteParams.transmitter.name, text: statsText(stats), note };
        this.fitCoverage(request.lat, request.lon, stats.maxRangeKm || request.radius / 4000);
        // Headless/native hand-off (Android WebView): push the styled GeoJSON to
        // the injected bridge. No-op in a normal browser.
        postCoverageToBridge(site);
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          console.log('Simulation cancelled');
          this.simulationState = 'idle';
        } else {
          console.error('Simulation error:', error);
          this.errorMessage = friendlyError(error);
          // A crashed worker stays crashed: start the next try with new ones.
          if (!(error instanceof TerrainError)) {
            engine?.dispose();
            engine = undefined;
          }
          this.simulationState = 'failed';
        }
      } finally {
        this.progress = null;
        abortController = undefined;
      }
    }
  }
});

export { useStore }
