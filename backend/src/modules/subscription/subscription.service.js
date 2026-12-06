const pool = require('../../config/database');
const { MIN_LEAD_DAYS, MAX_LEAD_DAYS } = require('./subscription.validation');

// Start/end dates are kitchen calendar days, so "today" follows the kitchen's
// timezone rather than the database server's timezone.
const TODAY = "(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Ho_Chi_Minh')::date";
const KITCHEN_TODAY_NOW = "(clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date";
const OPEN_STATUSES = ['PENDING', 'ACTIVE'];
const STATUS_TRANSITIONS = { PENDING: ['ACTIVE', 'CANCELLED'], ACTIVE: ['CANCELLED'] };

function httpError(status, code, message) {
    return Object.assign(new Error(message), { status, code });
}

async function transaction(work) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const result = await work(client);
        await client.query('COMMIT');
        return result;
    } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
    } finally {
        client.release();
    }
}

function giftsJson(where, { withStatus = false } = {}) {
    return `COALESCE((
        SELECT json_agg(json_build_object(
            'id', g.id::text,
            'product_id', g.product_id::text,
            'product_name', pr.name,
            'gift_name', g.gift_name,
            'description', g.description,
            'quantity', g.quantity${withStatus ? ", 'status', g.status" : ''}
        ) ORDER BY g.id)
        FROM subscription_gifts g
        LEFT JOIN products pr ON pr.id = g.product_id
        WHERE ${where}
    ), '[]'::json) AS gifts`;
}

// Template gifts belong to a plan; gifts issued at checkout belong to a subscription.
const templateGifts = giftsJson('g.plan_id = p.id AND g.subscription_id IS NULL');
const issuedGifts = giftsJson('g.subscription_id = s.id', { withStatus: true });
const planColumns = 'p.id, p.name, p.description, p.duration_days, p.meals_per_day, p.price, p.is_active';
const phase = `CASE
    WHEN s.status = 'CANCELLED' THEN 'CANCELLED'
    WHEN s.status = 'PAUSED' THEN 'PAUSED'
    WHEN s.status = 'COMPLETED' THEN 'ENDED'
    WHEN s.status = 'PENDING' THEN 'PENDING'
    WHEN s.end_date < ${TODAY} THEN 'ENDED'
    WHEN s.start_date > ${TODAY} THEN 'UPCOMING'
    ELSE 'IN_PROGRESS'
END`;
const subscriptionColumns = `s.id, p.id AS plan_id, p.name AS plan_name, p.duration_days, p.meals_per_day,
    to_char(s.start_date, 'YYYY-MM-DD') AS start_date, to_char(s.end_date, 'YYYY-MM-DD') AS end_date,
    s.status,
    to_char(s.paused_from, 'YYYY-MM-DD') AS paused_from,
    to_char(s.resume_date, 'YYYY-MM-DD') AS resume_date,
    s.cancelled_at, s.cancel_reason,
    ${phase} AS phase, s.payment_method, s.payment_status, s.total_amount, s.created_at,
    a.recipient_name, a.phone AS address_phone, a.address_detail,
    (SELECT sd.delivery_time_slot FROM subscription_deliveries sd
     WHERE sd.subscription_id = s.id ORDER BY sd.delivery_date LIMIT 1) AS delivery_time_slot,
    COALESCE((
        SELECT json_agg(json_build_object(
            'slot_number', sdm.slot_number,
            'meal_id', m.id::text,
            'name', COALESCE(sdm.meal_name_snapshot, m.name),
            'unit_price', COALESCE(sdm.unit_price_snapshot, m.price),
            'calories', COALESCE(sdm.calories_snapshot, m.calories),
            'protein_g', COALESCE(sdm.protein_g_snapshot, m.protein_g),
            'carbs_g', COALESCE(sdm.carbs_g_snapshot, m.carbs_g),
            'fat_g', COALESCE(sdm.fat_g_snapshot, m.fat_g),
            'customizations', sdm.customizations_snapshot,
            'pending_swap', (
                SELECT json_build_object(
                    'replacement_meal_id', replacement.id::text,
                    'replacement_name', replacement.name
                )
                FROM meal_swap_requests swap
                JOIN meals replacement ON replacement.id = swap.replacement_meal_id
                WHERE swap.delivery_id = sd.id
                  AND swap.slot_number = sdm.slot_number
                  AND swap.status = 'PENDING'
                ORDER BY swap.id DESC
                LIMIT 1
            )
        ) ORDER BY sdm.slot_number)
        FROM subscription_deliveries sd
        JOIN subscription_delivery_meals sdm ON sdm.delivery_id = sd.id
        JOIN meals m ON m.id = sdm.meal_id
        WHERE sd.subscription_id = s.id AND sd.delivery_date = s.start_date
    ), '[]'::json) AS meals,
    ${issuedGifts}`;
const subscriptionFrom = `user_subscriptions s
    JOIN subscription_plans p ON p.id = s.plan_id
    JOIN users u ON u.id = s.user_id
    LEFT JOIN user_addresses a ON a.id = s.address_id`;
const adminSubscriptionColumns = `${subscriptionColumns}, s.user_id, u.full_name AS customer_name,
    u.email AS customer_email, u.phone AS customer_phone`;
const customerSubscriptionColumns = `${subscriptionColumns}, COALESCE((
    SELECT json_agg(json_build_object(
        'id', sd.id::text,
        'delivery_date', to_char(sd.delivery_date, 'YYYY-MM-DD'),
        'status', sd.status,
        'cutoff_at', sd.cutoff_at,
        'meal_count', (SELECT COUNT(*)::int FROM subscription_delivery_meals sdm WHERE sdm.delivery_id = sd.id)
    ) ORDER BY (sd.delivery_date >= ${TODAY}) DESC, sd.delivery_date, sd.id)
    FROM subscription_deliveries sd
    WHERE sd.subscription_id = s.id
      AND (sd.delivery_date >= ${TODAY} OR sd.status IN ('LOCKED', 'DELIVERED'))
), '[]'::json) AS deliveries`;

async function checkoutWindow(db = pool) {
    const { rows } = await db.query(
        `SELECT to_char(${TODAY} + $1::int, 'YYYY-MM-DD') AS earliest_start_date,
                to_char(${TODAY} + $2::int, 'YYYY-MM-DD') AS latest_start_date`,
        [MIN_LEAD_DAYS, MAX_LEAD_DAYS]
    );
    return rows[0];
}

async function listPublicPlans() {
    const [plans, window] = await Promise.all([
        pool.query(`SELECT ${planColumns}, ${templateGifts} FROM subscription_plans p
            WHERE p.is_active = TRUE AND p.duration_days IN (7, 30)
              AND p.name NOT ILIKE 'Admin demo%'
            ORDER BY p.duration_days, p.price, p.id`),
        checkoutWindow()
    ]);
    return { data: plans.rows, checkout_window: window };
}

async function findPublicPlan(id) {
    const { rows } = await pool.query(`SELECT ${planColumns}, ${templateGifts} FROM subscription_plans p
        WHERE p.id = $1 AND p.is_active = TRUE AND p.duration_days IN (7, 30)
          AND p.name NOT ILIKE 'Admin demo%'`, [id]);
    if (!rows[0]) throw httpError(404, 'PLAN_NOT_FOUND', 'This plan is not available');
    return { data: rows[0], checkout_window: await checkoutWindow() };
}

async function findSubscription(id, db = pool, columns = subscriptionColumns) {
    const { rows } = await db.query(`SELECT ${columns} FROM ${subscriptionFrom} WHERE s.id = $1`, [id]);
    return rows[0];
}

async function listCustomerSubscriptions(userId) {
    const { rows } = await pool.query(`SELECT ${customerSubscriptionColumns} FROM ${subscriptionFrom}
        WHERE s.user_id = $1 ORDER BY s.start_date DESC, s.id DESC LIMIT 100`, [userId]);
    return rows;
}

async function listCustomerDeliveries(userId, subscriptionId) {
    const subscription = await pool.query(
        'SELECT id FROM user_subscriptions WHERE id = $1 AND user_id = $2',
        [subscriptionId, userId]
    );
    if (!subscription.rows[0]) {
        throw httpError(404, 'SUBSCRIPTION_NOT_FOUND', 'Subscription not found');
    }

    const { rows } = await pool.query(
        `SELECT sd.id::text AS id, to_char(sd.delivery_date, 'YYYY-MM-DD') AS delivery_date,
                sd.delivery_time_slot, sd.status, sd.cutoff_at,
                (SELECT COUNT(*)::int FROM subscription_delivery_meals sdm_count
                 WHERE sdm_count.delivery_id = sd.id) AS meal_count,
                COALESCE((
                    SELECT json_agg(json_build_object(
                        'slot_number', sdm.slot_number,
                        'meal_id', m.id::text,
                        'name', COALESCE(sdm.meal_name_snapshot, m.name),
                        'unit_price', COALESCE(sdm.unit_price_snapshot, m.price),
                        'calories', COALESCE(sdm.calories_snapshot, m.calories),
                        'protein_g', COALESCE(sdm.protein_g_snapshot, m.protein_g),
                        'carbs_g', COALESCE(sdm.carbs_g_snapshot, m.carbs_g),
                        'fat_g', COALESCE(sdm.fat_g_snapshot, m.fat_g),
                        'customizations', sdm.customizations_snapshot,
                        'pending_swap', (
                            SELECT json_build_object(
                                'replacement_meal_id', replacement.id::text,
                                'replacement_name', replacement.name
                            )
                            FROM meal_swap_requests swap
                            JOIN meals replacement ON replacement.id = swap.replacement_meal_id
                            WHERE swap.delivery_id = sd.id
                              AND swap.slot_number = sdm.slot_number
                              AND swap.status = 'PENDING'
                            ORDER BY swap.id DESC
                            LIMIT 1
                        )
                    ) ORDER BY sdm.slot_number)
                    FROM subscription_delivery_meals sdm
                    JOIN meals m ON m.id = sdm.meal_id
                    WHERE sdm.delivery_id = sd.id
                ), '[]'::json) AS meals
         FROM subscription_deliveries sd
         JOIN user_subscriptions s ON s.id = sd.subscription_id
         WHERE s.id = $1 AND s.user_id = $2
           AND (sd.delivery_date >= ${TODAY} OR sd.status IN ('LOCKED', 'DELIVERED'))
         ORDER BY (sd.delivery_date >= ${TODAY}) DESC, sd.delivery_date, sd.id
         LIMIT 100`,
        [subscriptionId, userId]
    );
    return rows;
}

const CHANGEABLE_DELIVERY = `(status IN ('SCHEDULED', 'PAUSED') AND delivery_date >= ${KITCHEN_TODAY_NOW}
    AND (cutoff_at IS NULL OR cutoff_at > clock_timestamp()))`;

function shiftCalendarDate(value, days) {
    const date = new Date(`${value}T00:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
}

async function customerSubscriptionAction(userId, subscriptionId, action, input = {}) {
    if (!['pause', 'resume', 'cancel'].includes(action)) {
        throw httpError(400, 'INVALID_SUBSCRIPTION_ACTION', 'Unsupported subscription action');
    }
    return transaction(async client => {
        const subscription = (await client.query(
            `SELECT id, status, start_date, resume_date FROM user_subscriptions
             WHERE id = $1 AND user_id = $2 FOR UPDATE`, [subscriptionId, userId]
        )).rows[0];
        if (!subscription) throw httpError(404, 'SUBSCRIPTION_NOT_FOUND', 'Subscription not found');

        const { rows: [calendar] } = await client.query(`SELECT ${KITCHEN_TODAY_NOW}::text AS today`);
        if (input.resume_date && input.resume_date < calendar.today) {
            throw httpError(400, 'INVALID_RESUME_DATE', 'resume_date must be today or a future kitchen date');
        }
        const deliveries = (await client.query(
            `SELECT sd.id, sd.delivery_date::text AS delivery_date, sd.status, sd.cutoff_at,
                    (sd.delivery_date >= ${KITCHEN_TODAY_NOW}) AS date_open,
                    (sd.cutoff_at IS NULL OR sd.cutoff_at > clock_timestamp()) AS cutoff_open,
                    (SELECT COUNT(*)::int FROM subscription_delivery_meals sdm
                     WHERE sdm.delivery_id = sd.id) AS meal_count
             FROM subscription_deliveries sd
             WHERE sd.subscription_id = $1
             ORDER BY sd.delivery_date, sd.id FOR UPDATE`, [subscriptionId]
        )).rows;
        const eligible = deliveries.filter(row =>
            row.date_open && row.cutoff_open && ['SCHEDULED', 'PAUSED'].includes(row.status)
        );
        const held = deliveries.filter(row => ['LOCKED', 'DELIVERED'].includes(row.status));
        const summary = {
            changed_days: 0,
            changed_meals: 0,
            held_days: held.length,
            held_meals: held.reduce((total, row) => total + Number(row.meal_count), 0),
            effective_date: null
        };

        if (action === 'pause') {
            if (!['ACTIVE', 'PENDING'].includes(subscription.status)) {
                throw httpError(409, 'SUBSCRIPTION_STATE_CONFLICT', 'Only an active subscription can be paused');
            }
            const toPause = eligible.filter(row => row.status === 'SCHEDULED');
            if (!toPause.length) throw httpError(409, 'KITCHEN_CUTOFF_CONFLICT', 'No upcoming deliveries remain before the kitchen cutoff');
            const ids = toPause.map(row => row.id);
            const { rows: pausedRows } = await client.query(
                `UPDATE subscription_deliveries SET status = 'PAUSED'
                 WHERE id = ANY($1::bigint[]) AND ${CHANGEABLE_DELIVERY} RETURNING id`, [ids]
            );
            const pausedIds = new Set(pausedRows.map(row => String(row.id)));
            const actuallyPaused = toPause.filter(row => pausedIds.has(String(row.id)));
            if (!actuallyPaused.length) throw httpError(409, 'KITCHEN_CUTOFF_CONFLICT', 'Kitchen cutoff passed before the pause could be applied');
            const resumeDate = input.resume_date;
            await client.query(
                `UPDATE user_subscriptions SET status = 'PAUSED', paused_from = ${TODAY},
                    resume_date = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
                [subscriptionId, resumeDate]
            );
            summary.changed_days = actuallyPaused.length;
            summary.changed_meals = actuallyPaused.reduce((total, row) => total + Number(row.meal_count), 0);
            summary.effective_date = actuallyPaused[0].delivery_date;
        } else if (action === 'resume') {
            if (subscription.status !== 'PAUSED') throw httpError(409, 'SUBSCRIPTION_STATE_CONFLICT', 'This subscription is not paused');
            const toResume = eligible.filter(row => row.status === 'PAUSED');
            if (!toResume.length) throw httpError(409, 'KITCHEN_CUTOFF_CONFLICT', 'No paused deliveries can be resumed before the kitchen cutoff');

            const resumableIds = new Set(toResume.map(row => String(row.id)));
            const occupied = new Set(deliveries
                .filter(row => !resumableIds.has(String(row.id)))
                .map(row => row.delivery_date));
            const requestedStart = input.resume_date || subscription.resume_date || calendar.today;
            let candidate = requestedStart < calendar.today ? calendar.today : requestedStart;
            for (const row of toResume) {
                let keepsCutoffOpen = !row.cutoff_at || (await client.query(
                    `SELECT (cutoff_at + (($2::date - delivery_date) * INTERVAL '1 day')) > clock_timestamp() AS is_open
                     FROM subscription_deliveries WHERE id = $1`,
                    [row.id, candidate]
                )).rows[0].is_open;
                while (occupied.has(candidate) || !keepsCutoffOpen) {
                    candidate = shiftCalendarDate(candidate, 1);
                    if (row.cutoff_at) {
                        keepsCutoffOpen = (await client.query(
                            `SELECT (cutoff_at + (($2::date - delivery_date) * INTERVAL '1 day')) > clock_timestamp() AS is_open
                             FROM subscription_deliveries WHERE id = $1`,
                            [row.id, candidate]
                        )).rows[0].is_open;
                    }
                }
                row.new_date = candidate;
                occupied.add(candidate);
                candidate = shiftCalendarDate(candidate, 1);
            }
            const maxDate = deliveries.reduce((max, row) => row.delivery_date > max ? row.delivery_date : max, toResume[0].delivery_date);
            for (let index = 0; index < toResume.length; index += 1) {
                const row = toResume[index];
                await client.query(
                    `UPDATE subscription_deliveries SET delivery_date = $2::date
                     WHERE id = $1`, [row.id, shiftCalendarDate(maxDate, index + 2)]
                );
            }
            for (const row of toResume) {
                const delta = Math.round((new Date(`${row.new_date}T00:00:00Z`) - new Date(`${row.delivery_date}T00:00:00Z`)) / 86400000);
                await client.query(
                    `UPDATE subscription_deliveries SET delivery_date = $2::date,
                        cutoff_at = CASE WHEN cutoff_at IS NULL THEN NULL ELSE cutoff_at + ($3::int * INTERVAL '1 day') END,
                        status = 'SCHEDULED'
                     WHERE id = $1`, [row.id, row.new_date, delta]
                );
            }
            await client.query(
                `UPDATE user_subscriptions SET status = 'ACTIVE', paused_from = NULL,
                    resume_date = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = $1`, [subscriptionId]
            );
            summary.changed_days = toResume.length;
            summary.changed_meals = toResume.reduce((total, row) => total + Number(row.meal_count), 0);
            summary.effective_date = toResume[0].new_date;
        } else {
            if (!['ACTIVE', 'PAUSED', 'PENDING'].includes(subscription.status)) {
                throw httpError(409, 'SUBSCRIPTION_STATE_CONFLICT', 'This subscription cannot be cancelled');
            }
            const toCancel = eligible;
            if (!toCancel.length) throw httpError(409, 'KITCHEN_CUTOFF_CONFLICT', 'No upcoming deliveries remain before the kitchen cutoff');
            const ids = toCancel.map(row => row.id);
            const { rows: cancelledRows } = await client.query(
                `UPDATE subscription_deliveries SET status = 'CANCELLED'
                 WHERE id = ANY($1::bigint[]) AND ${CHANGEABLE_DELIVERY} RETURNING id`, [ids]
            );
            const cancelledIds = new Set(cancelledRows.map(row => String(row.id)));
            const actuallyCancelled = toCancel.filter(row => cancelledIds.has(String(row.id)));
            if (!actuallyCancelled.length) throw httpError(409, 'KITCHEN_CUTOFF_CONFLICT', 'Kitchen cutoff passed before cancellation could be applied');
            await client.query(
                `UPDATE user_subscriptions SET status = 'CANCELLED', cancelled_at = CURRENT_TIMESTAMP,
                    cancel_reason = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
                [subscriptionId, input.cancel_reason]
            );
            summary.changed_days = actuallyCancelled.length;
            summary.changed_meals = actuallyCancelled.reduce((total, row) => total + Number(row.meal_count), 0);
            summary.effective_date = actuallyCancelled[0].delivery_date;
        }

        return { action, ...summary };
    });
}

async function requestMealSwap(userId, subscriptionId, deliveryId, {
    slot_number, replacement_meal_id, reason
}) {
    return transaction(async client => {
        const subscription = (await client.query(
            `SELECT id FROM user_subscriptions
             WHERE id = $1 AND user_id = $2 AND status = ANY($3::text[])
             FOR UPDATE`, [subscriptionId, userId, OPEN_STATUSES]
        )).rows[0];
        if (!subscription) throw httpError(404, 'SUBSCRIPTION_NOT_FOUND', 'Subscription not found');

        const delivery = (await client.query(
            `SELECT sd.id, sd.delivery_date
             FROM subscription_deliveries sd
             WHERE sd.id = $1 AND sd.subscription_id = $2
               AND sd.delivery_date >= ${KITCHEN_TODAY_NOW} AND sd.status = 'SCHEDULED'
               AND (sd.cutoff_at IS NULL OR sd.cutoff_at > clock_timestamp())
             FOR UPDATE`,
            [deliveryId, subscriptionId]
        )).rows[0];
        if (!delivery) {
            throw httpError(404, 'DELIVERY_NOT_AVAILABLE', 'This delivery is not available for changes');
        }

        const current = (await client.query(
            `SELECT sdm.meal_id, m.name
             FROM subscription_delivery_meals sdm
             JOIN meals m ON m.id = sdm.meal_id
             WHERE sdm.delivery_id = $1 AND sdm.slot_number = $2
             FOR UPDATE OF sdm`,
            [deliveryId, slot_number]
        )).rows[0];
        if (!current) {
            throw httpError(404, 'MEAL_SLOT_NOT_FOUND', 'This meal slot does not exist');
        }
        if (String(current.meal_id) === replacement_meal_id) {
            throw httpError(400, 'SAME_MEAL', 'Choose a different replacement meal');
        }

        const replacement = (await client.query(
            'SELECT id, name FROM meals WHERE id = $1 AND is_available = TRUE FOR SHARE',
            [replacement_meal_id]
        )).rows[0];
        if (!replacement) {
            throw httpError(409, 'MEAL_UNAVAILABLE', 'The replacement meal is no longer available');
        }

        const pending = await client.query(
            `SELECT id FROM meal_swap_requests
             WHERE delivery_id = $1 AND slot_number = $2 AND status = 'PENDING'`,
            [deliveryId, slot_number]
        );
        if (pending.rowCount) {
            throw httpError(409, 'SWAP_ALREADY_PENDING', 'A meal swap is already pending for this slot');
        }

        const { rows } = await client.query(
            `INSERT INTO meal_swap_requests
                (subscription_id, delivery_id, original_meal_id, replacement_meal_id, slot_number, reason, status)
             VALUES ($1, $2, $3, $4, $5, $6, 'PENDING')
             RETURNING id::text AS id`,
            [subscriptionId, deliveryId, current.meal_id, replacement.id, slot_number, reason]
        );
        return {
            ...rows[0],
            delivery_date: delivery.delivery_date,
            slot_number,
            status: 'PENDING',
            original_meal_name: current.name,
            replacement_meal_name: replacement.name
        };
    });
}

function displayDate(value) {
    const [year, month, day] = value.split('-');
    return `${day}/${month}/${year}`;
}

async function checkout(userId, {
    plan_id, address_id, start_date, payment_method, meal_ids = [], day_meals,
    day_meal_options = [], delivery_time_slot = null
}) {
    return transaction(async client => {
        // Serialize checkouts per customer so two requests cannot both pass the overlap check.
        await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [userId]);
        const plan = (await client.query(
            "SELECT id, name, duration_days, meals_per_day, price FROM subscription_plans WHERE id = $1 AND is_active = TRUE AND duration_days IN (7, 30) AND name NOT ILIKE 'Admin demo%' FOR SHARE",
            [plan_id]
        )).rows[0];
        if (!plan) throw httpError(404, 'PLAN_NOT_FOUND', 'This plan is no longer available');

        if (day_meals && day_meals.length !== plan.duration_days) {
            throw httpError(400, 'INVALID_MEAL_SELECTION', `Choose meals for all ${plan.duration_days} days`);
        }
        const schedule = day_meals ?? (meal_ids.length ? Array.from({ length: plan.duration_days }, () => meal_ids) : []);
        if (schedule.some(day => day.length !== plan.meals_per_day)) {
            throw httpError(400, 'INVALID_MEAL_SELECTION',
                `Choose exactly ${plan.meals_per_day} meals for each day`);
        }
        const allMealIds = schedule.flat();
        const scheduleOptions = schedule.map((day, dayIndex) => day.map((_, slotIndex) =>
            day_meal_options[dayIndex]?.[slotIndex] || []));
        const optionIds = [...new Set(scheduleOptions.flat(2))];
        let optionsById = new Map();
        if (optionIds.length) {
            const { rows: optionRows } = await client.query(
                `SELECT id::text, meal_id::text, name, price_adjustment, calories_adjustment,
                        protein_g_adjustment, carbs_g_adjustment, fat_g_adjustment
                   FROM meal_customization_options
                  WHERE id = ANY($1::bigint[]) AND is_available = TRUE FOR SHARE`,
                [optionIds]
            );
            optionsById = new Map(optionRows.map(option => [option.id, {
                ...option,
                price_adjustment: Number(option.price_adjustment),
                calories_adjustment: Number(option.calories_adjustment),
                protein_g_adjustment: Number(option.protein_g_adjustment),
                carbs_g_adjustment: Number(option.carbs_g_adjustment),
                fat_g_adjustment: Number(option.fat_g_adjustment)
            }]));
            if (optionsById.size !== optionIds.length) {
                throw httpError(409, 'MEAL_CUSTOMIZATION_UNAVAILABLE', 'A meal customization is no longer available');
            }
        }
        let selectedMealsById = new Map();
        if (allMealIds.length) {
            const selectedMeals = await client.query(
                `SELECT id::text, name, price, calories, protein_g, carbs_g, fat_g
                   FROM meals WHERE is_available = TRUE AND id = ANY($1::bigint[]) FOR SHARE`,
                [Array.from(new Set(allMealIds))]
            );
            if (selectedMeals.rowCount !== new Set(allMealIds).size) {
                throw httpError(409, 'MEAL_UNAVAILABLE', 'One or more selected meals are no longer available');
            }
            selectedMealsById = new Map(selectedMeals.rows.map(meal => [meal.id, meal]));
        }
        const snapshots = schedule.map((day, dayIndex) => day.map((mealId, slotIndex) => {
            const meal = selectedMealsById.get(mealId);
            const customizations = scheduleOptions[dayIndex][slotIndex].map(optionId => {
                const option = optionsById.get(optionId);
                if (!option || option.meal_id !== mealId) {
                    throw httpError(400, 'INVALID_MEAL_CUSTOMIZATION', 'A customization does not belong to its selected meal');
                }
                return option;
            });
            const totals = customizations.reduce((sum, option) => ({
                price: sum.price + option.price_adjustment,
                calories: sum.calories + option.calories_adjustment,
                protein_g: sum.protein_g + option.protein_g_adjustment,
                carbs_g: sum.carbs_g + option.carbs_g_adjustment,
                fat_g: sum.fat_g + option.fat_g_adjustment
            }), { price: 0, calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 });
            return {
                meal_id: mealId,
                meal_name_snapshot: meal.name,
                unit_price_snapshot: Math.max(0, Number(meal.price) + totals.price),
                calories_snapshot: Math.max(0, Number(meal.calories) + totals.calories),
                protein_g_snapshot: Math.max(0, Number(meal.protein_g) + totals.protein_g),
                carbs_g_snapshot: Math.max(0, Number(meal.carbs_g) + totals.carbs_g),
                fat_g_snapshot: Math.max(0, Number(meal.fat_g) + totals.fat_g),
                customizations_snapshot: customizations.map(option => ({
                    option_id: option.id,
                    name: option.name,
                    price_adjustment: option.price_adjustment,
                    calories_adjustment: option.calories_adjustment,
                    protein_g_adjustment: option.protein_g_adjustment,
                    carbs_g_adjustment: option.carbs_g_adjustment,
                    fat_g_adjustment: option.fat_g_adjustment
                })),
                option_price_adjustment: totals.price
            };
        }));
        const subscriptionTotal = Number(plan.price) + snapshots.flat(2).reduce(
            (sum, snapshot) => sum + snapshot.option_price_adjustment, 0);
        if (!Number.isFinite(subscriptionTotal) || subscriptionTotal < 0) {
            throw httpError(400, 'INVALID_MEAL_CUSTOMIZATION', 'Meal customizations cannot make the package total negative');
        }

        const address = await client.query('SELECT id FROM user_addresses WHERE id = $1 AND user_id = $2', [address_id, userId]);
        if (!address.rows[0]) throw httpError(400, 'ADDRESS_NOT_FOUND', 'Choose one of your saved delivery addresses');

        const dates = (await client.query(
            `SELECT to_char($1::date + ($2::int - 1), 'YYYY-MM-DD') AS end_date,
                    to_char(${TODAY} + $3::int, 'YYYY-MM-DD') AS earliest,
                    to_char(${TODAY} + $4::int, 'YYYY-MM-DD') AS latest,
                    $1::date < ${TODAY} + $3::int AS too_early,
                    $1::date > ${TODAY} + $4::int AS too_late`,
            [start_date, plan.duration_days, MIN_LEAD_DAYS, MAX_LEAD_DAYS]
        )).rows[0];
        if (dates.too_early || dates.too_late) {
            throw httpError(400, 'INVALID_START_DATE',
                `Choose a start date between ${displayDate(dates.earliest)} and ${displayDate(dates.latest)}`);
        }

        const overlap = (await client.query(
            `SELECT p.name, to_char(s.start_date, 'YYYY-MM-DD') AS start_date, to_char(s.end_date, 'YYYY-MM-DD') AS end_date
             FROM user_subscriptions s JOIN subscription_plans p ON p.id = s.plan_id
             WHERE s.user_id = $1 AND s.status = ANY($2::text[])
               AND s.start_date <= $4::date AND s.end_date >= $3::date
             ORDER BY s.start_date LIMIT 1`,
            [userId, OPEN_STATUSES, start_date, dates.end_date]
        )).rows[0];
        if (overlap) {
            throw httpError(409, 'SUBSCRIPTION_OVERLAP',
                `Your plan “${overlap.name}” already covers ${displayDate(overlap.start_date)}–${displayDate(overlap.end_date)}. ` +
                'Choose a start date after it ends.');
        }

        // Package and customization prices are snapshots; later edits do not change this subscription.
        const created = await client.query(
            `INSERT INTO user_subscriptions
                (user_id, plan_id, address_id, start_date, end_date, status, payment_method, payment_status, auto_renew, total_amount)
             VALUES ($1, $2, $3, $4::date, $5::date, 'PENDING', $6, 'PENDING', FALSE, $7)
             RETURNING id`,
            [userId, plan.id, address_id, start_date, dates.end_date, payment_method, subscriptionTotal]
        );
        const subscriptionId = created.rows[0].id;
        await client.query(
            `INSERT INTO subscription_deliveries
                (subscription_id, address_id, delivery_date, delivery_time_slot, status)
             SELECT $1, $2, $3::date + days.day_offset, $4, 'SCHEDULED'
             FROM generate_series(0, $5::int - 1) AS days(day_offset)
             RETURNING id`,
            [subscriptionId, address_id, start_date, delivery_time_slot, plan.duration_days]
        );
        if (schedule.length) {
            await client.query(
                `INSERT INTO subscription_delivery_meals
                    (delivery_id, slot_number, meal_id, meal_name_snapshot, unit_price_snapshot,
                     calories_snapshot, protein_g_snapshot, carbs_g_snapshot, fat_g_snapshot, customizations_snapshot)
                 SELECT delivery.id, selected.slot_number, selected.meal_id, selected.meal_name,
                        selected.unit_price, selected.calories, selected.protein_g, selected.carbs_g,
                        selected.fat_g, selected.customizations::jsonb
                 FROM subscription_deliveries delivery
                 JOIN unnest($2::int[], $3::int[], $4::bigint[], $5::text[], $6::numeric[], $7::numeric[],
                             $8::numeric[], $9::numeric[], $10::numeric[], $11::text[])
                      AS selected(day_number, slot_number, meal_id, meal_name, unit_price, calories,
                                  protein_g, carbs_g, fat_g, customizations)
                   ON delivery.delivery_date = $12::date + (selected.day_number - 1)
                 WHERE delivery.subscription_id = $1`,
                [
                    subscriptionId,
                    snapshots.flatMap((day, dayIndex) => day.map(() => dayIndex + 1)),
                    snapshots.flatMap(day => day.map((_, index) => index + 1)),
                    snapshots.flatMap(day => day.map(snapshot => snapshot.meal_id)),
                    snapshots.flatMap(day => day.map(snapshot => snapshot.meal_name_snapshot)),
                    snapshots.flatMap(day => day.map(snapshot => snapshot.unit_price_snapshot)),
                    snapshots.flatMap(day => day.map(snapshot => snapshot.calories_snapshot)),
                    snapshots.flatMap(day => day.map(snapshot => snapshot.protein_g_snapshot)),
                    snapshots.flatMap(day => day.map(snapshot => snapshot.carbs_g_snapshot)),
                    snapshots.flatMap(day => day.map(snapshot => snapshot.fat_g_snapshot)),
                    snapshots.flatMap(day => day.map(snapshot => JSON.stringify(snapshot.customizations_snapshot))),
                    start_date
                ]
            );
        }
        await client.query(
            `INSERT INTO subscription_gifts (subscription_id, product_id, gift_name, description, quantity, status)
             SELECT $1, product_id, gift_name, description, quantity, 'PENDING'
             FROM subscription_gifts WHERE plan_id = $2 AND subscription_id IS NULL ORDER BY id`,
            [subscriptionId, plan.id]
        );
        return findSubscription(subscriptionId, client);
    });
}

const adminPlanColumns = `${planColumns}, ${templateGifts},
    (SELECT COUNT(*)::int FROM user_subscriptions s WHERE s.plan_id = p.id
        AND s.status = 'ACTIVE' AND ${TODAY} BETWEEN s.start_date AND s.end_date) AS in_progress_count,
    (SELECT COUNT(*)::int FROM user_subscriptions s WHERE s.plan_id = p.id AND s.status = 'PENDING') AS pending_count`;

async function listAdminPlans() {
    const { rows } = await pool.query(`SELECT ${adminPlanColumns} FROM subscription_plans p
        ORDER BY p.is_active DESC NULLS LAST, p.duration_days, p.id LIMIT 200`);
    return rows;
}

async function findAdminPlan(id, db = pool) {
    const { rows } = await db.query(`SELECT ${adminPlanColumns} FROM subscription_plans p WHERE p.id = $1`, [id]);
    return rows[0];
}

async function assertProductsExist(db, gifts) {
    const ids = [...new Set(gifts.map(gift => gift.product_id).filter(Boolean))];
    if (!ids.length) return;
    const { rows } = await db.query('SELECT id FROM products WHERE id = ANY($1::bigint[])', [ids]);
    if (rows.length !== ids.length) throw httpError(400, 'VALIDATION_ERROR', 'A linked gift product no longer exists');
}

async function replaceTemplateGifts(db, planId, gifts) {
    await assertProductsExist(db, gifts);
    await db.query('DELETE FROM subscription_gifts WHERE plan_id = $1 AND subscription_id IS NULL', [planId]);
    for (const gift of gifts) {
        await db.query(
            `INSERT INTO subscription_gifts (plan_id, product_id, gift_name, description, quantity, status)
             VALUES ($1, $2, $3, $4, $5, 'PENDING')`,
            [planId, gift.product_id, gift.gift_name, gift.description, gift.quantity]
        );
    }
}

async function createPlan({ gifts, ...plan }) {
    return transaction(async client => {
        const { rows } = await client.query(
            `INSERT INTO subscription_plans (name, description, duration_days, meals_per_day, price, is_active)
             VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
            [plan.name, plan.description ?? null, plan.duration_days, plan.meals_per_day, plan.price, plan.is_active]
        );
        await replaceTemplateGifts(client, rows[0].id, gifts);
        return findAdminPlan(rows[0].id, client);
    });
}

async function updatePlan(id, { gifts, ...fields }) {
    return transaction(async client => {
        const existing = await client.query('SELECT id FROM subscription_plans WHERE id = $1 FOR UPDATE', [id]);
        if (!existing.rows[0]) throw httpError(404, 'PLAN_NOT_FOUND', 'Plan not found');
        const entries = Object.entries(fields);
        if (entries.length) {
            // Column names come from the validator's fixed allow-list.
            const assignments = entries.map(([column], index) => `${column} = $${index + 2}`);
            await client.query(
                `UPDATE subscription_plans SET ${assignments.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
                [id, ...entries.map(([, value]) => value)]
            );
        }
        if (gifts !== undefined) await replaceTemplateGifts(client, id, gifts);
        return findAdminPlan(id, client);
    });
}

function escapeLike(value) {
    return value.replace(/[\\%_]/g, '\\$&');
}

const viewConditions = {
    all: 'TRUE',
    in_progress: `s.status = 'ACTIVE' AND ${TODAY} BETWEEN s.start_date AND s.end_date`,
    upcoming: `s.status = 'ACTIVE' AND s.start_date > ${TODAY}`,
    pending: "s.status = 'PENDING'",
    ended: `s.status = 'ACTIVE' AND s.end_date < ${TODAY}`,
    cancelled: "s.status = 'CANCELLED'"
};

async function listAdminSubscriptions({ search, view, plan_id, page, page_size }) {
    const where = `${viewConditions[view]}
        AND ($1 = '' OR u.full_name ILIKE $2 OR u.email ILIKE $2 OR u.phone ILIKE $2)
        AND ($3::bigint IS NULL OR s.plan_id = $3::bigint)`;
    const params = [search, `%${escapeLike(search)}%`, plan_id];
    const client = await pool.connect();
    try {
        await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const count = await client.query(`SELECT COUNT(*)::int AS total FROM ${subscriptionFrom} WHERE ${where}`, params);
        const result = await client.query(
            `SELECT ${adminSubscriptionColumns} FROM ${subscriptionFrom} WHERE ${where}
             ORDER BY s.created_at DESC, s.id DESC LIMIT $4 OFFSET $5`,
            [...params, page_size, (page - 1) * page_size]
        );
        await client.query('COMMIT');
        return { data: result.rows, pagination: { page, page_size, total: count.rows[0].total } };
    } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
    } finally {
        client.release();
    }
}

async function updateSubscription(id, { status, payment_status }) {
    return transaction(async client => {
        const current = (await client.query(
            `SELECT id, status, payment_status, end_date < ${TODAY} AS ended
             FROM user_subscriptions WHERE id = $1 FOR UPDATE`,
            [id]
        )).rows[0];
        if (!current) throw httpError(404, 'SUBSCRIPTION_NOT_FOUND', 'Subscription not found');

        const nextStatus = status && status !== current.status ? status : null;
        if (nextStatus) {
            if (!STATUS_TRANSITIONS[current.status]?.includes(nextStatus)) {
                throw httpError(409, 'INVALID_TRANSITION', `A ${String(current.status).toLowerCase()} subscription cannot become ${nextStatus.toLowerCase()}`);
            }
            if (nextStatus === 'ACTIVE' && current.ended) {
                throw httpError(409, 'SUBSCRIPTION_ENDED', 'This subscription’s dates have already passed. Cancel it instead.');
            }
        }
        const nextPayment = payment_status && payment_status !== current.payment_status ? payment_status : null;
        if (nextPayment) {
            if (current.status === 'CANCELLED' || nextStatus === 'CANCELLED') {
                throw httpError(409, 'INVALID_TRANSITION', 'Payment cannot be recorded for a cancelled subscription');
            }
            if (current.payment_status !== 'PENDING') {
                throw httpError(409, 'INVALID_TRANSITION', 'Only unpaid subscriptions can be marked as paid');
            }
        }

        if (nextStatus || nextPayment) {
            await client.query(
                `UPDATE user_subscriptions
                 SET status = COALESCE($2, status), payment_status = COALESCE($3, payment_status), updated_at = CURRENT_TIMESTAMP
                 WHERE id = $1`,
                [id, nextStatus, nextPayment]
            );
        }
        if (nextStatus === 'CANCELLED') {
            await client.query(
                "UPDATE subscription_gifts SET status = 'CANCELLED' WHERE subscription_id = $1 AND status = 'PENDING'",
                [id]
            );
        }
        return {
            data: await findSubscription(id, client, adminSubscriptionColumns),
            changed: Boolean(nextStatus || nextPayment)
        };
    });
}

module.exports = {
    checkoutWindow,
    listPublicPlans,
    findPublicPlan,
    listCustomerSubscriptions,
    listCustomerDeliveries,
    customerSubscriptionAction,
    requestMealSwap,
    checkout,
    listAdminPlans,
    findAdminPlan,
    createPlan,
    updatePlan,
    listAdminSubscriptions,
    updateSubscription
};
