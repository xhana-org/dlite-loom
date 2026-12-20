import type { ChatRole } from "../../services/agents";

export const STANDALONE = "standalone";
export const standaloneLabel = "단독 세션";

const addressEmoji = new Map(Object.entries({
  apple: "🍎", pear: "🍐", lime: "🍋‍🟩", lemon: "🍋", peach: "🍑", grape: "🍇",
  mango: "🥭", melon: "🍈", kiwi: "🥝", cherry: "🍒", berry: "🫐", olive: "🫒", orange: "🍊", banana: "🍌",
  corn: "🌽", carrot: "🥕", potato: "🥔", onion: "🧅", garlic: "🧄", tomato: "🍅", coconut: "🥥",
  bread: "🍞", cheese: "🧀", cookie: "🍪", peanut: "🥜", waffle: "🧇", blowfish: "🐡", octopus: "🐙",
  shark: "🦈", pepper: "🌶️", donut: "🍩", avocado: "🥑",
}));

export function agentLabel(roles: ChatRole[], key: string, address?: string | null, showEmoji = true) {
  const role = key === STANDALONE ? standaloneLabel : roles.find(r => r.key === key)?.name || key;
  if (!address) return role;
  const emoji = showEmoji && addressEmoji.get(address);
  return role + " · " + (emoji ? emoji + " " : "") + address;
}
