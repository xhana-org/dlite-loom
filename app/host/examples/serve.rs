//! Runs the host without the desktop window, for trying the web UI in a browser.
//! `LOOM_DATA` (required): a scratch data folder. `LOOM_FAKE_REMOTE`: a host name to treat as
//! the remote address instead of Tailscale. `LOOM_EXTRA_LOCAL`: comma-separated loopback names to
//! accept besides the host's own (`localhost:1420` for the Vite dev server, as the desktop app does in
//! development). `LOOM_EASY_SITE`: the web app Easy Connect links open. `LOOM_STUN`:
//! comma-separated STUN servers (empty for none). `LOOM_CLI_DIR`: the folder `xhana` is in, for
//! seated agents. `LOOM_DEVICE_NAME`: the computer name shown to clients. Prints the URL and the local secret.

/// Keys in the scratch data folder. In the computer's key store they would be the development app's
/// own, and both would answer the devices paired with it.
struct Keys(std::path::PathBuf);

impl loom_contract::KeyStore for Keys {
    fn get(&self, name: &str) -> Result<Option<[u8; 32]>, &'static str> {
        Ok(std::fs::read(self.0.join(name)).ok().and_then(|key| key.try_into().ok()))
    }
    fn set(&self, name: &str, key: &[u8; 32]) -> Result<(), &'static str> {
        std::fs::create_dir_all(&self.0).and_then(|()| std::fs::write(self.0.join(name), key)).map_err(|_| "KEY_STORE")
    }
    fn protection(&self) -> Option<loom_contract::KeyProtection> {
        None
    }
}

#[tokio::main]
async fn main() -> std::io::Result<()> {
    let data: std::path::PathBuf = std::env::var_os("LOOM_DATA").expect("LOOM_DATA").into();
    let keys = Keys(data.join("serve-keys"));
    let exposure = match std::env::var("LOOM_FAKE_REMOTE") {
        Ok(host) => loom_host::Exposure::Fixed(host),
        Err(_) => loom_host::Exposure::Tailscale(Default::default()),
    };
    let port = std::env::var("LOOM_PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(loom_host::HOST_PORT);
    let config = loom_host::Config { data, port, extra_local: std::env::var("LOOM_EXTRA_LOCAL").map(|v| v.split(',').map(str::to_owned).collect()).unwrap_or_default(), device_name: std::env::var("LOOM_DEVICE_NAME").ok(), exposure,
        easy_site: std::env::var("LOOM_EASY_SITE").unwrap_or_else(|_| loom_host::EASY_SITE.into()),
        stun: std::env::var("LOOM_STUN").map(|v| v.split(',').filter(|s| !s.is_empty()).map(str::to_owned).collect()).unwrap_or_else(|_| loom_host::default_stun()),
        cli_dir: std::env::var_os("LOOM_CLI_DIR").map(Into::into), attention: None, update: None, keys: Some(std::sync::Arc::new(keys)),
        languages: vec![std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../infra/languages/adapters")] };
    let (running, server) = loom_host::start(config).await?;
    println!("url {}", running.url());
    println!("secret {}", running.secret());
    server.await;
    Ok(())
}
