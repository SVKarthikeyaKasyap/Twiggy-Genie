import { CITY_DEFAULT_CENTERS } from '../utils/constants.ts';

export interface EtaResult {
  prepMinutes: number;
  travelMinutes: number;
  estimatedMinutes: number;
  distanceKm: number | null;
  etaMethod: 'haversine_coords' | 'city_zone_approx';
  notes: string;
}

const AVG_CITY_SPEED_KMH = 22; // conservative urban delivery speed
const TRAFFIC_BUFFER_MINUTES = 4;
const ROAD_TORTUOSITY_FACTOR = 1.28;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const R = 6371;
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

/**
 * Reproducible ETA calculation:
 * Delivery ETA = dish preparation time + estimated travel time.
 * Uses exact Haversine distance when coordinates exist, or explicitly marked
 * city-zone approximation when coordinates are unavailable.
 */
export function calculateDeliveryEta(params: {
  prepMinutes: number;
  restaurantLat?: number | null;
  restaurantLng?: number | null;
  restaurantCity: string;
  userLat?: number | null;
  userLng?: number | null;
  userCity?: string | null;
}): EtaResult {
  const prepMinutes = Math.max(5, Math.round(params.prepMinutes || 15));

  const hasRestaurantCoords =
    typeof params.restaurantLat === 'number' && typeof params.restaurantLng === 'number';

  const hasUserCoords =
    typeof params.userLat === 'number' && typeof params.userLng === 'number';

  if (hasRestaurantCoords && hasUserCoords) {
    const rawKm = haversineDistanceKm(
      params.restaurantLat!,
      params.restaurantLng!,
      params.userLat!,
      params.userLng!,
    );
    const roadKm = Math.round(rawKm * ROAD_TORTUOSITY_FACTOR * 100) / 100;
    const travelMinutes = Math.max(
      5,
      Math.min(60, Math.round((roadKm / AVG_CITY_SPEED_KMH) * 60 + TRAFFIC_BUFFER_MINUTES)),
    );
    return {
      prepMinutes,
      travelMinutes,
      estimatedMinutes: prepMinutes + travelMinutes,
      distanceKm: roadKm,
      etaMethod: 'haversine_coords',
      notes: `Estimated road distance ${roadKm} km (${AVG_CITY_SPEED_KMH} km/h urban avg + ${TRAFFIC_BUFFER_MINUTES} min traffic buffer).`,
    };
  }

  // Fallback to city center coordinates (explicitly labeled approximate)
  const center =
    CITY_DEFAULT_CENTERS[params.userCity ?? params.restaurantCity] ??
    CITY_DEFAULT_CENTERS[params.restaurantCity];

  if (hasRestaurantCoords && center) {
    const rawKm = haversineDistanceKm(
      params.restaurantLat!,
      params.restaurantLng!,
      center.lat,
      center.lng,
    );
    const roadKm = Math.round(rawKm * ROAD_TORTUOSITY_FACTOR * 100) / 100;
    const travelMinutes = Math.max(
      6,
      Math.min(45, Math.round((roadKm / AVG_CITY_SPEED_KMH) * 60 + TRAFFIC_BUFFER_MINUTES)),
    );
    return {
      prepMinutes,
      travelMinutes,
      estimatedMinutes: prepMinutes + travelMinutes,
      distanceKm: roadKm,
      etaMethod: 'city_zone_approx',
      notes: `Approximate city-zone ETA from restaurant coordinates to ${params.userCity ?? params.restaurantCity} center (~${roadKm} km).`,
    };
  }

  const approxTravel = 14;
  return {
    prepMinutes,
    travelMinutes: approxTravel,
    estimatedMinutes: prepMinutes + approxTravel,
    distanceKm: null,
    etaMethod: 'city_zone_approx',
    notes: 'Approximate city-zone estimate (exact coordinates unavailable).',
  };
}
