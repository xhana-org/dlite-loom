import type { InstallStrategy } from "./install";

// iOS and iPadOS: no install event; Safari (16.4+) adds the page from its share sheet, and other
// iOS browsers only from 16.4 on as well. iPadOS reports itself as a Mac with touch.

const STEPS = [
  "공유 버튼(□↑)을 누릅니다. 안 보이면 ⋯ 안에 있어요.",
  "목록을 내려 '홈 화면에 추가'를 고르고 '추가'를 누릅니다.",
] as const;

export function apple(): boolean {
  const agent = navigator.userAgent;
  return /iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1);
}

export const iosShareSheet: InstallStrategy = {
  way: () => (apple() ? { kind: "manual", steps: STEPS } : null),
  watch: () => () => {},
};
