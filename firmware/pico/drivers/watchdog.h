/* Hub watchdog (plan §10.6): the SDK watchdog, paused while a debugger halts
 * the core. */
#ifndef WATCHDOG_H
#define WATCHDOG_H

/* Records why the chip last reset, then starts the watchdog with
 * HUB_WATCHDOG_MS. Call it once, just before the superloop. */
void Watchdog_Start(void);

/* Reloads the watchdog. Call it once per superloop pass, last. */
void Watchdog_Refresh(void);

/* Why the chip last reset, as recorded by Watchdog_Start. */
const char *Watchdog_ResetCause(void);

/* Disables the hardware watchdog and enters the RP2040 USB BOOTSEL bootloader. */
_Noreturn void Watchdog_RebootBootsel(void);

#endif /* WATCHDOG_H */
