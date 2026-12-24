//! The commands entered at a terminal tab's prompt, oldest first, each kept once. Every terminal tab
//! and every device shares the one list.

/// Commands kept; the oldest beyond this are dropped.
pub const MAX_COMMANDS: usize = 500;
const MAX_LENGTH: usize = 4096;

/// The list as saved: trimmed one-line commands, each at its newest place, at most `MAX_COMMANDS`.
pub fn normalized(commands: Vec<String>) -> Vec<String> {
    let mut kept: Vec<String> = Vec::new();
    for command in commands.iter().rev().map(|c| c.trim()) {
        let fits = !command.is_empty() && command.chars().count() <= MAX_LENGTH && !command.chars().any(char::is_control);
        if fits && kept.len() < MAX_COMMANDS && !kept.iter().any(|c| c == command) {
            kept.push(command.to_owned());
        }
    }
    kept.reverse();
    kept
}

#[test]
fn keeps_each_command_once_at_its_newest_place() {
    let list = |commands: &[&str]| commands.iter().map(|c| c.to_string()).collect::<Vec<_>>();
    assert_eq!(normalized(list(&["a", "b", " a ", "", "two\nlines", &"x".repeat(MAX_LENGTH + 1)])), list(&["b", "a"]));
    let many = normalized((0..MAX_COMMANDS + 3).map(|i| format!("c{i}")).collect());
    assert_eq!((many.len(), many[0].as_str()), (MAX_COMMANDS, "c3"));
}
