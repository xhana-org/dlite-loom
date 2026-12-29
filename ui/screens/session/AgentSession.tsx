import { createSignal, onSettled, Show } from "solid-js";
import { watchDropZone, type Point } from "../../services/external";
import { Firewall } from "../../shared/components/Firewall";
import { dropArea } from "../../shared/interactions/drag";
import { postNotice } from "../../shared/interactions/notices";
import { ChatView } from "./chat/ChatView";
import { QuestionSheet } from "./chat/QuestionSheet";
import { sessionNotices } from "./notices";
import { AgentContext } from "./state/agentContext";
import { openChatFileOverlay } from "./state/chatFileOverlay";
import { useAgentChat } from "./state/useAgentChat";
import type { SessionPreviews } from "./state/views";
import * as css from "./AgentSession.css";

/** A tab keeps its session and composer while its conversation reader sleeps off screen. */
export function AgentSession(props: {
  tab: string;
  directory: string | null;
  active: boolean;
  compact: boolean;
  /** The tab's preview, where its links open. */
  previews: SessionPreviews;
  /** The key of the preset a seated session follows. */
  presetKey: () => string;
  /** The tab's group: its root agent tab. */
  group: string;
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
    openProject: props.openProject,
    previews: props.previews,
  });

  // Files dropped on the tab are attached to the next prompt.
  const [dropping, setDropping] = createSignal(false);
  const over = (p: Point) => {
    if (!props.active || !chat.status() || (props.compact && props.previews.visible()) || !root.clientHeight) return false;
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

  return <AgentContext value={chat}>
    <section ref={el => {
      root = el;
      dropArea(el, "chatStage", {
        over: () => props.active && !chat.preparing() ? el.getBoundingClientRect() : null,
        drop: item => {
          if (!props.active || chat.preparing()) return;
          void openChatFileOverlay(item.id);
          if (props.compact) props.previews.hide();
        },
      });
    }} class={css.session} aria-label="에이전트">
      <div class={css.output}>
        <Show when={dropping()}><div class={css.dropHint} aria-hidden="true">놓으면 다음 메시지에 첨부합니다</div></Show>
        <Firewall label="대화"><ChatView /></Firewall>
      </div>
      <QuestionSheet />
    </section>
  </AgentContext>;
}
