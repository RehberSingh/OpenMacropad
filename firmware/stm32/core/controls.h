/* Controls dispatcher (plan §8.4, §8.5, §9.2). Builds a reply's report list
 * from RAM through the preset descriptor; it never touches hardware.
 *   keys, pushes   matrix cells -> cell table -> KEY / ENC_PUSH, debounced, sticky press
 *   pots, faders   analog hook (Phase 5): reported when the 7-bit value differs from the
 *                  last value sent (the first poll after boot reports every one)
 *   encoders       encoder hooks (Phase 6): pending detents, at most +-127 per reply,
 *                  the remainder stays for the next poll
 * A built reply changes nothing until Controls_Ack, which the link calls only
 * once the reply was sent, so a reply that never went out loses nothing. */
#ifndef CONTROLS_H
#define CONTROLS_H

#include <stddef.h>
#include <stdint.h>

#include "debounce.h"
#include "presets.h"
#include "protocol.h"
#include "slave_link.h"

/* Input hooks for the analog and encoder drivers. A NULL hook means that kind
 * of control is not wired yet and is never reported. index is the position in
 * the preset's analog[] or encoders[] list. */
typedef struct {
    /* Latest 7-bit value (0-127) of analog entry index. */
    uint8_t (*analog_value)(void *ctx, uint8_t index);
    /* Detents moved on encoder index and not yet consumed. Clockwise is positive. */
    int32_t (*encoder_pending)(void *ctx, uint8_t index);
    /* A sent reply carried `detents` of encoder index: remove them from its count. */
    void (*encoder_consume)(void *ctx, uint8_t index, int32_t detents);
    void *ctx;
} ControlsInputs;

typedef struct {
    const PresetDescriptor *preset;
    ControlsInputs inputs;
    Debounce keys;
    uint16_t cell_mask;                         /* matrix cells the preset uses */
    uint8_t analog_reported[PRESET_MAX_ANALOG]; /* last value sent, or never sent */
    /* The last built reply, committed by Controls_Ack. */
    uint16_t built_cells;
    uint8_t built_analog_mask; /* bit i: analog entry i was in the reply */
    uint8_t built_analog_value[PRESET_MAX_ANALOG];
    int8_t built_detents[PRESET_MAX_ENCODERS];
} Controls;

void Controls_Init(Controls *controls, const PresetDescriptor *preset, const ControlsInputs *inputs,
                   uint8_t debounce_samples);

/* One 1 ms matrix sample: raw cell bitmap, bit PRESET_CELL(r, c), 1 = pressed.
 * Cells the preset does not use are ignored. */
void Controls_SampleKeys(Controls *controls, uint16_t raw_cells);

/* Writes the changed controls (unsorted, at most max_reports) and returns the
 * count. Anything that does not fit stays due for the next reply. */
size_t Controls_Fill(Controls *controls, ProtoReport *reports, size_t max_reports);

/* The reply from the last Controls_Fill was sent: commit it. */
void Controls_Ack(Controls *controls);

/* Fill and Ack as a SlaveLink report source. */
SlaveLinkReportSource Controls_ReportSource(Controls *controls);

#endif /* CONTROLS_H */
