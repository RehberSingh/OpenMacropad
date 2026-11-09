/* Controls dispatcher on every preset with fake inputs (plan §8.4, §8.5, §12.1). */
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "controls.h"
#include "encoder_accum.h"
#include "frame.h"
#include "presets.h"
#include "test_rng.h"
#include "unity.h"

#define SAMPLES 5u
#define ALL     0xFFFFu

/* ---- Fake analog and encoder drivers ---- */

static uint8_t analog[PRESET_MAX_ANALOG];
static int32_t pending[PRESET_MAX_ENCODERS];
static int32_t consumed[PRESET_MAX_ENCODERS];

static uint8_t fake_analog(void *ctx, uint8_t index)
{
    (void)ctx;
    return analog[index];
}

static int32_t fake_pending(void *ctx, uint8_t index)
{
    (void)ctx;
    return pending[index];
}

static void fake_consume(void *ctx, uint8_t index, int32_t detents)
{
    (void)ctx;
    pending[index] -= detents;
    consumed[index] += detents;
}

static const ControlsInputs fake_inputs = {fake_analog, fake_pending, fake_consume, NULL};

static Controls controls;
static ProtoReport reports[PROTO_MAX_REPORTS];

void setUp(void)
{
    for (unsigned i = 0; i < PRESET_MAX_ANALOG; i++) {
        analog[i] = 0;
    }
    for (unsigned i = 0; i < PRESET_MAX_ENCODERS; i++) {
        pending[i] = 0;
        consumed[i] = 0;
    }
}

void tearDown(void)
{
}

static void init(const PresetDescriptor *preset, const ControlsInputs *inputs)
{
    Controls_Init(&controls, preset, inputs, SAMPLES);
}

static void hold(uint16_t raw)
{
    for (unsigned i = 0; i < SAMPLES; i++) {
        Controls_SampleKeys(&controls, raw);
    }
}

static size_t fill(void)
{
    return Controls_Fill(&controls, reports, PROTO_MAX_REPORTS);
}

/* Fill, then the reply is "sent". */
static size_t fill_and_ack(void)
{
    const size_t n = fill();
    Controls_Ack(&controls);
    return n;
}

/* Settles the analog first-poll reports so tests see only key changes. */
static void settle(void)
{
    (void)fill_and_ack();
}

static void assert_report(const ProtoReport *r, uint8_t id, uint8_t type, uint8_t value)
{
    TEST_ASSERT_EQUAL_UINT8(id, r->control_id);
    TEST_ASSERT_EQUAL_UINT8(type, r->control_type);
    TEST_ASSERT_EQUAL_UINT8(value, r->value);
}

/* ---- Tests ---- */

static void test_idle_gives_no_reports_on_every_preset(void)
{
    for (unsigned p = 0; p < PRESET_COUNT; p++) {
        init(g_all_presets[p], NULL);
        hold(0u);
        TEST_ASSERT_EQUAL_size_t(0u, fill());
    }
}

static void test_every_used_cell_maps_through_the_cell_table(void)
{
    for (unsigned p = 0; p < PRESET_COUNT; p++) {
        const PresetDescriptor *preset = g_all_presets[p];
        init(preset, NULL);
        for (unsigned cell = 0; cell < PRESET_CELL_COUNT; cell++) {
            const PresetCell *c = &preset->cells[cell];
            hold((uint16_t)(1u << cell));
            if (c->control_type == PROTO_TYPE_NONE) {
                TEST_ASSERT_EQUAL_size_t(0u, fill());
                continue;
            }
            TEST_ASSERT_EQUAL_size_t(1u, fill_and_ack());
            assert_report(&reports[0], c->control_id, c->control_type, 1u);
            hold(0u);
            TEST_ASSERT_EQUAL_size_t(1u, fill_and_ack());
            assert_report(&reports[0], c->control_id, c->control_type, 0u);
        }
    }
}

/* Electrical Col1 is the top physical row: keys in presets 1 and 3, encoder
 * pushes (sharing the encoder's ID) in presets 2, 4, 5 and 6 (ADR 0006). */
static void test_col1_gives_keys_or_pushes(void)
{
    static const struct {
        const PresetDescriptor *preset;
        uint8_t type;
        uint8_t first_id;
    } cases[] = {
        {&g_preset_keys16, PROTO_TYPE_KEY, 0u},
        {&g_preset_keys12_enc4, PROTO_TYPE_ENC_PUSH, 12u},
        {&g_preset_keys12_pot4, PROTO_TYPE_KEY, 0u},
        {&g_preset_keys8_fader1_enc4, PROTO_TYPE_ENC_PUSH, 9u},
        {&g_preset_enc4_fader3, PROTO_TYPE_ENC_PUSH, 3u},
        {&g_preset_keys8_pot4_enc4, PROTO_TYPE_ENC_PUSH, 12u},
    };
    for (unsigned i = 0; i < sizeof(cases) / sizeof(cases[0]); i++) {
        init(cases[i].preset, NULL);
        for (uint8_t r = 1; r <= 4u; r++) {
            hold((uint16_t)(1u << PRESET_CELL(r, 1)));
            TEST_ASSERT_EQUAL_size_t(1u, fill_and_ack());
            assert_report(&reports[0], (uint8_t)(cases[i].first_id + r - 1u), cases[i].type, 1u);
            hold(0u);
            (void)fill_and_ack();
        }
    }
}

static void test_keys16_ids_run_down_each_column(void)
{
    /* Physical row-major order is electrical column-major (ADR 0006 rotation). */
    init(&g_preset_keys16, NULL);
    hold((uint16_t)(1u << PRESET_CELL(2, 3)));
    TEST_ASSERT_EQUAL_size_t(1u, fill());
    assert_report(&reports[0], 9u, PROTO_TYPE_KEY, 1u);
}

static void test_cells_without_a_control_are_ignored(void)
{
    init(&g_preset_enc4_fader3, NULL); /* only Col1 (pushes) is a switch */
    hold(ALL);
    TEST_ASSERT_EQUAL_size_t(4u, fill());
    for (unsigned i = 0; i < 4u; i++) {
        TEST_ASSERT_EQUAL_UINT8(PROTO_TYPE_ENC_PUSH, reports[i].control_type);
    }

    init(&g_preset_keys12_pot4, NULL); /* Col4 is the pot row */
    hold((uint16_t)((1u << PRESET_CELL(1, 4)) | (1u << PRESET_CELL(4, 4))));
    TEST_ASSERT_EQUAL_size_t(0u, fill());
}

static void test_everything_at_once_fits_one_valid_reply(void)
{
    for (unsigned p = 0; p < PRESET_COUNT; p++) {
        const PresetDescriptor *preset = g_all_presets[p];
        init(preset, &fake_inputs);
        for (unsigned i = 0; i < PRESET_MAX_ANALOG; i++) {
            analog[i] = (uint8_t)(10u + i);
        }
        for (unsigned i = 0; i < PRESET_MAX_ENCODERS; i++) {
            pending[i] = (int32_t)i - 2; /* -2, -1, 0, 1: one encoder idle */
        }
        pending[2] = 5;
        hold(ALL);

        const size_t n = fill();
        TEST_ASSERT_EQUAL_size_t(
            PRESET_REPORT_SLOTS(preset->key_count, preset->analog_count, preset->encoder_count), n);
        TEST_ASSERT_LESS_OR_EQUAL_size_t(PROTO_MAX_REPORTS, n);

        /* Exactly what SlaveLink does with it. */
        Frame_SortReports(reports, n);
        uint8_t frame[PROTO_RESPONSE_MAX_LEN];
        size_t len;
        TEST_ASSERT_EQUAL(FRAME_OK,
                          Frame_EncodeResponse(1u, reports, n, frame, sizeof(frame), &len));
    }
}

static void test_nothing_changes_until_the_reply_is_acked(void)
{
    init(&g_preset_keys16, NULL);
    hold((uint16_t)(1u << PRESET_CELL(1, 1)));
    TEST_ASSERT_EQUAL_size_t(1u, fill());
    TEST_ASSERT_EQUAL_size_t(1u, fill()); /* reply never sent: built again */
    Controls_Ack(&controls);
    TEST_ASSERT_EQUAL_size_t(0u, fill());
    Controls_Ack(&controls); /* acking an empty reply changes nothing */
    TEST_ASSERT_EQUAL_size_t(0u, fill());
}

static void test_tap_between_polls_is_press_then_release(void)
{
    init(&g_preset_keys16, NULL);
    hold((uint16_t)(1u << PRESET_CELL(3, 2)));
    hold(0u);
    TEST_ASSERT_EQUAL_size_t(1u, fill_and_ack());
    assert_report(&reports[0], 6u, PROTO_TYPE_KEY, 1u);
    TEST_ASSERT_EQUAL_size_t(1u, fill_and_ack());
    assert_report(&reports[0], 6u, PROTO_TYPE_KEY, 0u);
    TEST_ASSERT_EQUAL_size_t(0u, fill());
}

static void test_analog_reports_on_first_poll_then_only_on_change(void)
{
    init(&g_preset_keys12_pot4, &fake_inputs);
    analog[0] = 0u;
    analog[1] = 64u;
    analog[2] = 127u;
    analog[3] = 200u; /* out of range: clamped */
    TEST_ASSERT_EQUAL_size_t(4u, fill_and_ack());
    assert_report(&reports[0], 12u, PROTO_TYPE_POT, 0u);
    assert_report(&reports[3], 15u, PROTO_TYPE_POT, 127u);
    TEST_ASSERT_EQUAL_size_t(0u, fill());

    analog[1] = 65u;
    TEST_ASSERT_EQUAL_size_t(1u, fill());
    assert_report(&reports[0], 13u, PROTO_TYPE_POT, 65u);
    analog[1] = 64u; /* back before the reply was sent: nothing to report */
    TEST_ASSERT_EQUAL_size_t(0u, fill());
}

static void test_fader_presets_report_fader_type(void)
{
    init(&g_preset_enc4_fader3, &fake_inputs);
    TEST_ASSERT_EQUAL_size_t(3u, fill());
    for (unsigned i = 0; i < 3u; i++) {
        assert_report(&reports[i], (uint8_t)i, PROTO_TYPE_FADER, 0u);
    }
}

/* Pots and faders of each preset, written out from plan §4.2 and ADR 0006 §4
 * rather than from presets.c: first control ID, count and type. */
static const struct {
    uint8_t first_id;
    uint8_t count;
    uint8_t type;
} expected_analog[PRESET_COUNT] = {
    {0u, 0u, PROTO_TYPE_NONE},  /* 1 KEYS16 */
    {0u, 0u, PROTO_TYPE_NONE},  /* 2 KEYS12_ENC4 */
    {12u, 4u, PROTO_TYPE_POT},  /* 3 KEYS12_POT4: Pot1..Pot4 -> 12..15 */
    {8u, 1u, PROTO_TYPE_FADER}, /* 4 KEYS8_FADER1_ENC4: Fader3 -> 8 */
    {0u, 3u, PROTO_TYPE_FADER}, /* 5 ENC4_FADER3: Fader1..Fader3 -> 0..2 */
    {8u, 4u, PROTO_TYPE_POT},   /* 6 KEYS8_POT4_ENC4: Pot1..Pot4 -> 8..11 */
};

static void test_pots_and_faders_report_their_ids_and_types_on_every_preset(void)
{
    for (unsigned p = 0; p < PRESET_COUNT; p++) {
        const unsigned count = expected_analog[p].count;
        init(g_all_presets[p], &fake_inputs);
        for (unsigned i = 0; i < PRESET_MAX_ANALOG; i++) {
            analog[i] = (uint8_t)(10u + 30u * i);
        }

        /* First poll after boot: every pot or fader, in control-ID order. */
        TEST_ASSERT_EQUAL_size_t(count, fill_and_ack());
        for (unsigned i = 0; i < count; i++) {
            assert_report(&reports[i], (uint8_t)(expected_analog[p].first_id + i),
                          expected_analog[p].type, (uint8_t)(10u + 30u * i));
        }
        TEST_ASSERT_EQUAL_size_t(0u, fill());

        /* Then only the one that moved. */
        if (count > 0u) {
            const unsigned last = count - 1u;
            analog[last] = 127u;
            TEST_ASSERT_EQUAL_size_t(1u, fill_and_ack());
            assert_report(&reports[0], (uint8_t)(expected_analog[p].first_id + last),
                          expected_analog[p].type, 127u);
            TEST_ASSERT_EQUAL_size_t(0u, fill());
        }
    }
}

/* Encoders of each preset, from plan §4.2 and ADR 0006 §4: Enc1..Enc4 left to
 * right take four consecutive IDs starting here, or there are none. */
static const int expected_first_encoder_id[PRESET_COUNT] = {-1, 12, -1, 9, 3, 12};

static void test_encoders_report_their_ids_on_every_preset(void)
{
    for (unsigned p = 0; p < PRESET_COUNT; p++) {
        const int first = expected_first_encoder_id[p];
        init(g_all_presets[p], &fake_inputs);
        settle();
        TEST_ASSERT_EQUAL_UINT8(first < 0 ? 0u : 4u, g_all_presets[p]->encoder_count);
        for (unsigned i = 0; i < PRESET_MAX_ENCODERS; i++) {
            pending[i] = (i % 2u) == 0u ? (int32_t)(i + 1u) : -(int32_t)(i + 1u);
        }
        const size_t n = fill_and_ack();
        if (first < 0) {
            TEST_ASSERT_EQUAL_size_t(0u, n);
            continue;
        }
        TEST_ASSERT_EQUAL_size_t(4u, n);
        for (unsigned i = 0; i < 4u; i++) {
            const int delta = (i % 2u) == 0u ? (int)(i + 1u) : -(int)(i + 1u);
            assert_report(&reports[i], (uint8_t)(first + (int)i), PROTO_TYPE_ENC,
                          Proto_EncDeltaToByte(delta));
            TEST_ASSERT_EQUAL_INT32(0, pending[i]);
        }
        TEST_ASSERT_EQUAL_size_t(0u, fill());
    }
}

/* ---- Real accumulators behind the hooks ---- */

static EncoderAccum accums[PRESET_MAX_ENCODERS];

static int32_t accum_pending(void *ctx, uint8_t index)
{
    (void)ctx;
    return EncoderAccum_Pending(&accums[index]);
}

static void accum_consume(void *ctx, uint8_t index, int32_t detents)
{
    (void)ctx;
    EncoderAccum_Consume(&accums[index], detents);
}

/* Ten fast full turns each way (36 detents a turn, 2 counts each) read off a
 * wrapping hardware counter between polls of random spacing: the ENC deltas
 * the hub receives add up to exactly +-360 detents (Phase 6 gate). */
static void test_ten_fast_turns_add_up_to_exactly_360_detents(void)
{
    static const ControlsInputs inputs = {fake_analog, accum_pending, accum_consume, NULL};
    TestRng rng;
    TestRng_Seed(&rng, 360u);
    for (int dir = 1; dir >= -1; dir -= 2) {
        init(&g_preset_keys12_enc4, &inputs);
        settle();
        uint16_t counter = 0xFFF0u; /* wraps during the turn */
        EncoderAccum_Init(&accums[1], ENC_COUNTS_PER_DETENT, false, counter);
        int32_t counts_left = 10 * 36 * (int32_t)ENC_COUNTS_PER_DETENT;
        int32_t received = 0;
        while (counts_left > 0 || EncoderAccum_Pending(&accums[1]) != 0) {
            /* Up to 400 counts (200 detents) between two polls. */
            int32_t chunk = (int32_t)TestRng_Below(&rng, 401u);
            chunk = chunk > counts_left ? counts_left : chunk;
            counts_left -= chunk;
            counter = (uint16_t)(counter + (uint16_t)(dir * chunk));
            EncoderAccum_UpdateCounter(&accums[1], counter);

            const size_t n = fill_and_ack();
            for (size_t i = 0; i < n; i++) {
                TEST_ASSERT_EQUAL_UINT8(13u, reports[i].control_id); /* Enc2 */
                TEST_ASSERT_EQUAL_UINT8(PROTO_TYPE_ENC, reports[i].control_type);
                received += Proto_EncByteToDelta(reports[i].value);
            }
        }
        TEST_ASSERT_EQUAL_INT32(dir * 360, received);
        TEST_ASSERT_EQUAL_INT16(dir * 360, EncoderAccum_Total(&accums[1]));
    }
}

static void test_encoder_delta_is_clamped_and_the_rest_carried(void)
{
    init(&g_preset_keys12_enc4, &fake_inputs);
    pending[0] = 200;
    pending[3] = -300;
    TEST_ASSERT_EQUAL_size_t(2u, fill());
    assert_report(&reports[0], 12u, PROTO_TYPE_ENC, Proto_EncDeltaToByte(127));
    assert_report(&reports[1], 15u, PROTO_TYPE_ENC, Proto_EncDeltaToByte(-127));
    TEST_ASSERT_EQUAL_INT32(0, consumed[0]); /* not sent yet */

    Controls_Ack(&controls);
    TEST_ASSERT_EQUAL_INT32(127, consumed[0]);
    TEST_ASSERT_EQUAL_INT32(-127, consumed[3]);

    TEST_ASSERT_EQUAL_size_t(2u, fill_and_ack());
    assert_report(&reports[0], 12u, PROTO_TYPE_ENC, 73u);
    assert_report(&reports[1], 15u, PROTO_TYPE_ENC, Proto_EncDeltaToByte(-127));
    TEST_ASSERT_EQUAL_size_t(1u, fill_and_ack()); /* -46 left on Enc4 */
    assert_report(&reports[0], 15u, PROTO_TYPE_ENC, Proto_EncDeltaToByte(-46));
    TEST_ASSERT_EQUAL_size_t(0u, fill());
    TEST_ASSERT_EQUAL_INT32(200, consumed[0]);
    TEST_ASSERT_EQUAL_INT32(-300, consumed[3]);
}

static void test_reply_too_small_keeps_the_rest_due(void)
{
    init(&g_preset_keys16, NULL);
    hold(ALL);
    TEST_ASSERT_EQUAL_size_t(5u, Controls_Fill(&controls, reports, 5u));
    Controls_Ack(&controls);
    TEST_ASSERT_EQUAL_size_t(11u, fill_and_ack());
    TEST_ASSERT_EQUAL_size_t(0u, fill());
}

static void test_keys_and_pushes_share_ids_with_encoders_without_clashing(void)
{
    init(&g_preset_keys8_fader1_enc4, &fake_inputs);
    settle();
    pending[1] = 3;
    hold((uint16_t)(1u << PRESET_CELL(2, 1))); /* Enc2's push, ID 10 */
    TEST_ASSERT_EQUAL_size_t(2u, fill());
    Frame_SortReports(reports, 2u);
    assert_report(&reports[0], 10u, PROTO_TYPE_ENC, 3u);
    assert_report(&reports[1], 10u, PROTO_TYPE_ENC_PUSH, 1u);
}

static void test_missing_hooks_report_keys_only(void)
{
    init(&g_preset_keys8_pot4_enc4, NULL);
    analog[0] = 50u;
    pending[0] = 4;
    hold((uint16_t)(1u << PRESET_CELL(1, 2))); /* top-left key, ID 0 */
    TEST_ASSERT_EQUAL_size_t(1u, fill_and_ack());
    assert_report(&reports[0], 0u, PROTO_TYPE_KEY, 1u);
    TEST_ASSERT_EQUAL_INT32(0, consumed[0]);
}

static void test_report_source_wraps_fill_and_ack(void)
{
    init(&g_preset_keys16, NULL);
    const SlaveLinkReportSource source = Controls_ReportSource(&controls);
    hold(1u);
    TEST_ASSERT_EQUAL_size_t(1u, source.fill(source.ctx, reports, PROTO_MAX_REPORTS));
    source.ack(source.ctx);
    TEST_ASSERT_EQUAL_size_t(0u, source.fill(source.ctx, reports, PROTO_MAX_REPORTS));
}

int main(void)
{
    UNITY_BEGIN();
    RUN_TEST(test_idle_gives_no_reports_on_every_preset);
    RUN_TEST(test_every_used_cell_maps_through_the_cell_table);
    RUN_TEST(test_col1_gives_keys_or_pushes);
    RUN_TEST(test_keys16_ids_run_down_each_column);
    RUN_TEST(test_cells_without_a_control_are_ignored);
    RUN_TEST(test_everything_at_once_fits_one_valid_reply);
    RUN_TEST(test_nothing_changes_until_the_reply_is_acked);
    RUN_TEST(test_tap_between_polls_is_press_then_release);
    RUN_TEST(test_analog_reports_on_first_poll_then_only_on_change);
    RUN_TEST(test_fader_presets_report_fader_type);
    RUN_TEST(test_pots_and_faders_report_their_ids_and_types_on_every_preset);
    RUN_TEST(test_encoders_report_their_ids_on_every_preset);
    RUN_TEST(test_ten_fast_turns_add_up_to_exactly_360_detents);
    RUN_TEST(test_encoder_delta_is_clamped_and_the_rest_carried);
    RUN_TEST(test_reply_too_small_keeps_the_rest_due);
    RUN_TEST(test_keys_and_pushes_share_ids_with_encoders_without_clashing);
    RUN_TEST(test_missing_hooks_report_keys_only);
    RUN_TEST(test_report_source_wraps_fill_and_ack);
    return UNITY_END();
}
