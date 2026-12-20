import { createSignal, onSettled, Show } from "solid-js";
import { watchDropZone, type Point } from "../../services/external";
import { Firewall } from "../../shared/components/Firewall";
import { postNotice } from "../../shared/interactions/notices";
import { ChatView } from "./chat/ChatView";
import { PreviewSplit } from "./preview/PreviewSplit";
import type { Reported } from "./labels";
import { sessionNotices } from "./notices";
import { AgentContext } from "./state/agentContext";
import { useAgentChat } from "./state/useAgentChat";
import * as css from "./AgentSession.css";

export type { Reported };

/** An agent tab: one ACP agent session and its conversation. A hidden tab keeps its session; it
 * reads only when the host says the session changed. */
export function AgentSession(props: {
  tab: string;
  directory: string | null;
  active: boolean;
  compact: boolean;
  /** The key of the preset a seated session follows. */
  presetKey: () => string;
  /** The tab's group: its root agent tab. */
  group: string;
  onActivity?: (state: Reported) => void;
  onAnswered?: (at: number | null) => void;
  /** Runs an adapter install command in a terminal tab of this workspace. */
  onInstall?: (command: string) => void;
  /** Another project folder picked on the start panel opens as a new workspace. */
  openProject?: (path: string, name: string) => void;
}) {
  let root!: HTMLElement;
  const chat = useAgentChat({
    tab: () => props.tab,
    directory: () => props.directory,
    active: () => props.active,
    presetKey: props.presetKey,
    group: () => props.group,
    anchor: () => root,
    onActivity: state => props.onActivity?.(state),
    onAnswered: at => props.onAnswered?.(at),
    onInstall: command => props.onInstall?.(command),
    openProject: props.openProject,
  });

  // Files dropped on the tab are attached to the next prompt.
  const [dropping, setDropping] = createSignal(false);
  const over = (p: Point) => {
    if (!chat.status() || (props.compact && chat.previews.visible()) || !root.clientHeight) return false;
    const hit = document.elementFromPoint(p.x, p.y);
    return !!hit && root.contains(hit);
  };
  onSettled(() => watchDropZone({
    over: p => setDropping(() => over(p)),
    leave: () => setDropping(() => false),
    drop(paths, p) {
      setDropping(() => false);
      if (paths.length && over(p)) chat.dropFiles(paths);
    },
  }, () => postNotice(sessionNotices.dropZoneFailed("agent"))));

  return <AgentContext value={chat}><PreviewSplit compact={props.compact} previews={chat.previews} home={props.directory} session={props.tab} active={props.active} onAddWorkspace={props.openProject}>
    <section ref={root} class={css.session} aria-label="에이전트">
      <div class={css.output}>
        <Show when={dropping()}><div class={css.dropHint} aria-hidden="true">놓으면 다음 메시지에 첨부합니다</div></Show>
        <Firewall label="대화"><ChatView /></Firewall>
      </div>
    </section>
  </PreviewSplit></AgentContext>;
}
