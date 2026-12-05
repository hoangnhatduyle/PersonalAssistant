import { expect, test } from "@playwright/test";
import { createCourse } from "../supabase/tests/helpers";
import { admin, createUserAndSignIn } from "./fixtures";

const WIDTHS = [320, 375, 768, 1440];

test.describe("Library: About me", () => {
  test("write, hide, edit and delete an entry, and record a grade", async ({ page }, testInfo) => {
    const user = await createUserAndSignIn(page);
    const courseId = await createCourse(admin, user.userId, {
      name: "Design and Analysis of Algorithms",
      code: "CS 6000",
      term: "Fall 2026",
      // No meeting schedule: recording a grade must not require inventing one.
    });

    await page.goto("/library");
    await page.getByRole("navigation", { name: "Library sections" }).getByRole("link", { name: "About me" }).click();
    await expect(page).toHaveURL(/\/library\/about$/);
    await expect(page.getByText("Nothing here yet")).toBeVisible();

    await page.getByRole("button", { name: "Add", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Title").fill("Master's student, University of Cincinnati");
    await dialog.getByLabel("In your own words").fill("First semester back as a student.");
    await dialog.getByLabel("GPA (optional)").fill("3.7");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("heading", { name: "Master's student, University of Cincinnati" })).toBeVisible();
    await expect(page.getByText("GPA 3.70")).toBeVisible();
    await expect(page.getByRole("progressbar", { name: /Always sent to Arthur: [1-9][\d,]* of 4,000/ })).toBeVisible();

    // Hide it from the assistant.
    const toggle = page.getByRole("switch", { name: "Arthur can use this" });
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await expect(page.getByRole("progressbar", { name: /Always sent to Arthur: 0 of 4,000/ })).toBeVisible();
    await expect
      .poll(async () => (await admin.from("about_entries").select("use_in_assistant").eq("user_id", user.userId).single()).data?.use_in_assistant)
      .toBe(false);

    // Record how a class went, from the panel that links to it.
    await page.getByRole("link", { name: /Design and Analysis of Algorithms/ }).click();
    await expect(page).toHaveURL(new RegExp(`/courses/${courseId}$`));
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByLabel("Grade").selectOption("A-");
    await page.getByLabel("How it went").fill("Hard but worth it.");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Grade A-")).toBeVisible();

    await page.goto("/library/about");
    await expect(page.getByText("A-", { exact: true })).toBeVisible();

    // Every width: no sideways page scroll.
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      // A fresh load, so the screenshot never catches the side menu mid-resize.
      await page.reload();
      await expect(page.getByRole("heading", { name: "Master's student, University of Cincinnati" })).toBeVisible();
      await expect(page.getByRole("link", { name: "About me" })).toBeInViewport({ ratio: 1 });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(0);
      await page.screenshot({ path: testInfo.outputPath(`about-${width}.png`), fullPage: true });
    }

    await page.getByRole("button", { name: "Edit Master's student, University of Cincinnati" }).click();
    await page.getByRole("dialog").getByLabel("When").selectOption("past");
    await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
    await page.getByRole("navigation", { name: "About me views" }).getByRole("link", { name: "Past" }).click();
    await expect(page.getByRole("heading", { name: "Master's student, University of Cincinnati" })).toBeVisible();

    await page.getByRole("button", { name: "Delete Master's student, University of Cincinnati" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
    await expect(page.getByText("Nothing here yet")).toBeVisible();
  });
});
