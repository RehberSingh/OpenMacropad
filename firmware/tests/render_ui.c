/* Host renderer: writes a contact sheet of the actual firmware frames as PPM. */
#include "ui_draw.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#define STATES 15
#define COLS   3
#define SCALE  2
#define WIDTH  (COLS * 256 * SCALE)
#define HEIGHT (5 * 160 * SCALE)
static uint8_t rgb[WIDTH * HEIGHT * 3];
static void event(UiState *s, unsigned type, unsigned addr, uint32_t now)
{
    PollEvent e = {.type = (uint8_t)type, .addr = (uint8_t)addr};
    Ui_OnEvent(s, &e, now);
}
int main(int argc, char **argv)
{
    if (argc != 2) {
        fprintf(stderr, "Usage: render_ui output.ppm\n");
        return 1;
    }
    UiState base;
    Ui_Init(&base, 0, NULL);
    Ui_Tick(&base, 5000);
    for (unsigned a = 1; a <= 7; a++) {
        event(&base, POLL_EVT_PRESENT, a, 6000 + a * 20);
        PollEvent e = {.type = POLL_EVT_REPLY,
                       .addr = (uint8_t)a,
                       .n_reports = 1,
                       .reports = {{3, (uint8_t)((a - 1) % 5 + 1), 1}}};
        Ui_OnEvent(&base, &e, 8000);
    }
    base.temperature_tenths = 325;
    base.loop_us = 340;
    base.sweep_us = 24000;
    base.usb_ready = true;
    base.count = 42;
    base.progress.level = 6;
    base.progress.xp = 150;
    for (unsigned n = 0; n < STATES; n++) {
        UiState s = base;
        s.mode = UI_NONE;
        s.celebration = UI_CELEBRATE_NONE;
        s.pending_levels = 0;
        s.page = (uint8_t)(n % 3);
        s.page_ms = 14000;
        s.addr = 5;
        s.control = 3;
        s.value = 96;
        s.position = 5;
        s.delta = 1;
        s.overlay_ms = 14000;
        s.overlay_duration = 4300;
        if (n == 3) {
            s.mode = UI_KEY;
            s.type = PROTO_TYPE_KEY;
            s.modules[5].held[0] = 8;
            s.modules[5].down_at[0][3] = 15000;
        }
        if (n == 4)
            s.mode = UI_FADER;
        if (n == 5) {
            s.mode = UI_POT;
            s.value = 46;
        }
        if (n == 6)
            s.mode = UI_ENCODER;
        if (n == 7)
            s.mode = UI_JOIN;
        if (n == 8) {
            s.mode = UI_LEAVE;
            s.modules[5].online = false;
            s.online_count--;
        }
        if (n == 9) {
            s.page = 2;
            s.modules[5].online = false;
            s.online_count--;
        }
        if (n == 10) {
            s.noise = true;
            s.crc_errors = 12;
            s.bus_percent = 65;
        }
        if (n == 11) {
            s.mode = UI_BOOT;
            s.started_ms = 12000;
        }
        if (n == 12)
            s.celebration = UI_LEVEL_UP;
        if (n == 13) {
            s.celebration = UI_QUEST;
            s.online_count = 16;
            for (unsigned a = 1; a <= 16; a++)
                s.modules[a].online = true;
        }
        if (n == 14)
            s.mode = UI_SLEEP;
        for (unsigned screen = 0; screen < 2; screen++) {
            UiFrame frame;
            Ui_Render(&s, 16000, screen, &frame);
            for (unsigned y = 0; y < 160; y++)
                for (unsigned x = 0; x < 128; x++) {
                    unsigned p = y * 128 + x, color = (frame.pixels[p / 2] >> ((p % 2) * 4)) & 15;
                    uint16_t c = Ui_Color(0, color);
                    if (s.mode == UI_SLEEP && screen == 1)
                        c = 0;
                    for (unsigned yy = 0; yy < SCALE; yy++)
                        for (unsigned xx = 0; xx < SCALE; xx++) {
                            unsigned dx = ((n % COLS) * 256 + screen * 128 + x) * SCALE + xx,
                                     dy = ((n / COLS) * 160 + y) * SCALE + yy,
                                     i = (dy * WIDTH + dx) * 3;
                            rgb[i] = (uint8_t)(((c >> 11) & 31) * 255 / 31);
                            rgb[i + 1] = (uint8_t)(((c >> 5) & 63) * 255 / 63);
                            rgb[i + 2] = (uint8_t)((c & 31) * 255 / 31);
                        }
                }
        }
    }
    FILE *f = fopen(argv[1], "wb");
    if (!f)
        return 1;
    fprintf(f, "P6\n%d %d\n255\n", WIDTH, HEIGHT);
    size_t written = fwrite(rgb, 1, sizeof(rgb), f);
    int closed = fclose(f);
    return written == sizeof(rgb) && closed == 0 ? 0 : 1;
}
