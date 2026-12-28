import type { DialogItem, DialogSection, DialogView } from "../dialog";
import { FINISH_DIALOG_SPECS, type FinishDialogContext, type FinishDialogItemId, type FinishDialogSectionId } from "./finish.ts";
import { HOSTS_DIALOG_SPECS, type HostsDialogContext, type HostsDialogItemId, type HostsDialogSectionId } from "./hosts.ts";
import { INSTALL_DIALOG_SPECS, type InstallDialogContext, type InstallDialogItemId, type InstallDialogSectionId } from "./install.ts";
import {
  LAUNCHER_BACKGROUND_DIALOG_SPECS,
  LAUNCHER_PLUGINS_DIALOG_SPECS,
  LAUNCHER_RENAME_DIALOG_SPECS,
  type LauncherBackgroundDialogContext,
  type LauncherBackgroundDialogItemId,
  type LauncherBackgroundDialogSectionId,
  type LauncherPluginsDialogContext,
  type LauncherPluginsDialogItemId,
  type LauncherPluginsDialogSectionId,
  type LauncherRenameDialogContext,
  type LauncherRenameDialogItemId,
  type LauncherRenameDialogSectionId,
} from "./launcher.ts";
import { PLUGIN_DIALOG_SPECS, type PluginDialogContext, type PluginDialogItemId, type PluginDialogSectionId } from "./plugin.ts";
import { QUOTA_DIALOG_SPECS, type QuotaDialogContext, type QuotaDialogItemId, type QuotaDialogSectionId } from "./quota.ts";
import { REMOTE_DIALOG_SPECS, type RemoteDialogContext, type RemoteDialogItemId, type RemoteDialogSectionId } from "./remote.ts";
import { SETTINGS_DIALOG_SPECS, type SettingsDialogContext, type SettingsDialogItemId, type SettingsDialogSectionId } from "./settings.ts";
import { XHANA_RULE_DIALOG_SPECS, type XhanaRuleDialogContext, type XhanaRuleDialogItemId, type XhanaRuleDialogSectionId } from "./xhanaRule.ts";
import type { DialogSpecs } from "./shared.ts";

export { parseCount } from "./shared.ts";
export type { AgentAccounts, AgentModes, AppInstallContext, DevicesContext, SettingsDialogContext } from "./settings.ts";
export type { QuotaDialogContext } from "./quota.ts";
export type { RemoteDialogContext } from "./remote.ts";
export type { HostRow, HostsDialogContext } from "./hosts.ts";
export type { InstallDialogContext } from "./install.ts";
export type { XhanaRuleDialogContext } from "./xhanaRule.ts";
export type { PluginDialogContext } from "./plugin.ts";
export type { LauncherBackgroundDialogContext, LauncherPluginEntry, LauncherPluginsDialogContext, LauncherRenameDialogContext } from "./launcher.ts";
export { exposeProblem, SCOPES } from "./remote.ts";

// 조립부 — 앱 전역의 다이얼로그 목록은 전부 여기 있다(흩지 않는다). 칸 정의는 items.ts,
// 띄우고 닫는 기계장치는 ../dialog.ts, 그리는 껍데기는 dialog/Dialog.tsx 하나다.
//
// 여는 자리는 문맥을 만들어 build*Dialog를 부르는 함수를 openDialog에 넘길 뿐이다. 그 함수가
// 신호를 읽으면 값이 바뀔 때마다 다시 조립되고, 껍데기는 같은 id의 칸을 제자리에서 고친다.

/** 다이얼로그 설계도 — 각 자리에 서는 칸·섹션 id를 뜨는 순서대로. */
export interface DialogBlueprint<Item extends string, Section extends string> {
  title: string;
  icon?: DialogView["icon"];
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

/** 설정 창(타이틀바 톱니). 5개 탭(일반·채팅·에이전트·알림·기기)으로 묶고 각 탭 내부를 하위 섹션 카드로 분리한다. 조건부: problem(settings.json을 못 쓸 때만). */
// prettier-ignore
const SETTINGS_DIALOG: DialogBlueprint<SettingsDialogItemId, SettingsDialogSectionId> = {
  title: "설정", icon: "settings", size: "wide", nav: true,
  header: ["close"], banner: ["problem"],
  sections: ["general", "chat", "agents", "notify", "devices"], footer: [],
};

/** 에이전트 사용량(하단바를 누르면). 섹션은 보이는 에이전트마다 하나. */
const QUOTA_DIALOG: DialogBlueprint<QuotaDialogItemId, QuotaDialogSectionId> = {
  title: "사용량", icon: "chart", size: "narrow", nav: false,
  header: ["display-mode", "refresh-all", "close"], banner: ["notice"], sections: ["agents"], footer: [],
  empty: "로그인된 에이전트가 없거나, 설정에서 비활성 되어 있습니다.",
};

/** 원격 접근(타이틀바, 데스크톱에서만). Easy Connect(QR 직접 연결)와 Private Connect(Tailscale) 두 길, 그리고 연결된 기기 관리. 조건부: problem(노출·철회에 실패했을 때), copy-link(tailnet 허용이 필요할 때), address(주소가 있을 때),
 * code(켜져 있을 때), keys(서명 키가 어디 있는지, 바닥줄 한 줄). 등록 요청 승인은 별도 모달에서 처리한다. */
const REMOTE_DIALOG: DialogBlueprint<RemoteDialogItemId, RemoteDialogSectionId> = {
  title: "원격 접근", size: "narrow", nav: false,
  header: ["close"], banner: ["problem", "copy-link"], sections: ["easy", "access", "address", "code", "devices"], footer: ["keys"],
};

/** 기기 전환(사이드바의 기기 이름). 데스크톱마다 상태·이름·버전 한 줄. 조건부: failure(동기화하지 못했을 때), stuck(전환하지 못했을 때). */
const HOSTS_DIALOG: DialogBlueprint<HostsDialogItemId, HostsDialogSectionId> = {
  title: "기기 전환", size: "narrow", nav: false,
  header: ["close"], banner: ["stuck", "failure"], sections: ["hosts"], footer: [],
};

/** 앱 설치 안내(브라우저 탭에서 연 등록 기기, 앱이 없을 때 한 번). iOS는 따라 할 순서를, 그 밖은 브라우저 설치 창 버튼을. */
const INSTALL_DIALOG: DialogBlueprint<InstallDialogItemId, InstallDialogSectionId> = {
  title: "앱 설치 하기", size: "narrow", nav: false,
  header: ["close"], banner: [], sections: ["why"], footer: ["later", "install"],
};

/** xhana 허용(설치된 에이전트의 규칙 파일에 xhana 규칙이 없을 때 실행마다 한 번, "허용 안 함"을 고른 에이전트는 다시 묻지 않음). */
const XHANA_RULE_DIALOG: DialogBlueprint<XhanaRuleDialogItemId, XhanaRuleDialogSectionId> = {
  title: "xhana 실행 허용", icon: "agent", size: "narrow", nav: false,
  header: ["close"], banner: [], sections: ["why"], footer: ["decline", "allow"],
};

/** 새 플러그인의 첫 실행(처음 보는 플러그인을 열거나 놓을 때 한 번). 닫으면 실행하지 않는다. */
const PLUGIN_DIALOG: DialogBlueprint<PluginDialogItemId, PluginDialogSectionId> = {
  title: "플러그인 확인", size: "narrow", nav: false,
  header: [], banner: [], sections: ["why"], footer: ["cancel", "run", "review"],
};

/** preset 수정 완료(스킬 화면, 쓰는 워크스페이스가 있을 때만). 닫으면 수정은 초안으로 남는다. */
const FINISH_DIALOG: DialogBlueprint<FinishDialogItemId, FinishDialogSectionId> = {
  title: "수정 완료", size: "narrow", nav: false,
  header: [], banner: [], sections: ["ask"], footer: ["cancel", "create", "overwrite"],
};

/** 프리뷰 홈 화면 앱·플러그인 추가 창. */
const LAUNCHER_PLUGINS_DIALOG: DialogBlueprint<LauncherPluginsDialogItemId, LauncherPluginsDialogSectionId> = {
  title: "앱 및 플러그인", size: "narrow", nav: false,
  header: ["close"], banner: [], sections: ["builtins", "plugins"], footer: [],
};

/** 프리뷰 홈 화면 아이콘 이름 변경 창. */
const LAUNCHER_RENAME_DIALOG: DialogBlueprint<LauncherRenameDialogItemId, LauncherRenameDialogSectionId> = {
  title: "이름 변경", size: "narrow", nav: false,
  header: ["close"], banner: [], sections: ["rename"], footer: [],
};

/** 프리뷰 홈 화면 배경 이미지 설정 창. */
const LAUNCHER_BACKGROUND_DIALOG: DialogBlueprint<LauncherBackgroundDialogItemId, LauncherBackgroundDialogSectionId> = {
  title: "배경 이미지 설정", size: "narrow", nav: false,
  header: ["close"], banner: [], sections: ["background"], footer: ["browse"],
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
    .filter((section) => section.items.length > 0 || (section.groups?.length ?? 0) > 0 || section.empty !== undefined);
  return {
    title: blueprint.title, icon: blueprint.icon, size: blueprint.size, nav: blueprint.nav, empty: blueprint.empty,
    status: specs.status?.(ctx),
    reorderSections: specs.reorderSections?.(ctx),
    header: items(blueprint.header), banner: items(blueprint.banner), sections, footer: items(blueprint.footer),
  };
}

export function buildSettingsDialog(ctx: SettingsDialogContext): DialogView {
  return assemble(SETTINGS_DIALOG, SETTINGS_DIALOG_SPECS, ctx);
}


export function buildQuotaDialog(ctx: QuotaDialogContext): DialogView {
  return assemble(QUOTA_DIALOG, QUOTA_DIALOG_SPECS, ctx);
}

export function buildRemoteDialog(ctx: RemoteDialogContext): DialogView {
  return assemble(REMOTE_DIALOG, REMOTE_DIALOG_SPECS, ctx);
}

export function buildHostsDialog(ctx: HostsDialogContext): DialogView {
  return assemble(HOSTS_DIALOG, HOSTS_DIALOG_SPECS, ctx);
}

export function buildInstallDialog(ctx: InstallDialogContext): DialogView {
  return assemble(INSTALL_DIALOG, INSTALL_DIALOG_SPECS, ctx);
}

export function buildXhanaRuleDialog(ctx: XhanaRuleDialogContext): DialogView {
  return assemble(XHANA_RULE_DIALOG, XHANA_RULE_DIALOG_SPECS, ctx);
}

export function buildPluginDialog(ctx: PluginDialogContext): DialogView {
  return assemble(PLUGIN_DIALOG, PLUGIN_DIALOG_SPECS, ctx);
}

export function buildFinishDialog(ctx: FinishDialogContext): DialogView {
  return assemble(FINISH_DIALOG, FINISH_DIALOG_SPECS, ctx);
}

export function buildLauncherPluginsDialog(ctx: LauncherPluginsDialogContext): DialogView {
  return assemble(LAUNCHER_PLUGINS_DIALOG, LAUNCHER_PLUGINS_DIALOG_SPECS, ctx);
}

export function buildLauncherRenameDialog(ctx: LauncherRenameDialogContext): DialogView {
  return assemble(LAUNCHER_RENAME_DIALOG, LAUNCHER_RENAME_DIALOG_SPECS, ctx);
}

export function buildLauncherBackgroundDialog(ctx: LauncherBackgroundDialogContext): DialogView {
  return assemble(LAUNCHER_BACKGROUND_DIALOG, LAUNCHER_BACKGROUND_DIALOG_SPECS, ctx);
}
