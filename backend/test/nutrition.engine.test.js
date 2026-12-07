const test = require('node:test');
const assert = require('node:assert/strict');
const {
    calculate,
    validateNutrition,
    allocationFor,
    recommendWeek
} = require('../src/modules/nutrition/nutrition.engine');

const profile = {
    gender: 'FEMALE', age: 30, height_cm: 165, weight_kg: 65,
    activity_level: 'MODERATE', goal: 'MAINTENANCE'
};
const targets = {
    target_calories: 2000,
    goal_type: 'MAINTAIN',
    macros: { protein_g: 130, carbs_g: 250, fat_g: 58 }
};
const meal = (id, calories, protein_g, carbs_g, fat_g, extras = {}) => ({
    id: String(id), name: `Món ${id}`, price: 50000, calories, protein_g, carbs_g, fat_g,
    goal_type: 'MAINTAIN', meal_type: 'SINGLE', is_available: true, ...extras
});

test('calculates TDEE and macros whose energy reconciles with the calorie target', () => {
    const result = calculate(profile);
    assert.equal(result.bmr, 1370);
    assert.equal(result.tdee, 2124);
    const macroCalories = result.macros.protein_g * 4 + result.macros.carbs_g * 4 + result.macros.fat_g * 9;
    assert.ok(Math.abs(macroCalories - result.target_calories) <= 2);
    assert.ok(calculate({ ...profile, goal: 'FAT_LOSS' }).target_calories < result.target_calories);
    assert.ok(calculate({ ...profile, goal: 'MUSCLE_GAIN' }).target_calories > result.target_calories);
});

test('normalizes independent meal allocations for each nutrition target', () => {
    const allocation = allocationFor(2, {
        calories: [0.4, 0.6], protein_g: [0.7, 0.3], carbs_g: [0.5, 0.5], fat_g: [1, 1]
    });
    assert.deepEqual(allocation.calories, [0.4, 0.6]);
    assert.deepEqual(allocation.protein_g, [0.7, 0.3]);
    assert.deepEqual(allocation.fat_g, [0.5, 0.5]);
});

test('classifies calorie and macro consistency', () => {
    assert.equal(validateNutrition(meal(1, 500, 35, 50, 13)).status, 'GOOD_MATCH');
    assert.equal(validateNutrition(meal(2, 550, 35, 50, 13)).status, 'PARTIAL_MATCH');
    assert.equal(validateNutrition(meal(3, 900, 35, 50, 13)).status, 'NO_MATCH');
});

test('optimizes a weekly menu, respects constraints and reduces weekly repeats', () => {
    const meals = [
        meal(1, 620, 40, 80, 13.3, { allergen_info: 'Đậu nành' }),
        meal(2, 630, 38, 75, 20),
        meal(3, 650, 42, 72, 18),
        meal(4, 590, 36, 80, 14),
        meal(5, 610, 40, 70, 17),
        meal(6, 600, 39, 75, 16),
        meal(7, 610, 41, 72, 16, { is_available: false })
    ];
    const plan = recommendWeek(meals, targets, {
        mealsPerDay: 2,
        durationDays: 3,
        allergies: ['đậu nành'],
        allocation: { calories: [0.4, 0.6] }
    });
    assert.equal(plan.days.length, 3);
    assert.equal(plan.days[0].meals.length, 2);
    assert.ok(plan.days.flatMap(day => day.meals).every(item => !['1', '7'].includes(item.meal_id)));
    const counts = new Map();
    for (const item of plan.days.flatMap(day => day.meals)) counts.set(item.meal_id, (counts.get(item.meal_id) || 0) + 1);
    assert.ok(counts.size > 2);
});

test('returns NO_MATCH when constraints leave too few suitable meals', () => {
    const plan = recommendWeek([
        meal(1, 600, 40, 75, 16, { allergen_info: 'Đậu nành' }),
        meal(2, 600, 40, 75, 16, { is_available: false })
    ], targets, { mealsPerDay: 2, allergies: ['đậu nành'] });
    assert.equal(plan.status, 'NO_MATCH');
    assert.equal(plan.days.length, 0);
});
