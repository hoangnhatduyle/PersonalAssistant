import { expect, test } from "@playwright/test";
import { admin, createUserAndSignIn } from "./fixtures";

// Rows are seeded; nothing here calls a model.
test("the Activity tab lists what Arthur did and fits every width", async ({ page }, testInfo) => {
  const user = await createUserAndSignIn(page);
  const rows = Array.from({ length: 23 }, (_, index) => ({
    user_id: user.userId,
    kind: "change",
    summary: `Created task "Seeded task number ${index + 1} with a rather long title to wrap on a phone".`,
    created_at: new Date(Date.now() - (30 - index) * 60_000).toISOString(),
  }));
  const { error } = await admin.from("arthur_activity").insert([...rows, { user_id: user.userId, kind: "voice_fallback", summary: "My usual voice was unavailable, so I used the backup.", created_at: new Date(Date.now() - 40 * 60_000).toISOString() }]);
  expect(error).toBeNull();

  await page.goto("/arthur/access");
  await page.getByRole("navigation", { name: "Arthur sections" }).getByRole("link", { name: "Activity" }).click();
  await expect(page.getByText(/used my backup voice recently, sir/i)).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "Seeded task number 23 with" })).toBeVisible();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Seeded task number 1 with" })).toBeVisible();

  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/arthur/activity");
    await expect(page.getByRole("listitem").first()).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(0);
    await page.screenshot({ path: testInfo.outputPath(`activity-${width}.png`), fullPage: true });
  }
});
