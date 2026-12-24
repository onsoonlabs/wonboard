import { readFile } from "node:fs/promises";
import { test, expect } from "./fixtures";

test("a damaged backup leaves the saved document intact", async ({ page }) => {
  await page.goto("/");
  const title = page.getByRole("textbox", { name: "Add title" });
  await title.fill("Original title");
  await expect(page.getByRole("status").last()).toHaveText("Saved locally");
  await page.getByRole("button", { name: "Save to PC", exact: true }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download backup (.zip)", exact: true }).click();
  const buffer = await readFile(await (await download).path());
  const start = buffer.indexOf("Original title");
  expect(start).toBeGreaterThan(0);
  buffer[start] ^= 1;
  await page.locator('input[accept=".zip,application/zip"]').setInputFiles({
    name: "damaged.zip", mimeType: "application/zip", buffer,
  });
  await expect(page.getByText("The backup is damaged or incomplete. Nothing was overwritten.")).toBeVisible();
  await expect(title).toHaveValue("Original title");
  await page.reload();
  await expect(title).toHaveValue("Original title");
});
