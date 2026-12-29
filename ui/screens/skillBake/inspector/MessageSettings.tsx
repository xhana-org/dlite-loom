import { createSignal, onSettled, Show } from "solid-js";
import { defaultMessageDirectory } from "../../../services/files";
import { pickWorkspaceFolder } from "../../../shared/components/FolderPicker";
import { can } from "../../../services/host";
import { work as w } from "../state/workspaceStore";
import { PropertyField } from "./PropertyField";
import { properties } from "../state/blocks";
import * as css from "./MessageSettings.css";

/** How a role sends to other agents: its language, its format, and the shared folder file-delivered messages go to
 * (the entry's setting, one for the preset). */
export function MessageSettings(props:{owner:string;hint?:string}) {
  const format = () => w.settingOf(props.owner, "messageFormat") ?? properties.messageFormat.defaultValue;
  const directory = () => w.settingOf("entry", "messageDirectory") as string | undefined;
  const [standard, setStandard] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal(false);
  onSettled(() => {
    void defaultMessageDirectory().then(path => setStandard(path)).catch(() => setError(true));
  });
  async function pick() {
    const generation = w.state.generation;
    setError(false);
    setBusy(true);
    try {
      const picked = (await pickWorkspaceFolder())?.[0];
      if (picked && generation === w.state.generation) w.setting("entry", "messageDirectory", picked);
    } catch { setError(true); }
    finally { setBusy(false); }
  }
  return <>
    <PropertyField kind="messageLang" owner={props.owner} hint={props.hint}/>
    <PropertyField kind="messageFormat" owner={props.owner} hint={props.hint}/>
    <Show when={format() !== "inline"}>
      <div class={css.pathBlock}>
        <div class={css.pathHead}>
          <span class={css.propertyName}>
            <span class={css.titleLine}><b>통신 파일 경로</b></span>
            <small>프로젝트 공유</small>
          </span>
          <div class={css.row}>
            <button type="button" disabled={!can("manage") || busy()} onClick={() => void pick()}>폴더 선택</button>
            <button type="button" disabled={busy() || !directory()} onClick={() => w.setting("entry", "messageDirectory", undefined)}>리셋</button>
          </div>
        </div>
        <span class={css.directory}>{directory() ?? standard()}</span>
        <Show when={error()}><span class={css.error} role="alert">통신 파일 경로를 불러오지 못했습니다.</span></Show>
      </div>
    </Show>
  </>;
}
