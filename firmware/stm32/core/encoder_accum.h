/* Encoder accumulator (plan §8.5 rule 3, §9.5): quadrature counts in, detents
 * out. Pure logic, run from the main loop once per input tick.
 *
 *   counts    come from a 16-bit hardware counter (EncoderAccum_UpdateCounter,
 *             wrap-safe) or from the EXTI decoder (EncoderAccum_AddCounts)
 *   detents   counts_per_detent counts make one detent; the remainder (a
 *             half-turned detent) carries over, so no movement is lost
 *   pending   detents not yet sent; the dispatcher sends at most +-127 per
 *             reply and consumes only what was sent
 *   total     running detent count for LiveState, wraps at 16 bits
 * The invert flag flips the sign of every count, so clockwise is positive. */
#ifndef ENCODER_ACCUM_H
#define ENCODER_ACCUM_H

#include <stdbool.h>
#include <stdint.h>

typedef struct {
    int32_t remainder; /* counts not yet a whole detent, |remainder| < counts_per_detent */
    int32_t pending;   /* detents not yet consumed by a sent reply */
    uint16_t counter;  /* last hardware counter value seen */
    int16_t total;     /* every detent so far, wrapping */
    uint8_t counts_per_detent;
    uint8_t invert;
} EncoderAccum;

/* counts_per_detent >= 1. counter is the hardware counter's value now (0 for
 * an EXTI encoder). */
void EncoderAccum_Init(EncoderAccum *acc, uint8_t counts_per_detent, bool invert, uint16_t counter);

/* Adds quadrature counts (positive = A leads B). */
void EncoderAccum_AddCounts(EncoderAccum *acc, int32_t counts);

/* A 16-bit hardware counter's new value. Counts the signed difference from the
 * last value, so the counter may wrap either way, as long as it moves less
 * than 32768 counts between calls. */
void EncoderAccum_UpdateCounter(EncoderAccum *acc, uint16_t counter);

/* Detents not yet consumed. Clockwise is positive. */
int32_t EncoderAccum_Pending(const EncoderAccum *acc);

/* A sent reply carried `detents`: remove them from pending. */
void EncoderAccum_Consume(EncoderAccum *acc, int32_t detents);

/* Running detent count since boot, wrapping at 16 bits. */
int16_t EncoderAccum_Total(const EncoderAccum *acc);

#endif /* ENCODER_ACCUM_H */
