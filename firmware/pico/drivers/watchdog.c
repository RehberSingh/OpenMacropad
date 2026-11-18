#include "watchdog.h"

#include <stdbool.h>

#include "hardware/structs/watchdog.h"
#include "hardware/watchdog.h"
#include "pico/bootrom.h"

#include "hub_config.h"
#include "hub_pins.h"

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

_Noreturn void Watchdog_RebootBootsel(void)
{
    /* Stop the 500 ms watchdog and clear its magic scratch word so the chip
     * stays in BOOTSEL until flashed and does not report a timeout on next boot. */
    watchdog_disable();
    watchdog_hw->scratch[4] = 0u;
    reset_usb_boot(1u << HUB_PIN_LED, 0u);
}
