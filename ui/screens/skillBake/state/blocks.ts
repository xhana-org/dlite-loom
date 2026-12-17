export function uniquePath(name: string, used: string[]) {
  const paths = new Set(used.map(p => p.toLowerCase()));
  let path = name;
  // Number before the extension, or at the end when there is none, so every round changes the name.
  const dot = /\.[^./\\]+$/.exec(name)?.index ?? name.length;
  for (let i = 2; paths.has(path.toLowerCase()); i++)
    path = name.slice(0, dot) + "-" + i + name.slice(dot);
  return path;
}

/** Values are written into documents as they are; the labels are what the editor shows for them. */
const languageLabels: Record<string,string> = {
  English:"영어", Korean:"한국어", Japanese:"일본어", Chinese:"중국어", Spanish:"스페인어", French:"프랑스어", German:"독일어",
};
export const languages = Object.keys(languageLabels);
const languageLabel = (value:string) => Object.hasOwn(languageLabels,value) ? languageLabels[value]! : value;

const fileLabels: Record<string,string> = {
  md:"Markdown 파일", markdown:"Markdown 파일", inline:"명령에 포함(무파일)",
  yaml:"YAML 파일", txt:"텍스트 파일", json:"JSON 파일",
};
export const formatLabel = (value:string) => Object.hasOwn(fileLabels,value) ? fileLabels[value]! : value;
/** A value picked from options or typed in; `display` is the label an option shows, the value itself when absent. */
export type FieldDefinition = { label: string; options: readonly string[]; defaultValue?: string; display?: (value:string) => string };
/** Features a node carries in its stack. */
export const properties = {
  Thinking: {label:"사고 언어", options:languages, display:languageLabel},
  MessageLang: {label:"에이전트간 통신 언어", options:languages, display:languageLabel},
  MessageFormat: {label:"통신 포맷", defaultValue:"md", options:["md","inline","yaml","txt","json"], display:formatLabel},
} satisfies Record<string, FieldDefinition>;
export type PropertyKind = keyof typeof properties;
/** Turnarounds two worker seats get on a pair before a user writes again: the graph sets 1 to 100. */
export const ROUND_TRIPS = 5;
export const MAX_ROUND_TRIPS = 100;
export const roundTripsField: FieldDefinition = {
  label: "워커 간 왕복 한도", defaultValue: String(ROUND_TRIPS), options: ["3", "5", "10", "20", "50", "100"],
  display: value => `${value}회`,
};
/** A turnaround limit typed or picked, or null when it is not one the graph may hold. */
export function parseRoundTrips(text: string): number | null {
  const n = Number(text.trim());
  return Number.isInteger(n) && n >= 1 && n <= MAX_ROUND_TRIPS ? n : null;
}
export const property = (key:string | null) => key && Object.hasOwn(properties,key) ? properties[key as PropertyKind] : undefined;
/** What a node writes in to every agent it talks to: shown under the node and on each of its connections. */
export const communicationKinds = ["MessageLang", "MessageFormat"] as const;
export type CommunicationKind = (typeof communicationKinds)[number];
export const isCommunication = (kind: string): kind is CommunicationKind =>
  (communicationKinds as readonly string[]).includes(kind);
/** Labels for the instruction kinds skill_bake writes. */
const instructionLabels: Record<string, string> = {
  Thinking: properties.Thinking.label,
};
export const instructionLabel = (kind?: string) => kind ? instructionLabels[kind] : undefined;
