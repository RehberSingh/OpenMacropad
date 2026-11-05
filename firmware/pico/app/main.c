/* Hub firmware, Phase 3: USB MIDI + CDC, GP25 heartbeat, and the RS-485 bus:
 * the poll scheduler sweeps addresses 1-16, tracks presence and reports on the
 * CDC log. Replies carry no MIDI yet (Phase 4). */
#include <stdint.h>
#include <stdio.h>

#include "pico/time.h"
#include "tusb.h"

#include "bus_monitor.h"
#include "bus_uart.h"
#include "cdc_log.h"
#include "led.h"
#include "poll_sched.h"
#include "usb_descriptors.h"
#include "usb_midi.h"

#include "hub_config.h"

static PollSched sched;
static BusMonitor monitor;

#if defined(HUB_BENCH_SILENT) || defined(HUB_BENCH_TESTBYTE)
#define HUB_BENCH_BUS 1 /* a bench build replaces normal polling */
#endif

#ifndef HUB_BENCH_BUS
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
        BusMonitor_OnEvent(&monitor, &event);
    }
}

/* At most one bus log line per pass, so the CDC buffer drains between lines. */
static void bus_log_task(void)
{
    BusUartCounters counters;
    BusUart_GetCounters(&counters);
    char line[160];
    if (BusMonitor_NextLine(&monitor, &sched, &counters, time_us_32(), line, sizeof(line))) {
        CdcLog_Line(line);
    }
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
    const BusMonitorConfig monitor_config = {HUB_BUS_SUMMARY_US, HUB_BUS_ERROR_US};
    BusMonitor_Init(&monitor, &monitor_config, time_us_32());
    BusUart_Start();

    uint32_t last_toggle_ms = 0u;
    uint32_t last_status_ms = 0u;

    for (;;) {
        tud_task();
        UsbMidi_DrainOut();
#if defined(HUB_BENCH_SILENT)
        /* Bench build: the hub never transmits (idle A-B measurement). */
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
    }
}
