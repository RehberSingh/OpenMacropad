#include "reset_cause.h"

#include "stm32g0xx_hal.h"

uint32_t ResetCause_ReadAndClear(void)
{
    uint32_t cause = 0u;

    if (__HAL_RCC_GET_FLAG(RCC_FLAG_OBLRST)) {
        cause |= RESET_CAUSE_OPTION_BYTE;
    }
    if (__HAL_RCC_GET_FLAG(RCC_FLAG_PINRST)) {
        cause |= RESET_CAUSE_PIN;
    }
    if (__HAL_RCC_GET_FLAG(RCC_FLAG_PWRRST)) {
        cause |= RESET_CAUSE_POWER;
    }
    if (__HAL_RCC_GET_FLAG(RCC_FLAG_SFTRST)) {
        cause |= RESET_CAUSE_SOFTWARE;
    }
    if (__HAL_RCC_GET_FLAG(RCC_FLAG_IWDGRST)) {
        cause |= RESET_CAUSE_IWDG;
    }
    if (__HAL_RCC_GET_FLAG(RCC_FLAG_WWDGRST)) {
        cause |= RESET_CAUSE_WWDG;
    }
    if (__HAL_RCC_GET_FLAG(RCC_FLAG_LPWRRST)) {
        cause |= RESET_CAUSE_LOW_POWER;
    }

    __HAL_RCC_CLEAR_RESET_FLAGS();
    return cause;
}
