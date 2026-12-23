<template>
  <div>
    <p class="mt-hint mb-3">The other end of the link: a tracker in a car or in your hand.</p>
    <div class="grid grid-cols-2 gap-2">
      <div>
        <label for="rx_height" class="mt-label">Height (m) <span class="font-normal">{{ feetHint(receiver.rx_height) }}</span></label>
        <input v-model="receiver.rx_height" type="number" class="mt-input" id="rx_height" min="0" step="0.1" title="About 1.5 m on a car roof, about 1 m in a hand." />
      </div>
      <div>
        <label for="rx_gain" class="mt-label">Tracker antenna (dBi)</label>
        <input v-model="receiver.rx_gain" type="number" class="mt-input" id="rx_gain" min="0" max="30" step="0.1" />
      </div>
      <div>
        <label for="rx_loss" class="mt-label">Total feedline loss (dB)</label>
        <input v-model="receiver.rx_loss" type="number" class="mt-input" id="rx_loss" min="0" max="100" step="0.1" title="Coax and connector loss at the site plus at the tracker." />
      </div>
      <div>
        <label for="rx_sensitivity" class="mt-label">Sensitivity (dBm)</label>
        <input v-model="receiver.rx_sensitivity" type="number" class="mt-input" id="rx_sensitivity" step="1" min="-150" max="-30" />
      </div>
    </div>
    <p class="mt-hint mt-3">
      LoRa APRS uses SF12, 125 kHz bandwidth and CR 4/5, which gives about -137 dBm sensitivity (Semtech datasheet, typical).
      Spreading factor, bandwidth and coding rate only move this cutoff. They do not change how the terrain affects the signal.
    </p>
  </div>
</template>

<script setup lang="ts">
import { useStore } from '../store.ts';
import { feetHint } from '../format.ts';
const receiver = useStore().splatParams.receiver;
</script>
