import { expect, type Page } from "@playwright/test";
import { syntheticPng } from "./sites-runtime";

export async function duplicateThenDeleteSource(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const title = page.getByRole("textbox", { name: "Add title" });
  const body = page.getByRole("textbox", { name: "Document body" });
  await title.fill("Guide");
  await body.fill("Original text");
  await page.getByRole("tab", { name: "Attachments 0", exact: true }).click();
  await page.locator(".attachments-panel").getByRole("button", { name: "File library" }).click();
  const panel = page.getByRole("dialog", { name: "File library" });
  await panel.locator('input[type="file"][multiple]').setInputFiles([
    { name: "photo.png", mimeType: "image/png", buffer: syntheticPng },
    { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("private notes") },
  ]);
  for (const name of ["photo.png", "notes.txt"]) await panel.getByRole("checkbox", { name }).check();
  await panel.getByRole("button", { name: "Insert selected files" }).click();
  const checkPost = async () => {
    await expect(body).toContainText("Original text");
    await expect(body.locator("img")).toHaveJSProperty("naturalWidth", 1);
    const link = body.getByRole("link", { name: "notes.txt" });
    await expect(link).toBeVisible();
    expect(await link.evaluate(node => fetch(node.getAttribute("href")!).then(r => r.text()))).toBe("private notes");
  };
  await checkPost();
  await page.getByRole("button", { name: "Duplicate post" }).click();
  await expect(title).toHaveValue("Guide copy");
  await expect(title).toBeFocused();
  await checkPost();
  await page.locator(".document-list").getByText("Guide", { exact: true }).click();
  await expect(title).toHaveValue("Guide");
  await body.fill("Changed source");
  await page.locator(".writing-library").getByRole("button", { name: "Move to trash" }).click();
  await expect(title).toHaveValue("Guide copy");
  await page.locator(".writing-library > footer").getByRole("button", { name: /^Trash/ }).click();
  await expect(page.locator(".trash-row")).toContainText("Changed source");
  const remove = { name: "Delete permanently now" };
  await page.getByRole("button", remove).click();
  await page.getByRole("dialog", remove).getByRole("button", remove).click();
  await expect(page.locator(".trash-row")).toHaveCount(0);
  await page.reload();
  await expect(title).toHaveValue("Guide copy");
  await expect(page.locator(".document-list > button")).toHaveCount(1);
  await checkPost();
}

export async function checkDuplicateFailure(page: Page, stage = "copy") {
  await page.goto("/");
  const title = page.getByRole("textbox", { name: "Add title" });
  const body = page.getByRole("textbox", { name: "Document body" });
  await title.fill("Original");
  await expect(page.locator(".save-state")).toHaveText(/^Saved /);
  await body.fill("Latest edits");
  await page.getByRole("button", { name: "Duplicate post" }).click();
  if (stage === "source") await expect(page.getByRole("alert")).toContainText("Could not save");
  else {
    // 원본은 저장돼 있다. 복제만 실패했다고 알리고, 알림은 닫을 수 있다.
    const notice = page.getByRole("status").filter({ hasText: "Could not duplicate" });
    await expect(notice).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.locator(".save-state")).toHaveText(/^Saved /);
    await notice.getByRole("button", { name: "Close" }).click();
    await expect(notice).toHaveCount(0);
  }
  await expect(page.locator(".document-list > button")).toHaveCount(1);
  await expect(page.locator('.document-list [aria-current="page"] strong')).toHaveText("Original");
  await expect(title).toHaveValue("Original");
  await expect(body).toHaveText("Latest edits");
  await expect(body).toBeEditable();
}
