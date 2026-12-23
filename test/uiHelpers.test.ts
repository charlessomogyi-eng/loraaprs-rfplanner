import { describe, expect, it } from 'vitest';

import { feetHint, kmMi, milesHint, statsNote, statsText, uniqueName } from '../src/format';
import { parsePlace } from '../src/map/place';
import { checkParams } from '../src/validate';
import { friendlyError } from '../src/errors';
import { TerrainError } from '../src/terrain/TerrainService';
import type { SplatParams } from '../src/types';

const params = (): SplatParams => ({
  transmitter: { name: 'A', tx_lat: 40, tx_lon: -75, tx_power: 0.1, tx_freq: 439.9125, tx_height: 8, tx_gain: 7 },
  receiver: { rx_sensitivity: -137, rx_height: 1.5, rx_gain: 3, rx_loss: 1.5 },
  environment: { radio_climate: 'continental_temperate', polarization: 'vertical', clutter_height: 1, ground_dielectric: 15, ground_conductivity: 0.005, atmosphere_bending: 301 },
  simulation: { situation_fraction: 95, time_fraction: 95, simulation_extent: 30, high_resolution: false },
  display: { color_scale: 'plasma', min_dbm: -137, max_dbm: -97, overlay_transparency: 50 },
});

describe('parsePlace', () => {
  it.each([
    ['40.35, -74.66', 40.35, -74.66],
    ['40.35 -74.66', 40.35, -74.66],
    ['40.35N 74.66W', 40.35, -74.66],
    ['33.9° S, 18.4° E', -33.9, 18.4],
  ])('reads coordinates %s', (text, lat, lon) => {
    const p = parsePlace(text)!;
    expect(p.lat).toBeCloseTo(lat);
    expect(p.lon).toBeCloseTo(lon);
  });
  it('reads grid squares at their centre', () => {
    // W1AW, Newington CT, is in FN31pr (41.7148, -72.7272).
    const p = parsePlace('fn31PR')!;
    expect(p.label).toBe('Grid FN31pr');
    expect(Math.abs(p.lat - 41.7148)).toBeLessThan(2.5 / 60);
    expect(Math.abs(p.lon + 72.7272)).toBeLessThan(5 / 60);
    expect(parsePlace('FN31')!.lat).toBeCloseTo(41.5);
    expect(parsePlace('FN31')!.lon).toBeCloseTo(-73);
  });
  it.each(['Princeton', '12 34', 'London, UK', '95.1, 10', 'ZZ99', ''])('leaves %s to the place search', (t) => {
    expect(parsePlace(t)).toBeNull();
  });
});

describe('checkParams', () => {
  it('accepts a normal setup', () => expect(checkParams(params())).toBeNull());
  it('names an empty field', () => {
    const p = params();
    (p.transmitter as { tx_height: unknown }).tx_height = '';
    expect(checkParams(p)).toMatch(/Antenna height is empty/);
  });
  it('limits the range for 30 m terrain', () => {
    const p = params();
    p.simulation.simulation_extent = 100;
    expect(checkParams(p)).toBeNull();
    p.simulation.high_resolution = true;
    expect(checkParams(p)).toMatch(/between 1 and 70 km/);
  });
  it('refuses zero power', () => {
    const p = params();
    p.transmitter.tx_power = 0;
    expect(checkParams(p)).toMatch(/Power/);
  });
});

describe('texts', () => {
  const stats = { thresholdDbm: -137, areaKm2: 812.4, maxRangeKm: 24.1, coveredFraction: 0.3 };
  it('shows both unit systems', () => {
    expect(kmMi(24.1)).toBe('24 km (15 mi)');
    expect(feetHint(8)).toBe('= 26 ft');
    expect(feetHint('')).toBe('');
    expect(milesHint(30)).toBe('= 19 mi');
    expect(statsText(stats)).toBe('Covers 812 km² (314 mi²), reaches 24 km (15 mi).');
    expect(statsText({ ...stats, areaKm2: 0 })).toMatch(/No coverage/);
  });
  it('warns about the plot edge and missing terrain', () => {
    expect(statsNote(stats, 30, 2)).toBe('');
    expect(statsNote({ ...stats, maxRangeKm: 29.9 }, 30, 2)).toMatch(/edge of the 30 km plot/);
    expect(statsNote(stats, 30, 0)).toMatch(/No terrain data/);
  });
  it('numbers repeated names', () => {
    expect(uniqueName('Princeton', [])).toBe('Princeton');
    expect(uniqueName('Princeton', ['Princeton', 'Princeton (2)'])).toBe('Princeton (3)');
  });
  it('explains errors', () => {
    expect(friendlyError(new TerrainError('N40W075', 'download failed'))).toMatch(/did not download.*N40W075/);
    expect(friendlyError(new TypeError('Failed to fetch dynamically imported module: x'))).toMatch(/Reload the page/);
    expect(friendlyError(new RangeError('Array buffer allocation failed'))).toMatch(/memory/);
  });
});
