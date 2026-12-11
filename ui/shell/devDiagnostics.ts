import { DEV, OBSERVE } from "solid-js";

Object.assign(window, { __SOLID_DEV__: DEV });
OBSERVE?.diagnostics.subscribe((event) => {
  console.warn("[solid]", event);
});
window.addEventListener("error", (event) =>
  console.error("[window.error]", event.error),
);
window.addEventListener("unhandledrejection", (event) =>
  console.error("[unhandledrejection]", event.reason),
);
