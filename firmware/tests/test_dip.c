/* DIP mapping (plan D11, §9.6, §12.1). */
#include <stdint.h>

#include "dip.h"
#include "unity.h"

void setUp(void)
{
}

void tearDown(void)
{
}

static void test_raw_0_is_address_16(void)
{
    TEST_ASSERT_EQUAL_UINT8(16u, Dip_AddressFromRaw(0u));
}

static void test_raw_1_to_15_map_to_themselves(void)
{
    for (uint8_t raw = 1; raw <= 15u; raw++) {
        TEST_ASSERT_EQUAL_UINT8(raw, Dip_AddressFromRaw(raw));
    }
}

static void test_active_low_inversion(void)
{
    /* All pins HIGH (pull-ups, every switch OFF) -> raw 0 -> address 16. */
    TEST_ASSERT_EQUAL_UINT8(0u, Dip_RawFromLevels(0x0Fu));
    TEST_ASSERT_EQUAL_UINT8(16u, Dip_AddressFromLevels(0x0Fu));
    /* All switches ON -> raw 15. */
    TEST_ASSERT_EQUAL_UINT8(15u, Dip_RawFromLevels(0x00u));
    /* Only bit 0 ON (PB9 LOW) -> raw 1. */
    TEST_ASSERT_EQUAL_UINT8(1u, Dip_RawFromLevels(0x0Eu));
    /* Only bit 3 ON (PB6 LOW) -> raw 8. */
    TEST_ASSERT_EQUAL_UINT8(8u, Dip_RawFromLevels(0x07u));
}

static void test_every_level_pattern(void)
{
    for (uint8_t levels = 0; levels < 16u; levels++) {
        const uint8_t raw = (uint8_t)(15u - levels);
        TEST_ASSERT_EQUAL_UINT8(raw, Dip_RawFromLevels(levels));
        TEST_ASSERT_EQUAL_UINT8(raw == 0u ? 16u : raw, Dip_AddressFromLevels(levels));
    }
}

static void test_upper_bits_are_ignored(void)
{
    TEST_ASSERT_EQUAL_UINT8(Dip_RawFromLevels(0x05u), Dip_RawFromLevels(0xF5u));
    TEST_ASSERT_EQUAL_UINT8(16u, Dip_AddressFromRaw(0x10u));
}

int main(void)
{
    UNITY_BEGIN();
    RUN_TEST(test_raw_0_is_address_16);
    RUN_TEST(test_raw_1_to_15_map_to_themselves);
    RUN_TEST(test_active_low_inversion);
    RUN_TEST(test_every_level_pattern);
    RUN_TEST(test_upper_bits_are_ignored);
    return UNITY_END();
}
