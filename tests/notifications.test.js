require("dotenv").config();
const assert = require("assert");
const bcrypt = require("bcryptjs");
const pool = require("../src/db/pool");
const { startServer } = require("../server");

function extractCookie(res) {
  const raw = res.headers.get("set-cookie") || "";
  const match = raw.match(/fixora_sid=([^;]+)/);
  return match ? `fixora_sid=${match[1]}` : "";
}

async function runTests() {
  const server = await startServer(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const ts = Date.now();
  const stu1Email = `notif.s1.${ts}@college.edu`;
  const stu1Roll = String(Math.floor(10000000000 + Math.random() * 89999999999));
  const stu2Email = `notif.s2.${ts}@college.edu`;
  const stu2Roll = String(Math.floor(10000000000 + Math.random() * 89999999999));
  const stuPw = "StudentPass123";
  const tempAdminEmail = `notif.adm.${ts}`;
  const tempAdminPw = "AdminTestPass#2026";
  let tempAdminId = null;

  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  }

  try {
    // Create an isolated test admin with must_change_password = FALSE so real admin account is untouched
    const admHash = await bcrypt.hash(tempAdminPw, 10);
    const admIns = await pool.query(
      `INSERT INTO users (email, password_hash, role, name, account_status, must_change_password)
       VALUES ($1, $2, 'admin', 'Test Notification Admin', 'active', FALSE)
       RETURNING id`,
      [tempAdminEmail, admHash]
    );
    tempAdminId = admIns.rows[0].id;
    await pool.query(
      `INSERT INTO admin_profiles (user_id, department, designation)
       VALUES ($1, 'Maintenance', 'Tester')`,
      [tempAdminId]
    );

    let stu1Cookie = "";
    let stu1Csrf = "";
    let stu2Cookie = "";
    let stu2Csrf = "";
    let adminToken = "";
    let adminCsrf = "";
    let complaintId = "";
    let stu1FirstNotifId = "";
    let adminNotifId = "";

    await test("1. Unauthenticated requests to /api/notifications are rejected (401)", async () => {
      const r = await fetch(`${baseUrl}/api/notifications`);
      assert.strictEqual(r.status, 401);
      const r2 = await fetch(`${baseUrl}/api/notifications/unread-count`);
      assert.strictEqual(r2.status, 401);
    });

    await test("2. Student 1 registers, submits complaint, and receives confirmation notification", async () => {
      const reg = await fetch(`${baseUrl}/api/auth/student/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: "Notif Student One",
          enrollmentNumber: stu1Roll,
          course: "BCA",
          semester: "Sem 6",
          email: stu1Email,
          password: stuPw,
          confirmPassword: stuPw
        })
      });
      assert.strictEqual(reg.status, 201);
      stu1Cookie = extractCookie(reg);
      stu1Csrf = (await reg.json()).csrfToken;

      const cmpRes = await fetch(`${baseUrl}/api/student/complaints`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: stu1Cookie,
          "X-CSRF-Token": stu1Csrf
        },
        body: JSON.stringify({
          category: "Electrical (Fans / Lights)",
          priority: "High",
          location: "Block B - Room 204",
          title: `Ceiling fan sparking ${ts}`,
          description: "The main ceiling fan near the projector is sparking."
        })
      });
      assert.strictEqual(cmpRes.status, 201);
      complaintId = (await cmpRes.json()).complaint.id;

      const nRes = await fetch(`${baseUrl}/api/notifications`, {
        headers: { Cookie: stu1Cookie }
      });
      assert.strictEqual(nRes.status, 200);
      const nData = await nRes.json();
      assert.ok(nData.unreadCount >= 1);
      const subNotif = nData.notifications.find(
        (n) => n.type === "complaint_submitted" && n.relatedComplaintId === complaintId
      );
      assert.ok(subNotif, "Student should receive complaint_submitted notification");
      stu1FirstNotifId = subNotif.id;
    });

    await test("3. Admin logs in and receives new complaint notification", async () => {
      const admLogin = await fetch(`${baseUrl}/api/auth/admin/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: tempAdminEmail, password: tempAdminPw })
      });
      assert.strictEqual(admLogin.status, 200);
      const admData = await admLogin.json();
      adminToken = admData.adminToken;
      adminCsrf = admData.csrfToken;

      const nRes = await fetch(`${baseUrl}/api/notifications`, {
        headers: { "X-Admin-Token": adminToken }
      });
      assert.strictEqual(nRes.status, 200);
      const nData = await nRes.json();
      const admNotif = nData.notifications.find(
        (n) => n.type === "new_complaint" && n.relatedComplaintId === complaintId
      );
      assert.ok(admNotif, "Admin should receive new_complaint notification");
      adminNotifId = admNotif.id;
    });

    await test("4. Admin updates status, team, and remark -> student receives notifications (no duplicates on repeat)", async () => {
      const patch1 = await fetch(`${baseUrl}/api/admin/complaints/${complaintId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Token": adminToken,
          "X-CSRF-Token": adminCsrf
        },
        body: JSON.stringify({
          status: "In Progress",
          assignedTo: "Electrical Team",
          adminRemark: "Electrician assigned and on the way."
        })
      });
      assert.strictEqual(patch1.status, 200);

      // Repeat identical PATCH -> should NOT create duplicate notifications
      const patchRepeat = await fetch(`${baseUrl}/api/admin/complaints/${complaintId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Token": adminToken,
          "X-CSRF-Token": adminCsrf
        },
        body: JSON.stringify({
          status: "In Progress",
          assignedTo: "Electrical Team",
          adminRemark: "Electrician assigned and on the way."
        })
      });
      assert.strictEqual(patchRepeat.status, 200);

      const nRes = await fetch(`${baseUrl}/api/notifications`, {
        headers: { Cookie: stu1Cookie }
      });
      const nData = await nRes.json();
      const statusNotifs = nData.notifications.filter(
        (n) => n.type === "status_updated" && n.relatedComplaintId === complaintId
      );
      const teamNotifs = nData.notifications.filter(
        (n) => n.type === "team_assigned" && n.relatedComplaintId === complaintId
      );
      const remarkNotifs = nData.notifications.filter(
        (n) => n.type === "admin_remark" && n.relatedComplaintId === complaintId
      );
      assert.strictEqual(statusNotifs.length, 1);
      assert.strictEqual(teamNotifs.length, 1);
      assert.strictEqual(remarkNotifs.length, 1);
    });

    await test("5. Cross-user & student-to-admin notification access is blocked (404)", async () => {
      const reg2 = await fetch(`${baseUrl}/api/auth/student/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: "Notif Student Two",
          enrollmentNumber: stu2Roll,
          course: "BCA",
          semester: "Sem 4",
          email: stu2Email,
          password: stuPw,
          confirmPassword: stuPw
        })
      });
      assert.strictEqual(reg2.status, 201);
      stu2Cookie = extractCookie(reg2);
      stu2Csrf = (await reg2.json()).csrfToken;

      // Student 2 cannot mark Student 1's notification read
      const r1 = await fetch(`${baseUrl}/api/notifications/${stu1FirstNotifId}/read`, {
        method: "PATCH",
        headers: { Cookie: stu2Cookie, "X-CSRF-Token": stu2Csrf }
      });
      assert.strictEqual(r1.status, 404);

      // Student 1 cannot mark Admin's notification read
      const r2 = await fetch(`${baseUrl}/api/notifications/${adminNotifId}/read`, {
        method: "PATCH",
        headers: { Cookie: stu1Cookie, "X-CSRF-Token": stu1Csrf }
      });
      assert.strictEqual(r2.status, 404);
    });

    await test("6. Mark single read, Mark All Read, filter, pagination, and persistence across logout/login", async () => {
      const markOne = await fetch(`${baseUrl}/api/notifications/${stu1FirstNotifId}/read`, {
        method: "PATCH",
        headers: { Cookie: stu1Cookie, "X-CSRF-Token": stu1Csrf }
      });
      assert.strictEqual(markOne.status, 200);
      const markOneData = await markOne.json();
      assert.strictEqual(markOneData.notification.isRead, true);
      assert.strictEqual(markOneData.unreadCount, 3);

      const unreadOnly = await fetch(`${baseUrl}/api/notifications?filter=unread&limit=2&page=1`, {
        headers: { Cookie: stu1Cookie }
      });
      const unreadData = await unreadOnly.json();
      assert.strictEqual(unreadData.notifications.length, 2);
      assert.strictEqual(unreadData.pagination.total, 3);
      assert.strictEqual(unreadData.pagination.totalPages, 2);

      const markAll = await fetch(`${baseUrl}/api/notifications/mark-all-read`, {
        method: "POST",
        headers: { Cookie: stu1Cookie, "X-CSRF-Token": stu1Csrf }
      });
      assert.strictEqual(markAll.status, 200);
      assert.strictEqual((await markAll.json()).unreadCount, 0);

      // Logout and log back in -> notification history persists
      await fetch(`${baseUrl}/api/auth/logout`, {
        method: "POST",
        headers: { Cookie: stu1Cookie, "X-CSRF-Token": stu1Csrf }
      });
      const reLogin = await fetch(`${baseUrl}/api/auth/student/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: stu1Email, password: stuPw })
      });
      assert.strictEqual(reLogin.status, 200);
      const newCookie = extractCookie(reLogin);

      const afterLogin = await fetch(`${baseUrl}/api/notifications`, {
        headers: { Cookie: newCookie }
      });
      const afterData = await afterLogin.json();
      assert.strictEqual(afterData.unreadCount, 0);
      assert.strictEqual(afterData.notifications.length, 4);
    });

    console.log(`\nALL ${passed} NOTIFICATION TESTS PASSED!`);
  } finally {
    await pool.query("DELETE FROM users WHERE email IN ($1, $2, $3)", [
      stu1Email,
      stu2Email,
      tempAdminEmail
    ]).catch(() => {});
    server.close();
    await pool.end();
  }
}

runTests().catch((err) => {
  console.error("NOTIFICATION TEST FAILED:", err);
  process.exit(1);
});
