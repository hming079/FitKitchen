function validateSignupPayload(payload) {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
        return { data: {}, errors: ["Request body must be an object"] };
    }

    const errors = [];
    const data = {};
    const fullName = typeof payload.full_name === "string" ? payload.full_name.trim() : "";
    const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
    const password = payload.password;

    if (!fullName) errors.push("Full name is required");
    else if (fullName.length > 150) errors.push("Full name must be at most 150 characters");

    if (!email || email.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        errors.push("A valid email address is required");
    }

    if (typeof password !== "string" || password.length < 8 || password.length > 128) {
        errors.push("Password must be between 8 and 128 characters");
    }

    if (errors.length === 0) {
        data.full_name = fullName;
        data.email = email;
        data.password = password;
    }

    return { data, errors };
}

module.exports = { validateSignupPayload };
