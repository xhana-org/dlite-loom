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
import { runInNewTerminal } from "../../shared/state/terminalRun";
import {
  checkoutCommit, commitStaged, createBranch, gitFetch, ignorePath, removeWorktree, setGitBase, stageFiles, switchBranch, unstageFiles,
  type GitOverview,
} from "../../services/git";
import {
  branchFromRequest, cancelHistoryPage, gitCommitAction, gitOverviews, hasGitOverview,
  historyScopeOf, publishGitOverview, readGitOverview,
} from "./gitState";
import { asProblem } from "../../shared/gitFormat";
import { gitNotices } from "./notices";
import { Stack } from "./Stack";
import { Worktrees } from "./Worktrees";
import * as css from "./Git.css";

/** Refresh while the screen is shown, so agents' commits and edits appear as floors. */
const POLL_MS = 5_000;
/** A slow read is followed by a rest this many times as long, so a large repository is not read all the time. */
const REST = 10;
/** How often a shown screen tells the host it is there; the host decides whether a fetch is due. */
const FETCH_CHECK_MS = 30_000;
const EMPTY:GitOverview = {
  root:"", head:{branch:null,oid:null,upstream:null,ahead:0,behind:0}, branches:[], worktrees:[],
  base:null, history_base:null, base_chosen:false, base_problem:null, layers:[], more_commits:false, incoming:[],
};

/** Local git of the workspace picked in the sidebar: the user switches or creates the working
 * branch and picks the base the stack is measured against. */
export function Git(props:{active:boolean; folder:string|null; compact:boolean; bindBack:(back:()=>boolean)=>void}) {
  const folder = createMemo(() => props.folder, { name: "Git.folder" });
  const overview = createMemo(() => {
    const path = folder();
    return path ? gitOverviews()[path] ?? null : null;
  }, { name: "Git.overview" });
  /** The folder's first answer is still out: neither a repository nor "not one" yet. */
  const unread = () => { const path = folder(); return !!path && gitOverviews()[path] === undefined; };
  const [revision,setRevision] = createSignal(0);
  const [busy,setBusy] = createSignal(false);
  const [moving,setMoving] = createSignal<{ to:"stage"|"unstage"; paths:string[] }|null>(null);
  const [creating,setCreating] = createSignal(false);
  const [name,setName] = createSignal("");
  const [start,setStart] = createSignal("");
  const [message,setMessage] = createSignal("");
  // A latch read in the same tick as it is set, so it lives outside signals (SUI 1.1).
  let working = false;
  /** The quiet read in flight, which a user's request waits for instead of being dropped. */
  let reading: Promise<unknown> | null = null;
  let waiting = false;
  let target: string | null = null;
  let generation = 0;
  let again = false;
  /** A read took too long: only the user starts the next one. */
  let paused = false;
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
  const root = createMemo(() => overview()?.root ?? "", { name: "Git.root" });
  const manage = () => can("manage");

  /** Serialize writes and refreshes. A queued refresh always reads the latest folder. */
  async function act(request: () => Promise<GitOverview | null>, quiet = false): Promise<"ok"|"err"|"busy"> {
    const path = target, ticket = generation;
    if (!path) return "err";
    if (working) {
      if (quiet || !reading || waiting) return "busy";
      waiting = true;
      setBusy(() => true);
      await reading;
      waiting = false;
      // The folder it was asked for is gone: leave the shown one alone.
      if (ticket !== generation) {
        setBusy(() => false);
        if (again) { again = false; void refresh(true); }
        return "err";
      }
    }
    working = true;
    if (!quiet) setBusy(() => true);
    try {
      const next = await request();
      if (ticket !== generation) return "err";
      publishGitOverview(path, next);
      paused = false;
      setRevision(n => n + 1);
      if (!quiet) clearNotice("git", undefined, "git");
      return "ok";
    } catch (error) {
      if (ticket === generation) {
        paused = asProblem(error).code === "GIT_TIMEOUT";
        if (paused) { postNotice(gitNotices.paused(() => void refresh())); return "err"; }
        if (!hasGitOverview(path)) publishGitOverview(path, null);
        if (error !== "OFFLINE" && currentStatus().link === "open") postNotice(gitNotices.problem(error));
      }
      return "err";
    } finally {
      working = false;
      if (!quiet) setBusy(() => false);
      if (again && !waiting) { again = false; void refresh(); }
    }
  }

  async function refresh(quiet = false) {
    const path = target;
    if (!path || quiet && paused) return;
    if (working) { again = true; return; }
    const run = act(() => readGitOverview(path), quiet);
    if (quiet) reading = run;
    await run;
    if (reading === run) reading = null;
  }

  const [fetching,setFetching] = createSignal(false);
  /** Why the last fetch failed: an unasked one says so only on the refresh button. */
  const [fetchFailed,setFetchFailed] = createSignal<string|null>(null);
  let remote: { root:string; asked:boolean } | null = null;

  /** Beside `act`, so a slow remote never holds up a commit. */
  async function fetchRemote(r:string, asked:boolean) {
    if (remote?.root === r) {
      if (asked) { remote.asked = true; setFetching(() => true); }
      return;
    }
    const run = remote = { root:r, asked };
    setFetching(() => asked);
    try {
      const fetched = await gitFetch(r, !asked);
      if (remote !== run || !fetched) return;
      setFetchFailed(() => null);
      clearNotice("git", undefined, "git-fetch");
      void refresh(true);
    } catch (error) {
      if (remote !== run || error === "OFFLINE") return;
      const notice = gitNotices.fetchProblem(error, () => fetchInTerminal(r));
      setFetchFailed(() => notice.summary);
      if (run.asked) postNotice(notice);
    } finally {
      if (remote === run) { remote = null; setFetching(() => false); }
    }
  }
  /** Shows the workspace's new terminal tab at once: git may ask to sign in there. */
  function fetchInTerminal(r:string) {
    const show = runInNewTerminal({ command:"git fetch", done:ok => {
      if (!ok || root() !== r) return;
      setFetchFailed(() => null);
      void refresh(true);
    } });
    if (!show) return;
    clearNotice("git", undefined, "git-fetch");
    show();
  }
  /** What the user asks for: the local state at once, and the remote's when its answer is in. */
  function refreshAll() {
    const r = root();
    if (r && manage()) void fetchRemote(r, true);
    return refresh();
  }
  createEffect(root, () => () => {
    remote = null;
    setFetching(() => false);
    setFetchFailed(() => null);
  });
  createEffect(() => props.active && manage() ? root() : "", r => {
    if (!r) return;
    const check = () => { if (document.visibilityState === "visible") void fetchRemote(r, false); };
    check();
    const clock = window.setInterval(check, FETCH_CHECK_MS);
    return () => clearInterval(clock);
  });

  createEffect(() => props.active && can("view") ? folder() : null, path => {
    target = path;
    again = false;
    paused = false;
    if (!path) return;
    // Quiet like the poll: `busy` is for what the user asked for, not for showing another folder (UI 4-7).
    let clock = 0, left = false;
    async function poll() {
      const start = performance.now();
      if (document.visibilityState === "visible") await refresh(true);
      if (!left) clock = window.setTimeout(poll, Math.max(POLL_MS, (performance.now() - start) * REST));
    }
    void poll();
    const release = registerPullRefresh(refreshAll);
    return () => {
      generation++;
      target = null;
      again = false;
      clearNotice("git", undefined, "git");
      release();
      left = true;
      clearTimeout(clock);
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
  async function move(to:"stage"|"unstage", paths:string[]) {
    const r = root();
    if(!r || !manage() || busy())return;
    setMoving(()=>({ to, paths }));
    try {
      await act(()=>(to==="stage" ? stageFiles : unstageFiles)(r,paths));
    } finally {
      setMoving(()=>null);
    }
  }
  async function ignore(path:string) {
    const r = root();
    if(r && manage() && !busy())await act(()=>ignorePath(r,path));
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

  const syncTip = () => {
    const h = head();
    if (!h?.upstream) return "";
    const parts: string[] = [];
    if (h.ahead) parts.push(`${h.ahead}개 앞섬 (push 필요)`);
    if (h.behind) parts.push(`${h.behind}개 뒤처짐 (pull 필요)`);
    return `${h.upstream} · ${parts.join(", ")}`;
  };
  const CommitForm = () => (
    <form class={css.commit} onSubmit={e=>{ e.preventDefault(); void commit(); }}>
      <input class={css.message} aria-label="커밋 메시지" spellcheck={false} autocomplete="off"
        placeholder={staged() ? "커밋 메시지" : "스테이징된 변경이 없어요"} value={message()}
        onInput={e=>setMessage(()=>e.currentTarget.value)}/>
      <button type="submit" class={css.commitButton} disabled={busy() || !staged() || !message().trim()}>Commit</button>
    </form>
  );

  return <div class={css.screen}>
    <Show when={can("view")} fallback={<p class={css.empty}>이 기기에는 Git 화면을 볼 권한이 없어요.</p>}>
     <div class={css.body}>
      <div class={css.headerWrap}>
        <Show when={overview()}>
          <header class={css.header}>
            <div class={css.bar}>
              <CompactDropdown variant="quiet" class={css.branch} label="작업 브랜치"
                icon={<GitBranch aria-hidden="true"/>}
                options={branchOptions()} value={head()?.branch ?? ""}
                disabled={!manage() || busy()} pick={switchTo}/>
              <Show when={head()?.upstream && (head()?.ahead || head()?.behind)}>
                <span class={css.sync} data-tip={syncTip()}>
                  <Show when={head()?.ahead}><span>↑ {head()?.ahead}</span></Show>
                  <Show when={head()?.behind}><span>↓ {head()?.behind}</span></Show>
                </span>
              </Show>
              <Show when={manage() && !props.compact}>
                <CommitForm />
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
                <button type="button" class={`${css.tool} ${css.refreshTool}`} aria-label="새로 고침"
                  data-tip={fetchFailed() ? `새로 고침 · ${fetchFailed()}` : "새로 고침"}
                  disabled={busy() || fetching()} onClick={()=>void refreshAll()}>
                  <RotateCw aria-hidden="true" class={busy() || fetching() ? css.spinning : undefined}/>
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
        <div class={css.noticeOverlay}>
          <NoticeSlot slot="git" />
        </div>
      </div>
      <Show when={overview()} fallback={
        <p class={css.empty}>{props.folder ? unread() ? "" : "Git 저장소가 아니에요" : "사이드바에서 워크스페이스를 고르세요"}</p>}>
        {/* Not keyed: a refresh keeps the open floors and selected diff. */}
        {_ => <Stack overview={overview() ?? EMPTY} revision={revision()} compact={props.compact} active={props.active}
          bindBack={props.bindBack} moving={moving()} move={manage() ? move : undefined} ignore={manage() ? ignore : undefined} />}
      </Show>
      <Show when={overview() && manage() && props.compact}>
        <footer class={css.mobileCommitBar}>
          <CommitForm />
        </footer>
      </Show>
     </div>
    </Show>
  </div>;
}
