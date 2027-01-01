export const STANDALONE = "standalone";
export const standaloneLabel = "단독 세션";

const addressEmoji = new Map(Object.entries({
  apple: "🍎", pear: "🍐", lime: "🍋‍🟩", lemon: "🍋", peach: "🍑", grape: "🍇",
  mango: "🥭", melon: "🍈", kiwi: "🥝", cherry: "🍒", berry: "🫐", olive: "🫒", orange: "🍊", banana: "🍌",
  corn: "🌽", carrot: "🥕", potato: "🥔", onion: "🧅", garlic: "🧄", tomato: "🍅", coconut: "🥥",
  bread: "🍞", cheese: "🧀", cookie: "🍪", peanut: "🥜", waffle: "🧇", blowfish: "🐡", octopus: "🐙",
  shark: "🦈", pepper: "🌶️", donut: "🍩", avocado: "🥑",
}));

/** The app's own roles, by key. */
const builtinLabels: Readonly<Record<string, string>> = { "roles.system_security-review": "보안 검토", "roles.system_builder": "builder" };

/** A role as a label shows it: its path without the section (`roles.worker` → `worker`). */
export const roleLabel = (key: string) =>
  key === STANDALONE ? standaloneLabel : builtinLabels[key] ?? key.slice(key.indexOf(".") + 1);

export type AgentLabelOptions = { showEmoji?: boolean; addressFirst?: boolean };

/** `key`: none while no role is picked. */
export function agentLabel(
  key: string | undefined,
  address?: string | null,
  options: boolean | AgentLabelOptions = true,
) {
  const role = key === undefined ? "새 세션" : key === STANDALONE ? standaloneLabel : roleLabel(key);
  if (!address) return role;
  const showEmoji = typeof options === "boolean" ? options : (options.showEmoji ?? true);
  const addressFirst = typeof options === "boolean" ? false : (options.addressFirst ?? false);
  const emoji = showEmoji && addressEmoji.get(address);
  const name = (emoji ? emoji + " " : "") + address;
  return addressFirst ? name + " · " + role : role + " · " + name;
}
