import ChevronDown from "@lucide/solid/icons/chevron-down";
import CircleCheck from "@lucide/solid/icons/circle-check";
import GitCommitHorizontal from "@lucide/solid/icons/git-commit-horizontal";
import GitFork from "@lucide/solid/icons/git-fork";
import Minus from "@lucide/solid/icons/minus";
import Plus from "@lucide/solid/icons/plus";
import PencilLine from "@lucide/solid/icons/pencil-line";
import { createEffect, createSignal, For, onSettled, Show } from "solid-js";
import { Dropdown } from "../../shared/components/Dropdown";
import { gitFiles, gitPatch, type GitFile, type GitLayer, type GitOverview, type GitPatch, type GitProblem, type LayerKey } from "../../services/git";
import { asProblem, CHANGE, layerId, problemText, when } from "../../shared/gitFormat";
import { responsive } from "../../shared/tokens/responsive";
import { Diff } from "./Diff";
import * as css from "./Stack.css";

type Loaded<T> = T | GitProblem | "loading";
const isProblem = (v:unknown): v is GitProblem => !!v && typeof v === "object" && "code" in v;
const same = (a:unknown, b:unknown) => JSON.stringify(a) === JSON.stringify(b);
const fileId = (key:LayerKey, f:GitFile) => layerId(key) + "\u0000" + (f.from ?? "") + "\u0000" + f.path;

function Counts(props:{added:number; removed:number}) {
  return <><span class={css.plus}>+{props.added}</span> <span class={css.minus}>−{props.removed}</span></>;
}

/** The change sets as floors: working tree on top, then the index, then commits down to the base. */
export function Stack(props:{
  overview:GitOverview; revision:number; canChooseBase:boolean; chooseBase:(base:string)=>void;
  /** Stage or unstage files' paths (none: every change); absent where this device may not change the repository. */
  move?:(to:"stage"|"unstage", paths:string[])=>void;
}) {
  const [open,setOpen] = createSignal<string[]>(["unstaged","staged"]);
  const [openFiles,setOpenFiles] = createSignal<string[]>([]);
  const [commitFiles,setCommitFiles] = createSignal<Record<string,Loaded<GitFile[]>>>({});
  const [patches,setPatches] = createSignal<Record<string,Loaded<GitPatch>>>({});
  // Which file each open patch belongs to, kept outside signals so a refresh can reload them.
  const shown = new Map<string,{key:LayerKey; file:GitFile}>();
  // Desktop widths read a patch side by side; phones and tablets read it unified.
  const media = window.matchMedia(responsive.expanded);
  const [wide,setWide] = createSignal(media.matches);
  onSettled(()=>{
    const follow = () => setWide(()=>media.matches);
    media.addEventListener("change",follow);
    return ()=>media.removeEventListener("change",follow);
  });

  async function loadPatch(id:string, key:LayerKey, file:GitFile) {
    const root = props.overview.root;
    // A reload keeps the shown patch until the new one arrives, so a refresh does not blink.
    if(!(id in patches()))setPatches(all=>({...all,[id]:"loading"}));
    let next:Loaded<GitPatch>;
    try { next = await gitPatch(root,key,{path:file.path,from:file.from,untracked:file.change==="untracked"}); }
    catch(error){ next = asProblem(error); }
    if(shown.has(id) && !same(patches()[id],next))setPatches(all=>({...all,[id]:next}));
  }
  async function loadCommit(oid:string) {
    const root = props.overview.root;
    setCommitFiles(all=>({...all,[oid]:"loading"}));
    let next:Loaded<GitFile[]>;
    try { next = await gitFiles(root,{kind:"commit",oid}); }
    catch(error){ next = asProblem(error); }
    setCommitFiles(all=>({...all,[oid]:next}));
  }
  // The working tree and index change under us; reload their open patches on each refresh.
  createEffect(()=>props.revision, ()=>{
    for(const [id,{key,file}] of shown){
      if(key.kind!=="commit")void loadPatch(id,key,file);
    }
  });
  function toggleLayer(layer:GitLayer) {
    const id = layerId(layer.key);
    const opening = !open().includes(id);
    setOpen(list=>opening?[...list,id]:list.filter(x=>x!==id));
    if(opening && layer.key.kind==="commit" && !(layer.key.oid in commitFiles()))void loadCommit(layer.key.oid);
  }
  function toggleFile(key:LayerKey, file:GitFile) {
    const id = fileId(key,file);
    if(shown.has(id)){
      shown.delete(id);
      setOpenFiles(list=>list.filter(x=>x!==id));
      return;
    }
    shown.set(id,{key,file});
    setOpenFiles(list=>[...list,id]);
    if(file.binary || file.change==="unmerged")return;
    const cached = patches()[id];
    if(key.kind==="commit" && cached && cached!=="loading" && !isProblem(cached))return;
    void loadPatch(id,key,file);
  }
  const filesOf = (layer:GitLayer): Loaded<GitFile[]> =>
    layer.files ?? (layer.key.kind==="commit" ? commitFiles()[layer.key.oid] ?? "loading" : []);
  const total = (files:GitFile[]) => files.reduce((sum,f)=>({added:sum.added+(f.added??0),removed:sum.removed+(f.removed??0)}),{added:0,removed:0});
  const floors = () => props.overview.layers.length;
  // What is about to be committed sits on top, the edits still loose under it, then the commits.
  const RANK = { staged:0, unstaged:1, commit:2 } as const;
  const layers = () => [...props.overview.layers].sort((a,b)=>RANK[a.key.kind]-RANK[b.key.kind]);

  return <div class={css.stack}>
    <For each={layers()} keyed={l=>layerId(l.key)}>{(layer,index)=>{
      const id = () => layerId(layer().key);
      const kind = () => layer().key.kind;
      // The working tree's changes move to the index and back; commits stay as they are.
      const to = () => kind()==="unstaged" ? "stage" as const : kind()==="staged" ? "unstage" as const : null;
      const Move = (p:{paths:string[]; label:string; class:string}) =>
        <Show when={props.move && to()}>{direction=>
          <button type="button" class={p.class} aria-label={p.label} data-tip={p.label}
            onClick={()=>props.move?.(direction(),p.paths)}>
            {direction()==="stage" ? <Plus aria-hidden="true"/> : <Minus aria-hidden="true"/>}
          </button>}
        </Show>;
      return <div class={css.floor}>
        <span class={css.level} data-tip="층">{floors()-index()}</span>
        <section class={css.card} data-open={open().includes(id()) ? "yes" : undefined}>
          <div class={css.headRow}>
          <button class={css.head} aria-expanded={open().includes(id())?"true":"false"} onClick={()=>toggleLayer(layer())}>
            <span class={[css.mark, css.markTone[kind()]]}>
              {kind()==="staged" ? <CircleCheck aria-hidden="true"/> : kind()==="unstaged" ? <PencilLine aria-hidden="true"/> : <GitCommitHorizontal aria-hidden="true"/>}
            </span>
            <span class={css.heading}>
              <span class={css.title}>{kind()==="staged" ? "스테이징" : kind()==="unstaged" ? "변경 사항" : layer().commit?.subject ?? ""}</span>
              <Show when={layer().commit} keyed>{commit=>
                <span class={css.sub}><span class={css.hash}>{commit.short}</span>{commit.author} · {when(commit.time)}</span>}
              </Show>
            </span>
            <Show when={!layer().commit}>
              <span class={css.stat}>
                <span class={css.count}>{layer().files?.length ?? 0}</span>
                <span class={css.meta}><Counts {...total(layer().files ?? [])}/></span>
              </span>
            </Show>
            <ChevronDown class={css.chevron} aria-hidden="true"/>
          </button>
          <Move paths={[]} label={to()==="stage" ? "모두 스테이지" : "모두 언스테이지"} class={css.move}/>
          </div>
          <Show when={open().includes(id())}>
            <div class={css.files}>
              {(()=>{ const loaded = () => filesOf(layer()); return <>
                <Show when={loaded()==="loading"}><div class={css.note}>읽는 중…</div></Show>
                <Show when={isProblem(loaded()) ? loaded() as GitProblem : null}>{p=><div class={css.note}>{problemText(p())}</div>}</Show>
                <Show when={Array.isArray(loaded()) && !(loaded() as GitFile[]).length}><div class={css.note}>바뀐 파일이 없어요.</div></Show>
                <For each={Array.isArray(loaded()) ? loaded() as GitFile[] : []} keyed={f=>fileId(layer().key,f)}>{f=>{
                  const fid = () => fileId(layer().key,f());
                  const patch = () => patches()[fid()] ?? "loading";
                  return <div class={css.fileBlock}>
                    <div class={css.fileRow} data-open={openFiles().includes(fid()) ? "yes" : undefined}>
                    <button class={css.file} aria-expanded={openFiles().includes(fid())?"true":"false"} onClick={()=>toggleFile(layer().key,f())} data-tip={CHANGE[f().change][1]}>
                      <span class={[css.letter, css.letterTone[f().change]]}>{CHANGE[f().change][0]}</span>
                      <span class={css.filePath}>{f().from ? f().from + " → " + f().path : f().path}</span>
                      <span class={css.meta}>
                        {f().binary ? "바이너리" : f().added===null ? "" : <Counts added={f().added ?? 0} removed={f().removed ?? 0}/>}
                      </span>
                    </button>
                    <Move paths={f().from ? [f().from!, f().path] : [f().path]}
                      label={to()==="stage" ? "스테이지" : "언스테이지"} class={css.fileMove}/>
                    </div>
                    <Show when={openFiles().includes(fid())}>
                      {f().binary ? <div class={css.note}>바이너리 파일이라 줄 단위로 보여줄 수 없어요.</div> :
                       f().change==="unmerged" ? <div class={css.note}>충돌 중인 파일이에요. 터미널이나 편집기에서 해결한 뒤 다시 보세요.</div> :
                       <>
                         <Show when={patch()==="loading"}><div class={css.note}>읽는 중…</div></Show>
                         <Show when={isProblem(patch()) ? patch() as GitProblem : null}>{p=><div class={css.note}>{problemText(p())}</div>}</Show>
                         {/* Not keyed: a refresh swaps the lines in place and keeps folded hunks. */}
                         <Show when={patch()!=="loading" && !isProblem(patch()) ? patch() as GitPatch : null}>{p=>
                           <Diff patch={p()} path={f().path} split={wide()}/>}
                         </Show>
                       </>}
                    </Show>
                  </div>;
                }}</For>
              </>; })()}
            </div>
          </Show>
        </section>
      </div>;
    }}</For>
    <div class={css.base}>
      <span class={css.level}><GitFork class={css.baseIcon} aria-hidden="true"/></span>
      <div class={css.baseCard} data-tip="이 브랜치에서 갈라진 뒤의 커밋만 위에 쌓여요">
        <Dropdown data-dropdown="quiet" aria-label="기준 브랜치" disabled={!props.canChooseBase}
          onChange={e=>props.chooseBase(e.currentTarget.value)}>
          <option value="" selected={!props.overview.base_chosen}>
            {props.overview.head.upstream ?? "기준 없음"}
          </option>
          <For each={props.overview.branches.filter(b=>!b.current && b.name!==props.overview.head.upstream)} keyed={b=>b.name}>{b=>
            <option value={b().name} selected={props.overview.base_chosen && props.overview.base===b().name}>{b().name}</option>}
          </For>
        </Dropdown>
        <Show when={props.overview.more_commits}><span>최근 50개</span></Show>
        <Show when={props.overview.base_problem}><span class={css.problem}>{problemText(props.overview.base_problem)}</span></Show>
      </div>
    </div>
    <Show when={!props.overview.layers.length}><div class={css.empty}>바뀐 내용이 없어요.</div></Show>
  </div>;
}
