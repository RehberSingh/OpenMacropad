#ifndef HUB_UI_DRAW_H
#define HUB_UI_DRAW_H
#include "ui_state.h"
#define UI_WIDTH       128
#define UI_HEIGHT      160
#define UI_FRAME_BYTES (UI_WIDTH * UI_HEIGHT / 2)
typedef struct {
    uint8_t pixels[UI_FRAME_BYTES];
} UiFrame;
void Ui_Render(const UiState *s, uint32_t now, unsigned screen, UiFrame *frame);
uint16_t Ui_Color(unsigned palette, unsigned shade);
void Ui_TestPattern(UiFrame *frame, unsigned screen);
#endif
