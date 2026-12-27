import Check from "@lucide/solid/icons/check";
import GitBranch from "@lucide/solid/icons/git-branch";
import GitBranchPlus from "@lucide/solid/icons/git-branch-plus";
import RotateCw from "@lucide/solid/icons/rotate-cw";
import X from "@lucide/solid/icons/x";
import { createEffect, createMemo, createSignal, Show } from "solid-js";
import { CompactDropdown } from "../../shared/components/CompactDropdown";
import { NoticeSlot } from "../../shared/components/NoticeSlot";
import { can, currentStatus } from "../../services/host";
import { clearNotice, postNotice } from "../../shared/interactions/notices";
import { registerPullRefresh } from "../../shared/interactions/pullRefresh";
import {
  checkoutCommit, commitStaged, createBranch, removeWorktree, setGitBase, stageFiles, switchBranch, unstageFiles,
  type GitOverview,
} from "../../services/git";
import {
  branchFromRequest, cancelHistoryPage, gitCommitAction, gitOverviews, hasGitOverview,
  historyScopeOf, publishGitOverview, readGitOverview,
} from "./gitState";
import { gitNotices } from "./notices";
import { Stack } from "./Stack";
import { Worktrees } from "./Worktrees";
import * as css from "./Git.css";

/** Refresh while the screen is shown, so agents' commits and edits appear as floors. */
const POLL_MS = 5_000;
const EMPTY:GitOverview = {
  root:"", head:{branch:null,oid:null,upstream:null,ahead:0,behind:0}, branches:[], worktrees:[],
  base:null, history_base:null, base_chosen:false, base_problem:null, layers:[], more_commits:false,
};

/** Local git of the workspace picked in the sidebar: the user switches or creates the working
 * branch and picks the base the stack is measured against. */
export function Git(props:{active:boolean; folder:string|null; compact:boolean; bindBack:(back:()=>boolean)=>void}) {
  const folder = createMemo(() => props.folder, { name: "Git.folder" });
  const overview = createMemo(() => {
    const path = folder();
    return path ? gitOverviews()[path] ?? null : null;
  }, { name: "Git.overview" });
  const [revision,setRevision] = createSignal(0);
  const [busy,setBusy] = createSignal(false);
  const [creating,setCreating] = createSignal(false);
  const [name,setName] = createSignal("");
  const [start,setStart] = createSignal("");
  const [message,setMessage] = createSignal("");
  // A latch read in the same tick as it is set, so it lives outside signals (SUI 1.1).
  let working = false;
  let target: string | null = null;
  let generation = 0;
  let again = false;
  let nameInput:HTMLInputElement|undefined;

  const locals = createMemo(()=>overview()?.branches.filter(b=>!b.remote) ?? [],{name:"Git.locals"});
  const remotes = createMemo(()=>overview()?.branches.filter(b=>b.remote) ?? [],{name:"Git.remotes"});
  const head = () => overview()?.head;
  const branchOptions = createMemo(()=>{
    const items = locals().map(b=>({value:b.name,label:b.name}));
    if(!head()?.branch)items.unshift({value:"",label:head()?.oid?.slice(0,7) ?? "브랜치 없음"});
    return items;
  },{name:"Git.branchOptions"});
  const startOptions = createMemo(() => {
    const base = [
      { value: "", label: `${head()?.branch ?? "현재 위치"}에서` },
      ...[...locals(), ...remotes()].filter(b => !b.current).map(b => ({ value: b.name, label: `${b.name}에서` })),
    ];
    const picked = start();
    if (picked && !base.some(opt => opt.value === picked)) {
      base.unshift({ value: picked, label: `커밋 ${picked.slice(0, 7)}에서` });
    }
    return base;
  }, { name: "Git.startOptions" });
  const root = () => overview()?.root ?? "";
  const manage = () => can("manage");

  /** Serialize writes and refreshes. A queued refresh always reads the latest folder. */
  async function act(request: () => Promise<GitOverview | null>, quiet = false): Promise<"ok"|"err"|"busy"> {
    if (working) return "busy";
    const path = target, ticket = generation;
    if (!path) return "err";
    working = true;
    if (!quiet) setBusy(() => true);
    try {
      const next = await request();
      if (ticket !== generation) return "err";
      publishGitOverview(path, next);
      setRevision(n => n + 1);
      clearNotice("git", undefined, "git");
      return "ok";
    } catch (error) {
      if (ticket === generation) {
        if (!hasGitOverview(path)) publishGitOverview(path, null);
        if (error !== "OFFLINE" && currentStatus().link === "open") postNotice(gitNotices.problem(error));
      }
      return "err";
    } finally {
      working = false;
      setBusy(() => false);
      if (again) { again = false; void refresh(); }
    }
  }

  async function refresh(quiet = false) {
    const path = target;
    if (!path) return;
    if (working) { again = true; return; }
    await act(() => readGitOverview(path), quiet);
  }

  createEffect(() => props.active && can("view") ? folder() : null, path => {
    target = path;
    again = false;
    if (!path) return;
    void refresh();
    const release = registerPullRefresh(() => refresh());
    const clock = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh(true);
    }, POLL_MS);
    return () => {
      generation++;
      target = null;
      again = false;
      release();
      clearInterval(clock);
    };
  });
  const scope = createMemo(() => {
    const ov = overview();
    return props.active && can("view") && ov ? historyScopeOf(ov) : null;
  }, { name: "Git.scope" });
  createEffect(scope, () => { return cancelHistoryPage; });

  function switchTo(branch:string) {
    const r = root();
    if(r && branch && branch!==head()?.branch)void act(()=>switchBranch(r,branch));
  }
  function chooseBase(value:string) {
    const r = root();
    if(r && manage())void act(()=>setGitBase(r,value||null));
  }

  let handledBranchSeq = 0;
  createEffect(() => ({ req: branchFromRequest(), curRoot: root(), canManage: manage() }), ({ req, curRoot, canManage }) => {
    if (!req || req.seq === handledBranchSeq || !curRoot || req.root !== curRoot || !canManage) return;
    handledBranchSeq = req.seq;
    setStart(() => req.start);
    setCreating(() => true);
    queueMicrotask(() => nameInput?.focus());
  });

  let handledActionSeq = 0;
  createEffect(() => ({ req: gitCommitAction(), curRoot: root(), canManage: manage() }), ({ req, curRoot, canManage }) => {
    if (!req || req.seq === handledActionSeq || !curRoot || req.root !== curRoot || !canManage) return;
    handledActionSeq = req.seq;
    if (req.kind === "set-base") void act(() => setGitBase(curRoot, req.oid));
    else if (req.kind === "checkout") void act(() => checkoutCommit(curRoot, req.oid));
  });
  const staged = () => overview()?.layers.some(l=>l.key.kind==="staged") ?? false;
  function move(to:"stage"|"unstage", paths:string[]) {
    const r = root();
    if(r && manage())void act(()=>(to==="stage" ? stageFiles : unstageFiles)(r,paths));
  }
  async function commit() {
    const r = root(), text = message().trim();
    if(!r || !text || !staged() || !manage())return;
    if (await act(()=>commitStaged(r,text)) === "ok") setMessage(()=>"");
  }
  function removeTree(folder:string) {
    const r = root();
    if(r && manage())void act(()=>removeWorktree(r,folder));
  }
  function openCreate(next:boolean) {
    setCreating(()=>next);
    if(next)queueMicrotask(()=>nameInput?.focus());
    else { setName(()=>""); setStart(()=>""); }
  }
  async function create() {
    const r = root(), branch = name().trim(), from = start() || head()?.branch || head()?.oid || "";
    if(!r || !branch || !from)return;
    if (await act(()=>createBranch(r,branch,from)) === "ok") openCreate(false);
  }

  return <div class={css.screen}>
    <Show when={can("view")} fallback={<p class={css.empty}>이 기기에는 Git 화면을 볼 권한이 없어요.</p>}>
     <div class={css.body}>
      <Show when={overview()} fallback={
        <p class={css.empty}>{props.folder ? busy() ? "" : "Git 저장소가 아니에요" : "사이드바에서 워크스페이스를 고르세요"}</p>}>
        <header class={css.header}>
          <div class={css.bar}>
            <CompactDropdown variant="quiet" class={css.branch} label="작업 브랜치"
              icon={<GitBranch aria-hidden="true"/>}
              options={branchOptions()} value={head()?.branch ?? ""}
              disabled={!manage() || busy()} pick={switchTo}/>
            <Show when={head()?.upstream && (head()?.ahead || head()?.behind)}>
              <span class={css.sync} data-tip={head()?.upstream ?? ""}>
                <Show when={head()?.ahead}>↑{head()?.ahead}</Show>
                <Show when={head()?.behind}> ↓{head()?.behind}</Show>
              </span>
            </Show>
            <Show when={manage()}>
              <form class={css.commit} onSubmit={e=>{ e.preventDefault(); void commit(); }}>
                <input class={css.message} aria-label="커밋 메시지" spellcheck={false} autocomplete="off"
                  placeholder={staged() ? "커밋 메시지" : "스테이징된 변경이 없어요"} value={message()}
                  onInput={e=>setMessage(()=>e.currentTarget.value)}/>
                <button type="submit" class={css.commitButton} disabled={busy() || !staged() || !message().trim()}>Commit</button>
              </form>
            </Show>
            <div class={css.tools}>
              <Show when={manage()}>
                <button type="button" class={css.tool} aria-label="새 브랜치" data-tip="새 브랜치"
                  aria-pressed={creating() ? "true" : "false"} onClick={()=>openCreate(!creating())}>
                  <GitBranchPlus aria-hidden="true"/>
                </button>
              </Show>
              <Worktrees class={css.tool} trees={overview()?.worktrees ?? []} busy={busy()}
                remove={manage() ? removeTree : undefined}/>
              <button type="button" class={`${css.tool} ${css.refreshTool}`} aria-label="새로 고침" data-tip="새로 고침"
                disabled={busy()} onClick={()=>void refresh()}>
                <RotateCw aria-hidden="true" class={busy() ? css.spinning : undefined}/>
              </button>
            </div>
          </div>
          <Show when={creating()}>
            <form class={css.create} onSubmit={e=>{ e.preventDefault(); void create(); }}>
              <input ref={el=>{ nameInput = el; }} class={css.name} aria-label="새 브랜치 이름" placeholder="새 브랜치 이름"
                spellcheck={false} autocomplete="off" value={name()} onInput={e=>setName(()=>e.currentTarget.value)}
                onKeyDown={e=>{ if(e.key==="Escape")openCreate(false); }}/>
              <CompactDropdown variant="quiet" label="시작점" sheetIcon={<GitBranch aria-hidden="true"/>}
                options={startOptions()} value={start()}
                disabled={busy()} pick={value=>setStart(()=>value)}/>
              <button type="submit" class={css.confirm} aria-label="만들고 전환" data-tip="만들고 전환" disabled={busy() || !name().trim()}>
                <Check aria-hidden="true"/>
              </button>
              <button type="button" class={css.tool} aria-label="닫기" onClick={()=>openCreate(false)}>
                <X aria-hidden="true"/>
              </button>
            </form>
          </Show>
        </header>
      </Show>
      <NoticeSlot slot="git" />
      <Show when={overview()}>
        {/* Not keyed: a refresh keeps the open floors and selected diff. */}
        {_ => <Stack overview={overview() ?? EMPTY} revision={revision()} compact={props.compact} active={props.active}
          bindBack={props.bindBack} canChooseBase={manage() && !busy()} chooseBase={chooseBase}
          move={manage() ? move : undefined} />}
      </Show>
     </div>
    </Show>
  </div>;
}
