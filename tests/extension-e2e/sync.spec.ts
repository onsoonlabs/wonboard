import { expect } from "@playwright/test";
import { openEditor, test } from "./fixture";

test("a stale trash restore keeps the current document editable", async ({ extension: { context, id } }) => {
  const first = await openEditor(context, id);
  await first.locator(".tiptap").fill("Document B");
  await expect(first.locator(".save-state")).toHaveText("Saved locally");
  await first.locator(".document-row-actions button").click();
  await expect(first.locator(".tiptap")).toHaveText("");
  await first.locator(".tiptap").fill("Document A");
  await expect(first.locator(".save-state")).toHaveText("Saved locally");
  const other = await context.newPage();
  // Delay focus and BroadcastChannel refreshes so this tab still has the old trash row.
  await other.addInitScript(() => {
    const schedule = window.setTimeout.bind(window);
    window.setTimeout = ((fn: TimerHandler, ms?: number, ...args: unknown[]) =>
      schedule(fn, ms === 100 ? 60000 : ms, ...args)) as typeof window.setTimeout;
  });
  await other.goto(first.url());
  await expect(other.locator(".tiptap")).toHaveText("Document A");
  for (const page of [first, other]) {
    await page.locator(".writing-library > footer").getByRole("button", { name: /^Trash/ }).click();
    await expect(page.locator(".trash-row")).toContainText("Document B");
  }
  await first.getByRole("button", { name: "Restore document", exact: true }).click();
  await expect(first.locator(".trash-row")).toHaveCount(0);
  await other.getByRole("button", { name: "Restore document", exact: true }).click();
  await expect(other.getByRole("alert")).toContainText("The selected document changed elsewhere");
  await expect(other.locator(".trash-row")).toHaveCount(0);
  await expect(other.getByRole("button", { name: "Save as new document" })).toHaveCount(0);
  await expect(other.locator(".tiptap")).toHaveText("Document A");
  await other.locator(".tiptap").fill("Document A continued");
  await expect(first.locator(".tiptap")).toHaveText("Document A continued");
});

for (const conflict of [false, true]) {
  test(conflict ? "keep both versions when editing concurrently" : "continue a tab edit in the side panel", async ({ extension: { context, id } }) => {
    const panel = await openEditor(context, id, "?view=panel", 400);
    const editor = panel.locator(".tiptap");
    await editor.fill("Panel");
    await expect(panel.locator(".save-state")).toHaveText("Saved locally");
    const [tab] = await Promise.all([
      context.waitForEvent("page"),
      panel.getByRole("button", { name: "Open in a tab" }).click(),
    ]);
    await expect(tab.locator(".tiptap")).toHaveText("Panel");
    if (conflict) {
      // Keep this tab's edit pending while the other tab commits its change.
      await panel.evaluate(() => {
        const schedule = window.setTimeout.bind(window);
        window.setTimeout = ((fn: TimerHandler, ms?: number, ...args: unknown[]) =>
          schedule(fn, ms === 350 || ms === 3000 ? 60000 : ms, ...args)) as typeof window.setTimeout;
      });
      await editor.fill("My edit");
      await expect(editor).toHaveText("My edit");
    }
    await tab.locator(".tiptap").fill("Tab edit");
    await expect(tab.locator(".save-state")).toHaveText("Saved locally");
    if (conflict) {
      await panel.getByRole("button", { name: "Save draft", exact: true }).click();
      await expect(panel.locator(".unsupported")).toContainText("My edit");
      await panel.getByRole("button", { name: "Save as new document" }).click();
      await expect(editor).toHaveText("My edit");
      await expect(panel.locator(".save-state")).toHaveText("Saved locally");
      await expect(tab.locator(".tiptap")).toHaveText("Tab edit");
      await expect(tab.locator(".document-list>button")).toHaveCount(2);
    } else {
      await expect(editor).toHaveText("Tab edit");
      await editor.fill("Tab edit continued");
      await expect(tab.locator(".tiptap")).toHaveText("Tab edit continued");
    }
  });
}
