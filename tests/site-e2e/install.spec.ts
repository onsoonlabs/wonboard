import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const prompt = readFileSync("docs/install/install-prompt.txt", "utf8").trim();
const last = 7;

test.beforeEach(async ({ context, baseURL }) => {
  await context.route("**/*", route =>
    new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort());
});

async function expectStep(page: Page, step: number) {
  await expect(page.locator(".wstep:visible")).toHaveAttribute("data-step", String(step));
  await expect(page.locator("#wizard-progress")).toHaveText(step === last ? "설치 끝" : `지금 ${step}단계 (0~6단계 중)`);
}

async function openStep(page: Page, step: number) {
  await page.goto("/install.html");
  await expectStep(page, 0);
  for (let i = 1; i <= step; i++) {
    await page.locator("[data-yes]:visible").click();
    await expectStep(page, i);
  }
}

test("walks to the end and back through every step", async ({ page }) => {
  await openStep(page, last);
  for (let i = last - 1; i >= 0; i--) {
    await page.locator("[data-back]:visible").click();
    await expectStep(page, i);
  }
});

test("reload restores the current step", async ({ page }) => {
  await openStep(page, 3);
  await page.reload();
  await expectStep(page, 3);
});

test("restart resets the saved step", async ({ page }) => {
  await openStep(page, last);
  await page.locator("#restart").click();
  await expectStep(page, 0);
  await page.reload();
  await expectStep(page, 0);
});

test("help toggles in place and links to the current question", async ({ page }) => {
  await openStep(page, 2);
  const step = page.locator('[data-step="2"]');
  await expect(step.getByRole("link", { name: "ChatGPT 열기" })).toHaveAttribute("href", "https://chatgpt.com/");
  const issue = new URL((await step.locator(".stuck").getAttribute("href"))!);
  expect(issue.origin + issue.pathname).toBe("https://github.com/onsoonlabs/wonboard/issues/new");
  expect(issue.searchParams.get("title")).toContain(await step.locator("h2").innerText());
  expect(issue.searchParams.get("body")).toContain(await step.locator(".wq").innerText());
  expect(issue.searchParams.get("body")).toMatch(/누구나 볼 수 있습니다.*이메일.*사이트 주소.*토큰/);
  const no = step.locator("[data-no]");
  await expect(step.locator(".whelp")).toBeHidden();
  for (const expanded of [true, false]) {
    await no.click();
    await expect(no).toHaveAttribute("aria-expanded", String(expanded));
    await expect(step.locator(".whelp")).toBeVisible({ visible: expanded });
    await expectStep(page, 2);
  }
});

test("the installation prompt keeps one rule for who can open the new site", async ({ page }) => {
  await openStep(page, 3);
  const shown = await page.locator("#install-prompt").inputValue();
  expect(shown).toContain("접근 범위는 새 사이트의 처음 상태(비공개)로 두세요");
  expect(shown).toContain("새 사이트의 처음 상태(소유자와 워크스페이스 관리자만 접근) 그대로");
  expect(shown).not.toContain("소유자만 여는");
});

test("the ZIP fallback is offered only when the code cannot be fetched", async ({ page }) => {
  await openStep(page, 3);
  const help = page.locator("#step-3-help");
  await page.locator('[data-step="3"] [data-no]').click();
  await expect(help.locator("li").filter({ hasText: "도구가 없다고 한다" })).toContainText("내려받지 마세요");
  await expect(help.locator("li").filter({ hasText: "GitHub에서 코드를 받지 못한다" })).toContainText(/v\d\S* ZIP을 내려받아/);
});

async function copyPrompt(page: Page, denied: boolean) {
  // 시스템 클립보드를 건드리지 않고 두 복사 방법을 순서대로 확인한다.
  await page.addInitScript(denied => {
    const calls: string[] = [];
    Object.assign(window, { copyCalls: calls });
    document.execCommand = command => { calls.push(command); return false; };
    Object.defineProperty(navigator, "clipboard", { value: {
      async writeText(text: string) {
        calls.push(text);
        if (denied) throw new DOMException("Denied", "NotAllowedError");
      },
    } });
  }, denied);
  await openStep(page, 3);
  await page.locator("#copy-button").click();
  expect(await page.evaluate("window.copyCalls")).toEqual(["copy", prompt]);
}

test("copies the installation prompt through the clipboard API", async ({ page }) => {
  await copyPrompt(page, false);
  await expect(page.locator("#copy-status")).toContainText("설치 문장을 복사했습니다");
});

test("selects the entire prompt when both copy methods fail", async ({ page }) => {
  await copyPrompt(page, true);
  await expect(page.locator("#copy-status")).toContainText("직접 복사");
  const field = page.locator("#install-prompt");
  await expect(field).toBeVisible();
  await expect(field).toBeFocused();
  expect(await field.evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd))).toBe(prompt);
});

test("navigation works when storage access is denied", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", { get() { throw new DOMException("Denied", "SecurityError"); } });
  });
  await openStep(page, 2);
  await page.reload();
  await expectStep(page, 0);
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("all steps are readable", async ({ page }) => {
    await page.goto("/install.html");
    for (let i = 0; i <= last; i++) await expect(page.locator(`[data-step="${i}"]`)).toBeVisible();
  });
});

for (const width of [390, 1280]) {
  test(`buttons fit the viewport at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await openStep(page, 0);
    for (let i = 0; i <= last; i++) {
      await expectStep(page, i);
      const overflow = await page.locator("button:visible, a.button:visible").evaluateAll(buttons =>
        buttons.filter(button => {
          const { left, right } = button.getBoundingClientRect();
          return left < 0 || right > document.documentElement.clientWidth;
        }).map(button => button.textContent));
      expect(overflow).toEqual([]);
      if (i < last) await page.locator("[data-yes]:visible").click();
    }
  });
}
