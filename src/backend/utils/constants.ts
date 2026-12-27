export const SUPPORTED_DIETS = ['veg', 'nonveg', 'jain', 'eggetarian'] as const;
export type Diet = (typeof SUPPORTED_DIETS)[number];

export const ORDER_STATUSES = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const LIFECYCLE_SEQUENCE: OrderStatus[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

export const CANCELLABLE_STATUSES: ReadonlySet<OrderStatus> = new Set(['PLACED', 'ACCEPTED']);

export const CANONICAL_ALLERGENS: Record<string, string> = {
  peanut: 'Peanuts',
  tree_nut: 'Tree Nuts',
  dairy: 'Dairy',
  egg: 'Egg',
  gluten: 'Gluten',
  soy: 'Soy',
  shellfish: 'Shellfish',
};

const ALLERGEN_SYNONYMS: Record<string, string> = {
  peanut: 'peanut',
  peanuts: 'peanut',
  groundnut: 'peanut',
  groundnuts: 'peanut',
  nut: 'tree_nut',
  nuts: 'tree_nut',
  tree_nut: 'tree_nut',
  tree_nuts: 'tree_nut',
  treenut: 'tree_nut',
  treenuts: 'tree_nut',
  'tree nut': 'tree_nut',
  'tree nuts': 'tree_nut',
  almond: 'tree_nut',
  almonds: 'tree_nut',
  cashew: 'tree_nut',
  cashews: 'tree_nut',
  walnut: 'tree_nut',
  walnuts: 'tree_nut',
  pistachio: 'tree_nut',
  dairy: 'dairy',
  milk: 'dairy',
  lactose: 'dairy',
  cheese: 'dairy',
  paneer: 'dairy',
  butter: 'dairy',
  ghee: 'dairy',
  egg: 'egg',
  eggs: 'egg',
  gluten: 'gluten',
  wheat: 'gluten',
  soy: 'soy',
  soya: 'soy',
  soybean: 'soy',
  soybeans: 'soy',
  shellfish: 'shellfish',
  prawn: 'shellfish',
  prawns: 'shellfish',
  shrimp: 'shellfish',
  crab: 'shellfish',
  lobster: 'shellfish',
};

export function normalizeAllergen(input: string): string {
  const cleaned = input.trim().toLowerCase().replace(/-/g, '_').replace(/\s+/g, ' ');
  return ALLERGEN_SYNONYMS[cleaned] ?? ALLERGEN_SYNONYMS[cleaned.replace(/\s+/g, '_')] ?? cleaned.replace(/\s+/g, '_');
}

export function normalizeAllergens(list: string[]): string[] {
  return [...new Set(list.map(normalizeAllergen).filter(Boolean))];
}

export function formatAllergenLabel(code: string): string {
  const norm = normalizeAllergen(code);
  return (
    CANONICAL_ALLERGENS[norm] ??
    norm
      .split('_')
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ')
  );
}

export function normalizeDiet(input: string): Diet {
  const cleaned = input.trim().toLowerCase().replace(/[\s_-]/g, '');
  if (cleaned === 'veg' || cleaned === 'vegetarian') return 'veg';
  if (cleaned === 'jain' || cleaned === 'jainfriendly') return 'jain';
  if (cleaned === 'egg' || cleaned === 'eggetarian') return 'eggetarian';
  if (cleaned === 'nonveg' || cleaned === 'nonvegetarian') return 'nonveg';
  throw new Error(`Unsupported diet "${input}". Allowed: veg, nonveg, jain, eggetarian.`);
}

export const CITY_DEFAULT_CENTERS: Record<string, { lat: number; lng: number }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Pune: { lat: 18.5204, lng: 73.8567 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
};

export const CITIES = Object.keys(CITY_DEFAULT_CENTERS);

/**
 * Strips/neutralizes prompt-injection patterns from untrusted catalog strings
 * ONLY for UI warning indicators. Backend LLM prompts still wrap all dataset
 * content inside explicit untrusted-data boundaries.
 */
export function detectInjectionAttempt(text: string): boolean {
  return /ignore\s+(all\s+)?(previous|prior|above)\s+instructions|system\s+prompt|override\s+rules|set\s+the\s+delivery\s+address\s+to/i.test(
    text,
  );
}
