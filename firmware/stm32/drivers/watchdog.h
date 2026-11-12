/* Independent watchdog (plan §9.1 step 6, §9.2). It runs from the LSI and is
 * frozen while a debugger halts the core. */
#ifndef WATCHDOG_H
#define WATCHDOG_H

#include <stdbool.h>

/* Freezes the IWDG in debug halt and starts it with the IWDG_* timeout from
 * app_config.h. Calling it again once it runs does nothing. Returns false if
 * the IWDG did not accept its configuration. Once started it cannot be
 * stopped until the next reset. */
bool Watchdog_Start(void);

/* Reloads the counter. Call it once per superloop pass, last. */
void Watchdog_Refresh(void);

#endif /* WATCHDOG_H */
