import { render } from "@solidjs/web";
import "./global.css";
import { App } from "./App";

const root = document.getElementById("root");
if (!root) throw new Error("#root not found");

if (import.meta.env.DEV) void import("./devDiagnostics");
render(() => <App />, root, undefined, {
  onError: (error) => {
    console.error(error);
  },
});
