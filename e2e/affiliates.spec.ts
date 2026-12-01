import path from "node:path";
import { expect, test } from "@playwright/test";

const fixture = (f: string) => path.join(process.cwd(), "e2e", ".fixtures", f);

test("affiliate: admin adds a partner, a referred customer orders, the commission is tracked and paid", async ({ page, browser }) => {
  page.on("dialog", (d) => d.accept());

  // Admin adds a groomer and gets their link
  await page.goto("/admin/login");
  await page.getByLabel("Password").fill("e2e-admin-password-123");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("link", { name: "Affiliates" }).click();
  await page.getByLabel("Business name").fill("Ruff Ruff E2E");
  await page.getByLabel("Commission (%)").fill("20");
  await page.getByLabel("Link name (optional)").fill("ruffruff");
  await page.getByRole("button", { name: "Create partner" }).click();
  await expect(page.getByRole("heading", { name: "Ruff Ruff E2E" })).toBeVisible();
  const link = (await page.getByText(/\/\?ref=ruffruff-[a-z2-9]{5}$/).textContent())!.trim();
  const refPath = new URL(link).search; // ?ref=ruffruff-xxxxx

  // A customer arrives through the link, browses, and orders
  const customer = await browser.newContext();
  const c = await customer.newPage();
  await c.goto(`/en${refPath}`);
  await expect(c).toHaveURL(/\/en$/); // ?ref is removed once recorded
  expect((await customer.cookies()).find((k) => k.name === "pp_ref")?.httpOnly).toBe(true);
  await c.goto("/en/create");
  await c.getByTestId("photo-input").setInputFiles(fixture("pet.jpg"));
  await c.getByText("Royal King", { exact: true }).click();
  await c.getByRole("button", { name: "Create my Royal King portrait" }).click();
  await c.getByRole("link", { name: /Order this print/ }).first().click();
  await c.getByLabel("Full name").fill("Referred Customer");
  await c.getByLabel("Email").fill("referred@example.com");
  await c.getByLabel("Phone").fill("+358 40 765 4321");
  await c.getByLabel("Street address").fill("Kauppakatu 2");
  await c.getByLabel("Postal code").fill("40100");
  await c.getByRole("button", { name: /Continue to payment · €69\.99/ }).click();
  await c.getByRole("button", { name: "Pay now (test)" }).click();
  await expect(c.getByRole("heading", { name: "Thank you!" })).toBeVisible();
  const orderNumber = (await c.getByText(/^Order #\d+$/).textContent())!.replace("Order #", "");
  await customer.close();

  // The admin sees the attributed order and the 20% commission
  await page.reload();
  const row = page.getByRole("row").filter({ hasText: `#${orderNumber}` });
  await expect(row).toContainText("€14pending"); // 20% of €69.99, rounded to the cent (whole euros show without decimals)
  await expect(row).toContainText("pending");
  await expect(page.getByText("Clicks", { exact: true }).locator("..")).toContainText("1");

  // …and records paying the partner
  await row.getByRole("checkbox").check();
  await page.getByLabel("Payment note").fill("Bank transfer");
  await page.getByRole("button", { name: /Mark 1 paid/ }).click();
  await expect(row).toContainText("paid");
  await expect(page.getByText("Bank transfer")).toBeVisible();

  // The order page shows where it came from
  await row.getByRole("link", { name: `#${orderNumber}` }).click();
  await expect(page.getByText(/Referred by/)).toContainText("Ruff Ruff E2E");
});
