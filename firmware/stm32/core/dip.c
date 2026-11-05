#include "dip.h"

#include "protocol.h"

#define DIP_MASK ((1u << DIP_BIT_COUNT) - 1u)

uint8_t Dip_RawFromLevels(uint8_t levels)
{
    return (uint8_t)(~levels & DIP_MASK);
}

uint8_t Dip_AddressFromRaw(uint8_t raw)
{
    raw &= DIP_MASK;
    return raw == 0u ? (uint8_t)PROTO_ADDR_MAX : raw;
}

uint8_t Dip_AddressFromLevels(uint8_t levels)
{
    return Dip_AddressFromRaw(Dip_RawFromLevels(levels));
}
