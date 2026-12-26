//! Group-owned replies and exchange limits. No lock spans delivery or waiting.

use loom_contract::{Correspondent, LetterRoute, TurnLimit};
use std::{collections::HashMap, sync::mpsc::SyncSender};

pub(super) type Reply = SyncSender<Result<String, String>>;
type Route = LetterRoute<String>;
type Limit = TurnLimit<String>;
type Pair = (String, String);
const MAX_WAITING: usize = 256;

#[derive(Default)]
struct Exchange {
    last: Option<(String, u8)>,
    pending: Option<(u64, u8)>,
}

#[derive(Default)]
pub(super) struct Dialogue {
    waiting: HashMap<String, (Route, Reply)>,
    turns: HashMap<String, HashMap<Pair, Exchange>>,
    sequence: u64,
}

fn pair(limit: &Limit) -> Pair {
    let [a, b] = &limit.pair;
    if a <= b { (a.clone(), b.clone()) } else { (b.clone(), a.clone()) }
}

impl Dialogue {
    pub fn expect(&mut self, route: &Route, reply: Reply) -> Result<String, &'static str> {
        if self.waiting.len() >= MAX_WAITING { return Err("BUSY"); }
        self.sequence += 1;
        let ticket = format!("{:x}-{}", fastrand::u64(..), self.sequence);
        self.waiting.insert(ticket.clone(), (route.clone(), reply));
        Ok(ticket)
    }

    pub fn answer(&mut self, ticket: &str, route: &Route, said: Result<String, String>) -> bool {
        let Some((request, _)) = self.waiting.get(ticket) else { return false };
        if request.from != route.to || request.to != route.from { return false; }
        self.waiting.remove(ticket).is_some_and(|(_, reply)| reply.try_send(said).is_ok())
    }

    pub fn cancel(&mut self, ticket: &str) { self.waiting.remove(ticket); }

    pub fn cancel_for(&mut self, tab: &str, binding: u64) {
        let gone = Correspondent::Seat { tab: tab.to_owned(), binding };
        self.waiting.retain(|_, (route, _)| route.from != gone && route.to != gone);
    }

    pub fn detach(&mut self, tab: &str, seat: &loom_contract::Seat<String>) {
        self.cancel_for(tab, seat.binding);
        if let Some(pairs) = self.turns.get_mut(&seat.group) {
            pairs.retain(|(a, b), _| a != &seat.address && b != &seat.address);
            if pairs.is_empty() { self.turns.remove(&seat.group); }
        }
    }

    pub fn begin(&mut self, limit: &Limit) -> Result<u64, &'static str> {
        let exchange = self.turns.entry(limit.group.clone()).or_default().entry(pair(limit)).or_default();
        if exchange.pending.is_some() { return Err("BUSY"); }
        let turns = exchange.last.as_ref().map_or(0, |(last, n)| n.saturating_add(u8::from(limit.each || *last != limit.pair[0])));
        if turns > limit.limit { return Err(if limit.each { "TOO_MANY" } else { "LIMIT" }); }
        self.sequence += 1;
        exchange.pending = Some((self.sequence, turns));
        Ok(self.sequence)
    }

    pub fn end(&mut self, limit: &Limit, reservation: u64, sent: bool) {
        let Some(pairs) = self.turns.get_mut(&limit.group) else { return };
        let key = pair(limit);
        let Some(exchange) = pairs.get_mut(&key) else { return };
        let Some((id, turns)) = exchange.pending else { return };
        if id != reservation { return; }
        exchange.pending = None;
        if sent {
            exchange.last = Some((limit.pair[0].clone(), turns));
        } else if exchange.last.is_none() {
            pairs.remove(&key);
            if pairs.is_empty() { self.turns.remove(&limit.group); }
        }
    }

    pub fn reset(&mut self, group: &str) { self.turns.remove(group); }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn failed_delivery_and_stale_acknowledgement_do_not_charge_the_pair() {
        let mut d = Dialogue::default();
        let a = Limit { group: "g".into(), pair: ["a".into(), "b".into()], each: false, limit: 0 };
        let b = Limit { pair: ["b".into(), "a".into()], group: "g".into(), each: false, limit: 0 };
        let old = d.begin(&a).unwrap();
        assert_eq!(d.begin(&b), Err("BUSY"));
        d.reset("g");
        let next = d.begin(&a).unwrap();
        d.end(&a, old, true);
        d.end(&a, next, false);
        let first = d.begin(&b).unwrap();
        d.end(&b, first, true);
        assert_eq!(d.begin(&a), Err("LIMIT"));
    }

    #[test]
    fn waiting_is_bounded_and_cancellation_frees_capacity() {
        let mut d = Dialogue::default();
        let route = Route { from: Correspondent::Seat { tab: "a".into(), binding: 1 }, to: Correspondent::Plugin("p".into()) };
        let (tx, _rx) = std::sync::mpsc::sync_channel(1);
        let tickets = (0..MAX_WAITING).map(|_| d.expect(&route, tx.clone()).unwrap()).collect::<Vec<_>>();
        assert_eq!(d.expect(&route, tx.clone()), Err("BUSY"));
        d.cancel(&tickets[0]);
        assert!(d.expect(&route, tx).is_ok());
        d.cancel_for("a", 2);
        assert_eq!(d.waiting.len(), MAX_WAITING);
        d.cancel_for("a", 1);
        assert!(d.waiting.is_empty());
    }
}
