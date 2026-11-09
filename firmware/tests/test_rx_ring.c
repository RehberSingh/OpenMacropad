/* Timestamped RX ring (shared, used by both UART drivers). */
#include <stdbool.h>
#include <stdint.h>

#include "rx_ring.h"
#include "unity.h"

#define CAPACITY 8u

static volatile uint8_t bytes[CAPACITY];
static volatile uint32_t times[CAPACITY];
static RxRing ring;

void setUp(void)
{
    TEST_ASSERT_TRUE(RxRing_Init(&ring, bytes, times, CAPACITY));
}

void tearDown(void)
{
}

static void test_rejects_bad_capacities(void)
{
    RxRing r;
    TEST_ASSERT_FALSE(RxRing_Init(&r, bytes, times, 0u));
    TEST_ASSERT_FALSE(RxRing_Init(&r, bytes, times, 1u));
    TEST_ASSERT_FALSE(RxRing_Init(&r, bytes, times, 6u));
    TEST_ASSERT_TRUE(RxRing_Init(&r, bytes, times, 2u));
}

static void test_fifo_order_with_timestamps(void)
{
    for (uint8_t i = 0; i < 5u; i++) {
        RxRing_Push(&ring, (uint8_t)(0x10u + i), 1000u + i);
    }
    TEST_ASSERT_EQUAL_UINT16(5u, RxRing_Count(&ring));
    for (uint8_t i = 0; i < 5u; i++) {
        uint8_t b;
        uint32_t t;
        TEST_ASSERT_TRUE(RxRing_Pop(&ring, &b, &t));
        TEST_ASSERT_EQUAL_HEX8(0x10u + i, b);
        TEST_ASSERT_EQUAL_UINT32(1000u + i, t);
    }
    uint8_t b;
    uint32_t t;
    TEST_ASSERT_FALSE(RxRing_Pop(&ring, &b, &t));
}

static void test_full_ring_drops_new_bytes_and_counts_them(void)
{
    for (uint8_t i = 0; i < CAPACITY + 3u; i++) {
        RxRing_Push(&ring, i, i);
    }
    TEST_ASSERT_EQUAL_UINT16(CAPACITY, RxRing_Count(&ring));
    TEST_ASSERT_EQUAL_UINT32(3u, ring.overflows);
    uint8_t b;
    uint32_t t;
    TEST_ASSERT_TRUE(RxRing_Pop(&ring, &b, &t));
    TEST_ASSERT_EQUAL_UINT8(0u, b); /* the oldest bytes are kept */
}

static void test_indices_wrap_past_16_bits(void)
{
    uint8_t b;
    uint32_t t;
    for (uint32_t i = 0; i < 70000u; i++) {
        RxRing_Push(&ring, (uint8_t)i, i);
        TEST_ASSERT_TRUE(RxRing_Pop(&ring, &b, &t));
        TEST_ASSERT_EQUAL_UINT8((uint8_t)i, b);
        TEST_ASSERT_EQUAL_UINT32(i, t);
    }
    TEST_ASSERT_EQUAL_UINT16(0u, RxRing_Count(&ring));
    TEST_ASSERT_EQUAL_UINT32(0u, ring.overflows);
}

static void test_clear_discards_everything(void)
{
    RxRing_Push(&ring, 1u, 1u);
    RxRing_Push(&ring, 2u, 2u);
    RxRing_Clear(&ring);
    TEST_ASSERT_EQUAL_UINT16(0u, RxRing_Count(&ring));
    RxRing_Push(&ring, 3u, 3u);
    uint8_t b;
    uint32_t t;
    TEST_ASSERT_TRUE(RxRing_Pop(&ring, &b, &t));
    TEST_ASSERT_EQUAL_UINT8(3u, b);
}

int main(void)
{
    UNITY_BEGIN();
    RUN_TEST(test_rejects_bad_capacities);
    RUN_TEST(test_fifo_order_with_timestamps);
    RUN_TEST(test_full_ring_drops_new_bytes_and_counts_them);
    RUN_TEST(test_indices_wrap_past_16_bits);
    RUN_TEST(test_clear_discards_everything);
    return UNITY_END();
}
