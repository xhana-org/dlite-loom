import Smartphone from "@lucide/solid/icons/smartphone";
import { createEffect, createSignal, onSettled, Show } from "solid-js";
import type { Scope } from "../../services/host";
import { approveDevice, denyDevice, pairingRequests, watchRemote, type RemoteRequest } from "../../services/remote";
import { ago } from "../../shared/ago";
import { Sheet } from "../../shared/components/Sheet";
import { SlideToggle } from "../../shared/components/SlideToggle";
import { SCOPES } from "../../shared/interactions/dialogs";
import * as css from "./PairingRequestDialog.css";

/**
 * Standalone top-layer modal for incoming remote device pairing requests (desktop only).
 * Watches "remote-changed" continuously so requests surface immediately over any screen
 * or open dialog instead of hiding inside the Remote Access dialog.
 */
export function PairingRequestDialog() {
  let dialog!: HTMLDialogElement;
  const [requests, setRequests] = createSignal<RemoteRequest[]>([]);
  const [now, setNow] = createSignal(Date.now());

  const current = () => requests()[0];

  async function sync() {
    try {
      const next = await pairingRequests();
      setNow(() => Date.now());
      setRequests(() => next);
    } catch {
      // Ignore transient read failures; the next remote-changed event will resync.
    }
  }

  onSettled(() => {
    let stop: (() => void) | undefined;
    let disposed = false;
    void sync();
    void watchRemote(() => void sync()).then((unsubscribe) => {
      if (disposed) unsubscribe();
      else stop = unsubscribe;
    });
    return () => {
      disposed = true;
      stop?.();
    };
  });

  createEffect(() => Boolean(current()), (open) => {
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
      return () => { if (dialog.open) dialog.close(); };
    }
    if (dialog.open) dialog.close();
  });

  return (
    <Sheet
      ref={(el) => { dialog = el; }}
      dismiss={() => {}}
      icon={<Smartphone />}
      title="기기 등록 요청"
      aside={current() ? (requests().length > 1 ? `${requests().length}건 대기` : `${ago(current()!.created_ms, now())} 요청`) : undefined}
    >
      <Show keyed when={current()?.id}>{(id) =>
        <Request id={id} name={current()?.name ?? ""} decided={sync} />
      }</Show>
    </Sheet>
  );
}

/** One request, with what was picked for it. */
function Request(props: { id: string; name: string; decided: () => Promise<void> }) {
  const [scope, setScope] = createSignal<Scope>("manage");
  const [busy, setBusy] = createSignal(false);
  const [failure, setFailure] = createSignal("");
  const pickedScope = () => SCOPES.find((s) => s.value === scope()) ?? SCOPES[0]!;

  async function decide(allow: boolean) {
    if (busy()) return;
    setBusy(() => true);
    setFailure(() => "");
    try {
      if (allow) await approveDevice(props.id, scope());
      else await denyDevice(props.id);
      await props.decided();
    } catch {
      setFailure(() => "처리하지 못했어요. 잠시 뒤 다시 해 주세요.");
    } finally {
      setBusy(() => false);
    }
  }

  return (
    <>
      <div class={css.body}>
        <div class={css.device}>
          <b>{props.name || "이름 없는 기기"}</b>
          <span>이 기기가 DliteLoom 원격 연결을 요청했어요. 승인하면 이 기기에서 접속할 수 있습니다.</span>
        </div>
        <div class={css.scope}>
          <div class={css.scopeRow}>
            <b>권한</b>
            <SlideToggle
              label="권한"
              options={SCOPES.map((s) => ({ value: s.value, label: s.label }))}
              value={scope()}
              pick={(v) => setScope(() => v as Scope)}
            />
          </div>
          <p class={css.hint}>{pickedScope().hint}</p>
        </div>
        <Show when={failure()}>{(msg) => <p class={css.failure}>{msg()}</p>}</Show>
      </div>
      <div class={css.actions}>
        <button type="button" disabled={busy()} onClick={() => void decide(false)}>거절</button>
        <button type="button" data-primary="" disabled={busy()} onClick={() => void decide(true)}>승인</button>
      </div>
    </>
  );
}
