import * as Cesium from 'cesium';
import type { AltitudeLimit } from '../types';

// ── Altitude helpers ──

export function convertAltitudeToMeters(altitudeLimit: AltitudeLimit | null | undefined): number {
  if (!altitudeLimit) return 0;

  let altitudeInMeters: number;

  switch (altitudeLimit.unit) {
    case 0: // feet
    case 1: // feet
      altitudeInMeters = altitudeLimit.value * 0.3048;
      break;
    case 6: // flight level
      altitudeInMeters = altitudeLimit.value * 100 * 0.3048;
      break;
    default:
      console.warn(`Unknown altitude unit: ${altitudeLimit.unit}, value: ${altitudeLimit.value}`);
      altitudeInMeters = altitudeLimit.value * 0.3048;
  }

  return altitudeInMeters;
}

export function formatAltitudeInfo(
  lowerLimit: AltitudeLimit | null | undefined,
  upperLimit: AltitudeLimit | null | undefined,
): string {
  if (!lowerLimit || !upperLimit) return '';

  const formatAlt = (limit: AltitudeLimit): string => {
    if (limit.unit === 6) return `FL${limit.value}`;
    if (limit.unit === 1) return `${limit.value}m`;
    return `${limit.value}ft`;
  };

  return `(${formatAlt(lowerLimit)} - ${formatAlt(upperLimit)})`;
}

export function getAltitudeUnitString(unit: number | undefined): string {
  switch (unit) {
    case 0:
    case 1:
      return 'ft';
    case 6:
      return 'FL';
    default:
      return 'm';
  }
}

export function getReferenceString(referenceDatum: number | undefined): string {
  switch (referenceDatum) {
    case 0: return 'MSL';
    case 1: return 'GND';
    case 2: return 'STD';
    default: return '';
  }
}

// ── Color helpers ──

export function getAirspaceColor(type: number, icaoClass?: number): Cesium.Color {
  if (icaoClass !== undefined) {
    switch (icaoClass) {
      case 0: return Cesium.Color.RED;
      case 1: return Cesium.Color.ORANGE;
      case 2: return Cesium.Color.MAGENTA;
      case 3: return Cesium.Color.BLUE;
      case 4: return Cesium.Color.CYAN;
      case 5: return Cesium.Color.YELLOW;
      case 6: return Cesium.Color.GREEN;
      case 8: return Cesium.Color.fromBytes(255, 100, 100);
      default: return Cesium.Color.GRAY;
    }
  }

  switch (type) {
    case 1: return Cesium.Color.fromBytes(255, 150, 0);
    case 2: return Cesium.Color.fromBytes(255, 0, 0);
    case 3: return Cesium.Color.fromBytes(180, 0, 0);
    case 4: return Cesium.Color.fromBytes(0, 150, 255);
    case 5: return Cesium.Color.fromBytes(255, 255, 0);
    default: return Cesium.Color.YELLOW;
  }
}

// ── Airspace type / class names ──

const AIRSPACE_TYPE_NAMES: Record<number, string> = {
  0: 'Other', 1: 'Restricted', 2: 'Danger', 3: 'Prohibited', 4: 'CTR',
  5: 'TMZ', 6: 'RMZ', 7: 'TMA', 8: 'TRA', 9: 'TSA', 10: 'FIR',
  11: 'UIR', 12: 'ADIZ', 13: 'ATZ', 14: 'MATZ', 15: 'Airway',
  16: 'MTR', 17: 'Alert Area', 18: 'Warning Area', 19: 'Protected Area',
  20: 'HTZ', 21: 'Gliding Sector', 22: 'TRP', 23: 'TIZ', 24: 'TIA',
  25: 'MRT', 26: 'TFR', 27: 'VFR Sector', 28: 'FIS Sector',
  29: 'ADVU', 30: 'AMA', 31: 'ASR', 32: 'ADR', 33: 'Radio Mandatory Zone',
};

export function getAirspaceTypeName(type: number): string {
  return AIRSPACE_TYPE_NAMES[type] ?? `Type ${type}`;
}

const ICAO_CLASS_NAMES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'Unclassified', 'Restricted'];

export function getICAOClassName(icaoClass: number | undefined): string {
  if (icaoClass === undefined) return 'Unknown';
  return ICAO_CLASS_NAMES[icaoClass] ?? 'Unknown';
}
