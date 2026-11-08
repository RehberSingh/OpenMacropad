/* Slave link state machine (plan §9.2). Feeds received bytes to the request
 * parser and decides when to reply. It replies only to CMD_POLL for its own
 * address; unknown commands and other addresses get silence (§8.7).
 *
 * Driver flow:
 *   RX interrupt -> ring buffer -> SlaveLink_OnByte(byte, t_us)
 *   superloop    -> SlaveLink_Poll(now_us, frame, ...) == SLAVE_LINK_REPLY ?
 *                   send frame (blocking), wait for TC, flush RX,
 *                   SlaveLink_ReplySent(first_byte_us) */
#ifndef SLAVE_LINK_H
#define SLAVE_LINK_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "diag.h"
#include "protocol.h"
#include "request_parser.h"

/* Supplies the changed controls for a reply, reading RAM only. Writes at most
 * max_reports reports in any order and returns the count. The controls
 * dispatcher (Phase 4) implements it; tests fake it. */
typedef size_t (*SlaveLinkFillFn)(void *ctx, ProtoReport *reports, size_t max_reports);

/* The reply built by the last fill was sent: commit it (sticky presses,
 * reported values, consumed detents). Never called for a reply that was not
 * sent, or that fell back to n = 0. May be NULL. */
typedef void (*SlaveLinkAckFn)(void *ctx);

typedef struct {
    SlaveLinkFillFn fill;
    void *ctx;
    SlaveLinkAckFn ack;
} SlaveLinkReportSource;

typedef enum {
    SLAVE_LINK_IDLE = 0, /* nothing to send */
    SLAVE_LINK_REPLY     /* frame holds a reply: send it now */
} SlaveLinkAction;

typedef struct {
    ReqParser parser;
    uint8_t my_addr;
    SlaveLinkReportSource source;
    Diag *diag;
    uint32_t request_end_us; /* last byte of the request being answered */
    bool ack_due;            /* the frame being sent carries the source's reports */
} SlaveLink;

void SlaveLink_Init(SlaveLink *link, uint8_t my_addr, const ReqParserTiming *timing,
                    SlaveLinkReportSource source, Diag *diag);

void SlaveLink_OnByte(SlaveLink *link, uint8_t byte, uint32_t now_us);

/* Checks for a request whose quiet window has passed. On SLAVE_LINK_REPLY the
 * encoded reply is in frame (frame_size >= PROTO_RESPONSE_MAX_LEN). */
SlaveLinkAction SlaveLink_Poll(SlaveLink *link, uint32_t now_us, uint8_t *frame, size_t frame_size,
                               size_t *frame_len);

/* The reply went out and its echo was flushed: commits the reports through
 * the source's ack. first_byte_us is when the first reply byte started; it
 * feeds the reply-latency counter. Not called when sending failed. */
void SlaveLink_ReplySent(SlaveLink *link, uint32_t first_byte_us);

/* A request is waiting for its quiet window: the superloop should not start
 * slow work now (plan §9.11, reply start <= 300 us). */
static inline bool SlaveLink_RequestWaiting(const SlaveLink *link)
{
    return ReqParser_HasRequest(&link->parser);
}

/* When the request being answered ended, for latency measurement by the driver. */
uint32_t SlaveLink_RequestEndUs(const SlaveLink *link);

#endif /* SLAVE_LINK_H */
