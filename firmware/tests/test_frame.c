/* Frame codec (plan §8.2-§8.4, §12.1). */
#include <stddef.h>
#include <stdint.h>
#include <string.h>

#include "crc16.h"
#include "frame.h"
#include "test_rng.h"
#include "unity.h"

void setUp(void)
{
}

void tearDown(void)
{
}

/* n distinct, valid reports in wire order: ids 0..15, two types per id. */
static void make_reports(ProtoReport *reports, size_t n, TestRng *rng)
{
    for (size_t i = 0; i < n; i++) {
        reports[i].control_id = (uint8_t)(i / 2u);
        if (i % 2u == 0u) {
            reports[i].control_type = PROTO_TYPE_ENC;
            const int magnitude = (int)TestRng_Below(rng, 127u) + 1;
            reports[i].value =
                Proto_EncDeltaToByte(TestRng_Below(rng, 2u) != 0u ? magnitude : -magnitude);
        } else {
            reports[i].control_type = PROTO_TYPE_ENC_PUSH;
            reports[i].value = (uint8_t)TestRng_Below(rng, 2u);
        }
    }
}

static void test_request_layout_and_big_endian_crc(void)
{
    uint8_t frame[PROTO_REQUEST_LEN];
    TEST_ASSERT_EQUAL(FRAME_OK, Frame_EncodeRequest(5u, PROTO_CMD_POLL, frame));
    const uint8_t body[] = {5u, PROTO_CMD_POLL};
    const uint16_t crc = Crc16_Compute(body, 2u);
    TEST_ASSERT_EQUAL_HEX8(5u, frame[0]);
    TEST_ASSERT_EQUAL_HEX8(PROTO_CMD_POLL, frame[1]);
    TEST_ASSERT_EQUAL_HEX8(crc >> 8, frame[2]);
    TEST_ASSERT_EQUAL_HEX8(crc & 0xFFu, frame[3]);

    uint8_t addr = 0, cmd = 0;
    TEST_ASSERT_EQUAL(FRAME_OK, Frame_DecodeRequest(frame, &addr, &cmd));
    TEST_ASSERT_EQUAL_UINT8(5u, addr);
    TEST_ASSERT_EQUAL_HEX8(PROTO_CMD_POLL, cmd);
}

static void test_request_rejections(void)
{
    uint8_t frame[PROTO_REQUEST_LEN];
    TEST_ASSERT_EQUAL(FRAME_ERR_ADDR, Frame_EncodeRequest(0u, PROTO_CMD_POLL, frame));
    TEST_ASSERT_EQUAL(FRAME_ERR_ADDR, Frame_EncodeRequest(17u, PROTO_CMD_POLL, frame));
    TEST_ASSERT_EQUAL(FRAME_ERR_COMMAND, Frame_EncodeRequest(1u, 0x7Fu, frame));

    uint8_t addr, cmd;
    TEST_ASSERT_EQUAL(FRAME_OK, Frame_EncodeRequest(16u, PROTO_CMD_POLL, frame));
    frame[3] ^= 0x01u;
    TEST_ASSERT_EQUAL(FRAME_ERR_CRC, Frame_DecodeRequest(frame, &addr, &cmd));
    const uint8_t low_cmd[] = {3u, 0x20u, 0u, 0u};
    TEST_ASSERT_EQUAL(FRAME_ERR_COMMAND, Frame_DecodeRequest(low_cmd, &addr, &cmd));
}

static void test_response_round_trip_for_every_n(void)
{
    TestRng rng;
    TestRng_Seed(&rng, 2u);
    ProtoReport in[PROTO_MAX_REPORTS];
    ProtoReport out[PROTO_MAX_REPORTS];
    uint8_t frame[PROTO_RESPONSE_MAX_LEN];

    for (size_t n = 0; n <= PROTO_MAX_REPORTS; n++) {
        make_reports(in, n, &rng);
        size_t len = 0;
        TEST_ASSERT_EQUAL(FRAME_OK, Frame_EncodeResponse(9u, in, n, frame, sizeof(frame), &len));
        TEST_ASSERT_EQUAL_size_t(4u + 3u * n, len);

        /* CRC sits in the last two bytes, big-endian. */
        const uint16_t crc = Crc16_Compute(frame, len - 2u);
        TEST_ASSERT_EQUAL_HEX8(crc >> 8, frame[len - 2u]);
        TEST_ASSERT_EQUAL_HEX8(crc & 0xFFu, frame[len - 1u]);

        uint8_t addr = 0;
        size_t count = 99;
        TEST_ASSERT_EQUAL(FRAME_OK, Frame_DecodeResponse(frame, len, &addr, out, &count));
        TEST_ASSERT_EQUAL_UINT8(9u, addr);
        TEST_ASSERT_EQUAL_size_t(n, count);
        for (size_t i = 0; i < n; i++) {
            TEST_ASSERT_EQUAL_UINT8(in[i].control_id, out[i].control_id);
            TEST_ASSERT_EQUAL_UINT8(in[i].control_type, out[i].control_type);
            TEST_ASSERT_EQUAL_UINT8(in[i].value, out[i].value);
        }
    }
}

static void test_idle_response_is_four_bytes(void)
{
    uint8_t frame[PROTO_RESPONSE_MAX_LEN];
    size_t len = 0;
    TEST_ASSERT_EQUAL(FRAME_OK, Frame_EncodeResponse(1u, NULL, 0u, frame, sizeof(frame), &len));
    TEST_ASSERT_EQUAL_size_t(4u, len);
    TEST_ASSERT_EQUAL_HEX8(1u, frame[0]);
    TEST_ASSERT_EQUAL_HEX8(0u, frame[1]);
}

static void test_encoder_rejects_more_than_32_reports(void)
{
    ProtoReport reports[PROTO_MAX_REPORTS + 1u];
    memset(reports, 0, sizeof(reports));
    uint8_t frame[PROTO_RESPONSE_MAX_LEN + 3u];
    size_t len;
    TEST_ASSERT_EQUAL(FRAME_ERR_TOO_MANY, Frame_EncodeResponse(1u, reports, PROTO_MAX_REPORTS + 1u,
                                                               frame, sizeof(frame), &len));
}

static void test_encoder_enforces_order_and_uniqueness(void)
{
    uint8_t frame[PROTO_RESPONSE_MAX_LEN];
    size_t len;
    const ProtoReport unordered[] = {{3u, PROTO_TYPE_KEY, 1u}, {2u, PROTO_TYPE_KEY, 1u}};
    TEST_ASSERT_EQUAL(FRAME_ERR_ORDER,
                      Frame_EncodeResponse(1u, unordered, 2u, frame, sizeof(frame), &len));
    const ProtoReport type_order[] = {{4u, PROTO_TYPE_ENC_PUSH, 1u}, {4u, PROTO_TYPE_ENC, 3u}};
    TEST_ASSERT_EQUAL(FRAME_ERR_ORDER,
                      Frame_EncodeResponse(1u, type_order, 2u, frame, sizeof(frame), &len));
    const ProtoReport duplicate[] = {{4u, PROTO_TYPE_KEY, 1u}, {4u, PROTO_TYPE_KEY, 0u}};
    TEST_ASSERT_EQUAL(FRAME_ERR_ORDER,
                      Frame_EncodeResponse(1u, duplicate, 2u, frame, sizeof(frame), &len));
    const ProtoReport ok[] = {{4u, PROTO_TYPE_ENC, 3u}, {4u, PROTO_TYPE_ENC_PUSH, 1u}};
    TEST_ASSERT_EQUAL(FRAME_OK, Frame_EncodeResponse(1u, ok, 2u, frame, sizeof(frame), &len));
}

static void test_sort_produces_wire_order(void)
{
    ProtoReport reports[] = {{12u, PROTO_TYPE_ENC_PUSH, 1u},
                             {0u, PROTO_TYPE_KEY, 1u},
                             {12u, PROTO_TYPE_ENC, 5u},
                             {8u, PROTO_TYPE_POT, 77u}};
    Frame_SortReports(reports, 4u);
    TEST_ASSERT_EQUAL_UINT8(0u, reports[0].control_id);
    TEST_ASSERT_EQUAL_UINT8(8u, reports[1].control_id);
    TEST_ASSERT_EQUAL_UINT8(PROTO_TYPE_ENC, reports[2].control_type);
    TEST_ASSERT_EQUAL_UINT8(PROTO_TYPE_ENC_PUSH, reports[3].control_type);

    uint8_t frame[PROTO_RESPONSE_MAX_LEN];
    size_t len;
    TEST_ASSERT_EQUAL(FRAME_OK, Frame_EncodeResponse(2u, reports, 4u, frame, sizeof(frame), &len));
}

static void test_encoder_rejects_invalid_reports(void)
{
    uint8_t frame[PROTO_RESPONSE_MAX_LEN];
    size_t len;
    const ProtoReport bad[] = {
        {16u, PROTO_TYPE_KEY, 1u},     /* id out of range */
        {0u, PROTO_TYPE_NONE, 0u},     /* type 0 is never sent */
        {0u, 0x06u, 0u},               /* reserved type */
        {0u, PROTO_TYPE_KEY, 2u},      /* key is 0/1 */
        {0u, PROTO_TYPE_ENC_PUSH, 2u}, /* push is 0/1 */
        {0u, PROTO_TYPE_POT, 128u},    /* 7-bit */
        {0u, PROTO_TYPE_FADER, 200u},  /* 7-bit */
        {0u, PROTO_TYPE_ENC, 0x80u},   /* -128 never sent */
        {0u, PROTO_TYPE_ENC, 0u},      /* zero delta is not a change */
    };
    for (size_t i = 0; i < sizeof(bad) / sizeof(bad[0]); i++) {
        TEST_ASSERT_EQUAL(FRAME_ERR_REPORT,
                          Frame_EncodeResponse(1u, &bad[i], 1u, frame, sizeof(frame), &len));
    }
    TEST_ASSERT_EQUAL(FRAME_ERR_ADDR,
                      Frame_EncodeResponse(0u, NULL, 0u, frame, sizeof(frame), &len));
    TEST_ASSERT_EQUAL(FRAME_ERR_BUFFER, Frame_EncodeResponse(1u, NULL, 0u, frame, 3u, &len));
}

static void test_decoder_rejections(void)
{
    uint8_t frame[PROTO_RESPONSE_MAX_LEN];
    size_t len;
    const ProtoReport one[] = {{1u, PROTO_TYPE_KEY, 1u}};
    TEST_ASSERT_EQUAL(FRAME_OK, Frame_EncodeResponse(3u, one, 1u, frame, sizeof(frame), &len));

    ProtoReport out[PROTO_MAX_REPORTS];
    uint8_t addr;
    size_t n;
    TEST_ASSERT_EQUAL(FRAME_ERR_LENGTH, Frame_DecodeResponse(frame, len - 1u, &addr, out, &n));
    TEST_ASSERT_EQUAL(FRAME_ERR_LENGTH, Frame_DecodeResponse(frame, 3u, &addr, out, &n));

    frame[4] ^= 0x40u;
    TEST_ASSERT_EQUAL(FRAME_ERR_CRC, Frame_DecodeResponse(frame, len, &addr, out, &n));
    frame[4] ^= 0x40u;

    uint8_t too_many[] = {3u, 33u, 0u, 0u};
    TEST_ASSERT_EQUAL(FRAME_ERR_TOO_MANY, Frame_DecodeResponse(too_many, 4u, &addr, out, &n));
    uint8_t bad_addr[] = {0u, 0u, 0u, 0u};
    TEST_ASSERT_EQUAL(FRAME_ERR_ADDR, Frame_DecodeResponse(bad_addr, 4u, &addr, out, &n));
}

static void test_decoder_passes_unknown_types_through(void)
{
    /* The hub ignores reserved types later; it must not drop the frame. */
    uint8_t frame[7] = {7u, 1u, 2u, 0x42u, 9u, 0u, 0u};
    const uint16_t crc = Crc16_Compute(frame, 5u);
    frame[5] = (uint8_t)(crc >> 8);
    frame[6] = (uint8_t)(crc & 0xFFu);
    ProtoReport out[PROTO_MAX_REPORTS];
    uint8_t addr;
    size_t n;
    TEST_ASSERT_EQUAL(FRAME_OK, Frame_DecodeResponse(frame, 7u, &addr, out, &n));
    TEST_ASSERT_EQUAL_HEX8(0x42u, out[0].control_type);
}

static void test_encoder_delta_byte_conversion(void)
{
    TEST_ASSERT_EQUAL_HEX8(0x01u, Proto_EncDeltaToByte(1));
    TEST_ASSERT_EQUAL_HEX8(0x7Fu, Proto_EncDeltaToByte(127));
    TEST_ASSERT_EQUAL_HEX8(0xFFu, Proto_EncDeltaToByte(-1));
    TEST_ASSERT_EQUAL_HEX8(0x81u, Proto_EncDeltaToByte(-127));
    for (int d = -127; d <= 127; d++) {
        TEST_ASSERT_EQUAL_INT(d, Proto_EncByteToDelta(Proto_EncDeltaToByte(d)));
    }
}

int main(void)
{
    UNITY_BEGIN();
    RUN_TEST(test_request_layout_and_big_endian_crc);
    RUN_TEST(test_request_rejections);
    RUN_TEST(test_response_round_trip_for_every_n);
    RUN_TEST(test_idle_response_is_four_bytes);
    RUN_TEST(test_encoder_rejects_more_than_32_reports);
    RUN_TEST(test_encoder_enforces_order_and_uniqueness);
    RUN_TEST(test_sort_produces_wire_order);
    RUN_TEST(test_encoder_rejects_invalid_reports);
    RUN_TEST(test_decoder_rejections);
    RUN_TEST(test_decoder_passes_unknown_types_through);
    RUN_TEST(test_encoder_delta_byte_conversion);
    return UNITY_END();
}
