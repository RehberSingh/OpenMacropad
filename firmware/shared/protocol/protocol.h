/* Wire protocol constants and types (plan §8). The only place wire formats exist.
 * Strict, portable C11: shared by the STM32 slave, the Pico hub and the host tests. */
#ifndef PROTOCOL_H
#define PROTOCOL_H

#include <stdint.h>

#define PROTOCOL_VERSION 1u

/* Commands (hub -> module). All commands are >= PROTO_CMD_MIN, so a response's
 * second byte (n_reports <= 32) can never look like a request (§8.1). */
#define PROTO_CMD_MIN   0x80u
#define PROTO_CMD_POLL  0xA0u /* request changed controls */
#define PROTO_CMD_IDENT 0xA1u /* reserved (backlog) */

#define PROTO_MAX_CONTROL_IDS 16u /* control IDs 0-15 per module */
#define PROTO_MAX_REPORTS     32u /* at most two report types per ID */

#define PROTO_ADDR_BROADCAST 0u /* reserved, unused */
#define PROTO_ADDR_MIN       1u
#define PROTO_ADDR_MAX       16u

#define PROTO_BAUD          115200u /* bits/s, 8N1 */
#define PROTO_BITS_PER_BYTE 10u     /* start + 8 data + stop */
/* One byte on the wire: 10 / 115200 s = 86.8 us, rounded up. */
#define PROTO_BYTE_TIME_US 87u

/* Frame layout (§8.2, §8.3). The CRC is CRC-16/CCITT-FALSE, sent big-endian. */
#define PROTO_CRC_LEN             2u
#define PROTO_REQUEST_LEN         4u /* [addr][cmd][crc_hi][crc_lo] */
#define PROTO_RESPONSE_HEADER_LEN 2u /* [addr][n_reports] */
#define PROTO_REPORT_LEN          3u /* [control_id][control_type][value] */
#define PROTO_RESPONSE_LEN(n)  (PROTO_RESPONSE_HEADER_LEN + (n) * PROTO_REPORT_LEN + PROTO_CRC_LEN)
#define PROTO_RESPONSE_MAX_LEN PROTO_RESPONSE_LEN(PROTO_MAX_REPORTS) /* 100 bytes */

/* Control types (§8.4). Codes 0x06-0xFF are reserved: the hub ignores them. */
#define PROTO_TYPE_NONE     0x00u /* invalid on the wire; "unused cell" in config tables */
#define PROTO_TYPE_KEY      0x01u /* value 0 released / 1 pressed */
#define PROTO_TYPE_POT      0x02u /* value 0-127 absolute */
#define PROTO_TYPE_FADER    0x03u /* value 0-127 absolute */
#define PROTO_TYPE_ENC      0x04u /* value signed 8-bit detent delta, -127..+127 */
#define PROTO_TYPE_ENC_PUSH 0x05u /* value 0 released / 1 pressed */
#define PROTO_TYPE_LAST     PROTO_TYPE_ENC_PUSH

#define PROTO_VALUE_MAX     127u /* absolute values and the encoder delta magnitude */
#define PROTO_ENC_DELTA_MAX 127

typedef struct {
    uint8_t control_id;
    uint8_t control_type;
    uint8_t value;
} ProtoReport;

/* Signed encoder delta <-> wire byte (two's complement), without relying on
 * implementation-defined conversions. Callers clamp to +-127 before encoding. */
static inline uint8_t Proto_EncDeltaToByte(int delta)
{
    return (uint8_t)(delta >= 0 ? delta : 256 + delta);
}

static inline int Proto_EncByteToDelta(uint8_t value)
{
    return value < 128u ? (int)value : (int)value - 256;
}

#endif /* PROTOCOL_H */
