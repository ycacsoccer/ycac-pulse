const { test, expect } = require("@playwright/test");
const { mockAdmin: mockSupabase } = require("./mocks");
const { tables } = require("../fixtures/public-data");

test("student status is editable on a profile and filters the player directory", async ({ page }) => {
  await mockSupabase(page, {
    mutablePlayers: true,
    players: tables.players.map((row) => ({ ...row, is_student: row.id === "p-ben" ? false : null })),
  });
  await page.goto("/player.html?id=p-ada");
  await page.locator("#student-select").selectOption("true");
  await page.locator("#student-form").getByRole("button", { name: "Save" }).click();
  await expect(page.locator("#student-status")).toContainText("Student status updated.");
  await expect(page.locator("#profile-student-badge")).toBeVisible();
  await page.reload();
  await expect(page.locator("#student-select")).toHaveValue("true");

  await page.goto("/players.html");
  const cards = page.locator(".player-card");
  await page.locator("#student-filter").selectOption("true");
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("Ada Sato");
  await page.locator("#student-filter").selectOption("false");
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("Ben Miller");
  await page.locator("#student-filter").selectOption("unknown");
  await expect(cards).toHaveCount(3);
});

test("External Helper status persists and filters players without changing fees", async ({ page }) => {
  await mockSupabase(page, {
    mutablePlayers: true,
    players: tables.players.map((row) => ({
      ...row, is_ycac_member: false, is_external_helper: false,
    })),
  });
  await page.goto("/player.html?id=p-ben");
  const helper = page.locator("#helper-select");
  await expect(helper).toHaveValue("false");
  await helper.selectOption("true");
  await page.locator("#helper-form").getByRole("button", { name: "Save" }).click();
  await expect(page.locator("#helper-status")).toContainText("External Helper status updated.");
  await page.reload();
  await expect(helper).toHaveValue("true");
  await expect(page.locator("#profile-helper-badge")).toBeVisible();

  await page.goto("/players.html");
  const cards = page.locator(".player-card");
  await page.locator("#external-helper-filter").selectOption("true");
  await expect(cards.locator(".pc-name")).toHaveText(["Ben Miller"]);
  await page.locator("#external-helper-filter").selectOption("false");
  await expect(cards).toHaveCount(4);
  await expect(cards.filter({ hasText: "Ben Miller" })).toHaveCount(0);

  await page.goto("/match.html?id=x1");
  const settlement = page.locator("#match-settlement");
  await expect(settlement.locator(".settlement-helper-summary")).toHaveText("External Helpers: 1 · Other players: 2 — Ben Miller");
  await expect(settlement.locator(".settlement-primary dd")).toHaveText("¥2,000");
  await expect(settlement.locator(".kpi").filter({ hasText: "YC&AC members + staff (%)" }).locator("dd")).toHaveText("0%");
});

test("an upcoming settlement includes all confirmed signups even with a saved draft lineup", async ({ page }) => {
  await mockSupabase(page, {
    squadFeature: true,
    players: tables.players.map((row) => ({ ...row, is_ycac_member: false })),
    savedSquads: [
      { match_id: "x1", saved_squad_id: "sq-draft", formation: "4231", player_id: "p-ada", selection_type: "starter", slot_order: 10, active: true },
      { match_id: "x1", saved_squad_id: "sq-draft", formation: "4231", player_id: "p-chr", selection_type: "starter", slot_order: 0, active: true },
    ],
  });
  await page.goto("/match.html?id=x1");
  await expect(page.locator("#squad-pitch .assigned")).toHaveCount(2);
  const settlement = page.locator("#match-settlement");
  const players = settlement.locator(".settlement-table tfoot td").first();
  await expect(settlement).toContainText("Projected from confirmed signups");
  await expect(players).toHaveText("3");
  await expect(settlement.getByRole("link", { name: "Ben Miller" })).toBeVisible();
  await expect(settlement.getByRole("link", { name: "Dana Park" })).toBeVisible();
  await expect(settlement.getByRole("link", { name: "Chris Ito" })).toHaveCount(0);
  await expect(settlement.locator(".settlement-primary dd")).toHaveText("¥2,000");

  await page.locator('[data-signup-status="p-chr"]').selectOption("confirmed");
  await expect(players).toHaveText("4");
  await expect(settlement.locator(".settlement-primary dd")).toHaveText("¥3,000");
});

test("the saved match type drives public fixtures, results, fees and BAND drafts", async ({ page }) => {
  const matches = tables.matches.map((row) => ({ ...row, is_official: row.competition === "TML Division 3" }));
  const players = tables.players.map((row) => ({
    ...row, is_ycac_member: row.id === "p-dan" ? null : false, is_student: ["p-ada", "p-chr"].includes(row.id) ? true : null,
  }));
  const { store } = await mockSupabase(page, { mutableMatches: true, mutablePlayers: true, matches, players });
  await page.goto("/match.html?id=x1");
  await expect(page.locator("#match-hero")).toContainText("Official league match");
  await expect(page.locator(".match-fee-policy")).toContainText("Students ¥500 · Non-students ¥1,000");
  await expect(page.locator(".signup-chip").filter({ hasText: "Ben Miller" })).toContainText("¥1,000");
  await expect(page.locator(".signup-chip").filter({ hasText: "Ada Sato" }).locator(".signup-fee")).toHaveCount(0);
  await expect(page.locator(".signup-chip").filter({ hasText: "Dana Park" }).locator(".signup-fee")).toHaveCount(0);
  const settlement = page.locator("#match-settlement");
  await expect(settlement).toContainText("Projected from confirmed signups");
  await expect(settlement.locator(".kpi").filter({ hasText: "Total players" }).locator("dd")).toHaveText("3");
  await expect(settlement.locator(".settlement-primary dd")).toHaveText("¥1,000");
  await expect(settlement.getByRole("row").filter({ hasText: "No fee — Goalkeeper" })).toContainText("Ada Sato");
  await expect(settlement).toContainText("Pending fees (1) are excluded");
  await expect(page.locator("#settlement-pdf")).toBeEnabled();

  await page.goto("/admin.html");
  await page.locator('[data-tab="matches"]').click();
  await page.locator('[data-action="edit-match"][data-id="x1"]').click();
  await page.locator("#match-f-official").selectOption("false");
  await page.locator('[data-action="save-match"]').click();
  await expect(page.locator("#match-form")).toBeHidden();
  expect(store.matches.find((row) => row.id === "x1")).toMatchObject({ competition: "TML Division 3", is_official: false });

  await page.goto("/match.html?id=x1");
  await expect(page.locator("#match-hero")).toContainText("Non-official match");
  await expect(page.locator(".match-fee-policy")).toContainText("Students ¥500 · Non-students ¥500");
  await expect(page.locator(".signup-chip").filter({ hasText: "Ben Miller" })).toContainText("¥500");
  await expect(page.locator("#band-standard")).toHaveValue(/students 500 JPY; non-students 500 JPY/);
  await expect(settlement.locator(".settlement-primary dd")).toHaveText("¥500");

  await page.locator('[data-signup-status="p-chr"]').selectOption("confirmed");
  const feeRows = settlement.locator(".settlement-table tbody tr");
  await expect(feeRows.nth(0).locator("th strong")).toHaveText("¥500 — Non-YC&AC Member");
  await expect(feeRows.nth(0)).toContainText("Ben Miller");
  await expect(feeRows.nth(1).locator("th strong")).toHaveText("¥500 — Non-YC&AC Member (Student)");
  await expect(feeRows.nth(1)).toContainText("Chris Ito");
  await expect(settlement.locator(".settlement-primary dd")).toHaveText("¥1,000");

  await page.goto("/index.html");
  await page.locator("#match-type-filter").selectOption("true");
  await expect(page.locator("#fixtures .fixture")).toHaveCount(0);
  await expect(page.locator("#tml-results .match")).toHaveCount(4);
  await page.locator("#match-type-filter").selectOption("false");
  await expect(page.locator("#fixtures")).toContainText("Titans FC");
  await expect(page.locator("#tml-results .match")).toHaveCount(0);
  await expect(page.locator("#friendly-results .match").first()).toBeVisible();
});
