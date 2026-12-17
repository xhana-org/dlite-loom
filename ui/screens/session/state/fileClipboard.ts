import { createSignal } from "solid-js";

export interface FileClipboard {
  path: string;
  mode: "copy" | "cut";
}

const [entry, setEntry] = createSignal<FileClipboard | null>(null);

/** The file or folder held for paste across folder tabs. */
export const fileClipboard = entry;

export function copyToClipboard(path: string) {
  setEntry(() => ({ path, mode: "copy" }));
}

export function cutToClipboard(path: string) {
  setEntry(() => ({ path, mode: "cut" }));
}

export function clearFileClipboard() {
  setEntry(() => null);
}
