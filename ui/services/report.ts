import { call } from "./host";

// Bug reports and ideas: the host checks them and sends them on to the people who make the app.

export type ReportKind = "bug" | "idea";
/** Where the screen runs: the desktop app's window, the installed app or a browser; and how it reaches the desktop. */
export type ReportDevice = { app: "desktop" | "pwa" | "browser"; reach: "local" | "easy" | "private"; client: string; screen: string; language: string };
export type ReportDraft = {
  kind: ReportKind;
  text: string;
  version: string;
  device: ReportDevice | null;
  images: { name: string; mime: string; data: string }[];
};

/** Pictures one report may carry, and their bytes together (the host's `loom_user_report` limits). */
export const REPORT_LIMITS = { max: 10, maxBytes: 8 << 20, types: ["image/jpeg", "image/png", "image/webp", "image/gif"] } as const;
export const REPORT_MAX_TEXT = 4000;

export const sendReport = (draft: ReportDraft) => call<null>("report_send", draft, "extended");
