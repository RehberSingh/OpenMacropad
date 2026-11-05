/* MIDI mapping constants (plan §11). */
#ifndef MIDI_CONFIG_H
#define MIDI_CONFIG_H

#define MIDI_BASE_NOTE     36u  /* note number for control_id 0 (KEY, ENC_PUSH) */
#define MIDI_NOTE_VELOCITY 100u /* velocity of Note On for a press */
#define MIDI_ENC_CENTER    64u  /* relative CC, binary offset: 64 = no movement */
#define MIDI_ENC_MAX_STEP  63   /* largest delta one relative CC carries; bigger ones split */

#endif /* MIDI_CONFIG_H */
