import { expect, type Page } from "@playwright/test";
import { DateTime } from "luxon";

export const ADMIN = { email: "admin@bigw.example", password: "Admin@123" };
export const RIYA = { email: "riya.malhotra@bigw.example", password: "Agent@123" }; // Ticketing
export const AARAV = { email: "aarav.sharma@bigw.example", password: "Agent@123" }; // Vouchers

const ist = () => DateTime.now().setZone("Asia/Kolkata");
export const todayIST = () => ist().toFormat("yyyy-MM-dd");
export const thisWeek = () => ist().startOf("week").toFormat("yyyy-MM-dd");
export const nextWeek = () => ist().startOf("week").plus({ weeks: 1 }).toFormat("yyyy-MM-dd");
export const plusDays = (iso: string, n: number) => DateTime.fromISO(iso).plus({ days: n }).toFormat("yyyy-MM-dd");

export async function login(page: Page, who: { email: string; password: string }) {
  await page.goto("/login");
  await page.fill("#email", who.email);
  await page.fill("#password", who.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

export async function logout(page: Page) {
  await page.context().clearCookies();
}
