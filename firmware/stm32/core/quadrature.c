#include "quadrature.h"

/* Indexed by (previous state << 2) | new state, state = (A << 1) | B. */
static const int8_t transitions[16] = {
    /* from 00 to: 00  01  10  11 */ 0,  -1, +1, 0,
    /* from 01 to: 00  01  10  11 */ +1, 0,  0,  -1,
    /* from 10 to: 00  01  10  11 */ -1, 0,  0,  +1,
    /* from 11 to: 00  01  10  11 */ 0,  +1, -1, 0,
};

static uint8_t state_of(bool a, bool b)
{
    return (uint8_t)((a ? 2u : 0u) | (b ? 1u : 0u));
}

void QuadDec_Init(QuadDec *dec, bool a, bool b)
{
    dec->state = state_of(a, b);
}

int8_t QuadDec_Step(QuadDec *dec, bool a, bool b)
{
    const uint8_t state = state_of(a, b);
    const int8_t step = transitions[(dec->state << 2) | state];
    dec->state = state;
    return step;
}
