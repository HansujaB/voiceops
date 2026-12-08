import { test, expect } from "@playwright/test";
test("explore the ledger and export", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Category breakdown")).toBeVisible();
  await page.getByLabel("Reporting period").selectOption("1");
  await expect(page.getByText("Nov 2026 · USD", { exact: true })).toBeVisible();
  await page.getByText("What drove the revenue change?").click();
  await expect(page.getByText(/Revenue fell by/)).toContainText("Enterprise");
  await page.getByRole("textbox").fill("profit margin");
  await page.getByRole("textbox").press("Enter");
  await expect(page.getByText(/Profit margin was/)).toBeVisible();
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
