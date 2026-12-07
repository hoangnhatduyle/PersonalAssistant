import { expect, test } from "@playwright/test";
import { createCourse, createDeadline } from "../supabase/tests/helpers";
import { admin, createUserAndSignIn } from "./fixtures";

// Opens each report and looks; nothing is generated, so no paid call is made.
test("Today keeps Arthur's three reports inside his greeting, one open at a time", async ({ page }, testInfo) => {
  const user = await createUserAndSignIn(page);
  const courseId = await createCourse(admin, user.userId, { name: "Algorithms" });
  await createDeadline(admin, user.userId, courseId, { title: "Algorithms homework" });

  const greeting = page.locator("section.arthur-presence");
  const daily = greeting.getByRole("button", { name: /Daily Intelligence/ });
  const weekly = greeting.getByRole("button", { name: /Weekly Review/ });
  const mail = greeting.getByRole("button", { name: /Needs your attention/ });

  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    for (const tab of [daily, weekly, mail]) await expect(tab).toBeHidden();
    await greeting.getByRole("button", { name: /Arthur's reports/ }).click();
    for (const tab of [daily, weekly, mail]) await expect(tab).toHaveAttribute("aria-expanded", "false");
    await page.screenshot({ path: testInfo.outputPath(`today-${width}.png`) });

    await daily.click();
    await expect(greeting.getByRole("button", { name: "Ask Arthur for today's briefing" })).toBeVisible();
    await mail.click();
    await expect(greeting.getByRole("region", { name: "Daily Intelligence" })).toHaveCount(0);
    await expect(greeting.getByRole("button", { name: "Ask Arthur to check" })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`today-open-${width}.png`) });

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(0);
  }
});
