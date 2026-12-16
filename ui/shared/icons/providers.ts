import antigravity from "./providers/antigravity-color.svg?raw";
import claude from "./providers/claude-color.svg?raw";
import claudecode from "./providers/claudecode-color.svg?raw";
import cline from "./providers/cline.svg?raw";
import codex from "./providers/codex-color.svg?raw";
import cursor from "./providers/cursor.svg?raw";
import deepseek from "./providers/deepseek-color.svg?raw";
import gemini from "./providers/gemini-color.svg?raw";
import geminicli from "./providers/geminicli-color.svg?raw";
import githubcopilot from "./providers/githubcopilot.svg?raw";
import grok from "./providers/grok.svg?raw";
import junie from "./providers/junie-color.svg?raw";
import kilocode from "./providers/kilocode.svg?raw";
import kimi from "./providers/kimi-color.svg?raw";
import kiro from "./providers/kiro-color.svg?raw";
import minimax from "./providers/minimax-color.svg?raw";
import mistral from "./providers/mistral-color.svg?raw";
import ollama from "./providers/ollama.svg?raw";
import openai from "./providers/openai.svg?raw";
import opencode from "./providers/opencode.svg?raw";
import openhands from "./providers/openhands-color.svg?raw";
import openrouter from "./providers/openrouter-color.svg?raw";
import qwen from "./providers/qwen-color.svg?raw";
import zai from "./providers/zai.svg?raw";
import zhipu from "./providers/zhipu-color.svg?raw";

export type ProviderIconSpec = readonly [displayName: string, primarySlug: string, altSlug: string | null];

/** Pruned LobeHub provider icon list (color variant preferred, monochrome fallback). */
export const AI_PROVIDER_ICONS: readonly ProviderIconSpec[] = [
  ["Gemini", "gemini", "geminicli"],
  ["Claude", "claude", "claudecode"],
  ["OpenAI", "openai", "codex"],
  ["GitHub Copilot", "githubcopilot", null],
  ["Grok", "grok", null],
  ["Mistral", "mistral", null],
  ["Kimi", "kimi", null],
  ["DeepSeek", "deepseek", null],
  ["Qwen", "qwen", null],
  ["Z.ai", "zai", "zhipu"],
  ["MiniMax", "minimax", null],
  ["OpenCode", "opencode", null],
  ["Cursor", "cursor", null],
  ["Cline", "cline", null],
  ["Kilo Code", "kilocode", null],
  ["Kiro", "kiro", null],
  ["OpenHands", "openhands", null],
  ["Junie", "junie", null],
  ["Ollama", "ollama", null],
  ["OpenRouter", "openrouter", null],
  ["Antigravity", "antigravity", null],
];

const ICONS: Record<string, string> = {
  gemini,
  geminicli,
  claude,
  claudecode,
  openai,
  codex,
  githubcopilot,
  grok,
  mistral,
  kimi,
  deepseek,
  qwen,
  zai,
  zhipu,
  minimax,
  opencode,
  cursor,
  cline,
  kilocode,
  kiro,
  openhands,
  junie,
  ollama,
  openrouter,
  antigravity,
};

const ALIASES: Record<string, string> = {
  agy: "antigravity",
  copilot: "githubcopilot",
  kilo: "kilocode",
  glm: "zhipu",
  chatglm: "zhipu",
};

const MATCH_KEYS = [...Object.keys(ICONS), ...Object.keys(ALIASES)].sort((a, b) => b.length - a.length);

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

function resolveSlug(value: string): string | undefined {
  const key = normalize(value);
  if (!key) return undefined;
  if (ICONS[key]) return key;
  if (ALIASES[key]) return ALIASES[key];
  const matched = MATCH_KEYS.find(candidate => key.includes(candidate));
  return matched ? (ALIASES[matched] ?? matched) : undefined;
}

/** Returns the raw SVG string for a provider key or display name, or undefined if unknown. */
export function providerIconSvg(...candidates: (string | null | undefined)[]): string | undefined {
  for (const candidate of candidates) {
    if (!candidate) continue;
    const slug = resolveSlug(candidate);
    if (slug && ICONS[slug]) return ICONS[slug];
  }
  return undefined;
}
