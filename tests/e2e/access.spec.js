const { test, expect } = require("@playwright/test");
const { mockSupabase, watchErrors, publicOnly } = require("./mocks");

test("the club account unlocks admin tools; signing out returns the match to read-only", async ({ page }) => {
  const api = await mockSupabase(page, { allowLogin: true });
  const errors = watchErrors(page);
  await page.goto("/login.html?next=match.html%3Fid%3Dx1");
  await expect(page.locator("#login-heading")).toHaveText("Admin access");
  await expect(page.locator("#admin-email")).toHaveValue("ycacsoccer@gmail.com");
  await expect(page.locator("#admin-email")).not.toBeEditable();
  await page.locator("#coach-password").fill("test-admin-password");
  await page.locator("#coach-form").getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/match\.html\?id=x1$/);
  await expect(page.locator("#signups-panel")).toBeVisible();
  await expect(page.locator("#settlement-pdf")).toBeEnabled();
  await expect(page.getByRole("link", { name: "Admin mode" })).toBeVisible();

  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page.locator("#public-signups-count")).toHaveText("Confirmed signups: 3");
  await expect(page.locator("#signups-panel")).toBeHidden();
  await expect(page.locator("#match-settlement")).toBeEmpty();
  await expect(page.getByRole("link", { name: "Admin login" })).toBeVisible();
  expect(api.denied).toEqual([]);
  expect(errors).toEqual([]);
});

test("public match reviews show the recorded lineup without private requests", async ({ page }) => {
  const api = await mockSupabase(page);
  await page.goto("/match.html?id=m1");
  await expect(page.locator("#match-hero")).toContainText("Rovers AFC");
  await expect(page.locator("#match-lineup .match-player")).toHaveCount(4);
  for (const id of ["signups", "notes", "settlement", "squad", "band", "reminder", "social", "public-signups"]) {
    await expect(page.locator(`#${id}-panel`)).toBeHidden();
  }
  expect(publicOnly(api)).toBe(true);
});

test("admin-only URLs require a verified admin session, including for another signed-in account", async ({ page }) => {
  const api = await mockSupabase(page);
  await page.addInitScript(() => {
    localStorage.setItem("ycac-session", JSON.stringify({
      user: { id: "other", email: "someone@example.test" }, access_token: "other-token", expires_at: 4102444800,
    }));
  });
  for (const pageName of ["admin", "coach", "team"]) {
    await page.goto(`/${pageName}.html`);
    await expect(page).toHaveURL(new RegExp(`/login\\.html\\?next=${pageName}\\.html$`));
    await expect(page.locator("#login-need-coach")).toBeVisible();
  }
  expect(api.requestedTables).toEqual([]);
  expect(api.denied).toEqual([]);
});
