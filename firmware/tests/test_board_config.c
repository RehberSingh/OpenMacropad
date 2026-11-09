/* Board pin table checks (plan §12.1 "Preset config checks"). The expected
 * table below is a hand copy of pinouts.md, so a pin change has to be made in
 * two places on purpose. */
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "board_pins.h"
#include "unity.h"

typedef struct {
    BoardPinRole role;
    char port;
    uint8_t pin;
    PinMode mode;
    PinPull pull;
    PinActive active;
    uint8_t af;
} ExpectedPin;

/* pinouts.md §1.1 */
static const ExpectedPin expected_pins[] = {
    {BOARD_PIN_BUS_TX, 'A', 2, PIN_MODE_AF, PIN_PULL_NONE, PIN_ACTIVE_NONE, 1},
    {BOARD_PIN_BUS_RX, 'A', 3, PIN_MODE_AF, PIN_PULL_UP, PIN_ACTIVE_NONE, 1},
    {BOARD_PIN_LED_RED, 'B', 5, PIN_MODE_OUTPUT, PIN_PULL_NONE, PIN_ACTIVE_HIGH, PIN_AF_NONE},
    {BOARD_PIN_LED_GREEN, 'F', 1, PIN_MODE_OUTPUT, PIN_PULL_NONE, PIN_ACTIVE_HIGH, PIN_AF_NONE},
    {BOARD_PIN_LED_YELLOW, 'C', 13, PIN_MODE_OUTPUT, PIN_PULL_NONE, PIN_ACTIVE_HIGH, PIN_AF_NONE},
    {BOARD_PIN_DIP0, 'B', 6, PIN_MODE_INPUT, PIN_PULL_UP, PIN_ACTIVE_LOW, PIN_AF_NONE},
    {BOARD_PIN_DIP1, 'B', 7, PIN_MODE_INPUT, PIN_PULL_UP, PIN_ACTIVE_LOW, PIN_AF_NONE},
    {BOARD_PIN_DIP2, 'B', 8, PIN_MODE_INPUT, PIN_PULL_UP, PIN_ACTIVE_LOW, PIN_AF_NONE},
    {BOARD_PIN_DIP3, 'B', 9, PIN_MODE_INPUT, PIN_PULL_UP, PIN_ACTIVE_LOW, PIN_AF_NONE},
    {BOARD_PIN_ROW1, 'B', 10, PIN_MODE_OUTPUT, PIN_PULL_NONE, PIN_ACTIVE_LOW, PIN_AF_NONE},
    {BOARD_PIN_ROW2, 'B', 11, PIN_MODE_OUTPUT, PIN_PULL_NONE, PIN_ACTIVE_LOW, PIN_AF_NONE},
    {BOARD_PIN_ROW3, 'B', 14, PIN_MODE_OUTPUT, PIN_PULL_NONE, PIN_ACTIVE_LOW, PIN_AF_NONE},
    {BOARD_PIN_ROW4, 'B', 15, PIN_MODE_OUTPUT, PIN_PULL_NONE, PIN_ACTIVE_LOW, PIN_AF_NONE},
    {BOARD_PIN_COL1, 'D', 0, PIN_MODE_INPUT, PIN_PULL_UP, PIN_ACTIVE_LOW, PIN_AF_NONE},
    {BOARD_PIN_COL2, 'D', 1, PIN_MODE_INPUT, PIN_PULL_UP, PIN_ACTIVE_LOW, PIN_AF_NONE},
    {BOARD_PIN_COL3, 'D', 2, PIN_MODE_INPUT, PIN_PULL_UP, PIN_ACTIVE_LOW, PIN_AF_NONE},
    {BOARD_PIN_COL4, 'D', 3, PIN_MODE_INPUT, PIN_PULL_UP, PIN_ACTIVE_LOW, PIN_AF_NONE},
    {BOARD_PIN_ENC1_A, 'B', 2, PIN_MODE_INPUT, PIN_PULL_UP, PIN_ACTIVE_NONE, PIN_AF_NONE},
    {BOARD_PIN_ENC1_B, 'B', 1, PIN_MODE_INPUT, PIN_PULL_UP, PIN_ACTIVE_NONE, PIN_AF_NONE},
    {BOARD_PIN_ENC2_A, 'C', 7, PIN_MODE_AF, PIN_PULL_UP, PIN_ACTIVE_NONE, 1},
    {BOARD_PIN_ENC2_B, 'C', 6, PIN_MODE_AF, PIN_PULL_UP, PIN_ACTIVE_NONE, 1},
    {BOARD_PIN_ENC3_A, 'A', 9, PIN_MODE_AF, PIN_PULL_UP, PIN_ACTIVE_NONE, 2},
    {BOARD_PIN_ENC3_B, 'A', 8, PIN_MODE_AF, PIN_PULL_UP, PIN_ACTIVE_NONE, 2},
    {BOARD_PIN_ENC4_A, 'B', 4, PIN_MODE_INPUT, PIN_PULL_UP, PIN_ACTIVE_NONE, PIN_AF_NONE},
    {BOARD_PIN_ENC4_B, 'B', 3, PIN_MODE_INPUT, PIN_PULL_UP, PIN_ACTIVE_NONE, PIN_AF_NONE},
    {BOARD_PIN_POT1, 'A', 0, PIN_MODE_ANALOG, PIN_PULL_NONE, PIN_ACTIVE_NONE, PIN_AF_NONE},
    {BOARD_PIN_POT2, 'A', 1, PIN_MODE_ANALOG, PIN_PULL_NONE, PIN_ACTIVE_NONE, PIN_AF_NONE},
    {BOARD_PIN_POT3, 'A', 4, PIN_MODE_ANALOG, PIN_PULL_NONE, PIN_ACTIVE_NONE, PIN_AF_NONE},
    {BOARD_PIN_POT4, 'A', 5, PIN_MODE_ANALOG, PIN_PULL_NONE, PIN_ACTIVE_NONE, PIN_AF_NONE},
    {BOARD_PIN_FADER1, 'B', 0, PIN_MODE_ANALOG, PIN_PULL_NONE, PIN_ACTIVE_NONE, PIN_AF_NONE},
    {BOARD_PIN_FADER2, 'A', 7, PIN_MODE_ANALOG, PIN_PULL_NONE, PIN_ACTIVE_NONE, PIN_AF_NONE},
    {BOARD_PIN_FADER3, 'A', 6, PIN_MODE_ANALOG, PIN_PULL_NONE, PIN_ACTIVE_NONE, PIN_AF_NONE},
};

/* STM32G030C8 ADC1 inputs (DS12991): only these pins have the channels below. */
static const struct {
    char port;
    uint8_t pin;
    uint8_t channel;
} adc_pins[] = {
    {'A', 0, 0}, {'A', 1, 1}, {'A', 2, 2}, {'A', 3, 3}, {'A', 4, 4},
    {'A', 5, 5}, {'A', 6, 6}, {'A', 7, 7}, {'B', 0, 8}, {'B', 1, 9},
};

/* Timer encoder inputs (DS12991 AF table): CH1/CH2 of TIM1 and TIM3. */
static const struct {
    char port;
    uint8_t pin;
    uint8_t af;
    EncoderBackend timer;
} tim_pins[] = {
    {'A', 8, 2, ENC_BACKEND_TIM1}, /* TIM1_CH1 */
    {'A', 9, 2, ENC_BACKEND_TIM1}, /* TIM1_CH2 (on the PA11 pad via PA11_RMP) */
    {'A', 6, 1, ENC_BACKEND_TIM3}, /* TIM3_CH1 */
    {'A', 7, 1, ENC_BACKEND_TIM3}, /* TIM3_CH2 */
    {'C', 6, 1, ENC_BACKEND_TIM3}, /* TIM3_CH1 */
    {'C', 7, 1, ENC_BACKEND_TIM3}, /* TIM3_CH2 */
};

void setUp(void)
{
}

void tearDown(void)
{
}

static bool same_pin(const BoardPin *a, char port, uint8_t pin)
{
    return a->port == port && a->pin == pin;
}

static void test_pin_table_matches_pinouts_md(void)
{
    TEST_ASSERT_EQUAL_size_t(BOARD_PIN_COUNT, sizeof(expected_pins) / sizeof(expected_pins[0]));
    for (size_t i = 0; i < BOARD_PIN_COUNT; i++) {
        const ExpectedPin *e = &expected_pins[i];
        const BoardPin *p = &g_board_pins[e->role];
        TEST_ASSERT_EQUAL_CHAR_MESSAGE(e->port, p->port, "port");
        TEST_ASSERT_EQUAL_UINT8_MESSAGE(e->pin, p->pin, "pin");
        TEST_ASSERT_EQUAL_UINT8_MESSAGE(e->mode, p->mode, "mode");
        TEST_ASSERT_EQUAL_UINT8_MESSAGE(e->pull, p->pull, "pull");
        TEST_ASSERT_EQUAL_UINT8_MESSAGE(e->active, p->active, "active level");
        TEST_ASSERT_EQUAL_UINT8_MESSAGE(e->af, p->af, "alternate function");
    }
}

static void test_no_pin_is_used_twice(void)
{
    for (size_t i = 0; i < BOARD_PIN_COUNT; i++) {
        for (size_t j = i + 1u; j < BOARD_PIN_COUNT; j++) {
            TEST_ASSERT_FALSE(
                same_pin(&g_board_pins[i], g_board_pins[j].port, g_board_pins[j].pin));
        }
    }
}

static void test_swd_and_reserved_pads_are_unused(void)
{
    for (size_t i = 0; i < BOARD_PIN_COUNT; i++) {
        const BoardPin *p = &g_board_pins[i];
        TEST_ASSERT_FALSE_MESSAGE(same_pin(p, 'A', 13u), "PA13 is SWDIO");
        TEST_ASSERT_FALSE_MESSAGE(same_pin(p, 'A', 14u), "PA14 is SWCLK/BOOT0");
        /* The PA11 pad carries PA9 (Enc3A) through the remap. */
        TEST_ASSERT_FALSE_MESSAGE(same_pin(p, 'A', 11u), "PA11 pad is taken by the remap");
        TEST_ASSERT_TRUE(p->pin <= 15u);
        TEST_ASSERT_TRUE(p->port == 'A' || p->port == 'B' || p->port == 'C' || p->port == 'D' ||
                         p->port == 'F');
    }
}

static void test_only_enc3a_needs_the_pa11_remap(void)
{
    for (size_t i = 0; i < BOARD_PIN_COUNT; i++) {
        const bool flagged = (g_board_pins[i].flags & PIN_FLAG_PA11_REMAP) != 0u;
        TEST_ASSERT_EQUAL(i == BOARD_PIN_ENC3_A, flagged);
    }
}

static void test_encoder_pins_match_their_backend(void)
{
    unsigned exti_lines = 0;
    for (size_t e = 0; e < BOARD_ENCODER_COUNT; e++) {
        const BoardEncoder *enc = &g_board_encoders[e];
        const uint8_t pins[2] = {enc->pin_a, enc->pin_b};
        for (size_t k = 0; k < 2u; k++) {
            const BoardPin *p = &g_board_pins[pins[k]];
            TEST_ASSERT_EQUAL_UINT8_MESSAGE(PIN_PULL_UP, p->pull, "encoder pins need pull-ups");
            if (enc->backend == ENC_BACKEND_EXTI) {
                TEST_ASSERT_EQUAL_UINT8(PIN_MODE_INPUT, p->mode);
                /* One EXTI line per pin number across all ports. */
                TEST_ASSERT_FALSE_MESSAGE(exti_lines & (1u << p->pin), "EXTI line used twice");
                exti_lines |= 1u << p->pin;
            } else {
                TEST_ASSERT_EQUAL_UINT8(PIN_MODE_AF, p->mode);
                bool valid = false;
                for (size_t t = 0; t < sizeof(tim_pins) / sizeof(tim_pins[0]); t++) {
                    valid |= same_pin(p, tim_pins[t].port, tim_pins[t].pin) &&
                             p->af == tim_pins[t].af && enc->backend == tim_pins[t].timer;
                }
                TEST_ASSERT_TRUE_MESSAGE(valid, "not a channel of the encoder's timer");
            }
        }
    }
}

static void test_backends_match_plan(void)
{
    TEST_ASSERT_EQUAL_UINT8(ENC_BACKEND_EXTI, g_board_encoders[BOARD_ENC1].backend);
    TEST_ASSERT_EQUAL_UINT8(ENC_BACKEND_TIM3, g_board_encoders[BOARD_ENC2].backend);
    TEST_ASSERT_EQUAL_UINT8(ENC_BACKEND_TIM1, g_board_encoders[BOARD_ENC3].backend);
    TEST_ASSERT_EQUAL_UINT8(ENC_BACKEND_EXTI, g_board_encoders[BOARD_ENC4].backend);
    TEST_ASSERT_EQUAL_UINT(2u, ENC_COUNTS_PER_DETENT);
}

static void test_analog_inputs_are_valid_adc_pins(void)
{
    unsigned analog_pins = 0;
    for (size_t i = 0; i < BOARD_PIN_COUNT; i++) {
        analog_pins += g_board_pins[i].mode == PIN_MODE_ANALOG;
    }
    TEST_ASSERT_EQUAL_UINT(BOARD_ANALOG_COUNT, analog_pins);

    for (size_t a = 0; a < BOARD_ANALOG_COUNT; a++) {
        const BoardPin *p = &g_board_pins[g_board_analog[a].pin];
        TEST_ASSERT_EQUAL_UINT8(PIN_MODE_ANALOG, p->mode);
        bool valid = false;
        for (size_t k = 0; k < sizeof(adc_pins) / sizeof(adc_pins[0]); k++) {
            valid |= same_pin(p, adc_pins[k].port, adc_pins[k].pin) &&
                     g_board_analog[a].adc_channel == adc_pins[k].channel;
        }
        TEST_ASSERT_TRUE_MESSAGE(valid, "pin/ADC channel pair does not exist");
    }
}

int main(void)
{
    UNITY_BEGIN();
    RUN_TEST(test_pin_table_matches_pinouts_md);
    RUN_TEST(test_no_pin_is_used_twice);
    RUN_TEST(test_swd_and_reserved_pads_are_unused);
    RUN_TEST(test_only_enc3a_needs_the_pa11_remap);
    RUN_TEST(test_encoder_pins_match_their_backend);
    RUN_TEST(test_backends_match_plan);
    RUN_TEST(test_analog_inputs_are_valid_adc_pins);
    return UNITY_END();
}
