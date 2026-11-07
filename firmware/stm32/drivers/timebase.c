#include "timebase.h"

#include "stm32g0xx_hal.h"

#include "error_handler.h"
#include "link_config.h"

#define TIMEBASE_HZ 1000000u /* 1 tick = 1 us */

static TIM_HandleTypeDef htim14;
static volatile uint32_t overflows;

void Timebase_Init(void)
{
    __HAL_RCC_TIM14_CLK_ENABLE();

    /* With APB undivided, TIM14 runs from PCLK (16 MHz): prescale to 1 MHz. */
    htim14.Instance = TIM14;
    htim14.Init.Prescaler = HAL_RCC_GetPCLK1Freq() / TIMEBASE_HZ - 1u;
    htim14.Init.CounterMode = TIM_COUNTERMODE_UP;
    htim14.Init.Period = 0xFFFFu;
    htim14.Init.ClockDivision = TIM_CLOCKDIVISION_DIV1;
    htim14.Init.AutoReloadPreload = TIM_AUTORELOAD_PRELOAD_DISABLE;
    if (HAL_TIM_Base_Init(&htim14) != HAL_OK) {
        Error_Handler();
    }

    HAL_NVIC_SetPriority(TIM14_IRQn, IRQ_PRIO_TIM14, 0u);
    HAL_NVIC_EnableIRQ(TIM14_IRQn);
    if (HAL_TIM_Base_Start_IT(&htim14) != HAL_OK) {
        Error_Handler();
    }
}

uint32_t Timebase_NowUs(void)
{
    /* Short critical section (plan §7.2.5): the overflow count and the counter
     * must belong together. If an overflow is pending but not yet counted (we
     * may be inside a higher-priority interrupt), count it here. */
    const uint32_t primask = __get_PRIMASK();
    __disable_irq();
    uint32_t high = overflows;
    uint32_t low = __HAL_TIM_GET_COUNTER(&htim14);
    if (__HAL_TIM_GET_FLAG(&htim14, TIM_FLAG_UPDATE) != RESET) {
        low = __HAL_TIM_GET_COUNTER(&htim14);
        high++;
    }
    __set_PRIMASK(primask);
    return (high << 16) | (low & 0xFFFFu);
}

void Timebase_DelayUs(uint32_t us)
{
    const uint32_t start = Timebase_NowUs();
    while ((uint32_t)(Timebase_NowUs() - start) < us) {
    }
}

void Timebase_OnOverflowIrq(void)
{
    /* USART2 outranks TIM14 and reads the time in its RX callback. Between
     * clearing the flag and counting the overflow it would see neither and
     * stamp its byte ~65.5 ms early, so do both in one critical section. */
    const uint32_t primask = __get_PRIMASK();
    __disable_irq();
    if (__HAL_TIM_GET_FLAG(&htim14, TIM_FLAG_UPDATE) != RESET) {
        __HAL_TIM_CLEAR_FLAG(&htim14, TIM_FLAG_UPDATE);
        overflows++;
    }
    __set_PRIMASK(primask);
}
