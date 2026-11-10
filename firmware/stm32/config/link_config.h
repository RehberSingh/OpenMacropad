/* Bus timing for the slave (plan §8.8). Every value carries its unit. */
#ifndef LINK_CONFIG_H
#define LINK_CONFIG_H

#define T_RESYNC_IDLE_US 3000u /* us: an inter-byte gap this long discards a partial frame */
/* us: no byte may follow a request's last byte within this window, about two
 * byte times (2 x 87 us), or the request is ignored (§8.7). */
#define T_QUIET_US           200u
#define T_REPLY_START_MAX_US 300u /* us: budget from request end to first reply byte */
/* us: a request's first byte must follow at least this much bus silence
 * (quiet-before, §8.7). The hub always leaves T_GUARD (1 ms) or a timeout
 * before a request, so this must stay below T_GUARD. 0 disables the rule. */
#define T_IDLE_BEFORE_REQUEST_US 500u

/* ms: longest reply (100 bytes x 87 us = 8.7 ms) plus margin. */
#define RS485_TX_TIMEOUT_MS 15u
/* bytes: RX ring size (power of two). The superloop drains it every iteration. */
#define RS485_RX_RING_SIZE 64u

/* NVIC priorities (0 = highest on Cortex-M0+). The bus RX must never wait. */
#define IRQ_PRIO_USART2 0u
#define IRQ_PRIO_TIM14  1u
#define IRQ_PRIO_EXTI   2u /* EXTI encoders: a few us per edge, below the bus and timebase */

#endif /* LINK_CONFIG_H */
