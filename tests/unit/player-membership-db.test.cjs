const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { PGlite } = require("@electric-sql/pglite");

test("the membership migration is nullable, preserves existing data and is safe to retry", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec("create table public.players (id text primary key, display_name text not null);");
  await db.exec("insert into public.players(id, display_name) values ('a', 'Ada'), ('b', 'Ben'), ('c', 'Chris');");
  const migration = fs.readFileSync(path.join(__dirname, "../../supabase/migrations/0006_player_membership.sql"), "utf8");
  await db.exec(migration);
  let rows = (await db.query("select id, display_name, is_ycac_member from public.players order by id")).rows;
  assert.deepEqual(rows, [
    { id: "a", display_name: "Ada", is_ycac_member: null },
    { id: "b", display_name: "Ben", is_ycac_member: null },
    { id: "c", display_name: "Chris", is_ycac_member: null },
  ]);
  await db.exec("update public.players set is_ycac_member = true where id = 'a'; update public.players set is_ycac_member = false where id = 'b';");
  await db.exec(migration);
  rows = (await db.query("select id, display_name, is_ycac_member from public.players order by id")).rows;
  assert.deepEqual(rows, [
    { id: "a", display_name: "Ada", is_ycac_member: true },
    { id: "b", display_name: "Ben", is_ycac_member: false },
    { id: "c", display_name: "Chris", is_ycac_member: null },
  ]);
  await db.exec("insert into public.players(id, display_name) values ('d', 'Dana');");
  assert.equal((await db.query("select is_ycac_member from public.players where id = 'd'")).rows[0].is_ycac_member, null);

  await db.exec("insert into public.players(id, display_name, is_ycac_member) values ('umit', 'Umit', false);");
  await db.exec(fs.readFileSync(path.join(__dirname, "../../supabase/migrations/0008_player_staff.sql"), "utf8"));
  const staff = (await db.query("select id, is_ycac_member, is_ycac_staff from public.players order by id")).rows;
  assert.deepEqual(staff, [
    { id: "a", is_ycac_member: true, is_ycac_staff: false },
    { id: "b", is_ycac_member: false, is_ycac_staff: false },
    { id: "c", is_ycac_member: null, is_ycac_staff: false },
    { id: "d", is_ycac_member: null, is_ycac_staff: false },
    { id: "umit", is_ycac_member: false, is_ycac_staff: true },
  ]);
  await assert.rejects(db.exec("update public.players set is_ycac_staff = true where id = 'c'"), { code: "23514" });

  const externalHelpers = fs.readFileSync(path.join(__dirname, "../../supabase/migrations/0009_external_helpers.sql"), "utf8");
  await db.exec(externalHelpers);
  assert.equal((await db.query("select count(*)::int as unset from public.players where is_external_helper is distinct from false")).rows[0].unset, 0);
  await db.exec("update public.players set is_external_helper = true where id = 'b'; insert into public.players(id, display_name) values ('e', 'Evan');");
  await db.exec(externalHelpers);
  const { rows: helperRows } = await db.query("select id, is_external_helper from public.players where id in ('b', 'e') order by id");
  assert.deepEqual(helperRows, [{ id: "b", is_external_helper: true }, { id: "e", is_external_helper: false }]);
});
