# LoRa APRS RF Planner

A free, open-source coverage planner for LoRa APRS (433.775 MHz by default, any frequency from 20 MHz to 20 GHz). Pick a spot for an iGate or digipeater, set the antenna height, gain, power and feedline loss, and see where a tracker at car or hand height should be able to work with it.

Live at **https://loraaprs.io/rfplanner/** (part of [loraaprs.io](https://loraaprs.io)). How to use it: **https://loraaprs.io/rfplanner/guide/**.

Everything runs in your browser: terrain is downloaded straight from AWS Open Data, and the propagation model runs locally in WebAssembly. There is no account and no API key. The only thing fetched from our own server is the optional list of known LoRa APRS nodes, when you turn it on.

## Based on the Meshtastic Site Planner

This is a modified version of the [Meshtastic Site Planner](https://github.com/meshtastic/meshtastic-site-planner) (GPL-3.0). The propagation engine is SPLAT!'s ITM/Longley-Rice code by John A. Magliacane, KD2BD (GPL v2 or later), used unmodified. See [NOTICE.md](NOTICE.md) for what was changed, and [UPSTREAM-README.md](UPSTREAM-README.md), [ARCHITECTURE.md](ARCHITECTURE.md) and [TESTING.md](TESTING.md) for the upstream technical documentation.

This project is not affiliated with or endorsed by Meshtastic.

## Read the map honestly

- It is a model, not a guarantee. Only terrain is modeled: trees, buildings and local noise are not, so real coverage is usually smaller.
- The legend shows dB of margin above the receiver sensitivity (about -137 dBm for LoRa APRS at SF12 / 125 kHz). Near 0 dB is the edge; 10 dB or more is a solid link.
- Find repeater spots: for two stations too far apart to hear each other, it looks for places where one or two repeaters could join them (up to 100 km end to end). It runs in your browser like everything else, and knows terrain only.
- Several sites: every site you run stays on the map, and Show overlap colors the ground by how many of them reach it. Sites are kept in your own browser, not on a server; Save to file moves them to another device.
- Spreading factor, bandwidth and coding rate only move the sensitivity cutoff. They do not change the path loss over terrain.
- Checking predictions against reality is the job of the [Wardriver](https://loraaprs.io/wardriver/), which is now in beta.

## Building

Requirements: Git, Node.js 20+ and pnpm.

```bash
git clone --recurse-submodules https://github.com/charlessomogyi-eng/loraaprs-rfplanner
cd loraaprs-rfplanner
pnpm i
pnpm dev      # development server
pnpm test     # golden-parity, terrain and engine tests
pnpm build    # static site in dist/
```

The output in `dist/` is a fully static site with relative paths, so it works under a subpath such as `/rfplanner/`.

## Data and services

- Terrain: SRTM, courtesy of the U.S. Geological Survey, served from the AWS Open Data terrain tiles.
- Place search: OpenStreetMap Nominatim, with Photon by komoot as the backup. Coordinates and grid squares need neither.
- Basemaps: [OpenFreeMap](https://openfreemap.org), © OpenMapTiles, data from OpenStreetMap.
- Place search: OpenStreetMap Nominatim, searched only when you press Enter, per its [usage policy](https://operations.osmfoundation.org/policies/nominatim/).

## License

GPL-3.0, see [LICENSE](LICENSE). SPLAT! is included as a git submodule under its own GPL license.

## Checks

- `.github/workflows/ci.yml` runs the tests and the build on every push.
- `.github/workflows/watch.yml` opens the live planner in a real browser every hour and after every push, runs one prediction and compares it with a known answer (`test/live/live_check.py`). The last result is on the `live-check-log` branch.
