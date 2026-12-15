const assert = require("node:assert/strict");
const test = require("node:test");
const {
  eventKind, eventDate, eventUrl, calendarGroups, existingFixture, kickoffOf, rosterLookup, planSignups, applyPlan, SOURCE,
} = require("../../scripts/update-band-signups.cjs");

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

test("calendar imports group signup rounds, skip holidays and use existing fixtures", () => {
  const event = (id, title) => ({ date: "2026-12-26", id: `4/102232383/${id}/19700101`, title });
  const dates = [
    event("101", "TML Division 3 vs Rovers [STANDARD]"),
    event("102", "TML Division 3 vs Rovers [YC&AC Priority]"),
    event("103", "YC&AC 練習試合（9人制または11人制） / YC&AC Training Match (9v9 or 11v11)"),
    event("104", "Food and drinks"),
    event("105", "中止 / Training Match (9v9 or 11v11)"),
    { ...event("106", "Christmas Day"), id: "5/4/647/20261226" },
  ];
  const [league, friendly] = calendarGroups(dates);
  assert.deepEqual(Object.keys(league.events), ["standard", "priority"]);
  assert.equal(friendly.opponent, "Training Match (9v9 or 11v11)");
  assert.equal(friendly.standalone, true);
  assert.equal(calendarGroups(dates).length, 2);
  const match = { id: "m099", date: league.date, competition: league.competition, opponent: "Rovers" };
  assert.equal(existingFixture([match], league), match);
  const moved = { ...match, date: "2026-12-27", standard_signup_url: league.events.standard.url };
  assert.equal(existingFixture([moved], league), moved);
  assert.throws(() => existingFixture([match, moved], league), /Multiple site fixtures/);
});

test("import prefers the actual kickoff to the BAND meetup time", () => {
  assert.equal(kickoffOf("15:30 集合\n⚽ 16:00–17:45 練習試合", "Saturday, Dec 26, 2026 3:30 PM - 5:45 PM"), "16:00");
  assert.equal(kickoffOf("9:00 集合\n9:30 大会の試合開始予定", "Monday, Jan 11, 2027 9:00 AM - 4:00 PM"), "09:30");
  assert.equal(kickoffOf("🕡 集合：18:30\n⚽ プレー時間：19:00〜21:30", "Saturday, Dec 19, 2026 7:00 PM - 9:30 PM"), "19:00");
  assert.equal(kickoffOf("Meet at 3:30 PM", "Saturday, Dec 26, 2026 3:30 PM"), null);
  assert.equal(kickoffOf("", "Saturday, Dec 26, 2026 3:30 PM"), "15:30");
});

test("a renamed All-Star derby still matches its original BAND fixture", () => {
  const title = "YC&AC Pulse 2026 All-Star Blue vs Red Derby 2026 11v11";
  const [derby] = calendarGroups([{ date: "2026-12-19", title, id: "4/102232383/1036792225/19700101" }]);
  assert.equal(derby.opponent, title);
  assert.equal(derby.standalone, true);
  assert.equal(eventKind(title, derby), "standard");
  const original = { id: "b-event-eed79b8cbdbb62bf06d7", date: derby.date, competition: derby.competition, opponent: "Year-End In-House 7v7" };
  assert.equal(existingFixture([original], derby), original);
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
