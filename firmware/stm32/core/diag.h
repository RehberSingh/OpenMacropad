/* Diagnostic counters (ADR 0007 §3, plan §9.10). One static instance, read over
 * SWD with GDB or the Cortex-Debug watch panel. Counters only go up and wrap
 * naturally; protocol logic never reads them. No logging on the slave (D24). */
#ifndef DIAG_H
#define DIAG_H

#include <stdint.h>

#include "request_parser.h"

typedef struct {
    uint32_t rx_bytes;      /* bytes received from the bus */
    uint32_t uart_overruns; /* USART error flags, cleared and counted by the driver */
    uint32_t uart_framing_errors;
    uint32_t uart_noise_errors;
    uint32_t rx_ring_overflows;   /* bytes lost because the superloop fell behind */
    uint32_t tx_timeouts;         /* a reply did not finish within its timeout */
    ReqParserStats parser;        /* CRC rejects, slide drops, resyncs, quiet rejects */
    uint32_t requests_for_others; /* valid requests addressed to another module */
    uint32_t unknown_commands;    /* valid requests for us with a command we ignore */
    uint32_t reply_encode_errors; /* report list rejected by the codec; sent n = 0 instead */
    uint32_t replies_sent;
    uint32_t max_reply_latency_us; /* end of request -> first reply byte */
    uint32_t max_loop_us;          /* longest superloop iteration */
    uint32_t reset_cause;          /* RESET_CAUSE_* flags of the last reset */
    uint32_t bus_address;          /* address read from the DIP switch at boot, 1-16 */
    uint32_t
        timebase_us_per_s; /* us counted per 1000 SysTick ms; ~1000000 if the timebase is right */
    uint32_t max_scan_us;  /* longest full matrix scan (budget 100 us, plan §9.11) */
    uint32_t stack_used_bytes; /* deepest stack use, bytes below the top of RAM (Debug builds) */
} Diag;

void Diag_Init(Diag *diag);

/* Wrap-safe increment: unsigned overflow wraps to 0 by definition. */
static inline void Diag_Count(uint32_t *counter)
{
    (*counter)++;
}

/* Keeps the largest value seen. */
static inline void Diag_Max(uint32_t *slot, uint32_t value)
{
    if (value > *slot) {
        *slot = value;
    }
}

#endif /* DIAG_H */
