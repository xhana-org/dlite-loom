import BookOpenText from "@lucide/solid/icons/book-open-text";
import Cpu from "@lucide/solid/icons/cpu";
import Puzzle from "@lucide/solid/icons/puzzle";
import Terminal from "@lucide/solid/icons/terminal";
import Sparkles from "@lucide/solid/icons/sparkles";
import UserRound from "@lucide/solid/icons/user-round";
import Split from "@lucide/solid/icons/split";
import type { Kind } from "../services/bake";

/** A kind's color, as a theme token name. */
export type KindTone = "accent" | "gold" | "violet" | "mint" | "sky";

/** How each node kind looks — its name, icon and tone. Every screen that draws a kind reads this one table. */
export const NODE_KINDS: Record<Kind, { label: string; icon: typeof Cpu; tone: KindTone }> = {
  Entry: { label: "Entry", icon: Split, tone: "accent" },
  Role: { label: "Role", icon: UserRound, tone: "accent" },
  Skill: { label: "Skill", icon: Sparkles, tone: "gold" },
  Command: { label: "Command", icon: Terminal, tone: "violet" },
  CommandDoc: { label: "명령 문서", icon: Terminal, tone: "violet" },
  Plugin: { label: "Plugin", icon: Puzzle, tone: "sky" },
  Docs: { label: "Docs", icon: BookOpenText, tone: "mint" },
  Model: { label: "Model", icon: Cpu, tone: "violet" },
  PluginDoc: { label: "플러그인", icon: Puzzle, tone: "sky" },
};

export const kindLabel = (kind: Kind) => NODE_KINDS[kind].label;
