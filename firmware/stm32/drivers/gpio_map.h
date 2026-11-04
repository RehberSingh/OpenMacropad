/* Converts portable BoardPin data into HAL GPIO types. */
#ifndef GPIO_MAP_H
#define GPIO_MAP_H

#include <stdint.h>

#include "stm32g0xx_hal.h"

#include "board_pins.h"

/* Enables the port's clock and returns it. NULL for a port letter the G030C8 lacks. */
GPIO_TypeDef *GpioMap_PortEnable(char port);

static inline uint16_t GpioMap_Mask(const BoardPin *pin)
{
    return (uint16_t)(1u << pin->pin);
}

#endif /* GPIO_MAP_H */
