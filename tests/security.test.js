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
  const stu1Email = `sec.s1.${ts}@college.edu`;
  const stu1Roll = String(Math.floor(10000000000 + Math.random() * 89999999999));
  const stu2Email = `sec.s2.${ts}@college.edu`;
  const stu2Roll = String(Math.floor(10000000000 + Math.random() * 89999999999));
  const stuPw = "StudentPass123";
  const admEmail = `sec.adm.${ts}`;
  const admPw = "SecAdmin#2026";

  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  }

  try {
    const admHash = await bcrypt.hash(admPw, 10);
    const admIns = await pool.query(
      "INSERT INTO users (email, password_hash, role, name, account_status, must_change_password) VALUES ($1, $2, 'admin', 'Sec Admin', 'active', FALSE) RETURNING id",
      [admEmail, admHash]
    );
    await pool.query(
      "INSERT INTO admin_profiles (user_id, department, designation) VALUES ($1, 'Security', 'Lead')",
      [admIns.rows[0].id]
    );

    const reg1 = await fetch(`${baseUrl}/api/auth/student/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: "Sec Student 1",
        enrollmentNumber: stu1Roll,
        course: "BCA",
        semester: "Sem 6",
        email: stu1Email,
        password: stuPw,
        confirmPassword: stuPw
      })
    });
    assert.strictEqual(reg1.status, 201);
    const stu1Cookie = extractCookie(reg1);
    const stu1Csrf = (await reg1.json()).csrfToken;

    const reg2 = await fetch(`${baseUrl}/api/auth/student/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: "Sec Student 2",
        enrollmentNumber: stu2Roll,
        course: "BCA",
        semester: "Sem 4",
        email: stu2Email,
        password: stuPw,
        confirmPassword: stuPw
      })
    });
    assert.strictEqual(reg2.status, 201);
    const stu2Cookie = extractCookie(reg2);

    await test("1. Security headers (CSP, X-Content-Type-Options, Referrer-Policy, Permissions-Policy, X-Request-Id)", async () => {
      const r = await fetch(`${baseUrl}/student`);
      assert.strictEqual(r.status, 200);
      const csp = r.headers.get("content-security-policy") || "";
      assert.ok(csp.includes("script-src 'self'"));
      assert.ok(!csp.includes("'unsafe-eval'"));
      assert.ok(csp.includes("frame-ancestors 'none'"));
      assert.strictEqual(r.headers.get("x-content-type-options"), "nosniff");
      assert.strictEqual(r.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
      assert.ok(r.headers.get("permissions-policy"));
      assert.ok(r.headers.get("x-request-id"));
      assert.strictEqual(r.headers.get("strict-transport-security"), null, "No HSTS on non-prod localhost");
    });

    await test("2. Origin rejection on disallowed Origin + structured error format", async () => {
      const r = await fetch(`${baseUrl}/api/auth/student/login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://evil.example.com"
        },
        body: JSON.stringify({ email: stu1Email, password: stuPw })
      });
      assert.strictEqual(r.status, 403);
      const data = await r.json();
      assert.strictEqual(data.success, false);
      assert.strictEqual(data.code, "ORIGIN_REJECTED");
      assert.ok(data.requestId);
    });

    await test("3. Spoofed image upload (HTML disguised as PNG) is rejected by magic-byte check (400)", async () => {
      const fakePngB64 = Buffer.from("<script>alert(1)</script>").toString("base64");
      const r = await fetch(`${baseUrl}/api/student/complaints`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: stu1Cookie,
          "X-CSRF-Token": stu1Csrf
        },
        body: JSON.stringify({
          category: "Electrical (Fans / Lights)",
          priority: "Low",
          location: "Room 101",
          title: "Spoofed upload test",
          description: "Testing magic-byte validation on image upload.",
          photoData: `data:image/png;base64,${fakePngB64}`
        })
      });
      assert.strictEqual(r.status, 400);
      const data = await r.json();
      assert.ok(data.error.includes("signature"));
    });

    let createdCmpId = "";
    await test("4. Valid PNG upload + SQLi/XSS payload stored safely without error (201) & cross-student IDOR blocked (404)", async () => {
      // Minimal valid 1x1 PNG bytes
      const validPngB64 =
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
      const r = await fetch(`${baseUrl}/api/student/complaints`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: stu1Cookie,
          "X-CSRF-Token": stu1Csrf
        },
        body: JSON.stringify({
          category: "Electrical (Fans / Lights)",
          priority: "Medium",
          location: "Block C ' OR 1=1 --",
          title: `<script>alert('xss')</script> ${ts}`,
          description: "'; DROP TABLE complaints; -- harmless SQLi test string.",
          photoData: `data:image/png;base64,${validPngB64}`
        })
      });
      assert.strictEqual(r.status, 201);
      createdCmpId = (await r.json()).complaint.id;

      // Cross-student IDOR blocked
      const idor = await fetch(`${baseUrl}/api/student/complaints/${createdCmpId}`, {
        headers: { Cookie: stu2Cookie }
      });
      assert.strictEqual(idor.status, 404);
    });

    await test("5. Malformed JSON (400) and oversized payload (413) return structured errors", async () => {
      const badJson = await fetch(`${baseUrl}/api/auth/student/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{bad-json"
      });
      assert.strictEqual(badJson.status, 400);
      assert.strictEqual((await badJson.json()).code, "INVALID_JSON");

      const bigBody = JSON.stringify({ pad: "a".repeat(1200000) });
      const tooBig = await fetch(`${baseUrl}/api/auth/student/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: bigBody
      });
      assert.strictEqual(tooBig.status, 413);
      assert.strictEqual((await tooBig.json()).code, "PAYLOAD_TOO_LARGE");
    });

    await test("6. Route-specific login rate limiter triggers 429 with Retry-After", async () => {
      const targetEmail = `brute.${ts}@college.edu`;
      let got429 = false;
      let retryAfter = null;
      for (let i = 0; i < 12; i++) {
        const res = await fetch(`${baseUrl}/api/auth/student/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: targetEmail, password: "WrongPassword123" })
        });
        if (res.status === 429) {
          got429 = true;
          retryAfter = res.headers.get("retry-after");
          const data = await res.json();
          assert.strictEqual(data.code, "RATE_LIMITED");
          break;
        }
        assert.strictEqual(res.status, 401);
      }
      assert.ok(got429, "Login rate limiter should trigger 429 after repeated failures");
      assert.ok(retryAfter, "Retry-After header should be present on 429");
    });

    console.log(`\nALL ${passed} SECURITY TESTS PASSED!`);
  } finally {
    await pool.query("DELETE FROM users WHERE email IN ($1, $2, $3)", [
      stu1Email,
      stu2Email,
      admEmail
    ]).catch(() => {});
    server.close();
    await pool.end();
  }
}

runTests().catch((err) => {
  console.error("SECURITY TEST FAILED:", err);
  process.exit(1);
});
