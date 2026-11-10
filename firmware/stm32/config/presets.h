/* Module presets (plan §4.2, ADR 0006). One descriptor per preset, as portable
 * data. The firmware uses only the preset it was built for (active_preset.h);
 * the host tests check all of them.
 *
 * Control IDs follow physical position: keys first, then pots/faders, then
 * encoders, each read top-to-bottom and left-to-right. Each preset also lists
 * its four physical row types; a host test derives the cell table and IDs from
 * those rows and checks they match the hand-written tables below. */
#ifndef PRESETS_H
#define PRESETS_H

#include <stdint.h>

#include "board_pins.h"
#include "protocol.h"

#define PRESET_COUNT        6u
#define PRESET_ROW_COUNT    4u  /* physical rows, top to bottom */
#define PRESET_CELL_COUNT   16u /* 4 x 4 electrical matrix */
#define PRESET_MAX_ANALOG   4u  /* most pots/faders on one preset */
#define PRESET_MAX_ENCODERS BOARD_ENCODER_COUNT

/* Matrix cell index for electrical row r and column c (both 1-4). This is also
 * the bit number in the matrix driver's raw cell bitmap. */
#define PRESET_CELL(r, c) ((((r) - 1) * 4) + ((c) - 1))

/* What one physical row holds (ADR 0006 row options). */
typedef enum {
    ROW_KEYS = 0, /* four key switches (any row) */
    ROW_ENCODERS, /* four encoders with pushes (top row only) */
    ROW_FADER,    /* one fader (rows 2-4) */
    ROW_POTS      /* four pots (bottom row only) */
} PresetRowType;

typedef struct {
    uint8_t control_id;
    uint8_t control_type; /* PROTO_TYPE_KEY, PROTO_TYPE_ENC_PUSH, or PROTO_TYPE_NONE = unused */
} PresetCell;

#define PRESET_TAPER_LINEAR 0u /* PresetAnalog.taper: resistance follows travel */
#define PRESET_TAPER_AUDIO  1u /* logarithmic, 15% resistance at mid-travel */

typedef struct {
    uint8_t source; /* BoardAnalogId */
    uint8_t control_id;
    uint8_t control_type; /* PROTO_TYPE_POT or PROTO_TYPE_FADER */
    uint8_t invert;       /* 1: reverse the travel. Every fader is reversed (O11). */
    uint8_t taper;        /* PRESET_TAPER_*. The faders (RS6011DP6003) are audio taper. */
} PresetAnalog;

typedef struct {
    uint8_t encoder; /* BoardEncoderId */
    uint8_t control_id;
} PresetEncoder;

typedef struct {
    uint8_t number;                 /* MODULE_PRESET, 1-6 */
    const char *name;               /* CMake preset name */
    uint8_t rows[PRESET_ROW_COUNT]; /* PresetRowType, top to bottom */
    uint8_t key_count;
    uint8_t analog_count;
    uint8_t encoder_count;
    PresetCell cells[PRESET_CELL_COUNT]; /* indexed by PRESET_CELL(r, c) */
    PresetAnalog analog[PRESET_MAX_ANALOG];
    PresetEncoder encoders[PRESET_MAX_ENCODERS];
} PresetDescriptor;

extern const PresetDescriptor g_preset_keys16;
extern const PresetDescriptor g_preset_keys12_enc4;
extern const PresetDescriptor g_preset_keys12_pot4;
extern const PresetDescriptor g_preset_keys8_fader1_enc4;
extern const PresetDescriptor g_preset_enc4_fader3;
extern const PresetDescriptor g_preset_keys8_pot4_enc4;

/* All presets in number order, for host tests and future tools. */
extern const PresetDescriptor *const g_all_presets[PRESET_COUNT];

/* Distinct (control_id, control_type) pairs: the most reports one reply can carry. */
#define PRESET_REPORT_SLOTS(keys, analog, encoders) ((keys) + (analog) + 2u * (encoders))

#endif /* PRESETS_H */
