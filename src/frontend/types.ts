export type Diet = 'veg' | 'nonveg' | 'jain' | 'eggetarian';

export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export interface UserProfileData {
  userId: number;
  uid: string;
  email: string;
  displayName: string | null;
  authMethod: 'firebase' | 'api_token';
  isEvalUser: boolean;
  profile: {
    diet: Diet;
    city: string;
    budgetPaise: number;
    budgetRupees: number;
    defaultSpiceMax: number | null;
    allergens: string[];
  };
  defaultAddress: UserAddress | null;
}

export interface UserAddress {
  id: number;
  label: string;
  line1: string;
  area: string | null;
  city: string;
  pincode: string | null;
  lat: number | null;
  lng: number | null;
  isDefault?: boolean;
}

export interface ApiTokenMeta {
  id: number;
  tokenPrefix: string;
  label: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface QualifyingDish {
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

export interface RestaurantItem {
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
  sampleDishes: QualifyingDish[];
}

export interface MenuDish {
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

export interface RestaurantMenu {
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
  };
  dishes: MenuDish[];
  totalDishes: number;
  safeDishesCount: number;
}

export interface CartItem {
  id: number;
  dishId: string;
  name: string;
  vegType: string;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  allergenVerified: boolean;
  unitPricePaise: number;
  unitPriceRupees: number;
  quantity: number;
  lineTotalPaise: number;
  lineTotalRupees: number;
  prepMinutes: number;
  isAvailable: boolean;
}

export interface CartData {
  cartId: number;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    isOpen: boolean;
    rating: number;
  } | null;
  items: CartItem[];
  itemCount: number;
  subtotalPaise: number;
  subtotalRupees: number;
  deliveryFeePaise: number;
  deliveryFeeRupees: number;
  taxPaise: number;
  taxRupees: number;
  discountPaise: number;
  totalPaise: number;
  totalRupees: number;
  totalFormatted: string;
  estimatedMinutes: number | null;
  etaMethod: 'haversine_coords' | 'city_zone_approx' | null;
  budgetRupees: number;
  exceedsBudget: boolean;
  requiresHighValueAck: boolean;
  validationErrors: Array<{ code: string; message: string; severity: string; dishId?: string }>;
  currency: string;
  gstRate: number;
}

export interface OrderPreviewData {
  ok: boolean;
  confirmationId?: string;
  expiresAt?: string;
  expiresInSeconds?: number;
  summary?: {
    restaurant: CartData['restaurant'];
    items: CartItem[];
    subtotalRupees: number;
    deliveryFeeRupees: number;
    taxRupees: number;
    totalRupees: number;
    totalFormatted: string;
    estimatedMinutes: number | null;
    etaMethod: CartData['etaMethod'];
    deliveryAddress: string;
  };
  requiresBudgetApproval?: boolean;
  requiresHighValueAck?: boolean;
  warnings?: Array<{ code: string; message: string; severity: string }>;
  message: string;
}

export interface OrderEvent {
  id: number;
  fromStatus: string | null;
  toStatus: string;
  note: string;
  occurredAt: string;
}

export interface OrderData {
  id: string;
  restaurantId: string;
  restaurantName: string;
  restaurantCity: string;
  deliveryAddress: Record<string, unknown>;
  status: OrderStatus;
  subtotalRupees: number;
  deliveryFeeRupees: number;
  taxRupees: number;
  totalRupees: number;
  totalFormatted: string;
  estimatedMinutes: number;
  etaMethod: string;
  canCancel: boolean;
  cancellationReason: string | null;
  placedAt: string;
  nextTransitionAt: string | null;
  items: Array<{
    id: number;
    dishId: string;
    name: string;
    vegType: string;
    jainFriendly: boolean;
    spiceLevel: number;
    allergens: string[];
    unitPriceRupees: number;
    quantity: number;
    lineTotalRupees: number;
  }>;
  events: OrderEvent[];
}

export interface ToolTrace {
  id: string;
  name: string;
  args: Record<string, unknown>;
  isError: boolean;
  summary: string;
  durationMs: number;
  status?: 'running' | 'completed';
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  toolCalls?: ToolTrace[];
  preview?: OrderPreviewData | null;
  order?: OrderData | null;
  createdAt?: string;
}

export type AppView =
  | 'landing'
  | 'chat'
  | 'restaurants'
  | 'menu'
  | 'orders'
  | 'tracking'
  | 'profile';
