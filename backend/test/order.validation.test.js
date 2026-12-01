const { test } = require("node:test");
const assert = require("node:assert/strict");
const { validateCartItem } = require("../src/modules/order/order.validation");

test("cart item extra grams accepts bounded 50-gram increments", () => {
    for (const extra_grams of [0, 50, 250, 500]) {
        assert.deepEqual(
            validateCartItem({ meal_id: "1", quantity: 1, extra_grams }),
            { meal_id: "1", quantity: 1, option_ids: [], extra_grams }
        );
    }
});

test("cart item extra grams rejects values outside bounds or increment", () => {
    for (const extra_grams of [-50, 25, 501, 550, 50.5, "50"]) {
        assert.throws(
            () => validateCartItem({ meal_id: "1", quantity: 1, extra_grams }),
            { status: 400, code: "VALIDATION_ERROR" }
        );
    }
});
