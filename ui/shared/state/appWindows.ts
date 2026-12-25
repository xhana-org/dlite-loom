// 앱이 가진 창과 화면을 이름으로 여는 길. 플러그인이 `loom:open`으로 `app/<이름>`을 열 때 쓴다.
// 무엇이 있는지는 MainShell이 표 하나로 건다: 이름을 더하면 플러그인도 바로 열 수 있다.

export type AppWindows = Readonly<Record<string, () => void>>;

let windows: AppWindows = {};

/** MainShell이 한 번 건다. */
export function setAppWindows(next: AppWindows) {
  windows = next;
}

/** 그런 이름이 없으면 false. */
export function openAppWindow(name: string): boolean {
  if (!Object.hasOwn(windows, name)) return false;
  windows[name]!();
  return true;
}
