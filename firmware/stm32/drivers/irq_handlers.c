/* Cortex-M0+ exception handlers. Each one stays thin (plan §7.2.4). */
#include "stm32g0xx_hal.h"

void SysTick_Handler(void);

void SysTick_Handler(void)
{
    HAL_IncTick();
}
