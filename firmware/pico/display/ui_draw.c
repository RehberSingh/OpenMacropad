/* Pixel renderer adapted from the user's 128x160 HTML design. No hardware calls. */
#include "ui_draw.h"
#include "fonts_generated.h"
#include <math.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#ifdef HUB_VAULTBOY_ASSET
#include "vaultboy_generated.h"
#endif

enum { BG, LOW, DIM, MID, HI };
typedef struct {
    UiFrame *f;
    const UiState *s;
    uint32_t now;
    unsigned screen;
} Draw;
static const char *const pages[] = {"INV", "DATA", "MAP"};
static int clamp(int v, int a, int b)
{
    return v < a ? a : v > b ? b : v;
}
static void pixel(Draw *d, int x, int y, unsigned color)
{
    if ((unsigned)x >= 128 || (unsigned)y >= 160)
        return;
    unsigned i = (unsigned)(y * 128 + x) / 2, shift = (x & 1) * 4;
    d->f->pixels[i] = (uint8_t)((d->f->pixels[i] & ~(15u << shift)) | ((color & 15u) << shift));
}
static void rect(Draw *d, int x, int y, int w, int h, unsigned color)
{
    int endx = clamp(x + w, 0, 128), endy = clamp(y + h, 0, 160);
    for (int yy = clamp(y, 0, 160); yy < endy; yy++)
        for (int xx = clamp(x, 0, 128); xx < endx; xx++)
            pixel(d, xx, yy, color);
}
static void box(Draw *d, int x, int y, int w, int h, unsigned c)
{
    rect(d, x, y, w, 1, c);
    rect(d, x, y + h - 1, w, 1, c);
    rect(d, x, y, 1, h, c);
    rect(d, x + w - 1, y, 1, h, c);
}
static void dots(Draw *d, int x, int y, int w, unsigned c)
{
    for (int i = 0; i < w; i += 2)
        pixel(d, x + i, y, c);
}
static void dbox(Draw *d, int x, int y, int w, int h, unsigned c)
{
    dots(d, x, y, w, c);
    dots(d, x, y + h - 1, w, c);
    for (int i = 0; i < h; i += 2) {
        pixel(d, x, y + i, c);
        pixel(d, x + w - 1, y + i, c);
    }
}
static void text(Draw *d, const char *s, int x, int y, int size, bool small, unsigned c)
{
    const int width = small ? 3 : 5, height = small ? 5 : 7;
    for (; *s; s++, x += (width + 1) * size) {
        unsigned ch = (unsigned char)*s;
        if (ch < 32 || ch > 126)
            continue;
        for (int yy = 0; yy < height; yy++)
            for (int xx = 0; xx < width; xx++) {
                unsigned row = small ? font_F3[ch - 32][yy] : font_F5[ch - 32][yy];
                if (row & (1u << (width - 1 - xx)))
                    rect(d, x + xx * size, y + yy * size, size, size, c);
            }
    }
}
static void fmt(Draw *d, int x, int y, bool small, unsigned c, const char *format, ...)
{
    char buf[64];
    va_list args;
    va_start(args, format);
    (void)vsnprintf(buf, sizeof(buf), format, args);
    va_end(args);
    text(d, buf, x, y, 1, small, c);
}
static void center(Draw *d, const char *s, int y, int size, bool small, unsigned c)
{
    text(d, s, (128 - ((int)strlen(s) * (small ? 4 : 6) - 1) * size) / 2, y, size, small, c);
}
static void line(Draw *d, int x, int y, int ex, int ey, unsigned c)
{
    int dx = abs(ex - x), sx = x < ex ? 1 : -1, dy = -abs(ey - y), sy = y < ey ? 1 : -1,
        e = dx + dy;
    for (unsigned n = 0; n < 500; n++) {
        pixel(d, x, y, c);
        if (x == ex && y == ey)
            break;
        int e2 = e * 2;
        if (e2 >= dy) {
            e += dy;
            x += sx;
        }
        if (e2 <= dx) {
            e += dx;
            y += sy;
        }
    }
}
static void circle(Draw *d, int cx, int cy, int r, unsigned c)
{
    int u = r, v = 0, e = 1 - r;
    while (u >= v) {
        pixel(d, cx + u, cy + v, c);
        pixel(d, cx + v, cy + u, c);
        pixel(d, cx - v, cy + u, c);
        pixel(d, cx - u, cy + v, c);
        pixel(d, cx - u, cy - v, c);
        pixel(d, cx - v, cy - u, c);
        pixel(d, cx + v, cy - u, c);
        pixel(d, cx + u, cy - v, c);
        v++;
        if (e < 0)
            e += 2 * v + 1;
        else {
            u--;
            e += 2 * (v - u) + 1;
        }
    }
}
static void disk(Draw *d, int x, int y, int r, unsigned c)
{
    for (int yy = -r; yy <= r; yy++) {
        int w = (int)sqrtf((float)(r * r - yy * yy));
        rect(d, x - w, y + yy, w * 2 + 1, 1, c);
    }
}
static void radial(Draw *d, int x, int y, float degrees, int r0, int r1, unsigned c)
{
    float a = degrees * 0.01745329252f;
    line(d, x + (int)lroundf(cosf(a) * r0), y + (int)lroundf(sinf(a) * r0),
         x + (int)lroundf(cosf(a) * r1), y + (int)lroundf(sinf(a) * r1), c);
}
static void arc(Draw *d, int x, int y, int r, int a0, int a1, unsigned c)
{
    for (int a = a0; a <= a1; a++)
        radial(d, x, y, (float)a, r, r, c);
}
static void vb(Draw *d, int x, int y, int h, unsigned f, bool flip)
{
#ifdef HUB_VAULTBOY_ASSET
    const uint8_t *data = h == 69 ? vault_69 : h == 60 ? vault_60 : h == 54 ? vault_54 : vault_52;
    int w = (h * 104 + 75) / 150, bytes = (w * h + 3) / 4;
    data += (f % 8) * bytes;
    for (int yy = 0; yy < h; yy++)
        for (int xx = 0; xx < w; xx++) {
            int i = yy * w + xx;
            unsigned value = (data[i / 4] >> ((i % 4) * 2)) & 3u;
            if (value)
                pixel(d, x + (flip ? w - 1 - xx : xx), y + yy, value == 2 ? HI : MID);
        }
#else
    (void)h;
    (void)f;
    (void)flip;
    box(d, x, y, 35, 50, DIM);
    text(d, "ASSET", x + 3, y + 16, 1, true, MID);
    text(d, "MISSING", x + 3, y + 25, 1, true, MID);
#endif
}
static unsigned walk(const Draw *d)
{
    return (d->now / 110u) % 8u;
}
static void title(Draw *d, const char *s, unsigned addr)
{
    rect(d, 0, 0, 128, 12, HI);
    text(d, s, 4, 3, 1, false, BG);
    if (addr)
        fmt(d, 112, 4, true, BG, "M%02u", addr);
}
static void header(Draw *d)
{
    if (!d->screen) {
        text(d, "STAT", 4, 3, 1, true, HI);
        box(d, 1, 1, 22, 10, MID);
        uint32_t seconds = (d->now - d->s->started_ms) / 1000;
        fmt(d, 104, 3, true, MID, "%02lu:%02lu", (unsigned long)(seconds / 60 % 100),
            (unsigned long)(seconds % 60));
    } else
        for (unsigned i = 0; i < 3; i++) {
            int x = 4 + (int)i * 54;
            text(d, pages[i], x, 3, 1, true, i == d->s->page ? HI : DIM);
            if (i == d->s->page)
                box(d, x - 3, 1, 18, 10, MID);
        }
    rect(d, 0, 10, 128, 1, MID);
}
static void footer(Draw *d)
{
    const UiState *s = d->s;
    rect(d, 0, 150, 128, 10, LOW);
    if (!d->screen) {
        fmt(d, 3, 153, true, MID, "IN %03lu", (unsigned long)(s->count % 1000));
        fmt(d, 44, 153, true, HI, "LVL %lu", (unsigned long)s->progress.level);
        fmt(d, 99, 153, true, HI, "MOD %02u", s->online_count);
        rect(d, 72, 159, (int)(24 * s->progress.xp / (s->progress.level * 40u)), 1, HI);
    } else if (s->mode != UI_NONE) {
        text(d, Ui_IsHeld(s) ? "HOLDING" : "BACK TO", 3, 153, 1, true, MID);
        text(d, pages[s->page], 35, 153, 1, true, MID);
        rect(d, 84, 154, 40, 2, DIM);
        int remain = Ui_IsHeld(s)
                         ? 40
                         : 40 - clamp((int)((uint32_t)(d->now - s->overlay_ms) * 40 /
                                            (s->overlay_duration ? s->overlay_duration : 1)),
                                      0, 40);
        rect(d, 84, 154, remain, 2, HI);
    } else {
        text(d, pages[s->page], 3, 153, 1, true, HI);
        rect(d, 26, 155, 72, 1, DIM);
        rect(d, 26, 155, clamp((int)((uint32_t)(d->now - s->page_ms) * 72 / UI_PAGE_MS), 0, 72), 1,
             MID);
        for (unsigned i = 0; i < 3; i++)
            rect(d, 104 + (int)i * 8, 153, 6, 4, i == s->page ? HI : DIM);
    }
}
static void bar(Draw *d, int x, int y, const char *label, int value, const char *suffix)
{
    text(d, label, x, y, 1, true, DIM);
    fmt(d, x, y + 7, true, MID, "%d%s", value, suffix);
    box(d, x, y + 15, 30, 5, MID);
    rect(d, x + 1, y + 16, 28 * clamp(value, 0, 100) / 100, 3, HI);
}
static void icon(Draw *d, int x, int y, int w, int h, uint8_t types)
{
    box(d, x, y, w, h, MID);
    int cx = x + w / 2, cy = y + h / 2;
    if (types & 1) {
        int z = (w - 8) / 3;
        for (int i = 0; i < 9; i++)
            box(d, x + 4 + i % 3 * z, y + 8 + i / 3 * z, z - 2, z - 2,
                (unsigned)i == (d->now / 420) % 9 ? HI : DIM);
    } else if (types & 4) {
        for (int i = 0; i < 3; i++) {
            int xx = x + 8 + i * (w - 16) / 2;
            rect(d, xx, y + 6, 1, h - 12, DIM);
            rect(d, xx - 3, y + 6 + (int)((d->now / 100 + (unsigned)i * 7) % (unsigned)(h - 16)), 7,
                 4, HI);
        }
    } else if (types) {
        circle(d, cx, cy, w / 3, HI);
        radial(d, cx, cy, (float)(d->now / 8 % 360), 0, w / 3 - 2, HI);
    } else {
        center(d, "", 0, 1, true, DIM);
        text(d, "?", cx - 2, cy - 3, 1, false, HI);
    }
}
static void stat(Draw *d)
{
    const UiState *s = d->s;
    header(d);
    text(d, "STATUS  SPECIAL  PERKS", 6, 14, 1, true, DIM);
    bar(d, 6, 28, "BUS", s->bus_percent, "%");
    bar(d, 6, 61, "USB", s->usb_ready ? 100 : 0, "%");
    text(d, "LOOP", 94, 28, 1, true, DIM);
    fmt(d, 92, 37, true, MID, "%luUS", (unsigned long)(s->loop_us > 9999 ? 9999 : s->loop_us));
    box(d, 92, 43, 30, 5, MID);
    bar(d, 92, 61, "TMP", s->temperature_tenths / 10, "C");
    vb(d, 40, 25, 69, walk(d), false);
    if (s->noise) {
        box(d, 86, 24, 9, 11, HI);
        text(d, "!", 89, 27, 1, true, HI);
    }
    const char *labels[] = {"MODULES", "INPUTS", "CRC ERR"};
    unsigned vals[] = {s->online_count, s->count % 1000, s->crc_errors > 999 ? 999 : s->crc_errors};
    for (int i = 0; i < 3; i++) {
        int x = 4 + i * 41;
        box(d, x, 100, 38, 22, DIM);
        text(d, labels[i], x + 3, 103, 1, true, MID);
        fmt(d, x + 7, 112, false, HI, "%03u", vals[i]);
    }
    center(d,
           !s->online_count ? "NO MODULES"
           : s->noise       ? "DEGRADED"
                            : "NOMINAL",
           127, 1, false, HI);
    if (s->has_input)
        center(d, s->last_text, 139, 1, true, (uint32_t)(d->now - s->last_ms) < 350 ? HI : MID);
    else
        center(d, "NO INPUT YET", 139, 1, true, DIM);
    if (s->save_failed || s->noise || !s->online_count) {
        rect(d, 0, 12, 128, 9, BG);
        box(d, 0, 12, 128, 9, MID);
        text(d,
             s->save_failed ? "! XP SAVE RETRY"
             : s->noise     ? "! BUS FRAME ERRORS"
                            : "! NO MODULES CONNECTED",
             4, 14, 1, true, HI);
    } else if (s->toast_ms && (uint32_t)(d->now - s->toast_ms) < 2800) {
        rect(d, 0, 12, 128, 9, BG);
        text(d, "SIGNAL CLEAN", 4, 14, 1, true, HI);
    }
    footer(d);
}
static void boot(Draw *d)
{
    uint32_t age = d->now - d->s->started_ms;
    if (!d->screen) {
        if (age < 2900) {
            const char *lines[] = {"ROBCO INDUSTRIES TERMLINK",
                                   ">SET TERMINAL/INQUIRE",
                                   "",
                                   "RIT-V300",
                                   "",
                                   ">SET HALT RESTART/MAINT",
                                   "",
                                   "RELAY-16 HUB  RP2040",
                                   "DISPLAY 1  ST7735 INIT",
                                   "DISPLAY 2  ST7735 INIT",
                                   "USB MIDI CHECK",
                                   "RS-485 SCANNING",
                                   ">RUN DEBUG/PIP-OS.SYS"};
            int left = (int)age / 8;
            for (unsigned i = 0; i < 13 && left > 0; i++) {
                char b[33];
                int n = clamp(left, 0, (int)strlen(lines[i]));
                memcpy(b, lines[i], (size_t)n);
                b[n] = 0;
                text(d, b, 4, 4 + (int)i * 8, 1, true, i ? MID : HI);
                left -= (int)strlen(lines[i]) + 3;
            }
        } else {
            center(d, "*** PIP-OS V7.1.0.8 ***", 6, 1, true, HI);
            center(d, "COPYRIGHT 2075 ROBCO", 15, 1, true, MID);
            center(d, "RELAY-16 DUAL TERMINAL", 23, 1, true, DIM);
            vb(d, 43, 34, 60, walk(d), false);
            center(d, "RELAY-16", 100, 2, false, HI);
            box(d, 14, 124, 100, 7, MID);
            rect(d, 16, 126, clamp((int)(age - 2900) * 96 / 1900, 0, 96), 3, HI);
            center(d, "SCANNING BUS", 136, 1, true, MID);
        }
    } else {
        center(d, "RS-485 SCAN", 6, 1, true, HI);
        dots(d, 4, 14, 120, DIM);
        for (unsigned a = 1; a <= 16; a++) {
            int x = 5 + (int)(a - 1) % 4 * 30, y = 22 + (int)(a - 1) / 4 * 24;
            box(d, x, y, 27, 20, d->s->modules[a].online ? HI : DIM);
            fmt(d, x + 8, y + 7, false, d->s->modules[a].online ? HI : DIM, "%02u", a);
        }
        fmt(d, 26, 122, true, HI, "%02u MODULES FOUND", d->s->online_count);
        text(d, "115200 BAUD  AUTO POLL", 20, 132, 1, true, DIM);
    }
}
static void sleep_card(Draw *d)
{
    if (d->screen) {
        memset(d->f, 0, sizeof(*d->f));
        return;
    }
    circle(d, 64, 70, 58, DIM);
    circle(d, 64, 70, 45, MID);
    line(d, 6, 70, 122, 70, LOW);
    line(d, 64, 12, 64, 128, LOW);
    for (int i = 0; i < 12; i++)
        radial(d, 64, 70, (float)(i * 30), 47, 55, MID);
    for (int i = 0; i < 8; i++)
        rect(d, 4 + i * 15, 2, 13, 6, i % 2 ? LOW : DIM);
    disk(d, 64, 70, 33, BG);
    circle(d, 64, 70, 33, HI);
    vb(d, 46, 44, 52, 0, false);
    rect(d, 4, 120, 120, 17, HI);
    center(d, "PLEASE STAND BY", 125, 1, false, BG);
    center(d, "USE ANY MODULE TO WAKE", 146, 1, true, MID);
}
static void celebration(Draw *d)
{
    const UiState *s = d->s;
    char b[32];
    if (s->celebration == UI_LEVEL_UP) {
        for (int i = 0; i < 16; i++)
            radial(d, 64, 58, (float)(i * 360 / 16) + (float)(d->now % 10000) / 30, 24, 65,
                   i % 2 ? DIM : MID);
        disk(d, 64, 58, 30, BG);
        circle(d, 64, 58, 30, MID);
        vb(d, 43, 29, 60, walk(d), false);
        rect(d, 0, 90, 128, 60, BG);
        center(d, "LEVEL UP!", 96, 2, false, HI);
        (void)snprintf(b, sizeof(b), "LEVEL %lu", (unsigned long)s->progress.level);
        center(d, b, 116, 1, false, HI);
        (void)snprintf(b, sizeof(b), "%lu INPUTS SO FAR", (unsigned long)s->count);
        center(d, b, 128, 1, true, MID);
    } else {
        title(d, "QUEST COMPLETE", 0);
        center(d, "FULL NETWORK", 19, 1, false, HI);
        vb(d, 46, 31, 54, walk(d), false);
        center(d, "ALL 16 MODULES ONLINE", 90, 1, true, MID);
        for (int i = 0; i < 16; i++)
            rect(d, 8 + i * 7, 100, 6, 6, HI);
        center(d, "+100 XP", 112, 2, false, HI);
        center(d, "REWARD: BRAGGING RIGHTS", 134, 1, true, DIM);
    }
    footer(d);
}
static void inventory(Draw *d)
{
    const UiState *s = d->s;
    unsigned list[16], n = 0;
    for (unsigned a = 1; a <= 16; a++)
        if (s->modules[a].online)
            list[n++] = a;
    text(d, "MODULES  CABLES  SPARES", 6, 14, 1, true, DIM);
    fmt(d, 104, 14, true, MID, "%02u/16", n);
    if (!n) {
        center(d, "NO MODULES", 60, 1, false, MID);
        center(d, "CONNECT ONE TO THE BUS", 74, 1, true, DIM);
        return;
    }
    unsigned sel = ((d->now - s->page_ms) / 1900) % n,
             first = (unsigned)clamp((int)sel - 3, 0, n > 7 ? (int)n - 7 : 0);
    for (unsigned i = 0; i < 7 && first + i < n; i++) {
        unsigned a = list[first + i];
        int y = 24 + (int)i * 8;
        bool selected = first + i == sel;
        char name[16];
        Ui_TypeName(s->modules[a].types, name);
        if (selected)
            rect(d, 2, y - 2, 124, 9, HI);
        fmt(d, 4, y, true, selected ? BG : HI, "%c %s", selected ? '>' : ' ', name);
        fmt(d, 112, y, true, selected ? BG : HI, "M%02u", a);
    }
    dots(d, 2, 82, 124, DIM);
    unsigned a = list[sel];
    const UiModule *m = &s->modules[a];
    icon(d, 6, 88, 44, 52, m->types);
    char name[16];
    Ui_TypeName(m->types, name);
    text(d, name, 54, 89, 1, true, HI);
    fmt(d, 54, 100, true, MID, "SEEN IDS   %02u", Ui_SeenCount(m));
    fmt(d, 54, 111, true, MID, "ADDR       M%02u", a);
    fmt(d, 54, 122, true, MID, "LINK %lus", (unsigned long)((d->now - m->joined_ms) / 1000));
    fmt(d, 54, 133, true, MID, "MAX %luUS", (unsigned long)m->ping_us);
}
static void data_page(Draw *d)
{
    const UiState *s = d->s;
    text(d, "QUESTS  LOGS  NOTES", 6, 14, 1, true, DIM);
    const char *names[] = {"> FULL NETWORK", "  CLEAN SIGNAL", "  WELL USED"};
    for (int i = 0; i < 3; i++) {
        int y = 24 + i * 13;
        text(d, names[i], 4, y, 1, true, i ? MID : HI);
        char b[16];
        int pct;
        if (i == 0) {
            (void)snprintf(b, sizeof(b), "%02u/16", s->online_count);
            pct = s->online_count * 100 / 16;
        } else if (i == 1) {
            strcpy(b, s->noise ? "FAIL" : "OK");
            pct = s->noise ? 20 : 100;
        } else {
            (void)snprintf(b, sizeof(b), "%lu/500",
                           (unsigned long)(s->count < 500 ? s->count : 500));
            pct = s->count < 500 ? (int)s->count / 5 : 100;
        }
        text(d, b, 124 - ((int)strlen(b) * 4 - 1), y, 1, true, HI);
        rect(d, 12, y + 7, 111, 2, LOW);
        rect(d, 12, y + 7, 111 * pct / 100, 2, i ? MID : HI);
    }
    text(d, "EVENT LOG", 4, 65, 1, true, MID);
    dots(d, 44, 67, 80, DIM);
    for (unsigned i = 0; i < 9 && i < s->log_count; i++) {
        int y = 75 + (int)i * 8;
        unsigned sec = (s->log[i].ms - s->started_ms) / 1000;
        fmt(d, 4, y, true, DIM, "%02u:%02u", sec / 60 % 100, sec % 60);
        text(d, s->log[i].text, 28, y, 1, true, i ? MID : HI);
    }
}
static void map_page(Draw *d)
{
    const UiState *s = d->s;
    text(d, "LOCAL  WORLD", 6, 14, 1, true, DIM);
    text(d, "RS-485 BUS", 86, 14, 1, true, MID);
    int scan = 5 + (int)((d->now / 14) % 124);
    line(d, scan, 23, scan, 131, MID);
    for (unsigned a = 1; a <= 16; a++) {
        int x = 5 + (int)(a - 1) % 4 * 30, y = 24 + (int)(a - 1) / 4 * 27;
        const UiModule *m = &s->modules[a];
        bool hot = s->has_input && s->last_addr == a && (uint32_t)(d->now - s->last_ms) < 350;
        rect(d, x, y, 27, 24, hot ? HI : m->online ? LOW : BG);
        if (m->online) {
            box(d, x, y, 27, 24, hot ? HI : MID);
            fmt(d, x + 8, y + 4, false, hot ? BG : HI, "%02u", a);
            char name[16];
            Ui_TypeName(m->types, name);
            name[3] = 0;
            text(d, (uint32_t)(d->now - m->joined_ms) < 3000 ? "NEW" : name, x + 8, y + 15, 1, true,
                 hot ? BG : MID);
        } else {
            dbox(d, x, y, 27, 24, DIM);
            fmt(d, x + 10, y + 10, true, DIM, "%02u", a);
        }
    }
    text(d, "ONLINE   EMPTY   INPUT", 6, 134, 1, true, MID);
    fmt(d, 5, 142, true, DIM, "115K  SWEEP %luMS", (unsigned long)(s->sweep_us / 1000));
}
static void key_screen(Draw *d)
{
    const UiState *s = d->s;
    title(d, "V.A.T.S.", s->addr);
    bool held = Ui_IsHeld(s);
    for (unsigned i = 0; i < 16; i++) {
        int x = 13 + (int)(i % 4) * 26, y = 19 + (int)(i / 4) * 19;
        bool on = i == s->control;
        if (on && held)
            rect(d, x, y, 22, 16, HI);
        box(d, x, y, 22, 16, on ? HI : DIM);
        fmt(d, x + 7, y + 6, true, on ? (held ? BG : HI) : DIM, "%02u", i);
        if (on) {
            box(d, x - 3, y - 3, 28, 22, HI);
        }
    }
    fmt(d, 6, 98, true, MID, "TARGET %s %02u", s->type == PROTO_TYPE_ENC_PUSH ? "PUSH" : "KEY",
        s->control);
    text(d, "HIT 95%", 96, 98, 1, true, HI);
    char name[16];
    Ui_TypeName(s->modules[s->addr].types, name);
    center(d, name, 108, 1, false, HI);
    uint32_t duration =
        held ? d->now - s->modules[s->addr].down_at[s->type == PROTO_TYPE_ENC_PUSH][s->control]
             : s->held_ms;
    text(d, "HOLD", 6, 121, 1, true, MID);
    for (int i = 0; i < 10; i++)
        rect(d, 26 + i * 10, 120, 8, 7, (uint32_t)i < duration / 150 ? HI : LOW);
    char b[40];
    if (held || duration >= 500)
        (void)snprintf(b, sizeof(b), "%s %lu.%luS", held ? "HOLDING" : "HELD",
                       (unsigned long)(duration / 1000), (unsigned long)(duration / 100 % 10));
    else
        strcpy(b, "TAP OBSERVED");
    center(d, b, 134, 1, true, MID);
    footer(d);
}
static void fader_screen(Draw *d)
{
    const UiState *s = d->s;
    unsigned v = s->value;
    title(d, "REACTOR", s->addr);
    int fill = 102 * (int)v / 127;
    box(d, 10, 18, 24, 112, MID);
    box(d, 13, 21, 18, 106, DIM);
    rect(d, 15, 125 - fill, 14, fill, HI);
    if (fill > 6)
        for (int j = 0; j < 5; j++)
            rect(d, 17 + j * 5 % 10,
                 124 - (int)((d->now / 28 + (unsigned)j * 29) % (unsigned)(fill - 2)), 2, 2, BG);
    const int values[] = {127, 96, 64, 32, 0};
    for (int i = 0; i < 5; i++) {
        int y = 23 + i * 102 / 4;
        rect(d, 36, y, 4, 1, MID);
        fmt(d, 42, y - 2, true, DIM, "%d", values[i]);
    }
    char b[16];
    (void)snprintf(b, sizeof(b), "%03u", v);
    text(d, b, 60, 22, 3, false, HI);
    fmt(d, 60, 48, true, MID, "FADER %02u", s->control);
    (void)snprintf(b, sizeof(b), "%u%%", v * 100 / 127);
    text(d, b, 60, 58, 2, false, HI);
    for (int i = 0; i < 10; i++)
        rect(d, 60 + i * 6, 80, 5, 8, (unsigned)i < v * 10 / 127 ? MID : LOW);
    const char *word = v >= 120 ? "OVERLOAD" : v == 0 ? "SHUTDOWN" : "STABLE";
    box(d, 58, 95, 66, 13, HI);
    text(d, word, 91 - ((int)strlen(word) * 6 - 1) / 2, 98, 1, false, HI);
    fmt(d, 60, 114, true, MID, "RAW %03u/127", v);
    text(d, "MIDI CONTROL", 60, 123, 1, true, DIM);
    footer(d);
}
static void pot_screen(Draw *d)
{
    const UiState *s = d->s;
    int v = s->value;
    title(d, "RADIO", s->addr);
    box(d, 6, 18, 116, 26, DIM);
    for (int i = 0; i <= 40; i++)
        rect(d, 9 + i * 110 / 40, i % 10 ? 38 : 34, 1, i % 10 ? 4 : 8, i % 10 ? DIM : MID);
    const char *labels[] = {"88", "93", "98", "103", "108"};
    for (int i = 0; i < 5; i++)
        text(d, labels[i], 9 + i * 110 / 4 - (int)strlen(labels[i]) * 2, 22, 1, true, MID);
    int nx = 9 + v * 110 / 127;
    rect(d, nx, 19, 1, 24, HI);
    rect(d, nx - 2, 19, 5, 1, HI);
    box(d, 6, 50, 116, 44, DIM);
    float freq = .08f + (float)v / 127 * .3f, amp = 4 + (float)v / 127 * 14,
          phase = (float)(d->now % 10000) / 90;
    int py = 72;
    for (int i = 1; i < 115; i++) {
        int y = 72 - (int)lroundf(sinf(i * freq + phase) * amp);
        if (i > 1)
            line(d, 6 + i - 1, py, 6 + i, y, HI);
        py = y;
    }
    unsigned mhz = 880 + (unsigned)v * 200 / 127;
    char b[32];
    (void)snprintf(b, sizeof(b), "%u.%u MHZ", mhz / 10, mhz % 10);
    center(d, b, 101, 1, false, HI);
    (void)snprintf(b, sizeof(b), "POT %02u = %03u", s->control, s->value);
    center(d, b, 113, 1, true, MID);
    text(d, "LEVEL", 6, 124, 1, true, DIM);
    for (int i = 0; i < 5; i++)
        rect(d, 30 + i * 5, 127 - i * 2, 3, 2 + i * 2, i < v * 5 / 127 ? HI : LOW);
    fmt(d, 105, 124, true, HI, "%u%%", (unsigned)v * 100 / 127);
    center(d, "DIAL ART / RAW MIDI VALUE", 136, 1, true, DIM);
    footer(d);
}
static void encoder_screen(Draw *d)
{
    const UiState *s = d->s;
    title(d, "LOCKPICK", s->addr);
    char b[40];
    (void)snprintf(b, sizeof(b), "TURN %+d", s->delta);
    center(d, b, 17, 1, false, HI);
    (void)snprintf(b, sizeof(b), "POSITION %+ld", (long)s->position);
    center(d, b, 28, 1, true, MID);
    arc(d, 64, 88, 46, 180, 360, MID);
    arc(d, 64, 88, 42, 180, 360, DIM);
    line(d, 18, 88, 110, 88, MID);
    for (int a = 180; a <= 360; a += 15)
        radial(d, 64, 88, (float)a, 38, 41, DIM);
    disk(d, 64, 88, 10, LOW);
    circle(d, 64, 88, 10, HI);
    int angle = (int)(((int64_t)s->position * 15 + 90) % 180 + 180) % 180 - 90;
    radial(d, 64, 88, (float)(angle - 90), 0, 50, HI);
    line(d, 72, 94, 104, 116, MID);
    rect(d, 102, 112, 12, 8, HI);
    fmt(d, 30, 122, true, MID, "ENC %02u RELATIVE", s->control);
    (void)snprintf(b, sizeof(b), "PIN ANGLE %+d DEG", angle);
    center(d, s->position && s->position % 12 == 0 ? "TUMBLER SET  +5 XP" : b, 134, 1, true, HI);
    footer(d);
}
static void module_event(Draw *d)
{
    const UiState *s = d->s;
    uint32_t age = d->now - s->overlay_ms;
    bool join = s->mode == UI_JOIN;
    title(d, join ? "NEW ALLY" : "SIGNAL LOST", s->addr);
    center(d, join ? "MODULE LINKED" : "MODULE REMOVED", 18, 1, false, HI);
    if (join || age < 1200)
        icon(d, 8, 34, 40, 48, s->modules[s->addr].types);
    else
        dbox(d, 8, 34, 40, 48, LOW);
    int vx = join ? 132 - clamp((int)age * 62 / 1300, 0, 62)
                  : 70 + clamp(((int)age - 1200) * 64 / 1500, 0, 64);
    vb(d, vx, 30, 60, walk(d), !join);
    if (join && age > 1000)
        for (int x = 50; x < vx; x += 3)
            pixel(d, x, 58, HI);
    char name[16];
    Ui_TypeName(s->modules[s->addr].types, name);
    center(d, name, 96, 1, false, join ? HI : MID);
    center(d, join ? "ADDED TO NETWORK" : "REMOVED FROM SYSTEM", 108, 1, true, MID);
    for (unsigned a = 1; a <= 16; a++) {
        int x = 8 + (int)(a - 1) * 7;
        if (s->modules[a].online)
            rect(d, x, 118, 6, 6, a == s->addr ? HI : MID);
        else
            box(d, x, 118, 6, 6, LOW);
    }
    char b[24];
    (void)snprintf(b, sizeof(b), "%02u/16 ONLINE", s->online_count);
    center(d, b, 130, 1, true, MID);
    footer(d);
}
void Ui_Render(const UiState *s, uint32_t now, unsigned screen, UiFrame *frame)
{
    memset(frame, 0, sizeof(*frame));
    Draw d = {frame, s, now, screen};
    if (s->mode == UI_BOOT) {
        boot(&d);
        return;
    }
    if (s->mode == UI_SLEEP) {
        sleep_card(&d);
        return;
    }
    if (!screen) {
        if (s->celebration)
            celebration(&d);
        else
            stat(&d);
        return;
    }
    switch (s->mode) {
        case UI_KEY:
            key_screen(&d);
            return;
        case UI_FADER:
            fader_screen(&d);
            return;
        case UI_POT:
            pot_screen(&d);
            return;
        case UI_ENCODER:
            encoder_screen(&d);
            return;
        case UI_JOIN:
        case UI_LEAVE:
            module_event(&d);
            return;
        default:
            break;
    }
    header(&d);
    if (s->page == 0)
        inventory(&d);
    else if (s->page == 1)
        data_page(&d);
    else
        map_page(&d);
    footer(&d);
}
uint16_t Ui_Color(unsigned palette, unsigned shade)
{
    static const uint8_t colors[4][3] = {
        {26, 255, 128}, {255, 182, 66}, {64, 200, 255}, {214, 236, 222}};
    static const unsigned scale[] = {9, 38, 84, 153, 255};
    if (palette > 3)
        palette = 0;
    if (shade > 4)
        shade = 0;
    unsigned r = colors[palette][0] * scale[shade] / 255,
             g = colors[palette][1] * scale[shade] / 255,
             b = colors[palette][2] * scale[shade] / 255;
    return (uint16_t)(((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3));
}
void Ui_TestPattern(UiFrame *frame, unsigned screen)
{
    UiState s = {0};
    Draw d = {frame, &s, 0, screen};
    memset(frame, 0, sizeof(*frame));
    for (int i = 0; i < 5; i++)
        rect(&d, i * 25, 24, 25, 106, (unsigned)i);
    box(&d, 0, 0, 128, 160, HI);
    text(&d, "TOP", 2, 2, 1, false, HI);
    text(&d, screen ? "RIGHT J7" : "LEFT J6", 12, 14, 1, false, HI);
    text(&d, "R", 36, 132, 1, false, HI);
    text(&d, "G", 61, 132, 1, false, HI);
    text(&d, "B", 86, 132, 1, false, HI);
    text(&d, "128 X 160", 20, 141, 1, false, HI);
    pixel(&d, 127, 159, HI);
}
