import ChevronLeft from "@lucide/solid/icons/chevron-left";
import ChevronRight from "@lucide/solid/icons/chevron-right";
import { Show } from "solid-js";
import { FolderEntries, type FolderPageState } from "../../../shared/components/FolderEntries";
import * as css from "./FolderView.css";

/** A folder tab's listing. A folder opens in this tab, a file in a tab of its own; a long folder
 * pages at its end. */
export function FolderView(props: {
  folder: FolderPageState;
  onNavigate: (path: string) => void;
  onOpenFile: (path: string) => void;
}) {
  const folder = props.folder;
  return <div class={css.frame}>
    <FolderEntries folder={folder} includeFiles onFolder={props.onNavigate} onFile={props.onOpenFile}>
      <Show when={folder.offset() > 0 || folder.page()?.more}>
        <div class={css.pager}>
          <button type="button" class={css.step} disabled={folder.busy() || folder.offset() === 0} onClick={folder.previous}>
            <ChevronLeft aria-hidden="true" />이전
          </button>
          <button type="button" class={css.step} disabled={folder.busy() || !folder.page()?.more} onClick={folder.next}>
            다음<ChevronRight aria-hidden="true" />
          </button>
        </div>
      </Show>
    </FolderEntries>
  </div>;
}
