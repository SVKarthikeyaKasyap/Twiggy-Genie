import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { inArray, sql } from 'drizzle-orm';
import { db, pgPool } from '../src/db/index.ts';
import { allergens, dishAllergens, dishes, restaurants } from '../src/db/schema.ts';
import {
  CANONICAL_ALLERGENS,
  formatAllergenLabel,
  normalizeAllergens,
} from '../src/backend/utils/constants.ts';
import { rupeesToPaise } from '../src/backend/utils/config.ts';

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description?: string;
  lat?: number | null;
  lng?: number | null;
  rating?: number;
  open_hours?: string;
  is_open?: boolean;
  price_band?: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  description?: string;
  veg_type: string;
  jain_friendly?: boolean;
  spice_level?: number;
  allergens?: string[] | null;
  price: number;
  prep_minutes: number;
  rating?: number;
}

function normalizeVegType(raw: string): 'veg' | 'egg' | 'nonveg' | null {
  const val = raw?.trim().toLowerCase();
  if (val === 'veg' || val === 'vegetarian') return 'veg';
  if (val === 'egg' || val === 'eggetarian') return 'egg';
  if (val === 'nonveg' || val === 'non-veg' || val === 'non_veg') return 'nonveg';
  return null;
}

async function seed() {
  const startedAt = Date.now();
  const rawDir = path.resolve(process.cwd(), 'data', 'raw');
  const restaurantsPath = path.join(rawDir, 'restaurants.json');
  const dishesPath = path.join(rawDir, 'dishes.json');

  if (!fs.existsSync(restaurantsPath) || !fs.existsSync(dishesPath)) {
    throw new Error(
      `Dataset files missing in ${rawDir}. Expected restaurants.json and dishes.json.`,
    );
  }

  const rawRestaurants = JSON.parse(fs.readFileSync(restaurantsPath, 'utf-8')) as RawRestaurant[];
  const rawDishes = JSON.parse(fs.readFileSync(dishesPath, 'utf-8')) as RawDish[];

  const report = {
    restaurants: { imported: 0, updated: 0, rejected: 0, invalid: 0 },
    dishes: { imported: 0, updated: 0, rejected: 0, invalid: 0 },
    allergens: { total: 0 },
    expected: { restaurants: 120, dishes: 3000 },
  };

  console.log(
    `Loaded ${rawRestaurants.length} restaurants and ${rawDishes.length} dishes from data/raw.`,
  );

  // 1. Batch upsert allergens
  const allergenCodes = new Set<string>(Object.keys(CANONICAL_ALLERGENS));
  for (const d of rawDishes) {
    if (Array.isArray(d.allergens)) {
      for (const code of normalizeAllergens(d.allergens)) {
        allergenCodes.add(code);
      }
    }
  }

  const allergenValues = [...allergenCodes].map((code) => ({
    code,
    label: formatAllergenLabel(code),
  }));
  await db
    .insert(allergens)
    .values(allergenValues)
    .onConflictDoNothing({ target: allergens.code });

  const allAllergens = await db.select().from(allergens);
  const allergenMap = new Map(allAllergens.map((a) => [a.code, a.id]));
  report.allergens.total = allAllergens.length;

  // 2. Batch upsert restaurants
  const existingRestIds = new Set(
    (await db.select({ id: restaurants.id }).from(restaurants)).map((r) => r.id),
  );
  const validRestaurantIds = new Set<string>();
  const restRows: (typeof restaurants.$inferInsert)[] = [];

  for (const r of rawRestaurants) {
    if (!r.id || !r.name || !r.city || !r.cuisine) {
      report.restaurants.invalid += 1;
      continue;
    }
    const id = r.id.trim();
    validRestaurantIds.add(id);
    if (existingRestIds.has(id)) report.restaurants.updated += 1;
    else report.restaurants.imported += 1;

    restRows.push({
      id,
      name: r.name.trim(),
      city: r.city.trim(),
      cuisine: r.cuisine.trim(),
      description: r.description ?? '',
      lat: typeof r.lat === 'number' ? r.lat : null,
      lng: typeof r.lng === 'number' ? r.lng : null,
      rating: typeof r.rating === 'number' ? r.rating : 4.0,
      openHours: r.open_hours ?? '10:00-23:00',
      isOpen: r.is_open !== false,
      priceBand: typeof r.price_band === 'number' ? r.price_band : 2,
      updatedAt: new Date(),
    });
  }

  if (restRows.length > 0) {
    await db
      .insert(restaurants)
      .values(restRows)
      .onConflictDoUpdate({
        target: restaurants.id,
        set: {
          name: sql`excluded.name`,
          city: sql`excluded.city`,
          cuisine: sql`excluded.cuisine`,
          description: sql`excluded.description`,
          lat: sql`excluded.lat`,
          lng: sql`excluded.lng`,
          rating: sql`excluded.rating`,
          openHours: sql`excluded.open_hours`,
          isOpen: sql`excluded.is_open`,
          priceBand: sql`excluded.price_band`,
          updatedAt: sql`excluded.updated_at`,
        },
      });
  }

  // 3. Batch upsert dishes + dish_allergens
  const existingDishIds = new Set(
    (await db.select({ id: dishes.id }).from(dishes)).map((d) => d.id),
  );

  const dishRows: (typeof dishes.$inferInsert)[] = [];
  const dishAllergenLinks: Array<{ dishId: string; allergenId: number }> = [];

  for (const d of rawDishes) {
    if (!d.id || !d.restaurant_id || !d.name || typeof d.price !== 'number') {
      report.dishes.invalid += 1;
      continue;
    }
    if (!validRestaurantIds.has(d.restaurant_id)) {
      report.dishes.rejected += 1;
      continue;
    }
    const vegType = normalizeVegType(d.veg_type);
    if (!vegType) {
      report.dishes.invalid += 1;
      continue;
    }

    const dishId = d.id.trim();
    if (existingDishIds.has(dishId)) report.dishes.updated += 1;
    else report.dishes.imported += 1;

    const hasAllergenMeta = Array.isArray(d.allergens);
    const hasJainMeta = typeof d.jain_friendly === 'boolean';
    const normalizedCodes = hasAllergenMeta ? normalizeAllergens(d.allergens!) : [];

    dishRows.push({
      id: dishId,
      restaurantId: d.restaurant_id.trim(),
      name: d.name.trim(),
      description: d.description ?? '',
      vegType,
      jainFriendly: hasJainMeta ? d.jain_friendly! : false,
      jainVerified: hasJainMeta,
      allergenVerified: hasAllergenMeta,
      spiceLevel:
        typeof d.spice_level === 'number'
          ? Math.max(0, Math.min(5, Math.round(d.spice_level)))
          : 0,
      pricePaise: rupeesToPaise(d.price),
      prepMinutes: Math.max(5, Math.round(d.prep_minutes || 15)),
      rating: typeof d.rating === 'number' ? d.rating : 4.0,
      isAvailable: true,
      updatedAt: new Date(),
    });

    for (const code of normalizedCodes) {
      const allergenId = allergenMap.get(code);
      if (allergenId !== undefined) {
        dishAllergenLinks.push({ dishId, allergenId });
      }
    }
  }

  const batchSize = 250;
  for (let i = 0; i < dishRows.length; i += batchSize) {
    const chunk = dishRows.slice(i, i + batchSize);
    await db
      .insert(dishes)
      .values(chunk)
      .onConflictDoUpdate({
        target: dishes.id,
        set: {
          restaurantId: sql`excluded.restaurant_id`,
          name: sql`excluded.name`,
          description: sql`excluded.description`,
          vegType: sql`excluded.veg_type`,
          jainFriendly: sql`excluded.jain_friendly`,
          jainVerified: sql`excluded.jain_verified`,
          allergenVerified: sql`excluded.allergen_verified`,
          spiceLevel: sql`excluded.spice_level`,
          pricePaise: sql`excluded.price_paise`,
          prepMinutes: sql`excluded.prep_minutes`,
          rating: sql`excluded.rating`,
          isAvailable: sql`excluded.is_available`,
          updatedAt: sql`excluded.updated_at`,
        },
      });
  }

  // Replace dish_allergens cleanly in batches
  const validDishIds = dishRows.map((d) => d.id);
  for (let i = 0; i < validDishIds.length; i += 500) {
    const idsChunk = validDishIds.slice(i, i + 500);
    await db.delete(dishAllergens).where(inArray(dishAllergens.dishId, idsChunk));
  }
  for (let i = 0; i < dishAllergenLinks.length; i += 500) {
    const linksChunk = dishAllergenLinks.slice(i, i + 500);
    await db.insert(dishAllergens).values(linksChunk).onConflictDoNothing();
  }

  const finalRestaurants = (await db.select({ id: restaurants.id }).from(restaurants)).length;
  const finalDishes = (await db.select({ id: dishes.id }).from(dishes)).length;
  const finalLinks = (await db.select({ id: dishAllergens.id }).from(dishAllergens)).length;

  const durationMs = Date.now() - startedAt;
  const fullReport = {
    ...report,
    dbTotals: {
      restaurants: finalRestaurants,
      dishes: finalDishes,
      dishAllergenLinks: finalLinks,
      allergens: report.allergens.total,
    },
    durationMs,
    importedAt: new Date().toISOString(),
  };

  console.log('\n=== Twiggy Genie Dataset Import Report ===');
  console.log(JSON.stringify(fullReport, null, 2));

  if (finalRestaurants !== report.expected.restaurants) {
    console.warn(`WARNING: Expected ${report.expected.restaurants} restaurants, got ${finalRestaurants}`);
  }
  if (finalDishes !== report.expected.dishes) {
    console.warn(`WARNING: Expected ${report.expected.dishes} dishes, got ${finalDishes}`);
  }

  const summaryDir = path.resolve(process.cwd(), 'data', 'processed');
  fs.mkdirSync(summaryDir, { recursive: true });
  fs.writeFileSync(
    path.join(summaryDir, 'import-report.json'),
    JSON.stringify(fullReport, null, 2),
  );
}

seed()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pgPool.end();
  });
