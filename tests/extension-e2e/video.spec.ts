import { expect } from "@playwright/test";
import { test, openEditor } from "./fixture";

test("video opens at the right timestamp without loading an embedded player", async ({ extension: { context, id, outside } }) => {
  const page = await openEditor(context, id);
  await page.getByRole("tab", { name: "Attachments 0", exact: true }).click();
  await page.getByLabel("YouTube or Vimeo URL").fill("https://youtu.be/M7lc1UVf-VE?t=83s");
  await page.getByRole("button", { name: "Insert video", exact: true }).click();
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  const card = page.locator(".preview-page .wb-video-player");
  await expect(card).toContainText("YouTube");
  await expect(card.locator("iframe")).toHaveCount(0);
  expect(outside).toEqual([]);
  const url = "https://www.youtube.com/watch?v=M7lc1UVf-VE&t=83s";
  await context.route("https://www.youtube.com/**", route => route.fulfill({ body: "Video" }));
  const [video] = await Promise.all([
    context.waitForEvent("page"),
    card.getByRole("link", { name: /Open video/ }).click(),
  ]);
  await expect(video).toHaveURL(url);
});
