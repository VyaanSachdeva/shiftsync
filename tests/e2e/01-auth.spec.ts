import { expect, test } from "@playwright/test";
import { ADMIN, RIYA, login } from "./helpers";

test.describe("FR1 authentication & role-based access", () => {
  test("rejects a wrong password", async ({ page }) => {
    await page.goto("/login");
    await page.fill("#email", RIYA.email);
    await page.fill("#password", "wrong-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Incorrect email or password.")).toBeVisible();
  });

  test("redirects anonymous visitors to the login page", async ({ page }) => {
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/login\?next=%2Fadmin/);
  });

  test("agent lands on My shifts and cannot open admin pages", async ({ page }) => {
    await login(page, RIYA);
    await expect(page).toHaveURL(/\/my-shifts/);
    await page.goto("/admin/users");
    await expect(page).toHaveURL(/\/my-shifts/);
  });

  test("admin-only API rejects agents; cron requires the secret", async ({ page, request }) => {
    await login(page, RIYA);
    const res = await page.request.get("/api/reports/monthly?month=2026-01");
    expect(res.status()).toBe(403);
    expect((await request.get("/api/cron/zoom-sync")).status()).toBe(401);
  });

  test("admin lands on the dashboard", async ({ page }) => {
    await login(page, ADMIN);
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  });
});
