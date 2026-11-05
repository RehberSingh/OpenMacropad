#include "rs485.h"

#include "stm32g0xx_hal.h"

#include "bus_tx.h"
#include "error_handler.h"
#include "gpio_map.h"
#include "led.h"
#include "link_config.h"
#include "protocol.h"
#include "rx_ring.h"
#include "timebase.h"

static UART_HandleTypeDef huart2;
static Diag *diag;

static uint8_t rx_byte;
static volatile bool tx_active;

static volatile uint8_t ring_bytes[RS485_RX_RING_SIZE];
static volatile uint32_t ring_times[RS485_RX_RING_SIZE];
static RxRing ring;

static void configure_pin(BoardPinRole role)
{
    const BoardPin *pin = &g_board_pins[role];
    GPIO_TypeDef *port = GpioMap_PortEnable(pin->port);
    GPIO_InitTypeDef init = {
        .Pin = GpioMap_Mask(pin),
        .Mode = GPIO_MODE_AF_PP,
        .Pull = pin->pull == PIN_PULL_UP ? GPIO_PULLUP : GPIO_NOPULL,
        .Speed = GPIO_SPEED_FREQ_HIGH,
        .Alternate = pin->af,
    };
    HAL_GPIO_Init(port, &init);
}

static void arm_receive(void)
{
    (void)HAL_UART_Receive_IT(&huart2, &rx_byte, 1u);
}

void Rs485_Init(Diag *diag_counters)
{
    diag = diag_counters;
    if (!RxRing_Init(&ring, ring_bytes, ring_times, RS485_RX_RING_SIZE)) {
        Error_Handler();
    }

    __HAL_RCC_USART2_CLK_ENABLE();

    /* RX first: the breakout's RO output floats while any node sends a 0, so
     * PA3 has its pull-up before the receiver is enabled. PA2 stays GPIO-high. */
    configure_pin(BOARD_PIN_BUS_RX);

    huart2.Instance = USART2;
    huart2.Init.BaudRate = PROTO_BAUD;
    huart2.Init.WordLength = UART_WORDLENGTH_8B;
    huart2.Init.StopBits = UART_STOPBITS_1;
    huart2.Init.Parity = UART_PARITY_NONE;
    huart2.Init.Mode = UART_MODE_TX_RX;
    huart2.Init.HwFlowCtl = UART_HWCONTROL_NONE;
    huart2.Init.OverSampling = UART_OVERSAMPLING_16;
    huart2.Init.OneBitSampling = UART_ONE_BIT_SAMPLE_DISABLE; /* 3-sample majority: noise flag */
    huart2.Init.ClockPrescaler = UART_PRESCALER_DIV1;
    huart2.AdvancedInit.AdvFeatureInit = UART_ADVFEATURE_NO_INIT;
    /* No FIFO on the G030's USART2 (IS_UART_FIFO_INSTANCE is USART1 only), so
     * RXNE fires for every byte. No receiver timeout is used. */
    if (HAL_UART_Init(&huart2) != HAL_OK) {
        Error_Handler();
    }

    /* The USART is enabled and its TX idles HIGH: hand PA2 over. Its output
     * register is already HIGH, so the mode change cannot glitch LOW. */
    configure_pin(BOARD_PIN_BUS_TX);

    HAL_NVIC_SetPriority(USART2_IRQn, IRQ_PRIO_USART2, 0u);
    HAL_NVIC_EnableIRQ(USART2_IRQn);
    arm_receive();
}

bool Rs485_Pop(uint8_t *byte, uint32_t *time_us)
{
    return RxRing_Pop(&ring, byte, time_us);
}

uint32_t Rs485_RxOverflows(void)
{
    return ring.overflows;
}

bool Rs485_Send(const uint8_t *frame, size_t len, uint32_t *first_byte_us)
{
    tx_active = true;
    *first_byte_us = Timebase_NowUs();
    /* HAL_UART_Transmit waits for TC after the last byte, so the line is idle
     * (and the breakout's driver off) when it returns. */
    const HAL_StatusTypeDef status =
        HAL_UART_Transmit(&huart2, frame, (uint16_t)len, RS485_TX_TIMEOUT_MS);
    tx_active = false;

    /* Discard the echo: bytes that arrived while we were sending. */
    RxRing_Clear(&ring);

    if (status != HAL_OK) {
        Diag_Count(&diag->tx_timeouts);
        /* Never leave the bus driven: make sure PA2 idles HIGH again. */
        (void)HAL_UART_AbortTransmit(&huart2);
        return false;
    }
    return true;
}

void Rs485_OnIrq(void)
{
    HAL_UART_IRQHandler(&huart2);
}

/* HAL callbacks: interrupt context. Store, re-arm, return (plan §7.2.4). */

void HAL_UART_RxCpltCallback(UART_HandleTypeDef *huart)
{
    if (huart->Instance != USART2) {
        return;
    }
    const uint32_t now_us = Timebase_NowUs();
#ifdef MACROPAD_BENCH_PROBES
    /* Bench build: the yellow LED pin toggles on every RX interrupt, so a logic
     * analyser on PC13 vs PA3 shows each byte's interrupt latency (task 3.4). */
    Led_Toggle(LED_YELLOW);
#endif
    if (!tx_active) {
        RxRing_Push(&ring, rx_byte, now_us);
    }
    arm_receive();
}

void HAL_UART_ErrorCallback(UART_HandleTypeDef *huart)
{
    if (huart->Instance != USART2) {
        return;
    }
    /* Our own echo is garbage by design (ADR 0005): don't count it. */
    if (!tx_active) {
        const uint32_t errors = huart->ErrorCode;
        if (errors & HAL_UART_ERROR_ORE) {
            Diag_Count(&diag->uart_overruns);
        }
        if (errors & HAL_UART_ERROR_FE) {
            Diag_Count(&diag->uart_framing_errors);
        }
        if (errors & HAL_UART_ERROR_NE) {
            Diag_Count(&diag->uart_noise_errors);
        }
    }
    /* An overrun aborts reception; framing/noise errors do not. */
    if (huart->RxState == HAL_UART_STATE_READY) {
        arm_receive();
    }
}
