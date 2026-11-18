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
#include "hub_pins.h"
#include "display_config.h"
#include "display.h"
#include "progress_store.h"
#include "hardware/adc.h"
#include "hardware/gpio.h"
#include "pico/multicore.h"

static PollSched sched;
static BusMonitor monitor;
static MidiXlate xlate;
static UiState ui;
static UiProgress saved_progress;
static uint32_t save_ms;

#if !defined(HUB_BENCH_SILENT) && !defined(HUB_BENCH_TESTBYTE)
static bool progress_changed(void)
{
    return ui.progress.level != saved_progress.level || ui.progress.xp != saved_progress.xp ||
           ui.progress.rewarded != saved_progress.rewarded ||
           ui.progress.quest != saved_progress.quest;
}
#endif
/* Core 0 alone owns UI state. Core 1 receives coherent snapshots, not a queue
 * that could lose a key release or a module disappearance. */
static void display_task(uint32_t now)
{
    static uint32_t publish_ms, sample_ms;
    Ui_Tick(&ui, now);
    if ((uint32_t)(now - sample_ms) >= 1000u) {
        sample_ms = now;
        ui.usb_ready = tud_mounted() && !tud_suspended();
        const float volts = adc_read() * (3.3f / 4096.0f);
        ui.temperature_tenths = (int16_t)((27.0f - (volts - 0.706f) / 0.001721f) * 10.0f);
        uint32_t ok = 0u, errors = 0u;
        for (unsigned a = 1; a <= 16; a++) {
            const PollAddrStats *st = PollSched_AddrStats(&sched, (uint8_t)a);
            ui.modules[a].ping_us = st->max_reply_start_us;
            ok += st->ok;
            errors += st->timeouts + st->crc_errors + st->bad_frames;
        }
        const uint64_t total = (uint64_t)ok + errors;
        ui.bus_percent = total ? (uint8_t)((uint64_t)ok * 100u / total) : 100u;
        ui.frame_us = Display_FrameTime();
    }
    if ((uint32_t)(now - publish_ms) >= HUB_DISPLAY_FRAME_MS && Display_Publish(&ui))
        publish_ms = now;
#ifndef HUB_BENCH_SILENT
#ifndef HUB_BENCH_TESTBYTE
    /* No outstanding poll and at least two seconds since input/presence changes.
     * The write briefly pauses USB and polling; never save inside an RX window. */
    const bool due = (uint32_t)(now - save_ms) >= HUB_XP_SAVE_INTERVAL_MS ||
                     ui.progress.level != saved_progress.level ||
                     ui.progress.quest != saved_progress.quest;
    bool held = false;
    for (unsigned a = 1; a <= 16; a++)
        held |= (ui.modules[a].held[0] | ui.modules[a].held[1]) != 0;
    if (Display_Ready() && progress_changed() && due && !held &&
        (uint32_t)(now - ui.active_ms) >= HUB_XP_QUIET_MS && (uint32_t)(now - save_ms) >= 2000u &&
        (sched.state == POLL_STATE_READY || sched.state == POLL_STATE_GUARD)) {
        const bool ok = ProgressStore_Save(&ui.progress);
        ui.save_failed = !ok;
        save_ms = now;
        if (ok)
            saved_progress = ui.progress;
        CdcLog_Line(ok ? "display: XP checkpoint saved" : "display: XP save failed, will retry");
    }
#endif
#endif
}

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
        Ui_OnEvent(&ui, &event, to_ms_since_boot(get_absolute_time()));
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
 * GP9, so a module's transmit path can be checked without polling. */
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

/* CDC serial commands: "bootsel" or "bootloader" enters the RP2040 USB
 * bootloader in any build; "fault hang" in Debug builds stops the superloop so
 * the watchdog must reset the hub (Phase 7 gate). */
static void cdc_command_task(void)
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
        if (strcmp(line, "bootsel") == 0 || strcmp(line, "bootloader") == 0) {
            CdcLog_Line("hub: rebooting into BOOTSEL");
            CdcLog_RequestBootsel();
            return;
        }
#ifndef NDEBUG
        if (strcmp(line, "fault hang") == 0) {
            CdcLog_Line("hub: fault hang, waiting for the watchdog");
            for (;;) {
                /* only the watchdog refresh stops */
            }
        }
#endif
    }
}

static void check_bootsel_request(void)
{
    if (!CdcLog_BootselRequested()) {
        return;
    }
#if !defined(HUB_BENCH_SILENT) && !defined(HUB_BENCH_TESTBYTE)
    if (Display_Ready() && progress_changed()) {
        (void)ProgressStore_Save(&ui.progress);
    }
#endif
    multicore_reset_core1();
    /* Keep GP8 pulled and driven HIGH so the RS-485 breakout stays idle in BOOTSEL. */
    gpio_pull_up(HUB_PIN_BUS_TX);
    gpio_init(HUB_PIN_BUS_TX);
    gpio_put(HUB_PIN_BUS_TX, true);
    gpio_set_dir(HUB_PIN_BUS_TX, GPIO_OUT);
    Watchdog_RebootBootsel();
}

int main(void)
{
    /* GP8 must idle HIGH before anything else runs (ADR 0005 §2). */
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
    saved_progress = (UiProgress){.level = 1};
    (void)ProgressStore_Load(&saved_progress);
    const uint32_t display_started = to_ms_since_boot(get_absolute_time());
    Ui_Init(&ui, display_started, &saved_progress);
    ui.palette = HUB_LCD_PALETTE;
    save_ms = display_started;
    adc_init();
    adc_set_temp_sensor_enabled(true);
    adc_select_input(4);
    Display_Start(&ui);
    BusUart_Start();

    uint32_t last_toggle_ms = 0u;
    uint32_t last_status_ms = 0u;

    Watchdog_Start();

    for (;;) {
        const uint32_t loop_started = time_us_32();
        tud_task();
        UsbMidi_DrainOut();
        reset_cause_task();
        cdc_command_task();
        check_bootsel_request();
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
            (void)snprintf(line, sizeof(line), "lcd: ready %u, frame %lu us",
                           (unsigned)Display_Ready(), (unsigned long)Display_FrameTime());
            CdcLog_Line(line);
        }

        const uint32_t elapsed = time_us_32() - loop_started;
        /* Worst service-loop duration since boot, excluding deliberate flash saves. */
        if (elapsed > ui.loop_us)
            ui.loop_us = elapsed;
        display_task(now_ms);

        /* Last, so any task that stops returning starves the watchdog (§10.6). */
        Watchdog_Refresh();
    }
}
