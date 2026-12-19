import {DISCOVERY_QUERIES} from '../data/discoveryQueries';
import type {DiscoveryQuery, SwimSite} from '../types/atlas';
import {buildStaticSatelliteUrl, buildWaterColorProfile} from '../utils/waterSpectrum';

const SESSION_CACHE_KEY = 'deep_water_400_places_v1';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // Well within the 30-day Places caching limit.

interface CachedPlaceRecord {
  placeId: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  queryId: string;
}

interface CachePayload {
  savedAt: number;
  completedQueryIds: string[];
  records: CachedPlaceRecord[];
}

function readCache(): CachePayload | null {
  try {
    const raw = sessionStorage.getItem(SESSION_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachePayload;
    if (!parsed || Date.now() - parsed.savedAt > CACHE_TTL_MS) {
      sessionStorage.removeItem(SESSION_CACHE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeCache(payload: CachePayload): void {
  try {
    sessionStorage.setItem(SESSION_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota issues.
  }
}

function isQuotaError(error: unknown): boolean {
  const msg = String((error as {message?: string})?.message ?? error ?? '');
  const status = String((error as {status?: string; code?: string | number})?.status ?? (error as {code?: string | number})?.code ?? '');
  return (
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('QuotaExceededError') ||
    msg.includes('429') ||
    status === 'RESOURCE_EXHAUSTED' ||
    status === 'OVER_QUERY_LIMIT' ||
    status === '429'
  );
}

export interface DiscoveryBatchResult {
  updatedSlots: SwimSite[];
  discoveredCount: number;
  completedQueries: number;
  completedQueryIds: string[];
  totalQueries: number;
  quotaHit: boolean;
  errorMessage: string | null;
}

export interface PlacesLibraryLike {
  Place: {
    searchByText: (request: {
      textQuery: string;
      fields: string[];
      maxResultCount?: number;
    }) => Promise<{
      places?: Array<{
        id?: string;
        displayName?: string | null;
        formattedAddress?: string | null;
        location?: {lat: (() => number) | number; lng: (() => number) | number} | null;
      }>;
    }>;
  };
}

/**
 * Populates a slice of the 400-slot atlas from session cache or live Places API (New) searchByText.
 * Strictly avoids legacy PlacesService and never retries failed/rate-limited requests automatically.
 */
export async function runDiscoveryBatch(
  placesLib: PlacesLibraryLike,
  currentSlots: SwimSite[],
  apiKey: string,
  batchSize: number,
  alreadyCompleted: Set<string>
): Promise<DiscoveryBatchResult> {
  const cached = readCache();
  const seenPlaceIds = new Set<string>();
  const collectedRecords: CachedPlaceRecord[] = [];
  const completedIds = new Set<string>(alreadyCompleted);

  if (cached) {
    for (const qId of cached.completedQueryIds) {
      completedIds.add(qId);
    }
    for (const rec of cached.records) {
      if (!seenPlaceIds.has(rec.placeId)) {
        seenPlaceIds.add(rec.placeId);
        collectedRecords.push(rec);
      }
    }
  }

  for (const slot of currentSlots) {
    if (slot.placeId) {
      seenPlaceIds.add(slot.placeId);
    }
  }

  const pendingQueries: DiscoveryQuery[] = DISCOVERY_QUERIES.filter(
    (q) => !completedIds.has(q.id)
  ).slice(0, batchSize);

  let quotaHit = false;
  let errorMessage: string | null = null;

  for (const query of pendingQueries) {
    try {
      const response = await placesLib.Place.searchByText({
        textQuery: query.textQuery,
        fields: ['id', 'displayName', 'formattedAddress', 'location', 'types'],
        maxResultCount: 20,
      });

      const foundPlaces = response?.places ?? [];
      for (const place of foundPlaces) {
        const placeId = place.id;
        const loc = place.location;
        if (!placeId || !loc || seenPlaceIds.has(placeId)) continue;

        const lat = typeof loc.lat === 'function' ? loc.lat() : Number(loc.lat);
        const lng = typeof loc.lng === 'function' ? loc.lng() : Number(loc.lng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

        seenPlaceIds.add(placeId);
        collectedRecords.push({
          placeId,
          name: place.displayName || query.regionLabel,
          address: place.formattedAddress || query.regionLabel,
          lat,
          lng,
          queryId: query.id,
        });
      }
      completedIds.add(query.id);
    } catch (err) {
      if (isQuotaError(err)) {
        quotaHit = true;
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        errorMessage = 'Google Maps Platform quota has been reached for now.';
        break;
      }
      // Mark query attempted to avoid infinite retry loops on 403/400 errors.
      completedIds.add(query.id);
      errorMessage = 'Could not complete some swimming site queries.';
      break;
    }
  }

  if (collectedRecords.length > 0) {
    writeCache({
      savedAt: Date.now(),
      completedQueryIds: Array.from(completedIds),
      records: collectedRecords,
    });
  }

  // Merge discovered records into the 400 slots cleanly, preserving order by query region.
  const queryLookup: Record<string, DiscoveryQuery> = {};
  for (const q of DISCOVERY_QUERIES) {
    queryLookup[q.id] = q;
  }

  const nextSlots = currentSlots.map((slot) => ({...slot}));
  const recordsByPlace = new Set<string>();
  let discoveredCount = 0;

  // First place each record into its matching 20-slot band when available, then fill remaining gaps.
  const overflow: CachedPlaceRecord[] = [];
  const bandCursor: Record<string, number> = {};

  for (const rec of collectedRecords) {
    if (recordsByPlace.has(rec.placeId)) continue;
    recordsByPlace.add(rec.placeId);

    const qIdx = DISCOVERY_QUERIES.findIndex((q) => q.id === rec.queryId);
    const bandStart = qIdx >= 0 ? qIdx * 20 : 0;
    const offset = bandCursor[rec.queryId] ?? 0;
    const targetIdx = bandStart + offset;

    if (qIdx >= 0 && offset < 20 && targetIdx < nextSlots.length) {
      bandCursor[rec.queryId] = offset + 1;
      const q = queryLookup[rec.queryId] ?? DISCOVERY_QUERIES[0];
      nextSlots[targetIdx] = hydrateSlot(nextSlots[targetIdx], rec, q, apiKey);
    } else {
      overflow.push(rec);
    }
  }

  let fillCursor = 0;
  for (const rec of overflow) {
    while (fillCursor < nextSlots.length && nextSlots[fillCursor].hasRealLocation) {
      fillCursor++;
    }
    if (fillCursor >= nextSlots.length) break;
    const q = queryLookup[rec.queryId] ?? DISCOVERY_QUERIES[0];
    nextSlots[fillCursor] = hydrateSlot(nextSlots[fillCursor], rec, q, apiKey);
    fillCursor++;
  }

  for (const slot of nextSlots) {
    if (slot.hasRealLocation) discoveredCount++;
  }

  return {
    updatedSlots: nextSlots,
    discoveredCount,
    completedQueries: completedIds.size,
    completedQueryIds: Array.from(completedIds),
    totalQueries: DISCOVERY_QUERIES.length,
    quotaHit,
    errorMessage,
  };
}

function hydrateSlot(
  slot: SwimSite,
  rec: CachedPlaceRecord,
  query: DiscoveryQuery,
  apiKey: string
): SwimSite {
  const staticUrl = apiKey
    ? buildStaticSatelliteUrl(rec.lat, rec.lng, query.recommendedZoom, apiKey, 240)
    : null;

  // Deterministic subtle color shift based on real coordinates so nearby sites share water temperature.
  const coordSeed = Math.abs(rec.lat * 100 + rec.lng * 37) + slot.index;
  const color = buildWaterColorProfile(
    coordSeed,
    query.hueRange,
    query.luminanceRange,
    query.waterType
  );

  return {
    ...slot,
    placeId: rec.placeId,
    name: rec.name,
    address: rec.address,
    regionLabel: query.regionLabel,
    lat: rec.lat,
    lng: rec.lng,
    waterType: query.waterType,
    recommendedZoom: query.recommendedZoom,
    color,
    staticImageUrl: staticUrl,
    tileStatus: slot.tileStatus === 'loaded' ? 'loaded' : 'ready',
    hasRealLocation: true,
  };
}
