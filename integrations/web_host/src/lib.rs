//! The host's message protocol, both ends: the server every client talks to (`server`, default),
//! and a blocking client for a program on this computer (`client`, used by `xhana`).

#[cfg(feature = "server")]
mod server;
#[cfg(feature = "server")]
pub use server::*;

#[cfg(feature = "client")]
pub mod client;
