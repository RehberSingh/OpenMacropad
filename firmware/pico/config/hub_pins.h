/* Main_Hub.kicad_pcb: J6 left, J7 right. GP numbers, not header numbers. */
#ifndef HUB_PINS_H
#define HUB_PINS_H
#define HUB_PIN_BUS_TX       8u /* UART1 TX -> auto-direction breakout TXD */
#define HUB_PIN_BUS_RX       9u /* UART1 RX <- breakout RO through divider */
#define HUB_PIN_LED          25u
#define HUB_PIN_LCD_SCK      18u
#define HUB_PIN_LCD_MOSI     19u
#define HUB_PIN_LCD_DC       22u
#define HUB_PIN_LCD_RST      26u
#define HUB_PIN_LCD_CS_LEFT  27u /* J6 / CS1 */
#define HUB_PIN_LCD_CS_RIGHT 17u /* J7 / CS2, rewired: the PCB trace from GP16 is open */
/* Both LED/backlight pins go directly to 3V3: no PWM or GPIO control. */
#endif
