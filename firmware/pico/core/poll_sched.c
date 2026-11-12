#include "poll_sched.h"

#include <stddef.h>

#include "frame.h"

static bool time_reached(uint32_t now_us, uint32_t deadline_us)
{
    /* Wrap-safe: the deadline is never more than 2^31 us away. */
    return (int32_t)(now_us - deadline_us) >= 0;
}

static PollEvent *push_event(PollSched *sched, PollEventType type, uint8_t addr, uint32_t value)
{
    if (sched->event_count == POLL_EVENT_QUEUE_LEN) {
        sched->stats.events_dropped++;
        return NULL;
    }
    PollEvent *event =
        &sched->events[(sched->event_head + sched->event_count) % POLL_EVENT_QUEUE_LEN];
    sched->event_count++;
    event->type = (uint8_t)type;
    event->addr = addr;
    event->value = value;
    event->n_reports = 0;
    return event;
}

static void start_guard(PollSched *sched, uint32_t now_us)
{
    sched->state = POLL_STATE_GUARD;
    sched->deadline_us = now_us + sched->config.guard_us;
}

static void record_miss(PollSched *sched, uint8_t addr)
{
    if (!sched->present[addr]) {
        return; /* an unanswered probe is normal */
    }
    if (++sched->misses[addr] >= sched->config.miss_limit) {
        sched->present[addr] = false;
        sched->misses[addr] = 0;
        (void)push_event(sched, POLL_EVT_ABSENT, addr, 0u);
    }
}

static void finish_reply(PollSched *sched, uint32_t now_us)
{
    const uint8_t addr = sched->addr;
    sched->stats.replies++;
    sched->addr_stats[addr].ok++;
    const uint32_t reply_start_us = sched->first_byte_us - sched->sent_us;
    if (reply_start_us > sched->addr_stats[addr].max_reply_start_us) {
        sched->addr_stats[addr].max_reply_start_us = reply_start_us;
    }
    sched->misses[addr] = 0;
    if (!sched->present[addr]) {
        sched->present[addr] = true;
        (void)push_event(sched, POLL_EVT_PRESENT, addr, 0u);
    }

    ProtoReport reports[PROTO_MAX_REPORTS];
    size_t n = 0;
    if (RespParser_Reports(&sched->parser, reports, &n) && n > 0u) {
        PollEvent *event = push_event(sched, POLL_EVT_REPLY, addr, 0u);
        if (event != NULL) {
            event->n_reports = (uint8_t)n;
            for (size_t i = 0; i < n; i++) {
                event->reports[i] = reports[i];
            }
        }
    }
    start_guard(sched, now_us);
}

static void finish_error(PollSched *sched, PollEventType type, uint32_t now_us)
{
    if (type == POLL_EVT_CRC_ERROR) {
        sched->stats.crc_errors++;
        sched->addr_stats[sched->addr].crc_errors++;
    } else {
        sched->stats.bad_frames++;
        sched->addr_stats[sched->addr].bad_frames++;
    }
    (void)push_event(sched, type, sched->addr, 0u);
    record_miss(sched, sched->addr);
    start_guard(sched, now_us);
}

static void finish_timeout(PollSched *sched, uint32_t now_us)
{
    const uint8_t addr = sched->addr;
    if (sched->present[addr]) {
        sched->stats.timeouts++;
        sched->addr_stats[addr].timeouts++;
        (void)push_event(sched, POLL_EVT_TIMEOUT, addr,
                         (uint32_t)RespParser_Received(&sched->parser));
    }
    record_miss(sched, addr);
    start_guard(sched, now_us);
}

/* Next absent address after the probe cursor, or 0 if every address is present. */
static uint8_t next_absent(const PollSched *sched)
{
    uint8_t addr = sched->probe_cursor;
    for (unsigned i = 0; i < PROTO_ADDR_MAX; i++) {
        addr = (uint8_t)(addr % PROTO_ADDR_MAX + 1u);
        if (!sched->present[addr]) {
            return addr;
        }
    }
    return 0u;
}

/* Chooses the address for the next transaction, closing and opening sweeps. */
static uint8_t pick_address(PollSched *sched, uint32_t now_us)
{
    for (int attempt = 0; attempt < 2; attempt++) {
        if (!sched->sweep_active) {
            sched->sweep_active = true;
            sched->sweep_cursor = PROTO_ADDR_MIN;
            sched->probes_left = sched->config.probes_per_sweep;
            sched->sweep_transactions = 0;
            sched->sweep_start_us = now_us;
        }
        while (sched->sweep_cursor <= PROTO_ADDR_MAX) {
            const uint8_t addr = sched->sweep_cursor++;
            if (sched->present[addr]) {
                sched->sweep_transactions++;
                return addr;
            }
        }
        if (sched->probes_left > 0u) {
            const uint8_t addr = next_absent(sched);
            if (addr != 0u) {
                sched->probes_left--;
                sched->probe_cursor = addr;
                sched->sweep_transactions++;
                return addr;
            }
        }
        sched->sweep_active = false;
        if (sched->sweep_transactions > 0u) {
            (void)push_event(sched, POLL_EVT_SWEEP_DONE, 0u, now_us - sched->sweep_start_us);
        }
    }
    return 0u; /* nothing present and probing disabled */
}

void PollSched_Init(PollSched *sched, const PollSchedConfig *config)
{
    *sched = (PollSched){0};
    sched->config = *config;
    sched->state = POLL_STATE_READY;
    sched->probe_cursor = PROTO_ADDR_MAX; /* first probe is address 1 */
}

void PollSched_Tick(PollSched *sched, uint32_t now_us)
{
    switch (sched->state) {
        case POLL_STATE_WAIT_FIRST_BYTE:
        case POLL_STATE_WAIT_FRAME:
            if (time_reached(now_us, sched->deadline_us)) {
                finish_timeout(sched, now_us);
            }
            break;
        case POLL_STATE_GUARD:
            if (time_reached(now_us, sched->deadline_us)) {
                sched->state = POLL_STATE_READY;
            }
            break;
        default:
            break;
    }
}

bool PollSched_NextRequest(PollSched *sched, uint32_t now_us, uint8_t frame[PROTO_REQUEST_LEN])
{
    PollSched_Tick(sched, now_us);
    if (sched->state != POLL_STATE_READY) {
        return false;
    }
    const uint8_t addr = pick_address(sched, now_us);
    if (addr == 0u || Frame_EncodeRequest(addr, PROTO_CMD_POLL, frame) != FRAME_OK) {
        return false;
    }
    sched->addr = addr;
    sched->state = POLL_STATE_SENDING;
    sched->stats.transactions++;
    return true;
}

void PollSched_SendDone(PollSched *sched, uint32_t now_us)
{
    if (sched->state != POLL_STATE_SENDING) {
        return;
    }
    RespParser_Begin(&sched->parser, sched->addr);
    sched->state = POLL_STATE_WAIT_FIRST_BYTE;
    sched->sent_us = now_us;
    sched->deadline_us = now_us + sched->config.first_byte_timeout_us;
    sched->frame_deadline_set = false;
}

void PollSched_OnByte(PollSched *sched, uint8_t byte, uint32_t now_us)
{
    if (sched->state == POLL_STATE_WAIT_FIRST_BYTE) {
        sched->state = POLL_STATE_WAIT_FRAME;
        sched->first_byte_us = now_us;
        /* Until n_reports arrives, allow for the header byte still to come. */
        sched->deadline_us = now_us + sched->config.byte_time_us + sched->config.frame_margin_us;
    } else if (sched->state != POLL_STATE_WAIT_FRAME) {
        sched->stats.stray_bytes++;
        return;
    }

    switch (RespParser_Feed(&sched->parser, byte)) {
        case RESP_NEED_MORE: {
            const size_t expected = RespParser_ExpectedLength(&sched->parser);
            if (expected != 0u && !sched->frame_deadline_set) {
                /* T_FRAME_TIMEOUT = expected length x byte time + margin (plan §8.8). */
                sched->deadline_us = sched->first_byte_us +
                                     (uint32_t)expected * sched->config.byte_time_us +
                                     sched->config.frame_margin_us;
                sched->frame_deadline_set = true;
            }
            break;
        }
        case RESP_COMPLETE:
            finish_reply(sched, now_us);
            break;
        case RESP_ERR_CRC:
            finish_error(sched, POLL_EVT_CRC_ERROR, now_us);
            break;
        case RESP_ERR_ADDR:
        case RESP_ERR_COUNT:
        default:
            finish_error(sched, POLL_EVT_BAD_FRAME, now_us);
            break;
    }
}

bool PollSched_PopEvent(PollSched *sched, PollEvent *event)
{
    if (sched->event_count == 0u) {
        return false;
    }
    *event = sched->events[sched->event_head];
    sched->event_head = (uint8_t)((sched->event_head + 1u) % POLL_EVENT_QUEUE_LEN);
    sched->event_count--;
    return true;
}

bool PollSched_IsPresent(const PollSched *sched, uint8_t addr)
{
    return addr >= PROTO_ADDR_MIN && addr <= PROTO_ADDR_MAX && sched->present[addr];
}

const PollAddrStats *PollSched_AddrStats(const PollSched *sched, uint8_t addr)
{
    if (addr < PROTO_ADDR_MIN || addr > PROTO_ADDR_MAX) {
        return NULL;
    }
    return &sched->addr_stats[addr];
}
