/* Portable, seedable PRNG for fuzz tests (xorshift32). Never rand(): the
 * sequence must be identical on every OS and compiler (P2 pitfalls). */
#ifndef TEST_RNG_H
#define TEST_RNG_H

#include <stdint.h>

typedef struct {
    uint32_t state;
} TestRng;

static inline void TestRng_Seed(TestRng *rng, uint32_t seed)
{
    rng->state = seed != 0u ? seed : 0x9E3779B9u;
}

static inline uint32_t TestRng_Next(TestRng *rng)
{
    uint32_t x = rng->state;
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    rng->state = x;
    return x;
}

/* Uniform-enough value in [0, bound). bound > 0. */
static inline uint32_t TestRng_Below(TestRng *rng, uint32_t bound)
{
    return TestRng_Next(rng) % bound;
}

static inline uint8_t TestRng_Byte(TestRng *rng)
{
    return (uint8_t)(TestRng_Next(rng) >> 24);
}

#endif /* TEST_RNG_H */
