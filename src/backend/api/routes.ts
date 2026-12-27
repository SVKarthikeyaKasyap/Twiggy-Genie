import { Router } from 'express';
import { z } from 'zod';
import {
  createEvalTokenUser,
  issueApiTokenForUser,
  listUserAddresses,
  listUserTokens,
  revokeUserToken,
  updateUserProfile,
  upsertUserAddress,
} from '../auth/service.ts';
import {
  getConversationMessages,
  listUserConversations,
  runGenieTurn,
} from '../genie/agent.ts';
import {
  getCartView,
  modifyCart,
  removeCartItemById,
  updateCartItemById,
  type CartOperation,
} from '../services/cart.service.ts';
import { getRestaurantMenu } from '../services/menu.service.ts';
import {
  cancelOrderForUser,
  getOrderForUser,
  listOrdersForUser,
  placeOrder,
  previewOrder,
} from '../services/order.service.ts';
import {
  getRestaurantById,
  listFilterMetadata,
  searchRestaurants,
} from '../services/restaurant.service.ts';
import { getConfig } from '../utils/config.ts';
import { normalizeDiet } from '../utils/constants.ts';
import { optionalAuth, requireAuth, type AuthRequest } from './middleware.ts';

export const apiRouter = Router();

// ─── Health Endpoint (no secrets, no internal infrastructure details) ───
apiRouter.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'twiggy-genie',
    timestamp: new Date().toISOString(),
  });
});

// ─── MANDATORY EVALUATION ENDPOINT ───
const evalTokenSchema = z.object({
  diet: z.string().min(1),
  allergens: z.array(z.string()).optional().default([]),
  city: z.string().optional().default('Bengaluru'),
  budget: z.number().positive().optional().default(500),
});

apiRouter.post('/eval/token', async (req, res) => {
  const parsed = evalTokenSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Invalid eval token profile payload.',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  try {
    normalizeDiet(parsed.data.diet);
    const created = await createEvalTokenUser(parsed.data);
    // Exact mandatory response contract
    res.status(201).json({ token: created.token });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to generate evaluation token.';
    res.status(400).json({ error: message });
  }
});

// ─── Auth Session Sync / Profile / Addresses / Personal MCP Tokens ───
apiRouter.post('/auth/session', requireAuth, async (req: AuthRequest, res) => {
  res.json({ user: req.authUser });
});

apiRouter.post('/auth/logout', (_req, res) => {
  res.json({ ok: true });
});

apiRouter.get('/profile', requireAuth, async (req: AuthRequest, res) => {
  const user = req.authUser!;
  const [addresses, tokens] = await Promise.all([
    listUserAddresses(user.userId),
    listUserTokens(user.userId),
  ]);
  res.json({ user, addresses, tokens });
});

const updateProfileSchema = z.object({
  diet: z.enum(['veg', 'nonveg', 'jain', 'eggetarian']).optional(),
  city: z.string().min(1).max(80).optional(),
  budget: z.number().positive().max(100000).optional(),
  defaultSpiceMax: z.number().int().min(0).max(5).nullable().optional(),
  allergens: z.array(z.string()).max(20).optional(),
});

apiRouter.put('/profile', requireAuth, async (req: AuthRequest, res) => {
  const parsed = updateProfileSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid profile update payload.' });
    return;
  }

  try {
    const updated = await updateUserProfile(req.authUser!.userId, parsed.data);
    res.json({ user: updated });
  } catch (err) {
    console.error('Profile update failed:', err);
    res.status(500).json({ error: 'Failed to update profile.' });
  }
});

const addressSchema = z.object({
  label: z.string().min(1).max(40).default('Home'),
  line1: z.string().min(2).max(200),
  area: z.string().max(100).optional(),
  city: z.string().min(1).max(80),
  pincode: z.string().max(12).optional(),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  isDefault: z.boolean().optional().default(true),
});

apiRouter.get('/addresses', requireAuth, async (req: AuthRequest, res) => {
  const rows = await listUserAddresses(req.authUser!.userId);
  res.json({ addresses: rows });
});

apiRouter.post('/addresses', requireAuth, async (req: AuthRequest, res) => {
  const parsed = addressSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid address payload.' });
    return;
  }
  const created = await upsertUserAddress(req.authUser!.userId, parsed.data);
  res.status(201).json({ address: created });
});

apiRouter.get('/tokens', requireAuth, async (req: AuthRequest, res) => {
  const tokens = await listUserTokens(req.authUser!.userId);
  const { mcpPublicUrl } = getConfig();
  res.json({ tokens, mcpPublicUrl });
});

apiRouter.post('/tokens', requireAuth, async (req: AuthRequest, res) => {
  const label =
    typeof req.body?.label === 'string' && req.body.label.trim()
      ? req.body.label.trim().slice(0, 60)
      : 'External MCP Client';
  const issued = await issueApiTokenForUser(req.authUser!.userId, label, 30);
  const { mcpPublicUrl } = getConfig();
  res.status(201).json({
    token: issued.token,
    tokenPrefix: issued.tokenPrefix,
    id: issued.id,
    label: issued.label,
    expiresAt: issued.expiresAt,
    mcpPublicUrl,
  });
});

apiRouter.delete('/tokens/:id', requireAuth, async (req: AuthRequest, res) => {
  const tokenId = Number(req.params.id);
  if (!Number.isInteger(tokenId) || tokenId <= 0) {
    res.status(400).json({ error: 'Invalid token id.' });
    return;
  }
  const ok = await revokeUserToken(req.authUser!.userId, tokenId);
  res.json({ ok });
});

// ─── Catalog Metadata ───
apiRouter.get('/meta/filters', async (_req, res) => {
  try {
    const meta = await listFilterMetadata();
    res.json(meta);
  } catch (err) {
    console.error('Meta filters error:', err);
    res.status(500).json({ error: 'Failed to load filter metadata.' });
  }
});

// ─── Restaurants & Menus (respects user profile when signed in) ───
apiRouter.get('/restaurants', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.authUser;
    const city = typeof req.query.city === 'string' ? req.query.city : undefined;
    const cuisine = typeof req.query.cuisine === 'string' ? req.query.cuisine : undefined;
    const query = typeof req.query.q === 'string' ? req.query.q : undefined;
    const diet = typeof req.query.diet === 'string' ? req.query.diet : undefined;
    const jainOnly = req.query.jain === 'true';
    const includeClosed = req.query.includeClosed === 'true';
    const maxPriceRupees = req.query.maxPrice ? Number(req.query.maxPrice) : undefined;
    const minRating = req.query.minRating ? Number(req.query.minRating) : undefined;
    const maxEtaMinutes = req.query.maxEta ? Number(req.query.maxEta) : undefined;
    const minSpiceLevel = req.query.minSpice ? Number(req.query.minSpice) : undefined;
    const maxSpiceLevel = req.query.maxSpice ? Number(req.query.maxSpice) : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : 40;

    const results = await searchRestaurants({
      city,
      cuisine,
      query,
      diet,
      jainOnly,
      maxPriceRupees,
      minRating,
      maxEtaMinutes,
      minSpiceLevel,
      maxSpiceLevel,
      includeClosed,
      limit,
      userDiet: user?.profile.diet ?? 'nonveg',
      userAllergens: user?.profile.allergens ?? [],
      userCity: user?.defaultAddress?.city ?? user?.profile.city ?? city,
      userLat: user?.defaultAddress?.lat,
      userLng: user?.defaultAddress?.lng,
    });

    res.json({ count: results.length, restaurants: results });
  } catch (err) {
    console.error('Restaurant search error:', err);
    res.status(500).json({ error: 'Failed to search restaurants.' });
  }
});

apiRouter.get('/restaurants/:id', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const rest = await getRestaurantById(req.params.id);
    if (!rest) {
      res.status(404).json({ error: 'Restaurant not found.' });
      return;
    }
    res.json({ restaurant: rest });
  } catch (err) {
    console.error('Get restaurant error:', err);
    res.status(500).json({ error: 'Failed to fetch restaurant.' });
  }
});

apiRouter.get('/restaurants/:id/menu', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.authUser;
    const menu = await getRestaurantMenu({
      restaurantId: req.params.id,
      dietFilter: typeof req.query.diet === 'string' ? req.query.diet : undefined,
      jainOnly: req.query.jain === 'true',
      maxPriceRupees: req.query.maxPrice ? Number(req.query.maxPrice) : undefined,
      minSpiceLevel: req.query.minSpice ? Number(req.query.minSpice) : undefined,
      maxSpiceLevel: req.query.maxSpice ? Number(req.query.maxSpice) : undefined,
      query: typeof req.query.q === 'string' ? req.query.q : undefined,
      safeOnly: req.query.safeOnly === 'true',
      userDiet: user?.profile.diet ?? 'nonveg',
      userAllergens: user?.profile.allergens ?? [],
      userCity: user?.defaultAddress?.city ?? user?.profile.city,
      userLat: user?.defaultAddress?.lat,
      userLng: user?.defaultAddress?.lng,
    });

    if (!menu) {
      res.status(404).json({ error: 'Restaurant not found.' });
      return;
    }
    res.json(menu);
  } catch (err) {
    console.error('Get menu error:', err);
    res.status(500).json({ error: 'Failed to fetch menu.' });
  }
});

// ─── Cart Endpoints ───
apiRouter.get('/cart', requireAuth, async (req: AuthRequest, res) => {
  try {
    const cart = await getCartView(req.authUser!);
    res.json(cart);
  } catch (err) {
    console.error('Get cart error:', err);
    res.status(500).json({ error: 'Failed to load cart.' });
  }
});

const cartModifySchema = z.object({
  dishId: z.string().min(1),
  quantity: z.number().int().min(0).max(50).optional().default(1),
  operation: z.enum(['add', 'set_quantity', 'replace', 'remove']).optional().default('add'),
  replaceDishId: z.string().optional(),
  replaceRestaurant: z.boolean().optional().default(false),
});

apiRouter.post('/cart/items', requireAuth, async (req: AuthRequest, res) => {
  const parsed = cartModifySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid cart item payload.' });
    return;
  }

  try {
    const result = await modifyCart(req.authUser!, {
      dishId: parsed.data.dishId,
      quantity: parsed.data.quantity,
      operation: parsed.data.operation as CartOperation,
      replaceDishId: parsed.data.replaceDishId,
      replaceRestaurant: parsed.data.replaceRestaurant,
    });
    res.status(result.ok ? 200 : 409).json(result);
  } catch (err) {
    console.error('Add cart item error:', err);
    res.status(500).json({ error: 'Failed to update cart.' });
  }
});

apiRouter.patch('/cart/items/:id', requireAuth, async (req: AuthRequest, res) => {
  const itemId = Number(req.params.id);
  const quantity = Number(req.body?.quantity);
  if (!Number.isInteger(itemId) || itemId <= 0 || !Number.isFinite(quantity)) {
    res.status(400).json({ error: 'Invalid cart item update payload.' });
    return;
  }

  try {
    const result = await updateCartItemById(req.authUser!, itemId, quantity);
    res.status(result.ok ? 200 : 400).json(result);
  } catch (err) {
    console.error('Patch cart item error:', err);
    res.status(500).json({ error: 'Failed to update cart item.' });
  }
});

apiRouter.delete('/cart/items/:id', requireAuth, async (req: AuthRequest, res) => {
  const itemId = Number(req.params.id);
  if (!Number.isInteger(itemId) || itemId <= 0) {
    res.status(400).json({ error: 'Invalid cart item id.' });
    return;
  }

  try {
    const result = await removeCartItemById(req.authUser!, itemId);
    res.status(result.ok ? 200 : 404).json(result);
  } catch (err) {
    console.error('Delete cart item error:', err);
    res.status(500).json({ error: 'Failed to remove cart item.' });
  }
});

// ─── Order Endpoints ───
apiRouter.post('/orders/preview', requireAuth, async (req: AuthRequest, res) => {
  try {
    const result = await previewOrder(req.authUser!, {
      budgetOverrideApproved: Boolean(req.body?.budgetOverrideApproved),
      highValueAcknowledged: Boolean(req.body?.highValueAcknowledged),
    });
    res.status(result.ok ? 200 : 400).json(result);
  } catch (err) {
    console.error('Preview order error:', err);
    res.status(500).json({ error: 'Failed to preview order.' });
  }
});

apiRouter.post('/orders/place', requireAuth, async (req: AuthRequest, res) => {
  try {
    const result = await placeOrder(req.authUser!, {
      confirmationId:
        typeof req.body?.confirmation_id === 'string'
          ? req.body.confirmation_id
          : typeof req.body?.confirmationId === 'string'
            ? req.body.confirmationId
            : undefined,
      highValueConfirmed: Boolean(
        req.body?.high_value_confirmed ?? req.body?.highValueConfirmed,
      ),
    });
    res.status(result.ok ? 201 : 400).json(result);
  } catch (err) {
    console.error('Place order error:', err);
    res.status(500).json({ error: 'Failed to place order.' });
  }
});

apiRouter.get('/orders', requireAuth, async (req: AuthRequest, res) => {
  try {
    const orders = await listOrdersForUser(req.authUser!.userId);
    res.json({ orders });
  } catch (err) {
    console.error('List orders error:', err);
    res.status(500).json({ error: 'Failed to fetch orders.' });
  }
});

apiRouter.get('/orders/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const order = await getOrderForUser(req.authUser!.userId, req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    res.json({ order });
  } catch (err) {
    console.error('Get order error:', err);
    res.status(500).json({ error: 'Failed to load order.' });
  }
});

apiRouter.get('/orders/:id/track', requireAuth, async (req: AuthRequest, res) => {
  try {
    const order = await getOrderForUser(req.authUser!.userId, req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    res.json({ order });
  } catch (err) {
    console.error('Track order error:', err);
    res.status(500).json({ error: 'Failed to track order.' });
  }
});

apiRouter.get('/orders/:id/events', requireAuth, async (req: AuthRequest, res) => {
  try {
    const order = await getOrderForUser(req.authUser!.userId, req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    res.json({ orderId: order.id, status: order.status, events: order.events });
  } catch (err) {
    console.error('Order events error:', err);
    res.status(500).json({ error: 'Failed to fetch order events.' });
  }
});

// SSE live tracking stream for an order
apiRouter.get('/orders/:id/stream', requireAuth, async (req: AuthRequest, res) => {
  const userId = req.authUser!.userId;
  const orderId = req.params.id;

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  let closed = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      closed = true;
    }
  });

  const sendUpdate = async () => {
    if (closed) return true;
    const order = await getOrderForUser(userId, orderId);
    if (!order) {
      res.write(`event: error\ndata: ${JSON.stringify({ error: 'Order not found' })}\n\n`);
      return true;
    }
    res.write(`event: order_status_updated\ndata: ${JSON.stringify({ order })}\n\n`);
    return order.status === 'DELIVERED' || order.status === 'CANCELLED';
  };

  try {
    const done = await sendUpdate();
    if (done || closed) {
      res.end();
      return;
    }

    const interval = setInterval(async () => {
      if (closed) {
        clearInterval(interval);
        return;
      }
      try {
        const finished = await sendUpdate();
        if (finished) {
          clearInterval(interval);
          if (!closed) res.end();
        }
      } catch {
        clearInterval(interval);
        if (!closed) res.end();
      }
    }, 3000);

    res.on('close', () => clearInterval(interval));
  } catch {
    if (!closed) res.end();
  }
});

apiRouter.post('/orders/:id/cancel', requireAuth, async (req: AuthRequest, res) => {
  try {
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : undefined;
    const result = await cancelOrderForUser(req.authUser!.userId, req.params.id, reason);
    res.status(result.ok ? 200 : 400).json(result);
  } catch (err) {
    console.error('Cancel order error:', err);
    res.status(500).json({ error: 'Failed to cancel order.' });
  }
});

// ─── Conversations ───
apiRouter.get('/conversations', requireAuth, async (req: AuthRequest, res) => {
  try {
    const list = await listUserConversations(req.authUser!.userId);
    res.json({ conversations: list });
  } catch (err) {
    console.error('List conversations error:', err);
    res.status(500).json({ error: 'Failed to list conversations.' });
  }
});

apiRouter.get('/conversations/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const data = await getConversationMessages(req.authUser!.userId, req.params.id);
    if (!data) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    res.json(data);
  } catch (err) {
    console.error('Get conversation error:', err);
    res.status(500).json({ error: 'Failed to fetch conversation.' });
  }
});

// ─── Genie Streaming Chat Endpoint (SSE) ───
const chatSchema = z.object({
  message: z.string().min(1).max(2000),
  conversationId: z.string().optional(),
});

apiRouter.post('/genie/chat/stream', requireAuth, async (req: AuthRequest, res) => {
  const parsed = chatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid chat message payload.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  let disconnected = false;
  // In Node.js 18+/22, `req.on('close')` fires as soon as the POST body finishes
  // reading, which silently drops all subsequent SSE events. Listen on `res` instead.
  res.on('close', () => {
    if (!res.writableEnded) {
      disconnected = true;
    }
  });

  const writeEvent = (eventType: string, data: Record<string, unknown>) => {
    if (disconnected || res.writableEnded) return;
    res.write(`event: ${eventType}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  // Send periodic SSE comments so reverse proxies do not drop idle tool-calling streams.
  const heartbeat = setInterval(() => {
    if (disconnected || res.writableEnded) return;
    res.write(': keep-alive\n\n');
  }, 10_000);

  try {
    await runGenieTurn({
      user: req.authUser!,
      mcpBearerToken: req.bearerToken!,
      message: parsed.data.message,
      conversationId: parsed.data.conversationId,
      onEvent: (evt) => writeEvent(evt.type, evt.data),
    });
  } catch (err) {
    console.error('Genie chat error:', err);
    const status =
      err && typeof err === 'object' && 'status' in err
        ? Number((err as { status?: unknown }).status)
        : undefined;
    const rawMsg =
      err instanceof Error ? err.message : 'Genie encountered an error processing your request.';
    let message = rawMsg;
    if (status === 503 || /high demand|service_unavailable/i.test(rawMsg)) {
      message = 'Genie is temporarily busy due to high demand. Please try again in a moment.';
    } else if (status === 429 || /resource_exhausted|quota/i.test(rawMsg)) {
      message = 'Genie is temporarily rate-limited. Please wait a moment and try again.';
    } else if (status === 403 || /api_key_invalid|permission_denied/i.test(rawMsg)) {
      message = 'Genie cannot reach the AI service right now. Please check the API key configuration.';
    }
    writeEvent('error', { message });
  } finally {
    clearInterval(heartbeat);
    if (!disconnected && !res.writableEnded) {
      res.end();
    }
  }
});
