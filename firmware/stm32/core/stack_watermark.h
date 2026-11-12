/* Stack high-water mark by painting (plan §9.11, Phase 7 resource budget).
 * Pure logic over a word array; the driver paints the free RAM below the stack
 * with STACK_WATERMARK_PATTERN at boot and hands the region over.
 *
 * A word the stack has reached no longer holds the pattern, and the stack only
 * grows down, so the deepest use is the lowest such word. Each step checks a
 * bounded number of words upward from the bottom, up to the lowest used word
 * found so far, then starts again, so a step never costs more than its budget
 * and the result only ever moves deeper. */
#ifndef STACK_WATERMARK_H
#define STACK_WATERMARK_H

#include <stddef.h>
#include <stdint.h>

#define STACK_WATERMARK_PATTERN 0xC5C5C5C5u

typedef struct {
    const volatile uint32_t *bottom; /* lowest word of the region */
    size_t words;                    /* region size: bottom up to where the stack starts */
    size_t lowest_used;              /* index of the lowest word without the pattern */
    size_t cursor;                   /* next index to check */
} StackWatermark;

/* The region is bottom[0..words); the stack starts at its top and grows down. */
void StackWatermark_Init(StackWatermark *mark, const volatile uint32_t *bottom, size_t words);

/* Checks at most max_words more words. */
void StackWatermark_Step(StackWatermark *mark, size_t max_words);

/* Deepest stack use found so far, in bytes below the top of the region. */
uint32_t StackWatermark_UsedBytes(const StackWatermark *mark);

#endif /* STACK_WATERMARK_H */
