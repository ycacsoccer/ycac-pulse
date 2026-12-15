// Read BAND's member-facing calendar with a local, signed-in Chrome profile.
// Import upcoming football events and sync availability; squad selection and
// actual appearances are separate.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { parseArgs } = require("node:util");
const { createHash } = require("node:crypto");
const { chromium } = require("@playwright/test");
const { norm } = require("../discipline.js");

const ROOT = path.join(__dirname, "..");
const BAND_ID = "102232383";
const BAND = `https://www.band.us/band/${BAND_ID}`;
const TML = "TML Division 3";
const FRIENDLY = "Friendly Match";
const SOURCE = "BAND RSVP sync";
const STATUS = { ATTENDANCE: "confirmed", PENDING_ATTENDANCE: "waitlist", ABSENCE: "declined" };
const STATUS_ORDER = ["declined", "waitlist", "confirmed"];
const TOKYO = "Asia/Tokyo";
const dayInTokyo = (date) => date.toLocaleDateString("en-CA", { timeZone: TOKYO });

function bandFixture(title) {
  const label = /\[(standard|yc&ac\s*(?:priority|優先))\]\s*$/i.exec(title);
  const heading = (label ? title.slice(0, label.index) : title).split(" / ").at(-1).trim();
  if (!heading || /\b(?:cancelled|canceled|postponed|no .+ (?:event|match|training))\b/i.test(title) || /中止|延期/.test(title)) return null;
  const parts = /^(.*?)\s+vs\.?\s+(.+)$/i.exec(heading);
  const competition = parts && norm(parts[1].replace(/\s+Match\s+\d+$/i, ""));
  const kind = label?.[1].toLowerCase().startsWith("yc&ac") ? "priority" : "standard";
  if (competition === norm(TML)) return { competition: TML, opponent: parts[2], kind };
  if (competition === norm(FRIENDLY) || (parts && /\b(?:training|friendly) match\b/i.test(parts[1]))) {
    return { competition: FRIENDLY, opponent: parts[2], kind };
  }
  if (!/\b(?:training match|friendly match|in[- ]house.*\d+v\d+|all[- ]star.*\bderby\b.*\d+v\d+|(?:soccer|football).*?(?:\d+s|tournament))\b/i.test(heading)) return null;
  return { competition: FRIENDLY, opponent: heading.replace(/^YC&AC(?: Pulse)?\s+(?=Training Match|Friendly Match)/i, ""), kind, standalone: true };
}

function eventKind(title, match) {
  const fixture = bandFixture(title);
  if (fixture?.competition === match.competition && norm(fixture.opponent) === norm(match.opponent)) return fixture.kind;
  return null;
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

const importedId = (eventId, standalone) => `b-${standalone ? "event-" : ""}${createHash("sha256").update(eventId).digest("hex").slice(0, 20)}`;
const fixtureKey = ({ date, competition, opponent }) => `${date}|${competition}|${norm(opponent)}`;

function calendarGroups(events) {
  const grouped = new Map();
  for (const { date, title, id } of events) {
    if (!id.startsWith(`4/${BAND_ID}/`)) continue; // exclude holidays and other calendars
    const fixture = bandFixture(title);
    if (!fixture) continue;
    const key = fixtureKey({ date, ...fixture });
    const group = grouped.get(key) || { date, competition: fixture.competition, opponent: fixture.opponent, standalone: fixture.standalone, events: {} };
    if (group.events[fixture.kind] && group.events[fixture.kind].id !== id) throw new Error(`Multiple BAND ${fixture.kind} events match ${date} ${fixture.opponent}.`);
    group.events[fixture.kind] = { id, url: eventUrl(`${BAND}/schedule/${encodeURIComponent(id)}`) };
    grouped.set(key, group);
  }
  return [...grouped.values()];
}

async function discoverFixtures(page, today) {
  const events = new Map();
  const [year, month] = today.split("-").map(Number);
  for (let offset = 0; offset < 3; offset += 1) {
    const prefix = new Date(Date.UTC(year, month - 1 + offset, 1)).toISOString().slice(0, 7);
    await page.goto(`${BAND}/event?currentDate=${prefix}`);
    await page.locator(`main td time[datetime^="${prefix}-"]`).first().waitFor({ state: "attached" });
    const listed = await page.locator("main td a[data-scheduleid]").evaluateAll((elements) => elements.map((link) => ({
      id: link.dataset.scheduleid, title: link.textContent.trim(),
      date: link.closest("td").querySelector("time[datetime]")?.dateTime,
    })));
    for (const event of listed) if (event.date?.startsWith(prefix) && event.date >= today) events.set(event.id, event);
  }
  return calendarGroups(events.values());
}

function existingFixture(matches, group) {
  const events = Object.values(group.events);
  const ids = new Set(events.flatMap(({ id }) => [importedId(id, true), importedId(id, false)]));
  const urls = new Set(events.map(({ url }) => url));
  const savedUrl = (value) => {
    try { return value && eventUrl(value); } catch { return null; }
  };
  const candidates = matches.filter((match) => ids.has(match.id) || fixtureKey(match) === fixtureKey(group)
    || [match.standard_signup_url, match.priority_signup_url].some((url) => urls.has(savedUrl(url))));
  if (candidates.length > 1) throw new Error(`Multiple site fixtures match ${group.date} ${group.opponent}; reconcile them before importing.`);
  return candidates[0];
}

function kickoffOf(description, dateText) {
  const time = "(\\d{1,2}):([0-5]\\d)";
  const labelled = new RegExp(`(?:\\bKO\\b|\\bKick[ -]?off\\b|キックオフ|試合開始|プレー時間)\\s*[:：]?\\s*${time}`, "i").exec(description)
    || new RegExp(`(?:^|\\n)[^\\d\\n]*${time}(?:\\s*[–〜～-]\\s*\\d{1,2}:\\d{2})?\\s*(?:大会の)?(?:試合開始|練習試合)`, "i").exec(description);
  if (labelled && Number(labelled[1]) < 24) return `${labelled[1].padStart(2, "0")}:${labelled[2]}`;
  // Calendar start can be the gathering time. Only use it when the event
  // doesn't give a separate meetup time.
  if (/集合|\bmeet(?:ing)?\b|\bcheck.in\b/i.test(description)) return null;
  const start = new RegExp(`${time}\\s*(AM|PM)`, "i").exec(dateText);
  if (!start || Number(start[1]) < 1 || Number(start[1]) > 12) return null;
  const hour = Number(start[1]) % 12 + (start[3].toUpperCase() === "PM" ? 12 : 0);
  return `${String(hour).padStart(2, "0")}:${start[2]}`;
}

async function inspectEvent(page, url, match, kind) {
  const event = page.locator('main [data-viewname="DScheduleView"]');
  await page.goto(url);
  const title = await event.locator("h2.title").innerText();
  const dateText = await event.locator("time.date").innerText();
  if (eventKind(title, match) !== kind || eventDate(dateText) !== match.date) throw new Error(`The linked ${kind} event does not match ${match.date} ${match.opponent}.`);
  const venue = await event.locator(".placeName").allTextContents();
  const description = await event.locator(".bodyText").allInnerTexts();
  return {
    restricted: Boolean(await event.locator("._btnScheduleSelectMember").count()),
    hasRsvp: Boolean(await event.locator("ul.attend").count()),
    venue: venue[0]?.trim() || null,
    kickoff: kickoffOf(description[0] || "", dateText),
  };
}

async function readEvent(page, url, match, kind) {
  const event = page.locator('main [data-viewname="DScheduleView"]');
  const list = event.locator("ul.attend");
  async function loadCounts() {
    await inspectEvent(page, url, match, kind);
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

async function syncSignups(page, db, match, links, lookup, apply) {
  if (match.squad_confirmed_at || match.ycac_goals != null || match.opponent_goals != null) return;
  const existing = await db("signups", { match_id: `eq.${match.id}`, select: "player_id,status,entered_by,responded_at" });
  const responses = [];
  for (const [kind, url] of Object.entries(links)) {
    const rows = await readEvent(page, url, match, kind);
    console.log(`  ${kind}: ${rows.length} responses`);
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
  if (!apply) return;
  const [latest] = await db("matches", { select: "*", id: `eq.${match.id}` });
  if (!latest || ["date", "opponent", "competition", "standard_signup_url", "priority_signup_url", "ycac_goals", "opponent_goals", "squad_confirmed_at"]
    .some((key) => (latest[key] ?? null) !== (match[key] ?? null))) throw new Error("The fixture changed during sync. Rerun before applying.");
  const result = await applyPlan(db, match.id, plan);
  console.log(`  Saved: ${result.inserted} new, ${result.updated} updated, ${result.removed} withdrawn. ${result.skipped} concurrent edits preserved.`);
}

async function syncCalendarFixture(page, db, group, matches, lookup, apply, targetId) {
  let match = existingFixture(matches, group);
  if (targetId && match?.id !== targetId) return false;
  if (match && fixtureKey(match) !== fixtureKey(group)) {
    console.log(`${match.id}: BAND lists ${group.date} ${group.opponent}; check the site fixture before syncing.`);
    return true;
  }
  if (match && (match.ycac_goals != null || match.opponent_goals != null || match.squad_confirmed_at)) return true;

  const events = Object.entries(group.events);
  const verified = [];
  for (const [kind, event] of events) verified.push({ kind, ...event, ...await inspectEvent(page, event.url, group, kind) });
  const openEvents = verified.filter((event) => !event.restricted);
  if (!match) {
    const chosen = openEvents[0] || verified[0];
    const { date, competition, opponent } = group;
    match = {
      id: importedId(chosen.id, group.standalone), date, competition, opponent,
      venue: chosen.venue, kickoff: chosen.kickoff,
      is_official: competition === TML,
    };
    if (chosen.venue && /\byc\s*&\s*ac\b|yokohama country/i.test(chosen.venue)) match.home_away = "home";
    for (const event of openEvents.filter((event) => event.hasRsvp)) match[`${event.kind}_signup_url`] = event.url;
    if (apply) {
      const rows = await db("matches", { on_conflict: "id" }, {
        method: "POST", body: [match], prefer: "resolution=ignore-duplicates,return=representation",
      });
      if (!rows.length) throw new Error(`${match.id} was created during the sync; rerun to verify it.`);
      [match] = rows;
    }
    matches.push(match);
    console.log(`${apply ? "Created" : "Would create"}: ${match.id} ${date} ${opponent}${match.kickoff ? ` (${match.kickoff} JST)` : ""}`);
  } else console.log(`${match.id} — ${match.date} ${match.opponent}`);

  if (!openEvents.length) {
    console.log("  Subgroup-only event: private signup link and attendee list are not copied to the public site.");
    return true;
  }
  const links = Object.fromEntries(verified.filter((event) => event.hasRsvp && (!event.restricted || match.competition === TML))
    .map(({ kind, url }) => [kind, url]));
  if (match.competition === TML && (!links.standard || !links.priority)) {
    console.log("  RSVP sync skipped until both TML signup lists are available.");
  } else if (Object.keys(links).length) await syncSignups(page, db, match, links, lookup, apply);
  return true;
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
    const today = dayInTokyo(new Date());
    const [players, matches] = await Promise.all([
      db("players", { select: "id,display_name,display_name_full,nickname" }),
      db("matches", { select: "*", date: `gte.${today}`, order: "date.asc,kickoff.asc.nullslast,id.asc" }),
    ]);
    const aliasPath = path.join(ROOT, "band-player-aliases.local.json");
    const aliases = fs.existsSync(aliasPath) ? JSON.parse(fs.readFileSync(aliasPath, "utf8")) : {};
    const lookup = rosterLookup(players, aliases);
    const target = options.match && matches.find((match) => match.id === options.match && match.ycac_goals == null && match.opponent_goals == null);
    if (options.match && !target) throw new Error("No matching upcoming, unplayed fixture in the site database.");
    if (target?.competition === TML) {
      console.log(`${target.id} — ${target.date} vs ${target.opponent}`);
      await syncSignups(page, db, target, await findEvents(page, target), lookup, options.apply);
    } else {
      const groups = await discoverFixtures(page, today);
      let found = false;
      for (const group of groups) {
        found = await syncCalendarFixture(page, db, group, matches, lookup, options.apply, options.match) || found;
      }
      if (target && !found) {
        const links = await findEvents(page, target);
        const details = await inspectEvent(page, links.standard, target, "standard");
        if (!details.restricted && details.hasRsvp) await syncSignups(page, db, target, { standard: links.standard }, lookup, options.apply);
      }
      if (!groups.length && !target) console.log("No upcoming football events were found on the BAND calendar.");
    }
    if (!options.apply) console.log("Preview only. Run with --apply to create fixtures and update signups.");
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

module.exports = { eventKind, eventDate, eventUrl, calendarGroups, existingFixture, kickoffOf, rosterLookup, planSignups, applyPlan, SOURCE };
