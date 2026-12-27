import ChevronDown from "@lucide/solid/icons/chevron-down";
import { createSignal, Show } from "solid-js";
import { activeHost, can } from "../../../services/host";
import { openMenu } from "../../../shared/interactions/contextMenu";
import { buildPresetListMenu, buildPresetUseMenu } from "../../../shared/interactions/menus";
import { presetEntry, presetName, presets, shownWorkspace } from "../../../shared/state/presets";
import { fileSession } from "../state/fileSession";
import { work } from "../state/workspaceStore";
import * as css from "./PresetBar.css";

const MAX_NAME = 48;

/** Which preset the editor has open, beside it who follows that preset, and the button that finishes its edits. Opening one
 * applies it to nobody, and until they are finished no agent reads its edits. */
export function PresetBar() {
  const [naming, setNaming] = createSignal(false);
  const key = () => work.presetKey();
  const name = () => work.state.preset.name || key();
  const followers = () => presetEntry(key())?.workspaces ?? [];
  const isDefault = () => presets().default === key();
  const use = () => (followers().length ? `워크스페이스 ${followers().length}개에서 사용 중` : "사용하는 워크스페이스 없음") + (isDefault() ? " · 전체 기본" : "");
  const under = (e: MouseEvent) => { const box = (e.currentTarget as HTMLElement).getBoundingClientRect(); return [box.left, box.bottom] as const; };

  function list(e: MouseEvent) {
    openMenu(...under(e), buildPresetListMenu({
      presets: presets().presets.map(l => ({ key: l.key, label: l.key === key() ? name() : presetName(l), readable: l.name !== null })),
      open: key(),
      canManage: activeHost.canNow("manage"),
      handlers: { open: to => void fileSession.openPreset(to), rename: () => setNaming(() => true), duplicate: () => void fileSession.duplicate() },
    }));
  }
  function apply(e: MouseEvent) {
    const here = shownWorkspace(), open = key();
    const own = !!here && presets().own.includes(here.id);
    openMenu(...under(e), buildPresetUseMenu({
      workspace: here && (here.name || "이 워크스페이스"),
      own,
      chosen: own && followers().includes(here!.id),
      isDefault: isDefault(),
      canManage: activeHost.canNow("manage"),
      handlers: {
        workspace: () => void fileSession.apply(open, here!.id),
        inherit: () => void fileSession.apply(null, here!.id),
        all: () => void fileSession.apply(open, null),
      },
    }));
  }
  /** Says so under the field while another preset goes by what is typed. */
  function check(input: HTMLInputElement) {
    const taken = presets().presets.some(l => l.key !== key() && l.name === input.value.trim());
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
      <input class={css.input} aria-label="구성 이름" maxlength={MAX_NAME} value={work.state.preset.name ?? ""}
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
