/* RS-485 bus UART: uart0 on GP0 (TX) / GP1 (RX) through the external
 * auto-direction breakout (plan §10.4, ADR 0005). No DE pin exists.
 *
 *   RX: interrupt drains the hardware FIFO into a ring of (byte, us). The
 *       FIFO's RX-timeout interrupt can delay a byte by ~32 bit times; the
 *       scheduler's timeouts allow for that.
 *   TX: write, wait until the UART is fully idle, then discard the echo. */
#ifndef BUS_UART_H
#define BUS_UART_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "bus_monitor.h"

/* Drives GP0 HIGH, then hands it to uart0 so TX idles HIGH. RX gets a pull-up.
 * Must run before USB starts (ADR 0005 §2). */
void BusUart_InitIdle(void);

/* Enables the RX interrupt. Call after BusUart_InitIdle. */
void BusUart_Start(void);

/* Next received byte and when the interrupt saw it. */
bool BusUart_Pop(uint8_t *byte, uint32_t *time_us);

/* Sends and returns once the last stop bit is out and the echo is flushed. */
void BusUart_Send(const uint8_t *data, size_t len);

void BusUart_GetCounters(BusUartCounters *counters);

#endif /* BUS_UART_H */
