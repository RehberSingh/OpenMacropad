#ifndef HUB_ST7735_H
#define HUB_ST7735_H
#include "ui_draw.h"
void St7735_Init(void);
void St7735_Frame(unsigned screen, const UiFrame *frame, unsigned palette, bool blank);
#endif
