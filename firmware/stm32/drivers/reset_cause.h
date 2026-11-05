/* Reset cause, read once at boot. */
#ifndef RESET_CAUSE_H
#define RESET_CAUSE_H

#include <stdint.h>

/* Bit flags; several can be set at once (an internal reset also pulses NRST). */
#define RESET_CAUSE_OPTION_BYTE (1u << 0) /* option byte loader */
#define RESET_CAUSE_PIN         (1u << 1) /* NRST pin */
#define RESET_CAUSE_POWER       (1u << 2) /* power-on, power-down or brown-out */
#define RESET_CAUSE_SOFTWARE    (1u << 3) /* NVIC_SystemReset */
#define RESET_CAUSE_IWDG        (1u << 4) /* independent watchdog */
#define RESET_CAUSE_WWDG        (1u << 5) /* window watchdog */
#define RESET_CAUSE_LOW_POWER   (1u << 6) /* illegal low-power entry */

/* Returns the RESET_CAUSE_* flags of the last reset and clears the hardware flags. */
uint32_t ResetCause_ReadAndClear(void);

#endif /* RESET_CAUSE_H */
