import type { DialogItem } from "../dialog";
import { closeButton, type DialogSpecs } from "./shared.ts";

// ── 앱 설치 안내 ─────────────────────────────────────────────────────────────

/** 브라우저 탭에서 연 등록 기기에 홈 화면 앱이 없을 때. prompt = 브라우저가 설치 창을 띄울 수 있음, steps = 직접 따라 할 순서(iOS). */
export interface InstallDialogContext {
  way: { kind: "prompt" } | { kind: "steps"; steps: readonly string[] };
  /** "나중에"를 누른 뒤: 설정에서 언제든 설치할 수 있다고 알리고 닫기만 남는다. */
  later: boolean;
  install: () => void;
  /** 나중에(그 뒤 안내를 보인다). */
  postpone: () => void;
  close: () => void;
}
const LATER_HINT = "설정 → 기기에서 언제든지 앱으로 설치할 수 있어요.";
export type InstallDialogItemId = "close" | "later" | "install";
export type InstallDialogSectionId = "why";

export const INSTALL_DIALOG_SPECS: DialogSpecs<
  InstallDialogItemId,
  InstallDialogSectionId,
  InstallDialogContext
> = {
  items: {
    close: (ctx) => closeButton(ctx.close),
    later: (ctx) =>
      ctx.way.kind === "prompt" && !ctx.later
        ? { kind: "button", id: "later", label: "나중에", run: ctx.postpone }
        : null,
    install: (ctx) =>
      ctx.way.kind === "prompt" && !ctx.later
        ? {
            kind: "button",
            id: "install",
            label: "현재 기기에 설치하기",
            primary: true,
            run: ctx.install,
          }
        : {
            kind: "button",
            id: "install",
            label: "확인",
            primary: true,
            run: ctx.close,
          },
  },
  sections: {
    why: (ctx) =>
      ctx.later
        ? {
            id: "why",
            title: "나중에 설치할 수 있어요",
            items: [{ kind: "note", id: "later", text: LATER_HINT }],
          }
        : {
            id: "why",
            title: "이 기기에 앱이 설치돼 있지 않아요",
            items: [
              {
                kind: "note",
                id: "why",
                text: "이 앱은 Progressive Web App(PWA)기술이 적용된 웹앱입니다. 설치하여 앱처럼 사용할 수 있고, 작업완료, 작업 개시 등 알림 설정도 가능합니다.",
              },
              ...(ctx.way.kind === "steps"
                ? [
                    ...ctx.way.steps.map(
                      (step, i): DialogItem => ({
                        kind: "note",
                        id: `step-${i}`,
                        text: `${i + 1}. ${step}`,
                      }),
                    ),
                    {
                      kind: "note",
                      id: "later",
                      tone: "muted",
                      text: LATER_HINT,
                    } as DialogItem,
                  ]
                : []),
            ],
          },
  },
};
