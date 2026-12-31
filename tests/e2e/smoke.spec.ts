import { test, expect } from "@playwright/test";

test.describe("Public routes, visual layout & auth guards", () => {
  test("landing, login, register, and reset-password render cleanly with zero overflow or page errors", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    for (const viewport of [
      { width: 1280, height: 800 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(viewport);
      for (const path of ["/", "/login", "/register", "/reset-password"]) {
        const response = await page.goto(path, { waitUntil: "domcontentloaded" });
        expect(response?.status(), `HTTP status for ${path}`).toBeLessThan(400);
        await expect(page.locator("body")).toBeVisible();

        const hasHorizontalOverflow = await page.evaluate(
          () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
        );
        expect(hasHorizontalOverflow, `Horizontal overflow on ${path} at ${viewport.width}px`).toBe(false);
      }
    }

    expect(pageErrors).toEqual([]);
  });

  test("unauthenticated visits to protected routes redirect to /login", async ({ page }) => {
    for (const path of ["/dashboard", "/till", "/products", "/customers", "/admin"]) {
      await page.goto(path, { waitUntil: "domcontentloaded" });
      await expect(page).toHaveURL(/\/login/);
    }
  });
});

test.describe("Authenticated POS flow (requires E2E_EMAIL, E2E_PASSWORD, E2E_PIN)", () => {
  const email = process.env.E2E_EMAIL;
  const password = process.env.E2E_PASSWORD;
  const pin = process.env.E2E_PIN;

  test.skip(!email || !password, "Set E2E_EMAIL and E2E_PASSWORD to run authenticated E2E tests.");

  test("sign in and reach dashboard (and unlock till if E2E_PIN is set)", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel(/email/i).fill(email!);
    await page.getByLabel(/password/i).fill(password!);
    await page.getByRole("button", { name: /sign in|log in/i }).click();

    await expect(page).toHaveURL(/\/dashboard/);

    if (pin) {
      await page.goto("/till");
      const pinInput = page.getByLabel(/pin/i);
      if (await pinInput.isVisible()) {
        await pinInput.fill(pin);
        await page.getByRole("button", { name: /unlock|enter/i }).click();
      }
      await expect(page.getByPlaceholder(/search|scan/i)).toBeVisible();
    }
  });
});
