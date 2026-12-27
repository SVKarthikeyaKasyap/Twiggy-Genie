import { eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { orderEvents, orders } from '../../db/schema.ts';
import { LIFECYCLE_SEQUENCE, type OrderStatus } from '../utils/constants.ts';

const STATUS_NOTES: Record<OrderStatus, string> = {
  PLACED: 'Order placed and sent to the restaurant.',
  ACCEPTED: 'Restaurant accepted your order and is queuing preparation.',
  PREPARING: 'Kitchen is freshly preparing your dishes.',
  OUT_FOR_DELIVERY: 'Delivery partner picked up your order and is on the way.',
  DELIVERED: 'Order delivered. Enjoy your meal!',
  CANCELLED: 'Order was cancelled.',
};

/**
 * Persisted-timestamp order lifecycle simulator.
 * Safe on Cloud Run / stateless restarts because progression is derived from
 * `orders.next_transition_at` and committed into `order_events`.
 */
export async function advanceOrderIfDue(orderId: string) {
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order) return null;

  if (order.status === 'DELIVERED' || order.status === 'CANCELLED') {
    return order;
  }

  const now = Date.now();
  const stepMs = Math.max(1, order.stepSeconds) * 1000;
  let currentStatus = order.status as OrderStatus;
  let currentIdx = LIFECYCLE_SEQUENCE.indexOf(currentStatus);
  let nextTransitionMs = order.nextTransitionAt
    ? order.nextTransitionAt.getTime()
    : order.placedAt.getTime() + stepMs;

  if (currentIdx === -1 || nextTransitionMs > now) {
    return order;
  }

  const transitionsToInsert: Array<{
    orderId: string;
    fromStatus: string;
    toStatus: string;
    note: string;
    occurredAt: Date;
  }> = [];

  while (currentIdx < LIFECYCLE_SEQUENCE.length - 1 && nextTransitionMs <= now) {
    const prev = currentStatus;
    currentIdx += 1;
    currentStatus = LIFECYCLE_SEQUENCE[currentIdx];
    const occurredAt = new Date(nextTransitionMs);
    transitionsToInsert.push({
      orderId: order.id,
      fromStatus: prev,
      toStatus: currentStatus,
      note: STATUS_NOTES[currentStatus],
      occurredAt,
    });
    nextTransitionMs += stepMs;
  }

  if (transitionsToInsert.length === 0) {
    return order;
  }

  const newNextTransition =
    currentStatus === 'DELIVERED' ? null : new Date(nextTransitionMs);

  const [updated] = await db.transaction(async (tx) => {
    await tx.insert(orderEvents).values(transitionsToInsert);
    return tx
      .update(orders)
      .set({
        status: currentStatus,
        nextTransitionAt: newNextTransition,
        updatedAt: new Date(),
      })
      .where(eq(orders.id, order.id))
      .returning();
  });

  return updated;
}

export async function advanceAllActiveOrdersForUser(userId: number) {
  const userOrders = await db
    .select({ id: orders.id, status: orders.status })
    .from(orders)
    .where(eq(orders.userId, userId));

  for (const o of userOrders) {
    if (o.status !== 'DELIVERED' && o.status !== 'CANCELLED') {
      await advanceOrderIfDue(o.id);
    }
  }
}
