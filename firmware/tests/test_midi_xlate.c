/* MIDI translator (plan §11, §12.1). */
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "midi_config.h"
#include "midi_xlate.h"
#include "unity.h"

static MidiXlate xlate;
static MidiMessage out[MIDI_XLATE_MAX_MESSAGES];

void setUp(void)
{
    MidiXlate_Init(&xlate);
}

void tearDown(void)
{
}

static size_t translate(uint8_t addr, uint8_t id, uint8_t type, uint8_t value, bool *unknown)
{
    const ProtoReport report = {id, type, value};
    return MidiXlate_Report(&xlate, addr, &report, out, unknown);
}

static void assert_message(const MidiMessage *m, uint8_t status, uint8_t d1, uint8_t d2)
{
    TEST_ASSERT_EQUAL_HEX8(status, m->status);
    TEST_ASSERT_EQUAL_UINT8(d1, m->data1);
    TEST_ASSERT_EQUAL_UINT8(d2, m->data2);
}

static void test_key_press_and_release(void)
{
    TEST_ASSERT_EQUAL_size_t(1u, translate(1u, 0u, PROTO_TYPE_KEY, 1u, NULL));
    assert_message(&out[0], 0x90u, MIDI_BASE_NOTE, MIDI_NOTE_VELOCITY);
    TEST_ASSERT_EQUAL_size_t(1u, translate(1u, 15u, PROTO_TYPE_KEY, 0u, NULL));
    assert_message(&out[0], 0x80u, MIDI_BASE_NOTE + 15u, 0u);
}

static void test_encoder_push_is_a_note_on_its_encoder_id(void)
{
    TEST_ASSERT_EQUAL_size_t(1u, translate(2u, 12u, PROTO_TYPE_ENC_PUSH, 1u, NULL));
    assert_message(&out[0], 0x91u, 48u, MIDI_NOTE_VELOCITY);
    TEST_ASSERT_EQUAL_size_t(1u, translate(2u, 12u, PROTO_TYPE_ENC_PUSH, 0u, NULL));
    assert_message(&out[0], 0x81u, 48u, 0u);
}

static void test_pot_and_fader_are_absolute_cc(void)
{
    TEST_ASSERT_EQUAL_size_t(1u, translate(3u, 12u, PROTO_TYPE_POT, 127u, NULL));
    assert_message(&out[0], 0xB2u, 12u, 127u);
    TEST_ASSERT_EQUAL_size_t(1u, translate(5u, 0u, PROTO_TYPE_FADER, 0u, NULL));
    assert_message(&out[0], 0xB4u, 0u, 0u);
    /* Out-of-range values are clamped, never passed as status bytes. */
    TEST_ASSERT_EQUAL_size_t(1u, translate(5u, 1u, PROTO_TYPE_FADER, 200u, NULL));
    assert_message(&out[0], 0xB4u, 1u, 127u);
}

static void test_encoder_small_deltas_are_one_relative_cc(void)
{
    TEST_ASSERT_EQUAL_size_t(1u, translate(2u, 13u, PROTO_TYPE_ENC, Proto_EncDeltaToByte(1), NULL));
    assert_message(&out[0], 0xB1u, 13u, 65u);
    TEST_ASSERT_EQUAL_size_t(1u,
                             translate(2u, 13u, PROTO_TYPE_ENC, Proto_EncDeltaToByte(-1), NULL));
    assert_message(&out[0], 0xB1u, 13u, 63u);
    TEST_ASSERT_EQUAL_size_t(1u,
                             translate(2u, 13u, PROTO_TYPE_ENC, Proto_EncDeltaToByte(63), NULL));
    assert_message(&out[0], 0xB1u, 13u, 127u);
    TEST_ASSERT_EQUAL_size_t(1u,
                             translate(2u, 13u, PROTO_TYPE_ENC, Proto_EncDeltaToByte(-63), NULL));
    assert_message(&out[0], 0xB1u, 13u, 1u);
}

static void test_encoder_big_deltas_split_and_add_up(void)
{
    for (int delta = -127; delta <= 127; delta++) {
        if (delta == 0) {
            continue;
        }
        const size_t n = translate(4u, 9u, PROTO_TYPE_ENC, Proto_EncDeltaToByte(delta), NULL);
        TEST_ASSERT_TRUE(n >= 1u && n <= MIDI_XLATE_MAX_MESSAGES);
        int sum = 0;
        for (size_t i = 0; i < n; i++) {
            TEST_ASSERT_EQUAL_HEX8(0xB3u, out[i].status);
            TEST_ASSERT_EQUAL_UINT8(9u, out[i].data1);
            TEST_ASSERT_TRUE(out[i].data2 <= 127u);
            TEST_ASSERT_NOT_EQUAL(64u, out[i].data2); /* never an empty step */
            sum += (int)out[i].data2 - 64;
        }
        TEST_ASSERT_EQUAL_INT(delta, sum);
    }
    TEST_ASSERT_EQUAL_size_t(3u,
                             translate(4u, 9u, PROTO_TYPE_ENC, Proto_EncDeltaToByte(127), NULL));
    assert_message(&out[0], 0xB3u, 9u, 127u);
    assert_message(&out[1], 0xB3u, 9u, 127u);
    assert_message(&out[2], 0xB3u, 9u, 65u);
}

static void test_zero_encoder_delta_sends_nothing(void)
{
    TEST_ASSERT_EQUAL_size_t(0u, translate(1u, 3u, PROTO_TYPE_ENC, 0u, NULL));
}

static void test_channel_is_address_minus_one(void)
{
    for (uint8_t addr = PROTO_ADDR_MIN; addr <= PROTO_ADDR_MAX; addr++) {
        translate(addr, 0u, PROTO_TYPE_KEY, 1u, NULL);
        TEST_ASSERT_EQUAL_HEX8(0x90u | (addr - 1u), out[0].status);
    }
    TEST_ASSERT_EQUAL_size_t(0u, translate(0u, 0u, PROTO_TYPE_KEY, 1u, NULL));
    TEST_ASSERT_EQUAL_size_t(0u, translate(17u, 0u, PROTO_TYPE_KEY, 1u, NULL));
}

static void test_unknown_types_are_ignored_and_flagged_once(void)
{
    bool unknown = false;
    TEST_ASSERT_EQUAL_size_t(0u, translate(1u, 0u, 0x06u, 1u, &unknown));
    TEST_ASSERT_TRUE(unknown);
    TEST_ASSERT_EQUAL_size_t(0u, translate(1u, 5u, 0x06u, 9u, &unknown));
    TEST_ASSERT_FALSE(unknown);
    TEST_ASSERT_EQUAL_size_t(0u, translate(2u, 0u, 0xFFu, 0u, &unknown));
    TEST_ASSERT_TRUE(unknown);
    TEST_ASSERT_EQUAL_size_t(0u, translate(2u, 0u, PROTO_TYPE_NONE, 0u, &unknown));
    TEST_ASSERT_TRUE(unknown);
    TEST_ASSERT_EQUAL_size_t(1u, translate(2u, 0u, PROTO_TYPE_KEY, 1u, &unknown));
    TEST_ASSERT_FALSE(unknown);
}

static void test_push_and_encoder_on_one_id_never_collide(void)
{
    /* Same id: the push becomes a note, the encoder a CC (plan §11). */
    translate(1u, 12u, PROTO_TYPE_ENC_PUSH, 1u, NULL);
    const uint8_t push_status = out[0].status;
    translate(1u, 12u, PROTO_TYPE_ENC, Proto_EncDeltaToByte(2), NULL);
    TEST_ASSERT_EQUAL_HEX8(0x90u, push_status & 0xF0u);
    TEST_ASSERT_EQUAL_HEX8(0xB0u, out[0].status & 0xF0u);
}

int main(void)
{
    UNITY_BEGIN();
    RUN_TEST(test_key_press_and_release);
    RUN_TEST(test_encoder_push_is_a_note_on_its_encoder_id);
    RUN_TEST(test_pot_and_fader_are_absolute_cc);
    RUN_TEST(test_encoder_small_deltas_are_one_relative_cc);
    RUN_TEST(test_encoder_big_deltas_split_and_add_up);
    RUN_TEST(test_zero_encoder_delta_sends_nothing);
    RUN_TEST(test_channel_is_address_minus_one);
    RUN_TEST(test_unknown_types_are_ignored_and_flagged_once);
    RUN_TEST(test_push_and_encoder_on_one_id_never_collide);
    return UNITY_END();
}
