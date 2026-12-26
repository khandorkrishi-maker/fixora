const express = require("express");
const pool = require("../db/pool");
const {
  requireAuth,
  requireRole,
  requirePasswordChanged,
  requireCsrf
} = require("../middleware/auth");
const { sanitizeText, sha256, validatePhotoDataUrl } = require("../utils/security");
const { complaintSubmitLimiter } = require("../middleware/rateLimiters");
const { COMPLAINT_CATEGORIES, COMPLAINT_PRIORITIES } = require("../utils/constants");
const { createNotification, notifyAdmins } = require("../services/notificationService");
const { getCached, setCached, invalidatePrefix } = require("../utils/cache");

const router = express.Router();

router.use(requireAuth, requireRole("student"), requirePasswordChanged);

function mapComplaintRow(row) {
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
    resolvedByName: row.resolved_by_name || "",
    resolvedAt: row.resolved_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

router.get("/profile", (req, res) => {
  return res.json({ profile: req.auth.user });
});

router.patch("/profile", requireCsrf, async (req, res, next) => {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const name = sanitizeText(body.name, 150);
    const course = sanitizeText(body.course, 80);
    const semester = sanitizeText(body.semester, 40);

    if (!name || name.length < 2) {
      return res.status(400).json({ error: "Full name must be at least 2 characters." });
    }
    if (!course || course.length < 2) {
      return res.status(400).json({ error: "Course must be at least 2 characters." });
    }
    if (!semester || semester.length < 1) {
      return res.status(400).json({ error: "Semester is required." });
    }

    const department = `${course} - ${semester}`;
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("UPDATE users SET name = $1, updated_at = NOW() WHERE id = $2", [
        name,
        req.auth.user.id
      ]);
      await client.query(
        `UPDATE student_profiles
         SET course = $1, semester = $2, department = $3, updated_at = NOW()
         WHERE user_id = $4`,
        [course, semester, department, req.auth.user.id]
      );
      await client.query("COMMIT");

      const updatedProfile = {
        ...req.auth.user,
        name,
        course,
        semester,
        department
      };
      return res.json({ profile: updatedProfile });
    } catch (err) {
      await client.query("ROLLBACK").catch(() => { });
      throw err;
    } finally {
      client.release();
    }
  } catch (err) {
    return next(err);
  }
});

router.get("/complaints", async (req, res, next) => {
  try {
    const studentId = req.auth.user.id;
    const search = sanitizeText(req.query.search, 100).toLowerCase();
    const status = sanitizeText(req.query.status, 30);
    const category = sanitizeText(req.query.category, 80);
    const priority = sanitizeText(req.query.priority, 20);
    const sort = req.query.sort === "oldest" ? "ASC" : "DESC";
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 50));

    const params = [studentId];
    const where = ["c.student_id = $1"];

    if (status && status !== "All") {
      params.push(status);
      where.push(`c.status = $${params.length}`);
    }
    if (category && category !== "All") {
      params.push(category);
      where.push(`c.category = $${params.length}`);
    }
    if (priority && priority !== "All") {
      params.push(priority);
      where.push(`c.priority = $${params.length}`);
    }
    if (search) {
      params.push(`%${search}%`);
      const idx = params.length;
      where.push(
        `(CAST(c.id AS TEXT) ILIKE $${idx} OR c.title ILIKE $${idx} OR c.location ILIKE $${idx} OR c.category ILIKE $${idx})`
      );
    }

    const whereSql = where.join(" AND ");
    const offset = (page - 1) * limit;
    const listParams = [...params, limit, offset];

    const [statsRes, countRes, listRes] = await Promise.all([
      pool.query(
        `SELECT
           COUNT(*)::int AS total,
           COUNT(*) FILTER (WHERE status = 'Pending')::int AS pending,
           COUNT(*) FILTER (WHERE status = 'In Progress')::int AS in_progress,
           COUNT(*) FILTER (WHERE status = 'Resolved')::int AS resolved
         FROM complaints
         WHERE student_id = $1`,
        [studentId]
      ),
      pool.query(
        `SELECT COUNT(*)::int AS filtered_total FROM complaints c WHERE ${whereSql}`,
        params
      ),
      pool.query(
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
           c.resolved_at,
           c.created_at,
           c.updated_at,
           u.name AS student_name,
           sp.enrollment_no,
           sp.department AS student_department,
           ms.full_name AS resolved_by_name
         FROM complaints c
         JOIN users u ON u.id = c.student_id
         LEFT JOIN student_profiles sp ON sp.user_id = u.id
         LEFT JOIN maintenance_staff ms ON ms.id = c.resolved_by_staff_id
         WHERE ${whereSql}
         ORDER BY c.created_at ${sort}, c.id ${sort}
         LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
        listParams
      )
    ]);

    const statsRow = statsRes.rows[0] || { total: 0, pending: 0, in_progress: 0, resolved: 0 };
    const filteredTotal = countRes.rows[0].filtered_total;

    return res.json({
      complaints: listRes.rows.map(mapComplaintRow),
      stats: {
        total: statsRow.total,
        pending: statsRow.pending,
        inProgress: statsRow.in_progress,
        resolved: statsRow.resolved
      },
      pagination: {
        page,
        limit,
        total: filteredTotal,
        totalPages: Math.max(1, Math.ceil(filteredTotal / limit))
      }
    });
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
         WHERE c.id = $1 AND c.student_id = $2`,
        [id, req.auth.user.id]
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
      complaint: mapComplaintRow(resComplaint.rows[0]),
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

router.post("/complaints", complaintSubmitLimiter, requireCsrf, async (req, res, next) => {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const category = sanitizeText(body.category, 80);
    const priority = sanitizeText(body.priority, 20);
    const qrToken = typeof body.qrToken === "string" ? body.qrToken.trim() : "";
    let location = sanitizeText(body.location, 200);
    let locationId = null;
    let submissionSource = "Manual";
    const title = sanitizeText(body.title, 120);
    const description = sanitizeText(body.description, 2000);
    const photoData = typeof body.photoData === "string" ? body.photoData.trim() : "";

    if (!COMPLAINT_CATEGORIES.includes(category)) {
      return res.status(400).json({ error: "Please select a valid complaint category." });
    }
    if (!COMPLAINT_PRIORITIES.includes(priority)) {
      return res.status(400).json({ error: "Please select a valid priority level." });
    }

    if (qrToken) {
      const locRes = await pool.query(
        "SELECT id, name, building, floor, is_active, deleted_at FROM campus_locations WHERE qr_token_hash = $1",
        [sha256(qrToken)]
      );
      if (locRes.rowCount === 0 || !locRes.rows[0].is_active || locRes.rows[0].deleted_at !== null) {
        return res.status(400).json({
          error:
            "This location QR code is invalid or no longer active. Please contact college administration."
        });
      }
      const loc = locRes.rows[0];
      locationId = loc.id;
      location = `${loc.name} — ${loc.building} (${loc.floor})`;
      submissionSource = "QR";
    } else if (!location || location.length < 3) {
      return res.status(400).json({ error: "Exact location must be at least 3 characters." });
    }
    if (!title || title.length < 5) {
      return res.status(400).json({ error: "Complaint title must be at least 5 characters." });
    }
    if (!description || description.length < 10) {
      return res.status(400).json({ error: "Detailed description must be at least 10 characters." });
    }
    if (photoData) {
      const photoCheck = validatePhotoDataUrl(photoData);
      if (!photoCheck.valid) {
        return res.status(400).json({ error: photoCheck.error });
      }
    }

    const dupCheck = await pool.query(
      `SELECT id FROM complaints
       WHERE student_id = $1 AND LOWER(title) = LOWER($2) AND LOWER(location) = LOWER($3)
         AND created_at > NOW() - INTERVAL '60 seconds'
       LIMIT 1`,
      [req.auth.user.id, title, location]
    );
    if (dupCheck.rowCount > 0) {
      return res.status(409).json({
        error: "A matching complaint was just submitted. Please check My Complaints."
      });
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const insertRes = await client.query(
        `INSERT INTO complaints
           (student_id, category, priority, location, location_id, submission_source, title, description, status, assigned_to, admin_remark, photo_data)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'Pending', 'Unassigned', '', $9)
         RETURNING *`,
        [
          req.auth.user.id,
          category,
          priority,
          location,
          locationId,
          submissionSource,
          title,
          description,
          photoData
        ]
      );
      const inserted = insertRes.rows[0];

      await client.query(
        `INSERT INTO complaint_status_history
           (complaint_id, status, assigned_to, remark, changed_by_user_id, changed_at)
         VALUES ($1, 'Submitted', 'Unassigned', 'Complaint submitted by student.', $2, $3)`,
        [inserted.id, req.auth.user.id, inserted.created_at]
      );
      await client.query(
        `INSERT INTO complaint_status_history
           (complaint_id, status, assigned_to, remark, changed_by_user_id, changed_at)
         VALUES ($1, 'Pending', 'Unassigned', 'Awaiting maintenance review.', $2, $3)`,
        [inserted.id, req.auth.user.id, inserted.created_at]
      );

      await createNotification(client, {
        recipientUserId: req.auth.user.id,
        recipientRole: "student",
        title: `Complaint #${inserted.id} Submitted`,
        message: `Your complaint "${title}" at ${location} has been received.`,
        type: "complaint_submitted",
        relatedComplaintId: inserted.id
      });

      await notifyAdmins(client, {
        title:
          submissionSource === "QR"
            ? `New QR Complaint #${inserted.id}`
            : `New Complaint #${inserted.id}`,
        message: `${title} (${category}) — ${location}${submissionSource === "QR" ? " [QR Scan]" : ""}`,
        type: submissionSource === "QR" ? "new_qr_complaint" : "new_complaint",
        relatedComplaintId: inserted.id
      });

      await client.query("COMMIT");
      invalidatePrefix("reports:");
      invalidatePrefix("leaderboard:");

      return res.status(201).json({
        complaint: mapComplaintRow({
          ...inserted,
          student_name: req.auth.user.name,
          enrollment_no: req.auth.user.rollNo,
          student_department: req.auth.user.department
        })
      });
    } catch (err) {
      await client.query("ROLLBACK").catch(() => { });
      throw err;
    } finally {
      client.release();
    }
  } catch (err) {
    return next(err);
  }
});

/* =========================================================
   READ-ONLY CAMPUS HEROES (PUBLIC MAINTENANCE LEADERBOARD)
   ========================================================= */
router.get("/campus-heroes", async (req, res, next) => {
  try {
    const cached = getCached("campus_heroes");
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
           )::int AS month_points
         FROM staff_points_ledger
         GROUP BY staff_id
       ),
       complaint_agg AS (
         SELECT
           resolved_by_staff_id AS staff_id,
           COUNT(*) FILTER (WHERE status = 'Resolved')::int AS resolved_count
         FROM complaints
         WHERE resolved_by_staff_id IS NOT NULL
         GROUP BY resolved_by_staff_id
       )
       SELECT
         ms.id,
         ms.full_name,
         ms.team,
         COALESCE(la.total_points, 0)::int AS total_points,
         COALESCE(la.month_points, 0)::int AS month_points,
         COALESCE(ca.resolved_count, 0)::int AS resolved_count
       FROM maintenance_staff ms
       LEFT JOIN ledger_agg la ON la.staff_id = ms.id
       LEFT JOIN complaint_agg ca ON ca.staff_id = ms.id
       WHERE ms.is_active = TRUE
       ORDER BY total_points DESC, resolved_count DESC, ms.full_name ASC`
    );

    const allTime = result.rows.map((r, idx) => ({
      rank: idx + 1,
      id: String(r.id),
      fullName: r.full_name,
      team: r.team,
      totalPoints: r.total_points,
      monthPoints: r.month_points,
      resolvedCount: r.resolved_count
    }));

    const monthlyTop = [...allTime]
      .sort((a, b) => b.monthPoints - a.monthPoints || b.resolvedCount - a.resolvedCount)
      .slice(0, 5)
      .map((item, idx) => ({ ...item, rank: idx + 1 }));

    const payload = { allTime, monthlyTop };
    setCached("campus_heroes", payload, 20000);
    return res.json(payload);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
