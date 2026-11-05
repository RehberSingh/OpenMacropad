/* Slave request parser (plan §8.7, §12.1). */
#include <stddef.h>
#include <stdint.h>

#include "fake_traffic.h"
#include "frame.h"
#include "request_parser.h"
#include "test_rng.h"
#include "unity.h"

#define RESYNC_US 3000u
#define QUIET_US  200u
#define GUARD_US  1000u
/* The addressed module answers after its own quiet window, so other listeners
 * see the reply start a little later than QUIET_US. */
#define REPLY_START_US 250u

static ReqParser parser;
static ReqParserStats stats;
static uint32_t now_us;
static unsigned accepted;
static ReqParserRequest last;

void setUp(void)
{
    const ReqParserTiming timing = {RESYNC_US, QUIET_US};
    stats = (ReqParserStats){0};
    ReqParser_Init(&parser, &timing, &stats);
    now_us = 1000u;
    accepted = 0;
}

void tearDown(void)
{
}

static void poll(void)
{
    ReqParserRequest req;
    if (ReqParser_Poll(&parser, now_us, &req)) {
        accepted++;
        last = req;
    }
}

/* Bytes back to back at the wire rate, polling after each one. */
static void send_bytes(const uint8_t *bytes, size_t n)
{
    for (size_t i = 0; i < n; i++) {
        if (i > 0) {
            now_us += PROTO_BYTE_TIME_US;
        }
        ReqParser_Feed(&parser, bytes[i], now_us);
        poll();
    }
}

static void wait_us(uint32_t us)
{
    /* Poll in small steps, as the superloop would. */
    for (uint32_t t = 0; t < us; t += 50u) {
        now_us += 50u;
        poll();
    }
}

static void send_request(uint8_t addr, uint8_t cmd)
{
    uint8_t frame[PROTO_REQUEST_LEN];
    TEST_ASSERT_EQUAL(FRAME_OK, Frame_EncodeRequest(addr, cmd, frame));
    send_bytes(frame, sizeof(frame));
}

static void test_valid_request_is_accepted_after_the_quiet_window(void)
{
    send_request(3u, PROTO_CMD_POLL);
    const uint32_t end = now_us;
    TEST_ASSERT_EQUAL_UINT(0u, accepted);

    now_us = end + QUIET_US - 1u;
    poll();
    TEST_ASSERT_EQUAL_UINT(0u, accepted);

    now_us = end + QUIET_US;
    poll();
    TEST_ASSERT_EQUAL_UINT(1u, accepted);
    TEST_ASSERT_EQUAL_UINT8(3u, last.addr);
    TEST_ASSERT_EQUAL_HEX8(PROTO_CMD_POLL, last.cmd);
    TEST_ASSERT_EQUAL_UINT32(end, last.end_us);

    wait_us(5000u);
    TEST_ASSERT_EQUAL_UINT(1u, accepted); /* reported once */
}

static void test_any_address_and_command_is_reported(void)
{
    /* Address/command filtering is SlaveLink's job. */
    send_request(16u, PROTO_CMD_IDENT);
    wait_us(QUIET_US);
    TEST_ASSERT_EQUAL_UINT(1u, accepted);
    TEST_ASSERT_EQUAL_UINT8(16u, last.addr);
    TEST_ASSERT_EQUAL_HEX8(PROTO_CMD_IDENT, last.cmd);
}

static void test_bad_crc_is_rejected(void)
{
    uint8_t frame[PROTO_REQUEST_LEN];
    Frame_EncodeRequest(3u, PROTO_CMD_POLL, frame);
    frame[3] ^= 0x10u;
    send_bytes(frame, sizeof(frame));
    wait_us(5000u);
    TEST_ASSERT_EQUAL_UINT(0u, accepted);
    TEST_ASSERT_TRUE(stats.crc_rejects >= 1u);
}

static void test_slide_by_one_recovers_after_garbage(void)
{
    uint8_t stream[3 + PROTO_REQUEST_LEN] = {0x05u, 0xA0u, 0x13u};
    Frame_EncodeRequest(7u, PROTO_CMD_POLL, &stream[3]);
    send_bytes(stream, sizeof(stream));
    wait_us(QUIET_US);
    TEST_ASSERT_EQUAL_UINT(1u, accepted);
    TEST_ASSERT_EQUAL_UINT8(7u, last.addr);
    TEST_ASSERT_TRUE(stats.slide_drops >= 3u);
}

static void test_idle_gap_resyncs_a_partial_frame(void)
{
    uint8_t frame[PROTO_REQUEST_LEN];
    Frame_EncodeRequest(4u, PROTO_CMD_POLL, frame);

    /* First three bytes, a 3 ms gap, then the last byte: without the resync
     * these would form a valid request. */
    send_bytes(frame, 3u);
    now_us += RESYNC_US;
    send_bytes(&frame[3], 1u);
    wait_us(5000u);
    TEST_ASSERT_EQUAL_UINT(0u, accepted);
    TEST_ASSERT_EQUAL_UINT32(1u, stats.resyncs);

    /* A gap just under the limit keeps the partial frame. */
    send_bytes(frame, 3u);
    now_us += RESYNC_US - 1u;
    send_bytes(&frame[3], 1u);
    wait_us(QUIET_US);
    TEST_ASSERT_EQUAL_UINT(1u, accepted);
}

static void test_quiet_window_rejects_a_match_inside_other_traffic(void)
{
    send_request(9u, PROTO_CMD_POLL);
    now_us += QUIET_US - 1u; /* the next byte comes too soon */
    const uint8_t more = 0x00u;
    send_bytes(&more, 1u);
    wait_us(5000u);
    TEST_ASSERT_EQUAL_UINT(0u, accepted);
    TEST_ASSERT_EQUAL_UINT32(1u, stats.quiet_rejects);
}

static void test_late_poll_still_reports_a_quiet_request(void)
{
    /* The window passed, but the superloop only polls after the next byte. */
    send_request(2u, PROTO_CMD_POLL);
    now_us += QUIET_US + 10u;
    ReqParser_Feed(&parser, 0x00u, now_us);
    poll();
    TEST_ASSERT_EQUAL_UINT(1u, accepted);
    TEST_ASSERT_EQUAL_UINT32(0u, stats.quiet_rejects);
}

static void test_discard_all_drops_partial_and_pending(void)
{
    uint8_t frame[PROTO_REQUEST_LEN];
    Frame_EncodeRequest(1u, PROTO_CMD_POLL, frame);

    send_bytes(frame, 2u);
    ReqParser_DiscardAll(&parser);
    send_bytes(&frame[2], 2u);
    wait_us(5000u);
    TEST_ASSERT_EQUAL_UINT(0u, accepted);

    send_bytes(frame, sizeof(frame));
    ReqParser_DiscardAll(&parser);
    wait_us(5000u);
    TEST_ASSERT_EQUAL_UINT(0u, accepted);
}

static void test_responses_are_never_accepted(void)
{
    /* Every response shape: n = 0 (whose header [addr][0] looks most like a
     * request) and full frames. */
    uint8_t frame[PROTO_RESPONSE_MAX_LEN];
    size_t len;
    for (uint8_t addr = PROTO_ADDR_MIN; addr <= PROTO_ADDR_MAX; addr++) {
        TEST_ASSERT_EQUAL(FRAME_OK,
                          Frame_EncodeResponse(addr, NULL, 0u, frame, sizeof(frame), &len));
        send_bytes(frame, len);
        wait_us(GUARD_US);
    }
    TEST_ASSERT_EQUAL_UINT(0u, accepted);
}

static void test_fuzz_no_false_accepts_in_a_million_reply_bytes(void)
{
    TestRng rng;
    TestRng_Seed(&rng, 0x5EED0001u);
    uint8_t frame[PROTO_RESPONSE_MAX_LEN];
    size_t total = 0;
    while (total < 1000000u) {
        const size_t len = FakeTraffic_Reply(&rng, frame);
        send_bytes(frame, len);
        total += len;
        /* Guard gap with jitter, as between real transactions. */
        now_us += GUARD_US + TestRng_Below(&rng, 500u);
        poll();
    }
    TEST_ASSERT_EQUAL_UINT(0u, accepted);
}

static void test_fuzz_real_requests_survive_mixed_traffic(void)
{
    TestRng rng;
    TestRng_Seed(&rng, 0x5EED0002u);
    uint8_t frame[PROTO_RESPONSE_MAX_LEN];
    size_t total = 0;
    unsigned requests = 0;
    while (total < 1000000u) {
        const uint8_t addr = (uint8_t)(TestRng_Below(&rng, PROTO_ADDR_MAX) + PROTO_ADDR_MIN);
        send_request(addr, PROTO_CMD_POLL);
        const uint32_t request_end = now_us;
        requests++;
        total += PROTO_REQUEST_LEN;

        if (TestRng_Below(&rng, 8u) == 0u) {
            now_us += 2000u; /* absent module: timeout, no reply */
            poll();
        } else {
            now_us += REPLY_START_US - PROTO_BYTE_TIME_US;
            poll();
            const size_t len = FakeTraffic_Reply(&rng, frame);
            now_us += PROTO_BYTE_TIME_US;
            send_bytes(frame, len);
            total += len;
        }
        TEST_ASSERT_EQUAL_UINT(requests, accepted);
        TEST_ASSERT_EQUAL_UINT8(addr, last.addr);
        TEST_ASSERT_EQUAL_UINT32(request_end, last.end_us);

        now_us += GUARD_US;
        poll();
    }
    TEST_ASSERT_EQUAL_UINT(requests, accepted);
}

int main(void)
{
    UNITY_BEGIN();
    RUN_TEST(test_valid_request_is_accepted_after_the_quiet_window);
    RUN_TEST(test_any_address_and_command_is_reported);
    RUN_TEST(test_bad_crc_is_rejected);
    RUN_TEST(test_slide_by_one_recovers_after_garbage);
    RUN_TEST(test_idle_gap_resyncs_a_partial_frame);
    RUN_TEST(test_quiet_window_rejects_a_match_inside_other_traffic);
    RUN_TEST(test_late_poll_still_reports_a_quiet_request);
    RUN_TEST(test_discard_all_drops_partial_and_pending);
    RUN_TEST(test_responses_are_never_accepted);
    RUN_TEST(test_fuzz_no_false_accepts_in_a_million_reply_bytes);
    RUN_TEST(test_fuzz_real_requests_survive_mixed_traffic);
    return UNITY_END();
}
