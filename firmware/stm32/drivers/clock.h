/* System clock (D13). */
#ifndef CLOCK_H
#define CLOCK_H

/* SYSCLK = HSI16 / 1 = 16 MHz, no PLL, AHB and APB undivided, flash latency 0.
 * Calls Error_Handler on failure. */
void Clock_Init(void);

#endif /* CLOCK_H */
