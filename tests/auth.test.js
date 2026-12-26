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

  const testEmail = `test.student.${Date.now()}@college.edu`;
  const testRollNo = String(Math.floor(10000000000 + Math.random() * 89999999999));
  const testPassword = "StudentPass123";
  const adminEmail = (process.env.ADMIN_EMAIL || "admin@fixora.edu").trim().toLowerCase();
  const adminInitPw = process.env.ADMIN_INITIAL_PASSWORD;

  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  }

  try {
    await test("1. Unauthenticated API access is rejected (401)", async () => {
      for (const path of ["/api/auth/me", "/api/student/profile", "/api/admin/profile", "/api/admin/students"]) {
        const res = await fetch(`${baseUrl}${path}`);
        assert.strictEqual(res.status, 401, `${path} should return 401`);
      }
    });

    await test("2. Malformed JSON and mismatched Origin are rejected", async () => {
      const badJson = await fetch(`${baseUrl}/api/auth/student/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{bad-json"
      });
      assert.strictEqual(badJson.status, 400);

      const badOrigin = await fetch(`${baseUrl}/api/auth/student/login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://evil.example.com"
        },
        body: JSON.stringify({ email: testEmail, password: testPassword })
      });
      assert.strictEqual(badOrigin.status, 403);
    });

    await test("3. Invalid enrollment number and password mismatch are rejected (400)", async () => {
      const badRoll = await fetch(`${baseUrl}/api/auth/student/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: "Bad Roll",
          enrollmentNumber: "12345",
          course: "BCA",
          semester: "Sem 6",
          email: testEmail,
          password: testPassword,
          confirmPassword: testPassword
        })
      });
      assert.strictEqual(badRoll.status, 400);

      const badConfirm = await fetch(`${baseUrl}/api/auth/student/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: "Mismatch Pw",
          enrollmentNumber: testRollNo,
          course: "BCA",
          semester: "Sem 6",
          email: testEmail,
          password: testPassword,
          confirmPassword: "DifferentPassword123"
        })
      });
      assert.strictEqual(badConfirm.status, 400);
    });

    let studentCookie = "";
    let studentCsrf = "";

    await test("4. Student registration sets HTTP-only cookie and ignores injected role", async () => {
      const res = await fetch(`${baseUrl}/api/auth/student/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: "Test Student",
          enrollmentNumber: testRollNo,
          course: "BCA",
          semester: "Sem 6",
          email: testEmail,
          password: testPassword,
          confirmPassword: testPassword,
          role: "admin"
        })
      });
      assert.strictEqual(res.status, 201);
      const setCookie = res.headers.get("set-cookie") || "";
      assert.ok(setCookie.includes("HttpOnly"), "Session cookie must be HttpOnly");
      studentCookie = extractCookie(res);
      assert.ok(studentCookie.startsWith("fixora_sid="));
      const data = await res.json();
      assert.strictEqual(data.user.email, testEmail);
      assert.strictEqual(data.user.role, "student");
      assert.strictEqual(data.user.rollNo, testRollNo);
      assert.strictEqual(data.user.course, "BCA");
      assert.strictEqual(data.user.semester, "Sem 6");
      studentCsrf = data.csrfToken;
      assert.ok(studentCsrf);
    });

    await test("5. Duplicate email and duplicate enrollment are prevented (409)", async () => {
      const resEmail = await fetch(`${baseUrl}/api/auth/student/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: "Dup Email",
          enrollmentNumber: "99999999999",
          course: "BCA",
          semester: "Sem 6",
          email: testEmail,
          password: testPassword,
          confirmPassword: testPassword
        })
      });
      assert.strictEqual(resEmail.status, 409);

      const resRoll = await fetch(`${baseUrl}/api/auth/student/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: "Dup Roll",
          enrollmentNumber: testRollNo,
          course: "BCA",
          semester: "Sem 6",
          email: `other.${Date.now()}@college.edu`,
          password: testPassword,
          confirmPassword: testPassword
        })
      });
      assert.strictEqual(resRoll.status, 409);
    });

    await test("6. Student session accesses student route (200) and is blocked from admin routes (403)", async () => {
      const stuRes = await fetch(`${baseUrl}/api/student/profile`, {
        headers: { Cookie: studentCookie }
      });
      assert.strictEqual(stuRes.status, 200);

      const admRes = await fetch(`${baseUrl}/api/admin/students`, {
        headers: { Cookie: studentCookie }
      });
      assert.strictEqual(admRes.status, 403);
    });

    await test("7. Refresh /api/auth/me maintains valid session", async () => {
      const res = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Cookie: studentCookie }
      });
      assert.strictEqual(res.status, 200);
      const data = await res.json();
      assert.strictEqual(data.user.email, testEmail);
    });

    await test("8. CSRF protection rejects missing/invalid token and logout invalidates session", async () => {
      const badCsrf = await fetch(`${baseUrl}/api/auth/logout`, {
        method: "POST",
        headers: { Cookie: studentCookie }
      });
      assert.strictEqual(badCsrf.status, 403);

      const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
        method: "POST",
        headers: {
          Cookie: studentCookie,
          "X-CSRF-Token": studentCsrf
        }
      });
      assert.strictEqual(logoutRes.status, 200);

      const meAfter = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Cookie: studentCookie }
      });
      assert.strictEqual(meAfter.status, 401);
    });

    await test("9. Incorrect password and wrong-role login return generic 401", async () => {
      const badPw = await fetch(`${baseUrl}/api/auth/student/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: testEmail, password: "WrongPassword" })
      });
      assert.strictEqual(badPw.status, 401);
      const badPwData = await badPw.json();
      assert.strictEqual(badPwData.error, "Invalid email or password.");

      const wrongRole = await fetch(`${baseUrl}/api/auth/admin/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: testEmail, password: testPassword })
      });
      assert.strictEqual(wrongRole.status, 401);
    });

    await test("10. Student login and single-use password reset flow", async () => {
      const loginRes = await fetch(`${baseUrl}/api/auth/student/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: testEmail, password: testPassword })
      });
      assert.strictEqual(loginRes.status, 200);
      const oldCookie = extractCookie(loginRes);

      const forgotRes = await fetch(`${baseUrl}/api/auth/forgot-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: testEmail, role: "student" })
      });
      assert.strictEqual(forgotRes.status, 200);
      const forgotData = await forgotRes.json();
      assert.ok(forgotData.devResetToken, "Dev reset token should be returned in non-production");

      const newPw = "UpdatedPass456";
      const resetRes = await fetch(`${baseUrl}/api/auth/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: forgotData.devResetToken, newPassword: newPw })
      });
      assert.strictEqual(resetRes.status, 200);

      // Single-use enforcement: reusing the same reset token must fail
      const reuseRes = await fetch(`${baseUrl}/api/auth/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: forgotData.devResetToken, newPassword: "AnotherPass789" })
      });
      assert.strictEqual(reuseRes.status, 400);

      // Old session invalidated after password reset
      const oldMe = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Cookie: oldCookie }
      });
      assert.strictEqual(oldMe.status, 401);

      // New password works
      const relogin = await fetch(`${baseUrl}/api/auth/student/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: testEmail, password: newPw })
      });
      assert.strictEqual(relogin.status, 200);
      studentCookie = extractCookie(relogin);
    });

    await test("11. Session expiration and idle timeout reject stale sessions (401)", async () => {
      // Idle timeout check
      await pool.query(
        "UPDATE sessions SET last_seen_at = NOW() - INTERVAL '120 minutes' WHERE user_id = (SELECT id FROM users WHERE email = $1)",
        [testEmail]
      );
      const meIdle = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Cookie: studentCookie }
      });
      assert.strictEqual(meIdle.status, 401);

      // Re-login and test absolute expiration
      const relogin = await fetch(`${baseUrl}/api/auth/student/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: testEmail, password: "UpdatedPass456" })
      });
      assert.strictEqual(relogin.status, 200);
      studentCookie = extractCookie(relogin);

      await pool.query(
        "UPDATE sessions SET expires_at = NOW() - INTERVAL '1 minute' WHERE user_id = (SELECT id FROM users WHERE email = $1)",
        [testEmail]
      );
      const meExpired = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Cookie: studentCookie }
      });
      assert.strictEqual(meExpired.status, 401);
    });

    await test("12. Suspended account cannot log in (401)", async () => {
      await pool.query("UPDATE users SET account_status = 'suspended' WHERE email = $1", [testEmail]);
      const res = await fetch(`${baseUrl}/api/auth/student/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: testEmail, password: "UpdatedPass456" })
      });
      assert.strictEqual(res.status, 401);
      await pool.query("UPDATE users SET account_status = 'active' WHERE email = $1", [testEmail]);
    });

    await test("13. Admin login, force password change, and role-isolated API access", async () => {
      const admLogin = await fetch(`${baseUrl}/api/auth/admin/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: adminEmail, password: adminInitPw })
      });
      assert.strictEqual(admLogin.status, 200);
      let admCookie = extractCookie(admLogin);
      const admData = await admLogin.json();
      assert.strictEqual(admData.user.role, "admin");
      assert.strictEqual(admData.mustChangePassword, true);

      // Blocked until initial password is changed
      const blockedRes = await fetch(`${baseUrl}/api/admin/students`, {
        headers: { Cookie: admCookie }
      });
      assert.strictEqual(blockedRes.status, 403);

      const tempNewAdminPw = "NewStrongAdmin#2026";
      const chgRes = await fetch(`${baseUrl}/api/auth/change-password`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: admCookie,
          "X-CSRF-Token": admData.csrfToken
        },
        body: JSON.stringify({
          currentPassword: adminInitPw,
          newPassword: tempNewAdminPw
        })
      });
      assert.strictEqual(chgRes.status, 200);
      const newAdmCookie = extractCookie(chgRes);
      assert.ok(newAdmCookie && newAdmCookie !== admCookie, "Session must be regenerated after password change");
      admCookie = newAdmCookie;

      // Admin can access admin route
      const studentsRes = await fetch(`${baseUrl}/api/admin/students`, {
        headers: { Cookie: admCookie }
      });
      assert.strictEqual(studentsRes.status, 200);
      const studentsData = await studentsRes.json();
      assert.ok(studentsData.students.some((s) => s.email === testEmail));

      // Admin is blocked from student-only route
      const stuRouteRes = await fetch(`${baseUrl}/api/student/profile`, {
        headers: { Cookie: admCookie }
      });
      assert.strictEqual(stuRouteRes.status, 403);
    });

    console.log(`\nALL ${passed} AUTHENTICATION TESTS PASSED.`);
  } finally {
    // Clean up test student and restore initial admin state
    await pool.query("DELETE FROM users WHERE email = $1", [testEmail]).catch(() => {});
    if (adminInitPw) {
      const origHash = await bcrypt.hash(adminInitPw, 10);
      await pool.query(
        "UPDATE users SET password_hash = $1, must_change_password = TRUE WHERE email = $2",
        [origHash, adminEmail]
      ).catch(() => {});
      await pool.query(
        "DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = $1)",
        [adminEmail]
      ).catch(() => {});
    }
    server.close();
    await pool.end();
  }
}

runTests().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
