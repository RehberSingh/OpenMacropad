#ifndef HUB_DISPLAY_H
#define HUB_DISPLAY_H
#include "ui_state.h"
void Display_Start(const UiState *state);
/* Nonblocking snapshot publication; retries next frame if core 1 is copying. */
bool Display_Publish(const UiState *state);
bool Display_Ready(void);
uint32_t Display_FrameTime(void);
#endif
