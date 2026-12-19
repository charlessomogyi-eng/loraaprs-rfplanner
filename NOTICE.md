# Notice of modifications

LoRa APRS RF Planner is a modified version of the Meshtastic Site Planner,
https://github.com/meshtastic/meshtastic-site-planner, imported at upstream
commit 8cba3cd (2026-11-21). Both are licensed under the GNU General Public
License version 3. SPLAT! (https://www.qsl.net/kd2bd/splat.html), by John A.
Magliacane, KD2BD, is used unmodified as a git submodule under the GPL v2 or
later.

Modified by Charlie Somogyi, K2GIA, for loraaprs.io, starting 2026-12-19.

## Changes from upstream

- Branding: Meshtastic name, logo, icons, social images and pin replaced with
  the loraaprs.io look (dark and amber). The upstream GitHub Pages deploy
  workflow, Docker Compose stack, CNAME and Copilot instructions were removed.
- Presets: the Meshtastic device list is replaced by LoRa APRS role presets
  (iGate or digipeater to car or handheld tracker) and board powers (T3 V1.6.1,
  T-Deck Plus, T-Beam 1W). Defaults are 433.775 MHz and -137 dBm.
- Power math (input layer only, engine unchanged): the antenna gain in dBi is
  now converted to ERP (minus 2.14 dB) before it reaches SPLAT!, which adds
  2.14 dB itself; and the receiving antenna gain is now included in area
  coverage, not only in the point-to-point tool.
- Legend and contour popups show dB of margin above the receiver sensitivity.
- Basemaps: Esri and Stadia raster tiles replaced by OpenFreeMap vector styles.
- UI text: notes that the prediction is terrain only, explains what SF, BW and
  CR change, and credits upstream, SPLAT!, the terrain data and the license.
