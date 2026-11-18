#ifndef UI_NV_H
#define UI_NV_H
#include <stddef.h>
#include "ui_state.h"
#define UI_NV_PAGE   256u
#define UI_NV_SECTOR 4096u
#define UI_NV_SIZE   (2u * UI_NV_SECTOR)
typedef struct {
    bool valid;
    uint32_t sequence;
    unsigned slot;
    UiProgress progress;
} UiNvLatest;
void UiNv_Encode(uint8_t page[UI_NV_PAGE], const UiProgress *progress, uint32_t sequence);
bool UiNv_Decode(const uint8_t page[UI_NV_PAGE], UiProgress *progress, uint32_t *sequence);
UiNvLatest UiNv_Find(const uint8_t data[UI_NV_SIZE]);
/* Returns a page in the latest record's sector, or the other sector's first
 * page with erase=true. Never erases the sole valid record. */
unsigned UiNv_Next(const uint8_t data[UI_NV_SIZE], const UiNvLatest *latest, bool *erase);
#endif
