/* DIP switch driver (plan §9.6): read once at boot, then latched. Moving the
 * DIP needs a power cycle or reset. */
#ifndef DIP_INPUT_H
#define DIP_INPUT_H

#include <stdint.h>

/* Configures PB6-PB9 as inputs with pull-ups, waits for them to settle, reads
 * them and returns the bus address 1-16. */
uint8_t DipInput_ReadAddress(void);

#endif /* DIP_INPUT_H */
