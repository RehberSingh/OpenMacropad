/* LiveState record for the desktop app (ADR 0008): layout, init, the sequence
 * lock, and the cell -> control-ID mapping on every preset (ADR 0006). */
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>

#include "live_state.h"
#include "presets.h"
#include "unity.h"

static LiveState live;

void setUp(void)
{
    /* Garbage, like NOLOAD RAM after power-up. */
    unsigned char *bytes = (unsigned char *)&live;
    for (size_t i = 0; i < sizeof(live); i++) {
        bytes[i] = 0xA5u;
    }
}

void tearDown(void)
{
}

/* ---- Layout: the contract with the desktop app ---- */

static void test_layout_matches_the_contract(void)
{
    TEST_ASSERT_EQUAL_UINT(0u, offsetof(LiveState, magic));
    TEST_ASSERT_EQUAL_UINT(4u, offsetof(LiveState, version));
    TEST_ASSERT_EQUAL_UINT(5u, offsetof(LiveState, preset));
    TEST_ASSERT_EQUAL_UINT(6u, offsetof(LiveState, seq));
    TEST_ASSERT_EQUAL_UINT(8u, offsetof(LiveState, pressed));
    TEST_ASSERT_EQUAL_UINT(10u, offsetof(LiveState, flags));
    TEST_ASSERT_EQUAL_UINT(11u, offsetof(LiveState, reserved0));
    TEST_ASSERT_EQUAL_UINT(12u, offsetof(LiveState, analog));
    TEST_ASSERT_EQUAL_UINT(20u, offsetof(LiveState, encoder));
    TEST_ASSERT_EQUAL_UINT(28u, offsetof(LiveState, reserved1));
    TEST_ASSERT_EQUAL_UINT(32u, sizeof(LiveState));
    TEST_ASSERT_EQUAL_UINT(8u, sizeof(live.analog));
    TEST_ASSERT_EQUAL_UINT(8u, sizeof(live.encoder));
}

static void test_magic_reads_live_in_little_endian(void)
{
    const uint32_t live_le =
        (uint32_t)'L' | ((uint32_t)'I' << 8) | ((uint32_t)'V' << 16) | ((uint32_t)'E' << 24);
    TEST_ASSERT_EQUAL_HEX32(live_le, LIVE_STATE_MAGIC);
    TEST_ASSERT_EQUAL_HEX32(0x4556494Cu, LIVE_STATE_MAGIC);
    TEST_ASSERT_EQUAL_UINT(1u, LIVE_STATE_VERSION);
}

/* ---- Init ---- */

static void test_init_sets_every_field(void)
{
    LiveState_Init(&live, 4u);
    TEST_ASSERT_EQUAL_HEX32(LIVE_STATE_MAGIC, live.magic);
    TEST_ASSERT_EQUAL_UINT8(LIVE_STATE_VERSION, live.version);
    TEST_ASSERT_EQUAL_UINT8(4u, live.preset);
    TEST_ASSERT_EQUAL_UINT(0u, live.seq % 2u);
    TEST_ASSERT_EQUAL_HEX16(0u, live.pressed);
    TEST_ASSERT_EQUAL_HEX8(0u, live.flags);
    TEST_ASSERT_EQUAL_HEX8(0u, live.reserved0);
    for (unsigned i = 0; i < LIVE_STATE_ANALOG_SLOTS; i++) {
        TEST_ASSERT_EQUAL_HEX8(0xFFu, live.analog[i]);
    }
    for (unsigned i = 0; i < LIVE_STATE_ENCODER_SLOTS; i++) {
        TEST_ASSERT_EQUAL_INT16(0, live.encoder[i]);
    }
    TEST_ASSERT_EQUAL_HEX32(0u, live.reserved1);
}

/* ---- Updates under the sequence lock ---- */

static void test_seq_rises_by_two_per_change(void)
{
    LiveState_Init(&live, 1u);
    const uint16_t seq0 = live.seq;

    LiveState_SetPressed(&live, 0x0001u);
    TEST_ASSERT_EQUAL_HEX16(0x0001u, live.pressed);
    TEST_ASSERT_EQUAL_UINT16((uint16_t)(seq0 + 2u), live.seq);

    LiveState_SetPressed(&live, 0x8001u);
    TEST_ASSERT_EQUAL_HEX16(0x8001u, live.pressed);
    TEST_ASSERT_EQUAL_UINT16((uint16_t)(seq0 + 4u), live.seq);

    LiveState_SetPressed(&live, 0u);
    TEST_ASSERT_EQUAL_HEX16(0u, live.pressed);
    TEST_ASSERT_EQUAL_UINT16((uint16_t)(seq0 + 6u), live.seq);
}

static void test_seq_holds_when_nothing_changed(void)
{
    LiveState_Init(&live, 1u);
    const uint16_t seq0 = live.seq;
    LiveState_SetPressed(&live, 0u); /* same as after init */
    TEST_ASSERT_EQUAL_UINT16(seq0, live.seq);

    LiveState_SetPressed(&live, 0x0420u);
    for (unsigned i = 0; i < 100u; i++) {
        LiveState_SetPressed(&live, 0x0420u);
    }
    TEST_ASSERT_EQUAL_UINT16((uint16_t)(seq0 + 2u), live.seq);
}

static void test_seq_wraps_and_stays_even(void)
{
    LiveState_Init(&live, 1u);
    live.seq = 0xFFFEu;
    LiveState_SetPressed(&live, 0x0002u);
    TEST_ASSERT_EQUAL_UINT16(0u, live.seq);
    TEST_ASSERT_EQUAL_HEX16(0x0002u, live.pressed);
}

static void test_pressed_round_trips(void)
{
    LiveState_Init(&live, 1u);
    for (uint32_t pressed = 1u; pressed <= 0xFFFFu; pressed += 257u) {
        LiveState_SetPressed(&live, (uint16_t)pressed);
        TEST_ASSERT_EQUAL_HEX16((uint16_t)pressed, live.pressed);
        TEST_ASSERT_EQUAL_UINT(0u, live.seq % 2u);
    }
}

static void test_updates_leave_the_other_fields_alone(void)
{
    LiveState_Init(&live, 6u);
    LiveState_SetPressed(&live, 0xFFFFu);
    TEST_ASSERT_EQUAL_HEX32(LIVE_STATE_MAGIC, live.magic);
    TEST_ASSERT_EQUAL_UINT8(6u, live.preset);
    TEST_ASSERT_EQUAL_HEX8(0u, live.flags);
    TEST_ASSERT_EQUAL_HEX8(0xFFu, live.analog[0]);
    TEST_ASSERT_EQUAL_INT16(0, live.encoder[0]);
}

/* ---- Analog: pots and faders (Phase 5) ---- */

static void test_analog_publishes_values_and_sets_the_flag(void)
{
    LiveState_Init(&live, 3u);
    const uint16_t seq0 = live.seq;
    const uint8_t values[4] = {0u, 42u, 100u, 127u};
    LiveState_SetAnalog(&live, values, 4u);
    TEST_ASSERT_EQUAL_HEX8_ARRAY(values, live.analog, 4u);
    TEST_ASSERT_EQUAL_HEX8(LIVE_STATE_FLAG_ANALOG, live.flags);
    TEST_ASSERT_EQUAL_UINT16((uint16_t)(seq0 + 2u), live.seq);
    /* Slots past the preset's count stay "not wired". */
    for (unsigned i = 4u; i < LIVE_STATE_ANALOG_SLOTS; i++) {
        TEST_ASSERT_EQUAL_HEX8(LIVE_STATE_ANALOG_NONE, live.analog[i]);
    }
    TEST_ASSERT_EQUAL_HEX16(0u, live.pressed);
}

static void test_analog_seq_moves_only_on_a_change(void)
{
    LiveState_Init(&live, 5u);
    uint8_t values[3] = {10u, 20u, 30u};
    LiveState_SetAnalog(&live, values, 3u);
    const uint16_t seq1 = live.seq;
    for (unsigned i = 0; i < 100u; i++) {
        LiveState_SetAnalog(&live, values, 3u);
    }
    TEST_ASSERT_EQUAL_UINT16(seq1, live.seq);

    values[2] = 31u;
    LiveState_SetAnalog(&live, values, 3u);
    TEST_ASSERT_EQUAL_UINT16((uint16_t)(seq1 + 2u), live.seq);
    TEST_ASSERT_EQUAL_HEX8(31u, live.analog[2]);
}

/* Zero is a real value: the first publish of all-zero pots still sets the flag. */
static void test_analog_first_publish_counts_even_if_zero(void)
{
    LiveState_Init(&live, 3u);
    const uint8_t zeros[4] = {0u, 0u, 0u, 0u};
    LiveState_SetAnalog(&live, zeros, 4u);
    TEST_ASSERT_EQUAL_HEX8(LIVE_STATE_FLAG_ANALOG, live.flags);
    TEST_ASSERT_EQUAL_HEX8_ARRAY(zeros, live.analog, 4u);
}

static void test_analog_and_pressed_leave_each_other_alone(void)
{
    LiveState_Init(&live, 6u);
    const uint8_t values[4] = {1u, 2u, 3u, 4u};
    LiveState_SetPressed(&live, 0x0081u);
    LiveState_SetAnalog(&live, values, 4u);
    TEST_ASSERT_EQUAL_HEX16(0x0081u, live.pressed);
    LiveState_SetPressed(&live, 0u);
    TEST_ASSERT_EQUAL_HEX8_ARRAY(values, live.analog, 4u);
    TEST_ASSERT_EQUAL_HEX8(LIVE_STATE_FLAG_ANALOG, live.flags);
    TEST_ASSERT_EQUAL_INT16(0, live.encoder[0]);
}

static void test_encoders_publish_totals_and_set_the_flag(void)
{
    LiveState_Init(&live, 2u);
    const uint16_t seq0 = live.seq;
    const int16_t totals[4] = {0, -5, 32767, -32768};
    LiveState_SetEncoders(&live, totals, 4u);
    TEST_ASSERT_EQUAL_INT16_ARRAY(totals, live.encoder, 4u);
    TEST_ASSERT_EQUAL_HEX8(LIVE_STATE_FLAG_ENCODER, live.flags);
    TEST_ASSERT_EQUAL_UINT16((uint16_t)(seq0 + 2u), live.seq);
    for (unsigned i = 0; i < LIVE_STATE_ANALOG_SLOTS; i++) {
        TEST_ASSERT_EQUAL_HEX8(LIVE_STATE_ANALOG_NONE, live.analog[i]);
    }
}

static void test_encoder_seq_moves_only_on_a_change(void)
{
    LiveState_Init(&live, 5u);
    int16_t totals[4] = {1, 2, 3, 4};
    LiveState_SetEncoders(&live, totals, 4u);
    const uint16_t seq1 = live.seq;
    for (unsigned i = 0; i < 100u; i++) {
        LiveState_SetEncoders(&live, totals, 4u);
    }
    TEST_ASSERT_EQUAL_UINT16(seq1, live.seq);
    totals[3] = -4;
    LiveState_SetEncoders(&live, totals, 4u);
    TEST_ASSERT_EQUAL_UINT16((uint16_t)(seq1 + 2u), live.seq);
    TEST_ASSERT_EQUAL_INT16(-4, live.encoder[3]);
}

/* Preset 6 has keys, pots and encoders: all three live side by side. */
static void test_all_three_kinds_together(void)
{
    LiveState_Init(&live, 6u);
    const uint8_t values[4] = {9u, 8u, 7u, 6u};
    const int16_t totals[4] = {-1, 0, 1, 2};
    LiveState_SetPressed(&live, 0x1001u);
    LiveState_SetAnalog(&live, values, 4u);
    LiveState_SetEncoders(&live, totals, 4u);
    TEST_ASSERT_EQUAL_HEX16(0x1001u, live.pressed);
    TEST_ASSERT_EQUAL_HEX8_ARRAY(values, live.analog, 4u);
    TEST_ASSERT_EQUAL_INT16_ARRAY(totals, live.encoder, 4u);
    TEST_ASSERT_EQUAL_HEX8(LIVE_STATE_FLAG_ANALOG | LIVE_STATE_FLAG_ENCODER, live.flags);
    TEST_ASSERT_EQUAL_UINT(0u, live.seq % 2u);
}

/* analog[] and encoder[] are in control-ID order because every preset lists
 * its pots, faders and encoders in ascending control-ID order. */
static void test_every_preset_lists_analog_and_encoders_in_id_order(void)
{
    for (unsigned p = 0; p < PRESET_COUNT; p++) {
        const PresetDescriptor *preset = g_all_presets[p];
        TEST_ASSERT_TRUE(preset->analog_count <= LIVE_STATE_ANALOG_SLOTS);
        for (unsigned i = 1; i < preset->analog_count; i++) {
            TEST_ASSERT_TRUE(preset->analog[i].control_id > preset->analog[i - 1u].control_id);
        }
        for (unsigned i = 1; i < preset->encoder_count; i++) {
            TEST_ASSERT_TRUE(preset->encoders[i].control_id > preset->encoders[i - 1u].control_id);
        }
    }
}

/* ---- Cell -> control-ID mapping, every preset (ADR 0006 §3) ---- */

#define NONE (-1)

/* First control ID in each electrical column, Row1..Row4 = first..first+3, or
 * NONE for an unpopulated column. Written out from the ADR 0006 table, not
 * from presets.c, so the test checks the tables rather than repeating them. */
static const int column_first_id[PRESET_COUNT][4] = {
    {0, 4, 8, 12},         /* 1 KEYS16: keys */
    {12, 0, 4, 8},         /* 2 KEYS12_ENC4: pushes 12-15, keys */
    {0, 4, 8, NONE},       /* 3 KEYS12_POT4: keys, pots in the bottom row */
    {9, 0, 4, NONE},       /* 4 KEYS8_FADER1_ENC4: pushes 9-12, keys, Fader3 */
    {3, NONE, NONE, NONE}, /* 5 ENC4_FADER3: pushes 3-6, three faders */
    {12, 0, 4, NONE},      /* 6 KEYS8_POT4_ENC4: pushes 12-15, keys, pots */
};

static int expected_id(unsigned preset_index, unsigned r, unsigned c)
{
    const int first = column_first_id[preset_index][c - 1u];
    return first == NONE ? NONE : first + (int)(r - 1u);
}

static void test_each_cell_sets_exactly_its_control_id(void)
{
    for (unsigned p = 0; p < PRESET_COUNT; p++) {
        const PresetDescriptor *preset = g_all_presets[p];
        for (unsigned r = 1; r <= 4u; r++) {
            for (unsigned c = 1; c <= 4u; c++) {
                const uint16_t cell_bit = (uint16_t)(1u << PRESET_CELL(r, c));
                const int id = expected_id(p, r, c);
                const uint16_t want = id == NONE ? 0u : (uint16_t)(1u << id);
                char msg[48];
                snprintf(msg, sizeof(msg), "preset %u, R%uC%u", preset->number, r, c);
                TEST_ASSERT_EQUAL_HEX16_MESSAGE(want, LiveState_PressedFromCells(preset, cell_bit),
                                                msg);
            }
        }
    }
}

static void test_all_cells_give_every_matrix_control(void)
{
    for (unsigned p = 0; p < PRESET_COUNT; p++) {
        uint16_t want = 0;
        for (unsigned r = 1; r <= 4u; r++) {
            for (unsigned c = 1; c <= 4u; c++) {
                const int id = expected_id(p, r, c);
                if (id != NONE) {
                    want |= (uint16_t)(1u << id);
                }
            }
        }
        TEST_ASSERT_EQUAL_HEX16(want, LiveState_PressedFromCells(g_all_presets[p], 0xFFFFu));
        TEST_ASSERT_EQUAL_HEX16(0u, LiveState_PressedFromCells(g_all_presets[p], 0u));
    }
}

static void test_keys16_left_to_right_top_to_bottom_is_bits_0_to_15(void)
{
    /* The bench order: physical row = electrical column, physical column =
     * electrical row (ADR 0006 rotation). */
    unsigned id = 0;
    for (unsigned c = 1; c <= 4u; c++) {
        for (unsigned r = 1; r <= 4u; r++) {
            const uint16_t cell_bit = (uint16_t)(1u << PRESET_CELL(r, c));
            TEST_ASSERT_EQUAL_HEX16((uint16_t)(1u << id),
                                    LiveState_PressedFromCells(&g_preset_keys16, cell_bit));
            id++;
        }
    }
}

int main(void)
{
    UNITY_BEGIN();
    RUN_TEST(test_layout_matches_the_contract);
    RUN_TEST(test_magic_reads_live_in_little_endian);
    RUN_TEST(test_init_sets_every_field);
    RUN_TEST(test_seq_rises_by_two_per_change);
    RUN_TEST(test_seq_holds_when_nothing_changed);
    RUN_TEST(test_seq_wraps_and_stays_even);
    RUN_TEST(test_pressed_round_trips);
    RUN_TEST(test_updates_leave_the_other_fields_alone);
    RUN_TEST(test_analog_publishes_values_and_sets_the_flag);
    RUN_TEST(test_analog_seq_moves_only_on_a_change);
    RUN_TEST(test_analog_first_publish_counts_even_if_zero);
    RUN_TEST(test_analog_and_pressed_leave_each_other_alone);
    RUN_TEST(test_every_preset_lists_analog_and_encoders_in_id_order);
    RUN_TEST(test_encoders_publish_totals_and_set_the_flag);
    RUN_TEST(test_encoder_seq_moves_only_on_a_change);
    RUN_TEST(test_all_three_kinds_together);
    RUN_TEST(test_each_cell_sets_exactly_its_control_id);
    RUN_TEST(test_all_cells_give_every_matrix_control);
    RUN_TEST(test_keys16_left_to_right_top_to_bottom_is_bits_0_to_15);
    return UNITY_END();
}
