#include "display.h"
#include "st7735.h"
#include "display_config.h"
#include "pico/multicore.h"
#include "pico/mutex.h"
#include "pico/flash.h"
#include "pico/time.h"
#include <stdatomic.h>
static mutex_t snapshot_lock;
static UiState published, local;
static UiFrame frames[2];
static _Atomic bool ready;
static _Atomic uint32_t frame_time;
static void display_core(void)
{
    if (!flash_safe_execute_core_init())
        return;
    St7735_Init();
    atomic_store_explicit(&ready, true, memory_order_release);
    for (;;) {
        const uint32_t start = time_us_32();
        mutex_enter_blocking(&snapshot_lock);
        local = published;
        mutex_exit(&snapshot_lock);
        uint32_t now = to_ms_since_boot(get_absolute_time());
        for (unsigned screen = 0; screen < 2; screen++) {
#if HUB_LCD_TEST_PATTERN
            Ui_TestPattern(&frames[screen], screen);
#else
            Ui_Render(&local, now, screen, &frames[screen]);
#endif
            St7735_Frame(screen, &frames[screen], local.palette,
                         screen == 1 && local.mode == UI_SLEEP && !HUB_LCD_TEST_PATTERN);
        }
        (void)now;
        uint32_t elapsed = time_us_32() - start;
        atomic_store_explicit(&frame_time, elapsed, memory_order_relaxed);
        if (elapsed < HUB_DISPLAY_FRAME_MS * 1000u)
            sleep_us(HUB_DISPLAY_FRAME_MS * 1000u - elapsed);
    }
}
void Display_Start(const UiState *state)
{
    mutex_init(&snapshot_lock);
    published = *state;
    multicore_launch_core1(display_core);
}
bool Display_Publish(const UiState *state)
{
    if (!mutex_try_enter(&snapshot_lock, NULL))
        return false;
    published = *state;
    mutex_exit(&snapshot_lock);
    return true;
}
bool Display_Ready(void)
{
    return atomic_load_explicit(&ready, memory_order_acquire);
}
uint32_t Display_FrameTime(void)
{
    return atomic_load_explicit(&frame_time, memory_order_relaxed);
}
