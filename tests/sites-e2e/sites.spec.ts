import { test, expect } from "@playwright/test";
import { syntheticPng } from "../helpers/sites-runtime";
import { createServer, type Server } from "node:http";

test.beforeEach(async ({ request }) => {
  expect((await request.post("/__sites-test/reset")).status()).toBe(204);
});

test("a missing export module fails before any photo is published", async ({ page, context }) => {
  await context.setExtraHTTPHeaders({ "X-Wonboard-Test-User": "owner-fixture" });
  await page.route("**/apps/client/src/htmlExport.tsx*", route => route.abort());
  const publicWrites: string[] = [];
  page.on("request", request => {
    if (request.method() !== "GET" && /\/(publish|variant)(?:\?|$)/.test(request.url())) publicWrites.push(request.url());
  });
  await page.goto("/");
  await page.getByRole("checkbox", { name: "I understand where my data is stored", exact: false }).check();
  await page.getByRole("button", { name: "Open my writing space" }).click();
  await page.getByRole("textbox", { name: "Add title" }).fill("Private photo fixture");
  await page.getByRole("textbox", { name: "Document body" }).fill("This stays private.");
  await page.getByRole("tab", { name: "Attachments 0", exact: true }).click();
  await page.locator('.attachments-panel input[type="file"]').setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: syntheticPng });
  await expect(page.locator(".tiptap .wb-media img")).toHaveCount(1);
  await expect(page.getByText("Saved to my Site", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Share", exact: true });
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Publish photos and prepare HTML" }).click();
  await expect(dialog.getByRole("status")).toContainText("No new photos were published by this attempt.");
  expect(publicWrites).toEqual([]);
  await expect(dialog.getByRole("textbox", { name: "HTML for your community" })).toHaveCount(0);
});

test("sign-in and owner checks use the platform flow, not a claim button", async ({ page, context }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Sign in with ChatGPT" })).toHaveAttribute("href", "/signin-with-chatgpt?return_to=%2F");
  await expect(page.getByRole("textbox", { name: "Document body" })).toHaveCount(0);
  await context.setExtraHTTPHeaders({ "X-Wonboard-Test-User": "another-account" });
  await page.reload();
  await expect(page.getByText("This writing space belongs to another account.", { exact: false })).toBeVisible();
});

test("the first sign-in on an unowned Site becomes its owner and a later account is refused", async ({ page, context, request }) => {
  expect((await request.post("/__sites-test/unowned")).status()).toBe(204);
  await page.goto("/");
  await expect(page.getByText("This Site has no owner yet.", { exact: false })).toBeVisible();
  await page.getByRole("combobox", { name: "Interface language" }).selectOption("ko");
  await expect(page.getByText("이 사이트에는 아직 소유자가 없어요.", { exact: false })).toBeVisible();
  await expect(page.getByRole("link", { name: "ChatGPT로 로그인" })).toHaveAttribute("href", "/signin-with-chatgpt?return_to=%2F");
  // Signing in is the whole step: no connection ID to copy and no return to the ChatGPT conversation.
  await context.setExtraHTTPHeaders({ "X-Wonboard-Test-User": "first-account" });
  await page.reload();
  await expect(page.getByText("Test Author, 시작 전에 확인해주세요.")).toBeVisible();
  await expect(page.getByText("계정 연결 정보", { exact: true })).toHaveCount(0);
  const start = page.getByRole("button", { name: "내 글쓰기 공간 열기" });
  await expect(start).toBeDisabled();
  await page.getByRole("checkbox").check();
  await start.click();
  await expect(page.locator(".tiptap")).toHaveCount(1);

  await context.setExtraHTTPHeaders({ "X-Wonboard-Test-User": "second-account" });
  await page.reload();
  await expect(page.getByText("다른 계정의 글쓰기 공간입니다.", { exact: false })).toBeVisible();
  await expect(page.locator(".tiptap")).toHaveCount(0);
  expect((await request.get("/api/documents", { headers: { "X-Wonboard-Test-User": "second-account" } })).status()).toBe(403);
  // The refused account can still read its own connection ID, which the installer needs to correct the owner.
  await page.getByText("계정 연결 정보", { exact: true }).click();
  await page.getByRole("button", { name: "연결 정보 확인", exact: true }).click();
  await expect(page.getByLabel("사이트 계정 연결 ID")).toHaveText("second-account");
  await page.setViewportSize({ width: 390, height: 844 });
  const bounds = await page.getByLabel("사이트 계정 연결 ID").boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
  expect(await (await request.get("/api/sites/session", { headers: { "X-Wonboard-Test-User": "first-account" } })).json())
    .toMatchObject({ owner: true, setupRequired: false });
});

test("a sign-in that delivers no account ID records no owner and says the account could not be checked", async ({ page, request }) => {
  expect((await request.post("/__sites-test/unowned")).status()).toBe(204);
  const writes: string[] = [];
  page.on("request", sent => { if (!["GET", "HEAD"].includes(sent.method())) writes.push(sent.url()); });
  // The platform sends the visitor back to the Site, but no user ID reaches the server.
  await page.route("**/signin-with-chatgpt?*", route => route.fulfill({ contentType: "text/html", body: "<script>location.replace('/')</script>" }));
  await page.goto("/");
  await expect(page.getByText("Could not check this account.", { exact: false })).toHaveCount(0);
  await page.getByRole("link", { name: "Sign in with ChatGPT" }).click();
  await expect(page.getByText("Could not check this account.", { exact: false })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in with ChatGPT" })).toBeVisible();
  expect(writes).toEqual([]);
  expect(await (await request.get("/api/sites/session")).json()).toMatchObject({ authenticated: false, configured: false, owner: false });
});

test("owner setup, private save, photo export, anonymous embed, rename, withdrawal and restore", async ({ page, context, browser }, testInfo) => {
  const errors: string[] = [];
  const consoleMessages: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (["error", "warning"].includes(message.type())) consoleMessages.push(message.text()); });
  await context.setExtraHTTPHeaders({ "X-Wonboard-Test-User": "owner-fixture" });
  await page.goto("/");
  await expect(page).toHaveURL("http://127.0.0.1:5174/");
  await expect(page).toHaveTitle("Wonboard");
  const start = page.getByRole("button", { name: "Open my writing space" });
  await expect(start).toBeDisabled();
  await page.getByRole("checkbox", { name: "I understand where my data is stored", exact: false }).check();
  await start.click();
  await page.getByRole("textbox", { name: "Add title" }).fill("My illustrated guide");
  const body = page.getByRole("textbox", { name: "Document body" });
  await body.fill("First line.\n둘째 줄 한글.");
  await expect(page.getByText("Saved to my Site", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Attachments 0", exact: true }).click();
  await page.locator('.attachments-panel input[type="file"]').setInputFiles({ name: "capture.png", mimeType: "image/png", buffer: syntheticPng });
  await expect(page.locator(".tiptap .wb-media img")).toHaveCount(1);
  await expect(page.getByText("Saved to my Site", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Add title" })).toHaveValue("My illustrated guide");
  await expect(page.locator(".tiptap .wb-media img")).toHaveCount(1);
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Share", exact: true });
  await expect(dialog.getByRole("button", { name: "Publish photos and prepare HTML" })).toBeDisabled();
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Publish photos and prepare HTML" }).click();
  const source = dialog.getByRole("textbox", { name: "HTML for your community" });
  await expect(source).toBeVisible();
  const html = await source.inputValue();
  const mediaUrl = /src="([^"]+\/media\/[^"]+)"/.exec(html)![1];
  expect(html).not.toContain("blob:");
  const anonymous = await browser.newContext();
  let community: Server | undefined;
  try {
    const imageResponse = await anonymous.request.get(mediaUrl);
    expect(imageResponse.status()).toBe(200);
    expect(imageResponse.headers()["content-type"]).toBe("image/png");
    expect(imageResponse.headers()["cache-control"]).toBe("private, max-age=86400");
    expect((await anonymous.request.get("http://127.0.0.1:5174/api/documents")).status()).toBe(401);
    const external = await anonymous.newPage();
    external.on("console", message => { if (["error", "warning"].includes(message.type())) consoleMessages.push(`External: ${message.text()}`); });
    external.on("requestfailed", request => consoleMessages.push(`External request: ${request.url()} ${request.failure()?.errorText}`));
    // Serve real HTTP on another loopback port. A Playwright-fulfilled page lacks
    // the network address-space information Chrome requires for loopback access.
    community = createServer((_request, response) => {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end(`<!doctype html><html><meta charset="utf-8"><title>Community test</title><body>${html}</body></html>`);
    });
    await new Promise<void>(resolve => community!.listen(0, "127.0.0.1", resolve));
    const address = community.address();
    if (!address || typeof address === "string") throw new Error("Test server failed to bind");
    const externalOrigin = `http://127.0.0.1:${address.port}`;
    expect(externalOrigin).not.toBe(new URL(mediaUrl).origin);
    await external.goto(`${externalOrigin}/community-fixture`);
    await expect(external.getByText("둘째 줄 한글.", { exact: false })).toBeVisible();
    await expect.poll(() => external.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    if (testInfo.project.name === "chromium") await page.screenshot({ path: testInfo.outputPath("wonboard-sites-export.png"), fullPage: false });
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await page.getByRole("textbox", { name: "Add title" }).fill("Renamed guide");
    await expect(page.getByText("Saved to my Site", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Share", exact: true }).click();
    await dialog.getByRole("checkbox").check();
    await dialog.getByRole("button", { name: "Publish photos and prepare HTML" }).click();
    await expect(source).toBeVisible();
    expect(await source.inputValue()).toContain(mediaUrl);
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await page.locator(".writing-library").getByRole("button", { name: "File library", exact: true }).click();
    const library = page.getByRole("dialog", { name: "File library", exact: true });
    await library.getByRole("button", { name: "Distributed copies", exact: true }).click();
    await library.getByRole("button", { name: "Revoke link", exact: true }).click();
    await expect(library.getByText("Revoked or expired", { exact: true })).toBeVisible();
    expect((await anonymous.request.get(mediaUrl)).status()).toBe(404);
    await library.getByRole("button", { name: "Close", exact: true }).click();
    await page.getByRole("button", { name: "Share", exact: true }).click();
    await dialog.getByRole("checkbox").check();
    await dialog.getByRole("button", { name: "Publish photos and prepare HTML" }).click();
    await expect(source).toBeVisible();
    expect(await source.inputValue()).toContain(mediaUrl);
    expect((await anonymous.request.get(mediaUrl)).status()).toBe(200);
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await page.getByRole("combobox", { name: "Interface language" }).selectOption("ko");
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileExport = page.getByRole("button", { name: "공유하기", exact: true });
    const exportBounds = await mobileExport.boundingBox();
    const toolbarBounds = await page.locator(".topbar").boundingBox();
    expect(exportBounds!.x + exportBounds!.width).toBeLessThanOrEqual(390);
    expect(exportBounds!.y + exportBounds!.height).toBeLessThanOrEqual(toolbarBounds!.y + toolbarBounds!.height);
    await mobileExport.click();
    await expect(page.getByRole("dialog", { name: "공유하기", exact: true })).toBeVisible();
    const bounds = await page.getByRole("dialog").boundingBox();
    expect(bounds!.x).toBeGreaterThanOrEqual(0); expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
    await expect(page.getByRole("dialog").getByRole("button", { name: "사진 공개하고 HTML 준비" })).toBeVisible();
    expect(await page.locator("vite-error-overlay").count()).toBe(0);
    if (testInfo.project.name === "chromium") await page.screenshot({ path: testInfo.outputPath("wonboard-sites-mobile.png"), fullPage: false });
    expect(errors).toEqual([]);
    // Firefox reports metadata ordering in the bundled Pretendard font.
    // Keep all other browser warnings/errors as regression failures.
    expect(consoleMessages.filter(message => !message.includes("downloadable font: name: name records are not sorted.") || !message.includes("PretendardVariable.subset."))).toEqual([]);
  } finally {
    await testInfo.attach("browser-diagnostics", { body: JSON.stringify({ errors, consoleMessages }, null, 2), contentType: "application/json" });
    console.info("Sites browser diagnostics", { errors, consoleMessages });
    await anonymous.close();
    if (community) await new Promise<void>((resolve, reject) => community!.close(error => error ? reject(error) : resolve()));
  }
});


test("setup guidance fits both languages and links to deletion before consent", async ({ page, context }, testInfo) => {
  await context.setExtraHTTPHeaders({ "X-Wonboard-Test-User": "owner-fixture" });
  await page.goto("/");
  for (const locale of ["ko", "en"] as const) for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.locator(".sites-onboarding select").selectOption(locale);
    const card = page.locator(".sites-onboarding");
    const details = card.locator("details");
    if (!await details.getAttribute("open")) {
      if (!await details.evaluate(node => (node as HTMLDetailsElement).open)) await details.locator("summary").click();
    }
    await expect(card).toContainText(locale === "ko" ? "계정의 Sites 한도" : "account’s Sites limits");
    await expect(details).toContainText(locale === "ko" ? "설치자는" : "The installer");
    await expect(details).toContainText(locale === "ko" ? "복원할 수 없습니다" : "cannot be restored");
    await expect(details.getByRole("link", { name: locale === "ko" ? "Site 삭제 안내" : "How to delete a Site" }))
      .toHaveAttribute("href", "https://learn.chatgpt.com/docs/sites?surface=app#take-down-or-delete-a-site");
    await expect(card.getByRole("checkbox")).not.toBeChecked();
    await expect(card.getByRole("button", { name: locale === "ko" ? "내 글쓰기 공간 열기" : "Open my writing space" })).toBeDisabled();
    for (const area of [card, details, card.locator(".sites-notices")]) {
      const box = await area.evaluate(node => ({ client: node.clientWidth, scroll: node.scrollWidth,
        left: node.getBoundingClientRect().left, right: node.getBoundingClientRect().right }));
      expect(box.scroll).toBeLessThanOrEqual(box.client);
      expect(box.left).toBeGreaterThanOrEqual(0); expect(box.right).toBeLessThanOrEqual(width);
    }
    await page.screenshot({ path: testInfo.outputPath(`guidance-${locale}-${width}.png`), fullPage: true });
  }
});

test("post settings describe the Site storage and what Share makes public", async ({ page, context }) => {
  await context.setExtraHTTPHeaders({ "X-Wonboard-Test-User": "owner-fixture" });
  await page.goto("/");
  await expect(page.locator(".sites-gate, main").first()).toContainText("a file link delivers the original file");
  await page.getByRole("checkbox", { name: "I understand where my data is stored", exact: false }).check();
  await page.getByRole("button", { name: "Open my writing space" }).click();
  await page.getByRole("tab", { name: "Post", exact: true }).click();
  const post = page.getByRole("complementary", { name: "Settings" });
  await expect(post).toContainText("stored privately in your Site");
  await expect(post).toContainText("Nothing is public until you confirm it there.");
  await expect(post).not.toContainText("Stored in this browser only");
  await page.getByRole("button", { name: "Options", exact: true }).click();
  await expect(page.getByRole("heading", { name: "My ChatGPT Site", exact: true }).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Browser storage", exact: true })).toHaveCount(0);
});
