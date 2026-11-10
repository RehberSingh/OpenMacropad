/* Preset descriptors and cell tables (plan §4.2, §7.3, §12.1; ADR 0006).
 * Three independent checks per preset:
 *   1. the descriptor matches a hand copy of the ADR 0006 tables,
 *   2. the descriptor matches what the ID rule derives from its four row types,
 *   3. general invariants (contiguous IDs, report slots, Col1 usage). */
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#include "presets.h"
#include "unity.h"

/* ---- 1. Hand copy of ADR 0006 §3 and §4 ----
 * Cell columns list Row1..Row4: Kn = KEY n, Pn = ENC_PUSH n, - = unused.
 * Analog and encoder entries are "<source><n>=<id>". */
typedef struct {
    const char *name;
    const char *cols[4];
    const char *analog;
    const char *encoders;
    unsigned report_slots;
} AdrPreset;

static const AdrPreset adr[PRESET_COUNT] = {
    {"keys16", {"K0 K1 K2 K3", "K4 K5 K6 K7", "K8 K9 K10 K11", "K12 K13 K14 K15"}, "", "", 16u},
    {"keys12_enc4",
     {"P12 P13 P14 P15", "K0 K1 K2 K3", "K4 K5 K6 K7", "K8 K9 K10 K11"},
     "",
     "E1=12 E2=13 E3=14 E4=15",
     20u},
    {"keys12_pot4",
     {"K0 K1 K2 K3", "K4 K5 K6 K7", "K8 K9 K10 K11", "- - - -"},
     "P1=12 P2=13 P3=14 P4=15",
     "",
     16u},
    {"keys8_fader1_enc4",
     {"P9 P10 P11 P12", "K0 K1 K2 K3", "K4 K5 K6 K7", "- - - -"},
     "F3=8",
     "E1=9 E2=10 E3=11 E4=12",
     17u},
    {"enc4_fader3",
     {"P3 P4 P5 P6", "- - - -", "- - - -", "- - - -"},
     "F1=0 F2=1 F3=2",
     "E1=3 E2=4 E3=5 E4=6",
     11u},
    {"keys8_pot4_enc4",
     {"P12 P13 P14 P15", "K0 K1 K2 K3", "K4 K5 K6 K7", "- - - -"},
     "P1=8 P2=9 P3=10 P4=11",
     "E1=12 E2=13 E3=14 E4=15",
     20u},
};

/* Splits text at spaces; returns the number of tokens (max 4). */
static unsigned split(const char *text, char tokens[4][8])
{
    unsigned count = 0;
    while (*text != '\0' && count < 4u) {
        while (*text == ' ') {
            text++;
        }
        size_t len = 0;
        while (text[len] != '\0' && text[len] != ' ' && len < 7u) {
            len++;
        }
        if (len == 0u) {
            break;
        }
        memcpy(tokens[count], text, len);
        tokens[count][len] = '\0';
        count++;
        text += len;
    }
    return count;
}

static unsigned number_after(const char *text)
{
    return (unsigned)strtoul(text, NULL, 10);
}

/* ---- 2. The ID rule, applied to the four physical row types ---- */
typedef struct {
    PresetCell cells[PRESET_CELL_COUNT];
    PresetAnalog analog[PRESET_MAX_ANALOG];
    PresetEncoder encoders[PRESET_MAX_ENCODERS];
    unsigned keys, analog_count, encoder_count;
} Derived;

static void derive(const uint8_t rows[PRESET_ROW_COUNT], Derived *d)
{
    memset(d, 0, sizeof(*d));

    /* Keys first: physical rows top to bottom, each left to right. Physical row i
     * (0-based) is electrical column i + 1; left to right is electrical Row1..Row4. */
    for (unsigned row = 0; row < PRESET_ROW_COUNT; row++) {
        if (rows[row] == ROW_KEYS) {
            for (unsigned r = 1; r <= 4u; r++) {
                d->cells[PRESET_CELL(r, row + 1u)] =
                    (PresetCell){(uint8_t)d->keys++, PROTO_TYPE_KEY};
            }
        }
    }

    /* Then pots and faders, in the same physical order. */
    unsigned next_id = d->keys;
    for (unsigned row = 0; row < PRESET_ROW_COUNT; row++) {
        if (rows[row] == ROW_FADER) {
            /* Physical rows 2, 3, 4 hold Fader1, Fader2, Fader3. */
            d->analog[d->analog_count++] =
                (PresetAnalog){.source = (uint8_t)(BOARD_FADER1 + row - 1u),
                               .control_id = (uint8_t)next_id++,
                               .control_type = PROTO_TYPE_FADER};
        } else if (rows[row] == ROW_POTS) {
            for (unsigned p = 0; p < 4u; p++) {
                d->analog[d->analog_count++] = (PresetAnalog){.source = (uint8_t)(BOARD_POT1 + p),
                                                              .control_id = (uint8_t)next_id++,
                                                              .control_type = PROTO_TYPE_POT};
            }
        }
    }

    /* Then encoders, left to right. Each push shares its encoder's ID and sits in
     * electrical column 1 on the encoder's row. */
    if (rows[0] == ROW_ENCODERS) {
        for (unsigned e = 0; e < BOARD_ENCODER_COUNT; e++) {
            d->encoders[d->encoder_count++] =
                (PresetEncoder){(uint8_t)(BOARD_ENC1 + e), (uint8_t)next_id};
            d->cells[PRESET_CELL(e + 1u, 1u)] = (PresetCell){(uint8_t)next_id, PROTO_TYPE_ENC_PUSH};
            next_id++;
        }
    }
}

void setUp(void)
{
}

void tearDown(void)
{
}

static void test_numbers_and_names(void)
{
    for (unsigned i = 0; i < PRESET_COUNT; i++) {
        TEST_ASSERT_EQUAL_UINT8(i + 1u, g_all_presets[i]->number);
        TEST_ASSERT_EQUAL_STRING(adr[i].name, g_all_presets[i]->name);
    }
}

static void test_rows_use_only_legal_positions(void)
{
    /* ADR 0006 row options: encoders only on top, pots only at the bottom,
     * faders only in rows 2-4. */
    for (unsigned i = 0; i < PRESET_COUNT; i++) {
        const uint8_t *rows = g_all_presets[i]->rows;
        for (unsigned row = 0; row < PRESET_ROW_COUNT; row++) {
            switch (rows[row]) {
                case ROW_KEYS:
                    break;
                case ROW_ENCODERS:
                    TEST_ASSERT_EQUAL_UINT(0u, row);
                    break;
                case ROW_FADER:
                    TEST_ASSERT_TRUE(row >= 1u);
                    break;
                case ROW_POTS:
                    TEST_ASSERT_EQUAL_UINT(3u, row);
                    break;
                default:
                    TEST_FAIL_MESSAGE("unknown row type");
            }
        }
    }
}

static void test_cell_tables_match_adr_0006(void)
{
    for (unsigned i = 0; i < PRESET_COUNT; i++) {
        const PresetDescriptor *p = g_all_presets[i];
        for (unsigned c = 1; c <= 4u; c++) {
            char tokens[4][8];
            TEST_ASSERT_EQUAL_UINT(4u, split(adr[i].cols[c - 1u], tokens));
            for (unsigned r = 1; r <= 4u; r++) {
                const PresetCell *cell = &p->cells[PRESET_CELL(r, c)];
                const char *t = tokens[r - 1u];
                if (t[0] == '-') {
                    TEST_ASSERT_EQUAL_UINT8_MESSAGE(PROTO_TYPE_NONE, cell->control_type, p->name);
                } else {
                    const uint8_t type = t[0] == 'K' ? PROTO_TYPE_KEY : PROTO_TYPE_ENC_PUSH;
                    TEST_ASSERT_EQUAL_UINT8_MESSAGE(type, cell->control_type, p->name);
                    TEST_ASSERT_EQUAL_UINT8_MESSAGE(number_after(t + 1), cell->control_id, p->name);
                }
            }
        }
    }
}

static void test_analog_and_encoder_ids_match_adr_0006(void)
{
    for (unsigned i = 0; i < PRESET_COUNT; i++) {
        const PresetDescriptor *p = g_all_presets[i];
        char tokens[4][8];

        const unsigned analog = split(adr[i].analog, tokens);
        TEST_ASSERT_EQUAL_UINT_MESSAGE(analog, p->analog_count, p->name);
        for (unsigned a = 0; a < analog; a++) {
            const bool fader = tokens[a][0] == 'F';
            const unsigned n = number_after(tokens[a] + 1);
            const unsigned id = number_after(strchr(tokens[a], '=') + 1);
            TEST_ASSERT_EQUAL_UINT8(fader ? BOARD_FADER1 + n - 1u : BOARD_POT1 + n - 1u,
                                    p->analog[a].source);
            TEST_ASSERT_EQUAL_UINT8(fader ? PROTO_TYPE_FADER : PROTO_TYPE_POT,
                                    p->analog[a].control_type);
            TEST_ASSERT_EQUAL_UINT8_MESSAGE(id, p->analog[a].control_id, p->name);
        }

        const unsigned encoders = split(adr[i].encoders, tokens);
        TEST_ASSERT_EQUAL_UINT_MESSAGE(encoders, p->encoder_count, p->name);
        for (unsigned e = 0; e < encoders; e++) {
            TEST_ASSERT_EQUAL_UINT8(BOARD_ENC1 + number_after(tokens[e] + 1) - 1u,
                                    p->encoders[e].encoder);
            TEST_ASSERT_EQUAL_UINT8_MESSAGE(number_after(strchr(tokens[e], '=') + 1),
                                            p->encoders[e].control_id, p->name);
        }
    }
}

static void test_tables_follow_the_id_rule_from_row_types(void)
{
    for (unsigned i = 0; i < PRESET_COUNT; i++) {
        const PresetDescriptor *p = g_all_presets[i];
        Derived d;
        derive(p->rows, &d);

        TEST_ASSERT_EQUAL_UINT_MESSAGE(d.keys, p->key_count, p->name);
        TEST_ASSERT_EQUAL_UINT_MESSAGE(d.analog_count, p->analog_count, p->name);
        TEST_ASSERT_EQUAL_UINT_MESSAGE(d.encoder_count, p->encoder_count, p->name);
        for (unsigned c = 0; c < PRESET_CELL_COUNT; c++) {
            TEST_ASSERT_EQUAL_UINT8_MESSAGE(d.cells[c].control_type, p->cells[c].control_type,
                                            p->name);
            TEST_ASSERT_EQUAL_UINT8_MESSAGE(d.cells[c].control_id, p->cells[c].control_id, p->name);
        }
        for (unsigned a = 0; a < d.analog_count; a++) {
            TEST_ASSERT_EQUAL_UINT8_MESSAGE(d.analog[a].source, p->analog[a].source, p->name);
            TEST_ASSERT_EQUAL_UINT8_MESSAGE(d.analog[a].control_id, p->analog[a].control_id,
                                            p->name);
            TEST_ASSERT_EQUAL_UINT8_MESSAGE(d.analog[a].control_type, p->analog[a].control_type,
                                            p->name);
        }
        for (unsigned e = 0; e < d.encoder_count; e++) {
            TEST_ASSERT_EQUAL_UINT8_MESSAGE(d.encoders[e].encoder, p->encoders[e].encoder, p->name);
            TEST_ASSERT_EQUAL_UINT8_MESSAGE(d.encoders[e].control_id, p->encoders[e].control_id,
                                            p->name);
        }
    }
}

static void test_ids_are_contiguous_and_unique_per_type(void)
{
    for (unsigned i = 0; i < PRESET_COUNT; i++) {
        const PresetDescriptor *p = g_all_presets[i];
        /* owner[id]: how many controls (keys, analog, encoders) claim the ID. */
        unsigned owner[PROTO_MAX_CONTROL_IDS] = {0};
        unsigned slots[PROTO_MAX_CONTROL_IDS][PROTO_TYPE_LAST + 1u] = {{0}};
        unsigned pushes = 0;

        for (unsigned c = 0; c < PRESET_CELL_COUNT; c++) {
            const PresetCell *cell = &p->cells[c];
            if (cell->control_type == PROTO_TYPE_NONE) {
                continue;
            }
            TEST_ASSERT_TRUE(cell->control_id < PROTO_MAX_CONTROL_IDS);
            slots[cell->control_id][cell->control_type]++;
            if (cell->control_type == PROTO_TYPE_KEY) {
                owner[cell->control_id]++;
            } else {
                pushes++;
            }
        }
        for (unsigned a = 0; a < p->analog_count; a++) {
            owner[p->analog[a].control_id]++;
            slots[p->analog[a].control_id][p->analog[a].control_type]++;
        }
        for (unsigned e = 0; e < p->encoder_count; e++) {
            owner[p->encoders[e].control_id]++;
            slots[p->encoders[e].control_id][PROTO_TYPE_ENC]++;
            /* The push for this encoder uses the same ID. */
            TEST_ASSERT_EQUAL_UINT(1u, slots[p->encoders[e].control_id][PROTO_TYPE_ENC_PUSH]);
        }
        TEST_ASSERT_EQUAL_UINT(p->encoder_count, pushes);

        const unsigned total = p->key_count + p->analog_count + p->encoder_count;
        unsigned report_slots = 0;
        for (unsigned id = 0; id < PROTO_MAX_CONTROL_IDS; id++) {
            TEST_ASSERT_EQUAL_UINT_MESSAGE(id < total ? 1u : 0u, owner[id], p->name);
            for (unsigned t = 0; t <= PROTO_TYPE_LAST; t++) {
                TEST_ASSERT_TRUE(slots[id][t] <= 1u);
                report_slots += slots[id][t];
            }
        }
        TEST_ASSERT_EQUAL_UINT_MESSAGE(adr[i].report_slots, report_slots, p->name);
        TEST_ASSERT_EQUAL_UINT(PRESET_REPORT_SLOTS(p->key_count, p->analog_count, p->encoder_count),
                               report_slots);
        TEST_ASSERT_TRUE(report_slots <= PROTO_MAX_REPORTS);
    }
}

static void test_col1_gives_pushes_only_in_encoder_presets(void)
{
    for (unsigned i = 0; i < PRESET_COUNT; i++) {
        const PresetDescriptor *p = g_all_presets[i];
        const bool encoders = p->rows[0] == ROW_ENCODERS;
        for (unsigned r = 1; r <= 4u; r++) {
            const uint8_t type = p->cells[PRESET_CELL(r, 1)].control_type;
            TEST_ASSERT_EQUAL_UINT8_MESSAGE(encoders ? PROTO_TYPE_ENC_PUSH : PROTO_TYPE_KEY, type,
                                            p->name);
            for (unsigned c = 2; c <= 4u; c++) {
                TEST_ASSERT_NOT_EQUAL(PROTO_TYPE_ENC_PUSH,
                                      p->cells[PRESET_CELL(r, c)].control_type);
            }
        }
    }
}

static void test_faders_are_inverted_audio_taper_and_pots_are_not(void)
{
    /* Every fader read backwards on the Phase 6 bench (O11), and the
     * RS6011DP6003 is an audio-taper part. */
    for (unsigned i = 0; i < PRESET_COUNT; i++) {
        for (unsigned a = 0; a < g_all_presets[i]->analog_count; a++) {
            const PresetAnalog *in = &g_all_presets[i]->analog[a];
            const bool fader = in->control_type == PROTO_TYPE_FADER;
            TEST_ASSERT_EQUAL_UINT8(fader ? 1u : 0u, in->invert);
            TEST_ASSERT_EQUAL_UINT8(fader ? PRESET_TAPER_AUDIO : PRESET_TAPER_LINEAR, in->taper);
        }
    }
}

static void test_only_enc2_and_enc3_are_inverted(void)
{
    /* Measured on the Phase 6 bench: Enc2 and Enc3 counted backwards. */
    TEST_ASSERT_EQUAL_UINT8(0u, g_board_encoders[BOARD_ENC1].invert);
    TEST_ASSERT_EQUAL_UINT8(1u, g_board_encoders[BOARD_ENC2].invert);
    TEST_ASSERT_EQUAL_UINT8(1u, g_board_encoders[BOARD_ENC3].invert);
    TEST_ASSERT_EQUAL_UINT8(0u, g_board_encoders[BOARD_ENC4].invert);
}

int main(void)
{
    UNITY_BEGIN();
    RUN_TEST(test_numbers_and_names);
    RUN_TEST(test_rows_use_only_legal_positions);
    RUN_TEST(test_cell_tables_match_adr_0006);
    RUN_TEST(test_analog_and_encoder_ids_match_adr_0006);
    RUN_TEST(test_tables_follow_the_id_rule_from_row_types);
    RUN_TEST(test_ids_are_contiguous_and_unique_per_type);
    RUN_TEST(test_col1_gives_pushes_only_in_encoder_presets);
    RUN_TEST(test_faders_are_inverted_audio_taper_and_pots_are_not);
    RUN_TEST(test_only_enc2_and_enc3_are_inverted);
    return UNITY_END();
}
