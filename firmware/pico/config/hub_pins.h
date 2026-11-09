/* Hub pin map (pinouts.md §2). The only place hub pins exist. */
#ifndef HUB_PINS_H
#define HUB_PINS_H

/* GP0, UART0 TX: to the breakout's TXD (idles HIGH) or, with MACROPAD_HUB_TRANSCEIVER=DE_KEYED,
 * inverted to a bare transceiver's DE (idles LOW). Never LOW/HIGH the wrong way (ADR 0005). */
#define HUB_PIN_BUS_TX 0u
#define HUB_PIN_BUS_RX 1u  /* GP1, UART0 RX from the RS-485 breakout, pull-up */
#define HUB_PIN_LED    25u /* GP25, on-board LED (non-W Pico) */

#endif /* HUB_PINS_H */
