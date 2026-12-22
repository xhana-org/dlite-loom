import ArrowUp from "@lucide/solid/icons/arrow-up";
import FileText from "@lucide/solid/icons/file-text";
import OctagonX from "@lucide/solid/icons/octagon-x";
import Plus from "@lucide/solid/icons/plus";
import X from "@lucide/solid/icons/x";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { switchAccount, type ConfigOption } from "../../../services/agents";
import { beforeReload, can } from "../../../services/host";
import { CompactDropdown } from "../../../shared/components/CompactDropdown";
import { createImeGuard } from "../imeInput";
import { touchTyping } from "../labels";
import { forget, optionOf, refreshOptions, registry, type Picked } from "../../../shared/state/agentRegistry";
import { clearNotice, postNotice } from "../../../shared/interactions/notices";
import { sessionNotices } from "../notices";
import { useAgent } from "../state/agentContext";
import { base64, PICKS, shrink, type AttachedItem } from "./attachments";
import { choiceName, ModelPicker } from "../../../shared/components/ModelPicker";
import { accountName } from "../../../shared/accounts";
import { StartPanel } from "./StartPanel";
import * as css from "./Composer.css";

/** Settings shown as their own dropdowns: all but the model and effort, which the picker holds. */
const own = (o: ConfigOption) => o.category !== "model" && o.category !== "thought_level";
const FLAG = [{ value: "true", label: "켜짐" }, { value: "false", label: "꺼짐" }];

export function Composer() {
  const chat = useAgent();

  let composer!: HTMLTextAreaElement;
  let picker!: HTMLInputElement;
  let attachMenu!: HTMLDivElement;
  let openStart = () => {}, openRunning = () => {};

  const [attached, setAttached] = createSignal<AttachedItem[]>([]);
  const ime = createImeGuard();
  let composing = false;
  let sending = false;
  const focus = () => composer.focus({ preventScroll: true });

  const status = () => chat.status();
  const options = () => status()?.options ?? [];
  const ready = () => !!status() && status()!.state !== "ended" && can("manage");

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
  /** The accounts the session's agent can go on with: its own, then the others this computer has. */
  const accounts = createMemo(() => {
    const agent = registry()?.agents.find(a => a.key === status()?.agent);
    if (!agent?.accounts?.length) return [];
    return [0, ...agent.accounts.map(a => a.n)].map(n => ({ value: String(n), label: accountName(agent.name, n) }));
  }, { name: "Composer.accounts" });
  /** "model · effort" as the agent names them. */
  function label(of: ConfigOption[], picked: Picked) {
    return [picked.model && choiceName(optionOf(of, "model"), picked.model), picked.effort && choiceName(optionOf(of, "thought_level"), picked.effort)]
      .filter(Boolean).join(" · ");
  }
  const startModel = () => label(chat.startOptions(), starting()) || "기본 모델";

  /** A pick for the running session: the model, then the effort, each as the agent takes it. */
  async function applyRunning(picked: Picked) {
    const model = optionOf(options(), "model"), effort = optionOf(options(), "thought_level");
    if (model && picked.model !== running().model) {
      const refused = await chat.changeOption(model.id, picked.model);
      if (refused) return refused;
    }
    if (picked.effort && picked.effort !== running().effort) {
      // The model may have changed which effort option it has: read it again from the session.
      const now = optionOf(chat.status()?.options ?? [], "thought_level") ?? effort;
      if (now) return await chat.changeOption(now.id, picked.effort);
    }
    return null;
  }

  /** Stops offering a typed-in value: by the option its agent offers for `category`. */
  function forgetChoice(agent: string, category: string, value: string) {
    const option = optionOf(agent === status()?.agent ? options() : optionsOf(agent), category);
    if (option) void forget(agent, option.id, value).catch(() => postNotice(sessionNotices.composerForgetFailed()));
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
      const path = await chat.attach(sent === file ? file.name : file.name.replace(/\.[^.]*$/, "") + ".jpg", data);
      if (!path) return;
      setAttached(list => [...list, { text: path, name: file.name, url: sent.type.startsWith("image/") ? URL.createObjectURL(sent) : null }]);
      focus();
    }
  }

  async function submit() {
    if (sending || composing || !ready()) return;
    const value = composer.value;
    const files = attached().map(item => item.text);
    sending = true;
    try {
      if (await chat.submit(value, files) && composer.value === value) {
        composer.value = "";
        for (const item of attached()) if (item.url) URL.revokeObjectURL(item.url);
        setAttached(() => []);
      }
    } finally {
      sending = false;
      if (chat.active()) focus();
    }
  }

  function keydown(e: KeyboardEvent) {
    e.stopPropagation();
    if (ime.beforeKeyDown(e)) return;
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
    ime.end(
      () => {},
      key => {
        if (key.key === "Enter" && !key.shift && !touchTyping) {
          composer.value = composer.value.replace(/\r?\n$/, "");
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
    focus();
  });

  createEffect(chat.dropped, paths => {
    if (!paths.length) return;
    setAttached(list => [...list, ...paths.filter(p => !list.some(i => i.text === p))
      .map(path => ({ text: path, name: path.split(/[\\/]/).pop() || path, url: null }))]);
    focus();
  });

  onSettled(() => {
    // What is being typed survives a reload for a new host version.
    const draftKey = `loom.draft.${chat.tab()}`;
    const kept = sessionStorage.getItem(draftKey);
    if (kept !== null) {
      composer.value = kept;
      sessionStorage.removeItem(draftKey);
    }
    const stopKeep = beforeReload(() => {
      if (composer.value) sessionStorage.setItem(draftKey, composer.value);
    });
    return () => {
      stopKeep();
      ime.dispose();
      for (const item of attached()) if (item.url) URL.revokeObjectURL(item.url);
    };
  });

  return <>
    <ModelPicker agents={chat.agents()} options={optionsOf} picked={starting()}
      disabled={chat.starting()} anchor={chat.anchor} bind={open => { openStart = open; }}
      marks={new Map(chat.roles().find(r => r.key === chat.role())?.models.map(m => [m.key, m.when ?? ""]))}
      pick={picked => { chat.choose(picked.agent, picked.model, picked.effort); return Promise.resolve(null); }}
      remove={forgetChoice}
      refresh={agent => refreshOptions(agent, chat.directory())} />
    <ModelPicker agents={chat.agents()} provider={status()?.agent} options={() => options()} picked={running()}
      disabled={!ready()} anchor={chat.anchor} bind={open => { openRunning = open; }}
      pick={applyRunning} remove={forgetChoice}
      refresh={agent => refreshOptions(agent, chat.directory())} />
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
          provider={chat.agent()?.name} model={startModel()} openModels={() => openStart()} start={() => void chat.start()}
          missing={chat.agent() && !chat.agent()!.installed ? chat.agent()!.install : undefined}
          install={command => chat.runInTerminal(command)}
          onError={chat.setError} openProject={chat.openProject} />
      </Show>
      <div class={css.compose} hidden={chat.preparing()}>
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
        <textarea ref={composer} rows={1} disabled={!ready()} aria-label="에이전트에게 보낼 내용"
          placeholder={touchTyping ? "에이전트에게 보낼 내용" : "에이전트에게 보낼 내용　·　Shift+Enter 줄바꿈"}
          onKeyDown={keydown}
          onCompositionStart={() => { ime.start(); composing = true; }}
          onCompositionEnd={endComposition}
          onPaste={e => {
            // A pasted picture is attached like a picked one; text pastes as text.
            const data = e.clipboardData;
            const files = [...data?.files ?? []];
            if (!files.length || data!.getData("text/plain") || !chat.directory()) return;
            e.preventDefault();
            void attachFiles(files);
          }} />
        <button class={css.attach} aria-label="파일 첨부" disabled={!ready() || !chat.directory()}
          popovertarget={`attach-${chat.tab()}`} onClick={e => placeMenu(e.currentTarget)}><Plus /></button>
        <div class={css.tools}>
          <Show when={optionOf(options(), "model") || optionOf(options(), "thought_level")}>
            <button aria-haspopup="dialog" aria-label="모델 설정" disabled={!ready()} onClick={() => openRunning()}>
              <strong>{label(options(), running()) || "기본 모델"}</strong>
            </button>
          </Show>
          <For each={options().filter(own)} keyed={o => o.id}>{option =>
            <CompactDropdown variant="quiet" label={option().name} disabled={!ready()}
              options={typeof option().current === "boolean" ? FLAG : (option().choices ?? []).map(c => ({ value: c.value, label: c.name }))}
              value={String(option().current)}
              pick={value => {
                const next = typeof option().current === "boolean" ? value === "true" : value;
                void chat.changeOption(option().id, next).then(refused => { if (refused) chat.setError(refused); });
              }} />}
          </For>
          <Show when={accounts().length}>
            {/* A turn under way is the account's own work: switching waits until it ends or is stopped. */}
            <CompactDropdown variant="quiet" label="계정" disabled={!ready() || chat.running()} options={accounts()} value={String(status()?.account ?? 0)}
              pick={value => void switchAccount(chat.tab(), Number(value)).catch(reason => postNotice(sessionNotices.accountSwitchFailed(reason)))} />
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
