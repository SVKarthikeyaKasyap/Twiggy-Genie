import { and, asc, eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  cartItems,
  carts,
  dishes,
  orderConfirmations,
  restaurants,
} from '../../db/schema.ts';
import type { AuthenticatedUserContext } from '../auth/service.ts';
import { formatInr, getConfig, paiseToRupees } from '../utils/config.ts';
import { calculateDeliveryEta } from './eta.service.ts';
import { GuardrailService, type GuardrailViolation } from './guardrail.service.ts';
import { loadDishAllergenMap } from './restaurant.service.ts';

export interface CartItemView {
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

export interface CartView {
  cartId: number;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    isOpen: boolean;
    rating: number;
  } | null;
  items: CartItemView[];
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
  validationErrors: GuardrailViolation[];
  currency: 'INR';
  gstRate: number;
}

export async function ensureUserCart(userId: number) {
  let [cart] = await db.select().from(carts).where(eq(carts.userId, userId)).limit(1);
  if (!cart) {
    [cart] = await db.insert(carts).values({ userId }).returning();
  }
  return cart;
}

export async function invalidatePendingConfirmations(cartId: number) {
  await db
    .update(orderConfirmations)
    .set({ status: 'INVALIDATED' })
    .where(
      and(
        eq(orderConfirmations.cartId, cartId),
        eq(orderConfirmations.status, 'PENDING'),
      ),
    );
}

export function computePriceBreakdown(subtotalPaise: number) {
  const { deliveryFeePaise, gstRate } = getConfig();
  if (subtotalPaise <= 0) {
    return {
      subtotalPaise: 0,
      deliveryFeePaise: 0,
      taxPaise: 0,
      discountPaise: 0,
      totalPaise: 0,
      gstRate,
    };
  }
  const taxPaise = Math.round(subtotalPaise * gstRate);
  const discountPaise = 0;
  const totalPaise = subtotalPaise + deliveryFeePaise + taxPaise - discountPaise;
  return {
    subtotalPaise,
    deliveryFeePaise,
    taxPaise,
    discountPaise,
    totalPaise,
    gstRate,
  };
}

export async function getCartView(user: AuthenticatedUserContext): Promise<CartView> {
  const cart = await ensureUserCart(user.userId);
  const rows = await db
    .select({
      cartItemId: cartItems.id,
      dishId: cartItems.dishId,
      quantity: cartItems.quantity,
      dishName: dishes.name,
      vegType: dishes.vegType,
      jainFriendly: dishes.jainFriendly,
      jainVerified: dishes.jainVerified,
      allergenVerified: dishes.allergenVerified,
      spiceLevel: dishes.spiceLevel,
      pricePaise: dishes.pricePaise,
      prepMinutes: dishes.prepMinutes,
      isAvailable: dishes.isAvailable,
      restaurantId: dishes.restaurantId,
    })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .where(eq(cartItems.cartId, cart.id))
    .orderBy(asc(cartItems.id));

  const { gstRate, highValueThresholdPaise } = getConfig();

  if (rows.length === 0) {
    if (cart.restaurantId !== null) {
      await db.update(carts).set({ restaurantId: null, updatedAt: new Date() }).where(eq(carts.id, cart.id));
    }
    return {
      cartId: cart.id,
      restaurant: null,
      items: [],
      itemCount: 0,
      subtotalPaise: 0,
      subtotalRupees: 0,
      deliveryFeePaise: 0,
      deliveryFeeRupees: 0,
      taxPaise: 0,
      taxRupees: 0,
      discountPaise: 0,
      totalPaise: 0,
      totalRupees: 0,
      totalFormatted: formatInr(0),
      estimatedMinutes: null,
      etaMethod: null,
      budgetRupees: user.profile.budgetRupees,
      exceedsBudget: false,
      requiresHighValueAck: false,
      validationErrors: [],
      currency: 'INR',
      gstRate,
    };
  }

  const restaurantId = cart.restaurantId ?? rows[0].restaurantId;
  const [restaurant] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, restaurantId))
    .limit(1);

  const allergenMap = await loadDishAllergenMap(rows.map((r) => r.dishId));
  const validationErrors: GuardrailViolation[] = [];
  let subtotalPaise = 0;
  let maxPrep = 10;

  const items: CartItemView[] = rows.map((row) => {
    const lineTotalPaise = row.pricePaise * row.quantity;
    subtotalPaise += lineTotalPaise;
    maxPrep = Math.max(maxPrep, row.prepMinutes);
    const dishAllergenCodes = allergenMap.get(row.dishId) ?? [];

    if (restaurant) {
      const check = GuardrailService.validateDishForUser(
        {
          diet: user.profile.diet,
          allergens: user.profile.allergens,
          budgetPaise: user.profile.budgetPaise,
        },
        { id: restaurant.id, name: restaurant.name, isOpen: restaurant.isOpen },
        {
          id: row.dishId,
          name: row.dishName,
          vegType: row.vegType,
          jainFriendly: row.jainFriendly,
          jainVerified: row.jainVerified,
          allergenVerified: row.allergenVerified,
          allergens: dishAllergenCodes,
          pricePaise: row.pricePaise,
          isAvailable: row.isAvailable,
        },
      );
      validationErrors.push(...check.violations);
    }

    return {
      id: row.cartItemId,
      dishId: row.dishId,
      name: row.dishName,
      vegType: row.vegType,
      jainFriendly: row.jainFriendly,
      spiceLevel: row.spiceLevel,
      allergens: dishAllergenCodes,
      allergenVerified: row.allergenVerified,
      unitPricePaise: row.pricePaise,
      unitPriceRupees: paiseToRupees(row.pricePaise),
      quantity: row.quantity,
      lineTotalPaise,
      lineTotalRupees: paiseToRupees(lineTotalPaise),
      prepMinutes: row.prepMinutes,
      isAvailable: row.isAvailable,
    };
  });

  const pricing = computePriceBreakdown(subtotalPaise);
  const eta = restaurant
    ? calculateDeliveryEta({
        prepMinutes: maxPrep,
        restaurantLat: restaurant.lat,
        restaurantLng: restaurant.lng,
        restaurantCity: restaurant.city,
        userLat: user.defaultAddress?.lat,
        userLng: user.defaultAddress?.lng,
        userCity: user.defaultAddress?.city ?? user.profile.city,
      })
    : null;

  // Deduplicate restaurant-level closed errors
  const seen = new Set<string>();
  const dedupErrors = validationErrors.filter((err) => {
    const key = `${err.code}:${err.dishId ?? ''}:${err.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return {
    cartId: cart.id,
    restaurant: restaurant
      ? {
          id: restaurant.id,
          name: restaurant.name,
          city: restaurant.city,
          cuisine: restaurant.cuisine,
          isOpen: restaurant.isOpen,
          rating: restaurant.rating,
        }
      : null,
    items,
    itemCount: items.reduce((acc, item) => acc + item.quantity, 0),
    subtotalPaise: pricing.subtotalPaise,
    subtotalRupees: paiseToRupees(pricing.subtotalPaise),
    deliveryFeePaise: pricing.deliveryFeePaise,
    deliveryFeeRupees: paiseToRupees(pricing.deliveryFeePaise),
    taxPaise: pricing.taxPaise,
    taxRupees: paiseToRupees(pricing.taxPaise),
    discountPaise: pricing.discountPaise,
    totalPaise: pricing.totalPaise,
    totalRupees: paiseToRupees(pricing.totalPaise),
    totalFormatted: formatInr(pricing.totalPaise),
    estimatedMinutes: eta?.estimatedMinutes ?? null,
    etaMethod: eta?.etaMethod ?? null,
    budgetRupees: user.profile.budgetRupees,
    exceedsBudget: pricing.totalPaise > user.profile.budgetPaise,
    requiresHighValueAck: pricing.totalPaise > highValueThresholdPaise,
    validationErrors: dedupErrors,
    currency: 'INR',
    gstRate,
  };
}

export type CartOperation = 'add' | 'set_quantity' | 'replace' | 'remove';

export interface ModifyCartResult {
  ok: boolean;
  cart: CartView;
  message: string;
  errorCode?: string;
  requiresRestaurantReplace?: boolean;
  existingRestaurant?: { id: string; name: string };
  newRestaurant?: { id: string; name: string };
  violations?: GuardrailViolation[];
}

export async function modifyCart(
  user: AuthenticatedUserContext,
  params: {
    dishId: string;
    quantity?: number;
    operation?: CartOperation;
    replaceDishId?: string;
    replaceRestaurant?: boolean;
  },
): Promise<ModifyCartResult> {
  const operation: CartOperation = params.operation ?? 'add';
  const cart = await ensureUserCart(user.userId);

  if (operation === 'remove') {
    const existing = await db
      .select()
      .from(cartItems)
      .where(and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, params.dishId)))
      .limit(1);

    if (existing.length === 0) {
      return {
        ok: false,
        cart: await getCartView(user),
        errorCode: 'ITEM_NOT_IN_CART',
        message: `Dish "${params.dishId}" is not in your cart.`,
      };
    }

    await db.delete(cartItems).where(eq(cartItems.id, existing[0].id));
    await invalidatePendingConfirmations(cart.id);

    const remaining = await db
      .select()
      .from(cartItems)
      .where(eq(cartItems.cartId, cart.id));
    if (remaining.length === 0) {
      await db
        .update(carts)
        .set({ restaurantId: null, updatedAt: new Date() })
        .where(eq(carts.id, cart.id));
    }

    return {
      ok: true,
      cart: await getCartView(user),
      message: `Removed dish ${params.dishId} from your cart.`,
    };
  }

  const quantity = Math.max(0, Math.min(50, Math.round(params.quantity ?? 1)));
  if (operation === 'set_quantity' && quantity === 0) {
    return modifyCart(user, { dishId: params.dishId, operation: 'remove' });
  }
  if (quantity < 1) {
    return {
      ok: false,
      cart: await getCartView(user),
      errorCode: 'INVALID_QUANTITY',
      message: 'Quantity must be at least 1.',
    };
  }

  // Load dish + restaurant
  const [dish] = await db
    .select()
    .from(dishes)
    .where(eq(dishes.id, params.dishId))
    .limit(1);

  if (!dish) {
    return {
      ok: false,
      cart: await getCartView(user),
      errorCode: 'DISH_NOT_FOUND',
      message: `Dish "${params.dishId}" was not found.`,
    };
  }

  const [restaurant] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, dish.restaurantId))
    .limit(1);

  if (!restaurant) {
    return {
      ok: false,
      cart: await getCartView(user),
      errorCode: 'RESTAURANT_NOT_FOUND',
      message: 'Restaurant not found for this dish.',
    };
  }

  const allergenMap = await loadDishAllergenMap([dish.id]);
  const dishAllergens = allergenMap.get(dish.id) ?? [];

  // Mandatory backend guardrail check
  const safety = GuardrailService.validateDishForUser(
    {
      diet: user.profile.diet,
      allergens: user.profile.allergens,
      budgetPaise: user.profile.budgetPaise,
    },
    { id: restaurant.id, name: restaurant.name, isOpen: restaurant.isOpen },
    {
      id: dish.id,
      name: dish.name,
      vegType: dish.vegType,
      jainFriendly: dish.jainFriendly,
      jainVerified: dish.jainVerified,
      allergenVerified: dish.allergenVerified,
      allergens: dishAllergens,
      pricePaise: dish.pricePaise,
      isAvailable: dish.isAvailable,
    },
  );

  if (!safety.allowed) {
    return {
      ok: false,
      cart: await getCartView(user),
      errorCode: safety.violations[0]?.code ?? 'GUARDRAIL_BLOCKED',
      message: safety.violations.map((v) => v.message).join(' '),
      violations: safety.violations,
    };
  }

  // Single-restaurant cart enforcement
  const currentItems = await db
    .select()
    .from(cartItems)
    .where(eq(cartItems.cartId, cart.id));

  const replacingEntireCart =
    currentItems.length > 0 &&
    cart.restaurantId !== null &&
    cart.restaurantId !== restaurant.id;

  if (replacingEntireCart && !params.replaceRestaurant) {
    const [existingRest] = await db
      .select()
      .from(restaurants)
      .where(eq(restaurants.id, cart.restaurantId!))
      .limit(1);

    return {
      ok: false,
      cart: await getCartView(user),
      errorCode: 'DIFFERENT_RESTAURANT',
      requiresRestaurantReplace: true,
      existingRestaurant: existingRest
        ? { id: existingRest.id, name: existingRest.name }
        : { id: cart.restaurantId!, name: cart.restaurantId! },
      newRestaurant: { id: restaurant.id, name: restaurant.name },
      message: `Your cart currently contains items from "${existingRest?.name ?? cart.restaurantId}". Please confirm if you want to clear your cart and switch to "${restaurant.name}".`,
    };
  }

  await db.transaction(async (tx) => {
    if (replacingEntireCart && params.replaceRestaurant) {
      await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));
    }

    if (operation === 'replace' && params.replaceDishId) {
      await tx
        .delete(cartItems)
        .where(
          and(
            eq(cartItems.cartId, cart.id),
            eq(cartItems.dishId, params.replaceDishId),
          ),
        );
    }

    await tx
      .update(carts)
      .set({ restaurantId: restaurant.id, updatedAt: new Date() })
      .where(eq(carts.id, cart.id));

    const [existing] = await tx
      .select()
      .from(cartItems)
      .where(and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, dish.id)))
      .limit(1);

    if (existing) {
      const nextQty =
        operation === 'add' ? Math.min(50, existing.quantity + quantity) : quantity;
      await tx
        .update(cartItems)
        .set({ quantity: nextQty, updatedAt: new Date() })
        .where(eq(cartItems.id, existing.id));
    } else {
      await tx.insert(cartItems).values({
        cartId: cart.id,
        dishId: dish.id,
        quantity,
      });
    }

    await tx
      .update(orderConfirmations)
      .set({ status: 'INVALIDATED' })
      .where(
        and(
          eq(orderConfirmations.cartId, cart.id),
          eq(orderConfirmations.status, 'PENDING'),
        ),
      );
  });

  const updatedCart = await getCartView(user);
  return {
    ok: true,
    cart: updatedCart,
    message:
      operation === 'set_quantity'
        ? `Set quantity of "${dish.name}" to ${quantity}.`
        : operation === 'replace'
          ? `Replaced item with "${dish.name}" (x${quantity}).`
          : `Added "${dish.name}" (x${quantity}) from ${restaurant.name} to your cart.`,
  };
}

export async function updateCartItemById(
  user: AuthenticatedUserContext,
  cartItemId: number,
  quantity: number,
): Promise<ModifyCartResult> {
  const cart = await ensureUserCart(user.userId);
  const [item] = await db
    .select()
    .from(cartItems)
    .where(and(eq(cartItems.id, cartItemId), eq(cartItems.cartId, cart.id)))
    .limit(1);

  if (!item) {
    return {
      ok: false,
      cart: await getCartView(user),
      errorCode: 'ITEM_NOT_FOUND',
      message: 'Cart item not found.',
    };
  }

  return modifyCart(user, {
    dishId: item.dishId,
    quantity,
    operation: quantity <= 0 ? 'remove' : 'set_quantity',
  });
}

export async function removeCartItemById(
  user: AuthenticatedUserContext,
  cartItemId: number,
): Promise<ModifyCartResult> {
  const cart = await ensureUserCart(user.userId);
  const [item] = await db
    .select()
    .from(cartItems)
    .where(and(eq(cartItems.id, cartItemId), eq(cartItems.cartId, cart.id)))
    .limit(1);

  if (!item) {
    return {
      ok: false,
      cart: await getCartView(user),
      errorCode: 'ITEM_NOT_FOUND',
      message: 'Cart item not found.',
    };
  }

  return modifyCart(user, { dishId: item.dishId, operation: 'remove' });
}

export async function clearCart(user: AuthenticatedUserContext): Promise<CartView> {
  const cart = await ensureUserCart(user.userId);
  await db.delete(cartItems).where(eq(cartItems.cartId, cart.id));
  await db
    .update(carts)
    .set({ restaurantId: null, updatedAt: new Date() })
    .where(eq(carts.id, cart.id));
  await invalidatePendingConfirmations(cart.id);
  return getCartView(user);
}
