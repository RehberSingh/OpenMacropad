/* Report -> MIDI translator (plan §11). The hub knows nothing about module
 * layouts: every decision comes from the report's own (id, type, value).
 *   KEY, ENC_PUSH  Note On (velocity MIDI_NOTE_VELOCITY) / Note Off, note = BASE + id
 *   POT, FADER     Control Change, absolute, controller = id
 *   ENC            Control Change, relative binary offset (64 + delta), controller = id;
 *                  deltas beyond +-63 are split into several messages
 *   other          nothing; flagged the first time each type code is seen
 * MIDI channel = module address - 1. */
#ifndef MIDI_XLATE_H
#define MIDI_XLATE_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "protocol.h"

#define MIDI_STATUS_NOTE_OFF 0x80u
#define MIDI_STATUS_NOTE_ON  0x90u
#define MIDI_STATUS_CC       0xB0u

/* A |delta| of 127 needs three relative CCs (63 + 63 + 1). */
#define MIDI_XLATE_MAX_MESSAGES 3u

typedef struct {
    uint8_t status; /* message type | channel */
    uint8_t data1;
    uint8_t data2;
} MidiMessage;

typedef struct {
    uint8_t unknown_seen[256u / 8u]; /* one bit per control_type code */
} MidiXlate;

void MidiXlate_Init(MidiXlate *xlate);

/* Translates one report from module addr. Returns the number of messages
 * written to out (0..MIDI_XLATE_MAX_MESSAGES). *first_unknown (may be NULL) is
 * set when the report has an unknown type not seen before, so the caller can
 * log it once. */
size_t MidiXlate_Report(MidiXlate *xlate, uint8_t addr, const ProtoReport *report,
                        MidiMessage out[MIDI_XLATE_MAX_MESSAGES], bool *first_unknown);

#endif /* MIDI_XLATE_H */
