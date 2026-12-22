import test from "node:test";
import assert from "node:assert/strict";
import { isAdminRole, isValidDate, summarizeRecord, validateRecord } from "./validation.js";

test("validates real calendar dates", () => {
  assert.equal(isValidDate("2024-02-29"), true);
  assert.equal(isValidDate("2025-02-29"), false);
  assert.equal(isValidDate("2025-13-01"), false);
});

test("normalizes the entry date and computes server-side totals", () => {
  const result = validateRecord({
    entryDate: "1900-01-01",
    scoreProduct: true,
    scoreSocial: true,
    prospects: [["Sam", "", ""], ["", "", ""]],
    ratings: ["5", 4, "invalid"],
  }, "2025-06-07");

  assert.equal(result.error, undefined);
  assert.equal(result.record.entryDate, "2025-06-07");
  assert.deepEqual(summarizeRecord(result.record), {
    dailyScore: 2,
    conversations: 1,
    leadershipScore: 9,
  });
});

test("rejects malformed or oversized records", () => {
  assert.match(validateRecord([], "2025-06-07").error, /JSON object/);
  assert.match(validateRecord({ prospects: Array(101).fill([]) }, "2025-06-07").error, /100 rows/);
  assert.match(validateRecord({ note: "x".repeat(101 * 1024) }, "2025-06-07").error, /100 KB/);
});

test("recognizes only an explicit admin role", () => {
  assert.equal(isAdminRole("user,admin"), true);
  assert.equal(isAdminRole("user"), false);
  assert.equal(isAdminRole("not-admin"), false);
});
