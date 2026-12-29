import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Tracks a short cooldown when Gemini's built-in google_maps tool returns 429 quota exceeded
// so subsequent turns respond immediately using live Google Maps Places SDK records instead
// of waiting on repeated upstream retry backoff. Automatically retries Maps Grounding after cooldown.
let mapsGroundingCooldownUntil = 0;

const ALLOWED_BUDGETS = new Set(['free', 'low', 'mid', 'high']);
const ALLOWED_GROUPS = new Set(['1', '2', '3-4', '5+']);
const ALLOWED_CATEGORIES = new Set(['all', 'restaurant', 'park', 'activity']);

const BUDGET_GUIDANCE: Record<string, { label: string; guidance: string }> = {
  free: {
    label: 'Free',
    guidance: 'free parks, trails, viewpoints, galleries, and no-cost local events',
  },
  low: {
    label: 'Under $25/person',
    guidance: 'casual budget-friendly spots, bakeries, taco counters, and inexpensive outings under $25 per person',
  },
  mid: {
    label: '$25–$60/person',
    guidance: 'well-loved neighborhood bistros, craft cafes, patios, and moderate activities around $25–$60 per person',
  },
  high: {
    label: '$60+/person',
    guidance: 'special-occasion dining, tasting menus, boutique experiences, and upscale lounges above $60 per person',
  },
};

const GROUP_LABELS: Record<string, string> = {
  '1': 'Solo',
  '2': '2 people',
  '3-4': '3–4 people',
  '5+': '5+ group',
};

function sanitizeUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch {
    return null;
  }
}

function inferCategory(name: string, fallback: 'restaurant' | 'park' | 'activity'): 'restaurant' | 'park' | 'activity' {
  const lower = name.toLowerCase();
  if (/\b(park|garden|trail|beach|overlook|plaza|greenway|arboretum|woods|grove|creek)\b/.test(lower)) {
    return 'park';
  }
  if (
    /\b(restaurant|cafe|coffee|bakery|bistro|taqueria|kitchen|grill|bar|pub|brewery|ramen|sushi|pizzeria|pizza|trattoria|deli|diner|eatery|gelato|creamery|roasters|tea house|patisserie)\b/.test(
      lower
    )
  ) {
    return 'restaurant';
  }
  return fallback;
}

function normalizeSnippets(raw: unknown): Array<{ text: string; author?: string; url?: string }> {
  if (!Array.isArray(raw)) return [];
  const out: Array<{ text: string; author?: string; url?: string }> = [];
  for (const item of raw) {
    if (typeof item === 'string' && item.trim()) {
      out.push({ text: item.trim() });
    } else if (item && typeof item === 'object') {
      const obj = item as Record<string, unknown>;
      const text =
        typeof obj.text === 'string'
          ? obj.text
          : typeof obj.snippet === 'string'
            ? obj.snippet
            : typeof obj.review_text === 'string'
              ? obj.review_text
              : typeof obj.content === 'string'
                ? obj.content
                : '';
      if (text.trim()) {
        const url = sanitizeUrl(obj.google_maps_uri ?? obj.url);
        out.push({
          text: text.trim(),
          ...(typeof obj.author === 'string' ? { author: obj.author } : {}),
          ...(url ? { url } : {}),
        });
      }
    }
  }
  return out.slice(0, 2);
}

function extractPlaces(
  interaction: unknown,
  preferredCategory: string
): Array<{
  id: string;
  name: string;
  url: string;
  category: 'restaurant' | 'park' | 'activity';
  reviewSnippets: Array<{ text: string; author?: string; url?: string }>;
  source: 'grounding';
}> {
  const fallback: 'restaurant' | 'park' | 'activity' =
    preferredCategory === 'restaurant' || preferredCategory === 'park' || preferredCategory === 'activity'
      ? preferredCategory
      : 'activity';

  const steps =
    interaction && typeof interaction === 'object' && Array.isArray((interaction as Record<string, unknown>).steps)
      ? ((interaction as Record<string, unknown>).steps as Array<Record<string, unknown>>)
      : [];

  const byUrl = new Map<
    string,
    {
      id: string;
      name: string;
      url: string;
      category: 'restaurant' | 'park' | 'activity';
      reviewSnippets: Array<{ text: string; author?: string; url?: string }>;
      source: 'grounding';
    }
  >();

  const add = (name: unknown, url: unknown, rawSnippets?: unknown) => {
    const safeUrl = sanitizeUrl(url);
    if (!safeUrl) return;
    const cleanName = typeof name === 'string' && name.trim() ? name.trim() : 'View on Google Maps';
    const snippets = normalizeSnippets(rawSnippets);
    const existing = byUrl.get(safeUrl);
    if (existing) {
      if (existing.name === 'View on Google Maps' && cleanName !== 'View on Google Maps') {
        existing.name = cleanName;
        existing.category = inferCategory(cleanName, fallback);
      }
      if (existing.reviewSnippets.length === 0 && snippets.length > 0) {
        existing.reviewSnippets = snippets;
      }
      return;
    }
    byUrl.set(safeUrl, {
      id: `gmaps-${safeUrl}`,
      name: cleanName,
      url: safeUrl,
      category: inferCategory(cleanName, fallback),
      reviewSnippets: snippets,
      source: 'grounding',
    });
  };

  for (const step of steps) {
    if (!step || typeof step !== 'object') continue;
    if (step.type === 'google_maps_result' && Array.isArray(step.result)) {
      for (const res of step.result) {
        if (!res || typeof res !== 'object') continue;
        const places = (res as Record<string, unknown>).places;
        if (!Array.isArray(places)) continue;
        for (const place of places) {
          if (!place || typeof place !== 'object') continue;
          const p = place as Record<string, unknown>;
          add(p.name, p.url, p.review_snippets);
        }
      }
    } else if (step.type === 'model_output' && Array.isArray(step.content)) {
      for (const block of step.content) {
        if (!block || typeof block !== 'object') continue;
        const b = block as Record<string, unknown>;
        if (b.type !== 'text' || !Array.isArray(b.annotations)) continue;
        for (const ann of b.annotations) {
          if (!ann || typeof ann !== 'object') continue;
          const a = ann as Record<string, unknown>;
          if (a.type === 'place_citation') {
            add(a.name, a.url, a.review_snippets);
          } else if (a.type === 'url_citation') {
            add(a.title, a.url);
          }
        }
      }
    }
  }

  return Array.from(byUrl.values());
}

function formatApiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const upper = raw.toUpperCase();
  if (upper.includes('API_KEY_INVALID') || upper.includes('PERMISSION_DENIED') || upper.includes('403')) {
    return {
      status: 403,
      message: 'Please check your Gemini API key configuration in Settings > Secrets and try again.',
    };
  }
  if (upper.includes('RESOURCE_EXHAUSTED') || upper.includes('429')) {
    return {
      status: 429,
      message: 'The concierge is temporarily rate-limited. Please wait a moment and retry.',
    };
  }
  if (upper.includes('NOT_FOUND') || upper.includes('404')) {
    return {
      status: 404,
      message: 'The requested concierge session or model was not found. Please start a fresh chat.',
    };
  }
  return {
    status: 502,
    message: 'Unable to reach the concierge service right now. Please try again in a moment.',
  };
}

function buildSystemInstruction(
  neighborhood: string,
  groupSize: string,
  budget: string,
  category: string
): string {
  const budgetInfo = BUDGET_GUIDANCE[budget] ?? BUDGET_GUIDANCE.mid;
  const groupText = GROUP_LABELS[groupSize] ?? '2 people';
  const focusClause =
    category === 'all'
      ? 'Balance recommendations across great local restaurants/cafes, parks/outdoor spaces, and engaging activities.'
      : `Prioritize ${
          category === 'restaurant'
            ? 'restaurants, cafes, and dining'
            : category === 'park'
              ? 'parks, gardens, and outdoor spaces'
              : 'activities, culture, markets, and experiences'
        }.`;

  return [
    'You are Weekender, a warm, knowledgeable local weekend concierge.',
    `Current traveler context: Neighborhood: ${neighborhood}. Group size: ${groupText}. Budget: ${budgetInfo.label} (${budgetInfo.guidance}).`,
    focusClause,
    'Always use real-time Google Maps data via the Google Maps tool to verify venue names, vibes, typical crowd suitability, and location proximity.',
    'Do not invent place names, addresses, ratings, or opening hours from memory.',
    'Tailor seating/space notes specifically to the group size and note practical cost expectations for the budget tier.',
    'Keep responses concise, scannable, and well-structured using short Markdown sections and bullet points with bold place names.',
    'End with a brief practical tip (timing, transit/walking order, or reservation advice) without lecturing or filler.',
  ].join(' ');
}

function parseHistory(raw: unknown): Array<{ role: 'user' | 'assistant'; content: string }> {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (item): item is { role: 'user' | 'assistant'; content: string } =>
        Boolean(
          item &&
            typeof item === 'object' &&
            ((item as Record<string, unknown>).role === 'user' ||
              (item as Record<string, unknown>).role === 'assistant') &&
            typeof (item as Record<string, unknown>).content === 'string' &&
            (item as Record<string, unknown>).content
        )
    )
    .slice(-10)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }));
}

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.post('/api/concierge/chat', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({
        error: 'Gemini API key is not configured. Please check Settings > Secrets.',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (!message || message.length > 2000) {
      res.status(400).json({ error: 'Please enter a weekend question (up to 2,000 characters).' });
      return;
    }

    const prefs = (body.preferences && typeof body.preferences === 'object'
      ? body.preferences
      : {}) as Record<string, unknown>;

    const neighborhood =
      typeof prefs.neighborhood === 'string' && prefs.neighborhood.trim()
        ? prefs.neighborhood.trim().slice(0, 140)
        : 'Mission District, San Francisco, CA';
    const groupSize =
      typeof prefs.groupSize === 'string' && ALLOWED_GROUPS.has(prefs.groupSize) ? prefs.groupSize : '2';
    const budget =
      typeof prefs.budget === 'string' && ALLOWED_BUDGETS.has(prefs.budget) ? prefs.budget : 'mid';
    const category =
      typeof prefs.category === 'string' && ALLOWED_CATEGORIES.has(prefs.category) ? prefs.category : 'all';

    const center = (prefs.center && typeof prefs.center === 'object'
      ? prefs.center
      : {}) as Record<string, unknown>;
    const lat = typeof center.lat === 'number' && Number.isFinite(center.lat) && Math.abs(center.lat) <= 90
      ? center.lat
      : 37.7599;
    const lng = typeof center.lng === 'number' && Number.isFinite(center.lng) && Math.abs(center.lng) <= 180
      ? center.lng
      : -122.4148;

    const previousInteractionId =
      typeof body.previousInteractionId === 'string' && body.previousInteractionId.trim().length > 0
        ? body.previousInteractionId.trim().slice(0, 200)
        : undefined;

    const history = parseHistory(body.history);
    const systemInstruction = buildSystemInstruction(neighborhood, groupSize, budget, category);

    interface LivePlaceInput {
      id: string;
      name: string;
      url: string;
      category: 'restaurant' | 'park' | 'activity';
      formattedAddress?: string;
      rating?: number;
      userRatingCount?: number;
      priceLevel?: string;
      primaryType?: string;
      location?: { lat: number; lng: number };
      reviewSnippets: Array<{ text: string; author?: string; url?: string }>;
      source: 'places_search';
    }

    const rawLivePlaces = Array.isArray(body.livePlaces) ? body.livePlaces : [];
    const livePlaces: LivePlaceInput[] = rawLivePlaces
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .slice(0, 10)
      .map((item) => {
        const safeUrl = sanitizeUrl(item.url);
        const name = typeof item.name === 'string' ? item.name.trim() : '';
        if (!safeUrl || !name) return null;
        const locObj =
          item.location && typeof item.location === 'object'
            ? (item.location as Record<string, unknown>)
            : null;
        const validLoc =
          locObj &&
          typeof locObj.lat === 'number' &&
          Number.isFinite(locObj.lat) &&
          typeof locObj.lng === 'number' &&
          Number.isFinite(locObj.lng)
            ? { lat: locObj.lat, lng: locObj.lng }
            : undefined;
        const cat =
          item.category === 'restaurant' || item.category === 'park' || item.category === 'activity'
            ? item.category
            : inferCategory(name, 'activity');

        const parsed: LivePlaceInput = {
          id: typeof item.id === 'string' && item.id ? item.id : `places-${safeUrl}`,
          name,
          url: safeUrl,
          category: cat,
          formattedAddress:
            typeof item.formattedAddress === 'string' ? item.formattedAddress : undefined,
          rating: typeof item.rating === 'number' ? item.rating : undefined,
          userRatingCount:
            typeof item.userRatingCount === 'number' ? item.userRatingCount : undefined,
          priceLevel: typeof item.priceLevel === 'string' ? item.priceLevel : undefined,
          primaryType: typeof item.primaryType === 'string' ? item.primaryType : undefined,
          location: validLoc,
          reviewSnippets: normalizeSnippets(item.reviewSnippets),
          source: 'places_search',
        };
        return parsed;
      })
      .filter((p): p is LivePlaceInput => p !== null);

    const mapsTool = {
      type: 'google_maps' as const,
      latitude: lat,
      longitude: lng,
    };

    const callWithMapsGrounding = async () => {
      if (previousInteractionId) {
        try {
          return await ai.interactions.create({
            model: 'gemini-helium',
            input: message,
            previous_interaction_id: previousInteractionId,
            system_instruction: systemInstruction,
            generation_config: { thinking_level: 'low' },
            tools: [mapsTool],
          });
        } catch (chainErr) {
          const msg = chainErr instanceof Error ? chainErr.message.toUpperCase() : '';
          if (
            msg.includes('NOT_FOUND') ||
            msg.includes('404') ||
            msg.includes('INVALID_ARGUMENT') ||
            msg.includes('400')
          ) {
            const contextualInput =
              history.length > 0
                ? `${history
                    .map((h) => `${h.role === 'user' ? 'Traveler' : 'Weekender'}: ${h.content}`)
                    .join('\n\n')}\n\nTraveler: ${message}`
                : message;
            return ai.interactions.create({
              model: 'gemini-helium',
              input: contextualInput,
              system_instruction: systemInstruction,
              generation_config: { thinking_level: 'low' },
              tools: [mapsTool],
            });
          }
          throw chainErr;
        }
      }
      const contextualInput =
        history.length > 0
          ? `${history
              .map((h) => `${h.role === 'user' ? 'Traveler' : 'Weekender'}: ${h.content}`)
              .join('\n\n')}\n\nTraveler: ${message}`
          : message;
      return ai.interactions.create({
        model: 'gemini-helium',
        input: contextualInput,
        system_instruction: systemInstruction,
        generation_config: { thinking_level: 'low' },
        tools: [mapsTool],
      });
    };

    const callWithLivePlacesContext = async () => {
      const placesDigest = livePlaces
        .map((p, idx) => {
          const parts = [
            `${idx + 1}. **${p.name}** (${p.category})`,
            p.rating != null ? `Rating: ${p.rating.toFixed(1)}` : '',
            p.userRatingCount != null ? `(${p.userRatingCount} reviews)` : '',
            p.priceLevel ? `Price: ${p.priceLevel}` : '',
            p.formattedAddress ? `Address: ${p.formattedAddress}` : '',
          ].filter(Boolean);
          return parts.join(' | ');
        })
        .join('\n');

      const groundedPrompt = [
        history.length > 0
          ? `Recent conversation:\n${history
              .map((h) => `${h.role === 'user' ? 'Traveler' : 'Weekender'}: ${h.content}`)
              .join('\n')}\n`
          : '',
        `Traveler question: ${message}`,
        '',
        'Verified real-time Google Maps Places results for this area (use ONLY these venues; do NOT invent any other place names, ratings, hours, or addresses):',
        placesDigest,
      ]
        .filter(Boolean)
        .join('\n');

      const strictInstruction = [
        systemInstruction,
        'IMPORTANT: Recommend ONLY venues present in the verified real-time Google Maps Places results provided below. Never invent venue names, ratings, opening hours, or prices not listed there. Bold each venue name.',
      ].join(' ');

      return ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: groundedPrompt,
        system_instruction: strictInstruction,
        store: false,
      });
    };

    try {
      const inCooldown = Date.now() < mapsGroundingCooldownUntil;

      if (!inCooldown) {
        try {
          const timeoutPromise =
            livePlaces.length > 0
              ? new Promise<never>((_, reject) =>
                  setTimeout(() => reject(new Error('MAPS_GROUNDING_TIMEOUT')), 8000)
                )
              : null;
          const groundingPromise = callWithMapsGrounding();
          const interaction = timeoutPromise
            ? await Promise.race([
                groundingPromise,
                timeoutPromise,
              ]).catch((err) => {
                groundingPromise.catch(() => undefined);
                throw err;
              })
            : await groundingPromise;
          const text =
            interaction.output_text?.trim() ||
            'I checked Google Maps for your area, though no summary text was returned. Try asking with a more specific craving or activity.';
          const places = extractPlaces(interaction, category);

          res.json({
            text,
            interactionId: interaction.id,
            places,
            groundingMode: 'gemini_maps_grounding',
          });
          return;
        } catch (mapsErr) {
          const errStr = mapsErr instanceof Error ? mapsErr.message.toUpperCase() : '';
          const isFallbackTrigger =
            errStr.includes('RESOURCE_EXHAUSTED') ||
            errStr.includes('429') ||
            errStr.includes('MAPS_GROUNDING_TIMEOUT');
          if (isFallbackTrigger) {
            mapsGroundingCooldownUntil = Date.now() + 10 * 60 * 1000;
            if (livePlaces.length > 0) {
              const fallbackInteraction = await callWithLivePlacesContext();
              res.json({
                text: fallbackInteraction.output_text?.trim() || '',
                places: livePlaces,
                groundingMode: 'places_sdk',
              });
              return;
            }
          }
          throw mapsErr;
        }
      }

      if (livePlaces.length > 0) {
        const interaction = await callWithLivePlacesContext();
        res.json({
          text: interaction.output_text?.trim() || '',
          places: livePlaces,
          groundingMode: 'places_sdk',
        });
        return;
      }

      res.status(429).json({
        error:
          'Google Maps Grounding is temporarily rate-limited on this Gemini key. Upgrade in Settings > Secrets, or click Dining, Parks, or Activities on the map to explore live spots.',
      });
    } catch (err) {
      console.error('Concierge chat error:', err);
      const { status, message: errMsg } = formatApiError(err);
      res.status(status).json({ error: errMsg });
    }
  });

  app.post('/api/concierge/followups', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.json({ suggestions: [] });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const lastReply = typeof body.lastReply === 'string' ? body.lastReply.slice(0, 1800) : '';
    const neighborhood = typeof body.neighborhood === 'string' ? body.neighborhood.slice(0, 120) : '';
    if (!lastReply.trim()) {
      res.json({ suggestions: [] });
      return;
    }

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: `Based on this weekend concierge reply about ${neighborhood || 'a neighborhood'}, suggest exactly 3 very short, natural follow-up questions a traveler might ask next (each under 8 words, no numbering, no quotes):\n\n${lastReply}`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'array',
            items: { type: 'string' },
          },
        },
      });

      const raw = interaction.output_text?.trim() || '[]';
      const parsed = JSON.parse(raw);
      const suggestions = Array.isArray(parsed)
        ? parsed
            .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
            .map((item) => item.trim().slice(0, 64))
            .slice(0, 3)
        : [];
      res.json({ suggestions });
    } catch (err) {
      console.error('Followups generation error:', err);
      res.json({ suggestions: [] });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Weekender server running at http://localhost:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
