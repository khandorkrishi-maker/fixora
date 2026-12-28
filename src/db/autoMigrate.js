const fs = require("fs");
const path = require("path");
const bcrypt = require("bcryptjs");
const pool = require("./pool");
const { logEvent } = require("../utils/logger");
const { AppError } = require("../utils/errors");

let migrationReady = false;
let inFlightMigration = null;

async function applyPendingMigrations() {
  const migrationsDir = path.join(__dirname, "..", "..", "migrations");
  if (!fs.existsSync(migrationsDir)) {
    const envAdminEmail = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
    const envAdminPass = process.env.ADMIN_INITIAL_PASSWORD || "";
    if (envAdminEmail && envAdminPass.length >= 5) {
      const adminCheck = await client.query("SELECT 1 FROM users WHERE role = 'admin' LIMIT 1");
      if (adminCheck.rowCount === 0) {
        const hash = await bcrypt.hash(envAdminPass, 12);
        const adminName = (process.env.ADMIN_NAME || "Campus Maintenance Admin").trim();
        await client.query("BEGIN");
        const uRes = await client.query(
          `INSERT INTO users (email, password_hash, role, name, must_change_password)
           VALUES ($1, $2, 'admin', $3, FALSE)
           ON CONFLICT (email) DO NOTHING
           RETURNING id`,
          [envAdminEmail, hash, adminName]
        );
        if (uRes.rowCount > 0) {
          await client.query(
            `INSERT INTO admin_profiles (user_id, department, designation)
             VALUES ($1, 'Administration', 'Campus Maintenance Admin')
             ON CONFLICT DO NOTHING`,
            [uRes.rows[0].id]
          );
          logEvent("info", "auto_admin_seeded", { email: envAdminEmail });
        }
        await client.query("COMMIT");
      }
    }

    migrationReady = true;
    return;
  }

  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  const client = await pool.connect();
  let currentFile = "init";
  try {
    await client.query("SELECT pg_advisory_lock(7391042)");
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id SERIAL PRIMARY KEY,
        filename VARCHAR(255) NOT NULL UNIQUE,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const appliedRes = await client.query("SELECT filename FROM schema_migrations");
    const appliedSet = new Set(appliedRes.rows.map((r) => r.filename));

    for (const file of files) {
      if (appliedSet.has(file)) continue;
      currentFile = file;
      const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query("INSERT INTO schema_migrations (filename) VALUES ($1)", [file]);
        await client.query("COMMIT");
        logEvent("info", "auto_migration_applied", { filename: file });
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        throw new AppError(
          `Migration ${file} failed (${err.code || err.name || "ERR"}).`,
          500,
          "MIGRATION_FAILED"
        );
      }
    }

    const envAdminEmail = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
    const envAdminPass = process.env.ADMIN_INITIAL_PASSWORD || "";
    if (envAdminEmail && envAdminPass.length >= 5) {
      const adminCheck = await client.query("SELECT 1 FROM users WHERE role = 'admin' LIMIT 1");
      if (adminCheck.rowCount === 0) {
        const hash = await bcrypt.hash(envAdminPass, 12);
        const adminName = (process.env.ADMIN_NAME || "Campus Maintenance Admin").trim();
        await client.query("BEGIN");
        const uRes = await client.query(
          `INSERT INTO users (email, password_hash, role, name, must_change_password)
           VALUES ($1, $2, 'admin', $3, FALSE)
           ON CONFLICT (email) DO NOTHING
           RETURNING id`,
          [envAdminEmail, hash, adminName]
        );
        if (uRes.rowCount > 0) {
          await client.query(
            `INSERT INTO admin_profiles (user_id, department, designation)
             VALUES ($1, 'Administration', 'Campus Maintenance Admin')
             ON CONFLICT DO NOTHING`,
            [uRes.rows[0].id]
          );
          logEvent("info", "auto_admin_seeded", { email: envAdminEmail });
        }
        await client.query("COMMIT");
      }
    }

    migrationReady = true;
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(
      `Migration setup failed at ${currentFile} (${err.code || err.name || "ERR"}).`,
      500,
      "MIGRATION_FAILED"
    );
  } finally {
    await client.query("SELECT pg_advisory_unlock(7391042)").catch(() => {});
    client.release();
  }
}

async function ensureMigrations() {
  if (migrationReady) return;
  if (!inFlightMigration) {
    inFlightMigration = applyPendingMigrations().finally(() => {
      inFlightMigration = null;
    });
  }
  await inFlightMigration;
}

module.exports = { ensureMigrations };
