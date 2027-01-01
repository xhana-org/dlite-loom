import antigravity from "./providers/antigravity-color.svg?raw";
import auggie from "./providers/auggie.svg?raw";
import claudecode from "./providers/claudecode-color.svg?raw";
import cline from "./providers/cline.svg?raw";
import codebuddy from "./providers/codebuddy-color.svg?raw";
import codex from "./providers/codex-color.svg?raw";
import cursor from "./providers/cursor.svg?raw";
import deepseek from "./providers/deepseek-color.svg?raw";
import droid from "./providers/droid.svg?raw";
import gemini from "./providers/gemini-color.svg?raw";
import geminicli from "./providers/geminicli-color.svg?raw";
import githubcopilot from "./providers/githubcopilot.svg?raw";
import gitlab from "./providers/gitlab-color.svg?raw";
import goose from "./providers/goose.svg?raw";
import grok from "./providers/grok.svg?raw";
import junie from "./providers/junie-color.svg?raw";
import kilocode from "./providers/kilocode.svg?raw";
import kimi from "./providers/kimi-color.svg?raw";
import kiro from "./providers/kiro-color.svg?raw";
import minimax from "./providers/minimax-color.svg?raw";
import mistral from "./providers/mistral-color.svg?raw";
import muse from "./providers/muse-color.svg?raw";
import ollama from "./providers/ollama.svg?raw";
import openai from "./providers/openai.svg?raw";
import opencode from "./providers/opencode.svg?raw";
import openhands from "./providers/openhands-color.svg?raw";
import openrouter from "./providers/openrouter-color.svg?raw";
import pi from "./providers/pi.svg?raw";
import poolside from "./providers/poolside-color.svg?raw";
import qwen from "./providers/qwen-color.svg?raw";
import snowflake from "./providers/snowflake-color.svg?raw";
import zai from "./providers/zai.svg?raw";
import zhipu from "./providers/zhipu-color.svg?raw";

export type ProviderIconSpec = readonly [displayName: string, primarySlug: string, altSlug: string | null];

/** Pruned LobeHub provider icon list (color variant preferred, monochrome fallback). */
export const AI_PROVIDER_ICONS: readonly ProviderIconSpec[] = [
  ["Gemini", "gemini", "geminicli"],
  ["Claude", "claudecode", null],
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
  ["Goose", "goose", null],
  ["Auggie", "auggie", null],
  ["Muse Code", "muse", null],
  ["Poolside", "poolside", null],
  ["CodeBuddy", "codebuddy", null],
  ["Factory Droid", "droid", null],
  ["Cortex Code", "snowflake", null],
  ["GitLab Duo", "gitlab", null],
  ["Pi", "pi", null],
];

const ICONS: Record<string, string> = {
  gemini,
  geminicli,
  claude: claudecode,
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
  goose,
  auggie,
  muse,
  poolside,
  codebuddy,
  droid,
  snowflake,
  gitlab,
  pi,
};

const ALIASES: Record<string, string> = {
  agy: "antigravity",
  augment: "auggie",
  copilot: "githubcopilot",
  cortex: "snowflake",
  duo: "gitlab",
  factory: "droid",
  kilo: "kilocode",
  glm: "zhipu",
  chatglm: "zhipu",
  vibe: "mistral",
};

const MATCH_KEYS = [...Object.keys(ICONS), ...Object.keys(ALIASES)]
  .filter(key => key.length >= 3)
  .sort((a, b) => b.length - a.length);

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

function resolveSlug(value: string): string | undefined {
  const key = normalize(value);
  if (!key) return undefined;
  if (ICONS[key]) return key;
  if (ALIASES[key]) return ALIASES[key];
  for (const token of value.trim().toLowerCase().split(/[^a-z0-9]+/)) {
    if (!token) continue;
    if (ICONS[token]) return token;
    if (ALIASES[token]) return ALIASES[token];
  }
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
