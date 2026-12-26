const {
  COMPLAINT_STATUSES,
  COMPLAINT_PRIORITIES,
  MAINTENANCE_TEAMS
} = require("./constants");
const { sanitizeText } = require("./security");

const DATASETS = [
  { id: "complaints", label: "Complaints", description: "Campus maintenance complaints with student, location, team, and resolver details." },
  { id: "students", label: "Students", description: "Registered student directory with enrollment, course, semester, and complaint counts." },
  { id: "staff", label: "Maintenance Staff", description: "Maintenance staff directory with team, contact, status, points, and resolved counts." },
  { id: "teams", label: "Teams", description: "Maintenance team workload, active staff count, and total earned points." },
  { id: "locations", label: "Campus Locations / QR Records", description: "Registered campus locations, QR status, and linked complaint counts." },
  { id: "leaderboard", label: "Leaderboard", description: "Staff performance rankings with all-time points, monthly points, and resolved counts." },
  { id: "points_history", label: "Points History", description: "Transactional points ledger with complaint references and audit reasons." },
  { id: "status_history", label: "Complaint Status History", description: "Chronological status transitions, team assignments, and remarks." },
  { id: "notifications", label: "Notifications", description: "In-app notification log without sensitive credentials or tokens." }
];

function formatCsvDate(val) {
  if (!val) return "";
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} UTC`;
}

function escapeCsvCell(val) {
  if (val === null || val === undefined) return "";
  const str = String(val);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toCsvString(headers, rows) {
  const lines = [headers.map(escapeCsvCell).join(",")];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(","));
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

// Pure-JS CRC32 + STORE ZIP builder (zero external dependencies)
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildZipBuffer(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.filename, "utf8");
    const dataBuf = Buffer.isBuffer(file.content)
      ? file.content
      : Buffer.from(file.content, "utf8");
    const crc = crc32(dataBuf);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8
    localHeader.writeUInt16LE(0, 8); // STORE
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(dataBuf.length, 18);
    localHeader.writeUInt32LE(dataBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, dataBuf);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(dataBuf.length, 20);
    centralHeader.writeUInt32LE(dataBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + dataBuf.length;
  }

  const centralSize = centralParts.reduce((s, b) => s + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function parseReportFilters(query = {}) {
  const scope = query.scope === "filtered" ? "filtered" : "all";
  const dateFrom = /^\d{4}-\d{2}-\d{2}$/.test(String(query.dateFrom || ""))
    ? String(query.dateFrom)
    : "";
  const dateTo = /^\d{4}-\d{2}-\d{2}$/.test(String(query.dateTo || ""))
    ? String(query.dateTo)
    : "";
  const status = sanitizeText(query.status, 30);
  const priority = sanitizeText(query.priority, 20);
  const team = sanitizeText(query.team, 100);
  const staffId = /^\d+$/.test(String(query.staffId || "")) ? String(query.staffId) : "";

  return {
    scope,
    dateFrom: scope === "filtered" ? dateFrom : "",
    dateTo: scope === "filtered" ? dateTo : "",
    status: scope === "filtered" && COMPLAINT_STATUSES.includes(status) ? status : "",
    priority: scope === "filtered" && COMPLAINT_PRIORITIES.includes(priority) ? priority : "",
    team: scope === "filtered" && MAINTENANCE_TEAMS.includes(team) ? team : "",
    staffId: scope === "filtered" ? staffId : ""
  };
}

function addDateRangeWhere(where, params, colExpr, filters) {
  if (filters.dateFrom) {
    params.push(filters.dateFrom);
    where.push(`${colExpr} >= $${params.length}::date`);
  }
  if (filters.dateTo) {
    params.push(filters.dateTo);
    where.push(`${colExpr} < ($${params.length}::date + INTERVAL '1 day')`);
  }
}

async function queryDataset(pool, datasetId, rawFilters) {
  const filters = parseReportFilters(rawFilters);
  const today = new Date().toISOString().slice(0, 10);

  if (datasetId === "complaints") {
    const where = [];
    const params = [];
    addDateRangeWhere(where, params, "c.created_at", filters);
    if (filters.status) {
      params.push(filters.status);
      where.push(`c.status = $${params.length}`);
    }
    if (filters.priority) {
      params.push(filters.priority);
      where.push(`c.priority = $${params.length}`);
    }
    if (filters.team) {
      params.push(filters.team);
      where.push(`c.assigned_to = $${params.length}`);
    }
    if (filters.staffId) {
      params.push(parseInt(filters.staffId, 10));
      where.push(`c.resolved_by_staff_id = $${params.length}`);
    }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const res = await pool.query(
      `SELECT
         c.id,
         c.title,
         c.description,
         c.category,
         c.priority,
         c.status,
         u.name AS student_name,
         sp.enrollment_no,
         u.email AS student_email,
         c.location,
         c.submission_source,
         c.assigned_to,
         ms.full_name AS resolved_by_name,
         c.admin_remark,
         c.created_at,
         c.updated_at,
         c.resolved_at
       FROM complaints c
       JOIN users u ON u.id = c.student_id
       LEFT JOIN student_profiles sp ON sp.user_id = u.id
       LEFT JOIN maintenance_staff ms ON ms.id = c.resolved_by_staff_id
       ${whereSql}
       ORDER BY c.created_at DESC, c.id DESC`,
      params
    );
    const headers = [
      "Complaint ID",
      "Title",
      "Description",
      "Category",
      "Priority",
      "Status",
      "Student Name",
      "Enrollment Number",
      "Student Email",
      "Location",
      "Submission Source",
      "Assigned Team",
      "Assigned Staff Member",
      "Admin Remark",
      "Created Date",
      "Updated Date",
      "Resolved Date"
    ];
    const rows = res.rows.map((r) => [
      `#${r.id}`,
      r.title,
      r.description,
      r.category,
      r.priority,
      r.status,
      r.student_name,
      r.enrollment_no || "",
      r.student_email,
      r.location,
      r.submission_source || "Manual",
      r.assigned_to || "Unassigned",
      r.resolved_by_name || "",
      r.admin_remark || "",
      formatCsvDate(r.created_at),
      formatCsvDate(r.updated_at),
      formatCsvDate(r.resolved_at)
    ]);
    return { filename: `fixora-complaints-${today}.csv`, headers, rows };
  }

  if (datasetId === "students") {
    const where = ["u.role = 'student'"];
    const params = [];
    addDateRangeWhere(where, params, "u.created_at", filters);
    const res = await pool.query(
      `SELECT
         u.id,
         u.name,
         sp.enrollment_no,
         sp.course,
         sp.semester,
         u.email,
         u.account_status,
         COUNT(c.id)::int AS total_complaints,
         COUNT(c.id) FILTER (WHERE c.status = 'Resolved')::int AS resolved_complaints,
         u.created_at
       FROM users u
       JOIN student_profiles sp ON sp.user_id = u.id
       LEFT JOIN complaints c ON c.student_id = u.id
       WHERE ${where.join(" AND ")}
       GROUP BY u.id, sp.user_id
       ORDER BY u.created_at DESC`,
      params
    );
    const headers = [
      "Student ID",
      "Full Name",
      "Enrollment Number",
      "Course",
      "Semester",
      "Email",
      "Account Status",
      "Total Complaints",
      "Resolved Complaints",
      "Registered Date"
    ];
    const rows = res.rows.map((r) => [
      r.id,
      r.name,
      r.enrollment_no || "",
      r.course || "",
      r.semester || "",
      r.email,
      r.account_status,
      r.total_complaints,
      r.resolved_complaints,
      formatCsvDate(r.created_at)
    ]);
    return { filename: `fixora-students-${today}.csv`, headers, rows };
  }

  if (datasetId === "staff") {
    const where = [];
    const params = [];
    addDateRangeWhere(where, params, "ms.created_at", filters);
    if (filters.team) {
      params.push(filters.team);
      where.push(`ms.team = $${params.length}`);
    }
    if (filters.staffId) {
      params.push(parseInt(filters.staffId, 10));
      where.push(`ms.id = $${params.length}`);
    }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const res = await pool.query(
      `WITH ledger_agg AS (
         SELECT
           staff_id,
           COALESCE(SUM(points), 0)::int AS total_points
         FROM staff_points_ledger
         GROUP BY staff_id
       ),
       complaint_agg AS (
         SELECT
           resolved_by_staff_id AS staff_id,
           COUNT(*) FILTER (WHERE status = 'Resolved')::int AS resolved_complaints
         FROM complaints
         WHERE resolved_by_staff_id IS NOT NULL
         GROUP BY resolved_by_staff_id
       )
       SELECT
         ms.id,
         ms.full_name,
         ms.employee_id,
         ms.team,
         ms.contact_details,
         ms.is_active,
         COALESCE(la.total_points, 0)::int AS total_points,
         COALESCE(ca.resolved_complaints, 0)::int AS resolved_complaints,
         ms.created_at
       FROM maintenance_staff ms
       LEFT JOIN ledger_agg la ON la.staff_id = ms.id
       LEFT JOIN complaint_agg ca ON ca.staff_id = ms.id
       ${whereSql}
       ORDER BY ms.full_name ASC`,
      params
    );
    const headers = [
      "Staff ID",
      "Staff Name",
      "Employee ID",
      "Team",
      "Contact Information",
      "Active Status",
      "Total Points",
      "Resolved Complaints",
      "Date Added"
    ];
    const rows = res.rows.map((r) => [
      r.id,
      r.full_name,
      r.employee_id || "",
      r.team,
      r.contact_details || "",
      r.is_active ? "Active" : "Inactive",
      r.total_points,
      r.resolved_complaints,
      formatCsvDate(r.created_at)
    ]);
    return { filename: `fixora-maintenance-staff-${today}.csv`, headers, rows };
  }

  if (datasetId === "teams") {
    const res = await pool.query(
      `SELECT
         t.team_name,
         COUNT(DISTINCT ms.id) FILTER (WHERE ms.is_active = TRUE)::int AS active_staff,
         COUNT(DISTINCT ms.id)::int AS total_staff,
         COUNT(DISTINCT c.id)::int AS assigned_complaints,
         COUNT(DISTINCT c.id) FILTER (WHERE c.status = 'Pending')::int AS pending_complaints,
         COUNT(DISTINCT c.id) FILTER (WHERE c.status = 'In Progress')::int AS in_progress_complaints,
         COUNT(DISTINCT c.id) FILTER (WHERE c.status = 'Resolved')::int AS resolved_complaints
       FROM UNNEST($1::text[]) AS t(team_name)
       LEFT JOIN maintenance_staff ms ON ms.team = t.team_name
       LEFT JOIN complaints c ON c.assigned_to = t.team_name
       GROUP BY t.team_name
       ORDER BY t.team_name ASC`,
      [MAINTENANCE_TEAMS.filter((t) => t !== "Unassigned")]
    );
    const headers = [
      "Team Name",
      "Active Staff",
      "Total Staff",
      "Assigned Complaints",
      "Pending",
      "In Progress",
      "Resolved"
    ];
    const rows = res.rows.map((r) => [
      r.team_name,
      r.active_staff,
      r.total_staff,
      r.assigned_complaints,
      r.pending_complaints,
      r.in_progress_complaints,
      r.resolved_complaints
    ]);
    return { filename: `fixora-teams-${today}.csv`, headers, rows };
  }

  if (datasetId === "locations") {
    const where = ["cl.deleted_at IS NULL"];
    const params = [];
    addDateRangeWhere(where, params, "cl.created_at", filters);
    const whereSql = `WHERE ${where.join(" AND ")}`;
    const res = await pool.query(
      `SELECT
         cl.id,
         cl.name,
         cl.building,
         cl.floor,
         cl.area_type,
         cl.description,
         cl.is_active,
         COUNT(c.id)::int AS total_complaints,
         cl.created_at
       FROM campus_locations cl
       LEFT JOIN complaints c ON c.location_id = cl.id
       ${whereSql}
       GROUP BY cl.id
       ORDER BY cl.building ASC, cl.name ASC`,
      params
    );
    const headers = [
      "Location ID",
      "Location Name",
      "Building / Block",
      "Floor",
      "Area Type",
      "Description",
      "QR Status",
      "Total Complaints",
      "Created Date"
    ];
    const rows = res.rows.map((r) => [
      r.id,
      r.name,
      r.building,
      r.floor,
      r.area_type,
      r.description || "",
      r.is_active ? "Active" : "Disabled",
      r.total_complaints,
      formatCsvDate(r.created_at)
    ]);
    return { filename: `fixora-campus-locations-${today}.csv`, headers, rows };
  }

  if (datasetId === "leaderboard") {
    const where = [];
    const params = [];
    if (filters.team) {
      params.push(filters.team);
      where.push(`ms.team = $${params.length}`);
    }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const res = await pool.query(
      `WITH ledger_agg AS (
         SELECT
           staff_id,
           COALESCE(SUM(points), 0)::int AS all_time_points,
           COALESCE(
             SUM(points) FILTER (WHERE date_trunc('month', created_at) = date_trunc('month', NOW())),
             0
           )::int AS month_points
         FROM staff_points_ledger
         GROUP BY staff_id
       ),
       complaint_agg AS (
         SELECT
           resolved_by_staff_id AS staff_id,
           COUNT(*) FILTER (WHERE status = 'Resolved')::int AS resolved_complaints
         FROM complaints
         WHERE resolved_by_staff_id IS NOT NULL
         GROUP BY resolved_by_staff_id
       )
       SELECT
         ms.full_name,
         ms.team,
         ms.is_active,
         COALESCE(la.all_time_points, 0)::int AS all_time_points,
         COALESCE(la.month_points, 0)::int AS month_points,
         COALESCE(ca.resolved_complaints, 0)::int AS resolved_complaints
       FROM maintenance_staff ms
       LEFT JOIN ledger_agg la ON la.staff_id = ms.id
       LEFT JOIN complaint_agg ca ON ca.staff_id = ms.id
       ${whereSql}
       ORDER BY all_time_points DESC, resolved_complaints DESC, ms.full_name ASC`,
      params
    );
    const headers = [
      "Rank",
      "Staff Name",
      "Maintenance Team",
      "Status",
      "Current Month Points",
      "All-Time Points",
      "Resolved Complaints"
    ];
    const rows = res.rows.map((r, i) => [
      i + 1,
      r.full_name,
      r.team,
      r.is_active ? "Active" : "Inactive",
      r.month_points,
      r.all_time_points,
      r.resolved_complaints
    ]);
    return { filename: `fixora-leaderboard-${today}.csv`, headers, rows };
  }

  if (datasetId === "points_history") {
    const where = [];
    const params = [];
    addDateRangeWhere(where, params, "spl.created_at", filters);
    if (filters.team) {
      params.push(filters.team);
      where.push(`ms.team = $${params.length}`);
    }
    if (filters.staffId) {
      params.push(parseInt(filters.staffId, 10));
      where.push(`spl.staff_id = $${params.length}`);
    }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const res = await pool.query(
      `SELECT
         spl.id,
         ms.full_name AS staff_name,
         ms.team,
         spl.complaint_ref_id,
         spl.transaction_type,
         spl.points,
         spl.reason,
         spl.created_at
       FROM staff_points_ledger spl
       JOIN maintenance_staff ms ON ms.id = spl.staff_id
       ${whereSql}
       ORDER BY spl.created_at DESC, spl.id DESC`,
      params
    );
    const headers = [
      "Transaction ID",
      "Staff Name",
      "Team",
      "Complaint ID",
      "Transaction Type",
      "Points",
      "Reason",
      "Transaction Date"
    ];
    const rows = res.rows.map((r) => [
      r.id,
      r.staff_name,
      r.team,
      r.complaint_ref_id ? `#${r.complaint_ref_id}` : "",
      r.transaction_type,
      r.points,
      r.reason,
      formatCsvDate(r.created_at)
    ]);
    return { filename: `fixora-points-history-${today}.csv`, headers, rows };
  }

  if (datasetId === "status_history") {
    const where = [];
    const params = [];
    addDateRangeWhere(where, params, "csh.changed_at", filters);
    if (filters.status) {
      params.push(filters.status);
      where.push(`csh.status = $${params.length}`);
    }
    if (filters.team) {
      params.push(filters.team);
      where.push(`csh.assigned_to = $${params.length}`);
    }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const res = await pool.query(
      `SELECT
         csh.id,
         csh.complaint_id,
         c.title AS complaint_title,
         csh.status,
         csh.assigned_to,
         csh.remark,
         u.name AS changed_by_name,
         csh.changed_at
       FROM complaint_status_history csh
       JOIN complaints c ON c.id = csh.complaint_id
       LEFT JOIN users u ON u.id = csh.changed_by_user_id
       ${whereSql}
       ORDER BY csh.changed_at DESC, csh.id DESC`,
      params
    );
    const headers = [
      "History ID",
      "Complaint ID",
      "Complaint Title",
      "Status",
      "Assigned Team",
      "Remark",
      "Changed By",
      "Changed Date"
    ];
    const rows = res.rows.map((r) => [
      r.id,
      `#${r.complaint_id}`,
      r.complaint_title,
      r.status,
      r.assigned_to || "Unassigned",
      r.remark || "",
      r.changed_by_name || "",
      formatCsvDate(r.changed_at)
    ]);
    return { filename: `fixora-status-history-${today}.csv`, headers, rows };
  }

  if (datasetId === "notifications") {
    const where = [];
    const params = [];
    addDateRangeWhere(where, params, "n.created_at", filters);
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const res = await pool.query(
      `SELECT
         n.id,
         u.name AS recipient_name,
         n.recipient_role,
         n.type,
         n.title,
         n.message,
         n.related_complaint_id,
         n.is_read,
         n.created_at,
         n.read_at
       FROM notifications n
       JOIN users u ON u.id = n.recipient_user_id
       ${whereSql}
       ORDER BY n.created_at DESC, n.id DESC`,
      params
    );
    const headers = [
      "Notification ID",
      "Recipient Name",
      "Recipient Role",
      "Type",
      "Title",
      "Message",
      "Related Complaint ID",
      "Read Status",
      "Created Date",
      "Read Date"
    ];
    const rows = res.rows.map((r) => [
      r.id,
      r.recipient_name,
      r.recipient_role,
      r.type,
      r.title,
      r.message,
      r.related_complaint_id ? `#${r.related_complaint_id}` : "",
      r.is_read ? "Read" : "Unread",
      formatCsvDate(r.created_at),
      formatCsvDate(r.read_at)
    ]);
    return { filename: `fixora-notifications-${today}.csv`, headers, rows };
  }

  return null;
}

module.exports = {
  DATASETS,
  parseReportFilters,
  queryDataset,
  toCsvString,
  buildZipBuffer
};
