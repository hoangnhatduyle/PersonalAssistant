import { expect, test, type Page } from "@playwright/test";
import { createCourse, createDeadline, createTask } from "../supabase/tests/helpers";
import { admin, createUserAndSignIn } from "./fixtures";

// Nothing paid runs here: every request to the assistant is answered by the test, and no call is ever started.
test.use({
  serviceWorkers: "block",
  permissions: ["microphone"],
  launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] },
});

const NARROW = [320, 390, 767];
const WIDE = [768, 1024, 1440];
const PAGES = ["/", "/courses", "/calendar", "/library", "/arthur/about", "/settings"];

async function mockAssistant(page: Page): Promise<string[]> {
  const asked: string[] = [];
  await page.route(/\/api\/voice(\?.*)?$/, async (route) => {
    asked.push(new URL(route.request().url()).search);
    await route.fulfill({ status: 201, json: { success: true, data: { sessionId: "s", state: "Responding", message: "Certainly, sir." }, error: null } });
  });
  await page.route(/\/api\/voice\/realtime\//, (route) => route.abort());
  return asked;
}

async function seed(page: Page) {
  const user = await createUserAndSignIn(page);
  const courseId = await createCourse(admin, user.userId, { name: "Algorithms", code: "CS 6000" });
  const deadlineId = await createDeadline(admin, user.userId, courseId, { title: "Algorithms homework" });
  for (let index = 0; index < 12; index++) await createTask(admin, user.userId, { title: `Task ${index}` });
  return { deadlineId };
}

const overflowOf = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

async function visit(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

test.describe("Arthur's bar (narrow screens)", () => {
  test.use({ viewport: { width: 390, height: 800 } });

  test("is on every page, knows the page, works from the keyboard and covers nothing", async ({ page }, testInfo) => {
    const { deadlineId } = await seed(page);
    const asked = await mockAssistant(page);
    const bar = page.locator("[data-arthur-bar]");
    const ask = page.getByRole("button", { name: "Ask Arthur", exact: true });

    // Keyboard: open, focus moves in, Escape closes and gives it back.
    await visit(page, `/courses/deadlines/${deadlineId}`);
    await ask.focus();
    await page.keyboard.press("Enter");
    const sheet = page.getByRole("dialog", { name: "Arthur" });
    await expect(sheet.getByText("Looking at this deadline with you")).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Close" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    await expect(ask).toBeFocused();

    // A suggestion is sent with the page it was asked from.
    await ask.click();
    await sheet.getByRole("button", { name: "How am I doing on this?" }).click();
    await expect(sheet.getByText("Certainly, sir.")).toBeVisible();
    expect(asked.at(-1)).toBe(`?page=deadline&id=${deadlineId}`);
    await sheet.getByRole("button", { name: "Close" }).click();

    // The bar's mic opens the sheet already listening, from that one tap.
    await page.getByRole("button", { name: "Speak to Arthur" }).click();
    await expect(sheet.getByText("Tap to stop")).toBeVisible();
    await sheet.getByRole("button", { name: "Close" }).click();

    // The calendar sends the week on screen.
    await visit(page, "/calendar");
    await ask.click();
    await sheet.getByRole("button", { name: "Any clashes this week?" }).click();
    await expect(sheet.getByText("Certainly, sir.")).toBeVisible();
    expect(asked.at(-1)).toMatch(/^\?page=calendar&week=\d{4}-\d{2}-\d{2}$/);

    for (const width of NARROW) {
      await page.setViewportSize({ width, height: 800 });
      for (const path of PAGES) {
        await visit(page, path);
        await expect(bar).toBeVisible();
        expect(await overflowOf(page), `horizontal overflow on ${path} at ${width}px`).toBeLessThanOrEqual(0);
        // At the very bottom of the page, its content still ends above the bar.
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        const covered = await page.evaluate(() => {
          const main = document.querySelector("main")!.getBoundingClientRect();
          const pill = document.querySelector("[data-arthur-bar] > div")!.getBoundingClientRect();
          return main.bottom - pill.top;
        });
        expect(covered, `bar covers the end of ${path} at ${width}px`).toBeLessThanOrEqual(0);
        await page.screenshot({ path: testInfo.outputPath(`bar${path.replaceAll("/", "-")}-${width}.png`) });
      }
      await visit(page, "/courses");
      await ask.click();
      await expect(sheet).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath(`sheet-${width}.png`), animations: "disabled" });
      await page.keyboard.press("Escape");
    }

    // Reduced motion: the sheet appears without sliding.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await ask.click();
    await expect(sheet).toHaveCSS("animation-name", "none");
    await page.keyboard.press("Escape");

    await page.goto("/driving");
    await expect(bar).toHaveCount(0);
  });
});

test.describe("Arthur in the left panel (desktop)", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("stays put while the page scrolls, opens inside the panel and stays open between pages", async ({ page }, testInfo) => {
    const { deadlineId } = await seed(page);
    const asked = await mockAssistant(page);
    const panel = page.getByRole("navigation", { name: "Main navigation" });
    const dock = panel.getByRole("region", { name: "Arthur" });
    const ask = dock.getByRole("button", { name: "Ask Arthur", exact: true });
    const box = dock.getByLabel("Text fallback for voice capture");

    await visit(page, "/");
    await expect(page.locator("[data-arthur-bar]")).toBeHidden();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await expect(dock).toBeInViewport({ ratio: 1 });
    await expect(panel.getByRole("link", { name: "Today" })).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: testInfo.outputPath("dock-closed-scrolled.png") });

    await ask.click();
    await expect(box).toBeFocused();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(dock).toBeInViewport({ ratio: 1 });

    // Follow a link in the menu: he stays, and now looks at the new page.
    await panel.getByRole("link", { name: "Calendar" }).click();
    await expect(dock.getByText("Looking at this week with you")).toBeVisible();
    await dock.getByRole("button", { name: "Any clashes this week?" }).click();
    await expect(dock.getByText("Certainly, sir.")).toBeVisible();
    expect(asked.at(-1)).toMatch(/^\?page=calendar&week=/);
    await page.screenshot({ path: testInfo.outputPath("dock-open.png"), animations: "disabled" });

    await box.focus();
    await page.keyboard.press("Escape");
    await expect(box).toHaveCount(0);
    await expect(ask).toBeFocused();

    await dock.getByRole("button", { name: "Speak to Arthur" }).click();
    await expect(dock.getByText("Tap the mic to stop")).toBeVisible();
    await dock.getByRole("button", { name: "Close" }).click();

    for (const width of WIDE) {
      await page.setViewportSize({ width, height: 650 });
      for (const path of PAGES) {
        await visit(page, path);
        expect(await overflowOf(page), `horizontal overflow on ${path} at ${width}px`).toBeLessThanOrEqual(0);
        await page.screenshot({ path: testInfo.outputPath(`panel${path.replaceAll("/", "-")}-${width}.png`) });
      }
      // On a short window the panel scrolls, so the box and Send can always be reached.
      await visit(page, `/courses/deadlines/${deadlineId}`);
      await ask.click();
      await box.fill("Hello");
      await dock.getByRole("button", { name: "Send" }).click();
      await expect(dock.getByText("Certainly, sir.")).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath(`dock-short-${width}.png`), animations: "disabled" });
      await dock.getByRole("button", { name: "Close" }).click();
    }
  });
});
