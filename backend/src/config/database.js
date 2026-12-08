const { Pool } = require("pg");

const sslConfig =
    process.env.DB_SSL === "true"
        ? { rejectUnauthorized: false }
        : false;

const pool = process.env.DATABASE_URL
    ? new Pool({
        connectionString: process.env.DATABASE_URL,
        ssl: sslConfig,
        connectionTimeoutMillis: 10000,
    })
    : new Pool({
        host: process.env.DB_HOST || process.env.PGHOST || "localhost",
        port: Number(process.env.DB_PORT || process.env.PGPORT || 5432),
        database: process.env.DB_NAME || process.env.PGDATABASE || "eatclean_db",
        user: process.env.DB_USER || process.env.PGUSER || "admin",
        password: process.env.DB_PASSWORD || process.env.PGPASSWORD || "admin123",
        ssl: sslConfig,
        connectionTimeoutMillis: 10000,
    });

pool.on("error", (err) => {
    console.error("Unexpected PostgreSQL pool error:", err.code || err.message);
});

module.exports = pool;