import type { CountRule, SettingKey } from "../../../services/settings";

/** One row on the settings screen. Limits and defaults are the backend's (core/policy KEYS). */
export type Row = {
  key:SettingKey;
  label:string;
  hint:string;
  /** Count rows: the unit after the number. */
  unit?:string;
  /** Toggle rows: the two choices, false first. */
  choices?:[string,string];
};
export type Group = { id:string; title:string; rows:Row[] };

/** The screen's sections in order. A new setting gets its row here once core/policy has its key. */
export const GROUPS:Group[] = [
  { id:"chat", title:"채팅", rows:[
    { key:"chat.historyLines", label:"기록 보관 줄 수", unit:"줄",
      hint:"세션마다 채팅 기록을 이만큼 보관하고, 넘으면 오래된 줄부터 버려요." },
  ]},
  { id:"usage", title:"사용량", rows:[
    { key:"usage.showUsed", label:"표시 방식", choices:["남음","사용됨"],
      hint:"하단바와 사용량 창에서 남은 양과 쓴 양 중 무엇을 보여줄지 골라요." },
  ]},
];

/** The typed count, or null when it isn't a whole number within the backend's limits. */
export function parseCount(text:string, rule:Pick<CountRule,"min"|"max">):number|null {
  const trimmed = text.trim().replaceAll(",","");
  if(!/^\d+$/.test(trimmed))return null;
  const value = Number(trimmed);
  return value>=rule.min && value<=rule.max ? value : null;
}
