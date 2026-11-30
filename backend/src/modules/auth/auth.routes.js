const express = require("express");
const authController = require("./auth.controller");
const { authenticate } = require("../../middleware/auth");

const router = express.Router();

router.post("/register", authController.register.bind(authController));
router.post("/login", authController.login.bind(authController));
router.post("/logout", authenticate, authController.logout.bind(authController));

module.exports = router;
