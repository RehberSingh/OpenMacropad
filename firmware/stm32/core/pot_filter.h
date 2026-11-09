/* Pot and fader filter (plan §9.4): one 12-bit ADC sample in, one stable
 * 7-bit value out, once per input tick.
 *   invert      reverses the travel (fader orientation, per preset entry)
 *   endpoints   the first and last endpoint_lsb of travel read as 0 and 127,
 *               so both ends are reachable and stable despite wiper and end
 *               resistance
 *   hysteresis  the value moves only once the sample is hysteresis_lsb past
 *               the edge of its current step, so noise of up to +-hysteresis_lsb
 *               on a step boundary never flickers
 * Reporting only on change is the dispatcher's job (Controls). */
#ifndef POT_FILTER_H
#define POT_FILTER_H

#include <stdbool.h>
#include <stdint.h>

#define POT_FILTER_RAW_MAX   4095u /* 12-bit ADC full scale */
#define POT_FILTER_VALUE_MAX 127u

typedef struct {
    uint16_t hysteresis_lsb;
    uint16_t endpoint_lsb;
    uint8_t invert;
    uint8_t primed; /* 0 until the first sample */
    uint8_t value;  /* current 7-bit output */
} PotFilter;

/* endpoint_lsb must be at least hysteresis_lsb, or the ends are unreachable
 * from the inside; both must leave room for 128 steps between the ends. */
void PotFilter_Init(PotFilter *filter, bool invert, uint16_t hysteresis_lsb, uint16_t endpoint_lsb);

/* Feeds one 12-bit sample (larger values are clamped) and returns the
 * filtered 7-bit value. The first sample sets the value directly. */
uint8_t PotFilter_Update(PotFilter *filter, uint16_t raw);

/* 12-bit sample -> 7-bit value with the endpoint zones, no hysteresis. */
uint8_t PotFilter_Scale(const PotFilter *filter, uint16_t raw);

#endif /* POT_FILTER_H */
