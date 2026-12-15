import ArrowUp from "@lucide/solid/icons/arrow-up";
import FileText from "@lucide/solid/icons/file-text";
import Keyboard from "@lucide/solid/icons/keyboard";
import OctagonX from "@lucide/solid/icons/octagon-x";
import Plus from "@lucide/solid/icons/plus";
import X from "@lucide/solid/icons/x";
import { createEffect, createSignal, For, onSettled, Show } from "solid-js";
import { beforeReload, can } from "../../../services/host";
import { attach } from "../../../services/terminal";
import { errors, terminalKeys, touchTyping } from "../labels";
import { forgetEntry } from "../session/agentCatalog";
import { waiting } from "../session/agentChoice";
import { useTerminal } from "../session/terminalContext";
import { createImeGuard } from "../surface/imeInput";
import { base64, PICKS, shrink, type AttachedItem } from "./attachments";
import { ModelPicker } from "./ModelPicker";
import { StartPanel } from "./StartPanel";
import * as css from "./Composer.css";

export function Composer() {
  const session = useTerminal();
  const { agent } = session;

  let composer!: HTMLTextAreaElement;
  let picker!: HTMLInputElement;
  let attachMenu!: HTMLDivElement;
  let openModels = () => {}, openRunning = () => {};

  const [showKeys, setShowKeys] = createSignal(false);
  const [attached, setAttached] = createSignal<AttachedItem[]>([]);
  const ime = createImeGuard();

  const focus = () => composer.focus({ preventScroll: true });

  /** Drops the previews whose path left the composer (sent, deleted or edited away). */
  function pruneAttached() {
    setAttached(list => list.filter(item => {
      const kept = composer.value.includes(item.text);
      if (!kept && item.url) URL.revokeObjectURL(item.url);
      return kept;
    }));
  }

  function insertText(text: string) {
    const at = composer.selectionStart, end = composer.selectionEnd, before = composer.value[at - 1];
    composer.setRangeText((before && !/\s/.test(before) ? " " : "") + text, at, end, "end");
  }

  function unattach(text: string) {
    composer.value = composer.value.replace(text + " ", "").replace(text, "");
    pruneAttached();
    composer.focus();
  }

  /** Opens the attach menu just above the + button (a popover: not clipped by the footer). */
  function placeMenu(button: HTMLElement) {
    const rect = button.getBoundingClientRect();
    attachMenu.style.left = rect.left + "px";
    attachMenu.style.bottom = innerHeight - rect.top + 8 + "px";
  }

  function pick(accept: string, capture: boolean) {
    attachMenu.hidePopover();
    picker.accept = accept;
    if (capture) picker.setAttribute("capture", "environment");
    else picker.removeAttribute("capture");
    picker.click();
  }

  async function attachFiles(files: File[]) {
    session.setError("");
    const directory = session.directory();
    for (const file of files) {
      if (!directory) {
        session.setError(errors.FOLDER!);
        return;
      }
      try {
        const sent = await shrink(file);
        if (sent.size > 10 << 20) throw "SIZE";
        const text = await attach(
          directory,
          sent === file ? file.name : file.name.replace(/\.[^.]*$/, "") + ".jpg",
          await base64(sent),
        );
        if (!session.live()) continue;
        insertText(text);
        focus();
        // The preview is the device's own copy of what it sent; the host's path is never read back.
        setAttached(list => [
          ...list,
          { text: text.trim(), name: file.name, url: sent.type.startsWith("image/") ? URL.createObjectURL(sent) : null },
        ]);
      } catch (e) {
        session.setError(errors[String(e)] ?? errors.attach!);
        return;
      }
    }
  }

  async function submit() {
    const value = composer.value;
    if (await session.submitText(value, false) && composer.value === value) {
      composer.value = "";
      pruneAttached();
    }
  }

  function keydown(e: KeyboardEvent) {
    e.stopPropagation();
    if (ime.beforeKeyDown(e)) return;
    if (e.key === "Enter" && !e.shiftKey && !touchTyping) {
      e.preventDefault();
      void submit();
    } else if (e.ctrlKey && !e.altKey && !e.shiftKey && e.code === "KeyO") {
      // The agent's details key, as in its own terminal (the webview would open a file dialog).
      e.preventDefault();
      void session.write("Expand");
    }
  }

  function endComposition() {
    session.setComposing(false);
    ime.end(
      () => {},
      key => {
        if (!session.live()) return;
        if (key.key === "Enter" && !key.shift && !touchTyping) {
          composer.value = composer.value.replace(/\r?\n$/, "");
          void submit();
        }
      },
    );
  }

  /** In chat, while the composer doesn't have focus, arrows, Enter and Esc go to the agent; other
   * fields, dialogs and menus keep theirs, and Enter still presses a focused button or link. */
  function agentKey(e: KeyboardEvent) {
    if (!session.active() || !session.chat() || session.preparing() || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || !/^(Arrow|Enter$|Escape$)/.test(e.key)) return;
    if (composer.closest("[inert]")) return;
    const at = document.activeElement;
    if (at === composer || at instanceof HTMLElement && (at.isContentEditable || at.closest("input,textarea,select,dialog,[role=dialog],[role=menu]") ||
      e.key === "Enter" && at.closest("button,a,summary,[data-link]"))) return;
    e.preventDefault();
    void session.write({ Key: { key: e.key, ctrl: false, alt: false, shift: false } });
  }

  createEffect(session.focusSeq, seq => {
    if (seq && session.chat()) focus();
  });

  createEffect(session.draftEvent, ev => {
    if (!ev) return;
    if (ev.mode === "insert") insertText(ev.text);
    else composer.value += (composer.value ? "\n\n" : "") + ev.text;
    focus();
  });

  onSettled(() => {
    document.addEventListener("keydown", agentKey);
    // What is being typed survives a reload for a new host version.
    const draftKey = `loom.draft.${session.tab()}`;
    const kept = sessionStorage.getItem(draftKey);
    if (kept !== null) {
      composer.value = kept;
      sessionStorage.removeItem(draftKey);
    }
    const stopKeep = beforeReload(() => {
      if (composer.value) sessionStorage.setItem(draftKey, composer.value);
    });
    return () => {
      document.removeEventListener("keydown", agentKey);
      stopKeep();
      ime.dispose();
    };
  });

  const modelLabel = () => agent.selection().picked
    ? [agent.selection().picked!.provider, agent.selection().picked!.model, agent.selection().picked!.effort].filter(Boolean).join(" · ")
    : "";

  return <>
    <ModelPicker models={agent.selection().models} picked={agent.selection().picked} disabled={agent.starting()}
      anchor={session.anchor} bind={open => { openModels = open; }} pick={key => agent.setModel(() => key)}
      remove={(choice, part) => void forgetEntry(choice, part).catch(() => session.setError("목록에서 빼지 못했습니다."))} />
    <ModelPicker models={agent.runningModels()} picked={session.frame()?.agent ?? undefined} provider={session.frame()?.agent?.provider} disabled={!session.live()}
      anchor={session.anchor} bind={open => { openRunning = open; }} pick={agent.switchRunning}
      remove={(choice, part) => void forgetEntry(choice, part).catch(() => session.setError("목록에서 빼지 못했습니다."))} />
    <footer class={css.footer}
      data-preparing={session.preparing() ? "yes" : undefined}
      data-centered={session.centered() ? "yes" : undefined}>
      <Show when={!session.preparing()}>
        <Show when={showKeys()}>
          <div class={css.keys} role="group" aria-label="터미널에 키 하나만 전송">
            {terminalKeys.map(([label, key]) =>
              <button disabled={!session.live()} data-tip={key + " 키만 전송"} onClick={() => session.pressKey(key)}>{label}</button>)}
          </div>
        </Show>
      </Show>
      <Show when={session.centered()}>
        <h2 class={css.question}>무엇을 함께 해볼까요?</h2>
      </Show>
      <Show when={session.preparing()}>
        <StartPanel folder={session.directory()} active={session.active() && session.chat()}
          ready={session.live() && can("manage") && !!session.frame()?.shell_prompt && !!agent.selection().picked}
          disabled={agent.starting()} roles={agent.roles()} role={agent.selection().role}
          pickRole={key => { agent.setRole(() => key); agent.setModel(() => ""); }}
          model={modelLabel()}
          openModels={() => openModels()} start={() => void agent.launch()}
          onRoot={root => agent.setGitRoot(() => root)} onError={session.setError} openProject={session.openProject} />
      </Show>
      <div class={css.compose} hidden={session.preparing()}>
        <Show when={attached().length}>
          <ul class={css.previews} aria-label="첨부한 파일">
            <For each={attached()}>{item => (
              <li title={item.name}>
                <Show when={item.url} fallback={<span class={css.previewFile}><FileText aria-hidden="true" /></span>}>
                  {url => <img src={url()} alt={item.name} />}
                </Show>
                <button aria-label={`${item.name} 첨부 빼기`} onClick={() => unattach(item.text)}><X /></button>
              </li>
            )}</For>
          </ul>
        </Show>
        <textarea ref={composer} rows={1} onInput={pruneAttached} disabled={!session.live() || !can("manage")} aria-label="셸에 보낼 내용"
          placeholder={session.state() === "choice" ? "선택지 입력 · 입력창 밖을 누르면 ↑ ↓ Enter가 메뉴로" :
            agent.pendingRole() ? `첫 메시지 앞에 role: ${agent.pendingRole()} 이(가) 붙습니다${touchTyping ? "" : "　·　Shift+Enter 줄바꿈"}` : touchTyping ? "셸에 보낼 내용 입력" : "셸에 보낼 내용 입력　·　Shift+Enter 줄바꿈"}
          onKeyDown={keydown}
          onCompositionStart={() => { ime.start(); session.setComposing(true); }}
          onCompositionEnd={endComposition}
          onPaste={e => {
            // A pasted picture (a screenshot, a copied image) is attached like a picked one; text pastes as text.
            const data = e.clipboardData;
            const files = [...data?.files ?? []];
            if (!files.length || data!.getData("text/plain") || !session.directory()) return;
            e.preventDefault();
            void attachFiles(files);
          }} />
        <button class={css.attach} aria-label="파일 첨부" disabled={!session.live() || !can("manage") || !session.directory()}
          popovertarget={`attach-${session.tab()}`} onClick={e => placeMenu(e.currentTarget)}><Plus /></button>
        <div class={css.tools}>
          <Show when={session.chatFrame()?.agent}>{running =>
            <button aria-haspopup="dialog" aria-label="모델 설정" disabled={!session.live()} onClick={() => openRunning()}>
              <strong>{running().model || (session.chatFrame()?.agent_known?.model === false ? "모델 알 수 없음" : "기본 모델")}</strong>{running().effort ? " " + running().effort : ""}
              {session.chatFrame()?.agent_wait ? " · " + waiting(session.chatFrame()!.agent_wait) : ""}
            </button>}
          </Show>
          <button disabled={!session.live()} aria-label="중단 요청" data-tip="Ctrl+C 전송" onClick={session.interrupt}><OctagonX /></button>
          <button aria-expanded={showKeys() ? "true" : "false"} aria-label="터미널 키" data-tip="터미널 키" onClick={() => setShowKeys(v => !v)}><Keyboard /></button>
        </div>
        <button aria-label="전송" disabled={!session.live() || agent.starting()}
          onClick={() => void submit()}><ArrowUp /></button>
        <div ref={attachMenu} id={`attach-${session.tab()}`} class={css.attachMenu} popover="auto" role="menu" aria-label="첨부">
          <For each={PICKS}>{item => {
            const Icon = item.icon;
            return (
              <button role="menuitem" onClick={() => pick(item.accept, item.capture)}>
                <span class={css.attachIcon}><Icon aria-hidden="true" /></span>{item.label}
              </button>
            );
          }}</For>
        </div>
        <input ref={picker} type="file" multiple hidden onChange={e => {
          const files = [...e.currentTarget.files ?? []];
          e.currentTarget.value = "";
          void attachFiles(files);
        }} />
      </div>
    </footer>
  </>;
}
