<template>
  <div
    v-if="open"
    class="fixed inset-0 z-[1200] flex items-center justify-center bg-black/60 p-4"
    role="dialog"
    aria-modal="true"
    aria-labelledby="howto-title"
    @click.self="$emit('close')"
  >
    <div class="flex max-h-[85vh] w-full max-w-lg flex-col rounded-xl border border-line bg-surface shadow-2xl">
      <div class="flex items-center justify-between border-b border-line px-5 py-4">
        <h2 id="howto-title" class="text-lg font-bold text-ink">How to use the planner</h2>
        <button type="button" class="text-ink-muted hover:text-ink" aria-label="Close" @click="$emit('close')">
          <svg viewBox="0 0 24 24" class="size-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg>
        </button>
      </div>

      <ol class="howto-steps flex-1 space-y-3 overflow-y-auto px-5 py-4 text-sm text-ink-muted">
        <li>
          <b>Find your spot.</b> Type a town, an address, coordinates or a grid square (like FN20qi) in the search box and
          press Enter. The amber pin drops there. The target button at the bottom left uses your current location instead.
        </li>
        <li>
          <b>Put the pin exactly where the antenna is.</b> Drag the pin, or open
          the settings (the <b>sliders</b> button at the top right), tap <b>Place on map</b>, then tap the map.
          <b>Snap to highest point</b> moves it to the highest ground nearby.
        </li>
        <li>
          <b>Describe the site.</b> In the same panel, pick a <b>LoRa APRS preset</b>. Antenna height and gain matter most.
          The <b>radio board</b> only sets the power; leave it on <b>Not sure</b> if you do not know it.
        </li>
        <li>
          <b>Describe the tracker.</b> Under <b>Tracker and radio</b>, set the height and antenna of the
          radio at the other end: a car tracker or a handheld.
        </li>
        <li>
          <b>Tap Run Simulation.</b> On a phone the button is also on the map, at the bottom right. The first run downloads terrain for the area, so it is slower than later runs.
        </li>
        <li>
          <b>Read the map.</b> Color shows how far the signal is above the radio's sensitivity:
          yellow is strong, purple is barely there, and no color means no coverage is predicted.
          Dark gaps are hills blocking the signal.
        </li>
        <li>
          <b>See known LoRa nodes.</b> In the settings, tick <b>Show known LoRa nodes on map</b> at the top. iGates are blue
          and digipeaters purple, placed where each station says it is, which may be approximate.
        </li>
        <li>
          <b>Test a link to a node.</b> Put your pin down first, then tap a node's dot and tap <b>Test link to this node</b>.
          The details are in the settings under <b>Point-to-point link</b>.
        </li>
        <li>
          <b>Find repeater spots.</b> When a link is too weak, put your pin on one end, tap a node's dot and tap
          <b>Find a repeater path</b>. For any other place, use <b>Find repeater spots</b> in the settings. It looks for one
          or two places in between, up to 100 km (62 mi) end to end, and can take a minute or more. Set the antenna heights there, because they matter most.
        </li>
        <li>
          <b>See coverage from a node.</b> In the settings, tap <b>Place on map</b>, tap the node's dot, then tap
          <b>Run Simulation</b>. It uses your height, power and antenna settings, not that station's.
        </li>
        <li>
          <b>See several sites together.</b> Search for a place and run it, then do the same for the next one. They all stay on the map. Then tap the orange
          <b>Show overlap</b> button at the bottom of the map: blue is reached by one site, orange by two, pink by three or more.
        </li>
        <li>
          <b>Your sites are kept.</b> There is nothing to save: they are still on the map when you come back in the same browser. For another device, open <b>Simulated sites</b> at the bottom of the
          settings and tap <b>Save to file</b>, then <b>Open file</b> on the other one.
        </li>
        <li>
          <b>Clear the map.</b> To remove coverage, go to <b>Simulated sites</b> at the bottom of the settings and tap the
          <b>✕</b> beside the site, or <b>Remove all</b> (the eye only hides a site). To remove the link line, open <b>Point-to-point link</b> and tap
          <b>Clear</b>.
        </li>
        <li>
          <b>Compare and share.</b> Change a setting and run the same spot again to see the
          difference. Tap a site's pin for its numbers. <b>Share</b> copies a link that opens your coverage (it includes the site's exact location), and the download button saves the map as an image.
        </li>
      </ol>

      <p class="border-t border-line px-5 pt-2 text-center text-[0.6875rem] text-ink-muted">Scroll for all the steps</p>
      <div class="px-5 pb-3 pt-1 text-xs text-ink-muted">
        <p class="mb-1"><a href="guide/" target="_blank" rel="noopener" class="text-primary underline">Full guide on its own page</a> (to read later or share).</p>
        This is a terrain model, not a guarantee: it does not know about trees, buildings or local noise,
        so real range is usually shorter. The
        <a href="https://loraaprs.io/wardriver/" class="text-primary underline">LoRa APRS Wardriver</a>,
        for checking it on the road, is in beta. Drive it and see what actually gets heard.
      </div>

      <div class="border-t border-line px-5 py-3">
        <button type="button" class="mt-btn mt-btn-primary w-full" @click="$emit('close')">Close</button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
defineProps<{ open: boolean }>();
defineEmits<{ close: [] }>();
</script>

<style scoped>
.howto-steps {
  list-style: decimal;
  padding-left: 2.5rem;
}
.howto-steps li::marker {
  color: var(--mt-primary);
  font-weight: 700;
}
.howto-steps b {
  color: var(--mt-on-surface);
}
</style>
