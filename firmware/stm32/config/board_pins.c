#include "board_pins.h"

const BoardPin g_board_pins[BOARD_PIN_COUNT] = {
    [BOARD_PIN_BUS_TX] = {'A', 2u},
    [BOARD_PIN_LED_RED] = {'B', 5u},
    [BOARD_PIN_LED_GREEN] = {'F', 1u},
    [BOARD_PIN_LED_YELLOW] = {'C', 13u},
};
