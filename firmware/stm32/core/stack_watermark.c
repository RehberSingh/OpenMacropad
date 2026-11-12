#include "stack_watermark.h"

void StackWatermark_Init(StackWatermark *mark, const volatile uint32_t *bottom, size_t words)
{
    mark->bottom = bottom;
    mark->words = words;
    mark->lowest_used = words;
    mark->cursor = 0;
}

void StackWatermark_Step(StackWatermark *mark, size_t max_words)
{
    for (size_t i = 0; i < max_words; i++) {
        if (mark->cursor >= mark->lowest_used) {
            mark->cursor = 0; /* nothing deeper this pass */
            return;
        }
        if (mark->bottom[mark->cursor] != STACK_WATERMARK_PATTERN) {
            mark->lowest_used = mark->cursor;
            mark->cursor = 0;
            return;
        }
        mark->cursor++;
    }
}

uint32_t StackWatermark_UsedBytes(const StackWatermark *mark)
{
    return (uint32_t)((mark->words - mark->lowest_used) * sizeof(uint32_t));
}
