#include "pot_filter.h"

void PotFilter_Init(PotFilter *filter, bool invert, uint16_t hysteresis_lsb, uint16_t endpoint_lsb)
{
    *filter = (PotFilter){0};
    filter->hysteresis_lsb = hysteresis_lsb;
    filter->endpoint_lsb = endpoint_lsb;
    filter->invert = invert ? 1u : 0u;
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
