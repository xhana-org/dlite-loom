import type { Command } from "../../../services/agents";
import type { InlineSuggestion } from "../../../shared/interactions/inlineComplete";

export interface SlashSuggestion extends InlineSuggestion {
  /** Matched command from the provider's `status.commands`. */
  command: Command;
  /** Optional argument hint shown after a space (non-insertable guidance). */
  hint: string;
}

const SLASH_NAME = /^\/([^\s]*)$/;
const SLASH_WITH_SPACE = /^\/([^\s]+)\s$/;

const cleanName = (name: string) => name.replace(/^\/+/, "");
const cleanHint = (hint?: string) => hint?.trim() ?? "";

/** Matches the composer's current single-line `/…` draft against the provider's ACP commands. */
export function matchSlashCommand(text: string, commands: readonly Command[]): SlashSuggestion | null {
  if (!text.startsWith("/") || text.includes("\n") || !commands.length) return null;

  const typingName = SLASH_NAME.exec(text);
  if (typingName) {
    const query = typingName[1]!;
    const lower = query.toLowerCase();
    const candidates = commands
      .map(command => ({ command, name: cleanName(command.name) }))
      .filter(item => item.name.length > 0);
    if (!candidates.length) return null;

    const exact = query ? candidates.find(item => item.name.toLowerCase() === lower) : undefined;
    if (exact) {
      const hint = cleanHint(exact.command.hint);
      if (!hint) return null;
      return {
        command: exact.command,
        typed: text,
        completion: "",
        accepted: `/${exact.name} `,
        hint,
      };
    }

    const match = query
      ? candidates.find(item => item.name.toLowerCase().startsWith(lower))
      : candidates[0];
    if (!match) return null;

    const hint = cleanHint(match.command.hint);
    return {
      command: match.command,
      typed: text,
      completion: match.name.slice(query.length),
      accepted: hint ? `/${match.name} ` : `/${match.name}`,
      hint,
    };
  }

  const withSpace = SLASH_WITH_SPACE.exec(text);
  if (withSpace) {
    const name = withSpace[1]!.toLowerCase();
    const exact = commands.find(c => cleanName(c.name).toLowerCase() === name);
    const hint = cleanHint(exact?.hint);
    if (!exact || !hint) return null;
    return {
      command: exact,
      typed: text,
      completion: "",
      accepted: "",
      hint,
    };
  }

  return null;
}
