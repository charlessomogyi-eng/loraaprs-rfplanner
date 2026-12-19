/* The engine must actually use the frequency it is given. Same terrain, same
 * radio, 868 MHz vs the LoRa APRS 433.775 MHz: the lower frequency should be
 * stronger, by roughly the free-space difference (20*log10(868/433.775) =
 * 6.0 dB) plus some diffraction benefit. Guards against a hard-coded band. */

import { describe, expect, it } from 'vitest';

import createSplatModule from '../../src/engine/generated/splat_driver.mjs';
import { runCoverageSlice, EngineContext } from '../../src/engine/core';
import { toEngineParams } from '../../src/engine/params';
import { loadCase, loadPageData } from '../helpers';

const modulePromise = createSplatModule();

async function meanSignal(freqMhz: number): Promise<{ mean: number; covered: number }> {
  const m = await modulePromise;
  const req = { ...loadCase('london_15km'), frequency_mhz: freqMhz, signal_threshold: -160 };
  const params = toEngineParams(req, { legacyTxHeightAsFeet: true });
  const ctx = EngineContext.create(m, params);
  const pages = ctx.pages().map(loadPageData);
  ctx.destroy();
  const r = await runCoverageSlice(m, params, pages, { chunk: 256 });
  let sum = 0;
  let n = 0;
  for (let i = 0; i < r.mask.length; i++) {
    if ((r.mask[i] & 248) !== 0) {
      sum += r.signal[i];
      n++;
    }
  }
  return { mean: n ? sum / n : NaN, covered: n };
}

describe('engine honours the frequency', () => {
  it('433.775 MHz is stronger than 868 MHz by about the free-space difference', async () => {
    const a = await meanSignal(433.775);
    const b = await meanSignal(868);
    // eslint-disable-next-line no-console
    console.log(
      `433.775 MHz: mean ${a.mean.toFixed(1)} over ${a.covered} px; ` +
        `868 MHz: mean ${b.mean.toFixed(1)} over ${b.covered} px; delta ${(a.mean - b.mean).toFixed(1)} dB`
    );
    expect(a.covered).toBeGreaterThan(0);
    expect(b.covered).toBeGreaterThan(0);
    const delta = a.mean - b.mean;
    expect(delta).toBeGreaterThan(4);
    expect(delta).toBeLessThan(9);
  }, 120000);
});
