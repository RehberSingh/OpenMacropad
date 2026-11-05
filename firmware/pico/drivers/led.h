/* On-board LED (GP25). */
#ifndef LED_H
#define LED_H

#include <stdbool.h>

void Led_Init(void);
void Led_Set(bool on);
void Led_Toggle(void);

#endif /* LED_H */
