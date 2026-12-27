import ChevronDown from "@lucide/solid/icons/chevron-down";
import ChevronLeft from "@lucide/solid/icons/chevron-left";
import CircleCheck from "@lucide/solid/icons/circle-check";
import GitCommitHorizontal from "@lucide/solid/icons/git-commit-horizontal";
import GitFork from "@lucide/solid/icons/git-fork";
import PencilLine from "@lucide/solid/icons/pencil-line";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { CompactDropdown } from "../../shared/components/CompactDropdown";
import { Diff } from "../../shared/components/Diff";
import { activeHost } from "../../services/host";
import { openMenu } from "../../shared/interactions/contextMenu";
import { canPullFrom, followHorizontalDrag, framePull, settlesOpen } from "../../shared/interactions/horizontalPull";
import { buildGitCommitMenu } from "../../shared/interactions/menus";
import { press } from "../../shared/interactions/press";
import {
  focusedGitLayer,
  historyScopeOf,
  layersWithHistory,
  loadingMoreScope,
  loadMoreCommits,
  MAX_LOADED_COMMITS,
  requestBranchFrom,
  requestGitCommitAction,
  setActiveGitLayer,
} from "./gitState";
import { gitFiles, gitPatch, type GitFile, type GitLayer, type GitOverview, type GitPatch, type GitProblem, type LayerKey } from "../../services/git";
import { asProblem, CHANGE, layerId, problemText, when } from "../../shared/gitFormat";
import * as css from "./Stack.css";

type Loaded<T> = T | GitProblem | "loading";
type Selection = { id: string; key: LayerKey; file: GitFile };

const isProblem = (v: unknown): v is GitProblem => !!v && typeof v === "object" && "code" in v;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const fileId = (key: LayerKey, f: GitFile) => layerId(key) + "\u0000" + (f.from ?? "") + "\u0000" + f.path;

function Counts(props: { added: number; removed: number }) {
  return <><span class={css.plus}>+{props.added}</span> <span class={css.minus}>−{props.removed}</span></>;
}

/**
 * Git change sets and single vertical diff viewer:
 * - Desktop: left scrollable list of floors/files, right dedicated unified vertical diff pane.
 * - Mobile: list page with a preview-style horizontal swipe drawer into the unified vertical diff page.
 */
export function Stack(props: {
  overview: GitOverview;
  revision: number;
  compact: boolean;
  active: boolean;
  bindBack: (back: () => boolean) => void;
  canChooseBase: boolean;
  chooseBase: (base: string) => void;
  /** Stage or unstage files' paths (none: every change); absent where this device may not change the repository. */
  move?: (to: "stage" | "unstage", paths: string[]) => void;
}) {
  const [open, setOpen] = createSignal<string[]>(["unstaged", "staged"]);
  const [selected, setSelected] = createSignal<Selection | null>(null);
  const [diffOpen, setDiffOpen] = createSignal(false);
  const [commitFiles, setCommitFiles] = createSignal<Record<string, Loaded<GitFile[]>>>({});
  const [patches, setPatches] = createSignal<Record<string, Loaded<GitPatch>>>({});
  /** Plain mirrors outside signals so effect/async handlers never read signals untracked (UI 4-2, 4-6). */
  let currentSel: Selection | null = null;
  let patchCache: Record<string, Loaded<GitPatch>> = {};
  let commitFileCache: Record<string, Loaded<GitFile[]>> = {};
  let handledFocusSeq = 0;
  let repository = 0;
  let pendingPick: string | undefined;
  let listEl!: HTMLDivElement;

  const history = createMemo(() => layersWithHistory(props.overview), { name: "Stack.history" });
  const isLoadingMore = createMemo(() => loadingMoreScope() === historyScopeOf(props.overview), { name: "Stack.isLoadingMore" });

  function setCurrentSel(next: Selection | null) {
    currentSel = next;
    setSelected(() => next);
  }
  function putCommitFiles(oid: string, value: Loaded<GitFile[]>) {
    commitFileCache = { ...commitFileCache, [oid]: value };
    setCommitFiles(() => commitFileCache);
  }
  function clearCommitFiles() {
    commitFileCache = {};
    setCommitFiles(() => commitFileCache);
  }
  function putPatch(id: string, value: Loaded<GitPatch>) {
    patchCache = { ...patchCache, [id]: value };
    setPatches(() => patchCache);
  }
  function clearPatches() {
    patchCache = {};
    setPatches(() => patchCache);
  }

  const baseOptions = createMemo(() => [
    { value: "", label: props.overview.head.upstream ?? "기준 없음" },
    ...props.overview.branches
      .filter(b => !b.current && b.name !== props.overview.head.upstream)
      .map(b => ({ value: b.name, label: b.name })),
  ], { name: "Stack.baseOptions" });

  props.bindBack(() => {
    if (!props.active || !props.compact || !diffOpen()) return false;
    setDiffOpen(() => false);
    return true;
  });

  // Reset mobile drawer & cached commit files when switching repository.
  createEffect(() => props.overview.root, () => {
    if (listEl) listEl.scrollTop = 0;
    setCurrentSel(null);
    setDiffOpen(() => false);
    clearCommitFiles();
    clearPatches();
    setOpen(() => ["unstaged", "staged"]);
    return () => { repository++; };
  });
  createEffect(() => [props.active, props.compact, historyScopeOf(props.overview)] as const, () => {
    pendingPick = undefined;
  });

  async function loadPatch(root: string, sel: Selection) {
    if (!root || sel.file.binary || sel.file.change === "unmerged") return;
    if (!(sel.id in patchCache)) putPatch(sel.id, "loading");
    let next: Loaded<GitPatch>;
    try {
      next = await gitPatch(root, sel.key, {
        path: sel.file.path,
        from: sel.file.from,
        untracked: sel.file.change === "untracked",
      });
    } catch (error) {
      next = asProblem(error);
    }
    if (currentSel === sel && !same(patchCache[sel.id], next)) {
      putPatch(sel.id, next);
    }
  }

  async function loadCommit(root: string, oid: string) {
    const ticket = repository;
    putCommitFiles(oid, "loading");
    let next: Loaded<GitFile[]>;
    try { next = await gitFiles(root, { kind: "commit", oid }); }
    catch (error) { next = asProblem(error); }
    if (ticket !== repository) return;
    putCommitFiles(oid, next);
    if (pendingPick === oid && Array.isArray(next) && next[0]) {
      selectFile({ kind: "commit", oid }, next[0], root, false);
    }
  }

  // Sync when the user clicks a commit/layer in the Sidebar's GitGraph (UI 1-2, 1-3).
  createEffect(
    () => ({ focus: focusedGitLayer(), root: props.overview.root, allLayers: history().layers, compact: props.compact }),
    ({ focus, root, allLayers, compact }) => {
      if (!focus || focus.seq === handledFocusSeq || focus.root !== root) return;
      handledFocusSeq = focus.seq;
      pendingPick = !compact && focus.key.kind === "commit" ? focus.key.oid : undefined;
      const targetId = layerId(focus.key);
      setOpen(list => list.includes(targetId) ? list : [...list, targetId]);
      if (focus.key.kind === "commit") {
        const oid = focus.key.oid;
        const cached = commitFileCache[oid];
        if (!cached) {
          void loadCommit(root, oid);
        } else if (Array.isArray(cached) && cached[0] && !compact) {
          selectFile(focus.key, cached[0], root, compact);
        }
      } else {
        const target = allLayers.find(l => layerId(l.key) === targetId);
        if (target?.files?.[0] && !compact) {
          selectFile(focus.key, target.files[0], root, compact);
        }
      }
      const ticket = repository;
      requestAnimationFrame(() => {
        if (ticket !== repository || focus.seq !== handledFocusSeq) return;
        const card = listEl?.querySelector<HTMLElement>(`section[data-layer-id="${CSS.escape(targetId)}"]`);
        card?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      });
    },
  );

  // Reload the selected working-tree/index file's patch on refresh, or clear if it disappeared.
  createEffect(
    () => ({ rev: props.revision, root: props.overview.root, layers: history().layers }),
    ({ root, layers }) => {
      const cur = currentSel;
      if (!cur) return;
      if (cur.key.kind === "commit") {
        const oid = cur.key.oid;
        const stillThere = layers.some(l => l.key.kind === "commit" && l.key.oid === oid);
        if (!stillThere) { setCurrentSel(null); setDiffOpen(() => false); }
        return;
      }
      const layer = layers.find(l => l.key.kind === cur.key.kind);
      const updated = layer?.files?.find(f => f.path === cur.file.path && f.from === cur.file.from);
      if (updated) {
        const nextSel: Selection = { id: fileId(cur.key, updated), key: cur.key, file: updated };
        setCurrentSel(nextSel);
        void loadPatch(root, nextSel);
        return;
      }
      // If staged/unstaged moved the file to the opposite working layer, follow it cleanly.
      const otherKind = cur.key.kind === "unstaged" ? "staged" : "unstaged";
      const otherLayer = layers.find(l => l.key.kind === otherKind);
      const moved = otherLayer?.files?.find(f => f.path === cur.file.path && f.from === cur.file.from);
      if (moved) {
        const nextKey: LayerKey = { kind: otherKind };
        const nextSel: Selection = { id: fileId(nextKey, moved), key: nextKey, file: moved };
        setCurrentSel(nextSel);
        void loadPatch(root, nextSel);
        return;
      }
      setCurrentSel(null);
      setDiffOpen(() => false);
    },
  );

  function toggleLayer(layer: GitLayer) {
    pendingPick = undefined;
    const id = layerId(layer.key);
    const opening = !open().includes(id);
    setOpen(list => opening ? [...list, id] : list.filter(x => x !== id));
    setActiveGitLayer(props.overview.root, layer.key);
    if (opening && layer.key.kind === "commit" && !(layer.key.oid in commitFileCache)) {
      void loadCommit(props.overview.root, layer.key.oid);
    }
  }

  function selectFile(key: LayerKey, file: GitFile, root: string, compact: boolean) {
    pendingPick = undefined;
    const id = fileId(key, file);
    const sel: Selection = { id, key, file };
    setCurrentSel(sel);
    setActiveGitLayer(root, key);
    if (compact) setDiffOpen(() => true);
    if (file.binary || file.change === "unmerged") return;
    const cached = patchCache[id];
    if (key.kind === "commit" && cached && cached !== "loading" && !isProblem(cached)) return;
    void loadPatch(root, sel);
  }

  function copyText(text: string) {
    void navigator.clipboard?.writeText(text).catch(() => {});
  }

  function openCommitMenu(x: number, y: number, layer: GitLayer) {
    if (layer.key.kind !== "commit" || !layer.commit) return;
    const root = props.overview.root;
    openMenu(x, y, buildGitCommitMenu({
      oid: layer.key.oid,
      short: layer.commit.short,
      subject: layer.commit.subject,
      canManage: activeHost.canNow("manage"),
      handlers: {
        copyShort: copyText,
        copyFull: copyText,
        copySubject: copyText,
        createBranchFrom: oid => requestBranchFrom(root, oid),
        setAsBase: oid => requestGitCommitAction(root, "set-base", oid),
        checkout: oid => requestGitCommitAction(root, "checkout", oid),
      },
    }));
  }

  const filesOf = (layer: GitLayer): Loaded<GitFile[]> =>
    layer.files ?? (layer.key.kind === "commit" ? commitFiles()[layer.key.oid] ?? "loading" : []);
  const total = (files: GitFile[]) => files.reduce(
    (sum, f) => ({ added: sum.added + (f.added ?? 0), removed: sum.removed + (f.removed ?? 0) }),
    { added: 0, removed: 0 },
  );

  // Staged on top, then unstaged changes, then commits newest -> oldest.
  const RANK = { staged: 0, unstaged: 1, commit: 2 } as const;
  const layers = () => [...history().layers].sort((a, b) => RANK[a.key.kind] - RANK[b.key.kind]);

  // ── Mobile horizontal swipe drawer (same primitives as SessionStage) ──
  let stageEl!: HTMLDivElement;
  let diffEl!: HTMLDivElement;
  const slide = framePull();
  onSettled(() => () => slide.cancel());
  let drag: ReturnType<typeof followHorizontalDrag> | undefined;

  function endDrag(e: TouchEvent) {
    drag?.end(e);
    drag = undefined;
  }

  function beginDrag(e: TouchEvent) {
    endDrag(e);
    if (!props.compact || !props.active || !(e.target instanceof Element)) return;
    const isDiff = diffOpen();
    if (!isDiff && !selected()) return;
    const surface = isDiff ? diffEl : listEl;
    if (!surface.contains(e.target) || !canPullFrom(e, surface)) return;
    let width = 0, start = 0, progress = 0;
    const pages = [listEl, diffEl];
    const paint = () => {
      const shift = `${-width * progress}px`;
      for (const el of pages) el.style.setProperty("--git-page-shift", shift);
    };
    drag = followHorizontalDrag(e, isDiff ? 1 : -1, {
      move(offset) {
        if (!width) {
          width = stageEl.clientWidth || 1;
          start = isDiff ? 1 : 0;
          for (const el of pages) el.dataset.sliding = "horizontal";
        }
        progress = Math.min(1, Math.max(0, start - offset / width));
        slide.schedule(paint);
      },
      release(speed) {
        slide.cancel();
        for (const el of pages) delete el.dataset.sliding;
        setDiffOpen(() => settlesOpen(progress, -speed));
      },
    });
  }

  const selectedMove = () => {
    const sel = selected();
    if (!sel || !props.move) return null;
    if (sel.key.kind === "unstaged") return { to: "stage" as const, label: "Stage" };
    if (sel.key.kind === "staged") return { to: "unstage" as const, label: "Unstage" };
    return null;
  };

  return (
    <div
      ref={el => { stageEl = el; }}
      class={css.stage}
      data-diff-open={props.compact && diffOpen() ? "" : undefined}
      onTouchStart={beginDrag}
      onTouchMove={e => drag?.move(e)}
      onTouchEnd={endDrag}
      onTouchCancel={endDrag}
    >
      <div
        ref={el => { listEl = el; }}
        class={css.listPane}
        inert={props.compact && diffOpen()}
        onScroll={e => {
          const el = e.currentTarget;
          if (history().more && el.scrollHeight - el.scrollTop - el.clientHeight < 140) {
            void loadMoreCommits(props.overview);
          }
        }}
      >
        <For each={layers()} keyed={l => layerId(l.key)}>{layer => {
          const id = () => layerId(layer().key);
          const kind = () => layer().key.kind;
          const to = () => kind() === "unstaged" ? "stage" as const : kind() === "staged" ? "unstage" as const : null;
          const Move = (p: { paths: string[]; label: string; class: string }) =>
            <Show when={props.move && to()} keyed>{direction =>
              <button type="button" class={p.class}
                onClick={e => { e.stopPropagation(); props.move?.(direction, p.paths); }}>{p.label}</button>}
            </Show>;
          return <section class={css.card} data-layer-id={id()} data-open={open().includes(id()) ? "yes" : undefined}>
            <div
              class={css.headRow}
              data-open={open().includes(id()) ? "yes" : undefined}
              onClick={() => toggleLayer(layer())}
              onPointerDown={e => {
                const l = layer();
                if (l.key.kind === "commit" && e.pointerType === "touch") {
                  press(e, { hold: (x, y) => openCommitMenu(x, y, l) });
                }
              }}
              onContextMenu={e => {
                const l = layer();
                if (l.key.kind !== "commit") return;
                e.preventDefault();
                e.stopPropagation();
                openCommitMenu(e.clientX, e.clientY, l);
              }}
            >
              <div
                role="button"
                tabindex={0}
                class={css.head}
                aria-expanded={open().includes(id()) ? "true" : "false"}
                onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleLayer(layer()); } }}
                onClick={e => { e.stopPropagation(); toggleLayer(layer()); }}
              >
                <span class={[css.mark, css.markTone[kind()]]}>
                  {kind() === "staged" ? <CircleCheck aria-hidden="true" /> : kind() === "unstaged" ? <PencilLine aria-hidden="true" /> : <GitCommitHorizontal aria-hidden="true" />}
                </span>
                <span class={css.heading}>
                  <span class={css.title}>{kind() === "staged" ? "Staged" : kind() === "unstaged" ? "Changes" : layer().commit?.subject ?? ""}</span>
                  <Show when={layer().commit} keyed>{commit =>
                    <span class={css.sub}><span class={css.hash}>{commit.short}</span>{commit.author} · {when(commit.time)}</span>}
                  </Show>
                </span>
              </div>
              <Move paths={[]} label={to() === "stage" ? "Stage All" : "Unstage All"} class={css.move} />
              <span class={css.spacer} />
              <Show when={!layer().commit}>
                <span class={css.stat}>
                  <span class={css.count}>{layer().files?.length ?? 0}</span>
                  <span class={css.meta}><Counts {...total(layer().files ?? [])} /></span>
                </span>
              </Show>
              <ChevronDown class={css.chevron} aria-hidden="true" />
            </div>
            <Show when={open().includes(id())}>
              <div class={css.files}>
                {(() => {
                  const loaded = () => filesOf(layer());
                  return <>
                    <Show when={loaded() === "loading"}><div class={css.note}>읽는 중…</div></Show>
                    <Show when={isProblem(loaded()) ? loaded() as GitProblem : null}>{p => <div class={css.note}>{problemText(p())}</div>}</Show>
                    <Show when={Array.isArray(loaded()) && !(loaded() as GitFile[]).length}><div class={css.note}>바뀐 파일이 없어요.</div></Show>
                    <For each={Array.isArray(loaded()) ? loaded() as GitFile[] : []} keyed={f => fileId(layer().key, f)}>{f => {
                      const fid = () => fileId(layer().key, f());
                      const active = () => selected()?.id === fid();
                      return <div class={css.fileRow} data-selected={active() ? "yes" : undefined}>
                        <div
                          role="button"
                          tabindex={0}
                          class={css.file}
                          aria-current={active() ? "true" : undefined}
                          onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); selectFile(layer().key, f(), props.overview.root, props.compact); } }}
                          onClick={() => selectFile(layer().key, f(), props.overview.root, props.compact)}
                          data-tip={CHANGE[f().change][1]}
                        >
                          <span class={[css.letter, css.letterTone[f().change]]}>{CHANGE[f().change][0]}</span>
                          <span class={css.filePath}>{f().from ? f().from + " → " + f().path : f().path}</span>
                          <span class={css.meta}>
                            {f().binary ? "바이너리" : f().added === null ? "" : <Counts added={f().added ?? 0} removed={f().removed ?? 0} />}
                          </span>
                        </div>
                        <Move
                          paths={f().from ? [f().from!, f().path] : [f().path]}
                          label={to() === "stage" ? "Stage" : "Unstage"}
                          class={css.fileMove}
                        />
                      </div>;
                    }}</For>
                  </>;
                })()}
              </div>
            </Show>
          </section>;
        }}</For>
        <div class={css.base}>
          <div class={css.baseCard} data-tip="이 브랜치에서 갈라진 뒤의 커밋만 위에 쌓여요">
            <CompactDropdown variant="quiet" label="기준 브랜치"
              icon={<GitFork aria-hidden="true" />}
              options={baseOptions()} value={props.overview.base_chosen ? (props.overview.base ?? "") : ""}
              disabled={!props.canChooseBase} pick={props.chooseBase} />
            <Show when={history().more}>
              <button type="button" class={css.move} disabled={isLoadingMore()} onClick={() => void loadMoreCommits(props.overview)}>
                {isLoadingMore() ? "불러오는 중…" : "이전 커밋 더 보기"}
              </button>
            </Show>
            <Show when={history().capped}><span>최근 {MAX_LOADED_COMMITS}개</span></Show>
            <Show when={props.overview.base_problem}><span class={css.problem}>{problemText(props.overview.base_problem)}</span></Show>
          </div>
        </div>
        <Show when={!props.overview.layers.length}><div class={css.empty}>바뀐 내용이 없어요.</div></Show>
      </div>

      <div
        ref={el => { diffEl = el; }}
        class={css.diffPane}
        data-gesture=""
        inert={props.compact && !diffOpen()}
        aria-label="변경 내역 비교"
      >
        <Show when={selected()} fallback={
          <div class={css.diffEmpty}>
            {props.compact
              ? "목록에서 파일을 선택하면 세로 Diff가 열려요."
              : "왼쪽 목록에서 파일을 선택하면 여기에서 변경 내역을 세로로 비교할 수 있어요."}
          </div>
        }>
          {sel => {
            const f = () => sel().file;
            const patch = () => patches()[sel().id] ?? "loading";
            return <>
              <header class={css.diffHead}>
                <Show when={props.compact}>
                  <button type="button" class={css.backBtn} aria-label="목록으로 돌아가기" onClick={() => setDiffOpen(() => false)}>
                    <ChevronLeft aria-hidden="true" />
                  </button>
                </Show>
                <span class={[css.letter, css.letterTone[f().change]]}>{CHANGE[f().change][0]}</span>
                <span class={css.diffTitle} title={f().from ? f().from + " → " + f().path : f().path}>
                  {f().from ? f().from + " → " + f().path : f().path}
                </span>
                <span class={css.meta}>
                  {f().binary ? "바이너리" : f().added === null ? "" : <Counts added={f().added ?? 0} removed={f().removed ?? 0} />}
                </span>
                <Show when={selectedMove()}>{action =>
                  <button type="button" class={css.move}
                    onClick={() => {
                      const cur = selected();
                      if (!cur || !props.move) return;
                      const dir = cur.key.kind === "unstaged" ? "stage" : cur.key.kind === "staged" ? "unstage" : null;
                      if (dir) props.move(dir, cur.file.from ? [cur.file.from, cur.file.path] : [cur.file.path]);
                    }}>
                    {action().label}
                  </button>}
                </Show>
              </header>
              <div class={css.diffBody}>
                {f().binary ? <div class={css.note}>바이너리 파일이라 줄 단위로 보여줄 수 없어요.</div> :
                  f().change === "unmerged" ? <div class={css.note}>충돌 중인 파일이에요. 터미널이나 편집기에서 해결한 뒤 다시 보세요.</div> :
                    <>
                      <Show when={patch() === "loading"}><div class={css.note}>읽는 중…</div></Show>
                      <Show when={isProblem(patch()) ? patch() as GitProblem : null}>{p => <div class={css.note}>{problemText(p())}</div>}</Show>
                      <Show when={patch() !== "loading" && !isProblem(patch()) ? patch() as GitPatch : null}>{p =>
                        <Diff patch={p()} path={f().path} />}
                      </Show>
                    </>}
              </div>
            </>;
          }}
        </Show>
      </div>
    </div>
  );
}
