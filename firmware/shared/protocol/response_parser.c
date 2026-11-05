#include "response_parser.h"

#include "frame.h"

void RespParser_Begin(RespParser *parser, uint8_t addr)
{
    parser->expected_addr = addr;
    parser->len = 0;
    parser->expected_len = 0;
    parser->status = RESP_NEED_MORE;
}

RespStatus RespParser_Feed(RespParser *parser, uint8_t byte)
{
    if (parser->status != RESP_NEED_MORE) {
        return parser->status;
    }

    parser->buf[parser->len++] = byte;

    if (parser->len == 1u && byte != parser->expected_addr) {
        parser->status = RESP_ERR_ADDR;
    } else if (parser->len == 2u) {
        if (byte > PROTO_MAX_REPORTS) {
            parser->status = RESP_ERR_COUNT;
        } else {
            parser->expected_len = PROTO_RESPONSE_LEN((size_t)byte);
        }
    } else if (parser->expected_len != 0u && parser->len == parser->expected_len) {
        ProtoReport scratch[PROTO_MAX_REPORTS];
        uint8_t addr;
        size_t n;
        parser->status =
            Frame_DecodeResponse(parser->buf, parser->len, &addr, scratch, &n) == FRAME_OK
                ? RESP_COMPLETE
                : RESP_ERR_CRC;
    }
    return parser->status;
}

size_t RespParser_ExpectedLength(const RespParser *parser)
{
    return parser->expected_len;
}

size_t RespParser_Received(const RespParser *parser)
{
    return parser->len;
}

bool RespParser_Reports(const RespParser *parser, ProtoReport *reports, size_t *n)
{
    if (parser->status != RESP_COMPLETE) {
        return false;
    }
    uint8_t addr;
    return Frame_DecodeResponse(parser->buf, parser->len, &addr, reports, n) == FRAME_OK;
}
