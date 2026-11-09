/* Cortex-M0+ exception handlers. Each one stays thin (plan §7.2.4). */
#include "stm32g0xx_hal.h"

#include "rs485.h"
#include "timebase.h"

void SysTick_Handler(void);
void TIM14_IRQHandler(void);
void USART2_IRQHandler(void);

void SysTick_Handler(void)
{
    HAL_IncTick();
}

void TIM14_IRQHandler(void)
{
    Timebase_OnOverflowIrq();
}

void USART2_IRQHandler(void)
{
    Rs485_OnIrq();
}
