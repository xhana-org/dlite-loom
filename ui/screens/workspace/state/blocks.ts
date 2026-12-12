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
