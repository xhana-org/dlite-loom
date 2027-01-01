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
const DISCORD_INVITE = "https://discord.gg/EhXr2kB2jG";
const DISCORD_MARK = "M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z";
const PLACEHOLDERS:Record<ReportKind, string> = {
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
      <a class={css.discord} href={DISCORD_INVITE} target="_blank" rel="noopener noreferrer"
        aria-label="Discord 채널 참여" data-tip="Discord 채널 참여">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d={DISCORD_MARK} /></svg>
      </a>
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
