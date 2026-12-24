import { expect } from "@playwright/test";
import { plainText, type Draft } from "@wonboard/document";
import { test, openEditor } from "./fixture";

// CDP로 한글 조합을 흉내 낸다. 실제 macOS 입력기 시험을 대신하지 않는다.
test("continuous Korean typing reaches disk before the panel closes", async ({ extension: { context, id } }) => {
  const page = await openEditor(context, id);
  // 앱을 한 번 더 띄우지 않고 같은 확장의 저장소만 읽는다.
  const observer = await context.newPage();
  await observer.goto(`chrome-extension://${id}/manifest.json`);
  const db = await observer.evaluateHandle(() => new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("wonboard-writer-v1");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }));
  const read = () => db.evaluate(connection => new Promise<Draft["document"] | undefined>((resolve, reject) => {
    const request = connection.transaction("drafts", "readonly").objectStore("drafts").getAll(undefined, 1);
    request.onsuccess = () => resolve(request.result[0]?.document);
    request.onerror = () => reject(request.error);
  }));

  await page.bringToFront();
  await page.locator(".tiptap").click();
  const input = await context.newCDPSession(page);
  const times: number[] = [];
  let text = "";
  let revision = (await read())?.revision ?? 0;
  let saved = "";
  let saves = 0;
  while (true) {
    const syllable = String.fromCharCode(0xac00 + text.length);
    await input.send("Input.imeSetComposition", { text: syllable, selectionStart: 1, selectionEnd: 1 });
    await input.send("Input.insertText", { text: syllable });
    text += syllable;
    const now = performance.now();
    times.push(now);
    if (now - times[0] >= 15000) break;
    const [draft] = await Promise.all([read(), page.waitForTimeout(100)]);
    if (draft && draft.revision !== revision) {
      expect(draft.revision).toBeGreaterThan(revision);
      revision = draft.revision;
      const body = plainText(draft.content);
      expect(body.length).toBeGreaterThan(saved.length);
      expect(body).toBe(text.slice(0, body.length));
      saved = body;
      saves++;
    }
  }
  const closedAt = performance.now();
  await page.close({ runBeforeUnload: false });
  expect(saves).toBeGreaterThanOrEqual(3);
  // 쉬지 않고 친 것과 같아야 3초 마감 저장을 본 것이다. 느린 CI가 한두 번 멈칫하는 것은 봐준다.
  expect(times.filter((time, i) => i > 0 && time - times[i - 1] >= 350).length).toBeLessThanOrEqual(2);
  const reopened = await openEditor(context, id);
  await expect(reopened.locator(".tiptap")).toContainText(saved);
  const body = (await reopened.locator(".tiptap").textContent())!;
  expect(body).toBe(text.slice(0, body.length));
  // 마감 3초에 저장을 마칠 여유 1초를 더한다.
  expect(body.length).toBeGreaterThanOrEqual(times.filter(time => closedAt - time > 4000).length);
});

test("pausing on the first Korean syllable after a space keeps the composition editable and saved", async ({ extension: { context, id } }) => {
  const page = await openEditor(context, id);
  await context.newPage();
  await page.bringToFront();
  const body = page.locator(".tiptap");
  await body.click();
  const input = await context.newCDPSession(page);
  await input.send("Input.insertText", { text: "한글로 쓰는 글 " });
  const events = await body.evaluateHandle(editor => {
    const events: string[] = [];
    for (const name of ["compositionstart", "compositionend"]) {
      editor.addEventListener(name, () => events.push(name));
    }
    return events;
  });
  await input.send("Input.imeSetComposition", { text: "ㄴ", selectionStart: 1, selectionEnd: 1 });
  for (const text of ["나", "난"]) {
    await input.send("Input.imeSetComposition", { text, selectionStart: 1, selectionEnd: 1 });
    await expect(body).toHaveText(`한글로 쓰는 글 ${text}`);
    await page.waitForTimeout(6000);
    await expect(page.locator(".save-state")).toHaveText("Saved locally", { timeout: 1000 });
    expect(await events.jsonValue()).toEqual(["compositionstart"]);
  }
  await page.close({ runBeforeUnload: false });
  const reopened = await openEditor(context, id);
  await expect(reopened.locator(".tiptap")).toHaveText("한글로 쓰는 글 난");
});
