#include "bus_monitor.h"

#include <stdio.h>

#define US_PER_S 1000000u

static bool reached(uint32_t now_us, uint32_t deadline_us)
{
    return (int32_t)(now_us - deadline_us) >= 0;
}

void BusMonitor_Init(BusMonitor *mon, const BusMonitorConfig *config, uint32_t now_us)
{
    *mon = (BusMonitor){0};
    mon->config = *config;
    mon->window_start_us = now_us;
    mon->next_summary_us = now_us + config->summary_period_us;
}

void BusMonitor_OnEvent(BusMonitor *mon, const PollEvent *event)
{
    switch (event->type) {
        case POLL_EVT_PRESENT:
        case POLL_EVT_ABSENT:
            if (mon->presence_count == BUS_MONITOR_PRESENCE_QUEUE) {
                mon->presence_dropped++;
                break;
            }
            {
                const uint8_t slot = (uint8_t)((mon->presence_head + mon->presence_count) %
                                               BUS_MONITOR_PRESENCE_QUEUE);
                mon->presence[slot].addr = event->addr;
                mon->presence[slot].present = event->type == POLL_EVT_PRESENT;
                mon->presence_count++;
            }
            break;
        case POLL_EVT_SWEEP_DONE:
            mon->sweeps_in_window++;
            mon->last_sweep_us = event->value;
            break;
        default:
            break; /* errors are read from the scheduler's counters */
    }
}

static bool presence_line(BusMonitor *mon, char *buf, size_t size)
{
    if (mon->presence_count == 0u) {
        return false;
    }
    const uint8_t addr = mon->presence[mon->presence_head].addr;
    const bool present = mon->presence[mon->presence_head].present;
    mon->presence_head = (uint8_t)((mon->presence_head + 1u) % BUS_MONITOR_PRESENCE_QUEUE);
    mon->presence_count--;
    (void)snprintf(buf, size, "bus: module %u %s", (unsigned)addr, present ? "present" : "absent");
    return true;
}

static bool error_line(BusMonitor *mon, const PollSched *sched, uint32_t now_us, char *buf,
                       size_t size)
{
    for (uint8_t addr = PROTO_ADDR_MIN; addr <= PROTO_ADDR_MAX; addr++) {
        const PollAddrStats *now = PollSched_AddrStats(sched, addr);
        PollAddrStats *logged = &mon->logged[addr];
        const uint32_t timeouts = now->timeouts - logged->timeouts;
        const uint32_t crc = now->crc_errors - logged->crc_errors;
        const uint32_t bad = now->bad_frames - logged->bad_frames;
        if (timeouts == 0u && crc == 0u && bad == 0u) {
            continue;
        }
        if (mon->error_line_sent[addr] &&
            !reached(now_us, mon->last_error_line_us[addr] + mon->config.error_period_us)) {
            continue;
        }
        const uint32_t garbled = crc + bad;
        const bool burst = garbled != 0u && garbled >= mon->config.dup_hint_errors;
        (void)snprintf(buf, size, "bus: addr %u errors: timeout +%lu crc +%lu bad +%lu%s",
                       (unsigned)addr, (unsigned long)timeouts, (unsigned long)crc,
                       (unsigned long)bad,
                       burst ? " (error burst: two modules on one DIP address?)" : "");
        *logged = *now;
        mon->last_error_line_us[addr] = now_us;
        mon->error_line_sent[addr] = true;
        return true;
    }
    return false;
}

static void summary_text(BusMonitor *mon, const PollSched *sched, const BusUartCounters *uart,
                         uint32_t now_us, char *buf, size_t size)
{
    const uint32_t window_us = now_us - mon->window_start_us;
    const uint32_t sweeps_per_s =
        window_us != 0u ? (uint32_t)((uint64_t)mon->sweeps_in_window * US_PER_S / window_us) : 0u;
    mon->sweeps_in_window = 0;
    mon->window_start_us = now_us;

    char present[3u * PROTO_ADDR_MAX + 1u];
    size_t used = 0;
    present[0] = '\0';
    for (uint8_t addr = PROTO_ADDR_MIN; addr <= PROTO_ADDR_MAX; addr++) {
        if (PollSched_IsPresent(sched, addr)) {
            const int n = snprintf(&present[used], sizeof(present) - used, "%s%u",
                                   used != 0u ? "," : "", (unsigned)addr);
            if (n > 0) {
                used += (size_t)n;
            }
        }
    }

    (void)snprintf(buf, size,
                   "bus: sweeps/s %lu, last sweep %lu us, present [%s], uart ovr %lu fe %lu brk "
                   "%lu ring %lu rx %lu echo %lu",
                   (unsigned long)sweeps_per_s, (unsigned long)mon->last_sweep_us, present,
                   (unsigned long)uart->overruns, (unsigned long)uart->framing_errors,
                   (unsigned long)uart->breaks, (unsigned long)uart->ring_overflows,
                   (unsigned long)uart->rx_bytes, (unsigned long)uart->echo_bytes);
}

static bool summary_line(BusMonitor *mon, const PollSched *sched, const BusUartCounters *uart,
                         uint32_t now_us, char *buf, size_t size)
{
    if (mon->summary_cursor == 0u) {
        if (!reached(now_us, mon->next_summary_us)) {
            return false;
        }
        mon->next_summary_us += mon->config.summary_period_us;
        if (reached(now_us, mon->next_summary_us)) {
            mon->next_summary_us = now_us + mon->config.summary_period_us; /* fell behind */
        }
        mon->summary_cursor = 1u;
    }

    if (mon->summary_cursor == 1u) {
        summary_text(mon, sched, uart, now_us, buf, size);
        mon->summary_cursor = 2u;
        return true;
    }

    /* One counter line per present module, then the summary is done. */
    while (mon->summary_cursor - 1u <= PROTO_ADDR_MAX) {
        const uint8_t addr = (uint8_t)(mon->summary_cursor - 1u);
        mon->summary_cursor++;
        if (PollSched_IsPresent(sched, addr)) {
            const PollAddrStats *s = PollSched_AddrStats(sched, addr);
            (void)snprintf(
                buf, size,
                "bus: addr %u ok %lu timeout %lu crc %lu bad %lu, reply start max %lu us",
                (unsigned)addr, (unsigned long)s->ok, (unsigned long)s->timeouts,
                (unsigned long)s->crc_errors, (unsigned long)s->bad_frames,
                (unsigned long)s->max_reply_start_us);
            return true;
        }
    }
    mon->summary_cursor = 0u;
    return false;
}

bool BusMonitor_NextLine(BusMonitor *mon, const PollSched *sched, const BusUartCounters *uart,
                         uint32_t now_us, char *buf, size_t size)
{
    return presence_line(mon, buf, size) || error_line(mon, sched, now_us, buf, size) ||
           summary_line(mon, sched, uart, now_us, buf, size);
}
