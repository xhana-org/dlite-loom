use super::*;

#[tokio::test(flavor = "multi_thread")]
async fn runtimes_exchange_framed_messages_in_both_directions() {
    let a = Negotiations::new(vec![]);
    let b = Negotiations::new(vec![]);
    let offer = a.offer("b", "1").await.unwrap();
    let (sdp, answering) = b.answer("a", "1", &offer).await.unwrap();
    assert_eq!(a.finish("b", "stale", sdp.clone()).await.err(), Some("EXPIRED"));
    let opening = a.finish("b", "1", sdp.clone()).await.unwrap();
    assert_eq!(a.finish("b", "1", sdp).await.err(), Some("EXPIRED"));
    let (left, right) = tokio::join!(opening.opened(), answering.opened());
    let (mut left, mut right) = (left.unwrap(), right.unwrap());
    let text = "역할".repeat(8000);
    assert!(left.send(&text).await);
    assert_eq!(right.recv().await.unwrap(), text);
    assert!(right.send("reply").await);
    assert_eq!(left.recv().await.unwrap(), "reply");
    drop(b);
    assert_eq!(tokio::time::timeout(Duration::from_secs(5), right.recv()).await.unwrap(), None);
}

struct Device {
    gathered: Arc<Notify>,
}

#[async_trait::async_trait]
impl PeerConnectionEventHandler for Device {
    async fn on_ice_gathering_state_change(&self, state: RTCIceGatheringState) {
        if state == RTCIceGatheringState::Complete {
            self.gathered.notify_one();
        }
    }
}

/// A device's side: an offer with the channel, then the channel once answered.
async fn device() -> (Peer, Arc<dyn DataChannel>, String) {
    let gathered = Arc::new(Notify::new());
    let peer: Peer = Arc::new(
        PeerConnectionBuilder::new()
            .with_configuration(RTCConfigurationBuilder::new().build())
            .with_handler(Arc::new(Device { gathered: gathered.clone() }))
            .with_udp_addrs(vec!["0.0.0.0:0"])
            .build()
            .await
            .unwrap(),
    );
    let channel = peer.create_data_channel(CHANNEL, None).await.unwrap();
    let offer = peer.create_offer(None).await.unwrap();
    peer.set_local_description(offer).await.unwrap();
    let _ = tokio::time::timeout(GATHER_WAIT, gathered.notified()).await;
    let sdp = peer.local_description().await.unwrap().sdp;
    (peer, channel, sdp)
}

/// Reads the device side's pieces back into one message.
async fn whole(channel: &Arc<dyn DataChannel>) -> String {
    let mut message = Vec::new();
    loop {
        match tokio::time::timeout(Duration::from_secs(10), channel.poll()).await.unwrap() {
            Some(DataChannelEvent::OnMessage(piece)) => {
                message.extend_from_slice(&piece.data[1..]);
                if piece.data[0] == 0 {
                    return String::from_utf8(message).unwrap();
                }
            }
            Some(_) => {}
            None => panic!("closed"),
        }
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_device_offer_becomes_a_link_that_carries_long_messages() {
    let rtc = Rtc::new(vec![]);
    let (peer, channel, offer) = device().await;
    let Answer { sdp: answer, opening, .. } = rtc.answer("phone", "s1", &offer).await.unwrap();
    assert!(answer.contains("a=fingerprint:sha-256"));
    peer.set_remote_description(RTCSessionDescription::answer(answer).unwrap()).await.unwrap();
    let mut link = opening.opened().await.expect("the channel opens");
    assert_eq!(rtc.count(), 1);

    assert!(link.send("small").await);
    assert_eq!(whole(&channel).await, "small");
    // Host → device: 40 KB goes out in pieces and arrives whole.
    let long = "가".repeat(14_000);
    assert!(link.send(&long).await);
    assert_eq!(whole(&channel).await, long);

    // Device → host: two pieces.
    let mut first = BytesMut::from(&[1u8][..]);
    first.extend_from_slice(b"hel");
    channel.send(first).await.unwrap();
    let mut last = BytesMut::from(&[0u8][..]);
    last.extend_from_slice(b"lo");
    channel.send(last).await.unwrap();
    assert_eq!(link.recv().await.as_deref(), Some("hello"));

    // A close is told before the channel goes.
    link.close(4001, "revoked").await;
    assert_eq!(whole(&channel).await, r#"{"t":"closed","code":4001}"#);
    drop(link);
    for _ in 0..50 {
        if rtc.count() == 0 {
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    assert_eq!(rtc.count(), 0);
    let _ = peer.close().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_new_offer_from_the_same_device_replaces_the_old_connection() {
    let rtc = Rtc::new(vec![]);
    let (_, _, offer) = device().await;
    let _first = rtc.answer("phone", "s1", &offer).await.unwrap();
    let (_, _, again) = device().await;
    let _second = rtc.answer("phone", "s2", &again).await.unwrap();
    for _ in 0..50 {
        if rtc.count() == 1 {
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    assert_eq!(rtc.count(), 1);
    assert_eq!(rtc.answer("other", "s3", "not an offer").await.err(), Some("OFFER"));
}

#[tokio::test(flavor = "multi_thread")]
async fn an_open_connection_stays_until_the_next_one_opens_and_hears_why_it_ends() {
    let rtc = Rtc::new(vec![]);
    let (first, heard, offer) = device().await;
    let Answer { sdp, opening, .. } = rtc.answer("phone", "s1", &offer).await.unwrap();
    first.set_remote_description(RTCSessionDescription::answer(sdp).unwrap()).await.unwrap();
    let mut link = opening.opened().await.unwrap();
    // A try that never opens takes nothing away.
    assert_eq!(rtc.answer("phone", "bad", "not an offer").await.err(), Some("OFFER"));
    let (second, _channel, again) = device().await;
    let Answer { sdp, opening, .. } = rtc.answer("phone", "s2", &again).await.unwrap();
    assert!(link.send("still here").await);
    assert_eq!(whole(&heard).await, "still here");
    second.set_remote_description(RTCSessionDescription::answer(sdp).unwrap()).await.unwrap();
    let _open = opening.opened().await.unwrap();
    assert_eq!(whole(&heard).await, r#"{"t":"closed","code":4010}"#);
    assert_eq!(tokio::time::timeout(Duration::from_secs(5), link.recv()).await.unwrap(), None);
}

#[tokio::test(flavor = "multi_thread")]
async fn candidates_that_come_after_the_offer_are_still_used() {
    let rtc = Rtc::new(vec![]);
    let (peer, _channel, offer) = device().await;
    // The offer went out before any candidate was found; they follow in one batch.
    let candidates: Vec<String> = offer.lines().filter_map(|l| l.strip_prefix("a=")).filter(|l| l.starts_with("candidate:")).map(str::to_owned).collect();
    assert!(!candidates.is_empty());
    let bare: String = offer.split_inclusive("\r\n").filter(|l| !l.starts_with("a=candidate:")).collect();
    let Answer { sdp, opening, .. } = rtc.answer("phone", "s1", &bare).await.unwrap();
    // Nor does the device learn the host's: only the batch can make a path.
    let sdp: String = sdp.split_inclusive("\r\n").filter(|l| !l.starts_with("a=candidate:")).collect();
    peer.set_remote_description(RTCSessionDescription::answer(sdp).unwrap()).await.unwrap();
    rtc.add_candidates("phone", "another session", &candidates).await;
    rtc.add_candidates("phone", "s1", &candidates).await;
    assert!(opening.opened().await.is_some());
    let _ = peer.close().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn an_answer_does_not_wait_for_a_stun_server_out_of_reach() {
    let rtc = Rtc::new(vec!["stun:127.0.0.1:9".into()]);
    let (peer, _channel, offer) = device().await;
    let Answer { sdp, opening, mut found } = tokio::time::timeout(Duration::from_secs(1), rtc.answer("phone", "s1", &offer)).await.unwrap().unwrap();
    peer.set_remote_description(RTCSessionDescription::answer(sdp).unwrap()).await.unwrap();
    tokio::spawn(async move { while found.next().await.is_some() {} });
    assert!(opening.opened().await.is_some());
    let _ = peer.close().await;
}
