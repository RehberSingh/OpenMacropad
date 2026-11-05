#include "frame.h"

#include "crc16.h"

static bool addr_is_valid(uint8_t addr)
{
    return addr >= PROTO_ADDR_MIN && addr <= PROTO_ADDR_MAX;
}

static void put_crc(uint8_t *frame, size_t body_len)
{
    const uint16_t crc = Crc16_Compute(frame, body_len);
    frame[body_len] = (uint8_t)(crc >> 8);
    frame[body_len + 1u] = (uint8_t)(crc & 0xFFu);
}

static bool crc_matches(const uint8_t *frame, size_t body_len)
{
    const uint16_t crc = Crc16_Compute(frame, body_len);
    return frame[body_len] == (uint8_t)(crc >> 8) && frame[body_len + 1u] == (uint8_t)(crc & 0xFFu);
}

/* Wire-order key: id in the high byte, type in the low byte. */
static unsigned order_key(const ProtoReport *report)
{
    return ((unsigned)report->control_id << 8) | report->control_type;
}

FrameStatus Frame_EncodeRequest(uint8_t addr, uint8_t cmd, uint8_t out[PROTO_REQUEST_LEN])
{
    if (!addr_is_valid(addr)) {
        return FRAME_ERR_ADDR;
    }
    if (cmd < PROTO_CMD_MIN) {
        return FRAME_ERR_COMMAND;
    }
    out[0] = addr;
    out[1] = cmd;
    put_crc(out, 2u);
    return FRAME_OK;
}

FrameStatus Frame_DecodeRequest(const uint8_t in[PROTO_REQUEST_LEN], uint8_t *addr, uint8_t *cmd)
{
    if (!addr_is_valid(in[0])) {
        return FRAME_ERR_ADDR;
    }
    if (in[1] < PROTO_CMD_MIN) {
        return FRAME_ERR_COMMAND;
    }
    if (!crc_matches(in, 2u)) {
        return FRAME_ERR_CRC;
    }
    *addr = in[0];
    *cmd = in[1];
    return FRAME_OK;
}

bool Frame_ReportIsValid(const ProtoReport *report)
{
    if (report->control_id >= PROTO_MAX_CONTROL_IDS) {
        return false;
    }
    switch (report->control_type) {
        case PROTO_TYPE_KEY:
        case PROTO_TYPE_ENC_PUSH:
            return report->value <= 1u;
        case PROTO_TYPE_POT:
        case PROTO_TYPE_FADER:
            return report->value <= PROTO_VALUE_MAX;
        case PROTO_TYPE_ENC:
            /* -128 (0x80) is never sent (§8.4); a zero delta is not a change. */
            return report->value != 0x80u && report->value != 0u;
        default:
            return false;
    }
}

void Frame_SortReports(ProtoReport *reports, size_t n)
{
    /* Insertion sort: n <= 32 and the input is usually already ordered. */
    for (size_t i = 1; i < n; i++) {
        const ProtoReport item = reports[i];
        size_t j = i;
        while (j > 0 && order_key(&reports[j - 1u]) > order_key(&item)) {
            reports[j] = reports[j - 1u];
            j--;
        }
        reports[j] = item;
    }
}

FrameStatus Frame_EncodeResponse(uint8_t addr, const ProtoReport *reports, size_t n, uint8_t *out,
                                 size_t out_size, size_t *out_len)
{
    if (!addr_is_valid(addr)) {
        return FRAME_ERR_ADDR;
    }
    if (n > PROTO_MAX_REPORTS) {
        return FRAME_ERR_TOO_MANY;
    }
    for (size_t i = 0; i < n; i++) {
        if (!Frame_ReportIsValid(&reports[i])) {
            return FRAME_ERR_REPORT;
        }
        if (i > 0 && order_key(&reports[i - 1u]) >= order_key(&reports[i])) {
            return FRAME_ERR_ORDER;
        }
    }
    const size_t len = PROTO_RESPONSE_LEN(n);
    if (out_size < len) {
        return FRAME_ERR_BUFFER;
    }

    out[0] = addr;
    out[1] = (uint8_t)n;
    size_t pos = PROTO_RESPONSE_HEADER_LEN;
    for (size_t i = 0; i < n; i++) {
        out[pos++] = reports[i].control_id;
        out[pos++] = reports[i].control_type;
        out[pos++] = reports[i].value;
    }
    put_crc(out, pos);
    *out_len = len;
    return FRAME_OK;
}

FrameStatus Frame_DecodeResponse(const uint8_t *in, size_t len, uint8_t *addr, ProtoReport *reports,
                                 size_t *n)
{
    if (len < PROTO_RESPONSE_LEN(0u)) {
        return FRAME_ERR_LENGTH;
    }
    if (!addr_is_valid(in[0])) {
        return FRAME_ERR_ADDR;
    }
    const size_t count = in[1];
    if (count > PROTO_MAX_REPORTS) {
        return FRAME_ERR_TOO_MANY;
    }
    if (len != PROTO_RESPONSE_LEN(count)) {
        return FRAME_ERR_LENGTH;
    }
    if (!crc_matches(in, len - PROTO_CRC_LEN)) {
        return FRAME_ERR_CRC;
    }

    size_t pos = PROTO_RESPONSE_HEADER_LEN;
    for (size_t i = 0; i < count; i++) {
        reports[i].control_id = in[pos++];
        reports[i].control_type = in[pos++];
        reports[i].value = in[pos++];
    }
    *addr = in[0];
    *n = count;
    return FRAME_OK;
}
