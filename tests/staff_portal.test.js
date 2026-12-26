require("dotenv").config();
const assert = require("assert");
const bcrypt = require("bcryptjs");
const pool = require("../src/db/pool");
const { startServer } = require("../server");

function extractCookie(res, name) {
  const raw = res.headers.get("set-cookie") || "";
  const match = raw.match(new RegExp(`${name}=([^;]+)`));
  return match ? `${name}=${match[1]}` : "";
}

async function runTests() {
  const server = await startServer(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const ts = Date.now();
  const admEmail = `sp.adm.${ts}`;
  const admPw = "StaffAdm#2026";
  const stuEmail = `sp.stu.${ts}@college.edu`;
  const stuRoll = String(Math.floor(10000000000 + Math.random() * 89999999999));
  const stuPw = "StudentPass123";
  const s1Email = `sp.s1.${ts}@college.edu`;
  const s2Email = `sp.s2.${ts}@college.edu`;
  const staffPw = "StaffPass123";

  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  }

  let s1Code = "";
  let s2Code = "";
  let s1Id = "";
  let s2Id = "";
  let s1Cookie = "";
  let s1Csrf = "";
  let s2Cookie = "";
  let s2Csrf = "";
  let stuCookie = "";
  let stuCsrf = "";
  let adminToken = "";
  let adminCsrf = "";
  let complaintId = "";

  try {
    const admHash = await bcrypt.hash(admPw, 10);
    const admIns = await pool.query(
      "INSERT INTO users (email, password_hash, role, name, account_status, must_change_password) VALUES ($1, $2, 'admin', 'Portal Admin', 'active', FALSE) RETURNING id",
      [admEmail, admHash]
    );
    await pool.query(
      "INSERT INTO admin_profiles (user_id, department, designation) VALUES ($1, 'Admin', 'Lead')",
      [admIns.rows[0].id]
    );

    const admLogin = await fetch(`${baseUrl}/api/auth/admin/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: admEmail, password: admPw })
    });
    assert.strictEqual(admLogin.status, 200);
    const admData = await admLogin.json();
    adminToken = admData.adminToken;
    adminCsrf = admData.csrfToken;

    await test("1. /staff, /staff/login, /staff/register routes serve Staff Portal HTML", async () => {
      for (const p of ["/staff", "/staff/login", "/staff/register"]) {
        const r = await fetch(`${baseUrl}${p}`);
        assert.strictEqual(r.status, 200);
        const html = await r.text();
        assert.ok(html.includes("MAINTENANCE STAFF PORTAL"));
      }
    });

    await test("2. Staff self-registration generates unique FIX-STAFF-XXXX IDs, blocks duplicates, and keeps pending", async () => {
      const r1 = await fetch(`${baseUrl}/api/auth/staff/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: "Staff One",
          mobileNumber: "9876543210",
          email: s1Email,
          team: "Electrical Team",
          password: staffPw,
          confirmPassword: staffPw
        })
      });
      assert.strictEqual(r1.status, 201);
      const d1 = await r1.json();
      assert.ok(/^FIX-STAFF-\d{4,}$/.test(d1.staffCode));
      assert.strictEqual(d1.approvalStatus, "pending");
      s1Code = d1.staffCode;

      const r2 = await fetch(`${baseUrl}/api/auth/staff/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: "Staff Two",
          mobileNumber: "9876543211",
          email: s2Email,
          team: "Electrical Team",
          password: staffPw,
          confirmPassword: staffPw
        })
      });
      assert.strictEqual(r2.status, 201);
      s2Code = (await r2.json()).staffCode;
      assert.notStrictEqual(s1Code, s2Code);

      // Duplicate email rejected
      const dup = await fetch(`${baseUrl}/api/auth/staff/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: "Dup Staff",
          mobileNumber: "9876543212",
          email: s1Email,
          team: "Electrical Team",
          password: staffPw,
          confirmPassword: staffPw
        })
      });
      assert.strictEqual(dup.status, 409);

      // Pending staff cannot login
      const pendingLogin = await fetch(`${baseUrl}/api/auth/staff/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: s1Code, password: staffPw })
      });
      assert.strictEqual(pendingLogin.status, 403);
      assert.strictEqual((await pendingLogin.json()).code, "APPROVAL_PENDING");
    });

    await test("3. Admin views pending staff and approves both accounts; staff login via Staff ID succeeds", async () => {
      const listRes = await fetch(`${baseUrl}/api/admin/staff`, {
        headers: { "X-Admin-Token": adminToken }
      });
      assert.strictEqual(listRes.status, 200);
      const staffList = (await listRes.json()).staff;
      const s1Row = staffList.find((x) => x.staffCode === s1Code);
      const s2Row = staffList.find((x) => x.staffCode === s2Code);
      assert.ok(s1Row && s1Row.approvalStatus === "pending");
      assert.ok(s2Row && s2Row.approvalStatus === "pending");
      s1Id = s1Row.id;
      s2Id = s2Row.id;

      for (const sid of [s1Id, s2Id]) {
        const appRes = await fetch(`${baseUrl}/api/admin/staff/${sid}/approval`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Admin-Token": adminToken,
            "X-CSRF-Token": adminCsrf
          },
          body: JSON.stringify({ action: "approve" })
        });
        assert.strictEqual(appRes.status, 200);
      }

      const l1 = await fetch(`${baseUrl}/api/auth/staff/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: s1Code, password: staffPw })
      });
      assert.strictEqual(l1.status, 200);
      s1Cookie = extractCookie(l1, "fixora_staff_sid");
      s1Csrf = (await l1.json()).csrfToken;
      assert.ok(s1Cookie);

      const l2 = await fetch(`${baseUrl}/api/auth/staff/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: s2Code, password: staffPw })
      });
      assert.strictEqual(l2.status, 200);
      s2Cookie = extractCookie(l2, "fixora_staff_sid");
      s2Csrf = (await l2.json()).csrfToken;
    });

    await test("4. Student submits High-priority complaint; simultaneous claim race allows ONLY ONE staff member", async () => {
      const regStu = await fetch(`${baseUrl}/api/auth/student/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: "Race Test Student",
          enrollmentNumber: stuRoll,
          course: "BCA",
          semester: "Sem 6",
          email: stuEmail,
          password: stuPw,
          confirmPassword: stuPw
        })
      });
      assert.strictEqual(regStu.status, 201);
      stuCookie = extractCookie(regStu, "fixora_sid");
      stuCsrf = (await regStu.json()).csrfToken;

      const cmpRes = await fetch(`${baseUrl}/api/student/complaints`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: stuCookie,
          "X-CSRF-Token": stuCsrf
        },
        body: JSON.stringify({
          category: "Electrical (Fans / Lights)",
          priority: "High",
          location: "Block A - 105",
          title: `Main switch tripped ${ts}`,
          description: "Power outage in classroom 105."
        })
      });
      assert.strictEqual(cmpRes.status, 201);
      complaintId = (await cmpRes.json()).complaint.id;

      // Simultaneous claim race!
      const [c1, c2] = await Promise.all([
        fetch(`${baseUrl}/api/staff/complaints/${complaintId}/claim`, {
          method: "POST",
          headers: { Cookie: s1Cookie, "X-CSRF-Token": s1Csrf }
        }),
        fetch(`${baseUrl}/api/staff/complaints/${complaintId}/claim`, {
          method: "POST",
          headers: { Cookie: s2Cookie, "X-CSRF-Token": s2Csrf }
        })
      ]);

      const statuses = [c1.status, c2.status].sort((a, b) => a - b);
      assert.deepStrictEqual(statuses, [200, 409]);

      const winnerCookie = c1.status === 200 ? s1Cookie : s2Cookie;
      const winnerCsrf = c1.status === 200 ? s1Csrf : s2Csrf;
      const loserCookie = c1.status === 200 ? s2Cookie : s1Cookie;
      const winnerId = c1.status === 200 ? s1Id : s2Id;

      // Loser no longer sees it in available queue
      const availLoser = await fetch(`${baseUrl}/api/staff/complaints?tab=available`, {
        headers: { Cookie: loserCookie }
      });
      const availList = (await availLoser.json()).complaints;
      assert.ok(!availList.some((x) => x.id === complaintId));

      // Winner posts progress and resolves (+15 pts)
      const progRes = await fetch(`${baseUrl}/api/staff/complaints/${complaintId}/progress`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: winnerCookie,
          "X-CSRF-Token": winnerCsrf
        },
        body: JSON.stringify({ remark: "Replacing faulty MCB breaker." })
      });
      assert.strictEqual(progRes.status, 200);

      const resRes = await fetch(`${baseUrl}/api/staff/complaints/${complaintId}/resolve`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: winnerCookie,
          "X-CSRF-Token": winnerCsrf
        },
        body: JSON.stringify({ resolutionRemark: "MCB replaced and power restored." })
      });
      assert.strictEqual(resRes.status, 200);
      assert.strictEqual((await resRes.json()).pointsAwarded, 15);

      // Duplicate resolve prevented (409)
      const dupRes = await fetch(`${baseUrl}/api/staff/complaints/${complaintId}/resolve`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: winnerCookie,
          "X-CSRF-Token": winnerCsrf
        },
        body: JSON.stringify({ resolutionRemark: "Trying duplicate points." })
      });
      assert.strictEqual(dupRes.status, 409);

      // Leaderboard reflects +15 points & loser sees own myRank
      const lbRes = await fetch(`${baseUrl}/api/staff/leaderboard?period=this_month`, {
        headers: { Cookie: loserCookie }
      });
      assert.strictEqual(lbRes.status, 200);
      const lbData = await lbRes.json();
      const winnerEntry = lbData.leaderboard.find((x) => x.id === winnerId);
      assert.ok(winnerEntry && winnerEntry.points === 15);
      assert.ok(lbData.myRank);

      // Admin sees claimed & resolved staff
      const admCmps = await fetch(`${baseUrl}/api/admin/complaints`, {
        headers: { "X-Admin-Token": adminToken }
      });
      const admCmp = (await admCmps.json()).complaints.find((x) => x.id === complaintId);
      assert.strictEqual(admCmp.status, "Resolved");
      assert.strictEqual(admCmp.resolvedByStaffId, winnerId);
    });

    await test("5. Cross-role isolation and staff logout session invalidation", async () => {
      // Student & Admin cannot access /api/staff/complaints
      const rStu = await fetch(`${baseUrl}/api/staff/complaints`, { headers: { Cookie: stuCookie } });
      assert.strictEqual(rStu.status, 401); // student cookie is ignored for staff routes
      const rAdm = await fetch(`${baseUrl}/api/staff/complaints`, { headers: { "X-Admin-Token": adminToken } });
      assert.strictEqual(rAdm.status, 403);

      // Staff cannot access /api/admin/students or /api/student/complaints
      const rStaffAdm = await fetch(`${baseUrl}/api/admin/students`, { headers: { Cookie: s1Cookie } });
      assert.strictEqual(rStaffAdm.status, 401);
      const rStaffStu = await fetch(`${baseUrl}/api/student/complaints`, { headers: { Cookie: s1Cookie } });
      assert.strictEqual(rStaffStu.status, 401);

      // Logout revokes staff session
      const lo = await fetch(`${baseUrl}/api/auth/logout`, {
        method: "POST",
        headers: { Cookie: s1Cookie, "X-CSRF-Token": s1Csrf, "X-Portal-Role": "staff" }
      });
      assert.strictEqual(lo.status, 200);
      const afterLo = await fetch(`${baseUrl}/api/staff/complaints`, { headers: { Cookie: s1Cookie } });
      assert.strictEqual(afterLo.status, 401);
    });

    console.log(`\nALL ${passed} STAFF PORTAL TESTS PASSED!`);
  } finally {
    if (complaintId) await pool.query("DELETE FROM complaints WHERE id = $1", [complaintId]).catch(() => {});
    await pool.query("DELETE FROM maintenance_staff WHERE email IN ($1, $2)", [s1Email, s2Email]).catch(() => {});
    await pool.query("DELETE FROM users WHERE email IN ($1, $2, $3, $4)", [
      admEmail,
      stuEmail,
      s1Email,
      s2Email
    ]).catch(() => {});
    server.close();
    await pool.end();
  }
}

runTests().catch((err) => {
  console.error("STAFF PORTAL TEST FAILED:", err);
  process.exit(1);
});
