/* Stack painting for the resource budget (plan §9.11, Phase 7 task 7.5).
 * Debug builds only: Release builds keep both calls but they do nothing and
 * the result stays 0. */
#ifndef STACK_PAINT_H
#define STACK_PAINT_H

#include <stdint.h>

/* Fills the free RAM between the end of .bss and the current stack pointer
 * with the watermark pattern. Call it first thing in main, before any
 * interrupt is enabled. */
void StackPaint_Init(void);

/* Checks STACK_SCAN_WORDS more words and returns the deepest stack use seen,
 * in bytes below the top of RAM. */
uint32_t StackPaint_Update(void);

#endif /* STACK_PAINT_H */
