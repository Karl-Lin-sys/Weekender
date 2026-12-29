import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { APIProvider, useMapsLibrary } from '@vis.gl/react-google-maps';
import type {
  BudgetTier,
  ChatMessage,
  ConciergeApiResponse,
  FollowupsApiResponse,
  GroundedPlace,
  GroupSizeOption,
  LatLngLiteral,
  PlaceCategory,
  RouteSummary,
  SavedPlanItem,
  TravelMode,
  UserPreferences,
} from './types/concierge';
import {
  DEFAULT_PREFERENCES,
  inferPlaceCategory,
  isQuotaError,
  notifyQuotaExceeded,
  reorderPlanItems,
  sanitizeHttpsUrl,
} from './utils/concierge';
import { ContextBar } from './components/ContextBar';
import { ChatPanel } from './components/ChatPanel';
import { WeekendMap } from './components/WeekendMap';
import { SavedPlanPanel } from './components/SavedPlanPanel';
import { NeighborhoodPicker } from './components/NeighborhoodPicker';

interface PlacesBridgeProps {
  onReady: (
    searchFn: (query: string, prefs: UserPreferences) => Promise<GroundedPlace[]>
  ) => void;
}

function PlacesSearchBridge({ onReady }: PlacesBridgeProps) {
  const placesLib = useMapsLibrary('places');

  useEffect(() => {
    if (!placesLib) return;
    onReady(async (query: string, prefs: UserPreferences): Promise<GroundedPlace[]> => {
      const categoryHint =
        prefs.category === 'all'
          ? ''
          : prefs.category === 'restaurant'
            ? 'restaurants cafes'
            : prefs.category === 'park'
              ? 'parks gardens'
              : 'activities attractions';
      const combinedQuery = `${query} ${categoryHint} near ${prefs.neighborhood}`.trim().slice(0, 180);

      try {
        const { places: found } = await placesLib.Place.searchByText({
          textQuery: combinedQuery,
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
            center: prefs.center,
            radius: 2500,
          },
          maxResultCount: 6,
          language: 'en-US',
        });

        const fallbackCat: Exclude<PlaceCategory, 'all'> =
          prefs.category === 'all' ? 'activity' : prefs.category;

        return (found ?? [])
          .filter((p) => p.location && p.displayName)
          .map((p) => {
            const safeUrl =
              sanitizeHttpsUrl(p.googleMapsURI) ??
              `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                `${p.displayName} ${p.formattedAddress ?? prefs.neighborhood}`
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
                fallbackCat
              ),
              reviewSnippets: [],
              source: 'places_search' as const,
            };
          });
      } catch (err) {
        if (isQuotaError(err)) {
          notifyQuotaExceeded();
        }
        console.error('Live places lookup error:', err);
        return [];
      }
    });
  }, [placesLib, onReady]);

  return null;
}

const PREFS_STORAGE_KEY = 'weekender_preferences_v1';
const PLAN_STORAGE_KEY = 'weekender_saved_plan_v1';

const GOOGLE_MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) ?? '';

type ActiveView = 'explore' | 'plan';
type MobileTab = 'chat' | 'map' | 'plan';

function loadPreferences(): UserPreferences {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    if (
      parsed.neighborhood &&
      parsed.center &&
      typeof parsed.center.lat === 'number' &&
      typeof parsed.center.lng === 'number'
    ) {
      return { ...DEFAULT_PREFERENCES, ...parsed };
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_PREFERENCES;
}

function loadSavedPlan(): SavedPlanItem[] {
  try {
    const raw = localStorage.getItem(PLAN_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function formatNowTime(): string {
  return new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export default function App() {
  const [preferences, setPreferences] = useState<UserPreferences>(loadPreferences);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [discoveredPlaces, setDiscoveredPlaces] = useState<GroundedPlace[]>([]);
  const [savedPlan, setSavedPlan] = useState<SavedPlanItem[]>(loadSavedPlan);
  const [selectedPlaceUrl, setSelectedPlaceUrl] = useState<string | null>(null);
  const [followupSuggestions, setFollowupSuggestions] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [activeView, setActiveView] = useState<ActiveView>('explore');
  const [mobileTab, setMobileTab] = useState<MobileTab>('chat');
  const [neighborhoodModalOpen, setNeighborhoodModalOpen] = useState(false);
  const [showRoute, setShowRoute] = useState(false);
  const [travelMode, setTravelMode] = useState<TravelMode>('WALKING');
  const [routeSummary, setRouteSummary] = useState<RouteSummary | null>(null);
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  const previousInteractionIdRef = useRef<string | undefined>(undefined);
  const lastUserPromptRef = useRef<string>('');
  const livePlacesSearchRef = useRef<
    ((query: string, prefs: UserPreferences) => Promise<GroundedPlace[]>) | null
  >(null);

  const registerPlacesSearch = useCallback(
    (fn: (query: string, prefs: UserPreferences) => Promise<GroundedPlace[]>) => {
      livePlacesSearchRef.current = fn;
    },
    []
  );

  // Persist user preferences and saved weekend plan
  useEffect(() => {
    try {
      localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(preferences));
    } catch {
      // ignore storage quota errors
    }
  }, [preferences]);

  useEffect(() => {
    try {
      localStorage.setItem(PLAN_STORAGE_KEY, JSON.stringify(savedPlan));
    } catch {
      // ignore storage quota errors
    }
  }, [savedPlan]);

  // Listen for Case A Google Maps quota exceeded notifications
  useEffect(() => {
    const onQuota = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  const savedPlaceUrls = useMemo(
    () => new Set(savedPlan.map((item) => item.place.url)),
    [savedPlan]
  );

  // Merge all places across chat messages and quick map searches
  const allPlaces = useMemo(() => {
    const byUrl: Record<string, GroundedPlace> = {};
    for (const p of discoveredPlaces) {
      byUrl[p.url] = p;
    }
    for (const msg of messages) {
      for (const p of msg.places ?? []) {
        byUrl[p.url] = byUrl[p.url] ? { ...byUrl[p.url], ...p } : p;
      }
    }
    return Object.values(byUrl);
  }, [discoveredPlaces, messages]);

  const sendMessage = useCallback(
    async (text: string) => {
      const clean = text.trim();
      if (!clean || isLoading) return;

      lastUserPromptRef.current = clean;
      const userMsg: ChatMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        content: clean,
        timestamp: formatNowTime(),
      };

      const historyPayload = messages
        .filter((m) => !m.error)
        .slice(-8)
        .map((m) => ({ role: m.role, content: m.content }));

      setMessages((prev) => [...prev, userMsg]);
      setFollowupSuggestions([]);
      setIsLoading(true);
      setActiveView('explore');

      try {
        // Fetch live verified Google Maps Places data in parallel with session context
        const livePlaces = livePlacesSearchRef.current
          ? await livePlacesSearchRef.current(clean, preferences)
          : [];

        const res = await fetch('/api/concierge/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: clean,
            preferences,
            previousInteractionId: previousInteractionIdRef.current,
            history: historyPayload,
            livePlaces,
          }),
        });

        const payload = (await res.json()) as Partial<ConciergeApiResponse> & { error?: string };

        if (!res.ok) {
          throw new Error(payload.error || 'Unable to get recommendations right now.');
        }

        if (payload.interactionId) {
          previousInteractionIdRef.current = payload.interactionId;
        }

        const groundedPlaces = Array.isArray(payload.places) ? payload.places : livePlaces;
        const assistantMsg: ChatMessage = {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: payload.text ?? '',
          timestamp: formatNowTime(),
          places: groundedPlaces,
          groundingMode: payload.groundingMode,
        };

        setMessages((prev) => [...prev, assistantMsg]);
        if (groundedPlaces.length > 0) {
          setDiscoveredPlaces((prev) => {
            const nextMap: Record<string, GroundedPlace> = {};
            prev.forEach((p) => {
              nextMap[p.url] = p;
            });
            groundedPlaces.forEach((p) => {
              nextMap[p.url] = nextMap[p.url] ? { ...nextMap[p.url], ...p } : p;
            });
            return Object.values(nextMap);
          });
        }

        // Fast follow-up suggestions via gemini-3.5-flash-lite
        void fetch('/api/concierge/followups', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            lastReply: payload.text ?? '',
            neighborhood: preferences.neighborhood,
          }),
        })
          .then((r) => (r.ok ? r.json() : { suggestions: [] }))
          .then((data: FollowupsApiResponse) => {
            if (Array.isArray(data.suggestions)) {
              setFollowupSuggestions(data.suggestions);
            }
          })
          .catch(() => {
            // Optional follow-up chips can fail silently
          });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to reach the concierge service.';
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: 'assistant',
            content: '',
            timestamp: formatNowTime(),
            error: msg,
          },
        ]);
      } finally {
        setIsLoading(false);
      }
    },
    [isLoading, messages, preferences]
  );

  const handleRetryLast = useCallback(() => {
    if (!lastUserPromptRef.current) return;
    setMessages((prev) => {
      const copy = [...prev];
      if (copy.length > 0 && copy[copy.length - 1].error) {
        copy.pop();
      }
      if (copy.length > 0 && copy[copy.length - 1].role === 'user') {
        copy.pop();
      }
      return copy;
    });
    void sendMessage(lastUserPromptRef.current);
  }, [sendMessage]);

  const handleEnrichPlace = useCallback((url: string, enrichment: Partial<GroundedPlace>) => {
    setDiscoveredPlaces((prev) =>
      prev.map((p) => (p.url === url ? { ...p, ...enrichment } : p))
    );
    setMessages((prev) =>
      prev.map((m) =>
        m.places?.some((p) => p.url === url)
          ? {
              ...m,
              places: m.places.map((p) => (p.url === url ? { ...p, ...enrichment } : p)),
            }
          : m
      )
    );
    setSavedPlan((prev) =>
      prev.map((item) =>
        item.place.url === url ? { ...item, place: { ...item.place, ...enrichment } } : item
      )
    );
  }, []);

  const handleAddDiscoveredPlaces = useCallback((newPlaces: GroundedPlace[]) => {
    setDiscoveredPlaces((prev) => {
      const next: Record<string, GroundedPlace> = {};
      prev.forEach((p) => {
        next[p.url] = p;
      });
      newPlaces.forEach((p) => {
        next[p.url] = next[p.url] ? { ...next[p.url], ...p } : p;
      });
      return Object.values(next);
    });
  }, []);

  const handleToggleSavePlace = useCallback((place: GroundedPlace) => {
    setSavedPlan((prev) => {
      const exists = prev.some((item) => item.place.url === place.url);
      if (exists) {
        return prev.filter((item) => item.place.url !== place.url);
      }
      return [
        ...prev,
        {
          id: `plan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          place,
          day: 'Saturday',
          note: '',
        },
      ];
    });
  }, []);

  const handleFocusPlace = useCallback((place: GroundedPlace) => {
    setSelectedPlaceUrl(place.url);
    setMobileTab('map');
  }, []);

  const handleNewChat = useCallback(() => {
    setMessages([]);
    setFollowupSuggestions([]);
    setSelectedPlaceUrl(null);
    previousInteractionIdRef.current = undefined;
    setActiveView('explore');
    setMobileTab('chat');
  }, []);

  const handleNeighborhoodChange = useCallback((neighborhood: string, center: LatLngLiteral) => {
    setPreferences((prev) => ({ ...prev, neighborhood, center }));
    previousInteractionIdRef.current = undefined;
  }, []);

  const handleGroupChange = useCallback((groupSize: GroupSizeOption) => {
    setPreferences((prev) => ({ ...prev, groupSize }));
  }, []);

  const handleBudgetChange = useCallback((budget: BudgetTier) => {
    setPreferences((prev) => ({ ...prev, budget }));
  }, []);

  const handleCategoryChange = useCallback((category: PlaceCategory) => {
    setPreferences((prev) => ({ ...prev, category }));
  }, []);

  return (
    <APIProvider
      apiKey={GOOGLE_MAPS_API_KEY}
      libraries={['places', 'marker', 'routes']}
      language="en"
      region="US"
    >
      <PlacesSearchBridge onReady={registerPlacesSearch} />
      <div className="flex h-screen flex-col bg-slate-50 text-slate-900 overflow-hidden">
        {/* Case A Demo Key quota notice banner */}
        {quotaExceeded && (
          <div className="sticky top-0 z-50 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-center text-xs md:text-sm text-amber-900 shadow-sm">
            <span>
              Google Maps Platform quota reached. If you are the app owner, visit{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-amber-950 underline hover:text-amber-800"
              >
                maps developer site
              </a>{' '}
              for instructions to update your account.
            </span>
          </div>
        )}

        {/* Strict 3-zone Top Bar Contract */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-8 border-b border-slate-200 bg-white px-4 sm:px-6">
          <button
            type="button"
            onClick={() => {
              setActiveView('explore');
              setMobileTab('chat');
            }}
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Weekender
          </button>

          <nav aria-label="Primary" className="hidden md:flex items-center gap-6 text-sm font-medium">
            <button
              type="button"
              onClick={() => setActiveView('explore')}
              className={`relative py-1 whitespace-nowrap shrink-0 transition-colors ${
                activeView === 'explore'
                  ? 'text-slate-900 after:absolute after:bottom-0 after:left-0 after:right-0 after:h-[2px] after:bg-emerald-800'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              Concierge
            </button>
            <button
              type="button"
              onClick={() => setActiveView('plan')}
              className={`relative py-1 whitespace-nowrap shrink-0 transition-colors tabular-nums ${
                activeView === 'plan'
                  ? 'text-slate-900 after:absolute after:bottom-0 after:left-0 after:right-0 after:h-[2px] after:bg-emerald-800'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              Saved Plan ({savedPlan.length})
            </button>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleNewChat}
              className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              New Chat
            </button>
          </div>
        </header>

        {/* Mobile segmented view switcher (keeps sticky header + tabs compact, <= 15% of 844px) */}
        <div
          role="tablist"
          aria-label="View mode"
          className="flex md:hidden shrink-0 border-b border-slate-200 bg-white px-3 py-1.5 gap-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mobileTab === 'chat'}
            onClick={() => {
              setMobileTab('chat');
              setActiveView('explore');
            }}
            className={`flex-1 rounded-md py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              mobileTab === 'chat'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Chat
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobileTab === 'map'}
            onClick={() => setMobileTab('map')}
            className={`flex-1 rounded-md py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              mobileTab === 'map'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Map
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobileTab === 'plan'}
            onClick={() => {
              setMobileTab('plan');
              setActiveView('plan');
            }}
            className={`flex-1 rounded-md py-1.5 text-xs font-medium whitespace-nowrap tabular-nums transition-colors ${
              mobileTab === 'plan'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Plan ({savedPlan.length})
          </button>
        </div>

        {/* Main Split Workspace */}
        <main className="flex flex-1 min-h-0 overflow-hidden">
          {/* Left pane: Concierge Chat or Saved Plan */}
          <div
            className={`${
              mobileTab === 'map' ? 'hidden md:flex' : 'flex'
            } w-full flex-col min-h-0 border-r border-slate-200 md:w-[46%] lg:w-[44%]`}
          >
            {activeView === 'explore' && mobileTab !== 'plan' ? (
              <>
                <ContextBar
                  preferences={preferences}
                  onOpenNeighborhoodPicker={() => setNeighborhoodModalOpen(true)}
                  onChangeGroupSize={handleGroupChange}
                  onChangeBudget={handleBudgetChange}
                  onChangeCategory={handleCategoryChange}
                />
                <div className="flex-1 min-h-0">
                  <ChatPanel
                    messages={messages}
                    preferences={preferences}
                    isLoading={isLoading}
                    followupSuggestions={followupSuggestions}
                    savedPlaceUrls={savedPlaceUrls}
                    selectedPlaceUrl={selectedPlaceUrl}
                    onSendMessage={(t) => void sendMessage(t)}
                    onRetryLast={handleRetryLast}
                    onFocusPlace={handleFocusPlace}
                    onToggleSavePlace={handleToggleSavePlace}
                  />
                </div>
              </>
            ) : (
              <div className="flex-1 min-h-0">
                <SavedPlanPanel
                  items={savedPlan}
                  showRoute={showRoute}
                  travelMode={travelMode}
                  routeSummary={routeSummary}
                  onToggleRoute={() => setShowRoute((prev) => !prev)}
                  onChangeTravelMode={setTravelMode}
                  onMoveItem={(from, to) => setSavedPlan((prev) => reorderPlanItems(prev, from, to))}
                  onRemoveItem={(id) =>
                    setSavedPlan((prev) => prev.filter((item) => item.id !== id))
                  }
                  onUpdateDay={(id, day) =>
                    setSavedPlan((prev) =>
                      prev.map((item) => (item.id === id ? { ...item, day } : item))
                    )
                  }
                  onUpdateNote={(id, note) =>
                    setSavedPlan((prev) =>
                      prev.map((item) => (item.id === id ? { ...item, note } : item))
                    )
                  }
                  onFocusPlace={handleFocusPlace}
                  onGoExplore={() => {
                    setActiveView('explore');
                    setMobileTab('chat');
                  }}
                />
              </div>
            )}
          </div>

          {/* Right pane: Full-height interactive Google Map */}
          <div
            className={`${
              mobileTab === 'map' ? 'flex' : 'hidden md:flex'
            } flex-1 min-h-0 flex-col`}
          >
            <WeekendMap
              center={preferences.center}
              neighborhoodLabel={preferences.neighborhood}
              places={allPlaces}
              savedPlan={savedPlan}
              selectedPlaceUrl={selectedPlaceUrl}
              showRoute={showRoute}
              travelMode={travelMode}
              onSelectPlace={(p) => setSelectedPlaceUrl(p?.url ?? null)}
              onToggleSavePlace={handleToggleSavePlace}
              onEnrichPlace={handleEnrichPlace}
              onAddDiscoveredPlaces={handleAddDiscoveredPlaces}
              onRouteSummary={setRouteSummary}
            />
          </div>
        </main>

        {neighborhoodModalOpen && (
          <NeighborhoodPicker
            currentNeighborhood={preferences.neighborhood}
            onSelect={handleNeighborhoodChange}
            onClose={() => setNeighborhoodModalOpen(false)}
          />
        )}
      </div>
    </APIProvider>
  );
}
