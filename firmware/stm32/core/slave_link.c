#include "slave_link.h"

#include "frame.h"

void SlaveLink_Init(SlaveLink *link, uint8_t my_addr, const ReqParserTiming *timing,
                    SlaveLinkReportSource source, Diag *diag)
{
    ReqParser_Init(&link->parser, timing, &diag->parser);
    link->my_addr = my_addr;
    link->source = source;
    link->diag = diag;
    link->request_end_us = 0;
    link->ack_due = false;
}

void SlaveLink_OnByte(SlaveLink *link, uint8_t byte, uint32_t now_us)
{
    Diag_Count(&link->diag->rx_bytes);
    ReqParser_Feed(&link->parser, byte, now_us);
}

SlaveLinkAction SlaveLink_Poll(SlaveLink *link, uint32_t now_us, uint8_t *frame, size_t frame_size,
                               size_t *frame_len)
{
    ReqParserRequest request;
    if (!ReqParser_Poll(&link->parser, now_us, &request)) {
        return SLAVE_LINK_IDLE;
    }
    if (request.addr != link->my_addr) {
        Diag_Count(&link->diag->requests_for_others);
        return SLAVE_LINK_IDLE;
    }
    if (request.cmd != PROTO_CMD_POLL) {
        Diag_Count(&link->diag->unknown_commands);
        return SLAVE_LINK_IDLE;
    }

    link->ack_due = false;
    ProtoReport reports[PROTO_MAX_REPORTS];
    size_t n = link->source.fill(link->source.ctx, reports, PROTO_MAX_REPORTS);
    if (n > PROTO_MAX_REPORTS) {
        n = PROTO_MAX_REPORTS;
    }
    Frame_SortReports(reports, n);
    if (Frame_EncodeResponse(link->my_addr, reports, n, frame, frame_size, frame_len) != FRAME_OK) {
        /* Never stay silent on a bad report list: answer "nothing changed" so the
         * hub keeps the module present, and count it. */
        Diag_Count(&link->diag->reply_encode_errors);
        if (Frame_EncodeResponse(link->my_addr, NULL, 0u, frame, frame_size, frame_len) !=
            FRAME_OK) {
            return SLAVE_LINK_IDLE;
        }
    } else {
        link->ack_due = true;
    }
    link->request_end_us = request.end_us;
    return SLAVE_LINK_REPLY;
}

void SlaveLink_ReplySent(SlaveLink *link, uint32_t first_byte_us)
{
    Diag_Count(&link->diag->replies_sent);
    if (link->ack_due && link->source.ack != NULL) {
        link->source.ack(link->source.ctx);
    }
    link->ack_due = false;
    Diag_Max(&link->diag->max_reply_latency_us, (uint32_t)(first_byte_us - link->request_end_us));
    /* Our own echo (partial or garbage with the auto-direction breakout) is never parsed. */
    ReqParser_DiscardAll(&link->parser);
}

uint32_t SlaveLink_RequestEndUs(const SlaveLink *link)
{
    return link->request_end_us;
}
