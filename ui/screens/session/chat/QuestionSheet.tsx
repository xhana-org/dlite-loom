import Check from "@lucide/solid/icons/check";
import ChevronLeft from "@lucide/solid/icons/chevron-left";
import ChevronRight from "@lucide/solid/icons/chevron-right";
import MessageCircleQuestionMark from "@lucide/solid/icons/message-circle-question-mark";
import { dynamic, type JSX } from "@solidjs/web";
import { createMemo, createSignal, For, onSettled, Show } from "solid-js";
import type { Ask } from "../state/useAgentChat";
import { modelPick, type QuestionStep } from "../../../services/agents";
import { can } from "../../../services/host";
import { ModelPicker } from "../../../shared/components/ModelPicker";
import { stepFocus } from "../../../shared/interactions/arrows";
import { option, Sheet, SheetButton } from "../../../shared/components/Sheet";
import { ensureRegistry, modelKey, pickedOf, readModelKeys, refreshOptions, registry } from "../../../shared/state/agentRegistry";
import { roleLabel } from "../../../shared/state/agentLabels";
import { useAgent } from "../state/agentContext";
import * as css from "./QuestionSheet.css";

/** What an answer area gets: its step, the answer so far and how to change it, whether the user writes
 * their own, and the way to the next step. */
type Answering<S = QuestionStep> = {
  step: S;
  answer: string;
  set: (answer: string) => void;
  writing: boolean;
  write: (on: boolean) => void;
  next: () => void;
};

type Of<K extends QuestionStep["kind"]> = Extract<QuestionStep, { kind: K }>;

/** Each kind of question: what it asks, and its answer area. A new kind is one row here. */
const KINDS: { [K in QuestionStep["kind"]]: { asks: (s: Of<K>) => string; Answer: (p: Answering<Of<K>>) => JSX.Element } } = {
  choice: { asks: s => s.question, Answer: ChoiceAnswer },
  model: { asks: s => `${roleLabel(s.role)} 역할에 쓸 모델을 골라 주세요.`, Answer: ModelAnswer },
};
const kindOf = (s: QuestionStep) => KINDS[s.kind] as { asks: (s: QuestionStep) => string; Answer: (p: Answering) => JSX.Element };

/** Questions the agent put to the user, one step at a time over the conversation: the question, the way
 * the agent leans, and the step's answer area. The check goes to the next step and sends on the last. */
export function QuestionSheet() {
  const chat = useAgent();
  const waiting = () => { const ask = chat.awaiting(); return ask && "question" in ask ? ask : undefined; };
  const key = () => {
    const q = waiting();
    return q && JSON.stringify([q.tab, q.question.id]);
  };
  return <Show when={key()} keyed>{_ => <QuestionForm waiting={waiting}/>}</Show>;
}

function QuestionForm(props: { waiting: () => Extract<Ask, { question: unknown }> | undefined }) {
  const chat = useAgent();
  let dialog!: HTMLDialogElement;
  let group: HTMLDivElement | undefined;
  const steps = () => props.waiting()?.question.steps ?? [];
  const [step, setStep] = createSignal(0);
  const [edits, setEdits] = createSignal<string[]>([]);
  /** The model each model step starts at, by its place, as the host picks it. */
  const [models, setModels] = createSignal<Readonly<Record<number, string>>>({});
  const answers = createMemo(() => steps().map((s, i) => edits()[i] ?? (s.kind === "model" ? models()[i] : s.options?.[0]) ?? ""), { name: "QuestionForm.answers" });
  const [writing, setWriting] = createSignal<boolean[]>([]);
  const [sending, setSending] = createSignal(false);

  onSettled(() => {
    if (steps().some(s => s.kind === "model")) void ensureRegistry().catch(console.error);
    steps().forEach((s, i) => {
      if (s.kind === "model") void modelPick(s.models ?? []).then(k => { if (k) setModels(all => ({ ...all, [i]: k.key })); }, console.error);
    });
    dialog.showModal();
    focusPicked();
    return () => dialog.close();
  });

  const current = () => steps()[step()];
  const Answer = dynamic(() => {
    const s = current();
    return s && kindOf(s).Answer;
  });
  const asks = () => { const s = current(); return s && kindOf(s).asks(s); };
  const why = () => { const s = current(); return s?.kind === "choice" ? s.why : undefined; };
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
    const q = props.waiting();
    if (!q || !ready()) return;
    if (!last()) return go(step() + 1);
    setSending(() => true);
    if (!await chat.answerQuestion(q, answers().map(a => a.trim()))) setSending(() => false);
  }
  async function decline() {
    const q = props.waiting();
    if (!q || sending()) return;
    setSending(() => true);
    if (!await chat.answerQuestion(q, null)) setSending(() => false);
  }

  /** Up and down move between the choices, as on a list. */
  function arrows(e: KeyboardEvent) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp" || e.target instanceof HTMLTextAreaElement) return;
    stepFocus([...group?.querySelectorAll<HTMLElement>("[role=radio]") ?? []], e.key === "ArrowDown" ? 1 : -1);
    e.preventDefault();
  }

  return <Sheet ref={el => { dialog = el; }} dismiss={() => {}} icon={<MessageCircleQuestionMark/>}
    title="질문" aside={steps().length > 1 ? `${step() + 1}/${steps().length}` : undefined}
    by={props.waiting()?.by ?? undefined}
    actions={<>
      <Show when={step() > 0}>
        <SheetButton label="이전" run={() => go(step() - 1)}><ChevronLeft aria-hidden="true"/></SheetButton>
      </Show>
    </>}
    confirm={{
      label: last() ? "보내기" : "다음",
      icon: last() ? undefined : <ChevronRight aria-hidden="true"/>,
      disabled: !ready(),
      run: () => void next(),
    }}>
    <div ref={group} class={css.step} role="radiogroup" aria-label={asks()} onKeyDown={arrows}>
      {/* Keyed by the step, not by its object (each status read is a new one): a step brings its own answer area. */}
      <Show when={current() && step() + 1} keyed>{_ => <>
        <p class={css.question}>{asks()}</p>
        <Show when={why()}><p class={css.why}>{why()}</p></Show>
        <Answer step={current()!} answer={answers()[step()] ?? ""}
          set={answer => setEdits(list => set(list, step(), answer))}
          writing={writing()[step()] ?? false}
          write={on => {
            setWriting(list => set(list, step(), on));
            if (on) queueMicrotask(() => group?.querySelector("textarea")?.focus());
          }}
          next={() => void next()}/>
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

/** The candidates, one line each, with a word on some; those `marked` have the accent colour. A double press also goes on. */
function Candidates(p: Answering & { values: string[]; note?: (at: number) => string | undefined; marked?: (value: string) => boolean }) {
  const pick = (value: string) => { p.write(false); p.set(value); };
  return <For each={p.values}>{(value, i) => {
    const on = () => !p.writing && p.answer === value;
    return <button type="button" role="radio" class={option} aria-checked={on() ? "true" : "false"}
      data-marked={p.marked?.(value) ? "yes" : undefined} onClick={() => pick(value)} onDblClick={() => { pick(value); p.next(); }}>
      <span>{value}</span>
      <Show when={p.note?.(i())}>{note => <small>{note()}</small>}</Show>
      <Show when={on()}><Check aria-hidden="true"/></Show>
    </button>;
  }}
  </For>;
}

/** The agent's options, the first recommended, and always a line to write one's own. */
function ChoiceAnswer(p: Answering<Of<"choice">>) {
  return <>
    <Candidates {...p} values={p.step.options ?? []} note={at => at === 0 ? "추천" : undefined}/>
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

/** The role's models, pointed out, then the others the user last used, and a line that opens the model dialog for any other. */
function ModelAnswer(p: Answering<Of<"model">>) {
  let line: HTMLButtonElement | undefined;
  let open = () => {};
  const read = readModelKeys(() => p.answer ? [p.answer] : []);
  const own = () => p.step.models ?? [];
  const values = createMemo(() => [...own(), ...(registry()?.last_used.models ?? []).map(k => k.key).filter(key => !own().includes(key))], { name: "ModelAnswer.values" });
  const other = () => !!p.answer && !values().includes(p.answer);
  return <>
    <Candidates {...p} values={values()} marked={key => own().includes(key)}/>
    <button ref={line} type="button" role="radio" class={`${option} ${css.ownLine}`}
      aria-checked={other() ? "true" : "false"} onClick={() => open()}>
      <span>{other() ? p.answer : "직접 선택"}</span>
      <Show when={other()}><Check aria-hidden="true"/></Show>
    </button>
    <ModelPicker title="모델 고르기" agents={registry()?.agents ?? []} options={agent => registry()?.options[agent] ?? []}
      picked={pickedOf(read().get(p.answer)) ?? { agent: "", model: "", effort: "" }}
      disabled={!can("manage")} anchor={() => line!} bind={show => { open = show; }}
      marks={own()}
      pick={async picked => { p.set(modelKey(picked)); return null; }}
      refresh={agent => refreshOptions(agent)}/>
  </>;
}
