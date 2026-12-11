const { test, expect } = require("@playwright/test");
const { mockSupabase } = require("./mocks");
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

test("the saved match type drives public fixtures, results, fees and BAND drafts", async ({ page }) => {
  const matches = tables.matches.map((row) => ({ ...row, is_official: row.competition === "TML Division 3" }));
  const players = tables.players.map((row) => ({
    ...row, is_ycac_member: row.id === "p-dan" ? null : false, is_student: row.id === "p-ada",
  }));
  const { store } = await mockSupabase(page, { mutableMatches: true, mutablePlayers: true, matches, players });
  await page.goto("/match.html?id=x1");
  await expect(page.locator("#match-hero")).toContainText("Official league match");
  await expect(page.locator(".match-fee-policy")).toContainText("Students ¥500 · Non-students ¥1,000");
  await expect(page.locator(".signup-chip").filter({ hasText: "Ben Miller" })).toContainText("¥1,000");
  await expect(page.locator(".signup-chip").filter({ hasText: "Ada Sato" })).toContainText("¥500");
  await expect(page.locator(".signup-chip").filter({ hasText: "Dana Park" }).locator(".signup-fee")).toHaveCount(0);
  const summary = page.locator("#match-participation");
  await expect(summary).toContainText("Projected from confirmed signups");
  await expect(summary.locator(".participation-row")).toHaveCount(3);
  await expect(summary.locator(".kpi").filter({ hasText: "Expected fees" })).toContainText("¥1,500");
  await expect(summary.locator(".participation-row").filter({ hasText: "Dana Park" })).toContainText("Check membership");
  await expect(page.locator("#match-settlement")).toContainText("To collect for YC&AC (known fees): ¥1,500");
  await expect(page.locator("#settlement-copy")).toBeHidden();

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
  await expect(summary.locator(".kpi").filter({ hasText: "Expected fees" })).toContainText("¥1,000");

  await page.goto("/index.html");
  await page.locator("#match-type-filter").selectOption("true");
  await expect(page.locator("#fixtures .fixture")).toHaveCount(0);
  await expect(page.locator("#tml-results .match")).toHaveCount(4);
  await page.locator("#match-type-filter").selectOption("false");
  await expect(page.locator("#fixtures")).toContainText("Titans FC");
  await expect(page.locator("#tml-results .match")).toHaveCount(0);
  await expect(page.locator("#friendly-results .match").first()).toBeVisible();
});
