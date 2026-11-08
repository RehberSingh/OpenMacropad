#include "matrix.h"

#include "stm32g0xx_hal.h"
#include "stm32g0xx_ll_gpio.h"

#include "app_config.h"
#include "board_pins.h"
#include "gpio_map.h"
#include "timebase.h"

#define MATRIX_LINES 4u

static const BoardPinRole row_roles[MATRIX_LINES] = {BOARD_PIN_ROW1, BOARD_PIN_ROW2, BOARD_PIN_ROW3,
                                                     BOARD_PIN_ROW4};
static const BoardPinRole col_roles[MATRIX_LINES] = {BOARD_PIN_COL1, BOARD_PIN_COL2, BOARD_PIN_COL3,
                                                     BOARD_PIN_COL4};

/* Resolved once, so a scan does no table lookups. */
static GPIO_TypeDef *row_port[MATRIX_LINES];
static uint16_t row_mask[MATRIX_LINES];
static GPIO_TypeDef *col_port[MATRIX_LINES];
static uint16_t col_mask[MATRIX_LINES];

void Matrix_Init(void)
{
    for (unsigned i = 0; i < MATRIX_LINES; i++) {
        const BoardPin *row = &g_board_pins[row_roles[i]];
        row_port[i] = GpioMap_PortEnable(row->port);
        row_mask[i] = GpioMap_Mask(row);
        /* Output level first, so the row never glitches LOW when it becomes an output. */
        HAL_GPIO_WritePin(row_port[i], row_mask[i], GPIO_PIN_SET);
        GPIO_InitTypeDef init = {
            .Pin = row_mask[i],
            .Mode = GPIO_MODE_OUTPUT_PP,
            .Pull = GPIO_NOPULL,
            .Speed = GPIO_SPEED_FREQ_LOW,
        };
        HAL_GPIO_Init(row_port[i], &init);

        const BoardPin *col = &g_board_pins[col_roles[i]];
        col_port[i] = GpioMap_PortEnable(col->port);
        col_mask[i] = GpioMap_Mask(col);
        init = (GPIO_InitTypeDef){
            .Pin = col_mask[i],
            .Mode = GPIO_MODE_INPUT,
            .Pull = GPIO_PULLUP,
            .Speed = GPIO_SPEED_FREQ_LOW,
        };
        HAL_GPIO_Init(col_port[i], &init);
    }
}

/* The scan runs every 1 ms with a 100 us budget (plan §9.11), so it uses ST's
 * inline LL pin accessors rather than the out-of-line HAL calls. */
uint16_t Matrix_Scan(void)
{
    uint16_t cells = 0;
    for (unsigned r = 0; r < MATRIX_LINES; r++) {
        LL_GPIO_ResetOutputPin(row_port[r], row_mask[r]);
        Timebase_DelayUs(MATRIX_SETTLE_US); /* columns are read only after the settle time */
        for (unsigned c = 0; c < MATRIX_LINES; c++) {
            if (!LL_GPIO_IsInputPinSet(col_port[c], col_mask[c])) {
                cells |= (uint16_t)(1u << (r * MATRIX_LINES + c));
            }
        }
        /* Back HIGH before the next row is driven, or keys ghost into it. */
        LL_GPIO_SetOutputPin(row_port[r], row_mask[r]);
    }
    return cells;
}
