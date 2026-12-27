import { auth } from '../lib/firebase.ts';

let inMemoryEvalToken: string | null = null;

export function setEvalSessionToken(token: string | null) {
  inMemoryEvalToken = token;
}

export function getEvalSessionToken(): string | null {
  return inMemoryEvalToken;
}

export async function resolveClientBearerToken(): Promise<string | null> {
  if (inMemoryEvalToken) return inMemoryEvalToken;
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) return null;
  return user.getIdToken();
}

export async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const token = await resolveClientBearerToken();
  const headers = new Headers(init.headers);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}

export function formatRupees(value: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function spiceLabel(level: number): string {
  if (level <= 0) return 'No spice';
  if (level === 1) return 'Mild';
  if (level === 2) return 'Medium';
  if (level === 3) return 'Spicy';
  if (level === 4) return 'Hot';
  return 'Extra hot';
}

export function dietLabel(vegType: string): string {
  if (vegType === 'veg') return 'Veg';
  if (vegType === 'egg') return 'Egg';
  if (vegType === 'nonveg') return 'Non-veg';
  if (vegType === 'jain') return 'Jain';
  if (vegType === 'eggetarian') return 'Eggetarian';
  return vegType;
}

const CUISINE_IMAGE_MAP: Array<{ match: RegExp; src: string }> = [
  { match: /south indian/i, src: '/src/assets/images/cuisine_south_indian_1798218542613.jpg' },
  { match: /biryani/i, src: '/src/assets/images/cuisine_biryani_1798218543325.jpg' },
  { match: /north indian|healthy|street/i, src: '/src/assets/images/cuisine_north_indian_1798218544569.jpg' },
];

export function getCuisineImage(cuisine: string): string {
  for (const entry of CUISINE_IMAGE_MAP) {
    if (entry.match.test(cuisine)) return entry.src;
  }
  return '/src/assets/images/hero_culinary_table_1798218543112.jpg';
}
