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
export const properties = {
  Thinking: {label:"Thinking Lang", options:languages},
  DelegateLang: {label:"Delegate Lang", options:languages},
  ReportLang: {label:"Report Lang", options:languages},
  ReportType: {label:"보고데이터 전달 방식", defaultValue:"md", options:["md","inline","yaml","txt","json"]},
};
export type PropertyKind = keyof typeof properties;
export const property = (key:string | null) => key && Object.hasOwn(properties,key) ? properties[key as keyof typeof properties] : undefined;
