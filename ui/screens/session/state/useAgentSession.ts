import { createMemo, createSignal } from "solid-js";
import { answered, pointAgentEntry, type Choice } from "../../../services/agents";
import type { Project, Provider as CatalogProvider } from "../../../services/bake";
import type { Frame, Input } from "../../../services/terminal";
import { agents, noteRecent, rememberEntry } from "./agentCatalog";
import { plan, providerOf } from "./agentChoice";
import { catalogModels, chatRoles, chatSelection, familyKey, modelKey, STANDALONE } from "./newChat";

let lastRole = STANDALONE;
let lastModel = "";

/** Manages role/model selection, agent launch, in-session model switching, and custom-model reply verification. */
export function useAgentSession(options: {
  tab: () => string;
  directory: () => string | null;
  active: () => boolean;
  project: () => Project;
  defaultCatalog: CatalogProvider[];
  live: () => boolean;
  frame: () => Frame | undefined;
  state: () => string;
  disposed: () => boolean;
  isWriting: () => boolean;
  setWriting: (value: boolean) => void;
  write: (input: Input) => Promise<boolean>;
  focus: () => void;
  onError: (message: string) => void;
}) {
  const [role, setRole] = createSignal(lastRole);
  const [model, setModel] = createSignal(lastModel);
  const roles = createMemo(() => chatRoles(options.project()));
  const catalog = createMemo(() => catalogModels(options.project().catalog ?? options.defaultCatalog));
  const [trial, setTrial] = createSignal<Choice>();
  const selection = createMemo(() => chatSelection(roles(), catalog(), role(), model(), agents(), trial()));
  /** The role a started agent still waits to hear: it goes in front of the first message sent to it. */
  const [pendingRole, setPendingRole] = createSignal<string | null>(null);
  const [gitRoot, setGitRoot] = createSignal<string | null>(null);
  const [starting, setStarting] = createSignal(false);
  /** Models the running agent's CLI offers (any role's list would hide some). */
  const runningModels = createMemo(() => chatSelection([], catalog(), "", "", agents()).models);

  let checking = false;
  let verification: { choice: Choice; prompt: string; next: number; attempts: number } | undefined;

  function tryChoice(next: Choice) {
    setTrial(() => next);
    setModel(() => modelKey(next));
  }

  /** A model or effort picked for the running agent goes to it through its own commands. */
  function switchRunning(key: string) {
    const running = options.frame()?.agent;
    if (!running) return;
    const [provider = "", nextModel = "", effort = ""] = key.split("\t");
    const next = { provider, model: nextModel, effort };
    const cli = providerOf(agents(), running.provider);
    const how = plan(running, next, cli);
    if (how !== "switch") {
      if (how === "next") options.onError("이 CLI는 실행 중에 바꿀 수 없어요. 새 세션에서 골라 주세요.");
      return;
    }
    // A typed-in model or effort is checked against what the agent then says it runs.
    const saved = cli?.models.find(m => m.id === next.model);
    if (saved?.custom || saved?.custom_efforts.includes(next.effort)) tryChoice(next);
    void options.write({ Switch: next });
  }

  function watchReply(choice: Choice, prompt: string) {
    const candidate = trial();
    if (!candidate || familyKey(candidate) !== familyKey(choice)) return;
    verification = {
      choice: { provider: choice.provider, model: choice.model, effort: candidate.effort === choice.effort ? choice.effort : "" },
      prompt,
      next: 0,
      attempts: 0,
    };
  }

  function clearVerification() {
    verification = undefined;
  }

  async function verifyReply() {
    const task = verification;
    if (!task || checking || performance.now() < task.next || options.frame()?.agent_wait) return;
    if (task.attempts >= 32 || options.frame()?.ended) {
      verification = undefined;
      return;
    }
    task.attempts++;
    checking = true;
    try {
      if (!await answered(options.tab(), task.choice, task.prompt) || task !== verification || options.disposed()) return;
      verification = undefined;
      await rememberEntry(task.choice);
      if (trial() && familyKey(trial()!) === familyKey(task.choice)) {
        lastModel = modelKey(task.choice);
        setTrial(() => undefined);
      }
    } catch {
      options.onError("모델 응답을 확인하거나 목록에 저장하지 못했습니다.");
    } finally {
      checking = false;
      task.next = performance.now() + Math.min(15000, task.attempts * 1500);
    }
  }

  /** Takes the role the started agent still waits for, as the head of its first message. */
  function takeRole() {
    const as = pendingRole();
    if (!as || !options.frame()?.agent || options.state() === "choice" || options.frame()?.startup_menu != null) return "";
    setPendingRole(() => null);
    return `role: ${as}\n\n`;
  }

  /** Starts the picked agent at the shell's prompt, its worktree's CLAUDE.md and AGENTS.md first
   * pointed at the installed entry. */
  async function launch() {
    const { picked, role: as } = selection();
    if (options.isWriting() || !options.live() || !picked || !options.frame()?.shell_prompt) return;
    options.setWriting(true);
    setStarting(() => true);
    try {
      const folder = options.directory() ?? gitRoot();
      if (folder) {
        try {
          await pointAgentEntry(folder);
        } catch {
          options.onError("CLAUDE.md · AGENTS.md에 엔트리 경로를 쓰지 못했습니다.");
          return;
        }
      }
      if (await options.write({ Launch: { provider: picked.provider, model: picked.model, effort: picked.effort } })) {
        lastRole = as;
        setPendingRole(() => as === STANDALONE ? null : as);
        void noteRecent(picked).catch(() => {});
        if (!trial() || familyKey(trial()!) !== familyKey(picked)) lastModel = modelKey(picked);
        options.onError("");
      }
    } finally {
      options.setWriting(false);
      setStarting(() => false);
      if (options.active()) options.focus();
    }
  }

  return {
    roles,
    selection,
    runningModels,
    pendingRole,
    setPendingRole,
    setRole,
    setModel,
    setGitRoot,
    starting,
    switchRunning,
    watchReply,
    clearVerification,
    verifyReply,
    takeRole,
    launch,
  };
}
