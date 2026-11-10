/* LiveState: a fixed, versioned record of which controls are pressed, read
 * over SWD by the desktop app while the core runs (ADR 0008). The record sits
 * at the start of RAM (0x20000000, linker section .live_state); this header
 * only defines its layout and the code that writes it, so it stays portable.
 *
 * The reader polls without halting the core, so every update runs under a
 * sequence lock: seq++ (odd) -> fields -> seq++ (even), all through volatile
 * accesses. The reader reads seq, the record, then seq again, and retries if
 * the two differ or are odd. Cortex-M0+ is in-order, so volatile is enough.
 *
 * The layout is a contract with the desktop app: change it only together with
 * LIVE_STATE_VERSION. Little-endian, natural alignment, no packing. */
#ifndef LIVE_STATE_H
#define LIVE_STATE_H

#include <stddef.h>
#include <stdint.h>

#include "presets.h"

#define LIVE_STATE_MAGIC   0x4556494Cu /* bytes 'L' 'I' 'V' 'E' in memory order */
#define LIVE_STATE_VERSION 1u
#define LIVE_STATE_SIZE    32u

#define LIVE_STATE_ANALOG_SLOTS  8u
#define LIVE_STATE_ENCODER_SLOTS 4u
#define LIVE_STATE_ANALOG_NONE   0xFFu /* analog slot with nothing wired */

/* flags bits */
#define LIVE_STATE_FLAG_ANALOG  0x01u /* analog[] holds real values (Phase 5) */
#define LIVE_STATE_FLAG_ENCODER 0x02u /* encoder[] holds real counts (Phase 6) */

typedef struct {
    uint32_t magic;   /* LIVE_STATE_MAGIC once initialised; written last at boot */
    uint8_t version;  /* LIVE_STATE_VERSION */
    uint8_t preset;   /* MODULE_PRESET, 1-6 */
    uint16_t seq;     /* sequence lock: odd while writing, even when stable */
    uint16_t pressed; /* bit n: control ID n pressed (debounced); keys and encoder pushes */
    uint8_t flags;    /* LIVE_STATE_FLAG_* */
    uint8_t reserved0;
    uint8_t analog[LIVE_STATE_ANALOG_SLOTS];   /* i-th pot/fader in control-ID order, 0-127 */
    int16_t encoder[LIVE_STATE_ENCODER_SLOTS]; /* i-th encoder in control-ID order, detents,
                                                  clockwise positive, wraps */
    uint32_t reserved1;
} LiveState;

_Static_assert(offsetof(LiveState, magic) == 0, "LiveState.magic offset");
_Static_assert(offsetof(LiveState, version) == 4, "LiveState.version offset");
_Static_assert(offsetof(LiveState, preset) == 5, "LiveState.preset offset");
_Static_assert(offsetof(LiveState, seq) == 6, "LiveState.seq offset");
_Static_assert(offsetof(LiveState, pressed) == 8, "LiveState.pressed offset");
_Static_assert(offsetof(LiveState, flags) == 10, "LiveState.flags offset");
_Static_assert(offsetof(LiveState, reserved0) == 11, "LiveState.reserved0 offset");
_Static_assert(offsetof(LiveState, analog) == 12, "LiveState.analog offset");
_Static_assert(offsetof(LiveState, encoder) == 20, "LiveState.encoder offset");
_Static_assert(offsetof(LiveState, reserved1) == 28, "LiveState.reserved1 offset");
_Static_assert(sizeof(LiveState) == LIVE_STATE_SIZE, "LiveState must be 32 bytes");
_Static_assert(PRESET_MAX_ANALOG <= LIVE_STATE_ANALOG_SLOTS, "more pots/faders than slots");
_Static_assert(PRESET_MAX_ENCODERS <= LIVE_STATE_ENCODER_SLOTS, "more encoders than slots");

/* Every field set, magic last: nothing pressed, analog not wired, encoders 0,
 * flags 0, seq even. The record is NOLOAD RAM, so this runs at every boot. */
void LiveState_Init(volatile LiveState *live, uint8_t preset);

/* Publishes a new pressed bitmap under the sequence lock. Does nothing when
 * it equals the one already published, so seq moves only on a change. */
void LiveState_SetPressed(volatile LiveState *live, uint16_t pressed);

/* Publishes the pots' and faders' 7-bit values (count of them, in control-ID
 * order) into analog[] and sets LIVE_STATE_FLAG_ANALOG, under the sequence
 * lock. Does nothing when they equal what is already published. */
void LiveState_SetAnalog(volatile LiveState *live, const uint8_t *values, uint8_t count);

/* Publishes the encoders' running detent counts (count of them, in
 * control-ID order) into encoder[] and sets LIVE_STATE_FLAG_ENCODER, under
 * the sequence lock. Does nothing when they equal what is already published. */
void LiveState_SetEncoders(volatile LiveState *live, const int16_t *totals, uint8_t count);

/* Matrix cells (bit PRESET_CELL(r, c), 1 = pressed) -> control-ID bitmap
 * (bit n = control ID n), through the preset's cell table. Keys and pushes
 * both set their control ID's bit; unused cells set nothing. */
uint16_t LiveState_PressedFromCells(const PresetDescriptor *preset, uint16_t cells);

#endif /* LIVE_STATE_H */
