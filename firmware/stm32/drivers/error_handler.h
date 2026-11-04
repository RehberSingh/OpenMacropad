/* Fatal error handler (plan §9.9). */
#ifndef ERROR_HANDLER_H
#define ERROR_HANDLER_H

/* Interrupts off, PA2 forced HIGH so the bus is never jammed, red LED strobes at 5 Hz.
 * Never returns. (The watchdog that resets the chip from here arrives in Phase 7.) */
void Error_Handler(void) __attribute__((noreturn));

#endif /* ERROR_HANDLER_H */
