//! Soft takeover for a pot or fader on a level (volume, mic, an app's
//! volume, brightness). The level can change elsewhere (the keyboard's keys,
//! the menu bar, the Mixer) while the control stays where it was, and setting
//! it straight to the control's position would make it jump. Pure state: the
//! runner reads the level when asked to and does what `step` says.

use std::time::{Duration, Instant};

use super::config::Takeover;

/// Closer than this, the control and the level count as the same
pub const CLOSE: f32 = 0.02;
/// Reports this close together are one movement: the level is trusted to be
/// the last one set, not read again (DDC/CI brightness reads are slow)
const MOVING: Duration = Duration::from_millis(750);

#[derive(Default)]
pub struct Follower {
    /// In step: the level follows the control
    engaged: bool,
    /// Where the control was last, 0–1
    pos: Option<f32>,
    /// The level as last set or read, 0–1
    known: Option<f32>,
    last_move: Option<Instant>,
}

#[derive(Debug, PartialEq)]
pub enum Outcome {
    Set(f32),
    /// Out of step: the level stays where it is, the control is at `pos`
    Wait { level: f32, pos: f32 },
}

impl Follower {
    /// Whether the runner should read the level before `step`: not in the
    /// middle of a movement, when the last level is still known
    pub fn needs_read(&self, now: Instant) -> bool {
        self.known.is_none() || !self.last_move.is_some_and(|t| now.duration_since(t) < MOVING)
    }

    /// The control moved to `pos`; `read` is the level read now, if it was
    pub fn step(&mut self, mode: Takeover, pos: f32, read: Option<f32>, now: Instant) -> Outcome {
        // Changed elsewhere since: out of step until it catches up again
        if let (Some(read), Some(known)) = (read, self.known) {
            if (read - known).abs() > CLOSE {
                self.engaged = false;
            }
        }
        let current = read.or(self.known);
        let prev = self.pos.replace(pos);
        self.last_move = Some(now);
        let outcome = match (mode, current) {
            // Nothing to compare with: it can only follow
            (Takeover::Jump, _) | (_, None) => Outcome::Set(pos),
            _ if self.engaged => Outcome::Set(pos),
            (Takeover::Pickup, Some(level)) => {
                // Reached it, or passed it since the last report
                let crossed = prev.is_some_and(|prev| (prev - level) * (pos - level) <= 0.0);
                if (pos - level).abs() <= CLOSE || crossed {
                    Outcome::Set(pos)
                } else {
                    Outcome::Wait { level, pos }
                }
            }
            (Takeover::Scale, Some(level)) => match prev {
                None => Outcome::Wait { level, pos },
                Some(prev) => {
                    // The rest of the way to the end it moves toward, in proportion,
                    // so the two meet at that end at the latest
                    let next = if pos > prev {
                        level + (pos - prev) * (1.0 - level) / (1.0 - prev).max(f32::EPSILON)
                    } else {
                        level - (prev - pos) * level / prev.max(f32::EPSILON)
                    };
                    Outcome::Set(next.clamp(0.0, 1.0))
                }
            },
        };
        if let Outcome::Set(level) = outcome {
            self.known = Some(level);
            if (level - pos).abs() <= CLOSE {
                self.engaged = true;
            }
        } else {
            self.known = current;
        }
        outcome
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(ms: u64) -> Instant {
        static START: std::sync::OnceLock<Instant> = std::sync::OnceLock::new();
        *START.get_or_init(Instant::now) + Duration::from_millis(ms)
    }

    fn set(outcome: Outcome) -> f32 {
        match outcome {
            Outcome::Set(level) => (level * 100.0).round() / 100.0,
            Outcome::Wait { .. } => panic!("waited: {outcome:?}"),
        }
    }

    #[test]
    fn pickup_waits_until_the_control_reaches_the_level() {
        // Volume put down to 20% on the keyboard; the fader is still at the top
        let mut f = Follower::default();
        assert_eq!(f.step(Takeover::Pickup, 1.0, Some(0.2), at(0)), Outcome::Wait { level: 0.2, pos: 1.0 });
        assert_eq!(f.step(Takeover::Pickup, 0.5, None, at(20)), Outcome::Wait { level: 0.2, pos: 0.5 });
        // Passing the level (even between two reports) picks it up
        assert_eq!(set(f.step(Takeover::Pickup, 0.15, None, at(40))), 0.15);
        assert_eq!(set(f.step(Takeover::Pickup, 0.6, None, at(60))), 0.6);
    }

    #[test]
    fn pickup_follows_at_once_when_already_there() {
        let mut f = Follower::default();
        assert_eq!(set(f.step(Takeover::Pickup, 0.51, Some(0.5), at(0))), 0.51);
    }

    #[test]
    fn a_change_made_elsewhere_lets_go_again() {
        let mut f = Follower::default();
        assert_eq!(set(f.step(Takeover::Pickup, 0.8, Some(0.8), at(0))), 0.8);
        assert!(!f.needs_read(at(100)), "in the middle of a movement, the level is not read");
        // A second later the keyboard put it at 30%
        assert!(f.needs_read(at(2000)));
        assert_eq!(f.step(Takeover::Pickup, 0.82, Some(0.3), at(2000)), Outcome::Wait { level: 0.3, pos: 0.82 });
        assert_eq!(f.step(Takeover::Pickup, 0.6, None, at(2050)), Outcome::Wait { level: 0.3, pos: 0.6 });
        assert_eq!(set(f.step(Takeover::Pickup, 0.3, None, at(2100))), 0.3);
    }

    #[test]
    fn its_own_level_read_back_does_not_let_go() {
        let mut f = Follower::default();
        f.step(Takeover::Pickup, 0.5, Some(0.5), at(0));
        assert_eq!(set(f.step(Takeover::Pickup, 0.7, Some(0.505), at(3000))), 0.7);
    }

    #[test]
    fn scale_moves_in_proportion_until_they_meet() {
        let mut f = Follower::default();
        // The first report only says where the control is
        assert_eq!(f.step(Takeover::Scale, 1.0, Some(0.2), at(0)), Outcome::Wait { level: 0.2, pos: 1.0 });
        // Halfway down the travel left takes the level halfway down too
        assert_eq!(set(f.step(Takeover::Scale, 0.5, None, at(20))), 0.1);
        assert_eq!(set(f.step(Takeover::Scale, 0.0, None, at(40))), 0.0);
        // They met at the bottom: from here it follows
        assert_eq!(set(f.step(Takeover::Scale, 0.4, None, at(60))), 0.4);
    }

    #[test]
    fn jump_and_an_unknown_level_follow_at_once() {
        let mut f = Follower::default();
        assert_eq!(set(f.step(Takeover::Jump, 1.0, Some(0.2), at(0))), 1.0);
        let mut f = Follower::default();
        assert_eq!(set(f.step(Takeover::Pickup, 0.9, None, at(0))), 0.9);
    }
}
