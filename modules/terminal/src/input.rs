use alacritty_terminal::term::TermMode as Mode;
use serde::Deserialize;

#[derive(Clone, Deserialize)]
pub enum Input {
    Text(String),
    Paste(String),
    Submit(String),
    /// One change of the command line: the shell's cursor goes `shift` characters right (left when
    /// negative), `erase` characters before it go, and `text` comes in there.
    Edit {
        shift: i32,
        erase: u16,
        text: String,
    },
    Key {
        key: String,
        shift: bool,
        ctrl: bool,
        alt: bool,
    },
    Click {
        x: u16,
        y: u16,
    },
    /// One wheel step over a full-screen program that scrolls itself.
    Wheel {
        x: u16,
        y: u16,
        up: bool,
    },
    Resize {
        cols: u16,
        rows: u16,
    },
}
/// How far one edit may move or erase: the longest command line the input field holds.
const MAX_EDIT: u32 = 4096;

impl Input {
    pub(crate) fn encode(self, mode: Mode) -> super::Result<Vec<u8>> {
        let submit = matches!(self, Self::Submit(_));
        let raw = matches!(self, Self::Text(_))
            || matches!(&self, Self::Submit(s) if !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()));
        let all = mode.contains(Mode::REPORT_ALL_KEYS_AS_ESC);
        let kitty = all || mode.contains(Mode::DISAMBIGUATE_ESC_CODES);
        let bytes = match self {
            Self::Wheel { x, y, up } => {
                if mode.intersects(Mode::MOUSE_MODE) && x > 0 && y > 0 {
                    let button = if up { 64 } else { 65 };
                    if mode.contains(Mode::SGR_MOUSE) {
                        return Ok(format!("\x1b[<{button};{x};{y}M").into_bytes());
                    }
                    if x.max(y) > 223 {
                        return Err("mouse");
                    }
                    return Ok(vec![0x1b, b'[', b'M', 32 + button, (x + 32) as u8, (y + 32) as u8]);
                }
                // The alternate screen has no scrollback; programs that ask get arrow keys.
                if mode.contains(Mode::ALT_SCREEN | Mode::ALTERNATE_SCROLL) {
                    let arrow = if up { 'A' } else { 'B' };
                    let lead = if mode.contains(Mode::APP_CURSOR) { 'O' } else { '[' };
                    return Ok(format!("\x1b{lead}{arrow}").into_bytes());
                }
                return Err("mouse");
            }
            Self::Click { x, y } => {
                if !mode.intersects(Mode::MOUSE_MODE) || x == 0 || y == 0 {
                    return Err("mouse");
                }
                if mode.contains(Mode::SGR_MOUSE) {
                    return Ok(format!("\x1b[<0;{x};{y}M\x1b[<0;{x};{y}m").into_bytes());
                }
                let utf = mode.contains(Mode::UTF8_MOUSE);
                if x.max(y) > if utf { 2015 } else { 223 } {
                    return Err("mouse");
                }
                let mut data = Vec::new();
                for button in [32, 35] {
                    data.extend_from_slice(b"\x1b[M");
                    data.push(button);
                    for coord in [x, y] {
                        if utf {
                            data.extend_from_slice(
                                char::from_u32(coord as u32 + 32)
                                    .unwrap()
                                    .encode_utf8(&mut [0; 4])
                                    .as_bytes(),
                            );
                        } else {
                            data.push((coord + 32) as u8);
                        }
                    }
                }
                return Ok(data);
            }
            Self::Text(s) | Self::Paste(s) | Self::Submit(s) => {
                if s.len() > 65536
                    || s.chars()
                        .any(|c| c.is_control() && !matches!(c, '\n' | '\r' | '\t'))
                {
                    return Err("unsafe");
                }
                let bracket = mode.contains(Mode::BRACKETED_PASTE) && !raw;
                if !bracket && s.contains(['\r', '\n']) {
                    return Err("multiline");
                }
                let mut result = if bracket && !s.is_empty() {
                    format!("\x1b[200~{s}\x1b[201~")
                } else if all && raw {
                    s.chars().map(|c| format!("\x1b[{}u", c as u32)).collect()
                } else {
                    s
                };
                if submit {
                    result.push_str(if all { "\x1b[13u" } else { "\r" })
                }
                result
            }
            Self::Key {
                key,
                shift,
                ctrl,
                alt,
            } => {
                let modifier = 1 + shift as u8 + 2 * alt as u8 + 4 * ctrl as u8;
                let app = mode.contains(Mode::APP_CURSOR);
                let k = key.as_str();
                match k {
                    "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight" | "Home" | "End" => {
                        let suffix = match k {
                            "ArrowUp" => "A",
                            "ArrowDown" => "B",
                            "ArrowRight" => "C",
                            "ArrowLeft" => "D",
                            "Home" => "H",
                            _ => "F",
                        };
                        if modifier != 1 {
                            format!("\x1b[1;{modifier}{suffix}")
                        } else {
                            format!("\x1b{}{suffix}", if app { "O" } else { "[" })
                        }
                    }
                    "Delete" | "Insert" | "PageUp" | "PageDown" => {
                        let n = match k {
                            "Delete" => 3,
                            "Insert" => 2,
                            "PageUp" => 5,
                            _ => 6,
                        };
                        if modifier == 1 {
                            format!("\x1b[{n}~")
                        } else {
                            format!("\x1b[{n};{modifier}~")
                        }
                    }
                    _ => {
                        let c = match k {
                            "Enter" => 13,
                            "Escape" => 27,
                            "Tab" => 9,
                            "Backspace" => 127,
                            _ if key.len() == 1 => key.as_bytes()[0].to_ascii_lowercase(),
                            _ => return Err("key"),
                        };
                        if all || kitty && (modifier != 1 || c == 27) {
                            format!("\x1b[{c};{modifier}u")
                        } else if shift && c == 9 {
                            "\x1b[Z".into()
                        } else {
                            let byte = if ctrl && c.is_ascii_lowercase() {
                                c - 96
                            } else {
                                c
                            };
                            format!("{}{}", if alt { "\x1b" } else { "" }, byte as char)
                        }
                    }
                }
            }
            Self::Edit { shift, erase, text } => {
                if shift.unsigned_abs() > MAX_EDIT || u32::from(erase) > MAX_EDIT {
                    return Err("edit");
                }
                let press = |key: &str| Self::Key { key: key.into(), shift: false, ctrl: false, alt: false }.encode(mode);
                let mut keys = press(if shift < 0 { "ArrowLeft" } else { "ArrowRight" })?.repeat(shift.unsigned_abs() as usize);
                keys.extend(press("Backspace")?.repeat(erase.into()));
                keys.extend(Self::Text(text).encode(mode)?);
                return Ok(keys);
            }
            Self::Resize { .. } => unreachable!(),
        };
        Ok(bytes.into_bytes())
    }
}

#[test]
fn numeric_submit_types_digits_then_enter_without_paste_markers() {
    let mode = Mode::BRACKETED_PASTE;
    assert_eq!(Input::Submit("12".into()).encode(mode).unwrap(), b"12\r");
    assert_eq!(
        Input::Submit("2".into())
            .encode(mode | Mode::REPORT_ALL_KEYS_AS_ESC)
            .unwrap(),
        b"\x1b[50u\x1b[13u"
    );
    assert_eq!(
        Input::Paste("1".into()).encode(mode).unwrap(),
        b"\x1b[200~1\x1b[201~"
    );
    assert_eq!(
        Input::Submit("1. text".into()).encode(mode).unwrap(),
        b"\x1b[200~1. text\x1b[201~\r"
    );
}

#[test]
fn an_edit_moves_erases_then_types() {
    let edit = |shift, erase, text: &str| Input::Edit { shift, erase, text: text.into() };
    assert_eq!(edit(-2, 1, "한").encode(Mode::BRACKETED_PASTE).unwrap(), "\x1b[D\x1b[D\x7f한".as_bytes());
    assert_eq!(edit(1, 0, "").encode(Mode::APP_CURSOR).unwrap(), b"\x1bOC");
    assert_eq!(edit(0, 1, "a").encode(Mode::REPORT_ALL_KEYS_AS_ESC).unwrap(), b"\x1b[127;1u\x1b[97u");
    assert_eq!(edit(0, 0, "a\nb").encode(Mode::empty()), Err("multiline"));
    assert_eq!(edit(5000, 0, "").encode(Mode::empty()), Err("edit"));
}

#[test]
fn paste_is_atomic_and_multiline_requires_mode() {
    let send = || Input::Submit("한글\nnext".into());
    assert_eq!(send().encode(Mode::empty()), Err("multiline"));
    assert_eq!(
        send().encode(Mode::BRACKETED_PASTE).unwrap(),
        b"\x1b[200~\xed\x95\x9c\xea\xb8\x80\nnext\x1b[201~\r"
    );
    assert!(
        Input::Paste("\x1b[201~".into())
            .encode(Mode::BRACKETED_PASTE)
            .is_err()
    );
}

#[test]
fn click_requires_mouse_reporting() {
    let click = || Input::Click { x: 5, y: 2 };
    assert_eq!(click().encode(Mode::empty()), Err("mouse"));
    let mode = Mode::MOUSE_REPORT_CLICK;
    assert_eq!(
        click().encode(mode | Mode::SGR_MOUSE).unwrap(),
        b"\x1b[<0;5;2M\x1b[<0;5;2m"
    );
    assert_eq!(click().encode(mode).unwrap(), b"\x1b[M %\"\x1b[M#%\"");
}

#[test]
fn wheel_reaches_full_screen_programs_only() {
    let up = |mode| Input::Wheel { x: 3, y: 4, up: true }.encode(mode);
    assert_eq!(up(Mode::MOUSE_REPORT_CLICK | Mode::SGR_MOUSE).unwrap(), b"\x1b[<64;3;4M");
    assert_eq!(up(Mode::MOUSE_REPORT_CLICK).unwrap(), b"\x1b[M`#$");
    assert_eq!(up(Mode::ALT_SCREEN | Mode::ALTERNATE_SCROLL).unwrap(), b"\x1b[A");
    assert!(up(Mode::ALTERNATE_SCROLL).is_err());
}
