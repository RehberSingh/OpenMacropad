/* Module firmware, Phase 1 bring-up: bus TX held HIGH, lamp test, 1 Hz green
 * heartbeat. No bus, inputs or watchdog yet. Identical for every preset; the
 * protocol core (Phase 2) is linked but not yet driven. */
#include <stdint.h>

#include "stm32g0xx_hal.h"

#include "app_config.h"
#include "bus_tx.h"
#include "active_preset.h" /* fails the build for an unknown MODULE_PRESET */
#include "clock.h"
#include "diag.h"
#include "error_handler.h"
#include "led.h"
#include "reset_cause.h"

/* Diagnostic counters, read over SWD (ADR 0007 §3). The red LED uses
 * reset_cause in Phase 7. */
Diag g_diag;

int main(void)
{
    /* First thing: never let the bus see a LOW or floating TX (ADR 0005 §2). */
    BusTx_HoldHigh();

    if (HAL_Init() != HAL_OK) {
        Error_Handler();
    }
    Clock_Init();
    g_diag.reset_cause = ResetCause_ReadAndClear();

    Led_Init();
    Led_SetAll(true);
    HAL_Delay(LAMP_TEST_MS);
    Led_SetAll(false);

    uint32_t last_toggle_ms = HAL_GetTick();
    for (;;) {
        const uint32_t now_ms = HAL_GetTick();
        if ((uint32_t)(now_ms - last_toggle_ms) >= HEARTBEAT_TOGGLE_MS) {
            last_toggle_ms += HEARTBEAT_TOGGLE_MS;
            Led_Toggle(LED_GREEN);
        }
    }
}
