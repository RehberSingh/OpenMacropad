#include "watchdog.h"

#include <stdbool.h>

#include "hardware/watchdog.h"

#include "hub_config.h"

static const char *reset_cause = "power-on, RUN pin or debugger";

void Watchdog_Start(void)
{
    /* Read before watchdog_enable, which rewrites the scratch word that tells
     * our own timeout apart from a reboot through the watchdog. */
    if (watchdog_enable_caused_reboot()) {
        reset_cause = "watchdog timeout";
    } else if (watchdog_caused_reboot()) {
        reset_cause = "watchdog reboot (picotool, bootloader or software)";
    }
    watchdog_enable(HUB_WATCHDOG_MS, true);
}

void Watchdog_Refresh(void)
{
    watchdog_update();
}

const char *Watchdog_ResetCause(void)
{
    return reset_cause;
}
