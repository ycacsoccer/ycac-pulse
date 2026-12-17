const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { PGlite } = require("@electric-sql/pglite");

const migrations = path.join(__dirname, "../../supabase/migrations");
const adminId = "00000000-0000-4000-8000-000000000001";
const otherId = "00000000-0000-4000-8000-000000000002";

test("only the verified administrator can access private rows or write through tables, storage or RPCs", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema storage;
    create table auth.users (id uuid primary key, email text not null, email_confirmed_at timestamptz);
    create function auth.jwt() returns jsonb language sql stable as
      $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
    create function auth.role() returns text language sql stable as $$ select auth.jwt()->>'role' $$;
    create table storage.buckets (id text primary key, name text, public boolean);
    create table storage.objects (name text primary key, bucket_id text not null);
    alter table storage.objects enable row level security;
    grant usage on schema storage to anon, authenticated;
    grant all on storage.objects to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant usage on sequences to authenticated, service_role;
    insert into auth.users values ('${adminId}', 'ycacsoccer@gmail.com', now()),
      ('${otherId}', 'other@example.test', now());
  `);
  const retryMigrations = new Set(["0010_public_read_models.sql", "0011_admin_writes.sql", "0012_player_band_membership.sql"]);
  for (const file of fs.readdirSync(migrations).filter((name) => name.endsWith(".sql")).sort()) {
    const sql = fs.readFileSync(path.join(migrations, file), "utf8");
    await db.exec(sql);
    if (retryMigrations.has(file)) await db.exec(sql);
  }
  await db.exec(`
    insert into public.coach_roster(email, user_id) values ('other@example.test', '${otherId}');
    insert into public.players(id, display_name, is_student, is_external_helper, is_pulse_band_member)
      values ('test', 'Test Player', true, true, true);
    insert into public.players(id, display_name)
      select 'test-' || n, 'Test Player ' || n from generate_series(1, 10) as n;
    insert into public.matches(id,date,competition,opponent,ycac_goals,opponent_goals)
      values ('fixture', (now() at time zone 'Asia/Tokyo')::date + 1, 'TML Division 3', 'Fixture', null, null),
        ('past', (now() at time zone 'Asia/Tokyo')::date, 'TML Division 3', 'Past kickoff', null, null),
        ('played', '2026-12-06', 'TML Division 3', 'Played', 1, 0);
    update public.matches set kickoff = '0:00' where id = 'past';
    update public.matches set standard_signup_url = 'https://example.test/internal' where id = 'fixture';
    insert into public.signups(match_id,player_id,status)
      values ('fixture','test','confirmed'), ('fixture','test-1','waitlist'), ('past','test','confirmed');
    insert into public.appearances(match_id,player_id,role) values ('fixture','test','starter'), ('played','test','starter');
    insert into public.goals(match_id,scorer_id) values ('fixture','test'), ('played','test');
    insert into public.team_bookings(match_id,player_id) values ('played','test');
    insert into storage.objects values ('public.jpg','player-photos');
  `);
  const setRole = async (role, id) => {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({
      role, sub: id, email: "ycacsoccer@gmail.com",
    })]);
    await db.exec(`set role ${role}`);
  };
  const rows = async (sql) => (await db.query(sql)).rows;
  const save = `select public.save_match_squad_draft('fixture',null,'draft','4231',
    '[{"player_id":"test","selection_type":"starter","slot_order":0}]', null)`;

  for (const [role, id] of [["anon"], ["authenticated", otherId]]) {
    await setRole(role, id);
    const [player] = await rows("select * from public.public_players where id = 'test'");
    assert.equal(player.is_pulse_band_member, true);
    assert.equal((await rows("select is_pulse_band_member from public.public_players where id = 'test-1'"))[0].is_pulse_band_member, null);
    assert.equal(player.is_student, undefined);
    assert.equal(player.is_external_helper, undefined);
    const [fixture] = await rows("select * from public.public_matches where id = 'fixture'");
    assert.equal(fixture.standard_signup_url, undefined);
    assert.equal(fixture.priority_signup_url, undefined);
    assert.equal((await rows("select public.confirmed_signup_count('fixture') as count"))[0].count, 1);
    assert.equal((await rows("select public.confirmed_signup_count('past') as count"))[0].count, null);
    assert.equal((await rows("select public.confirmed_signup_count('played') as count"))[0].count, null);
    assert.equal((await rows("select * from storage.objects")).length, 1);
    await assert.rejects(db.exec("update public.public_players set is_pulse_band_member = false"), { code: "42501" });
    assert.deepEqual(await rows("select match_id from public.appearances"), [{ match_id: "played" }]);
    assert.deepEqual(await rows("select match_id from public.goals"), [{ match_id: "played" }]);
    await assert.rejects(db.exec(save), { code: "42501" });
    await assert.rejects(db.exec("select public.confirm_match_squad('played','draft')"), { code: "42501" });
    await assert.rejects(db.exec("insert into storage.objects values ('no.jpg','player-photos')"), { code: "42501" });
    if (role === "anon") {
      for (const table of ["players", "matches", "signups", "saved_squads", "match_notes", "team_content", "injuries", "coach_notes", "team_bookings"]) {
        await assert.rejects(db.exec(`select * from public.${table}`), { code: "42501" });
      }
      await assert.rejects(db.exec("update public.matches set opponent_goals = 4"), { code: "42501" });
    } else {
      assert.equal((await rows("select public.is_coach() as admin"))[0].admin, false);
      assert.deepEqual(await rows("select is_student from public.players"), []);
      assert.deepEqual(await rows("select standard_signup_url from public.matches"), []);
      assert.deepEqual(await rows("select * from public.team_bookings"), []);
      assert.deepEqual(await rows("update public.players set is_pulse_band_member = false where id = 'test' returning id"), []);
      assert.equal((await rows("update public.matches set opponent_goals = 4 returning id")).length, 0);
      await assert.rejects(db.exec("insert into public.team_bookings(match_id,player_id) values ('played','test')"), { code: "42501" });
    }
  }
  await setRole("authenticated", adminId);
  assert.equal((await rows("select public.is_coach() as admin"))[0].admin, true);
  assert.equal((await rows("select is_student from public.players where id = 'test'"))[0].is_student, true);
  assert.equal((await rows(save))[0].save_match_squad_draft, "draft");
  assert.equal((await rows("select saved_by from public.saved_squads"))[0].saved_by, "ycacsoccer@gmail.com");
  await db.exec(`
    update public.players set is_pulse_band_member = false where id = 'test';
    update public.matches set opponent_goals = 2 where id = 'played';
    select public.save_match_squad_draft('played', null, 'matchday', '4231',
      (select jsonb_agg(jsonb_build_object('player_id', id, 'selection_type', 'starter', 'slot_order', n))
       from (select id, row_number() over (order by id) - 1 as n from public.players) selection), null);
    select public.confirm_match_squad('played', 'matchday');
  `);
  await assert.rejects(db.exec("delete from public.appearances where match_id = 'played'"), /squad_locked/);
  await assert.rejects(db.exec("select public.confirm_match_squad('played', 'matchday')"), /squad_locked/);
  await db.exec("insert into storage.objects values ('admin.jpg','player-photos')");
  await setRole("anon");
  assert.equal((await rows("select is_pulse_band_member from public.public_players where id = 'test'"))[0].is_pulse_band_member, false);
  assert.equal((await rows("select count(*)::int as count from public.appearances where match_id = 'played'"))[0].count, 11);
});
