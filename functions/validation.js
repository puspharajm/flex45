const MAX_RECORD_BYTES = 100 * 1024;
const SCORE_FIELDS = [
  "scoreProduct",
  "scoreDevelopment",
  "scoreExercise",
  "scoreConversations",
  "scoreProductShare",
  "scoreBusiness",
  "scoreSocial",
];

export function isUuid(value) {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export function isValidDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

export function validateRecord(record, date) {
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    return { error: "Record must be a JSON object." };
  }
  if (Buffer.byteLength(JSON.stringify(record), "utf8") > MAX_RECORD_BYTES) {
    return { error: "Record exceeds the 100 KB limit." };
  }
  if (record.prospects !== undefined && (!Array.isArray(record.prospects) || record.prospects.length > 100)) {
    return { error: "Prospects must contain at most 100 rows." };
  }
  if (record.followups !== undefined && (!Array.isArray(record.followups) || record.followups.length > 100)) {
    return { error: "Follow-ups must contain at most 100 rows." };
  }

  return { record: { ...record, entryDate: date } };
}

export function summarizeRecord(record) {
  const dailyScore = SCORE_FIELDS.reduce((sum, field) => sum + Number(record[field] === true), 0);
  const conversations = Array.isArray(record.prospects)
    ? record.prospects.filter(row => Array.isArray(row) && row.some(value => String(value ?? "").trim())).length
    : 0;
  const leadershipScore = Array.isArray(record.ratings)
    ? record.ratings.reduce((sum, value) => {
      const score = Number(value);
      return sum + (Number.isInteger(score) && score >= 0 && score <= 5 ? score : 0);
    }, 0)
    : 0;
  return { dailyScore, conversations, leadershipScore };
}

export function isAdminRole(role) {
  return typeof role === "string" && role.split(",").some(value => value.trim() === "admin");
}
