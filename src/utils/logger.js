const REDACTED_KEYS = new Set([
  "password",
  "currentpassword",
  "newpassword",
  "confirmpassword",
  "password_hash",
  "token",
  "admintoken",
  "csrftoken",
  "x-admin-token",
  "x-csrf-token",
  "authorization",
  "cookie",
  "set-cookie",
  "database_url",
  "qr_encryption_key",
  "photodata",
  "photo_data"
]);

function redactObject(obj) {
  if (!obj || typeof obj !== "object") return obj;
  if (Array.isArray(obj)) return obj.map(redactObject);
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (REDACTED_KEYS.has(k.toLowerCase())) {
      out[k] = "[REDACTED]";
    } else if (v && typeof v === "object") {
      out[k] = redactObject(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function logEvent(level, event, meta = {}) {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    event,
    ...redactObject(meta)
  };
  const line = JSON.stringify(entry);
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.log(line);
  }
}

module.exports = { logEvent, redactObject };
