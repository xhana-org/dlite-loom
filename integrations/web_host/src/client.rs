//! One call to the host from a program on this computer: open a socket to the loopback address,
//! sign in with `hello`, send one `call`, wait for its `reply`. Blocking, no runtime.

use serde_json::{Value, json};
use std::net::{TcpStream, ToSocketAddrs};
use std::time::Duration;
use tungstenite::{Message, WebSocket};

/// Why a call got no answer from the host.
#[derive(Debug, PartialEq, Eq)]
pub enum Unanswered {
    /// The host could not be reached or the link broke: nothing listens there, or a sandbox
    /// keeps this program from the loopback address. The two look alike from here.
    Unreachable,
    /// The call may have reached the host, but no reply was received.
    Unconfirmed,
    /// The host speaks another protocol version.
    Outdated,
    /// The host did not take the credential.
    Rejected,
}

const WAIT: Duration = Duration::from_secs(30);
/// How long a connection to the loopback address may take; a sandbox that drops it would
/// otherwise hold the call for the system's own timeout (about 21 seconds on Windows).
const CONNECT: Duration = Duration::from_secs(3);

/// Calls command `name` with `args` on the host at `address` (`127.0.0.1:<port>`) as the holder
/// of `credential`, which may take `more` than a command usually does. `Ok` is the command's own answer: its value, or the refusal it gave.
pub fn call(address: &str, credential: &str, name: &str, args: Value, more: Duration) -> Result<Result<Value, Value>, Unanswered> {
    let target = address.to_socket_addrs().ok().and_then(|mut all| all.next()).ok_or(Unanswered::Unreachable)?;
    let stream = TcpStream::connect_timeout(&target, CONNECT).map_err(|_| Unanswered::Unreachable)?;
    stream.set_read_timeout(Some(WAIT)).map_err(|_| Unanswered::Unreachable)?;
    let (mut socket, _) = tungstenite::client(format!("ws://{address}/ws"), stream).map_err(|_| Unanswered::Unreachable)?;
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
        _ => return Err(Unanswered::Unreachable),
    }
    let timeout = WAIT.checked_add(more).ok_or(Unanswered::Unreachable)?;
    socket.get_mut().set_read_timeout(Some(timeout)).map_err(|_| Unanswered::Unreachable)?;
    send(&mut socket, json!({"t": "call", "id": 1, "name": name, "args": args})).map_err(|_| Unanswered::Unconfirmed)?;
    loop {
        let message = receive(&mut socket).map_err(|_| Unanswered::Unconfirmed)?;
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
    socket.send(Message::text(message.to_string())).map_err(|_| Unanswered::Unreachable)
}

fn receive(socket: &mut WebSocket<TcpStream>) -> Result<Value, Unanswered> {
    loop {
        match socket.read().map_err(|_| Unanswered::Unreachable)? {
            Message::Text(text) => return serde_json::from_str(text.as_str()).map_err(|_| Unanswered::Unreachable),
            Message::Close(_) => return Err(Unanswered::Unreachable),
            _ => {}
        }
    }
}
