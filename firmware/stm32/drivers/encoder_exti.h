/* Software quadrature encoders on pin interrupts (plan §4.4, §9.5): Enc1 on
 * PB2/PB1 and Enc4 on PB4/PB3. Both edges of A and B interrupt; the callback
 * reads both pin levels, steps the core decoder and adds the result to a
 * count. The main loop takes the count inside a short critical section.
 *
 * The G0 HAL has separate rising and falling callbacks, and the lines share
 * three vectors (EXTI0_1, EXTI2_3, EXTI4_15); all three call
 * EncoderExti_OnIrq. */
#ifndef ENCODER_EXTI_H
#define ENCODER_EXTI_H

#include <stdint.h>

/* Configures board encoder `encoder` (BoardEncoderId) for pin interrupts,
 * reads its starting levels and enables its vectors. Calls Error_Handler if
 * its backend is not EXTI. */
void EncoderExti_Init(uint8_t encoder);

/* Quadrature counts since the last call (positive = A leads B), and zero. */
int32_t EncoderExti_TakeCounts(uint8_t encoder);

/* From the EXTI interrupt handlers: services every configured line. */
void EncoderExti_OnIrq(void);

#endif /* ENCODER_EXTI_H */
