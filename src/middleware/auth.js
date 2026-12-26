const {
  SESSION_COOKIE_NAME,
  extractAdminToken,
  getSessionFromRequest,
  clearSessionCookie
} = require("../services/sessionService");
const { safeEqual } = require("../utils/security");
const { logEvent } = require("../utils/logger");

async function requireAuth(req, res, next) {
  try {
    const session = await getSessionFromRequest(req);
    if (!session) {
      if (!extractAdminToken(req) && req.cookies && req.cookies[SESSION_COOKIE_NAME]) {
        clearSessionCookie(res);
      }
      return res.status(401).json({
        success: false,
        error: "Authentication required.",
        code: "AUTH_REQUIRED",
        requestId: req.requestId
      });
    }
    req.auth = session;
    return next();
  } catch (err) {
    return next(err);
  }
}

function requireCsrf(req, res, next) {
  const headerToken = req.get("X-CSRF-Token");
  if (!req.auth || !headerToken || !safeEqual(headerToken, req.auth.csrfToken)) {
    logEvent("warn", "csrf_validation_failed", {
      requestId: req.requestId,
      ip: req.ip,
      method: req.method,
      path: req.originalUrl,
      userId: req.auth && req.auth.user ? req.auth.user.id : null
    });
    return res.status(403).json({
      success: false,
      error: "Invalid or missing CSRF token.",
      code: "CSRF_INVALID",
      requestId: req.requestId
    });
  }
  return next();
}

function requireRole(role) {
  return (req, res, next) => {
    const expectedAuthType =
      role === "admin" ? "admin_token" : role === "staff" ? "staff_cookie" : "cookie";
    if (!req.auth || req.auth.user.role !== role || req.auth.authType !== expectedAuthType) {
      logEvent("warn", "authorization_denied", {
        requestId: req.requestId,
        ip: req.ip,
        method: req.method,
        path: req.originalUrl,
        requiredRole: role,
        actualRole: req.auth && req.auth.user ? req.auth.user.role : null,
        userId: req.auth && req.auth.user ? req.auth.user.id : null
      });
      return res.status(403).json({
        success: false,
        error: "Access denied.",
        code: "FORBIDDEN",
        requestId: req.requestId
      });
    }
    return next();
  };
}

function requirePasswordChanged(req, res, next) {
  if (req.auth && req.auth.user.mustChangePassword) {
    return res.status(403).json({
      error: "Password change required before accessing this resource.",
      code: "MUST_CHANGE_PASSWORD"
    });
  }
  return next();
}

function validateOrigin(req, res, next) {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return next();
  }

  const origin = req.get("Origin");
  const referer = req.get("Referer");
  const host = req.get("Host");

  if (!origin && !referer) {
    return next();
  }

  const allowedOrigins = (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);

  try {
    const sourceUrl = new URL(origin || referer);
    const sameHost = host && sourceUrl.host === host;
    const explicitlyAllowed = allowedOrigins.includes(sourceUrl.origin);
    if (sameHost || explicitlyAllowed) {
      return next();
    }
  } catch {
    return res.status(403).json({ error: "Invalid request origin." });
  }

  return res.status(403).json({
    success: false,
    error: "Invalid request origin.",
    code: "ORIGIN_REJECTED",
    requestId: req.requestId
  });
}

module.exports = {
  requireAuth,
  requireCsrf,
  requireRole,
  requirePasswordChanged,
  validateOrigin
};
