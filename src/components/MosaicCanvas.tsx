import {useMemo} from 'react';
import {Download, Layers, Sparkles} from 'lucide-react';
import {SORT_AXIS_LABELS, WATER_TYPE_LABELS} from '../data/discoveryQueries';
import type {SortAxis, SwimSite, WaterFilter} from '../types/atlas';
import {compareSitesByAxis} from '../utils/waterSpectrum';
import {MosaicTile} from './MosaicTile';

interface MosaicCanvasProps {
  sites: SwimSite[];
  mode: 'grid' | 'spectrum';
  sortAxis: SortAxis;
  waterFilter: WaterFilter;
  discoveredCount: number;
  staticLoadedCount: number;
  requestedStaticIndices: Set<number>;
  isDiscovering: boolean;
  completedQueries: number;
  totalQueries: number;
  onSortChange: (axis: SortAxis) => void;
  onFilterChange: (filter: WaterFilter) => void;
  onSelectSite: (site: SwimSite) => void;
  onLoadMoreSites: () => void;
  onLoadMoreSatelliteTiles: () => void;
  onRequestTileLoad: (index: number) => void;
  onStaticLoadResult: (index: number, status: 'loaded' | 'fallback') => void;
  onLaunchCameraStage: () => void;
}

const SORT_OPTIONS: SortAxis[] = ['index', 'hue', 'luminance', 'latitude', 'waterType'];
const FILTER_OPTIONS: WaterFilter[] = ['all', 'pool', 'beach', 'sea_pool', 'lagoon'];

export function MosaicCanvas({
  sites,
  mode,
  sortAxis,
  waterFilter,
  discoveredCount,
  staticLoadedCount,
  requestedStaticIndices,
  isDiscovering,
  completedQueries,
  totalQueries,
  onSortChange,
  onFilterChange,
  onSelectSite,
  onLoadMoreSites,
  onLoadMoreSatelliteTiles,
  onRequestTileLoad,
  onStaticLoadResult,
  onLaunchCameraStage,
}: MosaicCanvasProps) {
  const effectiveSort: SortAxis = mode === 'spectrum' && sortAxis === 'index' ? 'hue' : sortAxis;

  const sortedSites = useMemo(() => {
    const copy = [...sites];
    copy.sort((a, b) => compareSitesByAxis(a, b, effectiveSort));
    return copy;
  }, [sites, effectiveSort]);

  const hasMoreQueries = completedQueries < totalQueries;
  const availableToLoadStatic = sites.filter(
    (s) => s.hasRealLocation && !requestedStaticIndices.has(s.index) && s.tileStatus !== 'fallback'
  ).length;

  return (
    <main className="mx-auto max-w-[1440px] px-4 pb-16 pt-8 sm:px-6 lg:px-8">
      {/* Quiet curatorial intro row */}
      <section className="mb-8 flex flex-col gap-6 border-b border-[var(--border)] pb-8 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-2xl">
          <p className="text-xs font-medium tracking-wider uppercase text-cyan-300/90">
            Interactive Satellite Exhibition
          </p>
          <h1
            className="font-display mt-2 text-3xl font-medium leading-tight text-[#F0F4F8] sm:text-5xl"
            style={{textWrap: 'balance'}}
          >
            {mode === 'grid'
              ? '400 Swimming Sites from Above'
              : 'Global Water Hue Spectrum'}
          </h1>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-[#94A3B8] sm:text-base">
            A live mosaic of real pools, beaches, and lagoons from Google Maps. Click any tile to
            open a live satellite view where hand movements drive a swimmer through the water.
          </p>
        </div>

        {/* Clean unboxed metadata summary */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#94A3B8] sm:text-sm">
          <span>
            <span className="font-mono-tabular text-[#F0F4F8]">{sites.length}</span> mosaic cells
          </span>
          <span aria-hidden="true" className="text-white/20">·</span>
          <span>
            <span className="font-mono-tabular text-[#F0F4F8]">{discoveredCount}</span> mapped locations
          </span>
          <span aria-hidden="true" className="text-white/20">·</span>
          <span>
            <span className="font-mono-tabular text-cyan-300">{staticLoadedCount}</span> satellite tiles loaded
          </span>
        </div>
      </section>

      {/* Interactive workspace toolbar */}
      <section className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          {/* Water type filter segmented buttons */}
          <div
            className="inline-flex items-center gap-1 rounded-lg bg-[#0C1219] p-1 border border-[var(--border)]"
            role="group"
            aria-label="Filter by water type"
          >
            {FILTER_OPTIONS.map((filter) => {
              const active = waterFilter === filter;
              return (
                <button
                  key={filter}
                  type="button"
                  onClick={() => onFilterChange(filter)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-[#182534] text-[#F0F4F8]'
                      : 'text-[#94A3B8] hover:text-[#E2E8F0]'
                  }`}
                >
                  {WATER_TYPE_LABELS[filter]}
                </button>
              );
            })}
          </div>

          {/* Sort axis segmented buttons */}
          <div
            className="inline-flex items-center gap-1 rounded-lg bg-[#0C1219] p-1 border border-[var(--border)]"
            role="group"
            aria-label="Sort tiles"
          >
            {SORT_OPTIONS.map((axis) => {
              const active = effectiveSort === axis;
              return (
                <button
                  key={axis}
                  type="button"
                  onClick={() => onSortChange(axis)}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-cyan-400/15 text-cyan-200'
                      : 'text-[#94A3B8] hover:text-[#E2E8F0]'
                  }`}
                >
                  {SORT_AXIS_LABELS[axis]}
                </button>
              );
            })}
          </div>
        </div>

        {/* Batch discovery & satellite tile loading controls */}
        <div className="flex flex-wrap items-center gap-2.5">
          {hasMoreQueries && (
            <button
              type="button"
              disabled={isDiscovering}
              onClick={onLoadMoreSites}
              className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[#0C1219] px-3.5 py-2 text-xs font-medium text-[#E2E8F0] whitespace-nowrap shrink-0 transition-colors hover:border-cyan-400/50 hover:text-cyan-100 disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5 text-cyan-300" aria-hidden="true" />
              {isDiscovering
                ? 'Mapping live sites...'
                : `Map more sites (${completedQueries}/${totalQueries})`}
            </button>
          )}

          {availableToLoadStatic > 0 && (
            <button
              type="button"
              onClick={onLoadMoreSatelliteTiles}
              className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[#0C1219] px-3.5 py-2 text-xs font-medium text-[#E2E8F0] whitespace-nowrap shrink-0 transition-colors hover:border-cyan-400/50 hover:text-cyan-100"
            >
              <Download className="h-3.5 w-3.5 text-cyan-300" aria-hidden="true" />
              Load 20 more satellite tiles
            </button>
          )}
        </div>
      </section>

      {/* The 20×20 / Spectrum Light Table */}
      <section aria-label="400 swimming sites mosaic">
        <div className="rounded-xl border border-[var(--border)] bg-[#070B10] p-2 sm:p-3">
          <div className="grid grid-cols-5 gap-[3px] sm:grid-cols-10 md:grid-cols-[repeat(20,minmax(0,1fr))] sm:gap-[3px]">
            {sortedSites.map((site) => {
              const isDimmed = waterFilter !== 'all' && site.waterType !== waterFilter;
              return (
                <MosaicTile
                  key={site.slotId}
                  site={site}
                  shouldLoadSatellite={requestedStaticIndices.has(site.index)}
                  isSpectrumMode={mode === 'spectrum'}
                  isDimmed={isDimmed}
                  onSelect={onSelectSite}
                  onStaticLoadResult={onStaticLoadResult}
                  onRequestTileLoad={onRequestTileLoad}
                />
              );
            })}
          </div>
        </div>

        {/* Quiet exhibition footnote & direct camera CTA */}
        <div className="mt-5 flex flex-col gap-3 text-xs text-[#94A3B8] sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <Layers className="h-3.5 w-3.5 text-cyan-300/70 shrink-0" aria-hidden="true" />
            <span>
              Hovering over a mapped tile loads its satellite image; clicking opens the live swimming stage.
            </span>
          </div>
          <button
            type="button"
            onClick={onLaunchCameraStage}
            className="text-cyan-300 underline underline-offset-4 transition-colors hover:text-cyan-200 whitespace-nowrap shrink-0 text-left sm:text-right"
          >
            Open random swimming stage
          </button>
        </div>
      </section>
    </main>
  );
}
