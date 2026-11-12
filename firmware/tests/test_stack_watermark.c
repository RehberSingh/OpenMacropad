/* Stack high-water mark by painting (plan §9.11). */
#include <stddef.h>
#include <stdint.h>

#include "stack_watermark.h"
#include "unity.h"

#define WORDS 64u

static uint32_t ram[WORDS];
static StackWatermark mark;

/* Paints everything, then marks the top `used` words as stack in use. */
static void paint(size_t used)
{
    for (size_t i = 0; i < WORDS; i++) {
        ram[i] = i < WORDS - used ? STACK_WATERMARK_PATTERN : 0x20001234u;
    }
}

/* Enough steps for one full pass whatever the step size. */
static void settle(size_t step_words)
{
    for (size_t i = 0; i < 2u * WORDS; i++) {
        StackWatermark_Step(&mark, step_words);
    }
}

void setUp(void)
{
    paint(4u);
    StackWatermark_Init(&mark, ram, WORDS);
}

void tearDown(void)
{
}

static void test_nothing_found_before_the_first_step(void)
{
    TEST_ASSERT_EQUAL_UINT32(0u, StackWatermark_UsedBytes(&mark));
}

static void test_finds_the_stack_in_use_at_boot(void)
{
    settle(8u);
    TEST_ASSERT_EQUAL_UINT32(4u * sizeof(uint32_t), StackWatermark_UsedBytes(&mark));
}

static void test_a_deeper_call_moves_the_mark_down(void)
{
    settle(8u);
    ram[WORDS - 20u] = 0u; /* a deep frame came and went */
    settle(8u);
    TEST_ASSERT_EQUAL_UINT32(20u * sizeof(uint32_t), StackWatermark_UsedBytes(&mark));
}

static void test_painted_words_inside_a_frame_do_not_hide_its_depth(void)
{
    /* A frame whose array was only partly written: the lowest word counts. */
    settle(8u);
    ram[WORDS - 30u] = 7u;
    settle(8u);
    TEST_ASSERT_EQUAL_UINT32(30u * sizeof(uint32_t), StackWatermark_UsedBytes(&mark));
}

static void test_the_mark_never_moves_back_up(void)
{
    ram[WORDS - 10u] = 0u;
    settle(8u);
    ram[WORDS - 10u] = STACK_WATERMARK_PATTERN; /* only a repaint could do this */
    settle(8u);
    TEST_ASSERT_EQUAL_UINT32(10u * sizeof(uint32_t), StackWatermark_UsedBytes(&mark));
}

static void test_each_step_checks_at_most_its_budget(void)
{
    ram[WORDS - 10u] = 0u; /* index 54 */
    for (unsigned i = 0; i < 6u; i++) {
        StackWatermark_Step(&mark, 9u); /* 54 words checked, none used yet */
    }
    TEST_ASSERT_EQUAL_UINT32(0u, StackWatermark_UsedBytes(&mark));
    StackWatermark_Step(&mark, 1u);
    TEST_ASSERT_EQUAL_UINT32(10u * sizeof(uint32_t), StackWatermark_UsedBytes(&mark));
}

static void test_an_overflow_to_the_bottom_reads_as_the_whole_region(void)
{
    ram[0] = 0u;
    settle(1u);
    TEST_ASSERT_EQUAL_UINT32(WORDS * sizeof(uint32_t), StackWatermark_UsedBytes(&mark));
    settle(1u); /* and stepping on from there is harmless */
    TEST_ASSERT_EQUAL_UINT32(WORDS * sizeof(uint32_t), StackWatermark_UsedBytes(&mark));
}

int main(void)
{
    UNITY_BEGIN();
    RUN_TEST(test_nothing_found_before_the_first_step);
    RUN_TEST(test_finds_the_stack_in_use_at_boot);
    RUN_TEST(test_a_deeper_call_moves_the_mark_down);
    RUN_TEST(test_painted_words_inside_a_frame_do_not_hide_its_depth);
    RUN_TEST(test_the_mark_never_moves_back_up);
    RUN_TEST(test_each_step_checks_at_most_its_budget);
    RUN_TEST(test_an_overflow_to_the_bottom_reads_as_the_whole_region);
    return UNITY_END();
}
