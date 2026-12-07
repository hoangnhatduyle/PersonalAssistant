import { expect, test } from "@playwright/test";
import { admin, createUserAndSignIn } from "./fixtures";

const WIDTHS = [320, 390, 768, 1440];

test.describe("Arthur tab: Access", () => {
  test("is reached from the menu, saves a choice, and fits every width", async ({ page }, testInfo) => {
    const user = await createUserAndSignIn(page);

    await page.goto("/");
    await page.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "Arthur" }).click();
    await expect(page).toHaveURL(/\/arthur\/about$/);
    await page.getByRole("navigation", { name: "Arthur sections" }).getByRole("link", { name: "Access" }).click();

    await expect(page.getByText(/^Employers, applications and posts: never shared/)).toBeVisible();
    await page.getByLabel("My schedule").selectOption("off");
    await expect
      .poll(async () => (await admin.from("user_preferences").select("arthur_access").eq("user_id", user.userId).single()).data?.arthur_access)
      .toEqual({ schedule: "off" });
    await page.reload();
    await expect(page.getByLabel("My schedule")).toHaveValue("off");

    // With the schedule off, the briefing is refused before any model is called.
    await page.goto("/");
    await page.getByRole("button", { name: /Arthur's reports/ }).click();
    await page.getByRole("button", { name: /Daily Intelligence/ }).click();
    await page.getByRole("button", { name: "Ask Arthur for today's briefing" }).click();
    await expect(page.getByText("You have not given me access to your schedule, sir.")).toBeVisible();

    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/arthur/access");
      await expect(page.getByLabel("My schedule")).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(0);
      await page.screenshot({ path: testInfo.outputPath(`access-${width}.png`), fullPage: true });
    }
  });
});
