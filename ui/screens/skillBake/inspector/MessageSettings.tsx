import { createSignal, onSettled, Show } from "solid-js";
import { defaultMessageDirectory } from "../../../services/files";
import { pickWorkspaceFolder } from "../../../shared/components/FolderPicker";
import { can } from "../../../services/host";
import { work as w } from "../state/workspaceStore";
import { PropertyField } from "./PropertyField";
import { properties } from "../state/blocks";
import * as css from "./MessageSettings.css";

/** How a role sends to other agents: its language, its format, and the shared folder file-delivered messages go to. */
export function MessageSettings(props:{owner:string;hint?:string}) {
  const project = w.state.project;
  const format = () => project.nodes.find(n => n.id === props.owner)?.stack
    .find(i => i.kind === "MessageFormat")?.value ?? properties.MessageFormat.defaultValue;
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
      const directory = (await pickWorkspaceFolder())?.[0];
      if (directory && generation === w.state.generation) w.messageDirectory(directory);
    } catch { setError(true); }
    finally { setBusy(false); }
  }
  return <>
    <PropertyField kind="MessageLang" owner={props.owner} hint={props.hint}/>
    <PropertyField kind="MessageFormat" owner={props.owner} hint={props.hint}/>
    <Show when={format() !== "inline"}>
      <div class={css.property}>
        <span class={css.propertyName}>통신 파일 경로<small>프로젝트 공유</small></span>
        <div class={css.propertyValue}>
          <span class={css.directory}>{project.messageDirectory ?? standard()}</span>
          <div class={css.row}>
            <button disabled={!can("manage") || busy()} onClick={() => void pick()}>폴더 선택</button>
            <button disabled={busy() || !project.messageDirectory} onClick={() => w.messageDirectory()}>리셋</button>
          </div>
          <Show when={error()}><span role="alert">통신 파일 경로를 불러오지 못했습니다.</span></Show>
        </div>
      </div>
    </Show>
  </>;
}
