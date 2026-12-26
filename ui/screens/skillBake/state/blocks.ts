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
export type FieldDefinition = { label: string; options: readonly string[]; defaultValue?: string; optional?: boolean; display?: (value:string) => string };
/** Settings a node may hold, by their key in its `settings`. */
export const properties = {
  thinking: {label:"사고 언어", options:languages, optional:true, display:languageLabel},
  messageLang: {label:"에이전트간 통신 언어", options:languages, display:languageLabel},
  messageFormat: {label:"통신 포맷", defaultValue:"md", options:["md","inline","yaml","txt","json"], display:formatLabel},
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
/** Labels for the instruction kinds skill_bake writes. */
const instructionLabels: Record<string, string> = {
  Thinking: properties.thinking.label,
};
export const instructionLabel = (kind?: string) => kind ? instructionLabels[kind] : undefined;
