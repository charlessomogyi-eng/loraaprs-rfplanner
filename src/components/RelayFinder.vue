<template>
  <div>
    <p class="mt-hint mb-3">Two stations too far apart to hear each other? This looks for places where one or two repeaters could join them. Up to {{ kmMi(MAX_PATH_KM) }}.</p>
    <p class="text-sm text-ink">From your site pin to the blue target pin.</p>
    <button type="button" class="mt-btn mt-btn-secondary mt-btn-sm mt-2 w-full" @click="store.beginPlaceTarget()">
      {{ store.linkTarget ? 'Move the other end' : 'Pick the other end on map' }}
    </button>
    <div class="mt-3 grid grid-cols-2 gap-2">
      <div>
        <label for="far_height" class="mt-label">Other end height (m) <span class="font-normal">{{ feetHint(store.farHeight) }}</span></label>
        <input id="far_height" v-model.number="store.farHeight" type="number" min="1" max="1000" step="0.5" class="mt-input" />
      </div>
      <div>
        <label for="relay_height" class="mt-label">Repeater height (m) <span class="font-normal">{{ feetHint(store.relayHeight) }}</span></label>
        <input id="relay_height" v-model.number="store.relayHeight" type="number" min="1" max="1000" step="0.5" class="mt-input" />
      </div>
    </div>
    <p class="mt-hint mt-1">Every station is given your site's power and antenna gain.</p>

    <div v-if="store.relayState === 'running'" class="mt-3 flex items-center gap-2 text-sm text-ink-muted" role="status">
      <span class="mt-spinner" aria-hidden="true"></span>
      <span class="flex-1">{{ store.relayStep }}</span>
      <button type="button" class="mt-btn mt-btn-ghost mt-btn-sm" @click="store.clearRelay()">Cancel</button>
    </div>
    <button v-else type="button" class="mt-btn mt-btn-primary mt-3 w-full" @click="store.findRelayPath()">Find repeater spots</button>

    <div v-if="store.relayState === 'error'" class="mt-3 rounded-lg border border-danger bg-danger-bg p-2 text-sm text-on-danger-bg" role="alert">{{ store.relayError }}</div>
    <div v-if="store.relayPlan" class="mt-3 rounded-lg border border-line bg-surface p-3 text-sm"><RelayResult /></div>
  </div>
</template>

<script setup lang="ts">
import { useStore } from '../store.ts';
import { feetHint, kmMi } from '../format.ts';
import { MAX_PATH_KM } from '../engine/relay.ts';
import RelayResult from './RelayResult.vue';
const store = useStore();
</script>
