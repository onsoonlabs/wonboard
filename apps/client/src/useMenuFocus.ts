import { useEffect, type RefObject } from "react";

/**
 * 위쪽 단추로 여는 메뉴의 초점. 메뉴는 화면 구조에서 글 목록과 편집기 뒤에 있어, 열 때 첫 단추로 바로 옮긴다.
 * 닫을 때는 초점이 갈 곳을 잃은 경우에만 연 단추로 돌려준다. 그사이 뜬 창이나 본문이 받은 초점은 뺏지 않는다.
 */
export function useMenuFocus(open: boolean, menu: RefObject<HTMLElement | null>, trigger: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>("button:enabled, select:enabled")?.focus();
    return () => {
      if (!document.activeElement || document.activeElement === document.body) trigger.current?.focus();
    };
  }, [open]);
}
