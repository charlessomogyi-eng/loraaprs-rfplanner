<!-- On-map coverage legend. LoRa APRS change: labelled in dB of margin above
     the receiver sensitivity (0 dB = the edge of decoding), with dBm shown
     underneath. Driven by the most-recently-added visible site. -->
<template>
  <div
    v-if="active"
    class="fixed bottom-3 left-14 z-[500] rounded-xl border border-line bg-canvas/90 px-3 py-2 shadow-2xl backdrop-blur-sm"
  >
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
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useStore } from '../../store.ts';

const store = useStore();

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
const styleLabel = computed(() => (store.overlayStyle === 'contours' ? 'Contours' : 'Heatmap'));
</script>
