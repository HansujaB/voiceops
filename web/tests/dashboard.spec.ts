import { test, expect } from "@playwright/test";
test.beforeEach(async ({ context }) => {
  expect((await context.request.post("/api/demo")).ok()).toBeTruthy();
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
test("review a PDF, reject delivery and reopen history", async ({ page }) => {
  await page.goto("/");
  await page.getByText("How did revenue change?").click();
  await page.getByText("Prepare email").click({ timeout: 65000 });
  await page.getByLabel("Recipient").fill("finance@example.com");
  await page.getByText("Review email").click();
  await expect(page.getByText("Approve and send")).toBeDisabled();
  const url = await page.getByText("VoiceOps-report.pdf").getAttribute("href");
  const pdf = await page.request.get(url!);
  expect(pdf.headers()["content-type"]).toContain("application/pdf");
  await page.getByText("Reject", { exact: true }).click();
  await expect(page.getByText("Rejected. No email was sent.")).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();
  await page.getByText("History", { exact: true }).click();
  await page.locator(".entry b").first().click();
  await expect(page.getByText("Open PDF")).toBeVisible();
  await page.getByText("Activity", { exact: true }).click();
  await expect(page.getByText("Email rejected")).toBeVisible();
});

test("a newcomer can understand the selected report", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Reporting period").selectOption("1");
  await page.getByText("Explain this dashboard").click();
  await expect(page.locator(".report")).toContainText("November 2026");
  await expect(page.locator(".report")).toContainText("$39,534.17");
  await expect(page.locator(".report")).toContainText("revenue minus expenses");
  await expect(page.getByText("Dashboard guide")).toBeVisible();
});
