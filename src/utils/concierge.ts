import type {
  BudgetTier,
  GroundedPlace,
  GroupSizeOption,
  NeighborhoodOption,
  PlaceCategory,
  ReviewSnippet,
  SavedPlanItem,
  UserPreferences,
} from '../types/concierge';

/**
 * Generic neighborhood district centers only (no pre-filled venues or places).
 * All venue recommendations, addresses, ratings, and reviews are loaded live
 * from Google Maps Grounding and Places API (New).
 */
export const NEIGHBORHOOD_PRESETS: NeighborhoodOption[] = [
  {
    id: 'mission-sf',
    label: 'Mission District',
    city: 'San Francisco, CA',
    center: { lat: 37.7599, lng: -122.4148 },
  },
  {
    id: 'williamsburg-nyc',
    label: 'Williamsburg',
    city: 'Brooklyn, NY',
    center: { lat: 40.7142, lng: -73.9614 },
  },
  {
    id: 'silver-lake-la',
    label: 'Silver Lake',
    city: 'Los Angeles, CA',
    center: { lat: 34.0869, lng: -118.2702 },
  },
  {
    id: 'capitol-hill-sea',
    label: 'Capitol Hill',
    city: 'Seattle, WA',
    center: { lat: 47.6253, lng: -122.3222 },
  },
  {
    id: 'wicker-park-chi',
    label: 'Wicker Park',
    city: 'Chicago, IL',
    center: { lat: 41.9088, lng: -87.6796 },
  },
  {
    id: 'south-congress-atx',
    label: 'South Congress',
    city: 'Austin, TX',
    center: { lat: 30.2494, lng: -97.7494 },
  },
];

export const DEFAULT_PREFERENCES: UserPreferences = {
  neighborhood: `${NEIGHBORHOOD_PRESETS[0].label}, ${NEIGHBORHOOD_PRESETS[0].city}`,
  center: NEIGHBORHOOD_PRESETS[0].center,
  groupSize: '2',
  budget: 'mid',
  category: 'all',
};

export const BUDGET_LABELS: Record<BudgetTier, { label: string; short: string; guidance: string }> = {
  free: {
    label: 'Free',
    short: 'Free',
    guidance: 'free parks, trails, viewpoints, galleries, and no-cost local events',
  },
  low: {
    label: 'Under $25/person',
    short: '$',
    guidance: 'casual budget-friendly spots, bakeries, taco counters, and inexpensive outings under $25 per person',
  },
  mid: {
    label: '$25–$60/person',
    short: '$$',
    guidance: 'well-loved neighborhood bistros, craft cafes, patios, and moderate activities around $25–$60 per person',
  },
  high: {
    label: '$60+/person',
    short: '$$$',
    guidance: 'special-occasion dining, tasting menus, boutique experiences, and upscale lounges above $60 per person',
  },
};

export const GROUP_LABELS: Record<GroupSizeOption, string> = {
  '1': 'Solo',
  '2': '2 people',
  '3-4': '3–4 people',
  '5+': '5+ group',
};

export function sanitizeHttpsUrl(rawUrl: string | undefined | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function inferPlaceCategory(
  name: string,
  types?: string[] | null,
  fallback: Exclude<PlaceCategory, 'all'> = 'activity'
): Exclude<PlaceCategory, 'all'> {
  const normalizedTypes = (types ?? []).map((t) => t.toLowerCase());
  const lowerName = name.toLowerCase();

  if (
    normalizedTypes.some((t) =>
      ['park', 'national_park', 'state_park', 'botanical_garden', 'garden', 'hiking_area', 'dog_park', 'playground', 'picnic_ground', 'beach'].includes(t)
    ) ||
    /\b(park|garden|trail|beach|overlook|plaza|greenway|arboretum|woods|grove|creek)\b/.test(lowerName)
  ) {
    return 'park';
  }

  if (
    normalizedTypes.some((t) =>
      [
        'restaurant',
        'cafe',
        'coffee_shop',
        'bakery',
        'bar',
        'pub',
        'bistro',
        'brunch_restaurant',
        'ice_cream_shop',
        'pizza_restaurant',
        'ramen_restaurant',
        'sushi_restaurant',
        'mexican_restaurant',
        'italian_restaurant',
        'wine_bar',
        'brewery',
        'food',
        'meal_takeaway',
      ].includes(t)
    ) ||
    /\b(restaurant|cafe|coffee|bakery|bistro|taqueria|kitchen|grill|bar|pub|brewery|ramen|sushi|pizzeria|pizza|trattoria|deli|diner|eatery|gelato|creamery|roasters|tea house|patisserie)\b/.test(
      lowerName
    )
  ) {
    return 'restaurant';
  }

  return fallback;
}

export function normalizeReviewSnippets(rawSnippets: unknown): ReviewSnippet[] {
  if (!Array.isArray(rawSnippets)) return [];
  const out: ReviewSnippet[] = [];
  for (const item of rawSnippets) {
    if (typeof item === 'string' && item.trim()) {
      out.push({ text: item.trim() });
    } else if (item && typeof item === 'object') {
      const obj = item as Record<string, unknown>;
      const textCandidate =
        typeof obj.text === 'string'
          ? obj.text
          : typeof obj.snippet === 'string'
            ? obj.snippet
            : typeof obj.review_text === 'string'
              ? obj.review_text
              : typeof obj.content === 'string'
                ? obj.content
                : '';
      if (textCandidate.trim()) {
        const safeUrl = sanitizeHttpsUrl(
          typeof obj.google_maps_uri === 'string'
            ? obj.google_maps_uri
            : typeof obj.url === 'string'
              ? obj.url
              : null
        );
        out.push({
          text: textCandidate.trim(),
          author: typeof obj.author === 'string' ? obj.author : undefined,
          url: safeUrl ?? undefined,
        });
      }
    }
  }
  return out.slice(0, 2);
}

/**
 * Extracts grounded Google Maps place links and review snippets from a Gemini
 * Interactions API response (`google_maps_result` steps + `place_citation` /
 * `url_citation` annotations on `model_output` text blocks).
 */
export function extractPlacesFromInteraction(
  interaction: { steps?: Array<Record<string, unknown>> } | null | undefined,
  preferredCategory: PlaceCategory = 'all'
): GroundedPlace[] {
  const fallbackCategory: Exclude<PlaceCategory, 'all'> =
    preferredCategory === 'all' ? 'activity' : preferredCategory;
  const byUrl = new Map<string, GroundedPlace>();

  const steps = interaction?.steps;
  if (!Array.isArray(steps)) return [];

  const addPlace = (name: string | undefined, url: string | undefined, rawSnippets?: unknown) => {
    const safeUrl = sanitizeHttpsUrl(url);
    if (!safeUrl) return;
    const cleanName = (name ?? '').trim() || 'View on Google Maps';
    const existing = byUrl.get(safeUrl);
    const snippets = normalizeReviewSnippets(rawSnippets);
    if (existing) {
      if (existing.name === 'View on Google Maps' && cleanName !== 'View on Google Maps') {
        existing.name = cleanName;
        existing.category = inferPlaceCategory(cleanName, null, fallbackCategory);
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
      category: inferPlaceCategory(cleanName, null, fallbackCategory),
      reviewSnippets: snippets,
      source: 'grounding',
    });
  };

  for (const step of steps) {
    if (!step || typeof step !== 'object') continue;
    const stepType = step.type;

    if (stepType === 'google_maps_result' && Array.isArray(step.result)) {
      for (const res of step.result) {
        if (!res || typeof res !== 'object') continue;
        const places = (res as Record<string, unknown>).places;
        if (!Array.isArray(places)) continue;
        for (const p of places) {
          if (!p || typeof p !== 'object') continue;
          const placeObj = p as Record<string, unknown>;
          addPlace(
            typeof placeObj.name === 'string' ? placeObj.name : undefined,
            typeof placeObj.url === 'string' ? placeObj.url : undefined,
            placeObj.review_snippets
          );
        }
      }
    } else if (stepType === 'model_output' && Array.isArray(step.content)) {
      for (const block of step.content) {
        if (!block || typeof block !== 'object') continue;
        const blockObj = block as Record<string, unknown>;
        if (blockObj.type !== 'text' || !Array.isArray(blockObj.annotations)) continue;
        for (const ann of blockObj.annotations) {
          if (!ann || typeof ann !== 'object') continue;
          const annObj = ann as Record<string, unknown>;
          if (annObj.type === 'place_citation') {
            addPlace(
              typeof annObj.name === 'string' ? annObj.name : undefined,
              typeof annObj.url === 'string' ? annObj.url : undefined,
              annObj.review_snippets
            );
          } else if (annObj.type === 'url_citation') {
            addPlace(
              typeof annObj.title === 'string' ? annObj.title : undefined,
              typeof annObj.url === 'string' ? annObj.url : undefined
            );
          }
        }
      }
    }
  }

  return Array.from(byUrl.values());
}

export function buildSystemInstruction(prefs: UserPreferences): string {
  const budgetInfo = BUDGET_LABELS[prefs.budget];
  const groupText = GROUP_LABELS[prefs.groupSize];
  const focusClause =
    prefs.category === 'all'
      ? 'Balance recommendations across great local restaurants/cafes, parks/outdoor spaces, and engaging activities.'
      : `Prioritize ${prefs.category === 'restaurant' ? 'restaurants, cafes, and dining' : prefs.category === 'park' ? 'parks, gardens, and outdoor spaces' : 'activities, culture, markets, and experiences'}.`;

  return [
    'You are Weekender, a warm, knowledgeable local weekend concierge.',
    `Current traveler context: Neighborhood: ${prefs.neighborhood}. Group size: ${groupText}. Budget: ${budgetInfo.label} (${budgetInfo.guidance}).`,
    focusClause,
    'Always use real-time Google Maps data via the Google Maps tool to verify venue names, vibes, typical crowd suitability, and location proximity.',
    'Do not invent place names, addresses, ratings, or opening hours from memory.',
    'Tailor seating/space notes specifically to the group size and note practical cost expectations for the budget tier.',
    'Keep responses concise, scannable, and well-structured using short Markdown sections and bullet points with bold place names.',
    'End with a brief practical tip (timing, transit/walking order, or reservation advice) without lecturing or filler.',
  ].join(' ');
}

export function buildStarterPrompts(prefs: UserPreferences): string[] {
  const area = prefs.neighborhood.split(',')[0].trim() || 'this neighborhood';
  const group =
    prefs.groupSize === '1' ? 'solo' : prefs.groupSize === '2' ? 'two of us' : `a group of ${prefs.groupSize}`;

  return [
    `Plan a relaxed Saturday afternoon in ${area} for ${group}`,
    `Recommend top parks and scenic walks near ${area}`,
    `Suggest a lunch spot and nearby activity for ${group}`,
  ];
}

export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters <= 0) return '0 m';
  const miles = meters / 1609.344;
  if (miles < 0.2) {
    return `${Math.round(meters)} m`;
  }
  return `${miles.toFixed(1)} mi`;
}

export function formatDuration(millis: number): string {
  if (!Number.isFinite(millis) || millis <= 0) return '0 min';
  const totalMinutes = Math.round(millis / 60000);
  if (totalMinutes < 60) {
    return `${Math.max(1, totalMinutes)} min`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
}

export function formatPriceLevel(priceLevel?: string | number | null): string | null {
  if (priceLevel == null) return null;
  const map: Record<string, string> = {
    PRICE_LEVEL_FREE: 'Free',
    PRICE_LEVEL_INEXPENSIVE: '$',
    PRICE_LEVEL_MODERATE: '$$',
    PRICE_LEVEL_EXPENSIVE: '$$$',
    PRICE_LEVEL_VERY_EXPENSIVE: '$$$$',
    FREE: 'Free',
    INEXPENSIVE: '$',
    MODERATE: '$$',
    EXPENSIVE: '$$$',
    VERY_EXPENSIVE: '$$$$',
    '0': 'Free',
    '1': '$',
    '2': '$$',
    '3': '$$$',
    '4': '$$$$',
  };
  return map[String(priceLevel).toUpperCase()] ?? null;
}

export function reorderPlanItems(
  items: SavedPlanItem[],
  fromIndex: number,
  toIndex: number
): SavedPlanItem[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length ||
    fromIndex === toIndex
  ) {
    return items;
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function isQuotaError(err: unknown): boolean {
  if (!err) return false;
  const text = err instanceof Error ? `${err.name} ${err.message}` : String(err);
  const upper = text.toUpperCase();
  return (
    upper.includes('OVER_QUERY_LIMIT') ||
    upper.includes('RESOURCE_EXHAUSTED') ||
    upper.includes('OVERQUOTAMAPERROR') ||
    upper.includes('QUOTAEXCEEDEDERROR') ||
    upper.includes('QUOTA EXCEEDED') ||
    upper.includes('429')
  );
}

export function notifyQuotaExceeded(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
}

export type MarkdownInline =
  | { type: 'text'; text: string }
  | { type: 'bold'; text: string }
  | { type: 'link'; text: string; url: string };

export type MarkdownBlock =
  | { type: 'heading'; level: number; inlines: MarkdownInline[] }
  | { type: 'paragraph'; inlines: MarkdownInline[] }
  | { type: 'list'; ordered: boolean; items: MarkdownInline[][] };

export function parseInlineMarkdown(line: string): MarkdownInline[] {
  const result: MarkdownInline[] = [];
  const tokenRegex = /(\[[^\]]+\]\((https?:\/\/[^\s)]+)\)|\*\*[^*]+\*\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      result.push({ type: 'text', text: line.slice(lastIndex, match.index) });
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      result.push({ type: 'bold', text: token.slice(2, -2) });
    } else if (token.startsWith('[')) {
      const linkMatch = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(token);
      if (linkMatch) {
        const safeUrl = sanitizeHttpsUrl(linkMatch[2]);
        if (safeUrl) {
          result.push({ type: 'link', text: linkMatch[1], url: safeUrl });
        } else {
          result.push({ type: 'text', text: linkMatch[1] });
        }
      }
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < line.length) {
    result.push({ type: 'text', text: line.slice(lastIndex) });
  }
  return result.length > 0 ? result : [{ type: 'text', text: '' }];
}

export function parseMarkdownBlocks(raw: string): MarkdownBlock[] {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      i++;
      continue;
    }

    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length,
        inlines: parseInlineMarkdown(headingMatch[2].trim()),
      });
      i++;
      continue;
    }

    if (/^[-*•]\s+/.test(trimmed)) {
      const items: MarkdownInline[][] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(parseInlineMarkdown(lines[i].trim().replace(/^[-*•]\s+/, '')));
        i++;
      }
      blocks.push({ type: 'list', ordered: false, items });
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: MarkdownInline[][] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(parseInlineMarkdown(lines[i].trim().replace(/^\d+\.\s+/, '')));
        i++;
      }
      blocks.push({ type: 'list', ordered: true, items });
      continue;
    }

    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^#{1,4}\s+/.test(lines[i].trim()) &&
      !/^[-*•]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    blocks.push({
      type: 'paragraph',
      inlines: parseInlineMarkdown(paraLines.join(' ')),
    });
  }

  return blocks;
}

export function getCategoryMeta(category: Exclude<PlaceCategory, 'all'>): {
  label: string;
  pinBg: string;
  pinBorder: string;
  badgeText: string;
} {
  switch (category) {
    case 'restaurant':
      return {
        label: 'Dining',
        pinBg: '#B45309',
        pinBorder: '#78350F',
        badgeText: 'Food',
      };
    case 'park':
      return {
        label: 'Park',
        pinBg: '#166534',
        pinBorder: '#14532D',
        badgeText: 'Park',
      };
    case 'activity':
    default:
      return {
        label: 'Activity',
        pinBg: '#1D4ED8',
        pinBorder: '#1E3A8A',
        badgeText: 'Activity',
      };
  }
}
