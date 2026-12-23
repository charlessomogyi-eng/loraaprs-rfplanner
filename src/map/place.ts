/* Reads a typed location that needs no place search: coordinates
 * ("40.35, -74.66") or a Maidenhead grid square ("FN20qi"). Pure. */

export interface TypedPlace {
  label: string;
  lat: number;
  lon: number;
  /** Map zoom that suits how precise the text was. */
  zoom: number;
}

const COORDS = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*°?\s*([NS])?\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*°?\s*([EW])?\s*$/i;
const GRID = /^\s*([A-R]{2})([0-9]{2})(?:([A-X]{2})([0-9]{2})?)?\s*$/i;

export function parsePlace(text: string): TypedPlace | null {
  const c = COORDS.exec(text);
  if (c) {
    const lat = c[2]?.toUpperCase() === 'S' ? -Math.abs(Number(c[1])) : Number(c[1]);
    const lon = c[4]?.toUpperCase() === 'W' ? -Math.abs(Number(c[3])) : Number(c[3]);
    // Two bare whole numbers are more likely part of an address than a position.
    if (!/[.,;°NSEW]/i.test(text)) return null;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    return { label: `${lat}, ${lon}`, lat, lon, zoom: 13 };
  }
  const g = GRID.exec(text);
  if (g) {
    const at = (s: string, i: number) => s.toUpperCase().charCodeAt(i) - 65;
    let lon = at(g[1], 0) * 20 - 180 + Number(g[2][0]) * 2;
    let lat = at(g[1], 1) * 10 - 90 + Number(g[2][1]);
    let w = 2;
    let h = 1;
    if (g[3]) {
      w = 5 / 60;
      h = 2.5 / 60;
      lon += at(g[3], 0) * w;
      lat += at(g[3], 1) * h;
    }
    if (g[4]) {
      w /= 10;
      h /= 10;
      lon += Number(g[4][0]) * w;
      lat += Number(g[4][1]) * h;
    }
    const grid = g[1].toUpperCase() + g[2] + (g[3]?.toLowerCase() ?? '') + (g[4] ?? '');
    return { label: `Grid ${grid}`, lat: lat + h / 2, lon: lon + w / 2, zoom: g[4] ? 14 : g[3] ? 12 : 8 };
  }
  return null;
}
