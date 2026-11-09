/* Microsecond timebase: TIM14 free-running at 1 MHz (plan §9.1 step 2). The
 * 16-bit counter is extended to 32 bits by counting overflows, so timestamps
 * wrap every ~71 minutes; all users take wrap-safe differences. */
#ifndef TIMEBASE_H
#define TIMEBASE_H

#include <stdint.h>

/* Starts TIM14. Calls Error_Handler on failure. */
void Timebase_Init(void);

/* Current time in microseconds. Safe from interrupts and the superloop. */
uint32_t Timebase_NowUs(void);

/* Busy-waits; for short settle times only. */
void Timebase_DelayUs(uint32_t us);

/* TIM14 overflow interrupt hook (irq_handlers.c). */
void Timebase_OnOverflowIrq(void);

#endif /* TIMEBASE_H */
