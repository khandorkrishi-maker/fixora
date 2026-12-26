const crypto = require("crypto");

function sha256(value) {
  return crypto.createHash("sha256").update(String(value)).digest("hex");
}

function generateRandomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString("hex");
}

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isValidEmail(email) {
  return typeof email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

function isValidEnrollment(rollNo) {
  return typeof rollNo === "string" && /^\d{11}$/.test(rollNo.trim());
}

function sanitizeText(value, maxLen = 150) {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001F\u007F]/g, "").trim().slice(0, maxLen);
}

function validatePhotoDataUrl(photoData) {
  if (!photoData) return { valid: true };
  if (typeof photoData !== "string") {
    return { valid: false, error: "Invalid photo attachment format." };
  }
  if (photoData.length > 650000) {
    return { valid: false, error: "Attached photo is too large (max ~450 KB)." };
  }
  const match = photoData.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    return { valid: false, error: "Photo must be a valid JPEG, PNG, or WebP image." };
  }
  const declared = match[1].toLowerCase();
  const b64 = match[2];
  const headerBuf = Buffer.from(b64.slice(0, 32), "base64");

  const isJpeg =
    headerBuf.length >= 3 &&
    headerBuf[0] === 0xff &&
    headerBuf[1] === 0xd8 &&
    headerBuf[2] === 0xff;
  const isPng =
    headerBuf.length >= 8 &&
    headerBuf[0] === 0x89 &&
    headerBuf[1] === 0x50 &&
    headerBuf[2] === 0x4e &&
    headerBuf[3] === 0x47 &&
    headerBuf[4] === 0x0d &&
    headerBuf[5] === 0x0a &&
    headerBuf[6] === 0x1a &&
    headerBuf[7] === 0x0a;
  const isWebp =
    headerBuf.length >= 12 &&
    headerBuf.subarray(0, 4).toString("ascii") === "RIFF" &&
    headerBuf.subarray(8, 12).toString("ascii") === "WEBP";

  if ((declared === "jpeg" || declared === "jpg") && isJpeg) return { valid: true };
  if (declared === "png" && isPng) return { valid: true };
  if (declared === "webp" && isWebp) return { valid: true };

  return {
    valid: false,
    error: "Uploaded file signature does not match a valid JPEG, PNG, or WebP image."
  };
}

module.exports = {
  sha256,
  generateRandomToken,
  safeEqual,
  isValidEmail,
  isValidEnrollment,
  sanitizeText,
  validatePhotoDataUrl
};
