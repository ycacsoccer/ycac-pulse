/* Public pages are read-only. Supabase verifies the administrator session
   before any page shows private content or edit controls. */

const YCACAuth = (() => {
  const config = (typeof window !== "undefined" && window.YCAC_CONFIG) || {};
  const AUTH = `${config.supabaseUrl}/auth/v1`;
  const KEY = config.supabaseAnonKey || "";
  const STORE = "ycac-session";
  const MARGIN = 60; // refresh tokens expiring within this many seconds
  const listeners = [];

  let session = load();
  let refreshing = null;
  let coachCache = null; // { token, check }

  function load() {
    try {
      const raw = typeof localStorage !== "undefined" && localStorage.getItem(STORE);
      return raw ? JSON.parse(raw) : null;
    } catch (error) { return null; }
  }

  function save(next) {
    session = next;
    try {
      if (next) localStorage.setItem(STORE, JSON.stringify(next));
      else localStorage.removeItem(STORE);
    } catch (error) { /* private mode — session stays in memory */ }
    notify();
  }

  function notify() {
    coachCache = null;
    listeners.forEach((listener) => listener(session));
  }

  function rememberGrant(grant) {
    return {
      access_token: grant.access_token,
      refresh_token: grant.refresh_token,
      expires_at: Math.floor(Date.now() / 1000) + (grant.expires_in || 3600),
      user: grant.user ? { id: grant.user.id, email: grant.user.email } : undefined,
    };
  }

  async function grant(path, body) {
    const response = await fetch(`${AUTH}/${path}`, {
      method: "POST",
      headers: { apikey: KEY, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const error = new Error(`login rejected (${response.status})`);
      error.status = response.status;
      throw error;
    }
    return rememberGrant(await response.json());
  }

  /* Called by data.js before every request: returns a token that is not about
     to expire, refreshing it once (single-flight) when needed. */
  async function ensureFresh() {
    if (!session) return null;
    if (!session.expires_at || session.expires_at - Date.now() / 1000 > MARGIN) return session.access_token;
    if (!refreshing) {
      const previous = session;
      refreshing = grant("token?grant_type=refresh_token", { refresh_token: previous.refresh_token })
        .then((next) => { if (session === previous) save(next); })
        .catch(() => { if (session === previous) save(null); })
        .finally(() => { refreshing = null; });
    }
    await refreshing;
    return session?.access_token ?? null;
  }

  async function signIn(email, password) {
    const next = await grant("token?grant_type=password", { email, password });
    save(next);
    return next.user;
  }

  async function signOut() {
    const token = session?.access_token;
    const revoke = token ? fetch(`${AUTH}/logout?scope=local`, {
      method: "POST", headers: { apikey: KEY, Authorization: `Bearer ${token}` }, keepalive: true,
    }).catch(() => {}) : null;
    save(null); // local first — never leave a stale session behind
    await revoke;
  }

  /* Is the current session a coach? (coach_roster is invisible to clients;
     is_coach() is SECURITY DEFINER and grants EXECUTE to authenticated.) */
  async function isCoach() {
    const token = await ensureFresh();
    if (!token) return false;
    if (coachCache?.token !== token) {
      const check = window.YCACData.request(`${config.supabaseUrl}/rest/v1/rpc/is_coach`, {
        method: "POST", body: {}, token,
      }).then((value) => value === true, () => false);
      coachCache = { token, check };
    }
    const authorized = await coachCache.check;
    return authorized && session?.access_token === token;
  }

  async function requireAdmin() {
    if (await isCoach()) return true;
    const next = location.pathname.split("/").pop() + location.search;
    location.replace(`login.html?next=${encodeURIComponent(next)}`);
    return false;
  }

  function onChange(listener) { listeners.push(listener); }

  /* Masthead widget: fills [data-auth-slot] with a log-in link or the signed-in
     account + log-out button. Call once on load; onChange keeps it fresh. */
  async function mountAuthUI(root) {
    const t = (key) => (window.YCACI18n ? YCACI18n.t(key) : key);
    const admin = await isCoach();
    (root || document).querySelectorAll("[data-auth-slot]").forEach((slot) => {
      slot.classList.add("auth-slot");
      if (admin) {
        slot.innerHTML = `<a class="auth-action" href="admin.html">${t("authCoachDashboard")}</a><button class="auth-action" type="button" data-auth-signout>${t("authLogout")}</button>`;
        slot.querySelector("[data-auth-signout]").addEventListener("click", () => signOut());
      } else {
        slot.innerHTML = `<a class="auth-action" href="login.html">${t("authCoachLogin")}</a>`;
      }
    });
  }

  function boot() {
    const account = session?.user?.id;
    if (!document.getElementById("login-heading")) {
      onChange(() => {
        if (session?.user?.id !== account) location.reload();
      });
      window.addEventListener("pageshow", (event) => {
        if (event.persisted && load()?.user?.id !== account) location.reload();
      });
    }
    window.addEventListener("storage", (event) => {
      if (event.key !== STORE && event.key !== null) return;
      session = load();
      notify();
    });
    mountAuthUI(document);
    onChange(() => mountAuthUI(document));
    if (window.YCACI18n) YCACI18n.onChange(() => mountAuthUI(document)); // re-translate on language switch
  }

  const api = { get session() { return session; }, ensureFresh, signIn, signOut, isCoach, requireAdmin, onChange, mountAuthUI };
  if (typeof window !== "undefined") {
    window.YCACAuth = api;
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
    else boot();
  }
  return api;
})();
