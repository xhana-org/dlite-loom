import FolderOpen from "@lucide/solid/icons/folder-open";
import GitBranch from "@lucide/solid/icons/git-branch";
import Download from "@lucide/solid/icons/download";
import Play from "@lucide/solid/icons/play";
import Users from "@lucide/solid/icons/users";
import { createEffect, createMemo, createSignal, onSettled, Show } from "solid-js";
import { CompactDropdown } from "../../../shared/components/CompactDropdown";
import { gitOverview, switchBranch, type GitOverview } from "../../../services/git";
import { can } from "../../../services/host";
import { pickWorkspaceFolder } from "../../../shared/components/FolderPicker";
import { asProblem, problemText } from "../../../shared/gitFormat";
import type { ChatRole } from "../../../services/agents";
import { roleLabel, STANDALONE, standaloneLabel } from "../../../shared/state/agentLabels";
import * as css from "./StartPanel.css";

/** What a new session starts with: the worktree's branch, the role, the agent and its model. The
 * agent starts empty; the role goes in front of the first message sent to it. An agent that is not
 * installed opens the model dialog, which installs it. */
export function StartPanel(props:{
  folder:string|null; active:boolean; disabled:boolean; ready:boolean;
  roles:ChatRole[];
  /** None until the user picks one, which starting asks for. */
  role:string|undefined;
  pickRole:(key:string)=>void;
  provider?:string; model:string; openModels:()=>void; start:()=>void;
  /** The picked agent is installed. */
  installed:boolean;
  onError:(message:string)=>void;
  openProject?:(path:string,name:string)=>void;
}){
  const [overview,setOverview]=createSignal<GitOverview|null>(null);
  const [switching,setSwitching]=createSignal(false);
  const [flowing,setFlowing]=createSignal(false);
  let modelViewport:HTMLSpanElement|undefined;
  let modelSample:HTMLSpanElement|undefined;
  function measureModel(){
    if(!modelViewport||!modelSample)return;
    setFlowing(()=>modelSample!.offsetWidth>modelViewport!.clientWidth+1);
  }
  onSettled(()=>{
    const observer=new ResizeObserver(measureModel);
    if(modelViewport)observer.observe(modelViewport);
    if(modelSample)observer.observe(modelSample);
    measureModel();
    return ()=>observer.disconnect();
  });
  createEffect(()=>[props.active,props.provider,props.model] as const,([active])=>{
    if(active)requestAnimationFrame(measureModel);
    else setFlowing(()=>false);
  });
  const locals=createMemo(()=>overview()?.branches.filter(b=>!b.remote)??[]);
  const branchOptions=createMemo(()=>{
    const items=locals().map(b=>({value:b.name,label:b.name}));
    if(!head()?.branch)items.unshift({value:"",label:`detached ${head()?.oid?.slice(0,7)??""}`});
    return items;
  });
  const roleOptions=createMemo(()=>[
    ...props.role===undefined?[{value:"",label:"선택 없음"}]:[],
    {value:STANDALONE,label:standaloneLabel},
    ...props.roles.map(r=>({value:r.key,label:roleLabel(r.key)})),
  ]);
  function show(next:GitOverview|null){
    setOverview(()=>next);
  }
  // Read again whenever the panel shows: the branch may have moved in the Git screen or the shell.
  createEffect(()=>[props.active,props.folder] as const,([active,folder])=>{
    if(active)void gitOverview(folder).then(show,()=>show(null));
  });
  async function switchTo(branch:string){
    const root=overview()?.root;
    if(!root||!branch||switching())return;
    setSwitching(()=>true);
    try{show(await switchBranch(root,branch))}
    catch(error){props.onError(problemText(asProblem(error)))}
    finally{setSwitching(()=>false)}
  }
  const head=()=>overview()?.head;
  /** The project this terminal works in: its repository's root, else the workspace's folder. */
  const root=()=>overview()?.root||props.folder;
  const rootName=()=>root()?.split(/[\\/]/).filter(Boolean).pop()??"홈 폴더";
  /** Another folder is another project: it opens as a new workspace, this terminal stays. */
  async function changeProject(){
    const picked=await pickWorkspaceFolder().catch(()=>{props.onError("폴더를 고르지 못했습니다.");return null});
    if(!picked)return;
    const [path,name]=picked;
    const same=(a:string|null|undefined)=>!!a&&a.replace(/[\\/]+$/,"").toLowerCase()===path.replace(/[\\/]+$/,"").toLowerCase();
    if(!same(props.folder)&&!same(overview()?.root))props.openProject?.(path,name);
  }
  return <div class={css.panel}>
    <div class={css.row}>
      <Show when={can("manage")&&props.openProject} fallback={
        <span class={css.project} data-tip={root()??undefined}><FolderOpen aria-hidden="true"/>{rootName()}</span>}>
        <button class={css.project} data-tip={(root()??"홈 폴더")+" · 다른 폴더는 새 워크스페이스로 열기"}
          disabled={props.disabled} onClick={()=>void changeProject()}><FolderOpen aria-hidden="true"/>{rootName()}</button>
      </Show>
      <Show when={overview()} fallback={
        <span class={css.branchEmpty}><GitBranch aria-hidden="true"/>Git 저장소 아님</span>}>
        <CompactDropdown variant="quiet" label="작업 브랜치" icon={<GitBranch aria-hidden="true"/>}
          options={branchOptions()} value={head()?.branch??""}
          disabled={!can("manage")||props.disabled||switching()}
          pick={branch=>void switchTo(branch)} />
        <Show when={head()?.upstream}>
          <span class={css.muted}>↑{head()?.ahead??0} ↓{head()?.behind??0}</span>
        </Show>
      </Show>
    </div>
    <div class={css.controls}>
      <div class={css.modelBar}>
        <CompactDropdown variant="quiet" class={css.roleChip} label="역할" sheetIcon={<Users aria-hidden="true"/>}
          options={roleOptions()} value={props.role??""}
          disabled={props.disabled}
          pick={role=>{if(role)props.pickRole(role)}} />
        <button class={css.model} data-flow={props.active&&flowing()?"yes":undefined}
          disabled={props.disabled} aria-haspopup="dialog" onClick={()=>props.openModels()}>
          <span ref={el=>{modelViewport=el;}} class={css.modelViewport}>
            <span class={css.modelTrack}>
              <span ref={el=>{modelSample=el;}} class={css.modelCopy}>
                <Show when={props.provider}>
                  <span class={css.provider}>{props.provider} · </span>
                </Show>
                {props.model||"모델 없음"}
              </span>
              <Show when={props.active&&flowing()}>
                <span class={css.modelCopy} aria-hidden="true">
                  <Show when={props.provider}>
                    <span class={css.provider}>{props.provider} · </span>
                  </Show>
                  {props.model||"모델 없음"}
                </span>
              </Show>
            </span>
          </span>
        </button>
      </div>
      <Show when={props.installed} fallback={
        <button class={css.start} disabled={props.disabled} onClick={()=>props.openModels()}><Download aria-hidden="true"/> 설치 필요</button>}>
        <button class={css.start} aria-label="시작" disabled={props.disabled||!props.ready} onClick={()=>props.start()}>
          <Play aria-hidden="true"/><span class={css.startLabel}>시작</span>
        </button>
      </Show>
    </div>
  </div>;
}
