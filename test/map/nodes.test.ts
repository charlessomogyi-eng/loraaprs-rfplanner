import { describe, expect, it } from 'vitest';
import { lastSeen, nodesGeoJSON, parseNodes } from '../../src/map/nodes.ts';

describe('known LoRa nodes', () => {
  const node = { call: 'N0CALL-10', type: 'igate' as const, lat: 45.1, lon: -100.2, last: 1000 };

  it('keeps usable entries and drops the rest', () => {
    expect(parseNodes({ nodes: [node, { call: 'X', lat: 'a', lon: 1 }, null] })).toEqual([node]);
    expect(() => parseNodes({ error: 'not found' })).toThrow();
  });

  it('makes map points in longitude, latitude order', () => {
    expect(nodesGeoJSON([node]).features[0].geometry.coordinates).toEqual([-100.2, 45.1]);
  });

  it('says how long ago a node was seen', () => {
    expect(lastSeen(1000, 1000_000 + 5 * 60_000)).toBe('5 min ago');
    expect(lastSeen(1000, 1000_000 + 3 * 3600_000)).toBe('3 h ago');
    expect(lastSeen(1000, 1000_000 + 4 * 86400_000)).toBe('4 days ago');
  });
});
