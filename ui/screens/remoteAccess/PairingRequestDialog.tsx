import Smartphone from "@lucide/solid/icons/smartphone";
import { createEffect, createSignal, onSettled, Show } from "solid-js";
import type { Scope } from "../../services/host";
import { approveDevice, denyDevice, pairingRequests, watchRemote, type RemoteRequest } from "../../services/remote";
import { ago } from "../../shared/ago";
import { CyclePicker } from "../../shared/components/CyclePicker";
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
  const aside = () => {
    const req = current();
    if (!req) return undefined;
    return requests().length > 1 ? `${requests().length}건 대기` : `${ago(req.created_ms, now())} 요청`;
  };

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
    <dialog
      ref={(el) => { dialog = el; }}
      class={css.dialog}
      aria-labelledby="pairing-request-title"
      onCancel={(e) => e.preventDefault()}
    >
      <div class={css.header}>
        <span class={css.titleIcon}><Smartphone aria-hidden="true" /></span>
        <strong id="pairing-request-title">기기 등록 요청</strong>
        <Show when={aside()}>{(text) => <span class={css.aside}>{text()}</span>}</Show>
      </div>
      <Show keyed when={current()?.id}>{(id) =>
        <Request id={id} name={current()?.name ?? ""} decided={sync} />
      }</Show>
    </dialog>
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
        <div class={css.card}>
          <div class={css.row}>
            <div class={css.text}>
              <b>{props.name || "이름 없는 기기"}</b>
              <span>이 기기가 DliteLoom 원격 연결을 요청했어요. 승인하면 이 기기에서 접속할 수 있습니다.</span>
            </div>
          </div>
          <div class={css.row}>
            <div class={css.text} id="pairing-scope-label">
              <b>권한</b>
              <span>{pickedScope().hint}</span>
            </div>
            <CyclePicker
              aria-labelledby="pairing-scope-label"
              options={SCOPES}
              value={scope()}
              disabled={busy()}
              pick={(v) => setScope(() => v as Scope)}
            />
          </div>
        </div>
        <Show when={failure()}>{(msg) => <p class={css.failure}>{msg()}</p>}</Show>
      </div>
      <div class={css.footer}>
        <button type="button" disabled={busy()} onClick={() => void decide(false)}>거절</button>
        <button type="button" data-primary="" disabled={busy()} onClick={() => void decide(true)}>승인</button>
      </div>
    </>
  );
}
