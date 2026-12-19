import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {APIProvider, useMapsLibrary} from '@vis.gl/react-google-maps';
import {AboutView} from './components/AboutView';
import {GeographicMapView} from './components/GeographicMapView';
import {InteractivePhotomosaic} from './components/InteractivePhotomosaic';
import {SwimmerStage} from './components/SwimmerStage';
import {TopBar} from './components/TopBar';
import {runDiscoveryBatch, type PlacesLibraryLike} from './services/placesDiscovery';
import type {AtlasMode, SwimSite, WaterFilter} from './types/atlas';
import {createInitialAtlasSlots} from './utils/waterSpectrum';

const MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY ?? '';

interface AtlasWorkspaceProps {
  apiKey: string;
  placesLib: PlacesLibraryLike | null;
  quotaExceeded: boolean;
}

function AtlasWorkspace({apiKey, placesLib, quotaExceeded}: AtlasWorkspaceProps) {
  const [sites, setSites] = useState<SwimSite[]>(() => createInitialAtlasSlots());
  const [activeMode, setActiveMode] = useState<AtlasMode>('grid');
  const [waterFilter, setWaterFilter] = useState<WaterFilter>('all');
  const [cameraActive, setCameraActive] = useState(false);
  const [selectedMapSiteIndex, setSelectedMapSiteIndex] = useState<number | null>(null);

  const completedQueryIdsRef = useRef<Set<string>>(new Set());
  const sitesRef = useRef<SwimSite[]>(sites);
  sitesRef.current = sites;
  const initialBatchStartedRef = useRef(false);
  const inFlightRef = useRef(false);

  const triggerDiscoveryBatch = useCallback(
    async (batchSize: number) => {
      if (!placesLib || inFlightRef.current || quotaExceeded) return;
      inFlightRef.current = true;
      try {
        const result = await runDiscoveryBatch(
          placesLib,
          sitesRef.current,
          apiKey,
          batchSize,
          completedQueryIdsRef.current
        );
        completedQueryIdsRef.current = new Set(result.completedQueryIds);
        setSites(result.updatedSlots);
      } finally {
        inFlightRef.current = false;
      }
    },
    [placesLib, apiKey, quotaExceeded]
  );

  // Quietly enrich the atlas with real Google Maps swimming locations for the World Map & Tile Inspector.
  useEffect(() => {
    if (!placesLib || initialBatchStartedRef.current || quotaExceeded) return;
    initialBatchStartedRef.current = true;
    void triggerDiscoveryBatch(4);
  }, [placesLib, quotaExceeded, triggerDiscoveryBatch]);

  const realSites = useMemo(() => sites.filter((s) => s.hasRealLocation), [sites]);
  const selectedMapSite = useMemo(() => {
    if (selectedMapSiteIndex === null) return null;
    return sites.find((s) => s.index === selectedMapSiteIndex) ?? null;
  }, [sites, selectedMapSiteIndex]);

  const handleToggleCamera = useCallback(() => {
    if (activeMode !== 'grid') {
      setActiveMode('grid');
      setCameraActive(true);
    } else {
      setCameraActive((prev) => !prev);
    }
  }, [activeMode]);

  const navigateRelative = useCallback((delta: number) => {
    setSelectedMapSiteIndex((currentIdx) => {
      if (currentIdx === null) return null;
      const list = realSites.length > 0 ? realSites : sitesRef.current;
      const pos = list.findIndex((s) => s.index === currentIdx);
      const nextPos = pos >= 0 ? (pos + delta + list.length) % list.length : 0;
      return list[nextPos]?.index ?? currentIdx;
    });
  }, [realSites]);

  useEffect(() => {
    if (selectedMapSiteIndex === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedMapSiteIndex(null);
      } else if (e.key === 'ArrowLeft') {
        navigateRelative(1);
      } else if (e.key === 'ArrowRight') {
        navigateRelative(-1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedMapSiteIndex, navigateRelative]);

  return (
    <div className="min-h-screen bg-[#05070A] text-[#F0F4F8]">
      {quotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      <TopBar
        activeMode={activeMode}
        cameraActive={cameraActive}
        onModeChange={(mode) => {
          setActiveMode(mode);
          if (mode !== 'grid') {
            setCameraActive(false);
          }
        }}
        onToggleCamera={handleToggleCamera}
      />

      {activeMode === 'grid' && (
        <InteractivePhotomosaic
          cameraActive={cameraActive}
          onCameraActiveChange={setCameraActive}
          realSites={realSites}
          hasApiKey={Boolean(apiKey)}
        />
      )}

      {activeMode === 'map' && (
        <GeographicMapView
          sites={sites}
          waterFilter={waterFilter}
          onFilterChange={setWaterFilter}
          onEnterSwimmerStage={(site) => setSelectedMapSiteIndex(site.index)}
          hasApiKey={Boolean(apiKey)}
        />
      )}

      {activeMode === 'about' && (
        <AboutView
          discoveredCount={realSites.length}
          onStartSwimming={() => {
            setActiveMode('grid');
            setCameraActive(true);
          }}
        />
      )}

      {selectedMapSite && (
        <SwimmerStage
          site={selectedMapSite}
          autoStartCamera={false}
          hasApiKey={Boolean(apiKey)}
          onClose={() => setSelectedMapSiteIndex(null)}
          onNavigatePrev={() => navigateRelative(-1)}
          onNavigateNext={() => navigateRelative(1)}
        />
      )}
    </div>
  );
}

function ConnectedAtlasWorkspace({
  apiKey,
  quotaExceeded,
}: {
  apiKey: string;
  quotaExceeded: boolean;
}) {
  const placesLib = useMapsLibrary('places');
  return <AtlasWorkspace apiKey={apiKey} placesLib={placesLib} quotaExceeded={quotaExceeded} />;
}

export default function App() {
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  useEffect(() => {
    const handleQuota = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuota);
  }, []);

  if (!MAPS_API_KEY) {
    return (
      <div className="min-h-screen bg-[#05070A] text-[#F0F4F8]">
        <AtlasWorkspace apiKey="" placesLib={null} quotaExceeded={quotaExceeded} />
      </div>
    );
  }

  return (
    <APIProvider apiKey={MAPS_API_KEY} language="en" region="US">
      <ConnectedAtlasWorkspace apiKey={MAPS_API_KEY} quotaExceeded={quotaExceeded} />
    </APIProvider>
  );
}
