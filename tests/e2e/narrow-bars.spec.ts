import { test } from "./fixtures";
import { checkNarrowBars } from "../helpers/narrow-bars";

test("editor bars fit narrow screens without wrapping button labels", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 860 });
  await page.goto("/");
  await checkNarrowBars(page);
});
