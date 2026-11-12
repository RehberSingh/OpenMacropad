/* Hub tunables. Every value carries its unit. */
#ifndef HUB_CONFIG_H
#define HUB_CONFIG_H

#define HUB_BUS_UART_INDEX 0u      /* uart0 carries the RS-485 bus */
#define HUB_BUS_BAUD       115200u /* bits/s, 8N1 (plan §8.1) */

#define HUB_HEARTBEAT_TOGGLE_MS 500u  /* ms between GP25 toggles: 1 Hz blink */
#define HUB_STATUS_LINE_MS      1000u /* ms between CDC heartbeat lines */
#define HUB_WATCHDOG_MS         500u  /* ms without a refresh before the watchdog resets (§10.6) */

/* Bus polling (plan §8.8, §10.3). Values to confirm on the Phase 7 bench. */
#define T_FIRST_BYTE_TIMEOUT_US 2000u /* us: request sent -> first reply byte */
#define T_FRAME_MARGIN_US       1000u /* us: added to (frame length x byte time) */
#define T_GUARD_US              1000u /* us: bus quiet time after each transaction */
#define PRESENCE_MISS_LIMIT     3u    /* consecutive misses before a module is absent */
#define PROBES_PER_SWEEP        1u    /* absent addresses probed per sweep */

#define HUB_BENCH_TESTBYTE_US 1000u /* us between test patterns in the TESTBYTE bench build */
#define HUB_BUS_RX_RING_SIZE  256u  /* bytes, power of two: more than two full replies */

/* CDC bus log (plan §10.5). */
#define HUB_BUS_SUMMARY_US 1000000u /* us between bus summary lines */
#define HUB_BUS_ERROR_US   1000000u /* us: at most one error line per address per period */
/* CRC + bad-frame errors at one address within one error line that add the
 * duplicate-address hint. A duplicate garbles nearly every poll of its address
 * (tens per second while present, several per second as probes while absent). */
#define HUB_DUP_HINT_ERRORS 3u

#endif /* HUB_CONFIG_H */
