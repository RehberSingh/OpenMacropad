/* RS-485 bus driver: USART2 on PA2/PA3 through the external auto-direction
 * breakout (plan §9.7, ADR 0005). No DE pin exists. 115200 8N1.
 *
 *   RX: one lean interrupt per byte (USART2 on the G030 has no FIFO) pushes
 *       (byte, us timestamp) into a ring; the superloop pops it.
 *   TX: blocking with a timeout, then waits for TC, then discards everything
 *       received while sending (the echo is garbage, ADR 0005 §4).
 *   Errors (overrun, framing, noise) are counted in diag and reception is
 *       re-armed; they never reach Error_Handler. */
#ifndef RS485_H
#define RS485_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "diag.h"

/* Call after BusTx_HoldHigh() and Timebase_Init(). PA2 moves from GPIO-high to
 * the USART only once the USART is enabled and idling HIGH, so the bus never
 * sees a LOW. Calls Error_Handler on init failure. */
void Rs485_Init(Diag *diag);

/* Next received byte and the time its stop bit completed (ISR timestamp). */
bool Rs485_Pop(uint8_t *byte, uint32_t *time_us);

/* Sends a frame and returns once the last stop bit is out and the echo has been
 * flushed. *first_byte_us is when transmission started. Returns false on a TX
 * timeout (counted in diag). */
bool Rs485_Send(const uint8_t *frame, size_t len, uint32_t *first_byte_us);

/* Bytes dropped because the ring was full. */
uint32_t Rs485_RxOverflows(void);

/* USART2 interrupt hook (irq_handlers.c). */
void Rs485_OnIrq(void);

#endif /* RS485_H */
