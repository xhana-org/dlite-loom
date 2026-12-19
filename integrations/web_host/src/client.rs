//! One call to the host from a program on this computer: open a socket to the loopback address,
//! sign in with `hello`, send one `call`, wait for its `reply`. Blocking, no runtime.

use serde_json::{Value, json};
use std::net::TcpStream;
use std::time::Duration;
use tungstenite::{Message, WebSocket};

/// Why a call got no answer from the host.
#[derive(Debug, PartialEq, Eq)]
pub enum Unanswered {
    /// Nothing listens there, or the link broke.
    Offline,
    /// This program may not open the connection: a sandbox keeps it from the network.
    Blocked,
    /// The host speaks another protocol version.
    Outdated,
    /// The host did not take the credential.
    Rejected,
}

const WAIT: Duration = Duration::from_secs(30);

/// Calls command `name` with `args` on the host at `address` (`127.0.0.1:<port>`) as the holder
/// of `credential`. `Ok` is the command's own answer: its value, or the refusal it gave.
pub fn call(address: &str, credential: &str, name: &str, args: Value) -> Result<Result<Value, Value>, Unanswered> {
    let stream = TcpStream::connect(address).map_err(|e| match e.kind() {
        std::io::ErrorKind::PermissionDenied => Unanswered::Blocked,
        _ => Unanswered::Offline,
    })?;
    stream.set_read_timeout(Some(WAIT)).map_err(|_| Unanswered::Offline)?;
    let (mut socket, _) = tungstenite::client(format!("ws://{address}/ws"), stream).map_err(|_| Unanswered::Offline)?;
    // A session's credential is not signed over the connection's challenge, so it goes at once.
    send(&mut socket, json!({"t": "hello", "protocol": loom_contract::HOST_PROTOCOL, "credential": credential}))?;
    let welcome = loop {
        let message = receive(&mut socket)?;
        if message.get("t").and_then(Value::as_str) != Some("challenge") {
            break message;
        }
    };
    match welcome.get("t").and_then(Value::as_str) {
        Some("welcome") if welcome.get("rejected") != Some(&Value::Bool(true)) => {}
        Some("welcome") => return Err(Unanswered::Rejected),
        Some("incompatible") => return Err(Unanswered::Outdated),
        _ => return Err(Unanswered::Offline),
    }
    send(&mut socket, json!({"t": "call", "id": 1, "name": name, "args": args}))?;
    loop {
        let message = receive(&mut socket)?;
        if message.get("t").and_then(Value::as_str) != Some("reply") {
            continue;
        }
        let _ = socket.close(None);
        return Ok(match message.get("err") {
            Some(err) => Err(err.clone()),
            None => Ok(message.get("ok").cloned().unwrap_or(Value::Null)),
        });
    }
}

fn send(socket: &mut WebSocket<TcpStream>, message: Value) -> Result<(), Unanswered> {
    socket.send(Message::text(message.to_string())).map_err(|_| Unanswered::Offline)
}

fn receive(socket: &mut WebSocket<TcpStream>) -> Result<Value, Unanswered> {
    loop {
        match socket.read().map_err(|_| Unanswered::Offline)? {
            Message::Text(text) => return serde_json::from_str(text.as_str()).map_err(|_| Unanswered::Offline),
            Message::Close(_) => return Err(Unanswered::Offline),
            _ => {}
        }
    }
}
