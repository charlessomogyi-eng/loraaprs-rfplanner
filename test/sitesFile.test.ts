import { describe, it, expect } from 'vitest';
import { FILE_APP, MAX_FILE_SITES, parseSitesFile, sitesFileText } from '../src/sitesFile';
import type { SplatParams } from '../src/types';

const site = (name = 'Site 1', lat = 0, lon = 0): SplatParams => ({
  transmitter: { name, tx_lat: lat, tx_lon: lon, tx_power: 0.1, tx_freq: 433.775, tx_height: 8, tx_gain: 7 },
  receiver: { rx_sensitivity: -137, rx_height: 1.5, rx_gain: 3, rx_loss: 1.5 },
  environment: { radio_climate: 'continental_temperate', polarization: 'vertical', clutter_height: 1, ground_dielectric: 15, ground_conductivity: 0.005, atmosphere_bending: 301 },
  simulation: { situation_fraction: 95, time_fraction: 95, simulation_extent: 30, high_resolution: false },
  display: { color_scale: 'plasma', min_dbm: -137, max_dbm: -97, overlay_transparency: 50 },
});
const file = (sites: unknown[]) => JSON.stringify({ app: FILE_APP, version: 1, sites });
const names = (text: string) => {
  const r = parseSitesFile(text, site());
  return 'error' in r ? r : { names: r.sites.map((s) => s.transmitter.name), skipped: r.skipped };
};

describe('sites file', () => {
  it('round-trips the sites', () => {
    const list = [site('A', 39.7, -105), site('B', 39.8, -104.9)];
    expect(parseSitesFile(sitesFileText(list), site())).toEqual({ sites: list, skipped: 0 });
  });

  it.each(['not json', 'null', '[]', '{"sites":[]}', '{"app":"other","sites":[{}]}'])('refuses %s', (text) => {
    expect(parseSitesFile(text, site())).toHaveProperty('error');
  });

  it('skips sites that cannot be run, and counts them', () => {
    const noPower = site('No power', 40, -100);
    noPower.transmitter.tx_power = 0;
    const badClimate = site('Climate', 40, -100);
    badClimate.environment.radio_climate = 'toString';
    expect(names(file([site('Good', 40, -100), noPower, badClimate, site('Nowhere'), 'junk', null]))).toEqual({ names: ['Good'], skipped: 5 });
    expect(names(file([site('Nowhere')]))).toHaveProperty('error');
  });

  it('fills in what a file lacks and keeps the viewer\'s own colors', () => {
    const r = parseSitesFile(file([{ transmitter: { tx_lat: 40, tx_lon: -100 }, display: { color_scale: 'nonsense' } }]), site());
    if ('error' in r) throw new Error(r.error);
    expect(r.sites[0].receiver.rx_sensitivity).toBe(-137);
    expect(r.sites[0].display.color_scale).toBe('plasma');
  });

  it('stops at the limit', () => {
    const many = Array.from({ length: MAX_FILE_SITES + 3 }, (_, i) => site(`S${i}`, 40 + i / 100, -100));
    expect(names(file(many))).toMatchObject({ skipped: 3 });
  });
});
