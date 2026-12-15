import { createSignal, onSettled, Show } from "solid-js";
import { defaultReportDirectory } from "../../../services/files";
import { pickWorkspaceFolder } from "../FolderPicker";
import { can } from "../../../services/host";
import { work as w } from "../state/workspaceStore";
import { PropertyField } from "./PropertyField";
import { properties } from "../state/blocks";
import * as css from "./ReportSettings.css";

export function ReportSettings(props:{owner:string;hint?:string}) {
  const project = w.state.project;
  const method = () => project.nodes.find(n => n.id === props.owner)?.stack
    .find(i => i.kind === "ReportType")?.value ?? properties.ReportType.defaultValue;
  const [standard, setStandard] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal(false);
  onSettled(() => {
    void defaultReportDirectory().then(path => setStandard(path)).catch(() => setError(true));
  });
  async function pick() {
    const generation = w.state.generation;
    setError(false);
    setBusy(true);
    try {
      const directory = (await pickWorkspaceFolder())?.[0];
      if (directory && generation === w.state.generation) w.reportDirectory(directory);
    } catch { setError(true); }
    finally { setBusy(false); }
  }
  return <>
    <PropertyField kind="ReportType" owner={props.owner} hint={props.hint}/>
    <Show when={method() !== "inline"}>
      <div class={css.property}>
        <span class={css.propertyName}>보고서 경로<small>프로젝트 공유</small></span>
        <div class={css.propertyValue}>
          <span class={css.directory}>{project.reportDirectory ?? standard()}</span>
          <div class={css.row}>
            <button disabled={!can("manage") || busy()} onClick={() => void pick()}>폴더 선택</button>
            <button disabled={busy() || !project.reportDirectory} onClick={() => w.reportDirectory()}>리셋</button>
          </div>
          <Show when={error()}><span role="alert">보고서 경로를 불러오지 못했습니다.</span></Show>
        </div>
      </div>
    </Show>
  </>;
}
