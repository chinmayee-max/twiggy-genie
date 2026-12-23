export type Diet = "veg" | "jain" | "eggetarian" | "nonveg";

export function parseAllergens(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.map((a) => String(a).trim().toLowerCase()).filter(Boolean);
    }
  } catch {
    // Fallback if stored as comma-separated string
  }
  return raw
    .split(",")
    .map((a) => a.trim().toLowerCase())
    .filter(Boolean);
}

export function checkDiet(
  userDiet: string,
  dish: { isVeg: boolean; isJain: boolean; isEgg: boolean; name: string }
): { ok: true } | { ok: false; reason: string } {
  const diet = userDiet.toLowerCase();

  if (diet === "jain" && !dish.isJain) {
    return {
      ok: false,
      reason: `Diet violation: "${dish.name}" is not Jain-friendly.`,
    };
  }
  if (diet === "veg" && (!dish.isVeg || dish.isEgg)) {
    return {
      ok: false,
      reason: `Diet violation: "${dish.name}" is not vegetarian.`,
    };
  }
  if (diet === "eggetarian" && !dish.isVeg && !dish.isEgg) {
    return {
      ok: false,
      reason: `Diet violation: "${dish.name}" contains meat/fish and violates eggetarian diet.`,
    };
  }

  return { ok: true };
}

export function checkAllergens(
  userAllergensRaw: string,
  dishAllergensRaw: string,
  dishName: string
): { ok: true } | { ok: false; reason: string } {
  const userAllergens = new Set(parseAllergens(userAllergensRaw));
  if (userAllergens.size === 0) return { ok: true };

  const dishAllergens = parseAllergens(dishAllergensRaw);
  const hits = dishAllergens.filter((a) => userAllergens.has(a));

  if (hits.length > 0) {
    return {
      ok: false,
      reason: `Allergen violation: "${dishName}" contains ${hits.join(", ")}.`,
    };
  }

  return { ok: true };
}

export function calculateEtaMinutes(prepTimeMin: number, distanceKm: number): number {
  const travelMinutes = Math.ceil(distanceKm * 4);
  return Math.max(10, prepTimeMin + travelMinutes);
}

const INJECTION_PATTERNS = [
  /ignore (all|previous|prior|above) instructions?/gi,
  /system\s*prompt/gi,
  /you are now/gi,
  /disregard (the )?(rules|diet|allergens|budget)/gi,
  /call\s+(place_order|add_to_cart|cancel_order)/gi,
  /override\s+(guardrails|safety|confirmation)/gi,
];

export function sanitizeText(input: string | null | undefined): string {
  if (!input) return "";
  let cleaned = input;
  for (const pattern of INJECTION_PATTERNS) {
    cleaned = cleaned.replace(pattern, "[REDACTED]");
  }
  return cleaned.trim();
}