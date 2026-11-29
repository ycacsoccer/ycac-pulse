const assert = require("node:assert/strict");
const test = require("node:test");
const { eventKind, eventDate, eventUrl, rosterLookup, planSignups, applyPlan, SOURCE } = require("../../scripts/update-band-signups.cjs");

test("BAND events must belong to the expected group, fixture and RSVP list", () => {
  const match = { opponent: "BFC Tokyo", competition: "TML Division 3" };
  assert.equal(eventKind("TMLディビジョン3 vs BFC Tokyo [STANDARD] / TML Division 3 vs BFC Tokyo [STANDARD]", match), "standard");
  assert.equal(eventKind("TML Division 3 Match 5 vs BFC Tokyo [YC&AC Priority]", match), "priority");
  assert.equal(eventKind("Friendly Match vs BFC Tokyo [STANDARD]", match), null);
  assert.equal(eventKind("TML Division 3 vs BFC Tokyo Reserves [STANDARD]", match), null);
  assert.equal(eventDate("Sunday, Dec 6, 2026 10:00 AM - 1:00 PM"), "2026-12-06");
  assert.equal(eventDate("Sign in to view this event"), null);
  const url = "https://band.us/band/102232383/schedule/4%2F102232383%2F1036013385%2F19700101";
  assert.equal(eventUrl(`${url}?referrer=calendar`), url.replace("https://", "https://www."));
  assert.throws(() => eventUrl(url.replace("band.us", "example.com")), /YC&AC Pulse/);
  assert.throws(() => eventUrl(url.replaceAll("102232383", "1234")), /direct BAND event URL/);
});

const players = [
  { id: "keeper", display_name: "Keeper" },
  { id: "forward", display_name: "Forward" },
  { id: "old", display_name: "Old response" },
  { id: "reserve", display_name: "Reserve" },
  { id: "injured", display_name: "Injured" },
  { id: "lee-a", display_name: "Lee" },
  { id: "lee-b", display_name: "Lee" },
];

test("sync deduplicates Priority and Standard, preserves manual rows and clears only safe withdrawals", () => {
  const lookup = rosterLookup(players, { "GK (YC&AC)": "keeper" });
  const rows = [
    { name: "GK (YC&AC)", status: "confirmed" },
    { name: "keeper", status: "declined" },
    { name: "Forward", status: "confirmed" },
    { name: "Reserve", status: "declined" },
    { name: "Reserve", status: "waitlist" },
    { name: "Injured", status: "confirmed" },
  ];
  const prior = { player_id: "forward", entered_by: SOURCE, status: "waitlist" };
  const withdrawn = { player_id: "old", entered_by: SOURCE, status: "confirmed" };
  const existing = [prior, withdrawn, { player_id: "injured", entered_by: null, status: "unavailable" }];
  const plan = planSignups(rows, existing, lookup);
  assert.deepEqual(plan.inserts, [
    { player_id: "keeper", status: "confirmed" },
    { player_id: "reserve", status: "waitlist" },
  ]);
  assert.deepEqual(plan.updates, [{ current: prior, status: "confirmed" }]);
  assert.deepEqual(plan.manual, [{ player_id: "injured", current: "unavailable", status: "confirmed" }]);
  assert.deepEqual(plan.removals, [withdrawn]);
  const ambiguous = planSignups([...rows, { name: "Lee", status: "confirmed" }], existing, lookup);
  assert.deepEqual(ambiguous.unresolved, ["Lee"]);
  assert.deepEqual(ambiguous.removals, []);
  assert.equal(ambiguous.held, 1);
});

test("applying the sync can neither replace an existing insert nor mutate a newer edit", async () => {
  const calls = [];
  const db = async (table, query, options) => {
    calls.push({ table, query, options });
    return options.method === "PATCH" ? [options.body] : [];
  };
  const old = { player_id: "old", entered_by: SOURCE, status: "confirmed", responded_at: null };
  const prior = { player_id: "forward", entered_by: SOURCE, status: "waitlist", responded_at: "2026-11-29T02:00:00Z" };
  const result = await applyPlan(db, "m010", {
    inserts: [{ player_id: "keeper", status: "confirmed" }],
    updates: [{ current: prior, status: "confirmed" }],
    removals: [old],
  });
  assert.deepEqual(result, { inserted: 0, updated: 1, removed: 0, skipped: 2 });
  assert.equal(calls[0].options.prefer, "resolution=ignore-duplicates,return=representation");
  assert.equal(calls[1].query.responded_at, `eq.${prior.responded_at}`);
  assert.equal(calls[2].query.responded_at, "is.null");
  assert.ok(calls.slice(1).every((call) => call.query.entered_by === `eq.${SOURCE}` && call.query.match_id === "eq.m010"));
});
