<template>
  <div
    v-if="open"
    class="fixed inset-0 z-[1200] flex items-center justify-center bg-black/60 p-4"
    role="dialog"
    aria-modal="true"
    aria-labelledby="bug-title"
    @click.self="$emit('close')"
  >
    <div class="flex max-h-[90vh] w-full max-w-md flex-col rounded-xl border border-line bg-surface shadow-2xl">
      <div class="flex items-center justify-between border-b border-line px-5 py-4">
        <h2 id="bug-title" class="text-lg font-bold text-ink">Report a bug or ask a question</h2>
        <button type="button" class="text-ink-muted hover:text-ink" aria-label="Close" @click="$emit('close')">
          <svg viewBox="0 0 24 24" class="size-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg>
        </button>
      </div>

      <div class="space-y-3 overflow-y-auto px-5 py-4 text-sm text-ink-muted">
        <label for="bug-text" class="block font-semibold text-ink">What happened?</label>
        <textarea
          id="bug-text"
          v-model="message"
          rows="5"
          class="mt-input w-full"
          placeholder="What did you do, what did you expect, and what happened instead?"
        ></textarea>
        <p class="text-xs">
          Your browser, screen size and the radio settings you chose are added to the message so the problem is
          easier to find. Your map location is <b class="text-ink">not</b> included.
        </p>
        <p class="text-xs">You can attach a screenshot in your email app before you send.</p>
      </div>

      <div class="space-y-2 border-t border-line px-5 py-4">
        <p v-if="handedOff" class="text-sm text-primary" role="status">
          Your email app should have opened. Press Send there, then close this box.
        </p>
        <a :href="mailto" class="mt-btn mt-btn-primary block w-full text-center no-underline" @click="handedOff = true">
          {{ handedOff ? 'Open email app again' : 'Open in my email app' }}
        </a>
        <button v-if="handedOff" type="button" class="mt-btn mt-btn-ghost w-full" @click="done">Close</button>
        <div class="flex items-center gap-2 text-xs text-ink-muted">
          <span class="min-w-0 flex-1">
            No email app? Send it to <span class="font-mono text-ink">{{ TO }}</span>
          </span>
          <button type="button" class="mt-btn mt-btn-ghost mt-btn-sm shrink-0" @click="copy">
            {{ copied ? 'Copied' : 'Copy report' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useStore } from '../../store.ts';

const props = defineProps<{ open: boolean }>();

const TO = 'rfplanner@loraaprs.io';
const store = useStore();
const message = ref('');
const copied = ref(false);
const handedOff = ref(false);
const emit = defineEmits<{ close: [] }>();
const done = () => {
  emit('close');
};

// Everything except the pin location.
const details = () => {
  const t = store.splatParams.transmitter;
  const r = store.splatParams.receiver;
  const sim = store.splatParams.simulation;
  return [
    `Build: ${__APP_COMMIT__}`,
    `Browser: ${navigator.userAgent}`,
    `Screen: ${window.innerWidth}x${window.innerHeight}`,
    `Radio: ${t.tx_freq} MHz, ${t.tx_power} W, antenna ${t.tx_height} m / ${t.tx_gain} dBi`,
    `Tracker: ${r.rx_height} m / ${r.rx_gain} dBi, sensitivity ${r.rx_sensitivity} dBm, loss ${r.rx_loss} dB`,
    `Radius: ${sim.simulation_extent} km`,
    `State: ${store.simulationState}${store.errorMessage ? ' (' + store.errorMessage + ')' : ''}`,
  ].join('\n');
};

const body = () => `${message.value.trim() || '(describe the problem here)'}\n\n--- details ---\n${details()}\n`;
const subject = 'RF Planner feedback';

const mailto = computed(
  () => `mailto:${TO}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body())}`
);

const copy = async () => {
  try {
    await navigator.clipboard.writeText(`To: ${TO}\nSubject: ${subject}\n\n${body()}`);
    copied.value = true;
    setTimeout(() => (copied.value = false), 2000);
  } catch {
    /* clipboard blocked: the address is shown as text */
  }
};

watch(
  () => props.open,
  (o) => {
    // Fresh, blank report every time the box opens.
    if (o) {
      copied.value = false;
      handedOff.value = false;
      message.value = '';
    }
  }
);
</script>
