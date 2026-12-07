const pool = require("../../config/database");
const { calculate, validateNutrition, recommendWeek } = require('./nutrition.engine');

function recommend(meals, targets) {
  const perMeal = { calories: targets.target_calories / 3, protein_g: targets.macros.protein_g / 3, carbs_g: targets.macros.carbs_g / 3, fat_g: targets.macros.fat_g / 3 };
  const groups = {};
  for (const meal of meals) {
    const type = meal.meal_type || "OTHER";
    const validation = validateNutrition(meal);
    const score = ["calories", "protein_g", "carbs_g", "fat_g"].reduce((sum, key) => {
      const expected = perMeal[key];
      return sum + Math.abs(Number(meal[key]) - expected) / Math.max(expected, 1);
    }, 0);
    if (validation.status !== 'NO_MATCH') {
      (groups[type] ||= []).push({ ...meal, nutrition_match: validation.status, recommendation_score: Number(score.toFixed(3)) });
    }
  }
  return Object.fromEntries(Object.entries(groups).map(([type, items]) => [type, items.sort((a,b) => a.recommendation_score - b.recommendation_score).slice(0, 4)]));
}

async function getProfile(userId) {
  const { rows } = await pool.query(
    `SELECT gender, age, height_cm, weight_kg, activity_level, goal,
            allergy_preferences, created_at, updated_at
     FROM nutrition_profiles WHERE user_id = $1`, [userId]);
  if (!rows[0]) return null;
  const profile = { ...rows[0], age: Number(rows[0].age), height_cm: Number(rows[0].height_cm), weight_kg: Number(rows[0].weight_kg) };
  const targets = calculate(profile);
  const { rows: meals } = await pool.query(
    `SELECT id::text, category_id::text, name, description, image_url, price, calories, protein_g, carbs_g, fat_g,
            meal_type, goal_type, allergen_info, is_available
     FROM meals WHERE is_available = TRUE AND (meal_type IS NULL OR meal_type <> 'TOPPING') ORDER BY id LIMIT 200`);
  const numericMeals = meals.map((meal) => Object.fromEntries(Object.entries(meal).map(([key, value]) =>
    [key, ["price", "calories", "protein_g", "carbs_g", "fat_g"].includes(key) ? Number(value) : value])));
  // Intake is based only on completed orders delivered today (kitchen timezone).
  // This is an order-based estimate, not a manual food diary.
  const { rows: intakeRows } = await pool.query(
    `SELECT COALESCE(SUM(oi.calories_snapshot * oi.quantity), 0) AS calories,
            COALESCE(SUM(oi.protein_snapshot * oi.quantity), 0) AS protein_g,
            COALESCE(SUM(oi.carbs_snapshot * oi.quantity), 0) AS carbs_g,
            COALESCE(SUM(oi.fat_snapshot * oi.quantity), 0) AS fat_g,
            COUNT(DISTINCT o.id)::int AS completed_orders
       FROM customer_orders o JOIN order_items oi ON oi.order_id = o.id
      WHERE o.user_id = $1 AND o.status = 'COMPLETED'
        AND o.delivery_date = (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`, [userId]);
  const intake = intakeRows[0];
  const hasIntake = intake.completed_orders > 0;
  return {
    profile,
    goal_type: ({ FAT_LOSS: 'CUT', MUSCLE_GAIN: 'BULK', MAINTENANCE: 'MAINTAIN' })[profile.goal],
    targets,
    intake: hasIntake ? Object.fromEntries(['calories', 'protein_g', 'carbs_g', 'fat_g'].map(key => [key, Number(intake[key])])) : null,
    recommendations: recommend(numericMeals, { ...targets, goal_type: ({ FAT_LOSS: 'CUT', MUSCLE_GAIN: 'BULK', MAINTENANCE: 'MAINTAIN' })[profile.goal] }),
    allergy_preferences: rows[0].allergy_preferences || []
  };
}

async function saveProfile(userId, data) {
  await pool.query(
    `INSERT INTO nutrition_profiles (user_id, gender, age, height_cm, weight_kg, activity_level, goal, allergy_preferences)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (user_id) DO UPDATE SET gender = EXCLUDED.gender, age = EXCLUDED.age,
       height_cm = EXCLUDED.height_cm, weight_kg = EXCLUDED.weight_kg,
       activity_level = EXCLUDED.activity_level, goal = EXCLUDED.goal,
       allergy_preferences = EXCLUDED.allergy_preferences, updated_at = CURRENT_TIMESTAMP`,
    [userId, data.gender, data.age, data.height_cm, data.weight_kg, data.activity_level, data.goal, data.allergy_preferences || []]);
  return getProfile(userId);
}

async function recommendPlan(userId, request) {
  const profileData = await getProfile(userId);
  if (!profileData) {
    throw Object.assign(new Error('Save your nutrition profile before requesting a meal plan'), {
      status: 409, code: 'NUTRITION_PROFILE_REQUIRED'
    });
  }
  const { rows } = await pool.query(
    `SELECT id::text, category_id::text, name, description, image_url, price, calories,
            protein_g, carbs_g, fat_g, meal_type, goal_type, allergen_info, is_available
       FROM meals
      WHERE is_available = TRUE AND (meal_type IS NULL OR meal_type NOT IN ('TOPPING', 'COMBO_7_DAYS'))
      ORDER BY id LIMIT 200`
  );
  const meals = rows.map(row => Object.fromEntries(Object.entries(row).map(([key, value]) =>
    [key, ['price', 'calories', 'protein_g', 'carbs_g', 'fat_g'].includes(key) ? Number(value) : value])));
  const ids = meals.map(meal => meal.id);
  if (ids.length) {
    const options = await pool.query(
      `SELECT id::text, meal_id::text, name, price_adjustment, calories_adjustment,
              protein_g_adjustment, carbs_g_adjustment, fat_g_adjustment, is_available
         FROM meal_customization_options
        WHERE meal_id = ANY($1::bigint[]) AND is_available = TRUE
        ORDER BY meal_id, id`, [ids]
    );
    const byMeal = new Map();
    for (const option of options.rows) {
      const list = byMeal.get(option.meal_id) || [];
      list.push(Object.fromEntries(Object.entries(option).map(([key, value]) =>
        [key, ['price_adjustment', 'calories_adjustment', 'protein_g_adjustment', 'carbs_g_adjustment', 'fat_g_adjustment'].includes(key) ? Number(value) : value])));
      byMeal.set(option.meal_id, list);
    }
    for (const meal of meals) meal.customizations = byMeal.get(meal.id) || [];
  }
  const allergies = [...new Set([...(profileData.allergy_preferences || []), ...(request.allergies || [])])];
  return recommendWeek(meals, { ...profileData.targets, goal_type: profileData.goal_type }, {
    mealsPerDay: request.meals_per_day,
    durationDays: request.duration_days,
    allocation: request.allocation,
    allergies,
    excludedMealIds: request.excluded_meal_ids
  });
}

module.exports = { getProfile, saveProfile, recommendPlan, calculate, recommend };
