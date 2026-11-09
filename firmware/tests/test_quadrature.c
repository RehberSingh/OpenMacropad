/* Quadrature decoder (plan §9.5, §12.1): all 16 transitions, both
 * directions, invalid transitions ignored, bounce patterns. */
#include <stdbool.h>
#include <stdint.h>

#include "quadrature.h"
#include "test_rng.h"
#include "unity.h"

static QuadDec dec;

void setUp(void)
{
    QuadDec_Init(&dec, false, false);
}

void tearDown(void)
{
}

/* Gray-code positions when A leads B: index i is the state after i steps. */
static const uint8_t forward[4] = {0u /* 00 */, 2u /* 10 */, 3u /* 11 */, 1u /* 01 */};

static int8_t step_to(uint8_t state)
{
    return QuadDec_Step(&dec, (state & 2u) != 0u, (state & 1u) != 0u);
}

static void test_all_16_transitions(void)
{
    /* expected[from][to], states written as (A << 1) | B. */
    static const int8_t expected[4][4] = {
        {0, -1, +1, 0}, /* from 00 */
        {+1, 0, 0, -1}, /* from 01 */
        {-1, 0, 0, +1}, /* from 10 */
        {0, +1, -1, 0}, /* from 11 */
    };
    for (uint8_t from = 0; from < 4u; from++) {
        for (uint8_t to = 0; to < 4u; to++) {
            QuadDec_Init(&dec, (from & 2u) != 0u, (from & 1u) != 0u);
            TEST_ASSERT_EQUAL_INT8(expected[from][to], step_to(to));
        }
    }
}

static void test_a_leading_counts_up_and_b_leading_counts_down(void)
{
    int32_t sum = 0;
    for (unsigned i = 1; i <= 4u * 18u; i++) { /* one turn of an EC11E: 18 cycles */
        sum += step_to(forward[i % 4u]);
    }
    TEST_ASSERT_EQUAL_INT32(72, sum);
    for (unsigned i = 4u * 18u; i-- > 0u;) {
        sum += step_to(forward[i % 4u]);
    }
    TEST_ASSERT_EQUAL_INT32(0, sum);
}

static void test_invalid_transitions_count_zero_and_resync(void)
{
    TEST_ASSERT_EQUAL_INT8(0, step_to(3u));  /* 00 -> 11: both pins at once */
    TEST_ASSERT_EQUAL_INT8(+1, step_to(1u)); /* from 11, decoding resumes */
    TEST_ASSERT_EQUAL_INT8(0, step_to(2u));  /* 01 -> 10 */
    TEST_ASSERT_EQUAL_INT8(-1, step_to(0u));
}

static void test_repeated_levels_count_zero(void)
{
    TEST_ASSERT_EQUAL_INT8(0, step_to(0u));
    TEST_ASSERT_EQUAL_INT8(+1, step_to(2u));
    TEST_ASSERT_EQUAL_INT8(0, step_to(2u));
}

/* Contact bounce: one pin chatters while the other is steady. Every bounce
 * adds and removes the same step, so the net is the clean movement. */
static void test_bounce_on_one_pin_nets_to_the_clean_step(void)
{
    int32_t sum = 0;
    for (unsigned i = 0; i < 7u; i++) { /* A chatters 00 <-> 10, ends high */
        sum += step_to(2u);
        sum += step_to(0u);
    }
    sum += step_to(2u);
    TEST_ASSERT_EQUAL_INT32(1, sum);
}

/* Seeded random walk of the real shaft with random bounce on every edge: the
 * decoder's sum always equals the true position. */
static void test_random_walk_with_bounce_tracks_the_true_position(void)
{
    TestRng rng;
    TestRng_Seed(&rng, 0x6E0C0DE6u);
    int32_t position = 0;
    int32_t sum = 0;
    for (unsigned i = 0; i < 100000u; i++) {
        const int32_t move = TestRng_Below(&rng, 2u) == 0u ? 1 : -1;
        const uint8_t before = forward[(uint32_t)position & 3u];
        position += move;
        const uint8_t after = forward[(uint32_t)position & 3u];
        for (unsigned b = TestRng_Below(&rng, 4u); b > 0u; b--) {
            sum += step_to(after);
            sum += step_to(before);
        }
        sum += step_to(after);
        TEST_ASSERT_EQUAL_INT32(position, sum);
    }
}

int main(void)
{
    UNITY_BEGIN();
    RUN_TEST(test_all_16_transitions);
    RUN_TEST(test_a_leading_counts_up_and_b_leading_counts_down);
    RUN_TEST(test_invalid_transitions_count_zero_and_resync);
    RUN_TEST(test_repeated_levels_count_zero);
    RUN_TEST(test_bounce_on_one_pin_nets_to_the_clean_step);
    RUN_TEST(test_random_walk_with_bounce_tracks_the_true_position);
    return UNITY_END();
}
