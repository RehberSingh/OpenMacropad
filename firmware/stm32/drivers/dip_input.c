#include "dip_input.h"

#include "app_config.h"
#include "dip.h"
#include "gpio_map.h"

static const BoardPinRole dip_roles[DIP_BIT_COUNT] = {BOARD_PIN_DIP0, BOARD_PIN_DIP1,
                                                      BOARD_PIN_DIP2, BOARD_PIN_DIP3};

uint8_t DipInput_ReadAddress(void)
{
    for (unsigned bit = 0; bit < DIP_BIT_COUNT; bit++) {
        const BoardPin *pin = &g_board_pins[dip_roles[bit]];
        GPIO_TypeDef *port = GpioMap_PortEnable(pin->port);
        GPIO_InitTypeDef init = {
            .Pin = GpioMap_Mask(pin),
            .Mode = GPIO_MODE_INPUT,
            .Pull = GPIO_PULLUP,
            .Speed = GPIO_SPEED_FREQ_LOW,
        };
        HAL_GPIO_Init(port, &init);
    }

    HAL_Delay(DIP_SETTLE_MS);

    uint8_t levels = 0;
    for (unsigned bit = 0; bit < DIP_BIT_COUNT; bit++) {
        const BoardPin *pin = &g_board_pins[dip_roles[bit]];
        GPIO_TypeDef *port = GpioMap_PortEnable(pin->port);
        if (HAL_GPIO_ReadPin(port, GpioMap_Mask(pin)) == GPIO_PIN_SET) {
            levels |= (uint8_t)(1u << bit);
        }
    }
    return Dip_AddressFromLevels(levels);
}
