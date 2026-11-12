/* Module firmware tunables. Every value carries its unit. */
#ifndef APP_CONFIG_H
#define APP_CONFIG_H

#define LAMP_TEST_MS           300u /* ms all LEDs on at boot (ADR 0006 §5) */
#define HEARTBEAT_TOGGLE_MS    500u /* ms between green toggles: 1 Hz blink */
#define ERROR_STROBE_TOGGLE_MS 100u /* ms between red toggles in Error_Handler: 5 Hz strobe */
#define REPLY_BLIP_MS          20u  /* ms the yellow LED stays on after each reply */
#define DIP_SETTLE_MS          2u   /* ms between enabling the DIP pull-ups and reading them */
#define TIMEBASE_CHECK_MS 1000u /* ms of SysTick over which diag.timebase_us_per_s is measured */
#define WATCHDOG_RED_MS   2000u /* ms the red LED stays on at boot after a watchdog reset (§9.8) */

/* IWDG (plan §9.1, §9.11): the LSI divided by 32 counts about once per ms. The
 * LSI is 29.5-34 kHz over supply and temperature (datasheet), so 450 counts
 * reset the chip 424-488 ms after the last refresh: always inside the 500 ms
 * the Phase 7 gate allows. */
#define IWDG_COUNTS_PER_MS 1u   /* LSI 32 kHz nominal / prescaler 32 */
#define IWDG_TIMEOUT_MS    450u /* ms at the nominal LSI */
_Static_assert(IWDG_TIMEOUT_MS *IWDG_COUNTS_PER_MS <= 0xFFFu, "IWDG reload is 12 bits");

#define INPUT_TICK_MS    1u /* ms between matrix scans; one debounce sample each (plan §9.2) */
#define DEBOUNCE_SAMPLES 5u /* consecutive opposite samples before a key changes state (§9.3) */
#define MATRIX_SETTLE_US 5u /* us between driving a row LOW and reading the columns (§9.3) */
/* Debug builds: painted words checked for the stack high-water mark per input
 * tick (§9.11). ~1650 free words take ~50 ticks; 32 words cost ~10 us at -Og. */
#define STACK_SCAN_WORDS 32u

/* ADC1 for pots and faders (§9.4). It runs from SYSCLK (HSI16, Clock_Init) undivided. */
#define ADC_CLOCK_MHZ 16u
/* ADC cycles x2 each channel is sampled for: 160.5, the longest the G0 offers. */
#define ADC_SAMPLE_CYCLES_X2 321u
/* Hardware oversampling ratio: 16 (sum kept in 16 bits, 0-65520) or 1 (off). */
#define ADC_OVERSAMPLING 16u
/* us: every channel must be refreshed within one input tick. */
#define ADC_REFRESH_MAX_US 1000u
/* ms: boot waits this long at most for the first full conversion sequence. */
#define ADC_FIRST_SEQUENCE_TIMEOUT_MS 5u

/* Pot filter (§9.4), in 16x-oversampled LSBs (16 units = 1 12-bit ADC LSB;
 * full scale is 65520, one 7-bit step is ~500 units). */
#define POT_HYSTERESIS_LSB (8u * 16u)  /* past a step's edge before the value moves */
#define POT_ENDPOINT_LSB   (48u * 16u) /* at each end of pot travel, read as 0 or 127 */
_Static_assert(POT_ENDPOINT_LSB >= POT_HYSTERESIS_LSB, "pot ends would be unreachable");
/* Audio-taper faders apply hysteresis in both raw and linearized space, so
 * 3 12-bit LSBs (48 oversampled units) covers +-3 12-bit LSBs of raw noise at
 * the steep bottom end without inflating reversal lag at the top. A wider
 * endpoint zone (144 12-bit travel LSBs, ~2.1 mm on a 60 mm fader, ~21 raw
 * 12-bit LSBs at the bottom) ensures 0 is reached despite end resistance. */
#define POT_TAPER_HYSTERESIS_LSB (3u * 16u)
#define POT_TAPER_ENDPOINT_LSB   (144u * 16u)
_Static_assert(POT_TAPER_ENDPOINT_LSB >= POT_TAPER_HYSTERESIS_LSB,
               "fader ends would be unreachable");

/* TIM1/TIM3 encoder input filter (ICxF, 0-15): 15 = 8 samples at 16 MHz / 32,
 * so a pulse shorter than 16 us is ignored. Mechanical bounce is handled by
 * the quadrature counting itself; this only drops glitches. */
#define ENC_TIM_INPUT_FILTER 15u

#endif /* APP_CONFIG_H */
