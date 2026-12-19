export type WaterType = 'pool' | 'beach' | 'sea_pool' | 'lagoon';

export type AtlasMode = 'grid' | 'spectrum' | 'map' | 'about';

export type SortAxis = 'index' | 'hue' | 'luminance' | 'latitude' | 'waterType';

export type WaterFilter = 'all' | WaterType;

export type TileStatus = 'pending' | 'ready' | 'loading' | 'loaded' | 'fallback';

export type StrokeStyle = 'glide' | 'freestyle' | 'breaststroke';

export type CameraTrackingMode =
  | 'idle'
  | 'requesting'
  | 'active-landmarks'
  | 'active-motion'
  | 'pointer-fallback'
  | 'denied';

export interface WaterColorProfile {
  hue: number; // 0-360
  saturation: number; // 0-100
  luminance: number; // 0-100
  hex: string;
  secondaryHex: string;
  deepHex: string;
}

export interface SwimSite {
  index: number; // 1..400
  slotId: string; // e.g. "001"
  placeId: string | null;
  name: string;
  regionLabel: string;
  address: string;
  lat: number | null;
  lng: number | null;
  waterType: WaterType;
  recommendedZoom: number;
  color: WaterColorProfile;
  staticImageUrl: string | null;
  tileStatus: TileStatus;
  hasRealLocation: boolean;
  seed: number;
}

export interface HandFrameSignal {
  mode: CameraTrackingMode;
  leftHand: {x: number; y: number; active: boolean} | null;
  rightHand: {x: number; y: number; active: boolean} | null;
  strokeImpulse: number; // 0..1 instantaneous stroke strength
  strokeStyle: StrokeStyle;
  steering: number; // -1 (left) .. +1 (right)
  energyLeft: number; // 0..1
  energyRight: number; // 0..1
  cadenceSpm: number; // strokes per minute
  timestamp: number;
}

export interface DiscoveryQuery {
  id: string;
  textQuery: string;
  regionLabel: string;
  waterType: WaterType;
  recommendedZoom: number;
  hueRange: [number, number];
  luminanceRange: [number, number];
}
