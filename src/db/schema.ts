import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// 1. users
export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(), // Firebase Auth UID or eval_<uuid>
    email: text('email').notNull(),
    displayName: text('display_name'),
    isEvalUser: boolean('is_eval_user').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('users_email_idx').on(table.email)],
);

// 2. user_profiles
export const userProfiles = pgTable('user_profiles', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: 'cascade' }),
  diet: text('diet').notNull().default('veg'), // veg | nonveg | jain | eggetarian
  city: text('city').notNull().default('Bengaluru'),
  budgetPaise: integer('budget_paise').notNull().default(50000), // default ₹500
  defaultSpiceMax: integer('default_spice_max'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 3. addresses
export const addresses = pgTable(
  'addresses',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    label: text('label').notNull().default('Home'),
    line1: text('line1').notNull(),
    area: text('area'),
    city: text('city').notNull(),
    pincode: text('pincode'),
    lat: doublePrecision('lat'),
    lng: doublePrecision('lng'),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('addresses_user_idx').on(table.userId)],
);

// 4. api_tokens (opaque bearer tokens; only SHA-256/HMAC hash stored)
export const apiTokens = pgTable(
  'api_tokens',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    tokenPrefix: text('token_prefix').notNull(),
    label: text('label').notNull().default('MCP Bearer Token'),
    lastUsedAt: timestamp('last_used_at'),
    revokedAt: timestamp('revoked_at'),
    expiresAt: timestamp('expires_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('api_tokens_user_idx').on(table.userId)],
);

// 5. allergens
export const allergens = pgTable('allergens', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(), // canonical: peanut, tree_nut, dairy, egg, gluten, soy, shellfish
  label: text('label').notNull(),
});

// 6. user_allergens
export const userAllergens = pgTable(
  'user_allergens',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    allergenId: integer('allergen_id')
      .notNull()
      .references(() => allergens.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('user_allergens_unique_idx').on(table.userId, table.allergenId),
    index('user_allergens_user_idx').on(table.userId),
  ],
);

// 7. restaurants (preserves original dataset IDs like R001)
export const restaurants = pgTable(
  'restaurants',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    city: text('city').notNull(),
    cuisine: text('cuisine').notNull(),
    description: text('description').notNull().default(''),
    lat: doublePrecision('lat'),
    lng: doublePrecision('lng'),
    rating: doublePrecision('rating').notNull().default(4.0),
    openHours: text('open_hours').notNull().default('10:00-23:00'),
    isOpen: boolean('is_open').notNull().default(true),
    priceBand: integer('price_band').notNull().default(2),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('restaurants_city_idx').on(table.city),
    index('restaurants_cuisine_idx').on(table.cuisine),
    index('restaurants_open_rating_idx').on(table.isOpen, table.rating),
  ],
);

// 8. dishes (preserves original dataset IDs like D0001)
export const dishes = pgTable(
  'dishes',
  {
    id: text('id').primaryKey(),
    restaurantId: text('restaurant_id')
      .notNull()
      .references(() => restaurants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    vegType: text('veg_type').notNull(), // veg | egg | nonveg
    jainFriendly: boolean('jain_friendly').notNull().default(false),
    jainVerified: boolean('jain_verified').notNull().default(true),
    allergenVerified: boolean('allergen_verified').notNull().default(true),
    spiceLevel: integer('spice_level').notNull().default(0), // 0..5
    pricePaise: integer('price_paise').notNull(),
    prepMinutes: integer('prep_minutes').notNull(),
    rating: doublePrecision('rating').notNull().default(4.0),
    isAvailable: boolean('is_available').notNull().default(true),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('dishes_restaurant_idx').on(table.restaurantId),
    index('dishes_veg_type_idx').on(table.vegType),
    index('dishes_price_idx').on(table.pricePaise),
    index('dishes_spice_idx').on(table.spiceLevel),
  ],
);

// 9. dish_allergens
export const dishAllergens = pgTable(
  'dish_allergens',
  {
    id: serial('id').primaryKey(),
    dishId: text('dish_id')
      .notNull()
      .references(() => dishes.id, { onDelete: 'cascade' }),
    allergenId: integer('allergen_id')
      .notNull()
      .references(() => allergens.id, { onDelete: 'cascade' }),
  },
  (table) => [
    uniqueIndex('dish_allergens_unique_idx').on(table.dishId, table.allergenId),
    index('dish_allergens_dish_idx').on(table.dishId),
    index('dish_allergens_allergen_idx').on(table.allergenId),
  ],
);

// 10. carts (single active cart per user)
export const carts = pgTable('carts', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: 'cascade' }),
  restaurantId: text('restaurant_id').references(() => restaurants.id, {
    onDelete: 'set null',
  }),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 11. cart_items
export const cartItems = pgTable(
  'cart_items',
  {
    id: serial('id').primaryKey(),
    cartId: integer('cart_id')
      .notNull()
      .references(() => carts.id, { onDelete: 'cascade' }),
    dishId: text('dish_id')
      .notNull()
      .references(() => dishes.id, { onDelete: 'cascade' }),
    quantity: integer('quantity').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('cart_items_cart_dish_idx').on(table.cartId, table.dishId),
    index('cart_items_cart_idx').on(table.cartId),
  ],
);

// 12. orders
export const orders = pgTable(
  'orders',
  {
    id: text('id').primaryKey(), // e.g., ORD-<short>
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    restaurantId: text('restaurant_id')
      .notNull()
      .references(() => restaurants.id),
    restaurantNameSnapshot: text('restaurant_name_snapshot').notNull(),
    restaurantCitySnapshot: text('restaurant_city_snapshot').notNull(),
    deliveryAddressSnapshot: jsonb('delivery_address_snapshot').notNull(),
    status: text('status').notNull().default('PLACED'), // PLACED | ACCEPTED | PREPARING | OUT_FOR_DELIVERY | DELIVERED | CANCELLED
    subtotalPaise: integer('subtotal_paise').notNull(),
    deliveryFeePaise: integer('delivery_fee_paise').notNull(),
    taxPaise: integer('tax_paise').notNull(),
    totalPaise: integer('total_paise').notNull(),
    estimatedMinutes: integer('estimated_minutes').notNull(),
    etaMethod: text('eta_method').notNull(),
    confirmationId: text('confirmation_id').notNull().unique(),
    cancellationReason: text('cancellation_reason'),
    stepSeconds: integer('step_seconds').notNull().default(15),
    placedAt: timestamp('placed_at').defaultNow().notNull(),
    nextTransitionAt: timestamp('next_transition_at'),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('orders_user_placed_idx').on(table.userId, table.placedAt),
    index('orders_status_idx').on(table.status),
  ],
);

// 13. order_items (immutable order-time snapshots)
export const orderItems = pgTable(
  'order_items',
  {
    id: serial('id').primaryKey(),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    dishId: text('dish_id').notNull(),
    dishNameSnapshot: text('dish_name_snapshot').notNull(),
    vegTypeSnapshot: text('veg_type_snapshot').notNull(),
    jainFriendlySnapshot: boolean('jain_friendly_snapshot').notNull().default(false),
    spiceLevelSnapshot: integer('spice_level_snapshot').notNull().default(0),
    allergensSnapshot: jsonb('allergens_snapshot').notNull().default([]),
    unitPricePaise: integer('unit_price_paise').notNull(),
    quantity: integer('quantity').notNull(),
    lineTotalPaise: integer('line_total_paise').notNull(),
  },
  (table) => [index('order_items_order_idx').on(table.orderId)],
);

// 14. order_confirmations (cryptographically secure, 5-min TTL, single-use)
export const orderConfirmations = pgTable(
  'order_confirmations',
  {
    id: text('id').primaryKey(), // cfm_<random>
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    cartId: integer('cart_id')
      .notNull()
      .references(() => carts.id, { onDelete: 'cascade' }),
    restaurantId: text('restaurant_id')
      .notNull()
      .references(() => restaurants.id),
    snapshotHash: text('snapshot_hash').notNull(),
    cartSnapshot: jsonb('cart_snapshot').notNull(),
    subtotalPaise: integer('subtotal_paise').notNull(),
    deliveryFeePaise: integer('delivery_fee_paise').notNull(),
    taxPaise: integer('tax_paise').notNull(),
    totalPaise: integer('total_paise').notNull(),
    estimatedMinutes: integer('estimated_minutes').notNull(),
    requiresHighValueAck: boolean('requires_high_value_ack').notNull().default(false),
    highValueAcknowledged: boolean('high_value_acknowledged').notNull().default(false),
    status: text('status').notNull().default('PENDING'), // PENDING | USED | INVALIDATED | EXPIRED
    expiresAt: timestamp('expires_at').notNull(),
    usedAt: timestamp('used_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('order_confirmations_user_idx').on(table.userId),
    index('order_confirmations_cart_idx').on(table.cartId),
  ],
);

// 15. order_events (persisted status transition timeline)
export const orderEvents = pgTable(
  'order_events',
  {
    id: serial('id').primaryKey(),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    fromStatus: text('from_status'),
    toStatus: text('to_status').notNull(),
    note: text('note').notNull().default(''),
    occurredAt: timestamp('occurred_at').defaultNow().notNull(),
  },
  (table) => [index('order_events_order_idx').on(table.orderId)],
);

// 16. conversations
export const conversations = pgTable(
  'conversations',
  {
    id: text('id').primaryKey(), // conv_<uuid>
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull().default('New Order'),
    state: text('state').notNull().default('IDLE'), // IDLE | DISCOVERING | CART_READY | PREVIEW_SHOWN | HIGH_VALUE_CONFIRM | ORDERED
    lastInteractionId: text('last_interaction_id'),
    pendingConfirmationId: text('pending_confirmation_id'),
    activeRestaurantId: text('active_restaurant_id'),
    lastDishId: text('last_dish_id'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('conversations_user_idx').on(table.userId)],
);

// 17. conversation_messages
export const conversationMessages = pgTable(
  'conversation_messages',
  {
    id: serial('id').primaryKey(),
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    role: text('role').notNull(), // user | assistant | tool
    content: text('content').notNull(),
    toolCalls: jsonb('tool_calls'),
    metadata: jsonb('metadata'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('conversation_messages_conv_idx').on(table.conversationId)],
);

// Relations
export const usersRelations = relations(users, ({ one, many }) => ({
  profile: one(userProfiles, {
    fields: [users.id],
    references: [userProfiles.userId],
  }),
  addresses: many(addresses),
  apiTokens: many(apiTokens),
  allergens: many(userAllergens),
  cart: one(carts, {
    fields: [users.id],
    references: [carts.userId],
  }),
  orders: many(orders),
  conversations: many(conversations),
}));

export const restaurantsRelations = relations(restaurants, ({ many }) => ({
  dishes: many(dishes),
}));

export const dishesRelations = relations(dishes, ({ one, many }) => ({
  restaurant: one(restaurants, {
    fields: [dishes.restaurantId],
    references: [restaurants.id],
  }),
  allergens: many(dishAllergens),
}));

export const cartsRelations = relations(carts, ({ one, many }) => ({
  user: one(users, {
    fields: [carts.userId],
    references: [users.id],
  }),
  restaurant: one(restaurants, {
    fields: [carts.restaurantId],
    references: [restaurants.id],
  }),
  items: many(cartItems),
}));

export const cartItemsRelations = relations(cartItems, ({ one }) => ({
  cart: one(carts, {
    fields: [cartItems.cartId],
    references: [carts.id],
  }),
  dish: one(dishes, {
    fields: [cartItems.dishId],
    references: [dishes.id],
  }),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  user: one(users, {
    fields: [orders.userId],
    references: [users.id],
  }),
  items: many(orderItems),
  events: many(orderEvents),
}));

export const conversationsRelations = relations(conversations, ({ one, many }) => ({
  user: one(users, {
    fields: [conversations.userId],
    references: [users.id],
  }),
  messages: many(conversationMessages),
}));
