<!-- On-map coverage legend. LoRa APRS change: labelled in dB of margin above
     the receiver sensitivity (0 dB = the edge of decoding), with dBm shown
     underneath. Driven by the most-recently-added visible site. -->
<template>
  <div v-if="active" class="pointer-events-none fixed right-3 bottom-3 left-14 z-[500] flex items-end gap-2">
    <div class="pointer-events-auto rounded-xl border border-line bg-canvas/90 px-3 py-2 shadow-2xl backdrop-blur-sm">
      <template v-if="store.combinedInfo">
        <div class="mb-1 text-[0.6875rem] font-bold tracking-wider text-ink-muted uppercase">Sites that reach it</div>
        <div class="flex gap-3 text-xs font-semibold text-ink">
          <span v-for="row in overlapRows" :key="row.label" class="flex items-center gap-1.5">
            <span class="size-3 rounded-sm" :style="{ background: row.color }" aria-hidden="true"></span>{{ row.label }}
          </span>
        </div>
        <div class="mt-1 text-[0.6875rem] text-ink-muted tabular-nums">
          Total {{ areaKmMi(store.combinedInfo.anyKm2) }}<br />Overlap {{ areaKmMi(store.combinedInfo.overlapKm2) }}
        </div>
      </template>
      <template v-else>
        <div class="mb-1 flex items-center justify-between gap-3">
          <span class="text-[0.6875rem] font-bold tracking-wider text-ink-muted uppercase">Margin above sensitivity</span>
          <span class="text-[0.6875rem] font-semibold text-ink-muted">{{ styleLabel }}</span>
        </div>
        <img :src="colorbarSrc" alt="" class="mt-colorbar !h-3 w-40" />
        <div class="mt-1 flex justify-between text-[0.6875rem] font-semibold text-ink tabular-nums">
          <span>{{ fmtMargin(active.display.min_dbm) }}</span>
          <span>{{ fmtMargin(active.display.max_dbm) }}</span>
        </div>
        <div class="flex justify-between text-[0.625rem] text-ink-muted tabular-nums">
          <span>{{ active.display.min_dbm }} dBm</span>
          <span>{{ active.display.max_dbm }} dBm</span>
        </div>
      </template>
    </div>
    <button v-if="shownCount > 1" type="button" class="mt-btn mt-btn-primary pointer-events-auto shadow-2xl" @click="store.setCombinedView(!store.combinedInfo)">
      {{ store.combinedInfo ? 'Show signal' : 'Show overlap' }}
    </button>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useStore } from '../../store.ts';
import { OVERLAP_COLORS } from '../../combined.ts';
import { areaKmMi } from '../../format.ts';

const store = useStore();

const shownCount = computed(() => store.localSites.filter((s) => s.visible !== false).length);

const active = computed(() => {
  const visible = store.localSites.filter((s) => s.visible !== false && s.result);
  if (!visible.length) return null;
  const p = visible[visible.length - 1].params;
  return { display: p.display, sensitivity: Number(p.receiver.rx_sensitivity) };
});

// Margin = predicted signal minus receiver sensitivity. Below 0 dB nothing is
// drawn; a few dB is a marginal link, 10+ dB is solid.
const fmtMargin = (dbm: number) => {
  if (!active.value) return '';
  const m = Math.round((Number(dbm) - active.value.sensitivity) * 10) / 10;
  return `${m > 0 ? '+' : ''}${m} dB`;
};

const colorbarSrc = computed(() => `${import.meta.env.BASE_URL}colormaps/${active.value?.display.color_scale}.png`);
const overlapRows = OVERLAP_COLORS.map((c, i) => ({
  color: `rgb(${c[0]}, ${c[1]}, ${c[2]})`,
  label: ['1', '2', '3+'][i],
}));
const styleLabel = computed(() => (store.overlayStyle === 'contours' ? 'Contours' : 'Heatmap'));
</script>
