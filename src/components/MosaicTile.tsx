import {memo, useEffect, useState} from 'react';
import type {SwimSite} from '../types/atlas';

interface MosaicTileProps {
  site: SwimSite;
  shouldLoadSatellite: boolean;
  isSpectrumMode: boolean;
  isDimmed: boolean;
  onSelect: (site: SwimSite) => void;
  onStaticLoadResult: (index: number, status: 'loaded' | 'fallback') => void;
  onRequestTileLoad: (index: number) => void;
}

function PoolGeometryOverlay({site}: {site: SwimSite}) {
  const {waterType, seed, color} = site;

  if (waterType === 'pool') {
    const angle = (seed % 4) * 90;
    return (
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="absolute inset-0 h-full w-full opacity-35"
        aria-hidden="true"
      >
        <g transform={`rotate(${angle} 50 50)`}>
          {[16, 30, 44, 58, 72, 86].map((pos) => (
            <line
              key={pos}
              x1={pos}
              y1="6"
              x2={pos}
              y2="94"
              stroke={color.secondaryHex}
              strokeWidth="0.9"
              strokeOpacity="0.6"
            />
          ))}
          <rect
            x="6"
            y="6"
            width="88"
            height="88"
            fill="none"
            stroke="#E0F2FE"
            strokeWidth="1.2"
            strokeOpacity="0.45"
          />
        </g>
      </svg>
    );
  }

  if (waterType === 'sea_pool') {
    return (
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="absolute inset-0 h-full w-full opacity-35"
        aria-hidden="true"
      >
        <path
          d={`M0,${62 + (seed % 14)} Q35,${48 + (seed % 16)} 70,${66 - (seed % 10)} T100,${58 + (seed % 8)} L100,100 L0,100 Z`}
          fill={color.deepHex}
          fillOpacity="0.65"
        />
        <rect
          x={14 + (seed % 12)}
          y={18 + (seed % 10)}
          width={56}
          height={36}
          fill="none"
          stroke={color.secondaryHex}
          strokeWidth="1.2"
          strokeOpacity="0.7"
        />
      </svg>
    );
  }

  const waveY = 30 + (seed % 34);
  return (
    <svg
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      className="absolute inset-0 h-full w-full opacity-32"
      aria-hidden="true"
    >
      <path
        d={`M0,${waveY} Q25,${waveY - 9} 50,${waveY + 4} T100,${waveY - 6} L100,100 L0,100 Z`}
        fill={color.deepHex}
        fillOpacity="0.52"
      />
      <path
        d={`M0,${waveY + 2} Q25,${waveY - 7} 50,${waveY + 6} T100,${waveY - 4}`}
        fill="none"
        stroke="#E0F2FE"
        strokeWidth="1"
        strokeOpacity="0.4"
      />
      <path
        d={`M0,${waveY + 18} Q30,${waveY + 10} 60,${waveY + 22} T100,${waveY + 14}`}
        fill="none"
        stroke={color.secondaryHex}
        strokeWidth="0.9"
        strokeOpacity="0.45"
      />
    </svg>
  );
}

export const MosaicTile = memo(function MosaicTile({
  site,
  shouldLoadSatellite,
  isSpectrumMode,
  isDimmed,
  onSelect,
  onStaticLoadResult,
  onRequestTileLoad,
}: MosaicTileProps) {
  const [imgState, setImgState] = useState<'idle' | 'loaded' | 'error'>(
    site.tileStatus === 'loaded' ? 'loaded' : 'idle'
  );

  useEffect(() => {
    if (site.tileStatus === 'loaded') {
      setImgState('loaded');
    }
  }, [site.tileStatus]);

  const showImg = Boolean(site.staticImageUrl) && shouldLoadSatellite && imgState !== 'error';

  return (
    <button
      type="button"
      onClick={() => onSelect(site)}
      onMouseEnter={() => {
        if (!shouldLoadSatellite && site.hasRealLocation && site.tileStatus === 'ready') {
          onRequestTileLoad(site.index);
        }
      }}
      style={{
        background: `radial-gradient(circle at ${22 + (site.seed % 56)}% ${18 + (site.seed % 60)}%, ${site.color.secondaryHex} 0%, ${site.color.hex} 48%, ${site.color.deepHex} 100%)`,
      }}
      className={`group relative aspect-square w-full overflow-hidden rounded-[2px] border border-white/[0.06] text-left transition-[transform,opacity,border-color] duration-200 hover:z-20 hover:scale-[1.14] hover:border-cyan-300/80 focus-visible:z-20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 ${
        isDimmed ? 'opacity-20' : 'opacity-100'
      }`}
      aria-label={`${site.slotId} ${site.name} — open swimming experience`}
    >
      {!showImg && !isSpectrumMode && <PoolGeometryOverlay site={site} />}

      {showImg && site.staticImageUrl && (
        <img
          src={site.staticImageUrl}
          alt={`${site.name} — satellite view`}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={() => {
            setImgState('loaded');
            onStaticLoadResult(site.index, 'loaded');
          }}
          onError={() => {
            setImgState('error');
            onStaticLoadResult(site.index, 'fallback');
          }}
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-500 ${
            imgState === 'loaded' ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}

      {/* Subtle chromatic wash in spectrum mode so satellite tiles blend smoothly as a light-table gradient */}
      {isSpectrumMode && imgState === 'loaded' && (
        <span
          aria-hidden="true"
          className="absolute inset-0 mix-blend-color opacity-45 transition-opacity duration-300 group-hover:opacity-0"
          style={{backgroundColor: site.color.hex}}
        />
      )}

      {/* Hover accession overlay */}
      <span className="pointer-events-none absolute inset-0 flex flex-col justify-end bg-gradient-to-t from-black/90 via-black/40 to-transparent p-1.5 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100">
        <span className="font-mono-tabular text-[9px] leading-none text-cyan-300">
          {site.slotId}
        </span>
        <span className="mt-0.5 truncate text-[10px] font-medium leading-tight text-white">
          {site.name}
        </span>
      </span>

      {/* Subtle tiny corner mark only on hydrated real Google Maps coordinates */}
      {site.hasRealLocation && imgState !== 'loaded' && !isSpectrumMode && (
        <span
          aria-hidden="true"
          className="absolute top-1 left-1 h-1 w-1 rounded-full bg-white/55"
        />
      )}
    </button>
  );
});
