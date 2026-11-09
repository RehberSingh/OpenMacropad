/* Timestamped receive queue between a UART interrupt (the only producer) and
 * the superloop (the only consumer). Lock-free for one producer and one
 * consumer on a single core: the producer only writes head, the consumer only
 * writes tail, and each index is updated after its slot. Both drivers (STM32
 * and Pico) feed their protocol parser through it, so it lives with the
 * protocol code.
 *
 * Storage is owned by the caller; capacity must be a power of two <= 32768. */
#ifndef RX_RING_H
#define RX_RING_H

#include <stdbool.h>
#include <stdint.h>

typedef struct {
    volatile uint8_t *bytes;
    volatile uint32_t *times_us;
    uint16_t mask;               /* capacity - 1 */
    volatile uint16_t head;      /* written by the producer only */
    volatile uint16_t tail;      /* written by the consumer only */
    volatile uint32_t overflows; /* bytes dropped because the ring was full */
} RxRing;

/* Returns false if capacity is not a power of two in 2..32768. */
bool RxRing_Init(RxRing *ring, volatile uint8_t *bytes, volatile uint32_t *times_us,
                 uint16_t capacity);

/* Producer (interrupt). Drops the byte and counts it when full. */
void RxRing_Push(RxRing *ring, uint8_t byte, uint32_t time_us);

/* Consumer (superloop). False when empty. */
bool RxRing_Pop(RxRing *ring, uint8_t *byte, uint32_t *time_us);

/* Consumer: discards everything queued so far (echo flush after a send). */
void RxRing_Clear(RxRing *ring);

uint16_t RxRing_Count(const RxRing *ring);

#endif /* RX_RING_H */
