//! Easy Connect wiring: a signed, encrypted offer from the relays is read and admitted by
//! remote access, answered by WebRTC, and its channel runs the same session as every other
//! client. A paired device that only asks whether this computer is there is told its version. Candidates either side finds after its message went out follow as they are found. A
//! refusal goes back to the device as a code, within remote access's refusal budget.

use crate::{Core, now_ms};
use std::sync::{Arc, Mutex, Weak};

pub(crate) struct Easy {
    signal: Arc<nostr_signal::Signal>,
    rtc: Arc<rtc_host::Rtc>,
    task: tokio::task::AbortHandle,
    /// This computer's public key, which the QR link carries.
    pub(crate) public: String,
}

pub(crate) type Slot = Mutex<Option<Easy>>;

fn slot(core: &Core) -> std::sync::MutexGuard<'_, Option<Easy>> {
    core.easy.lock().unwrap_or_else(|p| p.into_inner())
}

/// Starts the signaling (again) with what remote access holds; stops it when Easy Connect is off.
pub(crate) fn sync(core: &Arc<Core>) {
    stop(core);
    let Some(setup) = core.remote.easy() else { return };
    let Some(public) = nostr_signal::public_key(&setup.key) else { return };
    let _runtime = core.runtime.enter();
    // A device that waits for this computer connects once it hears that it is up.
    let greet = {
        let core = Arc::downgrade(core);
        move || core.upgrade().map_or_else(Vec::new, |core| core.remote.peers(now_ms()).into_iter().map(|key| (key, loom_remote::up())).collect())
    };
    let Some((signal, inbox)) = nostr_signal::Signal::start(&setup.key, &setup.relays, greet) else { return };
    let signal = Arc::new(signal);
    let rtc = Arc::new(rtc_host::Rtc::new(core.stun.clone()));
    let task = core.runtime.spawn(answer(Arc::downgrade(core), signal.clone(), rtc.clone(), inbox)).abort_handle();
    *slot(core) = Some(Easy { signal, rtc, task, public });
}

pub(crate) fn stop(core: &Core) {
    if let Some(easy) = slot(core).take() {
        easy.task.abort();
        easy.rtc.close_all();
    }
}

/// This computer's public key and the relays it listens on, while running.
pub(crate) fn public(core: &Core) -> Option<String> {
    slot(core).as_ref().map(|easy| easy.public.clone())
}

/// Relays connected now (0 while off).
pub(crate) fn relays(core: &Core) -> usize {
    slot(core).as_ref().map_or(0, |easy| easy.signal.connected())
}

async fn answer(core: Weak<Core>, signal: Arc<nostr_signal::Signal>, rtc: Arc<rtc_host::Rtc>, mut inbox: tokio::sync::mpsc::Receiver<nostr_signal::Message>) {
    while let Some(message) = inbox.recv().await {
        let Some(core) = core.upgrade() else { return };
        let from = message.from;
        if let Some(late) = loom_remote::Candidates::parse(&message.text) {
            rtc.add_candidates(&from, &late.session, &late.candidates).await;
            continue;
        }
        if let Some(ask) = loom_remote::Ask::parse(&message.text) {
            if core.remote.knows(&from, now_ms()) {
                signal.send(&from, &ask.here(crate::version().as_deref()));
            }
            continue;
        }
        let offer = match loom_remote::Offer::parse(&message.text) {
            Ok(offer) => offer,
            Err(code) => {
                if core.remote.may_refuse(now_ms()) {
                    signal.send(&from, &loom_remote::refusal(None, code));
                }
                continue;
            }
        };
        if let Err(code) = core.remote.admit(&from, offer.ticket.as_deref(), now_ms()) {
            if core.remote.may_refuse(now_ms()) {
                signal.send(&from, &loom_remote::refusal(Some(&offer.session), code));
            }
            continue;
        }
        match rtc.answer(&from, &offer.session, &offer.sdp).await {
            Ok(answer) => {
                signal.send(&from, &offer.answer(&answer.sdp));
                let Some(host) = core.host.get().cloned() else { continue };
                let (mut found, signal, to) = (answer.found, signal.clone(), from.clone());
                tokio::spawn(async move {
                    while let Some(candidates) = found.next().await {
                        signal.send(&to, &loom_remote::Candidates::text(&offer.session, &candidates));
                    }
                });
                tokio::spawn(async move {
                    if let Some(link) = answer.opening.opened().await {
                        host.serve(link, from).await;
                    }
                });
            }
            Err(code) => {
                signal.send(&from, &loom_remote::refusal(Some(&offer.session), code));
            }
        }
    }
}
