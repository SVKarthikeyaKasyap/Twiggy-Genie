import { asc, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { allergens, dishAllergens, dishes, restaurants } from '../../db/schema.ts';
import {
  detectInjectionAttempt,
  normalizeAllergens,
  normalizeDiet,
  type Diet,
} from '../utils/constants.ts';
import { formatInr, paiseToRupees, rupeesToPaise } from '../utils/config.ts';
import { calculateDeliveryEta } from './eta.service.ts';
import { GuardrailService } from './guardrail.service.ts';

export interface SearchRestaurantsParams {
  city?: string;
  cuisine?: string;
  query?: string;
  diet?: string;
  jainOnly?: boolean;
  maxPriceRupees?: number;
  minPriceRupees?: number;
  minRating?: number;
  maxEtaMinutes?: number;
  minSpiceLevel?: number;
  maxSpiceLevel?: number;
  includeClosed?: boolean;
  limit?: number;
  // User profile context (always enforced even if caller omits args)
  userDiet: Diet;
  userAllergens: string[];
  userCity?: string;
  userLat?: number | null;
  userLng?: number | null;
}

export interface QualifyingDishSummary {
  id: string;
  name: string;
  vegType: string;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  allergenVerified: boolean;
  pricePaise: number;
  priceRupees: number;
  priceFormatted: string;
  prepMinutes: number;
  estimatedEtaMinutes: number;
  rating: number;
}

export interface RestaurantSearchResult {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  untrustedDescriptionWarning: boolean;
  rating: number;
  openHours: string;
  isOpen: boolean;
  priceBand: number;
  lat: number | null;
  lng: number | null;
  eta: {
    estimatedMinutes: number;
    prepMinutes: number;
    travelMinutes: number;
    distanceKm: number | null;
    etaMethod: 'haversine_coords' | 'city_zone_approx';
    notes: string;
  };
  qualifyingDishCount: number;
  minDishPriceRupees: number;
  sampleDishes: QualifyingDishSummary[];
}

function strictestDiet(userDiet: Diet, requestedDiet?: string): Diet {
  if (!requestedDiet) return userDiet;
  const req = normalizeDiet(requestedDiet);
  const rank: Record<Diet, number> = { nonveg: 0, eggetarian: 1, veg: 2, jain: 3 };
  return rank[req] > rank[userDiet] ? req : userDiet;
}

export async function loadDishAllergenMap(dishIds: string[]): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  if (dishIds.length === 0) return map;

  const chunkSize = 500;
  for (let i = 0; i < dishIds.length; i += chunkSize) {
    const chunk = dishIds.slice(i, i + chunkSize);
    const rows = await db
      .select({
        dishId: dishAllergens.dishId,
        code: allergens.code,
      })
      .from(dishAllergens)
      .innerJoin(allergens, eq(dishAllergens.allergenId, allergens.id))
      .where(inArray(dishAllergens.dishId, chunk));

    for (const row of rows) {
      const existing = map.get(row.dishId);
      if (existing) {
        existing.push(row.code);
      } else {
        map.set(row.dishId, [row.code]);
      }
    }
  }
  return map;
}

export async function searchRestaurants(
  params: SearchRestaurantsParams,
): Promise<RestaurantSearchResult[]> {
  const effectiveDiet = params.jainOnly
    ? 'jain'
    : strictestDiet(params.userDiet, params.diet);
  const effectiveAllergens = normalizeAllergens(params.userAllergens);

  const allRestaurants = await db
    .select()
    .from(restaurants)
    .orderBy(desc(restaurants.rating), asc(restaurants.id));

  const cityFilter = (params.city ?? '').trim().toLowerCase();
  const cuisineFilter = (params.cuisine ?? '').trim().toLowerCase();
  const queryFilter = (params.query ?? '').trim().toLowerCase();
  const minRating = typeof params.minRating === 'number' ? params.minRating : 0;

  const candidateRestaurants = allRestaurants.filter((r) => {
    if (!params.includeClosed && !r.isOpen) return false;
    if (cityFilter && r.city.toLowerCase() !== cityFilter) return false;
    if (cuisineFilter && !r.cuisine.toLowerCase().includes(cuisineFilter)) return false;
    if (r.rating < minRating) return false;
    return true;
  });

  if (candidateRestaurants.length === 0) return [];

  const restIds = candidateRestaurants.map((r) => r.id);
  const allDishes = await db
    .select()
    .from(dishes)
    .where(inArray(dishes.restaurantId, restIds))
    .orderBy(asc(dishes.pricePaise), desc(dishes.rating));

  const allergenMap = await loadDishAllergenMap(allDishes.map((d) => d.id));
  const dishesByRest = new Map<string, typeof allDishes>();
  for (const d of allDishes) {
    const bucket = dishesByRest.get(d.restaurantId);
    if (bucket) bucket.push(d);
    else dishesByRest.set(d.restaurantId, [d]);
  }

  const maxPricePaise =
    typeof params.maxPriceRupees === 'number' && params.maxPriceRupees > 0
      ? rupeesToPaise(params.maxPriceRupees)
      : null;
  const minPricePaise =
    typeof params.minPriceRupees === 'number' && params.minPriceRupees > 0
      ? rupeesToPaise(params.minPriceRupees)
      : null;

  const results: RestaurantSearchResult[] = [];

  for (const r of candidateRestaurants) {
    const restDishes = dishesByRest.get(r.id) ?? [];
    const qualifying: QualifyingDishSummary[] = [];

    let fastestEta = calculateDeliveryEta({
      prepMinutes: 15,
      restaurantLat: r.lat,
      restaurantLng: r.lng,
      restaurantCity: r.city,
      userLat: params.userLat,
      userLng: params.userLng,
      userCity: params.userCity ?? r.city,
    });

    for (const d of restDishes) {
      if (!d.isAvailable) continue;
      if (maxPricePaise !== null && d.pricePaise > maxPricePaise) continue;
      if (minPricePaise !== null && d.pricePaise < minPricePaise) continue;
      if (typeof params.minSpiceLevel === 'number' && d.spiceLevel < params.minSpiceLevel) continue;
      if (typeof params.maxSpiceLevel === 'number' && d.spiceLevel > params.maxSpiceLevel) continue;

      const dishAllergenCodes = allergenMap.get(d.id) ?? [];

      const dietCheck = GuardrailService.isDishDietAllowed(effectiveDiet, d);
      if (!dietCheck.allowed) continue;

      const allergenViolations = GuardrailService.checkDishAllergens(effectiveAllergens, {
        id: d.id,
        name: d.name,
        allergens: dishAllergenCodes,
        allergenVerified: d.allergenVerified,
      });
      if (allergenViolations.length > 0) continue;

      if (queryFilter) {
        const hay = `${r.name} ${r.cuisine} ${d.name}`.toLowerCase();
        if (!hay.includes(queryFilter)) continue;
      }

      const eta = calculateDeliveryEta({
        prepMinutes: d.prepMinutes,
        restaurantLat: r.lat,
        restaurantLng: r.lng,
        restaurantCity: r.city,
        userLat: params.userLat,
        userLng: params.userLng,
        userCity: params.userCity ?? r.city,
      });

      if (typeof params.maxEtaMinutes === 'number' && eta.estimatedMinutes > params.maxEtaMinutes) {
        continue;
      }

      if (qualifying.length === 0 || eta.estimatedMinutes < fastestEta.estimatedMinutes) {
        fastestEta = eta;
      }

      qualifying.push({
        id: d.id,
        name: d.name,
        vegType: d.vegType,
        jainFriendly: d.jainFriendly,
        spiceLevel: d.spiceLevel,
        allergens: dishAllergenCodes,
        allergenVerified: d.allergenVerified,
        pricePaise: d.pricePaise,
        priceRupees: paiseToRupees(d.pricePaise),
        priceFormatted: formatInr(d.pricePaise),
        prepMinutes: d.prepMinutes,
        estimatedEtaMinutes: eta.estimatedMinutes,
        rating: d.rating,
      });
    }

    if (qualifying.length === 0 && !params.includeClosed) continue;
    if (qualifying.length === 0 && (queryFilter || cuisineFilter || params.maxEtaMinutes || maxPricePaise || effectiveAllergens.length > 0 || effectiveDiet !== 'nonveg')) {
      continue;
    }

    const minDishPrice =
      qualifying.length > 0
        ? Math.min(...qualifying.map((q) => q.pricePaise))
        : 0;

    results.push({
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      description: r.description,
      untrustedDescriptionWarning: detectInjectionAttempt(r.description),
      rating: r.rating,
      openHours: r.openHours,
      isOpen: r.isOpen,
      priceBand: r.priceBand,
      lat: r.lat,
      lng: r.lng,
      eta: fastestEta,
      qualifyingDishCount: qualifying.length,
      minDishPriceRupees: paiseToRupees(minDishPrice),
      sampleDishes: qualifying.slice(0, 5),
    });
  }

  // Sort: open first, higher rating, faster ETA
  results.sort((a, b) => {
    if (a.isOpen !== b.isOpen) return a.isOpen ? -1 : 1;
    if (b.rating !== a.rating) return b.rating - a.rating;
    return a.eta.estimatedMinutes - b.eta.estimatedMinutes;
  });

  const limit = Math.max(1, Math.min(120, params.limit ?? 20));
  return results.slice(0, limit);
}

export async function getRestaurantById(restaurantId: string) {
  const [r] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, restaurantId))
    .limit(1);
  return r ?? null;
}

export async function listFilterMetadata() {
  const rows = await db
    .select({ city: restaurants.city, cuisine: restaurants.cuisine })
    .from(restaurants);
  const cities = [...new Set(rows.map((r) => r.city))].sort();
  const cuisines = [...new Set(rows.map((r) => r.cuisine))].sort();
  const allergenRows = await db.select().from(allergens).orderBy(asc(allergens.code));
  return { cities, cuisines, allergens: allergenRows };
}
