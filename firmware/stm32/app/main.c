/* Module firmware, Phase 4: bus TX held HIGH, lamp test, DIP address, key
 * matrix scanned and debounced every 1 ms, RS-485 link answering polls with
 * the changed keys and pushes, yellow blip per reply, 1 Hz green heartbeat,
 * pressed controls published in LiveState for the desktop app (ADR 0008).
 * No analog inputs, encoders or watchdog yet. */
#include <stddef.h>
#include <stdint.h>

#include "stm32g0xx_hal.h"

#include "active_preset.h" /* fails the build for an unknown MODULE_PRESET */
#include "adc_input.h"
#include "app_config.h"
#include "bus_tx.h"
#include "clock.h"
#include "controls.h"
#include "diag.h"
#include "dip_input.h"
#include "error_handler.h"
#include "led.h"
#include "link_config.h"
#include "live_state.h"
#include "matrix.h"
#include "reset_cause.h"
#include "rs485.h"
#include "slave_link.h"
#include "timebase.h"

/* Diagnostic counters, read over SWD (ADR 0007 §3). The red LED uses
 * reset_cause in Phase 7. */
Diag g_diag;

/* Live input record for the desktop app, read over SWD at 0x20000000 while
 * the core runs (ADR 0008). The linker pins the section to the start of RAM. */
__attribute__((section(".live_state"))) volatile LiveState g_live;

static SlaveLink link;
static Controls controls;

/* Starts ADC1 on the preset's pots and faders, in its analog[] order. */
static void analog_init(void)
{
    const PresetDescriptor *preset = ACTIVE_PRESET;
    if (preset->analog_count == 0u) {
        return;
    }
    uint8_t sources[PRESET_MAX_ANALOG];
    for (uint8_t i = 0; i < preset->analog_count; i++) {
        sources[i] = preset->analog[i].source;
    }
    AdcInput_Init(sources, preset->analog_count);
}

static void lamp_test(void)
{
    Led_SetAll(true);
    HAL_Delay(LAMP_TEST_MS);
    Led_SetAll(false);
}

int main(void)
{
    /* First thing: never let the bus see a LOW or floating TX (ADR 0005 §2). */
    BusTx_HoldHigh();

    if (HAL_Init() != HAL_OK) {
        Error_Handler();
    }
    Clock_Init();
    g_diag.reset_cause = ResetCause_ReadAndClear();
    Timebase_Init();

    Led_Init();
    lamp_test();

    /* The address is read once and latched until reset (plan §9.6). */
    const uint8_t address = DipInput_ReadAddress();
    g_diag.bus_address = address;

    /* Pots, faders and encoders are not wired yet (Phases 5-6): no hooks. */
    Matrix_Init();
    analog_init();
    Controls_Init(&controls, ACTIVE_PRESET, NULL, DEBOUNCE_SAMPLES);
    LiveState_Init(&g_live, ACTIVE_PRESET->number);

    const ReqParserTiming timing = {T_RESYNC_IDLE_US, T_QUIET_US, T_IDLE_BEFORE_REQUEST_US};
    SlaveLink_Init(&link, address, &timing, Controls_ReportSource(&controls), &g_diag);
    Rs485_Init(&g_diag);

    uint32_t last_toggle_ms = HAL_GetTick();
    uint32_t last_scan_ms = HAL_GetTick();
    uint16_t live_cells = 0; /* debounced cells last published in g_live */
    uint32_t blip_start_ms = 0;
    bool blip_on = false;
    uint32_t check_start_ms = HAL_GetTick();
    uint32_t check_start_us = Timebase_NowUs();

    for (;;) {
        const uint32_t loop_start_us = Timebase_NowUs();

        uint8_t byte;
        uint32_t byte_us;
        while (Rs485_Pop(&byte, &byte_us)) {
            SlaveLink_OnByte(&link, byte, byte_us);
        }

        /* Input tick: one scan and one debounce sample per ms. A late tick is
         * not caught up; it just samples once. The scan waits while a request
         * sits in its quiet window, so it never delays a reply (§9.11). */
        if ((uint32_t)(HAL_GetTick() - last_scan_ms) >= INPUT_TICK_MS &&
            !SlaveLink_RequestWaiting(&link)) {
            last_scan_ms = HAL_GetTick();
            const uint32_t scan_start_us = Timebase_NowUs();
            const uint16_t cells = Matrix_Scan();
            Diag_Max(&g_diag.max_scan_us, Timebase_NowUs() - scan_start_us);
            Controls_SampleKeys(&controls, cells);
            /* Only a change in the debounced cells can change LiveState. */
            const uint16_t stable_cells = Debounce_Stable(&controls.keys);
            if (stable_cells != live_cells) {
                live_cells = stable_cells;
                LiveState_SetPressed(&g_live,
                                     LiveState_PressedFromCells(ACTIVE_PRESET, stable_cells));
            }
        }

        uint8_t frame[PROTO_RESPONSE_MAX_LEN];
        size_t frame_len = 0;
        if (SlaveLink_Poll(&link, Timebase_NowUs(), frame, sizeof(frame), &frame_len) ==
            SLAVE_LINK_REPLY) {
            uint32_t first_byte_us;
            if (Rs485_Send(frame, frame_len, &first_byte_us)) {
                SlaveLink_ReplySent(&link, first_byte_us);
            }
#ifndef MACROPAD_BENCH_PROBES
            Led_Set(LED_YELLOW, true);
            blip_on = true;
            blip_start_ms = HAL_GetTick();
#endif
        }
        g_diag.rx_ring_overflows = Rs485_RxOverflows();

        const uint32_t now_ms = HAL_GetTick();
        if ((uint32_t)(now_ms - last_toggle_ms) >= HEARTBEAT_TOGGLE_MS) {
            last_toggle_ms += HEARTBEAT_TOGGLE_MS;
            Led_Toggle(LED_GREEN);
        }
        if (blip_on && (uint32_t)(now_ms - blip_start_ms) >= REPLY_BLIP_MS) {
            blip_on = false;
            Led_Set(LED_YELLOW, false);
        }
        /* Timebase sanity check (task 3.2): us counted per 1000 SysTick ms,
         * scaled by the ms that actually passed (a reply can delay the check). */
        const uint32_t check_ms = now_ms - check_start_ms;
        if (check_ms >= TIMEBASE_CHECK_MS) {
            const uint32_t now_us = Timebase_NowUs();
            g_diag.timebase_us_per_s =
                (uint32_t)((uint64_t)(now_us - check_start_us) * 1000u / check_ms);
            check_start_us = now_us;
            check_start_ms = now_ms;
        }

        Diag_Max(&g_diag.max_loop_us, Timebase_NowUs() - loop_start_us);
    }
}
