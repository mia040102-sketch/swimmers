import {useEffect, useMemo, useState} from 'react';
import {AdvancedMarker, Map as GoogleMap, useMap} from '@vis.gl/react-google-maps';
import {Camera, X} from 'lucide-react';
import {WATER_TYPE_LABELS} from '../data/discoveryQueries';
import type {SwimSite, WaterFilter} from '../types/atlas';
import {formatCoords} from '../utils/waterSpectrum';

interface GeographicMapViewProps {
  sites: SwimSite[];
  waterFilter: WaterFilter;
  onFilterChange: (filter: WaterFilter) => void;
  onEnterSwimmerStage: (site: SwimSite) => void;
  hasApiKey: boolean;
}

const FILTER_OPTIONS: WaterFilter[] = ['all', 'pool', 'beach', 'sea_pool', 'lagoon'];

function MapFocusHelper({focusedSite}: {focusedSite: SwimSite | null}) {
  const map = useMap();
  const focusKey = focusedSite?.index ?? null;
  const lat = focusedSite?.lat ?? null;
  const lng = focusedSite?.lng ?? null;

  useEffect(() => {
    if (!map || focusKey === null || lat === null || lng === null) return;
    map.panTo({lat, lng});
  }, [map, focusKey, lat, lng]);

  return null;
}

export function GeographicMapView({
  sites,
  waterFilter,
  onFilterChange,
  onEnterSwimmerStage,
  hasApiKey,
}: GeographicMapViewProps) {
  const [selectedSite, setSelectedSite] = useState<SwimSite | null>(null);

  const mappableSites = useMemo(() => {
    return sites.filter((site) => {
      if (site.lat === null || site.lng === null) return false;
      if (waterFilter !== 'all' && site.waterType !== waterFilter) return false;
      return true;
    });
  }, [sites, waterFilter]);

  return (
    <main className="relative h-[calc(100vh-4rem)] min-h-[520px] w-full overflow-hidden bg-[#05070A]">
      {hasApiKey ? (
        <GoogleMap
          defaultCenter={{lat: 32.0853, lng: 34.7818}}
          defaultZoom={3}
          mapTypeId="satellite"
          mapId="DEMO_MAP_ID"
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          gestureHandling="greedy"
          disableDefaultUI={false}
          streetViewControl={false}
          fullscreenControl={false}
          mapTypeControl={true}
          style={{width: '100%', height: '100%'}}
        >
          <MapFocusHelper focusedSite={selectedSite} />
          {mappableSites.map((site) => {
            const isSelected = selectedSite?.index === site.index;
            return (
              <AdvancedMarker
                key={site.slotId}
                position={{lat: site.lat as number, lng: site.lng as number}}
                title={`${site.slotId} · ${site.name}`}
                onClick={() => setSelectedSite(site)}
              >
                <div
                  style={{
                    backgroundColor: site.color.hex,
                    boxShadow: isSelected
                      ? `0 0 0 4px rgba(34, 211, 238, 0.45), 0 0 22px ${site.color.secondaryHex}`
                      : `0 0 12px ${site.color.hex}`,
                  }}
                  className={`rounded-full border border-white/80 transition-transform duration-150 ${
                    isSelected ? 'h-5 w-5 scale-125' : 'h-3 w-3 hover:scale-150'
                  }`}
                />
              </AdvancedMarker>
            );
          })}
        </GoogleMap>
      ) : (
        <div className="flex h-full items-center justify-center p-8 text-center">
          <p className="max-w-md text-sm text-[#94A3B8]">
            The global satellite map will appear here once a Google Maps Platform key is active.
          </p>
        </div>
      )}

      {/* Top filter overlay */}
      <div className="pointer-events-none absolute inset-x-4 top-4 z-10 flex flex-wrap items-center justify-between gap-3">
        <div className="pointer-events-auto inline-flex items-center gap-1 rounded-lg border border-white/15 bg-[#05070A]/85 p-1 backdrop-blur-md">
          {FILTER_OPTIONS.map((filter) => {
            const active = waterFilter === filter;
            return (
              <button
                key={filter}
                type="button"
                onClick={() => onFilterChange(filter)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-cyan-400/20 text-cyan-200'
                    : 'text-[#CBD5E1] hover:text-white'
                }`}
              >
                {WATER_TYPE_LABELS[filter]}
              </button>
            );
          })}
        </div>

        <div className="rounded-lg border border-white/15 bg-[#05070A]/85 px-3.5 py-2 text-xs text-[#E2E8F0] backdrop-blur-md">
          <span className="font-mono-tabular text-cyan-300">{mappableSites.length}</span> swimming sites shown
        </div>
      </div>

      {/* Selected site curatorial strip */}
      {selectedSite && (
        <div className="absolute bottom-6 left-4 right-4 z-20 mx-auto max-w-xl rounded-xl border border-white/15 bg-[#05070A]/92 p-4 shadow-2xl backdrop-blur-md sm:p-5">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#94A3B8]">
                <span className="font-mono-tabular text-cyan-300">{selectedSite.slotId}</span>
                <span aria-hidden="true">·</span>
                <span>{WATER_TYPE_LABELS[selectedSite.waterType]}</span>
                <span aria-hidden="true">·</span>
                <span>{selectedSite.regionLabel}</span>
              </div>
              <h2 className="font-display mt-1 truncate text-xl font-medium text-[#F0F4F8]">
                {selectedSite.name}
              </h2>
              <p className="font-mono-tabular mt-1 text-xs text-[#94A3B8]">
                {formatCoords(selectedSite.lat, selectedSite.lng)}
              </p>
            </div>

            <button
              type="button"
              onClick={() => setSelectedSite(null)}
              aria-label="Close site details"
              className="rounded-lg p-1.5 text-[#94A3B8] transition-colors hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-4 flex items-center justify-between gap-4 border-t border-white/10 pt-3.5">
            <span className="truncate text-xs text-[#94A3B8]">
              {selectedSite.address || selectedSite.regionLabel}
            </span>
            <button
              type="button"
              onClick={() => onEnterSwimmerStage(selectedSite)}
              className="inline-flex items-center gap-2 rounded-lg bg-cyan-400 px-4 py-2 text-xs font-semibold text-[#041016] whitespace-nowrap shrink-0 transition-colors hover:bg-cyan-300"
            >
              <Camera className="h-3.5 w-3.5" aria-hidden="true" />
              Dive & Swim Here
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
