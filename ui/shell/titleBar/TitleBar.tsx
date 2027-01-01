import { onSettled, Show } from "solid-js";
import { minimize, maximize, requestClose } from "../../services/window";
import { desktop, nativeWindowControls } from "../../services/native";
import { pageVersion } from "../../services/host/version";
import { appUpdate, checkAppUpdate, installAppUpdate } from "../../shared/state/appUpdate";
import { UPDATE_FAILURES } from "../../shared/interactions/dialogs/settings";
import { setWindowTitleSlot } from "../../shared/state/windowTitle";
import { openReport } from "../../screens/feedback/ReportSheet";
import * as css from "./TitleBar.css";

import Bug from "@lucide/solid/icons/bug";
import Minus from "@lucide/solid/icons/minus";
import Square from "@lucide/solid/icons/square";
import X from "@lucide/solid/icons/x";

const formatVersion = (v: string) => (v.startsWith("v") ? v : `v${v}`);

/** Main-column top drag strip on desktop, hosting the active screen title, version/update badge, the report button, and window controls. */
export function TitleBar() {
  onSettled(() => () => setWindowTitleSlot(null));
  const current = () => pageVersion();
  const update = () => appUpdate();
  const tip = () => {
    const u = update();
    if (!u) return undefined;
    if (u.failure) return UPDATE_FAILURES[u.failure] ?? "업데이트하지 못했어요. 잠시 뒤 다시 해 주세요.";
    if (u.step === "installing") return "새 버전을 받아서 설치하는 중…";
    if (u.version) return `클릭해 ${formatVersion(u.version)}로 업데이트하고 다시 시작 (실행 중인 세션은 중단됩니다)`;
    if (u.step === "checking") return "새 버전을 확인하는 중…";
    if (u.step === "latest") return "최신 버전입니다 · 클릭해 다시 확인";
    return "클릭해 새 버전 확인";
  };

  return (
    <div data-tauri-drag-region class={css.bar} data-native-controls={nativeWindowControls ? "" : undefined}>
      <div ref={el => setWindowTitleSlot(el)} data-tauri-drag-region class={css.titleSlot} />
      <Show when={current()}>{ver => (
        <Show when={update()} fallback={<span class={css.versionText}>{formatVersion(ver())}</span>}>
          {u => (
            <button
              type="button"
              class={css.versionBtn}
              data-update={u().version ? "ready" : undefined}
              data-error={u().failure ? "true" : undefined}
              disabled={u().step === "checking" || u().step === "installing"}
              data-tip={tip()}
              aria-label={u().version ? `${formatVersion(ver())}에서 ${formatVersion(u().version!)}로 업데이트` : `버전 ${formatVersion(ver())}`}
              onClick={() => {
                if (u().version) void installAppUpdate();
                else void checkAppUpdate();
              }}
            >
              <Show when={u().version} fallback={<span>{u().step === "checking" ? "확인 중…" : formatVersion(ver())}</span>}>
                {next => (
                  <>
                    <s class={css.oldVersion}>{formatVersion(ver())}</s>
                    <span class={css.arrow} aria-hidden="true">&gt;</span>
                    <span class={css.newVersion}>{u().step === "installing" ? "설치 중…" : formatVersion(next())}</span>
                  </>
                )}
              </Show>
            </button>
          )}
        </Show>
      )}</Show>
      <button type="button" class={css.reportBtn} aria-label="버그·개선 제보" data-tip="버그·개선 제보" onClick={() => openReport()}>
        <Bug aria-hidden="true" />
        <span>버그/건의</span>
      </button>
      <Show when={desktop && !nativeWindowControls}>
        <button type="button" class={css.winBtn} aria-label="최소화" data-tip="최소화" onClick={() => void minimize()}><Minus /></button>
        <button type="button" class={css.winBtn} aria-label="최대화 또는 복원" data-tip="최대화 또는 복원" onClick={() => void maximize()}><Square /></button>
        <button type="button" class={css.winBtn} aria-label="닫기" data-tip="닫기" data-close="" onClick={() => void requestClose()}><X /></button>
      </Show>
    </div>
  );
}
