import { expect } from "@playwright/test";
import { openEditor, test } from "./fixture";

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
