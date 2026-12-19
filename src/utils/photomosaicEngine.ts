import type {WaterType} from '../types/atlas';

export const GRID_COLS = 32;
export const GRID_ROWS = 18;
export const MOSAIC_TILE_COUNT = GRID_COLS * GRID_ROWS; // 576 full-screen tiles
const TILE_PIXEL_SIZE = 96;

export interface AerialSourceSpec {
  id: string;
  url: string;
  waterType: WaterType;
  label: string;
  cropMin: number;
  cropMax: number;
}

export const AERIAL_SOURCES: AerialSourceSpec[] = [
  {
    id: 'pool',
    url: '/src/assets/images/aerial_pool_swimmers_1797696419313.jpg',
    waterType: 'pool',
    label: 'Olympic Pool',
    cropMin: 0.065,
    cropMax: 0.935,
  },
  {
    id: 'beach',
    url: '/src/assets/images/aerial_beach_swimmers_1797696419899.jpg',
    waterType: 'beach',
    label: 'Mediterranean Beach',
    cropMin: 0.01,
    cropMax: 0.99,
  },
  {
    id: 'ocean',
    url: '/src/assets/images/aerial_ocean_swimmers_1797696420356.jpg',
    waterType: 'beach',
    label: 'Open Water',
    cropMin: 0.01,
    cropMax: 0.99,
  },
  {
    id: 'lagoon',
    url: '/src/assets/images/aerial_lagoon_swimmers_1797696420779.jpg',
    waterType: 'lagoon',
    label: 'Lagoon & Rock Pool',
    cropMin: 0.04,
    cropMax: 0.96,
  },
];

export interface MosaicTileAsset {
  id: number;
  slotLabel: string; // "001".."576"
  sourceId: string;
  sourceLabel: string;
  waterType: WaterType;
  canvas: HTMLCanvasElement;
  previewDataUrl: string;
  r: number;
  g: number;
  b: number;
  luminance: number; // 0..255
  hue: number; // 0..360
  hex: string;
  homeCol: number;
  homeRow: number;
  currCol: number;
  currRow: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  offsetX: number;
  offsetY: number;
  rotation: number;
  targetRotation: number;
  scale: number;
  targetScale: number;
  swapFlash: number;
}

export interface BuiltMosaic {
  tiles: MosaicTileAsset[];
}

function seeded(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453123;
  return x - Math.floor(x);
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = url;
  });
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function rgbToHue(r: number, g: number, b: number): number {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  if (d === 0) return 0;
  let h = 0;
  if (max === rn) h = ((gn - bn) / d) % 6;
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return ((h * 60) + 360) % 360;
}

function measureCanvasColor(canvas: HTMLCanvasElement): {
  r: number;
  g: number;
  b: number;
  luminance: number;
  hue: number;
} {
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  if (!ctx) return {r: 20, g: 80, b: 120, luminance: 70, hue: 200};
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let count = 0;

  for (let i = 0; i < data.length; i += 16) {
    rSum += data[i];
    gSum += data[i + 1];
    bSum += data[i + 2];
    count++;
  }

  const r = rSum / Math.max(1, count);
  const g = gSum / Math.max(1, count);
  const b = bSum / Math.max(1, count);
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const hue = rgbToHue(r, g, b);
  return {r, g, b, luminance, hue};
}

/**
 * Slices 576 unique, crisp top-down aerial swimming photo tiles (144 from each of 4 aerial scenes)
 * to fill the entire widescreen viewport edge-to-edge with zero background swimmer overlay.
 * Initial home layout flows organically across a deep-to-bright water color gradient.
 */
export async function buildPhotomosaic(): Promise<BuiltMosaic> {
  const sourceImgs = await Promise.all(AERIAL_SOURCES.map((s) => loadImage(s.url)));

  const tiles: MosaicTileAsset[] = [];
  let idCounter = 0;

  // 12x12 stratified crops per source image -> 4 * 144 = 576 unique tiles
  for (let sIdx = 0; sIdx < AERIAL_SOURCES.length; sIdx++) {
    const spec = AERIAL_SOURCES[sIdx];
    const img = sourceImgs[sIdx];
    const imgW = img.naturalWidth || img.width;
    const imgH = img.naturalHeight || img.height;
    const usableW = (spec.cropMax - spec.cropMin) * imgW;
    const usableH = (spec.cropMax - spec.cropMin) * imgH;
    const originX = spec.cropMin * imgW;
    const originY = spec.cropMin * imgH;

    for (let gy = 0; gy < 12; gy++) {
      for (let gx = 0; gx < 12; gx++) {
        const seed = idCounter * 19 + sIdx * 97 + 13;
        const tileCanvas = document.createElement('canvas');
        tileCanvas.width = TILE_PIXEL_SIZE;
        tileCanvas.height = TILE_PIXEL_SIZE;
        const tCtx = tileCanvas.getContext('2d', {willReadFrequently: true})!;

        // Tighter varied aerial windows so tiny swimmers read crisply in every tile
        const windowFrac = 0.095 + seeded(seed * 1.7) * 0.075;
        const sw = usableW * windowFrac;
        const sh = usableH * windowFrac;

        const baseCx = originX + ((gx + 0.5) / 12) * usableW;
        const baseCy = originY + ((gy + 0.5) / 12) * usableH;
        const jitterX = (seeded(seed * 2.3) - 0.5) * usableW * 0.042;
        const jitterY = (seeded(seed * 3.1) - 0.5) * usableH * 0.042;

        const sx = Math.max(originX, Math.min(originX + usableW - sw, baseCx - sw * 0.5 + jitterX));
        const sy = Math.max(originY, Math.min(originY + usableH - sh, baseCy - sh * 0.5 + jitterY));

        const rotateSteps = Math.floor(seeded(seed * 4.7) * 4);
        const flipX = seeded(seed * 5.9) > 0.5 ? -1 : 1;

        tCtx.save();
        tCtx.translate(TILE_PIXEL_SIZE / 2, TILE_PIXEL_SIZE / 2);
        tCtx.rotate((rotateSteps * Math.PI) / 2);
        tCtx.scale(flipX, 1);
        tCtx.drawImage(
          img,
          sx,
          sy,
          sw,
          sh,
          -TILE_PIXEL_SIZE / 2,
          -TILE_PIXEL_SIZE / 2,
          TILE_PIXEL_SIZE,
          TILE_PIXEL_SIZE
        );
        tCtx.restore();

        const avg = measureCanvasColor(tileCanvas);
        tiles.push({
          id: idCounter,
          slotLabel: String(idCounter + 1).padStart(3, '0'),
          sourceId: spec.id,
          sourceLabel: spec.label,
          waterType: spec.waterType,
          canvas: tileCanvas,
          previewDataUrl: '',
          r: avg.r,
          g: avg.g,
          b: avg.b,
          luminance: avg.luminance,
          hue: avg.hue,
          hex: rgbToHex(avg.r, avg.g, avg.b),
          homeCol: 0,
          homeRow: 0,
          currCol: 0,
          currRow: 0,
          x: 0,
          y: 0,
          vx: 0,
          vy: 0,
          offsetX: 0,
          offsetY: 0,
          rotation: 0,
          targetRotation: 0,
          scale: 1,
          targetScale: 1,
          swapFlash: 0,
        });
        idCounter++;
      }
    }
  }

  // Assign natural resting home layout sorted as a flowing diagonal spectrum across the full screen
  const sorted = [...tiles].sort((a, b) => {
    const scoreA = a.hue * 0.55 + a.luminance * 0.8;
    const scoreB = b.hue * 0.55 + b.luminance * 0.8;
    return scoreA - scoreB;
  });

  // Sort destination cells diagonally from top-left to bottom-right for an organic oceanic sweep
  const cells: Array<{col: number; row: number; diag: number}> = [];
  for (let row = 0; row < GRID_ROWS; row++) {
    for (let col = 0; col < GRID_COLS; col++) {
      const diag = col / GRID_COLS + (row / GRID_ROWS) * 0.85;
      cells.push({col, row, diag});
    }
  }
  cells.sort((a, b) => a.diag - b.diag);

  const orderedTiles: MosaicTileAsset[] = new Array(MOSAIC_TILE_COUNT);
  for (let i = 0; i < MOSAIC_TILE_COUNT; i++) {
    const tile = sorted[i];
    const cell = cells[i];
    tile.homeCol = cell.col;
    tile.homeRow = cell.row;
    tile.currCol = cell.col;
    tile.currRow = cell.row;
    tile.x = cell.col;
    tile.y = cell.row;
    orderedTiles[cell.row * GRID_COLS + cell.col] = tile;
  }

  return {tiles: orderedTiles};
}

export function getTilePreviewUrl(tile: MosaicTileAsset): string {
  if (tile.previewDataUrl) return tile.previewDataUrl;
  tile.previewDataUrl = tile.canvas.toDataURL('image/jpeg', 0.92);
  return tile.previewDataUrl;
}
