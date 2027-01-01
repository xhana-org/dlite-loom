//! Prints the PATH agents are looked up on: at the app's start, then read again.
//! `.github/workflows/macos-path.yml` runs it the way the Finder starts an app.

fn main() {
    #[cfg(unix)]
    if local_shell::print_environment() {
        return;
    }
    let start = local_shell::path_at_start();
    println!("start={}", start.display());
    println!("now={}", local_shell::path_now(&start).display());
}
