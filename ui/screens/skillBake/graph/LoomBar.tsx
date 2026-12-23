import ChevronDown from "@lucide/solid/icons/chevron-down";
import { createSignal, Show } from "solid-js";
import { can } from "../../../services/host";
import { openMenu } from "../../../shared/interactions/contextMenu";
import { buildLoomListMenu, buildLoomUseMenu } from "../../../shared/interactions/menus";
import { loomEntry, loomName, looms, shownWorkspace } from "../../../shared/state/looms";
import { fileSession } from "../state/fileSession";
import { work } from "../state/workspaceStore";
import * as css from "./LoomBar.css";

const MAX_NAME = 48;

/** Which loom the editor has open, beside it who follows that loom, and the button that finishes its edits. Opening one
 * applies it to nobody, and until they are finished no agent reads its edits. */
export function LoomBar() {
  const [naming, setNaming] = createSignal(false);
  const key = () => work.presetKey();
  const name = () => work.state.loom.name || key();
  const followers = () => loomEntry(key())?.workspaces ?? [];
  const isDefault = () => looms().default === key();
  const use = () => (followers().length ? `워크스페이스 ${followers().length}개에서 사용 중` : "사용하는 워크스페이스 없음") + (isDefault() ? " · 전체 기본" : "");
  const under = (e: MouseEvent) => { const box = (e.currentTarget as HTMLElement).getBoundingClientRect(); return [box.left, box.bottom] as const; };

  function list(e: MouseEvent) {
    openMenu(...under(e), buildLoomListMenu({
      looms: looms().looms.map(l => ({ key: l.key, label: l.key === key() ? name() : loomName(l), readable: l.name !== null })),
      open: key(),
      canManage: can("manage"),
      handlers: { open: to => void fileSession.openLoom(to), rename: () => setNaming(() => true), duplicate: () => void fileSession.duplicate() },
    }));
  }
  function apply(e: MouseEvent) {
    const here = shownWorkspace(), open = key();
    const own = !!here && looms().own.includes(here.id);
    openMenu(...under(e), buildLoomUseMenu({
      workspace: here && (here.name || "이 워크스페이스"),
      own,
      chosen: own && followers().includes(here!.id),
      isDefault: isDefault(),
      canManage: can("manage"),
      handlers: {
        workspace: () => void fileSession.apply(open, here!.id),
        inherit: () => void fileSession.apply(null, here!.id),
        all: () => void fileSession.apply(open, null),
      },
    }));
  }
  /** Says so under the field while another loom goes by what is typed. */
  function check(input: HTMLInputElement) {
    const taken = looms().looms.some(l => l.key !== key() && l.name === input.value.trim());
    input.setCustomValidity(taken ? "이미 쓰는 이름입니다." : "");
    return !taken;
  }
  function done(input: HTMLInputElement, keep: boolean) {
    if (!naming()) return;
    if (keep && check(input)) work.rename(input.value);
    setNaming(() => false);
  }

  return <>
    <Show when={naming()} fallback={
      <button class={css.name} aria-label={"구성: " + name()} aria-haspopup="menu" onClick={list}><span>{name()}</span><ChevronDown aria-hidden="true" /></button>
    }>
      <input class={css.input} aria-label="구성 이름" maxlength={MAX_NAME} value={work.state.loom.name ?? ""}
        ref={el => requestAnimationFrame(() => { el.focus(); el.select(); })}
        onInput={e => { check(e.currentTarget); e.currentTarget.reportValidity(); }}
        onBlur={e => done(e.currentTarget, true)}
        onKeyDown={e => {
          if (e.isComposing) return;
          if (e.key === "Enter" && e.currentTarget.reportValidity()) done(e.currentTarget, true);
          if (e.key === "Escape") done(e.currentTarget, false);
        }} />
    </Show>
    <button class={css.use} aria-haspopup="menu" data-tip="적용은 새로 여는 세션부터 됩니다" onClick={apply}><span>{use()}</span><ChevronDown aria-hidden="true" /></button>
    <Show when={work.state.edited && can("manage")}>
      <button class={css.finish} disabled={fileSession.served() === null} onClick={() => fileSession.askFinish(followers().length)}
        data-tip={fileSession.served() === null ? "진단을 해결하면 완료할 수 있습니다" : "수정한 내용은 초안으로 저장되어 있습니다. 완료하면 에이전트에게 적용됩니다"}>수정 완료</button>
    </Show>
  </>;
}
