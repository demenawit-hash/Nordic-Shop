import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const fixture = (f: string) => path.join(process.cwd(), "e2e", ".fixtures", f);

async function portraitOrderPage(page: Page) {
  await page.goto("/en/create");
  await page.getByTestId("photo-input").setInputFiles(fixture("pet.jpg"));
  await page.locator("fieldset").getByText("Royal King", { exact: true }).click();
  await page.getByRole("button", { name: "Create my Royal King portrait" }).click();
  await page.getByRole("link", { name: /Order this print/ }).first().click();
  await expect(page.getByRole("heading", { name: "Order your print" })).toBeVisible();
}

async function fillCustomer(page: Page) {
  await page.getByLabel("Full name").fill("Aino Lahjansaaja");
  await page.getByLabel("Email").fill("aino@example.com");
  await page.getByLabel("Phone").fill("+358 40 111 2222");
  await page.getByLabel("Street address").fill("Kauppakatu 3");
  await page.getByLabel("Postal code").fill("40100");
}

test("gift card: buy an A4 card, redeem it on an A3 order paying the difference, and it can't be used twice", async ({ page, browser }) => {
  // Buy
  await page.goto("/en");
  await expect(page.locator('a[href="/en/gift-card"]').first()).toBeAttached();
  await page.goto("/en/gift-card");
  await page.locator('label:has(input[value="PRINT-A4"])').click();
  await page.getByLabel("Recipient's name").fill("Aino");
  await page.getByLabel("Personal message (optional)").fill("Merry Christmas!");
  await page.getByText("To me as a printable PDF").click();
  await page.getByLabel("Your name").fill("Matti Buyer");
  await page.getByLabel("Your email").fill("matti@example.com");
  await page.getByRole("button", { name: /Continue to payment · €49\.99/ }).click();
  await expect(page.getByText("Test mode · no real payment")).toBeVisible();
  await page.getByRole("button", { name: "Pay now (test)" }).click();
  await expect(page.getByRole("heading", { name: "Thank you! Your gift card is on its way" })).toBeVisible();
  await expect(page.getByText("matti@example.com")).toBeVisible();

  // The code is only in the email; support staff see it in admin.
  const admin = await browser.newContext();
  const a = await admin.newPage();
  await a.goto("/admin/login");
  await a.getByLabel("Password").fill("e2e-admin-password-123");
  await a.getByRole("button", { name: "Sign in" }).click();
  await a.getByRole("link", { name: "Gift cards" }).click();
  const code = (await a.getByText(/^NORD-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/).first().textContent())!.trim();

  // Redeem on an A3 order: the A4 card covers its own size, the customer pays the €20 difference.
  await portraitOrderPage(page);
  await page.getByLabel("Gift card", { exact: true }).fill(code.toLowerCase());
  await page.getByLabel("Gift card", { exact: true }).press("Enter");
  await expect(page.getByText(`Gift card ${code} applied`)).toBeVisible();
  await page.locator('label:has(input[value="PRINT-A3"])').click();
  await fillCustomer(page);
  await page.getByRole("checkbox", { name: /Is this a gift/ }).check();
  await page.getByLabel("Message for the gift card (optional)").fill("For you, Aino");
  await expect(page.getByRole("definition").filter({ hasText: "−€49.99" })).toBeVisible();
  await page.getByRole("button", { name: /Continue to payment · €20$/ }).click();
  await page.getByRole("button", { name: "Pay now (test)" }).click();
  await expect(page.getByRole("heading", { name: "Thank you!" })).toBeVisible();

  // Admin sees the card as used.
  await a.reload();
  await expect(a.getByRole("row").filter({ hasText: code })).toContainText("used");

  // A second use is refused by the server.
  await portraitOrderPage(page);
  await page.getByLabel("Gift card", { exact: true }).fill(code);
  await page.getByLabel("Gift card", { exact: true }).press("Enter");
  await expect(page.getByText("This gift card has already been used.")).toBeVisible();
  await admin.close();
});
