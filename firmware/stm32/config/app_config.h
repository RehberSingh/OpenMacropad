/* Module firmware tunables. Every value carries its unit. */
#ifndef APP_CONFIG_H
#define APP_CONFIG_H

#define LAMP_TEST_MS           300u /* ms all LEDs on at boot (ADR 0006 §5) */
#define HEARTBEAT_TOGGLE_MS    500u /* ms between green toggles: 1 Hz blink */
#define ERROR_STROBE_TOGGLE_MS 100u /* ms between red toggles in Error_Handler: 5 Hz strobe */
#define REPLY_BLIP_MS          20u  /* ms the yellow LED stays on after each reply */
#define DIP_SETTLE_MS          2u   /* ms between enabling the DIP pull-ups and reading them */
#define TIMEBASE_CHECK_MS 1000u /* ms of SysTick over which diag.timebase_us_per_s is measured */

#define INPUT_TICK_MS    1u /* ms between matrix scans; one debounce sample each (plan §9.2) */
#define DEBOUNCE_SAMPLES 5u /* consecutive opposite samples before a key changes state (§9.3) */
#define MATRIX_SETTLE_US 5u /* us between driving a row LOW and reading the columns (§9.3) */

/* ADC1 for pots and faders (§9.4). It runs from SYSCLK (HSI16, Clock_Init) undivided. */
#define ADC_CLOCK_MHZ 16u
/* ADC cycles x2 each channel is sampled for: 160.5, the longest the G0 offers. */
#define ADC_SAMPLE_CYCLES_X2 321u
/* Hardware oversampling ratio: 16 (averaged back to 12 bits) or 1 (off). */
#define ADC_OVERSAMPLING 16u
/* us: every channel must be refreshed within one input tick. */
#define ADC_REFRESH_MAX_US 1000u
/* ms: boot waits this long at most for the first full conversion sequence. */
#define ADC_FIRST_SEQUENCE_TIMEOUT_MS 5u

/* Pot filter (§9.4), in 12-bit LSB. One 7-bit step is about 31 LSB. */
#define POT_HYSTERESIS_LSB 8u  /* past a step's edge before the value moves */
#define POT_ENDPOINT_LSB   48u /* at each end of travel, read as 0 or 127 */
_Static_assert(POT_ENDPOINT_LSB >= POT_HYSTERESIS_LSB, "pot ends would be unreachable");
/* An audio-taper fader is linearized before the filter, which stretches its
 * ADC noise up to ~9x at the slow end: 24 LSB of travel covers +-2 LSB of raw
 * noise there and is still less than one step. */
#define POT_TAPER_HYSTERESIS_LSB 24u
_Static_assert(POT_ENDPOINT_LSB >= POT_TAPER_HYSTERESIS_LSB, "fader ends would be unreachable");

/* TIM1/TIM3 encoder input filter (ICxF, 0-15): 15 = 8 samples at 16 MHz / 32,
 * so a pulse shorter than 16 us is ignored. Mechanical bounce is handled by
 * the quadrature counting itself; this only drops glitches. */
#define ENC_TIM_INPUT_FILTER 15u

#endif /* APP_CONFIG_H */
