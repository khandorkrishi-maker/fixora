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

const COMPLAINT_PRIORITIES = ["Low", "Medium", "High"];
const PRIORITY_POINTS = {
  Low: 5,
  Medium: 10,
  High: 15
};

const COMPLAINT_STATUSES = ["Pending", "In Progress", "Resolved"];
const MAINTENANCE_TEAMS = [
  "Unassigned",
  "Electrical Team",
  "Plumbing Staff",
  "IT & Network Support",
  "Housekeeping Team",
  "Carpentry & Furniture",
  "General Maintenance"
];
const STAFF_TEAMS = MAINTENANCE_TEAMS.filter((t) => t !== "Unassigned");

const LOCATION_AREA_TYPES = [
  "Classroom",
  "Computer Laboratory",
  "Science Laboratory",
  "Library",
  "Washroom",
  "Staff Room",
  "Office",
  "Corridor",
  "Other"
];

module.exports = {
  COMPLAINT_CATEGORIES,
  COMPLAINT_PRIORITIES,
  PRIORITY_POINTS,
  COMPLAINT_STATUSES,
  MAINTENANCE_TEAMS,
  STAFF_TEAMS,
  LOCATION_AREA_TYPES
};
