const express = require("express");
const pool = require("../db/pool");
const {
  requireAuth,
  requireRole,
  requirePasswordChanged,
  requireCsrf
} = require("../middleware/auth");
const { sanitizeText, validatePhotoDataUrl } = require("../utils/security");
const { PRIORITY_POINTS } = require("../utils/constants");
const { createNotification, notifyAdmins } = require("../services/notificationService");
const { getCached, setCached, invalidatePrefix } = require("../utils/cache");
const { invalidateSessionCacheByUser } = require("../services/sessionService");

const router = express.Router();

router.use(requireAuth, requireRole("staff"), requirePasswordChanged);

function requireApprovedStaff(req, res, next) {
  if (!req.auth || !req.auth.user || !req.auth.user.staffId) {
    return res.status(403).json({ error: "Staff profile not found." });
  }
  if (req.auth.user.approvalStatus !== "approved") {
    return res.status(403).json({
      error: "Your staff account is not approved for operations.",
      code: "APPROVAL_REQUIRED"
    });
  }
  return next();
}

router.use(requireApprovedStaff);

function mapStaffComplaint(row) {
  return {
    id: String(row.id),
    title: row.title,
    description: row.description,
    category: row.category,
    priority: row.priority,
    expectedPoints: PRIORITY_POINTS[row.priority] || 10,
    location: row.location,
    submissionSource: row.submission_source || "Manual",
    status: row.status,
    assignedTo: row.assigned_to || "Unassigned",
    claimedByStaffId: row.claimed_by_staff_id ? String(row.claimed_by_staff_id) : "",
    claimedAt: row.claimed_at || null,
    resolvedByStaffId: row.resolved_by_staff_id ? String(row.resolved_by_staff_id) : "",
    resolvedAt: row.resolved_at || null,
    resolutionRemark: row.resolution_remark || "",
    hasPhoto: Boolean(row.has_photo || row.photo_data),
    photoData: row.photo_data || "",
    resolutionPhotoData: row.resolution_photo_data || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

router.get("/profile", async (req, res, next) => {
  try {
    const staffId = req.auth.user.staffId;
    const [statsRes, compRes] = await Promise.all([
      pool.query(
        `SELECT
           COALESCE(SUM(points), 0)::int AS total_points,
           COALESCE(
             SUM(points) FILTER (WHERE date_trunc('month', created_at) = date_trunc('month', NOW())),
             0
           )::int AS month_points
         FROM staff_points_ledger
         WHERE staff_id = $1`,
        [staffId]
      ),
      pool.query(
        `SELECT
           COUNT(*) FILTER (WHERE claimed_by_staff_id = $1 AND status <> 'Resolved')::int AS active_count,
           COUNT(*) FILTER (WHERE (claimed_by_staff_id = $1 OR resolved_by_staff_id = $1) AND status = 'Resolved')::int AS resolved_count
         FROM complaints`,
        [staffId]
      )
    ]);

    return res.json({
      profile: req.auth.user,
      stats: {
        totalPoints: statsRes.rows[0].total_points,
        currentMonthPoints: statsRes.rows[0].month_points,
        activeCount: compRes.rows[0].active_count,
        resolvedCount: compRes.rows[0].resolved_count
      }
    });
  } catch (err) {
    return next(err);
  }
});

router.patch("/profile", requireCsrf, async (req, res, next) => {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const fullName = sanitizeText(body.fullName ?? body.name, 150);
    const mobileNumber = sanitizeText(body.mobileNumber ?? body.phone, 30);
    const hasPhotoField = typeof body.photoData === "string";
    const photoData = hasPhotoField ? body.photoData.trim() : null;

    if (!fullName || fullName.length < 2) {
      return res.status(400).json({ error: "Full name must be at least 2 characters." });
    }
    if (!/^[0-9+\-\s()]{10,20}$/.test(mobileNumber)) {
      return res.status(400).json({ error: "Please enter a valid 10–15 digit mobile number." });
    }
    if (photoData) {
      const check = validatePhotoDataUrl(photoData);
      if (!check.valid) {
        return res.status(400).json({ error: check.error });
      }
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("UPDATE users SET name = $1, updated_at = NOW() WHERE id = $2", [
        fullName,
        req.auth.user.id
      ]);
      if (hasPhotoField) {
        await client.query(
          `UPDATE maintenance_staff
           SET full_name = $1, mobile_number = $2, contact_details = $2, photo_data = $3, updated_at = NOW()
           WHERE id = $4`,
          [fullName, mobileNumber, photoData, req.auth.user.staffId]
        );
      } else {
        await client.query(
          `UPDATE maintenance_staff
           SET full_name = $1, mobile_number = $2, contact_details = $2, updated_at = NOW()
           WHERE id = $3`,
          [fullName, mobileNumber, req.auth.user.staffId]
        );
      }
      await client.query("COMMIT");

      invalidateSessionCacheByUser(req.auth.user.id);
      invalidatePrefix("staff:");
      invalidatePrefix("leaderboard:");

      return res.json({
        profile: {
          ...req.auth.user,
          name: fullName,
          mobileNumber,
          photoData: hasPhotoField ? photoData : req.auth.user.photoData
        }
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

router.get("/complaints", async (req, res, next) => {
  try {
    const staffId = req.auth.user.staffId;
    const tab = sanitizeText(req.query.tab, 20) || "available";
    const category = sanitizeText(req.query.category, 80);
    const priority = sanitizeText(req.query.priority, 20);
    const sort = sanitizeText(req.query.sort, 20) || "priority";
    const search = sanitizeText(req.query.search, 100).toLowerCase();
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(30, Math.max(1, parseInt(req.query.limit, 10) || 12));

    const params = [];
    const where = [];

    if (tab === "active") {
      params.push(staffId);
      where.push(`c.claimed_by_staff_id = $${params.length} AND c.status <> 'Resolved'`);
    } else if (tab === "resolved") {
      params.push(staffId);
      where.push(
        `(c.claimed_by_staff_id = $${params.length} OR c.resolved_by_staff_id = $${params.length}) AND c.status = 'Resolved'`
      );
    } else {
      where.push(
        "c.status = 'Pending' AND c.claimed_by_staff_id IS NULL AND c.resolved_by_staff_id IS NULL AND c.assigned_to = 'Unassigned'"
      );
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

    const orderSql =
      sort === "newest"
        ? "c.created_at DESC, c.id DESC"
        : sort === "oldest"
        ? "c.created_at ASC, c.id ASC"
        : "CASE c.priority WHEN 'High' THEN 1 WHEN 'Medium' THEN 2 ELSE 3 END, c.created_at DESC, c.id DESC";

    const whereSql = where.join(" AND ");
    const offset = (page - 1) * limit;
    const listParams = [...params, limit, offset];

    const [countsRes, pointsRes, filteredRes, listRes] = await Promise.all([
      pool.query(
        `SELECT
           COUNT(*) FILTER (WHERE status = 'Pending' AND claimed_by_staff_id IS NULL AND resolved_by_staff_id IS NULL AND assigned_to = 'Unassigned')::int AS available_count,
           COUNT(*) FILTER (WHERE claimed_by_staff_id = $1 AND status <> 'Resolved')::int AS active_count,
           COUNT(*) FILTER (WHERE (claimed_by_staff_id = $1 OR resolved_by_staff_id = $1) AND status = 'Resolved')::int AS resolved_count
         FROM complaints`,
        [staffId]
      ),
      pool.query(
        "SELECT COALESCE(SUM(points), 0)::int AS total_points FROM staff_points_ledger WHERE staff_id = $1",
        [staffId]
      ),
      pool.query(`SELECT COUNT(*)::int AS total FROM complaints c WHERE ${whereSql}`, params),
      pool.query(
        `SELECT
           c.id,
           c.title,
           c.description,
           c.category,
           c.priority,
           c.location,
           c.submission_source,
           c.status,
           c.assigned_to,
           c.claimed_by_staff_id,
           c.claimed_at,
           c.resolved_by_staff_id,
           c.resolved_at,
           c.resolution_remark,
           c.photo_data,
           (c.photo_data <> '') AS has_photo,
           c.created_at,
           c.updated_at
         FROM complaints c
         WHERE ${whereSql}
         ORDER BY ${orderSql}
         LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
        listParams
      )
    ]);

    const total = filteredRes.rows[0].total;
    const c = countsRes.rows[0];

    return res.json({
      complaints: listRes.rows.map(mapStaffComplaint),
      counts: {
        available: c.available_count,
        active: c.active_count,
        resolved: c.resolved_count,
        totalPoints: pointsRes.rows[0].total_points
      },
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit))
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
    const staffId = req.auth.user.staffId;

    const [cmpRes, historyRes] = await Promise.all([
      pool.query("SELECT * FROM complaints WHERE id = $1", [id]),
      pool.query(
        `SELECT id, status, assigned_to, remark, changed_at
         FROM complaint_status_history
         WHERE complaint_id = $1
         ORDER BY changed_at ASC, id ASC`,
        [id]
      )
    ]);

    if (cmpRes.rowCount === 0) {
      return res.status(404).json({ error: "Complaint not found." });
    }

    const row = cmpRes.rows[0];
    const isAvailable =
      row.status === "Pending" &&
      !row.claimed_by_staff_id &&
      !row.resolved_by_staff_id &&
      row.assigned_to === "Unassigned";
    const isMine =
      String(row.claimed_by_staff_id || "") === staffId ||
      String(row.resolved_by_staff_id || "") === staffId;

    if (!isAvailable && !isMine) {
      return res.status(403).json({ error: "You do not have access to this complaint." });
    }

    return res.json({
      complaint: mapStaffComplaint(row),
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

router.post("/complaints/:id/claim", requireCsrf, async (req, res, next) => {
  try {
    const id = req.params.id;
    if (!/^\d+$/.test(id)) {
      return res.status(400).json({ error: "Invalid complaint ID." });
    }
    const staff = req.auth.user;

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      // Atomic conditional update prevents race conditions between two simultaneous staff claims
      const claimRes = await client.query(
        `UPDATE complaints
         SET claimed_by_staff_id = $1,
             claimed_at = NOW(),
             assigned_to = $2,
             status = 'In Progress',
             updated_at = NOW()
         WHERE id = $3
           AND status = 'Pending'
           AND claimed_by_staff_id IS NULL
           AND resolved_by_staff_id IS NULL
           AND assigned_to = 'Unassigned'
         RETURNING *`,
        [staff.staffId, staff.team, id]
      );

      if (claimRes.rowCount === 0) {
        const existsRes = await client.query(
          "SELECT id, status, claimed_by_staff_id, resolved_by_staff_id, assigned_to FROM complaints WHERE id = $1",
          [id]
        );
        await client.query("ROLLBACK");
        if (existsRes.rowCount === 0) {
          return res.status(404).json({ error: "Complaint not found or was deleted." });
        }
        const cur = existsRes.rows[0];
        if (cur.status === "Resolved") {
          return res.status(409).json({ error: "This complaint has already been resolved." });
        }
        return res.status(409).json({
          error: "This complaint has already been claimed by another staff member."
        });
      }

      const claimed = claimRes.rows[0];

      await client.query(
        `INSERT INTO complaint_status_history
           (complaint_id, status, assigned_to, remark, changed_by_user_id, changed_at)
         VALUES ($1, 'In Progress', $2, $3, $4, $5)`,
        [
          claimed.id,
          staff.team,
          `Claimed by ${staff.name} (${staff.staffCode}).`,
          staff.id,
          claimed.updated_at
        ]
      );

      await createNotification(client, {
        recipientUserId: claimed.student_id,
        recipientRole: "student",
        title: `Complaint #${claimed.id} In Progress`,
        message: `${staff.name} (${staff.team}) has claimed and started working on "${claimed.title}".`,
        type: "status_updated",
        relatedComplaintId: claimed.id
      });

      await notifyAdmins(client, {
        title: `Complaint #${claimed.id} Claimed`,
        message: `${staff.name} (${staff.staffCode}) claimed "${claimed.title}".`,
        type: "general",
        relatedComplaintId: claimed.id
      });

      await client.query("COMMIT");
      invalidatePrefix("leaderboard:");
      invalidatePrefix("staff:");
      invalidatePrefix("reports:");

      return res.json({
        complaint: mapStaffComplaint(claimed),
        message: `Complaint #${claimed.id} claimed successfully!`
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

router.post("/complaints/:id/progress", requireCsrf, async (req, res, next) => {
  try {
    const id = req.params.id;
    if (!/^\d+$/.test(id)) {
      return res.status(400).json({ error: "Invalid complaint ID." });
    }
    const remark = sanitizeText(req.body && req.body.remark, 600);
    if (!remark || remark.length < 3) {
      return res.status(400).json({ error: "Please enter a progress update (at least 3 characters)." });
    }
    const staff = req.auth.user;

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const existingRes = await client.query(
        "SELECT id, student_id, title, status, claimed_by_staff_id, assigned_to FROM complaints WHERE id = $1 FOR UPDATE",
        [id]
      );
      if (existingRes.rowCount === 0) {
        await client.query("ROLLBACK");
        return res.status(404).json({ error: "Complaint not found." });
      }
      const existing = existingRes.rows[0];
      if (String(existing.claimed_by_staff_id || "") !== staff.staffId) {
        await client.query("ROLLBACK");
        return res.status(403).json({ error: "You can only update complaints you have claimed." });
      }
      if (existing.status === "Resolved") {
        await client.query("ROLLBACK");
        return res.status(400).json({ error: "This complaint is already resolved." });
      }

      const upd = await client.query(
        "UPDATE complaints SET updated_at = NOW() WHERE id = $1 RETURNING updated_at",
        [id]
      );
      await client.query(
        `INSERT INTO complaint_status_history
           (complaint_id, status, assigned_to, remark, changed_by_user_id, changed_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, existing.status, existing.assigned_to, remark, staff.id, upd.rows[0].updated_at]
      );

      await createNotification(client, {
        recipientUserId: existing.student_id,
        recipientRole: "student",
        title: `Progress Update on #${existing.id}`,
        message: `${staff.name}: ${remark}`,
        type: "status_updated",
        relatedComplaintId: existing.id
      });

      await client.query("COMMIT");
      return res.json({ ok: true, message: "Progress update posted." });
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

router.post("/complaints/:id/resolve", requireCsrf, async (req, res, next) => {
  try {
    const id = req.params.id;
    if (!/^\d+$/.test(id)) {
      return res.status(400).json({ error: "Invalid complaint ID." });
    }
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const resolutionRemark = sanitizeText(body.resolutionRemark ?? body.remark, 1000);
    const resolutionPhotoData =
      typeof body.resolutionPhotoData === "string" ? body.resolutionPhotoData.trim() : "";

    if (!resolutionRemark || resolutionRemark.length < 5) {
      return res.status(400).json({
        error: "Please provide resolution remarks (at least 5 characters)."
      });
    }
    if (resolutionPhotoData) {
      const photoCheck = validatePhotoDataUrl(resolutionPhotoData);
      if (!photoCheck.valid) {
        return res.status(400).json({ error: photoCheck.error });
      }
    }

    const staff = req.auth.user;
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

      if (String(existing.claimed_by_staff_id || "") !== staff.staffId) {
        await client.query("ROLLBACK");
        return res.status(403).json({ error: "You can only resolve complaints you have claimed." });
      }
      if (existing.status === "Resolved") {
        await client.query("ROLLBACK");
        return res.status(409).json({ error: "This complaint has already been resolved." });
      }

      const points = PRIORITY_POINTS[existing.priority] || 10;

      const netRes = await client.query(
        "SELECT COALESCE(SUM(points), 0)::int AS net_points FROM staff_points_ledger WHERE complaint_id = $1",
        [existing.id]
      );
      const alreadyAwarded = netRes.rows[0].net_points > 0;

      const updateRes = await client.query(
        `UPDATE complaints
         SET status = 'Resolved',
             resolved_by_staff_id = $1,
             resolved_at = NOW(),
             resolution_remark = $2,
             resolution_photo_data = $3,
             admin_remark = CASE WHEN admin_remark = '' THEN $2 ELSE admin_remark END,
             updated_at = NOW()
         WHERE id = $4
         RETURNING *`,
        [staff.staffId, resolutionRemark, resolutionPhotoData, id]
      );
      const updated = updateRes.rows[0];

      if (!alreadyAwarded) {
        await client.query(
          `INSERT INTO staff_points_ledger
             (staff_id, complaint_id, complaint_ref_id, points, transaction_type, reason, created_by_user_id)
           VALUES ($1, $2, $3, $4, 'Complaint Resolved', $5, $6)`,
          [
            staff.staffId,
            updated.id,
            updated.id,
            points,
            `Resolved ${updated.priority}-priority complaint #${updated.id}: ${updated.title}`,
            staff.id
          ]
        );
      }

      await client.query(
        `INSERT INTO complaint_status_history
           (complaint_id, status, assigned_to, remark, changed_by_user_id, changed_at)
         VALUES ($1, 'Resolved', $2, $3, $4, $5)`,
        [updated.id, updated.assigned_to, resolutionRemark, staff.id, updated.updated_at]
      );

      await createNotification(client, {
        recipientUserId: updated.student_id,
        recipientRole: "student",
        title: `Complaint #${updated.id} Resolved`,
        message: `${staff.name} resolved "${updated.title}": ${resolutionRemark}`,
        type: "status_updated",
        relatedComplaintId: updated.id
      });

      await notifyAdmins(client, {
        title: `Complaint #${updated.id} Resolved by Staff`,
        message: `${staff.name} (${staff.staffCode}) resolved "${updated.title}" (+${points} pts).`,
        type: "general",
        relatedComplaintId: updated.id
      });

      await client.query("COMMIT");
      invalidatePrefix("leaderboard:");
      invalidatePrefix("staff:");
      invalidatePrefix("campus_heroes");
      invalidatePrefix("reports:");

      return res.json({
        complaint: mapStaffComplaint(updated),
        pointsAwarded: alreadyAwarded ? 0 : points,
        message: `Complaint #${updated.id} marked as Resolved! +${alreadyAwarded ? 0 : points} points earned.`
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

router.get("/leaderboard", async (req, res, next) => {
  try {
    const period = sanitizeText(req.query.period, 20) || "this_month";
    const staffId = req.auth.user.staffId;
    const cacheKey = `leaderboard:staff:${period}`;
    let fullRanked = getCached(cacheKey);

    if (!fullRanked) {
      let ledgerFilter = "TRUE";
      let complaintFilter = "TRUE";
      if (period === "this_month") {
        ledgerFilter = "date_trunc('month', l.created_at) = date_trunc('month', NOW())";
        complaintFilter =
          "date_trunc('month', COALESCE(c.resolved_at, c.updated_at)) = date_trunc('month', NOW())";
      } else if (period === "prev_month") {
        ledgerFilter =
          "date_trunc('month', l.created_at) = date_trunc('month', NOW() - INTERVAL '1 month')";
        complaintFilter =
          "date_trunc('month', COALESCE(c.resolved_at, c.updated_at)) = date_trunc('month', NOW() - INTERVAL '1 month')";
      }

      const result = await pool.query(
        `WITH ledger_agg AS (
           SELECT
             l.staff_id,
             COALESCE(SUM(l.points) FILTER (WHERE ${ledgerFilter}), 0)::int AS points,
             MAX(l.created_at) FILTER (WHERE ${ledgerFilter} AND l.points > 0) AS last_point_at
           FROM staff_points_ledger l
           GROUP BY l.staff_id
         ),
         complaint_agg AS (
           SELECT
             c.resolved_by_staff_id AS staff_id,
             COUNT(*) FILTER (WHERE c.status = 'Resolved' AND ${complaintFilter})::int AS resolved_count
           FROM complaints c
           WHERE c.resolved_by_staff_id IS NOT NULL
           GROUP BY c.resolved_by_staff_id
         )
         SELECT
           ms.id,
           ms.staff_code,
           ms.full_name,
           ms.team,
           ms.photo_data,
           COALESCE(la.points, 0)::int AS points,
           COALESCE(ca.resolved_count, 0)::int AS resolved_count,
           la.last_point_at
         FROM maintenance_staff ms
         LEFT JOIN ledger_agg la ON la.staff_id = ms.id
         LEFT JOIN complaint_agg ca ON ca.staff_id = ms.id
         WHERE ms.is_active = TRUE AND ms.approval_status = 'approved'
         ORDER BY
           points DESC,
           resolved_count DESC,
           COALESCE(la.last_point_at, ms.created_at) ASC,
           ms.full_name ASC`
      );

      fullRanked = result.rows.map((r, idx) => ({
        rank: idx + 1,
        id: String(r.id),
        staffCode: r.staff_code || `FIX-STAFF-${String(r.id).padStart(4, "0")}`,
        fullName: r.full_name,
        team: r.team,
        photoData: r.photo_data || "",
        points: r.points,
        resolvedCount: r.resolved_count
      }));

      setCached(cacheKey, fullRanked, 15000);
    }

    const myRank = fullRanked.find((item) => item.id === staffId) || null;
    return res.json({
      period,
      podium: fullRanked.slice(0, 3),
      leaderboard: fullRanked,
      myRank
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
