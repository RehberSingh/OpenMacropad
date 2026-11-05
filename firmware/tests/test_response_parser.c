/* Hub response parser (plan §8.3, §12.1). */
#include <stddef.h>
#include <stdint.h>

#include "fake_traffic.h"
#include "frame.h"
#include "response_parser.h"
#include "test_rng.h"
#include "unity.h"

static RespParser parser;

void setUp(void)
{
}

void tearDown(void)
{
}

static RespStatus feed_all(const uint8_t *bytes, size_t n)
{
    RespStatus status = RESP_NEED_MORE;
    for (size_t i = 0; i < n; i++) {
        status = RespParser_Feed(&parser, bytes[i]);
    }
    return status;
}

static void test_valid_frames(void)
{
    const ProtoReport in[] = {{0u, PROTO_TYPE_KEY, 1u}, {12u, PROTO_TYPE_ENC, 0xFEu}};
    uint8_t frame[PROTO_RESPONSE_MAX_LEN];
    size_t len;
    Frame_EncodeResponse(6u, in, 2u, frame, sizeof(frame), &len);

    RespParser_Begin(&parser, 6u);
    TEST_ASSERT_EQUAL_size_t(0u, RespParser_ExpectedLength(&parser));
    for (size_t i = 0; i + 1u < len; i++) {
        TEST_ASSERT_EQUAL(RESP_NEED_MORE, RespParser_Feed(&parser, frame[i]));
        if (i >= 1u) {
            TEST_ASSERT_EQUAL_size_t(len, RespParser_ExpectedLength(&parser));
        }
    }
    TEST_ASSERT_EQUAL(RESP_COMPLETE, RespParser_Feed(&parser, frame[len - 1u]));

    ProtoReport out[PROTO_MAX_REPORTS];
    size_t n;
    TEST_ASSERT_TRUE(RespParser_Reports(&parser, out, &n));
    TEST_ASSERT_EQUAL_size_t(2u, n);
    TEST_ASSERT_EQUAL_UINT8(12u, out[1].control_id);
    TEST_ASSERT_EQUAL_HEX8(0xFEu, out[1].value);
}

static void test_idle_reply(void)
{
    uint8_t frame[PROTO_RESPONSE_MAX_LEN];
    size_t len;
    Frame_EncodeResponse(16u, NULL, 0u, frame, sizeof(frame), &len);
    RespParser_Begin(&parser, 16u);
    TEST_ASSERT_EQUAL(RESP_COMPLETE, feed_all(frame, len));
    TEST_ASSERT_EQUAL_size_t(4u, RespParser_ExpectedLength(&parser));
}

static void test_truncated_frame_stays_incomplete(void)
{
    const ProtoReport in[] = {{3u, PROTO_TYPE_POT, 64u}};
    uint8_t frame[PROTO_RESPONSE_MAX_LEN];
    size_t len;
    Frame_EncodeResponse(2u, in, 1u, frame, sizeof(frame), &len);
    for (size_t cut = 0; cut < len; cut++) {
        RespParser_Begin(&parser, 2u);
        TEST_ASSERT_EQUAL(RESP_NEED_MORE, feed_all(frame, cut));
        TEST_ASSERT_EQUAL_size_t(cut, RespParser_Received(&parser));
    }
    ProtoReport out[PROTO_MAX_REPORTS];
    size_t n;
    TEST_ASSERT_FALSE(RespParser_Reports(&parser, out, &n));
}

static void test_count_out_of_range(void)
{
    const uint8_t bytes[] = {4u, PROTO_MAX_REPORTS + 1u, 0u, 0u};
    RespParser_Begin(&parser, 4u);
    TEST_ASSERT_EQUAL(RESP_ERR_COUNT, feed_all(bytes, sizeof(bytes)));
    TEST_ASSERT_EQUAL_size_t(0u, RespParser_ExpectedLength(&parser));
}

static void test_address_mismatch(void)
{
    uint8_t frame[PROTO_RESPONSE_MAX_LEN];
    size_t len;
    Frame_EncodeResponse(5u, NULL, 0u, frame, sizeof(frame), &len);
    RespParser_Begin(&parser, 6u);
    TEST_ASSERT_EQUAL(RESP_ERR_ADDR, RespParser_Feed(&parser, frame[0]));
    /* Errors are final. */
    TEST_ASSERT_EQUAL(RESP_ERR_ADDR, feed_all(&frame[1], len - 1u));
}

static void test_crc_failure(void)
{
    const ProtoReport in[] = {{1u, PROTO_TYPE_KEY, 1u}};
    uint8_t frame[PROTO_RESPONSE_MAX_LEN];
    size_t len;
    Frame_EncodeResponse(1u, in, 1u, frame, sizeof(frame), &len);
    frame[len - 1u] ^= 0x01u;
    RespParser_Begin(&parser, 1u);
    TEST_ASSERT_EQUAL(RESP_ERR_CRC, feed_all(frame, len));
}

static void test_fuzz_random_bytes_never_complete_wrongly(void)
{
    TestRng rng;
    TestRng_Seed(&rng, 0x5EED0003u);
    for (unsigned run = 0; run < 100000u; run++) {
        const uint8_t addr = (uint8_t)(TestRng_Below(&rng, PROTO_ADDR_MAX) + 1u);
        RespParser_Begin(&parser, addr);
        /* Feed more bytes than any frame; the parser must never overrun. */
        RespStatus status = RESP_NEED_MORE;
        for (unsigned i = 0; i < 2u * PROTO_RESPONSE_MAX_LEN; i++) {
            /* Start with the right address half the time to get past byte 1. */
            const uint8_t byte =
                (i == 0u && TestRng_Below(&rng, 2u) != 0u) ? addr : TestRng_Byte(&rng);
            status = RespParser_Feed(&parser, byte);
            TEST_ASSERT_TRUE(RespParser_Received(&parser) <= PROTO_RESPONSE_MAX_LEN);
        }
        if (status == RESP_COMPLETE) {
            /* Only possible for a frame whose CRC really matches. */
            ProtoReport out[PROTO_MAX_REPORTS];
            size_t n;
            TEST_ASSERT_TRUE(RespParser_Reports(&parser, out, &n));
        }
    }
}

static void test_fuzz_every_single_bit_error_is_caught(void)
{
    TestRng rng;
    TestRng_Seed(&rng, 0x5EED0004u);
    uint8_t frame[PROTO_RESPONSE_MAX_LEN];
    for (unsigned run = 0; run < 2000u; run++) {
        const size_t len = FakeTraffic_Reply(&rng, frame);
        const uint8_t addr = frame[0];
        for (size_t bit = 0; bit < len * 8u; bit++) {
            frame[bit / 8u] ^= (uint8_t)(1u << (bit % 8u));
            RespParser_Begin(&parser, addr);
            const RespStatus status = feed_all(frame, len);
            TEST_ASSERT_NOT_EQUAL(RESP_COMPLETE, status);
            frame[bit / 8u] ^= (uint8_t)(1u << (bit % 8u));
        }
        RespParser_Begin(&parser, addr);
        TEST_ASSERT_EQUAL(RESP_COMPLETE, feed_all(frame, len));
    }
}

int main(void)
{
    UNITY_BEGIN();
    RUN_TEST(test_valid_frames);
    RUN_TEST(test_idle_reply);
    RUN_TEST(test_truncated_frame_stays_incomplete);
    RUN_TEST(test_count_out_of_range);
    RUN_TEST(test_address_mismatch);
    RUN_TEST(test_crc_failure);
    RUN_TEST(test_fuzz_random_bytes_never_complete_wrongly);
    RUN_TEST(test_fuzz_every_single_bit_error_is_caught);
    return UNITY_END();
}
