/* SlaveLink and the diag struct (plan §9.2, §9.10, §12.1). */
#include <stddef.h>
#include <stdint.h>
#include <string.h>

#include "diag.h"
#include "frame.h"
#include "link_config.h"
#include "slave_link.h"
#include "unity.h"

#define MY_ADDR 5u

/* Fake report source: hands out a preset list, in any order. */
static ProtoReport fake_reports[PROTO_MAX_REPORTS + 4u];
static size_t fake_count;
static unsigned fill_calls;
static unsigned ack_calls;

static size_t fake_fill(void *ctx, ProtoReport *reports, size_t max_reports)
{
    (void)ctx;
    fill_calls++;
    const size_t n = fake_count < max_reports ? fake_count : max_reports;
    memcpy(reports, fake_reports, n * sizeof(ProtoReport));
    return fake_count; /* may over-report on purpose; SlaveLink must clamp */
}

static void fake_ack(void *ctx)
{
    (void)ctx;
    ack_calls++;
}

static SlaveLink link;
static Diag diag;
static uint32_t now_us;
static uint8_t frame[PROTO_RESPONSE_MAX_LEN];
static size_t frame_len;

void setUp(void)
{
    const ReqParserTiming timing = {T_RESYNC_IDLE_US, T_QUIET_US, T_IDLE_BEFORE_REQUEST_US};
    Diag_Init(&diag);
    SlaveLink_Init(&link, MY_ADDR, &timing, (SlaveLinkReportSource){fake_fill, NULL, fake_ack},
                   &diag);
    fake_count = 0;
    fill_calls = 0;
    ack_calls = 0;
    now_us = 10000u;
}

void tearDown(void)
{
}

static void send_request(uint8_t addr, uint8_t cmd)
{
    uint8_t req[PROTO_REQUEST_LEN];
    TEST_ASSERT_EQUAL(FRAME_OK, Frame_EncodeRequest(addr, cmd, req));
    for (size_t i = 0; i < sizeof(req); i++) {
        if (i > 0) {
            now_us += PROTO_BYTE_TIME_US;
        }
        SlaveLink_OnByte(&link, req[i], now_us);
    }
}

static SlaveLinkAction poll_at(uint32_t t)
{
    now_us = t;
    return SlaveLink_Poll(&link, now_us, frame, sizeof(frame), &frame_len);
}

static void test_poll_for_my_address_gets_a_reply(void)
{
    fake_reports[0] = (ProtoReport){7u, PROTO_TYPE_KEY, 1u};
    fake_reports[1] = (ProtoReport){2u, PROTO_TYPE_POT, 99u}; /* unsorted on purpose */
    fake_count = 2;

    send_request(MY_ADDR, PROTO_CMD_POLL);
    const uint32_t end = now_us;
    TEST_ASSERT_EQUAL(SLAVE_LINK_IDLE, poll_at(end + T_QUIET_US - 1u)); /* still in the window */
    TEST_ASSERT_EQUAL(SLAVE_LINK_REPLY, poll_at(end + T_QUIET_US));
    TEST_ASSERT_EQUAL_UINT32(end, SlaveLink_RequestEndUs(&link));

    uint8_t addr;
    ProtoReport out[PROTO_MAX_REPORTS];
    size_t n;
    TEST_ASSERT_EQUAL(FRAME_OK, Frame_DecodeResponse(frame, frame_len, &addr, out, &n));
    TEST_ASSERT_EQUAL_UINT8(MY_ADDR, addr);
    TEST_ASSERT_EQUAL_size_t(2u, n);
    TEST_ASSERT_EQUAL_UINT8(2u, out[0].control_id); /* sorted into wire order */
    TEST_ASSERT_EQUAL_UINT8(7u, out[1].control_id);

    TEST_ASSERT_EQUAL(SLAVE_LINK_IDLE, poll_at(now_us + 5000u)); /* one reply per request */
}

static void test_idle_module_replies_with_zero_reports(void)
{
    send_request(MY_ADDR, PROTO_CMD_POLL);
    TEST_ASSERT_EQUAL(SLAVE_LINK_REPLY, poll_at(now_us + T_QUIET_US));
    TEST_ASSERT_EQUAL_size_t(4u, frame_len);
    TEST_ASSERT_EQUAL_HEX8(0u, frame[1]);
}

static void test_wrong_address_gets_silence(void)
{
    send_request(MY_ADDR + 1u, PROTO_CMD_POLL);
    TEST_ASSERT_EQUAL(SLAVE_LINK_IDLE, poll_at(now_us + 5000u));
    TEST_ASSERT_EQUAL_UINT(0u, fill_calls);
    TEST_ASSERT_EQUAL_UINT32(1u, diag.requests_for_others);
}

static void test_unknown_command_gets_silence(void)
{
    send_request(MY_ADDR, PROTO_CMD_IDENT); /* reserved, not implemented */
    TEST_ASSERT_EQUAL(SLAVE_LINK_IDLE, poll_at(now_us + 5000u));
    send_request(MY_ADDR, 0xFFu);
    TEST_ASSERT_EQUAL(SLAVE_LINK_IDLE, poll_at(now_us + 5000u));
    TEST_ASSERT_EQUAL_UINT(0u, fill_calls);
    TEST_ASSERT_EQUAL_UINT32(2u, diag.unknown_commands);
}

static void test_quiet_window_violation_gets_silence(void)
{
    send_request(MY_ADDR, PROTO_CMD_POLL);
    SlaveLink_OnByte(&link, 0x00u, now_us + T_QUIET_US / 2u);
    TEST_ASSERT_EQUAL(SLAVE_LINK_IDLE, poll_at(now_us + 5000u));
    TEST_ASSERT_EQUAL_UINT32(1u, diag.parser.quiet_rejects);
}

static void test_bad_report_list_still_answers_with_zero_reports(void)
{
    fake_reports[0] = (ProtoReport){3u, PROTO_TYPE_KEY, 1u};
    fake_reports[1] = (ProtoReport){3u, PROTO_TYPE_KEY, 0u}; /* duplicate (id, type) */
    fake_count = 2;
    send_request(MY_ADDR, PROTO_CMD_POLL);
    TEST_ASSERT_EQUAL(SLAVE_LINK_REPLY, poll_at(now_us + T_QUIET_US));
    TEST_ASSERT_EQUAL_size_t(4u, frame_len);
    TEST_ASSERT_EQUAL_UINT32(1u, diag.reply_encode_errors);
}

static void test_report_count_is_clamped_to_max_reports(void)
{
    for (size_t i = 0; i < PROTO_MAX_REPORTS + 4u; i++) {
        fake_reports[i] =
            (ProtoReport){(uint8_t)(i / 2u), i % 2u ? PROTO_TYPE_ENC_PUSH : PROTO_TYPE_ENC, 1u};
    }
    fake_count = PROTO_MAX_REPORTS + 4u;
    send_request(MY_ADDR, PROTO_CMD_POLL);
    TEST_ASSERT_EQUAL(SLAVE_LINK_REPLY, poll_at(now_us + T_QUIET_US));
    TEST_ASSERT_EQUAL_size_t(PROTO_RESPONSE_MAX_LEN, frame_len);
}

static void test_reply_sent_hook_updates_diag_and_flushes_echo(void)
{
    send_request(MY_ADDR, PROTO_CMD_POLL);
    const uint32_t end = now_us;
    TEST_ASSERT_EQUAL(SLAVE_LINK_REPLY, poll_at(end + T_QUIET_US));

    /* Echo of our own reply arrives while we transmit... */
    for (size_t i = 0; i < frame_len; i++) {
        SlaveLink_OnByte(&link, frame[i], end + 260u + (uint32_t)i * PROTO_BYTE_TIME_US);
    }
    SlaveLink_ReplySent(&link, end + 260u);
    TEST_ASSERT_EQUAL_UINT32(1u, diag.replies_sent);
    TEST_ASSERT_EQUAL_UINT32(260u, diag.max_reply_latency_us);

    /* ...and is discarded, so nothing comes out of it. */
    TEST_ASSERT_EQUAL(SLAVE_LINK_IDLE, poll_at(now_us + 5000u));

    /* The latency counter keeps the maximum. */
    send_request(MY_ADDR, PROTO_CMD_POLL);
    TEST_ASSERT_EQUAL(SLAVE_LINK_REPLY, poll_at(now_us + T_QUIET_US));
    SlaveLink_ReplySent(&link, SlaveLink_RequestEndUs(&link) + 210u);
    TEST_ASSERT_EQUAL_UINT32(260u, diag.max_reply_latency_us);
    TEST_ASSERT_EQUAL_UINT32(2u, diag.replies_sent);
}

static void test_reports_are_committed_only_after_the_reply_is_sent(void)
{
    fake_reports[0] = (ProtoReport){3u, PROTO_TYPE_KEY, 1u};
    fake_count = 1;

    /* Built but never sent (e.g. the TX timed out): nothing is committed. */
    send_request(MY_ADDR, PROTO_CMD_POLL);
    TEST_ASSERT_EQUAL(SLAVE_LINK_REPLY, poll_at(now_us + T_QUIET_US));
    TEST_ASSERT_EQUAL_UINT(0u, ack_calls);

    /* Built and sent: committed once. */
    now_us += 5000u; /* the hub's next poll, after its timeout and guard */
    send_request(MY_ADDR, PROTO_CMD_POLL);
    TEST_ASSERT_EQUAL(SLAVE_LINK_REPLY, poll_at(now_us + T_QUIET_US));
    SlaveLink_ReplySent(&link, now_us);
    TEST_ASSERT_EQUAL_UINT(1u, ack_calls);
    SlaveLink_ReplySent(&link, now_us); /* a second hook call commits nothing more */
    TEST_ASSERT_EQUAL_UINT(1u, ack_calls);
}

static void test_fallback_reply_commits_nothing(void)
{
    fake_reports[0] = (ProtoReport){3u, PROTO_TYPE_KEY, 1u};
    fake_reports[1] = (ProtoReport){3u, PROTO_TYPE_KEY, 0u}; /* duplicate: encoding fails */
    fake_count = 2;
    send_request(MY_ADDR, PROTO_CMD_POLL);
    TEST_ASSERT_EQUAL(SLAVE_LINK_REPLY, poll_at(now_us + T_QUIET_US));
    SlaveLink_ReplySent(&link, now_us);
    TEST_ASSERT_EQUAL_UINT(0u, ack_calls); /* the n = 0 reply did not carry the reports */
}

static void test_request_waiting_until_it_is_answered(void)
{
    TEST_ASSERT_FALSE(SlaveLink_RequestWaiting(&link));
    send_request(MY_ADDR + 1u, PROTO_CMD_POLL); /* any address defers slow work */
    TEST_ASSERT_TRUE(SlaveLink_RequestWaiting(&link));
    TEST_ASSERT_EQUAL(SLAVE_LINK_IDLE, poll_at(now_us + T_QUIET_US));
    TEST_ASSERT_FALSE(SlaveLink_RequestWaiting(&link));
}

static void test_diag_counts_rx_bytes_and_wraps(void)
{
    send_request(MY_ADDR + 2u, PROTO_CMD_POLL);
    TEST_ASSERT_EQUAL_UINT32(PROTO_REQUEST_LEN, diag.rx_bytes);

    uint32_t counter = UINT32_MAX;
    Diag_Count(&counter);
    TEST_ASSERT_EQUAL_UINT32(0u, counter);

    uint32_t max = 5u;
    Diag_Max(&max, 3u);
    TEST_ASSERT_EQUAL_UINT32(5u, max);
    Diag_Max(&max, 9u);
    TEST_ASSERT_EQUAL_UINT32(9u, max);
}

int main(void)
{
    UNITY_BEGIN();
    RUN_TEST(test_poll_for_my_address_gets_a_reply);
    RUN_TEST(test_idle_module_replies_with_zero_reports);
    RUN_TEST(test_wrong_address_gets_silence);
    RUN_TEST(test_unknown_command_gets_silence);
    RUN_TEST(test_quiet_window_violation_gets_silence);
    RUN_TEST(test_bad_report_list_still_answers_with_zero_reports);
    RUN_TEST(test_report_count_is_clamped_to_max_reports);
    RUN_TEST(test_reply_sent_hook_updates_diag_and_flushes_echo);
    RUN_TEST(test_reports_are_committed_only_after_the_reply_is_sent);
    RUN_TEST(test_fallback_reply_commits_nothing);
    RUN_TEST(test_request_waiting_until_it_is_answered);
    RUN_TEST(test_diag_counts_rx_bytes_and_wraps);
    return UNITY_END();
}
