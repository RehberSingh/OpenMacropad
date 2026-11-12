/* Cortex-M0+ exception handlers. Each one stays thin (plan §7.2.4). */
#include "stm32g0xx_hal.h"

#include "encoder_exti.h"
#include "error_handler.h"
#include "rs485.h"
#include "timebase.h"

void HardFault_Handler(void);
void SysTick_Handler(void);
void TIM14_IRQHandler(void);
void USART2_IRQHandler(void);
void EXTI0_1_IRQHandler(void);
void EXTI2_3_IRQHandler(void);
void EXTI4_15_IRQHandler(void);

/* A fault ends like any other fatal error: bus released, red strobe, and a
 * watchdog reset (plan §9.9). The startup file's default handler would spin
 * with the bus pin wherever the fault left it until the IWDG fired. */
void HardFault_Handler(void)
{
    Error_Handler();
}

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

/* EXTI encoders (Enc1, Enc4). The lines share vectors, so each one services
 * every configured line. */
void EXTI0_1_IRQHandler(void)
{
    EncoderExti_OnIrq();
}

void EXTI2_3_IRQHandler(void)
{
    EncoderExti_OnIrq();
}

void EXTI4_15_IRQHandler(void)
{
    EncoderExti_OnIrq();
}
