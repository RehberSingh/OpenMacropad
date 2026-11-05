/* Frame codec (plan §8.2-§8.4). Frames are built and parsed byte by byte; no
 * struct is ever copied onto the wire, so there are no packing or endianness
 * assumptions (plan §6). */
#ifndef FRAME_H
#define FRAME_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "protocol.h"

typedef enum {
    FRAME_OK = 0,
    FRAME_ERR_ADDR,     /* address outside 1-16 */
    FRAME_ERR_COMMAND,  /* command below PROTO_CMD_MIN */
    FRAME_ERR_TOO_MANY, /* more than PROTO_MAX_REPORTS reports */
    FRAME_ERR_ORDER,    /* reports not strictly ascending by (id, type), or a duplicate */
    FRAME_ERR_REPORT,   /* id >= 16, invalid type, or value out of range for the type */
    FRAME_ERR_BUFFER,   /* output buffer too small */
    FRAME_ERR_LENGTH,   /* input length does not match the frame */
    FRAME_ERR_CRC       /* CRC mismatch */
} FrameStatus;

/* Writes the 4-byte request [addr][cmd][crc_hi][crc_lo]. */
FrameStatus Frame_EncodeRequest(uint8_t addr, uint8_t cmd, uint8_t out[PROTO_REQUEST_LEN]);

/* Checks a 4-byte request: address 1-16, command >= 0x80, CRC. */
FrameStatus Frame_DecodeRequest(const uint8_t in[PROTO_REQUEST_LEN], uint8_t *addr, uint8_t *cmd);

/* Sorts reports into wire order: control_id ascending, then control_type (§8.4). */
void Frame_SortReports(ProtoReport *reports, size_t n);

/* Builds a response. The reports must already be in wire order (see
 * Frame_SortReports), at most one per (id, type), each valid for its type.
 * On success *out_len = PROTO_RESPONSE_LEN(n). */
FrameStatus Frame_EncodeResponse(uint8_t addr, const ProtoReport *reports, size_t n, uint8_t *out,
                                 size_t out_size, size_t *out_len);

/* Parses a complete response. Unknown control types and values are passed
 * through: the hub ignores them later rather than dropping the whole frame.
 * reports must hold PROTO_MAX_REPORTS entries. */
FrameStatus Frame_DecodeResponse(const uint8_t *in, size_t len, uint8_t *addr, ProtoReport *reports,
                                 size_t *n);

/* True if the value is legal for the type on the wire (what the slave may send). */
bool Frame_ReportIsValid(const ProtoReport *report);

#endif /* FRAME_H */
