import { test, expect } from "@playwright/test";
test.beforeEach(async ({ request }) => {
  await request.post("/api/demo");
});
test("explore the ledger and export", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Category breakdown")).toBeVisible();
  await page.getByLabel("Reporting period").selectOption("1");
  await expect(page.getByText("Nov 2026 · USD", { exact: true })).toBeVisible();
  await page.getByText("What drove the revenue change?").click();
  await page.getByText("View ledger evidence").click({ timeout: 65000 });
  await expect(page.locator("details")).toContainText(
    "Revenue fell by $26,365.49",
  );
  await expect(page.locator("details")).toContainText("Enterprise");
  await expect(page.getByLabel("Agent activity")).toContainText("Reporting");
  await page.getByRole("textbox").fill("profit margin");
  await page.getByRole("textbox").press("Enter");
  await expect(page.locator("details")).toContainText("Profit margin was", {
    timeout: 65000,
  });
  const download = page.waitForEvent("download");
  await page.getByText("Export CSV").click();
  expect((await download).suggestedFilename()).toBe("voiceops.csv");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
});
test("recover from an unavailable ledger", async ({ page }) => {
  await page.route("**/api/overview*", (r) => r.fulfill({ status: 503 }), {
    times: 1,
  });
  await page.goto("/");
  await page.getByText("Retry").click();
  await expect(page.getByText("Category breakdown")).toBeVisible();
});
