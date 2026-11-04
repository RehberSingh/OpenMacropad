/* Module firmware, Phase 1 bring-up: bus TX held HIGH, lamp test, 1 Hz green
 * heartbeat. No bus, inputs or watchdog yet. Identical for every preset. */
#include <stdint.h>

#include "stm32g0xx_hal.h"

#include "app_config.h"
#include "bus_tx.h"
#include "clock.h"
#include "error_handler.h"
#include "led.h"
#include "module_preset.h"
#include "reset_cause.h"

_Static_assert(MODULE_PRESET >= 1 && MODULE_PRESET <= 5, "unknown module preset");

/* RESET_CAUSE_* flags of the last reset. Read over SWD; the red LED uses it in Phase 7. */
volatile uint32_t g_reset_cause;

int main(void)
{
    /* First thing: never let the bus see a LOW or floating TX (ADR 0005 §2). */
    BusTx_HoldHigh();

    if (HAL_Init() != HAL_OK) {
        Error_Handler();
    }
    Clock_Init();
    g_reset_cause = ResetCause_ReadAndClear();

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
