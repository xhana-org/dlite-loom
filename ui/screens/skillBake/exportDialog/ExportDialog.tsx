import {
  action,
  createMemo,
  createSignal,
  For,
  Loading,
  onSettled,
  Show,
} from "solid-js";
import {
  exportBundle,
  planExport,
  type ExportEntry,
} from "../../../services/bundle";
import type { FileData } from "../../../services/files";
import { Firewall } from "../../../shared/components/Firewall";
import { work } from "../state/workspaceStore";
import * as css from "./ExportDialog.css";
import { scriptField, scriptHost } from "./target";

function reason(code: string) {
  switch (code) {
    case "EMPTY":
      return "내보낼 문서나 스크립트가 없습니다.";
    case "PATH":
      return "예약 이름과 상위 폴더 이동이 없는 상대 경로를 입력하세요.";
    case "ALIAS":
      return "폴더 이름의 대소문자와 유니코드 표기를 통일하세요.";
    case "DUPLICATE":
      return "다른 항목과 출력 경로가 같습니다.";
    case "PREFIX":
      return "같은 경로를 파일과 폴더로 사용할 수 없습니다.";
    case "SCRIPT_PATH":
      return "참조한 파일의 경로가 비어 있습니다.";
    case "EMPTY_SCRIPT":
      return "본문을 입력하거나 외부 참조로 전환하세요.";
    case "SYNTAX":
      return "템플릿 문법을 확인하세요.";
    case "UNRESOLVED":
      return "값을 찾을 수 없습니다.";
    case "DOCS_PATH":
      return "문서 노드의 경로를 프로젝트 루트 기준 상대 경로로 입력하세요.";
    case "EN":
      return "영어 번역이 없습니다.";
    case "ROLE_KEY":
      return "역할 키가 비어 있거나 중복됩니다.";
    case "LIMIT":
      return "템플릿 처리 한도를 초과했습니다.";
    case "FOLDER":
      return "새 폴더를 만들 수 없습니다. 다른 위치를 선택하세요.";
    case "WRITE":
      return "일부 파일을 쓰지 못했습니다. 내보내기를 완료하지 못했습니다.";
    case "IPC":
      return "내보내기 결과를 확인할 수 없습니다.";
    default:
      return "프로젝트의 항목과 참조를 확인하세요.";
  }
}

const write = action(function* (data: FileData) {
  return (yield exportBundle(data)) as string | null;
});

type Props = { data: FileData; close: () => void };

export function ExportDialog(props: Props) {
  let panel: HTMLDialogElement | undefined;
  let locked = false;
  const [busy, setBusy] = createSignal(false);
  const [location, setLocation] = createSignal<string | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  onSettled(() => {
    const element = panel;
    if (!element) return;
    const cancel = (event: Event) => {
      event.preventDefault();
      if (!locked) props.close();
    };
    element.addEventListener("cancel", cancel);
    element.showModal();
    return () => {
      element.removeEventListener("cancel", cancel);
      element.close();
    };
  });

  async function save() {
    if (locked) return;
    locked = true;
    setBusy(() => true);
    setError(() => null);
    try {
      const result = await write(props.data);
      setLocation(() => result);
    } catch (e) {
      setError(() => (typeof e === "string" ? e : "IPC"));
    } finally {
      locked = false;
      setBusy(() => false);
    }
  }
  function inspect(entry: ExportEntry) {
    if (locked) return;
    // Scripts are edited in the Script node's panel, so open that node first, then the field.
    const target = entry.script ? scriptHost(work.state.project, entry.id) : entry.id;
    if (!target) return;
    props.close();
    work.send({ type: "select", id: target });
    work.send({ type: "edit" });
    if (!entry.script) return;
    const field = scriptField(entry.issues);
    requestAnimationFrame(() => {
      const item = document.getElementById("script-" + entry.id);
      item?.scrollIntoView({ block: "nearest" });
      (item?.querySelector<HTMLElement>(`[data-field="${field}"]`) ?? item)?.focus({ preventScroll: true });
    });
  }
  return (
    <dialog class={css.dialog} aria-labelledby="export-heading" ref={panel}>
      <div class={css.header}>
        <strong class={css.grow} id="export-heading">
          스킬 폴더 내보내기
        </strong>
        <button disabled={busy()} onClick={() => props.close()}>
          닫기
        </button>
      </div>
      <Show
        when={location()}
        fallback={
          <>
            <p class={css.muted}>
              선택한 위치에 새 하위 폴더를 만듭니다. 외부 스크립트는 참조만
              유지합니다.
            </p>
            <Firewall label="출력 목록">
              <Loading fallback={<div>문서와 출력 경로 확인 중…</div>}>
                <Manifest
                  data={props.data}
                  busy={busy()}
                  inspect={inspect}
                  save={() => void save()}
                />
              </Loading>
            </Firewall>
            <Show when={error()}>
              <p role="alert" class={css.issue}>
                {reason(error() ?? "IPC")}
              </p>
            </Show>
          </>
        }
      >
        <p role="status" class={css.success}>
          내보내기를 완료했습니다.
        </p>
        <div class={css.location}>{location()}</div>
      </Show>
    </dialog>
  );
}

function Manifest(props: {
  data: FileData;
  busy: boolean;
  inspect: (entry: ExportEntry) => void;
  save: () => void;
}) {
  const plan = createMemo(() => planExport(props.data), {
    name: "Manifest.plan",
  });
  const invalid = createMemo(
    () => !!plan()?.error || plan()?.entries.some((e) => e.issues.length > 0),
    { name: "Manifest.invalid" },
  );
  return (
    <>
      <Show when={plan()?.error}>
        <p class={css.issue} role="alert">
          {reason(plan()?.error ?? "INVALID")}
        </p>
      </Show>
      <Show when={work.state.project.scripts.some(s => s.body === undefined)}>
        <p class={css.issue}>로컬 경로로 연결된 파일은 경로만 저장됩니다. 다른 PC에서 사용할 스크립트는 스크립트 패널에서 배포본에 포함하세요.</p>
      </Show>
      <div class={css.list}>
        <For each={plan()?.entries ?? []}>
          {(entry) => (
            <div class={css.row}>
              <div class={css.header}>
                <span class={[css.muted, css.label]}>
                  {entry.dataset ? "데이터셋" : entry.script ? "스크립트" : "문서"} ·{" "}
                  {entry.dataset ? "노드 배치·연결·스크립트 정의" : entry.script
                    ? entry.id
                    : work.state.project.nodes.find((n) => n.id === entry.id)
                        ?.name.text || entry.id}
                </span>
                <span class={css.path}>{entry.path || "경로 없음"}</span>
                <Show when={!entry.dataset && entry.issues.length &&
                  (!entry.script || scriptHost(work.state.project, entry.id))}>
                  <button
                    disabled={props.busy}
                    onClick={() => props.inspect(entry)}
                  >
                    수정하기
                  </button>
                </Show>
              </div>
              <For each={entry.issues}>
                {(issue) => (
                  <div class={css.issue}>
                    {reason(issue.code)} {issue.key}
                    <Show when={issue.line > 0}>
                      {" "}
                      · {issue.line}행 {issue.column}열
                    </Show>
                  </div>
                )}
              </For>
            </div>
          )}
        </For>
      </div>
      <div class={css.header}>
        <span class={css.grow}>파일 {plan()?.entries.length ?? 0}개</span>
        <button
          class={css.write}
          disabled={props.busy || invalid()}
          onClick={() => props.save()}
        >
          {props.busy ? "내보내는 중…" : "폴더 선택 후 내보내기"}
        </button>
      </div>
    </>
  );
}
