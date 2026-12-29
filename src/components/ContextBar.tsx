import { ChevronDown, MapPin, Users } from 'lucide-react';
import type {
  BudgetTier,
  GroupSizeOption,
  PlaceCategory,
  UserPreferences,
} from '../types/concierge';
import { BUDGET_LABELS } from '../utils/concierge';

interface ContextBarProps {
  preferences: UserPreferences;
  onOpenNeighborhoodPicker: () => void;
  onChangeGroupSize: (groupSize: GroupSizeOption) => void;
  onChangeBudget: (budget: BudgetTier) => void;
  onChangeCategory: (category: PlaceCategory) => void;
}

const GROUP_OPTIONS: GroupSizeOption[] = ['1', '2', '3-4', '5+'];
const BUDGET_OPTIONS: BudgetTier[] = ['free', 'low', 'mid', 'high'];
const CATEGORY_OPTIONS: Array<{ value: PlaceCategory; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'restaurant', label: 'Dining' },
  { value: 'park', label: 'Parks' },
  { value: 'activity', label: 'Activities' },
];

export function ContextBar({
  preferences,
  onOpenNeighborhoodPicker,
  onChangeGroupSize,
  onChangeBudget,
  onChangeCategory,
}: ContextBarProps) {
  const shortNeighborhood = preferences.neighborhood.split(',')[0].trim();

  return (
    <section
      aria-label="Weekend preferences"
      className="border-b border-slate-200 bg-white px-4 py-3 sm:px-5 space-y-2.5 shrink-0"
    >
      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={onOpenNeighborhoodPicker}
          aria-label={`Change neighborhood, currently ${preferences.neighborhood}`}
          className="inline-flex min-w-0 max-w-[230px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm font-medium text-slate-900 hover:border-slate-300 hover:bg-slate-100 transition-colors"
        >
          <MapPin className="w-3.5 h-3.5 shrink-0 text-emerald-800" aria-hidden="true" />
          <span className="truncate">{shortNeighborhood}</span>
          <ChevronDown className="w-3.5 h-3.5 shrink-0 text-slate-400" aria-hidden="true" />
        </button>

        <div
          role="group"
          aria-label="Group size"
          className="inline-flex items-center rounded-lg bg-slate-100 p-0.5"
        >
          <Users className="mx-1.5 w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
          {GROUP_OPTIONS.map((opt) => {
            const active = preferences.groupSize === opt;
            return (
              <button
                key={opt}
                type="button"
                aria-pressed={active}
                onClick={() => onChangeGroupSize(opt)}
                className={`whitespace-nowrap shrink-0 rounded-md px-2 py-1 text-xs font-medium tabular-nums transition-colors ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt}
              </button>
            );
          })}
        </div>

        <div
          role="group"
          aria-label="Budget"
          className="inline-flex items-center rounded-lg bg-slate-100 p-0.5"
        >
          {BUDGET_OPTIONS.map((tier) => {
            const active = preferences.budget === tier;
            return (
              <button
                key={tier}
                type="button"
                aria-pressed={active}
                aria-label={`Budget: ${BUDGET_LABELS[tier].label}`}
                onClick={() => onChangeBudget(tier)}
                className={`whitespace-nowrap shrink-0 rounded-md px-2 py-1 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {BUDGET_LABELS[tier].short}
              </button>
            );
          })}
        </div>
      </div>

      <div role="tablist" aria-label="Category focus" className="flex items-center gap-4 border-t border-slate-100 pt-2">
        {CATEGORY_OPTIONS.map((cat) => {
          const active = preferences.category === cat.value;
          return (
            <button
              key={cat.value}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChangeCategory(cat.value)}
              className={`relative whitespace-nowrap shrink-0 pb-1 text-xs font-medium transition-colors ${
                active
                  ? 'text-emerald-900 after:absolute after:bottom-0 after:left-0 after:right-0 after:h-[2px] after:bg-emerald-800 after:rounded-full'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              {cat.label}
            </button>
          );
        })}
      </div>
    </section>
  );
}
