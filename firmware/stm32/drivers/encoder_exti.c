#include "encoder_exti.h"

#include <stdbool.h>

#include "stm32g0xx_hal.h"
#include "stm32g0xx_ll_gpio.h"

#include "board_pins.h"
#include "error_handler.h"
#include "gpio_map.h"
#include "link_config.h"
#include "quadrature.h"

typedef struct {
    GPIO_TypeDef *port_a;
    GPIO_TypeDef *port_b;
    uint16_t mask_a;
    uint16_t mask_b;
    QuadDec dec;             /* touched only by the interrupt after init */
    volatile int32_t counts; /* added by the interrupt, taken by the main loop */
} ExtiEncoder;

static ExtiEncoder encoders[BOARD_ENCODER_COUNT];
static uint8_t active; /* bit per BoardEncoderId */
static uint16_t lines; /* EXTI lines in use, bit = pin number */

static void init_pin(const BoardPin *pin, GPIO_TypeDef **port, uint16_t *mask)
{
    *port = GpioMap_PortEnable(pin->port);
    *mask = GpioMap_Mask(pin);
    GPIO_InitTypeDef init = {
        .Pin = *mask,
        .Mode = GPIO_MODE_IT_RISING_FALLING,
        .Pull = GPIO_PULLUP, /* the encoder common goes to GND */
        .Speed = GPIO_SPEED_FREQ_LOW,
    };
    HAL_GPIO_Init(*port, &init);
}

static IRQn_Type vector_for(uint8_t pin_number)
{
    if (pin_number <= 1u) {
        return EXTI0_1_IRQn;
    }
    return pin_number <= 3u ? EXTI2_3_IRQn : EXTI4_15_IRQn;
}

void EncoderExti_Init(uint8_t encoder)
{
    const BoardEncoder *board = &g_board_encoders[encoder];
    if (board->backend != ENC_BACKEND_EXTI) {
        Error_Handler();
    }
    ExtiEncoder *enc = &encoders[encoder];
    const BoardPin *pin_a = &g_board_pins[board->pin_a];
    const BoardPin *pin_b = &g_board_pins[board->pin_b];

    /* An encoder set up earlier can share an EXTI vector with this one and
     * already have it enabled. Interrupts stay off until `lines` holds the new
     * pins: an edge on a line missing from it would never be cleared. */
    const uint32_t primask = __get_PRIMASK();
    __disable_irq();
    init_pin(pin_a, &enc->port_a, &enc->mask_a);
    init_pin(pin_b, &enc->port_b, &enc->mask_b);

    /* Start from the levels now, before any interrupt can step the decoder. */
    QuadDec_Init(&enc->dec, LL_GPIO_IsInputPinSet(enc->port_a, enc->mask_a) != 0u,
                 LL_GPIO_IsInputPinSet(enc->port_b, enc->mask_b) != 0u);
    enc->counts = 0;
    active |= (uint8_t)(1u << encoder);
    lines |= (uint16_t)(enc->mask_a | enc->mask_b);
    __set_PRIMASK(primask);

    const IRQn_Type vectors[2] = {vector_for(pin_a->pin), vector_for(pin_b->pin)};
    for (unsigned i = 0; i < 2u; i++) {
        HAL_NVIC_SetPriority(vectors[i], IRQ_PRIO_EXTI, 0u);
        HAL_NVIC_EnableIRQ(vectors[i]);
    }
}

int32_t EncoderExti_TakeCounts(uint8_t encoder)
{
    ExtiEncoder *enc = &encoders[encoder];
    const uint32_t primask = __get_PRIMASK();
    __disable_irq();
    const int32_t counts = enc->counts;
    enc->counts = 0;
    __set_PRIMASK(primask);
    return counts;
}

void EncoderExti_OnIrq(void)
{
    /* HAL_GPIO_EXTI_IRQHandler clears each pending edge and calls the rising
     * or falling callback; lines not pending are skipped. */
    for (uint16_t remaining = lines, mask = 1u; remaining != 0u; mask = (uint16_t)(mask << 1)) {
        if ((remaining & mask) != 0u) {
            remaining = (uint16_t)(remaining & ~mask);
            HAL_GPIO_EXTI_IRQHandler(mask);
        }
    }
}

/* Either edge on A or B: step the decoder of the encoder that owns the pin. */
static void on_edge(uint16_t mask)
{
    for (uint8_t i = 0; i < BOARD_ENCODER_COUNT; i++) {
        ExtiEncoder *enc = &encoders[i];
        if ((active & (1u << i)) == 0u || (mask != enc->mask_a && mask != enc->mask_b)) {
            continue;
        }
        enc->counts +=
            QuadDec_Step(&enc->dec, LL_GPIO_IsInputPinSet(enc->port_a, enc->mask_a) != 0u,
                         LL_GPIO_IsInputPinSet(enc->port_b, enc->mask_b) != 0u);
    }
}

void HAL_GPIO_EXTI_Rising_Callback(uint16_t GPIO_Pin)
{
    on_edge(GPIO_Pin);
}

void HAL_GPIO_EXTI_Falling_Callback(uint16_t GPIO_Pin)
{
    on_edge(GPIO_Pin);
}
