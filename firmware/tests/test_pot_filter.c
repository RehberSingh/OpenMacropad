/* Pot and fader filter (plan §9.4, §12.1): 16x-oversampled (0-65520) -> 7-bit
 * scaling, endpoint snap, invert, hysteresis at step boundaries, and the
 * audio-taper fader. */
#include <stdbool.h>
#include <stdint.h>

#include "app_config.h"
#include "pot_filter.h"
#include "test_rng.h"
#include "unity.h"

#define OVS POT_FILTER_OVERSAMPLING
#define H   POT_HYSTERESIS_LSB
#define END POT_ENDPOINT_LSB
#define MAX POT_FILTER_RAW_MAX

static PotFilter filter;

void setUp(void)
{
    PotFilter_Init(&filter, false, POT_TAPER_LINEAR, H, END);
}

void tearDown(void)
{
}

/* Feeds raw from `from` to `to` one LSB at a time and checks that the output
 * moves one step at a time in the sweep's direction (reversed when inverted). Returns the last
 * value. */
static uint8_t sweep(uint16_t from, uint16_t to)
{
    const int dir = to >= from ? 1 : -1;
    const int value_dir = filter.invert != 0u ? -dir : dir;
    uint8_t last = PotFilter_Update(&filter, from);
    for (int32_t raw = from; raw != (int32_t)to + dir; raw += dir) {
        const uint8_t value = PotFilter_Update(&filter, (uint16_t)raw);
        const int step = (int)value - (int)last;
        TEST_ASSERT_TRUE_MESSAGE(step * value_dir >= 0, "value moved against the sweep");
        TEST_ASSERT_TRUE_MESSAGE(step * value_dir <= 1, "value skipped a step");
        last = value;
    }
    return last;
}

/* Number of times the output changes over n samples of center +- amplitude. */
static unsigned changes_under_noise(uint16_t center, uint16_t amplitude, unsigned n, uint32_t seed)
{
    TestRng rng;
    TestRng_Seed(&rng, seed);
    unsigned changes = 0;
    uint8_t last = filter.value;
    for (unsigned i = 0; i < n; i++) {
        int32_t raw =
            (int32_t)center - amplitude + (int32_t)TestRng_Below(&rng, 2u * amplitude + 1u);
        raw = raw < 0 ? 0 : (raw > (int32_t)MAX ? (int32_t)MAX : raw);
        const uint8_t value = PotFilter_Update(&filter, (uint16_t)raw);
        if (value != last) {
            changes++;
            last = value;
        }
    }
    return changes;
}

/* ---- Scaling ---- */

static void test_scale_hits_every_value_in_equal_steps(void)
{
    unsigned width[POT_FILTER_VALUE_MAX + 1u] = {0};
    uint8_t last = 0;
    for (uint32_t raw = 0; raw <= MAX; raw++) {
        const uint8_t value = PotFilter_Scale(&filter, (uint16_t)raw);
        TEST_ASSERT_TRUE(value >= last);
        TEST_ASSERT_TRUE((unsigned)(value - last) <= 1u);
        width[value]++;
        last = value;
    }
    /* Inner steps are within one LSB of each other; the ends add their zones. */
    for (unsigned v = 1; v < POT_FILTER_VALUE_MAX; v++) {
        TEST_ASSERT_UINT_WITHIN(1u, width[1], width[v]);
    }
    TEST_ASSERT_TRUE(width[0] > END);
    TEST_ASSERT_TRUE(width[POT_FILTER_VALUE_MAX] > END);
}

static void test_endpoint_zones_read_as_0_and_127(void)
{
    TEST_ASSERT_EQUAL_UINT8(0u, PotFilter_Scale(&filter, 0u));
    TEST_ASSERT_EQUAL_UINT8(0u, PotFilter_Scale(&filter, END));
    TEST_ASSERT_EQUAL_UINT8(POT_FILTER_VALUE_MAX, PotFilter_Scale(&filter, MAX - END));
    TEST_ASSERT_EQUAL_UINT8(POT_FILTER_VALUE_MAX, PotFilter_Scale(&filter, MAX));
    TEST_ASSERT_EQUAL_UINT8(64u, PotFilter_Scale(&filter, (MAX + OVS) / 2u));
}

/* ---- Update ---- */

static void test_first_sample_sets_the_value_directly(void)
{
    TEST_ASSERT_EQUAL_UINT8(64u, PotFilter_Update(&filter, (MAX + OVS) / 2u));
}

static void test_out_of_range_samples_are_clamped(void)
{
    TEST_ASSERT_EQUAL_UINT8(POT_FILTER_VALUE_MAX, PotFilter_Update(&filter, 0xFFFFu));
}

static void test_slow_sweeps_cover_0_to_127_without_gaps(void)
{
    TEST_ASSERT_EQUAL_UINT8(0u, PotFilter_Update(&filter, 0u));
    TEST_ASSERT_EQUAL_UINT8(POT_FILTER_VALUE_MAX, sweep(0u, MAX));
    TEST_ASSERT_EQUAL_UINT8(0u, sweep(MAX, 0u));
}

static void test_a_fast_turn_moves_at_once(void)
{
    PotFilter_Update(&filter, 0u);
    TEST_ASSERT_EQUAL_UINT8(POT_FILTER_VALUE_MAX, PotFilter_Update(&filter, MAX));
    TEST_ASSERT_EQUAL_UINT8(0u, PotFilter_Update(&filter, 0u));
}

static void test_endpoints_are_reachable_and_stable_under_noise(void)
{
    sweep(MAX / 2u, MAX);
    TEST_ASSERT_EQUAL_UINT8(POT_FILTER_VALUE_MAX, filter.value);
    TEST_ASSERT_EQUAL_UINT(0u, changes_under_noise(MAX - END / 2u, END / 2u, 10000u, 1u));

    sweep(MAX / 2u, 0u);
    TEST_ASSERT_EQUAL_UINT8(0u, filter.value);
    TEST_ASSERT_EQUAL_UINT(0u, changes_under_noise(END / 2u, END / 2u, 10000u, 2u));
}

static void test_invert_reverses_the_travel(void)
{
    PotFilter_Init(&filter, true, POT_TAPER_LINEAR, H, END);
    TEST_ASSERT_EQUAL_UINT8(POT_FILTER_VALUE_MAX, PotFilter_Update(&filter, 0u));
    TEST_ASSERT_EQUAL_UINT8(0u, PotFilter_Update(&filter, MAX));
    TEST_ASSERT_EQUAL_UINT8(POT_FILTER_VALUE_MAX, sweep(MAX, 0u));
}

/* ---- Hysteresis ---- */

/* Every step boundary, reached by a slow sweep from either side, then held
 * with noise of +-H: the value may settle once, but never flickers. */
static void test_noise_of_hysteresis_size_never_flickers_on_a_boundary(void)
{
    const uint16_t lead = 100u * OVS;
    for (uint32_t edge = 1; edge <= MAX; edge++) {
        if (PotFilter_Scale(&filter, (uint16_t)edge) ==
            PotFilter_Scale(&filter, (uint16_t)(edge - 1u))) {
            continue;
        }
        for (unsigned side = 0; side < 2u; side++) {
            const uint16_t start = side == 0u ? (uint16_t)(edge > lead ? edge - lead : 0u)
                                              : (uint16_t)(edge + lead < MAX ? edge + lead : MAX);
            PotFilter_Init(&filter, false, POT_TAPER_LINEAR, H, END);
            sweep(start, (uint16_t)edge);
            TEST_ASSERT_TRUE_MESSAGE(changes_under_noise((uint16_t)edge, H, 500u, edge) <= 1u,
                                     "value flickered on a step boundary");
        }
    }
}

static void test_held_still_gives_one_value(void)
{
    PotFilter_Update(&filter, 2000u * OVS);
    TEST_ASSERT_EQUAL_UINT(0u, changes_under_noise(2000u * OVS, H, 10000u, 3u));
}

/* The same noise without hysteresis does flicker, so the test above has teeth. */
static void test_without_hysteresis_a_boundary_flickers(void)
{
    PotFilter_Init(&filter, false, POT_TAPER_LINEAR, 0u, END);
    uint16_t edge = 2000u * OVS;
    while (PotFilter_Scale(&filter, edge) == PotFilter_Scale(&filter, (uint16_t)(edge - 1u))) {
        edge++;
    }
    PotFilter_Update(&filter, edge);
    TEST_ASSERT_TRUE(changes_under_noise(edge, H, 500u, 4u) > 10u);
}

/* ---- Audio taper ---- */

/* 3 12-bit LSBs (48 oversampled counts) of raw ADC noise that POT_TAPER_HYSTERESIS_LSB covers. */
#define TAPER_RAW_NOISE POT_TAPER_HYSTERESIS_LSB

static void use_audio_taper(bool invert)
{
    PotFilter_Init(&filter, invert, POT_TAPER_AUDIO, POT_TAPER_HYSTERESIS_LSB,
                   POT_TAPER_ENDPOINT_LSB);
}

static void test_audio_taper_puts_the_curve_back_on_travel(void)
{
    TEST_ASSERT_EQUAL_UINT16(0u, PotFilter_AudioToLinear(0u));
    TEST_ASSERT_EQUAL_UINT16(MAX, PotFilter_AudioToLinear(MAX));
    TEST_ASSERT_EQUAL_UINT16(MAX, PotFilter_AudioToLinear(0xFFFFu));
    /* 15% of full scale is mid-travel; 4.44% and 40.15% are the quarters. */
    TEST_ASSERT_EQUAL_UINT16(1024u * OVS, PotFilter_AudioToLinear(2907u));
    TEST_ASSERT_EQUAL_UINT16(2048u * OVS, PotFilter_AudioToLinear(9828u));
    TEST_ASSERT_EQUAL_UINT16(3072u * OVS, PotFilter_AudioToLinear(26303u));
}

static void test_audio_taper_is_monotonic(void)
{
    uint16_t last = 0;
    for (uint32_t raw = 0; raw <= MAX; raw++) {
        const uint16_t travel = PotFilter_AudioToLinear((uint16_t)raw);
        TEST_ASSERT_TRUE(travel >= last);
        last = travel;
    }
}

static void test_audio_taper_fader_reads_64_at_mid_travel(void)
{
    use_audio_taper(false);
    TEST_ASSERT_EQUAL_UINT8(64u, PotFilter_Update(&filter, 9828u));
    use_audio_taper(true);
    TEST_ASSERT_EQUAL_UINT8(64u, PotFilter_Update(&filter, MAX - 9828u));
}

static void test_audio_taper_fader_reaches_zero_with_end_resistance_offset(void)
{
    /* Even with 16 12-bit LSBs (256 oversampled counts) of end-tab / wiper
     * offset from the rail, the bottom of the fader still reaches 0. */
    use_audio_taper(false);
    TEST_ASSERT_EQUAL_UINT8(0u, PotFilter_Update(&filter, 16u * OVS));
    sweep(MAX / 2u, 16u * OVS);
    TEST_ASSERT_EQUAL_UINT8(0u, filter.value);
}

static void test_audio_taper_fader_sweeps_0_to_127_without_gaps(void)
{
    use_audio_taper(false);
    TEST_ASSERT_EQUAL_UINT8(0u, PotFilter_Update(&filter, 0u));
    TEST_ASSERT_EQUAL_UINT8(POT_FILTER_VALUE_MAX, sweep(0u, MAX));
    TEST_ASSERT_EQUAL_UINT8(0u, sweep(MAX, 0u));
}

/* Every step boundary, held with +-TAPER_RAW_NOISE of raw noise: the taper
 * stretches that noise most at the slow end, and the value still never flickers. */
static void test_audio_taper_fader_ignores_raw_noise_on_every_boundary(void)
{
    const uint16_t lead = 100u * OVS;
    use_audio_taper(false);
    for (uint32_t edge = 1; edge <= MAX; edge++) {
        if (PotFilter_Scale(&filter, PotFilter_AudioToLinear((uint16_t)edge)) ==
            PotFilter_Scale(&filter, PotFilter_AudioToLinear((uint16_t)(edge - 1u)))) {
            continue;
        }
        for (unsigned side = 0; side < 2u; side++) {
            const uint16_t start = side == 0u ? (uint16_t)(edge > lead ? edge - lead : 0u)
                                              : (uint16_t)(edge + lead < MAX ? edge + lead : MAX);
            use_audio_taper(false);
            sweep(start, (uint16_t)edge);
            TEST_ASSERT_TRUE_MESSAGE(
                changes_under_noise((uint16_t)edge, TAPER_RAW_NOISE, 500u, edge) <= 1u,
                "tapered value flickered on a step boundary");
        }
    }
}

int main(void)
{
    UNITY_BEGIN();
    RUN_TEST(test_scale_hits_every_value_in_equal_steps);
    RUN_TEST(test_endpoint_zones_read_as_0_and_127);
    RUN_TEST(test_first_sample_sets_the_value_directly);
    RUN_TEST(test_out_of_range_samples_are_clamped);
    RUN_TEST(test_slow_sweeps_cover_0_to_127_without_gaps);
    RUN_TEST(test_a_fast_turn_moves_at_once);
    RUN_TEST(test_endpoints_are_reachable_and_stable_under_noise);
    RUN_TEST(test_invert_reverses_the_travel);
    RUN_TEST(test_noise_of_hysteresis_size_never_flickers_on_a_boundary);
    RUN_TEST(test_held_still_gives_one_value);
    RUN_TEST(test_without_hysteresis_a_boundary_flickers);
    RUN_TEST(test_audio_taper_puts_the_curve_back_on_travel);
    RUN_TEST(test_audio_taper_is_monotonic);
    RUN_TEST(test_audio_taper_fader_reads_64_at_mid_travel);
    RUN_TEST(test_audio_taper_fader_reaches_zero_with_end_resistance_offset);
    RUN_TEST(test_audio_taper_fader_sweeps_0_to_127_without_gaps);
    RUN_TEST(test_audio_taper_fader_ignores_raw_noise_on_every_boundary);
    return UNITY_END();
}
