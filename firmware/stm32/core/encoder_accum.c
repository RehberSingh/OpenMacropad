#include "encoder_accum.h"

void EncoderAccum_Init(EncoderAccum *acc, uint8_t counts_per_detent, bool invert, uint16_t counter)
{
    *acc = (EncoderAccum){0};
    acc->counts_per_detent = counts_per_detent != 0u ? counts_per_detent : 1u;
    acc->invert = invert ? 1u : 0u;
    acc->counter = counter;
}

void EncoderAccum_AddCounts(EncoderAccum *acc, int32_t counts)
{
    if (counts == 0) {
        return;
    }
    acc->remainder += acc->invert != 0u ? -counts : counts;
    /* C division truncates toward zero, so the remainder keeps its sign and
     * half a detent one way, then back, nets to nothing. */
    const int32_t detents = acc->remainder / (int32_t)acc->counts_per_detent;
    if (detents == 0) {
        return;
    }
    acc->remainder -= detents * (int32_t)acc->counts_per_detent;
    acc->pending += detents;
    acc->total = (int16_t)(uint16_t)((uint32_t)(uint16_t)acc->total + (uint32_t)detents);
}

void EncoderAccum_UpdateCounter(EncoderAccum *acc, uint16_t counter)
{
    /* Two's-complement difference of two 16-bit values, read as signed. */
    const uint16_t diff = (uint16_t)(counter - acc->counter);
    const int32_t delta = diff >= 0x8000u ? (int32_t)diff - 0x10000 : (int32_t)diff;
    acc->counter = counter;
    EncoderAccum_AddCounts(acc, delta);
}

int32_t EncoderAccum_Pending(const EncoderAccum *acc)
{
    return acc->pending;
}

void EncoderAccum_Consume(EncoderAccum *acc, int32_t detents)
{
    acc->pending -= detents;
}

int16_t EncoderAccum_Total(const EncoderAccum *acc)
{
    return acc->total;
}
