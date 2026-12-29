import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Bookmark,
  Check,
  ExternalLink,
  MapPin,
  RotateCcw,
  Send,
} from 'lucide-react';
import type { ChatMessage, GroundedPlace, UserPreferences } from '../types/concierge';
import {
  BUDGET_LABELS,
  buildStarterPrompts,
  formatPriceLevel,
  getCategoryMeta,
  GROUP_LABELS,
} from '../utils/concierge';
import { MarkdownMessage } from './MarkdownMessage';

interface ChatPanelProps {
  messages: ChatMessage[];
  preferences: UserPreferences;
  isLoading: boolean;
  followupSuggestions: string[];
  savedPlaceUrls: Set<string>;
  selectedPlaceUrl: string | null;
  onSendMessage: (text: string) => void;
  onRetryLast: () => void;
  onFocusPlace: (place: GroundedPlace) => void;
  onToggleSavePlace: (place: GroundedPlace) => void;
}

export function ChatPanel({
  messages,
  preferences,
  isLoading,
  followupSuggestions,
  savedPlaceUrls,
  selectedPlaceUrl,
  onSendMessage,
  onRetryLast,
  onFocusPlace,
  onToggleSavePlace,
}: ChatPanelProps) {
  const [draft, setDraft] = useState('');
  const scrollEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, isLoading]);

  const submit = (text: string) => {
    const clean = text.trim();
    if (!clean || isLoading) return;
    onSendMessage(clean);
    setDraft('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    submit(draft);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit(draft);
    }
  };

  const starterPrompts = buildStarterPrompts(preferences);
  const shortArea = preferences.neighborhood.split(',')[0].trim();

  return (
    <div className="flex h-full min-h-0 flex-col bg-slate-50">
      <div
        role="log"
        aria-live="polite"
        aria-label="Concierge conversation"
        className="custom-scrollbar flex-1 overflow-y-auto px-4 py-5 sm:px-5"
      >
        {messages.length === 0 ? (
          <div className="mx-auto flex h-full max-w-xl flex-col justify-center py-6">
            <p className="text-xs font-medium text-emerald-800">
              {shortArea} · {GROUP_LABELS[preferences.groupSize]} · {BUDGET_LABELS[preferences.budget].label}
            </p>
            <h1 className="mt-2 font-display text-[clamp(1.75rem,3vw,2.25rem)] font-semibold leading-[1.15] tracking-tight text-slate-900 text-balance">
              Plan a grounded local weekend
            </h1>
            <p className="mt-2.5 max-w-prose text-[15px] leading-relaxed text-slate-600">
              Ask for restaurants, parks, coffee stops, or afternoon outings. Recommendations come
              live from Google Maps and plot directly on your map so you can save stops into a route.
            </p>

            <div className="mt-6 space-y-2">
              <p className="text-xs font-medium text-slate-500">Try asking</p>
              <div className="space-y-2">
                {starterPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => submit(prompt)}
                    className="group flex w-full items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 text-left text-sm text-slate-800 hover:border-emerald-800/40 hover:bg-emerald-50/30 transition-colors"
                  >
                    <span>{prompt}</span>
                    <ArrowRight
                      className="w-4 h-4 shrink-0 text-slate-400 group-hover:text-emerald-800 transition-colors"
                      aria-hidden="true"
                    />
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="mx-auto max-w-2xl space-y-6 pb-2">
            {messages.map((msg) => {
              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-slate-900 px-4 py-2.5 text-[14.5px] leading-relaxed text-white">
                      {msg.content}
                    </div>
                  </div>
                );
              }

              return (
                <article key={msg.id} className="space-y-3 border-b border-slate-200/80 pb-5 last:border-b-0">
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                    <div className="flex items-center gap-1.5">
                      <span className="font-medium text-slate-800">Weekender</span>
                      {msg.groundingMode && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            {msg.groundingMode === 'gemini_maps_grounding'
                              ? 'Google Maps'
                              : 'Google Maps Places'}
                          </span>
                        </>
                      )}
                    </div>
                    <time className="tabular-nums">{msg.timestamp}</time>
                  </div>

                  {msg.error ? (
                    <div
                      role="alert"
                      className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900 space-y-2"
                    >
                      <p>{msg.error}</p>
                      <button
                        type="button"
                        onClick={onRetryLast}
                        className="inline-flex items-center gap-1.5 rounded-md bg-white border border-red-200 px-3 py-1 text-xs font-medium text-red-900 hover:bg-red-100 transition-colors"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Retry</span>
                      </button>
                    </div>
                  ) : (
                    <>
                      <MarkdownMessage content={msg.content} />

                      {msg.places && msg.places.length > 0 && (
                        <div className="pt-2 space-y-2">
                          <p className="text-xs font-medium text-slate-500">
                            Sources from Google Maps ({msg.places.length})
                          </p>
                          <div className="grid gap-2 sm:grid-cols-2">
                            {msg.places.map((place) => {
                              const saved = savedPlaceUrls.has(place.url);
                              const focused = selectedPlaceUrl === place.url;
                              const meta = getCategoryMeta(place.category);
                              const price = formatPriceLevel(place.priceLevel);

                              return (
                                <div
                                  key={place.id}
                                  className={`flex flex-col justify-between rounded-lg border bg-white p-3 transition-colors ${
                                    focused
                                      ? 'border-emerald-800 ring-1 ring-emerald-800/20'
                                      : 'border-slate-200 hover:border-slate-300'
                                  }`}
                                >
                                  <div>
                                    <div className="flex items-start justify-between gap-2">
                                      <button
                                        type="button"
                                        onClick={() => onFocusPlace(place)}
                                        className="text-left font-medium text-[13.5px] leading-snug text-slate-900 hover:text-emerald-900 transition-colors"
                                      >
                                        {place.name}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => onToggleSavePlace(place)}
                                        aria-label={
                                          saved
                                            ? `Remove ${place.name} from saved plan`
                                            : `Save ${place.name} to weekend plan`
                                        }
                                        className={`shrink-0 rounded-md p-1 transition-colors ${
                                          saved
                                            ? 'bg-emerald-900 text-white'
                                            : 'text-slate-400 hover:bg-slate-100 hover:text-slate-800'
                                        }`}
                                      >
                                        {saved ? (
                                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                        ) : (
                                          <Bookmark className="w-3.5 h-3.5" aria-hidden="true" />
                                        )}
                                      </button>
                                    </div>

                                    <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-500">
                                      <span>{meta.label}</span>
                                      {place.rating != null && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <span className="tabular-nums font-medium text-slate-700">
                                            {place.rating.toFixed(1)}
                                          </span>
                                          {place.userRatingCount != null && (
                                            <span className="tabular-nums">
                                              ({place.userRatingCount.toLocaleString()})
                                            </span>
                                          )}
                                        </>
                                      )}
                                      {price && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <span>{price}</span>
                                        </>
                                      )}
                                    </div>

                                    {place.reviewSnippets[0] && (
                                      <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-600">
                                        &ldquo;{place.reviewSnippets[0].text}&rdquo;
                                      </p>
                                    )}
                                  </div>

                                  <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-2 text-xs">
                                    <button
                                      type="button"
                                      onClick={() => onFocusPlace(place)}
                                      className="inline-flex items-center gap-1 font-medium text-slate-700 hover:text-emerald-900 transition-colors"
                                    >
                                      <MapPin className="w-3 h-3" aria-hidden="true" />
                                      <span>Show on map</span>
                                    </button>
                                    <a
                                      href={place.url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-emerald-800 hover:text-emerald-950 font-medium transition-colors"
                                    >
                                      <span>Google Maps</span>
                                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                    </a>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </article>
              );
            })}

            {isLoading && (
              <div className="space-y-2.5 py-2" aria-label="Searching Google Maps for recommendations">
                <div className="text-xs font-medium text-slate-500">Checking Google Maps for {shortArea}...</div>
                <div className="h-3.5 w-3/4 rounded bg-slate-200/80 animate-pulse" />
                <div className="h-3.5 w-full rounded bg-slate-200/80 animate-pulse" />
                <div className="h-3.5 w-2/3 rounded bg-slate-200/80 animate-pulse" />
              </div>
            )}

            {!isLoading && followupSuggestions.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {followupSuggestions.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => submit(s)}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-emerald-800/40 hover:text-emerald-950 transition-colors"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}

            <div ref={scrollEndRef} />
          </div>
        )}
      </div>

      <form
        onSubmit={handleSubmit}
        className="border-t border-slate-200 bg-white px-4 py-3 sm:px-5 shrink-0"
      >
        <div className="mx-auto flex max-w-2xl items-end gap-2">
          <label htmlFor="concierge-input" className="sr-only">
            Ask Weekender for local recommendations
          </label>
          <textarea
            ref={textareaRef}
            id="concierge-input"
            rows={1}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              e.target.style.height = 'auto';
              e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
            }}
            onKeyDown={handleKeyDown}
            placeholder={`Ask about restaurants, parks, or things to do in ${shortArea}...`}
            className="flex-1 resize-none rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-800 focus:bg-white focus:outline-none"
          />
          <button
            type="submit"
            disabled={isLoading || !draft.trim()}
            aria-label="Send message"
            className="inline-flex h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-lg bg-emerald-900 px-4 text-sm font-medium text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-45 transition-colors whitespace-nowrap"
          >
            <Send className="w-4 h-4" aria-hidden="true" />
            <span className="hidden sm:inline">Send</span>
          </button>
        </div>
      </form>
    </div>
  );
}
