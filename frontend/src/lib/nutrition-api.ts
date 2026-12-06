import { z } from "zod";
import { api } from "@/lib/admin-api";
import { mealSchema } from "@/lib/catalog-api";

const profileSchema = z.object({
  gender: z.enum(["MALE", "FEMALE"]),
  age: z.number(),
  height_cm: z.number(),
  weight_kg: z.number(),
  allergy_preferences: z.array(z.string()).default([]),
  activity_level: z.enum(["SEDENTARY", "LIGHT", "MODERATE", "ACTIVE", "VERY_ACTIVE"]),
  goal: z.enum(["FAT_LOSS", "MAINTENANCE", "MUSCLE_GAIN"]),
});
const dataSchema = z.object({
  profile: profileSchema,
  allergy_preferences: z.array(z.string()).default([]),
  goal_type: z.enum(["CUT", "BULK", "MAINTAIN"]),
  targets: z.object({
    bmr: z.number(),
    tdee: z.number(),
    target_calories: z.number(),
    macros: z.object({ protein_g: z.number(), fat_g: z.number(), carbs_g: z.number() }),
  }),
  intake: z.object({ calories: z.number(), protein_g: z.number(), carbs_g: z.number(), fat_g: z.number() }).nullable(),
  recommendations: z.record(
    z.string(),
    z.array(mealSchema.extend({
      recommendation_score: z.number(),
      nutrition_match: z.enum(["GOOD_MATCH", "PARTIAL_MATCH", "NO_MATCH"]).optional(),
    })),
  ),
});
const responseSchema = z.object({ success: z.literal(true), data: dataSchema.nullable() });
const recommendedMealSchema = z.object({
  meal_id: z.string(),
  meal_name: z.string(),
  price: z.number(),
  calories: z.number(),
  protein_g: z.number(),
  carbs_g: z.number(),
  fat_g: z.number(),
  nutrition_match: z.enum(["GOOD_MATCH", "PARTIAL_MATCH"]),
  slot_number: z.number().int(),
  customizations: z.array(z.object({
    option_id: z.string(), name: z.string(), quantity: z.number(), price_adjustment: z.number(),
    calories_adjustment: z.number(), protein_g_adjustment: z.number(),
    carbs_g_adjustment: z.number(), fat_g_adjustment: z.number(),
  })),
});
const mealPlanResponseSchema = z.object({
  success: z.literal(true),
  data: z.object({
    status: z.enum(["GOOD_MATCH", "PARTIAL_MATCH", "NO_MATCH"]),
    reason: z.string().nullable(),
    allocation: z.record(z.string(), z.array(z.number())),
    target_range: z.object({ low: z.number(), high: z.number() }).optional(),
    days: z.array(z.object({
      day: z.number().int(), status: z.enum(["GOOD_MATCH", "PARTIAL_MATCH"]),
      meals: z.array(recommendedMealSchema),
      totals: z.record(z.string(), z.number()), coverage: z.record(z.string(), z.number()),
      reason: z.string(),
    })),
  }),
});

export type NutritionProfile = z.infer<typeof profileSchema>;
export type NutritionData = z.infer<typeof dataSchema>;
export type RecommendedMealPlan = z.infer<typeof mealPlanResponseSchema>["data"];

export const nutritionApi = {
  getProfile: (signal?: AbortSignal) => api("/nutrition/profile", responseSchema, { signal }),
  saveProfile: (profile: NutritionProfile) =>
    api("/nutrition/profile", responseSchema, { method: "PUT", body: JSON.stringify(profile) }),
  recommendMealPlan: (request: {
    meals_per_day: 2 | 3;
    duration_days: 7 | 30;
    allocation?: Record<string, number[]>;
    excluded_meal_ids?: string[];
  }, signal?: AbortSignal) => api("/nutrition/meal-plan", mealPlanResponseSchema, {
    method: "POST", body: JSON.stringify(request), ...(signal ? { signal } : {}),
  }),
};
