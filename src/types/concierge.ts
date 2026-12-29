export type PlaceCategory = 'restaurant' | 'park' | 'activity' | 'all';

export type BudgetTier = 'free' | 'low' | 'mid' | 'high';

export type GroupSizeOption = '1' | '2' | '3-4' | '5+';

export type TravelMode = 'WALKING' | 'DRIVING';

export interface LatLngLiteral {
  lat: number;
  lng: number;
}

export interface NeighborhoodOption {
  id: string;
  label: string;
  city: string;
  center: LatLngLiteral;
}

export interface UserPreferences {
  neighborhood: string;
  center: LatLngLiteral;
  groupSize: GroupSizeOption;
  budget: BudgetTier;
  category: PlaceCategory;
}

export interface ReviewSnippet {
  text: string;
  author?: string;
  url?: string;
}

export interface GroundedPlace {
  id: string;
  name: string;
  url: string;
  category: Exclude<PlaceCategory, 'all'>;
  reviewSnippets: ReviewSnippet[];
  /** Enriched dynamically via Places API (New) Place.searchByText */
  placeId?: string;
  location?: LatLngLiteral;
  formattedAddress?: string;
  rating?: number;
  userRatingCount?: number;
  priceLevel?: string;
  primaryType?: string;
  openNow?: boolean | null;
  websiteURI?: string;
  source: 'grounding' | 'places_search';
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  places?: GroundedPlace[];
  groundingMode?: 'gemini_maps_grounding' | 'places_sdk';
  error?: string;
}

export interface SavedPlanItem {
  id: string;
  place: GroundedPlace;
  day: 'Saturday' | 'Sunday';
  note: string;
}

export interface RouteSummary {
  distanceMeters: number;
  durationMillis: number;
}

export interface ConciergeApiResponse {
  text: string;
  interactionId?: string;
  places: GroundedPlace[];
  groundingMode?: 'gemini_maps_grounding' | 'places_sdk';
}

export interface FollowupsApiResponse {
  suggestions: string[];
}
