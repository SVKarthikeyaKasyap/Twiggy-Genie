import { and, asc, desc, eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  cartItems,
  carts,
  orderConfirmations,
  orderEvents,
  orderItems,
  orders,
  restaurants,
} from '../../db/schema.ts';
import type { AuthenticatedUserContext } from '../auth/service.ts';
import { formatInr, getConfig, paiseToRupees } from '../utils/config.ts';
import { CANCELLABLE_STATUSES, type OrderStatus } from '../utils/constants.ts';
import { generateConfirmationId, generateOrderId, sha256Hex } from '../utils/crypto.ts';
import { advanceAllActiveOrdersForUser, advanceOrderIfDue } from '../simulator/order-simulator.ts';
import { getCartView, type CartView } from './cart.service.ts';
import { GuardrailService, type GuardrailViolation } from './guardrail.service.ts';

function buildCartSnapshotPayload(cart: CartView) {
  const sortedItems = [...cart.items]
    .sort((a, b) => a.dishId.localeCompare(b.dishId))
    .map((item) => ({
      dishId: item.dishId,
      name: item.name,
      vegType: item.vegType,
      jainFriendly: item.jainFriendly,
      spiceLevel: item.spiceLevel,
      allergens: [...item.allergens].sort(),
      unitPricePaise: item.unitPricePaise,
      quantity: item.quantity,
      lineTotalPaise: item.lineTotalPaise,
    }));

  const canonical = {
    restaurantId: cart.restaurant?.id ?? null,
    items: sortedItems,
    subtotalPaise: cart.subtotalPaise,
    deliveryFeePaise: cart.deliveryFeePaise,
    taxPaise: cart.taxPaise,
    totalPaise: cart.totalPaise,
  };

  return {
    canonical,
    hash: sha256Hex(JSON.stringify(canonical)),
  };
}

export interface PreviewOrderResult {
  ok: boolean;
  confirmationId?: string;
  expiresAt?: string;
  expiresInSeconds?: number;
  summary?: {
    restaurant: CartView['restaurant'];
    items: CartView['items'];
    subtotalRupees: number;
    deliveryFeeRupees: number;
    taxRupees: number;
    totalRupees: number;
    totalFormatted: string;
    estimatedMinutes: number | null;
    etaMethod: CartView['etaMethod'];
    deliveryAddress: string;
  };
  requiresBudgetApproval?: boolean;
  requiresHighValueAck?: boolean;
  warnings?: GuardrailViolation[];
  errorCode?: string;
  message: string;
}

export async function previewOrder(
  user: AuthenticatedUserContext,
  options?: { budgetOverrideApproved?: boolean; highValueAcknowledged?: boolean },
): Promise<PreviewOrderResult> {
  const cart = await getCartView(user);

  if (cart.items.length === 0 || !cart.restaurant) {
    return {
      ok: false,
      errorCode: 'CART_EMPTY',
      message: 'Your cart is empty. Add items before previewing an order.',
    };
  }

  if (cart.validationErrors.length > 0) {
    return {
      ok: false,
      errorCode: cart.validationErrors[0].code,
      warnings: cart.validationErrors,
      message: cart.validationErrors.map((e) => e.message).join(' '),
    };
  }

  const budgetAndHighValue = GuardrailService.checkOrderTotals({
    totalPaise: cart.totalPaise,
    budgetPaise: user.profile.budgetPaise,
    budgetOverrideApproved: options?.budgetOverrideApproved,
    highValueAcknowledged: options?.highValueAcknowledged,
  });

  const { confirmationTtlSeconds, highValueThresholdPaise } = getConfig();
  const confirmationId = generateConfirmationId();
  const expiresAt = new Date(Date.now() + confirmationTtlSeconds * 1000);
  const { canonical, hash } = buildCartSnapshotPayload(cart);

  // Invalidate prior pending confirmations for this cart
  await db
    .update(orderConfirmations)
    .set({ status: 'INVALIDATED' })
    .where(
      and(
        eq(orderConfirmations.cartId, cart.cartId),
        eq(orderConfirmations.status, 'PENDING'),
      ),
    );

  const requiresHighValueAck = cart.totalPaise > highValueThresholdPaise;

  await db.insert(orderConfirmations).values({
    id: confirmationId,
    userId: user.userId,
    cartId: cart.cartId,
    restaurantId: cart.restaurant.id,
    snapshotHash: hash,
    cartSnapshot: canonical,
    subtotalPaise: cart.subtotalPaise,
    deliveryFeePaise: cart.deliveryFeePaise,
    taxPaise: cart.taxPaise,
    totalPaise: cart.totalPaise,
    estimatedMinutes: cart.estimatedMinutes ?? 25,
    requiresHighValueAck,
    highValueAcknowledged: Boolean(options?.highValueAcknowledged),
    status: 'PENDING',
    expiresAt,
  });

  const deliveryAddress = user.defaultAddress
    ? `${user.defaultAddress.line1}${user.defaultAddress.area ? `, ${user.defaultAddress.area}` : ''}, ${user.defaultAddress.city}`
    : `${user.profile.city} (default city address)`;

  return {
    ok: true,
    confirmationId,
    expiresAt: expiresAt.toISOString(),
    expiresInSeconds: confirmationTtlSeconds,
    summary: {
      restaurant: cart.restaurant,
      items: cart.items,
      subtotalRupees: cart.subtotalRupees,
      deliveryFeeRupees: cart.deliveryFeeRupees,
      taxRupees: cart.taxRupees,
      totalRupees: cart.totalRupees,
      totalFormatted: cart.totalFormatted,
      estimatedMinutes: cart.estimatedMinutes,
      etaMethod: cart.etaMethod,
      deliveryAddress,
    },
    requiresBudgetApproval: budgetAndHighValue.requiresBudgetApproval,
    requiresHighValueAck: budgetAndHighValue.requiresHighValueAck,
    warnings: budgetAndHighValue.warnings,
    message: budgetAndHighValue.requiresHighValueAck
      ? `Order preview ready (${cart.totalFormatted}). Because this order exceeds ₹2,000, an additional explicit confirmation is required before placing it.`
      : `Order preview ready (${cart.totalFormatted}). Confirm explicitly to place your order before ${expiresAt.toISOString()}.`,
  };
}

export interface PlaceOrderResult {
  ok: boolean;
  order?: ReturnType<typeof formatOrderRow>;
  errorCode?: string;
  message: string;
}

function formatOrderRow(
  order: typeof orders.$inferSelect,
  items: (typeof orderItems.$inferSelect)[],
  events: (typeof orderEvents.$inferSelect)[],
) {
  return {
    id: order.id,
    restaurantId: order.restaurantId,
    restaurantName: order.restaurantNameSnapshot,
    restaurantCity: order.restaurantCitySnapshot,
    deliveryAddress: order.deliveryAddressSnapshot,
    status: order.status as OrderStatus,
    subtotalPaise: order.subtotalPaise,
    subtotalRupees: paiseToRupees(order.subtotalPaise),
    deliveryFeePaise: order.deliveryFeePaise,
    deliveryFeeRupees: paiseToRupees(order.deliveryFeePaise),
    taxPaise: order.taxPaise,
    taxRupees: paiseToRupees(order.taxPaise),
    totalPaise: order.totalPaise,
    totalRupees: paiseToRupees(order.totalPaise),
    totalFormatted: formatInr(order.totalPaise),
    estimatedMinutes: order.estimatedMinutes,
    etaMethod: order.etaMethod,
    canCancel: CANCELLABLE_STATUSES.has(order.status as OrderStatus),
    cancellationReason: order.cancellationReason,
    placedAt: order.placedAt.toISOString(),
    nextTransitionAt: order.nextTransitionAt?.toISOString() ?? null,
    items: items.map((i) => ({
      id: i.id,
      dishId: i.dishId,
      name: i.dishNameSnapshot,
      vegType: i.vegTypeSnapshot,
      jainFriendly: i.jainFriendlySnapshot,
      spiceLevel: i.spiceLevelSnapshot,
      allergens: i.allergensSnapshot,
      unitPriceRupees: paiseToRupees(i.unitPricePaise),
      quantity: i.quantity,
      lineTotalRupees: paiseToRupees(i.lineTotalPaise),
    })),
    events: events.map((e) => ({
      id: e.id,
      fromStatus: e.fromStatus,
      toStatus: e.toStatus,
      note: e.note,
      occurredAt: e.occurredAt.toISOString(),
    })),
  };
}

export async function placeOrder(
  user: AuthenticatedUserContext,
  params: {
    confirmationId?: string;
    highValueConfirmed?: boolean;
  },
): Promise<PlaceOrderResult> {
  const confirmationId = params.confirmationId?.trim();
  if (!confirmationId) {
    return {
      ok: false,
      errorCode: 'CONFIRMATION_REQUIRED',
      message: 'A valid confirmation_id from preview_order is required to place an order.',
    };
  }

  // Load confirmation strictly scoped check
  const [confirmation] = await db
    .select()
    .from(orderConfirmations)
    .where(eq(orderConfirmations.id, confirmationId))
    .limit(1);

  if (!confirmation) {
    return {
      ok: false,
      errorCode: 'CONFIRMATION_NOT_FOUND',
      message: 'Invalid confirmation_id. Please run preview_order first.',
    };
  }

  if (confirmation.userId !== user.userId) {
    return {
      ok: false,
      errorCode: 'CONFIRMATION_FORBIDDEN',
      message: 'This confirmation_id does not belong to the authenticated user.',
    };
  }

  if (confirmation.status === 'USED') {
    return {
      ok: false,
      errorCode: 'CONFIRMATION_REUSED',
      message: 'This confirmation_id has already been used. Duplicate orders are blocked.',
    };
  }

  if (confirmation.status === 'INVALIDATED') {
    return {
      ok: false,
      errorCode: 'CONFIRMATION_INVALIDATED',
      message: 'Your cart changed after preview. Please run preview_order again.',
    };
  }

  if (confirmation.expiresAt.getTime() < Date.now()) {
    await db
      .update(orderConfirmations)
      .set({ status: 'EXPIRED' })
      .where(eq(orderConfirmations.id, confirmation.id));
    return {
      ok: false,
      errorCode: 'CONFIRMATION_EXPIRED',
      message: 'This confirmation_id has expired. Please run preview_order again.',
    };
  }

  // Re-validate live cart & guardrails
  const currentCart = await getCartView(user);
  if (currentCart.items.length === 0 || !currentCart.restaurant) {
    return {
      ok: false,
      errorCode: 'CART_EMPTY',
      message: 'Your cart is empty.',
    };
  }

  if (currentCart.validationErrors.length > 0) {
    return {
      ok: false,
      errorCode: currentCart.validationErrors[0].code,
      message: `Order blocked by safety/availability check: ${currentCart.validationErrors.map((e) => e.message).join(' ')}`,
    };
  }

  const { hash } = buildCartSnapshotPayload(currentCart);
  if (hash !== confirmation.snapshotHash || currentCart.totalPaise !== confirmation.totalPaise) {
    return {
      ok: false,
      errorCode: 'CART_CHANGED',
      message: 'Your cart or pricing changed after preview_order. Please generate a new preview.',
    };
  }

  if (
    confirmation.requiresHighValueAck &&
    !confirmation.highValueAcknowledged &&
    !params.highValueConfirmed
  ) {
    return {
      ok: false,
      errorCode: 'HIGH_VALUE_CONFIRM_REQUIRED',
      message: `Order total ${formatInr(confirmation.totalPaise)} exceeds ₹2,000 and requires an additional explicit confirmation (set high_value_confirmed: true after user explicitly approves).`,
    };
  }

  // Re-check restaurant open state directly inside transaction
  const { simulatorStepSeconds } = getConfig();
  const newOrderId = generateOrderId();

  try {
    const placed = await db.transaction(async (tx) => {
      // Atomic compare-and-swap on confirmation status to block concurrent replay attacks
      const [consumed] = await tx
        .update(orderConfirmations)
        .set({
          status: 'USED',
          usedAt: new Date(),
          highValueAcknowledged:
            confirmation.highValueAcknowledged || Boolean(params.highValueConfirmed),
        })
        .where(
          and(
            eq(orderConfirmations.id, confirmation.id),
            eq(orderConfirmations.userId, user.userId),
            eq(orderConfirmations.status, 'PENDING'),
          ),
        )
        .returning();

      if (!consumed) {
        throw new Error('CONFIRMATION_ALREADY_CONSUMED');
      }

      const [rest] = await tx
        .select()
        .from(restaurants)
        .where(eq(restaurants.id, confirmation.restaurantId))
        .limit(1);

      if (!rest || !rest.isOpen) {
        throw new Error('RESTAURANT_CLOSED');
      }

      const placedAt = new Date();
      const nextTransitionAt = new Date(placedAt.getTime() + simulatorStepSeconds * 1000);

      const addressSnapshot = user.defaultAddress
        ? {
            label: user.defaultAddress.label,
            line1: user.defaultAddress.line1,
            area: user.defaultAddress.area,
            city: user.defaultAddress.city,
            pincode: user.defaultAddress.pincode,
          }
        : {
            label: 'Default City',
            line1: `${user.profile.city} Delivery Zone`,
            city: user.profile.city,
          };

      const [createdOrder] = await tx
        .insert(orders)
        .values({
          id: newOrderId,
          userId: user.userId,
          restaurantId: rest.id,
          restaurantNameSnapshot: rest.name,
          restaurantCitySnapshot: rest.city,
          deliveryAddressSnapshot: addressSnapshot,
          status: 'PLACED',
          subtotalPaise: currentCart.subtotalPaise,
          deliveryFeePaise: currentCart.deliveryFeePaise,
          taxPaise: currentCart.taxPaise,
          totalPaise: currentCart.totalPaise,
          estimatedMinutes: currentCart.estimatedMinutes ?? 25,
          etaMethod: currentCart.etaMethod ?? 'city_zone_approx',
          confirmationId: confirmation.id,
          stepSeconds: simulatorStepSeconds,
          placedAt,
          nextTransitionAt,
        })
        .returning();

      const itemRows = await tx
        .insert(orderItems)
        .values(
          currentCart.items.map((item) => ({
            orderId: createdOrder.id,
            dishId: item.dishId,
            dishNameSnapshot: item.name,
            vegTypeSnapshot: item.vegType,
            jainFriendlySnapshot: item.jainFriendly,
            spiceLevelSnapshot: item.spiceLevel,
            allergensSnapshot: item.allergens,
            unitPricePaise: item.unitPricePaise,
            quantity: item.quantity,
            lineTotalPaise: item.lineTotalPaise,
          })),
        )
        .returning();

      const eventRows = await tx
        .insert(orderEvents)
        .values({
          orderId: createdOrder.id,
          fromStatus: null,
          toStatus: 'PLACED',
          note: 'Order placed and confirmed.',
          occurredAt: placedAt,
        })
        .returning();

      // Clear cart atomically
      await tx.delete(cartItems).where(eq(cartItems.cartId, confirmation.cartId));
      await tx
        .update(carts)
        .set({ restaurantId: null, updatedAt: new Date() })
        .where(eq(carts.id, confirmation.cartId));

      return { createdOrder, itemRows, eventRows };
    });

    return {
      ok: true,
      order: formatOrderRow(placed.createdOrder, placed.itemRows, placed.eventRows),
      message: `Order ${placed.createdOrder.id} placed successfully for ${formatInr(placed.createdOrder.totalPaise)}.`,
    };
  } catch (err) {
    const code = err instanceof Error ? err.message : 'ORDER_FAILED';
    if (code === 'CONFIRMATION_ALREADY_CONSUMED') {
      return {
        ok: false,
        errorCode: 'CONFIRMATION_REUSED',
        message: 'Confirmation ID was already consumed by another request.',
      };
    }
    if (code === 'RESTAURANT_CLOSED') {
      return {
        ok: false,
        errorCode: 'RESTAURANT_CLOSED',
        message: 'Restaurant closed before the order could be placed.',
      };
    }
    console.error('Order placement failed:', err);
    return {
      ok: false,
      errorCode: 'ORDER_PLACEMENT_FAILED',
      message: 'Failed to place order due to a database error.',
    };
  }
}

export async function listOrdersForUser(userId: number) {
  await advanceAllActiveOrdersForUser(userId);
  const rows = await db
    .select()
    .from(orders)
    .where(eq(orders.userId, userId))
    .orderBy(desc(orders.placedAt));

  const results = [];
  for (const row of rows) {
    const items = await db
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, row.id))
      .orderBy(asc(orderItems.id));
    const events = await db
      .select()
      .from(orderEvents)
      .where(eq(orderEvents.orderId, row.id))
      .orderBy(asc(orderEvents.occurredAt), asc(orderEvents.id));
    results.push(formatOrderRow(row, items, events));
  }
  return results;
}

export async function getOrderForUser(userId: number, orderId?: string) {
  let targetOrder: typeof orders.$inferSelect | undefined;

  if (orderId?.trim()) {
    const [found] = await db
      .select()
      .from(orders)
      .where(and(eq(orders.id, orderId.trim()), eq(orders.userId, userId)))
      .limit(1);
    targetOrder = found;
  } else {
    const recent = await db
      .select()
      .from(orders)
      .where(eq(orders.userId, userId))
      .orderBy(desc(orders.placedAt))
      .limit(5);
    targetOrder =
      recent.find((o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED') ??
      recent[0];
  }

  if (!targetOrder) return null;

  const advanced = (await advanceOrderIfDue(targetOrder.id)) ?? targetOrder;
  const items = await db
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, advanced.id))
    .orderBy(asc(orderItems.id));
  const events = await db
    .select()
    .from(orderEvents)
    .where(eq(orderEvents.orderId, advanced.id))
    .orderBy(asc(orderEvents.occurredAt), asc(orderEvents.id));

  return formatOrderRow(advanced, items, events);
}

export async function cancelOrderForUser(
  userId: number,
  orderId: string,
  reason?: string,
) {
  const current = await getOrderForUser(userId, orderId);
  if (!current) {
    return {
      ok: false,
      errorCode: 'ORDER_NOT_FOUND',
      message: `Order "${orderId}" was not found for this user.`,
    };
  }

  if (!CANCELLABLE_STATUSES.has(current.status)) {
    return {
      ok: false,
      errorCode: 'CANCELLATION_NOT_ALLOWED',
      message: `Order "${current.id}" is currently ${current.status} and cannot be cancelled. Cancellation is allowed only during PLACED or ACCEPTED.`,
      order: current,
    };
  }

  const cancelNote = reason?.trim() || 'Cancelled by customer.';

  await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(orders)
      .set({
        status: 'CANCELLED',
        cancellationReason: cancelNote,
        nextTransitionAt: null,
        updatedAt: new Date(),
      })
      .where(and(eq(orders.id, current.id), eq(orders.userId, userId)))
      .returning();

    if (!updated) throw new Error('CANCEL_FAILED');

    await tx.insert(orderEvents).values({
      orderId: current.id,
      fromStatus: current.status,
      toStatus: 'CANCELLED',
      note: cancelNote,
      occurredAt: new Date(),
    });
  });

  const refreshed = await getOrderForUser(userId, current.id);
  return {
    ok: true,
    message: `Order ${current.id} has been cancelled.`,
    order: refreshed,
  };
}
