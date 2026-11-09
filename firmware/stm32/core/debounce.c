#include "debounce.h"

void Debounce_Init(Debounce *db, uint8_t samples)
{
    *db = (Debounce){0};
    db->samples = samples != 0u ? samples : 1u;
}

void Debounce_Sample(Debounce *db, uint16_t raw)
{
    const uint16_t disagree = (uint16_t)(raw ^ db->stable);
    for (unsigned i = 0; i < DEBOUNCE_INPUTS; i++) {
        const uint16_t bit = (uint16_t)(1u << i);
        if ((disagree & bit) == 0u) {
            db->count[i] = 0;
            continue;
        }
        if (++db->count[i] < db->samples) {
            continue;
        }
        db->count[i] = 0;
        db->stable ^= bit;
        if (((db->stable ^ db->reported) & bit) != 0u) {
            db->due |= bit; /* sticky: stays due even if the input returns before the poll */
        }
    }
}

void Debounce_Ack(Debounce *db, uint16_t sent)
{
    sent &= db->due;
    db->reported ^= sent;
    db->due = (uint16_t)((db->due & ~sent) | ((db->stable ^ db->reported) & sent));
}
