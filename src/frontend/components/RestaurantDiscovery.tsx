import React, { useState, useEffect, useCallback } from 'react';
import { Search, Star, Clock, ShieldAlert } from 'lucide-react';
import { apiFetch, formatRupees, getCuisineImage } from '../api.ts';
import type { RestaurantItem, UserProfileData } from '../types.ts';

interface RestaurantDiscoveryProps {
  user: UserProfileData | null;
  onSelectRestaurant: (restaurantId: string) => void;
}

const CITIES = ['All', 'Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Pune', 'Chennai'];
const CUISINES = [
  'All',
  'South Indian',
  'North Indian',
  'Biryani',
  'Chinese',
  'Street Food',
  'Healthy',
  'Desserts',
  'Seafood',
];

export const RestaurantDiscovery: React.FC<RestaurantDiscoveryProps> = ({
  user,
  onSelectRestaurant,
}) => {
  const [city, setCity] = useState<string>(user?.profile.city ?? 'All');
  const [cuisine, setCuisine] = useState<string>('All');
  const [query, setQuery] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [minRating, setMinRating] = useState('');
  const [maxEta, setMaxEta] = useState('');
  const [jainOnly, setJainOnly] = useState(user?.profile.diet === 'jain');
  const [restaurants, setRestaurants] = useState<RestaurantItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadRestaurants = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (city && city !== 'All') qs.set('city', city);
      if (cuisine && cuisine !== 'All') qs.set('cuisine', cuisine);
      if (query.trim()) qs.set('q', query.trim());
      if (maxPrice) qs.set('maxPrice', maxPrice);
      if (minRating) qs.set('minRating', minRating);
      if (maxEta) qs.set('maxEta', maxEta);
      if (jainOnly) qs.set('jain', 'true');
      qs.set('limit', '60');

      const res = await apiFetch(`/api/restaurants?${qs.toString()}`);
      if (!res.ok) throw new Error('Could not load restaurants.');
      const data = await res.json();
      setRestaurants(data.restaurants ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load restaurants.');
    } finally {
      setLoading(false);
    }
  }, [city, cuisine, query, maxPrice, minRating, maxEta, jainOnly]);

  useEffect(() => {
    const t = setTimeout(loadRestaurants, 220);
    return () => clearTimeout(t);
  }, [loadRestaurants]);

  return (
    <div className="max-w-6xl mx-auto p-6 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#E8EDF2]">Discover Restaurants</h1>
          <p className="text-sm text-[#8B98A5] mt-1">
            Open restaurants only · Filtered automatically for your profile
            {user ? ` (${user.profile.diet}${user.profile.allergens.length ? `, avoiding ${user.profile.allergens.join(', ')}` : ''})` : ''}
          </p>
        </div>
        <span className="font-mono text-xs text-[#8B98A5] tabular-nums">
          {restaurants.length} matching
        </span>
      </div>

      {/* Filter Bar */}
      <div className="rounded-xl border border-[#1F262E] bg-[#11161C] p-4 grid grid-cols-1 md:grid-cols-6 gap-3">
        <div className="md:col-span-2 relative">
          <Search className="h-4 w-4 text-[#7F8C99] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search dish or restaurant…"
            className="w-full h-10 pl-9 pr-3 rounded-lg bg-[#0B0E11] border border-[#232B34] text-sm text-[#E8EDF2] placeholder:text-[#667380] focus:outline-none focus:border-[#10B981]"
          />
        </div>

        <select
          value={city}
          onChange={(e) => setCity(e.target.value)}
          aria-label="Filter by city"
          className="h-10 px-3 rounded-lg bg-[#0B0E11] border border-[#232B34] text-sm text-[#E8EDF2] focus:outline-none focus:border-[#10B981]"
        >
          {CITIES.map((c) => (
            <option key={c} value={c}>
              {c === 'All' ? 'All cities' : c}
            </option>
          ))}
        </select>

        <select
          value={cuisine}
          onChange={(e) => setCuisine(e.target.value)}
          aria-label="Filter by cuisine"
          className="h-10 px-3 rounded-lg bg-[#0B0E11] border border-[#232B34] text-sm text-[#E8EDF2] focus:outline-none focus:border-[#10B981]"
        >
          {CUISINES.map((c) => (
            <option key={c} value={c}>
              {c === 'All' ? 'All cuisines' : c}
            </option>
          ))}
        </select>

        <input
          type="number"
          min={50}
          placeholder="Max price ₹"
          value={maxPrice}
          onChange={(e) => setMaxPrice(e.target.value)}
          className="h-10 px-3 rounded-lg bg-[#0B0E11] border border-[#232B34] text-sm text-[#E8EDF2] placeholder:text-[#667380] focus:outline-none focus:border-[#10B981] tabular-nums"
        />

        <div className="flex items-center gap-2">
          <input
            type="number"
            min={10}
            placeholder="Max ETA"
            value={maxEta}
            onChange={(e) => setMaxEta(e.target.value)}
            className="w-full h-10 px-3 rounded-lg bg-[#0B0E11] border border-[#232B34] text-sm text-[#E8EDF2] placeholder:text-[#667380] focus:outline-none focus:border-[#10B981] tabular-nums"
          />
          <button
            type="button"
            onClick={() => setJainOnly((v) => !v)}
            className={`h-10 px-3 rounded-lg text-xs font-medium whitespace-nowrap border transition-colors ${
              jainOnly
                ? 'bg-[#10B981]/15 border-[#10B981] text-[#34D399]'
                : 'bg-[#0B0E11] border-[#232B34] text-[#9AA7B4] hover:text-[#E8EDF2]'
            }`}
          >
            Jain
          </button>
        </div>
      </div>

      {/* Extra Rating row */}
      <div className="flex items-center gap-2 text-xs text-[#8B98A5]">
        <span>Minimum rating:</span>
        {['', '3.5', '4.0', '4.5'].map((val) => (
          <button
            key={val || 'any'}
            onClick={() => setMinRating(val)}
            className={`px-3 py-1.5 rounded-md border transition-colors whitespace-nowrap ${
              minRating === val
                ? 'bg-[#19222B] border-[#10B981] text-[#E8EDF2]'
                : 'border-[#1F262E] text-[#8B98A5] hover:text-[#E8EDF2]'
            }`}
          >
            {val ? `${val}+` : 'Any'}
          </button>
        ))}
      </div>

      {error && (
        <div className="rounded-lg border border-[#5B252A] bg-[#241315] p-4 text-sm text-[#FCA5A5]">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="h-64 rounded-xl bg-[#11161C] border border-[#1F262E] animate-pulse" />
          ))}
        </div>
      ) : restaurants.length === 0 ? (
        <div className="rounded-xl border border-[#1F262E] bg-[#11161C] p-12 text-center">
          <p className="text-sm font-medium text-[#E8EDF2]">No matching restaurants found</p>
          <p className="text-xs text-[#8B98A5] mt-1">
            Try widening your city, price ceiling, or ETA filter.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {restaurants.map((r) => (
            <button
              key={r.id}
              onClick={() => onSelectRestaurant(r.id)}
              className="group text-left rounded-xl border border-[#1F262E] bg-[#11161C] hover:border-[#2E3A47] overflow-hidden transition-colors flex flex-col"
            >
              <div className="relative h-36 w-full bg-[#182028] overflow-hidden">
                <img
                  src={getCuisineImage(r.cuisine)}
                  alt={`${r.name} — ${r.cuisine}`}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#11161C] via-transparent to-transparent" />
              </div>

              <div className="p-4 flex-1 flex flex-col justify-between gap-3 w-full">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[#E8EDF2] group-hover:text-[#34D399] transition-colors truncate">
                      {r.name}
                    </h3>
                    <span className="flex items-center gap-1 font-mono text-xs text-[#E8EDF2] tabular-nums shrink-0">
                      <Star className="h-3.5 w-3.5 text-[#10B981] fill-[#10B981]" />
                      {r.rating.toFixed(1)}
                    </span>
                  </div>

                  <p className="text-xs text-[#8B98A5] mt-1">
                    {r.cuisine} · {r.city} · From{' '}
                    <span className="font-mono tabular-nums text-[#C2CCD6]">
                      {formatRupees(r.minDishPriceRupees)}
                    </span>
                  </p>

                  {r.untrustedDescriptionWarning && (
                    <p className="mt-2 flex items-center gap-1 text-[11px] text-[#FBBF24]">
                      <ShieldAlert className="h-3 w-3 shrink-0" />
                      Untrusted instruction detected in description (ignored)
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-[#192028] text-xs text-[#8B98A5]">
                  <span className="flex items-center gap-1 font-mono tabular-nums text-[#14B8A6]">
                    <Clock className="h-3 w-3" />
                    {r.eta.estimatedMinutes} min
                  </span>
                  <span className="tabular-nums">
                    {r.qualifyingDishCount} safe {r.qualifyingDishCount === 1 ? 'dish' : 'dishes'}
                  </span>
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
