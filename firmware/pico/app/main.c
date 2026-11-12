/* Hub firmware: USB MIDI + CDC, GP25 heartbeat, and the RS-485 bus: the poll
 * scheduler sweeps addresses 1-16, tracks presence and reports on the CDC log,
 * and every report in a reply becomes MIDI (plan §11). The watchdog is
 * refreshed last in every pass; the reset cause is logged whenever a terminal
 * opens the CDC port. */
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#include "pico/time.h"
#include "tusb.h"

#include "bus_monitor.h"
#include "bus_uart.h"
#include "cdc_log.h"
#include "led.h"
#include "midi_xlate.h"
#include "poll_sched.h"
#include "usb_descriptors.h"
#include "usb_midi.h"
#include "watchdog.h"

#include "hub_config.h"

static PollSched sched;
static BusMonitor monitor;
static MidiXlate xlate;

#if defined(HUB_BENCH_SILENT) || defined(HUB_BENCH_TESTBYTE)
#define HUB_BENCH_BUS 1 /* a bench build replaces normal polling */
#endif

#ifndef HUB_BENCH_BUS
/* Turns a reply's reports into MIDI. Unknown types are logged once each. */
static void send_midi(const PollEvent *event)
{
    for (uint8_t i = 0; i < event->n_reports; i++) {
        MidiMessage messages[MIDI_XLATE_MAX_MESSAGES];
        bool first_unknown = false;
        const size_t count =
            MidiXlate_Report(&xlate, event->addr, &event->reports[i], messages, &first_unknown);
        for (size_t m = 0; m < count; m++) {
            (void)UsbMidi_Send(messages[m].status, messages[m].data1, messages[m].data2);
        }
        if (first_unknown) {
            char line[64];
            (void)snprintf(line, sizeof(line), "midi: ignoring report type 0x%02X (addr %u)",
                           event->reports[i].control_type, (unsigned)event->addr);
            CdcLog_Line(line);
        }
    }
}

/* Moves bytes and timestamps between the bus driver and the scheduler. */
static void bus_task(void)
{
    uint8_t byte;
    uint32_t byte_us;
    while (BusUart_Pop(&byte, &byte_us)) {
        PollSched_OnByte(&sched, byte, byte_us);
    }

    uint8_t request[PROTO_REQUEST_LEN];
    if (PollSched_NextRequest(&sched, time_us_32(), request)) {
        BusUart_Send(request, sizeof(request));
        PollSched_SendDone(&sched, time_us_32());
    }

    PollEvent event;
    while (PollSched_PopEvent(&sched, &event)) {
        if (event.type == POLL_EVT_REPLY) {
            send_midi(&event);
        }
        BusMonitor_OnEvent(&monitor, &event);
    }
}

/* At most one bus log line per pass, so the CDC buffer drains between lines. */
static void bus_log_task(void)
{
    BusUartCounters counters;
    BusUart_GetCounters(&counters);
    char line[192];
    if (BusMonitor_NextLine(&monitor, &sched, &counters, time_us_32(), line, sizeof(line))) {
        CdcLog_Line(line);
    }
}
#endif

#if defined(HUB_BENCH_SILENT)
/* Bench build: never transmit, but report once per second what arrives on
 * GP1, so a module's transmit path can be checked without polling. */
static void bench_listen_task(void)
{
    static uint32_t window_start_us;
    static uint32_t window_bytes;
    static uint8_t first[8];
    static unsigned first_len;

    uint8_t byte;
    uint32_t byte_us;
    while (BusUart_Pop(&byte, &byte_us)) {
        window_bytes++;
        if (first_len < sizeof(first)) {
            first[first_len++] = byte;
        }
    }

    const uint32_t now_us = time_us_32();
    if ((uint32_t)(now_us - window_start_us) < HUB_BUS_SUMMARY_US) {
        return;
    }
    window_start_us = now_us;

    BusUartCounters counters;
    BusUart_GetCounters(&counters);
    char hex[3u * sizeof(first) + 1u] = "";
    for (unsigned i = 0; i < first_len; i++) {
        (void)snprintf(&hex[3u * i], sizeof(hex) - 3u * i, " %02X", first[i]);
    }
    char line[128];
    (void)snprintf(line, sizeof(line),
                   "listen: %lu bytes/s, first:%s | total rx %lu ovr %lu fe %lu brk %lu",
                   (unsigned long)window_bytes, first_len != 0u ? hex : " -",
                   (unsigned long)counters.rx_bytes, (unsigned long)counters.overruns,
                   (unsigned long)counters.framing_errors, (unsigned long)counters.breaks);
    CdcLog_Line(line);
    window_bytes = 0;
    first_len = 0;
}
#endif

#if defined(HUB_BENCH_TESTBYTE)
/* Bench build: 0x00 (longest driven 0) then 0x55 (alternating bits) every
 * HUB_BENCH_TESTBYTE_US, for the scope measurement of task 3.1. */
static void bench_testbyte_task(void)
{
    static uint32_t last_us;
    const uint32_t now_us = time_us_32();
    if ((uint32_t)(now_us - last_us) >= HUB_BENCH_TESTBYTE_US) {
        last_us = now_us;
        const uint8_t pattern[] = {0x00u, 0x55u};
        BusUart_Send(pattern, sizeof(pattern));
    }
}
#endif

/* Logs the last reset cause each time a terminal opens the CDC port, so a
 * monitor attached after boot still sees why the hub restarted. */
static void reset_cause_task(void)
{
    static bool was_connected;
    const bool connected = tud_cdc_connected();
    if (connected && !was_connected) {
        char line[96];
        (void)snprintf(line, sizeof(line), "hub: last reset: %s", Watchdog_ResetCause());
        CdcLog_Line(line);
    }
    was_connected = connected;
}

#ifndef NDEBUG
/* Debug builds: "fault hang" typed on the CDC port stops the superloop, so the
 * watchdog must reset the hub (Phase 7 gate). Release builds never read the
 * port. */
static void debug_command_task(void)
{
    static char line[16];
    static size_t len;
    while (tud_cdc_available() > 0u) {
        const int32_t c = tud_cdc_read_char();
        if (c != '\r' && c != '\n') {
            if (len < sizeof(line) - 1u) {
                line[len++] = (char)c;
            }
            continue;
        }
        line[len] = '\0';
        len = 0;
        if (strcmp(line, "fault hang") == 0) {
            CdcLog_Line("hub: fault hang, waiting for the watchdog");
            for (;;) {
                /* only the watchdog refresh stops */
            }
        }
    }
}
#endif

int main(void)
{
    /* GP0 must idle HIGH before anything else runs (ADR 0005 §2). */
    BusUart_InitIdle();
    Led_Init();
    UsbDevice_Init();

    const PollSchedConfig sched_config = {
        .first_byte_timeout_us = T_FIRST_BYTE_TIMEOUT_US,
        .frame_margin_us = T_FRAME_MARGIN_US,
        .byte_time_us = PROTO_BYTE_TIME_US,
        .guard_us = T_GUARD_US,
        .miss_limit = PRESENCE_MISS_LIMIT,
        .probes_per_sweep = PROBES_PER_SWEEP,
    };
    PollSched_Init(&sched, &sched_config);
    MidiXlate_Init(&xlate);
    const BusMonitorConfig monitor_config = {HUB_BUS_SUMMARY_US, HUB_BUS_ERROR_US,
                                             HUB_DUP_HINT_ERRORS};
    BusMonitor_Init(&monitor, &monitor_config, time_us_32());
    BusUart_Start();

    uint32_t last_toggle_ms = 0u;
    uint32_t last_status_ms = 0u;

    Watchdog_Start();

    for (;;) {
        tud_task();
        UsbMidi_DrainOut();
        reset_cause_task();
#ifndef NDEBUG
        debug_command_task();
#endif
#if defined(HUB_BENCH_SILENT)
        /* Bench build: the hub never transmits (idle A-B measurement). */
        bench_listen_task();
#elif defined(HUB_BENCH_TESTBYTE)
        bench_testbyte_task();
#else
        bus_task();
        bus_log_task();
#endif

        const uint32_t now_ms = to_ms_since_boot(get_absolute_time());

        if ((uint32_t)(now_ms - last_toggle_ms) >= HUB_HEARTBEAT_TOGGLE_MS) {
            last_toggle_ms += HUB_HEARTBEAT_TOGGLE_MS;
            Led_Toggle();
        }

        if ((uint32_t)(now_ms - last_status_ms) >= HUB_STATUS_LINE_MS) {
            last_status_ms += HUB_STATUS_LINE_MS;
            char line[72];
#if defined(HUB_BENCH_SILENT)
            const char *mode = " [BENCH: bus silent]";
#elif defined(HUB_BENCH_TESTBYTE)
            const char *mode = " [BENCH: test bytes]";
#else
            const char *mode = "";
#endif
            (void)snprintf(line, sizeof(line), "hub v%s up %lus%s", FW_VERSION_STR,
                           (unsigned long)(now_ms / 1000u), mode);
            CdcLog_Line(line);
        }

        /* Last, so any task that stops returning starves the watchdog (§10.6). */
        Watchdog_Refresh();
    }
}
