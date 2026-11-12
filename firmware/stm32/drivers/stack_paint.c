#include "stack_paint.h"

#include <stddef.h>

#include "stm32g0xx_hal.h"

#include "app_config.h"
#include "stack_watermark.h"

#ifdef NDEBUG

void StackPaint_Init(void)
{
}

uint32_t StackPaint_Update(void)
{
    return 0u;
}

#else

/* Linker script symbols: the end of .bss (no heap follows it) and the top of
 * RAM, where the stack starts. */
extern uint32_t _end;
extern uint32_t _estack;

static StackWatermark watermark;

/* noinline: the stack pointer read here sits below main's frame, and nothing
 * below it is in use while this runs. */
__attribute__((noinline)) void StackPaint_Init(void)
{
    const uintptr_t bottom = (uintptr_t)&_end;
    const uintptr_t sp = (uintptr_t)__get_MSP();
    for (uintptr_t addr = bottom; addr < sp; addr += sizeof(uint32_t)) {
        *(volatile uint32_t *)addr = STACK_WATERMARK_PATTERN;
    }
    StackWatermark_Init(&watermark, &_end, ((uintptr_t)&_estack - bottom) / sizeof(uint32_t));
}

uint32_t StackPaint_Update(void)
{
    StackWatermark_Step(&watermark, STACK_SCAN_WORDS);
    return StackWatermark_UsedBytes(&watermark);
}

#endif
