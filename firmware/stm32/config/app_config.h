/* Module firmware tunables. Every value carries its unit. */
#ifndef APP_CONFIG_H
#define APP_CONFIG_H

#define LAMP_TEST_MS           300u /* ms all LEDs on at boot (ADR 0006 §5) */
#define HEARTBEAT_TOGGLE_MS    500u /* ms between green toggles: 1 Hz blink */
#define ERROR_STROBE_TOGGLE_MS 100u /* ms between red toggles in Error_Handler: 5 Hz strobe */
#define REPLY_BLIP_MS          20u  /* ms the yellow LED stays on after each reply */
#define DIP_SETTLE_MS          2u   /* ms between enabling the DIP pull-ups and reading them */
#define TIMEBASE_CHECK_MS 1000u /* ms of SysTick over which diag.timebase_us_per_s is measured */

#endif /* APP_CONFIG_H */
