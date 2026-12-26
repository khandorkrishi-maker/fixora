const express = require("express");
const pool = require("../db/pool");
const {
  requireAuth,
  requirePasswordChanged,
  requireCsrf
} = require("../middleware/auth");
const { sanitizeText } = require("../utils/security");

const router = express.Router();

router.use(requireAuth, requirePasswordChanged);

function mapNotificationRow(row) {
  return {
    id: String(row.id),
    title: row.title,
    message: row.message,
    type: row.type,
    relatedComplaintId: row.accessible_complaint_id ? String(row.accessible_complaint_id) : null,
    isRead: Boolean(row.is_read),
    createdAt: row.created_at,
    readAt: row.read_at || null
  };
}

router.get("/unread-count", async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT COUNT(*)::int AS unread_count
       FROM notifications
       WHERE recipient_user_id = $1 AND recipient_role = $2 AND is_read = FALSE`,
      [req.auth.user.id, req.auth.user.role]
    );
    return res.json({ unreadCount: result.rows[0].unread_count });
  } catch (err) {
    return next(err);
  }
});

const ALLOWED_TYPES = new Set([
  "complaint_submitted",
  "status_updated",
  "admin_remark",
  "team_assigned",
  "resolver_assigned",
  "new_complaint",
  "new_qr_complaint",
  "general"
]);

router.get("/", async (req, res, next) => {
  try {
    const userId = req.auth.user.id;
    const role = req.auth.user.role;
    const filter = sanitizeText(req.query.filter, 20).toLowerCase() || "all";
    const type = sanitizeText(req.query.type, 60);
    const search = sanitizeText(req.query.search, 100).toLowerCase();
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 15));

    const where = ["n.recipient_user_id = $1", "n.recipient_role = $2"];
    const params = [userId, role];

    if (filter === "unread") {
      where.push("n.is_read = FALSE");
    } else if (filter === "read") {
      where.push("n.is_read = TRUE");
    }

    if (type && type !== "all" && ALLOWED_TYPES.has(type)) {
      params.push(type);
      where.push(`n.type = $${params.length}`);
    }

    if (search) {
      params.push(`%${search}%`);
      const idx = params.length;
      where.push(
        `(n.title ILIKE $${idx} OR n.message ILIKE $${idx} OR CAST(n.related_complaint_id AS TEXT) ILIKE $${idx})`
      );
    }

    const whereSql = where.join(" AND ");

    const [unreadRes, countRes] = await Promise.all([
      pool.query(
        `SELECT COUNT(*)::int AS unread_count
         FROM notifications
         WHERE recipient_user_id = $1 AND recipient_role = $2 AND is_read = FALSE`,
        [userId, role]
      ),
      pool.query(
        `SELECT COUNT(*)::int AS total
         FROM notifications n
         WHERE ${whereSql}`,
        params
      )
    ]);

    const total = countRes.rows[0].total;
    const offset = (page - 1) * limit;
    const listParams = [...params, limit, offset];

    const listRes = await pool.query(
      `SELECT
         n.id,
         n.title,
         n.message,
         n.type,
         n.is_read,
         n.created_at,
         n.read_at,
         CASE
           WHEN c.id IS NULL THEN NULL
           WHEN $2 = 'admin' THEN c.id
           WHEN $2 = 'staff' AND ms.id IS NOT NULL AND (c.claimed_by_staff_id = ms.id OR c.resolved_by_staff_id = ms.id) THEN c.id
           WHEN $2 = 'student' AND c.student_id = $1 THEN c.id
           ELSE NULL
         END AS accessible_complaint_id
       FROM notifications n
       LEFT JOIN complaints c ON c.id = n.related_complaint_id
       LEFT JOIN maintenance_staff ms ON $2 = 'staff' AND ms.user_id = $1
       WHERE ${whereSql}
       ORDER BY n.created_at DESC, n.id DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    );

    return res.json({
      notifications: listRes.rows.map(mapNotificationRow),
      unreadCount: unreadRes.rows[0].unread_count,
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

router.patch("/:id/read", requireCsrf, async (req, res, next) => {
  try {
    const id = req.params.id;
    if (!/^\d+$/.test(id)) {
      return res.status(400).json({ error: "Invalid notification ID." });
    }

    const result = await pool.query(
      `UPDATE notifications
       SET is_read = TRUE,
           read_at = COALESCE(read_at, NOW())
       WHERE id = $1 AND recipient_user_id = $2 AND recipient_role = $3
       RETURNING id, is_read, read_at`,
      [id, req.auth.user.id, req.auth.user.role]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "Notification not found." });
    }

    const unreadRes = await pool.query(
      `SELECT COUNT(*)::int AS unread_count
       FROM notifications
       WHERE recipient_user_id = $1 AND recipient_role = $2 AND is_read = FALSE`,
      [req.auth.user.id, req.auth.user.role]
    );

    return res.json({
      notification: {
        id: String(result.rows[0].id),
        isRead: Boolean(result.rows[0].is_read),
        readAt: result.rows[0].read_at
      },
      unreadCount: unreadRes.rows[0].unread_count
    });
  } catch (err) {
    return next(err);
  }
});

router.post("/mark-all-read", requireCsrf, async (req, res, next) => {
  try {
    await pool.query(
      `UPDATE notifications
       SET is_read = TRUE,
           read_at = COALESCE(read_at, NOW())
       WHERE recipient_user_id = $1 AND recipient_role = $2 AND is_read = FALSE`,
      [req.auth.user.id, req.auth.user.role]
    );
    return res.json({ ok: true, unreadCount: 0 });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
