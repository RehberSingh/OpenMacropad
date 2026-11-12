/* Fatal error handler (plan §9.9). */
#ifndef ERROR_HANDLER_H
#define ERROR_HANDLER_H

/* Interrupts off, PA2 forced HIGH so the bus is never jammed, red LED strobes
 * at 5 Hz. Debug builds stop at a breakpoint first. Release builds start the
 * IWDG if it is not running yet and let it reset the chip. Never returns. */
void Error_Handler(void) __attribute__((noreturn));

#endif /* ERROR_HANDLER_H */
