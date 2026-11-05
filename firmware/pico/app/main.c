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
        bus_task();
        bus_log_task();

        const uint32_t now_ms = to_ms_since_boot(get_absolute_time());

        if ((uint32_t)(now_ms - last_toggle_ms) >= HUB_HEARTBEAT_TOGGLE_MS) {
            last_toggle_ms += HUB_HEARTBEAT_TOGGLE_MS;
            Led_Toggle();
        }

        if ((uint32_t)(now_ms - last_status_ms) >= HUB_STATUS_LINE_MS) {
            last_status_ms += HUB_STATUS_LINE_MS;
            char line[48];
            (void)snprintf(line, sizeof(line), "hub v%s up %lus", FW_VERSION_STR,
                           (unsigned long)(now_ms / 1000u));
            CdcLog_Line(line);
        }
    }
}
