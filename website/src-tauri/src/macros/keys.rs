//! Key names as the editor stores them, turned into the keys this system can
//! press. A printable key is the character itself ("a", "1", "/"); the rest
//! are named the way the web names them ("Enter", "ArrowUp", "F5"). Letters
//! go out as characters, so a shortcut lands on the key that types that
//! letter in the user's own keyboard layout.

use enigo::{Direction, Enigo, Key, Keyboard};

use super::config::Modifier;

/// Sends a key. macOS finds the key that types a character in the keyboard
/// layout, and on macOS 26 asking from any thread but the main one stops the
/// app: the main thread looks the key up and it goes out by its code.
pub fn send(enigo: &mut Enigo, key: Key, direction: Direction) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    let key = match key {
        Key::Unicode(c) => super::main_thread::run(move || u16::try_from(Key::Unicode(c)).ok())
            .flatten()
            .map(|code| Key::Other(code.into()))
            .ok_or_else(|| format!("Could not find the \"{c}\" key"))?,
        key => key,
    };
    enigo.key(key, direction).map_err(|e| e.to_string())
}

/// The key for a name, or None when this system has no such key
pub fn key(name: &str) -> Option<Key> {
    let mut chars = name.chars();
    if let (Some(c), None) = (chars.next(), chars.next()) {
        return Some(match c {
            ' ' => Key::Space,
            c => Key::Unicode(c.to_ascii_lowercase()),
        });
    }
    if let Some(n) = name.strip_prefix('F').and_then(|n| n.parse::<u8>().ok()) {
        return function_key(n);
    }
    if let Some(n) = name
        .strip_prefix("Numpad")
        .and_then(|n| n.parse::<u8>().ok())
    {
        return numpad_digit(n);
    }
    Some(match name {
        "Enter" => Key::Return,
        "Escape" => Key::Escape,
        "Tab" => Key::Tab,
        "Space" => Key::Space,
        "Backspace" => Key::Backspace,
        "Delete" => Key::Delete,
        "Home" => Key::Home,
        "End" => Key::End,
        "PageUp" => Key::PageUp,
        "PageDown" => Key::PageDown,
        "ArrowUp" => Key::UpArrow,
        "ArrowDown" => Key::DownArrow,
        "ArrowLeft" => Key::LeftArrow,
        "ArrowRight" => Key::RightArrow,
        "CapsLock" => Key::CapsLock,
        "NumpadAdd" => Key::Add,
        "NumpadSubtract" => Key::Subtract,
        "NumpadMultiply" => Key::Multiply,
        "NumpadDivide" => Key::Divide,
        "NumpadDecimal" => Key::Decimal,
        "Help" => Key::Help,
        "Ctrl" => Key::Control,
        "Shift" => Key::Shift,
        "Alt" => Key::Alt,
        "Meta" => Key::Meta,
        "MediaPlayPause" => Key::MediaPlayPause,
        "MediaTrackNext" => Key::MediaNextTrack,
        "MediaTrackPrevious" => Key::MediaPrevTrack,
        "AudioVolumeUp" => Key::VolumeUp,
        "AudioVolumeDown" => Key::VolumeDown,
        "AudioVolumeMute" => Key::VolumeMute,
        #[cfg(windows)]
        "Insert" => Key::Insert,
        #[cfg(windows)]
        "PrintScreen" => Key::PrintScr,
        #[cfg(windows)]
        "Pause" => Key::Pause,
        #[cfg(windows)]
        "NumLock" => Key::Numlock,
        #[cfg(windows)]
        "ScrollLock" => Key::Scroll,
        #[cfg(windows)]
        "MediaStop" => Key::MediaStop,
        #[cfg(windows)]
        "ContextMenu" => Key::Apps,
        #[cfg(target_os = "macos")]
        "BrightnessUp" => Key::BrightnessUp,
        #[cfg(target_os = "macos")]
        "BrightnessDown" => Key::BrightnessDown,
        #[cfg(target_os = "macos")]
        "MissionControl" => Key::MissionControl,
        #[cfg(target_os = "macos")]
        "Launchpad" => Key::Launchpad,
        _ => return None,
    })
}

fn function_key(n: u8) -> Option<Key> {
    Some(match n {
        1 => Key::F1,
        2 => Key::F2,
        3 => Key::F3,
        4 => Key::F4,
        5 => Key::F5,
        6 => Key::F6,
        7 => Key::F7,
        8 => Key::F8,
        9 => Key::F9,
        10 => Key::F10,
        11 => Key::F11,
        12 => Key::F12,
        13 => Key::F13,
        14 => Key::F14,
        15 => Key::F15,
        16 => Key::F16,
        17 => Key::F17,
        18 => Key::F18,
        19 => Key::F19,
        20 => Key::F20,
        #[cfg(windows)]
        21 => Key::F21,
        #[cfg(windows)]
        22 => Key::F22,
        #[cfg(windows)]
        23 => Key::F23,
        #[cfg(windows)]
        24 => Key::F24,
        _ => return None,
    })
}

fn numpad_digit(n: u8) -> Option<Key> {
    Some(match n {
        0 => Key::Numpad0,
        1 => Key::Numpad1,
        2 => Key::Numpad2,
        3 => Key::Numpad3,
        4 => Key::Numpad4,
        5 => Key::Numpad5,
        6 => Key::Numpad6,
        7 => Key::Numpad7,
        8 => Key::Numpad8,
        9 => Key::Numpad9,
        _ => return None,
    })
}

pub fn modifier(modifier: Modifier) -> Key {
    match modifier {
        Modifier::Primary if cfg!(target_os = "macos") => Key::Meta,
        Modifier::Primary | Modifier::Ctrl => Key::Control,
        Modifier::Alt => Key::Alt,
        Modifier::Shift => Key::Shift,
        Modifier::Meta => Key::Meta,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn characters_and_names() {
        assert_eq!(key("a"), Some(Key::Unicode('a')));
        assert_eq!(key("A"), Some(Key::Unicode('a')));
        assert_eq!(key("/"), Some(Key::Unicode('/')));
        assert_eq!(key(" "), Some(Key::Space));
        assert_eq!(key("Enter"), Some(Key::Return));
        assert_eq!(key("F12"), Some(Key::F12));
        assert_eq!(key("Numpad7"), Some(Key::Numpad7));
        assert_eq!(key("F99"), None);
        assert_eq!(key("Nonsense"), None);
    }

    #[test]
    fn primary_follows_the_system() {
        let expected = if cfg!(target_os = "macos") {
            Key::Meta
        } else {
            Key::Control
        };
        assert_eq!(modifier(Modifier::Primary), expected);
    }
}
