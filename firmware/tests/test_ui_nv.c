#include "unity.h"
#include "ui_nv.h"
#include <string.h>
static uint8_t flash[UI_NV_SIZE];
void setUp(void)
{
    memset(flash, 255, sizeof(flash));
}
void tearDown(void)
{
}
static void test_roundtrip_corruption_and_torn_pages(void)
{
    UiProgress p = {7, 53, 0x1234, true};
    uint8_t page[UI_NV_PAGE];
    UiNv_Encode(page, &p, 5);
    memcpy(flash, page, UI_NV_PAGE);
    UiNvLatest latest = UiNv_Find(flash);
    TEST_ASSERT_TRUE(latest.valid);
    TEST_ASSERT_EQUAL(5, latest.sequence);
    TEST_ASSERT_EQUAL(53, latest.progress.xp);
    TEST_ASSERT_TRUE(latest.progress.quest);
    p.xp = 99;
    UiNv_Encode(page, &p, 6);
    for (unsigned cut = 0; cut < 28; cut++) {
        memset(flash + UI_NV_PAGE, 255, UI_NV_PAGE);
        memcpy(flash + UI_NV_PAGE, page, cut);
        latest = UiNv_Find(flash);
        TEST_ASSERT_EQUAL(5, latest.sequence);
    }
    memcpy(flash + UI_NV_PAGE, page, UI_NV_PAGE);
    flash[UI_NV_PAGE + 12] ^= 1;
    latest = UiNv_Find(flash);
    TEST_ASSERT_EQUAL(5, latest.sequence);
}
static void test_journal_rotation_preserves_previous(void)
{
    for (unsigned seq = 1; seq <= 1000; seq++) {
        UiNvLatest prev = UiNv_Find(flash);
        bool erase;
        unsigned slot = UiNv_Next(flash, &prev, &erase);
        TEST_ASSERT_LESS_THAN(UI_NV_SIZE / UI_NV_PAGE, slot);
        if (erase) {
            TEST_ASSERT_NOT_EQUAL(prev.slot / 16, slot / 16);
            memset(flash + slot * UI_NV_PAGE, 255, UI_NV_SECTOR);
            TEST_ASSERT_EQUAL(prev.sequence, UiNv_Find(flash).sequence);
        }
        UiProgress p = {10, seq % 400, 0xffff, true};
        uint8_t page[UI_NV_PAGE];
        UiNv_Encode(page, &p, seq);
        memcpy(flash + slot * UI_NV_PAGE, page, UI_NV_PAGE);
        UiNvLatest next = UiNv_Find(flash);
        TEST_ASSERT_EQUAL(seq, next.sequence);
        TEST_ASSERT_EQUAL(seq % 400, next.progress.xp);
    }
}
static void test_sequence_wrap_and_invalid_progress(void)
{
    UiProgress p = {1, 20, 0, false};
    UiNv_Encode(flash, &p, UINT32_MAX);
    UiNv_Encode(flash + UI_NV_PAGE, &p, 0);
    TEST_ASSERT_EQUAL(1, UiNv_Find(flash).slot);
    p.level = 0;
    UiNv_Encode(flash + 2 * UI_NV_PAGE, &p, 1);
    TEST_ASSERT_EQUAL(1, UiNv_Find(flash).slot);
    p.level = 1000;
    UiNv_Encode(flash + 2 * UI_NV_PAGE, &p, 1);
    TEST_ASSERT_EQUAL(1, UiNv_Find(flash).slot);
    p.level = 1;
    p.xp = 40;
    UiNv_Encode(flash + 2 * UI_NV_PAGE, &p, 1);
    TEST_ASSERT_EQUAL(1, UiNv_Find(flash).slot);
}
int main(void)
{
    UNITY_BEGIN();
    RUN_TEST(test_roundtrip_corruption_and_torn_pages);
    RUN_TEST(test_journal_rotation_preserves_previous);
    RUN_TEST(test_sequence_wrap_and_invalid_progress);
    return UNITY_END();
}
