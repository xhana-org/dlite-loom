import FolderOpen from "@lucide/solid/icons/folder-open";
import Save from "@lucide/solid/icons/save";
import FileSaveAs from "@lucide/solid/icons/save-all";
import Upload from "@lucide/solid/icons/upload";
import Plus from "@lucide/solid/icons/plus";
import { onSettled, Show } from "solid-js";
import { can } from "../../services/host";
import { native } from "../../services/native";
import { register } from "../../shared/interactions/shortcuts";
import { fileSession } from "./state/fileSession";
import { work as w } from "./state/workspaceStore";
import * as css from "./FileBar.css";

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

export function FileBar(props: { onExport: () => void }) {
  onSettled(() => register({
    "Mod+KeyS": () => void fileSession.run("save"),
    "Mod+Shift+KeyS": () => void fileSession.run("saveAs"),
    "Mod+KeyO": () => void fileSession.run("open"),
  }));

  return (
    <div class={[css.bar, css.toolbar]}>
      <Show
        when={!fileSession.confirm()}
        fallback={
          <>
            <strong class={css.grow}>
              저장하지 않은 변경 사항을 버리고 전환할까요?
            </strong>
            <button onClick={() => fileSession.setConfirm(null)}>취소</button>
            <button
              onClick={() => {
                const next = fileSession.confirm();
                if (next) void fileSession.run(next, true);
              }}
            >
              버리고 전환
            </button>
          </>
        }
      >
        <span class={css.grow} data-tip={fileSession.target()?.path ?? ""}>
          {fileSession.target()?.path ?? "새 프로젝트"}
        </span>
        <span class={fileSession.dirty() ? css.changed : css.muted} role="status">
          {fileSession.busy()
            ? "처리 중…"
            : fileSession.dirty()
              ? "● 변경됨"
              : w.state.layoutRevision !== fileSession.savedLayout()
                ? "배치 변경"
              : fileSession.target()
                ? "저장됨"
                : "미저장"}
        </span>
        <button disabled={!can("manage") || fileSession.busy()} onClick={() => void fileSession.run("routing")}>
          <Plus/> 새 파이프라인
        </button>
        <button disabled={!can("manage") || fileSession.busy()} onClick={() => fileSession.saveUserPreset()}>
          프리셋 저장
        </button>
        {/* Project files and export are the desktop's own file dialogs. */}
        <Show when={native}>
        <button disabled={fileSession.busy()} data-tip="Ctrl+O" onClick={() => void fileSession.run("open")}>
          <FolderOpen/> 열기
        </button>
        <button disabled={fileSession.busy()} data-tip="Ctrl+S" onClick={() => void fileSession.run("save")}>
          <Save/> 저장
        </button>
        <button disabled={fileSession.busy()} data-tip="Ctrl+Shift+S" onClick={() => void fileSession.run("saveAs")}>
          <FileSaveAs/> 다른 이름으로 저장
        </button>
        <button
          disabled={fileSession.busy()}
          class={css.exportButton}
          onClick={() => props.onExport()}
        >
          <Upload/> 내보내기
        </button>
        </Show>
      </Show>
      <Show when={fileSession.error()}>
        <span role="alert" class={css.error}>
          {failure(fileSession.error())}
          <Show when={fileSession.error() === "STALE" && !fileSession.target()}>
            <button onClick={() => void fileSession.refreshPreset(undefined, true)}>편집 버리고 불러오기</button>
          </Show>
          <button aria-label="닫기" onClick={() => fileSession.clearError()}>×</button>
        </span>
      </Show>
    </div>
  );
}
