import { describe, it, expect } from 'vitest';
import { erpWatts } from '../src/engine/params';

// The planner hands SPLAT! "tx_gain + rx_gain - 2.14" because SPLAT! treats
// the power as ERP (dipole-referenced) and adds 2.14 dB to get EIRP before it
// computes received power at an isotropic antenna. Check the bookkeeping: the
// engine's received dBm must equal Ptx + Gtx + Grx - losses - pathloss.
describe('LoRa APRS power bookkeeping', () => {
  it('received power matches the textbook link budget', () => {
    const ptxDbm = 20, gtx = 7, grx = 3, loss = 1.5, pathLossDb = 140;
    const erp = erpWatts({ tx_power: ptxDbm, tx_gain: gtx + grx - 2.14, system_loss: loss });
    // SPLAT!'s formula (engine/driver.cpp): rxp = erp / 10^((loss - 2.14)/10), dBm = 10log10(rxp*1000)
    const rxDbm = 10 * Math.log10((erp / 10 ** ((pathLossDb - 2.14) / 10)) * 1000);
    expect(rxDbm).toBeCloseTo(ptxDbm + gtx + grx - loss - pathLossDb, 6);
  });
});
