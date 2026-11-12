/* Hub bus monitor: CDC log lines and their rate limits (plan §10.5). */
#include <stdbool.h>
#include <stdint.h>
#include <string.h>

#include "bus_monitor.h"
#include "unity.h"

#define SUMMARY_US 1000000u
#define ERROR_US   1000000u
#define DUP_HINT   3u

static BusMonitor mon;
static PollSched sched;
static BusUartCounters uart;
static char line[160];

void setUp(void)
{
    const PollSchedConfig sched_config = {2000u, 1000u, 87u, 1000u, 3u, 1u};
    const BusMonitorConfig config = {SUMMARY_US, ERROR_US, DUP_HINT};
    PollSched_Init(&sched, &sched_config);
    BusMonitor_Init(&mon, &config, 0u);
    uart = (BusUartCounters){0};
}

void tearDown(void)
{
}

static bool next(uint32_t now_us)
{
    return BusMonitor_NextLine(&mon, &sched, &uart, now_us, line, sizeof(line));
}

static void event(PollEventType type, uint8_t addr, uint32_t value)
{
    PollEvent e = {0};
    e.type = (uint8_t)type;
    e.addr = addr;
    e.value = value;
    BusMonitor_OnEvent(&mon, &e);
}

static void test_nothing_to_say_before_the_first_summary(void)
{
    TEST_ASSERT_FALSE(next(SUMMARY_US - 1u));
}

static void test_presence_changes_are_reported_at_once(void)
{
    event(POLL_EVT_PRESENT, 3u, 0u);
    event(POLL_EVT_ABSENT, 7u, 0u);
    TEST_ASSERT_TRUE(next(10u));
    TEST_ASSERT_EQUAL_STRING("bus: module 3 present", line);
    TEST_ASSERT_TRUE(next(10u));
    TEST_ASSERT_EQUAL_STRING("bus: module 7 absent", line);
    TEST_ASSERT_FALSE(next(10u));
}

static void test_presence_queue_overflow_is_counted(void)
{
    for (unsigned i = 0; i < BUS_MONITOR_PRESENCE_QUEUE + 2u; i++) {
        event(POLL_EVT_PRESENT, 1u, 0u);
    }
    TEST_ASSERT_EQUAL_UINT32(2u, mon.presence_dropped);
}

static void test_error_lines_are_rate_limited_per_address(void)
{
    /* Keep the summary out of the way. */
    const BusMonitorConfig config = {100u * SUMMARY_US, ERROR_US, DUP_HINT};
    BusMonitor_Init(&mon, &config, 0u);

    sched.addr_stats[4].timeouts = 2u;
    TEST_ASSERT_TRUE(next(100u)); /* first line goes out at once */
    TEST_ASSERT_EQUAL_STRING("bus: addr 4 errors: timeout +2 crc +0 bad +0", line);

    sched.addr_stats[4].timeouts = 5u;
    TEST_ASSERT_FALSE(next(100u + ERROR_US - 1u)); /* too soon */
    TEST_ASSERT_TRUE(next(100u + ERROR_US));
    TEST_ASSERT_EQUAL_STRING("bus: addr 4 errors: timeout +3 crc +0 bad +0", line);

    /* Another address is not held back by address 4's limit. */
    sched.addr_stats[9].bad_frames = 1u;
    TEST_ASSERT_TRUE(next(100u + ERROR_US + 1u));
    TEST_ASSERT_EQUAL_STRING("bus: addr 9 errors: timeout +0 crc +0 bad +1", line);
}

static void test_a_single_crc_error_gives_no_hint(void)
{
    sched.addr_stats[2].crc_errors = 1u;
    TEST_ASSERT_TRUE(next(1u));
    TEST_ASSERT_EQUAL_STRING("bus: addr 2 errors: timeout +0 crc +1 bad +0", line);
}

static void test_an_error_burst_hints_at_duplicate_addresses(void)
{
    sched.addr_stats[2].crc_errors = 2u;
    sched.addr_stats[2].bad_frames = 1u; /* a garbled address echo counts too */
    TEST_ASSERT_TRUE(next(1u));
    TEST_ASSERT_EQUAL_STRING("bus: addr 2 errors: timeout +0 crc +2 bad +1 (error burst: two "
                             "modules on one DIP address?)",
                             line);
}

static void test_timeouts_alone_give_no_hint(void)
{
    sched.addr_stats[2].timeouts = 50u; /* an unplugged module, not a duplicate */
    TEST_ASSERT_TRUE(next(1u));
    TEST_ASSERT_EQUAL_STRING("bus: addr 2 errors: timeout +50 crc +0 bad +0", line);
}

static void test_a_duplicate_address_is_hinted_within_two_error_periods(void)
{
    const BusMonitorConfig config = {100u * SUMMARY_US, ERROR_US, DUP_HINT};
    BusMonitor_Init(&mon, &config, 0u);

    /* The first garbled probe goes out alone, at once; the ones that pile up
     * behind the rate limit make the burst. Probes of an absent address at
     * ~70 sweeps/s over ~12 absent addresses come about 6 times a second. */
    sched.addr_stats[7].crc_errors = 1u;
    TEST_ASSERT_TRUE(next(1000u));
    TEST_ASSERT_EQUAL_STRING("bus: addr 7 errors: timeout +0 crc +1 bad +0", line);
    sched.addr_stats[7].crc_errors = 5u;
    sched.addr_stats[7].bad_frames = 2u;
    TEST_ASSERT_TRUE(next(1000u + ERROR_US));
    TEST_ASSERT_EQUAL_STRING("bus: addr 7 errors: timeout +0 crc +4 bad +2 (error burst: two "
                             "modules on one DIP address?)",
                             line);
}

static void test_summary_then_one_line_per_present_module(void)
{
    sched.present[3] = true;
    sched.present[12] = true;
    sched.addr_stats[3].ok = 1234u;
    sched.addr_stats[12].ok = 99u;
    sched.addr_stats[12].timeouts = 1u;
    sched.addr_stats[12].crc_errors = 0u;
    mon.logged[12] = sched.addr_stats[12]; /* already reported */
    sched.addr_stats[3].max_reply_start_us = 412u;
    uart.framing_errors = 2u;
    uart.rx_bytes = 37u;
    uart.echo_bytes = 1188u;
    for (unsigned i = 0; i < 75u; i++) {
        event(POLL_EVT_SWEEP_DONE, 0u, 13021u);
    }

    TEST_ASSERT_TRUE(next(SUMMARY_US));
    TEST_ASSERT_EQUAL_STRING("bus: sweeps/s 75, last sweep 13021 us, present [3,12], uart ovr 0 "
                             "fe 2 brk 0 ring 0 rx 37 echo 1188",
                             line);
    TEST_ASSERT_TRUE(next(SUMMARY_US));
    TEST_ASSERT_EQUAL_STRING("bus: addr 3 ok 1234 timeout 0 crc 0 bad 0, reply start max 412 us",
                             line);
    TEST_ASSERT_TRUE(next(SUMMARY_US));
    TEST_ASSERT_EQUAL_STRING("bus: addr 12 ok 99 timeout 1 crc 0 bad 0, reply start max 0 us",
                             line);
    TEST_ASSERT_FALSE(next(SUMMARY_US));

    /* Once per period. */
    TEST_ASSERT_FALSE(next(2u * SUMMARY_US - 1u));
    TEST_ASSERT_TRUE(next(2u * SUMMARY_US));
    TEST_ASSERT_EQUAL_STRING("bus: sweeps/s 0, last sweep 13021 us, present [3,12], uart ovr 0 "
                             "fe 2 brk 0 ring 0 rx 37 echo 1188",
                             line);
}

static void test_summary_with_nothing_present(void)
{
    TEST_ASSERT_TRUE(next(SUMMARY_US));
    TEST_ASSERT_EQUAL_STRING(
        "bus: sweeps/s 0, last sweep 0 us, present [], uart ovr 0 fe 0 brk 0 ring 0 rx 0 echo 0",
        line);
    TEST_ASSERT_FALSE(next(SUMMARY_US));
}

static void test_presence_lines_come_before_the_summary(void)
{
    event(POLL_EVT_PRESENT, 1u, 0u);
    TEST_ASSERT_TRUE(next(SUMMARY_US));
    TEST_ASSERT_EQUAL_STRING("bus: module 1 present", line);
}

static void test_summary_recovers_after_a_long_stall(void)
{
    TEST_ASSERT_TRUE(next(10u * SUMMARY_US)); /* e.g. USB or a breakpoint stalled the loop */
    TEST_ASSERT_FALSE(next(10u * SUMMARY_US + 1u));
    TEST_ASSERT_FALSE(next(11u * SUMMARY_US - 1u)); /* no burst of catch-up summaries */
    TEST_ASSERT_TRUE(next(11u * SUMMARY_US));
}

int main(void)
{
    UNITY_BEGIN();
    RUN_TEST(test_nothing_to_say_before_the_first_summary);
    RUN_TEST(test_presence_changes_are_reported_at_once);
    RUN_TEST(test_presence_queue_overflow_is_counted);
    RUN_TEST(test_error_lines_are_rate_limited_per_address);
    RUN_TEST(test_a_single_crc_error_gives_no_hint);
    RUN_TEST(test_an_error_burst_hints_at_duplicate_addresses);
    RUN_TEST(test_timeouts_alone_give_no_hint);
    RUN_TEST(test_a_duplicate_address_is_hinted_within_two_error_periods);
    RUN_TEST(test_summary_then_one_line_per_present_module);
    RUN_TEST(test_summary_with_nothing_present);
    RUN_TEST(test_presence_lines_come_before_the_summary);
    RUN_TEST(test_summary_recovers_after_a_long_stall);
    return UNITY_END();
}
