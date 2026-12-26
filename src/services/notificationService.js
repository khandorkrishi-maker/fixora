const { sanitizeText } = require("../utils/security");

async function createNotification(db, {
  recipientUserId,
  recipientRole,
  title,
  message,
  type,
  relatedComplaintId = null
}) {
  const cleanTitle = sanitizeText(title, 180);
  const cleanMessage = sanitizeText(message, 600);
  const cleanType = sanitizeText(type, 60) || "general";
  const role =
    recipientRole === "admin" ? "admin" : recipientRole === "staff" ? "staff" : "student";

  const result = await db.query(
    `INSERT INTO notifications
       (recipient_user_id, recipient_role, title, message, type, related_complaint_id)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, recipient_user_id, recipient_role, title, message, type, related_complaint_id, is_read, created_at, read_at`,
    [recipientUserId, role, cleanTitle, cleanMessage, cleanType, relatedComplaintId]
  );

  return result.rows[0];
}

async function notifyAdmins(db, { title, message, type, relatedComplaintId = null }) {
  const adminsRes = await db.query(
    "SELECT id FROM users WHERE role = 'admin' AND account_status = 'active'"
  );
  if (adminsRes.rowCount === 0) return [];

  const created = [];
  for (const admin of adminsRes.rows) {
    const row = await createNotification(db, {
      recipientUserId: admin.id,
      recipientRole: "admin",
      title,
      message,
      type,
      relatedComplaintId
    });
    created.push(row);
  }
  return created;
}

module.exports = {
  createNotification,
  notifyAdmins
};
