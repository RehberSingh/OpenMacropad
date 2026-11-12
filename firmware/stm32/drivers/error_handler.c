#include "error_handler.h"

#include <stdbool.h>
#include <stdint.h>

#include "stm32g0xx_hal.h"

#include "app_config.h"
#include "bus_tx.h"
#include "led.h"
#include "watchdog.h"

#define SYSTICK_TICKS_PER_MS (SystemCoreClock / 1000u)
#define HARDFAULT_EXCEPTION  3u /* IPSR value while the HardFault handler runs (ARMv6-M) */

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
    Led_Set(LED_RED, true); /* red stays on while a debug build sits at the breakpoint */

#ifdef NDEBUG
    /* Release: make sure the IWDG runs (a failure during init comes before it
     * starts) and let it reset the chip. The module then comes back at its DIP
     * address with no user action. */
    (void)Watchdog_Start();
#else
    /* Debug: stop at a breakpoint first; the IWDG is frozen while halted. An
     * ARMv6-M core cannot tell whether a debugger is attached, and a BKPT with
     * none escalates to HardFault, whose handler calls Error_Handler again:
     * the flag makes that second pass skip the breakpoint and strobe. A BKPT
     * inside the HardFault handler would lock the core up instead, so a fault
     * skips it (break on HardFault_Handler to stop there). */
    static volatile bool breakpoint_taken;
    if (!breakpoint_taken && __get_IPSR() != HARDFAULT_EXCEPTION) {
        breakpoint_taken = true;
        __BKPT(0);
    }
#endif

    for (;;) {
        Led_Toggle(LED_RED);
        wait_ms_irq_off(ERROR_STROBE_TOGGLE_MS);
    }
}
