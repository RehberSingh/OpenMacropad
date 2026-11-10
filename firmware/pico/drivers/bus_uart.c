#include "bus_uart.h"

#include "hardware/gpio.h"
#include "hardware/irq.h"
#include "hardware/sync.h"
#include "hardware/uart.h"
#include "pico/time.h"

#include "hub_config.h"
#include "hub_pins.h"
#include "rx_ring.h"

#define BUS_UART UART_INSTANCE(HUB_BUS_UART_INDEX)

static volatile uint8_t ring_bytes[HUB_BUS_RX_RING_SIZE];
static volatile uint32_t ring_times[HUB_BUS_RX_RING_SIZE];
static RxRing ring;

static volatile bool tx_active;
static volatile uint32_t overruns;
static volatile uint32_t framing_errors;
static volatile uint32_t breaks;
static volatile uint32_t rx_bytes;
static volatile uint32_t echo_bytes;

static void on_bus_uart_irq(void)
{
    uart_hw_t *hw = uart_get_hw(BUS_UART);
    while (uart_is_readable(BUS_UART)) {
        /* Raw data-register read: the SDK's uart_getc() drops the per-byte
         * error bits (overrun, break, framing), and there is no SDK accessor
         * for them. Reading DR returns the byte and its flags together. */
        const uint32_t dr = hw->dr;
        const uint32_t now_us = time_us_32();
        if (tx_active) {
            echo_bytes++;
            continue; /* our own echo: garbage by design (ADR 0005 §4) */
        }
        rx_bytes++;
        if (dr & UART_UARTDR_OE_BITS) {
            overruns++;
        }
        if (dr & UART_UARTDR_BE_BITS) {
            breaks++; /* RX held LOW for a whole frame: a node is jamming the bus */
            continue;
        }
        if (dr & (UART_UARTDR_FE_BITS | UART_UARTDR_PE_BITS)) {
            framing_errors++;
            continue; /* not a valid byte; the frame will fail its CRC or time out */
        }
        RxRing_Push(&ring, (uint8_t)(dr & 0xFFu), now_us);
    }
}

void BusUart_InitIdle(void)
{
#if defined(HUB_BUS_TX_KEYS_DE)
    /* GP0 drives the transceiver's DE and its D input is tied LOW, so the
     * driver may only send a 0. The pin's output is inverted: a 0 bit enables
     * the driver, idle and 1 bits leave the bus to the bias resistors - the
     * same bus behaviour as the auto-direction breakout (ADR 0005). DE must be
     * LOW whenever we are not sending, so GP0 gets a pull-down and is driven
     * LOW (logical HIGH through the inversion) before the UART owns it. */
    gpio_pull_down(HUB_PIN_BUS_TX);
    gpio_init(HUB_PIN_BUS_TX); /* selecting a function clears the override */
    gpio_set_outover(HUB_PIN_BUS_TX, GPIO_OVERRIDE_INVERT);
    gpio_put(HUB_PIN_BUS_TX, true);
    gpio_set_dir(HUB_PIN_BUS_TX, GPIO_OUT);

    uart_init(BUS_UART, HUB_BUS_BAUD);
    /* Switching to the UART clears the override again; restore it at once so
     * DE sees at most a few clock cycles of HIGH, far shorter than a bit. */
    const uint32_t saved = save_and_disable_interrupts();
    gpio_set_function(HUB_PIN_BUS_TX, GPIO_FUNC_UART);
    gpio_set_outover(HUB_PIN_BUS_TX, GPIO_OVERRIDE_INVERT);
    restore_interrupts(saved);
#else
    /* A LOW or floating TX turns the auto-direction breakout's driver on and
     * jams the whole bus, so hold it HIGH as a GPIO before the UART owns it. */
    gpio_init(HUB_PIN_BUS_TX);
    gpio_put(HUB_PIN_BUS_TX, true);
    gpio_set_dir(HUB_PIN_BUS_TX, GPIO_OUT);

    uart_init(BUS_UART, HUB_BUS_BAUD);
    gpio_set_function(HUB_PIN_BUS_TX, GPIO_FUNC_UART);
#endif

    /* The breakout's RO output floats while any node transmits a 0. */
    gpio_pull_up(HUB_PIN_BUS_RX);
    gpio_set_function(HUB_PIN_BUS_RX, GPIO_FUNC_UART);
}

void BusUart_Start(void)
{
    (void)RxRing_Init(&ring, ring_bytes, ring_times, HUB_BUS_RX_RING_SIZE);
    const unsigned irq = UART_IRQ_NUM(BUS_UART);
    irq_set_exclusive_handler(irq, on_bus_uart_irq);
    irq_set_enabled(irq, true);
    uart_set_irqs_enabled(BUS_UART, true, false);
}

bool BusUart_Pop(uint8_t *byte, uint32_t *time_us)
{
    return RxRing_Pop(&ring, byte, time_us);
}

void BusUart_Send(const uint8_t *data, size_t len)
{
    tx_active = true;
    uart_write_blocking(BUS_UART, data, len);
    uart_tx_wait_blocking(BUS_UART); /* until the last stop bit has left */

    /* Flush the echo still in the hardware FIFO, then anything already queued.
     * The ring is cleared before interrupts come back, so a reply byte that
     * arrives straight after is kept. */
    const uint32_t saved = save_and_disable_interrupts();
    while (uart_is_readable(BUS_UART)) {
        (void)uart_get_hw(BUS_UART)->dr;
        echo_bytes++;
    }
    RxRing_Clear(&ring);
    tx_active = false;
    restore_interrupts(saved);
}

void BusUart_GetCounters(BusUartCounters *counters)
{
    counters->overruns = overruns;
    counters->framing_errors = framing_errors;
    counters->breaks = breaks;
    counters->ring_overflows = ring.overflows;
    counters->rx_bytes = rx_bytes;
    counters->echo_bytes = echo_bytes;
}
