/* Incremental response parser for the hub (plan §8.3, §10.3). Fed one byte at
 * a time during a transaction. Errors are final: once a frame is bad, further
 * bytes are ignored until the next RespParser_Begin. */
#ifndef RESPONSE_PARSER_H
#define RESPONSE_PARSER_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "protocol.h"

typedef enum {
    RESP_NEED_MORE = 0,
    RESP_COMPLETE,  /* valid frame from the expected address */
    RESP_ERR_ADDR,  /* first byte is not the polled address */
    RESP_ERR_COUNT, /* n_reports > PROTO_MAX_REPORTS */
    RESP_ERR_CRC    /* full length received, CRC mismatch */
} RespStatus;

typedef struct {
    uint8_t expected_addr;
    uint8_t buf[PROTO_RESPONSE_MAX_LEN];
    size_t len;
    size_t expected_len; /* 0 until n_reports has arrived */
    RespStatus status;
} RespParser;

/* Starts a new transaction expecting a reply from addr. */
void RespParser_Begin(RespParser *parser, uint8_t addr);

/* Feeds one byte; returns the status after it. */
RespStatus RespParser_Feed(RespParser *parser, uint8_t byte);

/* Total frame length in bytes once n_reports is known, else 0. */
size_t RespParser_ExpectedLength(const RespParser *parser);

/* Bytes received so far in this transaction. */
size_t RespParser_Received(const RespParser *parser);

/* After RESP_COMPLETE: copies the reports (PROTO_MAX_REPORTS slots) and count. */
bool RespParser_Reports(const RespParser *parser, ProtoReport *reports, size_t *n);

#endif /* RESPONSE_PARSER_H */
