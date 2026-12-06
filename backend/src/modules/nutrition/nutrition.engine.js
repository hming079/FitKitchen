const ACTIVITY_FACTORS = {
    SEDENTARY: 1.2,
    LIGHT: 1.375,
    MODERATE: 1.55,
    ACTIVE: 1.725,
    VERY_ACTIVE: 1.9
};
const GOAL_CALORIE_ADJUSTMENTS = { FAT_LOSS: -300, MAINTENANCE: 0, MUSCLE_GAIN: 200 };
const MACRO_CALORIES = { protein_g: 4, carbs_g: 4, fat_g: 9 };
const DISTRIBUTION_FIELDS = ['calories', 'protein_g', 'carbs_g', 'fat_g'];

function round(value, places = 1) {
    const factor = 10 ** places;
    return Math.round((value + Number.EPSILON) * factor) / factor;
}

function calculate(profile) {
    const weight = Number(profile.weight_kg);
    const bmr = 10 * weight + 6.25 * Number(profile.height_cm) - 5 * profile.age +
        (profile.gender === 'MALE' ? 5 : -161);
    const tdee = bmr * ACTIVITY_FACTORS[profile.activity_level];
    const targetCalories = Math.max(1200, Math.round(tdee + GOAL_CALORIE_ADJUSTMENTS[profile.goal]));
    const proteinFactor = profile.goal === 'MAINTENANCE' ? 1.8 : 2;
    const proteinG = round(weight * proteinFactor);
    const fatG = round(weight * 0.8);
    const carbsG = Math.max(0, round((targetCalories - proteinG * 4 - fatG * 9) / 4));
    return {
        bmr: Math.round(bmr),
        tdee: Math.round(tdee),
        target_calories: targetCalories,
        macros: { protein_g: proteinG, carbs_g: carbsG, fat_g: fatG }
    };
}

function validateNutrition(meal) {
    const calories = Number(meal.calories);
    const macroCalories = Number(meal.protein_g) * 4 + Number(meal.carbs_g) * 4 + Number(meal.fat_g) * 9;
    const difference = Math.abs(calories - macroCalories);
    const tolerance = Math.max(50, calories * 0.1);
    const status = difference <= tolerance
        ? 'GOOD_MATCH'
        : difference <= Math.max(100, calories * 0.25)
            ? 'PARTIAL_MATCH'
            : 'NO_MATCH';
    return { status, calories_from_macros: round(macroCalories), difference: round(difference) };
}

function normalizeShares(shares, count) {
    const values = Array.isArray(shares) && shares.length === count
        ? shares.map(value => Number.isFinite(value) && value >= 0 ? value : 0)
        : Array(count).fill(1);
    const sum = values.reduce((total, value) => total + value, 0);
    return sum > 0 ? values.map(value => value / sum) : Array(count).fill(1 / count);
}

function allocationFor(count, allocation = {}) {
    return Object.fromEntries(DISTRIBUTION_FIELDS.map(field => [
        field,
        normalizeShares(allocation[field], count)
    ]));
}

function targetRange(count) {
    return count === 2 ? { low: 0.65, high: 0.75 } : { low: 0.85, high: 0.95 };
}

function allergyMatch(meal, allergies) {
    const text = String(meal.allergen_info || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('vi');
    return allergies.some(allergy => {
        const normalized = allergy.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('vi').trim();
        return normalized && text.includes(normalized);
    });
}

function goalPreference(mealGoal, goal) {
    if (!mealGoal || mealGoal === goal) return 0;
    const neighbors = {
        CUT: ['MAINTAIN'],
        MAINTAIN: ['CUT', 'BULK'],
        BULK: ['MAINTAIN']
    };
    return neighbors[goal]?.includes(mealGoal) ? 1 : 3;
}

function variantsFor(meal) {
    const base = {
        meal_id: String(meal.id),
        meal_name: meal.name,
        price: Number(meal.price),
        calories: Number(meal.calories),
        protein_g: Number(meal.protein_g),
        carbs_g: Number(meal.carbs_g),
        fat_g: Number(meal.fat_g),
        customizations: []
    };
    const options = (meal.customizations || []).filter(item => item.is_available !== false).slice(0, 3);
    const variants = [base];
    for (let mask = 1; mask < (1 << options.length); mask += 1) {
        const selected = options.filter((_, index) => mask & (1 << index));
        const variant = selected.reduce((result, option) => ({
            ...result,
            price: result.price + Number(option.price_adjustment || 0),
            calories: result.calories + Number(option.calories_adjustment || 0),
            protein_g: result.protein_g + Number(option.protein_g_adjustment || 0),
            carbs_g: result.carbs_g + Number(option.carbs_g_adjustment || 0),
            fat_g: result.fat_g + Number(option.fat_g_adjustment || 0),
            customizations: [...result.customizations, {
                option_id: String(option.id),
                name: option.name,
                quantity: 1,
                price_adjustment: Number(option.price_adjustment || 0),
                calories_adjustment: Number(option.calories_adjustment || 0),
                protein_g_adjustment: Number(option.protein_g_adjustment || 0),
                carbs_g_adjustment: Number(option.carbs_g_adjustment || 0),
                fat_g_adjustment: Number(option.fat_g_adjustment || 0)
            }]
        }), { ...base });
        if ([variant.price, variant.calories, variant.protein_g, variant.carbs_g, variant.fat_g].every(value => value >= 0) &&
            validateNutrition(variant).status !== 'NO_MATCH') {
            variants.push(variant);
        }
    }
    return variants.filter(variant => validateNutrition(variant).status !== 'NO_MATCH')
        .map(variant => ({ ...variant, nutrition_match: validateNutrition(variant).status }));
}

function recommendWeek(meals, targets, {
    mealsPerDay = 2,
    durationDays = 7,
    allocation = {},
    allergies = [],
    excludedMealIds = []
} = {}) {
    if (![2, 3].includes(mealsPerDay)) throw new RangeError('mealsPerDay must be 2 or 3');
    if (!Number.isInteger(durationDays) || durationDays < 1 || durationDays > 30) {
        throw new RangeError('durationDays must be between 1 and 30');
    }
    const shares = allocationFor(mealsPerDay, allocation);
    const { low, high } = targetRange(mealsPerDay);
    const idealRatio = (low + high) / 2;
    const targetFields = {
        calories: Number(targets.target_calories),
        protein_g: Number(targets.macros.protein_g),
        carbs_g: Number(targets.macros.carbs_g),
        fat_g: Number(targets.macros.fat_g)
    };
    const excluded = new Set(excludedMealIds.map(String));
    const candidates = meals
        .filter(meal => meal.is_available !== false && !excluded.has(String(meal.id)) && !allergyMatch(meal, allergies))
        .filter(meal => !['TOPPING', 'COMBO_7_DAYS'].includes(meal.meal_type))
        .map(meal => ({ meal, variants: variantsFor(meal) }))
        .filter(item => item.variants.length > 0)
        .sort((a, b) => goalPreference(a.meal.goal_type, targets.goal_type) - goalPreference(b.meal.goal_type, targets.goal_type))
        .slice(0, 24);

    if (candidates.length < mealsPerDay) {
        return {
            status: 'NO_MATCH',
            reason: 'Không đủ món còn bán, phù hợp dị ứng và đạt kiểm tra dinh dưỡng để ghép thực đơn.',
            days: [],
            allocation: shares
        };
    }

    const usage = new Map();
    const days = [];
    for (let dayIndex = 0; dayIndex < durationDays; dayIndex += 1) {
        let best = null;
        const choose = (slot, selected, usedToday) => {
            if (slot === mealsPerDay) {
                const totals = selected.reduce((sum, variant) => ({
                    calories: sum.calories + variant.calories,
                    protein_g: sum.protein_g + variant.protein_g,
                    carbs_g: sum.carbs_g + variant.carbs_g,
                    fat_g: sum.fat_g + variant.fat_g
                }), { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 });
                const totalCoverage = Object.fromEntries(Object.entries(totals).map(([field, value]) => [
                    field,
                    value / Math.max(targetFields[field], 1)
                ]));
                const outside = totalCoverage.calories < low
                    ? low - totalCoverage.calories
                    : totalCoverage.calories > high ? totalCoverage.calories - high : 0;
                const macroError = ['protein_g', 'carbs_g', 'fat_g'].reduce((sum, field) =>
                    sum + Math.abs(totalCoverage[field] - idealRatio) * 1000, 0);
                const repeatPenalty = selected.reduce((sum, variant) => sum + (usage.get(variant.meal_id) || 0) * 180, 0);
                const mealFitPenalty = selected.reduce((sum, variant) => sum + variant.score, 0);
                const score = outside * 2000 + Math.abs(totalCoverage.calories - idealRatio) * 1000 + macroError + mealFitPenalty + repeatPenalty;
                if (!best || score < best.score) best = { meals: selected, totals, coverage: totalCoverage, score };
                return;
            }
            for (const candidate of candidates) {
                const mealId = String(candidate.meal.id);
                if (usedToday.has(mealId)) continue;
                const rankedVariants = candidate.variants.map(variant => {
                    const slotError = DISTRIBUTION_FIELDS.reduce((sum, field) => {
                        const target = targetFields[field] * idealRatio * shares[field][slot];
                        return sum + Math.abs(variant[field] - target) / Math.max(target, 1) * 120;
                    }, 0);
                    const statusPenalty = variant.nutrition_match === 'PARTIAL_MATCH' ? 80 : 0;
                    const goalPenalty = goalPreference(candidate.meal.goal_type, targets.goal_type) * 45;
                    return { variant, score: slotError + statusPenalty + goalPenalty };
                }).sort((a, b) => a.score - b.score).slice(0, 3);
                for (const { variant, score } of rankedVariants) {
                    choose(slot + 1, [...selected, {
                        ...variant,
                        nutrition_match: variant.nutrition_match,
                        slot_number: slot + 1,
                        score
                    }], new Set([...usedToday, mealId]));
                }
            }
        };
        choose(0, [], new Set());
        if (!best) {
            return {
                status: 'NO_MATCH',
                reason: `Không tìm được tổ hợp phù hợp cho ngày ${dayIndex + 1}.`,
                days,
                allocation: shares
            };
        }
        for (const meal of best.meals) usage.set(meal.meal_id, (usage.get(meal.meal_id) || 0) + 1);
        const inRange = Object.values(best.coverage).every(value => value >= low && value <= high);
        days.push({
            day: dayIndex + 1,
            status: inRange ? 'GOOD_MATCH' : 'PARTIAL_MATCH',
            meals: best.meals,
            totals: Object.fromEntries(Object.entries(best.totals).map(([key, value]) => [key, round(value)])),
            coverage: Object.fromEntries(Object.entries(best.coverage).map(([key, value]) => [key, round(value * 100)])),
            reason: inRange
                ? `Đạt ${Math.round(best.coverage.calories * 100)}% chỉ tiêu năng lượng, ưu tiên món hợp mục tiêu và hạn chế lặp.`
                : `Tổ hợp tốt nhất hiện có đạt ${Math.round(best.coverage.calories * 100)}% chỉ tiêu năng lượng.`
        });
    }
    const status = days.every(day => day.status === 'GOOD_MATCH') ? 'GOOD_MATCH' : 'PARTIAL_MATCH';
    return { status, reason: null, days, allocation: shares, target_range: { low: low * 100, high: high * 100 } };
}

module.exports = { calculate, validateNutrition, normalizeShares, allocationFor, recommendWeek, targetRange };
