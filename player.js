/* Public player profile and administrator-only profile editors. */
(() => {
  const t = (key, vars) => (window.YCACI18n ? YCACI18n.t(key, vars) : key);
  const $ = (id) => document.getElementById(id);
  const TIER_EMOJI = { core: "🟢", rotation: "🔵", depth: "🟡", inactive: "⚪" };
  const TIER_KEYS = { core: "tierCore", rotation: "tierRotation", depth: "tierDepth", inactive: "tierInactive" };
  const FOOT_KEYS = { left: "footLeft", right: "footRight", both: "footBoth" };
  const VALID_ID = /^[a-z0-9_-]+$/i;

  const id = new URLSearchParams(location.search).get("id") || "";
  // posEdit: coach position editor draft (wave 20) — posMode picks what a tap
  // means (set BEST vs toggle CAN-PLAY); posStatus is an i18n key or "".
  const AGE_BANDS = window.YCACAgeBands ? YCACAgeBands.ORDER : ["17-20", "20s", "30s", "40s", "50s"];
  const PLAYER_FLAGS = { category: "is_pulse_band_member", membership: "is_ycac_member", student: "is_student", helper: "is_external_helper" };
  const FLAG_VALUES = { category: ["", "true", "false"], membership: ["", "true", "false", "staff"], student: ["", "true", "false"], helper: ["true", "false"] };
  const state = { admin: false, player: null, players: [], matches: [], appearances: [], goals: [], entry: null, injury: null,
    flags: {},
    injuryLoad: "loading", injuryEdit: false, injuryDraft: null, injuryStatus: "", injuryBusy: false, injuryBlocked: false,
    ageStatus: "", posEdit: false, posMode: "best", posBest: "", posCapable: [], posStatus: "" };

  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  const formatDate = (value) => (value && window.YCACI18n ? YCACI18n.formatDate(value) : value || "");
  const monogram = (name) => String(name || "?").split(/\s+/).map((word) => word[0]).slice(0, 2).join("").toUpperCase();
  const compClass = (match) => /friendly/i.test(match?.competition || "") ? "friendly" : "tml";
  const rate = (value) => (value == null ? "–" : String(Number(value.toFixed(2)))); // 1.50 → "1.5"
  const outcomeOf = (match) => { const gf = Number(match.ycac_goals), ga = Number(match.opponent_goals); return gf > ga ? "win" : gf === ga ? "draw" : "loss"; };
  const ageLabel = (value) => window.YCACAgeBands ? YCACAgeBands.label(value) : value === "17-20" ? "17–20" : value || "";
  const ageClass = (value) => window.YCACAgeBands ? YCACAgeBands.className(value) : `age-${value}`;
  const ageStatusText = () => state.ageStatus === "saving" ? t("ageSaving") : state.ageStatus === "saved" ? t("ageSaved") : state.ageStatus === "fail" ? t("ageSaveFail") : "";
  const validFlag = (row, name) => {
    const value = row?.[PLAYER_FLAGS[name]];
    return typeof value === "boolean" || (value === null && FLAG_VALUES[name].includes(""));
  };
  const flagValue = (row, name) => name === "membership" && row.is_ycac_staff === true
    ? "staff" : String(row[PLAYER_FLAGS[name]] ?? "");

  async function readInjury() {
    const rows = await YCACData.select("injuries", `select=*&player_id=eq.${encodeURIComponent(id)}`);
    if (!Array.isArray(rows) || rows.length > 1 || (rows[0] && (rows[0].player_id !== id || !rows[0].updated_at))) {
      throw new Error("injury status could not be verified");
    }
    return rows[0] || null;
  }

  async function load() {
    const [players, matches, appearances, goals] = await Promise.all([
      YCACData.select(state.admin ? "players" : "public_players", "select=*&order=display_name"),
      YCACData.select("public_matches", "select=*&order=date"),
      YCACData.select("appearances", `select=*&player_id=eq.${id}`),
      YCACData.select("goals", `select=*&or=(scorer_id.eq.${id},assist_id.eq.${id})`),
    ]);
    const player = players.find((row) => row.id === id);
    if (!player) return false;

    state.player = player;
    for (const name of Object.keys(PLAYER_FLAGS)) {
      state.flags[name] = {
        available: validFlag(player, name), draft: flagValue(player, name), status: "", busy: false, blocked: false,
      };
    }
    state.players = players;
    state.matches = matches;
    state.appearances = appearances;
    state.goals = goals;
    if (state.admin) {
      try {
        state.injury = await readInjury();
        state.injuryLoad = "ready";
      } catch (error) { state.injury = null; state.injuryLoad = "error"; }
    }
    // Profiles render for inactive/retired players too — force-include this row.
    state.entry = YCACStats.computeSeason({ players: [{ ...player, active: true }], matches, appearances, goals }).players[0];
    return true;
  }

  function renderHero() {
    const player = state.player;
    const entry = state.entry;
    const initials = `<span class="monogram monogram-lg" aria-hidden="true">${esc(monogram(player.display_name))}</span>`;
    const photo = player.photo_path
      ? `<span class="profile-photo avatar">${initials}<img src="${esc(YCACData.publicUrl(player.photo_path))}" alt="${esc(player.display_name)}" onerror="this.remove()" /></span>`
      : `<span class="profile-photo">${initials}</span>`;

    const sub = [player.nickname, player.display_name_full && player.display_name_full !== player.display_name ? player.display_name_full : ""]
      .filter(Boolean).map(esc).join(" · ");
    const positions = [player.primary_position, ...(player.secondary_positions || [])].filter(Boolean);

    const facts = [
      positions.length ? [t("position"), positions.map(esc).join(" · ")] : "",
      player.shirt_number != null ? [t("shirtNumber"), `#${player.shirt_number}`] : "",
      player.preferred_foot && FOOT_KEYS[player.preferred_foot] ? [t("infoFoot"), t(FOOT_KEYS[player.preferred_foot])] : "",
      player.age_band ? [t("ageGroup"), ageLabel(player.age_band), `age-fact ${ageClass(player.age_band)}`] : "",
      entry.reliability != null ? [t("statReliability"), String(entry.reliability)] : "",
    ].filter(Boolean);

    // Wave 26 — the player summary follows the way the team is actually used:
    // TML first, friendlies second. Keep "All" in the detailed table only.
    const competitionCard = (name, label, chip) => {
      const comp = entry.competitions[name];
      const total = state.entry.competitions[name] && state.matches.filter((match) => YCACStats.isFinal(match)
        && (name === "tml" ? match.competition === "TML Division 3" : match.competition === "Friendly Match")).length;
      const pct = comp.appearance_pct == null ? "–" : `${comp.appearance_pct}%`;
      return `<article class="profile-competition ${name}">
        <div class="profile-competition-head"><span class="comp-chip ${chip}">${esc(label)}</span><strong>${comp.played}<span>/${total}</span></strong><small>${esc(t("statApps"))}</small></div>
        <div class="profile-competition-stats">
          <span><small>${esc(t("statAppearanceRate"))}</small><strong>${pct}</strong></span>
          <span><small>${esc(t("statGoals"))}</small><strong>${comp.goals}</strong></span>
          <span><small>${esc(t("statAssists"))}</small><strong>${comp.assists}</strong></span>
        </div>
      </article>`;
    };

    $("profile-hero").innerHTML = `
      ${photo}
      <div class="profile-id">
        <p class="eyebrow">${esc(t("playerProfileEyebrow"))}</p>
        <h1>${esc(player.display_name)}</h1>
        ${sub ? `<p class="profile-sub">${sub}</p>` : ""}
        <span id="profile-category-badge" class="player-category-badge profile-member-badge" hidden></span>
        <span id="profile-member-badge" class="membership-badge profile-member-badge" hidden></span>
        <span id="profile-student-badge" class="membership-badge profile-member-badge" hidden></span>
        <span id="profile-helper-badge" class="membership-badge profile-member-badge" hidden></span>
        <div class="profile-facts">
          ${facts.map(([label, value, cls]) => `<span${cls ? ` class="${esc(cls)}"` : ""}><small>${esc(label)}</small>${value}</span>`).join("")}
          <span><small>${esc(t("filterTier"))}</small><span class="tier-badge chip-${entry.tier}">${TIER_EMOJI[entry.tier]} ${esc(t(TIER_KEYS[entry.tier]))}</span></span>
        </div>
        <div class="profile-competition-grid">
          ${competitionCard("tml", t("lensTml"), "tml")}
          ${competitionCard("friendly", t("lensFriendly"), "friendly")}
        </div>
        ${state.injury ? `<p class="profile-injury"><span class="injured-badge">${esc(t("injuredBadge"))}</span> ${esc(state.injury.detail)}<small>${esc(t("injurySince"))} ${esc(formatDate(state.injury.since_date))}${state.injury.expected_return ? ` · ${esc(t("injuryReturn"))} ${esc(state.injury.expected_return)}` : ""}</small></p>` : ""}
        ${state.admin ? `<div class="profile-upload">
          <button id="photo-upload" class="quiet-button" type="button">${esc(t("uploadPhoto"))}</button>
          <span id="upload-status" class="upload-status" aria-live="polite"></span>
        </div>
        <div class="age-editor">
          <label><span>${esc(t("ageGroup"))}</span><select id="age-band-select"><option value="">${esc(t("ageNotSet"))}</option>${AGE_BANDS.map((band) => `<option value="${band}"${player.age_band === band ? " selected" : ""}>${ageLabel(band)}</option>`).join("")}</select></label>
          <button id="age-band-save" class="quiet-button small" type="button"${state.ageStatus === "saving" ? " disabled" : ""}>${esc(t("adminSave"))}</button>
          <span class="upload-status" aria-live="polite">${esc(ageStatusText())}</span>
        </div>` : ""}
      </div>`;

    if (state.admin) {
      $("photo-upload").addEventListener("click", () => $("photo-input").click());
      $("age-band-save").addEventListener("click", saveAgeBand);
    }
    for (const name of Object.keys(PLAYER_FLAGS)) renderFlagBadge(name);

    const bio = $("profile-bio");
    bio.hidden = !player.bio;
    if (player.bio) $("profile-bio-text").textContent = player.bio;

    document.title = `${player.display_name} | YC&AC Pulse`;
  }

  function todayInJapan() {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(new Date()).map((part) => [part.type, part.value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  }

  function renderFlagBadge(name) {
    const badge = $(`profile-${name === "membership" ? "member" : name}-badge`);
    const value = flagValue(state.player, name);
    if (name === "category") {
      badge.hidden = !validFlag(state.player, name);
      badge.dataset.bandStatus = value || "unknown";
      badge.textContent = t(value === "" ? "categoryUnknown" : value === "true" ? "categoryYes" : "categoryNo");
      return;
    }
    badge.hidden = value !== "true" && value !== "staff";
    badge.textContent = t(value === "staff" ? "membershipStaff" : `${name}Yes`);
  }

  function renderFlag(name) {
    const flag = state.flags[name];
    const staffAvailable = name === "membership" && typeof state.player.is_ycac_staff === "boolean";
    renderFlagBadge(name);
    const target = $(`profile-${name}-editor`);
    const note = `<p class="membership-note">${esc(t(`${name}PublicNote`))}</p>`;
    const statusKey = flag.status || (!flag.available ? "Unavailable" : "");
    const isError = ["Unavailable", "LoadFail", "SaveFail"].includes(statusKey);
    const status = statusKey ? `<p class="membership-status${isError ? " is-error" : ""}" role="status" aria-live="polite">${esc(t(`${name}${statusKey}`))}</p>` : "";
    const disabled = flag.busy ? " disabled" : "";
    const reload = `<button class="quiet-button small" type="button" data-flag-reload${disabled}>${esc(t(`${name}${flag.available ? "DiscardReload" : "Reload"}`))}</button>`;
    if (!flag.available) {
      target.innerHTML = `${note}${status}<div class="membership-actions">${reload}</div>`;
      return;
    }
    const option = (value, label) => `<option value="${value}"${flag.draft === value ? " selected" : ""}>${esc(t(label))}</option>`;
    target.innerHTML = `${note}<form id="${name}-form" class="membership-form">
      <label class="field"><span>${esc(t(`${name}Label`))}</span><select id="${name}-select" name="${name}"${disabled}>
        ${FLAG_VALUES[name].includes("") ? option("", name === "category" ? "categoryUnknown" : "membershipUnknown") : ""}
        ${option("true", `${name}Yes`)}${option("false", `${name}No`)}
        ${staffAvailable ? option("staff", "membershipStaff") : ""}
      </select></label>
      <div class="membership-actions">
        <button class="primary-button small" type="submit"${flag.busy || flag.blocked ? " disabled" : ""}>${esc(t("adminSave"))}</button>
        ${flag.blocked ? reload : ""}
      </div>
    </form>${status}`;
  }

  async function saveFlag(event, name) {
    event.preventDefault();
    const flag = state.flags[name];
    if (!flag?.available || flag.busy || flag.blocked) return;
    const draft = flag.draft;
    const column = PLAYER_FLAGS[name];
    const changes = { [column]: draft === "" ? null : draft === "true" };
    if (name === "membership" && typeof state.player.is_ycac_staff === "boolean") {
      changes.is_ycac_staff = draft === "staff";
    }
    const fields = Object.keys(changes);
    const filters = fields.map((field) => {
      const previous = state.player[field];
      return `${field}=${previous === null ? "is.null" : `eq.${previous}`}`;
    });
    flag.busy = true;
    flag.status = "Saving";
    renderFlag(name);
    try {
      const rows = await YCACData.update("players", changes, [`id=eq.${encodeURIComponent(id)}`, ...filters].join("&"));
      if (rows?.length !== 1 || rows[0].id !== id || fields.some((field) => rows[0][field] !== changes[field])) {
        throw new Error(`${name} save could not be verified`);
      }
      Object.assign(state.player, changes);
      flag.status = "Saved";
    } catch (error) {
      flag.blocked = true;
      flag.status = "SaveFail";
    } finally {
      flag.busy = false;
      renderFlag(name);
    }
  }

  async function reloadFlag(name) {
    const flag = state.flags[name];
    if (!flag || flag.busy) return;
    const column = PLAYER_FLAGS[name];
    flag.busy = true;
    renderFlag(name);
    try {
      const select = name === "membership" ? "*" : `id,${column}`;
      const rows = await YCACData.select("players", `select=${select}&id=eq.${encodeURIComponent(id)}`);
      if (rows?.length !== 1 || rows[0].id !== id || !validFlag(rows[0], name)) throw new Error(`${name} read could not be verified`);
      state.player[column] = rows[0][column];
      if (name === "membership") state.player.is_ycac_staff = rows[0].is_ycac_staff;
      Object.assign(flag, { draft: flagValue(rows[0], name), available: true, blocked: false, status: "" });
    } catch (error) {
      flag.status = "LoadFail";
    } finally {
      flag.busy = false;
      renderFlag(name);
    }
  }

  function validInjuryDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }

  function renderInjury() {
    const target = $("profile-injury-editor");
    const note = `<p class="injury-profile-note">${esc(t("injuryPublicNote"))}</p>`;
    const status = state.injuryStatus
      ? `<p class="injury-profile-status${["injuryLoadFail", "injurySaveFail", "injuryInvalid"].includes(state.injuryStatus) ? " is-error" : ""}" role="status" aria-live="polite">${esc(t(state.injuryStatus))}</p>` : "";
    const disabled = state.injuryBusy ? " disabled" : "";
    const button = (action, label, cls = "quiet-button small") => `<button class="${cls}" type="button" data-injury-action="${action}"${disabled}>${esc(t(label))}</button>`;
    if (state.injuryLoad !== "ready") {
      target.innerHTML = `${note}<p class="injury-profile-status is-error" role="alert">${esc(t("injuryLoadFail"))}</p>${button("reload", "injuryReload")}`;
      return;
    }
    if (state.injuryEdit) {
      const draft = state.injuryDraft;
      target.innerHTML = `${note}<form id="profile-injury-form" class="injury-profile-form">
        <label class="field"><span>${esc(t("injuryDetail"))}</span><input id="profile-injury-detail" name="detail" type="text" required value="${esc(draft.detail)}" placeholder="${esc(t("injuryDetailPh"))}"${disabled} /></label>
        <label class="field"><span>${esc(t("injurySince"))}</span><input id="profile-injury-since" name="since_date" type="date" required value="${esc(draft.since_date)}"${disabled} /></label>
        <label class="field"><span>${esc(t("injuryReturnOptional"))}</span><input id="profile-injury-return" name="expected_return" type="text" value="${esc(draft.expected_return)}" placeholder="${esc(t("injuryReturnPh"))}"${disabled} /></label>
        <div class="injury-profile-actions">
          <button class="primary-button small" type="submit"${state.injuryBusy || state.injuryBlocked ? " disabled" : ""}>${esc(t("adminSave"))}</button>
          ${button("cancel", "adminCancel")}
          ${state.injuryBlocked ? button("reload", "injuryDiscardReload") : ""}
        </div>
      </form>${status}`;
      return;
    }
    const injury = state.injury;
    const summary = injury
      ? `<p class="injury-profile-summary"><span class="injured-badge">${esc(t("injuredBadge"))}</span> <strong>${esc(injury.detail)}</strong><small>${esc(t("injurySince"))} ${esc(formatDate(injury.since_date))}${injury.expected_return ? ` · ${esc(t("injuryReturn"))} ${esc(injury.expected_return)}` : ""}</small></p>`
      : `<p class="injury-profile-empty">${esc(t("injuryNoRecord"))}</p>`;
    const actions = state.injuryBlocked ? button("reload", "injuryReload")
      : `${button("edit", injury ? "injuryEdit" : "injuryAdd")}${injury ? button("recover", "injuryRecover") : ""}`;
    target.innerHTML = `${note}${summary}<div class="injury-profile-actions">${actions}</div>${status}`;
  }

  function beginInjuryEdit() {
    if (state.injuryLoad !== "ready" || state.injuryBusy || state.injuryBlocked) return;
    state.injuryDraft = {
      detail: state.injury?.detail || "",
      since_date: state.injury?.since_date || todayInJapan(),
      expected_return: state.injury?.expected_return || "",
    };
    state.injuryEdit = true;
    state.injuryStatus = "";
    renderInjury();
    $("profile-injury-detail").focus();
  }

  // Guard edits and recovery against another tab changing the same record.
  function injuryQuery() {
    if (!state.injury?.updated_at) throw new Error("injury version missing");
    return `player_id=eq.${encodeURIComponent(id)}&updated_at=eq.${encodeURIComponent(state.injury.updated_at)}`;
  }

  async function saveInjury(event) {
    event.preventDefault();
    if (!state.injuryEdit || state.injuryBusy || state.injuryBlocked) return;
    const draft = state.injuryDraft;
    const detail = draft.detail.trim(), since = draft.since_date, expected = draft.expected_return.trim();
    if (!detail || !validInjuryDate(since)) { state.injuryStatus = "injuryInvalid"; renderInjury(); return; }
    const previous = state.injury?.updated_at ? Date.parse(state.injury.updated_at) : 0;
    const updatedAt = new Date(Math.max(Date.now(), Number.isFinite(previous) ? previous + 1 : 0)).toISOString();
    const fields = { detail, since_date: since, expected_return: expected || null,
      updated_at: updatedAt, updated_by: window.YCACAuth?.session?.user?.email || "public" };
    state.injuryBusy = true;
    state.injuryStatus = "injurySaving";
    renderInjury();
    try {
      const rows = state.injury
        ? await YCACData.update("injuries", fields, injuryQuery())
        : await YCACData.insert("injuries", { player_id: id, ...fields });
      if (!Array.isArray(rows) || rows.length !== 1 || rows[0].player_id !== id || !rows[0].updated_at) throw new Error("injury save did not return one verified row");
      state.injury = rows[0];
      state.injuryEdit = false;
      state.injuryDraft = null;
      state.injuryStatus = "injurySaved";
      renderHero();
    } catch (error) {
      state.injuryBlocked = true;
      state.injuryStatus = "injurySaveFail";
    } finally {
      state.injuryBusy = false;
      renderInjury();
    }
  }

  async function recoverInjury() {
    if (!state.injury || state.injuryBusy || state.injuryBlocked) return;
    if (!window.confirm(t("injuryRecoverConfirm"))) return;
    state.injuryBusy = true;
    state.injuryStatus = "injurySaving";
    renderInjury();
    try {
      const rows = await YCACData.remove("injuries", injuryQuery());
      if (!Array.isArray(rows) || rows.length !== 1 || rows[0].player_id !== id) throw new Error("injury removal did not return one verified row");
      state.injury = null;
      state.injuryStatus = "injuryCleared";
      renderHero();
    } catch (error) {
      state.injuryBlocked = true;
      state.injuryStatus = "injurySaveFail";
    } finally {
      state.injuryBusy = false;
      renderInjury();
    }
  }

  async function reloadInjury() {
    if (state.injuryBusy) return;
    state.injuryBusy = true;
    renderInjury();
    try {
      state.injury = await readInjury();
      state.injuryLoad = "ready";
      state.injuryEdit = false;
      state.injuryDraft = null;
      state.injuryBlocked = false;
      state.injuryStatus = "";
      renderHero();
    } catch (error) {
      // A failed reload must not hide an unsaved draft after an uncertain write.
      if (!state.injuryEdit) state.injuryLoad = "error";
      state.injuryStatus = "injuryLoadFail";
    } finally {
      state.injuryBusy = false;
      renderInjury();
    }
  }

  function onInjuryClick(event) {
    const button = event.target.closest("[data-injury-action]");
    if (!button || state.injuryBusy) return;
    const action = button.dataset.injuryAction;
    if (action === "edit") beginInjuryEdit();
    else if (action === "recover") recoverInjury();
    else if (action === "reload") reloadInjury();
    else if (action === "cancel") {
      if (state.injuryBlocked) reloadInjury();
      else { state.injuryEdit = false; state.injuryDraft = null; state.injuryStatus = ""; renderInjury(); }
    }
  }

  function onInjuryInput(event) {
    const name = event.target.name;
    if (state.injuryEdit && state.injuryDraft && ["detail", "since_date", "expected_return"].includes(name)) state.injuryDraft[name] = event.target.value;
  }

  function renderStats() {
    const entry = state.entry;
    const lens = ["tml", "friendly", "all"];
    const cells = (values) => values.map((value) => `<td>${value ?? "–"}</td>`).join("");
    const rows = [
      [t("statApps"), lens.map((name) => entry.competitions[name].played)],
      [t("statAppearanceRate"), lens.map((name) => entry.competitions[name].appearance_pct == null ? "–" : `${entry.competitions[name].appearance_pct}%`)],
      [t("statStarts"), lens.map((name) => entry.competitions[name].starts)],
      [t("statSubs"), lens.map((name) => entry.competitions[name].subs)],
      [t("statGoals"), lens.map((name) => entry.competitions[name].goals)],
      [t("kpiGoalsPerGame"), lens.map((name) => { const comp = entry.competitions[name]; return comp.played ? rate(comp.goals / comp.played) : "–"; })],
      [t("statAssists"), lens.map((name) => entry.competitions[name].assists)],
    ];
    if (entry.position_group === "GK") rows.push([t("statCleanSheets"), lens.map((name) => entry.competitions[name].clean_sheets)]);

    $("profile-stats").innerHTML = `
      <thead><tr><th></th><th title="${esc(t("lensTml"))}">TML</th><th title="${esc(t("lensFriendly"))}">${esc(t("vizFriendly"))}</th><th title="${esc(t("lensAll"))}">${esc(t("filterAll"))}</th></tr></thead>
      <tbody>${rows.map(([label, values]) => `<tr><th>${esc(label)}</th>${cells(values)}</tr>`).join("")}</tbody>`;
  }

  function renderTimeline() { /* wave 17 — every final match for this player,
     absences labelled too; TML group first, friendlies underneath. */
    const finals = state.matches.filter(YCACStats.isFinal)
      .sort((a, b) => String(b.date).localeCompare(String(a.date))); // newest first
    if (!finals.length) { $("profile-timeline").innerHTML = `<p class="empty">${esc(t("historyEmpty"))}</p>`; return; }
    const rest = finals.filter((match) => !/tml|friendly/i.test(match.competition || ""));
    const groups = [
      { badge: "TML", label: "TML Division 3", cls: "tml", matches: finals.filter((match) => /tml/i.test(match.competition || "")) },
      { badge: "FND", label: t("friendlyMatches"), cls: "friendly", matches: finals.filter((match) => /friendly/i.test(match.competition || "")) },
    ].concat(rest.length ? [{ badge: "OTH", label: rest[0].competition || "", cls: "friendly", matches: rest }] : []);

    $("profile-timeline").innerHTML = groups.filter((group) => group.matches.length).map((group) => {
      const counts = { win: 0, draw: 0, loss: 0 };
      group.matches.forEach((match) => { counts[outcomeOf(match)] += 1; });
      const head = `<div class="timeline-group-head"><span class="h-comp ${group.cls}">${group.badge}</span><strong>${esc(group.label)}</strong><small>${counts.win}–${counts.draw}–${counts.loss} ${esc(t("wdl"))} · ${group.matches.length} ${esc(t("matchesRecorded"))}</small></div>`;
      const rows = group.matches.map((match) => {
        const app = state.appearances.find((appearance) => appearance.match_id === match.id);
        const outcome = outcomeOf(match);
        const resultLetter = outcome === "win" ? t("vizWin") : outcome === "draw" ? t("vizDraw") : t("vizLoss");
        const scored = state.goals.filter((goal) => goal.scorer_id === state.player.id && goal.match_id === match.id).length;
        const assisted = state.goals.filter((goal) => goal.assist_id === state.player.id && goal.match_id === match.id).length;
        const contrib = [scored ? `${scored}⚽` : "", assisted ? `${assisted}🅰️` : ""].filter(Boolean).join(" ");
        const status = app
          ? `${app.role === "starter" ? "🟢" : "🔵"} ${esc(t(app.role === "starter" ? "starter" : "substitute"))}${app.position ? ` · ${esc(app.position)}` : ""}`
          : `⚪ ${esc(t("statusAbsent"))}`;
        return `<a class="timeline-entry ${group.cls} ${outcome}${app ? "" : " absent"}" href="match.html?id=${encodeURIComponent(match.id)}">
          <span class="timeline-date">${esc(formatDate(match.date))}</span>
          <span class="timeline-rail"><i class="timeline-marker"></i></span>
          <span class="timeline-match">
            <span class="timeline-opponent">${esc(t("versus"))} ${esc(match.opponent)}</span>
            <span class="timeline-meta">${status}${contrib ? ` · ${contrib}` : ""}</span>
          </span>
          <span class="timeline-score ${outcome}">${Number(match.ycac_goals)}–${Number(match.opponent_goals)}<span>${esc(resultLetter)}</span></span>
        </a>`;
      }).join("");
      return `<div class="timeline-group ${group.cls}">${head}${rows}</div>`;
    }).join("");
  }

  function renderGoals() {
    const nameById = new Map(state.players.map((player) => [player.id, player.display_name]));
    const matchById = new Map(state.matches.map((match) => [match.id, match]));
    const scored = state.goals.filter((goal) => goal.scorer_id === state.player.id)
      .map((goal) => ({ ...goal, match: matchById.get(goal.match_id) || {} }))
      .sort((a, b) => (b.match.date || "").localeCompare(a.match.date || "") || (b.minute ?? 0) - (a.minute ?? 0));
    if (!scored.length) { $("profile-goals").innerHTML = `<p class="empty">${esc(t("goalsEmpty"))}</p>`; return; }
    $("profile-goals").innerHTML = scored.map((goal) => {
      const { match } = goal;
      const assist = goal.assist_id ? nameById.get(goal.assist_id) : null;
      return `<a class="history-row" href="match.html?id=${encodeURIComponent(goal.match_id)}">
        <span class="h-date">${esc(formatDate(match.date))}</span>
        <span class="h-comp ${compClass(match)}">${compClass(match) === "friendly" ? "FND" : "TML"}</span>
        <span class="h-opp">${esc(t("versus"))} ${esc(match.opponent)}</span>
        <span class="h-min">${goal.minute != null ? `${goal.minute}′` : ""}</span>
        ${assist ? `<span class="h-assist" title="${esc(assist)}">→ ${esc(assist)}</span>` : ""}
      </a>`;
    }).join("");
  }

  /* View mode — pitch diagram (revamp 13). Coaches get an "Edit positions"
     button + the last save status; the editor itself is rendered when a
     position draft is open (renderPositionEditor below). */
  const posStatusText = () => (state.posStatus === "positionsSaving" ? t("positionsSaving")
    : state.posStatus === "positionsSaved" ? t("positionsSaved")
    : state.posStatus === "positionsSaveFail" ? t("positionsSaveFail") : "");

  function renderPositions() { /* revamp 13 — pitch diagram: best ★ + capable */
    if (state.posEdit) { renderPositionEditor(); return; }
    const player = state.player;
    const best = player.primary_position || "";
    const capable = player.secondary_positions || [];
    const status = posStatusText();
    const coachRow = state.admin ? `<div class="pos-edit-row">
        <button class="quiet-button small" type="button" data-pos-action="edit">${esc(t("positionsEdit"))}</button>
        ${status ? `<span class="upload-status" aria-live="polite">${esc(status)}</span>` : ""}
      </div>` : "";
    if (!best && !capable.length) { $("profile-positions").innerHTML = `<p class="empty">${esc(t("positionsEmpty"))}</p>${coachRow}`; return; }
    const diagram = window.YCACPositionMap ? YCACPositionMap.svg(best, capable) : "";
    const label = (cls, key, value) => `<span class="pm-label ${cls}"><small>${esc(t(key))}</small><strong>${esc(value)}</strong></span>`;
    $("profile-positions").innerHTML = `
      <div class="position-map-grid">
        <div class="position-map-figure">${diagram}</div>
        <div class="position-map-key">
          ${best ? label("pm-label-best", "positionBest", best) : ""}
          ${capable.length ? label("pm-label-capable", "positionCapable", capable.join(" · ")) : ""}
        </div>
      </div>${coachRow}`;
  }

  /* Editor mode — every coordinate becomes a tappable slot (positionmap
     .editable). The mode toggle decides what a tap does; Save writes
     primary_position + secondary_positions in one admin-only PATCH. */
  function renderPositionEditor() {
    const best = state.posBest;
    const capable = state.posCapable;
    const diagram = window.YCACPositionMap ? YCACPositionMap.editable(best, capable) : "";
    const hint = state.posMode === "best" ? t("positionsEditHintBest") : t("positionsEditHintCapable");
    const status = posStatusText();
    const label = (cls, key, value) => `<span class="pm-label ${cls}"><small>${esc(t(key))}</small><strong>${esc(value || "–")}</strong></span>`;
    const modeBtn = (mode, key) => `<button class="pos-mode${state.posMode === mode ? " is-on" : ""}" type="button" data-pos-mode="${mode}" aria-pressed="${state.posMode === mode}">${esc(t(key))}</button>`;
    $("profile-positions").innerHTML = `
      <div class="position-map-grid editing">
        <div class="position-map-figure">${diagram}</div>
        <div class="position-map-key">
          <div class="pos-mode-row" role="group">${modeBtn("best", "positionBest")}${modeBtn("capable", "positionCapable")}</div>
          <p class="pos-hint">${esc(hint)}</p>
          ${label("pm-label-best", "positionBest", best)}
          ${label("pm-label-capable", "positionCapable", capable.join(" · "))}
          <div class="pos-edit-row">
            <button class="primary-button small" type="button" data-pos-action="save" ${state.posStatus === "positionsSaving" ? "disabled" : ""}>${esc(t("adminSave"))}</button>
            <button class="quiet-button small" type="button" data-pos-action="cancel">${esc(t("adminCancel"))}</button>
            ${status ? `<span class="upload-status" aria-live="polite">${esc(status)}</span>` : ""}
          </div>
        </div>
      </div>`;
  }

  function startEdit() {
    if (!state.player) return;
    state.posEdit = true;
    state.posMode = "best";
    state.posBest = state.player.primary_position || "";
    state.posCapable = [...(state.player.secondary_positions || [])];
    state.posStatus = "";
    renderPositions();
  }

  function pickSlot(code) {
    const slot = String(code || "").toUpperCase();
    if (!window.YCACPositionMap || !YCACPositionMap.known(slot)) return;
    if (state.posMode === "best") {
      if (slot !== state.posBest) { // a best pick supersedes any can-play entry
        state.posBest = slot;
        state.posCapable = state.posCapable.filter((item) => String(item).toUpperCase() !== slot);
      }
    } else if (slot !== String(state.posBest || "").toUpperCase()) {
      // unknown (non-_COORDS) codes already stored are left untouched
      state.posCapable = state.posCapable.some((item) => String(item).toUpperCase() === slot)
        ? state.posCapable.filter((item) => String(item).toUpperCase() !== slot)
        : [...state.posCapable, slot];
    }
    state.posStatus = "";
    renderPositions();
  }

  async function savePositions() {
    if (!state.posEdit || state.posStatus === "positionsSaving") return;
    state.posStatus = "positionsSaving";
    renderPositions();
    const patch = {
      primary_position: state.posBest || null,
      secondary_positions: state.posCapable.filter((item) => String(item).toUpperCase() !== String(state.posBest || "").toUpperCase()),
    };
    try {
      const rows = await YCACData.update("players", patch, `id=eq.${state.player.id}`);
      // RLS may let the request through while writing NOTHING (0 rows) —
      // that is a failed save, never a success.
      if (!Array.isArray(rows) || rows.length !== 1) throw new Error(`position save affected ${Array.isArray(rows) ? rows.length : "?"} row(s)`);
      state.player.primary_position = patch.primary_position;
      state.player.secondary_positions = patch.secondary_positions;
      state.posEdit = false;
      state.posStatus = "positionsSaved";
      // position_group feeds the stats table (GK clean sheets) + hero facts
      state.entry = YCACStats.computeSeason({ players: [{ ...state.player, active: true }], matches: state.matches, appearances: state.appearances, goals: state.goals }).players[0];
      renderAll();
    } catch (error) {
      console.error(error);
      state.posStatus = "positionsSaveFail";
      renderPositions(); // stay in the editor so the coach can retry
    }
  }

  function handlePosAction(action) {
    if (action === "edit") return startEdit();
    if (!state.posEdit) return; // stale listeners no-op
    if (action === "cancel") { state.posEdit = false; state.posStatus = ""; renderPositions(); }
    else if (action === "save") savePositions();
  }

  /* One delegated listener each on #profile-positions (the panel element
     survives every innerHTML swap). Slots are SVG <g role="button"> — they
     need an explicit keydown; the mode/action controls are real buttons. */
  function onPositionsClick(event) {
    const target = event && event.target;
    if (!target || typeof target.closest !== "function") return;
    const action = target.closest("[data-pos-action]");
    if (action) { handlePosAction(action.getAttribute("data-pos-action")); return; }
    if (!state.posEdit) return;
    const mode = target.closest("[data-pos-mode]");
    if (mode) {
      state.posMode = mode.getAttribute("data-pos-mode") === "capable" ? "capable" : "best";
      state.posStatus = "";
      renderPositions();
      return;
    }
    const slot = target.closest("[data-pos]");
    if (slot) pickSlot(slot.getAttribute("data-pos"));
  }

  function onPositionsKeydown(event) {
    if (event.key !== "Enter" && event.key !== " ") return;
    const target = event && event.target;
    if (!target || typeof target.closest !== "function") return;
    const slot = target.closest("[data-pos]");
    if (slot && state.posEdit) { event.preventDefault(); pickSlot(slot.getAttribute("data-pos")); }
  }

  function renderAll() {
    if (!state.player) return;
    renderHero();
    if (state.admin) {
      for (const name of Object.keys(PLAYER_FLAGS)) {
        $(`${name}-status`).hidden = false;
        renderFlag(name);
      }
      $("injury-status").hidden = false;
      renderInjury();
    }
    renderPositions();
    renderStats();
    renderTimeline();
    renderGoals();
  }

  function renderNotFound() {
    $("profile-hero").innerHTML = `<div class="profile-id"><h1>${esc(t("playerNotFound"))}</h1></div>`;
    document.querySelectorAll(".player-main .panel").forEach((panel) => { panel.hidden = true; });
    document.title = `${t("playerNotFound")} | YC&AC Pulse`;
  }

  async function saveAgeBand() {
    if (!state.player || state.ageStatus === "saving") return;
    const selected = $("age-band-select").value;
    if (selected && !AGE_BANDS.includes(selected)) return;
    state.ageStatus = "saving";
    renderHero();
    try {
      const rows = await YCACData.update("players", { age_band: selected || null }, `id=eq.${state.player.id}`);
      if (!Array.isArray(rows) || rows.length !== 1) throw new Error(`age-band save affected ${Array.isArray(rows) ? rows.length : "?"} row(s)`);
      state.player.age_band = selected || null;
      state.ageStatus = "saved";
    } catch (error) {
      console.error(error);
      state.ageStatus = "fail";
    }
    renderHero();
  }

  async function uploadPhoto(event) {
    const file = event.target.files && event.target.files[0];
    event.target.value = "";
    if (!file || !state.player) return;
    if (!file.type.startsWith("image/")) { $("upload-status").textContent = t("uploadFail"); return; }
    $("upload-status").textContent = t("uploadUploading");
    try {
      const extension = (file.name.match(/\.(jpe?g|png|webp|gif)$/i)?.[1] || file.type.split("/")[1] || "img").toLowerCase();
      const path = `${state.player.id}-${Date.now()}.${extension}`;
      await YCACData.upload(path, file);
      await YCACData.update("players", { photo_path: path }, `id=eq.${state.player.id}`);
      state.player.photo_path = path;
      renderHero();
      $("upload-status").textContent = t("uploadDone");
    } catch (error) {
      console.error(error);
      $("upload-status").textContent = t("uploadFail");
    }
  }

  (async () => {
    state.admin = Boolean(await window.YCACAuth?.isCoach());
    if (window.YCACI18n) YCACI18n.onChange(() => renderAll());
    if (!VALID_ID.test(id)) { renderNotFound(); return; }
    if (state.admin) {
      $("photo-input").addEventListener("change", uploadPhoto);
      for (const name of Object.keys(PLAYER_FLAGS)) {
        const editor = $(`profile-${name}-editor`);
        editor.addEventListener("change", (event) => {
          if (event.target.name === name && FLAG_VALUES[name].includes(event.target.value)) state.flags[name].draft = event.target.value;
        });
        editor.addEventListener("click", (event) => {
          if (event.target.closest("[data-flag-reload]")) reloadFlag(name);
        });
        editor.addEventListener("submit", (event) => saveFlag(event, name));
      }
      $("profile-injury-editor").addEventListener("click", onInjuryClick);
      $("profile-injury-editor").addEventListener("input", onInjuryInput);
      $("profile-injury-editor").addEventListener("submit", saveInjury);
      $("profile-positions").addEventListener("click", onPositionsClick);
      $("profile-positions").addEventListener("keydown", onPositionsKeydown);
    }
    try {
      const found = await load();
      if (!found) { renderNotFound(); return; }
      renderAll();
    } catch (error) {
      console.error(error);
      $("profile-hero").innerHTML = `<div class="profile-id"><p class="login-error">${esc(t("coachError"))}</p></div>`;
    }
  })();
})();
