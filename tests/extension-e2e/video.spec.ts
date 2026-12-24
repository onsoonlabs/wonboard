import { expect } from "@playwright/test";
import { test, openEditor } from "./fixture";

test("video opens at the right timestamp without loading an embedded player", async ({ extension: { context, id, allowed } }) => {
  const page = await openEditor(context, id);
  await page.getByRole("tab", { name: "Attachments 0", exact: true }).click();
  await page.getByLabel("YouTube or Vimeo URL").fill("https://youtu.be/M7lc1UVf-VE?t=83s");
  await page.getByRole("button", { name: "Insert video", exact: true }).click();
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  const card = page.locator(".preview-page .wb-video-player");
  await expect(card).toContainText("YouTube");
  await expect(card.locator("iframe")).toHaveCount(0);
  const url = "https://www.youtube.com/watch?v=M7lc1UVf-VE&t=83s";
  // 링크를 누른 뒤에 열리는 이 주소 하나만 허용한다. 그 전에 나간 요청은 실패로 남는다.
  allowed.push(url);
  await context.route(url, route => route.fulfill({ body: "Video" }));
  const [video] = await Promise.all([
    context.waitForEvent("page"),
    card.getByRole("link", { name: /Open video/ }).click(),
  ]);
  await expect(video).toHaveURL(url);
});
