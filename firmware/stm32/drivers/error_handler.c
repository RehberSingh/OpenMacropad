#include "error_handler.h"

#include <stdint.h>

#include "stm32g0xx_hal.h"

#include "app_config.h"
#include "bus_tx.h"
#include "led.h"

#define SYSTICK_TICKS_PER_MS (SystemCoreClock / 1000u)

/* Busy-waits with interrupts disabled. HAL_Delay cannot be used here because the
 * HAL tick only advances in the SysTick interrupt. SysTick's COUNTFLAG still sets
 * once per wrap (1 ms) with interrupts off. This is a CMSIS core register, which
 * the HAL has no accessor for. */
static void wait_ms_irq_off(uint32_t ms)
{
    if ((SysTick->CTRL & SysTick_CTRL_ENABLE_Msk) == 0u) {
        (void)HAL_SYSTICK_Config(SYSTICK_TICKS_PER_MS);
    }
    (void)(SysTick->CTRL & SysTick_CTRL_COUNTFLAG_Msk); /* reading clears it */

    while (ms > 0u) {
        if ((SysTick->CTRL & SysTick_CTRL_COUNTFLAG_Msk) != 0u) {
            ms--;
        }
    }
}

void Error_Handler(void)
{
    __disable_irq();
    BusTx_HoldHigh();
    Led_Init();

    for (;;) {
        Led_Toggle(LED_RED);
        wait_ms_irq_off(ERROR_STROBE_TOGGLE_MS);
    }
}
