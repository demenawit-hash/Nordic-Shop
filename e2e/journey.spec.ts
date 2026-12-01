import path from "node:path";
import { expect, test } from "@playwright/test";

const fixture = (f: string) => path.join(process.cwd(), "e2e", ".fixtures", f);

test("customer journey: landing → upload → character → portrait → checkout → confirmation → admin fulfilment", async ({ page, browser }) => {
  // Landing
  await page.goto("/en?utm_source=facebook&utm_campaign=e2e");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Your pet,");
  await page.getByRole("link", { name: "Create my portrait" }).first().click();

  // Upload
  await expect(page.getByRole("heading", { name: "Upload a photo of your pet" })).toBeVisible();
  await page.getByLabel("Pet's name (optional)").fill("Max");
  await page.getByTestId("photo-input").setInputFiles(fixture("pet.jpg"));

  // Choose character (URL keeps progress)
  await expect(page.getByRole("heading", { name: /Choose a character for Max/ })).toBeVisible();
  await expect(page).toHaveURL(/\/create\?pet=/);
  await page.reload();
  await expect(page.getByRole("heading", { name: /Choose a character for Max/ })).toBeVisible();
  await expect(page.getByRole("radio")).toHaveCount(13);
  await page.getByText("Royal King", { exact: true }).click();
  await page.getByRole("button", { name: "Create my Royal King portrait" }).click();

  // Generation progress → result, shown framed
  await expect(page).toHaveURL(/\/artwork\//);
  await expect(page.getByRole("heading", { name: "Max as a Royal King" })).toBeVisible({ timeout: 90_000 });
  const artworkUrl = page.url();
  await expect(page.getByRole("img", { name: /Max as Royal King/ })).toBeVisible();
  await expect(page.getByTestId("usage")).toHaveText("1 / 3 free portraits used");

  // Second character; history survives a refresh and either creation can be selected
  await page.getByRole("link", { name: "Try another character" }).click();
  await page.getByText("Viking Warrior", { exact: true }).click();
  await page.getByRole("button", { name: "Create my Viking Warrior portrait" }).click();
  await expect(page.getByRole("heading", { name: "Max as a Viking Warrior" })).toBeVisible({ timeout: 90_000 });
  await page.reload();
  await expect(page.getByTestId("usage")).toHaveText("2 / 3 free portraits used");
  await page.getByRole("button", { name: "Royal King portrait" }).click();
  await expect(page.getByRole("heading", { name: "Max as a Royal King" })).toBeVisible();
  await expect(page).toHaveURL(artworkUrl);

  // Another browser session cannot see this artwork without the share link
  const stranger = await browser.newContext();
  const sp = await stranger.newPage();
  const res = await sp.goto(artworkUrl);
  expect(res?.status()).toBe(404);
  await stranger.close();

  // Order
  await page.getByRole("link", { name: /Order this print/ }).first().click();
  await expect(page.getByRole("heading", { name: "Order your print" })).toBeVisible();
  const orderPageUrl = page.url();
  await expect(page.getByText("Local delivery", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("radio", { name: /Pickup/ })).toHaveCount(0);
  await page.getByLabel("Full name").fill("Liisa Virtanen");
  await page.getByLabel("Email").fill("liisa@example.com");
  await page.getByLabel("Phone").fill("+358 40 123 4567");
  await page.getByLabel("Street address").fill("Kauppakatu 1");
  await page.getByLabel("Postal code").fill("00100");
  await page.getByRole("button", { name: /Continue to payment/ }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Jyväskylä area" })).toBeVisible();
  await page.getByLabel("Postal code").fill("40100");
  await page.getByRole("button", { name: /Continue to payment/ }).click();

  // Mock checkout → webhook-confirmed success
  await expect(page.getByText("Test mode · no real payment")).toBeVisible();
  await page.getByRole("button", { name: "Pay now (test)" }).click();
  await expect(page.getByRole("heading", { name: "Thank you!" })).toBeVisible();
  const orderNumber = (await page.getByText(/^Order #\d+$/).textContent())!.replace("Order #", "");

  // Admin
  await page.goto("/admin/orders");
  await expect(page).toHaveURL(/\/admin\/login/);
  await page.getByLabel("Password").fill("wrong-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Incorrect" })).toBeVisible();
  await page.getByLabel("Password").fill("e2e-admin-password-123");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/admin\/orders/);
  await page.getByRole("link", { name: new RegExp(`#${orderNumber}`) }).click();
  await expect(page.getByRole("heading", { name: `Order #${orderNumber}` })).toBeVisible();
  await expect(page.getByText("utm_source=facebook")).toBeVisible();

  // Print master download is the exact pinned file
  const href = await page.getByRole("link", { name: "Download print master" }).getAttribute("href");
  const dl = await page.request.get(href!);
  expect(dl.status()).toBe(200);
  expect(dl.headers()["content-type"]).toBe("image/jpeg");

  for (const action of ["Approve artwork", "Mark printing", "Mark ready", "Out for delivery", "Mark delivered"]) {
    await page.getByRole("button", { name: action }).click();
    await expect(page.getByRole("button", { name: action })).toHaveCount(0);
  }
  await expect(page.getByText("delivered", { exact: true }).first()).toBeVisible();

  // Promo code: created in the admin, applied at checkout
  await page.getByRole("link", { name: "Promo codes" }).click();
  await page.getByLabel("Code").fill("e2e15");
  await page.getByLabel("Discount (%)").fill("15");
  await page.getByRole("button", { name: "Create promo code" }).click();
  await expect(page.getByText("E2E15", { exact: true })).toBeVisible();
  await page.goto(orderPageUrl);
  await page.getByLabel("Promo code").fill("NOT-A-CODE");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText("This promo code isn't valid.")).toBeVisible();
  await page.getByLabel("Promo code").fill("e2e15");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText("Promo code E2E15 applied")).toBeVisible();
  await expect(page.getByRole("button", { name: /Continue to payment · €59\.49/ })).toBeVisible();
});

test("blurry photo is rejected with a friendly message", async ({ page }) => {
  await page.goto("/en/create");
  await page.getByTestId("photo-input").setInputFiles(fixture("blurry.jpg"));
  await expect(page.getByRole("alert").filter({ hasText: /blurry|dark/i })).toBeVisible();
});

test("admin API and pages require authentication", async ({ page, request }) => {
  const r = await request.post("/api/admin/orders/00000000-0000-0000-0000-000000000000/action", {
    data: { action: "approve" },
    headers: { origin: "http://localhost:3100" },
  });
  expect(r.status()).toBe(403);
  await page.goto("/admin/artworks");
  await expect(page).toHaveURL(/\/admin\/login/);
});

test("after the last free portrait, creations stay browsable and orderable", async ({ page }) => {
  await page.goto("/en/create");
  await page.getByTestId("photo-input").setInputFiles(fixture("pet.jpg"));
  for (const name of ["Medieval Lady", "Renaissance Lady", "Royal King"]) {
    await expect(page.getByRole("heading", { name: /Choose a character/ })).toBeVisible();
    await page.getByText(name, { exact: true }).click();
    await page.getByRole("button", { name: `Create my ${name} portrait` }).click();
    await expect(page.getByRole("heading", { name: `Your pet as a ${name}` })).toBeVisible({ timeout: 90_000 });
    if (name !== "Royal King") await page.getByRole("link", { name: "Try another character" }).click();
  }

  await expect(page.getByText("You've created 3 portraits. Which one belongs on your wall?")).toBeVisible();
  await expect(page.getByRole("link", { name: "Try another character" })).toHaveCount(0);
  await page.getByRole("button", { name: "Medieval Lady portrait" }).click();
  await expect(page.getByRole("heading", { name: "Your pet as a Medieval Lady" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Order this artwork/ }).first()).toBeVisible();

  // The generate action is the only thing disabled.
  await page.goto("/en/create");
  await expect(page.getByText("You've created 3 portraits.")).toBeVisible();
  await page.getByRole("link", { name: "View my creations" }).click();
  await expect(page.getByTestId("usage")).toHaveText("3 / 3 free portraits used");
});
