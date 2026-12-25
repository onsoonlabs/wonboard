import { useLayoutEffect } from "react";

/**
 * 로그인이 풀려 편집기를 숨기는 동안 열린 창을 닫아 둔다. showModal로 연 창은 안 보이게 숨겨도
 * 나머지 화면을 계속 막아 로그인 칸을 누를 수 없고, 편집기 밖에 그린 창은 글을 그대로 보여 준다.
 * 다시 로그인하면 남아 있는 창을 열려 있던 순서대로 되돌린다.
 */
export function useDialogLock(locked: boolean) {
  useLayoutEffect(() => {
    if (!locked) return;
    const open = [...document.querySelectorAll<HTMLDialogElement>("dialog[open]")];
    for (const dialog of open) dialog.close();
    return () => { for (const dialog of open) if (dialog.isConnected && !dialog.open) dialog.showModal(); };
  }, [locked]);
}
