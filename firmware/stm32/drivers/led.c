#include "led.h"

#include "gpio_map.h"

static const BoardPinRole led_pin_roles[LED_COUNT] = {
    [LED_RED] = BOARD_PIN_LED_RED,
    [LED_GREEN] = BOARD_PIN_LED_GREEN,
    [LED_YELLOW] = BOARD_PIN_LED_YELLOW,
};

static GPIO_TypeDef *led_ports[LED_COUNT];
static uint16_t led_masks[LED_COUNT];

void Led_Init(void)
{
    for (unsigned i = 0; i < LED_COUNT; i++) {
        const BoardPin *pin = &g_board_pins[led_pin_roles[i]];
        led_ports[i] = GpioMap_PortEnable(pin->port);
        led_masks[i] = GpioMap_Mask(pin);
        if (led_ports[i] == NULL) {
            continue;
        }

        HAL_GPIO_WritePin(led_ports[i], led_masks[i], GPIO_PIN_RESET);
        GPIO_InitTypeDef init = {
            .Pin = led_masks[i],
            .Mode = GPIO_MODE_OUTPUT_PP,
            .Pull = GPIO_NOPULL,
            .Speed = GPIO_SPEED_FREQ_LOW,
        };
        HAL_GPIO_Init(led_ports[i], &init);
    }
}

void Led_Set(LedId led, bool on)
{
    if (led_ports[led] != NULL) {
        HAL_GPIO_WritePin(led_ports[led], led_masks[led], on ? GPIO_PIN_SET : GPIO_PIN_RESET);
    }
}

void Led_SetAll(bool on)
{
    for (unsigned i = 0; i < LED_COUNT; i++) {
        Led_Set((LedId)i, on);
    }
}

void Led_Toggle(LedId led)
{
    if (led_ports[led] != NULL) {
        HAL_GPIO_TogglePin(led_ports[led], led_masks[led]);
    }
}
