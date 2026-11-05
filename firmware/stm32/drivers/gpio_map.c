#include "gpio_map.h"

GPIO_TypeDef *GpioMap_PortEnable(char port)
{
    switch (port) {
        case 'A':
            __HAL_RCC_GPIOA_CLK_ENABLE();
            return GPIOA;
        case 'B':
            __HAL_RCC_GPIOB_CLK_ENABLE();
            return GPIOB;
        case 'C':
            __HAL_RCC_GPIOC_CLK_ENABLE();
            return GPIOC;
        case 'D':
            __HAL_RCC_GPIOD_CLK_ENABLE();
            return GPIOD;
        case 'F':
            __HAL_RCC_GPIOF_CLK_ENABLE();
            return GPIOF;
        default:
            return NULL;
    }
}
