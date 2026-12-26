/**
 * FIXORA - Frontend Shared Constants (js/data.js)
 * ------------------------------------------------
 * All authentication, users, profiles, sessions, complaints, and status history
 * are stored in PostgreSQL via Express APIs.
 */

const COMPLAINT_CATEGORIES = [
  "Electrical (Fans / Lights)",
  "Projector / Smart Board",
  "Cleanliness & Washrooms",
  "Water Leakage / Plumbing",
  "Furniture (Desks / Benches)",
  "Wi-Fi / Network",
  "Drinking Water",
  "Other Maintenance"
];

function initializeDatabase() {
  // Remove any legacy localStorage demo keys
  localStorage.removeItem("fixora_users_v1");
  localStorage.removeItem("fixora_session_v1");
  localStorage.removeItem("fixora_student_counter_v1");
  localStorage.removeItem("fixora_complaints_v1");
  localStorage.removeItem("fixora_id_counter_v1");
  localStorage.removeItem("fixora_numeric_ids_v2");
  localStorage.removeItem("fixora_enrollment_11_v3");
}
