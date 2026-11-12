#include "watchdog.h"

#include "stm32g0xx_hal.h"

#include "app_config.h"

static IWDG_HandleTypeDef iwdg = {.Instance = IWDG};
static bool started;

bool Watchdog_Start(void)
{
    if (started) {
        return true;
    }
    /* The freeze bit sits in DBGMCU, whose register clock is off after reset. */
    __HAL_RCC_DBGMCU_CLK_ENABLE();
    __HAL_DBGMCU_FREEZE_IWDG();

    iwdg.Init.Prescaler = IWDG_PRESCALER_32; /* LSI / 32: IWDG_COUNTS_PER_MS */
    iwdg.Init.Reload = IWDG_TIMEOUT_MS * IWDG_COUNTS_PER_MS;
    iwdg.Init.Window = IWDG_WINDOW_DISABLE;
    started = HAL_IWDG_Init(&iwdg) == HAL_OK;
    return started;
}

void Watchdog_Refresh(void)
{
    if (started) {
        (void)HAL_IWDG_Refresh(&iwdg);
    }
}
