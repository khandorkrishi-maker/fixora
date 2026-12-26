# FIXORA — College Complaint & Maintenance Management System

**FIXORA** is a web-based college complaint and maintenance management system with a **Node.js + Express + PostgreSQL** authentication backend and a **vanilla HTML/CSS/JavaScript** frontend.

---

## 1. Prerequisites

- **Node.js** v18+ (tested on v26.x) and **npm**
- **PostgreSQL** 14+ (local PostgreSQL, Neon, Supabase, or Render Postgres)

---

## 2. Installation & Database Setup

1. Clone or open the project directory (`fixora/`).
2. Install dependencies:
   ```bash
   npm install
   ```
3. Copy `.env.example` to `.env` and configure your environment variables:
   ```bash
   cp .env.example .env
   ```
4. Update `.env` with your PostgreSQL connection string and initial admin credentials:
   ```env
   PORT=3001
   NODE_ENV=development
   DATABASE_URL=postgresql://user:password@host:5432/fixora?sslmode=require

   SESSION_TTL_MINUTES=120
   IDLE_TIMEOUT_MINUTES=30
   RESET_TOKEN_TTL_MINUTES=30
   ALLOWED_ORIGINS=

   ADMIN_EMAIL=admin@fixora.edu
   ADMIN_NAME=Campus Maintenance Admin
   ADMIN_INITIAL_PASSWORD=YourStrongInitialPassword!
   ```
   > **Note:** Never commit `.env` or `.env.local` to version control. Both are listed in `.gitignore`.

5. Run PostgreSQL migrations:
   ```bash
   npm run migrate
   ```

6. Seed the initial administrator account (one-time safe initialization; never overwrites an existing admin password):
   ```bash
   npm run seed:admin
   ```
   The initial admin account is created with `must_change_password = true` and will be required to set a new password on first login.

---

## 3. Running & Testing

- **Start development server:**
  ```bash
  npm run dev
  ```
  Open `http://localhost:3001` in your browser.

- **Run authentication & security test suite:**
  ```bash
  npm run test:auth
  ```

---

## 4. Authentication Architecture & Endpoints

- `POST /api/auth/student/register` — Public student registration (validates full name, 11-digit enrollment number, course, semester, email, password + confirm password; always creates `student` role)
- `POST /api/auth/student/login` — Student login (HTTP-only cookie session + CSRF token)
- `POST /api/auth/admin/login` — Admin login (HTTP-only cookie session + CSRF token; enforces `must_change_password` on first login)
- `POST /api/auth/logout` — Server-side session invalidation (CSRF-protected)
- `GET /api/auth/me` — Restore authenticated user profile & role from server session
- `POST /api/auth/change-password` — Change password with session regeneration (CSRF-protected)
- `POST /api/auth/forgot-password` — Generates cryptographically random, single-use, hashed reset token
- `POST /api/auth/reset-password` — Validates token hash, expiry, and single-use status, updates password, and invalidates all sessions

### Password Reset Email Note (SMTP)
No SMTP provider is configured in Phase 1. In non-production (`NODE_ENV !== "production"`), `/api/auth/forgot-password` returns `devResetToken` so password reset flows can be tested safely without fake email delivery. In production, configure an SMTP transport before enabling email-based password reset delivery.

---

## 5. Deployment Instructions (Free-Tier Hosting)

1. Provision a managed PostgreSQL database (e.g., Neon or Render Postgres) and set `DATABASE_URL`.
2. Set environment variables on your host (Render, Railway, etc.):
   - `NODE_ENV=production` (enables `Secure` cookies; `server.js` sets `trust proxy = 1`)
   - `DATABASE_URL=...`
   - `SESSION_TTL_MINUTES=120`
   - `IDLE_TIMEOUT_MINUTES=30`
   - `ALLOWED_ORIGINS=https://your-app-domain.com`
3. Run migrations and seed the initial admin once:
   ```bash
   npm run migrate
   npm run seed:admin
   ```
4. Start the app with:
   ```bash
   npm start
   ```
