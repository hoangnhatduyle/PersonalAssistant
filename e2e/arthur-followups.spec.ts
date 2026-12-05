import { expect, test } from "@playwright/test";
import { admin, createUserAndSignIn } from "./fixtures";

// Rows are seeded; nothing here calls a model or starts a call.
const dayKey = (offsetDays: number) => {
  const date = new Date(Date.now() + offsetDays * 86_400_000);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

async function noOverflow(page: import("@playwright/test").Page, label: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `horizontal overflow ${label}`).toBeLessThanOrEqual(0);
}

test("the Follow-ups tab lists what he will ask, dismisses it, and fits every width", async ({ page }, testInfo) => {
  const user = await createUserAndSignIn(page);
  const { error } = await admin.from("about_followups").insert([
    { user_id: user.userId, question: "How did the interview with the very long named research laboratory go?", ask_after: dayKey(2) },
    { user_id: user.userId, question: "Any news on the scholarship?", ask_after: dayKey(5) },
  ]);
  expect(error).toBeNull();

  await page.goto("/arthur/access");
  await page.getByRole("navigation", { name: "Arthur sections" }).getByRole("link", { name: "Follow-ups" }).click();
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.getByText("Any news on the scholarship?")).toBeVisible();
    await noOverflow(page, `at ${width}px`);
    await page.screenshot({ path: testInfo.outputPath(`followups-${width}.png`), fullPage: true });
  }
  await page.getByRole("button", { name: "Dismiss: Any news on the scholarship?" }).click();
  await expect(page.getByRole("heading", { name: "Earlier" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Dismiss:/ })).toHaveCount(1);
});

test("the bell counts what Arthur noticed, on every page, until cleared", async ({ page }, testInfo) => {
  const user = await createUserAndSignIn(page);
  const course = await admin.from("courses").insert({ user_id: user.userId, name: "Algorithms" }).select("id").single();
  await admin.from("deadlines").insert({ user_id: user.userId, course_id: course.data!.id, title: "Problem set four with a long enough title to wrap", due_at: new Date(Date.now() - 86_400_000).toISOString() });
  const appointment = { user_id: user.userId, date: dayKey(1), category: "Personal", duration_minutes: 60, event_status: "planned" };
  const { error } = await admin.from("appointments").insert([
    { ...appointment, title: "Dentist", time: "10:00" },
    { ...appointment, title: "Study group", time: "10:30" },
  ]);
  expect(error).toBeNull();

  const bell = page.getByRole("button", { name: /^Notifications/ });
  const list = page.getByRole("dialog", { name: "Notifications" });
  for (const path of ["/", "/courses", "/board", "/calendar"]) {
    await page.goto(path);
    await expect(bell).toHaveAccessibleName("Notifications, 2 new");
  }

  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [path, name] of [["/", "today"], ["/board", "board"]]) {
      await page.goto(path);
      await expect(bell).toHaveAccessibleName("Notifications, 2 new");
      await page.screenshot({ path: testInfo.outputPath(`${name}-${width}.png`) });
      await bell.click();
      await expect(list.getByRole("link", { name: /Problem set four/ })).toBeVisible();
      const box = (await list.boundingBox())!;
      expect(box.x, `list off screen at ${width}px`).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      await noOverflow(page, `on ${name} at ${width}px`);
      await page.screenshot({ path: testInfo.outputPath(`${name}-open-${width}.png`) });
    }
  }

  // The board's backdrop starts below the section tabs instead of covering them.
  await page.goto("/board");
  const tabs = (await page.getByRole("tablist", { name: "Workload section" }).boundingBox())!;
  const backdrop = (await page.locator(".board-atmosphere").boundingBox())!;
  expect(backdrop.y).toBeGreaterThanOrEqual(tabs.y + tabs.height - 0.5);
  await bell.click();

  await list.getByRole("link", { name: /Dentist/ }).click();
  await expect(page).toHaveURL(/\/calendar$/);
  await expect(list).toHaveCount(0);
  await bell.click();
  await list.getByRole("button", { name: "Clear all" }).click();
  await expect(list).toContainText("Nothing needs you, sir.");
  await page.reload();
  await expect(bell).toHaveAccessibleName("Notifications");
});
