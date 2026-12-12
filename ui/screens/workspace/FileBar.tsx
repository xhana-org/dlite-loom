import { action, createMemo, createSignal, Show } from "solid-js";
import { openProject, saveProject, type Target } from "../../services/files";
import { sample } from "./state/graph";
import { routingSample } from "./state/routingSample";
import { work as w } from "./state/workspaceStore";
import { bar, grow, muted } from "./Workspace.css";
import * as css from "./FileBar.css";

type Replacement = "open" | "editorial" | "routing";
type Operation = Replacement | "save" | "saveAs";
const write = action(function* (
  token: string | null,
  data: ReturnType<typeof w.capture>,
) {
  return (yield saveProject(token, data)) as Target | null;
});

function failure(code: unknown) {
  switch (code) {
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

export function FileBar(props: { onExport: () => void }) {
  const [target, setTarget] = createSignal<Target | null>(null);
  const [saved, setSaved] = createSignal(0);
  const [busy, setBusy] = createSignal(false);
  const [confirm, setConfirm] = createSignal<Replacement | null>(null);
  const [error, setError] = createSignal<unknown>();
  const dirty = createMemo(() => w.state.revision !== saved(), {
    name: "FileBar.dirty",
  });
  let locked = false;

  async function run(op: Operation, approved = false) {
    if (locked) return;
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
      if (op === "editorial" || op === "routing") {
        if (op === "routing") w.load(routingSample());
        else {
          const { project, session, serial } = sample();
          w.load(
            { project, positions: session.positions, serial },
            session.document,
          );
        }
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
        w.load(result.data);
        setTarget(() => ({ path: result.path, token: result.token }));
        setSaved(() => 0);
      } else {
        const result = await write(
          op === "save" ? (target()?.token ?? null) : null,
          w.capture(),
        );
        if (!result) return;
        setTarget(() => result);
        setSaved(() => revision);
      }
    } catch (reason) {
      setError(() => (typeof reason === "string" ? reason : "IPC"));
    } finally {
      if (op === "open") w.opening(false);
      locked = false;
      setBusy(() => false);
    }
  }
  return (
    <div class={[bar, css.toolbar]}>
      <Show
        when={!confirm()}
        fallback={
          <>
            <strong class={grow}>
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
        <span class={grow} title={target()?.path ?? ""}>
          {target()?.path ?? "새 프로젝트"}
        </span>
        <span class={dirty() ? css.changed : muted} role="status">
          {busy()
            ? "처리 중…"
            : dirty()
              ? "● 변경됨"
              : target()
                ? "저장됨"
                : "미저장"}
        </span>
        <button disabled={busy()} onClick={() => void run("editorial")}>
          기본 예제
        </button>
        <button disabled={busy()} onClick={() => void run("routing")}>
          역할 라우팅 예제
        </button>
        <button disabled={busy()} onClick={() => void run("open")}>
          열기
        </button>
        <button disabled={busy()} onClick={() => void run("save")}>
          저장
        </button>
        <button disabled={busy()} onClick={() => void run("saveAs")}>
          다른 이름으로 저장
        </button>
        <button
          disabled={busy()}
          class={css.exportButton}
          onClick={() => props.onExport()}
        >
          내보내기
        </button>
      </Show>
      <Show when={error()}>
        <span role="alert" class={css.error}>
          {failure(error())}
        </span>
      </Show>
    </div>
  );
}
