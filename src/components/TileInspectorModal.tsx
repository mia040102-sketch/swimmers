import {MapPin, X} from 'lucide-react';
import {Map as GoogleMap} from '@vis.gl/react-google-maps';
import type {SwimSite} from '../types/atlas';
import {getTilePreviewUrl, type MosaicTileAsset} from '../utils/photomosaicEngine';
import {formatCoords} from '../utils/waterSpectrum';

interface TileInspectorModalProps {
  tile: MosaicTileAsset;
  linkedSite: SwimSite | null;
  hasApiKey: boolean;
  onClose: () => void;
}

export function TileInspectorModal({
  tile,
  linkedSite,
  hasApiKey,
  onClose,
}: TileInspectorModalProps) {
  const previewUrl = getTilePreviewUrl(tile);
  const movedFromHome = tile.currCol !== tile.homeCol || tile.currRow !== tile.homeRow;
  const hasRealCoords = linkedSite && linkedSite.lat !== null && linkedSite.lng !== null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label={`Tile details ${tile.slotLabel}`}
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl overflow-hidden rounded-2xl border border-white/15 bg-[#0A0F16] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-3 text-xs text-[#94A3B8]">
            <span className="font-mono-tabular text-cyan-300">#{tile.slotLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="text-[#F0F4F8] font-medium">{tile.sourceLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">{tile.hex.toUpperCase()}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="rounded-lg p-1.5 text-[#94A3B8] transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="grid gap-0 md:grid-cols-2">
          {/* Enlarged crisp aerial tile */}
          <div className="relative aspect-square w-full bg-[#05070A]">
            <img
              src={previewUrl}
              alt={`Aerial photo ${tile.slotLabel} — ${tile.sourceLabel}`}
              className="h-full w-full object-cover"
              referrerPolicy="no-referrer"
            />
          </div>

          {/* Accession metadata + real Google Maps satellite link view */}
          <div className="flex flex-col justify-between p-5 sm:p-6">
            <div>
              <h2 className="font-display text-2xl font-medium text-[#F0F4F8]">
                Swimmer Tile {tile.slotLabel}
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-[#94A3B8]">
                One of 576 aerial photographs of people swimming spanning the full width of the screen.
                {movedFromHome
                  ? ' Your movement in front of the camera shifted this tile away from its original position.'
                  : ' This tile is currently in its original place within the water color gradient.'}
              </p>

              <dl className="mt-5 grid grid-cols-2 gap-y-3 border-t border-white/10 pt-4 text-xs">
                <div>
                  <dt className="text-[#64748B]">Original Position</dt>
                  <dd className="font-mono-tabular mt-0.5 text-[#E2E8F0]">
                    Row {tile.homeRow + 1} · Col {tile.homeCol + 1}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#64748B]">Current Position</dt>
                  <dd className="font-mono-tabular mt-0.5 text-cyan-300">
                    Row {tile.currRow + 1} · Col {tile.currCol + 1}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#64748B]">Average Luminance</dt>
                  <dd className="font-mono-tabular mt-0.5 text-[#E2E8F0]">
                    {Math.round(tile.luminance)} / 255
                  </dd>
                </div>
                <div>
                  <dt className="text-[#64748B]">Dominant Hue</dt>
                  <dd className="mt-0.5 flex items-center gap-2 font-mono-tabular text-[#E2E8F0]">
                    <span
                      className="inline-block h-3 w-3 rounded-[2px] border border-white/30"
                      style={{backgroundColor: tile.hex}}
                    />
                    {tile.hex.toUpperCase()}
                  </dd>
                </div>
              </dl>
            </div>

            {hasApiKey && hasRealCoords && linkedSite && (
              <div className="mt-5 overflow-hidden rounded-xl border border-white/10">
                <div className="h-32 w-full bg-[#05070A]">
                  <GoogleMap
                    defaultCenter={{lat: linkedSite.lat as number, lng: linkedSite.lng as number}}
                    defaultZoom={18}
                    mapTypeId="satellite"
                    internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                    disableDefaultUI={true}
                    gestureHandling="none"
                    style={{width: '100%', height: '100%'}}
                  />
                </div>
                <div className="flex items-center justify-between bg-[#0C1219] px-3 py-2 text-[11px] text-[#94A3B8]">
                  <span className="flex min-w-0 items-center gap-1.5 truncate">
                    <MapPin className="h-3 w-3 shrink-0 text-cyan-300" aria-hidden="true" />
                    <span className="truncate">{linkedSite.name}</span>
                  </span>
                  <span className="font-mono-tabular shrink-0 text-[10px]">
                    {formatCoords(linkedSite.lat, linkedSite.lng)}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
