/* CRC-16/CCITT-FALSE (plan §8.6, §12.1). */
#include <stddef.h>
#include <stdint.h>

#include "crc16.h"
#include "test_rng.h"
#include "unity.h"

static uint16_t reference_crc(const uint8_t *data, size_t len)
{
    uint16_t crc = 0xFFFFu;
    for (size_t i = 0; i < len; i++) {
        crc ^= (uint16_t)(data[i] << 8);
        for (int bit = 0; bit < 8; bit++) {
            crc = (crc & 0x8000u) ? (uint16_t)((crc << 1) ^ 0x1021u) : (uint16_t)(crc << 1);
        }
    }
    return crc;
}

void setUp(void)
{
}

void tearDown(void)
{
}

static void test_standard_check_vector(void)
{
    const uint8_t text[] = {'1', '2', '3', '4', '5', '6', '7', '8', '9'};
    TEST_ASSERT_EQUAL_HEX16(0x29B1u, Crc16_Compute(text, sizeof(text)));
}

static void test_empty_input_is_the_initial_value(void)
{
    TEST_ASSERT_EQUAL_HEX16(0xFFFFu, Crc16_Compute(NULL, 0));
}

static void test_single_bytes_match_bitwise_reference(void)
{
    /* Covers every table entry. */
    for (unsigned b = 0; b < 256u; b++) {
        const uint8_t byte = (uint8_t)b;
        TEST_ASSERT_EQUAL_HEX16(reference_crc(&byte, 1), Crc16_Compute(&byte, 1));
    }
}

static void test_incremental_equals_one_shot(void)
{
    TestRng rng;
    TestRng_Seed(&rng, 0xC0FFEEu);
    uint8_t data[100];
    for (size_t i = 0; i < sizeof(data); i++) {
        data[i] = TestRng_Byte(&rng);
    }

    for (size_t split = 0; split <= sizeof(data); split++) {
        uint16_t crc = Crc16_Update(CRC16_INIT, data, split);
        crc = Crc16_Update(crc, data + split, sizeof(data) - split);
        TEST_ASSERT_EQUAL_HEX16(Crc16_Compute(data, sizeof(data)), crc);
    }

    uint16_t bytewise = CRC16_INIT;
    for (size_t i = 0; i < sizeof(data); i++) {
        bytewise = Crc16_UpdateByte(bytewise, data[i]);
    }
    TEST_ASSERT_EQUAL_HEX16(reference_crc(data, sizeof(data)), bytewise);
}

int main(void)
{
    UNITY_BEGIN();
    RUN_TEST(test_standard_check_vector);
    RUN_TEST(test_empty_input_is_the_initial_value);
    RUN_TEST(test_single_bytes_match_bitwise_reference);
    RUN_TEST(test_incremental_equals_one_shot);
    return UNITY_END();
}
