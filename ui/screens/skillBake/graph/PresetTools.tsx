import Ellipsis from "@lucide/solid/icons/ellipsis";
import { Show } from "solid-js";
import { activeHost } from "../../../services/host";
import { localDesktop } from "../../../services/host";
import { openMenu } from "../../../shared/interactions/contextMenu";
import { buildPresetMenu } from "../../../shared/interactions/menus";
import { systemShown } from "../../../shared/state/systemNodes";
import { fileSession, type Problem } from "../state/fileSession";
import { work } from "../state/workspaceStore";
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
    case "ID":
    case "REFERENCE": return "중복된 ID 또는 잘못된 참조가 있습니다.";
    case "CONFLICT": return "같은 이름의 파일이 이미 있습니다. 다른 이름을 고르세요.";
    case "EXTENSION": return ".toml 확장자로 저장하세요.";
    case "FIXED_DOC": return "앱이 기본으로 주는 명령 문서는 지울 수 없습니다.";
    case "INVALID": return "진단을 해결해야 수정을 완료할 수 있습니다.";
    case "NAME": return "같은 이름의 구성이 있습니다. 이름을 바꾼 뒤 수정을 완료하세요.";
    case "MISSING": return "그 구성이 PC에 없습니다. 목록에서 다시 고르세요.";
    case "READ": return "파일을 읽을 수 없습니다.";
    case "WRITE": return "파일을 저장할 수 없습니다.";
    default: return "작업을 완료하지 못했습니다. 다시 시도하세요.";
  }
}

/** A failed save says the preset was not stored; a schema error also says where. */
function failure(p: Problem) {
  return (p.unsaved ? "현재 프로젝트가 저장되지 못했습니다: " : "") + message(p.code) + (p.at ? ` (${p.at})` : "");
}

function menu(anchor: HTMLElement) {
  const box = anchor.getBoundingClientRect();
  openMenu(box.left, box.bottom, buildPresetMenu({
    canManage: activeHost.canNow("manage"),
    native: localDesktop,
    system: systemShown(),
    handlers: {
      showSystem: on => void work.showSystem(on).catch(e => fileSession.fail(e)),
      newPipeline: () => void fileSession.newPipeline(),
      importPreset: () => void fileSession.importPreset(),
      exportPreset: () => void fileSession.exportPreset(),
    },
  }));
}

/** What the last save means for agents: whether it waits to be finished, or cannot be, and how many nodes reach them untranslated. */
function saved() {
  const served = fileSession.served();
  if (!served) return "초안 저장됨 · 진단을 해결하면 수정을 완료할 수 있습니다";
  const saved = work.state.edited ? "초안 저장됨" : "저장됨";
  if (!served.length) return saved;
  return `${saved} · 원문 ${served.length}곳 — 영문이 없거나 원문이 바뀌어 원문으로 들어갑니다: ${served.join(", ")}`;
}

/** The save state as a light: yellow while saving, red when the save failed, green once saved. */
function light() {
  if (fileSession.saving()) return { state: "saving", text: "저장 중…" } as const;
  if (fileSession.error()?.unsaved) return { state: "failed", text: "저장 실패" } as const;
  return { state: "saved", text: saved() } as const;
}

/** The preset's save state over the canvas: its light, and what went wrong when something did. */
export function SaveState() {
  return <div class={css.corner}>
    <span role="status" class={css.light} data-state={light().state} aria-label={light().text} data-tip={light().text} />
    <Show when={fileSession.error()}>
      <span role="alert" class={css.error}>
        {failure(fileSession.error()!)}
        <Show when={fileSession.error()?.code === "STALE"}>
          {" "}<button onClick={() => void fileSession.refreshPreset(undefined, true)}>편집 버리고 불러오기</button>
        </Show>
        <button aria-label="닫기" onClick={() => fileSession.clearError()}>×</button>
      </span>
    </Show>
  </div>;
}

/** The preset's ⋯ menu in the graph toolbar. `tool` styles the button. */
export function PresetMenu(props: { tool: string }) {
  return <button class={props.tool} aria-label="더보기" aria-haspopup="menu" onClick={e => menu(e.currentTarget)}><Ellipsis /></button>;
}
