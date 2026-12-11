// Render check for the public index (verify-render.cjs):
//   node verify-render.cjs
// Executes app.js render() under a minimal DOM stub against live ANON data —
// catches runtime/template errors static checks can't see (an earlier version
// of this test caught the match.match_id bug in the old attendance table).
// Asserts: every querySelector id exists in index.html, both trend charts plot
// one chip per match, scorer bars render, the KPI strips carry three rate
// tiles (wave 21 dropped the attendance tile) and render() never touches an
// attendance element — the tables are gone from page and renderer.
const fs = require("fs");
global.window = globalThis;
global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
global.location = { search: "", href: "http://localhost/", pathname: "/", hash: "" };

const html = fs.readFileSync(__dirname + "/index.html", "utf8");
const htmlIds = new Set([...html.matchAll(/id="([^"]+)"/g)].map((match) => match[1]));
const emptyStateHtml = (html.match(/<template id="empty-state">([\s\S]*?)<\/template>/) || [])[1] || "";
const unknownIds = [];
const elements = new Map();
const makeEl = (id) => ({ id, innerHTML: id === "empty-state" ? emptyStateHtml : "", textContent: "", value: "", hidden: false, title: "", style: {},
  classList: { toggle() {}, add() {}, remove() {} }, setAttribute() {}, getAttribute: () => null, addEventListener() {} });
const bySelector = (selector) => {
  if (!selector.startsWith("#")) return makeEl(selector);
  const id = selector.slice(1);
  if (!elements.has(id)) {
    elements.set(id, makeEl(id));
    if (!htmlIds.has(id)) unknownIds.push(id);
  }
  return elements.get(id);
};
global.document = {
  querySelector: bySelector,
  querySelectorAll: () => [],
  getElementById: (id) => bySelector(`#${id}`),
  documentElement: { lang: "en", dataset: {} },
  addEventListener() {},
  title: "",
};

global.YCACI18n = require("./i18n.js");
require("./config.js");
require("./data.js");
global.YCACData = window.YCACData;
global.YCACStats = require("./stats.js");
global.YCACMatchPolicy = require("./match-policy.js");
require("./agebands.js");
global.YCACAgeBands = window.YCACAgeBands;
require("./charts.js");
global.YCACCharts = window.YCACCharts;
require("./standings.js");
global.YCACStandings = window.YCACStandings;
require("./app.js");

const el = (id) => elements.get(id) || { innerHTML: "", textContent: "" };
const failures = [];
const check = (ok, label, detail = "") => {
  if (!ok) failures.push(label);
  console.log(`${ok ? "OK  " : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};

(async () => {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline && !el("season-record").innerHTML) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  check(unknownIds.length === 0, "every querySelector id exists in index.html", unknownIds.join(", ") || "none unknown");

  // One chip per played match of each bucket — derived from the same live rows
  // the render consumed, so a newly recorded match grows the chart instead of
  // failing a stale hardcoded count (m006 broke `=== 4` in CI).
  const played = await YCACData.select("matches", "select=*&order=date")
    .then((rows) => rows.filter((row) => YCACStats.isFinal(row)))
    .catch(() => null);
  const countFor = (competition) => (played || []).filter((row) => row.competition === competition).length;
  const trend = el("perf-tml-trend").innerHTML;
  const tmlChips = (trend.match(/tv-chip tv-chip-/g) || []).length;
  check(!!played && trend.includes("<svg") && tmlChips === countFor("TML Division 3"),
    "TML trend chart rendered", `${tmlChips}/${countFor("TML Division 3")} chips`);
  const fndTrend = el("perf-friendly-trend").innerHTML;
  const fndChips = (fndTrend.match(/tv-chip tv-chip-/g) || []).length;
  check(!!played && fndTrend.includes("<svg") && fndChips === countFor("Friendly Match"),
    "friendly trend chart rendered", `${fndChips}/${countFor("Friendly Match")} chips`);
  check(el("perf-tml-scorers").innerHTML.includes("goal-bar"), "TML scorer bars rendered");
  check(el("perf-friendly-scorers").innerHTML.includes("goal-bar"), "friendly scorer bars rendered");
  // wave 17 → 21: the KPI rate strip under each trend chart — three tiles per
  // panel (goals/game, conceded/game, win rate); the attendance tile is gone.
  const kpiTiles = (markup) => (markup.match(/class="kpi"/g) || []).length;
  const tmlKpi = el("perf-tml-kpi").innerHTML, fndKpi = el("perf-friendly-kpi").innerHTML;
  const firstKpiValue = (tmlKpi.match(/<strong>([^<]*)</) || [])[1] || "?";
  check(kpiTiles(tmlKpi) === 3 && kpiTiles(fndKpi) === 3 && /[\d]/.test(firstKpiValue),
    "KPI strips render 3 rate tiles per panel", `TML goals/game ${firstKpiValue}`);
  check(!/attendance/i.test(tmlKpi + fndKpi), "no attendance tile in either KPI strip");

  // Current injuries change as players recover; compare the rendered cards with
  // the live rows rather than the original four seeded in October.
  const injuries = await YCACData.select("injuries", "select=*&order=since_date").catch(() => null);
  const injuryCards = (el("injury-list").innerHTML.match(/injury-card/g) || []).length;
  const injuryLinks = Array.isArray(injuries) && injuries.every((row) => el("injury-list").innerHTML.includes(`player.html?id=${encodeURIComponent(row.player_id)}`));
  check(Array.isArray(injuries) && injuryCards === injuries.length && injuryLinks
    && el("squad-status").hidden === (injuries.length === 0),
  "squad status: current injuries rendered", `${injuryCards}/${injuries?.length ?? "?"} cards`);

  // wave 21 — attendance is no longer presented: the page ships no attendance
  // containers and render() never queries one (a stray reference would land in
  // unknownIds above, but assert the intent explicitly too).
  check(!htmlIds.has("tml-attendance") && !htmlIds.has("fnd-attendance") && !htmlIds.has("attendance-search"),
    "index.html ships no attendance containers");
  check(!elements.has("tml-attendance") && !elements.has("fnd-attendance") && !elements.has("attendance-search"),
    "render() never queries an attendance element");
  const anyAttendance = [...elements.values()].some((node) => /attendance/i.test(node.innerHTML || ""));
  check(!anyAttendance, "no rendered output mentions attendance");

  // Players without a recorded age band do not appear in the band counts.
  const agedPlayers = await YCACData.select("players", "select=age_band,active")
    .then((rows) => rows.filter((row) => row.active !== false && YCACAgeBands.ORDER.includes(row.age_band)).length);
  const ageDistribution = el("age-distribution").innerHTML;
  const ageRows = (ageDistribution.match(/class="age-row /g) || []).length;
  const ageTotal = [...ageDistribution.matchAll(/<strong>(\d+)<\/strong>/g)].reduce((sum, match) => sum + Number(match[1]), 0);
  check(ageRows === 5, "age distribution renders all five bands", `${ageRows} bands`);
  check(ageTotal === agedPlayers, "age distribution covers every active player with a known age band", `${ageTotal}/${agedPlayers} players`);

  check(el("fixtures").innerHTML.includes("fixture") || el("fixtures").innerHTML.includes("No data"), "fixtures render (or empty state)", `${(el("fixtures").innerHTML.match(/class="fixture"/g) || []).length} fixtures`);
  const memberSquad = await YCACData.select("players", "select=id&or=(is_ycac_member.eq.true,is_ycac_staff.eq.true)");
  const memberCards = el("squad-chips").innerHTML;
  const cardCount = (memberCards.match(/class="core-player-card"/g) || []).length;
  check(cardCount === memberSquad.length && memberSquad.every(({ id }) => memberCards.includes(`player.html?id=${encodeURIComponent(id)}"`)),
    "core squad contains every YC&AC member and staff player", `${cardCount}/${memberSquad.length} cards`);
  check(el("member-participation-chart").innerHTML.includes("member-trend-bar"), "member participation chart renders");
  check(el("tml-results").innerHTML.includes("match-score"), "TML results render");
  // wave 23 — unified segmented band: the record now lives on #season-record
  // (the twin tml-/friendly- scorelines are gone) and every lens cell is set.
  check(/\d+–\d+–\d+/.test(el("season-record").innerHTML), "season record set", el("season-record").innerHTML.slice(0, 20));
  const bandCells = ["season-goals-for", "season-goals-against", "season-goal-diff", "season-win-rate", "season-clean-sheets"];
  check(bandCells.every((id) => el(id).textContent !== "-"), "stat band cells populated (GD + win rate included)");
  // wave 23 — matchday-first hero: a last-result card (or the static fallback).
  const matchday = el("matchday").innerHTML;
  check(matchday.includes("md-card") || matchday.includes("hero-note"), "matchday hero renders", `${(matchday.match(/md-card/g) || []).length} cards`);

  // wave 24 — data modules: the form guide + streak repaint with the lens;
  // assists, the goal-timing histogram and the trajectory curve render (or the
  // empty state while live goals still lack minute/assist data).
  const formPills = (el("season-form").innerHTML.match(/form-pill/g) || []).length;
  check(formPills > 0 && formPills <= 5, "form guide renders at most five pills", `${formPills} pills`);
  check(el("season-streak").textContent.trim().length > 0, "streak readout set", el("season-streak").textContent);
  const tmlAssists = el("perf-tml-assists").innerHTML;
  check(tmlAssists.includes("assist-bar") || tmlAssists.includes("No data"), "TML assists render (or empty state)", `${(tmlAssists.match(/assist-bar/g) || []).length} bars`);
  const fndAssists = el("perf-friendly-assists").innerHTML;
  check(fndAssists.includes("assist-bar") || fndAssists.includes("No data"), "friendly assists render (or empty state)", `${(fndAssists.match(/assist-bar/g) || []).length} bars`);
  const timing = el("timing-chart").innerHTML;
  check(timing.includes("<svg") || timing.includes("No data"), "goal-timing histogram renders (or empty state)");
  const trajectory = el("trajectory-chart").innerHTML;
  check(trajectory.includes("<svg") && /class="tr-val"[^>]*>[+-]?\d+</.test(trajectory), "season trajectory rendered with a signed end value");

  // wave 25 — standings: every shipped row renders in order, exactly one club
  // row is highlighted, and the "table as of" label is set.
  const standings = require("./standings.js");
  const standingsRows = (el("standings-body").innerHTML.match(/<tr /g) || []).length;
  check(standingsRows === standings.rows.length, "standings rows rendered", `${standingsRows}/${standings.rows.length}`);
  check((el("standings-body").innerHTML.match(/is-us/g) || []).length === 1, "exactly one highlighted club row");
  check(el("standings-body").innerHTML.includes(standings.rows[0].team), "table leader rendered", standings.rows[0].team);
  check(el("standings-updated").textContent.length > 0, "standings 'table as of' label set", el("standings-updated").textContent);

  console.log("");
  if (failures.length) { console.log(`${failures.length} FAILURE(S): ${failures.join(" | ")}`); process.exit(1); }
  console.log("Index rendered end-to-end: charts, KPIs, results, squad — no attendance tables.");
})().catch((error) => { console.error("ERROR", error); process.exit(1); });
