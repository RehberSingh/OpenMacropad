#include "presets.h"

/* ---- Counts per preset (plan §4.2). Macros, so §7.3 can check them at compile time. ---- */

#define KEYS16_KEYS     16u
#define KEYS16_ANALOG   0u
#define KEYS16_ENCODERS 0u

#define KEYS12_ENC4_KEYS     12u
#define KEYS12_ENC4_ANALOG   0u
#define KEYS12_ENC4_ENCODERS 4u

#define KEYS12_POT4_KEYS     12u
#define KEYS12_POT4_ANALOG   4u
#define KEYS12_POT4_ENCODERS 0u

#define KEYS8_FADER1_ENC4_KEYS     8u
#define KEYS8_FADER1_ENC4_ANALOG   1u
#define KEYS8_FADER1_ENC4_ENCODERS 4u

#define ENC4_FADER3_KEYS     0u
#define ENC4_FADER3_ANALOG   3u
#define ENC4_FADER3_ENCODERS 4u

#define KEYS8_POT4_ENC4_KEYS     8u
#define KEYS8_POT4_ENC4_ANALOG   4u
#define KEYS8_POT4_ENC4_ENCODERS 4u

#define PRESET_CHECKS(P)                                                                           \
    _Static_assert(P##_KEYS + P##_ANALOG + P##_ENCODERS <= PROTO_MAX_CONTROL_IDS,                  \
                   #P ": more than 16 control IDs");                                               \
    _Static_assert(PRESET_REPORT_SLOTS(P##_KEYS, P##_ANALOG, P##_ENCODERS) <= PROTO_MAX_REPORTS,   \
                   #P ": more report slots than MAX_REPORTS");                                     \
    _Static_assert(P##_ANALOG <= PRESET_MAX_ANALOG && P##_ANALOG <= BOARD_ADC_CHANNEL_COUNT,       \
                   #P ": more pots/faders than the ADC buffer");                                   \
    _Static_assert(P##_ENCODERS <= PRESET_MAX_ENCODERS, #P ": more encoders than the board has")

PRESET_CHECKS(KEYS16);
PRESET_CHECKS(KEYS12_ENC4);
PRESET_CHECKS(KEYS12_POT4);
PRESET_CHECKS(KEYS8_FADER1_ENC4);
PRESET_CHECKS(ENC4_FADER3);
PRESET_CHECKS(KEYS8_POT4_ENC4);

/* ---- Cell-table shorthands (ADR 0006 §3) ---- */

#define KEY(id)  {(id), PROTO_TYPE_KEY}
#define PUSH(id) {(id), PROTO_TYPE_ENC_PUSH}

/* Electrical column c holds four keys, Row1..Row4 = first..first+3. */
#define KEY_COLUMN(c, first)                                                                       \
    [PRESET_CELL(1, c)] = KEY((first) + 0u), [PRESET_CELL(2, c)] = KEY((first) + 1u),              \
                    [PRESET_CELL(3, c)] = KEY((first) + 2u),                                       \
                    [PRESET_CELL(4, c)] = KEY((first) + 3u)

/* Column 1 holds the encoder pushes Enc1..Enc4 = first..first+3. */
#define PUSH_COLUMN(first)                                                                         \
    [PRESET_CELL(1, 1)] = PUSH((first) + 0u), [PRESET_CELL(2, 1)] = PUSH((first) + 1u),            \
                    [PRESET_CELL(3, 1)] = PUSH((first) + 2u),                                      \
                    [PRESET_CELL(4, 1)] = PUSH((first) + 3u)

#define ENCODERS(first)                                                                            \
    {{BOARD_ENC1, (first) + 0u},                                                                   \
     {BOARD_ENC2, (first) + 1u},                                                                   \
     {BOARD_ENC3, (first) + 2u},                                                                   \
     {BOARD_ENC4, (first) + 3u}}

#define POTS(first)                                                                                \
    {                                                                                              \
        {BOARD_POT1, (first) + 0u, PROTO_TYPE_POT, 0u, PRESET_TAPER_LINEAR},                       \
            {BOARD_POT2, (first) + 1u, PROTO_TYPE_POT, 0u, PRESET_TAPER_LINEAR},                   \
            {BOARD_POT3, (first) + 2u, PROTO_TYPE_POT, 0u, PRESET_TAPER_LINEAR},                   \
        {                                                                                          \
            BOARD_POT4, (first) + 3u, PROTO_TYPE_POT, 0u, PRESET_TAPER_LINEAR                      \
        }                                                                                          \
    }

/* ---- Presets ---- */

/* 1: keys in every row. */
const PresetDescriptor g_preset_keys16 = {
    .number = 1u,
    .name = "keys16",
    .rows = {ROW_KEYS, ROW_KEYS, ROW_KEYS, ROW_KEYS},
    .key_count = KEYS16_KEYS,
    .analog_count = KEYS16_ANALOG,
    .encoder_count = KEYS16_ENCODERS,
    .cells = {KEY_COLUMN(1, 0u), KEY_COLUMN(2, 4u), KEY_COLUMN(3, 8u), KEY_COLUMN(4, 12u)},
};

/* 2: encoders on top, keys below. */
const PresetDescriptor g_preset_keys12_enc4 = {
    .number = 2u,
    .name = "keys12_enc4",
    .rows = {ROW_ENCODERS, ROW_KEYS, ROW_KEYS, ROW_KEYS},
    .key_count = KEYS12_ENC4_KEYS,
    .analog_count = KEYS12_ENC4_ANALOG,
    .encoder_count = KEYS12_ENC4_ENCODERS,
    .cells = {PUSH_COLUMN(12u), KEY_COLUMN(2, 0u), KEY_COLUMN(3, 4u), KEY_COLUMN(4, 8u)},
    .encoders = ENCODERS(12u),
};

/* 3: keys in the top three rows, pots in the bottom row (ADR 0006 amendment). */
const PresetDescriptor g_preset_keys12_pot4 = {
    .number = 3u,
    .name = "keys12_pot4",
    .rows = {ROW_KEYS, ROW_KEYS, ROW_KEYS, ROW_POTS},
    .key_count = KEYS12_POT4_KEYS,
    .analog_count = KEYS12_POT4_ANALOG,
    .encoder_count = KEYS12_POT4_ENCODERS,
    .cells = {KEY_COLUMN(1, 0u), KEY_COLUMN(2, 4u), KEY_COLUMN(3, 8u)},
    .analog = POTS(12u),
};

/* 4: encoders on top, two key rows, Fader3 in the bottom row. */
const PresetDescriptor g_preset_keys8_fader1_enc4 = {
    .number = 4u,
    .name = "keys8_fader1_enc4",
    .rows = {ROW_ENCODERS, ROW_KEYS, ROW_KEYS, ROW_FADER},
    .key_count = KEYS8_FADER1_ENC4_KEYS,
    .analog_count = KEYS8_FADER1_ENC4_ANALOG,
    .encoder_count = KEYS8_FADER1_ENC4_ENCODERS,
    .cells = {PUSH_COLUMN(9u), KEY_COLUMN(2, 0u), KEY_COLUMN(3, 4u)},
    .analog = {{BOARD_FADER3, 8u, PROTO_TYPE_FADER, 1u, PRESET_TAPER_AUDIO}},
    .encoders = ENCODERS(9u),
};

/* 5: encoders on top, Fader1..Fader3 in rows 2-4. */
const PresetDescriptor g_preset_enc4_fader3 = {
    .number = 5u,
    .name = "enc4_fader3",
    .rows = {ROW_ENCODERS, ROW_FADER, ROW_FADER, ROW_FADER},
    .key_count = ENC4_FADER3_KEYS,
    .analog_count = ENC4_FADER3_ANALOG,
    .encoder_count = ENC4_FADER3_ENCODERS,
    .cells = {PUSH_COLUMN(3u)},
    .analog = {{BOARD_FADER1, 0u, PROTO_TYPE_FADER, 1u, PRESET_TAPER_AUDIO},
               {BOARD_FADER2, 1u, PROTO_TYPE_FADER, 1u, PRESET_TAPER_AUDIO},
               {BOARD_FADER3, 2u, PROTO_TYPE_FADER, 1u, PRESET_TAPER_AUDIO}},
    .encoders = ENCODERS(3u),
};

/* 6: encoders on top, two key rows, pots in the bottom row. */
const PresetDescriptor g_preset_keys8_pot4_enc4 = {
    .number = 6u,
    .name = "keys8_pot4_enc4",
    .rows = {ROW_ENCODERS, ROW_KEYS, ROW_KEYS, ROW_POTS},
    .key_count = KEYS8_POT4_ENC4_KEYS,
    .analog_count = KEYS8_POT4_ENC4_ANALOG,
    .encoder_count = KEYS8_POT4_ENC4_ENCODERS,
    .cells = {PUSH_COLUMN(12u), KEY_COLUMN(2, 0u), KEY_COLUMN(3, 4u)},
    .analog = POTS(8u),
    .encoders = ENCODERS(12u),
};

const PresetDescriptor *const g_all_presets[PRESET_COUNT] = {
    &g_preset_keys16,      &g_preset_keys12_enc4,
    &g_preset_keys12_pot4, &g_preset_keys8_fader1_enc4,
    &g_preset_enc4_fader3, &g_preset_keys8_pot4_enc4,
};
