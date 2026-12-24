<!-- What the repeater finder found. Shown in the panel, and on the map on phones. -->
<template>
  <div v-if="plan">
    <p v-if="planText(plan)">{{ planText(plan) }}</p>
    <template v-if="path">
      <div class="flex items-center justify-between gap-2">
        <b class="text-ink">{{ path.relays.length === 1 ? 'One repeater' : 'Two repeaters' }}</b>
        <span v-if="plan.paths.length > 1" class="text-ink-muted">Option {{ store.relayPick + 1 }} of {{ plan.paths.length }}</span>
      </div>
      <ul class="mt-1 space-y-0.5">
        <li v-for="(db, i) in path.hops" :key="i" class="flex items-center gap-2">
          <span class="size-2.5 shrink-0 rounded-full" :style="{ background: hopColor(db) }" aria-hidden="true"></span>
          <span class="flex-1">{{ i === 0 ? 'Your site' : 'Repeater' + (path.relays.length > 1 ? ` ${i}` : '') }} to {{ stop(i + 1) }}, {{ kmMi(path.hopKm[i]) }}</span>
          <span class="tabular-nums">{{ db >= 0 ? '+' : '' }}{{ Math.round(db) }} dB</span>
        </li>
      </ul>
      <p class="mt-1 text-xs text-ink-muted">Green is {{ GOOD_DB }} dB or more to spare, yellow is less.
        <template v-if="plan.area">Shaded ground could also work for a single repeater.</template>
        Terrain only: trees, buildings and who owns the land are not known.</p>
    </template>
    <div class="mt-2 flex gap-2">
      <button v-if="plan.paths.length > 1" type="button" class="mt-btn mt-btn-secondary mt-btn-sm flex-1" @click="store.nextRelayPath()">Next option</button>
      <button type="button" class="mt-btn mt-btn-ghost mt-btn-sm flex-1" @click="store.clearRelay()">Clear</button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useStore } from '../store.ts';
import { kmMi } from '../format.ts';
import { hopColor } from '../map/relay.ts';
import { GOOD_DB, planText } from '../engine/relay.ts';
const store = useStore();
const plan = computed(() => store.relayPlan);
const path = computed(() => plan.value?.paths[store.relayPick]);
const stop = (i: number) => {
  const n = path.value!.relays.length;
  return i > n ? 'other end' : n === 1 ? 'repeater' : `repeater ${i}`;
};
</script>
