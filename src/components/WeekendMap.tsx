import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  useAdvancedMarkerRef,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  Bookmark,
  Check,
  Compass,
  ExternalLink,
  Search,
  Trees,
  Utensils,
} from 'lucide-react';
import type {
  GroundedPlace,
  LatLngLiteral,
  PlaceCategory,
  RouteSummary,
  SavedPlanItem,
  TravelMode,
} from '../types/concierge';
import {
  formatDistance,
  formatDuration,
  formatPriceLevel,
  getCategoryMeta,
  inferPlaceCategory,
  isQuotaError,
  notifyQuotaExceeded,
  sanitizeHttpsUrl,
} from '../utils/concierge';

interface WeekendMapProps {
  center: LatLngLiteral;
  neighborhoodLabel: string;
  places: GroundedPlace[];
  savedPlan: SavedPlanItem[];
  selectedPlaceUrl: string | null;
  showRoute: boolean;
  travelMode: TravelMode;
  onSelectPlace: (place: GroundedPlace | null) => void;
  onToggleSavePlace: (place: GroundedPlace) => void;
  onEnrichPlace: (url: string, enrichment: Partial<GroundedPlace>) => void;
  onAddDiscoveredPlaces: (places: GroundedPlace[]) => void;
  onRouteSummary: (summary: RouteSummary | null) => void;
}

interface PlaceMarkerProps {
  place: GroundedPlace;
  isSelected: boolean;
  planOrder?: number;
  onSelect: (place: GroundedPlace) => void;
  onClose: () => void;
  isSaved: boolean;
  onToggleSave: (place: GroundedPlace) => void;
}

function PlaceMarkerItem({
  place,
  isSelected,
  planOrder,
  onSelect,
  onClose,
  isSaved,
  onToggleSave,
}: PlaceMarkerProps) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  if (!place.location) return null;

  const meta = getCategoryMeta(place.category);
  const price = formatPriceLevel(place.priceLevel);

  const renderGlyph = () => {
    if (planOrder != null) {
      return <span className="text-[11px] font-bold leading-none tabular-nums">{planOrder}</span>;
    }
    if (place.category === 'restaurant') {
      return <Utensils className="w-3.5 h-3.5" aria-hidden="true" />;
    }
    if (place.category === 'park') {
      return <Trees className="w-3.5 h-3.5" aria-hidden="true" />;
    }
    return <Compass className="w-3.5 h-3.5" aria-hidden="true" />;
  };

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={place.location}
        title={place.name}
        zIndex={isSelected ? 50 : planOrder != null ? 30 : 10}
        onClick={() => onSelect(place)}
      >
        <div
          className={`flex items-center justify-center rounded-full border-2 text-white shadow-md transition-transform ${
            isSelected ? 'h-9 w-9 scale-110 ring-4 ring-slate-900/15' : 'h-7 w-7 hover:scale-105'
          }`}
          style={{
            backgroundColor: planOrder != null ? '#0F172A' : meta.pinBg,
            borderColor: '#FFFFFF',
          }}
        >
          {renderGlyph()}
        </div>
      </AdvancedMarker>

      {isSelected && marker && (
        <InfoWindow anchor={marker} maxWidth={260} onCloseClick={onClose}>
          <div className="min-w-[205px] max-w-[235px] py-0.5 pl-0.5 pr-2 text-slate-900 space-y-2">
            <div>
              <div className="text-[11px] font-medium text-slate-500">
                {planOrder != null ? `Stop ${planOrder} · ` : ''}
                {meta.label}
                {place.rating != null ? ` · ${place.rating.toFixed(1)}` : ''}
                {price ? ` · ${price}` : ''}
              </div>
              <h3 className="font-display text-sm font-semibold leading-snug text-slate-900 mt-0.5">
                {place.name}
              </h3>
              {place.formattedAddress && (
                <p className="mt-1 text-xs leading-snug text-slate-600 break-words">
                  {place.formattedAddress}
                </p>
              )}
              {place.openNow != null && (
                <p className={`mt-1 text-xs font-medium ${place.openNow ? 'text-emerald-800' : 'text-slate-500'}`}>
                  {place.openNow ? 'Open now' : 'Closed now'}
                </p>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-slate-200 pt-2">
              <button
                type="button"
                onClick={() => onToggleSave(place)}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  isSaved
                    ? 'bg-emerald-900 text-white hover:bg-emerald-800'
                    : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
                }`}
              >
                {isSaved ? (
                  <>
                    <Check className="w-3 h-3" aria-hidden="true" />
                    <span>Saved</span>
                  </>
                ) : (
                  <>
                    <Bookmark className="w-3 h-3" aria-hidden="true" />
                    <span>Save stop</span>
                  </>
                )}
              </button>

              <a
                href={place.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-medium text-emerald-800 hover:text-emerald-950"
              >
                <span>Directions</span>
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
}

function MapCameraController({
  center,
  selectedLocation,
}: {
  center: LatLngLiteral;
  selectedLocation: LatLngLiteral | null;
}) {
  const map = useMap();
  const lastCenterKeyRef = useRef<string>('');
  const lastSelectedKeyRef = useRef<string>('');

  const centerKey = `${center.lat.toFixed(5)},${center.lng.toFixed(5)}`;
  const selectedKey = selectedLocation
    ? `${selectedLocation.lat.toFixed(5)},${selectedLocation.lng.toFixed(5)}`
    : '';

  useEffect(() => {
    if (!map) return;
    if (lastCenterKeyRef.current && lastCenterKeyRef.current !== centerKey) {
      map.panTo(center);
      map.setZoom(14);
    }
    lastCenterKeyRef.current = centerKey;
  }, [map, center, centerKey]);

  useEffect(() => {
    if (!map || !selectedLocation || !selectedKey) return;
    if (lastSelectedKeyRef.current !== selectedKey) {
      map.panTo(selectedLocation);
      if ((map.getZoom() ?? 14) < 12) {
        map.setZoom(14);
      }
      lastSelectedKeyRef.current = selectedKey;
    }
  }, [map, selectedLocation, selectedKey]);

  return null;
}

function RoutePolylineLayer({
  stops,
  travelMode,
  active,
  onRouteSummary,
}: {
  stops: SavedPlanItem[];
  travelMode: TravelMode;
  active: boolean;
  onRouteSummary: (summary: RouteSummary | null) => void;
}) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{
    key: string;
    promise: ReturnType<typeof google.maps.routes.Route.computeRoutes>;
  } | null>(null);
  const onRouteSummaryRef = useRef(onRouteSummary);

  useEffect(() => {
    onRouteSummaryRef.current = onRouteSummary;
  });

  const locatedStops = stops.filter((s) => s.place.location != null);
  const origin = locatedStops[0]?.place.location;
  const destination = locatedStops[locatedStops.length - 1]?.place.location;
  const intermediates = locatedStops.slice(1, -1).map((s) => s.place.location!);

  const originKey = origin ? `${origin.lat},${origin.lng}` : '';
  const destKey = destination ? `${destination.lat},${destination.lng}` : '';
  const interKey = intermediates.map((pt) => `${pt.lat},${pt.lng}`).join('|');

  useEffect(() => {
    if (!active || !originKey || !destKey || locatedStops.length < 2) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;
      inFlightRef.current = null;
      onRouteSummaryRef.current(null);
      return;
    }

    if (!routesLib || !map) return;

    const requestKey = `${originKey}->${interKey}->${destKey}:${travelMode}`;
    if (lastFetchedKeyRef.current === requestKey) {
      polylinesRef.current.forEach((p) => {
        if (p.getMap() !== map) p.setMap(map);
      });
      return;
    }

    let cancelled = false;
    let activePromise: ReturnType<typeof google.maps.routes.Route.computeRoutes>;

    if (inFlightRef.current?.key === requestKey) {
      activePromise = inFlightRef.current.promise;
    } else {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;

      const req: google.maps.routes.ComputeRoutesRequest = {
        origin: { lat: Number(originKey.split(',')[0]), lng: Number(originKey.split(',')[1]) },
        destination: { lat: Number(destKey.split(',')[0]), lng: Number(destKey.split(',')[1]) },
        ...(interKey
          ? {
              intermediates: interKey.split('|').map((pair) => {
                const [lat, lng] = pair.split(',').map(Number);
                return { location: { lat, lng } };
              }),
            }
          : {}),
        travelMode,
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
      };

      activePromise = routesLib.Route.computeRoutes(req);
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    activePromise
      .then(({ routes }) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        const primary = routes?.[0];
        if (!primary) {
          onRouteSummaryRef.current(null);
          return;
        }

        const lines = primary.createPolylines();
        lines.forEach((line: google.maps.Polyline) => {
          line.setOptions({
            strokeColor: '#166534',
            strokeOpacity: 0.9,
            strokeWeight: 5,
          });
          line.setMap(map);
        });
        polylinesRef.current = lines;

        if (primary.viewport) {
          map.fitBounds(primary.viewport, 60);
        }

        onRouteSummaryRef.current({
          distanceMeters: primary.distanceMeters ?? 0,
          durationMillis: primary.durationMillis ?? 0,
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        onRouteSummaryRef.current(null);
        if (isQuotaError(err)) {
          notifyQuotaExceeded();
        }
        console.error('Route.computeRoutes error:', err);
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, active, originKey, destKey, interKey, travelMode, locatedStops.length]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  return null;
}

export function WeekendMap({
  center,
  neighborhoodLabel,
  places,
  savedPlan,
  selectedPlaceUrl,
  showRoute,
  travelMode,
  onSelectPlace,
  onToggleSavePlace,
  onEnrichPlace,
  onAddDiscoveredPlaces,
  onRouteSummary,
}: WeekendMapProps) {
  const map = useMap();
  const placesLib = useMapsLibrary('places');
  const [searchingCategory, setSearchingCategory] = useState<Exclude<PlaceCategory, 'all'> | null>(
    null
  );
  const [searchError, setSearchError] = useState<string | null>(null);
  const [routeSummaryLocal, setRouteSummaryLocal] = useState<RouteSummary | null>(null);

  const enrichedKeysRef = useRef<Record<string, boolean>>({});
  const onEnrichPlaceRef = useRef(onEnrichPlace);
  useEffect(() => {
    onEnrichPlaceRef.current = onEnrichPlace;
  });

  // Resolve coordinates & live metadata for grounded chat citations lacking lat/lng
  const pendingKey = places
    .filter((p) => !p.location && p.name !== 'View on Google Maps' && !enrichedKeysRef.current[p.url])
    .slice(0, 6)
    .map((p) => p.url)
    .join('|');

  useEffect(() => {
    if (!placesLib || !pendingKey) return;
    const urls = pendingKey.split('|').filter(Boolean);
    let cancelled = false;

    for (const url of urls) {
      const target = places.find((p) => p.url === url);
      if (!target || enrichedKeysRef.current[url]) continue;
      enrichedKeysRef.current[url] = true;

      void placesLib.Place.searchByText({
        textQuery: `${target.name} ${neighborhoodLabel}`,
        fields: [
          'id',
          'displayName',
          'location',
          'formattedAddress',
          'rating',
          'userRatingCount',
          'priceLevel',
          'primaryType',
          'googleMapsURI',
        ],
        locationBias: {
          center,
          radius: 4000,
        },
        maxResultCount: 1,
        language: 'en-US',
      })
        .then(({ places: found }) => {
          if (cancelled || !found?.[0]) return;
          const p = found[0];
          const loc = p.location ? { lat: p.location.lat(), lng: p.location.lng() } : undefined;
          onEnrichPlaceRef.current(url, {
            placeId: p.id ?? undefined,
            location: loc,
            formattedAddress: p.formattedAddress ?? undefined,
            rating: p.rating ?? undefined,
            userRatingCount: p.userRatingCount ?? undefined,
            priceLevel: p.priceLevel != null ? String(p.priceLevel) : undefined,
            primaryType: p.primaryType ?? undefined,
            category: inferPlaceCategory(
              p.displayName || target.name,
              p.primaryType ? [p.primaryType] : null,
              target.category
            ),
          });
        })
        .catch((err: unknown) => {
          if (isQuotaError(err)) {
            notifyQuotaExceeded();
          }
          console.error('Place enrichment error:', err);
        });
    }

    return () => {
      cancelled = true;
    };
  }, [placesLib, pendingKey, center, neighborhoodLabel, places]);

  const handleQuickExplore = useCallback(
    async (category: Exclude<PlaceCategory, 'all'>) => {
      if (!placesLib) return;
      setSearchingCategory(category);
      setSearchError(null);

      const queryMap: Record<Exclude<PlaceCategory, 'all'>, string> = {
        restaurant: `top restaurants and cafes in ${neighborhoodLabel}`,
        park: `best parks and gardens near ${neighborhoodLabel}`,
        activity: `fun weekend activities and museums in ${neighborhoodLabel}`,
      };

      const mapCenter = map?.getCenter();
      const biasCenter = mapCenter
        ? { lat: mapCenter.lat(), lng: mapCenter.lng() }
        : center;

      try {
        const { places: found } = await placesLib.Place.searchByText({
          textQuery: queryMap[category],
          fields: [
            'id',
            'displayName',
            'location',
            'formattedAddress',
            'rating',
            'userRatingCount',
            'priceLevel',
            'primaryType',
            'googleMapsURI',
            'regularOpeningHours',
          ],
          locationBias: {
            center: biasCenter,
            radius: 1800,
          },
          maxResultCount: 6,
          language: 'en-US',
        });

        const normalized: GroundedPlace[] = (found ?? [])
          .filter((p) => p.location && p.displayName)
          .map((p) => {
            const safeUrl =
              sanitizeHttpsUrl(p.googleMapsURI) ??
              `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                `${p.displayName} ${p.formattedAddress ?? neighborhoodLabel}`
              )}`;
            return {
              id: `places-${p.id ?? safeUrl}`,
              placeId: p.id ?? undefined,
              name: p.displayName!,
              url: safeUrl,
              location: { lat: p.location!.lat(), lng: p.location!.lng() },
              formattedAddress: p.formattedAddress ?? undefined,
              rating: p.rating ?? undefined,
              userRatingCount: p.userRatingCount ?? undefined,
              priceLevel: p.priceLevel != null ? String(p.priceLevel) : undefined,
              primaryType: p.primaryType ?? undefined,
              category: inferPlaceCategory(
                p.displayName!,
                p.primaryType ? [p.primaryType] : null,
                category
              ),
              reviewSnippets: [],
              source: 'places_search',
            };
          });

        if (normalized.length === 0) {
          setSearchError('No places found in this map area.');
        } else {
          onAddDiscoveredPlaces(normalized);
          if (map) {
            const bounds = new google.maps.LatLngBounds();
            normalized.forEach((item) => {
              if (item.location) bounds.extend(item.location);
            });
            map.fitBounds(bounds, 56);
          }
        }
      } catch (err) {
        if (isQuotaError(err)) {
          notifyQuotaExceeded();
          setSearchError('Google Maps quota reached.');
        } else {
          setSearchError('Could not load nearby places right now.');
        }
        console.error('Quick explore search error:', err);
      } finally {
        setSearchingCategory(null);
      }
    },
    [placesLib, neighborhoodLabel, map, center, onAddDiscoveredPlaces]
  );

  const savedOrderByUrl: Record<string, number> = {};
  savedPlan.forEach((item, idx) => {
    savedOrderByUrl[item.place.url] = idx + 1;
  });

  // Merge places and saved plan so saved stops always stay visible on the map
  const visiblePlacesByUrl: Record<string, GroundedPlace> = {};
  for (const p of places) {
    if (p.location) visiblePlacesByUrl[p.url] = p;
  }
  for (const s of savedPlan) {
    if (s.place.location) visiblePlacesByUrl[s.place.url] = s.place;
  }
  const visiblePlaces = Object.values(visiblePlacesByUrl);
  const selectedPlace = selectedPlaceUrl ? visiblePlacesByUrl[selectedPlaceUrl] ?? null : null;

  const handleRouteUpdate = useCallback(
    (summary: RouteSummary | null) => {
      setRouteSummaryLocal(summary);
      onRouteSummary(summary);
    },
    [onRouteSummary]
  );

  return (
    <div data-testid="weekend-map-container" className="relative h-full min-h-[420px] w-full bg-slate-200">
      <GoogleMap
        mapId="DEMO_MAP_ID"
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        defaultCenter={center}
        defaultZoom={14}
        gestureHandling="greedy"
        mapTypeControl={false}
        streetViewControl={false}
        fullscreenControl={false}
        className="h-full w-full"
      >
        <MapCameraController center={center} selectedLocation={selectedPlace?.location ?? null} />

        {/* Subtle neighborhood anchor marker */}
        <AdvancedMarker position={center} title={neighborhoodLabel} zIndex={1}>
          <div className="h-3.5 w-3.5 rounded-full border-2 border-white bg-slate-900 shadow-sm" />
        </AdvancedMarker>

        {visiblePlaces.map((place) => (
          <PlaceMarkerItem
            key={place.url}
            place={place}
            isSelected={selectedPlaceUrl === place.url}
            planOrder={savedOrderByUrl[place.url]}
            onSelect={(p) => onSelectPlace(p)}
            onClose={() => onSelectPlace(null)}
            isSaved={savedOrderByUrl[place.url] != null}
            onToggleSave={onToggleSavePlace}
          />
        ))}

        <RoutePolylineLayer
          stops={savedPlan}
          travelMode={travelMode}
          active={showRoute}
          onRouteSummary={handleRouteUpdate}
        />
      </GoogleMap>

      {/* Top overlay: quick live area exploration */}
      <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-center justify-between gap-2">
        <div className="pointer-events-auto inline-flex items-center gap-1 rounded-lg border border-slate-200/90 bg-white/95 p-1 shadow-sm backdrop-blur-sm">
          <button
            type="button"
            disabled={searchingCategory !== null}
            onClick={() => void handleQuickExplore('restaurant')}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-60 transition-colors"
          >
            <Utensils className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />
            <span>{searchingCategory === 'restaurant' ? 'Finding...' : 'Dining'}</span>
          </button>
          <button
            type="button"
            disabled={searchingCategory !== null}
            onClick={() => void handleQuickExplore('park')}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-60 transition-colors"
          >
            <Trees className="w-3.5 h-3.5 text-emerald-800" aria-hidden="true" />
            <span>{searchingCategory === 'park' ? 'Finding...' : 'Parks'}</span>
          </button>
          <button
            type="button"
            disabled={searchingCategory !== null}
            onClick={() => void handleQuickExplore('activity')}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-60 transition-colors"
          >
            <Search className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
            <span>{searchingCategory === 'activity' ? 'Finding...' : 'Activities'}</span>
          </button>
        </div>

        {showRoute && routeSummaryLocal && (
          <div className="pointer-events-auto inline-flex items-center gap-2 rounded-lg border border-slate-200/90 bg-white/95 px-3 py-1.5 text-xs font-medium text-slate-900 shadow-sm backdrop-blur-sm tabular-nums">
            <span>{travelMode === 'WALKING' ? 'Walk' : 'Drive'}</span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span>{formatDistance(routeSummaryLocal.distanceMeters)}</span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span>{formatDuration(routeSummaryLocal.durationMillis)}</span>
          </div>
        )}
      </div>

      {searchError && (
        <div
          role="alert"
          className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900 shadow-sm"
        >
          {searchError}
        </div>
      )}
    </div>
  );
}
