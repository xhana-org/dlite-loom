import Bug from "@lucide/solid/icons/bug";
import ImagePlus from "@lucide/solid/icons/image-plus";
import Lightbulb from "@lucide/solid/icons/lightbulb";
import SendHorizontal from "@lucide/solid/icons/send-horizontal";
import X from "@lucide/solid/icons/x";
import { createEffect, createSignal, onSettled, Show } from "solid-js";
import { localDesktop, viaEasy } from "../../services/host";
import { pageVersion } from "../../services/host/version";
import { desktop } from "../../services/native";
import { REPORT_LIMITS, REPORT_MAX_TEXT, sendReport, type ReportDevice, type ReportKind } from "../../services/report";
import { CyclePicker } from "../../shared/components/CyclePicker";
import { ImageTray } from "../../shared/components/ImageTray";
import { MatrixToggle } from "../../shared/components/MatrixToggle";
import { createImageTray, pastedImages, type TrayRefusal } from "../../shared/images/imageTray";
import { base64 } from "../../shared/images/shrink";
import { attachSheetPull, type SheetPullHandle } from "../../shared/interactions/sheetPull";
import { postNotice } from "../../shared/interactions/notices";
import { installed } from "../../shared/platform/installed";
import { shouldReduceMotion } from "../../shared/state/settings";
import { responsive } from "../../shared/tokens/responsive";
import * as css from "./ReportSheet.css";

const KINDS: readonly { value: ReportKind; label: string }[] = [
  { value: "bug", label: "버그 제보" },
  { value: "idea", label: "개선 건의" },
];
const PLACEHOLDERS: Record<ReportKind, string> = {
  bug: "무엇을 하다가 어떤 문제가 생겼는지 적어 주세요.\n스크린샷은 Ctrl+V로 붙여 넣을 수 있어요.",
  idea: "어떤 점이 나아지면 좋을지 적어 주세요.\n참고 이미지는 Ctrl+V로 붙여 넣을 수 있어요.",
};
const REFUSALS: Record<TrayRefusal, string> = {
  "too-many": `이미지는 ${REPORT_LIMITS.max}장까지 붙일 수 있어요.`,
  "too-large": `이미지는 합쳐서 ${REPORT_LIMITS.maxBytes >> 20}MB까지 보낼 수 있어요.`,
  unsupported: "이 형식의 이미지는 보낼 수 없어요. PNG·JPEG·WebP·GIF를 붙여 주세요.",
};
const FAILURES: Record<string, string> = {
  REPORT_EMPTY: "내용을 적거나 이미지를 붙여 주세요.",
  REPORT_TOO_LONG: `글은 ${REPORT_MAX_TEXT}자까지 보낼 수 있어요.`,
  REPORT_TOO_MANY: REFUSALS["too-many"],
  REPORT_TOO_LARGE: REFUSALS["too-large"],
  REPORT_IMAGE: REFUSALS.unsupported,
  REPORT_BUSY: "방금 제보를 보냈어요. 잠시 뒤 다시 보내 주세요.",
  REPORT_LIMITED: "제보가 많이 몰렸어요. 1분쯤 뒤 다시 보내 주세요.",
  REPORT_REFUSED: "제보를 받지 못했어요. 글이나 이미지를 줄여 다시 보내 주세요.",
  OFFLINE: "데스크톱과 연결이 끊겨 보내지 못했어요.",
};
const FAILED = "제보를 보내지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.";

const [opened, setOpened] = createSignal<ReportKind | null>(null);

/** Opens the report sheet on `kind`'s tab, keeping what was written before. */
export function openReport(kind: ReportKind = "bug") {
  setOpened(() => kind);
}

/** Where this screen runs, as a report tells it. */
function device(): ReportDevice {
  return {
    app: desktop ? "desktop" : installed() ? "pwa" : "browser",
    reach: localDesktop ? "local" : viaEasy ? "easy" : "private",
    client: navigator.userAgent,
    screen: `${screen.width}x${screen.height} @${devicePixelRatio}`,
    language: navigator.language,
  };
}

/** The bug report and idea sheet: two tabs that cycle, one text box that takes pasted pictures, and
 * whether to send where it was written. Centered on desktop, a bottom sheet on mobile. Mounted once in
 * the shell; the title bar and settings open it. What was written stays until it is sent. */
export function ReportSheet() {
  let sheet!: HTMLDialogElement;
  let input!: HTMLTextAreaElement;
  let picker!: HTMLInputElement;
  let pull: SheetPullHandle | undefined;
  const compactMedia = window.matchMedia(responsive.compact);
  const tray = createImageTray(REPORT_LIMITS);
  const [kind, setKind] = createSignal<ReportKind>("bug");
  const [text, setText] = createSignal("");
  const [withDevice, setWithDevice] = createSignal(true);
  const [sending, setSending] = createSignal(false);
  const [problem, setProblem] = createSignal("");

  const canSend = () => !sending() && (text().trim() !== "" || tray.images().length > 0);
  const close = () => setOpened(() => null);

  onSettled(() => {
    pull = attachSheetPull(sheet, {
      enabled: () => compactMedia.matches,
      onDismiss: () => {
        close();
        pull?.reset();
      },
      reducedMotion: shouldReduceMotion,
    });
    return () => {
      pull?.stop();
      if (sheet.open) sheet.close();
    };
  });

  createEffect(() => opened(), asked => {
    if (!asked) {
      if (sheet.open) sheet.close();
      return;
    }
    setKind(() => asked);
    setProblem(() => "");
    pull?.reset();
    if (!sheet.open) sheet.showModal();
    queueMicrotask(() => input.focus({ preventScroll: true }));
  });

  async function attach(files: File[]) {
    if (!files.length) return;
    setProblem(() => "");
    const refused = await tray.add(files);
    if (refused) setProblem(() => REFUSALS[refused]);
  }

  async function send() {
    if (!canSend()) return;
    setSending(() => true);
    setProblem(() => "");
    try {
      const images = await Promise.all(tray.images().map(async image =>
        ({ name: image.name, mime: image.blob.type, data: await base64(image.blob) })));
      await sendReport({ kind: kind(), text: text().trim(), version: pageVersion() ?? "", device: withDevice() ? device() : null, images });
      setText(() => "");
      tray.clear();
      close();
      postNotice({ slot: "global", id: "report", tone: "info", summary: "제보를 보냈어요. 고마워요!" });
    } catch (error) {
      setProblem(() => (typeof error === "string" && FAILURES[error]) || FAILED);
    } finally {
      setSending(() => false);
    }
  }

  return <dialog ref={el => { sheet = el; }} class={css.sheet} aria-label="버그·개선 제보"
    onCancel={e => { e.preventDefault(); close(); }}
    onClick={e => { if (e.target === sheet) close(); }}
    onPaste={e => {
      const files = pastedImages(e);
      if (!files.length) return;
      e.preventDefault();
      void attach(files);
    }}
    onKeyDown={e => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.isComposing) {
        e.preventDefault();
        void send();
      }
    }}>
    <div class={css.grabber} aria-hidden="true" />
    <div class={css.header}>
      <span class={css.headerIcon} aria-hidden="true">
        <Show when={kind() === "bug"} fallback={<Lightbulb />}><Bug /></Show>
      </span>
      <CyclePicker label="제보 종류" options={KINDS} value={kind()} pick={value => setKind(() => value as ReportKind)} />
      <button type="button" class={css.close} aria-label="닫기" data-tip="닫기" onClick={close}>
        <X aria-hidden="true" />
      </button>
    </div>

    <div class={css.body}>
      <textarea ref={el => { input = el; }} class={css.input} aria-label={KINDS.find(k => k.value === kind())?.label}
        placeholder={PLACEHOLDERS[kind()]} maxlength={REPORT_MAX_TEXT} disabled={sending()}
        value={text()} onInput={e => setText(() => e.currentTarget.value)} />
      <ImageTray tray={tray} disabled={sending()} />
      <Show when={problem()}><p class={css.problem} role="alert">{problem()}</p></Show>
    </div>

    <div class={css.footer}>
      <div class={css.deviceRow}>
        <MatrixToggle aria-labelledby="report-device" checked={withDevice()} disabled={sending()} toggle={on => setWithDevice(() => on)} />
        <span id="report-device" class={css.deviceLabel}>기기 정보 보내기 <small>OS·접속 환경</small></span>
      </div>
      <button type="button" class={css.quiet} aria-label="이미지 첨부" data-tip="이미지 첨부" disabled={sending()}
        onClick={() => picker.click()}><ImagePlus aria-hidden="true" /></button>
      <button type="button" class={css.send} aria-label="보내기" data-tip="보내기 (Ctrl+Enter)" disabled={!canSend()}
        onClick={() => void send()}><SendHorizontal aria-hidden="true" /></button>
    </div>
    <input ref={el => { picker = el; }} type="file" accept={REPORT_LIMITS.types.join(",")} multiple hidden
      onChange={e => {
        const files = [...e.currentTarget.files ?? []];
        e.currentTarget.value = "";
        void attach(files);
      }} />
  </dialog>;
}
