<template>
  <div>
    <p class="mt-hint mb-3">The fixed station you are planning. The map shows where a tracker could work with it.</p>
    <div class="grid grid-cols-2 gap-2">
      <div class="col-span-2">
        <label for="name" class="mt-label">Site name</label>
        <input v-model="transmitter.name" class="mt-input" id="name" title="Site name" />
      </div>
      <div>
        <label for="tx_lat" class="mt-label">Latitude (degrees)</label>
        <input v-model="transmitter.tx_lat" type="number" class="mt-input" id="tx_lat" min="-90" max="90" step="0.000001" title="Site latitude in degrees (-90 to 90)." />
      </div>
      <div>
        <label for="tx_lon" class="mt-label">Longitude (degrees)</label>
        <input v-model="transmitter.tx_lon" type="number" class="mt-input" id="tx_lon" min="-180" max="180" step="0.000001" title="Site longitude in degrees (-180 to 180)." />
      </div>
      <div class="col-span-2">
        <label for="preset" class="mt-label">LoRa APRS preset</label>
        <select v-model="selectedPreset" @change="applyPreset" class="mt-select" id="preset" title="Fill heights, antenna gains and feedline loss for a typical setup.">
          <option value="">Custom / manual</option>
          <option v-for="(p, i) in ROLE_PRESETS" :key="i" :value="i">{{ p.label }}</option>
        </select>
        <p class="mt-hint mt-1">Fills heights, antennas and feedline loss, and nothing else. It does not move the pin or change the frequency.</p>
      </div>
      <div class="col-span-2">
        <label for="board" class="mt-label">Radio board <span class="font-normal">(only sets the power)</span></label>
        <select v-model="selectedBoard" @change="applyBoard" class="mt-select" id="board" title="Fill the transmit power from a common LoRa APRS board.">
          <option value="">My own power (type it below)</option>
          <option v-for="(d, i) in BOARDS" :key="i" :value="i">{{ d.label }}</option>
        </select>
        <p class="mt-hint mt-1">The board makes no other difference. Path loss is the same in both directions, so use the power of the radio that transmits. For an iGate (receive only), that is the tracker. For a digipeater, the weaker radio sets the limit.</p>
      </div>
      <div>
        <label for="tx_power" class="mt-label">Power (W) <span class="font-normal">= {{ powerDbm }} dBm</span></label>
        <input v-model="transmitter.tx_power" type="number" class="mt-input" id="tx_power" min="0" step="0.01" title="Transmit power in watts (>0)." />
      </div>
      <div>
        <label for="tx_freq" class="mt-label">Frequency (MHz)</label>
        <input v-model="transmitter.tx_freq" type="number" class="mt-input" id="tx_freq" min="20" max="20000" step="0.0001" title="Frequency in MHz." />
      </div>
      <div>
        <label for="tx_height" class="mt-label">Height (m) <span class="font-normal">{{ feetHint(transmitter.tx_height) }}</span></label>
        <input v-model="transmitter.tx_height" type="number" class="mt-input" id="tx_height" min="1.0" step="0.1" title="Site antenna height above ground in meters (>= 1.0)." />
      </div>
      <div>
        <label for="tx_gain" class="mt-label">Antenna gain (dBi)</label>
        <input v-model="transmitter.tx_gain" type="number" class="mt-input" id="tx_gain" min="0" step="0.1" title="Site antenna gain in dBi, for example 3 or 7." />
      </div>
      <p class="mt-hint col-span-2">Heights are above the ground, not sea level. 433.775 MHz is common in the US and much of Europe; the UK uses 439.9125. Use your local one.</p>
    </div>
    <div class="mt-3 flex gap-2">
      <button
        @click="store.beginPlaceOnMap()"
        type="button"
        id="setWithMap"
        class="mt-btn mt-btn-sm flex-1 whitespace-nowrap"
        :class="store.placingMode ? 'mt-btn-secondary' : 'mt-btn-primary'"
      >
        {{ store.placingMode ? 'Tap the map…' : 'Place on map' }}
      </button>
      <button @click="centerMapOnTransmitter" type="button" class="mt-btn mt-btn-secondary mt-btn-sm flex-1 whitespace-nowrap">
        Center on site
      </button>
    </div>
    <div class="mt-2 flex items-end gap-2">
      <div class="w-24">
        <label for="hp_radius" class="mt-label">Search km</label>
        <input id="hp_radius" v-model.number="hpRadius" type="number" min="0.2" max="10" step="0.5" class="mt-input" title="Radius to search for higher ground." />
      </div>
      <button
        type="button"
        class="mt-btn mt-btn-secondary mt-btn-sm flex-1 whitespace-nowrap"
        :disabled="store.highpointBusy"
        title="Move the transmitter to the highest ground nearby."
        @click="store.findHighpoint(hpRadius)"
      >
        <span v-if="store.highpointBusy" class="mt-spinner" aria-hidden="true"></span>
        {{ store.highpointBusy ? 'Searching…' : 'Snap to highest point' }}
      </button>
    </div>
    <p v-if="store.highpointMessage" class="mt-hint mt-1">{{ store.highpointMessage }}</p>
    <p class="mt-hint mt-2">Tip: drag the amber pin to fine-tune, or type coordinates above.</p>
  </div>
</template>

<script setup lang="ts">
import { useStore } from '../store.ts';
import { onMounted, watch, ref, computed } from 'vue';
import { BOARDS, ROLE_PRESETS, wattsToDbm } from '../presets';
import { feetHint } from '../format';
const store = useStore();
const transmitter = store.splatParams.transmitter;

// Find-highpoint (#39) search radius, km.
const hpRadius = ref(1);

const receiver = store.splatParams.receiver;
const powerDbm = computed(() => {
  const w = Number(transmitter.tx_power);
  return w > 0 ? wattsToDbm(w) : '–';
});

// Board quick-fill: selecting a board prefills transmit power.
const boardIndex = BOARDS.findIndex((d) => d.tx_power === Number(transmitter.tx_power));
const selectedBoard = ref<number | ''>(boardIndex >= 0 ? boardIndex : '');
function applyBoard() {
  if (selectedBoard.value === '') return;
  const d = BOARDS[selectedBoard.value as number];
  if (d) transmitter.tx_power = d.tx_power;
}

// Role preset: heights, gains and feedline loss for both ends. Frequency and
// sensitivity stay as they are, because they differ by region.
const presetIndex = ROLE_PRESETS.findIndex(
  (p) =>
    p.tx_height === Number(transmitter.tx_height) &&
    p.tx_gain === Number(transmitter.tx_gain) &&
    p.rx_height === Number(receiver.rx_height) &&
    p.rx_gain === Number(receiver.rx_gain) &&
    p.rx_loss === Number(receiver.rx_loss)
);
const selectedPreset = ref<number | ''>(presetIndex >= 0 ? presetIndex : '');
function applyPreset() {
  if (selectedPreset.value === '') return;
  const p = ROLE_PRESETS[selectedPreset.value as number];
  if (!p) return;
  transmitter.tx_height = p.tx_height;
  transmitter.tx_gain = p.tx_gain;
  receiver.rx_height = p.rx_height;
  receiver.rx_gain = p.rx_gain;
  receiver.rx_loss = p.rx_loss;
}

// If a value is hand-edited away from the chosen board or preset, fall back
// to "Custom" so the dropdowns never misrepresent the current values.
watch(
  () => Number(transmitter.tx_power),
  (p) => {
    if (selectedBoard.value === '') return;
    const d = BOARDS[selectedBoard.value as number];
    if (d && p !== d.tx_power) selectedBoard.value = '';
  }
);
watch(
  () => [transmitter.tx_height, transmitter.tx_gain, receiver.rx_height, receiver.rx_gain, receiver.rx_loss].map(Number),
  ([th, tg, rh, rg, rl]) => {
    if (selectedPreset.value === '') return;
    const p = ROLE_PRESETS[selectedPreset.value as number];
    if (p && (th !== p.tx_height || tg !== p.tx_gain || rh !== p.rx_height || rg !== p.rx_gain || rl !== p.rx_loss)) {
      selectedPreset.value = '';
    }
  }
);

const centerMapOnTransmitter = () => {
  if (store.needSite()) return;
  if (!isNaN(transmitter.tx_lat) && !isNaN(transmitter.tx_lon)) {
    store.getMap()?.flyTo({ center: [transmitter.tx_lon, transmitter.tx_lat] });
  } else {
    alert('Please enter valid Latitude and Longitude values.');
  }
};

// Typing coordinates moves (or creates) the draggable draft pin, so the
// text fields and the map marker always agree. Skipped mid-simulation.
watch(
  () => [Number(transmitter.tx_lat), Number(transmitter.tx_lon)] as const,
  ([lat, lon]) => {
    if (store.simulationState === 'running') return;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return;
    store.setDraftMarker(lat, lon);
  }
);

onMounted(() => {
  store.initMap(); // Initialize the map
});
</script>
