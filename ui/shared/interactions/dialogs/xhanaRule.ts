import { closeButton, type DialogSpecs } from "./shared.ts";

// ── xhana 허용 규칙 ──────────────────────────────────────────────────────────────

/** 에이전트 자기 규칙 파일이 아직 xhana를 묻지 않고 실행하게 하지 않을 때. 허용하면 그 파일에 규칙 한 줄을 넣는다. */
export interface XhanaRuleDialogContext {
  name: string;
  /** 규칙을 넣을 파일(데스크톱 경로)과 넣을 규칙(백엔드 것 그대로). */
  file: string;
  rule: string;
  /** 넣다가 실패한 이유 코드(없으면 null). */
  failure: string | null;
  allow: () => void;
  /** 허용 안 함 — 답을 기억해 다시 묻지 않는다(설정의 에이전트 권한에서 언제든 허용). */
  decline: () => void;
  /** 닫기 — 아무것도 쓰지 않고, 다음 실행 때 다시 묻는다. */
  close: () => void;
}
export type XhanaRuleDialogItemId = "close" | "decline" | "allow";
export type XhanaRuleDialogSectionId = "why";

const WRITE = "설정 파일에 쓰지 못했어요. 잠시 뒤 다시 해 주세요.";
const FAILURES: Record<string, string> = {
  FORMAT: "설정 파일을 그대로 지키며 고칠 수 없는 모양이에요(주석 등). 파일은 건드리지 않았어요.",
};

export const XHANA_RULE_DIALOG_SPECS: DialogSpecs<XhanaRuleDialogItemId, XhanaRuleDialogSectionId, XhanaRuleDialogContext> = {
  items: {
    close: (ctx) => closeButton(ctx.close),
    decline: (ctx) => ({ kind: "button", id: "decline", label: "허용 안 함", run: ctx.decline }),
    allow: (ctx) => ({ kind: "button", id: "allow", label: "허용", primary: true, run: ctx.allow }),
  },
  sections: {
    why: (ctx) => ({
      id: "why",
      title: `${ctx.name}가 xhana를 묻지 않고 실행하게 할까요?`,
      items: [
        { kind: "note", id: "why", text: `${ctx.name}의 터미널 샌드박스가 이 앱으로 가는 연결을 막아서, xhana를 부를 때마다 실행 승인을 물어요.` },
        { kind: "note", id: "what", text: "허용하면 아래 설정 파일에 규칙 한 줄만 넣고 다른 설정은 그대로 둬요. xhana 명령 하나만 있는 줄만 통과하고, ; & | 로 이은 명령이나 리다이렉트·치환이 붙은 줄은 지금처럼 물어요." },
        { kind: "note", id: "file", tone: "muted", label: "파일", text: ctx.file },
        { kind: "note", id: "rule", tone: "muted", label: "규칙", text: ctx.rule },
        ...(ctx.failure ? [{ kind: "note" as const, id: "failure", tone: "danger" as const, text: FAILURES[ctx.failure] ?? WRITE }] : []),
      ],
    }),
  },
};
