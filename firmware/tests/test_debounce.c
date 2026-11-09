/* Debounce and sticky-press latch (plan §8.5 rule 1, §9.3, §12.1). */
#include <stdint.h>

#include "debounce.h"
#include "unity.h"

#define SAMPLES 5u
#define KEY0    0x0001u
#define KEY7    0x0080u
#define ALL     0xFFFFu

static Debounce db;

void setUp(void)
{
    Debounce_Init(&db, SAMPLES);
}

void tearDown(void)
{
}

static void sample(uint16_t raw, unsigned times)
{
    for (unsigned i = 0; i < times; i++) {
        Debounce_Sample(&db, raw);
    }
}

static void test_starts_released_and_idle(void)
{
    TEST_ASSERT_EQUAL_HEX16(0u, Debounce_Stable(&db));
    TEST_ASSERT_EQUAL_HEX16(0u, Debounce_Due(&db));
    sample(0u, 100u);
    TEST_ASSERT_EQUAL_HEX16(0u, Debounce_Due(&db));
}

static void test_clean_press_and_release_need_exactly_five_samples(void)
{
    sample(KEY0, SAMPLES - 1u);
    TEST_ASSERT_EQUAL_HEX16(0u, Debounce_Stable(&db));
    TEST_ASSERT_EQUAL_HEX16(0u, Debounce_Due(&db));
    sample(KEY0, 1u);
    TEST_ASSERT_EQUAL_HEX16(KEY0, Debounce_Stable(&db));
    TEST_ASSERT_EQUAL_HEX16(KEY0, Debounce_Due(&db));
    TEST_ASSERT_EQUAL_HEX16(KEY0, Debounce_DueValues(&db));
    Debounce_Ack(&db, KEY0);
    TEST_ASSERT_EQUAL_HEX16(0u, Debounce_Due(&db));

    sample(0u, SAMPLES - 1u);
    TEST_ASSERT_EQUAL_HEX16(KEY0, Debounce_Stable(&db));
    sample(0u, 1u);
    TEST_ASSERT_EQUAL_HEX16(0u, Debounce_Stable(&db));
    TEST_ASSERT_EQUAL_HEX16(KEY0, Debounce_Due(&db));
    TEST_ASSERT_EQUAL_HEX16(0u, Debounce_DueValues(&db)); /* release */
    Debounce_Ack(&db, KEY0);
    TEST_ASSERT_EQUAL_HEX16(0u, Debounce_Due(&db));
}

static void test_bounce_shorter_than_five_samples_is_ignored(void)
{
    /* Contact chatter: runs of 1-4 opposite samples, each broken by one agreeing sample. */
    for (unsigned run = 1; run < SAMPLES; run++) {
        sample(KEY0, run);
        sample(0u, 1u);
    }
    TEST_ASSERT_EQUAL_HEX16(0u, Debounce_Stable(&db));
    TEST_ASSERT_EQUAL_HEX16(0u, Debounce_Due(&db));

    /* The same while held: release chatter never produces a release. */
    sample(KEY0, SAMPLES);
    Debounce_Ack(&db, KEY0);
    for (unsigned run = 1; run < SAMPLES; run++) {
        sample(0u, run);
        sample(KEY0, 1u);
    }
    TEST_ASSERT_EQUAL_HEX16(KEY0, Debounce_Stable(&db));
    TEST_ASSERT_EQUAL_HEX16(0u, Debounce_Due(&db));
}

static void test_bouncy_press_settles_after_five_clean_samples(void)
{
    sample(KEY0, 2u);
    sample(0u, 1u);
    sample(KEY0, 3u);
    sample(0u, 1u);
    sample(KEY0, SAMPLES);
    TEST_ASSERT_EQUAL_HEX16(KEY0, Debounce_Stable(&db));
    TEST_ASSERT_EQUAL_HEX16(KEY0, Debounce_DueValues(&db));
}

static void test_tap_between_polls_gives_press_then_release(void)
{
    sample(KEY0, SAMPLES); /* pressed */
    sample(0u, SAMPLES);   /* released again before any poll */
    TEST_ASSERT_EQUAL_HEX16(0u, Debounce_Stable(&db));

    TEST_ASSERT_EQUAL_HEX16(KEY0, Debounce_Due(&db));
    TEST_ASSERT_EQUAL_HEX16(KEY0, Debounce_DueValues(&db)); /* first reply: press */
    Debounce_Ack(&db, KEY0);

    TEST_ASSERT_EQUAL_HEX16(KEY0, Debounce_Due(&db));
    TEST_ASSERT_EQUAL_HEX16(0u, Debounce_DueValues(&db)); /* second reply: release */
    Debounce_Ack(&db, KEY0);

    TEST_ASSERT_EQUAL_HEX16(0u, Debounce_Due(&db));
}

static void test_release_and_repress_between_polls_is_not_lost(void)
{
    sample(KEY0, SAMPLES);
    Debounce_Ack(&db, KEY0); /* hub knows it is held */
    sample(0u, SAMPLES);
    sample(KEY0, SAMPLES);
    TEST_ASSERT_EQUAL_HEX16(0u, Debounce_DueValues(&db) & KEY0); /* release first */
    TEST_ASSERT_EQUAL_HEX16(KEY0, Debounce_Due(&db));
    Debounce_Ack(&db, KEY0);
    TEST_ASSERT_EQUAL_HEX16(KEY0, Debounce_DueValues(&db)); /* then the new press */
    Debounce_Ack(&db, KEY0);
    TEST_ASSERT_EQUAL_HEX16(0u, Debounce_Due(&db));
}

static void test_unsent_reply_keeps_the_report(void)
{
    sample(KEY0, SAMPLES);
    sample(0u, SAMPLES);
    /* A reply was built but never sent: no ack, so nothing is lost. */
    TEST_ASSERT_EQUAL_HEX16(KEY0, Debounce_DueValues(&db));
    TEST_ASSERT_EQUAL_HEX16(KEY0, Debounce_DueValues(&db));
    Debounce_Ack(&db, KEY0);
    TEST_ASSERT_EQUAL_HEX16(0u, Debounce_DueValues(&db));
    TEST_ASSERT_EQUAL_HEX16(KEY0, Debounce_Due(&db));
}

static void test_ack_touches_only_the_inputs_sent(void)
{
    sample(KEY0 | KEY7, SAMPLES);
    Debounce_Ack(&db, KEY0);
    TEST_ASSERT_EQUAL_HEX16(KEY7, Debounce_Due(&db));
    Debounce_Ack(&db, KEY0); /* not due any more: ignored */
    TEST_ASSERT_EQUAL_HEX16(KEY7, Debounce_Due(&db));
    TEST_ASSERT_EQUAL_HEX16(KEY0, db.reported);
}

static void test_many_keys_at_once(void)
{
    sample(ALL, SAMPLES);
    TEST_ASSERT_EQUAL_HEX16(ALL, Debounce_Stable(&db));
    TEST_ASSERT_EQUAL_HEX16(ALL, Debounce_DueValues(&db));
    Debounce_Ack(&db, ALL);

    /* Half released, half still held: only the released ones are due. */
    sample(0x00FFu, SAMPLES);
    TEST_ASSERT_EQUAL_HEX16(0xFF00u, Debounce_Due(&db));
    TEST_ASSERT_EQUAL_HEX16(0u, Debounce_DueValues(&db));
}

static void test_inputs_debounce_independently(void)
{
    sample(KEY0, 3u);
    sample(KEY0 | KEY7, 2u); /* KEY0 reaches 5, KEY7 has 2 */
    TEST_ASSERT_EQUAL_HEX16(KEY0, Debounce_Stable(&db));
    sample(KEY0 | KEY7, 3u);
    TEST_ASSERT_EQUAL_HEX16(KEY0 | KEY7, Debounce_Stable(&db));
}

static void test_zero_samples_means_one(void)
{
    Debounce_Init(&db, 0u);
    sample(KEY0, 1u);
    TEST_ASSERT_EQUAL_HEX16(KEY0, Debounce_Stable(&db));
}

int main(void)
{
    UNITY_BEGIN();
    RUN_TEST(test_starts_released_and_idle);
    RUN_TEST(test_clean_press_and_release_need_exactly_five_samples);
    RUN_TEST(test_bounce_shorter_than_five_samples_is_ignored);
    RUN_TEST(test_bouncy_press_settles_after_five_clean_samples);
    RUN_TEST(test_tap_between_polls_gives_press_then_release);
    RUN_TEST(test_release_and_repress_between_polls_is_not_lost);
    RUN_TEST(test_unsent_reply_keeps_the_report);
    RUN_TEST(test_ack_touches_only_the_inputs_sent);
    RUN_TEST(test_many_keys_at_once);
    RUN_TEST(test_inputs_debounce_independently);
    RUN_TEST(test_zero_samples_means_one);
    return UNITY_END();
}
