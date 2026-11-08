/* Module firmware, Phase 3: bus TX held HIGH, lamp test, DIP address, RS-485
 * link answering polls with n = 0, yellow blip per reply, 1 Hz green heartbeat.
 * No inputs or watchdog yet. Identical for every preset. */
#include <stddef.h>
#include <stdint.h>

#include "stm32g0xx_hal.h"

#include "active_preset.h" /* fails the build for an unknown MODULE_PRESET */
#include "app_config.h"
#include "bus_tx.h"
#include "clock.h"
#include "diag.h"
#include "dip_input.h"
#include "error_handler.h"
#include "led.h"
#include "link_config.h"
#include "reset_cause.h"
#include "rs485.h"
#include "slave_link.h"
#include "timebase.h"

/* Diagnostic counters, read over SWD (ADR 0007 §3). The red LED uses
 * reset_cause in Phase 7. */
Diag g_diag;

static SlaveLink link;

/* Phase 3: nothing to report yet, so every reply carries n = 0. The controls
 * dispatcher replaces this in Phase 4. */
static size_t no_reports(void *ctx, ProtoReport *reports, size_t max_reports)
{
    (void)ctx;
    (void)reports;
    (void)max_reports;
    return 0;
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

    const ReqParserTiming timing = {T_RESYNC_IDLE_US, T_QUIET_US, T_IDLE_BEFORE_REQUEST_US};
    SlaveLink_Init(&link, address, &timing, (SlaveLinkReportSource){no_reports, NULL, NULL}, &g_diag);
    Rs485_Init(&g_diag);

    uint32_t last_toggle_ms = HAL_GetTick();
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
