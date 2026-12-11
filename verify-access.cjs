// Production check: run after 0011_admin_writes.sql. Requires only config.js.
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { readFileSync } = require("node:fs");

const config = readFileSync(`${__dirname}/config.js`, "utf8");
const url = config.match(/supabaseUrl:\s*"([^"]+)"/)[1];
const key = config.match(/supabaseAnonKey:\s*"([^"]+)"/)[1];
const headers = { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
const request = (path, method = "GET", body) =>
  fetch(`${url}/rest/v1/${path}`, { headers, method, body: body === undefined ? undefined : JSON.stringify(body) });

async function read(path) {
  const response = await request(path);
  assert.equal(response.status, 200, path);
  return response.json();
}

async function denied(path, method, body) {
  const response = await request(path, method, body);
  const error = await response.json().catch(() => ({}));
  assert.equal(error.code, "42501", `${method || "GET"} ${path}: expected permission denial, got ${response.status} (${error.code || "no code"})`);
}

async function main() {
  const [[player], [match]] = await Promise.all([
    read("public_players?select=*&limit=1"), read("public_matches?select=*&limit=1"),
  ]);
  assert.ok(player && match, "public player and match views return data");
  assert.ok(!("is_student" in player) && !("is_external_helper" in player));
  assert.ok(!("standard_signup_url" in match) && !("priority_signup_url" in match));
  const tables = ["players", "matches", "injuries", "signups", "saved_squads",
    "match_notes", "coach_notes", "team_content", "team_bookings"];
  await Promise.all(tables.map((table) => denied(`${table}?select=*&limit=0`)));

  // The filter cannot match an existing record. Even if permissions drift,
  // these requests cannot update/delete any data or reach a valid squad.
  const absent = `verify-access-${randomUUID()}`;
  await Promise.all([
    denied(`matches?id=eq.${absent}`, "PATCH", { opponent: "Permission check" }),
    denied(`public_matches?id=eq.${absent}`, "DELETE"),
    denied("rpc/save_match_squad_draft", "POST", {
      p_match_id: absent, p_expected_group: null, p_new_group: absent, p_formation: "4231", p_players: [],
    }),
    denied("rpc/confirm_match_squad", "POST", { p_match_id: absent, p_saved_squad_id: absent }),
  ]);
  const count = await request("rpc/confirmed_signup_count", "POST", { p_match_id: absent });
  assert.equal(count.status, 200);
  assert.equal(await count.json(), null);
  console.log("Public views and signup count verified; private reads, writes and squad RPCs denied.");
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
