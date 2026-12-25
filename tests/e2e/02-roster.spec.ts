import { expect, test } from "@playwright/test";
import { AARAV, ADMIN, RIYA, login, nextWeek } from "./helpers";

test.describe.configure({ mode: "serial" });

test.describe("FR2–FR4, FR7 roster generation, rules and publishing", () => {
  test("agent sees the full team roster and own shifts with UK/Spain times", async ({ page }) => {
    await login(page, RIYA);
    await page.goto("/roster");
    await expect(page.getByRole("heading", { name: /Ticketing/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Vouchers/ })).toBeVisible();
    await page.goto("/my-shifts");
    await expect(page.getByText(/UK \d\d:\d\d–\d\d:\d\d/).first()).toBeVisible();
    await expect(page.getByText(/Spain \d\d:\d\d–\d\d:\d\d/).first()).toBeVisible();
  });

  test("agents can't see next week's roster before it is published", async ({ page }) => {
    await login(page, RIYA);
    await page.goto(`/my-shifts?week=${nextWeek()}`);
    await expect(page.getByText("This week's roster hasn't been published yet.")).toBeVisible();
  });

  test("admin generates next week's draft — no rule errors", async ({ page }) => {
    await login(page, ADMIN);
    await page.goto(`/admin/roster/${nextWeek()}`);
    await page.getByRole("button", { name: "Generate draft" }).click();
    await expect(page.getByText(/Draft generated: \d+ shifts for 30 agents/)).toBeVisible();
    await expect(page.getByText("No errors")).toBeVisible();
    // 12 agents asked for UK; only 10 fit, so the generator explains who missed out.
    await expect(page.getByText(/couldn't be honoured/).first()).toBeVisible();
  });

  test("manual edits that break client rules are rejected with reasons", async ({ page }) => {
    await login(page, ADMIN);
    await page.goto(`/admin/roster/${nextWeek()}`);
    const form = page.locator("form").filter({ has: page.locator("#userId") });
    await form.locator("#userId").selectOption({ label: "Aarav Sharma" });
    await form.locator("#templateId").selectOption({ label: "UK + IST (12:30–21:30)" });
    await form.locator("#reason").fill("e2e test");
    await form.getByRole("button", { name: "Save change" }).click();
    await expect(page.getByText(/can only work Morning shifts/)).toBeVisible();

    await form.locator("#userId").selectOption({ label: "Riya Malhotra" });
    await form.locator("#templateId").selectOption({ label: "UK Night (22:00–07:00)" });
    await form.getByRole("button", { name: "Save change" }).click();
    await expect(page.getByText(/can't be scheduled on night shifts/)).toBeVisible();

    // Changing one day's timing breaks "same timing all week".
    await form.locator("#templateId").selectOption({ label: "Spanish + IST (11:30–20:30)" });
    await form.locator("#date").selectOption({ index: 2 });
    await form.getByRole("button", { name: "Save change" }).click();
    await expect(page.getByText(/must keep one shift timing all week|can only work/)).toBeVisible();
  });

  test("admin publishes; agents are notified and see their shifts", async ({ page }) => {
    await login(page, ADMIN);
    await page.goto(`/admin/roster/${nextWeek()}`);
    await page.getByRole("button", { name: "Publish & notify" }).click();
    await expect(page.getByText(/Published\. 30 agents have been notified/)).toBeVisible();

    await page.context().clearCookies();
    await login(page, AARAV);
    await page.goto(`/my-shifts?week=${nextWeek()}`);
    await expect(page.getByText("Morning", { exact: true })).toBeVisible();
    await page.goto("/notifications");
    await expect(page.getByText(/Roster published for week of/).first()).toBeVisible();
  });
});
