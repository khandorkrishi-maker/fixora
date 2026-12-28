require("dotenv").config();
const crypto = require("crypto");
const path = require("path");
const express = require("express");
const cookieParser = require("cookie-parser");
const helmet = require("helmet");

const pool = require("./src/db/pool");
const { ensureMigrations } = require("./src/db/autoMigrate");
const authRoutes = require("./src/routes/auth");
const studentRoutes = require("./src/routes/student");
const adminRoutes = require("./src/routes/admin");
const staffRoutes = require("./src/routes/staff");
const publicLocationRoutes = require("./src/routes/public");
const notificationRoutes = require("./src/routes/notifications");
const { validateOrigin } = require("./src/middleware/auth");
const { generalApiLimiter } = require("./src/middleware/rateLimiters");
const { AppError, mapPostgresError } = require("./src/utils/errors");
const { logEvent } = require("./src/utils/logger");

function validateStartupConfig() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL environment variable is required.");
  }
  if (process.env.NODE_ENV === "production") {
    if (!process.env.QR_ENCRYPTION_KEY || process.env.QR_ENCRYPTION_KEY.trim().length < 16) {
      throw new Error("QR_ENCRYPTION_KEY (minimum 16 chars) is required in production.");
    }
    if (!process.env.APP_BASE_URL) {
      logEvent("warn", "startup_missing_app_base_url", {
        message: "APP_BASE_URL is not set; QR URLs will fall back to request host."
      });
    }
  }
}

const app = express();
const isProd = process.env.NODE_ENV === "production";

app.set("trust proxy", isProd || process.env.TRUST_PROXY === "true" ? 1 : false);

app.use((req, res, next) => {
  req.requestId = crypto.randomUUID();
  res.setHeader("X-Request-Id", req.requestId);
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  next();
});

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        fontSrc: ["'self'", "https://fonts.gstatic.com"],
        imgSrc: ["'self'", "data:"],
        connectSrc: ["'self'"],
        frameAncestors: ["'none'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"]
      }
    },
    hsts: isProd ? { maxAge: 31536000, includeSubDomains: true } : false,
    referrerPolicy: { policy: "strict-origin-when-cross-origin" },
    crossOriginResourcePolicy: { policy: "same-origin" }
  })
);
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());

// Lightweight API timing header (and dev-only slow-route logger)
app.use("/api", (req, res, next) => {
  const start = performance.now();
  const origEnd = res.end;
  res.end = function (...args) {
    const dur = performance.now() - start;
    if (!res.headersSent) {
      res.setHeader("Server-Timing", `app;dur=${dur.toFixed(1)}`);
    }
    if (process.env.NODE_ENV !== "production" && dur > 400) {
      console.log(`[SLOW API] ${req.method} ${req.originalUrl} -> ${dur.toFixed(1)} ms`);
    }
    return origEnd.apply(this, args);
  };
  next();
});

// API routes (ensure DB schema migrations are applied on cold start)
app.use("/api", async (req, res, next) => {
  try {
    await ensureMigrations();
    return next();
  } catch (err) {
    return next(err);
  }
});
app.use("/api", generalApiLimiter, validateOrigin);
app.get("/api/health", async (req, res) => {
  try {
    await pool.query("SELECT 1");
    return res.json({ ok: true, db: "connected" });
  } catch (err) {
    const mapped = mapPostgresError(err);
    logEvent("error", "healthcheck_db_failed", {
      requestId: req.requestId,
      code: err && err.code,
      name: err && err.name,
      message: err && err.message
    });
    return res.status(503).json({
      ok: false,
      db: "unavailable",
      code: mapped ? mapped.code : (err && err.code ? String(err.code) : "DB_ERROR"),
      requestId: req.requestId
    });
  }
});
app.use("/api/auth", authRoutes);
app.use("/api/student", studentRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/staff", staffRoutes);
app.use("/api/locations", publicLocationRoutes);
app.use("/api/notifications", notificationRoutes);

// Serve static frontend assets with cache headers (no server files exposed)
const staticMaxAge = process.env.NODE_ENV === "production" ? "1d" : "5m";
app.use("/css", express.static(path.join(__dirname, "css"), { maxAge: staticMaxAge }));
app.use("/js", express.static(path.join(__dirname, "js"), { maxAge: staticMaxAge }));
app.use("/assets", express.static(path.join(__dirname, "assets"), { maxAge: staticMaxAge }));

app.get("/favicon.ico", (req, res) => {
  res.sendFile(path.join(__dirname, "css", "fixora-mark.svg"));
});

app.get("/", (req, res) => {
  res.redirect("/student");
});

app.get(["/student", "/admin", "/report"], (req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

app.get(["/staff", "/staff/login", "/staff/register"], (req, res) => {
  res.sendFile(path.join(__dirname, "staff.html"));
});

// Centralized error handler (never leak stack traces or SQL)
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);

  if (err && (err.type === "entity.parse.failed" || (err instanceof SyntaxError && err.status === 400))) {
    return res.status(400).json({
      success: false,
      error: "Invalid JSON request body.",
      code: "INVALID_JSON",
      requestId: req.requestId
    });
  }

  if (err && (err.type === "entity.too.large" || err.status === 413)) {
    return res.status(413).json({
      success: false,
      error: "Request payload exceeds the maximum allowed size.",
      code: "PAYLOAD_TOO_LARGE",
      requestId: req.requestId
    });
  }

  const mapped = err instanceof AppError ? err : mapPostgresError(err);
  if (mapped) {
    if (mapped.statusCode >= 500) {
      logEvent("error", "operational_server_error", {
        requestId: req.requestId,
        code: mapped.code,
        status: mapped.statusCode,
        method: req.method,
        path: req.originalUrl
      });
    }
    return res.status(mapped.statusCode).json({
      success: false,
      error: mapped.message,
      code: mapped.code,
      requestId: req.requestId
    });
  }

  logEvent("error", "unhandled_exception", {
    requestId: req.requestId,
    method: req.method,
    path: req.originalUrl,
    name: err && err.name,
    code: err && err.code,
    message: err && err.message,
    stack: err && err.stack
  });

  return res.status(500).json({
    success: false,
    error: "An unexpected server error occurred.",
    code: "INTERNAL_ERROR",
    requestId: req.requestId
  });
});

function startServer(port = Number(process.env.PORT) || 3001) {
  validateStartupConfig();
  return new Promise((resolve, reject) => {
    const server = app.listen(port, () => {
      server.setTimeout(30000);
      console.log(`FIXORA server running at http://localhost:${port}`);
      resolve(server);
    });
    server.on("error", reject);
  });
}

if (require.main === module) {
  let activeServer = null;
  const shutdown = (signal) => {
    logEvent("info", "server_shutdown", { signal });
    if (activeServer) {
      activeServer.close(() => {
        pool.end().finally(() => process.exit(0));
      });
      setTimeout(() => process.exit(1), 8000).unref();
    } else {
      pool.end().finally(() => process.exit(0));
    }
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("unhandledRejection", (reason) => {
    logEvent("error", "unhandled_promise_rejection", {
      message: reason && reason.message ? reason.message : String(reason)
    });
  });
  process.on("uncaughtException", (err) => {
    logEvent("error", "uncaught_exception", {
      name: err && err.name,
      message: err && err.message
    });
    process.exit(1);
  });

  startServer()
    .then((srv) => {
      activeServer = srv;
    })
    .catch((err) => {
      logEvent("error", "startup_failed", { message: err.message });
      process.exit(1);
    });
}

app.app = app;
app.startServer = startServer;
module.exports = app;
