/* Fake STM32G0 HAL: just enough of TIM14 and the core interrupt mask to run
 * drivers/timebase.c on the host. A test can pend a higher-priority
 * interrupt; it runs at the next point where the real one could preempt
 * (a flag clear) unless PRIMASK is set, in which case it runs as soon as
 * PRIMASK is restored, as on the Cortex-M0+. */
#ifndef FAKE_STM32G0XX_HAL_H
#define FAKE_STM32G0XX_HAL_H

#include <stddef.h>
#include <stdint.h>

typedef enum { RESET = 0, SET = 1 } FlagStatus;
typedef enum { HAL_OK = 0, HAL_ERROR = 1 } HAL_StatusTypeDef;

typedef struct {
    uint32_t SR;
    uint32_t CNT;
} TIM_TypeDef;

typedef struct {
    uint32_t Prescaler;
    uint32_t CounterMode;
    uint32_t Period;
    uint32_t ClockDivision;
    uint32_t AutoReloadPreload;
} TIM_Base_InitTypeDef;

typedef struct {
    TIM_TypeDef *Instance;
    TIM_Base_InitTypeDef Init;
} TIM_HandleTypeDef;

#define TIM_COUNTERMODE_UP 0u
#define TIM_CLOCKDIVISION_DIV1 0u
#define TIM_AUTORELOAD_PRELOAD_DISABLE 0u
#define TIM_FLAG_UPDATE 0x0001u
#define TIM14_IRQn 19

/* Defined by the test. */
extern TIM_TypeDef fake_tim14;
extern uint32_t fake_primask;
extern void (*fake_pending_irq)(void);

#define TIM14 (&fake_tim14)

static inline void fake_irq_window(void)
{
    if (fake_primask == 0u && fake_pending_irq != NULL) {
        void (*irq)(void) = fake_pending_irq;
        fake_pending_irq = NULL;
        irq();
    }
}

static inline uint32_t __get_PRIMASK(void) { return fake_primask; }
static inline void __disable_irq(void) { fake_primask = 1u; }
static inline void __set_PRIMASK(uint32_t mask)
{
    fake_primask = mask;
    fake_irq_window();
}

#define __HAL_RCC_TIM14_CLK_ENABLE() ((void)0)
#define __HAL_TIM_GET_COUNTER(htim) ((htim)->Instance->CNT)
#define __HAL_TIM_GET_FLAG(htim, flag) ((((htim)->Instance->SR & (flag)) != 0u) ? SET : RESET)

static inline void fake_tim_clear_flag(TIM_HandleTypeDef *htim, uint32_t flag)
{
    htim->Instance->SR &= ~flag;
    fake_irq_window();
}
#define __HAL_TIM_CLEAR_FLAG(htim, flag) fake_tim_clear_flag((htim), (flag))

static inline uint32_t HAL_RCC_GetPCLK1Freq(void) { return 16000000u; }
static inline HAL_StatusTypeDef HAL_TIM_Base_Init(TIM_HandleTypeDef *htim)
{
    (void)htim;
    return HAL_OK;
}
static inline HAL_StatusTypeDef HAL_TIM_Base_Start_IT(TIM_HandleTypeDef *htim)
{
    (void)htim;
    return HAL_OK;
}
static inline void HAL_NVIC_SetPriority(int irqn, uint32_t prio, uint32_t sub)
{
    (void)irqn;
    (void)prio;
    (void)sub;
}
static inline void HAL_NVIC_EnableIRQ(int irqn) { (void)irqn; }

#endif /* FAKE_STM32G0XX_HAL_H */
