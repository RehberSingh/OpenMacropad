/* Hardware quadrature encoders (plan §4.4, §9.5): Enc2 on TIM3, Enc3 on TIM1.
 * Encoder mode 3 counts both edges of both channels (x4) into a free-running
 * 16-bit counter; the core turns counter differences into detents. Enc3A
 * reaches TIM1_CH2 only through the PA11 -> PA9 remap (ADR 0004 amendment),
 * which is set before its pin is configured. */
#ifndef ENCODER_TIM_H
#define ENCODER_TIM_H

#include <stdint.h>

/* Starts counting board encoder `encoder` (BoardEncoderId) on its timer.
 * Calls Error_Handler if its backend is not TIM1 or TIM3, or on HAL failure. */
void EncoderTim_Init(uint8_t encoder);

/* The encoder's 16-bit counter now. It wraps; read differences as signed. */
uint16_t EncoderTim_Count(uint8_t encoder);

#endif /* ENCODER_TIM_H */
