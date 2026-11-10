#include "adc_input.h"

#include "stm32g0xx_hal.h"

#include "app_config.h"
#include "error_handler.h"
#include "gpio_map.h"
#include "presets.h"

#if ADC_SAMPLE_CYCLES_X2 == 321u
#define ADC_SAMPLE_TIME ADC_SAMPLETIME_160CYCLES_5
#elif ADC_SAMPLE_CYCLES_X2 == 159u
#define ADC_SAMPLE_TIME ADC_SAMPLETIME_79CYCLES_5
#elif ADC_SAMPLE_CYCLES_X2 == 79u
#define ADC_SAMPLE_TIME ADC_SAMPLETIME_39CYCLES_5
#else
#error "ADC_SAMPLE_CYCLES_X2: add its ADC_SAMPLETIME_* constant here"
#endif

/* A 12-bit conversion takes the sampling time plus 12.5 ADC cycles (RM0454). */
#define ADC_CONVERSION_CYCLES_X2 (ADC_SAMPLE_CYCLES_X2 + 25u)
/* One pass over the longest real sequence (a preset's pots or faders). */
#define ADC_REFRESH_US                                                                             \
    (PRESET_MAX_ANALOG * ADC_OVERSAMPLING * ADC_CONVERSION_CYCLES_X2 / (2u * ADC_CLOCK_MHZ))
_Static_assert(ADC_REFRESH_US < ADC_REFRESH_MAX_US,
               "ADC sequence too slow: shorten ADC_SAMPLE_CYCLES_X2 or ADC_OVERSAMPLING");
_Static_assert(ADC_OVERSAMPLING == 16u || ADC_OVERSAMPLING == 1u, "ADC_OVERSAMPLING is 16 or 1");

volatile uint16_t g_adc_samples[BOARD_ADC_CHANNEL_COUNT];

static ADC_HandleTypeDef hadc1;
static DMA_HandleTypeDef hdma_adc1;

static const uint32_t ranks[BOARD_ADC_CHANNEL_COUNT] = {
    ADC_REGULAR_RANK_1, ADC_REGULAR_RANK_2, ADC_REGULAR_RANK_3, ADC_REGULAR_RANK_4,
    ADC_REGULAR_RANK_5, ADC_REGULAR_RANK_6, ADC_REGULAR_RANK_7,
};

static void init_dma(void)
{
    __HAL_RCC_DMA1_CLK_ENABLE();
    /* Half-word on both sides, or the channels interleave (task 5.1 pitfall). */
    hdma_adc1.Instance = DMA1_Channel1;
    hdma_adc1.Init.Request = DMA_REQUEST_ADC1;
    hdma_adc1.Init.Direction = DMA_PERIPH_TO_MEMORY;
    hdma_adc1.Init.PeriphInc = DMA_PINC_DISABLE;
    hdma_adc1.Init.MemInc = DMA_MINC_ENABLE;
    hdma_adc1.Init.PeriphDataAlignment = DMA_PDATAALIGN_HALFWORD;
    hdma_adc1.Init.MemDataAlignment = DMA_MDATAALIGN_HALFWORD;
    hdma_adc1.Init.Mode = DMA_CIRCULAR;
    hdma_adc1.Init.Priority = DMA_PRIORITY_LOW;
    if (HAL_DMA_Init(&hdma_adc1) != HAL_OK) {
        Error_Handler();
    }
    __HAL_LINKDMA(&hadc1, DMA_Handle, hdma_adc1);
}

void AdcInput_Init(const uint8_t *sources, uint8_t count)
{
    if (count == 0u || count > BOARD_ADC_CHANNEL_COUNT) {
        Error_Handler();
    }

    for (uint8_t i = 0; i < count; i++) {
        const BoardPin *pin = &g_board_pins[g_board_analog[sources[i]].pin];
        GPIO_InitTypeDef init = {
            .Pin = GpioMap_Mask(pin),
            .Mode = GPIO_MODE_ANALOG,
            .Pull = GPIO_NOPULL,
        };
        HAL_GPIO_Init(GpioMap_PortEnable(pin->port), &init);
    }

    __HAL_RCC_ADC_CONFIG(RCC_ADCCLKSOURCE_SYSCLK);
    __HAL_RCC_ADC_CLK_ENABLE();
    init_dma();

    hadc1.Instance = ADC1;
    hadc1.Init = (ADC_InitTypeDef){
        .ClockPrescaler = ADC_CLOCK_ASYNC_DIV1,
        .Resolution = ADC_RESOLUTION_12B,
        .DataAlign = ADC_DATAALIGN_RIGHT,
        /* Fully configurable sequencer: ranks take any channel order (the
         * fixed mode would sort them by channel number). */
        .ScanConvMode = ADC_SCAN_ENABLE,
        .EOCSelection = ADC_EOC_SEQ_CONV,
        .LowPowerAutoWait = DISABLE,
        .LowPowerAutoPowerOff = DISABLE,
        .ContinuousConvMode = ENABLE,
        .NbrOfConversion = count,
        .DiscontinuousConvMode = DISABLE,
        .ExternalTrigConv = ADC_SOFTWARE_START,
        .ExternalTrigConvEdge = ADC_EXTERNALTRIGCONVEDGE_NONE,
        .DMAContinuousRequests = ENABLE, /* keeps requesting with a circular DMA */
        .Overrun = ADC_OVR_DATA_OVERWRITTEN,
        .SamplingTimeCommon1 = ADC_SAMPLE_TIME,
        .SamplingTimeCommon2 = ADC_SAMPLE_TIME,
#if ADC_OVERSAMPLING == 16u
        .OversamplingMode = ENABLE,
        .Oversampling = {.Ratio = ADC_OVERSAMPLING_RATIO_16,
                         .RightBitShift = ADC_RIGHTBITSHIFT_NONE, /* keep full 16-sample sum (0-65520) */
                         .TriggeredMode = ADC_TRIGGEREDMODE_SINGLE_TRIGGER},
#else
        .OversamplingMode = DISABLE,
#endif
        .TriggerFrequencyMode = ADC_TRIGGER_FREQ_HIGH,
    };
    if (HAL_ADC_Init(&hadc1) != HAL_OK) {
        Error_Handler();
    }

    for (uint8_t i = 0; i < count; i++) {
        const ADC_ChannelConfTypeDef channel = {
            .Channel = __HAL_ADC_DECIMAL_NB_TO_CHANNEL(g_board_analog[sources[i]].adc_channel),
            .Rank = ranks[i],
            .SamplingTime = ADC_SAMPLINGTIME_COMMON_1,
        };
        if (HAL_ADC_ConfigChannel(&hadc1, &channel) != HAL_OK) {
            Error_Handler();
        }
    }

    /* Calibrate while the ADC is still disabled, before the first start. */
    if (HAL_ADCEx_Calibration_Start(&hadc1) != HAL_OK) {
        Error_Handler();
    }

    /* The DMA and ADC interrupts stay off in the NVIC: the buffer is read
     * from RAM, so nothing needs to run per conversion. */
    if (HAL_ADC_Start_DMA(&hadc1, (uint32_t *)g_adc_samples, count) != HAL_OK) {
        Error_Handler();
    }

    /* The first transfer-complete flag marks one full pass over the sequence. */
    const uint32_t start_ms = HAL_GetTick();
    while (__HAL_DMA_GET_FLAG(&hdma_adc1, __HAL_DMA_GET_TC_FLAG_INDEX(&hdma_adc1)) == 0u) {
        if ((uint32_t)(HAL_GetTick() - start_ms) > ADC_FIRST_SEQUENCE_TIMEOUT_MS) {
            Error_Handler();
        }
    }
}
