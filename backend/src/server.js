require('./config/env');

const app = require("./app");
const pool = require("./config/database");

const PORT = process.env.PORT || 3000;

async function connectDatabaseWithRetry(retries = 10, delayMs = 2000) {
    for (let attempt = 1; attempt <= retries; attempt++) {
        try {
            await pool.query("SELECT 1");
            console.log("Connected to PostgreSQL");
            return true;
        } catch (error) {
            console.error(`PostgreSQL not ready (attempt ${attempt}/${retries}):`, error.code || error.message);
            if (attempt < retries) {
                await new Promise((resolve) => setTimeout(resolve, delayMs));
            }
        }
    }
    return false;
}

async function startServer() {
    app.listen(PORT, "0.0.0.0", () => {
        console.log(`Server listening on port ${PORT}`);
    });

    const connected = await connectDatabaseWithRetry();
    if (!connected) {
        console.error("Failed to connect to PostgreSQL after retries");
    }
}

startServer();