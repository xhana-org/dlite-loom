import { For } from "solid-js";
import MessagesSquare from "@lucide/solid/icons/messages-square";
import Workflow from "@lucide/solid/icons/workflow";
import GitBranch from "@lucide/solid/icons/git-branch";
import * as css from "./ScreenNav.css";

export type Screen = "session" | "bake" | "git";

const ITEMS = [
  { id: "session", label: "세션", icon: MessagesSquare },
  { id: "bake", label: "스킬", icon: Workflow },
  { id: "git", label: "Git", icon: GitBranch },
] as const;

export function ScreenNav(props: {
  screen: Screen;
  select: (screen: Screen) => void;
  variant?: "bar" | "compact";
}) {
  const compact = () => props.variant === "compact";
  return (
    <div
      class={css.group}
      role="group"
      aria-label="화면 전환"
      data-compact={compact() ? "" : undefined}
    >
      <For each={ITEMS}>{item => {
        const Icon = item.icon;
        const active = () => props.screen === item.id;
        return (
          <button
            type="button"
            class={css.tab}
            aria-pressed={active() ? "true" : "false"}
            aria-label={compact() && !active() ? item.label : undefined}
            data-tip={compact() && !active() ? item.label : undefined}
            onClick={() => props.select(item.id)}
          >
            <Icon />
            <span class={css.label}>{item.label}</span>
          </button>
        );
      }}</For>
    </div>
  );
}
