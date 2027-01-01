import { createEffect, createMemo, createSignal } from "solid-js";
import { currentStatus } from "../../services/host";
import { hostFolders, type FolderPage } from "../../services/workspaces";

/** Rows a host folder read returns at most; the next ones are another page. */
export const FOLDER_PAGE = 100;

/** One host folder's listing, read a page at a time. `path` null is the home and drives list.
 * With `wanted`, the folder it names is read each time it changes (a new object asks again). */
export function createFolderPage(includeFiles: boolean, wanted?: () => { path: string | null }) {
  const [page, setPage] = createSignal<FolderPage>();
  const [running, setRunning] = createSignal(false);
  const [failure, setFailure] = createSignal("");
  const [offset, setOffset] = createSignal(0);
  let seq = 0;
  // The last `wanted` asked for, and the last one a read came back for: until they meet it is busy, from the very
  // flush `wanted` changes in (UI 4-7).
  let asked: { path: string | null } | undefined;
  const [answered, setAnswered] = createSignal<{ path: string | null }>();
  const busy = createMemo(() => running() || answered() !== wanted?.(), { name: "createFolderPage.busy" });
  const error = () => (busy() ? "" : failure());

  function browse(path: string | null, start = 0) {
    setRunning(() => true);
    return read(path, start);
  }
  async function read(path: string | null, start: number) {
    const mine = ++seq;
    let failed = "";
    try {
      const result = await hostFolders(path, start, includeFiles);
      if (mine !== seq) return;
      setPage(() => result);
      setOffset(() => start);
    } catch (e) {
      if (mine !== seq) return;
      if (e === "OFFLINE" || currentStatus().link !== "open") return;
      failed = e === "DENIED" ? "완전 권한이 필요합니다." : "이 위치를 읽을 수 없습니다.";
    } finally {
      if (mine === seq) {
        setFailure(() => failed);
        setAnswered(() => asked);
        setRunning(() => false);
      }
    }
  }
  if (wanted) createEffect(wanted, next => { asked = next; void read(next.path, 0); });

  const path = () => page()?.current?.[0] ?? null;
  return {
    page,
    busy,
    error,
    offset,
    browse,
    path,
    previous: () => void browse(path(), Math.max(0, offset() - FOLDER_PAGE)),
    next: () => void browse(path(), offset() + FOLDER_PAGE),
  };
}

export type FolderPageState = ReturnType<typeof createFolderPage>;
