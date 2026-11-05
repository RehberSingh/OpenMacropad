/* RS-485 TX pin guard (ADR 0005 §2). */
#ifndef BUS_TX_H
#define BUS_TX_H

/* Drives PA2 HIGH as a GPIO output. A LOW or floating TX turns the auto-direction
 * breakout's driver on and jams the whole bus. Safe to call before HAL_Init and
 * with interrupts disabled. */
void BusTx_HoldHigh(void);

#endif /* BUS_TX_H */
