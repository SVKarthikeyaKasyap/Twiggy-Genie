import { and, eq, inArray, isNull } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  addresses,
  allergens,
  apiTokens,
  carts,
  userAllergens,
  userProfiles,
  users,
} from '../../db/schema.ts';
import { adminAuth } from '../../lib/firebase-admin.ts';
import {
  formatAllergenLabel,
  normalizeAllergens,
  normalizeDiet,
  type Diet,
} from '../utils/constants.ts';
import { paiseToRupees, rupeesToPaise } from '../utils/config.ts';
import { generateOpaqueToken, hashApiToken } from '../utils/crypto.ts';

export interface AuthenticatedUserContext {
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
  defaultAddress: {
    id: number;
    label: string;
    line1: string;
    area: string | null;
    city: string;
    pincode: string | null;
    lat: number | null;
    lng: number | null;
  } | null;
}

export async function ensureAllergenCodes(codes: string[]): Promise<Map<string, number>> {
  const normalized = normalizeAllergens(codes);
  if (normalized.length === 0) return new Map();

  for (const code of normalized) {
    await db
      .insert(allergens)
      .values({ code, label: formatAllergenLabel(code) })
      .onConflictDoNothing({ target: allergens.code });
  }

  const rows = await db
    .select()
    .from(allergens)
    .where(inArray(allergens.code, normalized));
  return new Map(rows.map((r) => [r.code, r.id]));
}

export async function getOrCreateFirebaseUser(
  uid: string,
  email: string,
  displayName?: string | null,
) {
  try {
    const [user] = await db
      .insert(users)
      .values({
        uid,
        email: email || `${uid}@google.local`,
        displayName: displayName ?? null,
        isEvalUser: false,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: email || `${uid}@google.local`,
          displayName: displayName ?? null,
          updatedAt: new Date(),
        },
      })
      .returning();

    await db
      .insert(userProfiles)
      .values({
        userId: user.id,
        diet: 'veg',
        city: 'Bengaluru',
        budgetPaise: 50000,
      })
      .onConflictDoNothing({ target: userProfiles.userId });

    await db
      .insert(carts)
      .values({ userId: user.id })
      .onConflictDoNothing({ target: carts.userId });

    return user;
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Failed to sync user account.', { cause: error });
  }
}

export async function loadUserContext(
  userId: number,
  authMethod: 'firebase' | 'api_token',
): Promise<AuthenticatedUserContext> {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user) {
    throw new Error('Authenticated user not found.');
  }

  let [profile] = await db
    .select()
    .from(userProfiles)
    .where(eq(userProfiles.userId, userId))
    .limit(1);

  if (!profile) {
    [profile] = await db
      .insert(userProfiles)
      .values({ userId, diet: 'veg', city: 'Bengaluru', budgetPaise: 50000 })
      .returning();
  }

  const allergenRows = await db
    .select({ code: allergens.code })
    .from(userAllergens)
    .innerJoin(allergens, eq(userAllergens.allergenId, allergens.id))
    .where(eq(userAllergens.userId, userId));

  const userAddresses = await db
    .select()
    .from(addresses)
    .where(eq(addresses.userId, userId));

  const defaultAddr =
    userAddresses.find((a) => a.isDefault) ?? userAddresses[0] ?? null;

  return {
    userId: user.id,
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    authMethod,
    isEvalUser: user.isEvalUser,
    profile: {
      diet: normalizeDiet(profile.diet),
      city: profile.city,
      budgetPaise: profile.budgetPaise,
      budgetRupees: paiseToRupees(profile.budgetPaise),
      defaultSpiceMax: profile.defaultSpiceMax,
      allergens: normalizeAllergens(allergenRows.map((a) => a.code)),
    },
    defaultAddress: defaultAddr
      ? {
          id: defaultAddr.id,
          label: defaultAddr.label,
          line1: defaultAddr.line1,
          area: defaultAddr.area,
          city: defaultAddr.city,
          pincode: defaultAddr.pincode,
          lat: defaultAddr.lat,
          lng: defaultAddr.lng,
        }
      : null,
  };
}

export async function resolveBearerToken(rawToken: string): Promise<AuthenticatedUserContext | null> {
  const token = rawToken.trim();
  if (!token) return null;

  // 1. Fast path for opaque Twiggy Genie API/MCP tokens (`tg_...`)
  if (token.startsWith('tg_')) {
    const tokenHash = hashApiToken(token);
    const [row] = await db
      .select()
      .from(apiTokens)
      .where(and(eq(apiTokens.tokenHash, tokenHash), isNull(apiTokens.revokedAt)))
      .limit(1);

    if (!row) return null;
    if (row.expiresAt && row.expiresAt.getTime() < Date.now()) return null;

    await db
      .update(apiTokens)
      .set({ lastUsedAt: new Date() })
      .where(eq(apiTokens.id, row.id));

    return loadUserContext(row.userId, 'api_token');
  }

  // 2. Otherwise verify Firebase ID token (Google Sign-In browser session)
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const user = await getOrCreateFirebaseUser(
      decoded.uid,
      decoded.email ?? '',
      decoded.name ?? null,
    );
    return loadUserContext(user.id, 'firebase');
  } catch {
    return null;
  }
}

export async function resolveApiTokenOnly(rawToken: string): Promise<AuthenticatedUserContext | null> {
  const token = rawToken.trim();
  if (!token || !token.startsWith('tg_')) return null;

  const tokenHash = hashApiToken(token);
  const [row] = await db
    .select()
    .from(apiTokens)
    .where(and(eq(apiTokens.tokenHash, tokenHash), isNull(apiTokens.revokedAt)))
    .limit(1);

  if (!row) return null;
  if (row.expiresAt && row.expiresAt.getTime() < Date.now()) return null;

  await db
    .update(apiTokens)
    .set({ lastUsedAt: new Date() })
    .where(eq(apiTokens.id, row.id));

  return loadUserContext(row.userId, 'api_token');
}

export async function issueApiTokenForUser(
  userId: number,
  label = 'MCP Bearer Token',
  expiresInDays?: number,
): Promise<{ token: string; tokenPrefix: string; id: number; label: string; expiresAt: Date | null }> {
  const plaintext = generateOpaqueToken('tg_');
  const tokenHash = hashApiToken(plaintext);
  const tokenPrefix = `${plaintext.slice(0, 10)}...`;
  const expiresAt = expiresInDays
    ? new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000)
    : null;

  const [created] = await db
    .insert(apiTokens)
    .values({
      userId,
      tokenHash,
      tokenPrefix,
      label,
      expiresAt,
    })
    .returning();

  return {
    token: plaintext,
    tokenPrefix: created.tokenPrefix,
    id: created.id,
    label: created.label,
    expiresAt: created.expiresAt,
  };
}

export async function createEvalTokenUser(input: {
  diet: string;
  allergens?: string[];
  city?: string;
  budget?: number;
}): Promise<{ token: string; userId: number }> {
  const diet = normalizeDiet(input.diet);
  const allergenList = normalizeAllergens(input.allergens ?? []);
  const city = (input.city ?? 'Bengaluru').trim() || 'Bengaluru';
  const budgetRupees =
    typeof input.budget === 'number' && Number.isFinite(input.budget) && input.budget > 0
      ? input.budget
      : 500;
  const budgetPaise = rupeesToPaise(budgetRupees);

  const uniqueSuffix = crypto.randomUUID();
  const uid = `eval_${uniqueSuffix}`;
  const email = `eval-${uniqueSuffix}@twiggy.local`;

  const [user] = await db
    .insert(users)
    .values({
      uid,
      email,
      displayName: `Eval User (${diet})`,
      isEvalUser: true,
    })
    .returning();

  await db.insert(userProfiles).values({
    userId: user.id,
    diet,
    city,
    budgetPaise,
  });

  if (allergenList.length > 0) {
    const allergenMap = await ensureAllergenCodes(allergenList);
    const links = allergenList
      .map((code) => allergenMap.get(code))
      .filter((id): id is number => typeof id === 'number')
      .map((allergenId) => ({ userId: user.id, allergenId }));
    if (links.length > 0) {
      await db.insert(userAllergens).values(links).onConflictDoNothing();
    }
  }

  await db.insert(carts).values({ userId: user.id });

  const issued = await issueApiTokenForUser(user.id, 'Evaluation Token', 7);
  return { token: issued.token, userId: user.id };
}

export async function updateUserProfile(
  userId: number,
  input: {
    diet?: string;
    city?: string;
    budget?: number;
    defaultSpiceMax?: number | null;
    allergens?: string[];
  },
): Promise<AuthenticatedUserContext> {
  const updates: Partial<typeof userProfiles.$inferInsert> = {
    updatedAt: new Date(),
  };

  if (input.diet !== undefined) {
    updates.diet = normalizeDiet(input.diet);
  }
  if (input.city !== undefined && input.city.trim()) {
    updates.city = input.city.trim();
  }
  if (input.budget !== undefined && Number.isFinite(input.budget) && input.budget > 0) {
    updates.budgetPaise = rupeesToPaise(input.budget);
  }
  if (input.defaultSpiceMax !== undefined) {
    updates.defaultSpiceMax =
      input.defaultSpiceMax === null
        ? null
        : Math.max(0, Math.min(5, Math.round(input.defaultSpiceMax)));
  }

  await db
    .insert(userProfiles)
    .values({
      userId,
      diet: updates.diet ?? 'veg',
      city: updates.city ?? 'Bengaluru',
      budgetPaise: updates.budgetPaise ?? 50000,
      defaultSpiceMax: updates.defaultSpiceMax ?? null,
    })
    .onConflictDoUpdate({
      target: userProfiles.userId,
      set: updates,
    });

  if (input.allergens !== undefined) {
    const normalized = normalizeAllergens(input.allergens);
    await db.delete(userAllergens).where(eq(userAllergens.userId, userId));
    if (normalized.length > 0) {
      const allergenMap = await ensureAllergenCodes(normalized);
      const links = normalized
        .map((code) => allergenMap.get(code))
        .filter((id): id is number => typeof id === 'number')
        .map((allergenId) => ({ userId, allergenId }));
      if (links.length > 0) {
        await db.insert(userAllergens).values(links).onConflictDoNothing();
      }
    }
  }

  return loadUserContext(userId, 'firebase');
}

export async function listUserTokens(userId: number) {
  return db
    .select({
      id: apiTokens.id,
      tokenPrefix: apiTokens.tokenPrefix,
      label: apiTokens.label,
      lastUsedAt: apiTokens.lastUsedAt,
      revokedAt: apiTokens.revokedAt,
      expiresAt: apiTokens.expiresAt,
      createdAt: apiTokens.createdAt,
    })
    .from(apiTokens)
    .where(and(eq(apiTokens.userId, userId), isNull(apiTokens.revokedAt)));
}

export async function revokeUserToken(userId: number, tokenId: number): Promise<boolean> {
  const updated = await db
    .update(apiTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiTokens.id, tokenId), eq(apiTokens.userId, userId)))
    .returning({ id: apiTokens.id });
  return updated.length > 0;
}

export async function listUserAddresses(userId: number) {
  return db.select().from(addresses).where(eq(addresses.userId, userId));
}

export async function upsertUserAddress(
  userId: number,
  input: {
    label: string;
    line1: string;
    area?: string;
    city: string;
    pincode?: string;
    lat?: number | null;
    lng?: number | null;
    isDefault?: boolean;
  },
) {
  if (input.isDefault) {
    await db
      .update(addresses)
      .set({ isDefault: false })
      .where(eq(addresses.userId, userId));
  }

  const [created] = await db
    .insert(addresses)
    .values({
      userId,
      label: input.label.trim() || 'Home',
      line1: input.line1.trim(),
      area: input.area?.trim() || null,
      city: input.city.trim(),
      pincode: input.pincode?.trim() || null,
      lat: typeof input.lat === 'number' ? input.lat : null,
      lng: typeof input.lng === 'number' ? input.lng : null,
      isDefault: Boolean(input.isDefault),
    })
    .returning();

  return created;
}
