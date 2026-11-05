#include "bus_tx.h"

#include "gpio_map.h"

void BusTx_HoldHigh(void)
{
    const BoardPin *tx = &g_board_pins[BOARD_PIN_BUS_TX];
    GPIO_TypeDef *port = GpioMap_PortEnable(tx->port);
    if (port == NULL) {
        return;
    }
    const uint16_t mask = GpioMap_Mask(tx);

    /* Latch HIGH in the output register first, so the switch to output mode
     * never shows a LOW glitch. */
    HAL_GPIO_WritePin(port, mask, GPIO_PIN_SET);

    GPIO_InitTypeDef init = {
        .Pin = mask,
        .Mode = GPIO_MODE_OUTPUT_PP,
        .Pull = GPIO_NOPULL,
        .Speed = GPIO_SPEED_FREQ_LOW,
    };
    HAL_GPIO_Init(port, &init);
}
