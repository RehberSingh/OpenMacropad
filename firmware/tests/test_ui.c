#include "unity.h"
#include "ui_draw.h"
#include <limits.h>
#include <string.h>
static UiState s;
void setUp(void)
{
    Ui_Init(&s, 0, NULL);
    Ui_Tick(&s, 5000);
}
void tearDown(void)
{
}
static void event(unsigned type, unsigned addr, uint32_t now)
{
    PollEvent e = {.type = (uint8_t)type, .addr = (uint8_t)addr};
    Ui_OnEvent(&s, &e, now);
}
static void input(unsigned a, unsigned id, unsigned type, unsigned value, uint32_t now)
{
    PollEvent e = {.type = POLL_EVT_REPLY,
                   .addr = (uint8_t)a,
                   .n_reports = 1,
                   .reports = {{(uint8_t)id, (uint8_t)type, (uint8_t)value}}};
    Ui_OnEvent(&s, &e, now);
}
static void test_address_types_and_disconnect(void)
{
    event(POLL_EVT_PRESENT, 12, 6000);
    TEST_ASSERT_EQUAL(UI_JOIN, s.mode);
    TEST_ASSERT_EQUAL(12, s.addr);
    TEST_ASSERT_EQUAL(1, s.online_count);
    input(12, 8, PROTO_TYPE_FADER, 96, 7000);
    TEST_ASSERT_EQUAL(UI_FADER, s.mode);
    TEST_ASSERT_EQUAL(8, s.control);
    TEST_ASSERT_EQUAL(96, s.value);
    input(12, 2, PROTO_TYPE_POT, 40, 7100);
    input(12, 5, PROTO_TYPE_ENC, 1, 7200);
    input(12, 3, PROTO_TYPE_KEY, 1, 7300);
    char name[16];
    Ui_TypeName(s.modules[12].types, name);
    TEST_ASSERT_EQUAL_STRING("KEY+FDR+POT+ENC", name);
    TEST_ASSERT_EQUAL(4, Ui_SeenCount(&s.modules[12]));
    event(POLL_EVT_ABSENT, 12, 7400);
    TEST_ASSERT_EQUAL(UI_LEAVE, s.mode);
    TEST_ASSERT_EQUAL(0, s.online_count);
    TEST_ASSERT_EQUAL(0, s.modules[12].held[0]);
    Ui_Tick(&s, 13000);
    TEST_ASSERT_EQUAL(UI_NONE, s.mode);
    TEST_ASSERT_EQUAL(2, s.page);
    event(POLL_EVT_PRESENT, 12, 14000);
    TEST_ASSERT_EQUAL(0, s.modules[12].types);
    TEST_ASSERT_EQUAL(0, s.modules[12].events);
}
static void test_keys_hold_release_overlap(void)
{
    event(POLL_EVT_PRESENT, 3, 6000);
    input(3, 2, PROTO_TYPE_KEY, 1, 7000);
    Ui_Tick(&s, 10000);
    TEST_ASSERT_TRUE(Ui_IsHeld(&s));
    input(3, 5, PROTO_TYPE_KEY, 1, 10000);
    input(3, 2, PROTO_TYPE_KEY, 0, 10500);
    TEST_ASSERT_FALSE(Ui_IsHeld(&s));
    TEST_ASSERT_EQUAL(3500, s.held_ms);
    Ui_Tick(&s, 100000);
    TEST_ASSERT_NOT_EQUAL(UI_SLEEP, s.mode); /* another key is still down */
    input(3, 5, PROTO_TYPE_KEY, 0, 100001);
    Ui_Tick(&s, 180000);
    TEST_ASSERT_EQUAL(UI_SLEEP, s.mode);
    input(3, 5, PROTO_TYPE_ENC_PUSH, 1, 180001);
    TEST_ASSERT_EQUAL(UI_KEY, s.mode);
    TEST_ASSERT_TRUE(Ui_IsHeld(&s));
    input(3, 5, PROTO_TYPE_KEY, 0, 180002);
    TEST_ASSERT_EQUAL(1u << 5, s.modules[3].held[1]);
    event(POLL_EVT_ABSENT, 3, 180003);
    Ui_Tick(&s, 260000);
    TEST_ASSERT_EQUAL(UI_SLEEP, s.mode);
}
static void test_relative_encoder_and_validation(void)
{
    event(POLL_EVT_PRESENT, 16, 6000);
    input(16, 15, PROTO_TYPE_ENC, 255, 7000);
    TEST_ASSERT_EQUAL(-1, s.position);
    TEST_ASSERT_EQUAL(-1, s.delta);
    input(16, 14, PROTO_TYPE_ENC, 5, 7100);
    TEST_ASSERT_EQUAL(5, s.position);
    TEST_ASSERT_EQUAL(-1, s.modules[16].encoder[15]);
    s.modules[16].encoder[14] = INT32_MAX;
    input(16, 14, PROTO_TYPE_ENC, 127, 7200);
    TEST_ASSERT_EQUAL(INT32_MAX, s.position);
    uint32_t count = s.count;
    input(16, 16, 1, 1, 8000);
    input(16, 0, 0, 1, 8000);
    input(16, 0, 1, 255, 8000);
    input(16, 0, 2, 200, 8000);
    input(16, 0, 4, 128, 8000);
    input(17, 0, 1, 1, 8000);
    TEST_ASSERT_EQUAL(count, s.count);
}
static void test_xp_restore_and_no_rejoin_farming(void)
{
    for (unsigned a = 1; a <= 16; a++)
        event(POLL_EVT_PRESENT, a, 6000 + a);
    TEST_ASSERT_TRUE(s.progress.quest);
    TEST_ASSERT_TRUE(s.quest_pending);
    TEST_ASSERT_EQUAL(65535, s.progress.rewarded);
    UiProgress saved = s.progress;
    event(POLL_EVT_ABSENT, 1, 7000);
    event(POLL_EVT_PRESENT, 1, 8000);
    TEST_ASSERT_EQUAL(saved.xp, s.progress.xp);
    TEST_ASSERT_EQUAL(saved.level, s.progress.level);
    Ui_Init(&s, 9000, &saved);
    event(POLL_EVT_PRESENT, 1, 9100);
    TEST_ASSERT_EQUAL(UI_BOOT, s.mode);
    TEST_ASSERT_EQUAL(saved.xp, s.progress.xp);
    UiProgress invalid = {0, 0, 0, false};
    Ui_Init(&s, 10000, &invalid);
    TEST_ASSERT_EQUAL(1, s.progress.level);
}
static void test_wrap_and_auto_pages_and_noise(void)
{
    Ui_Init(&s, UINT32_MAX - 2000, NULL);
    Ui_Tick(&s, 3000);
    TEST_ASSERT_EQUAL(UI_NONE, s.mode);
    Ui_Tick(&s, 12000);
    TEST_ASSERT_EQUAL(1, s.page);
    event(POLL_EVT_CRC_ERROR, 1, 13000);
    TEST_ASSERT_TRUE(s.noise);
    TEST_ASSERT_EQUAL(1, s.crc_errors);
    Ui_Tick(&s, 16000);
    TEST_ASSERT_FALSE(s.noise);
    Ui_Tick(&s, 88001);
    TEST_ASSERT_EQUAL(UI_SLEEP, s.mode);
    event(POLL_EVT_CRC_ERROR, 1, 88002);
    TEST_ASSERT_EQUAL(UI_NONE, s.mode);
    event(POLL_EVT_PRESENT, 1, 88003);
    TEST_ASSERT_EQUAL(UI_JOIN, s.mode);
}
static void test_renderer_bounds_all_screens(void)
{
    struct {
        uint8_t before[32];
        UiFrame f;
        uint8_t after[32];
    } guarded;
    memset(&guarded, 0xa5, sizeof(guarded));
    for (unsigned a = 1; a <= 16; a++)
        event(POLL_EVT_PRESENT, a, 6000);
    input(16, 15, PROTO_TYPE_ENC, 127, 7000);
    for (unsigned mode = UI_NONE; mode <= UI_LEAVE; mode++)
        for (unsigned page = 0; page < 3; page++)
            for (unsigned screen = 0; screen < 2; screen++) {
                s.mode = (UiMode)mode;
                s.page = (uint8_t)page;
                s.overlay_ms = 7000;
                s.overlay_duration = 4600;
                s.position = INT32_MIN;
                s.value = 127;
                Ui_Render(&s, 8500, screen, &guarded.f);
                for (unsigned i = 0; i < 32; i++) {
                    TEST_ASSERT_EQUAL_HEX8(0xa5, guarded.before[i]);
                    TEST_ASSERT_EQUAL_HEX8(0xa5, guarded.after[i]);
                }
                for (unsigned i = 0; i < UI_FRAME_BYTES; i++) {
                    TEST_ASSERT_LESS_OR_EQUAL(4, guarded.f.pixels[i] & 15);
                    TEST_ASSERT_LESS_OR_EQUAL(4, guarded.f.pixels[i] >> 4);
                }
            }
    s.mode = UI_NONE;
    for (unsigned c = 1; c <= 2; c++) {
        s.celebration = (UiCelebration)c;
        Ui_Render(&s, 9000, 0, &guarded.f);
    }
}
int main(void)
{
    UNITY_BEGIN();
    RUN_TEST(test_address_types_and_disconnect);
    RUN_TEST(test_keys_hold_release_overlap);
    RUN_TEST(test_relative_encoder_and_validation);
    RUN_TEST(test_xp_restore_and_no_rejoin_farming);
    RUN_TEST(test_wrap_and_auto_pages_and_noise);
    RUN_TEST(test_renderer_bounds_all_screens);
    return UNITY_END();
}
