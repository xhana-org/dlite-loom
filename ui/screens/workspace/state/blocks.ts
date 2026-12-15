export function uniquePath(name: string, used: string[]) {
  const paths = new Set(used.map(p => p.toLowerCase()));
  let path = name;
  // Number before the extension, or at the end when there is none, so every round changes the name.
  const dot = /\.[^./\\]+$/.exec(name)?.index ?? name.length;
  for (let i = 2; paths.has(path.toLowerCase()); i++)
    path = name.slice(0, dot) + "-" + i + name.slice(dot);
  return path;
}

export const languages = ["English", "Korean", "Japanese", "Chinese", "Spanish", "French", "German"];

const fileLabels: Record<string,string> = {
  md:"Markdown file", markdown:"Markdown file", inline:"명령에 포함(무파일)",
  yaml:"YAML file", txt:"Plain text file", json:"JSON file",
};
export const formatLabel = (value:string) => Object.hasOwn(fileLabels,value) ? fileLabels[value]! : value;
/** A value picked from options or typed in. */
export type FieldDefinition = { label: string; options: readonly string[]; defaultValue?: string };
/** Features a node carries in its stack. */
export const properties = {
  Thinking: {label:"Thinking Lang", options:languages},
  ReportType: {label:"보고데이터 전달 방식", defaultValue:"md", options:["md","inline","yaml","txt","json"]},
} satisfies Record<string, FieldDefinition>;
export type PropertyKind = keyof typeof properties;
export const property = (key:string | null) => key && Object.hasOwn(properties,key) ? properties[key as PropertyKind] : undefined;
/** A connection's languages: what its `from` side writes in (`request`) and what its `to` side writes in (`response`). */
export const connectionLanguages = {
  request: {label:"Request Lang", options:languages},
  response: {label:"Response Lang", options:languages},
} satisfies Record<string, FieldDefinition>;
/** Labels for the instruction kinds skill_bake writes. */
const instructionLabels: Record<string, string> = {
  Thinking: properties.Thinking.label,
  ReportType: properties.ReportType.label,
  MessageLang: "Message Lang",
};
export const instructionLabel = (kind?: string) => kind ? instructionLabels[kind] : undefined;
