/* Pot and fader filter (plan §9.4): one 16x-oversampled ADC sample (0-65520)
 * in, one stable 7-bit value out, once per input tick.
 *   invert      reverses the travel (fader orientation, per preset entry)
 *   taper       POT_TAPER_AUDIO turns a logarithmic (audio, 15% resistance at
 *               mid-travel) track back into linear travel, after the invert
 *   endpoints   the first and last endpoint_lsb of travel read as 0 and 127,
 *               so both ends are reachable and stable despite wiper and end
 *               resistance
 *   hysteresis  the value moves only once the sample is hysteresis_lsb past
 *               the edge of its current step (applied in both raw ADC space
 *               and linearized travel space for audio-taper inputs), so noise
 *               on a step boundary never flickers while keeping reversal
 *               deadband small across the whole stroke
 * Reporting only on change is the dispatcher's job (Controls). */
#ifndef POT_FILTER_H
#define POT_FILTER_H

#include <stdbool.h>
#include <stdint.h>

#define POT_FILTER_ADC_MAX      4095u /* single 12-bit ADC conversion full scale */
#define POT_FILTER_OVERSAMPLING 16u   /* 16x hardware oversampling sum factor */
#define POT_FILTER_RAW_MAX      (POT_FILTER_ADC_MAX * POT_FILTER_OVERSAMPLING) /* 65520u */
#define POT_FILTER_VALUE_MAX    127u

typedef enum {
    POT_TAPER_LINEAR = 0, /* resistance follows travel */
    POT_TAPER_AUDIO = 1,  /* logarithmic, slow at the low end of the (inverted) travel */
} PotTaper;

typedef struct {
    uint16_t hysteresis_lsb;
    uint16_t endpoint_lsb;
    uint8_t invert;
    uint8_t taper;  /* PotTaper */
    uint8_t primed; /* 0 until the first sample */
    uint8_t value;  /* current 7-bit output */
} PotFilter;

/* endpoint_lsb must be at least hysteresis_lsb, or the ends are unreachable
 * from the inside; both must leave room for 128 steps between the ends. */
void PotFilter_Init(PotFilter *filter, bool invert, PotTaper taper, uint16_t hysteresis_lsb,
                    uint16_t endpoint_lsb);

/* Feeds one sample (0-POT_FILTER_RAW_MAX; larger values are clamped) and
 * returns the filtered 7-bit value. The first sample sets the value directly. */
uint8_t PotFilter_Update(PotFilter *filter, uint16_t raw);

/* Travel sample (0-POT_FILTER_RAW_MAX) -> 7-bit value with the endpoint zones,
 * no hysteresis. A tapered sample must go through PotFilter_AudioToLinear first. */
uint8_t PotFilter_Scale(const PotFilter *filter, uint16_t raw);

/* Sample of an audio-taper track (0-POT_FILTER_RAW_MAX) -> linear travel
 * (0-POT_FILTER_RAW_MAX). Monotonic, 0 -> 0, MAX -> MAX, and mid-travel (15%
 * of full scale) -> 32768. */
uint16_t PotFilter_AudioToLinear(uint16_t raw);

#endif /* POT_FILTER_H */
