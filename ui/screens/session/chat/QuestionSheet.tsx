import Check from "@lucide/solid/icons/check";
import ChevronDown from "@lucide/solid/icons/chevron-down";
import ChevronLeft from "@lucide/solid/icons/chevron-left";
import ChevronRight from "@lucide/solid/icons/chevron-right";
import MessageCircleQuestionMark from "@lucide/solid/icons/message-circle-question-mark";
import type { JSX } from "@solidjs/web";
import { createEffect, createSignal, For, Show } from "solid-js";
import type { QuestionStep } from "../../../services/agents";
import { can } from "../../../services/host";
import { ModelPicker } from "../../../shared/components/ModelPicker";
import { option, Sheet, SheetButton } from "../../../shared/components/Sheet";
import { ensureRegistry, forget, modelKey, pickedOf, readModelKeys, refreshOptions, registry } from "../../../shared/state/agentRegistry";
import { useAgent } from "../state/agentContext";
import * as css from "./QuestionSheet.css";

type Kind = QuestionStep["kind"];
type StepOf<K extends Kind> = Extract<QuestionStep, { kind: K }>;

/** What an answer area gets: its step, the answer so far and how to change it, whether the user writes
 * their own, and the way to the next step. */
type Answering<S> = {
  step: S;
  answer: string;
  set: (answer: string) => void;
  writing: boolean;
  write: (on: boolean) => void;
  next: () => void;
};

/** Each kind of step: the answer it starts with, and its answer area. A new kind is one row here. */
const KINDS: { [K in Kind]: { start: (s: StepOf<K>) => string; Answer: (p: Answering<StepOf<K>>) => JSX.Element } } = {
  choice: { start: () => "", Answer: ChoiceAnswer },
  model: { start: s => s.pick ?? "", Answer: ModelAnswer },
};

function kindOf<K extends Kind>(s: StepOf<K>) {
  return KINDS[s.kind] as unknown as (typeof KINDS)[K];
}

/** Questions the agent put to the user, one step at a time over the conversation: the question, the way
 * the agent leans, and the step's answer area. The check goes to the next step and sends on the last;
 * Esc or a press outside puts it aside. */
export function QuestionSheet() {
  const chat = useAgent();
  let dialog!: HTMLDialogElement;
  let group: HTMLDivElement | undefined;
  const waiting = () => { const ask = chat.awaiting(); return ask && "question" in ask ? ask : undefined; };
  const asked = () => waiting()?.question;
  const [step, setStep] = createSignal(0);
  const [answers, setAnswers] = createSignal<string[]>([]);
  const [writing, setWriting] = createSignal<boolean[]>([]);
  const [sending, setSending] = createSignal(false);

  createEffect(() => { const current = waiting(); return current && `${current.tab}:${current.question.id}`; }, key => {
    if (key === undefined) return;
    setStep(() => 0);
    const all = asked()?.steps ?? [];
    setAnswers(() => all.map(s => kindOf(s).start(s as never)));
    setWriting(() => all.map(() => false));
    if (all.some(s => s.kind === "model")) void ensureRegistry();
    setSending(() => false);
    dialog.showModal();
    focusPicked();
    return () => dialog.close();
  });

  const steps = () => asked()?.steps ?? [];
  const current = () => steps()[step()];
  const last = () => step() >= steps().length - 1;
  const ready = () => !!current() && (answers()[step()] ?? "").trim() !== "" && !sending() && can("manage");

  const set = <T,>(list: T[], at: number, value: T) => { const next = [...list]; next[at] = value; return next; };
  /** Focus where the hand goes next: the pick of this step, or its first choice. */
  function focusPicked() {
    queueMicrotask(() => (group?.querySelector<HTMLElement>("textarea, [aria-checked=true]") ?? group?.querySelector<HTMLElement>("[role=radio]"))?.focus());
  }
  function go(to: number) {
    setStep(() => to);
    focusPicked();
  }
  async function next() {
    const q = waiting();
    if (!q || !ready()) return;
    if (!last()) return go(step() + 1);
    setSending(() => true);
    if (!await chat.answerQuestion(q, answers().map(a => a.trim()))) setSending(() => false);
  }
  async function decline() {
    const q = waiting();
    if (!q || sending()) return;
    setSending(() => true);
    if (!await chat.answerQuestion(q, null)) setSending(() => false);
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
    by={waiting()?.by ?? undefined}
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
    <div ref={group} class={css.step} role="radiogroup" aria-label={current()?.question} onKeyDown={arrows}>
      {/* Keyed by the step, not by its object (each status read is a new one): a step brings its own answer area. */}
      <Show when={current() && `${waiting()?.tab}:${asked()?.id}:${step()}`} keyed>{_ => <>
        <p class={css.question}>{current()?.question}</p>
        <Show when={current()?.direction}><p class={css.direction}>{current()?.direction}</p></Show>
        {kindOf(current()!).Answer({
          get step() { return current() as never; },
          get answer() { return answers()[step()] ?? ""; },
          set: answer => setAnswers(list => set(list, step(), answer)),
          get writing() { return writing()[step()] ?? false; },
          write: on => {
            setWriting(list => set(list, step(), on));
            if (on) queueMicrotask(() => group?.querySelector("textarea")?.focus());
          },
          next: () => void next(),
        })}
      </>}
      </Show>
    </div>
    <Show when={can("manage")}>
      <div class={css.footer}>
        <button type="button" disabled={sending()} onClick={() => void decline()}>답하지 않기</button>
      </div>
    </Show>
  </Sheet>;
}

/** The agent's suggestions, and always a line to write one's own. */
function ChoiceAnswer(p: Answering<StepOf<"choice">>) {
  const pick = (label: string) => { p.write(false); p.set(label); };
  return <>
    <For each={p.step.suggestions ?? []}>{suggestion => {
      const on = () => !p.writing && p.answer === suggestion.label;
      return <button type="button" role="radio" class={option} aria-checked={on() ? "true" : "false"}
        onClick={() => pick(suggestion.label)} onDblClick={() => { pick(suggestion.label); p.next(); }}>
        <span>{suggestion.label}</span>
        <Show when={suggestion.detail}><small>{suggestion.detail}</small></Show>
        <Show when={on()}><Check aria-hidden="true"/></Show>
      </button>;
    }}
    </For>
    <Show when={p.writing} fallback={
      <button type="button" role="radio" class={`${option} ${css.ownLine}`} aria-checked="false"
        onClick={() => { p.set(""); p.write(true); }}>
        <span>직접 쓰기</span>
      </button>}>
      <textarea class={css.own} role="radio" aria-checked="true" aria-label="직접 쓰기" placeholder="직접 쓰기" rows={1}
        value={p.answer} onInput={e => p.set(e.currentTarget.value)}
        onKeyDown={e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.isComposing) { e.preventDefault(); p.next(); } }}/>
    </Show>
  </>;
}

/** The model dialog alone: every model there, the role's checked ones pointed out with their notes, and
 * the agent's recommendation picked to begin with. */
function ModelAnswer(p: Answering<StepOf<"model">>) {
  let line: HTMLButtonElement | undefined;
  let open = () => {};
  const read = readModelKeys(() => p.answer ? [p.answer] : []);
  return <>
    <button ref={line} type="button" role="radio" class={`${option} ${css.ownLine}`}
      aria-checked={p.answer ? "true" : "false"} onClick={() => open()}>
      <span>{p.answer || "모델 고르기"}</span>
      <Show when={p.answer && p.answer === p.step.pick}><small>추천</small></Show>
      <Show when={p.answer}><Check aria-hidden="true"/></Show>
    </button>
    <ModelPicker title="모델 고르기" agents={registry()?.agents ?? []} options={agent => registry()?.options[agent] ?? []}
      picked={pickedOf(read().get(p.answer)) ?? { agent: "", model: "", effort: "" }}
      disabled={!can("manage")} anchor={() => line!} bind={show => { open = show; }}
      marks={new Map((p.step.checked ?? []).map(c => [c.key, c.when ?? ""]))}
      pick={async picked => { p.set(modelKey(picked)); return null; }}
      remove={(agent, category, value) => void forget(agent, category, value)}
      refresh={agent => refreshOptions(agent)}/>
  </>;
}
