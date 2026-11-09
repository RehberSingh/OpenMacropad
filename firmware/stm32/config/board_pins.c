#include "board_pins.h"

/* Shorthands for the table below. */
#define OUT_HIGH(port, pin)                                                                        \
    {port, pin, PIN_MODE_OUTPUT, PIN_PULL_NONE, PIN_ACTIVE_HIGH, PIN_AF_NONE, 0u}
#define OUT_LOW(port, pin)                                                                         \
    {port, pin, PIN_MODE_OUTPUT, PIN_PULL_NONE, PIN_ACTIVE_LOW, PIN_AF_NONE, 0u}
#define IN_LOW(port, pin) {port, pin, PIN_MODE_INPUT, PIN_PULL_UP, PIN_ACTIVE_LOW, PIN_AF_NONE, 0u}
#define IN_QUAD(port, pin)                                                                         \
    {port, pin, PIN_MODE_INPUT, PIN_PULL_UP, PIN_ACTIVE_NONE, PIN_AF_NONE, 0u}
#define AF_QUAD(port, pin, af, flags)                                                              \
    {port, pin, PIN_MODE_AF, PIN_PULL_UP, PIN_ACTIVE_NONE, af, flags}
#define ANALOG(port, pin)                                                                          \
    {port, pin, PIN_MODE_ANALOG, PIN_PULL_NONE, PIN_ACTIVE_NONE, PIN_AF_NONE, 0u}

const BoardPin g_board_pins[BOARD_PIN_COUNT] = {
    /* RS-485 through the auto-direction breakout: no DE pin (ADR 0005). */
    [BOARD_PIN_BUS_TX] = {'A', 2u, PIN_MODE_AF, PIN_PULL_NONE, PIN_ACTIVE_NONE, 1u, 0u},
    [BOARD_PIN_BUS_RX] = {'A', 3u, PIN_MODE_AF, PIN_PULL_UP, PIN_ACTIVE_NONE, 1u, 0u},

    [BOARD_PIN_LED_RED] = OUT_HIGH('B', 5u),
    [BOARD_PIN_LED_GREEN] = OUT_HIGH('F', 1u),
    [BOARD_PIN_LED_YELLOW] = OUT_HIGH('C', 13u),

    /* Switch ON pulls the pin LOW. Switch 1 (PB6) is the LSB, as found on the bench boards. */
    [BOARD_PIN_DIP0] = IN_LOW('B', 6u),
    [BOARD_PIN_DIP1] = IN_LOW('B', 7u),
    [BOARD_PIN_DIP2] = IN_LOW('B', 8u),
    [BOARD_PIN_DIP3] = IN_LOW('B', 9u),

    /* Rows idle HIGH and are driven LOW one at a time; diode cathodes face the rows. */
    [BOARD_PIN_ROW1] = OUT_LOW('B', 10u),
    [BOARD_PIN_ROW2] = OUT_LOW('B', 11u),
    [BOARD_PIN_ROW3] = OUT_LOW('B', 14u),
    [BOARD_PIN_ROW4] = OUT_LOW('B', 15u),
    [BOARD_PIN_COL1] = IN_LOW('D', 0u),
    [BOARD_PIN_COL2] = IN_LOW('D', 1u),
    [BOARD_PIN_COL3] = IN_LOW('D', 2u),
    [BOARD_PIN_COL4] = IN_LOW('D', 3u),

    /* Encoder commons go to GND, so every A/B pin has a pull-up. */
    [BOARD_PIN_ENC1_A] = IN_QUAD('B', 2u),
    [BOARD_PIN_ENC1_B] = IN_QUAD('B', 1u),
    [BOARD_PIN_ENC2_A] = AF_QUAD('C', 7u, 1u, 0u),
    [BOARD_PIN_ENC2_B] = AF_QUAD('C', 6u, 1u, 0u),
    [BOARD_PIN_ENC3_A] = AF_QUAD('A', 9u, 2u, PIN_FLAG_PA11_REMAP),
    [BOARD_PIN_ENC3_B] = AF_QUAD('A', 8u, 2u, 0u),
    [BOARD_PIN_ENC4_A] = IN_QUAD('B', 4u),
    [BOARD_PIN_ENC4_B] = IN_QUAD('B', 3u),

    [BOARD_PIN_POT1] = ANALOG('A', 0u),
    [BOARD_PIN_POT2] = ANALOG('A', 1u),
    [BOARD_PIN_POT3] = ANALOG('A', 4u),
    [BOARD_PIN_POT4] = ANALOG('A', 5u),
    [BOARD_PIN_FADER1] = ANALOG('B', 0u),
    [BOARD_PIN_FADER2] = ANALOG('A', 7u),
    [BOARD_PIN_FADER3] = ANALOG('A', 6u),
};

const BoardEncoder g_board_encoders[BOARD_ENCODER_COUNT] = {
    [BOARD_ENC1] = {BOARD_PIN_ENC1_A, BOARD_PIN_ENC1_B, BOARD_ENC1_BACKEND, 0u},
    /* B on CH1: the invert flag is expected to be needed (plan §4.4), but stays
     * off until the Phase 6 bench measures it. */
    [BOARD_ENC2] = {BOARD_PIN_ENC2_A, BOARD_PIN_ENC2_B, BOARD_ENC2_BACKEND, 0u},
    [BOARD_ENC3] = {BOARD_PIN_ENC3_A, BOARD_PIN_ENC3_B, BOARD_ENC3_BACKEND, 0u},
    [BOARD_ENC4] = {BOARD_PIN_ENC4_A, BOARD_PIN_ENC4_B, BOARD_ENC4_BACKEND, 0u},
};

const BoardAnalog g_board_analog[BOARD_ANALOG_COUNT] = {
    [BOARD_POT1] = {BOARD_PIN_POT1, 0u},     [BOARD_POT2] = {BOARD_PIN_POT2, 1u},
    [BOARD_POT3] = {BOARD_PIN_POT3, 4u},     [BOARD_POT4] = {BOARD_PIN_POT4, 5u},
    [BOARD_FADER1] = {BOARD_PIN_FADER1, 8u}, [BOARD_FADER2] = {BOARD_PIN_FADER2, 7u},
    [BOARD_FADER3] = {BOARD_PIN_FADER3, 6u},
};

/* ---- Compile-time checks (plan §7.3) ---- */

#define IS_HW_ENCODER(backend) ((backend) != ENC_BACKEND_EXTI)
_Static_assert(IS_HW_ENCODER(BOARD_ENC1_BACKEND) + IS_HW_ENCODER(BOARD_ENC2_BACKEND) +
                       IS_HW_ENCODER(BOARD_ENC3_BACKEND) + IS_HW_ENCODER(BOARD_ENC4_BACKEND) <=
                   2,
               "at most two hardware encoders (TIM1 and TIM3)");
_Static_assert((BOARD_ENC1_BACKEND == ENC_BACKEND_TIM1) + (BOARD_ENC2_BACKEND == ENC_BACKEND_TIM1) +
                       (BOARD_ENC3_BACKEND == ENC_BACKEND_TIM1) +
                       (BOARD_ENC4_BACKEND == ENC_BACKEND_TIM1) <=
                   1,
               "TIM1 can count one encoder");
_Static_assert((BOARD_ENC1_BACKEND == ENC_BACKEND_TIM3) + (BOARD_ENC2_BACKEND == ENC_BACKEND_TIM3) +
                       (BOARD_ENC3_BACKEND == ENC_BACKEND_TIM3) +
                       (BOARD_ENC4_BACKEND == ENC_BACKEND_TIM3) <=
                   1,
               "TIM3 can count one encoder");
_Static_assert(BOARD_ANALOG_COUNT <= BOARD_ADC_CHANNEL_COUNT, "ADC buffer too small");
