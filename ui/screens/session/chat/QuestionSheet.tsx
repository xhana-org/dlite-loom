import Check from "@lucide/solid/icons/check";
import ChevronLeft from "@lucide/solid/icons/chevron-left";
import ChevronRight from "@lucide/solid/icons/chevron-right";
import MessageCircleQuestionMark from "@lucide/solid/icons/message-circle-question-mark";
import PenLine from "@lucide/solid/icons/pen-line";
import SendHorizontal from "@lucide/solid/icons/send-horizontal";
import X from "@lucide/solid/icons/x";
import { dynamic, type JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, For, onCleanup, onSettled, Show } from "solid-js";
import type { Ask } from "../state/useAgentChat";
import { modelPick, type QuestionStep } from "../../../services/agents";
import { can } from "../../../services/host";
import { ModelPicker } from "../../../shared/components/ModelPicker";
import { stepFocus } from "../../../shared/interactions/arrows";
import { placeSheet } from "../../../shared/interactions/sheetPlace";
import { attachSheetPull, type SheetPullHandle } from "../../../shared/interactions/sheetPull";
import { ensureRegistry, modelKey, pickedOf, readModelKeys, refreshOptions, registry } from "../../../shared/state/agentRegistry";
import { roleLabel } from "../../../shared/state/agentLabels";
import { shouldReduceMotion } from "../../../shared/state/settings";
import { responsive } from "../../../shared/tokens/responsive";
import { useAgent } from "../state/agentContext";
import * as css from "./QuestionSheet.css";

/** What an answer area gets: its step, the answer so far and how to change it, whether the user writes
 * their own, and the way to move forward. */
type Answering<S = QuestionStep> = {
  step: S;
  answer: string;
  set: (answer: string) => void;
  /** Selects a preset value and auto-advances when another step follows. */
  pick: (answer: string) => void;
  writing: boolean;
  write: (on: boolean) => void;
  next: () => void;
};

type Of<K extends QuestionStep["kind"]> = Extract<QuestionStep, { kind: K }>;

const AUTO_ADVANCE_MS = 180;
const SWIPE_SLOP = 12;
const SWIPE_REST_MS = 80;
const SWIPE_VELOCITY = 0.3;
const SWIPE_RATIO = 0.25;
const MAX_LISTED_MODELS = 3;

/** Each kind of question: what it asks, and its answer area. A new kind is one row here. */
const KINDS: { [K in QuestionStep["kind"]]: { asks: (s: Of<K>) => string; Answer: (p: Answering<Of<K>>) => JSX.Element } } = {
  choice: { asks: s => s.question, Answer: ChoiceAnswer },
  model: { asks: s => `${roleLabel(s.role)} 역할에 쓸 모델을 골라 주세요.`, Answer: ModelAnswer },
};
const kindOf = (s: QuestionStep) => KINDS[s.kind] as { asks: (s: QuestionStep) => string; Answer: (p: Answering) => JSX.Element };

const [hiddenKey, setHiddenKey] = createSignal<string | null>(null);
const askKey = (q: Extract<Ask, { question: unknown }> | undefined) =>
  q && JSON.stringify([q.tab, q.question.id, q.question.steps.map(s =>
    s.kind === "model" ? [s.kind, s.role, s.models, s.recommend, s.why] : s.kind)]);

/** Questions the agent put to the user, centered over the chat view on desktop and as a swipeable
 * bottom sheet on mobile. Picking an option advances to the next step; closing hides the sheet
 * until reopened or cancelled. */
export function QuestionSheet() {
  const chat = useAgent();
  const waiting = () => { const ask = chat.awaiting(); return ask && "question" in ask ? ask : undefined; };
  const key = () => askKey(waiting());
  return <Show when={key()} keyed>{k => <QuestionForm key={k} waiting={waiting}/>}</Show>;
}

/** Reopen pill rendered at the bottom of the chat feed while the active questionnaire is minimized. */
export function QuestionReopen() {
  const chat = useAgent();
  const [cancelling, setCancelling] = createSignal(false);
  const waiting = () => { const ask = chat.awaiting(); return ask && "question" in ask ? ask : undefined; };
  const key = () => askKey(waiting());
  const visible = () => !!key() && hiddenKey() === key();
  const count = () => waiting()?.question.steps.length ?? 0;

  async function cancel() {
    const q = waiting();
    if (!q || cancelling()) return;
    setCancelling(() => true);
    const ok = await chat.answerQuestion(q, null);
    setCancelling(() => false);
    if (ok && hiddenKey() === key()) setHiddenKey(() => null);
  }

  return <Show when={visible()}>
    <div class={css.reopenWrap}>
      <div class={css.reopenPill}>
        <button type="button" class={css.reopenTrigger} onClick={() => setHiddenKey(() => null)}>
          <MessageCircleQuestionMark aria-hidden="true"/>
          <span>선택 다시 열기</span>
          <Show when={count() > 1}><span class={css.counter}>{count()}개</span></Show>
        </button>
        <Show when={can("manage")}>
          <button type="button" class={css.reopenDismiss} aria-label="선택 취소" data-tip="선택 취소" disabled={cancelling()} onClick={() => void cancel()}>
            <X aria-hidden="true"/>
          </button>
        </Show>
      </div>
    </div>
  </Show>;
}

function QuestionForm(props: { key: string; waiting: () => Extract<Ask, { question: unknown }> | undefined }) {
  const chat = useAgent();
  let sheet!: HTMLDialogElement;
  let viewport!: HTMLDivElement;
  let track!: HTMLDivElement;
  let pullHandle: SheetPullHandle | undefined;
  const slides: (HTMLDivElement | undefined)[] = [];
  const compactMedia = window.matchMedia(responsive.compact);

  const steps = () => props.waiting()?.question.steps ?? [];
  const multi = () => steps().length > 1;
  const [step, setStep] = createSignal(0);
  const hidden = () => hiddenKey() === props.key;
  /** Steps the user has visited (so pre-filled model steps aren't marked completed before being seen). */
  const [visited, setVisited] = createSignal<ReadonlySet<number>>(new Set([0]));
  const [edits, setEdits] = createSignal<string[]>([]);
  /** The model each model step starts at, by its place, as the host picks it. */
  const [models, setModels] = createSignal<Readonly<Record<number, string>>>({});
  /** Choice steps start unselected (first option is badged as recommended); model steps start at model_pick. */
  const answers = createMemo(
    () => steps().map((s, i) => edits()[i] ?? (s.kind === "model" ? models()[i] : "") ?? ""),
    { name: "QuestionForm.answers" },
  );
  const [writing, setWriting] = createSignal<boolean[]>([]);
  const [sending, setSending] = createSignal(false);
  const [dragging, setDragging] = createSignal(false);

  let advanceTimer: number | undefined;
  function clearAdvance() {
    if (advanceTimer !== undefined) {
      window.clearTimeout(advanceTimer);
      advanceTimer = undefined;
    }
  }
  onCleanup(clearAdvance);

  function place() {
    if (!compactMedia.matches && sheet?.open) placeSheet(sheet, chat.anchor());
  }

  onSettled(() => {
    if (steps().some(s => s.kind === "model")) void ensureRegistry().catch(console.error);
    steps().forEach((s, i) => {
      if (s.kind !== "model") return;
      if (s.recommend) {
        setModels(all => ({ ...all, [i]: s.recommend! }));
        return;
      }
      void modelPick(s.models ?? []).then(k => { if (k) setModels(all => ({ ...all, [i]: k.key })); }, console.error);
    });
    viewport.addEventListener("click", onClickCapture, true);
    window.addEventListener("resize", place);
    compactMedia.addEventListener("change", place);
    pullHandle = attachSheetPull(sheet, {
      enabled: () => compactMedia.matches,
      onDismiss: () => {
        setHiddenKey(() => props.key);
        pullHandle?.reset();
      },
      reducedMotion: shouldReduceMotion,
    });
    return () => {
      pullHandle?.stop();
      pullHandle = undefined;
      window.removeEventListener("resize", place);
      compactMedia.removeEventListener("change", place);
      viewport.removeEventListener("click", onClickCapture, true);
      if (sheet.open) sheet.close();
    };
  });

  createEffect(() => step(), current => {
    track?.style.setProperty(css.stepIndex, String(current));
  });

  createEffect(() => hidden(), isHidden => {
    if (isHidden) {
      if (sheet.open) sheet.close();
      return;
    }
    pullHandle?.reset();
    if (!sheet.open) sheet.showModal();
    place();
    focusStep(step());
  });

  const last = () => step() >= steps().length - 1;
  const answered = (i: number) => (answers()[i] ?? "").trim() !== "";
  const completed = (i: number) => answered(i) && (edits()[i] !== undefined || visited().has(i));
  const dotState = (i: number): "current" | "done" | "pending" =>
    step() === i ? "current" : completed(i) ? "done" : "pending";
  const dotWarn = (i: number) => last() && !answered(i);
  const firstUnanswered = createMemo(() => {
    const list = answers();
    return list.findIndex(a => a.trim() === "");
  }, { name: "QuestionForm.firstUnanswered" });
  const allAnswered = () => steps().length > 0 && firstUnanswered() === -1;
  const canSubmit = () => allAnswered() && !sending() && can("manage");
  const showSubmit = () => can("manage") && (last() || allAnswered());

  const setAt = <T,>(list: T[], at: number, value: T) => { const next = [...list]; next[at] = value; return next; };

  function focusStep(at: number) {
    queueMicrotask(() => {
      const box = slides[at];
      const target = box?.querySelector<HTMLElement>("textarea, [aria-checked=true]")
        ?? box?.querySelector<HTMLElement>("[role=radio]")
        ?? sheet;
      target?.focus({ preventScroll: true });
    });
  }

  function go(to: number) {
    clearAdvance();
    const clamped = Math.max(0, Math.min(steps().length - 1, to));
    setVisited(prev => prev.has(clamped) ? prev : new Set([...prev, clamped]));
    setStep(() => clamped);
  }

  function pickAt(at: number, value: string) {
    clearAdvance();
    setWriting(list => setAt(list, at, false));
    setEdits(list => setAt(list, at, value));
    if (at < steps().length - 1) {
      advanceTimer = window.setTimeout(() => {
        advanceTimer = undefined;
        if (step() === at) go(at + 1);
      }, AUTO_ADVANCE_MS);
    }
  }

  async function submit() {
    const q = props.waiting();
    if (!q || !canSubmit()) return;
    clearAdvance();
    setSending(() => true);
    if (!await chat.answerQuestion(q, answers().map(a => a.trim()))) setSending(() => false);
  }

  async function nextFrom(at: number) {
    if (at < steps().length - 1) {
      go(at + 1);
      return;
    }
    if (allAnswered()) {
      await submit();
    } else if (firstUnanswered() !== -1) {
      go(firstUnanswered());
    }
  }

  function hide() {
    clearAdvance();
    if (pullHandle) pullHandle.dismiss();
    else setHiddenKey(() => props.key);
  }

  /** Keyboard navigation: Escape hides; Up/Down moves between choices; Left/Right switches steps; Enter submits on the last step once answered. */
  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "Escape" && !e.isComposing) {
      e.preventDefault();
      e.stopPropagation();
      hide();
      return;
    }
    if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const box = slides[step()];
      stepFocus([...box?.querySelectorAll<HTMLElement>("[role=radio]") ?? []], e.key === "ArrowDown" ? 1 : -1);
      e.preventDefault();
    } else if (multi() && e.key === "ArrowLeft" && step() > 0) {
      e.preventDefault();
      go(step() - 1);
    } else if (multi() && e.key === "ArrowRight" && !last()) {
      e.preventDefault();
      go(step() + 1);
    } else if (e.key === "Enter" && !e.isComposing && last() && canSubmit()) {
      const target = e.target instanceof HTMLElement ? e.target : null;
      const isUncheckedRadio = target?.getAttribute("role") === "radio" && target.getAttribute("aria-checked") !== "true";
      const isOtherButton = target instanceof HTMLButtonElement && target.getAttribute("role") !== "radio";
      if (!isUncheckedRadio && !isOtherButton) {
        e.preventDefault();
        void submit();
      }
    }
  }

  // Horizontal touch swipe between steps on mobile.
  let touchId: number | null = null;
  let startX = 0, startY = 0, lastX = 0, lastTime = 0, velocity = 0, offset = 0;
  let swipeState: "idle" | "waiting" | "swiping" | "ignored" = "idle";
  let swallowClick = false;

  function setDragPx(px: number) {
    offset = px;
    track?.style.setProperty(css.dragOffset, `${px}px`);
  }

  function onTouchStart(e: TouchEvent) {
    if (!multi() || e.touches.length !== 1) return;
    const target = e.target instanceof Element ? e.target : null;
    if (target?.closest("textarea, input, select")) return;
    const t = e.touches[0]!;
    touchId = t.identifier;
    startX = lastX = t.clientX;
    startY = t.clientY;
    lastTime = e.timeStamp;
    velocity = 0;
    offset = 0;
    swipeState = "waiting";
  }

  function onTouchMove(e: TouchEvent) {
    if (swipeState === "idle" || swipeState === "ignored" || touchId === null) return;
    const t = Array.from(e.touches).find(item => item.identifier === touchId);
    if (!t || e.touches.length !== 1) {
      finishSwipe(false, e.timeStamp);
      return;
    }
    const dx = t.clientX - startX;
    const dy = t.clientY - startY;
    if (swipeState === "waiting") {
      if (Math.hypot(dx, dy) < SWIPE_SLOP) return;
      if (Math.abs(dx) >= Math.abs(dy) * 1.3) {
        swipeState = "swiping";
        clearAdvance();
        setDragging(() => true);
      } else {
        swipeState = "ignored";
        return;
      }
    }
    if (e.timeStamp > lastTime) {
      velocity = (t.clientX - lastX) / (e.timeStamp - lastTime);
    }
    lastX = t.clientX;
    lastTime = e.timeStamp;
    // Rubber-band resistance past the first or last step.
    const atEdge = (step() === 0 && dx > 0) || (last() && dx < 0);
    setDragPx(atEdge ? dx * 0.28 : dx);
  }

  function finishSwipe(ended: boolean, timeStamp: number) {
    if (swipeState === "swiping") {
      const fling = ended && timeStamp - lastTime <= SWIPE_REST_MS ? velocity : 0;
      const width = viewport?.clientWidth || 320;
      const threshold = width * SWIPE_RATIO;
      let target = step();
      if ((fling < -SWIPE_VELOCITY || offset < -threshold) && !last()) target = step() + 1;
      else if ((fling > SWIPE_VELOCITY || offset > threshold) && step() > 0) target = step() - 1;
      swallowClick = true;
      window.setTimeout(() => { swallowClick = false; }, 0);
      setDragging(() => false);
      setDragPx(0);
      if (target !== step()) go(target);
    }
    touchId = null;
    swipeState = "idle";
  }

  function onClickCapture(e: MouseEvent) {
    if (swallowClick) {
      e.preventDefault();
      e.stopPropagation();
    }
  }

  return <dialog ref={el => { sheet = el; }} class={css.sheet} aria-label="선택"
    onCancel={e => { e.preventDefault(); hide(); }}
    onKeyDown={onKeyDown}
    onClick={e => { if (e.target === sheet) hide(); }}>
    <div class={css.grabber} aria-hidden="true"/>
    <div class={css.header}>
      <div class={css.heading}>
        <span class={css.headerIcon} aria-hidden="true"><MessageCircleQuestionMark/></span>
        <strong class={css.title}>선택</strong>
        <Show when={multi()}><span class={css.counter}>{step() + 1} / {steps().length}</span></Show>
        <Show when={props.waiting()?.by}>{by => <span class={css.by}>{by()}</span>}</Show>
      </div>
      <Show when={can("manage")}>
        <button type="button" class={css.close} aria-label="접기" data-tip="접기" disabled={sending()} onClick={hide}>
          <X aria-hidden="true"/>
        </button>
      </Show>
    </div>

      <div ref={el => { viewport = el; }} class={css.viewport}
        onTouchStart={onTouchStart} onTouchMove={onTouchMove}
        onTouchEnd={e => finishSwipe(true, e.timeStamp)} onTouchCancel={e => finishSwipe(false, e.timeStamp)}>
        <Show when={multi()}>
          <button type="button" class={css.chevron} data-side="prev" aria-label="이전 질문" disabled={step() === 0 || sending()} onClick={() => go(step() - 1)}>
            <ChevronLeft aria-hidden="true"/>
          </button>
          <button type="button" class={css.chevron} data-side="next" aria-label="다음 질문" disabled={last() || sending()} onClick={() => go(step() + 1)}>
            <ChevronRight aria-hidden="true"/>
          </button>
        </Show>
        <div ref={el => { track = el; }} class={css.track} data-dragging={dragging() ? "true" : undefined}>
          <For each={steps()}>{(s, i) => {
            const Answer = dynamic(() => kindOf(s).Answer);
            const asks = () => kindOf(s).asks(s);
            const why = () => s.why;
            return <div ref={el => { slides[i()] = el; }} class={css.slide} role="radiogroup" aria-label={asks()}
              aria-hidden={step() === i() ? undefined : "true"}>
              <div class={css.questionBlock}>
                <p class={css.question} data-inset={multi() ? "true" : undefined}>{asks()}</p>
                <Show when={why()}><p class={css.why}>{why()}</p></Show>
              </div>
              <div class={css.options}>
                <Answer step={s} answer={answers()[i()] ?? ""} writing={writing()[i()] ?? false}
                  set={value => setEdits(list => setAt(list, i(), value))}
                  pick={value => pickAt(i(), value)}
                  write={on => {
                    setWriting(list => setAt(list, i(), on));
                    if (on) queueMicrotask(() => slides[i()]?.querySelector("textarea")?.focus());
                  }}
                  next={() => void nextFrom(i())}/>
              </div>
            </div>;
          }}
          </For>
        </div>
      </div>

      <Show when={multi() || can("manage")}>
        <div class={css.bottomBar}>
          <Show when={multi()}>
            <div class={css.dots} role="tablist" aria-label="질문 진행 상태">
              <For each={steps()}>{(_, i) => {
                const state = () => dotState(i());
                const warn = () => dotWarn(i());
                return <button type="button" class={css.dotButton}
                  aria-label={`${i() + 1}번 질문${completed(i()) ? " (완료)" : warn() ? " (미응답)" : ""}`}
                  aria-current={state() === "current" ? "step" : undefined}
                  data-state={state()}
                  data-warn={warn() ? "true" : undefined}
                  onClick={() => go(i())}>
                  <Show when={state() === "done"} fallback={<span class={css.dotMark} aria-hidden="true"/>}>
                    <span class={css.dotCheck} aria-hidden="true"><Check/></span>
                  </Show>
                </button>;
              }}
              </For>
            </div>
          </Show>
          <Show when={can("manage")}>
            <button type="button" class={css.submitButton} aria-label="보내기" data-tip="보내기"
              data-shown={showSubmit() ? "true" : undefined}
              aria-hidden={showSubmit() ? undefined : "true"}
              disabled={!canSubmit()}
              tabindex={showSubmit() ? undefined : -1}
              onClick={() => void submit()}>
              <SendHorizontal aria-hidden="true"/>
            </button>
          </Show>
        </div>
      </Show>
  </dialog>;
}

/** The candidates as spacious cards, with an optional badge pill and accent highlight for role models. */
function Candidates(p: Answering & { values: string[]; note?: (at: number) => string | undefined; marked?: (value: string) => boolean }) {
  return <For each={p.values}>{(value, i) => {
    const on = () => !p.writing && p.answer === value;
    return <button type="button" role="radio" class={css.choice} aria-checked={on() ? "true" : "false"}
      data-marked={p.marked?.(value) ? "yes" : undefined} onClick={() => p.pick(value)}>
      <span class={css.choiceBody}>
        <span class={css.choiceText}>{value}</span>
        <Show when={p.note?.(i())}>{note => <span class={css.badge}>{note()}</span>}</Show>
      </span>
      <span class={css.check} aria-hidden="true"><Check/></span>
    </button>;
  }}
  </For>;
}

/** The agent's options, the first badged as recommended, and a custom free-text option. */
function ChoiceAnswer(p: Answering<Of<"choice">>) {
  return <>
    <Candidates {...p} values={p.step.options ?? []} note={at => at === 0 ? "추천" : undefined}/>
    <Show when={p.writing} fallback={
      <button type="button" role="radio" class={`${css.choice} ${css.ownLine}`} aria-checked="false"
        onClick={() => { p.set(""); p.write(true); }}>
        <span class={css.choiceBody}>
          <span class={css.choiceText}>직접 쓰기</span>
        </span>
        <PenLine aria-hidden="true"/>
      </button>}>
      <div class={css.ownBox}>
        <textarea
          ref={el => {
            el.style.height = "auto";
            if (el.scrollHeight > 0) el.style.height = `${el.scrollHeight}px`;
          }}
          class={css.own} role="radio" aria-checked="true" aria-label="직접 쓰기" placeholder="원하는 답변을 입력해 주세요" rows={3}
          value={p.answer}
          onInput={e => {
            const el = e.currentTarget;
            el.style.height = "auto";
            if (el.scrollHeight > 0) el.style.height = `${el.scrollHeight}px`;
            p.set(el.value);
          }}
          onKeyDown={e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.isComposing && p.answer.trim() !== "") { e.preventDefault(); p.next(); } }}/>
        <button type="button" class={css.ownDone} disabled={p.answer.trim() === ""} data-tip="Ctrl+Enter" onClick={() => p.next()}>
          <Check aria-hidden="true"/>
          <span>작성 완료</span>
        </button>
      </div>
    </Show>
  </>;
}

/** The agent's recommended model (if any), the role's models, then recent models up to 3 total, plus a card for any other. */
function ModelAnswer(p: Answering<Of<"model">>) {
  let line: HTMLButtonElement | undefined;
  let open = () => {};
  const read = readModelKeys(() => p.answer ? [p.answer] : []);
  const own = () => p.step.models ?? [];
  const recommended = () => p.step.recommend;
  const values = createMemo(() => {
    const rec = recommended();
    const preferred = rec ? [rec, ...own().filter(key => key !== rec)] : own();
    const recent = (registry()?.last_used.models ?? [])
      .map(k => k.key)
      .filter(key => !preferred.includes(key))
      .slice(0, Math.max(0, MAX_LISTED_MODELS - preferred.length));
    return [...preferred, ...recent];
  }, { name: "ModelAnswer.values" });
  const other = () => !!p.answer && !values().includes(p.answer);
  return <>
    <Candidates {...p} values={values()} marked={key => key === recommended() || own().includes(key)}
      note={at => {
        const key = values()[at];
        if (key && key === recommended()) return "추천";
        if (key && own().includes(key)) return "역할 모델";
        return undefined;
      }}/>
    <button ref={line} type="button" role="radio" class={`${css.choice} ${css.ownLine}`}
      aria-checked={other() ? "true" : "false"} onClick={() => open()}>
      <span class={css.choiceBody}>
        <span class={css.choiceText}>{other() ? p.answer : "다른 모델 직접 선택"}</span>
      </span>
      <span class={css.check} aria-hidden="true"><Check/></span>
    </button>
    <ModelPicker title="모델 고르기" agents={registry()?.agents ?? []} options={agent => registry()?.options[agent] ?? []}
      picked={pickedOf(read().get(p.answer)) ?? { agent: "", model: "", effort: "" }}
      disabled={!can("manage")} anchor={() => line!} bind={show => { open = show; }}
      marks={own()}
      pick={async picked => { p.pick(modelKey(picked)); return null; }}
      refresh={agent => refreshOptions(agent)}/>
  </>;
}
