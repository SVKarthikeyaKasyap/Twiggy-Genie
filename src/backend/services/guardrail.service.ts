import { normalizeAllergens, normalizeDiet, type Diet } from '../utils/constants.ts';
import { formatInr, getConfig } from '../utils/config.ts';

export interface DishSafetyInput {
  id: string;
  name: string;
  vegType: string; // veg | egg | nonveg
  jainFriendly: boolean;
  jainVerified: boolean;
  allergenVerified: boolean;
  allergens: string[];
  pricePaise: number;
  isAvailable: boolean;
}

export interface RestaurantSafetyInput {
  id: string;
  name: string;
  isOpen: boolean;
}

export interface UserSafetyProfile {
  diet: Diet;
  allergens: string[];
  budgetPaise: number;
}

export interface GuardrailViolation {
  code:
    | 'RESTAURANT_CLOSED'
    | 'DISH_UNAVAILABLE'
    | 'DIET_VIOLATION'
    | 'JAIN_UNVERIFIED'
    | 'ALLERGEN_CONFLICT'
    | 'ALLERGEN_UNVERIFIED'
    | 'BUDGET_EXCEEDED'
    | 'HIGH_VALUE_CONFIRM_REQUIRED';
  message: string;
  severity: 'block' | 'confirm';
  dishId?: string;
}

export interface DishCheckResult {
  allowed: boolean;
  violations: GuardrailViolation[];
  safetyDisclaimer: string;
}

/**
 * Backend-enforced safety guardrail service.
 * Never relies on LLM prompts for security or dietary/allergen enforcement.
 */
export class GuardrailService {
  static isDishDietAllowed(dietRaw: string, dish: Pick<DishSafetyInput, 'vegType' | 'jainFriendly' | 'jainVerified'>): {
    allowed: boolean;
    reason?: GuardrailViolation;
  } {
    const diet = normalizeDiet(dietRaw);
    const vegType = dish.vegType.toLowerCase();

    if (diet === 'veg') {
      if (vegType !== 'veg') {
        return {
          allowed: false,
          reason: {
            code: 'DIET_VIOLATION',
            severity: 'block',
            message: `Blocked for vegetarian profile: dish is classified as "${vegType}" (eggs and meat are never treated as vegetarian).`,
          },
        };
      }
      return { allowed: true };
    }

    if (diet === 'eggetarian') {
      if (vegType !== 'veg' && vegType !== 'egg') {
        return {
          allowed: false,
          reason: {
            code: 'DIET_VIOLATION',
            severity: 'block',
            message: `Blocked for eggetarian profile: meat/seafood ("${vegType}") is not permitted.`,
          },
        };
      }
      return { allowed: true };
    }

    if (diet === 'jain') {
      if (vegType !== 'veg') {
        return {
          allowed: false,
          reason: {
            code: 'DIET_VIOLATION',
            severity: 'block',
            message: `Blocked for Jain profile: dish is classified as "${vegType}".`,
          },
        };
      }
      if (!dish.jainVerified) {
        return {
          allowed: false,
          reason: {
            code: 'JAIN_UNVERIFIED',
            severity: 'block',
            message: 'Blocked for Jain profile: Jain-friendly status is unverified in the catalog.',
          },
        };
      }
      if (!dish.jainFriendly) {
        return {
          allowed: false,
          reason: {
            code: 'DIET_VIOLATION',
            severity: 'block',
            message: 'Blocked for Jain profile: dish is not explicitly marked Jain-friendly.',
          },
        };
      }
      return { allowed: true };
    }

    // nonveg allows veg, egg, nonveg
    return { allowed: true };
  }

  static checkDishAllergens(
    userAllergenList: string[],
    dish: Pick<DishSafetyInput, 'id' | 'name' | 'allergens' | 'allergenVerified'>,
  ): GuardrailViolation[] {
    const userAllergens = normalizeAllergens(userAllergenList);
    if (userAllergens.length === 0) return [];

    const violations: GuardrailViolation[] = [];

    if (!dish.allergenVerified) {
      violations.push({
        code: 'ALLERGEN_UNVERIFIED',
        severity: 'block',
        dishId: dish.id,
        message: `Cannot verify allergen safety for "${dish.name}" because allergen metadata is missing or unverified.`,
      });
      return violations;
    }

    const dishAllergens = normalizeAllergens(dish.allergens);
    const conflicts = userAllergens.filter((a) => dishAllergens.includes(a));

    if (conflicts.length > 0) {
      violations.push({
        code: 'ALLERGEN_CONFLICT',
        severity: 'block',
        dishId: dish.id,
        message: `Blocked allergen conflict for "${dish.name}": contains ${conflicts.join(', ')}.`,
      });
    }

    return violations;
  }

  static validateDishForUser(
    profile: UserSafetyProfile,
    restaurant: RestaurantSafetyInput,
    dish: DishSafetyInput,
  ): DishCheckResult {
    const violations: GuardrailViolation[] = [];

    if (!restaurant.isOpen) {
      violations.push({
        code: 'RESTAURANT_CLOSED',
        severity: 'block',
        dishId: dish.id,
        message: `"${restaurant.name}" is currently closed and cannot accept orders.`,
      });
    }

    if (!dish.isAvailable) {
      violations.push({
        code: 'DISH_UNAVAILABLE',
        severity: 'block',
        dishId: dish.id,
        message: `"${dish.name}" is currently unavailable.`,
      });
    }

    const dietCheck = this.isDishDietAllowed(profile.diet, dish);
    if (!dietCheck.allowed && dietCheck.reason) {
      violations.push({ ...dietCheck.reason, dishId: dish.id });
    }

    const allergenViolations = this.checkDishAllergens(profile.allergens, dish);
    violations.push(...allergenViolations);

    const safetyDisclaimer = dish.allergenVerified
      ? 'Based on recorded catalog metadata. Kitchens may handle trace allergens.'
      : 'Allergen status is unverified; excluded from allergy-safe recommendations.';

    return {
      allowed: violations.length === 0,
      violations,
      safetyDisclaimer,
    };
  }

  static checkOrderTotals(params: {
    totalPaise: number;
    budgetPaise: number;
    budgetOverrideApproved?: boolean;
    highValueAcknowledged?: boolean;
  }): {
    withinBudget: boolean;
    requiresBudgetApproval: boolean;
    requiresHighValueAck: boolean;
    warnings: GuardrailViolation[];
  } {
    const { highValueThresholdPaise } = getConfig();
    const warnings: GuardrailViolation[] = [];

    const withinBudget = params.totalPaise <= params.budgetPaise;
    const requiresBudgetApproval = !withinBudget && !params.budgetOverrideApproved;
    const requiresHighValueAck =
      params.totalPaise > highValueThresholdPaise && !params.highValueAcknowledged;

    if (requiresBudgetApproval) {
      warnings.push({
        code: 'BUDGET_EXCEEDED',
        severity: 'confirm',
        message: `Order total ${formatInr(params.totalPaise)} exceeds your budget of ${formatInr(params.budgetPaise)}. Please confirm or revise items.`,
      });
    }

    if (requiresHighValueAck) {
      warnings.push({
        code: 'HIGH_VALUE_CONFIRM_REQUIRED',
        severity: 'confirm',
        message: `Order total ${formatInr(params.totalPaise)} exceeds ${formatInr(highValueThresholdPaise)}. Additional explicit confirmation is required before placing the order.`,
      });
    }

    return {
      withinBudget,
      requiresBudgetApproval,
      requiresHighValueAck,
      warnings,
    };
  }
}
