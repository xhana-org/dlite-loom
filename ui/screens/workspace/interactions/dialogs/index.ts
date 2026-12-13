import type { DialogItem, DialogSection, DialogView } from "../dialog";
import {
  NEW_CHAT_DIALOG_SPECS,
  QUOTA_DIALOG_SPECS,
  SETTINGS_DIALOG_SPECS,
  type DialogSpecs,
  type NewChatDialogContext,
  type NewChatDialogItemId,
  type NewChatDialogSectionId,
  type QuotaDialogContext,
  type QuotaDialogItemId,
  type QuotaDialogSectionId,
  type SettingsDialogContext,
  type SettingsDialogItemId,
  type SettingsDialogSectionId,
} from "./items.ts";

export { catalogModels, chatRoles, modelKey, parseCount, STANDALONE } from "./items.ts";
export type { ChatModel, ChatRole, NewChatDialogContext, QuotaDialogContext, SettingsDialogContext } from "./items.ts";

// 조립부 — 앱 전역의 다이얼로그 목록은 전부 여기 있다(흩지 않는다). 칸 정의는 items.ts,
// 띄우고 닫는 기계장치는 ../dialog.ts, 그리는 껍데기는 dialog/Dialog.tsx 하나다.
//
// 여는 자리는 문맥을 만들어 build*Dialog를 부르는 함수를 openDialog에 넘길 뿐이다. 그 함수가
// 신호를 읽으면 값이 바뀔 때마다 다시 조립되고, 껍데기는 같은 id의 칸을 제자리에서 고친다.

/** 다이얼로그 설계도 — 각 자리에 서는 칸·섹션 id를 뜨는 순서대로. */
export interface DialogBlueprint<Item extends string, Section extends string> {
  title: string;
  size: DialogView["size"];
  nav: boolean;
  header: readonly Item[];
  banner: readonly Item[];
  sections: readonly Section[];
  footer: readonly Item[];
  /** 섹션이 하나도 서지 않을 때 보일 글. */
  empty?: string;
}

// ── 다이얼로그 목록 ────────────────────────────────────────────────────────────

/** 설정 창(타이틀바 톱니). 섹션은 settings/catalog의 분류마다 하나. 조건부: problem(settings.json을 못 쓸 때만). */
const SETTINGS_DIALOG: DialogBlueprint<SettingsDialogItemId, SettingsDialogSectionId> = {
  title: "설정", size: "wide", nav: true,
  header: ["close"], banner: ["problem"], sections: ["groups"], footer: [],
};

/** 에이전트 사용량(하단바를 누르면). 섹션은 보이는 에이전트마다 하나. */
const QUOTA_DIALOG: DialogBlueprint<QuotaDialogItemId, QuotaDialogSectionId> = {
  title: "에이전트 사용량", size: "narrow", nav: false,
  header: ["show-left", "show-used", "close"], banner: [], sections: ["agents"], footer: [],
  empty: "로그인된 에이전트가 없습니다.",
};

/** 새 채팅(채팅 화면에 에이전트가 없을 때). 역할은 프로젝트의 역할 노드 + 단독, 모델은 그 역할의
 * 모델 노드에서 켠 것(없으면 프로젝트 모델 정의 전체). 조건부: not-ready(셸 프롬프트가 안 보일 때),
 * role-note(역할에 켠 모델이 없을 때). */
const NEW_CHAT_DIALOG: DialogBlueprint<NewChatDialogItemId, NewChatDialogSectionId> = {
  title: "새 채팅", size: "narrow", nav: false,
  header: [], banner: ["not-ready"], sections: ["start"], footer: ["cancel", "create"],
};

/** 모든 다이얼로그가 지나는 유일한 조립 경로. null인 칸·섹션과, 빈 글이 없는 빈 섹션은 빠진다. */
export function assemble<Item extends string, Section extends string, Ctx>(
  blueprint: DialogBlueprint<Item, Section>,
  specs: DialogSpecs<Item, Section, Ctx>,
  ctx: Ctx,
): DialogView {
  const items = (ids: readonly Item[]) =>
    ids.map((id) => specs.items[id](ctx)).filter((item): item is DialogItem => item !== null);
  const sections: DialogSection[] = blueprint.sections
    .flatMap((id) => specs.sections[id](ctx) ?? [])
    .filter((section) => section.items.length > 0 || section.empty !== undefined);
  return {
    title: blueprint.title, size: blueprint.size, nav: blueprint.nav, empty: blueprint.empty,
    status: specs.status?.(ctx),
    header: items(blueprint.header), banner: items(blueprint.banner), sections, footer: items(blueprint.footer),
  };
}

export function buildSettingsDialog(ctx: SettingsDialogContext): DialogView {
  return assemble(SETTINGS_DIALOG, SETTINGS_DIALOG_SPECS, ctx);
}

export function buildNewChatDialog(ctx: NewChatDialogContext): DialogView {
  return assemble(NEW_CHAT_DIALOG, NEW_CHAT_DIALOG_SPECS, ctx);
}

export function buildQuotaDialog(ctx: QuotaDialogContext): DialogView {
  return assemble(QUOTA_DIALOG, QUOTA_DIALOG_SPECS, ctx);
}
