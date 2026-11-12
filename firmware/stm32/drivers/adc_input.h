/* Pots and faders through ADC1 (plan §9.4). The ADC converts a sequence of
 * board analog inputs over and over, and a circular DMA writes each result
 * into a RAM buffer, so reading a sample never waits and never interrupts.
 * The driver knows nothing about presets: the caller passes the inputs in
 * the order it wants them. */
#ifndef ADC_INPUT_H
#define ADC_INPUT_H

#include <stdint.h>

#include "app_config.h"
#include "board_pins.h"

/* Latest 16x-oversampled result (0-65520) of each sequence entry, written by
 * DMA. A global so a debugger can watch it (task 5.1). */
extern volatile uint16_t g_adc_samples[BOARD_ADC_CHANNEL_COUNT];

/* Sets the inputs' pins to analog, calibrates ADC1, starts the sequence
 * sources[0..count) (BoardAnalogId, any order, count 1-BOARD_ADC_CHANNEL_COUNT)
 * and waits for the first full pass, so every sample is real on return.
 * Calls Error_Handler on failure. */
void AdcInput_Init(const uint8_t *sources, uint8_t count);

/* Latest sample on the 16x-oversampled scale (0-65520) of sequence entry index. */
static inline uint16_t AdcInput_Sample(uint8_t index)
{
#if ADC_OVERSAMPLING == 16u
    return g_adc_samples[index];
#else
    return (uint16_t)(g_adc_samples[index] * 16u);
#endif
}

#endif /* ADC_INPUT_H */
