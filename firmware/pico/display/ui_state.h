#ifndef HUB_UI_STATE_H
#define HUB_UI_STATE_H
#include <stdbool.h>
#include <stdint.h>
#include "poll_sched.h"
#define UI_LOG_COUNT 14u
#define UI_BOOT_MS   5000u
#define UI_PAGE_MS   9000u
#define UI_SLEEP_MS  75000u
#define UI_MAX_LEVEL 999u

typedef enum {
    UI_NONE,
    UI_BOOT,
    UI_SLEEP,
    UI_KEY,
    UI_FADER,
    UI_POT,
    UI_ENCODER,
    UI_JOIN,
    UI_LEAVE
} UiMode;
typedef enum { UI_CELEBRATE_NONE, UI_LEVEL_UP, UI_QUEST } UiCelebration;
typedef struct {
    uint32_t level, xp;
    uint16_t rewarded;
    bool quest;
} UiProgress;
typedef struct {
    bool online;
    uint8_t types;
    uint16_t seen[5], held[2];
    uint32_t down_at[2][16], joined_ms, events, ping_us;
    int32_t encoder[16];
} UiModule;
typedef struct {
    uint32_t ms;
    uint16_t source;
    char text[25];
} UiLog;
typedef struct {
    UiModule modules[17];
    UiLog log[UI_LOG_COUNT];
    UiProgress progress;
    uint32_t started_ms, active_ms, page_ms, overlay_ms, overlay_duration;
    uint32_t last_ms, gain_ms, error_ms, toast_ms, count, crc_errors, bad_frames;
    uint32_t sweep_us, loop_us, frame_us, held_ms;
    uint32_t celebration_ms;
    uint16_t pending_levels;
    char last_text[25];
    uint8_t last_addr;
    uint8_t log_count, page, palette, addr, control, type, value, online_count;
    int16_t temperature_tenths, delta;
    int32_t position;
    uint8_t bus_percent;
    bool usb_ready, noise, has_input, save_failed, quest_pending;
    UiMode mode;
    UiCelebration celebration;
} UiState;
void Ui_Init(UiState *s, uint32_t now, const UiProgress *saved);
void Ui_Tick(UiState *s, uint32_t now);
void Ui_OnEvent(UiState *s, const PollEvent *event, uint32_t now);
bool Ui_IsHeld(const UiState *s);
void Ui_TypeName(uint8_t types, char out[16]);
unsigned Ui_SeenCount(const UiModule *m);
void Ui_AddLog(UiState *s, uint32_t now, uint16_t source, const char *text);
#endif
