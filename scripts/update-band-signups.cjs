// Read BAND's member-facing calendar with a local, signed-in Chrome profile.
// Update match availability only; squad selection and actual appearances are separate.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { parseArgs } = require("node:util");
const { chromium } = require("@playwright/test");
const { norm } = require("../discipline.js");

const ROOT = path.join(__dirname, "..");
const BAND_ID = "102232383";
const BAND = `https://www.band.us/band/${BAND_ID}`;
const TML = "TML Division 3";
const SOURCE = "BAND RSVP sync";
const STATUS = { ATTENDANCE: "confirmed", PENDING_ATTENDANCE: "waitlist", ABSENCE: "declined" };
const STATUS_ORDER = ["declined", "waitlist", "confirmed"];
const TOKYO = "Asia/Tokyo";
const dayInTokyo = (date) => date.toLocaleDateString("en-CA", { timeZone: TOKYO });

function eventKind(title, match) {
  const label = /\[(standard|yc&ac\s*(?:priority|優先))\]\s*$/i.exec(title);
  if (!label) return null;
  const heading = title.slice(0, label.index).split(" / ").at(-1).trim();
  const parts = /^(.*?)\s+vs\.?\s+(.+)$/i.exec(heading);
  if (!parts || norm(parts[2]) !== norm(match.opponent)) return null;
  const competition = parts[1].replace(/\s+Match\s+\d+$/i, "");
  if (norm(competition) !== norm(match.competition)) return null;
  return label[1].toLowerCase() === "standard" ? "standard" : "priority";
}

function eventUrl(value) {
  const url = new URL(value);
  if (url.protocol !== "https:" || !["band.us", "www.band.us"].includes(url.host) || url.username || url.password) {
    throw new Error("Event URL must point to the YC&AC Pulse BAND calendar.");
  }
  const id = decodeURIComponent(url.pathname).match(new RegExp(`^/band/${BAND_ID}/schedule/(4/${BAND_ID}/\\d+/\\d{8})$`))?.[1];
  if (!id) throw new Error("Use the direct BAND event URL (Options → Copy URL).");
  return `${BAND}/schedule/${encodeURIComponent(id)}`;
}

async function findEvents(page, match) {
  const links = {};
  for (const kind of ["standard", "priority"]) {
    const saved = match[`${kind}_signup_url`];
    if (saved) links[kind] = eventUrl(saved);
  }
  if (!links.standard || !links.priority) {
    await page.goto(`${BAND}/event?currentDate=${match.date.slice(0, 7)}`);
    const cell = page.locator("main td").filter({ has: page.locator(`time[datetime="${match.date}"]`) });
    await cell.waitFor({ state: "visible" });
    const events = await cell.locator("a[data-scheduleid]").evaluateAll((elements) =>
      elements.map((element) => ({ title: element.textContent.trim(), id: element.dataset.scheduleid })));
    for (const kind of ["standard", "priority"]) {
      if (links[kind]) continue;
      const found = events.filter((event) => eventKind(event.title, match) === kind);
      if (found.length > 1) throw new Error(`Multiple BAND ${kind} events match ${match.date}; save the intended URL in Admin.`);
      if (found.length) links[kind] = eventUrl(`${BAND}/schedule/${encodeURIComponent(found[0].id)}`);
    }
  }
  if (!links.standard || (match.competition === TML && !links.priority)) {
    throw new Error(`Missing BAND ${!links.standard ? "Standard" : "Priority"} event for ${match.date} vs ${match.opponent}; check the calendar or save the event URL in Admin.`);
  }
  if (links.standard === links.priority) throw new Error("Standard and Priority point to the same BAND event.");
  return links;
}

function eventDate(text) {
  const date = /^[A-Za-z]+,\s+([A-Za-z]{3} \d{1,2}, \d{4})\b/.exec(text)?.[1];
  const value = Date.parse(`${date} 00:00:00 UTC`);
  return Number.isFinite(value) ? new Date(value).toISOString().slice(0, 10) : null;
}

async function readEvent(page, url, match, kind) {
  const event = page.locator('main [data-viewname="DScheduleView"]');
  const list = event.locator("ul.attend");
  async function loadCounts() {
    await page.goto(url);
    const title = await event.locator("h2.title").innerText();
    const date = eventDate(await event.locator("time.date").innerText());
    if (eventKind(title, match) !== kind || date !== match.date) throw new Error(`The linked ${kind} event does not match ${match.date} vs ${match.opponent}.`);
    await list.waitFor({ state: "visible" });
    return list.locator("a[data-statustype]").evaluateAll((links) =>
      Object.fromEntries(links.map((link) => [link.dataset.statustype, link.textContent.trim().replace(/\s*View attendees$/, "")])));
  }
  const counts = await loadCounts();
  const responses = [];
  for (const [bandState, status] of Object.entries(STATUS)) {
    const label = counts[bandState];
    if (label === undefined) {
      if (status === "waitlist") continue;
      throw new Error(`The ${kind} event did not expose its ${status} attendee count.`);
    }
    if (label && !/^\d+$/.test(label)) throw new Error(`Unexpected BAND attendee count: ${label}`);
    const count = Number(label);
    if (!count) continue;
    await list.locator(`a[data-statustype="${bandState}"]`).click();
    const dialog = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "View attendees", exact: true }) });
    const rows = dialog.locator('[data-viewname="DRsvpMemberItemView"] .text .ellipsis');
    await rows.first().waitFor({ state: "attached" });
    // BAND can lazy-load longer lists when their scroll area reaches the bottom.
    const scroller = dialog.locator("ul.rScroll");
    let names = (await rows.allTextContents()).map((name) => name.trim());
    while (names.length < count) {
      const previous = names.length;
      await scroller.evaluate((element) => { element.scrollTop = element.scrollHeight; });
      await rows.nth(previous).waitFor({ state: "attached", timeout: 5000 });
      names = (await rows.allTextContents()).map((name) => name.trim());
    }
    if (names.length !== count || names.some((name) => !name)) throw new Error(`Incomplete ${kind} ${status} list; BAND RSVPs may have changed. Rerun the sync.`);
    responses.push(...names.map((name) => ({ name, status })));
    // The admin version of this dialog has a save button. Leave it without submitting.
    const latest = await loadCounts();
    if (Object.keys(STATUS).some((state) => latest[state] !== counts[state])) {
      throw new Error(`BAND ${kind} RSVP totals changed during the read. Rerun the sync.`);
    }
  }
  return responses;
}

function rosterLookup(players, aliases) {
  const names = new Map();
  for (const player of players) {
    for (const name of [player.display_name, player.display_name_full, player.nickname]) {
      const key = norm(name);
      if (!key) continue;
      if (!names.has(key)) names.set(key, new Set());
      names.get(key).add(player.id);
    }
  }
  const ids = new Set(players.map((player) => player.id));
  const overrides = new Map();
  for (const [name, id] of Object.entries(aliases)) {
    const key = norm(name);
    if (!key || !ids.has(id) || overrides.has(key)) throw new Error(`Invalid or duplicate BAND alias "${name}" → "${id}".`);
    overrides.set(key, id);
  }
  return (name) => {
    const key = norm(name);
    const candidates = names.get(key);
    return overrides.get(key) ?? (candidates?.size === 1 ? [...candidates][0] : null);
  };
}

function planSignups(responses, existing, lookup) {
  const desired = new Map();
  const unresolved = new Set();
  for (const { name, status } of responses) {
    const player = lookup(name);
    if (!player) { unresolved.add(name); continue; }
    if (STATUS_ORDER.indexOf(status) > STATUS_ORDER.indexOf(desired.get(player))) desired.set(player, status);
  }
  const existingByPlayer = new Map(existing.map((row) => [row.player_id, row]));
  const inserts = [], updates = [], removals = [], manual = [];
  for (const [player_id, status] of desired) {
    const current = existingByPlayer.get(player_id);
    if (!current) inserts.push({ player_id, status });
    else if (current.status !== status) {
      if (current.entered_by === SOURCE) updates.push({ current, status });
      else manual.push({ player_id, status, current: current.status });
    }
  }
  // An unresolved display name might be an imported player who's renamed their profile.
  const missing = existing.filter((row) => row.entered_by === SOURCE && !desired.has(row.player_id));
  if (!unresolved.size) removals.push(...missing);
  return { inserts, updates, removals, manual, unresolved: [...unresolved], held: unresolved.size ? missing.length : 0 };
}

function database() {
  const file = path.join(ROOT, ".env");
  if (fs.existsSync(file)) process.loadEnvFile(file);
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: key } = process.env;
  if (!SUPABASE_URL || !key) throw new Error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.");
  return async (table, query, { method = "GET", body, prefer } = {}) => {
    const headers = { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
    if (prefer) headers.Prefer = prefer;
    const response = await fetch(`${SUPABASE_URL.replace(/\/$/, "")}/rest/v1/${table}?${new URLSearchParams(query)}`, {
      method, headers, body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error(`${method} ${table} failed: HTTP ${response.status}`);
    return response.json();
  };
}

async function applyPlan(db, matchId, plan) {
  const counts = { inserted: 0, updated: 0, removed: 0, skipped: 0 };
  const timestamp = new Date().toISOString();
  const stamp = { entered_by: SOURCE, responded_at: timestamp };
  if (plan.inserts.length) {
    const rows = await db("signups", { on_conflict: "match_id,player_id" }, {
      method: "POST", body: plan.inserts.map((row) => ({ ...row, match_id: matchId, ...stamp })),
      prefer: "resolution=ignore-duplicates,return=representation",
    });
    counts.inserted = rows.length;
    counts.skipped += plan.inserts.length - rows.length;
  }
  for (const { current, status } of [...plan.updates, ...plan.removals.map((current) => ({ current }))]) {
    // Only modify the same imported version we read before visiting BAND.
    const rows = await db("signups", {
      match_id: `eq.${matchId}`, player_id: `eq.${current.player_id}`, entered_by: `eq.${SOURCE}`,
      status: `eq.${current.status}`, responded_at: current.responded_at ? `eq.${current.responded_at}` : "is.null",
    }, { method: status ? "PATCH" : "DELETE", body: status ? { status, ...stamp } : undefined, prefer: "return=representation" });
    counts[rows.length ? (status ? "updated" : "removed") : "skipped"]++;
  }
  return counts;
}

async function openBand(signIn) {
  const profile = process.env.BAND_PROFILE_DIR || (process.platform === "win32" && process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, "ms-playwright", "band-opencode")
    : path.join(os.homedir(), ".ycac-band-browser"));
  try {
    return await chromium.launchPersistentContext(profile, {
      channel: "chrome", headless: !signIn, locale: "en-US", timezoneId: TOKYO,
    });
  } catch {
    throw new Error("Couldn't open the BAND Chrome profile. Close any browser already using it and check that Google Chrome is installed.");
  }
}

async function main() {
  const { values: options } = parseArgs({ options: {
    match: { type: "string" }, apply: { type: "boolean" }, "dry-run": { type: "boolean" },
    "sign-in": { type: "boolean" }, help: { type: "boolean" },
  } });
  if (options.help) {
    console.log("npm run update:band -- [--match MATCH_ID] [--dry-run | --apply]\nnpm run update:band -- --sign-in");
    return;
  }
  if (options.apply && options["dry-run"]) throw new Error("Choose either --apply or --dry-run.");
  const signIn = options["sign-in"];
  const browser = await openBand(signIn);
  try {
    const page = browser.pages()[0] || await browser.newPage();
    page.setDefaultTimeout(12000);
    await page.goto(`${BAND}/event`);
    try {
      if (signIn) console.log("Sign in to BAND in the Chrome window. It will close once the group calendar loads.");
      await page.getByRole("heading", { name: "Events", exact: true }).waitFor({ timeout: signIn ? 180000 : 12000 });
      await page.getByRole("button", { name: "Today", exact: true }).waitFor({ timeout: signIn ? 180000 : 12000 });
    } catch {
      throw new Error("Could not open the member calendar. Run npm run update:band -- --sign-in and sign in as a YC&AC Pulse member.");
    }
    if (signIn) return console.log("BAND sign-in verified.");

    const db = database();
    const query = {
      select: "id,date,kickoff,opponent,competition,standard_signup_url,priority_signup_url",
      date: `gte.${dayInTokyo(new Date())}`, ycac_goals: "is.null", opponent_goals: "is.null",
      order: "date.asc,kickoff.asc.nullslast,id.asc", limit: 1,
    };
    if (options.match) query.id = `eq.${options.match}`;
    const [match] = await db("matches", query);
    if (!match) throw new Error("No matching upcoming, unplayed fixture in the site database.");
    console.log(`${match.id} — ${match.date} vs ${match.opponent}`);
    const [players, existing] = await Promise.all([
      db("players", { select: "id,display_name,display_name_full,nickname" }),
      db("signups", { match_id: `eq.${match.id}`, select: "player_id,status,entered_by,responded_at" }),
    ]);
    const aliasPath = path.join(ROOT, "band-player-aliases.local.json");
    const aliases = fs.existsSync(aliasPath) ? JSON.parse(fs.readFileSync(aliasPath, "utf8")) : {};
    const lookup = rosterLookup(players, aliases);
    const responses = [];
    for (const [kind, url] of Object.entries(await findEvents(page, match))) {
      const rows = await readEvent(page, url, match, kind);
      console.log(`  ${kind}: ${rows.length} responses · ${url}`);
      responses.push(...rows);
    }
    const plan = planSignups(responses, existing, lookup);
    const { inserts, updates, removals, unresolved, manual, held } = plan;
    console.log(`  Planned: ${inserts.length} new, ${updates.length} changed, ${removals.length} withdrawn.`);
    for (const row of inserts) console.log(`    + ${row.player_id}: ${row.status}`);
    for (const row of updates) console.log(`    ~ ${row.current.player_id}: ${row.current.status} → ${row.status}`);
    for (const row of removals) console.log(`    - ${row.player_id}: no longer on either RSVP list`);
    for (const row of manual) console.log(`    Kept manual ${row.player_id}: ${row.current} (BAND: ${row.status})`);
    if (unresolved.length) console.log(`  Unmatched or ambiguous BAND names (add verified aliases): ${unresolved.join("; ")}`);
    if (held) console.log(`  Kept ${held} prior BAND entries until unresolved names are mapped.`);
    if (!options.apply) return console.log("Preview only. Run with --apply to update match.html signups.");

    const [latest] = await db("matches", { ...query, id: `eq.${match.id}` });
    if (!latest || Object.keys(match).some((key) => match[key] !== latest[key])) throw new Error("The fixture changed during sync. Rerun before applying.");
    const result = await applyPlan(db, match.id, plan);
    console.log(`  Saved: ${result.inserted} new, ${result.updated} updated, ${result.removed} withdrawn. ${result.skipped} concurrent edits preserved.`);
  } finally {
    await browser.close();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`BAND sync: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = { eventKind, eventDate, eventUrl, rosterLookup, planSignups, applyPlan, SOURCE };
