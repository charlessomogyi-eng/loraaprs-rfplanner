/* LoRa APRS presets for the planner forms.
 *
 * Replaces the Meshtastic Site Planner's device list (src/deviceProfiles.ts).
 *
 * Radio facts used here:
 *  - LoRa APRS runs on 433.775 MHz at SF12 / BW 125 kHz / CR 4/5.
 *  - Receiver sensitivity at SF12 / BW 125 kHz is about -137 dBm: Semtech
 *    SX1276/77/78/79 datasheet, LoRa receiver table, 125 kHz, low band
 *    (typical, 1% packet error). Real receivers in real noise do worse.
 *  - SF, BW and CR only change that sensitivity number. They do not change
 *    the terrain path loss, which depends on frequency, antenna heights,
 *    power, antenna gains and feedline loss.
 *  - Board powers: T3 V1.6.1 433 MHz uses an SX1278 (20 dBm); T-Deck Plus
 *    uses an SX1262 (22 dBm); T-Beam 1W has a PA rated 1 W (30 dBm; LILYGO lists a 433 MHz module for it, 400-520 MHz, max 32 dBm).
 */

export const LORA_APRS_FREQ_MHZ = 433.775;
export const LORA_APRS_SENSITIVITY_DBM = -137;

export interface BoardProfile {
  label: string;
  /** Transmit power in watts. */
  tx_power: number;
}

export const BOARDS: BoardProfile[] = [
  { label: 'Not sure (20 dBm, 100 mW, typical)', tx_power: 0.1 },
  { label: 'LILYGO T3 V1.6.1 (20 dBm, 100 mW)', tx_power: 0.1 },
  { label: 'LILYGO T-Deck Plus (22 dBm, 158 mW)', tx_power: 0.158 },
  { label: 'LILYGO T-Beam 1W, 433 MHz version (30 dBm, 1 W)', tx_power: 1.0 },
];

/** A role preset sets heights, gains and feedline loss for both ends. It
 * never moves the site or changes the transmit power (pick a board for that). */
export interface RolePreset {
  label: string;
  tx_height: number;
  tx_gain: number;
  rx_height: number;
  rx_gain: number;
  rx_loss: number;
}

export const ROLE_PRESETS: RolePreset[] = [
  { label: 'iGate on a house roof, 7 dBi, to car trackers', tx_height: 8, tx_gain: 7, rx_height: 1.5, rx_gain: 3, rx_loss: 1.5 },
  { label: 'iGate on a house roof, 7 dBi, to handheld trackers', tx_height: 8, tx_gain: 7, rx_height: 1.0, rx_gain: 3, rx_loss: 1.5 },
  { label: 'Low home iGate (attic or short mast), 3 dBi, to car trackers', tx_height: 5, tx_gain: 3, rx_height: 1.5, rx_gain: 3, rx_loss: 1 },
  { label: 'Tower or hilltop digipeater, 7 dBi, to car trackers', tx_height: 20, tx_gain: 7, rx_height: 1.5, rx_gain: 3, rx_loss: 2.5 },
];

/** dBm for a power in watts, rounded for display. */
export function wattsToDbm(w: number): number {
  return Math.round((10 * Math.log10(w) + 30) * 10) / 10;
}
