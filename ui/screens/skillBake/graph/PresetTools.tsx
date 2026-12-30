import Ellipsis from "@lucide/solid/icons/ellipsis";
import X from "@lucide/solid/icons/x";
import { Show } from "solid-js";
import { activeHost } from "../../../services/host";
import { openMenu } from "../../../shared/interactions/contextMenu";
import { buildPresetMenu } from "../../../shared/interactions/menus";
import { presetOf, shownWorkspace } from "../../../shared/state/presets";
import { fileSession, type Problem } from "../state/fileSession";
import { work } from "../state/workspaceStore";
import * as css from "./PresetTools.css";

function message(code: string) {
  switch (code) {
    case "STALE": return "다른 기기에서 먼저 저장했습니다. 최신 프리셋을 불러오거나 여기서 계속 편집하세요.";
    case "OFFLINE": return "PC 연결이 끊어졌습니다.";
    case "DENIED": return "이 작업에는 완전 권한이 필요합니다.";
    case "BUSY": return "PC가 사용 중입니다. 잠시 후 다시 시도하세요.";
    case "FORMAT": return "프로젝트 형식이 올바르지 않습니다.";
    case "ID":
    case "REFERENCE": return "중복된 ID 또는 잘못된 참조가 있습니다.";
    case "CONFLICT": return "같은 이름의 파일이나 폴더가 이미 있습니다. 다른 곳을 고르세요.";
    case "EXTENSION": return ".toml 확장자로 저장하세요.";
    case "LOOM": return "구성 폴더 안의 pipeline.loom 파일을 고르세요.";
    case "LIMIT": return "구성 폴더에 파일이 너무 많거나 너무 큽니다.";
    case "INVALID": return "진단을 해결해야 저장할 수 있습니다.";
    case "NAME": return "같은 이름의 구성이 있습니다. 다른 이름을 쓰세요.";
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
  const here = shownWorkspace();
  const open = work.presetKey();
  openMenu(box.left, box.bottom, buildPresetMenu({
    canManage: activeHost.canNow("manage"),
    hasWorkspace: !!here,
    applied: !!here && presetOf(here.id) === open,
    handlers: {
      applyWorkspace: () => { if (here) void fileSession.apply(open, here.id); },
      duplicate: () => void fileSession.duplicate(),
      newPipeline: () => void fileSession.newPipeline(),
    },
  }));
}

/** What the last save means for agents: when they read it, and how many nodes reach them untranslated. */
function saved() {
  const left = fileSession.untranslated();
  const saved = "저장됨 · 에이전트와 대화할 때 적용됩니다";
  if (!left.length) return saved;
  return `${saved} · 원문 ${left.length}곳 — 영문이 없거나 원문이 바뀌어 원문으로 들어갑니다: ${left.join(", ")}`;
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
      <div role="alert" class={css.error}>
        <span class={css.errorText}>{failure(fileSession.error()!)}</span>
        <Show when={fileSession.error()?.code === "STALE"}>
          <button type="button" class={css.errorAction} onClick={() => void fileSession.refreshPreset(undefined, true)}>최신 불러오기</button>
        </Show>
        <button type="button" class={css.errorClose} aria-label="닫기" onClick={() => fileSession.clearError()}><X aria-hidden="true" /></button>
      </div>
    </Show>
  </div>;
}

/** The preset's ⋯ menu in the graph toolbar. `tool` styles the button. */
export function PresetMenu(props: { tool: string }) {
  return <button class={props.tool} aria-label="더보기" aria-haspopup="menu" onClick={e => menu(e.currentTarget)}><Ellipsis /></button>;
}
