/* Quadrature decoder for the EXTI encoders (plan §9.5). Pure logic: the
 * interrupt passes both pin levels after every edge on A or B.
 *
 * The A/B state steps through 00 -> 10 -> 11 -> 01 -> 00 when A leads B,
 * which counts +1 per step, and the other way round counts -1. A transition
 * that changes both pins at once (a missed edge, or bounce) is invalid and
 * counts 0, so bounce on one pin only ever adds and removes the same step. */
#ifndef QUADRATURE_H
#define QUADRATURE_H

#include <stdbool.h>
#include <stdint.h>

typedef struct {
    uint8_t state; /* (A << 1) | B at the last step */
} QuadDec;

/* Starts from the pins' current levels. */
void QuadDec_Init(QuadDec *dec, bool a, bool b);

/* New pin levels: +1, -1, or 0 (no change, or an invalid transition). */
int8_t QuadDec_Step(QuadDec *dec, bool a, bool b);

#endif /* QUADRATURE_H */
