import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { ADMIN, RIYA, login, todayIST } from "./helpers";

test.describe.configure({ mode: "serial" });

test.describe("FR9–FR13 attendance, dashboard, reports, audit", () => {
  test("dashboard shows attendance, coverage, hours and weekend fairness", async ({ page }) => {
    await login(page, ADMIN);
    await expect(page.getByText("Today's attendance by team")).toBeVisible();
    await expect(page.getByText("Coverage per shift today")).toBeVisible();
    await expect(page.getByText(/Weekly hours/)).toBeVisible();
    await expect(page.getByText("Weekend rotation fairness")).toBeVisible();
    await page.getByRole("button", { name: "Sync attendance now" }).click();
    await expect(page.getByText(/Synced \d+ shift\(s\)/)).toBeVisible();
  });

  test("admin corrects an attendance record with a reason (audited)", async ({ page }) => {
    await login(page, ADMIN);
    await page.goto(`/admin/attendance?date=${todayIST()}`);
    const row = page.locator("tbody tr").first();
    await row.getByText("Edit").click();
    await row.getByLabel("Status").selectOption("ABSENT");
    await row.getByLabel("Reason", { exact: true }).fill("Called in sick (e2e)");
    await row.getByRole("button", { name: "Save correction" }).click();
    await expect(page.getByText("Attendance corrected.")).toBeVisible();

    await page.goto("/admin/audit?action=ATTENDANCE_CORRECT");
    await expect(page.getByText("Called in sick (e2e)")).toBeVisible();
  });

  test("CSV fallback import updates attendance", async ({ page }) => {
    await login(page, ADMIN);
    await page.goto("/admin/attendance");
    const csv = `Email,Time,Type\n${RIYA.email},${todayIST()} 12:20:00,Sign in\n${RIYA.email},${todayIST()} 21:40:00,Sign out\n`;
    await page.locator('input[type="file"]').setInputFiles({ name: "zoom.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
    await page.getByRole("button", { name: "Upload & recalculate" }).click();
    await expect(page.getByText(/Imported 2 activity rows/)).toBeVisible();
  });

  test("monthly report exports to Excel", async ({ page }) => {
    await login(page, ADMIN);
    await page.goto("/admin/reports");
    await expect(page.getByRole("heading", { name: "Monthly report" })).toBeVisible();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: /Export to Excel/ }).click()]);
    expect(download.suggestedFilename()).toMatch(/^shiftsync-\d{4}-\d{2}\.xlsx$/);
    const bytes = readFileSync((await download.path())!);
    expect(bytes.subarray(0, 2).toString()).toBe("PK"); // xlsx = zip
  });

  test("agent sees own attendance only", async ({ page }) => {
    await login(page, RIYA);
    await page.goto("/attendance");
    await expect(page.getByRole("heading", { name: "My attendance" })).toBeVisible();
    await expect(page.getByText("Worked hours")).toBeVisible();
  });
});

test.describe("mobile layout", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test("agents get a bottom tab bar on phones", async ({ page }) => {
    await login(page, RIYA);
    const tabs = page.getByRole("navigation", { name: "Quick navigation" });
    await expect(tabs).toBeVisible();
    await tabs.getByRole("link", { name: /Team roster/ }).click();
    await expect(page).toHaveURL(/\/roster/);
  });
});
