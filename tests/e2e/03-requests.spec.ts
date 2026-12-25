import { expect, test } from "@playwright/test";
import { ADMIN, RIYA, login, nextWeek, plusDays } from "./helpers";

test.describe.configure({ mode: "serial" });

test.describe("FR5, FR6, FR8 preferences, swaps and leave", () => {
  test("cross-team swaps are blocked with a clear message", async ({ page }) => {
    await login(page, RIYA);
    await page.goto("/swaps");
    await page.locator("#fromAssignmentId").selectOption({ index: 0 });
    await page.locator("#toUserId").selectOption({ label: "Aarav Sharma · Vouchers" });
    await page.getByRole("button", { name: "Send swap request" }).click();
    await expect(page.getByText(/Swaps are only allowed within the same team/)).toBeVisible();
  });

  test("a weekday cover is rejected by the rule engine", async ({ page }) => {
    await login(page, RIYA);
    await page.goto("/swaps");
    // Pick a weekday shift (giving one away would leave Riya missing a weekday).
    const weekday = await page.locator("#fromAssignmentId option").filter({ hasNotText: "weekend" }).first().getAttribute("value");
    await page.locator("#fromAssignmentId").selectOption(weekday!);
    await page.locator("#toUserId").selectOption({ label: "Rohan Iyer" });
    await page.getByRole("button", { name: "Send swap request" }).click();
    await expect(page.getByText("This swap isn't allowed:")).toBeVisible();
  });

  test("admin approves the pending weekend swap", async ({ page }) => {
    await login(page, ADMIN);
    await page.goto("/admin/swaps");
    const approve = page.getByRole("button", { name: "Approve" });
    test.skip((await approve.count()) === 0, "No pending swap in the seed (weekend already started)");
    await approve.first().click();
    await expect(page.getByText("Swap approved and roster updated.")).toBeVisible();
  });

  test("agent requests leave; admin approves it", async ({ page }) => {
    const day = plusDays(nextWeek(), 9); // Wednesday of the week after next (no roster yet)
    await login(page, RIYA);
    await page.goto("/leave");
    await page.fill("#startDate", day);
    await page.fill("#endDate", day);
    await page.locator("#type").selectOption("SICK");
    await page.fill("#reason", "Dentist (e2e)");
    await page.getByRole("button", { name: "Request leave" }).click();
    await expect(page.getByText(/Leave requested/)).toBeVisible();

    await page.context().clearCookies();
    await login(page, ADMIN);
    await page.goto("/admin/leave");
    const item = page.locator("li").filter({ hasText: "Dentist (e2e)" });
    await item.getByRole("button", { name: "Approve" }).click();
    await expect(page.getByText(/Leave approved/)).toBeVisible();
  });

  test("approving leave on a published week removes those shifts", async ({ page }) => {
    await login(page, ADMIN);
    await page.goto("/admin/leave");
    const item = page.locator("li").filter({ hasText: "Family function" });
    const form = item.locator("form").filter({ has: page.getByRole("button", { name: "Approve" }) });
    const accept = form.locator('input[name="acceptWarnings"]');
    if (await accept.count()) await accept.check();
    await form.getByRole("button", { name: "Approve" }).click();
    await expect(page.getByText(/Leave approved — 2 shift\(s\) removed/)).toBeVisible();
  });

  test("ticketing agent can set a timing preference for an upcoming week", async ({ page }) => {
    await login(page, RIYA);
    await page.goto("/preferences");
    const card = page.locator("section").filter({ hasText: `Week of` }).nth(1);
    await card.getByLabel("Spanish + IST").check();
    await card.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText(/Preference saved/)).toBeVisible();
  });
});
