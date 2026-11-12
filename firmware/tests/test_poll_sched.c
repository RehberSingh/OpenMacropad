/* Hub poll scheduler and presence (plan §10.3, §12.1). Fake clock throughout. */
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>

#include "frame.h"
#include "hub_config.h"
#include "poll_sched.h"
#include "unity.h"

#define REPLY_START_US 250u /* module answers after its quiet window */
#define STEP_US        50u  /* superloop granularity in these tests */

typedef struct {
    bool online;
    bool bad_crc;
    uint8_t reply_addr; /* 0: answer with the polled address */
    int cut_after;      /* stop after this many bytes (-1: send all) */
    uint8_t raw_count;  /* nonzero: send this n_reports byte verbatim */
    uint32_t late_us;   /* answers this much later than REPLY_START_US */
    ProtoReport reports[PROTO_MAX_REPORTS];
    size_t n;
} FakeModule;

static FakeModule modules[PROTO_ADDR_MAX + 1u];
static PollSched sched;
static uint32_t now_us;
static uint32_t send_done_us;

static const PollSchedConfig config = {
    T_FIRST_BYTE_TIMEOUT_US, T_FRAME_MARGIN_US, PROTO_BYTE_TIME_US, T_GUARD_US,
    PRESENCE_MISS_LIMIT,     PROBES_PER_SWEEP,
};

void setUp(void)
{
    memset(modules, 0, sizeof(modules));
    for (size_t i = 0; i <= PROTO_ADDR_MAX; i++) {
        modules[i].cut_after = -1;
    }
    PollSched_Init(&sched, &config);
    now_us = 1000u;
}

void tearDown(void)
{
}

static bool in_transaction(void)
{
    return sched.state == POLL_STATE_WAIT_FIRST_BYTE || sched.state == POLL_STATE_WAIT_FRAME;
}

/* Waits for the next request (as the superloop would), puts it on the wire and
 * plays the addressed fake module's answer. Returns the polled address. */
static uint8_t run_transaction(void)
{
    uint8_t request[PROTO_REQUEST_LEN];
    unsigned steps = 0;
    while (!PollSched_NextRequest(&sched, now_us, request)) {
        now_us += STEP_US;
        TEST_ASSERT_TRUE_MESSAGE(++steps < 10000u, "scheduler never sent a request");
    }
    const uint8_t addr = request[0];
    now_us += PROTO_REQUEST_LEN * PROTO_BYTE_TIME_US;
    PollSched_SendDone(&sched, now_us);
    send_done_us = now_us;

    const FakeModule *m = &modules[addr];
    if (m->online) {
        uint8_t reply[PROTO_RESPONSE_MAX_LEN];
        size_t len = 0;
        TEST_ASSERT_EQUAL(FRAME_OK,
                          Frame_EncodeResponse(m->reply_addr ? m->reply_addr : addr, m->reports,
                                               m->n, reply, sizeof(reply), &len));
        if (m->raw_count != 0u) {
            reply[1] = m->raw_count;
        }
        if (m->bad_crc) {
            reply[len - 1u] ^= 0x01u;
        }
        const size_t send = m->cut_after >= 0 ? (size_t)m->cut_after : len;
        now_us += REPLY_START_US + m->late_us;
        for (size_t i = 0; i < send && in_transaction(); i++) {
            now_us += PROTO_BYTE_TIME_US;
            PollSched_OnByte(&sched, reply[i], now_us);
        }
    }
    while (in_transaction()) {
        now_us += STEP_US;
        PollSched_Tick(&sched, now_us);
    }
    return addr;
}

static unsigned count_events(PollEventType type, uint8_t addr)
{
    unsigned count = 0;
    PollEvent event;
    while (PollSched_PopEvent(&sched, &event)) {
        count += event.type == type && (addr == 0u || event.addr == addr);
    }
    return count;
}

static void drain_events(void)
{
    PollEvent event;
    while (PollSched_PopEvent(&sched, &event)) {
    }
}

static void test_probes_every_address_round_robin_when_nothing_is_present(void)
{
    for (unsigned i = 0; i < 20u; i++) {
        TEST_ASSERT_EQUAL_UINT8(i % PROTO_ADDR_MAX + 1u, run_transaction());
        drain_events();
    }
}

static void test_first_byte_timeout_then_guard(void)
{
    uint8_t request[PROTO_REQUEST_LEN];
    TEST_ASSERT_TRUE(PollSched_NextRequest(&sched, now_us, request));
    TEST_ASSERT_FALSE(PollSched_NextRequest(&sched, now_us, request)); /* still sending */
    PollSched_SendDone(&sched, now_us);
    const uint32_t t0 = now_us;

    PollSched_Tick(&sched, t0 + T_FIRST_BYTE_TIMEOUT_US - 1u);
    TEST_ASSERT_EQUAL(POLL_STATE_WAIT_FIRST_BYTE, sched.state);
    PollSched_Tick(&sched, t0 + T_FIRST_BYTE_TIMEOUT_US);
    TEST_ASSERT_EQUAL(POLL_STATE_GUARD, sched.state);

    const uint32_t t1 = t0 + T_FIRST_BYTE_TIMEOUT_US;
    TEST_ASSERT_FALSE(PollSched_NextRequest(&sched, t1 + T_GUARD_US - 1u, request));
    TEST_ASSERT_TRUE(PollSched_NextRequest(&sched, t1 + T_GUARD_US, request));
}

/* Runs transactions until addr is polled. */
static void poll_address(uint8_t addr)
{
    for (unsigned i = 0; i < 2u * PROTO_ADDR_MAX; i++) {
        if (run_transaction() == addr) {
            return;
        }
    }
    TEST_FAIL_MESSAGE("address never polled");
}

static void test_longest_reply_start_is_kept_per_address(void)
{
    /* The fake timestamps a byte when its stop bit is in. */
    const uint32_t on_time_us = REPLY_START_US + PROTO_BYTE_TIME_US;
    modules[3].online = true;
    poll_address(3);
    TEST_ASSERT_EQUAL_UINT32(on_time_us, PollSched_AddrStats(&sched, 3u)->max_reply_start_us);

    modules[3].late_us = 120u;
    poll_address(3);
    TEST_ASSERT_EQUAL_UINT32(on_time_us + 120u,
                             PollSched_AddrStats(&sched, 3u)->max_reply_start_us);

    modules[3].late_us = 0u;
    poll_address(3);
    TEST_ASSERT_EQUAL_UINT32(on_time_us + 120u,
                             PollSched_AddrStats(&sched, 3u)->max_reply_start_us);

    /* A garbled reply says nothing about the module's timing. */
    modules[3].late_us = 500u;
    modules[3].bad_crc = true;
    poll_address(3);
    TEST_ASSERT_EQUAL_UINT32(on_time_us + 120u,
                             PollSched_AddrStats(&sched, 3u)->max_reply_start_us);
    TEST_ASSERT_EQUAL_UINT32(0u, PollSched_AddrStats(&sched, 4u)->max_reply_start_us);
}

static void test_sweep_polls_present_addresses_then_one_probe(void)
{
    modules[3].online = true;
    modules[7].online = true;
    const uint8_t expected[] = {1, 2, 3, 3, 4, 3, 5, 3, 6, 3, 7, 3, 7, 8, 3, 7, 9};
    for (size_t i = 0; i < sizeof(expected); i++) {
        TEST_ASSERT_EQUAL_UINT8_MESSAGE(expected[i], run_transaction(), "poll order");
    }
    TEST_ASSERT_TRUE(PollSched_IsPresent(&sched, 3u));
    TEST_ASSERT_TRUE(PollSched_IsPresent(&sched, 7u));
    TEST_ASSERT_FALSE(PollSched_IsPresent(&sched, 8u));
    TEST_ASSERT_EQUAL_UINT(2u, count_events(POLL_EVT_PRESENT, 0u));
}

static void test_all_present_means_no_probe(void)
{
    for (uint8_t a = PROTO_ADDR_MIN; a <= PROTO_ADDR_MAX; a++) {
        modules[a].online = true;
    }
    /* Each sweep probes one new address: discovering all 16 takes 1 + 2 + ... + 16
     * transactions. */
    unsigned transactions = 0;
    for (uint8_t a = PROTO_ADDR_MIN; a <= PROTO_ADDR_MAX; a++) {
        while (!PollSched_IsPresent(&sched, a)) {
            run_transaction();
            transactions++;
        }
    }
    TEST_ASSERT_EQUAL_UINT(136u, transactions);
    drain_events();
    for (unsigned round = 0; round < 3u; round++) {
        for (uint8_t a = PROTO_ADDR_MIN; a <= PROTO_ADDR_MAX; a++) {
            TEST_ASSERT_EQUAL_UINT8(a, run_transaction());
        }
    }
}

static void test_three_misses_drop_a_module(void)
{
    modules[5].online = true;
    while (!PollSched_IsPresent(&sched, 5u)) {
        run_transaction();
    }
    drain_events();

    modules[5].online = false; /* undocked */
    unsigned timeouts = 0, absent = 0, polls_of_5 = 0;
    while (PollSched_IsPresent(&sched, 5u)) {
        polls_of_5 += run_transaction() == 5u;
        PollEvent event;
        while (PollSched_PopEvent(&sched, &event)) {
            timeouts += event.type == POLL_EVT_TIMEOUT && event.addr == 5u;
            absent += event.type == POLL_EVT_ABSENT && event.addr == 5u;
        }
    }
    TEST_ASSERT_EQUAL_UINT(PRESENCE_MISS_LIMIT, polls_of_5);
    TEST_ASSERT_EQUAL_UINT(PRESENCE_MISS_LIMIT, timeouts);
    TEST_ASSERT_EQUAL_UINT(1u, absent);
    TEST_ASSERT_EQUAL_UINT32(PRESENCE_MISS_LIMIT, PollSched_AddrStats(&sched, 5u)->timeouts);
    TEST_ASSERT_TRUE(PollSched_AddrStats(&sched, 5u)->ok >= 1u);

    /* Once absent, address 5 is only probed: no more timeouts are reported. */
    for (unsigned i = 0; i < 40u; i++) {
        run_transaction();
    }
    TEST_ASSERT_EQUAL_UINT(0u, count_events(POLL_EVT_TIMEOUT, 5u));
    /* Probe misses are not counted as timeouts. */
    TEST_ASSERT_EQUAL_UINT32(PRESENCE_MISS_LIMIT, PollSched_AddrStats(&sched, 5u)->timeouts);
    TEST_ASSERT_NULL(PollSched_AddrStats(&sched, 0u));
    TEST_ASSERT_NULL(PollSched_AddrStats(&sched, 17u));
}

static void test_one_good_reply_resets_the_miss_count(void)
{
    modules[2].online = true;
    while (!PollSched_IsPresent(&sched, 2u)) {
        run_transaction();
    }
    /* Two misses, one good reply, two misses: still present. */
    const bool pattern[] = {false, false, true, false, false, true};
    for (size_t i = 0; i < sizeof(pattern); i++) {
        modules[2].online = pattern[i];
        while (run_transaction() != 2u) {
        }
        TEST_ASSERT_TRUE(PollSched_IsPresent(&sched, 2u));
    }
}

static void test_frame_timeout_is_computed_from_n_reports(void)
{
    uint8_t request[PROTO_REQUEST_LEN];
    TEST_ASSERT_TRUE(PollSched_NextRequest(&sched, now_us, request));
    PollSched_SendDone(&sched, now_us);

    /* Header of a 10-report reply, then silence. */
    const uint32_t first = now_us + 300u;
    PollSched_OnByte(&sched, request[0], first);
    PollSched_OnByte(&sched, 10u, first + PROTO_BYTE_TIME_US);
    const uint32_t deadline =
        first + PROTO_RESPONSE_LEN(10u) * PROTO_BYTE_TIME_US + T_FRAME_MARGIN_US;

    PollSched_Tick(&sched, deadline - 1u);
    TEST_ASSERT_EQUAL(POLL_STATE_WAIT_FRAME, sched.state);
    PollSched_Tick(&sched, deadline);
    TEST_ASSERT_EQUAL(POLL_STATE_GUARD, sched.state);
}

static void test_full_reply_ends_the_transaction_then_guard(void)
{
    modules[1].online = true;
    TEST_ASSERT_EQUAL_UINT8(1u, run_transaction());
    TEST_ASSERT_EQUAL(POLL_STATE_GUARD, sched.state);
    const uint32_t reply_end = now_us;
    uint8_t request[PROTO_REQUEST_LEN];
    TEST_ASSERT_FALSE(PollSched_NextRequest(&sched, reply_end + T_GUARD_US - 1u, request));
    TEST_ASSERT_TRUE(PollSched_NextRequest(&sched, reply_end + T_GUARD_US, request));
}

static void test_reply_event_carries_the_reports(void)
{
    modules[4].online = true;
    modules[4].reports[0] = (ProtoReport){0u, PROTO_TYPE_KEY, 1u};
    modules[4].reports[1] = (ProtoReport){13u, PROTO_TYPE_ENC, 0xFDu};
    modules[4].n = 2;
    while (run_transaction() != 4u) {
    }
    PollEvent event;
    bool found = false;
    while (PollSched_PopEvent(&sched, &event)) {
        if (event.type == POLL_EVT_REPLY) {
            found = true;
            TEST_ASSERT_EQUAL_UINT8(4u, event.addr);
            TEST_ASSERT_EQUAL_UINT8(2u, event.n_reports);
            TEST_ASSERT_EQUAL_UINT8(13u, event.reports[1].control_id);
            TEST_ASSERT_EQUAL_HEX8(0xFDu, event.reports[1].value);
        }
    }
    TEST_ASSERT_TRUE(found);
}

static void test_idle_reply_produces_no_reply_event(void)
{
    modules[1].online = true;
    run_transaction();
    TEST_ASSERT_EQUAL_UINT(0u, count_events(POLL_EVT_REPLY, 0u));
    TEST_ASSERT_EQUAL_UINT32(1u, PollSched_AddrStats(&sched, 1u)->ok); /* but it counts as OK */
}

static void test_crc_and_framing_errors_are_reported_per_address(void)
{
    modules[1].online = true;
    modules[1].bad_crc = true; /* e.g. two modules on address 1 */
    modules[2].online = true;
    modules[2].reply_addr = 9u; /* wrong address echo */
    modules[3].online = true;
    modules[3].raw_count = PROTO_MAX_REPORTS + 1u;

    unsigned crc = 0, bad = 0;
    for (unsigned i = 0; i < 3u; i++) {
        const uint8_t addr = run_transaction();
        PollEvent event;
        while (PollSched_PopEvent(&sched, &event)) {
            if (event.type == POLL_EVT_SWEEP_DONE) {
                continue;
            }
            TEST_ASSERT_EQUAL_UINT8(addr, event.addr);
            crc += event.type == POLL_EVT_CRC_ERROR;
            bad += event.type == POLL_EVT_BAD_FRAME;
        }
    }
    TEST_ASSERT_EQUAL_UINT(1u, crc);
    TEST_ASSERT_EQUAL_UINT(2u, bad);
    TEST_ASSERT_FALSE(PollSched_IsPresent(&sched, 1u));
    TEST_ASSERT_EQUAL_UINT32(1u, sched.stats.crc_errors);
    TEST_ASSERT_EQUAL_UINT32(2u, sched.stats.bad_frames);
    TEST_ASSERT_EQUAL_UINT32(1u, PollSched_AddrStats(&sched, 1u)->crc_errors);
    TEST_ASSERT_EQUAL_UINT32(1u, PollSched_AddrStats(&sched, 2u)->bad_frames);
    TEST_ASSERT_EQUAL_UINT32(1u, PollSched_AddrStats(&sched, 3u)->bad_frames);
    TEST_ASSERT_EQUAL_UINT32(0u, PollSched_AddrStats(&sched, 1u)->ok);
}

static void test_truncated_reply_times_out(void)
{
    modules[6].online = true;
    while (!PollSched_IsPresent(&sched, 6u)) {
        run_transaction();
    }
    drain_events();
    modules[6].reports[0] = (ProtoReport){1u, PROTO_TYPE_KEY, 1u};
    modules[6].n = 1;
    modules[6].cut_after = 5; /* 2 bytes short */
    while (run_transaction() != 6u) {
    }
    PollEvent event;
    bool timeout = false;
    while (PollSched_PopEvent(&sched, &event)) {
        if (event.type == POLL_EVT_TIMEOUT) {
            timeout = true;
            TEST_ASSERT_EQUAL_UINT32(5u, event.value); /* bytes received */
        }
        TEST_ASSERT_NOT_EQUAL(POLL_EVT_REPLY, event.type);
    }
    TEST_ASSERT_TRUE(timeout);
}

static void test_sweep_done_reports_its_duration(void)
{
    modules[1].online = true;
    run_transaction(); /* probe 1: present; sweep 1 ends at the next pick */
    drain_events();
    const uint32_t sweep_start = now_us; /* roughly; the next sweep starts at the next pick */
    run_transaction();                   /* poll 1 (new sweep starts here) */
    run_transaction();                   /* probe 2 */
    run_transaction();                   /* poll 1 again: the previous sweep closes */
    PollEvent event;
    bool found = false;
    while (PollSched_PopEvent(&sched, &event)) {
        if (event.type == POLL_EVT_SWEEP_DONE) {
            found = true;
            TEST_ASSERT_TRUE(event.value > 0u);
            TEST_ASSERT_TRUE(event.value <= now_us - sweep_start);
        }
    }
    TEST_ASSERT_TRUE(found);
}

static void test_stray_bytes_are_ignored(void)
{
    PollSched_OnByte(&sched, 0x55u, now_us); /* no transaction yet */
    modules[1].online = true;
    run_transaction();
    PollSched_OnByte(&sched, 0x55u, now_us + 10u); /* during the guard gap */
    TEST_ASSERT_EQUAL_UINT32(2u, sched.stats.stray_bytes);
    TEST_ASSERT_EQUAL(POLL_STATE_GUARD, sched.state);
}

static void test_clock_wrap_around(void)
{
    now_us = UINT32_MAX - 1500u;
    modules[1].online = true;
    modules[2].online = true;
    for (unsigned i = 0; i < 12u; i++) {
        run_transaction();
    }
    TEST_ASSERT_TRUE(PollSched_IsPresent(&sched, 1u));
    TEST_ASSERT_TRUE(PollSched_IsPresent(&sched, 2u));
    TEST_ASSERT_EQUAL_UINT32(0u, sched.stats.timeouts);
}

int main(void)
{
    UNITY_BEGIN();
    RUN_TEST(test_probes_every_address_round_robin_when_nothing_is_present);
    RUN_TEST(test_first_byte_timeout_then_guard);
    RUN_TEST(test_longest_reply_start_is_kept_per_address);
    RUN_TEST(test_sweep_polls_present_addresses_then_one_probe);
    RUN_TEST(test_all_present_means_no_probe);
    RUN_TEST(test_three_misses_drop_a_module);
    RUN_TEST(test_one_good_reply_resets_the_miss_count);
    RUN_TEST(test_frame_timeout_is_computed_from_n_reports);
    RUN_TEST(test_full_reply_ends_the_transaction_then_guard);
    RUN_TEST(test_reply_event_carries_the_reports);
    RUN_TEST(test_idle_reply_produces_no_reply_event);
    RUN_TEST(test_crc_and_framing_errors_are_reported_per_address);
    RUN_TEST(test_truncated_reply_times_out);
    RUN_TEST(test_sweep_done_reports_its_duration);
    RUN_TEST(test_stray_bytes_are_ignored);
    RUN_TEST(test_clock_wrap_around);
    return UNITY_END();
}
