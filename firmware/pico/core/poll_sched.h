/* Hub poll scheduler and presence tracker (plan §10.3). Pure logic: the caller
 * supplies every timestamp (microseconds, wrap-safe) and moves the bytes.
 *
 * One transaction: SEND -> WAIT_FIRST_BYTE -> WAIT_FRAME -> GUARD.
 * One sweep: every present address once (ascending), then probes_per_sweep
 * absent addresses in round-robin order. miss_limit consecutive misses mark a
 * module absent; one valid reply marks it present. The scheduler never logs;
 * it emits events for the CDC log and the MIDI translator.
 *
 * Superloop use:
 *   PollSched_Tick(now)                          timeouts and guard expiry
 *   if PollSched_NextRequest(now, frame):        send frame, wait for TX done,
 *       ...                                      flush the echo, then
 *       PollSched_SendDone(now)
 *   for each received byte: PollSched_OnByte(byte, t)
 *   while PollSched_PopEvent(&event): handle it */
#ifndef POLL_SCHED_H
#define POLL_SCHED_H

#include <stdbool.h>
#include <stdint.h>

#include "protocol.h"
#include "response_parser.h"

typedef struct {
    uint32_t first_byte_timeout_us; /* T_FIRST_BYTE_TIMEOUT: SendDone -> first reply byte */
    uint32_t frame_margin_us;       /* added to (frame length x byte time) for T_FRAME_TIMEOUT */
    uint32_t byte_time_us;          /* one byte on the wire */
    uint32_t guard_us;              /* T_GUARD: quiet time after every transaction */
    uint8_t miss_limit;             /* PRESENCE_MISS_LIMIT */
    uint8_t probes_per_sweep;       /* absent addresses probed per sweep */
} PollSchedConfig;

typedef enum {
    POLL_EVT_REPLY = 0, /* valid reply with n >= 1 reports */
    POLL_EVT_PRESENT,   /* address became present */
    POLL_EVT_ABSENT,    /* address dropped after miss_limit misses */
    POLL_EVT_TIMEOUT,   /* present address missed a reply; value = bytes received */
    POLL_EVT_CRC_ERROR, /* full frame with a bad CRC (two modules on one address?) */
    POLL_EVT_BAD_FRAME, /* wrong address echo or n_reports out of range */
    POLL_EVT_SWEEP_DONE /* value = sweep duration in us */
} PollEventType;

typedef struct {
    uint8_t type; /* PollEventType */
    uint8_t addr; /* 0 for POLL_EVT_SWEEP_DONE */
    uint32_t value;
    uint8_t n_reports;
    ProtoReport reports[PROTO_MAX_REPORTS];
} PollEvent;

#define POLL_EVENT_QUEUE_LEN 8u

typedef struct {
    uint32_t transactions;
    uint32_t replies;
    uint32_t timeouts;
    uint32_t crc_errors;
    uint32_t bad_frames;
    uint32_t stray_bytes;    /* bytes outside a reply window */
    uint32_t events_dropped; /* event queue full */
} PollSchedStats;

/* Per-address counters for the CDC log. Timeouts count only while the address
 * is present (an unanswered probe is normal). */
typedef struct {
    uint32_t ok; /* valid replies, n = 0 included */
    uint32_t timeouts;
    uint32_t crc_errors;
    uint32_t bad_frames;
    /* Longest SendDone -> first byte of a valid reply, in us: the module's reply
     * start plus one byte time plus our RX latency. T_FIRST_BYTE_TIMEOUT must
     * stay above it (plan §8.8, Phase 7 timing tuning). */
    uint32_t max_reply_start_us;
} PollAddrStats;

typedef enum {
    POLL_STATE_READY = 0, /* may send the next request */
    POLL_STATE_SENDING,   /* request handed to the driver */
    POLL_STATE_WAIT_FIRST_BYTE,
    POLL_STATE_WAIT_FRAME,
    POLL_STATE_GUARD
} PollState;

typedef struct {
    PollSchedConfig config;
    PollSchedStats stats;
    uint8_t state; /* PollState */
    uint8_t addr;  /* address of the current transaction */
    uint32_t deadline_us;
    uint32_t sent_us; /* SendDone of the current transaction */
    uint32_t first_byte_us;
    bool frame_deadline_set;
    RespParser parser;

    bool present[PROTO_ADDR_MAX + 1u]; /* index = address */
    PollAddrStats addr_stats[PROTO_ADDR_MAX + 1u];
    uint8_t misses[PROTO_ADDR_MAX + 1u];

    bool sweep_active;
    uint8_t sweep_cursor; /* next address to consider for the present pass */
    uint8_t probes_left;
    uint8_t probe_cursor; /* last address probed */
    uint8_t sweep_transactions;
    uint32_t sweep_start_us;

    PollEvent events[POLL_EVENT_QUEUE_LEN];
    uint8_t event_head;
    uint8_t event_count;
} PollSched;

void PollSched_Init(PollSched *sched, const PollSchedConfig *config);

/* Handles reply timeouts and the end of the guard gap. */
void PollSched_Tick(PollSched *sched, uint32_t now_us);

/* True when a request must go out now; frame then holds it. */
bool PollSched_NextRequest(PollSched *sched, uint32_t now_us, uint8_t frame[PROTO_REQUEST_LEN]);

/* The request is fully on the wire and the echo is flushed: start the reply timer. */
void PollSched_SendDone(PollSched *sched, uint32_t now_us);

void PollSched_OnByte(PollSched *sched, uint8_t byte, uint32_t now_us);

bool PollSched_PopEvent(PollSched *sched, PollEvent *event);

bool PollSched_IsPresent(const PollSched *sched, uint8_t addr);

/* Counters for one address (1-16); NULL for an invalid address. */
const PollAddrStats *PollSched_AddrStats(const PollSched *sched, uint8_t addr);

#endif /* POLL_SCHED_H */
