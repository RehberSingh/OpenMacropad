#include "pot_filter.h"

#define TAPER_SEGMENTS 64u

/* Audio-taper track at 65 evenly spaced points of travel on the 16x-oversampled
 * ADC scale (0-65520): round(65520 * (b^t - 1) / (b - 1)) with b = 32.111,
 * which puts 15% of full scale (9828 = 614.25 * 16) at mid-travel (Alps "15A").
 * Rounded interpolation across 64 segments stays within 0.6 12-bit LSB of the
 * exact analytical inverse everywhere. */
static const uint16_t audio_taper[TAPER_SEGMENTS + 1u] = {
    0u,     117u,   241u,   372u,   510u,   656u,   809u,   972u,   1143u,  1324u,  1515u,
    1717u,  1930u,  2155u,  2392u,  2643u,  2907u,  3187u,  3481u,  3793u,  4121u,  4468u,
    4834u,  5221u,  5629u,  6060u,  6515u,  6995u,  7502u,  8037u,  8602u,  9198u,  9828u,
    10493u, 11195u, 11935u, 12718u, 13543u, 14415u, 15335u, 16307u, 17332u, 18415u, 19558u,
    20765u, 22039u, 23384u, 24804u, 26303u, 27885u, 29556u, 31319u, 33181u, 35147u, 37222u,
    39412u, 41725u, 44167u, 46744u, 49465u, 52338u, 55370u, 58572u, 61952u, 65520u,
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
    /* 6-step binary search across the 64 segments. */
    uint32_t k = 0;
    for (uint32_t s = TAPER_SEGMENTS >> 1u; s > 0u; s >>= 1u) {
        if (raw >= audio_taper[k + s]) {
            k += s;
        }
    }
    /* Nearest-integer linear interpolation between the two travel knots. */
    const uint32_t step = (POT_FILTER_RAW_MAX + POT_FILTER_OVERSAMPLING) / TAPER_SEGMENTS;
    const uint32_t span = (uint32_t)audio_taper[k + 1u] - audio_taper[k];
    const uint32_t num = ((uint32_t)raw - audio_taper[k]) * step;
    const uint32_t travel = k * step + (num + (span >> 1u)) / span;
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
    if (filter->primed == 0u) {
        filter->primed = 1u;
        const uint16_t first =
            filter->taper == (uint8_t)POT_TAPER_AUDIO ? PotFilter_AudioToLinear(raw) : raw;
        filter->value = PotFilter_Scale(filter, first);
        return filter->value;
    }

    /* Move up only if the sample is still above the step after taking the
     * hysteresis off, and down only if it is still below after adding it.
     * For audio-taper faders, hysteresis is applied in both raw ADC space
     * (before linearization, where the curve stretches low-end noise ~8.8x)
     * and linearized travel space (where the top-end slope compresses raw
     * offsets), taking the wider guard on each side. */
    const uint32_t h = filter->hysteresis_lsb;
    uint32_t below = raw > h ? raw - h : 0u;
    uint32_t above = raw + h < POT_FILTER_RAW_MAX ? raw + h : POT_FILTER_RAW_MAX;
    if (filter->taper == (uint8_t)POT_TAPER_AUDIO) {
        const uint32_t travel = PotFilter_AudioToLinear(raw);
        const uint32_t below_raw = PotFilter_AudioToLinear((uint16_t)below);
        const uint32_t above_raw = PotFilter_AudioToLinear((uint16_t)above);
        const uint32_t below_travel = travel > h ? travel - h : 0u;
        const uint32_t above_travel =
            travel + h < POT_FILTER_RAW_MAX ? travel + h : POT_FILTER_RAW_MAX;
        below = below_raw < below_travel ? below_raw : below_travel;
        above = above_raw > above_travel ? above_raw : above_travel;
    }
    const uint8_t up = PotFilter_Scale(filter, (uint16_t)below);
    const uint8_t down = PotFilter_Scale(filter, (uint16_t)above);
    if (up > filter->value) {
        filter->value = up;
    } else if (down < filter->value) {
        filter->value = down;
    }
    return filter->value;
}
