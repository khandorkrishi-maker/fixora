const express = require("express");
const bcrypt = require("bcryptjs");
const pool = require("../db/pool");
const {
  sha256,
  generateRandomToken,
  isValidEmail,
  isValidEnrollment,
  sanitizeText,
  validatePhotoDataUrl
} = require("../utils/security");
const {
  studentLoginLimiter,
  adminLoginLimiter,
  registerLimiter,
  forgotPasswordLimiter,
  resetPasswordLimiter
} = require("../middleware/rateLimiters");
const { logEvent } = require("../utils/logger");
const { STAFF_TEAMS } = require("../utils/constants");
const { notifyAdmins } = require("../services/notificationService");
const { invalidatePrefix } = require("../utils/cache");
const {
  SESSION_COOKIE_NAME,
  createSession,
  getSessionFromRequest,
  deleteSession,
  deleteOtherUserSessions,
  deleteAllUserSessions,
  setSessionCookie,
  clearSessionCookie,
  setStaffSessionCookie,
  clearStaffSessionCookie
} = require("../services/sessionService");
const { requireAuth, requireCsrf } = require("../middleware/auth");

const router = express.Router();
const BCRYPT_ROUNDS = 12;

// Precomputed dummy hash for constant-time login failure when user does not exist
const DUMMY_HASH = "$2a$12$C6UzMDM.H6dfI/f/IKxGhu6.r6X3g.4r5L7n0P1q2R3s4T5u6V7w8";

async function handleStudentRegister(req, res, next) {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const name = sanitizeText(body.fullName ?? body.name, 150);
    const rollNo = sanitizeText(body.enrollmentNumber ?? body.rollNo, 20);
    const course = sanitizeText(body.course, 80);
    const semester = sanitizeText(body.semester, 40);
    const department =
      course && semester
        ? `${course} - ${semester}`.slice(0, 120)
        : sanitizeText(body.department, 120);
    const email = sanitizeText(body.email, 255).toLowerCase();
    const password = typeof body.password === "string" ? body.password : "";
    const confirmPassword = typeof body.confirmPassword === "string" ? body.confirmPassword : "";

    if (!name || name.length < 2) {
      return res.status(400).json({ error: "Please enter your full name." });
    }
    if (!isValidEnrollment(rollNo)) {
      return res
        .status(400)
        .json({ error: "Enrollment Number must be exactly 11 digits (numbers only)." });
    }
    if (!course || course.length < 2) {
      return res.status(400).json({ error: "Please enter your course." });
    }
    if (!semester || semester.length < 1) {
      return res.status(400).json({ error: "Please enter your semester." });
    }
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: "Please enter a valid email address." });
    }
    if (password.length < 6 || password.length > 128) {
      return res.status(400).json({ error: "Password must be between 6 and 128 characters." });
    }
    if (password !== confirmPassword) {
      return res.status(400).json({ error: "Password and confirm password do not match." });
    }

    const client = await pool.connect();
    try {
      const dupEmail = await client.query("SELECT 1 FROM users WHERE email = $1", [email]);
      if (dupEmail.rowCount > 0) {
        return res.status(409).json({ error: "An account with this email already exists." });
      }

      const dupRoll = await client.query(
        "SELECT 1 FROM student_profiles WHERE enrollment_no = $1",
        [rollNo]
      );
      if (dupRoll.rowCount > 0) {
        return res
          .status(409)
          .json({ error: "An account with this Enrollment Number already exists." });
      }

      const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

      await client.query("BEGIN");
      const userRes = await client.query(
        `INSERT INTO users (email, password_hash, role, name, account_status, must_change_password)
         VALUES ($1, $2, 'student', $3, 'active', FALSE)
         RETURNING id, email, role, name, account_status, must_change_password`,
        [email, passwordHash, name]
      );
      const user = userRes.rows[0];

      await client.query(
        `INSERT INTO student_profiles (user_id, enrollment_no, course, semester, department)
         VALUES ($1, $2, $3, $4, $5)`,
        [user.id, rollNo, course, semester, department]
      );
      await client.query("COMMIT");

      const session = await createSession(user.id, req);
      setSessionCookie(res, session.rawToken, session.expiresAt);

      return res.status(201).json({
        user: {
          id: String(user.id),
          email: user.email,
          role: "student",
          name: user.name,
          accountStatus: user.account_status,
          rollNo,
          course,
          semester,
          department,
          mustChangePassword: false
        },
        csrfToken: session.csrfToken,
        mustChangePassword: false
      });
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      if (err.code === "23505") {
        return res.status(409).json({ error: "Account already exists." });
      }
      throw err;
    } finally {
      client.release();
    }
  } catch (err) {
    return next(err);
  }
}

function handleLoginWithRole(fixedRole) {
  return async (req, res, next) => {
    try {
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const email = sanitizeText(body.email, 255).toLowerCase();
      const password = typeof body.password === "string" ? body.password : "";
      const expectedRole = fixedRole || (body.role === "admin" ? "admin" : "student");

      const isValidIdentifier =
        expectedRole === "admin" ? email.length >= 2 : isValidEmail(email);
      if (!isValidIdentifier || !password) {
        return res.status(401).json({ error: "Invalid email or password." });
      }

      const result = await pool.query(
        `SELECT
           u.id,
           u.email,
           u.password_hash,
           u.role,
           u.name,
           u.account_status,
           u.must_change_password,
           sp.enrollment_no,
           sp.course,
           sp.semester,
           sp.department AS student_department,
           ap.department AS admin_department,
           ap.designation AS admin_designation
         FROM users u
         LEFT JOIN student_profiles sp ON sp.user_id = u.id
         LEFT JOIN admin_profiles ap ON ap.user_id = u.id
         WHERE u.email = $1`,
        [email]
      );

      const row = result.rows[0];
      const hashToCheck = row ? row.password_hash : DUMMY_HASH;
      const passwordMatches = await bcrypt.compare(password, hashToCheck);

      if (!row || !passwordMatches || row.role !== expectedRole || row.account_status !== "active") {
        logEvent("warn", "auth_login_failed", {
          requestId: req.requestId,
          ip: req.ip,
          expectedRole,
          reason: !row ? "not_found" : row.role !== expectedRole ? "role_mismatch" : row.account_status !== "active" ? "inactive" : "bad_password"
        });
        return res.status(401).json({ error: "Invalid email or password." });
      }

      const session = await createSession(row.id, req, { role: row.role });
      if (row.role !== "admin") {
        setSessionCookie(res, session.rawToken, session.expiresAt);
      }

      const user = {
        id: String(row.id),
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
            : row.admin_department || "Administration",
        designation: row.admin_designation || "",
        mustChangePassword: Boolean(row.must_change_password)
      };

      const responsePayload = {
        user,
        csrfToken: session.csrfToken,
        mustChangePassword: user.mustChangePassword
      };
      if (row.role === "admin") {
        responsePayload.adminToken = session.rawToken;
      }

      return res.json(responsePayload);
    } catch (err) {
      return next(err);
    }
  };
}

router.post("/student/register", registerLimiter, handleStudentRegister);
router.post("/register", registerLimiter, handleStudentRegister);
router.post("/student/login", studentLoginLimiter, handleLoginWithRole("student"));
router.post("/admin/login", adminLoginLimiter, handleLoginWithRole("admin"));
router.post("/login", studentLoginLimiter, handleLoginWithRole(null));

/* =========================================================
   STAFF SELF-REGISTRATION & LOGIN (FIX-STAFF-XXXX)
   ========================================================= */
router.post("/staff/register", registerLimiter, async (req, res, next) => {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const fullName = sanitizeText(body.fullName ?? body.name, 150);
    const mobileNumber = sanitizeText(body.mobileNumber ?? body.phone, 30);
    const email = sanitizeText(body.email, 255).toLowerCase();
    const team = sanitizeText(body.team, 100);
    const password = typeof body.password === "string" ? body.password : "";
    const confirmPassword = typeof body.confirmPassword === "string" ? body.confirmPassword : "";
    const photoData = typeof body.photoData === "string" ? body.photoData.trim() : "";

    if (!fullName || fullName.length < 2) {
      return res.status(400).json({ error: "Full name must be at least 2 characters." });
    }
    if (!/^[0-9+\-\s()]{10,20}$/.test(mobileNumber)) {
      return res.status(400).json({ error: "Please enter a valid 10–15 digit mobile number." });
    }
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: "Please enter a valid email address." });
    }
    if (!STAFF_TEAMS.includes(team)) {
      return res.status(400).json({ error: "Please select a valid maintenance team." });
    }
    if (password.length < 6 || password.length > 128) {
      return res.status(400).json({ error: "Password must be between 6 and 128 characters." });
    }
    if (password !== confirmPassword) {
      return res.status(400).json({ error: "Password and confirm password do not match." });
    }
    if (photoData) {
      const photoCheck = validatePhotoDataUrl(photoData);
      if (!photoCheck.valid) {
        return res.status(400).json({ error: photoCheck.error });
      }
    }

    const dupRes = await pool.query(
      "SELECT 1 FROM users WHERE email = $1 UNION ALL SELECT 1 FROM maintenance_staff WHERE LOWER(email) = $1 LIMIT 1",
      [email]
    );
    if (dupRes.rowCount > 0) {
      return res.status(409).json({ error: "An account with this email already exists." });
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const seqRes = await client.query("SELECT nextval('staff_code_seq') AS seq");
      const staffCode = `FIX-STAFF-${String(seqRes.rows[0].seq).padStart(4, "0")}`;

      const userRes = await client.query(
        `INSERT INTO users (email, password_hash, role, name, account_status, must_change_password)
         VALUES ($1, $2, 'staff', $3, 'active', FALSE)
         RETURNING id`,
        [email, passwordHash, fullName]
      );
      const userId = userRes.rows[0].id;

      await client.query(
        `INSERT INTO maintenance_staff
           (user_id, full_name, team, staff_code, email, mobile_number, contact_details, photo_data, is_active, approval_status)
         VALUES ($1, $2, $3, $4, $5, $6, $6, $7, FALSE, 'pending')`,
        [userId, fullName, team, staffCode, email, mobileNumber, photoData]
      );

      await notifyAdmins(client, {
        title: `New Staff Registration: ${staffCode}`,
        message: `${fullName} (${team}) registered and is awaiting administrator approval.`,
        type: "general",
        relatedComplaintId: null
      });

      await client.query("COMMIT");
      invalidatePrefix("staff:");
      invalidatePrefix("reports:");

      return res.status(201).json({
        staffCode,
        approvalStatus: "pending",
        message: `Registration submitted! Your Staff ID is ${staffCode}. An administrator must approve your account before you can sign in.`
      });
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      if (err.code === "23505") {
        return res.status(409).json({ error: "An account with this email already exists." });
      }
      throw err;
    } finally {
      client.release();
    }
  } catch (err) {
    return next(err);
  }
});

router.post("/staff/login", studentLoginLimiter, async (req, res, next) => {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const identifier = sanitizeText(body.identifier ?? body.email ?? body.staffCode, 255).trim();
    const password = typeof body.password === "string" ? body.password : "";

    if (!identifier || !password) {
      return res.status(401).json({ error: "Invalid Staff ID/email or password." });
    }

    const result = await pool.query(
      `SELECT
         u.id,
         u.email,
         u.password_hash,
         u.role,
         u.name,
         u.account_status,
         ms.id AS staff_id,
         ms.staff_code,
         ms.team,
         ms.mobile_number,
         ms.approval_status,
         ms.is_active,
         ms.photo_data
       FROM users u
       JOIN maintenance_staff ms ON ms.user_id = u.id
       WHERE u.role = 'staff'
         AND (UPPER(ms.staff_code) = UPPER($1) OR LOWER(u.email) = LOWER($1))
       LIMIT 1`,
      [identifier]
    );

    const row = result.rows[0];
    const hashToCheck = row ? row.password_hash : DUMMY_HASH;
    const passwordMatches = await bcrypt.compare(password, hashToCheck);

    if (!row || !passwordMatches || row.account_status !== "active") {
      logEvent("warn", "staff_login_failed", {
        requestId: req.requestId,
        ip: req.ip
      });
      return res.status(401).json({ error: "Invalid Staff ID/email or password." });
    }

    if (row.approval_status === "pending") {
      return res.status(403).json({
        error: "Your staff registration is pending administrator approval.",
        code: "APPROVAL_PENDING"
      });
    }
    if (row.approval_status === "rejected") {
      return res.status(403).json({
        error: "Your staff registration was rejected. Please contact campus administration.",
        code: "APPROVAL_REJECTED"
      });
    }
    if (!row.is_active) {
      return res.status(403).json({
        error: "Your staff account is currently deactivated. Please contact administration.",
        code: "ACCOUNT_DISABLED"
      });
    }

    const session = await createSession(row.id, req, { role: "staff" });
    setStaffSessionCookie(res, session.rawToken, session.expiresAt);

    return res.json({
      user: {
        id: String(row.id),
        email: row.email,
        role: "staff",
        name: row.name,
        staffId: String(row.staff_id),
        staffCode: row.staff_code,
        team: row.team,
        department: row.team,
        mobileNumber: row.mobile_number || "",
        approvalStatus: row.approval_status,
        photoData: row.photo_data || "",
        mustChangePassword: false
      },
      csrfToken: session.csrfToken
    });
  } catch (err) {
    return next(err);
  }
});

router.get("/session", async (req, res, next) => {
  try {
    const session = await getSessionFromRequest(req);
    if (!session) {
      return res.json({ authenticated: false, user: null });
    }
    return res.json({
      authenticated: true,
      user: session.user,
      csrfToken: session.csrfToken,
      mustChangePassword: session.user.mustChangePassword
    });
  } catch (err) {
    return next(err);
  }
});

router.get("/me", requireAuth, (req, res) => {
  return res.json({
    user: req.auth.user,
    csrfToken: req.auth.csrfToken,
    mustChangePassword: req.auth.user.mustChangePassword
  });
});

router.post("/logout", requireAuth, requireCsrf, async (req, res, next) => {
  try {
    await deleteSession(req.auth.rawToken);
    if (req.auth.authType === "cookie") {
      clearSessionCookie(res);
    } else if (req.auth.authType === "staff_cookie") {
      clearStaffSessionCookie(res);
    }
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

router.post("/change-password", requireAuth, requireCsrf, async (req, res, next) => {
  try {
    const currentPassword =
      typeof req.body.currentPassword === "string" ? req.body.currentPassword : "";
    const newPassword = typeof req.body.newPassword === "string" ? req.body.newPassword : "";

    const minLength = req.auth.user.role === "admin" ? 8 : 6;
    if (!currentPassword || newPassword.length < minLength || newPassword.length > 128) {
      return res.status(400).json({
        error: `New password must be between ${minLength} and 128 characters.`
      });
    }

    if (currentPassword === newPassword) {
      return res.status(400).json({
        error: "New password must be different from your current password."
      });
    }

    const userRes = await pool.query("SELECT id, password_hash FROM users WHERE id = $1", [
      req.auth.user.id
    ]);
    if (userRes.rowCount === 0) {
      return res.status(404).json({ error: "Account not found." });
    }

    const matches = await bcrypt.compare(currentPassword, userRes.rows[0].password_hash);
    if (!matches) {
      return res.status(401).json({ error: "Current password is incorrect." });
    }

    const newHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    await pool.query(
      "UPDATE users SET password_hash = $1, must_change_password = FALSE, updated_at = NOW() WHERE id = $2",
      [newHash, req.auth.user.id]
    );

    // Regenerate session after password change and invalidate all other sessions
    await deleteAllUserSessions(req.auth.user.id);
    const newSession = await createSession(req.auth.user.id, req, { role: req.auth.user.role });
    if (req.auth.user.role !== "admin") {
      setSessionCookie(res, newSession.rawToken, newSession.expiresAt);
    }

    const payload = {
      ok: true,
      csrfToken: newSession.csrfToken,
      user: {
        ...req.auth.user,
        mustChangePassword: false
      }
    };
    if (req.auth.user.role === "admin") {
      payload.adminToken = newSession.rawToken;
    }

    return res.json(payload);
  } catch (err) {
    return next(err);
  }
});

router.post("/forgot-password", forgotPasswordLimiter, async (req, res, next) => {
  try {
    const email = sanitizeText(req.body.email, 255).toLowerCase();
    const role = req.body.role === "admin" ? "admin" : "student";

    const isValidIdentifier = role === "admin" ? email.length >= 2 : isValidEmail(email);
    if (!isValidIdentifier) {
      return res.status(400).json({ error: "Please enter a valid account identifier." });
    }

    const genericMessage =
      "If an account with that email exists, a password reset token has been generated.";

    const userRes = await pool.query(
      "SELECT id, role FROM users WHERE email = $1 AND role = $2",
      [email, role]
    );

    if (userRes.rowCount === 0) {
      return res.json({ message: genericMessage });
    }

    const user = userRes.rows[0];
    const rawResetToken = generateRandomToken(24);
    const tokenHash = sha256(rawResetToken);
    const ttlMinutes = Math.max(5, Number(process.env.RESET_TOKEN_TTL_MINUTES) || 30);
    const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);

    await pool.query(
      `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
       VALUES ($1, $2, $3)`,
      [user.id, tokenHash, expiresAt]
    );

    const payload = { message: genericMessage };
    if (process.env.NODE_ENV !== "production") {
      payload.devResetToken = rawResetToken;
      payload.expiresInMinutes = ttlMinutes;
    }

    return res.json(payload);
  } catch (err) {
    return next(err);
  }
});

router.post("/reset-password", resetPasswordLimiter, async (req, res, next) => {
  try {
    const token = typeof req.body.token === "string" ? req.body.token.trim() : "";
    const newPassword = typeof req.body.newPassword === "string" ? req.body.newPassword : "";

    if (!token || token.length < 16) {
      return res.status(400).json({ error: "Invalid or expired reset token." });
    }

    const tokenHash = sha256(token);
    const client = await pool.connect();
    try {
      const tokenRes = await client.query(
        `SELECT prt.id, prt.user_id, u.role
         FROM password_reset_tokens prt
         JOIN users u ON u.id = prt.user_id
         WHERE prt.token_hash = $1 AND prt.used_at IS NULL AND prt.expires_at > NOW()`,
        [tokenHash]
      );

      if (tokenRes.rowCount === 0) {
        return res.status(400).json({ error: "Invalid or expired reset token." });
      }

      const row = tokenRes.rows[0];
      const minLength = row.role === "admin" ? 8 : 6;
      if (newPassword.length < minLength || newPassword.length > 128) {
        return res.status(400).json({
          error: `New password must be between ${minLength} and 128 characters.`
        });
      }

      const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);

      await client.query("BEGIN");
      await client.query(
        "UPDATE users SET password_hash = $1, must_change_password = FALSE, updated_at = NOW() WHERE id = $2",
        [passwordHash, row.user_id]
      );
      await client.query("UPDATE password_reset_tokens SET used_at = NOW() WHERE id = $1", [
        row.id
      ]);
      await client.query("COMMIT");

      await deleteAllUserSessions(row.user_id);

      return res.json({
        ok: true,
        message: "Password has been reset successfully. Please sign in."
      });
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
