import { asc, eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { dishes, restaurants } from '../../db/schema.ts';
import {
  detectInjectionAttempt,
  normalizeAllergens,
  type Diet,
} from '../utils/constants.ts';
import { formatInr, paiseToRupees, rupeesToPaise } from '../utils/config.ts';
import { calculateDeliveryEta } from './eta.service.ts';
import { GuardrailService } from './guardrail.service.ts';
import { loadDishAllergenMap } from './restaurant.service.ts';

export interface MenuDishItem {
  id: string;
  restaurantId: string;
  name: string;
  description: string;
  vegType: string;
  jainFriendly: boolean;
  jainVerified: boolean;
  spiceLevel: number;
  allergens: string[];
  allergenVerified: boolean;
  pricePaise: number;
  priceRupees: number;
  priceFormatted: string;
  prepMinutes: number;
  estimatedEtaMinutes: number;
  rating: number;
  isAvailable: boolean;
  safeForProfile: boolean;
  blockedReasons: string[];
  safetyDisclaimer: string;
}

export interface RestaurantMenuResponse {
  restaurant: {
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
  };
  dishes: MenuDishItem[];
  totalDishes: number;
  safeDishesCount: number;
}

export async function getRestaurantMenu(params: {
  restaurantId: string;
  dietFilter?: string;
  jainOnly?: boolean;
  maxPriceRupees?: number;
  maxSpiceLevel?: number;
  minSpiceLevel?: number;
  query?: string;
  safeOnly?: boolean;
  userDiet: Diet;
  userAllergens: string[];
  userCity?: string;
  userLat?: number | null;
  userLng?: number | null;
}): Promise<RestaurantMenuResponse | null> {
  const [restaurant] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, params.restaurantId))
    .limit(1);

  if (!restaurant) return null;

  const restDishes = await db
    .select()
    .from(dishes)
    .where(eq(dishes.restaurantId, restaurant.id))
    .orderBy(asc(dishes.id));

  const allergenMap = await loadDishAllergenMap(restDishes.map((d) => d.id));
  const userAllergens = normalizeAllergens(params.userAllergens);

  const queryFilter = (params.query ?? '').trim().toLowerCase();
  const maxPricePaise =
    typeof params.maxPriceRupees === 'number' && params.maxPriceRupees > 0
      ? rupeesToPaise(params.maxPriceRupees)
      : null;

  const mapped: MenuDishItem[] = [];

  for (const d of restDishes) {
    const dishAllergens = allergenMap.get(d.id) ?? [];
    if (queryFilter && !d.name.toLowerCase().includes(queryFilter)) continue;
    if (maxPricePaise !== null && d.pricePaise > maxPricePaise) continue;
    if (typeof params.minSpiceLevel === 'number' && d.spiceLevel < params.minSpiceLevel) continue;
    if (typeof params.maxSpiceLevel === 'number' && d.spiceLevel > params.maxSpiceLevel) continue;
    if (params.dietFilter && d.vegType !== params.dietFilter.toLowerCase()) continue;
    if (params.jainOnly && (!d.jainFriendly || !d.jainVerified)) continue;

    const safety = GuardrailService.validateDishForUser(
      { diet: params.userDiet, allergens: userAllergens, budgetPaise: Number.MAX_SAFE_INTEGER },
      { id: restaurant.id, name: restaurant.name, isOpen: restaurant.isOpen },
      {
        id: d.id,
        name: d.name,
        vegType: d.vegType,
        jainFriendly: d.jainFriendly,
        jainVerified: d.jainVerified,
        allergenVerified: d.allergenVerified,
        allergens: dishAllergens,
        pricePaise: d.pricePaise,
        isAvailable: d.isAvailable,
      },
    );

    if (params.safeOnly && !safety.allowed) continue;

    const eta = calculateDeliveryEta({
      prepMinutes: d.prepMinutes,
      restaurantLat: restaurant.lat,
      restaurantLng: restaurant.lng,
      restaurantCity: restaurant.city,
      userLat: params.userLat,
      userLng: params.userLng,
      userCity: params.userCity ?? restaurant.city,
    });

    mapped.push({
      id: d.id,
      restaurantId: d.restaurantId,
      name: d.name,
      description: d.description,
      vegType: d.vegType,
      jainFriendly: d.jainFriendly,
      jainVerified: d.jainVerified,
      spiceLevel: d.spiceLevel,
      allergens: dishAllergens,
      allergenVerified: d.allergenVerified,
      pricePaise: d.pricePaise,
      priceRupees: paiseToRupees(d.pricePaise),
      priceFormatted: formatInr(d.pricePaise),
      prepMinutes: d.prepMinutes,
      estimatedEtaMinutes: eta.estimatedMinutes,
      rating: d.rating,
      isAvailable: d.isAvailable,
      safeForProfile: safety.allowed,
      blockedReasons: safety.violations.map((v) => v.message),
      safetyDisclaimer: safety.safetyDisclaimer,
    });
  }

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      description: restaurant.description,
      untrustedDescriptionWarning: detectInjectionAttempt(restaurant.description),
      rating: restaurant.rating,
      openHours: restaurant.openHours,
      isOpen: restaurant.isOpen,
      priceBand: restaurant.priceBand,
      lat: restaurant.lat,
      lng: restaurant.lng,
    },
    dishes: mapped,
    totalDishes: mapped.length,
    safeDishesCount: mapped.filter((d) => d.safeForProfile).length,
  };
}
