/* Module firmware tunables. Every value carries its unit. */
#ifndef APP_CONFIG_H
#define APP_CONFIG_H

#define LAMP_TEST_MS           300u /* ms all LEDs on at boot (ADR 0006 §5) */
#define HEARTBEAT_TOGGLE_MS    500u /* ms between green toggles: 1 Hz blink */
#define ERROR_STROBE_TOGGLE_MS 100u /* ms between red toggles in Error_Handler: 5 Hz strobe */

#endif /* APP_CONFIG_H */
