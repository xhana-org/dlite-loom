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
const LATER_HINT = "설정 → 모바일에서 언제든지 앱으로 설치할 수 있어요.";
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
            label: "홈 화면에 추가",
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
                text: "홈 화면에 추가하면 앱처럼 바로 열고, 알림도 받을 수 있어요. 등록은 그대로 이어져요.",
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
