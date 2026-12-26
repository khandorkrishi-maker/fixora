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
  const stuEmail = `rep.stu.${ts}@college.edu`;
  const stuRoll = String(Math.floor(10000000000 + Math.random() * 89999999999));
  const stuPw = "StudentPass123";
  const admEmail = `rep.adm.${ts}`;
  const admPw = "AdminReport#2026";

  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  }

  try {
    const admHash = await bcrypt.hash(admPw, 10);
    const admIns = await pool.query(
      `INSERT INTO users (email, password_hash, role, name, account_status, must_change_password)
       VALUES ($1, $2, 'admin', 'Report Admin', 'active', FALSE)
       RETURNING id`,
      [admEmail, admHash]
    );
    await pool.query(
      "INSERT INTO admin_profiles (user_id, department, designation) VALUES ($1, 'Admin', 'Lead')",
      [admIns.rows[0].id]
    );

    const regRes = await fetch(`${baseUrl}/api/auth/student/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: "Report Student",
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

    // Submit a complaint with commas/quotes to test CSV escaping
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
        location: "Block A, Room \"101\"",
        title: `Flickering light, Lab ${ts}`,
        description: "Tube light flickers constantly, needs replacement."
      })
    });
    assert.strictEqual(cmpRes.status, 201);

    const admLogin = await fetch(`${baseUrl}/api/auth/admin/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: admEmail, password: admPw })
    });
    assert.strictEqual(admLogin.status, 200);
    const admData = await admLogin.json();
    const adminToken = admData.adminToken;

    await test("1. Students cannot access /api/admin/reports/* endpoints (403)", async () => {
      const r1 = await fetch(`${baseUrl}/api/admin/reports/overview`, { headers: { Cookie: stuCookie } });
      assert.strictEqual(r1.status, 403);
      const r2 = await fetch(`${baseUrl}/api/admin/reports/export?datasets=complaints`, { headers: { Cookie: stuCookie } });
      assert.strictEqual(r2.status, 403);
    });

    await test("2. Admin /api/admin/reports/overview returns all 9 datasets", async () => {
      const r = await fetch(`${baseUrl}/api/admin/reports/overview`, {
        headers: { "X-Admin-Token": adminToken }
      });
      assert.strictEqual(r.status, 200);
      const data = await r.json();
      assert.strictEqual(data.totalDatasets, 9);
      assert.ok(data.totalRecords >= 1);
    });

    await test("3. Admin /api/admin/reports/preview returns filtered count and filename", async () => {
      const r = await fetch(
        `${baseUrl}/api/admin/reports/preview?datasets=complaints&scope=filtered&priority=High`,
        { headers: { "X-Admin-Token": adminToken } }
      );
      assert.strictEqual(r.status, 200);
      const data = await r.json();
      assert.ok(data.totalRecords >= 1);
      assert.ok(data.expectedFilename.endsWith(".csv"));
    });

    await test("4. Single CSV export escapes commas/quotes, uses UTF-8, and excludes secrets/base64", async () => {
      const r = await fetch(
        `${baseUrl}/api/admin/reports/export?datasets=complaints&scope=all`,
        { headers: { "X-Admin-Token": adminToken } }
      );
      assert.strictEqual(r.status, 200);
      assert.ok(r.headers.get("content-type").includes("text/csv"));
      const rawBuf = Buffer.from(await r.arrayBuffer());
      assert.strictEqual(rawBuf[0], 0xef);
      assert.strictEqual(rawBuf[1], 0xbb);
      assert.strictEqual(rawBuf[2], 0xbf);
      const csv = rawBuf.toString("utf8").slice(1);
      assert.ok(csv.startsWith("Complaint ID,Title,Description"));
      assert.ok(csv.includes(`"Flickering light, Lab ${ts}"`));
      assert.ok(csv.includes('"Block A, Room ""101"""'));
      assert.ok(!csv.includes("password_hash") && !csv.includes("data:image/"));
    });

    await test("5. Multi-dataset export returns a valid ZIP archive containing separate CSV files", async () => {
      const r = await fetch(
        `${baseUrl}/api/admin/reports/export?datasets=complaints,students,teams&scope=all`,
        { headers: { "X-Admin-Token": adminToken } }
      );
      assert.strictEqual(r.status, 200);
      assert.ok(r.headers.get("content-type").includes("application/zip"));
      const buf = Buffer.from(await r.arrayBuffer());
      assert.strictEqual(buf[0], 0x50); // 'P'
      assert.strictEqual(buf[1], 0x4b); // 'K'
      assert.ok(buf.toString("utf8").includes("fixora-complaints-"));
      assert.ok(buf.toString("utf8").includes("fixora-students-"));
      assert.ok(buf.toString("utf8").includes("fixora-teams-"));
    });

    console.log(`\nALL ${passed} DATA & REPORTS TESTS PASSED!`);
  } finally {
    await pool.query("DELETE FROM users WHERE email IN ($1, $2)", [stuEmail, admEmail]).catch(() => {});
    server.close();
    await pool.end();
  }
}

runTests().catch((err) => {
  console.error("REPORTS TEST FAILED:", err);
  process.exit(1);
});
