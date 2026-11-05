#include "rx_ring.h"

#define RX_RING_MAX_CAPACITY 32768u

bool RxRing_Init(RxRing *ring, volatile uint8_t *bytes, volatile uint32_t *times_us,
                 uint16_t capacity)
{
    if (capacity < 2u || capacity > RX_RING_MAX_CAPACITY || (capacity & (capacity - 1u)) != 0u) {
        return false;
    }
    ring->bytes = bytes;
    ring->times_us = times_us;
    ring->mask = (uint16_t)(capacity - 1u);
    ring->head = 0;
    ring->tail = 0;
    ring->overflows = 0;
    return true;
}

uint16_t RxRing_Count(const RxRing *ring)
{
    /* Indices run freely modulo 2^16; the capacity divides 2^16. */
    return (uint16_t)(ring->head - ring->tail);
}

void RxRing_Push(RxRing *ring, uint8_t byte, uint32_t time_us)
{
    const uint16_t head = ring->head;
    if ((uint16_t)(head - ring->tail) > ring->mask) {
        ring->overflows++;
        return;
    }
    ring->bytes[head & ring->mask] = byte;
    ring->times_us[head & ring->mask] = time_us;
    ring->head = (uint16_t)(head + 1u); /* publish after the slot is written */
}

bool RxRing_Pop(RxRing *ring, uint8_t *byte, uint32_t *time_us)
{
    const uint16_t tail = ring->tail;
    if (tail == ring->head) {
        return false;
    }
    *byte = ring->bytes[tail & ring->mask];
    *time_us = ring->times_us[tail & ring->mask];
    ring->tail = (uint16_t)(tail + 1u); /* release the slot after reading it */
    return true;
}

void RxRing_Clear(RxRing *ring)
{
    ring->tail = ring->head;
}
