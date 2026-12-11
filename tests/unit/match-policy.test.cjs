const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { PGlite } = require("@electric-sql/pglite");
const { officialStatus, participationFee, feeForAppearance } = require("../../match-policy.js");

test("match type overrides the legacy competition, and fees use confirmed membership", () => {
  const league = { competition: "TML Division 3" };
  const friendly = { competition: "Friendly Match" };
  const student = { is_ycac_member: false, is_student: true };
  const nonStudent = { is_ycac_member: false, is_student: false };
  const unknown = { is_ycac_member: false, is_student: null };

  assert.equal(officialStatus(league), true);
  assert.equal(officialStatus(friendly), false);
  assert.equal(officialStatus({ competition: "Other" }), null);
  assert.equal(participationFee(student, league), 500);
  assert.equal(participationFee(student, friendly), 500);
  assert.equal(participationFee(nonStudent, league), 1000);
  assert.equal(participationFee(nonStudent, friendly), 500);
  assert.equal(participationFee(nonStudent, { ...league, is_official: false }), 500);
  assert.equal(participationFee(nonStudent, { ...friendly, is_official: true }), 1000);
  assert.equal(participationFee(unknown, friendly), 500);
  assert.equal(participationFee(unknown, league), 1000);
  assert.equal(participationFee({ is_ycac_member: false }, league), 1000);
  assert.equal(participationFee(nonStudent, {}), null);
  assert.equal(participationFee({ is_student: true }, league), null);
  assert.equal(participationFee({ is_ycac_member: true, is_student: true }, league), null);
});

test("appearance fees distinguish member exemptions, known rates, and missing data", () => {
  const official = { is_official: true };
  const nonMember = { is_ycac_member: false, is_student: false };
  assert.deepEqual(feeForAppearance({ is_ycac_member: true }, official), { amount: 0, reason: "member" });
  assert.deepEqual(feeForAppearance({ ...nonMember, is_ycac_staff: true }, {}), { amount: 0, reason: "staff" });
  assert.deepEqual(feeForAppearance({ primary_position: "CB" }, { is_official: false }, "GK"), { amount: 0, reason: "goalkeeper" });
  assert.deepEqual(feeForAppearance({ primary_position: "GK" }, {}), { amount: 0, reason: "goalkeeper" });
  assert.deepEqual(feeForAppearance({ ...nonMember, primary_position: "GK" }, official, "CB"), { amount: 1000, reason: "standard" });
  assert.equal(participationFee({ ...nonMember, is_ycac_staff: true }, official), null);
  assert.deepEqual(feeForAppearance({}, official), { amount: null, reason: "membershipUnknown" });
  assert.deepEqual(feeForAppearance(nonMember, official), { amount: 1000, reason: "standard" });
  assert.deepEqual(feeForAppearance({ is_ycac_member: false }, official), { amount: 1000, reason: "standard" });
  assert.deepEqual(feeForAppearance(nonMember, {}), { amount: null, reason: "rateUnknown" });
});

test("the migration defaults legacy matches and preserves explicit changes on retry", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create table public.players (id text primary key);
    create table public.matches (id text primary key, competition text);
    insert into public.players values ('a');
    insert into public.matches values ('f', 'Friendly Match'), ('l', 'TML Division 3'), ('x', 'Other');
  `);
  const migration = fs.readFileSync(path.join(__dirname, "../../supabase/migrations/0007_match_participation.sql"), "utf8");
  await db.exec(migration);
  const types = async () => (await db.query("select is_official from matches order by id")).rows.map((row) => row.is_official);
  assert.deepEqual(await types(), [false, true, null]);
  assert.deepEqual((await db.query("select is_student from players")).rows, [{ is_student: null }]);
  await db.exec("update matches set is_official = false where id = 'l'; update players set is_student = true;");
  await db.exec(migration);
  assert.deepEqual(await types(), [false, false, null]);
  assert.deepEqual((await db.query("select is_student from players")).rows, [{ is_student: true }]);
  await db.exec("insert into matches (id, competition, is_official) values ('y', 'TML Division 3', null), ('z', 'TML Division 3', false);");
  assert.deepEqual(await types(), [false, false, null, true, false]);
});
