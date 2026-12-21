export const STANDALONE = "standalone";
export const standaloneLabel = "단독 세션";

const addressEmoji = new Map(Object.entries({
  apple: "🍎", pear: "🍐", lime: "🍋‍🟩", lemon: "🍋", peach: "🍑", grape: "🍇",
  mango: "🥭", melon: "🍈", kiwi: "🥝", cherry: "🍒", berry: "🫐", olive: "🫒", orange: "🍊", banana: "🍌",
  corn: "🌽", carrot: "🥕", potato: "🥔", onion: "🧅", garlic: "🧄", tomato: "🍅", coconut: "🥥",
  bread: "🍞", cheese: "🧀", cookie: "🍪", peanut: "🥜", waffle: "🧇", blowfish: "🐡", octopus: "🐙",
  shark: "🦈", pepper: "🌶️", donut: "🍩", avocado: "🥑",
}));

/** A role as a label shows it: its path without the section (`roles.worker` → `worker`). */
export const roleLabel = (key: string) => key.slice(key.indexOf(".") + 1);

export function agentLabel(key: string, address?: string | null, showEmoji = true) {
  const role = key === STANDALONE ? standaloneLabel : roleLabel(key);
  if (!address) return role;
  const emoji = showEmoji && addressEmoji.get(address);
  return role + " · " + (emoji ? emoji + " " : "") + address;
}
