/* Board pin table for the unified module PCB (pinouts.md). The only place pins exist.
 * Pins are portable data (port letter + pin number) so host tests can check them;
 * drivers convert them to HAL types. Phase 1 holds only the pins it drives. */
#ifndef BOARD_PINS_H
#define BOARD_PINS_H

#include <stdint.h>

typedef struct {
    char port;   /* 'A', 'B', 'C', 'D' or 'F' */
    uint8_t pin; /* 0-15 */
} BoardPin;

typedef enum {
    BOARD_PIN_BUS_TX = 0, /* PA2, USART2_TX. Must never idle LOW (ADR 0005). */
    BOARD_PIN_LED_RED,    /* PB5, active-high */
    BOARD_PIN_LED_GREEN,  /* PF1, active-high */
    BOARD_PIN_LED_YELLOW, /* PC13, active-high, limited drive */
    BOARD_PIN_COUNT
} BoardPinRole;

extern const BoardPin g_board_pins[BOARD_PIN_COUNT];

#endif /* BOARD_PINS_H */
