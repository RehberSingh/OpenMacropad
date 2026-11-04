#include "bus_uart.h"

#include "hardware/gpio.h"
#include "hardware/uart.h"

#include "hub_config.h"
#include "hub_pins.h"

void BusUart_InitIdle(void)
{
    /* A LOW or floating TX turns the auto-direction breakout's driver on and
     * jams the whole bus, so hold it HIGH as a GPIO before the UART owns it. */
    gpio_init(HUB_PIN_BUS_TX);
    gpio_put(HUB_PIN_BUS_TX, true);
    gpio_set_dir(HUB_PIN_BUS_TX, GPIO_OUT);

    uart_init(UART_INSTANCE(HUB_BUS_UART_INDEX), HUB_BUS_BAUD);
    gpio_set_function(HUB_PIN_BUS_TX, GPIO_FUNC_UART);

    /* The breakout's RO output floats while any node transmits a 0. */
    gpio_pull_up(HUB_PIN_BUS_RX);
    gpio_set_function(HUB_PIN_BUS_RX, GPIO_FUNC_UART);
}
