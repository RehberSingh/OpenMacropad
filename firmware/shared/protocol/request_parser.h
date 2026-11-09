/* Streaming request parser for the slave (plan §8.7). Every node hears every
 * byte on the bus, including other modules' replies, so a request only counts
 * after these layers:
 *   - address 1-16 and command >= 0x80 (a response header never parses as a request)
 *   - CRC
 *   - slide-by-one: on a mismatch, drop the oldest byte and keep scanning
 *   - idle resync: a gap >= resync_idle_us discards a partial buffer
 *   - quiet-before-request: a request's first byte must follow an idle gap of
 *     at least idle_before_us (0 disables). Bytes inside a frame are back to
 *     back, so a match found inside or at the tail of another frame is refused.
 *   - quiet-after-request: no byte may arrive within quiet_us of the request's
 *     last byte. Evaluated by ReqParser_Poll, so the parser never blocks.
 * Address and command filtering are the caller's job (SlaveLink). Echo
 * suppression is a driver job; the parser only offers ReqParser_DiscardAll.
 * Timestamps are free-running microseconds; wrap-around is handled. */
#ifndef REQUEST_PARSER_H
#define REQUEST_PARSER_H

#include <stdbool.h>
#include <stdint.h>

#include "protocol.h"

typedef struct {
    uint32_t resync_idle_us; /* T_RESYNC_IDLE */
    uint32_t quiet_us;       /* quiet window after a request's last byte */
    uint32_t idle_before_us; /* idle gap required before a request's first byte; 0 = off */
} ReqParserTiming;

/* Counters only go up and wrap. Logic never reads them (ADR 0007 §3). */
typedef struct {
    uint32_t crc_rejects;   /* 4-byte candidates with a bad CRC */
    uint32_t slide_drops;   /* bytes dropped by slide-by-one */
    uint32_t resyncs;       /* partial frames discarded by an idle gap */
    uint32_t quiet_rejects; /* valid frames rejected because the bus did not go quiet */
} ReqParserStats;

typedef struct {
    uint8_t addr;
    uint8_t cmd;
    uint32_t end_us; /* timestamp of the request's last byte */
} ReqParserRequest;

typedef struct {
    ReqParserTiming timing;
    ReqParserStats *stats;
    ReqParserStats own_stats;
    uint8_t buf[PROTO_REQUEST_LEN];
    bool after_idle[PROTO_REQUEST_LEN]; /* buf[i] followed an idle gap */
    uint8_t len;
    bool have_last;
    uint32_t last_us;
    bool have_candidate;
    bool candidate_quiet; /* the quiet window already passed */
    ReqParserRequest candidate;
} ReqParser;

/* stats may be NULL; the parser then counts into its own copy. */
void ReqParser_Init(ReqParser *parser, const ReqParserTiming *timing, ReqParserStats *stats);

/* One received byte and its arrival time. */
void ReqParser_Feed(ReqParser *parser, uint8_t byte, uint32_t now_us);

/* Returns true once per request whose quiet window has passed by now_us. */
bool ReqParser_Poll(ReqParser *parser, uint32_t now_us, ReqParserRequest *out);

/* A valid request (any address) is waiting for its quiet window. The slave
 * defers slow work such as the matrix scan while this holds, so the work can
 * never delay a reply. */
static inline bool ReqParser_HasRequest(const ReqParser *parser)
{
    return parser->have_candidate;
}

/* Forgets the partial buffer and any pending request (echo flush after TX). */
void ReqParser_DiscardAll(ReqParser *parser);

#endif /* REQUEST_PARSER_H */
