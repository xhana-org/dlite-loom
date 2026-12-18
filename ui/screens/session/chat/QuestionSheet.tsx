import Check from "@lucide/solid/icons/check";
import ChevronDown from "@lucide/solid/icons/chevron-down";
import ChevronLeft from "@lucide/solid/icons/chevron-left";
import ChevronRight from "@lucide/solid/icons/chevron-right";
import MessageCircleQuestionMark from "@lucide/solid/icons/message-circle-question-mark";
import { createEffect, createSignal, For, Show } from "solid-js";
import type { QuestionStep } from "../../../services/agents";
import { can } from "../../../services/host";
import { ModelPicker } from "../../../shared/components/ModelPicker";
import { option, Sheet, SheetButton } from "../../../shared/components/Sheet";
import { ensureRegistry, forget, modelKey, pickedOf, refreshOptions, registry } from "../../../shared/state/agentRegistry";
import { useAgent } from "../state/agentContext";
import * as css from "./QuestionSheet.css";

/** A step's pick: one of its suggestions, or what the user writes. */
type Pick = number | "own";

const optionsOf = (agent: string) => registry()?.options[agent] ?? [];

/** What a step offers: its suggestions, or for a model step the role's checked keys with their notes,
 * the recommended key first when the role did not check it. */
function choicesOf(s: QuestionStep) {
  if (!s.model) return s.suggestions ?? [];
  const { pick, checked = [] } = s.model;
  const keys = pick && !checked.some(c => c.key === pick) ? [{ key: pick }, ...checked] : checked;
  return keys.map(c => ({ label: c.key, detail: [c.key === pick ? "추천" : "", c.when ?? ""].filter(Boolean).join(" · ") || undefined }));
}

/** Questions the agent put to the user, one step at a time over the conversation: the question,
 * the way the agent leans, its suggestions and always a line to write one's own. A model step's own
 * line is the model dialog, every model there with the role's checked ones pointed out. The check goes
 * to the next step and sends on the last; Esc or a press outside puts it aside. */
export function QuestionSheet() {
  const chat = useAgent();
  let dialog!: HTMLDialogElement;
  let group: HTMLDivElement | undefined;
  const asked = () => { const waiting = chat.awaiting(); return waiting && "question" in waiting ? waiting.question : undefined; };
  const [step, setStep] = createSignal(0);
  const [picks, setPicks] = createSignal<(Pick | undefined)[]>([]);
  const [own, setOwn] = createSignal<string[]>([]);
  const [sending, setSending] = createSignal(false);
  let other: HTMLButtonElement | undefined;
  let openModels = () => {};

  createEffect(() => asked()?.id, id => {
    if (id === undefined) return;
    setStep(() => 0);
    const all = asked()?.steps ?? [];
    setPicks(() => all.map(s => {
      const at = s.model?.pick ? choicesOf(s).findIndex(c => c.label === s.model?.pick) : -1;
      return at < 0 ? undefined : at;
    }));
    if (all.some(s => s.model)) void ensureRegistry();
    setOwn(() => []);
    setSending(() => false);
    dialog.showModal();
    focusPicked();
    return () => dialog.close();
  });

  const steps = () => asked()?.steps ?? [];
  const current = () => steps()[step()];
  const picked = () => picks()[step()];
  const last = () => step() >= steps().length - 1;
  const text = (s: QuestionStep, i: number) => {
    const pick = picks()[i];
    return pick === "own" ? (own()[i] ?? "").trim() : pick === undefined ? "" : choicesOf(s)[pick]?.label ?? "";
  };
  const ready = () => !!current() && text(current()!, step()) !== "" && !sending() && can("manage");

  const set = <T,>(list: T[], at: number, value: T) => { const next = [...list]; next[at] = value; return next; };
  function pick(value: Pick) {
    setPicks(list => set(list, step(), value));
    if (value === "own") queueMicrotask(() => group?.querySelector("textarea")?.focus());
  }
  /** Focus where the hand goes next: the pick of this step, or its first choice. */
  function focusPicked() {
    queueMicrotask(() => (group?.querySelector<HTMLElement>("textarea, [aria-checked=true]") ?? group?.querySelector<HTMLElement>("[role=radio]"))?.focus());
  }
  function go(to: number) {
    setStep(() => to);
    focusPicked();
  }
  async function next() {
    const q = asked();
    if (!q || !ready()) return;
    if (!last()) return go(step() + 1);
    setSending(() => true);
    if (!await chat.answerQuestion(q.id, q.steps.map((s, i) => text(s, i)))) setSending(() => false);
  }
  async function decline() {
    const q = asked();
    if (!q || sending()) return;
    setSending(() => true);
    if (!await chat.answerQuestion(q.id, null)) setSending(() => false);
  }

  /** Up and down move between the choices, as on a list. */
  function arrows(e: KeyboardEvent) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp" || e.target instanceof HTMLTextAreaElement) return;
    const radios = [...group?.querySelectorAll<HTMLElement>("[role=radio]") ?? []];
    const at = radios.indexOf(document.activeElement as HTMLElement);
    radios[Math.max(0, Math.min(radios.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)))]?.focus();
    e.preventDefault();
  }

  return <Sheet ref={el => { dialog = el; }} dismiss={chat.putAside} icon={<MessageCircleQuestionMark/>}
    title={asked()?.title ?? "질문"} aside={steps().length > 1 ? `${step() + 1}/${steps().length}` : undefined}
    actions={<>
      <Show when={step() > 0}>
        <SheetButton label="이전" run={() => go(step() - 1)}><ChevronLeft aria-hidden="true"/></SheetButton>
      </Show>
      <SheetButton label="대화에서 보기" run={chat.putAside}><ChevronDown aria-hidden="true"/></SheetButton>
    </>}
    confirm={{
      label: last() ? "보내기" : "다음",
      icon: last() ? undefined : <ChevronRight aria-hidden="true"/>,
      disabled: !ready(),
      run: () => void next(),
    }}>
    <Show when={current()}>{s =>
      <div ref={group} class={css.step} role="radiogroup" aria-label={s().question} onKeyDown={arrows}>
        <p class={css.question}>{s().question}</p>
        <Show when={s().direction}><p class={css.direction}>{s().direction}</p></Show>
        <For each={choicesOf(s())}>{(suggestion, i) =>
          <button type="button" role="radio" class={option} aria-checked={picked() === i() ? "true" : "false"}
            onClick={() => pick(i())} onDblClick={() => { pick(i()); void next(); }}>
            <span>{suggestion.label}</span>
            <Show when={suggestion.detail}><small>{suggestion.detail}</small></Show>
            <Show when={picked() === i()}><Check aria-hidden="true"/></Show>
          </button>}
        </For>
        <Show when={!s().model} fallback={
          <button ref={other} type="button" role="radio" class={`${option} ${css.ownLine}`}
            aria-checked={picked() === "own" ? "true" : "false"} onClick={() => openModels()}>
            <span>{picked() === "own" && own()[step()] ? own()[step()] : "다른 모델"}</span>
            <Show when={picked() === "own"}><Check aria-hidden="true"/></Show>
          </button>}>
        <Show when={picked() === "own"} fallback={
          <button type="button" role="radio" class={`${option} ${css.ownLine}`} aria-checked="false" onClick={() => pick("own")}>
            <span>직접 쓰기</span>
          </button>}>
          <textarea class={css.own} role="radio" aria-checked="true" aria-label="직접 쓰기" placeholder="직접 쓰기" rows={1}
            value={own()[step()] ?? ""} onInput={e => setOwn(list => set(list, step(), e.currentTarget.value))}
            onKeyDown={e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.isComposing) { e.preventDefault(); void next(); } }}/>
        </Show>
        </Show>
      </div>}
    </Show>
    <ModelPicker title="모델 고르기" agents={registry()?.agents ?? []} options={optionsOf}
      picked={pickedOf(text(current() ?? { question: "" }, step()) || current()?.model?.pick || "", optionsOf) ?? { agent: "", model: "", effort: "" }}
      disabled={!can("manage")} anchor={() => other ?? dialog} bind={show => { openModels = show; }}
      marks={new Map((current()?.model?.checked ?? []).map(c => [c.key, c.when ?? ""]))}
      pick={async picked => { setOwn(list => set(list, step(), modelKey(picked))); pick("own"); return null; }}
      remove={(agent, category, value) => void forget(agent, category, value)}
      refresh={agent => refreshOptions(agent)}/>
    <Show when={can("manage")}>
      <div class={css.footer}>
        <button type="button" disabled={sending()} onClick={() => void decline()}>답하지 않기</button>
      </div>
    </Show>
  </Sheet>;
}
