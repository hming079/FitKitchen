const choices = {
  gender: ["MALE", "FEMALE"],
  activity_level: ["SEDENTARY", "LIGHT", "MODERATE", "ACTIVE", "VERY_ACTIVE"],
  goal: ["FAT_LOSS", "MAINTENANCE", "MUSCLE_GAIN"],
};

function validateProfile(body) {
  const errors = [];
  const data = {};
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    const error = new Error("A profile object is required");
    error.status = 400;
    error.code = "INVALID_PROFILE";
    throw error;
  }
  for (const [field, allowed] of Object.entries(choices)) {
    if (!allowed.includes(body[field])) errors.push(`${field} must be one of ${allowed.join(", ")}`);
    else data[field] = body[field];
  }
  for (const [field, min, max, integer] of [["age",18,100,true],["height_cm",130,230,false],["weight_kg",35,300,false]]) {
    const value = body[field];
    if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
      errors.push(`${field} must be a ${integer ? "whole number" : "number"} between ${min} and ${max}`);
    } else data[field] = value;
  }
  const allergies = body.allergy_preferences ?? [];
  if (!Array.isArray(allergies) || allergies.length > 20 || allergies.some(value =>
    typeof value !== 'string' || !value.trim() || [...value.trim()].length > 80 || value.includes('\0'))
  ) {
    errors.push('allergy_preferences must contain up to 20 non-empty labels of at most 80 characters');
  } else {
    data.allergy_preferences = [...new Set(allergies.map(value => value.trim()))];
  }
  if (errors.length) {
    const error = new Error(errors[0]);
    error.status = 400;
    error.code = "INVALID_PROFILE";
    error.errors = errors;
    throw error;
  }
  return data;
}

function validateMealPlanRequest(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    const error = new Error('A meal plan request is required');
    error.status = 400;
    error.code = 'INVALID_MEAL_PLAN';
    throw error;
  }
  const mealsPerDay = body.meals_per_day;
  const durationDays = body.duration_days ?? 7;
  const errors = [];
  if (![2, 3].includes(mealsPerDay)) errors.push('meals_per_day must be 2 or 3');
  if (![7, 30].includes(durationDays)) errors.push('duration_days must be 7 or 30');
  const allocation = {};
  for (const field of ['calories', 'protein_g', 'carbs_g', 'fat_g']) {
    const shares = body.allocation?.[field];
    if (shares === undefined) continue;
    if (!Array.isArray(shares) || shares.length !== mealsPerDay || shares.some(value =>
      typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1)) {
      errors.push(`allocation.${field} must contain ${mealsPerDay} proportions from 0 to 1`);
    } else if (shares.reduce((sum, value) => sum + value, 0) <= 0) {
      errors.push(`allocation.${field} must have a positive total`);
    } else allocation[field] = shares;
  }
  const excludedMealIds = body.excluded_meal_ids ?? [];
  if (!Array.isArray(excludedMealIds) || excludedMealIds.length > 100 || excludedMealIds.some(id =>
    typeof id !== 'string' || !/^[1-9]\d*$/.test(id))) errors.push('excluded_meal_ids must be an array of meal ids');
  if (errors.length) {
    const error = new Error(errors[0]);
    error.status = 400;
    error.code = 'INVALID_MEAL_PLAN';
    error.errors = errors;
    throw error;
  }
  return {
    meals_per_day: mealsPerDay,
    duration_days: durationDays,
    allocation,
    excluded_meal_ids: excludedMealIds
  };
}

module.exports = { validateProfile, validateMealPlanRequest };
