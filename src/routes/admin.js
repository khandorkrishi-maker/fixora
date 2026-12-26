const express = require("express");
const QRCode = require("qrcode");
const pool = require("../db/pool");
const {
  requireAuth,
  requireRole,
  requirePasswordChanged,
  requireCsrf
} = require("../middleware/auth");
const { sanitizeText, generateRandomToken, sha256 } = require("../utils/security");
const { encryptToken, decryptToken, buildQrReportUrl } = require("../utils/qrCrypto");
const { createNotification } = require("../services/notificationService");
const { invalidateSessionCacheByUser } = require("../services/sessionService");
const {
  COMPLAINT_STATUSES,
  MAINTENANCE_TEAMS,
  STAFF_TEAMS,
  PRIORITY_POINTS,
  LOCATION_AREA_TYPES
} = require("../utils/constants");
const {
  DATASETS,
  parseReportFilters,
  queryDataset,
  toCsvString,
  buildZipBuffer
} = require("../utils/csvExport");
const { getCached, setCached, invalidatePrefix } = require("../utils/cache");

const router = express.Router();

router.use(requireAuth, requireRole("admin"), requirePasswordChanged);

function mapAdminComplaint(row) {
  return {
    id: String(row.id),
    studentId: String(row.student_id),
    studentName: row.student_name,
    rollNo: row.enrollment_no || "",
    department: row.student_department || "",
    category: row.category,
    priority: row.priority,
    location: row.location,
    locationId: row.location_id ? String(row.location_id) : "",
    submissionSource: row.submission_source || "Manual",
    title: row.title,
    description: row.description,
    status: row.status,
    assignedTo: row.assigned_to || "Unassigned",
    adminRemark: row.admin_remark || "",
    photoData: row.photo_data || "",
    resolvedByStaffId: row.resolved_by_staff_id ? String(row.resolved_by_staff_id) : "",
    resolvedByName: row.resolved_by_name || "",
    claimedByStaffId: row.claimed_by_staff_id ? String(row.claimed_by_staff_id) : "",
    claimedByName: row.claimed_by_name || "",
    resolvedAt: row.resolved_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

router.get("/profile", (req, res) => {
  return res.json({ profile: req.auth.user });
});

router.get("/students", async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT
         u.id,
         u.name,
         u.email,
         u.created_at,
         sp.enrollment_no,
         sp.course,
         sp.semester,
         sp.department,
         COUNT(c.id)::int AS total_complaints,
         COUNT(c.id) FILTER (WHERE c.status <> 'Resolved')::int AS open_complaints,
         COUNT(c.id) FILTER (WHERE c.status = 'Resolved')::int AS resolved_complaints
       FROM users u
       JOIN student_profiles sp ON sp.user_id = u.id
       LEFT JOIN complaints c ON c.student_id = u.id
       WHERE u.role = 'student'
       GROUP BY u.id, sp.user_id
       ORDER BY u.created_at DESC`
    );

    const students = result.rows.map((row) => ({
      id: String(row.id),
      name: row.name,
      email: row.email,
      rollNo: row.enrollment_no,
      course: row.course || "",
      semester: row.semester || "",
      department: row.department,
      createdAt: row.created_at,
      totalComplaints: row.total_complaints,
      openComplaints: row.open_complaints,
      resolvedComplaints: row.resolved_complaints
    }));

    return res.json({ students });
  } catch (err) {
    return next(err);
  }
});

/* =========================================================
   COMPLAINTS MANAGEMENT + TRANSACTIONAL POINTS LEDGER
   ========================================================= */
router.get("/complaints", async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT
         c.id,
         c.student_id,
         c.category,
         c.priority,
         c.location,
         c.location_id,
         c.submission_source,
         c.title,
         c.description,
         c.status,
         c.assigned_to,
         c.admin_remark,
         c.resolved_by_staff_id,
         c.claimed_by_staff_id,
         c.resolved_at,
         c.created_at,
         c.updated_at,
         u.name AS student_name,
         sp.enrollment_no,
         sp.department AS student_department,
         ms.full_name AS resolved_by_name,
         msc.full_name AS claimed_by_name
       FROM complaints c
       JOIN users u ON u.id = c.student_id
       LEFT JOIN student_profiles sp ON sp.user_id = u.id
       LEFT JOIN maintenance_staff ms ON ms.id = c.resolved_by_staff_id
       LEFT JOIN maintenance_staff msc ON msc.id = c.claimed_by_staff_id
       ORDER BY c.created_at DESC, c.id DESC`
    );

    return res.json({ complaints: result.rows.map(mapAdminComplaint) });
  } catch (err) {
    return next(err);
  }
});

router.get("/complaints/:id", async (req, res, next) => {
  try {
    const id = req.params.id;
    if (!/^\d+$/.test(id)) {
      return res.status(400).json({ error: "Invalid complaint ID." });
    }

    const [resComplaint, historyRes] = await Promise.all([
      pool.query(
        `SELECT
           c.*,
           u.name AS student_name,
           sp.enrollment_no,
           sp.department AS student_department,
           ms.full_name AS resolved_by_name
         FROM complaints c
         JOIN users u ON u.id = c.student_id
         LEFT JOIN student_profiles sp ON sp.user_id = u.id
         LEFT JOIN maintenance_staff ms ON ms.id = c.resolved_by_staff_id
         WHERE c.id = $1`,
        [id]
      ),
      pool.query(
        `SELECT id, status, assigned_to, remark, changed_at
         FROM complaint_status_history
         WHERE complaint_id = $1
         ORDER BY changed_at ASC, id ASC`,
        [id]
      )
    ]);
    if (resComplaint.rowCount === 0) {
      return res.status(404).json({ error: "Complaint not found." });
    }

    return res.json({
      complaint: mapAdminComplaint(resComplaint.rows[0]),
      history: historyRes.rows.map((h) => ({
        id: String(h.id),
        status: h.status,
        assignedTo: h.assigned_to,
        remark: h.remark,
        changedAt: h.changed_at
      }))
    });
  } catch (err) {
    return next(err);
  }
});

router.patch("/complaints/:id", requireCsrf, async (req, res, next) => {
  try {
    const id = req.params.id;
    if (!/^\d+$/.test(id)) {
      return res.status(400).json({ error: "Invalid complaint ID." });
    }

    const body = req.body && typeof req.body === "object" ? req.body : {};
    const status = sanitizeText(body.status, 20);
    const assignedTo = sanitizeText(body.assignedTo, 100) || "Unassigned";
    const adminRemark = sanitizeText(body.adminRemark, 1000);
    const rawResolverId =
      body.resolvedByStaffId !== undefined && body.resolvedByStaffId !== null
        ? String(body.resolvedByStaffId).trim()
        : "";

    if (!COMPLAINT_STATUSES.includes(status)) {
      return res.status(400).json({ error: "Invalid complaint status." });
    }
    if (!MAINTENANCE_TEAMS.includes(assignedTo)) {
      return res.status(400).json({ error: "Invalid maintenance team." });
    }

    if (status === "Resolved" && !/^\d+$/.test(rawResolverId)) {
      return res.status(400).json({
        error: "Please select the maintenance staff member who resolved this complaint."
      });
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const existingRes = await client.query(
        "SELECT * FROM complaints WHERE id = $1 FOR UPDATE",
        [id]
      );
      if (existingRes.rowCount === 0) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "Complaint not found." });
      }
      const existing = existingRes.rows[0];
      const pointsForPriority = PRIORITY_POINTS[existing.priority] || 10;

      let nextResolvedById = existing.resolved_by_staff_id;
      let nextResolvedAt = existing.resolved_at;

      if (status === "Resolved") {
        const resolverIdNum = parseInt(rawResolverId, 10);
        const staffRes = await client.query(
          "SELECT id, full_name, is_active FROM maintenance_staff WHERE id = $1",
          [resolverIdNum]
        );
        if (staffRes.rowCount === 0) {
          await client.query("ROLLBACK");
          return res.status(400).json({ error: "Selected maintenance staff member does not exist." });
        }
        const staff = staffRes.rows[0];
        if (!staff.is_active && existing.resolved_by_staff_id !== staff.id) {
          await client.query("ROLLBACK");
          return res.status(400).json({
            error: "Inactive staff members cannot be assigned to new complaint resolutions."
          });
        }

        // Check if points are currently awarded for this complaint
        const netRes = await client.query(
          "SELECT COALESCE(SUM(points), 0)::int AS net_points FROM staff_points_ledger WHERE complaint_id = $1",
          [existing.id]
        );
        const currentNetPoints = netRes.rows[0].net_points;

        if (existing.status !== "Resolved" || currentNetPoints === 0) {
          // Award points once for this resolution
          await client.query(
            `INSERT INTO staff_points_ledger
               (staff_id, complaint_id, complaint_ref_id, points, transaction_type, reason, created_by_user_id)
             VALUES ($1, $2, $3, $4, 'Complaint Resolved', $5, $6)`,
            [
              staff.id,
              existing.id,
              existing.id,
              pointsForPriority,
              `Resolved ${existing.priority}-priority complaint #${existing.id}: ${existing.title}`,
              req.auth.user.id
            ]
          );
          nextResolvedById = staff.id;
          nextResolvedAt = new Date();
        } else if (existing.resolved_by_staff_id && existing.resolved_by_staff_id !== staff.id) {
          // Reassign resolver on an already resolved complaint: reverse previous + award new
          await client.query(
            `INSERT INTO staff_points_ledger
               (staff_id, complaint_id, complaint_ref_id, points, transaction_type, reason, created_by_user_id)
             VALUES ($1, $2, $3, $4, 'Administrative Correction', $5, $6)`,
            [
              existing.resolved_by_staff_id,
              existing.id,
              existing.id,
              -currentNetPoints,
              `Resolver reassigned on complaint #${existing.id}`,
              req.auth.user.id
            ]
          );
          await client.query(
            `INSERT INTO staff_points_ledger
               (staff_id, complaint_id, complaint_ref_id, points, transaction_type, reason, created_by_user_id)
             VALUES ($1, $2, $3, $4, 'Complaint Resolved', $5, $6)`,
            [
              staff.id,
              existing.id,
              existing.id,
              pointsForPriority,
              `Resolved ${existing.priority}-priority complaint #${existing.id}: ${existing.title}`,
              req.auth.user.id
            ]
          );
          nextResolvedById = staff.id;
          nextResolvedAt = new Date();
        }
        // If already Resolved with same staff_id, idempotent: do NOT award duplicate points!
      } else {
        // Transitioning to Pending or In Progress: if previously Resolved, reverse awarded points
        if (existing.status === "Resolved" && existing.resolved_by_staff_id) {
          const netRes = await client.query(
            `SELECT COALESCE(SUM(points), 0)::int AS net_points
             FROM staff_points_ledger
             WHERE complaint_id = $1 AND staff_id = $2`,
            [existing.id, existing.resolved_by_staff_id]
          );
          const awarded = netRes.rows[0].net_points;
          if (awarded > 0) {
            await client.query(
              `INSERT INTO staff_points_ledger
                 (staff_id, complaint_id, complaint_ref_id, points, transaction_type, reason, created_by_user_id)
               VALUES ($1, $2, $3, $4, 'Complaint Reopened', $5, $6)`,
              [
                existing.resolved_by_staff_id,
                existing.id,
                existing.id,
                -awarded,
                `Points reversed: complaint #${existing.id} reopened to ${status}`,
                req.auth.user.id
              ]
            );
          }
        }
        nextResolvedById = null;
        nextResolvedAt = null;
      }

      const updateRes = await client.query(
        `UPDATE complaints
         SET status = $1,
             assigned_to = $2,
             admin_remark = $3,
             resolved_by_staff_id = $4,
             resolved_at = $5,
             updated_at = NOW()
         WHERE id = $6
         RETURNING *`,
        [status, assignedTo, adminRemark, nextResolvedById, nextResolvedAt, id]
      );

      const updated = updateRes.rows[0];
      await client.query(
        `INSERT INTO complaint_status_history
           (complaint_id, status, assigned_to, remark, changed_by_user_id, changed_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [updated.id, status, assignedTo, adminRemark, req.auth.user.id, updated.updated_at]
      );

      const joinedRes = await client.query(
        `SELECT
           c.*,
           u.name AS student_name,
           sp.enrollment_no,
           sp.department AS student_department,
           ms.full_name AS resolved_by_name
         FROM complaints c
         JOIN users u ON u.id = c.student_id
         LEFT JOIN student_profiles sp ON sp.user_id = u.id
         LEFT JOIN maintenance_staff ms ON ms.id = c.resolved_by_staff_id
         WHERE c.id = $1`,
        [id]
      );

      const joinedRow = joinedRes.rows[0];

      if (existing.status !== status) {
        let statusTitle = `Complaint #${updated.id} Updated`;
        let statusMsg = `Your complaint "${updated.title}" is now ${status}.`;
        if (status === "Resolved") {
          statusTitle = `Complaint #${updated.id} Resolved`;
          statusMsg = `Your complaint "${updated.title}" has been marked as Resolved.`;
        } else if (existing.status === "Resolved" && status === "Pending") {
          statusTitle = `Complaint #${updated.id} Reopened`;
          statusMsg = `Your complaint "${updated.title}" was returned to Pending for further review.`;
        } else if (status === "In Progress") {
          statusTitle = `Complaint #${updated.id} In Progress`;
          statusMsg = `Work has started on "${updated.title}".`;
        }
        await createNotification(client, {
          recipientUserId: existing.student_id,
          recipientRole: "student",
          title: statusTitle,
          message: statusMsg,
          type: "status_updated",
          relatedComplaintId: updated.id
        });
      }

      if (existing.assigned_to !== assignedTo && assignedTo !== "Unassigned") {
        await createNotification(client, {
          recipientUserId: existing.student_id,
          recipientRole: "student",
          title: `Team Assigned to #${updated.id}`,
          message: `${assignedTo} has been assigned to "${updated.title}".`,
          type: "team_assigned",
          relatedComplaintId: updated.id
        });
      }

      if (adminRemark && (existing.admin_remark || "") !== adminRemark) {
        await createNotification(client, {
          recipientUserId: existing.student_id,
          recipientRole: "student",
          title: `Admin Remark on #${updated.id}`,
          message: adminRemark,
          type: "admin_remark",
          relatedComplaintId: updated.id
        });
      }

      if (
        status === "Resolved" &&
        nextResolvedById &&
        existing.resolved_by_staff_id !== nextResolvedById &&
        joinedRow.resolved_by_name
      ) {
        await createNotification(client, {
          recipientUserId: existing.student_id,
          recipientRole: "student",
          title: `Resolver Assigned for #${updated.id}`,
          message: `${joinedRow.resolved_by_name} resolved your complaint "${updated.title}".`,
          type: "resolver_assigned",
          relatedComplaintId: updated.id
        });
      }

      await client.query("COMMIT");
      invalidatePrefix("leaderboard:");
      invalidatePrefix("staff:");
      invalidatePrefix("locations:");
      invalidatePrefix("campus_heroes");
      invalidatePrefix("reports:");
      return res.json({ complaint: mapAdminComplaint(joinedRow) });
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

router.delete("/complaints/:id", requireCsrf, async (req, res, next) => {
  try {
    const id = req.params.id;
    if (!/^\d+$/.test(id)) {
      return res.status(400).json({ error: "Invalid complaint ID." });
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const existingRes = await client.query(
        "SELECT * FROM complaints WHERE id = $1 FOR UPDATE",
        [id]
      );
      if (existingRes.rowCount === 0) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "Complaint not found." });
      }
      const existing = existingRes.rows[0];

      // Reverse any net points awarded for this complaint while preserving ledger history
      const netRows = await client.query(
        `SELECT staff_id, COALESCE(SUM(points), 0)::int AS net_points
         FROM staff_points_ledger
         WHERE complaint_id = $1
         GROUP BY staff_id
         HAVING COALESCE(SUM(points), 0) > 0`,
        [existing.id]
      );

      for (const row of netRows.rows) {
        await client.query(
          `INSERT INTO staff_points_ledger
             (staff_id, complaint_id, complaint_ref_id, points, transaction_type, reason, created_by_user_id)
           VALUES ($1, NULL, $2, $3, 'Complaint Deleted', $4, $5)`,
          [
            row.staff_id,
            existing.id,
            -row.net_points,
            `Points reversed: resolved complaint #${existing.id} was deleted`,
            req.auth.user.id
          ]
        );
      }

      await client.query("DELETE FROM complaints WHERE id = $1", [id]);
      await client.query("COMMIT");
      invalidatePrefix("leaderboard:");
      invalidatePrefix("staff:");
      invalidatePrefix("locations:");
      invalidatePrefix("campus_heroes");
      invalidatePrefix("reports:");
      return res.json({ ok: true });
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

/* =========================================================
   MAINTENANCE STAFF MANAGEMENT
   ========================================================= */
router.get("/staff", async (req, res, next) => {
  try {
    const cached = getCached("staff:all");
    if (cached) {
      return res.json(cached);
    }

    const result = await pool.query(
      `WITH ledger_agg AS (
         SELECT
           staff_id,
           COALESCE(SUM(points), 0)::int AS total_points,
           COALESCE(
             SUM(points) FILTER (
               WHERE date_trunc('month', created_at) = date_trunc('month', NOW())
             ),
             0
           )::int AS current_month_points
         FROM staff_points_ledger
         GROUP BY staff_id
       ),
       complaint_agg AS (
         SELECT
           s.id AS staff_id,
           COUNT(c.id) FILTER (WHERE c.status = 'Resolved')::int AS resolved_count,
           COUNT(c.id)::int AS assigned_count
         FROM maintenance_staff s
         LEFT JOIN complaints c
           ON c.resolved_by_staff_id = s.id OR c.claimed_by_staff_id = s.id
         GROUP BY s.id
       )
       SELECT
         ms.id,
         ms.user_id,
         ms.staff_code,
         ms.full_name,
         ms.team,
         ms.employee_id,
         ms.email,
         ms.mobile_number,
         ms.contact_details,
         ms.is_active,
         ms.approval_status,
         ms.created_at,
         ms.updated_at,
         COALESCE(la.total_points, 0)::int AS total_points,
         COALESCE(la.current_month_points, 0)::int AS current_month_points,
         COALESCE(ca.resolved_count, 0)::int AS resolved_count,
         COALESCE(ca.assigned_count, 0)::int AS assigned_count
       FROM maintenance_staff ms
       LEFT JOIN ledger_agg la ON la.staff_id = ms.id
       LEFT JOIN complaint_agg ca ON ca.staff_id = ms.id
       ORDER BY
         CASE ms.approval_status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END,
         ms.is_active DESC,
         total_points DESC,
         ms.full_name ASC`
    );

    const staff = result.rows.map((r) => ({
      id: String(r.id),
      staffCode: r.staff_code || `FIX-STAFF-${String(r.id).padStart(4, "0")}`,
      fullName: r.full_name,
      team: r.team,
      employeeId: r.employee_id || "",
      email: r.email || "",
      mobileNumber: r.mobile_number || "",
      contactDetails: r.contact_details || "",
      isActive: Boolean(r.is_active),
      approvalStatus: r.approval_status || "approved",
      hasUserAccount: Boolean(r.user_id),
      totalPoints: r.total_points,
      currentMonthPoints: r.current_month_points,
      resolvedCount: r.resolved_count,
      assignedCount: r.assigned_count,
      createdAt: r.created_at,
      updatedAt: r.updated_at
    }));

    const payload = { staff };
    setCached("staff:all", payload, 15000);
    return res.json(payload);
  } catch (err) {
    return next(err);
  }
});

router.post("/staff", requireCsrf, async (req, res, next) => {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const fullName = sanitizeText(body.fullName, 150);
    const team = sanitizeText(body.team, 100);
    const employeeId = sanitizeText(body.employeeId, 60) || null;
    const contactDetails = sanitizeText(body.contactDetails, 200);

    if (!fullName || fullName.length < 2) {
      return res.status(400).json({ error: "Staff full name must be at least 2 characters." });
    }
    if (!STAFF_TEAMS.includes(team)) {
      return res.status(400).json({ error: "Please select a valid maintenance team." });
    }

    const dupNameRes = await pool.query(
      "SELECT id FROM maintenance_staff WHERE LOWER(full_name) = LOWER($1) AND LOWER(team) = LOWER($2)",
      [fullName, team]
    );
    if (dupNameRes.rowCount > 0) {
      return res.status(409).json({
        error: "A staff member with this name already exists in this team."
      });
    }

    const insertRes = await pool.query(
      `INSERT INTO maintenance_staff
         (full_name, team, employee_id, contact_details, staff_code, is_active, approval_status)
       VALUES ($1, $2, $3, $4, 'FIX-STAFF-' || LPAD(nextval('staff_code_seq')::text, 4, '0'), TRUE, 'approved')
       RETURNING *`,
      [fullName, team, employeeId, contactDetails]
    );

    const r = insertRes.rows[0];
    invalidatePrefix("staff:");
    invalidatePrefix("leaderboard:");
    invalidatePrefix("campus_heroes");
    invalidatePrefix("reports:");
    return res.status(201).json({
      staff: {
        id: String(r.id),
        staffCode: r.staff_code,
        fullName: r.full_name,
        team: r.team,
        employeeId: r.employee_id || "",
        contactDetails: r.contact_details || "",
        isActive: Boolean(r.is_active),
        approvalStatus: r.approval_status || "approved",
        totalPoints: 0,
        currentMonthPoints: 0,
        resolvedCount: 0,
        assignedCount: 0,
        createdAt: r.created_at,
        updatedAt: r.updated_at
      }
    });
  } catch (err) {
    if (err.code === "23505") {
      return res.status(409).json({
        error:
          err.constraint === "uq_maintenance_staff_name_team_lower"
            ? "A staff member with this name already exists in this team."
            : "A staff member with this Employee ID already exists."
      });
    }
    return next(err);
  }
});

router.post("/staff/:id/approval", requireCsrf, async (req, res, next) => {
  try {
    const id = req.params.id;
    if (!/^\d+$/.test(id)) {
      return res.status(400).json({ error: "Invalid staff ID." });
    }
    const action = sanitizeText(req.body && req.body.action, 20).toLowerCase();
    if (action !== "approve" && action !== "reject") {
      return res.status(400).json({ error: "Action must be 'approve' or 'reject'." });
    }

    const nextApproval = action === "approve" ? "approved" : "rejected";
    const nextActive = action === "approve";

    const upd = await pool.query(
      `UPDATE maintenance_staff
       SET approval_status = $1,
           is_active = $2,
           approved_by_user_id = $3,
           approved_at = NOW(),
           updated_at = NOW()
       WHERE id = $4
       RETURNING *`,
      [nextApproval, nextActive, req.auth.user.id, id]
    );
    if (upd.rowCount === 0) {
      return res.status(404).json({ error: "Staff member not found." });
    }
    const r = upd.rows[0];
    if (r.user_id) {
      invalidateSessionCacheByUser(r.user_id);
      if (action === "approve") {
        await createNotification(pool, {
          recipientUserId: r.user_id,
          recipientRole: "staff",
          title: "Staff Account Approved",
          message: `Welcome to FIXORA! Your Staff ID ${r.staff_code} is approved. You can now claim complaints.`,
          type: "general",
          relatedComplaintId: null
        }).catch(() => {});
      }
    }
    invalidatePrefix("staff:");
    invalidatePrefix("leaderboard:");
    invalidatePrefix("campus_heroes");
    invalidatePrefix("reports:");

    return res.json({
      staff: {
        id: String(r.id),
        staffCode: r.staff_code,
        fullName: r.full_name,
        approvalStatus: r.approval_status,
        isActive: Boolean(r.is_active)
      }
    });
  } catch (err) {
    return next(err);
  }
});

router.patch("/staff/:id", requireCsrf, async (req, res, next) => {
  try {
    const id = req.params.id;
    if (!/^\d+$/.test(id)) {
      return res.status(400).json({ error: "Invalid staff ID." });
    }

    const body = req.body && typeof req.body === "object" ? req.body : {};
    const existingRes = await pool.query("SELECT * FROM maintenance_staff WHERE id = $1", [id]);
    if (existingRes.rowCount === 0) {
      return res.status(404).json({ error: "Staff member not found." });
    }
    const existing = existingRes.rows[0];

    const fullName =
      body.fullName !== undefined ? sanitizeText(body.fullName, 150) : existing.full_name;
    const team = body.team !== undefined ? sanitizeText(body.team, 100) : existing.team;
    const employeeId =
      body.employeeId !== undefined
        ? sanitizeText(body.employeeId, 60) || null
        : existing.employee_id;
    const contactDetails =
      body.contactDetails !== undefined
        ? sanitizeText(body.contactDetails, 200)
        : existing.contact_details;
    const isActive =
      body.isActive !== undefined ? Boolean(body.isActive) : Boolean(existing.is_active);

    if (!fullName || fullName.length < 2) {
      return res.status(400).json({ error: "Staff full name must be at least 2 characters." });
    }
    if (!STAFF_TEAMS.includes(team)) {
      return res.status(400).json({ error: "Please select a valid maintenance team." });
    }

    const dupNameRes = await pool.query(
      "SELECT id FROM maintenance_staff WHERE LOWER(full_name) = LOWER($1) AND LOWER(team) = LOWER($2) AND id <> $3",
      [fullName, team, id]
    );
    if (dupNameRes.rowCount > 0) {
      return res.status(409).json({
        error: "A staff member with this name already exists in this team."
      });
    }

    const updateRes = await pool.query(
      `UPDATE maintenance_staff
       SET full_name = $1,
           team = $2,
           employee_id = $3,
           contact_details = $4,
           is_active = $5,
           updated_at = NOW()
       WHERE id = $6
       RETURNING *`,
      [fullName, team, employeeId, contactDetails, isActive, id]
    );

    const r = updateRes.rows[0];
    invalidatePrefix("staff:");
    invalidatePrefix("leaderboard:");
    invalidatePrefix("campus_heroes");
    invalidatePrefix("reports:");
    return res.json({
      staff: {
        id: String(r.id),
        fullName: r.full_name,
        team: r.team,
        employeeId: r.employee_id || "",
        contactDetails: r.contact_details || "",
        isActive: Boolean(r.is_active),
        createdAt: r.created_at,
        updatedAt: r.updated_at
      }
    });
  } catch (err) {
    if (err.code === "23505") {
      return res.status(409).json({
        error:
          err.constraint === "uq_maintenance_staff_name_team_lower"
            ? "A staff member with this name already exists in this team."
            : "A staff member with this Employee ID already exists."
      });
    }
    return next(err);
  }
});

/* =========================================================
   INDIVIDUAL STAFF PERFORMANCE & POINTS LEDGER
   ========================================================= */
router.get("/staff/:id/performance", async (req, res, next) => {
  try {
    const id = req.params.id;
    if (!/^\d+$/.test(id)) {
      return res.status(400).json({ error: "Invalid staff ID." });
    }

    const staffRes = await pool.query("SELECT * FROM maintenance_staff WHERE id = $1", [id]);
    if (staffRes.rowCount === 0) {
      return res.status(404).json({ error: "Staff member not found." });
    }
    const s = staffRes.rows[0];

    const statsRes = await pool.query(
      `SELECT
         COALESCE(SUM(l.points), 0)::int AS total_points,
         COALESCE(
           SUM(l.points) FILTER (
             WHERE date_trunc('month', l.created_at) = date_trunc('month', NOW())
           ),
           0
         )::int AS current_month_points
       FROM staff_points_ledger l
       WHERE l.staff_id = $1`,
      [id]
    );

    const compStatsRes = await pool.query(
      `SELECT
         COUNT(*)::int AS total_resolved,
         COUNT(*) FILTER (WHERE priority = 'Low')::int AS low_resolved,
         COUNT(*) FILTER (WHERE priority = 'Medium')::int AS medium_resolved,
         COUNT(*) FILTER (WHERE priority = 'High')::int AS high_resolved,
         COUNT(*) FILTER (
           WHERE date_trunc('month', COALESCE(resolved_at, updated_at)) = date_trunc('month', NOW())
         )::int AS month_resolved
       FROM complaints
       WHERE resolved_by_staff_id = $1 AND status = 'Resolved'`,
      [id]
    );

    const ledgerRes = await pool.query(
      `SELECT id, staff_id, complaint_id, complaint_ref_id, points, transaction_type, reason, created_at
       FROM staff_points_ledger
       WHERE staff_id = $1
       ORDER BY created_at DESC, id DESC`,
      [id]
    );

    const st = statsRes.rows[0];
    const cs = compStatsRes.rows[0];

    return res.json({
      staff: {
        id: String(s.id),
        fullName: s.full_name,
        team: s.team,
        employeeId: s.employee_id || "",
        contactDetails: s.contact_details || "",
        isActive: Boolean(s.is_active)
      },
      performance: {
        totalPoints: st.total_points,
        currentMonthPoints: st.current_month_points,
        totalResolved: cs.total_resolved,
        monthResolved: cs.month_resolved,
        lowResolved: cs.low_resolved,
        mediumResolved: cs.medium_resolved,
        highResolved: cs.high_resolved
      },
      transactions: ledgerRes.rows.map((t) => ({
        id: String(t.id),
        staffId: String(t.staff_id),
        complaintId: t.complaint_id ? String(t.complaint_id) : "",
        complaintRefId: String(t.complaint_ref_id),
        points: t.points,
        transactionType: t.transaction_type,
        reason: t.reason,
        createdAt: t.created_at
      }))
    });
  } catch (err) {
    return next(err);
  }
});

/* =========================================================
   ADMIN LEADERBOARD & DASHBOARD PERFORMANCE SUMMARY
   ========================================================= */
router.get("/leaderboard", async (req, res, next) => {
  try {
    const period = sanitizeText(req.query.period, 20) || "all";
    const search = sanitizeText(req.query.search, 100).toLowerCase();
    const team = sanitizeText(req.query.team, 100);
    const lbCacheKey = `leaderboard:${period}:${search}:${team}`;
    const cached = getCached(lbCacheKey);
    if (cached) {
      return res.json(cached);
    }

    let ledgerFilter = "TRUE";
    let complaintMonthFilter = "TRUE";
    if (period === "this_month") {
      ledgerFilter = "date_trunc('month', l.created_at) = date_trunc('month', NOW())";
      complaintMonthFilter =
        "date_trunc('month', COALESCE(c.resolved_at, c.updated_at)) = date_trunc('month', NOW())";
    } else if (period === "prev_month") {
      ledgerFilter =
        "date_trunc('month', l.created_at) = date_trunc('month', NOW() - INTERVAL '1 month')";
      complaintMonthFilter =
        "date_trunc('month', COALESCE(c.resolved_at, c.updated_at)) = date_trunc('month', NOW() - INTERVAL '1 month')";
    }

    const params = [];
    const where = ["ms.is_active = TRUE"];
    if (team && team !== "All") {
      params.push(team);
      where.push(`ms.team = $${params.length}`);
    }
    if (search) {
      params.push(`%${search}%`);
      where.push(`ms.full_name ILIKE $${params.length}`);
    }

    const result = await pool.query(
      `WITH ledger_agg AS (
         SELECT
           staff_id,
           COALESCE(SUM(points), 0)::int AS all_time_points,
           COALESCE(
             SUM(points) FILTER (
               WHERE date_trunc('month', created_at) = date_trunc('month', NOW())
             ),
             0
           )::int AS current_month_points,
           COALESCE(SUM(points) FILTER (WHERE ${ledgerFilter.replace(/l\./g, "")}), 0)::int AS period_points
         FROM staff_points_ledger
         GROUP BY staff_id
       ),
       complaint_agg AS (
         SELECT
           resolved_by_staff_id AS staff_id,
           COUNT(*) FILTER (WHERE status = 'Resolved')::int AS total_resolved,
           COUNT(*) FILTER (WHERE status = 'Resolved' AND ${complaintMonthFilter.replace(/c\./g, "")})::int AS period_resolved
         FROM complaints
         WHERE resolved_by_staff_id IS NOT NULL
         GROUP BY resolved_by_staff_id
       )
       SELECT
         ms.id,
         ms.full_name,
         ms.team,
         ms.is_active,
         COALESCE(la.all_time_points, 0)::int AS all_time_points,
         COALESCE(la.current_month_points, 0)::int AS current_month_points,
         COALESCE(la.period_points, 0)::int AS period_points,
         COALESCE(ca.total_resolved, 0)::int AS total_resolved,
         COALESCE(ca.period_resolved, 0)::int AS period_resolved
       FROM maintenance_staff ms
       LEFT JOIN ledger_agg la ON la.staff_id = ms.id
       LEFT JOIN complaint_agg ca ON ca.staff_id = ms.id
       WHERE ${where.join(" AND ")}
       ORDER BY period_points DESC, period_resolved DESC, all_time_points DESC, ms.full_name ASC`,
      params
    );

    const summaryRes = await pool.query(
      `SELECT
         (SELECT COUNT(*)::int FROM maintenance_staff WHERE is_active = TRUE) AS active_staff,
         (SELECT COALESCE(SUM(points), 0)::int FROM staff_points_ledger) AS total_points_awarded,
         (SELECT COUNT(*)::int FROM complaints
          WHERE status = 'Resolved'
            AND date_trunc('month', COALESCE(resolved_at, updated_at)) = date_trunc('month', NOW())
         ) AS resolved_this_month`
    );

    const topAllRes = await pool.query(
      `SELECT
         ms.id,
         ms.full_name,
         ms.team,
         COALESCE(SUM(l.points), 0)::int AS points
       FROM maintenance_staff ms
       LEFT JOIN staff_points_ledger l ON l.staff_id = ms.id
       WHERE ms.is_active = TRUE
       GROUP BY ms.id
       ORDER BY points DESC, ms.full_name ASC
       LIMIT 1`
    );

    const leaderboard = result.rows.map((r, idx) => ({
      rank: idx + 1,
      id: String(r.id),
      fullName: r.full_name,
      team: r.team,
      periodPoints: r.period_points,
      currentMonthPoints: r.current_month_points,
      allTimePoints: r.all_time_points,
      periodResolved: r.period_resolved,
      totalResolved: r.total_resolved
    }));

    const sumRow = summaryRes.rows[0];
    const topRow = topAllRes.rows[0];

    const payload = {
      period,
      leaderboard,
      summary: {
        totalActiveStaff: sumRow.active_staff,
        totalPointsAwarded: sumRow.total_points_awarded,
        resolvedThisMonth: sumRow.resolved_this_month,
        topPerformer: topRow && topRow.points > 0
          ? { id: String(topRow.id), fullName: topRow.full_name, team: topRow.team, points: topRow.points }
          : null
      }
    };
    setCached(lbCacheKey, payload, 15000);
    return res.json(payload);
  } catch (err) {
    return next(err);
  }
});

/* =========================================================
   CAMPUS LOCATIONS & QR CODE MANAGEMENT
   ========================================================= */
function mapLocationRow(row) {
  return {
    id: String(row.id),
    name: row.name,
    building: row.building,
    floor: row.floor,
    areaType: row.area_type,
    description: row.description || "",
    isActive: Boolean(row.is_active),
    totalComplaints: row.total_complaints || 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

router.get("/locations", async (req, res, next) => {
  try {
    const cached = getCached("locations:all");
    if (cached) {
      return res.json(cached);
    }

    const [result, qrSumRes] = await Promise.all([
      pool.query(
        `SELECT
           l.*,
           COUNT(c.id)::int AS total_complaints
         FROM campus_locations l
         LEFT JOIN complaints c ON c.location_id = l.id
         WHERE l.deleted_at IS NULL
         GROUP BY l.id
         ORDER BY l.is_active DESC, l.building ASC, l.name ASC`
      ),
      pool.query(
        "SELECT COUNT(*)::int AS total_qr_complaints FROM complaints WHERE submission_source = 'QR'"
      )
    ]);

    const locations = result.rows.map(mapLocationRow);
    const activeQrCodes = locations.filter((l) => l.isActive).length;

    const payload = {
      locations,
      summary: {
        totalLocations: locations.length,
        activeQrCodes,
        totalQrComplaints: qrSumRes.rows[0].total_qr_complaints
      }
    };
    setCached("locations:all", payload, 15000);
    return res.json(payload);
  } catch (err) {
    return next(err);
  }
});

router.post("/locations", requireCsrf, async (req, res, next) => {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const name = sanitizeText(body.name, 120);
    const building = sanitizeText(body.building, 120);
    const floor = sanitizeText(body.floor, 60);
    const areaType = sanitizeText(body.areaType, 60);
    const description = sanitizeText(body.description, 500);

    if (!name || name.length < 2) {
      return res.status(400).json({ error: "Location name must be at least 2 characters." });
    }
    if (!building || building.length < 2) {
      return res.status(400).json({ error: "Building / Block is required." });
    }
    if (!floor || floor.length < 1) {
      return res.status(400).json({ error: "Floor is required." });
    }
    if (!LOCATION_AREA_TYPES.includes(areaType)) {
      return res.status(400).json({ error: "Please select a valid Area Type." });
    }

    const dupCheck = await pool.query(
      "SELECT id FROM campus_locations WHERE LOWER(name) = LOWER($1) AND LOWER(building) = LOWER($2) AND deleted_at IS NULL",
      [name, building]
    );
    if (dupCheck.rowCount > 0) {
      return res.status(409).json({
        error: "A location with this name already exists in the selected building."
      });
    }

    const rawToken = generateRandomToken(24);
    const tokenHash = sha256(rawToken);
    const tokenEnc = encryptToken(rawToken);

    const insertRes = await pool.query(
      `INSERT INTO campus_locations (name, building, floor, area_type, description, qr_token_hash, qr_token_enc, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE)
       RETURNING *`,
      [name, building, floor, areaType, description, tokenHash, tokenEnc]
    );

    const loc = mapLocationRow({ ...insertRes.rows[0], total_complaints: 0 });
    const qrUrl = buildQrReportUrl(req, rawToken);
    const qrDataUrl = await QRCode.toDataURL(qrUrl, { width: 320, margin: 2 });
    invalidatePrefix("locations:");
    invalidatePrefix("reports:");

    return res.status(201).json({ location: loc, qrUrl, qrDataUrl });
  } catch (err) {
    if (err.code === "23505") {
      return res.status(409).json({
        error: "A location with this name already exists in the selected building."
      });
    }
    return next(err);
  }
});

router.patch("/locations/:id", requireCsrf, async (req, res, next) => {
  try {
    const id = req.params.id;
    if (!/^\d+$/.test(id)) {
      return res.status(400).json({ error: "Invalid location ID." });
    }

    const existingRes = await pool.query("SELECT * FROM campus_locations WHERE id = $1 AND deleted_at IS NULL", [id]);
    if (existingRes.rowCount === 0) {
      return res.status(404).json({ error: "Location not found." });
    }
    const existing = existingRes.rows[0];
    const body = req.body && typeof req.body === "object" ? req.body : {};

    const name = body.name !== undefined ? sanitizeText(body.name, 120) : existing.name;
    const building = body.building !== undefined ? sanitizeText(body.building, 120) : existing.building;
    const floor = body.floor !== undefined ? sanitizeText(body.floor, 60) : existing.floor;
    const areaType = body.areaType !== undefined ? sanitizeText(body.areaType, 60) : existing.area_type;
    const description =
      body.description !== undefined ? sanitizeText(body.description, 500) : existing.description;
    const isActive = body.isActive !== undefined ? Boolean(body.isActive) : Boolean(existing.is_active);

    if (!name || name.length < 2 || !building || !floor || !LOCATION_AREA_TYPES.includes(areaType)) {
      return res.status(400).json({ error: "Please provide valid location details." });
    }

    const dupCheck = await pool.query(
      "SELECT id FROM campus_locations WHERE LOWER(name) = LOWER($1) AND LOWER(building) = LOWER($2) AND id <> $3 AND deleted_at IS NULL",
      [name, building, id]
    );
    if (dupCheck.rowCount > 0) {
      return res.status(409).json({
        error: "Another location with this name already exists in this building."
      });
    }

    const updateRes = await pool.query(
      `UPDATE campus_locations
       SET name = $1, building = $2, floor = $3, area_type = $4, description = $5, is_active = $6, updated_at = NOW()
       WHERE id = $7
       RETURNING *`,
      [name, building, floor, areaType, description, isActive, id]
    );

    invalidatePrefix("locations:");
    invalidatePrefix("reports:");
    return res.json({ location: mapLocationRow(updateRes.rows[0]) });
  } catch (err) {
    if (err.code === "23505") {
      return res.status(409).json({
        error: "Another location with this name already exists in this building."
      });
    }
    return next(err);
  }
});

router.post("/locations/:id/regenerate-qr", requireCsrf, async (req, res, next) => {
  try {
    const id = req.params.id;
    if (!/^\d+$/.test(id)) {
      return res.status(400).json({ error: "Invalid location ID." });
    }

    const rawToken = generateRandomToken(24);
    const tokenHash = sha256(rawToken);
    const tokenEnc = encryptToken(rawToken);

    const updateRes = await pool.query(
      `UPDATE campus_locations
       SET qr_token_hash = $1, qr_token_enc = $2, updated_at = NOW()
       WHERE id = $3 AND deleted_at IS NULL
       RETURNING *`,
      [tokenHash, tokenEnc, id]
    );
    if (updateRes.rowCount === 0) {
      return res.status(404).json({ error: "Location not found." });
    }

    const loc = mapLocationRow(updateRes.rows[0]);
    const qrUrl = buildQrReportUrl(req, rawToken);
    const qrDataUrl = await QRCode.toDataURL(qrUrl, { width: 320, margin: 2 });

    return res.json({ location: loc, qrUrl, qrDataUrl });
  } catch (err) {
    return next(err);
  }
});

router.get("/locations/:id/qr", async (req, res, next) => {
  try {
    const id = req.params.id;
    if (!/^\d+$/.test(id)) {
      return res.status(400).json({ error: "Invalid location ID." });
    }

    const result = await pool.query("SELECT * FROM campus_locations WHERE id = $1 AND deleted_at IS NULL", [id]);
    if (result.rowCount === 0) {
      return res.status(404).json({ error: "Location not found." });
    }
    const row = result.rows[0];
    const rawToken = decryptToken(row.qr_token_enc);
    const qrUrl = buildQrReportUrl(req, rawToken);
    const qrDataUrl = await QRCode.toDataURL(qrUrl, { width: 320, margin: 2 });

    return res.json({
      location: mapLocationRow(row),
      qrUrl,
      qrDataUrl
    });
  } catch (err) {
    return next(err);
  }
});

router.delete("/locations/:id", requireCsrf, async (req, res, next) => {
  const id = req.params.id;
  if (!/^\d+$/.test(id)) {
    return res.status(400).json({ error: "Invalid location ID." });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const locRes = await client.query(
      "SELECT id, name, building, floor, deleted_at FROM campus_locations WHERE id = $1 FOR UPDATE",
      [id]
    );

    if (locRes.rowCount === 0 || locRes.rows[0].deleted_at !== null) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Location not found or already deleted." });
    }

    const loc = locRes.rows[0];
    const cmpRes = await client.query(
      "SELECT COUNT(*)::int AS cnt FROM complaints WHERE location_id = $1",
      [id]
    );
    const complaintCount = cmpRes.rows[0].cnt;

    let deletedMode = "hard";
    if (complaintCount > 0) {
      // Preserve historical complaints while removing location from active listings and invalidating its QR
      deletedMode = "soft";
      const revokedToken = generateRandomToken(24);
      await client.query(
        `UPDATE campus_locations
         SET is_active = FALSE,
             deleted_at = NOW(),
             qr_token_hash = $1,
             qr_token_enc = $2,
             updated_at = NOW()
         WHERE id = $3`,
        [sha256(revokedToken), encryptToken(`REVOKED_${revokedToken}`), id]
      );
    } else {
      await client.query("DELETE FROM campus_locations WHERE id = $1", [id]);
    }

    await client.query("COMMIT");
    invalidatePrefix("locations:");
    invalidatePrefix("reports:");

    return res.json({
      ok: true,
      deletedMode,
      preservedComplaints: complaintCount,
      locationName: loc.name
    });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    return next(err);
  } finally {
    client.release();
  }
});

/* =========================================================
   CENTRALIZED DATA & REPORTS (ADMIN CSV / ZIP EXPORTS)
   ========================================================= */
router.get("/reports/overview", async (req, res, next) => {
  try {
    const cached = getCached("reports:overview");
    if (cached) {
      return res.json(cached);
    }

    const countsRes = await pool.query(`
      SELECT
        (SELECT COUNT(*)::int FROM complaints) AS complaints,
        (SELECT COUNT(*)::int FROM users WHERE role = 'student') AS students,
        (SELECT COUNT(*)::int FROM maintenance_staff) AS staff,
        (SELECT COUNT(*)::int FROM campus_locations WHERE deleted_at IS NULL) AS locations,
        (SELECT COUNT(*)::int FROM maintenance_staff) AS leaderboard,
        (SELECT COUNT(*)::int FROM staff_points_ledger) AS points_history,
        (SELECT COUNT(*)::int FROM complaint_status_history) AS status_history,
        (SELECT COUNT(*)::int FROM notifications) AS notifications
    `);
    const counts = countsRes.rows[0];
    const teamCount = MAINTENANCE_TEAMS.filter((t) => t !== "Unassigned").length;

    const datasetCounts = {
      complaints: counts.complaints,
      students: counts.students,
      staff: counts.staff,
      teams: teamCount,
      locations: counts.locations,
      leaderboard: counts.leaderboard,
      points_history: counts.points_history,
      status_history: counts.status_history,
      notifications: counts.notifications
    };

    const datasets = DATASETS.map((d) => ({
      ...d,
      count: datasetCounts[d.id] || 0
    }));

    const totalRecords = Object.values(datasetCounts).reduce((sum, n) => sum + n, 0);

    const payload = {
      datasets,
      totalDatasets: datasets.length,
      totalRecords
    };
    setCached("reports:overview", payload, 15000);
    return res.json(payload);
  } catch (err) {
    return next(err);
  }
});

router.get("/reports/preview", async (req, res, next) => {
  try {
    const rawDatasets = String(req.query.datasets || req.query.dataset || "complaints")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const validIds = new Set(DATASETS.map((d) => d.id));
    const selectedIds = [...new Set(rawDatasets.filter((id) => validIds.has(id)))];

    if (selectedIds.length === 0) {
      return res.status(400).json({ error: "Please select at least one valid dataset." });
    }

    const filters = parseReportFilters(req.query);
    const results = await Promise.all(selectedIds.map((id) => queryDataset(pool, id, filters)));

    const totalRecords = results.reduce((sum, r) => sum + r.rows.length, 0);
    const today = new Date().toISOString().slice(0, 10);
    const expectedFilename =
      selectedIds.length === 1
        ? results[0].filename
        : `fixora-reports-bundle-${today}.zip`;

    return res.json({
      selectedDatasets: selectedIds.map((id, idx) => ({
        id,
        label: DATASETS.find((d) => d.id === id).label,
        recordCount: results[idx].rows.length,
        filename: results[idx].filename,
        columns: results[idx].headers
      })),
      totalRecords,
      expectedFilename,
      appliedFilters: filters
    });
  } catch (err) {
    return next(err);
  }
});

router.get("/reports/export", async (req, res, next) => {
  try {
    const rawDatasets = String(req.query.datasets || req.query.dataset || "complaints")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const validIds = new Set(DATASETS.map((d) => d.id));
    const selectedIds = [...new Set(rawDatasets.filter((id) => validIds.has(id)))];

    if (selectedIds.length === 0) {
      return res.status(400).json({ error: "Please select at least one valid dataset." });
    }

    const filters = parseReportFilters(req.query);
    const results = await Promise.all(selectedIds.map((id) => queryDataset(pool, id, filters)));

    if (selectedIds.length === 1) {
      const single = results[0];
      const csv = toCsvString(single.headers, single.rows);
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${single.filename}"`);
      return res.send(csv);
    }

    const today = new Date().toISOString().slice(0, 10);
    const zipBuffer = buildZipBuffer(
      results.map((r) => ({
        filename: r.filename,
        content: toCsvString(r.headers, r.rows)
      }))
    );
    res.setHeader("Content-Type", "application/zip");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="fixora-reports-bundle-${today}.zip"`
    );
    return res.send(zipBuffer);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
