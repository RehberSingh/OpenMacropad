#include "request_parser.h"

#include <stddef.h>

#include "crc16.h"

static void drop_oldest(ReqParser *parser)
{
    for (uint8_t i = 1; i < parser->len; i++) {
        parser->buf[i - 1u] = parser->buf[i];
        parser->after_idle[i - 1u] = parser->after_idle[i];
    }
    parser->len--;
    parser->stats->slide_drops++;
}

static bool crc_ok(const uint8_t buf[PROTO_REQUEST_LEN])
{
    const uint16_t crc = Crc16_Compute(buf, 2u);
    return buf[2] == (uint8_t)(crc >> 8) && buf[3] == (uint8_t)(crc & 0xFFu);
}

/* Slides the buffer until it holds a valid prefix, or a whole request. */
static void scan(ReqParser *parser, uint32_t now_us)
{
    for (;;) {
        if (parser->len >= 1u && parser->timing.idle_before_us != 0u && !parser->after_idle[0]) {
            drop_oldest(parser); /* a request never starts mid-stream */
            continue;
        }
        if (parser->len >= 1u &&
            (parser->buf[0] < PROTO_ADDR_MIN || parser->buf[0] > PROTO_ADDR_MAX)) {
            drop_oldest(parser);
            continue;
        }
        if (parser->len >= 2u && parser->buf[1] < PROTO_CMD_MIN) {
            drop_oldest(parser);
            continue;
        }
        if (parser->len == PROTO_REQUEST_LEN) {
            if (!crc_ok(parser->buf)) {
                parser->stats->crc_rejects++;
                drop_oldest(parser);
                continue;
            }
            parser->candidate.addr = parser->buf[0];
            parser->candidate.cmd = parser->buf[1];
            parser->candidate.end_us = now_us;
            parser->have_candidate = true;
            parser->candidate_quiet = false;
            parser->len = 0;
        }
        return;
    }
}

void ReqParser_Init(ReqParser *parser, const ReqParserTiming *timing, ReqParserStats *stats)
{
    parser->timing = *timing;
    parser->own_stats = (ReqParserStats){0};
    parser->stats = stats != NULL ? stats : &parser->own_stats;
    parser->len = 0;
    parser->have_last = false;
    parser->last_us = 0;
    parser->have_candidate = false;
    parser->candidate_quiet = false;
}

void ReqParser_Feed(ReqParser *parser, uint8_t byte, uint32_t now_us)
{
    if (parser->have_candidate && !parser->candidate_quiet) {
        if ((uint32_t)(now_us - parser->candidate.end_us) < parser->timing.quiet_us) {
            /* Someone kept talking: the "request" was inside another frame. */
            parser->have_candidate = false;
            parser->stats->quiet_rejects++;
        } else {
            parser->candidate_quiet = true;
        }
    }

    /* After a reset or a discard the bus is treated as idle. */
    const uint32_t gap_us = (uint32_t)(now_us - parser->last_us);
    const bool after_idle = !parser->have_last || gap_us >= parser->timing.idle_before_us;

    if (parser->len > 0u && parser->have_last && gap_us >= parser->timing.resync_idle_us) {
        parser->len = 0;
        parser->stats->resyncs++;
    }
    parser->have_last = true;
    parser->last_us = now_us;

    parser->after_idle[parser->len] = after_idle;
    parser->buf[parser->len++] = byte;
    scan(parser, now_us);
}

bool ReqParser_Poll(ReqParser *parser, uint32_t now_us, ReqParserRequest *out)
{
    if (!parser->have_candidate) {
        return false;
    }
    if (!parser->candidate_quiet &&
        (uint32_t)(now_us - parser->candidate.end_us) < parser->timing.quiet_us) {
        return false;
    }
    *out = parser->candidate;
    parser->have_candidate = false;
    return true;
}

void ReqParser_DiscardAll(ReqParser *parser)
{
    parser->len = 0;
    parser->have_last = false;
    parser->have_candidate = false;
}
