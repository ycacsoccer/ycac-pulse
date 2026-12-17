/* Player grid (players.html) — mocked Supabase.
   Position sections + selection-group wording, and wave 26's compact
   TML/Friendly split (apps, appearance rate, goals, assists). */
const { test, expect } = require("@playwright/test");
const { mockSupabase, watchErrors, publicOnly, fitsViewport } = require("./mocks");
const { expected } = require("../fixtures/public-data");

let api;
let errors;

test.beforeEach(async ({ page }) => {
  api = await mockSupabase(page);
  errors = watchErrors(page);
  await page.goto("/players.html");
  await expect(page.locator(".player-card").first()).toBeVisible();
});

test("renders one card per active player, grouped into position sections", async ({ page }) => {
  await expect(page.locator(".player-card")).toHaveCount(expected.gridCards); // inactive Fumi excluded
  const heads = page.locator(".position-section-head");
  await expect(heads).toHaveCount(4); // GK · DF · MF · AT
  await expect(page.locator("#players-grid")).toContainText("Goalkeepers");
  await expect(page.locator("#players-grid")).toContainText("Attackers");
});

test("wave 26: every card splits TML and Friendly apps/rate/goals/assists", async ({ page }) => {
  await expect(page.locator(".pc-tot")).toHaveCount(expected.gridCards);
  await expect(page.locator(".pc-split")).toHaveCount(expected.gridCards * 2);
  await expect(page.locator(".pc-split .comp-chip.tml")).toHaveCount(expected.gridCards);
  await expect(page.locator(".pc-split .comp-chip.friendly")).toHaveCount(expected.gridCards);
  const first = page.locator(".player-card").first();
  await expect(first.locator(".pc-split")).toHaveCount(2);
  await expect(first).toContainText(/\d+%/);
  await expect(first).toContainText(/\d+ G · \d+ A/);
});

test("wave 28: age groups are colour-coded on every active player card", async ({ page }) => {
  await expect(page.locator(".player-card .age-badge")).toHaveCount(expected.gridCards);
  await expect(page.locator('.player-card:has-text("Ada Sato") .age-badge')).toContainText("17–20");
  await expect(page.locator('.player-card:has-text("Chris Ito") .age-badge')).toHaveClass(/age-30s/);
});

test("an unknown age remains unset on the player card and profile", async ({ page }) => {
  api = await mockSupabase(page, { squadFeature: true });
  api.store.players.find((player) => player.id === "p-evn").age_band = null;
  await page.reload();
  const card = page.locator('.player-card:has-text("Evan Cole")');
  await expect(card).toBeVisible();
  await expect(card.locator(".age-badge")).toHaveCount(0);
  await expect(page.locator('.player-card:has-text("Chris Ito") .age-badge')).toHaveClass(/age-30s/);
  await card.click();
  await expect(page.locator("#profile-hero")).toContainText("Evan Cole");
  await expect(page.locator("#profile-hero .age-fact")).toHaveCount(0);
  await expect(page.locator("#age-band-select")).toHaveCount(0);
});

test("selection-group filter chips use appearance-frequency wording", async ({ page }) => {
  await expect(page.locator("#tier-filters")).toContainText("Plays often");
  await expect(page.locator("#tier-filters")).toContainText("Not yet played");
  await expect(page.locator("#players-grid")).toContainText("Plays often");
  await expect(page.locator("#players-grid")).not.toContainText("First-choice");
});

test("the membership filter and badges use confirmed YC&AC membership", async ({ page }) => {
  api = await mockSupabase(page, { mutablePlayers: true });
  for (const player of api.store.players) {
    if (["p-ada", "p-chr", "p-fum"].includes(player.id)) player.is_ycac_member = true;
    if (player.id === "p-ben") Object.assign(player, { is_ycac_member: false, is_ycac_staff: true });
  }
  await page.reload();
  const cards = page.locator(".player-card");
  const badges = cards.locator(".membership-badge");
  const filter = page.getByLabel("Membership status", { exact: true });
  await expect(cards).toHaveCount(expected.gridCards);
  await expect(badges).toHaveText(["YC&AC member", "YC&AC Staff", "YC&AC member"]);

  await filter.selectOption("members");
  await expect(cards.locator(".pc-name")).toHaveText(["Ada Sato", "Chris Ito"]);
  await page.locator("#position-filters").getByRole("button", { name: "MF", exact: true }).click();
  await expect(cards.locator(".pc-name")).toHaveText(["Chris Ito"]);
  await page.locator("#players-search").fill("ada");
  await expect(cards).toHaveCount(0);
  await page.locator("#players-search").fill("");
  await page.locator("#position-filters").getByRole("button", { name: "All", exact: true }).click();

  await page.locator("#lang-select").selectOption("ja");
  await expect(page.getByLabel("会員状況")).toHaveValue("members");
  await expect(badges).toHaveText(["YC&AC会員", "YC&AC会員"]);
  await page.getByLabel("会員状況").selectOption("staff");
  await expect(cards.locator(".pc-name")).toHaveText(["Ben Miller"]);
  await expect(badges).toHaveText(["YC&ACスタッフ"]);
  await page.getByLabel("会員状況").selectOption("all");
  await expect(cards).toHaveCount(expected.gridCards);
});

test("search narrows the grid, empty state when nothing matches", async ({ page }) => {
  await page.fill("#players-search", "ada");
  await expect(page.locator(".player-card")).toHaveCount(1);
  await expect(page.locator(".player-card")).toContainText("Ada Sato");
  await page.fill("#players-search", "zzzz");
  await expect(page.locator(".player-card")).toHaveCount(0);
  await expect(page.locator("#players-grid")).toContainText("No players match this filter.");
  await page.fill("#players-search", "");
  await expect(page.locator(".player-card")).toHaveCount(expected.gridCards);
});

test("visitors can filter by verified BAND status and see the category on a profile", async ({ page }) => {
  const ada = api.store.players.find((player) => player.id === "p-ada");
  const chris = api.store.players.find((player) => player.id === "p-chr");
  const evan = api.store.players.find((player) => player.id === "p-evn");
  Object.assign(ada, { is_pulse_band_member: true, is_external_helper: true, is_ycac_member: false });
  Object.assign(chris, { is_pulse_band_member: false, is_ycac_member: true });
  evan.is_pulse_band_member = null;
  await page.reload();
  const filter = page.getByLabel("Player category");
  const cards = page.locator(".player-card");
  await expect(cards.filter({ hasText: "Evan Cole" }).locator(".player-category-badge")).toHaveText("BAND status unverified");
  await filter.selectOption("true");
  await expect(cards.locator(".pc-name")).toHaveText(["Ada Sato"]);
  await expect(cards.locator(".player-category-badge")).toHaveText("Pulse Team Player");
  await expect(cards.first()).not.toContainText("External Helper");
  await filter.selectOption("false");
  await expect(cards.locator(".pc-name")).toHaveText(["Chris Ito"]);
  await expect(cards.locator(".player-category-badge")).toHaveText("External Player");
  await expect(cards.locator(".membership-badge")).toHaveText("YC&AC member");
  await cards.first().click();
  await expect(page.locator("#profile-category-badge")).toHaveText("External Player");
  await expect(page.locator("#category-status")).toBeHidden();
});

test("a card links through to the profile", async ({ page }) => {
  await page.locator('.player-card:has-text("Ada Sato")').click();
  await expect(page).toHaveURL(/player\.html\?id=p-ada/);
  await expect(page.locator("#profile-hero")).toContainText("Ada Sato");
});

test("grid reads only public tables and logs no errors", async ({ page }) => {
  expect(publicOnly(api)).toBe(true);
  expect(errors).toEqual([]);
});

test("no horizontal overflow at 390px", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await fitsViewport(page)).toBe(true);
});
