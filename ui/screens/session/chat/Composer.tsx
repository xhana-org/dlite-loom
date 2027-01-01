import ArrowUp from "@lucide/solid/icons/arrow-up";
import FileText from "@lucide/solid/icons/file-text";
import OctagonX from "@lucide/solid/icons/octagon-x";
import Plus from "@lucide/solid/icons/plus";
import SlidersHorizontal from "@lucide/solid/icons/sliders-horizontal";
import X from "@lucide/solid/icons/x";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { switchAccount, type ConfigOption } from "../../../services/agents";
import { reloadDraftKey } from "../../../shared/state/agentTabs";
import { beforePageExit } from "../../../shared/state/pageExit";
import { can } from "../../../services/host";
import { CompactDropdown } from "../../../shared/components/CompactDropdown";
import { dropArea } from "../../../shared/interactions/drag";
import { responsive } from "../../../shared/tokens/responsive";
import { globalPreviews } from "../state/views";
import { createImeGuard } from "../imeInput";
import { touchTyping } from "../labels";
import { accounts, effortsOf, optionOf, refreshOptions, registry, type Picked } from "../../../shared/state/agentRegistry";
import { clearNotice, postNotice } from "../../../shared/interactions/notices";
import { sessionNotices } from "../notices";
import { useAgent } from "../state/agentContext";
import { chatFileOverlay } from "../state/chatFileOverlay";
import { PICKS, type AttachedItem } from "./attachments";
import { base64, shrink, shrunkName } from "../../../shared/images/shrink";
import { choiceName, ModelPicker } from "../../../shared/components/ModelPicker";
import { accountKey, accountParts } from "../../../shared/accounts";
import { SessionOptionsSheet, type SessionOptionTab } from "./SessionOptionsSheet";
import { StartPanel } from "./StartPanel";
import { InlineGhost } from "../../../shared/components/InlineGhost";
import { createPathCompleter, handleInlineCompleteKey, matchFileSuggestion, type InlineSuggestion } from "../../../shared/interactions/inlineComplete";
import { matchSlashCommand } from "./slashComplete";
import * as css from "./Composer.css";

const FLAG = [{ value: "true", label: "켜짐" }, { value: "false", label: "꺼짐" }];

export function Composer() {
  const chat = useAgent();

  let composer!: HTMLTextAreaElement;
  let ghostEl: HTMLDivElement | undefined;
  let picker!: HTMLInputElement;
  let attachMenu!: HTMLDivElement;
  let openStart = () => {}, openRunning = () => {}, openOptions = () => {};

  const [attached, setAttached] = createSignal<AttachedItem[]>([]);
  const [draft, setDraft] = createSignal("");
  const [isComposing, setIsComposing] = createSignal(false);
  const ime = createImeGuard();
  let composing = false;
  let sending = false;
  /** Never on a touch screen: focus raises the keyboard, which only the user's own tap does. */
  const focus = () => { if (!touchTyping) composer.focus({ preventScroll: true }); };

  const status = () => chat.status();
  const options = () => status()?.options ?? [];
  const ready = () => !!status() && status()!.state !== "ended" && can("manage");
  const pathCompleter = createPathCompleter(() => chat.directory());
  const suggestion = createMemo<InlineSuggestion | null>(() => {
    if (!ready() || isComposing()) return null;
    const text = draft();
    return matchSlashCommand(text, status()?.commands ?? [])
      ?? pathCompleter.match(text)
      ?? matchFileSuggestion(text, chat.active() ? chatFileOverlay() : null, chat.directory());
  }, { name: "Composer.suggestion" });

  /** What a session's settings hold now, as the picker reads them. */
  const running = createMemo((): Picked => {
    const model = optionOf(options(), "model"), effort = optionOf(options(), "thought_level");
    return { agent: status()?.agent ?? "", model: model ? String(model.current) : "", effort: effort ? String(effort.current) : "" };
  }, { name: "Composer.running" });
  const starting = (): Picked => ({
    agent: chat.agent()?.key ?? "",
    model: String(chat.picks().model ?? ""),
    effort: String(chat.picks().thought_level ?? ""),
  });
  const optionsOf = (agent: string) => registry()?.options[agent] ?? [];
  /** The accounts the session's agent can go on with. */
  const signIns = createMemo(() => accounts().filter(a => a.agent.key === status()?.agent), { name: "Composer.signIns" });
  /** Permission mode stays inline beside the model; all other ACP options move into the tabbed options sheet. */
  const modeOption = createMemo(() => optionOf(options(), "mode"), { name: "Composer.modeOption" });
  const extraTabs = createMemo<SessionOptionTab[]>(() => {
    const mode = modeOption();
    const list: SessionOptionTab[] = options()
      .filter(o => o.category !== "model" && o.category !== "thought_level" && o !== mode)
      .map(o => ({
        id: o.id,
        label: o.name,
        description: o.description,
        current: String(o.current),
        disabled: !ready(),
        choices: typeof o.current === "boolean"
          ? FLAG
          : (o.choices ?? []).map(c => ({ value: c.value, label: c.name, description: c.description })),
        pick: value => {
          const next = typeof o.current === "boolean" ? value === "true" : value;
          void chat.changeOption(o.id, next).then(refused => { if (refused) chat.setError(refused); });
        },
      }));
    if (signIns().length > 1) {
      list.push({
        id: "__account__",
        label: "계정",
        current: accountKey(status()?.agent ?? "", status()?.account ?? 0),
        disabled: !ready() || chat.running(),
        choices: signIns(),
        pick: value => {
          void switchAccount(chat.tab(), accountParts(value).n)
            .catch(reason => postNotice(sessionNotices.accountSwitchFailed(reason)));
        },
      });
    }
    return list;
  }, { name: "Composer.extraTabs" });
  /** "model · effort" as the agent names them. */
  function label(of: ConfigOption[], picked: Picked) {
    return [picked.model && choiceName(optionOf(of, "model")?.choices, picked.model), picked.effort && choiceName(effortsOf(of, picked.model), picked.effort)]
      .filter(Boolean).join(" · ");
  }
  const startModel = () => label(chat.startOptions(), starting()) || "기본 모델";

  /** A pick for the running session: the model, then the effort, each as the agent takes it. */
  async function applyRunning(picked: Picked) {
    const { model, effort } = running();
    const refused = picked.model !== model ? await chat.changeOption("model", picked.model) : null;
    if (refused || !picked.effort || picked.model === model && picked.effort === effort) return refused;
    return chat.changeOption("thought_level", picked.effort);
  }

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

  function unattach(path: string) {
    setAttached(list => list.filter(item => {
      if (item.text === path && item.url) URL.revokeObjectURL(item.url);
      return item.text !== path;
    }));
    focus();
  }

  /** Files from the device: saved into the project, then sent with the prompt by path. */
  async function attachFiles(files: File[]) {
    if (files.length) chat.prepareDraft();
    clearNotice("global", undefined, "agent-action");
    for (const file of files) {
      const sent = await shrink(file);
      if (sent.size > 10 << 20) {
        postNotice(sessionNotices.agentAttachTooLarge());
        return;
      }
      const data = await base64(sent).catch(() => null);
      if (data === null) {
        postNotice(sessionNotices.agentAttachFailed());
        return;
      }
      const path = await chat.attach(shrunkName(file, sent), data);
      if (!path) return;
      setAttached(list => [...list, { text: path, name: file.name, url: sent.type.startsWith("image/") ? URL.createObjectURL(sent) : null }]);
      focus();
    }
  }

  function fitComposer() {
    if (!composer) return;
    if (!composer.value) {
      composer.style.removeProperty("height");
      return;
    }
    composer.style.height = "auto";
    if (composer.scrollHeight > 0) composer.style.height = `${composer.scrollHeight}px`;
  }

  async function submit() {
    if (sending || composing || !ready()) return;
    const value = composer.value;
    const files = attached().map(item => item.text);
    sending = true;
    // On a touch keyboard the answer gets the screen back.
    if (touchTyping) composer.blur();
    try {
      if (await chat.submit(value, files) && composer.value === value) {
        composer.value = "";
        setDraft("");
        fitComposer();
        for (const item of attached()) if (item.url) URL.revokeObjectURL(item.url);
        setAttached(() => []);
      }
    } finally {
      sending = false;
      if (chat.active()) focus();
    }
  }

  function acceptSuggestion(): boolean {
    const hit = suggestion();
    if (!hit?.accepted || !composer) return false;
    composer.value = hit.accepted;
    composer.setSelectionRange(hit.accepted.length, hit.accepted.length);
    setDraft(hit.accepted);
    fitComposer();
    chat.prepareDraft();
    composer.focus({ preventScroll: true });
    return true;
  }

  function keydown(e: KeyboardEvent) {
    e.stopPropagation();
    if (ime.beforeKeyDown(e)) return;
    if (handleInlineCompleteKey(e, composer, suggestion(), acceptSuggestion)) return;
    if (e.key === "Enter" && !e.shiftKey && !touchTyping) {
      e.preventDefault();
      void submit();
    } else if (e.key === "Escape" && chat.running()) {
      e.preventDefault();
      chat.cancel();
    }
  }

  function endComposition() {
    composing = false;
    setIsComposing(false);
    ime.end(
      () => {},
      key => {
        if (key.key === "Enter" && !key.shift && !touchTyping) {
          composer.value = composer.value.replace(/\r?\n$/, "");
          setDraft(composer.value);
          void submit();
        }
      },
    );
  }

  // A request made before the session is ready (a start still reading) waits for the composer to show.
  createEffect(() => chat.preparing() ? 0 : chat.focusSeq(), seq => { if (seq) focus(); });

  createEffect(chat.draftEvent, ev => {
    if (!ev) return;
    composer.value += (composer.value ? "\n\n" : "") + ev.text;
    setDraft(composer.value);
    fitComposer();
    focus();
  });

  createEffect(chat.dropped, paths => {
    if (!paths.length) return;
    setAttached(list => [...list, ...paths.filter(p => !list.some(i => i.text === p))
      .map(path => ({ text: path, name: path.split(/[\\/]/).pop() || path, url: null }))]);
    focus();
  });

  onSettled(() => {
    // What is being typed, and the files with it, survive a reload for a new host version.
    const draftKey = reloadDraftKey(chat.tab());
    const kept = sessionStorage.getItem(draftKey);
    if (kept !== null) {
      const { text, files } = JSON.parse(kept) as { text:string; files:{ text:string; name:string }[] };
      composer.value = text;
      setDraft(text);
      fitComposer();
      setAttached(() => files.map(file => ({ ...file, url: null })));
      sessionStorage.removeItem(draftKey);
    }
    const observer = new ResizeObserver(() => fitComposer());
    if (composer) observer.observe(composer);
    const stopKeep = beforePageExit(() => {
      const files = attached().map(({ text, name }) => ({ text, name }));
      if (composer.value || files.length) sessionStorage.setItem(draftKey, JSON.stringify({ text: composer.value, files }));
      else sessionStorage.removeItem(draftKey);
    });
    return () => {
      observer.disconnect();
      stopKeep();
      ime.dispose();
      for (const item of attached()) if (item.url) URL.revokeObjectURL(item.url);
    };
  });

  return <>
    <ModelPicker agents={chat.agents()} options={optionsOf} picked={starting()}
      disabled={chat.starting()} anchor={chat.anchor} bind={open => { openStart = open; }}
      marks={chat.roleModels()}
      pick={picked => { chat.choose(picked.agent, picked.model, picked.effort); return Promise.resolve(null); }}
      refresh={agent => refreshOptions(agent, chat.directory())} />
    <ModelPicker agents={chat.agents()} provider={status()?.agent} options={() => options()} picked={running()}
      disabled={!ready()} anchor={chat.anchor} bind={open => { openRunning = open; chat.bindModels(open); }}
      pick={applyRunning}
      refresh={agent => refreshOptions(agent, chat.directory())} />
    <SessionOptionsSheet tabs={extraTabs()} anchor={chat.anchor} bind={open => { openOptions = open; }} />
    <footer class={css.footer}
      data-preparing={chat.preparing() ? "yes" : undefined}
      data-centered={chat.centered() ? "yes" : undefined}>
      <Show when={chat.centered()}>
        <h2 class={css.question}>무엇을 함께 해볼까요?</h2>
      </Show>
      <Show when={chat.preparing()}>
        <StartPanel folder={chat.directory()} active={chat.active() && chat.preparing()}
          ready={can("manage") && !!chat.agent()} disabled={chat.starting()}
          roles={chat.roles()} role={chat.role()} pickRole={chat.setRole}
          model={startModel()} openModels={() => openStart()} start={() => void chat.start()}
          installed={chat.agent()?.installed ?? true}
          onError={chat.setError} openProject={chat.openProject} />
      </Show>
      <div class={css.compose} hidden={chat.preparing()} ref={el => dropArea(el, "chatComposer", {
        over: () => chat.active() && !chat.preparing() ? el.getBoundingClientRect() : null,
        drop: item => {
          if (!chat.active() || chat.preparing()) return;
          composer.value += (composer.value && !/\s$/.test(composer.value) ? " " : "") + item.id;
          setDraft(composer.value);
          fitComposer();
          chat.prepareDraft();
          if (window.matchMedia(responsive.compact).matches) globalPreviews.hide();
          focus();
        },
      })}>
        <Show when={attached().length}>
          <ul class={css.previews} aria-label="첨부한 파일">
            <For each={attached()}>{item => (
              <li title={item.text}>
                <Show when={item.url} fallback={<span class={css.previewFile}><FileText aria-hidden="true" /></span>}>
                  {url => <img src={url()} alt={item.name} />}
                </Show>
                <button aria-label={`${item.name} 첨부 빼기`} onClick={() => unattach(item.text)}><X /></button>
              </li>
            )}</For>
          </ul>
        </Show>
        <div class={css.inputWrap}>
          <textarea ref={composer} rows={1} disabled={!ready()} aria-label="에이전트에게 보낼 내용"
            placeholder={suggestion() ? "" : (touchTyping ? "에이전트에게 보낼 내용" : "에이전트에게 보낼 내용　·　Shift+Enter 줄바꿈")}
            onKeyDown={keydown}
            onInput={e => { setDraft(e.currentTarget.value); fitComposer(); if (e.currentTarget.value) chat.prepareDraft(); }}
            onScroll={e => { if (ghostEl) ghostEl.scrollTop = e.currentTarget.scrollTop; }}
            onCompositionStart={() => { ime.start(); composing = true; setIsComposing(true); }}
            onCompositionEnd={endComposition}
            onPaste={e => {
              // A pasted picture is attached like a picked one; text pastes as text.
              const data = e.clipboardData;
              const files = [...data?.files ?? []];
              if (!files.length || data!.getData("text/plain") || !chat.directory()) return;
              e.preventDefault();
              void attachFiles(files);
            }} />
          <InlineGhost ref={el => { ghostEl = el; }} class={css.ghost} suggestion={suggestion()} onAccept={acceptSuggestion} />
        </div>
        <button class={css.attach} aria-label="파일 첨부" disabled={!ready() || !chat.directory()}
          popovertarget={`attach-${chat.tab()}`} onClick={e => placeMenu(e.currentTarget)}><Plus /></button>
        <div class={css.tools}>
          <Show when={optionOf(options(), "model") || optionOf(options(), "thought_level")}>
            <button aria-haspopup="dialog" aria-label="모델 설정" disabled={!ready()} onClick={() => openRunning()}>
              <strong>{label(options(), running()) || "기본 모델"}</strong>
            </button>
          </Show>
          <Show when={modeOption()}>{option =>
            <CompactDropdown variant="quiet" label={option().name} disabled={!ready()}
              options={typeof option().current === "boolean" ? FLAG : (option().choices ?? []).map(c => ({ value: c.value, label: c.name }))}
              value={String(option().current)}
              pick={value => {
                const next = typeof option().current === "boolean" ? value === "true" : value;
                void chat.changeOption(option().id, next).then(refused => { if (refused) chat.setError(refused); });
              }} />}
          </Show>
          <Show when={extraTabs().length > 0}>
            <button aria-haspopup="dialog" aria-label="세션 옵션" data-tip="세션 옵션" disabled={!ready()}
              onClick={() => openOptions()}><SlidersHorizontal /></button>
          </Show>
          <Show when={chat.running()}>
            <button aria-label="중단" data-tip="지금 답을 중단 (Esc)" disabled={!can("manage") || status()?.state === "cancelling"}
              onClick={chat.cancel}><OctagonX /></button>
          </Show>
        </div>
        <button aria-label="전송" disabled={!ready()} onClick={() => void submit()}><ArrowUp /></button>
        <div ref={attachMenu} id={`attach-${chat.tab()}`} class={css.attachMenu} popover="auto" role="menu" aria-label="첨부">
          <For each={PICKS}>{item => {
            const Icon = item.icon;
            return <button role="menuitem" onClick={() => pick(item.accept, item.capture)}>
              <span class={css.attachIcon}><Icon aria-hidden="true" /></span>{item.label}
            </button>;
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
