/* Encoder accumulator (plan §8.5 rule 3, §12.1): detent division with
 * remainder, 16-bit counter wrap both ways, invert, consume, running total. */
#include <stdbool.h>
#include <stdint.h>

#include "board_pins.h"
#include "encoder_accum.h"
#include "test_rng.h"
#include "unity.h"

#define CPD ENC_COUNTS_PER_DETENT

static EncoderAccum acc;

void setUp(void)
{
    EncoderAccum_Init(&acc, CPD, false, 0u);
}

void tearDown(void)
{
}

static void test_counts_per_detent_is_two(void)
{
    TEST_ASSERT_EQUAL_UINT(2u, ENC_COUNTS_PER_DETENT); /* EC11E18244AU, ADR 0002 */
}

static void test_detents_divide_with_the_remainder_kept(void)
{
    EncoderAccum_AddCounts(&acc, 1);
    TEST_ASSERT_EQUAL_INT32(0, EncoderAccum_Pending(&acc));
    EncoderAccum_AddCounts(&acc, 1);
    TEST_ASSERT_EQUAL_INT32(1, EncoderAccum_Pending(&acc));
    EncoderAccum_AddCounts(&acc, 5);
    TEST_ASSERT_EQUAL_INT32(3, EncoderAccum_Pending(&acc));
    EncoderAccum_AddCounts(&acc, 1); /* the carried half detent completes */
    TEST_ASSERT_EQUAL_INT32(4, EncoderAccum_Pending(&acc));
}

static void test_negative_counts_and_half_detents_back_and_forth(void)
{
    EncoderAccum_AddCounts(&acc, -3);
    TEST_ASSERT_EQUAL_INT32(-1, EncoderAccum_Pending(&acc));
    EncoderAccum_AddCounts(&acc, 1); /* back to the detent: nothing */
    TEST_ASSERT_EQUAL_INT32(-1, EncoderAccum_Pending(&acc));
    for (unsigned i = 0; i < 100u; i++) { /* jiggle half a detent */
        EncoderAccum_AddCounts(&acc, 1);
        EncoderAccum_AddCounts(&acc, -1);
    }
    TEST_ASSERT_EQUAL_INT32(-1, EncoderAccum_Pending(&acc));
}

static void test_counter_wraps_both_ways(void)
{
    EncoderAccum_Init(&acc, CPD, false, 0xFFFCu);
    EncoderAccum_UpdateCounter(&acc, 0x0002u); /* +6 across the wrap */
    TEST_ASSERT_EQUAL_INT32(3, EncoderAccum_Pending(&acc));
    EncoderAccum_UpdateCounter(&acc, 0xFFFAu); /* -8 back across it */
    TEST_ASSERT_EQUAL_INT32(-1, EncoderAccum_Pending(&acc));
    EncoderAccum_UpdateCounter(&acc, 0xFFFAu);
    TEST_ASSERT_EQUAL_INT32(-1, EncoderAccum_Pending(&acc));
}

static void test_largest_counter_steps(void)
{
    EncoderAccum_UpdateCounter(&acc, 0x7FFEu);
    TEST_ASSERT_EQUAL_INT32(0x7FFE / 2, EncoderAccum_Pending(&acc));
    EncoderAccum_Init(&acc, CPD, false, 0u);
    EncoderAccum_UpdateCounter(&acc, 0x8000u); /* read as -32768 */
    TEST_ASSERT_EQUAL_INT32(-0x8000 / 2, EncoderAccum_Pending(&acc));
}

static void test_invert_flips_the_sign(void)
{
    EncoderAccum_Init(&acc, CPD, true, 100u);
    EncoderAccum_UpdateCounter(&acc, 110u);
    TEST_ASSERT_EQUAL_INT32(-5, EncoderAccum_Pending(&acc));
    EncoderAccum_AddCounts(&acc, -4);
    TEST_ASSERT_EQUAL_INT32(-3, EncoderAccum_Pending(&acc));
    TEST_ASSERT_EQUAL_INT16(-3, EncoderAccum_Total(&acc));
}

static void test_consume_leaves_the_rest_pending(void)
{
    EncoderAccum_AddCounts(&acc, 2 * 200);
    EncoderAccum_Consume(&acc, 127);
    TEST_ASSERT_EQUAL_INT32(73, EncoderAccum_Pending(&acc));
    EncoderAccum_AddCounts(&acc, -2 * 100);
    TEST_ASSERT_EQUAL_INT32(-27, EncoderAccum_Pending(&acc));
    EncoderAccum_Consume(&acc, -27);
    TEST_ASSERT_EQUAL_INT32(0, EncoderAccum_Pending(&acc));
}

static void test_total_counts_every_detent_and_wraps(void)
{
    EncoderAccum_AddCounts(&acc, 2 * 10);
    EncoderAccum_Consume(&acc, 10); /* sending does not change the total */
    TEST_ASSERT_EQUAL_INT16(10, EncoderAccum_Total(&acc));
    EncoderAccum_AddCounts(&acc, 2 * 32757); /* 10 + 32757 = 32767 */
    TEST_ASSERT_EQUAL_INT16(32767, EncoderAccum_Total(&acc));
    EncoderAccum_AddCounts(&acc, 2);
    TEST_ASSERT_EQUAL_INT16(-32768, EncoderAccum_Total(&acc));
    EncoderAccum_AddCounts(&acc, -2);
    TEST_ASSERT_EQUAL_INT16(32767, EncoderAccum_Total(&acc));
}

/* A free-running 16-bit counter read at random intervals, wrapping many
 * times: no count is ever lost, and at every detent (an even count) pending
 * is exactly the true movement. */
static void test_random_counter_reads_track_the_true_movement(void)
{
    TestRng rng;
    TestRng_Seed(&rng, 0xE11C0DE5u);
    int32_t position = 0;
    EncoderAccum_Init(&acc, CPD, false, 0u);
    for (unsigned i = 0; i < 100000u; i++) {
        position += (int32_t)TestRng_Below(&rng, 401u) - 200;
        EncoderAccum_UpdateCounter(&acc, (uint16_t)(uint32_t)position);
        TEST_ASSERT_EQUAL_INT32(position, EncoderAccum_Pending(&acc) * 2 + acc.remainder);
        TEST_ASSERT_TRUE(acc.remainder > -2 && acc.remainder < 2);
        if (position % 2 == 0) {
            TEST_ASSERT_EQUAL_INT32(position / 2, EncoderAccum_Pending(&acc));
        }
    }
}

int main(void)
{
    UNITY_BEGIN();
    RUN_TEST(test_counts_per_detent_is_two);
    RUN_TEST(test_detents_divide_with_the_remainder_kept);
    RUN_TEST(test_negative_counts_and_half_detents_back_and_forth);
    RUN_TEST(test_counter_wraps_both_ways);
    RUN_TEST(test_largest_counter_steps);
    RUN_TEST(test_invert_flips_the_sign);
    RUN_TEST(test_consume_leaves_the_rest_pending);
    RUN_TEST(test_total_counts_every_detent_and_wraps);
    RUN_TEST(test_random_counter_reads_track_the_true_movement);
    return UNITY_END();
}
