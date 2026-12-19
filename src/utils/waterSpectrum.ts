import {DISCOVERY_QUERIES} from '../data/discoveryQueries';
import type {SortAxis, SwimSite, WaterColorProfile, WaterType} from '../types/atlas';

export const TOTAL_SLOTS = 400;
export const AUTO_STATIC_TILE_CAP = 32; // Protects demo-key daily quota on initial load.

export function formatSlotId(index: number): string {
  return String(index).padStart(3, '0');
}

export function seededRandom(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453123;
  return x - Math.floor(x);
}

export function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(100, s)) / 100;
  const lig = Math.max(0, Math.min(100, l)) / 100;

  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lig - c / 2;

  let r = 0;
  let g = 0;
  let b = 0;

  if (hue < 60) {
    r = c;
    g = x;
  } else if (hue < 120) {
    r = x;
    g = c;
  } else if (hue < 180) {
    g = c;
    b = x;
  } else if (hue < 240) {
    g = x;
    b = c;
  } else if (hue < 300) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }

  const toHex = (n: number) =>
    Math.round((n + m) * 255)
      .toString(16)
      .padStart(2, '0');

  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function buildWaterColorProfile(
  seed: number,
  hueRange: [number, number],
  luminanceRange: [number, number],
  waterType: WaterType
): WaterColorProfile {
  const r1 = seededRandom(seed * 1.13);
  const r2 = seededRandom(seed * 2.71);
  const r3 = seededRandom(seed * 3.97);

  const hue = hueRange[0] + r1 * (hueRange[1] - hueRange[0]);
  const baseSat = waterType === 'pool' ? 68 : waterType === 'lagoon' ? 64 : 52;
  const saturation = baseSat + r2 * 20;
  const luminance = luminanceRange[0] + r3 * (luminanceRange[1] - luminanceRange[0]);

  return {
    hue,
    saturation,
    luminance,
    hex: hslToHex(hue, saturation, luminance),
    secondaryHex: hslToHex(hue - 10, Math.max(30, saturation - 8), Math.min(78, luminance + 14)),
    deepHex: hslToHex(hue + 14, Math.min(82, saturation + 6), Math.max(12, luminance - 22)),
  };
}

export function buildStaticSatelliteUrl(
  lat: number,
  lng: number,
  zoom: number,
  apiKey: string,
  size = 240
): string {
  const params = new URLSearchParams({
    center: `${lat.toFixed(6)},${lng.toFixed(6)}`,
    zoom: String(zoom),
    size: `${size}x${size}`,
    scale: '1',
    maptype: 'satellite',
    format: 'jpg',
    key: apiKey,
  });
  return `https://maps.googleapis.com/maps/api/staticmap?${params.toString()}`;
}

export function createInitialAtlasSlots(): SwimSite[] {
  const slots: SwimSite[] = [];
  for (let i = 1; i <= TOTAL_SLOTS; i++) {
    const queryIndex = Math.floor((i - 1) / 20) % DISCOVERY_QUERIES.length;
    const query = DISCOVERY_QUERIES[queryIndex];
    const seed = i * 17 + queryIndex * 31;
    slots.push({
      index: i,
      slotId: formatSlotId(i),
      placeId: null,
      name: `Water Cell ${formatSlotId(i)}`,
      regionLabel: query.regionLabel,
      address: '',
      lat: null,
      lng: null,
      waterType: query.waterType,
      recommendedZoom: query.recommendedZoom,
      color: buildWaterColorProfile(seed, query.hueRange, query.luminanceRange, query.waterType),
      staticImageUrl: null,
      tileStatus: 'pending',
      hasRealLocation: false,
      seed,
    });
  }
  return slots;
}

const WATER_TYPE_ORDER: Record<WaterType, number> = {
  lagoon: 0,
  pool: 1,
  sea_pool: 2,
  beach: 3,
};

export function compareSitesByAxis(a: SwimSite, b: SwimSite, axis: SortAxis): number {
  switch (axis) {
    case 'hue':
      if (Math.abs(a.color.hue - b.color.hue) > 0.1) return a.color.hue - b.color.hue;
      return b.color.luminance - a.color.luminance;
    case 'luminance':
      return b.color.luminance - a.color.luminance;
    case 'latitude': {
      const latA = a.lat ?? -999;
      const latB = b.lat ?? -999;
      if (latA === latB) return a.index - b.index;
      return latB - latA;
    }
    case 'waterType': {
      const typeDiff = WATER_TYPE_ORDER[a.waterType] - WATER_TYPE_ORDER[b.waterType];
      if (typeDiff !== 0) return typeDiff;
      return a.color.hue - b.color.hue;
    }
    case 'index':
    default:
      return a.index - b.index;
  }
}

export function formatCoords(lat: number | null, lng: number | null): string {
  if (lat === null || lng === null) return 'Awaiting satellite mapping';
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lng >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(4)}°${ns} ${Math.abs(lng).toFixed(4)}°${ew}`;
}
