require("dotenv").config();
const assert = require("assert");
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
  const stuAEmail = `stu.a.${ts}@college.edu`;
  const stuARoll = String(Math.floor(10000000000 + Math.random() * 89999999999));
  const stuBEmail = `stu.b.${ts}@college.edu`;
  const stuBRoll = String(Math.floor(10000000000 + Math.random() * 89999999999));
  const stuPw = "StudentPass123";
  const adminId = (process.env.ADMIN_EMAIL || "admin").trim().toLowerCase();
  const adminPw = process.env.ADMIN_INITIAL_PASSWORD || "kriya";

  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  }

  try {
    let adminToken = "";
    let adminCsrf = "";
    let stuACookie = "";
    let stuACsrf = "";
    let stuBCookie = "";
    let complaintId = "";

    await test("1. Admin login returns tab-scoped adminToken and NO persistent cookie", async () => {
      const res = await fetch(`${baseUrl}/api/auth/admin/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: adminId, password: adminPw })
      });
      assert.strictEqual(res.status, 200);
      assert.strictEqual(extractCookie(res), "", "Admin login must NOT set fixora_sid cookie");
      const data = await res.json();
      assert.strictEqual(data.user.role, "admin");
      assert.ok(data.adminToken && data.adminToken.length >= 32);
      adminToken = data.adminToken;
      adminCsrf = data.csrfToken;
    });

    await test("2. Same-tab refresh works with X-Admin-Token; new tab without token is rejected (401)", async () => {
      const sameTab = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { "X-Admin-Token": adminToken }
      });
      assert.strictEqual(sameTab.status, 200);

      const newTab = await fetch(`${baseUrl}/api/auth/me`);
      assert.strictEqual(newTab.status, 401);
    });

    await test("3. Admin cannot access student-only routes (403)", async () => {
      const res = await fetch(`${baseUrl}/api/student/complaints`, {
        headers: { "X-Admin-Token": adminToken }
      });
      assert.strictEqual(res.status, 403);
    });

    await test("4. Admin logout revokes credential immediately", async () => {
      const out = await fetch(`${baseUrl}/api/auth/logout`, {
        method: "POST",
        headers: {
          "X-Admin-Token": adminToken,
          "X-CSRF-Token": adminCsrf
        }
      });
      assert.strictEqual(out.status, 200);

      const reuse = await fetch(`${baseUrl}/api/admin/complaints`, {
        headers: { "X-Admin-Token": adminToken }
      });
      assert.strictEqual(reuse.status, 401);
    });

    await test("5. Student A registration, profile update, and isolation from admin routes", async () => {
      const regA = await fetch(`${baseUrl}/api/auth/student/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: "Student Alpha",
          enrollmentNumber: stuARoll,
          course: "BCA",
          semester: "Sem 6",
          email: stuAEmail,
          password: stuPw,
          confirmPassword: stuPw
        })
      });
      assert.strictEqual(regA.status, 201);
      stuACookie = extractCookie(regA);
      const regData = await regA.json();
      stuACsrf = regData.csrfToken;

      const adminAttempt = await fetch(`${baseUrl}/api/admin/students`, {
        headers: { Cookie: stuACookie }
      });
      assert.strictEqual(adminAttempt.status, 403);

      const profPatch = await fetch(`${baseUrl}/api/student/profile`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: stuACookie,
          "X-CSRF-Token": stuACsrf
        },
        body: JSON.stringify({
          name: "Student Alpha Updated",
          course: "MCA",
          semester: "Sem 1"
        })
      });
      assert.strictEqual(profPatch.status, 200);
      const profData = await profPatch.json();
      assert.strictEqual(profData.profile.name, "Student Alpha Updated");
      assert.strictEqual(profData.profile.rollNo, stuARoll);
    });

    await test("6. Student A submits complaint with photo to PostgreSQL and views timeline", async () => {
      const tinyPng =
        "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
      const createRes = await fetch(`${baseUrl}/api/student/complaints`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: stuACookie,
          "X-CSRF-Token": stuACsrf
        },
        body: JSON.stringify({
          category: "Electrical (Fans / Lights)",
          priority: "High",
          location: "Block A - Room 101",
          title: "Ceiling fan regulator sparking",
          description: "The regulator sparks whenever switched to speed 3.",
          photoData: tinyPng
        })
      });
      assert.strictEqual(createRes.status, 201);
      const created = await createRes.json();
      complaintId = created.complaint.id;
      assert.strictEqual(created.complaint.assignedTo, "Unassigned");

      const detailRes = await fetch(`${baseUrl}/api/student/complaints/${complaintId}`, {
        headers: { Cookie: stuACookie }
      });
      assert.strictEqual(detailRes.status, 200);
      const detail = await detailRes.json();
      assert.ok(detail.history.some((h) => h.status === "Submitted"));
      assert.ok(detail.history.some((h) => h.status === "Pending"));
    });

    await test("7. Student B cannot see or access Student A's complaints", async () => {
      const regB = await fetch(`${baseUrl}/api/auth/student/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: "Student Beta",
          enrollmentNumber: stuBRoll,
          course: "BCA",
          semester: "Sem 4",
          email: stuBEmail,
          password: stuPw,
          confirmPassword: stuPw
        })
      });
      assert.strictEqual(regB.status, 201);
      stuBCookie = extractCookie(regB);

      const listB = await fetch(`${baseUrl}/api/student/complaints`, {
        headers: { Cookie: stuBCookie }
      });
      const listBData = await listB.json();
      assert.strictEqual(listBData.complaints.length, 0);

      const stealAttempt = await fetch(`${baseUrl}/api/student/complaints/${complaintId}`, {
        headers: { Cookie: stuBCookie }
      });
      assert.strictEqual(stealAttempt.status, 404);
    });

    await test("8. Admin updates complaint in PostgreSQL and Student A sees update + timeline", async () => {
      const admLogin = await fetch(`${baseUrl}/api/auth/admin/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: adminId, password: adminPw })
      });
      const admData = await admLogin.json();
      adminToken = admData.adminToken;
      adminCsrf = admData.csrfToken;

      const patchRes = await fetch(`${baseUrl}/api/admin/complaints/${complaintId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Token": adminToken,
          "X-CSRF-Token": adminCsrf
        },
        body: JSON.stringify({
          status: "In Progress",
          assignedTo: "Electrical Team",
          adminRemark: "Technician dispatched to Block A - Room 101."
        })
      });
      assert.strictEqual(patchRes.status, 200);

      const stuDetail = await fetch(`${baseUrl}/api/student/complaints/${complaintId}`, {
        headers: { Cookie: stuACookie }
      });
      const stuData = await stuDetail.json();
      assert.strictEqual(stuData.complaint.status, "In Progress");
      assert.strictEqual(stuData.complaint.assignedTo, "Electrical Team");
      assert.ok(stuData.history.some((h) => h.status === "In Progress"));

      const delRes = await fetch(`${baseUrl}/api/admin/complaints/${complaintId}`, {
        method: "DELETE",
        headers: {
          "X-Admin-Token": adminToken,
          "X-CSRF-Token": adminCsrf
        }
      });
      assert.strictEqual(delRes.status, 200);
    });

    console.log(`\nALL ${passed} END-TO-END TESTS PASSED.`);
  } finally {
    await pool.query("DELETE FROM users WHERE email IN ($1, $2)", [stuAEmail, stuBEmail]).catch(() => {});
    await pool.query("DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = $1)", [adminId]).catch(() => {});
    server.close();
    await pool.end();
  }
}

runTests().catch((err) => {
  console.error("E2E TEST FAILED:", err);
  process.exit(1);
});
