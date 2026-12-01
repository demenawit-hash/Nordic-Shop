import path from "node:path";
import { expect, test } from "@playwright/test";

const fixture = (f: string) => path.join(process.cwd(), "e2e", ".fixtures", f);

// An English browser: Finnish is still the default, the browser language is ignored.
test.use({ locale: "en-US" });

test("Finnish journey: localized UI, characters, prices and errors; switching language keeps the page", async ({ page, context, browser }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/fi$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "fi");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Lemmikkisi");
  await expect(page.getByText("Kuningas", { exact: true }).first()).toBeVisible();
  // The home page shows no print prices; they appear when ordering (checked below).
  await expect(page.getByText(/49,99|69,99/)).toHaveCount(0);

  // Rejections are explained in Finnish (from the API's reason code).
  await page.getByRole("link", { name: "Luo muotokuvani" }).first().click();
  await expect(page).toHaveURL(/\/fi\/create/);
  await page.getByTestId("photo-input").setInputFiles(fixture("blurry.jpg"));
  await expect(page.getByText(/Kuva näyttää hieman sumealta/)).toBeVisible();

  // Upload and pick a character; the switcher keeps the page and its query.
  await page.getByLabel("Lemmikin nimi (valinnainen)").fill("Max");
  await page.getByTestId("photo-input").setInputFiles(fixture("pet.jpg"));
  await expect(page.getByRole("heading", { name: "Valitse hahmo lemmikille Max" })).toBeVisible();
  await page.getByRole("button", { name: "English" }).click();
  await expect(page).toHaveURL(/\/en\/create\?pet=/);
  await expect(page.getByRole("heading", { name: "Choose a character for Max" })).toBeVisible();
  await page.getByRole("button", { name: "Suomi" }).click();
  await expect(page).toHaveURL(/\/fi\/create\?pet=/);

  await page.getByText("Viikinkisoturi", { exact: true }).click();
  await page.getByRole("button", { name: "Luo muotokuva: Viikinkisoturi" }).click();
  await expect(page.getByRole("heading", { name: "Max viikinkisoturina" })).toBeVisible({ timeout: 90_000 });
  await expect(page.getByRole("radiogroup", { name: "Kehyksen väri" })).toBeVisible();

  // Order form: localized delivery methods, EUR in Finnish format, field errors in Finnish.
  await page.getByRole("link", { name: /Tilaa tämä vedos/ }).first().click();
  await expect(page.getByRole("heading", { name: "Tilaa vedos" })).toBeVisible();
  await expect(page.getByText("Kotiinkuljetus", { exact: true })).toBeVisible();
  // A3 is preselected (69,99 €); picking A4 updates the total.
  await expect(page.getByRole("button", { name: /Jatka maksamaan · 69,99\s€/ })).toBeVisible();
  await page.getByText("A4 (21 × 29,7 cm)").click();
  await page.getByRole("button", { name: /Jatka maksamaan · 49,99\s€/ }).click();
  await expect(page.getByText("Anna nimesi")).toBeVisible();

  // An explicit choice is remembered: after picking English, un-prefixed links open in English.
  await page.getByRole("button", { name: "English" }).click();
  await expect(page).toHaveURL(/\/en\/order\//);
  const finnish = await browser.newContext({ locale: "fi-FI" });
  await finnish.addCookies((await context.cookies()).filter((c) => c.name === "NEXT_LOCALE"));
  const later = await finnish.newPage();
  await later.goto("/terms");
  await expect(later).toHaveURL(/\/en\/terms$/);
  await expect(later.getByRole("heading", { level: 1 })).toHaveText("Terms of sale");
  await finnish.close();
});
