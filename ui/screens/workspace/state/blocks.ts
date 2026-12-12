const markdownLinks = "{{#if references}}\n## Available skills\n{{#each references}}- {{name}} ({{path}}){{#if description}}: {{description}}{{/if}}\n{{/each}}{{/if}}";
const communication = "{{#if links}}\n## Communication\n{{#each links}}- {{name}}{{#if description}} · {{description}}{{/if}} · Send in {{send}}, receive in {{receive}}.\n{{#each messages}}  - {{action}} {{kind}} {{tag}} · {{language}}{{#if skill}} · {{skill.path}}{{/if}}\n{{/each}}{{/each}}{{/if}}";
const modelRules = "{{#if models}}\n## Model rules\n{{#each models}}- {{role}} · `{{name}}`{{#if when}}: {{when}}{{/if}}\n{{/each}}{{/if}}";
const instructions = "{{#if stack}}\n## Instructions\n{{#each stack}}- {{text}}\n{{/each}}{{/if}}";
export function documentBody(text: string, path: string, preset = true) {

  if (preset && path === "SKILLs.yaml")
    return text.replace(/\r?\nroles:[\s\S]*$/, "\nroles:{{yaml.roles}}\n{{#if links}}communication:{{yaml.communication}}\n{{/if}}{{#if stack}}instructions:{{yaml.instructions}}\n{{/if}}");
  if (/\.ya?ml$/i.test(path))
    return text + "{{#if references}}\ndocuments:{{yaml.documents}}{{/if}}{{#if links}}\ncommunication:{{yaml.communication}}{{/if}}{{#if stack}}\ninstructions:{{yaml.instructions}}{{/if}}";
  const body = preset ? text.replace(/\r?\n## Available skills[\s\S]*$/, "\n") : text;
  // A document that already places its model rules keeps them where they are.
  return body + markdownLinks + communication + (body.includes("{{#if models}}") ? "" : modelRules) + instructions;
}

export type Block = { source: string; key?: string };
export function templateBlocks(text: string) {
  const blocks: Block[] = [];
  let pos = 0, depth = 0, start = 0, key = "";
  for (const match of text.matchAll(/\{\{([\s\S]*?)\}\}/g)) {
    const tag = match[1]!.trim();
    if (!depth) {
      start = match.index;
      if (start > pos) blocks.push({source:text.slice(pos,start)});
      key = tag.replace(/^#\w+\s+/, "");
    }
    if (tag.startsWith("#")) depth++;
    if (tag.startsWith("/") && depth) depth--;
    if (!depth) {
      pos = match.index + match[0].length;
      blocks.push({source:text.slice(start,pos),key});
    }
  }
  if (depth) blocks.push({source:text.slice(start), key});
  else if (pos < text.length) blocks.push({source:text.slice(pos)});
  return blocks;
}

export function uniquePath(name: string, used: string[]) {
  const paths = new Set(used.map(p => p.toLowerCase()));
  let path = name;
  // Number before the extension, or at the end when there is none, so every round changes the name.
  const dot = /\.[^./\\]+$/.exec(name)?.index ?? name.length;
  for (let i = 2; paths.has(path.toLowerCase()); i++)
    path = name.slice(0, dot) + "-" + i + name.slice(dot);
  return path;
}

const labels: Record<string, string> = {
  cli: "실행 경로", agent: "에이전트", model: "모델", effort: "추론 강도",
  title: "작업 제목", tab: "탭", "Parent tab": "상위 탭", "Your tab": "현재 탭",
  command: "명령", worktree: "작업 트리", question: "질문", answer: "답변",
  summary: "요약", "title of the result": "결과 제목",
  "purpose of the work and why": "작업 목적", "scope of the work": "작업 범위",
  "constraints and requirements": "제약 조건", "expected result and completion condition": "완료 조건",
  "1-3 answers in a single line": "한 줄 답변", "...": "입력값",
};
export const languages = ["English", "Korean", "Japanese", "Chinese", "Spanish", "French", "German"];
const tags = ["[ASK]", "[ANSWER]", "[DONE]", "[DONE:INLINE]", "[TASK]"];
export function parts(text: string, paths: string[]) {
  const result: { value: string; start: number; label?: string; options?: string[] }[] = [];
  let pos = 0;
  const pattern = /<([^<>\r\n]+)>|\[[A-Z:]+\]|\b(?:English|Korean|Japanese|Chinese|Spanish|French|German)\b|[\w./-]{1,255}\.(?:md|ya?ml)\b|(?:gpt|claude|gemini)-[\w.-]+|\b(?:codex|claude|antigravity|low|medium|high|xhigh|max)\b/gi;
  for (const m of text.matchAll(pattern)) {
    const value = m[0], key = m[1], start = m.index;
    const options = languages.includes(value) ? languages : tags.includes(value) ? tags
      : paths.includes(value) ? paths : undefined;
    if (!options && !key) continue;
    if (start > pos) result.push({ value: text.slice(pos, start), start: pos });
    result.push({ value, start, options, label: key ? (Object.hasOwn(labels,key) ? labels[key] : key) : undefined });
    pos = start + value.length;
  }
  if (pos < text.length) result.push({ value: text.slice(pos), start: pos });
  return result;
}

const fileLabels: Record<string,string> = {
  md:"Markdown file", markdown:"Markdown file", inline:"명령에 포함(무파일)",
  yaml:"YAML file", txt:"Plain text file", json:"JSON file",
};
export const formatLabel = (value:string) => Object.hasOwn(fileLabels,value) ? fileLabels[value]! : value;
export const properties = {
  Thinking: {label:"Thinking Lang", options:languages},
  DelegateLang: {label:"Delegate Lang", options:languages},
  ReportLang: {label:"Report Lang", options:languages},
  ReportType: {label:"보고데이터 전달 방식", defaultValue:"md", options:["md","inline","yaml","txt","json"]},
};
export type PropertyKind = keyof typeof properties;
export const property = (key:string | null) => key && Object.hasOwn(properties,key) ? properties[key as keyof typeof properties] : undefined;

export type Prompt = { before:string; text:string; after:string; yaml:boolean };

// Keep the YAML field and its generated collection together when moving a block.
export function documentBlocks(source:string) {
  const blocks = templateBlocks(source);
  for (const [i,block] of blocks.entries()) {
    if (!block.key || !/^yaml\.(roles|documents|communication|instructions)$/.test(block.key)) continue;
    const previous = blocks[i-1], next = blocks[i+1];
    if (previous && !previous.key) {
      const label = /[^\r\n]+:[ \t]*$/.exec(previous.source);
      if (label) {
        block.source = label[0]+block.source;
        previous.source = previous.source.slice(0,label.index);
      }
    }
    if (next && !next.key) {
      const newline = /^\r?\n/.exec(next.source)?.[0] ?? "";
      block.source += newline;
      next.source = next.source.slice(newline.length);
    }
  }
  return blocks;
}

export function injectionPrompt(block:Block): Prompt | undefined {
  if (!block.key || !/^(models|links|stack|references|yaml\.(roles|documents|communication|instructions))$/.test(block.key)) return;
  const opening = /^\{\{\s*#if\s+[^}]+\}\}/.exec(block.source)?.[0] ?? "";
  const rest = block.source.slice(opening.length);
  const at = rest.search(/\{\{\s*(?:#each\s+|yaml\.)/);
  if (at < 0) return;
  const prefix = rest.slice(0,at);
  const leading = /^\s*/.exec(prefix)?.[0] ?? "";
  const text = prefix.trim();
  return {
    before:opening+leading,
    text,
    after:rest.slice(leading.length+text.length),
    yaml:rest.slice(at).startsWith("{{yaml."),
  };
}
