/* Supabase mock for the local E2E suite.
   Every request to the project's REST endpoint is intercepted with
   page.route() and answered from tests/fixtures/public-data.js, so the suite
   is deterministic: no credentials, no network, no dependence on whatever
   matches the coach has entered today.

   Match the production access rules: public reads use a safe player
   projection; private tables and writes require the mock admin session. */
const { tables: fixtures, signups: signupsFixture } = require("../fixtures/public-data");

const PUBLIC_TABLES = new Set(["public_players", "public_matches", "appearances", "goals"]);
const ADMIN_TABLES = new Set(["players", "matches", "injuries", "signups", "match_notes", "saved_squads", "coach_notes", "team_content", "team_bookings"]);
const DENY_BODY = JSON.stringify({ message: "E2E mock: request outside the public read set" });
const ADMIN_USER = { id: "admin-user", email: "ycacsoccer@gmail.com" };
const ADMIN_TOKEN = "mock-admin-token";

const clone = (rows) => JSON.parse(JSON.stringify(rows));

function matchesFilters(row, params, fields) {
  return fields.every((field) => {
    const filter = params.get(field);
    if (filter === "is.null") return row[field] === null;
    return !filter?.startsWith("eq.") || String(row[field]) === filter.slice(3);
  });
}

/* `or=(scorer_id.eq.p-chr,assist_id.eq.p-chr)` → rows matching ANY clause. */
function applyOr(rows, expression) {
  const clauses = String(expression).replace(/^\(|\)$/g, "").split(",").map((clause) => {
    const [field, op, ...rest] = clause.split(".");
    return { field, op, value: rest.join(".") };
  }).filter((clause) => clause.field && clause.value);
  if (!clauses.length) return rows;
  return rows.filter((row) => clauses.some(({ field, op, value }) => (
    op === "eq" ? String(row[field]) === value
      : op === "neq" ? String(row[field]) !== value
        : op === "is.null" ? row[field] == null
          : false
  )));
}

async function mockSupabase(page, options = {}) {
  const log = { rest: [], requestedTables: [], denied: [], hosts: new Set() };
  // The signups store is mutable — edits stick for later reads in the same
  // test (wave 33: anyone may add / move / remove signups on the match page).
  const store = options.store || {
    signups: clone(signupsFixture), savedSquads: clone(options.savedSquads || []),
    matches: clone(options.matches || fixtures.matches), players: clone(options.players || fixtures.players),
    appearances: clone(options.appearances || fixtures.appearances), goals: clone(options.goals || fixtures.goals),
    injuries: clone(options.injuries || fixtures.injuries),
    teamBookings: clone(options.teamBookings || []),
  };
  if (!store.injuries) store.injuries = clone(fixtures.injuries);
  log.store = store;

  if (options.admin) await page.addInitScript(({ user, token }) => {
    if (sessionStorage.getItem("mock-admin-initialized")) return;
    sessionStorage.setItem("mock-admin-initialized", "1");
    localStorage.setItem("ycac-session", JSON.stringify({ user, access_token: token, refresh_token: "mock-refresh", expires_at: 4102444800 }));
  }, { user: ADMIN_USER, token: ADMIN_TOKEN });

  await page.route("**/auth/v1/**", (route) => {
    if (new URL(route.request().url()).pathname.endsWith("/logout")) return route.fulfill({ status: 204 });
    const login = route.request().postDataJSON();
    if (!options.allowLogin || login?.email !== ADMIN_USER.email || login.password !== "test-admin-password") {
      return route.fulfill({ status: 400, contentType: "application/json", body: "{}" });
    }
    return route.fulfill({ status: 200, json: { user: ADMIN_USER, access_token: ADMIN_TOKEN, refresh_token: "mock-refresh", expires_in: 3600 } });
  });

  await page.route("**/rest/v1/**", async (route) => {
    const url = new URL(route.request().url());
    log.hosts.add(url.hostname);
    const tail = decodeURIComponent(url.pathname.split("/rest/v1/")[1] || "");
    log.rest.push(`${tail}${url.search}`);

    const table = tail.split("/")[0];
    const method = route.request().method();
    const admin = route.request().headers().authorization === `Bearer ${ADMIN_TOKEN}`;
    if (tail === "rpc/is_coach") {
      return route.fulfill({ status: 200, json: admin });
    }
    if (tail === "rpc/confirmed_signup_count") {
      const id = route.request().postDataJSON().p_match_id;
      const match = store.matches.find((row) => row.id === id);
      const count = !match || (match.ycac_goals != null && match.opponent_goals != null) ? 0
        : store.signups.filter((row) => row.match_id === id && row.status === "confirmed").length;
      return route.fulfill({ status: 200, json: count });
    }
    if (table === "public_players" && method === "GET") {
      log.requestedTables.push(table);
      const rows = store.players.filter((row) => matchesFilters(row, url.searchParams, ["id"])).map((row) => {
        const player = { ...row };
        delete player.is_student;
        delete player.is_external_helper;
        return player;
      });
      return route.fulfill({ status: 200, json: rows });
    }
    if (table === "public_matches" && method === "GET") {
      log.requestedTables.push(table);
      const rows = store.matches.filter((row) => matchesFilters(row, url.searchParams, ["id"]))
        .map(({ standard_signup_url, priority_signup_url, ...match }) => match);
      return route.fulfill({ status: 200, json: rows });
    }
    if ((!admin && (method !== "GET" || !PUBLIC_TABLES.has(table))) ||
        (!PUBLIC_TABLES.has(table) && !ADMIN_TABLES.has(table) &&
          !["rpc/save_match_squad_draft", "rpc/confirm_match_squad"].includes(tail))) {
      log.denied.push(tail);
      return route.fulfill({ status: 401, contentType: "application/json", body: DENY_BODY });
    }
    if (options.squadFeature && ["rpc/save_match_squad_draft", "rpc/confirm_match_squad"].includes(tail)) {
      const json = (status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
      const body = route.request().postDataJSON();
      const match = store.matches.find((row) => row.id === body.p_match_id);
      if (!match) return json(400, { message: "match_missing" });
      if (match.squad_confirmed_at) return json(400, { message: "squad_locked" });
      const active = store.savedSquads.filter((row) => row.match_id === match.id && row.active !== false);
      const groups = [...new Set(active.map((row) => row.saved_squad_id))];
      if (tail.endsWith("save_match_squad_draft")) {
        if (groups.length > 1 || (groups[0] || null) !== body.p_expected_group) return json(400, { message: "squad_stale" });
        active.forEach((row) => { row.active = false; });
        body.p_players.forEach((row) => store.savedSquads.push({ ...row, match_id: match.id, saved_squad_id: body.p_new_group, formation: body.p_formation, active: true }));
        return json(200, body.p_new_group);
      }
      if (match.ycac_goals == null || match.opponent_goals == null) return json(400, { message: "result_required" });
      if (groups.length !== 1 || groups[0] !== body.p_saved_squad_id) return json(400, { message: "squad_stale" });
      if (active.filter((row) => row.selection_type === "starter").length !== 11) return json(400, { message: "squad_invalid" });
      const played = active.filter((row) => row.selection_type === "starter" || row.played === true);
      const ids = new Set(played.map((row) => row.player_id));
      if (store.goals.filter((goal) => goal.match_id === match.id).some((goal) => [goal.scorer_id, goal.assist_id].some((id) => id && !ids.has(id)))) return json(400, { message: "squad_contributor_missing" });
      store.appearances = store.appearances.filter((row) => row.match_id !== match.id).concat(played.map((row) => ({ match_id: match.id, player_id: row.player_id, role: row.selection_type })));
      match.squad_confirmed_at = "2026-11-01T12:00:00Z";
      return json(200, match.squad_confirmed_at);
    }
    log.requestedTables.push(table);

    if (table === "team_bookings") {
      store.teamBookings ||= [];
      if (method === "POST") {
        const row = { ...route.request().postDataJSON(), id: `report-${store.teamBookings.length + 1}` };
        store.teamBookings.push(row);
        return route.fulfill({ status: 201, json: [row] });
      }
      const rows = store.teamBookings.filter((row) => matchesFilters(row, url.searchParams, ["id", "match_id"]));
      if (method === "DELETE") store.teamBookings = store.teamBookings.filter((row) => !rows.includes(row));
      return route.fulfill({ status: 200, json: rows });
    }

    if (table === "players" && options.mutablePlayers) {
      const method = route.request().method();
      const json = (status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
      const rows = store.players.filter((row) => matchesFilters(row, url.searchParams, ["id", "is_ycac_member", "is_ycac_staff", "is_student", "is_external_helper"]));
      if (method === "PATCH") {
        const patch = route.request().postDataJSON() || {};
        rows.forEach((row) => Object.assign(row, patch));
      }
      return json(200, rows);
    }

    if (table === "matches" && options.mutableMatches) {
      const method = route.request().method();
      const json = (status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
      if (method === "POST") {
        const rows = route.request().postDataJSON();
        store.matches.push(...rows);
        return json(201, rows);
      }
      const rows = store.matches.filter((row) => matchesFilters(row, url.searchParams, ["id", "is_official"]));
      if (method === "PATCH") rows.forEach((row) => Object.assign(row, route.request().postDataJSON()));
      return json(200, rows);
    }

    if (table === "injuries") {
      const method = route.request().method();
      const json = (status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
      const slice = () => store.injuries.filter((row) => ["player_id", "updated_at"].every((field) => {
        const filter = url.searchParams.get(field);
        return !filter || !filter.startsWith("eq.") || String(row[field]) === filter.slice(3);
      }));
      if (method === "POST") {
        const body = route.request().postDataJSON() || [];
        const rows = Array.isArray(body) ? body : [body];
        if (rows.some((row) => store.injuries.some((existing) => existing.player_id === row.player_id))) return json(409, { message: "duplicate injury" });
        store.injuries.push(...clone(rows));
        return json(201, rows);
      }
      if (method === "PATCH") {
        const patch = route.request().postDataJSON() || {};
        const targets = slice();
        targets.forEach((row) => Object.assign(row, patch));
        return json(200, targets);
      }
      if (method === "DELETE") {
        const targets = slice();
        store.injuries = store.injuries.filter((row) => !targets.includes(row));
        return json(200, targets);
      }
      return json(200, slice());
    }

    if (table === "signups") { // mutable — the match page's signup editor
      const method = route.request().method();
      const slice = () => store.signups.filter((row) => ["match_id", "player_id"].every((field) => {
        const filter = url.searchParams.get(field);
        return !filter || !filter.startsWith("eq.") || String(row[field]) === filter.slice(3);
      }));
      const json = (status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
      if (method === "POST") {
        const body = route.request().postDataJSON() || [];
        const rows = Array.isArray(body) ? body : [body];
        rows.forEach((row) => {
          const existing = store.signups.find((signup) => signup.match_id === row.match_id && signup.player_id === row.player_id);
          if (existing) Object.assign(existing, row);
          else store.signups.push(row);
        });
        return json(201, rows);
      }
      if (method === "PATCH") {
        const patch = route.request().postDataJSON() || {};
        const targets = slice();
        targets.forEach((row) => Object.assign(row, patch));
        return json(200, targets);
      }
      if (method === "DELETE") {
        const targets = slice();
        store.signups = store.signups.filter((row) => !targets.includes(row));
        return json(200, targets);
      }
      let rows = slice();
      const select = url.searchParams.get("select") || "";
      if (select.includes("players(")) {
        rows = rows.map((row) => ({ ...row, players: fixtures.players.find((player) => player.id === row.player_id) ?? null }));
      }
      return json(200, rows);
    }
    if (options.squadFeature && table === "saved_squads" && route.request().method() === "GET") {
      const id = url.searchParams.get("match_id")?.replace(/^eq\./, "");
      const rows = store.savedSquads.filter((row) => !id || row.match_id === id);
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(rows) });
    }
    if (table === "coach_notes" || table === "match_notes" || table === "saved_squads" || table === "team_content") {
      // no fixture rows for these — reads answer empty, writes acknowledge.
      return route.fulfill({ status: 200, contentType: "application/json", body: "[]" });
    }

    let rows = clone(options.squadFeature && ["matches", "players", "appearances", "goals"].includes(table) ? store[table] : fixtures[table]);

    // Common PostgREST equality filters used across public pages.
    for (const field of ["id", "match_id", "player_id"]) {
      const filter = url.searchParams.get(field);
      if (filter && filter.startsWith("eq.")) {
        const wanted = filter.slice(3);
        rows = rows.filter((row) => String(row[field]) === wanted);
      }
    }
    const or = url.searchParams.get("or");
    if (or) rows = applyOr(rows, or);

    const order = url.searchParams.get("order");
    if (order === "display_name") rows.sort((a, b) => a.display_name.localeCompare(b.display_name));
    if (order === "date") rows.sort((a, b) => String(a.date).localeCompare(String(b.date)));

    // PostgREST embedding: `select=*,matches(date,opponent,…)` on a child row
    const select = url.searchParams.get("select") || "";
    if (select.includes("matches(")) {
      rows = rows.map((row) => ({ ...row, matches: (options.squadFeature ? store.matches : fixtures.matches).find((match) => match.id === row.match_id) ?? null }));
    }
    if (select.includes("players(")) {
      rows = rows.map((row) => ({ ...row, players: (options.squadFeature ? store.players : fixtures.players).find((player) => player.id === row.player_id) ?? null }));
    }

    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(rows) });
  });

  return log;
}

/* pageerror + console.error collector — a spec asserts it stays empty. */
function watchErrors(page) {
  const errors = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });
  return errors;
}

/* The public pages must read from the project itself, never another host. */
function publicOnly(log) {
  return log.denied.length === 0
    && [...log.hosts].every((host) => host.endsWith(".supabase.co"))
    && log.requestedTables.every((table) => PUBLIC_TABLES.has(table));
}

/* No horizontal scrollbar: document fits the viewport (+1px tolerance). */
async function fitsViewport(page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
}

const mockAdmin = (page, options = {}) => mockSupabase(page, { ...options, admin: true });

module.exports = { mockSupabase, mockAdmin, watchErrors, publicOnly, fitsViewport, PUBLIC_TABLES };
