import BookOpenText from "@lucide/solid/icons/book-open-text";
import Cpu from "@lucide/solid/icons/cpu";
import FileCode from "@lucide/solid/icons/file-code";
import Terminal from "@lucide/solid/icons/terminal";
import Sparkles from "@lucide/solid/icons/sparkles";
import UserRound from "@lucide/solid/icons/user-round";
import { Icon, type LucideIconNode, type LucideProps } from "@lucide/solid";
import { createComponent, merge } from "solid-js";
import type { Kind } from "../services/bake";

/** lucide `split` turned half round: one line in at the top, fanning out below — where a pipeline starts.
 * lucide types a node's attributes as an <svg>'s, so a path's `d` needs the cast. */
const turned = "rotate(180 12 12)";
const entryNode = ["M16 3h5v5", "M8 3H3v5", "M12 22v-8.3a4 4 0 0 0-1.172-2.872L3 3", "m15 9 6-6"]
  .map((d) => ["path", { d, transform: turned }]) as unknown as LucideIconNode[];
const EntryIcon = (props: LucideProps) => createComponent(Icon, merge(props, { iconNode: entryNode }));

/** A kind's color, as a theme token name. */
export type KindTone = "accent" | "gold" | "violet" | "mint";

/** How each node kind looks — its name, icon and tone. Every screen that draws a kind reads this one table. */
export const NODE_KINDS: Record<Kind, { label: string; icon: typeof Cpu; tone: KindTone }> = {
  Entry: { label: "Entry", icon: EntryIcon, tone: "accent" },
  Role: { label: "Role", icon: UserRound, tone: "accent" },
  Skill: { label: "Skill", icon: Sparkles, tone: "gold" },
  Command: { label: "Command", icon: Terminal, tone: "violet" },
  CommandDoc: { label: "명령 문서", icon: Terminal, tone: "violet" },
  Docs: { label: "Docs", icon: BookOpenText, tone: "mint" },
  Model: { label: "Model", icon: Cpu, tone: "violet" },
  Script: { label: "Script", icon: FileCode, tone: "gold" },
};

export const kindLabel = (kind: Kind) => NODE_KINDS[kind].label;
