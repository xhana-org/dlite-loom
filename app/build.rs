//! Builds `xhana` from this source before Tauri copies its `externalBin` (`binaries/xhana`) beside the app,
//! so the copy seated agents run is always the one this build made.
use std::{env, fs, path::Path, process::Command};

include!("src/commands.rs");

fn main() {
    sidecar();
    let commands: &'static [&'static str] = &app_commands!(command_names);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(commands)))
        .expect("tauri builds");
}

fn sidecar() {
    let app = env::var("CARGO_MANIFEST_DIR").expect("cargo names the package folder");
    let app = Path::new(&app);
    let root = app.parent().expect("the app sits in the workspace");
    let triple = env::var("TARGET").expect("cargo names the target");
    let profile = if env::var("PROFILE").as_deref() == Ok("release") { "release" } else { "debug" };
    // Its own target folder: the build running this script holds the workspace's.
    let target = root.join("target").join("sidecar");
    let mut cargo = Command::new(env::var_os("CARGO").unwrap_or("cargo".into()));
    cargo.current_dir(root).args(["build", "-p", "xhana", "--target", &triple, "--target-dir"]).arg(&target);
    if profile == "release" {
        cargo.arg("--release");
    }
    // Tauri builds the app so that it needs no Visual C++ runtime on the user's computer; xhana needs none either.
    if triple.ends_with("windows-msvc") {
        cargo.env("RUSTFLAGS", "-Ctarget-feature=+crt-static").env_remove("CARGO_ENCODED_RUSTFLAGS");
    }
    assert!(cargo.status().expect("cargo runs").success(), "xhana did not build");

    let exe = if env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") { ".exe" } else { "" };
    let built = target.join(&triple).join(profile);
    let binaries = app.join("binaries");
    fs::create_dir_all(&binaries).expect("app/binaries can be made");
    // Written only when it changed: Tauri builds again whenever this file's time moves.
    let fresh = fs::read(built.join(format!("xhana{exe}"))).expect("xhana was built");
    let copy = binaries.join(format!("xhana-{triple}{exe}"));
    if fs::read(&copy).ok().as_ref() != Some(&fresh) {
        fs::write(&copy, &fresh).expect("xhana is copied");
    }

    // Build again whenever a source xhana was built from changes: cargo's own list of them.
    let sources = fs::read_to_string(built.join("xhana.d")).expect("cargo lists xhana's sources");
    let (_, sources) = sources.split_once(": ").expect("a dep-info line");
    // Paths are separated by spaces; a space inside a path is written `\ `.
    let mut source = String::new();
    let mut chars = sources.trim_end().chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '\\' if chars.peek() == Some(&' ') => source.push(chars.next().unwrap_or(' ')),
            ' ' => println!("cargo:rerun-if-changed={}", std::mem::take(&mut source)),
            c => source.push(c),
        }
    }
    println!("cargo:rerun-if-changed={source}");
    println!("cargo:rerun-if-changed={}", root.join("Cargo.lock").display());
}
