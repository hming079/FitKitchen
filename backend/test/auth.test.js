const { test } = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const pool = require("../src/config/database");
const authController = require("../src/modules/auth/auth.controller");
const { validateSignupPayload } = require("../src/modules/auth/auth.validation");
const userService = require("../src/modules/user/user.service");
const { verifyPassword } = require("../src/modules/user/user.security");

function responseDouble() {
    return {
        statusCode: 200,
        body: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(body) {
            this.body = body;
            return this;
        }
    };
}

test("signup validation normalizes input and ignores client-supplied privileges", () => {
    const registration = validateSignupPayload({
        full_name: "  Alex Lee ",
        email: "  ALEX@example.test ",
        password: "correct horse",
        role: "ADMIN"
    });
    assert.deepEqual(registration, {
        data: {
            full_name: "Alex Lee",
            email: "alex@example.test",
            password: "correct horse"
        },
        errors: []
    });
    assert.equal(registration.data.role, undefined);
    assert.ok(validateSignupPayload({
        full_name: "A".repeat(151),
        email: "not-an-email",
        password: "short",
        role: "ADMIN"
    }).errors.length > 0);
    assert.ok(validateSignupPayload(null).errors.length > 0);
});

test("signup creates a CUSTOMER and active session in one transaction", async (t) => {
    const originalConnect = pool.connect;
    const originalCreate = userService.create;
    const originalSecret = process.env.JWT_SECRET;
    const queries = [];
    let createdData;
    const client = {
        async query(sql, values) {
            queries.push({ sql, values });
            return { rowCount: 1 };
        },
        release() {
            queries.push({ sql: "RELEASE" });
        }
    };

    t.after(() => {
        pool.connect = originalConnect;
        userService.create = originalCreate;
        if (originalSecret === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = originalSecret;
    });

    process.env.JWT_SECRET = "test-secret-that-is-at-least-thirty-two-characters";
    pool.connect = async () => client;
    userService.create = async (data, executor) => {
        createdData = data;
        assert.equal(executor, client);
        return { id: 12, full_name: data.full_name, role: "CUSTOMER", is_locked: false };
    };

    const res = responseDouble();
    await authController.register({
        body: {
            full_name: "Taylor Nguyen",
            email: "taylor@example.test",
            password: "password123",
            role: "ADMIN"
        }
    }, res, (error) => { throw error; });

    assert.equal(res.statusCode, 201);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.user.role, "CUSTOMER");
    assert.equal(res.body.data.user.id, "12");
    assert.equal(await verifyPassword("password123", createdData.password_hash), true);
    assert.equal(createdData.password, undefined);
    assert.equal(createdData.role, undefined);
    assert.equal(queries[0].sql, "BEGIN");
    assert.match(queries[1].sql, /INSERT INTO user_sessions/);
    assert.equal(queries[2].sql, "COMMIT");
    assert.equal(queries[3].sql, "RELEASE");
    const claims = jwt.verify(res.body.data.token, process.env.JWT_SECRET, {
        issuer: "fitkitchen",
        audience: "fitkitchen-api"
    });
    assert.equal(claims.sub, "12");
    assert.equal(queries[1].values[0], claims.jti);
});

test("signup rejects duplicate email and rolls back without creating a session", async (t) => {
    const originalConnect = pool.connect;
    const originalCreate = userService.create;
    const originalSecret = process.env.JWT_SECRET;
    const queries = [];
    const client = {
        async query(sql) {
            queries.push(sql);
            return { rowCount: 1 };
        },
        release() {}
    };

    t.after(() => {
        pool.connect = originalConnect;
        userService.create = originalCreate;
        if (originalSecret === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = originalSecret;
    });

    process.env.JWT_SECRET = "test-secret-that-is-at-least-thirty-two-characters";
    pool.connect = async () => client;
    userService.create = async () => {
        const error = new Error("duplicate");
        error.code = "23505";
        error.constraint = "users_email_key";
        throw error;
    };

    const res = responseDouble();
    await authController.register({
        body: { full_name: "Taylor Nguyen", email: "taylor@example.test", password: "password123" }
    }, res, (error) => { throw error; });

    assert.equal(res.statusCode, 409);
    assert.equal(res.body.code, "EMAIL_ALREADY_EXISTS");
    assert.deepEqual(queries, ["BEGIN", "ROLLBACK"]);
});
