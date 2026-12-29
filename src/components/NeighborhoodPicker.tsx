import { useCallback, useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { Crosshair, MapPin, Search, X } from 'lucide-react';
import type { LatLngLiteral } from '../types/concierge';
import {
  isQuotaError,
  NEIGHBORHOOD_PRESETS,
  notifyQuotaExceeded,
} from '../utils/concierge';

interface NeighborhoodPickerProps {
  currentNeighborhood: string;
  onSelect: (neighborhood: string, center: LatLngLiteral) => void;
  onClose: () => void;
}

export function NeighborhoodPicker({
  currentNeighborhood,
  onSelect,
  onClose,
}: NeighborhoodPickerProps) {
  const placesLib = useMapsLibrary('places');
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<google.maps.places.AutocompleteSuggestion[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);

  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const lastKeyRef = useRef<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const trimmed = query.trim();

  useEffect(() => {
    if (!placesLib) return;
    if (trimmed.length < 2) {
      lastKeyRef.current = null;
      setSuggestions([]);
      setError(null);
      setIsLoading(false);
      return;
    }

    if (lastKeyRef.current === trimmed) return;

    let cancelled = false;
    let completed = false;

    const timer = window.setTimeout(() => {
      if (cancelled) return;
      lastKeyRef.current = trimmed;
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new placesLib.AutocompleteSessionToken();
      }
      setIsLoading(true);
      setError(null);

      placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: trimmed,
        includedPrimaryTypes: ['neighborhood', 'locality', 'sublocality', 'postal_code'],
        sessionToken: sessionTokenRef.current,
      })
        .then((res) => {
          if (cancelled) return;
          completed = true;
          setSuggestions(res.suggestions ?? []);
          setIsLoading(false);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          completed = true;
          setSuggestions([]);
          setIsLoading(false);
          if (isQuotaError(err)) {
            notifyQuotaExceeded();
            setError('Location search quota reached. Try a preset neighborhood below.');
          } else {
            setError('Unable to load suggestions. Try a preset neighborhood below.');
          }
          console.error('Neighborhood autocomplete error:', err);
        });
    }, 280);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (!completed && lastKeyRef.current === trimmed) {
        lastKeyRef.current = null;
        setIsLoading(false);
      }
    };
  }, [placesLib, trimmed]);

  const resetSession = useCallback(() => {
    sessionTokenRef.current = null;
    lastKeyRef.current = null;
    setSuggestions([]);
  }, []);

  const handleSuggestionPick = async (suggestion: google.maps.places.AutocompleteSuggestion) => {
    if (!suggestion.placePrediction) return;
    const place = suggestion.placePrediction.toPlace();
    setIsLoading(true);
    setError(null);
    try {
      await place.fetchFields({
        fields: ['displayName', 'formattedAddress', 'location'],
      });
      if (place.location) {
        const label =
          place.formattedAddress || place.displayName || suggestion.placePrediction.text.text;
        onSelect(label, {
          lat: place.location.lat(),
          lng: place.location.lng(),
        });
        resetSession();
        onClose();
      } else {
        setError('Could not resolve coordinates for that area.');
      }
    } catch (err) {
      if (isQuotaError(err)) {
        notifyQuotaExceeded();
      }
      setError('Unable to fetch details for that area right now.');
      console.error('Neighborhood fetchFields error:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleUseLocation = () => {
    if (!navigator.geolocation) {
      setError('Geolocation is not available in this browser.');
      return;
    }
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        onSelect('Near My Location', {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
        onClose();
      },
      () => {
        setLocating(false);
        setError('Location access was denied. Choose a neighborhood below.');
      },
      { timeout: 8000 }
    );
  };

  return (
    <div
      role="dialog"
      aria-label="Choose neighborhood"
      className="fixed inset-0 z-40 flex items-start justify-center bg-slate-900/35 px-4 pt-20 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Choose Neighborhood
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close neighborhood picker"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400"
              aria-hidden="true"
            />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search a neighborhood, district, or city..."
              aria-label="Search neighborhood"
              className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-800 focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={handleUseLocation}
            disabled={locating}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-60 transition-colors"
          >
            <Crosshair className="w-4 h-4 text-emerald-800" aria-hidden="true" />
            <span>{locating ? 'Finding your location...' : 'Use my current location'}</span>
          </button>

          {error && (
            <p role="alert" className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          {isLoading && (
            <p className="text-xs text-slate-500">Searching neighborhoods...</p>
          )}

          {suggestions.length > 0 && (
            <div className="space-y-1 border-t border-slate-100 pt-3">
              <p className="text-xs font-medium text-slate-500 px-1 pb-1">Search results</p>
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 overflow-hidden">
                {suggestions.map((s) => {
                  const pred = s.placePrediction;
                  if (!pred) return null;
                  return (
                    <li key={pred.placeId || pred.text.text}>
                      <button
                        type="button"
                        onClick={() => void handleSuggestionPick(s)}
                        className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm text-slate-800 hover:bg-slate-50 transition-colors"
                      >
                        <MapPin className="w-4 h-4 shrink-0 text-emerald-800" aria-hidden="true" />
                        <span className="truncate">{pred.text.text}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <div className="space-y-2 border-t border-slate-100 pt-3">
            <p className="text-xs font-medium text-slate-500 px-1">Popular neighborhoods</p>
            <div className="grid grid-cols-2 gap-2">
              {NEIGHBORHOOD_PRESETS.map((preset) => {
                const fullName = `${preset.label}, ${preset.city}`;
                const active = currentNeighborhood === fullName;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      onSelect(fullName, preset.center);
                      onClose();
                    }}
                    className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                      active
                        ? 'border-emerald-800 bg-emerald-50/70 text-emerald-950'
                        : 'border-slate-200 bg-white text-slate-800 hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-sm font-medium truncate">{preset.label}</div>
                    <div className="text-xs text-slate-500 truncate">{preset.city}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
