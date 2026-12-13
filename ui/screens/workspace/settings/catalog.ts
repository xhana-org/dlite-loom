import type { SettingKey } from "../../../services/settings";

/** One row on the settings screen (interactions/dialogs builds its field). Limits and defaults are the backend's (core/policy KEYS). */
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
  { id:"appearance", title:"화면 및 접근성", rows:[
    { key:"appearance.largeText", label:"글자 크기", choices:["기본","크게"], hint:"버튼과 입력란, 안내 문구를 크게 표시해요." },
    { key:"appearance.highContrast", label:"대비", choices:["기본","높게"], hint:"컨트롤의 윤곽과 글자를 선명하게 표시해요." },
    { key:"appearance.reduceMotion", label:"동작 줄이기", choices:["끔","켬"], hint:"화면 전환과 버튼 효과를 줄여요." },
  ]},
  { id:"chat", title:"채팅", rows:[
    { key:"chat.historyLines", label:"기록 보관 줄 수", unit:"줄",
      hint:"세션마다 채팅 기록을 이만큼 보관하고, 넘으면 오래된 줄부터 버려요." },
  ]},
  { id:"usage", title:"사용량", rows:[
    { key:"usage.showUsed", label:"표시 방식", choices:["남음","사용됨"],
      hint:"하단바와 사용량 창에서 남은 양과 쓴 양 중 무엇을 보여줄지 골라요." },
  ]},
  { id:"terminal", title:"터미널", rows:[
    { key:"terminal.columns", label:"터미널 폭", unit:"칸",
      hint:"에이전트가 보는 터미널 크기예요. 창 크기와 상관없이 고정돼서, 창을 바꿔도 에이전트가 화면을 다시 그리지 않아요. 터미널 보기는 넘치면 스크롤돼요." },
    { key:"terminal.rows", label:"터미널 높이", unit:"줄",
      hint:"바꾸면 열린 터미널에 한 번 적용돼요." },
  ]},
];
