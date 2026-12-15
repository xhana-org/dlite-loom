import FolderOpen from "@lucide/solid/icons/folder-open";
import Save from "@lucide/solid/icons/save";
import FileSaveAs from "@lucide/solid/icons/save-all";
import Upload from "@lucide/solid/icons/upload";
import Plus from "@lucide/solid/icons/plus";
import { can, watchRecord } from "../../services/host";
import { subscribe } from "../../services/window";
import { native, quitApp, quitCancelled, watchQuit } from "../../services/native";
import { layoutSession } from "./state/layout";
import { action, createEffect, onSettled, createMemo, createSignal, Show } from "solid-js";
import { openProject, saveProject, type Target } from "../../services/files";
import { routingSample } from "./state/routingSample";
import { work as w } from "./state/workspaceStore";
import { register } from "../../shared/interactions/shortcuts";
import * as css from "./FileBar.css";

type Replacement = "open" | "routing";
type Operation = Replacement | "save" | "saveAs";
const write = action(function* (
  token: string | null,
  data: ReturnType<typeof w.capture>,
) {
  return (yield saveProject(token, data)) as Target | null;
});

function failure(code: unknown) {
  switch (code) {
    case "STALE": return "다른 기기에서 먼저 저장했습니다. 최신 프리셋을 불러오거나 현재 편집을 유지하세요.";
    case "LAYOUT_STALE": return "다른 기기에서 저장한 최신 노드 배치를 불러옵니다.";
    case "OFFLINE": return "PC 연결이 끊어졌습니다.";
    case "DENIED": return "이 작업에는 완전 권한이 필요합니다.";
    case "BUSY": return "PC가 사용 중입니다. 잠시 후 다시 시도하세요.";
    case "VERSION":
      return "지원하지 않는 파일 버전입니다.";
    case "FORMAT":
      return "프로젝트 형식이 올바르지 않습니다.";
    case "ID":
    case "REFERENCE":
      return "중복된 ID 또는 잘못된 참조가 있습니다.";
    case "CONFLICT":
      return "대상 파일이 변경됐습니다. 다른 이름으로 저장하세요.";
    case "EXTENSION":
      return ".loom 확장자로 저장하세요.";
    case "READ":
      return "파일을 읽을 수 없습니다.";
    case "WRITE":
      return "파일을 저장할 수 없습니다.";
    default:
      return "작업을 완료하지 못했습니다. 다시 시도하세요.";
  }
}

export function FileBar(props: { active: boolean; onExport: () => void }) {
  const [target, setTarget] = createSignal<Target | null>(null);
  const [saved, setSaved] = createSignal(0);
  const [savedLayout, setSavedLayout] = createSignal(0);
  const [busy, setBusy] = createSignal(false);
  const [confirm, setConfirm] = createSignal<Replacement | null>(null);
  const [error, setError] = createSignal<unknown>();
  const dirty = createMemo(() => w.state.revision !== saved(), {
    name: "FileBar.dirty",
  });
  const layouts = layoutSession(w.positions(), reason => {
    setError(() => reason === "STALE" ? "LAYOUT_STALE" : reason);
    if (reason === "STALE") void refreshLayout();
  });
  let lastLayout = w.state.layoutRevision;
  createEffect(() => w.state.layoutRevision, revision => {
    if (lastLayout === revision) return;
    lastLayout = revision;
    layouts.persist(w.positions());
  });
  async function refreshLayout(version?:number, initial=false) {
    if (w.state.opening) return;
    const data = w.capture();
    const generation = w.state.generation;
    if (await layouts.restore(data,target()?.path,!initial,version) && generation === w.state.generation)
      w.restorePositions(data.positions);
  }
  async function refreshPreset(version?:number, discard=false) {
    const generation = w.state.generation;
    if (target()) return;
    const revision = w.state.revision;
    try {
      const loaded = await w.loadUserPreset(() => !target() && !w.state.opening &&
        generation === w.state.generation && revision === w.state.revision && (discard || !dirty()),version);
      if (loaded) {
        setSaved(() => 0);
        setError(() => undefined);
        await refreshLayout(undefined,true);
      }
    } catch (reason) { setError(() => reason); }
  }
  onSettled(() => {
    const stopLayout = watchRecord("layouts-changed", refreshLayout);
    const stopPreset = watchRecord("presets-changed", refreshPreset);
    return () => { stopLayout(); stopPreset(); };
  });
  async function exitWindow() {
    await layouts.flush();
    await quitApp();
  }
  let locked = false;
  let prompt: HTMLDialogElement | undefined;
  function failed() {
    setError(() => "IPC");
  }
  // Closing the window only hides it to the tray; quitting (tray or app menu) asks here first.
  const stay = () => void quitCancelled().catch(() => {});
  onSettled(() => subscribe(() => watchQuit(() => {
    if (locked || prompt?.open) return;
    if (dirty()) prompt?.showModal();
    else void exitWindow().catch(failed);
  }), failed));

  async function run(op: Operation, approved = false, exit = false) {
    if (locked || (!native && op !== "routing")) return;
    setError(() => undefined);
    if (op !== "save" && op !== "saveAs" && dirty() && !approved) {
      setConfirm(() => op);
      return;
    }
    setConfirm(() => null);
    locked = true;
    setBusy(() => true);
    const revision = w.state.revision;
    try {
      if (op === "routing") {
        w.opening(true);
        const data = routingSample();
        if (!await layouts.restore(data)) return;
        w.load(data);
        setSavedLayout(() => w.state.layoutRevision);
        setTarget(() => null);
        setSaved(() => 0);
      } else if (op === "open") {
        w.opening(true);
        const result = await openProject();
        if (!result) return;
        if (revision !== w.state.revision) {
          setError(() => "CONFLICT");
          return;
        }
        if (!await layouts.restore(result.data,result.path)) return;
        w.load(result.data);
        setSavedLayout(() => w.state.layoutRevision);
        setTarget(() => ({ path: result.path, token: result.token }));
        setSaved(() => 0);
      } else {
        const data = w.capture();
        const layoutRevision = w.state.layoutRevision;
        const result = await write(
          op === "save" ? (target()?.token ?? null) : null,
          data,
        );
        if (!result) { if (exit) stay(); return; }
        await layouts.saved(result.path,data.positions,layoutRevision === w.state.layoutRevision ? undefined : w.positions());
        setTarget(() => result);
        setSaved(() => revision);
        setSavedLayout(() => layoutRevision);
        if (exit && revision === w.state.revision) await exitWindow();
      }
    } catch (reason) {
      if (exit) stay();
      setError(() => (typeof reason === "string" ? reason : "IPC"));
    } finally {
      if (op === "open" || op === "routing") w.opening(false);
      locked = false;
      setBusy(() => false);
    }
  }
  // Shortcuts live only while the bar is on screen; the terminal view keeps FileBar mounted but hidden.
  createEffect(() => props.active, active => {
    if (!active) return;
    return register({
      "Mod+KeyS": () => void run("save"),
      "Mod+Shift+KeyS": () => void run("saveAs"),
      "Mod+KeyO": () => void run("open"),
    });
  });
  return (
    <div class={[css.bar, css.toolbar]}>
      <dialog ref={prompt} class={css.prompt} aria-label="종료 확인" onCancel={stay}>
        <p>변경 사항을 저장하고 종료할까요?</p>
        <div class={css.bar}>
          <button onClick={() => { prompt?.close(); stay(); }}>취소</button>
          <button onClick={() => {
            prompt?.close();
            void exitWindow().catch(failed);
          }}>버리고 종료</button>
          <button onClick={() => {
            prompt?.close();
            void run("save", false, true);
          }}>저장 후 종료</button>
        </div>
      </dialog>
      <Show
        when={!confirm()}
        fallback={
          <>
            <strong class={css.grow}>
              저장하지 않은 변경 사항을 버리고 전환할까요?
            </strong>
            <button onClick={() => setConfirm(() => null)}>취소</button>
            <button
              onClick={() => {
                const next = confirm();
                if (next) void run(next, true);
              }}
            >
              버리고 전환
            </button>
          </>
        }
      >
        <span class={css.grow} data-tip={target()?.path ?? ""}>
          {target()?.path ?? "새 프로젝트"}
        </span>
        <span class={dirty() ? css.changed : css.muted} role="status">
          {busy()
            ? "처리 중…"
            : dirty()
              ? "● 변경됨"
              : w.state.layoutRevision !== savedLayout()
                ? "배치 변경"
              : target()
                ? "저장됨"
                : "미저장"}
        </span>
        <button disabled={!can("manage") || busy()} onClick={() => void run("routing")}>
          <Plus/> 새 파이프라인
        </button>
        <button disabled={!can("manage") || busy()} onClick={() => {
          const revision = w.state.revision;
          setBusy(() => true);
          setError(() => undefined);
          void w.saveUserPreset().then(() => setSaved(() => revision), reason=>setError(()=>reason)).finally(() => setBusy(() => false));
        }}>
          프리셋 저장
        </button>
        {/* Project files and export are the desktop's own file dialogs. */}
        <Show when={native}>
        <button disabled={busy()} data-tip="Ctrl+O" onClick={() => void run("open")}>
          <FolderOpen/> 열기
        </button>
        <button disabled={busy()} data-tip="Ctrl+S" onClick={() => void run("save")}>
          <Save/> 저장
        </button>
        <button disabled={busy()} data-tip="Ctrl+Shift+S" onClick={() => void run("saveAs")}>
          <FileSaveAs/> 다른 이름으로 저장
        </button>
        <button
          disabled={busy()}
          class={css.exportButton}
          onClick={() => props.onExport()}
        >
          <Upload/> 내보내기
        </button>
        </Show>
      </Show>
      <Show when={error()}>
        <span role="alert" class={css.error}>
          {failure(error())}
          <Show when={error()==="STALE" && !target()}>
            <button onClick={()=>void refreshPreset(undefined,true)}>편집 버리고 불러오기</button>
          </Show>
          <button aria-label="닫기" onClick={()=>setError(()=>undefined)}>×</button>
        </span>
      </Show>
    </div>
  );
}
