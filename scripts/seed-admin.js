require("dotenv").config();
const bcrypt = require("bcryptjs");
const pool = require("../src/db/pool");

const BCRYPT_ROUNDS = 12;

async function seedAdmin() {
  const email = (process.env.ADMIN_EMAIL || "admin@fixora.edu").trim().toLowerCase();
  const name = (process.env.ADMIN_NAME || "Campus Maintenance Admin").trim();
  const initialPassword = process.env.ADMIN_INITIAL_PASSWORD;

  if (!initialPassword || initialPassword.length < 8) {
    throw new Error(
      "ADMIN_INITIAL_PASSWORD must be set in environment variables and be at least 8 characters long."
    );
  }

  const client = await pool.connect();
  try {
    const existing = await client.query("SELECT id, role FROM users WHERE email = $1", [email]);
    if (existing.rowCount > 0) {
      console.log(`Admin account (${email}) already exists (id=${existing.rows[0].id}). No changes made.`);
      return;
    }

    const passwordHash = await bcrypt.hash(initialPassword, BCRYPT_ROUNDS);

    await client.query("BEGIN");
    const userRes = await client.query(
      `INSERT INTO users (email, password_hash, role, name, must_change_password)
       VALUES ($1, $2, 'admin', $3, TRUE)
       RETURNING id, email, role, name, must_change_password`,
      [email, passwordHash, name]
    );
    const adminUser = userRes.rows[0];

    await client.query(
      `INSERT INTO admin_profiles (user_id, department, designation)
       VALUES ($1, 'Administration', 'Campus Maintenance Admin')`,
      [adminUser.id]
    );

    await client.query("COMMIT");
    console.log(`Initial admin seeded: ${adminUser.email} (id=${adminUser.id}, must_change_password=true)`);
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

seedAdmin().catch((err) => {
  console.error("Admin seed failed:", err.message);
  process.exit(1);
});
