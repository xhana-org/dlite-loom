import type { InstallStrategy } from "./install";

// iOS and iPadOS: no install event; Safari (16.4+) adds the page from its share sheet, and other
// iOS browsers only from 16.4 on as well. iPadOS reports itself as a Mac with touch.

const STEPS = [
  "Safari 아래쪽(아이패드는 위쪽)의 공유 버튼(□↑)을 누릅니다.",
  "'홈 화면에 추가'를 고른 뒤 '추가'를 누릅니다.",
  "홈 화면에 생긴 DliteLoom 아이콘으로 다시 엽니다.",
] as const;

export function apple(): boolean {
  const agent = navigator.userAgent;
  return /iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1);
}

export const iosShareSheet: InstallStrategy = {
  way: () => (apple() ? { kind: "manual", steps: STEPS } : null),
  watch: () => () => {},
};
