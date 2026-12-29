import type { InstallStep, InstallStrategy } from "./install";

// iOS and iPadOS: no install event; Safari (16.4+) adds the page from its share sheet, and other
// iOS browsers only from 16.4 on as well. iPadOS reports itself as a Mac with touch.

const STEPS: readonly InstallStep[] = [
  [
    { kind: "text", text: "브라우저의" },
    { kind: "icon", name: "square-arrow-up-exit" },
    { kind: "text", text: "또는" },
    { kind: "icon", name: "ellipsis" },
    { kind: "text", text: "클릭" },
  ],
  [
    { kind: "icon", name: "square-plus" },
    { kind: "label", text: "홈 화면에 추가" },
    { kind: "sep", name: "chevron-right" },
    { kind: "label", text: "추가" },
  ],
];

export function apple(): boolean {
  const agent = navigator.userAgent;
  return /iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1);
}

export const iosShareSheet: InstallStrategy = {
  way: () => (apple() ? { kind: "manual", steps: STEPS } : null),
  watch: () => () => {},
};
