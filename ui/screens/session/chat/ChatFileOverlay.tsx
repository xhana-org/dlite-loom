import ChevronRight from "@lucide/solid/icons/chevron-right";
import RotateCw from "@lucide/solid/icons/rotate-cw";
import X from "@lucide/solid/icons/x";
import { Show } from "solid-js";
import { localDesktop } from "../../../services/host";
import { FileIcon } from "../../../shared/components/FileIcon";
import { fileName, SourceView } from "../SourcePreview";
import { chatFileOverlay, closeChatFileOverlay, openChatFileOverlay, reloadChatFileOverlay } from "../state/chatFileOverlay";
import { fileDocument } from "../state/fileDocument";
import { isWeb } from "../state/previewView";
import { globalPreviews } from "../state/views";
import * as css from "./ChatFileOverlay.css";

const resolveRelative = (from: string, target: string) => {
  if (/^([A-Za-z]:[\\/]|\/)/.test(target)) return target;
  const cut = Math.max(from.lastIndexOf("/"), from.lastIndexOf("\\"));
  if (cut <= 0) return target;
  const sep = from.includes("\\") ? "\\" : "/";
  const parts = from.slice(0, cut).split(/[\\/]/);
  for (const seg of target.split(/[\\/]/)) {
    if (!seg || seg === ".") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return parts.join(sep);
};

/** Thin single-slot container layered above the chat feed and below the floating composer dock. */
export function ChatFileOverlay(props: { active: boolean }) {
  function follow(from: string, target: string) {
    if (isWeb(target)) {
      void globalPreviews.go(target, { picked: true, browser: !localDesktop }).catch(() => {});
      return;
    }
    openChatFileOverlay(resolveRelative(from, target));
  }

  return <Show when={props.active ? chatFileOverlay() : null} keyed>
    {path => {
      const doc = () => fileDocument(path);
      const busy = () => doc().loadingSource || doc().loadingPatch;
      return <div class={css.overlay} role="region" aria-label="파일 미리보기"
        onKeyDown={e => { if (e.key === "Escape") { e.stopPropagation(); closeChatFileOverlay(); } }}>
        <header class={css.header}>
          <div class={css.titleWrap}>
            <FileIcon path={path} class={css.fileIcon} />
            <span class={css.title} data-tip={path}>{fileName(path)}</span>
          </div>
          <div class={css.actions}>
            <button type="button" class={css.headerBtn} aria-label="새로 고침" data-tip="새로 고침"
              disabled={busy()} onClick={reloadChatFileOverlay}>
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
          <SourceView path={path} onOpen={target => follow(path, target)} />
        </div>
      </div>;
    }}
  </Show>;
}
