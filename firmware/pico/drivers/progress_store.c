#include "progress_store.h"
#include "hardware/flash.h"
#include "hardware/watchdog.h"
#include "pico/flash.h"
#include "pico/platform.h"
#include <string.h>
#define STORAGE_OFFSET (PICO_FLASH_SIZE_BYTES - UI_NV_SIZE)
_Static_assert(PICO_FLASH_SIZE_BYTES == 2u * 1024u * 1024u,
               "update linker reservation for non-2MiB boards");
_Static_assert(UI_NV_PAGE == FLASH_PAGE_SIZE, "journal page must match flash");
_Static_assert(UI_NV_SECTOR == FLASH_SECTOR_SIZE, "journal sector must match flash");
static const uint8_t *const storage = (const uint8_t *)(XIP_BASE + STORAGE_OFFSET);
typedef struct {
    uint32_t offset;
    bool erase;
    uint8_t page[UI_NV_PAGE];
} Write;
/* Callback and flash routines execute from SRAM with both cores coordinated.
 * All DMA transfer sources are in SRAM; no bus transaction may be outstanding. */
static void __not_in_flash_func(write_record)(void *arg)
{
    Write *w = arg;
    if (w->erase)
        flash_range_erase(w->offset, FLASH_SECTOR_SIZE);
    flash_range_program(w->offset, w->page, FLASH_PAGE_SIZE);
}
bool ProgressStore_Load(UiProgress *p)
{
    UiNvLatest latest = UiNv_Find(storage);
    if (latest.valid)
        *p = latest.progress;
    return latest.valid;
}
bool ProgressStore_Save(const UiProgress *p)
{
    UiNvLatest latest = UiNv_Find(storage);
    Write w;
    unsigned slot = UiNv_Next(storage, &latest, &w.erase);
    w.offset = STORAGE_OFFSET + slot * UI_NV_PAGE;
    uint32_t next = latest.valid ? latest.sequence + 1u : 1u;
    UiNv_Encode(w.page, p, next);
    watchdog_update();
    int result = flash_safe_execute(write_record, &w, 10);
    /* A timeout can occur after the callback. Read back before retrying. */
    UiProgress verified;
    uint32_t seq;
    bool valid = UiNv_Decode(storage + slot * UI_NV_PAGE, &verified, &seq);
    (void)result;
    return valid && seq == next && verified.level == p->level && verified.xp == p->xp &&
           verified.rewarded == p->rewarded && verified.quest == p->quest;
}
