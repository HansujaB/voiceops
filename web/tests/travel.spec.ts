import { test, expect } from "@playwright/test";
test("review a replacement, retain context and inspect the trace", async ({
  page: p,
}) => {
  await p.goto("/");
  await p.getByText("Open demo desk").click();
  await p.getByTitle("Mute replies").click();
  await p.getByRole("button", { name: "Speak", exact: true }).isEnabled();
  await expect(
    p.getByRole("button", { name: "Speak", exact: true }),
  ).toBeEnabled();
  await p.getByText("Find options under ₹5,000").click();
  await expect(
    p.getByText("Western Night Express", { exact: true }),
  ).toBeVisible({ timeout: 20000 });
  await p
    .getByLabel("Travel question")
    .fill("Overnight trains before 9 tomorrow");
  await p.getByLabel("Send", { exact: true }).click();
  await p.getByRole("button", { name: "Review", exact: true }).last().click();
  await p.getByText("Confirm simulation").click();
  await p.getByText("Review email").click();
  await expect(p.getByText(/No ticket was issued/)).toBeVisible();
  await p.getByText("Cancel", { exact: true }).click();
  await p.getByText("Diagnostics", { exact: true }).click();
  await expect(p.getByText("Call diagnostics")).toBeVisible();
  await p.reload();
  await expect(p.getByText("Review email")).toBeVisible();
  expect(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBeTruthy();
});
