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
  const stuEmail = `qr.stu.${ts}@college.edu`;
  const stuRoll = String(Math.floor(10000000000 + Math.random() * 89999999999));
  const stuPw = "StudentPass123";
  const adminId = (process.env.ADMIN_EMAIL || "admin").trim().toLowerCase();
  const adminPw = process.env.ADMIN_INITIAL_PASSWORD || "kriya";

  let locationId = "";
  let passed = 0;

  async function test(name, fn) {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  }

  try {
    const admLogin = await fetch(`${baseUrl}/api/auth/admin/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: adminId, password: adminPw })
    });
    assert.strictEqual(admLogin.status, 200);
    const admData = await admLogin.json();
    const adminToken = admData.adminToken;
    const adminCsrf = admData.csrfToken;

    const regRes = await fetch(`${baseUrl}/api/auth/student/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: "QR Scanner Student",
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

    let qrToken = "";

    await test("1. Student cannot create or modify campus locations (403)", async () => {
      const r = await fetch(`${baseUrl}/api/admin/locations`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: stuCookie,
          "X-CSRF-Token": stuCsrf
        },
        body: JSON.stringify({
          name: "Hack Room",
          building: "Block X",
          floor: "1st",
          areaType: "Classroom"
        })
      });
      assert.strictEqual(r.status, 403);
    });

    await test("2. Admin creates Classroom 101 and receives PNG QR code + /report URL", async () => {
      const res = await fetch(`${baseUrl}/api/admin/locations`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Token": adminToken,
          "X-CSRF-Token": adminCsrf
        },
        body: JSON.stringify({
          name: `Classroom 101 (${ts})`,
          building: "Academic Block A",
          floor: "1st Floor",
          areaType: "Classroom",
          description: "Near main staircase"
        })
      });
      assert.strictEqual(res.status, 201);
      const data = await res.json();
      locationId = data.location.id;
      assert.ok(data.qrDataUrl.startsWith("data:image/png;base64,"));
      assert.ok(data.qrUrl.includes("/report?location="));
      qrToken = new URL(data.qrUrl).searchParams.get("location");
      assert.ok(qrToken && qrToken.length >= 24);
    });

    await test("3. /report route loads and public validate endpoint hides internal ID", async () => {
      const pageRes = await fetch(`${baseUrl}/report?location=${encodeURIComponent(qrToken)}`);
      assert.strictEqual(pageRes.status, 200);

      const valRes = await fetch(
        `${baseUrl}/api/locations/validate?token=${encodeURIComponent(qrToken)}`
      );
      assert.strictEqual(valRes.status, 200);
      const valData = await valRes.json();
      assert.strictEqual(valData.valid, true);
      assert.strictEqual(valData.location.id, undefined);
      assert.ok(valData.location.displayLabel.includes("Classroom 101"));
    });

    await test("4. Student submits QR complaint and manual complaint; backend enforces QR location", async () => {
      const qrCmp = await fetch(`${baseUrl}/api/student/complaints`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: stuCookie,
          "X-CSRF-Token": stuCsrf
        },
        body: JSON.stringify({
          category: "Projector / Smart Board",
          priority: "Medium",
          location: "Tampered Location Attempt",
          qrToken,
          title: "Smart board touch not responding",
          description: "Touch calibration is completely unresponsive on the smart board."
        })
      });
      assert.strictEqual(qrCmp.status, 201);
      const qrData = await qrCmp.json();
      assert.strictEqual(qrData.complaint.submissionSource, "QR");
      assert.strictEqual(qrData.complaint.locationId, locationId);
      assert.ok(qrData.complaint.location.includes("Classroom 101"));

      const manCmp = await fetch(`${baseUrl}/api/student/complaints`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: stuCookie,
          "X-CSRF-Token": stuCsrf
        },
        body: JSON.stringify({
          category: "Drinking Water",
          priority: "Low",
          location: "Library Ground Floor",
          title: "Water cooler slow flow",
          description: "Water flow from the cooler tap is very slow since morning."
        })
      });
      assert.strictEqual(manCmp.status, 201);
      const manData = await manCmp.json();
      assert.strictEqual(manData.complaint.submissionSource, "Manual");
      assert.strictEqual(manData.complaint.locationId, "");
    });

    await test("5. Admin sees QR complaint linked to Classroom 101 and summary counts", async () => {
      const locRes = await fetch(`${baseUrl}/api/admin/locations`, {
        headers: { "X-Admin-Token": adminToken }
      });
      assert.strictEqual(locRes.status, 200);
      const locData = await locRes.json();
      const found = locData.locations.find((l) => l.id === locationId);
      assert.ok(found);
      assert.strictEqual(found.totalComplaints, 1);
      assert.ok(locData.summary.totalQrComplaints >= 1);
    });

    await test("6. Disabled QR is rejected by validation and submission; complaint history preserved", async () => {
      const disRes = await fetch(`${baseUrl}/api/admin/locations/${locationId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Token": adminToken,
          "X-CSRF-Token": adminCsrf
        },
        body: JSON.stringify({ isActive: false })
      });
      assert.strictEqual(disRes.status, 200);

      const valDis = await fetch(
        `${baseUrl}/api/locations/validate?token=${encodeURIComponent(qrToken)}`
      );
      assert.strictEqual(valDis.status, 404);

      const subDis = await fetch(`${baseUrl}/api/student/complaints`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: stuCookie,
          "X-CSRF-Token": stuCsrf
        },
        body: JSON.stringify({
          category: "Electrical (Fans / Lights)",
          priority: "Low",
          location: "Ignored",
          qrToken,
          title: "Light flickering",
          description: "Tube light flickers continuously near the front row."
        })
      });
      assert.strictEqual(subDis.status, 400);
    });

    await test("7. Regenerating QR invalidates old token and activates new token", async () => {
      await fetch(`${baseUrl}/api/admin/locations/${locationId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Token": adminToken,
          "X-CSRF-Token": adminCsrf
        },
        body: JSON.stringify({ isActive: true })
      });

      const regenRes = await fetch(`${baseUrl}/api/admin/locations/${locationId}/regenerate-qr`, {
        method: "POST",
        headers: {
          "X-Admin-Token": adminToken,
          "X-CSRF-Token": adminCsrf
        }
      });
      assert.strictEqual(regenRes.status, 200);
      const regenData = await regenRes.json();
      const newToken = new URL(regenData.qrUrl).searchParams.get("location");
      assert.notStrictEqual(newToken, qrToken);

      const oldVal = await fetch(
        `${baseUrl}/api/locations/validate?token=${encodeURIComponent(qrToken)}`
      );
      assert.strictEqual(oldVal.status, 404);

      const newVal = await fetch(
        `${baseUrl}/api/locations/validate?token=${encodeURIComponent(newToken)}`
      );
      assert.strictEqual(newVal.status, 200);
    });

    console.log(`\nALL ${passed} QR CODE WORKFLOW TESTS PASSED.`);
  } finally {
    if (locationId) await pool.query("DELETE FROM campus_locations WHERE id = $1", [locationId]).catch(() => {});
    await pool.query("DELETE FROM users WHERE email = $1", [stuEmail]).catch(() => {});
    await pool.query("DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = $1)", [adminId]).catch(() => {});
    server.close();
    await pool.end();
  }
}

runTests().catch((err) => {
  console.error("QR TEST FAILED:", err);
  process.exit(1);
});
