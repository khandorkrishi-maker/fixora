const crypto = require("crypto");

function getEncryptionKey() {
  const configured = (process.env.QR_ENCRYPTION_KEY || "").trim();
  if (process.env.NODE_ENV === "production" && configured.length < 16) {
    throw new Error("QR_ENCRYPTION_KEY (minimum 16 characters) is required in production.");
  }
  const secret =
    configured ||
    process.env.DATABASE_URL ||
    "fixora-dev-fallback-key";
  return crypto.createHash("sha256").update(secret).digest();
}

function encryptToken(rawToken) {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(rawToken, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

function decryptToken(payload) {
  const parts = String(payload || "").split(":");
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted QR token format.");
  }
  const [ivHex, tagHex, dataHex] = parts;
  const key = getEncryptionKey();
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(ivHex, "hex"));
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, "hex")),
    decipher.final()
  ]);
  return decrypted.toString("utf8");
}

function getAppBaseUrl(req) {
  const configured = (process.env.APP_BASE_URL || "").trim().replace(/\/+$/, "");
  if (configured) return configured;
  if (req && req.get("host")) {
    return `${req.protocol}://${req.get("host")}`;
  }
  return "";
}

function buildQrReportUrl(req, rawToken) {
  return `${getAppBaseUrl(req)}/report?location=${encodeURIComponent(rawToken)}`;
}

module.exports = {
  encryptToken,
  decryptToken,
  getAppBaseUrl,
  buildQrReportUrl
};
