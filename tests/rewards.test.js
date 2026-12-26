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
  const stuEmail = `rewards.stu.${ts}@college.edu`;
  const stuRoll = String(Math.floor(10000000000 + Math.random() * 89999999999));
  const stuPw = "StudentPass123";
  const adminId = (process.env.ADMIN_EMAIL || "admin").trim().toLowerCase();
  const adminPw = process.env.ADMIN_INITIAL_PASSWORD || "kriya";

  let staffOneId = "";
  let staffTwoId = "";
  let passed = 0;

  async function test(name, fn) {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  }

  try {
    // Login Admin
    const admLogin = await fetch(`${baseUrl}/api/auth/admin/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: adminId, password: adminPw })
    });
    assert.strictEqual(admLogin.status, 200);
    const admData = await admLogin.json();
    const adminToken = admData.adminToken;
    const adminCsrf = admData.csrfToken;

    // Register Student
    const regRes = await fetch(`${baseUrl}/api/auth/student/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: "Rewards Tester",
        enrollmentNumber: stuRoll,
        course: "BCA",
        semester: "Sem 6",
        email: stuEmail,
        password: stuPw,
        confirmPassword: stuPw
      })
    });
    assert.strictEqual(regRes.status, 201);
    const stuCookie = extractCookie(regRes);
    const stuCsrf = (await regRes.json()).csrfToken;

    await test("1. Student cannot register staff or access admin leaderboard (403)", async () => {
      const r1 = await fetch(`${baseUrl}/api/admin/staff`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: stuCookie,
          "X-CSRF-Token": stuCsrf
        },
        body: JSON.stringify({ fullName: "Hacker", team: "Electrical Team" })
      });
      assert.strictEqual(r1.status, 403);

      const r2 = await fetch(`${baseUrl}/api/admin/leaderboard`, {
        headers: { Cookie: stuCookie }
      });
      assert.strictEqual(r2.status, 403);
    });

    await test("2. Admin creates active and inactive maintenance staff", async () => {
      const s1 = await fetch(`${baseUrl}/api/admin/staff`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Token": adminToken,
          "X-CSRF-Token": adminCsrf
        },
        body: JSON.stringify({
          fullName: `Ramesh Tech ${ts}`,
          team: "Electrical Team",
          employeeId: `EMP-${ts}-1`,
          contactDetails: "9999999991"
        })
      });
      assert.strictEqual(s1.status, 201);
      staffOneId = (await s1.json()).staff.id;

      const s2 = await fetch(`${baseUrl}/api/admin/staff`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Token": adminToken,
          "X-CSRF-Token": adminCsrf
        },
        body: JSON.stringify({
          fullName: `Suresh Plumber ${ts}`,
          team: "Plumbing Staff",
          employeeId: `EMP-${ts}-2`,
          contactDetails: "9999999992"
        })
      });
      assert.strictEqual(s2.status, 201);
      staffTwoId = (await s2.json()).staff.id;

      // Deactivate staffTwo
      const deact = await fetch(`${baseUrl}/api/admin/staff/${staffTwoId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Token": adminToken,
          "X-CSRF-Token": adminCsrf
        },
        body: JSON.stringify({ isActive: false })
      });
      assert.strictEqual(deact.status, 200);
      assert.strictEqual((await deact.json()).staff.isActive, false);
    });

    let highComplaintId = "";

    await test("3. Resolving requires active staff; rejects missing or inactive staff (400)", async () => {
      const cRes = await fetch(`${baseUrl}/api/student/complaints`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: stuCookie,
          "X-CSRF-Token": stuCsrf
        },
        body: JSON.stringify({
          category: "Electrical (Fans / Lights)",
          priority: "High",
          location: "Block C - Lab 1",
          title: "Main breaker tripping",
          description: "The main electrical breaker trips every 10 minutes."
        })
      });
      assert.strictEqual(cRes.status, 201);
      highComplaintId = (await cRes.json()).complaint.id;

      const noStaff = await fetch(`${baseUrl}/api/admin/complaints/${highComplaintId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Token": adminToken,
          "X-CSRF-Token": adminCsrf
        },
        body: JSON.stringify({
          status: "Resolved",
          assignedTo: "Electrical Team",
          adminRemark: "Fixed"
        })
      });
      assert.strictEqual(noStaff.status, 400);

      const inactiveStaff = await fetch(`${baseUrl}/api/admin/complaints/${highComplaintId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Token": adminToken,
          "X-CSRF-Token": adminCsrf
        },
        body: JSON.stringify({
          status: "Resolved",
          assignedTo: "Plumbing Staff",
          adminRemark: "Fixed",
          resolvedByStaffId: staffTwoId
        })
      });
      assert.strictEqual(inactiveStaff.status, 400);
    });

    await test("4. Resolving High-priority awards +15 pts; repeated API calls do NOT duplicate", async () => {
      const r1 = await fetch(`${baseUrl}/api/admin/complaints/${highComplaintId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Token": adminToken,
          "X-CSRF-Token": adminCsrf
        },
        body: JSON.stringify({
          status: "Resolved",
          assignedTo: "Electrical Team",
          adminRemark: "Replaced breaker",
          resolvedByStaffId: staffOneId
        })
      });
      assert.strictEqual(r1.status, 200);

      // Repeated call
      const r2 = await fetch(`${baseUrl}/api/admin/complaints/${highComplaintId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Token": adminToken,
          "X-CSRF-Token": adminCsrf
        },
        body: JSON.stringify({
          status: "Resolved",
          assignedTo: "Electrical Team",
          adminRemark: "Replaced breaker again",
          resolvedByStaffId: staffOneId
        })
      });
      assert.strictEqual(r2.status, 200);

      const perfRes = await fetch(`${baseUrl}/api/admin/staff/${staffOneId}/performance`, {
        headers: { "X-Admin-Token": adminToken }
      });
      const perf = await perfRes.json();
      assert.strictEqual(perf.performance.totalPoints, 15);
      assert.strictEqual(perf.performance.highResolved, 1);
      assert.strictEqual(perf.transactions.length, 1);
      assert.strictEqual(perf.transactions[0].transactionType, "Complaint Resolved");
    });

    await test("5. Reopening complaint reverses -15 pts; re-resolving awards +15 pts", async () => {
      const reopen = await fetch(`${baseUrl}/api/admin/complaints/${highComplaintId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Token": adminToken,
          "X-CSRF-Token": adminCsrf
        },
        body: JSON.stringify({
          status: "In Progress",
          assignedTo: "Electrical Team",
          adminRemark: "Issue recurred"
        })
      });
      assert.strictEqual(reopen.status, 200);

      let perf = await (
        await fetch(`${baseUrl}/api/admin/staff/${staffOneId}/performance`, {
          headers: { "X-Admin-Token": adminToken }
        })
      ).json();
      assert.strictEqual(perf.performance.totalPoints, 0);
      assert.strictEqual(perf.transactions[0].transactionType, "Complaint Reopened");
      assert.strictEqual(perf.transactions[0].points, -15);

      const resolveAgain = await fetch(`${baseUrl}/api/admin/complaints/${highComplaintId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Token": adminToken,
          "X-CSRF-Token": adminCsrf
        },
        body: JSON.stringify({
          status: "Resolved",
          assignedTo: "Electrical Team",
          adminRemark: "Permanent fix",
          resolvedByStaffId: staffOneId
        })
      });
      assert.strictEqual(resolveAgain.status, 200);

      perf = await (
        await fetch(`${baseUrl}/api/admin/staff/${staffOneId}/performance`, {
          headers: { "X-Admin-Token": adminToken }
        })
      ).json();
      assert.strictEqual(perf.performance.totalPoints, 15);
    });

    await test("6. Student Campus Heroes is read-only and hides private staff contact/employeeId", async () => {
      const heroesRes = await fetch(`${baseUrl}/api/student/campus-heroes`, {
        headers: { Cookie: stuCookie }
      });
      assert.strictEqual(heroesRes.status, 200);
      const heroes = await heroesRes.json();
      const found = heroes.allTime.find((s) => s.id === staffOneId);
      assert.ok(found, "Active staffOne should appear on Campus Heroes");
      assert.strictEqual(found.totalPoints, 15);
      assert.strictEqual(found.employeeId, undefined);
      assert.strictEqual(found.contactDetails, undefined);
    });

    await test("7. Deleting resolved complaint reverses -15 pts and preserves ledger history", async () => {
      const delRes = await fetch(`${baseUrl}/api/admin/complaints/${highComplaintId}`, {
        method: "DELETE",
        headers: {
          "X-Admin-Token": adminToken,
          "X-CSRF-Token": adminCsrf
        }
      });
      assert.strictEqual(delRes.status, 200);

      const perf = await (
        await fetch(`${baseUrl}/api/admin/staff/${staffOneId}/performance`, {
          headers: { "X-Admin-Token": adminToken }
        })
      ).json();
      assert.strictEqual(perf.performance.totalPoints, 0);
      assert.strictEqual(perf.transactions.length, 4);
      assert.strictEqual(perf.transactions[0].transactionType, "Complaint Deleted");
      assert.strictEqual(perf.transactions[0].points, -15);
      assert.strictEqual(perf.transactions[0].complaintRefId, highComplaintId);
    });

    console.log(`\nALL ${passed} REWARDS & LEADERBOARD TESTS PASSED.`);
  } finally {
    if (staffOneId) await pool.query("DELETE FROM maintenance_staff WHERE id = $1", [staffOneId]).catch(() => {});
    if (staffTwoId) await pool.query("DELETE FROM maintenance_staff WHERE id = $1", [staffTwoId]).catch(() => {});
    await pool.query("DELETE FROM users WHERE email = $1", [stuEmail]).catch(() => {});
    await pool.query("DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = $1)", [adminId]).catch(() => {});
    server.close();
    await pool.end();
  }
}

runTests().catch((err) => {
  console.error("REWARDS TEST FAILED:", err);
  process.exit(1);
});
