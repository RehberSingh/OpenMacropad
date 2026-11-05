/* RS-485 bus UART (uart0, GP0/GP1). Phase 1: idle-safe pin setup only. */
#ifndef BUS_UART_H
#define BUS_UART_H

/* Drives GP0 HIGH, then hands it to uart0 so TX idles HIGH. RX gets a pull-up.
 * Must run before USB starts (ADR 0005 §2). */
void BusUart_InitIdle(void);

#endif /* BUS_UART_H */
