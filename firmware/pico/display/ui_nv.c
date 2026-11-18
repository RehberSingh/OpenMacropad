#include "ui_nv.h"
#include <string.h>
static void put(uint8_t *p, uint32_t v)
{
    for (unsigned i = 0; i < 4; i++)
        p[i] = (uint8_t)(v >> (8 * i));
}
static uint32_t get(const uint8_t *p)
{
    return (uint32_t)p[0] | (uint32_t)p[1] << 8 | (uint32_t)p[2] << 16 | (uint32_t)p[3] << 24;
}
static uint32_t crc(const uint8_t *p, size_t n)
{
    uint32_t c = 0xffffffffu;
    while (n--) {
        c ^= *p++;
        for (unsigned i = 0; i < 8; i++)
            c = (c >> 1) ^ (0xedb88320u & (0u - (c & 1u)));
    }
    return ~c;
}
void UiNv_Encode(uint8_t p[UI_NV_PAGE], const UiProgress *v, uint32_t seq)
{
    memset(p, 0xff, UI_NV_PAGE);
    put(p, 0x31585050u);
    put(p + 4, seq);
    put(p + 8, v->level);
    put(p + 12, v->xp);
    put(p + 16, v->rewarded);
    put(p + 20, v->quest ? 1u : 0u);
    put(p + 24, crc(p, 24));
}
bool UiNv_Decode(const uint8_t p[UI_NV_PAGE], UiProgress *v, uint32_t *seq)
{
    if (get(p) != 0x31585050u || crc(p, 24) != get(p + 24) || get(p + 8) < 1 ||
        get(p + 8) > UI_MAX_LEVEL || get(p + 12) >= get(p + 8) * 40u || get(p + 16) > 65535 ||
        get(p + 20) > 1)
        return false;
    *v = (UiProgress){get(p + 8), get(p + 12), (uint16_t)get(p + 16), get(p + 20) != 0};
    *seq = get(p + 4);
    return true;
}
UiNvLatest UiNv_Find(const uint8_t data[UI_NV_SIZE])
{
    UiNvLatest latest = {0};
    for (unsigned i = 0; i < UI_NV_SIZE / UI_NV_PAGE; i++) {
        UiProgress p;
        uint32_t seq;
        if (UiNv_Decode(data + i * UI_NV_PAGE, &p, &seq) &&
            (!latest.valid ||
             (seq != latest.sequence && (uint32_t)(seq - latest.sequence) < 0x80000000u)))
            latest = (UiNvLatest){true, seq, i, p};
    }
    return latest;
}
static bool blank(const uint8_t *p)
{
    for (unsigned i = 0; i < UI_NV_PAGE; i++)
        if (p[i] != 255)
            return false;
    return true;
}
unsigned UiNv_Next(const uint8_t data[UI_NV_SIZE], const UiNvLatest *latest, bool *erase)
{
    unsigned sector = latest->valid ? latest->slot / 16 : 0,
             start = latest->valid ? latest->slot + 1 : 0;
    for (unsigned i = start; i < (sector + 1) * 16; i++)
        if (blank(data + i * UI_NV_PAGE)) {
            *erase = false;
            return i;
        }
    sector = latest->valid ? 1 - sector : 1;
    *erase = true;
    return sector * 16;
}
