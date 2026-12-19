/* Verifies stats.js against the data in Supabase — the engine's regression
   snapshot (Phase 12 rewired this off gviz; the whole suite now reads one
   source of truth). The 19 Dec 2026 snapshot includes the confirmed 15 Nov
   Jetro squad, the 21 Nov Albion and 6 Dec BFC Tokyo results, scorers and
   confirmed squads, the 13 Dec Votty result and confirmed lineup, and the
   eleven profiles added for the December derby.
   The baseline excludes the confirmed 31 Oct squad's
   appearances so those can be checked separately. Other live data changes
   still require a deliberate snapshot update.
   Usage: node verify-stats.cjs */

const fs = require("fs");
const path = require("path");
const YCACStats = require("./stats.js");

const readConfig = () => {
  const source = fs.readFileSync(path.join(__dirname, "config.js"), "utf8");
  const grab = (key) => source.match(new RegExp(`${key}:\\s*"([^"]*)"`))?.[1] || "";
  return { url: grab("supabaseUrl"), publishable: grab("supabaseAnonKey") };
};
const config = readConfig();
const anonHeaders = { apikey: config.publishable, Authorization: `Bearer ${config.publishable}`, "Content-Type": "application/json" };

async function grab(table, query = "select=*") {
  const response = await fetch(`${config.url}/rest/v1/${table}?${query}`, { headers: anonHeaders });
  if (!response.ok) throw new Error(`${table}: ${response.status} ${await response.text()}`);
  return response.json();
}

const EXPECTED = {
  rows: { players: 59, matches: 20, appearances: 238, goals: 55 },
  counts: { all: 17, tml: 10, friendly: 7, players: 59, used: 42 },
  players: {
    rick: { tml: "8/10", friendly: "7/7", all: "15/17", tier: "core", reliability: 88 },
    urabe: { tml: "9/10", friendly: "7/7", all: "16/17", tier: "core" },
    hitoshi: { tml: "8/10", friendly: "6/7", all: "14/17", tier: "core" },
    // Core is TML-only (>= 67% of TML matches): friendly attendance never demotes.
    sun: { tml: "4/10", friendly: "2/7", all: "6/17", tier: "rotation" },
    kouhei: { tml: "3/10", friendly: "2/7", all: "5/17", tier: "depth" },
    yuto: { tml: "0/10", friendly: "7/7", all: "7/17", tier: "depth" },
    masashi: { tml: "9/10", friendly: "1/7", all: "10/17", tier: "core" },
    liu_hantang: { tml: "1/10", friendly: "0/7", all: "1/17", tier: "depth" }, // added 06 Oct (first TML appearance)
    ryuji: { tier: "inactive" },
    micah: { tier: "inactive" },
    ryuichi_shiba: { tml: "1/10", friendly: "0/7", all: "1/17", tier: "depth" },
    ito_taiyo: { tml: "1/10", friendly: "0/7", all: "1/17", tier: "depth" },
  },
};

const show = (stat, total) => `${stat}/${total}`;

async function main() {
  const [players, matches, appearances, goals] = await Promise.all(
    ["public_players", "public_matches", "appearances", "goals"].map((table) => grab(table)));
  const kilimanjaro = matches.find((match) => match.id === "m007");
  const jetro = matches.find((match) => match.id === "m008");
  const albion = matches.find((match) => match.id === "m009");
  const bfc = matches.find((match) => match.id === "m010");
  const vottyFixture = matches.find((match) => match.id === "m011");
  const confirmed = Boolean(kilimanjaro?.squad_confirmed_at);
  const matchApps = appearances.filter((row) => row.match_id === "m007");
  const baselineApps = confirmed ? appearances.filter((row) => row.match_id !== "m007") : appearances;

  // signups is a team-only table; the tier engine doesn't need it (tiers come
  // from appearances alone), so the public snapshot passes none.
  const season = YCACStats.computeSeason({ players, matches, appearances, goals });
  const baseline = confirmed ? YCACStats.computeSeason({ players, matches, appearances: baselineApps, goals }) : season;
  const byId = new Map(baseline.players.map((entry) => [entry.id, entry]));

  const checks = [];
  const check = (label, actual, expected) => checks.push({ label, actual, expected, ok: String(actual) === String(expected) });

  check("Players rows", players.length, EXPECTED.rows.players);
  check("Matches rows", matches.length, EXPECTED.rows.matches);
  check("Baseline appearances rows", baselineApps.length, EXPECTED.rows.appearances);
  check("Goals rows", goals.length, EXPECTED.rows.goals);
  check("Played matches", baseline.counts.matches.all, EXPECTED.counts.all);
  check("TML matches", baseline.counts.matches.tml, EXPECTED.counts.tml);
  check("Friendly matches", baseline.counts.matches.friendly, EXPECTED.counts.friendly);
  check("Players in squad", baseline.counts.players, EXPECTED.counts.players);
  check("Baseline players used", baseline.counts.used, EXPECTED.counts.used);
  check("31 Oct result", kilimanjaro ? `${kilimanjaro.ycac_goals}–${kilimanjaro.opponent_goals}` : "MISSING", "2–2");
  check("31 Oct scorers", goals.filter((goal) => goal.match_id === "m007").map((goal) => goal.scorer_id).sort().join(","), "masashi,ryu");
  check("31 Oct squad confirmed", confirmed, true);
  check("31 Oct starting XI", matchApps.filter((row) => row.role === "starter").map((row) => row.player_id).sort().join(","),
    "daichi,hitoshi,jude,murat,rick,ryu,ryuichi_shiba,shouchi,take,takeru,urabe");
  check("31 Oct substitutes who played", matchApps.filter((row) => row.role === "sub").map((row) => row.player_id).sort().join(","), "masashi,shinnosuke,umit");
  check("15 Nov result", jetro ? `${jetro.ycac_goals}–${jetro.opponent_goals}` : "MISSING", "1–2");
  check("15 Nov scorer", goals.filter((goal) => goal.match_id === "m008").map((goal) => goal.scorer_id).sort().join(","), "ryoga");
  check("15 Nov squad confirmed", Boolean(jetro?.squad_confirmed_at), true);
  const jetroApps = appearances.filter((row) => row.match_id === "m008");
  check("15 Nov starting XI", jetroApps.filter((row) => row.role === "starter").map((row) => row.player_id).sort().join(","),
    "daichi,hiramatsu,hitoshi,ito_taiyo,jude,kosei,masashi,rick,ryoga,take,urabe");
  check("15 Nov substitutes who played", jetroApps.filter((row) => row.role === "sub").map((row) => row.player_id).sort().join(","), "chevy,mo,shouchi,umit");
  check("21 Nov result", albion ? `${albion.ycac_goals}–${albion.opponent_goals}` : "MISSING", "5–0");
  check("21 Nov scorers", goals.filter((goal) => goal.match_id === "m009").map((goal) => goal.scorer_id).sort().join(","), "jude,kosei,masashi,mo,rick");
  check("21 Nov squad confirmed", Boolean(albion?.squad_confirmed_at), true);
  const albionApps = appearances.filter((row) => row.match_id === "m009");
  check("21 Nov starting XI", albionApps.filter((row) => row.role === "starter").map((row) => row.player_id).sort().join(","),
    "hiramatsu,hitoshi,jude,kosei,masashi,rick,ryuichi_shiba,shinnosuke,shouchi,umit,urabe");
  check("21 Nov substitutes who played", albionApps.filter((row) => row.role === "sub").map((row) => row.player_id).sort().join(","), "chevy,hubert,mo");
  // The league listed this under "YC&AC" by mistake; the user confirmed Pulse.
  check("6 Dec fixture details", bfc ? `${bfc.date}|${bfc.opponent}|${bfc.competition}|${bfc.home_away}|${bfc.kickoff}` : "MISSING",
    "2026-12-06|BFC Tokyo|TML Division 3|home|11:00");
  check("6 Dec result", bfc ? `${bfc.ycac_goals}–${bfc.opponent_goals}` : "MISSING", "1–5");
  check("6 Dec scorer", goals.filter((goal) => goal.match_id === "m010").map((goal) => goal.scorer_id).sort().join(","), "jude");
  check("6 Dec squad confirmed", Boolean(bfc?.squad_confirmed_at), true);
  const bfcApps = appearances.filter((row) => row.match_id === "m010");
  check("6 Dec starting XI", bfcApps.filter((row) => row.role === "starter").map((row) => row.player_id).sort().join(","),
    "hiramatsu,hitoshi,jude,masashi,murayama_chihiro,rick,shinnosuke,take,tsukahara_kouta,urabe,yuito_kanai");
  check("6 Dec substitutes who played", bfcApps.filter((row) => row.role === "sub").map((row) => row.player_id).sort().join(","), "mo,ryoga,umit");
  check("13 Dec fixture", vottyFixture ? `${vottyFixture.date}|${vottyFixture.opponent}|${vottyFixture.competition}|${vottyFixture.home_away}|${vottyFixture.kickoff}` : "MISSING",
    "2026-12-13|Votty SC|TML Division 3|home|11:00");
  check("13 Dec result", vottyFixture ? `${vottyFixture.ycac_goals}–${vottyFixture.opponent_goals}` : "MISSING", "2–3");
  check("13 Dec scorers", goals.filter((goal) => goal.match_id === "m011").map((goal) => goal.scorer_id).sort().join(","), "jude,ryoga");
  check("13 Dec squad confirmed", Boolean(vottyFixture?.squad_confirmed_at), true);
  const vottyApps = appearances.filter((row) => row.match_id === "m011");
  check("13 Dec starting XI", vottyApps.filter((row) => row.role === "starter").map((row) => row.player_id).sort().join(","),
    "cain_ginnane,hiramatsu,hitoshi,jude,masashi,murayama_chihiro,ryoga,shinya,tsukahara_kouta,umit,urabe");
  check("13 Dec substitutes who played", vottyApps.filter((row) => row.role === "sub").map((row) => row.player_id).sort().join(","), "chevy,mo");
  const bandFixtures = [
    ["b-event-eed79b8cbdbb62bf06d7", "2026-12-19|YC&AC Pulse 2026 All-Star Blue vs Red Derby 2026 11v11|19:00"],
    ["b-event-920e92fb6f9141f9f92f", "2026-12-26|Training Match (9v9 or 11v11)|16:00"],
    ["b-event-4546f407043e04c5b2b1", "2027-01-11|YC&AC Soccer 7s – O30 Spring Series 2027|09:30"],
  ];
  for (const [id, expected] of bandFixtures) {
    const match = matches.find((row) => row.id === id);
    check(`BAND fixture ${expected.split("|")[0]}`, match ? `${match.date}|${match.opponent}|${match.kickoff}` : "MISSING", expected);
  }
  if (confirmed) {
    const actual = new Map(season.players.map((entry) => [entry.id, entry]));
    const pickedIds = new Set(matchApps.map((row) => row.player_id));
    for (const [id, entry] of byId) {
      check(`${id} confirmed-match contribution`, actual.get(id).competitions.tml.played,
        entry.competitions.tml.played + (pickedIds.has(id) ? 1 : 0));
    }
  }

  for (const [id, expected] of Object.entries(EXPECTED.players)) {
    const entry = byId.get(id);
    if (!entry) { checks.push({ label: `${id} exists`, actual: "MISSING", expected: "present", ok: false }); continue; }
    const buckets = { tml: season.counts.matches.tml, friendly: season.counts.matches.friendly, all: season.counts.matches.all };
    for (const bucket of ["tml", "friendly", "all"]) {
      if (expected[bucket]) check(`${id} ${bucket}`, show(entry.competitions[bucket].played, buckets[bucket]), expected[bucket]);
    }
    if (expected.tier) check(`${id} tier`, entry.tier, expected.tier);
    if (expected.reliability != null) check(`${id} reliability`, entry.reliability, expected.reliability);
  }

  // Data-quality flags the coach dashboard will surface (reported, not fatal).
  const shirtNumbers = new Map();
  for (const player of players) {
    if (!player.shirt_number) continue;
    shirtNumbers.set(player.shirt_number, [...(shirtNumbers.get(player.shirt_number) || []), player.display_name]);
  }
  const duplicates = [...shirtNumbers.entries()].filter(([, names]) => names.length > 1);
  const missingPhotos = players.filter((player) => !player.photo_path).length;

  console.log("\nYC&AC Pulse — stats engine verification\n");
  console.log(`Season: ${season.counts.matches.all} played (${season.counts.matches.tml} TML · ${season.counts.matches.friendly} friendly) · ${season.counts.matches.upcoming} upcoming`);
  console.log(`Squad: ${season.counts.players} players · ${season.counts.used} used\n`);

  const pad = (value, width) => String(value).padEnd(width);
  console.log(pad("TIER", 10) + pad("PLAYER", 12) + pad("POS", 6) + pad("TML", 7) + pad("FRIENDLY", 10) + pad("ALL", 8) + pad("REL", 5) + "GOALS");
  for (const tier of YCACStats.TIER_ORDER) {
    for (const entry of YCACStats.ranked(season.tiers[tier])) {
      console.log(
        pad(tier.toUpperCase(), 10) + pad(entry.display_name, 12) + pad(entry.position_group, 6) +
        pad(show(entry.competitions.tml.played, season.counts.matches.tml), 7) +
        pad(show(entry.competitions.friendly.played, season.counts.matches.friendly), 10) +
        pad(show(entry.competitions.all.played, season.counts.matches.all), 8) +
        pad(entry.reliability ?? "–", 5) + entry.competitions.all.goals);
    }
  }

  console.log("\nChecks:");
  let failed = 0;
  for (const item of checks) {
    if (!item.ok) failed += 1;
    console.log(`  ${item.ok ? "OK  " : "FAIL"} ${item.label}: ${item.actual}${item.ok ? "" : ` (expected ${item.expected})`}`);
  }

  console.log("\nData-quality flags:");
  console.log(`  ${duplicates.length ? duplicates.map(([no, names]) => `duplicate shirt #${no}: ${names.join(", ")}`).join("\n  ") : "no duplicate shirt numbers"}`);
  console.log(`  ${missingPhotos} players with no photo yet (coach uploads from the profile page)`);
  console.log(`  ${appearances.filter((app) => !app.minutes).length}/${appearances.length} appearances missing minutes`);

  console.log(`\n${failed ? `${failed} CHECK(S) FAILED — data may have changed since the 19 Dec 2026 snapshot (bump EXPECTED deliberately)` : "All checks passed."}`);
  process.exit(failed ? 1 : 0);
}

main().catch((error) => { console.error(error); process.exit(1); });
