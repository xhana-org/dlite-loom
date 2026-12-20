import type { ChatRole } from "../../services/agents";

export const STANDALONE = "standalone";
export const standaloneLabel = "단독 세션";

const fruit = new Map(Object.entries({
  apple: "🍎", pear: "🍐", plum: "🟣", fig: "🌰", lime: "🍋‍🟩", lemon: "🍋", peach: "🍑", grape: "🍇",
  mango: "🥭", melon: "🍈", kiwi: "🥝", cherry: "🍒", berry: "🫐", olive: "🫒", orange: "🍊", banana: "🍌",
}));

export function agentLabel(roles: ChatRole[], key: string, address?: string | null, showEmoji = true) {
  const role = key === STANDALONE ? standaloneLabel : roles.find(r => r.key === key)?.name || key;
  if (!address) return role;
  const emoji = showEmoji && fruit.get(address);
  return role + " · " + (emoji ? emoji + " " : "") + address;
}
