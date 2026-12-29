import ChevronRight from "@lucide/solid/icons/chevron-right";
import FileDiff from "@lucide/solid/icons/file-diff";
import FileText from "@lucide/solid/icons/file-text";
import FileX from "@lucide/solid/icons/file-x";
import RotateCw from "@lucide/solid/icons/rotate-cw";
import X from "@lucide/solid/icons/x";
import { Match, Show, Switch } from "solid-js";
import type { GitPatch } from "../../../services/git";
import { localDesktop } from "../../../services/host";
import type { SourcePreview } from "../../../services/terminal";
import { Diff } from "../../../shared/components/Diff";
import { fileName, SourceView } from "../SourcePreview";
import { chatFileOverlay, closeChatFileOverlay, openChatFileOverlay, reloadChatFileOverlay } from "../state/chatFileOverlay";
import { isWeb } from "../state/previewView";
import { globalPreviews } from "../state/views";
import * as css from "./ChatFileOverlay.css";

const ERROR_REASON: Record<string, string> = {
  binary: "이 형식은 미리 볼 수 없습니다.",
  large: "파일이 너무 커서 미리 볼 수 없습니다.",
  path: "파일을 찾거나 읽을 수 없습니다.",
  DENIED: "이 기기에는 파일을 열 권한이 없습니다.",
};

const dirOf = (path: string) => {
  const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return cut > 0 ? path.slice(0, cut) : null;
};

/** Single-slot file preview layered above the main chat feed and below the floating composer dock. */
export function ChatFileOverlay(props: { active: boolean }) {
  function follow(from: string, target: string) {
    if (isWeb(target)) {
      void globalPreviews.go(target, { picked: true, browser: !localDesktop }).catch(() => {});
      return;
    }
    void openChatFileOverlay(target, dirOf(from));
  }

  const currentPath = () => {
    const s = chatFileOverlay();
    return !s ? "" : s.status === "ready" ? s.source.path : s.path;
  };

  return <Show when={props.active && chatFileOverlay()}>
    {state => <div class={css.overlay} role="region" aria-label="파일 미리보기"
      onKeyDown={e => { if (e.key === "Escape") { e.stopPropagation(); closeChatFileOverlay(); } }}>
      <header class={css.header}>
        <div class={css.titleWrap}>
          <Show when={state().status === "diff"} fallback={<FileText class={css.fileIcon} aria-hidden="true" />}>
            <FileDiff class={css.fileIcon} aria-hidden="true" />
          </Show>
          <span class={css.title} data-tip={currentPath()}>{fileName(currentPath())}</span>
        </div>
        <div class={css.actions}>
          <button type="button" class={css.headerBtn} aria-label="새로 고침" data-tip="새로 고침"
            disabled={state().status === "loading"} onClick={reloadChatFileOverlay}>
            <RotateCw aria-hidden="true" />
          </button>
          <button type="button" class={css.headerBtn} aria-label="미리보기 닫기" data-tip="닫기" onClick={closeChatFileOverlay}>
            <X aria-hidden="true" />
          </button>
          <button type="button" class={`${css.headerBtn} ${css.previewBtn}`} aria-label="미리보기 펼치기" onClick={globalPreviews.show}>
            <ChevronRight aria-hidden="true" />
          </button>
        </div>
      </header>
      <div class={css.body}>
        <Switch>
          <Match when={state().status === "loading"}>
            <div class={css.blank}>파일을 읽는 중…</div>
          </Match>
          <Match when={state().status === "error" ? (state() as { status: "error"; path: string; reason: string }) : null}>
            {err => <div class={css.blank}>
              <FileX class={css.noneIcon} aria-hidden="true" />
              <strong>{fileName(err().path)}</strong>
              <span>{ERROR_REASON[err().reason] ?? "파일을 읽을 수 없습니다."}</span>
            </div>}
          </Match>
          <Match when={state().status === "diff" ? (state() as { status: "diff"; path: string; relPath: string; patch: GitPatch }) : null} keyed>
            {diff => <div class={css.diffBody} data-text-region="">
              <Diff patch={diff.patch} path={diff.relPath} />
            </div>}
          </Match>
          <Match when={state().status === "ready" ? (state() as { status: "ready"; source: SourcePreview }).source : null} keyed>
            {source => <SourceView source={source} onOpen={target => follow(source.path, target)} />}
          </Match>
        </Switch>
      </div>
    </div>}
  </Show>;
}
