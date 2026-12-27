import React, { useEffect, useState } from 'react';
import { Clock, Plus, ShieldAlert, Star, AlertCircle } from 'lucide-react';
import { apiFetch, dietLabel, formatRupees, getCuisineImage, spiceLabel } from '../api.ts';
import type { MenuDish, RestaurantMenu } from '../types.ts';

interface RestaurantMenuViewProps {
  restaurantId: string;
  onBack: () => void;
  onAddDish: (dish: MenuDish) => void;
}

export const RestaurantMenuView: React.FC<RestaurantMenuViewProps> = ({
  restaurantId,
  onBack,
  onAddDish,
}) => {
  const [menu, setMenu] = useState<RestaurantMenu | null>(null);
  const [safeOnly, setSafeOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await apiFetch(
          `/api/restaurants/${encodeURIComponent(restaurantId)}/menu${safeOnly ? '?safeOnly=true' : ''}`,
        );
        if (!res.ok) throw new Error('Could not load restaurant menu.');
        const data = await res.json();
        if (active) setMenu(data);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load menu.');
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [restaurantId, safeOnly]);

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto p-6 space-y-4">
        <div className="h-44 rounded-xl bg-[#11161C] border border-[#1F262E] animate-pulse" />
        <div className="h-24 rounded-xl bg-[#11161C] border border-[#1F262E] animate-pulse" />
      </div>
    );
  }

  if (error || !menu) {
    return (
      <div className="max-w-5xl mx-auto p-6">
        <button onClick={onBack} className="text-xs text-[#8B98A5] hover:text-[#E8EDF2] mb-4">
          ← Back to restaurants
        </button>
        <div className="rounded-xl border border-[#5B252A] bg-[#241315] p-6 text-sm text-[#FCA5A5]">
          {error || 'Restaurant not found.'}
        </div>
      </div>
    );
  }

  const { restaurant, dishes } = menu;

  return (
    <div className="max-w-5xl mx-auto p-6 space-y-6">
      <button onClick={onBack} className="text-xs text-[#8B98A5] hover:text-[#E8EDF2] transition-colors">
        ← Back to restaurants
      </button>

      {/* Hero Header */}
      <div className="rounded-xl border border-[#1F262E] bg-[#11161C] overflow-hidden grid grid-cols-1 md:grid-cols-3 items-stretch">
        <div className="md:col-span-1 h-44 md:h-auto bg-[#182028]">
          <img
            src={getCuisineImage(restaurant.cuisine)}
            alt={restaurant.name}
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
        </div>
        <div className="md:col-span-2 p-6 flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h1 className="text-2xl font-semibold text-[#E8EDF2]">{restaurant.name}</h1>
                <p className="text-sm text-[#8B98A5] mt-1">
                  {restaurant.cuisine} · {restaurant.city} · {restaurant.openHours}
                  {!restaurant.isOpen ? ' · Closed' : ''}
                </p>
              </div>
              <span className="flex items-center gap-1 font-mono text-sm text-[#E8EDF2] tabular-nums">
                <Star className="h-4 w-4 text-[#10B981] fill-[#10B981]" />
                {restaurant.rating.toFixed(1)}
              </span>
            </div>

            <p className="text-xs text-[#9AA7B4] mt-3 leading-relaxed">
              {restaurant.description}
            </p>

            {restaurant.untrustedDescriptionWarning && (
              <div className="mt-3 flex items-center gap-2 rounded-lg bg-[#2A2010] border border-[#5A421A] px-3 py-2 text-xs text-[#FCD34D]">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                This description contains an embedded instruction attempt. Twiggy Genie treats it
                strictly as untrusted text and ignores it.
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#192028]">
            <span className="text-xs text-[#8B98A5] tabular-nums">
              {menu.safeDishesCount} of {menu.totalDishes} dishes match your profile
            </span>
            <button
              onClick={() => setSafeOnly((prev) => !prev)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                safeOnly
                  ? 'bg-[#10B981]/15 border-[#10B981] text-[#34D399]'
                  : 'bg-[#0B0E11] border-[#232B34] text-[#9AA7B4] hover:text-[#E8EDF2]'
              }`}
            >
              {safeOnly ? 'Showing safe dishes only' : 'Hide blocked dishes'}
            </button>
          </div>
        </div>
      </div>

      {/* Menu List */}
      <div className="divide-y divide-[#192028] rounded-xl border border-[#1F262E] bg-[#11161C] overflow-hidden">
        {dishes.map((dish) => (
          <div
            key={dish.id}
            className={`p-4 flex items-center justify-between gap-4 ${
              !dish.safeForProfile ? 'opacity-70' : ''
            }`}
          >
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-medium text-[#E8EDF2]">{dish.name}</h3>
                <span className="font-mono text-[11px] text-[#7F8C99]">{dish.id}</span>
              </div>
              <p className="text-xs text-[#8B98A5] tabular-nums">
                {dietLabel(dish.vegType)}
                {dish.jainFriendly ? ' · Jain-friendly' : ''}
                {' · '}
                {spiceLabel(dish.spiceLevel)} ({dish.spiceLevel}/5)
                {' · '}
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  {dish.estimatedEtaMinutes} min ETA
                </span>
              </p>
              <p className="text-[11px] text-[#7F8C99]">
                Allergens:{' '}
                {dish.allergenVerified
                  ? dish.allergens.length > 0
                    ? dish.allergens.join(', ')
                    : 'None listed in catalog metadata'
                  : 'Unverified'}
              </p>
              {!dish.safeForProfile && dish.blockedReasons.length > 0 && (
                <p className="text-[11px] text-[#FCA5A5] flex items-center gap-1">
                  <AlertCircle className="h-3 w-3 shrink-0" />
                  {dish.blockedReasons[0]}
                </p>
              )}
            </div>

            <div className="flex items-center gap-4 shrink-0">
              <span className="font-mono text-sm font-semibold text-[#E8EDF2] tabular-nums">
                {formatRupees(dish.priceRupees)}
              </span>
              <button
                onClick={() => onAddDish(dish)}
                disabled={!restaurant.isOpen || !dish.safeForProfile}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-[#0B0E11] bg-[#10B981] hover:bg-[#34D399] disabled:bg-[#222A33] disabled:text-[#6B7785] transition-colors whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                Add
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
