#include "pot_filter.h"

#define TAPER_SEGMENTS 32u

/* Audio-taper track at 33 evenly spaced points of travel: round(4095 *
 * (b^t - 1) / (b - 1)) with b = 32.11, which puts 15% of full scale at
 * mid-travel (Alps "15A"). Within 5 LSB of the exact inverse everywhere. */
static const uint16_t audio_taper[TAPER_SEGMENTS + 1u] = {
    0,    15,   32,   51,   71,   95,   121,  150,  182,  218,  258,
    302,  352,  407,  469,  538,  614,  700,  795,  901,  1019, 1151,
    1298, 1461, 1644, 1847, 2074, 2326, 2608, 2922, 3271, 3661, 4095,
};

void PotFilter_Init(PotFilter *filter, bool invert, PotTaper taper, uint16_t hysteresis_lsb,
                    uint16_t endpoint_lsb)
{
    *filter = (PotFilter){0};
    filter->hysteresis_lsb = hysteresis_lsb;
    filter->endpoint_lsb = endpoint_lsb;
    filter->invert = invert ? 1u : 0u;
    filter->taper = (uint8_t)taper;
}

uint16_t PotFilter_AudioToLinear(uint16_t raw)
{
    if (raw >= POT_FILTER_RAW_MAX) {
        return POT_FILTER_RAW_MAX;
    }
    uint32_t k = 0;
    while (raw >= audio_taper[k + 1u]) {
        k++;
    }
    /* Straight line between the two points of travel around the sample. */
    const uint32_t step = (POT_FILTER_RAW_MAX + 1u) / TAPER_SEGMENTS;
    const uint32_t travel =
        k * step + ((uint32_t)raw - audio_taper[k]) * step / (audio_taper[k + 1u] - audio_taper[k]);
    return travel > POT_FILTER_RAW_MAX ? (uint16_t)POT_FILTER_RAW_MAX : (uint16_t)travel;
}

uint8_t PotFilter_Scale(const PotFilter *filter, uint16_t raw)
{
    const uint32_t low = filter->endpoint_lsb;
    const uint32_t high = POT_FILTER_RAW_MAX - filter->endpoint_lsb;
    if (raw <= low) {
        return 0u;
    }
    if (raw >= high) {
        return POT_FILTER_VALUE_MAX;
    }
    /* 128 equal steps between the endpoint zones. */
    const uint32_t value = ((uint32_t)raw - low) * (POT_FILTER_VALUE_MAX + 1u) / (high - low);
    return value > POT_FILTER_VALUE_MAX ? (uint8_t)POT_FILTER_VALUE_MAX : (uint8_t)value;
}

uint8_t PotFilter_Update(PotFilter *filter, uint16_t raw)
{
    if (raw > POT_FILTER_RAW_MAX) {
        raw = POT_FILTER_RAW_MAX;
    }
    if (filter->invert != 0u) {
        raw = (uint16_t)(POT_FILTER_RAW_MAX - raw);
    }
    if (filter->taper == (uint8_t)POT_TAPER_AUDIO) {
        raw = PotFilter_AudioToLinear(raw);
    }
    if (filter->primed == 0u) {
        filter->primed = 1u;
        filter->value = PotFilter_Scale(filter, raw);
        return filter->value;
    }

    /* Move up only if the sample is still above the step after taking the
     * hysteresis off, and down only if it is still below after adding it. */
    const uint32_t h = filter->hysteresis_lsb;
    const uint32_t below = raw > h ? raw - h : 0u;
    const uint32_t above = raw + h < POT_FILTER_RAW_MAX ? raw + h : POT_FILTER_RAW_MAX;
    const uint8_t up = PotFilter_Scale(filter, (uint16_t)below);
    const uint8_t down = PotFilter_Scale(filter, (uint16_t)above);
    if (up > filter->value) {
        filter->value = up;
    } else if (down < filter->value) {
        filter->value = down;
    }
    return filter->value;
}
