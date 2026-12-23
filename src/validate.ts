/* Plain-language checks before a run, so a blank or impossible field gives a
 * clear message instead of an odd picture. Pure. Returns the first problem. */

import type { SplatParams } from './types';

type Check = [value: unknown, label: string, min: number, max: number, unit: string];

export function checkParams(p: SplatParams): string | null {
  const t = p.transmitter;
  const r = p.receiver;
  const e = p.environment;
  const s = p.simulation;
  const checks: Check[] = [
    [t.tx_lat, 'Latitude', -90, 90, 'degrees'],
    [t.tx_lon, 'Longitude', -180, 180, 'degrees'],
    [t.tx_power, 'Power', 0.001, 1500, 'W'],
    [t.tx_freq, 'Frequency', 20, 20000, 'MHz'],
    [t.tx_height, 'Antenna height', 0.5, 1000, 'm'],
    [t.tx_gain, 'Antenna gain', -20, 40, 'dBi'],
    [r.rx_height, 'Tracker height', 0, 1000, 'm'],
    [r.rx_gain, 'Tracker antenna', -20, 40, 'dBi'],
    [r.rx_loss, 'Total feedline loss', 0, 100, 'dB'],
    [r.rx_sensitivity, 'Sensitivity', -150, -30, 'dBm'],
    [e.clutter_height, 'Clutter height', 0, 100, 'm'],
    [e.ground_dielectric, 'Ground dielectric constant', 1, 100, ''],
    [e.ground_conductivity, 'Ground conductivity', 0, 10, 'S/m'],
    [e.atmosphere_bending, 'Atmospheric bending', 200, 500, 'N-units'],
    [s.situation_fraction, 'Situation fraction', 1, 100, '%'],
    [s.time_fraction, 'Time fraction', 1, 100, '%'],
    [s.simulation_extent, 'Max range', 1, s.high_resolution ? 70 : 150, 'km'],
  ];
  for (const [value, label, min, max, unit] of checks) {
    if (value === '' || value == null || !Number.isFinite(Number(value))) return `${label} is empty. Fill it in and run again.`;
    if (Number(value) < min || Number(value) > max)
      return `${label} must be between ${min} and ${max}${unit ? ' ' + unit : ''}.`;
  }
  return null;
}
