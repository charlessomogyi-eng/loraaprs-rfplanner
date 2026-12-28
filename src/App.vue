<template>
  <div>
    <!-- App header -->
    <nav class="fixed inset-x-0 top-0 z-[1100] flex h-[57px] items-center justify-between border-b border-line bg-sunken px-4">
      <a href="https://loraaprs.io/" class="flex items-center gap-2.5 font-bold tracking-[0.01em] text-ink no-underline" title="Back to loraaprs.io">
        <span class="mt-brand-dot" aria-hidden="true"></span>
        <span>LoRa APRS <span class="font-mono text-xs font-medium text-ink-muted">RF Planner</span></span>
      </a>
      <div class="flex items-center gap-2">
        <button
          type="button"
          class="mt-btn mt-btn-ghost mt-btn-sm gap-2"
          title="Report a bug or ask a question"
          aria-label="Report a bug or ask a question"
          @click="bugOpen = true"
        >
          <svg viewBox="0 0 24 24" class="size-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 8v4m0 4h.01" /><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
          </svg>
          <span class="hidden sm:inline">Report bug</span>
        </button>
        <button
          type="button"
          class="mt-btn mt-btn-ghost mt-btn-sm gap-2"
          title="How to use the planner"
          aria-label="How to use the planner"
          @click="howToOpen = true"
        >
          <svg viewBox="0 0 24 24" class="size-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="10" /><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3" /><line x1="12" y1="17" x2="12.01" y2="17" />
          </svg>
          <span class="hidden sm:inline">How to</span>
        </button>
        <button
          type="button"
          class="mt-btn mt-btn-ghost mt-btn-sm gap-2"
          title="Copy a shareable link to this configuration"
          @click="store.copyShareLink()"
        >
          <svg viewBox="0 0 24 24" class="size-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" />
            <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" /><line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
          </svg>
          <span class="hidden sm:inline">{{ store.shareCopied ? 'Copied!' : 'Share' }}</span>
        </button>
        <button
          type="button"
          class="mt-btn mt-btn-ghost mt-btn-sm gap-2"
          :aria-pressed="panelOpen"
          aria-label="Toggle site parameters"
          @click="panelOpen = !panelOpen"
        >
          <svg viewBox="0 0 24 24" class="size-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="4" y1="6" x2="20" y2="6" /><circle cx="9" cy="6" r="2" fill="currentColor" stroke="none" />
            <line x1="4" y1="12" x2="20" y2="12" /><circle cx="15" cy="12" r="2" fill="currentColor" stroke="none" />
            <line x1="4" y1="18" x2="20" y2="18" /><circle cx="7" cy="18" r="2" fill="currentColor" stroke="none" />
          </svg>
          <span class="hidden sm:inline">Parameters</span>
        </button>
      </div>
    </nav>

    <!-- Map fills the viewport; the drawer overlays its right edge. -->
    <div id="map" ref="map"></div>

    <div v-if="store.mapError" class="fixed inset-x-4 top-24 z-[600] mx-auto max-w-md rounded-xl border border-danger bg-danger-bg p-4 text-sm text-on-danger-bg" role="alert">
      {{ store.mapError }}
    </div>
    <div v-if="store.notice" class="mt-notice" role="status">{{ store.notice }}</div>

    <!-- Phones: run from the map and read the result there, because the panel
         covers the map. Larger screens have both side by side. -->
    <div v-if="!panelOpen && !tapping" class="mt-mapbar lg:hidden">
      <div v-if="store.simulationState === 'failed' && store.errorMessage" class="mt-mapcard border-danger" role="alert">
        {{ store.errorMessage }}
      </div>
      <div v-else-if="store.lastResult" class="mt-mapcard" role="status">
        <button type="button" class="float-right -mt-1 -mr-1 grid size-8 place-items-center text-ink-muted" aria-label="Close result" @click="store.lastResult = null">
          <svg viewBox="0 0 24 24" class="size-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg>
        </button>
        <b class="text-ink">{{ store.lastResult.name }}</b><br />{{ store.lastResult.text }}
        <span v-if="store.lastResult.note" class="mt-1 block text-primary">{{ store.lastResult.note }}</span>
      </div>
      <div v-if="store.relayState === 'running'" class="mt-mapcard flex items-center gap-3" role="status">
        <span class="mt-spinner" aria-hidden="true"></span>
        <span class="flex-1">{{ store.relayStep }}</span>
        <button type="button" class="mt-btn mt-btn-ghost mt-btn-sm" @click="store.clearRelay()">Cancel</button>
      </div>
      <div v-else-if="store.relayPlan" class="mt-mapcard" role="status"><RelayResult /></div>
      <div v-if="store.progress" class="mt-mapcard flex items-center gap-3" role="status">
        <span class="mt-spinner" aria-hidden="true"></span>
        <span class="flex-1">{{ progressLabel() }}</span>
        <button type="button" class="mt-btn mt-btn-ghost mt-btn-sm" @click="store.cancelSimulation">Cancel</button>
      </div>
      <div v-else class="flex justify-end gap-2">
        <button type="button" class="mt-btn mt-btn-ghost bg-canvas" @click="panelOpen = true">Settings</button>
        <button v-if="store.hasDraft" type="button" class="mt-btn mt-btn-primary" @click="store.runSimulation">{{ buttonText() }}</button>
      </div>
    </div>

    <MapLegend />

    <!-- How-to box: opens itself on a first visit, and from the header "?" any time. -->
    <HowTo :open="howToOpen" @close="closeHowTo" />
    <BugReport :open="bugOpen" @close="bugOpen = false" />

    <!-- Dim + dismiss on small screens only (desktop keeps the map usable). -->
    <div v-if="panelOpen" class="fixed inset-0 top-[57px] z-[999] bg-black/40 lg:hidden" @click="panelOpen = false"></div>

    <AppDrawer v-model="panelOpen" title="Plan a site">
      <div class="mb-3 rounded-lg border-l-4 border-primary bg-surface-2 px-3 py-2 text-[0.8125rem] leading-snug">
        <p class="font-semibold text-ink">A model, not a guarantee.</p>
        <p class="mt-0.5 text-ink-muted">This predicts coverage from terrain only. Trees, buildings and local noise are not modeled, so real coverage is usually smaller. The <a href="https://loraaprs.io/wardriver/" class="text-primary">LoRa APRS Wardriver</a>, in beta, shows what actually gets heard when you drive the area.</p>
      </div>
      <label class="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl border border-line bg-surface/40 px-4 py-2 text-[0.9375rem] font-semibold text-ink">
        <input type="checkbox" class="size-5" :checked="store.showNodes" @change="store.toggleNodes(($event.target as HTMLInputElement).checked)" />
        <span class="flex-1">Show known LoRa nodes on map</span>
        <span v-if="store.nodesLoading" class="mt-spinner" role="status" aria-label="Loading"></span>
      </label>
      <p v-if="store.showNodes" class="mt-hint">LoRa APRS iGates (blue) and digipeaters (purple) heard in the last 7 days, where they say they are. Tap one to test a link from your site.</p>
      <Section title="Site (iGate or digipeater)" :default-open="true"><Transmitter /></Section>
      <Section title="Tracker and radio" :default-open="true"><Receiver /></Section>
      <Section title="Point-to-point link" :reveal="!!store.linkAnalysis"><PointToPoint /></Section>
      <Section title="Find repeater spots" :reveal="store.relayState !== 'idle'"><RelayFinder /></Section>
      <Section title="Display"><Display /></Section>
      <Section title="Environment"><Environment /></Section>
      <Section title="Simulation Options"><Simulation /></Section>

      <div class="pt-1">
        <div class="mb-2 text-xs font-bold tracking-[0.08em] text-ink-muted uppercase">Simulated sites</div>
        <ul v-if="store.localSites.length" class="space-y-1.5">
          <li
            v-for="(site, index) in store.localSites"
            :key="site.id"
            class="flex min-h-[44px] items-center gap-1 rounded-lg border border-line bg-surface px-2"
            :class="{ 'opacity-60': !site.visible }"
          >
            <button
              type="button"
              class="grid size-8 shrink-0 place-items-center rounded text-ink-muted hover:text-ink"
              :title="site.visible ? 'Hide coverage' : 'Show coverage'"
              :aria-pressed="site.visible"
              @click="store.toggleSiteVisibility(index)"
            >
              <svg v-if="site.visible" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>
              <svg v-else width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9.9 4.24A9.1 9.1 0 0 1 12 4c6.5 0 10 7 10 7a13.2 13.2 0 0 1-1.67 2.68"/><path d="M6.6 6.6A13.1 13.1 0 0 0 2 12s3.5 7 10 7a9 9 0 0 0 5.4-1.6"/><path d="m2 2 20 20"/></svg>
            </button>
            <button
              type="button"
              class="flex min-w-0 flex-1 items-center gap-2 bg-transparent text-left text-ink hover:text-primary"
              :title="`Go to ${site.params.transmitter.name}`"
              @click="store.focusSite(index)"
            >
              <span class="size-2.5 shrink-0 rounded-full" :style="{ background: siteColor(site) }" aria-hidden="true"></span>
              <span class="min-w-0 flex-1">
                <span class="block truncate text-sm">{{ site.params.transmitter.name }}</span>
                <span class="mt-site-stats block text-xs text-ink-muted" :data-area="site.stats.areaKm2" :data-range="site.stats.maxRangeKm">{{ statsLine(site) }}</span>
                <span v-if="site.note" class="block text-xs text-primary">{{ site.note }}</span>
              </span>
            </button>
            <button
              type="button"
              class="grid size-8 shrink-0 place-items-center rounded text-ink-muted hover:text-danger"
              :aria-label="`Remove ${site.params.transmitter.name}`"
              @click="store.removeSite(index)"
            >
              <svg viewBox="0 0 24 24" class="size-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg>
            </button>
          </li>
        </ul>

        <p v-if="store.localSites.length" class="mt-hint mt-2">{{ store.sitesKept ? 'They stay in this browser for your next visit.' : 'This browser will not keep them for your next visit. Save a file instead.' }}</p>
        <div class="mt-2 flex flex-wrap gap-2">
          <button v-if="store.localSites.length" type="button" class="mt-btn mt-btn-sm mt-btn-ghost" @click="store.saveSitesFile()">Save to file</button>
          <button type="button" class="mt-btn mt-btn-sm mt-btn-ghost" :disabled="store.simulationState === 'running'" @click="fileInput?.click()">Open file</button>
          <button v-if="store.localSites.length > 1" type="button" class="mt-btn mt-btn-sm mt-btn-ghost" @click="removeAll">Remove all</button>
          <input ref="fileInput" type="file" accept=".json,application/json" class="hidden" aria-label="Sites file" @change="onSitesFile" />
        </div>
      </div>

      <template #footer>
        <div
          v-if="store.simulationState === 'failed' && store.errorMessage"
          class="mb-2 rounded-lg border border-danger bg-danger-bg p-2 text-sm text-on-danger-bg"
          role="alert"
        >
          {{ store.errorMessage }}
        </div>

        <div v-if="store.progress" class="mb-2" aria-live="polite">
          <div class="h-2 overflow-hidden rounded-full bg-surface-3">
            <div
              class="h-full rounded-full bg-primary transition-[width] duration-200"
              role="progressbar"
              :style="{ width: (store.progress.fraction * 100).toFixed(1) + '%' }"
              :aria-valuenow="Math.round(store.progress.fraction * 100)"
              aria-valuemin="0"
              aria-valuemax="100"
            ></div>
          </div>
          <small class="text-[0.8125rem] text-ink-muted">{{ progressLabel() }}</small>
        </div>

        <div class="flex gap-2">
          <button
            id="runSimulation"
            type="button"
            class="mt-btn mt-btn-primary flex-1"
            :disabled="store.simulationState === 'running'"
            @click="store.runSimulation"
          >
            <span v-if="store.simulationState === 'running'" class="mt-spinner" aria-hidden="true"></span>
            <span>{{ buttonText() }}</span>
          </button>
          <button
            v-if="store.simulationState === 'running'"
            type="button"
            class="mt-btn mt-btn-ghost"
            @click="store.cancelSimulation"
          >
            Cancel
          </button>
        </div>
        <p v-if="store.runHint" class="mt-2 text-sm text-primary" role="status">{{ store.runHint }}</p>
        <p class="mt-2 text-[0.6875rem] leading-snug text-ink-muted">
          Based on the <a href="https://github.com/meshtastic/meshtastic-site-planner" class="underline">Meshtastic Site Planner</a>, modified for LoRa APRS.
          Free software under the <a href="https://www.gnu.org/licenses/gpl-3.0.html" class="underline">GPL-3.0</a>:
          <a href="https://github.com/charlessomogyi-eng/loraaprs-rfplanner" class="underline">source code</a>.
          Propagation by SPLAT! (KD2BD). Terrain: SRTM, courtesy of the U.S. Geological Survey, via AWS Open Data.
        </p>
      </template>
    </AppDrawer>

    <div v-if="store.placingMode" class="mt-place-hint" role="status">
      <span><span class="mt-place-dot"></span>Tap the map to place your site</span>
      <button type="button" class="mt-place-cancel" @click="store.cancelPlaceOnMap()">Cancel (Esc)</button>
    </div>

    <div v-if="store.linkState === 'placing'" class="mt-place-hint" role="status">
      <span><span class="mt-place-dot mt-place-dot-target"></span>Tap the map to place the link target</span>
      <button type="button" class="mt-place-cancel" @click="store.cancelPlaceTarget()">Cancel (Esc)</button>
    </div>

    <div v-if="store.measureMode" class="mt-place-hint" role="status">
      <span v-if="store.measureResult"><span class="mt-place-dot"></span>{{ store.measureResult.distanceKm.toFixed(2) }} km ({{ (store.measureResult.distanceKm * 0.621371).toFixed(2) }} mi) · {{ Math.round(store.measureResult.bearingDeg) }}&deg;. Tap to measure again</span>
      <span v-else><span class="mt-place-dot"></span>Tap two points to measure distance</span>
      <button type="button" class="mt-place-cancel" @click="store.endMeasure()">Done (Esc)</button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, onMounted, onUnmounted, watch } from 'vue';
import Transmitter from './components/Transmitter.vue';
import Receiver from './components/Receiver.vue';
import Environment from './components/Environment.vue';
import Simulation from './components/Simulation.vue';
import Display from './components/Display.vue';
import PointToPoint from './components/PointToPoint.vue';
import RelayFinder from './components/RelayFinder.vue';
import RelayResult from './components/RelayResult.vue';
import AppDrawer from './components/ui/AppDrawer.vue';
import Section from './components/ui/Section.vue';
import MapLegend from './components/ui/MapLegend.vue';
import HowTo from './components/ui/HowTo.vue';
import BugReport from './components/ui/BugReport.vue';

import { useStore } from './store.ts';
import type { Site } from './types.ts';
import { colormapLut } from './render/colormaps.ts';
import { statsText } from './format.ts';

const store = useStore();

// Map-first on small screens; the panel opens by default on desktop.
const panelOpen = ref(true);
onMounted(() => {
  if (isSmallScreen()) panelOpen.value = false;
});

// How-to box: opens every time the planner loads, except from a shared link
// that shows its coverage right away. Close is one tap, and the "?" button in
// the header (on every screen) brings it back.
const howToOpen = ref(!store.autoRun);
const bugOpen = ref(false);
const closeHowTo = () => {
  howToOpen.value = false;
};

// On phones the panel covers the map, so get it out of the way whenever the
// user is asked to tap the map (place the site or a link target).
const isSmallScreen = () => window.matchMedia('(max-width: 1023px)').matches;
watch(
  () => store.placingMode || store.linkState === 'placing',
  (tapping) => {
    if (tapping && isSmallScreen()) panelOpen.value = false;
  }
);

const tapping = computed(() => store.placingMode || store.measureMode || store.linkState === 'placing');

// A finished run belongs to the map, so uncover it on a phone.
watch(
  () => store.simulationState,
  (state) => {
    if (state === 'completed' && isSmallScreen()) panelOpen.value = false;
  }
);
watch(
  () => store.relayState,
  (state) => {
    if (state === 'running' && isSmallScreen()) panelOpen.value = false;
  }
);

// Escape closes whichever box is open.
const onKey = (e: KeyboardEvent) => {
  if (e.key !== 'Escape') return;
  howToOpen.value = false;
  bugOpen.value = false;
};
onMounted(() => window.addEventListener('keydown', onKey));
onUnmounted(() => window.removeEventListener('keydown', onKey));

// Each site keeps its own color scale (#17); show a swatch matching its
// overlay so sites are distinguishable in the list.
const siteColor = (site: Site) => {
  const lut = colormapLut(site.params.display.color_scale);
  const i = 192 * 3; // a vivid representative sample of the colormap
  return `rgb(${lut[i]}, ${lut[i + 1]}, ${lut[i + 2]})`;
};

const removeAll = () => {
  if (window.confirm(`Remove all ${store.localSites.length} sites from the map?`)) store.removeAllSites();
};

const fileInput = ref<HTMLInputElement | null>(null);
const onSitesFile = (e: Event) => {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = ''; // so the same file can be chosen again
  if (file) void store.openSitesFile(file);
};

// Compact coverage summary shown under each site name: area + max range.
const statsLine = (site: Site) => (site.stats ? statsText(site.stats) : '');

const buttonText = () => {
  if (store.simulationState === 'running') return 'Running';
  if (store.simulationState === 'failed') return 'Try again';
  return 'Run Simulation';
};

const progressLabel = () => {
  const p = store.progress;
  if (!p) return '';
  const which = store.plotLabel ? `${store.plotLabel}: ` : '';
  if (p.phase === 'terrain') return `${which}Downloading terrain (${p.completed}/${p.total} tiles)`;
  if (p.phase === 'compute') return `${which}Computing coverage (${Math.round(p.fraction * 100)}%)`;
  return 'Rendering…';
};
</script>
