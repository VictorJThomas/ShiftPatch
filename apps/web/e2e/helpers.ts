import { expect, type Page } from "@playwright/test";
import { USERS, type UserKey } from "./mock-api";

/** YYYY-MM-DD, `days` after today in the form's timezone (America/New_York by default). */
export const futureDate = (days = 30, timezone = "America/New_York") => {
  const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(new Date()).split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + days)).toISOString().slice(0, 10);
};

/** "Jan 13" style month + day of futureDate(), for matching rendered shift cards. */
export const futureMonthDay = (days = 30) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" }).format(new Date(`${futureDate(days)}T00:00:00Z`));

export const HOME = { nurse: "/nurse/shifts", agency: "/agency/shifts", admin: "/admin/dashboard" } as const;
export const homeFor = (key: UserKey) => HOME[USERS[key].user.role];

export async function signIn(page: Page, key: UserKey) {
  await page.goto("/login");
  await page.getByTestId("login-email-input").fill(USERS[key].email);
  await page.getByTestId("login-password-input").fill(USERS[key].password);
  await page.getByTestId("login-submit-button").click();
  await expect(page).toHaveURL(new RegExp(`${homeFor(key)}$`));
}

export const roleCookie = async (page: Page) => (await page.context().cookies()).find((c) => c.name === "sp_role");

/** Sign out lives in the account menu (avatar button) of every shell; exactly one menu is visible per viewport. */
export async function signOutViaMenu(page: Page) {
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
}

export const banner = (page: Page) => page.getByTestId("notification-banner");
