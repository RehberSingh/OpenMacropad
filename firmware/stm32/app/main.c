/* Module firmware, Phase 6: bus TX held HIGH, lamp test, DIP address, key
 * matrix scanned and debounced every 1 ms, pots and faders converted by
 * ADC1 + DMA and filtered every 1 ms, encoders counted by TIM1/TIM3 or pin
 * interrupts and turned into detents every 1 ms, RS-485 link answering polls
 * with every changed control, yellow blip per reply, 1 Hz green heartbeat,
 * pressed controls, analog values and encoder counts published in LiveState
 * for the desktop app (ADR 0008), and the IWDG refreshed last in every pass
 * (red LED on for 2 s after a watchdog reset). */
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
#include "encoder_accum.h"
#include "encoder_exti.h"
#include "encoder_tim.h"
#include "error_handler.h"
#include "fault_inject.h"
#include "led.h"
#include "link_config.h"
#include "live_state.h"
#include "matrix.h"
#include "pot_filter.h"
#include "reset_cause.h"
#include "rs485.h"
#include "slave_link.h"
#include "stack_paint.h"
#include "timebase.h"
#include "watchdog.h"

/* Diagnostic counters, read over SWD (ADR 0007 §3). */
Diag g_diag;

/* Live input record for the desktop app, read over SWD at 0x20000000 while
 * the core runs (ADR 0008). The linker pins the section to the start of RAM. */
__attribute__((section(".live_state"))) volatile LiveState g_live;

static SlaveLink link;
static Controls controls;

/* Pots and faders in the preset's analog[] order (= control-ID order). The
 * poll path reads only analog_values (plan §9.4). */
static PotFilter pot_filters[PRESET_MAX_ANALOG];
static uint8_t analog_values[PRESET_MAX_ANALOG];

/* Encoders in the preset's encoders[] order (= control-ID order). The poll
 * path reads and consumes only the accumulators. */
static EncoderAccum encoder_accums[PRESET_MAX_ENCODERS];
static int16_t encoder_totals[PRESET_MAX_ENCODERS];

/* One filter step per pot or fader on the latest DMA samples. */
static void analog_sample(void)
{
    for (uint8_t i = 0; i < ACTIVE_PRESET->analog_count; i++) {
        analog_values[i] = PotFilter_Update(&pot_filters[i], AdcInput_Sample(i));
    }
}

/* Starts ADC1 on the preset's pots and faders, in its analog[] order, and
 * takes the first filter step so the first reply carries real positions. */
static void analog_init(void)
{
    const PresetDescriptor *preset = ACTIVE_PRESET;
    if (preset->analog_count == 0u) {
        return;
    }
    uint8_t sources[PRESET_MAX_ANALOG];
    for (uint8_t i = 0; i < preset->analog_count; i++) {
        sources[i] = preset->analog[i].source;
        const PotTaper taper =
            preset->analog[i].taper == PRESET_TAPER_AUDIO ? POT_TAPER_AUDIO : POT_TAPER_LINEAR;
        PotFilter_Init(&pot_filters[i], preset->analog[i].invert != 0u, taper,
                       taper == POT_TAPER_AUDIO ? POT_TAPER_HYSTERESIS_LSB : POT_HYSTERESIS_LSB,
                       taper == POT_TAPER_AUDIO ? POT_TAPER_ENDPOINT_LSB : POT_ENDPOINT_LSB);
    }
    AdcInput_Init(sources, preset->analog_count);
    analog_sample();
}

static uint8_t analog_value(void *ctx, uint8_t index)
{
    (void)ctx;
    return analog_values[index];
}

static bool encoder_on_timer(uint8_t encoder)
{
    return g_board_encoders[encoder].backend != ENC_BACKEND_EXTI;
}

/* Starts each of the preset's encoders on its backend (plan §4.4). */
static void encoders_init(void)
{
    const PresetDescriptor *preset = ACTIVE_PRESET;
    for (uint8_t i = 0; i < preset->encoder_count; i++) {
        const uint8_t encoder = preset->encoders[i].encoder;
        uint16_t counter = 0;
        if (encoder_on_timer(encoder)) {
            EncoderTim_Init(encoder);
            counter = EncoderTim_Count(encoder);
        } else {
            EncoderExti_Init(encoder);
        }
        EncoderAccum_Init(&encoder_accums[i], ENC_COUNTS_PER_DETENT,
                          g_board_encoders[encoder].invert != 0u, counter);
    }
}

/* Moves each encoder's new counts into its accumulator. */
static void encoders_sample(void)
{
    const PresetDescriptor *preset = ACTIVE_PRESET;
    for (uint8_t i = 0; i < preset->encoder_count; i++) {
        const uint8_t encoder = preset->encoders[i].encoder;
        if (encoder_on_timer(encoder)) {
            EncoderAccum_UpdateCounter(&encoder_accums[i], EncoderTim_Count(encoder));
        } else {
            EncoderAccum_AddCounts(&encoder_accums[i], EncoderExti_TakeCounts(encoder));
        }
        encoder_totals[i] = EncoderAccum_Total(&encoder_accums[i]);
    }
}

static int32_t encoder_pending(void *ctx, uint8_t index)
{
    (void)ctx;
    return EncoderAccum_Pending(&encoder_accums[index]);
}

static void encoder_consume(void *ctx, uint8_t index, int32_t detents)
{
    (void)ctx;
    EncoderAccum_Consume(&encoder_accums[index], detents);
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
    StackPaint_Init(); /* Debug builds: stack high-water mark (§9.11) */

    if (HAL_Init() != HAL_OK) {
        Error_Handler();
    }
    Clock_Init();
    g_diag.reset_cause = ResetCause_ReadAndClear();
    Timebase_Init();

    Led_Init();
    lamp_test();
    /* Red for 2 s after a watchdog reset (§9.8). The superloop turns it off,
     * so the module answers polls again at once instead of after 2 s. */
    const bool watchdog_red = (g_diag.reset_cause & RESET_CAUSE_IWDG) != 0u;
    if (watchdog_red) {
        Led_Set(LED_RED, true);
    }
    const uint32_t watchdog_red_start_ms = HAL_GetTick();

    /* The address is read once and latched until reset (plan §9.6). */
    const uint8_t address = DipInput_ReadAddress();
    g_diag.bus_address = address;

    Matrix_Init();
    analog_init();
    encoders_init();
    const ControlsInputs inputs = {analog_value, encoder_pending, encoder_consume, NULL};
    Controls_Init(&controls, ACTIVE_PRESET, &inputs, DEBOUNCE_SAMPLES);
    LiveState_Init(&g_live, ACTIVE_PRESET->number);
    if (ACTIVE_PRESET->analog_count > 0u) {
        LiveState_SetAnalog(&g_live, analog_values, ACTIVE_PRESET->analog_count);
    }
    if (ACTIVE_PRESET->encoder_count > 0u) {
        LiveState_SetEncoders(&g_live, encoder_totals, ACTIVE_PRESET->encoder_count);
    }

    const ReqParserTiming timing = {T_RESYNC_IDLE_US, T_QUIET_US, T_IDLE_BEFORE_REQUEST_US};
    SlaveLink_Init(&link, address, &timing, Controls_ReportSource(&controls), &g_diag);
    Rs485_Init(&g_diag);
    FaultInject_AtInit(); /* Debug builds: a provoked init failure (Phase 7 gate) */

    if (!Watchdog_Start()) {
        Error_Handler();
    }

    uint32_t last_toggle_ms = HAL_GetTick();
    uint32_t last_scan_ms = HAL_GetTick();
    uint16_t live_cells = 0; /* debounced cells last published in g_live */
    uint32_t blip_start_ms = 0;
    bool blip_on = false;
    bool red_on = watchdog_red;
    uint32_t check_start_ms = HAL_GetTick();
    uint32_t check_start_us = Timebase_NowUs();

    for (;;) {
        const uint32_t loop_start_us = Timebase_NowUs();

        uint8_t byte;
        uint32_t byte_us;
        while (Rs485_Pop(&byte, &byte_us)) {
            SlaveLink_OnByte(&link, byte, byte_us);
        }

        /* Input tick: one scan, one debounce sample, one pot filter step and
         * one encoder read per ms. A late tick is not caught up; it just samples once. The tick
         * waits while a request sits in its quiet window, so it never delays a
         * reply (§9.11). */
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
            if (ACTIVE_PRESET->analog_count > 0u) {
                analog_sample();
                LiveState_SetAnalog(&g_live, analog_values, ACTIVE_PRESET->analog_count);
            }
            if (ACTIVE_PRESET->encoder_count > 0u) {
                encoders_sample();
                LiveState_SetEncoders(&g_live, encoder_totals, ACTIVE_PRESET->encoder_count);
            }
            g_diag.stack_used_bytes = StackPaint_Update();
        }

        uint8_t frame[PROTO_RESPONSE_MAX_LEN];
        size_t frame_len = 0;
        if (SlaveLink_Poll(&link, Timebase_NowUs(), frame, sizeof(frame), &frame_len) ==
            SLAVE_LINK_REPLY) {
            uint32_t first_byte_us;
            if (Rs485_Send(frame, frame_len, &first_byte_us)) {
                SlaveLink_ReplySent(&link, first_byte_us);
#ifndef MACROPAD_BENCH_PROBES
                Led_Set(LED_YELLOW, true);
                blip_on = true;
                blip_start_ms = HAL_GetTick();
#endif
            }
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
        if (red_on && (uint32_t)(now_ms - watchdog_red_start_ms) >= WATCHDOG_RED_MS) {
            red_on = false;
            Led_Set(LED_RED, false);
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

        FaultInject_Poll(); /* Debug builds: forced hang or error (Phase 7 gate) */

        /* Last, so any task that stops returning starves the watchdog (§9.2). */
        Watchdog_Refresh();
    }
}
