#include "encoder_tim.h"

#include "stm32g0xx_hal.h"

#include "app_config.h"
#include "board_pins.h"
#include "error_handler.h"
#include "gpio_map.h"

static TIM_HandleTypeDef htim1;
static TIM_HandleTypeDef htim3;

static TIM_HandleTypeDef *handle_for(uint8_t encoder)
{
    switch (g_board_encoders[encoder].backend) {
        case ENC_BACKEND_TIM1:
            return &htim1;
        case ENC_BACKEND_TIM3:
            return &htim3;
        default:
            return NULL;
    }
}

static void init_pin(const BoardPin *pin)
{
    /* The remap must be in place before the pin is configured, or TIM1_CH2
     * never sees the PA11 pad (task 6.3 pitfall). */
    if ((pin->flags & PIN_FLAG_PA11_REMAP) != 0u) {
        __HAL_RCC_SYSCFG_CLK_ENABLE();
        HAL_SYSCFG_EnableRemap(SYSCFG_REMAP_PA11);
    }
    GPIO_InitTypeDef init = {
        .Pin = GpioMap_Mask(pin),
        .Mode = GPIO_MODE_AF_PP,
        .Pull = GPIO_PULLUP, /* the encoder common goes to GND */
        .Speed = GPIO_SPEED_FREQ_LOW,
        .Alternate = pin->af,
    };
    HAL_GPIO_Init(GpioMap_PortEnable(pin->port), &init);
}

void EncoderTim_Init(uint8_t encoder)
{
    TIM_HandleTypeDef *htim = handle_for(encoder);
    if (htim == NULL) {
        Error_Handler();
    }
    const BoardEncoder *enc = &g_board_encoders[encoder];
    init_pin(&g_board_pins[enc->pin_a]);
    init_pin(&g_board_pins[enc->pin_b]);

    if (htim == &htim1) {
        __HAL_RCC_TIM1_CLK_ENABLE();
        htim->Instance = TIM1;
    } else {
        __HAL_RCC_TIM3_CLK_ENABLE();
        htim->Instance = TIM3;
    }
    htim->Init.Prescaler = 0u;
    htim->Init.CounterMode = TIM_COUNTERMODE_UP;
    htim->Init.Period = 0xFFFFu;
    htim->Init.ClockDivision = TIM_CLOCKDIVISION_DIV1;
    htim->Init.RepetitionCounter = 0u; /* TIM1's advanced features stay off */
    htim->Init.AutoReloadPreload = TIM_AUTORELOAD_PRELOAD_DISABLE;

    TIM_Encoder_InitTypeDef config = {
        .EncoderMode = TIM_ENCODERMODE_TI12, /* both edges of both channels */
        .IC1Polarity = TIM_ICPOLARITY_RISING,
        .IC1Selection = TIM_ICSELECTION_DIRECTTI,
        .IC1Prescaler = TIM_ICPSC_DIV1,
        .IC1Filter = ENC_TIM_INPUT_FILTER,
        .IC2Polarity = TIM_ICPOLARITY_RISING,
        .IC2Selection = TIM_ICSELECTION_DIRECTTI,
        .IC2Prescaler = TIM_ICPSC_DIV1,
        .IC2Filter = ENC_TIM_INPUT_FILTER,
    };
    if (HAL_TIM_Encoder_Init(htim, &config) != HAL_OK) {
        Error_Handler();
    }
    if (HAL_TIM_Encoder_Start(htim, TIM_CHANNEL_ALL) != HAL_OK) {
        Error_Handler();
    }
}

uint16_t EncoderTim_Count(uint8_t encoder)
{
    return (uint16_t)__HAL_TIM_GET_COUNTER(handle_for(encoder));
}
