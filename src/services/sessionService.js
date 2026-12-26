const pool = require("../db/pool");
const { generateRandomToken, sha256 } = require("../utils/security");

const SESSION_COOKIE_NAME = "fixora_sid";
const STAFF_COOKIE_NAME = "fixora_staff_sid";
const SESSION_CACHE_TTL_MS = 15000;
const LAST_SEEN_TOUCH_INTERVAL_MS = 60000;
const sessionCache = new Map();

function invalidateSessionCacheById(sessionId) {
  if (sessionId) sessionCache.delete(sessionId);
}

function invalidateSessionCacheByUser(userId) {
  const uid = String(userId);
  for (const [key, entry] of sessionCache.entries()) {
    if (entry && entry.session && entry.session.user && entry.session.user.id === uid) {
      sessionCache.delete(key);
    }
  }
}

function getSessionTtlMs(role = "student") {
  if (role === "admin") {
    const adminMinutes = Number(process.env.ADMIN_SESSION_TTL_MINUTES) || 60;
    return Math.max(5, adminMinutes) * 60 * 1000;
  }
  const minutes = Number(process.env.SESSION_TTL_MINUTES) || 120;
  return Math.max(5, minutes) * 60 * 1000;
}

function getIdleTimeoutMinutes() {
  const minutes = Number(process.env.IDLE_TIMEOUT_MINUTES) || 30;
  return Math.max(1, minutes);
}

function getCookieOptions(expiresAt) {
  const isProd = process.env.NODE_ENV === "production";
  return {
    httpOnly: true,
    sameSite: "lax",
    secure: isProd,
    path: "/",
    expires: expiresAt
  };
}

function extractAdminToken(req) {
  const headerToken = req.get("X-Admin-Token");
  if (headerToken && typeof headerToken === "string" && headerToken.trim()) {
    return headerToken.trim();
  }
  const authHeader = req.get("Authorization");
  if (authHeader && typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }
  return "";
}

async function createSession(userId, req, options = {}) {
  const role =
    options.role === "admin" ? "admin" : options.role === "staff" ? "staff" : "student";

  if (role === "student") {
    const previousToken = req.cookies && req.cookies[SESSION_COOKIE_NAME];
    if (previousToken && typeof previousToken === "string") {
      await deleteSession(previousToken).catch(() => {});
    }
  } else if (role === "staff") {
    const previousStaff = req.cookies && req.cookies[STAFF_COOKIE_NAME];
    if (previousStaff && typeof previousStaff === "string") {
      await deleteSession(previousStaff).catch(() => {});
    }
  } else {
    const previousAdmin = extractAdminToken(req);
    if (previousAdmin) {
      await deleteSession(previousAdmin).catch(() => {});
    }
  }

  const rawToken = generateRandomToken(32);
  const sessionId = sha256(rawToken);
  const csrfToken = generateRandomToken(24);
  const expiresAt = new Date(Date.now() + getSessionTtlMs(role));

  const userAgent = (req.get("user-agent") || "").slice(0, 300);
  const ipAddress = (req.ip || "").slice(0, 64);

  await pool.query(
    `INSERT INTO sessions (id, user_id, csrf_token, expires_at, user_agent, ip_address)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [sessionId, userId, csrfToken, expiresAt, userAgent, ipAddress]
  );

  return { rawToken, csrfToken, expiresAt };
}

async function lookupSessionByRawToken(rawToken, expectedRole) {
  const sessionId = sha256(rawToken);
  const now = Date.now();
  const cached = sessionCache.get(sessionId);
  if (cached && cached.expiresAtMs > now && cached.session.user.role === expectedRole) {
    if (cached.session.expiresAt && new Date(cached.session.expiresAt).getTime() > now) {
      return cached.session;
    }
    sessionCache.delete(sessionId);
  }

  const idleMinutes = getIdleTimeoutMinutes();
  const result = await pool.query(
    `SELECT
       s.id AS session_id,
       s.csrf_token,
       s.expires_at,
       s.last_seen_at,
       u.id AS user_id,
       u.email,
       u.role,
       u.name,
       u.account_status,
       u.must_change_password,
       u.created_at AS user_created_at,
       sp.enrollment_no,
       sp.course,
       sp.semester,
       sp.department AS student_department,
       ap.department AS admin_department,
       ap.designation AS admin_designation,
       ms.id AS staff_id,
       ms.staff_code,
       ms.team AS staff_team,
       ms.mobile_number AS staff_mobile,
       ms.approval_status AS staff_approval_status,
       ms.is_active AS staff_is_active,
       ms.photo_data AS staff_photo_data,
       (s.expires_at > NOW()) AS not_expired,
       (s.last_seen_at > NOW() - ($2 * INTERVAL '1 minute')) AS not_idle
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     LEFT JOIN student_profiles sp ON sp.user_id = u.id
     LEFT JOIN admin_profiles ap ON ap.user_id = u.id
     LEFT JOIN maintenance_staff ms ON ms.user_id = u.id
     WHERE s.id = $1`,
    [sessionId, idleMinutes]
  );

  if (result.rowCount === 0) {
    sessionCache.delete(sessionId);
    return null;
  }

  const row = result.rows[0];
  if (
    !row.not_expired ||
    !row.not_idle ||
    row.account_status !== "active" ||
    row.role !== expectedRole ||
    (expectedRole === "staff" &&
      (row.staff_approval_status !== "approved" || !row.staff_is_active))
  ) {
    sessionCache.delete(sessionId);
    if (!row.not_expired || !row.not_idle || row.account_status !== "active") {
      await pool.query("DELETE FROM sessions WHERE id = $1", [sessionId]).catch(() => {});
    }
    return null;
  }

  const lastSeenMs = row.last_seen_at ? new Date(row.last_seen_at).getTime() : 0;
  if (now - lastSeenMs > LAST_SEEN_TOUCH_INTERVAL_MS) {
    pool.query("UPDATE sessions SET last_seen_at = NOW() WHERE id = $1", [sessionId]).catch(() => {});
  }

  const sessionObj = {
    sessionId: row.session_id,
    rawToken,
    csrfToken: row.csrf_token,
    expiresAt: row.expires_at,
    authType:
      expectedRole === "admin"
        ? "admin_token"
        : expectedRole === "staff"
        ? "staff_cookie"
        : "cookie",
    user: {
      id: String(row.user_id),
      email: row.email,
      role: row.role,
      name: row.name,
      accountStatus: row.account_status,
      rollNo: row.enrollment_no || "",
      course: row.course || "",
      semester: row.semester || "",
      department:
        row.role === "student"
          ? row.student_department || ""
          : row.role === "staff"
          ? row.staff_team || ""
          : row.admin_department || "Administration",
      designation: row.admin_designation || "",
      staffId: row.staff_id ? String(row.staff_id) : "",
      staffCode: row.staff_code || "",
      team: row.staff_team || "",
      mobileNumber: row.staff_mobile || "",
      approvalStatus: row.staff_approval_status || "",
      photoData: row.staff_photo_data || "",
      mustChangePassword: Boolean(row.must_change_password),
      createdAt: row.user_created_at
    }
  };

  sessionCache.set(sessionId, {
    session: sessionObj,
    expiresAtMs: now + SESSION_CACHE_TTL_MS
  });

  return sessionObj;
}

async function getSessionFromRequest(req) {
  const adminToken = extractAdminToken(req);
  if (adminToken) {
    return lookupSessionByRawToken(adminToken, "admin");
  }

  const portalRole = req.get("X-Portal-Role");
  const isStaffApi = req.originalUrl && req.originalUrl.startsWith("/api/staff");
  if (portalRole === "staff" || isStaffApi) {
    const staffToken = req.cookies && req.cookies[STAFF_COOKIE_NAME];
    if (!staffToken || typeof staffToken !== "string") {
      return null;
    }
    return lookupSessionByRawToken(staffToken, "staff");
  }

  const cookieToken = req.cookies && req.cookies[SESSION_COOKIE_NAME];
  if (!cookieToken || typeof cookieToken !== "string") {
    return null;
  }
  return lookupSessionByRawToken(cookieToken, "student");
}

async function deleteSession(rawToken) {
  if (!rawToken || typeof rawToken !== "string") return;
  const sessionId = sha256(rawToken);
  invalidateSessionCacheById(sessionId);
  await pool.query("DELETE FROM sessions WHERE id = $1", [sessionId]);
}

async function deleteOtherUserSessions(userId, keepSessionId) {
  invalidateSessionCacheByUser(userId);
  await pool.query("DELETE FROM sessions WHERE user_id = $1 AND id <> $2", [
    userId,
    keepSessionId
  ]);
}

async function deleteAllUserSessions(userId) {
  invalidateSessionCacheByUser(userId);
  await pool.query("DELETE FROM sessions WHERE user_id = $1", [userId]);
}

function setSessionCookie(res, rawToken, expiresAt) {
  res.cookie(SESSION_COOKIE_NAME, rawToken, getCookieOptions(expiresAt));
}

function clearSessionCookie(res) {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/"
  });
}

function setStaffSessionCookie(res, rawToken, expiresAt) {
  res.cookie(STAFF_COOKIE_NAME, rawToken, getCookieOptions(expiresAt));
}

function clearStaffSessionCookie(res) {
  res.clearCookie(STAFF_COOKIE_NAME, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/"
  });
}

module.exports = {
  SESSION_COOKIE_NAME,
  STAFF_COOKIE_NAME,
  extractAdminToken,
  createSession,
  getSessionFromRequest,
  deleteSession,
  deleteOtherUserSessions,
  deleteAllUserSessions,
  setSessionCookie,
  clearSessionCookie,
  setStaffSessionCookie,
  clearStaffSessionCookie,
  invalidateSessionCacheByUser
};
