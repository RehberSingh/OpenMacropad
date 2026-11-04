/* Status LEDs, all active-high (ADR 0006 §5). */
#ifndef LED_H
#define LED_H

#include <stdbool.h>

typedef enum {
    LED_RED = 0, /* error / watchdog reset */
    LED_GREEN,   /* heartbeat */
    LED_YELLOW,  /* reply blip */
    LED_COUNT
} LedId;

/* Configures the LED pins as outputs, all off. Safe to call again. */
void Led_Init(void);
void Led_Set(LedId led, bool on);
void Led_SetAll(bool on);
void Led_Toggle(LedId led);

#endif /* LED_H */
