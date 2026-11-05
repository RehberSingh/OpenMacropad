/* DIP switch -> bus address (plan D11, §9.6). Pure logic; the driver reads the pins. */
#ifndef DIP_H
#define DIP_H

#include <stdint.h>

#define DIP_BIT_COUNT 4u

/* levels: bit i = level of the DIP bit-i pin (1 = HIGH). The pins have pull-ups and a
 * switch that is ON pulls its pin LOW, so ON reads as 0. Returns the raw value 0-15. */
uint8_t Dip_RawFromLevels(uint8_t levels);

/* Raw 1-15 -> address 1-15; raw 0 -> address 16. */
uint8_t Dip_AddressFromRaw(uint8_t raw);

uint8_t Dip_AddressFromLevels(uint8_t levels);

#endif /* DIP_H */
