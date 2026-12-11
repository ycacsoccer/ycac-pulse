/* YC&AC Pulse — public match page for fixtures and results, squad drafts,
   confirmed appearances, participation fees, and match analysis. */
(() => {
  const t = (key, vars) => (window.YCACI18n ? YCACI18n.t(key, vars) : key);
  const $ = (id) => document.getElementById(id);
  const VALID_ID = /^[a-z0-9_-]+$/i;
  const SIGNUP_STATES = ["confirmed", "waitlist", "declined", "unavailable"];
  const SIGNUP_KEYS = { confirmed: "signupConfirmed", waitlist: "signupWaitlist", declined: "signupDeclined", unavailable: "signupUnavailable" };
  const MAX_SUBS = 9;
  const FORMATIONS = {
    433: [["AT", "AT", "AT"], ["MF", "MF", "MF"], ["DF", "DF", "DF", "DF"], ["GK"]],
    4231: [["AT"], ["MF", "MF", "MF"], ["MF", "MF"], ["DF", "DF", "DF", "DF"], ["GK"]],
    442: [["AT", "AT"], ["MF", "MF", "MF", "MF"], ["DF", "DF", "DF", "DF"], ["GK"]],
    352: [["AT", "AT"], ["MF", "MF", "MF", "MF", "MF"], ["DF", "DF", "DF"], ["GK"]],
  };
  const FORMATION_NAMES = { 433: "4-3-3", 4231: "4-2-3-1", 442: "4-4-2", 352: "3-5-2" };

  const state = {
    mode: "loading", admin: false, confirmedCount: null, teamBookings: [], bookingBusy: false, // loading | ok | missing | error
    match: null, allMatches: [], apps: [], allAppearances: [], goals: [], allGoals: [], signups: [], notes: [], savedSquad: [], injuries: [],
    playersById: new Map(), seasonIndex: new Map(), discipline: [], bandDrafts: null, reminderDraft: null, socialDraft: null,
  };

  // The squad stays editable until confirmed, including after a result.
  const squad = {
    formation: "4231", slots: [], subs: Array(MAX_SUBS).fill(null),
    playedSubs: new Set(), groupId: null, active: null, search: "", availability: "confirmed",
    dirty: false, saving: false, confirming: false, stale: false, status: null,
  };

  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  const formatDate = (value) => (value && window.YCACI18n ? YCACI18n.formatDate(value) : value || "");
  const monogram = (name) => String(name || "?").split(/\s+/).map((word) => word[0]).slice(0, 2).join("").toUpperCase();
  const empty = (key) => `<p class="empty">${esc(t(key))}</p>`;
  const isFinal = (match) => match.ycac_goals != null && match.opponent_goals != null;
  const yen = (amount) => amount === null ? t("matchFeeTbc") : `¥${amount.toLocaleString("en-US")}`;

  // ---- shared display helpers (wave 35: countdown, context, series) --------
  const outcomeLetter = (outcome) => t(outcome === "win" ? "vizWin" : outcome === "draw" ? "vizDraw" : "vizLoss");
  const outcomeWord = (outcome) => t(outcome === "win" ? "outcomeWin" : outcome === "draw" ? "outcomeDraw" : "outcomeLoss");
  const recordLine = (record) => `${record.w}${t("vizWin")} ${record.d}${t("vizDraw")} ${record.l}${t("vizLoss")} · ${record.gf}–${record.ga}`;
  // Whole local days from today to a YYYY-MM-DD fixture: 0 = matchday, null = past.
  const dayCount = (date) => {
    const parts = String(date || "").split("-").map(Number);
    if (parts.length !== 3 || parts.some((value) => !value)) return null;
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((new Date(parts[0], parts[1] - 1, parts[2]) - today) / 86400000);
  };
  // Today as a plain local YYYY-MM-DD (the feed panel's "current form" cut-off).
  const todayISO = () => {
    const now = new Date();
    const pad = (value) => String(value).padStart(2, "0");
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  };

  function photoCell(player) {
    const initials = `<span class="monogram" aria-hidden="true">${esc(monogram(player.display_name))}</span>`;
    if (!player.photo_path) return `<span class="avatar">${initials}</span>`;
    return `<span class="avatar">${initials}<img src="${esc(YCACData.publicUrl(player.photo_path))}" alt="" loading="lazy" onerror="this.remove()" /></span>`;
  }

  const playerName = (id) => state.playersById.get(id)?.display_name || id;

  // ---- renderers ------------------------------------------------------------

  function renderBand() {
    const panel = $("band-panel");
    panel.hidden = state.mode !== "ok" || isFinal(state.match) || YCACMatchPolicy.standaloneEvent(state.match) || !window.YCACBandTemplates;
    if (panel.hidden) return;
    if (state.bandDrafts?.id !== state.match.id) state.bandDrafts = { id: state.match.id, ...YCACBandTemplates.generate(state.match) };
    $("band-deadline").textContent = t("bandSetupIntro");
    $("match-band").innerHTML = ["standard", "priority"].map((kind) => {
      const label = t(kind === "standard" ? "bandStandard" : "bandPriority");
      return `<div class="band-draft"><h3>${esc(label)}</h3>
        <div class="band-draft-heading"><label for="band-${kind}Title">${esc(t("bandEventTitle"))}</label><button type="button" class="quiet-button small" data-band-copy="${kind}Title">${esc(t("bandCopyTitle"))}</button></div>
        <textarea id="band-${kind}Title" class="band-event-title" data-band-draft="${kind}Title" rows="3" spellcheck="false">${esc(state.bandDrafts[`${kind}Title`])}</textarea>
        <div class="band-settings">
          <h4>${esc(t("bandSettings"))}</h4>
          <p data-band-setting="deadline">${esc(t("bandDeadline", { date: state.bandDrafts.deadlines[kind] }))}</p>
          <p data-band-setting="deadline-alert">${esc(t("bandDeadlineAlert", { date: state.bandDrafts.alerts[kind] }))}</p>
          <p data-band-setting="match-alert">${esc(t("bandMatchAlert", { date: state.bandDrafts.alerts.match }))}</p>
        </div>
        <div class="band-draft-heading"><label for="band-${kind}">${esc(t("bandDescription"))}</label><button type="button" class="quiet-button small" data-band-copy="${kind}">${esc(t("bandCopy"))}</button></div>
        <textarea id="band-${kind}" data-band-draft="${kind}" rows="16" spellcheck="false">${esc(state.bandDrafts[kind])}</textarea></div>`;
    }).join("");
    $("band-status").textContent = "";
  }

  async function copyBand(kind) {
    if (!["standard", "priority", "standardTitle", "priorityTitle"].includes(kind) || !state.bandDrafts) return;
    const field = $(`band-${kind}`);
    try {
      await navigator.clipboard.writeText(field.value);
      $("band-status").textContent = t("bandCopied");
    } catch {
      field.focus();
      field.select();
      $("band-status").textContent = t("bandCopyManual");
    }
  }

  function renderReminder(forecast) {
    const panel = $("reminder-panel");
    panel.hidden = state.mode !== "ok" || isFinal(state.match) || YCACMatchPolicy.standaloneEvent(state.match) || !window.YCACBandTemplates?.generateReminder;
    if (panel.hidden) return;
    if (state.reminderDraft?.id !== state.match.id) {
      state.reminderDraft = {
        id: state.match.id,
        text: YCACBandTemplates.generateReminder(state.match, forecast, window.YCACStandings || {}),
      };
    }
    $("reminder-draft").value = state.reminderDraft.text;
    $("reminder-status").textContent = "";
  }

  async function copyReminder() {
    const field = $("reminder-draft");
    try {
      await navigator.clipboard.writeText(field.value);
      $("reminder-status").textContent = t("reminderCopied");
    } catch {
      field.focus();
      field.select();
      $("reminder-status").textContent = t("bandCopyManual");
    }
  }

  function renderSocial() {
    const panel = $("social-panel");
    const generated = window.YCACSocialMedia?.generate(state.match);
    panel.hidden = state.mode !== "ok" || !generated;
    if (panel.hidden) return;
    if (state.socialDraft?.id !== state.match.id || state.socialDraft.kind !== generated.kind) {
      state.socialDraft = { id: state.match.id, ...generated };
    }
    $("social-label").textContent = t(generated.kind === "fullTime" ? "socialFullTimeLabel" : "socialLineupLabel");
    $("social-draft").value = state.socialDraft.text;
    $("social-status").textContent = "";
  }

  async function copySocial() {
    const field = $("social-draft");
    try {
      await navigator.clipboard.writeText(field.value);
      $("social-status").textContent = t("reminderCopied");
    } catch {
      field.focus();
      field.select();
      $("social-status").textContent = t("bandCopyManual");
    }
  }

  function renderHero() {
    const target = $("match-hero");
    const m = state.match;
    if (state.mode === "missing") {
      target.innerHTML = `<p class="eyebrow">YC&amp;AC</p><h1>${esc(t("matchNotFound"))}</h1>`;
      return;
    }
    if (state.mode === "error") {
      target.innerHTML = `<p class="eyebrow">YC&amp;AC</p><h1>${esc(t("coachError"))}</h1>`;
      return;
    }
    const final = isFinal(m);
    const finalScore = final ? `<span class="match-score">${m.ycac_goals}–${m.opponent_goals}</span>` : "";
    const score = YCACMatchPolicy.standaloneEvent(m)
      ? `${esc(m.opponent)} ${finalScore}`
      : `YC&amp;AC ${final ? finalScore : esc(t("versus"))} ${esc(m.opponent)}`;
    const days = final ? null : dayCount(m.date);
    const countdown = days === 0 ? esc(t("matchCountdownToday"))
      : days > 0 ? `<strong class="hero-count">${esc(t("matchCountdown", { n: days }))}</strong>` : "";
    const meta = [
      esc(formatDate(m.date)),
      m.venue ? esc(m.venue) : "",
      m.kickoff ? `${esc(t("kickoff"))} ${esc(m.kickoff)}` : "",
      m.home_away ? esc(t(m.home_away === "home" ? "adminHome" : "adminAway")) : "",
      countdown,
    ].filter(Boolean).join(" · ");
    const fees = YCACMatchPolicy.nonMemberRates(m);
    const feeDetails = final ? "" : `<p class="match-fee-policy">
      ${esc(t("matchFeeTitle"))}: ${esc(t("matchFeeStudent", { fee: yen(fees.student) }))} ·
      ${esc(t("matchFeeNonStudent", { fee: yen(fees.nonStudent) }))}<br>${esc(t("matchSettlementWaivers"))}</p>`;
    // wave 35 — step to the neighbouring fixture or result (chronological)
    const ordered = state.allMatches.filter((row) => row && row.date).sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const at = ordered.findIndex((row) => row.id === m.id);
    const neighbour = (row, side) => {
      const text = `${esc(formatDate(row.date))} · ${esc(row.opponent)}`;
      return `<a class="hn-${side}" href="match.html?id=${encodeURIComponent(row.id)}" aria-label="${esc(t(side === "prev" ? "matchPrev" : "matchNext"))}">${side === "prev" ? `‹ ${text}` : `${text} ›`}</a>`;
    };
    const nav = at > -1 && (at > 0 || at < ordered.length - 1)
      ? `<nav class="hero-nav">${at > 0 ? neighbour(ordered[at - 1], "prev") : ""}${at < ordered.length - 1 ? neighbour(ordered[at + 1], "next") : ""}</nav>`
      : "";
    target.innerHTML = `
      <p class="eyebrow">${esc(m.competition)}</p>
      <h1>${score}</h1>
      <p class="match-meta">${meta}</p>
      <span class="badge">${esc(t(final ? "results" : "upcoming"))}</span>
      <span class="badge">${esc(t(YCACMatchPolicy.statusKey(m)))}</span>${feeDetails}${nav}`;
  }

  function renderLineup() {
    const panel = $("lineup-panel");
    const target = $("match-lineup");
    if (state.mode !== "ok") { panel.hidden = true; target.innerHTML = ""; return; }
    if (!state.apps.length && !isFinal(state.match)) { panel.hidden = true; return; }
    panel.hidden = false;
    if (!state.apps.length) { target.innerHTML = empty("matchNoLineup"); return; }
    const byShirt = (a, b) =>
      (a.players?.shirt_number ?? 99) - (b.players?.shirt_number ?? 99)
      || String(a.players?.display_name || "").localeCompare(String(b.players?.display_name || ""));
    const starters = state.apps.filter((app) => app.role === "starter").sort(byShirt);
    const subs = state.apps.filter((app) => app.role !== "starter").sort(byShirt);
    // wave 35 — each row carries the player's season line THROUGH this match
    // (own competition bucket, dates up to the match — a review shows what the
    // player had built by then, not what came after).
    const bucketOf = (window.YCACForecast && YCACForecast.bucketOf) || ((competition) => /friendly/i.test(competition || "") ? "friendly" : /tml/i.test(competition || "") ? "tml" : "other");
    const bucket = bucketOf(state.match.competition);
    const scopeIds = new Set(state.allMatches
      .filter((row) => isFinal(row) && bucketOf(row.competition) === bucket && String(row.date) <= String(state.match.date))
      .map((row) => row.id));
    const seasonLine = (playerId) => {
      const apps = state.allAppearances.filter((row) => row.player_id === playerId && scopeIds.has(row.match_id)).length;
      const goals = state.allGoals.filter((row) => row.scorer_id === playerId && scopeIds.has(row.match_id)).length;
      const app = apps === 1 ? t("matchAppOne", { n: apps }) : t("matchAppMany", { n: apps });
      const goal = goals === 1 ? t("matchGoalOne", { n: goals }) : t("matchGoalMany", { n: goals });
      return `${esc(app)} · ${esc(goal)}`;
    };
    const row = (app) => {
      const p = app.players || {};
      return `<a class="match-player" href="player.html?id=${encodeURIComponent(p.id || app.player_id)}">
        ${photoCell(p)}
        <span class="mp-name mp-name-stat">${esc(p.display_name || app.player_id)}<small class="mp-stat">${seasonLine(p.id || app.player_id)}</small></span>
        <span class="mp-num">${p.shirt_number != null ? `#${p.shirt_number}` : ""}</span>
        <span class="mp-pos">${esc(app.position || p.primary_position || "")}</span>
      </a>`;
    };
    const block = (label, rows) => rows.length
      ? `<div class="match-group"><h4>${esc(label)} <small>${rows.length}</small></h4><div class="match-players">${rows.map(row).join("")}</div></div>`
      : "";
    target.innerHTML = block(t("matchStarters"), starters) + block(t("matchSubs"), subs);
  }

  function renderGoals() {
    const panel = $("goals-panel");
    const target = $("match-goals");
    if (state.mode !== "ok") { panel.hidden = true; return; }
    const goals = [...state.goals].sort((a, b) => (a.minute ?? 999) - (b.minute ?? 999));
    if (!goals.length && !isFinal(state.match)) { panel.hidden = true; return; } // fixture: nothing to review yet
    panel.hidden = false;
    if (!goals.length) {
      const m = state.match;
      const norm = (value) => String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
      const official = m.competition === window.YCACFixtures?.competition && YCACFixtures.results.find((row) => row.date === m.date &&
        norm(m.opponent) === norm(norm(row.home) === "ycacpulse" ? row.away : row.home) && [row.home, row.away].some((name) => norm(name) === "ycacpulse"));
      const names = official ? official.scorers[norm(official.home) === "ycacpulse" ? "home" : "away"] : [];
      target.innerHTML = names.length ? `<p class="admin-note">${esc(t("disciplinePublished"))}</p>${names.map((name) => `<div class="match-goal"><span class="mg-scorer">${esc(name)}</span></div>`).join("")}` : empty("matchNoGoals");
      return;
    }
    target.innerHTML = goals.map((goal) => `
      <div class="match-goal">
        <span class="mg-min">${goal.minute != null ? `${goal.minute}′` : ""}</span>
        <a class="mg-scorer" href="player.html?id=${encodeURIComponent(goal.scorer_id)}">${esc(playerName(goal.scorer_id))}</a>
        ${goal.assist_id ? `<span class="mg-assist">· ${esc(t("matchAssist"))} <a href="player.html?id=${encodeURIComponent(goal.assist_id)}">${esc(playerName(goal.assist_id))}</a></span>` : ""}
      </div>`).join("");
  }

  function renderDiscipline() {
    const panel = $("discipline-panel");
    const target = $("match-discipline");
    const feed = window.YCACFixtures;
    panel.hidden = state.mode !== "ok" || !window.YCACDiscipline || state.match.competition !== feed?.competition;
    if (panel.hidden) { state.discipline = []; return; }
    state.discipline = YCACDiscipline.ledger(feed, {
      date: state.match.date, upcoming: !isFinal(state.match), matches: state.allMatches, today: todayISO(),
      players: [...state.playersById.values()], reports: state.teamBookings,
    });
    const source = (card) => t(card.source === "team" ? "disciplineTeamReport" : "disciplineLeagueReport");
    const final = isFinal(state.match);
    const matchCards = !final ? [] : state.discipline.flatMap((row) => row.history
      .filter((card) => card.matchId === state.match.id).map((card) => ({ ...card, name: row.name })));
    const matchSummary = matchCards.length ? `<div class="discipline-match-cards"><h3>${esc(t("disciplineMatchCards"))}</h3>${matchCards.map((card) => `<div class="discipline-match-card"><strong>${esc(card.name)}</strong><span>${esc(source(card))}</span></div>`).join("")}</div>` : "";
    const suspensions = state.discipline.filter((row) => row.suspended || row.provisionalSuspended);
    const alerts = suspensions.length ? `<ul class="discipline-alerts">${suspensions.map((row) => `<li>
      <strong>${esc(row.name)}</strong><span class="discipline-status ${row.suspended ? "is-suspended" : "is-at-risk"}">${esc(t(row.suspended ? "disciplineSuspended" : "disciplinePossibleSuspended"))}</span>
    </li>`).join("")}</ul>` : "";
    target.innerHTML = (matchSummary + alerts) || empty(final ? "disciplineMatchEmpty" : "disciplineSuspensionsEmpty");
    $("discipline-details").hidden = !state.discipline.length;
    const rows = state.discipline.map((row) => {
      const status = row.suspended ? "disciplineSuspended" : row.pending ? "disciplinePending"
        : row.provisionalSuspended ? "disciplinePossibleSuspended" : row.provisionalPending ? "disciplinePossiblePending"
          : row.reportedTotal ? (row.cycle === 2 ? "disciplinePossibleRisk" : "disciplinePossibleCycle")
            : row.cycle === 2 ? "disciplineRisk" : "disciplineCycle";
      const history = row.history.map((card) => `<li>${esc(formatDate(card.date))} · ${esc(card.opponent)} · ${esc(source(card))}</li>`).join("");
      const bans = row.suspensions.map((ban) => `<li>${esc(t(ban.provisional ? (ban.served ? "disciplinePossiblePlayed" : "disciplinePossibleBan") : ban.served ? "disciplineServed" : "disciplineBan"))}: ${ban.date ? `${esc(formatDate(ban.date))} · ${esc(ban.opponent)}` : esc(t("disciplineNextGame"))}</li>`).join("");
      return `<article class="discipline-player ${row.suspended ? "is-suspended" : row.provisionalSuspended || row.provisionalPending || row.cycle === 2 ? "is-at-risk" : ""}">
        <div class="discipline-heading"><strong>${esc(row.name)}</strong><span>${esc(t(row.total === 1 ? "disciplineTotalOne" : "disciplineTotal", { n: row.total }))}</span>${row.reportedTotal ? `<small class="discipline-source">${esc(t("disciplineIncludesTeam"))}</small>` : ""}<span class="discipline-status">${esc(t(status, { n: row.cycle }))}</span></div>
        <details><summary>${esc(t("disciplineHistory"))}</summary><ul>${history}</ul>${bans ? `<ul>${bans}</ul>` : ""}</details>
      </article>`;
    }).join("");
    $("discipline-ledger").innerHTML = `<p class="fc-intro">${esc(t("disciplineRule"))}</p><p class="admin-note">${esc(t("disciplineSource", { date: formatDate(feed.updated) }))}</p>${rows}`;
    renderTeamBookings();
  }

  function renderTeamBookings() {
    const target = $("discipline-management");
    target.hidden = !state.admin || !isFinal(state.match);
    if (target.hidden) return;
    const select = $("discipline-player");
    const selected = select.value;
    const players = [...state.playersById.values()].sort((a, b) => a.display_name.localeCompare(b.display_name));
    select.innerHTML = players.map((player) => `<option value="${esc(player.id)}">${esc(player.display_name)}</option>`).join("");
    if (state.playersById.has(selected)) select.value = selected;
    $("discipline-reports").innerHTML = state.teamBookings.filter((row) => row.match_id === state.match.id).map((row) =>
      `<li>${esc(playerName(row.player_id))} <button type="button" class="quiet-button small" data-remove-booking="${esc(row.id)}">${esc(t("adminDelete"))}</button></li>`
    ).join("");
  }

  async function changeTeamBooking(id) {
    if (!state.admin || state.bookingBusy || $("discipline-management").hidden) return;
    const playerId = $("discipline-player").value;
    if (id ? !window.confirm(t("disciplineRemoveConfirm")) : !state.playersById.has(playerId)) return;
    const status = $("discipline-save-status");
    state.bookingBusy = true;
    try {
      const match_id = state.match.id;
      const rows = id
        ? await YCACData.remove("team_bookings", `id=eq.${encodeURIComponent(id)}&match_id=eq.${encodeURIComponent(match_id)}`)
        : await YCACData.insert("team_bookings", { match_id, player_id: playerId });
      if (rows?.length !== 1 || rows[0].match_id !== match_id || (id ? rows[0].id !== id : rows[0].player_id !== playerId)) {
        throw new Error("Could not verify team booking change");
      }
      if (id) state.teamBookings = state.teamBookings.filter((row) => row.id !== id);
      else state.teamBookings.push(rows[0]);
      renderDiscipline();
      status.textContent = t("adminSaved");
    } catch (error) {
      console.error(error);
      status.textContent = t("adminSaveFail");
    } finally {
      state.bookingBusy = false;
    }
  }

  const suspendedPlayer = (id) => {
    if (!window.YCACDiscipline) return false;
    return state.discipline.some((row) => row.suspended && row.playerId === id);
  };
  let feeInvoice;

  /* Wave 35 — a played result in its season: the form that entered it, the
     W/D/L run it belongs to, the record at that point, and any records it set
     (clean sheet, biggest win, heaviest defeat). All computed by the pure
     forecast.context() so the unit tests own the logic. */
  function renderContext() {
    const panel = $("context-panel");
    const target = $("match-context");
    const visible = state.mode === "ok" && isFinal(state.match) && Boolean(window.YCACForecast);
    panel.hidden = !visible;
    if (!visible) { target.innerHTML = ""; return; }
    const c = YCACForecast.context(state.match, state.allMatches.filter(isFinal));
    const blocks = [];

    if (c.entering.length) {
      const pills = c.entering.map((row) => {
        const outcome = YCACForecast.outcomeOf(row);
        const title = `${row.ycac_goals}–${row.opponent_goals} ${t("versus")} ${row.opponent} · ${formatDate(row.date)}`;
        return `<i class="form-pill ${outcome}" title="${esc(title)}">${esc(outcomeLetter(outcome))}</i>`;
      }).join("");
      blocks.push(`<div class="match-group mc-entering"><h4>${esc(t("matchContextForm"))} <small>${esc(recordLine(c.enteringRecord))}</small></h4><div class="form-pills">${pills}</div></div>`);
    }

    const s = c.recordToDate;
    const cells = [
      [`${s.w}–${s.d}–${s.l}`, t("record")],
      [s.gfPerGame.toFixed(1), t("kpiGoalsPerGame")],
      [s.gaPerGame.toFixed(1), t("kpiConcededPerGame")],
      [s.cleanSheets, t("cleanSheets")],
      [s.winPct == null ? "–" : `${s.winPct}%`, t("kpiWinRate")],
    ];
    const run = c.run
      ? `<p class="mc-run">${esc(t("matchContextRun", { outcome: outcomeWord(c.run.outcome), n: c.run.length }))}</p>`
      : "";
    const chip = (on, key) => (on ? `<span class="mc-flag">${esc(t(key))}</span>` : "");
    const flags = [
      chip(c.flags.cleanSheet, "matchContextClean"),
      chip(c.flags.biggestWin, "matchContextBigWin"),
      chip(c.flags.biggestLoss, "matchContextBigLoss"),
    ].join("");
    blocks.push(`<div class="match-group mc-season"><h4>${esc(t("matchContextSeason"))} <small>${esc(state.match.competition)}</small></h4>
      <div class="fc-stats">${cells.map(([value, label]) => `<div class="fc-stat"><strong>${value}</strong><span>${esc(label)}</span></div>`).join("")}</div>
      ${run}${flags ? `<div class="mc-flags">${flags}</div>` : ""}</div>`);

    target.innerHTML = blocks.join("");
  }

  /* Wave 35 — every club series against this opponent up to and including this
     result (newest first, this match highlighted). One meeting is no history,
     so the panel stays closed until there are at least two. */
  function renderH2H() {
    const panel = $("h2h-panel");
    const target = $("match-h2h");
    const visible = state.mode === "ok" && isFinal(state.match) && Boolean(window.YCACForecast);
    panel.hidden = !visible;
    if (!visible) { target.innerHTML = ""; return; }
    const s = YCACForecast.series(state.match, state.allMatches.filter(isFinal));
    if (s.rows.length < 2) { panel.hidden = true; target.innerHTML = ""; return; }
    const rows = s.rows.map((row) => {
      const outcome = YCACForecast.outcomeOf(row);
      const cls = row.id === state.match.id ? "fc-meeting is-this" : "fc-meeting";
      return `<div class="${cls}"><span class="fc-date">${esc(formatDate(row.date))}</span><span class="fc-score">${row.ycac_goals}–${row.opponent_goals}</span><i class="form-pill ${outcome}">${esc(outcomeLetter(outcome))}</i></div>`;
    }).join("");
    target.innerHTML = `<div class="match-group"><p class="mc-series">${esc(t("matchForecastMeetings", { n: s.rows.length }))} · ${esc(recordLine(s.record))}</p><div class="fc-meetings">${rows}</div></div>`;
  }

  /* Wave 36 — both clubs' side of the published Division 3 feed (fixtures.js,
     generated by npm run update:fixtures): form pills, record, run, recent
     results with scorers, and the next fixtures. A review reads only through
     the match date — never what came after — an upcoming fixture reads today's
     feed. The panel hides itself when the feed says nothing about either side
     (e.g. a match from before the feed's published window). */
  function renderLeague() {
    const panel = $("league-panel");
    const target = $("match-league");
    const feed = window.YCACFixtures;
    const visible = state.mode === "ok" && Boolean(feed) && Boolean(window.YCACLeague);
    panel.hidden = !visible;
    if (!visible) { target.innerHTML = ""; return; }

    const final = isFinal(state.match);
    const through = final ? state.match.date : todayISO();
    const us = "YC&AC Pulse"; // the feed's norm-equivalent spelling, shown as our brand
    const them = state.match.opponent;

    const column = (club, isUs) => {
      const other = isUs ? them : us; // the club this column's rows must date back to
      const rows = YCACLeague.resultsFor(feed, club, { through });
      const next = final ? [] : YCACLeague.fixturesFor(feed, club, {
        from: state.match.date,
        limit: 3,
        skip: { date: state.match.date, opponent: other },
      });
      const record = YCACLeague.recordOf(rows);
      const run = YCACLeague.streakOf(rows);
      const label = (row) => (row.home
        ? t("matchForecastVsThem", { opponent: row.opponent })
        : t("leagueFormAt", { opponent: row.opponent }));

      const head = `<div class="lf-head"><h4>${isUs ? "YC&amp;AC Pulse" : esc(club)}</h4>${rows.length ? `<span class="lf-record">${esc(recordLine(record))}</span>` : ""}</div>`;
      const form = rows.length ? `
        <div class="fc-form form-pills">${rows.map((row) => `<i class="form-pill ${row.outcome}" title="${esc(`${row.gf}–${row.ga} ${t("versus")} ${row.opponent} · ${formatDate(row.date)}`)}">${esc(outcomeLetter(row.outcome))}</i>`).join("")}</div>
        ${run && run.length >= 2 ? `<p class="mc-run">${esc(t("matchContextRun", { outcome: outcomeWord(run.outcome), n: run.length }))}</p>` : ""}
        <div class="fc-meetings">${rows.slice().reverse().map((row) => {
          const isThis = row.date === state.match.date && YCACLeague.norm(row.opponent) === YCACLeague.norm(other);
          return `<div class="fc-meeting${isThis ? " is-this" : ""}">
            <span class="fc-date">${esc(formatDate(row.date))}</span>
            <span class="lf-opp">${esc(label(row))}</span>
            <span class="fc-score">${row.gf}–${row.ga}</span>
            <i class="form-pill ${row.outcome}">${esc(outcomeLetter(row.outcome))}</i>
            ${row.scorers.length ? `<span class="lf-scorers">${esc(row.scorers.join(" · "))}</span>` : ""}
          </div>`;
        }).join("")}</div>` : `<p class="empty">${esc(t("leagueFormNoRows", { club: isUs ? us : club }))}</p>`;

      const nextBlock = next.length ? `
        <div class="lf-next"><p class="lf-label">${esc(t("upcoming"))}</p><div class="fc-meetings">${next.map((row) => {
          const meta = [row.kickoff ? `<strong>${esc(row.kickoff)}</strong>` : "", esc(row.venue)].filter(Boolean).join(" · ");
          return `<div class="fc-meeting">
            <span class="fc-date">${esc(formatDate(row.date))}</span>
            <span class="lf-opp">${esc(label(row))}</span>
            ${meta ? `<span class="lf-meta">${meta}</span>` : ""}
          </div>`;
        }).join("")}</div></div>` : "";

      return { hasContent: Boolean(rows.length || next.length), html: `<div class="lf-col${isUs ? " is-us" : ""}">${head}${form}${nextBlock}</div>` };
    };

    const ours = column(us, true);
    const theirs = column(them, false);
    if (!ours.hasContent && !theirs.hasContent) { panel.hidden = true; target.innerHTML = ""; return; }
    target.innerHTML = `<div class="lf-cols">${ours.html}${theirs.html}</div>
      <p class="standings-updated">${esc(t("leagueFormAsOf", { date: formatDate(feed.updated) }))}</p>`;
  }

  // Wave 30 — public pre-match forecast for upcoming fixtures: league position,
  // head-to-head, form, season rates and a Poisson probability card.
  function renderForecast() {
    const panel = $("forecast-panel");
    const target = $("match-forecast");
    const visible = state.mode === "ok" && !isFinal(state.match);
    panel.hidden = !visible;
    if (!visible) { target.innerHTML = ""; return; }
    if (!window.YCACForecast) { panel.hidden = true; return; }
    const f = YCACForecast.build({
      match: state.match,
      finals: state.allMatches.filter(isFinal),
      standingsRows: (window.YCACStandings && YCACStandings.rows) || [],
      goals: state.allGoals,
    });

    const letter = (outcome) => (outcome === "win" ? t("vizWin") : outcome === "draw" ? t("vizDraw") : t("vizLoss"));
    const blocks = [];

    if (f.probs) {
      const pct = (value) => `${Math.round(value * 100)}%`;
      const edgeLabel = f.edge === "us" ? t("matchForecastEdgeUs")
        : f.edge === "them" ? t("matchForecastEdgeThem", { opponent: state.match.opponent })
        : t("matchForecastEven");
      const seg = (cls, value) => `<i class="fc-seg fc-seg-${cls}" style="width:${(value * 100).toFixed(1)}%"></i>`;
      blocks.push(`<div class="fc-verdict">
        <span class="fc-edge fc-edge-${f.edge}">${esc(edgeLabel)}</span>
        <span class="fc-metric"><span>${esc(t("matchForecastXg"))}</span><strong>${f.lambdas.us.toFixed(1)} – ${f.lambdas.them.toFixed(1)}</strong></span>
        <span class="fc-metric"><span>${esc(t("matchForecastProjected"))}</span><strong>${f.probs.projected.us}–${f.probs.projected.them}</strong></span>
      </div>
      <div class="fc-bar" aria-hidden="true">${seg("us", f.probs.win)}${seg("draw", f.probs.draw)}${seg("them", f.probs.loss)}</div>
      <div class="fc-legend">
        <span><i class="lg-us"></i>${esc(t("matchForecastWin"))} <strong>${pct(f.probs.win)}</strong></span>
        <span><i class="lg-draw"></i>${esc(t("matchForecastDraw"))} <strong>${pct(f.probs.draw)}</strong></span>
        <span><i class="lg-them"></i>${esc(t("matchForecastLoss"))} <strong>${pct(f.probs.loss)}</strong></span>
      </div>`);
    } else {
      blocks.push(`<p class="fc-note">${esc(t("matchForecastNoData"))}</p>`);
    }

    if (f.table) {
      const us = f.table.us, them = f.table.them;
      const gd = (row) => Number(row.gf) - Number(row.ga);
      const better = (a, b, lowerWins) => (a === b ? null : (a < b) === Boolean(lowerWins) ? "us" : "them");
      const rows = [
        [String(us.pos), String(them.pos), t("position"), better(us.pos, them.pos, true)],
        [us.row.p, them.row.p, t("matchForecastPlayed"), null], // wave 37: league games played
        [`${us.row.w}–${us.row.d}–${us.row.l}`, `${them.row.w}–${them.row.d}–${them.row.l}`, t("record"), null],
        [us.row.pts, them.row.pts, t("matchForecastPoints"), better(Number(us.row.pts), Number(them.row.pts))],
        [us.row.gf, them.row.gf, t("goalsFor"), better(Number(us.row.gf), Number(them.row.gf))],
        [us.row.ga, them.row.ga, t("goalsAgainst"), better(Number(us.row.ga), Number(them.row.ga), true)],
        [gd(us.row), gd(them.row), t("goalDiff"), better(gd(us.row), gd(them.row))],
      ];
      blocks.push(`<div class="match-group"><h4>${esc(t("matchForecastTable"))} <small>${esc((window.YCACStandings && YCACStandings.competition) || "")}</small></h4>
        <table class="fc-compare">
          <thead><tr><th>YC&amp;AC</th><th aria-hidden="true"></th><th>${esc(state.match.opponent)}</th></tr></thead>
          <tbody>${rows.map(([ours, theirs, label, side]) => `<tr><td class="${side === "us" ? "fc-better" : ""}">${ours}</td><th scope="row">${esc(label)}</th><td class="${side === "them" ? "fc-better" : ""}">${theirs}</td></tr>`).join("")}</tbody>
        </table></div>`);
    }

    /* Wave 37 — the scoring distribution beside that table: over every
       published league game, how often each side scored 0 / 1 / 2 / 3+ goals.
       Reads today's feed (an upcoming fixture has no history of its own) and
       renders whenever either club has published games — a table-less
       opponent still gets our bars, their side staying honest. */
    if (window.YCACFixtures && window.YCACLeague) {
      const feed = window.YCACFixtures;
      const usClub = "YC&AC Pulse"; // the feed's norm-equivalent spelling, shown as our brand (as in renderLeague)
      const spreadUs = YCACLeague.scoreSpread(feed, usClub, { through: todayISO() });
      const spreadThem = YCACLeague.scoreSpread(feed, state.match.opponent, { through: todayISO() });
      if (spreadUs.games || spreadThem.games) {
        const bin = (n) => (n >= 3 ? "3+" : String(n));
        const side = (club, isUs, { games, buckets }) => {
          const bar = games ? `<div class="fc-bar fcs-bar" aria-hidden="true">${buckets.map((count, i) => `<i class="fc-seg fcs-seg-${i}" style="width:${((count / games) * 100).toFixed(1)}%"></i>`).join("")}</div>
            <div class="fc-legend fcs-legend">${buckets.map((count, i) => `<span><i class="fcs-swatch fcs-swatch-${i}"></i>${bin(i)}:<strong>${count}</strong></span>`).join("")}</div>`
            : `<p class="empty">${esc(t("leagueFormNoRows", { club: isUs ? usClub : club }))}</p>`;
          return `<div class="fcs-side${isUs ? " is-us" : ""}">
            <p class="fcs-who"><strong>${esc(isUs ? usClub : club)}</strong> <span>${games ? esc(t("matchForecastGames", { n: games })) : ""}</span></p>
            ${bar}</div>`;
        };
        blocks.push(`<div class="match-group"><h4>${esc(t("matchForecastSpread"))}</h4>
          <div class="fc-spread">${side(usClub, true, spreadUs)}${side(state.match.opponent, false, spreadThem)}</div></div>`);
      }
    }

    if (f.h2h.rows.length) {
      blocks.push(`<div class="match-group"><h4>${esc(t("matchForecastHead"))} <small>${esc(t("matchForecastMeetings", { n: f.h2h.record.played }))} · ${esc(recordLine(f.h2h.record))}</small></h4>
        <div class="fc-meetings">${f.h2h.rows.map((row) => {
          const outcome = YCACForecast.outcomeOf(row);
          return `<div class="fc-meeting"><span class="fc-date">${esc(formatDate(row.date))}</span><span class="fc-score">${row.ycac_goals}–${row.opponent_goals}</span><i class="form-pill ${outcome}">${esc(letter(outcome))}</i></div>`;
        }).join("")}</div></div>`);
    } else {
      blocks.push(`<div class="match-group"><h4>${esc(t("matchForecastHead"))}</h4><p class="empty">${esc(t("matchForecastFirstMeeting"))}</p></div>`);
    }

    if (f.form.length) {
      blocks.push(`<div class="match-group"><h4>${esc(t("matchForecastForm"))} <small>${esc(recordLine(f.stats))}</small></h4>
        <div class="fc-form form-pills">${f.form.map((row) => `<i class="form-pill ${row.outcome}" title="${esc(`${row.gf}–${row.ga} ${t("versus")} ${row.opponent} · ${formatDate(row.date)}`)}">${esc(letter(row.outcome))}</i>`).join("")}</div></div>`);
    }

    const s = f.stats;
    const v = (record) => `${record.w}–${record.d}–${record.l}`;
    const cells = [
      [`${s.w}–${s.d}–${s.l}`, t("record")],
      [s.gfPerGame.toFixed(1), t("kpiGoalsPerGame")],
      [s.gaPerGame.toFixed(1), t("kpiConcededPerGame")],
      [s.cleanSheets, t("cleanSheets")],
      [s.winPct == null ? "–" : `${s.winPct}%`, t("kpiWinRate")],
      [v(f.venueSplit.home), t("statHomeRecord")], // wave 35: where this fixture is played
      [v(f.venueSplit.away), t("statAwayRecord")],
    ];
    blocks.push(`<div class="match-group"><h4>${esc(t("seasonStats"))} <small>${esc(state.match.competition)}</small></h4>
      <div class="fc-stats">${cells.map(([value, label]) => `<div class="fc-stat"><strong>${value}</strong><span>${esc(label)}</span></div>`).join("")}</div></div>`);

    const link = (playerId) => `<a href="player.html?id=${encodeURIComponent(playerId)}">${esc(playerName(playerId))}</a>`;
    const watch = [];
    if (f.topScorer) watch.push(`${link(f.topScorer.playerId)} <strong>${f.topScorer.count}</strong> ${esc(t("statGoals"))}`);
    if (f.h2hScorer && (!f.topScorer || f.h2hScorer.playerId !== f.topScorer.playerId)) {
      watch.push(`${esc(t("matchForecastVsThem", { opponent: state.match.opponent }))}: ${link(f.h2hScorer.playerId)} <strong>${f.h2hScorer.count}</strong>`);
    }
    if (watch.length) blocks.push(`<div class="match-group"><h4>${esc(t("matchForecastWatch"))}</h4><p class="fc-watch">${watch.join(" · ")}</p></div>`);

    // wave 35 — the published D3 top scorers, with our players and this
    // opponent's players marked so the fixture's threats read at a glance.
    const divisionScorers = (window.YCACStandings && YCACStandings.topScorers) || [];
    if (f.bucket === "tml" && divisionScorers.length) {
      const norm = YCACForecast.normName;
      const usClub = (((window.YCACStandings || {}).rows || []).find((row) => row.us) || {}).team || "";
      const rows = divisionScorers.map((row, index) => {
        const isUs = Boolean(usClub) && norm(row.club) === norm(usClub);
        const isThem = norm(row.club) === norm(state.match.opponent);
        const cls = `${isUs ? "is-us " : ""}${isThem ? "is-them" : ""}`.trim();
        return `<li class="${cls}"><span class="ss-rank">${index + 1}</span><span class="ss-name">${esc(row.name)}</span><span class="ss-club">${esc(row.club)}</span><strong class="ss-goals">${row.goals}</strong></li>`;
      }).join("");
      const asOf = window.YCACStandings && YCACStandings.updated ? esc(t("standingsAsOf", { date: formatDate(YCACStandings.updated) })) : "";
      blocks.push(`<div class="match-group"><h4>${esc(t("standingsScorers"))} <small>${asOf}</small></h4><div class="standings-scorers"><ol>${rows}</ol></div></div>`);
    }

    if (f.table && window.YCACStandings && YCACStandings.updated) {
      blocks.push(`<p class="standings-updated">${esc(t("standingsAsOf", { date: formatDate(YCACStandings.updated) }))}</p>`);
    }

    target.innerHTML = blocks.join("");
    return f;
  }

  /* Signups (public): every status is editable on an upcoming fixture — add a
     player as confirmed (or any status), move a player between statuses, or
     remove a signup entirely. The squad picker's roster badges read the same
     state.signups, so both panels stay aligned until the squad is confirmed. */
  function renderSignups() {
    const panel = $("signups-panel");
    const target = $("match-signups");
    panel.hidden = state.mode !== "ok";
    if (panel.hidden) { target.innerHTML = ""; return; }
    const editable = !squadLocked();
    if (!state.signups.length && !editable) { target.innerHTML = empty("matchNoSignups"); return; }
    const options = (selected) => SIGNUP_STATES
      .map((status) => `<option value="${status}" ${status === selected ? "selected" : ""}>${esc(t(SIGNUP_KEYS[status]))}</option>`)
      .join("");
    const chosen = new Set(state.signups.map((signup) => signup.player_id));
    const addable = [...state.playersById.values()]
      .filter((player) => (isFinal(state.match) || player.active !== false) && !chosen.has(player.id))
      .sort((a, b) => String(a.display_name).localeCompare(String(b.display_name)));
    const addRow = editable ? `
      <form class="signup-add" id="signup-add">
        <select id="signup-player" data-i18n-aria="signupAddPlayer">
          <option value="">${esc(t("signupAddPlayer"))}</option>
          ${addable.map((player) => `<option value="${esc(player.id)}">${esc(player.display_name)}</option>`).join("")}
        </select>
        <select id="signup-status" aria-label="${esc(t("signupStatus"))}">${options("confirmed")}</select>
        <button class="primary-button small" type="submit" ${addable.length ? "" : "disabled"} data-i18n="signupAdd">Add signup</button>
      </form>
      <p id="signup-notice" class="signup-notice" aria-live="polite"></p>` : "";
    const chip = (signup) => {
      const p = signup.players || {};
      const controls = editable ? `
        <select class="sc-status" data-signup-status="${esc(signup.player_id)}" aria-label="${esc(t("signupStatus"))}">${options(signup.status)}</select>
        <button class="sc-drop" type="button" data-signup-drop="${esc(signup.player_id)}" aria-label="${esc(`${t("injuryRemove")} ${p.display_name || signup.player_id}`)}">&times;</button>` : "";
      return `<span class="signup-chip">
        ${photoCell(p)}<span>${esc(p.display_name || signup.player_id)}${editable && signup.status === "confirmed"
          ? ` <span data-signup-fee="${esc(signup.player_id)}"></span>` : ""}</span>
        ${controls}
      </span>`;
    };
    const groups = SIGNUP_STATES
      .map((status) => ({ status, rows: state.signups.filter((signup) => signup.status === status) }))
      .filter((group) => group.rows.length);
    const body = groups.length
      ? groups.map(({ status, rows }) => {
        const sorted = [...rows].sort((a, b) => String(a.players?.display_name || "").localeCompare(String(b.players?.display_name || "")));
        return `<div class="signup-group sg-${status}">
            <h4>${esc(t(SIGNUP_KEYS[status]))} <small>${sorted.length}</small></h4>
            <div class="signup-chips">${sorted.map(chip).join("")}</div>
          </div>`;
      }).join("")
      : empty("matchNoSignups");
    // wave 35 — coverage first: who's coming, who answered, each position band
    // (active squad) and who's out. Same "every injury row counts" rule as the
    // coach board — rows are removed when a player returns.
    const active = [...state.playersById.values()].filter((player) => player.active !== false);
    const confirmed = state.signups.filter((signup) => signup.status === "confirmed").length;
    const responsePct = active.length ? Math.round((state.signups.length / active.length) * 100) : 0;
    const byPlayer = new Map(state.signups.map((signup) => [signup.player_id, signup]));
    const bands = ["GK", "DF", "MF", "AT"].map((code) => {
      const inBand = active.filter((player) => window.YCACStats && YCACStats.positionGroup(player.primary_position) === code);
      if (!inBand.length) return "";
      const ready = inBand.filter((player) => (byPlayer.get(player.id) || {}).status === "confirmed").length;
      return `<span class="sc-band">${code} ${ready}/${inBand.length}</span>`;
    }).filter(Boolean).join("");
    const activeIds = new Set(active.map((player) => player.id));
    const hurt = state.injuries.filter((row) => activeIds.has(row.player_id));
    const injuryNote = hurt.length
      ? `<span class="sc-injured" title="${esc(hurt.map((row) => playerName(row.player_id)).join(", "))}">${esc(t("signupInjured", { n: hurt.length }))}</span>`
      : "";
    const coverage = `<div class="signup-coverage" role="group" aria-label="${esc(t("signupCoverage"))}">
        <span class="sc-main">${esc(t("signupConfirmedN", { n: confirmed, m: active.length }))}</span>
        <span class="sc-response">${esc(t("signupResponse", { pct: responsePct }))}</span>
        ${bands}${injuryNote}
      </div>`;
    target.innerHTML = coverage + addRow + body;
    renderSignupFees(participationPositions());
  }

  const signupNotice = (text) => { const el = $("signup-notice"); if (el) el.textContent = text; };

  /* Write the change first, then re-render both panels — the picker roster
     badges come from the same state.signups so they follow automatically. */
  async function setSignupStatus(playerId, status) {
    if (!state.admin || squadLocked() || !SIGNUP_STATES.includes(status)) return;
    const name = squadPlayer(playerId).display_name;
    try {
      await YCACData.update("signups", { status, responded_at: new Date().toISOString(), entered_by: email() }, `match_id=eq.${state.match.id}&player_id=eq.${playerId}`);
      const signup = state.signups.find((row) => row.player_id === playerId);
      if (signup) signup.status = status;
      renderSignups();
      renderSquad();
      signupNotice(t("signupUpdated", { name, status: t(SIGNUP_KEYS[status]) }));
    } catch (error) {
      console.error(error);
      renderSignups();
      signupNotice(t("signupSaveFail"));
    }
  }

  async function removeSignup(playerId) {
    if (!state.admin || squadLocked()) return;
    const name = squadPlayer(playerId).display_name;
    try {
      await YCACData.remove("signups", `match_id=eq.${state.match.id}&player_id=eq.${playerId}`);
      state.signups = state.signups.filter((row) => row.player_id !== playerId);
      renderSignups();
      renderSquad();
      signupNotice(t("signupRemoved", { name }));
    } catch (error) {
      console.error(error);
      renderSignups();
      signupNotice(t("signupSaveFail"));
    }
  }

  async function addSignup() {
    if (!state.admin || squadLocked()) return;
    const playerId = $("signup-player")?.value;
    const status = $("signup-status")?.value || "confirmed";
    if (!playerId) return;
    const name = squadPlayer(playerId).display_name;
    try {
      await YCACData.insert("signups", [{
        match_id: state.match.id, player_id: playerId, status,
        responded_at: new Date().toISOString(), entered_by: email(),
      }]);
      state.signups.push({
        match_id: state.match.id, player_id: playerId, status,
        players: state.playersById.get(playerId) || null, // same shape as the embedded GET
      });
      renderSignups();
      renderSquad();
      signupNotice(t("signupAdded", { name, status: t(SIGNUP_KEYS[status]) }));
    } catch (error) {
      console.error(error);
      renderSignups();
      signupNotice(t("signupSaveFail"));
    }
  }

  function renderNotes() {
    const panel = $("notes-panel");
    const target = $("match-notes");
    panel.hidden = state.mode !== "ok";
    if (panel.hidden) { target.innerHTML = ""; return; }
    const note = state.notes[0];
    const blocks = note
      ? [["noteReflection", note.reflection], ["noteCoachingPoints", note.coaching_points], ["noteSquadReview", note.squad_review]]
        .filter(([, text]) => text)
      : [];
    if (!blocks.length) { target.innerHTML = empty("matchNoNotes"); return; }
    target.innerHTML = blocks.map(([key, text]) => `
      <div class="note-block"><span class="note-label">${esc(t(key))}</span><p>${esc(text).replace(/\n/g, "<br />")}</p></div>`).join("")
      + (note.updated_at
        ? `<p class="admin-note">${esc(t("adminUpdated"))} ${esc(formatDate(note.updated_at))}${note.updated_by ? ` · ${esc(note.updated_by)}` : ""}</p>`
        : "");
  }

  // ---- match squad ----------------------------------------------------------
  // The full pitch-based squad picker integrated from the retired standalone
  // squad-picker.html: formation pitch + 9-slot bench + roster with signup
  // badges, core-weighted "Suggest squad", copy and image export. The squad
  // lives in saved_squads. Once a played match is confirmed, the database
  // locks the selected squad and the associated appearance records.

  const email = () => YCACAuth.session?.user?.email || null;
  const setSquadStatus = (key, vars) => { squad.status = { key, vars }; $("squad-status").textContent = t(key, vars); };
  const squadReady = () => Boolean(state.match && Object.prototype.hasOwnProperty.call(state.match, "squad_confirmed_at"));
  const squadLocked = () => Boolean(state.match?.squad_confirmed_at);
  const squadBusy = () => !state.admin || squadLocked() || squad.saving || squad.confirming || squad.stale;
  const squadPlayer = (id) => state.playersById.get(id) || { id, display_name: id };
  const activePlayers = () => [...state.playersById.values()].filter((player) => player.active !== false);

  const signupStatusOf = (playerId) => String(state.signups.find((signup) => signup.player_id === playerId)?.status || "");
  /* Signup-status badge on roster cards: every status shows so attending
     players stand out and declined/unavailable are flagged at a glance. */
  function signupBadge(playerId) {
    const status = signupStatusOf(playerId);
    const key = SIGNUP_KEYS[status] || "adminNoResponse";
    return `<span class="sa-status ${status ? `ss-${status}` : "ss-none"}">${esc(t(key))}</span>`;
  }

  // Attending first: confirmed → waitlist → no response → declined → unavailable.
  const SIGNUP_RANK = { confirmed: 0, waitlist: 1, declined: 3, unavailable: 4 };
  const rankOf = (player) => { const status = signupStatusOf(player.id); return status ? SIGNUP_RANK[status] ?? 2 : 2; };
  const rosterPlayers = () => isFinal(state.match) ? [...state.playersById.values()] : activePlayers();
  const rosterSorted = (players = activePlayers()) => players.sort((a, b) => rankOf(a) - rankOf(b)
    || YCACStats.POSITION_ORDER[YCACStats.positionGroup(a.primary_position)] - YCACStats.POSITION_ORDER[YCACStats.positionGroup(b.primary_position)]
    || String(a.display_name).localeCompare(String(b.display_name)));

  // Core-weighted suggest: the same tier engine the coach dashboard uses.
  const TIER_RANK = { core: 0, rotation: 1, depth: 2, inactive: 3 };
  const tierRank = (player) => TIER_RANK[state.seasonIndex.get(player.id)?.tier] ?? 3;
  function historicalScore(player, role) {
    const completedIds = new Set(state.allMatches.filter(isFinal).map((match) => match.id));
    const appearances = state.allAppearances.filter((appearance) => appearance.player_id === player.id && completedIds.has(appearance.match_id));
    const goals = state.allGoals.filter((goal) => goal.scorer_id === player.id && completedIds.has(goal.match_id)).length;
    const appearanceScore = appearances.reduce((score, appearance) => {
      const sameRole = YCACStats.positionGroup(appearance.position || player.primary_position) === role;
      if (appearance.role === "starter") return score + (sameRole ? 8 : 3);
      return score + (sameRole ? 3 : 1);
    }, 0);
    const attackingBonus = role === "AT" ? goals * 10 : role === "MF" ? goals * 4 : goals;
    return appearanceScore + attackingBonus;
  }

  const formationSlots = () => FORMATIONS[squad.formation].flat().map((role, index) => ({ id: index, role, playerId: null }));

  function resetFormation() {
    squad.slots = formationSlots();
    squad.subs = Array(MAX_SUBS).fill(null);
    squad.playedSubs = new Set();
    squad.active = null;
  }

  function assignToStarter(playerId, role) {
    const target = squad.slots.find((slot) => !slot.playerId && slot.role === role) || squad.slots.find((slot) => !slot.playerId);
    if (target) target.playerId = playerId;
    return Boolean(target);
  }

  function initSquad() {
    const active = state.savedSquad.filter((row) => row.active !== false && String(row.active).toLowerCase() !== "false");
    const latestId = active.map((row) => row.saved_squad_id).filter(Boolean).pop();
    const saved = active.filter((row) => row.saved_squad_id === latestId).sort((a, b) => Number(a.slot_order) - Number(b.slot_order));
    squad.formation = FORMATIONS[saved[0]?.formation] ? saved[0].formation : "4231";
    squad.slots = formationSlots();
    squad.subs = Array(MAX_SUBS).fill(null);
    saved.filter((row) => row.selection_type === "starter").forEach((row) => {
      const slot = squad.slots[Number(row.slot_order)];
      if (slot && !slot.playerId) slot.playerId = row.player_id;
      else assignToStarter(row.player_id, YCACStats.positionGroup(squadPlayer(row.player_id).primary_position));
    });
    const savedSubs = saved.filter((row) => row.selection_type === "sub").slice(0, MAX_SUBS);
    savedSubs.forEach((row) => {
      const index = Number(row.slot_order);
      if (Number.isInteger(index) && index >= 0 && index < MAX_SUBS && !squad.subs[index]) squad.subs[index] = row.player_id;
      else { const open = squad.subs.findIndex((id) => !id); if (open >= 0) squad.subs[open] = row.player_id; }
    });
    squad.playedSubs = new Set(savedSubs.filter((row) => row.played === true || (row.played == null
      && state.apps.some((app) => app.player_id === row.player_id && app.role === "sub"))).map((row) => row.player_id));
    if (!saved.length && isFinal(state.match)) {
      state.apps.filter((app) => app.role === "starter").forEach((app) => assignToStarter(app.player_id,
        YCACStats.positionGroup(app.position || squadPlayer(app.player_id).primary_position)));
      state.apps.filter((app) => app.role === "sub").slice(0, MAX_SUBS).forEach((app, index) => {
        squad.subs[index] = app.player_id;
        squad.playedSubs.add(app.player_id);
      });
    }
    squad.groupId = latestId || null;
    squad.availability = isFinal(state.match) ? "" : "confirmed";
    squad.active = null;
    squad.dirty = false;
    squad.stale = false;
    squad.status = null;
  }

  const pickedIds = () => new Set([...squad.slots.map((slot) => slot.playerId), ...squad.subs].filter(Boolean));

  /* The bench is the strongest of the players not in the XI: attending first,
     then core tier, then historical output for their position. */
  function refreshBench(roster = rosterSorted()) {
    const startingIds = new Set(squad.slots.map((slot) => slot.playerId).filter(Boolean));
    squad.subs = roster
      .filter((player) => !startingIds.has(player.id) && !suspendedPlayer(player.id))
      .sort((a, b) => tierRank(a) - tierRank(b)
        || historicalScore(b, YCACStats.positionGroup(b.primary_position)) - historicalScore(a, YCACStats.positionGroup(a.primary_position)))
      .slice(0, MAX_SUBS)
      .map((player) => player.id);
    while (squad.subs.length < MAX_SUBS) squad.subs.push(null);
    squad.playedSubs = new Set([...squad.playedSubs].filter((id) => squad.subs.includes(id)));
  }

  function suggestSquad() {
    const roster = rosterSorted().filter((player) => signupStatusOf(player.id) === "confirmed" && !suspendedPlayer(player.id));
    if (!roster.length) { setSquadStatus("pickerStatusNoConfirmed"); return; }
    resetFormation();
    squad.slots.forEach((slot) => {
      const candidate = roster
        .filter((player) => !squad.slots.some((item) => item.playerId === player.id) && YCACStats.positionGroup(player.primary_position) === slot.role)
        .sort((a, b) => tierRank(a) - tierRank(b) || historicalScore(b, slot.role) - historicalScore(a, slot.role))[0];
      if (candidate) slot.playerId = candidate.id;
    });
    refreshBench(roster);
    squad.dirty = true;
    setSquadStatus("pickerStatusSuggested");
    renderSquad();
  }

  function assignPlayer(playerId) {
    if (squadBusy()) return;
    if (!isFinal(state.match) && suspendedPlayer(playerId)) { setSquadStatus("disciplineSquadBlocked"); return; }
    squad.slots.forEach((slot) => { if (slot.playerId === playerId) slot.playerId = null; });
    squad.subs = squad.subs.map((id) => (id === playerId ? null : id));
    squad.playedSubs.delete(playerId);
    const player = squadPlayer(playerId);
    if (squad.active?.area === "start") squad.slots[squad.active.index].playerId = playerId;
    else if (squad.active?.area === "bench") squad.subs[squad.active.index] = playerId;
    else if (!assignToStarter(playerId, YCACStats.positionGroup(player.primary_position))) {
      const index = squad.subs.findIndex((id) => !id);
      if (index >= 0) squad.subs[index] = playerId;
      else { setSquadStatus("matchSquadFull"); renderSquad(); return; }
    }
    squad.active = null;
    squad.dirty = true;
    setSquadStatus("matchSquadAdded", { name: player.display_name });
    renderSquad();
  }

  /* Clicking an assigned slot frees it — and leaves the slot active so the
     next roster click fills that exact position. */
  function clearSlot(index) {
    if (squadBusy()) return;
    const slot = squad.slots[index];
    if (!slot?.playerId) return;
    const name = squadPlayer(slot.playerId).display_name;
    slot.playerId = null;
    squad.active = { area: "start", index };
    squad.dirty = true;
    setSquadStatus("matchSquadRemoved", { name });
    renderSquad();
  }

  function clearBenchSlot(index) {
    if (squadBusy()) return;
    if (!squad.subs[index]) return;
    const name = squadPlayer(squad.subs[index]).display_name;
    squad.playedSubs.delete(squad.subs[index]);
    squad.subs[index] = null;
    squad.active = { area: "bench", index };
    squad.dirty = true;
    setSquadStatus("matchSquadRemoved", { name });
    renderSquad();
  }

  function renderPitch() {
    const rows = [];
    const formation = FORMATIONS[squad.formation];
    let cursor = 0;
    for (const row of formation) {
      const rowSlots = squad.slots.slice(cursor, cursor + row.length);
      cursor += row.length;
      rows.push(`<div class="pk-row">${rowSlots.map((slot) => {
        const player = slot.playerId ? squadPlayer(slot.playerId) : null;
        const activeClass = squad.active?.area === "start" && squad.active.index === slot.id ? " active" : "";
        return `<button class="pk-slot ${player ? "assigned" : ""}${activeClass}" type="button" data-slot="${slot.id}" ${squadBusy() ? "disabled" : ""}>
          ${player ? `<span class="pk-num">${player.shirt_number || ""}</span><span class="pk-name">${esc(player.display_name)}</span>` : `<span class="pk-role">${slot.role}</span>`}
        </button>`;
      }).join("")}</div>`);
    }
    const pitch = $("squad-pitch");
    pitch.style.gridTemplateRows = `repeat(${formation.length}, 1fr)`;
    pitch.innerHTML = rows.join("");
  }

  function renderBench() {
    $("squad-bench").innerHTML = Array.from({ length: MAX_SUBS }, (_, index) => {
      const player = squad.subs[index] ? squadPlayer(squad.subs[index]) : null;
      const activeClass = squad.active?.area === "bench" && squad.active.index === index ? " active" : "";
      const played = player && squadReady() && isFinal(state.match)
        ? `<label class="pk-played"><input type="checkbox" data-played-sub="${esc(player.id)}" aria-label="${esc(t("squadPlayedAria", { name: player.display_name }))}" ${squad.playedSubs.has(player.id) ? "checked" : ""} ${squadBusy() ? "disabled" : ""} /><span>${esc(t("squadPlayed"))}</span></label>` : "";
      return `<div class="pk-bench-item"><button class="pk-bench-slot ${player ? "assigned" : ""}${activeClass}" type="button" data-bench-slot="${index}" ${squadBusy() ? "disabled" : ""}>
        <span class="pk-bench-index">${index + 1}</span><span class="pk-bench-name">${player ? esc(player.display_name) : esc(t("pickerOpen"))}</span>
      </button>${played}</div>`;
    }).join("");
    $("squad-bench-count").textContent = squad.subs.filter(Boolean).length;
  }

  function renderRoster() {
    const starting = new Set(squad.slots.map((slot) => slot.playerId).filter(Boolean));
    const bench = new Set(squad.subs.filter(Boolean));
    // A completed match can include players who have since become inactive.
    const matchesAvailability = (player) => {
      if (!squad.availability) return true;
      const status = signupStatusOf(player.id);
      return squad.availability === "none" ? !status : status === squad.availability;
    };
    const roster = rosterPlayers();
    const visible = rosterSorted(roster)
      .filter((player) => String(player.display_name).toLocaleLowerCase().includes(squad.search))
      .filter(matchesAvailability);
    const html = ["GK", "DF", "MF", "AT", "Other"].map((group) => {
      const members = visible.filter((player) => YCACStats.positionGroup(player.primary_position) === group);
      if (!members.length) return "";
      return `<section class="pk-group"><h4>${group} <small>${members.length}</small></h4>
        <div class="pk-list">${members.map((player) => {
          const pickedState = starting.has(player.id) ? "xi" : bench.has(player.id) ? "sub" : "";
          const label = starting.has(player.id) ? "XI" : bench.has(player.id) ? t("pickerSubsOutput") : player.primary_position || group;
          return `<button class="pk-card ${pickedState}" type="button" data-squad-add="${esc(player.id)}" ${squadBusy() || (!isFinal(state.match) && suspendedPlayer(player.id)) ? "disabled" : ""}>
            ${photoCell(player)}
            <span class="pk-card-num">${player.shirt_number || "–"}</span>
            <span class="pk-card-name">${esc(player.display_name)}</span>
            ${suspendedPlayer(player.id) ? `<span class="discipline-status">${esc(t("disciplineSuspended"))}</span>` : signupBadge(player.id)}
            <span class="pk-card-pos">${esc(label)}</span>
          </button>`;
        }).join("")}</div></section>`;
    }).join("");
    const emptyState = roster.length ? t("playersNoMatch") : t("pickerStatusNoEligible");
    $("squad-roster").innerHTML = html || `<p class="empty">${esc(emptyState)}</p>`;
  }

  function renderSheet() {
    const starting = squad.slots.filter((slot) => slot.playerId).map((slot) => squadPlayer(slot.playerId).display_name);
    const bench = squad.subs.filter(Boolean).map((id) => squadPlayer(id).display_name);
    $("squad-sheet").textContent = starting.length
      ? `${FORMATION_NAMES[squad.formation]} ${t("pickerStartingOutput")}: ${starting.join(" · ")}${bench.length ? ` | ${t("pickerSubsOutput")}: ${bench.join(" · ")}` : ""}`
      : t("pickerOutput");
  }

  function squadErrorKey(error, fallback) {
    const detail = `${error?.body || ""} ${error?.message || ""}`;
    if (/squad_stale/.test(detail)) { squad.stale = true; return "squadStale"; }
    if (/squad_locked/.test(detail)) { squad.stale = true; return "squadLocked"; }
    if (/squad_contributor_missing/.test(detail)) return "squadContributorMissing";
    if (/result_required/.test(detail)) return "squadBeforeResult";
    if (/squad_invalid/.test(detail)) return "squadNeedFullXI";
    return fallback;
  }

  async function saveMatchSquad({ forConfirmation = false } = {}) {
    if (!state.admin || squadLocked() || squad.saving || squad.stale || (squad.confirming && !forConfirmation)) return null;
    const starters = squad.slots.map((slot) => slot.playerId).filter(Boolean);
    const subs = squad.subs.filter(Boolean);
    if (!starters.length) { setSquadStatus("pickerStatusNeedXI"); return null; }
    if (!isFinal(state.match) && [...starters, ...subs].some(suspendedPlayer)) { setSquadStatus("disciplineSquadBlocked"); return null; }
    squad.saving = true;
    setSquadStatus("matchSquadSaving");
    renderSquad();
    const savedSquadId = `sq-${window.crypto?.randomUUID ? window.crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`}`;
    const players = [
      ...squad.slots.flatMap((slot, order) => slot.playerId ? [{ player_id: slot.playerId, selection_type: "starter", slot_order: order, played: null }] : []),
      ...squad.subs.flatMap((playerId, order) => playerId ? [{ player_id: playerId, selection_type: "sub", slot_order: order, played: isFinal(state.match) ? squad.playedSubs.has(playerId) : null }] : []),
    ];
    try {
      if (squadReady()) {
        const saved = await YCACData.rpc("save_match_squad_draft", {
          p_match_id: state.match.id, p_expected_group: squad.groupId, p_new_group: savedSquadId,
          p_formation: squad.formation, p_players: players, p_saved_by: email(),
        });
        if (saved !== savedSquadId) throw new Error("unexpected squad save response");
        state.savedSquad = players.map((player) => ({ ...player, match_id: state.match.id, saved_squad_id: savedSquadId, formation: squad.formation, active: true }));
      } else {
        // Backward-compatible draft saving until the database migration is applied.
        await YCACData.update("saved_squads", { active: false }, `match_id=eq.${state.match.id}&active=eq.true`);
        state.savedSquad = await YCACData.insert("saved_squads", players.map(({ played, ...player }) => ({
          ...player, saved_squad_id: savedSquadId, match_id: state.match.id, formation: squad.formation, saved_by: email(),
        })));
      }
      squad.groupId = savedSquadId;
      squad.dirty = false;
      if (!forConfirmation) setSquadStatus("matchSquadSaved");
      return savedSquadId;
    } catch (error) {
      if (!error?.status || error.status >= 500) { squad.stale = true; setSquadStatus("squadRefreshUnknown"); }
      else setSquadStatus(squadErrorKey(error, "matchSquadSaveFail"));
      return null;
    } finally {
      squad.saving = false;
      renderSquad();
    }
  }

  async function confirmMatchSquad() {
    if (!squadReady() || squadBusy() || !isFinal(state.match)) return;
    const starters = squad.slots.map((slot) => slot.playerId).filter(Boolean);
    const subs = squad.subs.filter((id) => id && squad.playedSubs.has(id));
    if (starters.length !== 11) { setSquadStatus("squadNeedFullXI"); return; }
    const played = new Set([...starters, ...subs]);
    if (state.goals.some((goal) => [goal.scorer_id, goal.assist_id].some((id) => id && !played.has(id)))) {
      setSquadStatus("squadContributorMissing"); return;
    }
    if (!window.confirm(t("squadConfirmPrompt", { n: subs.length }))) return;
    squad.confirming = true;
    setSquadStatus("squadConfirming");
    renderSquad();
    const group = await saveMatchSquad({ forConfirmation: true });
    if (!group) { squad.confirming = false; renderSquad(); return; }
    try {
      const confirmedAt = await YCACData.rpc("confirm_match_squad", { p_match_id: state.match.id, p_saved_squad_id: group });
      if (!confirmedAt) throw new Error("missing confirmation time");
      state.match.squad_confirmed_at = confirmedAt;
      // Reflect the transaction immediately, retaining existing positions/minutes.
      const old = new Map(state.apps.map((app) => [app.player_id, app]));
      state.apps = [...starters.map((id) => [id, "starter"]), ...subs.map((id) => [id, "sub"])].map(([id, role]) => ({
        ...old.get(id), match_id: state.match.id, player_id: id, role, players: state.playersById.get(id) || null,
      }));
      state.allAppearances = state.allAppearances.filter((app) => app.match_id !== state.match.id).concat(state.apps);
      state.seasonIndex = new Map(YCACStats.computeSeason({ players: [...state.playersById.values()], matches: state.allMatches, appearances: state.allAppearances, goals: state.allGoals }).players.map((entry) => [entry.id, entry]));
      setSquadStatus("squadLocked");
      renderLineup();
      renderSignups();
    } catch (error) {
      if (!error?.status || error.status >= 500) { squad.stale = true; setSquadStatus("squadRefreshUnknown"); }
      else setSquadStatus(squadErrorKey(error, "squadConfirmFail"));
    } finally {
      squad.confirming = false;
      renderSquad();
    }
  }

  async function copyLineup() {
    if (!pickedIds().size) return;
    try {
      await navigator.clipboard.writeText(`YC&AC Pulse Matchday Squad\n${$("squad-sheet").textContent}`);
      setSquadStatus("pickerCopied");
    } catch { setSquadStatus("pickerCopyUnavailable"); }
  }

  // ---- squad image export (ported from the standalone picker) ---------------

  function escapeSVG(value) { return String(value || "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[character]); }

  function showSquadImagePreview(blob, filename) {
    const url = URL.createObjectURL(blob);
    const existing = document.querySelector("#squad-image-preview");
    if (existing) existing.remove();
    const overlay = document.createElement("div"), panel = document.createElement("div"), image = document.createElement("img"), download = document.createElement("a"), close = document.createElement("button");
    overlay.id = "squad-image-preview";
    Object.assign(overlay.style, { position: "fixed", inset: "0", zIndex: "1000", display: "grid", placeItems: "center", padding: "20px", background: "rgba(0,0,0,.72)" });
    Object.assign(panel.style, { maxWidth: "560px", maxHeight: "92vh", overflow: "auto", padding: "16px", background: "#fff", textAlign: "center" });
    image.src = url;
    image.alt = "Matchday squad";
    image.style.cssText = "display:block;width:100%;height:auto";
    download.href = url;
    download.download = filename;
    download.textContent = t("pickerDownloadImage");
    download.style.cssText = "display:inline-block;margin:16px 8px 0;padding:12px 16px;background:#112950;color:#fff;text-decoration:none;font:700 14px Arial";
    close.type = "button";
    close.textContent = t("pickerClose");
    close.style.cssText = "margin:16px 8px 0;padding:12px 16px;border:0;font:700 14px Arial";
    close.addEventListener("click", () => { URL.revokeObjectURL(url); overlay.remove(); });
    panel.append(image, download, close);
    overlay.append(panel);
    document.body.append(overlay);
  }

  async function saveSquadImage() {
    if (!pickedIds().size) { setSquadStatus("pickerNeedPlayers"); return; }
    const match = state.match;
    const filename = `ycac-pulse-${match.date}-squad.png`;
    const svgBlob = new Blob([squadImageSVG()], { type: "image/svg+xml" });
    let output = svgBlob, outputName = filename.replace(".png", ".svg");
    try {
      const imageUrl = URL.createObjectURL(svgBlob), image = new Image();
      await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = imageUrl; });
      const canvas = document.createElement("canvas"), context = canvas.getContext("2d");
      canvas.width = 1200;
      canvas.height = 1600;
      context.drawImage(image, 0, 0);
      output = await new Promise((resolve) => canvas.toBlob(resolve, "image/png")) || svgBlob;
      outputName = output.type === "image/png" ? filename : outputName;
      URL.revokeObjectURL(imageUrl);
    } catch (error) { console.warn(t("pickerPngFailed"), error); }
    if (window.File) {
      const file = new File([output], outputName, { type: output.type });
      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file], title: "YC&AC Pulse squad" }); setSquadStatus("pickerShareOpened"); return; } catch (error) { if (error.name !== "AbortError") console.warn(t("pickerShareFailed"), error); }
      }
    }
    showSquadImagePreview(output, outputName);
    setSquadStatus("pickerImageCreated");
  }

  function squadImageSVG() {
    const match = state.match || {}, formation = FORMATIONS[squad.formation] || FORMATIONS[4231], formationName = FORMATION_NAMES[squad.formation], pitch = { x: 68, y: 315, width: 1064, height: 860 };
    let cursor = 0;
    const detail = (label, value, x) => `<text x="${x}" y="61" class="event-label">${label}</text><text x="${x + 54}" y="61" class="event-value">${escapeSVG(value || "TBC")}</text>`;
    const playerCircle = (x, y, role, player) => `<g transform="translate(${x} ${y})"><circle r="55" fill="${player ? "#f4ecdc" : "rgba(8,26,53,.58)"}" stroke="#c5a059" stroke-width="3"/><text y="-7" class="shirt-number">${escapeSVG(player?.shirt_number || role)}</text><text y="24" class="player-name">${escapeSVG(player?.display_name || "Open")}</text></g>`;
    const starters = formation.map((row, rowIndex) => row.map((role, playerIndex) => {
      const slot = squad.slots[cursor++] || {}, player = slot.playerId ? squadPlayer(slot.playerId) : null;
      const x = pitch.x + pitch.width * (playerIndex + 1) / (row.length + 1);
      const y = pitch.y + 115 + (pitch.height - 210) * rowIndex / Math.max(formation.length - 1, 1);
      return playerCircle(x, y, role, player);
    }).join("")).join("");
    const bench = Array.from({ length: MAX_SUBS }, (_, index) => {
      const player = squad.subs[index] ? squadPlayer(squad.subs[index]) : null;
      const x = 68 + (index % 3) * 356, y = 1275 + Math.floor(index / 3) * 82, assigned = Boolean(player);
      return `<rect x="${x}" y="${y}" width="340" height="64" fill="#fff" stroke="${assigned ? "#112950" : "#b8c5d3"}" stroke-width="${assigned ? 2 : 1}" stroke-dasharray="${assigned ? "0" : "5 4"}"/><text x="${x + 18}" y="${y + 41}" class="bench-index">${index + 1}</text><text x="${x + 55}" y="${y + 41}" class="bench-name">${escapeSVG(player?.display_name || t("pickerOpen"))}</text>`;
    }).join("");
    const stripes = Array.from({ length: 8 }, (_, index) => `<rect x="${pitch.x + index * pitch.width / 8}" y="${pitch.y}" width="${pitch.width / 8}" height="${pitch.height}" fill="${index % 2 ? "#3b865a" : "#367c54"}"/>`).join("");
    return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1560" viewBox="0 0 1200 1560"><style>.event-label{font:700 14px Arial,sans-serif;fill:#c5a059;letter-spacing:1.5px}.event-value{font:700 16px Arial,sans-serif;fill:#f4ecdc}.eyebrow{font:700 16px Arial,sans-serif;fill:#c5a059;letter-spacing:3px}.formation{font:400 42px Georgia,serif;fill:#112950}.bench-copy{font:700 15px Arial,sans-serif;fill:#66758b}.shirt-number{font:400 21px Georgia,serif;fill:#07469a;text-anchor:middle}.player-name{font:700 15px Arial,sans-serif;fill:#112950;text-anchor:middle}.watermark{font:700 32px Georgia,serif;fill:#fff;text-anchor:middle;opacity:.25}.watermark-small{font:700 13px Arial,sans-serif;fill:#fff;text-anchor:middle;opacity:.25}.bench-index{font:400 28px Georgia,serif;fill:#c5a059}.bench-name{font:700 16px Arial,sans-serif;fill:#112950}</style><rect width="1200" height="1560" fill="#f4f6f8"/><rect x="10" y="20" width="1180" height="78" fill="#112950"/>${detail("DATE", match.date, 38)}${detail("OPPONENT", match.opponent, 220)}${detail("COMPETITION", match.competition, 475)}${detail("VENUE", match.venue, 730)}${detail("KICKOFF", match.kickoff, 930)}<rect x="10" y="128" width="1180" height="1415" fill="#fff" stroke="#dbe1e7"/><text x="58" y="195" class="eyebrow">${t("pickerArtStarting")}</text><text x="58" y="250" class="formation">${formationName}</text><text x="1140" y="240" class="bench-copy" text-anchor="end">YC&amp;AC Pulse Matchday Squad</text><rect x="${pitch.x - 6}" y="${pitch.y - 6}" width="${pitch.width + 12}" height="${pitch.height + 12}" fill="#d8ead8"/>${stripes}<path d="M68 745H1132M600 315V1175M600 660a92 92 0 1 0 0 184a92 92 0 1 0 0-184M68 1095H1132M68 315L190 1175H1010L1132 315M190 1175V1100H1010V1175" fill="none" stroke="rgba(255,255,255,.8)" stroke-width="2"/><g transform="translate(600 760)"><text y="-8" class="watermark">YC&amp;AC</text><text y="18" class="watermark-small">EST. 1868</text></g>${starters}<text x="68" y="1235" class="eyebrow">${t("pickerArtBench")}</text><text x="1132" y="1235" class="bench-copy" text-anchor="end">${squad.subs.filter(Boolean).length} / 9 substitutes</text>${bench}</svg>`;
  }

  function participationSource() {
    const final = isFinal(state.match);
    const locked = squadLocked();
    if (!final && !locked) {
      return {
        ids: state.signups.filter((signup) => signup.status === "confirmed").map((signup) => signup.player_id),
        label: "matchParticipationSignups",
      };
    }
    if (!locked && (squad.groupId || squad.dirty)) {
      const starters = squad.slots.map((slot) => slot.playerId).filter(Boolean);
      const subs = squad.subs.filter((id) => id && squad.playedSubs.has(id));
      return { ids: starters.concat(subs), label: "matchParticipationDraft" };
    }
    return {
      ids: state.apps.map((app) => app.player_id),
      label: locked ? "matchParticipationConfirmed" : "matchParticipationRecorded",
    };
  }

  function participationPositions() {
    const positions = new Map(state.apps.map(({ player_id, position }) => [player_id, position]));
    if (squad.groupId || squad.dirty) {
      const locked = squadLocked();
      for (const { playerId, role } of squad.slots) {
        // A recorded keeper may have switched into goal after kick-off.
        if (playerId && !(locked && positions.get(playerId) === "GK")) positions.set(playerId, role);
      }
    }
    return positions;
  }

  function renderSignupFees(positions) {
    for (const field of $("match-signups").querySelectorAll("[data-signup-fee]")) {
      const id = field.dataset.signupFee;
      const amount = YCACMatchPolicy.participationFee(state.playersById.get(id), state.match, positions.get(id));
      field.innerHTML = amount === null ? "" : `<small class="signup-fee">${esc(t("matchFeeStandard", { fee: yen(amount) }))}</small>`;
    }
  }

  function renderSettlement() {
    const match = state.match;
    const final = isFinal(match);
    const { ids, label } = participationSource();
    const positions = participationPositions();
    renderSignupFees(positions);
    const membershipCounts = { member: 0, staff: 0, nonMember: 0, unknown: 0 };
    const rows = [...new Set(ids)].map((id) => {
      const player = state.playersById.get(id);
      if (YCACMatchPolicy.isMemberOrStaff(player)) membershipCounts[player.is_ycac_staff === true ? "staff" : "member"]++;
      else if (player?.is_ycac_member === false) membershipCounts.nonMember++;
      else membershipCounts.unknown++;
      const fee = YCACMatchPolicy.feeForAppearance(player, match, positions.get(id));
      return { id, name: playerName(id), student: player?.is_student === true, externalHelper: player?.is_external_helper === true, ...fee };
    }).sort((a, b) => a.name.localeCompare(b.name));
    const payingGroups = { nonStudent: [], student: [] };
    const pending = [];
    const waived = { member: [], staff: [], goalkeeper: [] };
    for (const row of rows) {
      if (row.amount === null) pending.push(row);
      else if (row.amount === 0) waived[row.reason].push(row);
      else payingGroups[row.student ? "student" : "nonStudent"].push(row);
    }
    const paying = payingGroups.nonStudent.length + payingGroups.student.length;
    const total = pending.length === rows.length ? t("matchFeeTbc") : yen(rows.reduce((sum, row) => sum + (row.amount ?? 0), 0));
    const title = t("matchSettlementTitle");
    const reference = match.id.toUpperCase();
    const matchName = YCACMatchPolicy.standaloneEvent(match) ? match.opponent : `YC&AC ${t("versus")} ${match.opponent}`;
    const facts = [
      [t("pickerDate"), formatDate(match.date)],
      [t("kickoff"), match.kickoff ? `${match.kickoff} JST` : t("matchFeeTbc")],
      [t("pickerVenue"), match.venue || t("matchFeeTbc")],
      [t("pickerCompetition"), match.competition === "Friendly Match" ? t("friendlyMatches") : match.competition],
      [t("matchTypeLabel"), t(YCACMatchPolicy.statusKey(match))],
      [t("adminResult"), final ? `YC&AC ${match.ycac_goals}–${match.opponent_goals}` : t("upcoming")],
    ];
    const waivers = t("matchSettlementWaivers");
    const notes = [
      t(label),
      label === "matchParticipationRecorded" ? t("matchSettlementUnconfirmed") : "",
      squad.dirty ? t(final ? "matchParticipationUnsaved" : "matchParticipationDraftPositions") : "",
      pending.length ? t("matchParticipationPending", { n: pending.length }) : "",
      rows.length ? "" : t("matchParticipationEmpty"),
    ].filter(Boolean);
    const columns = ["matchSettlementPerPlayer", "matchSettlementPlayers", "matchSettlementSubtotal"].map((key) => t(key));
    const rateRows = [];
    for (const [group, key] of [["nonStudent", "matchSettlementNonMember"], ["student", "matchSettlementNonMemberStudent"]]) {
      const players = payingGroups[group];
      if (!players.length) continue;
      const { amount } = players[0];
      rateRows.push({ fee: t(key, { fee: yen(amount) }), subtotal: yen(amount * players.length), players });
    }
    for (const [reason, key] of [["member", "matchSettlementNoFee"], ["staff", "matchSettlementNoFeeStaff"], ["goalkeeper", "matchSettlementNoFeeGK"]]) {
      if (waived[reason].length) rateRows.push({ fee: t(key), subtotal: yen(0), players: waived[reason] });
    }
    if (pending.length) rateRows.push({ fee: t("matchSettlementPending"), subtotal: "—", players: pending });
    const memberPct = YCACStats.percent(membershipCounts.member + membershipCounts.staff, rows.length);
    const cards = [
      [final ? "matchSettlementTotal" : "matchSettlementProjected", total],
      ["matchParticipationTotal", rows.length],
      ["matchSettlementPaying", paying],
      ["matchSettlementPending", pending.length],
      ["matchMemberShare", memberPct === null ? "—" : `${memberPct}%`],
    ].map(([key, value]) => [t(key), value]);
    const membership = [
      [t("matchParticipationMembers"), membershipCounts.member],
      ...(membershipCounts.staff ? [[t("membershipStaff"), membershipCounts.staff]] : []),
      [t("matchParticipationNonMembers"), membershipCounts.nonMember],
      ...(membershipCounts.unknown ? [[t("matchParticipationUnknown"), membershipCounts.unknown]] : []),
    ].map(([key, value]) => `${key}: ${value}`).join(" · ");
    const helpers = rows.filter((row) => row.externalHelper);
    const helperCounts = t("matchHelperBreakdown", { helpers: helpers.length, others: rows.length - helpers.length });
    const helperBreakdown = helpers.length ? `${helperCounts} — ${helpers.map(({ name }) => name).join(", ")}` : helperCounts;
    const tableTotal = t("matchSettlementTableTotal");
    feeInvoice = { title, reference, matchName, facts, notes: [helperBreakdown, ...notes, waivers], cards, membership, columns, rateRows, tableTotal, total, count: rows.length };
    $("settlement-status").textContent = "";
    $("match-settlement").innerHTML = `<div class="settlement-invoice">
      <div class="settlement-heading">
        <div><p class="eyebrow">YC&amp;AC Pulse</p><h3>${esc(matchName)}</h3></div>
        <span class="settlement-reference">${esc(reference)}</span>
      </div>
      <dl class="settlement-facts">${facts.map(([key, value]) =>
        `<div><dt>${esc(key)}</dt><dd>${esc(value)}</dd></div>`).join("")}</dl>
      <dl class="participation-totals">${cards.map(([key, value], index) =>
        `<div class="kpi${index === 0 ? " settlement-primary" : ""}"><dt><small>${esc(key)}</small></dt><dd><strong>${esc(value)}</strong></dd></div>`).join("")}</dl>
      <p class="participation-note">${esc(membership)}</p>
      ${rateRows.length ? `<table class="settlement-table" aria-label="${esc(t("matchSettlementBreakdown"))}">
        <thead><tr>${columns.map((key) => `<th scope="col">${esc(key)}</th>`).join("")}</tr></thead>
        <tbody>${rateRows.map(({ fee, players, subtotal }) => `<tr><th scope="row">
          <strong>${esc(fee)}</strong><small>${players.map(({ id, name }) =>
            `<a href="player.html?id=${encodeURIComponent(id)}">${esc(name)}</a>`).join(", ")}</small></th>
          <td>${players.length}</td><td>${esc(subtotal)}</td></tr>`).join("")}</tbody>
        <tfoot><tr><th scope="row">${esc(tableTotal)}</th><td>${rows.length}</td><td>${esc(total)}</td></tr></tfoot>
      </table>` : ""}
      <p class="participation-note settlement-helper-summary">${esc(helperBreakdown)}</p>
      <p class="participation-note">${esc(notes.join(" "))}</p>
      <p class="participation-note">${esc(waivers)}</p>
    </div>`;
  }

  async function exportSettlement() {
    if (!feeInvoice) return;
    const button = $("settlement-pdf");
    const status = $("settlement-status");
    status.textContent = "";
    button.disabled = true;
    try {
      const name = `ycac-pulse-${state.match.date}-${state.match.id}-settlement.pdf`;
      const pdf = YCACSettlementPdf.create(feeInvoice);
      const file = new File([pdf], name, { type: pdf.type });
      const share = { files: [file], title: feeInvoice.title };
      if (navigator.share && navigator.canShare?.(share)) {
        try {
          await navigator.share(share);
          return;
        } catch (error) {
          if (error.name === "AbortError") return;
        }
      }
      const url = URL.createObjectURL(file);
      const download = document.createElement("a");
      download.href = url;
      download.download = file.name;
      document.body.append(download);
      download.click();
      download.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      status.textContent = t("matchSettlementDownloaded");
    } catch (error) {
      console.error(error);
      status.textContent = t("matchSettlementPdfError");
    } finally {
      button.disabled = false;
    }
  }

  function renderSquad() {
    const panel = $("squad-panel");
    if (state.mode !== "ok") { panel.hidden = true; return; }
    renderSettlement();
    const final = isFinal(state.match);
    const visible = !final || squadReady();
    panel.hidden = !visible;
    if (!visible) return;
    const locked = squadLocked();
    const busy = squadBusy();
    panel.classList.toggle("is-squad-locked", locked);
    $("squad-formation").value = squad.formation;
    $("squad-formation").disabled = busy;
    for (const id of ["squad-suggest", "squad-refresh-bench"]) {
      $(id).hidden = final || locked;
      $(id).disabled = busy || final;
    }
    $("squad-availability").value = squad.availability;
    $("squad-clear").disabled = busy;
    $("squad-save").disabled = busy || !squad.dirty;
    $("squad-save").textContent = t(final && !locked ? "squadSaveDraft" : "pickerSaveSquad");
    $("squad-confirm").hidden = !squadReady() || locked;
    $("squad-confirm").disabled = busy || !final || squad.slots.filter((slot) => slot.playerId).length !== 11;
    $("squad-panel").querySelector(".pk-roster-panel").hidden = locked;
    const hint = $("squad-confirm-hint");
    hint.classList.toggle("is-locked", locked);
    hint.textContent = t(!squadReady() ? "squadBackendUnavailable" : locked ? "squadLocked" : final ? "squadAfterResult" : "squadBeforeResult");
    renderPitch();
    renderBench();
    renderRoster();
    renderSheet();
    if (!squad.status) setSquadStatus(pickedIds().size ? "pickerStatusSavedLoaded" : "matchSquadHint");
    else $("squad-status").textContent = t(squad.status.key, squad.status.vars);
  }

  function renderAll() {
    renderHero();
    const panels = [...$("match-content").querySelectorAll(".match-panel")];
    const ready = state.mode === "ok";
    $("match-nav").hidden = !ready;
    for (const panel of panels) panel.hidden = !ready || (!state.admin && panel.hasAttribute("data-admin-only"));
    if (!ready) return;
    const forecast = renderForecast();
    renderDiscipline();
    renderLineup();
    renderGoals();
    renderContext();
    renderH2H();
    renderLeague();
    $("public-signups-panel").hidden = state.admin || isFinal(state.match) || state.confirmedCount === null;
    $("public-signups-count").textContent = state.confirmedCount === null ? "" : t("matchConfirmedCount", { n: state.confirmedCount });
    if (state.admin) {
      renderSquad();
      renderSignups();
      renderNotes();
      renderBand();
      renderReminder(forecast);
      renderSocial();
    }
    $("match-nav-links").innerHTML = [
      `<li><a href="#match-hero">${esc(t("matchNavOverview"))}</a></li>`,
      ...panels.filter((panel) => !panel.hidden).map((panel) => {
        const heading = panel.querySelector("h2");
        return `<li><a href="#${panel.id}">${esc(t(heading.dataset.i18n))}</a></li>`;
      }),
    ].join("");
  }

  function showMissing() { state.mode = "missing"; state.match = null; renderAll(); }
  function showError() { state.mode = "error"; state.match = null; renderAll(); }

  // ---- squad picker events --------------------------------------------------

  $("band-panel").addEventListener("input", (event) => {
    const kind = event.target.dataset.bandDraft;
    if (["standard", "priority", "standardTitle", "priorityTitle"].includes(kind) && state.bandDrafts) state.bandDrafts[kind] = event.target.value;
  });
  $("band-panel").addEventListener("click", (event) => {
    const button = event.target.closest && event.target.closest("[data-band-copy]");
    if (button) copyBand(button.dataset.bandCopy);
  });
  $("reminder-draft").addEventListener("input", (event) => {
    if (state.reminderDraft) state.reminderDraft.text = event.target.value;
  });
  $("reminder-copy").addEventListener("click", copyReminder);
  $("social-draft").addEventListener("input", (event) => {
    if (state.socialDraft) state.socialDraft.text = event.target.value;
    $("social-status").textContent = "";
  });
  $("social-copy").addEventListener("click", copySocial);
  $("settlement-pdf").addEventListener("click", exportSettlement);
  $("discipline-form").addEventListener("submit", (event) => { event.preventDefault(); changeTeamBooking(); });
  $("discipline-reports").addEventListener("click", (event) => {
    const button = event.target.closest("[data-remove-booking]");
    if (button) changeTeamBooking(button.dataset.removeBooking);
  });

  $("squad-formation").addEventListener("change", (event) => {
    if (squadBusy()) return;
    const starters = squad.slots.filter((slot) => slot.playerId);
    squad.formation = event.target.value;
    squad.slots = formationSlots();
    const remaining = [];
    for (const { role, playerId } of starters) {
      const slot = squad.slots.find((item) => !item.playerId && item.role === role);
      if (slot) slot.playerId = playerId;
      else remaining.push(playerId);
    }
    const open = squad.slots.filter((slot) => !slot.playerId);
    remaining.forEach((playerId, index) => { open[index].playerId = playerId; });
    squad.active = null;
    squad.dirty = true;
    renderSquad();
  });
  $("squad-panel").addEventListener("click", (event) => {
    if (squadBusy()) return;
    const slot = event.target.closest && event.target.closest("[data-slot]");
    if (slot) {
      const index = Number(slot.dataset.slot);
      if (squad.slots[index].playerId) clearSlot(index);
      else { squad.active = { area: "start", index }; setSquadStatus("pickerStatusPickSlot", { role: squad.slots[index].role }); renderSquad(); }
      return;
    }
    const benchSlot = event.target.closest && event.target.closest("[data-bench-slot]");
    if (benchSlot) {
      const index = Number(benchSlot.dataset.benchSlot);
      if (squad.subs[index]) clearBenchSlot(index);
      else { squad.active = { area: "bench", index }; setSquadStatus("pickerStatusPickSlot", { role: "SUB" }); renderSquad(); }
      return;
    }
    const add = event.target.closest && event.target.closest("[data-squad-add]");
    if (add) assignPlayer(add.dataset.squadAdd);
  });
  $("squad-panel").addEventListener("change", (event) => {
    const checkbox = event.target.closest && event.target.closest("[data-played-sub]");
    if (!checkbox || squadBusy() || !squad.subs.includes(checkbox.dataset.playedSub)) return;
    if (checkbox.checked) squad.playedSubs.add(checkbox.dataset.playedSub);
    else squad.playedSubs.delete(checkbox.dataset.playedSub);
    squad.dirty = true;
    renderSquad();
  });
  $("squad-search").addEventListener("input", (event) => { squad.search = event.target.value.trim().toLocaleLowerCase(); renderRoster(); });
  $("squad-availability").addEventListener("change", (event) => { squad.availability = event.target.value; renderRoster(); });
  $("squad-suggest").addEventListener("click", () => { if (!squadBusy() && !isFinal(state.match)) suggestSquad(); });
  $("squad-refresh-bench").addEventListener("click", () => { if (squadBusy() || isFinal(state.match)) return; refreshBench(); squad.dirty = true; setSquadStatus("pickerStatusBenchRefreshed"); renderSquad(); });
  $("squad-clear").addEventListener("click", () => {
    if (squadBusy()) return;
    resetFormation();
    squad.dirty = true;
    setSquadStatus("pickerStatusCleared");
    renderSquad();
  });
  $("squad-copy").addEventListener("click", copyLineup);
  $("squad-save").addEventListener("click", saveMatchSquad);
  $("squad-confirm").addEventListener("click", confirmMatchSquad);
  $("squad-image").addEventListener("click", saveSquadImage);

  // ---- signups events (unconfirmed squads) ----------------------------------

  $("match-signups").addEventListener("change", (event) => {
    const select = event.target.closest && event.target.closest("[data-signup-status]");
    if (select) setSignupStatus(select.dataset.signupStatus, select.value);
  });
  $("match-signups").addEventListener("click", (event) => {
    const drop = event.target.closest && event.target.closest("[data-signup-drop]");
    if (drop) removeSignup(drop.dataset.signupDrop);
  });
  $("match-signups").addEventListener("submit", (event) => {
    if (event.target.id === "signup-add") { event.preventDefault(); addSignup(); }
  });

  // ---- boot -----------------------------------------------------------------

  (async () => {
    if (window.YCACI18n) YCACI18n.onChange(() => renderAll()); // re-render in the new language

    const id = new URLSearchParams(location.search).get("id") || "";
    if (!VALID_ID.test(id)) { showMissing(); return; }

    try {
      state.admin = await YCACAuth.isCoach();
      const privateRead = (table, query) => state.admin ? YCACData.select(table, query) : [];
      const [matches, apps, goals, signups, notes, players, savedSquad, injuries, teamBookings] = await Promise.all([
        YCACData.select(state.admin ? "matches" : "public_matches", "select=*"), // forecast needs history and fixtures
        YCACData.select("appearances", "select=*"),
        YCACData.select("goals", "select=*"), // all goals: form scorers + head-to-head scorers
        privateRead("signups", `select=*,players(id,display_name,shirt_number,photo_path)&match_id=eq.${id}`),
        privateRead("match_notes", `select=*&match_id=eq.${id}`),
        YCACData.select(state.admin ? "players" : "public_players", "select=*"),
        privateRead("saved_squads", `select=*&match_id=eq.${id}&order=saved_at`),
        privateRead("injuries", "select=*"),
        privateRead("team_bookings", "select=*"),
      ]);
      const match = matches.find((row) => row.id === id);
      if (!match) { showMissing(); return; }
      state.match = match;
      if (isFinal(match)) $("settlement-panel").after($("signups-panel"), $("notes-panel"));
      state.allMatches = matches;
      state.playersById = new Map(players.map((player) => [player.id, player]));
      state.apps = apps.filter((row) => row.match_id === id)
        .map((row) => ({ ...row, players: state.playersById.get(row.player_id) || null }));
      state.allAppearances = apps;
      state.goals = goals.filter((row) => row.match_id === id);
      state.allGoals = goals;
      state.signups = signups;
      state.notes = notes;
      state.savedSquad = savedSquad;
      state.injuries = injuries;
      state.teamBookings = teamBookings;
      if (!state.admin && !isFinal(match)) {
        state.confirmedCount = await YCACData.rpc("confirmed_signup_count", { p_match_id: id }).catch(() => null);
      }
      if (state.admin && window.YCACStats) {
        // tiers for the core-weighted "Suggest squad" (same engine as the coach dashboard)
        state.seasonIndex = new Map(YCACStats.computeSeason({ players, matches, appearances: apps, goals })
          .players.map((entry) => [entry.id, entry]));
        initSquad();
      }
      state.mode = "ok";
      renderAll();
      const target = $(location.hash.slice(1));
      if (target?.classList.contains("match-panel") && !target.hidden) target.scrollIntoView({ behavior: "instant" });
    } catch (error) {
      console.error(error);
      showError();
    }
  })();
})();
