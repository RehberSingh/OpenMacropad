/* Hub tunables. Every value carries its unit. */
#ifndef HUB_CONFIG_H
#define HUB_CONFIG_H

#define HUB_BUS_UART_INDEX 0u      /* uart0 carries the RS-485 bus */
#define HUB_BUS_BAUD       115200u /* bits/s, 8N1 (plan §8.1) */

#define HUB_HEARTBEAT_TOGGLE_MS 500u  /* ms between GP25 toggles: 1 Hz blink */
#define HUB_STATUS_LINE_MS      1000u /* ms between CDC heartbeat lines */

#endif /* HUB_CONFIG_H */
