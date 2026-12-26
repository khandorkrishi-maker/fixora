const express = require("express");
const pool = require("../db/pool");
const { sha256 } = require("../utils/security");
const { qrValidateLimiter } = require("../middleware/rateLimiters");
const { logEvent } = require("../utils/logger");

const router = express.Router();

router.get("/validate", qrValidateLimiter, async (req, res, next) => {
  try {
    const token = typeof req.query.token === "string" ? req.query.token.trim() : "";
    if (!token || token.length < 16 || token.length > 128) {
      logEvent("warn", "qr_validation_invalid_format", {
        requestId: req.requestId,
        ip: req.ip
      });
      return res.status(404).json({
        valid: false,
        error:
          "This location QR code is invalid or no longer active. Please contact college administration."
      });
    }

    const tokenHash = sha256(token);
    const result = await pool.query(
      `SELECT name, building, floor, area_type, description, is_active, deleted_at
       FROM campus_locations
       WHERE qr_token_hash = $1`,
      [tokenHash]
    );

    if (result.rowCount === 0 || !result.rows[0].is_active || result.rows[0].deleted_at !== null) {
      logEvent("warn", "qr_validation_rejected", {
        requestId: req.requestId,
        ip: req.ip,
        reason: result.rowCount === 0 ? "unknown_token" : "disabled_location"
      });
      return res.status(404).json({
        valid: false,
        error:
          "This location QR code is invalid or no longer active. Please contact college administration."
      });
    }

    const loc = result.rows[0];
    return res.json({
      valid: true,
      location: {
        name: loc.name,
        building: loc.building,
        floor: loc.floor,
        areaType: loc.area_type,
        description: loc.description || "",
        displayLabel: `${loc.name} — ${loc.building} (${loc.floor})`
      }
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
