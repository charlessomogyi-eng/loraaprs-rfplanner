import { describe, it, expect } from 'vitest';
import type { StyleSpecification } from 'maplibre-gl';
import { prefixedBasemap, BASEMAP_PREFIX, BASEMAPS, DEFAULT_BASEMAP, emptyStyle } from '../src/map/styles';

describe('OpenFreeMap basemap prefixing', () => {
  const style = {
    version: 8,
    sources: { openmaptiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': '#000' } },
      { id: 'water', type: 'fill', source: 'openmaptiles', 'source-layer': 'water' },
    ],
  } as unknown as StyleSpecification;

  it('prefixes source ids, layer ids and layer source references', () => {
    const { sources, layers } = prefixedBasemap(style);
    expect(Object.keys(sources)).toEqual([`${BASEMAP_PREFIX}openmaptiles`]);
    expect(layers.map((l) => l.id)).toEqual([`${BASEMAP_PREFIX}background`, `${BASEMAP_PREFIX}water`]);
    expect((layers[1] as { source: string }).source).toBe(`${BASEMAP_PREFIX}openmaptiles`);
    expect((layers[1] as Record<string, unknown>)['source-layer']).toBe('water');
    expect('source' in layers[0]).toBe(false);
  });

  it('does not mutate the cached style', () => {
    prefixedBasemap(style);
    expect(style.layers[1].id).toBe('water');
  });

  it('has a valid default and keyless HTTPS style URLs', () => {
    expect(BASEMAPS[DEFAULT_BASEMAP]).toBeDefined();
    for (const url of Object.values(BASEMAPS)) expect(url).toMatch(/^https:\/\/tiles\.openfreemap\.org\/styles\//);
    expect(emptyStyle().glyphs).toContain('openfreemap');
  });
});
