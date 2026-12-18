import Check from "@lucide/solid/icons/check";
import ChevronDown from "@lucide/solid/icons/chevron-down";
import ChevronLeft from "@lucide/solid/icons/chevron-left";
import ChevronRight from "@lucide/solid/icons/chevron-right";
import MessageCircleQuestionMark from "@lucide/solid/icons/message-circle-question-mark";
import { createEffect, createSignal, For, Show } from "solid-js";
import type { QuestionStep } from "../../../services/agents";
import { can } from "../../../services/host";
import { option, Sheet, SheetButton } from "../../../shared/components/Sheet";
import { useAgent } from "../state/agentContext";
import * as css from "./QuestionSheet.css";

/** A step's pick: one of its suggestions, or what the user writes. */
type Pick = number | "own";

/** Questions the agent put to the user, one step at a time over the conversation: the question,
 * the way the agent leans, its suggestions and always a line to write one's own. The check goes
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

  createEffect(() => asked()?.id, id => {
    if (id === undefined) return;
    setStep(() => 0);
    setPicks(() => []);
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
    return pick === "own" ? (own()[i] ?? "").trim() : pick === undefined ? "" : s.suggestions?.[pick]?.label ?? "";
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
  const putAside = () => { const id = asked()?.id; if (id) chat.putAside(id); };

  /** Up and down move between the choices, as on a list. */
  function arrows(e: KeyboardEvent) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp" || e.target instanceof HTMLTextAreaElement) return;
    const radios = [...group?.querySelectorAll<HTMLElement>("[role=radio]") ?? []];
    const at = radios.indexOf(document.activeElement as HTMLElement);
    radios[Math.max(0, Math.min(radios.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)))]?.focus();
    e.preventDefault();
  }

  return <Sheet ref={el => { dialog = el; }} dismiss={putAside} icon={<MessageCircleQuestionMark/>}
    title={asked()?.title ?? "질문"} aside={steps().length > 1 ? `${step() + 1}/${steps().length}` : undefined}
    actions={<>
      <Show when={step() > 0}>
        <SheetButton label="이전" run={() => go(step() - 1)}><ChevronLeft aria-hidden="true"/></SheetButton>
      </Show>
      <SheetButton label="대화에서 보기" run={putAside}><ChevronDown aria-hidden="true"/></SheetButton>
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
        <For each={s().suggestions ?? []}>{(suggestion, i) =>
          <button type="button" role="radio" class={option} aria-checked={picked() === i() ? "true" : "false"}
            onClick={() => pick(i())} onDblClick={() => { pick(i()); void next(); }}>
            <span>{suggestion.label}</span>
            <Show when={suggestion.detail}><small>{suggestion.detail}</small></Show>
            <Show when={picked() === i()}><Check aria-hidden="true"/></Show>
          </button>}
        </For>
        <Show when={picked() === "own"} fallback={
          <button type="button" role="radio" class={`${option} ${css.ownLine}`} aria-checked="false" onClick={() => pick("own")}>
            <span>직접 쓰기</span>
          </button>}>
          <textarea class={css.own} role="radio" aria-checked="true" aria-label="직접 쓰기" placeholder="직접 쓰기" rows={1}
            value={own()[step()] ?? ""} onInput={e => setOwn(list => set(list, step(), e.currentTarget.value))}
            onKeyDown={e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.isComposing) { e.preventDefault(); void next(); } }}/>
        </Show>
      </div>}
    </Show>
    <Show when={can("manage")}>
      <div class={css.footer}>
        <button type="button" disabled={sending()} onClick={() => void decline()}>답하지 않기</button>
      </div>
    </Show>
  </Sheet>;
}
