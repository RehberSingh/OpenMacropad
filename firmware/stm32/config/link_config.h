/* Bus timing for the slave (plan §8.8). Every value carries its unit. */
#ifndef LINK_CONFIG_H
#define LINK_CONFIG_H

#define T_RESYNC_IDLE_US 3000u /* us: an inter-byte gap this long discards a partial frame */
/* us: no byte may follow a request's last byte within this window, about two
 * byte times (2 x 87 us), or the request is ignored (§8.7). */
#define T_QUIET_US           200u
#define T_REPLY_START_MAX_US 300u /* us: budget from request end to first reply byte */

#endif /* LINK_CONFIG_H */
