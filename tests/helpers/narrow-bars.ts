import { expect, type Page } from "@playwright/test";

export async function checkNarrowBars(page: Page) {
  const bar = page.locator(".app-bar");
  await expect(page.locator(".topbar")).toBeVisible();
  for (const locale of ["en", "ko"]) {
    await bar.getByRole("combobox").selectOption(locale);
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    await page.evaluate(() => document.fonts.ready);
    for (const width of [320, 340, 360, 375, 400]) {
      await page.setViewportSize({ width, height: 860 });
      const problems = await page.locator(".app-bar, .topbar").evaluateAll(bars => {
        const issues: string[] = [];
        for (const bar of bars) {
          if (bar.scrollWidth > bar.clientWidth) issues.push(`${bar.className}: ${bar.scrollWidth} > ${bar.clientWidth}`);
          for (const button of bar.querySelectorAll("button")) {
            // 두 줄이어도 단추 높이 안에 들어가는 경우가 있어 글자 자체의 줄 수를 잰다.
            const text = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
            const range = document.createRange();
            while (text.nextNode()) {
              range.selectNodeContents(text.currentNode);
              if (range.getClientRects().length > 1 || button.scrollHeight > button.clientHeight)
                issues.push(button.textContent!);
            }
          }
        }
        return issues;
      });
      expect.soft(problems, `${locale} ${width}px`).toEqual([]);
      const newDocument = bar.getByRole("button", { name: locale === "ko" ? "새 문서" : "New document", exact: true });
      await expect(newDocument).toBeVisible();
      if (locale === "ko") await expect(newDocument).toHaveText("새 문서", { useInnerText: true });
    }
  }
}
