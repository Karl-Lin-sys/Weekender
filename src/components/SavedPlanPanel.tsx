import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Car,
  ExternalLink,
  Footprints,
  MapPin,
  Route,
  Trash2,
} from 'lucide-react';
import type {
  GroundedPlace,
  RouteSummary,
  SavedPlanItem,
  TravelMode,
} from '../types/concierge';
import {
  formatDistance,
  formatDuration,
  formatPriceLevel,
  getCategoryMeta,
} from '../utils/concierge';

interface SavedPlanPanelProps {
  items: SavedPlanItem[];
  showRoute: boolean;
  travelMode: TravelMode;
  routeSummary: RouteSummary | null;
  onToggleRoute: () => void;
  onChangeTravelMode: (mode: TravelMode) => void;
  onMoveItem: (fromIndex: number, toIndex: number) => void;
  onRemoveItem: (id: string) => void;
  onUpdateDay: (id: string, day: 'Saturday' | 'Sunday') => void;
  onUpdateNote: (id: string, note: string) => void;
  onFocusPlace: (place: GroundedPlace) => void;
  onGoExplore: () => void;
}

export function SavedPlanPanel({
  items,
  showRoute,
  travelMode,
  routeSummary,
  onToggleRoute,
  onChangeTravelMode,
  onMoveItem,
  onRemoveItem,
  onUpdateDay,
  onUpdateNote,
  onFocusPlace,
  onGoExplore,
}: SavedPlanPanelProps) {
  const [imgFailed, setImgFailed] = useState(false);

  if (items.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center bg-slate-50 px-6 py-10 text-center">
        <div className="w-full max-w-sm overflow-hidden rounded-xl border border-slate-200 bg-white">
          {!imgFailed ? (
            <img
              src="/src/assets/images/empty_weekend_map_1798523936674.jpg"
              alt="Neighborhood weekend map, coffee cup, and brass compass on a stone table"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="aspect-[4/3] w-full object-cover"
            />
          ) : (
            <div className="flex aspect-[4/3] w-full items-center justify-center bg-gradient-to-br from-slate-100 to-emerald-50">
              <MapPin className="w-10 h-10 text-emerald-800/50" aria-hidden="true" />
            </div>
          )}
        </div>
        <h2 className="mt-6 font-display text-xl font-semibold text-slate-900">
          Your weekend plan is empty
        </h2>
        <p className="mt-2 max-w-xs text-sm leading-relaxed text-slate-600">
          Save restaurants, parks, or activities from your chat or the map to build an ordered
          weekend route.
        </p>
        <button
          type="button"
          onClick={onGoExplore}
          className="mt-5 rounded-lg bg-emerald-900 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 transition-colors"
        >
          Start exploring
        </button>
      </div>
    );
  }

  const locatedCount = items.filter((i) => i.place.location != null).length;

  return (
    <div className="flex h-full min-h-0 flex-col bg-slate-50">
      <div className="border-b border-slate-200 bg-white px-4 py-3.5 sm:px-5 space-y-3 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Weekend Plan ({items.length})
            </h2>
            <p className="text-xs text-slate-500">
              Order your stops and preview a live Google Maps route
            </p>
          </div>

          <button
            type="button"
            disabled={locatedCount < 2}
            onClick={onToggleRoute}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
              showRoute
                ? 'bg-emerald-900 text-white hover:bg-emerald-800'
                : 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
            }`}
          >
            <Route className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{showRoute ? 'Hide route' : 'Show route'}</span>
          </button>
        </div>

        {locatedCount >= 2 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
            <div role="group" aria-label="Travel mode" className="inline-flex rounded-lg bg-slate-100 p-0.5">
              <button
                type="button"
                aria-pressed={travelMode === 'WALKING'}
                onClick={() => onChangeTravelMode('WALKING')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  travelMode === 'WALKING'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Footprints className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Walk</span>
              </button>
              <button
                type="button"
                aria-pressed={travelMode === 'DRIVING'}
                onClick={() => onChangeTravelMode('DRIVING')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  travelMode === 'DRIVING'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Car className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Drive</span>
              </button>
            </div>

            {showRoute && routeSummary && (
              <div className="text-xs font-medium text-emerald-900 tabular-nums">
                {formatDistance(routeSummary.distanceMeters)} · {formatDuration(routeSummary.durationMillis)}
              </div>
            )}
          </div>
        )}
      </div>

      <ol className="custom-scrollbar flex-1 overflow-y-auto px-4 py-4 sm:px-5 space-y-3">
        {items.map((item, idx) => {
          const meta = getCategoryMeta(item.place.category);
          const price = formatPriceLevel(item.place.priceLevel);

          return (
            <li
              key={item.id}
              className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white tabular-nums">
                    {idx + 1}
                  </span>
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => onFocusPlace(item.place)}
                      className="text-left font-display text-[15px] font-semibold leading-snug text-slate-900 hover:text-emerald-900 transition-colors"
                    >
                      {item.place.name}
                    </button>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-slate-500">
                      <span>{meta.label}</span>
                      {item.place.rating != null && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{item.place.rating.toFixed(1)}</span>
                        </>
                      )}
                      {price && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{price}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => onMoveItem(idx, idx - 1)}
                    aria-label={`Move ${item.place.name} earlier`}
                    className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-30 transition-colors"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === items.length - 1}
                    onClick={() => onMoveItem(idx, idx + 1)}
                    aria-label={`Move ${item.place.name} later`}
                    className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-30 transition-colors"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveItem(item.id)}
                    aria-label={`Remove ${item.place.name} from plan`}
                    className="rounded-md p-1 text-slate-400 hover:bg-red-50 hover:text-red-700 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2 pl-9">
                <select
                  aria-label={`Day for ${item.place.name}`}
                  value={item.day}
                  onChange={(e) => onUpdateDay(item.id, e.target.value as 'Saturday' | 'Sunday')}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-700"
                >
                  <option value="Saturday">Saturday</option>
                  <option value="Sunday">Sunday</option>
                </select>

                <input
                  type="text"
                  value={item.note}
                  onChange={(e) => onUpdateNote(item.id, e.target.value)}
                  placeholder="Add timing or note..."
                  aria-label={`Note for ${item.place.name}`}
                  className="min-w-0 flex-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-800 placeholder:text-slate-400 focus:border-emerald-800 focus:bg-white focus:outline-none"
                />

                <a
                  href={item.place.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Open ${item.place.name} in Google Maps`}
                  className="shrink-0 rounded-md p-1.5 text-emerald-800 hover:bg-emerald-50 transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
