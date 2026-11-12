/* Bus monitor: turns scheduler events and counters into CDC log lines
 * (plan §10.5). Pure logic; the app writes the lines to the CDC port.
 *
 *   - presence changes: reported at once
 *   - errors per address (timeout, CRC, bad frame): at most one line per
 *     address per error_period_us, with the counts since the last line. A line
 *     goes out as soon as its address may send one, so it covers at most one
 *     period. dup_hint_errors or more CRC and bad-frame errors in one line add
 *     the duplicate-address hint: two modules answering at once garble most
 *     replies, while noise garbles one now and then (plan §9.6, R8).
 *   - every summary_period_us: one summary line (sweeps per second, last sweep
 *     time, present modules, UART errors), then one counter line per present
 *     module (totals since boot, and the longest reply start seen)
 * No layout information is ever logged. The desktop app reads the presence
 * lines and the summary's "present [..]" list to show the modules on the bus
 * (website/src-tauri/src/device/parse.rs): keep those formats. */
#ifndef BUS_MONITOR_H
#define BUS_MONITOR_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "poll_sched.h"

#define BUS_MONITOR_PRESENCE_QUEUE 8u

/* Receive-side counters from the UART driver. */
typedef struct {
    uint32_t overruns;
    uint32_t framing_errors;
    uint32_t breaks; /* line held LOW for a whole frame: a jammed bus shows up here */
    uint32_t ring_overflows;
    uint32_t rx_bytes;   /* every byte received outside our own transmission, errors included */
    uint32_t echo_bytes; /* bytes received while we transmitted: proves the RX path is wired */
} BusUartCounters;

typedef struct {
    uint32_t summary_period_us;
    uint32_t error_period_us;
    uint32_t dup_hint_errors; /* CRC + bad-frame errors in one line that add the hint */
} BusMonitorConfig;

typedef struct {
    BusMonitorConfig config;

    uint32_t window_start_us;
    uint32_t sweeps_in_window;
    uint32_t last_sweep_us;

    uint32_t next_summary_us;
    uint8_t summary_cursor; /* 0 idle, 1 summary line due, 2.. next address to report */

    struct {
        uint8_t addr;
        bool present;
    } presence[BUS_MONITOR_PRESENCE_QUEUE];
    uint8_t presence_head;
    uint8_t presence_count;
    uint32_t presence_dropped;

    PollAddrStats logged[PROTO_ADDR_MAX + 1u]; /* error counts already reported */
    uint32_t last_error_line_us[PROTO_ADDR_MAX + 1u];
    bool error_line_sent[PROTO_ADDR_MAX + 1u];
} BusMonitor;

void BusMonitor_Init(BusMonitor *mon, const BusMonitorConfig *config, uint32_t now_us);

/* Feed every event popped from the scheduler. */
void BusMonitor_OnEvent(BusMonitor *mon, const PollEvent *event);

/* Writes the next due line (no line ending) into buf and returns true; false
 * when nothing is due. Call it at most once per superloop pass so the CDC
 * buffer drains between lines. */
bool BusMonitor_NextLine(BusMonitor *mon, const PollSched *sched, const BusUartCounters *uart,
                         uint32_t now_us, char *buf, size_t size);

#endif /* BUS_MONITOR_H */
