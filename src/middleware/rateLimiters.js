const rateLimit = require("express-rate-limit");
const { logEvent } = require("../utils/logger");

function createLimiter({ windowMs, max, message, keyByUserOrEmail = false, name = "api" }) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => {
      const ip = req.ip || "unknown";
      if (keyByUserOrEmail) {
        if (req.auth && req.auth.user && req.auth.user.id) {
          return `${ip}:u:${req.auth.user.id}`;
        }
        const rawEmail =
          req.body && typeof req.body.email === "string"
            ? req.body.email.trim().toLowerCase().slice(0, 80)
            : "";
        if (rawEmail) {
          return `${ip}:e:${rawEmail}`;
        }
      }
      return ip;
    },
    handler: (req, res, _next, options) => {
      logEvent("warn", "rate_limit_triggered", {
        limiter: name,
        requestId: req.requestId,
        ip: req.ip,
        method: req.method,
        path: req.originalUrl
      });
      res.status(options.statusCode || 429).json({
        success: false,
        error: message,
        code: "RATE_LIMITED",
        requestId: req.requestId
      });
    }
  });
}

const studentLoginLimiter = createLimiter({
  name: "student_login",
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyByUserOrEmail: true,
  message: "Too many login attempts. Please wait 15 minutes and try again."
});

const adminLoginLimiter = createLimiter({
  name: "admin_login",
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyByUserOrEmail: true,
  message: "Too many admin login attempts. Please wait 15 minutes and try again."
});

const registerLimiter = createLimiter({
  name: "student_register",
  windowMs: 60 * 60 * 1000,
  max: 10,
  message: "Too many registration requests from this IP. Please try again later."
});

const forgotPasswordLimiter = createLimiter({
  name: "forgot_password",
  windowMs: 60 * 60 * 1000,
  max: 6,
  message: "Too many password reset requests. Please try again later."
});

const resetPasswordLimiter = createLimiter({
  name: "reset_password",
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: "Too many password reset attempts. Please try again later."
});

const complaintSubmitLimiter = createLimiter({
  name: "complaint_submit",
  windowMs: 10 * 60 * 1000,
  max: 12,
  keyByUserOrEmail: true,
  message: "Too many complaint submissions. Please wait a few minutes."
});

const qrValidateLimiter = createLimiter({
  name: "qr_validate",
  windowMs: 60 * 1000,
  max: 40,
  message: "Too many QR validation requests. Please try again shortly."
});

const generalApiLimiter = createLimiter({
  name: "general_api",
  windowMs: 60 * 1000,
  max: 150,
  message: "Too many API requests. Please slow down."
});

module.exports = {
  studentLoginLimiter,
  adminLoginLimiter,
  registerLimiter,
  forgotPasswordLimiter,
  resetPasswordLimiter,
  complaintSubmitLimiter,
  qrValidateLimiter,
  generalApiLimiter
};
