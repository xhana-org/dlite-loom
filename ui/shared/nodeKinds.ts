import BookOpenText from "@lucide/solid/icons/book-open-text";
import Cpu from "@lucide/solid/icons/cpu";
import FileCode from "@lucide/solid/icons/file-code";
import LogIn from "@lucide/solid/icons/log-in";
import Share2 from "@lucide/solid/icons/share-2";
import Sparkles from "@lucide/solid/icons/sparkles";
import UserRound from "@lucide/solid/icons/user-round";
import type { Kind } from "../services/bake";

/** A kind's color, as a theme token name. */
export type KindTone = "accent" | "gold" | "violet" | "mint";

/** How each node kind looks — its name, icon and tone. Every screen that draws a kind reads this one table. */
export const NODE_KINDS: Record<Kind, { label: string; icon: typeof Cpu; tone: KindTone }> = {
  Entry: { label: "Entry", icon: LogIn, tone: "accent" },
  Role: { label: "Role", icon: UserRound, tone: "accent" },
  Skill: { label: "Skill", icon: Sparkles, tone: "gold" },
  SharedSkill: { label: "Shared Skill", icon: Share2, tone: "accent" },
  Docs: { label: "Docs", icon: BookOpenText, tone: "mint" },
  Model: { label: "Model", icon: Cpu, tone: "violet" },
  Script: { label: "Script", icon: FileCode, tone: "gold" },
};

export const kindLabel = (kind: Kind) => NODE_KINDS[kind].label;
