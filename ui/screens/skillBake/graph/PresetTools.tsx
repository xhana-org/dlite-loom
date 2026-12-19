import Ellipsis from "@lucide/solid/icons/ellipsis";
import Upload from "@lucide/solid/icons/upload";
import { Show } from "solid-js";
import { can } from "../../../services/host";
import { native } from "../../../services/native";
import { openMenu } from "../../../shared/interactions/contextMenu";
import { buildPresetMenu } from "../../../shared/interactions/menus";
import { fileSession, type Problem } from "../state/fileSession";
import { findPage } from "../state/graph";
import { shown } from "../state/words";
import { work as w } from "../state/workspaceStore";
import * as css from "./PresetTools.css";

function message(code: string) {
  switch (code) {
    case "STALE": return "다른 기기에서 먼저 저장했습니다. 최신 프리셋을 불러오거나 여기서 계속 편집하세요.";
    case "LAYOUT_STALE": return "다른 기기에서 저장한 최신 노드 배치를 불러옵니다.";
    case "OFFLINE": return "PC 연결이 끊어졌습니다.";
    case "DENIED": return "이 작업에는 완전 권한이 필요합니다.";
    case "BUSY": return "PC가 사용 중입니다. 잠시 후 다시 시도하세요.";
    case "VERSION": return "지원하지 않는 파일 버전입니다.";
    case "FORMAT": return "프로젝트 형식이 올바르지 않습니다.";
    case "COMMENT": return "주석 줄과, 따옴표 없는 값의 맨 앞이나 공백·탭 뒤에 오는 '#'은 쓸 수 없습니다. 값을 큰따옴표로 감싸세요.";
    case "ID":
    case "REFERENCE": return "중복된 ID 또는 잘못된 참조가 있습니다.";
    case "CONFLICT": return "같은 이름의 파일이 이미 있습니다. 다른 이름을 고르세요.";
    case "EXTENSION": return ".loom 확장자로 저장하세요.";
    case "READ": return "파일을 읽을 수 없습니다.";
    case "WRITE": return "파일을 저장할 수 없습니다.";
    default: return "작업을 완료하지 못했습니다. 다시 시도하세요.";
  }
}

/** A failed save says the preset was not stored; a schema error also says where. */
function failure(p: Problem) {
  const at = p.at && p.code === "COMMENT" ? `${p.at}행` : p.at;
  return (p.unsaved ? "현재 프로젝트가 저장되지 못했습니다: " : "") + message(p.code) + (at ? ` (${at})` : "");
}

function menu(anchor: HTMLElement) {
  const box = anchor.getBoundingClientRect();
  openMenu(box.left, box.bottom, buildPresetMenu({
    canManage: can("manage"),
    native,
    handlers: {
      newPipeline: () => void fileSession.newPipeline(),
      importLoom: () => void fileSession.importLoom(),
      exportLoom: () => void fileSession.exportLoom(),
    },
  }));
}

/** What the last save means for agents: held back until its diagnostics are fixed, or how many nodes reach them untranslated. */
function saved() {
  const served = fileSession.served();
  if (!served) return { text: "저장됨 · 적용 보류", tip: "진단을 해결하면 에이전트에게 적용됩니다", held: true };
  if (!served.length) return { text: "저장됨", tip: "", held: false };
  const names = served.map((id) => { const n = findPage(w.state.project, id); return (n && shown(n.name)) || id; });
  return { text: `저장됨 · 원문 ${served.length}곳`, tip: `영문이 없어 원문으로 들어갑니다: ${names.join(", ")}`, held: true };
}

/** The preset's own controls in the graph toolbar: save state, skill export and the ⋯ menu. `tool` styles the buttons. */
export function PresetTools(props: { tool: string }) {
  return <>
    <span role="status" class={[css.status, { [css.held]: saved().held }]} data-tip={saved().tip}>
      {fileSession.saving() ? "저장 중…" : saved().text}
    </span>
    <Show when={fileSession.error()}>
      <span role="alert" class={css.error}>
        {failure(fileSession.error()!)}
        <Show when={fileSession.error()?.code === "STALE"}>
          {" "}<button onClick={() => void fileSession.refreshPreset(undefined, true)}>편집 버리고 불러오기</button>
        </Show>
        <button aria-label="닫기" onClick={() => fileSession.clearError()}>×</button>
      </span>
    </Show>
    {/* Skill export is the desktop's own folder dialog. */}
    <Show when={native}>
      <button class={[props.tool, css.exportTool]} onClick={() => fileSession.openExport()}><Upload />내보내기</button>
    </Show>
    <button class={props.tool} aria-label="더보기" aria-haspopup="menu" onClick={e => menu(e.currentTarget)}><Ellipsis /></button>
  </>;
}
