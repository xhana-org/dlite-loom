import { createEffect, createSignal, For, Show } from "solid-js";
import { gitFiles, gitPatch, type GitFile, type GitLayer, type GitOverview, type GitPatch, type GitProblem, type LayerKey } from "../../services/git";
import { asProblem, CHANGE, layerId, problemText, when } from "../../shared/gitFormat";
import * as css from "./Stack.css";

type Loaded<T> = T | GitProblem | "loading";
const isProblem = (v:unknown): v is GitProblem => !!v && typeof v === "object" && "code" in v;
const fileId = (key:LayerKey, f:GitFile) => layerId(key) + "\u0000" + (f.from ?? "") + "\u0000" + f.path;

function Counts(props:{added:number; removed:number}) {
  return <><span class={css.plus}>+{props.added}</span> <span class={css.minus}>−{props.removed}</span></>;
}

function PatchView(props:{patch:GitPatch}) {
  return <div class={css.patch}>
    <For each={props.patch.hunks} fallback={<div class={css.note}>보여줄 줄이 없어요.</div>}>{h=><>
      <div class={css.hunkHead}>@@ −{h.old_start},{h.old_lines} +{h.new_start},{h.new_lines} @@ {h.section}</div>
      <For each={h.lines}>{l=>
        <div class={[css.line, css.lineTone[l.kind]]}>
          <span>{l.old ?? ""}</span><span>{l.new ?? ""}</span>
          <span>{l.kind==="added"?"+":l.kind==="removed"?"−":""}</span>
          <span>{l.kind==="no-newline"?"파일 끝에 줄바꿈 없음":l.text}</span>
        </div>}
      </For>
    </>}</For>
    <Show when={props.patch.truncated}><div class={css.note}>너무 길어서 앞부분만 보여요.</div></Show>
  </div>;
}

/** The change sets as floors: working tree on top, then the index, then commits down to the base. */
export function Stack(props:{overview:GitOverview; revision:number}) {
  const [open,setOpen] = createSignal<string[]>(["unstaged","staged"]);
  const [openFiles,setOpenFiles] = createSignal<string[]>([]);
  const [commitFiles,setCommitFiles] = createSignal<Record<string,Loaded<GitFile[]>>>({});
  const [patches,setPatches] = createSignal<Record<string,Loaded<GitPatch>>>({});
  // Which file each open patch belongs to, kept outside signals so a refresh can reload them.
  const shown = new Map<string,{key:LayerKey; file:GitFile}>();

  async function loadPatch(id:string, key:LayerKey, file:GitFile) {
    const root = props.overview.root;
    setPatches(all=>({...all,[id]:"loading"}));
    let next:Loaded<GitPatch>;
    try { next = await gitPatch(root,key,{path:file.path,from:file.from,untracked:file.change==="untracked"}); }
    catch(error){ next = asProblem(error); }
    if(shown.has(id))setPatches(all=>({...all,[id]:next}));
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

  return <div class={css.stack}>
    <For each={props.overview.layers} keyed={l=>layerId(l.key)}>{(layer,index)=>{
      const id = () => layerId(layer().key);
      const kind = () => layer().key.kind;
      return <div class={css.floor}>
        <span class={css.level} data-tip="층">{floors()-index()}</span>
        <section class={[css.card, css.tone[kind()]]}>
          <button class={css.head} aria-expanded={open().includes(id())?"true":"false"} onClick={()=>toggleLayer(layer())}>
            <span class={css.badge}>{kind()==="unstaged"?"작업 트리":kind()==="staged"?"스테이징":layer().commit?.short ?? ""}</span>
            <span class={css.title}>{kind()==="unstaged"?"커밋 안 한 변경":kind()==="staged"?"커밋 대기 (git add 됨)":layer().commit?.subject ?? ""}</span>
            <span class={css.meta}>
              <Show when={layer().commit} keyed fallback={<>{layer().files?.length ?? 0}개 파일 · <Counts {...total(layer().files ?? [])}/></>}>
                {commit=><>{commit.author} · {when(commit.time)}</>}
              </Show>
            </span>
          </button>
          <Show when={open().includes(id())}>
            <div class={css.files}>
              <Show when={filesOf(layer())} keyed>{loaded=>
                loaded==="loading" ? <div class={css.note}>읽는 중…</div> :
                isProblem(loaded) ? <div class={css.note}>{problemText(loaded)}</div> :
                <For each={loaded} keyed={f=>fileId(layer().key,f)} fallback={<div class={css.note}>바뀐 파일이 없어요.</div>}>{f=>{
                  const fid = () => fileId(layer().key,f());
                  return <>
                    <button class={css.file} aria-expanded={openFiles().includes(fid())?"true":"false"} onClick={()=>toggleFile(layer().key,f())} data-tip={CHANGE[f().change][1]}>
                      <span class={[css.letter, css.letterTone[f().change]]}>{CHANGE[f().change][0]}</span>
                      <span class={css.filePath}>{f().from ? f().from + " → " + f().path : f().path}</span>
                      <span class={css.meta}>
                        {f().binary ? "바이너리" : f().added===null ? "" : <Counts added={f().added ?? 0} removed={f().removed ?? 0}/>}
                      </span>
                    </button>
                    <Show when={openFiles().includes(fid())}>
                      {f().binary ? <div class={css.note}>바이너리 파일이라 줄 단위로 보여줄 수 없어요.</div> :
                       f().change==="unmerged" ? <div class={css.note}>충돌 중인 파일이에요. 터미널이나 편집기에서 해결한 뒤 다시 보세요.</div> :
                       <Show when={patches()[fid()] ?? "loading"} keyed>{patch=>
                         patch==="loading" ? <div class={css.note}>읽는 중…</div> :
                         isProblem(patch) ? <div class={css.note}>{problemText(patch)}</div> :
                         <PatchView patch={patch}/>}
                       </Show>}
                    </Show>
                  </>;
                }}</For>}
              </Show>
            </div>
          </Show>
        </section>
      </div>;
    }}</For>
    <div class={css.base}>
      <span class={css.level}>기준</span>
      <div class={css.baseCard}>
        <Show when={props.overview.base} fallback="기준 브랜치가 없어요. 위에서 기준을 고르면 이 브랜치에만 있는 커밋이 층으로 쌓여요.">
          {props.overview.base}{props.overview.base_chosen ? "" : " (현재 브랜치의 upstream)"}
          {props.overview.more_commits ? " · 최근 커밋 50개까지만 보여요" : ""}
          <Show when={props.overview.base_problem}>{" · " + problemText(props.overview.base_problem)}</Show>
        </Show>
      </div>
    </div>
    <Show when={!props.overview.layers.length}><div class={css.empty}>바뀐 내용이 없어요.</div></Show>
  </div>;
}
