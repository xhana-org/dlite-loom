import FolderGit2 from "@lucide/solid/icons/folder-git-2";
import Trash from "@lucide/solid/icons/trash";
import { For, Show } from "solid-js";
import { Sheet } from "../../shared/components/Sheet";
import type { GitWorktree } from "../../services/git";
import * as css from "./Worktrees.css";

/** The folder's last two parts (`repo.worktrees/feat-x`); the whole path is the tip. */
const short = (folder:string) => folder.split(/[\\/]/).filter(Boolean).slice(-2).join("/");

/** The repository's linked worktrees (branch seats work in them): a header tool that opens a
 * sheet listing each with a remove button. Git refuses one with changes, so nothing is forced. */
export function Worktrees(props:{trees:GitWorktree[]; busy:boolean; remove?:(folder:string)=>void; class:string}) {
  let dialog:HTMLDialogElement|undefined;
  return <Show when={props.trees.length}>
    <button type="button" class={props.class} aria-label="작업 트리" data-tip={`작업 트리 ${props.trees.length}`}
      onClick={()=>dialog?.showModal()}>
      <FolderGit2 aria-hidden="true"/>
    </button>
    <Sheet ref={el=>{ dialog = el; }} title="작업 트리" icon={<FolderGit2/>} aside={String(props.trees.length)}>
      <ul class={css.list}>
        <For each={props.trees}>{tree=>
          <li class={css.row}>
            <span class={css.name}>{tree.branch ?? "브랜치 없음"}</span>
            <small class={css.folder} data-tip={tree.folder}>{short(tree.folder)}</small>
            <Show when={props.remove}>{remove=>
              <button type="button" class={css.remove} aria-label="작업 트리 지우기" data-tip="지우기"
                disabled={props.busy} onClick={()=>remove()(tree.folder)}>
                <Trash aria-hidden="true"/>
              </button>}
            </Show>
          </li>}
        </For>
      </ul>
    </Sheet>
  </Show>;
}
