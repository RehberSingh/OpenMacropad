#include "led.h"

#include "hardware/gpio.h"

#include "hub_pins.h"

void Led_Init(void)
{
    gpio_init(HUB_PIN_LED);
    gpio_put(HUB_PIN_LED, false);
    gpio_set_dir(HUB_PIN_LED, GPIO_OUT);
}

void Led_Set(bool on)
{
    gpio_put(HUB_PIN_LED, on);
}

void Led_Toggle(void)
{
    gpio_xor_mask(1u << HUB_PIN_LED);
}
