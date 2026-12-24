import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const body = (page: Page) => page.getByRole("textbox", { name: "Document body" });
const notice = (page: Page) => page.getByRole("status").filter({ hasText: "Couldn’t import" });

async function paste(page: Page, html: string, text = "", bytes?: number[]) {
  await body(page).evaluate((element, { html, text, bytes }) => {
    const data = new DataTransfer();
    if (html) data.setData("text/html", html);
    if (text) data.setData("text/plain", text);
    if (bytes) data.items.add(new File([new Uint8Array(bytes)], "photo.png", { type: "image/png" }));
    const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: data });
    element.dispatchEvent(event);
  }, { html, text, bytes });
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await body(page).focus();
});

test("글은 남기고 사진 세 장을 알리며 원본을 요청하지 않는다", async ({ page }) => {
  const requests: string[] = [];
  await page.route("https://photos.invalid/**", route => {
    requests.push(route.request().url());
    return route.abort();
  });
  await paste(page, `<p>본문<img src="https://photos.invalid/a"><img src="https://photos.invalid/b">
    <picture><source srcset="https://photos.invalid/c"><img src="https://photos.invalid/d"></picture></p>`);
  await expect(body(page)).toContainText("본문");
  await expect(notice(page)).toContainText("3 images");
  await paste(page, "", "**다음 글**");
  await expect(body(page).locator("strong")).toHaveText("다음 글");
  await expect(notice(page)).toHaveCount(0);
  expect(requests).toEqual([]);
});

test("사진만 붙여도 한 장을 알리고 작은 추적 이미지는 제외한다", async ({ page }) => {
  await paste(page, '<img src="data:,"><img width="1" height="1"><img style="width:32px;height:32px">');
  await expect(notice(page)).toContainText("1 image. Save it");
  await expect(notice(page)).toContainText("“Image”");
  await paste(page, "<p>계속<img width='1' height='1'></p>");
  await expect(notice(page)).toHaveCount(0);
});

test("다른 초안의 사진 표식은 안에 img가 있어도 한 번만 센다", async ({ page }) => {
  await paste(page, '<figure data-wonboard-media="other"><figcaption>설명</figcaption></figure>');
  await expect(notice(page)).toContainText("1 image.");
  await paste(page, '<figure data-wonboard-media="other"><img></figure><img>');
  await expect(notice(page)).toContainText("2 images");
});

test("HTML과 함께 넣은 파일과 이 초안에서 복사한 사진은 빠지지 않는다", async ({ page }) => {
  const bytes = [...await page.screenshot({ clip: { x: 0, y: 0, width: 80, height: 80 } })];
  await paste(page, "<img>", "", bytes);
  const media = page.locator(".wb-media");
  await expect(media).toHaveCount(1);
  await expect(notice(page)).toHaveCount(0);
  const id = await media.getAttribute("data-media-id");
  await expect(body(page)).toBeEditable();
  await body(page).press("End");
  await paste(page, `<figure data-wonboard-media="${id}"><figcaption></figcaption></figure>`);
  await expect(media).toHaveCount(2);
  await expect(notice(page)).toHaveCount(0);
});

test("파일과 함께 붙인 HTML 속 이 초안의 사진은 들어오지 않으므로 빠졌다고 알린다", async ({ page }) => {
  const bytes = [...await page.screenshot({ clip: { x: 0, y: 0, width: 80, height: 80 } })];
  await paste(page, "<img>", "", bytes);
  const media = page.locator(".wb-media");
  await expect(media).toHaveCount(1);
  const id = await media.getAttribute("data-media-id");
  await expect(body(page)).toBeEditable();
  await body(page).press("End");
  await paste(page, `<figure data-wonboard-media="${id}"><img></figure><img>`, "", bytes);
  await expect(media).toHaveCount(2);
  await expect(notice(page)).toContainText("1 image.");
});

test("코드 블록에는 글자만 붙인다", async ({ page }) => {
  await page.locator(".writing-block").first().selectOption("codeBlock");
  await paste(page, "<p>코드<img></p>", "코드");
  await expect(body(page).locator("pre")).toHaveText("코드");
  await expect(notice(page)).toHaveCount(0);
});

test("목록 시작 번호 한도를 넘어 거부된 글에는 알리지 않는다", async ({ page }) => {
  await paste(page, '<p>한도 초과<img></p><ol start="100001"><li>항목</li></ol><p>끝</p>');
  await expect(body(page)).not.toContainText("한도 초과");
  await expect(notice(page)).toHaveCount(0);
});

test("오른쪽 클릭 메뉴로 붙여도 빠진 사진을 알린다", async ({ page }) => {
  await page.evaluate(() => {
    const html = new Blob(["<p>메뉴 글<img><img></p>"], { type: "text/html" });
    navigator.clipboard.read = async () => [new ClipboardItem({ "text/html": html })];
  });
  await body(page).click({ button: "right" });
  await page.locator(".edit-menu").getByRole("menuitem", { name: "Paste", exact: true }).click();
  await expect(body(page)).toContainText("메뉴 글");
  await expect(notice(page)).toContainText("2 images");
});
