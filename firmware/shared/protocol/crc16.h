/* CRC-16/CCITT-FALSE (plan §8.6): polynomial 0x1021, initial value 0xFFFF,
 * no reflection, no final XOR. "123456789" -> 0x29B1. */
#ifndef CRC16_H
#define CRC16_H

#include <stddef.h>
#include <stdint.h>

#define CRC16_INIT 0xFFFFu

/* Incremental form: start from CRC16_INIT and feed bytes in order. */
uint16_t Crc16_UpdateByte(uint16_t crc, uint8_t byte);
uint16_t Crc16_Update(uint16_t crc, const uint8_t *data, size_t len);

/* One-shot form. */
uint16_t Crc16_Compute(const uint8_t *data, size_t len);

#endif /* CRC16_H */
